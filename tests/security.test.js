import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../dist/model.js';
import {applyCommand,project,ensureUser} from '../server/domain.js';
import {createApp} from '../server/api.js';
const make=()=>seed(new Date('2026-12-15T12:00:00'));
const command=(type,payload)=>({revision:0,type,payload});
test('server derives administrator access only from the verified identity email',()=>{
 const data={users:[],services:[],activity:[]};let r=ensureUser(data,{id:'a',name:'Admin',email:'ninojacobs1@gmail.com'},'ninojacobs1@gmail.com');assert.equal(r.user.permission,'admin');assert.equal(r.user.membership,'approved');
 r=ensureUser(data,{id:'b',name:'Member',email:'member@example.test'},'ninojacobs1@gmail.com');assert.equal(r.user.permission,'member');assert.equal(r.user.membership,'none');
 assert.throws(()=>applyCommand(data,'b',command('profile',{name:'Attacker',bio:'',roles:[],primary:'',permission:'admin',email:'ninojacobs1@gmail.com'})),/Unrecognized/);
});
test('all administrative mutations are rejected for members even when called directly',()=>{
 const s=make();for(const [type,payload] of [['approve',{userId:'nathan'}],['reject',{userId:'nathan'}],['autoplan',{serviceId:'service-1'}],['publish',{serviceId:'service-1'}],['reopen',{serviceId:'service-2'}],['lock',{serviceId:'service-1',slotId:'slot-0',locked:true}],['assign',{serviceId:'service-1',slotId:'slot-0',userId:'sarah'}],['service',{title:'Bad',date:'2027-01-01',time:'09:00',rehearsal:'08:00',location:'Acity',notes:'',roles:['lead']}]])assert.throws(()=>applyCommand(s,'sarah',command(type,payload)),/Only church administrators/);
});
test('profile and availability commands cannot target somebody else',()=>{
 const s=make();assert.throws(()=>applyCommand(s,'sarah',command('availability',{date:s.services[0].date,value:'available',userId:'maya'})),/Unrecognized/);
 const next=applyCommand(s,'sarah',command('profile',{name:'Sarah updated',bio:'Hi',roles:['keys'],primary:'keys'}));assert.equal(next.users.find(u=>u.id==='sarah').name,'Sarah updated');assert.equal(next.users.find(u=>u.id==='maya').name,'Maya Jacobs');
});
test('members cannot respond to another person’s assignment or draft roster',()=>{
 const s=make();assert.throws(()=>applyCommand(s,'sarah',command('respond',{serviceId:'service-2',slotId:'slot-0',response:'confirmed'})),/own published/);
 assert.throws(()=>applyCommand(s,'maya',command('respond',{serviceId:'service-1',slotId:'slot-0',response:'confirmed'})),/own published/);
});
test('pending members cannot read the team directory, draft rosters, notes or emails',()=>{
 const s=make(),out=project(s,'nathan',10);assert.deepEqual(out.users.map(u=>u.id),['nathan']);assert.ok(out.services.every(x=>!x.slots.length&&!x.notes));assert.deepEqual(out.activity,[]);assert.equal(out.revision,10);
});
test('approved members receive published rosters without other people’s emails or availability',()=>{
 const s=make(),out=project(s,'sarah',1);assert.ok(out.users.find(u=>u.id==='sarah').email);assert.equal(out.users.find(u=>u.id==='maya').email,undefined);assert.deepEqual(out.users.find(u=>u.id==='maya').availability,{});assert.equal(out.users.some(u=>u.id==='nathan'),false);assert.equal(out.services[0].slots.length,0);assert.equal(out.services[1].slots.length,9);
});
test('invalid role names, impossible calendar dates and primary-role spoofing are rejected',()=>{
 const s=make();assert.throws(()=>applyCommand(s,'sarah',command('profile',{name:'Sarah',bio:'',roles:['admin'],primary:''})));
 assert.throws(()=>applyCommand(s,'sarah',command('profile',{name:'Sarah',bio:'',roles:['keys'],primary:'drums'})),/preferred role/);
 assert.throws(()=>applyCommand(s,'sarah',command('availability',{date:'2027-02-31',value:'available'})),/calendar date/);
});
test('declining one assignment marks the member unavailable and declines their other published assignments that day',()=>{
 const s=make(),date=s.services[1].date;s.services.push({...structuredClone(s.services[1]),id:'same-day'});
 const out=applyCommand(s,'maya',command('respond',{serviceId:'service-2',slotId:'slot-0',response:'declined'}));
 assert.equal(out.users.find(u=>u.id==='maya').availability[date],'unavailable');assert.ok(out.services.filter(x=>x.date===date).every(x=>x.slots[0].status==='declined'));
});
test('HTTP authentication rejects missing, invalid and unverified credentials before workspace access',async()=>{
 let calls=0;const app=createApp({origins:['https://ninojacobs.github.io'],authenticate:async token=>token==='unverified'?{id:'u',verified:false}:null,repository:{execute:async()=>{calls++;},admit:async()=>true}});
 for(const [token,status] of [[null,401],['bad',401],['unverified',403]]){const r=await app.request('/state',{headers:token?{Authorization:`Bearer ${token}`}:{}});assert.equal(r.status,status);}assert.equal(calls,0);
 const r=await app.request('/state',{headers:{Origin:'https://ninojacobs.github.io'}});assert.equal(r.headers.get('access-control-allow-origin'),'https://ninojacobs.github.io');
});
test('HTTP requests from unexpected origins are rejected and rate limits retain Retry-After',async()=>{
 const app=createApp({origins:['https://ninojacobs.github.io'],authenticate:async()=>({id:'u',verified:true}),repository:{admit:async()=>false}});
 assert.equal((await app.request('/health',{headers:{Origin:'https://evil.example'}})).status,403);
 const r=await app.request('/state',{headers:{Authorization:'Bearer token',Origin:'https://ninojacobs.github.io'}});assert.equal(r.status,429);assert.equal(r.headers.get('Retry-After'),'60');assert.equal(r.headers.get('access-control-allow-origin'),'https://ninojacobs.github.io');
});
