'use strict';
// 第三套獨立驗算器：只讀規則表的「數值」，判斷邏輯完全自行實作，
// 不呼叫工作台內的 staticReason／conflict／巡檢程式。
// 輸入為 page.js 的 dumpSchedule() 結果。

const weekday = d => (d + 4) % 7; // 1970-01-01 為星期四；0=星期日
const isNight = t => t.start < 6 || t.start >= 22;
const isNoon = t => t.start === 12;
const isSundayStay = t => weekday(t.day) === 0 &&
  (t.pool === 'door' ? t.start >= 6 && t.start < 22 : t.start === 18);

function eventBlocks(rules, e, t, pool) {
  for (const rule of rules[e.type] || []) {
    if (rule.pool && rule.pool !== pool) continue;
    const at = { S: e.start, E: e.end };
    const lo = at[rule.r[0]] + rule.r[1], hi = at[rule.r[2]] + rule.r[3];
    if (t.day < lo || t.day > hi) continue;
    if (rule.weekend && ![0, 6].includes(weekday(t.day)) && !(rule.holiday && t.holiday)) continue;
    if (rule.slots === 'night' && !isNight(t)) continue;
    if (rule.slots === 'eve' && t.start < 22) continue;
    if (rule.hours && (t.start >= rule.hours[1] || t.start + t.dur <= rule.hours[0])) continue;  // 與禁排時段沒有重疊就可排
    if (rule.only) {  // 限排：白名單
      const fits = e.days.some(x => x === weekday(t.day)) && !(t.start < e.hours[0]) && !(t.start + t.dur > e.hours[1]);
      if (fits) continue;
    }
    if (rule.slots === 'noon' && !isNoon(t)) continue;
    if (rule.slots === 'early' && t.start >= (pool === 'door' ? 8 : 6)) continue;
    return true;
  }
  return false;
}

