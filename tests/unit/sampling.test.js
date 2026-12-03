'use strict';
// Allocation (F3), design weights and effective sample size (F4), and post-stratification targets.
// Expected values are the hand-computed worked tests T3.1 to T3.5 and T4.1 to T4.3 in the v0.3 plan.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const SAM = require(path.join(__dirname, '../../site/app/sampling.js'));

const POP = [{ id: 'A', N: 3000, S: 10 }, { id: 'B', N: 2000, S: 20 }, { id: 'C', N: 5000, S: 5 }];
const POP_ZERO_S = POP.map(s => ({ id: s.id, N: s.N, S: 0 }));
const ns = r => r.rows.map(x => x.n);

test('T3.1 proportional: N = 3000, 2000, 5000 with n = 500 gives 150, 100, 250', () => {
  const r = SAM.allocate({ method: 'proportional', strata: POP_ZERO_S, n: 500 });
  assert.equal(r.ok, true);
  assert.deepEqual(ns(r), [150, 100, 250]);
});

test('T3.2 Neyman: raw 157.89, 210.53, 131.58; floors sum to 498; +1 to the two largest fractions', () => {
  const r = SAM.allocate({ method: 'neyman', strata: POP, n: 500 });
  assert.equal(r.ok, true);
  assert.deepEqual(ns(r), [158, 210, 132]);
  assert.equal(ns(r).reduce((a, b) => a + b, 0), 500);
  assert.ok(Math.abs(r.rows[0].raw - 157.8947) < 1e-3);
});

test('T3.3 equal with a three-way tie: the tie goes to the larger stratum first (C, then A)', () => {
  const r = SAM.allocate({ method: 'equal', strata: POP_ZERO_S, n: 500 });
  assert.equal(r.ok, true);
  assert.deepEqual(ns(r), [167, 166, 167]);
});

test('T3.4 cap: Neyman raw 133.3 for stratum A (N = 20) is capped at 20, and B takes 180', () => {
  const r = SAM.allocate({ method: 'neyman', strata: [{ id: 'A', N: 20, S: 100 }, { id: 'B', N: 1000, S: 1 }], n: 200 });
  assert.equal(r.ok, true);
  assert.deepEqual(ns(r), [20, 180]);
  assert.equal(r.rows[0].kind, 'cap');
  assert.equal(ns(r).reduce((a, b) => a + b, 0), 200);
});

test('T3.5 edge: a sample smaller than the number of strata is an error', () => {
  const r = SAM.allocate({ method: 'equal', strata: POP_ZERO_S, n: 2 });
  assert.equal(r.ok, false);
  assert.match(r.error, /smaller/);
});

test('T3.5 edge: all S_h equal to zero under Neyman falls back to proportional with a note', () => {
  const r = SAM.allocate({ method: 'neyman', strata: POP_ZERO_S, n: 500 });
  assert.equal(r.ok, true);
  assert.deepEqual(ns(r), [150, 100, 250]);
  assert.ok(r.notes.length >= 1);
});

test('T3.5 edge: a target larger than the total population is an error', () => {
  const r = SAM.allocate({ method: 'proportional', strata: POP_ZERO_S, n: 11000 });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'n_gt_population');
});

test('allocation rejects an unknown method and a non-integer target', () => {
  assert.equal(SAM.allocate({ method: 'optimal', strata: POP, n: 500 }).ok, false);
  assert.equal(SAM.allocate({ method: 'proportional', strata: POP, n: 10.5 }).ok, false);
});

test('T4.1 weights after Neyman (T3.2): n_eff about 377 and weighting DEFF about 1.33', () => {
  const a = SAM.allocate({ method: 'neyman', strata: POP, n: 500 });
  const w = SAM.weightPlan(a.rows.map(r => ({ id: r.id, N: r.N, n: r.n })), 10000);
  assert.equal(w.ok, true);
  assert.ok(Math.abs(w.sumWeights - 10000) < 1e-9, 'sum of weights equals N');
  assert.ok(Math.abs(w.nEff - 377) / 377 < 1e-3, 'n_eff ' + w.nEff);
  assert.equal(Math.round(w.deffWeights * 100) / 100, 1.33);
  assert.equal(w.populationCheck.ok, true);
});

test('T4.2 proportional allocation: every weight is N / n, so n_eff = n and DEFF = 1', () => {
  const a = SAM.allocate({ method: 'proportional', strata: POP_ZERO_S, n: 500 });
  const w = SAM.weightPlan(a.rows.map(r => ({ id: r.id, N: r.N, n: r.n })), 10000);
  assert.ok(w.rows.every(x => Math.abs(x.weight - 20) < 1e-9));
  assert.ok(Math.abs(w.nEff - 500) < 1e-9);
  assert.ok(Math.abs(w.deffWeights - 1) < 1e-9);
});

test('weights: stratum sizes that do not add up to the population raise a warning', () => {
  const w = SAM.weightPlan([{ id: 'A', N: 3000, n: 150 }, { id: 'B', N: 2000, n: 100 }], 10000);
  assert.equal(w.populationCheck.ok, false);
  assert.equal(w.warnings.length, 1);
});

test('T4.3 targets: a variable whose proportions sum to 0.998 is reported (DC10)', () => {
  const t = SAM.targetsCheck([{ name: 'gender', proportions: [0.5, 0.498] }, { name: 'college', proportions: [0.5, 0.5] }]);
  assert.equal(t.ok, false);
  assert.equal(t.issues.length, 1);
  assert.match(t.issues[0], /gender/);
});

test('targets: sums within 0.001 of 1 pass', () => {
  assert.equal(SAM.targetsCheck([{ name: 'gender', proportions: [0.5, 0.5005] }]).ok, true);
});
