import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seed,autoPlan,eligible,conflicts,publish,setAvailability} from '../dist/model.js';
const setup=()=>seed(new Date('2026-12-15T12:00:00'));
test('auto-plan fills the complete sample roster with unique, approved, available and skilled people',()=>{
 const s=setup(),before=JSON.stringify(s),next=autoPlan(s,'service-1'),service=next.services[0];
 assert.equal(service.slots.filter(x=>x.userId).length,9);
 assert.equal(new Set(service.slots.map(x=>x.userId)).size,9);
 for(const slot of service.slots)assert.ok(eligible(next,service,slot.role,next.users.find(u=>u.id===slot.userId)));
 assert.deepEqual(conflicts(next,service),[]);assert.equal(JSON.stringify(s),before);
});
test('matching maximises coverage instead of assigning the only multi-skilled member greedily',()=>{
 const s=setup();s.services=[{id:'s',date:'2026-12-20',slots:[{role:'keys'},{role:'drums'}]}];
 s.users=[{id:'flex',roles:['keys','drums'],primary:'keys',permission:'admin',membership:'approved',availability:{'2026-12-20':'available'}},{id:'keys',roles:['keys'],primary:'keys',membership:'approved',availability:{'2026-12-20':'available'}}];s.userId='flex';
 const next=autoPlan(s,'s');assert.deepEqual(next.services[0].slots.map(x=>x.userId),['keys','flex']);
});
test('a less scheduled member is favoured for a matching role',()=>{
 const s=setup();s.services[0].slots=[{id:'lead',role:'lead',userId:null}];
 const next=autoPlan(s,'service-1');assert.equal(next.services[0].slots[0].userId,'sarah');
});
test('kept assignments persist and may not be reused for another role',()=>{
 const s=setup(),next=autoPlan(s,'service-1');assert.equal(next.services[0].slots[0].userId,'maya');assert.equal(next.services[0].slots[0].locked,true);
 assert.equal(next.services[0].slots.filter(x=>x.userId==='maya').length,1);
});
test('an invalid kept assignment blocks generation until reviewed',()=>{
 const s=setup();s.users.find(u=>u.id==='maya').availability[s.services[0].date]='unavailable';
 assert.throws(()=>autoPlan(s,'service-1'),/kept assignment has a conflict/);
});
test('unavailable, unknown, unapproved and same-day booked members leave roles open',()=>{
 for(const disqualify of ['unavailable','unknown','pending','booked']){
 const s=setup(),svc=s.services[0];svc.slots=[{id:'x',role:'sound',userId:null}];s.users.forEach(u=>u.roles=[]);const u=s.users.find(u=>u.id==='caleb');u.roles=["sound"];u.availability={};
 if(disqualify==='pending')u.membership='pending';else if(disqualify==='booked')s.services.push({id:'other',date:svc.date,slots:[{userId:u.id}]});else u.availability[svc.date]=disqualify;
 assert.equal(autoPlan(s,svc.id).services[0].slots[0].userId,null,disqualify);
 }
});
test('only admins can generate and publish; published services must be reopened',()=>{
 const s=setup();s.userId='sarah';assert.throws(()=>autoPlan(s,'service-1'),/administrators/);assert.throws(()=>publish(s,'service-1'),/administrators/);
 s.userId='maya';assert.throws(()=>autoPlan(s,'service-2'),/Reopen/);
});
test('publish requires a complete conflict-free roster and creates member response requests',()=>{
 const s=setup();assert.throws(()=>publish(s,'service-1'),/Fill every role/);
 const planned=autoPlan(s,'service-1'),next=publish(planned,'service-1');assert.equal(next.services[0].published,true);assert.ok(next.services[0].slots.every(x=>x.status==='pending'));
 const bad=structuredClone(planned);bad.services[0].slots[1].userId=bad.services[0].slots[0].userId;assert.throws(()=>publish(bad,'service-1'));
});
test('changing published availability declines assignments and flags the admin roster',()=>{
 let s=publish(autoPlan(setup(),'service-1'),'service-1');s.userId='maya';const next=setAvailability(s,'maya',s.services[0].date,'unavailable');
 assert.equal(next.services[0].slots[0].status,'declined');assert.ok(conflicts(next,next.services[0]).length);assert.equal(s.services[0].slots[0].status,'pending');
 assert.throws(()=>setAvailability(s,'sarah',s.services[0].date,'available'),/own availability/);
});
test('saved demo data restores the same planning result after JSON serialization',()=>{
 const s=setup();assert.deepEqual(autoPlan(JSON.parse(JSON.stringify(s)),'service-1'),autoPlan(s,'service-1'));
});

test('unanswered dates allow planning without writing dates or accepting a roster',()=>{
 const s=setup(),svc=s.services[0];
 for(const u of s.users)u.availability={};
 delete s.users[0].availability;
 const snapshot=structuredClone(s.users);
 const draft=autoPlan(s,svc.id),published=publish(draft,svc.id);
 assert.ok(published.services[0].slots.every(slot=>slot.userId&&slot.status==='pending'));
 assert.deepEqual(published.users,snapshot);
 const optedOut=setAvailability(published,'maya',svc.date,'unavailable');
 assert.equal(optedOut.services[0].slots[0].status,'declined');
 const restored=setAvailability(optedOut,'maya',svc.date,'available');
 assert.equal(restored.services[0].slots[0].status,'declined');
});
