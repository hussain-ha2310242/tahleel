'use strict';
// Design checks DC1 to DC14 (F9). Each check has at least four positive cases (it fires) and four negative cases (it stays silent).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const CK = require(path.join(__dirname, '../../site/app/design-checks.js'));

// A valid plan that triggers no check. Each case below changes only what its check needs.
const BASE = {
  design: 'parallel_rct', intervention: true, control: true,
  followUpWaves: null, followUpInterval: null, washoutWeeks: null,
  randomisation: 'simple', randomisationDetail: null,
  sampling: { method: 'simple_random', frame: true, strata: null, allocationMethod: null, allocation: null },
  population: 2000, clusterSize: null, icc: null, attrition: null,
  responseRate: 0.8, total: 200, weightsTotal: null, targets: null
};
const plan = patch => Object.assign({}, BASE, patch);
const ICC = { value: 0.05, source: 'assumption' };
const STRATA = (a, b) => [{ id: 'A', N: a, S: 5 }, { id: 'B', N: b, S: 5 }];

// [plan, fires]
const CASES = {
  DC1: [
    [plan({ design: 'cluster_rct', icc: null }), true],
    [plan({ design: 'stepped_wedge', icc: null }), true],
    [plan({ sampling: { method: 'cluster', frame: true }, icc: null }), true],
    [plan({ sampling: { method: 'two_stage', frame: true }, icc: null }), true],
    [plan({ design: 'cluster_rct', icc: ICC }), false],
    [plan({ design: 'parallel_rct', icc: null }), false],
    [plan({ sampling: { method: 'cluster', frame: true }, icc: { value: 0.02, source: 'pilot', pilotN: 30 } }), false],
    [plan({ design: 'cluster_rct', icc: { value: 0, source: 'user' } }), false]
  ],
  DC2: [
    [plan({ design: 'before_after', control: false, followUpWaves: null }), true],
    [plan({ design: 'before_after', control: null, followUpWaves: 1 }), true],
    [plan({ design: 'before_after', control: false, followUpWaves: 0 }), true],
    [plan({ design: 'before_after', control: undefined }), true],
    [plan({ design: 'before_after', control: true }), false],
    [plan({ design: 'before_after', control: false, followUpWaves: 2 }), false],
    [plan({ design: 'parallel_rct', control: false }), false],
    [plan({ design: 'before_after', control: false, followUpWaves: 3 }), false]
  ],
  DC3: [
    [plan({ design: 'panel', followUpWaves: null, followUpInterval: null }), true],
    [plan({ design: 'prospective_cohort', followUpWaves: 3, followUpInterval: null }), true],
    [plan({ design: 'panel', followUpWaves: 2.5, followUpInterval: '6 months' }), true],
    [plan({ design: 'panel', followUpWaves: undefined, followUpInterval: '' }), true],
    [plan({ design: 'panel', followUpWaves: 3, followUpInterval: '6 months' }), false],
    [plan({ design: 'prospective_cohort', followUpWaves: 2, followUpInterval: '3 months' }), false],
    [plan({ design: 'cross_sectional', followUpWaves: 2, followUpInterval: null }), false],
    [plan({ design: 'parallel_rct' }), false]
  ],
  DC4: [
    [plan({ design: 'parallel_rct', intervention: true, randomisation: 'none' }), true],
    [plan({ design: 'cluster_rct', intervention: true, randomisation: 'none' }), true],
    [plan({ design: 'crossover', intervention: true, randomisation: 'none' }), true],
    [plan({ design: 'factorial_rct', intervention: true, randomisation: 'none' }), true],
    [plan({ design: 'parallel_rct', intervention: true, randomisation: 'simple' }), false],
    [plan({ design: 'before_after', intervention: true, randomisation: 'none' }), false],
    [plan({ design: 'parallel_rct', intervention: false, randomisation: 'none' }), false],
    [plan({ design: 'parallel_rct', intervention: true, randomisation: 'permuted_block' }), false]
  ],
  DC5: [
    [plan({ design: 'cluster_rct', clusterSize: 1, icc: ICC }), true],
    [plan({ sampling: { method: 'cluster', frame: true }, clusterSize: 1 }), true],
    [plan({ design: 'stepped_wedge', clusterSize: 1, icc: ICC }), true],
    [plan({ sampling: { method: 'two_stage', frame: true }, clusterSize: 1 }), true],
    [plan({ design: 'cluster_rct', clusterSize: 10, icc: ICC }), false],
    [plan({ design: 'cluster_rct', clusterSize: null, icc: ICC }), false],
    [plan({ design: 'parallel_rct', clusterSize: 1 }), false],
    [plan({ design: 'cluster_rct', clusterSize: 2, icc: ICC }), false]
  ],
  DC6: [
    [plan({ sampling: { method: 'stratified', frame: true, strata: null } }), true],
    [plan({ sampling: { method: 'stratified', frame: true, strata: [{ id: 'A', N: 1000 }] } }), true],
    [plan({ population: 2000, sampling: { method: 'stratified', frame: true, strata: STRATA(1000, 900) } }), true],
    [plan({ sampling: { method: 'stratified', frame: true, strata: [{ id: 'A', N: 1000 }, { id: 'B', N: null }] } }), true],
    [plan({ population: 2000, sampling: { method: 'stratified', frame: true, strata: STRATA(1000, 1000) } }), false],
    [plan({ population: null, sampling: { method: 'stratified', frame: true, strata: STRATA(1000, 500) } }), false],
    [plan({ sampling: { method: 'simple_random', frame: true, strata: null } }), false],
    [plan({ population: 3000, sampling: { method: 'stratified', frame: true, strata: STRATA(1000, 2000) } }), false]
  ],
  DC7: [
    [plan({ sampling: { method: 'stratified', frame: true, allocationMethod: 'neyman', strata: [{ id: 'A', N: 1000, S: null }, { id: 'B', N: 1000, S: 5 }] } }), true],
    [plan({ sampling: { method: 'stratified', frame: true, allocationMethod: 'neyman', strata: [{ id: 'A', N: 1000 }, { id: 'B', N: 1000, S: 5 }] } }), true],
    [plan({ sampling: { method: 'stratified', frame: true, allocationMethod: 'neyman', strata: [{ id: 'A', N: 1000, S: 0 }, { id: 'B', N: 1000 }] } }), true],
    [plan({ sampling: { method: 'stratified', frame: true, allocationMethod: 'neyman', strata: [{ id: 'A', N: 500 }, { id: 'B', N: 500 }, { id: 'C', N: 500 }] } }), true],
    [plan({ sampling: { method: 'stratified', frame: true, allocationMethod: 'neyman', strata: STRATA(1000, 1000) } }), false],
    [plan({ sampling: { method: 'stratified', frame: true, allocationMethod: 'proportional', strata: [{ id: 'A', N: 1000 }, { id: 'B', N: 1000 }] } }), false],
    [plan({ sampling: null }), false],
    [plan({ sampling: { method: 'stratified', frame: true, allocationMethod: 'equal', strata: [{ id: 'A', N: 1, S: 0 }] } }), false]
  ],
  DC8: [
    [plan({ total: 200, sampling: { method: 'stratified', frame: true, allocation: [{ id: 'A', n: 100 }, { id: 'B', n: 90 }] } }), true],
    [plan({ total: 200, sampling: { method: 'stratified', frame: true, allocation: [{ id: 'A', n: 150 }] } }), true],
    [plan({ total: 100, sampling: { method: 'stratified', frame: true, allocation: [{ id: 'A', n: 60 }, { id: 'B', n: 60 }] } }), true],
    [plan({ total: 200, sampling: { method: 'stratified', frame: true, allocation: [{ id: 'A', n: 101 }, { id: 'B', n: 100 }, { id: 'C', n: 0 }] } }), true],
    [plan({ total: 200, sampling: { method: 'stratified', frame: true, allocation: [{ id: 'A', n: 100 }, { id: 'B', n: 100 }] } }), false],
    [plan({ total: null, sampling: { method: 'stratified', frame: true, allocation: [{ id: 'A', n: 100 }] } }), false],
    [plan({ total: 200, sampling: { method: 'stratified', frame: true, allocation: null } }), false],
    [plan({ total: 200, sampling: { method: 'stratified', frame: true, allocation: [{ id: 'A', n: 120 }, { id: 'B', n: 80 }] } }), false]
  ],
  DC9: [
    [plan({ sampling: { method: 'simple_random', frame: false } }), true],
    [plan({ sampling: { method: 'systematic', frame: false } }), true],
    [plan({ sampling: { method: 'stratified', frame: false } }), true],
    [plan({ sampling: { method: 'cluster', frame: false } }), true],
    [plan({ sampling: { method: 'simple_random', frame: true } }), false],
    [plan({ sampling: { method: 'simple_random', frame: null } }), false],
    [plan({ sampling: { method: 'cluster', frame: true } }), false],
    [plan({ sampling: null }), false]
  ],
  DC10: [
    [plan({ population: 1000, weightsTotal: 1020 }), true],
    [plan({ population: 1000, weightsTotal: 990 }), true],
    [plan({ targets: [{ name: 'gender', proportions: [0.5, 0.498] }] }), true],
    [plan({ targets: [{ name: 'gender', proportions: [0.6, 0.5] }] }), true],
    [plan({ population: 1000, weightsTotal: 1003 }), false],
    [plan({ targets: [{ name: 'gender', proportions: [0.5, 0.5] }] }), false],
    [plan({ population: null, weightsTotal: 1020 }), false],
    [plan({ targets: [{ name: 'gender', proportions: [0.5, 0.5005] }] }), false]
  ],
  DC11: [
    [plan({ design: 'panel', attrition: null }), true],
    [plan({ design: 'prospective_cohort', attrition: undefined }), true],
    [plan({ design: 'parallel_rct', followUpWaves: 3, attrition: null }), true],
    [plan({ design: 'panel', followUpWaves: 2, attrition: null }), true],
    [plan({ design: 'panel', attrition: 0.2 }), false],
    [plan({ design: 'parallel_rct', attrition: null }), false],
    [plan({ design: 'panel', attrition: 0 }), false],
    [plan({ design: 'cross_sectional', attrition: null, followUpWaves: null }), false]
  ],
  DC12: [
    [plan({ randomisation: 'permuted_block', randomisationDetail: { ratioSum: 3, blockSizes: [4] } }), true],
    [plan({ randomisation: 'permuted_block', randomisationDetail: { ratioSum: 2, blockSizes: [4, 5] } }), true],
    [plan({ randomisation: 'permuted_block', randomisationDetail: { ratioSum: 2, blockSizes: null } }), true],
    [plan({ randomisation: 'permuted_block', randomisationDetail: { ratioSum: null, blockSizes: [4] } }), true],
    [plan({ randomisation: 'permuted_block', randomisationDetail: { ratioSum: 2, blockSizes: [4, 6] } }), false],
    [plan({ randomisation: 'permuted_block', randomisationDetail: { ratioSum: 3, blockSizes: [3, 6, 9] } }), false],
    [plan({ randomisation: 'simple', randomisationDetail: { ratioSum: 3, blockSizes: [4] } }), false],
    [plan({ randomisation: 'permuted_block', randomisationDetail: null }), false]
  ],
  DC13: [
    [plan({ design: 'crossover', washoutWeeks: null }), true],
    [plan({ design: 'crossover', washoutWeeks: 0 }), true],
    [plan({ design: 'crossover', washoutWeeks: undefined }), true],
    [plan({ design: 'crossover', washoutWeeks: 1.5 }), true],
    [plan({ design: 'crossover', washoutWeeks: 2 }), false],
    [plan({ design: 'parallel_rct', washoutWeeks: null }), false],
    [plan({ design: 'crossover', washoutWeeks: 52 }), false],
    [plan({ design: 'crossover', washoutWeeks: 1 }), false]
  ],
  DC14: [
    [plan({ total: 200, responseRate: null }), true],
    [plan({ total: 200, responseRate: undefined }), true],
    [plan({ total: 1, responseRate: null }), true],
    [plan({ total: 50, responseRate: undefined }), true],
    [plan({ total: 200, responseRate: 0.8 }), false],
    [plan({ total: null, responseRate: null }), false],
    [plan({ total: 200, responseRate: 0 }), false],
    [plan({ total: '200', responseRate: null }), false]
  ]
};

