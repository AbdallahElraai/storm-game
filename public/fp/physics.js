// Stormline first-person physics: the tornado's wind field, a raycast-suspension truck and a walker.
import * as THREE from '../vendor/three.module.js';
const T = globalThis.StormTerrain;
const G = 9.81, AIR = 1.2;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix3();

// ---------------- tornado ----------------
export class Tornado {
  constructor(seed = 7) {
    this.r = T.rng(seed);
    this.pos = new THREE.Vector3(170, 0, 640);
    this.vel = new THREE.Vector3(-5, 0, -2.5);
    this.vmax = 78;          // m/s peak wind (about 175 mph, a strong EF3)
    this.core = 42;          // radius of max winds
    this.age = 0; this.turn = 0;
  }
  respawnNear(p) {
    const a = this.r() * Math.PI * 2, d = 800 + this.r() * 300;
    this.pos.set(THREE.MathUtils.clamp(p.x + Math.cos(a) * d, -1300, 1300), 0, THREE.MathUtils.clamp(p.z + Math.sin(a) * d, -1300, 1300));
    const b = a + Math.PI + (this.r() - 0.5) * 1.2; this.vel.set(Math.cos(b) * 6, 0, Math.sin(b) * 6);
    this.vmax = 60 + this.r() * 40; this.core = 34 + this.r() * 20; this.age = 0;
  }
  update(dt, player) {
    this.age += dt; this.turn += dt;
    if (this.turn > 9) { this.turn = 0; const sp = this.vel.length() || 6; const a = Math.atan2(this.vel.z, this.vel.x) + (this.r() - 0.5) * 0.9; const s = THREE.MathUtils.clamp(sp + (this.r() - 0.5) * 3, 3, 12); this.vel.set(Math.cos(a) * s, 0, Math.sin(a) * s); }
    this.pos.addScaledVector(this.vel, dt);
    this.pos.y = T.height(this.pos.x, this.pos.z);
    const strength = 0.85 + 0.15 * Math.sin(this.age * 0.13);
    this.vnow = this.vmax * strength;
    if (Math.abs(this.pos.x) > 1400 || Math.abs(this.pos.z) > 1400 || (player && this.pos.distanceTo(player) > 2300)) this.respawnNear(player || this.pos);
  }
  // wind (m/s) at a world point: Rankine vortex + inflow + updraft, plus the storm's steady breeze
  windAt(p, out) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z, r = Math.hypot(dx, dz) + 0.01, rc = this.core, v = this.vnow || this.vmax;
    const vt = r < rc ? v * r / rc : v * Math.pow(rc / r, 0.85);
    const inflow = -0.42 * vt * Math.min(1, r / (rc * 0.6));
    const tx = -dz / r, tz = dx / r, rx = dx / r, rz = dz / r;           // counter-clockwise (seen from above)
    const hAbove = Math.max(0, p.y - this.pos.y);
    const up = v * 0.75 * Math.exp(-Math.pow(r / (rc * 1.3), 2)) * Math.min(1, 0.25 + hAbove / 20);
    out.set(tx * vt + rx * inflow + this.vel.x + 4, up, tz * vt + rz * inflow + this.vel.z + 2);
    return out;
  }
}

