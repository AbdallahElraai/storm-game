// Stormline: first-person co-op storm chasing. Start at HQ, take the truck out with your crew, film the storm,
// drop probes, come home, watch the day's clips on the TV and get paid. Solo or online with up to 8 friends.
import * as THREE from '../vendor/three.module.js';
import { FPWorld } from './world.js';
import { Tornado, Truck, Walker } from './physics.js';
import { drawGauges, drawRadar } from './truck.js';
import { Debris } from './storm.js';
import { Chaser, LOOK_OPTIONS } from './character.js';
import { Gadgets, Tapes, Recorder, SLOTS } from './gadgets.js';
import { HQ, Progress, Panels, PAINTS, money, tapesPanel, achievementsPanel, garagePanel, lockerPanel, dayPanel, briefingPanel, missionDone } from './hq.js';
import { Net, JOBS } from './net.js';
import { Touch, isTouch } from './touch.js';
const T = globalThis.StormTerrain;

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const TOUCH = isTouch();
document.body.classList.toggle('touch', TOUCH);
const world = new FPWorld(canvas, localStorage.getItem('sl_quality') || (TOUCH ? 'low' : 'high'));

// ---------- lobby (shown while the plains are still building) ----------
const lobbyChoice = lobby();
await world.build(p => { $('bar').style.width = Math.round(p * 100) + '%'; $('loadnote').textContent = 'Building the plains ' + Math.round(p * 100) + '%'; });
$('loadnote').textContent = 'The plains are ready';

let net = null, choice = await lobbyChoice, welcome = null;
while (choice.mode !== 'solo') { // keep the lobby up until the crew connects, or they pick solo
  net = new Net();
  net.on('toast', t => toast(t));
  try {
    const backupCode = localStorage.getItem('sl_crewsave') || '';
    let backup = null; try { backup = backupCode ? JSON.parse(localStorage.getItem('sl_crew_' + backupCode) || 'null') : null; } catch (e) { }
    welcome = await net.connect(choice.mode === 'create'
      ? { act: 'create', name: choice.name, look: readMe().look, job: choice.job, saveCode: backupCode, save: backup }
      : { act: 'join', code: choice.code, name: choice.name, look: readMe().look, job: choice.job });
    break;
  } catch (e) { net.close(); net = null; choice = await lobby(e.message); }
}
let progress;
if (!net) progress = new Progress('sl_save');
else {
  if (net.isHost) localStorage.setItem('sl_crewsave', net.saveCode);
  progress = new Progress(net.isHost ? 'sl_crew_' + net.saveCode : null);
  if (welcome.save) progress.applyCrew(welcome.save);
  progress.net = net;
}
progress.name = choice.name; progress.job = choice.job; progress.save();
function readMe() { try { return JSON.parse(localStorage.getItem('sl_me') || '{}'); } catch (e) { return {}; } }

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
const touch = TOUCH ? new Touch() : null;

// seats: 0 driver, 1 front passenger, 2 to 7 standing in the bed
const SEATS = [
  { name: 'driver', body: new THREE.Vector3(0.42, 0.12, -0.36), eye: new THREE.Vector3(0.42, 1.70, -0.30), cab: true, pose: 'sit' },
  { name: 'passenger', body: new THREE.Vector3(-0.42, 0.12, -0.36), eye: new THREE.Vector3(-0.42, 1.70, -0.30), cab: true, pose: 'sit' },
];
// six more standing in the bed, three rows of two, so the whole crew of 8 fits
for (const z of [-1.25, -1.8, -2.35]) for (const x of [0.42, -0.42]) SEATS.push({ name: 'bed', body: new THREE.Vector3(x, 0.92, z), eye: new THREE.Vector3(x, 2.55, z + 0.05), cab: false, pose: 'idle' });
const seatName = (i) => i === 0 ? 'driving' : i === 1 ? 'passenger' : 'in the bed';
const bodyToRoot = (v) => v.clone().applyMatrix4(V.body.matrix); V.body.updateMatrix();
SEATS.forEach(s => { s.eyeRoot = bodyToRoot(s.eye); });

function parkInBay() { truck.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hq.bay.yaw); truck.pos.set(hq.bay.x, T.height(hq.bay.x, hq.bay.z) + 1.0, hq.bay.z); truck.vel.set(0, 0, 0); truck.ang.set(0, 0, 0); truck.anchored = false; }
parkInBay();
{ const n = net ? [...net.players.keys()].indexOf(net.you) : 0; walker.pos.set(hq.bay.x + 6.5 - (n % 4) * 1.1, T.HQ.floor, hq.bay.z + 3.5 + Math.floor(n / 4) * 1.2); }

// ---------- state ----------
let seat = -1;                       // -1 on foot, else the truck seat you are in
const inTruck = () => seat >= 0;
let yaw = Math.atan2(-6.5, -3.5), pitch = -0.12;
let lean = 0, leanOn = false;
let camOn = false, rec = false, zoom = 0, tape = null;
let mdx = 0, mdy = 0, lockerView = false, reelView = false, deadT = 0, missionT = 0;
const keys = new Set();
let locked = false;
let stats = {};
const job = progress.job;
const iOwnTruck = () => !net || net.truckOwner === net.you;
const iRunStorm = () => !net || net.isHost;

function applyProgress() {
  stats = progress.stats();
  if (job === 'camera') stats.film *= 1.5;
  if (job === 'radar') stats.range += 1500;
  if (job === 'probe') stats.probes += 2;
  if (job === 'mechanic') stats.medkits += 1;
  walker.boots = stats.boots; truck.power = stats.power; truck.gripMul = stats.grip; truck.armor = stats.armor; truck.hasAnchors = stats.anchors;
  V.setPaint(PAINTS[progress.paint][1]);
  chaser.apply(progress.look); chaser.setFirstPerson(!lockerView);
  gadgets.setLook(LOOK_OPTIONS.skin[progress.look.skin], LOOK_OPTIONS.topColor[progress.look.topColor]);
  hq.refreshBoards(); updateGearVisuals(); hud();
  if (net) net.me({ look: progress.look });
}
function restock() { stock.probe = stats.probes; stock.medkit = stats.medkits; updateGearVisuals(); }
function updateGearVisuals() { V.gear.probes.forEach((p, i) => p.visible = i < stock.probe); V.gear.medkit.visible = stock.medkit > 0; }
applyProgress(); restock(); gadgets.inv.medkit = 1;

