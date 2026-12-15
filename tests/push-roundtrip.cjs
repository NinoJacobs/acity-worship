const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const {readFileSync}=require('node:fs');const assert=require('node:assert/strict');
const creds=JSON.parse(readFileSync('.env.staging-test','utf8'));
if(!readFileSync('dist/config.js','utf8').includes(creds.auth))throw Error('This test must use the staging backend.');
(async()=>{const browser=await chromium.launch({channel:process.env.PUSH_CHROME_CHANNEL||'chrome',ignoreDefaultArgs:['--disable-background-networking']});let receiver;try{
 const base=process.env.BASE_URL||'http://127.0.0.1:5180',origin=new URL(base).origin,tokens={};
 const a=await browser.newContext(),b=await browser.newContext();await b.grantPermissions(['notifications'],{origin});const admin=await a.newPage();receiver=await b.newPage();
 const login=async(p,key)=>{p.on('request',r=>{if(r.url().startsWith(creds.api)&&r.headers().authorization)tokens[key]=r.headers().authorization;});await p.goto(base);await p.getByLabel('Email address',{exact:true}).fill(creds[key].email);await p.getByLabel('Password',{exact:true}).fill(creds[key].password);await p.getByRole('button',{name:'Sign in with email'}).click();await p.getByRole('button',{name:'Account menu'}).waitFor({timeout:60000});};
 await login(admin,'admin');await login(receiver,'member');
 const cdp=await b.newCDPSession(receiver);const {targetInfo}=await cdp.send('Target.getTargetInfo');await cdp.send('Browser.setPermission',{permission:{name:'push',userVisibleOnly:true},setting:'granted',origin,browserContextId:targetInfo.browserContextId});
 await receiver.locator('[data-action="notifications"]').click();await receiver.getByRole('button',{name:'Enable browser alerts'}).click();
 await receiver.getByText(/Browser alerts are enabled/).waitFor({timeout:30000});const foreground=await receiver.getByText('Browser alerts are enabled while Acity is open. Background push is unavailable in this browser.',{exact:true}).count()>0;
 const api=async(path,key,body)=>{const r=await fetch(creds.api+path,{method:body?'POST':'GET',headers:{Authorization:tokens[key],'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw Error(data.error||'API failed');return data;};
 const m=await api('/state','member'),s=await api('/state','admin');const service=s.services.find(x=>x.published&&x.slots.some(slot=>slot.userId===m.userId));assert.ok(service);
 let draft=await api('/commands','admin',{revision:s.revision,type:'reopen',payload:{serviceId:service.id}});await api('/commands','admin',{revision:draft.revision,type:'publish',payload:{serviceId:service.id}});
 const inbox=await api('/notifications','member');const note=inbox.items.find(n=>n.serviceId===service.id&&n.kind==='roster_changed');assert.ok(note);
 if(foreground)await receiver.getByRole('button',{name:'Refresh',exact:true}).click();
 await receiver.waitForFunction(async id=>{const r=await navigator.serviceWorker.ready;return (await r.getNotifications()).some(n=>n.tag==='acity-'+id);},note.id,{timeout:30000});
 console.log(foreground?'Live API publication and real foreground browser notification passed. Background push registration is blocked in this test environment.':'Real browser subscription, backend Web Push delivery, provider transport and displayed roster-change notification passed.');
}finally{if(receiver)try{await receiver.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();const s=await r?.pushManager.getSubscription();if(s)await s.unsubscribe();for(const n of await r?.getNotifications()||[])n.close();});}catch{}await browser.close();}})().catch(e=>{console.error(e.message);process.exit(1)});
