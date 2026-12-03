'use strict';
// Groq contracts for the Design stage (F12 design_plan, S3 sample_size_plan), plus the regression checks for v0.2 contracts.
// The handler tests replace fetch with a stub, so no network call is made.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const C = require(path.join(__dirname, '../../netlify/functions/chat.js'));

const CANDIDATE_STATE = {
  candidates: [{ id: 'cluster_rct' }],
  clarify: ['Q3', 'icc_source', 'Q6', 'frame'],
  answers: { Q1: 'yes', Q2: 'yes', Q3: 'group', Q5: 'no' }
};
const dreq = (state, objective) => ({ instruction: 'design_plan', target: 'selector', stateText: JSON.stringify(state), objective: objective || 'Pilot a programme in ten colleges.' });
const sreq = (state, objective) => ({ instruction: 'sample_size_plan', target: 'sizing', stateText: JSON.stringify(state), objective: objective || 'Compare two groups on trust.' });

const GOOD_DESIGN = () => ({
  message: 'Whole classes are randomised, so the design follows the rollout.',
  explanations: [{ design: 'cluster_rct', text: 'Randomises whole classes, which keeps the programme intact. It needs more participants to offset clustering.' }],
  questions: [{ id: 'Q3' }],
  proposals: [{ field: 'icc', value: 0.05, source: 'assumption', reason: 'Planning assumption for class-level outcomes.' }]
});
const GOOD_SIZING = () => ({
  message: 'Two independent groups with a medium planning effect.',
  module: 'size_two_means',
  inputs: { d: 0.5, alpha: 0.05, power: 0.8, ratio: 1, tails: 'two' },
  reasons: { d: 'Planning assumption: a medium standardised difference.' }
});
const withEdit = (obj, fn) => { const c = JSON.parse(JSON.stringify(obj)); fn(c); return c; };

// ---------- design_plan (F12) ----------

test('design_plan accepts a reply that explains the candidate and proposes a sourced-as-assumption ICC', () => {
  const r = C.validateDesignPlan(GOOD_DESIGN(), dreq(CANDIDATE_STATE));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.explanations[0].design, 'cluster_rct');
  assert.equal(r.data.questions[0].text, 'Would you randomise individuals, or whole groups such as classes or clinics?', 'question text falls back to the fixed wording');
  assert.equal(r.data.design_id, null);
});

test('design_plan: an ICC claiming a pilot source is rejected, because Groq has no pilot to cite', () => {
  const r = C.validateDesignPlan(withEdit(GOOD_DESIGN(), x => { x.proposals[0].source = 'pilot'; }), dreq(CANDIDATE_STATE));
  assert.equal(r.ok, false);
  assert.match(r.error, /source "assumption"/);
});

test('design_plan: an explanation of a design outside the candidate list is rejected', () => {
  const r = C.validateDesignPlan(withEdit(GOOD_DESIGN(), x => { x.explanations[0].design = 'factorial_rct'; }), dreq(CANDIDATE_STATE));
  assert.equal(r.ok, false);
  assert.match(r.error, /explain only the candidate designs/);
});

test('design_plan: every candidate must be explained', () => {
  const state = { candidates: [{ id: 'cluster_rct' }, { id: 'stepped_wedge' }], clarify: [] };
  const r = C.validateDesignPlan(GOOD_DESIGN(), dreq(state));
  assert.equal(r.ok, false);
  assert.match(r.error, /explain the candidate stepped_wedge/);
});

test('design_plan: a citation, author name or link in the text is rejected', () => {
  const cited = withEdit(GOOD_DESIGN(), x => { x.explanations[0].text = 'Cluster designs suit classes (Hayes et al., 2017).'; });
  assert.match(C.validateDesignPlan(cited, dreq(CANDIDATE_STATE)).error, /citations, author names or links/);
  const linked = withEdit(GOOD_DESIGN(), x => { x.message = 'See https://example.org for the design.'; });
  assert.match(C.validateDesignPlan(linked, dreq(CANDIDATE_STATE)).error, /citations, author names or links/);
});

