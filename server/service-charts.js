import {z} from 'zod';
import {ApiError} from './domain.js';
import {hasAdminAccess} from '../dist/model.js';
import {praiseChartsArrangementId} from '../dist/song-resources.js';
const id=z.string().min(1).max(100),reference=z.object({serviceId:id,songId:id}).strict();
const selection=z.object({key:z.string().min(1).max(20),fileId:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
const CACHE_LIMIT=128*1024*1024;
export function serviceChartContext(data,userId,raw){
 const parsed=reference.safeParse(raw);if(!parsed.success)throw new ApiError(400,'Choose a service song.');
 const actor=data.users.find(u=>u.id===userId);if(!actor||actor.membership!=='approved')throw new ApiError(403,'Church membership approval is required.');
 const service=data.services.find(s=>s.id===parsed.data.serviceId);if(!service)throw new ApiError(404,'Service not found.');
 if(!hasAdminAccess(actor)&&!service.published)throw new ApiError(403,'This service is not published.');
 const saved=(service.setlist||[]).find(s=>s.id===parsed.data.songId);if(!saved)throw new ApiError(404,'This song is no longer part of the service.');
 const song=(data.songs||[]).find(s=>s.id===saved.id)||saved,arrangementId=praiseChartsArrangementId(song);if(!arrangementId)throw new ApiError(400,'This service song has no PraiseCharts chart link.');
 return {service,song,arrangementId};
}
export function workspaceChartIds(data){return [...new Set(data.services.flatMap(s=>(s.setlist||[]).map(saved=>praiseChartsArrangementId((data.songs||[]).find(x=>x.id===saved.id)||saved))).filter(Boolean))];}
export function createServiceCharts(pool,praisecharts,adminEmail){
 const context=async(userId,raw)=>{const r=await pool.query("SELECT data FROM public.acity_workspace WHERE id='acity'");if(!r.rows.length)throw new ApiError(503,'Workspace unavailable.');return serviceChartContext(r.rows[0].data,userId,raw);};
 const enqueue=async arrangementId=>{await pool.query("INSERT INTO public.acity_service_chart_imports(arrangement_id) VALUES($1) ON CONFLICT(arrangement_id) DO UPDATE SET status='pending',error=NULL,manifest=NULL,updated_at=now() WHERE acity_service_chart_imports.status='failed' AND acity_service_chart_imports.updated_at<now()-interval '5 minutes'",[arrangementId]);};
 const storeFile=async(arrangementId,key,fileId,result)=>{const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT pg_advisory_xact_lock(hashtext('acity-chart-storage'))");const size=await c.query('SELECT coalesce(sum(octet_length(content)),0) AS size FROM public.acity_service_chart_files');const old=await c.query('SELECT 1 FROM public.acity_service_chart_files WHERE arrangement_id=$1 AND key_name=$2 AND file_id=$3',[arrangementId,key,fileId]);if(!old.rows.length&&Number(size.rows[0].size)+result.bytes.length>CACHE_LIMIT)throw new ApiError(409,'The private chart storage limit has been reached. Ask an administrator to remove unused service resources.');await c.query('INSERT INTO public.acity_service_chart_files(arrangement_id,key_name,file_id,filename,content_type,content) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[arrangementId,key,fileId,result.filename,result.type,result.bytes]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}};
 const api={
  async queue(retryFailed=false){const r=await pool.query("SELECT data FROM public.acity_workspace WHERE id='acity'");if(!r.rows.length)return;const ids=workspaceChartIds(r.rows[0].data);for(const value of ids)await enqueue(value);if(retryFailed)await pool.query("UPDATE public.acity_service_chart_imports SET status='pending',manifest=NULL,error=NULL WHERE status='failed' AND arrangement_id=ANY($1::text[])",[ids]);await pool.query('DELETE FROM public.acity_service_chart_imports WHERE NOT(arrangement_id=ANY($1::text[]))',[ids]);},
  async resources(userId,raw){const {arrangementId}=await context(userId,raw);await enqueue(arrangementId);const r=await pool.query('SELECT status,error FROM public.acity_service_chart_imports WHERE arrangement_id=$1',[arrangementId]);const files=await pool.query('SELECT key_name,file_id,name,filename,content_type FROM public.acity_service_chart_files WHERE arrangement_id=$1 ORDER BY key_name,name',[arrangementId]);const keys=[];for(const f of files.rows){let group=keys.find(x=>x.key===f.key_name);if(!group){group={key:f.key_name,files:[]};keys.push(group);}group.files.push({id:f.file_id,name:f.name||'Chart',fileType:f.content_type==='application/zip'?'zip':'pdf'});}return {arrangementId,keys,preparing:['pending','working'].includes(r.rows[0]?.status),error:r.rows[0]?.error||null};},
  async download(userId,raw,body){const p=selection.safeParse(body);if(!p.success)throw new ApiError(400,'Choose a chart and key.');const {arrangementId}=await context(userId,raw);const r=await pool.query('SELECT filename,content_type,content FROM public.acity_service_chart_files WHERE arrangement_id=$1 AND key_name=$2 AND file_id=$3',[arrangementId,p.data.key,p.data.fileId]);if(!r.rows.length)throw new ApiError(409,'This chart is not ready in that key yet. Refresh the service chart list.');await context(userId,raw);return {filename:r.rows[0].filename,type:r.rows[0].content_type,bytes:r.rows[0].content};},
  async flush(){
   // Only the church owner's grant imports files. Viewer requests read private
   // Acity copies and never make provider calls using another person's token.
   const owner=await pool.query(`SELECT c.user_id FROM public.acity_praisecharts_connections c JOIN neon_auth."user" a ON a.id=c.user_id JOIN public.acity_workspace w ON w.id='acity' WHERE lower(a.email)=lower($1) AND a."emailVerified" AND NOT coalesce(a.banned,false) AND EXISTS(SELECT 1 FROM jsonb_array_elements(w.data->'users') u WHERE u->>'id'=c.user_id::text AND u->>'membership'='approved' AND u->>'permission'='superadmin') LIMIT 1`,[adminEmail]);
   const jobs=await pool.query("UPDATE public.acity_service_chart_imports SET status='working',lease_until=now()+interval '10 minutes',updated_at=now() WHERE arrangement_id=(SELECT arrangement_id FROM public.acity_service_chart_imports WHERE status='pending' OR(status='working' AND lease_until<now()) ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING arrangement_id,manifest");const job=jobs.rows[0];if(!job)return false;
   try{if(!owner.rows.length)throw new ApiError(409,'The church administrator needs to authorize PraiseCharts before service charts can be prepared.');
    const source=owner.rows[0].user_id,manifest=job.manifest||await praisecharts.resources(source,{arrangementId:job.arrangement_id});await pool.query('UPDATE public.acity_service_chart_imports SET manifest=$2 WHERE arrangement_id=$1',[job.arrangement_id,JSON.stringify(manifest)]);
    const existing=await pool.query('SELECT file_id FROM public.acity_service_chart_files WHERE arrangement_id=$1',[job.arrangement_id]);const have=new Set(existing.rows.map(x=>x.file_id));let imported=0,more=false;
    for(const group of manifest.keys)for(const file of group.files){if(have.has(file.id))continue;if(imported>=10){more=true;continue;}const result=await praisecharts.download(source,{arrangementId:job.arrangement_id,key:group.key,fileId:file.id});await storeFile(job.arrangement_id,group.key,file.id,result);await pool.query('UPDATE public.acity_service_chart_files SET name=$4 WHERE arrangement_id=$1 AND key_name=$2 AND file_id=$3',[job.arrangement_id,group.key,file.id,file.name]);imported++;}
    await pool.query("UPDATE public.acity_service_chart_imports SET status=$2,error=NULL,lease_until=NULL,updated_at=now() WHERE arrangement_id=$1",[job.arrangement_id,more?'pending':'ready']);
   }catch(e){await pool.query("UPDATE public.acity_service_chart_imports SET status='failed',error=$2,lease_until=NULL,updated_at=now() WHERE arrangement_id=$1",[job.arrangement_id,e instanceof ApiError?e.message:'Service charts could not be prepared. Please try again later.']);}
   return true;
  },
  async drain(){const deadline=Date.now()+45000;for(let i=0;i<8&&Date.now()<deadline;i++){if(!await api.flush())break;}},
 };
 return api;
}
