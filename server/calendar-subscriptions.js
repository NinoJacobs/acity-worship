import {createHash,randomBytes} from 'node:crypto';
import {ApiError} from './domain.js';
import {roleName} from '../dist/model.js';
export const digest=value=>createHash('sha256').update(value).digest('hex');
export function personalEvents(data,userId){
 if(!data.users.some(u=>u.id===userId&&u.membership==='approved'))return [];
 const entries=[];
 for(const s of data.services){
  const slots=s.slots.filter(x=>x.userId===userId&&x.status!=='declined');
  if(!s.published||(!slots.length&&!(s.attendeeIds||[]).includes(userId)))continue;
  const start=new Date(`${s.date}T${s.time}:00+02:00`),end=new Date(+start+(s.duration||120)*60000);
  const detail=slots.length?'Your roles: '+slots.map(x=>roleName(x.role)+(x.status==='pending'?' (please confirm in Acity)':'')).join(', '):'You are attending this event.';
  const base={serviceId:s.id,title:s.title,location:s.location,description:detail+'\nTimes are South Africa Standard Time. Open Acity to view the latest plan.',updated:s.calendarUpdatedAt||s.date+'T00:00:00Z',start:start.toISOString(),end:end.toISOString()};
  entries.push({...base,id:digest(s.id+'-service')});
  if(s.rehearsal&&s.rehearsal<s.time){const rehearsal=new Date(`${s.date}T${s.rehearsal}:00+02:00`);entries.push({...base,id:digest(s.id+'-rehearsal'),title:'Rehearsal · '+s.title,start:rehearsal.toISOString(),end:start.toISOString()});}
 }
 return entries.sort((a,b)=>a.start.localeCompare(b.start));
}
const icalEscape=s=>String(s||'').replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/[\x00-\x08\x0b-\x1f\x7f]/g,'');
const stamp=s=>new Date(s).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
function fold(line){let result='',size=0;for(const c of line){const bytes=Buffer.byteLength(c);if(size+bytes>75){result+='\r\n ';size=1;}result+=c;size+=bytes;}return result;}
export function calendarFile(events,frontendUrl){
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Acity//Personal calendar//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Acity · My services & events','X-WR-TIMEZONE:Africa/Johannesburg','REFRESH-INTERVAL;VALUE=DURATION:PT1H','X-PUBLISHED-TTL:PT1H'];
 for(const e of events)lines.push('BEGIN:VEVENT','UID:'+e.id+'@acity-worship','DTSTAMP:'+stamp(e.updated),'LAST-MODIFIED:'+stamp(e.updated),'DTSTART:'+stamp(e.start),'DTEND:'+stamp(e.end),'SUMMARY:'+icalEscape(e.title),'LOCATION:'+icalEscape(e.location),'DESCRIPTION:'+icalEscape(e.description),'URL:'+frontendUrl+'?service='+encodeURIComponent(e.serviceId),'STATUS:CONFIRMED','BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Acity event in two days','TRIGGER:-P2D','END:VALARM','END:VEVENT');
 lines.push('END:VCALENDAR');return lines.map(fold).join('\r\n')+'\r\n';
}
export function createCalendarSubscriptions(pool,{apiUrl,frontendUrl}){
 const member=async(userId,client=pool)=>{const {rows}=await client.query("SELECT data FROM public.acity_workspace WHERE id='acity'");const data=rows[0]?.data;if(!data?.users.some(u=>u.id===userId&&u.membership==='approved'))throw new ApiError(403,'Church membership approval is required for calendar subscriptions.');return data;};
 return {
  async status(userId){await member(userId);const {rows}=await pool.query('SELECT created_at FROM public.acity_calendar_subscriptions WHERE user_id=$1',[userId]);return {enabled:Boolean(rows.length)};},
  async enable(userId,body){if(body?.consent!==true)throw new ApiError(400,'Allow calendar sharing before creating a subscription.');await member(userId);const token=randomBytes(32).toString('base64url');await pool.query('INSERT INTO public.acity_calendar_subscriptions(user_id,token_hash) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET token_hash=$2,created_at=now()',[userId,digest(token)]);return {url:apiUrl+'/calendar/feed/'+token+'.ics'};},
  async disable(userId){await pool.query('DELETE FROM public.acity_calendar_subscriptions WHERE user_id=$1',[userId]);return {enabled:false};},
  async feed(token){
   if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new ApiError(404,'Calendar subscription not found.');
   const {rows}=await pool.query(`SELECT s.user_id,w.data FROM public.acity_calendar_subscriptions s CROSS JOIN public.acity_workspace w JOIN neon_auth."user" u ON u.id=s.user_id WHERE s.token_hash=$1 AND w.id='acity' AND u."emailVerified"=true AND coalesce(u.banned,false)=false`,[digest(token)]);
   const row=rows[0];if(!row||!row.data.users.some(u=>u.id===row.user_id&&u.membership==='approved'))throw new ApiError(404,'Calendar subscription not found.');
   return calendarFile(personalEvents(row.data,row.user_id),frontendUrl);
  },
 };
}
