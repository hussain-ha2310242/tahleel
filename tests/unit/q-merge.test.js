'use strict';
// Agreement across AI runs, merging with rules, rewrites and their re-check, and exports.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const P = require(path.join(__dirname, '../../site/app/q-parse.js'));
const R = require(path.join(__dirname, '../../site/app/q-rules.js'));
const M = require(path.join(__dirname, '../../site/app/q-merge.js'));
const O = require(path.join(__dirname, '../../site/app/q-office.js'));

const AD = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];
const items = () => P.finish([
  P.makeItem({ section: 'Use', text: 'How often do you use AI tools?', options: ['Never', 'Rarely', 'Sometimes', 'Often'] }),
  P.makeItem({ section: 'Use', text: 'How satisfied are you with the speed and accuracy of ChatGPT?', options: AD }),
  P.makeItem({ section: 'About', text: 'What is your age?', options: ['18-20', '20-25'] })
]).items;

test('agreement: a flag in 2 of 3 runs is kept, a flag in 1 of 3 is dropped', () => {
  const runs = [
    [{ item: 'a', code: '3c', reason: 'r1' }, { item: 'b', code: '6c', reason: 'once' }],
    [{ item: 'a', code: '3c', reason: 'r2' }],
    []
  ];
  const out = M.agreement(runs);
  assert.equal(out.length, 1);
  assert.equal(out[0].item, 'a');
  assert.equal(out[0].agree, 2);
  assert.equal(out[0].runs, 3);
  assert.equal(out[0].message, 'r1');
});
test('agreement: one run keeps everything; a custom threshold applies', () => {
  assert.equal(M.agreement([[{ item: 'a', code: '3c', reason: 'x' }]]).length, 1);
  const runs = [[{ item: 'a', code: '3c', reason: 'x' }], [{ item: 'a', code: '3c', reason: 'y' }], []];
  assert.equal(M.agreement(runs, 3).length, 0);
});
test('agreement: the two passes are counted separately', () => {
  const runs = [[{ item: 'a', code: '3c', reason: 'x', pass: 'appraise' }, { item: 'a', code: '3c', reason: 'y', pass: 'cognitive' }]];
  assert.equal(M.agreement(runs).length, 2);
});
test('merge: an AI flag in the same QAS step as a rule flag marks it "both"', () => {
  const it = items();
  const rules = R.run(it);
  const r1 = rules.find(f => f.rule === 'R1');
  const merged = M.merge(rules, [{ id: 'AI:x', source: 'ai', item: r1.item, code: '4c', agree: 3, runs: 3, message: 'Two things.', severity: 'review' }], it);
  const hit = merged.find(f => f.rule === 'R1');
  assert.equal(hit.source, 'both');
  assert.equal(hit.aiMessage, 'Two things.');
  assert.equal(merged.filter(f => f.source === 'ai').length, 0);
});
test('merge: an AI flag with no matching rule stays as its own flag, sorted by item', () => {
  const it = items();
  const merged = M.merge([], [{ id: 'AI:y', source: 'ai', item: it[2].id, code: '6c', agree: 2, runs: 3, message: 'm', severity: 'review' }, { id: 'AI:z', source: 'ai', item: it[0].id, code: '3c', agree: 2, runs: 3, message: 'm', severity: 'review' }], it);
  assert.deepEqual(merged.map(f => f.item), [it[0].id, it[2].id]);
});
test('summary counts flags by step, severity and source', () => {
  const it = items();
  const s = M.summary(R.run(it), it);
  assert.equal(s.items, 3);
  assert.ok(s.flags > 0 && s.severity.warning > 0);
  assert.equal(s.source.rule, s.flags);
});