test('the valid base plan triggers no check, and all 14 checks are evaluated', () => {
  const r = CK.runChecks(BASE);
  assert.deepEqual(r.checks, []);
  assert.equal(r.evaluated, 14);
});

test('the check list matches DC1 to DC14 in order', () => {
  assert.deepEqual(CK.CHECKS.map(c => c.id), Array.from({ length: 14 }, (_, i) => 'DC' + (i + 1)));
});

for (const id of Object.keys(CASES)) {
  test(id + ': fires on its trigger and stays silent otherwise (4 positive, 4 negative)', () => {
    const cases = CASES[id];
    assert.equal(cases.filter(c => c[1]).length, 4, 'positive cases');
    assert.equal(cases.filter(c => !c[1]).length, 4, 'negative cases');
    cases.forEach(([p, fires], i) => {
      const ids = CK.runChecks(p).checks.map(c => c.id);
      assert.equal(ids.indexOf(id) > -1, fires, id + ' case ' + (i + 1) + ' fired ids: ' + ids.join(','));
    });
  });
}

test('each triggered check carries a message, a fix and the field to jump to', () => {
  const r = CK.runChecks(plan({ design: 'cluster_rct', icc: null }));
  const dc1 = r.checks.filter(c => c.id === 'DC1')[0];
  assert.ok(dc1.message.length > 0);
  assert.ok(dc1.fix.length > 0);
  assert.equal(dc1.field, 'icc');
});

test('checks never change the plan they read', () => {
  const p = plan({ design: 'cluster_rct', icc: null });
  const before = JSON.stringify(p);
  CK.runChecks(p);
  assert.equal(JSON.stringify(p), before);
});
