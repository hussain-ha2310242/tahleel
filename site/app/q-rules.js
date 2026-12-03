/* Tahleel questionnaire review: rule checks R1 to R24. Deterministic, no AI, every rule unit-tested.
   The rules cover the problem types that language models miss most often in published tests
   (double-barrelled questions, response categories, sensitivity, recall), so they never depend on Groq.
   Flag: { id, rule, item (item id or null for the whole questionnaire), code (QAS-99), severity: warning | review,
           title, message, span (text that triggered it), fix, source: 'rule' }
   Thresholds come from ctx and are listed in the review report. */
(function (root) {
  'use strict';
  var SCH = typeof module !== 'undefined' && module.exports ? require('./q-schema.js') : root.TQSchema;

  var TITLES = {
    R1: 'May ask two things at once', R2: 'Leading or loaded wording', R3: 'Negative wording', R4: 'Long question',
    R5: 'Hard to read', R6: 'Vague word', R7: 'No time period', R8: 'Absolute word', R9: 'Undefined abbreviation',
    R10: 'Agree/disagree format', R11: 'Ranges overlap or leave gaps', R12: 'Options may not cover every answer',
    R13: 'Unbalanced scale', R14: 'Only the ends are labelled', R15: 'Scale changes within a block', R16: 'No "don\'t know" option',
    R17: 'Sensitive topic', R18: 'Sensitive question placed early', R19: 'Long block of the same scale', R20: 'One item for a scale section',
    R21: 'Near-duplicate question', R22: 'Skip logic points to a missing question', R23: 'Questionnaire may be long', R24: 'Answer type does not fit the question'
  };
  var CODES = {
    R1: '4c', R2: '6b', R3: '3a', R4: '3a', R5: '3a', R6: '3c', R7: '3d', R8: '4b', R9: '3b', R10: '8', R11: '7e', R12: '7f',
    R13: '7g', R14: '7d', R15: '7g', R16: '5a', R17: '6a', R18: '8', R19: '8', R20: '8', R21: '8', R22: '2a', R23: '8', R24: '7b'
  };
  var RULE_IDS = Object.keys(TITLES);

  // ---------- text helpers ----------
  function lc(s) { return String(s || '').toLowerCase(); }
  function words(s) { return String(s || '').trim().split(/\s+/).filter(Boolean); }
  function isEnglish(s) { return /[A-Za-z]{3}/.test(s) && !/[؀-ۿ]/.test(s); }
  function stripAsides(s) {
    // Examples in brackets or after "such as" are not a second question.
    return String(s).replace(/\([^)]*\)/g, ' ').replace(/\b(such as|for example|e\.g\.|including|like)\b[^,;?.]*/gi, ' ');
  }
  function syllables(w) {
    w = lc(w).replace(/[^a-z]/g, '');
    if (!w) return 0;
    if (w.length <= 3) return 1;
    w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    var m = w.match(/[aeiouy]{1,2}/g);
    return Math.max(1, m ? m.length : 1);
  }
  // Flesch-Kincaid grade level (English only).
  function readingGrade(text) {
    var ws = words(String(text).replace(/[^A-Za-z'\s-]/g, ' '));
    if (!ws.length) return 0;
    var sentences = Math.max(1, (String(text).match(/[.!?]+(\s|$)/g) || []).length);
    var syl = ws.reduce(function (s, w) { return s + syllables(w); }, 0);
    return Math.round((0.39 * (ws.length / sentences) + 11.8 * (syl / ws.length) - 15.59) * 10) / 10;
  }

  var NONSUB = /^(don'?t know|do not know|don'?t remember|do not remember|can'?t remember|not sure|unsure|prefer not to (say|answer)|refuse|refused|not applicable|n\/?a|none of (the|these)( above)?|other.*|none)$/i;
  var DK = /don'?t know|do not know|not sure|unsure|no idea|can'?t say/i;
  var PNTS = /prefer not|rather not|decline|refuse/i;
  var OTHER = /^other\b|^none\b|none of|not applicable|n\/a|don'?t know|don'?t remember|not sure|prefer not/i;
  function subst(opts) { return (opts || []).filter(function (o) { return !NONSUB.test(String(o).trim()); }); }

  var NEG_OPT = /\b(dis\w*|un\w+|not\b|never|poor|bad|terrible|worse|worst|difficult|hard|oppose|against|low|unlikely|unhappy|useless|weak|very little)\b/i;
  var POS_OPT = /\b(agree|satisf\w*|likely|good|excellent|easy|support|approve|favou?r\w*|high|better|best|useful|helpful|important|comfortable|confident|happy|strong|well|safe|clear|positive)\b/i;
  var NEU_OPT = /\b(neither|neutral|undecided|unsure|not sure|mixed|no opinion|in between|average|okay|fair|moderate(ly)?)\b/i;
  function polarityOf(o) {
    o = String(o);
    // "Not at all confident" is the low end of a one-sided scale, not a negative pole.
    if (/^\s*not at all\b/i.test(o)) return null;
    if (NEU_OPT.test(o)) return 0;
    if (NEG_OPT.test(o)) return -1;
    if (POS_OPT.test(o)) return 1;
    return null;
  }

  // Numeric range from an option label: { lo, hi } or null. Integer boundaries.
  function num(s) { return Number(String(s).replace(/,/g, '')); }
  function rangeOf(label) {
    var s = lc(label).replace(/qar|qr|usd|\$|years?( old)?|yrs|hours?|hrs|days?|times?|per (week|month|day)|kg|riyals?/g, ' ').replace(/\s+/g, ' ').trim();
    var N = '(\\d[\\d,]*(?:\\.\\d+)?)', m;
    if ((m = new RegExp('^(?:under|less than|below|younger than|fewer than|up to|<)\\s*' + N).exec(s))) return /up to/.test(s) ? { lo: -Infinity, hi: num(m[1]) } : { lo: -Infinity, hi: num(m[1]) - 1 };
    if ((m = new RegExp('^(?:over|more than|above|older than|greater than|>)\\s*' + N).exec(s))) return { lo: num(m[1]) + 1, hi: Infinity };
    if ((m = new RegExp('^' + N + '\\s*(?:\\+|or more|or over|or older|and (?:over|above|older|more)|plus)').exec(s))) return { lo: num(m[1]), hi: Infinity };
    if ((m = new RegExp('^(?:between\\s+)?' + N + '\\s*(?:-|–|—|to|and)\\s*' + N + '$').exec(s))) return { lo: num(m[1]), hi: num(m[2]) };
    if ((m = new RegExp('^' + N + '$').exec(s))) return { lo: num(m[1]), hi: num(m[1]) };
    return null;
  }

  // ---------- item characteristics (SQP-style, stored for the report) ----------
  function chars(it) {
    var opts = it.options || [], sub = subst(opts);
    var pols = sub.map(polarityOf);
    var pos = pols.filter(function (p) { return p === 1; }).length, neg = pols.filter(function (p) { return p === -1; }).length;
    var ad = opts.some(function (o) { return /\bdisagree\b/i.test(o); }) || /\b(to what extent|how much) do you agree\b/i.test(it.text);
    return {
      words: words(it.text).length,
      reading: isEnglish(it.text) ? readingGrade(it.text) : null,
      n_options: opts.length,
      labelled: it.scale ? 'ends' : (opts.length ? 'all' : 'none'),
      ad_format: ad,
      polarity: pos && neg ? 'bi' : (pos || neg ? 'uni' : 'na'),
      positive: pos, negative: neg,
      midpoint: pols.indexOf(0) > -1,
      dk_option: opts.some(function (o) { return DK.test(o); }),
      direction: pols.filter(function (p) { return p === 1 || p === -1; })[0] === 1 ? 'pos_first' : (pols.filter(function (p) { return p === 1 || p === -1; })[0] === -1 ? 'neg_first' : 'na')
    };
  }

  // ---------- rules ----------
  var SCALE_TYPES = ['likert5', 'likert7', 'scale', 'rating0_10', 'single'];
  var SENSITIVE = /\b(income|salary|salaries|earn(ings)?|wages?|debts?|loans?|savings|religio\w*|pray\w*|sexual\w*|sex life|contracepti\w*|pregnan\w*|abortion|alcohol|drugs?|substance use|smok\w*|vap(e|ing)|illness|disease|diagnos\w*|mental health|depress\w*|anxiety|suicid\w*|self-harm|hiv|body weight|weigh|bmi|crimes?|criminal|arrest\w*|police|cheat\w*|plagiar\w*|as your own|visa status|immigration|residency status|marital|divorc\w*)\b/i;
  var LEADING = /\b(don'?t|doesn'?t|wouldn'?t|isn'?t|aren'?t|shouldn'?t|won'?t|can'?t) you (agree|think|feel|say|believe)\b|^(don'?t|doesn'?t|wouldn'?t|isn'?t|aren'?t|shouldn'?t) (you|it|this|they)\b|\bobviously\b|(^|[,.;:]\s*)(clearly|of course|surely|undoubtedly)\b|\b(everyone knows|most people (agree|think|believe)|as you know|it is well known)\b/i;
  var LOADED = /\b(excellent|wonderful|amazing|great|fantastic|outstanding|terrible|awful|horrible|harmful|dangerous|friendly|knowledgeable|beneficial|valuable|innovative|disgraceful|shameful|wasteful|unfair|severely)\b/i;
  var VAGUE_STEM = /\b(recently|regularly|frequently|usually|lately|occasionally|sometimes|normally|generally|a lot|much of the time|often(?! do| did| have| has| does))\b/i;
  var VAGUE_OPT = /^(never|almost never|rarely|seldom|sometimes|occasionally|often|frequently|usually|very often|always|almost always)$/i;
  // Frequency and quantity questions, and questions about a past event: these need a time period.
  var BEHAVIOUR = /\b(how (often|many times|much time|many hours|many days|long do you)|did you)\b/i;
  var PERIOD = /\b(past|last|most recent|recent (visit|stay)|previous|during|since|this (week|month|year|semester|term)|yesterday|today|tonight|ever|typical|average|usual(ly)? (day|week)|per (day|week|month|year|semester)|a (day|week|month|year)|each (day|week|month|semester)|in the \d+|in a (day|week|month)|currently|current|now|at present|nowadays|so far)\b/i;
  var ABSOLUTE = /\b(always|never|all|every|everyone|everybody|everything|nobody|none|completely|totally|entirely)\b/i;
  var NEGATION = /\b(not|never|no longer|none|neither|nor)\b|n['’]t\b|\bun(helpful|important|necessary|clear|fair|likely|safe|able|comfortable)\b|\bdis(agree|like|satisfied)\b/gi;
  var KNOWLEDGE = /^(which of the following is|what is the (correct|main|definition|meaning|name)|true or false|is it true that|do you know (what|which|how|who|when))\b/i;
  var COUNT_Q = /^(how (many|much|old|long)|what is your age|number of|at what age)\b/i;
  var YESNO_Q = /^(do|does|did|are|is|was|were|have|has|had|will|would|can|could)\s/i;
  var EXTENT_Q = /^(to what extent|how (satisfied|likely|important|much do you agree|well|useful|confident|often))\b/i;
  var DEMOG = /\b(age|gender|sex|nationality|education|income|marital|occupation|employment|religion|ethnicity|college|major|year of study|level of study)\b/i;
  var ACRO_OK = ['OK', 'TV', 'ID', 'UK', 'US', 'USA', 'UAE', 'GCC', 'QR', 'PC', 'AM', 'PM', 'COVID', 'PhD', 'BSc', 'MSc', 'QAR', 'MD', 'CEO', 'GPA', 'FAQ', 'PDF', 'SMS', 'URL', 'IT'];
  var STOP = /^(the|a|an|of|to|in|on|for|with|and|or|is|are|was|were|be|do|does|did|you|your|i|my|me|how|what|which|that|this|it|at|by|from|as|about|when|if|feel|when)$/;

  var ORDINAL = /\b(not at all|several|very|extremely|slightly|somewhat|moderately|a little|quite|fairly|completely|half|neither)\b/i;
  function ordinal(sub) { return sub.filter(function (o) { return VAGUE_OPT.test(String(o).trim()) || ORDINAL.test(o); }).length >= Math.min(3, sub.length); }
  function tokens(s) { return lc(s).replace(/[^a-z0-9؀-ۿ\s]/g, ' ').split(/\s+/).filter(function (w) { return w && !STOP.test(w); }); }
  function jaccard(a, b) {
    var A = {}, B = {}, inter = 0, uni = 0, k;
    a.forEach(function (w) { A[w] = 1; }); b.forEach(function (w) { B[w] = 1; });
    for (k in A) { uni++; if (B[k]) inter++; }
    for (k in B) if (!A[k]) uni++;
    return uni ? inter / uni : 0;
  }
  function sameOptions(a, b) { return a.length === b.length && a.every(function (x, i) { return lc(x) === lc(b[i]); }); }

  function mk(rule, it, severity, message, span, fix) {
    return { id: rule + ':' + (it ? it.id : 'all') + (span ? ':' + lc(span).slice(0, 24) : ''), rule: rule, item: it ? it.id : null, code: CODES[rule], severity: severity, title: TITLES[rule], message: message, span: span || '', fix: fix || '', source: 'rule' };
  }

  function itemRules(it, ctx, out) {
    var text = String(it.text || ''), t = lc(text), opts = it.options || [], sub = subst(opts), c = chars(it);
    var stem = stripAsides(text);
    var scaled = ['likert5', 'likert7', 'scale', 'rating0_10'].indexOf(it.type) > -1 || c.ad_format;

    // R1 double-barrelled
    if (it.type !== 'multi') {
      var s1 = stem.replace(/\b(between \w+(?: \w+)? and|more or less|or not|and so on|or so|either|and others|or other\w*|and\/or other|rock and roll|pros and cons|research and development|health and safety|bread and butter|black and white|\d+ (and|or) \d+)\b/gi, ' ');
      var m1 = /(\b[\w'-]+)\s+(and\/or|and|or|as well as|nor)\s+([\w'-]+\b)/i.exec(s1);
      if (m1) {
        var both = it.type === 'single' && opts.some(function (o) { return lc(o).indexOf(lc(m1[1])) > -1; }) && opts.some(function (o) { return lc(o).indexOf(lc(m1[3])) > -1; });
        if (!both) {
          var strong = scaled || /satisf|agree|rate|how (useful|important|good|easy)/i.test(text);
          out.push(mk('R1', it, strong ? 'warning' : 'review', 'The question joins two ideas ("' + m1[0] + '"). A respondent who feels differently about each part cannot answer accurately.', m1[0], 'Split into separate questions, one idea each.'));
        }
      }
    }
    // R2 leading or loaded
    var m2 = LEADING.exec(text);
    if (m2) out.push(mk('R2', it, 'warning', 'The wording suggests an answer ("' + m2[0] + '").', m2[0], 'Ask neutrally, for example "To what extent do you think…".'));
    else {
      var m2b = LOADED.exec(stem);
      if (m2b && !new RegExp('\\b(how|is it|are they|was it|were they)\\s+' + m2b[0] + '\\b', 'i').test(text) && !(scaled && new RegExp('^' + m2b[0], 'i').test(stem.trim())))
        out.push(mk('R2', it, 'review', 'An evaluative word ("' + m2b[0] + '") may push respondents towards one answer.', m2b[0], 'Remove the evaluative word, or make it the thing being rated.'));
    }
    // R3 negation
    var negs = (text.match(NEGATION) || []);
    if (negs.length >= 2) out.push(mk('R3', it, 'warning', 'Two negatives ("' + negs.slice(0, 2).join('", "') + '") make the question hard to interpret, especially with a disagree option.', negs[0], 'Reword positively.'));
    else if (negs.length === 1 && c.ad_format && !m2) out.push(mk('R3', it, 'review', 'A negated statement with an agree/disagree scale forces a double negative to disagree ("' + negs[0] + '").', negs[0], 'State it positively.'));
    // R4 long, R5 reading level
    var nW = words(text).length;
    if (nW > ctx.longWords) out.push(mk('R4', it, 'review', 'The question has ' + nW + ' words (limit ' + ctx.longWords + '). Long questions raise the reading load and the chance of misreading.', '', 'Shorten, or move background into an instruction.'));
    else if (c.reading != null && nW >= 8) {
      // Grade formulas are noisy on one sentence, so flag only clearly harder items (2 grades over the target).
      var target = ctx.reading[ctx.readLevel] || ctx.reading.general;
      if (c.reading > target + 2) out.push(mk('R5', it, 'review', 'Reading grade about ' + c.reading + ', above the target of ' + target + ' for this population.', '', 'Use shorter words and one clause.'));
    }
    // R6 vague words
    var m6 = VAGUE_STEM.exec(stem);
    if (m6 && !/^how often\b/i.test(text.trim())) out.push(mk('R6', it, 'review', '"' + m6[0] + '" means different things to different people.', m6[0], 'Use a concrete frequency or time period.'));
    var vagueOpts = sub.filter(function (o) { return VAGUE_OPT.test(String(o).trim()); });
    if (vagueOpts.length >= 3 && vagueOpts.length >= sub.length - 1 && BEHAVIOUR.test(text)) out.push(Object.assign(mk('R6', it, 'review', 'The options are vague frequency words (' + vagueOpts.slice(0, 3).join(', ') + '). People read them differently.', vagueOpts[0], 'Use concrete options, for example "less than once a week", "1 to 2 days a week".'), { code: '7d', id: 'R6:' + it.id + ':opts' }));
    // R7 reference period
    if (BEHAVIOUR.test(text) && !PERIOD.test(text + ' ' + (it.instruction || ''))) out.push(mk('R7', it, 'warning', 'This asks about behaviour without a time period, so answers cannot be compared.', (BEHAVIOUR.exec(text) || [''])[0], 'Add a period, for example "In the past 7 days".'));
    // R8 absolutes
    var s8 = stem.replace(/\ball that apply\b|\bat all\b|\ball of (the|these) (above|following)\b/gi, ' ');
    var m8 = ABSOLUTE.exec(s8);
    if (m8) out.push(mk('R8', it, 'review', '"' + m8[0] + '" leaves no room for exceptions, so many people will disagree for the wrong reason.', m8[0], 'Remove the absolute word or ask how often.'));
    // R10 agree/disagree
    // R11 ranges
    var rs = sub.map(rangeOf);
    if (rs.filter(Boolean).length >= 2 && rs.filter(Boolean).length >= sub.length - 0) {
      var sorted = rs.map(function (r, i) { return { r: r, o: sub[i] }; }).filter(function (x) { return x.r; }).sort(function (a, b) { return a.r.lo - b.r.lo; });
      for (var k = 1; k < sorted.length; k++) {
        var a = sorted[k - 1], b = sorted[k];
        if (b.r.lo <= a.r.hi) out.push(mk('R11', it, 'warning', '"' + a.o + '" and "' + b.o + '" overlap, so some people fit both.', b.o, 'Make the ranges meet without sharing a value, for example 18–20 and 21–25.'));
        else if (b.r.lo > a.r.hi + 1) out.push(Object.assign(mk('R11', it, 'warning', 'There is a gap between "' + a.o + '" and "' + b.o + '", so some people have no option.', b.o, 'Close the gap.'), { code: '7f', id: 'R11:' + it.id + ':gap' + k }));
      }
      var top = sorted[sorted.length - 1];
      // A top category that is the natural maximum (7 days in a week, 24 hours, 100%) is complete.
      var natural = top && (new RegExp('\\b' + top.r.hi + '\\b').test(text) || (top.r.hi === 7 && /week/i.test(text + top.o)) || (top.r.hi === 24 && /\bday\b|hours? (a|per) day/i.test(text)) || (top.r.hi === 12 && /month/i.test(text + top.o)) || (top.r.hi === 100 && /%|percent/i.test(text + top.o)));
      if (top && isFinite(top.r.hi) && !natural) out.push(mk('R12', it, 'warning', 'Nothing above "' + top.o + '", so people above ' + top.r.hi + ' have no option.', top.o, 'Add an open top category, for example "' + (top.r.hi + 1) + ' or more".'));
    } else if ((it.type === 'single' || it.type === 'multi') && sub.length >= 2 && !opts.some(function (o) { return OTHER.test(String(o).trim()); }) && !c.ad_format && c.polarity !== 'bi' && !/^(male|female)$/i.test(sub[0] || '') && !ordinal(sub) && !(opts.some(function (o) { return /^yes$/i.test(o); }) && opts.some(function (o) { return /^no$/i.test(o); }))) {
      // R12 exhaustive (categorical)
      out.push(mk('R12', it, 'review', 'There is no "Other", "None" or "Don\'t know" option. People whose answer is not listed must pick a wrong one or skip.', '', 'Add "Other (please specify)" or "None of these" where it applies.'));
    }
    // R13 balance and midpoint
    if (c.polarity === 'bi' && c.positive !== c.negative) out.push(mk('R13', it, 'warning', 'The scale has ' + c.positive + ' positive and ' + c.negative + ' negative options, which pulls answers to one side.', '', 'Use the same number of options on each side.'));
    else if (c.polarity === 'bi' && !c.midpoint && sub.length % 2 === 0 && it.type !== 'yesno') out.push(mk('R13', it, 'review', 'A balanced scale with no middle option forces people who are neutral to choose a side. That is a design choice; check it is intended.', '', 'Add a middle option if neutral answers are real.'));
    // R14 end-labelled
    if (it.scale && it.scale.max - it.scale.min + 1 <= 7) out.push(mk('R14', it, 'review', 'Only the end points of the ' + (it.scale.max - it.scale.min + 1) + '-point scale have words. Labelling every point gives more consistent answers.', '', 'Label every point.'));
    // R16 knowledge without don't know
    if (KNOWLEDGE.test(text.trim()) && opts.length && !c.dk_option) out.push(mk('R16', it, 'review', 'A knowledge question with no "Don\'t know" option makes people guess.', '', 'Add "Don\'t know".'));
    // R17 sensitive
    var m17 = SENSITIVE.exec(text);
    if (m17) {
      var miss = opts.length && !opts.some(function (o) { return PNTS.test(o); });
      out.push(mk('R17', it, 'review', 'Sensitive topic ("' + m17[0] + '"): answers may be shaded towards what seems acceptable.' + (miss ? ' There is no "Prefer not to say" option.' : '') + (ctx.mode === 'interview' ? ' Interviewer-read surveys increase this effect.' : ''), m17[0], 'Use neutral, non-judgemental wording, ' + (miss ? 'add "Prefer not to say", ' : '') + 'and place it later in the questionnaire.'));
    }
    // R24 type mismatch
    if (COUNT_Q.test(text.trim()) && (it.type === 'likert5' || it.type === 'likert7' || it.type === 'yesno')) out.push(mk('R24', it, 'warning', 'This asks for an amount, but the answer is ' + (it.type === 'yesno' ? 'yes/no' : 'an agree scale') + '.', '', 'Use a number or ranges.'));
    else if (/^how often\b/i.test(text.trim()) && (it.type === 'yesno' || c.ad_format)) out.push(mk('R24', it, 'warning', '"How often" needs frequency options.', '', 'Use frequency options with a time period.'));
    else if (EXTENT_Q.test(text.trim()) && it.type === 'yesno') out.push(mk('R24', it, 'warning', 'This asks "how much", but the answer is yes/no.', '', 'Use a rating scale.'));
    else if (YESNO_Q.test(text.trim()) && c.ad_format && /\?\s*$/.test(text)) out.push(mk('R24', it, 'review', 'A yes/no question is answered on an agree scale.', '', 'Turn it into a statement, or use item-specific options.'));
  }

  // ctx: { readLevel, mode, longWords, battery, similarity, timeMinutes, reading }
  function run(items, ctxIn) {
    var ctx = Object.assign({}, SCH.DEFAULTS, { readLevel: 'general', mode: 'self' }, ctxIn || {});
    ctx.reading = Object.assign({}, SCH.DEFAULTS.reading, (ctxIn || {}).reading || {});
    var out = [];
    var list = (items || []).filter(function (it) { return it && it.text; });
    list.forEach(function (it) { itemRules(it, ctx, out); });

    // R9 abbreviations: first use only, unless defined in brackets somewhere before.
    var seen = {}, all = '';
    list.forEach(function (it) {
      var re = /\b([A-Za-z][A-Za-z0-9]{1,6}?)(s)?\b/g, m;
      while ((m = re.exec(it.text))) {
        var a = m[1];
        // An abbreviation is all capitals (NDMO, LLMs) or mixes capitals and digits (HbA1c). CamelCase brand names are not.
        if (!(/^[A-Z][A-Z0-9]+$/.test(a) || (/[A-Z]/.test(a.slice(1)) && /\d/.test(a)))) continue;
        if (seen[a] || ACRO_OK.indexOf(a) > -1 || ACRO_OK.indexOf(a + (m[2] || '')) > -1) continue;
        seen[a] = 1;
        var defined = new RegExp('\\(' + a + 's?\\)|' + a + 's?\\s*\\(').test(all + ' ' + it.text);
        if (!defined) out.push(mk('R9', it, 'review', '"' + m[0] + '" is not explained. Some respondents will not know it.', m[0], 'Write it out the first time, with the abbreviation in brackets.'));
      }
      all += ' ' + it.text;
    });

    // R10 agree/disagree: once per block of consecutive agree/disagree items in a section.
    list.forEach(function (it, idx) {
      if (!chars(it).ad_format || it.locked) return;
      var prev = list[idx - 1];
      if (prev && prev.section === it.section && chars(prev).ad_format && !prev.locked) return;
      var n = 1; while (list[idx + n] && list[idx + n].section === it.section && chars(list[idx + n]).ad_format) n++;
      out.push(mk('R10', it, 'review', (n > 1 ? 'This block of ' + n + ' items uses' : 'This item uses') + ' agree/disagree options. They invite agreement regardless of content (acquiescence); item-specific options measure better.', '', 'Ask the dimension directly, for example "How confident are you…" with "Not at all" to "Extremely".'));
    });
    // R15 scale changes inside a block; R19 long block of the same scale
    for (var i = 1; i < list.length; i++) {
      var p = list[i - 1], q = list[i];
      if (p.section !== q.section) continue;
      var ps = subst(p.options), qs = subst(q.options);
      if (ps.length >= 3 && qs.length >= 3 && chars(p).polarity === 'bi' && chars(q).polarity === 'bi') {
        var pd = chars(p).direction, qd = chars(q).direction;
        if (pd !== 'na' && qd !== 'na' && pd !== qd) out.push(mk('R15', q, 'warning', 'The scale runs the other way from the question before it. People who answer quickly will mark the wrong end.', '', 'Keep one direction in a block.'));
        else if (ps.length !== qs.length) out.push(mk('R15', q, 'review', 'The scale has ' + qs.length + ' points here and ' + ps.length + ' in the question before it.', '', 'Use one scale length in a block.'));
      }
    }
    var run0 = 0;
    for (var j = 1; j <= list.length; j++) {
      var same = j < list.length && list[j].options.length >= 3 && sameOptions(list[j].options, list[j - 1].options);
      if (!same) {
        var len = j - run0;
        if (len > ctx.battery) out.push(mk('R19', list[run0], 'review', len + ' questions in a row use the same scale. Long blocks encourage straight-lining (the same answer to every item).', '', 'Split the block, or add an attention check.'));
        run0 = j;
      }
    }
    // R18 sensitive items early
    var early = Math.max(3, Math.ceil(list.length * 0.2));
    if (list.length >= 6) list.slice(0, early).forEach(function (it) {
      if (SENSITIVE.test(it.text)) out.push(mk('R18', it, 'review', 'A sensitive question appears in the first ' + early + ' questions, before trust is built. It raises break-off and refusals.', '', 'Move it later.'));
    });
    if (list.length >= 10 && ctx.mode !== 'interview' && list.slice(0, 3).every(function (it) { return DEMOG.test(it.text); }))
      out.push(Object.assign(mk('R18', null, 'review', 'The questionnaire opens with demographic questions. In self-completed surveys, starting with the topic engages people better; demographics usually go at the end.', '', 'Move demographics to the end, keeping any screening question first.'), { title: 'Starts with demographic questions' }));
    // R20 one agree item in a section
    var bySec = {};
    list.forEach(function (it) { (bySec[it.section || ''] = bySec[it.section || ''] || []).push(it); });
    Object.keys(bySec).forEach(function (s) {
      var adItems = bySec[s].filter(function (it) { return chars(it).ad_format; });
      if (s && adItems.length === 1 && bySec[s].length >= 1 && !DEMOG.test(s)) out.push(mk('R20', adItems[0], 'review', 'The section "' + s + '" measures its idea with a single statement. One item cannot show reliability.', '', 'If this is a multi-item scale, use two or three statements.'));
    });
    // R21 near duplicates
    var toks = list.map(function (it) { return tokens(it.text); });
    for (var x = 0; x < list.length; x++) for (var y = 0; y < x; y++) {
      if (toks[x].length < 2 || toks[y].length < 2) continue;
      var sim = jaccard(toks[x], toks[y]);
      if (sim >= ctx.similarity) { out.push(mk('R21', list[x], 'review', 'Very similar to question ' + list[y].order + ' ("' + String(list[y].text).slice(0, 60) + '").', '', 'Remove one, or make the difference clear.')); break; }
    }
    // R22 skip logic
    var names = list.map(function (it) { return it.name; });
    list.forEach(function (it, idx) {
      if (!it.relevant) return;
      var re = /\$\{([^}]+)\}/g, m;
      while ((m = re.exec(it.relevant))) {
        var at = names.indexOf(m[1]);
        if (at < 0) out.push(mk('R22', it, 'warning', 'The display condition refers to "' + m[1] + '", which is not in the questionnaire.', m[1], 'Fix the condition.'));
        else if (at > idx) out.push(mk('R22', it, 'warning', 'The display condition refers to "' + m[1] + '", which comes later.', m[1], 'Move the question or fix the condition.'));
      }
    });
    // R23 length
    var sec = list.reduce(function (s, it) { return s + (SCH.SECONDS[it.type] || 6); }, 0);
    if (sec > ctx.timeMinutes * 60) out.push(mk('R23', null, 'review', 'About ' + Math.round(sec / 60) + ' minutes to complete, above the target of ' + ctx.timeMinutes + '. Break-off rises with length.', '', 'Cut items that do not answer the objective.'));

    // Locked (validated) items: keep the flags but say the wording stays.
    var byId = {}; list.forEach(function (it) { byId[it.id] = it; });
    out.forEach(function (f) { var it = byId[f.item]; if (it && it.locked) { f.locked = true; f.fix = 'Validated scale: keep the published wording; review in the pilot.'; } });
    return out;
  }

  function seconds(items) { return (items || []).reduce(function (s, it) { return s + (SCH.SECONDS[it.type] || 6); }, 0); }

  var API = { run: run, chars: chars, rangeOf: rangeOf, readingGrade: readingGrade, polarityOf: polarityOf, TITLES: TITLES, CODES: CODES, RULE_IDS: RULE_IDS, seconds: seconds, jaccard: jaccard, tokens: tokens };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.TQRules = API;
})(this);
