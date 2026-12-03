/* Tahleel questionnaire review (v0.4): Upload -> Structure -> Context -> Review -> Improve.
   Rules run in the browser first. Groq adds two appraisal passes (QAS-99 expert review and a simulated
   cognitive interview), each repeated; a flag counts when 2 of 3 runs agree. Rewrites are suggestions:
   the rules re-check each one and nothing changes until the user accepts it. Every AI call and decision
   is written to the review log, which goes into the report. */
(function () {
  var TA = window.TA, TC = window.TC, esc = TC.esc, ic = window.TI.ic;
  var SCH = window.TQSchema, P = window.TQParse, O = window.TQOffice, R = window.TQRules, M = window.TQMerge, SM = window.TQSample;
  var STEPS = [['upload', 'Upload'], ['structure', 'Structure'], ['context', 'About'], ['review', 'Review'], ['improve', 'Improve']];
  var DOTS = '<span class="dots"><span></span><span></span><span></span></span>';
  var CONCURRENCY = 3;

  function rv() { var S = TA.state(); return S && S.kind === 'review' ? S.review : null; }
  function render() { if (TA.render) TA.render(); }
  function now() { return new Date().toISOString().replace('T', ' ').slice(0, 19); }
  function log(R0, kind, detail) { R0.log.push({ t: now(), kind: kind, detail: detail }); }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  function fresh() {
    return {
      step: 'upload', source: null, items: [], meta: {}, parseNote: '', error: '', paste: '',
      aiStructure: { status: '', items: null, note: '' },
      ctx: { objective: '', population: '', readLevel: 'general', mode: 'self', timeMinutes: SCH.DEFAULTS.timeMinutes, runs: 3, cognitive: true },
      ruleFlags: [], aiFlags: [], flags: [], ai: { status: 'idle', done: 0, total: 0, errors: [], dropped: 0 },
      decisions: {}, filter: 'all', rewrites: {}, log: [], baseline: [], openItem: null
    };
  }

  // ---------- Groq ----------
  function api(body, timeoutMs) {
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 45000);
    return fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'Unreadable reply.' }; }); })
      .catch(function (e) { return { ok: false, error: e && e.name === 'AbortError' ? 'The request timed out.' : 'The AI service is not reachable.' }; })
      .then(function (j) { clearTimeout(timer); return j; });
  }
  // One retry after a rate-limit message, waiting as long as Groq asks (capped).
  function apiRetry(body) {
    return api(body).then(function (r) {
      if (r.ok || !/rate limit/i.test(r.error || '')) return r;
      var wait = Number((/(\d+) seconds/.exec(r.error) || [])[1] || 6);
      return new Promise(function (res) { setTimeout(res, Math.min(20, wait) * 1000); }).then(function () { return api(body); });
    });
  }
  // Runs task functions (each returns a promise) with a small concurrency limit.
  function pool(tasks, n, onEach) {
    var i = 0, active = 0;
    return new Promise(function (resolve) {
      function next() {
        if (i >= tasks.length && active === 0) return resolve();
        while (active < n && i < tasks.length) {
          var t = tasks[i++]; active++;
          t().then(function () { active--; if (onEach) onEach(); next(); });
        }
      }
      next();
    });
  }
  function slim(it) { return { id: it.id, text: it.text, options: it.scale ? [String(it.scale.min) + ' ' + it.scale.low, String(it.scale.max) + ' ' + it.scale.high] : it.options, type: it.type, instruction: it.instruction, section: it.section }; }
  function context(R0) { return { objective: R0.ctx.objective, population: R0.ctx.population, mode: R0.ctx.mode === 'interview' ? 'interviewer reads the questions' : 'self-completed', readLevel: R0.ctx.readLevel }; }

  // ---------- loading ----------
  function setItems(R0, parsed, source) {
    R0.items = parsed.items;
    R0.meta = parsed.meta || {};
    R0.source = source;
    R0.error = '';
    R0.step = 'structure';
    R0.baseline = TC.clone(parsed.items);
    var locked = parsed.items.filter(function (i) { return i.locked; }).length;
    R0.parseNote = plural(parsed.items.length, 'item') + ' found by the ' + ({ text: 'text reader', csv: 'CSV reader', xlsform: 'XLSForm reader' }[R0.meta.parser] || 'reader') + '.' +
      (locked ? ' ' + plural(locked, 'item') + ' from a validated scale are locked.' : '') + ' Check the list, fix anything that was split wrongly, then confirm.';
    log(R0, 'upload', source.name + ' (' + source.kind + '): ' + plural(parsed.items.length, 'item'));
    var S = TA.state();
    if (S) { S.name = TA.helpers.shorten('Review: ' + source.name.replace(/\.[a-z]+$/i, ''), 36); }
    if (!R0.ctx.objective && R0.meta.preamble) R0.ctx.objective = R0.meta.preamble.slice(0, 200);
    if ((source.kind === 'text' || source.kind === 'docx') && source.text && parsed.items.length) aiStructure(TA.state());
  }

  // AI structure: the text is sent in chunks; Groq may only segment it. Shown as an alternative, never applied silently.
  function aiStructure(S) {
    var R0 = S.review, parts = P.chunks(R0.source.text);
    R0.aiStructure = { status: 'running', items: null, note: '' };
    var got = [], failed = 0;
    var tasks = parts.map(function (chunk, ci) {
      return function () {
        return apiRetry({ instruction: 'q_structure', target: 'q_parse', objective: R0.ctx.objective || '', state: { source: chunk } }).then(function (r) {
          log(R0, 'AI structure ' + (ci + 1) + '/' + parts.length, r.ok ? plural(r.data.items.length, 'item') + ', wording checked word for word' : 'not used: ' + r.error);
          if (r.ok) got[ci] = r.data.items; else failed++;
        });
      };
    });
    pool(tasks, 2).then(function () {
      if (failed) { R0.aiStructure = { status: 'failed', items: null, note: 'The AI structure check was not available, so the text reader\'s result is used.' }; render(); return; }
      var flat = [].concat.apply([], got).map(function (x) { return P.makeItem(x); });
      var aiParsed = P.finish(flat, { parser: 'ai' });
      var same = aiParsed.items.length === R0.items.length && aiParsed.items.every(function (x, i) { return P.norm(x.text) === P.norm(R0.items[i].text) && x.options.length === R0.items[i].options.length; });
      R0.aiStructure = same
        ? { status: 'same', items: null, note: 'The AI structure check agrees with this split.' }
        : { status: 'differs', items: aiParsed.items, note: 'The AI structure check split the text into ' + plural(aiParsed.items.length, 'item') + ' (the text reader found ' + R0.items.length + '). Its wording was checked against your file word for word.' };
      render();
    });
  }

  function readFile(file) {
    var S = TA.state(), R0 = S.review, name = file.name, ext = (name.split('.').pop() || '').toLowerCase();
    R0.error = ''; R0.loading = name; render();
    var done = function (parsed, source) { R0.loading = ''; if (!parsed.items.length) { R0.error = 'No questions were found in ' + name + '. Try pasting the text, or use the CSV template.'; render(); return; } setItems(R0, parsed, source); render(); };
    var fail = function (e) { R0.loading = ''; R0.error = (e && e.message) || 'The file could not be read.'; render(); };
    if (ext === 'docx') return file.arrayBuffer().then(O.readDocx).then(function (lines) { done(P.fromLines(lines), { name: name, kind: 'docx', text: P.sourceText(lines) }); }).catch(fail);
    if (ext === 'xlsx') return file.arrayBuffer().then(O.readXlsx).then(function (book) {
      var hasSurvey = book.order.some(function (n) { return n.trim().toLowerCase() === 'survey'; });
      if (hasSurvey) return done(P.fromXlsForm(book), { name: name, kind: 'xlsform', text: '' });
      var rows = book.sheets[book.order[0]] || [];
      var csv = rows.map(function (r) { return r.map(function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\n');
      done(P.fromCsv(csv), { name: name, kind: 'csv', text: '' });
    }).catch(fail);
    if (ext === 'csv') return file.text().then(function (t) { done(P.fromCsv(t), { name: name, kind: 'csv', text: '' }); }).catch(fail);
    if (ext === 'txt' || ext === 'md') return file.text().then(function (t) { done(P.fromLines(t), { name: name, kind: 'text', text: P.sourceText(t) }); }).catch(fail);
    if (ext === 'doc') return fail(new Error('Old .doc files cannot be read. Open it in Word and save as .docx, or paste the text.'));
    if (ext === 'pdf') return fail(new Error('PDF upload is not available yet. Copy the text from the PDF and paste it below.'));
    if (ext === 'xls') return fail(new Error('Old .xls files cannot be read. Save as .xlsx, or use the CSV template.'));
    return fail(new Error('Use a .docx, .xlsx (XLSForm), .csv or .txt file, or paste the text.'));
  }

  // ---------- review ----------
  function ctxRules(R0) { return { readLevel: R0.ctx.readLevel, mode: R0.ctx.mode, timeMinutes: Number(R0.ctx.timeMinutes) || SCH.DEFAULTS.timeMinutes }; }
  function remerge(R0) {
    R0.ruleFlags = R.run(R0.items, ctxRules(R0));
    var ids = {}; R0.items.forEach(function (it) { ids[it.id] = it; });
    R0.aiFlags = R0.aiFlags.filter(function (f) { return ids[f.item] && !ids[f.item].rewritten; });
    R0.flags = M.merge(R0.ruleFlags, R0.aiFlags, R0.items);
  }
  function runReview(S) {
    var R0 = S.review;
    R0.items.forEach(function (it, i) { it.order = i + 1; });
    P.detectInstruments(R0.items);
    R0.aiFlags = []; R0.decisions = {}; R0.rewrites = {};
    remerge(R0);
    R0.step = 'review';
    log(R0, 'rules', plural(R0.ruleFlags.length, 'rule flag') + ' on ' + plural(R0.items.length, 'item'));
    TA.historyPush('event', 'Ran questionnaire review');
    var runs = Number(R0.ctx.runs) || 0;
    if (!runs) { R0.ai = { status: 'off', done: 0, total: 0, errors: [], dropped: 0 }; return; }
    var passes = ['q_appraise'].concat(R0.ctx.cognitive ? ['q_cognitive'] : []);
    var batches = [];
    for (var b = 0; b < R0.items.length; b += SCH.LIMITS.batch) batches.push(R0.items.slice(b, b + SCH.LIMITS.batch));
    var runLists = []; for (var r = 0; r < runs; r++) runLists.push([]);
    var tasks = [];
    passes.forEach(function (pass) {
      for (var r2 = 0; r2 < runs; r2++) batches.forEach(function (batch, bi) {
        tasks.push((function (run, pass, batch, bi) {
          return function () {
            return apiRetry({ instruction: pass, target: 'q_review', objective: R0.ctx.objective || '', state: { context: context(R0), items: batch.map(slim) } }).then(function (res) {
              var label = (pass === 'q_appraise' ? 'AI expert review' : 'AI cognitive interview') + ', run ' + (run + 1) + ', items ' + batch[0].order + '-' + batch[batch.length - 1].order;
              if (res.ok) { runLists[run] = runLists[run].concat(res.data.flags); R0.ai.dropped += res.data.dropped || 0; log(R0, label, plural(res.data.flags.length, 'flag') + (res.data.dropped ? ' (' + res.data.dropped + ' dropped: evidence not in the question)' : '')); }
              else { R0.ai.errors.push(res.error); log(R0, label, 'failed: ' + res.error); }
            });
          };
        })(r2, pass, batch, bi));
      });
    });
    R0.ai = { status: 'running', done: 0, total: tasks.length, errors: [], dropped: 0, runs: runs };
    pool(tasks, CONCURRENCY, function () { R0.ai.done++; render(); }).then(function () {
      R0.aiFlags = M.agreement(runLists, runs >= 3 ? 2 : 1);
      remerge(R0);
      R0.ai.status = R0.ai.errors.length === tasks.length ? 'failed' : 'done';
      log(R0, 'AI agreement', plural(R0.aiFlags.length, 'AI flag') + ' kept (' + (runs >= 3 ? '2 of ' + runs : runs) + ' runs agreeing)');
      render();
    });
  }

  function activeFlags(R0, itemId) { return R0.flags.filter(function (f) { return f.item === itemId && R0.decisions[f.id] !== 'dismissed'; }); }

  function suggest(S, itemId) {
    var R0 = S.review, it = R0.items.filter(function (x) { return x.id === itemId; })[0];
    if (!it || it.locked) return Promise.resolve();
    var flags = activeFlags(R0, itemId);
    var rw = R0.rewrites[itemId] = { status: 'busy' };
    render();
    var problems = flags.map(function (f) { return { code: f.code, title: f.title, message: f.message + (f.aiMessage ? ' ' + f.aiMessage : ''), fix: f.fix }; });
    return apiRetry({ instruction: 'q_rewrite', target: 'q_improve', objective: R0.ctx.objective || '', state: { context: context(R0), item: slim(it), problems: problems } }).then(function (res) {
      log(R0, 'AI rewrite, question ' + it.order, res.ok ? (res.data.split ? 'suggested a split into ' + res.data.split.length : 'suggested new wording') : 'failed: ' + res.error);
      if (!res.ok) { R0.rewrites[itemId] = { status: 'error', error: res.error }; render(); return; }
      var data = res.data;
      var main = flags.filter(function (f) { return f.rule; })[0] || flags[0];
      var check = M.recheck(R0.items, itemId, data, main, ctxRules(R0));
      var cleared = flags.filter(function (f) { return f.rule; }).map(function (f) {
        var still = check.remaining.some(function (g) { return g.rule === f.rule; }) || check.added.some(function (g) { return g.rule === f.rule; });
        return { rule: f.rule, title: f.title, cleared: !still };
      });
      R0.rewrites[itemId] = { status: 'ready', data: data, check: { cleared: cleared, added: check.added } };
      render();
    });
  }

  function accept(S, itemId, edited) {
    var R0 = S.review, rw = R0.rewrites[itemId];
    if (!rw || !rw.data) return;
    var data = edited || rw.data;
    var before = R0.items.filter(function (x) { return x.id === itemId; })[0];
    var flags = activeFlags(R0, itemId);
    R0.items = M.applyRewrite(R0.items, itemId, data);
    rw.status = 'accepted';
    rw.applied = { before: { text: before.text, options: before.options.slice() }, after: data.split ? data.split.map(function (x) { return x.text; }) : [data.text], flags: flags.map(function (f) { return f.title + ' (' + (f.rule || 'AI') + ')'; }), edited: !!edited };
    log(R0, 'Decision, question ' + before.order, (edited ? 'accepted an edited rewrite' : 'accepted the rewrite') + (data.split ? ' (split)' : ''));
    remerge(R0);
  }

  // ---------- exports ----------
  function download(name, data, type) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function baseName(R0) { return (R0.source ? R0.source.name.replace(/\.[a-z]+$/i, '') : 'questionnaire').replace(/[^\w\-]+/g, '-').slice(0, 40); }

  function reportHTML(S) {
    var R0 = S.review, sm = M.summary(R0.flags.filter(function (f) { return R0.decisions[f.id] !== 'dismissed'; }), R0.items);
    var byId = {}; R0.items.forEach(function (it) { byId[it.id] = it; });
    var changes = Object.keys(R0.rewrites).map(function (k) { return R0.rewrites[k]; }).filter(function (r) { return r.status === 'accepted' && r.applied; });
    var remaining = R0.flags.filter(function (f) { return R0.decisions[f.id] !== 'dismissed'; });
    var dismissed = R0.flags.filter(function (f) { return R0.decisions[f.id] === 'dismissed'; });
    var badge = function (f) { return f.source === 'both' ? 'Rule + AI' : f.source === 'ai' ? 'AI ' + f.agree + '/' + f.runs : 'Rule ' + f.rule; };
    var flagRow = function (f) { var it = byId[f.item]; return '<tr><td>' + (it ? 'Q' + it.order : 'All') + '</td><td>' + esc(f.title) + '<br><small>QAS ' + esc(f.code) + ' · ' + esc(badge(f)) + '</small></td><td>' + esc(f.message) + (f.aiMessage ? '<br><small>AI: ' + esc(f.aiMessage) + '</small>' : '') + '</td></tr>'; };
    var css = 'body{font:12px/1.5 Inter,system-ui,sans-serif;color:#18181b;max-width:820px;margin:32px auto;padding:0 24px}h1{font:400 24px Fraunces,Georgia,serif;margin:0 0 4px}h2{font-size:14px;margin:24px 0 8px;border-bottom:1px solid #dcdad2;padding-bottom:4px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ecebe6;padding:5px 6px;vertical-align:top;text-align:left}th{font-weight:600;font-size:11px;color:#6b6b70}small{color:#6b6b70}.k{display:inline-block;margin-right:18px}.old{color:#6b6b70;text-decoration:line-through}footer{margin-top:28px;font-size:11px;color:#6b6b70;border-top:1px solid #dcdad2;padding-top:8px}@media print{body{margin:0}}';
    return '<!doctype html><html><head><meta charset="utf-8"><title>Questionnaire review: ' + esc(baseName(R0)) + '</title><style>' + css + '</style></head><body>' +
      '<h1>Questionnaire review</h1><div><small>' + esc(R0.source ? R0.source.name : '') + ' · ' + now() + ' · Tahleel v0.4</small></div>' +
      '<h2>Context</h2><div><span class="k"><b>Objective:</b> ' + esc(R0.ctx.objective || '—') + '</span></div><div><span class="k"><b>Respondents:</b> ' + esc(R0.ctx.population || '—') + '</span><span class="k"><b>Reading level:</b> ' + esc(R0.ctx.readLevel) + '</span><span class="k"><b>Mode:</b> ' + (R0.ctx.mode === 'interview' ? 'Interviewer' : 'Self-completed') + '</span></div>' +
      '<h2>Summary</h2><div><span class="k"><b>' + sm.items + '</b> items</span><span class="k"><b>' + sm.flags + '</b> open flags</span><span class="k"><b>' + changes.length + '</b> changes accepted</span><span class="k"><b>' + dismissed.length + '</b> flags dismissed</span><span class="k">About <b>' + Math.max(1, Math.round(sm.seconds / 60)) + '</b> min to complete</span></div>' +
      '<h2>Changes</h2>' + (changes.length ? '<table><tr><th>Before</th><th>After</th><th>Problems addressed</th></tr>' + changes.map(function (c) { return '<tr><td class="old">' + esc(c.applied.before.text) + '</td><td>' + c.applied.after.map(esc).join('<br>') + (c.applied.edited ? '<br><small>Edited by the user</small>' : '') + '</td><td>' + c.applied.flags.map(esc).join('<br>') + '</td></tr>'; }).join('') + '</table>' : '<p><small>No changes accepted.</small></p>') +
      '<h2>Open flags</h2>' + (remaining.length ? '<table><tr><th>Item</th><th>Problem</th><th>Detail</th></tr>' + remaining.map(flagRow).join('') + '</table>' : '<p><small>None.</small></p>') +
      '<h2>Dismissed flags</h2>' + (dismissed.length ? '<table><tr><th>Item</th><th>Problem</th><th>Detail</th></tr>' + dismissed.map(flagRow).join('') + '</table>' : '<p><small>None.</small></p>') +
      '<h2>Revised questionnaire</h2><table>' + R0.items.map(function (it) { return '<tr><td>Q' + it.order + '</td><td>' + esc(it.text) + (it.options.length ? '<br><small>' + it.options.map(esc).join(' · ') + '</small>' : it.scale ? '<br><small>' + it.scale.min + ' ' + esc(it.scale.low) + ' … ' + it.scale.max + ' ' + esc(it.scale.high) + '</small>' : '') + (it.locked ? '<br><small>Validated scale, wording kept</small>' : '') + '</td></tr>'; }).join('') + '</table>' +
      '<h2>Method and AI use log</h2><p><small>Rule flags come from ' + R.RULE_IDS.length + ' deterministic checks (thresholds: ' + SCH.DEFAULTS.longWords + ' words, blocks of ' + SCH.DEFAULTS.battery + ', reading grade ' + (SCH.DEFAULTS.reading[R0.ctx.readLevel] || 8) + ', ' + (Number(R0.ctx.timeMinutes) || 15) + ' minutes). AI flags come from two passes, an expert review using QAS-99 codes and a simulated cognitive interview; ' + (R0.ai.runs >= 3 ? 'a flag is kept when at least 2 of ' + R0.ai.runs + ' runs agree' : 'one run') + ', and a flag whose quoted evidence is not in the question is dropped. Rewrites were re-checked by the rules and applied only when accepted.</small></p>' +
      '<table><tr><th>Time</th><th>Step</th><th>Outcome</th></tr>' + R0.log.map(function (l) { return '<tr><td><small>' + esc(l.t) + '</small></td><td>' + esc(l.kind) + '</td><td>' + esc(l.detail) + '</td></tr>'; }).join('') + '</table>' +
      '<footer>An automated review supports, and does not replace, pretesting with real respondents (cognitive interviews and a pilot). Generated by Tahleel.</footer></body></html>';
  }

  // ---------- views ----------
  function stepper(R0) {
    var at = STEPS.map(function (s) { return s[0]; }).indexOf(R0.step);
    return '<nav class="qsteps" aria-label="Review steps">' + STEPS.map(function (s, i) {
      var reach = i <= at || (i <= 2 && R0.items.length) || (i >= 3 && R0.flags.length && R0.step !== 'upload' && R0.step !== 'structure' && R0.step !== 'context');
      return '<button type="button" class="qstep' + (i === at ? ' on' : '') + (i < at ? ' done' : '') + '" data-act="q-go" data-k="' + s[0] + '"' + (reach ? '' : ' disabled') + '><span class="n">' + (i < at ? ic('check') : i + 1) + '</span>' + s[1] + '</button>';
    }).join('<span class="qsep"></span>') + '</nav>';
  }

  function uploadView(R0) {
    return '<section class="stage rise"><div class="shead"><h2>Your questionnaire</h2></div>' +
      '<p class="lead">A Word file (.docx), an XLSForm from Kobo or ODK (.xlsx), a CSV, or plain text. The file is read in your browser; only the question wording is sent to the AI.</p>' +
      '<label class="qdrop" data-drop="1"><input type="file" data-role="q-file" accept=".docx,.xlsx,.csv,.txt,.md" hidden>' + ic('upload') +
      '<span><b>' + (R0.loading ? 'Reading ' + esc(R0.loading) + ' ' + DOTS : 'Choose a file') + '</b><br><span class="mute small">or drop it here</span></span></label>' +
      '<div class="qor"><span>or paste the questions</span></div>' +
      '<textarea class="ctl tx qpaste" rows="7" data-role="q-paste" placeholder="1. How old are you?&#10;2. How often do you…">' + esc(R0.paste) + '</textarea>' +
      (R0.error ? '<p class="qerr">' + esc(R0.error) + '</p>' : '') +
      '<div class="qrow"><button type="button" class="btn-dark" data-act="q-readpaste">Read the text</button><span class="grow"></span>' +
      '<button type="button" class="btn-ghost" data-act="q-sample" title="A short questionnaire with typical problems">' + ic('spark') + 'Try an example</button></div>' +
      '<p class="mute small qhelp">Working in a spreadsheet? <button type="button" class="link" data-act="q-template">Download the CSV template</button>: one row per question, with its answer options.</p></section>';
  }

  function typeSelect(it) {
    return '<select class="qtype" data-role="q-type" data-id="' + it.id + '" aria-label="Answer type">' + SCH.TYPES.map(function (t) { return '<option value="' + t + '"' + (t === it.type ? ' selected' : '') + '>' + esc(SCH.TYPE_LABEL[t]) + '</option>'; }).join('') + '</select>';
  }
  function optText(it) { return it.scale ? it.scale.min + ' = ' + it.scale.low + ' … ' + it.scale.max + ' = ' + it.scale.high : it.options.join(' | '); }

  function structureView(R0) {
    var ai = R0.aiStructure, aiNote = '';
    if (ai.status === 'running') aiNote = '<p class="qnote">' + DOTS + ' Checking the split with AI (wording is never changed)…</p>';
    else if (ai.status === 'differs') aiNote = '<div class="qnote qalt"><span>' + esc(ai.note) + '</span><span class="grow"></span><button type="button" class="btn-ghost" data-act="q-useai">Use the AI split</button><button type="button" class="icon-btn" data-act="q-keep" title="Keep this split" aria-label="Keep this split">' + ic('x') + '</button></div>';
    else if (ai.note) aiNote = '<p class="qnote">' + esc(ai.note) + '</p>';
    var lastSec = null;
    var rows = R0.items.map(function (it, i) {
      var head = it.section && it.section !== lastSec ? '<div class="qgrp">' + esc(it.section) + '</div>' : '';
      lastSec = it.section;
      return head + '<div class="qitem' + (it.locked ? ' locked' : '') + '"><span class="qn">' + (i + 1) + '</span><div class="qbody">' +
        '<div class="qmeta">' + typeSelect(it) +
        (it.instrument ? '<span class="qtag">' + esc((SCH.INSTRUMENTS.filter(function (x) { return x.id === it.instrument; })[0] || {}).name || 'Validated') + '</span>' : '') + '</div>' +
        '<textarea class="qtext ctl" rows="1" data-role="q-text" data-id="' + it.id + '" aria-label="Question ' + (i + 1) + '">' + esc(it.text) + '</textarea>' +
        (it.instruction ? '<div class="mute small">' + esc(it.instruction) + '</div>' : '') +
        (['numeric', 'open', 'date'].indexOf(it.type) > -1 && !it.options.length && !it.scale ? '' : '<input class="ctl qopts" data-role="q-opts" data-id="' + it.id + '" value="' + esc(optText(it)) + '" placeholder="Answer options, separated by |"' + (it.scale ? ' title="Numbered scale with end labels"' : '') + ' aria-label="Answer options">') + '</div>' +
        '<div class="qacts"><button type="button" class="icon-btn sm' + (it.locked ? ' on' : '') + '" data-act="q-lock" data-id="' + it.id + '" title="' + (it.locked ? 'Locked: part of a validated scale, so the wording is kept. Click to unlock.' : 'Lock the wording (for items from a validated scale)') + '" aria-label="' + (it.locked ? 'Unlock wording' : 'Lock wording') + '">' + ic('lock') + '</button>' +
        '<button type="button" class="icon-btn sm" data-act="q-del" data-id="' + it.id + '" title="Remove" aria-label="Remove">' + ic('trash') + '</button></div></div>';
    }).join('');
    return '<section class="stage rise"><div class="shead"><h2>Your questions</h2><span class="grow"></span><button type="button" class="icon-btn solid" data-act="q-go" data-k="context" title="Confirm and continue" aria-label="Confirm and continue">' + ic('check') + '</button></div>' +
      aiNote + '<div class="qlist">' + rows + '</div>' +
      '<div class="qrow"><button type="button" class="btn-ghost" data-act="q-add">' + ic('plus') + 'Add a question</button><span class="grow"></span><button type="button" class="btn-dark" data-act="q-go" data-k="context">Confirm ' + plural(R0.items.length, 'item') + '</button></div></section>';
  }

  function pills(role, value, list) {
    return '<div class="pills">' + list.map(function (o) { return '<button type="button" class="popt' + (String(value) === String(o[0]) ? ' on' : '') + '" data-act="q-ctx" data-f="' + role + '" data-v="' + o[0] + '">' + esc(o[1]) + '</button>'; }).join('') + '</div>';
  }
  // Only what changes the check: what the survey is for, who answers, how easy the wording must be.
  // The AI check runs at its most careful setting; there is nothing to configure.
  function contextView(R0) {
    var c = R0.ctx;
    return '<section class="stage rise"><div class="shead"><h2>About the survey</h2></div>' +
      '<div class="frow"><span class="flab">What it is for</span><textarea class="ctl tx" rows="2" data-role="q-ctxtext" data-f="objective" placeholder="What the survey should find out">' + esc(c.objective) + '</textarea></div>' +
      '<div class="frow"><span class="flab">Who answers</span><input class="ctl" data-role="q-ctxtext" data-f="population" value="' + esc(c.population) + '" placeholder="For example: undergraduate students in Qatar"></div>' +
      '<div class="frow"><span class="flab">Wording for</span>' + pills('readLevel', c.readLevel, [['general', 'General public'], ['students', 'Students'], ['professionals', 'Professionals']]) + '</div>' +
      '<div class="qrow"><span class="grow"></span><button type="button" class="btn-dark" data-act="q-run">' + ic('flag') + 'Check the questions</button></div></section>';
  }

  function badge(f) {
    if (f.source === 'both') return '<span class="qbadge both" title="Found by a rule and by the AI review">Rule + AI</span>';
    if (f.source === 'ai') return '<span class="qbadge ai" title="' + (f.pass === 'cognitive' ? 'Simulated cognitive interview' : 'AI expert review') + '; found in ' + f.agree + ' of ' + f.runs + ' runs">AI ' + f.agree + '/' + f.runs + '</span>';
    return '<span class="qbadge rule" title="Deterministic rule ' + f.rule + '">Rule</span>';
  }
  function flagHTML(R0, f) {
    var gone = R0.decisions[f.id] === 'dismissed';
    return '<div class="qflag ' + f.severity + (gone ? ' gone' : '') + '"><span class="sev" title="' + (f.severity === 'warning' ? 'Warning' : 'Review') + '"></span><div class="qfbody">' +
      '<div class="qfhead"><b>' + esc(f.title) + '</b>' + badge(f) + '<span class="qcode" title="' + esc(SCH.QAS[f.code] || '') + '">QAS ' + esc(f.code) + '</span>' + (f.stage ? '<span class="qcode">' + esc(f.stage) + '</span>' : '') + '</div>' +
      '<div>' + esc(f.message) + '</div>' + (f.aiMessage ? '<div class="mute small">AI: ' + esc(f.aiMessage) + '</div>' : '') + (f.fix ? '<div class="qfix">' + esc(f.fix) + '</div>' : '') + '</div>' +
      '<button type="button" class="icon-btn sm" data-act="q-dismiss" data-f="' + esc(f.id) + '" title="' + (gone ? 'Restore' : 'Dismiss') + '" aria-label="' + (gone ? 'Restore' : 'Dismiss') + '">' + ic(gone ? 'undo' : 'x') + '</button></div>';
  }
  function passFilter(R0, f) {
    var k = R0.filter;
    if (k === 'all') return true;
    if (k === 'warning') return f.severity === 'warning';
    if (k === 'ai') return f.source !== 'rule';
    if (k === 'dismissed') return R0.decisions[f.id] === 'dismissed';
    return String(SCH.stepOf(f.code)) === k;
  }
  function reviewView(R0) {
    var live = R0.flags.filter(function (f) { return R0.decisions[f.id] !== 'dismissed'; });
    var sm = M.summary(live, R0.items);
    var ai = R0.ai, aiLine;
    if (ai.status === 'running') aiLine = '<div class="qprog"><span>' + DOTS + ' AI review: ' + ai.done + ' of ' + ai.total + ' requests</span><i style="width:' + Math.round(100 * ai.done / Math.max(1, ai.total)) + '%"></i></div>';
    else if (ai.status === 'done') aiLine = '<p class="qnote">AI review done: ' + plural(R0.aiFlags.length, 'flag') + ' kept' + (ai.runs >= 3 ? ' (2 of ' + ai.runs + ' runs agreed)' : '') + (ai.dropped ? ', ' + ai.dropped + ' dropped because the quoted evidence was not in the question' : '') + (ai.errors.length ? '. ' + plural(ai.errors.length, 'request') + ' failed, so some questions had only the rule checks' : '') + '.</p>';
    else if (ai.status === 'failed') aiLine = '<p class="qerr">' + esc(TA.friendly(ai.errors[0])) + ' The ' + R.RULE_IDS.length + ' built-in checks still ran; their flags are shown below.</p>';
    else aiLine = '<p class="qnote">Rules only. Turn on the AI review in Context to add the expert-review and cognitive-interview passes.</p>';
    var steps = {}; live.forEach(function (f) { var s = SCH.stepOf(f.code); steps[s] = (steps[s] || 0) + 1; });
    var filters = [['all', 'All ' + live.length], ['warning', 'Warnings ' + sm.severity.warning], ['ai', 'AI ' + (sm.source.ai + sm.source.both)]]
      .concat(Object.keys(steps).sort().map(function (s) { return [s, SCH.QAS_STEPS[s] + ' ' + steps[s]]; }))
      .concat(Object.keys(R0.decisions).length ? [['dismissed', 'Dismissed ' + R0.flags.filter(function (f) { return R0.decisions[f.id] === 'dismissed'; }).length]] : []);
    var global = R0.flags.filter(function (f) { return !f.item && passFilter(R0, f) && (R0.filter === 'dismissed' || R0.decisions[f.id] !== 'dismissed'); });
    var clean = 0;
    var cards = R0.items.map(function (it) {
      var fl = R0.flags.filter(function (f) { return f.item === it.id && passFilter(R0, f) && (R0.filter === 'dismissed' || R0.decisions[f.id] !== 'dismissed'); });
      if (!fl.length) { if (!R0.flags.some(function (f) { return f.item === it.id && R0.decisions[f.id] !== 'dismissed'; })) clean++; return ''; }
      var rw = R0.rewrites[it.id];
      return '<div class="qcard"><div class="qchead"><span class="qn">Q' + it.order + '</span><span class="mute small">' + esc(it.section || '') + (it.section ? ' · ' : '') + esc(SCH.TYPE_LABEL[it.type]) + '</span>' + (it.locked ? '<span class="qtag">' + ic('lock') + 'Locked</span>' : '') + (it.rewritten ? '<span class="qtag">Revised</span>' : '') + '<span class="grow"></span>' +
        (it.locked ? '' : '<button type="button" class="btn-ghost sm" data-act="q-improve" data-id="' + it.id + '">' + (rw && rw.status === 'accepted' ? 'Revised' : 'Improve') + ic('chevronR') + '</button>') + '</div>' +
        '<div class="qtextv">' + esc(it.text) + '</div>' + (it.options.length || it.scale ? '<div class="qoptsv">' + esc(optText(it)) + '</div>' : '') +
        fl.map(function (f) { return flagHTML(R0, f); }).join('') + '</div>';
    }).join('');
    return '<section class="stage rise qreview"><div class="shead"><h2>Review</h2><span class="grow"></span><button type="button" class="btn-dark" data-act="q-go" data-k="improve">Improve flagged questions' + ic('chevronR') + '</button></div>' +
      '<div class="qstats"><span><b>' + sm.items + '</b> questions</span><span><b>' + sm.flagged + '</b> with flags</span><span><b>' + sm.severity.warning + '</b> warnings</span><span><b>' + sm.severity.review + '</b> to review</span><span>about <b>' + Math.max(1, Math.round(sm.seconds / 60)) + '</b> min</span>' + (sm.locked ? '<span><b>' + sm.locked + '</b> locked</span>' : '') + '</div>' +
      aiLine + '<div class="chips qfilters">' + filters.map(function (f) { return '<button type="button" class="chip' + (R0.filter === f[0] ? ' on' : '') + '" data-act="q-filter" data-v="' + f[0] + '">' + esc(f[1]) + '</button>'; }).join('') + '</div>' +
      (global.length ? '<div class="qcard"><div class="qchead"><span class="qn">All</span><span class="mute small">Whole questionnaire</span></div>' + global.map(function (f) { return flagHTML(R0, f); }).join('') + '</div>' : '') +
      cards + (clean && R0.filter === 'all' ? '<p class="note">' + plural(clean, 'question') + ' with no open flags.</p>' : '') + '</section>';
  }

  function improveView(R0) {
    var todo = R0.items.filter(function (it) { return !it.locked && (activeFlags(R0, it.id).length || R0.rewrites[it.id]); });
    if (R0.openItem) todo.sort(function (a, b) { return (b.id === R0.openItem) - (a.id === R0.openItem); });
    var body = todo.map(function (it) {
      var flags = activeFlags(R0, it.id), rw = R0.rewrites[it.id] || {}, d = rw.data;
      var proposal = '';
      if (rw.status === 'busy') proposal = '<div class="qprop"><p class="busytxt">' + DOTS + ' Writing a suggestion</p></div>';
      else if (rw.status === 'error') proposal = '<div class="qprop"><p class="qerr">' + esc(TA.friendly(rw.error)) + ' You can edit the question yourself in the Structure step.</p><button type="button" class="btn-ghost sm" data-act="q-suggest" data-id="' + it.id + '">' + ic('refresh') + 'Try again</button></div>';
      else if (rw.status === 'ready' || rw.status === 'editing') {
        var parts = d.split ? d.split : [{ text: d.text, options: d.options }];
        var edit = rw.status === 'editing';
        proposal = '<div class="qprop"><div class="qplab">' + (d.split ? 'Suggested: split into ' + d.split.length + ' questions' : 'Suggested') + '</div>' +
          parts.map(function (p, i) {
            return edit
              ? '<textarea class="ctl tx" rows="2" data-role="q-edit" data-id="' + it.id + '" data-i="' + i + '">' + esc(p.text) + '</textarea><input class="ctl qopts" data-role="q-editopts" data-id="' + it.id + '" data-i="' + i + '" value="' + esc((p.options || it.options).join(' | ')) + '">'
              : '<div class="qnew">' + esc(p.text) + '</div>' + (p.options && p.options.length ? '<div class="qoptsv">' + p.options.map(esc).join(' | ') + '</div>' : '');
          }).join('') +
          '<div class="qmeaning"><div><span class="mute">Measured before:</span> ' + esc(d.meaning_before) + '</div><div><span class="mute">Measured after:</span> ' + esc(d.meaning_after) + '</div>' + (d.note ? '<div class="mute">' + esc(d.note) + '</div>' : '') + '</div>' +
          '<div class="qcheck">' + (rw.check.cleared.length ? rw.check.cleared.map(function (c) { return '<span class="' + (c.cleared ? 'ok' : 'bad') + '">' + ic(c.cleared ? 'check' : 'x') + esc(c.title) + (c.cleared ? ' cleared' : ' still flagged') + '</span>'; }).join('') : '<span class="mute">AI-found problems: check the wording yourself.</span>') +
          rw.check.added.map(function (a) { return '<span class="bad">' + ic('flag') + 'New: ' + esc(a.title) + '</span>'; }).join('') + '</div>' +
          '<div class="qrow">' + (edit ? '<button type="button" class="btn-dark sm" data-act="q-acceptedit" data-id="' + it.id + '">Accept my edit</button>' : '<button type="button" class="btn-dark sm" data-act="q-accept" data-id="' + it.id + '">' + ic('check') + 'Accept</button><button type="button" class="btn-ghost sm" data-act="q-editrw" data-id="' + it.id + '">' + ic('pencil') + 'Edit</button>') +
          '<button type="button" class="btn-ghost sm" data-act="q-reject" data-id="' + it.id + '">Reject</button><button type="button" class="btn-ghost sm" data-act="q-suggest" data-id="' + it.id + '">' + ic('refresh') + 'Another</button></div></div>';
      } else if (rw.status === 'accepted') proposal = '<div class="qprop done">' + ic('check') + ' Accepted. ' + (rw.applied.after.length > 1 ? 'Split into ' + rw.applied.after.length + ' questions.' : '') + '</div>';
      else proposal = '<div class="qrow"><button type="button" class="btn-ghost sm" data-act="q-suggest" data-id="' + it.id + '">' + ic('spark') + 'Suggest a rewrite</button>' + (rw.status === 'rejected' ? '<span class="mute small">Rejected; kept the original.</span>' : '') + '</div>';
      return '<div class="qcard' + (R0.openItem === it.id ? ' focus' : '') + '"><div class="qchead"><span class="qn">Q' + it.order + '</span><span class="mute small">' + plural(flags.length, 'open flag') + '</span></div>' +
        '<div class="qtextv' + (rw.status === 'ready' || rw.status === 'editing' ? ' old' : '') + '">' + esc(rw.status === 'accepted' && rw.applied ? rw.applied.before.text : it.text) + '</div>' + (it.options.length && rw.status !== 'accepted' ? '<div class="qoptsv">' + esc(optText(it)) + '</div>' : '') +
        '<ul class="qflist">' + flags.map(function (f) { return '<li>' + esc(f.title) + ' <span class="mute">(' + esc(f.source === 'ai' ? 'AI' : f.rule) + ')</span></li>'; }).join('') + '</ul>' + proposal + '</div>';
    }).join('');
    var pending = todo.filter(function (it) { var r = R0.rewrites[it.id]; return !r || r.status === 'rejected' || r.status === 'error'; }).length;
    return '<section class="stage rise"><div class="shead"><h2>Improve</h2><span class="grow"></span>' + (pending ? '<button type="button" class="btn-ghost" data-act="q-suggestall">' + ic('spark') + 'Suggest for all ' + pending + '</button>' : '') + '</div>' +
      '<p class="lead">Each suggestion fixes the open flags for that question and is re-checked by the rules. Nothing changes until you accept it. Locked items from validated scales are not reworded.</p>' +
      (todo.length ? body : '<p class="note">No open flags on unlocked questions.</p>') + finishCard(R0) + '</section>';
  }

  function finishCard(R0) {
    var accepted = Object.keys(R0.rewrites).filter(function (k) { return R0.rewrites[k].status === 'accepted'; }).length;
    return '<div class="qfinish"><div><b>Finish</b><div class="mute small">' + plural(accepted, 'change') + ' accepted · ' + plural(R0.items.length, 'question') + '</div></div><span class="grow"></span>' +
      '<button type="button" class="btn-ghost" data-act="q-xlsform">' + ic('download') + 'XLSForm</button>' +
      '<button type="button" class="btn-ghost" data-act="q-csv">' + ic('download') + 'CSV</button>' +
      '<button type="button" class="btn-ghost" data-act="q-report">' + ic('file') + 'Review report</button>' +
      '<button type="button" class="btn-dark" data-act="q-plan">Open as a plan' + ic('chevronR') + '</button></div>';
  }

  TA.reviewFlags = function (R0, id) { return activeFlags(R0, id); };
  TA.reviewView = function (S) {
    if (!S.review) S.review = fresh();
    var R0 = S.review, body;
    if (R0.step === 'upload') body = uploadView(R0);
    else if (R0.step === 'structure') body = structureView(R0);
    else if (R0.step === 'context') body = contextView(R0);
    else if (R0.step === 'review') body = reviewView(R0);
    else body = improveView(R0);
    return '<div class="flow qflow"><div class="qtop"><h1 class="qtitle">Improve a questionnaire</h1>' + stepper(R0) + '</div>' + body + '</div>';
  };

  // ---------- events ----------
  function find(R0, id) { return R0.items.filter(function (x) { return x.id === id; })[0]; }
  TA.reviewClick = function (a, d) {
    if (a === 'q-open') { var s = TA.openReview('Questionnaire review'); s.review = fresh(); return true; }
    if (a.indexOf('q-') !== 0) return false;
    var S = TA.state(), R0 = rv();
    if (!R0) return true;
    switch (a) {
      case 'q-sample':
        R0.paste = SM.SAMPLE_TEXT;
        setItems(R0, P.fromLines(SM.SAMPLE_TEXT), { name: 'Sample questionnaire.txt', kind: 'text', text: SM.SAMPLE_TEXT });
        R0.ctx.objective = 'Understand how university students in Qatar use AI tools and how this relates to their wellbeing.';
        R0.ctx.population = 'Undergraduate students in Qatar';
        R0.ctx.readLevel = 'students';
        break;
      case 'q-testcsv':
        R0.loading = 'test-questionnaire.csv';
        fetch('/app/samples/test-questionnaire.csv').then(function (r) { if (!r.ok) throw new Error(); return r.text(); })
          .then(function (t) { R0.loading = ''; setItems(R0, P.fromCsv(t), { name: 'test-questionnaire.csv', kind: 'csv', text: '' }); render(); })
          .catch(function () { R0.loading = ''; R0.error = 'The test questionnaire could not be loaded.'; render(); });
        break;
      case 'q-template': download('tahleel-questionnaire-template.csv', P.csvTemplate(), 'text/csv'); return true;
      case 'q-readpaste':
        if (!R0.paste.trim()) { R0.error = 'Paste the questions first.'; break; }
        var parsed = P.fromLines(R0.paste);
        if (!parsed.items.length) { R0.error = 'No questions were found. Put each question on its own line.'; break; }
        setItems(R0, parsed, { name: 'Pasted text', kind: 'text', text: P.sourceText(R0.paste) });
        break;
      case 'q-useai':
        R0.items = R0.aiStructure.items; R0.aiStructure = { status: 'used', items: null, note: 'Using the AI split. Its wording matches your file.' };
        log(R0, 'Decision', 'used the AI structure'); break;
      case 'q-keep': R0.aiStructure = { status: 'kept', items: null, note: '' }; log(R0, 'Decision', 'kept the text reader\'s structure'); break;
      case 'q-add': R0.items.push(P.makeItem({ text: 'New question?', section: (R0.items[R0.items.length - 1] || {}).section || '' })); break;
      case 'q-del': R0.items = R0.items.filter(function (x) { return x.id !== d.id; }); break;
      case 'q-lock': { var it = find(R0, d.id); if (it) it.locked = !it.locked; break; }
      case 'q-go': {
        var k = d.k;
        if (k === 'context' && !R0.items.length) break;
        if (k === 'review' && !R0.flags.length && !R0.ruleFlags.length) { runReview(S); break; }
        R0.step = k; R0.openItem = null;
        break;
      }
      case 'q-ctx': {
        var f = d.f, v = d.v;
        if (f === 'cognitive' || f === 'runs') R0.advOpen = true;
        if (f === 'cognitive') R0.ctx.cognitive = v === '1'; else if (f === 'runs') R0.ctx.runs = Number(v); else R0.ctx[f] = v;
        break;
      }
      case 'q-run': runReview(S); break;
      case 'q-filter': R0.filter = d.v; break;
      case 'q-dismiss': {
        var gone = R0.decisions[d.f] === 'dismissed';
        if (gone) delete R0.decisions[d.f]; else R0.decisions[d.f] = 'dismissed';
        var fl = R0.flags.filter(function (x) { return x.id === d.f; })[0];
        log(R0, 'Decision', (gone ? 'restored' : 'dismissed') + ' "' + (fl ? fl.title : d.f) + '"' + (fl && fl.item ? ' on question ' + (find(R0, fl.item) || {}).order : ''));
        break;
      }
      case 'q-improve': R0.step = 'improve'; R0.openItem = d.id; if (!R0.rewrites[d.id]) suggest(S, d.id); break;
      case 'q-suggest': suggest(S, d.id); break;
      case 'q-suggestall': {
        var ids = R0.items.filter(function (it2) { var r = R0.rewrites[it2.id]; return !it2.locked && activeFlags(R0, it2.id).length && (!r || r.status === 'rejected' || r.status === 'error'); }).map(function (x) { return x.id; });
        pool(ids.map(function (id) { return function () { return suggest(S, id); }; }), 2);
        break;
      }
      case 'q-accept': accept(S, d.id); break;
      case 'q-editrw': { var r1 = R0.rewrites[d.id]; r1.status = 'editing'; r1.edit = TC.clone(r1.data); break; }
      case 'q-acceptedit': {
        var r2 = R0.rewrites[d.id], e = r2.edit;
        r2.status = 'ready';
        accept(S, d.id, e);
        break;
      }
      case 'q-reject': R0.rewrites[d.id] = { status: 'rejected' }; log(R0, 'Decision, question ' + (find(R0, d.id) || {}).order, 'rejected the rewrite'); break;
      case 'q-xlsform': download(baseName(R0) + '-revised.xlsx', new Blob([O.writeXlsx(M.toXlsForm(R0.items, baseName(R0)))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); log(R0, 'Export', 'XLSForm'); return true;
      case 'q-csv': download(baseName(R0) + '-revised.csv', M.toCsv(R0.items), 'text/csv'); log(R0, 'Export', 'CSV'); return true;
      case 'q-report': {
        var w = window.open('', '_blank');
        var html = reportHTML(S);
        if (w) { w.document.open(); w.document.write(html); w.document.close(); setTimeout(function () { try { w.focus(); w.print(); } catch (err) { /* user prints */ } }, 400); }
        else download(baseName(R0) + '-review.html', html, 'text/html');
        log(R0, 'Export', 'review report');
        return true;
      }
      case 'q-plan': {
        var name = baseName(R0).replace(/-/g, ' ');
        log(R0, 'Export', 'opened as a plan');
        TA.importPlan(name, R0.ctx.objective || name, M.toConstructs(R0.items, R0.source ? R0.source.name : ''));
        break;
      }
      default: return false;
    }
    return true;
  };

  // A change event fires on blur, often while a click elsewhere is re-rendering; render on the next tick instead.
  TA.reviewInput = function (type, t) {
    var again = reviewInput(type, t);
    if (again) setTimeout(render, 0);
    return false;
  };
  function reviewInput(type, t) {
    var R0 = rv(), d = t.dataset;
    if (!R0) return false;
    var it = d.id ? find(R0, d.id) : null;
    switch (d.role) {
      case 'q-file': if (type === 'change' && t.files && t.files[0]) readFile(t.files[0]); return false;
      case 'q-paste': R0.paste = t.value; return false;
      case 'q-text': if (it) { it.text = t.value; if (TA.autosize) TA.autosize(t); } return false;
      case 'q-sec': if (it) it.section = t.value; return false;
      case 'q-type': if (it && type === 'change') { it.type = t.value; return true; } return false;
      case 'q-opts':
        if (it && type === 'change') {
          var v = t.value.trim();
          var sc = /^(\d{1,2})\s*=\s*(.*?)\s*…\s*(\d{1,2})\s*=\s*(.*)$/.exec(v);
          if (sc) it.scale = { min: Number(sc[1]), low: sc[2], max: Number(sc[3]), high: sc[4] };
          else { it.scale = null; it.options = v ? v.split('|').map(P.clean).filter(Boolean) : []; }
          return true;
        }
        return false;
      case 'q-ctxtext': R0.ctx[d.f] = d.f === 'timeMinutes' ? Number(t.value) || SCH.DEFAULTS.timeMinutes : t.value; return false;
      case 'q-edit': { var r = R0.rewrites[d.id]; if (r && r.edit) { if (r.edit.split) r.edit.split[Number(d.i)].text = t.value; else r.edit.text = t.value; } return false; }
      case 'q-editopts': {
        var r2 = R0.rewrites[d.id];
        if (r2 && r2.edit && type === 'change') { var o = t.value.split('|').map(P.clean).filter(Boolean); if (r2.edit.split) r2.edit.split[Number(d.i)].options = o; else r2.edit.options = o; }
        return false;
      }
    }
    return false;
  }

  // Drag and drop onto the upload area.
  document.addEventListener('dragover', function (e) { if (e.target.closest && e.target.closest('[data-drop]')) { e.preventDefault(); e.target.closest('[data-drop]').classList.add('over'); } });
  document.addEventListener('dragleave', function (e) { var z = e.target.closest && e.target.closest('[data-drop]'); if (z) z.classList.remove('over'); });
  document.addEventListener('drop', function (e) {
    var z = e.target.closest && e.target.closest('[data-drop]');
    if (!z) return;
    e.preventDefault(); z.classList.remove('over');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0] && rv()) readFile(e.dataTransfer.files[0]);
  });

  // /app/?review=1 opens the review; ?review=sample loads the sample with planted problems.
  var q = new URLSearchParams(window.location.search).get('review');
  if (q) setTimeout(function () {
    var s = TA.openReview('Questionnaire review'); s.review = fresh();
    if (q === 'sample') TA.reviewClick('q-sample', {});
    render();
  }, 0);

  TA._review = { fresh: fresh, reportHTML: reportHTML };
})();
