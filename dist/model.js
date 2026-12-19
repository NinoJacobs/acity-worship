export const ROLES = [
 {id:'lead',name:'Lead vocals',group:'Vocals',icon:'mic'},
 {id:'harmony',name:'Backing vocals',group:'Vocals',icon:'mic'},
 {id:'acoustic',name:'Acoustic guitar',group:'Instruments',icon:'guitar'},
 {id:'electric',name:'Electric guitar',group:'Instruments',icon:'guitar'},
 {id:'bass',name:'Bass guitar',group:'Instruments',icon:'guitar'},
 {id:'keys',name:'Keys',group:'Instruments',icon:'keys'},
 {id:'drums',name:'Drums',group:'Instruments',icon:'drums'},
 {id:'sound',name:'Sound',group:'Production',icon:'sliders'},
 {id:'slides',name:'Slides & media',group:'Production',icon:'monitor'}
];
export const roleName=id=>ROLES.find(r=>r.id===id)?.name||id;
export function dateKey(date){const d=new Date(date);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
export const parseDate=key=>new Date(`${key}T12:00:00`);
export function seed(today=new Date()){
 const next=new Date(today);next.setHours(12,0,0,0);next.setDate(next.getDate()+((7-next.getDay())%7||7));
 const dates=Array.from({length:4},(_,i)=>{const d=new Date(next);d.setDate(d.getDate()+i*7);return dateKey(d);});
 const specs=[
 ['maya','Maya Jacobs','MJ',['lead','harmony'],'admin','approved','peach'],
 ['daniel','Daniel Adams','DA',['acoustic','electric'],'member','approved','blue'],
 ['sarah','Sarah Williams','SW',['lead','harmony'],'member','approved','purple'],
 ['luke','Luke Daniels','LD',['drums'],'member','approved','yellow'],
 ['thabo','Thabo Mokoena','TM',['bass','acoustic'],'member','approved','green'],
 ['leah','Leah Petersen','LP',['keys','harmony'],'member','approved','pink'],
 ['josh','Joshua Smith','JS',['electric','acoustic'],'member','approved','blue'],
 ['amy','Amy Brown','AB',['harmony','lead'],'member','approved','peach'],
 ['caleb','Caleb Naidoo','CN',['sound','slides'],'member','approved','purple'],
 ['grace','Grace Botha','GB',['slides','sound'],'member','approved','green'],
 ['ethan','Ethan Jacobs','EJ',['drums','bass'],'member','approved','yellow'],
 ['zoe','Zoë September','ZS',['keys','harmony'],'member','approved','pink'],
 ['nathan','Nathan Dube','ND',['electric','bass'],'member','pending','blue'],
 ['jordan','Jordan Taylor','JT',[],'member','none','purple']
 ];
 const users=specs.map(([id,name,initials,roles,permission,membership,color],index)=>({id,name,initials,roles,primary:roles[0]||'',permission,membership,color,email:`${id}@example.com`,bio:'',availability:Object.fromEntries(dates.map((date,i)=>[date,(index+i)%7===6?'unavailable':(index+i)%11===10?'unknown':'available']))}));
 users.find(u=>u.id==='ethan').availability[dates[0]]='available';
 const slots=()=>ROLES.map((role,i)=>({id:`slot-${i}`,role:role.id,userId:null,status:'draft',locked:false}));
 const services=dates.slice(0,3).map((date,i)=>({id:`service-${i+1}`,title:i===1?'Sunday gathering':'Sunday gathering',date,time:'09:00',rehearsal:'07:30',location:'Acity Church',notes:i===0?'Let’s make room for people to encounter Jesus. Please arrive ready for soundcheck.':'',published:i===1,slots:slots()}));
 const ids=['maya','amy','daniel','josh','thabo','leah','luke','caleb','grace'];
 services[1].slots.forEach((s,i)=>{s.userId=ids[i];s.status=i<6?'confirmed':'pending';users.find(u=>u.id===ids[i]).availability[dates[1]]='available';});
 services[0].slots[0]={...services[0].slots[0],userId:'maya',locked:true};
 return {version:1,userId:'maya',users,services,activity:[],createdAt:new Date().toISOString()};
}
export function hasAdminAccess(user){return user?.membership==='approved'&&['admin','superadmin'].includes(user.permission);}
export function isAdmin(state){return hasAdminAccess(state.users.find(u=>u.id===state.userId));}
export function isSuperAdmin(state){const user=state.users.find(u=>u.id===state.userId);return user?.membership==='approved'&&user.permission==='superadmin';}
export const approved=u=>u.membership==='approved';
export function bookedElsewhere(state,service,userId){return state.services.some(s=>s.id!==service.id&&s.date===service.date&&s.slots.some(slot=>slot.userId===userId&&slot.status!=='declined'));}
// A stored "unknown" is a deliberate Not sure choice. Only unanswered dates default.
export function availabilityOn(user,date){
 return user.availability?.[date]??(approved(user)?'available':'unknown');
}
export function eligible(state,service,role,user){return approved(user)&&user.roles.includes(role)&&availabilityOn(user,service.date)==='available'&&!bookedElsewhere(state,service,user.id);}
export function conflicts(state,service){
 const seen=new Set();return service.slots.flatMap(slot=>{
  if(!slot.userId)return [];
  const user=state.users.find(u=>u.id===slot.userId),issues=[];
  if(!user||!eligible(state,service,slot.role,user))issues.push(`${user?.name||'This member'} is no longer eligible for ${roleName(slot.role)}.`);
  if(seen.has(slot.userId))issues.push(`${user?.name||'This member'} is assigned more than once.`);
  if(slot.status==='declined')issues.push(`${user?.name||'This member'} declined this assignment.`);
  seen.add(slot.userId);return issues;
 });
}
// Minimum-cost maximum matching fills as many roles as possible first, then
// favours lighter workloads and primary skills. Each person has capacity one.
export function autoPlan(state,serviceId){
 if(!isAdmin(state))throw Error('Only administrators can plan a service.');
 const result=structuredClone(state),service=result.services.find(s=>s.id===serviceId);
 if(!service)throw Error('Service not found.');
 if(service.published)throw Error('Reopen this roster before generating a new draft.');
 const used=new Set();
 for(const slot of service.slots.filter(s=>s.locked&&s.userId)){
  const user=result.users.find(u=>u.id===slot.userId);
  if(!user||!eligible(result,service,slot.role,user)||used.has(user.id))throw Error('A kept assignment has a conflict. Clear or change it before auto-planning.');
  used.add(user.id);
 }
 const open=service.slots.filter(s=>!s.locked||!s.userId),users=result.users.filter(u=>!used.has(u.id));
 open.forEach(s=>{s.userId=null;s.status='draft';s.locked=false;delete s.replacement;});
 const source=0,roleOffset=1,userOffset=1+open.length,sink=userOffset+users.length,graph=Array.from({length:sink+1},()=>[]);
 const edge=(a,b,cost)=>{const e={to:b,cap:1,cost,reverse:graph[b].length};graph[a].push(e);graph[b].push({to:a,cap:0,cost:-cost,reverse:graph[a].length-1});return e;};
 const matches=[];
 open.forEach((slot,i)=>{edge(source,roleOffset+i,0);users.forEach((user,j)=>{
  if(!eligible(result,service,slot.role,user))return;
  const workload=result.services.filter(s=>s.id!==service.id).reduce((n,s)=>n+s.slots.filter(x=>x.userId===user.id&&x.status!=='declined').length,0);
  matches.push({slot,user,edge:edge(roleOffset+i,userOffset+j,workload*100+(user.primary===slot.role?0:20)+j)});
 });});
 users.forEach((_,j)=>edge(userOffset+j,sink,0));
 while(true){
  const dist=graph.map(()=>Infinity),prev=graph.map(()=>null);dist[source]=0;
  for(let k=0;k<graph.length-1;k++){let changed=false;graph.forEach((edges,v)=>{if(!Number.isFinite(dist[v]))return;edges.forEach((e,i)=>{if(e.cap&&dist[e.to]>dist[v]+e.cost){dist[e.to]=dist[v]+e.cost;prev[e.to]=[v,i];changed=true;}});});if(!changed)break;}
  if(!prev[sink])break;
  for(let v=sink;v!==source;){const [u,i]=prev[v],e=graph[u][i];e.cap--;graph[v][e.reverse].cap++;v=u;}
 }
 for(const m of matches)if(m.edge.cap===0)m.slot.userId=m.user.id;
 return result;
}
export function publish(state,id){
 if(!isAdmin(state))throw Error('Only administrators can publish a roster.');
 const result=structuredClone(state),service=result.services.find(s=>s.id===id);
 if(!service)throw Error('Service not found.');
 if(service.slots.some(s=>!s.userId))throw Error('Fill every role before publishing the roster.');
 const issues=conflicts(result,service);if(issues.length)throw Error(issues[0]);
 service.published=true;service.slots.forEach(s=>{if(s.status!=='confirmed')s.status='pending';});return result;
}
export function setAvailability(state,userId,date,value){
 if(userId!==state.userId)throw Error('You can only change your own availability.');
 if(!['available','unavailable','unknown'].includes(value))throw Error('Choose a valid availability.');
 const next=structuredClone(state),user=next.users.find(u=>u.id===userId);if(!user)throw Error('Member not found.');
 (user.availability??={})[date]=value;
 if(value!=='available')next.services.filter(s=>s.date===date&&s.published).forEach(s=>s.slots.filter(slot=>slot.userId===userId).forEach(slot=>slot.status='declined'));
 return next;
}
