import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../dist/model.js';
import {churchToday,availabilityWindow,sundayDates} from '../dist/calendar.js';
import {ensureCalendar} from '../server/calendar.js';
import {applyCommand,project} from '../server/domain.js';
import {notificationEvents} from '../server/notification-events.js';
import {parseSongCsv,songCsv} from '../dist/song-csv.js';
const now=new Date('2026-12-15T12:00:00Z'),base=()=>seed(now);
const run=(data,actor,type,payload)=>applyCommand(data,actor,{revision:0,type,payload},now);
const song={title:'Goodness, "forever"',artist:'Acity',key:'G',resourceUrl:'https://example.com/chords'};
test('the rolling window uses church time and clamps calendar month ends',()=>{
 assert.equal(churchToday(new Date('2026-12-14T23:00:00Z')),'2026-12-15');
 assert.deepEqual(availabilityWindow(now),{start:'2026-12-15',end:'2027-03-15'});
 assert.equal(availabilityWindow(new Date('2027-01-31T12:00:00Z')).end,'2027-04-30');
 assert.ok(sundayDates(now).every(d=>new Date(d+'T12:00:00Z').getUTCDay()===0));
 assert.equal(sundayDates(now).at(-1),'2027-03-14');
});
test('Sundays replenish idempotently without changing existing services or recreating deleted dates',()=>{
 const s=base(),old=structuredClone(s.services);assert.equal(ensureCalendar(s,now),true);assert.equal(ensureCalendar(s,now),false);
 assert.deepEqual(s.services.slice(0,old.length),old);
 for(const d of sundayDates(now))assert.equal(s.services.filter(x=>x.date===d).length,1);
 const target=s.services.find(x=>x.date==='2027-03-14');const next=run(s,'maya','deleteService',{serviceId:target.id});ensureCalendar(next,now);assert.equal(next.services.some(x=>x.date===target.date),false);
 ensureCalendar(next,new Date('2027-01-15T12:00:00Z'));assert.ok(next.services.some(x=>x.date==='2027-04-11'));assert.equal(next.services.some(x=>x.date===target.date),false);
});
test('availability dates are restricted on the server including direct API commands',()=>{
 const s=base();for(const date of ['2026-12-14','2027-03-16'])assert.throws(()=>run(s,'sarah','availability',{date,value:'available'}),/Availability can only/);
 for(const date of ['2026-12-15','2027-03-15'])assert.equal(run(s,'sarah','availability',{date,value:'available'}).users.find(u=>u.id==='sarah').availability[date],'available');
 assert.deepEqual(project(s,'sarah',1,now).availabilityWindow,{start:'2026-12-15',end:'2027-03-15'});
});
test('service deletion is admin-only and notifies rostered people without leaking a private draft',()=>{
 const s=base();assert.throws(()=>run(s,'sarah','deleteService',{serviceId:'service-2'}),/Only church administrators/);
 const next=run(s,'maya','deleteService',{serviceId:'service-2'}),events=notificationEvents(s,next,'maya',{type:'deleteService',payload:{serviceId:'service-2'}},2);
 assert.equal(events.length,9);assert.ok(events.every(e=>e.kind==='service_deleted'&&!e.serviceId));
 const draft=run(s,'maya','deleteService',{serviceId:'service-1'});assert.equal(notificationEvents(s,draft,'maya',{type:'deleteService',payload:{serviceId:'service-1'}},3).length,0);
});
test('songs require approved access for viewing, admin writes and safe HTTPS resource links',()=>{
 let s=base();for(const resourceUrl of ['javascript:alert(1)','http://example.com','https://name:password@example.com'])assert.throws(()=>run(s,'maya','song',{...song,resourceUrl}));
 assert.throws(()=>run(s,'sarah','song',song),/Only church administrators/);
 s=run(s,'maya','song',song);assert.equal(project(s,'sarah',1,now).songs.length,1);assert.equal(project(s,'nathan',1,now).songs.length,0);
 const id=s.songs[0].id;s=run(s,'maya','setlist',{serviceId:'service-2',songIds:[id]});s=run(s,'maya','song',{...song,id,resourceUrl:'https://example.com/new'});s=run(s,'maya','deleteSong',{songId:id});assert.equal(s.services[1].setlist[0].resourceUrl,'https://example.com/new');
});
test('only the rostered lead vocalist or admin can select and order service songs',()=>{
 let s=run(base(),'maya','song',song);s=run(s,'maya','song',{...song,title:'Second'});const ids=s.songs.map(x=>x.id);
 // Maya is the lead vocalist on the published sample roster. Give Sarah that role.
 s.services[1].slots[0].userId='sarah';
 const next=run(s,'sarah','setlist',{serviceId:'service-2',songIds:ids.toReversed()});assert.deepEqual(next.services[1].setlist.map(x=>x.id),ids.toReversed());
 assert.throws(()=>run(s,'amy','setlist',{serviceId:'service-2',songIds:ids}),/rostered lead/);
 s.services[1].slots[0].status='declined';assert.throws(()=>run(s,'sarah','setlist',{serviceId:'service-2',songIds:ids}),/rostered lead/);
 assert.throws(()=>run(s,'maya','setlist',{serviceId:'service-1',songIds:[ids[0],ids[0]]}));
});
test('bulk song add/update/delete is atomic and duplicate IDs are rejected',()=>{
 let s=run(base(),'maya','song',song);const id=s.songs[0].id;
 const changes=[{action:'update',id,...song,title:'Updated'},{action:'add',id:'',...song,title:'New'}];
 const next=run(s,'maya','bulkSongs',{changes});assert.deepEqual(next.songs.map(x=>x.title),['Updated','New']);
 assert.throws(()=>run(s,'maya','bulkSongs',{changes:[...changes,{action:'delete',id:'missing',title:'',artist:'',key:'',resourceUrl:''}]}),/no longer exists/);assert.equal(s.songs[0].title,song.title);
 assert.throws(()=>run(s,'maya','bulkSongs',{changes:[changes[0],changes[0]]}),/once per batch/);
 assert.throws(()=>run(s,'sarah','bulkSongs',{changes}),/Only church administrators/);
 assert.equal(run(s,'maya','bulkSongs',{changes:[{action:'delete',id,title:'',artist:'',key:'',resourceUrl:''}]}).songs.length,0);
});
test('CSV handles commas, quotes, CRLF, formula-like titles and rejects malformed or oversized batches',()=>{
 const songs=[{id:'id-1',...song},{id:'id-2',...song,title:'=dangerous formula'}];assert.deepEqual(parseSongCsv(songCsv(songs)),songs.map(x=>({action:'update',...x})));
 assert.throws(()=>parseSongCsv('id,title\nx,y'),/columns/);assert.throws(()=>parseSongCsv('action,id,title,artist,key,resourceUrl\nadd,,"unfinished'),/not closed/);
 assert.throws(()=>parseSongCsv('action,id,title,artist,key,resourceUrl\n'+Array(101).fill('add,,a,,,https://example.com').join('\n')),/1 and 100/);
});
function replacementState(){const s=base(),service=s.services[1];service.slots=service.slots.filter(x=>x.role==='keys');service.slots[0].userId='leah';s.users.find(u=>u.id==='zoe').availability[service.date]='available';return s;}
test('declining keeps responsibility with the member and notifies both them and admins',()=>{
 const s=replacementState(),slot=s.services[1].slots[0],cmd={type:'respond',payload:{serviceId:'service-2',slotId:slot.id,response:'declined'}};
 const next=run(s,'leah',cmd.type,cmd.payload),events=notificationEvents(s,next,'leah',cmd,2);
 assert.ok(events.some(e=>e.recipientId==='leah'&&e.kind==='replacement_needed'));assert.match(events.find(e=>e.kind==='assignment_declined').body,/They are responsible/);
 assert.equal(next.services[1].slots[0].userId,'leah');
});
test('members nominate only their own eligible agreed replacement; only admins apply the roster change',()=>{
 let s=replacementState(),slot=s.services[1].slots[0];s=run(s,'leah','respond',{serviceId:'service-2',slotId:slot.id,response:'declined'});
 const payload={serviceId:'service-2',slotId:slot.id,candidateId:'zoe',note:'Agreed by phone',agreed:true};
 assert.throws(()=>run(s,'amy','replacement',payload),/own declined/);assert.throws(()=>run(s,'leah','replacement',{...payload,agreed:false}));
 assert.throws(()=>run(s,'leah','replacement',{...payload,candidateId:'nathan'}),/approved, available/);
 s=run(s,'leah','replacement',payload);const replanned=run(run(s,'maya','reopen',{serviceId:'service-2'}),'maya','autoplan',{serviceId:'service-2'});assert.equal(replanned.services[1].slots[0].replacement,undefined);assert.equal(s.services[1].slots[0].userId,'leah');assert.ok(project(s,'leah',1,now).services[1].replacementCandidates[slot.id].includes('zoe'));
 assert.throws(()=>run(s,'leah','applyReplacement',{serviceId:'service-2',slotId:slot.id}),/Only church administrators/);
 const next=run(s,'maya','applyReplacement',{serviceId:'service-2',slotId:slot.id});assert.equal(next.services[1].published,true);assert.equal(next.services[1].slots[0].userId,'zoe');assert.equal(next.services[1].slots[0].status,'pending');
 const events=notificationEvents(s,next,'maya',{type:'applyReplacement',payload:{serviceId:'service-2',slotId:slot.id}},3);assert.ok(events.some(e=>e.recipientId==='zoe'&&e.kind==='roster_assigned'));assert.ok(events.some(e=>e.recipientId==='leah'&&e.kind==='replacement_applied'));
 s.users.find(u=>u.id==='zoe').availability[s.services[1].date]='unavailable';assert.throws(()=>run(s,'maya','applyReplacement',{serviceId:'service-2',slotId:slot.id}),/no longer eligible/);
});

