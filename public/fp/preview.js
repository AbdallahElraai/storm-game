// Stormline first-person preview: drive the chase truck, step out, film the storm.
import * as THREE from 'three';
import { FPWorld } from './world.js';
import { Tornado, Truck, Walker } from './physics.js';
import { drawGauges, drawRadar } from './truck.js';
const T = globalThis.StormTerrain;

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const world = new FPWorld(canvas, localStorage.getItem('sl_quality') || 'high');
await world.build(p => { $('bar').style.width = Math.round(p * 100) + '%'; });

const tornado = new Tornado(7);
tornado.pos.set(420, 0, 700); tornado.vel.set(-5, 0, -3); tornado.vmax = 80; tornado.vnow = 70;
const truck = new Truck();
const walker = new Walker();
const V = world.truck; // visual truck

// ---------- state ----------
let mode = 'drive';                 // 'drive' | 'walk'
let yaw = 0, pitch = -0.05;         // in the cab these are relative to the truck
let lean = 0, leanOn = false;
let camOn = false, rec = false, footage = 0, zoom = 0;
const keys = new Set();
let locked = false;

// ---------- input ----------
canvas.addEventListener('click', () => { if (!locked) canvas.requestPointerLock(); });
$('start').addEventListener('click', () => { $('start').parentElement.style.display = 'none'; canvas.requestPointerLock(); startAudio(); });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; $('paused').style.display = locked || $('intro').style.display !== 'none' ? 'none' : 'flex'; });
$('paused').addEventListener('click', () => canvas.requestPointerLock());
document.addEventListener('mousemove', e => {
  if (!locked) return; const k = 0.0022 * (camOn ? 0.45 : 1);
  yaw -= e.movementX * k; pitch -= e.movementY * k;
  pitch = THREE.MathUtils.clamp(pitch, -1.35, 1.35);
  if (mode === 'drive') { yaw = THREE.MathUtils.clamp(yaw, -2.3, 2.3); pitch = THREE.MathUtils.clamp(pitch, -0.9, 0.7); }
});
document.addEventListener('mousedown', e => { if (!locked) return; if (e.button === 2) { camOn = true; } if (e.button === 0 && camOn) { rec = !rec; } });
document.addEventListener('mouseup', e => { if (e.button === 2) { camOn = false; rec = false; } });
document.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyE') toggleVehicle();
  if (e.code === 'KeyM' && mode === 'drive') leanOn = !leanOn;
  if (e.code === 'KeyR') { truck.reset(); }
  if (e.code === 'KeyN') { tornado.respawnNear(truck.pos); }
  if (e.code === 'KeyQ') { const order = ['low', 'medium', 'high']; const q = order[(order.indexOf(world.quality) + 1) % 3]; world.setQuality(q); localStorage.setItem('sl_quality', q); toast('Graphics: ' + q); }
  if (e.code === 'KeyH') $('help').classList.toggle('hide');
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
addEventListener('resize', () => world.resize());

function toggleVehicle() {
  if (mode === 'drive') {
    if (Math.abs(truck.speed) > 4) { toast('Slow down before you get out'); return; }
    const left = new THREE.Vector3(1, 0, 0).applyQuaternion(truck.quat); left.y = 0; left.normalize();
    walker.pos.copy(truck.pos).addScaledVector(left, 2.5); walker.pos.y = T.height(walker.pos.x, walker.pos.z);
    walker.vel.set(0, 0, 0);
    const f = truck.forward(new THREE.Vector3()); yaw = Math.atan2(f.x, f.z) + yaw;
    mode = 'walk'; leanOn = false; V.setInside(false);
  } else {
    if (walker.pos.distanceTo(truck.pos) > 4.5) { toast('Get closer to the truck'); return; }
    if (truck.isUpsideDown()) { toast('The truck is on its roof. Press R to flip it.'); return; }
    mode = 'drive'; yaw = 0; pitch = -0.05; V.setInside(true);
  }
}
V.setInside(true);

let toastT = 0; function toast(t) { $('toast').textContent = t; $('toast').style.opacity = 1; toastT = 2.5; }

// ---------- audio (all synthesized) ----------
let ac, windG, windF, engO, engG, rainG;
function noiseBuf(sec, brown) { const n = ac.sampleRate * sec, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); let last = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; } return b; }
function loopNoise(brown) { const s = ac.createBufferSource(); s.buffer = noiseBuf(4, brown); s.loop = true; s.start(); return s; }
function startAudio() {
  if (ac) return; ac = new (window.AudioContext || window.webkitAudioContext)();
  const master = ac.createGain(); master.gain.value = 0.7; master.connect(ac.destination);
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
  const closeness = THREE.MathUtils.clamp(1.3 - d / 900, 0.05, 1.2);
  return dt * 10 * closeness * (1 + zoom);
}

