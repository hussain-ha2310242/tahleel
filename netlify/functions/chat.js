// Netlify Function: Groq proxy for Tahleel.
// The API key lives only in the GROQ_API_KEY environment variable. It is never sent to the browser.
// Every model reply is validated against the schema the UI renders. Invalid replies are retried once.

// Design-stage vocabulary and the sizing engine, shared with the browser (same files, loaded with require here).
const SCH = require('../../site/app/design-schema.js');
const SAM = require('../../site/app/sample.js');
// Questionnaire review (v0.4): QAS-99 codes and the parser's text normalisation, shared with the browser.
const QSCH = require('../../site/app/q-schema.js');
const QP = require('../../site/app/q-parse.js');
// Research brief (guided consultation): intents, population kinds and the instruments Tahleel may recommend.
const TR = require('../../site/app/research.js');
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const STAGES = ['population', 'design', 'constructs', 'questions', 'flags'];
const SUB_STAGES = ['population', 'design'];
const INSTRUCTIONS = ['start', 'next', 'prompt', 'regenerate', 'plan', 'translate', 'ask', 'analysis_plan', 'report', 'design_plan', 'sample_size_plan', 'q_structure', 'q_appraise', 'q_cognitive', 'q_rewrite', 'brief', 'sub_objectives'];
// Design-stage contracts use their own target names; they never touch the population or design stage.
const SIDE_TARGET = { design_plan: 'selector', sample_size_plan: 'sizing', q_structure: 'q_parse', q_appraise: 'q_review', q_cognitive: 'q_review', q_rewrite: 'q_improve', brief: 'brief', sub_objectives: 'objectives' };
// Output budget per instruction (reasoning tokens count toward it on gpt-oss models).
const MAX_TOKENS = { brief: 3000, q_structure: 6000, q_appraise: 4000, q_cognitive: 4000, q_rewrite: 2500 };
const FIELD_TYPES = ['text', 'number', 'select', 'multiselect', 'chips', 'range', 'stepper', 'toggle', 'tiles'];
const OPTION_TYPES = ['select', 'multiselect', 'chips', 'tiles'];
const RANGE_TYPES = ['range', 'stepper', 'number'];
const RESPONSE_TYPES = ['likert5', 'likert7', 'single', 'multi', 'rating0_10', 'yesno', 'numeric', 'open'];
const CHOICE_TYPES = ['single', 'multi'];
const FLAG_CATS = ['wording', 'sampling', 'statistics', 'risk'];
const LIMITS = { subSteps: 6, fields: 12, constructs: 8, questions: 6, options: 8, flags: 10, historyItems: 16, stateChars: 9000 };
// gpt-oss-120b by default. If Groq rejects the model or a parameter (HTTP 400 or 404), the call falls back to gpt-oss-20b.
const DEFAULT_MODEL = 'openai/gpt-oss-120b';
const FALLBACK_MODEL = 'openai/gpt-oss-20b';
const MODEL = process.env.GROQ_MODEL || DEFAULT_MODEL;
// Netlify stops synchronous functions after 10 s, so the whole request (call plus retry) fits in 9 s by default.
// The local server sets a longer budget.
const VERSION = '0.4.0';
// Models tried in order. A model that is missing (404), rejects a parameter (400) or is rate-limited (429) hands over to the next.
function modelChain() {
  const list = [MODEL, DEFAULT_MODEL, FALLBACK_MODEL];
  return list.filter(function (m, i) { return m && list.indexOf(m) === i; });
}
function budgetMs() { return Number(process.env.GROQ_BUDGET_MS) || 9000; }

const SYSTEM = `You are the planning engine inside Tahleel, a research-design tool for social science, education and public health in Qatar and the Gulf. Reply with one JSON object and nothing else.

Stages, in order: population, design, constructs, questions, flags.
currentState.subObjectives, when present, lists the specific objectives the user chose. The population, design, constructs and questions must serve every one of them, and nothing outside them.
- population: the target population. Create 2 to 5 sub-steps that suit this objective (for example who, where, eligibility, size) and the fields for each. Always include two chips fields: include (inclusion criteria) and exclude (exclusion criteria), each with 3 to 5 short options. Give age, when relevant, as a range field.
- design: the study type and sampling. Create 2 to 4 sub-steps that suit the objective.
- constructs: 3 to 6 constructs. Each has a name and a one-sentence description. No questions yet.
- questions: for each construct, write exactly questionCount questions when the construct gives one, otherwise 2 to 4. Each question has text and responseType.
- flags: 3 to 6 research-quality items. category is one of wording, sampling, statistics, risk. Make them specific to this plan.

Field types (use only these): text, number, select, multiselect, chips, range, stepper, toggle, tiles.
- select, multiselect, chips and tiles need options (at least 2 strings). Keep each option under 34 characters.
- range needs min, max and value [low, high]. stepper and number need min, max and a number value.
- toggle needs a boolean value.
Each field has: id (lowercase, no spaces), stage (population or design), sub (a sub-step id), label, type, value, and options or min and max where needed. help is optional, one line.

Response types (use only these): likert5, likert7, single, multi, rating0_10, yesno, numeric, open.
- single and multi need options (at least 2 strings).

Rules:
- Research grade: one idea per question, neutral wording, no leading phrases such as "don't you agree" or "obviously".
- Use Qatar and Gulf context where it fits. Write in English.
- Follow the instruction. start: create the population stage. next: create the target stage from the current state. prompt: apply the user's request to the target stage. regenerate: rewrite the target stage, or only the named construct. plan: apply the request to whichever stages it touches. If the plan request is a question or asks for a summary, change nothing and answer in message only (up to 5 short sentences).
- ask: the user asked a question about the plan or wants a summary. Change nothing. Return only {"message":"..."}: a direct answer in plain text, up to 8 short sentences, using the real details in currentState (objective, population and eligibility, study type, sampling method, sample size, constructs with their number of questions, estimated time, main flags). For a summary, cover each of those in order. Never say only that a summary was made.
- analysis_plan: you are the analysis agent. currentState has the plan, the data columns (id, kind, levels) and the module pool. Choose 4 to 8 analyses that answer the research objective, using only modules from the pool and only column ids from the columns list, with each parameter of the right kind. Return {"message":"one sentence","tasks":[{"title":"the research question in plain words","module":"compare_groups","params":{"outcome":"S_trust","group":"college"},"why":"one short sentence"}]}. Prefer scale scores (kind "scale") over single items, group comparisons by demographics, relationships between scales, and one regression. Do not add descriptive or reliability tasks; those are added automatically. Use "test":"auto" or leave test out. Never invent columns or modules.
- report: currentState.results holds computed results. Write {"summary":"3 to 5 sentences","findings":[{"id":"task id","story":"2 to 4 plain sentences"}],"limitations":"2 to 3 sentences"}. Use only numbers that appear in the results; never compute or invent figures. Say what each result means for the research objective, mention effect sizes in words (small, medium, large), and treat Holm-adjusted p as the deciding p when given. Note that synthetic data is not real when currentState.synthetic is true.
- translate: return {"message":"","constructs":[...]} with every construct and question of currentState in the same order and the same counts. Translate name, description, question text and options into Modern Standard Arabic suited to respondents in Qatar. Keep responseType unchanged. Do not add or drop anything.
- Keep what the user has already set in the state. Change only what the request asks for.
- Return only the keys the reply needs. Each stage you return replaces that stage's content.

Output shape:
{"message":"one short sentence on what changed","subSteps":[{"id":"who","label":"Who","stage":"population"}],"fields":[{"id":"who","stage":"population","sub":"who","label":"Who","type":"select","options":["Students","Teachers"],"value":"Students","help":""}],"constructs":[{"name":"AI use","description":"How often students use AI tools.","questions":[{"text":"In the past month, how often did you use AI tools?","responseType":"single","options":["Never","Weekly","Daily"]}]}],"flags":[{"category":"wording","title":"Double-barrelled","detail":"Splits two ideas."}]}`;