test('service song keys are independent, survive library edits, and are limited to selected songs',()=>{
 let s=base();s.songs=[{id:'key-song',title:'Jesus the Only',artist:'Acity',key:'G',resourceUrl:'https://example.com/chords'}];
 s=run(s,'maya','setlist',{serviceId:'service-1',songIds:['key-song'],songKeys:{'key-song':'Cm'}});
 assert.equal(s.services[0].setlist[0].serviceKey,'Cm');assert.equal(s.songs[0].key,'G');
 s=run(s,'maya','song',{...s.songs[0],key:'D'});assert.equal(s.services[0].setlist[0].serviceKey,'Cm');assert.equal(s.services[0].setlist[0].key,'D');
 s=run(s,'maya','setlist',{serviceId:'service-1',songIds:['key-song']});assert.equal(s.services[0].setlist[0].serviceKey,'Cm');
 assert.throws(()=>run(s,'maya','setlist',{serviceId:'service-1',songIds:['key-song'],songKeys:{'key-song':'<script>'}}));
 assert.throws(()=>run(s,'maya','setlist',{serviceId:'service-1',songIds:[],songKeys:{'key-song':'C'}}),/only for songs/);
 s=run(s,'maya','deleteSong',{songId:'key-song'});assert.equal(s.services[0].setlist[0].serviceKey,'Cm');
});

