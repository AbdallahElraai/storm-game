// Stormline gadgets: what you carry on foot (camcorder, flashlight, phone radar, turtle probes, medkit),
// the probes you leave in the storm's path, and the tapes you record (kept in this browser).
import * as THREE from '../vendor/three.module.js';
const T = globalThis.StormTerrain;

export const SLOTS = [
  { id: 'camcorder', name: 'Camcorder' }, { id: 'flashlight', name: 'Flashlight' }, { id: 'phone', name: 'Phone radar' },
  { id: 'probe', name: 'Turtle probe' }, { id: 'medkit', name: 'Medkit' },
];

// ---------- tapes: real video of the canvas, stored in IndexedDB ----------
export const Tapes = {
  db: null,
  async open() {
    if (this.db) return this.db;
    this.db = await new Promise((res, rej) => { const r = indexedDB.open('stormline', 1); r.onupgradeneeded = () => r.result.createObjectStore('tapes', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    return this.db;
  },
  async tx(mode, fn) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('tapes', mode); const st = t.objectStore('tapes'); const out = fn(st); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); },
  put(tape) { return this.tx('readwrite', st => st.put(tape)); },
  del(id) { return this.tx('readwrite', st => st.delete(id)); },
  all() { return this.tx('readonly', st => st.getAll()).then(l => (l || []).sort((a, b) => b.id - a.id)); },
};
export class Recorder {
  constructor(canvas) { this.canvas = canvas; this.rec = null; }
  get active() { return !!this.rec; }
  start() {
    if (this.rec || !this.canvas.captureStream || !window.MediaRecorder) return false;
    const stream = this.canvas.captureStream(30);
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
    try { this.rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2_500_000 }); } catch (e) { this.rec = null; return false; }
    this.chunks = []; this.t0 = performance.now(); this.type = type;
    this.rec.ondataavailable = e => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.rec.start(500); return true;
  }
  stop() {
    const r = this.rec; if (!r) return Promise.resolve(null); this.rec = null;
    return new Promise(res => { r.onstop = () => { r.stream.getTracks().forEach(t => t.stop()); res({ blob: new Blob(this.chunks, { type: this.type || 'video/webm' }), seconds: (performance.now() - this.t0) / 1000 }); }; r.stop(); });
  }
}

