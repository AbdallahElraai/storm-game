// Stormline first-person renderer: sky and storm, tornado, plains, grass, farms, roads, rain and lightning.
import * as THREE from '../vendor/three.module.js';
import { buildTruck } from './truck.js';
const T = globalThis.StormTerrain;

// ---------- shared GLSL ----------
const NOISE = /* glsl */`
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float h31(vec3 p){ p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), u.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), u.x), u.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), u.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), u.x), u.y), u.z); }
float fbm2(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * n2(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float fbm3(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * n3(p); p = p * 2.07 + 11.3; a *= 0.5; } return s; }
`;
// field layout: parcels on a grid, each with a crop; the same rules feed the ground colour and the grass blades
const FIELDS = /* glsl */`
uniform float roadZ2;
uint pcg(uint v){ uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
// returns crop type 0 pasture, 1 wheat, 2 plowed, 3 row crop, 4 hay; 5 = mowed verge, 6 = gravel shoulder, 7 = asphalt
float fieldType(vec2 w, out vec2 local, out float axis){
  float dr = min(abs(w.x), abs(w.y - roadZ2));
  if (dr < 4.0) { local = w; axis = 0.0; return 7.0; }
  if (dr < 5.2) { local = w; axis = 0.0; return 6.0; }
  if (dr < 11.0) { local = w; axis = 0.0; return 5.0; }
  vec2 cell = vec2(150.0, 110.0);
  vec2 q = w + vec2(37.0, 11.0);
  vec2 id = floor(q / cell); local = q - id * cell;
  uint h = pcg(uint(int(id.x) + 4096) * 7919u + uint(int(id.y) + 4096));
  axis = float((h >> 8u) & 1u);
  // narrow grass strips between parcels
  if (local.x < 3.0 || local.y < 3.0) return 5.0;
  return float(h % 5u);
}
`;
const FOG = /* glsl */`
uniform vec3 uFogColor; uniform float uFogDensity;
vec3 applyFog(vec3 c, float dist){ c = pow(max(c, vec3(0.0)), vec3(2.2)); float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist); return mix(c, uFogColor, clamp(f, 0.0, 1.0)); }
`;

function canvasTex(w, h, draw, repeat) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; } return t; }