test('design_plan: a number that is not in the inputs or results is rejected (number check)', () => {
  const r = C.validateDesignPlan(withEdit(GOOD_DESIGN(), x => { x.explanations[0].text = 'Needs about 64 classes per arm.'; }), dreq(CANDIDATE_STATE));
  assert.equal(r.ok, false);
  assert.match(r.error, /numbers that are not in the inputs or results: 64/);
});

test('design_plan: a number from the objective is allowed', () => {
  const r = C.validateDesignPlan(withEdit(GOOD_DESIGN(), x => { x.message = 'Randomising 1000 classes gives a clear cluster design.'; }), dreq(CANDIDATE_STATE, 'Pilot in 1000 classes'));
  assert.equal(r.ok, true, r.error);
});

test('design_plan: no more than three questions, each id from the rule-tree list', () => {
  const four = withEdit(GOOD_DESIGN(), x => { x.questions = [{ id: 'Q3' }, { id: 'icc_source' }, { id: 'Q6' }, { id: 'frame' }]; });
  assert.match(C.validateDesignPlan(four, dreq(CANDIDATE_STATE)).error, /at most three questions/);
  const outside = withEdit(GOOD_DESIGN(), x => { x.questions = [{ id: 'response_rate' }]; });
  assert.match(C.validateDesignPlan(outside, dreq(CANDIDATE_STATE)).error, /not one of/);
});

test('design_plan: a question text is limited to one sentence of plain wording', () => {
  const longQ = withEdit(GOOD_DESIGN(), x => { x.questions = [{ id: 'Q3', text: 'x'.repeat(201) }]; });
  assert.match(C.validateDesignPlan(longQ, dreq(CANDIDATE_STATE)).error, /at most 200 characters/);
});

test('design_plan: design_id must be a candidate, and it is only a suggestion', () => {
  const bad = withEdit(GOOD_DESIGN(), x => { x.design_id = 'parallel_rct'; });
  assert.match(C.validateDesignPlan(bad, dreq(CANDIDATE_STATE)).error, /design_id must be one of the candidate designs/);
  const good = withEdit(GOOD_DESIGN(), x => { x.design_id = 'cluster_rct'; });
  assert.equal(C.validateDesignPlan(good, dreq(CANDIDATE_STATE)).data.design_id, 'cluster_rct');
});

test('design_plan: with no candidates, no explanation and no design_id is allowed; questions are required', () => {
  const none = { candidates: [], clarify: ['Q1', 'Q2'], answers: { Q1: 'unsure' } };
  const onlyQ = { message: 'Do you assign an intervention?', questions: [{ id: 'Q1' }] };
  assert.equal(C.validateDesignPlan(onlyQ, dreq(none)).ok, true);
  const explains = withEdit(onlyQ, x => { x.explanations = [{ design: 'cluster_rct', text: 'Text.' }]; });
  assert.equal(C.validateDesignPlan(explains, dreq(none)).ok, false);
  const nothing = { message: 'Pick an answer first.' };
  assert.match(C.validateDesignPlan(nothing, dreq(none)).error, /ask at least one question/);
});

test('design_plan: a field outside the proposal list is rejected', () => {
  const r = C.validateDesignPlan(withEdit(GOOD_DESIGN(), x => { x.proposals = [{ field: 'sampleSize', value: 100, reason: 'Try this.' }]; }), dreq(CANDIDATE_STATE));
  assert.match(r.error, /proposal field "sampleSize" is not allowed/);
});

test('design_plan: enum and range values are checked against the schema', () => {
  const badEnum = withEdit(GOOD_DESIGN(), x => { x.proposals = [{ field: 'samplingMethod', value: 'random', reason: 'Simple.' }]; });
  assert.match(C.validateDesignPlan(badEnum, dreq(CANDIDATE_STATE)).error, /samplingMethod must be one of/);
  const badRate = withEdit(GOOD_DESIGN(), x => { x.proposals = [{ field: 'responseRate', value: 1.5, reason: 'High.' }]; });
  assert.match(C.validateDesignPlan(badRate, dreq(CANDIDATE_STATE)).error, /responseRate must be between/);
  const okRate = withEdit(GOOD_DESIGN(), x => { x.proposals = [{ field: 'responseRate', value: 0.7, reason: 'Typical for schools.' }]; });
  assert.equal(C.validateDesignPlan(okRate, dreq(CANDIDATE_STATE)).ok, true);
  const frac = withEdit(GOOD_DESIGN(), x => { x.proposals = [{ field: 'clusterSize', value: 2.5, reason: 'Classes.' }]; });
  assert.match(C.validateDesignPlan(frac, dreq(CANDIDATE_STATE)).error, /whole number/);
});

