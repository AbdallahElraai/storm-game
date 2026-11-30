// Stormline first-person preview: start at HQ, drive the chase truck, step out with your gadgets, film the storm.
import * as THREE from '../vendor/three.module.js';
import { FPWorld } from './world.js';
import { Tornado, Truck, Walker } from './physics.js';
import { drawGauges, drawRadar } from './truck.js';
import { Debris } from './storm.js';
import { Chaser, LOOK_OPTIONS } from './character.js';
import { Gadgets, Tapes, Recorder, SLOTS } from './gadgets.js';
import { HQ, Progress, Panels, PAINTS, money, tapesPanel, achievementsPanel, garagePanel, lockerPanel, dayPanel, briefingPanel, missionValue, missionDone } from './hq.js';
const T = globalThis.StormTerrain;

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const world = new FPWorld(canvas, localStorage.getItem('sl_quality') || 'high');
await world.build(p => { $('bar').style.width = Math.round(p * 100) + '%'; });

const progress = new Progress();
const hq = new HQ(world, progress);
const panels = new Panels();
const debris = new Debris(world.scene);
const tornado = new Tornado(7);
tornado.pos.set(420, 0, 700); tornado.vel.set(-5, 0, -3); tornado.vmax = 80; tornado.vnow = 70;
const truck = new Truck();
const walker = new Walker();
const V = world.truck; // visual truck
const chaser = new Chaser(progress.look); world.scene.add(chaser.root);
const gadgets = new Gadgets(world);
const recorder = new Recorder(canvas);
const stock = { probe: 0, medkit: 0 };   // what is in the truck bed right now

// park the truck in the HQ bay and start on foot beside it
function parkInBay() { truck.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hq.bay.yaw); truck.pos.set(hq.bay.x, T.height(hq.bay.x, hq.bay.z) + 1.0, hq.bay.z); truck.vel.set(0, 0, 0); truck.ang.set(0, 0, 0); truck.anchored = false; }
parkInBay();
walker.pos.set(hq.bay.x + 6.5, T.HQ.floor, hq.bay.z + 3.5);

// ---------- state ----------
let mode = 'walk';                  // 'drive' | 'walk'
let yaw = Math.atan2(-6.5, -3.5), pitch = -0.12;
let lean = 0, leanOn = false;
let camOn = false, rec = false, zoom = 0, tape = null;
let mdx = 0, mdy = 0, lockerView = false, reelView = false, deadT = 0, missionT = 0;
const keys = new Set();
let locked = false;
let stats = {};

function applyProgress() {
  stats = progress.stats();
  walker.boots = stats.boots; truck.power = stats.power; truck.gripMul = stats.grip; truck.armor = stats.armor; truck.hasAnchors = stats.anchors;
  V.setPaint(PAINTS[progress.paint][1]);
  chaser.apply(progress.look); chaser.setFirstPerson(!lockerView);
  gadgets.setLook(LOOK_OPTIONS.skin[progress.look.skin], LOOK_OPTIONS.topColor[progress.look.topColor]);
  hq.refreshBoards(); updateGearVisuals(); hud();
}
function restock() { stock.probe = stats.probes; stock.medkit = stats.medkits; updateGearVisuals(); }
function updateGearVisuals() { V.gear.probes.forEach((p, i) => p.visible = i < stock.probe); V.gear.medkit.visible = stock.medkit > 0; }
applyProgress(); restock(); gadgets.inv.medkit = 1;

