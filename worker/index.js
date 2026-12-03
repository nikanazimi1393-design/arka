const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store" } });
const fail = (message, status = 400) => json({ error: message }, status);
const id = () => crypto.randomUUID();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const b64url = value => btoa(String.fromCharCode(...new TextEncoder().encode(value))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");

async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name:"PBKDF2", salt, iterations:100000, hash:"SHA-256" }, key, 256);
  return { salt:b64(salt), hash:b64(bits) };
}
async function verifyPassword(password, salt64, expected) {
  const salt = Uint8Array.from(atob(salt64), c => c.charCodeAt(0));
  const result = await hashPassword(password, salt);
  return result.hash === expected;
}
async function sign(payload, secret) {
  const head=b64url(JSON.stringify({alg:"HS256",typ:"JWT"})), body=b64url(JSON.stringify(payload));
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=b64(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(head+"."+body))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
  return head+"."+body+"."+signature;
}
async function authenticate(request, env) {
  let token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
  if (!token && request.headers.get("upgrade")?.toLowerCase()==="websocket") {
    const protocols=(request.headers.get("sec-websocket-protocol")||"").split(",").map(x=>x.trim());
    token=protocols.find(x=>x.startsWith("auth."))?.slice(5);
  }
  if(!token||!env.JWT_SECRET)return null;
  try {
    const [h,p,s]=token.split(".");
    const decode=x=>atob(x.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-x.length%4)%4));
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.JWT_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    const valid=await crypto.subtle.verify("HMAC",key,Uint8Array.from(decode(s),c=>c.charCodeAt(0)),new TextEncoder().encode(h+"."+p));
    const payload=JSON.parse(decode(p));
    if(!valid||payload.exp<Date.now()/1000)return null;
    return payload;
  } catch{return null;}
}
const tokenFor=(user,env)=>sign({sub:user.id,username:user.username,exp:Math.floor(Date.now()/1000)+604800},env.JWT_SECRET);
const bodyOf=async request=>{try{return await request.json();}catch{return {};}};
async function isMember(env,roomId,userId){return !!(await env.DB.prepare("SELECT 1 FROM room_members WHERE room_id=? AND user_id=?").bind(roomId,userId).first());}
async function broadcast(env,roomId,message){
  const stub=env.ROOMS.get(env.ROOMS.idFromName(roomId));
  await stub.fetch("https://room.internal/broadcast",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(message)});
}

