/* 쿠리어 필드 — Google AI Studio(Gemini API) + Three.js 아이소메트릭 택배 배달 게임
 * 서버 없이 브라우저에서 Gemini REST API를 직접 호출합니다(키가 없으면 기본 주문으로 플레이). */
import * as THREE from "three";

const $ = (s) => document.querySelector(s);
const API = "https://generativelanguage.googleapis.com/v1beta/models/";
const Q = new URLSearchParams(location.search);
const DEMO = Q.has("demo");
const state = {
  lang: Q.get("lang") || localStorage.getItem("courier.lang") || "ko",
  key: localStorage.getItem("courier.key") || "",
  model: localStorage.getItem("courier.model") || "gemini-2.5-flash",
  sound: localStorage.getItem("courier.sound") !== "off",
  orders: null, briefing: null, source: "demo",
};
const t = (k, v = {}) => String(I18N[state.lang][k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function toast(msg) { const el = $("#toast"); el.textContent = msg; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2600); }
function pop(msg) { const el = $("#pop"); el.textContent = msg; el.classList.remove("on"); void el.offsetWidth; el.classList.add("on"); }

/* ---------- Gemini ---------- */
async function gemini(text, schema, temperature = 0.9) {
  if (!state.key) throw new Error(t("needKey"));
  const body = { contents: [{ role: "user", parts: [{ text }] }], generationConfig: { temperature } };
  if (schema) Object.assign(body.generationConfig, { responseMimeType: "application/json", responseSchema: schema });
  const r = await fetch(API + encodeURIComponent(state.model) + ":generateContent", {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": state.key }, body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || r.statusText);
  const out = j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  return schema ? JSON.parse(out) : out;
}

const ORDER_SCHEMA = {
  type: "OBJECT",
  properties: {
    briefing: { type: "STRING", description: "배차 매니저가 기사에게 하는 2~3문장 아침 브리핑" },
    orders: {
      type: "ARRAY", minItems: 8, maxItems: 12,
      items: {
        type: "OBJECT",
        properties: {
          recipient: { type: "STRING", description: "동물 캐릭터 손님 또는 가게 이름(짧게)" },
          item: { type: "STRING", description: "소포 내용물(짧게)" },
          note: { type: "STRING", description: "손님이 남긴 한 줄 배송 메모" },
          fragile: { type: "BOOLEAN", description: "깨지기 쉬운 물건이면 true" },
        },
        required: ["recipient", "item", "note", "fragile"],
      },
    },
  },
  required: ["briefing", "orders"],
};

async function genOrders() {
  if (!state.key) { toast(t("needKey")); openKey(); return; }
  const btn = $("#genBtn"); btn.disabled = true; $("#briefing").textContent = t("generating");
  try {
    const theme = $("#themeIn").value.trim() || (state.lang === "ko" ? "평범하지만 즐거운 하루" : "an ordinary but cheerful day");
    const r = await gemini(`당신은 파스텔 장난감 도시 '${state.lang === "ko" ? "마시멜로 타운" : "Marshmallow Town"}'의 택배 배차 매니저입니다.
오늘의 테마: "${theme}". 테마에 맞는 귀엽고 재치 있는 택배 주문 10개와 아침 브리핑을 만드세요.
- 손님은 동물 캐릭터나 작은 가게(실존 브랜드 금지), 내용물과 메모는 각각 20자 안팎으로 짧게
- 10개 중 2~3개는 fragile=true
- 모든 텍스트는 ${t("lang")}로 작성`, ORDER_SCHEMA);
    if (!r.orders?.length) throw new Error("empty");
    state.orders = r.orders.slice(0, 12); state.briefing = r.briefing; state.source = "ai";
    renderBrief(); toast(t("genDone", { n: state.orders.length }));
  } catch (e) { toast(`${t("fail")}: ${e.message}`); renderBrief(); }
  btn.disabled = false;
}

async function genReport() {
  const box = $("#report"), btn = $("#reportBtn");
  const s = summary();
  if (DEMO || !state.key) {
    if (!DEMO && !state.key) { toast(t("needKey")); openKey(); return; }
    box.classList.remove("muted"); box.innerHTML = esc(demoReport(s)).replace(/\n/g, "<br>"); return;
  }
  btn.disabled = true; box.classList.add("muted"); box.textContent = t("thinking");
  try {
    const text = await gemini(`당신은 장난감 도시 택배 회사의 다정하지만 날카로운 배차 매니저입니다. 아래 기사의 오늘 근무 기록(JSON)을 보고 ${t("lang")}로 평가하세요.
형식: 마크다운 없이 짧은 문단 3개 — ① 한 줄 총평과 등급(S/A/B/C) ② 잘한 점과 아쉬운 점(숫자 인용) ③ 다음 근무에 바로 쓸 수 있는 구체적 팁 3가지.
기록: ${JSON.stringify(s)}`, null, 0.7);
    box.classList.remove("muted"); box.innerHTML = esc(text).replace(/\n/g, "<br>");
  } catch (e) { box.textContent = `${t("fail")}: ${e.message}`; }
  btn.disabled = false;
}
function demoReport(s) {
  const grade = s.score >= 2500 ? t("gradeA") : s.score >= 1200 ? t("gradeB") : t("gradeC");
  const bumpLine = s.bumps ? t("bumpN", { n: s.bumps }) : t("bump0");
  return t("demoReport", { done: s.delivered, score: s.score, grade, avg: s.avgSeconds, combo: s.bestCombo, bumpLine });
}

/* ---------- 사운드(WebAudio 합성) ---------- */
let AC = null;
function beep(notes, type = "triangle") {
  if (!state.sound) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    let t0 = AC.currentTime;
    for (const [f, d] of notes) {
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      o.connect(g).connect(AC.destination); o.start(t0); o.stop(t0 + d + 0.02); t0 += d * 0.8;
    }
  } catch { /* 오디오 미지원 */ }
}

/* ---------- 3D 월드 ---------- */
const S = 8, N = 13, HALF = (N * S) / 2;
const isRoad = (i, j) => i % 4 === 0 || j % 4 === 0;
const cellCenter = (i, j) => new THREE.Vector3(i * S - HALF + S / 2, 0, j * S - HALF + S / 2);
const cellOf = (x, z) => [Math.floor((x + HALF) / S), Math.floor((z + HALF) / S)];
let seed = 20261222;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let q = Math.imul(seed ^ (seed >>> 15), 1 | seed); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const WALLS = ["#ffd1dc", "#ffe5b4", "#c9e4ff", "#d8f3dc", "#fff1a8", "#e0c3fc", "#ffdac1", "#cdeffd"];
const ROOFS = ["#ff8fab", "#f4a261", "#7aa6ff", "#9b5de5", "#ef6f6c", "#5ec2a8", "#ffb703"];
const SLOT = ["#ff5c8a", "#3fa9f5", "#ffb000"];

const canvas = $("#cv");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
const CAM_OFF = new THREE.Vector3(40, 46, 40);
let zoom = 30;

scene.add(new THREE.HemisphereLight(0xfff4fb, 0xbfe8c9, 1.25));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 200 });
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0, ...o });
const box = (w, h, d, c, x = 0, y = 0, z = 0, parent = scene, cast = true) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof c === "string" || typeof c === "number" ? mat(c) : c);
  m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m;
};

