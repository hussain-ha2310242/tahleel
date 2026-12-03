'use strict';
// Questionnaire rules R1 to R24. Each rule has at least four cases where it fires and four where it stays silent.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const R = require(path.join(__dirname, '../../site/app/q-rules.js'));
const P = require(path.join(__dirname, '../../site/app/q-parse.js'));

const AD = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];
const it = (text, options, extra) => P.makeItem(Object.assign({ text: text, options: options || [] }, extra || {}));
// Fires on the last item of the list?
function fires(rule, items, ctx) {
  const list = Array.isArray(items) ? items : [items];
  list.forEach((x, i) => { x.order = i + 1; if (!x.name) x.name = 'q' + (i + 1); });
  const target = list[list.length - 1].id;
  return R.run(list, ctx).some(f => f.rule === rule && (f.item === target || f.item === null));
}
function fill(n, mk) { return Array.from({ length: n }, (_, i) => mk(i)); }
const neutral = i => it('What is your favourite subject number ' + i + ' this semester?', ['Maths', 'Science', 'Other']);

const CASES = {
  R1: [
    [it('How satisfied are you with the speed and accuracy of the service?', AD.slice(0, 5)), true],
    [it('The library is quiet and well organised.', AD), true],
    [it('Do you smoke or vape?', ['Yes', 'No']), true],
    [it('How useful and easy to use is the portal?', ['Not at all', 'Slightly', 'Moderately', 'Very', 'Extremely']), true],
    [it('Do you prefer tea or coffee?', ['Tea', 'Coffee']), false],
    [it('Which apps do you use, such as WhatsApp and Instagram?', ['WhatsApp', 'Instagram', 'Other'], { type: 'multi' }), false],
    [it('How many hours between 8 and 10 pm do you study?', []), false],
    [it('How satisfied are you with the speed of the service?', AD), false]
  ],
  R2: [
    [it("Don't you agree that the new policy is fair?", AD), true],
    [it('Wouldn\'t you say the clinic is clean?', ['Yes', 'No']), true],
    [it('How helpful were our friendly staff?', ['Not at all', 'Very']), true],
    [it('Obviously, exercise matters. How often do you exercise in a typical week?', ['0', '1-2', '3+']), true],
    [it('How helpful were the staff?', ['Not at all', 'Slightly', 'Very']), false],
    [it('The teacher explained the rules clearly.', AD), false],
    [it('In the past week, how many days did you exercise?', []), false],
    [it('How important is privacy to you?', ['Not at all', 'Very']), false]
  ],
  R3: [
    [it('AI tools are not unhelpful for my studies.', AD), true],
    [it('I do not think the course is not useful.', AD), true],
    [it('Staff are not available when I need them.', AD), true],
    [it("I don't feel safe walking at night.", AD), true],
    [it('Staff are available when I need them.', AD), false],
    [it('I feel confident using AI tools.', AD), false],
    [it('In the past week, how many days did you not exercise?', []), false],
    [it('How much do you trust the news?', ['Not at all', 'A little', 'A lot'], { type: 'single' }), false]
  ],
  R4: [
    [it(Array(27).fill('word').join(' ') + '?'), true],
    [it('Thinking about all of the different services that the university provides to its students during the academic year, how satisfied are you overall with them taken together?', AD), true],
    [it('Please tell us, considering your experiences over the whole of the last academic year at this college and in your department, how you would rate your teaching?', []), true],
    [it(Array(30).fill('long').join(' ') + '.', AD), true],
    [it('How old are you?'), false],
    [it(Array(25).fill('word').join(' ') + '?'), false],
    [it('In the past 7 days, how many days did you exercise?'), false],
    [it('How satisfied are you with your course?', AD), false]
  ],
  R5: [
    [it('How would you characterise the institutional accountability mechanisms regarding examination administration?', []), true],
    [it('To what degree do organisational communication practices facilitate interdepartmental collaboration?', []), true],
    [it('Evaluate the comprehensibility of the departmental documentation concerning assessment regulations.', []), true],
    [it('How would you characterise the effectiveness of institutional pedagogical innovation initiatives?', []), true],
    [it('How old were you on your last birthday?', []), false],
    [it('Do you have a car that you can use?', ['Yes', 'No']), false],
    [it('How would you characterise the institutional accountability mechanisms regarding examination administration?', []), false, { readLevel: 'professionals', reading: { professionals: 30 } }],
    [it('How many days did you walk to work last week?', []), false]
  ],
  R6: [
    [it('Do you regularly read the news?', ['Yes', 'No']), true],
    [it('Have you recently visited a doctor?', ['Yes', 'No']), true],
    [it('In the past month, how often did you exercise?', ['Never', 'Rarely', 'Sometimes', 'Often', 'Always']), true],
    [it('Do you usually eat breakfast?', ['Yes', 'No']), true],
    [it('How often did you read the news in the past 7 days?', ['0 days', '1-2 days', '3-4 days', '5-7 days']), false],
    [it('Do you read the news every day?', ['Yes', 'No']), false],
    [it('How satisfied are you with the course?', ['Very dissatisfied', 'Dissatisfied', 'Neither', 'Satisfied', 'Very satisfied']), false],
    [it('What is your age?', []), false]
  ],
  R7: [
    [it('How often do you exercise?', ['Never', 'Weekly', 'Daily']), true],
    [it('How many hours do you spend studying?', []), true],
    [it('Did you visit a clinic?', ['Yes', 'No']), true],
    [it('How many times did you eat fast food?', []), true],
    [it('In the past 7 days, how often did you exercise?', ['0', '1-2', '3+']), false],
    [it('How many hours a week do you spend studying?', []), false],
    [it('Have you ever visited a clinic?', ['Yes', 'No']), false],
    [it('How satisfied are you with the clinic?', AD), false]
  ],
  R8: [
    [it('My lecturers always explain the rules.', AD), true],
    [it('Everyone in my class uses AI tools.', AD), true],
    [it('I never skip breakfast.', AD), true],
    [it('All of my teachers are fair.', AD), true],
    [it('Which of these apps do you use? Select all that apply.', ['A', 'B', 'Other'], { type: 'multi' }), false],
    [it('How much do you trust the news?', ['Not at all', 'A little', 'A lot']), false],
    [it('My lecturers explain the rules.', AD), false],
    [it('In the past 7 days, on how many days did you exercise?', []), false]
  ],
  R9: [
    [it('Do you use LLMs for coursework?', ['Yes', 'No']), true],
    [it('Have you heard of the NDMO data rules?', ['Yes', 'No']), true],
    [it('How often do you use the LMS in a typical week?', ['0', '1-2', '3+']), true],
    [it('Is your HbA1c checked every year?', ['Yes', 'No']), true],
    [it('Do you use large language models (LLMs) for coursework?', ['Yes', 'No']), false],
    [it('What is your GPA?', []), false],
    [it('Do you watch TV in a typical week?', ['Yes', 'No']), false],
    [it('How old are you?', []), false]
  ],
  R10: [
    [it('I feel confident using AI tools.', AD), true],
    [it('The course was well organised.', ['Strongly disagree', 'Disagree', 'Agree', 'Strongly agree']), true],
    [it('To what extent do you agree that the clinic is clean?', []), true],
    [it('My manager supports me.', ['Disagree', 'Agree']), true],
    [it('How confident are you using AI tools?', ['Not at all', 'Slightly', 'Moderately', 'Very', 'Extremely']), false],
    [it('Little interest or pleasure in doing things', AD, { locked: true }), false],
    [it('How satisfied are you with the course?', ['Very dissatisfied', 'Dissatisfied', 'Satisfied', 'Very satisfied']), false],
    [it('Do you agree to take part?', ['Yes', 'No']), false]
  ],
  R11: [
    [it('What is your age?', ['18-20', '20-25', '26-30', '31 or more']), true],
    [it('Monthly income?', ['Under 10,000', '10,000-20,000', '25,000-40,000', 'More than 40,000']), true],
    [it('Hours of sleep per night?', ['Less than 5', '5-7', '7-9', '9 or more']), true],
    [it('Number of children?', ['0', '1-2', '4-5', '6 or more']), true],
    [it('What is your age?', ['18-20', '21-25', '26-30', '31 or more']), false],
    [it('Monthly income?', ['Under 10,000', '10,000-19,999', '20,000-39,999', '40,000 or more', 'Prefer not to say']), false],
    [it('Which college are you in?', ['Arts', 'Science', 'Other']), false],
    [it('Number of children?', ['0', '1-2', '3-4', '5 or more']), false]
  ],
  R12: [
    [it('What is your age?', ['18-20', '21-25', '26-30']), true],
    [it('Which phone brand do you use?', ['Apple', 'Samsung', 'Huawei']), true],
    [it('Which college are you in?', ['Arts', 'Science', 'Engineering']), true],
    [it('Hours of sleep per night?', ['Less than 5', '5-6', '7-8']), true],
    [it('Which phone brand do you use?', ['Apple', 'Samsung', 'Other']), false],
    [it('What is your age?', ['18-20', '21-25', '26 or more']), false],
    [it('How often did you read the news in the past 7 days?', ['Never', 'Rarely', 'Sometimes', 'Often']), false],
    [it('What is your gender?', ['Male', 'Female']), false]
  ],
  R13: [
    [it('How satisfied are you?', ['Very dissatisfied', 'Dissatisfied', 'Satisfied', 'Very satisfied', 'Extremely satisfied']), true],
    [it('The course was useful.', ['Disagree', 'Agree', 'Strongly agree']), true],
    [it('How likely are you to return?', ['Unlikely', 'Likely', 'Very likely', 'Extremely likely']), true],
    [it('The course was useful.', ['Strongly disagree', 'Disagree', 'Agree', 'Strongly agree']), true],
    [it('The course was useful.', AD), false],
    [it('How satisfied are you?', ['Very dissatisfied', 'Dissatisfied', 'Neither', 'Satisfied', 'Very satisfied']), false],
    [it('Which college?', ['Arts', 'Science', 'Other']), false],
    [it('Do you smoke?', ['Yes', 'No']), false]
  ],
  R14: [
    [it('How useful is it?', [], { scale: { min: 1, max: 5, low: 'Not useful', high: 'Very useful' } }), true],
    [it('How easy was it?', [], { scale: { min: 1, max: 7, low: 'Very hard', high: 'Very easy' } }), true],
    [it('Rate the service.', [], { scale: { min: 1, max: 4, low: 'Poor', high: 'Excellent' } }), true],
    [it('Rate your health.', [], { scale: { min: 0, max: 4, low: 'Poor', high: 'Excellent' } }), true],
    [it('How likely are you to recommend us?', [], { scale: { min: 0, max: 10, low: 'Not at all likely', high: 'Extremely likely' } }), false],
    [it('How useful is it?', ['Not at all', 'Slightly', 'Moderately', 'Very', 'Extremely']), false],
    [it('What is your age?', []), false],
    [it('Rate the service.', ['Poor', 'Fair', 'Good', 'Excellent']), false]
  ],
  R15: [
    [[it('The course was useful.', AD, { section: 'A' }), it('The course was clear.', AD.slice().reverse(), { section: 'A' })], true],
    [[it('The course was useful.', AD, { section: 'A' }), it('The course was clear.', ['Strongly disagree', 'Disagree', 'Agree', 'Strongly agree'], { section: 'A' })], true],
    [[it('How satisfied with A?', ['Very dissatisfied', 'Dissatisfied', 'Neither', 'Satisfied', 'Very satisfied'], { section: 'S' }), it('How satisfied with B?', ['Very satisfied', 'Satisfied', 'Neither', 'Dissatisfied', 'Very dissatisfied'], { section: 'S' })], true],
    [[it('The staff were helpful.', AD, { section: 'B' }), it('The staff were polite.', ['Strongly disagree', 'Somewhat disagree', 'Disagree', 'Neutral', 'Agree', 'Somewhat agree', 'Strongly agree'], { section: 'B' })], true],
    [[it('The course was useful.', AD, { section: 'A' }), it('The course was clear.', AD, { section: 'A' })], false],
    [[it('The course was useful.', AD, { section: 'A' }), it('The course was clear.', AD.slice().reverse(), { section: 'B' })], false],
    [[it('Which college?', ['Arts', 'Science', 'Other'], { section: 'A' }), it('Which year?', ['1', '2', '3'], { section: 'A' })], false],
    [[it('Do you smoke?', ['Yes', 'No'], { section: 'A' }), it('The course was clear.', AD, { section: 'A' })], false]
  ],
  R16: [
    [it('Which of the following is the main cause of diabetes?', ['Diet', 'Genes', 'Exercise']), true],
    [it('True or false: antibiotics cure colds.', ['True', 'False']), true],
    [it('What is the correct dose of paracetamol for adults?', ['500 mg', '5 g']), true],
    [it('Do you know which vaccines are required for Hajj?', ['Yes', 'No']), true],
    [it('Which of the following is the main cause of diabetes?', ['Diet', 'Genes', "Don't know"]), false],
    [it('What is your age?', []), false],
    [it('Which of the following apps do you use?', ['A', 'B', 'Other'], { type: 'multi' }), false],
    [it('How satisfied are you?', AD), false]
  ],
  R17: [
    [it('What is your monthly income?', ['Under 10,000', '10,000 or more']), true],
    [it('In the past 30 days, did you drink alcohol?', ['Yes', 'No']), true],
    [it('Have you ever been diagnosed with depression?', ['Yes', 'No']), true],
    [it('Have you ever submitted AI work as your own?', ['Yes', 'No']), true],
    [it('What is your favourite colour?', ['Red', 'Blue', 'Other']), false],
    [it('How many days did you exercise in the past week?', []), false],
    [it('Which college are you in?', ['Arts', 'Other']), false],
    [it('How satisfied are you with the library?', AD), false]
  ]
};

