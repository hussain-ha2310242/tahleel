/* Tahleel questionnaire review: combine rule and AI flags, check rewrites, apply them, and export.
   AI flags count only when the same item and QAS code appear in enough repeated runs (2 of 3 by default),
   because a single model run varies. A rewrite is re-checked by the rules before the user sees it. */
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var SCH = node ? require('./q-schema.js') : root.TQSchema;
  var R = node ? require('./q-rules.js') : root.TQRules;
  var P = node ? require('./q-parse.js') : root.TQParse;

  // runs: array (one per run) of arrays of { item, code, span, reason, pass, stage }.
  function agreement(runs, minAgree) {
    var n = runs.length, need = minAgree || (n >= 3 ? 2 : 1), seen = {};
    runs.forEach(function (list, r) {
      (list || []).forEach(function (f) {
        var key = f.item + '|' + f.code + '|' + (f.pass || 'appraise');
        var e = seen[key] || (seen[key] = { item: f.item, code: f.code, pass: f.pass || 'appraise', stage: f.stage || '', runs: {}, reasons: [], spans: [] });
        e.runs[r] = 1;
        if (e.reasons.length < 3) e.reasons.push(f.reason);
        if (f.span && e.spans.indexOf(f.span) < 0) e.spans.push(f.span);
      });
    });
    return Object.keys(seen).map(function (k) { var e = seen[k]; e.agree = Object.keys(e.runs).length; return e; })
      .filter(function (e) { return e.agree >= need; })
      .map(function (e) {
        return {
          id: 'AI:' + e.pass + ':' + e.item + ':' + e.code, source: 'ai', pass: e.pass, stage: e.stage, item: e.item, code: e.code,
          severity: 'review', title: SCH.QAS[e.code] || 'Problem', message: e.reasons[0], span: e.spans[0] || '', agree: e.agree, runs: n, fix: ''
        };
      });
  }

  // Rule and AI flags on the same item and the same QAS step become one flag marked "Rule + AI".
  function merge(ruleFlags, aiFlags, items) {
    var out = ruleFlags.map(function (f) { return Object.assign({}, f); });
    (aiFlags || []).forEach(function (a) {
      var hit = out.filter(function (f) { return f.source !== 'ai' && f.item === a.item && SCH.stepOf(f.code) === SCH.stepOf(a.code); })[0];
      if (hit) { hit.source = 'both'; hit.agree = Math.max(hit.agree || 0, a.agree); hit.runs = a.runs; hit.aiMessage = hit.aiMessage || a.message; }
      else {
        var dup = out.filter(function (f) { return f.source === 'ai' && f.item === a.item && f.code === a.code; })[0];
        if (dup) { dup.agree = Math.max(dup.agree, a.agree); if (a.pass !== dup.pass) dup.pass = 'both passes'; }
        else out.push(Object.assign({}, a));
      }
    });
    var order = {}; (items || []).forEach(function (it, i) { order[it.id] = i; });
    var sev = { warning: 0, review: 1 }, src = { both: 0, rule: 1, ai: 2 };
    out.sort(function (a, b) {
      var oa = a.item == null ? -1 : (order[a.item] != null ? order[a.item] : 999), ob = b.item == null ? -1 : (order[b.item] != null ? order[b.item] : 999);
      return oa - ob || sev[a.severity] - sev[b.severity] || src[a.source] - src[b.source];
    });
    return out;
  }

  function summary(flags, items) {
    var bySteps = {}, sev = { warning: 0, review: 0 }, src = { rule: 0, ai: 0, both: 0 };
    flags.forEach(function (f) { var s = SCH.stepOf(f.code); bySteps[s] = (bySteps[s] || 0) + 1; sev[f.severity]++; src[f.source]++; });
    var flagged = {}; flags.forEach(function (f) { if (f.item) flagged[f.item] = 1; });
    return { items: items.length, flagged: Object.keys(flagged).length, flags: flags.length, bySteps: bySteps, severity: sev, source: src, seconds: R.seconds(items), locked: items.filter(function (i) { return i.locked; }).length };
  }

  // ---------- rewrites ----------
  // rw: { text, options?, split?: [{ text, options? }] }. Returns a new items array; the original item is kept on .original.
  function applyRewrite(items, itemId, rw) {
    var out = [], seq = 0;
    items.forEach(function (it) {
      if (it.id !== itemId) { out.push(it); return; }
      var parts = rw.split && rw.split.length ? rw.split : [{ text: rw.text, options: rw.options }];
      parts.forEach(function (p, i) {
        var opts = p.options && p.options.length ? p.options.slice() : it.options.slice();
        var nu = Object.assign({}, it, {
          id: parts.length > 1 ? it.id + '_' + (++seq) : it.id, text: P.clean(p.text), options: opts,
          values: p.options && p.options.length ? [] : it.values.slice(), scale: p.options && p.options.length ? null : it.scale,
          original: it.original || { text: it.text, options: it.options.slice() }, rewritten: true,
          name: parts.length > 1 ? it.name + '_' + String.fromCharCode(97 + i) : it.name
        });
        nu.type = p.type && SCH.TYPES.indexOf(p.type) > -1 ? p.type : (p.options && p.options.length ? P.inferType(Object.assign({}, nu, { scale: null })) : it.type);
        out.push(nu);
      });
    });
    out.forEach(function (it, i) { it.order = i + 1; });
    return out;
  }

  // Re-runs the rules with the rewrite in place. cleared: whether the rule that raised the flag is gone
  // (null for AI-only flags, which code cannot re-check). added: warnings the rewrite introduced.
  function recheck(items, itemId, rw, flag, ctx) {
    var before = R.run(items, ctx).filter(function (f) { return f.item === itemId; });
    var next = applyRewrite(items, itemId, rw);
    var ids = next.filter(function (it) { return it.id === itemId || it.id.indexOf(itemId + '_') === 0; }).map(function (it) { return it.id; });
    var after = R.run(next, ctx).filter(function (f) { return ids.indexOf(f.item) > -1; });
    var beforeRules = before.map(function (f) { return f.rule; });
    var cleared = flag && flag.rule ? !after.some(function (f) { return f.rule === flag.rule; }) : null;
    var added = after.filter(function (f) { return f.severity === 'warning' && beforeRules.indexOf(f.rule) < 0; });
    var remaining = after.filter(function (f) { return beforeRules.indexOf(f.rule) > -1; });
    return { cleared: cleared, added: added, remaining: remaining, items: next };
  }

  // ---------- hand-off and export ----------
  function planType(it) { return SCH.TO_PLAN_TYPE[it.type] || it.type; }
  function planOptions(it) {
    if (it.scale) { var o = []; for (var v = it.scale.min; v <= it.scale.max; v++) o.push(String(v) + (v === it.scale.min && it.scale.low ? ' ' + it.scale.low : v === it.scale.max && it.scale.high ? ' ' + it.scale.high : '')); return o; }
    return it.options.slice();
  }
  // Sections become constructs in the planner.
  function toConstructs(items, sourceName) {
    var secs = [], by = {};
    items.forEach(function (it) {
      var s = it.section || 'Questions';
      if (!by[s]) {
        var name = s === s.toUpperCase() && /[A-Z]/.test(s) ? (s.charAt(0) + s.slice(1).toLowerCase()).replace(/\b(ai|qar|who|phq|gad)\b/g, function (m) { return m.toUpperCase(); }) : s;
        by[s] = { name: name, description: 'Imported from ' + (sourceName || 'an uploaded questionnaire') + '.', questions: [] };
        secs.push(by[s]);
      }
      by[s].questions.push({ text: it.text, responseType: planType(it), options: planOptions(it), locked: it.locked });
    });
    return secs;
  }

  function slug(s, used) {
    var b = String(s || 'q').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'q';
    if (/^\d/.test(b)) b = 'q_' + b;
    var n = b, i = 2; while (used[n]) n = b + '_' + i++;
    used[n] = 1; return n;
  }
  function toXlsForm(items, title) {
    var ar = items.some(function (it) { return it.text_ar; });
    var head = ['type', 'name', 'label'].concat(ar ? ['label::Arabic (ar)'] : []).concat(['hint', 'required', 'relevant']);
    var survey = [head], choices = [['list_name', 'name', 'label'].concat(ar ? ['label::Arabic (ar)'] : [])];
    var lists = {}, usedNames = {}, usedLists = {}, section = null;
    function listFor(it) {
      var opts = planOptions(it);
      if (it.type === 'rating0_10' && !opts.length) for (var v = 0; v <= 10; v++) opts.push(String(v));
      if (it.type === 'yesno' && !opts.length) opts = ['Yes', 'No'];
      var key = opts.join('\u0001');
      if (lists[key]) return lists[key];
      var name = slug(it._battery || (opts.length <= 3 ? opts.join('_') : it.name + '_opts'), usedLists);
      lists[key] = name;
      opts.forEach(function (o, i) {
        var val = it.values && it.values[i] && /^[A-Za-z0-9_\-.]+$/.test(it.values[i]) ? it.values[i] : String(i + 1);
        choices.push([name, val, o].concat(ar ? [it.options_ar && it.options_ar[i] || ''] : []));
      });
      return name;
    }
    items.forEach(function (it) {
      if ((it.section || '') !== section) {
        if (section) survey.push(['end_group', '', ''].concat(ar ? [''] : []).concat(['', '', '']));
        section = it.section || '';
        if (section) survey.push(['begin_group', slug(section, usedNames), section].concat(ar ? [''] : []).concat(['', '', '']));
      }
      var t = it.type, type;
      if (t === 'numeric') type = 'integer';
      else if (t === 'open') type = 'text';
      else if (t === 'date') type = 'date';
      else if (t === 'multi') type = 'select_multiple ' + listFor(it);
      else type = 'select_one ' + listFor(it);
      survey.push([type, it.name && !usedNames[it.name] && /^[A-Za-z_][A-Za-z0-9_]*$/.test(it.name) ? (usedNames[it.name] = 1, it.name) : slug(it.name || 'q' + it.order, usedNames), it.text]
        .concat(ar ? [it.text_ar || ''] : []).concat([it.instruction || '', it.required ? 'yes' : '', it.relevant || '']));
    });
    if (section) survey.push(['end_group', '', ''].concat(ar ? [''] : []).concat(['', '', '']));
    var settings = [['form_title', 'form_id', 'version', 'default_language'], [title || 'Revised questionnaire', slug(title || 'tahleel_form', {}), new Date().toISOString().slice(0, 10).replace(/-/g, ''), 'English (en)']];
    return [{ name: 'survey', rows: survey }, { name: 'choices', rows: choices }, { name: 'settings', rows: settings }];
  }
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function toCsv(items) {
    var rows = [P.CSV_COLS];
    items.forEach(function (it) { rows.push([it.section, it.name, it.text, it.text_ar, it.type, planOptions(it).join('|'), (it.options_ar || []).join('|'), it._battery || '', it.locked ? 'yes' : '']); });
    return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n') + '\n';
  }

  var API = { agreement: agreement, merge: merge, summary: summary, applyRewrite: applyRewrite, recheck: recheck, toConstructs: toConstructs, toXlsForm: toXlsForm, toCsv: toCsv, planType: planType, planOptions: planOptions };
  if (node) module.exports = API;
  else root.TQMerge = API;
})(this);
