
'use strict';
// v6.8.1 · 唯讀檢查器的依賴由工作台傳入；兩套檢查各自判斷結果。
function createScheduleAudit({slots, weekday, dateText, forced, nightLimit}){
// v6.1: independent output-only audit. It never chooses a candidate or changes assignments.
// The checks below are intentionally written separately from staticReason()/conflict().
function independentScheduleAudit(model,solutions,pins={},previousSundayRule=false,previousTwoDayRule=false){
 const out=[],add=m=>{if(out.length<100)out.push(m);};
 if(!model||!solutions?.door||!solutions?.officer){add('班表資料不完整');return out;}
 const actualNames={door:'大門',officer:'安官'};
 const wday=d=>new Date(d*86400000).getUTCDay();
 const exceptions=()=>(typeof forced==='function'&&forced())||{};
 for(const pool of ['door','officer']){
  const shifts=solutions[pool].tasks||[],rows=slots[pool],people=model.staff[pool]||[],map=new Map(people.map(p=>[p.key,p]));
  const got=new Set(),assignments=new Map(people.map(p=>[p.key,[...(p.history||[])]]));
  let missed=0;
  if(shifts.length!==model.month.days*rows.length)add(actualNames[pool]+' 班次總數不符');
  for(const t of shifts){
   if(got.has(t.key))add('重複班次：'+t.key);got.add(t.key);
   const template=rows.find(row=>row.num===t.num);
   if(!template||t.pool!==pool||t.day<model.month.first||t.day>model.month.last||t.start!==template.start||t.end!==template.end||t.key!==`${pool}:${t.day}:${t.num}`)add('不合法的班次定義：'+t.key);
   const p=solutions[pool].res.get(t.key);
   if(!p){missed++;continue;}
   if(map.get(p.key)!==p){add('人員身分或勤務類別不符：'+t.key);continue;}
   assignments.get(p.key).push(t);
   // 強制補人（例外）的那一班不檢查休假、勤務資格等個人限制
   const waivedHere=exceptions()[t.key]&&exceptions()[t.key].id===p.id;
   if(!waivedHere)for(const e of (p.events||[])){
    const d=t.day,anchor={S:e.start,E:e.end};
    let blocked=false;
    for(const rule of (GUARD_EVENT_RULES[e.type]||[])){
     if(rule.pool&&rule.pool!==pool)continue;
     // 永久的勤務資格限制以 ±999999 天表示，因此用區間比較，不逐日列舉
     if(d<anchor[rule.r[0]]+rule.r[1]||d>anchor[rule.r[2]]+rule.r[3])continue;
     if(rule.weekend&&!(wday(d)===0||wday(d)===6||(rule.holiday&&t.holiday)))continue;
     if(rule.slots==='night'&&!(t.start<6||t.start>=22))continue;
     if(rule.slots==='eve'&&!(t.start>=22))continue;
     if(rule.hours){const [from,to]=rule.hours;if(t.start>=to||t.start+t.dur<=from)continue;}
     // 限排：星期與時段都符合才可排（班要整段落在時段內）
     if(rule.only&&e.days.indexOf(wday(d))>=0&&e.hours[0]<=t.start&&t.start+t.dur<=e.hours[1])continue;
     if(rule.slots==='noon'&&t.start!==12)continue;
     if(rule.slots==='early'&&t.start>=(pool==='door'?8:6))continue;
     blocked=true;break;
    }
    if(blocked)add(actualNames[pool]+' '+dateText(d)+' '+p.id+' 不符合'+e.type+'禁排');
   }
   if(!waivedHere&&p.inactiveFrom!==null&&p.inactiveFrom!==undefined&&t.day>=p.inactiveFrom)add(actualNames[pool]+' '+p.id+' 離單位生效日後仍被排班');
   if(!waivedHere&&p.kitchen)add(actualNames[pool]+' '+p.id+' 是固定伙房人員');
  }
  if(missed!==solutions[pool].missing)add(actualNames[pool]+' 缺班計數和實際班表不一致');
  const statRows=new Map((solutions[pool].stats||[]).map(st=>[st.p.key,st]));
  for(const [pkey,all] of assignments){
   const p=map.get(pkey),current=all.filter(t=>!t.hist),sum=current.reduce((n,t)=>n+t.dur,0),s=statRows.get(pkey);
   if(!s||s.count!==current.length||s.hours!==sum)add(actualNames[pool]+' '+p.id+' 個人班數或時數統計不一致');
   // 例外補人：核准的例外班只和核准的配對班互相豁免。分組檢查：①拿掉所有例外班；②每個例外班配上此人「非核准配對」的其他班。
   const approved=exceptions(),excepted=current.filter(t=>approved[t.key]&&approved[t.key].id===p.id);
   if(!excepted.length){personRules(p,all);continue;}
   personRules(p,all.filter(t=>excepted.indexOf(t)<0));
   for(const x of excepted){
    const allowedPair=approved[x.key].partners||[];
    personRules(p,all.filter(t=>t===x||(excepted.indexOf(t)<0&&allowedPair.indexOf(t.key)<0)));
   }
  }
  function personRules(p,all){
   const dayGroups=new Map();for(const t of all){if(!dayGroups.has(t.day))dayGroups.set(t.day,[]);dayGroups.get(t.day).push(t);}
   for(const [day,group] of dayGroups){
    
    const prior=dayGroups.get(day-1),RD=GUARD_SHIFT_RULES.door;
    if(pool==='door'&&!previousTwoDayRule&&prior&&group.length+prior.length>RD.twoDayMaxShifts&&
       (group.some(t=>!t.hist)||prior.some(t=>!t.hist)))add(p.id+' '+dateText(day-1)+' ～ '+dateText(day)+' 大門兩日合計超過三班');
    if(pool==='door'){if(Array.from({length:RD.maxConsecutiveDays},(_,k)=>day-k-1).every(x=>dayGroups.has(x)))add(dateText(day)+' '+p.id+' 大門連續'+guardNumeral(RD.maxConsecutiveDays+1)+'天站哨');}
    if(pool==='officer'&&group.length>1)add(dateText(day)+' '+p.id+' 安官同日多班');
    if(pool==='officer'&&GUARD_SHIFT_RULES.officer.minGapDays<=1){const KO=GUARD_SHIFT_RULES.officer.maxConsecutiveDays,span=Array.from({length:KO},(_,k)=>day-k-1);
     if(span.every(x=>dayGroups.has(x))&&[day,...span].some(x=>dayGroups.get(x).some(t=>!t.hist)))add(dateText(day)+' '+p.id+' 安官連續'+guardNumeral(KO+1)+'天站哨');}
    if(pool==='door'){
     const ordered=group.slice().sort((a,b)=>a.start-b.start);
     for(let k=1;k<ordered.length;k++)if(ordered[k].start-ordered[k-1].end<RD.restHours)add(dateText(day)+' '+p.id+' 兩班休息少於'+RD.restHours+'小時');
    }
   }
   // 任 7 天內最多幾班：以每個本月站班日為終點或起點的 7 天視窗逐一數
   const WK=GUARD_SHIFT_RULES[pool].weekMaxShifts;
   if(WK){
    const days=all.map(t=>t.day);
    for(const t of all){if(t.hist)continue;
     for(let first=t.day-6;first<=t.day;first++){const n=days.filter(d=>d>=first&&d<first+7).length;if(n>WK){add(p.id+' '+dateText(first)+' 起 7 天內 '+n+' 班，超過 '+WK+' 班');break;}}}
   }
   // 同一時段每月最多幾次（只算本月）
   const SM=GUARD_SHIFT_RULES.shared.sameSlotMonthMax;
   if(SM){const per={};for(const t of all)if(!t.hist)per[t.num]=(per[t.num]||0)+1;for(const k in per)if(per[k]>SM)add(p.id+' 第 '+k+' 班本月站 '+per[k]+' 次，超過 '+SM+' 次');}
   // 夜哨連續晚數：把夜哨換算成「第幾晚」（22 時起算當晚，06 時前算前一晚），找連續的晚
   const maxNights=typeof nightLimit==='function'?nightLimit():(GUARD_SHIFT_RULES.shared.maxConsecutiveNights||0);
   if(maxNights){
    const nights=new Map();
    for(const t of all)if(t.start>=22||t.start<6){const n=t.start>=22?t.day:t.day-1;if(!nights.has(n))nights.set(n,[]);nights.get(n).push(t);}
    for(const n of nights.keys()){
     if(nights.has(n-1))continue;
     let end=n;while(nights.has(end+1))end++;
     const run=[];for(let k=n;k<=end;k++)run.push(...nights.get(k));
     if(end-n+1>maxNights&&run.some(t=>!t.hist))add(dateText(n)+' '+p.id+' 夜哨連續'+guardNumeral(end-n+1)+'晚');
    }
   }
   // 疲勞值上限：每個本月站班日，把當天與前 7 天的班依天數打折加總（整數 ×200）
   const fcap=GUARD_SHIFT_RULES[pool].fatigueCap;
   if(fcap!=null){
    const limit=Math.round(fcap*200),checked=new Set();
    for(const t of all){
     if(t.hist||checked.has(t.day))continue;checked.add(t.day);
     let total=0;
     for(const u of all){const age=t.day-u.day;if(age>=0&&age<GUARD_FATIGUE_DECAY.length)total+=Math.round(2*(GUARD_FAIRNESS.points[pool][u.num-1]||1))*GUARD_FATIGUE_DECAY[age];}
     if(total>limit)add(dateText(t.day)+' '+p.id+' 疲勞值 '+(total/200)+' 超過上限 '+fcap);
    }
   }
   for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){
    const a=all[i],b=all[j];
    const delta=Math.abs(a.day-b.day);
    if(delta>0&&delta<GUARD_SHIFT_RULES.officer.minGapDays && pool==='officer')add(p.id+' 安官相鄰日期站哨');
    if(delta===1 && pool==='officer' && GUARD_SHIFT_RULES.officer.minGapDays<=1){
     const [early,late]=a.day<b.day?[a,b]:[b,a];
     if(24+late.start-early.end<GUARD_SHIFT_RULES.officer.restHours)add(p.id+' 安官跨日休息少於'+GUARD_SHIFT_RULES.officer.restHours+'小時');
    }
    if(delta===1 && pool==='door'){
     const [early,late]=a.day<b.day?[a,b]:[b,a];
     if(24+late.start-early.end<GUARD_SHIFT_RULES.door.restHours)add(p.id+' 大門跨日休息少於'+GUARD_SHIFT_RULES.door.restHours+'小時');
    }
    if(delta<=GUARD_SHIFT_RULES.shared.sameSlotWindowDays&&a.num===b.num)add(p.id+' 兩日內同時段重複');
    const isStay=t=>wday(t.day)===0&&(t.pool==='door'?t.start>=6&&t.end<=(previousSundayRule?20:22):t.start===18);
    if(delta>0&&delta%7===0&&delta<=7*GUARD_SHIFT_RULES.shared.sundayStayGapWeeks&&(!a.hist||!b.hist)&&isStay(a)&&isStay(b))add(p.id+' 連續週日留守');
   }
  }
  for(const t of shifts){
   const pin=pins[t.key];if(pin!==undefined&&solutions[pool].res.get(t.key)?.id!==pin)add('人工固定班次遭變動：'+t.key);
  }
 }
 return [...new Set(out)];
}
 return Object.freeze({independentScheduleAudit});
}
