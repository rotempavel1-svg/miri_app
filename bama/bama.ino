/*
  במה שמזיזה טלפון ועט במילימטרים, לפי פקודות מאפליקציה.
  לוח: Arduino Uno R4 WiFi. הקוד רץ גם על Uno R3, אבל שם אין תקשורת אלחוטית.

  כרגע הפקודות מגיעות דרך כבל ה-USB. האפליקציה תשלח אותן שורות בדיוק, דרך Bluetooth או WiFi:
  כל מה שצריך להחליף אז הוא השורה של app, למטה.

  הפקודות (שורה אחת לכל פקודה, הטבלה המלאה בקובץ app-protocol.md):
    X5   X-2.5   ימינה / שמאלה, במילימטרים
    Y1   Y-3     אל המשתמשת / הרחק ממנה
    Z2   Z-2     למעלה / למטה
    K            "אני כאן". בפקודת תנועה מעל 1 מ"מ, בלי K לפחות פעם בשנייה הבמה עוצרת.
                 איפוס ובדיקת מנועים ממשיכים גם בלי K. S, או כל פקודה אחרת, עוצר אותם
    S            עצירה. גם כל פקודה אחרת באמצע תנועה עוצרת
    H  HX HY HZ  איפוס: נוסעים לאט עד מתג הגבול, וכך יודעים בדיוק איפה הציר
    ?            מצב: מיקום, ואילו מתגים לחוצים
    T            בדיקת מנועים, מילימטר לכל כיוון

  איך הבמה יודעת איפה היא:
  - אחרי איפוס היא סופרת צעדים, ולא מוכנה לצאת מהתחום, גם אם שולחים שוב ושוב.
  - פקודות לא נצברות. פקודה שמגיעה באמצע תנועה עוצרת אותה, ולא מתווספת.
  - המיקום נשמר בלוח גם בלי חשמל. אם החשמל נפל באמצע תנועה, צריך איפוס.
  - מתג שנלחץ במקום הלא נכון, או חוט שנקרע: עוצרים ומבקשים איפוס.
*/

#include <EEPROM.h>

// ===== מה שאולי תרצה לשנות =====

// המרחק הכי גדול בפקודה אחת, במילימטרים. אל המשתמשת פחות, כי העט בפה
const float MAX_MOVE_MM = 10.0;
const float MAX_CLOSER_MM = 5.0;
// תנועה עד המרחק הזה לא צריכה K. נוח לבדיקה מהמחשב
const float SHORT_MM = 1.0;
// כמה זמן מחכים ל-K, וכמה מחכים לפני תנועה אל המשתמשת. באלפיות שנייה
const unsigned int KEEP_MS = 1000;
const unsigned int CLOSER_WAIT_MS = 500;

// התחום המותר בכל ציר, מאמצע המהלך: ימינה-שמאלה, קרוב-רחוק, למעלה-למטה
const float MIN_MM[3] = { -34.0, -34.0, -30.0 };
const float MAX_MM[3] = { 34.0, 34.0, 34.0 };
// איפה הציר נמצא כשהמתג נלחץ, ולאיזה כיוון נוסעים אליו: שמאלה, הרחק ממנה, למעלה
const float HOME_MM[3] = { -34.5, -34.5, 34.5 };
const int8_t HOME_DIR[3] = { -1, -1, 1 };

// כיוון הסיבוב. אם ציר זז הפוך: להפוך את הסימן שלו
const int8_t DIRECTION[3] = { -1, -1, 1 };

// ===== מכאן אין צורך לגעת =====

Stream &app = Serial;

const float SCREW_PITCH_MM = 1.25;      // בורג M8 רגיל
const float STEPS_PER_TURN = 4075.77;   // מנוע 28BYJ-48, חצאי צעד
const float STEPS_PER_MM = STEPS_PER_TURN / SCREW_PITCH_MM;

// זמן בין צעדים, במיליוניות שנייה. מתחילים לאט ומאיצים
const unsigned int SLOW_US = 2000;
const unsigned int FAST_US = 1000;
const unsigned int RAMP_STEPS = 200;

