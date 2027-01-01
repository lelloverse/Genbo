/*
  main.cpp - Group 89 storage chamber (PlatformIO, ESP32 DevKit)
  ------------------------------------------------------------------
  Parts: DHT22, TEC1-12706 Peltier (relay H-bridge CH1/CH2),
         heatsink fans M1/M2 (relay CH3/CH4), MC-38 magnetic door
         contact, SG90 door servo.
  Pins are the same as config.h (Rev C stripboard).

  IMPORTANT: this file has its own setup() and loop(). Do NOT put the
  old .ino files in src/ together with it, or the build fails with
  "multiple definition of setup/loop".

  Serial commands (115200 baud):
    a = AUTO   c = COOL only   h = HEAT only   o = OFF
    d = open door   x = close door   s = status now

  WebSocket (LAN, used by the phone app):  ws://<ip>:81/ws
    mode:auto|cool|heat|off    set:13.0    door:open|close    ack
  A JSON status frame is pushed on connect, on any change to
  mode / Peltier / door / fault, and every STATUS_MS.
*/
#include <Arduino.h>
#include <DHT.h>
#include <ESP32Servo.h>
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>

// ---------------- pins ----------------
constexpr int PIN_DHT      = 4;
constexpr int PIN_RELAY_A  = 18;   // CH1: Peltier red lead   (ON = COOL)
constexpr int PIN_RELAY_B  = 19;   // CH2: Peltier black lead (ON = HEAT)
constexpr int PIN_FAN_M1   = 16;   // CH3
constexpr int PIN_FAN_M2   = 17;   // CH4
constexpr int PIN_SERVO    = 23;
constexpr int PIN_LID      = 39;   // MC-38, input only, needs the external 10k pull-up
constexpr int PIN_BUZZER   = 13;

constexpr bool RELAY_ACTIVE_LOW        = true;
constexpr bool SWAP_PELTIER_DIRECTION  = false;  // true if COOL actually warms the box
constexpr int  LID_OPEN_LEVEL          = HIGH;   // magnet away = contact open = HIGH

// ---------------- WiFi / web ----------------
const char* const HOME_SSID     = "YOUR_WIFI_NAME";      // <-- your router (2.4 GHz)
const char* const HOME_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* const AP_SSID       = "Group89-Storage";     // fallback network if the router is not found
const char* const AP_PASSWORD   = "storage89";           // 8+ characters
const char* const MDNS_NAME     = "group89";             // http://group89.local
constexpr uint16_t WS_PORT      = 81;                    // ws://<ip>:81/ws for the phone app
const char* const CONTROL_PIN   = "1989";                // needed for every change; reading needs none
constexpr float SET_T_MIN = 4.0f, SET_T_MAX = 35.0f;     // setpoints accepted from the browser

// ---------------- settings ----------------
float setT = 13.0f;                 // target temperature (deg C)
constexpr float BAND_T          = 1.0f;
constexpr float T_HARD_MAX      = 40.0f;
constexpr float T_HARD_MAX_CLR  = 38.0f;
constexpr float T_HARD_MIN      = 2.0f;

constexpr uint32_t CONTROL_MS   = 2000;
constexpr uint32_t STATUS_MS    = 5000;
constexpr uint32_t PELTIER_MIN_MS     = 60000;    // min ON / OFF time (shorten for bench tests)
constexpr uint32_t PELTIER_REVERSE_MS = 120000;   // OFF time before reversing
constexpr uint32_t FAN_RUNON_MS       = 60000;
constexpr uint32_t LID_DEBOUNCE_MS    = 100;

constexpr int      SERVO_CLOSED_DEG = 0;
constexpr int      SERVO_OPEN_DEG   = 90;
constexpr int      SERVO_MIN_US     = 500;
constexpr int      SERVO_MAX_US     = 2400;
constexpr uint32_t SERVO_STEP_MS    = 15;     // ms per degree (slow = gentle on the 5 V rail)
constexpr uint32_t SERVO_HOLD_MS    = 600;    // then stop the pulses
constexpr uint32_t DOOR_AUTO_CLOSE_MS = 120000;

