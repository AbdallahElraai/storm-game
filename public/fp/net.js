// Stormline crew connection: one WebSocket to /fpws. Solo play never opens it.
export const JOBS = {
  driver: { name: 'Driver', job: 'Drives the truck. Gets the gauges and the dash radar.' },
  navigator: { name: 'Navigator', job: 'Front passenger. Map with the fastest road to the storm.' },
  radar: { name: 'Radar', job: 'Longer radar range, and tags the storm path for the whole crew.' },
  spotter: { name: 'Spotter', job: 'Binoculars. Warns the crew when the storm turns or a hazard is near.' },
  camera: { name: 'Camera operator', job: 'Video clips pay 50% more.' },
  probe: { name: 'Probe tech', job: 'Two extra probes, and probe hits and data pay 50% more.' },
  mechanic: { name: 'Mechanic and medic', job: 'Fixes the truck in the field and heals hurt friends.' },
};

export class Net {
  constructor() {
    this.ws = null; this.you = null; this.code = null; this.saveCode = null; this.host = null; this.seats = [null, null, null, null];
    this.players = new Map(); this.handlers = {}; this.open = false; this.hello = null; this.retry = 0; this.closedByUs = false;
    let t = localStorage.getItem('sl_token'); if (!t) { t = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); localStorage.setItem('sl_token', t); }
    this.token = t;
  }
  get isHost() { return this.you && this.host === this.you; }
  get truckOwner() { return this.seats[0] || this.host; }
  on(t, f) { this.handlers[t] = f; return this; }
  emit(t, ...a) { const f = this.handlers[t]; if (f) f(...a); }
  connect(hello) {
    this.hello = { ...hello, t: 'hello', token: this.token };
    return new Promise((res, rej) => {
      const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/fpws';
      const ws = this.ws = new WebSocket(url);
      let settled = false;
      ws.onopen = () => { this.open = true; this.retry = 0; ws.send(JSON.stringify(this.hello)); };
      ws.onerror = () => { if (!settled) { settled = true; rej(new Error('Could not reach the game server. Check your connection and try again.')); } };
      ws.onclose = () => {
        this.open = false;
        if (!settled) { settled = true; rej(new Error('The game server closed the connection.')); return; }
        if (this.closedByUs) return;
        this.emit('status', 'reconnecting');
        setTimeout(() => this.reconnect(), Math.min(8000, 800 * ++this.retry));
      };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.t === 'err') { if (!settled) { settled = true; rej(new Error(m.text)); } else this.emit('toast', m.text); return; }
        if (m.t === 'welcome') {
          this.you = m.you; this.code = m.code; this.saveCode = m.saveCode; this.host = m.host; this.seats = m.seats;
          this.players = new Map(m.players.map(p => [p.id, p]));
          // a rejoin goes to the same crew code from now on
          this.hello = { ...this.hello, act: 'join', code: m.code };
          if (!settled) { settled = true; res(m); } else this.emit('status', 'back', m);
          return;
        }
        this.dispatch(m);
      };
    });
  }
  reconnect() { if (this.closedByUs) return; this.connect(this.hello).catch(() => { this.emit('status', 'lost'); setTimeout(() => this.reconnect(), 4000); }); }
  dispatch(m) {
    switch (m.t) {
      case 'join': this.players.set(m.p.id, m.p); this.emit('join', m.p); break;
      case 'me': this.players.set(m.p.id, m.p); this.emit('me', m.p); break;
      case 'leave': this.players.delete(m.id); this.emit('leave', m.id); break;
      case 'host': this.host = m.id; this.emit('host', m); break;
      case 'seats': this.seats = m.seats; this.host = m.host; this.emit('seats', m.seats); break;
      case 'seatno': this.emit('seatno', m.i); break;
      default: this.emit(m.t, m);
    }
  }
  send(o) { if (this.ws && this.open) this.ws.send(JSON.stringify(o)); }
  state(s) { this.send({ t: 'st', s }); }
  storm(s) { this.send({ t: 'storm', s }); }
  truck(s) { this.send({ t: 'truck', s }); }
  seat(i) { this.send({ t: 'seat', i }); }
  save(d) { this.send({ t: 'save', d }); }
  op(o) { this.send({ t: 'op', o }); }
  ev(e) { this.send({ t: 'ev', e }); }
  me(p) { this.send({ t: 'me', ...p }); }
  close() { this.closedByUs = true; if (this.ws) this.ws.close(); }
}
