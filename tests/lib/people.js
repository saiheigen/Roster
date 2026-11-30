'use strict';
// 給被排的人：個人班表連結（加入行事曆）
//   1. 個人班表分享附上的連結，打開後列出的班次和工作台一致
//   2. 下載的 .ics：每班一個事件、時間正確（台灣時間換成 UTC）、每行不超過 75 位元組、有提醒
//   3. 全單位班表連結：長度可傳 LINE、搜尋姓名看到自己的班、依日期查看、再次打開記得上次查的人
//   4. 連結附上休假、督伙、值星等：查人時列出本月紀錄，依日期查看列出當天勤務；取消勾選則不附上
const fs = require('fs');

async function peopleFeatures(K, target) {
  const steps = [], ok = (name, cond, detail = '') => steps.push({ name, ok: !!cond, detail: String(detail) });
  const { page, errors } = await K.open(target);
  const fileUrl = page.url().split('#')[0];
  const local = url => url.replace(/^https:\/\/saiheigen\.github\.io\/Roster\//, fileUrl);
  try {
    await K.loadDemo(page); await K.schedule(page);
    const dump = await K.dumpSchedule(page);
    const month = await page.evaluate(() => document.getElementById('month').value);
    // 範例名冊格式：編號、級職、姓名、性別（以 Tab 分隔）
    const roster = await page.evaluate(() => ['door', 'officer'].flatMap(pool => document.getElementById(pool).value.split('\n').filter(Boolean).map(l => { const f = l.split('\t'); return { pool, id: f[0], rank: f[1], name: f[2] }; })));

    // 1. 個人班表文字附上連結
    await page.evaluate(() => { const c = document.getElementById('shareConsent'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.evaluate(() => { document.getElementById('personShareScope').value = 'all'; document.getElementById('personShareLinks').checked = true; document.getElementById('personShareCopy').click(); });
    await page.waitForTimeout(400);
    const text = await page.evaluate(() => document.getElementById('personShareText').value);
    const links = [...text.matchAll(/https:\/\/saiheigen\.github\.io\/Roster\/#my=[A-Za-z0-9_-]+/g)].map(m => m[0]);
    const withShifts = ['door', 'officer'].reduce((n, pool) => n + dump[pool].people.filter(p => dump[pool].tasks.some(t => t.who === p.id)).length, 0);
    ok('個人班表附上行事曆連結', links.length === withShifts, `連結 ${links.length}，有班的人 ${withShifts}`);

    // 找一位有夜哨（22 時開始）的大門人員，打開他的連結
    const decode = l => JSON.parse(Buffer.from(l.split('#my=')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    const door = dump.door, payloads = links.map(l => ({ l, d: decode(l) })).filter(x => x.d.k === 'door');
    const pick = payloads.find(x => x.d.s.some(e => e[1] === 22)) || payloads[0];
    const link = pick.l, data = pick.d, person = { id: roster.find(r => r.name === data.n && r.pool === 'door').id, name: data.n };
    const mine = door.tasks.filter(t => t.who === person.id);
    ok('連結長度適合傳 LINE', link.length < 1200, link.length + ' 字元');
    const browser = page.context().browser();
    const my = await browser.newPage(); const myErrors = []; my.on('pageerror', e => myErrors.push(e.message));
    await my.goto(local(link)); await my.waitForTimeout(800);
    const shown = await my.evaluate(() => ({ mini: document.documentElement.classList.contains('mini-mode'), items: document.querySelectorAll('.mini-shift:not(.mini-event)').length, title: document.querySelector('.mini-head h1')?.textContent || '', workbench: [...document.body.children].filter(e => e.id !== 'miniPage' && e.offsetParent !== null).length }));
    ok('個人班表頁列出的班次和工作台一致，且不顯示工作台', shown.mini && shown.items === mine.length && data.s.length === mine.length && shown.title.includes(person.name) && shown.workbench === 0, `頁面 ${shown.items} 班，工作台 ${mine.length} 班，其他可見區塊 ${shown.workbench}`);

    // 2. 行事曆檔
    const [dl] = await Promise.all([my.waitForEvent('download', { timeout: 10000 }), my.click('.mini-primary')]);
    const ics = fs.readFileSync(await dl.path(), 'utf8');
    const events = ics.split('BEGIN:VEVENT').length - 1;
    const tooLong = ics.split('\r\n').filter(l => Buffer.byteLength(l) > 75).length;
    const night = data.s.find(e => e[1] === 22);
    let timeOk = true, detail = '';
    if (night) { // 第 1 班 22–24 是前一天晚上：12/12 第 1 班＝12/11 22:00 台灣時間＝12/11 14:00 UTC
      const prev = new Date(Date.UTC(Number(data.m.slice(0, 4)), Number(data.m.slice(5, 7)) - 1, night[0] - 1));
      const d = prev.toISOString().slice(0, 10).replace(/-/g, ''); timeOk = ics.includes('DTSTART:' + d + 'T140000Z'); detail = '第 1 班 ' + night[0] + ' 日 → ' + d + 'T140000Z';
    }
    ok('行事曆檔：每班一個事件、時間與提醒正確', events === mine.length && timeOk && ics.includes('TRIGGER:-PT30M') && /^BEGIN:VCALENDAR\r\n/.test(ics) && ics.endsWith('END:VCALENDAR\r\n'), `事件 ${events}／${mine.length}；${detail}`);
    ok('行事曆檔：每行不超過 75 位元組（中文已折行）', tooLong === 0, tooLong + ' 行過長');
    if (myErrors.length) ok('個人班表頁沒有錯誤', false, myErrors[0]);
    await my.close();


    // 3. 全單位班表連結（分享唯讀班表 › 複製班表連結）
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.evaluate(() => document.getElementById('shareLink').click());
    await page.waitForTimeout(1200);
    let msg = await page.evaluate(async () => { try { return await navigator.clipboard.readText(); } catch (_) { return ''; } });
    if (!/#roster=/.test(msg)) msg = await page.evaluate(() => document.getElementById('shareLinkText').value);
    const rosterUrl = (msg.match(/https:\/\/\S+#roster=[A-Za-z0-9_-]+/) || [''])[0];
    ok('全單位班表連結：已複製且長度可傳 LINE（單則上限約 5000 字）', rosterUrl && msg.length < 4500, `訊息 ${msg.length} 字元：${msg.split('\n')[0]}`);
    const rv = await page.context().browser().newPage(); const rvErrors = []; rv.on('pageerror', e => rvErrors.push(e.message));
    await rv.goto(local(rosterUrl)); await rv.waitForTimeout(1000);
    const target = { id: door.people[5].id, name: roster.find(r => r.id === door.people[5].id).name };
    await rv.fill('.mini-field input', target.name); await rv.waitForTimeout(200);
    const hit = await rv.$$eval('.mini-person', bs => bs.map(b => b.textContent));
    await rv.click('.mini-person >> nth=0'); await rv.waitForTimeout(400);
    const n = await rv.$$eval('.mini-shift:not(.mini-event)', x => x.length), want = door.tasks.filter(t => t.who === target.id).length;
    const head = await rv.evaluate(() => document.querySelector('.mini-head h1').textContent);
    ok('全單位班表連結：搜尋姓名後列出的班次和工作台一致', head.includes(target.name) && n === want && hit.length >= 1, `搜尋到 ${hit.length} 人；頁面 ${n} 班，工作台 ${want} 班`);
    // 依日期：第 1 天大門＋安官的班數
    await rv.click('.mini-back'); await rv.click('.mini-tabs button >> nth=1'); await rv.waitForTimeout(300);
    const first = Math.min(...door.tasks.map(t => t.day));
    const dayRows = await rv.$$eval('.mini-day-list .mini-shift:not(.mini-event)', x => x.length);
    const wantDay = door.tasks.filter(t => t.day === first).length + dump.officer.tasks.filter(t => t.day === first).length;
    ok('全單位班表連結：依日期查看列出當天所有班', dayRows === wantDay, `頁面 ${dayRows} 班，工作台 ${wantDay} 班`);
    // 第二次打開：直接顯示上次查的人
    await rv.goto('about:blank'); await rv.goto(local(rosterUrl)); await rv.waitForTimeout(1000);
    const again = await rv.evaluate(() => document.querySelector('.mini-head h1')?.textContent || '');
    ok('全單位班表連結：再次打開直接顯示上次查的人', again.includes(target.name), again);
    // 4. 休假與其他勤務
    const first0 = Math.min(...door.tasks.map(t => t.day)), last0 = Math.max(...door.tasks.map(t => t.day));
    const inMonth = e => ['休假', '受訓', '值星', '督伙', '夜查', '車勤', '業參日'].includes(e.type) && e.end >= first0 && e.start <= last0;
    const withEv = [...door.people, ...dump.officer.people].find(p => p.events.some(inMonth) && roster.find(r => r.id === p.id));
    if (withEv) {
      const nm = roster.find(r => r.id === withEv.id).name, types = [...new Set(withEv.events.filter(inMonth).map(e => e.type))];
      await rv.evaluate(() => { const b = document.querySelector('.mini-back'); if (b) b.click(); });
      await rv.click('.mini-tabs button >> nth=0'); await rv.fill('.mini-field input', nm); await rv.waitForTimeout(200);
      await rv.click('.mini-person >> nth=0'); await rv.waitForTimeout(300);
      const evText = await rv.$$eval('.mini-event', x => x.map(e => e.textContent));
      ok('查人時列出本月的休假與其他勤務', types.every(t => evText.some(s => s.includes(t))), `${nm}：紀錄 ${types.join('、')}；頁面 ${evText.length} 筆`);
    }
    const duty = dump.officer.people.flatMap(p => p.events.filter(e => (e.type === '督伙' || e.type === '值星') && e.start >= first0 && e.start <= last0).map(e => ({ p, e })))[0];
    if (duty) {
      const dom = Number(new Date(duty.e.start * 86400000).toISOString().slice(8, 10)), nm = roster.find(r => r.id === duty.p.id)?.name;
      await rv.evaluate(() => { const b = document.querySelector('.mini-back'); if (b) b.click(); });
      await rv.click('.mini-tabs button >> nth=1'); await rv.selectOption('.mini-field select', String(dom)); await rv.waitForTimeout(200);
      const txt = await rv.$$eval('.mini-day-list .mini-event', x => x.map(e => e.textContent).join('｜'));
      ok('依日期查看列出當天的督伙、值星等', txt.includes(duty.e.type) && txt.includes(nm), `${dom} 日：${txt.slice(0, 80)}`);
    }
    if (rvErrors.length) ok('全單位班表頁沒有錯誤', false, rvErrors[0]);
    await rv.close();
    // 取消勾選：連結不附上
    await page.evaluate(() => { const c = document.getElementById('shareEvents'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('shareLink').click(); });
    await page.waitForTimeout(1200);
    let msg2 = await page.evaluate(async () => { try { return await navigator.clipboard.readText(); } catch (_) { return ''; } });
    if (!/#roster=/.test(msg2) || msg2 === msg) msg2 = await page.evaluate(() => document.getElementById('shareLinkText').value);
    const url2 = (msg2.match(/https:\/\/\S+#roster=[A-Za-z0-9_-]+/) || [''])[0];
    const noEv = url2 && await page.evaluate(async u => { const R = await RosterMini.unpackRoster(u.split('#roster=')[1]); return !R.e && !R.el; }, url2);
    ok('取消勾選後連結不附上休假與勤務', noEv && url2.length < rosterUrl.length, `附上 ${rosterUrl.length} 字元，不附上 ${url2.length} 字元`);
  } catch (e) { ok('流程執行', false, e.stack.split('\n').slice(0, 2).join(' ')); }
  if (errors.length) ok('工作台沒有頁面錯誤', false, errors[0]);
  await page.close();
  return steps;
}

module.exports = { peopleFeatures };