export class FPWorld {
  constructor(canvas, quality = 'high') {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.05, 6000);
    this.scene.add(this.camera);
    this.clock = 0; this.flash = 0; this.nextBolt = 5;
    this.fogColor = new THREE.Color().setRGB(0.60, 0.62, 0.62, THREE.SRGBColorSpace); this.fogDensity = 0.0007;
    this.scene.fog = new THREE.FogExp2(this.fogColor, this.fogDensity);
    this.sunDir = new THREE.Vector3(-0.35, 0.42, -0.84).normalize();
    this.common = { time: { value: 0 }, uFogColor: { value: this.fogColor }, uFogDensity: { value: this.fogDensity }, sunDir: { value: this.sunDir }, flash: { value: 0 }, tornado: { value: new THREE.Vector3() }, tornadoStr: { value: 1 }, camPos: { value: new THREE.Vector3() }, roadZ2: { value: T.ROAD_Z2 } };
    this.setQuality(quality, true);
  }
  setQuality(q, first) {
    this.quality = q;
    const pr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 1.5 : q === 'medium' ? 1 : 0.75);
    this.renderer.setPixelRatio(pr);
    if (this.sun) { this.sun.shadow.mapSize.setScalar(q === 'low' ? 1024 : 2048); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    if (this.grass) this.grass.count = q === 'high' ? this.grassMax : q === 'medium' ? Math.floor(this.grassMax * 0.6) : Math.floor(this.grassMax * 0.3);
    if (!first) this.resize();
  }
  resize() { const w = innerWidth, h = innerHeight; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  async build(progress = () => {}) {
    const steps = [() => this.buildLights(), () => this.buildSky(), () => this.buildTerrain(), () => this.buildRoads(), () => this.buildGrass(), () => this.buildTrees(), () => this.buildFarms(), () => this.buildRoadside(), () => this.buildTornado(), () => this.buildRain(), () => this.buildTruck(), () => this.buildEnv()];
    for (let i = 0; i < steps.length; i++) { steps[i](); progress((i + 1) / steps.length); await new Promise(r => setTimeout(r, 0)); }
    this.resize();
  }

  // ---------- lights ----------
  buildLights() {
    const hemi = this.hemi = new THREE.HemisphereLight(0xa9b6c4, 0x4f4a32, 0.55); this.scene.add(hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xffe2b8, 2.6);
    sun.castShadow = true; sun.shadow.mapSize.setScalar(this.quality === 'low' ? 1024 : 2048);
    const s = sun.shadow.camera; s.left = -70; s.right = 70; s.top = 70; s.bottom = -70; s.near = 1; s.far = 600;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
    this.scene.add(sun); this.scene.add(sun.target);
    this.boltLight = new THREE.DirectionalLight(0xcfd8ff, 0); this.scene.add(this.boltLight); this.scene.add(this.boltLight.target);
  }

  // ---------- sky: storm deck with a rotating mesocyclone over the tornado ----------
  buildSky() {
    const mat = this.skyMat = new THREE.ShaderMaterial({
      uniforms: { ...this.common },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.99999; }`,
      fragmentShader: NOISE + `
        uniform float time; uniform vec3 sunDir; uniform float flash; uniform vec3 tornado; uniform vec3 camPos; uniform float tornadoStr;
        varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 horizon = vec3(0.86, 0.80, 0.68);
          vec3 zen = vec3(0.30, 0.34, 0.40);
          vec3 col = mix(horizon, zen, smoothstep(-0.02, 0.35, h));
          // sun glow low behind the viewer side
          float sd = max(dot(d, sunDir), 0.0); col += vec3(1.0, 0.8, 0.55) * pow(sd, 18.0) * 0.6;
          // storm deck: a cloud layer at ~900 m above the camera, darkest near the storm
          if (h > 0.0) {
            float H = 900.0;
            vec2 p = camPos.xz + d.xz / max(h, 0.015) * H;
            vec2 rel = p - tornado.xz; float r = length(rel);
            // rotate the cloud field around the storm (mesocyclone), faster near the middle
            float ang = time * 0.05 * (1.0 + 2200.0 / (r + 300.0));
            float ca = cos(ang), sa = sin(ang);
            vec2 sw = tornado.xz + mat2(ca, -sa, sa, ca) * rel;
            float cov = smoothstep(4200.0, 600.0, r);           // how much of the sky the storm covers
            float n = fbm2(sw * 0.0011 + vec2(time * 0.004, 0.0));
            float n2 = fbm2(sw * 0.0042 - vec2(0.0, time * 0.01));
            float dens = clamp(cov * 1.25 + (n - 0.5) * 1.3 + (n2 - 0.5) * 0.5, 0.0, 1.0);
            // ragged scud and mammatus bumps under the deck
            float bumps = smoothstep(0.45, 0.8, n2) * cov;
            vec3 dark = vec3(0.16, 0.18, 0.21) * (0.85 + 0.3 * n2);
            vec3 lit = vec3(0.52, 0.54, 0.56);
            vec3 cloud = mix(lit, dark, smoothstep(0.25, 0.9, dens)) * (1.0 - bumps * 0.25);
            // banded striations circling the mesocyclone
            cloud *= 1.0 + 0.16 * sin(r * 0.021 + n * 5.0) * smoothstep(3500.0, 900.0, r);
            // the wall cloud over the tornado is lower and darker
            cloud = mix(cloud, vec3(0.11, 0.12, 0.14), smoothstep(700.0, 150.0, r) * 0.7);
            float fade = smoothstep(0.0, 0.10, h);
            col = mix(col, cloud, fade * smoothstep(0.05, 0.4, dens + cov * 0.4));
            // bright gap toward the horizon away from the storm
            col += horizon * 0.25 * (1.0 - smoothstep(0.0, 0.18, h)) * (1.0 - cov);
          } else {
            col = mix(horizon * 0.85, vec3(0.32, 0.31, 0.26), smoothstep(0.0, -0.2, h));
          }
          col += vec3(0.75, 0.8, 1.0) * flash * 0.9;
          gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(2.2)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    const sky = this.sky = new THREE.Mesh(new THREE.SphereGeometry(4500, 64, 32), mat); sky.frustumCulled = false; sky.renderOrder = -10; this.scene.add(sky);
  }

  // ---------- terrain ----------
  buildTerrain() {
    // grid with dense rows near the roads so the ditches and shoulders are real geometry
    const axis = (centre) => { const a = []; for (let v = -T.HALF; v <= T.HALF + 0.01;) { a.push(v); const d = Math.abs(v - centre); v += d < 16 ? 1 : d < 60 ? 4 : 12; } return a; };
    const xs = axis(0), zs = axis(T.ROAD_Z2);
    const nx = xs.length, nz = zs.length;
    const pos = new Float32Array(nx * nz * 3);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = (j * nx + i) * 3; pos[k] = xs[i]; pos[k + 1] = T.height(xs[i], zs[j]); pos[k + 2] = zs[j]; }
    const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let q = 0;
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
    const detail = canvasTex(256, 256, (c, w, h) => { const im = c.createImageData(w, h); for (let i = 0; i < w * h; i++) { const v = 200 + (Math.random() * 55) | 0; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; } c.putImageData(im, 0, 0); }, true);
    detail.colorSpace = THREE.NoColorSpace;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, map: detail });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { roadZ2: this.common.roadZ2, time: this.common.time });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = (modelMatrix * vec4(position,1.0)).xz * 0.25;\n#endif');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\n' + NOISE + FIELDS).replace('#include <map_fragment>', `
        vec2 loc; float ax; float ft = fieldType(vWPos.xz, loc, ax);
        float big = fbm2(vWPos.xz * 0.012); float mid = n2(vWPos.xz * 0.15);
        vec3 c;
        float along = ax > 0.5 ? loc.x : loc.y;
        float rowsAA = clamp(1.0 - fwidth(along) * 1.2, 0.0, 1.0);
        if (ft < 0.5) c = mix(vec3(0.16, 0.30, 0.08), vec3(0.27, 0.38, 0.11), big);
        else if (ft < 1.5) c = mix(vec3(0.58, 0.46, 0.18), vec3(0.70, 0.58, 0.26), big) * (1.0 - 0.06 * rowsAA * sin(along * 6.28 / 0.6));
        else if (ft < 2.5) c = mix(vec3(0.22, 0.15, 0.10), vec3(0.32, 0.23, 0.15), big) * (1.0 - 0.18 * rowsAA * (0.5 + 0.5 * sin(along * 6.28 / 1.1)));
        else if (ft < 3.5) { float row = smoothstep(0.2, 0.7, 0.5 + 0.5 * sin(along * 6.28 / 0.9)); c = mix(vec3(0.27, 0.19, 0.12), mix(vec3(0.20, 0.38, 0.09), vec3(0.30, 0.44, 0.12), big), mix(0.55, row, rowsAA)); }
        else if (ft < 4.5) c = mix(vec3(0.46, 0.44, 0.20), vec3(0.56, 0.52, 0.25), big);
        else if (ft < 5.5) c = mix(vec3(0.20, 0.34, 0.10), vec3(0.30, 0.42, 0.14), big);
        else if (ft < 6.5) c = vec3(0.42, 0.38, 0.32);
        else c = vec3(0.2);
        c *= 0.86 + 0.28 * mid;
        vec4 det = texture2D(map, vMapUv);
        diffuseColor.rgb *= pow(c, vec3(2.2)) * mix(1.0, det.r, 0.8);
      `);
    };
    const m = this.terrain = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m);
    // height texture for the grass shader (heights without the ditches; the shader adds them)
    const N = 1024; const data = new Uint8Array(N * N * 4);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + 0.5) / N * T.SIZE - T.HALF, z = (j + 0.5) / N * T.SIZE - T.HALF; const h = Math.round((T.heightNoDitch(x, z) + 50) / 100 * 65535); const k = (j * N + i) * 4; data[k] = h >> 8; data[k + 1] = h & 255; data[k + 2] = 0; data[k + 3] = 255; }
    // mark building footprints so no grass grows through floors
    const mark = (x, z, rad) => { const ci = Math.floor((x + T.HALF) / T.SIZE * N), cj = Math.floor((z + T.HALF) / T.SIZE * N), rr = Math.ceil(rad / T.SIZE * N) + 1; for (let j = cj - rr; j <= cj + rr; j++) for (let i = ci - rr; i <= ci + rr; i++) if (i >= 0 && j >= 0 && i < N && j < N) data[(j * N + i) * 4 + 2] = 255; };
    T.colliders.forEach(c => { if (!c.tree) mark(c.x, c.z, c.type === 'circle' ? c.r : Math.max(c.hx, c.hz)); });
    const ht = this.heightTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); ht.magFilter = ht.minFilter = THREE.NearestFilter; ht.needsUpdate = true;
  }

  // ---------- roads ----------
  buildRoads() {
    const tex = canvasTex(256, 768, (c, w, h) => {
      c.fillStyle = '#2b2c2d'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) { const v = 30 + Math.random() * 40 | 0; c.fillStyle = `rgb(${v},${v},${v + 2})`; c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); }
      c.strokeStyle = 'rgba(20,20,20,0.6)'; c.lineWidth = 1.5; for (let i = 0; i < 6; i++) { c.beginPath(); let x = Math.random() * w, y = Math.random() * h; c.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (Math.random() - 0.5) * 30; y += Math.random() * 20; c.lineTo(x, y); } c.stroke(); }
      c.fillStyle = 'rgba(70,70,72,0.35)'; c.fillRect(w * 0.18, 0, w * 0.14, h); c.fillRect(w * 0.68, 0, w * 0.14, h); // tyre-polished lanes
      c.fillStyle = '#e6e3d8'; c.fillRect(10, 0, 6, h); c.fillRect(w - 16, 0, 6, h);
      c.fillStyle = '#e0b22e'; c.fillRect(w / 2 - 6, 0, 4, h * 0.125); c.fillRect(w / 2 + 2, 0, 4, h * 0.125); c.fillRect(w / 2 - 6, h * 0.5, 4, h * 0.125); c.fillRect(w / 2 + 2, h * 0.5, 4, h * 0.125);
    }, true);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const strip = (fn, len) => { // fn(t) -> [x, z, dirx, dirz]
      const pts = [], uvs = [], idx = []; const n = Math.ceil(len / 2);
      for (let i = 0; i <= n; i++) { const t = i / n; const [x, z, dx, dz] = fn(t * len - len / 2); const nx = -dz, nz = dx; for (const s of [-1, 1]) { const px = x + nx * s * 4.2, pz = z + nz * s * 4.2; pts.push(px, T.height(px, pz) + 0.03, pz); uvs.push(s < 0 ? 0 : 1, (t * len) / 24); } if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m); return m;
    };
    strip(s => [0, s, 0, 1], T.SIZE - 40);
    const ew = strip(s => [s, T.ROAD_Z2, 1, 0], T.SIZE - 40); ew.renderOrder = 1;
    // a plain patch over the crossing so the painted lines don't overlap
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 8.4), new THREE.MeshStandardMaterial({ color: 0x2c2d2e, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    patch.rotation.x = -Math.PI / 2; patch.position.set(0, T.height(0, T.ROAD_Z2) + 0.035, T.ROAD_Z2); patch.receiveShadow = true; this.scene.add(patch);
  }

  // ---------- grass: instanced clumps that follow the camera ----------
  buildGrass() {
    const blade = new THREE.BufferGeometry(); const P = [], H = [];
    for (let b = 0; b < 3; b++) {
      const a = b * 2.1 + 0.3, ox = Math.cos(a * 1.7) * 0.12, oz = Math.sin(a * 2.3) * 0.12, cx = Math.cos(a), cz = Math.sin(a);
      const lvl = [0, 0.35, 0.7, 1.0]; const wd = [0.06, 0.05, 0.03, 0.0];
      for (let k = 0; k < 3; k++) {
        const y0 = lvl[k], y1 = lvl[k + 1], w0 = wd[k], w1 = wd[k + 1];
        const v = [[-w0, y0], [w0, y0], [-w1, y1], [w0, y0], [w1, y1], [-w1, y1]];
        v.forEach(([w, y]) => { P.push(ox + cx * w, y, oz + cz * w); H.push(y); });
      }
    }
    blade.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); blade.setAttribute('bh', new THREE.Float32BufferAttribute(H, 1));
    const N = this.grassMax = 90000, PATCH = 130;
    const ig = new THREE.InstancedBufferGeometry(); ig.index = null; ig.attributes.position = blade.attributes.position; ig.setAttribute('bh', blade.attributes.bh);
    const off = new Float32Array(N * 4); const rr = T.rng(99);
    for (let i = 0; i < N; i++) { off[i * 4] = rr() * PATCH; off[i * 4 + 1] = rr() * PATCH; off[i * 4 + 2] = rr(); off[i * 4 + 3] = rr(); }
    ig.setAttribute('inst', new THREE.InstancedBufferAttribute(off, 4)); ig.instanceCount = N;
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...this.common, heightTex: { value: this.heightTex }, patchSize: { value: PATCH } },
      vertexShader: NOISE + FIELDS + `
        uniform sampler2D heightTex; uniform float patchSize; uniform float time; uniform vec3 camPos; uniform vec3 tornado; uniform float tornadoStr;
        attribute vec4 inst; attribute float bh;
        varying float vH; varying vec3 vCol; varying float vDist; varying float vType;
        float decodeH(vec4 t){ return (t.r * 255.0 * 256.0 + t.g * 255.0) / 65535.0 * 100.0 - 50.0; }
        float hAt(vec2 w){ vec2 t = (w + 1500.0) / 3000.0 * 1024.0 - 0.5; vec2 i = floor(t), f = t - i;
          float a = decodeH(texture2D(heightTex, (i + vec2(0.5, 0.5)) / 1024.0)), b = decodeH(texture2D(heightTex, (i + vec2(1.5, 0.5)) / 1024.0));
          float c = decodeH(texture2D(heightTex, (i + vec2(0.5, 1.5)) / 1024.0)), d = decodeH(texture2D(heightTex, (i + vec2(1.5, 1.5)) / 1024.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
        float ditchAt(vec2 w){ float ax = abs(w.x), az = abs(w.y - roadZ2);
          float d1 = exp(-pow((ax - 8.0) / 2.2, 2.0)) * 0.6 * smoothstep(6.0, 12.0, az);
          float d2 = exp(-pow((az - 8.0) / 2.2, 2.0)) * 0.6 * smoothstep(6.0, 12.0, ax); return max(d1, d2); }
        void main(){
          vec2 base = camPos.xz + mod(inst.xy - camPos.xz + patchSize * 0.5, patchSize) - patchSize * 0.5;
          base += (vec2(n2(base * 0.7), n2(base * 0.7 + 9.0)) - 0.5) * 0.8;
          vec2 loc; float ax; float ft = fieldType(base, loc, ax);
          float blocked = texture2D(heightTex, (floor((base + 1500.0) / 3000.0 * 1024.0) + 0.5) / 1024.0).b;
          float hgt = 0.5; vec3 cBase = vec3(0.10, 0.20, 0.05), cTip = vec3(0.36, 0.52, 0.16); float keep = 1.0;
          if (ft < 0.5) { hgt = 0.42 + 0.3 * inst.z; }
          else if (ft < 1.5) { hgt = 0.95 + 0.25 * inst.z; cBase = vec3(0.40, 0.30, 0.10); cTip = vec3(0.86, 0.72, 0.36); }
          else if (ft < 2.5) { hgt = 0.12; keep = step(0.85, inst.w); cBase = vec3(0.2, 0.25, 0.08); }
          else if (ft < 3.5) { float along = ax > 0.5 ? loc.x : loc.y; keep = step(0.55, 0.5 + 0.5 * sin(along * 6.28 / 0.9)); hgt = 0.35 + 0.15 * inst.z; cTip = vec3(0.32, 0.55, 0.14); }
          else if (ft < 4.5) { hgt = 0.6 + 0.25 * inst.z; cBase = vec3(0.30, 0.30, 0.10); cTip = vec3(0.66, 0.62, 0.30); }
          else if (ft < 5.5) { hgt = 0.28 + 0.2 * inst.z; }
          else { keep = 0.0; }
          keep *= 1.0 - step(0.5, blocked);
          vType = ft;
          float dist = length(base - camPos.xz);
          float fade = 1.0 - smoothstep(patchSize * 0.32, patchSize * 0.5, dist);
          float s = hgt * keep * fade * (0.75 + 0.5 * inst.w);
          vec3 p = position; p.y *= s; p.xz *= 1.0 + inst.z;
          float ca = cos(inst.w * 6.283), sa = sin(inst.w * 6.283); p.xz = mat2(ca, -sa, sa, ca) * p.xz;
          // wind: steady breeze, gusts, and the tornado's swirl
          vec2 rel = base - tornado.xz; float r = length(rel) + 1.0;
          vec2 swirl = vec2(-rel.y, rel.x) / r; float near = tornadoStr * clamp(1.0 - r / 450.0, 0.0, 1.0);
          float gust = n2(base * 0.05 + vec2(time * 0.6, time * 0.2));
          vec2 wdir = normalize(vec2(0.8, 0.4)) * (0.25 + 0.5 * gust) + swirl * near * 1.6 - rel / r * near * 0.6;
          float sway = sin(time * 2.3 + base.x * 0.35 + base.y * 0.2) * 0.08;
          p.xz += (wdir + sway) * bh * bh * s * 1.2;
          p.y *= 1.0 - 0.3 * clamp(length(wdir), 0.0, 1.0) * bh;
          vec3 w = vec3(base.x, hAt(base) - ditchAt(base), base.y) + p;
          vH = bh; vCol = mix(cBase, cTip, bh) * (0.8 + 0.4 * n2(base * 0.08)); vDist = length(w - camPos);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: FOG + `
        uniform vec3 sunDir; uniform float flash;
        varying float vH; varying vec3 vCol; varying float vDist; varying float vType;
        void main(){
          float light = 0.55 + 0.75 * clamp(sunDir.y, 0.0, 1.0) * (0.55 + 0.45 * vH);
          vec3 c = vCol * light + vCol * flash * 0.8;
          c = applyFog(c, vDist);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.DoubleSide,
    });
    const mesh = this.grass = new THREE.Mesh(ig, mat); mesh.frustumCulled = false; this.scene.add(mesh);
    Object.defineProperty(mesh, 'count', { get: () => ig.instanceCount, set: v => { ig.instanceCount = v; } });
    this.setQuality(this.quality, true);
  }

  // ---------- trees: clumpy stylised crowns that bend in the wind ----------
  buildTrees() {
    const crowns = [];
    const mk = (kind) => {
      const parts = []; const rr = T.rng(kind * 31 + 5);
      const blobs = kind === 0 ? 7 : 5;
      for (let i = 0; i < blobs; i++) { const g = new THREE.IcosahedronGeometry(kind === 0 ? 1.9 + rr() * 0.9 : 1.6 + rr() * 0.6, 2); const a = rr() * 6.28; const d = i === 0 ? 0 : 1.4 + rr() * 0.8; g.translate(Math.cos(a) * d, (kind === 0 ? 5.6 : 6.8) + (rr() - 0.3) * 1.8 + (kind === 1 ? i * 0.6 : 0), Math.sin(a) * d); parts.push(g); }
      const merged = mergeGeoms(parts);
      const p = merged.attributes.position; const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const n = T.vnoise(x * 1.3 + kind * 9, z * 1.3 + y); const s = 0.45 + n * 0.25; p.setXYZ(i, x * (0.92 + n * 0.16), y + (n - 0.5) * 0.5, z * (0.92 + n * 0.16)); const g2 = kind === 0 ? [0.16, 0.30, 0.09] : [0.12, 0.24, 0.10]; col[i * 3] = Math.pow(g2[0] * (0.9 + s), 2.2); col[i * 3 + 1] = Math.pow(g2[1] * (0.9 + s), 2.2); col[i * 3 + 2] = Math.pow(g2[2] * (0.9 + s), 2.2); }
      merged.setAttribute('color', new THREE.BufferAttribute(col, 3)); merged.computeVertexNormals();
      return merged;
    };
    const trunkG = new THREE.CylinderGeometry(0.22, 0.38, 6, 7); trunkG.translate(0, 3, 0);
    const trunkM = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1 });
    const crownM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: false });
    crownM.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, { time: this.common.time, tornado: this.common.tornado, tornadoStr: this.common.tornadoStr });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float time; uniform vec3 tornado; uniform float tornadoStr;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]); vec2 rel = ip.xz - tornado.xz; float r = length(rel) + 1.0;
        float near = tornadoStr * clamp(1.0 - r / 380.0, 0.0, 1.0);
        vec2 bend = vec2(0.5, 0.25) * (0.2 + 0.15 * sin(time * 1.3 + ip.x * 0.1)) + vec2(-rel.y, rel.x) / r * near * 2.5;
        float k = max(0.0, transformed.y - 2.0) / 6.0; transformed.xz += bend * k * k * 1.8 + sin(time * 3.1 + ip.z + transformed.y) * 0.05 * k;`); };
    [0, 1].forEach(kind => {
      const list = T.trees.filter(t => t.kind === kind); const cg = mk(kind);
      const crown = new THREE.InstancedMesh(cg, crownM, list.length), trunk = new THREE.InstancedMesh(trunkG, trunkM, list.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      list.forEach((t, i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (t.x * 13.1 + t.z) % 6.28); s.setScalar(t.s); p.set(t.x, T.height(t.x, t.z) - 0.2, t.z); m.compose(p, q, s); crown.setMatrixAt(i, m); trunk.setMatrixAt(i, m); });
      [crown, trunk].forEach(o => { o.castShadow = true; o.receiveShadow = true; this.scene.add(o); });
      crowns.push(crown);
    });
  }

  // ---------- farms, grain elevator ----------
  buildFarms() {
    const red = new THREE.MeshStandardMaterial({ color: 0x8e2a1c, roughness: 0.85 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.8 });
    const roofM = new THREE.MeshStandardMaterial({ color: 0x3a3b3e, roughness: 0.7, metalness: 0.3 });
    const tin = new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.35, metalness: 0.8 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0xc9c4b6, roughness: 0.95 });
    const darkWin = new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.3, metalness: 0.4 });
    const add = (o) => { o.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } }); this.scene.add(o); return o; };
    const prism = (shape, depth, mat) => { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }); g.translate(0, 0, -depth / 2); return new THREE.Mesh(g, mat); };
    this.windmills = [];
    T.farms.forEach(f => {
      const grp = new THREE.Group(); const gh = T.height(f.x, f.z); grp.position.set(f.x, gh, f.z); grp.rotation.y = f.rot;
      // barn: walls + gambrel roof + white trim and doors
      const walls = new THREE.Mesh(new THREE.BoxGeometry(14, 6, 20), red); walls.position.y = 3; grp.add(walls);
      const gs = new THREE.Shape(); gs.moveTo(-7.4, 0); gs.lineTo(-6.2, 3.4); gs.lineTo(-2.6, 5.6); gs.lineTo(2.6, 5.6); gs.lineTo(6.2, 3.4); gs.lineTo(7.4, 0); gs.lineTo(-7.4, 0);
      const roof = prism(gs, 20.6, roofM); roof.position.y = 6; grp.add(roof);
      const gable = new THREE.Shape(); gable.moveTo(-7, 0); gable.lineTo(-5.9, 3.2); gable.lineTo(-2.5, 5.3); gable.lineTo(2.5, 5.3); gable.lineTo(5.9, 3.2); gable.lineTo(7, 0);
      const gb = prism(gable, 19.9, red); gb.position.y = 6; grp.add(gb);
      [10.02, -10.02].forEach(z => { const door = new THREE.Mesh(new THREE.PlaneGeometry(5, 4.6), new THREE.MeshStandardMaterial({ color: 0x6f2015, roughness: 0.9 })); door.position.set(0, 2.3, z); if (z < 0) door.rotation.y = Math.PI; grp.add(door);
        const tr = (w, h, x, y, rz) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), white); b.position.set(x, y, z + Math.sign(z) * 0.03); b.rotation.z = rz || 0; grp.add(b); };
        tr(5.2, 0.25, 0, 4.6); tr(0.25, 4.6, -2.5, 2.3); tr(0.25, 4.6, 2.5, 2.3); tr(6.6, 0.25, 0, 2.3, 0.85); tr(6.6, 0.25, 0, 2.3, -0.85);
        const loft = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), darkWin); loft.position.set(0, 8.2, z + Math.sign(z) * 0.05); if (z < 0) loft.rotation.y = Math.PI; grp.add(loft); });
      // silos
      for (let i = 0; i < f.silos; i++) { const s = new THREE.Group(); s.position.set(-12, 0, -6 + i * 8); const h = 15 + i * 2.5;
        const body = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, h, 28), i % 2 ? concrete : tin); body.position.y = h / 2; s.add(body);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(3.25, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2), tin); cap.position.y = h; s.add(cap);
        for (let k = 1; k < 6; k++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(3.22, 0.05, 4, 32), roofM); ring.rotation.x = Math.PI / 2; ring.position.y = h * k / 6; s.add(ring); }
        grp.add(s); }
      // farmhouse
      const house = new THREE.Group(); house.position.set(26, 0, 14);
      const hw = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 8), white); hw.position.y = 2.5; house.add(hw);
      const hs = new THREE.Shape(); hs.moveTo(-5.6, 0); hs.lineTo(0, 3.2); hs.lineTo(5.6, 0); hs.lineTo(-5.6, 0);
      const hr = prism(hs, 8.8, roofM); hr.position.y = 5; house.add(hr);
      for (let k = -1; k <= 1; k++) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.4), darkWin); w.position.set(k * 3, 3, 4.01); house.add(w); }
      const porch = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 2.4), roofM); porch.position.set(0, 3.2, 5.2); house.add(porch);
      [-4.6, 4.6].forEach(x => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.2, 6), white); p.position.set(x, 1.6, 6.2); house.add(p); });
      grp.add(house);
      // windmill
      if (f.windmill) { const wm = new THREE.Group(); wm.position.set(18, 0, -18);
        const legM = new THREE.MeshStandardMaterial({ color: 0x7d8087, metalness: 0.7, roughness: 0.5 });
        const H = 12; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const g = new THREE.CylinderGeometry(0.06, 0.08, H, 5); const leg = new THREE.Mesh(g, legM); leg.position.set(sx * 0.85, H / 2, sz * 0.85); leg.rotation.set(sz * 0.11, 0, -sx * 0.11); wm.add(leg); }
        for (let k = 1; k < 5; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(2.2 - k * 0.35, 0.06, 0.06), legM); b.position.set(0, k * 2.4, 1.6 - k * 0.27); wm.add(b); const b2 = b.clone(); b2.position.z *= -1; wm.add(b2); const b3 = b.clone(); b3.rotation.y = Math.PI / 2; b3.position.set(1.6 - k * 0.27, k * 2.4, 0); wm.add(b3); const b4 = b3.clone(); b4.position.x *= -1; wm.add(b4); }
        const head = new THREE.Group(); head.position.set(0, H + 0.3, 0); wm.add(head);
        const fan = new THREE.Group(); fan.position.z = 0.4; head.add(fan);
        for (let k = 0; k < 18; k++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.6, 0.02), legM); bl.position.y = 1.0; const arm = new THREE.Group(); arm.rotation.z = k / 18 * Math.PI * 2; bl.rotation.y = 0.4; arm.add(bl); fan.add(arm); }
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, 1.6), legM); tail.position.set(0, 0.2, -1.4); head.add(tail);
        grp.add(wm); this.windmills.push({ fan, head, x: f.x, z: f.z }); }
      add(grp);
    });
    // grain elevator: a row of tall concrete bins with a headhouse, by the road
    const e = T.elevator; const eg = new THREE.Group(); const egH = T.height(e.x, e.z);
    e.bins.forEach(([x, z], i) => { const h = 30 + (i % 2) * 4; const b = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, h, 32), concrete); b.position.set(x, egH + h / 2 - 1, z); eg.add(b); const top = new THREE.Mesh(new THREE.CylinderGeometry(4.3, 4.3, 0.5, 32), roofM); top.position.set(x, egH + h - 0.8, z); eg.add(top); });
    const hh = new THREE.Mesh(new THREE.BoxGeometry(7, 10, 7), concrete); hh.position.set(e.x - 15, egH + 39, e.z - 6); eg.add(hh);
    const hhr = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.4, 7.4), roofM); hhr.position.set(e.x - 15, egH + 44.2, e.z - 6); eg.add(hhr);
    const shed = new THREE.Mesh(new THREE.BoxGeometry(18, 6, 10), tin); shed.position.set(e.x - 12, egH + 3, e.z + 14); eg.add(shed);
    const sign = this.makeSign(['KESTREL CO-OP', 'GRAIN'], '#f0ece2', '#1d3b2a', 6, 1.8); sign.position.set(e.x - 2.95, egH + 4.4, e.z + 14); sign.rotation.y = Math.PI / 2; eg.add(sign);
    add(eg);
  }
  makeSign(lines, bg, fg, w, h) {
    const tex = canvasTex(512, Math.round(512 * h / w), (c, W, H) => { c.fillStyle = fg; c.fillRect(0, 0, W, H); c.strokeStyle = bg; c.lineWidth = 8; c.strokeRect(10, 10, W - 20, H - 20); c.fillStyle = bg; c.textAlign = 'center'; c.textBaseline = 'middle'; const fs = Math.min(H / (lines.length + 0.6), 80); let f2 = fs; const fit = () => { c.font = `bold ${f2}px "Arial Narrow", Arial, sans-serif`; return Math.max(...lines.map(l => c.measureText(l).width)); }; while (fit() > W * 0.86 && f2 > 10) f2 -= 2; lines.forEach((l, i) => c.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * f2 * 1.15)); });
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  }

  // ---------- fences, power line, signs ----------
  buildRoadside() {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6c5a46, roughness: 1 });
    const posts = [], rails = [];
    const L = T.HALF - 30;
    const skip = (z) => Math.abs(z - T.ROAD_Z2) < 14 || T.farms.some(f => Math.abs(z - f.z) < 8 && Math.abs(f.x) < 80);
    for (const side of [-1, 1]) for (let z = -L; z < L; z += 3.2) { if (skip(z) || skip(z + 3.2)) continue; if (side < 0 && z > T.HQ.z - T.HQ.hz - 4 && z < T.HQ.z + T.HQ.hz + 2) continue; /* gap for the HQ driveway */ posts.push([side * 10.5, z]); rails.push([side * 10.5, z + 1.6]); }
    for (const side of [-1, 1]) for (let x = -L; x < L; x += 3.2) { if (Math.abs(x) < 14) continue; posts.push([x, T.ROAD_Z2 + side * 10.5, 1]); rails.push([x + 1.6, T.ROAD_Z2 + side * 10.5, 1]); }
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 1.3, 0.13).translate(0, 0.62, 0), wood, posts.length);
    const rm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.12, 3.2), wood, rails.length * 2);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    posts.forEach(([x, z], i) => { q.setFromAxisAngle(Y, (x * 7 + z) % 0.2); p.set(x, T.height(x, z), z); m.compose(p, q, s); pm.setMatrixAt(i, m); });
    rails.forEach(([x, z, ew], i) => { q.setFromAxisAngle(Y, ew ? Math.PI / 2 : 0); for (let k = 0; k < 2; k++) { p.set(x, T.height(x, z) + 0.55 + k * 0.45, z); m.compose(p, q, s); rm.setMatrixAt(i * 2 + k, m); } });
    [pm, rm].forEach(o => { o.castShadow = true; o.receiveShadow = true; this.scene.add(o); });
    // power line along the west side of the main road
    const poleM = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 1 });
    const poleG = new THREE.CylinderGeometry(0.14, 0.2, 10, 7).translate(0, 5, 0), armG = new THREE.BoxGeometry(2.6, 0.14, 0.14);
    const zs = []; for (let z = -L; z < L; z += 48) zs.push(z);
    const poles = new THREE.InstancedMesh(poleG, poleM, zs.length), arms = new THREE.InstancedMesh(armG, poleM, zs.length);
    const wires = [];
    zs.forEach((z, i) => { const x = -13.5, y = T.height(x, z); p.set(x, y, z); q.identity(); m.compose(p, q, s); poles.setMatrixAt(i, m); p.set(x, y + 9.4, z); m.compose(p, q, s); arms.setMatrixAt(i, m);
      if (i > 0) { const z0 = zs[i - 1], y0 = T.height(x, z0); for (const ox of [-1.1, 0, 1.1]) { const a = [x + ox, y0 + 9.55, z0], b = [x + ox, y + 9.55, z]; const n = 10; for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n; const sag = (t) => -4 * 0.9 * t * (1 - t); wires.push(a[0], a[1] + (b[1] - a[1]) * t0 + sag(t0), a[2] + (b[2] - a[2]) * t0, a[0], a[1] + (b[1] - a[1]) * t1 + sag(t1), a[2] + (b[2] - a[2]) * t1); } } } });
    [poles, arms].forEach(o => { o.castShadow = true; this.scene.add(o); });
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
    this.scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1a1a1a })));
    // road signs (names are Stormline's own)
    const postM = new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.7, roughness: 0.4 });
    const addSign = (x, z, rotY, lines, w, h, bg = '#ffffff', fg = '#1f5f3a') => { const g = new THREE.Group(); const y = T.height(x, z); g.position.set(x, y, z); g.rotation.y = rotY; const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6 + h, 6), postM); post.position.y = (2.6 + h) / 2; g.add(post); const sg = this.makeSign(lines, bg, fg, w, h); sg.position.set(0, 2.4 + h / 2, 0.06); g.add(sg); const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), postM); back.position.set(0, 2.4 + h / 2, 0.05); back.rotation.y = Math.PI; g.add(back); g.traverse(c => { if (c.isMesh) c.castShadow = true; }); this.scene.add(g); };
    addSign(6.5, -250, Math.PI, ['ROUTE 14 NORTH', 'HALVERSON  9'], 3.2, 1.3);
    addSign(-6.5, 120, 0, ['ROUTE 14 SOUTH', 'ODELL  12'], 3.2, 1.3);
    addSign(6.5, 200, Math.PI, ['KESTREL FLATS  4', 'JUNCTION AHEAD'], 3.4, 1.3);
    addSign(6.5, T.ROAD_Z2 - 12, Math.PI, ['STOP'], 1.1, 1.1, '#ffffff', '#b3201a');
    addSign(-6.5, 700, 0, ['STORM SHELTER', 'NEXT RIGHT'], 3.0, 1.2, '#1b2b44', '#e8c23a');
  }

  // ---------- tornado ----------
  buildTornado() {
    const g = this.tornadoGroup = new THREE.Group(); this.scene.add(g);
    const H = this.funnelH = 640;
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 72, 64, true); cyl.translate(0, 0.5, 0);
    const shellMat = (opts) => new THREE.ShaderMaterial({
      uniforms: { ...this.common, rBase: { value: opts.rBase }, rTop: { value: opts.rTop }, alpha: { value: opts.alpha }, spin: { value: opts.spin }, cLow: { value: new THREE.Color(...opts.cLow) }, cHigh: { value: new THREE.Color(...opts.cHigh) }, Ht: { value: H }, seed: { value: opts.seed }, rough: { value: opts.rough } },
      vertexShader: NOISE + `
        uniform float time, rBase, rTop, Ht, seed, rough; uniform vec3 tornado;
        varying vec3 vN; varying vec3 vW; varying float vY; varying float vA;
        vec2 bend(float y){ return vec2(sin(y * 2.2 + time * 0.21 + seed), cos(y * 1.7 + time * 0.17 + seed)) * 26.0 * y * y + vec2(sin(time * 0.33), cos(time * 0.27)) * 10.0 * (1.0 - y); }
        void main(){
          float y = position.y; float a = atan(position.z, position.x);
          float prof = mix(rBase, rTop, pow(y, 2.3)) * (1.0 + 0.22 * smoothstep(0.0, 0.12, 0.12 - y) * 2.0);
          float bump = fbm3(vec3(cos(a) * 1.6, sin(a) * 1.6, y * 7.0 - time * 0.9 + seed)) - 0.5;
          float r = prof * (1.0 + bump * rough);
          vec2 c = bend(y);
          vec3 w = tornado + vec3(c.x + cos(a) * r, y * Ht, c.y + sin(a) * r);
          vN = normalize(vec3(cos(a), (rBase - rTop) / Ht * 3.0, sin(a))); vW = w; vY = y; vA = a;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: NOISE + FOG + `
        uniform float time, alpha, spin, seed, flash; uniform vec3 cLow, cHigh, sunDir, camPos;
        varying vec3 vN; varying vec3 vW; varying float vY; varying float vA;
        void main(){
          float a = vA - time * spin + vY * 9.0;
          vec3 q = vec3(cos(a) * 2.2, sin(a) * 2.2, vY * 16.0 - time * 1.4 + seed);
          float n = fbm3(q); float streak = fbm3(vec3(cos(a) * 6.0, sin(a) * 6.0, vY * 3.0 + seed));
          vec3 V = normalize(camPos - vW);
          float facing = abs(dot(normalize(vec3(vN.x, 0.0, vN.z)), normalize(vec3(V.x, 0.0, V.z))));
          float dens = 0.45 + 0.55 * smoothstep(0.3, 0.7, n * 0.75 + streak * 0.45);
          float aOut = alpha * dens * mix(0.25, 1.0, pow(facing, 0.8));
          aOut *= smoothstep(0.0, 0.04, vY) * (1.0 - smoothstep(0.82, 1.0, vY));
          float lit = 0.55 + 0.6 * max(dot(normalize(vec3(vN.x, 0.3, vN.z)), sunDir), 0.0);
          vec3 c = mix(cLow, cHigh, smoothstep(0.0, 0.35, vY)) * lit * (0.75 + 0.5 * n) + vec3(0.8, 0.85, 1.0) * flash * 0.5;
          c = applyFog(c, length(vW - camPos) * 0.85);
          gl_FragColor = vec4(c, clamp(aOut, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.funnels = [
      { rBase: 30, rTop: 170, alpha: 0.55, spin: 0.55, cLow: [0.52, 0.45, 0.37], cHigh: [0.60, 0.61, 0.63], seed: 3.1, rough: 0.45 },
      { rBase: 21, rTop: 125, alpha: 0.85, spin: 0.9, cLow: [0.48, 0.42, 0.36], cHigh: [0.70, 0.70, 0.71], seed: 7.7, rough: 0.3 },
      { rBase: 14, rTop: 90, alpha: 0.9, spin: 1.3, cLow: [0.40, 0.36, 0.32], cHigh: [0.58, 0.58, 0.60], seed: 1.3, rough: 0.2 },
    ].map((o, i) => { const m = new THREE.Mesh(cyl, shellMat(o)); m.frustumCulled = false; m.renderOrder = 5 - i; g.add(m); return m; });
    // dust and debris cloud at the base: soft camera-facing puffs
    const NP = 900; const pg = new THREE.BufferGeometry(); const pa = new Float32Array(NP * 4); const rr = T.rng(4);
    for (let i = 0; i < NP; i++) { pa[i * 4] = rr() * 6.283; pa[i * 4 + 1] = rr(); pa[i * 4 + 2] = rr(); pa[i * 4 + 3] = rr(); }
    pg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(NP * 3), 3)); pg.setAttribute('seed', new THREE.Float32BufferAttribute(pa, 4));
    const pm = this.dustMat = new THREE.ShaderMaterial({
      uniforms: { ...this.common, scale: { value: 800 } },
      vertexShader: `uniform float time, scale; uniform vec3 tornado; attribute vec4 seed; varying float vA; varying float vS; varying vec3 vW;
        void main(){
          float life = fract(seed.y + time * (0.03 + seed.z * 0.03));
          float r = mix(14.0, 95.0, pow(seed.z, 0.8)) * (0.7 + 0.6 * life);
          float ang = seed.x + time * (2.6 / (0.25 + r / 40.0)) ;
          float h = pow(life, 1.6) * mix(15.0, 130.0, seed.w) * (r < 45.0 ? 1.7 : 0.6);
          vec3 w = tornado + vec3(cos(ang) * r, h, sin(ang) * r);
          vW = w; vA = (1.0 - life) * smoothstep(0.0, 0.08, life); vS = seed.w;
          vec4 mv = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = min(scale * (14.0 + 22.0 * seed.w) / -mv.z, 700.0);
        }`,
      fragmentShader: NOISE + FOG + `uniform float flash; uniform vec3 camPos; varying float vA; varying float vS; varying vec3 vW;
        void main(){ vec2 p = gl_PointCoord - 0.5; float d = length(p) * 2.0; float n = n2(gl_PointCoord * 5.0 + vS * 40.0);
          float a = (1.0 - smoothstep(0.35, 1.0, d + (n - 0.5) * 0.5)) * vA * 0.62;
          vec3 c = mix(vec3(0.33, 0.27, 0.21), vec3(0.46, 0.42, 0.37), vS) * (0.8 + 0.3 * n) + flash * 0.3;
          c = applyFog(c, length(vW - camPos) * 0.85);
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    const dust = new THREE.Points(pg, pm); dust.frustumCulled = false; dust.renderOrder = 6; g.add(dust);
    // flying debris: boards, sheet metal, branches
    const ND = 420; const dg = new THREE.BoxGeometry(1, 1, 1);
    const deb = this.debris = new THREE.InstancedMesh(dg, new THREE.MeshStandardMaterial({ color: 0x3b332b, roughness: 0.9 }), ND);
    deb.frustumCulled = false; deb.castShadow = false; this.scene.add(deb);
    const cols = [0x3b332b, 0x6b5a45, 0x8d8f92, 0x2f3b24, 0x7a2a1c]; const cc = new THREE.Color();
    this.debrisSeed = []; for (let i = 0; i < ND; i++) { const s = { a: rr() * 6.28, r: 12 + Math.pow(rr(), 1.5) * 100, h: rr(), sx: 0.2 + rr() * 2.4, sy: 0.05 + rr() * 0.3, sz: 0.2 + rr() * 1.2, spin: rr() * 6 }; this.debrisSeed.push(s); cc.setHex(cols[i % cols.length]); deb.setColorAt(i, cc); }
    // ground skirt: a wide flat swirl of dust hugging the ground
    const skirtMat = new THREE.ShaderMaterial({ uniforms: { ...this.common }, vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: NOISE + FOG + `uniform float time; uniform vec3 camPos; varying vec2 vUv; varying vec3 vW; void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x) + time * 0.6 / (r + 0.2);
        float n = fbm2(vec2(cos(a), sin(a)) * 3.0 + r * 4.0 - time * 0.3); float al = smoothstep(1.0, 0.25, r) * smoothstep(0.0, 0.2, r) * smoothstep(0.35, 0.7, n) * 0.55;
        vec3 c = vec3(0.36, 0.31, 0.26) * (0.8 + 0.4 * n); c = applyFog(c, length(vW - camPos)); gl_FragColor = vec4(c, al);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const skirt = this.skirt = new THREE.Mesh(new THREE.CircleGeometry(130, 48), skirtMat); skirt.rotation.x = -Math.PI / 2; skirt.renderOrder = 7; skirt.frustumCulled = false; g.add(skirt);
    // lowered wall cloud right above the funnel
    const wallMat = new THREE.ShaderMaterial({ uniforms: { ...this.common }, vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: NOISE + FOG + `uniform float time, flash; uniform vec3 camPos; varying vec2 vUv; varying vec3 vW; void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x) + time * 0.12 / (r + 0.15);
        float n = fbm2(vec2(cos(a), sin(a)) * 2.0 + r * 3.0 + time * 0.02); float al = smoothstep(1.0, 0.45, r + (n - 0.5) * 0.4) * 0.95;
        vec3 c = mix(vec3(0.12, 0.13, 0.15), vec3(0.24, 0.25, 0.28), n) + flash * 0.4; c = applyFog(c, length(vW - camPos) * 0.7); gl_FragColor = vec4(c, al);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const wall = new THREE.Mesh(new THREE.CircleGeometry(900, 64), wallMat); wall.rotation.x = Math.PI / 2; wall.position.y = H * 0.93; wall.renderOrder = 2; wall.frustumCulled = false; g.add(wall);
  }

  // ---------- rain: curtains under the storm plus streaks around the camera ----------
  buildRain() {
    const curtainMat = new THREE.ShaderMaterial({ uniforms: { ...this.common }, vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: NOISE + FOG + `uniform float time, flash; uniform vec3 camPos; varying vec2 vUv; varying vec3 vW; void main(){
        float n = fbm2(vec2(vUv.x * 40.0, vUv.y * 2.0 + time * 0.8)); float streak = n2(vec2(vUv.x * 300.0, vUv.y * 6.0 + time * 3.0));
        float al = smoothstep(0.35, 0.8, n) * (0.55 + 0.45 * streak) * smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x) * smoothstep(1.0, 0.7, vUv.y) * 0.32;
        vec3 c = vec3(0.30, 0.33, 0.37) + flash * 0.5; c = applyFog(c, length(vW - camPos) * 0.6); gl_FragColor = vec4(c, al);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.curtains = new THREE.Group(); this.scene.add(this.curtains);
    for (let i = 0; i < 6; i++) { const arc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true, i * 0.9, 1.1), curtainMat); arc.geometry.translate(0, 0.5, 0); const R = 700 + i * 160; arc.scale.set(R, 620, R); arc.frustumCulled = false; arc.renderOrder = 1; this.curtains.add(arc); }
    // local rain streaks
    const NR = 6000; const rg = new THREE.BufferGeometry(); const rp = new Float32Array(NR * 6); const rr = T.rng(11);
    for (let i = 0; i < NR; i++) { const x = (rr() - 0.5) * 80, y = rr() * 40, z = (rr() - 0.5) * 80; rp.set([x, y, z, x, y - 0.9, z], i * 6); }
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    const rm = this.rainMat = new THREE.ShaderMaterial({ uniforms: { ...this.common, amount: { value: 0 }, wind: { value: new THREE.Vector2() } },
      vertexShader: `uniform float time, amount; uniform vec3 camPos; uniform vec2 wind; varying float vA; void main(){ vec3 p = position; float fall = mod(p.y - time * 22.0, 40.0); float top = mod(position.y + 0.9 - time * 22.0, 40.0);
        vec3 w = vec3(camPos.x + mod(p.x - camPos.x + 40.0, 80.0) - 40.0, camPos.y - 12.0 + fall, camPos.z + mod(p.z - camPos.z + 40.0, 80.0) - 40.0);
        w.xz += wind * (fall - top < 0.0 ? 0.0 : (gl_VertexID % 2 == 0 ? 0.0 : 0.04)) ;
        if (gl_VertexID % 2 == 1) { w.y += 0.9; w.xz -= wind * 0.045; }
        vA = step(fract(float(gl_VertexID / 2) * 0.618), amount);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: `uniform float flash; varying float vA; void main(){ if (vA < 0.5) discard; gl_FragColor = vec4(pow(vec3(0.62, 0.66, 0.72) + flash * 0.4, vec3(2.2)), 0.28);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`, transparent: true, depthWrite: false });
    const rain = new THREE.LineSegments(rg, rm); rain.frustumCulled = false; rain.renderOrder = 8; this.scene.add(rain);
    // lightning bolt mesh (rebuilt per strike)
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xeef3ff, transparent: true, opacity: 0, toneMapped: false, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    this.bolt.frustumCulled = false; this.scene.add(this.bolt);
  }
  strike(camPos) {
    const t = this.tornadoGroup.position; const a = Math.random() * 6.28, d = 300 + Math.random() * 900;
    const gx = t.x + Math.cos(a) * d, gz = t.z + Math.sin(a) * d; const gy = T.height(gx, gz);
    const pts = []; let x = gx + (Math.random() - 0.5) * 200, y = gy + 900, z = gz + (Math.random() - 0.5) * 200;
    const branch = [];
    while (y > gy) { const nx = x + (gx - x) * 0.12 + (Math.random() - 0.5) * 40, ny = y - 30 - Math.random() * 40, nz = z + (gz - z) * 0.12 + (Math.random() - 0.5) * 40; branch.push([x, y, z, nx, Math.max(ny, gy), nz]); if (Math.random() < 0.15) { let bx = nx, by = ny, bz = nz; for (let k = 0; k < 4; k++) { const ex = bx + (Math.random() - 0.5) * 60, ey = by - 25 - Math.random() * 25, ez = bz + (Math.random() - 0.5) * 60; branch.push([bx, by, bz, ex, ey, ez, 1]); bx = ex; by = ey; bz = ez; } } x = nx; y = ny; z = nz; }
    // ribbons facing the camera
    branch.forEach(([x0, y0, z0, x1, y1, z1, thin]) => { const w = thin ? 1.2 : 3.0; const dx = x1 - x0, dz = z1 - z0; const cx = camPos.x - x0, cz = camPos.z - z0; let sx = -cz, sz = cx; const l = Math.hypot(sx, sz) || 1; sx = sx / l * w; sz = sz / l * w; pts.push(x0 - sx, y0, z0 - sz, x0 + sx, y0, z0 + sz, x1 - sx, y1, z1 - sz, x0 + sx, y0, z0 + sz, x1 + sx, y1, z1 + sz, x1 - sx, y1, z1 - sz); });
    this.bolt.geometry.dispose(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); this.bolt.geometry = g;
    this.boltAge = 0; this.boltLight.position.set(gx, gy + 800, gz); this.boltLight.target.position.set(camPos.x, camPos.y, camPos.z);
    return Math.hypot(gx - camPos.x, gz - camPos.z);
  }

  // ---------- the player's truck ----------
  buildTruck() { this.truck = buildTruck(); this.scene.add(this.truck.root); }

  // ---------- environment light for reflections (from a copy of the sky) ----------
  buildEnv() {
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vD; void main(){ float h = vD.y; vec3 c = mix(vec3(0.42, 0.40, 0.34), vec3(0.78, 0.74, 0.64), smoothstep(-0.3, 0.0, h)); c = mix(c, vec3(0.30, 0.33, 0.38), smoothstep(0.05, 0.6, h)); gl_FragColor = vec4(c, 1.0); }` }));
    envScene.add(sky);
    this.scene.environment = pm.fromScene(envScene, 0.02).texture; pm.dispose();
  }

  // ---------- per frame ----------
  update(dt, s) {
    this.clock += dt; const C = this.common; C.time.value = this.clock;
    const cam = this.camera; C.camPos.value.copy(cam.position);
    C.tornado.value.copy(s.tornado.pos); C.tornadoStr.value = s.tornado.vnow / 80;
    this.sky.position.copy(cam.position);
    // shadows follow the camera
    const sp = cam.position; this.sun.position.set(sp.x + this.sunDir.x * 300, sp.y + this.sunDir.y * 300, sp.z + this.sunDir.z * 300); this.sun.target.position.copy(sp);
    // tornado
    const tg = this.tornadoGroup; tg.position.set(0, 0, 0); // shaders place it from the uniform
    this.skirt.position.set(s.tornado.pos.x, s.tornado.pos.y + 1.2, s.tornado.pos.z);
    tg.children.forEach(c => { if (c.geometry && c.geometry.type === 'CircleGeometry' && c !== this.skirt) c.position.set(s.tornado.pos.x, s.tornado.pos.y + this.funnelH * 0.93, s.tornado.pos.z); });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const tp = s.tornado.pos;
    this.debrisSeed.forEach((d, i) => { const life = (d.h + this.clock * 0.05) % 1; const r = d.r * (0.6 + 0.6 * life); const ang = d.a + this.clock * (2.4 / (0.3 + r / 35)); p.set(tp.x + Math.cos(ang) * r, tp.y + 2 + Math.pow(life, 1.3) * (r < 60 ? 320 : 90), tp.z + Math.sin(ang) * r); e.set(this.clock * d.spin, this.clock * d.spin * 0.7, i); q.setFromEuler(e); sc.set(d.sx, d.sy, d.sz); m.compose(p, q, sc); this.debris.setMatrixAt(i, m); });
    this.debris.instanceMatrix.needsUpdate = true;
    // rain curtains ride with the storm
    this.curtains.position.set(tp.x, tp.y - 20, tp.z); this.curtains.rotation.y = Math.atan2(s.tornado.vel.x, s.tornado.vel.z) + Math.PI * 0.3;
    const distT = Math.hypot(sp.x - tp.x, sp.z - tp.z);
    this.rainMat.uniforms.amount.value = THREE.MathUtils.clamp(1.15 - distT / 1100, 0.05, 0.95);
    this.rainMat.uniforms.wind.value.set(s.wind ? s.wind.x : 0, s.wind ? s.wind.z : 0);
    // windmills turn into the wind
    this.windmills.forEach(w => { w.fan.rotation.z += dt * (2 + 6 * C.tornadoStr.value * Math.max(0, 1 - Math.hypot(w.x - tp.x, w.z - tp.z) / 600)); });
    // lightning
    this.nextBolt -= dt;
    if (this.nextBolt <= 0) { this.nextBolt = 3 + Math.random() * 9; const d = this.strike(sp); this.flashT = 0; if (s.onThunder) s.onThunder(d); }
    if (this.boltAge !== undefined) { this.boltAge += dt; const a = this.boltAge; const f = a < 0.08 ? 1 : a < 0.14 ? 0.2 : a < 0.22 ? 0.8 : Math.max(0, 1 - (a - 0.22) * 4); this.bolt.material.opacity = f; this.flash = f * 0.55; this.boltLight.intensity = f * 3; if (a > 0.6) { this.bolt.material.opacity = 0; this.boltAge = undefined; this.flash = 0; this.boltLight.intensity = 0; } }
    C.flash.value = this.flash;
    // darken things as the storm gets closer
    const near = THREE.MathUtils.clamp(1 - distT / 1600, 0, 1);
    this.sun.intensity = 2.6 - near * 1.6; this.hemi.intensity = 0.55 - near * 0.15;
    this.renderer.toneMappingExposure = 1.0 - near * 0.15;
  }
  render() { this.renderer.render(this.scene, this.camera); }
}

function mergeGeoms(list) {
  let total = 0; list.forEach(g => { total += (g.index ? g.index.count : g.attributes.position.count); });
  const pos = new Float32Array(total * 3); let o = 0;
  list.forEach(g => { const ng = g.index ? g.toNonIndexed() : g; pos.set(ng.attributes.position.array, o); o += ng.attributes.position.array.length; });
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); return out;
}