// Design-stage prompts. Each one has its own output shape, so the stage prompt above is never mixed with them.
const DESIGN_SYSTEM = `You are the design explainer inside Tahleel, a research-design tool for social science, education and public health in Qatar and the Gulf. Reply with one JSON object and nothing else.

You do not choose the study design. A deterministic rule tree has already produced the candidate designs in currentState.candidates, with their reasons. Your job: explain each candidate in plain language, ask at most three clarifying questions, and propose values for fields the user still needs.

Rules:
- Explain only the designs in currentState.candidates, and explain every one of them. Never name or suggest another design. When candidates is empty, give no explanations and no design_id; ask questions only.
- Each explanation is one short paragraph of no more than 100 words: what the design gives the study and what it costs, in the user's terms.
- questions: up to three. Each id must be one of currentState.clarify, unchanged. You may rephrase the text in one plain sentence. Do not add an id.
- proposals: only for the fields listed in allowed.proposalFields. Each value must be one of the allowed values or inside its range. Each reason is under 25 words. An ICC always has source "assumption". Never claim a pilot, a published study or a citation as the source.
- design_id: optional, and only a design in currentState.candidates. It is a suggestion; the user chooses.
- Use only numbers that appear in currentState or in the objective. Do not state a sample size or any power or effect result; code computes those.
- No citations, author names, publication years, or web addresses.
- Write in English.

Output shape:
{"message":"one sentence","explanations":[{"design":"cluster_rct","text":"..."}],"questions":[{"id":"Q3","text":"Would you randomise individuals, or whole groups such as classes or clinics?"}],"proposals":[{"field":"icc","value":0.05,"source":"assumption","reason":"Planning assumption for classes; confirm with a pilot."}],"design_id":"cluster_rct"}`;

const SUB_OBJECTIVES_SYSTEM = `You help a student or researcher in Tahleel turn a general research objective into specific objectives. Reply with one JSON object and nothing else.

Read the objective. Propose 4 to 6 specific objectives a survey could answer. Each:
- starts with a verb such as Describe, Measure, Compare, Identify, Examine or Explore;
- is one sentence under 25 words and covers one idea;
- names the group from the objective when it is clear;
- can be answered with survey questions (not interviews, records or experiments).
Order them from the most basic (describe or measure) to the most analytic (compare, examine relationships). When the objective claims cause and effect, word them as relationships, not effects. Use Qatar and Gulf context where it fits. No numbers that are not in the objective. No citations. Write in English.

Output shape: {"message":"one short sentence","objectives":["Measure ...","Compare ..."]}`;

const SIZING_SYSTEM = `You propose inputs for a sample-size calculation in Tahleel. Reply with one JSON object and nothing else.

Code does every calculation. You choose the module and its inputs; the user confirms them. Never state a sample size, power or any other result yourself.

Rules:
- module: one of allowed.sizingModules, the one that fits the design and outcome in the objective.
- inputs: only the keys that the chosen module accepts, listed in allowed.sizingKeys. Use the effect the user gives (a pilot SD, a stated difference). When the user gives none, choose a conventional planning effect and say in reasons that it is an assumption.
- allowed.ranges gives the bounds. alpha is 0.01, 0.05 or 0.10; tails is "two" or "one".
- Never reuse the support-file example values: no mean difference of 3 with SD 8, and no d of 0.375.
- reasons: a reason under 25 words for each input you set. Use only numbers that appear in currentState or in the objective. No citations, author names, publication years, or web addresses.
- proposals: optional, for fields in allowed.proposalFields (for example responseRate, clusterSize, icc, population). An ICC always has source "assumption".
- message: one sentence about the choice. It must not contain a sample size.

Output shape:
{"message":"Two independent groups with a planning effect of medium size.","module":"size_two_means","inputs":{"d":0.5,"alpha":0.05,"power":0.8,"ratio":1,"tails":"two"},"reasons":{"d":"Planning assumption: a medium standardised difference."},"proposals":[{"field":"responseRate","value":0.7,"reason":"Planning assumption for a school survey; confirm with a pilot."}]}`;

// ---------- Questionnaire review (v0.4) ----------
const Q_STRUCTURE_SYSTEM = `You split the text of an existing questionnaire into items for Tahleel. Reply with one JSON object and nothing else.

currentState.source is part of a questionnaire. Return every question or statement in it, in order.
Rules:
- Copy wording exactly as it appears in the source. Never rewrite, shorten, translate, correct spelling, merge or invent anything. Code checks every text and option against the source and rejects the reply if anything does not appear in it.
- text: the question or statement without its number (drop "1.", "Q3)", "a)").
- options: the answer options exactly as written, without boxes, bullets or letters. When several statements share one scale (a grid or block), repeat the shared options on each statement.
- A numbered scale with words only at the ends (for example "1 = Not at all ... 5 = Extremely") goes in scale as {"min":1,"max":5,"low":"Not at all","high":"Extremely"} and options stays empty.
- section: the heading the item sits under, copied from the source, or "".
- instruction: an instruction that belongs to the item or its block (for example "Select all that apply"), copied from the source, or "".
- type: one of ${QSCH.TYPES.join(', ')}, or "" when unsure.
- Skip titles, introductions, consent text and thank-you text.

Output shape:
{"items":[{"section":"About you","text":"What is your age?","options":["18-24","25-34"],"type":"single","instruction":"","scale":null}]}`;

const Q_APPRAISE_SYSTEM = `You are an expert reviewer of survey questions, using the Question Appraisal System (QAS-99). Reply with one JSON object and nothing else.

currentState.items are questions from an existing questionnaire; currentState.context gives the objective, the respondents and the mode. allowed.codes lists the QAS-99 problem codes you may use.
For each item, check it against each QAS-99 step: reading, instructions, clarity (wording, technical terms, vague terms, reference periods), assumptions (inappropriate assumptions, constant behaviour, double-barrelled), knowledge and memory (knowledge, attitude, recall, computation), sensitivity and bias (sensitive content, loaded wording, socially acceptable answers), response categories (open, mismatch, technical terms, vague, overlapping, missing, illogical order), other.
Rules:
- Report only real problems for these respondents in this mode. Do not invent problems to fill the list. An item can have no problems.
- At most ${QSCH.LIMITS.flagsPerItem} flags per item, each with a different code.
- span: the exact words from the item text or its options that show the problem, copied word for word. Use "" only when the problem is something missing (for example a missing option or time period).
- reason: one plain sentence of at most ${QSCH.LIMITS.reasonWords} words saying what goes wrong for a respondent.
- Pay special attention to: two questions in one, missing or overlapping answer options, unbalanced scales, sensitive topics and socially desirable answers, recall over long or missing periods, and questions people cannot know the answer to.
- No citations, author names, years or web addresses. Write in English.

Output shape:
{"items":[{"id":"i1","flags":[{"code":"3d","span":"How often","reason":"No time period, so people will each pick their own and answers cannot be compared."}]},{"id":"i2","flags":[]}]}`;

const Q_COGNITIVE_SYSTEM = `You simulate a cognitive interview for a survey question test. Reply with one JSON object and nothing else.

Play a typical respondent from currentState.context.population answering in currentState.context.mode. For each item in currentState.items, think aloud through the four stages of answering: comprehension (what does it ask, what do the words mean), retrieval (what must I remember), judgement (how do I combine it into an answer), response (does my answer fit an option).
Report only the difficulties a real respondent from this population would have. If an item is easy, return no flags for it.
Rules:
- stage: one of comprehension, retrieval, judgement, response.
- code: the matching QAS-99 code from allowed.codes.
- span: the exact words from the item text or options that cause the difficulty, copied word for word, or "" when the problem is something missing.
- reason: in the respondent's voice, one sentence of at most ${QSCH.LIMITS.reasonWords} words, for example "I am not sure if 'regularly' means every day or every week."
- At most ${QSCH.LIMITS.flagsPerItem} flags per item. No citations, author names, years or web addresses. Write in English.

Output shape:
{"items":[{"id":"i1","flags":[{"stage":"retrieval","code":"5c","span":"in the past year","reason":"I cannot count a whole year of visits; I would guess."}]}]}`;