// 바닥 · 도로
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), mat("#bfe8c9"));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; ground.receiveShadow = true; scene.add(ground);
const roadMat = mat("#ece6f6"), lineMat = mat("#ffffff"), curbMat = mat("#d9cfe9");
const grid = [];
for (let i = 0; i < N; i++) {
  grid[i] = [];
  for (let j = 0; j < N; j++) {
    const c = cellCenter(i, j);
    if (isRoad(i, j)) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(S, 0.1, S), roadMat); r.position.set(c.x, 0, c.z); r.receiveShadow = true; scene.add(r);
      const h = i % 4 === 0, v = j % 4 === 0;
      if (h && !v) for (let k = -1; k <= 1; k += 2) box(0.35, 0.12, 1.6, lineMat, c.x, 0.02, c.z + k * 2, scene, false);
      if (v && !h) for (let k = -1; k <= 1; k += 2) box(1.6, 0.12, 0.35, lineMat, c.x + k * 2, 0.02, c.z, scene, false);
      grid[i][j] = { type: "road" };
    } else {
      const lot = new THREE.Mesh(new THREE.BoxGeometry(S, 0.3, S), curbMat); lot.position.set(c.x, 0.1, c.z); lot.receiveShadow = true; scene.add(lot);
      grid[i][j] = { type: "lot" };
    }
  }
}

