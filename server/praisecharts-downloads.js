import {z} from 'zod';
import {ApiError} from './domain.js';
import {createHash} from 'node:crypto';
export const arrangementId=z.string().regex(/^\d{1,20}$/);
const musicalKey=z.string().regex(/^[A-G](?:[#b♯♭])?(?:m| major| minor)?$/i).max(20);
export const resourceInput=z.object({arrangementId}).strict();
export const downloadInput=z.object({arrangementId,key:musicalKey,fileId:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export function chartChoices(raw,id){
 const choices=[];
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return choices;
 for(const [key,files] of Object.entries(raw).slice(0,64)){
  if(!musicalKey.safeParse(key).success||!Array.isArray(files))continue;
  for(const file of files.slice(0,200)){
   const type=String(file.file_type||'').toLowerCase();if(file.product_type!=='sheet_music'||!['pdf','zip'].includes(type)||typeof file.name!=='string'||!file.name.trim())continue;
   let source;try{source=new URL(file.download);}catch{continue;}
   if(source.protocol!=='https:'||source.username||source.password||source.port||source.hash||!['api.praisecharts.com','www.praisecharts.com'].includes(source.hostname)||!['/v1.0/download','/api/v1.0/download'].includes(source.pathname))continue;
   const skus=source.searchParams.getAll('skus[]');if(!skus.length&&source.searchParams.get('skus'))skus.push(source.searchParams.get('skus'));
   if(!skus.length||skus.length>30||skus.some(s=>!new RegExp('^'+id+'-[A-Za-z0-9_-]{1,50}$').test(s)))continue;
   const url=new URL('https://api.praisecharts.com/v1.0/download');for(const sku of skus)url.searchParams.append('skus[]',sku);url.searchParams.append('keys[]',key);
   const format=source.searchParams.get('chordpro_option');if(format&&/^[a-z0-9_]{1,40}$/.test(format))url.searchParams.set('chordpro_option',format);
   const name=file.name.trim().slice(0,120),fileId=createHash('sha256').update(JSON.stringify({key,name,type,url:url.href})).digest('hex');
   if(!choices.some(x=>x.id===fileId))choices.push({id:fileId,key,name,fileType:type,url:url.href});
  }
 }
 return choices;
}
export function publicChartChoices(choices){const keys=[];for(const c of choices){let group=keys.find(x=>x.key===c.key);if(!group){group={key:c.key,files:[]};keys.push(group);}group.files.push({id:c.id,name:c.name,fileType:c.fileType});}return {keys};}
export async function readChart(response,maxBytes=25*1024*1024){
 if(Number(response.headers.get('Content-Length'))>maxBytes){await response.body?.cancel();throw new ApiError(413,'This chart is larger than 25 MB. Download it directly from PraiseCharts.');}
 if(!response.body)throw new ApiError(502,'PraiseCharts returned an empty download.');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){await reader.cancel();throw new ApiError(413,'This chart is larger than 25 MB. Download it directly from PraiseCharts.');}chunks.push(Buffer.from(value));}}
 catch(e){if(e instanceof ApiError)throw e;throw new ApiError(502,'The chart download was interrupted. Please try again.');}
 const bytes=Buffer.concat(chunks);
 if(bytes.subarray(0,5).toString()==='%PDF-')return {bytes,type:'application/pdf',extension:'pdf'};
 if(bytes.length>=4&&bytes[0]===0x50&&bytes[1]===0x4b&&[[3,4],[5,6],[7,8]].some(([a,b])=>bytes[2]===a&&bytes[3]===b))return {bytes,type:'application/zip',extension:'zip'};
 throw new ApiError(502,'PraiseCharts did not return a PDF or ZIP chart. Open the resource on PraiseCharts to check access.');
}
export function chartFilename(id,file,extension){const name=file.name.normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g,'-').replace(/^-|-$/g,'').slice(0,60)||'Chart',key=file.key.replace(/[#♯]/g,'-sharp').replace(/♭/g,'b').replace(/[^A-Za-z0-9_-]/g,'-');return `PraiseCharts-${id}-${name}-${key}.${extension}`;}
