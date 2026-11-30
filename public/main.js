// Stormline client: menus, networking (online rooms or solo), input for all 7 roles, HUD, audio.
import { World3D } from './world3d.js';

const S = globalThis.StormSim, Story = globalThis.StormStory;
const { ROLES, ROLE_INFO, SIZE, N, TILE, UPGRADES, DIFF } = S;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const store = { get(k, d) { try { const v = localStorage.getItem('stormline.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('stormline.' + k, JSON.stringify(v)); } catch (e) { } } };

// ---------- app state ----------
const app = {
  net: null, you: null, code: null, saveCode: null, snap: null, prev: null, snapAt: 0, prevAt: 0,
  active: null, world: null, worldSeed: null, online: false, radio: [], toast: null,
  view: { mode: 'chase', yaw: 0, pitch: 0.05, fov: 40, orbit: 0, dist: 16 },
  keys: {}, mouse: { x: 0.5, y: 0.5, down: false }, focus: { holding: false, t: 0 }, lastDrive: 0, driveSent: '',
  profile: store.get('profile', { name: '', token: '', chases: 0, best: '-', dp: 0 }),
  photos: [], phaseShown: null, dmg: 0, lastHp: null,
};
if (!app.profile.token) { app.profile.token = 'p' + Math.random().toString(36).slice(2, 12); store.set('profile', app.profile); }

// ---------- transports ----------
class OnlineNet {
  constructor(onMsg, onClose) {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    this.ws = new WebSocket(url); this.q = [];
    this.ws.onopen = () => { this.q.forEach(m => this.ws.send(m)); this.q = []; };
    this.ws.onmessage = e => onMsg(JSON.parse(e.data));
    this.ws.onclose = () => onClose && onClose();
  }
  send(o) { const s = JSON.stringify(o); if (this.ws.readyState === 1) this.ws.send(s); else this.q.push(s); }
  input(m) { this.send({ t: 'in', m }); }
  close() { this.ws.onclose = null; this.ws.close(); }
}
class LocalNet { // solo: the simulation runs in this page, autopilot fills empty seats
  constructor(onMsg, name) {
    this.onMsg = onMsg;
    this.game = new S.Game({ save: store.get('soloSave', undefined), seed: Math.floor(Math.random() * 1e9) });
    this.game.addPlayer('me', name);
    this.game.players.me.roles = ['driver', 'radar', 'photo']; // the rest run on autopilot until taken in the lobby
    setTimeout(() => onMsg({ t: 'welcome', you: 'me', code: 'SOLO', saveCode: null }), 0);
    this.acc = 0; this.last = performance.now();
    this.timer = setInterval(() => this.step(), 25);
  }
  step() {
    const now = performance.now(); this.acc += Math.min(0.25, (now - this.last) / 1000); this.last = now;
    let ticked = false;
    while (this.acc >= 0.05) { this.game.tick(0.05); this.acc -= 0.05; ticked = true; }
    if (!ticked) return;
    const ev = this.game.drain();
    if (ev.some(e => e.type === 'save')) store.set('soloSave', this.game.save);
    if (ev.length) this.onMsg({ t: 'ev', e: ev });
    this.onMsg({ t: 's', s: this.game.snapshot() });
  }
  send() { }
  input(m) { this.game.handle('me', m); }
  close() { clearInterval(this.timer); }
}

// ---------- boot ----------
const world = new World3D($('gl'));
app.w3 = world;
addEventListener('resize', () => { world.resize(); sizeAim(); });
(async function boot() {
  try { const r = await fetch('health', { cache: 'no-store' }); app.online = r.ok && (await r.text()).startsWith('ok'); } catch (e) { app.online = false; }
  await world.load(p => { $('loadbar').style.width = Math.round(p * 100) + '%'; });
  $('loading').classList.add('hidden');
  world.showroom([], 'yellow');
  showMenu();
  requestAnimationFrame(frame);
})();

// ---------- message handling ----------
function onMsg(m) {
  if (m.t === 'welcome') { app.you = m.you; app.code = m.code; app.saveCode = m.saveCode; if (m.saveCode) store.set('lastSave', m.saveCode); }
  else if (m.t === 'err') { alert(m.text); if (!app.snap) { app.net && app.net.close(); app.net = null; showMenu(); } }
  else if (m.t === 's') { app.prev = app.snap; app.prevAt = app.snapAt; app.snap = m.s; app.snapAt = performance.now(); onSnap(); }
  else if (m.t === 'ev') m.e.forEach(onEvent);
}
function me() { return app.snap && app.snap.players.find(p => p.id === app.you); }
function isHost() { return app.snap && app.snap.host === app.you; }
function myRoles() { const p = me(); return p ? p.roles : []; }
function input(m) { app.net && app.net.input(m); }

function onSnap() {
  const s = app.snap;
  const roles = myRoles();
  if (!roles.includes(app.active)) app.active = roles[0] || null;
  if (s.phase !== app.phaseShown) { app.phaseShown = s.phase; enterPhase(s.phase); }
  else if (s.phase !== 'chase') renderScreen();
  if (s.phase === 'chase' && s.mission && app.worldSeed !== s.mission.seed) {
    app.worldSeed = s.mission.seed; app.world = S.genWorld(s.mission.seed, s.mission.mods); world.buildMap(app.world);
    app.radio = []; app.photos = []; app.lastHp = null;
  }
  if (s.phase === 'chase') { world.setPaint(s.save.paint || 'yellow'); updateHud(); }
  else if (app.saveCode && s.save) { // keep a copy of the campaign in this browser in case the server restarts
    const j = JSON.stringify(s.save);
    if (j !== app.savedJson) { app.savedJson = j; const all = store.get('saves', {}); all[app.saveCode] = s.save; store.set('saves', all); }
  }
}
function onEvent(e) {
  if (e.type === 'radio') { pushRadio(e.who, e.text, e.kind); if (e.kind === 'alert') sfx.alert(); }
  else if (e.type === 'chat') pushRadio(e.from, e.text, e.quick ? 'info' : 'chat', e.color);
  else if (e.type === 'toast') toast(e.text);
  else if (e.type === 'dp') { if (e.n >= 15) floatText('+' + e.n + ' ' + catName(e.cat), '#ffcf3f'); }
  else if (e.type === 'photo') { if (e.ok) { toast(e.by + ': photo graded ' + e.grade + ' (+' + e.dp + ')'); } else if (e.by === (me() || {}).name) toast(e.why); }
  else if (e.type === 'hit') { app.dmg = 1; sfx.thud(); }
  else if (e.type === 'touchdown') sfx.siren();
  else if (e.type === 'probehit') { sfx.beep(e.direct ? 1 : 0); if (e.direct) center('DIRECT HIT!', '#37e07a'); }
  else if (e.type === 'rtag') { if (e.ok) center('HOOK TAGGED', '#ff4fd8'); else toast('Miss. Radar recalibrating.'); }
  else if (e.type === 'objective') center('Objective complete', '#37e07a');
  else if (e.type === 'sweep') sfx.ping();
  else if (e.type === 'fixed') sfx.wrench();
  else if (e.type === 'scout' && e.found === 0 && myRoles().includes('navigator')) toast('Roads look clear there.');
}
const catName = c => ({ radar: 'radar', spotter: 'spotting', photo: 'photo', probe: 'probe', daring: 'daring', bonus: 'bonus' }[c] || c);

// ---------- screens ----------
function setScreen(html) { $('ui').innerHTML = html ? '<div class="screen">' + html + '</div>' : ''; }
function showMenu() {
  app.phaseShown = null; $('hud').classList.add('hidden');
  const p = app.profile, last = store.get('lastSave', '');
  const rank = p.dp > 6000 ? 'Legend' : p.dp > 2500 ? 'Veteran' : p.dp > 800 ? 'Chaser' : 'Rookie';
  setScreen(`<div class="menu">
    <div class="logo">STORMLINE</div>
    <div class="muted" style="margin-top:-8px">Co-op storm chasing for 1 to 8 friends. Chase the storm, get the data, make it back alive.</div>
    <div class="grid2">
      <div class="card">
        <h2>Your chaser</h2>
        <div class="row"><input id="nm" maxlength="16" placeholder="Your name" value="${esc(p.name)}"></div>
        <p class="muted">Rank: <b>${rank}</b> · ${p.chases} chases · ${p.dp} data collected · best photo ${esc(p.best)}</p>
        <h2 style="margin-top:14px">Play solo</h2>
        <p class="muted">You hold every seat and switch roles with keys 1 to 7, or hand some seats to the autopilot. Works offline.</p>
        <button class="primary" id="solo">Play solo</button>
      </div>
      <div class="card">
        <h2>Play online with friends</h2>
        ${app.online ? `
        <p class="muted">Create a crew and share the 4-letter code. Up to 8 players, one role each or more.</p>
        <div class="row"><button class="primary" id="create">Create crew</button>
          <input id="savecode" maxlength="6" placeholder="Campaign code (optional)" value="${esc(last)}" style="width:200px;text-transform:uppercase"></div>
        <p class="muted" style="font-size:12px">Leave the campaign code empty to start a new campaign. Your last code is filled in.</p>
        <div class="row" style="margin-top:10px"><input id="joincode" maxlength="4" placeholder="Crew code" style="width:130px;text-transform:uppercase"><button id="join">Join crew</button></div>`
      : `<p class="muted">Online play needs the Stormline server running (node server.js). This copy of the game has no server, so only solo play works here.</p>`}
      </div>
    </div>
    <div class="card"><h3>How a chase works</h3>
      <p class="muted">Each player takes a seat in the van. The Driver drives, the Navigator plans routes and scouts flooded or closed roads, Radar finds the hook echo so everyone can see the tornado's track, the Spotter tags hazards and confirms funnels, the Photographer shoots the tornado, the Probe Tech drops probes in its path, and the Mechanic/Medic keeps the van and crew working. Finish the objectives, then stop at a shelter flag and press E to get home. If the van is destroyed or you're out after dark, the chase fails.</p>
    </div>
  </div>`);
  const nm = $('nm'); nm.oninput = () => { p.name = nm.value.trim(); store.set('profile', p); };
  $('solo').onclick = () => start(false);
  if (app.online) {
    $('create').onclick = () => start(true, 'create');
    $('join').onclick = () => start(true, 'join');
    $('joincode').onkeydown = e => { if (e.key === 'Enter') start(true, 'join'); };
  }
  audioInit();
}
function start(online, how) {
  const name = (app.profile.name || 'Chaser').slice(0, 16);
  app.snap = null; app.prev = null; app.phaseShown = null; app.worldSeed = null;
  if (app.net) app.net.close();
  if (!online) { app.net = new LocalNet(onMsg, name); return; }
  app.net = new OnlineNet(onMsg, () => { if (app.snap) { toast('Connection lost. Rejoining...'); setTimeout(() => { if (app.code) { app.net = new OnlineNet(onMsg); app.net.send({ t: 'join', code: app.code, name, token: app.profile.token }); } }, 1500); } });
  if (how === 'create') { const sc = ($('savecode').value || '').toUpperCase().trim(); app.net.send({ t: 'create', name, token: app.profile.token, saveCode: sc, save: store.get('saves', {})[sc] || null }); }
  else app.net.send({ t: 'join', code: ($('joincode').value || '').toUpperCase().trim(), name, token: app.profile.token });
}
function enterPhase(ph) {
  document.exitPointerLock && document.pointerLockElement && document.exitPointerLock();
  $('hud').classList.toggle('hidden', ph !== 'chase');
  if (ph === 'chase') { setScreen(''); app.view.orbit = 0; buildRolebar(); return; }
  if (ph === 'debrief') recordProfile();
  renderScreen();
}
function renderScreen() {
  const s = app.snap; if (!s) return;
  // avoid wiping text inputs while typing
  const ae = document.activeElement; if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT') && $('ui').contains(ae)) return;
  if (s.phase === 'lobby') setScreen(lobbyHtml(s)), bindLobby(s);
  else if (s.phase === 'briefing') setScreen(briefHtml(s)), bindCommon();
  else if (s.phase === 'debrief') setScreen(debriefHtml(s)), bindCommon();
  else if (s.phase === 'garage') setScreen(garageHtml(s)), bindCommon();
  else if (s.phase === 'ending') setScreen(endingHtml(s)), bindCommon();
}
function crewList(s) { return `<div class="players">${s.players.map(p => `<div class="player" style="border-color:${p.color}">${esc(p.name)}${p.id === s.host ? ' ★' : ''}<br><small>${p.roles.length ? p.roles.map(r => ROLE_INFO[r].name).join(', ') : 'no seat yet'}</small></div>`).join('')}</div>`; }
function campaignBox(s) {
  const sv = s.save;
  if (s.mode === 'campaign') { const ch = Story.CHAPTERS[Math.min(8, sv.chapter) - 1]; return `<p><b>Chapter ${ch.id} of 8: ${esc(ch.title)}</b><br><span class="muted">${esc(ch.subtitle)}</span></p><p class="muted">Funding $${sv.money} · season data ${sv.totalDp} · town trust ${sv.trust}</p>`; }
  if (s.mode === 'season') return `<p><b>Storm Season</b>: back-to-back chases that get harder until the van fails.<br><span class="muted">Current run: round ${sv.seasonRound + 1}, ${sv.seasonScore} data. Funding $${sv.money}.</span></p>${(sv.best || []).length ? '<p class="muted">Best seasons: ' + sv.best.map(b => b.score + ' (' + b.rounds + ' rounds)').join(', ') + '</p>' : ''}`;
  return `<p><b>Quick Chase</b>: one random chase on a fresh map. Funding $${sv.money}.</p>`;
}
function lobbyHtml(s) {
  const host = isHost(), mine = myRoles();
  const owner = r => s.players.find(p => p.roles.includes(r));
  return `<div class="menu">
    <div class="row" style="justify-content:space-between">
      <div><div class="muted">${app.code === 'SOLO' ? 'Solo crew' : 'Crew code (share it with friends)'}</div><div class="code">${esc(app.code)}</div></div>
      ${app.saveCode ? `<div class="card" style="padding:10px"><div class="muted">Campaign code, to continue later</div><b style="font-size:20px;letter-spacing:.15em">${esc(app.saveCode)}</b></div>` : ''}
      <button id="leave">Leave</button>
    </div>
    <div class="card"><h3>Crew (${s.players.length}/8)</h3>${crewList(s)}</div>
    <div class="card"><div class="row" style="justify-content:space-between"><h3>Pick your seat${mine.length > 1 ? 's' : ''}</h3><span class="muted">Click to take or drop a seat. Empty seats run on autopilot.</span></div>
      <div class="roles">${ROLES.map(r => { const o = owner(r); return `<div class="role ${mine.includes(r) ? 'mine' : ''}" data-role="${r}"><span class="who" style="color:${o ? o.color : '#7f8fa0'}">${o ? esc(o.name) : 'autopilot'}</span><b>${ROLE_INFO[r].key}. ${ROLE_INFO[r].name}</b><p>${ROLE_INFO[r].job}</p></div>`; }).join('')}</div>
      ${host ? '<div class="row" style="margin-top:10px"><button id="auto">Auto-assign seats</button></div>' : ''}
    </div>
    <div class="grid2">
      <div class="card"><h3>Mode and difficulty</h3>
        ${host ? `<div class="row"><select id="mode"><option value="campaign">Story campaign (8 chapters)</option><option value="quick">Quick chase</option><option value="season">Storm Season (endless)</option></select>
        <select id="diff">${Object.keys(DIFF).map(k => `<option value="${k}">${DIFF[k].name}</option>`).join('')}</select></div>` : `<p>${esc(s.mode)} · ${esc(DIFF[s.difficulty].name)}</p>`}
        ${campaignBox(s)}
        ${host ? '<button class="primary" id="start">Start briefing</button>' : '<p class="muted">Waiting for the host to start.</p>'}
      </div>
      <div class="card"><h3>Garage</h3>${upgradesHtml(s)}</div>
    </div>
  </div>`;
}
function upgradesHtml(s) {
  const sv = s.save;
  return `<p>Funding: <b>$${sv.money}</b></p><div class="upgrades">${Object.keys(UPGRADES).map(k => { const u = UPGRADES[k], lv = sv.upgrades[k] || 0, cost = u.cost[lv]; return `<div class="upg"><b>${u.name}</b><div class="pips">${u.cost.map((_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}</div><small>${u.desc}</small><div style="margin-top:6px">${cost === undefined ? '<span class="tag">Maxed</span>' : `<button data-buy="${k}" ${sv.money < cost ? 'disabled' : ''}>Buy $${cost}</button>`}</div></div>`; }).join('')}</div>
  <p style="margin-top:10px">Van paint: ${S.PAINTS.map(p => `<button data-paint="${p}" ${sv.paints.includes(p) ? '' : 'disabled'} style="${sv.paint === p ? 'outline:2px solid var(--accent)' : ''}">${p}${sv.paints.includes(p) ? '' : ' (locked)'}</button>`).join(' ')}</p>`;
}
function bindCommon() {
  document.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => input({ a: 'buy', k: b.dataset.buy }));
  document.querySelectorAll('[data-paint]').forEach(b => b.onclick = () => input({ a: 'paint', paint: b.dataset.paint }));
  document.querySelectorAll('[data-vote]').forEach(b => b.onclick = () => input({ a: 'vote', opt: +b.dataset.vote }));
  const bind = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  bind('go', () => input({ a: 'go' }));
  bind('next', () => input({ a: 'debrief_done' }));
  bind('start', () => input({ a: 'start' }));
  bind('tolobby', () => input({ a: 'tolobby' }));
  bind('leave', () => { if (app.net) app.net.close(); app.net = null; app.snap = null; showMenu(); });
}
function bindLobby(s) {
  bindCommon();
  document.querySelectorAll('.role').forEach(el => el.onclick = () => {
    const r = el.dataset.role, mine = myRoles().slice();
    const i = mine.indexOf(r); if (i >= 0) mine.splice(i, 1); else mine.push(r);
    input({ a: 'roles', roles: mine });
  });
  const auto = $('auto'); if (auto) auto.onclick = () => input({ a: 'autoassign' });
  const mode = $('mode'), diff = $('diff');
  if (mode) { mode.value = s.mode; diff.value = s.difficulty; mode.onchange = diff.onchange = () => input({ a: 'settings', mode: mode.value, difficulty: diff.value }); }
}
function briefHtml(s) {
  const m = s.mission;
  return `<div class="menu"><div class="card brief">
    <div class="muted">${m.chapter ? 'Chapter ' + m.chapter + ' of 8' : esc(m.title)} · ${esc(DIFF[m.difficulty].name)}</div>
    <h1>${esc(m.title)}</h1><p class="muted">${esc(m.subtitle)}</p>
    ${m.brief.map(([who, text]) => `<p><span class="who">${esc((Story.CAST[who] || { name: who }).name)}:</span> ${esc(text)}</p>`).join('')}
    <h3 style="margin-top:12px">Objectives</h3>${m.objectives.map(o => `<div class="obj">○ ${esc(S.objText(o))}</div>`).join('')}
    ${m.mods.length ? `<p class="warn">Conditions: ${m.mods.map(x => ({ hail: 'big hail', night: 'night chase', flood: 'flooded roads', rival: 'rival crew', wanderer: 'the Wanderer' }[x] || x)).join(', ')}</p>` : ''}
    <h3>Your seat${myRoles().length > 1 ? 's' : ''}</h3><p>${myRoles().map(r => `<b>${ROLE_INFO[r].name}</b>: ${ROLE_INFO[r].job}`).join('<br>') || 'Spectating'}</p>
    ${crewList(s)}
    <div class="row" style="margin-top:12px">${isHost() ? '<button class="primary" id="go">Roll out</button>' : '<span class="muted">Waiting for the host to roll out.</span>'}</div>
  </div></div>`;
}
function debriefHtml(s) {
  const r = s.result; if (!r) return '';
  const titles = { success: ['Mission complete', 'good'], retreat: ['Made it back, objectives missed', 'warn'], destroyed: ['The van was destroyed', 'bad'], stranded: ['Stranded after dark', 'bad'] };
  const [tt, cls] = titles[r.how] || [r.how, ''];
  const photos = r.photos.filter(p => p.thumb || true);
  return `<div class="menu"><div class="card">
    <div class="muted">${esc(r.title)}</div><div class="big ${cls}">${tt}</div>
    <p>${r.town ? 'Sheltered at ' + esc(r.town) + '. ' : ''}${r.dp} data points · funding earned <b>$${r.money}</b> · van at ${r.hp} hull</p>
    ${r.objectives.map(o => `<div class="obj ${o.done ? 'done' : ''}">${o.done ? '✓' : '✗'} ${esc(o.text)}</div>`).join('')}
    ${r.unlock ? `<p class="good">New van paint unlocked: ${esc(r.unlock)}</p>` : ''}
    ${r.seasonOver ? `<p class="bad">Season over after ${r.seasonOver.rounds} rounds with ${r.seasonOver.score} data points.</p>` : ''}
  </div>
  <div class="grid2">
    <div class="card"><h3>Awards</h3>${r.awards.map(a => `<p><b>${esc(a.title)}</b>: ${esc(a.who)} <span class="muted">(${esc(a.why)})</span></p>`).join('') || '<p class="muted">No awards this time.</p>'}
      <h3>Crew data</h3>${r.players.map(p => `<p><span style="color:${p.color}">●</span> ${esc(p.name)}: ${p.dp}</p>`).join('')}
      <p class="muted">Radar ${r.dpLog.radar || 0} · Spotting ${r.dpLog.spotter || 0} · Photos ${r.dpLog.photo || 0} · Probes ${r.dpLog.probe || 0} · Daring ${r.dpLog.daring || 0}</p></div>
    <div class="card"><h3>Photo album</h3>${photos.length ? `<div class="album">${photos.map(p => `<div class="photo">${p.thumb ? `<img src="${p.thumb}" alt="">` : ''}<span class="${p.grade === 'S' || p.grade === 'A' ? 'good' : ''}">${p.grade}</span><em>${esc(p.by)} · EF${p.ef} · ${p.dist} m</em></div>`).join('')}</div>` : '<p class="muted">No photos this chase.</p>'}</div>
  </div>
  <div class="row">${isHost() ? '<button class="primary" id="next">Continue</button>' : '<span class="muted">Waiting for the host.</span>'}</div></div>`;
}
function garageHtml(s) {
  const v = s.vote;
  const nextLabel = s.mode === 'campaign' ? 'Brief chapter ' + Math.min(8, s.save.chapter) : s.mode === 'season' ? 'Next round' : 'New quick chase';
  return `<div class="menu">
    ${v ? `<div class="card"><h3>Crew decision</h3><p>${esc(v.text)}</p>${v.done ? `<p class="good">Decided: ${esc(v.options[v.pick])}</p>` : `<div class="row">${v.options.map((o, i) => `<button data-vote="${i}" style="${v.votes[app.you] === i ? 'outline:2px solid var(--accent)' : ''}">${esc(o)} (${Object.values(v.votes).filter(x => x === i).length})</button>`).join('')}</div><p class="muted">Majority wins. ${v.left}s left.</p>`}</div>` : ''}
    <div class="card"><h3>Garage</h3>${upgradesHtml(s)}</div>
    <div class="card">${campaignBox(s)}<div class="row">${isHost() ? `<button class="primary" id="start">${nextLabel}</button><button id="tolobby">Back to lobby</button>` : '<span class="muted">Waiting for the host.</span>'}</div></div>
  </div>`;
}
function endingHtml(s) {
  const e = s.ending || {};
  return `<div class="menu"><div class="card"><div class="muted">The end of the season</div><h1>${esc(e.title)}</h1><p>${esc(e.text)}</p>
    <p class="muted">Season data ${s.save.totalDp} · town trust ${s.save.trust} · funding $${s.save.money}</p>
    <p>Thanks for chasing. Try the campaign on a harder difficulty, or test the crew in Storm Season.</p>
    ${isHost() ? '<button class="primary" id="tolobby">Back to lobby</button>' : ''}</div></div>`;
}
function recordProfile() {
  const r = app.snap.result; if (!r) return; const p = app.profile;
  p.chases++; const mine = r.players.find(x => x.name === (me() || {}).name); if (mine) p.dp += mine.dp;
  const order = 'DCBAS'; for (const ph of r.photos) if (ph.by === (me() || {}).name && order.indexOf(ph.grade) > order.indexOf(p.best)) p.best = ph.grade;
  store.set('profile', p);
}

// ---------- HUD ----------
function buildRolebar() {
  const roles = myRoles();
  $('rolebar').innerHTML = roles.map(r => `<button data-r="${r}">${ROLE_INFO[r].key} ${ROLE_INFO[r].name}</button>`).join('') + '<button data-help="1">? Controls</button>';
  $('rolebar').querySelectorAll('[data-r]').forEach(b => b.onclick = () => setActive(b.dataset.r));
  $('rolebar').querySelector('[data-help]').onclick = () => { app.showHelp = !app.showHelp; };
  const lines = ['Go go go!', 'Stop the van!', 'Turn around!', 'Tornado on the ground!', 'Hazard ahead!', 'Need repairs!', 'Nice shot!', 'Get us to a shelter!'];
  $('quick').innerHTML = lines.map((l, i) => `<button data-q="${i}">${l}</button>`).join('');
  $('quick').querySelectorAll('[data-q]').forEach(b => b.onclick = () => input({ a: 'quick', n: +b.dataset.q }));
}
function setActive(r) {
  if (!myRoles().includes(r)) return;
  if (app.active === 'driver' && r !== 'driver') { input({ a: 'drive', thr: 0, steer: 0, hb: false, bst: false }); app.driveSent = ''; }
  app.active = r; app.focus.holding = false;
  if (document.pointerLockElement && !(r === 'spotter' || r === 'photo')) document.exitPointerLock();
  if ((r === 'spotter' || r === 'photo') && app.snap && app.snap.van) { app.view.yaw = app.snap.van.h; app.view.pitch = 0.08; app.view.fov = r === 'spotter' ? 22 : 45; }
  app.panelKey = null;
}
function pushRadio(who, text, kind, color) {
  const name = (Story.CAST[who] || {}).name || (who === 'system' ? 'Van' : who);
  app.radio.push({ name, text, kind, color, at: performance.now() }); if (app.radio.length > 7) app.radio.shift();
  $('radio').innerHTML = app.radio.map(r => `<div class="${r.kind}"><b style="${r.color ? 'color:' + r.color : ''}">${esc(r.name)}:</b> ${esc(r.text)}</div>`).join('');
}
let toastT = 0;
function toast(t) { const b = $('banner'); b.innerHTML = `<div>${esc(t)}</div>`; toastT = performance.now() + 2600; }
let centerT = 0;
function center(t, color) { const c = $('centermsg'); c.textContent = t; c.style.color = color || '#fff'; centerT = performance.now() + 1600; }
const floats = [];
function floatText(t, color) { floats.push({ t, color, at: performance.now() }); }
function bar(v, max, color) { return `<div class="bar2"><i style="width:${clamp(v / max * 100, 0, 100)}%;background:${color}"></i></div>`; }
function fmt(t) { t = Math.max(0, Math.round(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); }
function updateHud() {
  const s = app.snap, v = s.van; if (!v) return;
  $('mtitle').textContent = s.mission.title;
  const left = s.timeLimit - s.t;
  $('timer').innerHTML = left > 0 ? fmt(left) : `<span class="bad">DARK ${fmt(90 + left)}</span>`;
  $('dp').textContent = s.dp;
  $('objectives').innerHTML = '<b>Objectives</b>' + s.mission.objectives.map(o => `<div class="obj ${o.done ? 'done' : ''}">${o.done ? '✓' : '○'} ${esc(S.objText(o))}${progress(o, s)}</div>`).join('');
  const pc = (x) => x > 60 ? '#37e07a' : x > 30 ? '#ffb340' : '#ff5a5a';
  $('vanbox').innerHTML = `<b>Van</b> ${Math.round(Math.abs(v.v) * 3.6)} km/h · probes ${v.probes}<br>Hull ${v.hp}/${v.maxHp}${bar(v.hp, v.maxHp, pc(v.hp / v.maxHp * 100))}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0 8px">${['engine', 'tires', 'glass', 'dish'].map(k => `<div>${k} ${v.parts[k]}${bar(v.parts[k], 100, pc(v.parts[k]))}</div>`).join('')}</div>`;
  $('crewbox').innerHTML = '<b>Crew</b>' + ROLES.map(r => { const o = s.players.find(p => p.roles.includes(r)); const sh = s.crew[r].shaken > 0; return `<div><span>${ROLE_INFO[r].name}</span><span style="color:${sh ? '#ff5a5a' : o ? o.color : '#7f8fa0'}">${sh ? 'SHAKEN ' + Math.ceil(s.crew[r].shaken) + 's' : o ? esc(o.name) : 'auto'}</span></div>`; }).join('');
  $('rolebar').querySelectorAll('[data-r]').forEach(b => { b.classList.toggle('active', b.dataset.r === app.active); b.classList.toggle('shaken', s.crew[b.dataset.r].shaken > 0); });
  if (app.lastHp != null && v.hp < app.lastHp - 3) app.dmg = 1;
  app.lastHp = v.hp;
  updatePanel();
}
function progress(o, s) {
  const c = s.counts; let a = null, b = o.n;
  if (o.type === 'dp') a = s.dp; else if (o.type === 'probeHit') a = c.probeHit; else if (o.type === 'tag') a = c.tag; else if (o.type === 'confirm') a = c.confirm;
  return a != null && !o.done ? ` <small>(${Math.min(a, b)}/${b})</small>` : '';
}
function seqHtml(tk) { return `<div class="seq">${tk.seq.map((k, i) => `<span class="${i < tk.idx ? 'ok' : i === tk.idx ? 'next' : ''}">${({ U: '↑', D: '↓', L: '←', R: '→' })[k]}</span>`).join('')}</div>`; }
function updatePanel() {
  const s = app.snap, r = app.active, v = s.van, P = $('panel');
  if (!r) { P.innerHTML = '<h3>Spectating</h3><span class="keys">Pick a seat in the lobby next time.</span>'; return; }
  const shaken = s.crew[r].shaken > 0;
  let h = `<h3>${ROLE_INFO[r].name}${shaken ? ' <span class="bad">· SHAKEN, wait for the medic</span>' : ''}</h3>`;
  const atShelter = s.van && Math.abs(v.v) < 2.5 && app.world && app.world.towns.some(t => Math.hypot(t.x - v.x, t.z - v.z) < 36);
  if (r === 'driver') {
    const nxt = s.route[0]; let dir = '';
    if (nxt) { const want = Math.atan2(nxt.x - v.x, nxt.z - v.z); let d = want - v.h; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; dir = Math.abs(d) < 0.3 ? 'straight ahead' : d > 0 ? (d > 2 ? 'turn around (left)' : 'turn left') : (d < -2 ? 'turn around (right)' : 'turn right'); dir = `Next waypoint: <b>${dir}</b>, ${Math.round(Math.hypot(nxt.x - v.x, nxt.z - v.z))} m`; }
    h += `<div>Speed <b>${Math.round(Math.abs(v.v) * 3.6)} km/h</b> · Boost ${bar(v.boost, 100, '#4fd1ff')}${dir || '<span class="muted">No route. Ask the navigator, or follow the storm.</span>'}</div>
      <div class="keys">W/S or ↑/↓ drive · A/D or ←/→ steer · Space handbrake · Shift boost · right-drag to look around · wheel to zoom</div>`;
  } else if (r === 'navigator') {
    h += `<div>Route: ${s.route.length ? s.route.length + ' waypoints' : 'none'} · ${s.known.length} road reports</div><div class="keys">Left-click the map to plan a route on roads · Right-click to get a road report (floods, closures, dirt) · C clears the route · M hides the map</div>`;
  } else if (r === 'radar') {
    const age = s.radar.scan ? Math.round(s.t - s.radar.scan.t) : null;
    h += `<div>Sweep charge ${bar(s.radar.charge, 1, '#37e07a')}${age != null ? 'Last scan ' + age + ' s ago' : 'No scan yet'}${s.radar.lock ? ' · <span class="bad">recalibrating</span>' : ''}</div><div class="keys">Hold Space to charge a sweep (keep holding until it fires) · Click the curled hook echo on the scope to tag it and show the tornado track to everyone</div>`;
  } else if (r === 'spotter') {
    h += `<div>${s.confirmed ? '<span class="good">Funnel confirmed: photos and probes count more</span>' : 'Find hazards (marked ?) and the funnel.'}</div><div class="keys">Click the view to aim with the mouse (Esc to release) · A/D or arrows also aim · Wheel to zoom · Click to tag what is in the crosshair</div>`;
  } else if (r === 'photo') {
    h += `<div>${s.photos} photos this chase · zoom ${(40 / app.view.fov).toFixed(1)}x</div><div class="keys">Click the view to aim (Esc to release) · Hold the mouse button to focus and let go when the ring locks · Wheel to zoom · A/D or arrows also aim</div>`;
  } else if (r === 'probe') {
    const tk = s.tasks.probe;
    let pathMsg = '';
    for (const st of s.storms) if (st.fc && st.tor) { const d = distToTrack(v, st); pathMsg = d < 40 ? '<span class="good">The van is in the forecast path!</span>' : `Forecast path is ${Math.round(d)} m away.`; }
    h += `<div>Probes left: <b>${v.probes}</b> · ${Math.abs(v.v) > 2 ? '<span class="warn">Van must stop to arm</span>' : '<span class="good">Van stopped</span>'} · ${pathMsg || '<span class="muted">Ask radar to tag the hook for a forecast path.</span>'}</div>
      ${tk && tk.by === app.you ? seqHtml(tk) + '<div class="keys">Type the arrows in order. A wrong key starts over.</div>' : `<button id="arm" ${v.probes && Math.abs(v.v) <= 2 ? '' : 'disabled'}>Arm probe (P)</button> <span class="keys">Drive over a dropped probe slowly to pick it up again.</span>`}`;
  } else if (r === 'tech') {
    const tk = s.tasks.tech;
    const shakenRoles = ROLES.filter(x => s.crew[x].shaken > 0);
    h += tk && tk.by === app.you ? `<div>${tk.kind === 'heal' ? 'Calming the ' + ROLE_INFO[tk.target].name : 'Repairing ' + tk.target}</div>${seqHtml(tk)}<div class="keys">Type the arrows in order. Esc cancels.</div>` :
      `<div class="parts">${['hull', 'engine', 'tires', 'glass', 'dish'].map(k => `<button data-fix="${k}">${k} ${k === 'hull' ? v.hp : v.parts[k]}</button>`).join('')}</div>
      <div style="margin-top:6px">${shakenRoles.length ? shakenRoles.map(x => `<button data-heal="${x}" class="primary">Treat ${ROLE_INFO[x].name}</button>`).join(' ') : '<span class="muted">Nobody is shaken.</span>'}</div>
      <div class="keys">Pick a part to fix (tires need the van stopped), then type the arrows.</div>`;
  }
  if (atShelter) h += `<div class="good" style="margin-top:6px"><b>At a shelter.</b> Press E to head home${s.mission.objectives.filter(o => o.type !== 'extract').every(o => o.done) ? '' : ' (objectives not finished yet)'}.</div>`;
  if (app.showHelp) h += `<div class="keys" style="margin-top:6px">1-7 switch your seats · G pings the spot under your mouse · T chat · E head home at a shelter · Tab overview camera</div>`;
  const key = h + (tkKey(s));
  if (key === app.panelKey) return; app.panelKey = key;
  P.innerHTML = h;
  const arm = $('arm'); if (arm) arm.onclick = () => input({ a: 'task', kind: 'probe' });
  P.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => input({ a: 'task', kind: 'repair', target: b.dataset.fix }));
  P.querySelectorAll('[data-heal]').forEach(b => b.onclick = () => input({ a: 'task', kind: 'heal', target: b.dataset.heal }));
}
const tkKey = s => JSON.stringify(s.tasks);
function distToTrack(v, st) { let best = 1e9; for (let k = 0; k <= 10; k++) { const x = st.tor.x + st.vx * k * 4, z = st.tor.z + st.vz * k * 4; best = Math.min(best, Math.hypot(v.x - x, v.z - z)); } return best; }

// ---------- 2D maps: minimap, navigator map, radar scope ----------
function drawMap(cv, st, full) {
  const c = cv.getContext('2d'), W = cv.width, H = cv.height, w = app.world; if (!w) return;
  const v = st.van;
  // full map shows the whole county; minimap is centred on the van
  const scale = full ? W / SIZE : W / 700, ox = full ? 0 : v.x - 350, oz = full ? 0 : v.z - 350;
  const X = x => (x - ox) * scale, Z = z => (z - oz) * scale;
  c.fillStyle = '#16241a'; c.fillRect(0, 0, W, H);
  const known = new Set(st.known), nav = myRoles().includes('navigator');
  c.lineCap = 'round';
  const seg = (x1, z1, x2, z2, status, id) => {
    const k = known.has(id); let col = '#56606c', lw = full ? 3 : 4;
    if (k) col = status === 0 ? '#ff4a4a' : status === 2 ? '#9a7448' : status === 3 ? '#3f8fd6' : '#8c96a2';
    else if (nav) col = '#4d5560';
    c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(X(x1), Z(z1)); c.lineTo(X(x2), Z(z2)); c.stroke();
    if (k && status === 0) { const mx = X((x1 + x2) / 2), mz = Z((z1 + z2) / 2); c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(mx - 4, mz - 4); c.lineTo(mx + 4, mz + 4); c.moveTo(mx + 4, mz - 4); c.lineTo(mx - 4, mz + 4); c.stroke(); }
  };
  const nx = i => S.nodeX(i), NL = w.LINES.length;
  for (let i = 0; i < NL; i++) { c.strokeStyle = '#4d5560'; c.lineWidth = 2; c.beginPath(); c.moveTo(X(nx(i)), Z(0)); c.lineTo(X(nx(i)), Z(nx(0))); c.moveTo(X(nx(i)), Z(nx(NL - 1))); c.lineTo(X(nx(i)), Z(SIZE)); c.moveTo(X(0), Z(nx(i))); c.lineTo(X(nx(0)), Z(nx(i))); c.moveTo(X(nx(NL - 1)), Z(nx(i))); c.lineTo(X(SIZE), Z(nx(i))); c.stroke(); }
  for (let i = 0; i < NL - 1; i++) for (let j = 0; j < NL; j++) seg(nx(i), nx(j), nx(i + 1), nx(j), w.segH[i][j], 'h' + i + '_' + j);
  for (let i = 0; i < NL; i++) for (let j = 0; j < NL - 1; j++) seg(nx(i), nx(j), nx(i), nx(j + 1), w.segV[i][j], 'v' + i + '_' + j);
  // towns
  for (const t of w.towns) { c.fillStyle = t.base ? '#37e07a' : '#6fd8ff'; c.beginPath(); c.arc(X(t.x), Z(t.z), full ? 7 : 6, 0, 7); c.fill(); if (full) { c.fillStyle = '#fff'; c.font = '12px system-ui'; c.fillText(t.name, X(t.x) + 9, Z(t.z) - 6); } }
  // radar returns (only what the last sweep saw)
  const sc = st.radar.scan, age = sc ? st.t - sc.t : 99;
  if (sc && age < 40) {
    const a = clamp(1 - age / 40, 0.15, 1);
    for (const cell of sc.cells) { c.fillStyle = `rgba(255,120,60,${0.25 * a})`; c.beginPath(); c.arc(X(cell.x), Z(cell.z), cell.r * scale, 0, 7); c.fill(); if (cell.hook) { c.strokeStyle = `rgba(255,79,216,${a})`; c.lineWidth = 2; c.beginPath(); c.arc(X(cell.hx), Z(cell.hz), 12, 0, 5); c.stroke(); } }
  }
  // forecast tracks
  for (const s of st.storms) if (s.fc) {
    c.strokeStyle = '#ff4fd8'; c.lineWidth = 3; c.setLineDash([6, 4]); c.beginPath(); c.moveTo(X(s.tor.x), Z(s.tor.z)); c.lineTo(X(s.tor.x + s.vx * 40), Z(s.tor.z + s.vz * 40)); c.stroke(); c.setLineDash([]);
    c.fillStyle = s.tor.on ? '#ff4fd8' : 'rgba(255,79,216,0.5)'; c.beginPath(); c.arc(X(s.tor.x), Z(s.tor.z), Math.max(4, s.tor.r * scale), 0, 7); c.fill();
  }
  // route
  if (st.route.length) { c.strokeStyle = '#4fd1ff'; c.lineWidth = 3; c.beginPath(); c.moveTo(X(v.x), Z(v.z)); for (const p of st.route) c.lineTo(X(p.x), Z(p.z)); c.stroke(); }
  // hazards, probes, rival, pings
  for (const h of st.hazards) if (h.tagged) { c.fillStyle = '#ff3b3b'; c.fillRect(X(h.x) - 4, Z(h.z) - 4, 8, 8); }
  for (const p of st.probes) { c.fillStyle = '#ffc21a'; c.beginPath(); c.arc(X(p.x), Z(p.z), 4, 0, 7); c.fill(); }
  if (st.rival && Math.hypot(st.rival.x - v.x, st.rival.z - v.z) < st.sight * 1.5) { c.fillStyle = '#ff6b6b'; c.beginPath(); c.arc(X(st.rival.x), Z(st.rival.z), 5, 0, 7); c.fill(); }
  for (const pg of st.pings) { c.strokeStyle = pg.c; c.lineWidth = 2; c.beginPath(); c.arc(X(pg.x), Z(pg.z), 8 + (performance.now() / 80) % 10, 0, 7); c.stroke(); }
  // sight ring and van
  c.strokeStyle = 'rgba(255,255,255,0.15)'; c.lineWidth = 1; c.beginPath(); c.arc(X(v.x), Z(v.z), st.sight * scale, 0, 7); c.stroke();
  c.save(); c.translate(X(v.x), Z(v.z)); c.rotate(-v.h + Math.PI); c.fillStyle = '#ffcf3f'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(-6, 7); c.closePath(); c.fill(); c.restore();
  if (full) { c.fillStyle = 'rgba(255,255,255,0.7)'; c.font = '12px system-ui'; c.fillText('Roads: grey unknown · brown dirt · blue flooded · red closed. Storms show only after a radar sweep.', 10, H - 10); }
  c.fillStyle = 'rgba(255,255,255,0.6)'; c.font = 'bold 11px system-ui'; c.fillText('N', W / 2 - 4, 12);
}
function mapToWorld(cv, e) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * SIZE, z: (e.clientY - r.top) / r.height * SIZE }; }
function drawRadar(cv, st) {
  const c = cv.getContext('2d'), W = cv.width, H = cv.height, sc = st.radar.scan;
  c.fillStyle = '#04110a'; c.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2, R = W / 2 - 6;
  c.strokeStyle = 'rgba(80,255,140,0.25)'; c.lineWidth = 1;
  for (let k = 1; k <= 4; k++) { c.beginPath(); c.arc(cx, cy, R * k / 4, 0, 7); c.stroke(); }
  c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy - R); c.lineTo(cx, cy + R); c.stroke();
  // sweep beam while charging
  const ang = performance.now() / 300;
  if (st.radar.holding) { c.fillStyle = 'rgba(80,255,140,0.18)'; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, ang, ang + 0.5); c.closePath(); c.fill(); }
  if (sc) {
    const scale = R / sc.range, X = x => cx + (x - sc.vx) * scale, Y = z => cy + (z - sc.vz) * scale;
    const blob = (x, z, r, rgb, a) => { const g = c.createRadialGradient(X(x), Y(z), 0, X(x), Y(z), r * scale); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.beginPath(); c.arc(X(x), Y(z), r * scale, 0, 7); c.fill(); };
    for (const cl of sc.clutter) blob(cl.x, cl.z, cl.r, '60,200,90', 0.5);
    for (const cell of sc.cells) {
      blob(cell.x, cell.z, cell.r * 1.1, '60,200,90', 0.7);
      blob(cell.x + Math.cos(cell.ang) * cell.r * 0.3, cell.z + Math.sin(cell.ang) * cell.r * 0.3, cell.r * 0.7, '240,220,60', 0.75);
      blob(cell.x + Math.cos(cell.ang) * cell.r * 0.35, cell.z + Math.sin(cell.ang) * cell.r * 0.35, cell.r * 0.35, '235,60,40', 0.85);
      if (cell.hook) { // curled appendage around the mesocyclone
        c.strokeStyle = 'rgba(235,60,40,0.9)'; c.lineWidth = Math.max(3, 18 * scale * 2); c.beginPath();
        for (let k = 0; k <= 20; k++) { const t = k / 20, a2 = cell.ang + Math.PI * 0.6 + t * Math.PI * 1.5, rr = (60 - t * 45); const x = cell.hx + Math.cos(a2) * rr, z = cell.hz + Math.sin(a2) * rr; k ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z)); }
        c.stroke();
      }
    }
    c.fillStyle = '#ffcf3f'; c.beginPath(); c.arc(cx, cy, 4, 0, 7); c.fill();
    c.fillStyle = 'rgba(160,255,190,0.85)'; c.font = '12px system-ui'; c.fillText('Range ' + Math.round(sc.range) + ' m · scan ' + Math.round(st.t - sc.t) + ' s old', 10, H - 10);
  } else { c.fillStyle = 'rgba(160,255,190,0.85)'; c.font = '16px system-ui'; c.textAlign = 'center'; c.fillText('Hold Space to charge a sweep', cx, cy - 20); c.textAlign = 'left'; }
  c.fillStyle = 'rgba(80,255,140,0.9)'; c.fillRect(10, 10, (W - 20) * st.radar.charge, 6);
}
function radarToWorld(cv, e, st) { const sc = st.radar.scan; if (!sc) return null; const r = cv.getBoundingClientRect(); const R = r.width / 2 - 6 * r.width / cv.width; const px = e.clientX - r.left - r.width / 2, py = e.clientY - r.top - r.height / 2; return { x: sc.vx + px / R * sc.range, z: sc.vz + py / R * sc.range }; }