// ---------- input ----------
const active = () => (TOUCH ? !panels.open && started : locked);
let started = false;
function lockPointer() { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (e) { } }
canvas.addEventListener('click', () => { if (!TOUCH && !locked && !panels.open && started) lockPointer(); });
$('start').addEventListener('click', () => {
  $('intro').style.display = 'none'; started = true; startAudio();
  if (TOUCH) { try { document.documentElement.requestFullscreen?.().catch(() => { }); screen.orientation?.lock?.('landscape').catch(() => { }); } catch (e) { } touch.show(true); }
  const go = () => { showPaused(); if (!TOUCH) lockPointer(); };
  if (!progress.log.started) { briefingPanel(panels, progress, () => openSpot('terminal')); panels.onClose = go; } else go();
});
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; showPaused(); });
function showPaused() { $('paused').style.display = TOUCH || locked || panels.open || reelView || !started ? 'none' : 'flex'; if (touch) touch.show(started && !panels.open && !reelView); }
$('paused').addEventListener('click', () => lockPointer());
function look(dx, dy, k) {
  yaw -= dx * k; pitch -= dy * k;
  pitch = THREE.MathUtils.clamp(pitch, -1.35, 1.35);
  if (inTruck() && SEATS[seat].cab) { yaw = THREE.MathUtils.clamp(yaw, -2.3, 2.3); pitch = THREE.MathUtils.clamp(pitch, -0.9, 0.7); }
}
document.addEventListener('mousemove', e => {
  if (!locked) return; mdx += e.movementX; mdy += e.movementY;
  look(e.movementX, e.movementY, 0.0022 * (camOn ? 0.45 : 1));
});
function primary() { if (camOn) setRec(!rec); else if (!inTruck()) useGadget(); }
function aim(on) { camOn = on; if (on && !inTruck()) gadgets.select(0); if (!on) setRec(false); }
document.addEventListener('mousedown', e => {
  if (!locked) return;
  if (e.button === 2) aim(true);
  if (e.button === 0) primary();
});
document.addEventListener('mouseup', e => { if (e.button === 2) aim(false); });
document.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (panels.open || !started) return;
  if (reelView) { if (['KeyE', 'Space', 'Escape', 'Enter'].includes(e.code)) hq.skipReel(); return; }
  keys.add(e.code);
  if (e.repeat) return;
  key(e.code);
});
function key(code) {
  if (code === 'KeyE') interact();
  if (code === 'KeyT') takeGear();
  if (code === 'KeyX') fieldRepair();
  if (code === 'KeyF' && !inTruck()) gadgets.toggleLight();
  if (code === 'KeyL') { V.lights.head.visible = !V.lights.head.visible; V.lights.headMat.emissiveIntensity = V.lights.head.visible ? 1.4 : 0.1; }
  if (code === 'KeyG' && seat === 0) { if (!truck.hasAnchors) toast('Ground anchors are an upgrade in the HQ garage'); else if (truck.setAnchors(!truck.anchored)) toast(truck.anchored ? 'Anchors down' : 'Anchors up'); else toast('Stop the truck first'); }
  if (/^Digit[1-5]$/.test(code) && !inTruck()) gadgets.select(Number(code.slice(5)) - 1);
  if (code === 'KeyM' && inTruck() && SEATS[seat].cab) leanOn = !leanOn;
  if (code === 'KeyR') { if (iOwnTruck()) truck.reset(); else toast('The driver can flip the truck with R'); }
  if (code === 'KeyN') { if (iRunStorm()) { tornado.respawnNear(inTruck() ? truck.pos : walker.pos); toast('A new storm is forming'); } else net.ev({ k: 'newstorm' }); }
  if (code === 'KeyQ') { const order = ['low', 'medium', 'high']; const q = order[(order.indexOf(world.quality) + 1) % 3]; world.setQuality(q); localStorage.setItem('sl_quality', q); autoQ = false; localStorage.setItem('sl_qmanual', '1'); toast('Graphics: ' + q + ' (auto off)'); }
  if (code === 'KeyH') $('help').classList.toggle('hide');
  if (code === 'Tab') $('crew').classList.toggle('big');
}
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
addEventListener('resize', () => world.resize());
if (touch) {
  touch.onLook = (dx, dy) => { mdx += dx; mdy += dy; look(dx, dy, 0.0052 * (camOn ? 0.45 : 1)); };
  touch.onButton = (b, down) => {
    if (!active()) return;
    if (reelView) { if (down) hq.skipReel(); return; }
    if (b === 'use' && down) primary();
    if (b === 'cam' && down) aim(!camOn);
    if (b === 'e' && down) interact();
    if (b === 't' && down) takeGear();
    if (b === 'x' && down) fieldRepair();
    if (b === 'light' && down) key('KeyF');
    if (b === 'jump') { if (down) keys.add('Space'); else keys.delete('Space'); }
    if (b === 'run' && down) touch.sprint = !touch.sprint;
    if (b === 'menu' && down) key('KeyH');
    if (b === 'quality' && down) key('KeyQ');
    if (b === 'lean' && down) key('KeyM');
    if (b === 'slot' && down != null) { if (!inTruck()) gadgets.select(down); }
  };
}

// ---------- truck seats ----------
function mountSeat(i) {
  seat = i; const S = SEATS[i];
  yaw = 0; pitch = S.cab ? -0.2 : -0.1; V.setInside(S.cab); leanOn = false;
  V.body.add(chaser.root); chaser.root.position.copy(S.body); chaser.root.rotation.set(0, 0, 0); chaser.setFirstPerson(true);
  toast(i === 0 ? 'Driving' : i === 1 ? 'Front passenger seat' : 'Riding in the bed. Hold on.');
}
function unmountSeat() {
  if (seat < 0) return;
  const left = new THREE.Vector3(seat % 2 === 0 ? 1 : -1, 0, 0).applyQuaternion(truck.quat); left.y = 0; left.normalize();
  const back = seat >= 2 ? truck.forward(new THREE.Vector3()).multiplyScalar(-1.6) : new THREE.Vector3();
  walker.pos.copy(truck.pos).addScaledVector(left, 2.5).add(back); walker.pos.y = T.height(walker.pos.x, walker.pos.z);
  walker.vel.copy(truck.vel).multiplyScalar(0.5); walker.vel.y = 0;
  const f = truck.forward(new THREE.Vector3()); yaw = Math.atan2(f.x, f.z) + yaw;
  seat = -1; leanOn = false; V.setInside(false); camOn = false; setRec(false);
  world.scene.add(chaser.root); chaser.root.rotation.set(0, 0, 0); chaser.setFirstPerson(true);
}
function wantSeat(order) {
  if (truck.isUpsideDown()) { toast('The truck is on its roof. Press R to flip it.'); return; }
  if (!net) { mountSeat(0); return; }
  const free = order.find(i => !net.seats[i]);
  if (free == null) { toast('The truck is full'); return; }
  pendingSeat = free; net.seat(free);
}
let pendingSeat = -1, parkPending = false;
function leaveTruck() {
  if (seat === 0 && Math.abs(truck.speed) > 4) { toast('Slow down before you get out'); return; }
  if (seat >= 0 && seat !== 0 && Math.abs(truck.speed) > 9) { toast('Too fast to jump out'); return; }
  unmountSeat(); if (net) net.seat(-1);
}
function bedPoint() { return new THREE.Vector3(0, 0, -3.1).applyQuaternion(truck.quat).add(truck.pos); }
function interact() {
  if (inTruck()) { leaveTruck(); return; }
  const spot = hq.spotNear(walker.pos);
  if (spot) { openSpot(spot.id); return; }
  const pr = gadgets.pickUpNear(walker.pos); if (pr) { toast('Probe back in hand'); return; }
  if (walker.pos.distanceTo(truck.pos) < 4.5) {
    // the side of the truck you stand on picks the seat: left door drives, right door rides shotgun, the back is the bed
    const loc = walker.pos.clone().sub(truck.pos).applyQuaternion(truck.quat.clone().invert());
    const bed = [2, 3, 4, 5, 6, 7];
    const order = loc.z < -1.8 ? [...bed, 0, 1] : loc.x > 0 ? [0, 1, ...bed] : [1, 0, ...bed];
    wantSeat(job === 'driver' && !net?.seats[0] ? [0, 1, ...bed] : order);
  } else toast('Get closer to the truck');
}
function takeGear() {
  if (inTruck()) return;
  if (walker.pos.distanceTo(bedPoint()) > 2.6) { toast('Stand at the back of the truck to take gear'); return; }
  if (!stock.probe && !stock.medkit) { toast('The bed is empty. Restock at HQ.'); return; }
  gadgets.inv.probe += stock.probe; gadgets.inv.medkit += stock.medkit; toast(`Took ${stock.probe} probes and ${stock.medkit} medkits`); stock.probe = 0; stock.medkit = 0; updateGearVisuals(); hud();
}
let repairCD = 0;
function fieldRepair() {
  if (job !== 'mechanic') { toast('Only the mechanic can fix the truck in the field. Free repairs at the HQ bay.'); return; }
  if (inTruck() || walker.pos.distanceTo(truck.pos) > 4.5) { toast('Stand next to the truck to fix it'); return; }
  if (repairCD > 0) { toast('Tools are cooling down: ' + Math.ceil(repairCD) + ' s'); return; }
  if (truck.health >= 99) { toast('The truck is in good shape'); return; }
  repairCD = 25; if (iOwnTruck()) truck.health = Math.min(100, truck.health + 35); else net.ev({ k: 'repair', n: 35 });
  toast('Patched the truck: +35'); progress.unlock('medic');
}
function useGadget() {
  // a medkit heals the closest hurt friend first
  if (SLOTS[gadgets.slot].id === 'medkit' && net && gadgets.inv.medkit > 0) {
    let best = null, bd = 2.8;
    for (const r of remotes.values()) { const s = r.cur; if (!s || r.seat >= 0 || s.h >= 100) continue; const d = Math.hypot(s.x - walker.pos.x, s.z - walker.pos.z); if (d < bd) { bd = d; best = r; } }
    if (best) { gadgets.inv.medkit--; net.ev({ k: 'heal', to: best.id, n: job === 'mechanic' ? 70 : 45, by: progress.name }); toast('Patched up ' + best.p.name); progress.unlock('medic'); hud(); return; }
  }
  gadgets.use(walker, tornado);
}
function openSpot(id) {
  keys.clear();
  if (id === 'tv') { if (progress.log.started) { callEndDay(); return; } tapesPanel(panels, hq); }
  if (id === 'board') achievementsPanel(panels, progress);
  if (id === 'terminal') garagePanel(panels, progress, applyProgress);
  if (id === 'supply') { restock(); gadgets.inv.medkit = Math.max(gadgets.inv.medkit, 1); toast('Truck restocked: ' + stats.probes + ' probes, ' + stats.medkits + ' medkits'); return; }
  if (id === 'locker') { lockerView = true; chaser.setFirstPerson(false); lockerPanel(panels, progress, () => { applyProgress(); progress.unlock('dressed'); }); }
  panels.onClose = () => { lockerView = false; chaser.setFirstPerson(true); showPaused(); };
  showPaused();
}

