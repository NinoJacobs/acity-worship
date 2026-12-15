// Idempotent inbox entries for existing pending memberships/upcoming published rosters.
import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {hasAdminAccess,roleName} from '../dist/model.js';
import {rosterSnapshot} from '../server/notification-events.js';
import {createNotifications} from '../server/notifications.js';
const context=JSON.parse(await readFile(new URL('../.neon',import.meta.url),'utf8'));
if(context.branch!==process.env.NEON_BRANCH)throw Error('Run neon env pull for the current branch first.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL_UNPOOLED,max:1});
const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Africa/Johannesburg',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const today=`${parts.year}-${parts.month}-${parts.day}`;
const client=await pool.connect();
try{
 await client.query('BEGIN');const {rows}=await client.query("SELECT data FROM public.acity_workspace WHERE id='acity' FOR UPDATE");const data=rows[0].data,events=[];let changed=false;
 for(const applicant of data.users.filter(u=>u.membership==='pending'))for(const admin of data.users.filter(hasAdminAccess))events.push({recipientId:admin.id,kind:'membership_request',title:'Membership approval needed',body:`${applicant.name} has requested to join Acity.`,view:'team',serviceId:null,adminOnly:true,dedupeKey:`initial:membership:${applicant.id}`});
 for(const service of data.services.filter(s=>s.published&&s.date>=today)){
  if(!service.lastPublishedRoster){service.lastPublishedRoster=rosterSnapshot(service);changed=true;}
  for(const slot of service.slots.filter(s=>s.userId&&s.status!=='declined'))events.push({recipientId:slot.userId,kind:'roster_assigned',title:'You’re on an upcoming roster',body:`${roleName(slot.role)} · ${service.title} · ${service.date} at ${service.time}.`,view:'services',serviceId:service.id,adminOnly:false,dedupeKey:`initial:roster:${service.id}:${slot.role}`});
 }
 const store=createNotifications(pool);await store.insert(client,events);if(changed)await client.query("UPDATE public.acity_workspace SET data=$1,revision=revision+1,updated_at=now() WHERE id='acity'",[JSON.stringify(data)]);await client.query('COMMIT');console.log('Existing upcoming rosters and pending memberships now have idempotent inbox entries.');
}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();await pool.end();}