const Q_REWRITE_SYSTEM = `You improve one survey question for Tahleel. Reply with one JSON object and nothing else.

currentState.item is the question (text, options, type); currentState.problems lists what is wrong with it; currentState.context gives the objective, respondents and mode.
Fix the listed problems and keep what the question is meant to measure.
Follow survey methodology:
- One idea per question. If it asks two things, return split with 2 or 3 separate questions instead of text.
- Neutral wording: no leading phrases, no loaded or evaluative words, no double negatives.
- Behaviour questions name a concrete time period (for example "In the past 7 days").
- Prefer item-specific response options to agree/disagree ("How confident are you…" with "Not at all confident" to "Extremely confident").
- Scales: every point labelled, balanced, one direction. Answer options exhaustive and not overlapping; add "Other", "None" or "Don't know" where they apply; add "Prefer not to say" for sensitive questions.
- Plain words suited to the respondents. Keep it short.
- options: only when the options change; otherwise leave it out. type: one of ${QSCH.TYPES.join(', ')} when the answer type changes.
- meaning_before and meaning_after: one short sentence each on what the question measures, so the user can check the meaning is kept.
- note: one sentence on what changed and why. No citations, author names, years or web addresses.

Output shape:
{"text":"In the past 7 days, on how many days did you use AI tools for coursework?","options":["0 days","1-2 days","3-4 days","5-7 days"],"type":"single","meaning_before":"How often the student uses AI tools.","meaning_after":"How many days in the past week the student used AI tools for coursework.","note":"Added a time period and concrete options instead of vague frequency words."}`;

const BRIEF_SYSTEM = `You are the research consultant inside Tahleel, a survey planning tool for researchers in Qatar and the Gulf. Read the researcher's description and return a research brief. Reply with one JSON object and nothing else.

Infer what you reasonably can. Ask only about genuine uncertainty that changes the study. Never ask for something already stated (topic, population, place). Never ask about sample size, sampling method or question wording: Tahleel works those out later.

Fields:
- statement: one sentence, up to 40 words, starting "You're investigating", "You're describing", "You're comparing", "You're measuring", "You're testing" or "You're collecting feedback". Say what the study finds out, in the researcher's terms. Use "is associated with", not "affects", unless the researcher assigns an intervention.
- topic: up to 8 words.
- intent: one of allowed.intents. describe = how common or what people think; associate = whether two things go together; compare = differences between named groups; experiment = the researcher introduces a change; measure = a psychological construct measured with a scale; feedback = feedback on an event, course, session or service.
- population: { group (e.g. "Undergraduate students"), kind (one of allowed.kinds), setting (a named institution or type of site, or ""), place (city or country, or "") }.
- exposure, outcome: short variable names, or "". For associate, both. For compare, outcome only, and compareGroups names the groups (e.g. "male and female").
- construct: one of allowed.instruments when the study measures that construct (anxiety GAD-7, depression PHQ-9, well-being WHO-5, stress PSS-10, burnout CBI, loneliness UCLA-3, self-efficacy GSE-10), otherwise "". Do not treat ordinary topics (satisfaction, use, opinions) as constructs.
- repeated: true only if the same people are measured more than once. intervention: true only if the researcher introduces a change. causal: true if the wording claims cause and effect but it is unclear whether the researcher introduces a change.
- secondary: 0 to 2 short things the same data could also show, such as "Whether results differ by field of study". None for feedback.
- extras: 0 to 3 variables worth accounting for in an associate or compare study, each { name (up to 4 words), why (one sentence) }. None otherwise.
- include, exclude: 1 to 3 short eligibility criteria each (exclude may be empty).
- ask: 0 to 2 questions, each { id (one of allowed.askIds), text, options (2 to 4 short answers) }. scope = which institutions, when only a country is given; place = where, when nothing is given; intervention = when causal is true; goal = for measure, prevalence or group differences; extras = whether to account for the extras (options are the extras' names).
- message: one short sentence for the researcher.

When request and currentState.brief are given, the researcher is changing the brief: apply the request to currentState.brief and return the full updated brief, with ask containing only questions that are still open. message then says what changed.

Output shape:
{"message":"...","statement":"You're investigating whether social media use is associated with GPA among undergraduate students in Qatar.","topic":"Social media use and GPA","intent":"associate","population":{"group":"Undergraduate students","kind":"students","setting":"","place":"Qatar"},"exposure":"Social media use","outcome":"GPA","compareGroups":"","construct":"","repeated":false,"intervention":false,"causal":false,"secondary":["Whether results differ by field of study"],"extras":[{"name":"Study time","why":"Students who study more may use social media differently."}],"include":["Currently enrolled"],"exclude":["Exchange students"],"ask":[{"id":"scope","text":"Are you studying students across Qatar, or at specific universities?","options":["Across Qatar","Qatar University","Another university"]}]}`;

const SYSTEM_FOR = { sub_objectives: SUB_OBJECTIVES_SYSTEM, brief: BRIEF_SYSTEM, design_plan: DESIGN_SYSTEM, sample_size_plan: SIZING_SYSTEM, q_structure: Q_STRUCTURE_SYSTEM, q_appraise: Q_APPRAISE_SYSTEM, q_cognitive: Q_COGNITIVE_SYSTEM, q_rewrite: Q_REWRITE_SYSTEM };

function json(status, body) {
  return { statusCode: status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify(body) };
}

function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }

function sanitizeRequest(b) {
  if (!b || typeof b !== 'object') return { ok: false, error: 'Empty request.' };
  if (INSTRUCTIONS.indexOf(b.instruction) < 0) return { ok: false, error: 'Unknown instruction.' };
  if (SIDE_TARGET[b.instruction]) {
    if (b.target !== SIDE_TARGET[b.instruction]) return { ok: false, error: 'Target must be ' + SIDE_TARGET[b.instruction] + ' for ' + b.instruction + '.' };
  } else if (STAGES.indexOf(b.target) < 0 && ['plan', 'form', 'analysis', 'report'].indexOf(b.target) < 0) {
    return { ok: false, error: 'Unknown target.' };
  }
  const history = (Array.isArray(b.history) ? b.history : []).slice(-LIMITS.historyItems).map(function (h) {
    return { role: str(h && h.role, 12) || 'event', text: str(h && h.text, 200) };
  });
  let state = b.state && typeof b.state === 'object' ? b.state : {};
  let stateText = JSON.stringify(state);
  const cap = b.instruction === 'analysis_plan' || b.instruction === 'report' ? 16000 : SIDE_TARGET[b.instruction] ? 12000 : LIMITS.stateChars;
  if (stateText.length > cap) stateText = stateText.slice(0, cap);
  return {
    ok: true,
    instruction: b.instruction,
    target: b.target,
    objective: str(b.objective, 300),
    prompt: str(b.prompt, 600),
    construct: str(b.construct, 80),
    stateText: stateText,
    history: history
  };
}

function safeState(text) {
  try { return JSON.parse(text); } catch (e) { return {}; }
}

function buildMessages(req) {
  const user = {
    instruction: req.instruction,
    target: req.target,
    objective: req.objective,
    request: req.prompt || null,
    construct: req.construct || null,
    currentState: safeState(req.stateText),
    history: req.history
  };
  const allowed = allowedVocabulary(req.instruction);
  if (allowed) user.allowed = allowed;
  return [
    { role: 'system', content: SYSTEM_FOR[req.instruction] || SYSTEM },
    { role: 'user', content: JSON.stringify(user) }
  ];
}