const uint8_t X = 0, Y = 1, Z = 2;
const char AXIS[3] = { 'X', 'Y', 'Z' };
const uint8_t MOTOR_PINS[3][4] = { { 2, 3, 4, 5 }, { 6, 7, 8, 9 }, { 10, 11, 12, 13 } };
// מתג סגור לאדמה במצב רגיל (NC). לחוץ, או חוט קרוע: הפין עולה
const uint8_t SWITCH_PINS[3] = { A0, A1, A2 };
const uint8_t COILS[8] = { 0b0001, 0b0011, 0b0010, 0b0110, 0b0100, 0b1100, 0b1000, 0b1001 };

const float NEAR_HOME_MM = 3.0;         // רק כאן מותר למתג להיות לחוץ
const float RELEASE_MM = 6.0;           // הכי הרבה שנוסעים כדי לשחרר מתג
const float SEEK_MM = 78.0;             // הכי הרבה שמחפשים מתג
const float BACK_MM = 1.0;

enum State : uint8_t { ST_IDLE, ST_WAITING, ST_MOVING, ST_HOME_RELEASE, ST_HOME_SEEK, ST_HOME_BACK, ST_HOME_TOUCH, ST_HOME_LEAVE, ST_TESTING };
State state = ST_IDLE;

uint8_t axis = 0;
int8_t dir = 0;
uint8_t homeLeft = 0;                   // הצירים שעוד נשאר לאפס
uint8_t homed = 0;                      // סיבית לכל ציר
bool wasHomed = false;
long pos[3] = { 0, 0, 0 };              // בחצאי צעד, 0 הוא אמצע המהלך
uint8_t phase[3] = { 0, 0, 0 };
unsigned long done = 0, goal = 0;
unsigned long lastStepUs = 0, lastHeard = 0, waitSince = 0;
bool needsKeep = false, clipped = false;
uint8_t testLeg = 0;

uint8_t pressedMask = 0, rawMask = 0;
unsigned long rawSince = 0;

// רשומה אחת בזיכרון הקבוע, 16 בתים
struct Record { uint32_t n; int16_t p[3]; uint8_t flags; uint8_t spare; uint32_t sum; };
const uint8_t SAVED_AT_REST = 0x80;     // נשמר בעמידה, לא באמצע תנועה
const uint8_t SAVE_UNIT = 8;
uint32_t saves = 0;

char line[12];
uint8_t lineLen = 0;
bool lineBad = false;

long steps(float mm) { return (long)(mm * STEPS_PER_MM + (mm >= 0 ? 0.5 : -0.5)); }
float mm(long s) { return s / STEPS_PER_MM; }
bool pressed(uint8_t a) { return (pressedMask >> a) & 1; }

// ----- שמירת המיקום. כותבים בכל פעם למקום הבא בתור, כדי שהזיכרון לא יישחק -----
uint32_t sumOf(const Record &r) {
  uint32_t h = 2166136261UL;
  const uint8_t *b = (const uint8_t *)&r;
  for (uint8_t i = 0; i < sizeof(Record) - sizeof(r.sum); i++) h = (h ^ b[i]) * 16777619UL;
  return h;
}

uint16_t slots() { return EEPROM.length() / sizeof(Record); }

bool readSlot(uint32_t n, Record &r) {
  EEPROM.get((int)(n % slots()) * (int)sizeof(Record), r);
  return sumOf(r) == r.sum && r.n % slots() == n % slots();
}

void save(bool clean) {
  Record r;
  memset(&r, 0, sizeof(r));
  r.n = ++saves;
  r.flags = homed | (clean ? SAVED_AT_REST : 0);
  for (uint8_t a = 0; a < 3; a++) r.p[a] = pos[a] / SAVE_UNIT;
  r.sum = sumOf(r);
  EEPROM.put((int)(saves % slots()) * (int)sizeof(Record), r);
}

