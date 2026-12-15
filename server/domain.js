import {z} from 'zod';
import {rosterSnapshot} from './notification-events.js';
import {ROLES,autoPlan,publish,eligible,setAvailability,roleName,hasAdminAccess} from '../dist/model.js';
const roles=ROLES.map(r=>r.id),id=z.string().min(1).max(100),role=z.enum(roles);
export class ApiError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new ApiError(status,message);};
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>!isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x,'Choose a valid calendar date.');
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const schemas={
 profile:z.object({name:z.string().trim().min(1).max(60),bio:z.string().trim().max(300),roles:z.array(role).max(roles.length).refine(xs=>new Set(xs).size===xs.length),primary:z.union([role,z.literal('')])}).strict(),
 join:z.object({}).strict(),
 availability:z.object({date,value:z.enum(['available','unavailable','unknown'])}).strict(),
 approve:z.object({userId:id}).strict(),reject:z.object({userId:id}).strict(),
 permission:z.object({userId:id,permission:z.enum(['admin','member'])}).strict(),
 service:z.object({id:id.optional(),title:z.string().trim().min(1).max(80),date,time,rehearsal:time,location:z.string().trim().min(1).max(100),notes:z.string().trim().max(1000),roles:z.array(role).min(1).max(roles.length).refine(xs=>new Set(xs).size===xs.length)}).strict(),
 assign:z.object({serviceId:id,slotId:id,userId:id.nullable()}).strict(),
 lock:z.object({serviceId:id,slotId:id,locked:z.boolean()}).strict(),
 autoplan:z.object({serviceId:id}).strict(),publish:z.object({serviceId:id}).strict(),reopen:z.object({serviceId:id}).strict(),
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
export function project(data,userId,revision){
 const actor=data.users.find(u=>u.id===userId);if(!actor)fail(401,'Sign in to continue.');
 const admin=hasAdminAccess(actor),member=actor.membership==='approved';
 return {version:2,revision:Number(revision),userId,
  users:data.users.filter(u=>admin||u.id===userId||(member&&u.membership==='approved')).map(u=>{
   if(admin||u.id===userId)return structuredClone(u);
   const {email,availability,bio,...publicProfile}=u;return {...publicProfile,bio:bio||'',availability:{}};
  }),
  services:data.services.map(s=>admin||(member&&s.published)?((({lastPublishedRoster,...visible})=>structuredClone(visible))(s)):{id:s.id,title:s.title,date:s.date,time:s.time,rehearsal:s.rehearsal,location:s.location,notes:'',published:false,slots:[]}),
  activity:admin?structuredClone(data.activity):[],
 };
}
export function applyCommand(data,actorId,raw){
 const parsed=commandSchema.safeParse(raw);if(!parsed.success)fail(400,'Choose a valid command and workspace revision.');
 const input=schemas[raw.type].safeParse(raw.payload);if(!input.success)fail(400,input.error.issues.map(x=>`${x.path.join('.')||'Input'}: ${x.message}`).join(' '));
 const p=input.data,type=raw.type;let next=structuredClone(data);next.userId=actorId;
 const actor=next.users.find(u=>u.id===actorId);if(!actor)fail(401,'Sign in to continue.');
 const admin=['approve','reject','service','assign','lock','autoplan','publish','reopen'];if(admin.includes(type)&&!hasAdminAccess(actor))fail(403,'Only church administrators can do that.');
 if(type==='permission'&&(!hasAdminAccess(actor)||actor.permission!=='superadmin'))fail(403,'Only the super admin can change administrator access.');
 const getService=()=>{const s=next.services.find(x=>x.id===p.serviceId);if(!s)fail(404,'Service not found.');return s;};
 const draft=()=>{const s=getService();if(s.published)fail(409,'Reopen this roster before editing it.');return s;};
 const slotFor=s=>{const slot=s.slots.find(x=>x.id===p.slotId);if(!slot)fail(404,'Assignment not found.');return slot;};
 switch(type){
 case 'profile':if(p.primary&&!p.roles.includes(p.primary))fail(400,'Choose a preferred role from your selected roles.');Object.assign(actor,p,{initials:p.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()});break;
 case 'join':if(actor.membership!=='none')fail(409,'A membership request already exists.');actor.membership='pending';break;
 case 'availability':next=setAvailability(next,actorId,p.date,p.value);break;
 case 'approve':case 'reject':{const u=next.users.find(x=>x.id===p.userId);if(!u)fail(404,'Member not found.');if(u.membership!=='pending')fail(409,'This request has already been reviewed.');u.membership=type==='approve'?'approved':'none';break;}
 case 'permission':{
  const target=next.users.find(u=>u.id===p.userId);if(!target)fail(404,'Member not found.');
  if(target.permission==='superadmin'||target.id===actorId)fail(403,'The protected super-admin account cannot be changed.');
  if(target.membership!=='approved')fail(400,'Approve the church membership before changing administrator access.');
  target.permission=p.permission;break;
 }
 case 'service':{
  if(p.rehearsal>p.time)fail(400,'Rehearsal must be before the service.');
  const existing=p.id?next.services.find(x=>x.id===p.id):null;if(p.id&&!existing)fail(404,'Service not found.');
  if(!existing&&next.services.length>=500)fail(409,'Archive older services before creating more.');
  const {roles:required,id:serviceId,...details}=p;
  const s={...details,...(existing?.lastPublishedRoster?{lastPublishedRoster:existing.lastPublishedRoster}:{}),id:existing?.id||crypto.randomUUID(),published:false,slots:required.map(r=>{const old=existing?.slots.find(x=>x.role===r);return old?{...old,status:'draft'}:{id:crypto.randomUUID(),role:r,userId:null,status:'draft',locked:false};})};
  if(existing)next.services[next.services.findIndex(x=>x.id===s.id)]=s;else next.services.push(s);break;
 }
 case 'assign':{const s=draft(),slot=slotFor(s),u=next.users.find(x=>x.id===p.userId);if(p.userId&&(!u||!eligible(next,s,slot.role,u)||s.slots.some(x=>x.id!==slot.id&&x.userId===p.userId)))fail(400,'This member is not eligible or is already assigned.');Object.assign(slot,{userId:p.userId,status:'draft',locked:Boolean(p.userId)});break;}
 case 'lock':{const slot=slotFor(draft());if(!slot.userId)fail(400,'Choose a member before keeping an assignment.');slot.locked=p.locked;break;}
 case 'autoplan':draft();try{next=autoPlan(next,p.serviceId);}catch(e){fail(400,e.message);}break;
 case 'publish':getService();try{next=publish(next,p.serviceId);const published=next.services.find(s=>s.id===p.serviceId);published.lastPublishedRoster=rosterSnapshot(published);}catch(e){fail(400,e.message);}break;
 case 'reopen':{const s=getService();if(s.published&&!s.lastPublishedRoster)s.lastPublishedRoster=rosterSnapshot(s);s.published=false;break;}
 case 'respond':{if(actor.membership!=='approved')fail(403,'Church membership approval is required.');const s=getService(),slot=slotFor(s);if(!s.published||slot.userId!==actorId)fail(403,'You can only respond to your own published assignments.');if(p.response==='confirmed'&&!eligible(next,s,slot.role,actor))fail(400,'Mark yourself available before accepting this role.');slot.status=p.response;if(p.response==='declined'){next=setAvailability(next,actorId,s.date,'unavailable');}break;}
 }
 delete next.userId;
 next.activity.unshift({text:type==='permission'?`${actor.name} ${p.permission==='admin'?'granted administrator access to':'removed administrator access from'} ${next.users.find(u=>u.id===p.userId).name}.`:`${actor.name}: ${type==='autoplan'?'generated a service roster':type==='join'?'requested to join Acity':type==='publish'?'published a roster':type==='approve'?'approved a membership':type==='reject'?'declined a membership request':type==='profile'?'updated their profile':type==='availability'?'updated availability':type==='respond'?'responded to an assignment':type==='service'?'updated a service':'updated a roster'}.`,at:new Date().toISOString()});next.activity=next.activity.slice(0,100);
 return next;
}
