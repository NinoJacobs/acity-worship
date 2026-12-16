import {audit} from './privacy.js';
import {ensureCalendar} from './calendar.js';
import {ApiError,ensureUser,applyCommand,project} from './domain.js';
import {notificationEvents} from './notification-events.js';
export function createRepository(pool,adminEmail,notifications){
 return {
  async admit(userId){const r=await pool.query(`INSERT INTO public.acity_request_limits (user_id) VALUES ($1)
   ON CONFLICT(user_id) DO UPDATE SET requests=CASE WHEN acity_request_limits.window_start < now()-interval '1 minute' THEN 1 ELSE acity_request_limits.requests+1 END,
   window_start=CASE WHEN acity_request_limits.window_start < now()-interval '1 minute' THEN now() ELSE acity_request_limits.window_start END RETURNING requests`,[userId]);return r.rows[0].requests<=120;},
  async execute(identity,command){const client=await pool.connect();try{
   await client.query('BEGIN');await client.query("SET LOCAL statement_timeout='10s'");
   const {rows}=await client.query("SELECT revision,data FROM public.acity_workspace WHERE id='acity' FOR UPDATE");
   const row=rows[0];if(!row)throw new ApiError(503,'The church workspace is being prepared. Please try again.');
   const current=Number(row.revision);let data=row.data;const {changed}=ensureUser(data,identity,adminEmail);
   if(command&&command.revision!==current)throw new ApiError(409,'Someone else updated the workspace. Refresh and review the latest changes before trying again.');
   const calendarChanged=ensureCalendar(data);
   const before=command?structuredClone(data):null;
   if(command)data=applyCommand(data,identity.id,command);
   const revision=current+(changed||calendarChanged||command?1:0);
   if(changed||calendarChanged||command)await client.query("UPDATE public.acity_workspace SET revision=$1,data=$2,updated_at=now() WHERE id='acity'",[revision,JSON.stringify(data)]);
   await client.query('INSERT INTO public.acity_privacy_seen(user_id) VALUES($1) ON CONFLICT(user_id) DO UPDATE SET last_seen_at=now()',[identity.id]);
   if(command)await audit(client,identity.id,'workspace_'+command.type,command.payload.serviceId||command.payload.userId||command.payload.songId||command.payload.id||null,{...(command.type==='permission'?{permission:command.payload.permission}:{}),...(command.type==='profile'?{birthdayShared:Boolean(data.users.find(u=>u.id===identity.id)?.shareBirthday)}:{})});
   if(command&&notifications)await notifications.insert(client,notificationEvents(before,data,identity.id,command,revision));
   const result=project(data,identity.id,revision);if(notifications)result.notifications=await notifications.inbox(identity.id,client);
   await client.query('COMMIT');return result;
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}},
 };
}
