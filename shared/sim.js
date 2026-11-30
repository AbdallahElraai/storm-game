/* Stormline: shared, authoritative game simulation.
   Runs on the Node server (one Game per room) and in the browser for solo/offline play.
   Exports globalThis.StormSim in the browser and module.exports in Node. */
(function (root) {
  const Story = (typeof require !== 'undefined' && typeof module !== 'undefined') ? require('./story.js') : root.StormStory;

  // ---------- constants ----------
  const ROLES = ['driver', 'navigator', 'radar', 'spotter', 'photo', 'probe', 'tech'];
  const ROLE_INFO = {
    driver: { name: 'Driver', key: '1', job: 'Drive the van. Follow the route, dodge hazards, get close and get out.' },
    navigator: { name: 'Navigator', key: '2', job: 'Plan routes on the map, scout road reports for floods and closures, pick the shelter.' },
    radar: { name: 'Radar', key: '3', job: 'Charge radar sweeps and tag the hook echo so the crew can see where the tornado will go.' },
    spotter: { name: 'Spotter', key: '4', job: 'Use binoculars to tag hazards before the van hits them, and confirm funnels.' },
    photo: { name: 'Photographer', key: '5', job: 'Frame the tornado, nail the focus and shoot. Better photos mean more funding.' },
    probe: { name: 'Probe Tech', key: '6', job: 'When the van stops in the tornado path, arm and drop probes. Direct hits are huge.' },
    tech: { name: 'Mechanic / Medic', key: '7', job: 'Repair the engine, tires, glass and radar dish, and calm shaken crewmates.' },
  };
  const TILE = 12, N = 96, SIZE = TILE * N;
  const LINES = []; for (let i = 4; i < N; i += 8) LINES.push(i); // 12 road lines each way
  const NL = LINES.length;
  const DIFF = {
    calm: { name: 'Calm', dmg: 0.6, speed: 0.85, ef: -1, dp: 0.8, time: 60, money: 0.9 },
    severe: { name: 'Severe', dmg: 1.0, speed: 1.0, ef: 0, dp: 1.0, time: 0, money: 1.0 },
    extreme: { name: 'Extreme', dmg: 1.5, speed: 1.2, ef: 1, dp: 1.4, time: -30, money: 1.35 },
  };
  const UPGRADES = {
    armor: { name: 'Armor plating', desc: '+25 max hull', cost: [400, 800, 1400] },
    engine: { name: 'Turbo engine', desc: '+3 m/s top speed', cost: [350, 750, 1300] },
    dish: { name: 'Doppler dish', desc: 'Faster sweeps, longer range', cost: [300, 650, 1100] },
    probes: { name: 'Probe rack', desc: '+1 probe per chase', cost: [300, 700, 1200] },
    toolkit: { name: 'Toolkit', desc: 'Repairs and first aid work faster', cost: [300, 700] },
    lights: { name: 'Light bar', desc: 'See farther at night and in rain', cost: [250, 600] },
  };
  const PAINTS = ['yellow', 'green', 'purple'];
  const GRADES = [['S', 0.9], ['A', 0.75], ['B', 0.55], ['C', 0.35], ['D', 0]];
  const gradeOf = q => GRADES.find(g => q >= g[1])[0];
  const gradeRank = g => 'DCBAS'.indexOf(g);
  const ARROWS = ['U', 'D', 'L', 'R'];

  // ---------- helpers ----------
  function rng(seed) { let a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
  const r1 = v => Math.round(v * 10) / 10;
  const nodeX = i => (LINES[i] + 0.5) * TILE;
  const tileOf = v => Math.floor(v / TILE);

  // ---------- world generation (deterministic from seed, so clients rebuild it) ----------
  function genWorld(seed, mods) {
    const R = rng(seed * 7919 + 13);
    const segH = [], segV = []; // status: 0 closed, 1 paved, 2 dirt, 3 flooded
    const flood = mods.includes('flood');
    for (let i = 0; i < NL - 1; i++) { segH.push([]); for (let j = 0; j < NL; j++) segH[i].push(pickSeg()); }
    for (let i = 0; i < NL; i++) { segV.push([]); for (let j = 0; j < NL - 1; j++) segV[i].push(pickSeg()); }
    function pickSeg() { const r = R(); if (r < 0.08) return 0; if (flood && r < 0.26) return 3; if (r < (flood ? 0.4 : 0.24)) return 2; return 1; }
    // towns at intersections (base Kessel Flats in the east, shelters elsewhere)
    const towns = [];
    const used = new Set();
    function addTown(i, j, name, base) {
      used.add(i + ',' + j); towns.push({ name, i, j, x: nodeX(i), z: nodeX(j), base });
      // keep all roads around a town open and paved
      if (i > 0) segH[i - 1][j] = 1; if (i < NL - 1) segH[i][j] = 1; if (j > 0) segV[i][j - 1] = 1; if (j < NL - 1) segV[i][j] = 1;
    }
    addTown(9 + Math.floor(R() * 2), 4 + Math.floor(R() * 4), 'Kessel Flats', true);
    const names = Story.TOWN_NAMES.slice(1);
    let tries = 0;
    while (towns.length < 4 && tries++ < 200) {
      const i = 1 + Math.floor(R() * (NL - 2)), j = 1 + Math.floor(R() * (NL - 2));
      if (towns.some(t => Math.abs(t.i - i) + Math.abs(t.j - j) < 4)) continue;
      addTown(i, j, names[towns.length - 1], false);
    }
    // road tiles
    const road = new Uint8Array(N * N);
    for (const L of LINES) for (let k = 0; k < N; k++) { road[L * N + k] = 1; road[k * N + L] = 1; }
    for (let i = 0; i < NL - 1; i++) for (let j = 0; j < NL; j++) { const s = segH[i][j]; if (s > 1) for (let x = LINES[i] + 1; x < LINES[i + 1]; x++) road[x * N + LINES[j]] = s; }
    for (let i = 0; i < NL; i++) for (let j = 0; j < NL - 1; j++) { const s = segV[i][j]; if (s > 1) for (let z = LINES[j] + 1; z < LINES[j + 1]; z++) road[LINES[i] * N + z] = s; }
    // barriers on closed segments
    const barriers = [];
    for (let i = 0; i < NL - 1; i++) for (let j = 0; j < NL; j++) if (segH[i][j] === 0) barriers.push({ x: (nodeX(i) + nodeX(i + 1)) / 2, z: nodeX(j), rot: 0, seg: 'h' + i + '_' + j });
    for (let i = 0; i < NL; i++) for (let j = 0; j < NL - 1; j++) if (segV[i][j] === 0) barriers.push({ x: nodeX(i), z: (nodeX(j) + nodeX(j + 1)) / 2, rot: 1, seg: 'v' + i + '_' + j });
    // buildings and trees
    const solid = new Uint8Array(N * N);
    const buildings = [];
    const isRoad = (x, z) => x >= 0 && z >= 0 && x < N && z < N && road[x * N + z] > 0;
    for (const t of towns) {
      const cx = LINES[t.i], cz = LINES[t.j];
      for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
        const x = cx + dx, z = cz + dz; if (isRoad(x, z) || x < 0 || z < 0 || x >= N || z >= N) continue;
        if (R() < (t.base ? 0.75 : 0.55)) { solid[x * N + z] = 1; buildings.push({ x, z, kind: dx === 1 && dz === 1 ? 'garage' : 'house' + Math.floor(R() * 4), rot: Math.floor(R() * 4) }); }
      }
    }
    // farms scattered near roads
    for (let k = 0; k < 70; k++) {
      const L = LINES[Math.floor(R() * NL)], along = Math.floor(R() * N), side = R() < 0.5 ? -1 : 1;
      const x = R() < 0.5 ? L + side : along, z = x === along ? L + side : along;
      if (x < 0 || z < 0 || x >= N || z >= N || isRoad(x, z) || solid[x * N + z]) continue;
      solid[x * N + z] = 1; buildings.push({ x, z, kind: R() < 0.5 ? 'farm' : 'house' + Math.floor(R() * 4), rot: Math.floor(R() * 4) });
    }
    const trees = [];
    for (let k = 0; k < 900; k++) {
      // clustered groves
      const gx = R() * N, gz = R() * N, n = 1 + Math.floor(R() * 6);
      for (let m = 0; m < n; m++) {
        const x = gx + (R() - 0.5) * 6, z = gz + (R() - 0.5) * 6, tx = Math.floor(x), tz = Math.floor(z);
        if (tx < 0 || tz < 0 || tx >= N || tz >= N || isRoad(tx, tz) || solid[tx * N + tz]) continue;
        trees.push({ x: x * TILE, z: z * TILE, s: 0.7 + R() * 0.8, k: Math.floor(R() * 3) });
      }
      if (trees.length > 1400) break;
    }
    const hills = []; for (let k = 0; k < 14; k++) hills.push({ x: (R() < 0.5 ? -1 : 1) * (60 + R() * 200) + (R() < 0.5 ? 0 : SIZE), z: R() * SIZE, s: 40 + R() * 60 });
    return { seed, N, TILE, SIZE, LINES, segH, segV, road, solid, towns, buildings, trees, barriers, hills };
  }
  function segStatusAt(w, x, z) { const t = w.road[clamp(tileOf(x), 0, N - 1) * N + clamp(tileOf(z), 0, N - 1)]; return t; }

  // A* over the intersection grid. known: optional Set of scouted segment ids; unknown segments count as paved.
  function findRoute(w, sx, sz, tx, tz, known, avoid) {
    function nearestNode(x, z) { let bi = 0, bj = 0, bd = 1e9; for (let i = 0; i < NL; i++) for (let j = 0; j < NL; j++) { const d = dist(x, z, nodeX(i), nodeX(j)); if (d < bd) { bd = d; bi = i; bj = j; } } return [bi, bj]; }
    const [si, sj] = nearestNode(sx, sz), [ti, tj] = nearestNode(tx, tz);
    const key = (i, j) => i * NL + j;
    const costOf = (s, id) => { const st = known ? (known.has(id) ? s : 1) : s; if (avoid && avoid(id)) return 30; return st === 0 ? 1e6 : st === 1 ? 1 : st === 2 ? 1.6 : 5; };
    const g = new Map([[key(si, sj), 0]]), prev = new Map(), open = [[si, sj]];
    const closed = new Set();
    while (open.length) {
      let bi = 0, bf = 1e18;
      for (let k = 0; k < open.length; k++) { const [i, j] = open[k]; const f = g.get(key(i, j)) + (Math.abs(i - ti) + Math.abs(j - tj)) * 8 * TILE; if (f < bf) { bf = f; bi = k; } }
      const [i, j] = open.splice(bi, 1)[0]; const ck = key(i, j);
      if (closed.has(ck)) continue; closed.add(ck);
      if (i === ti && j === tj) break;
      const nb = [];
      if (i > 0) nb.push([i - 1, j, w.segH[i - 1][j], 'h' + (i - 1) + '_' + j]);
      if (i < NL - 1) nb.push([i + 1, j, w.segH[i][j], 'h' + i + '_' + j]);
      if (j > 0) nb.push([i, j - 1, w.segV[i][j - 1], 'v' + i + '_' + (j - 1)]);
      if (j < NL - 1) nb.push([i, j + 1, w.segV[i][j], 'v' + i + '_' + j]);
      for (const [ni, nj, s, id] of nb) {
        const c = costOf(s, id); if (c >= 1e6) continue;
        const ng = g.get(ck) + c * 8 * TILE, nk = key(ni, nj);
        if (!g.has(nk) || ng < g.get(nk)) { g.set(nk, ng); prev.set(nk, ck); open.push([ni, nj]); }
      }
    }
    const path = []; let k = key(ti, tj);
    if (!prev.has(k) && k !== key(si, sj)) return [{ x: tx, z: tz }];
    while (k !== undefined) { path.unshift({ x: nodeX(Math.floor(k / NL)), z: nodeX(k % NL) }); if (k === key(si, sj)) break; k = prev.get(k); }
    path.push({ x: tx, z: tz });
    return path.slice(0, 40);
  }

  // ---------- Game ----------
  class Game {
    constructor(opts) {
      opts = opts || {};
      this.mode = opts.mode || 'campaign'; // campaign | quick | season
      this.difficulty = opts.difficulty || 'severe';
      this.save = Object.assign({ chapter: 1, money: 300, upgrades: {}, trust: 0, totalDp: 0, paint: 'yellow', paints: ['yellow'], rival: 0, noRival: 0, done: [], seasonRound: 0, seasonScore: 0, best: [] }, opts.save || {});
      this.players = {}; // id -> {id,name,roles:[],color}
      this.phase = 'lobby';
      this.t = 0; this.seq = 1; this.out = []; this.tick_n = 0;
      this.vote = null; this.ending = null; this.result = null;
      this.hostId = null;
      this.seedBase = opts.seed || (Date.now() % 100000);
      this.runCount = 0;
    }
    // --- players ---
    addPlayer(id, name) {
      const colors = ['#ffcf3f', '#4fd1ff', '#ff6b6b', '#7dff8a', '#c58bff', '#ff9f43', '#f0f0f0', '#ff7ae0'];
      const used = Object.values(this.players).map(p => p.color);
      this.players[id] = { id, name: (name || 'Chaser').slice(0, 16), roles: [], color: colors.find(c => !used.includes(c)) || '#fff', stats: { dp: 0 } };
      if (!this.hostId) this.hostId = id;
      this.radio('system', this.players[id].name + ' joined the crew.');
    }
    removePlayer(id) {
      const p = this.players[id]; if (!p) return;
      delete this.players[id];
      if (this.hostId === id) this.hostId = Object.keys(this.players)[0] || null;
      this.radio('system', p.name + ' left. Their seat is on autopilot.');
    }
    roleOwner(role) { for (const id in this.players) if (this.players[id].roles.includes(role)) return id; return null; }
    has(id, role) { const p = this.players[id]; return !!(p && p.roles.includes(role)) && !(this.crew && this.crew[role].shaken > 0); }
    autoAssign() {
      const ids = Object.keys(this.players); if (!ids.length) return;
      ids.forEach(id => this.players[id].roles = []);
      ROLES.forEach((r, k) => this.players[ids[k % ids.length]].roles.push(r));
    }
    radio(who, text, kind) { this.out.push({ type: 'radio', who, text, kind: kind || 'info', t: r1(this.t) }); }
    upg(k) { return this.save.upgrades[k] || 0; }

    // --- input ---
    handle(id, m) {
      const p = this.players[id]; if (!p || !m || typeof m.a !== 'string') return;
      const host = id === this.hostId;
      switch (m.a) {
        case 'name': p.name = String(m.name || '').slice(0, 16) || p.name; return;
        case 'roles': if (this.phase === 'chase') return; p.roles = (Array.isArray(m.roles) ? m.roles : []).filter(r => ROLES.includes(r));
          // a role belongs to one player: take it from others
          for (const o in this.players) if (o !== id) this.players[o].roles = this.players[o].roles.filter(r => !p.roles.includes(r)); return;
        case 'autoassign': if (host) this.autoAssign(); return;
        case 'settings': if (host && this.phase === 'lobby') { if (DIFF[m.difficulty]) this.difficulty = m.difficulty; if (['campaign', 'quick', 'season'].includes(m.mode)) this.mode = m.mode; } return;
        case 'start': if (host && ['lobby', 'garage', 'debrief'].includes(this.phase)) this.toBriefing(); return;
        case 'go': if (host && this.phase === 'briefing') this.startChase(); return;
        case 'debrief_done': if (host && this.phase === 'debrief') this.toGarage(); return;
        case 'buy': this.buy(m.k); return;
        case 'paint': if (this.save.paints.includes(m.paint)) this.save.paint = m.paint; return;
        case 'vote': if (this.vote && this.phase === 'garage' && (m.opt === 0 || m.opt === 1)) { this.vote.votes[id] = m.opt; this.checkVote(); } return;
        case 'tolobby': if (host && ['ending', 'garage', 'debrief'].includes(this.phase)) { this.phase = 'lobby'; } return;
        case 'chat': this.out.push({ type: 'chat', from: p.name, color: p.color, text: String(m.text || '').slice(0, 80) }); return;
      }
      if (this.phase !== 'chase') return;
      this.chaseInput(id, p, m);
    }

    // ---------- phases ----------
    chapterDef() {
      if (this.mode === 'campaign') return Story.CHAPTERS[clamp(this.save.chapter, 1, 8) - 1];
      // quick chase / storm season: generated missions
      const R = rng(this.seedBase + this.runCount * 31 + 7);
      const round = this.mode === 'season' ? this.save.seasonRound + 1 : 1;
      const modPool = ['hail', 'night', 'flood', 'rival'];
      const mods = []; const nm = this.mode === 'season' ? Math.min(3, Math.floor(round / 2)) : Math.floor(R() * 2);
      for (let k = 0; k < nm; k++) { const md = modPool[Math.floor(R() * modPool.length)]; if (!mods.includes(md)) mods.push(md); }
      const efMax = clamp(1 + Math.floor(round / 2) + Math.floor(R() * 2), 1, 5);
      const objs = [{ type: 'dp', n: 140 + round * 50 }];
      const extra = [{ type: 'photo', n: 1 + Math.floor(round / 3), grade: 'B' }, { type: 'probeHit', n: 1 }, { type: 'confirm', n: 2 }, { type: 'tag', n: 2 }];
      objs.push(extra[Math.floor(R() * extra.length)]);
      if (mods.includes('rival') && R() < 0.5) objs.push({ type: 'beatRival' });
      objs.push({ type: 'extract' });
      const title = this.mode === 'season' ? 'Storm Season, round ' + round : 'Quick Chase';
      return { id: 0, title, subtitle: mods.length ? 'Conditions: ' + mods.join(', ') : 'Clear roads, angry sky', brief: [['mara', this.mode === 'season' ? 'Another day, another storm. How long can this crew keep going?' : 'A fresh storm on fresh roads. Go get it.']], objectives: objs, storms: 1 + (round > 2 ? 1 : 0), maxStorms: 2 + (round > 4 ? 1 : 0), ef: [Math.max(0, efMax - 2), efMax], time: 420, mods };
    }
    toBriefing() {
      if (!Object.values(this.players).some(p => p.roles.length)) this.autoAssign();
      if (this.phase === 'garage' && this.vote && !this.vote.done) this.resolveVote(true);
      const def = this.chapterDef();
      this.def = def;
      this.phase = 'briefing';
      this.runCount++;
      this.mission = { seed: (this.seedBase + this.runCount * 1013) % 1000003, title: def.title, subtitle: def.subtitle, chapter: def.id, brief: def.brief, mods: def.mods.slice(), objectives: def.objectives.map(o => Object.assign({ done: false }, o)), difficulty: this.difficulty, mode: this.mode };
      if (this.save.noRival) this.mission.mods = this.mission.mods.filter(x => x !== 'rival');
      if (def.id === 7 && this.save.noRival) this.mission.objectives = this.mission.objectives.filter(o => o.type !== 'beatRival');
    }
    startChase() {
      const def = this.def, D = DIFF[this.difficulty];
      this.world = genWorld(this.mission.seed, this.mission.mods);
      const w = this.world;
      const home = w.towns[0];
      this.R = rng(this.mission.seed + 99);
      this.phase = 'chase'; this.t = 0;
      this.timeLimit = def.time + D.time;
      const maxHp = 100 + 25 * this.upg('armor');
      this.van = { x: home.x - 14, z: home.z, h: -Math.PI / 2, v: 0, hp: maxHp, maxHp, boost: 100, parts: { engine: 100, tires: 100, glass: 100, dish: 100 }, probes: 3 + this.upg('probes'), steer: 0, thr: 0, hb: 0, bst: 0 };
      this.crew = {}; ROLES.forEach(r => this.crew[r] = { shaken: 0 });
      this.storms = []; this.hazards = []; this.probes = []; this.tasks = {}; this.route = []; this.known = new Set(); this.pings = [];
      this.radarS = { charge: 0, holding: false, scan: null, lockout: 0, botT: 6 };
      this.forecast = {}; this.confirmed = 0; this.lastConfirm = {}; this.lastTag = {};
      this.dp = 0; this.dpLog = { radar: 0, spotter: 0, photo: 0, probe: 0, daring: 0, bonus: 0 };
      this.photos = []; this.counts = { tag: 0, confirm: 0, probeHit: 0, hazard: 0, wandererHit: 0, scoops: 0, rivalScoops: 0, closest: 9999 };
      this.touchSeq = 1; this.botTimers = {}; this.events = [];
      for (const id in this.players) this.players[id].stats = { dp: 0, actions: 0 };
      this.stormBudget = def.maxStorms; this.spawned = 0;
      for (let k = 0; k < def.storms; k++) this.spawnStorm(k === 0 ? 0.35 : 0.7);
      this.rival = this.mission.mods.includes('rival') ? { x: w.towns[1 % w.towns.length].x, z: w.towns[1 % w.towns.length].z + 10, h: 0, v: 0, route: [], rt: 0 } : null;
      this.night = this.mission.mods.includes('night');
      this.hazT = 6; this.daringT = 0; this.leftTown = false; this.extractT = 0; this.extractReq = false; this.warnedSundown = false;
      this.radio('mara', 'You are rolling. ' + (this.mission.objectives.filter(o => o.type !== 'extract').length) + ' objectives, then get to a shelter flag.');
    }
    spawnStorm(dev) {
      const R = this.R, D = DIFF[this.difficulty], def = this.def;
      const wanderer = this.mission.mods.includes('wanderer') && this.spawned === 0;
      // spawn on the west / southwest edge, travel east-northeast
      const z = SIZE * (0.2 + R() * 0.6), x = -60 - R() * 80;
      const ang = (-0.25 + R() * 0.5); // radians off due east
      const spd = (wanderer ? 5.2 : 5 + R() * 3.5) * D.speed;
      const name = wanderer ? 'The Wanderer' : Story.STORM_NAMES[Math.floor(R() * Story.STORM_NAMES.length)];
      this.storms.push({ id: this.seq++, name, x, z, vx: Math.cos(ang) * spd, vz: Math.sin(ang) * spd, r: wanderer ? 320 : 200 + R() * 80, age: dev ? 60 * (1 - dev) : 0, wanderer,
        tor: { on: false, x, z, ef: 0, r: 0, t: 0, dur: 0, cd: 25 + R() * 25 - (dev ? 15 : 0), id: 0, pre: 0 }, wob: R() * 10 });
      this.spawned++;
    }

    // ---------- chase input ----------
    chaseInput(id, p, m) {
      const v = this.van, crew = this.crew;
      const okRole = r => p.roles.includes(r);
      const shaken = r => crew[r].shaken > 0;
      const act = (r) => okRole(r) && !shaken(r);
      switch (m.a) {
        case 'drive': if (!act('driver')) return; v.thr = clamp(+m.thr || 0, -1, 1); v.steer = clamp(+m.steer || 0, -1, 1); v.hb = m.hb ? 1 : 0; v.bst = m.bst ? 1 : 0; this.drvHuman = this.t; return;
        case 'route': if (!act('navigator')) return; this.setRoute(+m.x, +m.z, p); return;
        case 'clearRoute': if (!act('navigator')) return; this.route = []; return;
        case 'scout': if (!act('navigator')) return; this.scout(+m.x, +m.z, p); return;
        case 'sweep': if (!act('radar')) return; this.radarS.holding = !!m.on; return;
        case 'rtag': if (!act('radar')) return; this.radarTag(+m.x, +m.z, p); return;
        case 'spot': if (!act('spotter')) return; this.spotTag(m.target, p); return;
        case 'shoot': if (!act('photo')) return; this.takePhoto(p, m); return;
        case 'task': this.startTask(p, m.kind, m.target); return;
        case 'key': this.taskKey(p, m.kind, m.k); return;
        case 'ping': this.pings.push({ x: +m.x, z: +m.z, t: this.t, c: p.color, by: p.name }); if (this.pings.length > 8) this.pings.shift(); return;
        case 'extract': if (this.atShelter()) { this.extractReq = !this.extractReq; if (this.extractReq) this.radio(p.name, 'Calling it. Pulling into the shelter.', 'info'); } return;
        case 'quick': { const lines = ['Go go go!', 'Stop the van!', 'Turn around!', 'Tornado on the ground!', 'Hazard ahead!', 'Need repairs!', 'Nice shot!', 'Get us to a shelter!']; const t = lines[m.n | 0]; if (t) this.out.push({ type: 'chat', from: p.name, color: p.color, text: t, quick: true }); return; }
      }
    }
    credit(p, amount, cat) {
      amount = Math.round(amount * DIFF[this.difficulty].dp);
      this.dp += amount; this.dpLog[cat] = (this.dpLog[cat] || 0) + amount;
      if (p && p.stats) { p.stats.dp += amount; p.stats.actions++; }
      this.out.push({ type: 'dp', n: amount, cat, by: p ? p.name : 'auto' });
      return amount;
    }
    setRoute(x, z, p) {
      if (!isFinite(x) || !isFinite(z)) return;
      this.route = findRoute(this.world, this.van.x, this.van.z, clamp(x, 0, SIZE), clamp(z, 0, SIZE), this.known);
      // drop nodes already behind the van
      while (this.route.length > 1 && dist(this.van.x, this.van.z, this.route[0].x, this.route[0].z) < 30) this.route.shift();
      if (p) p.stats.actions++;
    }
    scout(x, z, p) {
      if ((this.scoutCd || 0) > this.t) return;
      this.scoutCd = this.t + (p ? 4 : 10);
      const w = this.world; let found = 0;
      const check = (id, cx, cz, s) => { if (dist(cx, cz, x, z) < 260) { if (!this.known.has(id)) { this.known.add(id); if (s !== 1) found++; } } };
      for (let i = 0; i < NL - 1; i++) for (let j = 0; j < NL; j++) check('h' + i + '_' + j, (nodeX(i) + nodeX(i + 1)) / 2, nodeX(j), w.segH[i][j]);
      for (let i = 0; i < NL; i++) for (let j = 0; j < NL - 1; j++) check('v' + i + '_' + j, nodeX(i), (nodeX(j) + nodeX(j + 1)) / 2, w.segV[i][j]);
      this.out.push({ type: 'scout', x, z, found });
      if (p) { p.stats.actions++; if (found) this.radio(p.name, 'Road report: ' + found + ' bad road' + (found > 1 ? 's' : '') + ' near there.'); }
    }
    radarTag(x, z, p) {
      const rs = this.radarS;
      if (!rs.scan || rs.lockout > this.t) return;
      let hit = null;
      for (const c of rs.scan.cells) if (c.hook && dist(c.hx, c.hz, x, z) < 70) hit = c;
      if (!hit) { rs.lockout = this.t + 3; this.out.push({ type: 'rtag', ok: false }); this.radio(p ? p.name : 'Radar', 'That was ground clutter. Recalibrating.', 'warn'); return; }
      const s = this.storms.find(s => s.id === hit.sid); if (!s) return;
      this.forecast[s.id] = this.t + 40 + 8 * this.upg('dish');
      if ((this.lastTag[s.id] || -99) + 15 < this.t) { this.lastTag[s.id] = this.t; this.counts.tag++; this.credit(p, 20, 'radar'); }
      this.out.push({ type: 'rtag', ok: true, sid: s.id });
      this.radio('mara', 'Hook confirmed on ' + s.name + '. Forecast track is on your maps.');
    }
    spotTag(target, p) {
      const v = this.van, sight = this.sight();
      if (target === 'funnel' || (typeof target === 'string' && target.startsWith('tor'))) {
        const sid = typeof target === 'string' ? +target.slice(3) : 0;
        const s = this.storms.find(s => s.tor.on && (!sid || s.id === sid) && dist(v.x, v.z, s.tor.x, s.tor.z) < sight * 1.4);
        if (!s) return;
        if (this.lastConfirm[s.tor.id]) { this.out.push({ type: 'toast', to: p && p.id, text: 'Already confirmed this funnel.' }); return; }
        this.lastConfirm[s.tor.id] = this.t; this.counts.confirm++; this.confirmed = this.t + 20;
        this.credit(p, 15, 'spotter');
        this.radio(p ? p.name : 'Spotter', 'Visual on the funnel, ' + s.name + ', EF' + s.tor.ef + '!', 'alert');
        return;
      }
      const h = this.hazards.find(h => h.id === +target);
      if (!h || h.tagged || dist(v.x, v.z, h.x, h.z) > sight * 1.2) return;
      h.tagged = true; this.counts.hazard++; this.credit(p, 5, 'spotter');
      this.radio(p ? p.name : 'Spotter', h.label + ' ahead, marked!', 'warn');
    }
    takePhoto(p, m) {
      if ((p.photoCd || 0) > this.t) return; p.photoCd = this.t + 2.2;
      const v = this.van; const sight = this.sight();
      let best = null, bd = 1e9;
      for (const s of this.storms) if (s.tor.on) { const d = dist(v.x, v.z, s.tor.x, s.tor.z); if (d < bd) { bd = d; best = s; } }
      const frame = clamp(1 - (+m.err || 0) / 0.18, 0, 1), focus = clamp(+m.focus || 0, 0, 1), zoom = clamp(+m.zoom || 1, 1, 4);
      if (!best || bd > Math.max(700, sight * 1.5) || frame <= 0) {
        this.out.push({ type: 'photo', ok: false, by: p.name, why: !best ? 'No tornado on the ground.' : bd > 700 ? 'Too far away.' : 'Missed the funnel.' });
        return;
      }
      const dF = bd < 50 ? 0.85 : bd < 260 ? 1 : clamp(1 - (bd - 260) / 600, 0.25, 1);
      const zoomF = clamp(0.75 + 0.25 * Math.min(zoom, bd / 120), 0.7, 1.1);
      let q = clamp(frame * 0.45 + focus * 0.45 + 0.1, 0, 1) * dF * zoomF * (this.confirmed > this.t ? 1.1 : 1);
      q = clamp(q, 0, 1);
      const grade = gradeOf(q);
      best.tor.shots = (best.tor.shots || 0) + 1;
      const n = this.credit(p, (8 + 42 * q) * (1 + 0.2 * best.tor.ef) * Math.pow(0.6, best.tor.shots - 1), 'photo');
      const ph = { id: this.seq++, by: p.name, grade, q: r1(q), ef: best.tor.ef, dist: Math.round(bd), storm: best.name, t: r1(this.t), dp: n, thumb: typeof m.thumb === 'string' && m.thumb.length < 16000 && m.thumb.startsWith('data:image/') ? m.thumb : null };
      this.photos.push(ph);
      this.out.push({ type: 'photo', ok: true, grade, by: p.name, dp: n, id: ph.id });
    }
    // sequence mini tasks: probe (arm), repair (part), heal (role)
    startTask(p, kind, target) {
      const role = kind === 'probe' ? 'probe' : 'tech';
      if (!p.roles.includes(role) || this.crew[role].shaken > 0) return;
      if (kind === 'probe') { if (this.van.probes <= 0 || Math.abs(this.van.v) > 2) return; }
      if (kind === 'repair' && !['engine', 'tires', 'glass', 'dish', 'hull'].includes(target)) return;
      if (kind === 'repair' && target === 'tires' && Math.abs(this.van.v) > 3) { this.out.push({ type: 'toast', to: p.id, text: 'Stop the van to change tires.' }); return; }
      if (kind === 'heal' && !(ROLES.includes(target) && this.crew[target].shaken > 0)) return;
      const len = kind === 'probe' ? 5 : kind === 'heal' ? 3 : 4;
      const seq = []; for (let k = 0; k < len; k++) seq.push(ARROWS[Math.floor(this.R() * 4)]);
      this.tasks[role] = { kind, target, seq, idx: 0, by: p.id };
    }
    taskKey(p, kind, k) {
      const role = kind === 'probe' ? 'probe' : 'tech';
      const tk = this.tasks[role]; if (!tk || tk.by !== p.id || tk.kind !== kind) return;
      if (kind === 'probe' && Math.abs(this.van.v) > 2) { delete this.tasks[role]; this.out.push({ type: 'toast', to: p.id, text: 'The van moved! Probe arming cancelled.' }); return; }
      if (tk.seq[tk.idx] === k) tk.idx++; else { tk.idx = 0; tk.miss = (tk.miss || 0) + 1; }
      if (tk.idx >= tk.seq.length) { delete this.tasks[role]; this.finishTask(p, tk); }
    }
    finishTask(p, tk) {
      const v = this.van, tool = this.upg('toolkit');
      if (tk.kind === 'probe') {
        v.probes--; this.probes.push({ id: this.seq++, x: v.x, z: v.z, t: this.t, hits: {}, by: p ? p.name : 'auto', pid: p ? p.id : null });
        this.radio(p ? p.name : 'Probe Tech', 'Probe down and transmitting. ' + v.probes + ' left.', 'info');
        if (p) p.stats.actions++;
      } else if (tk.kind === 'repair') {
        if (tk.target === 'hull') v.hp = Math.min(v.maxHp, v.hp + 10 + 4 * tool);
        else v.parts[tk.target] = Math.min(100, v.parts[tk.target] + 35 + 10 * tool);
        if (p) { p.stats.actions++; this.out.push({ type: 'fixed', part: tk.target, by: p.name }); }
      } else if (tk.kind === 'heal') {
        this.crew[tk.target].shaken = 0;
        this.radio(p ? p.name : 'Medic', ROLE_INFO[tk.target].name + ' is back on their feet.', 'info');
        if (p) p.stats.actions++;
      }
    }
    atShelter() { const v = this.van; if (!this.leftTown || Math.abs(v.v) > 2.5) return null; return this.world.towns.find(t => dist(v.x, v.z, t.x, t.z) < 36) || null; }
    sight() {
      const v = this.van; let s = this.night ? 150 + 60 * this.upg('lights') : 340;
      if (this.t > this.timeLimit) s *= 0.6;
      for (const st of this.storms) { const d = dist(v.x, v.z, st.x, st.z); if (d < st.r * 1.2) s *= 0.75 + 0.25 * (d / (st.r * 1.2)); }
      if (v.parts.glass < 50) s *= 0.6 + 0.4 * v.parts.glass / 50;
      return s;
    }

    // ---------- simulation tick ----------
    tick(dt) {
      this.tick_n++;
      if (this.phase === 'garage' && this.vote && !this.vote.done && this.t > this.vote.until) this.resolveVote(true);
      this.t += dt;
      if (this.phase !== 'chase') return;
      const v = this.van, D = DIFF[this.difficulty], w = this.world, R = this.R;
      // crew shaken timers
      for (const r of ROLES) if (this.crew[r].shaken > 0) { this.crew[r].shaken = Math.max(0, this.crew[r].shaken - dt); }
      this.bots(dt);
      // --- van physics ---
      const parts = v.parts;
      const surf = segStatusAt(w, v.x, v.z);
      let cap = (26 + 3 * this.upg('engine')) * (surf === 1 ? 1 : surf === 2 ? 0.62 : surf === 3 ? 0.25 : 0.38);
      if (parts.engine < 60) cap *= 0.45 + 0.55 * parts.engine / 60;
      if (v.bst && v.boost > 0 && v.thr > 0) { cap *= 1.35; v.boost = Math.max(0, v.boost - 28 * dt); } else v.boost = Math.min(100, v.boost + 7 * dt);
      const acc = v.thr > 0 ? 10 : v.thr < 0 ? (v.v > 0.5 ? -22 : -6) : 0;
      v.v += acc * Math.abs(v.thr) * dt * (v.thr < 0 && v.v <= 0.5 ? 1 : 1);
      if (v.thr === 0) v.v *= Math.pow(0.55, dt);
      if (v.hb) v.v *= Math.pow(0.08, dt);
      v.v = clamp(v.v, -8, cap + (v.v > cap ? (v.v - cap) * Math.pow(0.2, dt) : 0));
      if (v.v > cap) v.v = cap + (v.v - cap) * Math.pow(0.3, dt);
      let steer = v.steer;
      if (parts.tires < 45) steer += Math.sin(this.t * 3.1) * 0.35 * (1 - parts.tires / 45);
      v.h += steer * 1.7 * clamp(Math.abs(v.v) / 7, v.thr ? 0.35 : 0, 1) * Math.sign(v.v || v.thr || 1) * dt * (v.hb ? 1.4 : 1);
      // wind from tornadoes
      let wx = 0, wz = 0;
      for (const s of this.storms) if (s.tor.on) {
        const d = dist(v.x, v.z, s.tor.x, s.tor.z), R4 = s.tor.r * 5;
        if (d < R4 && d > 1) { const f = (1 - d / R4) * (3 + s.tor.ef * 2.2); const nx = (s.tor.x - v.x) / d, nz = (s.tor.z - v.z) / d; wx += (nx * 0.5 - nz) * f; wz += (nz * 0.5 + nx) * f; }
      }
      const nx = v.x + (Math.sin(v.h) * v.v + wx) * dt, nz = v.z + (Math.cos(v.h) * v.v + wz) * dt;
      // collisions: buildings and barriers
      const hits = (px, pz, report) => {
        const tx = tileOf(px), tz = tileOf(pz);
        if (tx < 0 || tz < 0 || tx >= N || tz >= N || w.solid[tx * N + tz]) return true;
        for (const b of w.barriers) if (dist(px, pz, b.x, b.z) < 5.5) { if (report && !this.known.has(b.seg)) { this.known.add(b.seg); this.radio('system', 'Road closed! Find another way.', 'warn'); } return true; }
        return !!(this.rival && dist(px, pz, this.rival.x, this.rival.z) < 5);
      };
      if (hits(nx, nz, true)) {
        // hit something: lose speed, then slide along whichever axis is free so the van never gets wedged
        if (Math.abs(v.v) > 8) this.damage(Math.abs(v.v) * 0.25, 'crash');
        const sx = !hits(nx, v.z), sz = !hits(v.x, nz);
        if (sx && (!sz || Math.abs(nx - v.x) >= Math.abs(nz - v.z))) { v.x = nx; v.v *= 0.6; }
        else if (sz) { v.z = nz; v.v *= 0.6; }
        else v.v = -v.v * 0.25;
      } else { v.x = nx; v.z = nz; }
      if (surf === 3 && Math.abs(v.v) > 3) parts.engine = Math.max(0, parts.engine - 1.2 * dt);
      // route progress
      if (this.route.length && dist(v.x, v.z, this.route[0].x, this.route[0].z) < 22) this.route.shift();
      // --- radar charge ---
      const rs = this.radarS;
      if (rs.holding) {
        const rate = (0.33 + 0.08 * this.upg('dish')) * (parts.dish < 50 ? 0.4 + 0.6 * parts.dish / 50 : 1);
        rs.charge = Math.min(1, rs.charge + rate * dt);
        if (rs.charge >= 1) { rs.charge = 0; rs.holding = false; this.doSweep(); }
      } else rs.charge = Math.max(0, rs.charge - 0.2 * dt);
      // --- storms ---
      this.stepStorms(dt);
      // --- hazards ---
      this.stepHazards(dt);
      // --- probes ---
      for (const pr of this.probes) for (const s of this.storms) if (s.tor.on) {
        const d = dist(pr.x, pr.z, s.tor.x, s.tor.z), key = s.tor.id;
        const owner = pr.pid ? this.players[pr.pid] : null;
        if (d < s.tor.r + 8 && !pr.hits[key + 'd']) {
          pr.hits[key + 'd'] = 1; pr.hits[key + 'n'] = 1;
          const scooped = this.rival && s.tor.rival;
          const n = this.credit(owner, 150 * (1 + 0.3 * s.tor.ef) * (scooped ? 0.5 : 1), 'probe');
          this.counts.probeHit++; if (s.wanderer) this.counts.wandererHit++;
          if (!s.tor.scoop) { s.tor.scoop = 'us'; if (this.rival) { this.counts.scoops++; } }
          this.out.push({ type: 'probehit', direct: true, dp: n, x: pr.x, z: pr.z });
          this.radio('mara', 'DIRECT HIT! The probe is inside ' + s.name + '! Wind readings are off the charts!', 'win');
        } else if (d < s.tor.r * 3 + 40 && !pr.hits[key + 'n']) {
          pr.hits[key + 'n'] = 1; const n = this.credit(owner, 40 * (1 + 0.2 * s.tor.ef), 'probe');
          this.out.push({ type: 'probehit', direct: false, dp: n, x: pr.x, z: pr.z });
          this.radio('mara', 'Probe got a near miss on ' + s.name + '. Good pressure data.', 'info');
        }
      }
      // pick up probes by driving over them slowly
      for (let k = this.probes.length - 1; k >= 0; k--) { const pr = this.probes[k]; if (this.t - pr.t > 8 && dist(v.x, v.z, pr.x, pr.z) < 7 && Math.abs(v.v) < 6) { this.probes.splice(k, 1); v.probes++; this.radio('system', 'Probe recovered.', 'info'); } }
      // --- rival ---
      if (this.rival) this.stepRival(dt);
      // --- daring bonus and closest approach ---
      for (const s of this.storms) if (s.tor.on) {
        const d = dist(v.x, v.z, s.tor.x, s.tor.z);
        this.counts.closest = Math.min(this.counts.closest, Math.round(d));
        if (d < 160) { this.daringT += dt; if (this.daringT > 1) { this.daringT = 0; this.credit(null, 2 + (d < 80 ? 2 : 0), 'daring'); } }
      }
      // --- objectives ---
      this.checkObjectives();
      // --- time ---
      if (!this.warnedSundown && this.t > this.timeLimit) { this.warnedSundown = true; this.radio('mara', 'Sun is down. Get to a shelter in the next 90 seconds!', 'alert'); }
      if (this.t > this.timeLimit + 90) this.endChase('stranded');
      if (v.hp <= 0) this.endChase('destroyed');
      this.pings = this.pings.filter(pg => this.t - pg.t < 6);
    }
    stepStorms(dt) {
      const D = DIFF[this.difficulty], R = this.R, def = this.def, v = this.van;
      for (const s of this.storms) {
        s.age += dt;
        s.x += s.vx * dt; s.z += s.vz * dt;
        s.z += Math.sin(s.age * 0.05 + s.wob) * 1.2 * dt; // gentle wobble
        const T = s.tor;
        // keep storms over the map: steer back if drifting out north/south
        if (s.z < 80) s.vz += 0.05 * dt; if (s.z > SIZE - 80) s.vz -= 0.05 * dt;
        // tornado lifecycle
        const ox = -0.32 * s.r * (s.vx / Math.hypot(s.vx, s.vz)) + 0.18 * s.r * (s.vz / Math.hypot(s.vx, s.vz));
        const oz = -0.32 * s.r * (s.vz / Math.hypot(s.vx, s.vz)) - 0.18 * s.r * (s.vx / Math.hypot(s.vx, s.vz));
        const wobX = Math.sin(s.age * 0.31 + s.wob) * 25 + Math.sin(s.age * 0.77) * 10, wobZ = Math.cos(s.age * 0.27 + s.wob) * 25;
        T.x = s.x + ox + wobX; T.z = s.z + oz + wobZ;
        if (!T.on) {
          T.cd -= dt; T.pre = T.cd < 12 ? 1 - T.cd / 12 : 0;
          if (T.cd <= 0 && s.x > 40 && s.x < SIZE - 40) {
            const lo = clamp(def.ef[0] + D.ef, 0, 5), hi = clamp(def.ef[1] + D.ef + (this.save.rival && this.mission.mods.includes('rival') ? 0 : 0), lo, 5);
            T.on = true; T.ef = s.wanderer ? Math.max(4, hi) : lo + Math.floor(R() * (hi - lo + 1)); T.r = 9 + T.ef * 6; T.t = 0; T.dur = (s.wanderer ? 120 : 35 + R() * 45) + T.ef * 6; T.id = this.touchSeq++; T.scoop = null; T.rival = false;
            this.radio('mara', 'TORNADO ON THE GROUND! ' + s.name + ', rated EF' + T.ef + '.', 'alert');
            this.out.push({ type: 'touchdown', sid: s.id, ef: T.ef });
          }
        } else {
          T.t += dt;
          if (T.t > T.dur) { T.on = false; T.cd = 25 + R() * 30; this.radio('mara', s.name + ' tornado is roping out. Reset for the next one.', 'info'); }
        }
        // damage to van
        const d = dist(v.x, v.z, s.x, s.z);
        if (this.mission.mods.includes('hail') || s.wanderer) {
          const hx = s.x + s.vx / Math.hypot(s.vx, s.vz) * s.r * 0.45, hz = s.z + s.vz / Math.hypot(s.vx, s.vz) * s.r * 0.45;
          if (dist(v.x, v.z, hx, hz) < s.r * 0.45) { v.parts.glass = Math.max(0, v.parts.glass - 2.2 * D.dmg * dt); v.parts.dish = Math.max(0, v.parts.dish - 1.6 * D.dmg * dt); v.hp -= 0.5 * D.dmg * dt; s.hailHit = this.t; }
        }
        if (T.on) {
          const dt2 = dist(v.x, v.z, T.x, T.z);
          if (dt2 < T.r) { this.damage((5 + T.ef * 4.5) * dt, 'tornado', true); }
          else if (dt2 < T.r * 3) { s.debrisT = (s.debrisT || 0) + dt; if (s.debrisT > 1.4 - T.ef * 0.15) { s.debrisT = 0; if (R() < 0.5) this.damage(3 + T.ef, 'debris'); } }
        }
      }
      // retire storms that left the map, spawn new ones while there is time
      this.storms = this.storms.filter(s => s.x < SIZE + 300 && s.z > -300 && s.z < SIZE + 300);
      if (this.storms.length < this.def.storms && this.t < this.timeLimit - 90 && this.spawned < this.stormBudget + 3) this.spawnStorm(0.2);
      else if (this.storms.length < this.stormBudget && this.t > 120 && this.t < this.timeLimit - 120 && R() < dt / 60) this.spawnStorm(0);
    }
    damage(n, kind, inside) {
      const v = this.van, D = DIFF[this.difficulty], R = this.R;
      n *= D.dmg;
      v.hp = Math.max(0, v.hp - n);
      const partKeys = ['engine', 'tires', 'glass', 'dish'];
      const pk = partKeys[Math.floor(R() * 4)];
      v.parts[pk] = Math.max(0, v.parts[pk] - n * (inside ? 1.2 : 2.5));
      if (!inside || R() < 0.02) this.out.push({ type: 'hit', kind, n: Math.round(n), part: pk });
      // shake up crew on big hits
      if ((n > 6 && !inside) || (inside && R() < 0.03)) {
        const r = ROLES[Math.floor(R() * ROLES.length)];
        if (this.crew[r].shaken <= 0) { this.crew[r].shaken = 12; this.radio('system', ROLE_INFO[r].name + ' is shaken up! Medic needed.', 'warn'); }
      }
    }
    stepHazards(dt) {
      const v = this.van, R = this.R;
      this.hazT -= dt;
      let nearStorm = 1e9; for (const s of this.storms) nearStorm = Math.min(nearStorm, dist(v.x, v.z, s.x, s.z) - s.r);
      if (this.hazT <= 0) {
        this.hazT = nearStorm < 400 ? 5 + R() * 5 : 12 + R() * 8;
        if (Math.abs(v.v) > 4) {
          const types = [['debris', 'Debris field', 7], ['line', 'Downed power line', 6], ['tree', 'Fallen tree', 6], ['cattle', 'Loose cattle', 7], ['hail', 'Hail shaft', 12]];
          const ty = types[Math.floor(R() * (this.mission.mods.includes('hail') ? 5 : 4))];
          const ahead = 140 + R() * 120, side = (R() - 0.5) * 16;
          // put it on the road ahead if possible: project along the route or heading
          let hx = v.x + Math.sin(v.h) * ahead + Math.cos(v.h) * side, hz = v.z + Math.cos(v.h) * ahead - Math.sin(v.h) * side;
          if (this.route.length) { const tgt = this.route[Math.min(1, this.route.length - 1)]; const dd = dist(v.x, v.z, tgt.x, tgt.z); if (dd > 60) { const f = Math.min(1, ahead / dd); hx = v.x + (tgt.x - v.x) * f + side * 0.3; hz = v.z + (tgt.z - v.z) * f; } }
          if (hx > 0 && hz > 0 && hx < SIZE && hz < SIZE) this.hazards.push({ id: this.seq++, type: ty[0], label: ty[1], r: ty[2], x: hx, z: hz, ttl: 50, tagged: false, born: this.t });
        }
      }
      for (const h of this.hazards) {
        h.ttl -= dt;
        if (h.type === 'cattle') { h.x += Math.sin(this.t * 0.7 + h.id) * 1.5 * dt; }
        if (!h.hit && dist(v.x, v.z, h.x, h.z) < h.r && Math.abs(v.v) > 3) {
          h.hit = true; h.ttl = Math.min(h.ttl, 2);
          const base = { debris: 9, line: 8, tree: 10, cattle: 7, hail: 6 }[h.type];
          this.damage(base * (h.tagged ? 0.45 : 1), h.type);
          if (!h.tagged) v.v *= 0.4;
          this.radio('system', (h.tagged ? 'Braced for it: ' : 'Ouch! ') + h.label + '.', 'warn');
        }
      }
      this.hazards = this.hazards.filter(h => h.ttl > 0);
    }
    doSweep() {
      const v = this.van, R = this.R, range = 900 + 200 * this.upg('dish');
      const noisy = this.van.parts.dish < 40;
      const cells = [];
      for (const s of this.storms) {
        const d = dist(v.x, v.z, s.x, s.z); if (d > range + s.r) continue;
        const hook = s.tor.on || s.tor.pre > 0.35;
        cells.push({ sid: s.id, x: s.x, z: s.z, r: s.r, vx: s.vx, vz: s.vz, hook, hx: s.tor.x, hz: s.tor.z, ang: Math.atan2(s.vz, s.vx), name: s.name, ef: s.tor.on ? s.tor.ef : -1 });
      }
      const clutter = []; const nc = 3 + (noisy ? 5 : 0);
      for (let k = 0; k < nc; k++) clutter.push({ x: v.x + (R() - 0.5) * range * 1.6, z: v.z + (R() - 0.5) * range * 1.6, r: 30 + R() * 90 });
      this.radarS.scan = { t: this.t, cells, clutter, range, vx: v.x, vz: v.z };
      this.out.push({ type: 'sweep' });
    }
    stepRival(dt) {
      const rv = this.rival, w = this.world;
      let target = null, bd = 1e9;
      for (const s of this.storms) { const tx = s.tor.on ? s.tor.x : s.x, tz = s.tor.on ? s.tor.z : s.z; const d = dist(rv.x, rv.z, tx, tz); if (d < bd) { bd = d; target = { x: tx, z: tz, s }; } }
      if (!target) return;
      rv.rt -= dt;
      if (rv.rt <= 0 || !rv.route.length) { rv.rt = 6; rv.route = findRoute(w, rv.x, rv.z, target.x, target.z); }
      const wp = rv.route[0]; if (!wp) return;
      if (dist(rv.x, rv.z, wp.x, wp.z) < 15) rv.route.shift();
      const want = Math.atan2(wp.x - rv.x, wp.z - rv.z);
      let dh = want - rv.h; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      rv.h += clamp(dh, -2 * dt, 2 * dt);
      const surf = segStatusAt(w, rv.x, rv.z);
      const cap = (18 + 2 * this.save.rival) * (surf === 1 ? 1 : surf === 2 ? 0.6 : surf === 3 ? 0.3 : 0.45) * (target.s.tor.on && bd < 120 ? 0.4 : 1);
      rv.v += (cap - rv.v) * Math.min(1, dt * 1.5);
      const nx = rv.x + Math.sin(rv.h) * rv.v * dt, nz = rv.z + Math.cos(rv.h) * rv.v * dt;
      const tx = tileOf(nx), tz = tileOf(nz);
      if (tx >= 0 && tz >= 0 && tx < N && tz < N && !w.solid[tx * N + tz]) { rv.x = nx; rv.z = nz; } else rv.h += 1.5;
      const T = target.s.tor;
      if (T.on && !T.scoop && bd < T.r + 30) { T.scoop = 'rival'; T.rival = true; this.counts.rivalScoops++; this.radio('juno', 'SkyFeed got the intercept on ' + target.s.name + '! Better luck next time, nerds.', 'warn'); }
    }
    checkObjectives() {
      const c = this.counts;
      for (const o of this.mission.objectives) {
        if (o.done || o.type === 'extract' || o.type === 'hullAbove') continue;
        let val = 0;
        if (o.type === 'dp') val = this.dp >= o.n;
        else if (o.type === 'photo') val = this.photos.filter(p => gradeRank(p.grade) >= gradeRank(o.grade)).length >= o.n;
        else if (o.type === 'probeHit') val = c.probeHit >= o.n;
        else if (o.type === 'tag') val = c.tag >= o.n;
        else if (o.type === 'confirm') val = c.confirm >= o.n;
        else if (o.type === 'beatRival') val = c.scoops >= 1;
        else if (o.type === 'wandererHit') val = c.wandererHit >= 1;
        if (val) { o.done = true; this.radio('mara', 'Objective complete: ' + objText(o) + '.', 'win'); this.out.push({ type: 'objective', text: objText(o) }); }
      }
      const hullO = this.mission.objectives.find(o => o.type === 'hullAbove'); if (hullO) hullO.done = this.van.hp / this.van.maxHp * 100 >= hullO.n;
      // extraction: stop near a town
      const v = this.van;
      if (!this.leftTown) { if (this.world.towns.every(t => dist(v.x, v.z, t.x, t.z) > 150)) this.leftTown = true; else return; }
      const town = this.atShelter();
      if (town && this.extractReq) {
        this.extractT = (this.extractT || 0) + 1 / 20;
        if (this.extractT > 3) { const main = this.mission.objectives.filter(o => o.type !== 'extract').every(o => o.done); this.endChase(main ? 'success' : 'retreat', town.name); }
        return;
      }
      this.extractT = 0; this.extractReq = false;
    }
    endChase(how, town) {
      if (this.phase !== 'chase') return;
      const D = DIFF[this.difficulty];
      this.phase = 'debrief';
      const ok = how === 'success';
      for (const o of this.mission.objectives) if (o.type === 'extract') o.done = how === 'success' || how === 'retreat';
      const objBonus = ok ? 300 + 60 * (this.mission.chapter || this.save.seasonRound + 1) : 0;
      let money = Math.round((this.dp * 2 + objBonus) * D.money);
      if (how === 'retreat') money = Math.round(money * 0.6);
      if (how === 'destroyed' || how === 'stranded') money = Math.round(money * 0.3);
      // awards
      const ps = Object.values(this.players);
      const mvp = ps.slice().sort((a, b) => b.stats.dp - a.stats.dp)[0];
      const best = this.photos.slice().sort((a, b) => b.q - a.q)[0];
      const awards = [];
      if (mvp && mvp.stats.dp > 0) awards.push({ title: 'MVP', who: mvp.name, why: mvp.stats.dp + ' data points' });
      if (best) awards.push({ title: 'Best Shot', who: best.by, why: 'Grade ' + best.grade + ' of ' + best.storm });
      if (this.counts.closest < 200) awards.push({ title: 'Closest Call', who: 'Whole crew', why: this.counts.closest + ' m from a tornado' });
      const busy = ps.slice().sort((a, b) => b.stats.actions - a.stats.actions)[0]; if (busy && busy.stats.actions > 0) awards.push({ title: 'Busiest Hands', who: busy.name, why: busy.stats.actions + ' actions' });
      this.result = { how, town: town || null, ok, dp: this.dp, dpLog: this.dpLog, money, objectives: this.mission.objectives.map(o => ({ text: objText(o), done: o.done })), photos: this.photos.slice(-12), awards, players: ps.map(p => ({ name: p.name, color: p.color, dp: p.stats.dp, roles: p.roles })), counts: this.counts, hp: Math.round(this.van.hp), title: this.mission.title };
      this.save.money += money;
      this.save.totalDp += this.dp;
      if (this.mode === 'campaign' && ok) {
        const ch = this.save.chapter;
        if (!this.save.done.includes(ch)) this.save.done.push(ch);
        const def = Story.CHAPTERS[ch - 1];
        if (def.unlockPaint && !this.save.paints.includes(def.unlockPaint)) { this.save.paints.push(def.unlockPaint); this.result.unlock = def.unlockPaint; }
        if (ch >= 8) { this.ending = this.computeEnding(); this.result.ending = this.ending; }
        else { this.save.chapter = ch + 1; this.result.interlude = ch; }
      }
      if (this.mode === 'season') {
        if (ok || how === 'retreat') { this.save.seasonRound++; this.save.seasonScore += this.dp; }
        else { this.result.seasonOver = { rounds: this.save.seasonRound, score: this.save.seasonScore + this.dp }; this.save.best = (this.save.best || []).concat([{ score: this.save.seasonScore + this.dp, rounds: this.save.seasonRound, crew: ps.map(p => p.name).join(', ') }]).sort((a, b) => b.score - a.score).slice(0, 5); this.save.seasonRound = 0; this.save.seasonScore = 0; }
      }
      this.out.push({ type: 'end', how });
      this.out.push({ type: 'save' });
    }
    computeEnding() {
      const s = this.save.totalDp + this.save.trust * 400;
      const k = s > 3200 ? 'best' : s > 2000 ? 'good' : 'hard';
      return Object.assign({ key: k, score: s, trust: this.save.trust }, Story.ENDINGS[k]);
    }
    toGarage() {
      this.phase = this.ending ? 'ending' : 'garage';
      const il = this.result && this.result.interlude ? Story.INTERLUDES[this.result.interlude] : null;
      this.vote = il ? { text: il.text, options: il.options.map(o => o.label), fx: il.options.map(o => o.fx), votes: {}, until: this.t + 45, done: false, pick: null } : null;
    }
    checkVote() { const ids = Object.keys(this.players); if (ids.every(id => this.vote.votes[id] !== undefined)) this.resolveVote(); }
    resolveVote(timeout) {
      const vt = this.vote; if (!vt || vt.done) return;
      const c = [0, 0]; for (const k in vt.votes) c[vt.votes[k]]++;
      const pick = c[1] > c[0] ? 1 : 0; vt.done = true; vt.pick = pick;
      const fx = vt.fx[pick];
      if (fx.money) this.save.money += fx.money;
      if (fx.trust) this.save.trust += fx.trust;
      if (fx.rival) this.save.rival += fx.rival;
      if (fx.noRival) this.save.noRival = 1;
      if (fx.upgrade) this.save.upgrades[fx.upgrade] = Math.min(UPGRADES[fx.upgrade].cost.length, this.upg(fx.upgrade) + 1);
      this.radio('mara', 'The crew decided: ' + vt.options[pick] + '.', 'info');
      this.out.push({ type: 'save' });
    }
    buy(k) {
      if (!['garage', 'lobby'].includes(this.phase) || !UPGRADES[k]) return;
      const lv = this.upg(k), cost = UPGRADES[k].cost[lv];
      if (cost === undefined || this.save.money < cost) return;
      this.save.money -= cost; this.save.upgrades[k] = lv + 1;
      this.radio('ezra', UPGRADES[k].name + ' installed. Level ' + (lv + 1) + '.', 'info');
      this.out.push({ type: 'save' });
    }

    // ---------- autopilot for empty seats (deliberately weaker than a human) ----------
    bots(dt) {
      const v = this.van, R = this.R, bt = this.botTimers;
      const human = r => { const id = this.roleOwner(r); return id && this.players[id]; };
      const tick = (k, every) => { bt[k] = (bt[k] || 0) - dt; if (bt[k] <= 0) { bt[k] = every * (0.7 + R() * 0.6); return true; } return false; };
      const objectivesDone = () => this.mission.objectives.filter(o => o.type !== 'extract').every(o => o.done);
      const nearestShelter = () => this.world.towns.slice().sort((a, b) => dist(v.x, v.z, a.x, a.z) - dist(v.x, v.z, b.x, b.z))[0];
      const goal = () => {
        if (objectivesDone() || this.t > this.timeLimit - 40 || v.hp < v.maxHp * 0.25) { const t = nearestShelter(); return { x: t.x, z: t.z, home: true }; }
        let best = null, bd = 1e9;
        for (const s of this.storms) {
          let tx = s.tor.on ? s.tor.x + s.vx * 25 : s.x + s.vx * 30, tz = s.tor.on ? s.tor.z + s.vz * 25 : s.z + s.vz * 30;
          const sp = Math.hypot(s.vx, s.vz) || 1, px = -s.vz / sp, pz = s.vx / sp, side = ((v.x - tx) * px + (v.z - tz) * pz) >= 0 ? 1 : -1;
          tx += px * side * 120; tz += pz * side * 120;
          const d = dist(v.x, v.z, tx, tz); if (d < bd && tx > 0 && tx < SIZE) { bd = d; best = { x: tx, z: tz }; } }
        return best || { x: SIZE / 2, z: SIZE / 2 };
      };
      if (!human('navigator') && tick('nav', 14)) { const g = goal(); this.setRoute(g.x, g.z, null); if (R() < 0.4) this.scout(v.x + Math.sin(v.h) * 200, v.z + Math.cos(v.h) * 200, null); }
      if (!human('driver')) {
        // follow the route (or head for the goal), stop to let probe/photo work when close to a tornado
        let tgt = this.route[0] || goal();
        if (this.route.length > 1 && dist(v.x, v.z, tgt.x, tgt.z) < 30) tgt = this.route[1];
        const want = Math.atan2(tgt.x - v.x, tgt.z - v.z);
        let dh = want - v.h; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
        v.steer = clamp(dh * 1.6, -1, 1);
        let nearT = 1e9; for (const s of this.storms) if (s.tor.on) nearT = Math.min(nearT, dist(v.x, v.z, s.tor.x, s.tor.z));
        const stopForProbe = this.tasks.probe || (nearT < 260 && nearT > 90 && v.probes > 0 && !human('probe') && (bt.probeStop || 0) > this.t);
        const g0 = goal();
        v.thr = stopForProbe ? -0.3 : Math.abs(dh) > 1.2 ? 0.3 : 0.75;
        if (g0.home && dist(v.x, v.z, g0.x, g0.z) < 40) v.thr = v.v > 0.5 ? -0.6 : 0;
        if (stopForProbe && v.v < 0.5) v.thr = 0;
        if (nearT < 90) { v.thr = 0.9; for (const s of this.storms) if (s.tor.on && dist(v.x, v.z, s.tor.x, s.tor.z) < 90) { const away = Math.atan2(v.x - s.tor.x, v.z - s.tor.z); let d2 = away - v.h; while (d2 > Math.PI) d2 -= 2 * Math.PI; while (d2 < -Math.PI) d2 += 2 * Math.PI; v.steer = clamp(d2 * 2, -1, 1); } }
        if (g0.home && dist(v.x, v.z, g0.x, g0.z) < 40 && Math.abs(v.v) < 2) this.extractReq = true;
        v.hb = 0; v.bst = 0;
        // avoid tagged hazards just ahead
        for (const h of this.hazards) if (h.tagged && dist(v.x, v.z, h.x, h.z) < 40) v.steer = clamp(v.steer + 0.8, -1, 1);
      }
      if (!human('radar')) { if (tick('radarS', 13)) this.radarS.holding = true; if (this.radarS.scan && this.t - this.radarS.scan.t < 1 && tick('radarT', 3) && R() < 0.5) { const c = this.radarS.scan.cells.find(c => c.hook); if (c) this.radarTag(c.hx + (R() - 0.5) * 50, c.hz + (R() - 0.5) * 50, null); } }
      if (!human('spotter') && tick('spot', 3.5)) { const sight = this.sight(); const h = this.hazards.find(h => !h.tagged && dist(v.x, v.z, h.x, h.z) < sight); if (h && R() < 0.55) this.spotTag(h.id, null); else if (R() < 0.3) this.spotTag('funnel', null); }
      if (!human('photo') && tick('photo', 20)) { const fake = { name: 'Autopilot', stats: { dp: 0, actions: 0 } }; const any = this.storms.some(s => s.tor.on && dist(v.x, v.z, s.tor.x, s.tor.z) < 500); if (any) this.takePhoto(fake, { err: 0.06 + R() * 0.08, focus: 0.2 + R() * 0.3, zoom: 1.3 }); }
      if (!human('probe')) {
        let nearT = 1e9; for (const s of this.storms) if (s.tor.on) nearT = Math.min(nearT, dist(v.x, v.z, s.tor.x, s.tor.z));
        if (nearT < 260 && v.probes > 0 && tick('probeTry', 20)) bt.probeStop = this.t + 8;
        if (Math.abs(v.v) < 1.5 && v.probes > 0 && nearT < 280 && tick('probeArm', 9) && R() < 0.5) this.finishTask(null, { kind: 'probe' });
      }
      if (!human('tech')) {
        const parts = v.parts; let worst = null, wv = 101; for (const k in parts) if (parts[k] < wv) { wv = parts[k]; worst = k; }
        if (worst && wv < 90) parts[worst] = Math.min(100, parts[worst] + 1.2 * dt);
        v.hp = Math.min(v.maxHp, v.hp + 0.15 * dt);
        for (const r of ROLES) if (this.crew[r].shaken > 0 && this.crew[r].shaken < 6 && tick('heal' + r, 2)) this.crew[r].shaken = 0;
      }
    }

    // ---------- snapshot for clients ----------
    snapshot() {
      const base = { phase: this.phase, t: r1(this.t), host: this.hostId, mode: this.mode, difficulty: this.difficulty, players: Object.values(this.players).map(p => ({ id: p.id, name: p.name, roles: p.roles, color: p.color })), save: this.save };
      if (this.mission) base.mission = this.mission;
      if (this.phase === 'debrief' || this.phase === 'garage' || this.phase === 'ending') { base.result = this.result; base.vote = this.vote ? { text: this.vote.text, options: this.vote.options, votes: this.vote.votes, done: this.vote.done, pick: this.vote.pick, left: Math.max(0, Math.round(this.vote.until - this.t)) } : null; base.ending = this.ending; }
      if (this.phase !== 'chase') return base;
      const v = this.van;
      base.van = { x: r1(v.x), z: r1(v.z), h: Math.round(v.h * 1000) / 1000, v: r1(v.v), hp: Math.round(v.hp), maxHp: v.maxHp, boost: Math.round(v.boost), parts: { engine: Math.round(v.parts.engine), tires: Math.round(v.parts.tires), glass: Math.round(v.parts.glass), dish: Math.round(v.parts.dish) }, probes: v.probes, steer: r1(v.steer) };
      base.crew = this.crew; base.timeLimit = this.timeLimit; base.sight = Math.round(this.sight()); base.night = this.night;
      base.storms = this.storms.map(s => ({ id: s.id, name: s.name, x: r1(s.x), z: r1(s.z), vx: r1(s.vx), vz: r1(s.vz), r: Math.round(s.r), w: s.wanderer ? 1 : 0, hail: (this.mission.mods.includes('hail') || s.wanderer) ? 1 : 0, tor: { on: s.tor.on, x: r1(s.tor.x), z: r1(s.tor.z), ef: s.tor.ef, r: s.tor.r, pre: Math.round(s.tor.pre * 100) / 100, life: s.tor.on ? r1(s.tor.dur - s.tor.t) : 0 }, fc: (this.forecast[s.id] || 0) > this.t ? 1 : 0 }));
      base.hazards = this.hazards.map(h => ({ id: h.id, type: h.type, label: h.label, x: r1(h.x), z: r1(h.z), r: h.r, tagged: h.tagged, hit: !!h.hit }));
      base.probes = this.probes.map(p => ({ id: p.id, x: r1(p.x), z: r1(p.z) }));
      base.route = this.route.map(p => ({ x: Math.round(p.x), z: Math.round(p.z) }));
      base.known = Array.from(this.known);
      base.radar = { charge: Math.round(this.radarS.charge * 100) / 100, holding: this.radarS.holding, scan: this.radarS.scan, lock: this.radarS.lockout > this.t };
      base.tasks = {}; for (const k in this.tasks) { const tk = this.tasks[k]; base.tasks[k] = { kind: tk.kind, target: tk.target, seq: tk.seq, idx: tk.idx, by: tk.by }; }
      base.dp = this.dp; base.counts = this.counts; base.confirmed = this.confirmed > this.t;
      base.rival = this.rival ? { x: r1(this.rival.x), z: r1(this.rival.z), h: r1(this.rival.h) } : null;
      base.pings = this.pings; base.photos = this.photos.length;
      return base;
    }
    drain() { const o = this.out; this.out = []; return o; }
  }

  // Rebuilds a campaign save from untrusted input (a save a player's browser kept), keeping only known fields within range.
  function sanitizeSave(x) {
    x = x && typeof x === 'object' ? x : {};
    const int = (v, lo, hi, d) => { v = Math.floor(Number(v)); return Number.isFinite(v) ? clamp(v, lo, hi) : d; };
    const upgrades = {};
    for (const k in UPGRADES) { const lv = int(x.upgrades && x.upgrades[k], 0, UPGRADES[k].cost.length, 0); if (lv) upgrades[k] = lv; }
    const paints = ['yellow'].concat((Array.isArray(x.paints) ? x.paints : []).filter(p => PAINTS.includes(p) && p !== 'yellow')).filter((p, i, a) => a.indexOf(p) === i);
    const best = (Array.isArray(x.best) ? x.best : []).slice(0, 5).map(b => ({ score: int(b && b.score, 0, 1e7, 0), rounds: int(b && b.rounds, 0, 1e4, 0), crew: String((b && b.crew) || '').slice(0, 140) }));
    return {
      chapter: int(x.chapter, 1, 9, 1), money: int(x.money, 0, 1e7, 300), upgrades, trust: int(x.trust, -20, 20, 0), totalDp: int(x.totalDp, 0, 1e7, 0),
      paint: paints.includes(x.paint) ? x.paint : 'yellow', paints, rival: int(x.rival, 0, 20, 0), noRival: int(x.noRival, 0, 20, 0),
      done: (Array.isArray(x.done) ? x.done : []).map(n => int(n, 1, 8, 1)).filter((n, i, a) => a.indexOf(n) === i),
      seasonRound: int(x.seasonRound, 0, 1e4, 0), seasonScore: int(x.seasonScore, 0, 1e7, 0), best,
    };
  }

  function objText(o) {
    switch (o.type) {
      case 'dp': return 'Collect ' + o.n + ' data points';
      case 'photo': return o.n + ' photo' + (o.n > 1 ? 's' : '') + ' graded ' + o.grade + ' or better';
      case 'probeHit': return o.n + ' direct probe hit' + (o.n > 1 ? 's' : '');
      case 'tag': return 'Tag ' + o.n + ' hook echo' + (o.n > 1 ? 'es' : '') + ' on radar';
      case 'confirm': return 'Confirm ' + o.n + ' funnel' + (o.n > 1 ? 's' : '') + ' by eye';
      case 'beatRival': return 'Beat SkyFeed to a direct hit';
      case 'hullAbove': return 'Keep the van above ' + o.n + '% hull';
      case 'wandererHit': return 'Direct probe hit on the Wanderer';
      case 'extract': return 'Get back to a shelter';
    }
    return o.type;
  }

  const api = { Game, genWorld, findRoute, ROLES, ROLE_INFO, TILE, N, SIZE, LINES, DIFF, UPGRADES, PAINTS, objText, gradeOf, segStatusAt, nodeX, sanitizeSave };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StormSim = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
