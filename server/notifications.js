import {z} from 'zod';
import {ApiError} from './domain.js';
import {pushPreview} from './notification-events.js';
import * as webpush from 'web-push';
export function isBrowserPushEndpoint(value){
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)return false;return ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(u.hostname)||u.hostname.endsWith('.notify.windows.com');}catch{return false;}
}
const endpoint=z.string().max(4096).refine(isBrowserPushEndpoint,'Choose a supported browser push service.');
const key=(length)=>z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).refine(x=>Buffer.from(x,'base64url').length===length,'Invalid browser encryption key.');
export const subscriptionSchema=z.object({endpoint,expirationTime:z.number().nullable().optional(),keys:z.object({p256dh:key(65),auth:key(16)}).strict()}).strict();
export const endpointSchema=z.object({endpoint}).strict();
export const readSchema=z.object({all:z.literal(true).optional(),ids:z.array(z.string().uuid()).min(1).max(100).optional()}).strict().refine(x=>Boolean(x.all)!==Boolean(x.ids),'Choose all notifications or a list of IDs.');
// Materialised recipients plus a live role check prevent revoked admins from
// reading or receiving admin-only alerts, even with an older login token.
const adminCheck=`EXISTS (SELECT 1 FROM public.acity_workspace w, jsonb_array_elements(w.data->'users') u WHERE w.id='acity' AND u->>'id'=$1::text AND u->>'membership'='approved' AND u->>'permission' IN ('admin','superadmin'))`;
const visible=`n.recipient_id=$1 AND n.created_at>now()-interval '90 days' AND (NOT n.admin_only OR ${adminCheck})`;
export function createNotifications(pool,{publicKey,privateKey,subject,send=webpush.sendNotification.bind(webpush)}={}){
 if(publicKey&&privateKey)webpush.setVapidDetails(subject,publicKey,privateKey);
 const store={
  enabled:Boolean(publicKey&&privateKey),publicKey:publicKey||null,
  async inbox(userId,client=pool){const {rows}=await client.query(`SELECT n.id,n.kind,n.title,n.body,n.view_name AS view,n.service_id AS "serviceId",n.read_at AS "readAt",n.created_at AS "createdAt" FROM public.acity_notifications n WHERE ${visible} ORDER BY n.created_at DESC,n.id DESC LIMIT 50`,[userId]);const count=await client.query(`SELECT count(*) AS count FROM public.acity_notifications n WHERE ${visible} AND n.read_at IS NULL`,[userId]);return {items:rows,unreadCount:Number(count.rows[0].count)};},
  async insert(client,events){for(const e of events)await client.query(`INSERT INTO public.acity_notifications(recipient_id,kind,title,body,view_name,service_id,admin_only,dedupe_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(recipient_id,dedupe_key) DO NOTHING`,[e.recipientId,e.kind,e.title,e.body,e.view,e.serviceId,e.adminOnly,e.dedupeKey]);if(events.length)await client.query("DELETE FROM public.acity_notifications WHERE created_at<now()-interval '90 days'");},
  async read(userId,raw){const parsed=readSchema.safeParse(raw);if(!parsed.success)throw new ApiError(400,'Choose your notifications to mark as read.');const {all,ids}=parsed.data;await pool.query(`UPDATE public.acity_notifications n SET read_at=coalesce(read_at,now()) WHERE ${visible}${all?'':' AND n.id=ANY($2::uuid[])'}`,all?[userId]:[userId,ids]);return store.inbox(userId);},
  async subscribe(userId,raw){if(!store.enabled)throw new ApiError(503,'Browser alerts are not configured.');const parsed=subscriptionSchema.safeParse(raw);if(!parsed.success)throw new ApiError(400,'This browser subscription is invalid or unsupported.');const sub=parsed.data;
   const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[userId]);const existing=await client.query('SELECT user_id FROM public.acity_push_subscriptions WHERE endpoint=$1 FOR UPDATE',[sub.endpoint]);if(existing.rows[0]&&existing.rows[0].user_id!==userId)throw new ApiError(409,'This browser is subscribed to a different account. Disable its existing browser alerts first.');const count=await client.query('SELECT count(*) FROM public.acity_push_subscriptions WHERE user_id=$1',[userId]);if(!existing.rows.length&&Number(count.rows[0].count)>=8)throw new ApiError(409,'You have reached eight subscribed browsers. Disable an old browser first.');const saved=await client.query('INSERT INTO public.acity_push_subscriptions(endpoint,user_id,subscription) VALUES($1,$2,$3) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription,updated_at=now() WHERE acity_push_subscriptions.user_id=excluded.user_id RETURNING user_id',[sub.endpoint,userId,JSON.stringify(sub)]);if(!saved.rows.length)throw new ApiError(409,'This browser is subscribed to a different account. Disable its existing browser alerts first.');await client.query('COMMIT');return {subscribed:true};}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  },
  async status(userId,raw){const parsed=endpointSchema.safeParse(raw);if(!parsed.success)throw new ApiError(400,'Choose a valid browser subscription.');const r=await pool.query('SELECT 1 FROM public.acity_push_subscriptions WHERE user_id=$1 AND endpoint=$2',[userId,parsed.data.endpoint]);return {subscribed:r.rows.length>0};},
  async unsubscribe(userId,raw){const parsed=endpointSchema.safeParse(raw);if(!parsed.success)throw new ApiError(400,'Choose a valid browser subscription.');await pool.query('DELETE FROM public.acity_push_subscriptions WHERE user_id=$1 AND endpoint=$2',[userId,parsed.data.endpoint]);return {subscribed:false};},
  async flush(){if(!store.enabled)return;const client=await pool.connect();let pending;
   try{await client.query('BEGIN');const r=await client.query("SELECT * FROM public.acity_notifications WHERE pushed_at IS NULL AND push_attempts<3 AND next_attempt_at<=now() AND created_at>now()-interval '24 hours' ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED");pending=r.rows;
    if(pending.length)await client.query("UPDATE public.acity_notifications SET push_attempts=push_attempts+1,next_attempt_at=now()+interval '5 minutes' WHERE id=ANY($1::uuid[])",[pending.map(x=>x.id)]);await client.query('COMMIT');
   }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
   for(const n of pending){const inbox=await pool.query(`SELECT 1 FROM public.acity_notifications n JOIN neon_auth."user" a ON a.id=n.recipient_id WHERE ${visible} AND n.id=$2 AND a."emailVerified" AND NOT coalesce(a.banned,false)`,[n.recipient_id,n.id]);
    if(!inbox.rows.length){await pool.query('UPDATE public.acity_notifications SET pushed_at=now() WHERE id=$1',[n.id]);continue;}
    const subs=await pool.query('SELECT endpoint,subscription FROM public.acity_push_subscriptions WHERE user_id=$1',[n.recipient_id]);let retry=false;
    for(const row of subs.rows){try{await send(row.subscription,JSON.stringify(pushPreview(n)),{TTL:3600,urgency:'normal',timeout:5000});}catch(e){if([404,410].includes(e.statusCode))await pool.query('DELETE FROM public.acity_push_subscriptions WHERE endpoint=$1',[row.endpoint]);else retry=true;}}
    if(!retry)await pool.query('UPDATE public.acity_notifications SET pushed_at=now() WHERE id=$1',[n.id]);
   }
  },
 };
 return store;
}
