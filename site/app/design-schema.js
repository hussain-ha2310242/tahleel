/* Tahleel design schema: the single source of allowed values, ranges and identifiers for the Design stage.
   Used by the browser engines (site/app/sample.js, sampling.js, cluster.js, design-rules.js, design-checks.js,
   analysis-links.js) and by the Groq validators in netlify/functions/chat.js. Change a value here, not in two places. */
(function (root) {
  'use strict';

  var ALPHAS = [0.01, 0.05, 0.1];
  var SIZING_MODULES = ['size_two_means', 'size_paired_means', 'size_one_mean', 'size_two_proportions'];
  var SAMPLING_METHODS = ['simple_random', 'systematic', 'stratified', 'cluster', 'two_stage'];
  var RANDOMISATION_METHODS = ['none', 'simple', 'permuted_block', 'stratified', 'cluster'];
  var ALLOCATION_METHODS = ['proportional', 'equal', 'neyman'];
  var SOURCE_TAGS = ['user', 'pilot', 'literature', 'assumption'];

  var DESIGNS = [
    { id: 'parallel_rct', name: 'Parallel randomised controlled trial', tradeoff: 'Strongest causal claim; needs randomisation infrastructure and often a larger sample.' },
    { id: 'factorial_rct', name: 'Factorial randomised trial', tradeoff: 'Tests two interventions together; efficient, but interaction tests need a larger sample.' },
    { id: 'cluster_rct', name: 'Cluster randomised trial', tradeoff: 'For when individuals cannot be randomised; needs more participants to offset clustering (ICC).' },
    { id: 'stepped_wedge', name: 'Stepped-wedge trial', tradeoff: 'Every cluster gets the intervention eventually; analysis is more complex and needs consistent measurement.' },
    { id: 'crossover', name: 'Crossover trial', tradeoff: 'Each unit is its own control; carry-over effects must be handled with a washout period.' },
    { id: 'before_after', name: 'Before-after study with control', tradeoff: 'Practical when randomisation is not possible; secular trends can confound the result without a control.' },
    { id: 'interrupted_time_series', name: 'Interrupted time series', tradeoff: 'Uses many measurements before and after a change; needs a long, consistent series.' },
    { id: 'prospective_cohort', name: 'Prospective cohort', tradeoff: 'Follows people forward to observe outcomes; time-consuming and needs a follow-up plan.' },
    { id: 'retrospective_cohort', name: 'Retrospective cohort', tradeoff: 'Uses existing records; faster, but limited to what the records contain.' },
    { id: 'panel', name: 'Panel (repeated survey of the same people)', tradeoff: 'Shows change within people; attrition over waves reduces the sample.' },
    { id: 'repeated_cross_section', name: 'Repeated cross-sections', tradeoff: 'Tracks trends in a population; cannot follow individuals.' },
    { id: 'case_control', name: 'Case-control study', tradeoff: 'Efficient for rare outcomes; sensitive to recall bias and control selection.' },
    { id: 'cross_sectional', name: 'Cross-sectional survey', tradeoff: 'Quick and inexpensive; shows associations, not causes.' }
  ];

  // Decision questions for the design selector. Answers are yes, no or unsure, except Q3 (individual, group, unsure).
  var QUESTIONS = [
    { id: 'Q1', text: 'Does the researcher assign an intervention or exposure, such as a programme, policy or treatment?', options: ['yes', 'no', 'unsure'] },
    { id: 'Q2', text: 'If there is an intervention, can participants or groups be randomised?', options: ['yes', 'no', 'unsure'] },
    { id: 'Q3', text: 'Is the unit of randomisation the individual or a group, such as a class, clinic or school?', options: ['individual', 'group', 'unsure'] },
    { id: 'Q4', text: 'Can each unit receive both conditions in sequence, with an acceptable washout period?', options: ['yes', 'no', 'unsure'] },
    { id: 'Q5', text: 'Must every group eventually receive the intervention, in a staggered rollout?', options: ['yes', 'no', 'unsure'] },
    { id: 'Q6', text: 'Are repeated measures on the same people needed, to study change over time?', options: ['yes', 'no', 'unsure'] },
    { id: 'Q7', text: 'If not, is the question about trends using different people at each time point?', options: ['yes', 'no', 'unsure'] },
    { id: 'Q8', text: 'Is the outcome rare, with cases and controls that can be identified?', options: ['yes', 'no', 'unsure'] },
    { id: 'Q9', text: 'Are usable records already available for the exposure and the outcome?', options: ['yes', 'no', 'unsure'] }
  ];

  // Clarification question ids (F10). Groq may rephrase the text but cannot add or remove an id.
  var CLARIFY = [
    { id: 'Q1', text: 'Are you assigning an intervention, or only observing what already happens?' },
    { id: 'Q2', text: 'Can you randomise participants or groups, or is random assignment not possible?' },
    { id: 'Q3', text: 'Would you randomise individuals, or whole groups such as classes or clinics?' },
    { id: 'Q6', text: 'Do you need to measure the same people more than once?' },
    { id: 'Q7', text: 'Are you comparing trends using different people at each time point?' },
    { id: 'Q8', text: 'Is the outcome rare, and can you identify cases and controls?' },
    { id: 'Q9', text: 'Do usable records exist for the exposure and the outcome?' },
    { id: 'frame', text: 'Is there a list (sampling frame) of the target population, and how complete is it?' },
    { id: 'strata_sizes', text: 'How many people are in each stratum, such as each college?' },
    { id: 'icc_source', text: 'Where does your intracluster correlation (ICC) estimate come from: a pilot, a published study, or an assumption?' },
    { id: 'response_rate', text: 'What response rate do you expect, and what is that estimate based on?' },
    { id: 'washout', text: 'How long is the washout period between conditions, and why is that length appropriate?' },
    { id: 'followup', text: 'How many follow-up waves are planned, and how far apart are they?' }
  ];

  var DC_IDS = ['DC1', 'DC2', 'DC3', 'DC4', 'DC5', 'DC6', 'DC7', 'DC8', 'DC9', 'DC10', 'DC11', 'DC12', 'DC13', 'DC14'];

  // Fields the Groq design_plan reply may propose, with their type and allowed range or values.
  var PROPOSAL_FIELDS = {
    icc: { type: 'number', range: 'icc', requireSource: 'assumption' },
    responseRate: { type: 'number', range: 'rr' },
    clusterSize: { type: 'integer', range: 'clusterSize' },
    washoutWeeks: { type: 'integer', range: 'washoutWeeks' },
    followUpWaves: { type: 'integer', range: 'waves' },
    attrition: { type: 'number', range: 'attrition' },
    population: { type: 'integer', range: 'population' },
    samplingMethod: { type: 'enum', values: SAMPLING_METHODS },
    allocationMethod: { type: 'enum', values: ALLOCATION_METHODS },
    randomisation: { type: 'enum', values: RANDOMISATION_METHODS }
  };

  // Numeric ranges. Inclusive unless the name says otherwise (rr and attrition exclude their lower or upper edge below).
  var RANGE = {
    d: [0.05, 3], sd: [0.0001, 1e6], power: [0.7, 0.99], ratio: [0.25, 4], p: [0.001, 0.999],
    rr: [0.0001, 1], icc: [0, 1], clusterSize: [1, 500], waves: [1, 10], attrition: [0, 0.999],
    washoutWeeks: [1, 52], n: [1, 10000000], population: [2, 1000000000], pilotN: [2, 1000000], k: [1, 10]
  };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function isInt(v) { return isNum(v) && Math.floor(v) === v; }
  function inRange(key, v) {
    var r = RANGE[key];
    return isNum(v) && v >= r[0] && v <= r[1];
  }

  // Returns null when v is a valid value for the field's range key, otherwise a short error message.
  function rangeError(key, v, label) {
    var r = RANGE[key];
    var name = label || key;
    if (!isNum(v)) return name + ' must be a number.';
    if (!inRange(key, v)) return name + ' must be between ' + r[0] + ' and ' + r[1] + '.';
    return null;
  }

  var SCHEMA = {
    VERSION: '0.3.0',
    ALPHAS: ALPHAS,
    TAILS: ['two', 'one'],
    SIZING_MODULES: SIZING_MODULES,
    SAMPLING_METHODS: SAMPLING_METHODS,
    RANDOMISATION_METHODS: RANDOMISATION_METHODS,
    ALLOCATION_METHODS: ALLOCATION_METHODS,
    SOURCE_TAGS: SOURCE_TAGS,
    DESIGNS: DESIGNS,
    DESIGN_IDS: DESIGNS.map(function (d) { return d.id; }),
    QUESTIONS: QUESTIONS,
    CLARIFY: CLARIFY,
    DC_IDS: DC_IDS,
    PROPOSAL_FIELDS: PROPOSAL_FIELDS,
    RANGE: RANGE,
    isNum: isNum,
    isInt: isInt,
    inRange: inRange,
    rangeError: rangeError
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SCHEMA;
  else root.TSchema = SCHEMA;
})(this);
