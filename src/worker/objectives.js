
// 精算引擎使用的班與班規則參數。頁面每次呼叫精算時，都會把規則表（GUARD_SHIFT_RULES）隨資料傳入。
var __shiftRules={door:{maxConsecutiveDays:2,restHours:10,weekMaxShifts:4,twoDayMaxShifts:3},officer:{minGapDays:1,maxConsecutiveDays:3,weekMaxShifts:3,restHours:12},shared:{sameSlotWindowDays:2,sameSlotMonthMax:3,sundayStayGapWeeks:1,maxConsecutiveNights:2}};
function useShiftRules(r){if(r)__shiftRules=r;}
// 疲勞值上限（見 rules.js 的 GUARD_FATIGUE_DECAY）：frame.fatigue＝{cap:上限×200,decay:[…],byNum:{班序:負荷×2}}；person.fatigueHist＝[[絕對日,負荷×2],…]
var __fatigue=null;
function useFatigue(f){__fatigue=f&&f.cap?f:null;}
function fatigueLoads(person){const m=new Map();for(const [d,l] of person.fatigueHist||[])m.set(d,(m.get(d)||0)+l);return m;}
// 啟發式用：此人站 assigned（任務序）時，每個站班日的疲勞值都不超過上限
function fatigueOk(person,tasks,assigned){
 if(!__fatigue)return true;
 const {cap,decay,byNum}=__fatigue,load=fatigueLoads(person),days=new Set();
 for(const j of assigned){const t=tasks[j];load.set(t.day,(load.get(t.day)||0)+byNum[t.num]);days.add(t.day);}
 for(const d of days){let f=0;for(let k=0;k<decay.length;k++){const l=load.get(d-k);if(l)f+=l*decay[k];}if(f>cap)return false;}
 return true;
}
// 模型用：byDay＝Map(絕對日 → [[負荷×2, 變數],…])；works(日)＝這天有站班的條件：true（一定有站）、變數、或變數陣列（加總為 1 表示有站）、null（不檢查）
// 有站班的那天：Σ 負荷×比例 ≤ 上限；沒站班時用 M 放寬（M＝這條式子可能的最大值 − 上限）
function fatigueRows(person,byDay,works,add){
 if(!__fatigue)return;
 const {cap,decay}=__fatigue,hist=fatigueLoads(person);
 for(const d of byDay.keys()){
  const w=works(d);if(w==null)continue;
  const coef=new Map();let total=0,h=0;
  for(let k=0;k<decay.length;k++){
   h+=(hist.get(d-k)||0)*decay[k];
   for(const [l,v] of byDay.get(d-k)||[]){const c=l*decay[k];coef.set(v,(coef.get(v)||0)+c);total+=c;}
  }
  const M=total+h-cap;if(M<=0)continue;
  if(w!==true)for(const v of (Array.isArray(w)?w:[w]))coef.set(v,(coef.get(v)||0)+M);
  add([...coef].map(([v,c],i)=>(i?' + ':'')+c+' '+v).join('')+' <= '+(w===true?cap-h:cap+M-h));
 }
}
// 一鍵排班（draft）的確定性：求解器的工作量改用「單純形法迭代次數」計算（在求解器回呼時檢查，超過預算就中斷），
// 不看時鐘，所以同一份資料在快慢不同的裝置上得到相同結果。原本的時間上限放寬 DRAFT_SAFETY 倍，只當安全網；
// 真的被時間截斷時記為 __safetyHit（結果可能因裝置而異，畫面會註明）。「精算並證明最優」不受影響。
var __draft=false,__safetyHit=false,__stageSeconds=null;
const DRAFT_ITERS_PER_SECOND=1200,DRAFT_STAGE_SECONDS=180,DRAFT_SAFETY=6,SAFETY_SCALE=1;
// 主要階段（不設時間上限的整體求解）在一鍵排班時的工作量：缺班、同日多班、個人班數公平各 120 秒，其餘 15 秒（以桌機速度換算），
// 改用迭代次數計算，與裝置快慢無關。
function draftStage(seconds){__stageSeconds=seconds;}
function draftOptions(o){
 if(!__draft)return o;
 return {...o,time_limit:((o&&o.time_limit)||__stageSeconds||DRAFT_STAGE_SECONDS)*DRAFT_SAFETY*SAFETY_SCALE};
}
// 回傳 mipInterrupt 回呼：累計迭代次數超過預算就中斷（只有一鍵排班時才加）
function draftBudget(highs,o){
 if(!__draft)return {};
 const budget=((o&&o.time_limit)||__stageSeconds||DRAFT_STAGE_SECONDS)*DRAFT_ITERS_PER_SECOND;
 return {[highs.constants.callbackType.mipInterrupt](e){if(Number(e.data.mip_total_lp_iterations||0)>budget)e.interrupt();}};
}
function useDraftLimits(highs,draft){
 __draft=!!draft;__safetyHit=false;if(!__draft)return;
 const solve=highs.solve.bind(highs);
 highs.solve=(lp,o)=>{
  if(!/\n\s*(binary|bin|general|gen|integer|integers)\s*\n/i.test(lp)){
   const r=solve(lp,draftOptions(o));if(r.Status==='Time limit reached')__safetyHit=true;return r;
  }
  const model=highs.createModel({format:'lp',data:lp});
  try{
   model.options.set(draftOptions(o||{}));
   const r=model.run(draftBudget(highs,o)),S=highs.constants.modelStatus;
   if(r.modelStatus===S.timeLimit){__safetyHit=true;return {Status:'Time limit reached'};}
   if(r.modelStatus===S.infeasible)return {Status:'Infeasible'};
   if(r.modelStatus!==S.optimal)return {Status:'Interrupted'};
   const n=model.getDimensions().numCols,x=model.getSolution().colValue,Columns={};
   for(let i=0;i<n;i++)Columns[model.getColName(i)]={Primal:x[i]};
   return {Status:'Optimal',Columns,ObjectiveValue:model.getObjectiveValue()};
  }finally{model.dispose();}
 };
}
function workLimitError(){const e=Error('一鍵排班運算量已達上限');e.workLimit=true;return e;}
function stayRepeat(gap){const w=__shiftRules.shared.sundayStayGapWeeks;return gap>0&&gap%7===0&&gap<=7*w;}
function doorDayCap(){const D=__shiftRules.door;return Math.min(D.twoDayMaxShifts,Math.floor(22/(2+D.restHours))+1);}
// 任 7 天上限與同一時段每月上限。person.weekHist＝[[絕對日,班數],…]（前後月份）
function aggregateOn(pool){return !!(__fatigue||__shiftRules[pool].weekMaxShifts||__shiftRules.shared.sameSlotMonthMax);}
// 啟發式用：此人站 assigned（任務序）時是否符合疲勞值、任 7 天、同時段每月上限
function aggregateOk(pool,person,tasks,assigned){
 if(__fatigue&&!fatigueOk(person,tasks,assigned))return false;
 const WK=__shiftRules[pool].weekMaxShifts||0,SM=__shiftRules.shared.sameSlotMonthMax||0;
 if(SM){const c={};for(const j of assigned){const n=tasks[j].num;c[n]=(c[n]||0)+1;if(c[n]>SM)return false;}}
 if(WK){
  const cnt=new Map(person.weekHist||[]);for(const j of assigned){const d=tasks[j].day;cnt.set(d,(cnt.get(d)||0)+1);}
  for(const j of assigned){const d=tasks[j].day;for(let s0=d-6;s0<=d;s0++){let n=0;for(let k=s0;k<s0+7;k++)n+=cnt.get(k)||0;if(n>WK)return false;}}
 }
 return true;
}
// 模型用：entries＝[[絕對日,班序,變數],…]（此人在模型裡的所有班變數）
// prefix：給「某天站幾班」的輔助變數命名（同一模型內每人不同）；一天只有一個變數時直接用它
function aggregateRows(pool,person,entries,add,prefix){
 const WK=__shiftRules[pool].weekMaxShifts||0,SM=__shiftRules.shared.sameSlotMonthMax||0;
 if(SM){const by=new Map();for(const [,n,v] of entries){if(!by.has(n))by.set(n,[]);by.get(n).push(v);}
  for(const vs of by.values())if(vs.length>SM)add(vs.join(' + ')+' <= '+SM);}
 if(WK&&entries.length){
  const hist=new Map(person.weekHist||[]),byDay=new Map();
  for(const [d,,v] of entries){if(!byDay.has(d))byDay.set(d,[]);byDay.get(d).push(v);}
  const dayTerm=new Map(),size=new Map();
  for(const [d,vs] of byDay){
   if(vs.length===1){dayTerm.set(d,vs[0]);size.set(d,1);continue;}
   const w=prefix+'_'+d;add(w+' - '+vs.join(' - ')+' = 0');dayTerm.set(d,w);size.set(d,vs.length);
  }
  const ds=[...byDay.keys()],lo=Math.min(...ds)-6,hi=Math.max(...ds);
  for(let s0=lo;s0<=hi;s0++){
   const vs=[];let most=0,h=0;
   for(let k=s0;k<s0+7;k++){h+=hist.get(k)||0;if(dayTerm.has(k)){vs.push(dayTerm.get(k));most+=size.get(k);}}
   const cap=WK-h;if(most>cap)add(vs.join(' + ')+' <= '+Math.max(0,cap));
  }
 }
}
// 夜哨連續晚數：夜哨（22–06）歸到它開始的那一晚（22–24 算當天，00–06 算前一天）。person.nightHist＝前後月份已站夜哨的晚（絕對日數）。
function nightOf(t){return t.start>=22?t.day:t.day-1;}
function nightLimit(){return (__shiftRules.shared&&__shiftRules.shared.maxConsecutiveNights)||0;}
// 模型用：entries＝[[晚, 變數],…]。任意連續 K+1 晚中有夜哨的晚數 ≤ K。同一晚有多個變數時加一個「這晚有站」的 0/1 變數。
function nightWindows(entries,hist,add,declare,prefix){
 const K=nightLimit();if(!K||!entries.length)return;
 const by=new Map();for(const [n,v] of entries){if(!by.has(n))by.set(n,[]);by.get(n).push(v);}
 const H=new Set(hist||[]),flag=new Map();
 for(const [n,vs] of by){
  if(H.has(n))continue;
  if(vs.length===1){flag.set(n,vs[0]);continue;}
  const g=prefix+'_'+(n<0?'m'+(-n):n);declare(g);flag.set(n,g);for(const v of vs)add(g+' - '+v+' >= 0');
 }
 const ns=[...by.keys()],lo=Math.min(...ns)-K,hi=Math.max(...ns);
 for(let s=lo;s<=hi;s++){
  const vars=[];let used=0;
  for(let n=s;n<=s+K;n++){if(H.has(n))used++;else if(flag.has(n))vars.push(flag.get(n));}
  if(vars.length&&vars.length>K-used)add(vars.join(' + ')+' <= '+Math.max(0,K-used));
 }
}
// 啟發式互換用：nights＝此人目前各晚的夜哨數（Map，含前後月份），檢查拿掉 from、加上 to 之後是否超過
function nightMoveOk(nights,from,to){
 const K=nightLimit();if(!K||!to||!to.night)return true;
 const drop=from&&from.night?nightOf(from):null,on=n=>(nights.get(n)||0)-(n===drop?1:0)>0,n=nightOf(to);
 let a=0,b=0;while(on(n-1-a))a++;while(on(n+1+b))b++;
 return a+b+1<=K;
}
function nightCounts(person,tasks,assigned){
 const m=new Map();for(const n of person.nightHist||[])m.set(n,(m.get(n)||0)+1);
 for(const j of assigned)if(tasks[j].night){const n=nightOf(tasks[j]);m.set(n,(m.get(n)||0)+1);}
 return m;
}
function edgeHistory(person,days){
 const h=new Map();
 if(person.edgeBefore){person.edgeBefore.forEach((v,i)=>h.set(-1-i,v?1:0));person.edgeAfter.forEach((v,i)=>h.set(days+i,v?1:0));return h;}
 const mask=person.edgeMask||0;
 [[-2,mask&1],[-1,(mask>>1)&1],[days,(mask>>2)&1],[days+1,(mask>>3)&1]].forEach(([d,v])=>h.set(d,v));
 return h;
}
function doorObjectives(src, assignments) {
 const {tasks,people}=src;
 const stats=people.map(()=>({count:0,night:0,noon:0,hol:0,pts:0,days:new Set(),slots:new Map()}));
 let filled=0, nights=0, noons=0, hols=0, ptsTotal=0;
 assignments.forEach((p,j)=>{
  if(p==null||p<0)return;
  const w=stats[p],t=tasks[j];
  w.count++; w.days.add(t.day); filled++;
  if(src.points){w.pts+=src.points[j];ptsTotal+=src.points[j];}
  if(t.holiday){w.hol++; hols++;}
  if(t.night){w.night++; nights++;}
  if(t.noon){w.noon++; noons++;}
  if(t.night||t.noon)w.slots.set(t.num,(w.slots.get(t.num)||0)+1);
 });
 let extra=0, l1=0, pairs=0, harsh=0, holiday=0;
 for(const [p,w] of stats.entries()){
  extra+=w.count-w.days.size;
  holiday+=(filled*w.hol-hols*w.count)**2;
  l1+=Math.abs(w.count-people[p].goal);
  for(const d of w.days)if(w.days.has(d-1))pairs++;
  if(src.points)harsh+=10*(filled*w.pts-ptsTotal*w.count+filled*(people[p].burdenOffset||0))**2+40*(src.holidayWeight||0)*(filled*w.hol-hols*w.count)**2;
  else harsh+=10*(filled*w.night-nights*w.count)**2+7*(filled*w.noon-noons*w.count)**2;
  for(const n of w.slots.values())harsh+=6*filled**2*(n-1)**2;
 }
 return [tasks.length-filled,extra,l1,pairs,harsh/(10*(filled||1)**2),holiday/((filled||1)**2)];
}
function officerObjectives(src,assignments){
 const staff=src.people.map(()=>({count:0,night:0,noon:0,hours:0,hol:0,pts:0,slots:new Map(),days:new Set()}));
 let filled=0,nights=0,noons=0,hours=0,hols=0,ptsTotal=0;
 assignments.forEach((p,j)=>{
  if(p==null||p<0)return;
  const t=src.tasks[j],w=staff[p];
  filled++;w.count++;w.hours+=t.dur;hours+=t.dur;w.days.add(t.day);
  if(src.points){w.pts+=src.points[j];ptsTotal+=src.points[j];}
  if(t.holiday){hols++;w.hol++;}
  if(t.night){nights++;w.night++;}
  if(t.noon){noons++;w.noon++;}
  if(t.night||t.noon)w.slots.set(t.num,(w.slots.get(t.num)||0)+1);
 });
 let l1=0,cost=0,holiday=0,pairs=0;
 staff.forEach((w,p)=>{
  l1+=Math.abs(w.count-src.people[p].goal);
  for(const d of w.days)if(w.days.has(d-1))pairs++;
  holiday+=(filled*w.hol-hols*w.count)**2;
  if(src.points)cost+=50*(filled*w.pts-ptsTotal*w.count+filled*(src.people[p].burdenOffset||0))**2+200*(src.holidayWeight||0)*(filled*w.hol-hols*w.count)**2;
  else cost+=50*(filled*w.night-nights*w.count)**2+35*(filled*w.noon-noons*w.count)**2+(filled*w.hours-hours*w.count)**2;
  for(const n of w.slots.values())cost+=30*filled**2*(n-1)**2;
 });
 return [src.tasks.length-filled,l1,pairs,cost/(50*(filled||1)**2),holiday/((filled||1)**2)];
}

