/* Tahleel cluster and attrition engine (F5 cluster planner, F6 longitudinal attrition planner).
   Plain JavaScript, no dependencies. Runs in the browser and in Node. Returns { ok:false, errors } on invalid input. */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var SCH = isNode ? require('./design-schema.js') : root.TSchema;

  function fail(errors) { return { ok: false, errors: errors }; }

  // ICC object: { value, source, pilotN?, citation? }. The source tag is required (DC1 and the Groq rules depend on it).
  function validateIcc(icc) {
    var errors = [], warnings = [];
    if (!icc || typeof icc !== 'object') return { errors: ['ICC needs a value and a source tag.'], warnings: warnings };
    var vErr = SCH.rangeError('icc', icc.value, 'ICC');
    if (vErr) errors.push(vErr);
    if (SCH.SOURCE_TAGS.indexOf(icc.source) < 0) errors.push('ICC source must be one of: ' + SCH.SOURCE_TAGS.join(', ') + '.');
    if (icc.source === 'pilot' && !(SCH.isInt(icc.pilotN) && icc.pilotN >= 2)) errors.push('A pilot ICC needs the pilot sample size (a whole number of at least 2).');
    if (icc.source === 'literature' && !(typeof icc.citation === 'string' && icc.citation.trim().length >= 3 && icc.citation.length <= 200)) {
      errors.push('A literature ICC needs the citation the value comes from.');
    }
    if (icc.source === 'assumption') warnings.push('The ICC is an assumption, not a sourced value. Replace it with a pilot or published estimate before submission.');
    if (!vErr && icc.value >= 0.5) warnings.push('An ICC of 0.5 or more means members of a cluster are almost identical. Check the source before relying on it.');
    return { errors: errors, warnings: warnings };
  }

  // F5. Clusters needed for a total sample n: DEFF = 1 + (m - 1) * ICC, n_adj = ceil(n * DEFF), clusters = ceil(n_adj / m).
  // opts: { n, m, icc, kAvail }.  m = 1 needs no ICC (individual randomisation, DEFF = 1).
  function clusterPlan(opts) {
    if (!opts || typeof opts !== 'object') return fail(['Cluster planning needs an options object.']);
    var errors = [], warnings = [];
    if (!SCH.isInt(opts.n) || opts.n < 1) errors.push('The total sample must be a whole number of at least 1.');
    if (!SCH.isInt(opts.m) || !SCH.inRange('clusterSize', opts.m)) errors.push('Cluster size must be a whole number from 1 to 500.');
    if (errors.length) return fail(errors);
    var m = opts.m, deff = 1, icc = null;
    if (m > 1) {
      if (!opts.icc) return fail(['A cluster size above 1 needs an ICC with its source.']);
      var iv = validateIcc(opts.icc);
      if (iv.errors.length) return fail(iv.errors);
      warnings = warnings.concat(iv.warnings);
      icc = opts.icc;
      deff = 1 + (m - 1) * icc.value;
    } else {
      warnings.push('Cluster size is 1, so this is individual randomisation. The design effect is 1.');
    }
    var nAdj = Math.ceil(opts.n * deff);
    var clusters = Math.ceil(nAdj / m);
    if (opts.kAvail !== undefined && opts.kAvail !== null) {
      if (!SCH.isInt(opts.kAvail) || opts.kAvail < 1) return fail(['The number of available clusters must be a whole number of at least 1.']);
      if (clusters > opts.kAvail) {
        var maxN = Math.floor(opts.kAvail * m / deff);
        return fail(['Not enough clusters: ' + clusters + ' needed, ' + opts.kAvail + ' available. The largest sample these clusters support is ' + maxN + '.']);
      }
    }
    return { ok: true, m: m, icc: icc ? icc.value : null, deff: deff, nAdj: nAdj, clusters: clusters, warnings: warnings };
  }

  // F6. Longitudinal attrition. opts: { nFinal, waves, rate, rr }.
  // baseline = ceil(nFinal / (1 - rate)^waves); invitations = ceil(baseline / rr); retained(k) = floor(baseline * (1 - rate)^k).
  function attritionPlan(opts) {
    if (!opts || typeof opts !== 'object') return fail(['Attrition planning needs an options object.']);
    var errors = [];
    if (!SCH.isInt(opts.nFinal) || opts.nFinal < 1) errors.push('The final complete sample must be a whole number of at least 1.');
    if (!SCH.isInt(opts.waves) || opts.waves < 1 || opts.waves > 10) errors.push('Follow-up waves must be a whole number from 1 to 10.');
    var aErr = SCH.rangeError('attrition', opts.rate, 'Attrition per wave');
    if (aErr) errors.push(aErr);
    if (opts.rr !== undefined && opts.rr !== null) { var rErr = SCH.rangeError('rr', opts.rr, 'Response rate'); if (rErr) errors.push(rErr); }
    if (errors.length) return fail(errors);
    var keep = Math.pow(1 - opts.rate, opts.waves);
    var baseline = Math.ceil(opts.nFinal / keep);
    var invitations = opts.rr ? Math.ceil(baseline / opts.rr) : baseline;
    var retained = [];
    for (var k = 0; k <= opts.waves; k++) retained.push({ wave: k, n: Math.floor(baseline * Math.pow(1 - opts.rate, k)) });
    return { ok: true, baseline: baseline, invitations: invitations, retained: retained, keepShare: keep };
  }

  var API = { clusterPlan: clusterPlan, attritionPlan: attritionPlan, validateIcc: validateIcc };
  if (isNode) module.exports = API;
  else root.TCluster = API;
})(this);
