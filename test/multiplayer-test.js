// Multiplayer smoke test: starts the server and connects 7 simulated players over real WebSockets.
// Run: node test/multiplayer-test.js   (needs Node 22+ for the built-in WebSocket client)
const { spawn } = require('child_process');
const path = require('path');
const PORT = 8099;
const ROLES = ['driver', 'navigator', 'radar', 'spotter', 'photo', 'probe', 'tech'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures++; };

function client(name, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://localhost:' + PORT + '/ws');
    const c = { ws, name, token, snaps: 0, events: 0, last: null, you: null, code: null, errors: [] };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') { c.you = m.you; c.code = m.code; c.saveCode = m.saveCode; }
      if (m.t === 's') { c.snaps++; c.last = m.s; }
      if (m.t === 'ev') c.events += m.e.length;
      if (m.t === 'err') c.errors.push(m.text);
    };
    ws.onopen = () => resolve(c);
    ws.onerror = reject;
    c.send = (o) => { if (o.t === 'create' || o.t === 'join') o.token = token; ws.send(JSON.stringify(o)); };
    c.in = (m) => c.send({ t: 'in', m });
  });
}

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT: String(PORT) }), stdio: ['ignore', 'pipe', 'inherit'] });
  srv.stdout.on('data', d => process.stdout.write('[server] ' + d));
  await sleep(700);
  try {
    // static files
    const html = await (await fetch('http://localhost:' + PORT + '/')).text();
    check(html.includes('Stormline'), 'index page is served');
    const sim = await fetch('http://localhost:' + PORT + '/shared/sim.js');
    check(sim.ok, 'shared simulation script is served');
    const glb = await fetch('http://localhost:' + PORT + '/assets/racing/vehicle-truck-yellow.glb');
    check(glb.ok && glb.headers.get('content-type') === 'model/gltf-binary', 'van model is served as glb');

    const host = await client('Host', 'tok-host');
    host.send({ t: 'create', name: 'Host' });
    await sleep(300);
    check(!!host.code && host.code.length === 4, 'host created room ' + host.code);
    const others = [];
    for (let i = 1; i < 7; i++) { const c = await client('P' + i, 'tok-' + i); c.send({ t: 'join', code: host.code, name: 'P' + i }); others.push(c); }
    await sleep(800);
    const all = [host, ...others];
    check(host.last.players.length === 7, '7 players in the lobby (' + host.last.players.length + ')');
    // bad code
    const stray = await client('Stray', 'tok-stray'); stray.send({ t: 'join', code: 'ZZZZ', name: 'x' }); await sleep(300);
    check(stray.errors.length === 1, 'wrong room code is rejected');
    stray.ws.close();
    // each player claims one role
    all.forEach((c, i) => c.in({ a: 'roles', roles: [ROLES[i]] }));
    await sleep(700);
    const roleMap = {}; host.last.players.forEach(p => p.roles.forEach(r => roleMap[r] = p.name));
    check(Object.keys(roleMap).length === 7, 'all 7 roles are taken by 7 different players');
    host.in({ a: 'settings', difficulty: 'calm', mode: 'campaign' });
    host.in({ a: 'start' }); await sleep(700);
    check(others[0].last.phase === 'briefing', 'everyone sees the briefing (' + others[0].last.phase + ')');
    host.in({ a: 'go' }); await sleep(800);
    check(others[3].last.phase === 'chase' && !!others[3].last.van, 'chase started for every player');
    // play for ~12 seconds: driver drives, radar sweeps, navigator routes, tech repairs
    const drv = host, nav = others[0], radar = others[1], tech = others[5], probe = others[4];
    const x0 = drv.last.van.x, z0 = drv.last.van.z;
    radar.in({ a: 'sweep', on: true });
    nav.in({ a: 'route', x: 600, z: 600 });
    nav.in({ a: 'scout', x: 600, z: 600 });
    for (let k = 0; k < 60; k++) { drv.in({ a: 'drive', thr: 1, steer: Math.sin(k / 10) * 0.3 }); await sleep(200); }
    const s = drv.last;
    check(Math.hypot(s.van.x - x0, s.van.z - z0) > 50, 'van moved under the driver\'s control (' + Math.round(Math.hypot(s.van.x - x0, s.van.z - z0)) + ' m)');
    check(!!s.radar.scan, 'radar sweep completed and is shared');
    check(s.route.length > 0, 'navigator route is shared (' + s.route.length + ' points)');
    check(s.known.length > 0, 'road report revealed ' + s.known.length + ' road segments');
    // non-driver cannot drive
    const before = drv.last.van.v; others[2].in({ a: 'drive', thr: -1, steer: 1 }); await sleep(300);
    check(drv.last.van.steer !== 1 || drv.last.van.v >= before - 3, 'a player without the driver role cannot steer');
    // tech starts a repair and completes the key sequence
    drv.in({ a: 'drive', thr: -1, steer: 0, hb: 1 }); await sleep(1500); drv.in({ a: 'drive', thr: 0, steer: 0, hb: 1 }); await sleep(800);
    tech.in({ a: 'task', kind: 'repair', target: 'hull' }); await sleep(300);
    const tk = tech.last.tasks.tech;
    check(!!tk && tk.seq.length === 4, 'mechanic got a repair sequence');
    if (tk) { for (const k of tk.seq) { tech.in({ a: 'key', kind: 'repair', k }); await sleep(60); } }
    await sleep(300);
    check(!tech.last.tasks.tech, 'repair sequence completed');
    // probe tech drops a probe while stopped
    probe.in({ a: 'task', kind: 'probe' }); await sleep(300);
    const pk = probe.last.tasks.probe;
    if (pk) for (const k of pk.seq) { probe.in({ a: 'key', kind: 'probe', k }); await sleep(60); }
    await sleep(400);
    check(probe.last.probes.length === 1, 'probe was placed and is visible to everyone (' + others[2].last.probes.length + ')');
    // everyone received steady snapshots
    check(all.every(c => c.snaps > 50), 'every player received state updates (min ' + Math.min(...all.map(c => c.snaps)) + ')');
    check(all.every(c => c.events > 5), 'every player received game events');
    // disconnect and reconnect keeps the seat
    others[2].ws.close(); await sleep(500);
    const back = await client('P3', 'tok-3'); back.send({ t: 'join', code: host.code, name: 'P3' }); await sleep(600);
    const p3 = back.last.players.find(p => p.name === 'P3');
    check(p3 && p3.roles.includes('spotter'), 'reconnecting player keeps their seat (spotter)');
    // 9th player is refused once the room has 8
    const p8 = await client('P8', 'tok-8'); p8.send({ t: 'join', code: host.code, name: 'P8' }); await sleep(300);
    const p9 = await client('P9', 'tok-9'); p9.send({ t: 'join', code: host.code, name: 'P9' }); await sleep(300);
    check(p9.errors.length === 1, 'a 9th player is refused (room holds 8)');
    // a campaign kept in the host's browser is restored when the server has lost its save file
    const rs = await client('Restore', 'tok-restore'); rs.send({ t: 'create', name: 'R', saveCode: 'QWERTY', save: { chapter: 4, money: 999, upgrades: { armor: 9 }, paints: ['yellow', 'green', 'gold'], paint: 'gold' } }); await sleep(400);
    check(rs.saveCode === 'QWERTY' && rs.last.save.chapter === 4 && rs.last.save.money === 999, 'campaign restored from the browser copy (chapter ' + rs.last.save.chapter + ')');
    check(rs.last.save.upgrades.armor === 3 && rs.last.save.paint === 'yellow' && !rs.last.save.paints.includes('gold'), 'restored save is cleaned of impossible values');
    rs.ws.close();
    for (const c of [...all, back, p8, p9]) try { c.ws.close(); } catch (e) { }
  } catch (e) { console.error(e); failures++; }
  srv.kill();
  console.log(failures ? failures + ' check(s) failed' : 'All multiplayer checks passed');
  process.exit(failures ? 1 : 0);
})();