test('new church events and practices expose availability on any scheduled future date without rewriting choices',()=>{
 const date='2027-05-20',details={title:'Church event test',date,time:'18:00',rehearsal:'17:00',duration:60,location:'Church',notes:'',roles:[]};
 let s=base();s.users.find(u=>u.id==='sarah').availability[date]='unknown';
 for(const eventType of ['event','practice','service']){
  const next=run(s,'maya','service',{...details,eventType});
  const event=next.services.at(-1);
  assert.equal(event.eventType,eventType);
  assert.ok(project(next,'sarah',1,now).services.some(x=>x.id===event.id));
  assert.equal(next.users.find(u=>u.id==='sarah').availability[date],'unknown');
  const changed=run(next,'sarah','availability',{date,value:'unavailable'});
  const withRoles=run(changed,'maya','service',{...details,eventType,id:event.id,roles:['lead']});
  const roster=run(withRoles,'maya','autoplan',{serviceId:event.id}).services.find(x=>x.id===event.id);
  assert.ok(roster.slots[0].userId);
  assert.notEqual(roster.slots[0].userId,'sarah');
  assert.equal(changed.users.find(u=>u.id==='sarah').availability[date],'unavailable');
  assert.throws(()=>run(next,'sarah','availability',{date:'2027-05-21',value:'available'}),/Availability can only/);
 }
});