// ---------- shared models ----------
function probeMesh() {
  const g = new THREE.Group();
  const pts = [[0, 0], [0.17, 0], [0.18, 0.02], [0.17, 0.05], [0.13, 0.1], [0.07, 0.13], [0, 0.14]].map(([r, y]) => new THREE.Vector2(r, y));
  const dome = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), new THREE.MeshStandardMaterial({ color: 0xf07a1c, roughness: 0.45 })); g.add(dome);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.182, 0.025, 24), new THREE.MeshStandardMaterial({ color: 0x1a1a1a })); band.position.y = 0.02; g.add(band);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), new THREE.MeshBasicMaterial({ color: 0x40ff70 })); led.position.set(0, 0.145, 0); g.add(led); g.led = led;
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.25, 4), new THREE.MeshStandardMaterial({ color: 0x111111 })); ant.position.set(0.08, 0.22, 0); g.add(ant);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
function crossTex() { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#f1f1ec'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#d0242a'; x.fillRect(48, 20, 32, 88); x.fillRect(20, 48, 88, 32); const t = new THREE.CanvasTexture(x.canvas); t.colorSpace = THREE.SRGBColorSpace; return t; }

export class Gadgets {
  constructor(world) {
    this.world = world; this.cam = world.camera; this.slot = 0; this.lightOn = false;
    this.inv = { probe: 0, medkit: 1 }; this.probes = []; this.events = []; this.heal = 0; this.useT = 0; this.sway = new THREE.Vector2();
    const root = this.root = new THREE.Group(); this.cam.add(root); root.scale.setScalar(0.82);
    const M = (c, r = 0.6, e = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, ...e });
    this.skinM = M(0xe2b08a, 0.7); this.sleeveM = M(0x2e3236, 0.8);
    const dark = M(0x1c1d1f, 0.5, { metalness: 0.3 });
    // a right arm that holds everything
    const arm = this.arm = new THREE.Group(); root.add(arm);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.32, 4, 10), this.sleeveM); sleeve.position.set(0.27, -0.33, -0.18); sleeve.rotation.set(1.0, 0, 0.55); arm.add(sleeve);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.1), this.skinM); hand.position.set(0.17, -0.2, -0.33); hand.rotation.set(0.3, 0, 0.15); arm.add(hand);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.04, 2, 6), this.skinM); thumb.position.set(0.14, -0.18, -0.36); thumb.rotation.set(1.2, 0, 0.6); arm.add(thumb);
    this.models = {};
    { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.17), dark)); const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.06, 18).rotateX(Math.PI / 2), dark); lens.position.set(0, 0.005, -0.11); g.add(lens);
      const glass = new THREE.Mesh(new THREE.CircleGeometry(0.026, 18), M(0x223344, 0.05, { metalness: 0.9 })); glass.position.set(0, 0.005, -0.141); glass.rotation.y = Math.PI; g.add(glass);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.045), new THREE.MeshBasicMaterial({ color: 0x5f7f99 })); scr.position.set(-0.042, 0.01, -0.02); scr.rotation.y = -Math.PI / 2 + 0.5; g.add(scr); this.camScreen = scr;
      const red = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 4), new THREE.MeshBasicMaterial({ color: 0x441111 })); red.position.set(0.02, 0.045, -0.06); g.add(red); this.recLed = red;
      g.position.set(0.17, -0.15, -0.36); this.models.camcorder = g; }
    { const g = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.17, 12).rotateX(Math.PI / 2), dark); g.add(body); const headM = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.022, 0.05, 14).rotateX(Math.PI / 2), dark); headM.position.z = -0.1; g.add(headM);
      const lensM = M(0xfff4dc, 0.1, { emissive: 0xfff0c8, emissiveIntensity: 0 }); const lens = new THREE.Mesh(new THREE.CircleGeometry(0.028, 14), lensM); lens.position.z = -0.126; lens.rotation.y = Math.PI; g.add(lens); this.flashLens = lensM;
      g.position.set(0.17, -0.17, -0.38); this.models.flashlight = g; }
    { const g = new THREE.Group(); const pc = this.phoneCanvas = document.createElement('canvas'); pc.width = 256; pc.height = 480; const pt = this.phoneTex = new THREE.CanvasTexture(pc); pt.colorSpace = THREE.SRGBColorSpace;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.155, 0.009), dark)); const s = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.142), new THREE.MeshBasicMaterial({ map: pt, toneMapped: false })); s.position.z = 0.0051; g.add(s);
      g.position.set(0.11, -0.12, -0.3); g.rotation.set(0.25, -0.25, 0.05); this.models.phone = g; }
    { const g = probeMesh(); g.scale.setScalar(0.8); g.position.set(0.1, -0.24, -0.4); g.rotation.set(0.5, 0, 0); this.models.probe = g; }
    { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 0.08), M(0xeeeee8, 0.5)); g.add(b); const c = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.08), new THREE.MeshStandardMaterial({ map: crossTex() })); c.position.z = 0.041; g.add(c); g.position.set(0.15, -0.2, -0.36); g.rotation.set(0.1, -0.5, 0); this.models.medkit = g; }
    Object.values(this.models).forEach(m => { m.traverse(o => { if (o.isMesh) { o.castShadow = false; o.renderOrder = 2; } }); root.add(m); });
    // the flashlight's beam
    const L = this.light = new THREE.SpotLight(0xfff2d8, 0, 70, 0.36, 0.55, 1.1); L.position.set(0.17, -0.17, -0.45); L.target.position.set(0.05, -0.1, -12); root.add(L, L.target);
    this.select(0);
  }
  setLook(skinHex, topHex) { this.skinM.color.set(skinHex); this.sleeveM.color.set(topHex); }
  select(i) { this.slot = i; const id = SLOTS[i].id; Object.entries(this.models).forEach(([k, m]) => m.visible = k === id); this.raise = 0; }
  get id() { return SLOTS[this.slot].id; }
  toggleLight() { if (this.id !== 'flashlight') { this.select(1); this.lightOn = true; } else this.lightOn = !this.lightOn; }
  // left click with the gadget in hand
  use(walker, tornado) {
    if (this.id === 'probe') {
      if (this.inv.probe <= 0) { this.events.push({ kind: 'toast', text: 'No probes on you. Take them from the truck bed (T).' }); return; }
      const f = new THREE.Vector3(); this.cam.getWorldDirection(f); f.y = 0; f.normalize();
      const x = walker.pos.x + f.x * 1.4, z = walker.pos.z + f.z * 1.4; const m = probeMesh(); m.position.set(x, T.height(x, z), z); m.rotation.y = Math.random() * 6; this.world.scene.add(m);
      this.probes.push({ mesh: m, pos: m.position, data: 0, peak: 0, hit: false, lost: false }); this.inv.probe--; this.events.push({ kind: 'probe_drop' });
    } else if (this.id === 'medkit') {
      if (this.inv.medkit <= 0) { this.events.push({ kind: 'toast', text: 'No medkits on you. Grab one from the truck (T) or HQ.' }); return; }
      if (walker.health >= 100) { this.events.push({ kind: 'toast', text: 'You are not hurt.' }); return; }
      this.inv.medkit--; this.heal = 45; this.events.push({ kind: 'medkit' });
    } else if (this.id === 'flashlight') this.lightOn = !this.lightOn;
  }
  pickUpNear(p) { // E next to a probe you left
    for (const pr of this.probes) if (!pr.lost && pr.pos.distanceTo(p) < 1.8) { this.world.scene.remove(pr.mesh); pr.lost = true; pr.picked = true; this.inv.probe++; return pr; }
    return null;
  }
  nearProbe(p) { return this.probes.some(pr => !pr.lost && pr.pos.distanceTo(p) < 1.8); }
  update(dt, s) { // s: { onFoot, walker, truck, tornado, zoom, heading, mx, my, range }
    const show = s.onFoot && s.zoom < 0.4; this.root.visible = show;
    this.arm.visible = show;
    // sway with the mouse and bob with your steps
    this.sway.x += (THREE.MathUtils.clamp(-s.mx * 0.0006, -0.03, 0.03) - this.sway.x) * Math.min(1, dt * 8);
    this.sway.y += (THREE.MathUtils.clamp(s.my * 0.0006, -0.03, 0.03) - this.sway.y) * Math.min(1, dt * 8);
    const b = s.walker.bob; this.raise = Math.min(1, (this.raise || 0) + dt * 4);
    this.root.position.set(0.035 + this.sway.x + Math.sin(b) * 0.008, this.sway.y - Math.abs(Math.cos(b)) * 0.01 - (1 - this.raise) * 0.2 - 0.02, 0);
    // flashlight
    this.light.intensity = this.lightOn && this.id === 'flashlight' && s.onFoot ? 55 : 0; this.flashLens.emissiveIntensity = this.light.intensity > 0 ? 2 : 0;
    // medkit heals over a second and a half
    if (this.heal > 0) { const h = Math.min(this.heal, 30 * dt); this.heal -= h; s.walker.health = Math.min(100, s.walker.health + h); }
    // probes in the field log the storm
    const w = new THREE.Vector3();
    for (const pr of this.probes) {
      if (pr.lost) continue;
      s.tornado.windAt(w.set(pr.pos.x, pr.pos.y + 0.3, pr.pos.z), w); const ws = w.length(); pr.peak = Math.max(pr.peak, ws);
      const r = Math.hypot(pr.pos.x - s.tornado.pos.x, pr.pos.z - s.tornado.pos.z);
      if (r < 400) { const v = ws / 10; const earned = v * v * dt * 0.5; pr.data += earned; this.events.push({ kind: 'data', cash: earned, silent: true }); }
      pr.mesh.led.material.color.setHex(r < 400 && (performance.now() % 600 < 300) ? 0xff4030 : 0x40ff70);
      if (!pr.hit && r < s.tornado.core) { pr.hit = true; this.events.push({ kind: 'probe_hit', cash: 1200, wind: ws }); }
      if (ws > 92 && r < s.tornado.core * 0.7) { pr.lost = true; this.events.push({ kind: 'probe_lost', probe: pr }); }
    }
    if (show && this.id === 'phone') { this.phoneT = (this.phoneT || 0) - dt; if (this.phoneT <= 0) { this.phoneT = 0.1; this.drawPhone(s); } }
  }
  drawPhone(s) {
    const c = this.phoneCanvas.getContext('2d'), W = 256, H = 480, me = s.walker.pos, tp = s.tornado.pos, range = s.range || 1500;
    c.fillStyle = '#0b0f12'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#e8a23a'; c.font = '700 20px Arial Narrow, Arial'; c.fillText('STORMLINE', 14, 32); c.fillStyle = '#8fa1ad'; c.font = '14px Arial'; c.fillText('Live radar', 14, 50);
    const cx = W / 2, cy = 200, R = 112, sc = R / range, hd = s.heading;
    const rot = (x, z) => { const dx = x - me.x, dz = z - me.z; const c1 = Math.cos(hd), s1 = Math.sin(hd); const rx = dx * c1 - dz * s1, rz = dx * s1 + dz * c1; return [cx - rx * sc, cy - rz * sc]; };
    c.save(); c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#121a1f'; c.fillRect(0, 0, W, H);
    const [tx, ty] = rot(tp.x, tp.z);
    const grd = c.createRadialGradient(tx, ty, 2, tx, ty, 300 * sc * 3); grd.addColorStop(0, 'rgba(230,50,40,0.95)'); grd.addColorStop(0.25, 'rgba(240,170,40,0.7)'); grd.addColorStop(0.6, 'rgba(60,170,80,0.35)'); grd.addColorStop(1, 'rgba(60,170,80,0)');
    c.fillStyle = grd; c.beginPath(); c.arc(tx, ty, 900 * sc, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 1; for (let i = 1; i <= 3; i++) { c.beginPath(); c.arc(cx, cy, R * i / 3, 0, Math.PI * 2); c.stroke(); }
    c.fillStyle = '#ff3b30'; c.beginPath(); c.arc(tx, ty, 6, 0, Math.PI * 2); c.fill();
    for (const pr of this.probes) if (!pr.lost) { const [px, py] = rot(pr.pos.x, pr.pos.z); c.fillStyle = '#f07a1c'; c.fillRect(px - 4, py - 4, 8, 8); }
    if (s.truck) { const [qx, qy] = rot(s.truck.pos.x, s.truck.pos.z); c.fillStyle = '#4fb3ff'; c.fillRect(qx - 6, qy - 4, 12, 8); }
    c.restore();
    c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(cx, cy - 9); c.lineTo(cx - 6, cy + 6); c.lineTo(cx + 6, cy + 6); c.fill();
    const d = Math.hypot(me.x - tp.x, me.z - tp.z), dt2 = s.truck ? Math.hypot(me.x - s.truck.pos.x, me.z - s.truck.pos.z) : 0;
    c.font = '600 18px Arial Narrow, Arial'; c.fillStyle = '#e9e6dd';
    c.fillText('Tornado  ' + (d < 1609 ? Math.round(d * 3.281) + ' ft' : (d / 1609).toFixed(1) + ' mi'), 14, 350);
    c.fillText('Truck  ' + Math.round(dt2 * 3.281) + ' ft', 14, 376);
    c.fillText('Probes out  ' + this.probes.filter(p => !p.lost).length + '   in hand ' + this.inv.probe, 14, 402);
    if (d < 600) { c.fillStyle = (performance.now() % 800 < 400) ? '#d0242a' : '#7a1410'; c.fillRect(0, 420, W, 44); c.fillStyle = '#fff'; c.font = '700 20px Arial'; c.fillText('TORNADO WARNING', 22, 449); }
    this.phoneTex.needsUpdate = true;
  }
}
