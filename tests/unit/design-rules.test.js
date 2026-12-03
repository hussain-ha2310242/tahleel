'use strict';
// Design selector (F1), randomisation planner (F7), clarification questions (F10) and summary card (F11).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const D = require(path.join(__dirname, '../../site/app/design-rules.js'));
const SCH = require(path.join(__dirname, '../../site/app/design-schema.js'));

const ids = r => r.candidates.map(c => c.id);

test('F1 schema: 13 designs, each with a trade-off, and every Q1 to Q9 question has its options', () => {
  assert.equal(SCH.DESIGNS.length, 13);
  assert.ok(SCH.DESIGNS.every(d => d.name && d.tradeoff));
  assert.deepEqual(SCH.QUESTIONS.map(q => q.id), ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9']);
});

// One test per leaf of the decision tree (plan F1, rules 1 to 4).
test('F1 leaf, observational with repeated measures and records: retrospective cohort', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'no', Q6: 'yes', Q9: 'yes' })), ['retrospective_cohort']);
});
test('F1 leaf, observational with repeated measures and no records: prospective cohort or panel', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'no', Q6: 'yes', Q9: 'no' })), ['prospective_cohort', 'panel']);
});
test('F1 leaf, observational trends with different people: repeated cross-sections', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'no', Q6: 'no', Q7: 'yes' })), ['repeated_cross_section']);
});
test('F1 leaf, observational rare outcome: case-control', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'no', Q6: 'no', Q7: 'no', Q8: 'yes' })), ['case_control']);
});
test('F1 leaf, observational otherwise: cross-sectional', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'no', Q6: 'no', Q7: 'no', Q8: 'no' })), ['cross_sectional']);
});
test('F1 leaf, intervention without randomisation: before-after or interrupted time series', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'yes', Q2: 'no' })), ['before_after', 'interrupted_time_series']);
});
test('F1 leaf, individual randomisation: parallel RCT, with factorial as a sub-option', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'yes', Q2: 'yes', Q3: 'individual', Q4: 'no' })), ['parallel_rct', 'factorial_rct']);
});
test('F1 leaf, individual randomisation with both conditions in sequence: crossover', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'yes', Q2: 'yes', Q3: 'individual', Q4: 'yes' })), ['crossover']);
});
test('F1 leaf, group randomisation: cluster RCT when there is no staggered rollout', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'yes', Q2: 'yes', Q3: 'group', Q5: 'no' })), ['cluster_rct']);
});
test('F1 leaf, group randomisation with a staggered rollout: stepped-wedge', () => {
  assert.deepEqual(ids(D.selectDesign({ Q1: 'yes', Q2: 'yes', Q3: 'group', Q5: 'yes' })), ['stepped_wedge']);
});

test('F1 blueprint example: "pick a few classes, others control" needs Q5 before a design is chosen', () => {
  const partial = D.selectDesign({ Q1: 'yes', Q2: 'yes', Q3: 'group' });
  assert.equal(partial.complete, false);
  assert.deepEqual(partial.pending, ['Q5']);
  const full = D.selectDesign({ Q1: 'yes', Q2: 'yes', Q3: 'group', Q5: 'no' });
  assert.equal(full.complete, true);
  assert.deepEqual(ids(full), ['cluster_rct']);
});

test('F1 unsure: an unsure answer chooses no design and asks about that question', () => {
  const q1 = D.selectDesign({ Q1: 'unsure' });
  assert.equal(q1.candidates.length, 0);
  assert.deepEqual(q1.pending, ['Q1']);
  assert.deepEqual(D.selectDesign({ Q1: 'yes', Q2: 'unsure' }).pending, ['Q2']);
  assert.deepEqual(D.selectDesign({ Q1: 'yes', Q2: 'yes', Q3: 'unsure' }).pending, ['Q3']);
});

test('F1 validation: an unknown question or an option outside its list is rejected', () => {
  assert.equal(D.selectDesign({ Q99: 'yes' }).ok, false);
  assert.equal(D.selectDesign({ Q1: 'maybe' }).ok, false);
  assert.equal(D.selectDesign({ Q3: 'yes' }).ok, false, 'Q3 takes individual, group or unsure');
});

test('F1: every candidate design carries the checks it can trigger (DC ids only)', () => {
  const r = D.selectDesign({ Q1: 'yes', Q2: 'yes', Q3: 'group', Q5: 'no' });
  assert.deepEqual(r.candidates[0].checks.slice().sort(), ['DC1', 'DC14', 'DC4', 'DC5'].sort());
  assert.ok(r.candidates[0].reasons.length >= 1);
});

test('F7 randomisation: permuted blocks of 4 and 6 are valid for 1:1 and list the governance flags', () => {
  const r = D.randomisationPlan({ method: 'permuted_block', ratio: [1, 1], blockSizes: [4, 6] });
  assert.equal(r.ok, true);
  assert.equal(r.plan.ratioSum, 2);
  assert.ok(r.plan.governance.some(g => /concealed/.test(g)));
});

test('F7 randomisation: block 4 is not a multiple of 3, so it is an error for 2:1 (DC12)', () => {
  const r = D.randomisationPlan({ method: 'permuted_block', ratio: [2, 1], blockSizes: [4] });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /multiple of the ratio total of 3/);
});

test('F7 randomisation: an odd block size is an error for 1:1', () => {
  assert.equal(D.randomisationPlan({ method: 'permuted_block', ratio: [1, 1], blockSizes: [3] }).ok, false);
});

test('F10 clarification: at most three questions, in blocking order, all with fixed ids', () => {
  const qs = D.clarifyingQuestions({ pending: ['Q1', 'Q2', 'Q3', 'Q6'], missing: ['frame'] });
  assert.ok(qs.length <= 3);
  assert.deepEqual(qs.map(q => q.id), ['Q1', 'Q2', 'Q3']);
  assert.ok(qs.every(q => SCH.CLARIFY.some(c => c.id === q.id)));
});

test('F11 summary card: fills the template from the plan, with sampling detail', () => {
  const s = D.designSummary({ design: 'cluster_rct', sampling: { method: 'cluster' }, clusterSize: 10, total: 500, invitations: 625, randomisation: 'cluster', deffWeights: 1.327 });
  assert.equal(s, 'Design: Cluster randomised trial. Sampling: cluster of 10. Target: 500 complete (625 invitations). Randomisation: cluster. Weights: 1.33.');
});

test('F11 summary card: stratified sampling names the number of strata; the old samplingMethod key still works', () => {
  const s = D.designSummary({ design: 'parallel_rct', sampling: { method: 'stratified', strata: [{ id: 'A' }, { id: 'B' }] }, total: 500, randomisation: 'none' });
  assert.match(s, /Sampling: stratified random by 2 strata\./);
  assert.match(D.designSummary({ samplingMethod: 'systematic' }), /Sampling: systematic\./);
});

test('F11 summary card: missing inputs read as not chosen or not calculated, never as a number', () => {
  assert.equal(D.designSummary({}), 'Design: not chosen. Sampling: not chosen. Target: not calculated. Randomisation: none. Weights: none.');
});
