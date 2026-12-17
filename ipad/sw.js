// This worker owns only the iPad app. The original MiniHome site is outside its scope.
const prefix='qiguang-ipad-shell-';
const version=prefix+'527ce781524759';
const scope=self.registration.scope;
const urls=['./','open.js','manifest.json','touch.png','icon-192.png','icon-512.png','panel.bin']
  .map(path=>new URL(path,scope).href);

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(version);
    await cache.addAll(urls.map(url=>new Request(url,{cache:'reload',credentials:'omit'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys()){
      if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  url.hash='';url.search='';
  const key=url.href===scope+'index.html'?scope:url.href;
  if(!urls.includes(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(version);
    const hit=await cache.match(key);
    if(hit)return hit;
    const reply=await fetch(key,{credentials:'omit'});
    if(reply.ok)await cache.put(key,reply.clone());
    return reply;
  })());
});
