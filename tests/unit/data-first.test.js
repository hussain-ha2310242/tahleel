'use strict';
// Data-first analysis (Analyse door): column inference, tick-box expansion, dictionary building.
// Plan export: XLSForm, Google Forms script and CSV from a plan. Cause-and-effect check (workflow plan T6).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

global.window = { TI: { ic: () => '' } };
require(path.join(__dirname, '../../site/assets/common.js'));
const TC = global.window.TC;
const TD = require(path.join(__dirname, '../../site/app/data.js'));
const M = require(path.join(__dirname, '../../site/app/q-merge.js'));
const O = require(path.join(__dirname, '../../site/app/q-office.js'));
const TX = require(path.join(__dirname, '../../site/app/plan-export.js')).make(TC, M, O);

const kinds = (csv) => TD.infer(TD.expandMulti(TD.parseCSV(csv))).map((e) => e.kind);

test('infer: the example survey file is read as the right kinds', () => {
  const p = TD.parseCSV(fs.readFileSync(path.join(__dirname, '../../site/app/samples/test-survey.csv'), 'utf8'));
  const e = TD.infer(p);
  const by = (h) => e.filter((x) => x.header.startsWith(h))[0];
  assert.equal(by('Respondent ID').kind, 'id');
  assert.equal(by('Time taken').kind, 'duration');
  assert.equal(by('Consent').kind, 'categorical');
  assert.ok(by('Consent').consent);
  assert.equal(by('In the past month').kind, 'likert');
  assert.deepEqual(by('In the past month').levels.slice(0, 3), ['Never', 'Once', 'A few times']);
  assert.equal(by('AI tools help me finish').kind, 'likert');
  assert.equal(by('AI tools help me finish').levels.length, 5);
  assert.equal(e.filter((x) => x.kind === 'binary').length, 5);
  assert.equal(by('Nationality').kind, 'categorical');
  assert.equal(by('Age group').levels[0], '18–20');
});

test('infer: dictionary and rows from the example file', () => {
  const p = TD.parseCSV(fs.readFileSync(path.join(__dirname, '../../site/app/samples/test-survey.csv'), 'utf8'));
  const d = TD.inferDictionary(TD.infer(p));
  const data = TD.fromCSV(p, d.map, d.dict);
  assert.equal(data.rows.length, 240);
  assert.equal(data.rows[0].respondent, 'R0001');
  assert.equal(data.rows[0].Q2_1, 1);
  assert.equal(data.rows[0].Q2_3, 0, 'a blank tick box is 0, not missing');
  const checks = TD.checks(data).map((f) => f.id);
  assert.ok(checks.indexOf('no_consent') > -1);
  assert.ok(checks.indexOf('speeders') > -1);
  assert.equal(d.dict.filter((c) => c.group === 'Q2').length, 5);
});

test('infer: form metadata and empty columns are left out', () => {
  const k = kinds('Timestamp,_uuid,start,Empty,Gender\n2024-01-01,a1,x,,Male\n2024-01-02,a2,y,,Female\n2024-01-03,a3,z,,Male\n');
  assert.deepEqual(k, ['ignore', 'ignore', 'ignore', 'ignore', 'categorical']);
});

test('infer: numbers with many values are numeric; long answers are text', () => {
  const rows = Array.from({ length: 40 }, (_, i) => `${18 + i},answer number ${i} with words`).join('\n');
  assert.deepEqual(kinds('Age,Comment\n' + rows + '\n'), ['numeric', 'text']);
});

test('infer: a lone Yes/blank column is a yes/no question, not a tick-box group', () => {
  const e = TD.infer(TD.parseCSV('Q: Only option,Other\nYes,a\n,b\nYes,a\n,b\n'));
  assert.equal(e[0].kind, 'categorical');
  assert.deepEqual(e[0].levels, ['Yes', 'No']);
});