// ---------- end of the day (the whole crew) ----------
function callEndDay() { if (net) net.ev({ k: 'endday', by: progress.name }); else endDay(); }
async function endDay(by) {
  if (reelView) return;
  setRec(false); camOn = false; reelView = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock();
  if (panels.open) { panels.onClose = null; panels.close(); }
  if (inTruck()) { unmountSeat(); }
  if (!hq.inside(walker.pos)) { walker.pos.set(T.HQ.x + 2 + Math.random() * 2, T.HQ.floor, T.HQ.z + 4 + Math.random() * 2); walker.vel.set(0, 0, 0); }
  if (iRunStorm()) { if (net) { net.send({ t: 'unseatall' }); parkPending = true; } parkInBay(); truck.health = 100; }
  if (by && by !== progress.name) toast(by + ' wrapped the day at the TV');
  showPaused();
  if (!progress.client) for (const m of progress.missions) if (!m.done && missionDone(m, progress.log)) m.done = true;
  let today = []; try { today = (await Tapes.all()).filter(t => t.day === progress.day); } catch (e) { }
  hq.playReel(today, { day: progress.day, missions: progress.missions, log: progress.log, total: progress.dayTotal() }, () => {
    dayPanel(panels, progress, () => { if (!net || net.isHost) collect(); else net.op({ k: 'collect' }); }, () => openSpot('terminal'), () => { panels.onClose = null; panels.close(); reelView = false; endDay(); });
    panels.onClose = () => { reelView = false; hq.stopReel(); showPaused(); };
  });
}
function collect() { // host or solo
  if (collecting) return; collecting = true;
  const pay = progress.nextDay();
  if (net) { net.save(progress.crewData()); lastSaveSent = JSON.stringify(progress.crewData()); net.ev({ k: 'newday', pay }); } else newDay(pay);
}
let collecting = false;
function newDay(pay) {
  collecting = false;
  toast('Collected ' + money(pay) + '. Day ' + progress.day + ' starts now.');
  restock(); gadgets.inv.medkit = Math.max(gadgets.inv.medkit, 1); walker.health = 100;
  if (iRunStorm()) { truck.health = 100; tornado.respawnNear(new THREE.Vector3(T.HQ.x + 600, 0, T.HQ.z + 900)); }
  hq.refreshBoards(); cashDirty = true; doneSeen = new Set(); missionDay = progress.day;
  hq.stopReel(); reelView = false;
  panels.onClose = null; panels.close();
  briefingPanel(panels, progress, () => openSpot('terminal'), pay);
  panels.onClose = () => showPaused();
  showPaused();
}

let toastT = 0; function toast(t) { $('toast').textContent = t; $('toast').style.opacity = 1; toastT = 2.8; }
let achQ = [], achT = 0;
progress.onUnlock = (a) => { achQ.push(a); hq.refreshBoards(); };
progress.onCash = () => { cashDirty = true; };
let cashDirty = true;
let doneSeen = new Set(progress.missions.filter(m => m.done).map(m => m.title)), missionDay = progress.day;

