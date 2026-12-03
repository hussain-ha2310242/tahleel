/* Tahleel questionnaire review: turn uploaded text, CSV or XLSForm into items. Deterministic.
   Item: { id, section, order, text, text_ar, instruction, type, options[], options_ar[], values[], scale, name, relevant, required, locked, instrument }
   scale: { min, max, low, high } for numbered scales with end labels only.
   The AI structure step (q_structure) is checked here with verbatim(): it may segment the text, never reword it. */
(function (root) {
  'use strict';
  var SCH = typeof module !== 'undefined' && module.exports ? require('./q-schema.js') : root.TQSchema;
  var L = SCH.LIMITS;

  var seq = 0;
  function uid() { seq++; return 'i' + seq.toString(36) + Math.random().toString(36).slice(2, 5); }
  function clean(s) { return String(s == null ? '' : s).replace(/[   ]/g, ' ').replace(/[​‎‏]/g, '').replace(/\s+/g, ' ').trim(); }
  function isArabic(s) { return /[؀-ۿ]/.test(String(s)); }

  function makeItem(o) {
    var it = {
      id: uid(), section: clean(o.section), order: 0, text: clean(o.text).slice(0, L.textChars), text_ar: clean(o.text_ar),
      instruction: clean(o.instruction), type: o.type || '', options: (o.options || []).map(clean).filter(Boolean).slice(0, L.options),
      options_ar: (o.options_ar || []).map(clean), values: (o.values || []).map(clean), scale: o.scale || null,
      name: clean(o.name), relevant: clean(o.relevant), required: !!o.required, locked: !!o.locked, instrument: o.instrument || ''
    };
    if (!it.type || SCH.TYPES.indexOf(it.type) < 0) it.type = inferType(it);
    return it;
  }

  // ---------- type inference ----------
  var AGREE = /\bagree\b/i, DISAGREE = /\bdisagree\b/i;
  function inferType(it) {
    var o = it.options.map(function (x) { return x.toLowerCase(); });
    if (it.scale) return it.scale.min === 0 && it.scale.max === 10 ? 'rating0_10' : 'scale';
    if (o.length) {
      var ad = it.options.some(function (x) { return DISAGREE.test(x); }) && it.options.some(function (x) { return AGREE.test(x) && !DISAGREE.test(x); });
      if (ad && o.length === 5) return 'likert5';
      if (ad && o.length === 7) return 'likert7';
      if (o.length === 2 && o.indexOf('yes') > -1 && o.indexOf('no') > -1) return 'yesno';
      if (o.length >= 2) return /select all|tick all|check all|all that apply|more than one|choose all|mark all/i.test(it.text + ' ' + it.instruction) ? 'multi' : 'single';
    }
    var t = it.text.toLowerCase();
    if (/\bdate of\b|\(dd|dd\/mm|mm\/dd/.test(t)) return 'date';
    if (/^(how many|how old|how much (time|money)|what is your age|age in years)|\bnumber of\b|\bin years\b|\(years\)|\bhours per\b|\bminutes per\b/.test(t)) return 'numeric';
    return 'open';
  }

  // ---------- plain text / Word lines ----------
  var Q_NUM = [
    { id: 'Q', re: /^\s*Q(?:uestion)?\s?(\d{1,3}[a-z]?)\s*[\.\):\-–]?\s+(.+)$/i },
    { id: 'dot', re: /^\s*(\d{1,3})\.(?!\d)\s*(.+)$/ },
    { id: 'paren', re: /^\s*(\d{1,3})\)\s*(.+)$/ },
    { id: 'dash', re: /^\s*(\d{1,3})\s*[-–:]\s+(.+)$/ }
  ];
  var OPT_MARK = /^\s*(?:[☐□○◯●•▪◻⬜❑❒▢◦‣\-\*–]|o(?=\s)|\(\s?\)|\[\s?\]|[a-hA-H][\.\)](?=\s)|\(\s?[a-hA-H]\s?\))\s*(.+)$/;
  var INSTR = /^\s*\(?(please|select|tick|choose|indicate|for each|rate|using the (following )?scale|circle|mark|check|answer|read each|thinking about|to what extent)\b/i;
  var HEAD = /^\s*(section|part|module|block)\s+[\w\d]+\b|^[A-Z][A-Z0-9 &,\-:'/()]{3,60}$/;

  function numbered(line) {
    for (var i = 0; i < Q_NUM.length; i++) { var m = Q_NUM[i].re.exec(line); if (m) return { style: Q_NUM[i].id, n: m[1], rest: m[2] }; }
    return null;
  }
  // "Strongly agree / Agree / Neutral" or "☐ Yes ☐ No" or "Yes    No"
  function inlineOptions(line) {
    var s = line.trim();
    var boxes = s.split(/\s*(?:☐|□|○|◯|❑|▢|\(\s?\)|\[\s?\])\s*/).map(clean).filter(Boolean);
    if (boxes.length >= 2 && /(☐|□|○|◯|❑|▢|\(\s?\)|\[\s?\])/.test(s)) return boxes;
    var parts = s.split(/\s+\/\s+|\s*\|\s*|\t+|\s{3,}/).map(clean).filter(Boolean);
    if (parts.length >= 2 && parts.every(function (p) { return p.split(' ').length <= 6 && !/\?$/.test(p); })) return parts;
    return null;
  }
  // "1 = Never ... 5 = Always" or "1 (Not at all) to 10 (Extremely)"
  function scaleAnchors(line) {
    var pairs = [], re = /(\d{1,2})\s*(?:=|:|-|–|\()\s*([A-Za-z][A-Za-z ,'\-]{1,40}?)\)?(?=\s*(?:[,;|]|\d{1,2}\s*(?:=|:|-|–|\()|\bto\b|$))/g, m;
    while ((m = re.exec(line))) pairs.push({ n: Number(m[1]), label: clean(m[2]).replace(/\s+(to|and)$/i, '') });
    if (pairs.length < 2) return null;
    pairs.sort(function (a, b) { return a.n - b.n; });
    var min = pairs[0].n, max = pairs[pairs.length - 1].n;
    if (max <= min || max - min > 10) return null;
    if (pairs.length === max - min + 1) return { options: pairs.map(function (p) { return p.label; }), values: pairs.map(function (p) { return String(p.n); }) };
    return { scale: { min: min, max: max, low: pairs[0].label, high: pairs[pairs.length - 1].label } };
  }

  function fromLines(input) {
    var lines = (Array.isArray(input) ? input : String(input).split(/\r?\n/).map(function (t) { return { text: t }; }))
      .map(function (l) { return typeof l === 'string' ? { text: l } : l; })
      .filter(function (l) { return clean(l.text); });
    // The question numbering style is the first numbered line that reads as a question.
    var qStyle = null;
    lines.forEach(function (l) { var n = numbered(l.text); if (!qStyle && n && /\?\s*$/.test(n.rest)) qStyle = n.style; });
    if (!qStyle) lines.forEach(function (l) { var n = numbered(l.text); if (!qStyle && n && n.rest.split(' ').length > 5) qStyle = n.style; });
    if (!qStyle) lines.forEach(function (l) { var n = numbered(l.text); if (!qStyle && n && n.rest.split(' ').length >= 3) qStyle = n.style; });

    var items = [], cur = null, section = '', battery = null, pending = '', preamble = [];
    function push(text, extra) {
      cur = makeItem(Object.assign({ text: text, section: section, instruction: pending }, extra || {}));
      cur._raw = true;
      pending = '';
      items.push(cur);
      return cur;
    }
    function inheritBattery(it) { if (battery && !it.options.length && !it.scale) { it.options = battery.options.slice(); it.values = (battery.values || []).slice(); it.scale = battery.scale; it._battery = battery.id; } }

    lines.forEach(function (l, idx) {
      var raw = l.text.replace(/\s+$/, ''), text = clean(raw);
      // Table rows from Word: header row of scale labels, then statements.
      if (l.table && l.cells && l.cells.length >= 3) {
        var first = clean(l.cells[0]), rest = l.cells.slice(1).map(clean);
        var looksHeader = rest.filter(Boolean).length >= 2 && rest.every(function (c) { return !c || c.split(' ').length <= 5; }) && (!first || /statement|item|question/i.test(first) || rest.some(function (c) { return AGREE.test(c) || /never|always|often|rarely|satisf|likely|not at all/i.test(c); }));
        var checks = rest.every(function (c) { return !c || /^[☐□○◯❑▢xX✓✔]?$/.test(c) || /^\d{1,2}$/.test(c); });
        if (looksHeader && !checks) { battery = { id: 'b' + idx, options: rest.filter(Boolean) }; cur = null; return; }
        if (first && battery) { var bn = numbered(first); var it = push(bn ? bn.rest : first); inheritBattery(it); return; }
      }
      if (l.heading || (HEAD.test(text) && !/\?$/.test(text) && text.split(' ').length <= 8 && !numbered(text))) {
        section = text.replace(/^(section|part|module|block)\s+[\w\d]+\s*[:.\-–]\s*/i, '') || text;
        cur = null; battery = null; return;
      }
      var anchors = scaleAnchors(text);
      var n = numbered(text);
      var isQ = n && (n.style === qStyle || (!qStyle && /\?$/.test(n.rest)));
      if (isQ) {
        var body = n.rest, inl = null;
        // Options written on the same line after the question mark.
        var qm = body.indexOf('?');
        if (qm > -1 && qm < body.length - 1) { inl = inlineOptions(body.slice(qm + 1)); if (inl) body = body.slice(0, qm + 1); }
        if (/\?\s*$/.test(body)) battery = null;
        var it2 = push(body);
        it2._num = true;
        if (inl) it2.options = inl;
        else if (battery) inheritBattery(it2);
        return;
      }
      if (anchors) {
        var target = cur && !cur.options.length && !cur.scale ? cur : null;
        if (target) { if (anchors.scale) target.scale = anchors.scale; else { target.options = anchors.options; target.values = anchors.values; } }
        else { battery = { id: 'b' + idx, options: anchors.options || [], values: anchors.values || [], scale: anchors.scale || null }; cur = null; }
        return;
      }
      var om = OPT_MARK.exec(raw);
      if ((om || (n && cur)) && cur) {
        var label = clean(om ? om[1] : n.rest);
        var inl2 = inlineOptions(label);
        if (inl2 && !cur.options.length) cur.options = inl2; else cur.options.push(label);
        return;
      }
      var inl3 = inlineOptions(text);
      if (inl3 && !/\?/.test(text)) {
        if (cur && !cur.options.length && !cur.scale && !cur._battery) cur.options = inl3;
        else { battery = { id: 'b' + idx, options: inl3 }; cur = null; }
        return;
      }
      if (INSTR.test(text) && !/\?\s*$/.test(text)) {
        if (/statement|following|each|items?\b|below/i.test(text)) { battery = battery || { id: 'b' + idx, options: [] }; battery.open = true; cur = null; pending = text; }
        else if (cur && !cur.options.length) cur.instruction = clean(cur.instruction + ' ' + text);
        else pending = text;
        return;
      }
      if (/\?\s*$/.test(text)) { battery = null; push(text); return; }
      // A short line right after a question is an answer option.
      if (cur && /\?\s*$/.test(cur.text) && !cur.scale && text.split(' ').length <= 8) { cur.options.push(text); return; }
      // A statement inside a battery is an item.
      if (battery) { var it4 = push(n ? n.rest : text); inheritBattery(it4); return; }
      if (cur && cur.options.length && text.split(' ').length <= 8) { cur.options.push(text); return; }
      if (!items.length) { preamble.push(text); return; }
      // A statement after items (an agree-scale block without a header): item.
      if (text.split(' ').length >= 3) { push(text); return; }
      preamble.push(text);
    });

    // An unnumbered question such as "How often have you been bothered by the following?" followed by its options
    // and then numbered statements with no options is a block header, not a question.
    for (var h = items.length - 2; h >= 0; h--) {
      var hd = items[h], nx = items[h + 1];
      if (hd._num || !hd.options.length || !/following|each of|each statement|statements|below|these/i.test(hd.text)) continue;
      if (nx.options.length || nx.scale || /\?\s*$/.test(nx.text)) continue;
      for (var k = h + 1; k < items.length && !items[k].options.length && !items[k].scale && !/\?\s*$/.test(items[k].text); k++) {
        items[k].options = hd.options.slice(); items[k].values = hd.values.slice(); items[k]._battery = 'h' + h;
        items[k].instruction = clean(hd.text + ' ' + items[k].instruction);
        if (!items[k].section) items[k].section = hd.section;
      }
      items.splice(h, 1);
    }
    // A battery that had its options declared after the statements: fill statements that have none.
    items.forEach(function (it, i) {
      if (it.options.length || it.scale || /\?\s*$/.test(it.text)) return;
      var nb = items.slice(i + 1).filter(function (x) { return x.options.length && !/\?\s*$/.test(x.text); })[0];
      if (nb && nb._battery) { it.options = nb.options.slice(); it._battery = nb._battery; }
    });
    return finish(items, { preamble: preamble.join(' ').slice(0, 600), parser: 'text' });
  }

  function finish(items, meta) {
    items = items.filter(function (it) { return it.text; }).slice(0, L.items);
    items.forEach(function (it, i) {
      it.order = i + 1;
      it.options = it.options.map(clean).filter(Boolean).slice(0, L.options);
      if (!it.text_ar && isArabic(it.text) && !/[A-Za-z]{3}/.test(it.text)) { /* Arabic-only item */ }
      it.type = SCH.TYPES.indexOf(it.type) > -1 && it.type !== '' && !it._raw ? it.type : inferType(it);
      delete it._raw; delete it._num;
      if (!it.name) it.name = 'q' + (i + 1);
    });
    detectInstruments(items);
    return { items: items, meta: meta || {} };
  }

  // ---------- CSV (Tahleel template) ----------
  function parseCsv(text) {
    var rows = [], row = [], cell = '', q = false, s = String(text).replace(/^﻿/, '');
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim(); }); });
  }
  var CSV_COLS = ['section', 'id', 'text', 'text_ar', 'type', 'options', 'options_ar', 'scale_id', 'locked'];
  function fromCsv(text) {
    var rows = parseCsv(text);
    if (!rows.length) return finish([], { parser: 'csv' });
    var head = rows[0].map(function (h) { return clean(h).toLowerCase(); });
    var ix = {}; CSV_COLS.forEach(function (c) { ix[c] = head.indexOf(c); });
    if (ix.text < 0) {
      // No header: one question per row in the first column.
      return finish(rows.map(function (r) { return makeItem({ text: r[0], options: r[1] ? String(r[1]).split('|') : [] }); }), { parser: 'csv' });
    }
    var g = function (r, c) { return ix[c] > -1 ? clean(r[ix[c]]) : ''; };
    var items = rows.slice(1).map(function (r) {
      var type = g(r, 'type').toLowerCase();
      var it = makeItem({
        section: g(r, 'section'), name: g(r, 'id'), text: g(r, 'text'), text_ar: g(r, 'text_ar'),
        type: SCH.TYPES.indexOf(type) > -1 ? type : '',
        options: g(r, 'options') ? g(r, 'options').split('|') : [], options_ar: g(r, 'options_ar') ? g(r, 'options_ar').split('|') : [],
        locked: /^(1|yes|true|y)$/i.test(g(r, 'locked'))
      });
      if (g(r, 'scale_id')) it._battery = g(r, 'scale_id');
      return it;
    });
    return finish(items, { parser: 'csv' });
  }
  function csvTemplate() {
    return [CSV_COLS.join(','),
      'About you,age,What is your age in years?,,numeric,,,,',
      'About you,gender,What is your gender?,,single,Male|Female|Prefer not to say,,,',
      'Use of AI tools,ai1,"In the past month, how often did you use AI tools for coursework?",,single,Never|Once or twice|Weekly|Several times a week|Daily,,,',
      'Use of AI tools,ai2,I trust the answers that AI tools give me.,,likert5,Strongly disagree|Disagree|Neither agree nor disagree|Agree|Strongly agree,,trust,'
    ].join('\n') + '\n';
  }

  // ---------- XLSForm ----------
  var SKIP_TYPES = /^(start|end|today|deviceid|subscriberid|simserial|phonenumber|username|email|audit|calculate|hidden|geopoint|geotrace|geoshape|image|audio|video|file|barcode|acknowledge|background-audio|start-geopoint)$/;
  function fromXlsForm(book) {
    var sheets = book.sheets || book, names = Object.keys(sheets);
    var find = function (n) { return names.filter(function (x) { return x.trim().toLowerCase() === n; })[0]; };
    var sv = sheets[find('survey')], ch = sheets[find('choices')] || [];
    if (!sv || !sv.length) throw new Error('This workbook has no "survey" sheet, so it is not an XLSForm. Use the Tahleel CSV template instead.');
    var head = sv[0].map(function (h) { return clean(h).toLowerCase(); });
    var col = function (pred) { for (var i = 0; i < head.length; i++) if (pred(head[i])) return i; return -1; };
    var labelEn = col(function (h) { return h === 'label' || /^label::(english|en\b|.*\(en\))/.test(h); });
    if (labelEn < 0) labelEn = col(function (h) { return /^label/.test(h) && !/arab|\(ar\)/.test(h); });
    var c = {
      type: col(function (h) { return h === 'type'; }), name: col(function (h) { return h === 'name'; }), label: labelEn,
      labelAr: col(function (h) { return /^label::.*(arab|\(ar\))/.test(h); }), hint: col(function (h) { return h === 'hint' || /^hint::(english|en)/.test(h); }),
      relevant: col(function (h) { return h === 'relevant' || h === 'relevance'; }), required: col(function (h) { return h === 'required'; }),
      parameters: col(function (h) { return h === 'parameters'; })
    };
    // Choices
    var chHead = (ch[0] || []).map(function (h) { return clean(h).toLowerCase(); });
    var cc = { list: chHead.indexOf('list_name') > -1 ? chHead.indexOf('list_name') : chHead.indexOf('list name'), name: chHead.indexOf('name'), label: -1, labelAr: -1 };
    chHead.forEach(function (h, i) { if (cc.label < 0 && (h === 'label' || /^label::(english|en\b|.*\(en\))/.test(h))) cc.label = i; if (cc.labelAr < 0 && /^label::.*(arab|\(ar\))/.test(h)) cc.labelAr = i; });
    if (cc.label < 0) chHead.forEach(function (h, i) { if (cc.label < 0 && /^label/.test(h) && i !== cc.labelAr) cc.label = i; });
    var lists = {};
    ch.slice(1).forEach(function (r) {
      var ln = clean(r[cc.list]); if (!ln) return;
      (lists[ln] = lists[ln] || []).push({ value: clean(r[cc.name]), label: clean(r[cc.label]), label_ar: cc.labelAr > -1 ? clean(r[cc.labelAr]) : '' });
    });
    var items = [], groups = [];
    sv.slice(1).forEach(function (r) {
      var type = clean(r[c.type]).toLowerCase(), label = c.label > -1 ? clean(r[c.label]) : '';
      if (!type) return;
      if (/^begin[ _](group|repeat)/.test(type)) { groups.push(label || clean(r[c.name])); return; }
      if (/^end[ _](group|repeat)/.test(type)) { groups.pop(); return; }
      if (SKIP_TYPES.test(type) || type === 'note' || !label) return;
      var m = /^(select_one|select_multiple|select_one_from_file|select_multiple_from_file|rank)\s+(\S+)(\s+or_other)?/.exec(type);
      var base = { section: groups[groups.length - 1] || '', name: clean(r[c.name]), text: label, text_ar: c.labelAr > -1 ? clean(r[c.labelAr]) : '', instruction: c.hint > -1 ? clean(r[c.hint]) : '', relevant: c.relevant > -1 ? clean(r[c.relevant]) : '', required: c.required > -1 && /^(yes|true|1)/i.test(clean(r[c.required])) };
      if (m) {
        var list = lists[m[2]] || [];
        base.options = list.map(function (o) { return o.label || o.value; });
        base.options_ar = list.map(function (o) { return o.label_ar; });
        base.values = list.map(function (o) { return o.value; });
        if (m[3]) { base.options.push('Other'); base.values.push('other'); }
        base.type = m[1].indexOf('multiple') > -1 || m[1] === 'rank' ? 'multi' : '';
        base._list = m[2];
      } else if (/^(integer|decimal|int)$/.test(type)) base.type = 'numeric';
      else if (/^(date|datetime|time)$/.test(type)) base.type = 'date';
      else if (type === 'range') {
        var p = c.parameters > -1 ? clean(r[c.parameters]) : '';
        var st = Number((/start=(-?\d+)/.exec(p) || [])[1] || 0), en = Number((/end=(-?\d+)/.exec(p) || [])[1] || 10);
        base.scale = { min: st, max: en, low: '', high: '' };
      } else base.type = 'open';
      var it = makeItem(base);
      if (base._list) it._battery = base._list;
      it._raw = !base.type;
      items.push(it);
    });
    return finish(items, { parser: 'xlsform', lists: Object.keys(lists).length });
  }

  // ---------- validated instruments ----------
  function norm(s) { return clean(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-'); }
  function detectInstruments(items) {
    items.forEach(function (it) {
      var t = norm(it.text);
      SCH.INSTRUMENTS.forEach(function (ins) {
        if (ins.marks.some(function (m) { return t.indexOf(m) > -1; })) { it.instrument = ins.id; it.locked = true; }
      });
    });
    return items;
  }

  // ---------- AI structure: chunks and the verbatim check ----------
  function chunks(text, max) {
    max = max || L.chunkChars;
    var lines = String(text).split(/\r?\n/), out = [], buf = '';
    lines.forEach(function (ln) {
      var next = buf ? buf + '\n' + ln : ln;
      if (next.length > max && buf && (numbered(ln) || /\?\s*$/.test(ln) || next.length > max * 1.3)) { out.push(buf); buf = ln; }
      else buf = next;
    });
    if (buf.trim()) out.push(buf);
    return out;
  }
  function vnorm(s) { return norm(s).replace(/["'`´]/g, '').replace(/\s+/g, ' '); }
  // Every item text and option must appear word for word in the source (spacing, case and quotes aside).
  function verbatim(items, source) {
    var src = vnorm(source), bad = [];
    items.forEach(function (it, i) {
      var t = vnorm(it.text).replace(/^(q(uestion)?\s?)?\d{1,3}[a-z]?\s*[\.\):\-–]\s*/, '');
      if (!t || src.indexOf(t) < 0) bad.push({ index: i, field: 'text', value: it.text });
      (it.options || []).forEach(function (o) {
        var ov = vnorm(o).replace(/^[a-h][\.\)]\s*/, '');
        if (ov && src.indexOf(ov) < 0) bad.push({ index: i, field: 'option', value: o });
      });
    });
    return bad;
  }
  function sourceText(lines) {
    return (Array.isArray(lines) ? lines.map(function (l) { return typeof l === 'string' ? l : l.text; }).join('\n') : String(lines)).slice(0, L.sourceChars);
  }

  var API = {
    makeItem: makeItem, inferType: inferType, fromLines: fromLines, fromCsv: fromCsv, parseCsv: parseCsv, csvTemplate: csvTemplate,
    fromXlsForm: fromXlsForm, detectInstruments: detectInstruments, chunks: chunks, verbatim: verbatim, sourceText: sourceText,
    scaleAnchors: scaleAnchors, inlineOptions: inlineOptions, finish: finish, clean: clean, norm: norm, CSV_COLS: CSV_COLS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.TQParse = API;
})(this);
