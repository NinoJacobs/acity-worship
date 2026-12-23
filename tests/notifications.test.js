import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,randomBytes} from 'node:crypto';
import * as webpush from 'web-push';
import {seed} from '../dist/model.js';
import {applyCommand} from '../server/domain.js';
import {notificationEvents,pushPreview} from '../server/notification-events.js';
import {isBrowserPushEndpoint,subscriptionSchema,readSchema} from '../server/notifications.js';
import {createApp} from '../server/api.js';
const now=new Date('2026-12-15T12:00:00Z');
const base=()=>{const s=seed(now);s.users.find(u=>u.id==='maya').permission='superadmin';return s;};
const run=(s,actor,type,payload,revision=1)=>{const command={revision:0,type,payload};const after=applyCommand(s,actor,command,now);return {after,events:notificationEvents(s,after,actor,command,revision)};};
test('membership requests notify admins only and approval/rejection notify the applicant',()=>{
 const s=base();const {after,events}=run(s,'jordan','join',{});assert.deepEqual(events.map(e=>e.recipientId),['maya']);assert.ok(events.every(e=>e.adminOnly));
 const approved=run(after,'maya','approve',{userId:'jordan'});assert.deepEqual(approved.events.map(e=>e.recipientId),['jordan']);assert.equal(approved.events[0].kind,'membership_approved');
 const rejected=run(after,'maya','reject',{userId:'jordan'});assert.equal(rejected.events[0].kind,'membership_declined');
});
test('initial roster publication notifies each assigned person, and replayed publication creates no duplicate event',()=>{
 const planned=run(base(),'maya','autoplan',{serviceId:'service-1'}).after;
 const {after,events}=run(planned,'maya','publish',{serviceId:'service-1'},2);assert.equal(events.filter(e=>e.kind==='roster_assigned').length,9);assert.equal(new Set(events.map(e=>e.recipientId)).size,9);
 assert.equal(run(after,'maya','publish',{serviceId:'service-1'},3).events.length,0);
});
test('changed rosters notify both newly assigned people and people removed from the last published roster',()=>{
 const published=run(run(base(),'maya','autoplan',{serviceId:'service-1'}).after,'maya','publish',{serviceId:'service-1'}).after;
 const harmony=published.services[0].slots.find(x=>x.role==='harmony');const previous=harmony.userId;
 let changed=run(published,'maya','reopen',{serviceId:'service-1'}).after;
 changed=run(changed,'maya','assign',{serviceId:'service-1',slotId:harmony.id,userId:'amy'}).after;
 const {events}=run(changed,'maya','publish',{serviceId:'service-1'},4);
 assert.ok(events.some(e=>e.recipientId==='amy'&&e.kind==='roster_assigned'));
 assert.ok(events.some(e=>e.recipientId===previous&&e.kind==='roster_removed'));
});
test('availability changes that decline a published assignment notify administrators while the member arranges cover',()=>{
 const s=run(run(base(),'maya','autoplan',{serviceId:'service-1'}).after,'maya','publish',{serviceId:'service-1'}).after;
 const member=s.services[0].slots.find(x=>x.userId!=='maya').userId;
 const {events}=run(s,member,'availability',{date:s.services[0].date,value:'unavailable'});assert.ok(events.some(e=>e.recipientId==='maya'&&e.kind==='assignment_declined'&&e.adminOnly));
});
test('new admins receive their access change and a pending approvals summary, revoked admins keep only their own access notice',()=>{
 const s=base();const promotion=run(s,'maya','permission',{userId:'sarah',permission:'admin'});assert.equal(promotion.events.length,2);assert.ok(promotion.events.some(e=>e.kind==='access_changed'&&!e.adminOnly));assert.ok(promotion.events.some(e=>e.kind==='pending_approvals'&&e.adminOnly));
 const demotion=run(promotion.after,'maya','permission',{userId:'sarah',permission:'member'});assert.equal(demotion.events.length,1);assert.equal(demotion.events[0].kind,'access_changed');assert.equal(demotion.events[0].adminOnly,false);
});
test('push previews contain no applicant names, emails or inbox detail text',()=>{
 const result=pushPreview({id:'n',kind:'membership_request',title:'Private Person requested to join',body:'Private Person private@example.com',view_name:'team'});assert.equal(result.title,'Membership approval needed');assert.doesNotMatch(JSON.stringify(result),/Private Person|private@example/);
});
test('browser subscription validation blocks non-browser hosts, lookalike hosts, local addresses and malformed keys',()=>{
 for(const value of ['http://fcm.googleapis.com/a','https://127.0.0.1/a','https://169.254.169.254/a','https://fcm.googleapis.com.attacker.com/a','https://attacker.com/a','https://user:password@fcm.googleapis.com/a','https://fcm.googleapis.com:8443/a'])assert.equal(isBrowserPushEndpoint(value),false,value);
 for(const value of ['https://fcm.googleapis.com/a','https://updates.push.services.mozilla.com/a','https://web.push.apple.com/a','https://abc.notify.windows.com/a'])assert.equal(isBrowserPushEndpoint(value),true,value);
 assert.equal(subscriptionSchema.safeParse({endpoint:'https://fcm.googleapis.com/a',keys:{p256dh:'bad',auth:'bad'}}).success,false);
 const curve=createECDH('prime256v1');curve.generateKeys();assert.equal(subscriptionSchema.safeParse({endpoint:'https://fcm.googleapis.com/a',keys:{p256dh:curve.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')},userId:'someone-else'}).success,false);
});
test('read commands are explicit and bounded',()=>{
 assert.equal(readSchema.safeParse({}).success,false);assert.equal(readSchema.safeParse({all:true,ids:['cbbcf174-9359-4026-a839-7fc5b2681218']}).success,false);assert.equal(readSchema.safeParse({ids:['not-a-uuid']}).success,false);assert.equal(readSchema.safeParse({all:true}).success,true);
});
test('notification endpoints derive the recipient from the verified caller and never return private push keys',async()=>{
 const calls=[];const notifications={enabled:true,publicKey:'public',privateKey:'must-not-leak',inbox:async id=>{calls.push(id);return {items:[],unreadCount:0};},flush:async()=>{},read:async(id,body)=>{calls.push(id);return {items:[],unreadCount:0};},status:async(id)=>({subscribed:id==='verified-user'})};
 const app=createApp({authenticate:async()=>({id:'verified-user',verified:true}),repository:{admit:async()=>true},origins:[],notifications});
 let r=await app.request('/notifications');assert.equal(r.status,401);
 r=await app.request('/notifications',{headers:{Authorization:'Bearer token'}});assert.equal(r.status,200);assert.deepEqual(calls,['verified-user']);
 r=await app.request('/push/config',{headers:{Authorization:'Bearer token'}});assert.deepEqual(await r.json(),{enabled:true,publicKey:'public'});
 r=await app.request('/notifications/read',{method:'POST',headers:{Authorization:'Bearer token','Content-Type':'application/json'},body:'{broken'});assert.equal(r.status,400);
});
test('Web Push requests encrypt the payload and sign with the server-only VAPID key',async()=>{
 const curve=createECDH('prime256v1');curve.generateKeys();const keys=webpush.generateVAPIDKeys();const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{p256dh:curve.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
 const request=await webpush.generateRequestDetails(subscription,'sensitive payload',{vapidDetails:{subject:'mailto:admin@example.com',publicKey:keys.publicKey,privateKey:keys.privateKey},TTL:3600});
 assert.equal(request.headers['Content-Encoding'],'aes128gcm');assert.ok(request.headers.Authorization||request.headers.authorization);assert.ok(Buffer.isBuffer(request.body));assert.equal(request.body.includes(Buffer.from('sensitive payload')),false);
});
test('legacy published rosters retain a private snapshot when reopened, so later removals can be notified',()=>{
 const before=base();assert.equal(before.services[1].lastPublishedRoster,undefined);
 const reopened=run(before,'maya','reopen',{serviceId:'service-2'}).after;
 assert.equal(reopened.services[1].lastPublishedRoster.slots.length,9);assert.equal(reopened.services[1].lastPublishedRoster.title,before.services[1].title);
});
