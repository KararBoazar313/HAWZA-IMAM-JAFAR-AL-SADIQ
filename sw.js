const CACHE="hawza-pwa-v5";
const CORE=["./","./index.html","./manifest.json","./version.json","./app-build.json","./hawza-live-classroom.js","./hawza-audio-recorder.js","./hawza-notifications.js","./hawza-push.js","./hawza-video-config.js","./hawza-video-client.js"];
self.addEventListener("install",event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=="GET")return;
  if(url.pathname.endsWith("/version.json")||url.pathname.endsWith("/app-build.json")||url.pathname.endsWith("/index.html")||url.pathname.endsWith("/")){
    event.respondWith(fetch(event.request,{cache:"no-store"}).then(response=>{
      if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy));}
      return response;
    }).catch(()=>caches.match(event.request).then(cached=>cached||caches.match("./index.html"))));
    return;
  }
  event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request)));
});