test('design_plan: a proposal reason is short, and a field is proposed once', () => {
  const long = withEdit(GOOD_DESIGN(), x => { x.proposals[0].reason = Array(26).fill('word').join(' '); });
  assert.match(C.validateDesignPlan(long, dreq(CANDIDATE_STATE)).error, /25 words or fewer/);
  const twice = withEdit(GOOD_DESIGN(), x => { x.proposals.push(x.proposals[0]); });
  assert.match(C.validateDesignPlan(twice, dreq(CANDIDATE_STATE)).error, /only once/);
});

test('design_plan: an empty message or a message of the wrong type is rejected', () => {
  assert.match(C.validateDesignPlan(withEdit(GOOD_DESIGN(), x => { x.message = '  '; }), dreq(CANDIDATE_STATE)).error, /message must not be empty/);
  assert.match(C.validateDesignPlan(withEdit(GOOD_DESIGN(), x => { x.message = 4; }), dreq(CANDIDATE_STATE)).error, /message must be text/);
});

test('design_plan: an explanation over 120 words is rejected', () => {
  const r = C.validateDesignPlan(withEdit(GOOD_DESIGN(), x => { x.explanations[0].text = Array(121).fill('a').join(' '); }), dreq(CANDIDATE_STATE));
  assert.match(r.error, /120 words or fewer/);
});

// ---------- sample_size_plan (S3) ----------

test('sample_size_plan accepts a module, inputs and reasons that the sizing validator accepts', () => {
  const r = C.validateSizingPlan(GOOD_SIZING(), sreq({}));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.module, 'size_two_means');
  assert.deepEqual(r.data.inputs, { d: 0.5, alpha: 0.05, power: 0.8, ratio: 1, tails: 'two' });
});

test('sample_size_plan: the module must be in the sizing pool', () => {
  const r = C.validateSizingPlan(withEdit(GOOD_SIZING(), x => { x.module = 'size_three_means'; }), sreq({}));
  assert.match(r.error, /module must be one of/);
});

test('sample_size_plan: an input the module does not accept is rejected by the sizing validator', () => {
  const r = C.validateSizingPlan(withEdit(GOOD_SIZING(), x => { x.module = 'size_paired_means'; x.inputs = { dz: 0.5, ratio: 2 }; x.reasons = { dz: 'Assumed effect.' }; }), sreq({}));
  assert.equal(r.ok, false);
  assert.match(r.error, /Unknown input "ratio"/);
});

test('sample_size_plan: the copied support-file example (mean difference 3, SD 8, d 0.375) is rejected', () => {
  const r = C.validateSizingPlan(withEdit(GOOD_SIZING(), x => { x.inputs = { meanDiff: 3, sd: 8 }; x.reasons = { meanDiff: 'Assumed difference.', sd: 'Assumed SD.' }; }), sreq({}));
  assert.match(r.error, /Do not reuse the support-file example/);
  const d = C.validateSizingPlan(withEdit(GOOD_SIZING(), x => { x.inputs = { d: 0.375 }; }), sreq({}));
  assert.match(d.error, /Do not reuse/);
});

test('sample_size_plan: a sample size in the message is rejected, because code computes n', () => {
  const r = C.validateSizingPlan(withEdit(GOOD_SIZING(), x => { x.message = 'About 64 per group are needed.'; }), sreq({}));
  assert.match(r.error, /numbers that are not in the inputs or results: 64/);
});

