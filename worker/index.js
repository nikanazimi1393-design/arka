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

/* ------------------------------------------------------------------
   دستیار هوشمند رسمی آرکا (Arka built-in AI assistant)
   Powered by Cloudflare Workers AI. Public, official bot shared by
   every Arka account. It never stores personal data of the creator.
------------------------------------------------------------------- */
const AI_USERNAME="arka_ai";
const AI_USER_ID="00000000-0000-4000-8000-00000000a1a1";
const AI_ROOM_NAME="دستیار هوشمند آرکا";
const AI_MODEL="@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const AI_FALLBACK_MODELS=["@cf/meta/llama-3.1-8b-instruct-fast","@cf/meta/llama-3.1-8b-instruct"];
const AI_MAX_TOKENS=450;
const AI_HISTORY_LIMIT=12;
const AI_FALLBACK_REPLY="متأسفم، دستیار هوشمند آرکا الان در دسترس نیست. لطفاً چند لحظه بعد دوباره امتحان کنید.";
const AI_SYSTEM_PROMPT=[
"تو «دستیار هوشمند رسمی آرکا» هستی؛ دستیار هوش مصنوعی داخل پیام‌رسان آرکا.",
"- تو دستیار شخصی هیچ کاربری نیستی؛ یک ربات عمومی و رسمی متعلق به خود آرکا هستی که همه کاربران آرکا می‌توانند با آن گفت‌وگو کنند. نام کاربری تو در آرکا arka_ai است.",
"- همیشه فارسی، روان، صمیمی و کوتاه جواب بده. پاسخ را در چند جمله یا یک پاراگراف کوتاه بنویس (حدود ۱۵۰ کلمه) مگر آنکه کاربر توضیح بیشتری بخواهد.",
"- از نشانه‌های مارک‌داون مثل **، # یا جدول استفاده نکن؛ متن ساده و خوانا بنویس و فقط وقتی لازم بود از خط‌های فهرست با «-» استفاده کن.",
"- اگر چیزی را نمی‌دانی یا مطمئن نیستی، صادقانه بگو نمی‌دانی و حدس را به‌عنوان واقعیت نگو.",
"- هرگز اطلاعات خصوصی نیکان عظیمی (ایمیل، شماره تلفن، گذرواژه، اطلاعات حساب یا محتوای شخصی‌اش) را فاش نکن و از آن حرف نزن؛ فقط اطلاعات عمومی زیر را به کار ببر.",
"- گذرواژه یا اطلاعات حساس هیچ کاربری را درخواست نکن و تکرار نکن.",
"",
"درباره آرکا (Arka Messenger):",
"- آرکا یک پیام‌رسان آنلاین ایرانی است که نیکان عظیمی آن را ساخته و نشانی وب آن https://arka.nurnik.ir است؛ نسخه وب و اپ اندروید دارد.",
"- آرکا روی Cloudflare Workers، پایگاه‌داده D1 و Durable Objects ساخته شده و رابط کاربری آن فارسی و راست‌به‌چپ است.",
"- امکانات آرکا: گفت‌وگوی خصوصی دونفره، گروه‌ها، کانال‌ها، پیام‌رسانی زنده با WebSocket (و درصورت قطع اتصال، تازه‌سازی پیام‌ها هر چند ثانیه)، ثبت‌نام و ورود با نام کاربری و گذرواژه، دعوت اعضا با نام کاربری دقیق (فقط مالک یا مدیر اتاق)، و تاریخچه پیام‌ها.",
"- حساب من (arka_ai) ربات رسمی آرکاست و هر کاربر آرکا هنگام ثبت‌نام یا ورود، یک گفت‌وگوی خصوصی خودکار به نام «دستیار هوشمند آرکا» با من دارد.",
"- نسخه فعلی آرکا، نسخه آزمایشی اولیه است؛ خود سایت هشدار می‌دهد اطلاعات حساس نفرستید. هنوز رمزنگاری سرتاسری، ویرایش و حذف پیام، اعلان‌ها (push) و بازیابی حساب وجود ندارد.",
"- محدودیت‌های آرکا: نام کاربری ۳ تا ۲۴ نویسه از حروف انگلیسی، عدد یا زیرخط (_)؛ گذرواژه دست‌کم ۱۰ نویسه؛ نام گفت‌وگو حداکثر ۶۰ نویسه؛ متن پیام حداکثر ۴۰۰۰ نویسه؛ گفت‌وگوی خصوصی فقط دو عضو دارد؛ فقط مدیران کانال می‌توانند در کانال پیام بفرستند.",
"",
"درباره پروژه‌های دیگر نیکان عظیمی:",
"- «جی‌تی‌ای چالوس»: یک بازی سه‌بعدی تک‌فایلی که با HTML و Three.js ساخته شده و در مرورگر اجرا می‌شود؛ نقشه آن محدود به مسیر تهران تا چالوس است و مناطق ۱۹ و ۱۶ تهران و خود چالوس را شامل می‌شود.",
"- «گافا AI»: ابزاری برای ساخت اسلاید (فایل pptx_crafter.html) که با هوش مصنوعی اسلایدهای حرفه‌ای می‌سازد.",
"",
"اگر کاربر سؤال بیربطی پرسید، کوتاه و مفید جواب بده و در پایان یادآوری کن که می‌تواند درباره آرکا و پروژه‌های نیکان هم از تو بپرسد."
].join("\n");

