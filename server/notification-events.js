import {hasAdminAccess,roleName} from '../dist/model.js';
export const rosterSnapshot=s=>({title:s.title,date:s.date,time:s.time,location:s.location,slots:s.slots.filter(x=>x.userId).map(x=>({userId:x.userId,role:x.role}))});
export function notificationEvents(before,after,actorId,command,revision){
 const actor=after.users.find(u=>u.id===actorId),events=[];
 const add=(userId,kind,title,body,{serviceId=null,view='overview',adminOnly=false}={})=>events.push({recipientId:userId,kind,title,body,view,serviceId,adminOnly,dedupeKey:`${revision}:${kind}:${serviceId||''}`});
 const admins=(kind,title,body,options={},includeActor=false)=>after.users.filter(u=>hasAdminAccess(u)&&(includeActor||u.id!==actorId)).forEach(u=>add(u.id,kind,title,body,{...options,adminOnly:true}));
 const {type,payload:p}=command;
 if(type==='join')admins('membership_request','Membership approval needed',`${actor.name} has requested to join Acity.`,{view:'team'});
 if(type==='approve'||type==='reject'){const target=after.users.find(u=>u.id===p.userId);add(target.id,type==='approve'?'membership_approved':'membership_declined',type==='approve'?'Welcome to the Acity team':'Your membership request was reviewed',type==='approve'?'Your membership was approved. Choose your roles and availability to get ready to serve.':'Your membership request was not approved. Please speak to a church administrator.');}
 if(type==='permission'){
  const target=after.users.find(u=>u.id===p.userId),granted=p.permission==='admin';
  add(target.id,'access_changed',granted?'You now have administrator access':'Your administrator access was removed',granted?'You can create services, plan rosters and review membership requests.':'You can still view the church team and published rosters, and manage your own profile and availability.');
  const pending=after.users.filter(u=>u.membership==='pending').length;if(granted&&pending)add(target.id,'pending_approvals','Membership requests need review',`${pending} membership request${pending===1?' is':'s are'} waiting for approval.`,{view:'team',adminOnly:true});
 }
 if(type==='publish'){
  const service=after.services.find(s=>s.id===p.serviceId),old=before.services.find(s=>s.id===p.serviceId);
  const previous=old.lastPublishedRoster||(old.published?rosterSnapshot(old):null),current=rosterSnapshot(service);
  if(!old.published||JSON.stringify(previous)!==JSON.stringify(current)){
   for(const slot of current.slots){const was=previous?.slots.find(x=>x.userId===slot.userId),changed=was&&(was.role!==slot.role||previous.date!==current.date||previous.time!==current.time||previous.title!==current.title||previous.location!==current.location);
    if(!was||changed||!old.published)add(slot.userId,was?'roster_changed':'roster_assigned',was?'Your Acity assignment was updated':'You’ve been rostered',`${roleName(slot.role)} · ${current.title} · ${current.date} at ${current.time}. Open the service to review and respond.`,{serviceId:service.id,view:'services'});
   }
   for(const slot of previous?.slots||[])if(!current.slots.some(x=>x.userId===slot.userId))add(slot.userId,'roster_removed','Your roster assignment was removed',`You are no longer assigned to ${previous.title} on ${previous.date}.`,{serviceId:service.id,view:'services'});
   admins('roster_published','A service roster was published',`${actor.name} published ${current.title} for ${current.date}.`,{serviceId:service.id,view:'services'});
  }
 }
 if(type==='respond'&&p.response==='confirmed'){const s=after.services.find(s=>s.id===p.serviceId),old=before.services.find(s=>s.id===p.serviceId).slots.find(x=>x.id===p.slotId);if(old.status!=='confirmed')admins('assignment_confirmed','An assignment was confirmed',`${actor.name} confirmed their assignment for ${s.title} on ${s.date}.`,{serviceId:s.id,view:'services'});}
 if(type==='respond'&&p.response==='declined'||type==='availability'&&p.value!=='available'){
  for(const s of after.services.filter(s=>s.published)){const old=before.services.find(x=>x.id===s.id);if(s.slots.some(x=>x.userId===actorId&&x.status==='declined'&&old?.slots.some(y=>y.id===x.id&&y.status!=='declined'))){admins('assignment_declined','A team member is arranging a replacement',`${actor.name} is no longer available for ${s.title} on ${s.date}. They are responsible for arranging an agreed replacement and submitting it so an admin can update the roster.`,{serviceId:s.id,view:'services'},true);add(actorId,'replacement_needed','Please arrange your replacement',`You can no longer serve at ${s.title} on ${s.date}. Contact an available teammate with your role, agree the change, then submit their name from the service. An admin will update the roster.`,{serviceId:s.id,view:'services'});}}
 }
 if(type==='replacement'){const s=after.services.find(s=>s.id===p.serviceId),candidate=after.users.find(u=>u.id===p.candidateId);admins('replacement_proposed','An agreed replacement is ready',`${actor.name} arranged ${candidate.name} for ${s.title} on ${s.date}. Review the request and update the roster.`,{serviceId:s.id,view:'services'},true);}
 if(type==='applyReplacement'){
  const s=after.services.find(s=>s.id===p.serviceId),slot=s.slots.find(x=>x.id===p.slotId),old=before.services.find(s=>s.id===p.serviceId).slots.find(x=>x.id===p.slotId);
  add(slot.userId,'roster_assigned','You’ve been rostered',`${roleName(slot.role)} · ${s.title} · ${s.date} at ${s.time}. Your agreed replacement has been added. Open the service to confirm.`,{serviceId:s.id,view:'services'});
  add(old.userId,'replacement_applied','Your replacement is on the roster',`The roster for ${s.title} on ${s.date} has been updated. Thank you for arranging your replacement.`,{serviceId:s.id,view:'services'});
 }
 if(type==='deleteService'){const s=before.services.find(s=>s.id===p.serviceId),visible=s.lastPublishedRoster||(s.published?s:null);for(const userId of new Set((visible?.slots||[]).filter(x=>x.userId).map(x=>x.userId)))add(userId,'service_deleted','A service was removed',`${visible.title} on ${visible.date} was removed. You are no longer rostered for this service.`,{view:'services'});}
 if(type==='setlist'){
  const target=after.services.find(s=>s.id===p.serviceId);
  for(const s of after.services){
   if(!s.published||!(s===target||(p.scope==='all'&&target.songGroup&&s.songGroup===target.songGroup)))continue;
   for(const userId of new Set(s.slots.filter(x=>x.userId&&x.userId!==actorId&&x.status!=='declined').map(x=>x.userId)))add(userId,'setlist_changed','Service songs were updated',`The song list and resources for ${s.title} on ${s.date} are ready to review.`,{serviceId:s.id,view:'services'});}}
 if(type==='autoplan'){const s=after.services.find(s=>s.id===p.serviceId),open=s.slots.filter(x=>!x.userId).length;if(open)add(actorId,'open_roles','Your draft still has open roles',`${s.title} on ${s.date} needs ${open} more role${open===1?'':'s'} filled before publishing.`,{serviceId:s.id,view:'services',adminOnly:true});}
 return events;
}
export const pushPreview=notification=>({
 id:notification.id,
 title:notification.kind==='roster_assigned'?'You’ve been rostered':notification.kind==='membership_request'?'Membership approval needed':notification.kind==='assignment_declined'?'A team member is arranging a replacement':'Acity team update',
 body:'Open Acity Worship to review your notification.',
 view:notification.view_name||notification.view,serviceId:notification.service_id||notification.serviceId||null,
});
