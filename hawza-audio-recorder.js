/* Browser microphone recorder for lesson audio attachments. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  let recorder=null,stream=null,chunks=[],limitTimer=null;
  function mount(){
    const input=$("lessonNewAudio");if(!input||input.dataset.hawzaRecorder==="1")return;
    input.dataset.hawzaRecorder="1";
    const box=document.createElement("div");box.className="hawza-audio-recorder";
    box.innerHTML='<div class="actions"><button class="btn soft" id="hawzaRecordStart" type="button">🎙 بدء التسجيل الصوتي</button><button class="btn soft" id="hawzaRecordStop" type="button" disabled>إيقاف وإرفاق</button><span class="muted" id="hawzaRecordState">يمكنك التسجيل أو اختيار ملف صوتي.</span></div><audio id="hawzaRecordPreview" controls class="hidden" style="width:100%;margin-top:10px"></audio><small class="muted">حد الملف 4 ميغابايت، ولا يُرسل إلا مع نشر الدرس.</small>';
    input.parentElement.appendChild(box);
    $("hawzaRecordStart").addEventListener("click",start);
    $("hawzaRecordStop").addEventListener("click",()=>{if(recorder?.state==="recording")recorder.stop();});
  }
  async function start(){
    const state=$("hawzaRecordState");
    try{
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error("التسجيل غير مدعوم بهذا المتصفح؛ اختَر ملفاً صوتياً بدلاً منه.");
      stream=await navigator.mediaDevices.getUserMedia({audio:true});chunks=[];
      const mime=MediaRecorder.isTypeSupported("audio/webm;codecs=opus")?"audio/webm;codecs=opus":"";
      recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);
      recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);if(chunks.reduce((n,x)=>n+x.size,0)>3500000)recorder?.stop();};
      recorder.onstop=finish;recorder.start(700);
      $("hawzaRecordStart").disabled=true;$("hawzaRecordStop").disabled=false;
      if(state)state.textContent="جارٍ التسجيل… اضغط إيقاف عند الاكتمال.";
      limitTimer=setTimeout(()=>{if(recorder?.state==="recording")recorder.stop();},180000);
    }catch(e){stream?.getTracks().forEach(t=>t.stop());stream=null;if(state)state.textContent=e.message;window.toast?.(e.message);}
  }
  function finish(){
    clearTimeout(limitTimer);limitTimer=null;stream?.getTracks().forEach(t=>t.stop());stream=null;
    $("hawzaRecordStart")&&($("hawzaRecordStart").disabled=false);$("hawzaRecordStop")&&($("hawzaRecordStop").disabled=true);
    const type=recorder?.mimeType||"audio/webm",blob=new Blob(chunks,{type});recorder=null;chunks=[];
    const state=$("hawzaRecordState");
    if(!blob.size){if(state)state.textContent="لم يُسجّل صوت.";return;}
    if(blob.size>4*1024*1024){if(state)state.textContent="التسجيل أكبر من 4 ميغابايت؛ قلّل مدته.";window.toast?.("حجم التسجيل تجاوز 4 ميغابايت.");return;}
    try{
      const file=new File([blob],"hawza-audio-"+Date.now()+(type.includes("mp4")?".m4a":".webm"),{type});
      const transfer=new DataTransfer();transfer.items.add(file);$("lessonNewAudio").files=transfer.files;
      const preview=$("hawzaRecordPreview"),src=URL.createObjectURL(blob);
      if(preview){if(preview.dataset.url)URL.revokeObjectURL(preview.dataset.url);preview.dataset.url=src;preview.src=src;preview.classList.remove("hidden");}
      if(state)state.textContent="التسجيل جاهز للإرفاق مع الدرس.";window.toast?.("تم إرفاق التسجيل الصوتي بالدرس.");
    }catch{if(state)state.textContent="تعذر إرفاق التسجيل؛ اختَر ملفاً صوتياً يدوياً.";}
  }
  function init(){mount();const root=$("pageContent");if(root&&window.MutationObserver)new MutationObserver(mount).observe(root,{childList:true,subtree:true});}
  if(typeof window.renderLessonsPage==="function"&&!window.renderLessonsPage.__hawzaRecorderHook){const old=window.renderLessonsPage;const fn=async function(){const r=await old.apply(this,arguments);mount();return r;};fn.__hawzaRecorderHook=true;window.renderLessonsPage=fn;}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
  window.addEventListener("pagehide",()=>{clearTimeout(limitTimer);stream?.getTracks().forEach(t=>t.stop());});
})();
