// Stormline crew rooms for the first-person game (path /fpws).
// The server is a relay with a memory: the room host's browser runs the storm and the crew's money and missions,
// whoever drives runs the truck, and each player runs their own body. The server keeps seats, the host, and the crew save.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX = 8;
const JOBS = ['driver', 'navigator', 'radar', 'spotter', 'camera', 'probe', 'mechanic'];
const SEATS = 4; // driver, passenger, two in the bed
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

module.exports = function crewRooms(SAVE_DIR) {
  const rooms = new Map();
  const newCode = (n, taken) => { let c; do { c = ''; for (let i = 0; i < n; i++) c += LETTERS[crypto.randomInt(LETTERS.length)]; } while (taken(c)); return c; };
  const saveFile = (sc) => path.join(SAVE_DIR, 'crew_' + sc.replace(/[^A-Z0-9]/g, '') + '.json');
  const clean = (o, max = 60000) => { try { const s = JSON.stringify(o); return s && s.length <= max ? JSON.parse(s) : null; } catch (e) { return null; } };
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);

  function persist(room) {
    if (!room.save) return;
    try { fs.writeFileSync(saveFile(room.saveCode), JSON.stringify(room.save)); } catch (e) { console.error('crew save failed', e.message); }
    room.saveDirty = false;
  }
  function info(c) { return { id: c.id, name: c.name, look: c.look, job: c.job }; }
  function send(c, o) { c.ws.send(JSON.stringify(o)); }
  function all(room, o, except) { const s = JSON.stringify(o); for (const c of room.clients.values()) if (c.id !== except) c.ws.send(s); }
  function seatsMsg(room) { return { t: 'seats', seats: room.seats, host: room.host }; }
  function pickHost(room) {
    if (room.clients.has(room.host)) return;
    const next = [...room.clients.values()].sort((a, b) => a.joined - b.joined)[0];
    room.host = next ? next.id : null;
    if (next) all(room, { t: 'host', id: room.host, save: room.save, storm: room.storm, truck: room.truck });
  }
  function create(saveCode, backup) {
    const code = newCode(4, c => rooms.has(c));
    let save = null;
    const valid = /^[A-Z0-9]{6}$/.test(saveCode || '');
    if (valid && fs.existsSync(saveFile(saveCode))) { try { save = JSON.parse(fs.readFileSync(saveFile(saveCode), 'utf8')); } catch (e) { save = null; } }
    // free hosts can wipe the disk on restart, so the host's browser keeps a copy and sends it back
    if (!save && valid && backup && typeof backup === 'object') save = clean(backup);
    if (!valid) saveCode = newCode(6, () => false);
    const room = { code, saveCode, clients: new Map(), host: null, seats: new Array(SEATS).fill(null), save, storm: null, truck: null, saveDirty: false, empty: 0 };
    room.timer = setInterval(() => {
      if (room.saveDirty) persist(room);
      if (room.clients.size === 0) { room.empty += 5; if (room.empty >= 120) { clearInterval(room.timer); persist(room); rooms.delete(code); console.log('crew', code, 'closed'); } } else room.empty = 0;
    }, 5000);
    rooms.set(code, room);
    console.log('crew', code, 'created (save ' + saveCode + ')');
    return room;
  }
  function leaveSeat(room, id) { let changed = false; room.seats = room.seats.map(s => { if (s === id) { changed = true; return null; } return s; }); return changed; }

  function attach(ws) {
    let room = null, me = null;
    ws.onmessage = (raw) => {
      let m; try { m = JSON.parse(raw); } catch (e) { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello') {
        if (room) return;
        if (m.act === 'create') room = create(str(m.saveCode, 6).toUpperCase().trim(), m.save);
        else { room = rooms.get(str(m.code, 8).toUpperCase().trim()); if (!room) { ws.send(JSON.stringify({ t: 'err', text: 'No crew with that code. Check the code and try again.' })); room = null; return; } }
        const token = str(m.token, 40) || crypto.randomUUID();
        const id = 'p' + crypto.createHash('sha256').update(token).digest('hex').slice(0, 10); // ids are public, tokens stay secret
        const old = room.clients.get(id);
        if (!old && room.clients.size >= MAX) { ws.send(JSON.stringify({ t: 'err', text: 'That crew is full (' + MAX + ' players).' })); room = null; return; }
        if (old) { clearTimeout(old.drop); if (old.ws !== ws) { old.ws.onclose = null; old.ws.close(); } }
        me = { id, ws, name: str(m.name, 16) || 'Chaser', look: clean(m.look, 2000) || {}, job: JOBS.includes(m.job) ? m.job : 'camera', joined: old ? old.joined : Date.now() };
        room.clients.set(id, me);
        if (!room.host) room.host = id;
        send(me, { t: 'welcome', you: id, code: room.code, saveCode: room.saveCode, host: room.host, save: room.save, storm: room.storm, truck: room.truck, seats: room.seats, players: [...room.clients.values()].map(info) });
        all(room, { t: 'join', p: info(me) }, id);
        return;
      }
      if (!room || !me || room.clients.get(me.id) !== me) return;
      const host = room.host === me.id;
      switch (m.t) {
        case 'st': if (m.s && typeof m.s === 'object') all(room, { t: 'st', id: me.id, s: m.s }, me.id); return;
        case 'storm': if (host && m.s) { room.storm = m.s; all(room, { t: 'storm', s: m.s }, me.id); } return;
        case 'truck': { const owner = room.seats[0] || room.host; if (owner === me.id && m.s) { room.truck = m.s; all(room, { t: 'truck', s: m.s, by: me.id }, me.id); } return; }
        case 'seat': {
          const i = m.i | 0;
          if (i < 0) { if (leaveSeat(room, me.id)) all(room, seatsMsg(room)); return; }
          if (i >= SEATS || room.seats[i]) { send(me, { t: 'seatno', i }); return; }
          leaveSeat(room, me.id); room.seats[i] = me.id; all(room, seatsMsg(room)); return;
        }
        case 'unseatall': if (host) { room.seats.fill(null); all(room, seatsMsg(room)); } return;
        case 'save': { if (!host) return; const d = clean(m.d); if (!d) return; room.save = d; room.saveDirty = true; all(room, { t: 'save', d }, me.id); return; }
        case 'op': { const h = room.clients.get(room.host); const o = clean(m.o, 4000); if (h && o) send(h, { t: 'op', o, from: me.id }); return; }
        case 'ev': { const e = clean(m.e, 4000); if (e) all(room, { t: 'ev', e, from: me.id }); return; }
        case 'me': { if (m.name != null) me.name = str(m.name, 16) || me.name; if (m.look) me.look = clean(m.look, 2000) || me.look; if (JOBS.includes(m.job)) me.job = m.job; all(room, { t: 'me', p: info(me) }); return; }
      }
    };
    ws.onclose = () => {
      if (!room || !me || room.clients.get(me.id) !== me) return;
      // a short grace period lets a phone that dropped its connection come back to the same seat
      me.drop = setTimeout(() => {
        if (room.clients.get(me.id) !== me) return;
        room.clients.delete(me.id);
        const seatChanged = leaveSeat(room, me.id);
        all(room, { t: 'leave', id: me.id });
        pickHost(room);
        if (seatChanged) all(room, seatsMsg(room));
      }, 8000);
    };
  }
  return { attach, rooms, JOBS };
};
