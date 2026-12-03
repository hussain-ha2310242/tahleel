'use strict';
// Parsers: pasted text, Word, CSV template, XLSForm; the verbatim check; zip and xlsx round trips.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const P = require(path.join(__dirname, '../../site/app/q-parse.js'));
const O = require(path.join(__dirname, '../../site/app/q-office.js'));
const S = require(path.join(__dirname, '../../site/app/q-sample.js'));
const R = require(path.join(__dirname, '../../site/app/q-rules.js'));
const FX = p => fs.readFileSync(path.join(__dirname, '../fixtures', p));

test('text: numbered questions with options on their own lines', () => {
  const r = P.fromLines('1. What is your gender?\nMale\nFemale\n2. How old are you?');
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0].options, ['Male', 'Female']);
  assert.equal(r.items[1].type, 'numeric');
});
test('text: boxes and slashes become options', () => {
  const r = P.fromLines('Q1) Do you smoke? ☐ Yes ☐ No\nQ2) Rate the service\nPoor / Fair / Good / Excellent');
  assert.deepEqual(r.items[0].options, ['Yes', 'No']);
  assert.equal(r.items[0].type, 'yesno');
  assert.deepEqual(r.items[1].options, ['Poor', 'Fair', 'Good', 'Excellent']);
});
test('text: lettered options and "select all" make a multiple-choice item', () => {
  const r = P.fromLines('3. Which services did you use? Select all that apply.\na) Pharmacy\nb) Laboratory\nc) Other');
  assert.equal(r.items[0].type, 'multi');
  assert.deepEqual(r.items[0].options, ['Pharmacy', 'Laboratory', 'Other']);
});
test('text: a block header gives its scale to the statements under it', () => {
  const r = P.fromLines('Please indicate how much you agree with each statement.\nStrongly disagree | Disagree | Neutral | Agree | Strongly agree\n1. The course was useful.\n2. The course was clear.');
  assert.equal(r.items.length, 2);
  assert.ok(r.items.every(i => i.type === 'likert5' && i.options.length === 5));
});
test('text: an end-labelled numbered scale is kept as a scale', () => {
  const r = P.fromLines('5. How useful is the app?\n1 = Not useful 5 = Very useful');
  assert.deepEqual(r.items[0].scale, { min: 1, max: 5, low: 'Not useful', high: 'Very useful' });
  assert.equal(r.items[0].type, 'scale');
});
test('text: a fully labelled numbered scale becomes options with values', () => {
  const r = P.fromLines('5. How useful is the app?\n1 = Not useful, 2 = Slightly useful, 3 = Useful, 4 = Very useful');
  assert.deepEqual(r.items[0].options, ['Not useful', 'Slightly useful', 'Useful', 'Very useful']);
  assert.deepEqual(r.items[0].values, ['1', '2', '3', '4']);
});
test('text: headings become sections; title and introduction are not items', () => {
  const r = P.fromLines('Staff Survey\nThis takes five minutes.\nSECTION A: WORKLOAD\n1. How many hours did you work last week?\nSECTION B: SUPPORT\n2. Who do you ask for help?');
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].section, 'WORKLOAD');
  assert.equal(r.items[1].section, 'SUPPORT');
});
test('text: the sample questionnaire parses into 18 items with the PHQ-9 items locked', () => {
  const r = P.fromLines(S.SAMPLE_TEXT);
  assert.equal(r.items.length, 18);
  const locked = r.items.filter(i => i.locked);
  assert.equal(locked.length, 2);
  assert.ok(locked.every(i => i.instrument === 'phq9' && i.options.length === 4));
});
test('sample: every planted problem is caught by its rule', () => {
  const items = P.fromLines(S.SAMPLE_TEXT).items;
  const flags = R.run(items, {});
  for (const [n, rules] of Object.entries(S.SAMPLE_EXPECT)) {
    const it = items[Number(n) - 1];
    for (const rule of rules) assert.ok(flags.some(f => f.rule === rule && f.item === it.id), 'question ' + n + ' should have ' + rule);
  }
});

