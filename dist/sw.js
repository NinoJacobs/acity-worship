// Push only: never cache private API responses or account data.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 let data;try{data=event.data?.json();}catch{return;}
 if(!data||typeof data.id!=='string'||typeof data.title!=='string')return;
 event.waitUntil((async()=>{
  await self.registration.showNotification(data.title,{body:data.body||'Open Acity Worship to view your notification.',icon:new URL('favicon.svg',self.registration.scope).href,badge:new URL('favicon.svg',self.registration.scope).href,tag:'acity-'+data.id,data:{id:data.id,view:data.view,serviceId:data.serviceId},renotify:false});
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows.filter(c=>c.url.startsWith(self.registration.scope)))client.postMessage({type:'acity-notification',id:data.id});
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const data=event.notification.data||{};
 const target=new URL(self.registration.scope);target.searchParams.set('notification',data.id||'');
 if(data.serviceId)target.searchParams.set('service',data.serviceId);else if(['team','services','overview'].includes(data.view))target.searchParams.set('view',data.view);
 event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const client=windows.find(c=>c.url.startsWith(self.registration.scope));if(client){await client.focus();client.postMessage({type:'acity-open-notification',...data});}else await self.clients.openWindow(target.href);})());
});
