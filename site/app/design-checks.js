/* Tahleel design checks (F9, DC1 to DC14). Rules only: no model is called, and checks never change the plan.
   Each check returns { id, severity, message, fix, field } when its trigger holds.
   Plain JavaScript, no dependencies. Runs in the browser and in Node.

   Plan shape read by the checks (every field may be null when not yet answered):
   {
     design, intervention, control, followUpWaves, followUpInterval, washoutWeeks,
     randomisation, randomisationDetail: { ratioSum, blockSizes },
     sampling: { method, frame, strata: [{id, N, S}], allocationMethod, allocation: [{id, n}] },
     population, clusterSize, icc: { value, source }, attrition, responseRate, total,
     weightsTotal, targets: [{ name, proportions }]
   } */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var SCH = isNode ? require('./design-schema.js') : root.TSchema;

  var CLUSTERED_DESIGNS = ['cluster_rct', 'stepped_wedge'];
  var CLUSTERED_SAMPLING = ['cluster', 'two_stage'];
  var LONGITUDINAL_DESIGNS = ['prospective_cohort', 'panel'];
  var RCT_DESIGNS = ['parallel_rct', 'factorial_rct', 'cluster_rct', 'stepped_wedge', 'crossover'];
  var FRAME_SAMPLING = ['simple_random', 'systematic', 'stratified', 'two_stage', 'cluster'];

  function isClustered(p) {
    return CLUSTERED_DESIGNS.indexOf(p.design) > -1 || (p.sampling && CLUSTERED_SAMPLING.indexOf(p.sampling.method) > -1);
  }
  function isLongitudinal(p) {
    return LONGITUDINAL_DESIGNS.indexOf(p.design) > -1 || (SCH.isInt(p.followUpWaves) && p.followUpWaves >= 1);
  }

  var CHECKS = [
    { id: 'DC1', severity: 'review', field: 'icc',
      test: function (p) { return isClustered(p) && !(p.icc && SCH.isNum(p.icc.value)); },
      message: function () { return 'Clustered design, ICC not entered.'; },
      fix: 'Enter the ICC with its source (pilot, published study or assumption).' },
    { id: 'DC2', severity: 'warning', field: 'design',
      test: function (p) { return p.design === 'before_after' && p.control !== true && !(SCH.isInt(p.followUpWaves) && p.followUpWaves >= 2); },
      message: function () { return 'Before-after design with no control group and no repeated measures.'; },
      fix: 'Add a control group, or measure at two or more time points before and after.' },
    { id: 'DC3', severity: 'review', field: 'followUp',
      test: function (p) { return LONGITUDINAL_DESIGNS.indexOf(p.design) > -1 && (!SCH.isInt(p.followUpWaves) || !p.followUpInterval); },
      message: function () { return 'Follow-up plan missing.'; },
      fix: 'Set the number of waves and the interval between them.' },
    { id: 'DC4', severity: 'warning', field: 'randomisation',
      test: function (p) { return p.intervention === true && RCT_DESIGNS.indexOf(p.design) > -1 && p.randomisation === 'none'; },
      message: function () { return 'Intervention with no randomisation plan.'; },
      fix: 'Choose a randomisation method, or change to a quasi-experimental design.' },
    { id: 'DC5', severity: 'review', field: 'clusterSize',
      test: function (p) { return isClustered(p) && p.clusterSize === 1; },
      message: function () { return 'Cluster size is 1, so this is individual randomisation.'; },
      fix: 'Confirm the unit of randomisation, or change the cluster size.' },
    { id: 'DC6', severity: 'warning', field: 'strata',
      test: function (p) {
        if (!p.sampling || p.sampling.method !== 'stratified') return false;
        var s = p.sampling.strata;
        if (!Array.isArray(s) || s.length < 2) return true;
        if (s.some(function (x) { return !x || !SCH.isInt(x.N) || x.N < 1; })) return true;
        if (SCH.isNum(p.population)) {
          var sum = s.reduce(function (a, x) { return a + x.N; }, 0);
          if (sum !== p.population) return true;
        }
        return false;
      },
      message: function () { return 'Stratum sizes are missing, or do not add up to the population.'; },
      fix: 'Enter the population size of every stratum.' },
    { id: 'DC7', severity: 'warning', field: 'allocation',
      test: function (p) {
        return !!p.sampling && p.sampling.allocationMethod === 'neyman' &&
          Array.isArray(p.sampling.strata) && p.sampling.strata.some(function (x) { return !x || x.S === undefined || x.S === null; });
      },
      message: function () { return 'Neyman allocation needs a standard deviation for every stratum.'; },
      fix: 'Enter each stratum\'s SD, or use proportional allocation.' },
    { id: 'DC8', severity: 'warning', field: 'allocation',
      test: function (p) {
        if (!p.sampling || !Array.isArray(p.sampling.allocation) || !SCH.isInt(p.total)) return false;
        var sum = p.sampling.allocation.reduce(function (a, x) { return a + (x && SCH.isInt(x.n) ? x.n : 0); }, 0);
        return sum !== p.total;
      },
      message: function () { return 'The stratum allocation does not add up to the target sample.'; },
      fix: 'Recalculate the allocation.' },
    { id: 'DC9', severity: 'warning', field: 'frame',
      test: function (p) { return !!p.sampling && FRAME_SAMPLING.indexOf(p.sampling.method) > -1 && p.sampling.frame === false; },
      message: function () { return 'No sampling frame for the chosen method.'; },
      fix: 'Find a list of the population (or of the clusters), or choose a method that needs none.' },
    { id: 'DC10', severity: 'warning', field: 'weights',
      test: function (p) {
        if (SCH.isNum(p.weightsTotal) && SCH.isNum(p.population) && p.population > 0 &&
          Math.abs(p.weightsTotal - p.population) / p.population > 0.005) return true;
        return Array.isArray(p.targets) && p.targets.some(function (t) {
          if (!t || !Array.isArray(t.proportions)) return false;
          var s = t.proportions.reduce(function (a, b) { return a + b; }, 0);
          return Math.abs(s - 1) > 0.001;
        });
      },
      message: function () { return 'Weights or post-stratification targets do not add up.'; },
      fix: 'Check the stratum sizes and the target proportions.' },
    { id: 'DC11', severity: 'review', field: 'attrition',
      test: function (p) { return isLongitudinal(p) && (p.attrition === null || p.attrition === undefined); },
      message: function () { return 'Attrition is not entered for a longitudinal design.'; },
      fix: 'Enter the expected attrition per wave, with its source.' },
    { id: 'DC12', severity: 'warning', field: 'randomisation',
      test: function (p) {
        if (p.randomisation !== 'permuted_block' || !p.randomisationDetail) return false;
        var d = p.randomisationDetail;
        if (!SCH.isInt(d.ratioSum) || !Array.isArray(d.blockSizes)) return true;
        return d.blockSizes.some(function (b) { return !SCH.isInt(b) || b % d.ratioSum !== 0; });
      },
      message: function () { return 'A permuted block size does not fit the allocation ratio.'; },
      fix: 'Use block sizes that are multiples of the ratio total (for example 2 for 1:1, 3 for 2:1).' },
    { id: 'DC13', severity: 'warning', field: 'washout',
      test: function (p) { return p.design === 'crossover' && !(SCH.isInt(p.washoutWeeks) && p.washoutWeeks >= 1); },
      message: function () { return 'Crossover design without a washout period.'; },
      fix: 'Enter the washout length and justify it.' },
    { id: 'DC14', severity: 'review', field: 'response',
      test: function (p) { return SCH.isInt(p.total) && (p.responseRate === null || p.responseRate === undefined); },
      message: function () { return 'Response rate not entered, so invitations assume every person responds.'; },
      fix: 'Enter a response-rate estimate, with its source.' }
  ];

  // Runs every check. Returns the triggered checks in DC order, plus how many were evaluated.
  function runChecks(plan) {
    var p = plan && typeof plan === 'object' ? plan : {};
    var out = [];
    CHECKS.forEach(function (c) {
      if (c.test(p)) out.push({ id: c.id, severity: c.severity, message: c.message(p), fix: c.fix, field: c.field });
    });
    return { checks: out, evaluated: CHECKS.length };
  }

  var API = { runChecks: runChecks, CHECKS: CHECKS.map(function (c) { return { id: c.id, severity: c.severity, field: c.field }; }) };
  if (isNode) module.exports = API;
  else root.TChecks = API;
})(this);