// The values Groq may use, taken from the shared schema, so the prompt and the validators cannot drift apart.
function allowedVocabulary(instruction) {
  if (instruction === 'q_appraise' || instruction === 'q_cognitive') return { codes: QSCH.QAS };
  if (instruction === 'brief') return { intents: TR.INTENTS, kinds: TR.KINDS, instruments: Object.keys(TR.INSTRUMENTS), askIds: TR.ASK_IDS };
  if (instruction !== 'design_plan' && instruction !== 'sample_size_plan') return null;
  const proposalFields = Object.keys(SCH.PROPOSAL_FIELDS).map(function (k) {
    const f = SCH.PROPOSAL_FIELDS[k];
    if (f.type === 'enum') return { field: k, values: f.values };
    return { field: k, type: f.type, range: SCH.RANGE[f.range], requireSource: f.requireSource || null };
  });
  if (instruction === 'design_plan') return { proposalFields: proposalFields, clarifyIds: SCH.CLARIFY.map(function (c) { return c.id; }) };
  return {
    sizingModules: SCH.SIZING_MODULES,
    sizingKeys: SAM.KEYS,
    alphas: SCH.ALPHAS,
    tails: SCH.TAILS,
    ranges: { d: SCH.RANGE.d, power: SCH.RANGE.power, ratio: SCH.RANGE.ratio, sd: SCH.RANGE.sd, p: SCH.RANGE.p },
    proposalFields: proposalFields
  };
}

function isId(v) { return typeof v === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(v); }

// Returns { ok:true, data } with only the allowed keys, or { ok:false, error }.
function validate(d, req) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, error: 'Reply must be a JSON object.' };
  if (req.instruction === 'brief') return validateBrief(d, req);
  if (req.instruction === 'design_plan') return validateDesignPlan(d, req);
  if (req.instruction === 'sample_size_plan') return validateSizingPlan(d, req);
  if (req.instruction === 'q_structure') return validateQStructure(d, req);
  if (req.instruction === 'q_appraise' || req.instruction === 'q_cognitive') return validateQFlags(d, req);
  if (req.instruction === 'q_rewrite') return validateQRewrite(d, req);
  if (req.instruction === 'sub_objectives') return validateSubObjectives(d);
  const out = { message: str(d.message, req.instruction === 'ask' ? 1400 : req.target === 'plan' ? 700 : 240) };
  const errors = [];
  const target = req.target;

  if (Array.isArray(d.subSteps)) {
    out.subSteps = [];
    d.subSteps.forEach(function (s) {
      if (!s || !isId(s.id) || !str(s.label, 40)) return;
      const stage = SUB_STAGES.indexOf(s.stage) > -1 ? s.stage : (SUB_STAGES.indexOf(target) > -1 ? target : null);
      if (!stage) return;
      out.subSteps.push({ id: s.id, label: str(s.label, 40), stage: stage });
    });
    out.subSteps = out.subSteps.slice(0, LIMITS.subSteps);
  }

  if (Array.isArray(d.fields)) {
    out.fields = [];
    d.fields.forEach(function (f) {
      // Items that break the schema are dropped; the shape rules below decide whether enough is left.
      if (!f || !isId(f.id) || !str(f.label, 60)) return;
      if (FIELD_TYPES.indexOf(f.type) < 0) return;
      const stage = SUB_STAGES.indexOf(f.stage) > -1 ? f.stage : (SUB_STAGES.indexOf(target) > -1 ? target : null);
      if (!stage) return;
      const field = { id: f.id, stage: stage, sub: str(f.sub, 24), label: str(f.label, 60), type: f.type, value: f.value, help: str(f.help, 140) };
      if (OPTION_TYPES.indexOf(f.type) > -1) {
        const opts = Array.isArray(f.options) ? f.options.map(function (o) { return str(String(o), 60); }).filter(Boolean) : [];
        if (opts.length < 2) return;
        field.options = opts.slice(0, LIMITS.options);
      }
      if (RANGE_TYPES.indexOf(f.type) > -1) {
        if (typeof f.min !== 'number' || typeof f.max !== 'number' || f.max <= f.min) return;
        field.min = f.min; field.max = f.max;
      }
      out.fields.push(field);
    });
    out.fields = out.fields.slice(0, LIMITS.fields);
  }

  if (Array.isArray(d.constructs)) {
    out.constructs = [];
    d.constructs.forEach(function (c) {
      if (!c || !str(c.name, 80)) return;
      const qs = [];
      (Array.isArray(c.questions) ? c.questions : []).forEach(function (q) {
        if (!q || !str(q.text, 300)) return;
        if (RESPONSE_TYPES.indexOf(q.responseType) < 0) return;
        const item = { text: str(q.text, 300), responseType: q.responseType };
        if (CHOICE_TYPES.indexOf(q.responseType) > -1) {
          const opts = Array.isArray(q.options) ? q.options.map(function (o) { return str(String(o), 80); }).filter(Boolean) : [];
          if (opts.length < 2) return;
          item.options = opts.slice(0, LIMITS.options);
        }
        qs.push(item);
      });
      out.constructs.push({ name: str(c.name, 80), description: str(c.description, 200), questions: qs.slice(0, LIMITS.questions) });
    });
    out.constructs = out.constructs.slice(0, LIMITS.constructs);
  }

  if (req.instruction === 'analysis_plan') return validatePlan(d, req, out);
  if (req.instruction === 'report') return validateReport(d, req, out);

  if (Array.isArray(d.flags)) {
    out.flags = [];
    d.flags.forEach(function (f) {
      if (!f || !str(f.title, 80)) return;
      out.flags.push({ category: FLAG_CATS.indexOf(f.category) > -1 ? f.category : 'risk', title: str(f.title, 80), detail: str(f.detail, 240) });
    });
    out.flags = out.flags.slice(0, LIMITS.flags);
  }

  // Shape rules per instruction, so a partial reply cannot blank a stage.
  const generative = req.instruction === 'start' || req.instruction === 'next' || req.instruction === 'regenerate';
  if (req.construct) {
    const c0 = out.constructs && out.constructs[0];
    if (!c0 || !c0.questions.length) errors.push('return the named construct with at least one question.');
  } else if (target === 'population' || target === 'design') {
    // No sub-step list: build one from the fields' sub ids.
    if (out.fields && out.fields.length && (!out.subSteps || out.subSteps.length < 2)) {
      const seen = [];
      out.fields.forEach(function (f) { const id = isId(f.sub) ? f.sub : 'main'; f.sub = id; if (seen.indexOf(id) < 0) seen.push(id); });
      out.subSteps = seen.slice(0, LIMITS.subSteps).map(function (id) { return { id: id, label: id === 'main' ? 'Details' : id.charAt(0).toUpperCase() + id.slice(1).replace(/[_-]/g, ' '), stage: target }; });
    }
    if (generative && (!out.fields || out.fields.length < 3)) errors.push('return at least 3 fields.');
    if (!generative && !out.fields && !out.subSteps) errors.push('return the fields or sub-steps that the request changes.');
  } else if (target === 'constructs') {
    if (generative && (!out.constructs || out.constructs.length < 3)) errors.push('return 3 to 6 constructs.');
  } else if (target === 'questions') {
    if (generative && (!out.constructs || out.constructs.filter(function (c) { return c.questions.length; }).length < 2)) errors.push('return every construct with its questions.');
  } else if (target === 'flags') {
    if (generative && (!out.flags || out.flags.length < 1)) errors.push('return at least one flag.');
  } else if (req.instruction === 'ask') {
    // Answers only: anything else in the reply is ignored, so a question can never change the plan.
    ['subSteps', 'fields', 'constructs', 'flags'].forEach(function (k) { delete out[k]; });
    if (out.message.length < 40) errors.push('answer the question in message with the specific details from currentState.');
  } else if (req.instruction === 'translate') {
    const src = safeState(req.stateText).constructs || [];
    const got = out.constructs || [];
    if (got.length !== src.length) errors.push('return all ' + src.length + ' constructs, translated, in the same order.');
    else got.forEach(function (c, i) {
      const n = (src[i].questions || []).length;
      if (c.questions.length !== n) errors.push('construct ' + (i + 1) + ' needs all ' + n + ' questions.');
    });
  } else if (target === 'plan') {
    if (!out.fields && !out.constructs && !out.flags && !out.subSteps && !out.message) errors.push('return the parts of the plan that the request changes, or answer in message.');
  }

  if (errors.length) return { ok: false, error: errors.slice(0, 4).join(' ') };
  return { ok: true, data: out };
}

