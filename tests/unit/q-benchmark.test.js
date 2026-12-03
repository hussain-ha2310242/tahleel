'use strict';
// Regression gate on the benchmark set (tests/golden/q-benchmark.json), rule layer only.
// The set was written alongside the rules, so these numbers show the rules work as designed, not field accuracy.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const B = require(path.join(__dirname, '../golden/q-benchmark.json'));
const SCH = require(path.join(__dirname, '../../site/app/q-schema.js'));
const P = require(path.join(__dirname, '../../site/app/q-parse.js'));
const R = require(path.join(__dirname, '../../site/app/q-rules.js'));

const flagsFor = x => { const it = P.makeItem({ text: x.text, options: x.options, scale: x.scale, type: x.type || '' }); return R.run([it], {}).filter(f => f.item === it.id); };
test('benchmark: every seeded problem a rule is meant to catch is caught', () => {
  const missed = B.seeded.filter(s => s.rule).filter(s => !flagsFor(s).some(f => f.rule === s.rule || SCH.stepOf(f.code) === SCH.stepOf(s.code)));
  assert.deepEqual(missed.map(s => s.id), []);
});
test('benchmark: well-formed control items raise no warnings and at most 1 flag per 5 items', () => {
  const flags = B.controls.map(flagsFor);
  assert.equal(flags.filter(f => f.some(g => g.severity === 'warning')).length, 0);
  assert.ok(flags.reduce((s, f) => s + f.length, 0) <= B.controls.length / 5);
});
test('benchmark: 60 seeded items across QAS steps 3 to 8 and 20 controls (steps 1 and 2 concern interviewer reading and instructions)', () => {
  assert.equal(B.seeded.length, 60);
  assert.equal(B.controls.length, 20);
  assert.deepEqual([...new Set(B.seeded.map(s => SCH.stepOf(s.code)))].sort(), [3, 4, 5, 6, 7, 8]);
});
