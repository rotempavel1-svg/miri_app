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
  const cdp = await c.newCDPSession(p), at = async id => { const r = await p.evaluate(id => { const r = document.getElementById(id).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, id); return { x: r[0], y: r[1], id: 1 }; };
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  p.down = async id => touch('touchStart', [await at(id)]);
  p.move = (x, y) => touch('touchMove', [{ x, y, id: 1 }]);
  p.up = () => touch('touchEnd', []);
  p.cancel = () => touch('touchCancel', []);
  p.second = async (a, b) => touch('touchStart', [await at(a), { ...await at(b), id: 2 }]);
  p.tap2 = async id => { await p.down(id); await p.waitForTimeout(40); await p.up(); };
  p.hold = async (id, ms) => { await p.down(id); await p.waitForTimeout(ms); await p.up(); await p.idle(); };
  p.where = () => p.evaluate(() => demo.where());
  p.text = id => p.evaluate(id => document.getElementById(id).innerText.replace(/\s+/g, ' ').trim(), id);
  p.screen = () => p.evaluate(() => shown);
  p.idle = (ms = 60000) => p.waitForFunction(() => state === 'IDLE' && !busy(), null, { timeout: ms });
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
{ // ----- לוחצים וזה זז, עוזבים וזה עוצר -----
  const p = await open(); let ok = true, note = '';
  await p.down('right'); await p.waitForTimeout(3400); const a = await p.where(), other = await p.evaluate(() => [document.getElementById('up').className, document.getElementById('right').className]); await p.waitForTimeout(3400); const b = await p.where(); await p.up(); await p.waitForTimeout(250); const c = await p.where(); await p.waitForTimeout(1500); const d = await p.where();
  T('לחיצה רצופה ימינה: זז כל הזמן, ונעצר כשעוזבים', a[0] > 0.8 && b[0] - a[0] > 0.9 && near(c, d, 0.001) && c[0] - b[0] < 0.1 && other[0] === 'off' && other[1] === '', `אחרי 3.4 שניות ${a[0].toFixed(2)}, אחרי 6.8 ${b[0].toFixed(2)}, ואחרי העזיבה עוד ${(d[0] - b[0]).toFixed(3)} מ"מ`);
  let worst = 0; for (const id of ['left', 'up', 'down', 'far', 'near']) { const x = { left: 0, up: 2, down: 2, far: 1, near: 1 }[id], sign = { left: -1, up: 1, down: -1, far: -1, near: 1 }[id], s = await p.where(); await p.down(id); await p.waitForTimeout(2200); const m = await p.where(); await p.up(); await p.waitForTimeout(200); const e = await p.where(); await p.waitForTimeout(700); const f = await p.where();
    ok &&= (m[x] - s[x]) * sign > 0.3 && near(e, f, 0.001) && s.every((v, i) => i === x || Math.abs(v - f[i]) < 0.001); worst = Math.max(worst, Math.abs(f[x] - m[x])); note += `${id} ${((f[x] - s[x])).toFixed(2)}; `; }
  T('שאר הכיוונים: הציר והצד הנכונים, ונעצר כשעוזבים', ok && worst < 0.1, `${note}אחרי העזיבה עוד ${worst.toFixed(3)} מ"מ לכל היותר`);
  const s = await p.where(); for (let i = 0; i < 10; i++) { await p.tap2('right'); await p.waitForTimeout(120); } await p.waitForTimeout(600); const e = await p.where();
  T('עשר נגיעות קצרות: כמעט לא זז, ולא מצטבר', e[0] - s[0] < 0.5, `${(e[0] - s[0]).toFixed(3)} מ"מ`);
  await p.context().close();
}
{ // ----- לחיצה ארוכה -----
  const p = await open(); await p.speed(20);
  await p.evaluate(() => demo.place(-30, 0, 0)); await p.waitForTimeout(1200); await p.down('right'); await p.waitForTimeout(6000); const a = await p.where(); await p.up(); await p.waitForTimeout(600); const b = await p.where(); await p.waitForTimeout(600);
  T('לחיצה ארוכה ממשיכה מעבר ל-10 מ"מ', a[0] + 30 > 20 && near(b, await p.where(), 0.001), `זז ${(a[0] + 30).toFixed(1)} מ"מ בלחיצה אחת`);
  await p.down('near'); await p.waitForTimeout(4000); const c = await p.where(), t = await p.text('near'); await p.waitForTimeout(1500); const d = await p.where(); await p.up(); await p.idle();
  T('"קרוב" נעצר אחרי 5 מ"מ גם אם ממשיכים ללחוץ', near(c, [b[0], 5, 0], 0.02) && near(c, d, 0.001) && t.includes('לעזוב וללחוץ שוב'), `${c[1].toFixed(2)} מ"מ. ${t}`);
  await p.down('near'); await p.waitForTimeout(3500); const e = await p.where(); await p.up(); await p.idle(); T('ואחרי שעוזבים ולוחצים שוב, ממשיך', near(e, [b[0], 10, 0], 0.03), show(e));
  await p.context().close();
}
{ // ----- נגיעות לא רגילות -----
  const p = await open();
  await p.down('right'); await p.waitForTimeout(1200); await p.move(60, 60); const a = await p.where(); await p.waitForTimeout(1500); const b = await p.where(); await p.up(); await p.waitForTimeout(200); const c = await p.where(); await p.waitForTimeout(800);
  T('העט מחליק לריבוע אחר בלי להתרומם: אותו כיוון ממשיך, ונעצר כשעוזבים', b[0] - a[0] > 0.3 && near(c, await p.where(), 0.001) && Math.abs(c[1]) + Math.abs(c[2]) < 0.001);
  await p.down('right'); await p.waitForTimeout(1200); await p.cancel(); await p.waitForTimeout(200); const d = await p.where(); await p.waitForTimeout(1000); T('הטלפון מבטל את הנגיעה: נעצר', near(d, await p.where(), 0.001));
  await p.down('right'); await p.waitForTimeout(1200); await p.second('right', 'up'); await p.waitForTimeout(200); const e = await p.where(); await p.waitForTimeout(1000); T('נגיעה שנייה בזמן תנועה: נעצר, ולא ממשיך עד לחיצה חדשה', near(e, await p.where(), 0.001)); await p.up();
  await p.down('left'); await p.waitForTimeout(1500); await p.evaluate(() => dispatchEvent(new Event('blur'))); await p.waitForTimeout(200); const f = await p.where(); await p.waitForTimeout(1000); T('הדף מאבד את המיקוד: נעצר', near(f, await p.where(), 0.001)); await p.up();
  await p.down('left'); await p.waitForTimeout(1000); await p.up(); await p.down('up'); await p.waitForTimeout(1500); const g = await p.where(); await p.up(); T('מעבר מיד מכיוון לכיוון עובד', g[2] - f[2] > 0.2, `${(g[2] - f[2]).toFixed(2)} מ"מ`);
  await p.context().close();
}
{ // ----- קצה -----
  const p = await open(); await p.evaluate(() => demo.place(31, 31, 31)); await p.waitForTimeout(1300); await p.speed(20); let ok = true;
  for (const id of ['right', 'near', 'up']) { await p.hold(id, 2000); ok &&= (await p.text(id)).includes('זה הקצה'); }
  let w = await p.where(); for (const id of ['right', 'near', 'up']) await p.hold(id, 500); const w2 = await p.where();
  T('בקצה הריבוע אומר "זה הקצה", ולחיצות נוספות לא עושות כלום', ok && near(w, [34, 34, 34]) && near(w, w2, 0.001), show(w));
  await p.hold('left', 800); w = await p.where(); T('ומהקצה אפשר לחזור', w[0] < 33 && near(w, [w[0], 34, 34]), show(w));
  await p.context().close();
}
{ // ----- ניתוק -----
  const p = await open(); await p.down('right'); await p.waitForTimeout(3000);
  const a = await p.where(); await p.evaluate(() => demo.connected = false); await p.waitForTimeout(1500); const b = await p.where(); await p.waitForTimeout(2000); const c = await p.where();
  T('ה-WiFi נופל תוך כדי לחיצה: הבמה עוצרת לבד', near(b, c, 0.001) && b[0] - a[0] < 0.4, `עוד ${(b[0] - a[0]).toFixed(2)} מ"מ`);
  T('והמסך אומר "אין חיבור"', await p.screen() === 'lost', await p.text('lost'));
  await p.evaluate(() => demo.connected = true); await p.waitForTimeout(1500); const d = await p.where();
  T('החיבור חוזר והיא עדיין לוחצת: לא זז לבד, רק בלחיצה חדשה', await p.screen() === 'main' && near(c, d, 0.001)); await p.up();
  await p.hold('left', 1500); const e = await p.where(); T('ואפשר להמשיך', e[0] < d[0] - 0.1);
  await p.down('right'); await p.waitForTimeout(1000); await p.evaluate(() => demo.connected = false); await p.up(); const u = await p.where(); await p.waitForTimeout(1400); const v = await p.where(); await p.evaluate(() => demo.connected = true); await p.waitForTimeout(2500);
  T('עזבה בדיוק כשהרשת נפלה: נעצר בתוך שנייה ולא ממשיך', v[0] - u[0] < 0.4 && near(v, await p.where(), 0.001), `עוד ${(v[0] - u[0]).toFixed(2)} מ"מ`);
  for (let i = 0; i < 5; i++) { await p.evaluate(() => demo.connected = false); await p.tap2('up'); await p.waitForTimeout(700); await p.evaluate(() => demo.connected = true); await p.waitForTimeout(1500); }
  const f = await p.where(); await p.waitForTimeout(1500); T('לחיצות שהלכו לאיבוד ברשת לא מתבצעות אחר כך', near(v, f, 0.05) && near(f, await p.where(), 0.001), show(f));
  await p.context().close();
}
{ // ----- חוט קרוע -----
  const p = await open(); await p.down('right'); await p.waitForTimeout(1500); await p.evaluate(() => demo.wire(0, true)); await p.waitForTimeout(600);
  const a = await p.where(), s = await p.screen(), t = await p.text('fault'); await p.waitForTimeout(800);
  T('חוט של מתג נקרע באמצע תנועה: עוצר ומסביר', s === 'fault' && near(a, await p.where(), 0.001), t);
  await p.up(); await p.tap2('ok'); await p.waitForTimeout(1200); const r = await p.text('right'), u = await p.text('up');
  T('אחרי "הבנתי": הציר הזה צריך איפוס, השאר עובדים', r.includes('צריך איפוס') && u === 'למעלה', `${r} / ${u}`);
  await p.hold('right', 800); T('ולחיצה על ציר שלא אופס לא מזיזה', near(a, await p.where(), 0.001));
  await p.speed(20); await p.tap2('reset'); await p.waitForTimeout(500); await p.tap2('go'); await p.waitForFunction(() => shown === 'fault', null, { timeout: 60000 }); T('איפוס עם חוט קרוע: נגמר בהודעת תקלה', true);
  await p.context().close();
}
{ // ----- הפסקת חשמל ואיפוס -----
  const p = await open(); await p.evaluate(() => demo.place(12, -7, 5)); await p.waitForTimeout(1200); await p.down('up'); await p.waitForTimeout(1500);
  await p.evaluate(() => demo.power(false)); await p.waitForTimeout(3200); const l = await p.screen(); await p.evaluate(() => demo.power(true)); await p.waitForTimeout(1500); await p.up();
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
  const p = await open(); await p.evaluate(() => window.close = () => {}); await p.down('right'); await p.waitForTimeout(1500); await p.up(); await p.tap2('exit'); await p.waitForTimeout(500); const a = await p.where(); await p.waitForTimeout(1500);
  T('יציאה מיד אחרי תנועה: הבמה עומדת', near(a, await p.where(), 0.001) && await p.screen() === 'closed', await p.text('closed'));
  const n = await p.evaluate(() => demo.log.length); await p.waitForTimeout(2500); T('ואחרי היציאה לא נשלח כלום', n === await p.evaluate(() => demo.log.length));
  await p.tap2('again'); await p.waitForTimeout(600); T('לחזור', await p.screen() === 'main'); await p.waitForTimeout(900);
  await p.down('left'); await p.waitForTimeout(1500); await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(300); const b = await p.where(); await p.waitForTimeout(1500);
  T('מעבר לאפליקציה אחרת באמצע תנועה עוצר מיד', near(b, await p.where(), 0.001));
  await p.context().close();
}
{ // ----- לחיצות אקראיות עם תקלות. הבמה זזה רק כשמישהו לוחץ, או באיפוס עם עצירה על המסך -----
  const p = await open(); await p.speed(8);
  const r = await p.evaluate(async () => {
    window.close = () => {}; let seed = 11; const wait = ms => new Promise(k => setTimeout(k, ms));
    const R = n => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) % n; };
    const ev = (b, type) => b.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 5, pointerType: 'touch' }));
    let last = demo.where(), finger = false, freeAt = now(), cutAt = 0, free = 0, freeCut = 0, moved = 0, two = 0, near0 = null, nearMax = 0, presses = 0;
    const eye = setInterval(() => { const w = demo.where(), d = w.map((v, i) => Math.abs(v - last[i])), go = d.filter(v => v > 1e-4).length; if (near0 !== null) nearMax = Math.max(nearMax, w[1] - near0); last = w; if (!go) return; moved++; if (go > 1) two++;
      if (finger || shown === 'running' || job === 'home' || shown === 'lost' && job === 'home') return;
      const late = now() - freeAt; if (now() - cutAt < 3500) freeCut = Math.max(freeCut, late); else free = Math.max(free, late); }, 20);
    for (let i = 0; i < 250; i++) {
      const s = document.querySelector('.screen:not([hidden])'), q = s.querySelectorAll('button'), b = q[R(q.length)];
      if (b.id === 'near') near0 = demo.where()[1]; finger = true; presses++; ev(b, 'pointerdown');
      const k = R(40); if (k === 0) { demo.connected = false; cutAt = now(); } else if (k < 8 && !demo.connected) { demo.connected = true; cutAt = now(); } if (k === 9) demo.wire(R(3), true); else if (k < 24) for (let a = 0; a < 3; a++) demo.wire(a, false); if (k === 30) { cutAt = now(); await demo.power(false); await wait(300); await demo.power(true); last = demo.where(); }
      if (!demo.connected) cutAt = now();
      await wait([30, 300, 900, 2500][R(4)]); ev(b, R(5) ? 'pointerup' : 'pointercancel'); finger = false; freeAt = now(); await wait([20, 150, 500][R(3)]); near0 = null;
      if (i % 12 === 0 && demo.powered && !demo.cut.some(c => c)) { await wait(300); demo.place(R(60) - 30, R(60) - 30, R(56) - 28); last = demo.where(); }   // שלא ייתקע ב"צריך איפוס"
    }
    demo.connected = true; for (let a = 0; a < 3; a++) demo.wire(a, false); await wait(1500); if (out) press('again'); if (busy()) press('halt'); await wait(1500); clearInterval(eye);
    return { presses, moved, two, free: Math.round(free), freeCut: Math.round(freeCut), nearMax, busy: !!busy(), at: [shown, state, job, waiting > 0, stopping, mine] };
  });
  T('250 לחיצות אקראיות עם ניתוקים, חוטים קרועים והפסקות חשמל', r.free < 300 && r.freeCut < 1400 && r.nearMax < 5.05 && !r.busy && r.moved > 1500, `הכי הרבה זמן שזז אחרי שעזבו: ${r.free} אלפיות שנייה, ועם ניתוק ${r.freeCut}. הכי הרבה אליה בלחיצה אחת: ${r.nearMax.toFixed(2)} מ"מ. דגימות בתנועה: ${r.moved}. בסוף: ${r.at}`);
  await p.context().close();
}
T('אין שגיאות בדף', errors.length === 0, errors.slice(0, 3).join(' '));
console.log(`${good} ok, ${bad} failed`);
await browser.close(); server.close(); process.exit(bad ? 1 : 0);
