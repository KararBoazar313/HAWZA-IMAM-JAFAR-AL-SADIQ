/* Connects the signed-in Hawza session to the private video-token Worker. */
(() => {
  "use strict";
  const config = window.HAWZA_VIDEO_CONFIG || {};
  const normalizeDomain = value => {
    try {
      const raw = String(value || "").trim();
      if (!raw) return "";
      const url = new URL(/^https:\/\//i.test(raw) ? raw : "https://" + raw);
      if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash ||
          url.username || url.password) return "";
      return url.hostname.toLowerCase();
    } catch {
      return "";
    }
  };
  const normalizeApiUrl = value => {
    try {
      const url = new URL(String(value || "").trim());
      if (url.protocol !== "https:" || url.username || url.password ||
          url.search || url.hash) return "";
      return url.origin;
    } catch {
      return "";
    }
  };
  const domain = normalizeDomain(config.domain);
  const apiUrl = normalizeApiUrl(config.apiUrl);
  window.HAWZA_VIDEO_DOMAIN = domain;

  async function getAccessJwt() {
    const auth = window.hawzaClient?.auth;
    if (!auth || typeof auth.token !== "function") {
      throw new Error("تعذر العثور على جلسة Neon Auth. سجّل الدخول مجدداً.");
    }
    const result = await auth.token();
    const token = typeof result === "string"
      ? result
      : result?.data?.token || result?.token ||
        (typeof result?.data === "string" ? result.data : "");
    if (typeof token !== "string" || token.split(".").length !== 3) {
      throw new Error("تعذر الحصول على رمز جلسة آمن للتحقق من صلاحية الدرس.");
    }
    return token;
  }

  window.HAWZA_GET_MEETING_TOKEN = async (lessonId, roomName, purpose = "join") => {
    if (!apiUrl || !domain) {
      throw new Error("خدمة الفيديو الخاصة لم تُنشر أو لم يُضف عنوانها بعد.");
    }
    if (typeof lessonId !== "string" || typeof roomName !== "string" ||
        !["join", "start"].includes(purpose)) {
      throw new Error("بيانات طلب غرفة الدرس غير صالحة.");
    }
    const bearer = await getAccessJwt();
    const response = await fetch(apiUrl + "/token", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Authorization": "Bearer " + bearer,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ lessonId, roomName, purpose })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error || "لم يوافق خادم الحوزة على دخول غرفة الفيديو.");
    }
    if (typeof data.token !== "string" || data.roomName !== roomName ||
        String(data.domain || "").toLowerCase() !== domain) {
      throw new Error("استجابة خادم الفيديو لا تطابق غرفة الدرس المطلوبة.");
    }
    return data.token;
  };
})();