test('expandMulti: Google Forms tick boxes in one column become one column per option', () => {
  const csv = 'Which tools?,Gender\n"ChatGPT;Gemini",Male\nChatGPT,Female\n"Gemini;Copilot",Male\n"ChatGPT;Copilot",Female\n';
  const x = TD.expandMulti(TD.parseCSV(csv));
  assert.ok(x.expanded);
  assert.deepEqual(x.headers.slice(0, 3).sort(), ['Which tools?: ChatGPT', 'Which tools?: Copilot', 'Which tools?: Gemini']);
  const e = TD.infer(x);
  assert.equal(e.filter((k) => k.kind === 'binary').length, 3);
});

test('expandMulti: free text with commas is not split', () => {
  const csv = 'Comment\n"Good, thanks"\n"Fine, ok"\n"Great, really"\n"Nice, yes"\n';
  assert.equal(TD.expandMulti(TD.parseCSV(csv)).expanded, undefined);
});

function plan() {
  return {
    name: 'Social media and GPA', objective: 'Does social media use affect GPA?',
    constructs: [
      { name: 'Use', description: '', questions: [
        { text: 'How many hours a day do you use social media?', responseType: 'numeric', options: [] },
        { text: 'Which apps do you use?', responseType: 'multi', options: ['Instagram', 'TikTok', 'X'] }
      ] },
      { name: 'Study', description: '', questions: [
        { text: 'Social media distracts me from studying.', responseType: 'likert5', options: TC.RESPONSE.likert5.opts.slice() },
        { text: 'How satisfied are you with your GPA?', responseType: 'rating0_10', options: [] }
      ] }
    ],
    consent: { on: true, text: TC.CONSENT_EN }, demo: { on: true, items: ['gender'] },
    fields: { population: [], design: [{ id: 'studyType', value: 'Cross-sectional survey' }] }
  };
}

test('plan export: items cover consent, every question and demographics', () => {
  const it = TX.items(plan());
  assert.equal(it.length, 6);
  assert.equal(it[0].name, 'consent');
  assert.ok(it[0].required);
  assert.equal(it[1].section, 'About you', 'background questions come right after consent');
  assert.equal(it[3].type, 'multi');
});

test('plan export: XLSForm has the questions, groups and choice lists', () => {
  const sheets = M.toXlsForm(TX.items(plan()), 'Social media and GPA');
  const survey = sheets[0].rows.map((r) => r[0]);
  assert.ok(survey.indexOf('integer') > -1);
  assert.ok(survey.some((t) => /^select_multiple /.test(t)));
  assert.ok(survey.filter((t) => t === 'begin_group').length >= 3);
  const bytes = TX.xlsform(plan());
  assert.ok(bytes.length > 500);
  assert.equal(bytes[0], 0x50); // zip signature "PK"
});

test('plan export: Google Forms script is valid JavaScript and builds every item', () => {
  const src = TX.gform(plan());
  const made = [];
  const item = (kind) => { const o = { kind, setTitle(t) { o.title = t; return o; }, setHelpText() { return o; }, setRequired() { return o; }, setChoiceValues(v) { o.choices = v; return o; }, setBounds() { return o; }, setValidation() { return o; } }; made.push(o); return o; };
  const form = { setDescription() {}, addSectionHeaderItem: () => item('section'), addCheckboxItem: () => item('checkbox'), addScaleItem: () => item('scale'), addTextItem: () => item('text'), addParagraphTextItem: () => item('para'), addMultipleChoiceItem: () => item('choice'), getEditUrl: () => 'e', getPublishedUrl: () => 'p' };
  const FormApp = { create: () => form, createTextValidation: () => ({ requireNumber() { return { build() { return {}; } }; } }) };
  const run = new Function('FormApp', 'Logger', src + '\ncreateTahleelForm();');
  run(FormApp, { log() {} });
  const questions = made.filter((m) => m.kind !== 'section');
  assert.equal(questions.length, 6);
  assert.equal(made.filter((m) => m.kind === 'checkbox').length, 1);
  assert.equal(made.filter((m) => m.kind === 'scale').length, 1);
  assert.equal(made.filter((m) => m.kind === 'text').length, 1);
});