// ---------------- static collisions (top-down) ----------------
function pushOut(px, pz, rad) {
  let nx = 0, nz = 0, hit = false;
  for (const c of T.colliders) {
    if (Math.abs(c.x - px) > 30 || Math.abs(c.z - pz) > 30) continue;
    if (c.type === 'circle') {
      const dx = px - c.x, dz = pz - c.z, d = Math.hypot(dx, dz), m = c.r + rad;
      if (d < m && d > 1e-4) { px = c.x + dx / d * m; pz = c.z + dz / d * m; nx = dx / d; nz = dz / d; hit = true; }
    } else {
      const cs = Math.cos(c.rot), sn = Math.sin(c.rot);
      let lx = (px - c.x) * cs - (pz - c.z) * sn, lz = (px - c.x) * sn + (pz - c.z) * cs;
      const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
      let dx = lx - qx, dz = lz - qz, d = Math.hypot(dx, dz);
      if (d < rad) {
        if (d < 1e-4) { const ox = c.hx - Math.abs(lx), oz = c.hz - Math.abs(lz); if (ox < oz) { dx = Math.sign(lx) || 1; dz = 0; } else { dz = Math.sign(lz) || 1; dx = 0; } d = 1; lx = qx; lz = qz; }
        const ux = dx / d, uz = dz / d; lx = qx + ux * rad; lz = qz + uz * rad;
        px = c.x + lx * cs + lz * sn; pz = c.z - lx * sn + lz * cs;
        nx = ux * cs + uz * sn; nz = -ux * sn + uz * cs; hit = true;
      }
    }
  }
  return { x: px, z: pz, nx, nz, hit };
}