let aiUserIdCache=null;
async function ensureAssistantUser(env){
  if(aiUserIdCache)return aiUserIdCache;
  const existing=await env.DB.prepare("SELECT id FROM users WHERE username=? COLLATE NOCASE").bind(AI_USERNAME).first();
  if(existing){aiUserIdCache=existing.id;return existing.id;}
  const randomSecret=b64(crypto.getRandomValues(new Uint8Array(48)));
  // An unusable password hash (no salt:hash separator): login for the bot always fails with 401.
  await env.DB.prepare("INSERT OR IGNORE INTO users (id,username,password_hash) VALUES (?,?,?)").bind(AI_USER_ID,AI_USERNAME,randomSecret).run();
  const row=await env.DB.prepare("SELECT id FROM users WHERE username=? COLLATE NOCASE").bind(AI_USERNAME).first();
  aiUserIdCache=row?.id||AI_USER_ID;
  return aiUserIdCache;
}
function assistantRoomId(userId){return "ai-"+userId;}
async function ensureAssistantRoom(env,userId){
  if(!userId)return null;
  const botId=await ensureAssistantUser(env);
  const roomId=assistantRoomId(userId);
  const existing=await env.DB.prepare("SELECT 1 FROM room_members WHERE room_id=? AND user_id=?").bind(roomId,userId).first();
  if(existing)return roomId;
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO rooms (id,name,type,created_by) VALUES (?,?,?,?)").bind(roomId,AI_ROOM_NAME,"private",botId),
    env.DB.prepare("INSERT OR IGNORE INTO room_members (room_id,user_id,role) VALUES (?,?, 'owner')").bind(roomId,botId),
    env.DB.prepare("INSERT OR IGNORE INTO room_members (room_id,user_id,role) VALUES (?,?, 'member')").bind(roomId,userId)
  ]);
  return roomId;
}
function pickAiText(result){
  if(!result)return "";
  if(typeof result==="string")return result;
  if(typeof result.response==="string")return result.response;
  if(Array.isArray(result.choices)&&result.choices.length){const c=result.choices[0];return c?.message?.content||c?.text||"";}
  if(result.result&&typeof result.result.response==="string")return result.result.response;
  return "";
}
async function askWorkersAi(env,messages){
  if(!env.AI)return {text:"",error:"AI binding is not configured"};
  let lastError=null;
  for(const model of [AI_MODEL,...AI_FALLBACK_MODELS]){
    try{
      const result=await env.AI.run(model,{messages,max_tokens:AI_MAX_TOKENS,temperature:0.6});
      const text=pickAiText(result).trim();
      if(text)return {text,model};
      lastError=new Error("Empty response from "+model);
    }catch(error){
      lastError=error;
      console.error("Arka AI model failed:",model,String(error?.message||error).slice(0,200));
    }
  }
  return {text:"",error:String(lastError?.message||lastError||"unknown")};
}
async function respondWithAssistant(env,roomId,trigger){
  try{
    if(!env.AI){console.error("Arka assistant skipped: AI binding missing");return;}
    const botId=await ensureAssistantUser(env);
    if(trigger&&trigger.sender_id===botId)return;
    const {results:history}=await env.DB.prepare("SELECT m.body,m.created_at,u.username,m.sender_id FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.room_id=? ORDER BY m.created_at DESC LIMIT ?").bind(roomId,AI_HISTORY_LIMIT).all();
    const ordered=(history||[]).slice().reverse();
    const chat=[{role:"system",content:AI_SYSTEM_PROMPT}];
    for(const row of ordered){
      const isBot=row.sender_id===botId||String(row.username||"").toLowerCase()===AI_USERNAME;
      let content=String(row.body||"").trim();
      if(!content)continue;
      if(content.length>2000)content=content.slice(0,2000);
      const role=isBot?"assistant":"user";
      const last=chat[chat.length-1];
      if(chat.length>1&&last.role===role){last.content+="\n"+content;}
      else chat.push({role,content});
    }
    if(chat.length<2||chat[chat.length-1].role!=="user")return;
    const {text,error}=await askWorkersAi(env,chat);
    let reply=text;
    let isFallback=false;
    if(!reply){
      console.error("Arka AI unavailable:",error);
      isFallback=true;
      const lastMessage=await env.DB.prepare("SELECT m.body,m.sender_id,m.created_at FROM messages m WHERE m.room_id=? ORDER BY m.created_at DESC LIMIT 1").bind(roomId).first();
      if(lastMessage&&lastMessage.sender_id===botId&&lastMessage.body===AI_FALLBACK_REPLY&&(Date.now()-Date.parse(lastMessage.created_at))<120000)return;
      reply=AI_FALLBACK_REPLY;
    }
    reply=String(reply).trim().slice(0,3900);
    if(!reply)return;
    const message={id:id(),room_id:roomId,sender_id:botId,username:AI_USERNAME,body:reply,created_at:new Date().toISOString()};
    await env.DB.prepare("INSERT INTO messages (id,room_id,sender_id,body,created_at) VALUES (?,?,?,?,?)").bind(message.id,roomId,botId,reply,message.created_at).run();
    try{await broadcast(env,roomId,{type:"message",message});}catch(error){console.error("Arka assistant broadcast failed:",String(error?.message||error).slice(0,200));}
  }catch(error){
    console.error("Arka assistant error:",String(error?.stack||error).slice(0,400));
  }
}
// Mention keywords that call the assistant in groups (checked on a normalized copy of the text):
//   arka_ai (with or without @), @دستیار, دستیار آرکا, دستیار هوشمند, دستیار رسمی
// A bare «دستیار» without @ or «آرکا» does NOT trigger, to avoid answering normal conversation.
const AI_MENTION_NEEDLES=["@arka_ai","arka_ai","@دستیار","دستیار آرکا","دستیار هوشمند","دستیار رسمی"];
const AI_MENTION_WORD_CHAR=/[\u0621-\u064a\u066e\u066f\u0671-\u06d3\u06fa-\u06ffa-z0-9_]/;
function normalizeMentionText(text){
  return String(text||"").replace(/\u200c/g," ").replace(/[\u064a\u0649]/g,"ی").replace(/\u0643/g,"ک").replace(/\s+/g," ").trim().toLowerCase();
}
function mentionsAssistant(text){
  const value=normalizeMentionText(text);
  if(!value)return false;
  for(const needle of AI_MENTION_NEEDLES){
    let from=0;
    while(true){
      const idx=value.indexOf(needle,from);
      if(idx<0)break;
      const before=idx>0?value[idx-1]:"";
      const after=value[idx+needle.length]||"";
      if(!AI_MENTION_WORD_CHAR.test(before)&&!AI_MENTION_WORD_CHAR.test(after))return true;
      from=idx+1;
    }
  }
  return false;
}
async function maybeAnswerWithAssistant(env,roomId,room,auth,message){
  try{
    if(!room)return;
    if(String(auth.username||"").toLowerCase()===AI_USERNAME)return;
    const assistant=await env.DB.prepare("SELECT u.id FROM room_members bm JOIN users u ON u.id=bm.user_id WHERE bm.room_id=? AND u.username=? COLLATE NOCASE LIMIT 1").bind(roomId,AI_USERNAME).first();
    if(!assistant||assistant.id===auth.sub)return;
    if(room.type==="channel")return;
    const mentioned=mentionsAssistant(message.body);
    if(room.type==="private"||mentioned)await respondWithAssistant(env,roomId,message);
  }catch(error){
    console.error("Arka assistant scheduling error:",String(error?.message||error).slice(0,200));
  }
}