// ---------- input ----------
canvas.addEventListener('click', () => { if (!locked && !panels.open) canvas.requestPointerLock(); });
$('start').addEventListener('click', () => { $('start').parentElement.style.display = 'none'; startAudio(); if (!progress.log.started) { briefingPanel(panels, progress, () => openSpot('terminal')); panels.onClose = () => { showPaused(); canvas.requestPointerLock(); }; } else canvas.requestPointerLock(); });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; showPaused(); });
function showPaused() { $('paused').style.display = locked || panels.open || reelView || $('intro').style.display !== 'none' ? 'none' : 'flex'; }
$('paused').addEventListener('click', () => canvas.requestPointerLock());
document.addEventListener('mousemove', e => {
  if (!locked) return; const k = 0.0022 * (camOn ? 0.45 : 1);
  mdx += e.movementX; mdy += e.movementY;
  yaw -= e.movementX * k; pitch -= e.movementY * k;
  pitch = THREE.MathUtils.clamp(pitch, -1.35, 1.35);
  if (mode === 'drive') { yaw = THREE.MathUtils.clamp(yaw, -2.3, 2.3); pitch = THREE.MathUtils.clamp(pitch, -0.9, 0.7); }
});
document.addEventListener('mousedown', e => {
  if (!locked) return;
  if (e.button === 2) { camOn = true; if (mode === 'walk') gadgets.select(0); }
  if (e.button === 0) { if (camOn) setRec(!rec); else if (mode === 'walk') gadgets.use(walker, tornado); }
});
document.addEventListener('mouseup', e => { if (e.button === 2) { camOn = false; setRec(false); } });
document.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (panels.open) return;
  if (reelView) { if (['KeyE', 'Space', 'Escape', 'Enter'].includes(e.code)) hq.skipReel(); return; }
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyE') interact();
  if (e.code === 'KeyT') takeGear();
  if (e.code === 'KeyF' && mode === 'walk') gadgets.toggleLight();
  if (e.code === 'KeyL') { V.lights.head.visible = !V.lights.head.visible; V.lights.headMat.emissiveIntensity = V.lights.head.visible ? 1.4 : 0.1; }
  if (e.code === 'KeyG' && mode === 'drive') { if (!truck.hasAnchors) toast('Ground anchors are an upgrade in the HQ garage'); else if (truck.setAnchors(!truck.anchored)) toast(truck.anchored ? 'Anchors down' : 'Anchors up'); else toast('Stop the truck first'); }
  if (/^Digit[1-5]$/.test(e.code) && mode === 'walk') gadgets.select(Number(e.code.slice(5)) - 1);
  if (e.code === 'KeyM' && mode === 'drive') leanOn = !leanOn;
  if (e.code === 'KeyR') { truck.reset(); }
  if (e.code === 'KeyN') { tornado.respawnNear(truck.pos); toast('A new storm is forming'); }
  if (e.code === 'KeyQ') { const order = ['low', 'medium', 'high']; const q = order[(order.indexOf(world.quality) + 1) % 3]; world.setQuality(q); localStorage.setItem('sl_quality', q); autoQ = false; localStorage.setItem('sl_qmanual', '1'); toast('Graphics: ' + q + ' (auto off)'); }
  if (e.code === 'KeyH') $('help').classList.toggle('hide');
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
addEventListener('resize', () => world.resize());

function enterTruck() {
  if (truck.isUpsideDown()) { toast('The truck is on its roof. Press R to flip it.'); return; }
  mode = 'drive'; yaw = 0; pitch = -0.2; V.setInside(true);
  V.body.add(chaser.root); chaser.root.position.set(0.42, 0.12, -0.36); chaser.root.rotation.set(0, 0, 0); chaser.setFirstPerson(true);
}
function exitTruck() {
  if (Math.abs(truck.speed) > 4) { toast('Slow down before you get out'); return; }
  const left = new THREE.Vector3(1, 0, 0).applyQuaternion(truck.quat); left.y = 0; left.normalize();
  walker.pos.copy(truck.pos).addScaledVector(left, 2.5); walker.pos.y = T.height(walker.pos.x, walker.pos.z);
  walker.vel.set(0, 0, 0);
  const f = truck.forward(new THREE.Vector3()); yaw = Math.atan2(f.x, f.z) + yaw;
  mode = 'walk'; leanOn = false; V.setInside(false);
  world.scene.add(chaser.root); chaser.root.rotation.set(0, 0, 0); chaser.setFirstPerson(true);
}
function bedPoint() { return new THREE.Vector3(0, 0, -3.1).applyQuaternion(truck.quat).add(truck.pos); }
function interact() {
  if (mode === 'drive') { exitTruck(); return; }
  const spot = hq.spotNear(walker.pos);
  if (spot) { openSpot(spot.id); return; }
  const pr = gadgets.pickUpNear(walker.pos); if (pr) { toast('Probe back in hand'); return; }
  if (walker.pos.distanceTo(truck.pos) < 4.5) enterTruck(); else toast('Get closer to the truck');
}
function takeGear() {
  if (mode !== 'walk') return;
  if (walker.pos.distanceTo(bedPoint()) > 2.6) { toast('Stand at the back of the truck to take gear'); return; }
  if (!stock.probe && !stock.medkit) { toast('The bed is empty. Restock at HQ.'); return; }
  gadgets.inv.probe += stock.probe; gadgets.inv.medkit += stock.medkit; toast(`Took ${stock.probe} probes and ${stock.medkit} medkits`); stock.probe = 0; stock.medkit = 0; updateGearVisuals(); hud();
}
function openSpot(id) {
  keys.clear();
  if (id === 'tv') { if (progress.log.started) { endDay(); return; } tapesPanel(panels, hq); }
  if (id === 'board') achievementsPanel(panels, progress);
  if (id === 'terminal') garagePanel(panels, progress, applyProgress);
  if (id === 'supply') { restock(); gadgets.inv.medkit = Math.max(gadgets.inv.medkit, 1); toast('Truck restocked: ' + stats.probes + ' probes, ' + stats.medkits + ' medkits'); return; }
  if (id === 'locker') { lockerView = true; chaser.setFirstPerson(false); lockerPanel(panels, progress, () => { applyProgress(); progress.unlock('dressed'); }); }
  panels.onClose = () => { lockerView = false; chaser.setFirstPerson(true); showPaused(); };
  showPaused();
}

