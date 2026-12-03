'use strict';
// Cluster planner (F5) and longitudinal attrition planner (F6). Values are the hand-computed ones in the v0.3 plan.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const C = require(path.join(__dirname, '../../site/app/cluster.js'));

const SOURCED = { value: 0.05, source: 'user' };

test('F5 DEFF: m = 10 with ICC 0.05 gives 1.45; m = 20 with ICC 0.1 gives 2.9', () => {
  const a = C.clusterPlan({ n: 200, m: 10, icc: SOURCED });
  assert.equal(a.ok, true);
  assert.ok(Math.abs(a.deff - 1.45) < 1e-12);
  const b = C.clusterPlan({ n: 200, m: 20, icc: { value: 0.1, source: 'user' } });
  assert.ok(Math.abs(b.deff - 2.9) < 1e-12);
});

test('F5 clusters: n_adj = ceil(n x DEFF) and clusters = ceil(n_adj / m)', () => {
  const a = C.clusterPlan({ n: 200, m: 10, icc: SOURCED });
  assert.equal(a.nAdj, 290);
  assert.equal(a.clusters, 29);
});

test('F5 DEFF: m = 1 gives DEFF 1 with no ICC needed, and warns that this is individual randomisation', () => {
  const r = C.clusterPlan({ n: 200, m: 1 });
  assert.equal(r.ok, true);
  assert.equal(r.deff, 1);
  assert.equal(r.nAdj, 200);
  assert.match(r.warnings.join(' '), /individual randomisation/);
});

test('F5 DEFF: ICC = 1 with m = 10 gives DEFF 10, allowed, and is warned about', () => {
  const r = C.clusterPlan({ n: 200, m: 10, icc: { value: 1, source: 'user' } });
  assert.equal(r.ok, true);
  assert.equal(r.deff, 10);
  assert.ok(r.warnings.some(w => /0\.5 or more/.test(w)));
});

test('F5 limit: when the clusters available cannot support the sample, the error gives the largest feasible n', () => {
  const r = C.clusterPlan({ n: 200, m: 10, icc: SOURCED, kAvail: 20 });
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /Not enough clusters: 29 needed, 20 available/);
  assert.match(r.errors[0], /is 137/);
});

test('F5 ICC source: an unsourced or unknown source tag is an error', () => {
  const r = C.clusterPlan({ n: 200, m: 10, icc: { value: 0.05 } });
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /source must be one of/);
});

test('F5 ICC source: a pilot ICC needs the pilot sample size, and a literature ICC needs a citation', () => {
  assert.equal(C.validateIcc({ value: 0.05, source: 'pilot' }).errors.length, 1);
  assert.equal(C.validateIcc({ value: 0.05, source: 'pilot', pilotN: 30 }).errors.length, 0);
  assert.equal(C.validateIcc({ value: 0.05, source: 'literature' }).errors.length, 1);
  assert.equal(C.validateIcc({ value: 0.05, source: 'literature', citation: 'Pilot study report, 2025' }).errors.length, 0);
});

test('F5 ICC source: an assumption is accepted with a warning; a sourced value has none', () => {
  const a = C.validateIcc({ value: 0.05, source: 'assumption' });
  assert.equal(a.errors.length, 0);
  assert.equal(a.warnings.length, 1);
  assert.equal(C.validateIcc(SOURCED).warnings.length, 0);
});

test('F5 ICC range: values outside 0 to 1 are errors', () => {
  assert.equal(C.validateIcc({ value: 1.2, source: 'user' }).errors.length, 1);
  assert.equal(C.validateIcc({ value: -0.1, source: 'user' }).errors.length, 1);
});

test('F5: a cluster size above 1 needs an ICC, and the cluster size must be a whole number from 1 to 500', () => {
  assert.equal(C.clusterPlan({ n: 200, m: 10 }).ok, false);
  assert.equal(C.clusterPlan({ n: 200, m: 0 }).ok, false);
  assert.equal(C.clusterPlan({ n: 200, m: 501, icc: SOURCED }).ok, false);
});

test('F6 attrition: n_final 200, two waves, 20% per wave, RR 0.8 gives baseline 313 and 392 invitations', () => {
  const r = C.attritionPlan({ nFinal: 200, waves: 2, rate: 0.2, rr: 0.8 });
  assert.equal(r.ok, true);
  assert.equal(r.baseline, 313);
  assert.equal(r.invitations, 392);
});

test('F6 retained table: 313, then 250 (from 250.4), then 200 (from 200.3), rounded down', () => {
  const r = C.attritionPlan({ nFinal: 200, waves: 2, rate: 0.2, rr: 0.8 });
  assert.deepEqual(r.retained.map(x => x.n), [313, 250, 200]);
});

test('F6 validation: attrition of 1 or more, zero waves and zero response rate are errors', () => {
  assert.equal(C.attritionPlan({ nFinal: 200, waves: 2, rate: 1, rr: 0.8 }).ok, false);
  assert.equal(C.attritionPlan({ nFinal: 200, waves: 0, rate: 0.2 }).ok, false);
  assert.equal(C.attritionPlan({ nFinal: 200, waves: 2, rate: 0.2, rr: 0 }).ok, false);
});