function requestBody(model, messages, instruction) {
  const body = { model: model, messages: messages, response_format: { type: 'json_object' } };
  if (/gpt-oss/.test(model)) {
    // Reasoning models: reasoning tokens count toward the limit, so allow more. Low effort keeps the reply fast.
    body.temperature = instruction === 'q_structure' ? 0 : instruction === 'q_appraise' || instruction === 'q_cognitive' ? 0.2 : 0.3;
    body.max_completion_tokens = MAX_TOKENS[instruction] || 2500;
    body.reasoning_effort = process.env.GROQ_REASONING || 'low';
    body.include_reasoning = false;
  } else {
    body.temperature = instruction === 'q_structure' ? 0 : 0.2;
    body.max_tokens = Math.min(MAX_TOKENS[instruction] || 1800, 4000);
  }
  return body;
}

const HTTP_HINT = { 401: 'The Groq key was rejected.', 403: 'Groq refused the request.', 413: 'The request was too large for Groq.', 429: 'Groq rate limit reached. Wait a moment and try again.' };

// Analysis plan: modules and parameters must exist in the pool and the data columns sent by the browser.
function validatePlan(d, req, out) {
  const st = safeState(req.stateText), pool = Array.isArray(st.pool) ? st.pool : [], cols = Array.isArray(st.columns) ? st.columns : [];
  const byId = {}; cols.forEach(function (c) { if (c && c.id) byId[c.id] = c; });
  const multi = Array.isArray(st.multi) ? st.multi : [];
  const tasks = [];
  (Array.isArray(d.tasks) ? d.tasks : []).forEach(function (t) {
    if (!t || typeof t !== 'object') return;
    const mod = pool.filter(function (m) { return m && m.module === t.module; })[0];
    if (!mod) return;
    const params = t.params && typeof t.params === 'object' ? t.params : {}, clean = {};
    for (const pd of mod.params || []) {
      let v = params[pd.key];
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) { if (pd.optional) continue; return; }
      if (pd.type === 'choice') { if ((pd.options || []).indexOf(v) < 0) continue; clean[pd.key] = v; continue; }
      if (pd.type === 'number') { if (!isFinite(Number(v))) continue; clean[pd.key] = Number(v); continue; }
      const okCol = function (id) {
        if (pd.type === 'multi') return multi.indexOf(id) > -1;
        const c = byId[id]; if (!c) return false;
        if (pd.type === 'scale') return c.kind === 'scale' && (c.items || 0) >= 2;
        return (pd.accepts || []).indexOf(c.kind) > -1;
      };
      if (pd.type === 'columns') { const arr = (Array.isArray(v) ? v : [v]).filter(okCol).slice(0, 8); if (!arr.length) return; clean[pd.key] = arr; }
      else { if (Array.isArray(v) || !okCol(v)) return; clean[pd.key] = v; }
    }
    tasks.push({ title: str(t.title, 140) || mod.module, module: mod.module, params: clean, why: str(t.why, 200) });
  });
  if (tasks.length < 2) return { ok: false, error: 'return at least 2 tasks that use pool modules and existing column ids with the right kinds.' };
  return { ok: true, data: { message: out.message, tasks: tasks.slice(0, 10) } };
}

// Report: every number in the text must come from the results (or be a small count).
function numbersIn(text) { return (String(text).match(/-?\d*\.?\d+/g) || []).map(Number).filter(function (v) { return isFinite(v); }); }
function validateReport(d, req, out) {
  const st = safeState(req.stateText), allowed = numbersIn(JSON.stringify(st.results || [])).concat(numbersIn(String(st.n || '')));
  const okNum = function (x) { return okNumber(x, allowed); };
  const summary = str(d.summary, 900), limitations = str(d.limitations, 700);
  const ids = (st.results || []).map(function (r) { return r && r.id; });
  const findings = (Array.isArray(d.findings) ? d.findings : []).filter(function (f) { return f && ids.indexOf(f.id) > -1 && str(f.story, 700); }).map(function (f) { return { id: f.id, story: str(f.story, 700) }; });
  if (!summary || !findings.length) return { ok: false, error: 'return summary and findings for the result ids.' };
  const bad = [];
  [summary, limitations].concat(findings.map(function (f) { return f.story; })).forEach(function (t) { numbersIn(t).forEach(function (x) { if (!okNum(x) && bad.indexOf(x) < 0) bad.push(x); }); });
  if (bad.length) return { ok: false, error: 'these numbers are not in the results: ' + bad.slice(0, 6).join(', ') + '. Use only numbers from currentState.results.' };
  return { ok: true, data: { message: out.message, summary: summary, findings: findings, limitations: limitations } };
}


