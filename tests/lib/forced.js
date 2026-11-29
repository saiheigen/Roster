'use strict';
// 強制補人（例外）：
//   1. 只能補缺班：清空一班後，從「全部人員」選一位個人資格可以、但和自己其他班衝突的人 → 出現例外補人區塊；
//   2. 沒填操作者不能補（核准人、原因可不填）；
//   3. 補上後：班表標示「例外」、巡檢與獨立驗算都通過（驗算拿掉例外登記時會抓到違規，證明真的有豁免）、寫入變更紀錄；
//   4. 重新整理頁面後例外仍在、仍通過巡檢；
//   5. 已經有人的班也提供強制補人；休假等個人限制也能強制補，補上後巡檢與驗算都通過；
//   6. 取消例外補人 → 變回缺班；
//   7. 有例外補人時按一鍵排班 → 先詢問並取消例外，再排班。
const { verifySchedule } = require('./verify');

async function forcedFlow(K, target) {
  const steps = [], ok = (name, cond, detail = '') => steps.push({ name, ok: !!cond, detail: String(detail) });
  const { page, errors, dialogs } = await K.open(target);
  const results = () => page.evaluate(() => document.querySelector('[data-step="results"]').click());
  // 清空一班大門，回傳班次 key
  const makeHole = () => page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), sol = window.__kit.last.solutions.door;
    const b = [...document.querySelectorAll('#daySchedule [data-assign]')].find(x => x.dataset.assign.startsWith('door:') && sol.res.get(x.dataset.assign) && !window.__kit.forced()[x.dataset.assign]);
    if (!b) return null;
    const key = b.dataset.assign; b.click(); await wait(50);
    document.getElementById('assignOperator').value = '測試'; document.getElementById('assignClear').click(); await wait(100);
    return sol.res.get(key) ? null : key;
  });
  // 打開某班，從全部人員選人；kind='conflict'：個人資格可以但衝突的人；'static'：個人限制擋住的人；回傳選到的人
  const pickPerson = (key, kind) => page.evaluate(async ({ key, kind }) => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), K = window.__kit, pool = key.split(':')[0];
    const t = K.last.solutions[pool].tasks.find(x => x.key === key), staff = K.last.m.staff[pool];
    document.querySelector(`[data-assign="${key}"]`).click(); await wait(50);
    const sel = document.getElementById('assignAll'), groups = [...sel.querySelectorAll('optgroup')];
    const bad = groups.filter(g => g.label.startsWith('目前'));
    for (const o of bad.flatMap(g => [...g.querySelectorAll('option')])) {
      const p = staff.find(x => x.key === o.value), fixed = !!K.staticReason(p, t);
      if ((kind === 'static') !== fixed) continue;
      sel.value = o.value; sel.dispatchEvent(new Event('change')); await wait(20);
      return { id: p.id, name: p.name, offer: !!document.querySelector('#assignSwaps .assign-force'), text: document.getElementById('assignSwaps').textContent };
    }
    return null;
  }, { key, kind });
  const force = (op, by, reason) => page.evaluate(async ({ op, by, reason }) => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    document.getElementById('assignOperator').value = op;
    document.getElementById('forceApprover').value = by; document.getElementById('forceReason').value = reason;
    document.getElementById('forceApply').click(); await wait(200);
    return document.getElementById('assignInfo').textContent;
  }, { op, by, reason });
  try {
    await K.loadDemo(page); await K.schedule(page); await results();
    const key = await makeHole();
    ok('清空一班當作缺班', !!key, key || '找不到可以清空的班');
    if (!key) throw Error('沒有缺班可測');
    const X = await pickPerson(key, 'conflict');
    ok('缺班選了「和自己其他班衝突」的人：出現強制補人', X && X.offer, X ? `${X.id}：${X.text.slice(0, 80)}` : '找不到這樣的人');
    if (!X || !X.offer) throw Error('沒有例外補人區塊');
    const msg = await force('', '', '');
    ok('沒填操作者不能補', /本次操作者/.test(msg) && await page.evaluate(k => !window.__kit.last.solutions.door.res.get(k), key), msg);
    await force('測試', '', '');
    const dump = await K.dumpSchedule(page), v = verifySchedule(dump);
    const strict = verifySchedule({ ...dump, forced: {} });
    const t = dump.door.tasks.find(x => x.key === key);
    const card = await page.evaluate(k => { const b = document.querySelector(`[data-assign="${k}"]`), c = b && b.closest('.shift-card'); return c ? { forced: c.classList.contains('forced'), text: c.textContent } : null; }, key);
    const logged = await page.evaluate(() => Object.values(localStorage).some(v => String(v).includes('強制補人')));
    ok('補上後：班表標示例外、巡檢與驗算都通過、寫入變更紀錄',
      t.who === X.id && card && card.forced && /例外/.test(card.text) && dump.audit.length === 0 && v.length === 0 && logged,
      `班次 ${t.who}，標示 ${card && card.forced}，巡檢 ${dump.audit.length}，驗算 ${v.length}，紀錄 ${logged}`);
    ok('拿掉例外登記時驗算會抓到違規（確實有豁免）', strict.some(x => x.detail.startsWith(X.id)), strict.map(x => x.kind).join('、'));
    const note = await page.evaluate(() => document.getElementById('coverageNote').textContent);
    ok('班表說明寫出強制補人班數', /1 班已強制補人/.test(note), note);

    await page.reload(); await page.waitForTimeout(1500); await results();
    const after = await K.dumpSchedule(page);
    ok('重新整理後例外仍在、仍通過巡檢', after && after.door.tasks.find(x => x.key === key).who === X.id && after.audit.length === 0 && after.forced[key] && after.forced[key].id === X.id,
      after ? `班次 ${after.door.tasks.find(x => x.key === key).who}，巡檢 ${after.audit.length}` : '班表沒有載入');

    // 已經有人的班：也提供強制補人
    const taken = await page.evaluate(() => { const sol = window.__kit.last.solutions.door; const b = [...document.querySelectorAll('#daySchedule [data-assign]')].find(x => x.dataset.assign.startsWith('door:') && sol.res.get(x.dataset.assign) && !window.__kit.forced()[x.dataset.assign]); return b && b.dataset.assign; });
    const onTaken = taken && await pickPerson(taken, 'conflict');
    if (onTaken) ok('已經有人的班也提供強制補人', onTaken.offer, onTaken.text.slice(0, 60));
    // 休假等個人限制：也能強制補（找得到這樣的人才測）
    await page.evaluate(() => document.getElementById('assignCancel').click());
    const hole2 = await makeHole();
    const fixed = hole2 && await pickPerson(hole2, 'static');
    if (fixed) {
      await force('測試', '測試連長', '人力不足');
      const d2 = await K.dumpSchedule(page), v2 = verifySchedule(d2), s2 = verifySchedule({ ...d2, forced: { [key]: d2.forced[key] } });
      ok('休假等個人限制也能強制補：巡檢與驗算都通過', fixed.offer && d2.door.tasks.find(x => x.key === hole2).who === fixed.id && d2.audit.length === 0 && v2.length === 0 && s2.some(x => x.detail.startsWith(fixed.id)),
        `${fixed.text.slice(0, 40)}；巡檢 ${d2.audit.length}，驗算 ${v2.length}，拿掉這筆例外時驗算 ${s2.length}`);
      await page.evaluate(async k => {   // 取消這筆，後面只留第一筆例外
        const wait = ms => new Promise(r => setTimeout(r, ms));
        document.querySelector(`[data-assign="${k}"]`).click(); await wait(50);
        document.getElementById('assignOperator').value = '測試'; document.getElementById('assignForcedCancel').click(); await wait(150);
      }, hole2);
    }

    // 取消例外補人
    const cancelled = await page.evaluate(async k => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      document.querySelector(`[data-assign="${k}"]`).click(); await wait(50);
      const box = document.getElementById('assignForced'), shown = !box.hidden;
      document.getElementById('assignOperator').value = '測試'; document.getElementById('assignForcedCancel').click(); await wait(150);
      return { shown, who: window.__kit.last.solutions.door.res.get(k)?.id || null, left: Object.keys(window.__kit.forced()).length };
    }, key);
    ok('取消強制補人：變回缺班', cancelled.shown && cancelled.who === null && cancelled.left === 0, JSON.stringify(cancelled));

    // 再補一次，然後按一鍵排班
    const again = await pickPerson(key, 'conflict');
    if (again && again.offer) await force('測試', '測試連長', '再測一次');
    const before = await page.evaluate(() => Object.keys(window.__kit.forced()).length);
    dialogs.length = 0;
    await K.schedule(page);
    const end = await K.dumpSchedule(page);
    ok('有強制補人時一鍵排班：先詢問、取消再排', before === 1 && dialogs.some(d => /強制補人/.test(d)) && Object.keys(end.forced).length === 0 && end.audit.length === 0 && verifySchedule(end).length === 0,
      `排班前例外 ${before}，詢問 ${dialogs.length}，排班後例外 ${Object.keys(end.forced).length}，巡檢 ${end.audit.length}`);
  } catch (e) { ok('流程執行', false, e.stack.split('\n').slice(0, 2).join(' ')); }
  if (errors.length) ok('頁面沒有錯誤', false, errors[0]);
  await page.close();
  return steps;
}

module.exports = { forcedFlow };