// ---------- aiming overlay (binoculars / camera) ----------
const aim = $('aim');
function sizeAim() { aim.width = innerWidth; aim.height = innerHeight; }
sizeAim();
function drawAim(st) {
  const c = aim.getContext('2d'), W = aim.width, H = aim.height; c.clearRect(0, 0, W, H);
  // shared on-screen markers: tagged hazards for everyone
  if (st && st.van && app.phaseShown === 'chase') {
    const fl = floats.filter(f => performance.now() - f.at < 1400);
    floats.length = 0; floats.push(...fl);
    fl.forEach((f, i) => { const k = (performance.now() - f.at) / 1400; c.globalAlpha = 1 - k; c.fillStyle = f.color; c.font = 'bold 20px system-ui'; c.textAlign = 'center'; c.fillText(f.t, W / 2, H * 0.4 - k * 60 - i * 24); c.globalAlpha = 1; c.textAlign = 'left'; });
  }
  const mode = app.view.mode;
  if (!st || !st.van || (mode !== 'binoculars' && mode !== 'camera')) return;
  const sight = st.sight;
  if (mode === 'binoculars') {
    c.fillStyle = 'rgba(0,0,0,0.92)'; c.beginPath(); c.rect(0, 0, W, H);
    const r = Math.min(W, H) * 0.36; c.arc(W / 2 - r * 0.55, H / 2, r, 0, 7, true); c.moveTo(W / 2 + r * 0.55 + r, H / 2); c.arc(W / 2 + r * 0.55, H / 2, r, 0, 7, true); c.fill('evenodd');
    // hazards visible to the spotter as "?" markers
    for (const h of st.hazards) {
      const d = Math.hypot(h.x - st.van.x, h.z - st.van.z); if (d > sight * 1.2) continue;
      const p = world.project(h.x, 2, h.z); if (p.behind || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) continue;
      c.fillStyle = h.tagged ? '#ff3b3b' : '#ffcf3f'; c.font = 'bold 22px system-ui'; c.textAlign = 'center'; c.fillText(h.tagged ? '!' : '?', p.x * W, p.y * H - 16); c.font = '12px system-ui'; c.fillText(h.tagged ? h.label : Math.round(d) + ' m', p.x * W, p.y * H + 22); c.textAlign = 'left';
    }
  } else {
    // camera viewfinder
    c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 2; const m = 40, L = 40;
    for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) { c.beginPath(); c.moveTo(x, y + sy * L); c.lineTo(x, y); c.lineTo(x + sx * L, y); c.stroke(); }
    c.strokeStyle = 'rgba(255,255,255,0.25)'; c.beginPath(); c.moveTo(W / 3, m); c.lineTo(W / 3, H - m); c.moveTo(2 * W / 3, m); c.lineTo(2 * W / 3, H - m); c.moveTo(m, H / 3); c.lineTo(W - m, H / 3); c.moveTo(m, 2 * H / 3); c.lineTo(W - m, 2 * H / 3); c.stroke();
    c.fillStyle = '#ff3030'; c.beginPath(); c.arc(W - 70, 70, 7, 0, 7); c.fill(); c.fillStyle = '#fff'; c.font = '14px system-ui'; c.fillText('REC', W - 58, 75);
    // focus ring: shrinks while holding, locks at the target ring
    const f = focusValue(); const base = Math.min(W, H) * 0.12;
    c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 2; c.beginPath(); c.arc(W / 2, H / 2, base, 0, 7); c.stroke();
    if (app.focus.holding) { const rr = base * (1 + 2.2 * (1 - f)); c.strokeStyle = f > 0.85 ? '#37e07a' : '#ffcf3f'; c.lineWidth = 3; c.beginPath(); c.arc(W / 2, H / 2, rr, 0, 7); c.stroke(); }
    const err = tornadoErr(st); c.fillStyle = '#fff'; c.font = '13px system-ui';
    c.fillText(err == null ? 'No tornado on the ground' : err.d > 700 ? 'Too far: ' + Math.round(err.d) + ' m' : 'Tornado ' + Math.round(err.d) + ' m · framing ' + Math.max(0, Math.round((1 - err.a / 0.18) * 100)) + '%', 60, H - 60);
    c.fillText('Zoom ' + (40 / app.view.fov).toFixed(1) + 'x', 60, H - 42);
  }
  // crosshair
  c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(W / 2 - 12, H / 2); c.lineTo(W / 2 + 12, H / 2); c.moveTo(W / 2, H / 2 - 12); c.lineTo(W / 2, H / 2 + 12); c.stroke();
  if (!document.pointerLockElement) { c.fillStyle = 'rgba(255,255,255,0.85)'; c.font = '15px system-ui'; c.textAlign = 'center'; c.fillText(app.noLock ? 'Right-drag or A/D to aim' : 'Click to aim with the mouse (right-drag also works)', W / 2, H / 2 + 60); c.textAlign = 'left'; }
}
function focusValue() { if (!app.focus.holding) return 0; const t = (performance.now() - app.focus.t) / 1000; const ph = (t / 1.6) % 2; return ph < 1 ? ph : 2 - ph; }
function tornadoErr(st) {
  let best = null;
  for (const s of st.storms) if (s.tor.on) { const d = Math.hypot(s.tor.x - st.van.x, s.tor.z - st.van.z); const a = Math.min(world.angleTo(s.tor.x, 25, s.tor.z), world.angleTo(s.tor.x, 60, s.tor.z), world.angleTo(s.tor.x, 8, s.tor.z)); if (!best || d < best.d) best = { d, a, s }; }
  return best;
}