// ---------- recording tapes ----------
function setRec(on) {
  if (on === rec) return;
  rec = on;
  if (on) { tape = { score: 0, closest: 1e9, wind: 0, inFrame: 0, real: recorder.start() }; return; }
  const t = tape; tape = null; if (!t) return;
  const cash = Math.round(t.score * 14 * (stats.film || 1));
  const finish = (r) => {
    if (!r || r.seconds < 1) { if (!t.real) toast('This browser cannot record video'); return; }
    progress.logAdd('clips', 1); progress.logAdd('footagePay', cash); progress.logAdd('film', t.inFrame); if (t.inFrame > 0.5) progress.logMin('close', t.closest);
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
  if (ac) return; try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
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
  const lookDir = world.camera.getWorldDirection(new THREE.Vector3());
  const inFrame = lookDir.dot(to) > Math.cos(THREE.MathUtils.degToRad(world.camera.fov * 0.45));
  if (!inFrame) return 0;
  if (tape) tape.inFrame += dt;
  const closeness = THREE.MathUtils.clamp(1.3 - d / 900, 0.05, 1.2);
  return dt * 10 * closeness * (1 + zoom);
}

// ---------- your crew: other players ----------
const remotes = new Map(); // id -> { id, p, chaser, tag, buf, cur, seat }
function nameTag(text, sub) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 72; const x = c.getContext('2d');
  x.fillStyle = 'rgba(10,12,14,0.6)'; x.beginPath(); x.roundRect(4, 4, 248, 64, 14); x.fill();
  x.fillStyle = '#f3efe6'; x.font = '600 30px Barlow Condensed, Arial Narrow, sans-serif'; x.textAlign = 'center'; x.fillText(text, 128, 34);
  x.fillStyle = '#e8a23a'; x.font = '20px Barlow Condensed, Arial Narrow, sans-serif'; x.fillText(sub, 128, 58);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.renderOrder = 10; s.scale.set(0.9, 0.25, 1); s.position.y = 2.25; return s;
}
function addRemote(p) {
  if (!net || p.id === net.you) return;
  let r = remotes.get(p.id);
  if (!r) { r = { id: p.id, p, chaser: new Chaser(p.look || {}), buf: [], cur: null, seat: -1 }; world.scene.add(r.chaser.root); remotes.set(p.id, r); }
  r.p = p; r.chaser.apply(p.look || {}); r.chaser.setFirstPerson(false);
  if (r.tag) { r.chaser.root.remove(r.tag); r.tag.material.map.dispose(); }
  r.tag = nameTag(p.name, (JOBS[p.job] || JOBS.camera).name); r.chaser.root.add(r.tag);
  drawCrew();
}
function removeRemote(id) { const r = remotes.get(id); if (!r) return; r.chaser.root.parent?.remove(r.chaser.root); remotes.delete(id); drawCrew(); }
function placeRemotes(dt) {
  const now = performance.now() - 120; // draw friends 120 ms in the past so their movement stays smooth
  for (const r of remotes.values()) {
    const b = r.buf; while (b.length > 2 && b[1].t <= now) b.shift();
    let s;
    if (b.length >= 2 && b[0].t <= now) { const a = b[0], c = b[1], k = THREE.MathUtils.clamp((now - a.t) / Math.max(1, c.t - a.t), 0, 1.5); s = { ...c.s, x: a.s.x + (c.s.x - a.s.x) * k, y: a.s.y + (c.s.y - a.s.y) * k, z: a.s.z + (c.s.z - a.s.z) * k, yw: a.s.yw + angDiff(a.s.yw, c.s.yw) * k }; }
    else if (b.length) s = b[b.length - 1].s;
    if (!s) continue; r.cur = s;
    const si = net.seats.indexOf(r.id); const root = r.chaser.root;
    if (si >= 0) {
      if (root.parent !== V.body) V.body.add(root);
      root.position.copy(SEATS[si].body); root.rotation.set(0, si >= 2 ? (s.yw || 0) : 0, 0);
      r.chaser.animate(dt, SEATS[si].pose);
    } else {
      if (root.parent !== world.scene) world.scene.add(root);
      root.position.set(s.x, s.y, s.z); root.rotation.set(0, s.yw, 0);
      r.chaser.animate(dt, s.a === 'f' ? 'fly' : 'walk', s.v || 0);
    }
    r.seat = si;
  }
}
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
function drawCrew() {
  const el = $('crew'); if (!net) { el.style.display = 'none'; return; }
  const rows = [[net.you, progress.name, job, walker.health, true], ...[...remotes.values()].map(r => [r.id, r.p.name, r.p.job, r.cur ? r.cur.h : 100, false])];
  el.innerHTML = `<small>Crew ${net.code}${net.isHost ? ' · you host' : ''}</small>` + rows.map(([id, n, j, h, me]) => {
    const si = net.seats.indexOf(id);
    return `<div><b>${esc(n)}${me ? ' (you)' : ''}</b><span>${(JOBS[j] || JOBS.camera).name}${si >= 0 ? ' · ' + seatName(si) : ''}</span><i style="width:${Math.max(0, h | 0)}%"></i></div>`;
  }).join('');
}
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// network: who owns what
let stormNet = null, truckNet = null, lastSaveSent = '', netT = 0, saveT2 = 0, crewT = 0;
if (net) {
  for (const p of net.players.values()) addRemote(p);
  if (net.isHost && !lastSaveSent) { lastSaveSent = JSON.stringify(progress.crewData()); net.save(progress.crewData()); }
  net.on('join', p => { addRemote(p); toast(p.name + ' joined the crew'); });
  net.on('me', p => { if (p.id === net.you) return; addRemote(p); });
  net.on('leave', id => { const r = remotes.get(id); if (r) toast(r.p.name + ' left'); removeRemote(id); });
  net.on('host', m => { if (net.isHost) { toast('You are the crew host now'); progress.crewKey = 'sl_crew_' + net.saveCode; localStorage.setItem('sl_crewsave', net.saveCode); progress.save(); } drawCrew(); });
  net.on('st', m => { const r = remotes.get(m.id); if (!r) return; r.buf.push({ t: performance.now(), s: m.s }); if (r.buf.length > 8) r.buf.shift(); });
  net.on('storm', m => { stormNet = { s: m.s, t: performance.now() }; });
  net.on('truck', m => { truckNet = { s: m.s, t: performance.now() }; });
  net.on('save', m => {
    const before = JSON.stringify([progress.up, progress.paint]);
    if (m.d && m.d.day !== progress.day) progress.pend = progress.pendMax = null; // a new day: yesterday's unsent bits no longer count
    progress.receive(m.d); cashDirty = true;
    if (JSON.stringify([progress.up, progress.paint]) !== before) applyProgress();
  });
  net.on('seats', () => {
    const mine = net.seats.indexOf(net.you);
    if (mine >= 0 && mine !== seat) { if (seat >= 0) unmountSeat(); mountSeat(mine); }
    else if (mine < 0 && seat >= 0) unmountSeat();
    pendingSeat = -1; drawCrew();
    if (parkPending && net.isHost && !net.seats.some(Boolean)) { parkPending = false; parkInBay(); truck.health = 100; } // the truck comes home once nobody is driving it
  });
  net.on('seatno', () => { if (pendingSeat >= 0) { pendingSeat = -1; toast('Someone just took that seat. Press E again.'); } });
  net.on('op', m => { if (!net.isHost) return; if (m.o.k === 'collect') collect(); else progress.applyOp(m.o); });
  net.on('ev', m => {
    const e = m.e;
    if (e.k === 'endday') endDay(m.from === net.you ? null : e.by);
    if (e.k === 'newday') newDay(e.pay);
    if (e.k === 'newstorm' && net.isHost) { tornado.respawnNear(walker.pos); }
    if (e.k === 'newstorm') toast('A new storm is forming');
    if (e.k === 'heal' && e.to === net.you) { walker.health = Math.min(100, walker.health + (e.n || 45)); toast(esc(e.by || 'A friend') + ' patched you up'); }
    if (e.k === 'repair' && iOwnTruck()) truck.health = Math.min(100, truck.health + (e.n || 35));
    if (e.k === 'call' && m.from !== net.you) toast(e.text);
  });
  net.on('status', (s) => { if (s === 'reconnecting') toast('Connection lost. Reconnecting…'); if (s === 'back') { toast('Back online'); for (const p of net.players.values()) addRemote(p); } });
}
function sendNet(dt) {
  netT -= dt; if (netT > 0) return; netT = 0.1;
  const p = walker.pos;
  net.state({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), yw: +yaw.toFixed(3), a: walker.carry > 0 || (walker.flying && !walker.onGround) ? 'f' : 'w', v: +Math.hypot(walker.vel.x, walker.vel.z).toFixed(1), h: Math.round(walker.health), c: camOn ? 1 : 0 });
  if (iRunStorm()) net.storm({ x: +tornado.pos.x.toFixed(1), z: +tornado.pos.z.toFixed(1), vx: +tornado.vel.x.toFixed(2), vz: +tornado.vel.z.toFixed(2), vm: tornado.vmax, c: tornado.core, a: +tornado.age.toFixed(1), n: +(tornado.vnow || tornado.vmax).toFixed(1) });
  if (iOwnTruck()) { const q = truck.quat, r2 = (v) => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]; net.truck({ p: r2(truck.pos), q: [+q.x.toFixed(4), +q.y.toFixed(4), +q.z.toFixed(4), +q.w.toFixed(4)], v: r2(truck.vel), w: r2(truck.ang), st: +truck.steer.toFixed(3), h: Math.round(truck.health), an: truck.anchored ? 1 : 0, sp: +truck.speed.toFixed(2), rpm: Math.round(truck.rpm), br: truck.input.brake > 0 || truck.input.hand > 0 ? 1 : 0, hl: V.lights.head.visible ? 1 : 0, ws: Math.round(truck.windSpeed || 0) }); }
  progress.flush();
  saveT2 -= 0.1; if (net.isHost && saveT2 <= 0) { saveT2 = 1; const s = JSON.stringify(progress.crewData()); if (s !== lastSaveSent) { lastSaveSent = s; net.save(JSON.parse(s)); } }
}
const _q = new THREE.Quaternion(), _v = new THREE.Vector3();
function followTruck(dt) { // someone else drives: glide toward their latest truck state
  if (!truckNet) return;
  const s = truckNet.s, age = Math.min(0.3, (performance.now() - truckNet.t) / 1000);
  _v.set(s.p[0] + s.v[0] * age, s.p[1] + s.v[1] * age, s.p[2] + s.v[2] * age);
  truck.vel.set(s.v[0], s.v[1], s.v[2]); truck.ang.set(s.w[0], s.w[1], s.w[2]);
  truck.pos.addScaledVector(truck.vel, dt);
  if (truck.pos.distanceTo(_v) > 6) truck.pos.copy(_v); else truck.pos.lerp(_v, Math.min(1, dt * 8));
  _q.set(s.q[0], s.q[1], s.q[2], s.q[3]); truck.quat.slerp(_q, Math.min(1, dt * 10));
  truck.steer = s.st; truck.health = s.h; truck.anchored = !!s.an; truck.speed = s.sp; truck.rpm = s.rpm; truck.windSpeed = s.ws;
  truck.input.brake = s.br; truck.input.thr = 0; truck.input.hand = 0;
  if (!!s.hl !== V.lights.head.visible) { V.lights.head.visible = !!s.hl; V.lights.headMat.emissiveIntensity = s.hl ? 1.4 : 0.1; }
  truck.wheels.forEach(w => { w.spin += truck.speed / truck.radius * dt; w.comp = 0.08; });
}
function followStorm(dt) { // the host runs the storm, everyone else follows it
  tornado.age += dt;
  if (!stormNet) { tornado.pos.addScaledVector(tornado.vel, dt); tornado.pos.y = T.height(tornado.pos.x, tornado.pos.z); return; }
  const s = stormNet.s, age = Math.min(1, (performance.now() - stormNet.t) / 1000);
  tornado.vel.set(s.vx, 0, s.vz); tornado.vmax = s.vm; tornado.core = s.c; tornado.vnow = s.n;
  const tx = s.x + s.vx * age, tz = s.z + s.vz * age;
  tornado.pos.addScaledVector(tornado.vel, dt);
  if (Math.hypot(tx - tornado.pos.x, tz - tornado.pos.z) > 60) tornado.pos.set(tx, 0, tz);
  else { tornado.pos.x += (tx - tornado.pos.x) * Math.min(1, dt * 3); tornado.pos.z += (tz - tornado.pos.z) * Math.min(1, dt * 3); }
  tornado.pos.y = T.height(tornado.pos.x, tornado.pos.z);
}
function stormAnchor() { // the storm stays near whichever chaser is closest to it
  let best = inTruck() ? truck.pos : walker.pos, bd = best.distanceTo(tornado.pos);
  for (const r of remotes.values()) { if (!r.cur) continue; const p = r.seat >= 0 ? truck.pos : _v.set(r.cur.x, r.cur.y, r.cur.z); const d = p.distanceTo(tornado.pos); if (d < bd) { bd = d; best = p.clone(); } }
  return best;
}
// spotter: calls out when the storm turns or gets close, to the whole crew
let spotT = 0, spotHeading = null, spotClose = false;
function spotter(dt) {
  if (job !== 'spotter') return;
  spotT -= dt; if (spotT > 0) return; spotT = 1;
  const h = Math.atan2(tornado.vel.x, tornado.vel.z);
  const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const dir = dirs[(Math.round(((h + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 4)) + 8) % 8];
  const me = inTruck() ? truck.pos : walker.pos, d = Math.hypot(me.x - tornado.pos.x, me.z - tornado.pos.z);
  const call = (text) => { toast(text); if (net) net.ev({ k: 'call', text }); };
  if (spotHeading != null && Math.abs(angDiff(spotHeading, h)) > 0.45) call(progress.name + ' (spotter): the storm turned, now moving ' + dir);
  spotHeading = h;
  if (d < 800 && !spotClose) { spotClose = true; call(progress.name + ' (spotter): tornado within half a mile'); }
  if (d > 1000) spotClose = false;
}

// ---------- HUD ----------
function drawMissions() {
  const L = progress.log; const home = L.started && hq.inside(inTruck() ? truck.pos : walker.pos);
  $('mission').innerHTML = `<small>Day ${progress.day}</small>` + progress.missions.map(m => { const v = m.id === 'close' ? (L.close < 1e8 ? Math.round(L.close * 3.281) : null) : Math.floor(L[m.id]); const val = v == null ? '-' : (m.unit === 'ft' ? v.toLocaleString() + ' ft' : v + (m.unit ? ' ' + m.unit : '')); return `<div class="${m.done ? 'done' : ''}"><i>${m.done ? '✓' : m.bonus ? '★' : '●'}</i>${m.title}<span>${m.done ? money(m.reward) : val + ' / ' + (m.unit === 'ft' ? m.goal.toLocaleString() + ' ft' : m.goal + (m.unit ? ' ' + m.unit : ''))}</span></div>`; }).join('')
    + `<em>${home ? 'Home. Press E at the TV to wrap the day' : 'Today ' + money(progress.dayTotal()) + ' · collect it at HQ'}</em>`;
}
function hud() {
  $('cash').textContent = money(progress.cash);
  const slots = $('slots'); if (!slots.children.length) SLOTS.forEach((s, i) => { const d = document.createElement('div'); d.className = 'slot'; d.dataset.slot = i; d.innerHTML = `<i>${i + 1}</i><b>${s.name}</b><span></span>`; slots.appendChild(d); });
  [...slots.children].forEach((d, i) => { d.classList.toggle('on', gadgets.slot === i); const id = SLOTS[i].id; d.querySelector('span').textContent = id === 'probe' ? '×' + gadgets.inv.probe : id === 'medkit' ? '×' + gadgets.inv.medkit : id === 'flashlight' ? (gadgets.lightOn ? 'on' : TOUCH ? '' : 'F') : ''; });
  slots.style.opacity = !inTruck() && !lockerView && !reelView ? 1 : 0;
  slots.style.pointerEvents = TOUCH && !inTruck() ? 'auto' : 'none';
}
if (TOUCH) $('slots').addEventListener('touchstart', e => { const s = e.target.closest('.slot'); if (s) { e.preventDefault(); touch.onButton('slot', Number(s.dataset.slot)); hud(); } }, { passive: false });

// ---------- main loop ----------
let autoQ = localStorage.getItem('sl_qmanual') !== '1', slowT = 0;
const FIXED = 1 / 120; let acc = 0, last = performance.now(), fpsT = 0, fpsN = 0, fps = 60, radarT = 0, stepN = 0, hudT = 0, repairToast = false;
const leanQ = new THREE.Quaternion(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), eye = new THREE.Vector3(), tmpV = new THREE.Vector3(), tmpW = new THREE.Vector3();
const storm = { x: 0, z: 0, vx: 0, vz: 0 };
const youActor = { kind: 'you', pos: walker.pos, vel: walker.vel, radius: 0.4, yMin: 0, yMax: 1.8, mass: 80, hit: d => { walker.hit(d); thud(0.9); hurtFlash = 1; } };
const truckActor = { kind: 'truck', pos: truck.pos, vel: truck.vel, radius: 2.3, yMin: -0.9, yMax: 1.0, mass: 2100, hit: d => { if (iOwnTruck()) truck.hit(d); thud(1.2); } };
let hurtFlash = 0, saveT = 5;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  fpsT += dt; fpsN++; if (fpsT > 0.5) { fps = fpsN / fpsT; fpsT = 0; fpsN = 0; $('fps').textContent = Math.round(fps) + ' fps · ' + world.quality + (autoQ ? ' auto' : '');
    // auto graphics: step down after 3 s of choppy frames, so the game stays smooth on slower computers and phones
    if (autoQ && started && !panels.open && !reelView && !document.hidden && world.quality !== 'low') { slowT = fps < 42 ? slowT + 0.5 : Math.max(0, slowT - 0.5); if (slowT >= 3) { slowT = 0; const q = world.quality === 'high' ? 'medium' : 'low'; world.setQuality(q); localStorage.setItem('sl_quality', q); toast('Graphics lowered to ' + q + ' to keep it smooth. Q changes it.'); } } }
  const frozen = panels.open || !started;
  repairCD = Math.max(0, repairCD - dt);

  // controls
  const k = (c) => keys.has(c) && !frozen;
  const ti = touch && !frozen ? touch.stick : { x: 0, y: 0 };
  if (seat === 0) {
    const fwd = k('KeyW') || k('ArrowUp') || ti.y > 0.25, back = k('KeyS') || k('ArrowDown') || ti.y < -0.25;
    const thrA = ti.y > 0.25 ? Math.min(1, ti.y * 1.3) : 1;
    truck.input.thr = fwd ? thrA : (back && truck.speed < 1.5 ? -0.55 : 0);
    truck.input.brake = back && truck.speed >= 1.5 ? 1 : 0;
    truck.input.steer = ((k('KeyA') || k('ArrowLeft')) ? 1 : 0) - ((k('KeyD') || k('ArrowRight')) ? 1 : 0) - (Math.abs(ti.x) > 0.12 ? ti.x : 0);
    truck.input.hand = k('Space') ? 1 : 0;
  } else if (iOwnTruck()) { truck.input.thr = 0; truck.input.brake = 0.4; truck.input.steer = 0; truck.input.hand = 1; }
  if (!inTruck()) {
    walker.input.z = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0) + ti.y;
    walker.input.x = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0) + ti.x;
    walker.input.z = THREE.MathUtils.clamp(walker.input.z, -1, 1); walker.input.x = THREE.MathUtils.clamp(walker.input.x, -1, 1);
    walker.input.sprint = k('ShiftLeft') || k('ShiftRight') || (touch && touch.sprint); walker.input.jump = k('Space');
    walker.yaw = yaw;
  }

  // physics
  acc += dt;
  youActor.disabled = inTruck();
  const owner = iOwnTruck(), runStorm = iRunStorm();
  const anchor = runStorm ? stormAnchor() : null;
  if (!runStorm) followStorm(dt);
  if (!owner) followTruck(dt);
  while (acc >= FIXED) {
    if (runStorm) tornado.update(FIXED, anchor);
    if (owner) truck.step(FIXED, tornado);
    if (!inTruck()) walker.step(FIXED, tornado, truck);
    if ((stepN++ & 1) === 0) debris.step(FIXED * 2, tornado, [youActor, truckActor]);
    acc -= FIXED;
  }
  debris.nudge(truck.pos, truck.vel, 2.6);
  if (net) { sendNet(dt); placeRemotes(dt); crewT -= dt; if (crewT <= 0) { crewT = 1; drawCrew(); } }
  spotter(dt);

  // truck visuals
  V.root.position.copy(truck.pos); V.root.quaternion.copy(truck.quat);
  V.wheels.forEach((w, i) => { const pw = truck.wheels[i]; w.pivot.position.y = w.baseY + pw.comp; if (w.front) w.pivot.rotation.y = truck.steer; w.spin.rotation.x = pw.spin; });
  V.steer.rotation.z = -truck.steer * 3.2;
  tornado.windAt(tmpW.copy(truck.pos), tmpW); const tw = tmpW.clone().sub(truck.vel);
  V.anemo.rotation.y += dt * Math.min(40, tw.length() * 0.9);
  { const inv = truck.quat.clone().invert(); const lw = tw.clone().applyQuaternion(inv); V.vane.rotation.y += (Math.atan2(-lw.x, -lw.z) - V.vane.rotation.y) * Math.min(1, dt * 4); }
  V.lights.tailMat.emissiveIntensity = truck.input.brake > 0 || truck.input.hand > 0 && seat === 0 ? 1.6 : 0.35;
  V.root.updateMatrixWorld(true);

  // your body
  if (!inTruck()) {
    const f = tmpV.set(Math.sin(yaw), 0, Math.cos(yaw));
    if (!lockerView) { const back = 0.2 + Math.max(0, -pitch) * 0.35; chaser.root.position.set(walker.pos.x - f.x * back, walker.pos.y, walker.pos.z - f.z * back); chaser.root.rotation.y = yaw; }
    chaser.animate(dt, walker.carry > 0 || (walker.flying && !walker.onGround && walker.vel.length() > 8) ? 'fly' : 'walk', Math.hypot(walker.vel.x, walker.vel.z));
  } else { chaser.animate(dt, SEATS[seat].pose); if (seat >= 2) chaser.root.rotation.y = yaw; }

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
  } else if (inTruck()) {
    const S = SEATS[seat];
    lean += ((leanOn ? 1 : 0) - lean) * Math.min(1, dt * 5);
    eye.copy(seat === 0 ? V.eyeLocal : S.eyeRoot);
    if (lean > 0.001) eye.lerp(tmpV.copy(V.screenLocal).addScaledVector(V.screenNormal, 0.42), lean);
    V.root.localToWorld(eye);
    const sh = truck.shake * 0.03 + Math.min(1, Math.abs(truck.speed) / 30) * (S.cab ? 0.002 : 0.006);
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
  const me = inTruck() ? truck.pos : walker.pos;
  const dist = Math.hypot(me.x - tornado.pos.x, me.z - tornado.pos.z);
  const windMs = inTruck() ? truck.windSpeed || 0 : walker.windSpeed; const windMph = windMs * 2.237;
  if (rec && tape) { tape.score += filmScore(dt); tape.closest = Math.min(tape.closest, dist); tape.wind = Math.max(tape.wind, windMs); if (recorder.active && (performance.now() - recorder.t0) > 30000) { setRec(false); toast('Tapes stop at 30 seconds'); } }

  // gadgets
  const f = truck.forward(tmpV);
  gadgets.update(dt, { onFoot: !inTruck() && !lockerView, walker, truck, tornado, zoom, heading: yaw, mx: mdx, my: mdy, range: stats.range }); mdx = 0; mdy = 0;
  gadgets.recLed.material.color.setHex(rec && now % 1000 < 600 ? 0xff2a2a : 0x441111);

  // events: cash, achievements, hits
  for (const e of gadgets.events.splice(0)) {
    if (e.kind === 'toast') toast(e.text);
    if (e.kind === 'data') { progress.logAdd('dataPay', e.cash * (job === 'probe' ? 1.5 : 1)); cashDirty = true; }
    if (e.kind === 'probe_drop') toast('Probe down. Get clear before the storm arrives.');
    if (e.kind === 'probe_hit') { if (job === 'probe') e.cash = Math.round(e.cash * 1.5); progress.logAdd('probePay', e.cash); progress.logAdd('probe', 1); cashDirty = true; progress.unlock('direct_hit'); toast('Direct hit on your probe · ' + money(e.cash) + ' at the end of the day · ' + Math.round(e.wind * 2.237) + ' mph'); if (net) net.ev({ k: 'call', text: progress.name + ' got a direct probe hit!' }); }
    if (e.kind === 'probe_lost') { world.scene.remove(e.probe.mesh); world.scene.add(e.probe.mesh); debris.adopt(e.probe.mesh, 'probe', new THREE.Vector3(0, 12, 0)); toast('The storm ripped a probe loose'); }
    if (e.kind === 'medkit') { progress.unlock('medic'); toast('Patched up'); }
  }
  for (const e of debris.events.splice(0)) { if (e.who === 'you') { progress.unlock('debris_hit'); toast('Hit by a flying ' + ({ hay: 'hay bale', board: 'fence board', sheet: 'roof sheet', trash: 'trash can', probe: 'probe' }[e.type] || e.type) + ' · -' + Math.round(e.dmg) + ' health'); } }
  if (dist < 305) progress.unlock('close_1000'); if (dist < 91) progress.unlock('close_300');
  if (!inTruck() && windMph > 150) progress.unlock('wind_150');
  if (!inTruck() && walker.health > 0) progress.logMax('wind', windMph);
  if (!progress.log.started && !hq.inside(me) && !hq.inBay(me)) { if (progress.start()) toast('Day ' + progress.day + ' is on. Come back to HQ to get paid.'); }
  missionT -= dt; if (missionT <= 0) {
    missionT = 0.5; drawMissions();
    if (!progress.client) for (const m of progress.missions) if (!m.done && missionDone(m, progress.log)) { m.done = true; progress.save(); }
    if (missionDay !== progress.day) { missionDay = progress.day; doneSeen = new Set(); }
    for (const m of progress.missions) if (m.done && !doneSeen.has(m.title)) { doneSeen.add(m.title); achQ.push(['', (m.bonus ? 'Bonus done: ' : 'Mission done: ') + m.short, money(m.reward) + ' waiting for you at HQ']); }
  }
  if (walker.landed) { walker.landed = false; if (walker.health > 0) progress.unlock('airborne'); }
  if (truck.lifted > 1) progress.unlock('truck_air');
  saveT -= dt; if (progress.dirty && saveT <= 0) { progress.dirty = false; saveT = 5; progress.save(); }

  // HQ bay: free repairs while parked inside
  if (owner && hq.inBay(truck.pos) && Math.abs(truck.speed) < 0.5 && truck.health < 100) { truck.health = Math.min(100, truck.health + dt * 12); if (!repairToast && inTruck()) { repairToast = true; toast('Repairing the truck in the bay'); } } else if (!hq.inBay(truck.pos)) repairToast = false;
  // death and wrecks
  if (deadT > 0) { deadT -= dt; if (deadT <= 0) { $('fade').style.opacity = 0; } }
  else if (!inTruck() && walker.health <= 0) { deadT = 2.5; $('fade').style.opacity = 1; $('fadetext').textContent = 'You were badly hurt. The team got you back to HQ.'; progress.addCash(-200); setTimeout(() => { walker.health = 100; walker.carry = 0; walker.vel.set(0, 0, 0); walker.pos.set(T.HQ.x + 2, T.HQ.floor, T.HQ.z + 6); yaw = Math.PI / 2; }, 900); }
  else if (owner && truck.health <= 0) { deadT = 2.5; $('fade').style.opacity = 1; $('fadetext').textContent = 'The truck is wrecked. It was towed back to HQ.'; progress.addCash(-300); setTimeout(() => { parkInBay(); truck.health = 100; if (seat >= 0) { yaw = 0; pitch = -0.2; } }, 900); }

  // world
  const wind = tornado.windAt(cam.position, new THREE.Vector3());
  world.update(dt, { tornado, wind, onThunder: (d) => world.thunder && world.thunder(d) });
  hq.update(dt, { tornado });

  // dash screens (only drawn when you are in the cab)
  if (inTruck() && SEATS[seat].cab) {
    drawGauges(V.gauges, Math.abs(truck.speed), truck.rpm, 0.72); V.gauges.tex.needsUpdate = true;
    radarT -= dt; if (radarT <= 0) { radarT = 0.08; storm.x = tornado.pos.x; storm.z = tornado.pos.z; storm.vx = tornado.vel.x; storm.vz = tornado.vel.z; drawRadar(V.radar, world.clock, truck.pos, Math.atan2(f.x, f.z), storm, stats.range); V.radar.tex.needsUpdate = true; }
  }

  world.render();

  // HUD
  $('spd').textContent = inTruck() ? Math.round(Math.abs(truck.speed) * 2.237) + ' mph' : 'on foot';
  $('dst').textContent = dist < 1609 ? Math.round(dist * 3.281) + ' ft' : (dist / 1609).toFixed(1) + ' mi';
  $('wnd').textContent = Math.round(windMph) + ' mph';
  $('hp').style.width = truck.health + '%'; $('me').style.width = walker.health + '%';
  $('ftg').textContent = tape ? Math.floor(tape.score) : 0;
  $('cam').style.opacity = zoom > 0.05 ? Math.min(1, zoom * 1.4) : 0; $('recdot').style.visibility = rec && (now % 1000 < 600) ? 'visible' : 'hidden'; { const sec = rec && recorder.active ? (performance.now() - recorder.t0) / 1000 : 0; $('rectime').textContent = rec ? 'REC ' + Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0') + ' / 0:30' : 'STBY'; }
  $('hud').style.opacity = lockerView || reelView ? 0 : 1 - zoom; $('mission').style.opacity = lockerView || reelView || zoom > 0.5 ? 0 : 1;
  if (job === 'navigator' || (job === 'radar')) { const a = Math.atan2(tornado.pos.x - me.x, tornado.pos.z - me.z); const head = inTruck() ? Math.atan2(f.x, f.z) + yaw : yaw; $('nav').style.display = reelView || lockerView ? 'none' : 'block'; $('navarrow').style.transform = `rotate(${-(a - head) * 180 / Math.PI}deg)`; $('navtext').textContent = (job === 'navigator' ? 'Storm ' : 'Radar ') + (dist < 1609 ? Math.round(dist * 3.281) + ' ft' : (dist / 1609).toFixed(1) + ' mi'); }
  document.body.classList.toggle('danger', dist < 200);
  hurtFlash = Math.max(0, hurtFlash - dt * 2); $('hurt').style.opacity = Math.max(hurtFlash, walker.health < 35 && !inTruck() ? 0.35 : 0);
  let prompt = '';
  if (!frozen && !reelView) {
    if (seat === 0) prompt = Math.abs(truck.speed) < 2 ? 'E  get out' + (truck.hasAnchors ? (truck.anchored ? '   ·   G  anchors up' : '   ·   G  anchors down') : '') : (truck.anchored ? 'Anchored' : '');
    else if (inTruck()) prompt = Math.abs(truck.speed) < 9 ? 'E  get out' : '';
    else { const spot = hq.spotNear(walker.pos); if (spot) prompt = spot.id === 'tv' && progress.log.started ? 'E  end the day: watch today\'s clips and get paid' : spot.text; else if (gadgets.nearProbe(walker.pos)) prompt = 'E  pick up the probe'; else if (walker.pos.distanceTo(bedPoint()) < 2.6) prompt = 'T  take gear from the bed' + (net ? '   ·   E  ride in the bed' : ''); else if (walker.pos.distanceTo(truck.pos) < 4.5) prompt = 'E  get in' + (job === 'mechanic' && truck.health < 99 ? '   ·   X  fix the truck' : ''); }
  }
  $('prompt').textContent = TOUCH ? prompt.replace(/(^|·\s+)([A-Z])  /g, '$1[$2] ') : prompt;
  if (touch) touch.context({ drive: seat === 0, inTruck: inTruck(), cam: camOn, rec, canE: !!prompt.match(/(^|·\s+)E /), canT: prompt.includes('T  take'), canX: prompt.includes('X  fix'), cab: inTruck() && SEATS[seat].cab });
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = 0; }
  if (achT > 0) { achT -= dt; if (achT <= 0) $('ach').style.opacity = 0; } else if (achQ.length) { const a = achQ.shift(); $('achkind').textContent = a[0] ? 'Achievement' : 'Mission'; $('achname').textContent = a[1]; $('achdesc').textContent = a[2]; $('ach').style.opacity = 1; achT = 3.5; }
  hudT -= dt; if (hudT <= 0 || cashDirty) { hudT = 0.25; cashDirty = false; hud(); }

  // audio
  if (ac) {
    const ins = inTruck() && SEATS[seat].cab ? 0.45 : hq.inside(walker.pos) && !inTruck() ? 0.3 : 1;
    windG.gain.setTargetAtTime(Math.min(1, 0.04 + windMph / 140) * ins, ac.currentTime, 0.2);
    windF.frequency.setTargetAtTime(200 + windMph * 9, ac.currentTime, 0.3);
    rainG.gain.setTargetAtTime(world.rainMat.uniforms.amount.value * 0.08 * ins, ac.currentTime, 0.4);
    const rpm = inTruck() ? truck.rpm : 0; engO.frequency.setTargetAtTime(28 + rpm / 40, ac.currentTime, 0.08); engO.sub.frequency.setTargetAtTime(14 + rpm / 80, ac.currentTime, 0.08);
    engG.gain.setTargetAtTime(inTruck() ? 0.05 + Math.max(0, truck.input.thr) * 0.05 : 0.012, ac.currentTime, 0.15);
  }
}
addEventListener('beforeunload', () => progress.save());
$('loading').style.display = 'none';
// the intro shows the crew code to share
if (net) { const link = location.origin + '/?join=' + net.code; $('introsub').innerHTML = `Crew <b>${net.code}</b> · ${net.players.size} in the crew · you are the ${esc((JOBS[job] || JOBS.camera).name.toLowerCase())}<br><span class="share">Invite friends: <input readonly value="${link}" onclick="this.select()"> <button class="ghost" id="copylink">Copy</button></span>`; $('copylink').onclick = (e) => { e.stopPropagation(); navigator.clipboard?.writeText(link).then(() => { $('copylink').textContent = 'Copied'; }).catch(() => { }); }; }
else $('introsub').textContent = 'Solo · you start at the HQ garage';
$('intro').style.display = 'flex';
drawCrew();
requestAnimationFrame(frame);
window.SL = { rec: setRec, endDay: callEndDay, world, truck, tornado, walker, debris, gadgets, hq, progress, chaser, net, remotes, look(y, p) { yaw = y; pitch = p; }, enter: () => wantSeat([0, 1, 2, 3, 4, 5, 6, 7]), exit: leaveTruck, sit: (i) => wantSeat([i]), spot: openSpot, get mode() { return inTruck() ? 'drive' : 'walk'; }, get seat() { return seat; } };