void restore() {
  Record r, best;
  bool any = false;
  for (uint16_t i = 0; i < slots(); i++)
    if (readSlot(i, r) && (!any || r.n > best.n)) { best = r; any = true; }
  if (!any) return;
  saves = best.n;
  // המקום הבא בתור צריך להכיל את הרשומה הישנה ביותר. אם לא, השמירה האחרונה נקטעה ואי אפשר לסמוך על המיקום
  bool whole = readSlot(saves + 1, r) ? r.n + slots() == saves + 1 : saves + 1 < slots();
  for (uint8_t a = 0; a < 3; a++) pos[a] = (long)best.p[a] * SAVE_UNIT;
  homed = whole && (best.flags & SAVED_AT_REST) ? best.flags & 7 : 0;
}

// ----- מנועים ומתגים -----
void coilsOff() {
  for (uint8_t a = 0; a < 3; a++)
    for (uint8_t i = 0; i < 4; i++) digitalWrite(MOTOR_PINS[a][i], LOW);
}

void stepOnce(uint8_t a, int8_t d) {
  phase[a] = (phase[a] + (d * DIRECTION[a] > 0 ? 1 : 7)) & 7;
  uint8_t c = COILS[phase[a]];
  for (uint8_t i = 0; i < 4; i++) digitalWrite(MOTOR_PINS[a][i], (c >> i) & 1);
  pos[a] += d;
}

unsigned int stepInterval(unsigned long n) {
  if (n >= RAMP_STEPS) return FAST_US;
  return SLOW_US - (unsigned long)(SLOW_US - FAST_US) * n / RAMP_STEPS;
}

void readSwitches() {
  uint8_t m = 0;
  for (uint8_t a = 0; a < 3; a++)
    if (digitalRead(SWITCH_PINS[a]) == HIGH) m |= 1 << a;
  if (m != rawMask) { rawMask = m; rawSince = millis(); }
  else if (m != pressedMask && millis() - rawSince >= 5) pressedMask = m;
}

// ----- תשובות -----
void sayPos() {
  app.print(F("POS"));
  for (uint8_t a = 0; a < 3; a++) {
    app.print(' ');
    app.print(AXIS[a]);
    if ((homed >> a) & 1) app.print(mm(pos[a]), 2);
    else app.print('?');
  }
  app.print(state == ST_IDLE ? F(" IDLE") : state == ST_MOVING || state == ST_WAITING ? F(" MOVING") : F(" HOMING"));
  if (pressedMask) app.print(F(" SW "));  // אילו מתגים לחוצים עכשיו
  for (uint8_t a = 0; a < 3; a++)
    if (pressed(a)) app.print(AXIS[a]);
  app.println();
}

void say(const __FlashStringHelper *what, uint8_t a) {
  app.print(what);
  app.print(' ');
  app.println(AXIS[a]);
}

void finish() {
  delay(10);  // המנוע מתייצב על הצעד האחרון לפני שמכבים אותו
  coilsOff();
  state = ST_IDLE;
  homeLeft = 0;
  save(true);
}

void lost(uint8_t a, const __FlashStringHelper *why) {
  homed &= ~(1 << a);
  finish();
  say(why, a);
}

void begin(State s, uint8_t a, int8_t d, unsigned long n) {
  state = s;
  axis = a;
  dir = d;
  goal = n;
  done = 0;
  lastStepUs = micros();
}

// ----- איפוס -----
void homeNext() {
  // קודם מתרחקים ממנה, אחר כך הצדדים, ובסוף הגובה
  const uint8_t ORDER[3] = { Y, X, Z };
  for (uint8_t i = 0; i < 3; i++) {
    uint8_t a = ORDER[i];
    if (!((homeLeft >> a) & 1)) continue;
    homeLeft &= ~(1 << a);
    wasHomed = (homed >> a) & 1;
    homed &= ~(1 << a);
    save(false);
    say(F("HOMING"), a);
    // אם ידענו איפה אנחנו, אין טעם לדחוף הרבה מעבר למקום שבו המתג אמור להיות
    float far = wasHomed ? fabs(mm(pos[a]) - HOME_MM[a]) + MAX_MOVE_MM : SEEK_MM;
    if (pressed(a)) begin(ST_HOME_RELEASE, a, -HOME_DIR[a], steps(RELEASE_MM));
    else begin(ST_HOME_SEEK, a, HOME_DIR[a], steps(far));
    return;
  }
  finish();
  sayPos();
}

