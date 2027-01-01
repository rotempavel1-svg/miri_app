// הבמה המדומה: הקוד האמיתי של הבקר (bama/bama.ino, בלי שינוי) בתוך לוח, מנועים ומתגים מדומים.
// הידור: sim/build.sh. התוצאה היא sim/stage.js, שרץ בדפדפן.
#include <stdint.h>
#include <stddef.h>

extern "C" {
void *memset(void *p, int v, size_t n) { uint8_t *b = (uint8_t *)p; while (n--) *b++ = v; return p; }
void *memcpy(void *d, const void *s, size_t n) { uint8_t *a = (uint8_t *)d; const uint8_t *b = (const uint8_t *)s; while (n--) *a++ = *b++; return d; }
}
static char *strcpy(char *d, const char *s) { char *r = d; while ((*d++ = *s++)) {} return r; }
static int toupper(int c) { return c >= 'a' && c <= 'z' ? c - 32 : c; }
static double fabs(double v) { return __builtin_fabs(v); }
static long labs(long v) { return v < 0 ? -v : v; }
// מספיק לפקודות של הבמה: סימן, ספרות ונקודה. בלי 1e9 ו-nan
static double strtod(const char *s, char **end) {
  const char *p = s; double v = 0, f = 1; bool neg = false, any = false;
  if (*p == '-' || *p == '+') neg = *p++ == '-';
  while (*p >= '0' && *p <= '9') { v = v * 10 + (*p++ - '0'); any = true; }
  if (*p == '.') { p++; while (*p >= '0' && *p <= '9') { f /= 10; v += (*p++ - '0') * f; any = true; } }
  *end = (char *)(any ? p : s);
  return neg ? -v : v;
}

#define HIGH 1
#define LOW 0
#define OUTPUT 1
#define INPUT_PULLUP 2
enum { A0 = 14, A1, A2 };
class __FlashStringHelper;
#define F(x) reinterpret_cast<const __FlashStringHelper *>(x)

// ----- שעון. micros מזיז את המנועים, millis מודד המתנות. בהרצה מהירה רק micros רץ מהר, וכלל ה-K נשאר בזמן אמיתי -----
static double motorUs = 0, wallUs = 0, speed = 1;
static void tick(double us) { motorUs += us; wallUs += us / speed; }
static unsigned long micros() { return (uint32_t)(uint64_t)motorUs; }
static unsigned long millis() { return (uint32_t)(uint64_t)(wallUs / 1000); }
static void delay(unsigned long ms) { tick(ms * 1000.0 * speed); }

// ----- קו התקשורת -----
static char inBuf[256], outBuf[4096];
static int inA = 0, inB = 0, outN = 0;
static void put(char c) { if (outN < (int)sizeof(outBuf)) outBuf[outN++] = c; }
struct Stream {
  int available() { return inA != inB; }
  int read() { if (inA == inB) return -1; char c = inBuf[inA]; inA = (inA + 1) % 256; return c; }
  void print(char c) { put(c); }
  void print(const __FlashStringHelper *f) { for (const char *s = reinterpret_cast<const char *>(f); *s; s++) put(*s); }
  void print(double v, int d) {
    long m = 1; for (int i = 0; i < d; i++) m *= 10;
    if (v < 0) { put('-'); v = -v; }
    long n = (long)(v * m + 0.5); char b[12]; int k = 0;
    for (long w = n / m; k == 0 || w; w /= 10) b[k++] = '0' + w % 10;
    while (k) put(b[--k]);
    if (d) { put('.'); for (long q = m / 10; q; q /= 10) put('0' + n / q % 10); }
  }
  void println() { put('\n'); }
  template <class T> void println(T v) { print(v); println(); }
  void println(double v, int d) { print(v, d); println(); }
};
struct SerialT : Stream { void begin(long) {} };
static SerialT Serial;

// ----- הזיכרון שנשמר בלי חשמל -----
static uint8_t ee[8192];
struct EE {
  uint16_t length() { return sizeof(ee); }
  template <class T> void get(int i, T &t) { memcpy(&t, ee + i, sizeof(T)); }
  template <class T> void put(int i, const T &t) { memcpy(ee + i, &t, sizeof(T)); }
};
static EE EEPROM;

// ----- המכניקה, כמו ב-claude/v4/v4-simulations.sh: המיקום נמדד מהמתח שמגיע לסלילים, לא מהמונה של הקוד -----
static const double SPM = 4075.77 / 1.25;
static const int TURN[3] = { -1, -1, 1 }, HOMEWARD[3] = { -1, -1, 1 };
static const double STOP_LO[3] = { -36.5, -36.5, -32 }, STOP_HI[3] = { 36.5, 36.5, 36.5 }, SWITCH_AT[3] = { -34.5, -34.5, 34.5 };
static double phys[3] = { 0, 0, 0 };
static int ph[3] = { 0, 0, 0 }, cut[3] = { 0, 0, 0 };
static uint8_t coils[3] = { 0, 0, 0 };
static bool sw[3] = { false, false, false };
static void pinMode(int, int) {}
static int digitalRead(int p) {
  int a = p - A0;
  if (a < 0 || a > 2) return 0;
  if (cut[a]) return 1;
  double at = phys[a] / SPM * HOMEWARD[a], s = SWITCH_AT[a] * HOMEWARD[a];
  sw[a] = sw[a] ? at > s - 0.35 : at >= s;
  return sw[a];
}
static void digitalWrite(int p, int v) {
  int a = (p - 2) / 4, i = (p - 2) % 4;
  if (v) coils[a] |= 1 << i; else coils[a] &= ~(1 << i);
  static const uint8_t C[8] = { 1, 3, 2, 6, 4, 12, 8, 9 };
  for (int k = 0; k < 8; k++) if (C[k] == coils[a]) {
    int d = (k - ph[a] + 8) % 8, s = d < 4 ? d : d > 4 ? d - 8 : 0;
    ph[a] = k;
    double n = phys[a] + s * TURN[a];
    if (n >= STOP_LO[a] * SPM && n <= STOP_HI[a] * SPM) phys[a] = n;
    return;
  }
}

namespace fw {
#include "../bama/bama.ino"
}

#define API extern "C" __attribute__((visibility("default")))
API void boot() { fw::setup(); }
API void feed(int c) { inBuf[inB] = c; inB = (inB + 1) % 256; }
API char *out() { return outBuf; }
API int outLen() { int n = outN; outN = 0; return n; }
API void run(double ms) { double end = wallUs + ms * 1000; while (wallUs < end) { fw::loop(); tick(16); } }
API void setSpeed(double s) { speed = s; }
API void cutWire(int a, int on) { cut[a] = on; }
API double where(int a) { return phys[a] / SPM; }
API uint8_t *eeprom() { return ee; }
// אחרי הפסקת חשמל: הבמה נשארת איפה שעמדה
API void stand(int a, double mm) { phys[a] = (double)(long)(mm * SPM + (mm >= 0 ? 0.5 : -0.5)); }
// להדגמה בלבד: מעמיד ציר במקום, כאילו כבר אופס
API void place(int a, double mm) {
  if (fw::state != fw::ST_IDLE) return;
  fw::pos[a] = fw::steps(mm); phys[a] = fw::pos[a]; sw[a] = false; fw::homed |= 1 << a; fw::save(true);
}