// R18 to R24 depend on position or on several items, so they have their own tests below.

for (const [rule, cases] of Object.entries(CASES)) {
  cases.forEach(([items, expected, ctx], i) => {
    test(rule + ' case ' + (i + 1) + (expected ? ' fires' : ' stays silent'), () => {
      assert.equal(fires(rule, items, ctx), expected);
    });
  });
}

// ---------- R18 sensitive question early / demographics first ----------
function withAt(pos, sensitive, n) {
  return fill(n || 10, i => i === pos ? it(sensitive, ['Yes', 'No', 'Prefer not to say']) : neutral(i));
}
function firesAny(rule, list, ctx) { list.forEach((x, i) => { x.order = i + 1; }); return R.run(list, ctx).some(f => f.rule === rule); }
test('R18 fires: sensitive question first of 10', () => assert.equal(firesAny('R18', withAt(0, 'Have you ever smoked cigarettes?')), true));
test('R18 fires: sensitive question second of 10', () => assert.equal(firesAny('R18', withAt(1, 'What is your monthly income?')), true));
test('R18 fires: sensitive question third of 15', () => assert.equal(firesAny('R18', withAt(2, 'Have you been diagnosed with diabetes?', 15)), true));
test('R18 fires: questionnaire opens with three demographic questions', () => assert.equal(firesAny('R18', [it('What is your age?'), it('What is your gender?', ['Male', 'Female']), it('What is your nationality?')].concat(fill(8, neutral))), true));
test('R18 silent: sensitive question last of 10', () => assert.equal(firesAny('R18', withAt(9, 'Have you ever smoked cigarettes?')), false));
test('R18 silent: sensitive question first of only 4', () => assert.equal(firesAny('R18', withAt(0, 'Have you ever smoked cigarettes?', 4)), false));
test('R18 silent: demographics first in an interview survey', () => assert.equal(firesAny('R18', [it('What is your age?'), it('What is your gender?', ['Male', 'Female']), it('What is your nationality?')].concat(fill(8, neutral)), { mode: 'interview' }), false));
test('R18 silent: no sensitive or demographic questions', () => assert.equal(firesAny('R18', fill(12, neutral)), false));

