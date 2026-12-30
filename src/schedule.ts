// The original schedule is Dublin's; the desktop app uses this PC's time zone.
let zone='Europe/Dublin';
// The desktop app's entry in Windows Task Scheduler.
export const taskName='Deal Watcher Check';
export const setTimeZone=(value:string)=>{zone=value;};
// Slots are calendar slots in one time zone, not a rolling 12-hour timeout. DST is handled
// by Intl and the scheduler's IANA timezone, with one digest identity per slot.
export function scheduleSlot(now=new Date()) {
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const get=(name:string)=>parts.find(p=>p.type===name)!.value;
 let date=`${get('year')}-${get('month')}-${get('day')}`;const hour=Number(get('hour'));
 if(hour<8){date=new Date(Date.parse(`${date}T12:00:00Z`)-86400000).toISOString().slice(0,10);return `${date}:20`;}
 return `${date}:${hour<20?'08':'20'}`;
}
// GitHub starts its scheduled checks 35 minutes to 2 hours after the set time,
// most often near the top of the next hour.
export function expectedCheck(last:string,now=new Date()) {
 const slot=nextCheck(new Date(Math.max(Date.parse(last),now.getTime()-5*3600000)));
 return slot?new Date(Date.parse(slot)+53*60000):null;
}
export function nextCheck(now=new Date()) {
 for(let mins=1;mins<=13*60;mins++){const candidate=new Date(Math.floor(now.getTime()/60000)*60000+mins*60000);const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(candidate);if(parts==='08:07'||parts==='20:07')return candidate.toISOString();}return null;
}