function tree(x, z, s = 1, parent = scene) {
  box(0.5 * s, 1.6 * s, 0.5 * s, "#b07d62", x, 0.9 * s, z, parent);
  const top = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 * s, 0), mat(pick(["#7bd389", "#95e1a1", "#63c37a", "#a8e6a3"]), { flatShading: true }));
  top.position.set(x, 2.5 * s, z); top.castShadow = true; parent.add(top);
}
function roof(w, d, color, y, parent, x, z) {
  const g = new THREE.ConeGeometry(Math.max(w, d) * 0.74, 2.2, 4, 1); g.rotateY(Math.PI / 4); g.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
  const m = new THREE.Mesh(g, mat(color, { flatShading: true })); m.position.set(x, y + 1.1, z); m.castShadow = true; parent.add(m); return m;
}

const houses = [];
let depot = null;
const DEPOT = [5, 3];
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  if (grid[i][j].type !== "lot") continue;
  const c = cellCenter(i, j);
  const nbr = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => grid[i + a]?.[j + b]?.type === "road");
  const g = new THREE.Group(); g.position.set(c.x, 0.25, c.z); scene.add(g);
  grid[i][j].group = g;
  if (i === DEPOT[0] && j === DEPOT[1]) {
    box(6.4, 3.6, 6.4, "#fff7fb", 0, 1.8, 0, g); roof(6.6, 6.6, "#ff6f91", 3.6, g, 0, 0);
    const [a, b] = nbr[0]; box(3, 2.4, 0.3, "#ffd166", a * 3.25, 1.2, b * 3.25, g).rotation.y = a ? Math.PI / 2 : 0;
    for (let k = 0; k < 4; k++) box(0.9, 0.9, 0.9, "#d7a86e", -2 + (k % 2) * 1.1, 0.45 + Math.floor(k / 2) * 0.9, -3.8 + (k % 2) * 0.3, g);
    depot = { i, j, pos: c, group: g }; grid[i][j].type = "depot"; continue;
  }
  if (!nbr.length) { // 블록 중앙: 공원
    grid[i][j].type = "park";
    box(7.2, 0.12, 7.2, "#a8e6a3", 0, 0.08, 0, g, false);
    if (rnd() < 0.5) { const f = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2, 0.6, 16), mat("#e0c3fc")); f.position.y = 0.4; f.castShadow = true; g.add(f);
      const w = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.2, 16), mat("#7ec8ff", { roughness: 0.3 })); w.position.y = 0.65; g.add(w); }
    else tree(0, 0, 1.2, g);
    tree(-2.6, -2.6, 0.8, g); tree(2.6, 2.4, 0.9, g); tree(2.5, -2.5, 0.7, g);
    continue;
  }
  if (rnd() < 0.14) { grid[i][j].type = "park"; tree(-1.5, -1, 1, g); tree(1.6, 1.4, 1.1, g); tree(1.8, -2, 0.7, g); continue; }
  grid[i][j].type = "house";
  const w = 4.6 + rnd() * 1.6, d = 4.6 + rnd() * 1.6, floors = rnd() < 0.35 ? 2 : 1, hgt = floors * 2.4;
  const wall = pick(WALLS);
  box(w, hgt, d, wall, 0, hgt / 2, 0, g);
  const rf = roof(w + 0.4, d + 0.4, pick(ROOFS), hgt, g, 0, 0);
  const [a, b] = pick(nbr);
  const door = box(a ? 0.2 : 1.1, 1.6, a ? 1.1 : 0.2, "#8d6e63", a * (w / 2 + 0.05), 0.8, b * (d / 2 + 0.05), g);
  for (let f = 0; f < floors; f++) for (const s of [-1, 1]) box(a ? 0.2 : 0.8, 0.8, a ? 0.8 : 0.2, "#7ec8ff", a * (w / 2 + 0.05) + (a ? 0 : s * 1.5), 1.4 + f * 2.4, b * (d / 2 + 0.05) + (a ? s * 1.5 : 0), g);
  if (rnd() < 0.4) tree(-a * 3 + (a ? 0 : 3) * (rnd() < 0.5 ? 1 : -1), -b * 3 + (b ? 0 : 3), 0.6, g);
  houses.push({ i, j, pos: c, group: g, roof: rf, door: [a, b] });
}
// 도시 바깥 숲
for (let k = 0; k < 120; k++) {
  const ang = rnd() * Math.PI * 2, r = HALF + 6 + rnd() * 40;
  tree(Math.cos(ang) * r, Math.sin(ang) * r, 0.8 + rnd() * 0.8);
}

