// #region 介面事件、人員與日曆
function initUX(){
 for(const el of document.querySelectorAll('[data-step]'))el.onclick=()=>showStep(el.dataset.step);
 for(const el of document.querySelectorAll('[data-next]'))el.onclick=()=>showStep(el.dataset.next);
 $('door').addEventListener('input',()=>{refreshUX();invalidateResult();});$('officer').addEventListener('input',()=>{refreshUX();invalidateResult();});
 $('month').addEventListener('change',()=>{refreshUX();invalidateResult();});
 for(const id of recordIds)$(id).addEventListener('input',()=>{refreshUX();if(id===currentCat)renderRecords();invalidateResult();});
 $('historyPool').addEventListener('change',()=>{$('personFilter').value='';slotPicker();refreshPersonOptions();});$('personFilter').addEventListener('input',refreshPersonOptions);
 $('recordForm').addEventListener('submit',submitRecord);
 $('restrictionType').addEventListener('change',()=>$('onlyField').classList.toggle('hidden',$('restrictionType').value!=='限排'));
 setOnlyFields({days:[],hours:[12,18]});
 $('lookupQuery').addEventListener('input',renderLookupMatches);
 $('personShareCopy').onclick=copyPersonShare;$('personShareSend').onclick=sendPersonShare;$('personShareSend').hidden=!navigator.share;
 $('lookupQuery').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const b=$('lookupMatches').querySelector('[data-lookup]');if(b&&$('lookupMatches').querySelectorAll('[data-lookup]').length===1)b.click();}});
 $('cancelEdit').onclick=resetRecord;
 $('bulkImportButton').onclick=()=>{$('importFile').dataset.target=currentCat;$('importFile').click();};
 document.querySelectorAll('[data-file-target]').forEach(b=>b.onclick=()=>{$('importFile').dataset.target=b.dataset.fileTarget;$('importFile').click();});
 $('importFile').addEventListener('change',async e=>{const f=e.target.files?.[0];if(!f)return;try{await importCSV(e.target.dataset.target,f);}catch(err){alert('讀檔失敗：'+err.message);}e.target.value='';});
 $('holidayOverrides').addEventListener('input',()=>{invalidateResult();refreshUX();});
 $('ruleSettings').addEventListener('input',()=>{applyRuleSettings($('ruleSettings').value);renderRuleSettings();invalidateResult();refreshUX();});
 $('ruleSettingsReset').onclick=()=>{if(isLocked()||!$('ruleSettings').value)return;if(!confirm('把本月排班規則全部恢復預設？'))return;$('ruleSettings').value='';$('ruleSettings').dispatchEvent(new Event('input',{bubbles:true}));};
 renderRuleSettings();
 $('yearReviewed').addEventListener('change',saveYearReviewApproval);
 $('checkData').onclick=reviewInputs;$('reviewClearPins').onclick=()=>{if(!allowScheduleChange())return;pinnedShifts={};if(appStore.months[activeMonth])appStore.months[activeMonth].pins={};saveAutoNow();reviewInputs();setStatus('✅ 已解除本月人工固定。既有班表仍保留，但重新排班時可自由調整。');};
 $('demo').onclick=()=>{if(Object.values(appStore.months).some(v=>v?.schedule)){alert('目前已有保存的月班表。為保護你的資料，不能直接載入示範內容。請先備份，改在全新工作環境試用。');return;}if(ids.some(id=>id!=='month'&&$(id).value.trim())&&!confirm('示範資料會取代目前尚未排班的名冊與勤務紀錄。確定嗎？'))return;pinnedShifts={};loadDemoData();rosterDisplay();$('personStatus').textContent='已載入測試人員，可以試著登記休假、按「排班」。';};
 $('filterDate').addEventListener('change',()=>showScheduleDate($('filterDate').value));$('filterText').addEventListener('input',render);
 $('clearFilter').onclick=()=>{$('filterText').value='';missingOnly=false;render();};
 const origRestore=$('restore').onchange;
 $('restore').onchange=async e=>{await origRestore(e);refreshUX();renderRecordEditor();rosterDisplay();};
 refreshUX();renderRecordEditor();showStep('setup');
}

