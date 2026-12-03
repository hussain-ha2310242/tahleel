/* Tahleel questionnaire review: a sample questionnaire with known problems, for the demo and the tests.
   Each problem is listed in SAMPLE_EXPECT (question number -> rule ids that should fire). */
(function (root) {
  'use strict';
  var SAMPLE_TEXT = [
    'Student AI Use and Wellbeing Survey',
    'This survey asks about your use of AI tools in your studies. It takes about 10 minutes.',
    'SECTION A: ABOUT YOU',
    '1. What is your monthly family income?',
    '☐ Under 10,000 QAR ☐ 10,000-20,000 QAR ☐ 25,000-40,000 QAR ☐ More than 40,000 QAR',
    '2. What is your age?',
    '☐ 18-20 ☐ 20-25 ☐ 26-30',
    '3. What is your gender?',
    'Male / Female',
    'SECTION B: USE OF AI TOOLS',
    '4. How often do you use AI tools for your coursework?',
    'Never / Rarely / Sometimes / Often / Always',
    "5. Don't you agree that AI tools make learning easier?",
    'Strongly disagree / Disagree / Neutral / Agree / Strongly agree',
    '6. How satisfied are you with the speed and accuracy of ChatGPT?',
    'Very dissatisfied / Dissatisfied / Satisfied / Very satisfied / Extremely satisfied',
    '7. Do you regularly use LLMs to write assignments?',
    'Yes / No',
    '8. Which of the following is the main ethical risk of generative AI?',
    'Bias / Privacy / Plagiarism',
    'SECTION C: ATTITUDES',
    'Please indicate how much you agree with each statement below.',
    'Strongly disagree | Disagree | Neutral | Agree | Strongly agree',
    '9. AI tools are not unhelpful for my studies.',
    '10. My lecturers always explain the rules on AI use clearly.',
    '11. I feel confident using AI tools for my studies.',
    '12. I feel confident when using AI tools for my studies.',
    '13. Using AI tools to write assignments is cheating, which is wrong and should be punished severely by the university administration in every single case that is discovered by teaching staff.',
    '14. Have you ever submitted AI-generated work as your own? Yes / No',
    '15. On a scale of 1 to 5, how useful are AI tools for learning?',
    '1 = Not useful 5 = Extremely useful',
    '16. How many hours do you spend studying?',
    'SECTION D: WELLBEING',
    'Over the last two weeks, how often have you been bothered by the following problems?',
    'Not at all | Several days | More than half the days | Nearly every day',
    '17. Little interest or pleasure in doing things',
    '18. Feeling down, depressed, or hopeless'
  ].join('\n');

  // Question number -> rules expected to fire on it (used by tests and the benchmark).
  var SAMPLE_EXPECT = {
    1: ['R17', 'R18', 'R11'], 2: ['R11', 'R12'], 4: ['R7', 'R6'], 5: ['R2', 'R10'], 6: ['R1', 'R13'],
    7: ['R6', 'R9'], 8: ['R16'], 9: ['R3'], 10: ['R8'], 12: ['R21'], 13: ['R4', 'R17'], 14: ['R17'], 15: ['R14'], 16: ['R7']
  };
  var API = { SAMPLE_TEXT: SAMPLE_TEXT, SAMPLE_EXPECT: SAMPLE_EXPECT, SAMPLE_NAME: 'Sample: Student AI use survey (with planted problems)' };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.TQSample = API;
})(this);
