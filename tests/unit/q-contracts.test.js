'use strict';
// Groq contracts for questionnaire review: q_structure, q_appraise, q_cognitive, q_rewrite.
// The handler tests replace fetch with a stub, so no network call is made.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const C = require(path.join(__dirname, '../../netlify/functions/chat.js'));

const SOURCE = 'SECTION A\n1. How old are you?\n2. Do you smoke?\n☐ Yes ☐ No\nPlease rate each statement.\nAgree | Disagree\n3. The clinic is clean.';
const req = (instruction, target, state) => C.sanitizeRequest({ instruction, target, objective: 'Test', state });
const ITEMS = [
  { id: 'i1', text: 'How often do you exercise?', options: ['Never', 'Sometimes', 'Often'], type: 'single' },
  { id: 'i2', text: 'How satisfied are you with the speed and accuracy of the service?', options: ['Bad', 'Good'], type: 'single' }
];

test('sanitize: questionnaire instructions need their own targets', () => {
  assert.equal(req('q_structure', 'q_parse', {}).ok, true);
  assert.equal(req('q_appraise', 'q_review', {}).ok, true);
  assert.equal(req('q_cognitive', 'q_review', {}).ok, true);
  assert.equal(req('q_rewrite', 'q_improve', {}).ok, true);
  assert.equal(req('q_appraise', 'questions', {}).ok, false);
  assert.equal(req('q_rewrite', 'plan', {}).ok, false);
});
test('messages: appraisal prompts carry the QAS codes; structure prompts carry the source', () => {
  const m = C.buildMessages(req('q_appraise', 'q_review', { items: ITEMS }));
  assert.match(m[0].content, /QAS-99/);
  assert.equal(JSON.parse(m[1].content).allowed.codes['4c'], 'Double-barrelled');
  const s = C.buildMessages(req('q_structure', 'q_parse', { source: SOURCE }));
  assert.match(s[0].content, /Copy wording exactly/);
  assert.equal(JSON.parse(s[1].content).currentState.source, SOURCE);
});
test('request body: per-instruction token budget and temperature 0 for structure', () => {
  const b = C.requestBody('openai/gpt-oss-120b', [], 'q_structure');
  assert.equal(b.max_completion_tokens, C.MAX_TOKENS.q_structure);
  assert.equal(b.temperature, 0);
  assert.equal(C.requestBody('openai/gpt-oss-120b', [], 'start').max_completion_tokens, 2500);
});

// ---------- q_structure ----------
test('structure: verbatim items pass, with section and scale kept', () => {
  const r = req('q_structure', 'q_parse', { source: SOURCE });
  const v = C.validate({ items: [
    { section: 'SECTION A', text: 'How old are you?', options: [], type: 'numeric' },
    { section: 'SECTION A', text: 'Do you smoke?', options: ['Yes', 'No'], type: 'yesno' },
    { section: 'SECTION A', text: 'The clinic is clean.', options: ['Agree', 'Disagree'], type: 'bogus' }
  ] }, r);
  assert.equal(v.ok, true);
  assert.equal(v.data.items.length, 3);
  assert.equal(v.data.items[2].type, '');
});
test('structure: reworded text is rejected with the item named', () => {
  const v = C.validate({ items: [{ text: 'What is your age?', options: [] }] }, req('q_structure', 'q_parse', { source: SOURCE }));
  assert.equal(v.ok, false);
  assert.match(v.error, /item 1 text "What is your age\?" is not in the source/);
});
test('structure: an invented option is rejected', () => {
  const v = C.validate({ items: [{ text: 'Do you smoke?', options: ['Yes', 'No', 'Sometimes'] }] }, req('q_structure', 'q_parse', { source: SOURCE }));
  assert.equal(v.ok, false);
  assert.match(v.error, /Sometimes/);
});
test('structure: a section not in the source is blanked, not rejected', () => {
  const v = C.validate({ items: [{ section: 'Smoking habits', text: 'Do you smoke?', options: ['Yes', 'No'] }] }, req('q_structure', 'q_parse', { source: SOURCE }));
  assert.equal(v.ok, true);
  assert.equal(v.data.items[0].section, '');
});
test('structure: empty lists and missing source are rejected', () => {
  assert.equal(C.validate({ items: [] }, req('q_structure', 'q_parse', { source: SOURCE })).ok, false);
  assert.equal(C.validate({ items: [{ text: 'x' }] }, req('q_structure', 'q_parse', {})).ok, false);
});

