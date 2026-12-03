// Questionnaire review benchmark: rule layer always; AI layer with --ai (needs the local server and a Groq key).
// Usage: node scripts/q-benchmark.js            -> rules only
//        node scripts/q-benchmark.js --ai [url] -> rules + AI passes through /api/chat (default http://localhost:8080)
const path = require('path');
const B = require(path.join(__dirname, '../tests/golden/q-benchmark.json'));
const SCH = require(path.join(__dirname, '../site/app/q-schema.js'));
const P = require(path.join(__dirname, '../site/app/q-parse.js'));
const R = require(path.join(__dirname, '../site/app/q-rules.js'));
const M = require(path.join(__dirname, '../site/app/q-merge.js'));

function items(list) { return list.map(x => Object.assign(P.makeItem({ text: x.text, options: x.options, scale: x.scale, type: x.type || '' }), { id: x.id })); }
// Each item is reviewed on its own, so cross-item rules (order, duplicates, length) do not count.
function ruleFlags(list) { return list.map(it => ({ id: it.id, flags: R.run([it], {}).filter(f => f.item === it.id) })); }
function hit(flags, s) { return flags.some(f => (s.rule && f.rule === s.rule) || SCH.stepOf(f.code) === SCH.stepOf(s.code)); }

async function aiFlags(list, base, runs) {
  const out = {}; list.forEach(it => { out[it.id] = []; });
  const lists = [];
  for (let r = 0; r < runs; r++) {
    const all = [];
    for (const pass of ['q_appraise', 'q_cognitive']) {
      for (let b = 0; b < list.length; b += SCH.LIMITS.batch) {
        const batch = list.slice(b, b + SCH.LIMITS.batch).map(it => ({ id: it.id, text: it.text, options: it.options, type: it.type }));
        const res = await fetch(base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instruction: pass, target: 'q_review', objective: 'General population survey', state: { context: { population: 'Adults in Qatar', mode: 'self-completed', readLevel: 'general' }, items: batch } }) }).then(r => r.json()).catch(e => ({ ok: false, error: String(e) }));
        if (res.ok) all.push(...res.data.flags); else console.error('  AI request failed:', res.error);
      }
    }
    lists.push(all);
  }
  M.agreement(lists, runs >= 3 ? 2 : 1).forEach(f => out[f.item].push(f));
  return out;
}

(async () => {
  const seeded = items(B.seeded), controls = items(B.controls);
  const rs = ruleFlags(seeded), rc = ruleFlags(controls);
  const byId = {}; B.seeded.forEach(s => { byId[s.id] = s; });
  const ruleable = B.seeded.filter(s => s.rule);
  const ruleHits = rs.filter(r => byId[r.id].rule && hit(r.flags, byId[r.id])).length;
  const allHits = rs.filter(r => hit(r.flags, byId[r.id])).length;
  const ctrlWarn = rc.filter(r => r.flags.some(f => f.severity === 'warning')).length;
  const ctrlAny = rc.reduce((s, r) => s + r.flags.length, 0);
  console.log('Rules');
  console.log('  seeded problems a rule is meant to catch: ' + ruleHits + '/' + ruleable.length);
  console.log('  all seeded problems: ' + allHits + '/' + B.seeded.length + ' (' + Math.round(100 * allHits / B.seeded.length) + '%)');
  console.log('  control items with a warning: ' + ctrlWarn + '/' + controls.length + '; flags of any kind on controls: ' + ctrlAny + ' (' + (ctrlAny / controls.length).toFixed(2) + ' per item)');
  const missed = rs.filter(r => byId[r.id].rule && !hit(r.flags, byId[r.id])).map(r => r.id + ' (' + byId[r.id].rule + ')');
  if (missed.length) console.log('  missed by their rule: ' + missed.join(', '));
  rc.filter(r => r.flags.length).forEach(r => console.log('  control ' + r.id + ': ' + r.flags.map(f => f.rule).join(', ')));

  if (process.argv.includes('--ai')) {
    const base = process.argv[process.argv.indexOf('--ai') + 1] && /^http/.test(process.argv[process.argv.indexOf('--ai') + 1]) ? process.argv[process.argv.indexOf('--ai') + 1] : 'http://localhost:8080';
    console.log('\nAI (3 runs, 2 must agree) via ' + base);
    const as = await aiFlags(seeded, base, 3), ac = await aiFlags(controls, base, 3);
    const aiHits = seeded.filter(it => hit(as[it.id], byId[it.id])).length;
    const both = seeded.filter(it => hit(as[it.id].concat(rs.find(r => r.id === it.id).flags), byId[it.id])).length;
    const aiOnly = B.seeded.filter(s => !s.rule);
    console.log('  AI hit rate, all seeded: ' + aiHits + '/' + seeded.length);
    console.log('  AI hit rate, problems no rule covers: ' + aiOnly.filter(s => hit(as[s.id], s)).length + '/' + aiOnly.length);
    console.log('  rules + AI combined: ' + both + '/' + seeded.length + ' (' + Math.round(100 * both / seeded.length) + '%)');
    console.log('  AI flags on controls: ' + controls.reduce((s, it) => s + ac[it.id].length, 0) + ' (' + (controls.reduce((s, it) => s + ac[it.id].length, 0) / controls.length).toFixed(2) + ' per item)');
  }
})();