test('word: paragraphs, lettered options, and a table block are read', async () => {
  const lines = await O.readDocx(FX('clinic.docx'));
  const r = P.fromLines(lines);
  assert.equal(r.items.length, 7);
  assert.equal(r.items[0].options.length, 4);
  assert.equal(r.items[2].type, 'multi');
  assert.deepEqual(r.items.slice(3, 6).map(i => i.type), ['likert5', 'likert5', 'likert5']);
  assert.equal(r.items[3].section, 'Opinions');
  assert.equal(r.items[6].type, 'open');
  assert.deepEqual(P.verbatim(r.items, P.sourceText(lines)), []);
});

test('xlsform: groups, choices, Arabic labels, skip logic and ranges', async () => {
  const book = await O.readXlsx(FX('health-xlsform.xlsx'));
  const r = P.fromXlsForm(book);
  assert.equal(r.items.length, 6);
  const by = n => r.items.find(i => i.name === n);
  assert.equal(by('age').type, 'numeric');
  assert.equal(by('age').text_ar, 'كم عمرك؟');
  assert.equal(by('age').section, 'Background');
  assert.equal(by('smoke').type, 'yesno');
  assert.deepEqual(by('smoke').values, ['yes', 'no']);
  assert.equal(by('cigs').relevant, "${smoke} = 'yes'");
  assert.equal(by('sport').type, 'multi');
  assert.equal(by('sport').instruction, 'Select all that apply');
  assert.deepEqual(by('health').scale, { min: 1, max: 5, low: '', high: '' });
  assert.equal(by('a1').type, 'likert5');
  // R22 catches the condition that points at a question that does not exist.
  assert.ok(R.run(r.items).some(f => f.rule === 'R22' && f.item === by('a1').id));
});
test('xlsform: a workbook without a survey sheet is refused with a clear message', () => {
  assert.throws(() => P.fromXlsForm({ sheets: { Sheet1: [['a']] } }), /no "survey" sheet/);
});

test('csv: the template round-trips', () => {
  const r = P.fromCsv(P.csvTemplate());
  assert.equal(r.items.length, 4);
  assert.equal(r.items[1].type, 'single');
  assert.deepEqual(r.items[1].options, ['Male', 'Female', 'Prefer not to say']);
  assert.equal(r.items[2].text, 'In the past month, how often did you use AI tools for coursework?');
});
test('csv: quoted cells with commas and quotes', () => {
  const rows = P.parseCsv('a,b\n"x, y","say ""hi"""\n');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"']]);
});
test('csv: no header means one question per row', () => {
  const r = P.fromCsv('How old are you?\nDo you smoke?,Yes|No\n');
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[1].options, ['Yes', 'No']);
});

test('verbatim: accepts exact wording with numbering, spacing and case differences', () => {
  const src = '1.  How  OLD are you?\n2. Do you smoke?\n  a) Yes\n  b) No';
  assert.deepEqual(P.verbatim([{ text: 'How old are you?', options: [] }, { text: 'Do you smoke?', options: ['Yes', 'No'] }], src), []);
});
test('verbatim: rejects reworded text and invented options', () => {
  const src = '1. How old are you?\n2. Do you smoke?\nYes\nNo';
  const bad = P.verbatim([{ text: 'What is your age?', options: [] }, { text: 'Do you smoke?', options: ['Yes', 'No', 'Sometimes'] }], src);
  assert.equal(bad.length, 2);
  assert.equal(bad[0].field, 'text');
  assert.equal(bad[1].value, 'Sometimes');
});
test('chunks: long text is split at question boundaries', () => {
  const text = Array.from({ length: 80 }, (_, i) => (i + 1) + '. Question number ' + (i + 1) + ' about something quite long here?').join('\n');
  const parts = P.chunks(text, 1200);
  assert.ok(parts.length > 2);
  assert.ok(parts.every(p => /^\d+\. Question/.test(p)));
  assert.equal(parts.join('\n'), text);
});

test('xlsx: written workbooks read back the same', async () => {
  const sheets = [{ name: 'survey', rows: [['type', 'name', 'label'], ['text', 'q1', 'Tell us <more> & "why"'], ['integer', 'q2', 'عمرك']] }];
  const back = await O.readXlsx(O.writeXlsx(sheets));
  assert.deepEqual(back.sheets.survey, sheets[0].rows);
});
test('zip: crc32 matches the standard check value', () => {
  assert.equal(O.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});
test('docx: a non-zip file is refused', async () => {
  await assert.rejects(O.readDocx(new Uint8Array([1, 2, 3, 4])), /Not a valid Office file/);
});
