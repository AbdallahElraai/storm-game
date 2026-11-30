// Stormline touch controls: a stick on the left, drag anywhere on the right to look, and big buttons for the rest.
export const isTouch = () => /[?&]touch/.test(location.search) || ((matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window) && !/[?&]desktop/.test(location.search));

const BTN = [
  // id, label, which side group, shown when
  ['use', 'Use', 'act', c => !c.inTruck || c.cam],
  ['cam', 'Cam', 'act', c => true],
  ['e', 'E', 'act', c => c.canE],
  ['t', 'Gear', 'act', c => c.canT],
  ['x', 'Fix', 'act', c => c.canX],
  ['jump', 'Jump', 'act', c => !c.inTruck],
  ['jump', 'Brake', 'act', c => c.drive, 'brake'],
  ['run', 'Run', 'act', c => !c.inTruck],
  ['light', 'Light', 'act', c => !c.inTruck],
  ['lean', 'Radar', 'act', c => c.cab],
];

export class Touch {
  constructor() {
    this.stick = { x: 0, y: 0 }; this.sprint = false; this.onLook = null; this.onButton = null; this.ctx = {};
    const root = this.root = document.createElement('div'); root.id = 'touch';
    root.innerHTML = `<div id="tstick"><div id="tknob"></div></div><div id="tlook"></div><div id="tbtns"></div>
      <div id="ttop"><button data-b="menu">?</button><button data-b="quality">Gfx</button></div>`;
    document.body.appendChild(root);
    this.base = root.querySelector('#tstick'); this.knob = root.querySelector('#tknob'); this.btns = root.querySelector('#tbtns');
    this.btnEls = BTN.map(([id, label, , , key]) => { const b = document.createElement('button'); b.dataset.b = id; b.textContent = label; if (key) b.dataset.k = key; this.btns.appendChild(b); return b; });
    // stick
    let sid = null, cx = 0, cy = 0; const R = 56;
    const move = (t) => { let dx = t.clientX - cx, dy = t.clientY - cy; const d = Math.hypot(dx, dy); if (d > R) { dx *= R / d; dy *= R / d; } this.knob.style.transform = `translate(${dx}px,${dy}px)`; this.stick.x = dx / R; this.stick.y = -dy / R; };
    this.base.addEventListener('touchstart', e => { e.preventDefault(); const t = e.changedTouches[0]; sid = t.identifier; const r = this.base.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; move(t); }, { passive: false });
    const end = e => { for (const t of e.changedTouches) if (t.identifier === sid) { sid = null; this.stick.x = this.stick.y = 0; this.knob.style.transform = ''; } };
    // look: any finger on the right half that did not start on a button
    const look = root.querySelector('#tlook'); const fingers = new Map();
    look.addEventListener('touchstart', e => { e.preventDefault(); for (const t of e.changedTouches) fingers.set(t.identifier, [t.clientX, t.clientY]); }, { passive: false });
    addEventListener('touchmove', e => {
      for (const t of e.changedTouches) {
        if (t.identifier === sid) { e.preventDefault(); move(t); continue; }
        const f = fingers.get(t.identifier); if (!f) continue; e.preventDefault();
        const dx = t.clientX - f[0], dy = t.clientY - f[1]; f[0] = t.clientX; f[1] = t.clientY; if (this.onLook) this.onLook(dx, dy);
      }
    }, { passive: false });
    const lift = e => { end(e); for (const t of e.changedTouches) fingers.delete(t.identifier); };
    addEventListener('touchend', lift); addEventListener('touchcancel', lift);
    // buttons: press and release, and a drag that starts on a button also turns the view
    root.querySelectorAll('button[data-b]').forEach(b => {
      b.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); b.classList.add('down'); for (const t of e.changedTouches) fingers.set(t.identifier, [t.clientX, t.clientY]); if (this.onButton) this.onButton(b.dataset.b, true); this.refresh(); }, { passive: false });
      b.addEventListener('touchend', e => { e.preventDefault(); b.classList.remove('down'); if (this.onButton) this.onButton(b.dataset.b, false); this.refresh(); }, { passive: false });
      b.addEventListener('touchcancel', () => { b.classList.remove('down'); if (this.onButton) this.onButton(b.dataset.b, false); });
    });
    // phones in portrait get asked to turn sideways
    const orient = () => document.body.classList.toggle('portrait', innerHeight > innerWidth);
    addEventListener('resize', orient); orient();
  }
  show(on) { this.root.style.display = on ? 'block' : 'none'; }
  context(c) { // called every frame: show only the buttons that do something right now
    const k = JSON.stringify(c); if (k === this.ck) return; this.ck = k; this.ctx = c; this.refresh();
  }
  refresh() {
    const c = this.ctx;
    BTN.forEach(([id, , , when], i) => {
      const b = this.btnEls[i]; b.style.display = when(c) ? '' : 'none';
      if (id === 'cam') b.classList.toggle('on', !!c.cam);
      if (id === 'use') b.textContent = c.cam ? (c.rec ? 'Stop' : 'Rec') : 'Use';
      if (id === 'run') b.classList.toggle('on', this.sprint);
    });
  }
}