async function endDay() {
  setRec(false); reelView = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock(); showPaused();
  for (const m of progress.missions) if (!m.done && missionDone(m, progress.log)) m.done = true;
  let today = []; try { today = (await Tapes.all()).filter(t => t.day === progress.day); } catch (e) { }
  hq.playReel(today, { day: progress.day, missions: progress.missions, log: progress.log, total: progress.dayTotal() }, () => {
    dayPanel(panels, progress, (pay) => {
      toast('Collected ' + money(pay) + '. Day ' + progress.day + ' starts now.');
      restock(); gadgets.inv.medkit = Math.max(gadgets.inv.medkit, 1); truck.health = 100; walker.health = 100;
      tornado.respawnNear(new THREE.Vector3(T.HQ.x + 600, 0, T.HQ.z + 900)); hq.refreshBoards(); cashDirty = true;
    }, () => openSpot('terminal'), () => { panels.onClose = null; panels.close(); endDay(); });
    panels.onClose = () => { reelView = false; hq.stopReel(); showPaused(); };
  });
}
let toastT = 0; function toast(t) { $('toast').textContent = t; $('toast').style.opacity = 1; toastT = 2.8; }
let achQ = [], achT = 0;
progress.onUnlock = (a) => { achQ.push(a); hq.refreshBoards(); };
progress.onCash = () => { cashDirty = true; };
let cashDirty = true;

// ---------- recording tapes ----------
function setRec(on) {
  if (on === rec) return;
  rec = on;
  if (on) { tape = { score: 0, closest: 1e9, wind: 0, inFrame: 0, real: recorder.start() }; return; }
  const t = tape; tape = null; if (!t) return;
  const cash = Math.round(t.score * 14 * (stats.film || 1));
  const finish = (r) => {
    if (!r || r.seconds < 1) { if (!t.real) toast('This browser cannot record video'); return; }
    const L = progress.log; L.clips++; L.footagePay += cash; L.film += t.inFrame; if (t.inFrame > 0.5) L.close = Math.min(L.close, t.closest);
    Tapes.put({ id: Date.now(), day: progress.day, blob: r.blob, seconds: r.seconds, score: t.score, closest: t.closest, wind: t.wind, cash }).then(() => hq.refreshTV()).catch(() => { }); progress.unlock('first_tape');
    const len = Math.floor(r.seconds / 60) + ':' + String(Math.round(r.seconds % 60)).padStart(2, '0');
    toast(cash > 0 ? `Video clip saved (${len}) · worth ${money(cash)}, paid when you get home` : `Video clip saved (${len}). Get the tornado in frame to earn money.`);
    progress.save(); cashDirty = true;
  };
  if (t.real) recorder.stop().then(finish); else finish(null);
}