// ---------------- state ----------------
enum Mode    : uint8_t { M_OFF, M_AUTO, M_COOL, M_HEAT };
enum Peltier : uint8_t { P_OFF, P_COOL, P_HEAT };

DHT   dht(PIN_DHT, DHT22);
Servo door;

Mode     mode = M_AUTO;
Peltier  peltier = P_OFF, lastDir = P_OFF;
uint32_t peltierChangedMs = 0, peltierOffMs = 0;
bool     fans = false;

float    T = NAN, RH = NAN;
uint8_t  badReads = 0, goodReads = 0;
bool     sensorFault = false, overTemp = false, underTemp = false;

bool     lidOpen = false, lidRaw = false;
uint32_t lidRawChangeMs = 0;

bool     servoAttached = false, openedByApp = false;
int      servoDeg = -1, servoTarget = -1;
uint32_t servoStepMs = 0, servoArrivedMs = 0, doorOpenCmdMs = 0;

uint32_t lastControlMs = 0, lastStatusMs = 0, lastPushMs = 0;
const char* doing = "Starting";

// ---------------- relays and fans ----------------
void relayWrite(int pin, bool on) {
  digitalWrite(pin, (on == RELAY_ACTIVE_LOW) ? LOW : HIGH);
}

void setFans(bool on) {
  if (on == fans) return;
  relayWrite(PIN_FAN_M1, on);
  relayWrite(PIN_FAN_M2, on);
  fans = on;
}

// Always passes through OFF. The two Peltier relays are never ON together.
void setPeltier(Peltier state) {
  int pinCool = SWAP_PELTIER_DIRECTION ? PIN_RELAY_B : PIN_RELAY_A;
  int pinHeat = SWAP_PELTIER_DIRECTION ? PIN_RELAY_A : PIN_RELAY_B;

  relayWrite(PIN_RELAY_A, false);
  relayWrite(PIN_RELAY_B, false);
  if (state != P_OFF) { setFans(true); delay(100); }   // fans first, let the contacts settle
  if (state == P_COOL) relayWrite(pinCool, true);
  if (state == P_HEAT) relayWrite(pinHeat, true);

  if (state == P_OFF && peltier != P_OFF) peltierOffMs = millis();
  if (state != P_OFF) lastDir = state;
  peltier = state;
  peltierChangedMs = millis();
}

void updateFans() {
  bool want = peltier != P_OFF ||
              (peltierOffMs != 0 && millis() - peltierOffMs < FAN_RUNON_MS);
  setFans(want);
}

bool changeAllowed(Peltier want) {
  uint32_t since = millis() - peltierChangedMs;
  bool reversing = want != P_OFF && lastDir != P_OFF && want != lastDir;
  return since >= (reversing ? PELTIER_REVERSE_MS : PELTIER_MIN_MS);
}

// ---------------- door contact (MC-38) ----------------
void updateLid() {
  bool raw = digitalRead(PIN_LID) == LID_OPEN_LEVEL;
  uint32_t now = millis();
  if (raw != lidRaw) { lidRaw = raw; lidRawChangeMs = now; }
  if (raw != lidOpen && now - lidRawChangeMs >= LID_DEBOUNCE_MS) {
    lidOpen = raw;
    Serial.println(lidOpen ? "EVENT: door opened, Peltier paused"
                           : "EVENT: door closed, control resumes after the wait time");
    if (lidOpen && peltier != P_OFF) setPeltier(P_OFF);
  }
}

// ---------------- servo (SG90), non-blocking ----------------
void doorMove(bool open) {
  servoTarget = open ? SERVO_OPEN_DEG : SERVO_CLOSED_DEG;
  if (servoDeg < 0) servoDeg = lidOpen ? SERVO_OPEN_DEG : SERVO_CLOSED_DEG;  // assume it sits where the reed says
  if (!servoAttached) {
    door.setPeriodHertz(50);
    door.attach(PIN_SERVO, SERVO_MIN_US, SERVO_MAX_US);
    servoAttached = true;
    door.write(servoDeg);               // start at the current angle: no jump
  }
  servoStepMs = servoArrivedMs = millis();
  openedByApp = open;
  if (open) doorOpenCmdMs = millis();
  Serial.println(open ? "Door opening" : "Door closing");
}