// ---------- input ----------
const gl = $('gl');
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  const s = app.snap; if (!s || s.phase !== 'chase') return;
  const k = e.key.toLowerCase(); app.keys[k] = true;
  if (k >= '1' && k <= '7') { setActive(ROLES[+k - 1]); return; }
  if (k === 't') { e.preventDefault(); const t = prompt('Message to the crew'); if (t) input({ a: 'chat', text: t }); app.keys = {}; return; }
  if (k === 'e') input({ a: 'extract' });
  if (k === 'tab') { e.preventDefault(); app.overview = !app.overview; }
  if (k === 'g') { const p = world.groundAt(app.mouse.x, app.mouse.y); if (p) input({ a: 'ping', x: p.x, z: p.z }); }
  if (k === 'm') app.hideMap = !app.hideMap;
  if (k === ' ') e.preventDefault();
  const r = app.active;
  const arrow = { arrowup: 'U', arrowdown: 'D', arrowleft: 'L', arrowright: 'R' }[k];
  if (r === 'navigator' && k === 'c') input({ a: 'clearRoute' });
  if (r === 'radar' && k === ' ') input({ a: 'sweep', on: true });
  if (r === 'probe') { if (k === 'p' || k === 'enter') input({ a: 'task', kind: 'probe' }); if (arrow && s.tasks.probe) { e.preventDefault(); input({ a: 'key', kind: 'probe', k: arrow }); sfx.tick(); } }
  if (r === 'tech' && arrow && s.tasks.tech) { e.preventDefault(); input({ a: 'key', kind: s.tasks.tech.kind, k: arrow }); sfx.tick(); }
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase(); app.keys[k] = false;
  if (app.active === 'radar' && k === ' ') input({ a: 'sweep', on: false });
});
addEventListener('blur', () => { app.keys = {}; });
gl.addEventListener('mousemove', e => {
  app.mouse.x = e.clientX / innerWidth; app.mouse.y = e.clientY / innerHeight;
  if (document.pointerLockElement === gl) { const k = app.view.fov / 60 * 0.0025; app.view.yaw -= e.movementX * k; app.view.pitch = clamp(app.view.pitch - e.movementY * k, -0.3, 0.9); }
  else if (app.mouse.rdown && (app.view.mode === 'binoculars' || app.view.mode === 'camera')) { const k = app.view.fov / 60 * 0.004; app.view.yaw -= e.movementX * k; app.view.pitch = clamp(app.view.pitch - e.movementY * k, -0.3, 0.9); }
  else if (app.mouse.rdown) { app.view.orbit -= e.movementX * 0.006; }
});
gl.addEventListener('contextmenu', e => e.preventDefault());
gl.addEventListener('mousedown', e => {
  const s = app.snap; if (!s || s.phase !== 'chase') return;
  if (e.button === 2) { app.mouse.rdown = true; return; }
  const fp = app.view.mode === 'binoculars' || app.view.mode === 'camera';
  if (fp && !app.noLock && document.pointerLockElement !== gl) { lockPointer(); return; }
  if (app.view.mode === 'binoculars') spotterClick(s);
  if (app.view.mode === 'camera') { app.focus.holding = true; app.focus.t = performance.now(); }
});
addEventListener('mouseup', e => {
  if (e.button === 2) { app.mouse.rdown = false; return; }
  if (app.view.mode === 'camera' && app.focus.holding) { shoot(); }
});
gl.addEventListener('wheel', e => {
  if (app.view.mode === 'binoculars' || app.view.mode === 'camera') { const lo = app.view.mode === 'camera' ? 10 : 6, hi = app.view.mode === 'camera' ? 55 : 30; app.view.fov = clamp(app.view.fov * (e.deltaY > 0 ? 1.12 : 0.89), lo, hi); }
  else app.view.dist = clamp(app.view.dist * (e.deltaY > 0 ? 1.1 : 0.9), 8, 60);
}, { passive: true });
const big = $('bigmap');
big.addEventListener('contextmenu', e => e.preventDefault());
big.addEventListener('mousedown', e => {
  const s = app.snap; if (!s) return;
  if (app.active === 'navigator') { const p = mapToWorld(big, e); if (e.button === 2) input({ a: 'scout', x: p.x, z: p.z }); else if (e.shiftKey || e.button === 1) input({ a: 'ping', x: p.x, z: p.z }); else input({ a: 'route', x: p.x, z: p.z }); }
  else if (app.active === 'radar') { const p = radarToWorld(big, e, s); if (p) input({ a: 'rtag', x: p.x, z: p.z }); }
});
$('minimap').addEventListener('mousedown', e => { const s = app.snap; if (!s || !s.van) return; const r = e.target.getBoundingClientRect(); const x = s.van.x - 350 + (e.clientX - r.left) / r.width * 700, z = s.van.z - 350 + (e.clientY - r.top) / r.height * 700; input({ a: 'ping', x, z }); });
// Pointer lock can be refused (for example when the game is embedded in another page); then right-drag aims instead.
function lockPointer() {
  try { const r = gl.requestPointerLock && gl.requestPointerLock(); if (r && r.catch) r.catch(() => { app.noLock = true; }); if (!gl.requestPointerLock) app.noLock = true; } catch (e) { app.noLock = true; }
}
document.addEventListener('pointerlockerror', () => { app.noLock = true; });
function spotterClick(s) {
  // pick what is closest to the crosshair
  const tol = 0.06 * app.view.fov / 22;
  let best = null, ba = tol;
  for (const h of s.hazards) { if (h.tagged) continue; const a = world.angleTo(h.x, 1.5, h.z); if (a < ba) { ba = a; best = h.id; } }
  for (const st of s.storms) if (st.tor.on) { for (const y of [10, 40, 80]) { const a = world.angleTo(st.tor.x, y, st.tor.z); if (a < Math.max(ba, tol * 1.5)) { ba = a; best = 'tor' + st.id; } } }
  if (best != null) { input({ a: 'spot', target: best }); sfx.tick(); } else toast('Nothing in the crosshair.');
}
function shoot() {
  const s = app.snap; const f = focusValue(); app.focus.holding = false;
  const t = tornadoErr(s);
  app.captureNext = (thumb) => input({ a: 'shoot', err: t ? t.a : 1, focus: f, zoom: 40 / app.view.fov, thumb });
  sfx.shutter();
}
function sendDrive() {
  if (app.active !== 'driver' || !app.snap || app.snap.phase !== 'chase') return;
  const K = app.keys;
  const thr = (K['w'] || K['arrowup'] ? 1 : 0) - (K['s'] || K['arrowdown'] ? 1 : 0);
  const steer = (K['a'] || K['arrowleft'] ? 1 : 0) - (K['d'] || K['arrowright'] ? 1 : 0);
  const m = { a: 'drive', thr, steer, hb: !!K[' '], bst: !!K['shift'] };
  const sig = JSON.stringify(m), now = performance.now();
  if (sig !== app.driveSent || now - app.lastDrive > 300) { input(m); app.driveSent = sig; app.lastDrive = now; }
}

