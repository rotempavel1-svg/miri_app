// בודק את המסך מול הבמה המדומה (הקוד האמיתי של הבקר). הרצה: node tests/app.test.mjs
import http from 'http'; import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(f)); });
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await (process.env.BROWSER === 'webkit' ? webkit : chromium).launch();

let good = 0, bad = 0;
const T = (name, ok, note = '') => { ok ? good++ : bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} | ${name} | ${note}`); };
const errors = [];
async function open(size = { width: 393, height: 659 }) {
  const c = await browser.newContext({ viewport: size, hasTouch: true }); const p = await c.newPage();
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(url); await p.waitForFunction(() => state === 'IDLE' && shown === 'main' && now() - shownAt > 400);
  p.tap2 = id => p.evaluate(id => { const b = document.getElementById(id); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })); }, id);
  p.where = () => p.evaluate(() => demo.where());
  p.text = id => p.evaluate(id => document.getElementById(id).innerText.replace(/\s+/g, ' ').trim(), id);
  p.screen = () => p.evaluate(() => shown);
  p.idle = (ms = 60000) => p.waitForFunction(() => state === 'IDLE' && !busy() && now() > restUntil && !active, null, { timeout: ms });
  p.speed = n => p.evaluate(n => demo.setSpeed(n), n);
  return p;
}
const near = (a, b, t = 0.05) => a.every((v, i) => Math.abs(v - b[i]) <= t);
const show = a => a.map(v => v.toFixed(2)).join(' ');

{ // ----- המסך -----
  let all = true, note = '';
  for (const [w, h] of [[393, 659], [393, 852], [375, 553], [320, 454], [430, 932], [734, 343], [820, 1106]]) {
    const p = await open({ width: w, height: h });
    const r = await p.evaluate(() => { const q = [...document.querySelectorAll('#main button')]; let area = 0, fit = true, min = 1e9, font = 1e9;
      for (const b of q) { const k = b.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(b.firstChild); const t = g.getBoundingClientRect(); area += k.width * k.height; fit &&= t.width < k.width * 0.95 && t.height < k.height; min = Math.min(min, k.width, k.height); font = Math.min(font, parseFloat(getComputedStyle(b.firstChild).fontSize)); }
      return { n: q.length, fill: area / innerWidth / innerHeight, fit, min, font, scroll: document.documentElement.scrollHeight > innerHeight }; });
    all &&= r.n === 8 && r.fill > 0.85 && r.fit && !r.scroll; note += `${w}x${h}: ${(r.fill * 100).toFixed(0)}%, צד קצר ${r.min.toFixed(0)}, אות ${r.font.toFixed(0)}. `;
    await p.context().close();
  }
  T('שמונה ריבועים ממלאים את המסך, והכתב נכנס', all, note);
}
{ // ----- כיוונים, מרחק וזמן -----
  const p = await open(); let ok = true, note = '';
  let t = Date.now(); await p.tap2('right'); await p.waitForTimeout(300);
  const label = await p.text('right'), other = await p.evaluate(() => document.getElementById('up').className);
  await p.idle(); t = (Date.now() - t) / 1000; const a = await p.where();
  T('לחיצה אחת ימינה במהירות אמיתית: 5 מ"מ', near(a, [5, 0, 0]) && label === 'עצירה' && other === 'off', `${show(a)}, ${t.toFixed(1)} שניות כולל מנוחה`);
  await p.speed(20); let want = [5, 0, 0];
  for (const [id, x, d] of [['left', 0, -5], ['up', 2, 5], ['down', 2, -5], ['far', 1, -5], ['near', 1, 5]]) { await p.tap2(id); await p.waitForTimeout(150); await p.idle(); want[x] += d; const w = await p.where(); ok &&= near(w, want); note += `${id} ${show(w)}; `; }
  T('שאר הכיוונים: הציר והצד הנכונים', ok, note);
  await p.context().close();
}
{ // ----- עצירה -----
  const p = await open();
  for (const [id, by] of [['right', 'right'], ['up', 'left'], ['near', 'reset']]) {
    await p.tap2(id); await p.waitForTimeout(2000); const a = await p.where(); await p.tap2(by); await p.waitForTimeout(250); const b = await p.where(); await p.waitForTimeout(1500); const c = await p.where();
    T(`באמצע "${id}", לחיצה על "${by}" עוצרת ולא עושה דבר נוסף`, near(b, c, 0.001) && near(a, b, 0.12) && await p.screen() === 'main', `עוד ${Math.max(...a.map((v, i) => Math.abs(b[i] - v))).toFixed(3)} מ"מ`);
  }
  let s = await p.where(); await p.tap2('right'); await p.waitForTimeout(120); await p.tap2('right'); await p.waitForTimeout(2500); let e = await p.where();
  T('לחיצה כפולה מהירה לא מבטלת את התנועה', e[0] - s[0] > 0.3, `${(e[0] - s[0]).toFixed(2)} מ"מ`);
  await p.speed(20); await p.waitForFunction(() => state === 'IDLE'); s = await p.where(); for (let i = 0; i < 3; i++) { await p.tap2('right'); await p.waitForTimeout(150); } await p.waitForTimeout(1500); e = await p.where();
  T('לחיצת עצירה שהגיעה רגע אחרי הסוף לא מתחילה תנועה חדשה', near(s, e, 0.001));
  await p.context().close();
}
{ // ----- קצה -----
  const p = await open(); await p.evaluate(() => demo.place(31, 31, 31)); await p.waitForTimeout(1300); await p.speed(20); let ok = true, note = '';
  for (const id of ['right', 'near', 'up']) { await p.tap2(id); await p.waitForTimeout(200); await p.idle(); await p.waitForTimeout(200); ok &&= (await p.text(id)).includes('זה הקצה'); }
  let w = await p.where(); for (const id of ['right', 'near', 'up']) { await p.tap2(id); await p.waitForTimeout(400); } const w2 = await p.where();
  T('בקצה הריבוע אומר "זה הקצה", ולחיצות נוספות לא עושות כלום', ok && near(w, [34, 34, 34]) && near(w, w2, 0.001), show(w));
  await p.tap2('left'); await p.waitForTimeout(150); await p.idle(); w = await p.where(); T('ומהקצה אפשר לחזור', near(w, [29, 34, 34]), show(w));
  await p.context().close();
}
{ // ----- ניתוק -----
  const p = await open(); await p.tap2('right'); await p.waitForTimeout(3000);
  const a = await p.where(); await p.evaluate(() => demo.connected = false); await p.waitForTimeout(1500); const b = await p.where(); await p.waitForTimeout(2000); const c = await p.where();
  T('ה-WiFi נופל באמצע תנועה: הבמה עוצרת לבד', near(b, c, 0.001) && b[0] - a[0] < 0.4, `עוד ${(b[0] - a[0]).toFixed(2)} מ"מ`);
  T('והמסך אומר "אין חיבור"', await p.screen() === 'lost', await p.text('lost'));
  await p.evaluate(() => demo.connected = true); await p.waitForTimeout(1500); const d = await p.where();
  T('החיבור חוזר: שמונת הריבועים חוזרים ושום דבר לא זז לבד', await p.screen() === 'main' && near(c, d, 0.001));
  await p.tap2('left'); await p.waitForTimeout(1500); const e = await p.where(); T('ואפשר להמשיך', e[0] < d[0] - 0.1);
  await p.tap2('left'); await p.idle();
  for (let i = 0; i < 6; i++) { await p.evaluate(() => demo.connected = false); await p.tap2('up'); await p.waitForTimeout(700); await p.evaluate(() => demo.connected = true); await p.waitForTimeout(2600); }
  await p.idle(); const f = await p.where(); await p.waitForTimeout(1500); T('לחיצות שהלכו לאיבוד ברשת לא מתבצעות אחר כך', near(e, f, 0.2) && near(f, await p.where(), 0.001), show(f));
  await p.context().close();
}
{ // ----- חוט קרוע -----
  const p = await open(); await p.tap2('right'); await p.waitForTimeout(1500); await p.evaluate(() => demo.wire(0, true)); await p.waitForTimeout(600);
  const a = await p.where(), s = await p.screen(), t = await p.text('fault'); await p.waitForTimeout(800);
  T('חוט של מתג נקרע באמצע תנועה: עוצר ומסביר', s === 'fault' && near(a, await p.where(), 0.001), t);
  await p.tap2('ok'); await p.waitForTimeout(1200); const r = await p.text('right'), u = await p.text('up');
  T('אחרי "הבנתי": הציר הזה צריך איפוס, השאר עובדים', r.includes('צריך איפוס') && u === 'למעלה', `${r} / ${u}`);
  await p.tap2('right'); await p.waitForTimeout(500); T('ולחיצה על ציר שלא אופס לא מזיזה', near(a, await p.where(), 0.001));
  await p.speed(20); await p.tap2('reset'); await p.waitForTimeout(500); await p.tap2('go'); await p.waitForFunction(() => shown === 'fault', null, { timeout: 60000 }); T('איפוס עם חוט קרוע: נגמר בהודעת תקלה', true);
  await p.context().close();
}
{ // ----- הפסקת חשמל ואיפוס -----
  const p = await open(); await p.evaluate(() => demo.place(12, -7, 5)); await p.waitForTimeout(1200); await p.tap2('up'); await p.waitForTimeout(1500);
  await p.evaluate(() => demo.power(false)); await p.waitForTimeout(3200); const l = await p.screen(); await p.evaluate(() => demo.power(true)); await p.waitForTimeout(1500);
  const t = await p.text('left'); T('החשמל נפל באמצע תנועה: אין חיבור, ואחר כך צריך איפוס', l === 'lost' && t.includes('צריך איפוס'), t);
  await p.tap2('reset'); await p.waitForTimeout(100); await p.tap2('cancel'); await p.waitForTimeout(500);
  T('איפוס שואל קודם, ולחיצה כפולה לא נוגעת בכפתור הבא', await p.screen() === 'ask', await p.text('ask'));
  await p.tap2('cancel'); await p.waitForTimeout(500); T('ביטול חוזר בלי לזוז', await p.screen() === 'main'); await p.waitForTimeout(700);
  await p.speed(20); await p.tap2('reset'); await p.waitForTimeout(500); const ask = await p.text('askTime'); let t0 = Date.now(); await p.tap2('go'); await p.waitForTimeout(600); const r = await p.text('running');
  await p.waitForFunction(() => job === 'center', null, { timeout: 90000 }); const corner = await p.where(); await p.idle(90000); const w = await p.where(); const min = (Date.now() - t0) / 1000 * 20 / 60;
  T('איפוס עד הסוף: עד המתגים, ואז חזרה לאמצע', near(corner, [-33.5, -33.5, 33.5], 0.6) && near(w, [0, 0, 0], 0.12), `פינה ${show(corner)}, בסוף ${show(w)}. ${r}`);
  T('הזמן שכתוב לפני האיפוס לא קצר מדי', parseInt(ask.match(/\d+/)[0]) >= min - 2.5, `${ask} בפועל כ-${min.toFixed(0)} דקות בהרצה מהירה, כולל המתנות של הדפדפן שנספרות פי 20`);
  await p.waitForTimeout(900); await p.tap2('reset'); await p.waitForTimeout(500); await p.tap2('go'); await p.waitForTimeout(1500); await p.tap2('halt'); await p.waitForTimeout(600); const h = await p.where(); await p.waitForTimeout(1000);
  T('עצירה באמצע איפוס', near(h, await p.where(), 0.001) && await p.screen() === 'main' && (await p.text('far')).includes('צריך איפוס'), await p.text('far'));
  await p.tap2('reset'); await p.waitForTimeout(500); await p.tap2('go'); await p.waitForFunction(() => job === 'center' && state === 'MOVING', null, { timeout: 90000 }); await p.waitForTimeout(500); await p.tap2('halt'); await p.waitForTimeout(500); const k = await p.where(); await p.waitForTimeout(1500);
  T('עצירה בזמן החזרה לאמצע', near(k, await p.where(), 0.001) && await p.screen() === 'main' && await p.text('far') !== '', show(k));
  await p.context().close();
}
{ // ----- ניתוק בזמן איפוס -----
  const p = await open(); await p.speed(20); await p.tap2('reset'); await p.waitForTimeout(500); await p.tap2('go'); await p.waitForTimeout(1500); await p.evaluate(() => demo.connected = false); await p.waitForTimeout(3000); const a = await p.where(); await p.waitForTimeout(500); const b = await p.where();
  T('ניתוק בזמן איפוס: הבמה ממשיכה, והמסך אומר איך עוצרים', !near(a, b, 0.1) && await p.screen() === 'lost', await p.text('lostText'));
  await p.evaluate(() => demo.connected = true); await p.waitForTimeout(1500); T('חיבור חוזר באמצע איפוס: מסך האיפוס עם עצירה', await p.screen() === 'running');
  await p.waitForFunction(() => shown === 'ask', null, { timeout: 90000 }); const c = await p.where(); await p.waitForTimeout(1500); const t = await p.text('askTitle');
  T('אחרי ניתוק לא חוזרים לאמצע בלי לשאול', near(c, await p.where(), 0.001) && t === 'לחזור לאמצע?', t);
  await p.tap2('go'); await p.waitForTimeout(500); await p.idle(90000); T('ואז חוזרים לאמצע', near(await p.where(), [0, 0, 0], 0.12), show(await p.where()));
  await p.context().close();
}
{ // ----- יציאה -----
  const p = await open(); await p.evaluate(() => window.close = () => {}); await p.tap2('right'); await p.waitForTimeout(1500); await p.tap2('exit'); await p.waitForTimeout(500); const a = await p.where(); await p.waitForTimeout(1500);
  T('יציאה באמצע תנועה עוצרת קודם', near(a, await p.where(), 0.001) && await p.screen() === 'closed', await p.text('closed'));
  const n = await p.evaluate(() => demo.log.length); await p.waitForTimeout(2500); T('ואחרי היציאה לא נשלח כלום', n === await p.evaluate(() => demo.log.length));
  await p.tap2('again'); await p.waitForTimeout(600); T('לחזור', await p.screen() === 'main'); await p.waitForTimeout(900);
  await p.tap2('left'); await p.waitForTimeout(1500); await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(300); const b = await p.where(); await p.waitForTimeout(1500);
  T('מעבר לאפליקציה אחרת באמצע תנועה עוצר מיד', near(b, await p.where(), 0.001));
  await p.context().close();
}
{ // ----- לחיצות אקראיות, עם תקלות. בכל רגע שהבמה זזה ויש חיבור, יש עצירה על המסך -----
  const p = await open(); await p.speed(8);
  const r = await p.evaluate(async () => {
    window.close = () => {}; let seed = 11; const R = n => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) % n; }; const wait = ms => new Promise(k => setTimeout(k, ms));
    let last = demo.where(), since = 0, worst = 0, taps = 0, moved = 0, two = 0;
    const eye = setInterval(() => { const w = demo.where(), d = w.map((v, i) => Math.abs(v - last[i])); last = w; const go = d.some(v => v > 1e-4); if (go) moved++; if (d.filter(v => v > 1e-4).length > 1) two++;
      const stop = shown === 'running' || (shown === 'main' && document.querySelector('#main .stop')); if (go && demo.connected && !isLost() && !stop && shown !== 'closed') { since = since || now(); worst = Math.max(worst, now() - since); } else since = 0; }, 25);
    for (let i = 0; i < 420; i++) {
      const s = document.querySelector('.screen:not([hidden])'), b = s.querySelectorAll('button'); b[R(b.length)].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })); taps++;
      const k = R(40); if (k === 0) demo.connected = false; else if (k < 8) demo.connected = true; if (k === 9) demo.wire(R(3), true); else if (k < 24) for (let a = 0; a < 3; a++) demo.wire(a, false); if (i % 12 === 0 && demo.powered && !demo.cut.some(c => c)) demo.place(R(60) - 30, R(60) - 30, R(56) - 28);   // שלא ייתקע ב"צריך איפוס"
      if (k === 30) { await demo.power(false); await wait(300); await demo.power(true); last = demo.where(); }
      await wait([60, 400, 900, 1500][R(4)]);
    }
    demo.connected = true; for (let a = 0; a < 3; a++) demo.wire(a, false); if (out) press('again'); await wait(1500); if (busy()) press(shown === 'running' ? 'halt' : 'up'); await wait(1500); clearInterval(eye);
    return { taps, moved, two, worst: Math.round(worst), busy: !!busy(), at: [shown, state, job, waiting > 0, stopping, mine] };
  });
  T('420 לחיצות אקראיות עם ניתוקים, חוטים קרועים והפסקות חשמל', r.worst < 400 && !r.busy && r.moved > 1500, `הכי הרבה זמן שהבמה זזה בלי עצירה על המסך: ${r.worst} אלפיות שנייה. דגימות בתנועה: ${r.moved}. בסוף: ${r.at}`);
  await p.context().close();
}
T('אין שגיאות בדף', errors.length === 0, errors.slice(0, 3).join(' '));
console.log(`${good} ok, ${bad} failed`);
await browser.close(); server.close(); process.exit(bad ? 1 : 0);
