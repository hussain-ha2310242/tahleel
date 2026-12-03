/* Plan calculations: sample size for the plan (precision or power) and the suggested analysis plan with its conditions.
   Deterministic; no model writes these numbers. Power for means and proportions uses sample.js (noncentral t, Cohen's h).
   Browser: window.TPC (after stats.js, design-schema.js, sampling.js, sample.js). Node: require('./plan-calc.js'). */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TS = isNode ? require('./stats.js') : root.TS;
  var SM = isNode ? require('./sample.js') : root.TSample;

  // ---------- Sample size ----------
  var PURPOSES = {
    proportion: { label: 'Estimate a percentage', hint: 'For example: what share of employees are satisfied.' },
    two_means: { label: 'Compare two groups', hint: 'For example: do Qatari and non-Qatari employees differ in satisfaction.' },
    correlation: { label: 'Find a relationship', hint: 'For example: is workload related to satisfaction.' },
    two_props: { label: 'Compare two percentages', hint: 'For example: the share satisfied among men and among women.' }
  };
  var DEFAULTS = { purpose: 'proportion', p: 50, margin: 5, conf: 95, d: 0.5, r: 0.3, p1: 50, p2: 35, alpha: 0.05, power: 0.8, population: '', response: 60 };
  var EFFECT_WORDS = { d: [[0.2, 'small'], [0.5, 'medium'], [0.8, 'large']], r: [[0.1, 'small'], [0.3, 'medium'], [0.5, 'large']] };

  function num(v) { var n = Number(v); return v === '' || v == null || !isFinite(n) ? null : n; }
  function words(kind, v) { var w = 'very small'; EFFECT_WORDS[kind].forEach(function (x) { if (v >= x[0] - 1e-9) w = x[1]; }); return w; }

  // in: { purpose, p, margin, conf, d, r, p1, p2, alpha, power, population, response } (percentages as 0-100)
  function size(input) {
    var o = Object.assign({}, DEFAULTS, input || {});
    var res = { ok: true, purpose: o.purpose, lines: [], assumptions: [] };
    var N = num(o.population), rr = num(o.response);
    if (o.purpose === 'proportion') {
      var p = num(o.p), e = num(o.margin), conf = num(o.conf);
      if (p == null || p <= 0 || p >= 100) return { ok: false, error: 'The expected percentage must be between 1 and 99.' };
      if (e == null || e < 1 || e > 20) return { ok: false, error: 'The margin of error must be between 1 and 20 points.' };
      if ([90, 95, 99].indexOf(conf) < 0) return { ok: false, error: 'Confidence must be 90, 95 or 99%.' };
      var z = TS.normInv(1 - (1 - conf / 100) / 2), pp = p / 100, ee = e / 100;
      var n0 = z * z * pp * (1 - pp) / (ee * ee), n = Math.ceil(n0);
      res.lines.push('To estimate a percentage of about ' + p + '% within ±' + e + ' points with ' + conf + '% confidence: ' + n + ' responses.');
      if (N) {
        if (N < 2) return { ok: false, error: 'The population must be at least 2.' };
        var nf = Math.ceil(n0 / (1 + (n0 - 1) / N));
        if (nf < n) res.lines.push('Your population is ' + N.toLocaleString('en') + ' people, so fewer are needed: ' + nf + '.');
        n = Math.min(nf, N);
      }
      res.n = n; res.groups = [n];
      res.assumptions.push('Respondents are chosen at random from the population. With a convenience or snowball sample the margin of error does not apply.');
      res.assumptions.push(p === 50 ? 'Using 50% is the safest choice when you do not know the percentage: it gives the largest sample.' : 'If the true percentage is nearer 50%, you need more responses.');
    } else if (o.purpose === 'two_means' || o.purpose === 'two_props') {
      var mod = o.purpose === 'two_means' ? 'size_two_means' : 'size_two_proportions';
      var inp = { alpha: Number(o.alpha), power: Number(o.power) };
      if (mod === 'size_two_means') inp.d = num(o.d); else { inp.p1 = num(o.p1) / 100; inp.p2 = num(o.p2) / 100; }
      var r = SM.size(mod, inp);
      if (!r.ok) return { ok: false, error: (r.errors || ['Check the inputs.'])[0] };
      res.n = r.total; res.groups = r.groups;
      res.lines.push(mod === 'size_two_means'
        ? 'To detect a ' + words('d', inp.d) + ' difference between two groups (d = ' + inp.d + ') with ' + Math.round(inp.power * 100) + '% power at alpha = ' + inp.alpha + ': ' + r.groups[0] + ' per group, ' + r.total + ' in total.'
        : 'To detect a difference between ' + o.p1 + '% and ' + o.p2 + '% with ' + Math.round(inp.power * 100) + '% power at alpha = ' + inp.alpha + ': ' + r.groups[0] + ' per group, ' + r.total + ' in total.');
      res.achieved = r.achievedPower;
      res.assumptions.push('The two groups are about the same size. If one group is much smaller, you need more responses overall.');
      res.assumptions.push(mod === 'size_two_means' ? 'A medium effect (d = 0.5) is a common planning choice when there is no earlier study; a small effect needs about six times as many people.' : 'The percentages are your best guesses; a smaller gap needs more people.');
    } else if (o.purpose === 'correlation') {
      var rv = num(o.r), a = Number(o.alpha), pw = Number(o.power);
      if (rv == null || rv <= 0.05 || rv >= 0.9) return { ok: false, error: 'The expected correlation must be between 0.05 and 0.9.' };
      var za = TS.normInv(1 - a / 2), zb = TS.normInv(pw);
      var nc = Math.ceil(Math.pow((za + zb) / (0.5 * Math.log((1 + rv) / (1 - rv))), 2) + 3);
      res.n = nc; res.groups = [nc];
      res.lines.push('To detect a ' + words('r', rv) + ' relationship (r = ' + rv + ') with ' + Math.round(pw * 100) + '% power at alpha = ' + a + ': ' + nc + ' responses.');
      res.assumptions.push('Uses Fisher\'s z approximation for a two-sided test of a correlation.');
    } else return { ok: false, error: 'Choose what the sample is for.' };
    if (rr) {
      if (rr < 5 || rr > 100) return { ok: false, error: 'The response rate must be between 5 and 100%.' };
      res.invite = Math.ceil(res.n / (rr / 100));
      if (rr < 100) res.lines.push('If ' + rr + '% of the people you invite answer, invite about ' + res.invite + '.');
    }
    res.justification = res.lines.join(' ');
    return res;
  }

  // ---------- Analysis plan ----------
  var COND = {
    describe: { conditions: ['Report the mean and standard deviation for scores, and percentages for categories, each with a 95% confidence interval.', 'Confidence intervals describe the population only if respondents were chosen at random.'], fallback: 'With a skewed score, also report the median and the range between the 25th and 75th percentiles.' },
    ttest: { name: 'Independent-samples t test (Welch)', conditions: ['Each person is in one group only, and answers are independent.', 'Scores are roughly normal in each group, or each group has 30 or more people.', 'No extreme outliers. Welch\'s version does not need equal spreads.'], fallback: 'Mann-Whitney U test.', effect: 'Cohen\'s d' },
    anova: { name: 'One-way ANOVA', conditions: ['Each person is in one group only, and answers are independent.', 'Scores are roughly normal in each group, or each group has 30 or more people.', 'Similar spread in each group (check with Levene\'s test); otherwise use Welch\'s ANOVA.', 'Follow up with pairwise comparisons, adjusted for multiple testing.'], fallback: 'Kruskal-Wallis test.', effect: 'Eta squared' },
    chisq: { name: 'Chi-square test of independence', conditions: ['Each person counted once.', 'Expected count of at least 5 in most cells.'], fallback: 'Fisher\'s exact test, or merge small categories.', effect: 'Cramér\'s V' },
    corr: { name: 'Pearson correlation', conditions: ['Both measures are scores on an interval scale (scale scores qualify).', 'The relationship is roughly a straight line, with no extreme outliers.', 'Both are roughly normal.'], fallback: 'Spearman rank correlation.', effect: 'r' },
    regression: { name: 'Multiple linear regression', conditions: ['The outcome is a score on an interval scale.', 'Straight-line relationships with each predictor.', 'Residuals are independent, roughly normal and evenly spread.', 'Predictors are not too strongly related to each other (VIF below 5).', 'At least 10 to 15 respondents per predictor.'], fallback: 'Report correlations and a robust or rank-based model.', effect: 'R squared and standardised coefficients' },
    content: { name: 'Content analysis of open answers', conditions: ['Code the answers into themes with a written codebook.', 'Ideally a second person codes a share of answers to check agreement.'], fallback: '', effect: 'Theme counts and percentages' },
    alpha: { name: 'Reliability (Cronbach\'s alpha)', conditions: ['All items of the scale measure the same idea and run in the same direction (reverse-score negatively worded items first).', 'Alpha of 0.70 or more is usually acceptable.'], fallback: 'If alpha is low, report the items separately or drop the weakest item.', effect: 'Cronbach\'s alpha' }
  };
  var GROUP_WORDS = [['gender', /gender|men and women|male|female|sex\b/i, 2], ['nationality', /nationalit|qatari|citizen|expat/i, 2], ['age', /\bage\b|older|younger/i, 3], ['level', /level|year of study|undergraduate|postgraduate|grade/i, 3]];

  function scales(S) {
    return S.constructs.map(function (c) {
      var lik = c.questions.filter(function (q) { return /^likert/.test(q.responseType) || q.responseType === 'rating0_10'; });
      return { name: c.name, items: c.questions.length, score: lik.length >= 2, single: c.questions.filter(function (q) { return q.responseType === 'single' || q.responseType === 'yesno'; }), open: c.questions.some(function (q) { return q.responseType === 'open'; }) };
    });
  }
  function findConstruct(list, text) {
    var t = String(text || '').toLowerCase();
    var hit = list.filter(function (c) { return c.name && t.indexOf(c.name.toLowerCase().split(/\s+/)[0]) > -1; });
    return hit[0] || null;
  }
  function findGroup(S, text) {
    for (var i = 0; i < GROUP_WORDS.length; i++) if (GROUP_WORDS[i][1].test(text)) return { name: GROUP_WORDS[i][0], k: GROUP_WORDS[i][2] };
    var m = String(text).match(/(?:between|across|by)\s+([a-z\- ]{3,40})/i);
    if (m) return { name: m[1].replace(/\s+(and|or)\s.*$/, '').trim(), k: /\band\b/i.test(m[1]) ? 2 : 3 };
    return null;
  }
  function row(objective, key, variables, extra) {
    var c = COND[key];
    return Object.assign({ objective: objective, analysis: c.name || 'Descriptive statistics', variables: variables, conditions: c.conditions.slice(), fallback: c.fallback, effect: c.effect || '' }, extra || {});
  }

  function analysisPlan(S) {
    var sc = scales(S), scored = sc.filter(function (x) { return x.score; });
    var main = scored[0] || sc[0];
    var objs = (S.sub && S.sub.list || []).filter(function (o) { return o.on && o.text.trim(); }).map(function (o) { return o.text; });
    if (!objs.length) objs = [S.objective];
    var rows = [];
    objs.forEach(function (o) {
      var c = findConstruct(sc, o) || main, cname = c ? c.name + (c.score ? ' (scale score)' : '') : 'the main measure';
      if (/suggest|open|views|opinion|explore|ideas|recommend/i.test(o) && sc.some(function (x) { return x.open; })) rows.push(row(o, 'content', 'Open-ended answers'));
      else if (/compar|differ|between|across|\bby\b/i.test(o)) {
        var g = findGroup(S, o) || { name: 'a background group (for example gender)', k: 2 };
        if (c && !c.score && c.single.length) rows.push(row(o, 'chisq', cname + ' by ' + g.name));
        else rows.push(row(o, g.k > 2 ? 'anova' : 'ttest', cname + ' by ' + g.name));
      } else if (/factor|predict|identify which|determin|explain/i.test(o) && scored.length >= 2) {
        var others = scored.filter(function (x) { return x !== c; }).map(function (x) { return x.name; });
        rows.push(row(o, 'regression', 'Outcome: ' + cname + '. Predictors: ' + others.join(', ')));
      } else if (/relat|associat|link|correlat|examine how|affect|impact|influence/i.test(o)) {
        var other = scored.filter(function (x) { return x !== c; })[0];
        rows.push(row(o, 'corr', cname + (other ? ' and ' + other.name + ' (scale score)' : ' and the related measure')));
      } else rows.push(row(o, 'describe', cname));
    });
    if (scored.length) rows.push(row('Check that each scale holds together', 'alpha', scored.map(function (x) { return x.name + ' (' + x.items + ' items)'; }).join(', ')));
    var tests = rows.filter(function (r) { return /test|ANOVA|correlation|regression/i.test(r.analysis); }).length;
    return {
      rows: rows,
      notes: (tests > 1 ? ['You plan ' + tests + ' tests, so adjust p-values for multiple testing (Holm method).'] : [])
        .concat(/experiment|randomi/i.test(fieldVal(S, 'design', 'studyType')) ? [] : ['A survey at one point in time shows relationships, not causes. Report "is related to", not "affects".']),
      suggestPurpose: rows.some(function (r) { return /t test|ANOVA/.test(r.analysis); }) ? 'two_means' : rows.some(function (r) { return /correlation|regression/.test(r.analysis); }) ? 'correlation' : rows.some(function (r) { return /Chi-square/.test(r.analysis); }) ? 'two_props' : 'proportion'
    };
  }
  function fieldVal(S, st, id) { var f = (S.fields && S.fields[st] || []).filter(function (x) { return x.id === id; })[0]; return f ? String(f.value) : ''; }

  var API = { size: size, analysisPlan: analysisPlan, PURPOSES: PURPOSES, DEFAULTS: DEFAULTS, COND: COND };
  if (isNode) module.exports = API;
  else root.TPC = API;
})(this);
