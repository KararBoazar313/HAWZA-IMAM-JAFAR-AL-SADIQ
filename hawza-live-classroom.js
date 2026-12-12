/* Private live classroom integration. Requires an institution-managed Jitsi domain and server-issued JWTs. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const profile = () => typeof currentProfile !== "undefined" ? currentProfile : null;
  const roleNow = () => typeof role !== "undefined" ? role : "guest";
  const nameNow = () => typeof displayName !== "undefined" ? displayName : "منتسب الحوزة";
  const lessonNow = () => {
    try {
      const rows = typeof dbLessons === "function" ? dbLessons() : [];
      return rows.find(x => x.id === (typeof activeLessonId !== "undefined" ? activeLessonId : null)) || rows[0] || null;
    } catch { return null; }
  };
  const esc = value => typeof window.hEsc === "function"
    ? window.hEsc(String(value ?? ""))
    : String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const domain = String(window.HAWZA_VIDEO_DOMAIN || "").trim().toLowerCase();
  let api = null, overlay = null;

  const serviceReady = () => Boolean(domain && typeof window.HAWZA_GET_MEETING_TOKEN === "function");
  const manager = lesson => {
    const p = profile(), r = roleNow();
    return Boolean(p && lesson && (r === "admin" || r === "owner" || (r === "teacher" && lesson.teacherId === p.id)));
  };
  const getRoomName = lesson => {
    if (!lesson?.meetingUrl) return "";
    try {
      const url = new URL(lesson.meetingUrl);
      if (url.protocol !== "https:" || url.hostname.toLowerCase() !== domain) return "";
      const room = url.pathname.replace(/^\/+|\/+$/g, "").split("/").pop() || "";
      return /^[A-Za-z0-9_-]{8,100}$/.test(room) ? room : "";
    } catch { return ""; }
  };
  const getExternalMeetingUrl = lesson => {
    if (!lesson?.meetingUrl) return "";
    try {
      const url = new URL(lesson.meetingUrl);
      if (url.protocol !== "https:" || url.username || url.password) return "";
      if (domain && url.hostname.toLowerCase() === domain) return "";
      return url.href;
    } catch { return ""; }
  };

  function videoCard(html, lesson) {
    const isManager = manager(lesson);
    const hasPrivateRoom = Boolean(getRoomName(lesson));
    const externalUrl = getExternalMeetingUrl(lesson);
    const join = hasPrivateRoom
      ? '<button class="btn primary" type="button" onclick="hawzaJoinConference()">🎥 دخول القاعة المرئية</button>'
      : externalUrl
        ? '<span class="tag">رابط الاجتماع الخارجي موجود بتفاصيل الدرس</span>'
        : isManager && serviceReady()
          ? '<button class="btn primary" type="button" onclick="hawzaStartConference()">🎥 بدء اتصال الفيديو للمجموعة</button>'
          : '<span class="tag gold">' + (isManager ? "خدمة الاتصال الآمن غير مهيّأة بعد" : "بانتظار بدء الأستاذ للقاعة") + '</span>';
    const end = isManager && hasPrivateRoom
      ? '<button class="btn soft" type="button" onclick="hawzaEndConference()">إنهاء المحاضرة</button>'
      : "";
    const status = hasPrivateRoom
      ? (lesson.kind === "مباشر" ? "مباشر الآن" : "القاعة جاهزة")
      : externalUrl ? "اجتماع خارجي" : "لم تبدأ";
    const card = '<div class="card c12 hawza-video-card"><div class="row-between"><div><h3>القاعة المرئية والصوتية</h3><p class="muted">تبدأ الكاميرا والمايك مغلقين. القاعة الخاصة تحتاج خادماً موثوقاً يصدر رمز دخول مؤقتاً مرتبطاً باسم الغرفة وهوية المنتسب.</p></div><span class="tag">' + status + '</span></div><div class="actions" style="margin-top:12px">' + join + end + '</div><p class="muted" style="font-size:10px;margin-top:10px">لا تشارك رابط القاعة خارج المجموعة الدراسية.</p></div>';
    const anchor = '<div class="card c12" id="lessonAttendancePanel">';
    return html.includes(anchor) ? html.replace(anchor, card + anchor) : html + card;
  }

  if (typeof window.classroomHTML === "function") {
    const original = window.classroomHTML;
    window.classroomHTML = function() {
      let html = original.apply(this, arguments), lesson = lessonNow();
      if (!lesson) return html;
      const meetingAnchor = /<a class="btn primary" href="[^"]+" target="_blank" rel="noopener">فتح رابط القاعة<\/a>/;
      if (getRoomName(lesson)) {
        html = html.replace(meetingAnchor, "");
      } else {
        const externalUrl = getExternalMeetingUrl(lesson);
        html = html.replace(meetingAnchor, externalUrl
          ? '<a class="btn primary" href="' + esc(externalUrl) + '" target="_blank" rel="noopener noreferrer">فتح رابط الاجتماع الخارجي</a>'
          : '<span class="tag gold">لم يحدد رابط اجتماع آمن بعد</span>');
      }
      html = html.replace(/<button onclick="requestMedia\('audio'\)">اختبار إذن المايك<\/button>/, "");
      html = html.replace(/<button onclick="requestMedia\('video'\)">اختبار إذن الكاميرا<\/button>/, "");
      return videoCard(html, lesson);
    };
  }

  function closeConference() {
    try { api?.dispose(); } catch {}
    api = null;
    overlay?.remove();
    overlay = null;
  }

  function loadApi() {
    return new Promise((resolve, reject) => {
      if (window.JitsiMeetExternalAPI) return resolve();
      const old = document.querySelector('script[data-hawza-jitsi="1"]');
      if (old) {
        old.addEventListener("load", resolve, { once: true });
        old.addEventListener("error", () => reject(new Error("تعذر تحميل خدمة الاجتماعات.")), { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = "https://" + domain + "/external_api.js";
      script.async = true;
      script.dataset.hawzaJitsi = "1";
      script.onload = resolve;
      script.onerror = () => reject(new Error("تعذر الاتصال بخدمة الاجتماعات."));
      document.head.appendChild(script);
    });
  }

  async function issueRoomToken(lesson, roomName, purpose = "join") {
    if (!serviceReady()) throw new Error("خدمة الاجتماعات الآمنة غير مهيّأة بعد.");
    const jwt = await window.HAWZA_GET_MEETING_TOKEN(lesson.id, roomName, purpose);
    if (typeof jwt !== "string" || jwt.length < 20) {
      throw new Error("تعذر إصدار رمز دخول مرتبط بالغرفة؛ لم يتم فتح الاتصال.");
    }
    return jwt;
  }

  async function enterConference(lesson, suppliedToken) {
    const roomName = getRoomName(lesson);
    if (!roomName) throw new Error("رابط القاعة غير صالح أو لا ينتمي إلى خادم الحوزة المعتمد.");
    const jwt = suppliedToken || await issueRoomToken(lesson, roomName);
    closeConference();
    await loadApi();

    overlay = document.createElement("div");
    overlay.id = "hawzaMeetingOverlay";
    overlay.innerHTML = '<div class="hawza-meeting-shell"><header class="hawza-meeting-head"><div><b>' + esc(lesson.title) + '</b><small>حوزة الإمام جعفر الصادق (عليه السلام)</small></div><button id="hawzaMeetingClose" class="btn soft" type="button">مغادرة القاعة</button></header><div id="hawzaMeetingMount" class="hawza-meeting-mount"></div><footer class="hawza-meeting-foot">الكاميرا والمايك مغلقان عند الدخول؛ فعّلهما من أدوات الاجتماع عند الحاجة.</footer></div>';
    document.body.appendChild(overlay);
    $("hawzaMeetingClose").addEventListener("click", closeConference);
    api = new window.JitsiMeetExternalAPI(domain, {
      roomName,
      parentNode: $("hawzaMeetingMount"),
      width: "100%",
      height: "100%",
      lang: "ar",
      jwt,
      userInfo: { displayName: nameNow() },
      configOverwrite: {
        prejoinPageEnabled: true,
        startWithAudioMuted: true,
        startWithVideoMuted: true,
        disableDeepLinking: true
      }
    });
    api.addListener("readyToClose", closeConference);
  }

  async function startConference() {
    const lesson = lessonNow();
    if (!lesson || !manager(lesson)) return window.toast?.("بدء القاعة متاح للأستاذ المكلّف أو الإدارة فقط.");
    if (!serviceReady()) return window.toast?.("نحتاج خادم اجتماعات خاصاً وخدمة رموز آمنة؛ ما راح نفتح قاعة عامة للطلاب.");
    if (!window.hawzaClient || !profile()) return window.toast?.("سجّل الدخول أولاً.");
    try {
      const bytes = new Uint8Array(18);
      window.crypto.getRandomValues(bytes);
      const suffix = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
      const roomName = "hawzajafarsadiq-" + String(lesson.id).replace(/-/g, "").toLowerCase() + "-" + suffix;
      const meetingUrl = "https://" + domain + "/" + roomName;

      // The room name is included in the server token request so its JWT room claim matches Jitsi.
      const jwt = await issueRoomToken(lesson, roomName, "start");
      const r = await window.hawzaClient.from("lessons")
        .update({ status: "live", meeting_url: meetingUrl })
        .eq("id", lesson.id)
        .select("id")
        .single();
      if (r.error) throw r.error;

      await window.loadCloudWorkspace?.();
      window.showPage?.("classroom");
      const activeLesson = lessonNow() || { ...lesson, meetingUrl, kind: "مباشر" };
      activeLesson.meetingUrl = meetingUrl;
      activeLesson.kind = "مباشر";
      await enterConference(activeLesson, jwt);
    } catch (e) {
      window.toast?.(e.message || "تعذر بدء المحاضرة.");
    }
  }

  async function joinConference() {
    try {
      const lesson = lessonNow();
      if (!lesson) throw new Error("لم يتم العثور على الدرس الحالي.");
      if (!profile()) throw new Error("سجّل الدخول بحساب معتمد للانضمام إلى القاعة.");
      await enterConference(lesson);
    } catch (e) {
      window.toast?.(e.message || "تعذر فتح القاعة.");
    }
  }

  async function endConference() {
    const lesson = lessonNow();
    if (!lesson || !manager(lesson) || !window.hawzaClient) return;
    if (!window.confirm("تأكيد إنهاء المحاضرة وإشعار المجموعة؟")) return;
    try {
      const r = await window.hawzaClient.from("lessons")
        .update({ status: "completed" })
        .eq("id", lesson.id)
        .select("id")
        .single();
      if (r.error) throw r.error;
      closeConference();
      await window.loadCloudWorkspace?.();
      window.showPage?.("classroom");
      window.toast?.("تم إنهاء المحاضرة وإشعار المجموعة.");
    } catch (e) {
      window.toast?.(e.message || "تعذر إنهاء المحاضرة.");
    }
  }

  window.hawzaStartConference = startConference;
  window.hawzaJoinConference = joinConference;
  window.hawzaEndConference = endConference;

  function styles() {
    if ($("hawzaVideoStyles")) return;
    const s = document.createElement("style");
    s.id = "hawzaVideoStyles";
    s.textContent = '.hawza-video-card{background:linear-gradient(145deg,#f8fcfb,#eef7f4)}.hawza-meeting-shell{position:fixed;inset:0;background:#071e24;z-index:1000;display:grid;grid-template-rows:auto minmax(0,1fr) auto;color:white;direction:rtl}.hawza-meeting-head{padding:9px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;background:#092d34}.hawza-meeting-head b,.hawza-meeting-head small{display:block}.hawza-meeting-head small{color:#c5dcda;font-size:9px;margin-top:4px}.hawza-meeting-mount{min-height:0;width:100%;height:100%;background:black}.hawza-meeting-mount iframe{border:0;width:100%;height:100%}.hawza-meeting-foot{padding:9px 14px;background:#092d34;color:#d0e3e1;font-size:10px}';
    document.head.appendChild(s);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", styles, { once: true });
  else styles();
  window.addEventListener("pagehide", closeConference);
})();