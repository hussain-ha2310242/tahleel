/* Tahleel design rules (F1 study design selector, F7 randomisation planner, F10 clarification questions, F11 summary).
   Deterministic: no model decides the design. Groq may explain the candidates, but only candidates listed here are allowed.
   Plain JavaScript, no dependencies. Runs in the browser and in Node. */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var SCH = isNode ? require('./design-schema.js') : root.TSchema;

  var BY_ID = {};
  SCH.DESIGNS.forEach(function (d) { BY_ID[d.id] = d; });

  // Checks (F9) to watch for each candidate design.
  var CHECKS = {
    parallel_rct: ['DC4', 'DC14'], factorial_rct: ['DC4', 'DC14'], cluster_rct: ['DC1', 'DC4', 'DC5', 'DC14'],
    stepped_wedge: ['DC1', 'DC4', 'DC14'], crossover: ['DC4', 'DC13', 'DC14'], before_after: ['DC2', 'DC14'],
    interrupted_time_series: ['DC14'], prospective_cohort: ['DC3', 'DC11', 'DC14'], retrospective_cohort: ['DC14'],
    panel: ['DC3', 'DC11', 'DC14'], repeated_cross_section: ['DC14'], case_control: ['DC14'], cross_sectional: ['DC14']
  };

  // ---------- F1. Study design selector ----------
  function validateAnswers(answers) {
    var errors = [];
    if (answers === undefined || answers === null) return { ok: true, errors: errors };
    if (typeof answers !== 'object' || Array.isArray(answers)) return { ok: false, errors: ['Answers must be an object keyed by question id.'] };
    Object.keys(answers).forEach(function (k) {
      var q = SCH.QUESTIONS.filter(function (x) { return x.id === k; })[0];
      if (!q) { errors.push('Unknown question "' + k + '".'); return; }
      if (q.options.indexOf(answers[k]) < 0) errors.push(k + ' must be one of: ' + q.options.join(', ') + '.');
    });
    return { ok: errors.length === 0, errors: errors };
  }

  function candidate(id, reasons) {
    var d = BY_ID[id];
    return { id: id, name: d.name, tradeoff: d.tradeoff, reasons: reasons, checks: CHECKS[id] || [] };
  }

  // Walks the decision tree. Returns the next question to ask, an unsure answer to resolve, or the candidate designs.
  function selectDesign(answers) {
    var v = validateAnswers(answers);
    if (!v.ok) return { ok: false, errors: v.errors };
    var a = answers || {}, path = [];
    function stop(qid, why) { return { ok: true, complete: false, pending: [qid], reason: why, path: path, candidates: [] }; }
    function done(list) { return { ok: true, complete: true, pending: [], reason: null, path: path, candidates: list }; }
    function get(qid) {
      if (a[qid] === undefined) return { need: true };
      if (a[qid] === 'unsure') return { unsure: true };
      path.push(qid + ': ' + a[qid]);
      return { value: a[qid] };
    }
    var r;

    r = get('Q1'); if (r.need || r.unsure) return stop('Q1', r.need ? 'Answer whether there is an intervention.' : 'Q1 is unsure, so no design can be chosen yet.');
    if (r.value === 'no') {
      r = get('Q6'); if (r.need || r.unsure) return stop('Q6', 'Need to know whether repeated measures on the same people are required.');
      if (r.value === 'yes') {
        r = get('Q9'); if (r.need || r.unsure) return stop('Q9', 'Need to know whether usable records already exist.');
        if (r.value === 'yes') return done([candidate('retrospective_cohort', ['No intervention, repeated measures needed, and records already exist.'])]);
        return done([
          candidate('prospective_cohort', ['No intervention, repeated measures needed, and no usable records.']),
          candidate('panel', ['Alternative when the same people are surveyed in every wave.'])
        ]);
      }
      r = get('Q7'); if (r.need || r.unsure) return stop('Q7', 'Need to know whether the question is about trends using different people.');
      if (r.value === 'yes') return done([candidate('repeated_cross_section', ['No intervention and trends are the question, with different people at each time.'])]);
      r = get('Q8'); if (r.need || r.unsure) return stop('Q8', 'Need to know whether the outcome is rare.');
      if (r.value === 'yes') return done([candidate('case_control', ['No intervention, a rare outcome, and identifiable cases and controls.'])]);
      return done([candidate('cross_sectional', ['No intervention, a single measurement, and a question about prevalence or association.'])]);
    }

    // Q1 = yes: an intervention is assigned.
    r = get('Q2'); if (r.need || r.unsure) return stop('Q2', r.need ? 'Need to know whether participants or groups can be randomised.' : 'Q2 is unsure, so no design can be chosen yet.');
    if (r.value === 'no') {
      return done([
        candidate('before_after', ['Intervention assigned, but randomisation is not possible. A control group is needed to rule out trends.']),
        candidate('interrupted_time_series', ['Alternative when many measurements are available before and after the change.'])
      ]);
    }
    var unit = a.Q3;
    if (unit === undefined) return stop('Q3', 'Need to know whether the unit of randomisation is the individual or a group.');
    if (unit === 'unsure') return stop('Q3', 'Q3 is unsure, so no design can be chosen yet.');
    path.push('Q3: ' + unit);

    if (unit === 'individual') {
      r = get('Q4'); if (r.need || r.unsure) return stop('Q4', 'Need to know whether each unit can receive both conditions with a washout.');
      if (r.value === 'yes') return done([candidate('crossover', ['Individuals are randomised, and each can receive both conditions with a washout.'])]);
      return done([
        candidate('parallel_rct', ['Individuals are randomised to one condition each.']),
        candidate('factorial_rct', ['Only if two interventions are tested together.'])
      ]);
    }
    // unit === 'group'
    r = get('Q5'); if (r.need || r.unsure) return stop('Q5', 'Need to know whether every group must eventually receive the intervention.');
    if (r.value === 'yes') return done([candidate('stepped_wedge', ['Groups are randomised to a staggered rollout, and all groups receive the intervention.'])]);
    return done([candidate('cluster_rct', ['Whole groups, such as classes or clinics, are randomised.'])]);
  }

  // ---------- F7. Randomisation method planner (method only; no allocation list is generated) ----------
  function randomisationPlan(input) {
    if (!input || typeof input !== 'object') return { ok: false, errors: ['Randomisation needs an options object.'] };
    var errors = [];
    if (SCH.RANDOMISATION_METHODS.indexOf(input.method) < 0) return { ok: false, errors: ['Choose a randomisation method: ' + SCH.RANDOMISATION_METHODS.join(', ') + '.'] };
    if (input.method === 'none') return { ok: true, errors: [], plan: { method: 'none', ratio: null, ratioSum: null, blockSizes: [], factors: [], clusterCount: null, governance: [] } };

    var ratio = input.ratio === undefined ? [1, 1] : input.ratio;
    if (!Array.isArray(ratio) || ratio.length !== 2 || !ratio.every(function (x) { return SCH.isInt(x) && x >= 1 && x <= 10; })) {
      return { ok: false, errors: ['The allocation ratio must be two whole numbers from 1 to 10, such as [1, 1] or [2, 1].'] };
    }
    var ratioSum = ratio[0] + ratio[1];
    var plan = { method: input.method, ratio: ratio, ratioSum: ratioSum, blockSizes: [], factors: [], clusterCount: null, governance: [
      'The allocation list must be concealed from the people who recruit participants.',
      'Name the person who holds the allocation list.'
    ] };

    if (input.method === 'permuted_block') {
      var bs = input.blockSizes;
      if (!Array.isArray(bs) || bs.length < 1) errors.push('Permuted blocks need at least one block size.');
      else {
        bs.forEach(function (b) {
          if (!SCH.isInt(b) || b < ratioSum) errors.push('Block size ' + b + ' is smaller than the ratio total of ' + ratioSum + '.');
          else if (b % ratioSum !== 0) errors.push('Block size ' + b + ' is not a multiple of the ratio total of ' + ratioSum + '.');
        });
        plan.blockSizes = bs.slice();
      }
    }
    if (input.method === 'stratified') {
      var f = input.factors;
      if (!Array.isArray(f) || f.length < 1) errors.push('Stratified randomisation needs at least one factor.');
      else if (f.some(function (x) { return typeof x !== 'string' || !x.trim() || x.length > 40; })) errors.push('Each factor needs a name of up to 40 characters.');
      else if (new Set(f).size !== f.length) errors.push('Factor names must be unique.');
      else plan.factors = f.slice();
    }
    if (input.method === 'cluster') {
      if (!SCH.isInt(input.clusterCount) || input.clusterCount < 2) errors.push('Cluster randomisation needs at least 2 clusters.');
      else plan.clusterCount = input.clusterCount;
    }
    if (errors.length) return { ok: false, errors: errors, plan: plan };
    return { ok: true, errors: [], plan: plan };
  }

  // ---------- F10. Clarification questions ----------
  // state: { pending: [qid], missing: { frame, strata_sizes, icc_source, response_rate, washout, followup } }.
  // Returns at most three questions, design questions first.
  function clarifyingQuestions(state) {
    var pending = (state && Array.isArray(state.pending)) ? state.pending : [];
    var missing = (state && state.missing) || {};
    var order = pending.concat(['frame', 'strata_sizes', 'icc_source', 'response_rate', 'washout', 'followup'].filter(function (k) { return missing[k]; }));
    var seen = {}, out = [];
    order.forEach(function (id) {
      if (out.length >= 3 || seen[id]) return;
      seen[id] = true;
      var q = SCH.CLARIFY.filter(function (x) { return x.id === id; })[0];
      if (q) out.push({ id: q.id, text: q.text });
    });
    return out;
  }

  // ---------- F11. Design summary card (template; every number comes from the inputs) ----------
  var SAMPLING_NAMES = { simple_random: 'simple random', systematic: 'systematic', stratified: 'stratified random', cluster: 'cluster', two_stage: 'two-stage' };
  function designSummary(p) {
    p = p || {};
    var design = p.design ? (BY_ID[p.design] ? BY_ID[p.design].name : null) : null;
    // The plan carries the method as sampling.method (as design-checks reads it); samplingMethod is accepted too.
    var method = p.sampling && p.sampling.method ? p.sampling.method : p.samplingMethod;
    var sampling = method ? (SAMPLING_NAMES[method] || method) : null;
    if (sampling && method === 'stratified' && p.sampling && Array.isArray(p.sampling.strata) && p.sampling.strata.length) {
      sampling += ' by ' + p.sampling.strata.length + ' strata';
    }
    if (sampling && method === 'cluster' && SCH.isInt(p.clusterSize) && p.clusterSize > 1) sampling += ' of ' + p.clusterSize;
    var target = p.total != null ? p.total + ' complete' + (p.invitations != null ? ' (' + p.invitations + ' invitations)' : '') : null;
    var rand = p.randomisation && p.randomisation !== 'none' ? p.randomisation.replace(/_/g, ' ') : 'none';
    var weights = p.deffWeights && p.deffWeights > 1 ? String(Math.round(p.deffWeights * 100) / 100) : 'none';
    return 'Design: ' + (design || 'not chosen') + '. Sampling: ' + (sampling || 'not chosen') + '. Target: ' + (target || 'not calculated') +
      '. Randomisation: ' + rand + '. Weights: ' + weights + '.';
  }

  var API = {
    selectDesign: selectDesign,
    validateAnswers: validateAnswers,
    randomisationPlan: randomisationPlan,
    clarifyingQuestions: clarifyingQuestions,
    designSummary: designSummary,
    CHECKS: CHECKS
  };
  if (isNode) module.exports = API;
  else root.TDesign = API;
})(this);
