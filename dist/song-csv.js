export const SONG_COLUMNS=['action','id','title','artist','key','resourceUrl'];
export function parseSongCsv(text){
 if(text.length>240000)throw Error('Use a CSV smaller than 240 KB.');
 const rows=[];let row=[],cell='',quoted=false;
 text=text.replace(/^\uFEFF/,'');
 for(let i=0;i<text.length;i++){
  const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else if(!quoted&&cell)throw Error('Invalid CSV quote.');else quoted=!quoted;}
  else if(c===','&&!quoted){row.push(cell);cell='';}
  else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';}
  else cell+=c;
 }
 if(quoted)throw Error('A CSV quote is not closed.');row.push(cell);if(row.some(x=>x.trim()))rows.push(row);
 const headers=rows.shift()?.map(x=>x.trim());if(!headers||headers.join(',')!==SONG_COLUMNS.join(','))throw Error('Use the columns: '+SONG_COLUMNS.join(','));
 if(!rows.length||rows.length>100)throw Error('Include between 1 and 100 song changes.');
 return rows.map((r,i)=>{if(r.length!==headers.length)throw Error(`Row ${i+2} has the wrong number of columns.`);const v=Object.fromEntries(headers.map((h,j)=>[h,r[j].trim()]));if(!['add','update','delete'].includes(v.action))throw Error(`Row ${i+2}: action must be add, update or delete.`);for(const name of ['title','artist','key'])if(/^'[=+@\-\t\r]/.test(v[name]))v[name]=v[name].slice(1);if(v.action==='add'&&v.id)throw Error(`Row ${i+2}: leave the ID empty when adding a song.`);if(v.action!=='add'&&!v.id)throw Error(`Row ${i+2}: an existing song ID is required.`);return v;});
}
export function songCsv(songs){
 // Prefix formula-like fields for safe spreadsheet opening. Import removes it only
 // from text fields; the identifiers and resource URLs are never transformed.
 const cell=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 const safe=v=>/^[=+@\-\t\r]/.test(v||'')?"'"+v:v;
 return [SONG_COLUMNS.join(','),...songs.map(s=>['update',s.id,safe(s.title),safe(s.artist),safe(s.key),s.resourceUrl].map(cell).join(','))].join('\r\n');
}