// 택배차
const van = new THREE.Group(); van.scale.setScalar(1.45); scene.add(van);
const vanBody = new THREE.Group(); van.add(vanBody);
box(2.3, 1.5, 2.4, "#fffaf0", 0, 1.25, -0.5, vanBody);
box(2.3, 1.1, 1.3, "#ff6f91", 0, 1.05, 1.3, vanBody);
box(2.1, 0.55, 0.12, "#bfe3ff", 0, 1.35, 1.96, vanBody, false);
box(2.32, 0.28, 2.42, "#ff6f91", 0, 1.35, -0.5, vanBody, false);
const wheelG = new THREE.CylinderGeometry(0.42, 0.42, 0.35, 14); wheelG.rotateZ(Math.PI / 2);
for (const [x, z] of [[-1.15, 1.2], [1.15, 1.2], [-1.15, -1.2], [1.15, -1.2]]) { const w = new THREE.Mesh(wheelG, mat("#4a3f5c")); w.position.set(x, 0.42, z); w.castShadow = true; vanBody.add(w); }
const cargo = [0, 1, 2].map((k) => { const p = box(0.85, 0.7, 0.85, "#d7a86e", (k - 1) * 0.72, 2.37, -0.6, vanBody); p.visible = false; return p; });
const vanShadowRing = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.5, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
vanShadowRing.rotation.x = -Math.PI / 2; vanShadowRing.position.y = 0.08; van.add(vanShadowRing);

// 목표 표시
function marker(color) {
  const g = new THREE.Group();
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), mat(color, { emissive: color, emissiveIntensity: 0.35, flatShading: true }));
  gem.scale.set(0.9, 1.3, 0.9); gem.castShadow = true; g.add(gem);
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 4, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; g.add(ring); g.userData = { gem, ring }; g.visible = false; scene.add(g); return g;
}
const markers = SLOT.map(marker);
const depotMarker = marker("#ff6f91");

/* ---------- 게임 상태 ---------- */
const SHIFT = 150, LIMIT = 40, CAP = 3;
const G = { running: false, time: SHIFT, score: 0, delivered: 0, combo: 0, bestCombo: 0, lastDeliver: -99, bumps: 0, carry: [], queueIdx: 0, times: [], vel: new THREE.Vector3(), clock: 0 };
const keys = new Set();

function resetGame() {
  Object.assign(G, { running: false, time: SHIFT, score: 0, delivered: 0, combo: 0, bestCombo: 0, lastDeliver: -99, bumps: 0, carry: [], queueIdx: 0, times: [], clock: 0 });
  G.vel.set(0, 0, 0);
  const s = cellCenter(4, 3); van.position.set(s.x, 0.05, s.z); van.rotation.y = Math.PI;
  updateCargo(); renderOrders(); hud();
}
function orderList() { return state.orders || I18N[state.lang].demoOrders; }
function loadParcels() {
  const list = orderList(); let n = 0;
  const used = new Set(G.carry.map((c) => c.house));
  while (G.carry.length < CAP) {
    const o = list[G.queueIdx % list.length]; G.queueIdx++;
    const cands = houses.filter((h) => !used.has(h) && h.pos.distanceTo(depot.pos) > 18);
    const h = pick(cands); used.add(h);
    const slot = [0, 1, 2].find((s) => !G.carry.some((c) => c.slot === s));
    G.carry.push({ ...o, house: h, slot, t0: G.clock, broken: false }); n++;
  }
  if (n) { beep([[523, 0.09], [659, 0.09], [784, 0.14]]); toast(t("loaded", { n })); updateCargo(); renderOrders(); }
}
function deliver(c) {
  const took = G.clock - c.t0;
  G.combo = G.clock - G.lastDeliver < 12 ? G.combo + 1 : 1; G.lastDeliver = G.clock; G.bestCombo = Math.max(G.bestCombo, G.combo);
  const p = 100 + Math.max(0, Math.round((LIMIT - took) * 4)) + (c.fragile && !c.broken ? 60 : 0) + (G.combo - 1) * 30;
  G.score += p; G.delivered++; G.times.push(took);
  G.carry = G.carry.filter((x) => x !== c);
  pop(G.combo > 1 ? `${t("deliveredPop", { p })} · ${t("comboPop", { n: G.combo })}` : t("deliveredPop", { p }));
  beep([[784, 0.08], [988, 0.08], [1319, 0.18]], "square");
  updateCargo(); renderOrders();
}
function updateCargo() { cargo.forEach((m, k) => (m.visible = k < G.carry.length)); }
function blocked(x, z) {
  for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
    const [i, j] = cellOf(x + dx, z + dz);
    if (i < 0 || j < 0 || i >= N || j >= N || !isRoad(i, j)) return true;
  }
  return false;
}
function summary() {
  return { delivered: G.delivered, score: G.score, bestCombo: G.bestCombo, bumps: G.bumps, avgSeconds: G.times.length ? +(G.times.reduce((a, b) => a + b, 0) / G.times.length).toFixed(1) : 0, shiftSeconds: SHIFT, theme: $("#themeIn").value || null };
}

