// Stormline multiplayer server: static files + WebSocket rooms. No dependencies (Node 18+).
// Run: node server.js   then open http://localhost:8080   (PORT env var to change)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Sim = require('./shared/sim.js');
const crewRooms = require('./crew.js');

const PORT = +process.env.PORT || 8080;
const ROOT = __dirname;
const SAVE_DIR = path.join(ROOT, 'saves');
const MAX_PLAYERS = 8;
const TICK = 1 / 20;
fs.mkdirSync(SAVE_DIR, { recursive: true });
const crews = crewRooms(SAVE_DIR);

// ---------- static files ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveStatic(req, res) {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') url = '/index.html';
  if (url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok ' + rooms.size + ' rooms ' + crews.rooms.size + ' crews'); }
  if (url === '/leaderboard') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(readJSON(path.join(SAVE_DIR, '_leaderboard.json'), []))); }
  const base = url.startsWith('/shared/') ? ROOT : path.join(ROOT, 'public');
  const file = path.normalize(path.join(base, url));
  if (!file.startsWith(base)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
}
function readJSON(f, dflt) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return dflt; } }

// ---------- minimal WebSocket (RFC 6455, text frames) ----------
function wsAccept(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return null; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const ws = { socket, onmessage: null, onclose: null, open: true, buf: Buffer.alloc(0), frag: [] };
  ws.send = (str) => {
    if (!ws.open) return;
    const payload = Buffer.from(str);
    const len = payload.length;
    let head;
    if (len < 126) head = Buffer.from([0x81, len]);
    else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
    try { socket.write(Buffer.concat([head, payload])); } catch (e) { /* closed */ }
  };
  ws.close = () => { if (!ws.open) return; ws.open = false; try { socket.end(Buffer.from([0x88, 0])); } catch (e) { } if (ws.onclose) ws.onclose(); };
  socket.on('data', (chunk) => {
    ws.buf = Buffer.concat([ws.buf, chunk]);
    if (ws.buf.length > 1 << 20) return ws.close();
    while (ws.buf.length >= 2) {
      const b0 = ws.buf[0], b1 = ws.buf[1], fin = b0 & 0x80, op = b0 & 0x0f, masked = b1 & 0x80;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (ws.buf.length < 4) return; len = ws.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (ws.buf.length < 10) return; len = Number(ws.buf.readBigUInt64BE(2)); off = 10; }
      const need = off + (masked ? 4 : 0) + len;
      if (ws.buf.length < need) return;
      let data = ws.buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) { const m = ws.buf.subarray(off, off + 4); data = Buffer.from(data); for (let i = 0; i < data.length; i++) data[i] ^= m[i & 3]; }
      ws.buf = ws.buf.subarray(need);
      if (op === 8) return ws.close();
      if (op === 9) { try { socket.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); } catch (e) { } continue; }
      if (op === 10) continue;
      if (op === 1 || op === 0) { ws.frag.push(data); if (fin) { const msg = Buffer.concat(ws.frag).toString('utf8'); ws.frag = []; if (ws.onmessage) ws.onmessage(msg); } }
    }
  });
  socket.on('close', () => { if (ws.open) { ws.open = false; if (ws.onclose) ws.onclose(); } });
  socket.on('error', () => { });
  return ws;
}

// ---------- rooms ----------
const rooms = new Map(); // code -> room
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode(n) { let c; do { c = ''; for (let i = 0; i < n; i++) c += LETTERS[crypto.randomInt(LETTERS.length)]; } while (rooms.has(c)); return c; }
function saveFile(code) { return path.join(SAVE_DIR, code.replace(/[^A-Z0-9]/g, '') + '.json'); }