// ---------------- truck ----------------
// body frame: +z forward, +y up, +x left. Position = centre of mass.
const WHEELS = [
  { p: new THREE.Vector3(0.86, -0.28, 1.62), front: true }, { p: new THREE.Vector3(-0.86, -0.28, 1.62), front: true },
  { p: new THREE.Vector3(0.86, -0.28, -1.55), front: false }, { p: new THREE.Vector3(-0.86, -0.28, -1.55), front: false },
];
const CORNERS = []; for (const x of [-1, 1]) for (const y of [-0.5, 1.2]) for (const z of [-2.7, 2.7]) CORNERS.push(new THREE.Vector3(x, y, z));
export class Truck {
  constructor() {
    this.mass = 2100; this.inertia = new THREE.Vector3(4600, 4800, 1250); // body axes x (pitch), y (yaw), z (roll)
    this.pos = new THREE.Vector3(1.9, 0, -360); this.pos.y = T.height(this.pos.x, this.pos.z) + 1.0;
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3(); this.ang = new THREE.Vector3();
    this.steer = 0; this.wheels = WHEELS.map(w => ({ ...w, comp: 0, prevComp: 0, spin: 0, contact: false, grip: 1 }));
    this.rest = 0.5; this.radius = 0.43; this.k = 36000; this.c = 3600;
    this.input = { thr: 0, brake: 0, steer: 0, hand: 0 };
    this.speed = 0; this.rpm = 900; this.airTime = 0; this.shake = 0; this.health = 100;
    this.power = 1; this.gripMul = 1; this.armor = 1; this.anchored = false; this.hasAnchors = false; this.lifted = 0;
  }
  forward(out) { return out.set(0, 0, 1).applyQuaternion(this.quat); }
  up(out) { return out.set(0, 1, 0).applyQuaternion(this.quat); }
  applyForce(f, at) { // world force at world point
    this._F.add(f);
    _v3.subVectors(at, this.pos).cross(f); this._Tq.add(_v3);
  }
  step(dt, tornado) {
    this._F = new THREE.Vector3(0, -G * this.mass, 0); this._Tq = new THREE.Vector3();
    const up = this.up(new THREE.Vector3()), fwd = this.forward(new THREE.Vector3());
    const vf = this.vel.dot(fwd); this.speed = vf;
    const maxSteer = 0.62 / (1 + Math.abs(vf) / 16);
    this.steer += THREE.MathUtils.clamp(this.input.steer * maxSteer - this.steer, -2.5 * dt, 2.5 * dt);
    let grounded = 0;
    for (const w of this.wheels) {
      const at = w.p.clone().applyQuaternion(this.quat).add(this.pos);
      const gh = T.height(at.x, at.z);
      const reach = this.rest + this.radius;
      const dist = (at.y - gh) / Math.max(0.3, up.y);
      w.prevComp = w.comp; w.comp = Math.max(0, reach - dist); w.contact = w.comp > 0;
      w.ground = gh;
      if (!w.contact) { w.comp = 0; w.spin += vf / this.radius * dt; continue; }
      grounded++;
      const n = T.normal(at.x, at.z); const nrm = _v.set(n[0], n[1], n[2]).clone();
      const contact = at.clone().addScaledVector(up, -dist + this.radius * 0);
      const compV = (w.comp - w.prevComp) / dt;
      let Fn = this.k * Math.min(w.comp, 0.42) + this.c * compV; if (w.comp > 0.42) Fn += (w.comp - 0.42) * 220000;
      Fn = Math.max(0, Fn);
      this.applyForce(up.clone().multiplyScalar(Fn), at);
      // tyre
      const wf = fwd.clone(); if (w.front) wf.applyAxisAngle(up, this.steer);
      wf.addScaledVector(nrm, -wf.dot(nrm)).normalize();
      const ws = new THREE.Vector3().crossVectors(nrm, wf).normalize();
      const pv = this.ang.clone().cross(_v2.subVectors(contact, this.pos)).add(this.vel);
      const vlong = pv.dot(wf), vlat = pv.dot(ws);
      const surf = T.surface(at.x, at.z); const mu = (surf === 1 ? 1.05 : surf > 0 ? 0.85 : 0.72) * this.gripMul * (this.anchored ? 3 : 1);
      w.grip = mu;
      let Fy = -vlat * (this.mass / 4) / dt * 0.35;
      let Fx = 0;
      if (!w.front) { // rear wheel drive
        const thr = this.anchored ? 0 : this.input.thr; Fx += thr * Math.min(7200 * this.power, 125000 * this.power / Math.max(Math.abs(vlong), 1)) / 2;
      }
      if (this.input.brake > 0) Fx += -Math.sign(vlong) * Math.min(Math.abs(vlong) * this.mass / 4 / dt * 0.5, 7000) * this.input.brake;
      if (this.input.hand > 0 && !w.front) { Fx += -Math.sign(vlong) * Math.min(Math.abs(vlong) * this.mass / 4 / dt * 0.5, 5000); }
      Fx += -vlong * 18; // rolling resistance
      let lim = mu * Fn; if (this.input.hand > 0 && !w.front) lim *= 0.4;
      const tot = Math.hypot(Fx, Fy); if (tot > lim) { Fx *= lim / tot; Fy *= lim / tot; }
      // tyre forces act a little below the axle line, which keeps ordinary cornering from rolling the truck
      this.applyForce(wf.clone().multiplyScalar(Fx).add(ws.clone().multiplyScalar(Fy)), at.clone().addScaledVector(up, -0.12));
      w.spin += vlong / this.radius * dt;
    }
    this.grounded = grounded;
    // body against the ground (roll-overs)
    for (const c of CORNERS) {
      const at = c.clone().applyQuaternion(this.quat).add(this.pos); const gh = T.height(at.x, at.z);
      if (at.y < gh) {
        const pen = gh - at.y; const pv = this.ang.clone().cross(_v2.subVectors(at, this.pos)).add(this.vel);
        const f = new THREE.Vector3(0, pen * 160000 - Math.min(0, pv.y) * 9000, 0);
        f.x = -pv.x * 2200; f.z = -pv.z * 2200;
        this.applyForce(f, at); if (pv.length() > 8) this.health = Math.max(0, this.health - pv.length() * dt * 4 * this.armor);
      }
    }
    // wind
    if (tornado) {
      const wind = tornado.windAt(this.pos, new THREE.Vector3());
      const rel = wind.sub(this.vel); const s = rel.length();
      const sideA = 5.0 + 4.0 * Math.abs(_v.set(rel.x, 0, rel.z).normalize().dot(new THREE.Vector3(1, 0, 0).applyQuaternion(this.quat)));
      const F = rel.multiplyScalar(0.5 * AIR * s * 1.25 * sideA);
      F.y *= 2.4;
      if (this.anchored) F.multiplyScalar(0.12);                    // ground anchors screwed into the dirt
      this.applyForce(F, this.pos.clone().addScaledVector(up, 0.45));
      this.windSpeed = s;
      if (s > 58) this.health = Math.max(0, this.health - (s - 58) * dt * 0.35 * this.armor);   // glass and panels give way
      this.lifted = (!grounded && s > 40) ? this.lifted + dt : 0;
    }
    // aero drag
    this.applyForce(this.vel.clone().multiplyScalar(-0.5 * AIR * this.vel.length() * 0.42 * 3.2), this.pos);
    // integrate
    this.vel.addScaledVector(this._F, dt / this.mass);
    this.pos.addScaledVector(this.vel, dt);
    const inv = _q.copy(this.quat).invert();
    const tl = this._Tq.clone().applyQuaternion(inv);
    const al = new THREE.Vector3(tl.x / this.inertia.x, tl.y / this.inertia.y, tl.z / this.inertia.z).applyQuaternion(this.quat);
    this.ang.addScaledVector(al, dt);
    this.ang.multiplyScalar(grounded ? 0.995 : 0.999);
    const w = this.ang.length();
    if (w > 1e-6) { _q.setFromAxisAngle(_v.copy(this.ang).divideScalar(w), w * dt); this.quat.premultiply(_q).normalize(); }
    // buildings and trees
    const po = pushOut(this.pos.x, this.pos.z, 2.3);
    if (po.hit) {
      const vn = this.vel.x * po.nx + this.vel.z * po.nz;
      if (vn < 0) { this.vel.x -= vn * po.nx * 1.35; this.vel.z -= vn * po.nz * 1.35; this.shake = Math.min(1, -vn / 12); if (-vn > 6) this.health = Math.max(0, this.health + vn * 0.8 * this.armor); }
      this.pos.x = po.x; this.pos.z = po.z;
    }
    const lim = T.HALF - 20; this.pos.x = THREE.MathUtils.clamp(this.pos.x, -lim, lim); this.pos.z = THREE.MathUtils.clamp(this.pos.z, -lim, lim);
    const gh = T.height(this.pos.x, this.pos.z); if (this.pos.y < gh + 0.2) { this.pos.y = gh + 0.2; if (this.vel.y < 0) this.vel.y = 0; }
    this.airTime = grounded ? 0 : this.airTime + dt;
    this.rpm = 900 + Math.abs(vf) * 95 % 2400 + Math.abs(this.input.thr) * 600;
    this.shake = Math.max(0, this.shake - dt * 2);
  }
  setAnchors(on) { if (!this.hasAnchors) return false; if (on && Math.abs(this.speed) > 1.5) return false; this.anchored = on; return true; }
  hit(dmg) { this.health = Math.max(0, this.health - dmg * 0.5 * this.armor); this.shake = Math.min(1, this.shake + dmg / 30); }
  isUpsideDown() { return this.up(_v).y < 0.2; }
  reset() { this.anchored = false; const f = this.forward(new THREE.Vector3()); this.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(f.x, f.z)); this.pos.y = T.height(this.pos.x, this.pos.z) + 1.5; this.vel.set(0, 0, 0); this.ang.set(0, 0, 0); }
}