test('sample_size_plan: every effect input needs a reason; defaults do not', () => {
  const r = C.validateSizingPlan(withEdit(GOOD_SIZING(), x => { x.reasons = {}; }), sreq({}));
  assert.match(r.error, /give a reason for d/);
  const defaultsNoReason = withEdit(GOOD_SIZING(), x => { x.inputs = { d: 0.5, power: 0.8, alpha: 0.05 }; x.reasons = { d: 'Medium effect assumed.' }; });
  assert.equal(C.validateSizingPlan(defaultsNoReason, sreq({})).ok, true, 'power and alpha need no reason');
});

test('sample_size_plan: a reason for a key that is not an input or a proposal is rejected', () => {
  const r = C.validateSizingPlan(withEdit(GOOD_SIZING(), x => { x.reasons.sd = 'Pilot SD.'; }), sreq({}));
  assert.match(r.error, /reason for "sd" has no matching input/);
});

test('sample_size_plan: an ICC proposal needs the assumption tag; a response-rate proposal is checked against its range', () => {
  const icc = withEdit(GOOD_SIZING(), x => { x.proposals = [{ field: 'icc', value: 0.05, source: 'user', reason: 'Classes.' }]; });
  assert.match(C.validateSizingPlan(icc, sreq({})).error, /must carry source "assumption"/);
  const rr = withEdit(GOOD_SIZING(), x => { x.proposals = [{ field: 'responseRate', value: 0.7, reason: 'Typical for schools.' }]; });
  assert.equal(C.validateSizingPlan(rr, sreq({})).ok, true);
});

test('sample_size_plan: inputs must be an object', () => {
  assert.match(C.validateSizingPlan(withEdit(GOOD_SIZING(), x => { x.inputs = 'd=0.5'; }), sreq({})).error, /inputs must be an object/);
});

// ---------- request wiring and prompts ----------

test('sanitizeRequest: the design instructions take their own targets and reject others', () => {
  assert.equal(C.sanitizeRequest({ instruction: 'design_plan', target: 'selector', state: {} }).ok, true);
  assert.equal(C.sanitizeRequest({ instruction: 'sample_size_plan', target: 'sizing', state: {} }).ok, true);
  assert.match(C.sanitizeRequest({ instruction: 'design_plan', target: 'design', state: {} }).error, /Target must be selector/);
  assert.match(C.sanitizeRequest({ instruction: 'sample_size_plan', target: 'selector', state: {} }).error, /Target must be sizing/);
});

test('sanitizeRequest: stage instructions keep the stage targets (regression)', () => {
  assert.equal(C.sanitizeRequest({ instruction: 'start', target: 'population', state: {} }).ok, true);
  assert.match(C.sanitizeRequest({ instruction: 'start', target: 'selector', state: {} }).error, /Unknown target/);
  assert.match(C.sanitizeRequest({ instruction: 'drop_tables', target: 'population', state: {} }).error, /Unknown instruction/);
});

test('buildMessages: design instructions get their own system prompt and the allowed vocabulary', () => {
  const msgs = C.buildMessages(C.sanitizeRequest({ instruction: 'design_plan', target: 'selector', state: CANDIDATE_STATE, objective: 'Pilot' }));
  assert.equal(msgs[0].content, C.SYSTEM_FOR.design_plan);
  const user = JSON.parse(msgs[1].content);
  const icc = user.allowed.proposalFields.filter(f => f.field === 'icc')[0];
  assert.equal(icc.requireSource, 'assumption');
  assert.deepEqual(user.allowed.clarifyIds.slice(0, 3), ['Q1', 'Q2', 'Q3']);
});

test('buildMessages: sizing gets the module list, keys and ranges; stage instructions get neither', () => {
  const s = JSON.parse(C.buildMessages(C.sanitizeRequest({ instruction: 'sample_size_plan', target: 'sizing', state: {} }))[1].content);
  assert.ok(s.allowed.sizingModules.indexOf('size_two_means') > -1);
  assert.ok(s.allowed.sizingKeys.size_two_means.indexOf('meanDiff') > -1);
  const stage = C.buildMessages(C.sanitizeRequest({ instruction: 'start', target: 'population', state: {} }));
  assert.equal(stage[0].content, C.SYSTEM);
  assert.equal(JSON.parse(stage[1].content).allowed, undefined);
});

