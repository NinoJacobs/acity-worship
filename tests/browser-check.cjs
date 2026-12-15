// Run with PLAYWRIGHT_MODULE pointing to an installed Playwright module.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const base=process.env.BASE_URL||'http://127.0.0.1:5180';
(async()=>{
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:1440,height:1050}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const data=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('acity-worship-demo-v1')));
 const switchTo=async id=>{await page.getByRole('button',{name:'Switch demo user'}).click();await page.locator(`#modal [data-user="${id}"]`).click();};
 const go=async name=>page.locator(`.sidebar [data-nav="${name}"]`).click();
 await page.goto(base);
 await page.evaluate(()=>localStorage.removeItem('acity-worship-demo-v1'));await page.reload();
 await page.getByRole('button',{name:'Plan the next service',exact:true}).click();
 await page.getByRole('button',{name:'Generate draft'}).click();
 let current=(await data()).services[0];assert.equal(current.slots.filter(s=>s.userId).length,9);assert.equal(new Set(current.slots.map(s=>s.userId)).size,9);assert.equal(current.slots[0].userId,'maya');
 await page.getByRole('button',{name:'Publish roster',exact:true}).click();
 await page.locator('#modal').getByRole('button',{name:'Publish roster',exact:true}).click();assert.equal((await data()).services[0].published,true);
 console.log('Admin auto-plan, kept assignments and roster publication passed.');
 await switchTo('sarah');
 assert.equal(await page.getByRole('button',{name:'New service',exact:true}).count(),0);
 await page.getByRole('button',{name:'Accept',exact:true}).click();
 assert.equal((await data()).services[0].slots.find(s=>s.userId==='sarah').status,'confirmed');
 await go('availability');await page.locator('.availability-row').first().getByRole('button',{name:'Unavailable',exact:true}).click();
 await page.getByRole('button',{name:'Update & decline assignment',exact:true}).click();
 let s=await data();assert.equal(s.users.find(u=>u.id==='sarah').availability[s.services[0].date],'unavailable');assert.equal(s.services[0].slots.find(x=>x.userId==='sarah').status,'declined');
 await page.reload();assert.equal((await data()).userId,'sarah');
 console.log('Member acceptance, changed availability, decline and reload persistence passed.');
 await switchTo('jordan');
 await page.getByRole('button',{name:'Request to join',exact:true}).click();await page.getByRole('button',{name:'Send join request'}).click();assert.equal((await data()).users.find(u=>u.id==='jordan').membership,'pending');
 await go('profile');await page.locator('input[name="roles"][value="electric"]').check();await page.locator('input[name="roles"][value="slides"]').check();await page.locator('#primary-role').selectOption('electric');await page.getByRole('button',{name:'Save my profile'}).click();
 assert.deepEqual((await data()).users.find(u=>u.id==='jordan').roles,['electric','slides']);
 await switchTo('maya');await go('team');await page.locator('[data-teamfilter="pending"]').click();await page.locator('[data-action="review-member"][data-user="jordan"]').click();await page.getByRole('button',{name:'Approve member'}).click();assert.equal((await data()).users.find(u=>u.id==='jordan').membership,'approved');
 console.log('Join Acity, select skills, choose preferred role and admin approval passed.');
 await go('services');await page.getByRole('button',{name:'New service',exact:true}).click();
 await page.locator('#service-form input[name="title"]').fill('Creative team night');await page.locator('#service-form input[name="date"]').fill('2027-02-14');
 await page.locator('#service-form input[name="rehearsal"]').fill('10:00');await page.getByRole('button',{name:'Create service',exact:true}).click();assert.match(await page.locator('#form-error').textContent(),/Rehearsal/);
 await page.locator('#service-form input[name="rehearsal"]').fill('07:30');await page.getByRole('button',{name:'Create service',exact:true}).click();assert.equal((await data()).services.length,4);
 await page.getByRole('button',{name:'Publish roster',exact:true}).click();assert.match(await page.locator('#toast').textContent(),/Fill every role/);
 const newServiceId=(await data()).services.at(-1).id;
 await go('availability');await page.locator('[data-date="2027-02-14"][data-availability="available"]').click();
 await go('services');await page.locator(`[data-service="${newServiceId}"]`).click();
 await page.locator('[data-assign]').first().selectOption({label:'Maya Jacobs'});assert.equal((await data()).services.at(-1).slots[0].locked,true);
 console.log('Create-service validation, incomplete-publish protection and manual assignment passed.');
 await page.screenshot({path:'/tmp/acity-service-desktop.png',fullPage:true});
 for(const width of [390,360]){
  await page.setViewportSize({width,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'service layout overflow');
  for(const view of ['overview','services','team','availability','profile']){
   await page.locator(`.mobile-nav [data-nav="${view}"]`).click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${view} layout overflow at ${width}`);
  }
 }
 await page.screenshot({path:'/tmp/acity-profile-mobile.png',fullPage:true});
 await page.locator('.demo-pill').click();assert.equal(await page.locator('#modal .login-preview button:not([disabled])').count(),0);await page.getByRole('button',{name:'Close dialog'}).click();
 assert.deepEqual(errors,[]);
 console.log('Mobile views at 360/390px, disabled real login and no browser runtime errors passed.');
 await page.getByRole('button',{name:'Reset demo',exact:true}).click();await page.locator('#modal').getByRole('button',{name:'Reset demo',exact:true}).click();
 assert.equal((await data()).services.length,3);assert.equal((await data()).userId,'maya');
 console.log('Demo reset passed.');
 await page.close();
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