// ---------- main loop ----------
const FIXED = 1 / 120; let acc = 0, last = performance.now(), fpsT = 0, fpsN = 0, fps = 60, radarT = 0;
const leanQ = new THREE.Quaternion(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), eye = new THREE.Vector3(), tmpV = new THREE.Vector3();
const storm = { x: 0, z: 0, vx: 0, vz: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  fpsT += dt; fpsN++; if (fpsT > 0.5) { fps = fpsN / fpsT; fpsT = 0; fpsN = 0; $('fps').textContent = Math.round(fps) + ' fps · ' + world.quality; }

  // controls
  const k = (c) => keys.has(c);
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
  while (acc >= FIXED) {
    tornado.update(FIXED, mode === 'drive' ? truck.pos : walker.pos);
    truck.step(FIXED, tornado);
    if (mode === 'walk') walker.step(FIXED, tornado, truck);
    acc -= FIXED;
  }

  // truck visuals
  V.root.position.copy(truck.pos); V.root.quaternion.copy(truck.quat);
  V.wheels.forEach((w, i) => { const pw = truck.wheels[i]; w.pivot.position.y = w.baseY + (pw.comp - 0.14); if (w.front) w.pivot.rotation.y = truck.steer; w.spin.rotation.x = pw.spin; });
  V.steer.rotation.z = -truck.steer * 3.2;
  V.root.updateMatrixWorld(true);

  // camera
  const cam = world.camera;
  zoom += ((camOn ? 1 : 0) - zoom) * Math.min(1, dt * 6);
  if (mode === 'drive') {
    lean += ((leanOn ? 1 : 0) - lean) * Math.min(1, dt * 5);
    eye.copy(V.eyeLocal);
    if (lean > 0.001) eye.lerp(tmpV.copy(V.screenLocal).addScaledVector(V.screenNormal, 0.42), lean);
    V.root.localToWorld(eye);
    const sh = truck.shake * 0.03 + Math.min(1, Math.abs(truck.speed) / 30) * 0.002;
    cam.position.copy(eye).add(tmpV.set((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, 0));
    tmpE.set(pitch, yaw + Math.PI, 0, 'YXZ'); tmpQ.setFromEuler(tmpE);
    cam.quaternion.copy(truck.quat).multiply(tmpQ);
    if (lean > 0.001) { // look straight at the dash radar
      const n = V.screenNormal; leanQ.setFromEuler(tmpE.set(Math.asin(-n.y), Math.atan2(n.x, n.z), 0, "YXZ"));
      cam.quaternion.slerp(leanQ.premultiply(truck.quat), lean);
    }
  } else {
    const bob = Math.sin(walker.bob * 2) * 0.04;
    cam.position.set(walker.pos.x, walker.pos.y + 1.65 + bob, walker.pos.z);
    cam.rotation.set(pitch, yaw + Math.PI, Math.sin(walker.bob) * 0.006, 'YXZ');
  }
  const fov = 75 - zoom * 45 - lean * 25; if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }

  // filming
  if (rec) footage += filmScore(dt);

  // world
  const wind = tornado.windAt(cam.position, new THREE.Vector3());
  world.update(dt, { tornado, wind, onThunder: (d) => world.thunder && world.thunder(d) });

  // dash screens
  const f = truck.forward(tmpV);
  drawGauges(V.gauges, Math.abs(truck.speed), truck.rpm, 0.72); V.gauges.tex.needsUpdate = true;
  radarT -= dt; if (radarT <= 0) { radarT = 0.08; storm.x = tornado.pos.x; storm.z = tornado.pos.z; storm.vx = tornado.vel.x; storm.vz = tornado.vel.z; drawRadar(V.radar, world.clock, truck.pos, Math.atan2(f.x, f.z), storm); V.radar.tex.needsUpdate = true; }

  world.render();

  // HUD
  const me = mode === 'drive' ? truck.pos : walker.pos;
  const dist = Math.hypot(me.x - tornado.pos.x, me.z - tornado.pos.z);
  const windMph = (mode === 'drive' ? truck.windSpeed || wind.length() : walker.windSpeed) * 2.237;
  $('spd').textContent = mode === 'drive' ? Math.round(Math.abs(truck.speed) * 2.237) + ' mph' : 'on foot';
  $('dst').textContent = dist < 1609 ? Math.round(dist * 3.281) + ' ft' : (dist / 1609).toFixed(1) + ' mi';
  $('wnd').textContent = Math.round(windMph) + ' mph';
  const hp = mode === 'drive' ? truck.health : walker.health; $('hp').style.width = hp + '%';
  $('ftg').textContent = Math.floor(footage);
  $('cam').style.opacity = zoom > 0.05 ? Math.min(1, zoom * 1.4) : 0; $('recdot').style.visibility = rec && (now % 1000 < 600) ? 'visible' : 'hidden';
  $('hud').style.opacity = 1 - zoom;
  document.body.classList.toggle('danger', dist < 200);
  $('prompt').textContent = mode === 'walk' && walker.pos.distanceTo(truck.pos) < 4.5 ? 'E  get in' : (mode === 'drive' && Math.abs(truck.speed) < 2 ? 'E  get out' : '');
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = 0; }

  // audio
  if (ac) {
    const ins = mode === 'drive' ? 0.45 : 1;
    windG.gain.setTargetAtTime(Math.min(1, 0.04 + windMph / 140) * ins, ac.currentTime, 0.2);
    windF.frequency.setTargetAtTime(200 + windMph * 9, ac.currentTime, 0.3);
    rainG.gain.setTargetAtTime(world.rainMat.uniforms.amount.value * 0.08 * ins, ac.currentTime, 0.4);
    const rpm = mode === 'drive' ? truck.rpm : 0; engO.frequency.setTargetAtTime(28 + rpm / 40, ac.currentTime, 0.08); engO.sub.frequency.setTargetAtTime(14 + rpm / 80, ac.currentTime, 0.08);
    engG.gain.setTargetAtTime(mode === 'drive' ? 0.05 + truck.input.thr * 0.05 : 0.012, ac.currentTime, 0.15);
  }
}
$('loading').style.display = 'none';
$('intro').style.display = 'flex';
requestAnimationFrame(frame);
window.SL = { world, truck, tornado, walker, look(y, p) { yaw = y; pitch = p; } };