test('validate dispatches the two design instructions to their own validators', () => {
  assert.equal(C.validate(GOOD_DESIGN(), dreq(CANDIDATE_STATE)).ok, true);
  assert.equal(C.validate(GOOD_SIZING(), sreq({})).ok, true);
  assert.equal(C.validate(withEdit(GOOD_SIZING(), x => { x.module = 'x'; }), sreq({})).ok, false);
});

// ---------- shared number and text rules ----------

test('okNumber: small counts always pass; other numbers must match the allowed set within tolerance', () => {
  assert.equal(C.okNumber(12, []), true);
  assert.equal(C.okNumber(13, []), false);
  assert.equal(C.okNumber(0.05, [0.05]), true);
  assert.equal(C.okNumber(0.051, [0.05]), true, 'within the 0.006 tolerance');
  assert.equal(C.okNumber(0.06, [0.05]), false);
});

test('textProblem: length, citation and number checks each return a message', () => {
  assert.equal(C.textProblem('Plain text.', 20, [], 'x'), null);
  assert.match(C.textProblem('abcdefghij', 5, [], 'x'), /at most 5/);
  assert.match(C.textProblem('Smith et al. found it.', 100, [], 'x'), /citations/);
  assert.match(C.textProblem('Uses 99 items.', 100, [], 'x'), /numbers/);
});

test('numbersIn reads integers and decimals from text', () => {
  assert.deepEqual(C.numbersIn('d = 0.5, n = 64, Q3'), [0.5, 64, 3]);
});

// ---------- v0.2 report contract (regression) ----------

test('validate: a report whose number is not in the results is rejected, and one that uses results passes', () => {
  const state = { results: [{ id: 't1', value: 2.5 }], n: 128 };
  const req = { instruction: 'report', target: 'report', stateText: JSON.stringify(state), objective: '' };
  const good = { summary: 'The effect was 2.5 across 128 people.', findings: [{ id: 't1', story: 'The effect was 2.5.' }], limitations: 'Small sample.' };
  assert.equal(C.validate(good, req).ok, true);
  const bad = Object.assign({}, good, { summary: 'The effect was 9.9.' });
  assert.match(C.validate(bad, req).error, /not in the results: 9\.9/);
});

test('validate: a stage reply still passes the stage shape rules (regression)', () => {
  const req = { instruction: 'start', target: 'population', stateText: '{}', objective: '', history: [] };
  const reply = {
    message: 'Population set.',
    subSteps: [{ id: 'who', label: 'Who', stage: 'population' }, { id: 'where', label: 'Where', stage: 'population' }],
    fields: [
      { id: 'who', stage: 'population', sub: 'who', label: 'Who', type: 'text', value: 'Students' },
      { id: 'where', stage: 'population', sub: 'where', label: 'Where', type: 'text', value: 'Doha' },
      { id: 'size', stage: 'population', sub: 'where', label: 'Size', type: 'text', value: '1000' }
    ]
  };
  assert.equal(C.validate(reply, req).ok, true);
  assert.equal(C.validate({ message: 'x', fields: [] }, req).ok, false);
});

// ---------- handler with a stubbed Groq (retry, fallback, errors) ----------

function stubFetch(replies) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push(body);
    const r = replies.shift();
    if (r.status) return { ok: false, status: r.status, json: async () => ({ error: { message: r.message || '' } }) };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: r.content } }] }) };
  };
  return calls;
}

async function call(body) {
  const res = await C.handler({ httpMethod: 'POST', body: JSON.stringify(body) });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}

const designBody = () => ({ instruction: 'design_plan', target: 'selector', objective: 'Pilot', state: CANDIDATE_STATE });
const quiet = fn => async () => {
  const log = console.log; console.log = () => {};
  const savedKey = process.env.GROQ_API_KEY; process.env.GROQ_API_KEY = 'test-key';
  const savedFetch = globalThis.fetch;
  try { await fn(); } finally { console.log = log; globalThis.fetch = savedFetch; process.env.GROQ_API_KEY = savedKey; }
};