/* ---------- 입력 ---------- */
const KEYMAP = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
addEventListener("keydown", (e) => { if (KEYMAP[e.code] && G.running) { keys.add(KEYMAP[e.code]); e.preventDefault(); } });
addEventListener("keyup", (e) => KEYMAP[e.code] && keys.delete(KEYMAP[e.code]));
addEventListener("blur", () => keys.clear());
document.querySelectorAll(".pad button").forEach((b) => {
  const d = b.dataset.d;
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); keys.add(d); b.classList.add("on"); });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => { keys.delete(d); b.classList.remove("on"); });
});

/* ---------- 루프 ---------- */
const R2 = Math.SQRT1_2;
const tmp = new THREE.Vector3();
function step(dt) {
  G.clock += dt;
  if (G.running) {
    G.time -= dt;
    if (G.time <= 0) { G.time = 0; endShift(); }
    const ix = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0), iy = (keys.has("up") ? 1 : 0) - (keys.has("down") ? 1 : 0);
    // 화면 기준 입력 → 아이소메트릭 월드 방향 (화면 오른쪽=(1,-1), 위쪽=(-1,-1))
    const dir = tmp.set((ix - iy) * R2, 0, (-ix - iy) * R2);
    if (dir.lengthSq() > 0) { dir.normalize(); G.vel.addScaledVector(dir, 46 * dt); }
    G.vel.multiplyScalar(Math.pow(0.08, dt));
    const sp = G.vel.length(); if (sp > 15) G.vel.multiplyScalar(15 / sp);
    let hit = false;
    const nx = van.position.x + G.vel.x * dt; if (!blocked(nx, van.position.z)) van.position.x = nx; else { hit = Math.abs(G.vel.x) > 7; G.vel.x *= -0.3; }
    const nz = van.position.z + G.vel.z * dt; if (!blocked(van.position.x, nz)) van.position.z = nz; else { hit = hit || Math.abs(G.vel.z) > 7; G.vel.z *= -0.3; }
    if (hit) {
      G.bumps++; vanBody.position.y = 0.25; beep([[140, 0.12]], "sawtooth");
      const f = G.carry.find((c) => c.fragile && !c.broken); if (f) { f.broken = true; toast(t("fragileBroke")); renderOrders(); }
    }
    if (G.vel.lengthSq() > 1) {
      const target = Math.atan2(G.vel.x, G.vel.z); let d = target - van.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d)); van.rotation.y += d * Math.min(1, dt * 12);
    }
    for (const c of [...G.carry]) if (van.position.distanceTo(c.house.pos) < S * 1.2) deliver(c);
    if (van.position.distanceTo(depot.pos) < S * 1.2 && G.carry.length < CAP) loadParcels();
  }
  vanBody.position.y += (0 - vanBody.position.y) * Math.min(1, dt * 10);
  vanBody.rotation.z = Math.sin(G.clock * 18) * 0.015 * Math.min(1, G.vel.length() / 10);
  // 표시
  markers.forEach((m, s) => {
    const c = G.carry.find((x) => x.slot === s);
    m.visible = !!c;
    if (c) { m.position.set(c.house.pos.x, 0.3, c.house.pos.z); m.userData.gem.position.y = 7 + Math.sin(G.clock * 3 + s) * 0.5; m.userData.gem.rotation.y += dt * 2; m.userData.ring.scale.setScalar(1 + Math.sin(G.clock * 4) * 0.05); }
  });
  depotMarker.visible = G.carry.length === 0;
  depotMarker.position.set(depot.pos.x, 0.3, depot.pos.z); depotMarker.userData.gem.position.y = 8 + Math.sin(G.clock * 3) * 0.5; depotMarker.userData.gem.rotation.y += dt * 2;
  // 카메라
  camera.position.copy(van.position).add(CAM_OFF); camera.lookAt(van.position);
  sun.position.copy(van.position).add(new THREE.Vector3(-30, 60, 20)); sun.target.position.copy(van.position);
}
let last = performance.now(), hudTick = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  step(dt); renderer.render(scene, camera);
  if ((hudTick += dt) > 0.1) { hudTick = 0; hud(); }
  requestAnimationFrame(loop);
}
function resize() {
  const w = innerWidth, h = innerHeight, a = w / h; zoom = a < 0.8 ? 22 : 30;
  renderer.setSize(w, h, false);
  Object.assign(camera, { left: -zoom * a, right: zoom * a, top: zoom, bottom: -zoom }); camera.updateProjectionMatrix();
}
addEventListener("resize", resize);

