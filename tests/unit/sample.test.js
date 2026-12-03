'use strict';
// Sample-size engine (S1 to S4). The 22 golden cases come from statsmodels (tests/golden/make_sample_reference.py).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const S = require(path.join(__dirname, '../../site/app/sample.js'));
const REF = require(path.join(__dirname, '../golden/sample-reference.json'));

const TWO_GROUP = { size_two_means: true, size_two_proportions: true };

function inputFor(c) {
  const inp = Object.assign({}, c.input, { alpha: c.alpha, power: c.power, tails: c.tails });
  if (TWO_GROUP[c.module]) inp.ratio = c.ratio;
  return inp;
}

test('golden: 22 statsmodels cases give the same group sizes exactly', () => {
  assert.equal(REF.cases.length, 22);
  for (const c of REF.cases) {
    const r = S.size(c.module, inputFor(c));
    assert.equal(r.ok, true, c.id);
    assert.deepEqual(r.groups, c.expect.groups, c.id);
  }
});

test('golden: achieved power matches statsmodels within 1e-6 at n and n-1', () => {
  for (const c of REF.cases) {
    const r = S.size(c.module, inputFor(c));
    assert.ok(Math.abs(r.achievedPower - c.sm.powerAtN) <= 1e-6, c.id + ' power at n');
    assert.ok(r.achievedPower >= c.power, c.id + ' meets target');
    if (c.ratio === 1) {
      const v = S.validateSizing(c.module, inputFor(c));
      const n = r.groups[0];
      const below = S.powerAt(c.module, v.normalized, n - 1, n - 1);
      assert.ok(Math.abs(below - c.sm.powerAtNminus1) <= 1e-6, c.id + ' power at n-1');
      assert.ok(below < c.power, c.id + ' n-1 falls short');
    }
  }
});

test('R1 to R4, R7: the reference values from the support notes, with R4 at 86 and R7 at 113', () => {
  assert.deepEqual(S.size('size_two_means', { d: 0.2, power: 0.8 }).groups, [394, 394]);
  assert.deepEqual(S.size('size_two_means', { d: 0.5, power: 0.8 }).groups, [64, 64]);
  assert.deepEqual(S.size('size_two_means', { d: 0.8, power: 0.8 }).groups, [26, 26]);
  assert.deepEqual(S.size('size_two_means', { d: 0.5, power: 0.9 }).groups, [86, 86]);
  assert.deepEqual(S.size('size_two_means', { meanDiff: 3, sd: 8, power: 0.8 }).groups, [113, 113]);
});

test('R5: a design effect of 2 takes 64 per group to 128 per group', () => {
  const base = S.size('size_two_means', { d: 0.5 });
  const adj = S.adjust(base, { deff: 2 });
  assert.deepEqual(adj.groups, [128, 128]);
  assert.equal(adj.steps[1].id, 'deff');
});

test('R6: 128 analysable people at a response rate of 0.80 need 160 invitations', () => {
  const base = S.size('size_two_means', { d: 0.5 });
  const adj = S.adjust(base, { responseRate: 0.8 });
  assert.equal(adj.total, 128);
  assert.equal(adj.invitations, 160);
});

test('finite population correction: 128 on N = 500 gives 103, on N = 200 gives 79', () => {
  const base = S.size('size_two_means', { d: 0.5 });
  assert.equal(S.adjust(base, { population: 500 }).total, 103);
  assert.equal(S.adjust(base, { population: 200 }).total, 79);
});

test('adjust rejects a sample larger than the population', () => {
  const base = S.size('size_two_means', { d: 0.5 });
  const r = S.adjust(base, { population: 100 });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'n_gt_population');
});

test('adjust rejects design effects below 1 and response rates above 1', () => {
  const base = S.size('size_two_means', { d: 0.5 });
  assert.equal(S.adjust(base, { deff: 0.5 }).ok, false);
  assert.equal(S.adjust(base, { responseRate: 1.5 }).ok, false);
  assert.equal(S.adjust(base, { attrition: { waves: 2, rate: 1 } }).ok, false);
});

test('validation: effect size is required, and d must agree with meanDiff and SD', () => {
  assert.equal(S.validateSizing('size_two_means', { power: 0.8 }).ok, false);
  const mismatch = S.validateSizing('size_two_means', { d: 0.5, meanDiff: 3, sd: 8 });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.errors.join(' '), /does not match/);
});

test('validation: alpha, power, tails and ratio are checked against the allowed values', () => {
  assert.match(S.validateSizing('size_two_means', { d: 0.5, alpha: 0.07 }).errors.join(' '), /Alpha/);
  assert.match(S.validateSizing('size_two_means', { d: 0.5, power: 0.5 }).errors.join(' '), /Power/);
  assert.match(S.validateSizing('size_two_means', { d: 0.5, tails: 'both' }).errors.join(' '), /Tails/);
  assert.match(S.validateSizing('size_two_means', { d: 0.5, ratio: 5 }).errors.join(' '), /ratio/i);
});

test('validation: effect sizes, SDs and proportions must be in range and distinct', () => {
  assert.match(S.validateSizing('size_two_means', { d: 5 }).errors.join(' '), /between/);
  assert.match(S.validateSizing('size_two_means', { meanDiff: 3, sd: 0 }).errors.join(' '), /SD/);
  assert.match(S.validateSizing('size_two_proportions', { p1: 0.4, p2: 0.4 }).errors.join(' '), /differ/);
  assert.match(S.validateSizing('size_two_proportions', { p1: 0.4, p2: 1.2 }).errors.join(' '), /p2/);
});

test('validation: unknown inputs are rejected, so ratio cannot reach a one-group module', () => {
  const r = S.validateSizing('size_paired_means', { dz: 0.5, ratio: 2 });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /Unknown input "ratio"/);
  assert.equal(S.validateSizing('size_two_means', { d: 0.5, foo: 1 }).ok, false);
});

test('validation: an unknown module is rejected', () => {
  const r = S.size('size_three_means', { d: 0.5 });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'module');
});

test('module list matches the shared schema, with the same key map exported for Groq', () => {
  const SCH = require(path.join(__dirname, '../../site/app/design-schema.js'));
  assert.deepEqual(Object.keys(S.KEYS).sort(), SCH.SIZING_MODULES.slice().sort());
});
