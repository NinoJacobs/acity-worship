import {churchToday} from './calendar.js';
export const EVENT_TYPES={service:'Church service',practice:'Band practice',event:'Church event'};
export const eventType=s=>s.eventType||'service';
const iso=d=>d.toISOString().slice(0,10);
const shift=(date,days)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return iso(d);};
export function southAfricanHolidays(year){
 // Gregorian Easter (Meeus/Jones/Butcher). Statutory holidays and Sunday observance.
 const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114;
 const easter=iso(new Date(Date.UTC(year,Math.floor(n/31)-1,n%31+1)));
 const fixed=[['01-01',"New Year’s Day"],['03-21','Human Rights Day'],['04-27','Freedom Day'],['05-01',"Workers’ Day"],['06-16','Youth Day'],['08-09',"National Women’s Day"],['09-24','Heritage Day'],['12-16','Day of Reconciliation'],['12-25','Christmas Day'],['12-26','Day of Goodwill']];
 const list=fixed.map(([md,title])=>({date:`${year}-${md}`,title}));list.push({date:shift(easter,-2),title:'Good Friday'},{date:shift(easter,1),title:'Family Day'});
 for(const x of [...list])if(new Date(x.date+'T12:00:00Z').getUTCDay()===0)list.push({date:shift(x.date,1),title:x.title+' (observed)'});
 return list.map(x=>({...x,id:'holiday-'+x.date+'-'+x.title,kind:'holiday'})).sort((a,b)=>a.date.localeCompare(b.date));
}
export function birthdayDate(monthDay,year){
 if(!/^\d{2}-\d{2}$/.test(monthDay||''))return null;
 const date=`${year}-${monthDay}`;
 // Show leap-day birthdays on 28 February in years without 29 February.
 return monthDay==='02-29'&&iso(new Date(date+'T12:00:00Z'))!==date?`${year}-02-28`:date;
}
export function calendarEntries(state,year){
 const approved=state.users.find(u=>u.id===state.userId)?.membership==='approved';
 const entries=southAfricanHolidays(year);
 if(!approved)return entries;
 for(const s of state.services)if(s.date.startsWith(year+'-')&&(s.published||state.users.find(u=>u.id===state.userId)?.permission!=='member')){
  entries.push({id:s.id,serviceId:s.id,kind:eventType(s),title:s.title,date:s.date,time:s.time,published:s.published});
  if(s.rehearsal&&s.rehearsal!==s.time)entries.push({id:s.id+'-rehearsal',serviceId:s.id,kind:'practice',title:'Rehearsal · '+s.title,date:s.date,time:s.rehearsal,published:s.published});
 }
 for(const u of state.users)if(u.membership==='approved'&&u.birthday&&u.shareBirthday){const date=birthdayDate(u.birthday,year);if(date)entries.push({id:'birthday-'+u.id,kind:'birthday',date,title:u.name+'’s birthday'});}
 return entries.sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'').localeCompare(b.time||'')||a.title.localeCompare(b.title));
}
export function songUsage(state,{year='',includePractices=false,now=new Date()}={}){
 const today=churchToday(now),songs=new Map((state.songs||[]).map(s=>[s.id,{...s,uses:[],upcoming:[]} ]));
 for(const s of state.services){if(!s.published||(!includePractices&&eventType(s)!=='service')||(year&&!s.date.startsWith(String(year)+'-')))continue;
  for(const song of new Map((s.setlist||[]).map(x=>[x.id,x])).values()){
   if(!songs.has(song.id))songs.set(song.id,{...song,deleted:true,uses:[],upcoming:[]});
   const entry=songs.get(song.id);entry[s.date<=today?'uses':'upcoming'].push({serviceId:s.id,title:s.title,date:s.date,eventType:eventType(s)});
  }
 }
 return [...songs.values()].map(s=>({...s,uses:s.uses.sort((a,b)=>b.date.localeCompare(a.date)),upcoming:s.upcoming.sort((a,b)=>a.date.localeCompare(b.date)),count:s.uses.length,lastUsed:s.uses.map(x=>x.date).sort().at(-1)||null})).sort((a,b)=>b.count-a.count||a.title.localeCompare(b.title));
}