// ---------- q_appraise / q_cognitive ----------
const appraise = d => C.validate(d, req('q_appraise', 'q_review', { items: ITEMS }));
test('appraise: valid flags pass with their item, code, span and reason', () => {
  const v = appraise({ items: [{ id: 'i1', flags: [{ code: '3d', span: '', reason: 'No time period is given.' }, { code: '7d', span: 'Sometimes', reason: 'Vague frequency words.' }] }, { id: 'i2', flags: [{ code: '4c', span: 'speed and accuracy', reason: 'Asks about two things.' }] }] });
  assert.equal(v.ok, true);
  assert.equal(v.data.flags.length, 3);
  assert.deepEqual(v.data.flags[2], { item: 'i2', code: '4c', span: 'speed and accuracy', reason: 'Asks about two things.', stage: '', pass: 'appraise' });
});
test('appraise: an unknown item id or code makes the reply retry', () => {
  assert.equal(appraise({ items: [{ id: 'zz', flags: [] }] }).ok, false);
  assert.equal(appraise({ items: [{ id: 'i1', flags: [{ code: '9z', span: '', reason: 'x' }] }] }).ok, false);
  assert.equal(appraise({ items: [{ id: 'i1' }] }).ok, false);
  assert.equal(appraise({ flags: [] }).ok, false);
});
test('appraise: a flag whose evidence is not in the item is dropped and counted', () => {
  const v = appraise({ items: [{ id: 'i1', flags: [{ code: '3c', span: 'frequently', reason: 'Vague word.' }, { code: '3d', span: '', reason: 'No period.' }] }] });
  assert.equal(v.ok, true);
  assert.equal(v.data.flags.length, 1);
  assert.equal(v.data.dropped, 1);
});
test('appraise: citations, long reasons and repeated codes are dropped', () => {
  const v = appraise({ items: [{ id: 'i1', flags: [
    { code: '3d', span: '', reason: 'Willis et al. say this needs a period.' },
    { code: '3c', span: '', reason: Array(40).fill('word').join(' ') },
    { code: '7d', span: '', reason: 'Vague options.' },
    { code: '7d', span: '', reason: 'Vague options again.' }
  ] }] });
  assert.equal(v.ok, true);
  assert.deepEqual(v.data.flags.map(f => f.code), ['7d']);
  assert.equal(v.data.dropped, 2);
});
test('cognitive: stage is required and recorded', () => {
  const r = req('q_cognitive', 'q_review', { items: ITEMS });
  assert.equal(C.validate({ items: [{ id: 'i1', flags: [{ code: '5c', span: '', reason: 'I cannot remember.' }] }] }, r).ok, false);
  const v = C.validate({ items: [{ id: 'i1', flags: [{ stage: 'retrieval', code: '5c', span: '', reason: 'I cannot remember.' }] }] }, r);
  assert.equal(v.ok, true);
  assert.equal(v.data.flags[0].stage, 'retrieval');
  assert.equal(v.data.flags[0].pass, 'cognitive');
});

// ---------- q_rewrite ----------
const rewrite = d => C.validate(d, req('q_rewrite', 'q_improve', { item: ITEMS[0], problems: [{ code: '3d', message: 'No period' }] }));
const M = { meaning_before: 'Exercise frequency.', meaning_after: 'Exercise days last week.', note: 'Added a period.' };
test('rewrite: a single rewrite with new options passes', () => {
  const v = rewrite(Object.assign({ text: 'In the past 7 days, on how many days did you exercise?', options: ['0 days', '1-2 days', '3-4 days', '5-7 days'], type: 'single' }, M));
  assert.equal(v.ok, true);
  assert.equal(v.data.options.length, 4);
});
test('rewrite: a split into two questions passes', () => {
  const v = rewrite(Object.assign({ split: [{ text: 'How satisfied are you with the speed of the service?' }, { text: 'How satisfied are you with the accuracy of the service?' }] }, M));
  assert.equal(v.ok, true);
  assert.equal(v.data.split.length, 2);
});
test('rewrite: unchanged text, one option, missing meaning or a split of one are rejected', () => {
  assert.equal(rewrite(Object.assign({ text: 'How often do you exercise?' }, M)).ok, false);
  assert.equal(rewrite(Object.assign({ text: 'In the past week, how often did you exercise?', options: ['Only'] }, M)).ok, false);
  assert.equal(rewrite({ text: 'In the past week, how often did you exercise?' }).ok, false);
  assert.equal(rewrite(Object.assign({ split: [{ text: 'Only one question here?' }] }, M)).ok, false);
  assert.equal(rewrite(Object.assign({ text: 'See https://example.com for the question?' }, M)).ok, false);
});

// ---------- handler ----------
function stubFetch(replies) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    const r = replies.shift();
    if (r.status) return { ok: false, status: r.status, json: async () => ({ error: { message: r.message || '' } }) };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: r.content } }] }) };
  };
  return calls;
}
const quiet = fn => async () => {
  const log = console.log; console.log = () => {};
  const savedKey = process.env.GROQ_API_KEY; process.env.GROQ_API_KEY = 'test-key';
  const savedFetch = globalThis.fetch;
  try { await fn(); } finally { console.log = log; globalThis.fetch = savedFetch; process.env.GROQ_API_KEY = savedKey; }
};
async function call(body) {
  const res = await C.handler({ httpMethod: 'POST', body: JSON.stringify(body) });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
test('handler: a reworded structure reply is retried with the reason, then accepted', quiet(async () => {
  const calls = stubFetch([
    { content: JSON.stringify({ items: [{ text: 'What is your age?' }] }) },
    { content: JSON.stringify({ items: [{ text: 'How old are you?' }] }) }
  ]);
  const r = await call({ instruction: 'q_structure', target: 'q_parse', state: { source: SOURCE } });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.items[0].text, 'How old are you?');
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages[calls[1].messages.length - 1].content, /not in the source/);
  assert.equal(calls[0].max_completion_tokens, C.MAX_TOKENS.q_structure);
}));
test('handler: an appraisal reply that stays invalid returns 502', quiet(async () => {
  stubFetch([{ content: JSON.stringify({ items: [{ id: 'nope', flags: [] }] }) }, { content: JSON.stringify({ items: [{ id: 'nope', flags: [] }] }) }]);
  const r = await call({ instruction: 'q_appraise', target: 'q_review', state: { items: ITEMS } });
  assert.equal(r.status, 502);
}));
test('handler: a valid rewrite returns 200', quiet(async () => {
  stubFetch([{ content: JSON.stringify(Object.assign({ text: 'In the past 7 days, on how many days did you exercise?' }, M)) }]);
  const r = await call({ instruction: 'q_rewrite', target: 'q_improve', state: { item: ITEMS[0], problems: [] } });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.meaning_after, M.meaning_after);
}));
