'use strict';
// 指定本班人員 › 全部人員（調班用）：
//   1. 全部人員選單列出同勤務的每一個人（可直接指定＋不符合規則兩組）；
//   2. 選一位不符合規則、但可以互換的人 → 列出互換選項；
//   3. 按下互換 → 兩班都換好並固定，班表巡檢與獨立驗算都通過，變更寫入紀錄；
//   4. 選休假中的人 → 說明互換也無法解決，不列選項；
//   5. 依人員 › 與其他人換哨：選兩個人列出所有合規互換，按下互換後兩班交換、巡檢與驗算通過、每人班數不變。
const { verifySchedule } = require('./verify');

async function swapFlow(K, target) {
  const steps = [], ok = (name, cond, detail = '') => steps.push({ name, ok: !!cond, detail: String(detail) });
  const { page, errors } = await K.open(target);
  try {
    await K.loadDemo(page); await K.schedule(page);
    await page.evaluate(() => document.querySelector('[data-step="results"]').click());
    const dump0 = await K.dumpSchedule(page), door = dump0.door;
    // 逐一試大門的班，找一班「有人選了會出現互換選項」的
    const found = await page.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const dates = [...document.querySelectorAll('#filterDate option, #filterDate')].length;
      for (let tries = 0; tries < 20; tries++) {
        const buttons = [...document.querySelectorAll('#daySchedule [data-assign]')].filter(b => b.dataset.assign.startsWith('door:'));
        for (const b of buttons) {
          b.click(); await wait(30);
          const sel = document.getElementById('assignAll'), groups = sel.querySelectorAll('optgroup');
          const total = sel.querySelectorAll('option[value]:not([value=""])').length;
          const bad = groups.length > 1 ? [...groups[1].querySelectorAll('option')] : groups[0]?.label.startsWith('目前') ? [...groups[0].querySelectorAll('option')] : [];
          for (const o of bad) {
            sel.value = o.value; sel.dispatchEvent(new Event('change')); await wait(10);
            const opts = document.querySelectorAll('#assignSwaps .assign-swap');
            if (opts.length) return { key: b.dataset.assign, person: o.value, total, options: opts.length, why: document.querySelector('.assign-swap-why').textContent, first: opts[0].textContent };
          }
        }
        const next = document.getElementById('nextDate') || document.querySelector('[data-day-step="1"]');
        if (!next) break; next.click(); await wait(50);
      }
      return null;
    });
    ok('全部人員選單列出同勤務每一個人', found && found.total === door.people.length, found ? `選單 ${found.total} 人，大門名冊 ${door.people.length} 人` : '找不到可測的班');
    ok('選不符合規則的人：說明原因並列出互換選項', found && found.options > 0 && /目前不能直接排這班/.test(found.why), found ? `${found.why.slice(0, 60)}；選項 ${found.options} 個，例：${found.first}` : '');
    if (found) {
      const pins0 = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('guard-roster-workbench-v1') || '{}')).length).catch(() => 0);
      await page.fill('#assignOperator', '測試');
      await page.evaluate(() => document.querySelector('#assignSwaps .assign-swap').click());
      await page.waitForTimeout(300);
      const dump1 = await K.dumpSchedule(page), v = verifySchedule(dump1);
      const tKey = found.key, t0 = door.tasks, t1 = dump1.door.tasks;
      const changed = t1.map((t, i) => [t, t0[i]]).filter(([a, b]) => a.who !== b.who);
      const hint = await page.evaluate(() => document.getElementById('reviewHint').textContent);
      ok('按下互換：兩班交換、巡檢與獨立驗算通過', changed.length === 2 && changed[0][0].who === changed[1][1].who && changed[1][0].who === changed[0][1].who && dump1.audit.length === 0 && v.length === 0 && /互換並固定兩班/.test(hint),
        `變動 ${changed.length} 班，巡檢 ${dump1.audit.length}，驗算 ${v.length}；${hint}`);
    }
    // 休假中的人：找一位今天休假、名單裡標示「不符合」且原因是休假的人
    const leaveCase = await page.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      for (const b of [...document.querySelectorAll('#daySchedule [data-assign]')]) {
        b.click(); await wait(30);
        const sel = document.getElementById('assignAll');
        for (const o of sel.querySelectorAll('option')) {
          if (!/休假|假/.test(o.textContent)) continue;
          sel.value = o.value; sel.dispatchEvent(new Event('change')); await wait(10);
          return { text: document.getElementById('assignSwaps').textContent, options: document.querySelectorAll('#assignSwaps .assign-swap').length };
        }
      }
      return null;
    });
    if (leaveCase) ok('選休假中的人：說明互換也無法解決', /互換班次也無法解決/.test(leaveCase.text) && leaveCase.options === 0, leaveCase.text.slice(0, 80));
    // 5. 依人員 › 與其他人換哨
    await page.evaluate(() => { document.getElementById('assignCancel')?.click(); document.getElementById('viewPerson').click(); });
    const pair = await page.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), ap = document.getElementById('agendaPerson'), sw = document.getElementById('swapWith');
      document.getElementById('agendaSwap').open = true;
      for (const a of [...ap.options].slice(0, 12)) {
        ap.value = a.value; ap.dispatchEvent(new Event('change')); await wait(20);
        for (const b of [...sw.options].filter(o => o.value)) {
          sw.value = b.value; sw.dispatchEvent(new Event('change')); await wait(20);
          const rows = document.querySelectorAll('#swapList .swap-row');
          if (rows.length) return { a: a.value, b: sw.value, rows: rows.length, first: rows[0].textContent, status: document.getElementById('swapStatus').textContent };
        }
      }
      return null;
    });
    ok('與其他人換哨：列出兩人之間合規的互換', pair && pair.rows > 0, pair ? `${pair.status.slice(0, 40)}；例：${pair.first.slice(0, 50)}` : '找不到可互換的兩人');
    if (pair) {
      const d0 = await K.dumpSchedule(page);
      await page.evaluate(() => { document.getElementById('swapOperator').value = '測試'; document.querySelector('#swapList .swap-row button').click(); });
      await page.waitForTimeout(300);
      const d1 = await K.dumpSchedule(page), v1 = verifySchedule(d1);
      const pool = d0.door.tasks.some((t, i) => t.who !== d1.door.tasks[i].who) ? 'door' : 'officer';
      const ch = d1[pool].tasks.map((t, i) => [t, d0[pool].tasks[i]]).filter(([x, y]) => x.who !== y.who);
      const count = (d, id) => d[pool].tasks.filter(t => t.who === id).length;
      const ids = [...new Set(ch.flatMap(([x, y]) => [x.who, y.who]))];
      ok('與其他人換哨：按下互換後兩班交換、巡檢與驗算通過、班數不變',
        ch.length === 2 && ch[0][0].who === ch[1][1].who && ch[1][0].who === ch[0][1].who && ids.every(id => count(d0, id) === count(d1, id)) && d1.audit.length === 0 && v1.length === 0,
        `變動 ${ch.length} 班，巡檢 ${d1.audit.length}，驗算 ${v1.length}`);
    }
  } catch (e) { ok('流程執行', false, e.stack.split('\n').slice(0, 2).join(' ')); }
  if (errors.length) ok('頁面沒有錯誤', false, errors[0]);
  await page.close();
  return steps;
}

module.exports = { swapFlow };
