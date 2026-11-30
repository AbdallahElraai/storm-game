// Stormline HQ: the team's base by the road. A garage bay for the truck (upgrades, repairs, restock), a lobby with a TV
// that plays your tapes, a trophy board for achievements and a locker where you change your chaser's look.
// Progress (cash, upgrades, achievements, look) is saved in this browser.
import * as THREE from '../vendor/three.module.js';
import { LOOK_OPTIONS, DEFAULT_LOOK } from './character.js';
import { Tapes } from './gadgets.js';
const T = globalThis.StormTerrain;

// ---------- progress ----------
export const UPGRADES = {
  engine: { name: 'Engine tune', desc: 'More torque to outrun the storm', cost: [800, 1800, 3500] },
  tires: { name: 'Mud tyres', desc: 'More grip on dirt and wet roads', cost: [600, 1400, 2800] },
  armor: { name: 'Armour and cage', desc: 'Less damage from debris and wind', cost: [700, 1600, 3200] },
  anchors: { name: 'Ground anchors', desc: 'G screws the truck down when parked', cost: [2000] },
  radar: { name: 'Radar range', desc: 'See the storm from further away', cost: [900, 2000] },
  probes: { name: 'Extra probe', desc: 'One more turtle probe in the bed', cost: [1200, 2500] },
  medkits: { name: 'Extra medkit', desc: 'One more medkit in the truck', cost: [500] },
  camcorder: { name: 'Pro camcorder', desc: 'Sharper footage: news desks pay 25% more per level', cost: [1500, 3200] },
  boots: { name: 'Storm boots', desc: 'Heavy boots and a harness: harder for the wind to lift you', cost: [900, 2200] },
};

