import {ASSET_ROOT, fmtTime, fmtAge, initials, hashHue} from "./utils.js";
import {state} from "./state.js";

const byId = id => document.getElementById(id);
const put = (id, text) => { byId(id).textContent = text; };
const titles = {chat:"Room transcript", packets:"Packet activity", nodes:"Heard nodes",
  health:"Pulse", radio:"Radio console", observer:"Observer link"};
let previous = "", lastMessage = 0, lastPacket = 0;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function pill(id, ok, label) {
  const d = byId(id);
  d.className = "pill " + (ok ? "ok" : "warn");
  d.lastElementChild.textContent = label;
}

function chat(s, limit) {
  if (!s.chat_shared) return [el("p", "empty-state", "The operator has not enabled room chat sharing.")];
  if (!s.messages.length) return [el("p", "empty-state", "No room posts received yet.")];
  return s.messages.slice(0,limit).reverse().map(m => {
    const row = el("article", "message"), avatar = el("div","avatar",initials(m.sender));
    avatar.style.setProperty("--avatar-hue",hashHue(m.sender));
    const body = el("div","message-body"), meta = el("div","message-meta");
    meta.append(el("strong","",m.sender),el("span","",fmtTime(m.ts)));
    body.append(meta,el("div","message-text",m.text)); row.append(avatar,body);
    return row;
  });
}

function kv(label, value, zoom=false) {
  const row = el("div",zoom ? "zoom-kv" : "kv");
  row.append(el("span","",label),el("strong","",value));
  return row;
}

function rows(panel,s,zoom=false) {
  const demo = s.mode === "demo", max = zoom ? 120 : 6;
  if (panel === "chat") return chat(s,zoom ? 100 : 12);
  if (panel === "nodes") return s.nodes.length ? s.nodes.slice(0,max).map(n => {
    const row=el("div",zoom?"zoom-node":"node-mini"), icon=el("span","avatar",initials(n.label)), d=el("div");
    icon.style.setProperty("--avatar-hue",hashHue(n.label));
    d.append(el("strong","",n.label),el("span","",n.role+" · "+fmtAge(n.ts)));row.append(icon,d);return row;
  }) : [el("p","empty-state","No node adverts received.")];
  if (panel === "packets") return s.packets.length ? s.packets.slice(0,max).map(p=>{
    const row=el("div",zoom?"zoom-row":"mini-row");
    row.append(el("span","",fmtTime(p.ts)),el("strong","",p.direction.toUpperCase()+" · type "+p.kind),
      el("em","",p.snr==null?"":p.snr+" dB"),el("code","",p.rssi==null?"":p.rssi+" dBm"));
    return row;
  }) : [el("p","empty-state","No packet metadata received.")];
  const data = panel==="health" ? [["Room posts",s.messages.length],["Packet samples",s.packets.length],["Heard nodes",s.nodes.length]] :
    panel==="radio" ? [["Input",demo?"Synthetic fixture":"Local USB"],["Serial",s.serial],["Writes","None"]] :
    [["Room chat",s.chat_shared?(demo?"Demo only":"Sharing enabled"):"Not shared"],["Storage","In memory"],["Last event",fmtAge(s.last_event)]];
  return data.map(([k,v])=>kv(k,v,zoom));
}

function fillChat(id,s,n) {
  const host=byId(id), atEnd=host.scrollTop+host.clientHeight>=host.scrollHeight-4;
  host.replaceChildren(...chat(s,n));
  if(atEnd) host.scrollTop=host.scrollHeight;
}

export function renderAll(reason) {
  const s=state.page;
  if (state.offline || !s) {
    pill("service-state",false,"Viewer offline");
    const notice=s?"Viewer disconnected · showing earlier data":"No snapshot available";
    put("mobile-console-subtitle",notice);put("operator-ticker-text",notice);put("mobile-console-ticker",notice);
    if(!s)return;
  }
  const demo=s.mode==="demo", signal=s.serial==="connected", mode=demo?"Demo · synthetic data":"USB room viewer";
  if(!state.offline){
    pill("service-state",true,demo?"Demo":"Viewer online");put("mobile-console-subtitle",mode);put("operator-ticker-text",mode);put("mobile-console-ticker",mode);
  }
  pill("serial-state",signal,demo?"No radio":"USB "+s.serial);
  pill("chat-state",s.chat_shared,s.chat_shared?(demo?"Sample chat":"Chat shared"):"Chat private");
  put("chat-note",demo?"demo":s.chat_shared?"shared":"private");
  put("room-iata",mode);put("room-radio",demo?"No hardware connected":"Read only");
  put("room-meta",mode);put("export-summary",demo?"Example events":"KLJSON v1");
  put("node-count",s.nodes.length);put("packet-note",s.packets.length+" cached");
  const digits=String(s.messages.length).padStart(6,"0");
  const counter=byId("message-counter").querySelector(".counter-digits");
  if(counter.textContent.trim()!==digits) counter.replaceChildren(...[...digits].map(v=>el("span","counter-digit",v)));
  const signature=[s.mode,s.chat_shared,s.serial,s.messages[0]?.id,s.packets[0]?.id,s.nodes[0]?.id].join("/");
  if (signature!==previous){
    fillChat("screen-chat-content",s,12);fillChat("mobile-chat-messages",s,100);fillChat("readable-messages",s,100);
    for(const id of ["packets","nodes","health","radio","observer"])
      byId("screen-"+id+"-content").replaceChildren(...rows(id,s));
    if(previous && s.messages[0]?.id>lastMessage) byId("krab-avatar").src=ASSET_ROOT+"character/krab-avatar-reading.png";
    else byId("krab-avatar").src=ASSET_ROOT+"character/krab-avatar-idle.png";
    if(previous && s.packets[0]?.id>lastPacket && !matchMedia("(prefers-reduced-motion: reduce)").matches){
      const burst=byId("packet-burst");
      burst.src=ASSET_ROOT+"effects/packet-burst-"+(s.packets[0].id%3+1)+".png";
      burst.classList.remove("active");void burst.offsetWidth;burst.classList.add("active");
    }
    lastMessage=s.messages[0]?.id??0;lastPacket=s.packets[0]?.id??0;
  }
  if(state.activePanel && (signature!==previous || reason==="zoom")){
    put("zoom-title",titles[state.activePanel]);put("zoom-meta",mode);
    byId("zoom-content").replaceChildren(...rows(state.activePanel,s,true));
  }
  previous=signature;
}