// ---------- interpolation ----------
function lerpState() {
  const a = app.prev, b = app.snap; if (!b || !b.van) return b;
  if (!a || !a.van || a.phase !== 'chase') return b;
  const span = Math.max(16, app.snapAt - app.prevAt), k = clamp((performance.now() - app.snapAt) / span, 0, 1.2);
  const L = (x, y) => x + (y - x) * k;
  const ang = (x, y) => { let d = y - x; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return x + d * k; };
  const st = Object.assign({}, b);
  st.van = Object.assign({}, b.van, { x: L(a.van.x, b.van.x), z: L(a.van.z, b.van.z), h: ang(a.van.h, b.van.h) });
  st.storms = b.storms.map(s => { const p = a.storms.find(q => q.id === s.id); if (!p) return s; return Object.assign({}, s, { x: L(p.x, s.x), z: L(p.z, s.z), tor: Object.assign({}, s.tor, { x: L(p.tor.x, s.tor.x), z: L(p.tor.z, s.tor.z) }) }); });
  if (b.rival && a.rival) st.rival = { x: L(a.rival.x, b.rival.x), z: L(a.rival.z, b.rival.z), h: ang(a.rival.h, b.rival.h) };
  return st;
}

// ---------- frame loop ----------
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  const s = app.snap;
  if (!s || s.phase !== 'chase' || !app.world) {
    world.showroom(s ? s.players : [], s ? s.save.paint : 'yellow'); world.renderShowroom(dt);
    drawAim(null); sfx.update(null, dt);
  } else {
    sendDrive();
    const r = app.active;
    const v = app.view;
    v.mode = app.overview ? 'overview' : r === 'spotter' ? 'binoculars' : r === 'photo' ? 'camera' : 'chase';
    if (v.mode === 'binoculars' || v.mode === 'camera') {
      const K = app.keys, turn = (K['a'] || K['arrowleft'] ? 1 : 0) - (K['d'] || K['arrowright'] ? 1 : 0), tilt = (K['w'] || K['arrowup'] ? 1 : 0) - (K['s'] || K['arrowdown'] ? 1 : 0);
      v.yaw += turn * dt * 1.2 * v.fov / 40; v.pitch = clamp(v.pitch + tilt * dt * 0.8 * v.fov / 40, -0.3, 0.9);
    }
    const st = lerpState();
    world.update(st, v, dt);
    world.render();
    if (app.captureNext) { const fn = app.captureNext; app.captureNext = null; let thumb = null; try { thumb = world.snapshotImage(); } catch (e) { } fn(thumb); }
    // overlays
    const showBig = (r === 'navigator' && !app.hideMap) || r === 'radar';
    big.classList.toggle('hidden', !showBig);
    if (showBig) { const px = Math.round(big.clientWidth * Math.min(2, devicePixelRatio)); if (big.width !== px) { big.width = big.height = px; } r === 'radar' ? drawRadar(big, st) : drawMap(big, st, true); }
    drawMap($('minimap'), st, false);
    drawAim(st);
    app.dmg = Math.max(0, app.dmg - dt * 2); $('dmgflash').style.opacity = app.dmg * 0.9 + (st.van.hp / st.van.maxHp < 0.25 ? 0.25 + 0.15 * Math.sin(now / 200) : 0);
    if (now > toastT) $('banner').innerHTML = '';
    if (now > centerT) $('centermsg').textContent = '';
    sfx.update(st, dt);
  }
  requestAnimationFrame(frame);
}

