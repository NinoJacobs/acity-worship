// Church dates follow South African time, independently of the viewer's device.
export function churchToday(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Johannesburg',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));
 return `${p.year}-${p.month}-${p.day}`;
}
export function availabilityWindow(now=new Date()){
 const start=churchToday(now),[y,m,d]=start.split('-').map(Number),target=new Date(Date.UTC(y,m-1+3,1));
 const last=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();target.setUTCDate(Math.min(d,last));
 return {start,end:target.toISOString().slice(0,10)};
}
export function sundayDates(now=new Date()){
 const {start,end}=availabilityWindow(now),date=new Date(start+'T12:00:00Z'),result=[];date.setUTCDate(date.getUTCDate()+(7-date.getUTCDay())%7);
 while(date.toISOString().slice(0,10)<=end){result.push(date.toISOString().slice(0,10));date.setUTCDate(date.getUTCDate()+7);}return result;
}

// Include specific upcoming services outside the rolling Sunday planning window.
export function isAvailabilityDate(date,window,services=[]){
 return date>=window.start&&(date<=window.end||services.some(service=>service.date===date));
}