/* ---------- HUD ---------- */
const mini = $("#mini").getContext("2d");
function toMini(x, z) { const s = 180 / (N * S * 1.45); return [90 + ((x - z) * R2) * s, 90 + ((x + z) * R2) * s]; }
function drawMini() {
  mini.clearRect(0, 0, 180, 180);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const c = cellCenter(i, j), ty = grid[i][j].type;
    mini.fillStyle = ty === "road" ? "#e5dcf3" : ty === "house" ? "#ffd1dc" : ty === "depot" ? "#ff6f91" : "#bfe8c9";
    const [x, y] = toMini(c.x, c.z); mini.beginPath(); mini.arc(x, y, 4.6, 0, 7); mini.fill();
  }
  for (const c of G.carry) { const [x, y] = toMini(c.house.pos.x, c.house.pos.z); mini.fillStyle = SLOT[c.slot]; mini.beginPath(); mini.arc(x, y, 6, 0, 7); mini.fill(); }
  const [vx, vy] = toMini(van.position.x, van.position.z); mini.fillStyle = "#3b2f4a"; mini.beginPath(); mini.arc(vx, vy, 5, 0, 7); mini.fill();
  mini.strokeStyle = "#fff"; mini.lineWidth = 2; mini.stroke();
}
function nearestTarget() {
  if (!G.carry.length) return { pos: depot.pos, color: "#ff6f91" };
  const c = G.carry.reduce((a, b) => (a.house.pos.distanceTo(van.position) < b.house.pos.distanceTo(van.position) ? a : b));
  return { pos: c.house.pos, color: SLOT[c.slot] };
}
function hud() {
  const m = Math.floor(G.time / 60), s = Math.floor(G.time % 60);
  $("#hTime").textContent = `${m}:${String(s).padStart(2, "0")}`;
  $("#hScore").textContent = G.score.toLocaleString();
  $("#hDone").textContent = G.delivered;
  const comboOn = G.clock - G.lastDeliver < 12 && G.combo > 1;
  $("#hCombo").textContent = "x" + (comboOn ? G.combo : 0); $("#hComboBox").classList.toggle("on", comboOn);
  const tg = nearestTarget();
  const dx = tg.pos.x - van.position.x, dz = tg.pos.z - van.position.z;
  const sx = (dx - dz) * R2, sy = (-dx - dz) * R2; // 화면 좌표(오른쪽, 위)
  $("#arrow").style.transform = `rotate(${Math.atan2(sx, sy)}rad)`; $("#arrow").style.color = tg.color;
  $("#dist").textContent = Math.round(Math.hypot(dx, dz)) + t("m");
  G.carry.forEach((c) => { const el = document.querySelector(`[data-slot="${c.slot}"] em`); if (el) { const left = Math.max(0, Math.ceil(LIMIT - (G.clock - c.t0))); el.textContent = left + t("sec"); el.parentElement.classList.toggle("late", left === 0); } });
  drawMini();
}
function renderOrders() {
  $("#orders").innerHTML = `<h4>📦 ${t("carrying")} ${G.carry.length}/${CAP}</h4>` + (G.carry.length
    ? G.carry.slice().sort((a, b) => a.slot - b.slot).map((c) => `<div class="ord" data-slot="${c.slot}"><i style="background:${SLOT[c.slot]}"></i><div><b>${esc(c.recipient)}</b><small>${esc(c.item)}${c.fragile ? ` · ${c.broken ? "💥" : t("fragile")}` : ""}</small><small>“${esc(c.note)}”</small></div><em>${LIMIT}${t("sec")}</em></div>`).join("")
    : `<div class="empty">🏠 ${t("goDepot")}</div>`);
}
function renderBrief() {
  const list = orderList();
  $("#briefing").textContent = state.briefing || I18N[state.lang].briefingDemo;
  $("#srcTag").textContent = state.source === "ai" ? t("srcAI") : t("srcDemo");
  $("#orderPreview").innerHTML = list.map((o) => `<li><b>${esc(o.recipient)}</b> — ${esc(o.item)}${o.fragile ? " 🥚" : ""}</li>`).join("");
}

