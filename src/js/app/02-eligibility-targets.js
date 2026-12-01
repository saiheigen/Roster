// #region 勤務資格及跨日衝突
function eventRuleReason(e,t,p){
 for(const rule of (GUARD_EVENT_RULES[e.type]||[])){
  if(rule.pool&&rule.pool!==p.pool)continue;
  const lo=(rule.r[0]==='S'?e.start:e.end)+rule.r[1],hi=(rule.r[2]==='S'?e.start:e.end)+rule.r[3],d=t.day;
  if(d<lo||d>hi)continue;
  if(rule.weekend&&!(['六','日'].includes(weekday(d))||(rule.holiday&&t.holiday)))continue;
  if(rule.slots==='night'&&!night(t))continue;
  if(rule.slots==='eve'&&t.start<22)continue;
  if(rule.hours&&!(t.start<rule.hours[1]&&t.start+t.dur>rule.hours[0]))continue;
  if(rule.only){
   const wd='日一二三四五六'.indexOf(weekday(d));
   if(e.days.includes(wd)&&t.start>=e.hours[0]&&t.start+t.dur<=e.hours[1])continue;
   return '限排：只排週'+e.days.map(i=>'日一二三四五六'[i]).join('、')+' '+pad(e.hours[0])+'–'+pad(e.hours[1]);
  }
  if(rule.slots==='noon'&&!noon(t))continue;
  if(rule.slots==='early'&&!(t.start<(t.pool==='door'?8:6)))continue;
  return rule.why;
 }
 return '';
}
function staticReason(p,t){if(p.inactiveFrom!==null&&p.inactiveFrom!==undefined&&t.day>=p.inactiveFrom)return '離單位／停用';if(p.kitchen)return '固定伙房人員';
 for(const e of p.events){const why=eventRuleReason(e,t,p);if(why)return why;}return '';
}
function conflict(p,t,occupied){const own=occupied.get(p.key)||[];let sameDay=0,hours=0;
 const D=GUARD_SHIFT_RULES.door,O=GUARD_SHIFT_RULES.officer,S=GUARD_SHIFT_RULES.shared,K=D.maxConsecutiveDays;
 let prev=0,next=0;const near=new Set();
 for(const a of own){const diff=Math.abs(a.day-t.day);
  if(t.pool==='door'){
   const offset=a.day-t.day;
   if(offset<0&&offset>=-K)near.add(offset);
   if(offset>0&&offset<=K)near.add(offset);
   if(offset===-1)prev++;
   if(offset===1)next++;
   let left=0,right=0;while(near.has(-(left+1)))left++;while(near.has(right+1))right++;
   if(left+right+1>K)return '大門不可連續'+guardNumeral(K+1)+'天站哨';
   if(diff===1 && (offset<0?24+t.start-a.end:24+a.start-t.end)<D.restHours)return '大門跨日休息不足'+guardNumeral(D.restHours)+'小時';
  }else{
   if(diff>0&&diff<O.minGapDays)return O.minGapDays===2?'安官站一歇一／相鄰兩日':'安官兩班需相隔'+guardNumeral(O.minGapDays)+'天';
   const offset=a.day-t.day,KO=O.maxConsecutiveDays;
   if(offset!==0&&Math.abs(offset)<=KO)near.add(offset);
   let left=0,right=0;while(near.has(-(left+1)))left++;while(near.has(right+1))right++;
   if(left+right+1>KO)return '安官不可連續'+guardNumeral(KO+1)+'天站哨';
   if(diff===1&&(offset<0?24+t.start-a.end:24+a.start-t.end)<O.restHours)return '安官跨日休息不足'+guardNumeral(O.restHours)+'小時';
  }
  if(diff<=S.sameSlotWindowDays&&a.num===t.num)return (S.sameSlotWindowDays===2?'兩':guardNumeral(S.sameSlotWindowDays))+'日內同時段重複';
  if(sundayStay(a)&&sundayStay(t)&&sundayStayRepeat(diff))return '連續兩週星期日留守';
  if(diff===0){sameDay++;hours+=a.dur;if(t.pool==='officer')return '安官同日已有班次';
   if(!(a.end+D.restHours<=t.start||t.end+D.restHours<=a.start))return '大門同日勤務間隔不足'+guardNumeral(D.restHours)+'小時';
  }
 }
 // 夜哨連續晚數：22–24 算當晚、00–06 算前一晚（例：1 日 02–04、1 日 22–24、3 日 00–02 是連續三晚）
 const KN=nightRuleLimit();
 if(KN&&night(t)){
  const nightNo=u=>u.start>=22?u.day:u.day-1,mine=new Set(own.filter(night).map(nightNo)),n=nightNo(t);
  let before=0,after=0;while(mine.has(n-1-before))before++;while(mine.has(n+1+after))after++;
  if(before+after+1>KN)return '夜哨不可連續'+guardNumeral(KN+1)+'晚';
 }
 // 疲勞值上限：t 會影響當天與之後 7 天內有站班的日子
 const cap200=fatigueCap200(t.pool);
 if(cap200){
  const load=new Map(),days=[t.day];
  for(const u of [...own,t])load.set(u.day,(load.get(u.day)||0)+fatigueLoad2(t.pool,u));
  for(const u of own)if(!u.hist&&u.day>t.day&&u.day-t.day<GUARD_FATIGUE_DECAY.length)days.push(u.day);
  for(const d of days){let f=0;GUARD_FATIGUE_DECAY.forEach((w,k)=>{f+=(load.get(d-k)||0)*w;});if(f>cap200)return '疲勞值超過上限 '+(cap200/200);}
 }
 if(t.pool==='door'&&sameDay+1+Math.max(prev,next)>D.twoDayMaxShifts)return '大門相鄰兩日合計最多'+guardNumeral(D.twoDayMaxShifts)+'班';
 if(t.pool==='door'&&sameDay>=doorDailyMax())return '大門同日最多'+guardNumeral(doorDailyMax())+'班';
 // 任 7 天內最多幾班（含上月）
 const WK=GUARD_SHIFT_RULES[t.pool].weekMaxShifts;
 if(WK){for(let s0=t.day-6;s0<=t.day;s0++){let n=1;for(const u of own)if(u.day>=s0&&u.day<=s0+6)n++;if(n>WK)return '任七天內超過'+guardNumeral(WK)+'班';}}
 // 同一時段每月最多幾次（只算本月）
 const SM=S.sameSlotMonthMax;
 if(SM){let n=1;for(const u of own)if(!u.hist&&u.num===t.num)n++;if(n>SM)return '同一時段本月超過'+guardNumeral(SM)+'次';}
 return '';
}
// 強制補人（例外）：例外班 X 不檢查個人限制（在 recountSolution 處理）；X 與核准的配對班之間不算違規，其他一律照規則。
// own＝此人除了 t 以外的班（含上月）。檢查方式：不含例外班時全部合規；每個例外班加上「不是核准配對」的班也合規。
function forcedAwareConflict(p,t,own,forced=forcedShifts){
 const X=new Set([t,...own].filter(u=>!u.hist&&forced[u.key]&&forced[u.key].id===p.id).map(u=>u.key));
 const check=list=>conflict(p,t,new Map([[p.key,list]]));
 if(!X.size)return check(own);
 if(X.has(t.key)){const ok=new Set(forced[t.key].partners||[]);return check(own.filter(u=>!ok.has(u.key)&&!X.has(u.key)));}
 const plain=check(own.filter(u=>!X.has(u.key)));if(plain)return plain;
 for(const k of X){const ok=new Set(forced[k].partners||[]);if(ok.has(t.key))continue;
  const why=check(own.filter(u=>u.key===k||(!X.has(u.key)&&!ok.has(u.key))));if(why)return why;}
 return '';
}
// 例外補人要核准的配對：此人哪些班和 X 一起會違規（取最少的一組，優先時間最近的班）
function forcedPartners(p,t,own,forced=forcedShifts){
 const base=own.filter(u=>!(forced[u.key]&&forced[u.key].id===p.id&&!u.hist)),bad=keep=>!!conflict(p,t,new Map([[p.key,base.filter(u=>!keep.has(u.key))]]));
 const set=new Set(base.filter(u=>conflict(p,t,new Map([[p.key,[u]]]))).map(u=>u.key));
 const near=base.slice().sort((a,b)=>Math.abs(a.day-t.day)-Math.abs(b.day-t.day)||Math.abs(a.start-t.start)-Math.abs(b.start-t.start));
 for(const u of near){if(!bad(set))break;set.add(u.key);}
 for(const k of [...set].reverse()){set.delete(k);if(bad(set))set.add(k);}
 return [...set];
}
// 規則版本：1.0 起為 100。已封存的舊版月份依當時規則封存，只供檢視，不以新版規則重新判定（archivedOldRules）。
const RULES_VERSION=100;
let archivedOldRules=false;
function nightRuleLimit(){return GUARD_SHIFT_RULES.shared.maxConsecutiveNights||0;}
// 疲勞值（顯示用）：此人本月每個站班日的疲勞值；回傳最高的那天 {value,day} 與每天的值 byDay（點數）
function fatigueProfile(pool,list){
 const load=new Map(),days=new Set();
 for(const t of list){load.set(t.day,(load.get(t.day)||0)+fatigueLoad2(pool,t));if(!t.hist)days.add(t.day);}
 let best={value:0,day:null,byDay:new Map()};
 for(const d of [...days].sort((a,b)=>a-b)){let f=0;GUARD_FATIGUE_DECAY.forEach((w,k)=>{f+=(load.get(d-k)||0)*w;});best.byDay.set(d,f/200);if(f>best.value*200){best.value=f/200;best.day=d;}}
 return best;
}
const fatigueText=v=>String(Math.round(v*100)/100);
function forcedHeld(sol,key){const f=forcedShifts[key];return !!f&&sol.res.get(key)?.id===f.id;}
function forcedCount(sol){return sol.tasks.filter(t=>forcedHeld(sol,t.key)).length;}
// 目標班數依「在營天數」分配：這天至少有一班可以排就算在營（休假、受訓、值星後休班等整天不能排的日子不算）。
// 免夜哨、義務役週末、營站等「只擋部分時段」的限制不會讓目標變少；實際排不下時由 planTargets 依可排班數調整。
function presentDays(m,pool,p){const days=new Set();for(const t of m.tasks[pool])if(!days.has(t.day)&&!staticReason(p,t))days.add(t.day);return days.size;}
function calcGoals(m,pool,staticOpts){
 const people=m.staff[pool],count=m.tasks[pool].length;
 const weights=people.map(p=>(staticOpts.get(p.key)||0)>0?presentDays(m,pool,p)*p.weight:0);
 const total=weights.reduce((a,b)=>a+b,0),goals=new Map();
 if(total===0){people.forEach(p=>goals.set(p.key,0));return goals;}
 let base=weights.map(w=>Math.floor(count*w/total));
 let left=count-base.reduce((a,b)=>a+b,0);
 const ranking=weights.map((w,i)=>({i,rem:count*w/total-base[i]})).sort((a,b)=>b.rem-a.rem||a.i-b.i);
 for(let j=0;j<left;j++)base[ranking[j].i]++;
 people.forEach((p,i)=>goals.set(p.key,base[i]));return goals;
}
// v6.1: base goals are used for 1:1 compensation accounting; actual-targets are
// separate planning targets so redistributed shifts do not erase next-month credit.
// Soft target only: all hard eligibility/rest restrictions still take precedence.
function planTargets(m,pool,goals,staticAvailability,cap=Infinity,realistic=null){
 const people=m.staff[pool],n=m.tasks[pool].length;
 const credits=people.map(p=>Math.max(0,Number(p.carry||0)+Number(p.mealCredit||0)));
 const base=people.map(p=>Math.max(0,goals.get(p.key)||0));
 const target=base.map((b,i)=>Math.max(0,b-credits[i]));
 const slotCapacity=people.map(p=>Math.max(0,staticAvailability.get(p.key)||0));
 const capacity=slotCapacity.map((c,i)=>realistic?Math.min(c,realistic[i]):c);
 const eligible=people.map((p,i)=>i).filter(i=>slotCapacity[i]>0);
 let free=n-target.reduce((a,b)=>a+b,0);
 if(free<0)throw Error('整數配額出現不合理的總目標');
 for(let i=0;i<target.length;i++)if(target[i]>cap){free+=target[i]-cap;target[i]=cap;}
 const limit=i=>Math.min(capacity[i],cap);
 while(free>0){
  let candidates=eligible.filter(i=>target[i]<limit(i)&&credits[i]===0);
  if(!candidates.length)candidates=eligible.filter(i=>target[i]<limit(i));
  if(candidates.length){
   candidates.sort((a,b)=>{
    const wa=Math.max(.01,capacity[a]*people[a].weight),wb=Math.max(.01,capacity[b]*people[b].weight);
    return (target[a]-base[a])/wa-(target[b]-base[b])/wb||a-b;
   });
  }else{
   // 所有人都到上限仍排不下：由目前目標最少、仍有空檔的人依序多分一班（盡量分散，不集中在一人）
   candidates=eligible.filter(i=>target[i]<slotCapacity[i]);
   if(!candidates.length)break; // availability limitations: target is guidance, not fabricated capacity
   candidates.sort((a,b)=>target[a]-target[b]||a-b);
  }
  target[candidates[0]]++;free--;
 }
 return new Map(people.map((p,i)=>[p.key,target[i]]));
}
function calcActualTargets(m,pool,goals,staticAvailability){
 const plan=planTargets(m,pool,goals,staticAvailability);
 const people=m.staff[pool],n=m.tasks[pool].length;
 const eligibleCount=people.filter(p=>(staticAvailability.get(p.key)||0)>0).length;
 const cap=monthlyCap(pool,n,eligibleCount),avg=n/Math.max(1,eligibleCount);
 m.capInfo=m.capInfo||{};
 const highest=map=>Math.max(0,...map.values());
 if(!Number.isFinite(cap)||highest(plan)<=cap){m.capInfo[pool]={cap,avg,applied:false,over:[],before:highest(plan),after:highest(plan)};return plan;}
 // 轉移時用「實際能站的上限」估算，避免把班推給名義上可排、實際排不下的人
 const R=GUARD_SHIFT_RULES;
 const realistic=people.map(p=>{
  const D=new Set(m.tasks[pool].filter(t=>!staticReason(p,t)).map(t=>t.day)).size;
  return pool==='door'?D-Math.floor(D/(R.door.maxConsecutiveDays+1)):R.officer.minGapDays>1?Math.ceil(D/R.officer.minGapDays):D-Math.floor(D/(R.officer.maxConsecutiveDays+1));
 });
 const capped=planTargets(m,pool,goals,staticAvailability,cap,realistic);
 const over=people.filter(p=>capped.get(p.key)>cap).map(p=>p.id);
 m.capInfo[pool]={cap,avg,applied:true,over,before:highest(plan),after:highest(capped)};
 return capped;
}
function seeded(s){let n=s>>>0;return ()=>{n=(Math.imul(1664525,n)+1013904223)>>>0;return n/4294967296;};}

// #endregion