// ---------- R19 long blocks ----------
const stmt = (i, opts, sec) => it('Statement number ' + i + ' about the course content.', opts || AD, { section: sec || 'A' });
test('R19 fires: 11 items share one scale', () => assert.equal(firesAny('R19', fill(11, i => stmt(i))), true));
test('R19 fires: 15 items share one scale', () => assert.equal(firesAny('R19', fill(15, i => stmt(i))), true));
test('R19 fires: 7 items with a block limit of 6', () => assert.equal(firesAny('R19', fill(7, i => stmt(i)), { battery: 6 }), true));
test('R19 fires: 12 items after two other questions', () => assert.equal(firesAny('R19', [neutral(1), neutral(2)].concat(fill(12, i => stmt(i)))), true));
test('R19 silent: 10 items share one scale', () => assert.equal(firesAny('R19', fill(10, i => stmt(i))), false));
test('R19 silent: 12 items split by a different scale', () => assert.equal(firesAny('R19', fill(6, i => stmt(i)).concat([neutral(0)], fill(6, i => stmt(i + 6)))), false));
test('R19 silent: 12 yes/no questions (two options)', () => assert.equal(firesAny('R19', fill(12, i => it('Did you do thing ' + i + ' in the past week?', ['Yes', 'No']))), false));
test('R19 silent: 3 items', () => assert.equal(firesAny('R19', fill(3, i => stmt(i))), false));

