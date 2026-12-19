export function praiseChartsArrangementId(song){try{const u=new URL(song.resourceUrl);if(!['praisecharts.com','www.praisecharts.com'].includes(u.hostname)||u.protocol!=='https:')return null;return u.pathname.match(/^\/(?:songs\/details\/|song-library\/)?(\d{1,20})(?:\/|$)/)?.[1]||null;}catch{return null;}}

export function chartDownloadFilename(title,key,mimeType,capo=0,shapeKey=key){
 const clean=value=>String(value??'').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().replace(/^[. ]+|[. ]+$/g,'');
 const extension=mimeType==='application/zip'?'zip':'pdf';
 const suffix=capo ? ` (Capo ${capo}, ${clean(shapeKey)} shapes)` : '';
 return `${clean(title)||'Song'} - ${clean(key)||'Unknown key'}${suffix}.${extension}`;
}

const NOTES=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
const PITCH={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
function parseKey(key){
 const parts=/^([A-G])([#b♯♭])?(m| major| minor)?$/i.exec(String(key??'').trim());
 if(!parts)return null;
 const [,letter,accidental,mode='']=parts;
 return {pitch:(PITCH[letter.toUpperCase()]+(['#','♯'].includes(accidental)?1:['b','♭'].includes(accidental)?-1:0)+12)%12,minor:['m',' minor'].includes(mode.toLowerCase())};
}
export function chartDownloadChoices(groups,soundingKey,capo){
 if(!capo)return {shapeKey:soundingKey,files:groups.filter(g=>g.key===soundingKey).flatMap(g=>g.files.map(file=>({...file,key:g.key})))};
 const sounding=parseKey(soundingKey);
 if(!sounding||!Number.isInteger(capo)||capo<1||capo>12)return {shapeKey:null,files:[]};
 const pitch=(sounding.pitch-capo+12)%12;
 const matching=groups.filter(g=>{const key=parseKey(g.key);return key?.pitch===pitch&&key.minor===sounding.minor;});
 const files=matching.flatMap(g=>g.files.filter(f=>f.fileType==='pdf'&&/^(?:acoustic guitar |guitar )?chord chart$/i.test(f.name.trim())).map(file=>({...file,key:g.key})));
 return {shapeKey:files[0]?.key||NOTES[pitch]+(sounding.minor?'m':''),files};
}
