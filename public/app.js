const errorTranslations={
  "Invalid username or password":"نام کاربری یا گذرواژه نادرست است",
  "Username already exists":"این نام کاربری قبلاً ثبت شده است",
  "Username must be 3-24 characters":"نام کاربری باید بین ۳ تا ۲۴ نویسه باشد",
  "Username must be 3-24 letters, numbers or underscores":"نام کاربری باید ۳ تا ۲۴ نویسه و فقط شامل حروف انگلیسی، عدد یا زیرخط (_) باشد",
  "Password must be at least 10 characters":"گذرواژه باید دست‌کم ۱۰ نویسه داشته باشد",
  "Unauthorized":"برای ادامه وارد حساب شوید",
  "Please sign in.":"برای ادامه وارد حساب شوید",
  "Room not found":"گفت‌وگو پیدا نشد",
  "Room not found or access denied.":"گفت‌وگو پیدا نشد یا به آن دسترسی ندارید",
  "User not found":"کاربر پیدا نشد",
  "User not found.":"کاربری با این نام کاربری پیدا نشد",
  "Username is required.":"نام کاربری را وارد کنید",
  "Request failed":"درخواست انجام نشد",
  "Only room owners and admins can invite members.":"فقط مالک یا مدیر گفت‌وگو می‌تواند عضو دعوت کند",
  "A private conversation can only have two members.":"گفت‌وگوی خصوصی فقط می‌تواند دو عضو داشته باشد",
  "This user is already a member.":"این کاربر از قبل عضو این گفت‌وگو است",
  "Arka assistant is already a member of this room.":"دستیار رسمی آرکا از قبل عضو این گفت‌وگو است",
  "Arka assistant is not available right now.":"دستیار رسمی آرکا الان در دسترس نیست؛ کمی بعد دوباره امتحان کنید",
  "Room name must be 1–60 characters.":"نام گفت‌وگو باید بین ۱ تا ۶۰ نویسه باشد",
  "Message must be 1–4000 characters.":"متن پیام باید بین ۱ تا ۴۰۰۰ نویسه باشد",
  "Only channel admins can post.":"فقط مدیران کانال می‌توانند پیام بفرستند"
};
function translateError(message){return errorTranslations[message]||message;}
const $=s=>document.querySelector(s);
const AI_USERNAME="arka_ai";
let token=localStorage.getItem("arka_token"),currentUser=null,rooms=[],activeRoom=null,mode="login",socket=null,poller=null,lastMessageId=null;
const seenMessages=new Set();
let noticeTimer=null;
const api=async(path,options={})=>{
  const response=await fetch("/api"+path,{...options,headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{}),...(options.headers||{})}});
  const raw=await response.text();
  let data;
  try{data=JSON.parse(raw);}catch{const preview=raw.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,160);throw new Error("پاسخ نامعتبر از سرور (HTTP "+response.status+"). "+(preview||"بدون جزئیات"));}
  if(!response.ok)throw new Error(translateError(data.error||"درخواست انجام نشد"));
  return data;
};
function notify(text){
  const el=$("#notice");if(!el)return;
  el.textContent=text;el.classList.remove("hidden");
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>el.classList.add("hidden"),4500);
}
function authMode(next){
  mode=next;
  document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.mode===mode));
  $("#authSubmit").textContent=mode==="login"?"ورود":"ساخت حساب";
  $("#password").autocomplete=mode==="login"?"current-password":"new-password";
  $("#authError").textContent="";
}
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>authMode(b.dataset.mode)));
$("#authForm").addEventListener("submit",async e=>{
  e.preventDefault();$("#authError").textContent="";
  try{const data=await api("/"+mode,{method:"POST",body:JSON.stringify({username:$("#username").value.trim(),password:$("#password").value})});token=data.token;localStorage.setItem("arka_token",token);await boot();}
  catch(err){$("#authError").textContent=translateError(err.message);}
});
function showApp(){$("#authView").classList.add("hidden");$("#appView").classList.remove("hidden");$("#profileName").textContent=currentUser.username;$("#avatar").textContent=currentUser.username[0].toUpperCase();}
function showAuth(){$("#appView").classList.add("hidden");$("#authView").classList.remove("hidden");}
async function boot(){try{currentUser=await api("/me");showApp();await loadRooms();}catch{token=null;localStorage.removeItem("arka_token");showAuth();}}
async function loadRooms(){const data=await api("/rooms");rooms=data.rooms;renderRooms();}
function canManage(room){return !!room&&(!room.role||room.role==="owner"||room.role==="admin");}
function roomTypeLabel(room){
  if(!room)return"";
  if(room.type==="private"&&room.is_ai)return"دستیار رسمی آرکا";
  const names={private:"خصوصی",group:"گروه",channel:"کانال"};
  const base=names[room.type]||room.type;
  if(room.type==="group"&&room.is_ai)return base+" · با دستیار رسمی";
  return base;
}
function renderRooms(){
  const q=$("#roomSearch").value.toLowerCase();
  $("#roomList").innerHTML="";
  rooms.filter(r=>r.name.toLowerCase().includes(q)).forEach(r=>{
    const b=document.createElement("button");
    b.className="room-item"+(activeRoom?.id===r.id?" active":"");
    const a=document.createElement("span");a.className="avatar";a.textContent=r.name[0].toUpperCase();
    const info=document.createElement("span");info.className="room-info";
    const title=document.createElement("strong");title.textContent=r.name;
    if(r.is_ai){const badge=document.createElement("span");badge.className="bot-badge";badge.textContent=r.type==="private"?"دستیار رسمی":"با دستیار";title.append(" ",badge);}
    const sub=document.createElement("small");
    sub.textContent=r.last_message||(r.type==="private"&&r.is_ai?"دستیار رسمی آرکا":roomTypeLabel(r));
    info.append(title,sub);b.append(a,info);
    b.addEventListener("click",()=>openRoom(r));
    $("#roomList").append(b);
  });
}
$("#roomSearch").addEventListener("input",renderRooms);
function closeLive(){if(socket){socket.close();socket=null;}if(poller){clearInterval(poller);poller=null;}}
function refreshRoomActions(){
  if(!activeRoom)return;
  const isGroup=activeRoom.type==="group",manage=canManage(activeRoom);
  $("#inviteMember").classList.toggle("hidden",!manage);
  $("#addAssistant").classList.toggle("hidden",!(isGroup&&manage&&!activeRoom.is_ai));
  $("#assistantState").classList.toggle("hidden",!(isGroup&&activeRoom.is_ai));
}
async function openRoom(room){
  closeLive();activeRoom=room;lastMessageId=null;seenMessages.clear();
  $("#messages").innerHTML="";$("#emptyState").classList.add("hidden");$("#chatView").classList.remove("hidden");
  $("#roomTitle").textContent=room.name;
  $("#roomType").textContent=roomTypeLabel(room);
  $("#roomAvatar").textContent=room.name[0].toUpperCase();
  refreshRoomActions();renderRooms();
  await loadMessages();connectLive(room);
}
async function loadMessages(){
  if(!activeRoom)return;
  try{const data=await api("/rooms/"+activeRoom.id+"/messages");const box=$("#messages");box.innerHTML="";seenMessages.clear();data.messages.forEach(m=>appendMessage(m));box.scrollTop=box.scrollHeight;}
  catch(err){console.error(err);}
}
function appendMessage(m){
  if(!m||!m.id||seenMessages.has(m.id))return;
  seenMessages.add(m.id);lastMessageId=m.id;
  const box=$("#messages"),el=document.createElement("article");
  const isAi=String(m.username||"").toLowerCase()===AI_USERNAME;
  el.className="bubble"+(m.username===currentUser.username?" mine":"")+(isAi?" from-ai":"");
  const who=document.createElement("small");
  const stamp=new Date(m.created_at).toLocaleTimeString();
  if(isAi){const badge=document.createElement("span");badge.className="bot-badge";badge.textContent="دستیار رسمی";who.append("دستیار هوشمند آرکا ",badge," · "+stamp);}
  else who.textContent=m.username+" · "+stamp;
  const text=document.createElement("div");text.textContent=m.body;
  el.append(who,text);box.append(el);box.scrollTop=box.scrollHeight;
}
function connectLive(room){
  if(!token)return;
  const scheme=location.protocol==="https:"?"wss:":"ws:";
  socket=new WebSocket(scheme+"//"+location.host+"/api/rooms/"+room.id+"/socket",["arka","auth."+token]);
  socket.addEventListener("message",event=>{try{const data=JSON.parse(event.data);if(data.type==="message")appendMessage(data.message);}catch{}});
  socket.addEventListener("close",()=>{if(activeRoom?.id===room.id&&!poller)poller=setInterval(loadMessages,5000);});
  socket.addEventListener("open",()=>{if(poller){clearInterval(poller);poller=null;}});
}
$("#messageForm").addEventListener("submit",async e=>{
  e.preventDefault();if(!activeRoom)return;
  const input=$("#messageInput"),body=input.value.trim();if(!body)return;
  input.value="";
  try{await api("/rooms/"+activeRoom.id+"/messages",{method:"POST",body:JSON.stringify({body})});await loadRooms();}
  catch(err){alert(translateError(err.message));input.value=body;}
});
$("#newRoom").addEventListener("click",()=>$("#roomDialog").showModal());
$("#roomForm").addEventListener("submit",async e=>{
  e.preventDefault();
  try{const room=await api("/rooms",{method:"POST",body:JSON.stringify({name:$("#roomName").value.trim(),type:$("#roomTypeSelect").value})});$("#roomDialog").close();$("#roomName").value="";await loadRooms();openRoom(rooms.find(r=>r.id===room.id)||room);}
  catch(err){alert(translateError(err.message));}
});
$("#inviteMember").addEventListener("click",async()=>{
  if(!activeRoom)return;
  const username=prompt("نام کاربری دقیق فردی را که می‌خواهید دعوت کنید وارد کنید:");
  if(!username)return;
  try{await api("/rooms/"+activeRoom.id+"/members",{method:"POST",body:JSON.stringify({username:username.trim()})});notify("عضو به گفت‌وگو اضافه شد.");await loadRooms();}
  catch(err){notify(err.message);}
});
$("#addAssistant").addEventListener("click",async()=>{
  if(!activeRoom)return;
  const btn=$("#addAssistant");btn.disabled=true;
  try{
    await api("/rooms/"+activeRoom.id+"/members",{method:"POST",body:JSON.stringify({username:AI_USERNAME})});
    notify("دستیار رسمی آرکا به گروه اضافه شد.");
  }catch(err){
    if(String(err.message||"").includes("از قبل عضو"))notify("دستیار رسمی آرکا از قبل عضو این گروه است.");
    else notify(translateError(String(err.message||"درخواست انجام نشد")));
  }
  btn.disabled=false;
  try{
    await loadRooms();
    const fresh=rooms.find(r=>r.id===activeRoom?.id);
    if(fresh)activeRoom=fresh;
    if(activeRoom){$("#roomType").textContent=roomTypeLabel(activeRoom);refreshRoomActions();renderRooms();await loadMessages();}
  }catch(err){console.error(err);}
});
$("#logout").addEventListener("click",()=>{closeLive();token=null;localStorage.removeItem("arka_token");activeRoom=null;showAuth();});
boot();
