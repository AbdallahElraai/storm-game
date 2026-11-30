// Headless test: run missions with every seat on autopilot and check the game flows end to end.
const S = require('../shared/sim.js');
function run(mode, difficulty, chapter, seconds) {
  const g = new S.Game({ mode, difficulty, seed: 4242 + chapter, save: { chapter } });
  g.addPlayer('p1', 'Tester');
  g.handle('p1', { a: 'start' }); g.players.p1.roles = []; // everyone on autopilot
  g.handle('p1', { a: 'go' });
  let ev = {}, minHp = 1e9;
  for (let k = 0; k < seconds * 20 && g.phase === 'chase'; k++) {
    g.tick(0.05); minHp = Math.min(minHp, g.van.hp);
    for (const e of g.drain()) ev[e.type] = (ev[e.type] || 0) + 1;
    if (k % 200 === 0) JSON.stringify(g.snapshot());
  }
  const snapLen = g.phase === 'chase' ? JSON.stringify(g.snapshot()).length : 0;
  console.log(`${mode}/${difficulty} ch${chapter}: phase=${g.phase} t=${g.t.toFixed(0)} dp=${g.dp} how=${g.result && g.result.how} minHp=${minHp.toFixed(0)} storms=${g.spawned} photos=${g.photos.length} probes=${g.counts.probeHit} tags=${g.counts.tag} confirms=${g.counts.confirm} money=${g.result && g.result.money} snapBytes=${snapLen} events=${JSON.stringify(ev)}`);
  return g;
}
for (let ch = 1; ch <= 8; ch++) run('campaign', 'severe', ch, 700);
run('quick', 'calm', 1, 700); run('season', 'extreme', 1, 700);
// garage + vote flow
const g = run('campaign', 'calm', 1, 700);
if (g.phase === 'debrief') { g.handle('p1', { a: 'debrief_done' }); console.log('after debrief:', g.phase, g.vote && g.vote.text); g.handle('p1', { a: 'vote', opt: 1 }); console.log('vote done', g.vote && g.vote.done, 'money', g.save.money); g.handle('p1', { a: 'buy', k: 'armor' }); console.log('armor', g.save.upgrades); g.handle('p1', { a: 'start' }); console.log('next:', g.phase, g.mission.title); }
// route finding
const w = S.genWorld(7, ['flood']); const r = S.findRoute(w, 50, 50, 1000, 1000); console.log('route nodes', r.length, 'towns', w.towns.map(t => t.name).join(','), 'buildings', w.buildings.length, 'trees', w.trees.length, 'barriers', w.barriers.length);
