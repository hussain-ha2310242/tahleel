/* Workspace rendering. Pure functions of TA.state(). Re-rendered on explicit actions only, so typing keeps focus. */
(function () {
  var TC = window.TC, TA = window.TA, ic = window.TI.ic, esc = TC.esc;

  var PROMPTS = {
    population: 'Set the fields, or describe a different population below.',
    design: 'Choose the study type and sampling method. Each part has its own options.',
    constructs: 'Each topic is one thing you want to measure, such as trust or satisfaction (researchers call these constructs). Questions are written after you confirm.',
    questions: 'Review each question. Response types and time update as you edit.',
    flags: 'Things to check before you finish. Fix them in the plan, or ask about one below.'
  };
  var PH = {
    population: 'Describe a different population, or change one field',
    design: 'For example: cluster sample by course section',
    constructs: 'For example: add a topic on sleep, or remove one',
    questions: 'Make the questions shorter, or change a response type',
    flags: 'Ask about a flag, or regenerate the flags'
  };
  var CAT_ICON = { wording: 'type', sampling: 'layers', statistics: 'hash', risk: 'flag' };
  var CAT_LABEL = { wording: 'Wording', sampling: 'Sampling', statistics: 'Statistics', risk: 'Risk' };
  var DOTS = '<span class="dots"><span></span><span></span><span></span></span>';

  function dv(v) {
    if (Array.isArray(v)) return v.length === 2 && typeof v[0] === 'number' ? v[0] + ' – ' + v[1] : v.join(', ');
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    return String(v);
  }
  function getF(S, st, id) { return (S.fields[st] || []).filter(function (f) { return f.id === id; })[0] || { id: '', value: '' }; }
  function shorten(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n).trim() + '…' : s; }
  function flagsAll(S) { return S.aiFlags.concat(TC.localFlags(S)); }

  // Three jobs. Plan opens the objective prompt; Improve and Analyse open their own workspaces.
  var DOORS = [
    ['door', 'plan', 'pencil', 'Plan a new survey', 'Start from your research idea. Tahleel drafts who to ask, how many and the questions; you export the form.'],
    ['q-open', 'improve', 'file', 'Improve a questionnaire', 'Upload a Word file, an XLSForm or a CSV, or paste the questions. See the problems and approve fixes.'],
    ['a-open', 'analyse', 'bars', 'Analyse survey results', 'Upload responses as a CSV. Check data quality, run the right tests and draft the report.']
  ];
  var EXAMPLES = [
    'Social media use and GPA among undergraduate students in Qatar',
    'Patient satisfaction with primary health care centres in Doha',
    'How university students use AI tools for their projects'
  ];
  function kindTag(s) {
    if (s.kind === 'review') return 'Questionnaire';
    if (s.kind === 'analyse') return 'Analysis';
    return s.view === 'plan' ? 'Plan' : 'Draft';
  }

  function homeRecent() {
    var list = TA.sessions().slice(0, 6);
    if (!list.length) return '';
    return '<div class="hrecent"><div class="rlabel">Recent</div>' + list.map(function (s) {
      return '<button type="button" class="hitem" data-act="open" data-id="' + s.id + '" title="' + esc(s.objective) + '"><span class="rt">' + esc(shorten(s.name, 60)) + '</span><span class="rtag">' + kindTag(s) + '</span></button>';
    }).join('') + '</div>';
  }

  function homeView() {
    if (TA.ui.home === 'plan') {
      return '<div class="home rise">' +
        '<h1 class="home-title">What do you want to find out?</h1>' +
        '<form class="composer" id="home-form">' +
        '<textarea id="obj" rows="1" aria-label="Research objective"></textarea>' +
        '<button type="submit" class="go" aria-label="Start" title="Start">' + ic('arrowUp') + '</button></form>' +
        '<p class="hint">One sentence is enough: who you want to study and what about them. You can change everything later.</p>' +
        '<div class="examples"><span class="mute">Examples</span>' + EXAMPLES.map(function (x) {
          return '<button type="button" class="exchip" data-act="example" data-v="' + esc(x) + '">' + esc(x) + '</button>';
        }).join('') + '</div></div>';
    }
    return '<div class="home wide rise">' +
      '<h1 class="home-title">What are you working on?</h1>' +
      '<div class="doors">' + DOORS.map(function (d) {
        return '<button type="button" class="door" data-act="' + d[0] + '" data-v="' + d[1] + '"><span class="di">' + ic(d[2]) + '</span>' +
          '<b>' + esc(d[3]) + '</b><span class="dd">' + esc(d[4]) + '</span><span class="dgo">' + ic('arrowR') + '</span></button>';
      }).join('') + '</div>' + homeRecent() + '</div>';
  }

  function progressBar(S) {
    var cur = TC.STAGES.indexOf(S.stage);
    var done = TC.STAGES.filter(function (k) { return S.confirmed[k]; }).length;
    var steps = TC.STAGES.map(function (k, i) {
      var cls = (S.confirmed[k] ? ' done' : '') + (i === cur ? ' cur' : '') + (i > cur ? ' future' : '');
      var mark = S.confirmed[k] ? ic('check') : '<b>' + (i + 1) + '</b>';
      return '<button class="rstep' + cls + '" data-act="jump" data-k="' + k + '"' + (i > cur ? ' disabled' : '') + '>' + mark + '<span>' + esc(TC.STAGE_SHORT[k]) + '</span></button>';
    }).join('');
    return '<div class="progress"><nav class="rsteps" aria-label="Steps">' + steps + '</nav>' +
      '<div class="pbar"><i style="width:' + (done / TC.STAGES.length * 100) + '%"></i></div></div>';
  }

  function summary(S, k) {
    if (k === 'population') { var w = getF(S, 'population', 'who').value, lv = getF(S, 'population', 'level').value; return [w, lv].filter(function (x) { return x !== '' && x != null; }).map(dv).join(' · '); }
    if (k === 'design') return dv(getF(S, 'design', 'studyType').value) + ' · ' + dv(getF(S, 'design', 'method').value);
    if (k === 'constructs') return S.constructs.length + (S.constructs.length === 1 ? ' topic' : ' topics');
    if (k === 'questions') return TC.countQuestions(S.constructs) + ' questions · ' + TC.fmtTime(TC.totalSeconds(S.constructs));
    var nf = flagsAll(S).length;
    return nf + (nf === 1 ? ' thing to check' : ' things to check');
  }

  // Short option lists show as pills (one click). Long lists stay a dropdown.
  function asPills(f) {
    if (f.type === 'tiles') return true;
    return f.type === 'select' && f.options.length <= 6 && f.options.every(function (o) { return String(o).length <= 34; });
  }

  function fieldHTML(f) {
    var attrs = 'data-fid="' + f.id + '" data-fst="' + f.stage + '"';
    var lab = esc(f.label);
    var ctl = '';
    if (f.type === 'text') ctl = '<input class="ctl" data-role="field" data-kind="text" ' + attrs + ' value="' + esc(f.value) + '" aria-label="' + lab + '">';
    else if (f.type === 'number') ctl = '<input class="ctl num" type="number" data-role="field" data-kind="number" ' + attrs + ' value="' + esc(f.value) + '" min="' + f.min + '" max="' + f.max + '" aria-label="' + lab + '">';
    else if (f.type === 'stepper') ctl = '<div class="stepper"><button type="button" data-act="step" ' + attrs + ' data-d="-1" aria-label="Decrease ' + lab + '">−</button>' +
      '<input class="sv" type="number" data-role="field" data-kind="number" ' + attrs + ' value="' + esc(f.value) + '" min="' + f.min + '" max="' + f.max + '" aria-label="' + lab + '">' +
      '<button type="button" data-act="step" ' + attrs + ' data-d="1" aria-label="Increase ' + lab + '">+</button></div>';
    else if (asPills(f)) ctl = '<div class="pills" role="radiogroup" aria-label="' + lab + '">' + f.options.map(function (o) {
      var on = o === f.value;
      return '<button type="button" role="radio" aria-checked="' + on + '" class="popt' + (on ? ' on' : '') + '" data-act="tile" ' + attrs + ' data-v="' + esc(o) + '">' + esc(o) + '</button>';
    }).join('') + '</div>';
    else if (f.type === 'select') ctl = '<select class="ctl" data-role="field" data-kind="select" ' + attrs + ' aria-label="' + lab + '">' + f.options.map(function (o) { return '<option' + (o === f.value ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>';
    else if (f.type === 'chips' || f.type === 'multiselect') ctl = '<div class="chips">' + f.options.map(function (o) {
      var on = f.value.indexOf(o) > -1;
      return '<button type="button" class="chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-act="toggle" ' + attrs + ' data-v="' + esc(o) + '">' + esc(o) + '</button>';
    }).join('') + (f.type === 'chips' ? '<input class="chipadd" data-role="chipadd" ' + attrs + ' placeholder="+ Add" aria-label="Add to ' + lab + '" size="6">' : '') + '</div>';
    else if (f.type === 'range') ctl = '<div class="rng"><input class="ctl rn" type="number" data-role="range" data-i="0" ' + attrs + ' min="' + f.min + '" max="' + f.max + '" value="' + f.value[0] + '" aria-label="' + lab + ' from">' +
      '<span class="mute">to</span><input class="ctl rn" type="number" data-role="range" data-i="1" ' + attrs + ' min="' + f.min + '" max="' + f.max + '" value="' + f.value[1] + '" aria-label="' + lab + ' to">' +
      (f.id === 'age' ? '<span class="mute">years</span>' : '') + '</div>';
    else if (f.type === 'toggle') ctl = '<button type="button" class="switch' + (f.value ? ' on' : '') + '" data-act="switch" ' + attrs + ' role="switch" aria-checked="' + !!f.value + '" aria-label="' + lab + '"><span></span></button>';
    return '<div class="frow"><div class="flab">' + lab + '</div><div class="fctl">' + ctl + '</div></div>';
  }

  function questionRow(c, q, n) {
    var r = TC.RESPONSE[q.responseType];
    var ids = 'data-cid="' + c.id + '" data-qid="' + q.id + '"';
    var sel = '<select class="qtype" data-role="qtype" ' + ids + ' aria-label="Response type">' + TC.RESPONSE_KEYS.map(function (k) {
      return '<option value="' + k + '"' + (k === q.responseType ? ' selected' : '') + '>' + esc(TC.RESPONSE[k].label) + '</option>';
    }).join('') + '</select>';
    var mark = q.reworded ? '<span class="reword">Reworded · <button type="button" class="link" data-act="unreword" ' + ids + '>Undo</button></span>' : '';
    var opts = '';
    if (r.choice) {
      opts = '<div class="qopts">' + q.options.map(function (o, i) {
        return '<span class="oc"><input class="oin" data-role="opt" data-i="' + i + '" ' + ids + ' value="' + esc(o) + '" size="' + Math.max(3, String(o).length) + '" aria-label="Option ' + (i + 1) + '">' +
          '<button type="button" class="ox" data-act="optdel" data-i="' + i + '" ' + ids + ' aria-label="Remove option ' + (i + 1) + '">' + ic('x') + '</button></span>';
      }).join('') + '<button type="button" class="oc oadd" data-act="optadd" ' + ids + ' aria-label="Add option">' + ic('plus') + '</button></div>';
    } else if (r.opts) {
      opts = '<div class="qscale">' + esc(q.options.join(' · ')) + '</div>';
    }
    return '<div class="q"><span class="qn">' + n + '</span><div class="qb">' +
      '<textarea class="qtext" rows="1" data-role="qtext" ' + ids + ' aria-label="Question ' + n + '">' + esc(q.text) + '</textarea>' +
      '<div class="qmeta">' + sel + '<span class="time">' + TC.estSeconds(q) + ' sec</span>' + mark + '<span class="grow"></span>' +
      '<button type="button" class="icon-btn sm qdel" data-act="qdel" ' + ids + ' aria-label="Remove question ' + n + '" title="Remove">' + ic('trash') + '</button></div>' +
      opts + '</div></div>';
  }

  // Number of questions Groq writes for this construct (1 to 6). Local only until the next Groq call.
  function countStepper(c) {
    var n = TA.qCount(c);
    return '<span class="qcount" title="Questions to generate">' +
      '<button type="button" data-act="qcount" data-cid="' + c.id + '" data-d="-1"' + (n <= 1 ? ' disabled' : '') + ' aria-label="Fewer questions for ' + esc(c.name) + '">−</button>' +
      '<b>' + n + '</b><span>' + (n === 1 ? 'question' : 'questions') + '</span>' +
      '<button type="button" data-act="qcount" data-cid="' + c.id + '" data-d="1"' + (n >= 6 ? ' disabled' : '') + ' aria-label="More questions for ' + esc(c.name) + '">+</button></span>';
  }

  function constructsEditor(S) {
    return '<div class="clist">' + S.constructs.map(function (c, i) {
      return '<div class="crow"><span class="qn">' + (i + 1) + '</span><div class="cb">' +
        '<input class="cname" data-role="cname" data-cid="' + c.id + '" value="' + esc(c.name) + '" aria-label="Topic name">' +
        '<input class="cdesc" data-role="cdesc" data-cid="' + c.id + '" value="' + esc(c.description) + '" placeholder="What exactly you want to know about it" aria-label="Description"></div>' +
        countStepper(c) +
        '<button type="button" class="icon-btn sm qdel" data-act="cdel" data-cid="' + c.id + '" aria-label="Remove ' + esc(c.name) + '" title="Remove">' + ic('trash') + '</button></div>';
    }).join('') + '</div><button type="button" class="text-btn" data-act="cadd">' + ic('plus') + ' Topic</button>';
  }

  // One block per construct: name, description, numbered questions. Used in the questions stage and the plan.
  function constructBlocks(S, removable) {
    var n = 0;
    return S.constructs.map(function (c) {
      return '<div class="cblock"><div class="chead">' +
        '<input class="cname" data-role="cname" data-cid="' + c.id + '" value="' + esc(c.name) + '" aria-label="Topic name">' +
        (c.busy ? DOTS : '') + '<span class="grow"></span>' + countStepper(c) +
        '<button type="button" class="icon-btn sm" data-act="regenc" data-cid="' + c.id + '" title="Regenerate questions" aria-label="Regenerate questions for ' + esc(c.name) + '">' + ic('refresh') + '</button>' +
        (removable ? '<button type="button" class="icon-btn sm" data-act="cdel" data-cid="' + c.id + '" title="Remove topic" aria-label="Remove ' + esc(c.name) + '">' + ic('trash') + '</button>' : '') + '</div>' +
        '<input class="cdesc" data-role="cdesc" data-cid="' + c.id + '" value="' + esc(c.description) + '" placeholder="What exactly you want to know about it" aria-label="Description">' +
        '<div class="qlist">' + c.questions.map(function (q) { n++; return questionRow(c, q, n); }).join('') + '</div>' +
        '<button type="button" class="text-btn" data-act="qadd" data-cid="' + c.id + '">' + ic('plus') + ' Question</button></div>';
    }).join('') + (removable ? '<button type="button" class="text-btn" data-act="cadd">' + ic('plus') + ' Topic</button>' : '');
  }

  function flagsView(S) {
    var all = flagsAll(S);
    var h = '';
    ['wording', 'sampling', 'statistics', 'risk'].forEach(function (cat) {
      var items = all.filter(function (f) { return f.category === cat; });
      if (!items.length) return;
      h += '<div class="fgroup"><div class="fghead">' + ic(CAT_ICON[cat]) + '<span>' + CAT_LABEL[cat] + '</span><span class="count">' + items.length + '</span></div>' +
        items.map(function (f) {
          return '<div class="flag"><div class="ft"><b>' + esc(f.title) + '</b>' + (f.construct ? '<span class="fc">' + esc(f.construct) + '</span>' : '') + '</div><p>' + esc(f.detail) + '</p></div>';
        }).join('') + '</div>';
    });
    return h;
  }

  function stageBody(S, k) {
    if (k === 'population' || k === 'design') {
      var subs = S.subSteps[k] || [];
      var active = S.subActive[k] || (subs[0] && subs[0].id);
      var tabs = subs.length ? '<div class="subtabs" role="tablist">' + subs.map(function (s, i) {
        return '<button type="button" role="tab" class="subtab' + (s.id === active ? ' on' : '') + '" data-act="sub" data-k="' + k + '" data-id="' + s.id + '"><span class="sx">' + (i + 1) + '</span>' + esc(s.label) + '</button>';
      }).join('') + '</div>' : '';
      var fs = (S.fields[k] || []).filter(function (f) { return !subs.length || f.sub === active; });
      return tabs + (fs.length ? '<div class="fstack">' + fs.map(fieldHTML).join('') + '</div>' : '<p class="mute small">No fields in this part.</p>');
    }
    if (k === 'constructs') return constructsEditor(S);
    if (k === 'questions') return constructBlocks(S, false);
    return flagsView(S);
  }

  function promptBar(S, k) {
    return '<form class="sbar" data-k="' + k + '"><input name="t" placeholder="' + esc(PH[k]) + '" autocomplete="off" aria-label="Request a change">' +
      '<button type="button" class="icon-btn" data-act="regen" data-k="' + k + '" title="Regenerate" aria-label="Regenerate">' + ic('refresh') + '</button>' +
      (S.undo.length ? '<button type="button" class="icon-btn" data-act="undo" title="Undo last AI change" aria-label="Undo">' + ic('undo') + '</button>' : '') +
      '<button type="submit" class="icon-btn solid" aria-label="Send" title="Send">' + ic('arrowUp') + '</button></form>';
  }

  function stageCard(S, k) {
    var title = TC.STAGE_TITLE[k], n = TC.STAGES.indexOf(k) + 1;
    var editing = S.editing === k;
    if (S.confirmed[k] && !editing) {
      return '<section class="sdone rise" id="st-' + k + '"><div class="srow"><span class="tickc">' + ic('check') + '</span><b>' + esc(title) + '</b><span class="sum">' + esc(summary(S, k)) + '</span><span class="grow"></span>' +
        '<button type="button" class="icon-btn" data-act="reopen" data-k="' + k + '" aria-label="Edit ' + esc(title) + '" title="Edit">' + ic('pencil') + '</button></div></section>';
    }
    var busy = S.busy === k;
    var body = busy
      ? '<div class="skel"><i></i><i></i><i class="s"></i></div><p class="busytxt">Working on the next step ' + DOTS + '</p>'
      : stageBody(S, k);
    var warn = !busy && S.warn && S.warn[k] && S.notes[k];
    var note = !busy && S.notes[k] && !warn ? '<p class="note">' + esc(S.notes[k]) + '</p>' : '';
    var top = warn ? '<p class="note warn">' + ic('flag') + '<span>' + esc(S.notes[k]) + '</span></p>' : '';
    var subs = (k === 'population' || k === 'design') ? (S.subSteps[k] || []) : [];
    var nav = '';
    if (!busy && subs.length > 1) {
      var at = Math.max(0, subs.map(function (x) { return x.id; }).indexOf(S.subActive[k] || subs[0].id));
      nav = '<div class="subnav" role="group" aria-label="Sub-sections">' +
        '<button type="button" class="icon-btn sm" data-act="subnav" data-k="' + k + '" data-d="-1"' + (at === 0 ? ' disabled' : '') + ' aria-label="Previous part" title="Previous part">' + ic('chevronL') + '</button>' +
        '<span class="subpos">' + (at + 1) + '/' + subs.length + '</span>' +
        '<button type="button" class="icon-btn sm" data-act="subnav" data-k="' + k + '" data-d="1"' + (at === subs.length - 1 ? ' disabled' : '') + ' aria-label="Next part" title="Next part">' + ic('chevronR') + '</button></div>';
    }
    var conf = busy ? DOTS : '<button type="button" class="icon-btn solid" data-act="confirm" data-k="' + k + '" aria-label="' + (editing ? 'Save' : 'Confirm and continue') + '" title="' + (editing ? 'Save' : (k === 'flags' ? 'Confirm and open the plan' : 'Confirm and continue')) + '">' + ic('check') + '</button>';
    return '<section class="stage rise" id="st-' + k + '"><div class="shead"><span class="num">' + n + '</span><h2>' + esc(title) + '</h2><span class="grow"></span>' + nav + conf + '</div>' +
      '<p class="lead">' + esc(PROMPTS[k]) + '</p>' + top + body + note + (busy ? '' : promptBar(S, k)) + '</section>';
  }

  function flowView(S) {
    var idx = TC.STAGES.indexOf(S.stage);
    var cards = TC.STAGES.filter(function (k, i) { return i <= idx; }).map(function (k) { return stageCard(S, k); }).join('');
    return progressBar(S) + '<div class="flow"><div class="you rise">' + esc(S.objective) + '</div>' + cards +
      '<p class="foot">Confirm each step to continue. Edit any step later.</p></div>';
  }

  // Export: the four ways a plan leaves Tahleel. A <details> menu, closed by any click outside it (app-main.js).
  function exportMenu() {
    var row = function (v, icon, title, sub) { return '<button type="button" class="mitem" data-act="pexport" data-v="' + v + '">' + ic(icon) + '<span><b>' + title + '</b><em>' + sub + '</em></span></button>'; };
    return '<details class="menu"><summary class="btn-dark">' + ic('download') + ' Export</summary><div class="mpop" role="menu">' +
      row('xlsform', 'grid', 'Kobo or ODK form', 'XLSForm (.xlsx), ready to upload') +
      row('gform', 'file', 'Google Form', 'A script that builds the form in your Google account') +
      row('doc', 'eye', 'Questionnaire (print or PDF)', 'A clean paper version for respondents') +
      row('plan', 'file', 'Study plan (print or PDF)', 'Objectives, sample size, analysis plan and the questionnaire') +
      row('csv', 'list', 'Questions as CSV', 'For a spreadsheet, or to check the wording again') +
      '</div></details>';
  }

  function planView(S) {
    var analyse = S.kind === 'analyse';
    var head = '<header class="phead"><div class="phl"><div class="crumb">' + (analyse ? 'Survey results' : 'Survey plan') + '</div>' +
      '<input class="ptitle" data-role="pname" value="' + esc(S.name) + '" aria-label="' + (analyse ? 'Name' : 'Plan name') + '"></div>' +
      TA.workTabs(S) +
      '<div class="phr">' + (analyse ? '' :
      '<button type="button" class="btn-ghost" data-act="form">' + ic('eye') + ' Form preview</button>' + exportMenu()) +
      '</div></header>';
    if (S.tab && S.tab !== 'plan') return head + TA.workView(S);
    var secs = [
      ['Objective', '<input class="ctl big" data-role="pobj" value="' + esc(S.objective) + '" aria-label="Objective">'],
      ['Who you will survey', '<div class="fstack">' + (S.fields.population || []).map(fieldHTML).join('') + '</div>'],
      ['Design and sampling', '<div class="fstack">' + (S.fields.design || []).map(fieldHTML).join('') + '</div>'],
      ['Topics and questions', constructBlocks(S, true)],
      ['Checks', flagsView(S)],
      ['Consent and demographics', consentSection(S)],
      ['Ethics', ethicsSection(S)]
    ];
    var doc = secs.map(function (s, i) {
      return '<section class="psec"><div class="pshead"><span class="sn">' + (i + 1) + '</span><h3>' + esc(s[0]) + '</h3></div>' + s[1] + '</section>';
    }).join('');
    var msgs = S.chat.map(function (m) { return '<div class="bub ' + (m.role === 'u' ? 'me' : 'bot') + '">' + esc(m.text) + '</div>'; }).join('') +
      (S.busy === 'plan' ? '<div class="bub bot">' + DOTS + '</div>' : '');
    if (!S.chat.length && S.busy !== 'plan') msgs = '<div class="chempty"><p>Ask for a change in plain words, or ask why something is in the plan. You can also edit any text on the left directly.</p>' +
      ['Make the questions shorter', 'Add a question about sleep', 'Why this sampling method?'].map(function (x) { return '<button type="button" class="exchip" data-act="ask" data-v="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>';
    var chat = '<aside class="chat"><div class="chhead">Edit with Tahleel</div><div class="chmsgs" id="chm">' + msgs + '</div>' +
      '<form class="chform" id="plan-form"><input name="t" placeholder="Ask for a change, or a question" autocomplete="off" aria-label="Ask for a change">' +
      '<button type="button" class="icon-btn" data-act="regen" data-k="questions" title="Regenerate questions" aria-label="Regenerate questions">' + ic('refresh') + '</button>' +
      (S.undo.length ? '<button type="button" class="icon-btn" data-act="undo" title="Undo last AI change" aria-label="Undo">' + ic('undo') + '</button>' : '') +
      '<button type="submit" class="icon-btn solid" aria-label="Send" title="Send">' + ic('arrowUp') + '</button></form></aside>';
    return head + '<div class="pgrid"><article class="doc">' + doc + '</article>' + chat + '</div>';
  }

  // What the ethics committee will ask about, from the plan itself. Tahleel never says a study is approved.
  function ethicsNotes(S) {
    var age = (S.fields.population || []).filter(function (f) { return f.id === 'age'; })[0];
    var text = [S.objective].concat(S.constructs.map(function (c) { return c.name + ' ' + c.description + ' ' + c.questions.map(function (q) { return q.text; }).join(' '); })).join(' ');
    var notes = ['Studies with people need approval, or a written exemption, from an ethics committee (IRB) before you collect data. Tahleel cannot give that approval.'];
    if (age && Array.isArray(age.value) && age.value[0] < 18) notes.push('Some participants may be under 18. The committee will expect parental consent and the young person\'s own agreement.');
    if (/\b(health|patient|clinic|hospital|diabet|depress|anxiety|mental|disease|illness|medication|pregnan|smok|weight|bmi)\w*/i.test(text)) notes.push('The questions touch on health. Treat the answers as sensitive data: say who can see them, where they are stored and when they are deleted.');
    if (!S.consent.on) notes.push('There is no consent statement yet. Turn it on so respondents agree before they start.');
    if (S.demo.on && S.demo.items.indexOf('nationality') > -1) notes.push('Nationality in a small group can identify people. Report it only for groups of five or more.');
    return notes;
  }
  function ethicsSection(S) {
    var age = (S.fields.population || []).filter(function (f) { return f.id === 'age'; })[0];
    var text = [S.objective].concat(S.constructs.map(function (c) { return c.name + ' ' + c.description + ' ' + c.questions.map(function (q) { return q.text; }).join(' '); })).join(' ');
    var notes = ['Studies with people need approval, or a written exemption, from an ethics committee (IRB) before you collect data. Tahleel cannot give that approval.'];
    if (age && Array.isArray(age.value) && age.value[0] < 18) notes.push('Some participants may be under 18. The committee will expect parental consent and the young person\'s own agreement.');
    if (/\b(health|patient|clinic|hospital|diabet|depress|anxiety|mental|disease|illness|medication|pregnan|smok|weight|bmi)\w*/i.test(text)) notes.push('The questions touch on health. Treat the answers as sensitive data: say who can see them, where they are stored and when they are deleted.');
    if (!S.consent.on) notes.push('There is no consent statement yet. Turn it on above so respondents agree before they start.');
    if (S.demo.on && S.demo.items.indexOf('nationality') > -1) notes.push('Nationality in a small group can identify people. Report it only for groups of five or more.');
    return '<ul class="ethics">' + notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';
  }

  // Optional consent statement and demographic items. Local edits only.
  function consentSection(S) {
    var c = S.consent, d = S.demo;
    var sw = function (on, act, label) {
      return '<button type="button" class="switch' + (on ? ' on' : '') + '" data-act="' + act + '" role="switch" aria-checked="' + on + '" aria-label="' + label + '"><span></span></button>';
    };
    var h = '<div class="fstack">' +
      '<div class="frow"><div class="flab">Consent</div><div class="fctl"><div class="optrow2">' + sw(c.on, 'consent', 'Consent statement') +
      '<span class="mute small">' + (c.on ? 'Shown first, with a required "I agree" question.' : 'Off') + '</span></div>' +
      (c.on ? '<label class="txlab">English</label><textarea class="ctl tx" rows="3" data-role="consent" data-lang="en" aria-label="Consent text in English">' + esc(c.text) + '</textarea>' +
        '<label class="txlab">Arabic</label><textarea class="ctl tx" rows="3" dir="rtl" lang="ar" data-role="consent" data-lang="ar" aria-label="Consent text in Arabic">' + esc(c.textAr) + '</textarea>' : '') +
      '</div></div>' +
      '<div class="frow"><div class="flab">Background questions</div><div class="fctl"><div class="optrow2">' + sw(d.on, 'demo', 'Demographic questions') +
      '<span class="mute small">' + (d.on ? d.items.length + ' items, asked right after consent, before the main questions.' : 'Off') + '</span></div>' +
      (d.on ? '<div class="chips dchips">' + TC.DEMOGRAPHICS.map(function (x) {
        var on = d.items.indexOf(x.id) > -1;
        return '<button type="button" class="chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-act="demoitem" data-v="' + x.id + '">' + esc(x.label) + (x.country ? ' <em>all countries</em>' : '') + '</button>';
      }).join('') + '</div>' : '') +
      '</div></div></div>';
    return h;
  }

  // Respondent widget. opts: the option labels to show (English or Arabic).
  function widget(q, opts, ar) {
    var t = q.responseType;
    if (t === 'likert5' || t === 'likert7') return '<div class="scale lk" style="--n:' + opts.length + '">' + opts.map(function (o) { return '<span class="sc">' + esc(o) + '</span>'; }).join('') + '</div>';
    if (t === 'single') return '<div class="choices">' + opts.map(function (o) { return '<span class="ch"><i class="radio"></i>' + esc(o) + '</span>'; }).join('') + '</div>';
    if (t === 'multi') return '<div class="choices">' + opts.map(function (o) { return '<span class="ch"><i class="box"></i>' + esc(o) + '</span>'; }).join('') + '</div>';
    if (t === 'rating0_10') { var r = []; for (var i = 0; i <= 10; i++) r.push('<span class="sc">' + i + '</span>'); return '<div class="scale num">' + r.join('') + '</div>'; }
    if (t === 'yesno') return '<div class="scale">' + (ar ? TC.AR_SCALE.yesno : ['Yes', 'No']).map(function (o) { return '<span class="sc">' + o + '</span>'; }).join('') + '</div>';
    if (t === 'numeric') return '<div class="inputbox">' + (ar ? TC.AR_UI.number : 'Enter a number') + '</div>';
    return '<div class="inputbox tall">' + (ar ? TC.AR_UI.open : 'Respondent writes here') + '</div>';
  }

  function formModal(S) {
    var want = S.lang === 'ar';
    var ready = want && S.formAr && S.formAr.sig === TC.formSig(S.constructs);
    var ar = !!ready;
    var tr = ar ? S.formAr.constructs : null;
    var n = 0;
    var body = S.constructs.map(function (c, ci) {
      var tc = tr && tr[ci] || {};
      return '<div class="fsec-h">' + esc(ar && tc.name ? tc.name : c.name) + '</div>' + c.questions.map(function (q, qi) {
        n++;
        var tq = tc.questions && tc.questions[qi] || {};
        var opts = q.options;
        if (ar) {
          if (TC.AR_SCALE[q.responseType]) opts = TC.AR_SCALE[q.responseType];
          else if (Array.isArray(tq.options) && tq.options.length === q.options.length) opts = tq.options;
        }
        return '<div class="fq"><div class="fqt"><span class="qn">' + n + '</span>' + esc(ar && tq.text ? tq.text : q.text) + '</div>' + widget(q, opts, ar) + '</div>';
      }).join('');
    }).join('');
    var pre = '', post = '';
    if (S.consent.on) {
      pre = '<div class="fsec-h">' + (ar ? TC.AR_UI.consent : 'Consent') + '</div><div class="fq consent"><p class="ctext">' + esc(ar ? S.consent.textAr : S.consent.text) + '</p>' +
        '<div class="fqt">' + esc(ar ? TC.CONSENT_Q.ar : TC.CONSENT_Q.en) + ' <span class="req" aria-hidden="true">*</span></div>' +
        widget({ responseType: 'yesno' }, null, ar) + '</div>';
    }
    if (S.demo.on && S.demo.items.length) {
      post = '<div class="fsec-h">' + (ar ? TC.AR_UI.about : 'About you') + '</div>' + S.demo.items.map(function (id) {
        var it = TC.demoItem(id);
        if (!it) return '';
        n++;
        var lab = ar ? it.labelAr : it.label;
        var ctl = it.country
          ? '<select class="ctl cselect" aria-label="' + esc(lab) + '"><option>' + (ar ? TC.AR_UI.country : 'Select a country') + '</option>' + TC.countries(ar ? 'ar' : 'en').map(function (c) { return '<option>' + esc(c.name) + '</option>'; }).join('') + '</select>'
          : widget({ responseType: 'single' }, ar ? it.optionsAr : it.options, ar);
        return '<div class="fq demo"><div class="fqt"><span class="qn">' + n + '</span>' + esc(lab) + '</div>' + ctl + '</div>';
      }).join('');
    }
    body = pre + body + post;
    var status = '';
    if (want && S.busy === 'translate') status = '<div class="fstatus">Translating the form into Arabic ' + DOTS + '</div>';
    else if (want && !ready) status = '<div class="fstatus">' + esc(S.formArError || 'The Arabic version is out of date.') + ' <button type="button" class="link" data-act="lang" data-v="ar">Translate again</button></div>';
    var sec = TC.totalSeconds(S.constructs) + TC.extraSeconds(S);
    return '<div class="scrim" data-scrim="1"><div class="modal formprev" role="dialog" aria-modal="true" aria-label="Form preview">' +
      '<div class="mhead"><div><div class="mini">Form preview</div><h2 class="serif">' + esc(S.name) + '</h2></div>' +
      '<button type="button" class="icon-btn" data-act="closemodal" aria-label="Close">' + ic('x') + '</button></div>' +
      '<div class="ftabs"><span class="mute small">How respondents will see it. Use Export to make the real form.</span>' +
      '<span class="grow"></span><div class="seg" role="group" aria-label="Form language" title="Language of the form respondents see">' +
      '<button type="button" class="' + (!want ? 'on' : '') + '" data-act="lang" data-v="en">EN</button>' +
      '<button type="button" class="' + (want ? 'on' : '') + '" data-act="lang" data-v="ar">عربي</button></div></div>' +
      status +
      (window.TX && window.TX.preview ? '<div class="fbody fpwrap">' + window.TX.preview(S, ar ? 'ar' : 'en') + '</div>' : '<div class="fbody' + (ar ? ' rtl' : '') + '"' + (ar ? ' dir="rtl" lang="ar"' : '') + '>' + body + '</div>') +
      '<div class="mfoot"' + (ar ? ' dir="rtl"' : '') + '><span class="mute">' + (ar ? TC.AR_UI.questions + ': ' + n + ' · ' + TC.fmtTimeAr(sec) : n + ' questions · ' + esc(TC.fmtTime(sec))) + '</span>' +
      '<span class="mute">' + (ar ? TC.AR_UI.preview : 'Preview only. Nothing is sent.') + '</span></div></div></div>';
  }

  // Google Form: the script and the four steps to run it.
  function gformModal(S) {
    var steps = ['Open script.google.com and click New project.', 'Delete the code that is there, then paste the script.', 'Click Run. Google asks you to allow the script to create a form in your account; allow it.', 'Open the Execution log: it shows the link to edit the form and the link to send to respondents.'];
    return '<div class="scrim" data-scrim="1"><div class="modal narrow" role="dialog" aria-modal="true" aria-label="Export to Google Forms">' +
      '<div class="mhead"><div><div class="mini">Export</div><h2 class="serif">Google Form</h2></div>' +
      '<button type="button" class="icon-btn" data-act="closemodal" aria-label="Close">' + ic('x') + '</button></div>' +
      '<div class="gbody"><p class="mute">Google does not accept form files, so Tahleel gives you a short script that builds the form in your own Google account. Tahleel never sees your Google account.</p>' +
      '<ol class="gsteps">' + steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol>' +
      '<div class="qrow"><button type="button" class="btn-dark" data-act="gcopy">' + ic('file') + (TA.ui.copied ? ' Copied' : ' Copy the script') + '</button>' +
      '<button type="button" class="btn-ghost" data-act="pexport" data-v="gs">' + ic('download') + ' Download it</button>' +
      '<a class="btn-ghost" href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">Open Apps Script ' + ic('arrowR') + '</a></div>' +
      '<p class="mute small">Check the form in Google before you send it. Rating questions appear as one choice per label.</p></div></div></div>';
  }

  // Saves a file the user asked for (export buttons).
  TA.saveFile = function (name, data, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: (type || 'text/plain') + ';charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  };

  function railHTML() {
    var open = TA.ui.recentOpen;
    return '<button type="button" class="rail-btn" data-act="new" title="New" aria-label="New">' + ic('plus') + '</button>' +
      '<button type="button" class="rail-btn' + (open ? ' on' : '') + '" data-act="recent" title="Recent" aria-label="Recent" aria-expanded="' + open + '">' + ic('clock') + '</button>';
  }

  function recentHTML() {
    if (!TA.ui.recentOpen) return '';
    var S = TA.state();
    var list = TA.sessions();
    if (!list.length) return '<div class="rlabel">Recent</div><p class="rnone">Nothing yet. Plans, questionnaire checks and analyses you start appear here.</p>';
    return '<div class="rlabel">Recent</div>' + list.map(function (s) {
      var tag = kindTag(s);
      return '<button type="button" class="ritem' + (S && S.id === s.id ? ' on' : '') + '" data-act="open" data-id="' + s.id + '" title="' + esc(s.objective) + '">' +
        '<span class="rt">' + esc(shorten(s.name, 30)) + '</span><span class="rtag">' + tag + '</span></button>';
    }).join('');
  }

  // Shared with chat-ui.js, which lays the workspace out as a conversation plus a canvas.
  TA.V = { fieldHTML: fieldHTML, constructsEditor: constructsEditor, constructBlocks: constructBlocks, flagsView: flagsView,
    consentSection: consentSection, ethicsSection: ethicsSection, ethicsNotes: ethicsNotes, summary: summary, exportMenu: exportMenu, flagsAll: flagsAll, kindTag: kindTag, DOTS: DOTS };

  TA.render = function render() {
    var main = document.getElementById('main');
    if (!main) return;
    var S = TA.state();
    var mScroll = main.scrollTop;
    var doc = main.querySelector('.doc');
    var dScroll = doc ? doc.scrollTop : 0;
    var work = main.querySelector('.work'), wScroll = work ? work.scrollTop : 0, wTab = S && S.tab;
    document.getElementById('rail').innerHTML = railHTML();
    var recent = document.getElementById('recent');
    recent.innerHTML = recentHTML();
    recent.classList.toggle('open', TA.ui.recentOpen);
    var plan = !!(S && S.view === 'plan');
    main.classList.toggle('is-plan', plan);
    var review = !!(S && S.view === 'review' && TA.reviewView);
    main.classList.toggle('is-review', review);
    if (TA.chatShell) {
      var cv = main.querySelector('.canvas-body'), cScroll = cv ? cv.scrollTop : 0, th = main.querySelector('.cthread'), tScroll = th ? th.scrollTop : 0;
      var key = TA.chatKey ? TA.chatKey(S) : '';
      main.className = 'main cwmain';
      main.innerHTML = TA.chatShell(S);
      var ncv = main.querySelector('.canvas-body');
      if (ncv && TA._canvasKey === (S && S.id + '|' + S.tab)) ncv.scrollTop = cScroll;
      TA._canvasKey = S && S.id + '|' + S.tab;
      var nth = main.querySelector('.cthread');
      if (nth) nth.scrollTop = TA._chatKey === key ? tScroll : nth.scrollHeight;
      if (TA._chatKey !== key && TA.chatFocus) TA.chatFocus(S);
      TA._chatKey = key;
    } else {
    main.innerHTML = !S ? homeView() : (review ? TA.reviewView(S) : (plan ? planView(S) : flowView(S)));
    main.scrollTop = plan ? 0 : mScroll;
    var nd = main.querySelector('.doc');
    if (nd) nd.scrollTop = dScroll;
    var nw = main.querySelector('.work');
    if (nw && TA._lastTab === wTab) nw.scrollTop = wScroll;
    TA._lastTab = wTab;
    var chm = document.getElementById('chm');
    if (chm) chm.scrollTop = chm.scrollHeight;
    }
    document.getElementById('modal').innerHTML = !S ? '' : TA.ui.modal === 'form' ? formModal(S) : TA.ui.modal === 'gform' ? gformModal(S) : '';
    main.querySelectorAll('textarea.qtext, textarea.story, textarea.stext').forEach(TA.autosize);
    if (TA.save) TA.save();
    main.querySelectorAll('input.oin').forEach(TA.fitOpt);
  };

  // Option chips are exactly as wide as their text.
  var measure = document.createElement('canvas').getContext('2d');
  TA.fitOpt = function (el) {
    var cs = getComputedStyle(el);
    measure.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    el.style.width = Math.ceil(measure.measureText(el.value || el.placeholder || ' ').width + 10) + 'px';
  };

  // Question text grows with its content, so there is no empty box space.
  TA.autosize = function (el) {
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  };
})();
