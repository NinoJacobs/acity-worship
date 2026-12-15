import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serviceChartContext,workspaceChartIds,createServiceCharts} from '../server/service-charts.js';
import {createApp} from '../server/api.js';
const song={id:'song',title:'Song',key:'Ab',resourceUrl:'https://www.praisecharts.com/songs/details/72290'};
const data=()=>({users:[{id:'admin',membership:'approved',permission:'superadmin'},{id:'viewer',membership:'approved',permission:'member'},{id:'pending',membership:'pending',permission:'member'}],songs:[song],services:[{id:'service',published:true,setlist:[song]},{id:'draft',published:false,setlist:[song]}]});
const ref={serviceId:'service',songId:'song'};
test('any approved published-service viewer can access charts without being rostered or linking PraiseCharts',()=>{
 assert.equal(serviceChartContext(data(),'viewer',ref).arrangementId,'72290');
 assert.throws(()=>serviceChartContext(data(),'pending',ref),/approval/);
 assert.throws(()=>serviceChartContext(data(),'viewer',{...ref,serviceId:'draft'}),/not published/);
 assert.equal(serviceChartContext(data(),'admin',{...ref,serviceId:'draft'}).arrangementId,'72290');
 assert.throws(()=>serviceChartContext(data(),'viewer',{...ref,songId:'unrelated'}),/no longer part/);
 assert.throws(()=>serviceChartContext(data(),'viewer',{...ref,ownerId:'admin'}),/Choose a service song/);
});
test('service downloads resolve the current song, preserve deleted-library snapshots and deduplicate imports',()=>{
 const state=data();assert.deepEqual(workspaceChartIds(state),['72290']);state.songs=[];assert.equal(serviceChartContext(state,'viewer',ref).arrangementId,'72290');
 state.songs=[{...song,resourceUrl:'https://www.praisecharts.com/songs/details/123'}];assert.equal(serviceChartContext(state,'viewer',ref).arrangementId,'123');assert.deepEqual(workspaceChartIds(state),['123']);
 state.services[0].setlist=[];assert.throws(()=>serviceChartContext(state,'viewer',ref),/no longer part/);
});
test('cached service downloads never call PraiseCharts and reject revoked membership, drafts and wrong files',async()=>{
 const state=data(),bytes=Buffer.from('%PDF-1.7\nPrivate chart'),fileId='a'.repeat(64);let providerCalls=0;
 const pool={async query(sql,p=[]){
  if(sql.includes("SELECT data FROM public.acity_workspace"))return {rows:[{data:state}]};
  if(sql.includes('SELECT filename,content_type,content FROM public.acity_service_chart_files'))return {rows:p[0]==='72290'&&p[1]==='G'&&p[2]===fileId?[{filename:'PraiseCharts-72290-Chord-Chart-G.pdf',content_type:'application/pdf',content:bytes}]:[]};
  throw Error('Unexpected query');
 }};
 const charts=createServiceCharts(pool,{resources(){providerCalls++;},download(){providerCalls++;}},'owner@example.com');
 let result=await charts.download('viewer',ref,{key:'G',fileId});assert.equal(result.bytes,bytes);assert.equal(providerCalls,0);
 await assert.rejects(()=>charts.download('viewer',ref,{key:'C',fileId}),/not ready/);
 await assert.rejects(()=>charts.download('viewer',ref,{key:'G',fileId,arrangementId:'123'}),/Choose a chart/);
 state.services[0].published=false;await assert.rejects(()=>charts.download('viewer',ref,{key:'G',fileId}),/not published/);state.services[0].published=true;
 state.users.find(u=>u.id==='viewer').membership='none';await assert.rejects(()=>charts.download('viewer',ref,{key:'G',fileId}),/approval/);
});
test('service chart API derives the viewer from authentication and returns a private attachment',async()=>{
 const calls=[];const charts={resources:async(id,ref)=>{calls.push({id,ref});return {keys:[],preparing:false};},download:async(id,ref,body)=>{calls.push({id,ref,body});return {bytes:Buffer.from('%PDF-1.7'),type:'application/pdf',filename:'chart-G.pdf'};}};
 const app=createApp({authenticate:async()=>({id:'viewer',verified:true}),repository:{admit:async()=>true},origins:[],serviceCharts:charts});
 let r=await app.request('/services/service/songs/song/download',{method:'POST'});assert.equal(r.status,401);
 r=await app.request('/services/service/songs/song/download',{method:'POST',headers:{Authorization:'Bearer token','Content-Type':'application/json'},body:JSON.stringify({key:'G',fileId:'a'.repeat(64)})});assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.match(r.headers.get('Content-Disposition'),/chart-G.pdf/);assert.equal(calls[0].id,'viewer');assert.deepEqual(calls[0].ref,ref);
});