function verifySchedule(dump) {
  const R = dump.shiftRules, E = dump.eventRules;
  const D = R.door, O = R.officer, S = R.shared;
  const problems = [];
  const add = (kind, detail) => problems.push({ kind, detail });
  for (const pool of ['door', 'officer']) {
    const people = new Map(dump[pool].people.map(p => [p.id, p]));
    const own = new Map(dump[pool].people.map(p => [p.id, p.history.map(t => ({ ...t, pool, hist: true }))]));
    for (const t of dump[pool].tasks) {
      if (!t.who) continue;
      const p = people.get(t.who);
      if (!p) { add('unknown-person', t.who); continue; }
      const task = { ...t, pool, hist: false };
      own.get(t.who).push(task);
      // 強制補人（例外）的班不檢查個人限制
      if (dump.forced && dump.forced[t.key] && dump.forced[t.key].id === t.who) continue;
      if (p.inactiveFrom != null && t.day >= p.inactiveFrom) add('inactive', `${t.who} ${t.day}`);
      if (p.kitchen) add('kitchen', t.who);
      for (const e of p.events) if (eventBlocks(E, e, task, pool)) add('event:' + e.type, `${t.who} day ${t.day} #${t.num}`);
    }
    // 例外補人（經核准）：例外班只和核准的配對班互相豁免。分成幾份清單各自檢查：
    // 拿掉全部例外班的清單；每個例外班＋此人不是核准配對的其他班。
    const forced = dump.forced || {}, keyOf = t => `${pool}:${t.day}:${t.num}`;
    const views = (who, list) => {
      const mine = list.filter(t => !t.hist && forced[keyOf(t)] && forced[keyOf(t)].id === who);
      if (!mine.length) return [list];
      const out = [list.filter(t => !mine.includes(t))];
      for (const x of mine) {
        const ok = new Set(forced[keyOf(x)].partners || []);
        out.push(list.filter(t => t === x || (!mine.includes(t) && !ok.has(keyOf(t)))));
      }
      return out;
    };
    for (const [who, all] of own) for (const list of views(who, all)) {
      const cur = list.filter(t => !t.hist);
      const byDay = new Map();
      for (const t of list) { if (!byDay.has(t.day)) byDay.set(t.day, []); byDay.get(t.day).push(t); }
      for (const t of cur) for (const u of list) {
        if (u === t) continue;
        const gap = Math.abs(u.day - t.day);
        if (gap <= S.sameSlotWindowDays && u.num === t.num) add(pool + ':same-slot', `${who} ${t.day}/${u.day}`);
        if (pool === 'door' && gap === 1) {
          const [a, b] = u.day < t.day ? [u, t] : [t, u];
          if (24 + b.start - a.end < D.restHours) add('door:cross-day-rest', `${who} ${a.day}`);
        }
        if (pool === 'officer' && gap > 0 && gap < O.minGapDays) add('officer:gap', `${who} ${t.day}/${u.day}`);
        if (pool === 'officer' && gap === 1 && O.restHours) {
          const [a, b] = u.day < t.day ? [u, t] : [t, u];
          if (24 + b.start - a.end < O.restHours) add('officer:cross-day-rest', `${who} ${a.day}`);
        }
        if (gap > 0 && gap % 7 === 0 && gap <= 7 * S.sundayStayGapWeeks && isSundayStay(t) && isSundayStay(u))
          add(pool + ':sunday-stay', `${who} ${t.day}/${u.day}`);
      }
      // 夜哨連續晚數（第三套寫法）：每一晚＝當天 22 時到隔天 06 時，夜哨歸到它開始的那一晚
      const KN = S.maxConsecutiveNights || 0;
      if (KN) {
        const nightStart = t => (t.start >= 22 ? t.day : t.day - 1);
        const nightsOn = new Set(list.filter(isNight).map(nightStart));
        for (const n of [...nightsOn].sort((a, b) => a - b)) {
          if (nightsOn.has(n - 1)) continue;
          let len = 1; while (nightsOn.has(n + len)) len++;
          const touches = list.some(t => !t.hist && isNight(t) && nightStart(t) >= n && nightStart(t) < n + len);
          if (len > KN && touches) add(pool + ':consecutive-nights', `${who} night ${n} x${len}`);
        }
      }
      // 疲勞值上限（第三套寫法）：逐一看本月有站班的日子，當天與前 7 天的班依天數打折
      const fcap = (pool === 'door' ? D : O).fatigueCap;
      if (fcap != null && dump.fatigueDecay && dump.fairnessPoints) {
        const dec = dump.fatigueDecay, pts = dump.fairnessPoints[pool];
        for (const day of new Set(cur.map(t => t.day))) {
          let s = 0;
          for (const u of list) { const age = day - u.day; if (age >= 0 && age < dec.length) s += Math.round((pts[u.num - 1] || 1) * 2) * dec[age]; }
          if (s > Math.round(fcap * 200)) add(pool + ':fatigue', `${who} ${day} ${s / 200}`);
        }
      }
      // 任 7 天內最多幾班（第三套寫法）：逐日滑動 7 天視窗
      const WK = (pool === 'door' ? D : O).weekMaxShifts || 0;
      if (WK && cur.length) {
        const lo = Math.min(...cur.map(t => t.day)) - 6, hi = Math.max(...cur.map(t => t.day));
        for (let a = lo; a <= hi; a++) {
          const inWin = list.filter(t => t.day >= a && t.day <= a + 6);
          if (inWin.length > WK && inWin.some(t => !t.hist)) add(pool + ':week-max', `${who} ${a} x${inWin.length}`);
        }
      }
      // 同一時段每月最多幾次
      if (S.sameSlotMonthMax) {
        const per = new Map(); for (const t of cur) per.set(t.num, (per.get(t.num) || 0) + 1);
        for (const [num, n] of per) if (n > S.sameSlotMonthMax) add(pool + ':slot-month-max', `${who} #${num} x${n}`);
      }
      for (const [day, g] of byDay) {
        const touchesMonth = g.some(t => !t.hist) || (byDay.get(day + 1) || []).some(t => !t.hist);
        if (!touchesMonth) continue;
        if (pool === 'officer') {
          if (g.length > 1) add('officer:same-day', `${who} ${day}`);
          if (O.maxConsecutiveDays) {
            let run = 1; while (byDay.has(day + run)) run++;
            if (!byDay.has(day - 1) && run > O.maxConsecutiveDays) add('officer:consecutive', `${who} ${day} run ${run}`);
          }
          continue;
        }
        const o = g.slice().sort((a, b) => a.start - b.start);
        for (let k = 1; k < o.length; k++) if (o[k].start - o[k - 1].end < D.restHours) add('door:same-day-rest', `${who} ${day}`);
        if (g.length + (byDay.get(day + 1) || []).length > D.twoDayMaxShifts) add('door:two-day', `${who} ${day}`);
        let run = 1; while (byDay.has(day + run)) run++;
        if (!byDay.has(day - 1) && run > D.maxConsecutiveDays) add('door:consecutive', `${who} ${day} run ${run}`);
      }
    }
  }
  const seen = new Set();
  return problems.filter(x => { const k = x.kind + '|' + x.detail; if (seen.has(k)) return false; seen.add(k); return true; });
}

function holidayImbalance(dump, pool) {
  const count = new Map(), hol = new Map(); let F = 0, H = 0;
  for (const t of dump[pool].tasks) {
    if (!t.who) continue; F++; count.set(t.who, (count.get(t.who) || 0) + 1);
    if (t.holiday) { H++; hol.set(t.who, (hol.get(t.who) || 0) + 1); }
  }
  let sum = 0; for (const [w, c] of count) sum += (F * (hol.get(w) || 0) - H * c) ** 2;
  return F ? sum / (F * F) : 0;
}

module.exports = { verifySchedule, holidayImbalance, eventBlocks };
