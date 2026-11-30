// Stormline chaser: a procedural person with a body, clothes and a look you choose in the HQ locker.
// Feet at y = 0, facing +z. Pivots at the hips, knees, shoulders and elbows for walking, sitting and flailing.
import * as THREE from '../vendor/three.module.js';

export const LOOK_OPTIONS = {
  build: ['Slim', 'Regular', 'Broad'],
  skin: ['#f3cfb0', '#e2b08a', '#c98e62', '#a06c44', '#74492b', '#4b2f1d'],
  hair: ['Short', 'Buzz', 'Long', 'Ponytail', 'Curly', 'None'],
  hairColor: ['#1c1613', '#3a2517', '#6b4426', '#a6733d', '#dcbc78', '#8e8e8e', '#a8352a'],
  facial: ['None', 'Stubble', 'Beard'],
  hat: ['None', 'Cap', 'Beanie', 'Boonie', 'Helmet'],
  hatColor: ['#e8a23a', '#22262b', '#c43c2c', '#2f5d8a', '#3f6b3a', '#e9e6dd'],
  top: ['Rain jacket', 'Hoodie', 'Chase vest', 'T-shirt'],
  topColor: ['#e8a23a', '#c43c2c', '#2f5d8a', '#2e3236', '#3f6b3a', '#e9e6dd', '#7b4fa0', '#d65f8f'],
  pants: ['Jeans', 'Cargo', 'Shorts'],
  pantsColor: ['#2d3e5c', '#3b3b38', '#6b5a3e', '#4d5a3a', '#1e1f22'],
  shoes: ['Boots', 'Sneakers'],
  shoeColor: ['#4a3322', '#1f1f1f', '#e9e6dd', '#b8382c'],
  eyewear: ['None', 'Glasses', 'Goggles'],
  backpack: ['Yes', 'No'],
};
export const DEFAULT_LOOK = { build: 1, skin: 1, hair: 0, hairColor: 1, facial: 0, hat: 1, hatColor: 0, top: 0, topColor: 3, pants: 1, pantsColor: 1, shoes: 0, shoeColor: 0, eyewear: 0, backpack: 0 };

const mat = (c, r = 0.85, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, ...extra });
const cap = (r, len, m) => { const g = new THREE.CapsuleGeometry(r, len, 4, 12); const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; return o; };
const bx = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; };
const sph = (r, m, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; o.receiveShadow = true; return o; };