// ---------- R20 to R24 ----------
test('R20 fires: one agree item in a section', () => assert.equal(firesAny('R20', [it('I trust AI tools.', AD, { section: 'Trust' }), it('Which tool?', ['A', 'Other'], { section: 'Trust' })]), true));
test('R20 fires: single agree item alone in a section', () => assert.equal(firesAny('R20', [it('The service is fast.', AD, { section: 'Speed' })]), true));
test('R20 fires: one agree item among numeric items', () => assert.equal(firesAny('R20', [it('How many visits?', [], { section: 'Use' }), it('Visits are useful.', AD, { section: 'Use' })]), true));
test('R20 fires: in two sections, the one with a single agree item', () => assert.equal(firesAny('R20', [it('A is good.', AD, { section: 'One' }), it('B is good.', AD, { section: 'One' }), it('C is good.', AD, { section: 'Two' })]), true));
test('R20 silent: two agree items in a section', () => assert.equal(firesAny('R20', [it('I trust AI tools.', AD, { section: 'Trust' }), it('AI tools are reliable.', AD, { section: 'Trust' })]), false));
test('R20 silent: no section name', () => assert.equal(firesAny('R20', [it('I trust AI tools.', AD)]), false));
test('R20 silent: demographic section', () => assert.equal(firesAny('R20', [it('I am proud of my nationality.', AD, { section: 'Nationality and age' })]), false));
test('R20 silent: no agree items', () => assert.equal(firesAny('R20', [neutral(1)]), false));

