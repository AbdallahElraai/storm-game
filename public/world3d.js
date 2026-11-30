// Stormline 3D world: three.js scene, CC0 models (Kenney, KayKit), storms and tornadoes.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const S = globalThis.StormSim;
const { TILE, N, SIZE } = S;

const MODEL_FILES = {
  van_yellow: 'assets/racing/vehicle-truck-yellow.glb',
  van_green: 'assets/racing/vehicle-truck-green.glb',
  van_purple: 'assets/racing/vehicle-truck-purple.glb',
  van_red: 'assets/racing/vehicle-truck-red.glb',
  road: 'assets/city/road-straight.glb',
  roadLights: 'assets/city/road-straight-lightposts.glb',
  cross: 'assets/city/road-intersection.glb',
  house0: 'assets/city/building-small-a.glb',
  house1: 'assets/city/building-small-b.glb',
  house2: 'assets/city/building-small-c.glb',
  house3: 'assets/city/building-small-d.glb',
  garage: 'assets/city/building-garage.glb',
  farm: 'assets/kaykit/house.gltf.glb',
  mountain: 'assets/kaykit/mountain.gltf.glb',
  tree0: 'assets/basic/tree.glb',
  tree1: 'assets/kaykit/detail_forestA.gltf.glb',
  tree2: 'assets/city/grass-trees-tall.glb',
  cloud: 'assets/platformer/cloud.glb',
  flag: 'assets/platformer/flag.glb',
  character: 'assets/platformer/character.glb',
  tents: 'assets/racing/decoration-tents.glb',
};

// Some static hosts won't serve .glb files. The preview build stores each model as glTF JSON with its
// binary buffer inlined as base64; this rebuilds a .glb in memory so nothing has to fetch a data: URL.
async function loadJsonModel(loader, url) {
  const json = await (await fetch(url)).json();
  const base = url.slice(0, url.lastIndexOf('/') + 1);
  let bin = new Uint8Array(0);
  const b0 = json.buffers && json.buffers[0];
  if (b0 && b0.uri && b0.uri.startsWith('data:')) {
    const raw = atob(b0.uri.slice(b0.uri.indexOf(',') + 1)); bin = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
    delete b0.uri;
  }
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jl = (enc.length + 3) & ~3, bl = (bin.length + 3) & ~3;
  const out = new Uint8Array(12 + 8 + jl + (bl ? 8 + bl : 0)), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true); out.fill(0x20, 20, 20 + jl); out.set(enc, 20);
  if (bl) { dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004E4942, true); out.set(bin, 28 + jl); }
  return new Promise((res, rej) => loader.parse(out.buffer, base, res, rej));
}

