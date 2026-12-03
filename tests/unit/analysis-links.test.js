'use strict';
// Analysis implications (F8). Expected statuses come from the plan's F8 table, not from the module's output.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const A = require(path.join(__dirname, '../../site/app/analysis-links.js'));

const notes = plan => A.analysisNotes(plan);
const statuses = plan => notes(plan).map(n => n.status);

test('F8 parallel RCT: compare groups and adjust for baseline, both in the pool', () => {
  const n = notes({ design: 'parallel_rct', sampling: { method: 'simple_random' } });
  assert.equal(n[0].status, 'in_pool');
  assert.deepEqual(n[0].modules, ['compare_two', 'linear_regression']);
});

test('F8 cluster design: clustered errors are a note only, outside the pool', () => {
  const n = notes({ design: 'cluster_rct', sampling: { method: 'cluster' } });
  assert.ok(n.some(x => x.status === 'outside_pool' && /clustering/.test(x.note)));
});

test('F8 stratified sample with unequal allocation: partly in the pool, with a weighting note', () => {
  const n = notes({ design: 'parallel_rct', sampling: { method: 'stratified', allocationMethod: 'neyman' } });
  assert.ok(n.some(x => x.status === 'partly' && /weight/i.test(x.note)));
});

test('F8 longitudinal design: paired comparisons in the pool, mixed model outside it', () => {
  const n = notes({ design: 'prospective_cohort', followUpWaves: 3, sampling: { method: 'simple_random' } });
  const repeated = n.filter(x => x.element === 'Repeated measures')[0];
  assert.equal(repeated.status, 'partly');
  assert.deepEqual(repeated.modules, ['paired']);
  assert.match(repeated.note, /mixed model/);
});

test('F8 crossover: period and carry-over effects, outside the pool', () => {
  assert.ok(statuses({ design: 'crossover' }).every(s => s === 'outside_pool'));
});

test('F8 stepped-wedge: time-varying treatment model, outside the pool', () => {
  const n = notes({ design: 'stepped_wedge', sampling: { method: 'cluster' } });
  assert.ok(n.some(x => x.status === 'outside_pool' && /[Tt]ime-varying/.test(x.note)));
});

test('F8 before-after with control: difference-in-differences, outside the pool', () => {
  const n = notes({ design: 'before_after' });
  assert.ok(n.some(x => x.status === 'outside_pool' && /difference-in-differences/i.test(x.note)));
});

test('F8 case-control: logistic regression, in the pool', () => {
  const n = notes({ design: 'case_control', sampling: { method: 'simple_random' } });
  assert.ok(n.some(x => x.status === 'in_pool' && x.modules.indexOf('logistic_regression') > -1));
});

test('F8 cross-sectional: descriptives, crosstabs, correlation and regression, in the pool', () => {
  const n = notes({ design: 'cross_sectional' });
  assert.deepEqual(n[0].modules, ['describe', 'crosstab', 'correlate', 'linear_regression']);
  assert.equal(n[0].status, 'in_pool');
});

test('F8 repeated cross-sections use the survey-analysis note', () => {
  assert.ok(statuses({ design: 'repeated_cross_section' }).indexOf('in_pool') > -1);
});

test('F8 outside-pool notes are collected for the report limitations', () => {
  const out = A.outsidePool(notes({ design: 'crossover' }));
  assert.ok(out.length >= 1);
  assert.ok(out.every(x => x.status === 'outside_pool'));
});

test('F8: no design elements gives no notes, so the report adds no limitations', () => {
  assert.deepEqual(notes({}), []);
});

test('F8 status values are the three the report expects', () => {
  assert.deepEqual(Object.values(A.STATUS).sort(), ['in_pool', 'outside_pool', 'partly']);
});
