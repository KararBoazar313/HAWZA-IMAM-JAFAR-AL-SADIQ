/* Native Firebase Cloud Messaging bridge for the Hawza Android/iOS apps. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const profile = () => typeof currentProfile !== "undefined" ? currentProfile : null;
  const isNative = () => Boolean(window.Capacitor?.isNativePlatform?.());
  const platform = () => window.Capacitor?.getPlatform?.() === "ios" ? "ios" : "android";
  let PushNotifications = null, FCM = null, loading = null, listenersReady = false;
  let lastToken = null, registering = false, requestedByUser = false;

  function toast(message) { window.toast?.(message); }

  async function loadPlugins() {
    if (PushNotifications && FCM) return;
    if (!loading) loading = Promise.all([
      import("https://esm.sh/@capacitor/push-notifications@7"),
      import("https://esm.sh/@capacitor-community/fcm@7")
    ]).then(([push, fcm]) => {
      PushNotifications = push.PushNotifications;
      FCM = fcm.FCM;
      if (!PushNotifications || !FCM) throw new Error("تعذر تحميل مكتبات إشعارات الهاتف.");
    }).catch(error => { loading = null; throw error; });
    await loading;
  }

  async function saveToken(token) {
    if (!token || !window.hawzaClient || !profile()?.id) return false;
    const value = String(token).trim();
    if (value.length < 40 || value.length > 4096) throw new Error("استلمنا رمز جهاز غير صالح.");
    const result = await window.hawzaClient.rpc("register_my_device_token", {
      p_token: value,
      p_platform: platform()
    });
    if (result.error) throw result.error;
    lastToken = value;
    const status = $("hawzaPushStatus");
    if (status) status.textContent = "إشعارات الهاتف مفعّلة لهذا الجهاز.";
    return true;
  }

  function mountButton() {
    const actions = document.querySelector(".hawza-notification-actions");
    if (!actions || $("hawzaEnablePushButton")) return;
    const button = document.createElement("button");
    button.id = "hawzaEnablePushButton";
    button.type = "button";
    button.className = "btn soft";
    button.textContent = "تفعيل إشعارات الهاتف";
    button.addEventListener("click", enablePush);
    actions.insertBefore(button, actions.firstChild);
    const status = document.createElement("small");
    status.id = "hawzaPushStatus";
    status.className = "muted";
    status.style.cssText = "display:block;line-height:1.6;padding:0 4px";
    actions.insertBefore(status, button.nextSibling);
    if (!isNative()) {
      button.disabled = true;
      button.title = "إشعارات التطبيق المثبت على الهاتف فقط في هذه المرحلة.";
      status.textContent = "إشعارات الويب ستُضاف في مرحلة مستقلة.";
    } else {
      status.textContent = "فعّل الإشعارات حتى تصلك تنبيهات الدروس والرسائل.";
    }
  }

  async function installListeners() {
    if (listenersReady) return;
    await loadPlugins();
    listenersReady = true;
    await PushNotifications.addListener("registration", async event => {
      try { await saveToken(event?.value); }
      catch (error) { toast(error.message || "تعذر حفظ رمز إشعارات الهاتف."); }
    });
    await PushNotifications.addListener("registrationError", error => {
      console.error("Hawza push registration failed:", error);
      if (requestedByUser) toast("تعذر تسجيل الإشعارات. تأكد من إعداد Firebase ثم أعد المحاولة.");
    });
    await PushNotifications.addListener("pushNotificationReceived", notification => {
      const title = notification?.title || "إشعار من الحوزة";
      const body = notification?.body || "لديك تحديث جديد.";
      toast(title + (body ? " — " + body : ""));
    });
    await PushNotifications.addListener("pushNotificationActionPerformed", action => {
      const data = action?.notification?.data || {};
      const isLesson = data.target_type === "lesson";
      if (isLesson && data.target_id && typeof activeLessonId !== "undefined") {
        activeLessonId = data.target_id;
      }
      window.showPage?.(isLesson ? "classroom" : "messages");
    });
  }

  async function registerWithPermission() {
    if (registering) return;
    if (!profile()?.id || !window.hawzaClient) throw new Error("سجّل الدخول إلى حساب الحوزة أولاً.");
    if (!isNative()) throw new Error("إشعارات الهاتف تتطلب نسخة التطبيق المثبتة.");
    registering = true;
    try {
      await installListeners();
      let permission = await PushNotifications.checkPermissions();
      if (permission.receive !== "granted") {
        permission = await PushNotifications.requestPermissions();
      }
      if (permission.receive !== "granted") {
        throw new Error("إذن الإشعارات غير مفعّل. افتح إعدادات التطبيق واسمح بالإشعارات.");
      }
      try {
        await PushNotifications.createChannel({
          id: "hawza_default",
          name: "تنبيهات الحوزة",
          description: "إشعارات الدروس والرسائل والحضور",
          importance: 5,
          visibility: 0,
          sound: "default"
        });
      } catch (error) {
        console.info("Notification channel setup:", error);
      }
      await PushNotifications.register();
      try {
        const result = await FCM.getToken();
        if (result?.token) await saveToken(result.token);
      } catch (error) {
        // Android's PushNotifications registration event also supplies the FCM token.
        console.info("FCM token will be saved from the registration event:", error);
      }
      const status = $("hawzaPushStatus");
      if (status && lastToken) status.textContent = "إشعارات الهاتف مفعّلة لهذا الجهاز.";
      else if (status) status.textContent = "بانتظار رمز Firebase من الجهاز…";
    } finally {
      registering = false;
    }
  }

  async function enablePush() {
    requestedByUser = true;
    const button = $("hawzaEnablePushButton");
    if (button) { button.disabled = true; button.textContent = "جارٍ تفعيل الإشعارات…"; }
    try {
      await registerWithPermission();
      toast("تم طلب تفعيل إشعارات الحوزة لهذا الجهاز.");
    } catch (error) {
      toast(error.message || "تعذر تفعيل إشعارات الهاتف.");
    } finally {
      if (button) { button.disabled = false; button.textContent = "تفعيل إشعارات الهاتف"; }
    }
  }

  async function registerIfAlreadyGranted() {
    if (!isNative() || !profile()?.id || !window.hawzaClient || registering) return;
    try {
      await installListeners();
      const permission = await PushNotifications.checkPermissions();
      if (permission.receive === "granted") await registerWithPermission();
    } catch (error) {
      console.info("Hawza push is not ready yet:", error);
    }
  }

  async function unregisterCurrentDevice() {
    const token = lastToken;
    if (!token || !window.hawzaClient || !profile()?.id) return;
    try {
      await window.hawzaClient.rpc("unregister_my_device_token", { p_token: token });
    } catch (error) {
      console.info("Could not remove push token before logout:", error);
    } finally {
      lastToken = null;
    }
  }

  function hookLifecycle() {
    if (typeof window.showPage === "function" && !window.showPage.__hawzaPushHook) {
      const original = window.showPage;
      const wrapped = function() {
        const result = original.apply(this, arguments);
        Promise.resolve().then(registerIfAlreadyGranted);
        return result;
      };
      wrapped.__hawzaPushHook = true;
      window.showPage = wrapped;
    }
    if (typeof window.neonLogout === "function" && !window.neonLogout.__hawzaPushHook) {
      const original = window.neonLogout;
      const wrapped = async function() {
        await unregisterCurrentDevice();
        return await original.apply(this, arguments);
      };
      wrapped.__hawzaPushHook = true;
      window.neonLogout = wrapped;
    }
  }

  function init() {
    mountButton();
    hookLifecycle();
    if (window.MutationObserver && !window.__hawzaPushObserver) {
      window.__hawzaPushObserver = new MutationObserver(() => mountButton());
      window.__hawzaPushObserver.observe(document.body, { childList: true, subtree: true });
    }
    registerIfAlreadyGranted();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
  window.hawzaEnablePushNotifications = enablePush;
})();