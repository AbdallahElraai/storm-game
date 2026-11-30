// Stormline storm debris: loose objects the tornado's wind really pushes. When the core catches one it is lifted,
// carried round the funnel for a few seconds, then thrown out. Anything flying fast enough hurts what it hits.
import * as THREE from '../vendor/three.module.js';
const T = globalThis.StormTerrain;
const G = 9.81, AIR = 1.2;
const _w = new THREE.Vector3(), _a = new THREE.Vector3(), _q = new THREE.Quaternion(), _v = new THREE.Vector3();

// mass kg, radius m (collision), drag area m² (Cd·A)
const TYPES = {
  hay:    { mass: 260, r: 0.75, cda: 1.7, mu: 0.7 },
  barrel: { mass: 22,  r: 0.45, cda: 0.65, mu: 0.4 },
  board:  { mass: 6,   r: 0.55, cda: 0.55, mu: 0.5 },
  crate:  { mass: 28,  r: 0.45, cda: 0.75, mu: 0.6 },
  tire:   { mass: 11,  r: 0.42, cda: 0.45, mu: 0.8 },
  sheet:  { mass: 14,  r: 0.85, cda: 2.1, mu: 0.4 },
  trash:  { mass: 7,   r: 0.35, cda: 0.5, mu: 0.4 },
  probe:  { mass: 45,  r: 0.2,  cda: 0.06, mu: 1.2 },
};

function makeMeshes() {
  const M = (c, r = 0.8, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const hayTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#c9a55a'; g.fillRect(0, 0, 128, 128); for (let i = 0; i < 900; i++) { g.strokeStyle = `rgba(${90 + Math.random() * 80},${70 + Math.random() * 50},${20 + Math.random() * 30},0.5)`; g.beginPath(); const x = Math.random() * 128, y = Math.random() * 128; g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 18, y + Math.random() * 6); g.stroke(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();
  const hayM = new THREE.MeshStandardMaterial({ color: 0xffffff, map: hayTex, roughness: 1 });
  const mk = {
    hay: () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 18).rotateZ(Math.PI / 2), hayM); return m; },
    barrel: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 16), M([0x2f5d8a, 0x8a2f2a, 0x3d6a3a][Math.floor(Math.random() * 3)], 0.5, 0.4))); for (const y of [-0.2, 0.2]) g.add(new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.015, 4, 16).rotateX(Math.PI / 2).translate(0, y, 0), M(0x333333, 0.6, 0.6))); return g; },
    board: () => new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 1.9), M(0x8a6a44, 0.95)),
    crate: () => new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.7), M(0xa07b4c, 0.9)),
    tire: () => new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.12, 8, 18), M(0x161616, 0.95)),
    sheet: () => new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.02, 0.9), M(0x9aa3a8, 0.4, 0.8)),
    trash: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.8, 14), M(0x4f5a52, 0.6, 0.5))); g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 14).translate(0, 0.42, 0), M(0x4f5a52, 0.6, 0.5))); return g; },
  };
  return mk;
}

