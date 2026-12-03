/* Tahleel questionnaire review (v0.4): shared vocabulary.
   Used by the browser engines (q-parse.js, q-rules.js, q-merge.js, q-review-ui.js) and by the
   Groq validators in netlify/functions/chat.js, so the prompt and the checks cannot drift apart.
   QAS codes follow the Question Appraisal System QAS-99 (Willis and Lessler, 1999). */
(function (root) {
  'use strict';

  // QAS-99: 8 steps and their problem codes. Titles are short labels for the UI.
  var QAS = {
    '1a': 'What to read', '1b': 'Missing information', '1c': 'How to read',
    '2a': 'Conflicting or inaccurate instructions', '2b': 'Complicated instructions',
    '3a': 'Complex wording', '3b': 'Technical term', '3c': 'Vague or ambiguous', '3d': 'Reference period',
    '4a': 'Inappropriate assumption', '4b': 'Assumes constant behaviour', '4c': 'Double-barrelled',
    '5a': 'Knowledge may not exist', '5b': 'Attitude may not exist', '5c': 'Recall', '5d': 'Computation',
    '6a': 'Sensitive content', '6b': 'Sensitive or loaded wording', '6c': 'Socially acceptable answer',
    '7a': 'Open-ended', '7b': 'Mismatch with question', '7c': 'Technical term in options', '7d': 'Vague options',
    '7e': 'Overlapping options', '7f': 'Missing options', '7g': 'Illogical order or balance',
    '8': 'Other problem'
  };
  var QAS_CODES = Object.keys(QAS);
  var QAS_STEPS = {
    1: 'Reading', 2: 'Instructions', 3: 'Clarity', 4: 'Assumptions',
    5: 'Knowledge and memory', 6: 'Sensitivity and bias', 7: 'Response categories', 8: 'Other'
  };
  function stepOf(code) { return Number(String(code).charAt(0)) || 8; }

  // Simulated cognitive interview stages (Tourangeau's response model).
  var COG_STAGES = ['comprehension', 'retrieval', 'judgement', 'response'];
  var COG_DEFAULT_CODE = { comprehension: '3c', retrieval: '5c', judgement: '5b', response: '7b' };

  // Item types. The first eight are the planner's response types; the rest are import-only and map on hand-off.
  var TYPES = ['likert5', 'likert7', 'single', 'multi', 'rating0_10', 'yesno', 'numeric', 'open', 'scale', 'date'];
  var TYPE_LABEL = {
    likert5: 'Agree scale, 5', likert7: 'Agree scale, 7', single: 'Single choice', multi: 'Multiple choice',
    rating0_10: 'Rating 0 to 10', yesno: 'Yes or no', numeric: 'Number', open: 'Open text',
    scale: 'Numbered scale', date: 'Date'
  };
  var TO_PLAN_TYPE = { scale: 'single', date: 'open' };
  var SECONDS = { likert5: 6, likert7: 7, single: 6, multi: 10, rating0_10: 5, yesno: 3, numeric: 8, open: 45, scale: 6, date: 8 };

  var LIMITS = {
    items: 120, textChars: 400, options: 15, optionChars: 120, sourceChars: 60000,
    chunkChars: 3500, batch: 6, flagsPerItem: 4, reasonWords: 25, splitMax: 3
  };

  // Defaults the user can change in the Context step. All are shown in the report.
  var DEFAULTS = {
    longWords: 25, battery: 10, similarity: 0.8, timeMinutes: 15,
    reading: { general: 8, students: 10, professionals: 12 }
  };

  // Published scales Tahleel recognises by a characteristic item. Items of these scales are locked.
  var INSTRUMENTS = [
    { id: 'who5', name: 'WHO-5 Well-Being Index', marks: ['cheerful and in good spirits', 'calm and relaxed', 'active and vigorous', 'fresh and rested', 'filled with things that interest me'] },
    { id: 'phq9', name: 'PHQ-9', marks: ['little interest or pleasure in doing things', 'feeling down, depressed, or hopeless', 'trouble falling or staying asleep', 'feeling tired or having little energy', 'poor appetite or overeating'] },
    { id: 'gad7', name: 'GAD-7', marks: ['feeling nervous, anxious, or on edge', 'not being able to stop or control worrying', 'worrying too much about different things', 'trouble relaxing', 'becoming easily annoyed or irritable'] }
  ];

  var SCHEMA = {
    QAS: QAS, QAS_CODES: QAS_CODES, QAS_STEPS: QAS_STEPS, stepOf: stepOf,
    COG_STAGES: COG_STAGES, COG_DEFAULT_CODE: COG_DEFAULT_CODE,
    TYPES: TYPES, TYPE_LABEL: TYPE_LABEL, TO_PLAN_TYPE: TO_PLAN_TYPE, SECONDS: SECONDS,
    LIMITS: LIMITS, DEFAULTS: DEFAULTS, INSTRUMENTS: INSTRUMENTS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SCHEMA;
  else root.TQSchema = SCHEMA;
})(this);
