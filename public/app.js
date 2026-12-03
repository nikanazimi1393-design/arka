const $ = s => document.querySelector(s);
let token = localStorage.getItem("arka_token");
let currentUser = null, rooms = [], activeRoom = null, mode = "login", poller = null, lastMessageCount = 0;
const api = async (path, options = {}) => {
  const response = await fetch("/api" + path, { ...options, headers: { "content-type":"application/json", ...(token ? { authorization:"Bearer "+token } : {}), ...(options.headers||{}) } });
  const data = await response.json().catch(()=>({error:"Unexpected server response"}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
};
function authMode(next){mode=next;document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.mode===mode));$("#authSubmit").textContent=mode==="login"?"Sign in":"Create account";$("#password").autocomplete=mode==="login"?"current-password":"new-password";$("#authError").textContent="";}
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>authMode(b.dataset.mode)));
$("#authForm").addEventListener("submit",async e=>{e.preventDefault();$("#authError").textContent="";try{const data=await api("/"+mode,{method:"POST",body:JSON.stringify({username:$("#username").value.trim(),password:$("#password").value})});token=data.token;localStorage.setItem("arka_token",token);await boot();}catch(err){$("#authError").textContent=err.message;}});
function showApp(){ $("#authView").classList.add("hidden");$("#appView").classList.remove("hidden");$("#profileName").textContent=currentUser.username;$("#avatar").textContent=currentUser.username[0].toUpperCase();}
function showAuth(){ $("#appView").classList.add("hidden");$("#authView").classList.remove("hidden");}
async function boot(){try{currentUser=await api("/me");showApp();await loadRooms();}catch{token=null;localStorage.removeItem("arka_token");showAuth();}}
async function loadRooms(){const data=await api("/rooms");rooms=data.rooms;renderRooms();}
function renderRooms(){const q=$("#roomSearch").value.toLowerCase();$("#roomList").innerHTML="";rooms.filter(r=>r.name.toLowerCase().includes(q)).forEach(r=>{const b=document.createElement("button");b.className="room-item"+(activeRoom?.id===r.id?" active":"");const a=document.createElement("span");a.className="avatar";a.textContent=r.name[0].toUpperCase();const info=document.createElement("span");info.className="room-info";const title=document.createElement("strong");title.textContent=r.name;const sub=document.createElement("small");sub.textContent=r.last_message||r.type;info.append(title,sub);b.append(a,info);b.addEventListener("click",()=>openRoom(r));$("#roomList").append(b);});}
$("#roomSearch").addEventListener("input",renderRooms);
async function openRoom(room){activeRoom=room;$("#emptyState").classList.add("hidden");$("#chatView").classList.remove("hidden");$("#roomTitle").textContent=room.name;$("#roomType").textContent=room.type;$("#roomAvatar").textContent=room.name[0].toUpperCase();renderRooms();await loadMessages();if(poller)clearInterval(poller);poller=setInterval(loadMessages,3000);}
async function loadMessages(){if(!activeRoom)return;try{const data=await api("/rooms/"+activeRoom.id+"/messages");if(data.messages.length===lastMessageCount)return;lastMessageCount=data.messages.length;const box=$("#messages");box.innerHTML="";data.messages.forEach(m=>{const el=document.createElement("article");el.className="bubble"+(m.username===currentUser.username?" mine":"");const who=document.createElement("small");who.textContent=m.username+" · "+new Date(m.created_at).toLocaleTimeString();const text=document.createElement("div");text.textContent=m.body;el.append(who,text);box.append(el);});box.scrollTop=box.scrollHeight;}catch(err){console.error(err);}}
$("#messageForm").addEventListener("submit",async e=>{e.preventDefault();if(!activeRoom)return;const input=$("#messageInput"),body=input.value.trim();if(!body)return;input.value="";try{await api("/rooms/"+activeRoom.id+"/messages",{method:"POST",body:JSON.stringify({body})});await loadMessages();await loadRooms();}catch(err){alert(err.message);input.value=body;}});
$("#newRoom").addEventListener("click",()=>$("#roomDialog").showModal());
$("#roomForm").addEventListener("submit",async e=>{e.preventDefault();try{const room=await api("/rooms",{method:"POST",body:JSON.stringify({name:$("#roomName").value.trim(),type:$("#roomTypeSelect").value})});$("#roomDialog").close();$("#roomName").value="";await loadRooms();const created=rooms.find(r=>r.id===room.id)||room;openRoom(created);}catch(err){alert(err.message);}});
$("#logout").addEventListener("click",()=>{if(poller)clearInterval(poller);token=null;localStorage.removeItem("arka_token");activeRoom=null;showAuth();});
boot();