test('handler: a valid design reply returns 200 with the validated data', quiet(async () => {
  const calls = stubFetch([{ content: JSON.stringify(GOOD_DESIGN()) }]);
  const r = await call(designBody());
  assert.equal(r.status, 200);
  assert.equal(r.body.data.explanations[0].design, 'cluster_rct');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].response_format.type, 'json_object');
}));

test('handler: a reply with a foreign design is retried once with the validation message, then accepted', quiet(async () => {
  const bad = withEdit(GOOD_DESIGN(), x => { x.explanations[0].design = 'factorial_rct'; });
  const calls = stubFetch([{ content: JSON.stringify(bad) }, { content: JSON.stringify(GOOD_DESIGN()) }]);
  const r = await call(designBody());
  assert.equal(r.status, 200);
  assert.equal(calls.length, 2);
  const retry = calls[1].messages.map(m => m.content).join('\n');
  assert.match(retry, /did not match the schema: explain only the candidate designs/);
}));

test('handler: a reply that fails validation twice returns 502, never a partial result', quiet(async () => {
  const bad = withEdit(GOOD_DESIGN(), x => { x.proposals[0].source = 'pilot'; });
  stubFetch([{ content: JSON.stringify(bad) }, { content: JSON.stringify(bad) }]);
  const r = await call(designBody());
  assert.equal(r.status, 502);
  assert.match(r.body.error, /incomplete/);
}));

test('handler: malformed JSON twice returns 502', quiet(async () => {
  stubFetch([{ content: 'not json' }, { content: '{"message":' }]);
  const r = await call(designBody());
  assert.equal(r.status, 502);
}));

test('handler: a model that is missing (404) hands over to the fallback model', quiet(async () => {
  const calls = stubFetch([{ status: 404, message: 'model not found' }, { content: JSON.stringify(GOOD_SIZING()) }]);
  const r = await call({ instruction: 'sample_size_plan', target: 'sizing', objective: 'Compare two groups', state: {} });
  assert.equal(r.status, 200);
  assert.equal(calls[1].model, C.FALLBACK_MODEL);
}));

test('handler: rate limits on every model return 502 with the rate-limit message', quiet(async () => {
  stubFetch([{ status: 429, message: 'Rate limit reached. Please try again in 12s.' }, { status: 429, message: 'Rate limit reached.' }, { status: 429, message: 'limit' }]);
  const r = await call(designBody());
  assert.equal(r.status, 502);
  assert.match(r.body.error, /rate limit/i);
}));

test('handler: a missing key returns 500; a wrong target returns 400 without calling Groq', quiet(async () => {
  const calls = stubFetch([]);
  process.env.GROQ_API_KEY = '';
  assert.equal((await call(designBody())).status, 500);
  process.env.GROQ_API_KEY = 'test-key';
  assert.equal((await call({ instruction: 'design_plan', target: 'design', objective: 'x', state: {} })).status, 400);
  assert.equal(calls.length, 0);
}));

test('handler: GET reports the version 0.4.0 and the model chain without the key', quiet(async () => {
  const res = await C.handler({ httpMethod: 'GET' });
  const body = JSON.parse(res.body);
  assert.equal(body.version, '0.4.0');
  assert.equal(JSON.stringify(body).indexOf('test-key'), -1);
}));

test('sub_objectives: keeps 2 to 6 distinct sentences, rejects fewer', () => {
  const C = require('../../netlify/functions/chat.js');
  const ok = C.validateSubObjectives({ message: 'Here they are.', objectives: ['Measure job satisfaction among staff', 'Measure job satisfaction among staff', { text: 'Compare satisfaction by ministry' }, 'Hi', 'Identify factors linked to satisfaction'] });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.data.objectives, ['Measure job satisfaction among staff', 'Compare satisfaction by ministry', 'Identify factors linked to satisfaction']);
  assert.equal(C.validateSubObjectives({ objectives: ['Only one objective here'] }).ok, false);
  assert.equal(C.validateSubObjectives({ objectives: 'text' }).ok, false);
  assert.equal(C.SIDE_TARGET.sub_objectives, 'objectives');
});
