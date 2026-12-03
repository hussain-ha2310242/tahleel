/* Tahleel v0.2: Data, Analysis and Report stages. Statistics run in the browser (stats.js, pool.js).
   Groq is called only to plan the analyses (it picks modules from the pool) and to write the report story. */
(function () {
  var TC = window.TC, TA = window.TA, TD = window.TD, TP = window.TP, TS = window.TS, ic = window.TI.ic, esc = TC.esc;
  var DOTS = '<span class="dots"><span></span><span></span><span></span></span>';
  var TABS = [['plan', 'Plan'], ['data', 'Data'], ['analysis', 'Analysis'], ['report', 'Report']];
  var WHY_OFF = { analysis: 'Add responses in Data first', report: 'Run at least one analysis first' };
  var MARK = '#4b4740', GRID = '#ECEAE3', MUTE = '#6B6B70', INK = '#18181B', SURF = '#FFFFFF';

  function S() { return TA.state(); }
  function sizeOf(st) { var f = (st.fields.population || []).filter(function (x) { return x.id === 'size'; })[0]; return f ? Number(f.value) || 300 : 300; }
  function ctxOf(st) { return { rows: TD.activeRows(st.data, st.excluded, st.flags), dict: st.data.columns }; }
  function done(st, k) {
    if (k === 'plan') return true;
    if (k === 'data') return !!st.data;
    if (k === 'analysis') return Object.keys(st.results || {}).length > 0;
    return !!(st.report && st.report.story);
  }
  function enabled(st, k) { return (k === 'plan' && st.kind !== 'analyse') || k === 'data' || (k === 'analysis' && !!st.data) || (k === 'report' && !!st.data && st.tasks.length > 0); }
  function dataFirst(st) { return st.kind === 'analyse'; }

  // ---------- Tabs (shown in the plan header) ----------
  TA.workTabs = function (st) {
    var list = TABS.filter(function (t) { return !(t[0] === 'plan' && dataFirst(st)); });
    return '<nav class="wtabs" aria-label="Stages">' + list.map(function (t, i) {
      var on = (st.tab || 'plan') === t[0], ok = done(st, t[0]) && t[0] !== 'plan', en = enabled(st, t[0]);
      return '<button type="button" class="wtab' + (on ? ' on' : '') + '" data-act="wtab" data-v="' + t[0] + '"' + (en ? '' : ' disabled title="' + (WHY_OFF[t[0]] || '') + '"') + (on ? ' aria-current="page"' : '') + '>' +
        '<span class="wn">' + (ok ? ic('check') : (i + 1)) + '</span>' + t[1] + '</button>';
    }).join('') + '</nav>';
  };

  // ---------- Actions ----------
  function setData(st, data) {
    st.dataGone = null;
    st.data = data; st.flags = TD.checks(data); st.excluded = {}; st.page = 0; st.upload = null;
    st.flags.forEach(function (f) { if (f.recommend === 'exclude') st.excluded[f.id] = true; });
    st.results = {}; st.report = null;
    if (!st.tasks.length) st.tasks = autoTasks(st);
    else st.tasks = st.tasks.filter(function (t) { return !TP.validate(t, st.data.columns); });
    run(st);
  }
  function autoTasks(st) {
    var dict = st.data.columns, out = [], n = 0, add = function (title, module, params) { out.push({ id: 'a' + (++n), title: title, module: module, params: params, source: 'auto' }); };
    dict.filter(function (c) { return c.kind === 'scale' && c.items.length >= 2; }).forEach(function (c) { add('How reliable is the ' + c.construct.toLowerCase() + ' scale?', 'reliability', { scale: c.id }); });
    dict.filter(function (c) { return c.kind === 'scale'; }).forEach(function (c) { add('How do respondents rate ' + c.construct.toLowerCase() + '?', 'describe', { column: c.id }); });
    var seen = {};
    dict.filter(function (c) { return c.kind === 'binary' && c.group && !seen[c.group] && (seen[c.group] = true); }).forEach(function (c) { add('Which options did respondents choose? (' + c.group + ')', 'multi_response', { question: c.group }); });
    var single = dict.filter(function (c) { return c.source === 'question' && c.kind === 'categorical'; })[0];
    if (!dict.some(function (c) { return c.kind === 'scale'; })) {
      // No scales (data first, or a plan without rating items): describe each answered question, up to ten.
      dict.filter(function (c) { return c.source === 'question' && (c.kind === 'likert' || c.kind === 'categorical' || c.kind === 'numeric'); }).slice(0, 10).forEach(function (c) {
        add(trunc(c.label, 70), 'describe', { column: c.id });
      });
      return out;
    }
    if (single) add('How did respondents answer ' + single.id + '?', 'describe', { column: single.id });
    return out;
  }
  function run(st) { st.results = st.data ? TP.runAll(st.tasks, ctxOf(st)) : {}; }

  function compactColumns(st) {
    return st.data.columns.filter(function (c) { return ['id', 'duration', 'text'].indexOf(c.kind) < 0 && c.id !== 'nationality' && c.id !== 'consent'; }).map(function (c) {
      var o = { id: c.id, kind: c.kind, label: String(c.kind === 'scale' ? c.construct + ' (scale)' : c.label).slice(0, 60) };
      if (c.levels && c.kind !== 'binary') o.levels = c.levels.slice(0, 6).concat(c.levels.length > 6 ? ['+' + (c.levels.length - 6) + ' more'] : []);
      if (c.kind === 'scale') o.items = c.items.length;
      if (c.group) o.group = c.group;
      return o;
    });
  }
  function planSummary(st) {
    var v = function (k, id) { var f = (st.fields[k] || []).filter(function (x) { return x.id === id; })[0]; return f ? (Array.isArray(f.value) ? f.value.join(', ') : f.value) : ''; };
    return { objective: st.objective, population: [v('population', 'who'), v('population', 'inst'), v('population', 'region')].filter(Boolean).join(', '), design: [v('design', 'studyType'), v('design', 'method')].filter(Boolean).join(', '), constructs: st.constructs.map(function (c) { return c.name; }) };
  }

  TA.work = {
    tab: function (t) { var st = S(); if (st && enabled(st, t)) { st.tab = t; if (t === 'report' && !st.report) st.report = templateReport(st); } },
    generate: function (seed) {
      var st = S(); if (!st) return;
      var s = seed || (st.data && st.data.source === 'synthetic' ? (st.data.seed % 9973) + 1 : 2026);
      setData(st, TD.synth(st, { seed: s, n: sizeOf(st) }));
      TA.historyPush('edit', 'Generated synthetic data (seed ' + s + ')');
    },
    upload: function (name, text) {
      var st = S(); if (!st) return;
      var parsed = TD.parseCSV(text);
      if (!parsed.headers.length || !parsed.rows.length) { st.upload = { name: name, error: 'The file has no header row or no data rows. Export the responses as a CSV with the questions in the first row.' }; return; }
      if (parsed.rows.length > 5000) parsed.rows = parsed.rows.slice(0, 5000);
      if (dataFirst(st)) {
        parsed = TD.expandMulti(parsed);
        st.upload = { name: name, parsed: parsed, infer: TD.infer(parsed) };
        return;
      }
      var dict = TD.dictionary(st);
      st.upload = { name: name, parsed: parsed, map: TD.matchColumns(parsed.headers, dict), dict: dict };
    },
    setKind: function (h, kind) {
      var st = S(); if (!st || !st.upload || !st.upload.infer) return;
      var e = st.upload.infer.filter(function (x) { return x.header === h; })[0]; if (!e) return;
      if (!e.auto) e.auto = { kind: e.kind, levels: e.levels };
      e.kind = kind;
      if (kind === e.auto.kind) e.levels = e.auto.levels;
      else if (kind === 'categorical') {
        var i = st.upload.parsed.headers.indexOf(h), seen = {};
        st.upload.parsed.rows.forEach(function (r) { var v = String(r[i] == null ? '' : r[i]).trim(); if (v) seen[v] = (seen[v] || 0) + 1; });
        e.levels = Object.keys(seen).sort(function (a, b) { return seen[b] - seen[a]; }).slice(0, 40);
      }
    },
    setMap: function (h, id) { var st = S(); if (st && st.upload && st.upload.map) st.upload.map[h] = id; },
    useUpload: function () {
      var st = S(); if (!st || !st.upload || !st.upload.parsed) return;
      if (st.upload.infer) {
        var built = TD.inferDictionary(st.upload.infer);
        if (!built.dict.some(function (c) { return c.source === 'question'; })) { st.upload.error = 'Include at least one question column.'; return; }
        st.upload.map = built.map; st.upload.dict = built.dict;
        if (st.upload.goal) { st.objective = st.upload.goal; st.name = TA.helpers.nameFrom(st.upload.goal); }
        else if (st.name === 'Survey results') st.name = TA.helpers.nameFrom(st.upload.name.replace(/\.csv$/i, '').replace(/[-_]+/g, ' '));
      }
      var mapped = Object.keys(st.upload.map).filter(function (h) { return st.upload.map[h]; }).length;
      if (!mapped) { st.upload.error = 'Match at least one column first.'; return; }
      var d = TD.fromCSV(st.upload.parsed, st.upload.map, st.upload.dict);
      d.file = st.upload.name;
      setData(st, d);
      TA.historyPush('edit', 'Uploaded ' + st.data.file + ' (' + d.rows.length + ' rows)');
    },
    cancelUpload: function () { var st = S(); if (st) st.upload = null; },
    setGoal: function (v) { var st = S(); if (st && st.upload) st.upload.goal = v; },
    exclude: function (id) { var st = S(); if (!st) return; st.excluded[id] = !st.excluded[id]; run(st); if (st.report) st.report = templateReport(st, st.report); },
    page: function (d) { var st = S(); if (!st || !st.data) return; var max = Math.floor((st.data.rows.length - 1) / 50); st.page = Math.max(0, Math.min(max, st.page + d)); },
    addTask: function (module) {
      var st = S(); if (!st || !st.data || !TP.get(module)) return;
      var m = TP.get(module), params = {};
      m.params.forEach(function (p) { var o = TP.options(st.data.columns, p); if (p.type === 'columns') params[p.key] = o.slice(0, 2).map(function (c) { return c.id; }); else if (p.type === 'choice') params[p.key] = 'auto'; else if (o.length && !p.optional) params[p.key] = o[0].id; });
      st.tasks.push({ id: 'u' + Date.now().toString(36), title: m.label, module: module, params: params, source: 'user' });
      run(st);
    },
    removeTask: function (id) { var st = S(); if (!st) return; st.tasks = st.tasks.filter(function (t) { return t.id !== id; }); delete st.results[id]; run(st); },
    moveTask: function (id, d) { var st = S(); var i = st.tasks.map(function (t) { return t.id; }).indexOf(id), j = i + d; if (i < 0 || j < 0 || j >= st.tasks.length) return; var t = st.tasks[i]; st.tasks[i] = st.tasks[j]; st.tasks[j] = t; },
    setParam: function (id, key, value) {
      var st = S(); var t = st.tasks.filter(function (x) { return x.id === id; })[0]; if (!t) return;
      var pd = TP.get(t.module).params.filter(function (p) { return p.key === key; })[0]; if (!pd) return;
      if (pd.type === 'columns') { var cur = (t.params[key] || []).slice(), ix = cur.indexOf(value); if (ix > -1) cur.splice(ix, 1); else cur.push(value); t.params[key] = cur; }
      else t.params[key] = value;
      run(st);
    },
    setModule: function (id, module) {
      var st = S(); var t = st.tasks.filter(function (x) { return x.id === id; })[0]; var m = TP.get(module); if (!t || !m) return;
      var old = t.params, params = {};
      m.params.forEach(function (p) {
        var o = TP.options(st.data.columns, p).map(function (c) { return c.id; });
        var keep = Object.keys(old).map(function (k) { return old[k]; }).filter(function (v) { return typeof v === 'string' && o.indexOf(v) > -1 && Object.keys(params).map(function (k) { return params[k]; }).indexOf(v) < 0; })[0];
        if (p.type === 'columns') params[p.key] = o.slice(0, 2); else if (p.type === 'choice') params[p.key] = 'auto'; else if (keep) params[p.key] = keep; else if (o.length && !p.optional) params[p.key] = o[0];
      });
      t.module = module; t.params = params; run(st);
    },
    toggle: function (id) { var st = S(); var t = st.tasks.filter(function (x) { return x.id === id; })[0]; if (t) t.open = !(t.open != null ? t.open : t.source !== 'auto'); },
    setTitle: function (id, v) { var st = S(); var t = st.tasks.filter(function (x) { return x.id === id; })[0]; if (t) t.title = v; },
    plan: function () {
      var st = S(); if (!st || !st.data || st.busy) return;
      st.busy = 'analysis'; st.workNote = '';
      var multi = st.data.columns.filter(function (c) { return c.group; }).map(function (c) { return c.group; }).filter(function (g, i, a) { return a.indexOf(g) === i; });
      TA.call('analysis_plan', 'analysis', { plan: planSummary(st), n: ctxOf(st).rows.length, columns: compactColumns(st), multi: multi, pool: TP.spec() }, function (r) {
        st.busy = '';
        if (!r.ok) { st.workNote = TA.friendly(r.error) + ' Add analyses yourself with +.'; return; }
        var agent = r.data.tasks.map(function (t, i) { return { id: 'g' + Date.now().toString(36) + i, title: t.title, module: t.module, params: Object.assign({ test: 'auto' }, t.params), why: t.why, source: 'agent' }; });
        agent.forEach(function (t) { var m = TP.get(t.module); if (!m.params.some(function (p) { return p.key === 'test'; })) delete t.params.test; });
        st.tasks = st.tasks.filter(function (t) { return t.source !== 'agent'; }).concat(agent);
        st.workNote = r.data.message || ('Added ' + agent.length + ' analyses.');
        run(st);
        TA.historyPush('assistant', 'Planned ' + agent.length + ' analyses');
      });
    },
    write: function () {
      var st = S(); if (!st || st.busy) return;
      var results = st.tasks.map(function (t) { var r = st.results[t.id]; if (!r || !r.ok) return null; return { id: t.id, title: t.title, test: r.test ? r.test.name : 'Descriptive', reason: r.test ? r.test.reason : '', apa: r.apa || '', effect: r.effect || null, pHolm: r.pHolm != null ? Number(r.pHolm.toPrecision(3)) : null, summary: r.summary, notes: (r.notes || []).slice(0, 2) }; }).filter(Boolean).slice(0, 14);
      if (!results.length) return;
      st.busy = 'report';
      var ctx = ctxOf(st);
      TA.call('report', 'report', { objective: st.objective, synthetic: st.data.source === 'synthetic', n: ctx.rows.length, collected: st.data.rows.length, results: results }, function (r) {
        st.busy = '';
        var base = templateReport(st, st.report);
        if (!r.ok) { base.note = TA.friendly(r.error) + ' The template text is shown; every number in it is calculated.'; st.report = base; return; }
        base.summary = r.data.summary; base.limitations = r.data.limitations || base.limitations; base.story = true; base.note = '';
        r.data.findings.forEach(function (f) { base.stories[f.id] = f.story; });
        st.report = base;
        TA.historyPush('assistant', 'Wrote the report story');
      });
    },
    setReport: function (field, id, v) { var st = S(); if (!st || !st.report) return; if (field === 'story') st.report.stories[id] = v; else st.report[field] = v; },
    download: function (kind) {
      var st = S(); if (!st || !st.data) return;
      var name = TD.slug(st.name) || 'tahleel', body, type = 'text/plain';
      if (kind === 'csv') { body = TD.toCSV(withExcluded(st), 'all'); type = 'text/csv'; name += '-data.csv'; }
      else if (kind === 'template') { body = st.data.columns.filter(function (c) { return c.source !== 'derived'; }).map(function (c) { return c.id; }).join(',') + '\n'; type = 'text/csv'; name += '-template.csv'; }
      else if (kind === 'dict') { body = JSON.stringify(st.data.columns.map(function (c) { return { id: c.id, label: c.label, kind: c.kind, levels: c.id === 'nationality' ? undefined : c.levels, construct: c.construct, items: c.items }; }), null, 2); type = 'application/json'; name += '-dictionary.json'; }
      else if (kind === 'results') { body = JSON.stringify({ plan: st.name, objective: st.objective, generated: new Date().toISOString(), tasks: st.tasks.map(function (t) { return { id: t.id, title: t.title, module: t.module, params: t.params, result: st.results[t.id] }; }) }, null, 2); type = 'application/json'; name += '-results.json'; }
      else if (kind === 'md') { body = reportMarkdown(st); type = 'text/markdown'; name += '-report.md'; }
      else return;
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([body], { type: type + ';charset=utf-8' }));
      a.download = name; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
  };
  function withExcluded(st) {
    var drop = {};
    st.flags.forEach(function (f) { if (st.excluded[f.id]) f.rows.forEach(function (i) { (drop[i] = drop[i] || []).push(f.label); }); });
    var cols = st.data.columns.concat([{ id: 'excluded', label: 'Excluded (reason)', kind: 'text', source: 'meta' }]);
    return { columns: cols, rows: st.data.rows.map(function (r, i) { return Object.assign({}, r, { excluded: drop[i] ? drop[i].join('; ') : '' }); }) };
  }

  // ---------- Report text ----------
  function templateReport(st, prev) {
    var ctx = ctxOf(st), conf = st.tasks.filter(function (t) { var r = st.results[t.id]; return r && r.ok && r.confirmatory; });
    var sig = conf.filter(function (t) { var r = st.results[t.id]; return (r.pHolm != null ? r.pHolm : r.p) < 0.05; });
    var rep = prev ? Object.assign({}, prev, { stories: Object.assign({}, prev.stories) }) : { stories: {} };
    if (!prev || !prev.story) {
      rep.summary = 'This report analyses ' + ctx.rows.length + ' responses' + (st.data.source === 'synthetic' ? ' of synthetic data' : '') + (st.objective ? ' for the objective "' + st.objective + '"' : '') + '. ' +
        (conf.length ? sig.length + ' of ' + conf.length + ' tests showed a clear result after Holm adjustment. ' : '') +
        sig.slice(0, 3).map(function (t) { return st.results[t.id].summary; }).join(' ');
      rep.limitations = (st.data.source === 'synthetic' ? 'The data are synthetic: they show how the analysis works, not what respondents think. ' : '') +
        (dataFirst(st) ? 'The analyses were chosen after the data were collected, so treat the results as exploratory. ' : '') +
        'Answers are self-reported. ' + (/cross-sectional/i.test(planSummary(st).design) ? 'A cross-sectional design shows associations, not causes. ' : '') +
        (/convenience/i.test(planSummary(st).design) ? 'Convenience sampling limits generalisation. ' : '');
    }
    st.tasks.forEach(function (t) { var r = st.results[t.id]; if (r && r.ok && !(prev && prev.story && rep.stories[t.id])) rep.stories[t.id] = r.summary; });
    return rep;
  }
  function reportMarkdown(st) {
    var rep = st.report || templateReport(st), ctx = ctxOf(st), L = [];
    L.push('# ' + st.name, '');
    if (st.objective) L.push('_' + st.objective + '_', '');
    if (st.data.source === 'synthetic') L.push('> Synthetic data (seed ' + st.data.seed + '). Results illustrate the method only.', '');
    L.push('## Summary', '', rep.summary || '', '');
    L.push('## Data and checks', '', dataText(st, ctx), '');
    L.push('## Methods', '', methodsText(st), '');
    L.push('## Findings', '');
    st.tasks.forEach(function (t, i) {
      var r = st.results[t.id]; if (!r || !r.ok) return;
      L.push('### ' + (i + 1) + '. ' + t.title, '', rep.stories[t.id] || r.summary, '');
      if (r.test) L.push('- Test: ' + r.test.name + '. ' + r.test.reason);
      if (r.apa) L.push('- Result: ' + r.apa + (r.pHolm != null ? ' (Holm-adjusted p ' + (r.pHolm < 0.001 ? '< .001' : '= ' + TP.fp(r.pHolm)) + ')' : ''));
      if (r.checks) r.checks.forEach(function (c) { L.push('- Check, ' + c.name + ': ' + (c.value || '') + ' [' + c.verdict + ']'); });
      if (r.table) { L.push('', '| ' + r.table.head.join(' | ') + ' |', '|' + r.table.head.map(function () { return ' --- '; }).join('|') + '|'); r.table.rows.forEach(function (row) { L.push('| ' + row.join(' | ') + ' |'); }); }
      L.push('');
    });
    L.push('## Limitations', '', rep.limitations || '', '', '_Generated by Tahleel. Statistics computed in the browser and validated against scipy and statsmodels._', '');
    return L.join('\n');
  }
  function dataText(st, ctx) {
    var ex = st.flags.filter(function (f) { return st.excluded[f.id]; });
    return (st.data.source === 'synthetic' ? 'Synthetic responses generated from the plan (seed ' + st.data.seed + ')' : 'Uploaded file ' + (st.data.file || '')) + ': ' + st.data.rows.length + ' responses collected. ' +
      (ex.length ? 'Excluded: ' + ex.map(function (f) { return f.label.toLowerCase() + ' (' + f.rows.length + ')'; }).join(', ') + '. ' : 'No responses were excluded. ') +
      ctx.rows.length + ' responses were analysed.';
  }
  function methodsText(st) {
    var used = {};
    st.tasks.forEach(function (t) { var r = st.results[t.id]; if (r && r.ok && r.test) used[r.test.name] = true; });
    return 'Each analysis checked its assumptions first (Shapiro-Wilk for normality, Levene for equal variances, expected counts for chi-square) and chose the test from a fixed decision table. Tests used: ' +
      (Object.keys(used).join(', ') || 'none') + '. Two-sided tests at α = .05. p values of the confirmatory tests were adjusted together with the Holm method. Effect sizes are reported with 95% confidence intervals where available. Scale scores are the mean of the scale items when at least half were answered.';
  }

  // ---------- Charts (SVG) ----------
  function trunc(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function ticks(lo, hi, n) {
    var span = hi - lo || 1, step = Math.pow(10, Math.floor(Math.log10(span / n))), err = span / n / step;
    step *= err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
    var out = []; for (var v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }
  function fmt(v) { return Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100); }
  // Horizontal bar with a 4px rounded data end, square at the baseline.
  function hbar(x0, x1, y, h) {
    var r = Math.min(4, Math.abs(x1 - x0) / 2, h / 2), dir = x1 >= x0 ? 1 : -1;
    if (Math.abs(x1 - x0) < 0.5) return '';
    return 'M' + x0 + ',' + y + 'H' + (x1 - dir * r) + 'Q' + x1 + ',' + y + ' ' + x1 + ',' + (y + r) + 'V' + (y + h - r) + 'Q' + x1 + ',' + (y + h) + ' ' + (x1 - dir * r) + ',' + (y + h) + 'H' + x0 + 'Z';
  }
  function vcol(x, w, y0, y1) {
    var r = Math.min(4, w / 2, (y0 - y1) / 2);
    if (y0 - y1 < 0.5) return '';
    return 'M' + x + ',' + y0 + 'V' + (y1 + r) + 'Q' + x + ',' + y1 + ' ' + (x + r) + ',' + y1 + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y1 + ' ' + (x + w) + ',' + (y1 + r) + 'V' + y0 + 'Z';
  }
  function svg(w, h, body, labelText) { return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(labelText || 'Chart') + '">' + body + '</svg>'; }
  function txt(x, y, s, a, cls) { return '<text x="' + x + '" y="' + y + '"' + (a ? ' text-anchor="' + a + '"' : '') + ' class="' + (cls || 'cl') + '">' + esc(s) + '</text>'; }
  function ramp(k) {
    var L = [], toHex = function (Lv) { var C = 0.012, h = 85 * Math.PI / 180, a = C * Math.cos(h), b = C * Math.sin(h); var l_ = Lv + 0.3963377774 * a + 0.2158037573 * b, m_ = Lv - 0.1055613458 * a - 0.0638541728 * b, s_ = Lv - 0.0894841775 * a - 1.2914855480 * b; var l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_; var rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]; return '#' + rgb.map(function (x) { x = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055; return Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0'); }).join(''); };
    for (var i = 0; i < k; i++) L.push(toHex(k === 1 ? 0.4 : 0.76 - i * (0.49 / (k - 1))));
    return L;
  }
  function chart(c) {
    if (!c) return '';
    var W = 560, f;
    if (c.type === 'bar') {
      var bars = c.bars.slice(0, 14), lab = Math.min(170, 12 + 6.2 * Math.max.apply(null, bars.map(function (b) { return Math.min(28, String(b.label).length); }))), x0 = lab, pw = W - lab - 52;
      var vmax = Math.max.apply(null, bars.map(function (b) { return Math.max(b.value, b.hi || 0); }).concat([c.unit === '%' ? 10 : 0.1])), vmin = Math.min(0, Math.min.apply(null, bars.map(function (b) { return b.value; })));
      if (c.unit === '%') vmax = Math.min(100, Math.ceil(vmax / 10) * 10);
      var sx = function (v) { return x0 + (v - vmin) / (vmax - vmin) * pw; }, rowH = 26, h = bars.length * rowH + 22, body = '';
      ticks(vmin, vmax, 4).forEach(function (t) { body += '<line x1="' + sx(t) + '" x2="' + sx(t) + '" y1="4" y2="' + (h - 18) + '" class="gl"/>' + txt(sx(t), h - 4, fmt(t) + (c.unit || ''), 'middle', 'ct'); });
      bars.forEach(function (b, i) {
        var y = 6 + i * rowH, base = sx(0);
        body += '<g class="mk" tabindex="0"><title>' + esc(b.label + ': ' + b.value + (c.unit || '')) + '</title>' + txt(lab - 8, y + 12, trunc(b.label, 28), 'end') +
          '<path d="' + hbar(base, sx(b.value), y + 2, 14) + '" fill="' + MARK + '"/>' +
          (b.lo != null ? '<line x1="' + sx(b.lo) + '" x2="' + sx(b.hi) + '" y1="' + (y + 9) + '" y2="' + (y + 9) + '" class="ci"/>' : '') +
          txt(Math.max(sx(b.value), b.hi != null ? sx(b.hi) : 0) + 6, y + 13, fmt(b.value) + (c.unit || ''), 'start', 'cv') + '</g>';
      });
      return svg(W, h, body, c.xLabel || 'Bar chart');
    }
    if (c.type === 'hist') {
      var bins = c.bins, H = 170, padB = 34, pl = 34, pw2 = W - pl - 10, ph = H - padB - 8, cmax = Math.max.apply(null, bins.map(function (b) { return b.count; })) || 1, slot = pw2 / bins.length, cw = Math.min(24, slot - 2), body2 = '';
      var sy = function (v) { return 8 + ph - v / cmax * ph; };
      ticks(0, cmax, 3).forEach(function (t) { body2 += '<line x1="' + pl + '" x2="' + (W - 10) + '" y1="' + sy(t) + '" y2="' + sy(t) + '" class="gl"/>' + txt(pl - 6, sy(t) + 4, fmt(t), 'end', 'ct'); });
      bins.forEach(function (b, i) { var x = pl + i * slot + (slot - cw) / 2; body2 += '<g class="mk" tabindex="0"><title>' + esc(fmt(b.x0) + '–' + fmt(b.x1) + ': ' + b.count) + '</title><path d="' + vcol(x, cw, sy(0), sy(b.count)) + '" fill="' + MARK + '"/></g>'; });
      [0, Math.floor(bins.length / 2), bins.length - 1].forEach(function (i) { body2 += txt(pl + i * slot + slot / 2, H - padB + 16, fmt((bins[i].x0 + bins[i].x1) / 2), 'middle', 'ct'); });
      if (c.xLabel) body2 += txt(pl + pw2 / 2, H - 4, trunc(c.xLabel, 70), 'middle', 'ct');
      return svg(W, H, body2, 'Distribution of ' + (c.xLabel || 'values'));
    }
    if (c.type === 'box') {
      var gs = c.groups.slice(0, 12), lab3 = Math.min(200, 12 + 6.2 * Math.max.apply(null, gs.map(function (g) { return Math.min(32, String(g.label).length + 5); }))), pw3 = W - lab3 - 20;
      var lo = Math.min.apply(null, gs.map(function (g) { return g.min; })), hi = Math.max.apply(null, gs.map(function (g) { return g.max; }));
      if (hi === lo) hi = lo + 1;
      var sx3 = function (v) { return lab3 + (v - lo) / (hi - lo) * pw3; }, rh = 28, H3 = gs.length * rh + 24, body3 = '';
      ticks(lo, hi, 5).forEach(function (t) { body3 += '<line x1="' + sx3(t) + '" x2="' + sx3(t) + '" y1="4" y2="' + (H3 - 20) + '" class="gl"/>' + txt(sx3(t), H3 - 6, fmt(t), 'middle', 'ct'); });
      gs.forEach(function (g, i) {
        var y = 6 + i * rh + 4;
        body3 += '<g class="mk" tabindex="0"><title>' + esc(g.label + ': median ' + fmt(g.med) + ', mean ' + fmt(g.mean) + ', IQR ' + fmt(g.q1) + '–' + fmt(g.q3) + ', n = ' + g.n) + '</title>' + txt(lab3 - 8, y + 12, trunc(g.label, 26) + ' (' + g.n + ')', 'end') +
          '<line x1="' + sx3(g.min) + '" x2="' + sx3(g.max) + '" y1="' + (y + 8) + '" y2="' + (y + 8) + '" class="wh"/>' +
          '<rect x="' + sx3(g.q1) + '" y="' + (y + 1) + '" width="' + Math.max(1, sx3(g.q3) - sx3(g.q1)) + '" height="14" rx="3" fill="#d6d3cb"/>' +
          '<line x1="' + sx3(g.med) + '" x2="' + sx3(g.med) + '" y1="' + (y + 1) + '" y2="' + (y + 15) + '" stroke="' + INK + '" stroke-width="2"/>' +
          '<circle cx="' + sx3(g.mean) + '" cy="' + (y + 8) + '" r="4" fill="' + MARK + '" stroke="' + SURF + '" stroke-width="2"/></g>';
      });
      return svg(W, H3, body3, (c.xLabel || 'Values') + ' by group');
    }
    if (c.type === 'scatter') {
      var pts = c.points, H4 = 240, pl4 = 40, pb = 36, pw4 = W - pl4 - 12, ph4 = H4 - pb - 10;
      var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
      var xl = Math.min.apply(null, xs), xh = Math.max.apply(null, xs), yl = Math.min.apply(null, ys), yh = Math.max.apply(null, ys);
      if (xh === xl) xh = xl + 1; if (yh === yl) yh = yl + 1;
      var sx4 = function (v) { return pl4 + (v - xl) / (xh - xl) * pw4; }, sy4 = function (v) { return 10 + ph4 - (v - yl) / (yh - yl) * ph4; }, body4 = '';
      var R = TD.rng(7);
      ticks(xl, xh, 5).forEach(function (t) { body4 += '<line x1="' + sx4(t) + '" x2="' + sx4(t) + '" y1="10" y2="' + (10 + ph4) + '" class="gl"/>' + txt(sx4(t), H4 - pb + 16, fmt(t), 'middle', 'ct'); });
      ticks(yl, yh, 4).forEach(function (t) { body4 += '<line x1="' + pl4 + '" x2="' + (W - 12) + '" y1="' + sy4(t) + '" y2="' + sy4(t) + '" class="gl"/>' + txt(pl4 - 6, sy4(t) + 4, fmt(t), 'end', 'ct'); });
      pts.forEach(function (p) { var jx = c.jitter ? (R() - 0.5) * 0.3 : 0, jy = c.jitter ? (R() - 0.5) * 0.3 : 0; body4 += '<circle cx="' + sx4(p[0] + jx).toFixed(1) + '" cy="' + sy4(p[1] + jy).toFixed(1) + '" r="3.5" fill="' + MARK + '" fill-opacity=".35"/>'; });
      if (c.line) body4 += '<line x1="' + sx4(xl) + '" y1="' + sy4(c.line[0] + c.line[1] * xl) + '" x2="' + sx4(xh) + '" y2="' + sy4(c.line[0] + c.line[1] * xh) + '" stroke="' + INK + '" stroke-width="2" stroke-linecap="round"/>';
      body4 += txt(pl4 + pw4 / 2, H4 - 4, trunc(c.xLabel || '', 60), 'middle', 'ct') + '<text class="ct" transform="translate(11 ' + (10 + ph4 / 2) + ') rotate(-90)" text-anchor="middle">' + esc(trunc(c.yLabel || '', 40)) + '</text>';
      return svg(W, H4, body4, (c.xLabel || '') + ' against ' + (c.yLabel || ''));
    }
    if (c.type === 'stacked') {
      var rows = c.rows.slice(0, 12), k = c.legend.length;
      if (k > 8) return '';
      var cols = ramp(k), lab5 = Math.min(160, 12 + 6.2 * Math.max.apply(null, rows.map(function (r) { return Math.min(24, String(r.label).length); }))), pw5 = W - lab5 - 10, rh5 = 28;
      var legend = '<div class="legend">' + c.legend.map(function (l, i) { return '<span><i style="background:' + cols[i] + '"></i>' + esc(trunc(l, 30)) + '</span>'; }).join('') + '</div>';
      var H5 = rows.length * rh5 + 6, body5 = '';
      rows.forEach(function (r, i) {
        var y = 4 + i * rh5, x = lab5;
        body5 += txt(lab5 - 8, y + 14, trunc(r.label, 24), 'end');
        r.parts.forEach(function (v, j) {
          var w = v / 100 * pw5; if (w <= 0) return;
          var gap = j < r.parts.length - 1 ? 2 : 0, ww = Math.max(0, w - gap), dark = j >= k / 2;
          body5 += '<g class="mk" tabindex="0"><title>' + esc(r.label + ', ' + c.legend[j] + ': ' + v + '%') + '</title><rect x="' + x.toFixed(1) + '" y="' + y + '" width="' + ww.toFixed(1) + '" height="20" rx="' + (j === 0 || j === r.parts.length - 1 ? 4 : 0) + '" fill="' + cols[j] + '"/>' +
            (ww > String(Math.round(v)).length * 7 + 16 ? txt(x + 6, y + 14, Math.round(v) + '%', 'start', dark ? 'cin' : 'cind') : '') + '</g>';
          x += w;
        });
      });
      return legend + svg(W, H5, body5, 'Stacked percentages');
    }
    if (c.type === 'coef') {
      var terms = c.terms.slice(0, 14), lg = !!c.log, tf = function (v) { return lg ? Math.log(Math.max(1e-3, v)) : v; };
      var lab6 = Math.min(220, 12 + 6.2 * Math.max.apply(null, terms.map(function (t) { return Math.min(34, String(t.label).length); }))), pw6 = W - lab6 - 20;
      var lo6 = Math.min(tf(c.ref), Math.min.apply(null, terms.map(function (t) { return tf(t.lo); }))), hi6 = Math.max(tf(c.ref), Math.max.apply(null, terms.map(function (t) { return tf(t.hi); })));
      if (hi6 === lo6) hi6 = lo6 + 1;
      var sx6 = function (v) { return lab6 + (tf(v) - lo6) / (hi6 - lo6) * pw6; }, rh6 = 24, H6 = terms.length * rh6 + 26, body6 = '';
      var tk = lg ? [0.25, 0.5, 1, 2, 4, 8].filter(function (v) { return tf(v) >= lo6 - 1e-9 && tf(v) <= hi6 + 1e-9; }) : ticks(lo6, hi6, 5);
      tk.forEach(function (t) { body6 += '<line x1="' + sx6(t) + '" x2="' + sx6(t) + '" y1="4" y2="' + (H6 - 20) + '" class="gl"/>' + txt(sx6(t), H6 - 6, fmt(t), 'middle', 'ct'); });
      body6 += '<line x1="' + sx6(c.ref) + '" x2="' + sx6(c.ref) + '" y1="2" y2="' + (H6 - 20) + '" stroke="' + MUTE + '" stroke-width="1"/>';
      terms.forEach(function (t, i) {
        var y = 6 + i * rh6 + 8;
        body6 += '<g class="mk" tabindex="0"><title>' + esc(t.label + ': ' + fmt(t.value) + ' [' + fmt(t.lo) + ', ' + fmt(t.hi) + ']') + '</title>' + txt(lab6 - 8, y + 4, trunc(t.label, 34), 'end') +
          '<line x1="' + sx6(t.lo) + '" x2="' + sx6(t.hi) + '" y1="' + y + '" y2="' + y + '" stroke="' + MARK + '" stroke-width="2" stroke-linecap="round"/>' +
          '<circle cx="' + sx6(t.value) + '" cy="' + y + '" r="4.5" fill="' + INK + '" stroke="' + SURF + '" stroke-width="2"/></g>';
      });
      return svg(W, H6, body6, lg ? 'Odds ratios with 95% CI' : 'Coefficients with 95% CI');
    }
    if (c.type === 'heat') {
      var n = c.labels.length, get = function (i, j) { return c.cells.filter(function (x) { return (x.i === i && x.j === j) || (x.i === j && x.j === i); })[0]; };
      return '<table class="heat"><thead><tr><th></th>' + c.labels.map(function (l) { return '<th title="' + esc(l) + '">' + esc(trunc(l, 14)) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        c.labels.map(function (l, i) { return '<tr><th title="' + esc(l) + '">' + esc(trunc(l, 22)) + '</th>' + c.labels.map(function (_, j) { if (i === j) return '<td class="dg">—</td>'; var x = get(i, j); if (!x) return '<td>–</td>'; var a = Math.min(1, Math.abs(x.v)); return '<td style="background:rgba(75,71,64,' + (a * 0.55).toFixed(2) + ');color:' + (a > 0.5 ? '#fff' : INK) + '">' + x.v.toFixed(2) + (x.sig ? '*' : '') + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
    }
    return '';
  }
  TA.chart = chart;

  // ---------- Views ----------
  TA.workView = function (st) {
    if (st.tab === 'data') return dataView(st);
    if (st.tab === 'analysis') return analysisView(st);
    if (st.tab === 'report') return reportView(st);
    return '';
  };

  function dataView(st) {
    var h = '<div class="work"><div class="wwrap">';
    if (st.upload && st.upload.parsed) return h + (st.upload.infer ? confirmView(st) : mappingView(st)) + '</div></div>';
    if (!st.data) {
      var err = st.upload && st.upload.error ? '<p class="err">' + esc(st.upload.error) + '</p>' : '';
      if (!err && st.dataGone) err = '<p class="note">Upload ' + esc(st.dataGone.file) + ' again to continue. Tahleel does not keep survey answers in the browser after the page closes; your analyses are kept.</p>';
      var fileBtn = '<label class="btn-dark filebtn">' + ic('upload') + ' Choose a CSV file<input type="file" accept=".csv,text/csv" data-role="w-file" hidden></label>';
      if (dataFirst(st)) {
        h += '<div class="whead"><h2>Your responses</h2><p class="mute">Upload the responses exported from your form tool. Tahleel reads the file in your browser, works out what each column holds, and asks you to check it.</p></div>' +
          '<div class="srcgrid two"><section class="src"><div class="srch">' + ic('upload') + '<b>Upload responses</b></div>' +
          '<p class="mute">A CSV with one row per person and the questions in the first row. Google Forms, Microsoft Forms, Kobo and ODK exports all work.</p>' +
          '<div class="row2">' + fileBtn + '</div>' + err + '</section>' +
          '<section class="src"><div class="srch">' + ic('file') + '<b>No file yet?</b></div>' +
          '<p class="mute">Try an example: 240 student responses about AI use, with the problems real exports have (missing answers, speeders, no consent).</p>' +
          '<div class="row2"><button type="button" class="btn-line" data-act="wtest">Use the example file</button>' +
          '<a class="text-btn" href="/app/samples/test-survey.csv" download>' + ic('download') + ' Download it</a></div></section></div>';
        return h + '</div></div>';
      }
      h += '<div class="whead"><h2>Responses</h2><p class="mute">When your survey has closed, export the responses as a CSV and upload them here. Tahleel matches the columns to your questions; you confirm the matches.</p></div>' +
        '<div class="srcgrid two"><section class="src"><div class="srch">' + ic('upload') + '<b>Upload responses</b></div>' +
        '<p class="mute">One row per person, questions in the first row. Exports from Google Forms, Microsoft Forms, Kobo and ODK work.</p>' +
        '<div class="row2">' + fileBtn + '<button type="button" class="text-btn" data-act="wdl" data-v="template">' + ic('download') + ' CSV template with your questions</button></div>' + err + '</section>' +
        '<section class="src"><div class="srch">' + ic('eye') + '<b>Not collecting yet?</b></div>' +
        '<p class="mute">Go back to the plan and use Export to get the form for Kobo, ODK or Google Forms. Come back here when responses are in.</p>' +
        '<div class="row2"><button type="button" class="btn-line" data-act="wtab" data-v="plan">Back to the plan</button></div></section>' +
        (TA.dev ? '<section class="src"><div class="srch">' + ic('spark') + '<b>Synthetic data (developer)</b></div><p class="mute">Answers generated from the plan, ' + sizeOf(st) + ' respondents. Not real data.</p><div class="row2"><button type="button" class="btn-line" data-act="wgen">Generate</button><button type="button" class="btn-line" data-act="wtest">Test CSV</button></div></section>' : '') +
        '</div>';
      return h + '</div></div>';
    }
    return dataStudio(st);
  }

  // Data first: each column with what Tahleel thinks it holds. The user corrects the type or leaves a column out.
  var KIND_LABEL = { likert: 'Rating scale', categorical: 'Categories', numeric: 'Number', binary: 'Tick box (one option)', text: 'Free text', id: 'Respondent ID', duration: 'Time taken', ignore: 'Leave out' };
  function confirmView(st) {
    var u = st.upload, used = u.infer.filter(function (e) { return e.kind !== 'ignore'; }).length;
    var qs = u.infer.filter(function (e) { return ['likert', 'categorical', 'numeric', 'binary'].indexOf(e.kind) > -1; }).length;
    return '<div class="whead"><h2>Check the columns</h2><p class="mute">' + esc(u.name) + ': ' + u.parsed.rows.length + ' responses, ' + u.parsed.headers.length + ' columns' + (u.parsed.expanded ? ' (tick-box questions split into one column per option)' : '') + '. ' +
      'Tahleel guessed what each column holds. Fix any wrong guess, then continue.</p></div>' +
      '<section class="card"><div class="frow goal"><span class="flab">Your question</span><input class="ctl" data-role="w-goal" value="' + esc(u.goal || st.objective || '') + '" placeholder="What do you want to find out? For example: do students who use AI more trust it more?" aria-label="What do you want to find out"></div>' +
      '<table class="maptab"><thead><tr><th>Column in your file</th><th>First answers</th><th>Holds</th></tr></thead><tbody>' +
      u.infer.map(function (e) {
        var i = e.index != null ? e.index : u.parsed.headers.indexOf(e.header);
        var sample = u.parsed.rows.slice(0, 6).map(function (r) { return r[i]; }).filter(function (v) { return v !== '' && v != null; }).slice(0, 3).join(', ');
        var kinds = ['likert', 'categorical', 'numeric', 'text', 'ignore'];
        if (e.auto && kinds.indexOf(e.auto.kind) < 0) kinds.unshift(e.auto.kind);
        if (kinds.indexOf(e.kind) < 0) kinds.unshift(e.kind);
        if (!(e.levels && e.kind === 'likert') && !(e.auto && e.auto.kind === 'likert')) kinds = kinds.filter(function (k) { return k !== 'likert'; });
        var lv = e.kind === 'likert' && e.levels ? '<div class="mute small">' + esc(e.levels.join(' · ')) + '</div>' : '';
        return '<tr class="' + (e.kind === 'ignore' ? 'off' : '') + '"><td><b>' + esc(e.header) + '</b>' + (e.meta ? '<div class="mute small">Form information, left out</div>' : e.consent && e.kind === 'categorical' ? '<div class="mute small">Consent question: people who answered No are left out</div>' : '') + '</td><td class="mute">' + esc(String(sample).slice(0, 60)) + '</td>' +
          '<td><select class="ctl" data-role="w-kind" data-h="' + esc(e.header) + '" aria-label="What this column holds">' + kinds.map(function (k) { return '<option value="' + k + '"' + (k === e.kind ? ' selected' : '') + '>' + KIND_LABEL[k] + '</option>'; }).join('') + '</select>' + lv + '</td></tr>';
      }).join('') + '</tbody></table>' + (u.error ? '<p class="err">' + esc(u.error) + '</p>' : '') +
      '<div class="wnext"><span class="mute small">' + used + ' columns used, ' + qs + ' answer columns.</span><span class="grow"></span><button type="button" class="btn-line" data-act="wcancel">Choose another file</button><button type="button" class="btn-dark" data-act="wuse">Use this data</button></div></section>';
  }

  function mappingView(st) {
    var u = st.upload, dict = u.dict.filter(function (c) { return c.source !== 'derived'; });
    var matched = Object.keys(u.map).filter(function (h) { return u.map[h]; }).length;
    return '<div class="whead"><h2>Match columns</h2><p class="mute">' + esc(u.name) + ': ' + u.parsed.rows.length + ' rows, ' + u.parsed.headers.length + ' columns. ' + matched + ' matched to your questions. Check each match; choose Ignore for columns you do not need.</p></div>' +
      '<section class="card"><table class="maptab"><thead><tr><th>Column in your file</th><th>First values</th><th>Question in your plan</th></tr></thead><tbody>' +
      u.parsed.headers.map(function (hd, i) {
        var sample = u.parsed.rows.slice(0, 3).map(function (r) { return r[i]; }).filter(function (v) { return v !== '' && v != null; }).join(', ');
        return '<tr><td><b>' + esc(hd) + '</b></td><td class="mute">' + esc(sample.slice(0, 50)) + '</td><td><select class="ctl" data-role="w-map" data-h="' + esc(hd) + '"><option value="">Ignore</option>' +
          dict.map(function (c) { return '<option value="' + c.id + '"' + (u.map[hd] === c.id ? ' selected' : '') + '>' + esc(c.id + ' · ' + (c.label.length > 50 ? c.label.slice(0, 49) + '…' : c.label)) + '</option>'; }).join('') + '</select></td></tr>';
      }).join('') + '</tbody></table>' + (u.error ? '<p class="err">' + esc(u.error) + '</p>' : '') +
      '<div class="wnext"><button type="button" class="btn-line" data-act="wcancel">Cancel</button><button type="button" class="btn-dark" data-act="wuse">Use this data</button></div></section>';
  }

  function paramControl(st, t, pd) {
    var v = t.params[pd.key], attrs = 'data-tid="' + t.id + '" data-key="' + pd.key + '"';
    if (pd.type === 'choice') return '<label class="pc"><span>' + esc(pd.label) + '</span><select class="ctl" data-role="w-param" ' + attrs + '>' + pd.options.map(function (o) { return '<option value="' + o + '"' + (o === (v || 'auto') ? ' selected' : '') + '>' + (o === 'auto' ? 'Auto (by the checks)' : esc(TESTNAME[o] || o)) + '</option>'; }).join('') + '</select></label>';
    if (pd.type === 'number') return '<label class="pc"><span>' + esc(pd.label) + '</span><input class="ctl num" type="number" step="any" data-role="w-param" ' + attrs + ' value="' + esc(v == null ? '' : v) + '" placeholder="Scale midpoint"></label>';
    var opts = TP.options(st.data.columns, pd), nameOf = function (c) { return c.kind === 'scale' ? c.construct + ' (scale)' : c.kind === 'multi' ? c.label : (c.source === 'question' ? c.id + ' · ' + c.label : c.label); };
    if (pd.type === 'columns') return '<div class="pc wide"><span>' + esc(pd.label) + '</span><div class="chips">' + opts.map(function (c) { var on = (v || []).indexOf(c.id) > -1; return '<button type="button" class="chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-act="wcol" ' + attrs + ' data-v="' + c.id + '" title="' + esc(c.label) + '">' + esc(trunc(nameOf(c), 32)) + '</button>'; }).join('') + '</div></div>';
    return '<label class="pc"><span>' + esc(pd.label) + '</span><select class="ctl" data-role="w-param" ' + attrs + '>' + (pd.optional ? '<option value="">–</option>' : '') + opts.map(function (c) { return '<option value="' + c.id + '"' + (c.id === v ? ' selected' : '') + '>' + esc(trunc(nameOf(c), 60)) + '</option>'; }).join('') + '</select></label>';
  }
  var TESTNAME = { student: 'Student t-test', welch: 'Welch t-test', mannwhitney: 'Mann-Whitney U', anova: 'One-way ANOVA', kruskal: 'Kruskal-Wallis', paired_t: 'Paired t-test', wilcoxon: 'Wilcoxon signed-rank', one_t: 'One-sample t-test', pearson: 'Pearson r', spearman: 'Spearman rho' };

  function resultView(r) {
    if (!r) return '';
    if (!r.ok) return '<div class="res bad">' + esc(r.error) + '</div>';
    var li = function (c) { return '<li class="v-' + c.verdict + '" title="' + esc(c.note || '') + '"><i></i><b>' + esc(c.name) + '</b> ' + esc(c.value || '') + (c.note ? '<span class="mute"> · ' + esc(c.note) + '</span>' : '') + '</li>'; };
    var norm = (r.checks || []).filter(function (c) { return /^Normality, /.test(c.name); }), other = (r.checks || []).filter(function (c) { return !/^Normality, /.test(c.name); });
    var chk;
    if (norm.length > 2) {
      var cnt = { pass: 0, warn: 0, fail: 0 }; norm.forEach(function (c) { cnt[c.verdict]++; });
      var worst = cnt.fail ? 'fail' : cnt.warn ? 'warn' : 'pass', failed = norm.filter(function (c) { return c.verdict === 'fail'; }).map(function (c) { return c.name.replace(/^Normality, /, ''); });
      chk = '<li class="v-' + worst + '"><i></i><b>Normality</b> ' + cnt.pass + ' of ' + norm.length + ' groups pass' + (cnt.warn ? ', ' + cnt.warn + ' mildly skewed with n ≥ 30' : '') + (cnt.fail ? ', ' + cnt.fail + ' not normal (' + esc(failed.join(', ')) + ')' : '') +
        ' <details class="cdet"><summary>Each group</summary><ul class="checks">' + norm.map(li).join('') + '</ul></details></li>' + other.map(li).join('');
    } else chk = (r.checks || []).map(li).join('');
    var stats = (r.stats || []).map(function (s) { return '<span><em>' + esc(s[0]) + '</em> ' + esc(s[1]) + '</span>'; }).join('');
    var eff = r.effect ? '<span><em>' + esc(r.effect.name) + '</em> ' + TP.f2(r.effect.value) + (r.effect.ci ? ' [' + TP.f2(r.effect.ci[0]) + ', ' + TP.f2(r.effect.ci[1]) + ']' : '') + (r.effect.size ? ' · ' + r.effect.size : '') + '</span>' : '';
    var holm = r.pHolm != null ? '<span class="holm"><em>Holm p</em> ' + TP.fp(r.pHolm) + '</span>' : '';
    var sig = r.pHolm != null ? (r.pHolm < 0.05 ? '<span class="pill sig">Clear result</span>' : '<span class="pill">No clear result</span>') : '';
    var tbl = r.table ? '<details class="tdet"><summary>Table</summary><div class="tscroll"><table class="rtab"><thead><tr>' + r.table.head.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>' + r.table.rows.map(function (row) { return '<tr>' + row.map(function (x) { return '<td>' + esc(x) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' +
      (r.post && r.post.rows.length ? '<p class="small mute">' + esc(r.postName || 'Pairwise comparisons') + '</p><table class="rtab"><thead><tr>' + r.post.head.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>' + r.post.rows.map(function (row) { return '<tr>' + row.map(function (x) { return '<td>' + esc(x) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>' : '') + '</details>' : '';
    return '<div class="res">' +
      (r.test ? '<div class="rtest"><b>' + esc(r.test.name) + '</b>' + sig + '<span class="mute"> ' + esc(r.test.reason) + '</span></div>' : '') +
      (r.override ? '<div class="warnline">' + ic('flag') + ' Test set by hand (' + esc(r.override.chosen) + '). The checks point to ' + esc(r.override.rule) + '.</div>' : '') +
      (chk ? '<ul class="checks">' + chk + '</ul>' : '') +
      (stats || eff || holm ? '<div class="stats">' + stats + eff + holm + '</div>' : '') +
      '<p class="rsum">' + esc(r.summary || '') + '</p>' +
      '<div class="cwrap">' + chart(r.chart) + '</div>' + tbl +
      ((r.notes || []).length ? '<p class="small mute">' + esc(r.notes.join(' ')) + '</p>' : '') + '</div>';
  }


  var KIND_ICON = { scale: 'layers', likert: 'sliders', numeric: 'hash', duration: 'clock', categorical: 'list', binary: 'check', multi: 'grid', text: 'type', id: 'file' };
  function verdictOf(r) {
    if (!r) return { k: 'wait', t: 'Not run' };
    if (!r.ok) return { k: 'err', t: 'Error' };
    if (r.pHolm != null) return r.pHolm < 0.05 ? { k: 'sig', t: 'Clear result' } : { k: 'ns', t: 'No clear result' };
    return { k: 'desc', t: 'Descriptive' };
  }
  function selTask(st) {
    var t = st.tasks.filter(function (x) { return x.id === st.selTask; })[0];
    if (!t && st.tasks.length) { t = st.tasks[0]; st.selTask = t.id; }
    return t;
  }
  function srcLabel(t) { return t.source === 'agent' ? 'Tahleel' : t.source === 'auto' ? 'Standard' : 'Added'; }

  function analysisView(st) {
    var ctx = ctxOf(st), pool = TP.list(), groups = {};
    pool.forEach(function (m) { (groups[m.group] = groups[m.group] || []).push(m); });
    var busy = st.busy === 'analysis';
    var t = selTask(st), idx = t ? st.tasks.indexOf(t) : -1, r = t ? st.results[t.id] : null;
    var fam = st.tasks.filter(function (x) { var rr = st.results[x.id]; return rr && rr.ok && rr.pHolm != null; }).length;
    var clear = st.tasks.filter(function (x) { return verdictOf(st.results[x.id]).k === 'sig'; }).length;

    // Left: analyses (like layers) and variables.
    var order = ['agent', 'manual', 'auto'], byS = { agent: [], manual: [], auto: [] };
    st.tasks.forEach(function (x, i) { (byS[x.source] || byS.manual).push([x, i]); });
    var list = order.filter(function (k) { return byS[k].length; }).map(function (k) {
      return '<div class="sgroup">' + (k === 'agent' ? 'Planned by Tahleel' : k === 'auto' ? 'Standard' : 'Added by you') + '<span>' + byS[k].length + '</span></div>' +
        byS[k].map(function (p) {
          var x = p[0], v = verdictOf(st.results[x.id]);
          return '<button type="button" class="sitem' + (t && x.id === t.id ? ' on' : '') + '" data-act="wsel" data-tid="' + x.id + '" title="' + esc(x.title) + '">' +
            '<i class="vd vd-' + v.k + '" title="' + v.t + '"></i><span class="sname">' + esc(x.title) + '</span><span class="snum">' + (p[1] + 1) + '</span></button>';
        }).join('');
    }).join('');
    var picker = '<label class="saddsel" title="Add an analysis">' + ic('plus') + '<select data-role="w-add" aria-label="Add an analysis"><option value="">Add</option>' +
      Object.keys(groups).map(function (g) { return '<optgroup label="' + g + '">' + groups[g].map(function (m) { return '<option value="' + m.id + '">' + esc(m.label) + '</option>'; }).join('') + '</optgroup>'; }).join('') + '</select></label>';
    var vars = st.data.columns.filter(function (c) { return c.kind !== 'id' && c.kind !== 'text'; });
    var left = '<aside class="spanel sleft"><div class="sphead"><b>Analyses</b><span class="grow"></span>' + picker + '</div>' +
      '<div class="spscroll">' + (list || '<p class="sempty">No analyses yet.</p>') + '</div>' +
      '<div class="spfoot"><button type="button" class="btn-dark sfull" data-act="wplan"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Planning ' + DOTS : ic('spark') + ' Plan with Tahleel') + '</button></div>' +
      '<details class="svars"><summary>' + ic('chevronR') + 'Variables <span>' + vars.length + '</span></summary><div class="spscroll short">' +
      vars.map(function (c) { return '<div class="svar" title="' + esc(c.label) + '">' + ic(KIND_ICON[c.kind] || 'hash') + '<span class="sname">' + esc(c.kind === 'scale' ? c.construct + ' (scale)' : c.label) + '</span><em>' + esc(c.kind) + '</em></div>'; }).join('') + '</div></details></aside>';

    // Centre: the selected analysis as the artboard.
    var canvas;
    if (!t) canvas = '<div class="sblank">' + ic('bars') + '<p>No analyses yet.</p><p class="mute small">Ask Tahleel to plan them from your objective, or add one from the pool with +.</p></div>';
    else {
      var v = verdictOf(r);
      canvas = '<div class="cvbar"><button type="button" class="icon-btn sm" data-act="wstep" data-d="-1"' + (idx <= 0 ? ' disabled' : '') + ' title="Previous (↑)" aria-label="Previous analysis">' + ic('chevronL') + '</button>' +
        '<span class="cvpos">' + (idx + 1) + ' / ' + st.tasks.length + '</span>' +
        '<button type="button" class="icon-btn sm" data-act="wstep" data-d="1"' + (idx >= st.tasks.length - 1 ? ' disabled' : '') + ' title="Next (↓)" aria-label="Next analysis">' + ic('chevronR') + '</button>' +
        '<span class="cvcrumb">' + esc(srcLabel(t)) + ' · ' + esc(TP.get(t.module).label) + '</span><span class="grow"></span>' +
        '<span class="vpill vp-' + v.k + '">' + v.t + '</span></div>' +
        '<div class="cvscroll"><article class="artboard rise">' +
        '<input class="abtitle" data-role="w-title" data-tid="' + t.id + '" value="' + esc(t.title) + '" aria-label="Research question">' +
        (t.why ? '<p class="abwhy">' + esc(t.why) + '</p>' : '') + resultView(r) + '</article></div>';
    }

    // Right: inspector for the selected analysis.
    var right = '';
    if (t) {
      var m = TP.get(t.module);
      var effect = r && r.ok && r.effect ? TP.f2(r.effect.value) + (r.effect.size ? ' · ' + r.effect.size : '') : '–';
      right = '<aside class="spanel sright"><div class="sphead"><b>Details</b></div><div class="spscroll">' +
        '<div class="isec"><div class="ilab">Method</div><select class="ctl" data-role="w-module" data-tid="' + t.id + '" aria-label="Module">' + pool.map(function (x) { return '<option value="' + x.id + '"' + (x.id === t.module ? ' selected' : '') + '>' + esc(x.label) + '</option>'; }).join('') + '</select></div>' +
        '<div class="isec"><div class="ilab">Inputs</div><div class="iparams">' + m.params.map(function (pd) { return paramControl(st, t, pd); }).join('') + '</div></div>' +
        (r && r.ok ? '<div class="isec"><div class="ilab">Result</div><dl class="idl">' +
          (r.test ? '<dt>Test</dt><dd>' + esc(r.test.name) + '</dd>' : '') +
          (r.p != null ? '<dt>p</dt><dd>' + TP.fp(r.p) + '</dd>' : '') +
          (r.pHolm != null ? '<dt>Holm p</dt><dd>' + TP.fp(r.pHolm) + '</dd>' : '') +
          (r.effect ? '<dt>Effect</dt><dd>' + esc(effect) + '</dd>' : '') +
          ((r.checks || []).length ? '<dt>Checks</dt><dd>' + r.checks.filter(function (c) { return c.verdict === 'pass'; }).length + ' of ' + r.checks.length + ' pass</dd>' : '') +
          '<dt>n</dt><dd>' + (r.n != null ? r.n : ctx.rows.length) + '</dd></dl></div>' : '') +
        '<div class="isec"><div class="ilab">Arrange</div><div class="irow">' +
        '<button type="button" class="btn-ghost sm" data-act="wmove" data-tid="' + t.id + '" data-d="-1"' + (idx === 0 ? ' disabled' : '') + '>' + ic('arrowUp') + ' Up</button>' +
        '<button type="button" class="btn-ghost sm" data-act="wmove" data-tid="' + t.id + '" data-d="1"' + (idx === st.tasks.length - 1 ? ' disabled' : '') + '>Down</button>' +
        '<span class="grow"></span><button type="button" class="btn-ghost sm danger" data-act="wdel" data-tid="' + t.id + '">' + ic('trash') + ' Remove</button></div></div>' +
        '</div></aside>';
    } else right = '<aside class="spanel sright"><div class="sphead"><b>Details</b></div><p class="sempty">Select an analysis to edit its method and inputs.</p></aside>';

    var status = '<footer class="sstatus"><span>' + ic('users') + ctx.rows.length + ' responses</span><span>' + st.tasks.length + ' analyses</span><span>' + clear + ' clear results</span>' +
      (fam ? '<span>Holm across ' + fam + ' tests</span>' : '') + (st.workNote ? '<span class="snote">' + esc(st.workNote) + '</span>' : '') +
      '<span class="grow"></span><span>' + ic('lock') + 'Computed in your browser · ' + pool.length + ' tested modules</span>' +
      '<button type="button" class="btn-dark sm" data-act="wtab" data-v="report"' + (st.tasks.length ? '' : ' disabled') + '>Report ' + ic('arrowR') + '</button></footer>';
    return '<div class="studio"><div class="sgrid">' + left + '<main class="scanvas">' + canvas + '</main>' + right + '</div>' + status + '</div>';
  }

  // ---------- Data studio: variables | grid | inspector ----------
  function colStats(st, c) {
    var vals = st.data.rows.map(function (r) { return r[c.id]; }), miss = vals.filter(function (v) { return v == null || v === ''; }).length, ok = vals.filter(function (v) { return !(v == null || v === ''); });
    var nums = ok.filter(function (v) { return typeof v === 'number'; });
    if (nums.length && nums.length === ok.length && !(c.levels && c.levels.length && c.kind !== 'likert')) {
      var mean = nums.reduce(function (a, b) { return a + b; }, 0) / nums.length;
      var sd = Math.sqrt(nums.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / Math.max(1, nums.length - 1));
      var lo = Math.min.apply(null, nums), hi = Math.max.apply(null, nums), bins = [], k = 12, w = (hi - lo) / k || 1;
      for (var i = 0; i < k; i++) bins.push(0);
      nums.forEach(function (v) { bins[Math.min(k - 1, Math.floor((v - lo) / w))]++; });
      return { n: ok.length, miss: miss, num: true, mean: mean, sd: sd, lo: lo, hi: hi, bins: bins };
    }
    var cnt = {}; ok.forEach(function (v) { var lv = c.levels && typeof v === 'number' ? c.levels[c.kind === 'binary' ? v : v - 1] : null, key = lv != null ? lv : String(v); cnt[key] = (cnt[key] || 0) + 1; });
    var top = Object.keys(cnt).map(function (k2) { return [k2, cnt[k2]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);
    return { n: ok.length, miss: miss, num: false, top: top };
  }
  function colInspector(st, c) {
    if (!c) return '<p class="sempty">Click a column header or a variable to see its summary.</p>';
    var s = colStats(st, c), max;
    var body = '<div class="isec"><div class="ilab">Variable</div><div class="ivname">' + esc(c.id) + '</div><p class="small">' + esc(c.label) + '</p>' +
      '<dl class="idl"><dt>Kind</dt><dd>' + esc(c.kind) + '</dd><dt>Answered</dt><dd>' + s.n + '</dd><dt>Missing</dt><dd>' + s.miss + (s.miss ? ' (' + Math.round(100 * s.miss / (s.n + s.miss)) + '%)' : '') + '</dd>' +
      (s.num ? '<dt>Mean</dt><dd>' + s.mean.toFixed(2) + '</dd><dt>SD</dt><dd>' + s.sd.toFixed(2) + '</dd><dt>Range</dt><dd>' + (Math.round(s.lo * 100) / 100) + ' – ' + (Math.round(s.hi * 100) / 100) + '</dd>' : '') + '</dl></div>';
    if (s.num) { max = Math.max.apply(null, s.bins) || 1; body += '<div class="isec"><div class="ilab">Distribution</div><div class="hist">' + s.bins.map(function (b) { return '<i style="height:' + Math.max(2, Math.round(56 * b / max)) + 'px" title="' + b + '"></i>'; }).join('') + '</div></div>'; }
    else if (s.top.length) { max = s.top[0][1]; body += '<div class="isec"><div class="ilab">Answers</div>' + s.top.map(function (x) { return '<div class="hbar"><span title="' + esc(x[0]) + '">' + esc(trunc(x[0], 26)) + '</span><i><b style="width:' + Math.round(100 * x[1] / max) + '%"></b></i><em>' + x[1] + '</em></div>'; }).join('') + '</div>'; }
    return body;
  }
  function dataStudio(st) {
    var d = st.data, act = TD.activeRows(d, st.excluded, st.flags).length;
    var cols = d.columns.filter(function (c) { return c.kind !== 'text'; });
    var sel = cols.filter(function (c) { return c.id === st.selCol; })[0];
    var start = st.page * 50, rows = d.rows.slice(start, start + 50);
    var drop = {}; st.flags.forEach(function (f) { if (st.excluded[f.id]) f.rows.forEach(function (i) { drop[i] = f.label; }); });
    var cell = function (c, v) { var on = sel && c.id === sel.id ? ' selc' : ''; if (v == null || v === '') return '<td class="na' + on + '">·</td>'; if (typeof v === 'number') return '<td class="n' + on + '">' + (Math.round(v * 100) / 100) + '</td>'; return '<td' + (on ? ' class="selc"' : '') + '>' + esc(String(v).length > 18 ? String(v).slice(0, 17) + '…' : v) + '</td>'; };

    var toolbar = '<div class="cvbar">' + (d.source === 'synthetic' ? '<span class="vpill vp-desc">' + ic('spark') + ' Synthetic · seed ' + d.seed + '</span>' : '<span class="vpill vp-desc">' + ic('upload') + ' Uploaded</span>') +
      '<span class="cvcrumb">Rows ' + (start + 1) + '–' + (start + rows.length) + ' of ' + d.rows.length + '</span>' +
      '<button type="button" class="icon-btn sm" data-act="wpage" data-d="-1"' + (st.page === 0 ? ' disabled' : '') + ' aria-label="Previous rows">' + ic('chevronL') + '</button>' +
      '<button type="button" class="icon-btn sm" data-act="wpage" data-d="1"' + (start + 50 >= d.rows.length ? ' disabled' : '') + ' aria-label="Next rows">' + ic('chevronR') + '</button>' +
      '<span class="grow"></span>' +
      (TA.dev && !dataFirst(st) ? '<button type="button" class="btn-ghost sm" data-act="wgen" title="Synthetic data (developer)">' + ic('spark') + ' Synthetic</button>' : '') +
      '<label class="btn-ghost sm filebtn" title="Replace the data with another file">' + ic('upload') + ' Replace file<input type="file" accept=".csv,text/csv" data-role="w-file" hidden></label>' +
      '<button type="button" class="btn-ghost sm" data-act="wdl" data-v="csv" title="Download the data with a column saying which rows were left out and why">' + ic('download') + ' Data</button>' +
      '<button type="button" class="btn-ghost sm" data-act="wdl" data-v="dict" title="Download the list of variables (codebook)">' + ic('download') + ' Codebook</button></div>';
    var grid = '<div class="gridwrap"><table class="sgridt"><thead><tr><th class="rn">#</th>' + cols.map(function (c) {
      return '<th class="' + (sel && c.id === sel.id ? 'selc' : '') + '"><button type="button" data-act="wselcol" data-v="' + c.id + '" title="' + esc(c.label) + '">' + ic(KIND_ICON[c.kind] || 'hash') + '<span>' + esc(c.id) + '</span></button></th>';
    }).join('') + '</tr></thead><tbody>' + rows.map(function (r, i) {
      var ix = start + i;
      return '<tr' + (drop[ix] ? ' class="out" title="Left out: ' + esc(drop[ix]) + '"' : '') + '><td class="rn">' + (ix + 1) + '</td>' + cols.map(function (c) { return cell(c, r[c.id]); }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';

    var left = '<aside class="spanel sleft"><div class="sphead"><b>Variables</b><span class="grow"></span><span class="mute small">' + cols.length + '</span></div><div class="spscroll">' +
      cols.map(function (c) { return '<button type="button" class="sitem' + (sel && c.id === sel.id ? ' on' : '') + '" data-act="wselcol" data-v="' + c.id + '" title="' + esc(c.label) + '">' + ic(KIND_ICON[c.kind] || 'hash') + '<span class="sname">' + esc(c.kind === 'scale' ? c.construct + ' (scale)' : c.label) + '</span><em>' + esc(c.kind) + '</em></button>'; }).join('') + '</div></aside>';
    var checks = '<div class="isec"><div class="ilab">Checks <span class="mute">· never deleted, only left out</span></div>' + (st.flags.length ? st.flags.map(function (f) {
      var on = !!st.excluded[f.id];
      return '<div class="ichk"><div><b>' + esc(f.label) + '</b> <span class="cnt">' + f.rows.length + '</span><p class="mute small">' + esc(f.detail) + '</p></div>' +
        '<button type="button" class="switch' + (on ? ' on' : '') + '" data-act="wexc" data-v="' + f.id + '" role="switch" aria-checked="' + on + '" aria-label="Leave out: ' + esc(f.label) + '" title="' + (on ? 'Left out' : 'Kept') + '"><span></span></button></div>';
    }).join('') : '<p class="mute small">No problems found.</p>') + '</div>';
    var right = '<aside class="spanel sright"><div class="sphead"><b>Details</b></div><div class="spscroll">' + colInspector(st, sel) + checks + '</div></aside>';
    var status = '<footer class="sstatus"><span>' + ic('users') + d.rows.length + ' responses</span><span>' + act + ' analysed</span><span>' + d.columns.filter(function (c) { return c.source !== 'derived' && c.source !== 'meta'; }).length + ' columns</span><span>' + d.columns.filter(function (c) { return c.kind === 'scale'; }).length + ' scale scores</span>' +
      (d.source === 'synthetic' ? '<span class="snote">Synthetic data shows how the analysis works, not what respondents think.</span>' : '') +
      '<span class="grow"></span><button type="button" class="btn-dark sm" data-act="wtab" data-v="analysis">Analysis ' + ic('arrowR') + '</button></footer>';
    return '<div class="studio"><div class="sgrid">' + left + '<main class="scanvas">' + toolbar + grid + '</main>' + right + '</div>' + status + '</div>';
  }

  function reportView(st) {
    var rep = st.report || templateReport(st), ctx = ctxOf(st), busy = st.busy === 'report';
    var ordered = st.tasks.filter(function (t) { var r = st.results[t.id]; return r && r.ok && r.confirmatory; }).concat(st.tasks.filter(function (t) { var r = st.results[t.id]; return r && r.ok && !r.confirmatory; }));
    var findings = ordered.map(function (t, i) {
      var r = st.results[t.id]; if (!r || !r.ok) return '';
      return '<article class="finding"><h4><span class="qn">' + (i + 1) + '</span>' + esc(t.title) + '</h4>' +
        '<textarea class="ctl story" rows="1" data-role="w-report" data-field="story" data-tid="' + t.id + '" aria-label="Finding ' + (i + 1) + '">' + esc(rep.stories[t.id] || r.summary) + '</textarea>' +
        (r.apa ? '<p class="apa">' + esc(r.test ? r.test.name + ': ' : '') + esc(r.apa) + (r.pHolm != null ? ', Holm p ' + esc(TP.fp(r.pHolm)) : '') + '</p>' : '') +
        '<div class="cwrap">' + chart(r.chart) + '</div></article>';
    }).join('');
    return '<div class="work"><div class="wwrap report"><div class="whead"><h2>Report</h2><div class="wact">' +
      '<button type="button" class="btn-dark" data-act="wwrite"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Writing ' + DOTS : ic('spark') + (rep.story ? ' Rewrite with Tahleel' : ' Write the story with Tahleel')) + '</button>' +
      '<button type="button" class="btn-ghost" data-act="wdl" data-v="md">' + ic('download') + ' Report (.md)</button>' +
      '<button type="button" class="btn-ghost" data-act="wdl" data-v="results">' + ic('download') + ' Results (.json)</button>' +
      '<button type="button" class="btn-ghost" data-act="wdl" data-v="csv">' + ic('download') + ' Data (.csv)</button></div></div>' +
      (st.data.source === 'synthetic' ? '<div class="banner">' + ic('spark') + ' Synthetic data. Use this report to see the method, not as findings.</div>' : '') +
      (rep.note ? '<p class="note">' + esc(rep.note) + '</p>' : '') +
      '<p class="small mute">Every number comes from the computed results. Tahleel writes the words only, and any number it writes is checked against the results. Edit any text.</p>' +
      '<section class="rsec"><h3>Summary</h3><textarea class="ctl story" rows="1" data-role="w-report" data-field="summary" aria-label="Summary">' + esc(rep.summary || '') + '</textarea></section>' +
      '<section class="rsec"><h3>Data and checks</h3><p>' + esc(dataText(st, ctx)) + '</p></section>' +
      '<section class="rsec"><h3>Methods</h3><p>' + esc(methodsText(st)) + '</p></section>' +
      '<section class="rsec"><h3>Findings</h3>' + findings + '</section>' +
      '<section class="rsec"><h3>Limitations</h3><textarea class="ctl story" rows="1" data-role="w-report" data-field="limitations" aria-label="Limitations">' + esc(rep.limitations || '') + '</textarea></section>' +
      '</div></div>';
  }

  // ---------- Events (called from app-main.js) ----------
  TA.workClick = function (a, d) {
    var W = TA.work;
    switch (a) {
      case 'wtab': W.tab(d.v); return true;
      case 'wgen': W.generate(); return true;
      case 'wexc': W.exclude(d.v); return true;
      case 'wpage': W.page(Number(d.d)); return true;
      case 'wuse': W.useUpload(); return true;
      case 'wcancel': W.cancelUpload(); return true;
      case 'wdel': W.removeTask(d.tid); return true;
      case 'wmove': W.moveTask(d.tid, Number(d.d)); return true;
      case 'wcol': W.setParam(d.tid, d.key, d.v); return true;
      case 'wplan': W.plan(); return true;
      case 'wopen': W.toggle(d.tid); return true;
      case 'wwrite': W.write(); return true;
      case 'wdl': W.download(d.v); return false;
      case 'wtest': {
        var st1 = S();
        fetch('/app/samples/test-survey.csv').then(function (r) { if (!r.ok) throw new Error(); return r.text(); })
          .then(function (txt) { if (S() === st1) { W.upload('test-survey.csv', txt); TA.render(); } })
          .catch(function () { st1.upload = { name: 'test-survey.csv', error: 'The test survey file could not be loaded.' }; TA.render(); });
        return false;
      }
      case 'wsel': S().selTask = d.tid; return true;
      case 'wselcol': S().selCol = S().selCol === d.v ? null : d.v; return true;
      case 'wstep': { var st0 = S(), ids = st0.tasks.map(function (x) { return x.id; }), at = ids.indexOf(st0.selTask); if (at < 0) at = 0; var nx = ids[Math.max(0, Math.min(ids.length - 1, at + Number(d.d)))]; if (nx) st0.selTask = nx; return true; }
    }
    return false;
  };
  // Returns true when the change needs a re-render.
  // Arrow keys move between analyses, like layers in an editor (not while typing).
  document.addEventListener('keydown', function (e) {
    var st = S(), tg = e.target;
    if (!st || st.tab !== 'analysis' || !st.tasks || !st.tasks.length) return;
    if (tg && (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable)) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'j' && e.key !== 'k') return;
    e.preventDefault();
    TA.workClick('wstep', { d: e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1 });
    TA.render();
    var on = document.querySelector('.sitem.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  });
  TA.workInput = function (type, t) {
    var d = t.dataset, W = TA.work;
    if (d.role === 'w-title') { W.setTitle(d.tid, t.value); return false; }
    if (d.role === 'w-report') { W.setReport(d.field, d.tid, t.value); return false; }
    if (d.role === 'w-goal') { W.setGoal(t.value); return false; }
    if (type !== 'change') return false;
    if (d.role === 'w-param') { W.setParam(d.tid, d.key, t.type === 'number' ? (t.value === '' ? '' : Number(t.value)) : t.value); return true; }
    if (d.role === 'w-module') { W.setModule(d.tid, t.value); return true; }
    if (d.role === 'w-add') { if (t.value) { W.addTask(t.value); var sa = S(); if (sa.tasks.length) sa.selTask = sa.tasks[sa.tasks.length - 1].id; } return true; }
    if (d.role === 'w-map') { W.setMap(d.h, t.value); return true; }
    if (d.role === 'w-kind') { W.setKind(d.h, t.value); return true; }
    if (d.role === 'w-file') {
      var f = t.files && t.files[0]; if (!f) return false;
      if (f.size > 20 * 1024 * 1024) { S().upload = { name: f.name, error: 'The file is larger than 20 MB.' }; return true; }
      var fr = new FileReader();
      fr.onload = function () { W.upload(f.name, String(fr.result)); TA.render(); };
      fr.readAsText(f);
      return false;
    }
    return false;
  };
})();