// ----- פקודות -----
void startMove(uint8_t a, float d) {
  if (!((homed >> a) & 1)) { say(F("ERR HOME"), a); return; }
  float most = (a == Y && d > 0) ? MAX_CLOSER_MM : MAX_MOVE_MM;
  if (d > most) d = most;
  if (d < -most) d = -most;
  long target = pos[a] + steps(d);
  long lo = steps(MIN_MM[a]), hi = steps(MAX_MM[a]);
  clipped = false;
  if (target > hi) { target = hi; clipped = true; }
  if (target < lo) { target = lo; clipped = true; }
  long n = target - pos[a];
  // כבר בקצה: לא זזים בכלל, לא משנה כמה פעמים שולחים
  if (n == 0 || (n > 0) != (d > 0)) { say(F("LIMIT"), a); return; }
  needsKeep = labs(n) > steps(SHORT_MM);
  lastHeard = waitSince = millis();
  save(false);
  begin(a == Y && n > 0 ? ST_WAITING : ST_MOVING, a, n > 0 ? 1 : -1, labs(n));
  app.print(F("GO "));
  app.print(AXIS[a]);
  app.println(mm(n), 2);
}

int8_t axisOf(char c) {
  for (uint8_t a = 0; a < 3; a++)
    if (c == AXIS[a]) return a;
  return -1;
}

void command() {
  char c = toupper(line[0]);
  if (c == 'K' && !line[1]) { lastHeard = millis(); return; }
  if (c == '?' && !line[1]) { lastHeard = millis(); sayPos(); return; }
  if (state != ST_IDLE) {
    // כל דבר אחר באמצע תנועה: עצירה. הפקודה עצמה לא מתבצעת, ולא נשמרת להמשך
    bool homing = state >= ST_HOME_RELEASE;
    finish();
    app.println(F("STOPPED"));
    if (homing) app.println(F("ERR HOME"));
    sayPos();
    return;
  }
  if (c == 'S' && !line[1]) { sayPos(); return; }
  if (c == 'T' && !line[1]) { testLeg = 0; save(false); homed = 0; begin(ST_TESTING, X, 1, steps(1.0)); app.println(F("TEST")); return; }
  if (c == 'H') {
    int8_t a = line[1] ? axisOf(toupper(line[1])) : -1;
    if (!line[1]) homeLeft = 7;
    else if (a >= 0 && !line[2]) homeLeft = 1 << a;
    else { app.println(F("ERR COMMAND")); return; }
    homeNext();
    return;
  }
  int8_t a = axisOf(c);
  char *end = 0;
  float d = a >= 0 && line[1] ? (float)strtod(line + 1, &end) : 0;
  if (a < 0 || !end || end == line + 1 || *end || !(d > -1000 && d < 1000) || d == 0) { app.println(F("ERR COMMAND")); return; }
  startMove(a, d);
}

void readLink() {
  while (app.available()) {
    char c = app.read();
    if (c == '\n' || c == '\r') {
      if (lineLen && !lineBad) { line[lineLen] = 0; command(); }
      else if (lineBad) { if (state != ST_IDLE) { strcpy(line, "S"); command(); } app.println(F("ERR COMMAND")); }
      lineLen = 0;
      lineBad = false;
    } else if (c == ' ') {
      continue;
    } else if (lineLen < sizeof(line) - 1) {
      line[lineLen++] = c;
    } else {
      lineBad = true;
    }
  }
}

void setup() {
  Serial.begin(115200);
  for (uint8_t a = 0; a < 3; a++) {
    for (uint8_t i = 0; i < 4; i++) { pinMode(MOTOR_PINS[a][i], OUTPUT); digitalWrite(MOTOR_PINS[a][i], LOW); }
    pinMode(SWITCH_PINS[a], INPUT_PULLUP);
  }
  delay(50);
  rawMask = 0;
  for (uint8_t a = 0; a < 3; a++)
    if (digitalRead(SWITCH_PINS[a]) == HIGH) rawMask |= 1 << a;
  pressedMask = rawMask;
  restore();
  app.println(F("READY"));
  sayPos();
}

