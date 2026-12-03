/* Chat workspace: the conversation on the left drives everything; the canvas on the right is the survey being made.
   Tahleel's replies carry small controls (field pickers, topic editor, upload, buttons) instead of asking for typed answers.
   Plan, Improve and Analyse are actions of the same chat. State lives in app-state.js; this file only lays it out. */
(function () {
  var TA = window.TA, TC = window.TC, ic = window.TI.ic, esc = TC.esc;
  var V = function () { return TA.V; };
  var DOTS = '<span class="dots"><span></span><span></span><span></span></span>';

  // ---------- thread (stored per session; replies are rebuilt from state so controls stay live) ----------
  function thread(S) {
    if (!S.thread) {
      S.thread = [];
      if (S.kind === 'review' || S.kind === 'analyse') S.thread.push({ a: 'open' });
      else {
        S.thread.push({ u: S.objective });
        if (S.sub) S.thread.push({ s: 1 });
        TC.STAGES.forEach(function (k, i) { if (i <= TC.STAGES.indexOf(S.stage)) S.thread.push({ k: k }); });
        if (S.view === 'plan') S.thread.push({ done: 1 });
      }
      S.chatSeen = (S.chat || []).length;
    }
    // Plan chat replies arrive in S.chat (app-state); place new ones in the thread in order.
    var seen = S.chatSeen || 0;
    for (var i = seen; i < (S.chat || []).length; i++) S.thread.push({ c: i });
    S.chatSeen = (S.chat || []).length;
    return S.thread;
  }
  function push(S, e) { thread(S).push(e); }
  TA.chatKey = function (S) {
    if (!S) return 'home:' + (TA.ui.home || '');
    var R0 = S.review || {};
    return S.id + ':' + thread(S).length + ':' + (S.sub ? (S.sub.busy ? 'b' : S.sub.done ? 'd' : 'o') : '') + (S.size && S.size.done ? 'z' : '') + (S.cdDone ? 'c' : '') + ':' + (S.busy || '') + ':' + S.stage + ':' + (S.editing || '') + ':' + (R0.step || '') + ':' + ((R0.ai || {}).status || '') + ':' + (S.upload ? 'u' : '') + (S.data ? 'd' : '') + Object.keys(S.results || {}).length;
  };

  // ---------- pieces ----------
  function me(text) { return '<div class="msg me"><div class="mb">' + esc(text) + '</div></div>'; }
  function meFile(name) { return '<div class="msg me"><div class="mb">' + ic('file') + esc(name) + '</div></div>'; }
  function bot(inner, cls) { return '<div class="msg bot' + (cls ? ' ' + cls : '') + '"><span class="av">ت</span><div class="mb">' + inner + '</div></div>'; }
  function typing(label) { return bot('<p class="mt">' + esc(label) + ' ' + DOTS + '</p>', 'busy'); }
  function acts(list) { return '<div class="cacts">' + list.join('') + '</div>'; }
  function btn(act, label, extra, cls) { return '<button type="button" class="' + (cls || 'cbtn') + '" data-act="' + act + '"' + (extra || '') + '>' + label + '</button>'; }

  var INTRO = {
    population: 'Here is who I would survey. Change anything that is off.',
    design: 'This is how I would run the study.',
    constructs: 'These are the things to measure. Rename, remove or add topics, and set how many questions each one gets.',
    flags: 'Before you finish, check these:'
  };
  var BUSY = { population: 'Working out who to survey', design: 'Choosing a design', constructs: 'Choosing what to measure', questions: 'Writing the questions', flags: 'Checking the plan', plan: 'Updating the survey' };

  // The chat shows the few choices that matter most; every detail is on the canvas.
  var KEY = { population: ['who', 'level'], design: ['studyType', 'method'] };
  // The number of responses is worked out in the sample size step, not guessed at the start.
  function isSize(f) { return f.stage === 'population' && (f.id === 'size' || /sample size|responses|sample$|participants needed/i.test(f.label || '')) && /stepper|number/.test(f.type); }
  function visible(S, k) { return (S.fields[k] || []).filter(function (f) { return !isSize(f); }); }
  // Fields grouped under their part (Who, Where, Eligibility), each part once.
  function grouped(S, k) {
    var fs = visible(S, k), subs = (S.subSteps[k] || []).filter(function (x) { return !/size/i.test(x.label); });
    var used = {};
    var h = subs.map(function (sb) {
      var g = fs.filter(function (f) { return f.sub === sb.id; });
      g.forEach(function (f) { used[f.id] = 1; });
      return g.length ? '<div class="fgrp"><div class="fgl">' + esc(sb.label) + '</div><div class="fstack">' + g.map(V().fieldHTML).join('') + '</div></div>' : '';
    }).join('');
    var rest = fs.filter(function (f) { return !used[f.id]; });
    return h + (rest.length ? '<div class="fgrp">' + (subs.length ? '<div class="fgl">Other</div>' : '') + '<div class="fstack">' + rest.map(V().fieldHTML).join('') + '</div></div>' : '');
  }
  function keyFields(S, k) {
    var fs = visible(S, k);
    var pick = fs.filter(function (f) { return KEY[k].indexOf(f.id) > -1; });
    if (!pick.length) pick = fs.slice(0, 3);
    return '<div class="fstack">' + pick.map(V().fieldHTML).join('') + '</div>';
  }
  function fieldsBySub(S, k) {
    var subs = S.subSteps[k] || [], fs = S.fields[k] || [];
    if (!subs.length) return '<div class="fstack">' + fs.map(V().fieldHTML).join('') + '</div>';
    return subs.map(function (s) {
      var g = fs.filter(function (f) { return f.sub === s.id; });
      return g.length ? '<div class="fgrp"><div class="fgl">' + esc(s.label) + '</div><div class="fstack">' + g.map(V().fieldHTML).join('') + '</div></div>' : '';
    }).join('');
  }

  function stageTurn(S, k) {
    var title = TC.STAGE_TITLE[k];
    if (S.busy === k) return typing(BUSY[k]);
    if (S.confirmed[k] && S.editing !== k) {
      return '<div class="done-line"><span class="tk">' + ic('check') + '</span><b>' + esc(title) + '</b><span class="sum">' + esc(V().summary(S, k)) + '</span>' +
        '<button type="button" class="link" data-act="c-edit" data-k="' + k + '">Change</button></div>';
    }
    var warn = S.editing !== k && S.warn && S.warn[k] && S.notes[k];
    var head = warn ? '<p class="note warn">' + ic('flag') + '<span>' + esc(S.notes[k]) + '</span></p>' : (S.notes[k] ? '<p class="mt">' + esc(S.notes[k]) + '</p>' : '');
    var body;
    if (k === 'population' || k === 'design') body = '<p class="mt">' + INTRO[k] + '</p><div class="cw-card">' + keyFields(S, k) + '</div>';
    else if (k === 'constructs') body = '<p class="mt">' + INTRO[k] + '</p><div class="cw-card">' + V().constructsEditor(S) + '</div>';
    else if (k === 'questions') {
      var n = TC.countQuestions(S.constructs);
      body = '<p class="mt">I wrote <b>' + n + ' questions</b> (' + esc(TC.fmtTime(TC.totalSeconds(S.constructs))) + '). They are in the survey on the right: edit them there, or tell me what to change.</p>';
    } else body = '<p class="mt">' + INTRO.flags + '</p><div class="cw-card flagsc">' + (V().flagsView(S) || '<p class="mute small">Nothing to flag.</p>') + '</div>';
    var last = k === 'flags';
    return bot(head + body + acts([
      btn('confirm', S.editing === k ? 'Save' : (last ? 'Finish the survey' : 'Looks right') + ' ' + ic('arrowR'), ' data-k="' + k + '"', 'cbtn solid'),
      btn('regen', ic('refresh') + ' Try again', ' data-k="' + k + '"'),
      S.undo.length ? btn('undo', ic('undo') + ' Undo') : ''
    ]));
  }


  // ---------- gates: sample size, consent and background (between the design and the topics) ----------
  function gateDone(S, g) { return g === 'size' ? !!(S.size && S.size.done) : !!S.cdDone; }
  TA.sizeResult = function (S) { return S && S.size && window.TPC ? window.TPC.size(S.size) : null; };
  var PURPOSE_KEYS = ['proportion', 'two_means', 'correlation', 'two_props'];
  function szInput(k, label, v, suffix, hint) {
    return '<label class="szf"><span>' + label + '</span><span class="szin"><input type="number" data-role="c-sz" data-k="' + k + '" value="' + esc(v) + '">' + (suffix ? '<em>' + suffix + '</em>' : '') + '</span>' + (hint ? '<small>' + hint + '</small>' : '') + '</label>';
  }
  function szPills(k, cur, list) {
    return '<div class="szp">' + list.map(function (x) { return '<button type="button" class="popt' + (String(x[0]) === String(cur) ? ' on' : '') + '" data-act="c-szset" data-k="' + k + '" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
  }
  function sizeCard(S) {
    var z = S.size, P = window.TPC.PURPOSES, r = TA.sizeResult(S), f = '';
    if (z.purpose === 'proportion') f = szInput('p', 'Expected percentage', z.p, '%', 'Use 50 if you do not know') + szInput('margin', 'Margin of error', z.margin, '± points') +
      '<label class="szf"><span>Confidence</span>' + szPills('conf', z.conf, [[90, '90%'], [95, '95%'], [99, '99%']]) + '</label>' + szInput('population', 'Population size', z.population, 'people', 'Optional: everyone you could survey');
    else {
      if (z.purpose === 'two_means') f = '<label class="szf wide"><span>Smallest difference worth finding</span>' + szPills('d', z.d, [[0.2, 'Small (d = 0.2)'], [0.5, 'Medium (d = 0.5)'], [0.8, 'Large (d = 0.8)']]) + '</label>';
      else if (z.purpose === 'correlation') f = '<label class="szf wide"><span>Expected strength</span>' + szPills('r', z.r, [[0.1, 'Weak (r = 0.1)'], [0.3, 'Moderate (r = 0.3)'], [0.5, 'Strong (r = 0.5)']]) + '</label>';
      else f = szInput('p1', 'Group 1', z.p1, '%') + szInput('p2', 'Group 2', z.p2, '%');
      f += '<label class="szf"><span>Power</span>' + szPills('power', z.power, [[0.8, '80%'], [0.9, '90%']]) + '</label>' +
        '<label class="szf"><span>Significance level</span>' + szPills('alpha', z.alpha, [[0.05, '0.05'], [0.01, '0.01']]) + '</label>';
    }
    f += szInput('response', 'Expected response rate', z.response, '%');
    var res = r && r.ok
      ? '<div class="szres"><div><b>' + r.n + '</b><span>completed responses' + (r.groups.length === 2 ? ' (' + r.groups[0] + ' per group)' : '') + '</span></div>' + (r.invite && r.invite !== r.n ? '<div><b>' + r.invite + '</b><span>people to invite</span></div>' : '') + '</div>' +
        '<ul class="szwhy">' + r.assumptions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>'
      : '<p class="qerr">' + esc(r ? r.error : 'Check the inputs.') + '</p>';
    return '<div class="cw-card szc"><div class="szp purposes">' + PURPOSE_KEYS.map(function (k) { return '<button type="button" class="popt' + (z.purpose === k ? ' on' : '') + '" data-act="c-szset" data-k="purpose" data-v="' + k + '">' + P[k].label + '</button>'; }).join('') + '</div>' +
      '<p class="szhint">' + esc(P[z.purpose].hint) + '</p><div class="szgrid">' + f + '</div>' + res + '</div>';
  }
  function gateTurn(S, g) {
    if (gateDone(S, g)) {
      if (g === 'size') { var r = TA.sizeResult(S); return '<div class="done-line"><span class="tk">' + ic('check') + '</span><b>Sample size</b><span class="sum">' + (r && r.ok ? r.n + ' responses' + (r.invite && r.invite !== r.n ? ', invite ' + r.invite : '') : 'set') + '</span><button type="button" class="link" data-act="c-gedit" data-g="size">Change</button></div>'; }
      return '<div class="done-line"><span class="tk">' + ic('check') + '</span><b>Consent and background</b><span class="sum">' + (S.consent.on ? 'consent' : 'no consent') + ' · ' + (S.demo.on ? S.demo.items.length + ' background questions' : 'no background questions') + '</span><button type="button" class="link" data-act="c-gedit" data-g="cd">Change</button></div>';
    }
    if (g === 'size') {
      var rr = TA.sizeResult(S), ok = rr && rr.ok;
      return bot('<p class="mt">How many responses do you need? Choose what your main analysis is for. I picked <b>' + esc(window.TPC.PURPOSES[S.size.suggested || 'proportion'].label.toLowerCase()) + '</b> from your objectives.</p>' + sizeCard(S) +
        acts(['<button type="button" class="cbtn solid" data-act="c-szok"' + (ok ? '' : ' disabled') + '>' + (ok ? 'Use ' + rr.n + ' responses' : 'Fix the inputs') + ' ' + ic('arrowR') + '</button>', btn('c-szskip', 'Skip for now')]));
    }
    return bot('<p class="mt">Respondents see these first, before the main questions: a consent statement they must agree to, then a few questions about themselves. Switch off what you do not need.</p><div class="cw-card">' + V().consentSection(S) + '</div>' +
      acts([btn('c-cdok', 'Looks right ' + ic('arrowR'), '', 'cbtn solid')]));
  }
  function analysisTurn(S) {
    var a = window.TPC.analysisPlan(S);
    return bot('<p class="mt">This is how you would analyse the answers. Each test lists the conditions to check, and what to use if they are not met; the full plan is on the right.</p><div class="cw-card anl">' +
      a.rows.map(function (r) { return '<div class="anr"><span class="ant">' + esc(r.analysis) + '</span><span class="ano">' + esc(r.objective) + '</span></div>'; }).join('') + '</div>');
  }
  function analysisSection(S) {
    var a = window.TPC.analysisPlan(S);
    return '<div class="aplan">' + a.rows.map(function (r) {
      return '<div class="ap"><div class="aph"><b>' + esc(r.analysis) + '</b>' + (r.effect ? '<span class="mute small">Effect size: ' + esc(r.effect) + '</span>' : '') + '</div>' +
        '<p class="apo">' + esc(r.objective) + '<span class="mute"> · ' + esc(r.variables) + '</span></p>' +
        '<div class="apc"><span class="apl">Conditions</span><ul>' + r.conditions.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>' +
        (r.fallback ? '<div class="apc"><span class="apl">If not met</span><p>' + esc(r.fallback) + '</p></div>' : '') + '</div>';
    }).join('') + a.notes.map(function (n) { return '<p class="note">' + esc(n) + '</p>'; }).join('') + '</div>';
  }
  function sizeSection(S) {
    var r = TA.sizeResult(S);
    if (!r || !r.ok) return '';
    return '<div class="szsum"><div class="szres"><div><b>' + r.n + '</b><span>completed responses</span></div>' + (r.invite && r.invite !== r.n ? '<div><b>' + r.invite + '</b><span>people to invite</span></div>' : '') + '</div>' +
      '<p>' + esc(r.justification) + '</p><ul class="szwhy">' + r.assumptions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul></div>';
  }

  // ---------- specific objectives ----------
  function chosen(S) { return (S.sub && S.sub.list || []).filter(function (o) { return o.on && o.text.trim(); }); }
  function subTurn(S) {
    var sub = S.sub;
    if (sub.busy) return typing('Breaking your objective into specific objectives');
    if (sub.done) {
      return '<div class="done-line"><span class="tk">' + ic('check') + '</span><b>Specific objectives</b><span class="sum">' + chosen(S).length + ' chosen</span>' +
        '<button type="button" class="link" data-act="c-subedit">Change</button></div>';
    }
    var n = chosen(S).length;
    var rows = sub.list.map(function (o, i) {
      return '<div class="sobj' + (o.on ? ' on' : '') + '"><button type="button" class="sbox" data-act="c-subtog" data-i="' + i + '" role="checkbox" aria-checked="' + o.on + '" aria-label="Keep this objective">' + (o.on ? ic('check') : '') + '</button>' +
        '<textarea class="stext" rows="1" data-role="c-subtext" data-i="' + i + '" aria-label="Objective ' + (i + 1) + '">' + esc(o.text) + '</textarea></div>';
    }).join('');
    return bot((sub.warn ? '<p class="note warn">' + ic('flag') + '<span>' + esc(sub.warn) + '</span></p>' : '') +
      '<p class="mt">Before I plan, here are specific objectives this survey could answer. Keep the ones you want, reword them, or add your own. Everything after this is built to answer them.</p>' +
      '<div class="cw-card sobjs">' + rows +
      '<div class="sobj add"><span class="sbox ghost">' + ic('plus') + '</span><input class="stext" data-role="c-subadd" placeholder="Add your own, then press Enter" aria-label="Add an objective"></div></div>' +
      acts([
        '<button type="button" class="cbtn solid" data-act="c-subok"' + (n ? '' : ' disabled') + '>' + (n ? 'Use ' + n + (n === 1 ? ' objective' : ' objectives') : 'Choose at least one') + ' ' + ic('arrowR') + '</button>',
        btn('c-subre', ic('refresh') + ' Suggest others')
      ]));
  }
  function suggestSubs(S) {
    S.sub.busy = true; S.sub.warn = '';
    var keep = S.sub.list.filter(function (o) { return o.mine; });
    TA.call('sub_objectives', 'objectives', { previous: S.sub.list.map(function (o) { return o.text; }) }, function (r) {
      var cur = TA.state();
      cur.sub.busy = false;
      var list = r.ok && r.data && r.data.objectives ? r.data.objectives : null;
      if (!list) {
        cur.sub.warn = TA.friendly(r.error) + ' These are general starting points; reword them for your study.';
        var t = cur.objective.replace(/[.?!]+$/, '');
        list = ['Measure the current level of: ' + t, 'Compare it between groups, such as gender, age or role', 'Identify the factors linked to it', 'Describe what respondents suggest to improve it'];
      }
      cur.sub.list = list.map(function (x, i) { return { text: x, on: i < 4 }; }).concat(keep);
    });
  }

  function doneTurn(S) {
    var n = TC.countQuestions(S.constructs);
    return bot('<p class="mt">Your survey is ready: <b>' + n + ' questions</b>, ' + esc(TC.fmtTime(TC.totalSeconds(S.constructs) + TC.extraSeconds(S))) + '. What next?</p>' +
      acts([
        btn('form', ic('eye') + ' Preview the form'),
        btn('pexport', ic('download') + ' Kobo / ODK form', ' data-v="xlsform"'),
        btn('pexport', ic('file') + ' Google Form', ' data-v="gform"'),
        btn('pexport', ic('download') + ' Print or PDF', ' data-v="doc"'),
        S.consent.on ? '' : btn('consent', ic('plus') + ' Add a consent statement'),
        btn('wtab', ic('upload') + ' I have responses', ' data-v="data"')
      ]) + '<p class="mt small mute">You can keep asking for changes, for example "make the questions shorter" or "add a question about sleep".</p>');
  }

  // ---------- Improve ----------
  function reviewThread(S) {
    var R0 = S.review || {}, out = [];
    var hasItems = R0.items && R0.items.length;
    out.push(bot('<p class="mt">Share the questionnaire you want to improve: a Word file, an XLSForm from Kobo or ODK, a CSV, or paste the questions here in the chat.</p>' +
      (hasItems ? '' : acts([
        '<label class="cbtn solid">' + ic('upload') + ' Upload a file<input type="file" data-role="q-file" accept=".docx,.xlsx,.csv,.txt,.md" hidden></label>',
        btn('q-sample', ic('spark') + ' Try an example')
      ])) + (R0.loading ? '<p class="mt">Reading ' + esc(R0.loading) + ' ' + DOTS + '</p>' : '') + (R0.error ? '<p class="qerr">' + esc(R0.error) + '</p>' : '')));
    if (!R0.items || !R0.items.length) return out.concat((R0.chat || []).map(chatLine));
    out.push(meFile((R0.source && R0.source.name) || 'Pasted questions'));
    var order = ['upload', 'structure', 'context', 'review', 'improve'], at = order.indexOf(R0.step);
    out.push(bot('<p class="mt">I found <b>' + R0.items.length + ' questions</b>. Check how I split them on the right: fix any question or answer option there.</p>' +
      (at === 1 ? acts([btn('q-go', 'Looks right ' + ic('arrowR'), ' data-k="context"', 'cbtn solid')]) : '')));
    if (at >= 2) out.push(bot('<p class="mt">What is the survey for, and who answers it? Fill in <b>About</b> on the right, or type the objective here. It decides what counts as a problem.</p>' +
      (at === 2 ? acts([btn('q-run', ic('flag') + ' Check the questions', '', 'cbtn solid')]) : '')));
    if (at >= 3) {
      var ai = R0.ai || {};
      if (ai.status === 'running') out.push(typing('Reading each question (' + (ai.done || 0) + ' of ' + (ai.total || 0) + ')'));
      else {
        var todo = walkList(R0), w = R0.walk;
        out.push(bot('<p class="mt">' + (todo.length ? 'I found problems in <b>' + todo.length + ' of ' + R0.items.length + ' questions</b>. We will go through them one at a time; for each, I suggest a fix and you decide.' : 'I found no problems in your questions.') + '</p>' +
          (ai.status === 'failed' ? '<p class="note">' + esc(TA.friendly(ai.errors && ai.errors[0])) + ' The built-in checks still ran.</p>' : '') +
          (todo.length && w == null ? acts([btn('c-rvgo', 'Start ' + ic('arrowR'), '', 'cbtn solid')]) : '')));
        if (w != null) {
          (R0.walkLog || []).forEach(function (x) { out.push('<div class="done-line"><span class="tk">' + ic(x.used ? 'check' : 'x') + '</span><b>Question ' + x.n + '</b><span class="sum">' + (x.used ? 'fixed' : 'kept as it was') + '</span></div>'); });
          if (w < todo.length) out.push(walkCard(S, R0, todo, w));
          else out.push(bot('<p class="mt">Done. ' + plural((R0.walkLog || []).filter(function (x) { return x.used; }).length, 'question') + ' improved. Take the questionnaire with you:</p>' +
            acts([btn('q-xlsform', ic('download') + ' Kobo / ODK form'), btn('q-csv', ic('download') + ' CSV'), btn('q-report', ic('file') + ' What changed'), btn('q-plan', 'Continue as a plan ' + ic('arrowR'))])));
        }
      }
    }
    return out.concat((R0.chat || []).map(chatLine));
  }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  // Questions that still need a decision, in questionnaire order (locked validated items are never reworded).
  function walkList(R0) {
    if (!R0.walkIds) R0.walkIds = R0.items.filter(function (it) { return !it.locked && TA.reviewFlags(R0, it.id).length; }).map(function (it) { return it.id; });
    return R0.walkIds;
  }
  function walkCard(S, R0, todo, w) {
    var id = todo[w], it = R0.items.filter(function (x) { return x.id === id; })[0];
    if (!it) return '';
    var flags = TA.reviewFlags(R0, id), rw = R0.rewrites[id] || {}, d = rw.data;
    var fix;
    if (rw.status === 'busy' || !rw.status) fix = '<p class="mt mute">' + DOTS + ' Writing a better version</p>';
    else if (rw.status === 'error') fix = '<p class="note">' + esc(TA.friendly(rw.error)) + '</p>';
    else if (d) {
      var parts = d.split ? d.split : [{ text: d.text, options: d.options }];
      fix = '<div class="rvnew"><span class="rvl">' + (d.split ? 'Suggested: split into ' + d.split.length : 'Suggested') + '</span>' + parts.map(function (p) {
        return '<p>' + esc(p.text) + '</p>' + (p.options && p.options.length ? '<p class="rvo">' + esc(p.options.join(' · ')) + '</p>' : '');
      }).join('') + '</div>';
    }
    var ready = d && (rw.status === 'ready');
    return bot('<div class="rvcard"><div class="rvh"><span>Question ' + it.order + '</span><span class="mute">' + (w + 1) + ' of ' + todo.length + '</span></div>' +
      '<p class="rvq">' + esc(it.text) + '</p>' + (it.options.length ? '<p class="rvo">' + esc(it.options.join(' · ')) + '</p>' : '') +
      '<ul class="rvp">' + flags.slice(0, 3).map(function (f) { return '<li><b>' + esc(f.title) + '.</b> ' + esc(f.message || '') + '</li>'; }).join('') + (flags.length > 3 ? '<li class="mute">and ' + (flags.length - 3) + ' more</li>' : '') + '</ul>' +
      fix + '</div>' +
      acts([ready ? btn('c-rvuse', ic('check') + ' Use the fix', '', 'cbtn solid') : '', btn('c-rvkeep', 'Keep mine'), rw.status === 'error' || ready ? btn('c-rvagain', ic('refresh') + ' Another') : '']));
  }
  function walkStart(S, R0) {
    var todo = walkList(R0);
    if (R0.walk < todo.length) { var id = todo[R0.walk], rw = R0.rewrites[id]; if (!rw || rw.status === 'rejected') TA.reviewClick('q-suggest', { id: id }); }
    // Prepare the next one in the background so it is ready when the user gets there.
    var nx = todo[R0.walk + 1]; if (nx && !R0.rewrites[nx]) TA.reviewClick('q-suggest', { id: nx });
  }
  function chatLine(m) { return m.role === 'u' ? me(m.text) : bot('<p class="mt">' + esc(m.text) + '</p>'); }

  // ---------- Analyse ----------
  function analyseThread(S) {
    var out = [];
    var got = !!((S.upload && S.upload.parsed) || S.data);
    out.push(bot('<p class="mt">Upload your responses as a CSV: one row per person, questions in the first row. Exports from Google Forms, Microsoft Forms, Kobo and ODK all work.</p>' +
      (got ? '' : acts(['<label class="cbtn solid">' + ic('upload') + ' Upload a CSV<input type="file" accept=".csv,text/csv" data-role="w-file" hidden></label>', btn('wtest', ic('spark') + ' Use an example file')])) +
      (S.upload && S.upload.error && !S.upload.parsed ? '<p class="qerr">' + esc(S.upload.error) + '</p>' : '')));
    var u = S.upload;
    var name = (u && u.name) || (S.data && (S.data.file || 'Your data'));
    if (!name) {
      if (S.dataGone) out.push(bot('<p class="mt">Upload ' + esc(S.dataGone.file) + ' again to continue. I do not keep survey answers in the browser after the page closes; your analyses are kept.</p>'));
      return out.concat((S.achat || []).map(chatLine));
    }
    out.push(meFile(name));
    if (u && u.infer) {
      out.push(bot('<p class="mt">I read <b>' + u.parsed.rows.length + ' responses</b> and <b>' + u.parsed.headers.length + ' columns</b>. Check what each column holds on the right. What do you want to find out? Type it here, it helps me choose the analyses.</p>' +
        acts([btn('wuse', 'Use this data ' + ic('arrowR'), '', 'cbtn solid')])));
    } else if (S.data) {
      var fl = (S.flags || []).filter(function (f) { return f.rows && f.rows.length; });
      out.push(bot('<p class="mt"><b>' + S.data.rows.length + ' responses</b> loaded.' + (fl.length ? ' ' + fl.length + ' checks flagged rows (' + fl.map(function (f) { return esc(f.label || f.id); }).slice(0, 3).join(', ') + '); flagged rows are left out of the analysis, and you can bring them back on the right.' : ' No problems found in the rows.') + '</p>' +
        acts([btn('wtab', 'See the analyses ' + ic('arrowR'), ' data-v="analysis"', 'cbtn solid')])));
      var nres = Object.keys(S.results || {}).length;
      if (nres) out.push(bot('<p class="mt">' + nres + ' analyses are done. Every number is calculated in your browser.</p>' + acts([btn('wtab', 'Write the report ' + ic('arrowR'), ' data-v="report"', 'cbtn solid')])));
    }
    return out.concat((S.achat || []).map(chatLine));
  }

  // ---------- conversation column ----------
  var PLACE = {
    home: 'Describe your study in one sentence, or pick an action below',
    plan: 'Ask for a change, or a question about the plan',
    review: 'Paste questions, or type the survey objective',
    analyse: 'What do you want to find out from the responses?'
  };

  function composer(S, ph) {
    var busy = S && S.busy;
    return '<form class="cin" id="cin"><textarea id="cin-t" rows="1" placeholder="' + esc(ph) + '" aria-label="Message"' + (busy ? ' disabled' : '') + '></textarea>' +
      '<button type="submit" class="go" aria-label="Send" title="Send">' + ic('arrowUp') + '</button></form>';
  }

  function homeConvo() {
    var planAsk = TA.ui.home === 'plan';
    var list = TA.sessions().slice(0, 4);
    return '<section class="convo home">' +
      '<div class="hello rise"><h1 class="serif">' + (planAsk ? 'What do you want to find out?' : 'What are you working on?') + '</h1>' +
      composer(null, planAsk ? 'For example: social media use and GPA among undergraduates in Qatar' : PLACE.home) +
      '<div class="starters">' +
      btn('door', ic('pencil') + ' Plan a survey', ' data-v="plan"', 'starter' + (planAsk ? ' on' : '')) +
      btn('q-open', ic('file') + ' Improve a questionnaire', '', 'starter') +
      btn('a-open', ic('bars') + ' Analyse results', '', 'starter') + '</div>' +
      (list.length ? '<div class="hrecent">' + list.map(function (s) {
        return '<button type="button" class="hitem" data-act="open" data-id="' + s.id + '"><span class="rt">' + esc(TA.helpers.shorten(s.name, 60)) + '</span><span class="rtag">' + V().kindTag(s) + '</span></button>';
      }).join('') + '</div>' : '') +
      '</div></section>';
  }

  function convo(S) {
    var parts = [];
    if (S.kind === 'review') parts = reviewThread(S);
    else if (S.kind === 'analyse') parts = analyseThread(S);
    else {
      var t = thread(S), lastK = {}, lastDone = -1;
      var lastS = -1, lastG = {}, lastA = -1;
      t.forEach(function (e, i) { if (e.k) lastK[e.k] = i; if (e.done) lastDone = i; if (e.s) lastS = i; if (e.g) lastG[e.g] = i; if (e.an) lastA = i; });
      // Hold everything after the first open step (specific objectives, sample size, consent) until it is confirmed.
      var holdAt = S.sub && !S.sub.done ? lastS : Infinity;
      Object.keys(lastG).forEach(function (g) { if (!gateDone(S, g) && lastG[g] < holdAt) holdAt = lastG[g]; });
      t.forEach(function (e, i) {
        if (i > holdAt && !e.u) return;
        if (e.g) { if (i === lastG[e.g]) parts.push(gateTurn(S, e.g)); }
        else if (e.an) { if (i === lastA) parts.push(analysisTurn(S)); }
        else if (e.s) { if (i === lastS) parts.push(subTurn(S)); }
        else if (e.u) parts.push(me(e.u));
        else if (e.k && lastK[e.k] === i) parts.push(stageTurn(S, e.k));
        else if (e.done && i === lastDone && S.view === 'plan') parts.push(doneTurn(S));
        else if (e.c != null && S.chat[e.c]) parts.push(chatLine(S.chat[e.c]));
      });
      if (S.busy === 'plan') parts.push(typing(BUSY.plan));
    }
    var ph = S.kind === 'review' ? PLACE.review : S.kind === 'analyse' ? PLACE.analyse : S.sub && !S.sub.done ? 'Type another specific objective to add it' : PLACE.plan;
    return '<section class="convo"><div class="cthread"><div class="cinner">' + parts.join('') + '</div></div>' +
      '<div class="cfoot">' + composer(S, ph) + '</div></section>';
  }

  // ---------- canvas ----------
  function sectionOf(k) { return k === 'constructs' ? 'questions' : k; }
  function openSection(S) {
    if (S.sub && !S.sub.done) return 'objective';
    if (S.gatesShown && !(S.size && S.size.done)) return 'size';
    if (S.gatesShown && !S.cdDone) return 'cd';
    return sectionOf(S.stage);
  }
  TA.chatFocus = function (S) {
    if (S && S.kind === 'review') { var cur = document.querySelector('.rvi.cur'); if (cur) cur.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    if (!S || S.kind || S.view === 'plan') return;
    var el = document.getElementById('cv-' + openSection(S)), box = document.querySelector('.canvas-body');
    if (el && box) box.scrollTo({ top: Math.max(0, el.offsetTop - 12), behavior: 'smooth' });
  };
  function planDoc(S) {
    var ready = function (k) { return S.loaded[k] || S.confirmed[k]; };
    var later = function (txt) { return '<p class="ghost">' + txt + '</p>'; };
    // The step being worked on in the chat is not repeated here; the canvas shows it once it is confirmed.
    var inChat = function (k) { return S.view !== 'plan' && (S.editing === k || (S.stage === k && !S.confirmed[k])) && k !== 'questions'; };
    var live = '<div class="inprog">' + DOTS + '<span>In progress in the chat</span></div>';
    var secs = [
      ['Objective', '<input class="ctl big" data-role="pobj" value="' + esc(S.objective) + '" aria-label="Objective">' +
        (S.sub && !S.sub.done ? '<div class="subo">' + live + '</div>' : chosen(S).length ? '<ol class="subo">' + chosen(S).map(function (o) { return '<li>' + esc(o.text) + '</li>'; }).join('') + '</ol>' : '')],
      ['Who you will survey', inChat('population') && !(S.sub && !S.sub.done) ? live : ready('population') ? grouped(S, 'population') : later(S.sub && !S.sub.done ? 'Comes after the specific objectives.' : 'Drafting…')],
      ['Design and sampling', inChat('design') ? live : ready('design') ? grouped(S, 'design') : later('Comes after you confirm who to survey.')],
      ['Questions', inChat('constructs') ? live : S.constructs.length && (ready('questions') || S.view === 'plan') ? V().constructBlocks(S, true)
        : S.constructs.length ? '<ol class="tlist">' + S.constructs.map(function (c) { return '<li><b>' + esc(c.name) + '</b> <span class="mute">' + esc(c.description) + '</span></li>'; }).join('') + '</ol>' + later('Questions are written after you confirm the topics.')
        : later('Comes after the design.')]
    ];
    var gOpen = function (g) { return S.gatesShown && !gateDone(S, g); };
    var qi = secs.length - 1, questionsSec = secs[qi];
    secs.splice(qi, 1);
    if (S.size || S.view === 'plan') secs.push(['Sample size', gOpen('size') ? live : (sizeSection(S) || later('Not calculated. The number of responses is set under Who you will survey.'))]);
    else secs.push(['Sample size', later('Comes after the design.')]);
    secs.push(['Consent and background questions', gOpen('cd') ? live : (S.cdDone || S.view === 'plan') ? V().consentSection(S) : later('Asked before the main questions.')]);
    secs.push(questionsSec);
    if ((ready('questions') || S.view === 'plan') && window.TPC && S.constructs.length) secs.push(['Analysis plan', analysisSection(S)]);
    if (S.view === 'plan' || ready('flags')) secs.push(['Checks', inChat('flags') ? live : V().flagsView(S) || '<p class="mute small">Nothing to flag.</p>']);
    if (S.view === 'plan') secs.push(['Ethics', V().ethicsSection(S)]);
    return '<article class="doc cdoc">' + secs.map(function (s, i) {
      var id = { 'Objective': 'objective', 'Who you will survey': 'population', 'Design and sampling': 'design', 'Sample size': 'size', 'Consent and background questions': 'cd', 'Questions': 'questions', 'Analysis plan': 'analysis', 'Checks': 'flags' }[s[0]];
      var cur = openSection(S);
      return '<section class="psec' + (S.view !== 'plan' && id === cur ? ' live' : '') + '"' + (id ? ' id="cv-' + id + '"' : '') + '><div class="pshead"><span class="sn">' + (i + 1) + '</span><h3>' + esc(s[0]) + '</h3></div>' + s[1] + '</section>';
    }).join('') + '</article>';
  }

  // The questionnaire as it stands: each question once, a dot for open problems, a tick when fixed, the current one marked.
  function reviewCanvas(R0) {
    var cur = R0.walkIds && R0.walk != null ? R0.walkIds[R0.walk] : null, lastSec = null;
    return '<div class="rvdoc">' + R0.items.map(function (it) {
      var rw = R0.rewrites[it.id] || {}, nf = TA.reviewFlags(R0, it.id).length;
      var mark = rw.status === 'accepted' ? '<span class="rvm ok">' + ic('check') + 'Fixed</span>' : nf && !it.locked ? '<span class="rvm">' + nf + (nf === 1 ? ' problem' : ' problems') + '</span>' : '';
      var head = it.section && it.section !== lastSec ? '<div class="rvsec">' + esc(it.section) + '</div>' : '';
      lastSec = it.section;
      return head + '<div class="rvi' + (it.id === cur ? ' cur' : '') + '"><span class="rvn">' + it.order + '</span><div><p>' + esc(it.text) + '</p>' + (it.options.length ? '<p class="rvo">' + esc(it.options.join(' · ')) + '</p>' : '') + '</div>' + mark + '</div>';
    }).join('') + '</div>';
  }
  function empty(icon, title, sub) {
    return '<div class="cempty"><span class="ce-i">' + ic(icon) + '</span><b>' + esc(title) + '</b><p>' + esc(sub) + '</p></div>';
  }

  function canvas(S) {
    var kind = S.kind || 'plan';
    var head, body, wide = false;
    if (kind === 'review') {
      var rr = S.review, done = rr && rr.flags && rr.flags.length && rr.ai && rr.ai.status !== 'running' && (rr.step === 'review' || rr.step === 'improve');
      head = '<div class="chl"><div class="crumb">Questionnaire</div><div class="ctitle">' + esc(S.name) + '</div></div>' +
        (done ? '<div class="chr">' + btn('q-report', ic('file') + ' What changed', '', 'btn-ghost') + btn('q-xlsform', ic('download') + ' XLSForm', '', 'btn-ghost') + btn('q-csv', ic('download') + ' CSV', '', 'btn-ghost') + btn('q-plan', 'Continue as a plan', '', 'btn-dark') + '</div>' : '');
      var R0 = S.review;
      body = !R0 || !R0.items.length ? empty('file', 'Your questionnaire appears here', 'Upload or paste it in the chat.')
        : (R0.step === 'review' || R0.step === 'improve') && R0.ai.status !== 'running' ? reviewCanvas(R0) : TA.reviewView(S);
    } else {
      var hasQ = TC.countQuestions(S.constructs) > 0;
      var tabs = kind === 'analyse' || S.view === 'plan' ? TA.workTabs(S) : '';
      head = '<div class="chl"><div class="crumb">' + (kind === 'analyse' ? 'Survey results' : 'Survey') + '</div>' +
        '<input class="ptitle" data-role="pname" value="' + esc(S.name) + '" aria-label="Name"></div>' + tabs +
        '<div class="chr">' + (kind !== 'analyse' && hasQ ? '<button type="button" class="btn-ghost" data-act="form">' + ic('eye') + ' Preview</button>' + V().exportMenu() : '') + '</div>';
      if (kind === 'analyse' && !S.data && !(S.upload && S.upload.parsed)) body = empty('bars', 'Your results appear here', 'Upload responses in the chat. You will check the columns, then see the analyses and the report.');
      else if (S.tab && S.tab !== 'plan' && (kind === 'analyse' || S.view === 'plan')) { body = TA.workView(S); wide = S.tab === 'analysis' || (S.tab === 'data' && !!S.data); }
      else body = planDoc(S);
    }
    return '<aside class="canvas' + (wide ? ' wide' : '') + '"><header class="chead' + (head.indexOf('wtabs') > -1 ? ' two' : '') + '">' + head + '</header><div class="canvas-body">' + body + '</div></aside>';
  }

  TA.chatShell = function (S) {
    if (!S) return '<div class="cw solo">' + homeConvo() + '</div>';
    var c = canvas(S);
    return '<div class="cw' + (c.indexOf('canvas wide') > -1 ? ' wide' : '') + '">' + convo(S) + c + '</div>';
  };

  // ---------- sending ----------
  TA.chatSend = function (text) {
    text = String(text || '').trim();
    if (!text) return;
    var S = TA.state();
    if (!S) { TA.start(text); return; }
    if (S.busy) return;
    if (S.kind === 'review') {
      var R0 = S.review; R0.chat = R0.chat || [];
      if (R0.step === 'upload' || !R0.items.length) { R0.paste = text; TA.reviewClick('q-readpaste', {}); return; }
      R0.chat.push({ role: 'u', text: text });
      if (R0.step === 'context' || !R0.ctx.objective) { R0.ctx.objective = text; R0.chat.push({ role: 't', text: 'Noted as the objective. It is in About on the right.' }); }
      else R0.chat.push({ role: 't', text: 'For now, change the review on the right: open a flagged question to see the suggested fix.' });
      return;
    }
    if (S.kind === 'analyse') {
      S.achat = S.achat || [];
      S.achat.push({ role: 'u', text: text });
      if (S.upload && S.upload.infer) { TA.workInput('input', { dataset: { role: 'w-goal' }, value: text }); S.achat.push({ role: 't', text: 'Got it. Press Use this data when the columns look right.' }); return; }
      S.objective = text; S.name = TA.helpers.nameFrom(text);
      if (S.data) { S.tab = 'analysis'; TA.workClick('wplan', {}); S.achat.push({ role: 't', text: 'I will suggest analyses for that question. They are on the right.' }); }
      else S.achat.push({ role: 't', text: 'Noted. Upload the responses and I will use it to choose the analyses.' });
      return;
    }
    if (S.sub && !S.sub.done) { if (!S.sub.busy) S.sub.list.push({ text: text, on: true, mine: true }); return; }
    if (S.view === 'plan') { TA.planChat(text); return; }
    push(S, { u: text });
    push(S, { k: S.stage });
    TA.prompt(S.stage, text);
  };

  // Keep the thread in step with stage moves made by the existing state functions.
  var confirm0 = TA.confirm;
  TA.confirm = function (k) {
    var S = TA.state(); if (!S || S.busy) return;
    var editing = S.editing === k;
    confirm0(k);
    S = TA.state();
    if (S.view === 'plan') { if (k === 'flags' || editing) push(S, { done: 1 }); return; }
    if (k === 'design' && !editing && !S.gatesShown && window.TPC) {
      S.gatesShown = true;
      var sug = window.TPC.analysisPlan(S).suggestPurpose;
      S.size = Object.assign({}, window.TPC.DEFAULTS, { purpose: sug, suggested: sug, done: false });
      var szf = (S.fields.population || []).filter(function (f) { return f.id === 'size'; })[0];
      S.consent.on = true; S.demo.on = true;
      push(S, { g: 'size' }); push(S, { g: 'cd' });
    }
    if (k === 'questions' && !editing && window.TPC) push(S, { an: 1 });
    if (S.stage !== k || editing) push(S, { k: S.stage });
  };
  var start0 = TA.start;
  TA.start = function (o) {
    start0(o, true);
    var S = TA.state(); if (!S || S.sub) return;
    S.sub = { list: [], busy: true, done: false };
    S.thread = null; thread(S);
    suggestSubs(S);
  };
  function rvClick(a, d) {
    var S = TA.state(); if (!S || S.kind !== 'review' || !S.review) return false;
    var R0 = S.review, todo = R0.walkIds || [];
    if (a === 'c-rvgo') { R0.walk = 0; R0.walkLog = []; R0.step = 'improve'; walkStart(S, R0); return true; }
    if (a === 'c-rvuse' || a === 'c-rvkeep') {
      var id = todo[R0.walk], it = R0.items.filter(function (x) { return x.id === id; })[0];
      if (a === 'c-rvuse') TA.reviewClick('q-accept', { id: id }); else TA.reviewClick('q-reject', { id: id });
      R0.walkLog.push({ n: it ? it.order : R0.walk + 1, used: a === 'c-rvuse' });
      R0.walk++; walkStart(S, R0); return true;
    }
    if (a === 'c-rvagain') { TA.reviewClick('q-suggest', { id: todo[R0.walk] }); return true; }
    return false;
  }
  function afterGate(S) { if (S.view === 'plan') push(S, { done: 1 }); else push(S, { k: S.stage }); }
  function gateClick(a, d) {
    var S = TA.state(); if (!S) return false;
    if (a === 'c-szset' && S.size) { var v = d.v; S.size[d.k] = d.k === 'purpose' ? v : Number(v); return true; }
    if (a === 'c-szok' && S.size) {
      var r = TA.sizeResult(S); if (!r || !r.ok) return true;
      var f = (S.fields.population || []).filter(function (x) { return x.id === 'size'; })[0];
      if (f) { f.max = Math.max(f.max || 0, r.n); f.min = Math.min(f.min || 0, r.n); f.value = r.n; }
      var reopen = S.size.ever; S.size.done = true; S.size.ever = true;
      TA.historyPush('user', 'Sample size: ' + r.justification);
      if (reopen) afterGate(S);
      return true;
    }
    if (a === 'c-szskip' && S.size) { var re = S.size.ever; S.size.done = true; S.size.ever = true; S.size.skipped = true; if (re) afterGate(S); return true; }
    if (a === 'c-cdok') { var again = S.cdEver; S.cdDone = true; S.cdEver = true; if (again) afterGate(S); return true; }
    if (a === 'c-gedit') {
      if (S.busy) return true;
      if (d.g === 'size') S.size.done = false; else S.cdDone = false;
      push(S, { g: d.g }); return true;
    }
    return false;
  }
  function subClick(a, d) {
    var S = TA.state(); if (!S || !S.sub) return false;
    var sub = S.sub;
    if (a === 'c-subtog') { var o = sub.list[Number(d.i)]; if (o) o.on = !o.on; return true; }
    if (a === 'c-subre') { if (!sub.busy) suggestSubs(S); return true; }
    if (a === 'c-subedit') { if (S.busy) return true; sub.done = false; push(S, { s: 1 }); return true; }
    if (a === 'c-subok') {
      if (!chosen(S).length) return true;
      sub.list = sub.list.filter(function (o) { return o.text.trim(); });
      var first = !sub.ever;
      sub.done = true; sub.ever = true;
      TA.historyPush('user', 'Specific objectives: ' + chosen(S).map(function (o) { return o.text; }).join(' | '));
      if (first) { push(S, { k: 'population' }); TA.draftPopulation(); }
      else if (S.view === 'plan') push(S, { done: 1 });
      else push(S, { k: S.stage });
      return true;
    }
    return false;
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-act^="c-"]');
    if (!el || el.disabled) return;
    var a = el.getAttribute('data-act');
    if (subClick(a, el.dataset) || gateClick(a, el.dataset) || rvClick(a, el.dataset)) TA.render();
  });
  document.addEventListener('change', function (e) {
    var t = e.target, S = TA.state();
    if (!S || !S.size || !t.dataset || t.dataset.role !== 'c-sz') return;
    S.size[t.dataset.k] = t.value === '' ? '' : Number(t.value);
    setTimeout(TA.render, 0);
  });
  document.addEventListener('input', function (e) {
    var t = e.target, S = TA.state();
    if (!S || !S.sub || !t.dataset) return;
    if (t.dataset.role === 'c-subtext') { var o = S.sub.list[Number(t.dataset.i)]; if (o) o.text = t.value; TA.autosize(t); }
  });
  document.addEventListener('keydown', function (e) {
    var t = e.target, S = TA.state();
    if (!S || !S.sub || !t.dataset || t.dataset.role !== 'c-subadd' || e.key !== 'Enter') return;
    e.preventDefault();
    var v = t.value.trim(); if (!v) return;
    S.sub.list.push({ text: v, on: true, mine: true });
    TA.render();
    var again = document.querySelector('[data-role="c-subadd"]'); if (again) again.focus();
  });
  TA.chatEdit = function (k) {
    var S = TA.state(); if (!S || S.busy) return;
    S.editing = k; push(S, { k: k });
  };
})();
