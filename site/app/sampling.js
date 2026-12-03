/* Tahleel sampling engine (F2 sampling method and frame, F3 stratification and allocation, F4 weights and targets).
   Plain JavaScript, no dependencies. Runs in the browser (after design-schema.js) and in Node.
   Every entry point validates its input and returns { ok:false, code, error } instead of throwing. */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var SCH = isNode ? require('./design-schema.js') : root.TSchema;

  function fail(code, error) { return { ok: false, code: code, error: error }; }

  // Largest remainder rounding. Returns whole numbers that sum to `total`, each within 1 of its exact share.
  // Ties on the fractional part go to the earlier position in `priority` (indices, best first).
  // Returns null when the rounding cannot reach `total`.
  function largestRemainder(raws, total, priority) {
    var floors = raws.map(function (r) { return Math.floor(r); });
    var R = total - floors.reduce(function (a, b) { return a + b; }, 0);
    if (R < 0 || R > raws.length) return null;
    var rank = {};
    (priority || raws.map(function (_, i) { return i; })).forEach(function (idx, k) { rank[idx] = k; });
    var order = raws.map(function (_, i) { return i; }).sort(function (i, j) {
      var fi = raws[i] - floors[i], fj = raws[j] - floors[j];
      if (fj !== fi) return fj - fi;
      return rank[i] - rank[j];
    });
    for (var k = 0; k < R; k++) floors[order[k]] += 1;
    return floors;
  }

  // ---------- F2. Sampling method and frame ----------
  var FRAME_METHODS = ['simple_random', 'systematic', 'stratified', 'two_stage'];

  function samplingPlan(opts) {
    if (!opts || typeof opts !== 'object') return fail('input', 'Sampling needs an options object.');
    if (SCH.SAMPLING_METHODS.indexOf(opts.method) < 0) return fail('method', 'Choose a sampling method: ' + SCH.SAMPLING_METHODS.join(', ') + '.');
    var notes = [], errors = [];
    var needsFrame = FRAME_METHODS.indexOf(opts.method) > -1;
    var needsClusterList = opts.method === 'cluster';
    if (opts.frame !== true && opts.frame !== false && opts.frame !== null && opts.frame !== undefined) {
      return fail('frame', 'Frame must be yes, no, or not yet known.');
    }
    if (opts.frame === false && (needsFrame || needsClusterList)) {
      errors.push({ code: 'no_frame', error: 'This method needs a list of the population (or of the clusters). Find a frame, or choose another method.' });
    }
    if (opts.coverage !== undefined && opts.coverage !== null) {
      if (!SCH.isNum(opts.coverage) || opts.coverage <= 0 || opts.coverage > 1) return fail('coverage', 'Coverage must be above 0 and at most 1.');
      if (opts.coverage < 1) notes.push('Estimates describe the frame population, not the full target population.');
    }
    if (opts.method === 'systematic' && SCH.isInt(opts.N) && SCH.isInt(opts.n) && opts.n >= 1 && opts.n <= opts.N) {
      notes.push('Systematic interval k = ' + Math.floor(opts.N / opts.n) + ', with a random start between 1 and k.');
    }
    return { ok: errors.length === 0, method: opts.method, needsFrame: needsFrame, needsClusterList: needsClusterList, notes: notes, errors: errors };
  }

  // ---------- F3. Stratification and allocation ----------
  function validateStrata(strata, method) {
    if (!Array.isArray(strata) || strata.length < 1) return fail('no_strata', 'Add at least one stratum.');
    var seen = {};
    for (var i = 0; i < strata.length; i++) {
      var s = strata[i];
      if (!s || typeof s.id !== 'string' || !s.id.trim()) return fail('stratum_id', 'Every stratum needs a name.');
      if (seen[s.id]) return fail('duplicate_id', 'Stratum names must be unique: "' + s.id + '" appears twice.');
      seen[s.id] = true;
      if (!SCH.isInt(s.N) || s.N < 1) return fail('N_invalid', 'Stratum "' + s.id + '" needs a whole population size of at least 1.');
      if (method === 'neyman') {
        if (s.S === undefined || s.S === null) return fail('S_missing', 'Neyman allocation needs a standard deviation for stratum "' + s.id + '".');
        if (!SCH.isNum(s.S) || s.S < 0) return fail('S_invalid', 'The standard deviation of stratum "' + s.id + '" must be zero or more.');
      }
    }
    return { ok: true };
  }

  // Allocates a total sample n across strata. Caps (n_h <= N_h) and minimums (n_h >= mMin) are applied one at a time,
  // then the remaining sample is rounded with largest remainder, ties going to the larger stratum, then to list order.
  function allocate(opts) {
    if (!opts || typeof opts !== 'object') return fail('input', 'Allocation needs an options object.');
    if (SCH.ALLOCATION_METHODS.indexOf(opts.method) < 0) return fail('method', 'Choose an allocation: proportional, equal or Neyman.');
    var v = validateStrata(opts.strata, opts.method);
    if (!v.ok) return v;
    var strata = opts.strata, H = strata.length, n = opts.n;
    if (!SCH.isInt(n) || n < 1 || n > SCH.RANGE.n[1]) return fail('n_invalid', 'The target sample must be a whole number of at least 1.');
    var mMin = opts.mMin === undefined || opts.mMin === null ? 1 : opts.mMin;
    if (!SCH.isInt(mMin) || mMin < 0) return fail('mMin_invalid', 'The minimum per stratum must be a whole number, zero or more.');
    var totalN = strata.reduce(function (a, s) { return a + s.N; }, 0);
    var minN = Math.min.apply(null, strata.map(function (s) { return s.N; }));
    if (n > totalN) return fail('n_gt_population', 'The target sample (' + n + ') is larger than the population of all strata (' + totalN + ').');
    if (mMin * H > n) return fail('n_lt_strata', 'A sample of ' + n + ' is smaller than the minimum of ' + mMin + ' per stratum across ' + H + ' strata.');
    if (mMin > minN) return fail('mMin_gt_N', 'The minimum per stratum (' + mMin + ') is larger than the smallest stratum (' + minN + ').');

    var notes = [], useMethod = opts.method;
    if (useMethod === 'neyman' && strata.every(function (s) { return s.S === 0; })) {
      useMethod = 'proportional';
      notes.push('All stratum standard deviations are zero, so proportional allocation is used.');
    }
    var w = strata.map(function (s) {
      return useMethod === 'proportional' ? s.N : useMethod === 'equal' ? 1 : s.N * s.S;
    });
    var fixed = strata.map(function () { return null; }), kind = strata.map(function () { return null; });
    var active = function () { return strata.map(function (_, i) { return i; }).filter(function (i) { return fixed[i] === null; }); };
    var remaining = function () { return n - fixed.reduce(function (a, f) { return a + (f === null ? 0 : f); }, 0); };
    var weightSum = function (act) { return act.reduce(function (a, i) { return a + w[i]; }, 0); };

    for (var guard = 0; guard <= H; guard++) {
      var act = active();
      if (!act.length) break;
      var rem = remaining(), W = weightSum(act);
      if (!(W > 0)) return fail('weights_zero', 'Allocation weights are all zero.');
      var capIdx = -1, capRatio = 1;
      act.forEach(function (i) {
        var raw = rem * w[i] / W;
        if (raw > strata[i].N && raw / strata[i].N > capRatio) { capRatio = raw / strata[i].N; capIdx = i; }
      });
      if (capIdx > -1) { fixed[capIdx] = strata[capIdx].N; kind[capIdx] = 'cap'; continue; }
      var minIdx = -1, minRaw = Infinity;
      act.forEach(function (i) {
        var raw = rem * w[i] / W;
        if (raw < mMin && raw < minRaw) { minRaw = raw; minIdx = i; }
      });
      if (minIdx > -1) { fixed[minIdx] = mMin; kind[minIdx] = 'min'; continue; }
      break;
    }

    var act2 = active(), rem2 = remaining(), W2 = weightSum(act2);
    var raws = {}, floors = {};
    act2.forEach(function (i) { raws[i] = rem2 * w[i] / W2; floors[i] = Math.floor(raws[i]); });
    var R = rem2 - act2.reduce(function (a, i) { return a + floors[i]; }, 0);
    // Priority: larger population first, then list order. Skips a stratum whose +1 would exceed its population.
    var prio = act2.slice().sort(function (i, j) { return strata[j].N - strata[i].N || i - j; });
    var progress = true;
    while (R > 0 && progress) {
      progress = false;
      var order = act2.slice().sort(function (i, j) {
        var fi = raws[i] - floors[i], fj = raws[j] - floors[j];
        return fj - fi || prio.indexOf(i) - prio.indexOf(j);
      });
      for (var k = 0; k < order.length && R > 0; k++) {
        var i2 = order[k];
        if (floors[i2] + 1 <= strata[i2].N) { floors[i2] += 1; R -= 1; progress = true; }
      }
    }
    if (R !== 0) return fail('allocation_infeasible', 'The sample cannot be split across the strata without exceeding a stratum size.');

    var rows = strata.map(function (s, i) {
      var nh = fixed[i] !== null ? fixed[i] : floors[i];
      var raw = fixed[i] !== null ? fixed[i] : raws[i];
      return { id: s.id, N: s.N, S: s.S === undefined ? null : s.S, weight: w[i], raw: raw, kind: kind[i], n: nh, fraction: nh / s.N };
    });
    var sum = rows.reduce(function (a, r) { return a + r.n; }, 0);
    if (sum !== n) return fail('allocation_sum', 'Internal check failed: allocation sums to ' + sum + ', not ' + n + '.');
    rows.forEach(function (r) {
      if (r.kind === 'cap') notes.push('Stratum "' + r.id + '" is capped at its population of ' + r.N + '.');
      if (r.kind === 'min') notes.push('Stratum "' + r.id + '" is raised to the minimum of ' + mMin + '.');
    });
    return { ok: true, method: opts.method, usedMethod: useMethod, n: n, rows: rows, notes: notes };
  }

  // ---------- F4. Design weights, Kish effective sample size and post-stratification targets ----------
  // rows: [{ id, N, n }] where N is the stratum population and n the allocated sample.
  function weightPlan(rows, population) {
    if (!Array.isArray(rows) || rows.length < 1) return fail('no_rows', 'Weights need the allocation rows.');
    var sumN = 0, sumNw = 0, sumNw2 = 0, nTotal = 0, out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || !SCH.isInt(r.N) || r.N < 1) return fail('N_invalid', 'Stratum "' + (r && r.id) + '" needs a whole population size of at least 1.');
      if (!SCH.isInt(r.n) || r.n < 1) return fail('n_invalid', 'Stratum "' + (r && r.id) + '" needs at least one sampled unit.');
      var wgt = r.N / r.n;
      out.push({ id: r.id, weight: wgt });
      sumN += r.N; nTotal += r.n;
      sumNw += r.N;            // sum over sampled units of w = sum_h n_h * (N_h / n_h) = N
      sumNw2 += r.N * wgt;     // sum over sampled units of w^2 = sum_h n_h * (N_h / n_h)^2 = sum_h N_h * w_h
    }
    var nEff = (sumNw * sumNw) / sumNw2;
    var result = { ok: true, rows: out, sumWeights: sumNw, n: nTotal, nEff: nEff, deffWeights: nTotal / nEff, warnings: [] };
    if (SCH.isNum(population) && population > 0) {
      var diff = Math.abs(sumN - population) / population;
      result.populationCheck = { expected: population, found: sumN, diffPct: diff * 100, ok: diff <= 0.005 };
      if (!result.populationCheck.ok) result.warnings.push('Stratum sizes add up to ' + sumN + ', not the population of ' + population + '.');
    }
    return result;
  }

  // Post-stratification targets: each variable's population proportions must sum to 1 within 0.001 (DC10).
  function targetsCheck(vars) {
    if (!Array.isArray(vars)) return fail('targets', 'Targets must be a list of variables.');
    var issues = [];
    vars.forEach(function (v) {
      if (!v || typeof v.name !== 'string' || !v.name.trim()) { issues.push('A target variable has no name.'); return; }
      if (!Array.isArray(v.proportions) || v.proportions.length < 2) { issues.push('"' + v.name + '" needs at least two categories.'); return; }
      var bad = v.proportions.some(function (p) { return !SCH.isNum(p) || p < 0 || p > 1; });
      if (bad) { issues.push('"' + v.name + '" has a proportion outside 0 to 1.'); return; }
      var s = v.proportions.reduce(function (a, b) { return a + b; }, 0);
      if (Math.abs(s - 1) > 0.001) issues.push('"' + v.name + '" proportions add up to ' + s.toFixed(3) + ', not 1.');
    });
    return { ok: issues.length === 0, issues: issues };
  }

  var API = {
    largestRemainder: largestRemainder,
    samplingPlan: samplingPlan,
    allocate: allocate,
    weightPlan: weightPlan,
    targetsCheck: targetsCheck,
    FRAME_METHODS: FRAME_METHODS
  };
  if (isNode) module.exports = API;
  else root.TSampling = API;
})(this);
