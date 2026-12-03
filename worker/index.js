const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const fail = (message, status = 400) => json({ error: message }, status);
const id = () => crypto.randomUUID();

async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 210000, hash: "SHA-256" }, key, 256);
  return { salt: btoa(String.fromCharCode(...salt)), hash: btoa(String.fromCharCode(...new Uint8Array(bits))) };
}
async function verifyPassword(password, salt64, expected) {
  const salt = Uint8Array.from(atob(salt64), c => c.charCodeAt(0));
  const result = await hashPassword(password, salt);
  return result.hash === expected;
}
async function sign(payload, secret) {
  const enc = value => btoa(String.fromCharCode(...new TextEncoder().encode(value))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const head = enc(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = enc(JSON.stringify(payload));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(head + "." + body));
  const signature = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return head + "." + body + "." + signature;
}
async function authenticate(request, env) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || !env.JWT_SECRET) return null;
  try {
    const [h, p, s] = token.split(".");
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.JWT_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const sig = Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
    const valid = await crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(h + "." + p));
    const payload = JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - p.length % 4) % 4)));
    if (!valid || payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch { return null; }
}
const tokenFor = (user, env) => sign({ sub: user.id, username: user.username, exp: Math.floor(Date.now()/1000) + 60*60*24*7 }, env.JWT_SECRET);
const bodyOf = async request => { try { return await request.json(); } catch { return {}; } };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (!env.DB) return fail("D1 database is not configured.", 503);
      if (request.method === "OPTIONS") return new Response(null, { status: 204 });
      if (url.pathname === "/api/health") return json({ ok: true, service: "Arka Messenger API" });

      if (url.pathname === "/api/register" && request.method === "POST") {
        const { username, password } = await bodyOf(request);
        if (typeof username !== "string" || !/^[a-zA-Z0-9_]{3,24}$/.test(username)) return fail("Username must be 3–24 letters, numbers or underscores.");
        if (typeof password !== "string" || password.length < 10 || password.length > 128) return fail("Password must be 10–128 characters.");
        if (!env.JWT_SECRET) return fail("Server secret is not configured.", 503);
        const userId = id();
        const pw = await hashPassword(password);
        try {
          await env.DB.prepare("INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)")
            .bind(userId, username, pw.salt + ":" + pw.hash).run();
        } catch { return fail("That username is already taken.", 409); }
        const user = { id: userId, username };
        return json({ token: await tokenFor(user, env), user }, 201);
      }

      if (url.pathname === "/api/login" && request.method === "POST") {
        const { username, password } = await bodyOf(request);
        if (typeof username !== "string" || typeof password !== "string") return fail("Username and password are required.");
        const row = await env.DB.prepare("SELECT id, username, password_hash FROM users WHERE username = ? COLLATE NOCASE").bind(username).first();
        if (!row) return fail("Invalid username or password.", 401);
        const [salt, hash] = row.password_hash.split(":");
        if (!(await verifyPassword(password, salt, hash))) return fail("Invalid username or password.", 401);
        const user = { id: row.id, username: row.username };
        return json({ token: await tokenFor(user, env), user });
      }

      const auth = await authenticate(request, env);
      if (!auth) return fail("Please sign in.", 401);
      if (url.pathname === "/api/me" && request.method === "GET") return json({ id: auth.sub, username: auth.username });

      if (url.pathname === "/api/rooms" && request.method === "GET") {
        const { results } = await env.DB.prepare(`
          SELECT r.id, r.name, r.type, r.created_at,
            (SELECT body FROM messages WHERE room_id = r.id ORDER BY created_at DESC LIMIT 1) AS last_message
          FROM rooms r JOIN room_members m ON m.room_id = r.id
          WHERE m.user_id = ? ORDER BY r.created_at DESC
        `).bind(auth.sub).all();
        return json({ rooms: results });
      }
      if (url.pathname === "/api/rooms" && request.method === "POST") {
        const { name, type = "group" } = await bodyOf(request);
        if (typeof name !== "string" || !name.trim() || name.length > 60) return fail("Room name must be 1–60 characters.");
        if (!["private", "group", "channel"].includes(type)) return fail("Invalid room type.");
        const roomId = id();
        await env.DB.batch([
          env.DB.prepare("INSERT INTO rooms (id,name,type,created_by) VALUES (?,?,?,?)").bind(roomId, name.trim(), type, auth.sub),
          env.DB.prepare("INSERT INTO room_members (room_id,user_id,role) VALUES (?,?, 'owner')").bind(roomId, auth.sub)
        ]);
        return json({ id: roomId, name: name.trim(), type }, 201);
      }

      const match = url.pathname.match(/^\/api\/rooms\/([\w-]+)\/messages$/);
      if (match) {
        const roomId = match[1];
        const member = await env.DB.prepare("SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?").bind(roomId, auth.sub).first();
        if (!member) return fail("Room not found or access denied.", 404);
        if (request.method === "GET") {
          const { results } = await env.DB.prepare(`
            SELECT m.id, m.body, m.created_at, u.username
            FROM messages m JOIN users u ON u.id = m.sender_id
            WHERE m.room_id = ? ORDER BY m.created_at DESC LIMIT 100
          `).bind(roomId).all();
          return json({ messages: results.reverse() });
        }
        if (request.method === "POST") {
          const { body } = await bodyOf(request);
          if (typeof body !== "string" || !body.trim() || body.length > 4000) return fail("Message must be 1–4000 characters.");
          const messageId = id();
          await env.DB.prepare("INSERT INTO messages (id,room_id,sender_id,body) VALUES (?,?,?,?)").bind(messageId, roomId, auth.sub, body.trim()).run();
          return json({ id: messageId, body: body.trim() }, 201);
        }
      }
      return fail("API route not found.", 404);
    }
    return env.ASSETS.fetch(request);
  }
};