export class World3D {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
    this.scene.fog = new THREE.Fog(0x9fb6c9, 200, 900);
    this.scene.background = new THREE.Color(0x8fb8de);
    this.hemi = new THREE.HemisphereLight(0xdfefff, 0x4a5a3a, 1.1); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.2); this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048); const sc = this.sun.shadow.camera; sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 10; sc.far = 500;
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.flash = new THREE.PointLight(0xcfe0ff, 0, 2500, 1.2); this.scene.add(this.flash);
    this.models = {}; this.dyn = new THREE.Group(); this.scene.add(this.dyn);
    this.mapGroup = null; this.stormVis = new Map(); this.hazVis = new Map(); this.probeVis = new Map();
    this.time = 0; this.lightning = 0; this.lightningCd = 3;
    this.view = { mode: 'chase', yaw: 0, pitch: 0.05, fov: 60, orbit: 0, dist: 16 };
    this.camPos = new THREE.Vector3(0, 30, 0); this.camLook = new THREE.Vector3();
    this.tmp = new THREE.Vector3();
    this.resize();
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ---------- assets ----------
  async load(onProgress) {
    const loader = new GLTFLoader();
    const keys = Object.keys(MODEL_FILES); let done = 0;
    await Promise.all(keys.map(k => new Promise((res) => {
      const ok = g => { this.models[k] = g; done++; onProgress && onProgress(done / keys.length); res(); };
      const fail = err => { console.warn('model failed', k, err); done++; onProgress && onProgress(done / keys.length); res(); };
      if (MODEL_FILES[k].endsWith('.json')) loadJsonModel(loader, MODEL_FILES[k]).then(ok, fail);
      else loader.load(MODEL_FILES[k], ok, undefined, fail);
    })));
    for (const k in this.models) this.models[k].scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material) o.material.side = THREE.FrontSide; } });
    this.makeShared();
  }
  // returns a group, scaled so that its size along `axis` equals `size`, sitting on y=0, centred in x/z
  fit(key, size, axis = 'y') {
    const src = this.models[key]; if (!src) return new THREE.Group();
    const obj = src.scene.clone(true);
    const box = new THREE.Box3().setFromObject(obj); const dim = box.getSize(new THREE.Vector3());
    const s = size / Math.max(0.001, axis === 'xz' ? Math.max(dim.x, dim.z) : dim[axis]);
    obj.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(obj); const c = box2.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -box2.min.y, -c.z);
    const g = new THREE.Group(); g.add(obj); return g;
  }
  // flatten a fitted group into (geometry, material, matrix) parts for instancing
  parts(group) {
    group.updateMatrixWorld(true); const out = [];
    group.traverse(o => { if (o.isMesh) out.push({ geo: o.geometry, mat: o.material, m: o.matrixWorld.clone() }); });
    return out;
  }
  instanced(parts, mats, opts = {}) {
    const g = new THREE.Group(); if (!mats.length) return g;
    for (const p of parts) {
      const im = new THREE.InstancedMesh(p.geo, opts.material ? opts.material(p.mat) : p.mat, mats.length);
      const m = new THREE.Matrix4();
      mats.forEach((M, i) => { m.multiplyMatrices(M, p.m); im.setMatrixAt(i, m); });
      im.castShadow = opts.shadow !== false; im.receiveShadow = true; im.frustumCulled = false;
      g.add(im);
    }
    return g;
  }
  makeShared() {
    // funnel texture: vertical streaks
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const cx = cv.getContext('2d');
    cx.fillStyle = '#8a8f94'; cx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 260; i++) { const x = Math.random() * 256; cx.strokeStyle = `rgba(${40 + Math.random() * 60},${45 + Math.random() * 60},${50 + Math.random() * 60},${0.2 + Math.random() * 0.5})`; cx.lineWidth = 1 + Math.random() * 6; cx.beginPath(); cx.moveTo(x, 0); cx.bezierCurveTo(x + 20, 80, x - 20, 170, x + Math.random() * 30 - 15, 256); cx.stroke(); }
    this.funnelTex = new THREE.CanvasTexture(cv); this.funnelTex.wrapS = this.funnelTex.wrapT = THREE.RepeatWrapping; this.funnelTex.colorSpace = THREE.SRGBColorSpace;
    // rain texture
    const rv = document.createElement('canvas'); rv.width = 128; rv.height = 256; const rx = rv.getContext('2d');
    for (let i = 0; i < 400; i++) { rx.strokeStyle = `rgba(200,215,230,${0.05 + Math.random() * 0.2})`; const x = Math.random() * 128, y = Math.random() * 256; rx.beginPath(); rx.moveTo(x, y); rx.lineTo(x - 2, y + 18 + Math.random() * 20); rx.stroke(); }
    this.rainTex = new THREE.CanvasTexture(rv); this.rainTex.wrapS = this.rainTex.wrapT = THREE.RepeatWrapping;
    // soft dust sprite
    const dv = document.createElement('canvas'); dv.width = dv.height = 64; const dx = dv.getContext('2d');
    const gr = dx.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); dx.fillStyle = gr; dx.fillRect(0, 0, 64, 64);
    this.dustTex = new THREE.CanvasTexture(dv);
    this.cloudMat = new THREE.MeshLambertMaterial({ color: 0x5b6470, flatShading: true });
    this.wallMat = new THREE.MeshLambertMaterial({ color: 0x3e454e, flatShading: true });
    const cloud = this.fit('cloud', 1, 'xz');
    this.cloudParts = this.parts(cloud);
  }

  // ---------- map ----------
  buildMap(w) {
    if (this.mapGroup) { this.scene.remove(this.mapGroup); this.mapGroup.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); }
    this.w = w;
    const G = this.mapGroup = new THREE.Group(); this.scene.add(G);
    // ground with painted farm fields
    const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const c = cv.getContext('2d');
    const rnd = mulberry(w.seed);
    const palette = ['#7fa555', '#8db35f', '#a8b55a', '#c7b56a', '#9a8656', '#6f9a4c', '#b9c26c'];
    c.fillStyle = '#7da354'; c.fillRect(0, 0, 1024, 1024);
    const px = 1024 / N;
    for (let i = -1; i < w.LINES.length; i++) for (let j = -1; j < w.LINES.length; j++) {
      const x0 = (i < 0 ? 0 : w.LINES[i] + 1), x1 = (i + 1 < w.LINES.length ? w.LINES[i + 1] : N), z0 = (j < 0 ? 0 : w.LINES[j] + 1), z1 = (j + 1 < w.LINES.length ? w.LINES[j + 1] : N);
      // split each block into 1 to 3 fields
      const splits = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < splits; k++) {
        const a = x0 + (x1 - x0) * k / splits, b = x0 + (x1 - x0) * (k + 1) / splits;
        c.fillStyle = palette[Math.floor(rnd() * palette.length)]; c.fillRect(a * px, z0 * px, (b - a) * px, (z1 - z0) * px);
        // crop rows
        c.strokeStyle = 'rgba(0,0,0,0.06)'; c.lineWidth = 1;
        for (let y = z0 * px; y < z1 * px; y += 3) { c.beginPath(); c.moveTo(a * px, y); c.lineTo(b * px, y); c.stroke(); }
      }
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), new THREE.MeshLambertMaterial({ map: tex }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(SIZE / 2, 0, SIZE / 2); ground.receiveShadow = true; G.add(ground);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 5, SIZE * 5), new THREE.MeshLambertMaterial({ color: 0x77994f }));
    outer.rotation.x = -Math.PI / 2; outer.position.set(SIZE / 2, -0.05, SIZE / 2); G.add(outer);
    this.ground = ground;

    // roads
    const straightP = this.parts(this.fit('road', TILE, 'xz')), crossP = this.parts(this.fit('cross', TILE, 'xz')), lightP = this.parts(this.fit('roadLights', TILE, 'xz'));
    const paved = [], dirt = [], flood = [], cross = [], lights = [];
    const isLine = new Uint8Array(N); w.LINES.forEach(L => isLine[L] = 1);
    const m4 = (x, z, rot) => new THREE.Matrix4().compose(new THREE.Vector3((x + 0.5) * TILE, 0.02, (z + 0.5) * TILE), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(1, 1, 1));
    const nearTown = (x, z) => w.towns.some(t => Math.abs(w.LINES[t.i] - x) <= 3 && Math.abs(w.LINES[t.j] - z) <= 3);
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) {
      const v = w.road[x * N + z]; if (!v) continue;
      if (isLine[x] && isLine[z]) { cross.push(m4(x, z, 0)); continue; }
      const rot = isLine[z] && !isLine[x] ? Math.PI / 2 : 0; // road along x (row) vs along z (column)
      const M = m4(x, z, rot);
      if (v === 2) dirt.push(M); else if (v === 3) { flood.push(M); paved.push(M); } else if (nearTown(x, z)) lights.push(M); else paved.push(M);
    }
    G.add(this.instanced(straightP, paved, { shadow: false }));
    G.add(this.instanced(lightP, lights));
    G.add(this.instanced(crossP, cross, { shadow: false }));
    G.add(this.instanced(straightP, dirt, { shadow: false, material: m => { const mm = m.clone(); mm.color = new THREE.Color(0xb08a5a); return mm; } }));
    // flood water
    if (flood.length) {
      const wm = new THREE.InstancedMesh(new THREE.BoxGeometry(TILE * 1.3, 0.4, TILE * 1.3), new THREE.MeshPhongMaterial({ color: 0x3f6d8c, transparent: true, opacity: 0.78, shininess: 90 }), flood.length);
      flood.forEach((M, i) => wm.setMatrixAt(i, M)); G.add(wm);
    }
    // barriers on closed roads
    const bm = new THREE.MeshLambertMaterial({ color: 0xd8342c }), wmat = new THREE.MeshLambertMaterial({ color: 0xf4f4f4 });
    for (const b of w.barriers) {
      const g = new THREE.Group();
      for (let k = -1; k <= 1; k++) { const p = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 0.4), k ? bm : wmat); p.position.set(k * 2.7, 0.9, 0); p.castShadow = true; g.add(p); }
      const sign = new THREE.Mesh(new THREE.BoxGeometry(3, 1.2, 0.2), new THREE.MeshLambertMaterial({ color: 0xffb000 })); sign.position.set(0, 2.3, 0); g.add(sign);
      g.position.set(b.x, 0, b.z); g.rotation.y = b.rot ? 0 : Math.PI / 2; G.add(g);
    }
    // buildings
    const byKind = {};
    for (const b of w.buildings) { (byKind[b.kind] = byKind[b.kind] || []).push(new THREE.Matrix4().compose(new THREE.Vector3((b.x + 0.5) * TILE, 0, (b.z + 0.5) * TILE), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rot * Math.PI / 2), new THREE.Vector3(1, 1, 1))); }
    for (const k in byKind) {
      const key = k === 'farm' ? 'farm' : k === 'garage' ? 'garage' : k;
      const fp = k === 'farm' ? TILE * 0.95 : TILE * 0.9;
      G.add(this.instanced(this.parts(this.fit(key, fp, 'xz')), byKind[k]));
    }
    // trees
    const treeM = [[], [], []];
    for (const t of w.trees) treeM[t.k].push(new THREE.Matrix4().compose(new THREE.Vector3(t.x, 0, t.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.x * 13.7 % 6.28), new THREE.Vector3(t.s, t.s, t.s)));
    G.add(this.instanced(this.parts(this.fit('tree0', 9, 'y')), treeM[0]));
    G.add(this.instanced(this.parts(this.fit('tree1', 8, 'y')), treeM[1]));
    G.add(this.instanced(this.parts(this.fit('tree2', 10, 'xz')), treeM[2]));
    // hills on the horizon
    const hm = w.hills.map(h => new THREE.Matrix4().compose(new THREE.Vector3(h.x, -2, h.z), new THREE.Quaternion(), new THREE.Vector3(h.s, h.s * 0.7, h.s)));
    G.add(this.instanced(this.parts(this.fit('mountain', 1.6, 'xz')), hm, { shadow: false }));
    // shelters: flag, green ring, tents at the base
    for (const t of w.towns) {
      const f = this.fit('flag', 9, 'y'); f.position.set(t.x + 9, 0, t.z + 9); G.add(f);
      const ring = new THREE.Mesh(new THREE.RingGeometry(30, 34, 48), new THREE.MeshBasicMaterial({ color: t.base ? 0x37e07a : 0x6fd8ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(t.x, 0.15, t.z); G.add(ring);
      const lbl = this.label(t.name + (t.base ? ' (base)' : ' (shelter)'), t.base ? '#37e07a' : '#6fd8ff'); lbl.position.set(t.x, 22, t.z); lbl.scale.multiplyScalar(1.2); G.add(lbl);
    }
    const base = w.towns[0]; const tents = this.fit('tents', TILE * 1.6, 'xz'); tents.position.set(base.x - TILE * 2.5, 0, base.z + TILE * 2.5); G.add(tents);
    // vehicles
    this.dyn.clear(); this.stormVis.clear(); this.hazVis.clear(); this.probeVis.clear();
    this.van = new THREE.Group(); this.dyn.add(this.van); this.setPaint('yellow');
    const head = new THREE.SpotLight(0xfff2c8, 0, 160, 0.5, 0.5, 1); head.position.set(0, 2.2, 2); head.target.position.set(0, 0, 30); this.van.add(head); this.van.add(head.target); this.headlights = head;
    this.rivalVan = this.fit('van_red', 5.2, 'z'); this.rivalVan.visible = false; this.dyn.add(this.rivalVan);
    const rl = this.label('SkyFeed', '#ff6b6b'); rl.position.y = 6; this.rivalVan.add(rl);
    this.routeLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0x4fd1ff, dashSize: 6, gapSize: 4, transparent: true, opacity: 0.9 }));
    this.routeLine.frustumCulled = false; this.dyn.add(this.routeLine);
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 60, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x4fd1ff, transparent: true, opacity: 0.35, depthWrite: false })); this.beacon.position.y = 30; this.dyn.add(this.beacon);
    this.fcLines = new THREE.Group(); this.dyn.add(this.fcLines);
    this.pingGroup = new THREE.Group(); this.dyn.add(this.pingGroup);
    this.precip = this.makePrecip(); this.scene.add(this.precip);
  }
  setPaint(p) {
    if (this.paint === p || !this.van) return; this.paint = p;
    if (this.vanModel) this.van.remove(this.vanModel);
    this.vanModel = this.fit('van_' + p, 5.2, 'z'); this.van.add(this.vanModel);
    this.wheels = []; this.vanModel.traverse(o => { if (o.name && o.name.startsWith('wheel')) this.wheels.push(o); });
    // roof gear: radar dish and light bar
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.5, 0.25, 16), new THREE.MeshLambertMaterial({ color: 0xe8e8e8 })); dish.position.set(0, 3.0, -0.8); dish.rotation.x = 0.5; this.vanModel.add(dish); this.dish = dish;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.2, 0.3), new THREE.MeshBasicMaterial({ color: 0xffaa22 })); bar.position.set(0, 2.85, 0.9); this.vanModel.add(bar);
  }
  label(text, color) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96; const c = cv.getContext('2d');
    c.font = 'bold 44px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 8; c.strokeStyle = 'rgba(0,0,0,0.7)'; c.strokeText(text, 256, 48); c.fillStyle = color || '#fff'; c.fillText(text, 256, 48);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true }));
    sp.scale.set(26, 4.9, 1); sp.renderOrder = 10; return sp;
  }
  makePrecip() {
    const n = 2500, g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 160; pos[i * 3 + 1] = Math.random() * 60; pos[i * 3 + 2] = (Math.random() - 0.5) * 160; }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xc8d6e6, size: 0.35, transparent: true, opacity: 0, depthWrite: false }));
    p.frustumCulled = false; p.userData.speed = new Float32Array(n).map(() => 40 + Math.random() * 20);
    return p;
  }

  // ---------- storms ----------
  makeStorm(s) {
    const g = new THREE.Group(); g.userData.id = s.id;
    const R = mulberry(s.id * 77 + 3);
    // rotating cloud deck made of Kenney cloud puffs
    const mats = [];
    const puffs = s.w ? 140 : 90;
    for (let k = 0; k < puffs; k++) {
      const a = R() * Math.PI * 2, rr = Math.sqrt(R()) * s.r * 1.05, sc = 30 + R() * 55;
      mats.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * rr, 150 + R() * 30 - (rr / s.r) * 10, Math.sin(a) * rr), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, R() * 6, 0)), new THREE.Vector3(sc, sc * 0.45, sc)));
    }
    const deck = this.instanced(this.cloudParts, mats, { shadow: false, material: () => this.cloudMat });
    g.add(deck); g.userData.deck = deck;
    // anvil top
    const anvil = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 1.9, s.r * 0.9, 50, 24), new THREE.MeshLambertMaterial({ color: 0xb4bcc6, transparent: true, opacity: 0.85 }));
    anvil.position.y = 230; g.add(anvil);
    // wall cloud (lowered, near the tornado) - positioned each frame
    const wmats = []; for (let k = 0; k < 26; k++) { const a = R() * 6.28, rr = R() * 55, sc = 25 + R() * 25; wmats.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * rr, 118 + R() * 25, Math.sin(a) * rr), new THREE.Quaternion(), new THREE.Vector3(sc, sc * 0.5, sc))); }
    const wall = this.instanced(this.cloudParts, wmats, { shadow: false, material: () => this.wallMat }); g.add(wall); g.userData.wall = wall;
    // rain / hail curtain on the forward flank
    const curtain = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.45, s.r * 0.55, 160, 32, 1, true), new THREE.MeshBasicMaterial({ map: this.rainTex.clone(), color: s.hail ? 0xd8e2ee : 0x8696a8, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }));
    curtain.material.map.repeat.set(8, 2); curtain.position.y = 78; g.add(curtain); g.userData.curtain = curtain;
    // tornado funnel
    const H = 125, prof = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; prof.push(new THREE.Vector2(1 + 26 * Math.pow(t, 2.4), t * H)); }
    const fgeo = new THREE.LatheGeometry(prof, 28);
    const funnel = new THREE.Mesh(fgeo, new THREE.MeshLambertMaterial({ map: this.funnelTex, color: 0x9aa0a6, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false }));
    funnel.userData.base = fgeo.attributes.position.array.slice();
    g.add(funnel); g.userData.funnel = funnel;
    // inner core for density
    const core = new THREE.Mesh(new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p.x * 0.6, p.y)), 20), new THREE.MeshLambertMaterial({ color: 0x5d6166, transparent: true, opacity: 0, depthWrite: false }));
    core.userData.base = core.geometry.attributes.position.array.slice();
    g.add(core); g.userData.core = core;
    // debris cloud at the base
    const dn = 600, dg = new THREE.BufferGeometry(), dp = new Float32Array(dn * 3), dd = new Float32Array(dn * 3);
    for (let i = 0; i < dn; i++) { dd[i * 3] = R() * 6.28; dd[i * 3 + 1] = R(); dd[i * 3 + 2] = R(); }
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    const debris = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0x5a4a38, size: 2.2, map: this.dustTex, transparent: true, opacity: 0, depthWrite: false }));
    debris.userData.seed = dd; debris.frustumCulled = false; g.add(debris); g.userData.debris = debris;
    const lbl = this.label(s.name, s.w ? '#ff7ae0' : '#ffe08a'); lbl.position.y = 270; lbl.scale.multiplyScalar(3); g.add(lbl);
    this.dyn.add(g);
    return { g, show: 0, ef: 0 };
  }
  updateStorm(vis, s, dt, camDist) {
    const g = vis.g; g.position.set(s.x, 0, s.z);
    g.userData.deck.rotation.y += dt * 0.08; // mesocyclone rotation
    const sp = Math.hypot(s.vx, s.vz) || 1, fx = s.vx / sp, fz = s.vz / sp;
    g.userData.curtain.position.set(fx * s.r * 0.45, 78, fz * s.r * 0.45);
    g.userData.curtain.material.map.offset.y -= dt * (s.hail ? 1.2 : 0.7);
    const tx = s.tor.x - s.x, tz = s.tor.z - s.z;
    g.userData.wall.position.set(tx, s.tor.on ? -6 : -s.tor.pre * 10, tz); g.userData.wall.rotation.y += dt * 0.5;
    const target = s.tor.on ? 1 : s.tor.pre * 0.45;
    vis.show += (target - vis.show) * Math.min(1, dt * (s.tor.on ? 0.6 : 0.8));
    const f = g.userData.funnel, core = g.userData.core, deb = g.userData.debris;
    const w = 0.5 + (s.tor.on ? s.tor.ef : 1) * 0.45;
    for (const m of [f, core]) {
      const pos = m.geometry.attributes.position, base = m.userData.base, H = 125;
      for (let i = 0; i < pos.count; i++) {
        const bx = base[i * 3], by = base[i * 3 + 1], bz = base[i * 3 + 2], t = by / H;
        // descend from the cloud: the bottom only exists when show is high
        const vis2 = clamp01((vis.show * 1.15 - (1 - t)) * 4);
        const rad = (m === f ? 1 : 0.6) * w * (1 + 2.5 * (1 - vis2));
        const bend = Math.sin(this.time * 0.6 + t * 3 + s.id) * 14 * (1 - t) * (1 - t);
        pos.array[i * 3] = bx * (t < 0.15 ? rad * (s.tor.r / 14) : rad) + bend;
        pos.array[i * 3 + 1] = by * (0.25 + 0.75 * Math.max(vis.show, 0.01)) + (1 - Math.max(vis.show, 0.01)) * H * 0.75;
        pos.array[i * 3 + 2] = bz * (t < 0.15 ? rad * (s.tor.r / 14) : rad);
      }
      pos.needsUpdate = true;
    }
    f.position.set(tx, 0, tz); core.position.set(tx, 0, tz);
    f.rotation.y -= dt * (3 + s.tor.ef); core.rotation.y -= dt * (4 + s.tor.ef);
    f.material.opacity = Math.min(0.82, vis.show * 0.9); core.material.opacity = Math.min(0.55, vis.show * 0.6);
    f.material.map.offset.y += dt * 0.3;
    // debris cloud
    const dpos = deb.geometry.attributes.position, seed = deb.userData.seed;
    const rr = s.tor.r * 1.6 + 6;
    for (let i = 0; i < dpos.count; i++) {
      seed[i * 3] += dt * (2.2 + s.tor.ef * 0.5) * (1.2 - seed[i * 3 + 2] * 0.6);
      seed[i * 3 + 1] += dt * 0.25; if (seed[i * 3 + 1] > 1) seed[i * 3 + 1] = 0;
      const h = seed[i * 3 + 1], a = seed[i * 3], r0 = rr * (0.4 + seed[i * 3 + 2]) * (1 + h * 1.5);
      dpos.array[i * 3] = tx + Math.cos(a) * r0; dpos.array[i * 3 + 1] = h * (14 + s.tor.ef * 6); dpos.array[i * 3 + 2] = tz + Math.sin(a) * r0;
    }
    dpos.needsUpdate = true; deb.position.set(-s.x, 0, -s.z); deb.position.set(0, 0, 0);
    deb.material.opacity = s.tor.on ? Math.min(0.9, vis.show) : 0; deb.material.size = 2 + s.tor.ef * 0.6;
  }

  // ---------- hazards and probes ----------
  makeHazard(h) {
    const g = new THREE.Group();
    const brown = new THREE.MeshLambertMaterial({ color: 0x6b4a2b }), grey = new THREE.MeshLambertMaterial({ color: 0x777777 });
    if (h.type === 'debris') { for (let k = 0; k < 9; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(1 + Math.random() * 2.5, 0.3 + Math.random(), 0.6 + Math.random() * 2), k % 3 ? brown : grey); b.position.set((Math.random() - 0.5) * 9, 0.4, (Math.random() - 0.5) * 9); b.rotation.set(Math.random(), Math.random() * 3, Math.random()); b.castShadow = true; g.add(b); } }
    else if (h.type === 'line') { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 11, 8), brown); pole.position.set(0, 1.5, 0); pole.rotation.z = 1.25; pole.castShadow = true; g.add(pole); const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 14, 4), new THREE.MeshBasicMaterial({ color: 0x111111 })); wire.rotation.x = Math.PI / 2; wire.position.y = 0.3; g.add(wire); const spark = new THREE.PointLight(0x88ccff, 2, 20); spark.position.set(3, 1, 0); g.add(spark); g.userData.spark = spark; }
    else if (h.type === 'tree') { const t = this.fit('tree0', 9, 'y'); t.rotation.z = Math.PI / 2 - 0.1; t.position.y = 1.5; g.add(t); }
    else if (h.type === 'cattle') { const wht = new THREE.MeshLambertMaterial({ color: 0xf2efe8 }), blk = new THREE.MeshLambertMaterial({ color: 0x222222 }); for (let k = 0; k < 3; k++) { const cow = new THREE.Group(); const body = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.1, 2.2), k % 2 ? wht : blk); body.position.y = 1.2; const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.8), k % 2 ? blk : wht); head.position.set(0, 1.6, 1.4); cow.add(body, head); for (const [lx, lz] of [[-0.4, -0.8], [0.4, -0.8], [-0.4, 0.8], [0.4, 0.8]]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.8, 0.25), blk); leg.position.set(lx, 0.4, lz); cow.add(leg); } cow.position.set((k - 1) * 3, 0, Math.random() * 3); cow.rotation.y = Math.random() * 6; cow.traverse(o => o.castShadow = true); g.add(cow); } }
    else if (h.type === 'hail') { const col = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 80, 20, 1, true), new THREE.MeshBasicMaterial({ map: this.rainTex.clone(), color: 0xeef4ff, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })); col.material.map.repeat.set(3, 1); col.position.y = 40; g.add(col); g.userData.col = col; }
    const mark = new THREE.Mesh(new THREE.OctahedronGeometry(1.6), new THREE.MeshBasicMaterial({ color: 0xff3b3b })); mark.position.y = 9; mark.visible = false; g.add(mark); g.userData.mark = mark;
    const ring = new THREE.Mesh(new THREE.RingGeometry(h.r, h.r + 1.2, 32), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.3; ring.visible = false; g.add(ring); g.userData.ring = ring;
    g.position.set(h.x, 0, h.z); this.dyn.add(g); return g;
  }
  makeProbe() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 1.1, 10), new THREE.MeshLambertMaterial({ color: 0xffc21a })); body.position.y = 0.55; body.castShadow = true;
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 4), new THREE.MeshBasicMaterial({ color: 0x222222 })); ant.position.y = 2.2;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 })); led.position.y = 3.5; g.userData.led = led;
    g.add(body, ant, led); this.dyn.add(g); return g;
  }

  // ---------- per-frame update ----------
  // st: interpolated state. view: camera mode and aim. dt: seconds.
  update(st, view, dt) {
    this.time += dt;
    if (!this.w || !st || !st.van) return;
    const v = st.van;
    // van
    this.van.position.set(v.x, 0, v.z); this.van.rotation.y = v.h;
    if (this.vanModel) { this.vanModel.rotation.z = -(v.steer || 0) * Math.min(1, Math.abs(v.v) / 20) * 0.06; this.vanModel.rotation.x = -0.01 * Math.sin(this.time * 9) * Math.min(1, Math.abs(v.v) / 10); }
    for (const wh of this.wheels || []) wh.rotation.x += v.v * dt / 0.45;
    if (this.dish) this.dish.rotation.y += dt * (st.radar && st.radar.holding ? 8 : 1);
    // rival
    if (st.rival) { this.rivalVan.visible = true; this.rivalVan.position.set(st.rival.x, 0, st.rival.z); this.rivalVan.rotation.y = st.rival.h; } else this.rivalVan.visible = false;
    // storms
    const seen = new Set();
    let nearest = 1e9, nearTor = 1e9, inRain = 0, inHail = 0;
    for (const s of st.storms || []) {
      seen.add(s.id);
      let vis = this.stormVis.get(s.id); if (!vis) { vis = this.makeStorm(s); this.stormVis.set(s.id, vis); }
      this.updateStorm(vis, s, dt);
      const d = Math.hypot(v.x - s.x, v.z - s.z); nearest = Math.min(nearest, d - s.r);
      if (s.tor.on) nearTor = Math.min(nearTor, Math.hypot(v.x - s.tor.x, v.z - s.tor.z));
      const sp = Math.hypot(s.vx, s.vz) || 1, cx = s.x + s.vx / sp * s.r * 0.45, cz = s.z + s.vz / sp * s.r * 0.45;
      const dc = Math.hypot(v.x - cx, v.z - cz) / (s.r * 0.55); if (dc < 1.3) { inRain = Math.max(inRain, clamp01(1.3 - dc)); if (s.hail) inHail = Math.max(inHail, clamp01(1 - dc)); }
    }
    for (const [id, vis] of this.stormVis) if (!seen.has(id)) { this.dyn.remove(vis.g); this.stormVis.delete(id); }
    this.nearestStorm = nearest; this.nearTor = nearTor; this.inHail = inHail; this.inRain = inRain;
    // hazards
    const hs = new Set();
    for (const h of st.hazards || []) {
      hs.add(h.id); let g = this.hazVis.get(h.id); if (!g) { g = this.makeHazard(h); this.hazVis.set(h.id, g); }
      g.position.x = h.x; g.position.z = h.z;
      g.userData.mark.visible = h.tagged; g.userData.ring.visible = h.tagged;
      g.userData.mark.rotation.y += dt * 3; g.userData.mark.position.y = 9 + Math.sin(this.time * 4) * 0.8;
      if (g.userData.spark) g.userData.spark.intensity = Math.random() < 0.3 ? 6 : 0.5;
      if (g.userData.col) g.userData.col.material.map.offset.y -= dt * 2;
    }
    for (const [id, g] of this.hazVis) if (!hs.has(id)) { this.dyn.remove(g); this.hazVis.delete(id); }
    // probes
    const ps = new Set();
    for (const p of st.probes || []) { ps.add(p.id); let g = this.probeVis.get(p.id); if (!g) { g = this.makeProbe(); this.probeVis.set(p.id, g); } g.position.set(p.x, 0, p.z); g.userData.led.visible = Math.sin(this.time * 8) > 0; }
    for (const [id, g] of this.probeVis) if (!ps.has(id)) { this.dyn.remove(g); this.probeVis.delete(id); }
    // route line and beacon
    const pts = [new THREE.Vector3(v.x, 1.2, v.z), ...(st.route || []).map(p => new THREE.Vector3(p.x, 1.2, p.z))];
    this.routeLine.geometry.dispose(); this.routeLine.geometry = new THREE.BufferGeometry().setFromPoints(pts.length > 1 ? pts : [pts[0], pts[0]]); this.routeLine.computeLineDistances();
    const last = st.route && st.route.length ? st.route[st.route.length - 1] : null;
    this.beacon.visible = !!last; if (last) this.beacon.position.set(last.x, 30, last.z);
    // forecast tracks (shown after a radar tag)
    this.fcLines.clear();
    for (const s of st.storms || []) if (s.fc) {
      const p = []; for (let k = 0; k <= 10; k++) p.push(new THREE.Vector3(s.tor.x + s.vx * k * 4, 1.5, s.tor.z + s.vz * k * 4));
      const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(p), new THREE.LineBasicMaterial({ color: 0xff4fd8 })); this.fcLines.add(ln);
      const cone = new THREE.Mesh(new THREE.RingGeometry(s.tor.r + 20, s.tor.r + 24, 32), new THREE.MeshBasicMaterial({ color: 0xff4fd8, transparent: true, opacity: 0.5, side: THREE.DoubleSide })); cone.rotation.x = -Math.PI / 2; cone.position.copy(p[p.length - 1]); this.fcLines.add(cone);
    }
    // pings
    this.pingGroup.clear();
    for (const pg of st.pings || []) { const m = new THREE.Mesh(new THREE.ConeGeometry(2, 6, 8), new THREE.MeshBasicMaterial({ color: pg.c })); m.rotation.x = Math.PI; m.position.set(pg.x, 8 + Math.sin(this.time * 5) * 1.5, pg.z); this.pingGroup.add(m); const c = new THREE.Mesh(new THREE.RingGeometry(3, 4, 24), new THREE.MeshBasicMaterial({ color: pg.c, side: THREE.DoubleSide })); c.rotation.x = -Math.PI / 2; c.position.set(pg.x, 0.4, pg.z); this.pingGroup.add(c); }
    // atmosphere: fog follows the game's sight distance; sky darkens near storms; night
    const storminess = clamp01(1 - nearest / 600);
    const night = st.night ? 1 : 0;
    const day = new THREE.Color(0x8fb8de), storm = new THREE.Color(0x4c5866), nightC = new THREE.Color(0x0a0f1c);
    const sky = day.clone().lerp(storm, storminess * 0.85); if (night) sky.lerp(nightC, 0.85);
    if (st.t > st.timeLimit) sky.lerp(new THREE.Color(0x2a2036), 0.5);
    // lightning
    this.lightningCd -= dt;
    if (this.lightningCd <= 0 && nearest < 700) { this.lightningCd = 2 + Math.random() * (night ? 3 : 6); this.lightning = 1; this.flash.position.set(v.x + (Math.random() - 0.5) * 400, 200, v.z + (Math.random() - 0.5) * 400); this.onThunder && this.onThunder(clamp01(1 - nearest / 700)); }
    this.lightning = Math.max(0, this.lightning - dt * 4);
    const fl = this.lightning > 0.5 || (this.lightning > 0.2 && Math.random() < 0.5) ? this.lightning : 0;
    this.flash.intensity = fl * 6e5 / 1e3;
    this.scene.background.copy(sky).lerp(new THREE.Color(0xdde6ff), fl * 0.5);
    const sight = st.sight || 340;
    this.scene.fog.color.copy(this.scene.background);
    this.scene.fog.near = sight * 0.25; this.scene.fog.far = sight * 1.7 + fl * 300;
    this.hemi.intensity = (1.1 - storminess * 0.5) * (night ? 0.18 : 1) + fl * 1.5;
    this.sun.intensity = (2.2 - storminess * 1.6) * (night ? 0.05 : 1);
    this.sun.position.set(v.x + 120, 220, v.z + 60); this.sun.target.position.set(v.x, 0, v.z);
    this.headlights.intensity = night || storminess > 0.6 || st.t > st.timeLimit ? 600 : 0;
    // precipitation around the camera
    const pr = this.precip, pa = pr.geometry.attributes.position, spd = pr.userData.speed;
    pr.position.set(v.x, 0, v.z);
    pr.material.opacity = Math.max(inRain * 0.7, storminess * 0.2); pr.material.size = inHail > 0.2 ? 0.7 : 0.35; pr.material.color.set(inHail > 0.2 ? 0xffffff : 0xb8c8da);
    for (let i = 0; i < pa.count; i++) { pa.array[i * 3 + 1] -= spd[i] * dt * (inHail > 0.2 ? 1.4 : 1); if (pa.array[i * 3 + 1] < 0) pa.array[i * 3 + 1] = 60; }
    pa.needsUpdate = true;
    this.cameraUpdate(st, view, dt);
  }
  cameraUpdate(st, view, dt) {
    const v = st.van, cam = this.camera;
    const fp = view.mode === 'binoculars' || view.mode === 'camera';
    const targetFov = fp ? view.fov : 60;
    if (Math.abs(cam.fov - targetFov) > 0.05) { cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 10); cam.updateProjectionMatrix(); }
    if (fp) {
      cam.position.set(v.x, 3.2, v.z);
      const dir = new THREE.Vector3(Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), Math.cos(view.yaw) * Math.cos(view.pitch));
      cam.lookAt(cam.position.clone().add(dir));
      // camera shake near tornadoes
      const sh = clamp01(1 - this.nearTor / 200) * 0.01; cam.rotation.z += (Math.random() - 0.5) * sh; cam.rotation.x += (Math.random() - 0.5) * sh;
      if (this.vanModel) this.vanModel.visible = false;
      return;
    }
    if (this.vanModel) this.vanModel.visible = true;
    const yaw = v.h + view.orbit, dist = view.dist;
    const want = new THREE.Vector3(v.x - Math.sin(yaw) * dist, 4 + dist * 0.38, v.z - Math.cos(yaw) * dist);
    const look = new THREE.Vector3(v.x + Math.sin(v.h) * 8, 2.5, v.z + Math.cos(v.h) * 8);
    if (view.mode === 'overview') { want.set(v.x - Math.sin(yaw) * 140, 160, v.z - Math.cos(yaw) * 140); look.set(v.x, 0, v.z); }
    const k = Math.min(1, dt * 4);
    this.camPos.lerp(want, k); this.camLook.lerp(look, k);
    if (this.camPos.distanceTo(want) > 300) { this.camPos.copy(want); this.camLook.copy(look); }
    cam.position.copy(this.camPos);
    const sh = clamp01(1 - this.nearTor / 150) * 0.6; cam.position.x += (Math.random() - 0.5) * sh; cam.position.y += (Math.random() - 0.5) * sh;
    cam.lookAt(this.camLook);
  }
  render() { this.renderer.render(this.scene, this.camera); }
  // screen-space helpers for aiming
  angleTo(x, y, z) {
    const cam = this.camera, dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    const to = new THREE.Vector3(x, y, z).sub(cam.position).normalize();
    return Math.acos(Math.max(-1, Math.min(1, dir.dot(to))));
  }
  project(x, y, z) { const p = new THREE.Vector3(x, y, z).project(this.camera); return { x: (p.x + 1) / 2, y: (1 - p.y) / 2, behind: p.z > 1 }; }
  groundAt(nx, ny) { // normalized device coords -> ground point
    const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(nx * 2 - 1, -(ny * 2 - 1)), this.camera);
    const t = -rc.ray.origin.y / rc.ray.direction.y; if (!(t > 0)) return null;
    return { x: rc.ray.origin.x + rc.ray.direction.x * t, z: rc.ray.origin.z + rc.ray.direction.z * t };
  }
  snapshotImage(w = 224, h = 126) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d');
    const src = this.renderer.domElement, sw = src.width, sh = src.height, aspect = w / h;
    let cw = sw, ch = sw / aspect; if (ch > sh) { ch = sh; cw = sh * aspect; }
    c.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
    return cv.toDataURL('image/jpeg', 0.62);
  }

  // ---------- lobby / garage showroom ----------
  showroom(players, paint) {
    if (!this.show) {
      const G = this.show = new THREE.Group();
      const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshLambertMaterial({ color: 0x6b7f4e })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; G.add(floor);
      const gar = this.fit('garage', 22, 'xz'); gar.position.set(0, 0, -16); G.add(gar);
      for (let k = 0; k < 8; k++) { const t = this.fit(k % 2 ? 'tree0' : 'tree1', 8 + k % 3 * 2, 'y'); const a = k / 8 * Math.PI * 2; t.position.set(Math.cos(a) * 30, 0, Math.sin(a) * 30 - 4); G.add(t); }
      this.showVan = new THREE.Group(); G.add(this.showVan);
      this.crewGroup = new THREE.Group(); G.add(this.crewGroup);
      const far = this.makeStorm({ id: 999, name: '', r: 260, w: 0, hail: 0, x: 0, z: 0, vx: 1, vz: 0, tor: { on: true, x: 0, z: 0, ef: 2, r: 20, pre: 1 } });
      this.dyn.remove(far.g); far.g.position.set(-500, 0, -700); G.add(far.g); this.showStorm = far;
      this.showRoot = new THREE.Scene(); this.showRoot.add(G);
      this.showRoot.add(new THREE.HemisphereLight(0xdfefff, 0x4a5a3a, 1.2));
      const sun = new THREE.DirectionalLight(0xfff1d6, 2); sun.position.set(30, 60, 40); sun.castShadow = true; sun.shadow.camera.left = -40; sun.shadow.camera.right = 40; sun.shadow.camera.top = 40; sun.shadow.camera.bottom = -40; this.showRoot.add(sun);
      this.showRoot.background = new THREE.Color(0x6f8aa3); this.showRoot.fog = new THREE.Fog(0x6f8aa3, 200, 1600);
      this.showPaint = null; this.showCrewKey = '';
    }
    if (this.showPaint !== paint) { this.showPaint = paint; this.showVan.clear(); this.showVan.add(this.fit('van_' + paint, 7, 'z')); }
    const key = players.map(p => p.id + p.color + p.name).join('|');
    if (key !== this.showCrewKey) {
      this.showCrewKey = key; this.crewGroup.clear();
      players.forEach((p, i) => {
        const c = this.fit('character', 2.6, 'y'); const a = -0.9 + i * 0.45; c.position.set(Math.sin(a) * 8.5, 0, Math.cos(a) * 8.5); c.rotation.y = a + Math.PI;
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.2, 24), new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; c.add(ring);
        const l = this.label(p.name, p.color); l.position.y = 4; l.scale.set(6, 1.15, 1); c.add(l);
        this.crewGroup.add(c);
      });
    }
  }
  renderShowroom(dt) {
    this.time += dt; const cam = this.camera;
    const a = this.time * 0.12; cam.position.set(Math.sin(a) * 19, 7, Math.cos(a) * 19); cam.lookAt(0, 1.5, 0);
    if (cam.fov !== 55) { cam.fov = 55; cam.updateProjectionMatrix(); }
    this.showVan.rotation.y = this.time * 0.25;
    this.updateStorm(this.showStorm, { id: 999, x: -500, z: -700, r: 260, vx: 1, vz: 0, hail: 0, tor: { on: true, x: -500 + Math.sin(this.time * 0.2) * 30, z: -700, ef: 2, r: 20, pre: 1 } }, dt);
    this.showStorm.g.position.set(-500, 0, -700);
    this.renderer.render(this.showRoot, cam);
  }
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function mulberry(seed) { let a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