// ---------- daily missions ----------
const MISSION_POOL = [
  { id: 'film', min: 1, make: d => { const g = 12 + d * 4; return { goal: g, title: `Film ${g} seconds of the tornado`, short: `Tornado in frame`, unit: 's' }; } },
  { id: 'close', min: 1, make: d => { const g = Math.max(250, 1100 - d * 120); return { goal: g, title: `Film the tornado from closer than ${g} ft`, short: `Closest shot`, unit: 'ft', lower: true }; } },
  { id: 'clips', min: 1, make: d => { const g = 2 + Math.floor(d / 3); return { goal: g, title: `Bring home ${g} separate clips`, short: `Clips`, unit: '' }; } },
  { id: 'probe', min: 2, make: d => ({ goal: 1, title: `Drop a probe and get a direct hit`, short: `Probe hits`, unit: '' }) },
  { id: 'wind', min: 2, make: d => { const g = Math.min(165, 80 + d * 10); return { goal: g, title: `Stand on foot in ${g} mph wind`, short: `Wind on foot`, unit: 'mph' }; } },
];
export function makeMissions(day) {
  const pool = MISSION_POOL.filter(m => day >= m.min); const pick = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
  const a = pick(), b = pick();
  return [{ id: a.id, ...a.make(day), reward: 1200 + day * 400, done: false }, { id: b.id, ...b.make(day), reward: 500 + day * 150, done: false, bonus: true }];
}
export function newDayLog() { return { started: false, film: 0, close: 1e9, clips: 0, probe: 0, wind: 0, footagePay: 0, probePay: 0, dataPay: 0 }; }
export function missionValue(m, log) { return m.id === 'close' ? (log.close < 1e8 ? Math.round(log.close * 3.281) : null) : Math.floor(log[m.id]); }
export function missionDone(m, log) { const v = missionValue(m, log); return v != null && (m.lower ? v <= m.goal : v >= m.goal); }
export const PAINTS = [['Storm orange', 0xd8622a], ['Prairie yellow', 0xe0b12a], ['Chalk white', 0xe6e4dc], ['Night black', 0x1f2124], ['Deep teal', 0x1f6f72], ['Signal red', 0xb52a22], ['Sky blue', 0x3c78b5]];
export const ACHIEVEMENTS = [
  ['first_tape', 'Rolling', 'Save your first tape'],
  ['close_1000', 'Getting close', 'Get within 1,000 ft of a tornado'],
  ['close_300', 'Front row', 'Get within 300 ft of a tornado'],
  ['direct_hit', 'Direct hit', 'A probe takes a hit from the core'],
  ['airborne', 'Frequent flyer', 'Get carried by a tornado and live'],
  ['debris_hit', 'Should have ducked', 'Get hit by flying debris'],
  ['truck_air', 'Truck in the sky', 'The storm lifts your truck off the ground'],
  ['wind_150', 'Wind tunnel', 'Stand in 150 mph winds'],
  ['medic', 'Patched up', 'Use a medkit'],
  ['funded', 'Funded', 'Earn $10,000 in total'],
  ['dressed', 'New look', 'Change your look in the locker'],
  ['loaded', 'Fully loaded', 'Buy every upgrade'],
];
export class Progress {
  // crew data (money, upgrades, day, missions, today's log) is shared by the crew and run by the host;
  // personal data (name, look, job, achievements) stays in this browser.
  constructor(crewKey = 'sl_save') {
    const load = k => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (e) { return {}; } };
    const s = crewKey ? load(crewKey) : {}; let me = load('sl_me');
    if (!me.look) { const old = load('sl_save'); me = { look: old.look, ach: old.ach }; }
    this.crewKey = crewKey; this.look = { ...DEFAULT_LOOK, ...(me.look || {}) }; this.ach = me.ach || {}; this.name = me.name || ''; this.job = me.job || 'camera';
    this.onUnlock = null; this.onCash = null; this.net = null; this.crewDirty = false;
    this.applyCrew(s);
  }
  applyCrew(s) {
    s = s || {};
    this.cash = s.cash ?? 500; this.earned = s.earned ?? 0; this.up = { engine: 0, tires: 0, armor: 0, anchors: 0, radar: 0, probes: 0, medkits: 0, camcorder: 0, boots: 0, ...(s.up || {}) };
    this.paint = s.paint ?? 0; this.paints = s.paints || [0];
    this.day = s.day ?? 1; this.missions = s.missions || makeMissions(this.day); this.log = { ...newDayLog(), ...(s.log || {}) };
  }
  crewData() { return { cash: this.cash, earned: this.earned, up: this.up, paint: this.paint, paints: this.paints, day: this.day, missions: this.missions, log: this.log }; }
  get client() { return !!(this.net && !this.net.isHost); }
  save() {
    try { localStorage.setItem('sl_me', JSON.stringify({ look: this.look, ach: this.ach, name: this.name, job: this.job })); } catch (e) { }
    if (this.client) return;
    try { if (this.crewKey) localStorage.setItem(this.crewKey, JSON.stringify(this.crewData())); } catch (e) { }
    this.crewDirty = true;
  }
  // ---- crew changes: a friend's browser applies them at once and also tells the host, whose copy wins ----
  op(o) { if (this.client) this.net.op(o); }
  applyOp(o) { // host side
    const L = this.log;
    switch (o.k) {
      case 'add': if (o.f in L && typeof o.v === 'number' && isFinite(o.v)) L[o.f] += o.v; break;
      case 'min': if (o.f in L && typeof o.v === 'number') L[o.f] = Math.min(L[o.f], o.v); break;
      case 'max': if (o.f in L && typeof o.v === 'number') L[o.f] = Math.max(L[o.f], o.v); break;
      case 'started': L.started = true; break;
      case 'cash': if (typeof o.v === 'number' && o.v < 0 && o.v >= -1000) this._cash(o.v); break;
      case 'buy': this._buy(o.key); break;
      case 'paint': this._paint(o.i); break;
      case 'done': { const m = this.missions[o.i]; if (m && missionDone(m, L)) m.done = true; break; }
    }
    this.save();
  }
  // a friend's small changes are batched and sent to the host about once a second
  logAdd(f, v) { if (!v) return; this.log[f] += v; this.dirty = true; if (this.client) (this.pend ||= {})[f] = (this.pend[f] || 0) + v; }
  logMin(f, v) { if (v < this.log[f]) { this.log[f] = v; this.dirty = true; this.op({ k: 'min', f, v }); } }
  logMax(f, v) { if (v > this.log[f] + 0.5) { this.log[f] = v; this.dirty = true; if (this.client) (this.pendMax ||= {})[f] = v; } }
  flush() {
    if (!this.client) { this.pend = this.pendMax = null; return; }
    if (this.pend) { for (const [f, v] of Object.entries(this.pend)) this.op({ k: 'add', f, v }); this.pend = null; }
    if (this.pendMax) { for (const [f, v] of Object.entries(this.pendMax)) this.op({ k: 'max', f, v }); this.pendMax = null; }
  }
  // the host's copy arrived: keep the friend's own not-yet-sent changes on top of it
  receive(d) { const pend = this.pend, pm = this.pendMax; this.applyCrew(d); if (pend) for (const [f, v] of Object.entries(pend)) this.log[f] += v; if (pm) for (const [f, v] of Object.entries(pm)) this.log[f] = Math.max(this.log[f], v); }
  start() { if (this.log.started) return false; this.log.started = true; this.save(); this.op({ k: 'started' }); return true; }
  _cash(n) { this.cash += n; if (n > 0) this.earned += n; if (this.earned >= 10000) this.unlock('funded'); this.dirty = true; if (this.onCash) this.onCash(n); }
  addCash(n) { if (!n) return; this._cash(n); this.op({ k: 'cash', v: n }); }
  unlock(id) { if (this.ach[id]) return false; this.ach[id] = Date.now(); this.save(); const a = ACHIEVEMENTS.find(x => x[0] === id); if (a && this.onUnlock) this.onUnlock(a); return true; }
  _buy(k) { const u = UPGRADES[k]; if (!u) return 'no'; const lvl = this.up[k]; if (lvl >= u.cost.length) return 'max'; const c = u.cost[lvl]; if (this.cash < c) return 'cash'; this.cash -= c; this.up[k]++; this.save(); if (Object.keys(UPGRADES).every(x => this.up[x] >= UPGRADES[x].cost.length)) this.unlock('loaded'); return 'ok'; }
  buy(k) { const r = this._buy(k); if (r === 'ok') this.op({ k: 'buy', key: k }); return r; }
  _paint(i) { i = Number(i); if (!PAINTS[i]) return false; if (!this.paints.includes(i)) { if (this.cash < 250) return false; this.cash -= 250; this.paints.push(i); } this.paint = i; this.save(); return true; }
  setPaint(i) { if (this._paint(i)) this.op({ k: 'paint', i }); }
  get pending() { const l = this.log; return Math.round(l.footagePay + l.probePay + l.dataPay); }
  dayTotal() { return this.pending + this.missions.reduce((t, m) => t + (m.done ? m.reward : 0), 0); }
  nextDay() { const pay = this.dayTotal(); this._cash(pay); this.day++; this.missions = makeMissions(this.day); this.log = newDayLog(); this.save(); return pay; }
  stats() { const u = this.up; return { film: 1 + 0.25 * (u.camcorder || 0), boots: 1 + 0.12 * (u.boots || 0), power: 1 + 0.15 * u.engine, grip: 1 + 0.08 * u.tires, armor: 1 - 0.18 * u.armor, anchors: u.anchors > 0, range: 2000 + 1000 * u.radar, probes: 3 + u.probes, medkits: 2 + u.medkits }; }
}

// ---------- helpers ----------
function tex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function worldUV(g, s = 0.5) { // box uvs in metres so stripes and panels keep their size on any wall
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)); if (ax > 0.5) uv.setXY(i, p.getZ(i) * s, p.getY(i) * s); else if (ay > 0.5) uv.setXY(i, p.getX(i) * s, p.getZ(i) * s); else uv.setXY(i, p.getX(i) * s, p.getY(i) * s); }
  uv.needsUpdate = true; return g;
}
const add = (parent, geo, mat, x, y, z, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m; };
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);

