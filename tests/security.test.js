import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../dist/model.js';
import {applyCommand,project,ensureUser} from '../server/domain.js';
import {createApp} from '../server/api.js';
const make=()=>seed(new Date('2026-12-15T12:00:00'));
const command=(type,payload)=>({revision:0,type,payload});
test('server bootstraps the protected owner from verified identity and rejects client self-escalation',()=>{
 const data={users:[],services:[],activity:[]};let r=ensureUser(data,{id:'a',name:'Admin',email:'ninojacobs1@gmail.com'},'ninojacobs1@gmail.com');assert.equal(r.user.permission,'superadmin');assert.equal(r.user.membership,'approved');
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
const withOwner=()=>{const s=make();s.users.find(u=>u.id==='maya').permission='superadmin';return s;};
test('the configured owner is upgraded to super admin automatically, including existing accounts',()=>{
 const s=make(),owner=s.users.find(u=>u.id==='maya');owner.email='ninojacobs1@gmail.com';owner.permission='admin';
 const r=ensureUser(s,{id:owner.id,email:owner.email,name:owner.name},'ninojacobs1@gmail.com');assert.equal(r.user.permission,'superadmin');assert.equal(r.changed,true);assert.equal(r.user.membership,'approved');
});
test('super admin can grant and revoke admin access without changing the member’s profile or approval',()=>{
 const s=withOwner(),before=s.users.find(u=>u.id==='sarah');const promoted=applyCommand(s,'maya',command('permission',{userId:'sarah',permission:'admin'}));
 assert.deepEqual(promoted.users.find(u=>u.id==='sarah'),{...before,permission:'admin'});assert.equal(s.users.find(u=>u.id==='sarah').permission,'member');
 assert.match(promoted.activity[0].text,/granted administrator access to Sarah Williams/);
 const demoted=applyCommand(promoted,'maya',command('permission',{userId:'sarah',permission:'member'}));assert.deepEqual(demoted.users.find(u=>u.id==='sarah'),before);assert.match(demoted.activity[0].text,/removed administrator access from Sarah Williams/);
});
test('delegated admin access survives future authenticated workspace requests and reloads',()=>{
 const s=applyCommand(withOwner(),'maya',command('permission',{userId:'sarah',permission:'admin'}));const u=s.users.find(u=>u.id==='sarah');
 ensureUser(s,{id:u.id,email:u.email,name:u.name},'ninojacobs1@gmail.com');assert.equal(u.permission,'admin');
 const out=project(s,u.id,1);assert.equal(out.services[0].slots.length,9);assert.ok(out.users.some(u=>u.id==='nathan'));
 const created=applyCommand(s,u.id,command('service',{title:'Delegated admin service',date:'2027-03-21',time:'09:00',rehearsal:'08:00',location:'Acity',notes:'',roles:['keys']}));assert.equal(created.services.at(-1).title,'Delegated admin service');
});
test('members and delegated admins cannot grant roles, revoke roles or appoint themselves',()=>{
 const s=applyCommand(withOwner(),'maya',command('permission',{userId:'sarah',permission:'admin'}));
 for(const actor of ['daniel','sarah'])for(const permission of ['admin','member'])assert.throws(()=>applyCommand(s,actor,command('permission',{userId:actor,permission})),/Only the super admin/);
});
test('super-admin access is protected against self-demotion, removing the owner and appointing another super admin',()=>{
 const s=withOwner();assert.throws(()=>applyCommand(s,'maya',command('permission',{userId:'maya',permission:'member'})),/protected super-admin/);
 assert.throws(()=>applyCommand(s,'maya',command('permission',{userId:'sarah',permission:'superadmin'})),/Invalid option/);
 assert.throws(()=>applyCommand(s,'maya',command('permission',{userId:'nathan',permission:'admin'})),/Approve the church membership/);
 assert.throws(()=>applyCommand(s,'maya',command('permission',{userId:'missing',permission:'admin'})),/Member not found/);
});
test('revoking admin access blocks further service/roster writes immediately while preserving member read access',()=>{
 let s=applyCommand(withOwner(),'maya',command('permission',{userId:'sarah',permission:'admin'}));s=applyCommand(s,'maya',command('permission',{userId:'sarah',permission:'member'}));
 assert.throws(()=>applyCommand(s,'sarah',command('reopen',{serviceId:'service-2'})),/Only church administrators/);
 const out=project(s,'sarah',3);assert.equal(out.services[1].slots.length,9);assert.equal(out.services[0].slots.length,0);assert.ok(out.users.some(u=>u.id==='maya'));assert.equal(out.users.find(u=>u.id==='maya').email,undefined);
});
test('super admin can auto-plan and publish as well as manage delegated access',()=>{
 const s=withOwner(),planned=applyCommand(s,'maya',command('autoplan',{serviceId:'service-1'}));const next=applyCommand(planned,'maya',command('publish',{serviceId:'service-1'}));assert.equal(next.services[0].published,true);
});
