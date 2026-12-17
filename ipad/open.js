// The URL fragment is kept on the device. No sign-in API, cookies or third-party scripts.
(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const form=byId('unlock'), input=byId('access'), status=byId('message');
  const retry=byId('retry'), progress=byId('progress');
  const standalone=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
  const name='qiguang-ipad';
  const file='./panel.bin';
  let waiting=false,opened=false,packet;

  function codeFrom(value){
    return value.split('#').pop().replace(/[\s-]/g,'').replace(/[０-９]/g,c=>String(c.charCodeAt(0)-0xff10));
  }
  function promptForCode(text){
    waiting=false;
    progress.hidden=true;
    status.textContent=text;
    form.hidden=false;
    input.disabled=form.querySelector('button').disabled=false;
    if(input.value)input.select();
  }
  function problem(text){
    waiting=false;
    status.textContent=text;
    form.hidden=progress.hidden=true;
    retry.hidden=false;
  }
  retry.addEventListener('click',()=>location.reload());

  // Persist only a non-extractable AES CryptoKey, never the printable access code.
  function deviceKey(action,key){
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open(name,1);
      request.onupgradeneeded=()=>request.result.createObjectStore('device');
      request.onerror=request.onblocked=()=>reject(Error('device storage unavailable'));
      request.onsuccess=()=>{
        const db=request.result;
        try{
          const tx=db.transaction('device',action==='get'?'readonly':'readwrite');
          const store=tx.objectStore('device');
          const query=action==='put'?store.put(key,'viewer'):store[action]('viewer');
          tx.oncomplete=()=>{db.close(); resolve(query.result);};
          tx.onabort=()=>{db.close(); reject(tx.error);};
        }catch(e){db.close(); reject(e);}
      };
    });
  }
  async function derive(code,salt){
    const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(code),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:310000,salt},
      material,{name:'AES-GCM',length:256},false,['decrypt']);
  }

  // Cache only the public launch screen and encrypted bytes under this subdirectory.
  async function configureOffline(){
    if(!('serviceWorker' in navigator))return false;
    try{
      await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
      await navigator.serviceWorker.ready;
      if(!navigator.serviceWorker.controller){
        await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
      }
      return true;
    }catch{return false;}
  }
  const offline=configureOffline();
  const deadline=(ms,value)=>new Promise(resolve=>setTimeout(()=>resolve(value),ms));
  async function readPacket(){
    if(packet)return packet;
    await Promise.race([offline,deadline(1700,false)]);
    const reply=await fetch(file,{credentials:'omit'});
    if(!reply.ok)throw Error('download');
    const bytes=new Uint8Array(await reply.arrayBuffer());
    if(bytes.length<46||bytes[0]!==81||bytes[1]!==71||bytes[2]!==1)throw Error('incomplete');
    packet=bytes;
    return bytes;
  }

  async function mount(content,remembered){
    const {markup,css,js}=JSON.parse(new TextDecoder().decode(content));
    if(!markup||!css||!js)throw Error('format');
    window.QGTablet={standalone,remembered,offline,forget:async()=>{
      await deviceKey('delete');
      location.replace(location.pathname+'?locked');
    }};
    const style=document.createElement('style');
    style.textContent=css;
    document.head.appendChild(style);
    const app=document.createElement('template');
    app.innerHTML=markup;
    document.body.appendChild(app.content);
    const src=URL.createObjectURL(new Blob([js],{type:'text/javascript'}));
    try{
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src=src;
        script.onload=resolve;
        script.onerror=reject;
        document.body.appendChild(script);
      });
    }finally{URL.revokeObjectURL(src);}
    if(!byId('panel').firstElementChild)throw Error('startup');
    byId('welcome').remove();
    byId('welcome-style').remove();
    window.dispatchEvent(new Event('resize'));
    if(navigator.storage&&navigator.storage.persist&&standalone)navigator.storage.persist().catch(()=>{});
  }

  async function open(code){
    if(waiting||opened)return;
    if(!window.isSecureContext||!window.crypto||!crypto.subtle||!window.TextDecoder){
      problem('请在 iPad 的 Safari 中打开 HTTPS 链接，或更新 iPadOS 后重试。');return;
    }
    waiting=true;
    let key;
    if(code){
      if(!/^\d{20}$/.test(code)){promptForCode('请输入完整的 20 位访问码');return;}
    }else{
      key=await Promise.race([deviceKey('get').catch(()=>null),deadline(1600,null)]);
      if(!key){promptForCode('输入访问码，在这台设备上打开');return;}
    }
    input.disabled=form.querySelector('button').disabled=true;
    progress.hidden=false;
    status.textContent='正在载入家庭中控…';
    let data;
    try{data=await readPacket();}
    catch{problem('载入失败，请检查网络。首次打开需要联网。');return;}
    let content;
    try{
      if(!key)key=await derive(code,data.subarray(3,19));
      content=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(19,31),additionalData:data.subarray(0,19)},key,data.subarray(31));
    }catch{promptForCode('未能解锁，请核对访问码或重新扫码');return;}
    opened=true;
    input.value='';
    let remembered=true;
    if(code){
      remembered=await Promise.race([deviceKey('put',key).then(()=>true,()=>false),deadline(2000,false)]);
    }
    if(standalone||location.search)history.replaceState(null,'',location.pathname);
    packet=null;
    try{await mount(content,remembered);}
    catch{problem('未能打开中控，请用 Safari 重新载入。');}
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const code=codeFrom(input.value);
    if(!code){promptForCode('请输入完整的 20 位访问码');return;}
    open(code);
  });
  window.addEventListener('hashchange',()=>open(codeFrom(location.hash)));
  open(codeFrom(location.hash));
})();
