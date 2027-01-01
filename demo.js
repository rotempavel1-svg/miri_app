// מחבר את המסך לבמה המדומה: הקוד האמיתי של הבקר, מהודר לדפדפן (sim/).
// הדף test.html לוחץ על demo.* כדי ליצור ניתוקים ותקלות.
const demo = window.demo = {
  delay: 40,            // השהיה של הרשת לכל כיוון, באלפיות שנייה. ניחוש
  connected: true, powered: true, speed: 1, log: [], onlog: null, cut: [0, 0, 0],
  async power(on) {
    // כיבוי: הזיכרון והמיקום נשארים, כל השאר מתחיל מחדש
    const old = this.w, keep = old && { ee: new Uint8Array(old.memory.buffer, old.eeprom(), 8192).slice(), at: [0, 1, 2].map(a => old.where(a)) };
    this.powered = false;
    if (!on) return;
    const { instance } = await WebAssembly.instantiate(Uint8Array.from(atob(STAGE_WASM), c => c.charCodeAt(0)), {});
    const w = this.w = instance.exports;
    if (keep) { new Uint8Array(w.memory.buffer, w.eeprom(), 8192).set(keep.ee); keep.at.forEach((mm, a) => w.stand(a, mm)); }
    else { new Uint8Array(w.memory.buffer, w.eeprom(), 8192).fill(255); }
    this.cut.forEach((c, a) => w.cutWire(a, c));
    w.setSpeed(this.speed);
    w.boot();
    if (!keep) for (let a = 0; a < 3; a++) w.place(a, 0);      // מתחילים אחרי איפוס, באמצע
    this.last = performance.now();
    this.powered = true;
  },
  send(line) {
    this.note('>', line);
    setTimeout(() => { if (this.connected && this.powered) for (const c of line + '\n') this.w.feed(c.charCodeAt(0)); }, this.delay);
  },
  step() {
    const t = performance.now(), dt = Math.min(t - this.last, 1500);
    this.last = t;
    if (!this.powered) return;
    this.w.run(dt);
    const n = this.w.outLen();
    if (!n) return;
    const text = new TextDecoder().decode(new Uint8Array(this.w.memory.buffer, this.w.out(), n).slice());
    for (const line of text.split('\n')) if (line) setTimeout(() => { if (this.connected) { this.note('<', line); heard(line); } }, this.delay);
  },
  note(way, line) { this.log.push(way + ' ' + line); if (this.log.length > 400) this.log.shift(); if (this.onlog) this.onlog(way, line); },
  setSpeed(s) { this.speed = s; if (this.w) this.w.setSpeed(s); },
  wire(a, on) { this.cut[a] = on ? 1 : 0; this.w.cutWire(a, this.cut[a]); },
  place(x, y, z) { [x, y, z].forEach((mm, a) => this.w.place(a, mm)); },
  where() { return [0, 1, 2].map(a => this.w.where(a)); }
};
demo.power(true).then(() => { setInterval(() => demo.step(), 20); start(demo); });
