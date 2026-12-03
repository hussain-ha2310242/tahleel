/* Tahleel questionnaire review: read .docx and .xlsx, write .xlsx. No library.
   Office files are zip archives of XML. Reading uses the browser's DecompressionStream (also in Node 18+).
   Writing stores files uncompressed, which every spreadsheet program opens. Files never leave the browser. */
(function (root) {
  'use strict';

  // ---------- zip ----------
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('This browser cannot open compressed files.'));
    var ds = new DecompressionStream('deflate-raw');
    return new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }

  // Returns a promise of { 'path/in/zip': Uint8Array } for the entries whose names pass want().
  function unzip(buf, want) {
    var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var eocd = -1;
    for (var i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
      if (u32(b, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error('Not a valid Office file (no zip directory).'));
    var count = u16(b, eocd + 10), off = u32(b, eocd + 16);
    var jobs = [], out = {};
    for (var n = 0; n < count; n++) {
      if (u32(b, off) !== 0x02014b50) return Promise.reject(new Error('Damaged zip directory.'));
      var method = u16(b, off + 10), csize = u32(b, off + 20), nlen = u16(b, off + 28), xlen = u16(b, off + 30), clen = u16(b, off + 32), loff = u32(b, off + 42);
      var name = new TextDecoder().decode(b.subarray(off + 46, off + 46 + nlen));
      off += 46 + nlen + xlen + clen;
      if (want && !want(name)) continue;
      var start = loff + 30 + u16(b, loff + 26) + u16(b, loff + 28);
      var data = b.subarray(start, start + csize);
      if (method === 0) out[name] = data;
      else if (method === 8) jobs.push((function (nm, d) { return inflateRaw(d).then(function (x) { out[nm] = x; }); })(name, data));
    }
    return Promise.all(jobs).then(function () { return out; });
  }

  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  // files: [{ name, data: Uint8Array | string }] -> Uint8Array (stored, no compression).
  function zip(files) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    function le(n, bytes) { var a = new Uint8Array(bytes); for (var i = 0; i < bytes; i++) a[i] = (n >>> (8 * i)) & 0xff; return a; }
    function cat(list) { var len = list.reduce(function (s, x) { return s + x.length; }, 0), r = new Uint8Array(len), p = 0; list.forEach(function (x) { r.set(x, p); p += x.length; }); return r; }
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      var common = [le(20, 2), le(0x0800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(crc, 4), le(data.length, 4), le(data.length, 4), le(name.length, 2), le(0, 2)];
      var local = cat([le(0x04034b50, 4)].concat(common, [name, data]));
      central.push(cat([le(0x02014b50, 4), le(20, 2)].concat(common, [le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(offset, 4), name])));
      parts.push(local);
      offset += local.length;
    });
    var cd = cat(central);
    var end = cat([le(0x06054b50, 4), le(0, 2), le(0, 2), le(files.length, 2), le(files.length, 2), le(cd.length, 4), le(offset, 4), le(0, 2)]);
    return cat(parts.concat([cd, end]));
  }

  // ---------- XML helpers (regex: Office XML is regular enough for text extraction) ----------
  function unxml(s) {
    return String(s).replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, function (m, e) {
      var k = e.toLowerCase();
      if (k === 'lt') return '<'; if (k === 'gt') return '>'; if (k === 'amp') return '&'; if (k === 'quot') return '"'; if (k === 'apos') return "'";
      return String.fromCodePoint(k.charAt(1) === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
    });
  }
  function xmlEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function text(bytes) { return new TextDecoder().decode(bytes); }

  // ---------- .docx -> lines ----------
  // Each paragraph becomes { text, heading, list, table }. Table rows become one line with cells joined by " | ".
  function paraText(p) {
    var t = '';
    p.replace(/<w:(t|tab|br|cr)\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:t>)/g, function (m, tag, inner) {
      if (tag === 't') t += unxml(inner || ''); else t += tag === 'tab' ? '\t' : '\n';
      return m;
    });
    // Check boxes from form controls and symbol fonts.
    if (/<w14:checkbox|<w:checkBox|<w:sym [^>]*w:char="F0A8"/.test(p) && !/^[☐□]/.test(t)) t = '☐ ' + t;
    return t;
  }
  function docxLines(xml) {
    var body = (/<w:body>([\s\S]*)<\/w:body>/.exec(xml) || [, xml])[1];
    var lines = [];
    var re = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>|<w:p\b[^>]*\/>/g, m;
    while ((m = re.exec(body))) {
      var chunk = m[0];
      if (chunk.indexOf('<w:tbl>') === 0) {
        (chunk.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) || []).forEach(function (tr) {
          var cells = (tr.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) || []).map(function (tc) {
            return (tc.match(/<w:p\b[\s\S]*?<\/w:p>/g) || []).map(paraText).join(' ').replace(/\s+/g, ' ').trim();
          });
          if (cells.some(Boolean)) lines.push({ text: cells.join(' | '), table: true, cells: cells });
        });
        continue;
      }
      var style = (/<w:pStyle w:val="([^"]+)"/.exec(chunk) || [])[1] || '';
      var t = paraText(chunk);
      t.split('\n').forEach(function (part) {
        part = part.replace(/\s+$/, '');
        if (!part.trim()) return;
        lines.push({ text: part, heading: /^(Heading|Title)/i.test(style), list: /<w:numPr>/.test(chunk) });
      });
    }
    return lines;
  }
  function readDocx(buf) {
    return unzip(buf, function (n) { return n === 'word/document.xml'; }).then(function (f) {
      if (!f['word/document.xml']) throw new Error('No document text found in this Word file.');
      return docxLines(text(f['word/document.xml']));
    });
  }

  // ---------- .xlsx -> { sheetName: rows[][] } ----------
  function colIndex(ref) {
    var letters = /^[A-Z]+/.exec(ref)[0], n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  }
  function readXlsx(buf) {
    return unzip(buf, function (n) { return /^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(n); }).then(function (f) {
      if (!f['xl/workbook.xml']) throw new Error('No workbook found in this file.');
      var shared = [];
      if (f['xl/sharedStrings.xml']) {
        (text(f['xl/sharedStrings.xml']).match(/<si>[\s\S]*?<\/si>/g) || []).forEach(function (si) {
          var s = ''; si.replace(/<t\b[^>]*>([\s\S]*?)<\/t>/g, function (m, t) { s += unxml(t); return m; });
          shared.push(s);
        });
      }
      var rels = {};
      text(f['xl/_rels/workbook.xml.rels'] || new Uint8Array()).replace(/<Relationship\b[^>]*>/g, function (r) {
        var id = (/Id="([^"]+)"/.exec(r) || [])[1], target = (/Target="([^"]+)"/.exec(r) || [])[1];
        if (id && target) rels[id] = 'xl/' + target.replace(/^\/?xl\//, '').replace(/^\//, '');
        return r;
      });
      var sheets = {}, order = [];
      text(f['xl/workbook.xml']).replace(/<sheet\b[^>]*>/g, function (s) {
        var name = unxml((/name="([^"]+)"/.exec(s) || [])[1] || ''), rid = (/r:id="([^"]+)"/.exec(s) || [])[1];
        var path = rels[rid] || 'xl/worksheets/sheet' + (order.length + 1) + '.xml';
        var xml = f[path] ? text(f[path]) : '';
        var rows = [];
        (xml.match(/<row\b[\s\S]*?<\/row>|<row\b[^>]*\/>/g) || []).forEach(function (row) {
          var r = Number((/\br="(\d+)"/.exec(row) || [])[1]) - 1;
          var vals = [];
          (row.match(/<c\b[^>]*\/>|<c\b[\s\S]*?<\/c>/g) || []).forEach(function (c) {
            var ref = (/\br="([A-Z]+\d+)"/.exec(c) || [])[1], t = (/\bt="([^"]+)"/.exec(c) || [])[1];
            var v = (/<v>([\s\S]*?)<\/v>/.exec(c) || [])[1];
            var val = '';
            if (t === 's') val = shared[Number(v)] || '';
            else if (t === 'inlineStr') { c.replace(/<t\b[^>]*>([\s\S]*?)<\/t>/g, function (m, x) { val += unxml(x); return m; }); }
            else if (v != null) val = unxml(v);
            vals[ref ? colIndex(ref) : vals.length] = val;
          });
          for (var i = 0; i < vals.length; i++) if (vals[i] == null) vals[i] = '';
          rows[isFinite(r) && r >= 0 ? r : rows.length] = vals;
        });
        for (var i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
        sheets[name] = rows;
        order.push(name);
        return s;
      });
      return { sheets: sheets, order: order };
    });
  }

  // ---------- rows -> .xlsx ----------
  function colName(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  // sheets: [{ name, rows: [[cell, ...], ...] }]. Cells are written as inline strings.
  function writeXlsx(sheets) {
    var files = [];
    files.push({ name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>' });
    files.push({ name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' });
    files.push({ name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      sheets.map(function (s, i) { return '<sheet name="' + xmlEsc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>' });
    files.push({ name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '</Relationships>' });
    sheets.forEach(function (s, i) {
      var rows = s.rows.map(function (row, r) {
        return '<row r="' + (r + 1) + '">' + row.map(function (v, c) {
          if (v == null || v === '') return '';
          return '<c r="' + colName(c) + (r + 1) + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(v) + '</t></is></c>';
        }).join('') + '</row>';
      }).join('');
      files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + rows + '</sheetData></worksheet>' });
    });
    return zip(files);
  }

  var API = { unzip: unzip, zip: zip, crc32: crc32, readDocx: readDocx, docxLines: docxLines, readXlsx: readXlsx, writeXlsx: writeXlsx, unxml: unxml };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.TQOffice = API;
})(this);
