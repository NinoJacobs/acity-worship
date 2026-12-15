const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({executablePath:chromium.executablePath()});try{
 const context=await browser.newContext({permissions:['notifications']}),page=await context.newPage();
 const base=process.env.BASE_URL||'http://127.0.0.1:5180';await context.grantPermissions(['notifications'],{origin:new URL(base).origin});await page.goto(base);console.log('Permission:',await page.evaluate(()=>Notification.permission));
 await page.evaluate(async()=>{await navigator.serviceWorker.register(new URL('sw.js',location.href));await navigator.serviceWorker.ready;});
 const worker=context.serviceWorkers()[0];assert.ok(worker,'Push service worker was registered.');
 const notices=await worker.evaluate(async()=>{
  const payload={id:'test-acity-push',title:'You’ve been rostered',body:'Open Acity Worship to review your notification.',view:'services',serviceId:'test-service'};
  const event=new Event('push');event.data={json:()=>payload};let complete;event.waitUntil=p=>complete=p;self.dispatchEvent(event);await complete;
  const all=await self.registration.getNotifications();const result=all.map(n=>({title:n.title,body:n.body,data:n.data,tag:n.tag}));for(const n of all)n.close();return result;
 });
 assert.equal(notices.length,1);assert.equal(notices[0].title,'You’ve been rostered');assert.equal(notices[0].data.serviceId,'test-service');assert.equal(notices[0].tag,'acity-test-acity-push');
 console.log('Registered service worker handled a simulated push event and displayed a real browser notification with the correct service link.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
