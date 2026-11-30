// Stormline chase truck v2, built in code: sculpted body panels, a full chase rig, gear in the bed and a cab interior.
// Root axes: +z forward, +y up, +x left (driver sits at +x). Root origin is the physics centre of mass.
// Everything below is modelled in a "body" frame whose y is height above the ground (body.y = -1.07 in root).
import * as THREE from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';

const GROUND = -1.07;                     // ground under the truck at rest, in root coordinates
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function mesh(geo, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; }
function box(w, h, d, mat, x = 0, y = 0, z = 0) { return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z); }
function rounded(w, h, d, r, mat, x = 0, y = 0, z = 0) {
  const s = new THREE.Shape(); const X = -w / 2 + r, Y = -h / 2 + r, W = w - 2 * r, H = h - 2 * r;
  s.moveTo(X, Y - r); s.lineTo(X + W, Y - r); s.quadraticCurveTo(X + W + r, Y - r, X + W + r, Y); s.lineTo(X + W + r, Y + H); s.quadraticCurveTo(X + W + r, Y + H + r, X + W, Y + H + r);
  s.lineTo(X, Y + H + r); s.quadraticCurveTo(X - r, Y + H + r, X - r, Y + H); s.lineTo(X - r, Y); s.quadraticCurveTo(X - r, Y - r, X, Y - r);
  const b = Math.min(r, d / 3); const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.7, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -(d - 2 * b) / 2); return mesh(g, mat, x, y, z);
}
function rod(a, b, r, mat, seg = 10) {
  const d = new THREE.Vector3().subVectors(b, a); const m = mesh(new THREE.CylinderGeometry(r, r, d.length(), seg), mat);
  m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(V3(0, 1, 0), d.normalize()); return m;
}
// a side profile (shape in z, h) extruded across the truck's width and centred on x = cx
function profile(shape, width, mat, bevel = 0.05, cx = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 18 });
  g.translate(0, 0, -width / 2); g.rotateY(-Math.PI / 2); g.computeVertexNormals();
  return mesh(g, mat, cx, 0, 0);
}
// dirt: darker, browner paint toward the bottom of each panel, in splotches
function mud(geo) {
  const p = geo.attributes.position, n = p.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const splotch = 0.5 + 0.5 * Math.sin(z * 7.1 + x * 3.3) * Math.sin(z * 2.3 - y * 9.0);
    const t = THREE.MathUtils.smoothstep(y, 0.5, 1.05 + 0.18 * splotch);
    col[i * 3] = 0.46 + 0.54 * t; col[i * 3 + 1] = 0.37 + 0.63 * t; col[i * 3 + 2] = 0.27 + 0.73 * t;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); return geo;
}
// merge every static mesh under a group into one mesh per material (fewer draw calls)
function bake(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(), buckets = new Map(), done = [];
  group.traverse(o => {
    if (!o.isMesh || o.userData.keep) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const n = g.attributes.position.count;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (o.material.vertexColors) { if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); }
    else if (g.attributes.color) g.deleteAttribute('color');
    g.morphAttributes = {}; g.clearGroups();
    if (o.material.userData.mud) mud(g);
    const key = o.material.uuid; if (!buckets.has(key)) buckets.set(key, { mat: o.material, list: [], shadow: o.castShadow }); buckets.get(key).list.push(g); done.push(o);
  });
  done.forEach(o => o.parent.remove(o));
  for (const { mat, list, shadow } of buckets.values()) {
    const g = mergeGeometries(list, false); if (!g) continue;
    const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = true; group.add(m);
  }
}

// ---------- painted decals ----------
function sideDecal() {
  return canvasTex(1024, 256, (c, W, H) => {
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(20,20,22,0.92)'; c.beginPath(); c.moveTo(0, H * 0.62); c.lineTo(W, H * 0.5); c.lineTo(W, H * 0.6); c.lineTo(0, H * 0.74); c.fill();
    c.fillStyle = '#f2ede2'; c.beginPath(); c.moveTo(0, H * 0.77); c.lineTo(W, H * 0.63); c.lineTo(W, H * 0.66); c.lineTo(0, H * 0.81); c.fill();
    c.font = '900 italic 112px "Arial Black", Impact, sans-serif'; c.textBaseline = 'alphabetic';
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillText('STORMLINE', 34, 118); c.fillStyle = '#f7f3ea'; c.fillText('STORMLINE', 28, 112);
    c.fillStyle = '#ffd23a'; c.beginPath(); const bx = 690, by = 18; c.moveTo(bx + 40, by); c.lineTo(bx + 8, by + 58); c.lineTo(bx + 30, by + 58); c.lineTo(bx + 12, by + 104); c.lineTo(bx + 62, by + 40); c.lineTo(bx + 38, by + 40); c.lineTo(bx + 56, by); c.fill();
    c.font = '600 34px "Arial Narrow", Arial, sans-serif'; c.fillStyle = '#1a1a1c'; c.fillText('SEVERE WEATHER RESEARCH  ·  CHASE UNIT 01', 32, 236);
  });
}
function crossTex(bg = '#f1f1ec') {
  return canvasTex(256, 256, (c, W, H) => { c.fillStyle = bg; c.fillRect(0, 0, W, H); c.fillStyle = '#d0242a'; c.fillRect(W * 0.38, H * 0.16, W * 0.24, H * 0.68); c.fillRect(W * 0.16, H * 0.38, W * 0.68, H * 0.24); c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 10; c.strokeRect(5, 5, W - 10, H - 10); });
}
function plateTex() {
  return canvasTex(512, 256, (c, W, H) => { c.fillStyle = '#efeadb'; c.fillRect(0, 0, W, H); c.strokeStyle = '#2a3a6a'; c.lineWidth = 14; c.strokeRect(10, 10, W - 20, H - 20); c.fillStyle = '#2a3a6a'; c.font = '600 34px Arial'; c.textAlign = 'center'; c.fillText('PLAINS STATE', W / 2, 62); c.font = '800 112px "Arial Narrow", Arial'; c.fillText('STRM-01', W / 2, 196); });
}
function treadTex() { // bump-ish dark rubber with a grain, used as a colour map
  return canvasTex(256, 64, (c, W, H) => { c.fillStyle = '#1a1a1a'; c.fillRect(0, 0, W, H); for (let i = 0; i < 400; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; c.fillRect(Math.random() * W, Math.random() * H, 2, 2); } });
}
function plateMetal() { // diamond plate for steps and bumper
  return canvasTex(256, 256, (c, W, H) => { c.fillStyle = '#7d8187'; c.fillRect(0, 0, W, H); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { c.save(); c.translate(x * 16 + (y % 2) * 8 + 8, y * 16 + 8); c.rotate((x + y) % 2 ? 0.8 : -0.8); c.fillStyle = '#a9adb3'; c.fillRect(-6, -1.5, 12, 3); c.fillStyle = '#5c6066'; c.fillRect(-6, 1.5, 12, 1.2); c.restore(); } });
}