// 假日班公平的下界：每人總班數固定時，忽略日曆只看「每人最多可拿幾個假日班」，
// 可分離凸函數在總和限制下以貪婪法求得精確最小值。這是有效下界；目前班表若已達到，即證明最優。
function holidayLowerBound(src,counts,onePerDay){
 const {tasks,people}=src,F=counts.reduce((a,b)=>a+b,0),H=tasks.filter(t=>t.holiday).length;
 if(!F||!H)return 0;
 const caps=people.map((person,p)=>{
  const js=person.allowed.filter(j=>tasks[j].holiday);
  const n=onePerDay?new Set(js.map(j=>tasks[j].day)).size:js.length;
  return Math.min(counts[p],n);
 });
 if(caps.reduce((a,b)=>a+b,0)<H)return null;
 const h=people.map(()=>0),cost=(p,k)=>(F*k-H*counts[p])**2;
 for(let u=0;u<H;u++){
  let best=-1,delta=Infinity;
  for(let p=0;p<people.length;p++)if(h[p]<caps[p]){const d=cost(p,h[p]+1)-cost(p,h[p]);if(d<delta){delta=d;best=p;}}
  if(best<0)return null;h[best]++;
 }
 return h.reduce((s,k,p)=>s+cost(p,k),0)/(F*F);
}
function compareDoorObjectives(a,b){
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]<b[i]?-1:1;
 return 0;
}