// ---------- audio (all synthesized) ----------
let ac, windG, windF, engO, engG, rainG, master;
function noiseBuf(sec, brown) { const n = ac.sampleRate * sec, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); let last = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; } return b; }
function loopNoise(brown) { const s = ac.createBufferSource(); s.buffer = noiseBuf(4, brown); s.loop = true; s.start(); return s; }
function thud(vol) { if (!ac) return; const s = ac.createBufferSource(); s.buffer = noiseBuf(0.4, true); const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300; const g = ac.createGain(); g.gain.setValueAtTime(vol, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.35); s.connect(f); f.connect(g); g.connect(master); s.start(); }
function startAudio() {
  if (ac) return; ac = new (window.AudioContext || window.webkitAudioContext)();
  master = ac.createGain(); master.gain.value = 0.7; master.connect(ac.destination);
  windF = ac.createBiquadFilter(); windF.type = 'bandpass'; windF.Q.value = 0.7; windF.frequency.value = 300;
  windG = ac.createGain(); windG.gain.value = 0; loopNoise(true).connect(windF); windF.connect(windG); windG.connect(master);
  const rf = ac.createBiquadFilter(); rf.type = 'highpass'; rf.frequency.value = 2500; rainG = ac.createGain(); rainG.gain.value = 0; loopNoise(false).connect(rf); rf.connect(rainG); rainG.connect(master);
  engO = ac.createOscillator(); engO.type = 'sawtooth'; const ef = ac.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 420; engG = ac.createGain(); engG.gain.value = 0.0;
  const sub = ac.createOscillator(); sub.type = 'triangle'; engO.connect(ef); sub.connect(ef); ef.connect(engG); engG.connect(master); engO.start(); sub.start(); engO.sub = sub;
  world.thunder = (d) => { const delay = d / 343; const s = ac.createBufferSource(); s.buffer = noiseBuf(5, true); const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(120, 900 - d * 0.5); const g = ac.createGain(); const t0 = ac.currentTime + delay; const vol = THREE.MathUtils.clamp(1.6 - d / 1500, 0.15, 1.4); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.05 + d / 6000); g.gain.exponentialRampToValueAtTime(0.001, t0 + 4.5); s.connect(f); f.connect(g); g.connect(master); s.start(t0); };
}

// ---------- footage score ----------
function filmScore(dt) {
  const cp = world.camera.position, tp = tornado.pos;
  const to = new THREE.Vector3(tp.x, tp.y + 60, tp.z).sub(cp); const d = to.length(); to.normalize();
  const look = world.camera.getWorldDirection(new THREE.Vector3());
  const inFrame = look.dot(to) > Math.cos(THREE.MathUtils.degToRad(world.camera.fov * 0.45));
  if (!inFrame) return 0;
  if (tape) tape.inFrame += dt;
  const closeness = THREE.MathUtils.clamp(1.3 - d / 900, 0.05, 1.2);
  return dt * 10 * closeness * (1 + zoom);
}

// ---------- HUD ----------
function drawMissions() {
  const L = progress.log; const home = L.started && hq.inside(mode === 'drive' ? truck.pos : walker.pos);
  $('mission').innerHTML = `<small>Day ${progress.day}</small>` + progress.missions.map(m => { const v = missionValue(m, L); const val = v == null ? '-' : (m.unit === 'ft' ? v.toLocaleString() + ' ft' : v + (m.unit ? ' ' + m.unit : '')); return `<div class="${m.done ? 'done' : ''}"><i>${m.done ? '✓' : m.bonus ? '★' : '●'}</i>${m.title}<span>${m.done ? money(m.reward) : val + ' / ' + (m.unit === 'ft' ? m.goal.toLocaleString() + ' ft' : m.goal + (m.unit ? ' ' + m.unit : ''))}</span></div>`; }).join('')
    + `<em>${home ? 'Home. Press E at the TV to wrap the day' : 'Today ' + money(progress.dayTotal()) + ' · collect it at HQ'}</em>`;
}
function hud() {
  $('cash').textContent = money(progress.cash);
  const slots = $('slots'); if (!slots.children.length) SLOTS.forEach((s, i) => { const d = document.createElement('div'); d.className = 'slot'; d.innerHTML = `<i>${i + 1}</i><b>${s.name}</b><span></span>`; slots.appendChild(d); });
  [...slots.children].forEach((d, i) => { d.classList.toggle('on', gadgets.slot === i); const id = SLOTS[i].id; d.querySelector('span').textContent = id === 'probe' ? '×' + gadgets.inv.probe : id === 'medkit' ? '×' + gadgets.inv.medkit : id === 'flashlight' ? (gadgets.lightOn ? 'on' : 'F') : ''; });
  slots.style.opacity = mode === 'walk' && !lockerView && !reelView ? 1 : 0;
}