void updateServo() {
  uint32_t now = millis();
  if (servoAttached && servoDeg != servoTarget) {
    if (now - servoStepMs < SERVO_STEP_MS) return;
    servoStepMs = now;
    servoDeg += (servoTarget > servoDeg) ? 1 : -1;
    door.write(servoDeg);
    if (servoDeg == servoTarget) servoArrivedMs = now;
  } else if (servoAttached && now - servoArrivedMs >= SERVO_HOLD_MS) {
    door.detach();                      // stop pulses: no buzzing, door can be moved by hand
    servoAttached = false;
  }
  // an app-opened door closes itself
  if (openedByApp && servoTarget == SERVO_OPEN_DEG && now - doorOpenCmdMs >= DOOR_AUTO_CLOSE_MS)
    doorMove(false);
  if (!lidOpen && servoTarget == SERVO_CLOSED_DEG) openedByApp = false;
}

// ---------------- DHT22 ----------------
void readSensor() {
  float t = dht.readTemperature(), h = dht.readHumidity();
  bool bad = isnan(t) || isnan(h) || h < 0 || h > 100 || t < -20 || t > 80;
  if (bad) {
    goodReads = 0;
    if (badReads < 255) badReads++;
    if (badReads >= 3) sensorFault = true;
    return;
  }
  badReads = 0;
  if (goodReads < 255) goodReads++;
  if (sensorFault && goodReads >= 3) sensorFault = false;
  T = t; RH = h;
}

// ---------------- control ----------------
void controlStep() {
  readSensor();
  bool tOk = !sensorFault && !isnan(T);

  if (tOk) {
    if (T > T_HARD_MAX) overTemp = true; else if (T < T_HARD_MAX_CLR) overTemp = false;
    if (T < T_HARD_MIN) underTemp = true; else if (T > T_HARD_MIN + 1.0f) underTemp = false;
  }

  // safety and pauses switch the Peltier off first
  const char* off = nullptr;
  if (sensorFault)         off = "Sensor fault: Peltier off";
  else if (!tOk)           off = "Waiting for a valid reading";
  else if (overTemp)       off = "Over 40 C: everything off";
  else if (mode == M_OFF)  off = "Chamber is OFF";
  else if (lidOpen)        off = "Door open: Peltier paused";
  if (off) {
    if (peltier != P_OFF) setPeltier(P_OFF);
    doing = off;
    return;
  }

  float e = T - setT;                     // positive = too warm
  bool canCool = mode == M_AUTO || mode == M_COOL;
  bool canHeat = mode == M_AUTO || mode == M_HEAT;

  Peltier want = peltier;
  if (peltier == P_OFF) {
    if (e > BAND_T && canCool)       want = P_COOL;
    else if (e < -BAND_T && canHeat) want = P_HEAT;
  } else if (peltier == P_COOL && (e <= 0 || !canCool)) want = P_OFF;
  else if (peltier == P_HEAT && (e >= 0 || !canHeat))   want = P_OFF;
  if (underTemp && want == P_COOL) want = P_OFF;

  bool safetyStop = (want == P_OFF && underTemp);
  if (want != peltier && (safetyStop || changeAllowed(want))) setPeltier(want);

  if (want != peltier)         doing = "Waiting before switching the Peltier";
  else if (peltier == P_COOL)  doing = "Cooling";
  else if (peltier == P_HEAT)  doing = "Heating";
  else                         doing = "Holding: within the dead band";
}

// ---------------- serial commands ----------------
void printStatus() {
  Serial.printf("T=%.1fC RH=%.0f%% set=%.1fC | Peltier %s fans %s | door %s | mode %d | %s\n",
                T, RH, setT,
                peltier == P_COOL ? "COOL" : peltier == P_HEAT ? "HEAT" : "OFF",
                fans ? "ON" : "off", lidOpen ? "OPEN" : "shut", (int)mode, doing);
}

void handleSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    switch (c) {
      case 'a': mode = M_AUTO; Serial.println("Mode AUTO"); break;
      case 'c': mode = M_COOL; Serial.println("Mode COOL only"); break;
      case 'h': mode = M_HEAT; Serial.println("Mode HEAT only"); break;
      case 'o': mode = M_OFF;  Serial.println("Mode OFF"); break;
      case 'd': doorMove(true);  break;
      case 'x': doorMove(false); break;
      case 's': printStatus();   break;
      default: break;
    }
  }
}

// ---------------- web dashboard ----------------
WebServer server(80);

const char INDEX_HTML[] PROGMEM = R"HTML(
<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Group 89 Storage</title>
<style>
body{margin:0;font-family:system-ui,sans-serif;background:#eef1f4;color:#17222c}
header{background:#17222c;color:#fff;padding:12px 16px}
main{max-width:720px;margin:auto;padding:12px;display:grid;gap:12px}
.card{background:#fff;border:1px solid #d5dbe0;border-radius:8px;padding:14px 16px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;text-align:center}
.grid b{display:block;font-size:26px;margin:2px 0}
small{color:#5b6670}
#doing{background:#f4f6f8;border-left:4px solid #17222c;padding:8px 10px;margin-top:10px}
button,input{font-size:16px;padding:9px 12px;border-radius:6px;border:1px solid #b8c1c8;margin:4px 4px 0 0}
button{background:#17222c;color:#fff;border:0;cursor:pointer}
button.sel{background:#d9480f}
#msg{margin-top:8px;font-weight:600;min-height:22px}
</style></head><body>
<header><b>Group 89 Storage Chamber</b><br><small id="ip" style="color:#c7d0d8">connecting...</small></header>
<main>
<section class="card"><div class="grid">
 <div><small>Temperature</small><b id="T">--</b><small>target <span id="set">--</span></small></div>
 <div><small>Humidity</small><b id="RH">--</b></div>
 <div><small>Peltier</small><b id="pel">--</b><small id="mode"></small></div>
 <div><small>Fans</small><b id="fans">--</b></div>
 <div><small>Door</small><b id="door">--</b></div>
</div><div id="doing">Loading...</div></section>
<section class="card"><b>Controls</b><br>
 <input id="pin" type="password" inputmode="numeric" placeholder="PIN" size="6"><br>
 <input id="t" type="number" step="0.5" min="4" max="35" placeholder="Target C (4-35)">
 <button onclick="send('&t='+$('t').value)">Set temperature</button><br>
 <button onclick="send('&mode=auto')">AUTO</button>
 <button onclick="send('&mode=cool')">COOL only</button>
 <button onclick="send('&mode=heat')">HEAT only</button>
 <button onclick="send('&mode=off')">OFF</button><br>
 <button onclick="send('&door=open')">Open door</button>
 <button onclick="send('&door=close')">Close door</button>
 <div id="msg"></div></section>
</main>
<script>
const $=id=>document.getElementById(id);
const f=(v,d,u)=>v===null?'--':v.toFixed(d)+u;
async function refresh(){
  try{
    const s=await (await fetch('/api/status')).json();
    $('T').textContent=f(s.T,1,' °C'); $('RH').textContent=f(s.RH,0,' %');
    $('set').textContent=f(s.set,1,' °C'); $('pel').textContent=s.peltier.toUpperCase();
    $('mode').textContent='mode '+s.mode; $('fans').textContent=s.fans?'ON':'off';
    $('door').textContent=s.door.toUpperCase(); $('doing').textContent=s.doing;
    $('ip').textContent='Address '+s.ip;
  }catch(e){ $('ip').textContent='offline - is the phone/PC on the same WiFi?'; }
}
async function send(q){
  const pin=$('pin').value.trim();
  if(!pin){$('msg').textContent='Type the PIN first.';return;}
  try{
    const r=await (await fetch('/api/set?pin='+encodeURIComponent(pin)+q)).json();
    $('msg').textContent=r.msg; $('msg').style.color=r.ok?'#2b8a3e':'#c92a2a';
  }catch(e){$('msg').textContent='No answer from the controller.';}
  refresh();
}
refresh(); setInterval(refresh,2000);
</script></body></html>
)HTML";

String statusJson() {
  char t[12], h[12], buf[420];
  if (isnan(T))  strcpy(t, "null"); else snprintf(t, sizeof t, "%.1f", T);
  if (isnan(RH)) strcpy(h, "null"); else snprintf(h, sizeof h, "%.0f", RH);
  String ip = (WiFi.getMode() == WIFI_AP) ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  snprintf(buf, sizeof buf,
    "{\"T\":%s,\"RH\":%s,\"set\":%.1f,\"peltier\":\"%s\",\"fans\":%s,"
    "\"door\":\"%s\",\"mode\":\"%s\",\"doing\":\"%s\",\"fault\":%s,\"ip\":\"%s\"}",
    t, h, setT,
    peltier == P_COOL ? "cool" : peltier == P_HEAT ? "heat" : "off",
    fans ? "true" : "false", lidOpen ? "open" : "closed",
    mode == M_AUTO ? "auto" : mode == M_COOL ? "cool" : mode == M_HEAT ? "heat" : "off",
    doing, sensorFault ? "true" : "false", ip.c_str());
  return String(buf);
}

void reply(bool ok, const char* msg) {
  server.send(200, "application/json",
              String("{\"ok\":") + (ok ? "true" : "false") + ",\"msg\":\"" + msg + "\"}");
}

// /api/set?pin=1989&t=13&mode=auto&door=open   (any of t, mode, door)
void handleSet() {
  if (server.arg("pin") != CONTROL_PIN) { reply(false, "Wrong PIN"); return; }
  if (server.hasArg("t")) {
    float v = server.arg("t").toFloat();
    if (v < SET_T_MIN || v > SET_T_MAX) { reply(false, "Temperature must be 4 to 35 C"); return; }
    setT = v;
  }
  if (server.hasArg("mode")) {
    String m = server.arg("mode");
    if      (m == "auto") mode = M_AUTO;
    else if (m == "cool") mode = M_COOL;
    else if (m == "heat") mode = M_HEAT;
    else if (m == "off")  mode = M_OFF;
    else { reply(false, "Unknown mode"); return; }
  }
  if (server.hasArg("door")) {
    String d = server.arg("door");
    if      (d == "open")  doorMove(true);
    else if (d == "close") doorMove(false);
    else { reply(false, "Unknown door command"); return; }
  }
  reply(true, "Saved");
}

// Tries the router for 10 s, then falls back to the ESP32's own network.
void startWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(HOME_SSID, HOME_PASSWORD);
  Serial.print("Joining WiFi");
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 10000) { delay(250); Serial.print('.'); }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Open in a browser:  http://");
    Serial.println(WiFi.localIP());
  } else {
    WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_SSID, AP_PASSWORD);
    Serial.printf("Router not found. Join WiFi \"%s\", then open http://%s\n",
                  AP_SSID, WiFi.softAPIP().toString().c_str());
  }
  if (MDNS.begin(MDNS_NAME)) Serial.printf("Also: http://%s.local\n", MDNS_NAME);
}

void setupWeb() {
  server.on("/", HTTP_GET, []() { server.send_P(200, "text/html", INDEX_HTML); });
  server.on("/api/status", HTTP_GET, []() { server.send(200, "application/json", statusJson()); });
  server.on("/api/set", HTTP_GET, handleSet);
  server.begin();
}

// ---------------- WebSocket (LAN dashboard) ----------------
// One endpoint for the phone app:  ws://<ip>:81/ws
// Commands:  mode:auto|cool|heat|off   set:13.0   door:open|close   ack
AsyncWebServer wsServer(WS_PORT);
AsyncWebSocket ws("/ws");

// The WS callbacks run on the AsyncTCP task, i.e. a different core than
// loop(). The actuators (setPeltier / doorMove) share a lot of state with
// controlStep() / updateServo(), so a command is queued here and applied
// from loop() instead of being executed inside the callback.
enum WsCmd : uint8_t { WSC_NONE, WSC_MODE, WSC_SET, WSC_DOOR, WSC_ACK };
volatile WsCmd wsCmd    = WSC_NONE;
volatile Mode  wsMode   = M_AUTO;
volatile float wsSet    = 13.0f;
volatile bool  wsOpen   = false;
volatile bool  wsDirty  = true;    // push a snapshot as soon as the loop runs

void handleWsCommand(const char* msg) {
  if (!strncmp(msg, "mode:", 5)) {
    const char* m = msg + 5;
    if      (!strcmp(m, "auto")) wsMode = M_AUTO;
    else if (!strcmp(m, "cool")) wsMode = M_COOL;
    else if (!strcmp(m, "heat")) wsMode = M_HEAT;
    else if (!strcmp(m, "off"))  wsMode = M_OFF;
    else { Serial.printf("WS: unknown mode '%s'\n", m); return; }
    wsCmd = WSC_MODE;
  } else if (!strncmp(msg, "set:", 4)) {
    float v = atof(msg + 4);
    if (isnan(v)) { Serial.println("WS: setpoint is not a number"); return; }
    if (v < T_HARD_MIN) v = T_HARD_MIN;      // clamp, never reject
    if (v > T_HARD_MAX) v = T_HARD_MAX;
    wsSet = v;
    wsCmd = WSC_SET;
  } else if (!strncmp(msg, "door:", 5)) {
    const char* d = msg + 5;
    if      (!strcmp(d, "open"))  wsOpen = true;
    else if (!strcmp(d, "close")) wsOpen = false;
    else { Serial.printf("WS: unknown door command '%s'\n", d); return; }
    wsCmd = WSC_DOOR;
  } else if (!strcmp(msg, "ack")) {
    wsCmd = WSC_ACK;
  } else {
    Serial.printf("WS: unknown command '%s'\n", msg);
  }
}

void applyWsCommand() {
  WsCmd c = wsCmd;
  if (c == WSC_NONE) return;
  wsCmd = WSC_NONE;
  if (c == WSC_MODE) {
    mode = wsMode;
    Serial.printf("WS: mode %d\n", (int)mode);
  } else if (c == WSC_SET) {
    setT = wsSet;
    Serial.printf("WS: setpoint %.1f C\n", setT);
  } else if (c == WSC_DOOR) {
    doorMove(wsOpen);
  } else if (c == WSC_ACK) {
    overTemp = underTemp = sensorFault = false;   // let the app dismiss the alert
    badReads = 0;
    Serial.println("WS: alerts acknowledged");
  }
  wsDirty = true;
}

// Cheap change detector: the periodic push already carries T/RH/doing, this
// one makes mode / Peltier / door / fault changes reach the app immediately.
bool statusChanged() {
  static float   pSet = NAN;
  static Mode    pMode = M_OFF;
  static Peltier pPel = P_OFF;
  static bool    pFans = false, pLid = false, pFault = false, pOver = false, pUnder = false;
  bool changed = setT != pSet || mode != pMode || peltier != pPel || fans != pFans ||
                 lidOpen != pLid || sensorFault != pFault ||
                 overTemp != pOver || underTemp != pUnder;
  if (changed) {
    pSet = setT; pMode = mode; pPel = peltier; pFans = fans;
    pLid = lidOpen; pFault = sensorFault; pOver = overTemp; pUnder = underTemp;
  }
  return changed;
}

void pushStatus() {
  if (ws.count() == 0) return;
  char t[12], h[12], buf[320];
  if (isnan(T))  strcpy(t, "null"); else snprintf(t, sizeof t, "%.1f", T);
  if (isnan(RH)) strcpy(h, "null"); else snprintf(h, sizeof h, "%.0f", RH);
  String ip = (WiFi.getMode() == WIFI_AP) ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  snprintf(buf, sizeof buf,
    "{\"T\":%s,\"RH\":%s,\"set\":%.1f,\"peltier\":\"%s\",\"fans\":%s,\"door\":\"%s\","
    "\"mode\":\"%s\",\"doing\":\"%s\",\"fault\":%s,\"over\":%s,\"under\":%s,\"ip\":\"%s\"}",
    t, h, setT,
    peltier == P_COOL ? "cool" : peltier == P_HEAT ? "heat" : "off",
    fans ? "true" : "false", lidOpen ? "open" : "closed",
    mode == M_AUTO ? "auto" : mode == M_COOL ? "cool" : mode == M_HEAT ? "heat" : "off",
    doing,
    sensorFault ? "true" : "false", overTemp ? "true" : "false", underTemp ? "true" : "false",
    ip.c_str());
  ws.textAll(buf);
}

void onWsEvent(AsyncWebSocket*, AsyncWebSocketClient* client, AwsEventType type,
               void* arg, uint8_t* data, size_t len) {
  if (type == WS_EVT_CONNECT) {
    Serial.printf("WS: client #%u from %s\n", client->id(), client->remoteIP().toString().c_str());
    wsDirty = true;                       // give the new client a snapshot right away
  } else if (type == WS_EVT_DISCONNECT) {
    Serial.printf("WS: client #%u gone\n", client->id());
  } else if (type == WS_EVT_DATA) {
    AwsFrameInfo* info = (AwsFrameInfo*)arg;
    if (info->final && info->index == 0 && info->opcode == WS_TEXT) {
      char msg[64];                       // the phone only sends short commands
      size_t n = len < sizeof(msg) - 1 ? len : sizeof(msg) - 1;
      memcpy(msg, data, n);
      msg[n] = '\0';
      handleWsCommand(msg);
    }
  }
}

void setupWebSocket() {
  ws.onEvent(onWsEvent);
  wsServer.addHandler(&ws);
  wsServer.begin();
  String ip = (WiFi.getMode() == WIFI_AP) ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  Serial.printf("WebSocket: ws://%s:%u/ws\n", ip.c_str(), WS_PORT);
}

// ---------------- Arduino entry points ----------------
void setup() {
  // relays OFF before the pins become outputs
  const int relays[] = {PIN_RELAY_A, PIN_RELAY_B, PIN_FAN_M1, PIN_FAN_M2};
  for (int p : relays) { relayWrite(p, false); pinMode(p, OUTPUT); relayWrite(p, false); }
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_LID, INPUT);                // IO39 has no internal pull-up: use the 10k on the board

  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== Group 89 storage chamber (main.cpp) ===");

  ESP32PWM::allocateTimer(0);
  dht.begin();

  lidRaw = lidOpen = (digitalRead(PIN_LID) == LID_OPEN_LEVEL);
  lidRawChangeMs = millis();

  startWiFi();
  setupWeb();
  setupWebSocket();

  uint32_t now = millis();
  peltierChangedMs = now;                 // Peltier waits PELTIER_MIN_MS before its first start
  lastControlMs = lastStatusMs = now;
  Serial.println("Commands: a=AUTO c=COOL h=HEAT o=OFF d=open door x=close door s=status");
}

void loop() {
  ws.cleanupClients();                    // drop stale WebSocket clients
  server.handleClient();                  // answer the browser
  handleSerial();
  applyWsCommand();                       // run queued app commands on this core
  updateLid();
  updateServo();
  updateFans();

  uint32_t now = millis();
  if (now - lastControlMs >= CONTROL_MS) { lastControlMs = now; controlStep(); }
  if (now - lastStatusMs  >= STATUS_MS)  { lastStatusMs  = now; printStatus(); }
  bool changed = statusChanged();         // sampled every loop, so keep it out of the short-circuit
  if (wsDirty || changed || now - lastPushMs >= STATUS_MS) {
    lastPushMs = now;
    wsDirty = false;
    pushStatus();
  }
  delay(2);
}