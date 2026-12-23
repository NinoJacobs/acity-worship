import {z} from 'zod';
import {availabilityWindow,isAvailabilityDate} from '../dist/calendar.js';
import {rosterSnapshot} from './notification-events.js';
import {ROLES,autoPlan,publish,eligible,setAvailability,roleName,hasAdminAccess} from '../dist/model.js';
const roles=ROLES.map(r=>r.id),id=z.string().min(1).max(100),role=z.enum(roles);
export class ApiError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new ApiError(status,message);};
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>!isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x,'Choose a valid calendar date.');
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const resourceUrl=z.string().trim().max(2048).refine(value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}},'Use a full HTTPS resource link.');
const songFields={title:z.string().trim().min(1).max(120),artist:z.string().trim().max(120),key:z.string().trim().max(20),resourceUrl};
const songChange=z.discriminatedUnion('action',[
 z.object({action:z.literal('add'),id:z.literal(''),...songFields}).strict(),
 z.object({action:z.literal('update'),id,...songFields}).strict(),
 z.object({action:z.literal('delete'),id,title:z.string().max(120),artist:z.string().max(120),key:z.string().max(20),resourceUrl:z.string().max(2048)}).strict(),
]);
const birthday=z.union([z.literal(''),z.string().regex(/^\d{2}-\d{2}$/).refine(x=>Number.isFinite(Date.parse('2000-'+x+'T12:00:00Z'))&&new Date('2000-'+x+'T12:00:00Z').toISOString().slice(5,10)===x,'Choose a valid birthday.').refine(x=>x>='01-01'&&x<='12-31')]);
const schemas={
 profile:z.object({birthday:birthday.optional(),shareBirthday:z.boolean().optional(),name:z.string().trim().min(1).max(60),bio:z.string().trim().max(300),roles:z.array(role).max(roles.length).refine(xs=>new Set(xs).size===xs.length),primary:z.union([role,z.literal('')])}).strict(),
 join:z.object({}).strict(),
 availability:z.object({date,value:z.enum(['available','unavailable','unknown'])}).strict(),
 approve:z.object({userId:id}).strict(),reject:z.object({userId:id}).strict(),
 permission:z.object({userId:id,permission:z.enum(['admin','member'])}).strict(),
 attendance:z.object({serviceId:id,going:z.boolean()}).strict(),
 service:z.object({eventType:z.enum(['service','practice','event']).default('service'),duration:z.number().int().min(15).max(1440).default(120),id:id.optional(),title:z.string().trim().min(1).max(80),date,time,rehearsal:z.union([time,z.literal('')]),location:z.string().trim().min(1).max(100),notes:z.string().trim().max(1000),roles:z.array(role).max(roles.length).refine(xs=>new Set(xs).size===xs.length)}).strict(),
 assign:z.object({serviceId:id,slotId:id,userId:id.nullable()}).strict(),
 lock:z.object({serviceId:id,slotId:id,locked:z.boolean()}).strict(),
 autoplan:z.object({serviceId:id}).strict(),publish:z.object({serviceId:id}).strict(),reopen:z.object({serviceId:id}).strict(),
 deleteService:z.object({serviceId:id}).strict(),
 song:z.object({id:id.optional(),...songFields}).strict(),
 deleteSong:z.object({songId:id}).strict(),
 bulkSongs:z.object({changes:z.array(songChange).min(1).max(100)}).strict(),
 setlist:z.object({serviceId:id,sourceId:id.optional(),scope:z.enum(['copy','link','all','detach']).optional(),songKeys:z.record(id,z.string().regex(/^(?:[A-G](?:#|b)?m?)?$/)).refine(x=>Object.keys(x).length<=30).optional(),songIds:z.array(id).max(30).refine(xs=>new Set(xs).size===xs.length)}).strict(),
 replacement:z.object({serviceId:id,slotId:id,candidateId:id,note:z.string().trim().max(300),agreed:z.literal(true)}).strict(),
 applyReplacement:z.object({serviceId:id,slotId:id}).strict(),
 respond:z.object({serviceId:id,slotId:id,response:z.enum(['confirmed','declined'])}).strict(),
};
export const commandSchema=z.object({revision:z.number().int().nonnegative().safe(),type:z.enum(Object.keys(schemas)),payload:z.record(z.string(),z.unknown())}).strict();
export function ensureUser(data,identity,adminEmail){
 let user=data.users.find(u=>u.id===identity.id),changed=false;
 const owner=identity.email.toLowerCase()===adminEmail.toLowerCase();
 if(!user){if(data.users.length>=2000)fail(409,'The church member limit has been reached. Contact the administrator.');user={id:identity.id,name:identity.name||identity.email.split('@')[0],email:identity.email,initials:'',roles:[],primary:'',permission:owner?'superadmin':'member',membership:owner?'approved':'none',color:'green',bio:'',availability:{}};data.users.push(user);changed=true;}
 // The protected owner comes from the verified identity, never from browser input.
 if(user.email!==identity.email){user.email=identity.email;changed=true;}
 // Preserve delegated admins across requests. Only the configured owner is super admin.
 const permission=owner?'superadmin':user.permission==='admin'&&user.membership==='approved'?'admin':'member';
 if(user.permission!==permission){user.permission=permission;changed=true;}
 if(owner&&user.membership!=='approved'){user.membership='approved';changed=true;}
 const initials=user.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
 if(user.initials!==initials){user.initials=initials;changed=true;}
 return {user,changed};
}
export function project(data,userId,revision,now=new Date()){
 const actor=data.users.find(u=>u.id===userId);if(!actor)fail(401,'Sign in to continue.');
 const admin=hasAdminAccess(actor),member=actor.membership==='approved';
 return {version:2,revision:Number(revision),userId,availabilityWindow:availabilityWindow(now),songs:member?structuredClone(data.songs||[]):[],
  users:data.users.filter(u=>admin||u.id===userId||(member&&u.membership==='approved')).map(u=>{
   if(admin||u.id===userId)return structuredClone(u);
   const {email,availability,bio,birthday,shareBirthday,...publicProfile}=u;return {...publicProfile,bio:bio||'',availability:{},...(shareBirthday?{birthday,shareBirthday:true}:{})};
  }),
  services:data.services.map(s=>admin||(member&&s.published)?((({lastPublishedRoster,...visible})=>({...structuredClone(visible),replacementCandidates:Object.fromEntries(s.slots.filter(x=>x.userId===userId&&x.status==='declined').map(slot=>[slot.id,data.users.filter(u=>u.id!==userId&&eligible(data,s,slot.role,u)&&!s.slots.some(x=>x.userId===u.id)).map(u=>u.id)]))}))(s)):{id:s.id,title:s.title,date:s.date,time:s.time,rehearsal:s.rehearsal,eventType:s.eventType||'service',duration:s.duration||120,location:s.location,notes:'',published:false,slots:[]}),
  activity:admin?structuredClone(data.activity):[],
 };
}
export function applyCommand(data,actorId,raw,now=new Date()){
 const parsed=commandSchema.safeParse(raw);if(!parsed.success)fail(400,'Choose a valid command and workspace revision.');
 const input=schemas[raw.type].safeParse(raw.payload);if(!input.success)fail(400,input.error.issues.map(x=>`${x.path.join('.')||'Input'}: ${x.message}`).join(' '));
 const p=input.data,type=raw.type;let next=structuredClone(data);next.userId=actorId;
 const actor=next.users.find(u=>u.id===actorId);if(!actor)fail(401,'Sign in to continue.');
 const admin=['approve','reject','service','assign','lock','autoplan','publish','reopen','deleteService','song','deleteSong','bulkSongs','applyReplacement'];if(admin.includes(type)&&!hasAdminAccess(actor))fail(403,'Only church administrators can do that.');
 if(type==='permission'&&(!hasAdminAccess(actor)||actor.permission!=='superadmin'))fail(403,'Only the super admin can change administrator access.');
 const getService=()=>{const s=next.services.find(x=>x.id===p.serviceId);if(!s)fail(404,'Service not found.');return s;};
 const draft=()=>{const s=getService();if(s.published)fail(409,'Reopen this roster before editing it.');return s;};
 const slotFor=s=>{const slot=s.slots.find(x=>x.id===p.slotId);if(!slot)fail(404,'Assignment not found.');return slot;};
 switch(type){
 case 'profile':if(p.shareBirthday&&!(p.birthday??actor.birthday))fail(400,'Add your birthday before sharing it.');if(p.primary&&!p.roles.includes(p.primary))fail(400,'Choose a preferred role from your selected roles.');Object.assign(actor,p,{initials:p.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()});break;
 case 'attendance':{const s=getService();if(actor.membership!=='approved'||!s.published)fail(403,'Join a published event as an approved church member.');s.attendeeIds=[...new Set([...(s.attendeeIds||[]).filter(x=>x!==actorId),...(p.going?[actorId]:[])])];break;}
 case 'join':if(actor.membership!=='none')fail(409,'A membership request already exists.');actor.membership='pending';break;
 case 'availability':{const w=availabilityWindow(now);if(!isAvailabilityDate(p.date,w,next.services))fail(400,`Availability can only be set from ${w.start} through ${w.end} or for a scheduled upcoming event.`);next=setAvailability(next,actorId,p.date,p.value);break;}
 case 'approve':case 'reject':{const u=next.users.find(x=>x.id===p.userId);if(!u)fail(404,'Member not found.');if(u.membership!=='pending')fail(409,'This request has already been reviewed.');u.membership=type==='approve'?'approved':'none';break;}
 case 'permission':{
  const target=next.users.find(u=>u.id===p.userId);if(!target)fail(404,'Member not found.');
  if(target.permission==='superadmin'||target.id===actorId)fail(403,'The protected super-admin account cannot be changed.');
  if(target.membership!=='approved')fail(400,'Approve the church membership before changing administrator access.');
  target.permission=p.permission;break;
 }
 case 'service':{
  if(p.rehearsal&&p.rehearsal>p.time)fail(400,'Rehearsal must be before the service.');
  const existing=p.id?next.services.find(x=>x.id===p.id):null;if(p.id&&!existing)fail(404,'Service not found.');
  if(!existing&&next.services.length>=500)fail(409,'Archive older services before creating more.');
  const {roles:required,id:serviceId,...details}=p;
  const s={...details,attendeeIds:existing?.attendeeIds||[],calendarUpdatedAt:now.toISOString(),setlist:existing?.setlist||[],...(existing?.songGroup?{songGroup:existing.songGroup}:{}),...(existing?.autoGenerated?{autoGenerated:true}:{}),...(existing?.lastPublishedRoster?{lastPublishedRoster:existing.lastPublishedRoster}:{}),id:existing?.id||crypto.randomUUID(),published:false,slots:required.map(r=>{const old=existing?.slots.find(x=>x.role===r);if(old){const {replacement,...kept}=old;return {...kept,status:'draft'};}return {id:crypto.randomUUID(),role:r,userId:null,status:'draft',locked:false};})};
  if(existing)next.services[next.services.findIndex(x=>x.id===s.id)]=s;else next.services.push(s);break;
 }
 case 'assign':{const s=draft(),slot=slotFor(s),u=next.users.find(x=>x.id===p.userId);if(p.userId&&(!u||!eligible(next,s,slot.role,u)||s.slots.some(x=>x.id!==slot.id&&x.userId===p.userId)))fail(400,'This member is not eligible or is already assigned.');if(slot.userId!==p.userId)delete slot.replacement;Object.assign(slot,{userId:p.userId,status:'draft',locked:Boolean(p.userId)});break;}
 case 'lock':{const slot=slotFor(draft());if(!slot.userId)fail(400,'Choose a member before keeping an assignment.');slot.locked=p.locked;break;}
 case 'autoplan':draft();try{next=autoPlan(next,p.serviceId);}catch(e){fail(400,e.message);}break;
 case 'publish':getService();try{next=publish(next,p.serviceId);const published=next.services.find(s=>s.id===p.serviceId);published.lastPublishedRoster=rosterSnapshot(published);}catch(e){fail(400,e.message);}break;
 case 'reopen':{const s=getService();if(s.published&&!s.lastPublishedRoster)s.lastPublishedRoster=rosterSnapshot(s);s.published=false;break;}
 case 'deleteService':{const s=getService();next.services=next.services.filter(x=>x.id!==s.id);if((s.eventType||'service')==='service'&&new Date(s.date+'T12:00:00Z').getUTCDay()===0)next.deletedSundayDates=[...new Set([...(next.deletedSundayDates||[]),s.date])];break;}
 case 'song':case 'deleteSong':case 'bulkSongs':{
  next.songs??=[];
  const changes=type==='bulkSongs'?p.changes:type==='deleteSong'?[{action:'delete',id:p.songId}]:[{...p,id:p.id||'',action:p.id?'update':'add'}];
  const touched=new Set();for(const c of changes){
   if(c.id&&touched.has(c.id))fail(400,'Each existing song can only be changed once per batch.');if(c.id)touched.add(c.id);
   const index=next.songs.findIndex(x=>x.id===c.id);if(c.action!=='add'&&index<0)fail(404,'A song no longer exists. Refresh the library before saving.');
   if(c.action==='delete'){next.songs.splice(index,1);continue;}
   const song={id:c.action==='add'?crypto.randomUUID():c.id,title:c.title,artist:c.artist,key:c.key,resourceUrl:c.resourceUrl};
   if(c.action==='add')next.songs.push(song);else{next.songs[index]=song;for(const service of next.services)if(service.setlist)service.setlist=service.setlist.map(x=>x.id===song.id?{...structuredClone(song),...(x.serviceKey!==undefined?{serviceKey:x.serviceKey}:{})}:x);}
  }
  if(next.songs.length>2000)fail(409,'The library supports up to 2,000 songs.');break;
 }
 case 'setlist':{
  const s=getService();
  const editable=t=>hasAdminAccess(actor)||(actor.membership==='approved'&&t.published&&t.slots.some(x=>x.role==='lead'&&x.userId===actorId&&x.status!=='declined'));
  if(!editable(s))fail(403,'Only an administrator or the rostered lead vocalist can choose service songs.');
  if(p.scope==='copy'||p.scope==='link'){
   const source=next.services.find(t=>t.id===p.sourceId);
   if(!source||source===s||(!hasAdminAccess(actor)&&!source.published)||!source.setlist?.length)fail(400,'Choose another available service with songs.');
   if(p.scope==='link'){
    if(!editable(source))fail(403,'You need permission to edit both services to link them.');
    source.songGroup??=crypto.randomUUID();
    s.songGroup=source.songGroup;
   }else delete s.songGroup;
   s.setlist=structuredClone(source.setlist);
   break;
  }
  const peers=s.songGroup?next.services.filter(t=>t!==s&&t.songGroup===s.songGroup):[];
  if(p.scope==='all'){
   if(!peers.every(editable))fail(403,'You need permission to edit every linked service.');
  }else{
   if(peers.length&&p.scope!=='detach')fail(400,'Choose whether to update linked services or unlink this one.');
   delete s.songGroup;
  }
  if(p.songKeys&&Object.keys(p.songKeys).some(id=>!p.songIds.includes(id)))fail(400,'Choose keys only for songs in this service.');
  s.setlist=p.songIds.map(songId=>{const song=(next.songs||[]).find(x=>x.id===songId)||(s.setlist||[]).find(x=>x.id===songId);if(!song)fail(404,'A selected song no longer exists.');const previous=(s.setlist||[]).find(x=>x.id===songId);return {...structuredClone(song),...(p.songKeys?.[songId]!==undefined?{serviceKey:p.songKeys[songId]}:previous?.serviceKey!==undefined?{serviceKey:previous.serviceKey}:{})};});
  if(p.scope==='all')for(const peer of peers)peer.setlist=structuredClone(s.setlist);
  break;
 }
 case 'replacement':{
  const s=getService(),slot=slotFor(s);if(actor.membership!=='approved'||!s.published||slot.userId!==actorId||slot.status!=='declined')fail(403,'You can arrange a replacement for your own declined published assignment.');
  const candidate=next.users.find(u=>u.id===p.candidateId);if(!candidate||candidate.id===actorId||!eligible(next,s,slot.role,candidate)||s.slots.some(x=>x.userId===candidate.id))fail(400,'Choose an approved, available teammate with this role who is not already rostered.');
  slot.replacement={candidateId:p.candidateId,note:p.note,agreed:true,requestedAt:now.toISOString()};break;
 }
 case 'applyReplacement':{
  const s=getService(),slot=slotFor(s);if(!s.published||slot.status!=='declined'||!slot.replacement)fail(409,'There is no replacement to apply to this published assignment.');
  const candidate=next.users.find(u=>u.id===slot.replacement.candidateId);if(!candidate||!eligible(next,s,slot.role,candidate)||s.slots.some(x=>x.id!==slot.id&&x.userId===candidate.id))fail(409,'This replacement is no longer eligible. Ask the member to arrange another teammate.');
  Object.assign(slot,{userId:candidate.id,status:'pending',locked:true});delete slot.replacement;s.lastPublishedRoster=rosterSnapshot(s);break;
 }
 case 'respond':{if(actor.membership!=='approved')fail(403,'Church membership approval is required.');const s=getService(),slot=slotFor(s);if(!s.published||slot.userId!==actorId)fail(403,'You can only respond to your own published assignments.');if(p.response==='confirmed'&&!eligible(next,s,slot.role,actor))fail(400,'Mark yourself available before accepting this role.');slot.status=p.response;if(p.response==='confirmed')delete slot.replacement;if(p.response==='declined'){next=setAvailability(next,actorId,s.date,'unavailable');}break;}
 }
 delete next.userId;
 if(['service','publish','reopen','assign','respond','applyReplacement','attendance'].includes(type)){const changed=next.services.find(s=>s.id===(p.serviceId||p.id));if(changed)changed.calendarUpdatedAt=now.toISOString();}
 if(type==="setlist"||type==="deleteService"){
  const groups=new Map();
  for(const s of next.services)if(s.songGroup)groups.set(s.songGroup,(groups.get(s.songGroup)||0)+1);
  for(const s of next.services)if(groups.get(s.songGroup)===1)delete s.songGroup;
 }
 next.activity.unshift({text:type==='permission'?`${actor.name} ${p.permission==='admin'?'granted administrator access to':'removed administrator access from'} ${next.users.find(u=>u.id===p.userId).name}.`:`${actor.name}: ${type==='autoplan'?'generated a service roster':type==='join'?'requested to join Acity':type==='publish'?'published a roster':type==='approve'?'approved a membership':type==='reject'?'declined a membership request':type==='profile'?'updated their profile':type==='availability'?'updated availability':type==='replacement'?'submitted an agreed replacement':type==='applyReplacement'?'updated a roster with an agreed replacement':type==='setlist'?'updated service songs':type==='song'||type==='deleteSong'||type==='bulkSongs'?'updated the song library':type==='deleteService'?'deleted a service':type==='respond'?'responded to an assignment':type==='service'?'updated a service':'updated a roster'}.`,at:new Date().toISOString()});next.activity=next.activity.slice(0,100);
 return next;
}