export class HQ {
  constructor(world, progress) {
    this.world = world; this.p = progress; const H = T.HQ, F = H.floor; this.F = F;
    const g = this.group = new THREE.Group(); g.position.set(H.x, F, H.z); world.scene.add(g);
    const metalTex = tex(256, 256, (c, W, Hh) => { c.fillStyle = '#9aa1a6'; c.fillRect(0, 0, W, Hh); for (let x = 0; x < W; x += 32) { const gr = c.createLinearGradient(x, 0, x + 32, 0); gr.addColorStop(0, '#7d848a'); gr.addColorStop(0.3, '#b4bbc0'); gr.addColorStop(0.55, '#8d9499'); gr.addColorStop(1, '#6f767c'); c.fillStyle = gr; c.fillRect(x, 0, 32, Hh); } for (let i = 0; i < 160; i++) { c.fillStyle = `rgba(90,60,30,${Math.random() * 0.12})`; c.fillRect(Math.random() * W, Math.random() * Hh, 3, 8 + Math.random() * 30); } }); metalTex.wrapS = metalTex.wrapT = THREE.RepeatWrapping;
    const concreteTex = tex(256, 256, (c, W, Hh) => { c.fillStyle = '#8f8c86'; c.fillRect(0, 0, W, Hh); for (let i = 0; i < 3000; i++) { const v = 120 + Math.random() * 40; c.fillStyle = `rgba(${v},${v - 3},${v - 8},0.25)`; c.fillRect(Math.random() * W, Math.random() * Hh, 2, 2); } c.strokeStyle = 'rgba(40,40,40,0.35)'; c.lineWidth = 2; c.strokeRect(0, 0, W, Hh); }); concreteTex.wrapS = concreteTex.wrapT = THREE.RepeatWrapping;
    const wallOut = new THREE.MeshStandardMaterial({ color: 0xffffff, map: metalTex, roughness: 0.55, metalness: 0.5 });
    const panelTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d');
      x.fillStyle = '#8e8a7f'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#5d6b63'; x.fillRect(0, 196, 256, 60); x.fillStyle = '#c9a43a'; x.fillRect(0, 190, 256, 6);
      for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.05})`; x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
      x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, 0, 2, 256); x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(2, 0, 1, 256);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1); return t; })();
    const wallIn = new THREE.MeshStandardMaterial({ color: 0xffffff, map: panelTex, roughness: 0.92 });
    wallIn.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vec4 wpq = modelMatrix * vec4(position, 1.0); vMapUv = vec2((wpq.x + wpq.z) / 2.4, (wpq.y + 1.873) / 3.4);'); };
    const floorM = new THREE.MeshStandardMaterial({ color: 0xffffff, map: concreteTex, roughness: 0.85 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.6, metalness: 0.4 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.8 });
    const red = new THREE.MeshStandardMaterial({ color: 0xb8322a, roughness: 0.5, metalness: 0.3 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xe8b62a, roughness: 0.6 });
    const fabric = new THREE.MeshStandardMaterial({ color: 0x3f4a55, roughness: 1 });
    const lampM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3dd, emissiveIntensity: 1.6 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0x16202a, roughness: 0.05, metalness: 0.6 });
    const HX = H.hx, HZ = H.hz, WH = 6;
    add(g, worldUV(B(HX * 2 + 0.6, 0.24, HZ * 2 + 0.6), 0.25), floorM, 0, -0.06, 0, false);
    // walls: metal outside, painted inside (a thin inner skin)
    const faces = out => { const m = [wallIn, wallIn, wallIn, wallIn, wallIn, wallIn]; if (out >= 0) m[out] = wallOut; return m; };
    H.walls.forEach(([x, z, hx, hz]) => {
      const lx = x - H.x, lz = z - H.z;
      const out = lx >= HX - 0.01 ? 0 : lx <= -HX + 0.01 ? 1 : lz >= HZ - 0.01 ? 4 : lz <= -HZ + 0.01 ? 5 : -1;
      add(g, worldUV(B(hx * 2 + 0.2, WH, hz * 2 + 0.2), 0.5), faces(out), lx, WH / 2, lz);
    });
    // headers over the garage door, the front door and the partition doorway
    add(g, worldUV(B(0.6, WH - 4.6, 8), 0.5), faces(0), HX, (WH + 4.6) / 2, -7);
    add(g, worldUV(B(0.6, WH - 2.4, 1.6), 0.5), faces(0), HX, (WH + 2.4) / 2, 6.8);
    add(g, B(3, WH - 2.4, 0.6), wallIn, -2.5, (WH + 2.4) / 2, 0);
    // roof with a parapet and a ceiling inside
    add(g, worldUV(B(HX * 2 + 0.8, 0.35, HZ * 2 + 0.8), 0.25), trim, 0, WH + 0.17, 0);
    add(g, B(HX * 2, 0.04, HZ * 2), new THREE.MeshStandardMaterial({ color: 0x6d6a64, roughness: 1 }), 0, WH - 0.03, 0, false);
    for (let z = -12; z <= 12; z += 4) add(g, B(HX * 2, 0.25, 0.2), trim, 0, WH - 0.2, z, false);
    // rolled-up garage door, hazard stripes, painted bay lines
    add(g, new THREE.CylinderGeometry(0.35, 0.35, 8.2, 16).rotateX(Math.PI / 2), trim, HX - 0.5, 4.95, -7);
    const hazard = new THREE.MeshStandardMaterial({ map: tex(64, 256, (c, W, Hh) => { c.fillStyle = '#e8b62a'; c.fillRect(0, 0, W, Hh); c.fillStyle = '#1b1b1b'; for (let y = -64; y < Hh; y += 48) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y + 32); c.lineTo(W, y + 56); c.lineTo(0, y + 24); c.fill(); } }), roughness: 0.6 });
    for (const z of [-11.05, -2.95]) add(g, B(0.66, 4.6, 0.12), hazard, HX, 2.3, z);
    const lineM = new THREE.MeshStandardMaterial({ color: 0xe8c23a, roughness: 0.7 });
    for (const z of [-10.2, -4.8]) add(g, B(8, 0.01, 0.12), lineM, 1, 0.07, z, false);
    add(g, B(0.12, 0.01, 5.5), lineM, -3, 0.07, -7.5, false);
    // sign over the front
    const signT = tex(1024, 256, (c, W, Hh) => { c.fillStyle = '#1c1f23'; c.fillRect(0, 0, W, Hh); c.font = '900 italic 130px "Arial Black", Impact, sans-serif'; c.fillStyle = '#f2ede2'; c.fillText('STORMLINE', 40, 160); c.fillStyle = '#e8a23a'; c.fillText('HQ', 790, 160); c.font = '600 36px Arial'; c.fillStyle = '#9aa3aa'; c.fillText('SEVERE WEATHER RESEARCH', 44, 222); });
    const sign = add(g, new THREE.PlaneGeometry(8, 2), new THREE.MeshStandardMaterial({ map: signT, roughness: 0.5, emissive: 0xffffff, emissiveMap: signT, emissiveIntensity: 0.25 }), HX + 0.33, 7.3, 2.5); sign.rotation.y = Math.PI / 2;
    add(g, B(0.3, 2.3, 8.4), trim, HX + 0.15, 7.3, 2.5);
    // windows and the front door glass
    for (const z of [3, 10.5]) { const w = add(g, new THREE.PlaneGeometry(2.6, 1.3), glassM, HX + 0.31, 2.2, z, false); w.rotation.y = Math.PI / 2; add(g, B(0.08, 1.45, 2.75), trim, HX + 0.28, 2.2, z); }
    add(g, B(1.8, 0.12, 2.2), trim, HX + 1.0, 2.6, 6.8); // awning
    // lights
    for (const [x, z] of [[-4, -10], [4, -10], [-4, -4], [4, -4], [-4, 4], [4, 4], [-4, 10], [4, 10]]) add(g, B(1.6, 0.06, 0.4), lampM, x, WH - 0.36, z, false);
    const l1 = new THREE.PointLight(0xfff1dc, 38, 26, 1.4); l1.position.set(0, WH - 0.8, -7); g.add(l1);
    const l2 = new THREE.PointLight(0xfff1dc, 30, 22, 1.4); l2.position.set(0, WH - 0.8, 7.5); g.add(l2);
    // ---- garage: workbench, tool chest, tyre rack, drums, supply shelf, upgrade terminal ----
    add(g, B(5, 0.08, 0.9), wood, -3.5, 0.95, -13.8); add(g, B(5, 0.9, 0.06), trim, -3.5, 0.5, -14.2); for (const x of [-5.8, -1.2]) add(g, B(0.08, 0.9, 0.8), trim, x, 0.5, -13.8);
    add(g, B(4.6, 1.5, 0.04), new THREE.MeshStandardMaterial({ color: 0x5a6068, roughness: 0.8 }), -3.5, 2.0, -14.25); // pegboard
    for (let i = 0; i < 9; i++) add(g, B(0.05, 0.3 + (i % 3) * 0.1, 0.03), trim, -5.4 + i * 0.5, 2.0 + (i % 2) * 0.3, -14.2);
    add(g, B(1.2, 1.1, 0.6), red, 1.0, 0.55, -13.9); for (let i = 0; i < 5; i++) add(g, B(1.1, 0.02, 0.01), trim, 1.0, 0.25 + i * 0.18, -13.59);
    for (let i = 0; i < 4; i++) { const t = add(g, new THREE.TorusGeometry(0.33, 0.12, 8, 16), new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.95 }), 5.5 + i * 0.32, 0.46, -13.8); t.rotation.y = Math.PI / 2; }
    for (const [x, z, c] of [[8.4, -13.6, 0x2f5d8a], [8.4, -12.9, 0x8a2f2a], [7.7, -13.6, 0x3d6a3a]]) add(g, new THREE.CylinderGeometry(0.29, 0.29, 0.9, 14), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.4 }), x, 0.45, z);
    // supply shelf with spare probes (restock point)
    for (let k = 0; k < 3; k++) add(g, B(0.6, 0.05, 2.4), trim, -9.0, 0.5 + k * 0.7, -6.5); for (const z of [-7.65, -5.35]) add(g, B(0.06, 2.0, 0.06), trim, -9.0, 1.0, z);
    for (let i = 0; i < 3; i++) { const pr = add(g, new THREE.SphereGeometry(0.18, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf07a1c, roughness: 0.45 }), -9.0, 1.23, -7.2 + i * 0.7); pr.scale.y = 0.8; }
    for (let i = 0; i < 2; i++) add(g, B(0.4, 0.26, 0.3), new THREE.MeshStandardMaterial({ color: 0xeeeee8 }), -9.0, 0.67, -7.0 + i * 0.8);
    { const cross = new THREE.MeshStandardMaterial({ map: tex(64, 64, (c) => { c.fillStyle = '#eeeee8'; c.fillRect(0, 0, 64, 64); c.fillStyle = '#d0242a'; c.fillRect(24, 8, 16, 48); c.fillRect(8, 24, 48, 16); }) }); for (let i = 0; i < 2; i++) { const p = add(g, new THREE.PlaneGeometry(0.2, 0.2), cross, -8.69, 0.67, -7.0 + i * 0.8, false); p.rotation.y = Math.PI / 2; } }
    // terminal desk by the partition
    add(g, B(1.6, 0.06, 0.8), wood, -6.8, 0.78, -1.0); for (const x of [-7.5, -6.1]) add(g, B(0.06, 0.78, 0.7), trim, x, 0.39, -1.0);
    const termT = this.termTex = tex(512, 320, (c, W, Hh) => this.drawTerminal(c, W, Hh));
    const mon = add(g, new THREE.PlaneGeometry(0.9, 0.56), new THREE.MeshBasicMaterial({ map: termT, toneMapped: false }), -6.8, 1.38, -0.75, false); mon.rotation.y = Math.PI; add(g, B(0.96, 0.62, 0.05), trim, -6.8, 1.38, -0.72); add(g, B(0.08, 0.3, 0.08), trim, -6.8, 1.0, -0.7);
    // ---- lobby: TV and couch, trophy board, locker, reception with radar screens, posters ----
    const tvT = this.tvCanvasTex = tex(1024, 576, (c, W, Hh) => this.drawTVIdle(c, W, Hh));
    this.tvMat = new THREE.MeshBasicMaterial({ map: tvT, toneMapped: false });
    const tv = this.tv = add(g, new THREE.PlaneGeometry(2.4, 1.35), this.tvMat, 0, 2.1, HZ - 0.36, false); tv.rotation.y = Math.PI; add(g, B(2.55, 1.5, 0.08), trim, 0, 2.1, HZ - 0.3);
    add(g, B(2.6, 0.5, 0.45), wood, 0, 0.25, HZ - 0.55);
    add(g, B(3.0, 0.45, 0.95), fabric, 0, 0.32, 8.4); add(g, B(3.0, 0.6, 0.25), fabric, 0, 0.75, 7.95); for (const x of [-1.6, 1.6]) add(g, B(0.25, 0.65, 0.95), fabric, x, 0.45, 8.4);
    add(g, B(1.4, 0.05, 0.7), wood, 0, 0.45, 10.6); add(g, B(4, 0.01, 3), new THREE.MeshStandardMaterial({ color: 0x7a3b2a, roughness: 1 }), 0, 0.065, 9.8, false);
    const boardT = this.boardTex = tex(768, 512, (c, W, Hh) => this.drawBoard(c, W, Hh));
    const board = add(g, new THREE.PlaneGeometry(3.0, 2.0), new THREE.MeshStandardMaterial({ map: boardT, roughness: 0.9, emissive: 0xffffff, emissiveMap: boardT, emissiveIntensity: 0.18 }), -HX + 0.34, 2.1, 8.5, false); board.rotation.y = Math.PI / 2; add(g, B(0.06, 2.15, 3.15), wood, -HX + 0.3, 2.1, 8.5);
    for (const [z, c1] of [[3.2, '#3a6f96'], [12.6, '#9a4a2a']]) { const pt = tex(256, 340, (c, W, Hh) => { c.fillStyle = '#e9e4d6'; c.fillRect(0, 0, W, Hh); c.fillStyle = c1; c.beginPath(); c.moveTo(128, 40); c.lineTo(70, 290); c.lineTo(186, 290); c.fill(); c.fillStyle = '#1c1f23'; c.font = '700 26px Arial'; c.fillText(z < 5 ? 'KNOW YOUR' : 'STAY OUT OF', 40, 316); c.fillText(z < 5 ? 'ESCAPE ROUTE' : 'THE CORE', 50, 336); }); const p = add(g, new THREE.PlaneGeometry(0.9, 1.2), new THREE.MeshStandardMaterial({ map: pt }), -HX + 0.34, 2.0, z, false); p.rotation.y = Math.PI / 2; }
    // lockers on the partition, facing the lobby
    for (let i = 0; i < 4; i++) { add(g, B(0.6, 2.0, 0.5), new THREE.MeshStandardMaterial({ color: [0x3c6e8f, 0x3c6e8f, 0x8f5a3c, 0x3c6e8f][i], roughness: 0.5, metalness: 0.4 }), 2.0 + i * 0.64, 1.0, 0.55); for (let k = 0; k < 4; k++) add(g, B(0.4, 0.02, 0.01), trim, 2.0 + i * 0.64, 1.6 + k * 0.05, 0.805); }
    add(g, B(1.0, 0.05, 0.4), wood, 4.5, 0.45, 1.6); // bench
    this.mirrorSpot = new THREE.Vector3(H.x + 3.0, F, H.z + 2.6);
    // reception with two radar screens
    add(g, B(0.7, 1.1, 2.4), wood, 6.4, 0.55, 10.5); add(g, B(0.8, 0.05, 2.5), trim, 6.4, 1.12, 10.5);
    this.radarScreens = [];
    for (const z of [9.9, 11.1]) { const s = document.createElement('canvas'); s.width = 256; s.height = 160; const t = new THREE.CanvasTexture(s); t.colorSpace = THREE.SRGBColorSpace; const m = add(g, new THREE.PlaneGeometry(0.62, 0.39), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }), 6.05, 1.45, z, false); m.rotation.y = -Math.PI / 2; this.radarScreens.push({ canvas: s, tex: t }); add(g, B(0.05, 0.44, 0.68), trim, 6.08, 1.45, z); }
    // interaction points (world x, z)
    const W = (lx, lz) => new THREE.Vector3(H.x + lx, F, H.z + lz);
    this.spots = [
      { id: 'tv', at: W(0, 10.5), r: 3.2, text: 'E  watch your tapes' },
      { id: 'board', at: W(-7.6, 8.5), r: 2.4, text: 'E  achievements' },
      { id: 'locker', at: W(3.0, 1.6), r: 1.8, text: 'E  change your look' },
      { id: 'terminal', at: W(-6.8, -2.0), r: 1.8, text: 'E  upgrades and paint' },
      { id: 'supply', at: W(-8.0, -6.5), r: 2.0, text: 'E  restock probes and medkits' },
    ];
    this.bay = { x: H.x, z: H.z - 7.5, yaw: Math.PI / 2 };
    this.refreshTV();
  }
  inBay(p) { const H = T.HQ; return Math.abs(p.x - H.x) < H.hx - 0.5 && p.z > H.z - H.hz && p.z < H.z - 0.5; }
  inside(p) { const H = T.HQ; return Math.abs(p.x - H.x) < H.hx && Math.abs(p.z - H.z) < H.hz; }
  spotNear(p) { return this.spots.find(s => Math.hypot(p.x - s.at.x, p.z - s.at.z) < s.r) || null; }
  drawTVIdle(c, W, H) { c.fillStyle = '#0d1418'; c.fillRect(0, 0, W, H); c.fillStyle = '#e8a23a'; c.font = '900 italic 70px "Arial Black", Impact'; c.fillText('STORMLINE TV', 60, 130); c.fillStyle = '#c9d2d8'; c.font = '600 38px Arial'; c.fillText('No tapes yet.', 60, 260); c.font = '30px Arial'; c.fillStyle = '#8fa1ad'; c.fillText('Hold right mouse to aim the camcorder,', 60, 330); c.fillText('left click to record. Tapes play here.', 60, 372); }
  drawBoard(c, W, H) {
    c.fillStyle = '#b48a5a'; c.fillRect(0, 0, W, H); for (let i = 0; i < 1500; i++) { c.fillStyle = `rgba(80,50,20,${Math.random() * 0.15})`; c.fillRect(Math.random() * W, Math.random() * H, 3, 3); }
    c.fillStyle = '#1c1f23'; c.font = '800 34px Arial'; c.fillText('ACHIEVEMENTS', 24, 46); const got = Object.keys(this.p.ach).length; c.font = '600 24px Arial'; c.fillText(got + ' / ' + ACHIEVEMENTS.length, W - 110, 46);
    ACHIEVEMENTS.forEach(([id, name], i) => { const x = 24 + (i % 2) * 370, y = 80 + Math.floor(i / 2) * 70, on = !!this.p.ach[id]; c.fillStyle = on ? '#f4efe2' : 'rgba(244,239,226,0.35)'; c.fillRect(x, y, 350, 56); c.fillStyle = on ? '#e8a23a' : '#8a8478'; c.beginPath(); c.arc(x + 28, y + 28, 18, 0, Math.PI * 2); c.fill(); c.fillStyle = on ? '#1c1f23' : '#5a554c'; c.font = '700 22px Arial'; c.fillText(name, x + 56, y + 35); c.fillStyle = '#c0392b'; c.beginPath(); c.arc(x + 175, y + 4, 5, 0, Math.PI * 2); c.fill(); });
  }
  drawTerminal(c, W, H) {
    c.fillStyle = '#0b1210'; c.fillRect(0, 0, W, H); c.fillStyle = '#5fe39a'; c.font = '700 30px monospace'; c.fillText('GARAGE TERMINAL', 24, 46); c.font = '22px monospace';
    c.fillText('CASH  $' + Math.round(this.p.cash).toLocaleString(), 24, 92); let y = 132;
    for (const [k, u] of Object.entries(UPGRADES)) { const l = this.p.up[k], m = u.cost.length; c.fillStyle = l >= m ? '#5fe39a' : '#9fb8a8'; c.fillText(u.name.padEnd(16) + '■'.repeat(l) + '□'.repeat(m - l), 24, y); y += 26; }
  }
  refreshBoards() { const bc = this.boardTex.image.getContext('2d'); this.drawBoard(bc, 768, 512); this.boardTex.needsUpdate = true; const tc = this.termTex.image.getContext('2d'); this.drawTerminal(tc, 512, 320); this.termTex.needsUpdate = true; }
  async refreshTV() {
    let list = []; try { list = await Tapes.all(); } catch (e) { }
    if (!list.length) { this.tv.material = this.tvMat; return; }
    if (this.tvVideo) { URL.revokeObjectURL(this.tvVideo.src); this.tvVideo.pause(); }
    const v = this.tvVideo = document.createElement('video'); v.muted = true; v.loop = true; v.playsInline = true; v.src = URL.createObjectURL(list[0].blob);
    v.play().catch(() => { }); const t = new THREE.VideoTexture(v); t.colorSpace = THREE.SRGBColorSpace;
    this.tv.material = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
  }
  // ---------- end-of-day reel: today's clips back to back on the lobby TV ----------
  playReel(tapes, info, onEnd) {
    this.stopReel();
    const c = document.createElement('canvas'); c.width = 1024; c.height = 576; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    this.tv.material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const v = document.createElement('video'); v.muted = true; v.playsInline = true;
    this.reel = { c, x: c.getContext('2d'), tex, v, tapes: tapes.slice().sort((a, b) => a.id - b.id), i: -1, info, onEnd, t: 0, phase: 'title', url: null };
    v.onended = () => this.nextClip(); v.onerror = () => this.nextClip();
  }
  nextClip() {
    const R = this.reel; if (!R) return; if (R.url) { URL.revokeObjectURL(R.url); R.url = null; }
    R.i++; R.t = 0;
    if (R.i >= R.tapes.length) { R.phase = 'summary'; R.v.pause(); const f = R.onEnd; R.onEnd = null; if (f) f(); return; }
    R.phase = 'clip'; R.url = URL.createObjectURL(R.tapes[R.i].blob); R.v.src = R.url; R.v.play().catch(() => this.nextClip());
  }
  skipReel() { const R = this.reel; if (!R || R.phase === 'summary') return; R.i = R.tapes.length; this.nextClip(); }
  stopReel() { const R = this.reel; if (!R) return; R.v.pause(); if (R.url) URL.revokeObjectURL(R.url); this.reel = null; this.refreshTV(); }
  drawReel(dt) {
    const R = this.reel; if (!R) return; const x = R.x, W = 1024, H = 576; R.t += dt; const I = R.info;
    const bug = () => { x.fillStyle = 'rgba(0,0,0,0.55)'; x.fillRect(W - 250, 24, 226, 44); x.fillStyle = '#e8a23a'; x.font = '900 italic 26px "Arial Black", Impact'; x.textAlign = 'right'; x.fillText('STORMLINE TV', W - 38, 56); x.textAlign = 'left'; };
    if (R.phase === 'title') {
      x.fillStyle = '#0d1418'; x.fillRect(0, 0, W, H); x.fillStyle = '#e8a23a'; x.font = '900 italic 64px "Arial Black", Impact'; x.fillText('DAY ' + I.day + ' · TODAY\'S TAPES', 60, 200);
      x.fillStyle = '#c9d2d8'; x.font = '600 34px Arial'; x.fillText(R.tapes.length ? R.tapes.length + (R.tapes.length > 1 ? ' clips' : ' clip') + ' from the field' : 'No footage today', 60, 280);
      x.font = '28px Arial'; x.fillStyle = '#8fa1ad'; x.fillText(I.missions.map(m => (m.done ? '✓ ' : '✗ ') + m.title).join('     '), 60, 360);
      if (R.t > (R.tapes.length ? 2.6 : 3.2)) this.nextClip();
    } else if (R.phase === 'clip') {
      const v = R.v, tp = R.tapes[R.i];
      if (v.readyState >= 2) x.drawImage(v, 0, 0, W, H); else { x.fillStyle = '#000'; x.fillRect(0, 0, W, H); }
      x.fillStyle = 'rgba(10,12,14,0.78)'; x.fillRect(0, H - 104, W, 104); x.fillStyle = '#e8a23a'; x.fillRect(0, H - 104, 10, 104);
      x.fillStyle = '#f3efe6'; x.font = '700 34px Arial'; x.fillText(`Clip ${R.i + 1} of ${R.tapes.length}  ·  ${Math.round(tp.seconds)} s`, 34, H - 58);
      x.fillStyle = '#c9d2d8'; x.font = '26px Arial'; x.fillText(`Closest ${tp.closest < 1e8 ? Math.round(tp.closest * 3.281) + ' ft' : '-'}  ·  peak wind ${Math.round((tp.wind || 0) * 2.237)} mph  ·  worth ${money(tp.cash || 0)}`, 34, H - 22);
      bug(); if (R.t > (tp.seconds || 10) + 3) this.nextClip();
    } else {
      x.fillStyle = '#0d1418'; x.fillRect(0, 0, W, H); x.fillStyle = '#e8a23a'; x.font = '900 italic 60px "Arial Black", Impact'; x.fillText('DAY ' + I.day + ' WRAP', 60, 140);
      x.font = '600 34px Arial'; let y = 220; const line = (a, b, col = '#c9d2d8') => { x.fillStyle = col; x.textAlign = 'left'; x.fillText(a, 60, y); x.textAlign = 'right'; x.fillText(b, W - 60, y); x.textAlign = 'left'; y += 52; };
      line('Footage sold', money(I.log.footagePay)); line('Probe data', money(I.log.probePay + I.log.dataPay));
      I.missions.forEach(m => line((m.done ? '✓ ' : '✗ ') + (m.bonus ? 'Bonus: ' : 'Mission: ') + m.short, m.done ? money(m.reward) : '-', m.done ? '#9be07a' : '#8a8478'));
      x.fillStyle = '#e8a23a'; x.fillRect(60, y - 30, W - 120, 3); y += 20; line('Total', money(I.total), '#f3efe6'); bug();
    }
    R.tex.needsUpdate = true;
  }
  update(dt, s) { // radar screens at the desk show the live storm
    this.drawReel(dt);
    this.rt = (this.rt || 0) - dt; if (this.rt > 0) return; this.rt = 0.25;
    for (const sc of this.radarScreens) { const c = sc.canvas.getContext('2d'); c.fillStyle = '#081014'; c.fillRect(0, 0, 256, 160); const cx = 128 + (s.tornado.pos.x - T.HQ.x) / 3000 * 256, cy = 80 + (s.tornado.pos.z - T.HQ.z) / 3000 * 160; const gr = c.createRadialGradient(cx, cy, 1, cx, cy, 40); gr.addColorStop(0, '#ff3b30'); gr.addColorStop(0.3, '#f0b030'); gr.addColorStop(1, 'rgba(60,170,80,0)'); c.fillStyle = gr; c.beginPath(); c.arc(cx, cy, 40, 0, Math.PI * 2); c.fill(); c.fillStyle = '#4fb3ff'; c.fillRect(126, 78, 5, 5); c.fillStyle = '#9fb8a8'; c.font = '12px monospace'; c.fillText('KESTREL CO. LIVE', 8, 16); sc.tex.needsUpdate = true; }
  }
}

// ---------- panels (DOM) ----------
const css = `
#slpanel{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(6,8,10,.55);backdrop-filter:blur(3px);z-index:20;font-family:"Barlow Condensed","Arial Narrow",system-ui,sans-serif;color:#f3efe6}
#slpanel.show{display:flex}#slpanel.side{backdrop-filter:none;justify-content:flex-end;background:linear-gradient(90deg,transparent 40%,rgba(6,8,10,.7))}
#slpanel .card{background:rgba(16,19,22,.94);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:18px 20px;width:min(560px,92vw);max-height:86vh;overflow:auto;box-sizing:border-box}
#slpanel.side .card{margin-right:3vw;width:min(420px,92vw)}
#slpanel h2{margin:0 0 4px;font-size:30px;letter-spacing:.04em}#slpanel .sub{color:rgba(243,239,230,.6);margin:0 0 14px;font-size:16px}
#slpanel .row{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid rgba(255,255,255,.07)}
#slpanel .row .grow{flex:1}#slpanel .row b{font-size:19px;display:block}#slpanel .row span{color:rgba(243,239,230,.6);font-size:14px}
#slpanel button{font:600 16px inherit;font-family:inherit;letter-spacing:.06em;text-transform:uppercase;color:#111;background:#e8a23a;border:0;padding:8px 14px;border-radius:7px;cursor:pointer}
#slpanel button.ghost{background:rgba(255,255,255,.1);color:#f3efe6}#slpanel button:disabled{opacity:.35;cursor:default}
#slpanel .pips{letter-spacing:3px;color:#e8a23a}#slpanel video{width:100%;border-radius:8px;background:#000;margin-bottom:8px}
#slpanel .opt{display:flex;align-items:center;gap:8px}#slpanel .opt .v{min-width:120px;text-align:center;font-size:18px}
#slpanel .sw{width:22px;height:22px;border-radius:50%;display:inline-block;border:2px solid rgba(255,255,255,.3);vertical-align:middle}
#slpanel .ach{opacity:.4}#slpanel .ach.on{opacity:1}#slpanel .foot{display:flex;justify-content:space-between;align-items:center;margin-top:14px}`;
export class Panels {
  constructor() {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.id = 'slpanel'; document.body.appendChild(this.el);
    this.el.addEventListener('mousedown', e => e.stopPropagation()); this.open = null; this.onClose = null;
    addEventListener('keydown', e => { if (this.open && (e.code === 'Escape' || e.code === 'KeyE') && !e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); this.close(); } }, true);
  }
  show(html, side = false) { this.el.innerHTML = `<div class="card">${html}</div>`; this.el.classList.add('show'); this.el.classList.toggle('side', side); this.open = true; if (document.pointerLockElement) document.exitPointerLock(); return this.el; }
  close() { if (!this.open) return; this.el.classList.remove('show'); this.el.innerHTML = ''; this.open = null; const v = this.el.querySelector('video'); if (v) v.pause(); if (this.onClose) { const f = this.onClose; this.onClose = null; f(); } }
  foot() { return `<div class="foot"><span class="sub" style="margin:0">Esc or E to close</span><button class="ghost" data-close>Close</button></div>`; }
  wire(root) { root.querySelectorAll('[data-close]').forEach(b => b.onclick = () => this.close()); }
}
export function money(n) { return '$' + Math.round(n).toLocaleString(); }
export async function tapesPanel(P, hq) {
  let list = []; try { list = await Tapes.all(); } catch (e) { }
  const rows = list.map(t => `<div class="row"><div class="grow"><b>${new Date(t.id).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${Math.round(t.seconds)} s</b><span>Closest ${t.closest ? Math.round(t.closest * 3.281) + ' ft' : '-'} · peak wind ${Math.round((t.wind || 0) * 2.237)} mph · earned ${money(t.cash || 0)}</span></div><button data-play="${t.id}">Play</button><button class="ghost" data-del="${t.id}">Delete</button></div>`).join('');
  const el = P.show(`<h2>Your tapes</h2><p class="sub">${list.length ? 'Recorded with the camcorder, kept in this browser.' : 'No tapes yet. Hold right mouse to aim the camcorder and left click to record.'}</p><video controls playsinline style="display:none"></video>${rows}${P.foot()}`);
  const v = el.querySelector('video'); P.wire(el);
  el.querySelectorAll('[data-play]').forEach(b => b.onclick = () => { const t = list.find(x => x.id == b.dataset.play); if (v.src) URL.revokeObjectURL(v.src); v.src = URL.createObjectURL(t.blob); v.style.display = 'block'; v.play().catch(() => { }); });
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { await Tapes.del(Number(b.dataset.del)); hq.refreshTV(); tapesPanel(P, hq); });
}
export function dayPanel(P, prog, onCollect, onGarage, onReplay) {
  const l = prog.log, ms = prog.missions;
  const row = (a, b, sub = '', cls = '') => `<div class="row ${cls}"><div class="grow"><b>${a}</b>${sub ? `<span>${sub}</span>` : ''}</div><b>${b}</b></div>`;
  const el = P.show(`<h2>Day ${prog.day} wrap</h2><p class="sub">Today's clips just played on the TV</p>
    ${row('Footage sold', money(l.footagePay), l.clips + (l.clips === 1 ? ' clip' : ' clips') + ' brought home')}
    ${row('Probe data', money(l.probePay + l.dataPay), l.probe ? l.probe + ' direct hit' + (l.probe > 1 ? 's' : '') : '')}
    ${ms.map(m => row((m.done ? '✓ ' : '✗ ') + (m.bonus ? 'Bonus: ' : 'Mission: ') + m.title, m.done ? money(m.reward) : '-', '', m.done ? 'ach on' : '')).join('')}
    ${row('Total to collect', money(prog.dayTotal()))}
    <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px"><button class="ghost" data-replay>Replay clips</button><button data-collect>Collect ${money(prog.dayTotal())}</button></div>`, true);
  el.querySelector('[data-replay]').onclick = () => onReplay && onReplay();
  el.querySelector('[data-collect]').onclick = (e) => { e.target.disabled = true; e.target.textContent = 'Collecting…'; onCollect(); };
}
export function briefingPanel(P, prog, onGarage, paid) {
  const ms = prog.missions;
  const el = P.show(`<h2>Day ${prog.day} briefing</h2><p class="sub">${paid != null ? `Collected ${money(paid)} · cash ${money(prog.cash)}` : `Cash ${money(prog.cash)}`}</p>
    ${ms.map(m => `<div class="row"><div class="grow"><b>${m.bonus ? 'Bonus' : 'Mission'}: ${m.title}</b><span>Pays ${money(m.reward)} when you get home</span></div></div>`).join('')}
    <div class="row"><div class="grow"><span>Footage and probe data are paid at the end of the day too. Drive home, then press E at the TV to wrap the day.</span></div></div>
    <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px"><button class="ghost" data-garage>Open the garage</button><button data-close>Head out</button></div>`);
  P.wire(el); el.querySelector('[data-garage]').onclick = () => { P.close(); onGarage(); };
}
export function achievementsPanel(P, prog) {
  const rows = ACHIEVEMENTS.map(([id, name, desc]) => `<div class="row ach ${prog.ach[id] ? 'on' : ''}"><div class="grow"><b>${prog.ach[id] ? '★ ' : '☆ '}${name}</b><span>${desc}</span></div><span>${prog.ach[id] ? new Date(prog.ach[id]).toLocaleDateString() : 'locked'}</span></div>`).join('');
  P.wire(P.show(`<h2>Achievements</h2><p class="sub">${Object.keys(prog.ach).length} of ${ACHIEVEMENTS.length} unlocked</p>${rows}${P.foot()}`));
}
export function garagePanel(P, prog, onChange) {
  const draw = () => {
    const ups = Object.entries(UPGRADES).map(([k, u]) => { const l = prog.up[k], m = u.cost.length, c = u.cost[l]; return `<div class="row"><div class="grow"><b>${u.name} <span class="pips">${'■'.repeat(l)}${'□'.repeat(m - l)}</span></b><span>${u.desc}</span></div>${l >= m ? '<span>Maxed</span>' : `<button data-buy="${k}" ${prog.cash < c ? 'disabled' : ''}>${money(c)}</button>`}</div>`; }).join('');
    const paints = PAINTS.map(([n, hex], i) => { const own = prog.paints.includes(i); return `<button class="${prog.paint === i ? '' : 'ghost'}" data-paint="${i}" title="${n}" style="margin:3px"><span class="sw" style="background:#${hex.toString(16).padStart(6, '0')}"></span> ${own ? (prog.paint === i ? 'On' : 'Use') : '$250'}</button>`; }).join('');
    const el = P.show(`<h2>Garage</h2><p class="sub">Cash ${money(prog.cash)} · repairs are free in the bay</p>${ups}<div class="row"><div class="grow"><b>Paint</b><div>${paints}</div></div></div>${P.foot()}`);
    P.wire(el);
    el.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => { prog.buy(b.dataset.buy); onChange(); draw(); });
    el.querySelectorAll('[data-paint]').forEach(b => b.onclick = () => { prog.setPaint(Number(b.dataset.paint)); onChange(); draw(); });
  };
  draw();
}
export function lockerPanel(P, prog, onChange) {
  const label = { build: 'Build', skin: 'Skin', hair: 'Hair', hairColor: 'Hair colour', facial: 'Face', hat: 'Hat', hatColor: 'Hat colour', top: 'Top', topColor: 'Top colour', pants: 'Trousers', pantsColor: 'Trouser colour', shoes: 'Shoes', shoeColor: 'Shoe colour', eyewear: 'Eyewear', backpack: 'Backpack' };
  const draw = () => {
    const rows = Object.keys(label).map(k => { const opts = LOOK_OPTIONS[k], v = prog.look[k], val = opts[v], isCol = typeof val === 'string' && val.startsWith('#'); return `<div class="row"><div class="grow"><b>${label[k]}</b></div><div class="opt"><button class="ghost" data-k="${k}" data-d="-1">‹</button><span class="v">${isCol ? `<span class="sw" style="background:${val}"></span>` : val}</span><button class="ghost" data-k="${k}" data-d="1">›</button></div></div>`; }).join('');
    const el = P.show(`<h2>Locker</h2><p class="sub">Your chaser, as your friends will see them</p>${rows}<div class="foot"><button class="ghost" data-rand>Random</button><button data-close>Done</button></div>`, true);
    P.wire(el);
    el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const k = b.dataset.k, n = LOOK_OPTIONS[k].length; prog.look[k] = (prog.look[k] + Number(b.dataset.d) + n) % n; prog.save(); onChange(); draw(); });
    el.querySelector('[data-rand]').onclick = () => { for (const k of Object.keys(label)) prog.look[k] = Math.floor(Math.random() * LOOK_OPTIONS[k].length); prog.save(); onChange(); draw(); };
  };
  draw();
}