function createRoom(saveCode, backup) {
  const code = newCode(4);
  let save = null;
  const valid = saveCode && /^[A-Z0-9]{6}$/.test(saveCode);
  if (valid && fs.existsSync(saveFile(saveCode))) save = readJSON(saveFile(saveCode), null);
  // Free hosts can wipe the saves folder on restart, so the host's browser keeps a copy and sends it back.
  else if (valid && backup && typeof backup === 'object') save = Sim.sanitizeSave(backup);
  else saveCode = newCode(6);
  const game = new Sim.Game({ save: save || undefined, seed: crypto.randomInt(1, 1e9) });
  const room = { code, saveCode, game, clients: new Map(), lastSnap: 0, empty: 0 };
  room.timer = setInterval(() => stepRoom(room), TICK * 1000);
  rooms.set(code, room);
  console.log('room', code, 'created (save ' + saveCode + ')');
  return room;
}
function stepRoom(room) {
  const g = room.game;
  try { g.tick(TICK); } catch (e) { console.error('tick error', e); }
  const events = g.drain();
  if (events.length) {
    for (const e of events) if (e.type === 'save') persist(room);
    for (const [id, c] of room.clients) {
      const mine = events.filter(e => !e.to || e.to === id);
      if (mine.length) c.ws.send(JSON.stringify({ t: 'ev', e: mine }));
    }
  }
  room.lastSnap += TICK;
  const rate = g.phase === 'chase' ? 0.1 : 0.5;
  if (room.lastSnap >= rate) { room.lastSnap = 0; broadcast(room, { t: 's', s: g.snapshot() }); }
  if (room.clients.size === 0) { room.empty += TICK; if (room.empty > 120) { clearInterval(room.timer); rooms.delete(room.code); persist(room); console.log('room', room.code, 'closed'); } } else room.empty = 0;
}
function persist(room) {
  try {
    fs.writeFileSync(saveFile(room.saveCode), JSON.stringify(room.game.save));
    const r = room.game.result;
    if (r && r.seasonOver && !r._logged) {
      r._logged = true;
      const lb = readJSON(path.join(SAVE_DIR, '_leaderboard.json'), []);
      lb.push({ score: r.seasonOver.score, rounds: r.seasonOver.rounds, crew: r.players.map(p => p.name).join(', '), date: new Date().toISOString().slice(0, 10) });
      lb.sort((a, b) => b.score - a.score);
      fs.writeFileSync(path.join(SAVE_DIR, '_leaderboard.json'), JSON.stringify(lb.slice(0, 20)));
    }
  } catch (e) { console.error('save failed', e.message); }
}
function broadcast(room, obj) { const s = JSON.stringify(obj); for (const c of room.clients.values()) c.ws.send(s); }

// ---------- server ----------
const server = http.createServer(serveStatic);
server.on('upgrade', (req, socket) => {
  if (req.url.startsWith('/fpws')) { const w = wsAccept(req, socket); if (w) crews.attach(w); return; }
  if (!req.url.startsWith('/ws')) return socket.destroy();
  const ws = wsAccept(req, socket); if (!ws) return;
  let room = null, pid = null;
  ws.onmessage = (raw) => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'create' || m.t === 'join') {
      if (room) return;
      const name = String(m.name || 'Chaser').slice(0, 16);
      if (m.t === 'create') room = createRoom(String(m.saveCode || '').toUpperCase().trim(), m.save);
      else {
        room = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!room) { ws.send(JSON.stringify({ t: 'err', text: 'No room with that code. Check the code and try again.' })); room = null; return; }
      }
      // reconnect with the same token keeps your seat
      const token = String(m.token || '').slice(0, 40) || crypto.randomUUID();
      pid = 'p' + crypto.createHash('sha256').update(token).digest('hex').slice(0, 12); // ids are public in snapshots, tokens stay secret
      const existing = room.game.players[pid];
      if (!existing && Object.keys(room.game.players).length >= MAX_PLAYERS) { ws.send(JSON.stringify({ t: 'err', text: 'That crew is full (' + MAX_PLAYERS + ' players).' })); room = null; return; }
      if (existing) { clearTimeout(existing._drop); existing.name = name; }
      else room.game.addPlayer(pid, name);
      const old = room.clients.get(pid); if (old && old.ws !== ws) old.ws.close();
      room.clients.set(pid, { ws });
      ws.send(JSON.stringify({ t: 'welcome', you: pid, code: room.code, saveCode: room.saveCode }));
      ws.send(JSON.stringify({ t: 's', s: room.game.snapshot() }));
      return;
    }
    if (!room || !pid) return;
    if (m.t === 'in' && m.m) { try { room.game.handle(pid, m.m); } catch (e) { console.error('input error', e); } }
  };
  ws.onclose = () => {
    if (!room || !pid) return;
    const c = room.clients.get(pid); if (c && c.ws === ws) room.clients.delete(pid);
    const p = room.game.players[pid];
    if (p && !room.clients.has(pid)) p._drop = setTimeout(() => { if (!room.clients.has(pid)) room.game.removePlayer(pid); }, 30000);
  };
});
server.listen(PORT, '0.0.0.0', () => console.log('Stormline server on http://localhost:' + PORT));