export function buildTruck(paintHex = 0xd8622a) {
  const root = new THREE.Group();
  const body = new THREE.Group(); body.position.y = GROUND; root.add(body);
  const ext = new THREE.Group(); body.add(ext);            // static outside parts (baked)
  const shell = new THREE.Group(); body.add(shell);        // cab outside, hidden when you sit inside (baked)
  const interior = new THREE.Group(); body.add(interior);  // cab inside
  const intStatic = new THREE.Group(); interior.add(intStatic);
  const gearG = new THREE.Group(); body.add(gearG);

  // ---------- materials ----------
  const paint = new THREE.MeshPhysicalMaterial({ color: paintHex, metalness: 0.3, roughness: 0.42, clearcoat: 0.85, clearcoatRoughness: 0.22, vertexColors: true }); paint.userData.mud = true;
  const black = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.7, metalness: 0.15 });
  const satin = new THREE.MeshStandardMaterial({ color: 0x25272b, roughness: 0.5, metalness: 0.4 });
  const flareM = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.92 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1, roughness: 0.16 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d9198, metalness: 0.8, roughness: 0.38, map: plateMetal() });
  const glassOut = new THREE.MeshPhysicalMaterial({ color: 0x10171e, metalness: 0.1, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03, reflectivity: 0.9 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe9e8e2, roughness: 0.45 });
  const lampW = new THREE.MeshStandardMaterial({ color: 0xfff7e6, emissive: 0xfff0cc, emissiveIntensity: 1.4, roughness: 0.15 });
  const lampA = new THREE.MeshStandardMaterial({ color: 0xffb02e, emissive: 0xff8c00, emissiveIntensity: 0.9, roughness: 0.25 });
  const tailM = new THREE.MeshStandardMaterial({ color: 0x8a0e0e, emissive: 0xff1a0a, emissiveIntensity: 0.35, roughness: 0.25 });
  const redM = new THREE.MeshStandardMaterial({ color: 0xc0272b, roughness: 0.5 });
  const orangeM = new THREE.MeshStandardMaterial({ color: 0xf07a1c, roughness: 0.45, metalness: 0.1 });
  const yellowM = new THREE.MeshStandardMaterial({ color: 0xe8b62a, roughness: 0.7 });
  const oliveM = new THREE.MeshStandardMaterial({ color: 0x4b5536, roughness: 0.65, metalness: 0.2 });
  const tyreM = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.95, map: treadTex(), side: THREE.DoubleSide });
  const rimM = new THREE.MeshStandardMaterial({ color: 0x2d3034, metalness: 0.75, roughness: 0.35, side: THREE.DoubleSide });
  // inside: slightly emissive so the cab never goes pitch black under the storm
  const dashM = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.88, emissive: 0x0b0c0d });
  const trimIn = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.8, emissive: 0x0d0e10 });
  const seatM = new THREE.MeshStandardMaterial({ color: 0x47403a, roughness: 0.95, emissive: 0x100e0c });
  const seatInsert = new THREE.MeshStandardMaterial({ color: 0x2f3336, roughness: 1, emissive: 0x0b0c0d });
  const linerM = new THREE.MeshStandardMaterial({ color: 0x9c978d, roughness: 0.95, emissive: 0x1a1917, side: THREE.DoubleSide });
  const paintIn = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.45, metalness: 0.25, emissive: 0x0d0805 });

  // ---------- body panels ----------
  // hood and front fenders, with the front wheel arch cut in
  const hoodS = new THREE.Shape(); hoodS.moveTo(1.0, 0.56); hoodS.lineTo(1.075, 0.56); hoodS.absarc(1.62, 0.43, 0.56, 2.907, 0.2346, true);
  hoodS.lineTo(2.62, 0.58); hoodS.quadraticCurveTo(2.74, 0.6, 2.74, 0.78); hoodS.lineTo(2.72, 1.02); hoodS.quadraticCurveTo(2.70, 1.12, 2.58, 1.14); hoodS.lineTo(1.12, 1.24); hoodS.lineTo(1.0, 1.245); hoodS.lineTo(1.0, 0.56);
  const hood = profile(hoodS, 1.84, paint); mud(hood.geometry); ext.add(hood);
  ext.add(rounded(0.92, 0.05, 1.25, 0.02, paint, 0, 1.21, 1.86)); ext.children.at(-1).rotation.x = 0.068; mud(ext.children.at(-1).geometry); // power bulge
  // cab lower (doors) is part of the shell so it never blocks the view from the seat
  const cabS = new THREE.Shape(); cabS.moveTo(-0.84, 0.56); cabS.lineTo(0.98, 0.56); cabS.lineTo(0.98, 1.245); cabS.lineTo(-0.84, 1.25); cabS.lineTo(-0.84, 0.56);
  const cabLow = profile(cabS, 1.84, paint); mud(cabLow.geometry); shell.add(cabLow);
  // greenhouse: tinted glass volume, painted roof and pillars on top
  const glS = new THREE.Shape(); glS.moveTo(-0.80, 1.22); glS.lineTo(1.04, 1.22); glS.lineTo(0.38, 1.90); glS.lineTo(-0.78, 1.92); glS.lineTo(-0.80, 1.22);
  shell.add(profile(glS, 1.62, glassOut, 0.06));
  const roofS = new THREE.Shape(); roofS.moveTo(0.46, 1.89); roofS.lineTo(0.33, 1.99); roofS.lineTo(-0.80, 2.01); roofS.lineTo(-0.86, 1.89); roofS.lineTo(0.46, 1.89);
  const roof = profile(roofS, 1.68, paint, 0.04); mud(roof.geometry); shell.add(roof);
  for (const s of [1, -1]) {
    const a = rod(V3(s * 0.86, 1.24, 1.07), V3(s * 0.84, 1.92, 0.36), 0.045, paint); mud(a.geometry); shell.add(a);
    const b = box(0.09, 0.7, 0.14, paint, s * 0.86, 1.57, -0.80); mud(b.geometry); shell.add(b);
    shell.add(box(0.012, 0.66, 0.012, black, s * 0.972, 0.9, 0.975));   // door shut lines
    shell.add(box(0.012, 0.66, 0.012, black, s * 0.972, 0.9, -0.83));
    shell.add(box(0.012, 0.012, 1.8, black, s * 0.972, 0.575, 0.07));
    shell.add(rounded(0.03, 0.05, 0.2, 0.01, chrome, s * 0.975, 1.13, -0.62)); // handle
    shell.add(box(0.02, 0.62, 0.03, black, s * 0.87, 1.56, 0.25));       // door frame trim on the glass
  }
  // door decals (shell) and bed decals (ext)
  const decal = sideDecal(); const decalM = new THREE.MeshStandardMaterial({ map: decal, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const s of [1, -1]) {
    const d = mesh(new THREE.PlaneGeometry(1.75, 0.44), decalM, s * 0.978, 0.86, 0.07); d.rotation.y = s * Math.PI / 2; d.castShadow = false; d.userData.keep = true; shell.add(d);
  }
  // bed: sides with the rear arch, floor, front wall, tailgate, rail caps
  const bedS = new THREE.Shape(); bedS.moveTo(-2.62, 0.58); bedS.lineTo(-2.095, 0.56); bedS.absarc(-1.55, 0.43, 0.56, 2.907, 0.2346, true); bedS.lineTo(-0.92, 0.56); bedS.lineTo(-0.92, 1.3); bedS.lineTo(-2.62, 1.3); bedS.lineTo(-2.62, 0.58);
  for (const s of [1, -1]) { const side = profile(bedS, 0.06, paint, 0.03, s * 0.91); mud(side.geometry); ext.add(side); ext.add(box(0.15, 0.04, 1.72, black, s * 0.9, 1.33, -1.77)); }
  ext.add(box(1.76, 0.06, 1.64, black, 0, 0.86, -1.76));
  for (let i = 0; i < 6; i++) ext.add(box(0.05, 0.02, 1.6, satin, -0.75 + i * 0.3, 0.9, -1.76)); // bed liner ribs
  { const w = box(1.8, 0.74, 0.07, paint, 0, 0.93, -0.94); mud(w.geometry); ext.add(w); ext.add(box(1.84, 0.04, 0.12, black, 0, 1.32, -0.94)); }
  { const g = rounded(1.84, 0.7, 0.08, 0.03, paint, 0, 0.95, -2.62); mud(g.geometry); ext.add(g); ext.add(box(1.86, 0.04, 0.12, black, 0, 1.32, -2.62)); ext.add(rounded(0.22, 0.06, 0.03, 0.01, black, 0, 1.18, -2.665)); }
  { const t = mesh(new THREE.PlaneGeometry(1.5, 0.38), decalM, 0, 0.92, -2.668); t.rotation.y = Math.PI; t.castShadow = false; t.userData.keep = true; ext.add(t); }
  for (const s of [1, -1]) { const d = mesh(new THREE.PlaneGeometry(1.45, 0.36), decalM, s * 0.975, 0.98, -1.85); d.rotation.y = s * Math.PI / 2; d.castShadow = false; d.userData.keep = true; ext.add(d); }
  // fender flares
  for (const [z] of [[1.62], [-1.55]]) for (const s of [1, -1]) {
    const f = mesh(new THREE.TorusGeometry(0.6, 0.05, 6, 22, Math.PI + 0.47), flareM, s * 0.96, 0.43, z); f.rotation.set(0, Math.PI / 2, -0.2346); f.scale.set(1, 1, 2.4); ext.add(f);
  }
  // front end: grille, lamps, bumper, bull bar, skid plate, tow hooks
  ext.add(rounded(1.34, 0.44, 0.08, 0.04, chrome, 0, 0.88, 2.77));
  ext.add(box(1.22, 0.34, 0.06, black, 0, 0.88, 2.79));
  for (let i = 0; i < 4; i++) ext.add(box(1.18, 0.03, 0.03, satin, 0, 0.76 + i * 0.08, 2.82));
  { const badge = rounded(0.24, 0.07, 0.02, 0.02, chrome, 0, 0.88, 2.83); ext.add(badge); }
  for (const s of [1, -1]) {
    ext.add(rounded(0.34, 0.2, 0.08, 0.03, black, s * 0.72, 0.93, 2.75));
    const lens = rounded(0.27, 0.13, 0.03, 0.03, lampW, s * 0.72, 0.93, 2.795); lens.castShadow = false; ext.add(lens);
    ext.add(box(0.1, 0.04, 0.02, lampA, s * 0.72, 0.81, 2.79));
    ext.add(box(0.03, 0.12, 0.2, lampA, s * 0.975, 0.86, 2.55));         // side markers
  }
  ext.add(box(2.0, 0.24, 0.24, steel, 0, 0.6, 2.86));
  ext.add(box(1.5, 0.05, 0.6, black, 0, 0.47, 2.55));
  for (const s of [1, -1]) {
    ext.add(rod(V3(s * 0.46, 0.66, 2.98), V3(s * 0.46, 1.1, 2.93), 0.035, black));
    ext.add(rod(V3(s * 0.46, 1.0, 2.94), V3(s * 0.92, 0.7, 2.9), 0.03, black));
    const hk = mesh(new THREE.TorusGeometry(0.05, 0.016, 6, 12), redM, s * 0.62, 0.5, 2.98); hk.rotation.y = Math.PI / 2; ext.add(hk);
    ext.add(rounded(0.13, 0.13, 0.07, 0.04, black, s * 0.25, 0.83, 3.0));
    const fl = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16).rotateX(Math.PI / 2), lampW, s * 0.25, 0.83, 3.04); fl.castShadow = false; ext.add(fl);
  }
  ext.add(rod(V3(-0.46, 1.1, 2.93), V3(0.46, 1.1, 2.93), 0.035, black));
  ext.add(rod(V3(-0.46, 0.88, 2.95), V3(0.46, 0.88, 2.95), 0.03, black));
  // rear: tail lamps, bumper with step, plate, hitch
  for (const s of [1, -1]) { const t = box(0.1, 0.32, 0.05, tailM, s * 0.9, 1.08, -2.665); t.castShadow = false; ext.add(t); ext.add(box(0.1, 0.06, 0.05, white, s * 0.9, 0.89, -2.665)); }
  ext.add(box(1.96, 0.18, 0.22, steel, 0, 0.58, -2.74));
  ext.add(box(0.34, 0.03, 0.2, steel, 0, 0.68, -2.76));
  { const p = mesh(new THREE.PlaneGeometry(0.3, 0.15), new THREE.MeshStandardMaterial({ map: plateTex(), roughness: 0.5 }), 0, 0.73, -2.856); p.rotation.y = Math.PI; p.castShadow = false; p.userData.keep = true; ext.add(p); }
  ext.add(box(0.07, 0.07, 0.25, black, 0, 0.5, -2.86));
  // sides: running boards, mirrors, fuel door
  for (const s of [1, -1]) {
    ext.add(box(0.2, 0.04, 1.72, steel, s * 1.03, 0.5, 0.08));
    ext.add(box(0.12, 0.08, 0.06, black, s * 0.96, 0.53, 0.65)); ext.add(box(0.12, 0.08, 0.06, black, s * 0.96, 0.53, -0.5));
    ext.add(rod(V3(s * 0.96, 1.29, 0.92), V3(s * 1.17, 1.36, 0.88), 0.022, black));
    ext.add(rounded(0.09, 0.3, 0.2, 0.03, black, s * 1.23, 1.38, 0.88));
    const mf = mesh(new THREE.PlaneGeometry(0.17, 0.26), new THREE.MeshStandardMaterial({ color: 0xa5b6c4, metalness: 1, roughness: 0.04 }), s * 1.23, 1.38, 0.778); mf.rotation.y = Math.PI; mf.castShadow = false; ext.add(mf);
  }
  ext.add(box(0.02, 0.17, 0.17, paint, -0.972, 1.06, -2.15));
  // roof: light bar, satcom dome, antennas
  ext.add(rounded(1.36, 0.09, 0.16, 0.03, black, 0, 2.06, 0.3));
  for (let i = 0; i < 8; i++) { const l = box(0.13, 0.055, 0.02, i === 0 || i === 7 ? lampA : lampW, -0.56 + i * 0.16, 2.06, 0.385); l.castShadow = false; ext.add(l); }
  for (const s of [1, -1]) ext.add(box(0.05, 0.06, 0.12, black, s * 0.6, 2.02, 0.3));
  { const dm = mesh(new THREE.SphereGeometry(0.16, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), white, 0, 2.01, -0.45); ext.add(dm); ext.add(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 20), black, 0, 2.02, -0.45)); }
  for (const s of [1, -1]) { ext.add(rod(V3(s * 0.7, 2.0, -0.62), V3(s * 0.72, 3.15, -0.7), 0.006, black, 5)); ext.add(mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.05, 8), black, s * 0.7, 2.02, -0.62)); }

  // ---------- chase rig: roll bar, weather mast ----------
  const rig = new THREE.Group(); ext.add(rig);
  for (const s of [1, -1]) {
    rig.add(rod(V3(s * 0.88, 1.33, -1.0), V3(s * 0.8, 2.16, -1.02), 0.045, black));
    rig.add(rod(V3(s * 0.88, 1.33, -1.75), V3(s * 0.8, 2.08, -1.04), 0.035, black));
    rig.add(rounded(0.16, 0.14, 0.12, 0.05, black, s * 0.45, 2.27, -1.0));
    const sp = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 16).rotateX(Math.PI / 2), lampW, s * 0.45, 2.27, -0.93); sp.castShadow = false; rig.add(sp);
  }
  rig.add(rod(V3(-0.8, 2.16, -1.02), V3(0.8, 2.16, -1.02), 0.045, black));
  rig.add(rod(V3(0, 2.16, -1.02), V3(0, 3.05, -1.02), 0.025, satin));
  rig.add(rod(V3(-0.42, 2.92, -1.02), V3(0.42, 2.92, -1.02), 0.015, satin));
  for (let i = 0; i < 5; i++) rig.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.018, 14), white, 0.42, 2.82 + i * 0.035, -1.02)); // temperature shield
  rig.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 14), white, 0, 3.07, -1.02));                                   // gps puck base
  // anemometer (spins) on top, wind vane (turns) on the arm
  const anemo = new THREE.Group(); anemo.position.set(0, 3.12, -1.02); body.add(anemo);
  anemo.add(mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.08, 10), satin));
  for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3; const arm = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 6), satin); arm.rotation.z = Math.PI / 2; arm.rotation.y = a; arm.position.set(Math.cos(a) * 0.09, 0.03, -Math.sin(a) * 0.09); anemo.add(arm); const cup = mesh(new THREE.SphereGeometry(0.035, 10, 6, 0, Math.PI), white); cup.position.set(Math.cos(a) * 0.18, 0.03, -Math.sin(a) * 0.18); cup.rotation.y = a; anemo.add(cup); }
  const vane = new THREE.Group(); vane.position.set(-0.42, 2.96, -1.02); body.add(vane);
  vane.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 6), satin));
  vane.add(box(0.01, 0.01, 0.4, satin, 0, 0.05, 0)); vane.add(box(0.005, 0.1, 0.12, white, 0, 0.05, -0.18));
  vane.add(mesh(new THREE.ConeGeometry(0.025, 0.07, 8).rotateX(Math.PI / 2), redM, 0, 0.05, 0.22));

  // ---------- wheels ----------
  const lath = (pts, seg) => { const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg); g.rotateZ(-Math.PI / 2); return g; };
  const tyreG = lath([[0.27, -0.15], [0.36, -0.158], [0.395, -0.152], [0.412, -0.13], [0.418, -0.09], [0.418, 0.09], [0.412, 0.13], [0.395, 0.152], [0.36, 0.158], [0.27, 0.15]], 40);
  const treadParts = []; for (let i = 0; i < 30; i++) for (const side of [-1, 1]) { const g = new THREE.BoxGeometry(0.115, 0.045, 0.085); g.translate(side * 0.065 + (i % 2 ? 0.012 : -0.012) * side, 0.425, 0); g.rotateX(i / 30 * Math.PI * 2 + (side > 0 ? 0.1 : 0)); treadParts.push(g); }
  const treadG = mergeGeometries(treadParts);
  const barrelG = new THREE.CylinderGeometry(0.265, 0.265, 0.25, 28, 1, true).rotateZ(Math.PI / 2);
  const faceG = lath([[0.0, 0.11], [0.06, 0.11], [0.08, 0.1], [0.2, 0.09], [0.255, 0.1], [0.27, 0.13], [0.27, 0.1]], 28);
  const spokeParts = []; for (let k = 0; k < 6; k++) { const g = new THREE.BoxGeometry(0.03, 0.2, 0.055); g.translate(0.125, 0.13, 0); g.rotateX(k * Math.PI / 3); spokeParts.push(g); }
  const spokesG = mergeGeometries(spokeParts);
  const nutParts = []; for (let k = 0; k < 6; k++) { const g = new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6).rotateZ(Math.PI / 2); g.translate(0.13, 0.055, 0); g.rotateX(k * Math.PI / 3 + 0.5); nutParts.push(g); }
  const nutsG = mergeGeometries(nutParts);
  const capG = new THREE.CylinderGeometry(0.045, 0.05, 0.03, 16).rotateZ(Math.PI / 2);
  const wheels = [];
  [[0.86, 1.62], [-0.86, 1.62], [0.86, -1.55], [-0.86, -1.55]].forEach(([x, z], i) => {
    const pivot = new THREE.Group(); pivot.position.set(x, -0.64, z); root.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    const face = new THREE.Group(); if (x < 0) face.rotation.y = Math.PI; spin.add(face);
    face.add(mesh(tyreG, tyreM)); face.add(mesh(treadG, tyreM)); face.add(mesh(barrelG, rimM));
    face.add(mesh(faceG, rimM)); face.add(mesh(spokesG, chrome, 0.0, 0, 0)); face.add(mesh(nutsG, chrome, 0.05, 0, 0)); face.add(mesh(capG, chrome, 0.12, 0, 0));
    const cal = box(0.06, 0.16, 0.1, redM, -Math.sign(x) * 0.02, 0.12, -0.12); pivot.add(cal);
    wheels.push({ pivot, spin, front: i < 2, baseY: -0.78 });
  });

  // ---------- gear in the bed (each piece can be taken out) ----------
  const gear = { probes: [], jerry: [], medkit: null, cooler: null, spare: null, toolbox: null, tripod: null };
  const crossM = new THREE.MeshStandardMaterial({ map: crossTex(), roughness: 0.5 });
  { const g = new THREE.Group(); g.position.set(-0.5, 1.06, -1.26); gearG.add(g); g.add(rounded(0.5, 0.3, 0.32, 0.03, white)); const top = mesh(new THREE.PlaneGeometry(0.26, 0.26), crossM, 0, 0.155, 0); top.rotation.x = -Math.PI / 2; g.add(top); const sd = mesh(new THREE.PlaneGeometry(0.2, 0.2), crossM, 0.255, 0, 0); sd.rotation.y = Math.PI / 2; g.add(sd); g.add(box(0.14, 0.03, 0.03, black, 0, 0.17, 0)); g.add(box(0.52, 0.02, 0.06, yellowM, 0, 0.0, 0.17)); gear.medkit = g; }
  { const g = new THREE.Group(); g.position.set(0.5, 1.32, -1.15); gearG.add(g); const t = mesh(tyreG, tyreM); t.rotation.y = Math.PI / 2; g.add(t); const tr = mesh(treadG, tyreM); tr.rotation.y = Math.PI / 2; g.add(tr); const r = mesh(faceG, rimM); r.rotation.y = Math.PI / 2; g.add(r); g.add(box(0.03, 0.9, 0.03, yellowM, 0.0, 0, 0.17)); gear.spare = g; }
  const probeG = lath([[0, 0.0], [0.17, 0.0], [0.18, 0.02], [0.17, 0.05], [0.13, 0.1], [0.07, 0.13], [0, 0.14]], 24); probeG.rotateZ(Math.PI / 2); // dome, flat side down
  [-1.62, -2.0, -2.36].forEach(z => { const g = new THREE.Group(); g.position.set(-0.58, 0.9, z); gearG.add(g); g.add(mesh(probeG, orangeM)); g.add(mesh(new THREE.CylinderGeometry(0.182, 0.182, 0.025, 24), black, 0, 0.02, 0)); g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10), white, 0, 0.145, 0)); g.add(rod(V3(0.08, 0.1, 0), V3(0.08, 0.32, 0), 0.004, black, 4)); gear.probes.push(g); });
  [-2.2, -2.42].forEach((z, i) => { const g = new THREE.Group(); g.position.set(0.62, 1.15, z); gearG.add(g); g.add(rounded(0.16, 0.46, 0.34, 0.03, i ? redM : oliveM)); g.add(box(0.17, 0.02, 0.36, black, 0, 0.12, 0)); g.add(box(0.04, 0.06, 0.12, i ? redM : oliveM, 0, 0.26, 0.08)); g.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.05, 10), black, 0, 0.25, -0.1)); gear.jerry.push(g); });
  { const g = new THREE.Group(); g.position.set(0.45, 1.06, -1.75); gearG.add(g); g.add(rounded(0.5, 0.26, 0.34, 0.04, new THREE.MeshStandardMaterial({ color: 0x2f6fa8, roughness: 0.5 }))); g.add(rounded(0.52, 0.06, 0.36, 0.03, white, 0, 0.15, 0)); g.add(box(0.2, 0.03, 0.04, black, 0, 0.19, 0)); gear.cooler = g; }
  { const g = new THREE.Group(); g.position.set(0.0, 0.98, -1.6); gearG.add(g); const c = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.9, 14), black); c.rotation.x = Math.PI / 2; g.add(c); g.add(box(0.16, 0.02, 0.05, yellowM, 0, 0.0, 0.25)); g.add(box(0.16, 0.02, 0.05, yellowM, 0, 0.0, -0.25)); gear.tripod = g; }
  { const g = new THREE.Group(); g.position.set(0.18, 0.95, -2.36); gearG.add(g); const r = mesh(new THREE.TorusGeometry(0.15, 0.035, 8, 22), yellowM); r.rotation.x = Math.PI / 2; g.add(r); const r2 = mesh(new THREE.TorusGeometry(0.13, 0.03, 8, 22), yellowM, 0, 0.05, 0); r2.rotation.x = Math.PI / 2; g.add(r2); }
  { const g = new THREE.Group(); g.position.set(-0.12, 1.02, -2.05); gearG.add(g); g.add(rounded(0.32, 0.2, 0.22, 0.02, redM)); g.add(box(0.2, 0.03, 0.03, black, 0, 0.12, 0)); gear.toolbox = g; }
  gearG.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  // ---------- cab interior ----------
  // floor, door cards, back wall with the rear window, roof liner, pillars
  intStatic.add(box(1.76, 0.05, 1.8, new THREE.MeshStandardMaterial({ color: 0x1f2022, roughness: 1, emissive: 0x060606 }), 0, 0.58, 0.08));
  for (const s of [1, -1]) {
    intStatic.add(box(0.07, 0.66, 1.8, trimIn, s * 0.9, 0.9, 0.07));
    intStatic.add(box(0.1, 0.05, 1.8, paintIn, s * 0.9, 1.245, 0.07));
    intStatic.add(rounded(0.1, 0.07, 0.55, 0.03, seatM, s * 0.84, 1.06, -0.15));        // armrest
    intStatic.add(rounded(0.03, 0.05, 0.16, 0.015, chrome, s * 0.86, 1.15, 0.32));       // door pull
    intStatic.add(box(0.04, 0.28, 0.5, dashM, s * 0.875, 0.78, 0.45));                    // map pocket
    intStatic.add(rod(V3(s * 0.85, 1.24, 1.03), V3(s * 0.83, 1.9, 0.38), 0.05, linerM));
    intStatic.add(box(0.1, 0.68, 0.14, linerM, s * 0.84, 1.58, -0.79));
  }
  intStatic.add(box(1.76, 0.74, 0.06, trimIn, 0, 0.95, -0.81));
  intStatic.add(box(0.34, 0.52, 0.06, linerM, 0.72, 1.58, -0.81)); intStatic.add(box(0.34, 0.52, 0.06, linerM, -0.72, 1.58, -0.81));
  intStatic.add(box(1.76, 0.1, 0.06, linerM, 0, 1.88, -0.81));
  intStatic.add(box(1.72, 0.04, 1.22, linerM, 0, 1.93, -0.22));
  intStatic.add(rod(V3(-0.84, 1.9, 0.38), V3(0.84, 1.9, 0.38), 0.04, linerM));
  for (const s of [1, -1]) { const v = rounded(0.4, 0.03, 0.22, 0.01, linerM, s * 0.42, 1.89, 0.26); v.rotation.x = 0.15; intStatic.add(v); } // sun visors
  // dashboard: one sculpted profile across the cab, a brow over the gauges, vents, glove box, radio
  const dS = new THREE.Shape(); dS.moveTo(0.98, 0.7); dS.lineTo(1.04, 1.21); dS.lineTo(0.66, 1.27); dS.quadraticCurveTo(0.5, 1.29, 0.46, 1.2); dS.lineTo(0.42, 0.98); dS.lineTo(0.55, 0.7); dS.lineTo(0.98, 0.7);
  intStatic.add(profile(dS, 1.72, dashM, 0.02));
  for (const x of [0.78, 0.12, -0.12, -0.78]) { intStatic.add(rounded(0.15, 0.07, 0.03, 0.02, trimIn, x, 1.17, 0.47)); for (let k = 0; k < 3; k++) intStatic.add(box(0.13, 0.008, 0.01, black, x, 1.15 + k * 0.02, 0.455)); }
  intStatic.add(rounded(0.5, 0.18, 0.04, 0.03, trimIn, -0.48, 1.03, 0.47));               // glove box
  intStatic.add(rounded(0.3, 0.2, 0.04, 0.02, trimIn, 0, 1.0, 0.45));                     // centre stack
  { const rad = box(0.22, 0.05, 0.01, new THREE.MeshBasicMaterial({ color: 0x86e3be }), 0, 1.05, 0.428); rad.castShadow = false; intStatic.add(rad); }
  for (let k = 0; k < 4; k++) intStatic.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.02, 10).rotateX(Math.PI / 2), chrome, -0.075 + k * 0.05, 0.96, 0.43));
  // CB radio under the dash with its mic on a cord
  intStatic.add(box(0.2, 0.06, 0.16, black, -0.16, 0.86, 0.48)); intStatic.add(box(0.12, 0.02, 0.005, new THREE.MeshBasicMaterial({ color: 0xff5a2a }), -0.16, 0.86, 0.399));
  intStatic.add(rounded(0.05, 0.08, 0.03, 0.015, black, -0.3, 0.92, 0.42));
  // centre console, cup of coffee, fire extinguisher, first-aid pouch on the back wall
  intStatic.add(rounded(0.3, 0.3, 0.7, 0.04, trimIn, 0, 0.76, -0.12));
  intStatic.add(mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.12, 14), white, 0.06, 0.96, 0.08)); intStatic.add(mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.015, 14), black, 0.06, 1.025, 0.08));
  intStatic.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.36, 14), redM, -0.62, 0.8, 0.32)); intStatic.add(box(0.06, 0.05, 0.08, black, -0.62, 1.0, 0.32));
  { const pouch = new THREE.Group(); pouch.position.set(0, 1.18, -0.75); intStatic.add(pouch); pouch.add(rounded(0.34, 0.24, 0.1, 0.04, redM)); const c = mesh(new THREE.PlaneGeometry(0.12, 0.12), new THREE.MeshStandardMaterial({ map: crossTex('#c0272b'), roughness: 0.6 }), 0, 0, 0.051); pouch.add(c); }
  // seats
  for (const s of [1, -1]) {
    const x = s * 0.42;
    intStatic.add(rounded(0.54, 0.15, 0.56, 0.06, seatM, x, 0.95, -0.3));
    intStatic.add(rounded(0.3, 0.02, 0.44, 0.01, seatInsert, x, 1.03, -0.28));
    const back = rounded(0.52, 0.7, 0.15, 0.07, seatM, x, 1.38, -0.65); back.rotation.x = -0.13; intStatic.add(back);
    const hr = rounded(0.28, 0.17, 0.11, 0.05, seatM, x, 1.81, -0.71); intStatic.add(hr);
    intStatic.add(rod(V3(x - 0.07, 1.7, -0.69), V3(x - 0.07, 1.74, -0.7), 0.008, chrome)); intStatic.add(rod(V3(x + 0.07, 1.7, -0.69), V3(x + 0.07, 1.74, -0.7), 0.008, chrome));
    intStatic.add(rod(V3(x + s * 0.24, 1.72, -0.66), V3(x - s * 0.18, 1.0, -0.2), 0.012, black, 4)); // seat belt
  }
  // rear-view mirror with an air freshener
  intStatic.add(rod(V3(0, 1.92, 0.36), V3(0, 1.82, 0.38), 0.01, black));
  intStatic.add(rounded(0.26, 0.07, 0.03, 0.02, black, 0, 1.79, 0.38));
  { const mf = mesh(new THREE.PlaneGeometry(0.24, 0.055), new THREE.MeshStandardMaterial({ color: 0x8ea2b3, metalness: 1, roughness: 0.06 }), 0, 1.79, 0.363); mf.rotation.y = Math.PI; intStatic.add(mf); }
  const fresh = box(0.05, 0.08, 0.005, new THREE.MeshStandardMaterial({ color: 0x3aa35b, roughness: 0.8, emissive: 0x0a2010 }), 0, 1.63, 0.38); fresh.userData.keep = true; interior.add(fresh);
  { const clip = box(0.22, 0.01, 0.3, new THREE.MeshStandardMaterial({ color: 0xd9d4c4, roughness: 0.9, emissive: 0x2a2924 }), -0.55, 1.28, 0.75); clip.rotation.x = -0.14; intStatic.add(clip); }

  // driver's eye (body frame); the gauges, wheel and radar all face it
  const eyeB = V3(0.42, 1.70, -0.30), eyeW = V3(0.42, 1.70 + GROUND, -0.30); // lookAt works in world space (root sits at the origin while building)
  // gauge cluster: a curved cowl over two lit dials, recessed into the dash
  const gCanvas = document.createElement('canvas'); gCanvas.width = 512; gCanvas.height = 192;
  const gTex = new THREE.CanvasTexture(gCanvas); gTex.colorSpace = THREE.SRGBColorSpace; gTex.anisotropy = 8;
  const softM = new THREE.MeshStandardMaterial({ color: 0x232528, roughness: 0.95, side: THREE.DoubleSide });
  { const cowl = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.2, 40, 1, true, -1.05, 2.1).rotateX(Math.PI / 2), softM); cowl.position.set(0.42, 1.17, 0.56); intStatic.add(cowl);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.012, 8, 40, 2.1), trimIn); lip.rotation.z = Math.PI / 2 - 1.05; lip.position.set(0.42, 1.17, 0.46); intStatic.add(lip);
    const back = new THREE.Mesh(new THREE.CircleGeometry(0.27, 40, Math.PI / 2 - 1.05, 2.1), softM); back.position.set(0.42, 1.17, 0.655); back.rotation.y = Math.PI; intStatic.add(back); }
  const gauges = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.165), new THREE.MeshBasicMaterial({ map: gTex, toneMapped: false })); gauges.position.set(0.42, 1.285, 0.56); gauges.lookAt(eyeB); gauges.userData.keep = true; interior.add(gauges);
  { const glow = new THREE.PointLight(0xffb070, 0.25, 0.6, 2); glow.position.set(0.42, 1.3, 0.45); interior.add(glow); }
  // steering wheel: leather rim with stitching, three brushed spokes, padded hub, column with stalks
  const leather = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#2b2b2d'; x.fillRect(0, 0, 256, 32);
    for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.06})`; x.fillRect(Math.random() * 256, Math.random() * 32, 2, 1); }
    x.strokeStyle = '#7a6c5c'; x.lineWidth = 1.5; x.setLineDash([4, 3]); for (const y of [4, 28]) { x.beginPath(); x.moveTo(0, y); x.lineTo(256, y); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(24, 1); return t; })();
  const wheelRimM = new THREE.MeshStandardMaterial({ color: 0xffffff, map: leather, roughness: 0.62, emissive: 0x0a0a0a });
  const spokeM = new THREE.MeshStandardMaterial({ color: 0x8c9096, metalness: 0.85, roughness: 0.35 });
  const wheelG = new THREE.Group(); wheelG.position.set(0.42, 1.29, 0.12); wheelG.lookAt(eyeB); interior.add(wheelG);
  const steer = new THREE.Group(); wheelG.add(steer);
  steer.add(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.026, 14, 64), wheelRimM));
  for (const a of [Math.PI * 0.18, Math.PI * 0.82]) { const g = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.03, 10, 10, 0.32), wheelRimM); g.rotation.z = a - 0.16; steer.add(g); } // thumb grips
  for (const a of [0, Math.PI, -Math.PI / 2]) { const sp = box(0.14, 0.04, 0.018, spokeM); sp.rotation.z = a; sp.position.set(Math.cos(a) * 0.105, Math.sin(a) * 0.105, -0.012); steer.add(sp); }
  steer.add(rounded(0.13, 0.1, 0.045, 0.035, softM, 0, -0.005, -0.008));
  { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.004, 6, 28), spokeM); ring.position.z = 0.016; steer.add(ring);
    const logo = new THREE.Mesh(new THREE.CircleGeometry(0.04, 28), new THREE.MeshBasicMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#1b1c1e'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#e8a23a'; x.font = '900 34px Arial Black, Impact'; x.textAlign = 'center'; x.fillText('S', 32, 45); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })() }));
    logo.position.z = 0.016; steer.add(logo); }
  steer.traverse(o => { if (o.isMesh) o.userData.keep = true; });
  { const col = new THREE.Group(); col.position.copy(wheelG.position); col.quaternion.copy(wheelG.quaternion); interior.add(col);
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.3, 16).rotateX(Math.PI / 2), softM); shroud.position.z = -0.17; col.add(shroud);
    for (const sd of [1, -1]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 8).rotateZ(Math.PI / 2), trimIn); st.position.set(sd * 0.1, 0.02, -0.07); st.rotation.y = sd * 0.25; col.add(st); const tip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), trimIn); tip.position.set(sd * 0.165, 0.02, -0.055); col.add(tip); }
    col.traverse(o => { if (o.isMesh) o.userData.keep = true; }); }
  // radar tablet in a rugged case on a ball-joint mount
  const rCanvas = document.createElement('canvas'); rCanvas.width = 512; rCanvas.height = 320;
  const rTex = new THREE.CanvasTexture(rCanvas); rTex.colorSpace = THREE.SRGBColorSpace; rTex.anisotropy = 8;
  const tabPos = V3(0.02, 1.43, 0.55);
  const caseM = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.7 });
  const bumperM = new THREE.MeshStandardMaterial({ color: 0xe0782a, roughness: 0.55 });
  const tab = new THREE.Group(); tab.position.copy(tabPos); tab.lookAt(eyeB); interior.add(tab);
  tab.add(rounded(0.4, 0.27, 0.03, 0.025, caseM, 0, 0, -0.017));
  for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) tab.add(rounded(0.06, 0.06, 0.04, 0.02, bumperM, x * 0.185, y * 0.12, -0.015));
  { const bezel = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.25), new THREE.MeshBasicMaterial({ color: 0x050607 })); bezel.position.z = 0.0005; tab.add(bezel); }
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.225), new THREE.MeshBasicMaterial({ map: rTex, toneMapped: false })); screen.position.z = 0.0015; tab.add(screen);
  const ballM = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.45, metalness: 0.4 });
  { const cradle = rounded(0.09, 0.09, 0.02, 0.02, ballM, 0, 0, -0.045); tab.add(cradle); const b = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 10), ballM); b.position.z = -0.07; tab.add(b); }
  tab.traverse(o => { if (o.isMesh) o.userData.keep = true; });
  { const backBall = new THREE.Vector3(0, 0, -0.07).applyQuaternion(tab.quaternion).add(tabPos);
    const base = V3(0.02, 1.285, 0.69);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.012, 20), ballM); plate.position.copy(base); intStatic.add(plate);
    const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 10), ballM); b1.position.copy(base).add(V3(0, 0.03, 0)); intStatic.add(b1);
    intStatic.add(rod(b1.position, backBall, 0.017, ballM)); intStatic.add(rod(b1.position.clone().add(V3(0.012, 0, 0)), backBall.clone().add(V3(0.012, 0, 0)), 0.006, chrome));
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 8).rotateZ(Math.PI / 2), bumperM); knob.position.copy(b1.position).lerp(backBall, 0.5).add(V3(0.03, 0, 0)); intStatic.add(knob); }
  // faint inner glass, so the storm glares a little off the windscreen
  const glassIn = new THREE.MeshStandardMaterial({ color: 0xa8bccc, transparent: true, opacity: 0.07, roughness: 0.04, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide });
  { const ws = mesh(new THREE.PlaneGeometry(1.66, 0.96), glassIn, 0, 1.56, 0.71); ws.rotation.x = -0.81; ws.castShadow = false; ws.userData.keep = true; interior.add(ws); }

  // bake static groups into a few draw calls
  bake(ext); bake(shell); bake(intStatic);
  root.traverse(o => { if (o.isMesh && o.castShadow === undefined) o.castShadow = true; });
  interior.traverse(o => { if (o.isMesh) o.castShadow = false; });
  interior.visible = false;

  // headlights that actually light the road
  const head = new THREE.SpotLight(0xfff1d6, 90, 90, 0.55, 0.65, 1.2); head.position.set(0, 0.93 + GROUND, 2.8); head.target.position.set(0, -0.6, 30); root.add(head, head.target);

  const toRoot = v => V3(v.x, v.y + GROUND, v.z);
  const eyeLocal = toRoot(eyeB), screenLocal = toRoot(tabPos);
  const screenNormal = new THREE.Vector3().subVectors(eyeB, tabPos).normalize();
  return {
    root, body, shell, interior, wheels, steer, gear, anemo, vane, paint,
    gauges: { canvas: gCanvas, tex: gTex }, radar: { canvas: rCanvas, tex: rTex, mesh: screen },
    lights: { head, headMat: lampW, tailMat: tailM },
    eyeLocal, screenLocal, screenNormal,
    setInside(v) { shell.visible = !v; interior.visible = v; },
    setPaint(hex) { paint.color.setHex(hex); paintIn.color.setHex(hex); },
  };
}

// draw speed + rpm dials
export function drawGauges(g, speedMs, rpm, fuel) {
  const c = g.canvas.getContext('2d'); const W = c.canvas.width, H = c.canvas.height;
  c.fillStyle = '#0b0c0e'; c.fillRect(0, 0, W, H);
  const dial = (cx, val, max, label, red) => {
    const r = 78; c.strokeStyle = '#2a2d33'; c.lineWidth = 3; c.beginPath(); c.arc(cx, 100, r + 6, 0, Math.PI * 2); c.stroke();
    { const gr = c.createRadialGradient(cx, 100, 10, cx, 100, r + 4); gr.addColorStop(0, '#1a1d22'); gr.addColorStop(1, '#0e1013'); c.fillStyle = gr; c.beginPath(); c.arc(cx, 100, r + 4, 0, Math.PI * 2); c.fill(); }
    c.strokeStyle = 'rgba(255,150,60,0.55)'; c.lineWidth = 3; c.beginPath(); c.arc(cx, 100, r + 1, Math.PI * 0.75, Math.PI * 2.25); c.stroke();
    for (let i = 0; i <= 10; i++) { const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5; c.strokeStyle = red && i >= 8 ? '#e05238' : '#e9e6dc'; c.lineWidth = i % 2 ? 2 : 4; c.beginPath(); c.moveTo(cx + Math.cos(a) * (r - 4), 100 + Math.sin(a) * (r - 4)); c.lineTo(cx + Math.cos(a) * (r - (i % 2 ? 12 : 18)), 100 + Math.sin(a) * (r - (i % 2 ? 12 : 18))); c.stroke(); }
    c.fillStyle = '#e9e6dc'; c.font = 'bold 15px sans-serif'; c.textAlign = 'center';
    for (let i = 0; i <= 10; i += 2) { const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5; c.fillText(String(Math.round(max / 10 * i / (max > 100 ? 1 : 1))), cx + Math.cos(a) * (r - 32), 105 + Math.sin(a) * (r - 32)); }
    c.font = '12px sans-serif'; c.fillStyle = '#8b8f98'; c.fillText(label, cx, 140);
    const a = Math.PI * 0.75 + Math.min(1, val / max) * Math.PI * 1.5;
    c.strokeStyle = '#ff6a2a'; c.lineWidth = 4; c.beginPath(); c.moveTo(cx, 100); c.lineTo(cx + Math.cos(a) * (r - 10), 100 + Math.sin(a) * (r - 10)); c.stroke();
    c.fillStyle = '#2a2d33'; c.beginPath(); c.arc(cx, 100, 9, 0, Math.PI * 2); c.fill();
  };
  dial(130, Math.abs(speedMs) * 2.237, 100, 'MPH', false);
  dial(382, rpm / 1000, 6, 'RPM x1000', true);
  c.fillStyle = '#9fe6c8'; c.font = 'bold 18px monospace'; c.textAlign = 'center'; c.fillText(String(Math.round(Math.abs(speedMs) * 2.237)).padStart(3, ' '), 256, 110);
  c.fillStyle = fuel < 0.2 ? '#ffb02e' : '#59636e'; c.fillRect(226, 150, 60 * fuel, 6); c.strokeStyle = '#59636e'; c.strokeRect(226, 150, 60, 6);
  g.tex.needsUpdate = true;
}

// heading-up radar scope with a hook echo where the storm is
export function drawRadar(r, t, truckPos, heading, storm, range = 2000) {
  const c = r.canvas.getContext('2d'); const W = c.canvas.width, H = c.canvas.height, cx = W / 2, cy = H * 0.62, R = H * 0.58;
  c.fillStyle = '#05100c'; c.fillRect(0, 0, W, H);
  c.save(); c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.clip();
  const rel = (wx, wz) => { const dx = wx - truckPos.x, dz = wz - truckPos.z; const ca = Math.cos(heading), sa = Math.sin(heading); const fx = dx * sa + dz * ca, sx = dx * ca - dz * sa; return [cx - sx / range * R, cy - fx / range * R]; };
  // reflectivity: storm core, forward flank and the hook wrapping the tornado
  const [sx, sy] = rel(storm.x, storm.z); const sc = R / range;
  const blob = (x, y, rad, col, a) => { const g = c.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, col.replace('A', a)); g.addColorStop(1, col.replace('A', 0)); c.fillStyle = g; c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.fill(); };
  const ang = Math.atan2(storm.vz || -1, storm.vx || -1) - heading;
  for (let i = 0; i < 14; i++) { const d = 150 + i * 70, a = ang + Math.PI + (i % 3 - 1) * 0.35; blob(sx + Math.cos(a) * d * sc, sy + Math.sin(a) * d * sc, (260 + i * 30) * sc, 'rgba(46,170,72,A)', 0.55); }
  for (let i = 0; i < 8; i++) { const d = 120 + i * 60, a = ang + Math.PI + (i % 2 - 0.5) * 0.4; blob(sx + Math.cos(a) * d * sc, sy + Math.sin(a) * d * sc, (180 + i * 20) * sc, 'rgba(232,206,40,A)', 0.6); }
  for (let i = 0; i < 5; i++) { const d = 140 + i * 50, a = ang + Math.PI + 0.2; blob(sx + Math.cos(a) * d * sc, sy + Math.sin(a) * d * sc, 110 * sc, 'rgba(226,60,40,A)', 0.75); }
  c.strokeStyle = 'rgba(214,52,140,0.9)'; c.lineWidth = Math.max(2, 26 * sc); c.beginPath(); c.arc(sx, sy, 70 * sc, ang + 0.6, ang + Math.PI * 1.9); c.stroke();
  // range rings and sweep
  c.strokeStyle = 'rgba(120,220,170,0.25)'; c.lineWidth = 1; for (let k = 1; k <= 4; k++) { c.beginPath(); c.arc(cx, cy, R * k / 4, 0, Math.PI * 2); c.stroke(); }
  const sw = (t * 1.4) % (Math.PI * 2); const gsw = c.createConicGradient ? c.createConicGradient(sw - 0.6, cx, cy) : null;
  if (gsw) { gsw.addColorStop(0, 'rgba(120,255,190,0)'); gsw.addColorStop(0.095, 'rgba(120,255,190,0.28)'); gsw.addColorStop(0.1, 'rgba(120,255,190,0)'); c.fillStyle = gsw; c.fillRect(0, 0, W, H); }
  c.restore();
  // truck marker and labels
  c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(cx, cy - 9); c.lineTo(cx - 6, cy + 7); c.lineTo(cx + 6, cy + 7); c.closePath(); c.fill();
  c.fillStyle = '#9fe6c8'; c.font = 'bold 18px monospace'; c.textAlign = 'left'; c.fillText('VEL / REF  ' + (range / 1000).toFixed(0) + ' KM', 14, 24);
  const dist = Math.hypot(storm.x - truckPos.x, storm.z - truckPos.z);
  c.textAlign = 'right'; c.fillText((dist / 1609).toFixed(1) + ' MI', W - 14, 24);
  c.fillStyle = dist < 500 ? '#ff5a3c' : '#e8ce28'; c.fillText(dist < 500 ? 'TORNADO NEAR' : 'TOR WARNING', W - 14, 46);
  r.tex.needsUpdate = true;
}
