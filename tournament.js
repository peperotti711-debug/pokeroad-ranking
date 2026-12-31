// Deterministic tournament schedule. All persisted dates come from Firestore.
// Times use fixed JST (no daylight saving). Endpoints are exclusive.
export const DAY=86400000, ROUND=3*DAY, BREAK=2*DAY;
export const FIRST_START=Date.parse('2027-01-03T00:00:00+09:00');
const cmpText=(a,b)=>a<b?-1:a>b?1:0;
export function millis(v){
 if(typeof v==='number')return v;
 if(v instanceof Date)return v.getTime();
 if(v&&Number.isInteger(v.seconds)&&Number.isInteger(v.nanoseconds))return v.seconds*1000+v.nanoseconds/1e6;
 return v?.toMillis?.()??v?.toDate?.().getTime()??NaN;
}
function timeCompare(a,b){
 if(a&&b&&Number.isInteger(a.seconds)&&Number.isInteger(b.seconds))return a.seconds-b.seconds||a.nanoseconds-b.nanoseconds;
 return millis(a)-millis(b);
}
const order=(a,b)=>timeCompare(a.createdAt,b.createdAt)||cmpText(String(a.id),String(b.id));
export function countRounds(n){return Math.max(1,Math.ceil(Math.log2(Math.max(n,2))))}
export const tournamentEnd=t=>t.start+t.roundCount*ROUND;
export const nextStart=t=>tournamentEnd(t)+BREAK;
export const roundLabel=(i,n)=>i===n-1?'決勝':i===n-2?'準決勝':(i+1)+'回戦';
export function makeTournament(id,start,entrants){return {id,start,entrants:[...new Set(entrants)],roundCount:countRounds(new Set(entrants).size)}}
// Registration events are immutable. Only events within the matching actual
// entry window count; forged future IDs/deadlines cannot change the bracket.
export function entrantsFor(rows,id,from,deadline,now){
 const last=new Map();
 for(const e of rows){
  const ts=millis(e.createdAt);
  if(e.tournamentId!==id||typeof e.uid!=='string'||!e.uid||typeof e.joined!=='boolean'||millis(e.deadline)!==deadline||!Number.isFinite(ts)||ts<from||ts>=deadline||ts>now)continue;
  const old=last.get(e.uid);
  if(!old||order(old,e)<0)last.set(e.uid,e);
 }
 return [...last.values()].filter(e=>e.joined).sort(order).map(e=>e.uid);
}
export function schedule(events,now){
 const byId=new Map();
 for(const e of events){if(!Number.isInteger(e.tournamentId)||e.tournamentId<1)continue;let list=byId.get(e.tournamentId);if(!list)byId.set(e.tournamentId,list=[]);list.push(e)}
 const entrants=(id,from,deadline)=>entrantsFor(byId.get(id)||[],id,from,deadline,now);
 if(now<FIRST_START){
  return {current:null,history:[],target:{id:1,start:FIRST_START,entrants:entrants(1,-Infinity,FIRST_START)}};
 }
 let id=1,start=FIRST_START,from=-Infinity,history=[];
 for(;;){
  const t=makeTournament(id,start,entrants(id,from,start)),next=nextStart(t);
  if(now<next)return {current:t,history,target:{id:id+1,start:next,entrants:entrants(id+1,start,next)}};
  history.push(t);from=start;start=next;id++;
 }
}
export function seedSlots(entrants){
 let order=[1,2],size=2**countRounds(entrants.length);
 while(order.length<size){const n=order.length*2;order=order.flatMap(x=>[x,n+1-x])}
 return order.map(x=>entrants[x-1]??null);
}
export function decide(a,b,ra,rb){
 if(!a&&!b)return {winner:null,reason:'勝者なし'};
 if(!a||!b)return {winner:a||b,reason:'不戦勝'};
 if(!ra&&!rb)return {winner:null,reason:'両者記録なし'};
 if(!ra||!rb)return {winner:ra?a:b,reason:'片方記録なし'};
 if(ra.moves!==rb.moves)return {winner:ra.moves>rb.moves?a:b,reason:'最高残り手数'};
 const c=timeCompare(ra.createdAt,rb.createdAt);
 if(c!==0)return {winner:c<0?a:b,reason:'同点・先に投稿'};
 return {winner:cmpText(String(ra.id),String(rb.id))<=0?a:b,reason:'同時刻・記録ID順'};
}
// One pass per tournament, not a database query per match.
function roundBests(t,posts,now){
 const maps=Array.from({length:t.roundCount},()=>new Map()),end=tournamentEnd(t),entrants=new Set(t.entrants);
 for(const p of posts){
  if(!entrants.has(p.uid)||!Number.isInteger(p.moves)||p.moves<0||p.moves>9999)continue;
  const ts=millis(p.createdAt);
  if(!Number.isFinite(ts)||ts<t.start||ts>=end||ts>now)continue;
  const m=maps[Math.floor((ts-t.start)/ROUND)],old=m.get(p.uid);
  if(!old||p.moves>old.moves||(p.moves===old.moves&&order(p,old)<0))m.set(p.uid,p);
 }
 return maps;
}
export function bracket(t,posts,now){
 const bests=roundBests(t,posts,now);
 let slots=seedSlots(t.entrants),rounds=[];
 for(let i=0;i<t.roundCount;i++){
  const start=t.start+i*ROUND,end=start+ROUND,finished=now>=end,active=now>=start&&!finished,matches=[];
  for(let j=0;j<slots.length;j+=2){
   const a=slots[j],b=slots[j+1],ready=a!==undefined&&b!==undefined;
   const ra=now>=start&&ready?bests[i].get(a)??null:null,rb=now>=start&&ready?bests[i].get(b)??null:null;
   const result=finished&&ready?(t.entrants.length<2?{winner:null,reason:'参加者不足'}:decide(a,b,ra,rb)):{winner:undefined,reason:''};
   matches.push({i,j:j/2,a,b,ra,rb,...result,status:finished?'done':active?'active':'upcoming'});
  }
  rounds.push({i,start,end,label:roundLabel(i,t.roundCount),status:finished?'done':active?'active':'upcoming',matches});
  slots=matches.map(m=>m.winner);
 }
 return rounds;
}
export function memberStatus(t,rounds,now,uid){
 if(!t.entrants.includes(uid))return {text:'未参加',kind:'neutral'};
 if(t.entrants.length<2)return {text:now>=tournamentEnd(t)?'大会不成立':'参加者不足',kind:'neutral'};
 for(const r of rounds){
  const m=r.matches.find(m=>m.a===uid||m.b===uid);if(!m)continue;
  if(r.status==='done'&&m.winner!==uid)return {text:'敗退',kind:'lost'};
  if(r.status==='active')return {text:r.label,kind:'active'};
 }
 if(now>=tournamentEnd(t)&&rounds.at(-1).matches[0]?.winner===uid)return {text:'優勝',kind:'champion'};
 return {text:'敗退',kind:'lost'};
}
export function activeRound(t,now){return now<t.start||now>=tournamentEnd(t)?-1:Math.floor((now-t.start)/ROUND)}