// ---------- main loop ----------
let autoQ = localStorage.getItem('sl_qmanual') !== '1', slowT = 0;
const FIXED = 1 / 120; let acc = 0, last = performance.now(), fpsT = 0, fpsN = 0, fps = 60, radarT = 0, stepN = 0, hudT = 0, repairToast = false;
const leanQ = new THREE.Quaternion(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), eye = new THREE.Vector3(), tmpV = new THREE.Vector3(), tmpW = new THREE.Vector3();
const storm = { x: 0, z: 0, vx: 0, vz: 0 };
const youActor = { kind: 'you', pos: walker.pos, vel: walker.vel, radius: 0.4, yMin: 0, yMax: 1.8, mass: 80, hit: d => { walker.hit(d); thud(0.9); hurtFlash = 1; } };
const truckActor = { kind: 'truck', pos: truck.pos, vel: truck.vel, radius: 2.3, yMin: -0.9, yMax: 1.0, mass: 2100, hit: d => { truck.hit(d); thud(1.2); } };
let hurtFlash = 0, saveT = 5;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  fpsT += dt; fpsN++; if (fpsT > 0.5) { fps = fpsN / fpsT; fpsT = 0; fpsN = 0; $('fps').textContent = Math.round(fps) + ' fps · ' + world.quality + (autoQ ? ' auto' : '');
    // auto graphics: step down after 3 s of choppy frames, so the game stays smooth on slower computers and phones
    if (autoQ && !panels.open && !reelView && !document.hidden && world.quality !== 'low') { slowT = fps < 42 ? slowT + 0.5 : Math.max(0, slowT - 0.5); if (slowT >= 3) { slowT = 0; const q = world.quality === 'high' ? 'medium' : 'low'; world.setQuality(q); localStorage.setItem('sl_quality', q); toast('Graphics lowered to ' + q + ' to keep it smooth. Q changes it.'); } } }
  const frozen = panels.open;

  // controls
  const k = (c) => keys.has(c) && !frozen;
  if (mode === 'drive') {
    const fwd = k('KeyW') || k('ArrowUp'), back = k('KeyS') || k('ArrowDown');
    truck.input.thr = fwd ? 1 : (back && truck.speed < 1.5 ? -0.55 : 0);
    truck.input.brake = back && truck.speed >= 1.5 ? 1 : 0;
    truck.input.steer = ((k('KeyA') || k('ArrowLeft')) ? 1 : 0) - ((k('KeyD') || k('ArrowRight')) ? 1 : 0);
    truck.input.hand = k('Space') ? 1 : 0;
  } else {
    truck.input.thr = 0; truck.input.brake = 0.4; truck.input.steer = 0; truck.input.hand = 1;
    walker.input.z = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0);
    walker.input.x = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
    walker.input.sprint = k('ShiftLeft') || k('ShiftRight'); walker.input.jump = k('Space');
    walker.yaw = yaw;
  }

  // physics
  acc += dt;
  youActor.disabled = mode !== 'walk';
  while (acc >= FIXED) {
    tornado.update(FIXED, mode === 'drive' ? truck.pos : walker.pos);
    truck.step(FIXED, tornado);
    if (mode === 'walk') walker.step(FIXED, tornado, truck);
    if ((stepN++ & 1) === 0) debris.step(FIXED * 2, tornado, [youActor, truckActor]);
    acc -= FIXED;
  }
  debris.nudge(truck.pos, truck.vel, 2.6);

  // truck visuals
  V.root.position.copy(truck.pos); V.root.quaternion.copy(truck.quat);
  V.wheels.forEach((w, i) => { const pw = truck.wheels[i]; w.pivot.position.y = w.baseY + pw.comp; if (w.front) w.pivot.rotation.y = truck.steer; w.spin.rotation.x = pw.spin; });
  V.steer.rotation.z = -truck.steer * 3.2;
  tornado.windAt(tmpW.copy(truck.pos), tmpW); const tw = tmpW.clone().sub(truck.vel);
  V.anemo.rotation.y += dt * Math.min(40, tw.length() * 0.9);
  { const inv = truck.quat.clone().invert(); const lw = tw.clone().applyQuaternion(inv); V.vane.rotation.y += (Math.atan2(-lw.x, -lw.z) - V.vane.rotation.y) * Math.min(1, dt * 4); }
  V.lights.tailMat.emissiveIntensity = truck.input.brake > 0 || truck.input.hand > 0 && mode === 'drive' ? 1.6 : 0.35;
  V.root.updateMatrixWorld(true);

  // your body
  if (mode === 'walk') {
    const f = tmpV.set(Math.sin(yaw), 0, Math.cos(yaw));
    if (!lockerView) { const back = 0.2 + Math.max(0, -pitch) * 0.35; chaser.root.position.set(walker.pos.x - f.x * back, walker.pos.y, walker.pos.z - f.z * back); chaser.root.rotation.y = yaw; }
    chaser.animate(dt, walker.carry > 0 || (walker.flying && !walker.onGround && walker.vel.length() > 8) ? 'fly' : 'walk', Math.hypot(walker.vel.x, walker.vel.z));
  } else chaser.animate(dt, 'sit');

  // camera
  const cam = world.camera;
  zoom += ((camOn && !frozen ? 1 : 0) - zoom) * Math.min(1, dt * 6);
  chaser.root.visible = !reelView;
  if (reelView) {
    const tp = hq.tv.getWorldPosition(tmpV), n = hq.tv.getWorldDirection(new THREE.Vector3());
    cam.position.set(tp.x + n.x * 2.5, T.HQ.floor + 1.75, tp.z + n.z * 2.5); cam.lookAt(tp.x, tp.y - 0.08, tp.z);
  } else if (lockerView) {
    const H = T.HQ, sp = hq.mirrorSpot; chaser.root.position.set(sp.x, H.floor, sp.z); chaser.root.rotation.y = Math.PI * 0.08 + Math.sin(now / 1800) * 0.25;
    cam.position.set(sp.x - 0.7, H.floor + 1.45, sp.z + 3.0); cam.lookAt(sp.x - 0.75, H.floor + 1.05, sp.z);
  } else if (mode === 'drive') {
    lean += ((leanOn ? 1 : 0) - lean) * Math.min(1, dt * 5);
    eye.copy(V.eyeLocal);
    if (lean > 0.001) eye.lerp(tmpV.copy(V.screenLocal).addScaledVector(V.screenNormal, 0.42), lean);
    V.root.localToWorld(eye);
    const sh = truck.shake * 0.03 + Math.min(1, Math.abs(truck.speed) / 30) * 0.002;
    cam.position.copy(eye).add(tmpV.set((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, 0));
    tmpE.set(pitch, yaw + Math.PI, 0, 'YXZ'); tmpQ.setFromEuler(tmpE);
    cam.quaternion.copy(truck.quat).multiply(tmpQ);
    if (lean > 0.001) { const n = V.screenNormal; leanQ.setFromEuler(tmpE.set(Math.asin(-n.y), Math.atan2(n.x, n.z), 0, 'YXZ')); cam.quaternion.slerp(leanQ.premultiply(truck.quat), lean); }
  } else {
    const bob = Math.sin(walker.bob * 2) * 0.04;
    cam.position.set(walker.pos.x, walker.pos.y + 1.65 + bob, walker.pos.z);
    const tumble = walker.carry > 0 ? Math.sin(now / 160) * 0.5 : 0;
    cam.rotation.set(pitch, yaw + Math.PI, Math.sin(walker.bob) * 0.006 + tumble, 'YXZ');
  }
  const fov = reelView ? 52 : lockerView ? 50 : 75 - zoom * 45 - lean * 25; if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }

  // filming
  const me = mode === 'drive' ? truck.pos : walker.pos;
  const dist = Math.hypot(me.x - tornado.pos.x, me.z - tornado.pos.z);
  const windMs = mode === 'drive' ? truck.windSpeed || 0 : walker.windSpeed; const windMph = windMs * 2.237;
  if (rec && tape) { tape.score += filmScore(dt); tape.closest = Math.min(tape.closest, dist); tape.wind = Math.max(tape.wind, windMs); if (recorder.active && (performance.now() - recorder.t0) > 30000) { setRec(false); toast('Tapes stop at 30 seconds'); } }

  // gadgets
  const f = truck.forward(tmpV);
  gadgets.update(dt, { onFoot: mode === 'walk' && !lockerView, walker, truck, tornado, zoom, heading: yaw, mx: mdx, my: mdy, range: stats.range }); mdx = 0; mdy = 0;
  gadgets.recLed.material.color.setHex(rec && now % 1000 < 600 ? 0xff2a2a : 0x441111);

  // events: cash, achievements, hits
  for (const e of gadgets.events.splice(0)) {
    if (e.kind === 'toast') toast(e.text);
    if (e.kind === 'data') { progress.log.dataPay += e.cash; cashDirty = true; }
    if (e.kind === 'probe_drop') toast('Probe down. Get clear before the storm arrives.');
    if (e.kind === 'probe_hit') { progress.log.probePay += e.cash; progress.log.probe++; cashDirty = true; progress.unlock('direct_hit'); toast('Direct hit on your probe · ' + money(e.cash) + ' at the end of the day · ' + Math.round(e.wind * 2.237) + ' mph'); }
    if (e.kind === 'probe_lost') { world.scene.remove(e.probe.mesh); world.scene.add(e.probe.mesh); debris.adopt(e.probe.mesh, 'probe', new THREE.Vector3(0, 12, 0)); toast('The storm ripped a probe loose'); }
    if (e.kind === 'medkit') { progress.unlock('medic'); toast('Patched up'); }
  }
  for (const e of debris.events.splice(0)) { if (e.who === 'you') { progress.unlock('debris_hit'); toast('Hit by a flying ' + ({ hay: 'hay bale', board: 'fence board', sheet: 'roof sheet', trash: 'trash can', probe: 'probe' }[e.type] || e.type) + ' · -' + Math.round(e.dmg) + ' health'); } }
  if (dist < 305) progress.unlock('close_1000'); if (dist < 91) progress.unlock('close_300');
  if (mode === 'walk' && windMph > 150) progress.unlock('wind_150');
  if (mode === 'walk' && walker.health > 0) progress.log.wind = Math.max(progress.log.wind, windMph);
  if (!progress.log.started && !hq.inside(me) && !hq.inBay(me)) { progress.log.started = true; toast('Day ' + progress.day + ' is on. Come back to HQ to get paid.'); }
  missionT -= dt; if (missionT <= 0) { missionT = 0.5; drawMissions(); for (const m of progress.missions) if (!m.done && missionDone(m, progress.log)) { m.done = true; progress.save(); achQ.push(['', (m.bonus ? 'Bonus done: ' : 'Mission done: ') + m.short, money(m.reward) + ' waiting for you at HQ']); } }
  if (walker.landed) { walker.landed = false; if (walker.health > 0) progress.unlock('airborne'); }
  if (truck.lifted > 1) progress.unlock('truck_air');
  saveT -= dt; if (progress.dirty && saveT <= 0) { progress.dirty = false; saveT = 5; progress.save(); }

  // HQ bay: free repairs while parked inside
  if (hq.inBay(truck.pos) && Math.abs(truck.speed) < 0.5 && truck.health < 100) { truck.health = Math.min(100, truck.health + dt * 12); if (!repairToast) { repairToast = true; toast('Repairing the truck in the bay'); } } else if (!hq.inBay(truck.pos)) repairToast = false;
  // death and wrecks
  if (deadT > 0) { deadT -= dt; if (deadT <= 0) { $('fade').style.opacity = 0; } }
  else if (mode === 'walk' && walker.health <= 0) { deadT = 2.5; $('fade').style.opacity = 1; $('fadetext').textContent = 'You were badly hurt. The team got you back to HQ.'; progress.addCash(-200); setTimeout(() => { walker.health = 100; walker.carry = 0; walker.vel.set(0, 0, 0); walker.pos.set(T.HQ.x + 2, T.HQ.floor, T.HQ.z + 6); yaw = Math.PI / 2; }, 900); }
  else if (truck.health <= 0) { deadT = 2.5; $('fade').style.opacity = 1; $('fadetext').textContent = 'The truck is wrecked. It was towed back to HQ.'; progress.addCash(-300); setTimeout(() => { parkInBay(); truck.health = 100; if (mode === 'drive') { yaw = 0; pitch = -0.2; } }, 900); }

  // world
  const wind = tornado.windAt(cam.position, new THREE.Vector3());
  world.update(dt, { tornado, wind, onThunder: (d) => world.thunder && world.thunder(d) });
  hq.update(dt, { tornado });

  // dash screens
  drawGauges(V.gauges, Math.abs(truck.speed), truck.rpm, 0.72); V.gauges.tex.needsUpdate = true;
  radarT -= dt; if (radarT <= 0) { radarT = 0.08; storm.x = tornado.pos.x; storm.z = tornado.pos.z; storm.vx = tornado.vel.x; storm.vz = tornado.vel.z; drawRadar(V.radar, world.clock, truck.pos, Math.atan2(f.x, f.z), storm, stats.range); V.radar.tex.needsUpdate = true; }

  world.render();

  // HUD
  $('spd').textContent = mode === 'drive' ? Math.round(Math.abs(truck.speed) * 2.237) + ' mph' : 'on foot';
  $('dst').textContent = dist < 1609 ? Math.round(dist * 3.281) + ' ft' : (dist / 1609).toFixed(1) + ' mi';
  $('wnd').textContent = Math.round(windMph) + ' mph';
  $('hp').style.width = truck.health + '%'; $('me').style.width = walker.health + '%';
  $('ftg').textContent = tape ? Math.floor(tape.score) : 0;
  $('cam').style.opacity = zoom > 0.05 ? Math.min(1, zoom * 1.4) : 0; $('recdot').style.visibility = rec && (now % 1000 < 600) ? 'visible' : 'hidden'; { const sec = rec && recorder.active ? (performance.now() - recorder.t0) / 1000 : 0; $('rectime').textContent = rec ? 'REC ' + Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0') + ' / 0:30' : 'STBY'; }
  $('hud').style.opacity = lockerView || reelView ? 0 : 1 - zoom; $('mission').style.opacity = lockerView || reelView || zoom > 0.5 ? 0 : 1;
  document.body.classList.toggle('danger', dist < 200);
  hurtFlash = Math.max(0, hurtFlash - dt * 2); $('hurt').style.opacity = Math.max(hurtFlash, walker.health < 35 && mode === 'walk' ? 0.35 : 0);
  let prompt = '';
  if (!frozen && !reelView) {
    if (mode === 'drive') prompt = Math.abs(truck.speed) < 2 ? 'E  get out' + (truck.hasAnchors ? (truck.anchored ? '   ·   G  anchors up' : '   ·   G  anchors down') : '') : (truck.anchored ? 'Anchored' : '');
    else { const spot = hq.spotNear(walker.pos); if (spot) prompt = spot.id === 'tv' && progress.log.started ? 'E  end the day: watch today\'s clips and get paid' : spot.text; else if (gadgets.nearProbe(walker.pos)) prompt = 'E  pick up the probe'; else if (walker.pos.distanceTo(bedPoint()) < 2.6) prompt = 'T  take gear from the bed'; else if (walker.pos.distanceTo(truck.pos) < 4.5) prompt = 'E  get in'; }
  }
  $('prompt').textContent = prompt;
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = 0; }
  if (achT > 0) { achT -= dt; if (achT <= 0) $('ach').style.opacity = 0; } else if (achQ.length) { const a = achQ.shift(); $('achkind').textContent = a[0] ? 'Achievement' : 'Mission'; $('achname').textContent = a[1]; $('achdesc').textContent = a[2]; $('ach').style.opacity = 1; achT = 3.5; }
  hudT -= dt; if (hudT <= 0 || cashDirty) { hudT = 0.25; cashDirty = false; hud(); }

  // audio
  if (ac) {
    const ins = mode === 'drive' ? 0.45 : hq.inside(walker.pos) ? 0.3 : 1;
    windG.gain.setTargetAtTime(Math.min(1, 0.04 + windMph / 140) * ins, ac.currentTime, 0.2);
    windF.frequency.setTargetAtTime(200 + windMph * 9, ac.currentTime, 0.3);
    rainG.gain.setTargetAtTime(world.rainMat.uniforms.amount.value * 0.08 * ins, ac.currentTime, 0.4);
    const rpm = mode === 'drive' ? truck.rpm : 0; engO.frequency.setTargetAtTime(28 + rpm / 40, ac.currentTime, 0.08); engO.sub.frequency.setTargetAtTime(14 + rpm / 80, ac.currentTime, 0.08);
    engG.gain.setTargetAtTime(mode === 'drive' ? 0.05 + truck.input.thr * 0.05 : 0.012, ac.currentTime, 0.15);
  }
}
addEventListener('beforeunload', () => progress.save());
$('loading').style.display = 'none';
$('intro').style.display = 'flex';
requestAnimationFrame(frame);
window.SL = { rec: setRec, endDay, world, truck, tornado, walker, debris, gadgets, hq, progress, chaser, look(y, p) { yaw = y; pitch = p; }, enter: enterTruck, exit: exitTruck, spot: openSpot, get mode() { return mode; } };
