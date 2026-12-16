import {test} from 'node:test';
import assert from 'node:assert/strict';
import {southAfricanHolidays,birthdayDate,calendarEntries,songUsage} from '../dist/events.js';
import {personalEvents,calendarFile,createCalendarSubscriptions,digest} from '../server/calendar-subscriptions.js';
import {createGoogleCalendar,googleEvent} from '../server/google-calendar.js';
import {applyCommand,project} from '../server/domain.js';
import {ensureCalendar} from '../server/calendar.js';
import {createApp} from '../server/api.js';
const now=new Date('2026-12-16T10:00:00Z'),command=(type,payload)=>({type,payload,revision:0});
const fixture=()=>({users:[{id:'admin',name:'Admin',permission:'superadmin',membership:'approved',roles:[],availability:{}},{id:'a',name:'Alice',permission:'member',membership:'approved',roles:['keys'],availability:{},birthday:'02-29',shareBirthday:true},{id:'b',name:'Bob',permission:'member',membership:'approved',roles:[],availability:{},birthday:'12-25',shareBirthday:false},{id:'pending',name:'Pending',permission:'member',membership:'pending',birthday:'01-01',shareBirthday:true}],songs:[{id:'song',title:'Test song',artist:'Artist'}],activity:[],services:[{id:'s',title:'Band practice',eventType:'practice',date:'2026-12-18',time:'19:00',rehearsal:'',location:'Acity',duration:90,published:true,setlist:[],slots:[{id:'slot',role:'keys',userId:'a',status:'pending'}]}]});
test('South African statutory holidays match official 2026/2027 dates and Sunday observance',()=>{
 const dates=y=>new Map(southAfricanHolidays(y).map(x=>[x.title,x.date]));
 assert.equal(dates(2026).get('Good Friday'),'2026-04-03');assert.equal(dates(2026).get('Family Day'),'2026-04-06');assert.equal(dates(2026).get('National Women’s Day (observed)'),'2026-08-10');
 assert.equal(dates(2027).get('Good Friday'),'2027-03-26');assert.equal(dates(2027).get('Human Rights Day (observed)'),'2027-03-22');assert.equal(dates(2027).get('Day of Goodwill (observed)'),'2027-12-27');
});
test('birthdays validate real month/day, preserve leap days and hide unshared profiles from peers',()=>{
 let data=fixture();for(const birthday of ['02-30','00-00','13-01','1-01','2020-01-01'])assert.throws(()=>applyCommand(data,'a',command('profile',{name:'Alice',bio:'',roles:[],primary:'',birthday,shareBirthday:true})),/birthday|Invalid|pattern/);
 data=applyCommand(data,'a',command('profile',{name:'Alice',bio:'',roles:[],primary:'',birthday:'02-29',shareBirthday:true}));
 const visible=project(data,'a',1);assert.equal(visible.users.find(u=>u.id==='b').birthday,undefined);assert.equal(visible.users.some(u=>u.id==='pending'),false);
 const entries=calendarEntries(visible,2027).filter(e=>e.kind==='birthday');assert.deepEqual(entries.map(e=>e.date),['2027-02-28']);assert.equal(birthdayDate('02-29',2028),'2028-02-29');
 data=applyCommand(data,'a',command('profile',{name:'Alice',bio:'',roles:[],primary:'',birthday:'',shareBirthday:false}));assert.equal(data.users[1].birthday,'');assert.equal(calendarEntries(project(data,'b',2),2027).filter(e=>e.kind==='birthday').length,0);
});
test('admins can create practice or general events on weekdays with optional rehearsals/roles; members cannot',()=>{
 const data=fixture(),payload={eventType:'event',duration:90,title:'Wednesday prayer',date:'2026-12-23',time:'18:00',rehearsal:'',location:'Acity',notes:'',roles:[]};
 assert.throws(()=>applyCommand(data,'a',command('service',payload)),/administrators/);
 const result=applyCommand(data,'admin',command('service',payload),now),event=result.services.at(-1);assert.equal(event.eventType,'event');assert.equal(event.slots.length,0);assert.equal(event.duration,90);
 const published=applyCommand(result,'admin',command('publish',{serviceId:event.id}));assert.equal(published.services.at(-1).published,true);
 const going=applyCommand(published,'a',command('attendance',{serviceId:event.id,going:true}));assert.equal(personalEvents(going,'a').length,2);
 const left=applyCommand(going,'a',command('attendance',{serviceId:event.id,going:false}));assert.equal(personalEvents(left,'a').length,1);
 assert.throws(()=>applyCommand(published,'pending',command('attendance',{serviceId:event.id,going:true})),/approved/);
});
test('a Sunday practice does not prevent Sunday creation or suppress it when deleted',()=>{
 const data=fixture();data.services[0].date='2026-12-20';ensureCalendar(data,now);assert.equal(data.services.filter(s=>s.date==='2026-12-20').length,2);
 const deleted=applyCommand(data,'admin',command('deleteService',{serviceId:'s'}),now);assert.ok(!deleted.deletedSundayDates?.includes('2026-12-20'));
});
test('personal calendars include only published participating events and remove declined or revoked access',()=>{
 const data=fixture();data.services[0].rehearsal='18:00';let events=personalEvents(data,'a');assert.equal(events.length,2);assert.equal(events[0].start,'2026-12-18T16:00:00.000Z');assert.equal(events[1].end,'2026-12-18T18:30:00.000Z');assert.deepEqual(personalEvents(data,'b'),[]);
 assert.equal(googleEvent(events[1]).reminders.overrides[0].minutes,2880);
 data.services[0].slots[0].status='declined';assert.equal(personalEvents(data,'a').length,0);
 data.services[0].attendeeIds=['a'];assert.equal(personalEvents(data,'a').length,2);data.services[0].published=false;assert.equal(personalEvents(data,'a').length,0);
 data.services[0].published=true;data.users[1].membership='none';assert.equal(personalEvents(data,'a').length,0);
});
test('iCalendar keeps stable IDs, UTC times, two-day alarms, CRLF escaping and UTF-8 line folding',()=>{
 const data=fixture(),events=personalEvents(data,'a');events[0].title='é'.repeat(90)+'\nEND:VEVENT';const text=calendarFile(events,'https://example.com/');
 assert.match(text,/TRIGGER:-P2D\r\n/);assert.match(text,/DTSTART:20261218T170000Z/);assert.match(text,/\\nEND:VEVENT/);assert.equal(text.split('\r\n').filter(l=>l==='END:VEVENT').length,1);
 assert.ok(text.split('\r\n').every(line=>Buffer.byteLength(line)<=75));data.services[0].time='20:00';assert.equal(personalEvents(data,'a')[0].id,events[0].id);assert.equal(text.includes('birthday'),false);
});
test('song reports count distinct past published service uses, exclude drafts/future/practices and retain deleted-song history',()=>{
 const data=fixture(),song=data.songs[0];data.services=[];for(const [id,date,published,eventType] of [['past','2026-12-01',true,'service'],['today','2026-12-16',true,'service'],['future','2026-12-20',true,'service'],['draft','2026-12-02',false,'service'],['practice','2026-12-03',true,'practice'],['old','2025-01-01',true,'service']])data.services.push({id,title:id,date,published,eventType,setlist:[song,song]});
 let report=songUsage(data,{now})[0];assert.equal(report.count,3);assert.equal(report.lastUsed,'2026-12-16');assert.equal(report.upcoming.length,1);
 assert.equal(songUsage(data,{now,year:'2026',includePractices:true})[0].count,3);data.songs=[];report=songUsage(data,{now})[0];assert.equal(report.deleted,true);assert.equal(report.count,3);
});
test('subscriptions require consent, hash bearer tokens, rotate them, and provide a public feed endpoint without bypassing other auth',async()=>{
 const data=fixture();let stored;const pool={query:async(sql,args)=>{if(sql.startsWith('SELECT data'))return {rows:[{data}]};if(sql.startsWith('INSERT')){stored=args[1];return {rows:[]};}if(sql.includes('CROSS JOIN'))return {rows:args[0]===stored?[{data,user_id:'a'}]:[]};return {rows:[]};}};
 const calendars=createCalendarSubscriptions(pool,{apiUrl:'https://api.example.com',frontendUrl:'https://example.com/'});
 await assert.rejects(()=>calendars.enable('a',{consent:false}),/Allow/);const first=await calendars.enable('a',{consent:true}),token=first.url.split('/').pop().slice(0,-4);assert.equal(stored,digest(token));assert.notEqual(stored,token);assert.match(await calendars.feed(token),/Band practice/);
 await calendars.enable('a',{consent:true});await assert.rejects(()=>calendars.feed(token),/not found/);await assert.rejects(()=>calendars.feed('../state'),/not found/);
 const app=createApp({calendars,origins:[],authenticate:async()=>null,repository:{}});assert.equal((await app.request('/state')).status,401);assert.equal((await app.request('/calendar/subscription')).status,401);assert.equal((await app.request('/calendar/feed/'+token+'.ics')).status,404);
});
test('Google integration is disabled without credentials and never calls Google before consent',async()=>{
 let calls=0;const google=createGoogleCalendar({query:async()=>({rows:[]})},{frontendUrl:'https://example.com/'},async()=>{calls++;});
 await assert.rejects(()=>google.start('a',{consent:true}),/OAuth/);await google.syncAll();assert.equal(calls,0);
 const url=new URL(google.callback(new URLSearchParams({code:'transient',state:'state',redirect_uri:'https://evil.example'})));assert.equal(url.origin,'https://example.com');assert.equal(url.search,'');assert.match(url.hash,/code=transient/);
});
