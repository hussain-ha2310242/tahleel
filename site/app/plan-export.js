/* Plan export: the questionnaire of a plan as a Kobo/ODK XLSForm, a Google Forms script, a printable document or a CSV.
   Reuses the review exporters (q-merge.js toXlsForm and toCsv, q-office.js writeXlsx), so both workflows write the same files.
   Browser: window.TX. Node: require('./plan-export.js') with { TC, M, O } passed to TX.make for tests. */
(function (root) {
  'use strict';

  function make(TC, M, O) {
    function esc(s) { return TC.esc(s); }
    function slug(s) { return String(s || 'survey').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'survey'; }

    // Full title for files: the plan name, or the objective when the name was cut short.
    function title(S) { var n = String(S.name || '').trim(); return !n || /…$/.test(n) ? String(S.objective || n || 'Survey').slice(0, 120) : n; }

    // Arabic text is used only when the Arabic form matches the current questions.
    function arabic(S) { return S.formAr && S.formAr.sig === TC.formSig(S.constructs) ? S.formAr.constructs : null; }

    // Plan → review items (the shape toXlsForm and toCsv expect).
    function items(S) {
      var out = [], n = 0, ar = arabic(S);
      if (S.consent && S.consent.on) {
        out.push({ section: 'Consent', name: 'consent', text: TC.CONSENT_Q.en, text_ar: ar ? TC.CONSENT_Q.ar : '', type: 'yesno', options: ['Yes', 'No'], options_ar: ar ? TC.AR_SCALE.yesno.slice() : null, required: true, instruction: S.consent.text, order: 0 });
      }
      if (S.demo && S.demo.on) S.demo.items.forEach(function (id) {
        var it = TC.demoItem(id); if (!it) return;
        var opts = it.country ? TC.countries('en').map(function (x) { return x.name; }) : it.options.slice();
        var optsAr = ar ? (it.country ? TC.countries('ar').map(function (x) { return x.name; }) : it.optionsAr.slice()) : null;
        out.push({ section: 'About you', name: id, text: it.label, text_ar: ar ? it.labelAr : '', type: 'single', options: opts, options_ar: optsAr, required: false });
      });
      S.constructs.forEach(function (c, ci) {
        var tc = ar && ar[ci] || {};
        c.questions.forEach(function (q, qi) {
          n++;
          var tq = tc.questions && tc.questions[qi] || {}, r = TC.RESPONSE[q.responseType] || {};
          var opts = r.choice || r.opts ? q.options.slice() : [];
          if (q.responseType === 'yesno') opts = ['Yes', 'No'];
          var optsAr = null;
          if (ar) optsAr = TC.AR_SCALE[q.responseType] ? TC.AR_SCALE[q.responseType].slice() : (Array.isArray(tq.options) && tq.options.length === opts.length ? tq.options.slice() : null);
          out.push({ section: c.name, name: 'q' + n, text: q.text, text_ar: ar ? (tq.text || '') : '', type: q.responseType, options: opts, options_ar: optsAr, required: false, order: n });
        });
      });
      return out;
    }

    function xlsform(S) { return O.writeXlsx(M.toXlsForm(items(S), title(S))); }
    function csv(S) { return M.toCsv(items(S)); }

    // Google Apps Script that builds the form in the user's own Google account. No sign-in from Tahleel is needed.
    function gform(S) {
      var data = {
        title: title(S),
        description: S.consent && S.consent.on ? '' : 'Thank you for taking part.',
        items: items(S).map(function (it) {
          return { section: it.section, text: it.text, type: it.type, options: it.options, help: it.instruction || '', required: !!it.required };
        })
      };
      return [
        '// Tahleel: creates your survey as a Google Form in your own Google account.',
        '// 1. Go to https://script.google.com and click "New project".',
        '// 2. Delete the code that is there and paste all of this file.',
        '// 3. Click Run. Google asks you to allow the script to create a form: allow it.',
        '// 4. Open View > Logs (or the Execution log) for the links to edit and share the form.',
        '// Check the form before you send it. Rating scales use one choice per label.',
        '',
        'var DATA = ' + JSON.stringify(data, null, 2) + ';',
        '',
        'function createTahleelForm() {',
        '  var form = FormApp.create(DATA.title);',
        '  if (DATA.description) form.setDescription(DATA.description);',
        '  var section = null;',
        '  DATA.items.forEach(function (it) {',
        '    if (it.section && it.section !== section) { section = it.section; form.addSectionHeaderItem().setTitle(section); }',
        '    var item;',
        '    if (it.type === \'multi\') item = form.addCheckboxItem().setChoiceValues(it.options);',
        '    else if (it.type === \'rating0_10\') item = form.addScaleItem().setBounds(0, 10);',
        '    else if (it.type === \'numeric\') item = form.addTextItem().setValidation(FormApp.createTextValidation().requireNumber().build());',
        '    else if (it.type === \'open\') item = form.addParagraphTextItem();',
        '    else item = form.addMultipleChoiceItem().setChoiceValues(it.options.length ? it.options : [\'Yes\', \'No\']);',
        '    item.setTitle(it.text);',
        '    if (it.help) item.setHelpText(it.help);',
        '    if (it.required) item.setRequired(true);',
        '  });',
        '  Logger.log(\'Edit the form: \' + form.getEditUrl());',
        '  Logger.log(\'Link for respondents: \' + form.getPublishedUrl());',
        '}',
        ''
      ].join('\n');
    }

    // ---------- One form model for the preview, the printable questionnaire and the study plan ----------
    // Order: consent, about you, then the topic sections. Runs of rating items with the same answers become a grid.
    function model(S, lang) {
      var tr = lang === 'ar' ? arabic(S) : null, isAr = !!tr, n = 0, sections = [];
      var m = { title: title(S), objective: S.objective, ar: isAr, consent: null, sections: sections, seconds: TC.totalSeconds(S.constructs) + TC.extraSeconds(S) };
      if (S.consent && S.consent.on) m.consent = { text: isAr ? S.consent.textAr : S.consent.text, q: isAr ? TC.CONSENT_Q.ar : TC.CONSENT_Q.en, options: isAr ? TC.AR_SCALE.yesno : ['Yes', 'No'] };
      if (S.demo && S.demo.on && S.demo.items.length) {
        sections.push({ title: isAr ? TC.AR_UI.about : 'About you', note: '', blocks: S.demo.items.map(function (id) {
          var it = TC.demoItem(id); if (!it) return null;
          return { kind: 'q', n: ++n, text: isAr ? it.labelAr : it.label, type: it.country ? 'country' : 'single', options: it.country ? TC.countries(isAr ? 'ar' : 'en').map(function (x) { return x.name; }) : (isAr ? it.optionsAr : it.options) };
        }).filter(Boolean) });
      }
      S.constructs.forEach(function (c, ci) {
        var tc = tr && tr[ci] || {}, blocks = [];
        c.questions.forEach(function (q, qi) {
          var tq = tc.questions && tc.questions[qi] || {}, t = q.responseType, r = TC.RESPONSE[t] || {};
          var opts = r.choice || r.opts ? q.options.slice() : [];
          if (isAr) { if (TC.AR_SCALE[t]) opts = TC.AR_SCALE[t].slice(); else if (Array.isArray(tq.options) && tq.options.length === opts.length) opts = tq.options.slice(); }
          if (t === 'yesno') opts = isAr ? TC.AR_SCALE.yesno.slice() : ['Yes', 'No'];
          var text = isAr && tq.text ? tq.text : q.text, num = ++n;
          var last = blocks[blocks.length - 1];
          if (/^likert/.test(t)) {
            if (last && last.kind === 'grid' && last.options.join('|') === opts.join('|')) { last.rows.push({ n: num, text: text }); return; }
            if (last && last.kind === 'q' && last.type === t && last.options.join('|') === opts.join('|')) { blocks[blocks.length - 1] = { kind: 'grid', options: opts, rows: [{ n: last.n, text: last.text }, { n: num, text: text }] }; return; }
          }
          blocks.push({ kind: 'q', n: num, text: text, type: t, options: opts });
        });
        sections.push({ title: isAr && tc.name ? tc.name : c.name, note: isAr ? '' : c.description, blocks: blocks });
      });
      m.count = n;
      return m;
    }

    var UI = {
      en: { agree: 'Choose one answer for each statement.', many: 'Tick all that apply.', one: 'Choose one.', number: 'Your answer (a number)', open: 'Your answer', select: 'Select', low: 'Not at all', high: 'Completely', req: 'Required', start: 'Start', about: 'about' },
      ar: { agree: 'اختر إجابة واحدة لكل عبارة.', many: 'اختر كل ما ينطبق.', one: 'اختر إجابة واحدة.', number: 'إجابتك (رقم)', open: 'إجابتك', select: 'اختر', low: 'إطلاقًا', high: 'تمامًا', req: 'مطلوب', start: 'ابدأ', about: '' }
    };

    // Interactive preview (inside the workspace modal). Answers can be clicked; nothing is stored or sent.
    function preview(S, lang) {
      var m = model(S, lang), u = UI[m.ar ? 'ar' : 'en'], k = 0;
      var name = function () { return 'fp' + (k++); };
      function choiceList(type, opts) {
        var nm = name(), multi = type === 'multi';
        return '<div class="fp-opts' + (opts.length > 6 ? ' cols' : '') + '">' + opts.map(function (o) {
          return '<label class="fp-opt"><input type="' + (multi ? 'checkbox' : 'radio') + '" name="' + nm + '"><span class="fp-mark' + (multi ? ' sq' : '') + '"></span><span>' + esc(o) + '</span></label>';
        }).join('') + '</div>';
      }
      function answer(b) {
        if (b.type === 'country') return '<select class="fp-select"><option>' + u.select + '</option>' + b.options.map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('') + '</select>';
        if (b.type === 'open') return '<textarea class="fp-text" rows="3" placeholder="' + u.open + '"></textarea>';
        if (b.type === 'numeric') return '<input class="fp-line" type="number" placeholder="' + u.number + '">';
        if (b.type === 'rating0_10') {
          var nm = name(), cells = [];
          for (var v = 0; v <= 10; v++) cells.push('<label class="fp-pt"><input type="radio" name="' + nm + '"><span>' + v + '</span></label>');
          return '<div class="fp-rate">' + cells.join('') + '</div><div class="fp-ends"><span>' + u.low + '</span><span>' + u.high + '</span></div>';
        }
        if (/^likert/.test(b.type)) {
          var nl = name();
          return '<div class="fp-likert" style="--n:' + b.options.length + '">' + b.options.map(function (o) { return '<label class="fp-lk"><input type="radio" name="' + nl + '"><span class="fp-mark"></span><span class="fp-lab">' + esc(o) + '</span></label>'; }).join('') + '</div>';
        }
        return choiceList(b.type, b.options);
      }
      function block(b) {
        if (b.kind === 'grid') {
          return '<div class="fp-card"><p class="fp-hint">' + u.agree + '</p><table class="fp-grid"><thead><tr><th></th>' + b.options.map(function (o) { return '<th>' + esc(o) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            b.rows.map(function (r) { var nm = name(); return '<tr><td><span class="fp-n">' + r.n + '</span>' + esc(r.text) + '</td>' + b.options.map(function (o) { return '<td><label class="fp-cell"><input type="radio" name="' + nm + '" aria-label="' + esc(o) + '"><span class="fp-mark"></span></label></td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table></div>';
        }
        return '<div class="fp-card"><p class="fp-q"><span class="fp-n">' + b.n + '</span>' + esc(b.text) + '</p>' + (b.type === 'multi' ? '<p class="fp-hint">' + u.many + '</p>' : '') + answer(b) + '</div>';
      }
      var h = '<div class="fp' + (m.ar ? ' rtl' : '') + '"' + (m.ar ? ' dir="rtl" lang="ar"' : '') + '>' +
        '<div class="fp-card fp-head"><h1>' + esc(m.title) + '</h1><p>' + m.count + (m.ar ? ' ' + TC.AR_UI.questions : ' questions · ' + esc(TC.fmtTime(m.seconds))) + '</p></div>';
      if (m.consent) h += '<div class="fp-card"><p class="fp-consent">' + esc(m.consent.text) + '</p><p class="fp-q">' + esc(m.consent.q) + ' <span class="fp-req">*</span></p>' + choiceList('single', m.consent.options) + '</div>';
      m.sections.forEach(function (sec) {
        h += '<div class="fp-sec"><h2>' + esc(sec.title) + '</h2>' + (sec.note ? '<p>' + esc(sec.note) + '</p>' : '') + '</div>' + sec.blocks.map(block).join('');
      });
      return h + '</div>';
    }

    // ---------- Print ----------
    var PRINT_CSS = '@page{size:A4;margin:18mm 16mm}*{box-sizing:border-box}body{font-family:"Helvetica Neue",Arial,sans-serif;color:#18181b;font-size:10.5pt;line-height:1.45;max-width:780px;margin:32px auto;padding:0 28px}' +
      '.bar{display:flex;gap:10px;align-items:center;margin-bottom:28px;font-size:12px;color:#555}.bar button{background:#18181b;color:#fff;border:0;border-radius:999px;padding:8px 18px;font-size:13px;cursor:pointer}' +
      'header.top{border-bottom:2px solid #18181b;padding-bottom:12px;margin-bottom:18px}header.top .k{font-size:8.5pt;letter-spacing:.12em;text-transform:uppercase;color:#666}header.top h1{font-family:Georgia,"Times New Roman",serif;font-weight:400;font-size:22pt;line-height:1.15;margin:4px 0 6px}header.top .meta{font-size:9pt;color:#555}' +
      '.instr{border:1px solid #d8d6cf;border-radius:6px;padding:10px 12px;font-size:9.5pt;margin:0 0 16px;background:#faf9f6}' +
      'h2.sec{font-size:10pt;letter-spacing:.1em;text-transform:uppercase;margin:22px 0 4px;padding-bottom:4px;border-bottom:1px solid #18181b;break-after:avoid}.secnote{font-size:9pt;color:#666;margin:2px 0 8px}' +
      '.q{break-inside:avoid;padding:9px 0;border-bottom:1px solid #ebe9e3}.qt{margin:0 0 6px;font-weight:600}.qt .n{display:inline-block;min-width:22px;color:#666;font-weight:400}.hint{font-size:8.5pt;color:#666;margin:-2px 0 6px 22px}' +
      '.opts{display:flex;flex-wrap:wrap;gap:4px 18px;margin-left:22px}.opts.cols{display:block;columns:3;column-gap:16px;font-size:9pt}.opts span{display:inline-flex;align-items:center;gap:6px;break-inside:avoid}.opts.cols span{display:flex;margin:1px 0}' +
      '.box{display:inline-block;width:11px;height:11px;border:1.2px solid #18181b;flex:none}.box.o{border-radius:50%}.line{margin-left:22px;border-bottom:1px solid #999;height:22px;width:220px}.lines{margin-left:22px}.lines div{border-bottom:1px solid #bbb;height:22px}' +
      '.rate{display:flex;gap:6px;margin-left:22px;align-items:center;font-size:9pt}.rate span{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border:1.2px solid #18181b;border-radius:50%}.ends{display:flex;justify-content:space-between;width:300px;margin:3px 0 0 22px;font-size:8pt;color:#666}' +
      'table.grid{width:100%;border-collapse:collapse;margin:4px 0 2px;break-inside:auto}table.grid th{font-size:8pt;font-weight:600;color:#444;padding:4px 2px;vertical-align:bottom;text-align:center;width:9%}table.grid th:first-child{width:auto}table.grid td{border-top:1px solid #ebe9e3;padding:6px 2px;text-align:center}table.grid td:first-child{text-align:left;padding-right:10px}table.grid tr{break-inside:avoid}table.grid td .n{display:inline-block;min-width:22px;color:#666}' +
      '.consent{border:1px solid #18181b;border-radius:6px;padding:12px 14px;margin:0 0 6px;break-inside:avoid}.consent p{margin:0 0 8px}' +
      'table.plan{width:100%;border-collapse:collapse;font-size:9pt;margin:6px 0}table.plan th{text-align:left;font-size:8pt;text-transform:uppercase;letter-spacing:.06em;color:#555;border-bottom:1px solid #18181b;padding:5px 6px}table.plan td{vertical-align:top;border-bottom:1px solid #ebe9e3;padding:7px 6px}table.plan ul{margin:0;padding-left:14px}' +
      'dl.kv{display:grid;grid-template-columns:170px 1fr;gap:4px 14px;margin:6px 0;font-size:9.5pt}dl.kv dt{color:#666}dl.kv dd{margin:0}.p{margin:6px 0}' +
      'footer{margin-top:26px;border-top:1px solid #ddd;padding-top:8px;font-size:8pt;color:#777}.pb{break-before:page}[dir=rtl] .opts,[dir=rtl] .line,[dir=rtl] .lines,[dir=rtl] .rate,[dir=rtl] .hint{margin-left:0;margin-right:22px}' +
      '@media print{.bar{display:none}body{margin:0;padding:0;max-width:none}}';

    function printQuestions(m) {
      var u = UI[m.ar ? 'ar' : 'en'];
      function opts(list, round) { return '<div class="opts' + (list.length > 8 ? ' cols' : '') + '">' + list.map(function (o) { return '<span><i class="box' + (round ? ' o' : '') + '"></i>' + esc(o) + '</span>'; }).join('') + '</div>'; }
      function q(b) {
        var ans;
        if (b.type === 'open') ans = '<div class="lines"><div></div><div></div><div></div></div>';
        else if (b.type === 'numeric') ans = '<div class="line"></div>';
        else if (b.type === 'country') ans = '<div class="line"></div>';
        else if (b.type === 'rating0_10') { var c = []; for (var v = 0; v <= 10; v++) c.push('<span>' + v + '</span>'); ans = '<div class="rate">' + c.join('') + '</div><div class="ends"><span>' + u.low + '</span><span>' + u.high + '</span></div>'; }
        else ans = opts(b.options, b.type !== 'multi');
        return '<div class="q"><p class="qt"><span class="n">' + b.n + '.</span>' + esc(b.text) + '</p>' + (b.type === 'multi' ? '<p class="hint">' + u.many + '</p>' : '') + ans + '</div>';
      }
      function grid(b) {
        return '<div class="q"><p class="hint" style="margin-left:0">' + u.agree + '</p><table class="grid"><thead><tr><th></th>' + b.options.map(function (o) { return '<th>' + esc(o) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          b.rows.map(function (r) { return '<tr><td><span class="n">' + r.n + '.</span>' + esc(r.text) + '</td>' + b.options.map(function () { return '<td><i class="box o"></i></td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
      }
      var h = '';
      if (m.consent) h += '<div class="consent"><p>' + esc(m.consent.text) + '</p><p><b>' + esc(m.consent.q) + '</b></p>' + opts(m.consent.options, true).replace('class="opts"', 'class="opts" style="margin-left:0"') + '</div>';
      m.sections.forEach(function (sec) {
        h += '<h2 class="sec">' + esc(sec.title) + '</h2>' + (sec.note ? '<p class="secnote">' + esc(sec.note) + '</p>' : '') + sec.blocks.map(function (b) { return b.kind === 'grid' ? grid(b) : q(b); }).join('');
      });
      return h;
    }
    function page(t, body, ar) {
      return '<!doctype html><html lang="' + (ar ? 'ar' : 'en') + '"' + (ar ? ' dir="rtl"' : '') + '><head><meta charset="utf-8"><title>' + esc(t) + '</title><style>' + PRINT_CSS + '</style></head><body>' +
        '<div class="bar"><button onclick="window.print()">Print or save as PDF</button><span>In the print dialog, choose "Save as PDF".</span></div>' + body + '</body></html>';
    }

    // The questionnaire, ready to print or hand out.
    function doc(S, lang) {
      var m = model(S, lang);
      return page(m.title, '<header class="top"><div class="k">Questionnaire</div><h1>' + esc(m.title) + '</h1><div class="meta">' + m.count + ' questions · ' + esc(TC.fmtTime(m.seconds)) + '</div></header>' +
        '<div class="instr">Please answer every question by ticking the box that fits best. There are no right or wrong answers.</div>' +
        printQuestions(m) + '<footer>Drafted with Tahleel. Check every question with your supervisor or ethics committee before use.</footer>', m.ar);
    }

    // The study plan for a supervisor or ethics committee: objectives, population, design, sample size, analysis plan, then the questionnaire.
    function planDoc(S, extra) {
      extra = extra || {};
      var m = model(S, 'en');
      var kv = function (list) { return '<dl class="kv">' + list.map(function (f) { var v = f.value; if (Array.isArray(v)) v = v.length === 2 && typeof v[0] === 'number' ? v[0] + ' to ' + v[1] : v.join(', '); else if (typeof v === 'boolean') v = v ? 'Yes' : 'No'; return '<dt>' + esc(f.label) + '</dt><dd>' + esc(String(v)) + '</dd>'; }).join('') + '</dl>'; };
      var subs = (S.sub && S.sub.list || []).filter(function (o) { return o.on && o.text.trim(); });
      var h = '<header class="top"><div class="k">Study plan</div><h1>' + esc(m.title) + '</h1><div class="meta">Prepared with Tahleel · ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) + '</div></header>';
      h += '<h2 class="sec">1. Objectives</h2><p class="p"><b>General objective.</b> ' + esc(S.objective) + '</p>' + (subs.length ? '<p class="p"><b>Specific objectives.</b></p><ol>' + subs.map(function (o) { return '<li>' + esc(o.text) + '</li>'; }).join('') + '</ol>' : '');
      h += '<h2 class="sec">2. Population</h2>' + kv(S.fields.population || []);
      h += '<h2 class="sec">3. Design and sampling</h2>' + kv(S.fields.design || []);
      if (extra.size && extra.size.ok) h += '<h2 class="sec">4. Sample size</h2><p class="p">' + esc(extra.size.justification) + '</p><ul>' + extra.size.assumptions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>';
      if (extra.analysis) {
        h += '<h2 class="sec">5. Analysis plan</h2><table class="plan"><thead><tr><th>Objective</th><th>Analysis</th><th>Conditions to check</th><th>If not met</th></tr></thead><tbody>' +
          extra.analysis.rows.map(function (r) { return '<tr><td>' + esc(r.objective) + '<div style="color:#666;margin-top:3px">' + esc(r.variables) + '</div></td><td><b>' + esc(r.analysis) + '</b>' + (r.effect ? '<div style="color:#666;margin-top:3px">Effect size: ' + esc(r.effect) + '</div>' : '') + '</td><td><ul>' + r.conditions.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></td><td>' + esc(r.fallback || '') + '</td></tr>'; }).join('') +
          '</tbody></table>' + extra.analysis.notes.map(function (n) { return '<p class="p">' + esc(n) + '</p>'; }).join('');
      }
      if (extra.ethics && extra.ethics.length) h += '<h2 class="sec">6. Ethics</h2><ul>' + extra.ethics.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>';
      h += '<div class="pb"></div><header class="top"><div class="k">Appendix</div><h1>Questionnaire</h1><div class="meta">' + m.count + ' questions · ' + esc(TC.fmtTime(m.seconds)) + '</div></header>' + printQuestions(m);
      return page(m.title + ' – study plan', h + '<footer>Prepared with Tahleel. Statistical calculations are made by code; check them with your supervisor.</footer>', false);
    }

    return { title: title, items: items, model: model, preview: preview, xlsform: xlsform, csv: csv, gform: gform, doc: doc, planDoc: planDoc, slug: slug };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { make: make };
  else root.TX = make(root.TC, root.TQMerge, root.TQOffice);
})(this);