test('plan export: printable document escapes text and numbers the questions', () => {
  const p = plan();
  p.constructs[0].questions[0].text = 'Hours <b>per</b> day?';
  const html = TX.doc(p);
  assert.ok(html.indexOf('&lt;b&gt;per&lt;/b&gt;') > -1);
  assert.ok(html.indexOf('>5.<') > -1);
  assert.ok(html.indexOf('About you') < html.indexOf('Hours'), 'background questions print before the topics');
});

test('form model: consecutive agree items become one grid; study plan includes size and analysis', () => {
  const p = plan();
  p.constructs[1].questions.splice(1, 0, { text: 'I study less because of social media.', responseType: 'likert5', options: TC.RESPONSE.likert5.opts.slice() });
  const m = TX.model(p, 'en');
  const grid = m.sections[2].blocks.filter((b) => b.kind === 'grid');
  assert.equal(grid.length, 1);
  assert.equal(grid[0].rows.length, 2);
  const PC = require(path.join(__dirname, '../../site/app/plan-calc.js'));
  const html = TX.planDoc(p, { size: PC.size({ purpose: 'proportion', population: 20000, response: 60 }), analysis: PC.analysisPlan(p), ethics: ['Get ethics approval.'] });
  assert.ok(html.indexOf('377') > -1 && html.indexOf('629') > -1);
  assert.ok(html.indexOf('Analysis plan') > -1 && html.indexOf('Appendix') > -1);
  assert.ok(TX.preview(p, 'en').indexOf('fp-grid') > -1);
});

test('cause-and-effect wording with a one-time survey is flagged (T6)', () => {
  const p = plan();
  assert.ok(TC.localFlags(p).some((f) => f.title === 'Cause and effect'));
  p.objective = 'Is social media use related to GPA?';
  assert.ok(!TC.localFlags(p).some((f) => f.title === 'Cause and effect'));
  p.objective = 'The effect of a study-skills workshop on GPA';
  p.fields.design = [{ id: 'studyType', value: 'Randomised experiment' }];
  assert.ok(!TC.localFlags(p).some((f) => f.title === 'Cause and effect'));
});

test('plan sample size: reference cases', () => {
  const PC = require(path.join(__dirname, '../../site/app/plan-calc.js'));
  const a = PC.size({ purpose: 'proportion', p: 50, margin: 5, conf: 95, population: 20000, response: 60 });
  assert.equal(a.n, 377); assert.equal(a.invite, 629);
  assert.equal(PC.size({ purpose: 'proportion', p: 50, margin: 5, conf: 95, population: '' , response: 100 }).n, 385);
  assert.equal(PC.size({ purpose: 'two_means', d: 0.5, alpha: 0.05, power: 0.8, response: 100 }).n, 128);
  assert.equal(PC.size({ purpose: 'correlation', r: 0.3, alpha: 0.05, power: 0.8, response: 100 }).n, 85);
  assert.equal(PC.size({ purpose: 'proportion', margin: 40 }).ok, false);
});

test('analysis plan: objective wording picks the analysis, with conditions and a fallback', () => {
  const PC = require(path.join(__dirname, '../../site/app/plan-calc.js'));
  const S = { objective: 'x', fields: { design: [] }, sub: { list: [
    { text: 'Measure job satisfaction', on: true }, { text: 'Compare satisfaction between men and women', on: true },
    { text: 'Compare satisfaction across age groups', on: true }, { text: 'Examine how workload relates to satisfaction', on: true }] },
    constructs: [{ name: 'Satisfaction', questions: [{ responseType: 'likert5' }, { responseType: 'likert5' }] }, { name: 'Workload', questions: [{ responseType: 'likert5' }, { responseType: 'likert5' }] }] };
  const r = PC.analysisPlan(S).rows.map((x) => x.analysis);
  assert.deepEqual(r, ['Descriptive statistics', 'Independent-samples t test (Welch)', 'One-way ANOVA', 'Pearson correlation', "Reliability (Cronbach's alpha)"]);
  const t = PC.analysisPlan(S).rows[1];
  assert.ok(t.conditions.length >= 2 && /Mann-Whitney/.test(t.fallback));
});
