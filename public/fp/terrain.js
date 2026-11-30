// Stormline first-person world: terrain height, roads and the fixed map layout.
// Shared by the renderer and the physics (and later the server), so it has no dependencies.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StormTerrain = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SIZE = 3000;          // world is SIZE x SIZE metres, centred on 0,0
  const HALF = SIZE / 2;
  const ROAD_Z2 = 260;        // the east-west road crosses the north-south road (x = 0) here
  const ROAD_HALF = 4;        // half width of the asphalt

  function hash2(x, z) { const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return h - Math.floor(h); }
  function vnoise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  }
  function fbm(x, z, oct) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; } return s; }
  function smooth(e0, e1, x) { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

  // gentle rolling plains
  function lowBase(x, z) { return (fbm(x / 420, z / 420, 3) - 0.5) * 16; }
  function base(x, z) { return lowBase(x, z) + (fbm(x / 90 + 7.3, z / 90 + 3.1, 2) - 0.5) * 2.2; }

  // Stormline HQ: a flat concrete pad west of the road near the start (building faces the road, +x)
  const HQ = { x: -36, z: -372, hx: 9.5, hz: 14.5 };
  const HQ_H = lowBase(HQ.x, HQ.z);
  function padBlend(x, z) { const dx = Math.max(0, Math.abs(x - HQ.x) - HQ.hx), dz = Math.max(0, Math.abs(z - HQ.z) - HQ.hz); return smooth(9, 0.5, Math.hypot(dx, dz)); }

  // height without the roadside ditches (the grass shader samples this from a texture and adds the ditch itself)
  function heightNoDitch(x, z) {
    let h = base(x, z);
    const b1 = smooth(14, 5, Math.abs(x));
    if (b1 > 0) h += (lowBase(0, z) - h) * b1;
    const b2 = smooth(14, 5, Math.abs(z - ROAD_Z2));
    if (b2 > 0) h += (lowBase(x, ROAD_Z2) - h) * b2;
    const bp = padBlend(x, z);
    if (bp > 0) h += (HQ_H - h) * bp;
    return h;
  }
  function ditch(x, z) {
    const ax = Math.abs(x), az = Math.abs(z - ROAD_Z2);
    const d1 = Math.exp(-Math.pow((ax - 8) / 2.2, 2)) * 0.6 * smooth(6, 12, az);
    const d2 = Math.exp(-Math.pow((az - 8) / 2.2, 2)) * 0.6 * smooth(6, 12, ax);
    return Math.max(d1, d2);
  }
  function height(x, z) { return heightNoDitch(x, z) - ditch(x, z); }
  function normal(x, z) {
    const e = 0.6; const hx = height(x + e, z) - height(x - e, z), hz = height(x, z + e) - height(x, z - e);
    const nx = -hx, ny = 2 * e, nz = -hz; const l = Math.hypot(nx, ny, nz); return [nx / l, ny / l, nz / l];
  }
  // 0 = off-road, 1 = asphalt, 0.5 = gravel shoulder
  function surface(x, z) {
    const d = Math.min(Math.abs(x), Math.abs(z - ROAD_Z2));
    return d < ROAD_HALF ? 1 : d < ROAD_HALF + 1.2 ? 0.5 : 0;
  }

  // ---- fixed layout (seeded, so every player builds the same world) ----
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function nearRoad(x, z, m) { return Math.abs(x) < m || Math.abs(z - ROAD_Z2) < m; }

  const farms = [
    { x: -170, z: 150, rot: 0.2, silos: 2, windmill: true },
    { x: 210, z: -250, rot: -0.4, silos: 1, windmill: true },
    { x: -330, z: -540, rot: 1.1, silos: 2, windmill: false },
    { x: 280, z: 620, rot: 2.6, silos: 1, windmill: true },
    { x: -260, z: 980, rot: -0.9, silos: 3, windmill: false },
  ];
  const elevator = { x: -48, z: 560, rot: 0 };          // grain elevator by the road
  const colliders = [];                                   // {type:'circle',x,z,r} or {type:'box',x,z,hx,hz,rot}
  const trees = [];                                       // {x,z,s,kind}
  function addBox(x, z, hx, hz, rot) { colliders.push({ type: 'box', x, z, hx, hz, rot: rot || 0 }); }
  function local(f, lx, lz) { const c = Math.cos(f.rot), s = Math.sin(f.rot); return [f.x + lx * c + lz * s, f.z - lx * s + lz * c]; }
  farms.forEach(f => {
    f.parts = {};
    const barn = local(f, 0, 0); f.parts.barn = barn; addBox(barn[0], barn[1], 7.2, 10.2, f.rot);
    const house = local(f, 26, 14); f.parts.house = house; addBox(house[0], house[1], 5.2, 4.2, f.rot);
    f.parts.silos = [];
    for (let i = 0; i < f.silos; i++) { const p = local(f, -12, -6 + i * 8); f.parts.silos.push(p); colliders.push({ type: 'circle', x: p[0], z: p[1], r: 3.4 }); }
    if (f.windmill) { const p = local(f, 18, -18); f.parts.windmill = p; colliders.push({ type: 'circle', x: p[0], z: p[1], r: 2.2 }); }
  });
  { const e = elevator; e.bins = []; for (let i = 0; i < 5; i++) { const p = [e.x - 6 - (i % 3) * 9, e.z - 10 + Math.floor(i / 3) * 9 + (i % 3) * 2]; e.bins.push(p); colliders.push({ type: 'circle', x: p[0], z: p[1], r: 4.3 }); } addBox(e.x - 12, e.z + 14, 9, 5, 0); }

  // HQ walls (a garage bay to the south, the lobby to the north, a partition between them)
  { const X = HQ.x, Z = HQ.z, e = X + HQ.hx, w = X - HQ.hx, s0 = Z - HQ.hz, n0 = Z + HQ.hz, t = 0.2;
    HQ.walls = [
      [w, Z, t, HQ.hz], [X, s0, HQ.hx, t], [X, n0, HQ.hx, t],                       // west, south, north
      [e, (s0 + Z - 11) / 2, t, (Z - 11 - s0) / 2], [e, (Z - 3 + Z) / 2, t, 1.5],    // east wall around the garage door (z -383..-375)
      [e, (Z + Z + 6) / 2, t, 3], [e, (Z + 7.6 + n0) / 2, t, (n0 - Z - 7.6) / 2],    // east wall around the front door (z -366..-364.4)
      [(w + X - 4) / 2, Z, (X - 4 - w) / 2, t], [(X - 1 + e) / 2, Z, (e - X + 1) / 2, t], // partition with a doorway at x -40..-37
    ];
    HQ.walls.forEach(([x, z, hx, hz]) => addBox(x, z, hx, hz, 0));
    HQ.floor = HQ_H; HQ.bay = { x: X, z: Z - 7.5 }; }

  (function makeTrees() {
    const r = rng(1337);
    const blocked = (x, z) => nearRoad(x, z, 13) || (Math.abs(x - HQ.x) < HQ.hx + 14 && Math.abs(z - HQ.z) < HQ.hz + 10) || colliders.some(c => Math.hypot(c.x - x, c.z - z) < (c.r || Math.max(c.hx, c.hz)) + 4);
    // farm shelter belts
    farms.forEach(f => { for (let i = 0; i < 22; i++) { const a = -0.6 + i * 0.09; const p = local(f, -40 + Math.cos(a) * 6 + r() * 3, -35 + i * 4.2); if (!blocked(p[0], p[1])) trees.push({ x: p[0], z: p[1], s: 0.85 + r() * 0.5, kind: 0 }); } for (let i = 0; i < 6; i++) { const p = local(f, 30 + r() * 16, 22 + r() * 14); if (!blocked(p[0], p[1])) trees.push({ x: p[0], z: p[1], s: 0.9 + r() * 0.5, kind: 1 }); } });
    // windbreak rows along field edges
    for (let k = 0; k < 14; k++) {
      const horiz = r() < 0.5; const x0 = (r() - 0.5) * 2400, z0 = (r() - 0.5) * 2400, len = 120 + r() * 200;
      for (let d = 0; d < len; d += 7 + r() * 4) { const x = horiz ? x0 + d : x0 + (r() - 0.5) * 2, z = horiz ? z0 + (r() - 0.5) * 2 : z0 + d; if (!blocked(x, z)) trees.push({ x, z, s: 0.8 + r() * 0.6, kind: r() < 0.3 ? 1 : 0 }); }
    }
    // lone trees and roadside clumps
    for (let i = 0; i < 140; i++) { const x = (r() - 0.5) * 2600, z = (r() - 0.5) * 2600; if (!blocked(x, z)) trees.push({ x, z, s: 0.7 + r() * 0.9, kind: r() < 0.4 ? 1 : 0 }); }
    for (let i = 0; i < 40; i++) { const side = r() < 0.5 ? -1 : 1; const x = side * (16 + r() * 10), z = (r() - 0.5) * 2600; if (!blocked(x, z)) trees.push({ x, z, s: 0.8 + r() * 0.7, kind: 0 }); }
    trees.forEach(t => colliders.push({ type: 'circle', x: t.x, z: t.z, r: 0.45 * t.s, tree: true }));
  })();

  return { SIZE, HALF, ROAD_Z2, ROAD_HALF, height, heightNoDitch, ditch, normal, surface, fbm, vnoise, rng, farms, elevator, colliders, trees, nearRoad, HQ };
});