export class Chaser {
  constructor(look = DEFAULT_LOOK) { this.root = new THREE.Group(); this.phase = 0; this.firstPerson = false; this.apply(look); }
  apply(look) {
    this.look = { ...DEFAULT_LOOK, ...look }; const L = this.look, O = LOOK_OPTIONS;
    this.root.children.slice().forEach(c => { this.root.remove(c); c.traverse(o => { if (o.geometry) o.geometry.dispose(); }); });
    const skin = mat(O.skin[L.skin], 0.7), hairM = mat(O.hairColor[L.hairColor], 0.9), topM = mat(O.topColor[L.topColor], O.top[L.top] === 'Rain jacket' ? 0.45 : 0.9);
    const pantsM = mat(O.pantsColor[L.pantsColor], 0.95), shoeM = mat(O.shoeColor[L.shoeColor], 0.8), hatM = mat(O.hatColor[L.hatColor], 0.7);
    const dark = mat(0x1a1a1a, 0.6), reflect = mat(0xdfe3e6, 0.3, { emissive: 0x3a3c3e }), vestM = mat(0xff7a1a, 0.7);
    const w = [0.9, 1, 1.14][L.build], top = O.top[L.top], tee = top === 'T-shirt', shorts = O.pants[L.pants] === 'Shorts';
    this.mats = { topM, skin };
    const hips = this.hips = new THREE.Group(); hips.position.y = 0.95; this.root.add(hips);
    hips.add(bx(0.34 * w, 0.2, 0.21, pantsM, 0, 0.0, 0));
    hips.add(bx(0.36 * w, 0.05, 0.22, dark, 0, 0.09, 0));                         // belt
    // legs
    this.legs = [];
    for (const s of [1, -1]) {
      const thigh = new THREE.Group(); thigh.position.set(s * 0.095 * w, -0.04, 0); hips.add(thigh);
      const t = cap(0.075 * Math.sqrt(w), 0.3, pantsM); t.position.y = -0.21; thigh.add(t);
      if (O.pants[L.pants] === 'Cargo') thigh.add(bx(0.05, 0.12, 0.1, pantsM, s * 0.075, -0.24, 0.0));
      const knee = new THREE.Group(); knee.position.y = -0.43; thigh.add(knee);
      const shin = cap(0.06 * Math.sqrt(w), 0.3, shorts ? skin : pantsM); shin.position.y = -0.2; knee.add(shin);
      if (shorts) { const hem = cap(0.08 * Math.sqrt(w), 0.06, pantsM); hem.position.y = 0.0; knee.add(hem); }
      const boots = O.shoes[L.shoes] === 'Boots';
      const foot = bx(0.11, boots ? 0.12 : 0.08, 0.27, shoeM, 0, -0.41 + (boots ? 0.02 : 0), 0.05); knee.add(foot);
      knee.add(bx(0.115, 0.025, 0.28, boots ? dark : mat(0xf2f0ea, 0.8), 0, -0.47, 0.05));
      this.legs.push({ thigh, knee });
    }
    // torso
    const spine = this.spine = new THREE.Group(); spine.position.y = 0.08; hips.add(spine);
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.17 * w, 0.26, 4, 14), topM); chest.scale.set(1.15, 1, 0.68); chest.position.y = 0.3; chest.castShadow = true; spine.add(chest);
    if (top === 'Rain jacket') { spine.add(bx(0.012, 0.42, 0.01, dark, 0, 0.3, 0.125)); spine.add(bx(0.33 * w, 0.03, 0.2, reflect, 0, 0.18, 0.02)); const col = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.03, 6, 16), topM); col.rotation.x = Math.PI / 2; col.position.y = 0.56; spine.add(col); }
    if (top === 'Hoodie') { spine.add(sph(0.13, topM, 0, 0.55, -0.1, 1.1, 0.7, 0.8)); spine.add(bx(0.22 * w, 0.1, 0.03, topM, 0, 0.15, 0.115)); spine.add(bx(0.008, 0.12, 0.008, mat(0xeeeeee), 0.04, 0.45, 0.12)); spine.add(bx(0.008, 0.12, 0.008, mat(0xeeeeee), -0.04, 0.45, 0.12)); }
    if (top === 'Chase vest') { const v = new THREE.Mesh(new THREE.CapsuleGeometry(0.175 * w, 0.2, 4, 14), vestM); v.scale.set(1.17, 1, 0.72); v.position.y = 0.3; spine.add(v); spine.add(bx(0.36 * w, 0.03, 0.26, reflect, 0, 0.24, 0)); spine.add(bx(0.36 * w, 0.03, 0.26, reflect, 0, 0.36, 0)); }
    if (tee) spine.add(bx(0.1, 0.06, 0.01, mat(0xf2f0ea), 0.06, 0.4, 0.118));
    if (O.backpack[L.backpack] === 'Yes') { spine.add(bx(0.28 * w, 0.36, 0.14, mat(0x30343a, 0.8), 0, 0.32, -0.17)); spine.add(bx(0.03, 0.4, 0.03, dark, 0.09 * w, 0.36, 0.0)); spine.add(bx(0.03, 0.4, 0.03, dark, -0.09 * w, 0.36, 0.0)); }
    // arms
    this.arms = [];
    for (const s of [1, -1]) {
      const sh = new THREE.Group(); sh.position.set(s * 0.235 * w, 0.48, 0); spine.add(sh);
      const ua = cap(0.055 * Math.sqrt(w), 0.2, topM); ua.position.y = -0.14; sh.add(ua);
      const el = new THREE.Group(); el.position.y = -0.29; sh.add(el);
      const fa = cap(0.047 * Math.sqrt(w), 0.18, tee ? skin : topM); fa.position.y = -0.12; el.add(fa);
      if (tee) sh.add(Object.assign(cap(0.064 * Math.sqrt(w), 0.06, topM), { position: new THREE.Vector3(0, -0.05, 0) }));
      const hand = sph(0.05, skin, 0, -0.27, 0.01, 0.8, 1.1, 0.6); el.add(hand);
      this.arms.push({ sh, el, parts: [ua, fa, hand] });
    }
    // head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 10), skin); neck.position.y = 0.6; spine.add(neck);
    const head = this.head = new THREE.Group(); head.position.y = 0.73; spine.add(head);
    head.add(sph(0.11, skin, 0, 0, 0, 0.92, 1.12, 1.0));
    head.add(sph(0.018, skin, 0, -0.01, 0.105, 1, 1, 1));                         // nose
    for (const s of [1, -1]) { head.add(sph(0.019, mat(0xf4f1ea, 0.35), s * 0.039, 0.024, 0.093, 1, 0.8, 0.6)); head.add(sph(0.011, mat(0x2b1f17, 0.25), s * 0.039, 0.024, 0.104, 1, 1, 0.5)); head.add(bx(0.04, 0.008, 0.01, hairM, s * 0.038, 0.055, 0.1)); head.add(sph(0.025, skin, s * 0.1, 0.0, 0.0, 0.5, 1, 0.8)); }
    head.add(bx(0.045, 0.008, 0.01, mat(0x8a4a3a, 0.6), 0, -0.055, 0.101));       // mouth
    const hair = O.hair[L.hair];
    if (hair === 'Short') { head.add(sph(0.116, hairM, 0, 0.035, -0.01, 0.95, 0.85, 1.02)); }
    if (hair === 'Buzz') { head.add(sph(0.113, hairM, 0, 0.03, -0.005, 0.94, 0.8, 1.0)); }
    if (hair === 'Long' || hair === 'Ponytail' || hair === 'Curly') head.add(sph(0.12, hairM, 0, 0.03, -0.01, 0.98, 0.9, 1.04));
    if (hair === 'Long') head.add(bx(0.2, 0.26, 0.08, hairM, 0, -0.1, -0.08));
    if (hair === 'Ponytail') { const p = cap(0.035, 0.16, hairM); p.position.set(0, -0.06, -0.14); p.rotation.x = 0.4; head.add(p); }
    if (hair === 'Curly') for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; head.add(sph(0.04, hairM, Math.cos(a) * 0.09, 0.07 + Math.sin(i * 2.3) * 0.02, Math.sin(a) * 0.09 - 0.01)); }
    const facial = LOOK_OPTIONS.facial[L.facial];
    if (facial === 'Stubble') head.add(sph(0.1, mat(O.hairColor[L.hairColor], 1, { transparent: true, opacity: 0.45 }), 0, -0.045, 0.012, 0.9, 0.6, 0.95));
    if (facial === 'Beard') head.add(sph(0.1, hairM, 0, -0.06, 0.02, 0.9, 0.7, 0.95));
    const hat = O.hat[L.hat];
    if (hat === 'Cap') { head.add(sph(0.118, hatM, 0, 0.04, -0.005, 0.96, 0.75, 1.03)); head.add(bx(0.17, 0.012, 0.11, hatM, 0, 0.05, 0.13)); head.add(bx(0.06, 0.03, 0.005, mat(0xffffff), 0, 0.09, 0.115)); }
    if (hat === 'Beanie') { head.add(sph(0.122, hatM, 0, 0.05, -0.005, 0.96, 0.95, 1.04)); const r = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.02, 6, 18), hatM); r.rotation.x = Math.PI / 2; r.position.y = 0.02; head.add(r); }
    if (hat === 'Boonie') { head.add(sph(0.12, hatM, 0, 0.05, 0, 0.96, 0.8, 1.02)); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.012, 22), hatM); b.position.y = 0.045; head.add(b); }
    if (hat === 'Helmet') { head.add(sph(0.13, hatM, 0, 0.04, -0.005, 0.98, 0.9, 1.06)); head.add(bx(0.2, 0.025, 0.02, dark, 0, 0.0, 0.12)); }
    const eyewear = O.eyewear[L.eyewear];
    if (eyewear === 'Glasses') for (const s of [1, -1]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 4, 14), dark); r.position.set(s * 0.038, 0.025, 0.108); head.add(r); }
    if (eyewear === 'Goggles') { head.add(bx(0.17, 0.05, 0.03, mat(0x2a3a44, 0.15, { metalness: 0.6 }), 0, 0.03, 0.1)); head.add(bx(0.23, 0.02, 0.2, dark, 0, 0.03, 0.0)); }
    this.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.setFirstPerson(this.firstPerson);
  }
  // hide what would sit inside the camera
  setFirstPerson(on) { this.firstPerson = on; this.head.visible = !on; this.arms.forEach(a => { a.sh.visible = !on; }); }
  // pose: 'walk' (speed m/s), 'sit', 'fly' (tumbling in the wind), 'idle'
  animate(dt, pose, speed = 0) {
    const legs = this.legs, arms = this.arms;
    if (pose === 'sit') {
      legs.forEach(l => { l.thigh.rotation.x = -1.45; l.knee.rotation.x = 1.35; });
      arms.forEach((a, i) => { a.sh.rotation.set(-1.0, 0, (i ? 1 : -1) * 0.25); a.el.rotation.x = -0.75; });
      this.spine.rotation.x = -0.12; return;
    }
    if (pose === 'fly') {
      this.phase += dt * 9;
      legs.forEach((l, i) => { l.thigh.rotation.x = Math.sin(this.phase + i * 2) * 0.9; l.knee.rotation.x = 0.6 + Math.sin(this.phase * 1.3 + i) * 0.5; });
      arms.forEach((a, i) => { a.sh.rotation.set(Math.sin(this.phase * 1.1 + i * 3) * 1.4, 0, (i ? 1 : -1) * (1.6 + Math.sin(this.phase + i) * 0.5)); a.el.rotation.x = -0.4; });
      this.spine.rotation.x = Math.sin(this.phase * 0.5) * 0.3; return;
    }
    const k = Math.min(1, speed / 3.6);
    this.phase += dt * (2.2 + speed * 1.9) * (speed > 0.2 ? 1 : 0);
    const p = this.phase;
    legs.forEach((l, i) => { const s = Math.sin(p + i * Math.PI); l.thigh.rotation.x = -s * 0.55 * k; l.knee.rotation.x = Math.max(0, Math.sin(p + i * Math.PI + 1.4)) * 0.9 * k + 0.05; });
    arms.forEach((a, i) => { const s = Math.sin(p + i * Math.PI); a.sh.rotation.set(s * 0.5 * k, 0, (i ? 1 : -1) * 0.08); a.el.rotation.x = -0.25 - 0.35 * k; });
    this.spine.rotation.x = -0.06 * k; this.hips.position.y = 0.95 + Math.abs(Math.cos(p)) * 0.03 * k;
  }
}