test('rewrite: a split replaces one item with two and keeps the original', () => {
  const it = items();
  const out = M.applyRewrite(it, it[1].id, { split: [{ text: 'How satisfied are you with the speed of ChatGPT?' }, { text: 'How satisfied are you with the accuracy of ChatGPT?' }] });
  assert.equal(out.length, 4);
  assert.equal(out[1].original.text, it[1].text);
  assert.deepEqual(out.map(x => x.order), [1, 2, 3, 4]);
  assert.notEqual(out[1].id, out[2].id);
});
test('recheck: a split clears the double-barrelled rule', () => {
  const it = items();
  const flag = R.run(it).find(f => f.rule === 'R1');
  const rc = M.recheck(it, it[1].id, { split: [{ text: 'How satisfied are you with the speed of ChatGPT?' }, { text: 'How satisfied are you with the accuracy of ChatGPT?' }] }, flag);
  assert.equal(rc.cleared, true);
});
test('recheck: a rewrite that keeps the problem is not cleared', () => {
  const it = items();
  const flag = R.run(it).find(f => f.rule === 'R7');
  const rc = M.recheck(it, it[0].id, { text: 'How often do you use AI chatbots?' }, flag);
  assert.equal(rc.cleared, false);
});
test('recheck: a rewrite that adds a new warning reports it', () => {
  const it = items();
  const flag = R.run(it).find(f => f.rule === 'R7');
  const rc = M.recheck(it, it[0].id, { text: "In the past 7 days, don't you agree you used AI tools often?", options: ['Yes', 'No'] }, flag);
  assert.equal(rc.cleared, true);
  assert.ok(rc.added.some(f => f.rule === 'R2'));
});
test('recheck: AI-only flags cannot be cleared by code (null)', () => {
  const it = items();
  assert.equal(M.recheck(it, it[0].id, { text: 'In the past 7 days, how many days did you use AI tools?' }, { source: 'ai', code: '3c' }).cleared, null);
});

test('toConstructs: sections become constructs; scales become labelled options', () => {
  const it = P.finish([
    P.makeItem({ section: 'USE OF AI', text: 'How useful are AI tools?', scale: { min: 1, max: 3, low: 'Not', high: 'Very' } }),
    P.makeItem({ section: 'USE OF AI', text: 'Do you pay for AI tools?', options: ['Yes', 'No'] })
  ]).items;
  const c = M.toConstructs(it, 'x.docx');
  assert.equal(c.length, 1);
  assert.equal(c[0].name, 'Use of AI');
  assert.deepEqual(c[0].questions[0].options, ['1 Not', '2', '3 Very']);
  assert.equal(c[0].questions[0].responseType, 'single');
});
test('toXlsForm: a valid XLSForm with groups, shared lists and Arabic labels', async () => {
  const it = P.finish([
    P.makeItem({ section: 'A', text: 'I like it.', options: AD, text_ar: 'أحبه' }),
    P.makeItem({ section: 'A', text: 'I use it.', options: AD }),
    P.makeItem({ section: 'B', text: 'How old are you?' }),
    P.makeItem({ section: 'B', text: 'Which apps? Select all that apply.', options: ['X', 'Y', 'Other'] })
  ]).items;
  const sheets = M.toXlsForm(it, 'Test form');
  const survey = sheets[0].rows, choices = sheets[1].rows;
  assert.deepEqual(survey[0], ['type', 'name', 'label', 'label::Arabic (ar)', 'hint', 'required', 'relevant']);
  assert.equal(survey.filter(r => r[0] === 'begin_group').length, 2);
  assert.equal(survey.filter(r => r[0] === 'end_group').length, 2);
  const lists = survey.filter(r => /^select_one /.test(r[0])).map(r => r[0]);
  assert.equal(lists[0], lists[1], 'identical scales share one choice list');
  assert.ok(survey.some(r => r[0] === 'integer'));
  assert.ok(survey.some(r => /^select_multiple /.test(r[0])));
  assert.equal(choices.length - 1, 5 + 3);
  const book = await O.readXlsx(O.writeXlsx(sheets));
  const back = P.fromXlsForm(book);
  assert.equal(back.items.length, 4);
  assert.equal(back.items[0].text_ar, 'أحبه');
});
test('toCsv round-trips through fromCsv', () => {
  const it = items();
  const back = P.fromCsv(M.toCsv(it)).items;
  assert.deepEqual(back.map(x => x.text), it.map(x => x.text));
  assert.deepEqual(back.map(x => x.options), it.map(x => x.options));
});
