/* Tahleel sample-size engine (S1 modules, S2 adjustment pipeline, S4 note template).
   Plain JavaScript, no dependencies. Runs in the browser (after stats.js, design-schema.js and sampling.js) and in Node.

   Power for t tests uses the noncentral t distribution, computed by numerical integration, so results match
   statsmodels TTestIndPower / TTestPower. Power for proportions uses the normal approximation with Cohen's h,
   as statsmodels NormalIndPower does. The sample is the smallest whole number whose achieved power meets the target. */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TS = isNode ? require('./stats.js') : root.TS;
  var SCH = isNode ? require('./design-schema.js') : root.TSchema;
  var SAM = isNode ? require('./sampling.js') : root.TSampling;

  function fail(code, errors) { return { ok: false, code: code, errors: errors }; }

  // ---------- Noncentral t ----------
  // P(T <= t) for a noncentral t with df degrees of freedom and noncentrality delta.
  // Conditioning on the chi-square variable V gives T | V ~ Normal(delta / sqrt(V/df)); integrating over V with
  // V = w^2 removes the singularity at zero for df = 1. Composite Simpson with 2000 intervals.
  function noncentralCdf(t, df, delta) {
    var U = df + 40 * Math.sqrt(2 * df) + 60, W = Math.sqrt(U), N = 2000, h = W / N;
    var lnNorm = -(df / 2) * Math.LN2 - TS.lgamma(df / 2) + Math.LN2;
    function g(w) {
      var phi = TS.normCdf(t * w / Math.sqrt(df) - delta);
      if (w === 0) return df === 1 ? phi * Math.exp(lnNorm) : 0;
      return phi * Math.exp((df - 1) * Math.log(w) - w * w / 2 + lnNorm);
    }
    var sum = g(0) + g(W);
    for (var i = 1; i < N; i++) sum += (i % 2 ? 4 : 2) * g(i * h);
    return Math.min(1, Math.max(0, sum * h / 3));
  }

  // ---------- Power by module ----------
  function powerTwoMeans(d, n1, n2, alpha, tails) {
    var df = n1 + n2 - 2, delta = d / Math.sqrt(1 / n1 + 1 / n2);
    if (tails === 'two') {
      var tc = TS.tInv(1 - alpha / 2, df);
      return (1 - noncentralCdf(tc, df, delta)) + noncentralCdf(-tc, df, delta);
    }
    var t1 = TS.tInv(1 - alpha, df);
    return 1 - noncentralCdf(t1, df, delta);
  }

  function powerOneGroup(dz, n, alpha, tails) {
    var df = n - 1, delta = dz * Math.sqrt(n);
    if (tails === 'two') {
      var tc = TS.tInv(1 - alpha / 2, df);
      return (1 - noncentralCdf(tc, df, delta)) + noncentralCdf(-tc, df, delta);
    }
    var t1 = TS.tInv(1 - alpha, df);
    return 1 - noncentralCdf(t1, df, delta);
  }

  function powerProportions(h, n1, n2, alpha, tails) {
    var delta = h / Math.sqrt(1 / n1 + 1 / n2);
    if (tails === 'two') {
      var z = TS.normInv(1 - alpha / 2);
      return TS.normCdf(delta - z) + TS.normCdf(-delta - z);
    }
    return TS.normCdf(delta - TS.normInv(1 - alpha));
  }

  var TWO_GROUP = { size_two_means: true, size_two_proportions: true };

  // Effect size for a module, from validated inputs.
  function effectOf(module, p) {
    if (module === 'size_two_means') return p.d;
    if (module === 'size_paired_means' || module === 'size_one_mean') return p.dz;
    return p.h;
  }

  function powerAt(module, p, n1, n2) {
    if (module === 'size_two_means') return powerTwoMeans(p.d, n1, n2, p.alpha, p.tails);
    if (module === 'size_paired_means' || module === 'size_one_mean') return powerOneGroup(p.dz, n1, p.alpha, p.tails);
    return powerProportions(p.h, n1, n2, p.alpha, p.tails);
  }

  // ---------- S1. Validation ----------
  var KEYS = {
    size_two_means: ['d', 'meanDiff', 'sd', 'alpha', 'power', 'ratio', 'tails'],
    size_paired_means: ['dz', 'meanDiff', 'sdDiff', 'alpha', 'power', 'tails'],
    size_one_mean: ['dz', 'meanDiff', 'sdDiff', 'alpha', 'power', 'tails'],
    size_two_proportions: ['p1', 'p2', 'alpha', 'power', 'ratio', 'tails']
  };

  function validateSizing(module, input) {
    if (SCH.SIZING_MODULES.indexOf(module) < 0) return fail('module', ['Choose a sizing module: ' + SCH.SIZING_MODULES.join(', ') + '.']);
    if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('input', ['Sizing inputs must be an object.']);
    var errors = [];
    Object.keys(input).forEach(function (k) {
      if (KEYS[module].indexOf(k) < 0) errors.push('Unknown input "' + k + '" for this module.');
    });
    var alpha = input.alpha === undefined ? 0.05 : input.alpha;
    var power = input.power === undefined ? 0.8 : input.power;
    var ratio = input.ratio === undefined ? 1 : input.ratio;
    var tails = input.tails === undefined ? 'two' : input.tails;
    if (SCH.ALPHAS.indexOf(alpha) < 0) errors.push('Alpha must be 0.01, 0.05 or 0.10.');
    var pErr = SCH.rangeError('power', power, 'Power');
    if (pErr) errors.push(pErr);
    if (SCH.TAILS.indexOf(tails) < 0) errors.push('Tails must be "two" or "one".');
    if (TWO_GROUP[module]) {
      var rErr = SCH.rangeError('ratio', ratio, 'Allocation ratio n2/n1');
      if (rErr) errors.push(rErr);
    }
    var p = { alpha: alpha, power: power, ratio: ratio, tails: tails };

    if (module === 'size_two_means') {
      var hasD = input.d !== undefined, hasMean = input.meanDiff !== undefined || input.sd !== undefined;
      if (hasD && hasMean) {
        if (input.meanDiff === undefined || input.sd === undefined) errors.push('Give both the mean difference and the SD, or give d.');
        else if (SCH.isNum(input.meanDiff) && SCH.isNum(input.sd) && input.sd > 0 && Math.abs(input.d - input.meanDiff / input.sd) > 1e-9) {
          errors.push('d does not match meanDiff / sd. Give one or the other.');
        }
      }
      if (!hasD && !hasMean) errors.push('Give d, or the mean difference and the SD.');
      if (hasD) { var dErr = SCH.rangeError('d', input.d, 'Effect size d'); if (dErr) errors.push(dErr); else p.d = input.d; }
      else if (input.meanDiff !== undefined && input.sd !== undefined) {
        if (!SCH.isNum(input.meanDiff) || input.meanDiff <= 0) errors.push('The mean difference must be a positive number.');
        var sdErr = SCH.rangeError('sd', input.sd, 'SD');
        if (sdErr) errors.push(sdErr);
        if (!errors.length) {
          var dd = input.meanDiff / input.sd;
          var dErr2 = SCH.rangeError('d', dd, 'Effect size d (mean difference / SD)');
          if (dErr2) errors.push(dErr2); else p.d = dd;
        }
      }
    } else if (module === 'size_two_proportions') {
      var p1Err = SCH.rangeError('p', input.p1, 'p1'), p2Err = SCH.rangeError('p', input.p2, 'p2');
      if (p1Err) errors.push(p1Err);
      if (p2Err) errors.push(p2Err);
      if (!p1Err && !p2Err) {
        if (Math.abs(input.p1 - input.p2) < 0.001) errors.push('p1 and p2 must differ.');
        p.p1 = input.p1; p.p2 = input.p2;
        p.h = Math.abs(2 * Math.asin(Math.sqrt(input.p1)) - 2 * Math.asin(Math.sqrt(input.p2)));
      }
    } else {
      var hasDz = input.dz !== undefined, hasDiff = input.meanDiff !== undefined || input.sdDiff !== undefined;
      if (hasDz && hasDiff) errors.push('Give dz, or the mean difference and the SD of differences, not both.');
      if (!hasDz && !hasDiff) errors.push('Give dz, or the mean difference and the SD of differences.');
      if (hasDz) { var dzErr = SCH.rangeError('d', input.dz, 'Effect size dz'); if (dzErr) errors.push(dzErr); else p.dz = input.dz; }
      else if (input.meanDiff !== undefined && input.sdDiff !== undefined) {
        if (!SCH.isNum(input.meanDiff) || input.meanDiff <= 0) errors.push('The mean difference must be a positive number.');
        var sdd = SCH.rangeError('sd', input.sdDiff, 'SD of differences');
        if (sdd) errors.push(sdd);
        if (!errors.length) {
          var dz2 = input.meanDiff / input.sdDiff;
          var dzErr2 = SCH.rangeError('d', dz2, 'Effect size dz (mean difference / SD of differences)');
          if (dzErr2) errors.push(dzErr2); else p.dz = dz2;
        }
      }
    }
    if (errors.length) return fail('invalid', errors);
    return { ok: true, normalized: p, effect: effectOf(module, p) };
  }

  // ---------- S1. Sample size ----------
  // Smallest n1 (per group, or the number of pairs or people for one-group modules) whose achieved power meets the target.
  function size(module, input) {
    var v = validateSizing(module, input);
    if (!v.ok) return v;
    var p = v.normalized, twoGroup = !!TWO_GROUP[module], ratio = twoGroup ? p.ratio : 1;
    var n2Of = function (n1) { return twoGroup ? Math.ceil(ratio * n1) : null; };
    var ok = function (n1) { return powerAt(module, p, n1, n2Of(n1)) >= p.power; };

    var lo = 2, hi = 4;
    while (!ok(hi)) { lo = hi; hi *= 2; if (hi > 2000000) return fail('unreachable', ['The target power cannot be reached with a sample under 2,000,000. Check the effect size.']); }
    while (hi - lo > 1) {
      var mid = Math.floor((lo + hi) / 2);
      if (ok(mid)) hi = mid; else lo = mid;
    }
    var n1 = hi, n2 = n2Of(n1);
    var achieved = powerAt(module, p, n1, n2);
    var groups = twoGroup ? [n1, n2] : [n1];
    return {
      ok: true,
      module: module,
      effect: v.effect,
      alpha: p.alpha,
      power: p.power,
      tails: p.tails,
      ratio: twoGroup ? ratio : null,
      groups: groups,
      total: groups.reduce(function (a, b) { return a + b; }, 0),
      achievedPower: achieved,
      assumptions: assumptionsFor(module, p)
    };
  }

  function assumptionsFor(module, p) {
    var out = [(p.tails === 'two' ? 'Two-sided' : 'One-sided') + ' test at alpha = ' + p.alpha + '.'];
    if (module === 'size_two_means') out.push('Student t test; equal variances assumed. Power uses the noncentral t distribution.');
    if (module === 'size_paired_means') out.push('Paired design; the effect is the mean difference divided by the SD of differences.');
    if (module === 'size_one_mean') out.push('One-sample test against a fixed value; the effect is the mean difference divided by the SD.');
    if (module === 'size_two_proportions') out.push('Normal approximation with Cohen\'s h; two independent groups.');
    return out;
  }

  // Power at several per-group sizes, for the power curve in the UI. Capped at 200 points.
  function powerCurve(module, input, opts) {
    var v = validateSizing(module, input);
    if (!v.ok) return v;
    var from = opts && SCH.isInt(opts.from) ? opts.from : 2;
    var to = opts && SCH.isInt(opts.to) ? opts.to : from + 200;
    var step = opts && SCH.isInt(opts.step) && opts.step > 0 ? opts.step : Math.max(1, Math.ceil((to - from) / 200));
    if (to < from) return fail('range', ['The curve needs a larger upper bound than its lower bound.']);
    var pts = [], twoGroup = !!TWO_GROUP[module];
    for (var n1 = from; n1 <= to && pts.length < 200; n1 += step) {
      var n2 = twoGroup ? Math.ceil(v.normalized.ratio * n1) : null;
      pts.push({ n: n1, power: powerAt(module, v.normalized, n1, n2) });
    }
    return { ok: true, points: pts };
  }

  // ---------- S2. Adjustment pipeline ----------
  // Fixed order: design effect (clusters) -> weighting effect (only if applyWeighting) -> finite population correction
  // -> attrition (longitudinal) -> nonresponse. Each step is recorded so a reviewer can check every number.
  function validateAdjust(opts) {
    var errors = [];
    if (opts.deff !== undefined && opts.deff !== null && (!SCH.isNum(opts.deff) || opts.deff < 1)) errors.push('The design effect must be 1 or more.');
    if (opts.weightDeff !== undefined && opts.weightDeff !== null && (!SCH.isNum(opts.weightDeff) || opts.weightDeff < 1)) errors.push('The weighting design effect must be 1 or more.');
    if (opts.population !== undefined && opts.population !== null && !SCH.isInt(opts.population)) errors.push('The population must be a whole number.');
    if (opts.responseRate !== undefined && opts.responseRate !== null) { var rrE = SCH.rangeError('rr', opts.responseRate, 'Response rate'); if (rrE) errors.push(rrE); }
    if (opts.attrition) {
      if (!SCH.isInt(opts.attrition.waves) || opts.attrition.waves < 1 || opts.attrition.waves > 10) errors.push('Follow-up waves must be a whole number from 1 to 10.');
      var aE = SCH.rangeError('attrition', opts.attrition.rate, 'Attrition per wave');
      if (aE) errors.push(aE);
    }
    return errors;
  }

  function splitTotal(total, weights) {
    var sw = weights.reduce(function (a, b) { return a + b; }, 0);
    var raws = weights.map(function (w) { return total * w / sw; });
    return SAM.largestRemainder(raws, total);
  }

  function adjust(result, opts) {
    if (!result || !result.ok) return fail('result', ['Compute the sample size first.']);
    opts = opts || {};
    var errors = validateAdjust(opts);
    if (errors.length) return fail('invalid', errors);
    var deff = opts.deff || 1, weightDeff = opts.weightDeff || 1;
    var steps = [], g = result.groups.slice();
    var total = function (arr) { return arr.reduce(function (a, b) { return a + b; }, 0); };
    steps.push({ id: 'base', label: 'Base sample size', before: total(g), after: total(g), factor: null });

    if (deff > 1) {
      var before = total(g);
      g = g.map(function (x) { return Math.ceil(x * deff); });
      steps.push({ id: 'deff', label: 'Design effect for clusters', before: before, after: total(g), factor: deff });
    }
    if (opts.applyWeighting && weightDeff > 1) {
      var bw = total(g);
      g = g.map(function (x) { return Math.ceil(x * weightDeff); });
      steps.push({ id: 'weighting', label: 'Weighting design effect (applied on request)', before: bw, after: total(g), factor: weightDeff });
    }
    if (opts.population) {
      var T0 = total(g);
      if (T0 > opts.population) return fail('n_gt_population', ['The sample (' + T0 + ') is larger than the population (' + opts.population + ').']);
      var Tf = Math.ceil(T0 / (1 + (T0 - 1) / opts.population));
      if (Tf !== T0) { g = splitTotal(Tf, g); }
      steps.push({ id: 'fpc', label: 'Finite population correction', before: T0, after: Tf, factor: null });
    }
    var finalTotal = total(g), baseline = finalTotal;
    if (opts.attrition) {
      var rate = opts.attrition.rate, waves = opts.attrition.waves;
      baseline = Math.ceil(finalTotal / Math.pow(1 - rate, waves));
      g = splitTotal(baseline, g);
      steps.push({ id: 'attrition', label: 'Attrition over ' + waves + ' wave(s) at ' + (rate * 100).toFixed(0) + '% per wave', before: finalTotal, after: baseline, factor: null });
    }
    var invitations = baseline;
    if (opts.responseRate) {
      invitations = Math.ceil(baseline / opts.responseRate);
      steps.push({ id: 'nonresponse', label: 'Nonresponse (response rate ' + (opts.responseRate * 100).toFixed(0) + '%)', before: baseline, after: invitations, factor: 1 / opts.responseRate });
    }
    return {
      ok: true,
      groups: g,
      total: total(g),
      invitations: invitations,
      deff: deff,
      weightDeff: weightDeff,
      weightingApplied: !!(opts.applyWeighting && weightDeff > 1),
      responseRate: opts.responseRate || null,
      steps: steps
    };
  }

  // ---------- S4. Plain-language note (template only; no model writes numbers) ----------
  function fmt(x) { return Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : x.toFixed(2); }
  function note(res, adjusted) {
    if (!res || !res.ok) return '';
    var parts = [];
    var perGroup = res.groups.length === 2 ? res.groups[0] + ' per group (total ' + res.total + ')' : res.groups[0] + ' ' + (res.module === 'size_paired_means' ? 'pairs' : 'participants');
    var tails = res.tails === 'two' ? 'two-sided' : 'one-sided';
    parts.push('About ' + perGroup + ' to detect an effect of ' + fmt(res.effect) + ' with alpha = ' + res.alpha + ', power = ' + res.power + ', ' + tails + '.');
    if (adjusted && adjusted.ok) {
      var extra = [];
      if (adjusted.deff > 1) extra.push('design effect ' + fmt(adjusted.deff));
      if (adjusted.weightingApplied) extra.push('weighting effect ' + fmt(adjusted.weightDeff));
      if (adjusted.responseRate) extra.push('nonresponse of ' + Math.round((1 - adjusted.responseRate) * 100) + '%');
      if (extra.length) parts.push('Adjusted for ' + extra.join(', ') + '.');
      parts.push('Invite ' + adjusted.invitations + ' people, for ' + adjusted.total + ' analysable.');
    }
    return parts.join(' ');
  }

  var API = {
    noncentralCdf: noncentralCdf,
    validateSizing: validateSizing,
    size: size,
    powerCurve: powerCurve,
    adjust: adjust,
    note: note,
    powerAt: powerAt,
    KEYS: KEYS
  };
  if (isNode) module.exports = API;
  else root.TSample = API;
})(this);