export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(!url.pathname.startsWith("/api/"))return env.ASSETS.fetch(request);
  if(!env.DB)return fail("D1 database is not configured.",503);
  if(request.method==="OPTIONS")return new Response(null,{status:204});
  if(url.pathname==="/api/health")return json({ok:true,service:"Arka Messenger API",realtime:!!env.ROOMS});

  if(url.pathname==="/api/register"&&request.method==="POST"){
   try {
   const {username,password}=await bodyOf(request);
   if(typeof username!=="string"||!/^[a-zA-Z0-9_]{3,24}$/.test(username))return fail("Username must be 3–24 letters, numbers or underscores.");
   if(typeof password!=="string"||password.length<10||password.length>128)return fail("Password must be 10–128 characters.");
   if(!env.JWT_SECRET)return fail("Server secret is not configured.",503);
   const user={id:id(),username},pw=await hashPassword(password);
   try{await env.DB.prepare("INSERT INTO users (id,username,password_hash) VALUES (?,?,?)").bind(user.id,username,pw.salt+":"+pw.hash).run();}
   catch{return fail("That username is already taken.",409);}
   return json({token:await tokenFor(user,env),user},201);
   } catch(error) {
    console.error("Arka registration exception:",error);
    return fail("خطای داخلی ثبت‌نام: "+String(error?.message||error).slice(0,160),500);
   }
  }
  if(url.pathname==="/api/login"&&request.method==="POST"){
   try {
   const {username,password}=await bodyOf(request);
   if(typeof username!=="string"||typeof password!=="string")return fail("Username and password are required.");
   const row=await env.DB.prepare("SELECT id,username,password_hash FROM users WHERE username=? COLLATE NOCASE").bind(username).first();
   if(!row)return fail("Invalid username or password.",401);
   const [salt,hash]=row.password_hash.split(":");
   if(!(await verifyPassword(password,salt,hash)))return fail("Invalid username or password.",401);
   const user={id:row.id,username:row.username};
   return json({token:await tokenFor(user,env),user});
   } catch(error) {
    console.error("Arka login exception:",error);
    return fail("خطای داخلی ورود: "+String(error?.message||error).slice(0,160),500);
   }
  }

  const auth=await authenticate(request,env);
  if(!auth)return fail("Please sign in.",401);
  if(url.pathname==="/api/me"&&request.method==="GET")return json({id:auth.sub,username:auth.username});

  const socketMatch=url.pathname.match(/^\/api\/rooms\/([\w-]+)\/socket$/);
  if(socketMatch&&request.headers.get("upgrade")?.toLowerCase()==="websocket"){
   const roomId=socketMatch[1];
   if(!env.ROOMS)return fail("Realtime service is not configured.",503);
   if(!(await isMember(env,roomId,auth.sub)))return fail("Room not found or access denied.",404);
   const headers=new Headers(request.headers);
   headers.set("x-arka-user-id",auth.sub);
   headers.set("x-arka-username",auth.username);
   const stub=env.ROOMS.get(env.ROOMS.idFromName(roomId));
   return stub.fetch(new Request("https://room.internal/connect",{method:"GET",headers}));
  }

  if(url.pathname==="/api/rooms"&&request.method==="GET"){
   const {results}=await env.DB.prepare(`SELECT r.id,r.name,r.type,r.created_at,(SELECT body FROM messages WHERE room_id=r.id ORDER BY created_at DESC LIMIT 1) AS last_message FROM rooms r JOIN room_members m ON m.room_id=r.id WHERE m.user_id=? ORDER BY r.created_at DESC`).bind(auth.sub).all();
   return json({rooms:results});
  }
  if(url.pathname==="/api/rooms"&&request.method==="POST"){
   const {name,type="group"}=await bodyOf(request);
   if(typeof name!=="string"||!name.trim()||name.length>60)return fail("Room name must be 1–60 characters.");
   if(!["private","group","channel"].includes(type))return fail("Invalid room type.");
   const roomId=id();
   await env.DB.batch([
    env.DB.prepare("INSERT INTO rooms (id,name,type,created_by) VALUES (?,?,?,?)").bind(roomId,name.trim(),type,auth.sub),
    env.DB.prepare("INSERT INTO room_members (room_id,user_id,role) VALUES (?,?, 'owner')").bind(roomId,auth.sub)
   ]);
   return json({id:roomId,name:name.trim(),type},201);
  }

  const inviteMatch=url.pathname.match(/^\/api\/rooms\/([\w-]+)\/members$/);
  if(inviteMatch&&request.method==="POST"){
   const roomId=inviteMatch[1],{username}=await bodyOf(request);
   const room=await env.DB.prepare("SELECT type FROM rooms WHERE id=?").bind(roomId).first();
   const actor=await env.DB.prepare("SELECT role FROM room_members WHERE room_id=? AND user_id=?").bind(roomId,auth.sub).first();
   if(!room||!actor||!["owner","admin"].includes(actor.role))return fail("Only room owners and admins can invite members.",403);
   if(typeof username!=="string")return fail("Username is required.");
   const target=await env.DB.prepare("SELECT id,username FROM users WHERE username=? COLLATE NOCASE").bind(username.trim()).first();
   if(!target)return fail("User not found.",404);
   if(room.type==="private"){
    const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM room_members WHERE room_id=?").bind(roomId).first();
    if(count.n>=2)return fail("A private conversation can only have two members.",409);
   }
   try{await env.DB.prepare("INSERT INTO room_members (room_id,user_id,role) VALUES (?,?, 'member')").bind(roomId,target.id).run();}
   catch{return fail("This user is already a member.",409);}
   return json({added:{id:target.id,username:target.username}},201);
  }

  const messagesMatch=url.pathname.match(/^\/api\/rooms\/([\w-]+)\/messages$/);
  if(messagesMatch){
   const roomId=messagesMatch[1];
   if(!(await isMember(env,roomId,auth.sub)))return fail("Room not found or access denied.",404);
   if(request.method==="GET"){
    const {results}=await env.DB.prepare("SELECT m.id,m.body,m.created_at,u.username FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.room_id=? ORDER BY m.created_at DESC LIMIT 100").bind(roomId).all();
    return json({messages:results.reverse()});
   }
   if(request.method==="POST"){
    const {body}=await bodyOf(request);
    if(typeof body!=="string"||!body.trim()||body.length>4000)return fail("Message must be 1–4000 characters.");
    const message={id:id(),room_id:roomId,sender_id:auth.sub,username:auth.username,body:body.trim(),created_at:new Date().toISOString()};
    const room=await env.DB.prepare("SELECT type FROM rooms WHERE id=?").bind(roomId).first();
    const membership=await env.DB.prepare("SELECT role FROM room_members WHERE room_id=? AND user_id=?").bind(roomId,auth.sub).first();
    if(room.type==="channel"&&!["owner","admin"].includes(membership.role))return fail("Only channel admins can post.",403);
    await env.DB.prepare("INSERT INTO messages (id,room_id,sender_id,body,created_at) VALUES (?,?,?,?,?)").bind(message.id,roomId,auth.sub,message.body,message.created_at).run();
    await broadcast(env,roomId,{type:"message",message});
    return json({id:message.id,body:message.body,created_at:message.created_at},201);
   }
  }
  return fail("API route not found.",404);
 }
};

export class RoomHub {
 constructor(state){this.state=state;this.sessions=new Map();}
 async fetch(request){
  const url=new URL(request.url);
  if(url.pathname==="/broadcast"&&request.method==="POST"){
   const payload=await request.json(),data=JSON.stringify(payload);
   for(const socket of this.sessions.keys())try{socket.send(data);}catch{}
   return new Response("ok");
  }
  if(url.pathname==="/connect"&&request.headers.get("upgrade")?.toLowerCase()==="websocket"){
   const pair=new WebSocketPair(),client=pair[0],server=pair[1];
   server.accept();
   this.sessions.set(server,{userId:request.headers.get("x-arka-user-id"),username:request.headers.get("x-arka-username")});
   server.send(JSON.stringify({type:"ready"}));
   server.addEventListener("close",()=>this.sessions.delete(server));
   server.addEventListener("error",()=>this.sessions.delete(server));
   return new Response(null,{status:101,webSocket:client,headers:{"Sec-WebSocket-Protocol":"arka"}});
  }
  return new Response("Not found",{status:404});
 }
}