void loop() {
  readSwitches();
  readLink();

  // מתג לחוץ רחוק מהקצה: או שהספירה טעתה, או שהחוט נקרע. לא ממשיכים על עיוור
  if (state == ST_IDLE || state == ST_WAITING || state == ST_MOVING)
    for (uint8_t a = 0; a < 3; a++)
      if (((homed >> a) & 1) && pressed(a) && fabs(mm(pos[a]) - HOME_MM[a]) > NEAR_HOME_MM) { lost(a, F("ERR SWITCH")); return; }

  if (state == ST_IDLE) return;

  if (state == ST_WAITING) {  // "לקרב": רגע לפני שזזים, כדי שהעט יספיק להתרחק מהמסך
    if (millis() - waitSince < CLOSER_WAIT_MS) return;
    lastStepUs = micros();
    state = ST_MOVING;
  }

  if (state == ST_MOVING) {
    if (needsKeep && millis() - lastHeard > KEEP_MS) {
      finish();
      app.println(F("STOPPED NO K"));
      sayPos();
      return;
    }
    if (pressed(axis) && dir == HOME_DIR[axis]) {  // הגענו למתג מעט מוקדם מהצפוי: זה המיקום האמיתי
      pos[axis] = steps(HOME_MM[axis]);
      finish();
      say(F("LIMIT"), axis);
      sayPos();
      return;
    }
    if (done >= goal) {
      finish();
      if (clipped) say(F("LIMIT"), axis);
      sayPos();
      return;
    }
  } else if (state == ST_TESTING) {
    if (done >= goal) {
      delay(10);
      coilsOff();
      delay(300);
      if (++testLeg == 6) { finish(); app.println(F("TEST DONE")); return; }
      begin(ST_TESTING, testLeg / 2, testLeg % 2 ? -1 : 1, steps(1.0));
      return;
    }
  } else if (state == ST_HOME_RELEASE) {
    if (!pressed(axis)) { begin(ST_HOME_BACK, axis, -HOME_DIR[axis], steps(BACK_MM)); return; }
    if (done >= goal) { lost(axis, F("ERR SWITCH")); return; }  // לא משתחרר: חוט קרוע או מתג תקוע
  } else if (state == ST_HOME_SEEK) {
    if (pressed(axis)) { begin(ST_HOME_BACK, axis, -HOME_DIR[axis], steps(BACK_MM + 1.0)); return; }
    if (done >= goal) { lost(axis, F("ERR NO SWITCH")); return; }
  } else if (state == ST_HOME_BACK) {
    if (done >= goal) {
      if (pressed(axis)) { lost(axis, F("ERR SWITCH")); return; }
      begin(ST_HOME_TOUCH, axis, HOME_DIR[axis], steps(BACK_MM + 3.0));
      return;
    }
  } else if (state == ST_HOME_TOUCH) {
    if (pressed(axis)) {
      long real = steps(HOME_MM[axis]);
      if (wasHomed) {  // כמה הספירה טעתה מאז האיפוס הקודם
        app.print(F("DRIFT "));
        app.print(AXIS[axis]);
        app.println(mm(pos[axis] - real), 2);
      }
      pos[axis] = real;
      homed |= 1 << axis;
      begin(ST_HOME_LEAVE, axis, -HOME_DIR[axis], steps(BACK_MM));
      return;
    }
    if (done >= goal) { lost(axis, F("ERR NO SWITCH")); return; }
  } else if (state == ST_HOME_LEAVE) {
    if (done >= goal) {
      coilsOff();
      if (homeLeft) homeNext();
      else { finish(); sayPos(); }
      return;
    }
  }

  // באיפוס הנגיעה השנייה במתג איטית, כדי שתהיה מדויקת
  unsigned int gap = state == ST_HOME_TOUCH ? SLOW_US : stepInterval(done);
  if (micros() - lastStepUs >= gap) {
    lastStepUs = micros();
    stepOnce(axis, dir);
    done++;
  }
}