// ---------- audio (all procedural, no files) ----------
const sfx = (() => {
  let ctx = null, wind = null, windG = null, rainG = null, eng = null, engG = null, master = null;
  function noise(sec) { const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
  function init() {
    if (ctx) return; try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    master = ctx.createGain(); master.gain.value = 0.6; master.connect(ctx.destination);
    const nb = noise(3);
    wind = ctx.createBufferSource(); wind.buffer = nb; wind.loop = true; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; windG = ctx.createGain(); windG.gain.value = 0; wind.connect(lp); lp.connect(windG); windG.connect(master); wind.start(); app.windLp = lp;
    const rain = ctx.createBufferSource(); rain.buffer = nb; rain.loop = true; const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000; rainG = ctx.createGain(); rainG.gain.value = 0; rain.connect(hp); hp.connect(rainG); rainG.connect(master); rain.start();
    eng = ctx.createOscillator(); eng.type = 'sawtooth'; eng.frequency.value = 40; const elp = ctx.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 300; engG = ctx.createGain(); engG.gain.value = 0; eng.connect(elp); elp.connect(engG); engG.connect(master); eng.start();
  }
  function blip(freq, dur, type, vol, slide) { if (!ctx) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type || 'sine'; o.frequency.value = freq; if (slide) o.frequency.exponentialRampToValueAtTime(slide, ctx.currentTime + dur); g.gain.value = vol || 0.2; g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur); o.connect(g); g.connect(master); o.start(); o.stop(ctx.currentTime + dur); }
  function burst(dur, freq, vol) { if (!ctx) return; const s = ctx.createBufferSource(); s.buffer = noise(dur); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; const g = ctx.createGain(); g.gain.value = vol; g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur); s.connect(f); f.connect(g); g.connect(master); s.start(); }
  return {
    init,
    update(st, dt) {
      if (!ctx) return;
      if (!st) { windG.gain.value = 0.02; rainG.gain.value = 0; engG.gain.value = 0; return; }
      const nt = world.nearTor || 1e9, ns = world.nearestStorm || 1e9;
      windG.gain.value = clamp(1 - nt / 400, 0, 1) * 0.9 + clamp(1 - ns / 500, 0, 1) * 0.12;
      app.windLp.frequency.value = 250 + clamp(1 - nt / 300, 0, 1) * 900;
      rainG.gain.value = (world.inRain || 0) * 0.12 + (world.inHail || 0) * 0.15;
      engG.gain.value = 0.04 + Math.min(0.06, Math.abs(st.van.v) / 400); eng.frequency.value = 38 + Math.abs(st.van.v) * 3.2;
    },
    thunder(k) { burst(2.5, 140, 0.5 * k + 0.1); },
    siren() { blip(600, 1.2, 'triangle', 0.15, 900); setTimeout(() => blip(900, 1.2, 'triangle', 0.15, 600), 1200); },
    alert() { blip(880, 0.15, 'square', 0.08); },
    thud() { burst(0.3, 300, 0.6); },
    beep(big) { blip(big ? 1320 : 990, 0.25, 'square', 0.12); },
    ping() { blip(1500, 0.4, 'sine', 0.12, 700); },
    tick() { blip(1200, 0.05, 'square', 0.06); },
    shutter() { burst(0.08, 5000, 0.4); setTimeout(() => burst(0.06, 4000, 0.3), 90); },
    wrench() { blip(300, 0.1, 'square', 0.1); setTimeout(() => blip(420, 0.12, 'square', 0.1), 110); },
  };
})();
function audioInit() { const go = () => { sfx.init(); removeEventListener('pointerdown', go); removeEventListener('keydown', go); }; addEventListener('pointerdown', go); addEventListener('keydown', go); }
world.onThunder = k => setTimeout(() => sfx.thunder(k), 400 + (1 - k) * 2500);