test('R21 fires: near-identical wording', () => assert.equal(fires('R21', [it('I feel confident using AI tools for my studies.', AD), it('I feel confident when using AI tools for my studies.', AD)]), true));
test('R21 fires: same question twice', () => assert.equal(fires('R21', [it('How satisfied are you with the library?', AD), it('How satisfied are you with the library?', AD)]), true));
test('R21 fires: reordered words', () => assert.equal(fires('R21', [it('The library staff are helpful and polite.', AD), it('The library staff are polite and helpful.', AD)]), true));
test('R21 fires: duplicate later in the list', () => assert.equal(fires('R21', [it('I enjoy my statistics classes.', AD), neutral(1), it('I enjoy statistics classes.', AD)]), true));
test('R21 silent: different topics', () => assert.equal(fires('R21', [it('I trust AI tools.', AD), it('The library is quiet.', AD)]), false));
test('R21 silent: related but distinct', () => assert.equal(fires('R21', [it('How satisfied are you with the speed of the service?', AD), it('How satisfied are you with the cost of parking?', AD)]), false));
test('R21 silent: short items', () => assert.equal(fires('R21', [it('Age?'), it('Age?')]), false));
test('R21 silent: one item', () => assert.equal(fires('R21', [it('How satisfied are you with the library?', AD)]), false));