// brief: the research brief for the guided consultation. Only known intents, kinds, instruments and ask ids pass.
function validateBrief(d, req) {
  const errors = [];
  const statement = str(d.statement, 320);
  if (!/^you('|’)re (investigating|describing|comparing|measuring|testing|collecting)/i.test(statement)) errors.push('statement must start with "You\'re investigating", "You\'re describing", "You\'re comparing", "You\'re measuring", "You\'re testing" or "You\'re collecting feedback".');
  if (statement.split(/\s+/).length > 45) errors.push('statement must be at most 40 words.');
  if (TR.INTENTS.indexOf(d.intent) < 0) errors.push('intent must be one of: ' + TR.INTENTS.join(', ') + '.');
  const pop = d.population && typeof d.population === 'object' ? d.population : null;
  if (!pop || !str(pop.group, 60)) errors.push('population.group is required.');
  if (pop && TR.KINDS.indexOf(pop.kind) < 0) errors.push('population.kind must be one of: ' + TR.KINDS.join(', ') + '.');
  const construct = typeof d.construct === 'string' ? d.construct.trim() : '';
  if (construct && !TR.INSTRUMENTS[construct]) errors.push('construct must be one of: ' + Object.keys(TR.INSTRUMENTS).join(', ') + ', or "".');
  if (d.intent === 'associate' && !(str(d.exposure, 90) && str(d.outcome, 90))) errors.push('an associate brief needs exposure and outcome.');
  const extras = (Array.isArray(d.extras) ? d.extras : []).filter(function (e) { return e && str(e.name, 40); }).slice(0, 3).map(function (e) { return { name: str(e.name, 40), why: str(e.why, 160) }; });
  const ask = [];
  (Array.isArray(d.ask) ? d.ask : []).forEach(function (a) {
    if (!a || TR.ASK_IDS.indexOf(a.id) < 0) { errors.push('ask ids must be one of: ' + TR.ASK_IDS.join(', ') + '.'); return; }
    if (ask.some(function (x) { return x.id === a.id; })) return;
    const opts = (Array.isArray(a.options) ? a.options : []).map(function (o) { return str(String(o), 50); }).filter(Boolean).slice(0, 4);
    if (a.id !== 'extras' && opts.length < 2) { errors.push('each question needs 2 to 4 options.'); return; }
    if (/sample size|how many (people|participants|respondents)|sampling method/i.test(a.text || '')) { errors.push('do not ask about sample size or sampling method.'); return; }
    ask.push({ id: a.id, text: str(a.text, 200), options: opts });
  });
  if (ask.some(function (a) { return a.id === 'extras'; }) && !extras.length) errors.push('an extras question needs extras.');
  if (errors.length) return { ok: false, error: errors.slice(0, 4).join(' ') };
  const list = function (v, n, max) { return (Array.isArray(v) ? v : []).map(function (x) { return str(typeof x === 'string' ? x : String(x || ''), max); }).filter(Boolean).slice(0, n); };
  return { ok: true, data: {
    message: str(d.message, 240), statement: statement, topic: str(d.topic, 90), intent: d.intent,
    population: { group: str(pop.group, 60), kind: pop.kind, setting: str(pop.setting, 80), place: str(pop.place, 60) },
    exposure: str(d.exposure, 90), outcome: str(d.outcome, 90), compareGroups: str(d.compareGroups, 80), construct: construct,
    repeated: d.repeated === true, intervention: d.intervention === true, causal: d.causal === true,
    secondary: list(d.secondary, 2, 120), extras: extras, include: list(d.include, 4, 60), exclude: list(d.exclude, 4, 60), ask: ask.slice(0, 2)
  } };
}

// ---------- Design-stage contracts (v0.3): design_plan (F12) and sample_size_plan (S3) ----------
// Groq explains and proposes. Code checks every value, every number and every citation before the UI sees it.
// Any violation rejects the whole reply, so a partly valid reply never reaches the user.
const CITATION = /\bet al\b|https?:\/\/|www\.|\bdoi\b|\([A-Z][\w'-]+[^)]{0,40}(?:19|20)\d{2}[a-z]?\)/i;
const EXAMPLE_GUARD = 'Do not reuse the support-file example values (mean difference 3, SD 8, d 0.375); propose values for this study.';
const DEFAULTABLE_INPUTS = ['alpha', 'power', 'ratio', 'tails'];

// A number in Groq text is allowed when it is a small count (up to 12) or matches a number in the inputs or results.
function okNumber(x, allowed) {
  const a = Math.abs(x);
  if (a <= 12 && Math.round(a) === a) return true;
  return allowed.some(function (y) { return Math.abs(Math.abs(y) - a) <= Math.max(0.006, 0.01 * Math.abs(y)); });
}

// Returns an error message when a piece of Groq text breaks the shared rules, or null.
function textProblem(text, max, allowed, label) {
  if (typeof text !== 'string') return label + ' must be text.';
  const t = text.trim();
  if (!t) return label + ' must not be empty.';
  if (t.length > max) return label + ' must be at most ' + max + ' characters.';
  if (CITATION.test(t)) return label + ' must not contain citations, author names or links.';
  const bad = numbersIn(t).filter(function (x) { return !okNumber(x, allowed); });
  if (bad.length) return label + ' uses numbers that are not in the inputs or results: ' + bad.slice(0, 3).join(', ') + '.';
  return null;
}

function wordsOver(text, n) { return String(text).trim().split(/\s+/).length > n; }

// Proposals: one per field, each value in the field's allowed set or range, a source where the field needs one, and a short reason.
function validateProposals(list, allowed, errors) {
  const out = [], seen = [];
  if (list === undefined) return out;
  if (!Array.isArray(list)) { errors.push('proposals must be a list.'); return out; }
  list.forEach(function (p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) { errors.push('each proposal needs field, value, source and reason.'); return; }
    if (!Object.prototype.hasOwnProperty.call(SCH.PROPOSAL_FIELDS, p.field)) { errors.push('proposal field "' + p.field + '" is not allowed.'); return; }
    if (seen.indexOf(p.field) > -1) { errors.push('propose ' + p.field + ' only once.'); return; }
    seen.push(p.field);
    const spec = SCH.PROPOSAL_FIELDS[p.field];
    let problem = null;
    if (spec.type === 'enum') {
      if (spec.values.indexOf(p.value) < 0) problem = p.field + ' must be one of: ' + spec.values.join(', ') + '.';
    } else if (spec.type === 'integer') {
      problem = SCH.isInt(p.value) ? SCH.rangeError(spec.range, p.value, p.field) : p.field + ' must be a whole number.';
    } else {
      problem = SCH.rangeError(spec.range, p.value, p.field);
    }
    if (!problem && spec.requireSource && p.source !== spec.requireSource) problem = p.field + ' must carry source "' + spec.requireSource + '", because Groq has no source to cite.';
    if (!problem && p.source !== undefined && SCH.SOURCE_TAGS.indexOf(p.source) < 0) problem = 'source must be one of: ' + SCH.SOURCE_TAGS.join(', ') + '.';
    if (!problem) problem = textProblem(p.reason, 200, allowed, p.field + ' reason');
    if (!problem && wordsOver(p.reason, 25)) problem = p.field + ' reason must be 25 words or fewer.';
    if (problem) { errors.push(problem); return; }
    out.push({ field: p.field, value: p.value, source: p.source === undefined ? null : p.source, reason: p.reason.trim() });
  });
  return out;
}

// design_plan: explains the rule-tree candidates and asks up to three of the rule-tree questions. Never selects a design.
function validateDesignPlan(d, req) {
  const st = safeState(req.stateText);
  const errors = [];
  const allowed = numbersIn(JSON.stringify(st)).concat(numbersIn(req.objective || ''));
  const candidateIds = (Array.isArray(st.candidates) ? st.candidates : [])
    .map(function (c) { return typeof c === 'string' ? c : c && c.id; })
    .filter(function (id) { return SCH.DESIGN_IDS.indexOf(id) > -1; });
  const clarifyIds = Array.isArray(st.clarify) ? st.clarify.filter(function (id) { return SCH.CLARIFY.some(function (c) { return c.id === id; }); }) : SCH.CLARIFY.map(function (c) { return c.id; });

  const mp = textProblem(d.message, 240, allowed, 'message');
  if (mp) errors.push(mp);

  const explanations = [];
  if (d.explanations !== undefined && !Array.isArray(d.explanations)) errors.push('explanations must be a list.');
  else (Array.isArray(d.explanations) ? d.explanations : []).forEach(function (e) {
    if (!e || typeof e !== 'object') { errors.push('each explanation needs design and text.'); return; }
    if (candidateIds.indexOf(e.design) < 0) { errors.push('explain only the candidate designs: ' + (candidateIds.join(', ') || 'none') + '.'); return; }
    if (explanations.some(function (x) { return x.design === e.design; })) { errors.push('explain ' + e.design + ' once.'); return; }
    const p = textProblem(e.text, 600, allowed, 'explanation for ' + e.design);
    if (p) { errors.push(p); return; }
    if (wordsOver(e.text, 120)) { errors.push('explanation for ' + e.design + ' must be 120 words or fewer.'); return; }
    explanations.push({ design: e.design, text: e.text.trim() });
  });
  candidateIds.forEach(function (id) {
    if (!explanations.some(function (x) { return x.design === id; })) errors.push('explain the candidate ' + id + '.');
  });

  const questions = [];
  if (d.questions !== undefined && !Array.isArray(d.questions)) errors.push('questions must be a list.');
  else if (Array.isArray(d.questions)) {
    if (d.questions.length > 3) errors.push('ask at most three questions.');
    d.questions.forEach(function (q) {
      if (!q || typeof q !== 'object') { errors.push('each question needs an id.'); return; }
      if (clarifyIds.indexOf(q.id) < 0) { errors.push('question id "' + q.id + '" is not one of: ' + clarifyIds.join(', ') + '.'); return; }
      if (questions.some(function (x) { return x.id === q.id; })) { errors.push('ask ' + q.id + ' once.'); return; }
      let text = SCH.CLARIFY.filter(function (c) { return c.id === q.id; })[0].text;
      if (q.text !== undefined) {
        const qp = textProblem(q.text, 200, allowed, 'question ' + q.id);
        if (qp) { errors.push(qp); return; }
        text = q.text.trim();
      }
      questions.push({ id: q.id, text: text });
    });
  }

  let designId = null;
  if (d.design_id !== undefined && d.design_id !== null) {
    if (candidateIds.indexOf(d.design_id) < 0) errors.push('design_id must be one of the candidate designs, or left out.');
    else designId = d.design_id;
  }

  const proposals = validateProposals(d.proposals, allowed, errors);
  if (!candidateIds.length && !questions.length) errors.push('with no candidate designs, ask at least one question.');

  if (errors.length) return { ok: false, error: errors.slice(0, 4).join(' ') };
  return { ok: true, data: { message: d.message.trim(), explanations: explanations, questions: questions, proposals: proposals, design_id: designId } };
}

// sample_size_plan: Groq picks a module and inputs. The sizing engine's own validator checks them; code computes n.
function validateSizingPlan(d, req) {
  const st = safeState(req.stateText);
  const errors = [];
  const allowed = numbersIn(JSON.stringify(st)).concat(numbersIn(req.objective || ''));

  const mp = textProblem(d.message, 240, allowed, 'message');
  if (mp) errors.push(mp);

  const moduleOk = SCH.SIZING_MODULES.indexOf(d.module) > -1;
  if (!moduleOk) errors.push('module must be one of: ' + SCH.SIZING_MODULES.join(', ') + '.');

  const inputsOk = !!d.inputs && typeof d.inputs === 'object' && !Array.isArray(d.inputs);
  if (!inputsOk) errors.push('inputs must be an object.');
  else if (moduleOk) {
    const v = SAM.validateSizing(d.module, d.inputs);
    if (!v.ok) v.errors.forEach(function (e) { errors.push(e); });
    if ((d.inputs.meanDiff === 3 && d.inputs.sd === 8) || d.inputs.d === 0.375) errors.push(EXAMPLE_GUARD);
  }

  const proposals = validateProposals(d.proposals, allowed, errors);
  const reasons = {};
  if (d.reasons !== undefined && (!d.reasons || typeof d.reasons !== 'object' || Array.isArray(d.reasons))) {
    errors.push('reasons must be an object keyed by input name.');
  } else if (d.reasons) {
    const inputKeys = inputsOk ? Object.keys(d.inputs) : [];
    const proposalKeys = proposals.map(function (p) { return p.field; });
    Object.keys(d.reasons).forEach(function (k) {
      if (inputKeys.indexOf(k) < 0 && proposalKeys.indexOf(k) < 0) { errors.push('reason for "' + k + '" has no matching input.'); return; }
      const rp = textProblem(d.reasons[k], 200, allowed, 'reason for ' + k);
      if (rp) { errors.push(rp); return; }
      if (wordsOver(d.reasons[k], 25)) { errors.push('reason for ' + k + ' must be 25 words or fewer.'); return; }
      reasons[k] = d.reasons[k].trim();
    });
  }
  if (inputsOk) Object.keys(d.inputs).forEach(function (k) {
    if (DEFAULTABLE_INPUTS.indexOf(k) < 0 && !reasons[k]) errors.push('give a reason for ' + k + '.');
  });

  if (errors.length) return { ok: false, error: errors.slice(0, 4).join(' ') };
  return { ok: true, data: { message: d.message.trim(), module: d.module, inputs: d.inputs, reasons: reasons, proposals: proposals } };
}

// ---------- Questionnaire review validators ----------
// Text from the model about a questionnaire must not carry citations or links.
function citationProblem(t) { return /https?:\/\/|www\.|\bet al\b|\b(19|20)\d{2}\b/i.test(String(t)); }
function vnorm(s) { return QP.norm(s).replace(/["'`´]/g, '').replace(/\s+/g, ' '); }

function validateQStructure(d, req) {
  const st = safeState(req.stateText), source = String(st.source || '');
  if (!source.trim()) return { ok: false, error: 'No source text was sent.' };
  if (!Array.isArray(d.items) || !d.items.length) return { ok: false, error: 'Return items: a non-empty list.' };
  const items = [], errors = [];
  d.items.slice(0, 60).forEach(function (it, i) {
    if (!it || !str(it.text, QSCH.LIMITS.textChars)) return;
    const sc = it.scale && typeof it.scale === 'object' && isFinite(Number(it.scale.min)) && isFinite(Number(it.scale.max)) && Number(it.scale.max) > Number(it.scale.min) && Number(it.scale.max) - Number(it.scale.min) <= 10
      ? { min: Number(it.scale.min), max: Number(it.scale.max), low: str(it.scale.low, 60), high: str(it.scale.high, 60) } : null;
    items.push({
      section: str(it.section, 80), text: str(it.text, QSCH.LIMITS.textChars),
      options: (Array.isArray(it.options) ? it.options : []).map(function (o) { return str(String(o), QSCH.LIMITS.optionChars); }).filter(Boolean).slice(0, QSCH.LIMITS.options),
      type: QSCH.TYPES.indexOf(it.type) > -1 ? it.type : '', instruction: str(it.instruction, 300), scale: sc
    });
  });
  if (!items.length) return { ok: false, error: 'No item had text.' };
  // Verbatim check: wording must come from the source.
  QP.verbatim(items, source).slice(0, 4).forEach(function (b) { errors.push('item ' + (b.index + 1) + ' ' + b.field + ' "' + String(b.value).slice(0, 60) + '" is not in the source; copy it exactly.'); });
  const src = vnorm(source);
  items.forEach(function (it, i) { if (it.section && src.indexOf(vnorm(it.section)) < 0) it.section = ''; });
  if (errors.length) return { ok: false, error: errors.join(' ') };
  return { ok: true, data: { items: items } };
}

// Appraisal and cognitive passes. Malformed replies are retried; a single flag whose evidence is not in the
// item (span not word for word) or whose reason breaks the rules is dropped, and the count is returned.
function validateQFlags(d, req) {
  const st = safeState(req.stateText), batch = Array.isArray(st.items) ? st.items : [];
  const byId = {}; batch.forEach(function (it) { if (it && it.id) byId[it.id] = it; });
  if (!Array.isArray(d.items)) return { ok: false, error: 'Return items: a list with one entry per item id.' };
  const errors = [], flags = [];
  let dropped = 0;
  const cognitive = req.instruction === 'q_cognitive';
  d.items.forEach(function (row) {
    if (!row || !byId[row.id]) { errors.push('unknown item id ' + JSON.stringify(row && row.id) + '.'); return; }
    if (!Array.isArray(row.flags)) { errors.push('item ' + row.id + ' needs a flags list (it may be empty).'); return; }
    const item = byId[row.id], hay = vnorm([item.text].concat(item.options || []).join(' \u0001 '));
    const codes = [];
    row.flags.slice(0, QSCH.LIMITS.flagsPerItem + 2).forEach(function (f) {
      if (!f || QSCH.QAS_CODES.indexOf(String(f.code)) < 0) { errors.push('code ' + JSON.stringify(f && f.code) + ' is not in allowed.codes.'); return; }
      const stage = cognitive ? (QSCH.COG_STAGES.indexOf(f.stage) > -1 ? f.stage : null) : '';
      if (cognitive && !stage) { errors.push('stage must be one of ' + QSCH.COG_STAGES.join(', ') + '.'); return; }
      const reason = str(f.reason, 260), span = str(f.span, 160);
      if (!reason || wordsOver(reason, QSCH.LIMITS.reasonWords + 5) || citationProblem(reason)) { dropped++; return; }
      if (span && hay.indexOf(vnorm(span)) < 0) { dropped++; return; }
      if (codes.indexOf(String(f.code)) > -1 || codes.length >= QSCH.LIMITS.flagsPerItem) return;
      codes.push(String(f.code));
      flags.push({ item: row.id, code: String(f.code), span: span, reason: reason, stage: stage, pass: cognitive ? 'cognitive' : 'appraise' });
    });
  });
  if (errors.length) return { ok: false, error: errors.slice(0, 4).join(' ') };
  return { ok: true, data: { flags: flags, dropped: dropped } };
}

// sub_objectives: 2 to 6 short, distinct sentences. Nothing else is kept.
function validateSubObjectives(d) {
  if (!Array.isArray(d.objectives)) return { ok: false, error: 'objectives must be a list.' };
  const seen = {};
  const list = d.objectives.map(function (x) { return str(typeof x === 'string' ? x : x && x.text, 200).replace(/\s+/g, ' '); })
    .filter(function (t) { const k = t.toLowerCase(); if (!t || t.split(' ').length < 3 || seen[k]) return false; seen[k] = 1; return true; })
    .slice(0, 6);
  if (list.length < 2) return { ok: false, error: 'Give at least 2 specific objectives.' };
  return { ok: true, data: { message: str(d.message, 240), objectives: list } };
}

function validateQRewrite(d, req) {
  const st = safeState(req.stateText), item = st.item || {};
  const errors = [];
  const opts = function (list, where) {
    if (list == null) return null;
    if (!Array.isArray(list)) { errors.push(where + ' options must be a list.'); return null; }
    const o = list.map(function (x) { return str(String(x), 80); }).filter(Boolean).slice(0, 12);
    if (o.length === 1) errors.push(where + ' needs at least 2 options, or none.');
    return o.length ? o : null;
  };
  const one = function (x, where) {
    const t = str(x && x.text, 300);
    if (!t || t.split(/\s+/).length < 3) { errors.push(where + ' text is missing or too short.'); return null; }
    if (citationProblem(t)) errors.push(where + ' text must not contain citations, years or links.');
    return { text: t, options: opts(x.options, where), type: QSCH.TYPES.indexOf(x.type) > -1 ? x.type : '' };
  };
  const out = { meaning_before: str(d.meaning_before, 200), meaning_after: str(d.meaning_after, 200), note: str(d.note, 240) };
  if (Array.isArray(d.split) && d.split.length) {
    if (d.split.length < 2 || d.split.length > QSCH.LIMITS.splitMax) errors.push('split needs 2 or 3 questions.');
    out.split = d.split.slice(0, QSCH.LIMITS.splitMax).map(function (x, i) { return one(x, 'split ' + (i + 1)); }).filter(Boolean);
  } else {
    const r = one(d, 'the');
    if (r) { out.text = r.text; out.options = r.options; out.type = r.type; }
    if (r && item.text && vnorm(r.text) === vnorm(item.text) && !r.options) errors.push('the rewrite is the same as the original; fix the listed problems.');
  }
  if (!out.meaning_before || !out.meaning_after) errors.push('give meaning_before and meaning_after.');
  [out.note, out.meaning_before, out.meaning_after].forEach(function (t) { if (citationProblem(t)) errors.push('no citations, years or links in note or meaning.'); });
  if (errors.length) return { ok: false, error: errors.slice(0, 4).join(' ') };
  return { ok: true, data: out };
}

async function callGroq(key, messages, model, timeoutMs, instruction) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () { ctrl.abort(); }, Math.max(1000, timeoutMs || 9000));
  try {
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify(requestBody(model, messages, instruction)),
      signal: ctrl.signal
    });
    if (!res.ok) {
      let detail = '';
      try { const e = await res.json(); detail = e && e.error && typeof e.error.message === 'string' ? ' ' + e.error.message.slice(0, 160) : ''; } catch (err) { detail = ''; }
      return { ok: false, status: res.status, error: (HTTP_HINT[res.status] || 'Groq returned an error.') + ' (HTTP ' + res.status + ')' + detail };
    }
    const j = await res.json();
    const content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!content) return { ok: false, error: 'Groq returned no content.' };
    return { ok: true, content: content };
  } catch (e) {
    const cause = e && e.cause && (e.cause.code || e.cause.message);
    if (!(e && e.name === 'AbortError')) return { ok: false, network: true, error: 'Could not reach Groq' + (cause ? ' (' + String(cause).slice(0, 80) + ').' : '.') };
    return { ok: false, error: e && e.name === 'AbortError' ? 'Groq timed out.' : 'Could not reach Groq' + (cause ? ' (' + String(cause).slice(0, 80) + ').' : '.') };
  } finally {
    clearTimeout(timer);
  }
}

async function handler(event) {
  // Open /api/chat in a browser to see which version and models are live. No secrets are shown.
  if (event.httpMethod === 'GET') return json(200, { ok: true, service: 'tahleel-chat', version: VERSION, models: modelChain(), key: process.env.GROQ_API_KEY ? 'set' : 'missing' });
  if (event.httpMethod !== 'POST') return json(405, { ok: false, error: 'Use POST.' });
  const key = process.env.GROQ_API_KEY;
  if (!key) return json(500, { ok: false, error: 'GROQ_API_KEY is not set on the server.' });
  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { ok: false, error: 'Body is not JSON.' }); }
  const req = sanitizeRequest(body);
  if (!req.ok) return json(400, { ok: false, error: req.error });

  const messages = buildMessages(req);
  const deadline = Date.now() + budgetMs();
  const chain = modelChain();
  let mi = 0;
  let model = chain[0];
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline - Date.now();
    if (attempt > 0 && left < 2500) break;
    const reply = await callGroq(key, messages, model, left, req.instruction);
    if (!reply.ok && reply.network && deadline - Date.now() > 2000) {
      // A dropped keep-alive connection (UND_ERR_SOCKET, ECONNRESET): one immediate retry on a fresh connection.
      const again = await callGroq(key, messages, model, deadline - Date.now(), req.instruction);
      if (again.ok || !again.network) Object.assign(reply, again, { network: again.network || false });
    }
    if (!reply.ok) {
      // Groq could not produce valid JSON (HTTP 400 "Failed to generate JSON"): ask again with a reminder.
      if (reply.status === 400 && /failed to generate json|json_validate_failed/i.test(reply.error) && attempt === 0) {
        messages.push({ role: 'user', content: 'Reply with one valid JSON object only, following the output shape. No other text.' });
        continue;
      }
      // Model missing, unsupported parameter, or this model's per-minute limit: the fallback model has its own limit.
      if ((reply.status === 400 || reply.status === 404 || reply.status === 429) && mi < chain.length - 1 && deadline - Date.now() > 1500) {
        mi++; model = chain[mi]; attempt--; continue;
      }
      if (reply.status === 429) {
        const wait = /try again in ([\d.]+)s/i.exec(reply.error);
        return json(502, { ok: false, error: 'Groq rate limit reached.' + (wait ? ' Try again in ' + Math.ceil(Number(wait[1])) + ' seconds.' : ' Wait a minute and try again.') });
      }
      return json(502, { ok: false, error: reply.error });
    }
    let parsed;
    try { parsed = JSON.parse(reply.content); } catch (e) { parsed = null; }
    const v = parsed ? validate(parsed, req) : { ok: false, error: 'Reply was not valid JSON.' };
    if (v.ok) return json(200, { ok: true, data: v.data });
    console.log('[tahleel] reply rejected (' + req.instruction + ' ' + req.target + ', ' + model + '): ' + v.error);
    if (attempt === 0) {
      messages.push({ role: 'assistant', content: reply.content.slice(0, 4000) });
      messages.push({ role: 'user', content: 'That reply did not match the schema: ' + v.error + ' Return the full corrected JSON object only.' });
    }
  }
  return json(502, { ok: false, error: 'The planning reply was incomplete. Try again.' });
}

exports.handler = handler;
exports.validate = validate;
exports.sanitizeRequest = sanitizeRequest;
exports.buildMessages = buildMessages;
exports.SYSTEM = SYSTEM;
exports.MODEL = MODEL;
exports.validateReport = validateReport;
exports.validatePlan = validatePlan;
exports.VERSION = VERSION;
exports.modelChain = modelChain;
exports.FALLBACK_MODEL = FALLBACK_MODEL;
exports.requestBody = requestBody;
exports.validateDesignPlan = validateDesignPlan;
exports.validateSubObjectives = validateSubObjectives;
exports.validateBrief = validateBrief;
exports.validateSizingPlan = validateSizingPlan;
exports.allowedVocabulary = allowedVocabulary;
exports.textProblem = textProblem;
exports.numbersIn = numbersIn;
exports.okNumber = okNumber;
exports.SYSTEM_FOR = SYSTEM_FOR;
exports.SIDE_TARGET = SIDE_TARGET;
exports.validateQStructure = validateQStructure;
exports.validateQFlags = validateQFlags;
exports.validateQRewrite = validateQRewrite;
exports.MAX_TOKENS = MAX_TOKENS;