// ---------------- person on foot ----------------
export class Walker {
  constructor() { this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.onGround = true; this.health = 100; this.carry = 0; this.cooldown = 0; this.flying = false; this.hurtT = 0; this.input = { x: 0, z: 0, sprint: false, jump: false }; this.yaw = 0; this.bob = 0; this.fallSpeed = 0; this.windSpeed = 0; this.boots = 1; }
  hit(dmg) { this.health = Math.max(0, this.health - dmg); this.hurtT = 0.5; }
  step(dt, tornado, truck) {
    const gh = T.height(this.pos.x, this.pos.z);
    const sp = this.input.sprint ? 6.2 : 3.6;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    // forward (fx,fz); right = (-fz, fx)
    let mx = fx * this.input.z - fz * this.input.x, mz = fz * this.input.z + fx * this.input.x;
    const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    const acc = this.onGround ? 14 : 1.2;
    this.vel.x += (mx * sp - this.vel.x) * Math.min(1, acc * dt);
    this.vel.z += (mz * sp - this.vel.z) * Math.min(1, acc * dt);
    if (this.onGround && this.input.jump) { this.vel.y = 4.8; this.onGround = false; }
    this.vel.y -= G * dt;
    this.cooldown = Math.max(0, this.cooldown - dt); this.hurtT = Math.max(0, this.hurtT - dt);
    if (tornado && this.carry > 0) {      // caught: swept round the funnel and up, then thrown out
      this.carry -= dt; const tp = tornado.pos, v = (tornado.vnow || tornado.vmax) * 0.8;
      this.theta += v / Math.max(6, this.orbitR) * dt; this.orbitR += (tornado.core * 0.8 - this.orbitR) * dt * 0.5; this.hT = Math.min(28, this.hT + 7 * dt);
      const gx = tp.x + Math.cos(this.theta) * this.orbitR, gz = tp.z + Math.sin(this.theta) * this.orbitR, gy = tp.y + this.hT;
      _v2.set(-Math.sin(this.theta) * v + (gx - this.pos.x) * 1.5 + tornado.vel.x, (gy - this.pos.y) * 1.2, Math.cos(this.theta) * v + (gz - this.pos.z) * 1.5 + tornado.vel.z);
      this.vel.lerp(_v2, Math.min(1, dt * 3)); this.pos.addScaledVector(this.vel, dt); this.onGround = false; this.flying = true; this.windSpeed = v; this.bob += dt * 3;
      if (this.carry <= 0) { this.cooldown = 8; const ox = Math.cos(this.theta), oz = Math.sin(this.theta); this.vel.x += ox * 12; this.vel.z += oz * 12; this.vel.y += 5; }
      return;
    }
    if (tornado) {
      const wind = tornado.windAt(_v.set(this.pos.x, this.pos.y + 1, this.pos.z), new THREE.Vector3());
      const rel = wind.sub(this.vel); const s = rel.length(); this.windSpeed = s;
      const a = rel.multiplyScalar(0.5 * AIR * s * 1.1 * 0.75 / 80);
      const rr = Math.hypot(this.pos.x - tornado.pos.x, this.pos.z - tornado.pos.z);
      if (this.cooldown <= 0 && s > 42 * this.boots && rr < tornado.core * 1.4) { this.carry = 3 + Math.random() * 3; this.theta = Math.atan2(this.pos.z - tornado.pos.z, this.pos.x - tornado.pos.x); this.orbitR = Math.max(5, rr); this.hT = Math.max(0.5, this.pos.y - tornado.pos.y); this.flying = true; }
      if (this.onGround) { const h = Math.hypot(a.x, a.z); const fric = 7; if (h < fric) { a.x = 0; a.z = 0; } else { a.x *= (h - fric) / h; a.z *= (h - fric) / h; } if (a.y < G) a.y = 0; }
      this.vel.addScaledVector(a, dt);
    }
    this.pos.addScaledVector(this.vel, dt);
    const g2 = T.height(this.pos.x, this.pos.z);
    if (this.pos.y <= g2) {
      if (!this.onGround && this.vel.y < -11) this.health = Math.max(0, this.health - (-this.vel.y - 11) * 4);
      if (this.flying) { this.flying = false; this.landed = true; }
      this.pos.y = g2; if (this.vel.y < 0) this.vel.y = 0; this.onGround = true;
    } else if (this.pos.y > g2 + 0.05) this.onGround = false;
    const po = pushOut(this.pos.x, this.pos.z, 0.4); if (po.hit) { this.pos.x = po.x; this.pos.z = po.z; }
    if (truck) { const dx = this.pos.x - truck.pos.x, dz = this.pos.z - truck.pos.z, d = Math.hypot(dx, dz); if (d < 2.4 && Math.abs(this.pos.y - truck.pos.y) < 2.2) { this.pos.x = truck.pos.x + dx / d * 2.4; this.pos.z = truck.pos.z + dz / d * 2.4; } }
    this.bob += Math.hypot(this.vel.x, this.vel.z) * dt * (this.onGround ? 1.9 : 0);
  }
}