test('R22 fires: condition names a missing question', () => assert.equal(fires('R22', [it('Do you smoke?', ['Yes', 'No'], { name: 'smoke' }), it('How many a day?', [], { name: 'n', relevant: "${smokes} = 'yes'" })]), true));
test('R22 fires: condition names a later question', () => assert.equal(firesAny('R22', [it('How many a day?', [], { name: 'n', relevant: "${smoke} = 'yes'" }), it('Do you smoke?', ['Yes', 'No'], { name: 'smoke' })]), true));
test('R22 fires: two references, one missing', () => assert.equal(fires('R22', [it('Do you smoke?', ['Yes', 'No'], { name: 'smoke' }), it('Why?', [], { name: 'why', relevant: "${smoke} = 'yes' and ${age} > 18" })]), true));
test('R22 fires: typo in name', () => assert.equal(fires('R22', [it('Gender?', ['M', 'F'], { name: 'gender' }), it('Pregnant?', ['Yes', 'No'], { name: 'preg', relevant: "${gendr} = 'F'" })]), true));
test('R22 silent: valid condition', () => assert.equal(fires('R22', [it('Do you smoke?', ['Yes', 'No'], { name: 'smoke' }), it('How many a day?', [], { name: 'n', relevant: "${smoke} = 'yes'" })]), false));
test('R22 silent: no condition', () => assert.equal(fires('R22', [it('Do you smoke?', ['Yes', 'No'], { name: 'smoke' })]), false));
test('R22 silent: condition without references', () => assert.equal(fires('R22', [it('Q?', [], { name: 'a', relevant: 'true()' })]), false));
test('R22 silent: two valid references', () => assert.equal(fires('R22', [it('A?', ['Yes', 'No'], { name: 'a' }), it('B?', ['Yes', 'No'], { name: 'b' }), it('C?', [], { name: 'c', relevant: "${a} = 'yes' and ${b} = 'no'" })]), false));

test('R23 fires: 60 open questions', () => assert.equal(firesAny('R23', fill(60, i => it('Describe thing number ' + i + '.'))), true));
test('R23 fires: 25 open questions with a 15-minute target', () => assert.equal(firesAny('R23', fill(25, i => it('Describe thing number ' + i + '.'))), true));
test('R23 fires: 8 open questions with a 5-minute target', () => assert.equal(firesAny('R23', fill(8, i => it('Describe thing number ' + i + '.')), { timeMinutes: 5 }), true));
test('R23 fires: 200 agree items', () => assert.equal(firesAny('R23', fill(200, i => stmt(i))), true));
test('R23 silent: 20 agree items', () => assert.equal(firesAny('R23', fill(20, i => stmt(i))), false));
test('R23 silent: 10 open questions', () => assert.equal(firesAny('R23', fill(10, i => it('Describe thing number ' + i + '.'))), false));
test('R23 silent: 25 open questions with a 30-minute target', () => assert.equal(firesAny('R23', fill(25, i => it('Describe thing number ' + i + '.')), { timeMinutes: 30 }), false));
test('R23 silent: empty questionnaire', () => assert.equal(firesAny('R23', []), false));

const R24 = [
  [it('How many hours do you sleep per night?', AD), true],
  [it('How often do you exercise in a typical week?', ['Yes', 'No']), true],
  [it('How satisfied are you with the course?', ['Yes', 'No']), true],
  [it('Do you use AI tools?', AD), true],
  [it('How many hours do you sleep per night?', []), false],
  [it('How often do you exercise in a typical week?', ['Never', '1-2 days', '3+ days']), false],
  [it('Do you use AI tools?', ['Yes', 'No']), false],
  [it('I use AI tools.', AD), false]
];
R24.forEach(([item, expected], i) => test('R24 case ' + (i + 1) + (expected ? ' fires' : ' stays silent'), () => assert.equal(fires('R24', item), expected)));

// ---------- helpers ----------
test('rangeOf reads common range labels', () => {
  assert.deepEqual(R.rangeOf('18-24'), { lo: 18, hi: 24 });
  assert.deepEqual(R.rangeOf('Under 10,000 QAR'), { lo: -Infinity, hi: 9999 });
  assert.deepEqual(R.rangeOf('65 or older'), { lo: 65, hi: Infinity });
  assert.deepEqual(R.rangeOf('More than 40,000'), { lo: 40001, hi: Infinity });
  assert.equal(R.rangeOf('Arts'), null);
});
test('readingGrade ranks plain above complex wording', () => {
  assert.ok(R.readingGrade('How old are you?') < R.readingGrade('How would you characterise institutional accountability mechanisms regarding examination administration?'));
});
test('locked items keep their flags but the fix says keep the wording', () => {
  const x = it('Little interest or pleasure in doing things', ['Not at all', 'Several days']);
  P.detectInstruments([x]);
  const f = R.run([x]).filter(f => f.item === x.id);
  assert.ok(x.locked);
  assert.ok(f.every(g => g.locked && /Validated scale/.test(g.fix)));
});
