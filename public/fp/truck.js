// Stormline chase truck, built in code: outside body, wheels and a full cab interior for the first-person view.
// Local axes: +z forward, +y up, +x left (driver sits at +x). Origin is the centre of mass.
import * as THREE from 'three';

function rounded(w, h, d, r, mat) { // rounded box: w (x), h (y), d (z)
  const s = new THREE.Shape(); const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * Math.min(r, d / 4), bevelEnabled: true, bevelThickness: Math.min(r, d / 4), bevelSize: Math.min(r, d / 4) * 0.6, bevelSegments: 3, curveSegments: 4 });
  g.translate(0, 0, -(d - 2 * Math.min(r, d / 4)) / 2); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
}
function box(w, h, d, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; }
function rodBetween(a, b, r, mat) { const d = new THREE.Vector3().subVectors(b, a); const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), mat); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); m.castShadow = true; m.receiveShadow = true; return m; }

export function buildTruck(paintHex = 0xd8622a) {
  const root = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: paintHex, metalness: 0.35, roughness: 0.38, envMapIntensity: 1.0 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.75, metalness: 0.1 });
  const plastic = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.85 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.85, roughness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0d141b, metalness: 0.6, roughness: 0.08, envMapIntensity: 1.6 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.5 });
  const headlight = new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xfff2c8, emissiveIntensity: 0.6, roughness: 0.2 });
  const tail = new THREE.MeshStandardMaterial({ color: 0x7a0b0b, emissive: 0xff2010, emissiveIntensity: 0.25, roughness: 0.3 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xffa21a, emissive: 0xff8a00, emissiveIntensity: 0.4, roughness: 0.3 });

  const body = new THREE.Group(); body.position.y = -0.2; root.add(body); // body is the visual centre; COM sits a little above the chassis
  // ---- outside: lower body, hood, bed ----
  const lower = rounded(1.96, 0.62, 5.25, 0.12, paint); lower.position.set(0, 0.05, 0.05); body.add(lower);
  const hood = rounded(1.84, 0.26, 1.7, 0.1, paint); hood.position.set(0, 0.46, 1.72); hood.rotation.x = 0.06; body.add(hood);
  const grille = box(1.5, 0.42, 0.06, dark, 0, 0.2, 2.68); body.add(grille);
  for (let i = 0; i < 5; i++) body.add(box(1.4, 0.03, 0.02, trim, 0, 0.04 + i * 0.08, 2.715));
  const bumperF = rounded(2.02, 0.2, 0.26, 0.06, trim); bumperF.position.set(0, -0.2, 2.72); body.add(bumperF);
  const bumperR = rounded(2.0, 0.18, 0.22, 0.05, trim); bumperR.position.set(0, -0.18, -2.62); body.add(bumperR);
  [0.7, -0.7].forEach(x => { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 20), headlight); h.rotation.x = Math.PI / 2; h.position.set(x, 0.26, 2.69); body.add(h); body.add(box(0.1, 0.06, 0.04, amber, x * 1.25, 0.02, 2.7)); });
  [0.82, -0.82].forEach(x => body.add(box(0.2, 0.3, 0.04, tail, x, 0.2, -2.6)));
  // bed
  const bedFloor = box(1.8, 0.06, 2.05, dark, 0, 0.36, -1.5); body.add(bedFloor);
  [0.93, -0.93].forEach(x => { const side = rounded(0.1, 0.46, 2.15, 0.04, paint); side.position.set(x, 0.6, -1.5); body.add(side); });
  const gate = rounded(1.96, 0.46, 0.1, 0.04, paint); gate.position.set(0, 0.6, -2.56); body.add(gate);
  // gear in the bed: two cases and a strapped-down probe pod
  body.add(box(0.7, 0.34, 0.5, new THREE.MeshStandardMaterial({ color: 0x31404a, roughness: 0.6 }), 0.4, 0.56, -1.0));
  body.add(box(0.6, 0.28, 0.45, new THREE.MeshStandardMaterial({ color: 0x8c6d2f, roughness: 0.7 }), -0.45, 0.53, -1.9));
  const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.38, 0.35, 8), new THREE.MeshStandardMaterial({ color: 0xc9c9c2, metalness: 0.5, roughness: 0.4 })); pod.position.set(-0.4, 0.57, -0.95); pod.castShadow = true; body.add(pod);
  // wheel arches
  const archMat = dark;
  [[0.9, 1.62], [-0.9, 1.62], [0.9, -1.55], [-0.9, -1.55]].forEach(([x, z]) => { const a = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.07, 6, 16, Math.PI), archMat); a.position.set(x * 1.06, 0.0, z); a.rotation.y = Math.PI / 2; body.add(a); });

  // ---- cab shell (hidden when you sit inside) ----
  const shell = new THREE.Group(); body.add(shell);
  const cabBack = rounded(1.9, 0.82, 0.1, 0.05, paint); cabBack.position.set(0, 0.78, -0.42); shell.add(cabBack);
  const roof = rounded(1.84, 0.1, 1.35, 0.06, paint); roof.position.set(0, 1.42, 0.22); shell.add(roof);
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.78), glass); ws.position.set(0, 1.1, 1.06); ws.rotation.x = -0.52; shell.add(ws);
  const rw = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.5), glass); rw.position.set(0, 1.12, -0.475); rw.rotation.y = Math.PI; shell.add(rw);
  [0.94, -0.94].forEach(x => { const sw = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.55), glass); sw.position.set(x, 1.1, 0.3); sw.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2; shell.add(sw); });
  [[0.92, 1.0], [-0.92, 1.0]].forEach(([x]) => { shell.add(rodBetween(new THREE.Vector3(x, 0.72, 1.28), new THREE.Vector3(x * 0.98, 1.4, 0.88), 0.045, paint)); shell.add(rodBetween(new THREE.Vector3(x, 0.72, -0.42), new THREE.Vector3(x * 0.98, 1.4, -0.42), 0.05, paint)); });
  // roof gear: light bar, radar dome, antennas (visible from inside through the glass too)
  const lightbar = box(1.3, 0.1, 0.2, dark, 0, 1.53, 0.6); body.add(lightbar);
  for (let i = 0; i < 6; i++) body.add(box(0.16, 0.07, 0.03, i % 2 ? amber : headlight, -0.55 + i * 0.22, 1.53, 0.71));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), white); dome.position.set(0, 1.47, -0.05); dome.castShadow = true; body.add(dome);
  const domeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 24), dark); domeBase.position.set(0, 1.47, -0.05); body.add(domeBase);
  [0.7, -0.7].forEach(x => body.add(rodBetween(new THREE.Vector3(x, 1.47, -0.3), new THREE.Vector3(x * 1.05, 2.55, -0.45), 0.008, dark)));
  // side mirrors (outside the cab, seen from the driver's seat)
  [0.98, -0.98].forEach(x => { const s = x > 0 ? 1 : -1; body.add(rodBetween(new THREE.Vector3(x, 0.92, 1.02), new THREE.Vector3(x + s * 0.2, 1.02, 1.0), 0.02, dark)); const m = box(0.06, 0.26, 0.17, dark, x + s * 0.25, 1.04, 1.0); body.add(m); const face = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.23), new THREE.MeshStandardMaterial({ color: 0x9fb2c2, metalness: 1, roughness: 0.05 })); face.position.set(x + s * 0.25, 1.04, 0.91); face.rotation.y = Math.PI; body.add(face); });

  // ---- wheels ----
  const wheels = [];
  const tyreG = new THREE.CylinderGeometry(0.43, 0.43, 0.3, 28); tyreG.rotateZ(Math.PI / 2);
  const rimG = new THREE.CylinderGeometry(0.25, 0.25, 0.32, 12); rimG.rotateZ(Math.PI / 2);
  const tyreM = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92 });
  [[0.86, 1.62], [-0.86, 1.62], [0.86, -1.55], [-0.86, -1.55]].forEach(([x, z], i) => {
    const pivot = new THREE.Group(); pivot.position.set(x, -0.28, z); root.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    const t = new THREE.Mesh(tyreG, tyreM); t.castShadow = true; spin.add(t);
    const r = new THREE.Mesh(rimG, trim); spin.add(r);
    for (let k = 0; k < 5; k++) { const lug = box(0.33, 0.05, 0.05, trim); lug.rotation.x = k * Math.PI * 2 / 5; spin.add(lug); }
    wheels.push({ pivot, spin, front: i < 2, baseY: -0.28 });
  });

  // ---- cab interior ----
  const interior = new THREE.Group(); body.add(interior); interior.visible = false;
  const dash = new THREE.MeshStandardMaterial({ color: 0x2c2e32, roughness: 0.9, emissive: 0x0c0d0e });
  const seatM = new THREE.MeshStandardMaterial({ color: 0x4a4f56, roughness: 0.95, emissive: 0x0e0f10 });
  const head = new THREE.MeshStandardMaterial({ color: 0xa19d94, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x1c1b19 });
  // dashboard
  const dashTop = rounded(1.86, 0.18, 0.5, 0.06, dash); dashTop.position.set(0, 0.72, 0.86); dashTop.rotation.x = -0.12; interior.add(dashTop);
  const dashLow = box(1.86, 0.36, 0.3, dash, 0, 0.5, 0.78); interior.add(dashLow);
  const hoodCluster = rounded(0.56, 0.05, 0.22, 0.02, dash); hoodCluster.position.set(0.42, 0.95, 0.72); interior.add(hoodCluster);
  // gauge cluster canvas
  const gCanvas = document.createElement('canvas'); gCanvas.width = 512; gCanvas.height = 192;
  const gTex = new THREE.CanvasTexture(gCanvas); gTex.colorSpace = THREE.SRGBColorSpace; gTex.anisotropy = 4;
  const gauges = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.17), new THREE.MeshBasicMaterial({ map: gTex, toneMapped: false })); gauges.position.set(0.42, 0.84, 0.66); gauges.rotation.set(-0.46, Math.PI, 0, 'YXZ'); interior.add(gauges);
  const gaugeBack = box(0.54, 0.2, 0.06, dash, 0.42, 0.835, 0.70); gaugeBack.rotation.x = 0.46; interior.add(gaugeBack);
  // centre radar screen canvas
  const rCanvas = document.createElement('canvas'); rCanvas.width = 512; rCanvas.height = 320;
  const rTex = new THREE.CanvasTexture(rCanvas); rTex.colorSpace = THREE.SRGBColorSpace; rTex.anisotropy = 4;
  const tab = new THREE.Group(); tab.position.set(0.02, 0.98, 0.66); tab.rotation.set(-0.24, 2.61, 0, 'YXZ'); interior.add(tab);
  const screenFrame = rounded(0.42, 0.28, 0.03, 0.015, plastic); screenFrame.position.z = -0.02; tab.add(screenFrame);
  interior.add(rodBetween(new THREE.Vector3(0.02, 0.86, 0.70), new THREE.Vector3(0.02, 0.98, 0.68), 0.015, plastic));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.25), new THREE.MeshBasicMaterial({ map: rTex, toneMapped: false })); tab.add(screen);
  // radio and vents
  interior.add(box(0.3, 0.08, 0.04, new THREE.MeshBasicMaterial({ color: 0x9fe6c8 }), -0.08, 0.58, 0.625));
  [0.75, 0.1, -0.35, -0.75].forEach(x => interior.add(box(0.16, 0.06, 0.03, plastic, x, 0.7, 0.62)));
  // steering wheel
  const wheelG = new THREE.Group(); wheelG.position.set(0.42, 0.7, 0.42); wheelG.rotation.x = -1.05; interior.add(wheelG);
  const steer = new THREE.Group(); wheelG.add(steer);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 10, 40), new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.7 })); steer.add(rim);
  for (let k = 0; k < 3; k++) { const s = box(0.17, 0.03, 0.015, plastic); s.rotation.z = k * Math.PI * 2 / 3 - Math.PI / 2; s.position.set(Math.cos(k * Math.PI * 2 / 3 - Math.PI / 2) * 0.09, Math.sin(k * Math.PI * 2 / 3 - Math.PI / 2) * 0.09, 0); steer.add(s); }
  steer.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 16).rotateX(Math.PI / 2), plastic));
  interior.add(rodBetween(new THREE.Vector3(0.42, 0.7, 0.42), new THREE.Vector3(0.42, 0.55, 0.75), 0.035, plastic));
  // pillars, roof liner, door cards, seats, mirror
  [0.92, -0.92].forEach(x => { interior.add(rodBetween(new THREE.Vector3(x, 0.72, 1.24), new THREE.Vector3(x * 0.98, 1.52, 0.80), 0.05, paint)); interior.add(rodBetween(new THREE.Vector3(x, 0.72, -0.4), new THREE.Vector3(x * 0.98, 1.52, -0.4), 0.06, head)); });
  
  interior.add(rodBetween(new THREE.Vector3(-0.9, 1.5, 0.80), new THREE.Vector3(0.9, 1.5, 0.80), 0.045, paint));
  interior.add(box(1.86, 0.05, 0.06, paint, 0, 0.74, 1.12));
  [0.95, -0.95].forEach(x => { interior.add(box(0.06, 0.48, 1.3, dash, x, 0.5, 0.42)); interior.add(box(0.07, 0.05, 1.3, paint, x, 0.76, 0.42)); interior.add(box(0.04, 0.05, 0.25, trim, x * 0.97, 0.63, 0.55)); });
  interior.add(box(1.84, 0.82, 0.06, head, 0, 0.78, -0.43));
  const rwin = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.42), new THREE.MeshStandardMaterial({ color: 0x0b0f14, transparent: true, opacity: 0.25 })); rwin.position.set(0, 1.12, -0.395); interior.add(rwin);
  [0.42, -0.42].forEach(x => { interior.add(rounded(0.55, 0.14, 0.55, 0.05, seatM).translateX(x).translateY(0.28).translateZ(-0.05)); const back = rounded(0.52, 0.7, 0.14, 0.06, seatM); back.position.set(x, 0.66, -0.3); back.rotation.x = -0.15; interior.add(back); const hr = rounded(0.28, 0.18, 0.1, 0.04, seatM); hr.position.set(x, 1.1, -0.35); interior.add(hr); });
  const mirror = rounded(0.26, 0.08, 0.03, 0.02, plastic); mirror.position.set(0, 1.3, 0.78); interior.add(mirror);
  const mirFace = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.065), new THREE.MeshStandardMaterial({ color: 0x8ea2b3, metalness: 1, roughness: 0.08 })); mirFace.position.set(0, 1.3, 0.763); mirFace.rotation.y = Math.PI; interior.add(mirFace);
  interior.add(rodBetween(new THREE.Vector3(0, 1.38, 0.8), new THREE.Vector3(0, 1.32, 0.79), 0.012, plastic));
  // a hanging air freshener and a clipboard on the dash
  const fresh = box(0.05, 0.08, 0.005, new THREE.MeshStandardMaterial({ color: 0x3aa35b, roughness: 0.8 }), 0, 1.16, 0.78); interior.add(fresh);
  const clip = box(0.22, 0.01, 0.3, new THREE.MeshStandardMaterial({ color: 0xd9d4c4, roughness: 0.9 }), -0.55, 0.82, 0.88); clip.rotation.x = -0.12; interior.add(clip);
  // inside glass: a faint windscreen so the storm glares off it a little
  const wsIn = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 0.8), new THREE.MeshStandardMaterial({ color: 0x9fb4c4, transparent: true, opacity: 0.06, roughness: 0.05, metalness: 0.2, depthWrite: false })); wsIn.position.set(0, 1.08, 1.05); wsIn.rotation.x = -0.52; wsIn.rotation.y = Math.PI; interior.add(wsIn);
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  wsIn.castShadow = false; rwin.castShadow = false;

  const eye = new THREE.Vector3(0.42, 1.17, -0.02); // driver's eyes, body coordinates (body is offset -0.2)
  return {
    root, body, shell, interior, wheels, steer, gauges: { canvas: gCanvas, tex: gTex }, radar: { canvas: rCanvas, tex: rTex, mesh: screen },
    eyeLocal: new THREE.Vector3(eye.x, eye.y - 0.2, eye.z), screenLocal: new THREE.Vector3(0.02, 0.78, 0.66), screenNormal: new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(-0.24, 2.61, 0, 'YXZ')),
    setInside(v) { shell.visible = !v; interior.visible = v; },
  };
}

// draw speed + rpm dials
export function drawGauges(g, speedMs, rpm, fuel) {
  const c = g.canvas.getContext('2d'); const W = c.canvas.width, H = c.canvas.height;
  c.fillStyle = '#0b0c0e'; c.fillRect(0, 0, W, H);
  const dial = (cx, val, max, label, red) => {
    const r = 78; c.strokeStyle = '#2a2d33'; c.lineWidth = 3; c.beginPath(); c.arc(cx, 100, r + 6, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#121418'; c.beginPath(); c.arc(cx, 100, r + 4, 0, Math.PI * 2); c.fill();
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
