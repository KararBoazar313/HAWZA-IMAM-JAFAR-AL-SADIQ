/* Top-bar notification inbox for the Hawza app. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const profile = () => typeof currentProfile !== "undefined" ? currentProfile : null;
  const esc = value => typeof window.hEsc === "function" ? window.hEsc(String(value ?? "")) : String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  let timer=null,busy=false,profileId=null,seen=new Set(),first=true,messageTimer=null;

  function mount(){
    const actions=document.querySelector(".top-actions");if(!actions||$("hawzaNotificationsButton"))return;
    const button=document.createElement("button");button.id="hawzaNotificationsButton";button.type="button";button.className="iconbtn hawza-notifications-button";button.setAttribute("aria-label","الإشعارات");
    button.innerHTML='🔔 <span id="hawzaNotificationBadge" class="hawza-notification-badge hidden">0</span>';
    button.addEventListener("click",()=>{const p=$("hawzaNotificationPanel");p.classList.toggle("hidden");if(!p.classList.contains("hidden"))refresh(false);});actions.insertBefore(button,actions.firstChild);
    const panel=document.createElement("aside");panel.id="hawzaNotificationPanel";panel.className="hawza-notification-panel hidden";
    panel.innerHTML='<div class="hawza-notification-head"><b>آخر الإشعارات</b><button type="button" id="hawzaNotificationClose" class="btn soft">إغلاق</button></div><div id="hawzaNotificationList" class="hawza-notification-list"><p class="muted">سجّل الدخول لعرض الإشعارات.</p></div><div class="hawza-notification-actions"><button type="button" class="btn soft" id="hawzaEnableSystemNotifications">تفعيل تنبيهات الجهاز</button><button type="button" class="btn primary" id="hawzaAllNotifications">عرض الرسائل والتنبيهات</button></div>';
    document.body.appendChild(panel);
    $("hawzaNotificationClose").addEventListener("click",()=>panel.classList.add("hidden"));
    $("hawzaEnableSystemNotifications").addEventListener("click",async()=>{
      if(!("Notification" in window))return window.toast?.("هذا المتصفح لا يدعم تنبيهات الجهاز.");
      try{const p=await Notification.requestPermission();window.toast?.(p==="granted"?"تم تفعيل تنبيهات الجهاز عندما يكون التطبيق مفتوحاً.":"لم يتم السماح بتنبيهات الجهاز.");}
      catch{window.toast?.("تعذر طلب الإذن.");}
    });
    $("hawzaAllNotifications").addEventListener("click",()=>{panel.classList.add("hidden");window.showPage?.("messages");});
  }
  function showAlert(item){
    let el=$("hawzaLiveNotificationToast");if(!el){el=document.createElement("div");el.id="hawzaLiveNotificationToast";el.className="hawza-live-notification-toast";document.body.appendChild(el);}
    el.innerHTML='<b>'+esc(item.title||"إشعار جديد")+'</b><span>'+esc(item.body||"لديك تحديث في الحوزة.")+'</span>';
    el.classList.add("visible");clearTimeout(el.hideTimer);el.hideTimer=setTimeout(()=>el.classList.remove("visible"),5200);
  }
  async function markRead(id){
    const p=profile();if(!p||!window.hawzaClient)return;
    try{const r=await window.hawzaClient.from("notifications").update({read_at:new Date().toISOString()}).eq("id",id).eq("recipient_id",p.id);if(r.error)throw r.error;await refresh(false);}
    catch(e){window.toast?.(e.message||"تعذر تحديث الإشعار.");}
  }
  window.hawzaMarkNotificationRead=markRead;
  async function refresh(initial){
    const p=profile();if(busy||!p?.id||!window.hawzaClient)return;busy=true;
    try{
      const r=await window.hawzaClient.from("notifications").select("id,title,body,created_at,read_at,target_type,target_id").eq("recipient_id",p.id).order("created_at",{ascending:false}).limit(20);
      if(r.error)throw r.error;const rows=r.data||[],fresh=rows.filter(x=>!seen.has(x.id));
      if(initial||first){seen=new Set(rows.map(x=>x.id));first=false;}
      else fresh.slice(0,3).reverse().forEach(x=>{showAlert(x);if("Notification" in window&&Notification.permission==="granted"&&document.visibilityState!=="visible")try{new Notification(x.title||"تنبيه الحوزة",{body:x.body||"لديك إشعار جديد.",tag:x.id});}catch{};seen.add(x.id);});
      const badge=$("hawzaNotificationBadge"),unread=rows.filter(x=>!x.read_at).length;
      if(badge){badge.textContent=unread>99?"99+":String(unread);badge.classList.toggle("hidden",!unread);}
      const b=$("hawzaNotificationsButton");if(b)b.style.display="inline-flex";
      const list=$("hawzaNotificationList");
      if(list)list.innerHTML=rows.length?rows.slice(0,15).map(x=>'<div class="hawza-notification-item '+(x.read_at?"read":"unread")+'"><div><b>'+esc(x.title)+'</b><small>'+esc(new Date(x.created_at).toLocaleString("ar-IQ"))+'</small><p>'+esc(x.body||"")+'</p></div>'+(x.read_at?'<span class="tag">مقروء</span>':'<button class="btn soft" type="button" onclick="hawzaMarkNotificationRead(\''+esc(x.id)+'\')">قراءة</button>')+'</div>').join(""):'<p class="muted" style="padding:14px">ماكو إشعارات جديدة حالياً.</p>';
    }catch{const list=$("hawzaNotificationList");if(list)list.innerHTML='<p class="muted" style="padding:14px">تعذر تحميل الإشعارات حالياً.</p>';}
    finally{busy=false;}
  }
  function stop(){clearInterval(timer);timer=null;profileId=null;seen=new Set();first=true;if($("hawzaNotificationsButton"))$("hawzaNotificationsButton").style.display="none";$("hawzaNotificationPanel")?.classList.add("hidden");}
  function start(){const p=profile();if(!p?.id||!window.hawzaClient){stop();return;}if(profileId!==p.id){clearInterval(timer);profileId=p.id;seen=new Set();first=true;refresh(true);}if(!timer)timer=setInterval(()=>refresh(false),12000);}
  function syncMessages(){const active=typeof current!=="undefined"&&current==="messages";if(!active){clearInterval(messageTimer);messageTimer=null;return;}if(!messageTimer)messageTimer=setInterval(()=>{if(typeof current!=="undefined"&&current==="messages")window.renderMessagesPage?.();},15000);}
  function styles(){if($("hawzaNotificationStyles"))return;const s=document.createElement("style");s.id="hawzaNotificationStyles";s.textContent='.hawza-notifications-button{position:relative;min-width:42px;justify-content:center}.hawza-notification-badge{position:absolute;top:-6px;right:-5px;min-width:18px;height:18px;padding:0 4px;border-radius:20px;background:#b33d46;color:white;font-size:10px;display:grid;place-items:center;border:2px solid white}.hawza-notification-panel{position:fixed;top:82px;left:16px;width:min(420px,calc(100vw - 24px));max-height:72vh;overflow:auto;background:white;border:1px solid #dfe9e8;border-radius:18px;box-shadow:0 18px 55px #0b343322;z-index:200;padding:14px;direction:rtl}.hawza-notification-panel.hidden{display:none!important}.hawza-notification-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;color:#082f3a}.hawza-notification-list{display:grid;gap:8px;margin-bottom:12px}.hawza-notification-item{display:flex;align-items:flex-start;gap:10px;padding:11px;border:1px solid #e8eeee;border-radius:13px;background:#fbfdfd}.hawza-notification-item.unread{background:#eff8f5;border-color:#cfe7df}.hawza-notification-item>div{flex:1;min-width:0}.hawza-notification-item b{display:block;font-size:12px}.hawza-notification-item small{display:block;color:#809498;font-size:9px;margin:4px 0}.hawza-notification-item p{font-size:11px;line-height:1.7;margin:4px 0 0;color:#426167;overflow-wrap:anywhere}.hawza-notification-actions{display:grid;gap:8px}.hawza-live-notification-toast{position:fixed;top:88px;left:50%;transform:translate(-50%,-16px);opacity:0;pointer-events:none;z-index:250;width:min(520px,calc(100vw - 28px));background:#0b373b;color:white;padding:13px 17px;border-radius:15px;box-shadow:0 12px 35px #0b343344;display:grid;gap:5px;transition:opacity .2s,transform .2s;direction:rtl}.hawza-live-notification-toast.visible{opacity:1;transform:translate(-50%,0)}.hawza-live-notification-toast b{font-size:12px}.hawza-live-notification-toast span{font-size:11px;color:#d4e8e4;line-height:1.6}@media(max-width:650px){.hawza-notification-panel{top:72px;left:8px;width:calc(100vw - 16px)}.hawza-live-notification-toast{top:74px}}';document.head.appendChild(s);}
  function init(){styles();mount();start();syncMessages();}
  if(typeof window.showPage==="function"&&!window.showPage.__hawzaNotifHook){const old=window.showPage,fn=function(){const r=old.apply(this,arguments);start();syncMessages();return r;};fn.__hawzaNotifHook=true;window.showPage=fn;}
  if(typeof window.neonLogout==="function"&&!window.neonLogout.__hawzaNotifHook){const old=window.neonLogout,fn=async function(){stop();clearInterval(messageTimer);messageTimer=null;return await old.apply(this,arguments);};fn.__hawzaNotifHook=true;window.neonLogout=fn;}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
