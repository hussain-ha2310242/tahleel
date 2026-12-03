/* Tahleel analysis implications (F8). Rules only: each design element maps to the analysis it needs, and whether
   the v0.3 analysis pool can run it. Outside-pool notes are returned, never hidden, so the report can list them.
   Plain JavaScript, no dependencies. Runs in the browser and in Node.

   Pool modules referenced (site/app/pool.js): describe, crosstab, correlate, compare_two, compare_groups, paired,
   linear_regression, logistic_regression. */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;

  var STATUS = { IN_POOL: 'in_pool', PARTLY: 'partly', OUTSIDE: 'outside_pool' };

  function note(element, text, status, modules) {
    return { element: element, note: text, status: status, modules: modules || [] };
  }

  // plan: { design, sampling: { method, allocationMethod }, followUpWaves, control }
  function analysisNotes(plan) {
    var p = plan && typeof plan === 'object' ? plan : {};
    var out = [], d = p.design;
    var clustered = d === 'cluster_rct' || d === 'stepped_wedge' || (p.sampling && (p.sampling.method === 'cluster' || p.sampling.method === 'two_stage'));

    if (d === 'parallel_rct') {
      out.push(note('Parallel randomised trial', 'Compare the two groups. Add the baseline measure as a covariate when it is collected (ANCOVA-style regression).', STATUS.IN_POOL, ['compare_two', 'linear_regression']));
    }
    if (d === 'factorial_rct') {
      out.push(note('Factorial randomised trial', 'Each intervention and their interaction need a regression with an interaction term.', STATUS.PARTLY, ['linear_regression']));
    }
    if (clustered) {
      out.push(note('Clustered sampling or randomisation', 'Account for clustering with a mixed model or cluster-robust standard errors. The v0.3 pool does not run these.', STATUS.OUTSIDE, []));
    }
    if (d === 'stepped_wedge') {
      out.push(note('Stepped-wedge trial', 'Use a time-varying treatment model. The v0.3 pool does not run it.', STATUS.OUTSIDE, []));
    }
    if (d === 'crossover') {
      out.push(note('Crossover trial', 'Model the period and carry-over effects. The v0.3 pool does not run this.', STATUS.OUTSIDE, []));
    }
    if (d === 'before_after') {
      out.push(note('Before-after study', 'Use a difference-in-differences comparison against the control group. The v0.3 pool does not run it.', STATUS.OUTSIDE, []));
    }
    if (d === 'interrupted_time_series') {
      out.push(note('Interrupted time series', 'Model the level and trend before and after the change. The v0.3 pool does not run it.', STATUS.OUTSIDE, []));
    }
    if (d === 'prospective_cohort' || d === 'panel' || (p.followUpWaves >= 1 && d !== 'repeated_cross_section')) {
      out.push(note('Repeated measures', 'Compare the same people across waves with paired tests. A mixed model for the full longitudinal data is outside the v0.3 pool.', STATUS.PARTLY, ['paired']));
    }
    if (d === 'case_control') {
      out.push(note('Case-control study', 'Logistic regression of case status on the exposure.', STATUS.IN_POOL, ['logistic_regression']));
    }
    if (d === 'retrospective_cohort') {
      out.push(note('Retrospective cohort', 'Describe and compare the groups from the records, with a regression for the outcome.', STATUS.IN_POOL, ['compare_groups', 'linear_regression']));
    }
    if (d === 'cross_sectional' || d === 'repeated_cross_section') {
      out.push(note('Survey analysis', 'Descriptive statistics, crosstabs, correlations and regression.', STATUS.IN_POOL, ['describe', 'crosstab', 'correlate', 'linear_regression']));
    }
    if (p.sampling && p.sampling.allocationMethod && p.sampling.allocationMethod !== 'proportional' && p.sampling.allocationMethod !== 'equal') {
      out.push(note('Unequal allocation (' + p.sampling.allocationMethod + ')', 'Estimates should use the design weights, and stratum should enter the model as a factor. Weighted estimation is not in the v0.3 pool.', STATUS.PARTLY, []));
    }
    if (p.sampling && p.sampling.allocationMethod === 'proportional' && p.sampling.method === 'stratified') {
      out.push(note('Stratified sample (proportional)', 'Stratum should enter the model as a factor. Weights are equal to the inverse sampling fraction within each stratum.', STATUS.PARTLY, []));
    }
    return out;
  }

  function outsidePool(notes) {
    return notes.filter(function (n) { return n.status === STATUS.OUTSIDE || n.status === STATUS.PARTLY; });
  }

  var API = { analysisNotes: analysisNotes, outsidePool: outsidePool, STATUS: STATUS };
  if (isNode) module.exports = API;
  else root.TAnalysis = API;
})(this);
