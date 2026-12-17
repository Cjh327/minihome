// The page owns the authenticated model downloads. Only the compact shell
// is required for installation. Prior URLs resolve to the new entry offline.
const version='bfb4b5d9d4ec93';
const name='qiguang-ipad-v2-'+version;
const scope=self.registration.scope;
const entry=scope+'go.html';
const pages=[scope,scope+'index.html',entry];
const extras=['manifest.json','touch.png','icon-192.png','icon-512.png'].map(file=>scope+file);

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(name);
    // Verify the revision before replacing a working offline installation.
    const matches=async reply=>reply.ok&&(await reply.clone().text()).includes('name="qg-build" content="'+version+'"');
    let reply=await fetch(entry,{cache:'force-cache',credentials:'omit'});
    if(!await matches(reply))reply=await fetch(entry+'?build='+version,{credentials:'omit'});
    if(!await matches(reply))throw Error('version');
    await cache.put(entry,reply);
    // WebKit requests the manifest before a new worker has control of the tab.
    // Provide that tiny resource offline without another install-time fetch.
    await cache.put(extras[0],new Response(JSON.stringify({
  "name": "栖光",
  "short_name": "栖光",
  "description": "家庭中控",
  "lang": "zh-CN",
  "id": "./",
  "scope": "./",
  "display": "standalone",
  "orientation": "any",
  "background_color": "#11151e",
  "theme_color": "#11151e",
  "icons": [
    {"src":"icon-192.png", "sizes":"192x192", "type":"image/png"},
    {"src":"icon-512.png", "sizes":"512x512", "type":"image/png", "purpose":"any maskable"}
  ]
}),{headers:{'Content-Type':'application/manifest+json'}}));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    await self.clients.claim();
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k!==name&&/^(qiguang-ipad-shell-|qiguang-ipad-v2-)/.test(k)).map(k=>caches.delete(k)));
  })());
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  url.hash='';
  const fresh=url.searchParams.has('retry');
  url.search='';
  if(!pages.includes(url.href)&&!extras.includes(url.href))return;
  const key=pages.includes(url.href)?entry:url.href;
  event.respondWith((async()=>{
    if(fresh){
      try{const res=await fetch(event.request);if(res.ok)return res;}catch{}
    }
    const cache=await caches.open(name);
    const cached=await cache.match(key);
    if(cached)return cached;
    const res=await fetch(event.request);
    if(res.ok&&extras.includes(key))await cache.put(key,res.clone());
    return res;
  })());
});