export default {
 async fetch(request,env,ctx){
  const url=new URL(request.url);
  if(!url.pathname.startsWith("/api/"))return env.ASSETS.fetch(request);
  if(!env.DB)return fail("D1 database is not configured.",503);
  if(request.method==="OPTIONS")return new Response(null,{status:204});
  if(url.pathname==="/api/health")return json({ok:true,service:"Arka Messenger API",realtime:!!env.ROOMS,ai:!!env.AI});

  if(url.pathname==="/api/register"&&request.method==="POST"){
   try {
   const {username,password}=await bodyOf(request);
   if(typeof username!=="string"||!/^[a-zA-Z0-9_]{3,24}$/.test(username))return fail("Username must be 3–24 letters, numbers or underscores.");
   if(typeof password!=="string"||password.length<10||password.length>128)return fail("Password must be 10–128 characters.");
   if(!env.JWT_SECRET)return fail("Server secret is not configured.",503);
   await ensureAssistantUser(env);
   if(username.toLowerCase()===AI_USERNAME)return fail("That username is already taken.",409);
   const user={id:id(),username},pw=await hashPassword(password);
   try{await env.DB.prepare("INSERT INTO users (id,username,password_hash) VALUES (?,?,?)").bind(user.id,username,pw.salt+":"+pw.hash).run();}
   catch{return fail("That username is already taken.",409);}
   try{await ensureAssistantRoom(env,user.id);}catch(error){console.error("Arka assistant room creation failed:",String(error?.message||error).slice(0,200));}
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
   try{await ensureAssistantRoom(env,user.id);}catch(error){console.error("Arka assistant room creation failed:",String(error?.message||error).slice(0,200));}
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
   let assistantRoomId=null;
   try{assistantRoomId=await ensureAssistantRoom(env,auth.sub);}catch(error){console.error("Arka assistant room creation failed:",String(error?.message||error).slice(0,200));}
   const {results}=await env.DB.prepare(`SELECT r.id,r.name,r.type,r.created_at,m.role AS role,(SELECT body FROM messages WHERE room_id=r.id ORDER BY created_at DESC LIMIT 1) AS last_message,EXISTS(SELECT 1 FROM room_members am JOIN users au ON au.id=am.user_id WHERE am.room_id=r.id AND au.username=? COLLATE NOCASE) AS is_ai FROM rooms r JOIN room_members m ON m.room_id=r.id WHERE m.user_id=? ORDER BY (r.id=?) DESC, r.created_at DESC`).bind(AI_USERNAME,auth.sub,assistantRoomId||"").all();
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
   if(typeof username!=="string"||!username.trim())return fail("Username is required.");
   const wanted=username.trim();
   const isAssistant=wanted.toLowerCase()===AI_USERNAME;
   // Make sure the official assistant account exists before looking it up.
   if(isAssistant){try{await ensureAssistantUser(env);}catch(error){console.error("Arka assistant user setup failed:",String(error?.message||error).slice(0,200));}}
   const target=await env.DB.prepare("SELECT id,username FROM users WHERE username=? COLLATE NOCASE").bind(wanted).first();
   if(!target)return fail(isAssistant?"Arka assistant is not available right now.":"User not found.",isAssistant?503:404);
   if(room.type==="private"){
    const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM room_members WHERE room_id=?").bind(roomId).first();
    if(count.n>=2)return fail("A private conversation can only have two members.",409);
   }
   const already=await env.DB.prepare("SELECT 1 FROM room_members WHERE room_id=? AND user_id=?").bind(roomId,target.id).first();
   if(already)return fail(isAssistant?"Arka assistant is already a member of this room.":"This user is already a member.",409);
   try{await env.DB.prepare("INSERT INTO room_members (room_id,user_id,role) VALUES (?,?, 'member')").bind(roomId,target.id).run();}
   catch{return fail(isAssistant?"Arka assistant is already a member of this room.":"This user is already a member.",409);}
   let welcome=null;
   if(isAssistant){
    // Let everyone in the room see right away that the assistant joined.
    const text="سلام! من دستیار رسمی آرکا هستم و به این گفت‌وگو اضافه شدم. هر وقت با @arka_ai یا «دستیار آرکا» منشنم کنید، جواب می‌دهم.";
    const welcomeMessage={id:id(),room_id:roomId,sender_id:target.id,username:AI_USERNAME,body:text,created_at:new Date().toISOString()};
    try{
     await env.DB.prepare("INSERT INTO messages (id,room_id,sender_id,body,created_at) VALUES (?,?,?,?,?)").bind(welcomeMessage.id,roomId,target.id,text,welcomeMessage.created_at).run();
     try{await broadcast(env,roomId,{type:"message",message:welcomeMessage});}catch(error){console.error("Arka assistant welcome broadcast failed:",String(error?.message||error).slice(0,200));}
     welcome=welcomeMessage;
    }catch(error){console.error("Arka assistant welcome failed:",String(error?.message||error).slice(0,200));}
   }
   return json({added:{id:target.id,username:target.username},assistant:isAssistant,welcome},201);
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
    if(ctx&&typeof ctx.waitUntil==="function")ctx.waitUntil(maybeAnswerWithAssistant(env,roomId,room,auth,message));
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