// ---------- lobby ----------
function lobby(err) {
  const me = readMe(); const el = $('lobby'); $('lobbyerr').textContent = err || '';
  const params = new URLSearchParams(location.search);
  $('lname').value = me.name || ''; if (params.get('join')) $('lcode').value = params.get('join').toUpperCase().slice(0, 4);
  let pick = me.job || 'camera';
  const jobs = $('ljobs');
  jobs.innerHTML = Object.entries(JOBS).map(([k, j]) => `<button class="job${k === pick ? ' on' : ''}" data-job="${k}"><b>${j.name}</b><span>${j.job}</span></button>`).join('');
  jobs.querySelectorAll('[data-job]').forEach(b => b.onclick = () => { pick = b.dataset.job; jobs.querySelectorAll('.job').forEach(x => x.classList.toggle('on', x === b)); });
  el.style.display = 'flex';
  return new Promise(res => {
    const go = (mode) => {
      const name = $('lname').value.trim().slice(0, 16) || 'Chaser';
      const code = $('lcode').value.trim().toUpperCase();
      if (mode === 'join' && !/^[A-Z]{4}$/.test(code)) { $('lobbyerr').textContent = 'Type the 4-letter crew code your friend sent you.'; return; }
      try { localStorage.setItem('sl_me', JSON.stringify({ ...readMe(), name, job: pick })); } catch (e) { }
      el.style.display = 'none'; if (mode !== 'solo') { $('loading').style.display = 'flex'; $('loadsub').textContent = mode === 'create' ? 'Starting your crew' : 'Joining crew ' + code; }
      res({ mode, name, job: pick, code });
    };
    $('lsolo').onclick = () => go('solo'); $('lcreate').onclick = () => go('create'); $('ljoin').onclick = () => go('join');
    if (params.get('join')) $('ljoin').classList.add('pulse');
  });
}