export class Debris {
  constructor(scene) {
    this.scene = scene; this.items = []; this.events = []; this.t = 0;
    const mk = makeMeshes(); const r = T.rng(4242);
    const place = (type, x, z, rot) => {
      const def = TYPES[type]; const obj = mk[type](); obj.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); scene.add(obj);
      const it = { type, ...def, mesh: obj, pos: new THREE.Vector3(x, T.height(x, z) + def.r * (type === 'board' || type === 'sheet' ? 0.05 : 0.9), z), vel: new THREE.Vector3(), quat: new THREE.Quaternion().setFromAxisAngle(_v.set(0, 1, 0), rot), spin: new THREE.Vector3(), state: 0, carry: 0, orbitR: 0, hitCD: 0, cooldown: 0, flight: 0 };
      if (type === 'tire') it.quat.multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), Math.PI / 2));
      this.items.push(it); return it;
    };
    this.place = place;
    // farmyards: hay bales, barrels, sheets of roofing, crates, tyres
    T.farms.forEach(f => {
      const c = Math.cos(f.rot), s = Math.sin(f.rot); const at = (lx, lz) => [f.x + lx * c + lz * s, f.z - lx * s + lz * c];
      for (let i = 0; i < 6; i++) { const p = at(-22 + r() * 8, 14 + i * 2.6); place('hay', p[0], p[1], f.rot + Math.PI / 2); }
      for (let i = 0; i < 4; i++) { const p = at(10 + r() * 6, -8 + r() * 10); place('barrel', p[0], p[1], r() * 6); }
      for (let i = 0; i < 3; i++) { const p = at(-8 + r() * 14, 16 + r() * 8); place('sheet', p[0], p[1], r() * 6); }
      for (let i = 0; i < 3; i++) { const p = at(12 + r() * 8, 8 + r() * 6); place('crate', p[0], p[1], r() * 6); }
      for (let i = 0; i < 2; i++) { const p = at(4 + r() * 6, -16 + r() * 4); place('tire', p[0], p[1], r() * 6); }
      for (let i = 0; i < 5; i++) { const p = at(-30 + r() * 60, -30 + r() * 4); place('board', p[0], p[1], f.rot + (r() - 0.5) * 0.3); }
    });
    // along the roads: fence boards, trash cans, tyres, more bales in the fields
    for (let i = 0; i < 34; i++) { const z = -1300 + r() * 2600, side = r() < 0.5 ? -1 : 1; const type = ['board', 'trash', 'tire', 'board', 'crate'][Math.floor(r() * 5)]; place(type, side * (11 + r() * 6), z, r() * 6); }
    for (let i = 0; i < 16; i++) { const x = -1300 + r() * 2600, side = r() < 0.5 ? -1 : 1; place(['board', 'trash', 'barrel'][Math.floor(r() * 3)], x, T.ROAD_Z2 + side * (11 + r() * 6), r() * 6); }
    for (let i = 0; i < 40; i++) { const x = (r() - 0.5) * 2400, z = (r() - 0.5) * 2400; if (T.nearRoad(x, z, 20)) continue; place('hay', x, z, r() * 6); }
    // Stormline HQ yard
    const H = T.HQ; place('barrel', H.x + 11.5, H.z + 10, 0); place('barrel', H.x + 12.2, H.z + 11, 0); place('crate', H.x + 11.5, H.z + 12.5, 0.3); place('tire', H.x - 12, H.z - 12, 0);
    this.items.forEach(it => this.sync(it));
  }
  sync(it) { it.mesh.position.copy(it.pos); it.mesh.quaternion.copy(it.quat); }
  // fixed-step update; actors = [{pos, vel, radius, height, mass, kind, hit(dmg, from)}]
  step(dt, tornado, actors) {
    this.t += dt;
    const tp = tornado.pos, core = tornado.core;
    for (const it of this.items) {
      if (it.lost) continue;
      const dx = it.pos.x - tp.x, dz = it.pos.z - tp.z, rr = Math.hypot(dx, dz);
      it.hitCD = Math.max(0, it.hitCD - dt); it.cooldown = Math.max(0, it.cooldown - dt);
      if (it.state === 0 && rr > 380 && !it.kicked) continue;     // nothing can move it out here
      tornado.windAt(it.pos, _w);
      const rel = _a.copy(_w).sub(it.vel); const s = rel.length();
      const F = rel.multiplyScalar(0.5 * AIR * s * it.cda);          // drag force, N
      if (it.state === 0) {
        const weight = it.mass * G, h = Math.hypot(F.x, F.z);
        if (h > it.mu * weight || F.y > weight || it.kicked) { it.state = 2; it.flight = 0; it.kicked = false; if (it.onLift) it.onLift(it); }
        else continue;
      }
      if (it.state === 1) {               // caught in the funnel: lifted and carried round
        it.carry -= dt; it.theta += (tornado.vnow || tornado.vmax) * 0.82 / Math.max(6, it.orbitR) * dt;
        it.orbitR += (it.orbitTarget - it.orbitR) * Math.min(1, dt * 0.6);
        it.hTarget = Math.min(it.hMax, it.hTarget + it.climb * dt);
        const gx = tp.x + Math.cos(it.theta) * it.orbitR, gz = tp.z + Math.sin(it.theta) * it.orbitR, gy = tp.y + it.hTarget;
        const tx = -Math.sin(it.theta), tz = Math.cos(it.theta), vt = (tornado.vnow || tornado.vmax) * 0.82;
        _v.set(tx * vt + (gx - it.pos.x) * 1.6 + tornado.vel.x, (gy - it.pos.y) * 1.2, tz * vt + (gz - it.pos.z) * 1.6 + tornado.vel.z);
        it.vel.lerp(_v, Math.min(1, dt * 3));
        if (it.carry <= 0) {             // thrown: keeps its speed, flung outward and a little up
          it.state = 2; it.cooldown = 6; it.flight = 0;
          const ox = Math.cos(it.theta), oz = Math.sin(it.theta); const fling = 14 + Math.random() * 16;
          it.vel.x += ox * fling; it.vel.z += oz * fling; it.vel.y += 4 + Math.random() * 6;
          if (it.onThrow) it.onThrow(it);
        }
      } else {                              // free flight or tumbling along the ground
        it.vel.addScaledVector(F, dt / it.mass); it.vel.y -= G * dt; it.flight += dt;
        if (it.cooldown <= 0 && rr < core * 1.5 && it.pos.y - tp.y < 160 && s > 25) { // the core grabs it
          it.state = 1; it.carry = 3 + Math.random() * 4; it.theta = Math.atan2(dz, dx); it.orbitR = Math.max(4, rr);
          it.orbitTarget = core * (0.45 + Math.random() * 0.75); it.hTarget = Math.max(1, it.pos.y - tp.y); it.climb = 6 + 22 / (1 + it.mass / 30); it.hMax = 18 + 160 / (1 + it.mass / 25);
        }
      }
      // spin from the wind
      it.spin.x += (s * 0.02 - it.spin.x * 0.3) * dt * 3; it.spin.y += ((it.state ? 2.5 : 0) - it.spin.y * 0.4) * dt; it.spin.z += (rel.length() * 0.0003 - it.spin.z * 0.3) * dt;
      it.pos.addScaledVector(it.vel, dt);
      // ground
      const gh = T.height(it.pos.x, it.pos.z), rest = it.type === 'board' || it.type === 'sheet' ? 0.05 : it.r * 0.9;
      if (it.pos.y < gh + rest) {
        it.pos.y = gh + rest;
        if (it.vel.y < 0) { const imp = -it.vel.y; it.vel.y = imp > 3 ? imp * 0.28 : 0; const fr = imp > 3 ? 0.55 : Math.max(0, 1 - 6 * dt); it.vel.x *= fr; it.vel.z *= fr; if (imp > 3) it.spin.multiplyScalar(0.6); }
        else { const fr = Math.max(0, 1 - 4 * dt); it.vel.x *= fr; it.vel.z *= fr; }
        if (it.state === 2 && it.flight > 0.4 && it.vel.lengthSq() < 1.2) { it.state = 0; it.vel.set(0, 0, 0); it.spin.set(0, 0, 0); }
      }
      // buildings stop low flying things
      if (it.pos.y < gh + 5) for (const c of T.colliders) {
        if (c.tree || Math.abs(c.x - it.pos.x) > 15 || Math.abs(c.z - it.pos.z) > 15) continue;
        if (c.type === 'box') { const lx = it.pos.x - c.x, lz = it.pos.z - c.z; if (Math.abs(lx) < c.hx + it.r && Math.abs(lz) < c.hz + it.r) { const ox = c.hx + it.r - Math.abs(lx), oz = c.hz + it.r - Math.abs(lz); if (ox < oz) { it.pos.x += Math.sign(lx) * ox; it.vel.x *= -0.3; } else { it.pos.z += Math.sign(lz) * oz; it.vel.z *= -0.3; } } }
      }
      // rotate
      const w = it.spin.length(); if (w > 1e-4) { _q.setFromAxisAngle(_v.copy(it.spin).divideScalar(w), w * dt * 6); it.quat.multiply(_q); }
      // hits on players and the truck
      const sp = it.vel.length();
      if (sp > 7 && it.hitCD <= 0) for (const a of actors) {
        if (!a || a.disabled) continue;
        const ay = THREE.MathUtils.clamp(it.pos.y, a.pos.y + (a.yMin || 0), a.pos.y + (a.yMax || 1.8));
        const ddx = it.pos.x - a.pos.x, ddy = it.pos.y - ay, ddz = it.pos.z - a.pos.z;
        const rad = it.r + a.radius; if (ddx * ddx + ddy * ddy + ddz * ddz > rad * rad) continue;
        const rv = _v.copy(it.vel).sub(a.vel); const rs = rv.length(); if (rs < 7) continue;
        const dmg = Math.min(55, (rs - 7) * Math.sqrt(it.mass) * 0.35) * (a.dmgScale || 1);
        const share = it.mass / (it.mass + a.mass); a.vel.addScaledVector(rv, share * 0.8);
        it.vel.multiplyScalar(-0.25); it.hitCD = 0.8;
        a.hit(dmg, it); this.events.push({ kind: 'hit', who: a.kind, dmg, type: it.type });
      }
      this.sync(it);
    }
  }
  // take over an existing mesh (a probe the storm rips loose) as flying debris
  adopt(mesh, type, vel) {
    const def = TYPES[type]; const it = { type, ...def, mesh, pos: mesh.position.clone(), vel: vel.clone(), quat: mesh.quaternion.clone(), spin: new THREE.Vector3(2, 1, 3), state: 2, carry: 0, orbitR: 0, hitCD: 1, cooldown: 0, flight: 0 };
    this.items.push(it); return it;
  }
  // the truck shoves things lying on the ground
  nudge(pos, vel, radius) {
    const sp = Math.hypot(vel.x, vel.z); if (sp < 2) return;
    for (const it of this.items) {
      if (it.state !== 0 || it.lost) continue;
      const dx = it.pos.x - pos.x, dz = it.pos.z - pos.z, d = Math.hypot(dx, dz); if (d > radius + it.r) continue;
      it.vel.set(vel.x * 1.15 + dx / d * 2, 1.5 + sp * 0.12, vel.z * 1.15 + dz / d * 2); it.spin.set(Math.random() * 2, Math.random(), Math.random()); it.kicked = true; it.state = 2; it.flight = 0;
    }
  }
}