/* ---------- 화면 흐름 ---------- */
function startShift() {
  resetGame(); G.running = true;
  $("#startScr").hidden = true; $("#endScr").hidden = true; $("#hud").hidden = false; $("#pad").hidden = !matchMedia("(pointer:coarse)").matches && innerWidth > 760;
  beep([[392, 0.1], [523, 0.1], [659, 0.16]]);
}
function endShift() {
  G.running = false; keys.clear();
  const s = summary();
  $("#endScore").textContent = s.score.toLocaleString() + (state.lang === "ko" ? "점" : " pts");
  const st = s.score >= 2500 ? 3 : s.score >= 1200 ? 2 : 1;
  $("#stars").textContent = "★".repeat(st) + "☆".repeat(3 - st);
  $("#endKpis").innerHTML = [[t("kDone"), s.delivered], [t("kAvg"), s.avgSeconds + t("sec")], [t("kCombo"), "x" + s.bestCombo], [t("kBump"), s.bumps]].map(([k, v]) => `<div class="kpi"><span>${k}</span><b>${v}</b></div>`).join("");
  $("#report").className = "muted"; $("#report").innerHTML = t("reportEmpty");
  $("#endScr").hidden = false; $("#pad").hidden = true;
  beep([[659, 0.14], [523, 0.14], [784, 0.3]]);
}
function applyLang() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.innerHTML = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $("#langBtn").textContent = state.lang === "ko" ? "EN" : "한국어";
  $("#soundBtn").textContent = state.sound ? "🔊" : "🔇";
  renderBrief(); renderOrders(); hud();
}

function openKey() { $("#keyIn").value = state.key; $("#modelIn").value = state.model; $("#keyDlg").showModal(); }
$("#keyBtn").onclick = openKey;
$("#keySave").onclick = () => {
  state.key = $("#keyIn").value.trim(); state.model = $("#modelIn").value.trim() || "gemini-2.5-flash";
  localStorage.setItem("courier.key", state.key); localStorage.setItem("courier.model", state.model); toast(t("saved"));
};
$("#langBtn").onclick = () => { state.lang = state.lang === "ko" ? "en" : "ko"; localStorage.setItem("courier.lang", state.lang); if (state.source !== "ai") state.briefing = null; applyLang(); };
$("#soundBtn").onclick = () => { state.sound = !state.sound; localStorage.setItem("courier.sound", state.sound ? "on" : "off"); applyLang(); };
$("#genBtn").onclick = genOrders;
$("#startBtn").onclick = startShift;
$("#againBtn").onclick = startShift;
$("#reportBtn").onclick = genReport;

// 스크린샷·테스트용 훅
window.__courier = { G, van, houses, depot, startShift, endShift, loadParcels, deliver, step, hud, render: () => renderer.render(scene, camera), cellCenter };

resize(); resetGame(); applyLang();
if (DEMO) { $("#demoBadge").hidden = false; toast(t("demoLoaded")); }
requestAnimationFrame(loop);