// ---------- 簡單操作層：單人新增、逐日班表、人工指定 ----------
let editingPerson=null,assignKey=null,allMissingMode=false;
function getRosterRows(pool){return $(pool).value.split(/\r?\n/).map((raw,i)=>({i,raw,fields:csvFields(raw)})).filter(x=>x.raw.trim()&&!x.raw.trim().startsWith('#')&&!skipHeader(x)).map(row=>({...row,normalized:normalizeRosterFields(row.fields,pool)}));}
// 單人編輯時只提供該勤務類別的級職；整批匯入的既有級職不會被悄悄更動。
function updateRankChoices(selectedRank=''){
 const pool=$('personPool').value,options=selectableRanks[pool]||[];
 const old=selectedRank||'';
 $('personRank').innerHTML='<option value="">請選擇級職</option>'+options.map(r=>`<option value="${r}">${r}</option>`).join('');
 if(old&&!options.includes(old)&&editingPerson){
  const option=document.createElement('option');option.value=old;option.textContent='原資料：'+old+'（保留／建議更正）';$('personRank').appendChild(option);
 }
 $('personRank').value=old;
 $('personRankHelp').textContent=pool==='officer'?'安全士官：上士／中士／下士':'大門衛哨：上兵／一兵／二兵';
}
function sortRosterRows(rows,pool){
 const ranks=selectableRanks[pool];
 return rows.slice().sort((a,b)=>{
  const ra=a.normalized.rank,rb=b.normalized.rank;
  const ai=ranks.indexOf(ra),bi=ranks.indexOf(rb);
  return (ai<0?ranks.length:ai)-(bi<0?ranks.length:bi)||a.i-b.i;
 });
}
function rosterDisplay(){
 try{window.updatePwaHint?.();}catch(_){}
 for(const pool of ['door','officer']){
  const query=($('rosterSearch')?.value||'').trim().toLowerCase();
  const rows=sortRosterRows(getRosterRows(pool).filter(r=>!query||r.fields.some(f=>String(f).toLowerCase().includes(query))),pool),list=$(pool+'List');
  if(query)$(pool+'RosterGroup').open=rows.length>0;
  let lastRank=null,html='';
  for(const r of rows){
   const {id,rank,name}=r.normalized,group=selectableRanks[pool].includes(rank)?rank:'其他／未分類';
   if(group!==lastRank){const count=rows.filter(z=>(selectableRanks[pool].includes(z.normalized.rank)?z.normalized.rank:'其他／未分類')===group).length;
    html+=`<div class="person-rank-heading">${esc(group)}<span>${count} 人</span></div>`;lastRank=group;
   }
   const inactive=appStore.lifecycle?.[lifecycleKey(pool,id)];
   html+=`<div class="personrow"><div><span class="who">${esc(name||'(未填姓名)')}</span>${inactive?`<span class="leave-tag">${esc(inactive)} 起停用</span>`:''}<span class="sub">${esc(rank||'未填級職')} · ${esc(id)}</span></div><div class="person-actions"><button type="button" data-editperson="${pool}:${r.i}">修改</button><button type="button" data-statusperson="${pool}:${r.i}">${inactive?'恢復':'離單位'}</button><button type="button" data-delperson="${pool}:${r.i}" class="danger">刪除</button></div></div>`;
  }
  list.innerHTML=rows.length?html:'<div class="empty-state">'+(query?'查無符合的人員。':'尚無人員。')+'</div>';
  list.querySelectorAll('[data-editperson]').forEach(b=>b.onclick=()=>{
   const [p,i]=b.dataset.editperson.split(':');const f=csvFields($(p).value.split(/\r?\n/)[Number(i)]);
   editingPerson={pool:p,index:Number(i),id:f[0]};$('personPool').value=p;$('personPool').disabled=true;
   const person=normalizeRosterFields(f,p);$('personName').value=person.name;updateRankChoices(person.rank);$('personSex').value=person.sex;
   $('personSave').textContent='儲存人員修改';$('personCancel').style.display='';$('personStatus').textContent='正在修改 '+f[0];showStep('setup');$('personName').focus();
  });
  list.querySelectorAll('[data-statusperson]').forEach(b=>b.onclick=()=>openLifecycleEditor(b.dataset.statusperson));
  list.querySelectorAll('[data-delperson]').forEach(b=>b.onclick=()=>{
   const [p,i]=b.dataset.delperson.split(':');const f=csvFields($(p).value.split(/\r?\n/)[Number(i)]);
   const person=normalizeRosterFields(f,p),name=person.name,personId=person.id;
   if([...rosterPersons('door'),...rosterPersons('officer')].filter(person=>person.id===personId).length>1){$('personStatus').textContent='⚠ 名冊有重複人員編號 '+personId+'；為避免誤刪他人勤務，請先到進階名冊修正編號。';return;}
   const referenced=Object.entries(appStore.months).filter(([month,item])=>(item?.schedule?.[p]||[]).some(e=>e[2]===personId)||Object.values(item?.pins||{}).includes(personId)).map(([m])=>m);
   if(referenced.length){$('personStatus').textContent=`⚠ ${name} 已有歷史班表（${referenced.slice(0,4).join('、')}）。不能刪除身分；請點「離單位」設定生效日。`;return;}
   if([...rosterPersons('door'),...rosterPersons('officer')].filter(person=>person.name===name).length>1){$('personStatus').textContent='⚠ 有重複姓名，無法安全清理姓名形式的勤務紀錄；請先修正資料。';return;}
   const snapshot=beforeDelete();let removed=0;
   // 連帶移除本人勤務紀錄，避免留下找不到名冊人員的失效資料。
   for(const id of recordIds){const rawLines=$(id).value.split(/\r?\n/),targetCol=id==='history'?3:0;
    const kept=rawLines.filter(line=>{const fields=csvFields(line),key=fields[targetCol];
     if(key===personId||key===name){removed++;return false;}return true;});
    if(kept.length!==rawLines.length)$(id).value=kept.join('\n');
   }
   let a=$(p).value.split(/\r?\n/);a.splice(Number(i),1);$(p).value=a.join('\n');
   if(appStore.lifecycle)delete appStore.lifecycle[lifecycleKey(p,personId)];
   cancelPersonEdit();invalidateResult();refreshUX();rosterDisplay();saveAutoNow();
   offerUndo(snapshot,`已刪除 ${name}${removed?'（連同 '+removed+' 筆勤務紀錄）':''}`);
   $('personStatus').textContent='✅ 已刪除 '+name+'；15 秒內可按下方撤銷。';
  });
 }
}
let lifecycleEditing=null;
function openLifecycleEditor(ref){
 const [pool,index]=ref.split(':'),f=csvFields($(pool).value.split(/\r?\n/)[Number(index)]);
 const p=normalizeRosterFields(f,pool);if(!p.id)return;
 const key=lifecycleKey(pool,p.id),current=appStore.lifecycle?.[key]||'';
 if(current){
  // Reactivating is a visible user action, but never bypasses a sealed month.
  if(Object.entries(appStore.months).some(([month,item])=>item.locked&&month+'-31'>=current)){
   $('personStatus').textContent='🔒 有封存月份涉及此人的停用日期。請先解除相關月份封存，才能恢復輪值。';return;
  }
  delete appStore.lifecycle[key];invalidateResult();refreshUX();rosterDisplay();renderRecordEditor();saveAutoNow();
  $('personStatus').textContent=`✅ ${p.name} 已恢復輪值資格；已排月份請重新核對。`;
  return;
 }
 lifecycleEditing={pool,id:p.id,name:p.name};
 $('lifecyclePersonName').textContent=`${p.rank||''} ${p.name}（${p.id}）｜設定離單位`;
 const now=new Date();$('lifecycleDate').value=[now.getFullYear(),pad(now.getMonth()+1),pad(now.getDate())].join('-');
 $('lifecycleNotice').textContent='停用生效日以前的班次與歷史資料都保留。';
 $('lifecyclePanel').classList.remove('hidden');$('lifecyclePanel').scrollIntoView({block:'nearest',behavior:'smooth'});
}
function saveLifecycle(){
 if(!lifecycleEditing)return;
 const iso=$('lifecycleDate').value;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||dateDisplaySafe(iso)!==iso){$('lifecycleNotice').textContent='請選擇有效的生效日期';return;}
 const {pool,id,name}=lifecycleEditing,key=lifecycleKey(pool,id);
 const locked=Object.entries(appStore.months).filter(([month,item])=>item.locked&&month+'-31'>=iso).map(([month])=>month);
 if(locked.length){$('lifecycleNotice').textContent='⛔ 封存月份受影響：'+locked.join('、')+'。請先解封與核對，不能直接改動已封存月份的輪值資格。';return;}
 appStore.lifecycle=appStore.lifecycle||{};appStore.lifecycle[key]=iso;
 const impacted=Object.entries(appStore.months).filter(([month,item])=>(item?.schedule?.[pool]||[]).some(row=>row[2]===id&&dateText(row[0])>=iso)).map(([month])=>month);
 lifecycleEditing=null;$('lifecyclePanel').classList.add('hidden');
 invalidateResult();refreshUX();rosterDisplay();renderRecordEditor();saveAutoNow();
 $('personStatus').textContent=`✅ ${name} 自 ${iso} 起不參與排班。${impacted.length?'⚠ '+impacted.join('、')+' 的既有班表含停用後班次，必須重新排班驗證。':'歷史班表保留。'}`;
}
$('lifecycleSave').onclick=saveLifecycle;
$('lifecycleCancel').onclick=()=>{lifecycleEditing=null;$('lifecyclePanel').classList.add('hidden');};
function cancelPersonEdit(){editingPerson=null;$('personForm').reset();$('personPool').disabled=false;updateRankChoices();$('personSave').textContent='＋ 加入名冊';$('personCancel').style.display='none';}
function migrateLegacyNameRecords(name,id){
 let changed=0;
 for(const rid of recordIds){
  const col=rid==='history'?3:0;
  const updated=$(rid).value.split(/\r?\n/).map(row=>{
   if(!row.trim()||row.trim().startsWith('#'))return row;
   const f=csvFields(row);if(f[col]!==name)return row;
   f[col]=id;changed++;return f.join('\t');
  });
  $(rid).value=updated.join('\n');
 }
 return changed;
}
function submitPerson(ev){ev.preventDefault();const name=$('personName').value.trim(),pool=$('personPool').value,rank=$('personRank').value.trim(),sex=$('personSex').value;
 if(!name){$('personStatus').textContent='請輸入姓名';return;}
 if(!rank){$('personStatus').textContent='請先選擇級職';return;}
 if(!selectableRanks[pool].includes(rank)&&!(editingPerson&&rank===csvFields($(editingPerson.pool).value.split(/\r?\n/)[editingPerson.index])[1])){$('personStatus').textContent='請選擇符合勤務種類的級職';return;}
 if(/[\t\r\n,，;]/.test(name)||/[\t\r\n,，;]/.test(rank)){$('personStatus').textContent='姓名或級職不能含逗號、分號或換行';return;}
 const others=[...rosterPersons('door'),...rosterPersons('officer')];
let id;
 if(editingPerson){
  id=editingPerson.id;let arr=$(editingPerson.pool).value.split(/\r?\n/);
  const oldFields=csvFields(arr[editingPerson.index]),oldName=normalizeRosterFields(oldFields,editingPerson.pool).name;
   if(oldName!==name){
    const dup=others.filter(p=>p.name===oldName);
    if(dup.length>1){$('personStatus').textContent='⚠ 原姓名不唯一。請先把姓名形式的勤務紀錄改成人員編號，再修改姓名。';return;}
    migrateLegacyNameRecords(oldName,id);
   }
  arr[editingPerson.index]=[id,rank,name,sex].join('\t');$(editingPerson.pool).value=arr.join('\n');
 }
  else{
   const same=others.filter(p=>p.name===name);
   if(same.length){
    // 名字重複可共存，但舊資料如果用姓名指人，必須先安全轉成唯一編號。
    const linked=recordIds.some(rid=>$(rid).value.split(/\r?\n/).some(row=>{if(!row.trim()||row.trim().startsWith('#'))return false;const f=csvFields(row);return f[rid==='history'?3:0]===name;}));
    if(linked&&same.length!==1){$('personStatus').textContent='⚠ 舊勤務紀錄使用了重複姓名，請先改成編號再新增同名人員。';return;}
    if(linked)migrateLegacyNameRecords(name,same[0].id);
   }
   ensureNextIds();const prefix=pool==='door'?'H':'P',occupied=new Set(others.map(p=>p.id));let n=appStore.nextIds[pool];while(occupied.has(prefix+String(n).padStart(3,'0')))n++;id=prefix+String(n).padStart(3,'0');appStore.nextIds[pool]=n+1;$(pool).value+=($(pool).value.trim()?'\n':'')+[id,rank,name,sex].join('\t');
  }
 const wasEditing=!!editingPerson,action=wasEditing?'已更新':'已新增';cancelPersonEdit();if(!wasEditing){$('personPool').value=pool;updateRankChoices(rank);$('personName').focus();}refreshUX();rosterDisplay();invalidateResult();saveAutoNow();$('personStatus').textContent=`✅ ${action} ${name}（${id}）`;
}
function initialViewDate(month){
 const now=new Date(),local=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
 return local>=dateText(month.first)&&local<=dateText(month.last)?local:dateText(month.first);
}
function showScheduleDate(value,showMissing=false){
 if(!last)return;
 assignKey=null;$('assignPanel').classList.add('hidden');
 $('filterDate').value=value;allMissingMode=showMissing;
 renderEasyDayView();
}
function localToday(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function moveScheduleDate(offset){
 if(!last)return;
 const month=last.m.month,current=parseDate($('filterDate').value,month)??month.first;
 showScheduleDate(dateText(Math.max(month.first,Math.min(month.last,current+offset))));
}
function renderEasyDayView(){
 if(!last)return;
 const mo=last.m.month,sol=last.solutions[currentPool];
 $('uxJumpMissing').textContent=allMissingMode?'返回每日班表':'本月缺 '+sol.missing+' 班';
 $('uxJumpMissing').setAttribute('aria-pressed',String(allMissingMode));
 const proof=precisionSnapshots[currentPool];
 const verified=proof&&proof.month===activeMonth&&proof.inputs===currentInputSig()&&proof.pins===textSig(pinnedShifts)&&proof.signature===precisionPoolSignature(last.solutions,currentPool)?proof.proven||0:0;
 const extra=currentPool==='door'?dailyLoadStats(sol).extra:0,notes=[];
 const excepted=forcedCount(sol);
 if(excepted)notes.push((verified>=1?'已證明在目前規則與固定班次下最少缺 '+(sol.missing+excepted)+' 班；':'')+'其中 '+excepted+' 班已強制補人（例外）'+(sol.missing?'，仍缺 '+sol.missing+' 班。':'。'));
 else if(sol.missing)notes.push(verified>=1?'已證明在目前規則與固定班次下最少缺 '+sol.missing+' 班。':'目前缺 '+sol.missing+' 班，本次尚未證明最少缺班數。');
 if(extra)notes.push('同日額外 '+extra+' 班，'+(verified>=2?'已證明在相同填班數下最少。':'本次尚未證明最少額外班數。'));
 $('coverageNote').textContent=notes.join(' ');$('coverageNote').hidden=!notes.length;
 try{renderQualitySummary();}catch(_){}
 let chosen=$('filterDate').value||dateText(mo.first);if(chosen<dateText(mo.first)||chosen>dateText(mo.last))chosen=dateText(mo.first);
 $('filterDate').min=dateText(mo.first);$('filterDate').max=dateText(mo.last);
 const selectedDay=parseDate(chosen,mo);
 const items=sol.tasks.filter(t=>allMissingMode?!sol.res.get(t.key):t.day===selectedDay)
  .sort((a,b)=>a.day-b.day||a.num-b.num);
 
 $('filterDate').value=chosen;
 const d=allMissingMode?'本月所有缺班':`${chosen}（星期${weekday(selectedDay)}）`;
 $('dayTitle').textContent=d+' · '+items.length+' 班';

 $('prevDay').disabled=allMissingMode||chosen<=dateText(mo.first);$('nextDay').disabled=allMissingMode||chosen>=dateText(mo.last);
 {const today=localToday();$('todayDay').hidden=allMissingMode||today<dateText(mo.first)||today>dateText(mo.last)||today===chosen;}
 $('daySchedule').innerHTML=items.length?items.map(t=>{
   const p=sol.res.get(t.key),{check,note}=sol.verified.get(t.key);
   return `<div class="shift-card ${check==='缺班'?'miss':check==='違規'?'bad':check==='例外'?'forced':''} ${Object.prototype.hasOwnProperty.call(pinnedShifts,t.key)?'pinned':''} ${t.start>=22||t.start<6?'is-night':'is-day'}"><div class="shift-time">${allMissingMode?'<span class="shift-date">'+esc(dateText(t.day).slice(5))+'</span>':''}<b>${esc(shiftClock(t))}</b><small>第 ${t.num} 班・${t.dur} 小時</small></div><div class="shift-name">${p?esc(p.name):'⚠ 尚未排人'}${check==='例外'?'<span class="forced-tag">例外</span>':''}<small>${p?esc(check==='例外'?note:(p.rank||'已安排')):(note?esc(note):'無可用人選或尚未找到可行排法')}</small></div><button type="button" data-assign="${esc(t.key)}" ${isLocked()?'disabled title="本月已封存，請先解除封存"':''}>${p?'調整':'補人'}</button>${check==='缺班'?missingWhy(currentPool,t):''}</div>`;
 }).join(''):`<div class="day-empty">${allMissingMode?'這個月沒有缺班。':'這天沒有可顯示的班次。'}</div>`;
 $('daySchedule').querySelectorAll('[data-assign]').forEach(b=>b.onclick=()=>openAssign(b.dataset.assign));renderMonthCalendar();
}
function renderMonthCalendar(){
 if(!last)return;
 const m=last.m.month,chosen=$('filterDate').value,rows={},sol=last.solutions[currentPool];
 for(const t of sol.tasks){
  const day=dateText(t.day);if(!rows[day])rows[day]={missing:0,invalid:0,holiday:t.holiday};
  const v=sol.verified.get(t.key);
  if(v?.check==='缺班')rows[day].missing++;
  if(v?.check==='違規')rows[day].invalid++;
 }
 const day0=new Date(m.first*86400000).getUTCDay();
 let html='日一二三四五六'.split('').map(c=>`<div class="calendar-week">${c}</div>`).join('');
 for(let x=0;x<day0;x++)html+='<div class="calendar-spacer"></div>';
 for(let d=1;d<=m.days;d++){
  const date=dateText(m.first+d-1),v=rows[date]||{missing:0,invalid:0};
  const holiday=rows[date]?.holiday;
  const cls=v.invalid?'cal-bad':v.missing?'cal-warn':'cal-good';
  html+=`<button type="button" data-cal-date="${date}" class="calendar-day ${cls} ${chosen===date?'selected':''}" aria-label="${date}${holiday?' 假期':''}，缺班 ${v.missing} 班"><b>${d}${holiday?'假':''}</b><small>${v.invalid?v.invalid+' 違規':v.missing?v.missing+' 缺':'✓'}</small></button>`;
 }
 $('monthCalendar').innerHTML=html;
 $('monthCalendar').querySelectorAll('[data-cal-date]').forEach(b=>b.onclick=()=>{
  showScheduleDate(b.dataset.calDate);
 });
}
function occupiedExcept(sol,p,target){return [...p.history,...sol.tasks.filter(t=>t.key!==target.key&&sol.res.get(t.key)?.key===p.key)];}
function openAssign(key){if(!allowFreshEdit())return;if(!last)return;const pool=key.split(':')[0],sol=last.solutions[pool],t=sol.tasks.find(x=>x.key===key);if(!t)return;
 currentPool=pool;assignKey=key;$('assignOperator').value='';
 const prev=sol.res.get(key);const allowed=rankCandidates(pool,t,last.m.staff[pool].filter(p=>!staticReason(p,t)&&!forcedAwareConflict(p,t,occupiedExcept(sol,p,t))));
 $('assignTitle').textContent=`${dateText(t.day)} ${names[pool]} 第${t.num}班（${fmt(t)}）；目前：${prev?.name||'缺班'}`;
 $('assignPicker').innerHTML=allowed.length?allowed.map((p,i)=>`<option value="${esc(p.key)}">${i===0?'建議・':''}${esc(p.name)} · ${esc(p.rank||'未填級職')} · ${esc(candidateNote(pool,p))}</option>`).join(''):'<option value="">沒有符合現有規則的候選人</option>';
 if(prev&&allowed.some(p=>p.key===prev.key))$('assignPicker').value=prev.key;
 $('assignInfo').textContent=`找到 ${allowed.length} 名符合規則的人員，依「離建議班數還差多少、負擔點數偏低」排序，最上面是建議人選。確認後，此班將鎖定；下一次自動排班會保留它。`;
 // 全部人員：符合規則的可直接指定；不符合的列出原因，選了之後找出可行的互換
 const others=last.m.staff[pool].filter(p=>!allowed.includes(p)),clash=others.filter(p=>!staticReason(p,t)),fixedOut=others.filter(p=>staticReason(p,t));
 const label=(p,why)=>`<option value="${esc(p.key)}">${esc(p.name)} · ${esc(p.rank||'未填級職')} · ${esc(p.id)}${why?'｜'+esc(why.length>18?why.slice(0,18)+'…':why):''}</option>`;
 $('assignAll').innerHTML='<option value="">— 從全部人員中選擇 —</option>'+
  (allowed.length?`<optgroup label="可直接指定（${allowed.length} 人）">${allowed.map(p=>label(p,'')).join('')}</optgroup>`:'')+
  (clash.length?`<optgroup label="目前和自己其他班衝突（${clash.length} 人，可互換或強制補人）">${clash.map(p=>label(p,forcedAwareConflict(p,t,occupiedExcept(sol,p,t)))).join('')}</optgroup>`:'')+
  (fixedOut.length?`<optgroup label="目前有休假或勤務資格限制（${fixedOut.length} 人，可強制補人）">${fixedOut.map(p=>label(p,staticReason(p,t))).join('')}</optgroup>`:'');
 $('assignSwaps').hidden=true;$('assignSwaps').replaceChildren();
 const ex=forcedHeld(sol,key)?forcedShifts[key]:null;$('assignForced').hidden=!ex;
 if(ex)$('assignForcedInfo').textContent=`這班是強制補人：${prev.name} 不符合「${ex.rule||'規則'}」${ex.by?'，核准：'+ex.by:''}${ex.reason?'（'+ex.reason+'）':''}。取消後這班變回缺班。`;
 $('assignUnlock').classList.toggle('hidden',!Object.prototype.hasOwnProperty.call(pinnedShifts,key));
 $('assignSave').disabled=!allowed.length;$('assignPanel').classList.remove('hidden');$('assignPanel').scrollIntoView({behavior:'smooth',block:'nearest'});
}
// 候選人排序：還差最多班才到建議班數的人優先，其次是負擔點數偏低、疲勞值較低的人
function personLoad(pool,p){
 const sol=last.solutions[pool],own=sol.tasks.filter(t=>sol.res.get(t.key)?.key===p.key),st=sol.stats.find(s=>s.p.key===p.key);
 const pts=own.reduce((a,t)=>a+burdenScaled(pool,t),0)/2;
 return {count:own.length,target:st?.target??0,pts,fatigue:fatigueProfile(pool,[...p.history,...own]).value};
}
function rankCandidates(pool,t,list){
 const sol=last.solutions[pool],filled=sol.tasks.filter(x=>sol.res.get(x.key)),avg=filled.length?filled.reduce((a,x)=>a+burdenScaled(pool,x),0)/2/filled.length:0;
 const holder=sol.res.get(t.key);
 return list.map(p=>{const L=personLoad(pool,p),mine=holder&&holder.key===p.key;return {p,need:(L.target-L.count)+(mine?1:0),dev:L.pts-avg*L.count,f:L.fatigue};})
  .sort((a,b)=>b.need-a.need||a.dev-b.dev||a.f-b.f||String(a.p.id).localeCompare(String(b.p.id))).map(x=>x.p);
}
function candidateNote(pool,p){const L=personLoad(pool,p);return `本月 ${L.count}/${L.target} 班`;}
// 調班：X 接下這一班 t；若這班原本有人 A，A 改站 X 原本的某一班 u（互換）；原本缺班則只把 X 從 u 移過來（u 變缺班）。
// 兩人換完後的所有班都要通過同一套規則（staticReason／conflict），才列為可行。
function swapOptions(pool,t,X){
 const sol=last.solutions[pool],A=sol.res.get(t.key),fixed=staticReason(X,t);
 if(fixed)return {reason:fixed,fixed:true,options:[]};
 const reason=conflict(X,t,new Map([[X.key,occupiedExcept(sol,X,t)]]));
 const mine=sol.tasks.filter(u=>u.key!==t.key&&sol.res.get(u.key)?.key===X.key),options=[];
 for(const u of mine){
  if(conflict(X,t,new Map([[X.key,[...X.history,...mine.filter(v=>v!==u)]]])))continue;
  if(A){
   if(A.key===X.key)continue;
   const aOwn=sol.tasks.filter(v=>v.key!==t.key&&v.key!==u.key&&sol.res.get(v.key)?.key===A.key);
   if(staticReason(A,u)||conflict(A,u,new Map([[A.key,[...A.history,...aOwn]]])))continue;
   options.push({u,type:'swap'});
  }else options.push({u,type:'move'});
 }
 // 連鎖補位：X 接 t，X 擋住的那班 u 交給第三人 D（D 原本就能直接站 u）；t 原本的人 A 少一班
 const chains=[];
 for(const u of mine){
  if(conflict(X,t,new Map([[X.key,[...X.history,...mine.filter(v=>v!==u)]]])))continue;
  const ds=last.m.staff[pool].filter(D=>D.key!==X.key&&(!A||D.key!==A.key)&&!staticReason(D,u)&&!conflict(D,u,new Map([[D.key,occupiedExcept(sol,D,u)]])));
  for(const D of rankCandidates(pool,u,ds).slice(0,2))chains.push({u,D,type:'chain'});
 }
 options.sort((a,b)=>Math.abs(a.u.day-t.day)-Math.abs(b.u.day-t.day)||a.u.day-b.u.day||a.u.num-b.u.num);
 return {reason,fixed:false,options:[...options.slice(0,10),...chains.slice(0,6)]};
}
function showSwapOptions(){
 const box=$('assignSwaps'),key=$('assignAll').value;box.replaceChildren();box.hidden=true;
 if(!key||!assignKey||!last)return;
 const pool=assignKey.split(':')[0],sol=last.solutions[pool],t=sol.tasks.find(x=>x.key===assignKey),X=last.m.staff[pool].find(p=>p.key===key);if(!t||!X)return;
 if([...$('assignPicker').options].some(o=>o.value===key)){$('assignPicker').value=key;$('assignInfo').textContent=`${X.name} 符合規則，可以直接按「確定指定並固定此班」。`;return;}
 const A=sol.res.get(t.key),r=swapOptions(pool,t,X);box.hidden=false;
 $('assignInfo').textContent='要調班請按上方的互換選項（需先填下面的操作者）；「確定指定並固定此班」只會指定最上面候選人選單裡的人。';
 const add=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;e.textContent=text;box.append(e);return e;};
 add('p','assign-swap-why',`${X.name} 目前不能直接排這班：${r.reason}`);
 if(r.fixed){add('p','help','這是休假、勤務資格等個人限制，互換班次也無法解決。');forceOffer(box,pool,t,X,r.reason,A);return;}
 if(!r.options.length){add('p','help',A?`找不到讓 ${X.name} 和 ${A.name} 互換後兩人都符合規則的班次。可以先調整其他班，或改選別人。`:`找不到可以把 ${X.name} 移過來的班次。`);forceOffer(box,pool,t,X,r.reason,A);return;}
 add('p','help',A?`以下互換會讓兩人換完後都符合規則（${A.name} 改站 ${X.name} 原本的班），按下即完成並固定兩班：`:`這班目前缺班。把 ${X.name} 的某一班移過來（那班會變缺班）：`);
 for(const o of r.options){
  const when=`${dateText(o.u.day).slice(5)}（${weekday(o.u.day)}）${fmt(o.u)} 第${o.u.num}班`;
  const b=add('button','ghost assign-swap',o.type==='chain'?`連鎖補位：${X.name} 接這班，${X.name} 的 ${when} 交給 ${o.D.name}（${candidateNote(pool,o.D)}）`:(o.type==='swap'?`與 ${X.name} 的 `:`移來 ${X.name} 的 `)+when+(o.type==='swap'?' 互換':''));
  b.type='button';b.onclick=()=>o.type==='chain'?applyChain(pool,t,o.u,X,o.D):applySwap(pool,t,o.u,X);
 }
 forceOffer(box,pool,t,X,r.reason,A);
}
function applySwap(pool,t,u,X){
 if(!$('assignOperator').value.trim()){$('assignInfo').textContent='請填寫本次操作者，再確認調班。';$('assignOperator').focus();return;}
 if(!allowFreshEdit()||!last)return;
 const A=last.solutions[pool].res.get(t.key)||null,err=swapCore(pool,t,u,X,$('assignOperator').value.trim(),$('assignReason').value.trim());
 if(err){$('assignInfo').textContent='⚠ 已保留原班表：'+err;return;}
 $('assignReason').value='';$('assignPanel').classList.add('hidden');assignKey=null;render();showIndependentAudit();
 saveAutoNow();$('reviewHint').textContent=A?`✅ 已將 ${X.name} 與 ${A.name} 互換並固定兩班，變更已加入本機紀錄。`:`✅ 已將 ${X.name} 移到這班並固定，原本那班改為缺班。`;
}
function applyChain(pool,t,u,X,D){
 if(!$('assignOperator').value.trim()){$('assignInfo').textContent='請填寫本次操作者，再確認調班。';$('assignOperator').focus();return;}
 if(!allowFreshEdit()||!last)return;
 const sol=last.solutions[pool],A=sol.res.get(t.key)||null,op=$('assignOperator').value.trim(),reason=$('assignReason').value.trim();
 const keys=[t.key,u.key],before=new Map(keys.map(k=>[k,sol.res.get(k)])),hadPin=new Map(keys.map(k=>[k,[Object.prototype.hasOwnProperty.call(pinnedShifts,k),pinnedShifts[k]]]));
 const previousRef=scheduleReferenceCode(),oldForced={...forcedShifts};
 sol.res.set(t.key,X);pinnedShifts[t.key]=X.id;sol.res.set(u.key,D);pinnedShifts[u.key]=D.id;
 pruneForced(sol);recountSolution(sol,pool);
 try{verifyOptimization(last.m,last.solutions,pinnedShifts);}
 catch(e){for(const [k,p] of before)sol.res.set(k,p);for(const [k,[had,v]] of hadPin){if(had)pinnedShifts[k]=v;else delete pinnedShifts[k];}
  forcedShifts=oldForced;recountSolution(sol,pool);$('assignInfo').textContent='⚠ 已保留原班表：'+e.message;return;}
 appendChangeLog('人工連鎖補位固定',[{pool,day:t.day,num:t.num,before:A?.id||null,after:X.id},{pool,day:u.day,num:u.num,before:X.id,after:D.id}],{by:op,reason,beforeRef:previousRef,afterRef:scheduleReferenceCode()});
 $('assignReason').value='';$('assignPanel').classList.add('hidden');assignKey=null;render();showIndependentAudit();
 saveAutoNow();$('reviewHint').textContent=`✅ ${X.name} 接下這班，${X.name} 原本的班交給 ${D.name}；兩班已固定，變更已加入本機紀錄。`;
}
// 互換的核心：X 接 t，t 原本的人（A）接 u（u 原本是 X 的）；兩班都固定。失敗時還原並回傳原因。
function swapCore(pool,t,u,X,op,reason){
 const sol=last.solutions[pool],A=sol.res.get(t.key)||null,before=new Map([[t.key,A],[u.key,sol.res.get(u.key)]]);
 const pins={t:[Object.prototype.hasOwnProperty.call(pinnedShifts,t.key),pinnedShifts[t.key]],u:[Object.prototype.hasOwnProperty.call(pinnedShifts,u.key),pinnedShifts[u.key]]};
 const previousRef=scheduleReferenceCode(),oldForced={...forcedShifts};
 sol.res.set(t.key,X);pinnedShifts[t.key]=X.id;
 if(A){sol.res.set(u.key,A);pinnedShifts[u.key]=A.id;}else{sol.res.set(u.key,null);delete pinnedShifts[u.key];}
 pruneForced(sol);recountSolution(sol,pool);
 try{verifyOptimization(last.m,last.solutions,pinnedShifts);}
 catch(e){
  for(const [k,p] of before)sol.res.set(k,p);
  for(const [k,[had,v]] of [[t.key,pins.t],[u.key,pins.u]]){if(had)pinnedShifts[k]=v;else delete pinnedShifts[k];}
  forcedShifts=oldForced;recountSolution(sol,pool);return e.message;
 }
 const changes=[{pool,day:t.day,num:t.num,before:A?.id||null,after:X.id},{pool,day:u.day,num:u.num,before:X.id,after:A?.id||null}];
 appendChangeLog(A?'人工互換固定':'人工移班固定',changes,{by:op,reason,beforeRef:previousRef,afterRef:scheduleReferenceCode()});
 return '';
}
// 依人員 › 與其他人換哨：A、B 兩人之間所有互換後兩人都合規的組合（A 的 ta 給 B、B 的 tb 給 A）
function pairSwaps(pool,A,B){
 const sol=last.solutions[pool],mine=p=>sol.tasks.filter(t=>sol.res.get(t.key)?.key===p.key),aList=mine(A),bList=mine(B),out=[];
 const peak=(p,list)=>fatigueProfile(pool,[...p.history,...list]).value,a0=peak(A,aList),b0=peak(B,bList);
 for(const ta of aList)for(const tb of bList){
  const aRest=aList.filter(x=>x!==ta),bRest=bList.filter(x=>x!==tb);
  if(staticReason(B,ta)||conflict(B,ta,new Map([[B.key,[...B.history,...bRest]]])))continue;
  if(staticReason(A,tb)||conflict(A,tb,new Map([[A.key,[...A.history,...aRest]]])))continue;
  out.push({ta,tb,fatigue:[a0,peak(A,[...aRest,tb]),b0,peak(B,[...bRest,ta])]});
 }
 return out.sort((x,y)=>x.ta.day-y.ta.day||x.tb.day-y.tb.day||x.ta.num-y.ta.num);
}
function renderSwapPanel(pool,A){
 const box=$('agendaSwap');if(!box)return;box.hidden=false;
 const sel=$('swapWith'),old=sel.dataset.pool===pool?sel.value:'',rankList=selectableRanks[pool];
 const others=last.m.staff[pool].filter(p=>p.key!==A.key).sort((a,b)=>{const ai=rankList.indexOf(a.rank),bi=rankList.indexOf(b.rank);return (ai<0?99:ai)-(bi<0?99:bi)||a.id.localeCompare(b.id);});
 sel.dataset.pool=pool;
 sel.innerHTML='<option value="">選擇要換的人</option>'+others.map(p=>`<option value="${esc(p.key)}">${esc(p.rank)} · ${esc(p.name)}（${esc(p.id)}）</option>`).join('');
 if(others.some(p=>p.key===old))sel.value=old;
 const list=$('swapList');list.replaceChildren();
 const B=others.find(p=>p.key===sel.value);
 if(!B){$('swapStatus').textContent='';return;}
 const opts=pairSwaps(pool,A,B),md=t=>dateText(t.day).slice(5).replace('-','/')+'（'+weekday(t.day)+'）'+fmt(t);
 $('swapStatus').textContent=opts.length?`${A.name} 和 ${B.name} 之間有 ${opts.length} 種互換方式（兩人都符合規則）：`:`${A.name} 和 ${B.name} 之間找不到互換後兩人都符合規則的組合，可以換別人試試。`;
 for(const o of opts){
  const row=document.createElement('div');row.className='swap-row';
  const txt=document.createElement('span');txt.textContent=`${A.name} ${md(o.ta)}　⇄　${B.name} ${md(o.tb)}`;
  const btn=document.createElement('button');btn.type='button';btn.className='mini primary';btn.textContent='互換';btn.onclick=()=>applyPairSwap(pool,A,B,o.ta,o.tb);
  const note=document.createElement('small');const [a0,a1,b0,b1]=o.fatigue.map(fatigueText);note.textContent=`疲勞值最高：${A.name} ${a0}→${a1}、${B.name} ${b0}→${b1}`;
  row.append(txt,btn,note);list.append(row);
 }
}
function applyPairSwap(pool,A,B,ta,tb){
 const op=$('swapOperator').value.trim();
 if(!op){$('swapStatus').textContent='請填寫本次操作者，再按互換。';$('swapOperator').focus();return;}
 if(!allowFreshEdit()||!last)return;
 const sol=last.solutions[pool];
 if(sol.res.get(ta.key)?.key!==A.key||sol.res.get(tb.key)?.key!==B.key){$('swapStatus').textContent='班表剛剛有變動，請重新選擇。';renderPersonalAgenda();return;}
 const err=swapCore(pool,ta,tb,B,op,$('swapReason').value.trim());
 if(err){$('swapStatus').textContent='⚠ 已保留原班表：'+err;return;}
 $('swapReason').value='';render();showIndependentAudit();saveAutoNow();
 const md=t=>dateText(t.day).slice(5).replace('-','/')+' '+fmt(t);
 $('reviewHint').textContent=`✅ 已互換並固定：${A.name} 改站 ${md(tb)}、${B.name} 改站 ${md(ta)}，變更已加入本機紀錄。`;
 renderPersonalAgenda();$('swapStatus').textContent=$('reviewHint').textContent;
}
// 強制補人（例外）：缺班或已有人的班都可以；個人限制與班次衝突都可忽略，只有這一班（和當時衝突的那幾班）豁免。核准人、原因可不填。
function forceOffer(box,pool,t,X,reason,A){
 const wrap=document.createElement('div');wrap.className='assign-force';
 const h=document.createElement('h4');h.textContent='強制補人';
 const info=document.createElement('p');info.className='help';
 info.textContent=`⚠ ${X.name} 不符合「${reason}」。強制補人會忽略這一點直接排上${A?`（原本的 ${A.name} 會被換下）`:''}，班表與巡檢標示「例外」；他其他的班仍照規則檢查。重新排班或精算前會先取消。`;
 const mk=(id,label,ph)=>{const f=document.createElement('div');f.className='field';const l=document.createElement('label');l.htmlFor=id;l.textContent=label;const i=document.createElement('input');i.id=id;i.type='text';i.maxLength=60;i.placeholder=ph;f.append(l,i);return f;};
 const b=document.createElement('button');b.type='button';b.className='danger';b.id='forceApply';b.textContent='強制補人';b.onclick=()=>applyForce(pool,t,X);
 wrap.append(h,info,mk('forceApprover','核准人（可不填）','例如：連長'),mk('forceReason','原因（可不填）','例如：本月休假人數過多'),b);
 box.append(wrap);
}
function applyForce(pool,t,X){
 const op=$('assignOperator').value.trim(),by=($('forceApprover')?.value||'').trim(),reason=($('forceReason')?.value||'').trim();
 if(!op){$('assignInfo').textContent='請在下方填寫「本次操作者」，再按強制補人。';$('assignOperator').focus();$('assignOperator').scrollIntoView({block:'center',behavior:'smooth'});return;}
 if(offlineJobs.size||scheduleBusy||repairBusy||minimalBusy){$('assignInfo').textContent='請等精算或排班完成（或先停止）再強制補人。';return;}
 if(!allowFreshEdit()||!last)return;
 const sol=last.solutions[pool],A=sol.res.get(t.key)||null;
 if(A&&A.key===X.key)return;
 const own=occupiedExcept(sol,X,t),fixed=staticReason(X,t),clash=conflict(X,t,new Map([[X.key,own]])),rule=[fixed,clash].filter(Boolean).join('、');
 if(!rule){$('assignInfo').textContent=`${X.name} 符合規則，可以直接指定，不需要強制。`;return;}
 const previousRef=scheduleReferenceCode(),oldForced={...forcedShifts},hadPin=Object.prototype.hasOwnProperty.call(pinnedShifts,t.key),oldPin=pinnedShifts[t.key];
 forcedShifts[t.key]={id:X.id,partners:clash?forcedPartners(X,t,own):[],rule,by,reason,op,at:new Date().toISOString()};
 sol.res.set(t.key,X);delete pinnedShifts[t.key];recountSolution(sol,pool);
 try{verifyOptimization(last.m,last.solutions,pinnedShifts);}
 catch(e){sol.res.set(t.key,A);forcedShifts=oldForced;if(hadPin)pinnedShifts[t.key]=oldPin;recountSolution(sol,pool);$('assignInfo').textContent='⚠ 已保留原班表：'+e.message;return;}
 appendChangeLog('強制補人（例外）',[{pool,day:t.day,num:t.num,before:A?.id||null,after:X.id}],{by:op,reason:[reason,by&&'核准：'+by,'例外：'+rule].filter(Boolean).join('；'),beforeRef:previousRef,afterRef:scheduleReferenceCode()});
 $('assignReason').value='';$('assignPanel').classList.add('hidden');assignKey=null;render();showIndependentAudit();saveAutoNow();
 $('reviewHint').textContent=`✅ 已強制補人：${X.name} 補 ${dateText(t.day)} ${names[pool]} ${fmt(t)}，班表標示「例外」，已寫入本機變更紀錄。`;
}
function cancelForce(){
 if(!$('assignOperator').value.trim()){$('assignInfo').textContent='請填寫本次操作者，再取消強制補人。';$('assignOperator').focus();return;}
 if(!allowFreshEdit()||!last||!assignKey)return;
 const pool=assignKey.split(':')[0],sol=last.solutions[pool],t=sol.tasks.find(x=>x.key===assignKey),who=sol.res.get(assignKey);
 if(!t||!forcedHeld(sol,assignKey))return;
 const oldForced={...forcedShifts},previousRef=scheduleReferenceCode();
 sol.res.set(assignKey,null);delete forcedShifts[assignKey];recountSolution(sol,pool);
 try{verifyOptimization(last.m,last.solutions,pinnedShifts);}
 catch(e){sol.res.set(assignKey,who);forcedShifts=oldForced;recountSolution(sol,pool);$('assignInfo').textContent='⚠ 已保留原班表：'+e.message;return;}
 appendChangeLog('取消強制補人',[{pool,day:t.day,num:t.num,before:who?.id||null,after:null}],{by:$('assignOperator').value.trim(),reason:$('assignReason').value.trim(),beforeRef:previousRef,afterRef:scheduleReferenceCode()});
 $('assignReason').value='';$('assignPanel').classList.add('hidden');assignKey=null;render();showIndependentAudit();saveAutoNow();
 $('reviewHint').textContent='已取消強制補人，這班變回缺班。';
}
// 例外班換了人或被清空：那筆例外就失效
function pruneForced(sol){for(const t of sol.tasks){const f=forcedShifts[t.key];if(f&&sol.res.get(t.key)?.id!==f.id)delete forcedShifts[t.key];}}
// 重新排班、精算、自動補班會重新安排班次，強制補人要先取消（那幾班變回缺班，排完可以再補）
function forcedGuard(){
 const keys=Object.keys(forcedShifts);if(!keys.length)return true;
 if(!confirm(`本月有 ${keys.length} 班強制補人。重新排班、精算或自動補班前要先取消它們（那幾班會變回缺班，排完可以再補）。要取消並繼續嗎？`))return false;
 const changes=[];
 if(last)for(const pool of ['door','officer']){const sol=last.solutions[pool];
  for(const t of sol.tasks)if(forcedHeld(sol,t.key)){changes.push({pool,day:t.day,num:t.num,before:sol.res.get(t.key).id,after:null});sol.res.set(t.key,null);}
 }
 forcedShifts={};
 if(last){for(const pool of ['door','officer'])recountSolution(last.solutions[pool],pool);if(changes.length)appendChangeLog('取消強制補人',changes,{reason:'重新排班或精算前取消'});render();}
 saveAutoNow();return true;
}
function recountSolution(sol,pool,model=last.m){
 const pp=model.staff[pool],tasks=sol.tasks;let occ=new Map(),done=new Map(),hrs=new Map(),hn=new Map(),hm=new Map(),verified=new Map(),issues=[];
 for(const p of pp){occ.set(p.key,[...p.history]);done.set(p.key,0);hrs.set(p.key,0);hn.set(p.key,0);hm.set(p.key,0);}
 for(const t of tasks){const p=sol.res.get(t.key);if(!p)continue;occ.get(p.key).push(t);done.set(p.key,done.get(p.key)+1);hrs.set(p.key,hrs.get(p.key)+t.dur);if(night(t))hn.set(p.key,hn.get(p.key)+1);if(noon(t))hm.set(p.key,hm.get(p.key)+1);}
 let missing=0;for(const t of tasks){const p=sol.res.get(t.key);if(!p){missing++;const init=pp.filter(p=>!staticReason(p,t)).length,now=pp.filter(p=>!staticReason(p,t)&&!conflict(p,t,new Map([[p.key,occ.get(p.key)] ]))).length;verified.set(t.key,{check:'缺班',note:init===0?'初篩合格 0 人（休假／勤務資格等限制）':`初篩合格 ${init} 人；其他班次排入後可接班 ${now} 人（仍可能透過重新調整解決）`});continue;}
  if(archivedOldRules){verified.set(t.key,{check:'通過',note:'依封存當時規則'});continue;}
  const waived=forcedShifts[t.key]?.id===p.id,reason=(waived?'':staticReason(p,t))||forcedAwareConflict(p,t,occupiedExcept(sol,p,t)),ex=!reason&&waived?forcedShifts[t.key]:null;
  const check=reason?'違規':ex?'例外':'通過';verified.set(t.key,{check,note:reason||(ex?`例外：${ex.rule||'不符合規則'}${ex.by?'；核准：'+ex.by:''}`:'')});if(reason)issues.push(`${dateText(t.day)} ${names[pool]} ${t.num} 班 ${p.name}：${reason}`);
 }
 Object.assign(sol,{occupied:occ,done,hrs,harshN:hn,harshM:hm,verified,issues,missing,stats:pp.map(p=>({p,count:done.get(p.key),hours:hrs.get(p.key),night:hn.get(p.key),noon:hm.get(p.key),meal:p.mealCredit,carry:p.carry,goal:sol.goals.get(p.key)||0,target:sol.targets.get(p.key)||0}))});
}
function applyAssign(){if(!$('assignOperator').value.trim()){$('assignInfo').textContent='請填寫本次操作者，再確認異動。';$('assignOperator').focus();return;}if(!allowFreshEdit())return;if(!assignKey||!last)return;const pool=assignKey.split(':')[0],sol=last.solutions[pool],t=sol.tasks.find(x=>x.key===assignKey),key=$('assignPicker').value,p=last.m.staff[pool].find(p=>p.key===key);if(!p||!t)return;
 if(staticReason(p,t)||forcedAwareConflict(p,t,occupiedExcept(sol,p,t))){$('assignInfo').textContent='這個人剛好不符合勤務限制，無法指定。';return;}
 const old=sol.res.get(t.key),hadPin=Object.prototype.hasOwnProperty.call(pinnedShifts,t.key),oldPin=pinnedShifts[t.key],oldForced={...forcedShifts};
 const previousRef=scheduleReferenceCode();
 sol.res.set(t.key,p);pinnedShifts[t.key]=p.id;pruneForced(sol);recountSolution(sol,pool);
 try{verifyOptimization(last.m,last.solutions,pinnedShifts);}
 catch(e){sol.res.set(t.key,old);if(hadPin)pinnedShifts[t.key]=oldPin;else delete pinnedShifts[t.key];forcedShifts=oldForced;recountSolution(sol,pool);$('assignInfo').textContent='⚠ 已保留原班表：'+e.message;return;}
 const changes=[{pool,day:t.day,num:t.num,before:old?.id||null,after:p.id}];
 appendChangeLog('人工指定固定',changes,{by:$('assignOperator').value.trim(),reason:$('assignReason').value.trim(),beforeRef:previousRef,afterRef:scheduleReferenceCode()});
 $('assignReason').value='';$('assignPanel').classList.add('hidden');assignKey=null;render();showIndependentAudit();
 saveAutoNow();$('reviewHint').textContent='✅ 已指定並固定，變更已加入本機紀錄。';
}
// 排完是否自動精算到證明最優（每台裝置各自記住）
function autoPrecisionOn(){try{return localStorage.getItem('guard-auto-precision')!=='0';}catch(_){return true;}}
// 「排班」按鈕：一個按鈕排到底。
// ① 還沒有班表或資料沒變：整月排班；② 已有班表而且資料改過：先找改動最少的修法，預覽後再套用（full＝true 時直接整月重排）；
// ③ 排完自動精算（可在設定關閉，進行中可隨時停止並保留目前最佳班表）。
async function quickSchedule(full=false){
 if(scheduleBusy){setStatus('排班正在運算，請勿重複點擊。','warn');return;}
 if(!allowScheduleChange())return;
 $('quickMessage').classList.remove('active');
 if(!rosterPersons('door').length||!rosterPersons('officer').length){$('quickMessage').textContent='請先建立大門與安官兩份名冊（也可在「設定 › 示範資料」載入範例名冊試用）。';$('quickMessage').classList.add('active');showStep('setup');return;}
 const m=reviewInputs();if(!m||m.errors.length||m.warnings.some(w=>w.code==='DATE_YEAR_SUSPECT')&&!yearIsConfirmed()){$('quickMessage').textContent='資料有需要修正的地方，請看上方的資料檢查。';$('quickMessage').classList.add('active');showStep('results');return;}
 const item=appStore.months[activeMonth];
 if(!full&&item?.schedule&&(item.inputSig!==currentInputSig()||item.needsRuleRepair)){
  showStep('results');refreshMinimalPanel();$('minimalPanel').open=true;try{$('minimalPanel').scrollIntoView({behavior:'smooth',block:'start'});}catch(_){}
  $('quickMessage').textContent='資料改過了：先找出改動最少的修法，請核對下方異動再按「確認套用」。要整月重排，請到「進階工具」按「保留固定班次整月重排」。';$('quickMessage').classList.add('active');
  return minimalPreview();
 }
 // 資料沒有變動、班表也通過巡檢：沿用目前班表（同樣的資料按幾次都得到同一份班表），只在還沒證明完時接著精算
 const same=!full&&last&&loadedSig===currentInputSig()&&!item?.needsRuleRepair&&!['door','officer'].some(p=>forcedCount(last.solutions[p]))&&!(last.auditIssues||[]).length;
 const before=last;
 if(same){setStatus('資料沒有變動，沿用目前的班表。要整月重排請到「進階工具」。');showStep('results');}
 else await runSchedule(m);
 if(autoPrecisionOn()&&last&&(last!==before||same)&&loadedSig===currentInputSig()&&!isLocked()&&!['door','officer'].every(p=>{const q=proofFor(p);return q&&q.proven>=q.total;}))
  await $('precisionAll').onclick();
}

// #endregion
