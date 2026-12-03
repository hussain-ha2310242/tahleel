/* Tahleel research model for the guided consultation: the research brief, how the population can be reached,
   the design and sampling that follow from it, and the sample size. Deterministic: no model writes a number here.
   The AI may draft the brief (instruction "brief" in netlify/functions/chat.js); this file normalises that draft,
   infers one from the objective when the AI is unavailable, and derives everything downstream from the user's choices.
   Plain JavaScript, no dependencies beyond the other engines. Runs in the browser and in Node. */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TS = isNode ? require('./stats.js') : root.TS;
  var TDesign = isNode ? require('./design-rules.js') : root.TDesign;
  var TSample = isNode ? require('./sample.js') : root.TSample;

  var INTENTS = ['describe', 'associate', 'compare', 'experiment', 'measure', 'feedback'];
  var KINDS = ['students', 'patients', 'teachers', 'staff', 'attendees', 'parents', 'public'];
  var ASK_IDS = ['scope', 'place', 'extras', 'intent', 'intervention', 'goal'];

  // Established instruments Tahleel can recommend. Items are included only where the instrument is free to reproduce.
  var INSTRUMENTS = {
    'GAD-7': {
      construct: 'Anxiety', re: /\banxi/i, items: 7, recall: 'the last 2 weeks',
      scoring: 'Sum of 7 items, 0 to 21. 5, 10 and 15 mark mild, moderate and severe anxiety.',
      validity: 'Validated in primary care and student samples; Arabic versions have been validated.',
      permission: 'Free to use. No permission is needed.',
      stem: 'Over the last 2 weeks, how often have you been bothered by the following problems?',
      options: ['Not at all', 'Several days', 'More than half the days', 'Nearly every day'],
      list: ['Feeling nervous, anxious, or on edge', 'Not being able to stop or control worrying', 'Worrying too much about different things', 'Trouble relaxing', 'Being so restless that it is hard to sit still', 'Becoming easily annoyed or irritable', 'Feeling afraid, as if something awful might happen']
    },
    'WHO-5': {
      construct: 'Well-being', re: /well[- ]?being|wellbeing/i, items: 5, recall: 'the last two weeks',
      scoring: 'Raw score 0 to 25, multiplied by 4 for 0 to 100. Below 50 suggests poor well-being.',
      validity: 'Widely validated across countries, including Arabic versions.',
      permission: 'Free to use. No permission is needed.',
      stem: 'Over the last two weeks:',
      options: ['At no time', 'Some of the time', 'Less than half of the time', 'More than half of the time', 'Most of the time', 'All of the time'],
      list: ['I have felt cheerful and in good spirits', 'I have felt calm and relaxed', 'I have felt active and vigorous', 'I woke up feeling fresh and rested', 'My daily life has been filled with things that interest me']
    },
    'PHQ-9': {
      construct: 'Depression', re: /\bdepress/i, items: 9, recall: 'the last 2 weeks',
      scoring: 'Sum of 9 items, 0 to 27. 10 or more suggests moderate depression.',
      validity: 'Validated widely, including Arabic versions.',
      permission: 'Free to use. Item 9 asks about self-harm: plan how you will respond to positive answers before you collect data.'
    },
    'PSS-10': {
      construct: 'Perceived stress', re: /\bstress/i, items: 10, recall: 'the last month',
      scoring: 'Sum of 10 items (4 reverse-scored), 0 to 40. Higher means more stress. No clinical cut-off.',
      validity: 'Validated in student and adult samples, including Arabic versions.',
      permission: 'Free for academic, non-commercial research.'
    },
    'CBI': {
      construct: 'Burnout', re: /\bburn-?out/i, items: 19, recall: 'no fixed period',
      scoring: 'Three subscales (personal, work, client), each 0 to 100.',
      validity: 'Validated with health and education workers.',
      permission: 'Free to use. The Maslach Burnout Inventory is an alternative but needs a paid licence.'
    },
    'UCLA-3': {
      construct: 'Loneliness', re: /\blonel/i, items: 3, recall: 'no fixed period',
      scoring: 'Sum of 3 items, 3 to 9. Higher means lonelier.',
      validity: 'Short form validated against the 20-item UCLA scale.',
      permission: 'Free to use.'
    },
    'GSE-10': {
      construct: 'Self-efficacy', re: /self[- ]efficacy/i, items: 10, recall: 'no fixed period',
      scoring: 'Sum of 10 items, 10 to 40.',
      validity: 'Validated in many languages, including Arabic.',
      permission: 'Free for non-commercial research.'
    }
  };

  var METHOD_NAME = {
    simple_random: 'Simple random sample', stratified: 'Stratified random sample', systematic: 'Systematic sample',
    cluster: 'Cluster sample', two_stage: 'Two-stage sample', convenience: 'Convenience sample', quota: 'Quota sample',
    census: 'Everyone (census)', consecutive: 'Consecutive sample'
  };
  // The label the rest of the app (flags, exports, data dictionary) already understands.
  var METHOD_FIELD = {
    simple_random: 'Simple random', stratified: 'Stratified random', systematic: 'Systematic', cluster: 'Cluster',
    two_stage: 'Two-stage', convenience: 'Convenience', quota: 'Quota', census: 'Census', consecutive: 'Consecutive'
  };
  var PROBABILITY = { simple_random: 1, stratified: 1, systematic: 1, cluster: 1, two_stage: 1, census: 1 };

  // ---------- Small text helpers ----------
  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function cap(s) { s = clean(s); return s.charAt(0).toUpperCase() + s.slice(1); }
  // Lower-case the first letter unless the word is an acronym (GPA, AI) or a proper name we know.
  function low(s) {
    s = clean(s);
    if (!s || /^[A-Z0-9]{2,}\b/.test(s) || /^(Qatar|Doha|Arab|Gulf|GCC|English|Arabic)\b/.test(s)) return s;
    return s.charAt(0).toLowerCase() + s.slice(1);
  }
  function str(v, max) { return typeof v === 'string' ? clean(v).slice(0, max) : ''; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // ---------- Population ----------
  var POP = [
    { kind: 'students', re: /\b((?:(?:undergraduate|postgraduate|graduate|university|college|medical|nursing|pharmacy|engineering|secondary|high[- ]school|middle[- ]school|primary|preparatory|female|male|international|first[- ]year|final[- ]year|female|male)\s+)*(?:students|pupils|learners))\b/i },
    { kind: 'students', re: /\b(grade\s*\d+\s+(?:pupils|students|children))\b/i },
    { kind: 'patients', re: /\b((?:(?:diabetic|adult|older|outpatient|inpatient|cancer|pregnant)\s+)?(?:patients|caregivers|carers))\b/i },
    { kind: 'patients', re: /\b(patient)\s+(?:satisfaction|experience|safety|views|perceptions|adherence)\b/i, group: 'Patients' },
    { kind: 'teachers', re: /\b((?:(?:school|primary|secondary|public|private)\s+)*(?:teachers|faculty|lecturers|instructors|educators))\b/i },
    { kind: 'staff', re: /\b((?:(?:hospital|clinic|public|private|health(?:care)?|bank|hotel|government)\s+)*(?:nurses|doctors|physicians|pharmacists|health(?:care)? workers|staff|employees|workers|managers|engineers))\b/i },
    { kind: 'attendees', re: /\b((?:(?:workshop|event|conference|course|session|training)\s+)?(?:attendees|participants|delegates|visitors|trainees))\b/i },
    { kind: 'parents', re: /\b((?:(?:working|new|young|expatriate)\s+)?(?:parents|mothers|fathers|families))\b/i },
    { kind: 'public', re: /\b((?:(?:young|older|adult|elderly|local|expatriate|migrant)\s+)*(?:residents|adults|citizens|households|people|women|men|youth|consumers|customers|users))\b/i }
  ];
  var INSTITUTION = /\b(university|college|school|academy|hospital|clinic|centre|center|ministry|company|corporation|hbku|institute)\b/i;
  var SETTING_LOWER = /\b((?:primary (?:health )?care|public|private|government|health)\s+(?:centres|centers|clinics|hospitals|schools|universities))\b/i;
  var QATAR_UNIS = ['Qatar University', 'Hamad Bin Khalifa University', 'University of Doha for Science and Technology'];

  function findPopulation(o) {
    for (var i = 0; i < POP.length; i++) {
      var m = POP[i].re.exec(o);
      if (m && POP[i].group) return { kind: POP[i].kind, group: POP[i].group, index: -1, text: '' };
      if (m) return { kind: POP[i].kind, group: cap(m[1].replace(/^(how|why|what|when|whether|among|of|for|the)\s+/i, '')), index: m.index, text: m[0] };
    }
    return null;
  }

  // Capitalised places after "in", "at", "across" or "from": "in Qatar", "at Qatar University".
  function findPlaces(o) {
    var out = { setting: '', place: '' };
    var re = /\b(?:in|at|across|from|within)\s+((?:the\s+)?[A-Z][\w'’-]*(?:\s+(?:of|for|and|bin|al|el)?\s*[A-Z][\w'’-]*)*)/g, m;
    while ((m = re.exec(o))) {
      var name = clean(m[1].replace(/^the\s+/i, ''));
      if (/^(AI|GPA|English|Arabic)$/.test(name)) continue;
      if (INSTITUTION.test(name)) { if (!out.setting) out.setting = name; }
      else if (!out.place) out.place = name;
    }
    var sl = SETTING_LOWER.exec(o);
    if (sl && !out.setting) out.setting = cap(sl[1]);
    var named = /\b(Qatar University|Hamad Bin Khalifa University|HBKU|Hamad Medical Corporation|University of Doha[\w ]*|Weill Cornell[\w ]*|Texas A&M[\w ]*|Georgetown[\w ]*|Carnegie Mellon[\w ]*|Northwestern[\w ]*)\b/.exec(o);
    if (named) out.setting = clean(named[1]);
    if (!out.place && /\bDoha\b/.test(o)) out.place = 'Doha';
    if (!out.place && /\bQatar\b/.test(o) && !/^Qatar University$/.test(out.setting)) out.place = 'Qatar';
    if (!out.place && /^Qatar University$|Hamad|Doha|HBKU/.test(out.setting)) out.place = 'Qatar';
    return out;
  }

  // ---------- Variables and intent ----------
  var OUTCOME_RE = /\b(gpa|grades?|academic (?:performance|achievement)|achievement|exam|test scores?|scores?|performance|satisfaction|outcomes?|health|well[- ]?being|anxiety|depression|stress|burnout|quality of life|adherence|retention|intention|readiness|knowledge|sleep quality)\b/i;
  var CAUSAL_RE = /\b(effects?|impacts?|influences?|affects?|causes?|leads? to|results? in)\b/i;
  var EXPERIMENT_RE = /\b(intervention|trial|randomi[sz]ed|experiment|programme effect|program effect|pilot (?:a|an|the) (?:programme|program|course)|after (?:a|an|the) (?:workshop|training|programme|program|course) (?:compared|versus))\b/i;
  var FEEDBACK_RE = /\b(feedback|evaluation|evaluate|satisfaction with|rate|rating)\b.*\b(event|workshop|conference|course|session|training|seminar|webinar|orientation|module|programme|program|service|class|lecture)s?\b|\b(event|workshop|conference|session|training|seminar|webinar|orientation)\s+(feedback|evaluation)\b/i;
  var COMPARE_RE = /\b(differences?|differ|compare|comparing|comparison|versus|vs\.?)\b/i;
  var REPEATED_RE = /\b(over time|before and after|pre[- ]?post|pre and post|follow[- ]?up|longitudinal|change (?:in|over)|trajector)/i;

  function instrumentFor(text) {
    var keys = Object.keys(INSTRUMENTS);
    for (var i = 0; i < keys.length; i++) if (INSTRUMENTS[keys[i]].re.test(text)) return keys[i];
    return '';
  }

  // Splits a topic into two variables: "X and Y", "effect of X on Y", "relationship between X and Y".
  function splitVariables(topic) {
    var t = clean(topic), m;
    if ((m = /\b(?:effects?|impacts?|influences?) of (.+?) on (.+)$/i.exec(t))) return { exposure: m[1], outcome: m[2] };
    if ((m = /\b(?:relationship|association|link|correlation)s? between (.+?) and (.+)$/i.exec(t))) return order(m[1], m[2]);
    if ((m = /^(.+?) (?:and|vs\.?|versus) (.+)$/i.exec(t)) && m[1].split(' ').length <= 5 && m[2].split(' ').length <= 5) return order(m[1], m[2]);
    if ((m = /^(.+?) (?:affects?|influences?|predicts?|shapes?) (.+)$/i.exec(t))) return { exposure: m[1], outcome: m[2] };
    return null;
    function order(a, b) {
      if (OUTCOME_RE.test(a) && !OUTCOME_RE.test(b)) return { exposure: b, outcome: a };
      return { exposure: a, outcome: b };
    }
  }

  // What else an outcome usually needs accounting for. Offered, never added silently.
  function extrasFor(outcome, kind) {
    var o = String(outcome || '');
    if (/gpa|grade|academic|achievement|exam|score|performance/i.test(o)) return [
      { name: 'Study time', why: 'Students who study more may also use social media differently.' },
      { name: 'Sleep duration', why: 'Sleep is linked to both screen use and grades.' },
      { name: 'Paid work hours', why: 'Working students have less time for both.' }
    ];
    if (/anxi|depress|stress|burnout|well/i.test(o)) return [
      { name: 'Sleep duration', why: 'Poor sleep is linked to most mental health outcomes.' },
      { name: 'Physical activity', why: 'A common protective factor worth separating out.' }
    ];
    if (/satisf/i.test(o) && kind === 'patients') return [
      { name: 'Waiting time', why: 'The strongest single driver of satisfaction in most clinic surveys.' },
      { name: 'Visit type', why: 'First visits and follow-ups are often rated differently.' }
    ];
    return [];
  }
  function groupVarFor(kind) {
    return { students: 'Field of study', patients: 'Health centre', teachers: 'School type', staff: 'Role', parents: 'Child\'s school level', public: 'Age group', attendees: '' }[kind] || '';
  }

  function whereText(b) {
    var p = b.population;
    if (p.setting) return (/^(the )?(public|private|primary|government|health)/i.test(p.setting) ? ' in ' + low(p.setting) : ' at ' + p.setting) + (p.place && p.setting.indexOf(p.place) < 0 && /centres|centers|clinics|hospitals|schools/i.test(p.setting) ? ' in ' + p.place : '');
    return p.place ? ' in ' + p.place : '';
  }

  function statementFor(b) {
    var who = low(b.population.group) + whereText(b);
    var ex = low(b.exposure), out = low(b.outcome);
    if (b.intent === 'associate' && ex && out) return "You're investigating whether " + ex + ' is associated with ' + out + ' among ' + who + '.';
    if (b.intent === 'compare' && out) return "You're comparing " + out + (b.compareGroups ? ' between ' + low(b.compareGroups) + ' ' + who : ' between groups of ' + who) + '.';
    if (b.intent === 'experiment' && ex && out) return "You're testing whether " + ex + ' changes ' + out + ' among ' + who + '.';
    if (b.intent === 'measure') return "You're measuring " + low(b.construct ? INSTRUMENTS[b.construct] ? INSTRUMENTS[b.construct].construct : b.topic : b.topic) + ' among ' + who + ', using an established scale.';
    if (b.intent === 'feedback') return "You're collecting feedback from " + who + ' on ' + low(b.topic.replace(/\b(feedback|evaluation)\b( (on|of|for))?/ig, '').trim() || 'their experience') + '.';
    var p = b.population;
    if (p.setting && low(b.topic).toLowerCase().indexOf(p.setting.toLowerCase()) > -1) return "You're describing " + low(b.topic) + (p.place && b.topic.indexOf(p.place) < 0 ? ' in ' + p.place : '') + '.';
    return "You're describing " + low(b.topic) + ' among ' + who + '.';
  }

  function topicFrom(o, pop) {
    var t = o;
    if (pop && pop.index > 0) t = o.slice(0, pop.index);
    t = t.replace(/\b(among|amongst|of|for|in|at|by|with|from)\s*$/i, '').replace(/^(understanding|exploring|investigating|assessing|examining|measuring|studying|a study of|survey of|how|what|why|whether)\s+/i, '');
    t = clean(t.replace(/[.?!]+$/, ''));
    if (!t || t.split(' ').length < 2) t = clean(o.replace(/[.?!]+$/, ''));
    return cap(t);
  }

  // A brief from the objective alone. Used when the AI is unavailable, and to fill any part the AI leaves out.
  function inferBrief(objective) {
    var o = clean(objective);
    var pop = findPopulation(o);
    var where = findPlaces(o);
    var kind = pop ? pop.kind : 'public';
    var feedback = FEEDBACK_RE.test(o);
    if (feedback && (!pop || kind === 'students' || kind === 'public')) kind = pop && kind === 'students' ? 'students' : 'attendees';
    var group = pop ? pop.group : (kind === 'attendees' ? 'Attendees' : 'Adults');
    // "How university students use AI tools for their projects": the population comes first, the topic after it.
    var topic = topicFrom(o, pop);
    if (pop && pop.index === 0 || (pop && /^how\b/i.test(o))) {
      topic = cap(clean(o.slice(pop.index + pop.text.length).replace(/^(use|feel about|think about|experience|perceive|rate)\b/i, function (w) { return w; }).replace(/[.?!]+$/, '')));
      topic = topic.replace(/^(Use|Feel about|Think about|Experience|Perceive|Rate) /, function (w) { return w; });
      if (/^Use /.test(topic)) topic = 'Use of ' + topic.slice(4);
    }
    topic = topic.replace(/\s+(?:in|at|across)\s+[A-Z][\w ]*$/, '');
    var construct = instrumentFor(o);
    var vars = splitVariables(topic);
    var intent = 'describe';
    if (feedback) intent = 'feedback';
    else if (EXPERIMENT_RE.test(o)) intent = 'experiment';
    else if (COMPARE_RE.test(o)) intent = 'compare';
    else if (vars || /\b(relationship|association|associated|related|link|correlat|predict)/i.test(o) || CAUSAL_RE.test(o)) intent = 'associate';
    else if (construct) intent = 'measure';
    var exposure = vars ? cap(vars.exposure) : '';
    var outcome = vars ? cap(vars.outcome) : (construct ? INSTRUMENTS[construct].construct : '');
    if (intent === 'associate' && !vars) { exposure = ''; outcome = topic; }
    var compareGroups = '';
    var cm = /\bbetween ([\w -]+?) and ([\w -]+?)(?: (?:students|nurses|teachers|patients|staff|employees))?\b(?:\s|$)/i.exec(o);
    if (intent === 'compare' && cm) compareGroups = clean(cm[1]) + ' and ' + clean(cm[2]);
    if (intent === 'compare') {
      exposure = '';
      outcome = topic.replace(/^(differences?|comparing|comparison)\s+((in|of)\s+)?/i, '').replace(/\s+between\s.*$/i, '');
      if (cm) topic = cap(outcome);
    }
    var b = {
      objective: o, topic: topic, intent: intent, statement: '',
      population: { group: group, kind: kind, setting: where.setting, place: where.place },
      exposure: exposure, outcome: cap(outcome), compareGroups: compareGroups,
      construct: construct, repeated: REPEATED_RE.test(o), intervention: intent === 'experiment',
      secondary: [], extras: extrasFor(outcome, kind).map(function (e) { return { name: e.name, why: e.why, on: false }; }),
      groupVar: groupVarFor(kind),
      include: defaultInclude(kind), exclude: defaultExclude(kind),
      ask: [], causal: CAUSAL_RE.test(o) && intent !== 'experiment'
    };
    if (b.groupVar && intent !== 'feedback') b.secondary.push({ text: 'Whether results differ by ' + low(b.groupVar), on: true, groupVar: b.groupVar });
    b.statement = statementFor(b);
    b.ask = asksFor(b);
    return b;
  }

  function defaultInclude(kind) {
    return {
      students: ['Currently enrolled', 'Aged 18 or over'], patients: ['Visited in the past 3 months', 'Aged 18 or over'],
      teachers: ['Currently teaching'], staff: ['Currently employed'], attendees: ['Attended the session'],
      parents: ['Parent or guardian of an enrolled child'], public: ['Aged 18 or over', 'Lives in the area']
    }[kind] || ['Aged 18 or over'];
  }
  function defaultExclude(kind) {
    return {
      students: ['Exchange or visiting students'], patients: ['Too unwell to take part'], teachers: ['Trainee teachers'],
      staff: ['Temporary contractors'], attendees: ['Organisers and speakers'], parents: [], public: []
    }[kind] || [];
  }

  // The questions worth asking now: only genuine uncertainties, at most two.
  function asksFor(b) {
    var out = [], p = b.population;
    if (b.causal) out.push({ id: 'intervention', text: 'Are you introducing a change yourself, such as a programme, or studying what already happens?', options: ['Studying what already happens', 'I am introducing a change'] });
    if (b.intent !== 'feedback') {
      if (!p.setting && p.place === 'Qatar' && /student/i.test(p.group) && !/school|secondary|grade|pupil/i.test(p.group)) {
        out.push({ id: 'scope', text: 'Are you studying ' + low(p.group) + ' across Qatar, or at specific universities?', options: ['Across Qatar', 'Qatar University', 'Another university'], type: 'Another university' });
      } else if (!p.setting && !p.place) {
        out.push({ id: 'place', text: 'Where are the ' + low(p.group) + ' you want to study?', options: ['Across Qatar', 'One institution', 'Somewhere else'], type: 'One institution|Somewhere else' });
      }
    }
    if (b.intent === 'measure') out.push({ id: 'goal', text: 'What do you most want to know about ' + low(INSTRUMENTS[b.construct] ? INSTRUMENTS[b.construct].construct : b.topic) + '?', options: ['How common it is', 'How it differs between groups', 'Both'] });
    var ex = b.extras || [];
    if (out.length < 2 && ((b.intent === 'associate' && b.exposure) || b.intent === 'compare') && ex.length) {
      var names = ex.slice(0, 2).map(function (e) { return low(e.name); });
      var lead = b.intent === 'compare' ? 'To compare ' + low(b.outcome) + ' fairly' : 'To read the link between ' + low(b.exposure) + ' and ' + low(b.outcome) + ' fairly';
      out.push({ id: 'extras', text: lead + ', would you also like to account for ' + names.join(' and ') + '?', options: ex.map(function (e) { return e.name; }), multi: true });
    }
    return out.slice(0, 2);
  }

  // Applies an answer to an ask. Returns the updated brief (the same object).
  function answer(b, id, value) {
    var p = b.population, v = clean(value);
    if (id === 'scope' || id === 'place') {
      if (/^across qatar$/i.test(v)) { p.place = 'Qatar'; p.setting = ''; p.scopeAnswered = true; }
      else if (/^(one institution|somewhere else|another university)$/i.test(v)) return b; // typed in the composer instead
      else if (INSTITUTION.test(v) || QATAR_UNIS.indexOf(v) > -1) { p.setting = cap(v); if (!p.place && /qatar|doha|hamad/i.test(v)) p.place = 'Qatar'; }
      else p.place = cap(v);
    } else if (id === 'intervention') {
      if (/introduc|yes|change|programme|program/i.test(v)) { b.intent = 'experiment'; b.intervention = true; }
      else { b.intervention = false; if (b.intent === 'experiment') b.intent = 'associate'; }
      b.causal = false;
    } else if (id === 'goal') {
      b.goal = /common/i.test(v) ? 'prevalence' : /differ/i.test(v) ? 'groups' : 'both';
      b.secondary.forEach(function (s) { if (s.groupVar) s.on = b.goal !== 'prevalence'; });
    } else if (id === 'extras') {
      var picks = Array.isArray(value) ? value : [value];
      b.extras.forEach(function (e) { e.on = picks.indexOf(e.name) > -1; });
    }
    b.answered = b.answered || {};
    b.answered[id] = Array.isArray(value) ? value.join(', ') : v;
    b.statement = statementFor(b);
    return b;
  }

  // Merges an AI-drafted brief (already validated by the server) over the inferred one.
  function mergeBrief(base, d) {
    if (!d || typeof d !== 'object') return base;
    var b = JSON.parse(JSON.stringify(base));
    if (INTENTS.indexOf(d.intent) > -1) b.intent = d.intent;
    ['topic', 'exposure', 'outcome', 'compareGroups'].forEach(function (k) { if (typeof d[k] === 'string') b[k] = str(d[k], 90); });
    if (d.population && typeof d.population === 'object') {
      if (str(d.population.group, 60)) b.population.group = cap(str(d.population.group, 60));
      if (KINDS.indexOf(d.population.kind) > -1) b.population.kind = d.population.kind;
      if (typeof d.population.setting === 'string') b.population.setting = str(d.population.setting, 80);
      if (typeof d.population.place === 'string') b.population.place = str(d.population.place, 60);
    }
    if (typeof d.construct === 'string') b.construct = INSTRUMENTS[d.construct] ? d.construct : '';
    if (typeof d.repeated === 'boolean') b.repeated = d.repeated;
    if (typeof d.intervention === 'boolean') b.intervention = d.intervention;
    if (typeof d.causal === 'boolean') b.causal = d.causal;
    if (Array.isArray(d.secondary)) {
      var gv = groupVarFor(b.population.kind);
      b.secondary = d.secondary.map(function (s) { return str(typeof s === 'string' ? s : s && s.text, 120); }).filter(Boolean).slice(0, 3).map(function (t) {
        return { text: t, on: true, groupVar: /differ|vary|between|across|by /i.test(t) ? (/(?:by|across|between) ([\w' ]+)$/i.exec(t) || [0, gv])[1] : '' };
      });
    }
    if (Array.isArray(d.extras)) {
      b.extras = d.extras.filter(function (e) { return e && str(e.name, 40); }).slice(0, 4).map(function (e) { return { name: cap(str(e.name, 40)), why: str(e.why, 140), on: false }; });
    }
    if (Array.isArray(d.include) && d.include.length) b.include = d.include.map(function (x) { return str(x, 60); }).filter(Boolean).slice(0, 5);
    if (Array.isArray(d.exclude)) b.exclude = d.exclude.map(function (x) { return str(x, 60); }).filter(Boolean).slice(0, 5);
    b.groupVar = groupVarFor(b.population.kind);
    b.statement = str(d.statement, 300) || statementFor(b);
    if (!/^you('|’)re /i.test(b.statement)) b.statement = statementFor(b);
    if (Array.isArray(d.ask)) {
      b.ask = d.ask.filter(function (a) { return a && ASK_IDS.indexOf(a.id) > -1 && str(a.text, 200) && Array.isArray(a.options) && a.options.length >= 2; }).slice(0, 2).map(function (a) {
        var q = { id: a.id, text: str(a.text, 200), options: a.options.map(function (o) { return str(String(o), 50); }).filter(Boolean).slice(0, 4) };
        if (a.id === 'extras') { q.multi = true; q.options = b.extras.map(function (e) { return e.name; }); }
        if (a.id === 'scope' || a.id === 'place') q.type = q.options.filter(function (o) { return /another|other|somewhere|one institution|specific/i.test(o); }).join('|');
        return q;
      }).filter(function (q) { return q.options.length >= 2; });
    } else b.ask = asksFor(b);
    return b;
  }

  // ---------- Reaching the population ----------
  var REACH = {
    students: [
      { id: 'list', label: 'Official student list', detail: 'The registrar or student affairs can give you a list or email all eligible students.', method: 'listed', frame: true, source: 'the registrar' },
      { id: 'classes', label: 'Through classes', detail: 'Instructors let you survey students in their course sections.', method: 'cluster', clusterUnit: 'course sections', clusterSize: 25 },
      { id: 'channels', label: 'Student groups and social media', detail: 'Share a link in clubs, WhatsApp groups and university pages.', method: 'convenience' },
      { id: 'campus', label: 'Approaching students on campus', detail: 'Ask students in libraries, cafeterias and corridors.', method: 'quota' }
    ],
    patients: [
      { id: 'appointments', label: 'Clinic appointment lists', detail: 'The clinic lets you invite patients from its appointment schedule.', method: 'systematic', frame: true, source: 'the appointment system' },
      { id: 'centres', label: 'Selected health centres', detail: 'Pick centres first, then invite patients attending them.', method: 'two_stage', clusterUnit: 'health centres', clusterSize: 30 },
      { id: 'waiting', label: 'Patients in the waiting area', detail: 'Invite every eligible patient while they wait.', method: 'consecutive' },
      { id: 'online', label: 'Online and social media', detail: 'Share a link in community groups and pages.', method: 'convenience' }
    ],
    teachers: [
      { id: 'directory', label: 'Ministry or school staff lists', detail: 'You can get a list of teachers, or the ministry emails them for you.', method: 'listed', frame: true, source: 'the staff list' },
      { id: 'schools', label: 'Through selected schools', detail: 'Principals let you survey all teachers in their school.', method: 'cluster', clusterUnit: 'schools', clusterSize: 20 },
      { id: 'networks', label: 'Teacher networks and social media', detail: 'Share a link in professional groups.', method: 'convenience' }
    ],
    staff: [
      { id: 'directory', label: 'Staff directory or HR list', detail: 'HR can give you a list, or email all eligible staff.', method: 'listed', frame: true, source: 'HR' },
      { id: 'units', label: 'Through selected units or sites', detail: 'Managers let you survey everyone in their unit.', method: 'cluster', clusterUnit: 'units', clusterSize: 15 },
      { id: 'networks', label: 'Professional networks', detail: 'Share a link in professional groups and associations.', method: 'convenience' }
    ],
    attendees: [
      { id: 'registration', label: 'Registration or attendance list', detail: 'Email the link to everyone who attended.', method: 'census', frame: true, source: 'the registration list' },
      { id: 'onsite', label: 'A QR code at the end of the session', detail: 'People answer before they leave.', method: 'census', source: 'those present' }
    ],
    parents: [
      { id: 'schools', label: 'Through selected schools', detail: 'Schools send the link home with every child in chosen classes.', method: 'cluster', clusterUnit: 'classes', clusterSize: 25 },
      { id: 'list', label: 'School contact lists', detail: 'Schools email all parents on their list.', method: 'listed', frame: true, source: 'school contact lists' },
      { id: 'online', label: 'Parent groups and social media', detail: 'Share a link in parent groups.', method: 'convenience' }
    ],
    public: [
      { id: 'panel', label: 'A survey company panel', detail: 'A research company invites people who match quotas.', method: 'quota' },
      { id: 'households', label: 'Door to door in selected areas', detail: 'A field team visits randomly chosen areas and homes.', method: 'two_stage', clusterUnit: 'areas', clusterSize: 15 },
      { id: 'online', label: 'Online and social media', detail: 'Share a link in community groups and pages.', method: 'convenience' }
    ]
  };

  function reachOptions(b) { return REACH[b.population.kind] || REACH.public; }
  function reachById(b, id) { return reachOptions(b).filter(function (r) { return r.id === id; })[0] || null; }

  // Classifies what the researcher typed ("through my lecturers", "the registrar list") to a reach option.
  function matchReach(b, text) {
    var t = String(text || '').toLowerCase(), opts = reachOptions(b);
    var rules = [
      [/registrar|list|email|directory|hr\b|records|database|mailing|ministry/, ['list', 'directory', 'appointments', 'registration']],
      [/class|course|section|lecture|instructor|professor|teacher(s)? let|school(s)?|unit|ward|department|centre|center|clinic(s)? first|area|door/, ['classes', 'schools', 'units', 'centres', 'households']],
      [/whatsapp|instagram|twitter|x\.com|social|group|club|friends|word of mouth|online|link|telegram|snapchat|network/, ['channels', 'online', 'networks']],
      [/campus|approach|stand|corridor|library|cafeteria|waiting|in person|face to face|qr/, ['campus', 'waiting', 'onsite']],
      [/panel|company|agency|yougov/, ['panel']]
    ];
    for (var i = 0; i < rules.length; i++) {
      if (!rules[i][0].test(t)) continue;
      for (var j = 0; j < rules[i][1].length; j++) {
        var hit = opts.filter(function (o) { return o.id === rules[i][1][j]; })[0];
        if (hit) return hit;
      }
    }
    return null;
  }

  // ---------- Design and sampling ----------
  function designAnswers(b, extra) {
    var a = {};
    a.Q1 = b.intervention || b.intent === 'experiment' ? 'yes' : 'no';
    if (a.Q1 === 'no') {
      a.Q6 = b.repeated ? 'yes' : 'no';
      if (a.Q6 === 'no') { a.Q7 = 'no'; a.Q8 = 'no'; }
    }
    Object.keys(extra || {}).forEach(function (k) { a[k] = extra[k]; });
    return a;
  }

  var CLARIFY_OPTIONS = {
    Q2: [['yes', 'Yes, randomly'], ['no', 'No, groups are fixed']],
    Q3: [['individual', 'Individuals'], ['group', 'Whole groups, such as classes']],
    Q4: [['yes', 'Yes, both in turn'], ['no', 'No, one condition each']],
    Q5: [['yes', 'Yes, every group'], ['no', 'No']],
    Q6: [['yes', 'Yes, more than once'], ['no', 'No, once']],
    Q7: [['yes', 'Yes'], ['no', 'No']],
    Q8: [['yes', 'Yes'], ['no', 'No']],
    Q9: [['yes', 'Yes, records exist'], ['no', 'No, I will collect it']]
  };

  function chooseMethod(b, reach) {
    if (!reach) return null;
    var m = reach.method;
    var strata = (b.secondary || []).filter(function (s) { return s.on && s.groupVar; })[0];
    if (m === 'listed') return strata ? { method: 'stratified', strata: strata.groupVar } : { method: 'simple_random' };
    return { method: m, strata: m === 'quota' && strata ? strata.groupVar : '' };
  }

  function practice(b, reach, method, strata) {
    var who = low(b.population.group), src = reach.source || 'the list';
    var unit = reach.clusterUnit || 'groups';
    switch (method) {
      case 'stratified': return ['Ask ' + src + ' for a list of eligible ' + who + ', with ' + low(strata) + ' for each.', 'Split the list by ' + low(strata) + '.', 'Randomly select the same share from each group.', 'Invite only those selected, with two reminders.'];
      case 'simple_random': return ['Ask ' + src + ' for a list of eligible ' + who + '.', 'Randomly select people from the whole list (a random-number column in a spreadsheet works).', 'Invite only those selected, with two reminders.'];
      case 'systematic': return ['Take ' + src + ' for the survey period.', 'Pick a random starting point, then invite every k-th patient.', 'Record how many decline.'];
      case 'cluster': return ['List all ' + unit + ' that include eligible ' + who + '.', 'Randomly pick ' + unit + ', not the ones easiest to reach.', 'Invite everyone in the picked ' + unit + '.', 'The sample size allows for people in the same ' + unit.replace(/s$/, '') + ' answering alike.'];
      case 'two_stage': return ['List all ' + unit + '.', 'Randomly select ' + unit + ', with larger ones more likely to be picked.', 'Within each, select ' + who + ' at random or systematically.', 'The sample size allows for clustering.'];
      case 'convenience': return ['Share one link in several places, not only one group.', 'Ask where each respondent heard about the survey.', 'Compare who answered with known figures for ' + who + ' (for example by gender and ' + low(b.groupVar || 'year') + ').'];
      case 'quota': return ['Set quotas' + (strata ? ' by ' + low(strata) : '') + ' to match the population.', 'Recruit until each quota is full.', 'Record how many people refused.'];
      case 'consecutive': return ['Invite every eligible patient who attends during the survey period.', 'Spread the days across the week, including evenings.', 'Record how many decline.'];
      case 'census': return ['Send the link to ' + (reach.source || 'everyone') + '.', 'Send one reminder a few days later.', 'Keep it under 5 minutes so most people finish.'];
    }
    return [];
  }

  function claimFor(method, b) {
    var who = low(b.population.group) + whereText(b);
    if (method === 'census') return 'Covers everyone who attended; the main risk is who chooses not to answer.';
    if (PROBABILITY[method]) return 'Results can be generalised to ' + who + ', within the margin of error.';
    return 'Results describe the people who answered. A larger sample makes estimates more precise but does not remove this bias.';
  }
  function needsFor(method, reach) {
    if (method === 'stratified' || method === 'simple_random' || method === 'systematic') return 'A complete list, and permission to use it';
    if (method === 'cluster' || method === 'two_stage') return 'A list of ' + (reach.clusterUnit || 'groups') + ', and their agreement';
    if (method === 'census') return 'The attendance list or a QR code';
    if (method === 'quota') return 'Known population shares for the quotas';
    return 'Only the link';
  }

  // The recommendation shown to the researcher. Every part comes from the brief, the reach choice and the rule tree.
  function recommend(b, reachId, answers) {
    var reach = reachById(b, reachId);
    var sel = TDesign.selectDesign(designAnswers(b, answers));
    var design = null, pending = null;
    if (sel.ok && sel.complete) design = sel.candidates[0];
    else if (sel.ok) {
      var qid = sel.pending[0];
      var cq = (root.TSchema || (isNode ? require('./design-schema.js') : {})).CLARIFY || [];
      var q = cq.filter(function (x) { return x.id === qid; })[0];
      pending = { id: qid, text: q ? q.text : qid, options: CLARIFY_OPTIONS[qid] || [['yes', 'Yes'], ['no', 'No']] };
    }
    if (!reach) return { design: design, pending: pending, method: null };
    var m = chooseMethod(b, reach);
    var why = [];
    if (design && design.id === 'cross_sectional') why.push(b.intent === 'associate' ? 'You are looking at how things relate at one point in time, without changing anything, so a single survey fits.' : 'You are describing things as they are at one point in time, so a single survey fits.');
    else if (design) why.push(design.reasons[0]);
    if (m.method === 'stratified') why.push('You have a list, and you want to compare by ' + low(m.strata) + ', so sampling within each group guarantees enough people in each.');
    if (m.method === 'simple_random') why.push('You have a complete list, so every eligible person can have the same chance of being invited.');
    if (m.method === 'cluster' || m.method === 'two_stage') why.push('You can reach whole ' + reach.clusterUnit + ' but not individuals, so the ' + reach.clusterUnit + ' are what you sample.');
    if (m.method === 'convenience') why.push('Without a list, you cannot give everyone a known chance of being invited.');
    if (m.method === 'quota') why.push('Without a list, quotas at least match the make-up of the population.');
    if (m.method === 'census') why.push('The group is small and listed, so invite everyone rather than a sample.');
    if (m.method === 'systematic' || m.method === 'consecutive') why.push('Patients arrive in order, so selecting them in order is practical and avoids picking by hand.');
    var caveats = [];
    if (!PROBABILITY[m.method]) caveats.push(claimFor(m.method, b));
    if (b.causal && design && design.id === 'cross_sectional') caveats.push('A single survey can show whether two things are related, not that one causes the other. Say "is associated with" in your report.');
    if (m.method === 'cluster' || m.method === 'two_stage') caveats.push('People in the same ' + (reach.clusterUnit || 'group').replace(/s$/, '') + ' answer alike, so you need more of them than with a simple random sample.');
    var alternatives = reachOptions(b).filter(function (r) { return r.id !== reach.id; }).map(function (r) {
      var am = chooseMethod(b, r);
      return { reach: r.id, label: r.label, method: am.method, name: METHOD_NAME[am.method], needs: needsFor(am.method, r), claim: PROBABILITY[am.method] ? 'Generalisable' : 'Respondents only' };
    });
    return {
      design: design, pending: pending, reach: reach, method: m.method, methodName: METHOD_NAME[m.method] + (m.strata && m.method === 'stratified' ? ' by ' + low(m.strata) : ''),
      strata: m.strata || '', probability: !!PROBABILITY[m.method], why: why, practice: practice(b, reach, m.method, m.strata),
      caveats: caveats, needs: needsFor(m.method, reach), claim: claimFor(m.method, b), alternatives: alternatives,
      clusterUnit: reach.clusterUnit || '', clusterSize: reach.clusterSize || 0, path: sel.path || []
    };
  }

  // ---------- Sample size (deterministic) ----------
  function zTwo(alpha) { return TS.normInv(1 - alpha / 2); }
  function atanh(r) { return 0.5 * Math.log((1 + r) / (1 - r)); }

  // Correlation, Fisher z: n = ((z_a + z_b) / atanh(r))^2 + 3.
  function sizeCorrelation(r, alpha, power) {
    var n = Math.pow((zTwo(alpha) + TS.normInv(power)) / atanh(r), 2) + 3;
    return Math.ceil(n);
  }
  function detectableR(n, alpha, power) {
    if (!(n > 3)) return null;
    return Math.tanh((zTwo(alpha) + TS.normInv(power)) / Math.sqrt(n - 3));
  }
  // A proportion to within +/- moe: n0 = z^2 p(1-p) / moe^2, then the finite population correction.
  function sizeProportion(moe, conf, p, N) {
    var z = zTwo(1 - conf), n0 = z * z * p * (1 - p) / (moe * moe);
    var n = N ? n0 / (1 + (n0 - 1) / N) : n0;
    return Math.ceil(n);
  }
  function marginFor(n, conf, p, N) {
    if (!(n > 0)) return null;
    var z = zTwo(1 - conf), fpc = N && N > 1 ? Math.max(0, (N - n) / (N - 1)) : 1;
    return z * Math.sqrt(p * (1 - p) / n * fpc);
  }
  // Two independent means (Student t, noncentral t) from the sample-size engine.
  function sizeTwoMeans(d, alpha, power) {
    var r = TSample.size('size_two_means', { d: d, alpha: alpha, power: power });
    return r.ok ? r : null;
  }
  function detectableD(nPerGroup, alpha, power) {
    if (!(nPerGroup >= 3)) return null;
    var lo = 0.05, hi = 3;
    var v = function (d) { var s = TSample.validateSizing('size_two_means', { d: d, alpha: alpha, power: power }); return TSample.powerAt('size_two_means', s.normalized, nPerGroup, nPerGroup); };
    if (v(hi) < power) return null;
    for (var i = 0; i < 30; i++) { var mid = (lo + hi) / 2; if (v(mid) >= power) hi = mid; else lo = mid; }
    return hi;
  }

  function sizeMode(b) {
    if (b.intent === 'feedback') return 'census';
    if (b.intent === 'associate') return 'correlation';
    if (b.intent === 'compare' || b.intent === 'experiment') return 'two_means';
    return 'proportion';
  }

  function defaultSizeInputs(b, rec) {
    return {
      mode: sizeMode(b), alpha: 0.05, power: 0.8, r: 0.2, d: 0.5, moe: 0.05, conf: 0.95, p: 0.5,
      N: b.intent === 'feedback' ? 60 : null, rr: b.intent === 'feedback' ? 0.6 : (rec && !rec.probability ? 1 : 0.4),
      icc: 0.05, m: rec && rec.clusterSize ? rec.clusterSize : 25, cap: null
    };
  }

  // Returns every number the size card shows, each with the step that produced it.
  function sizePlan(b, rec, inp) {
    var x = inp || defaultSizeInputs(b, rec);
    var steps = [], base = 0, label = '', effect = '';
    var mode = x.mode || sizeMode(b);
    if (mode === 'census') {
      var N = Math.max(2, Math.round(x.N || 60)), rr = x.rr || 0.6;
      var expect = Math.max(1, Math.round(N * rr));
      var moe = marginFor(expect, 0.95, 0.5, N);
      return { mode: mode, analysable: expect, invite: N, steps: [{ label: 'Invite everyone', value: N }, { label: 'Expected answers at ' + Math.round(rr * 100) + '% response', value: expect }],
        sentence: 'Invite all ' + N + '. At ' + Math.round(rr * 100) + '% response you would hear from about ' + expect + ', enough to report percentages within about ±' + Math.round(moe * 100) + ' points.', moe: moe };
    }
    if (mode === 'correlation') {
      base = sizeCorrelation(x.r, x.alpha, x.power); label = 'To detect a correlation of ' + x.r + ' or stronger';
      effect = 'r = ' + x.r;
    } else if (mode === 'two_means') {
      var t = sizeTwoMeans(x.d, x.alpha, x.power);
      base = t ? t.total : 0; label = 'To detect a difference of d = ' + x.d + ' between two groups (' + (t ? t.groups[0] : '?') + ' each)';
      effect = 'd = ' + x.d;
    } else {
      base = sizeProportion(x.moe, x.conf, x.p, x.N || null); label = 'To estimate a percentage within ±' + Math.round(x.moe * 100) + ' points' + (x.N ? ' (population ' + x.N + ')' : '');
      effect = '±' + Math.round(x.moe * 100) + ' points';
    }
    steps.push({ label: label, value: base });
    var n = base;
    if (rec && (rec.method === 'cluster' || rec.method === 'two_stage')) {
      var deff = 1 + (Math.max(1, x.m) - 1) * x.icc;
      n = Math.ceil(n * deff);
      steps.push({ label: 'Allow for clustering: about ' + x.m + ' per ' + (rec.clusterUnit || 'group').replace(/s$/, '') + ', ICC ' + x.icc + ' (assumed), design effect ' + deff.toFixed(2), value: n, assumption: true });
    }
    var invite = x.rr && x.rr < 1 ? Math.ceil(n / x.rr) : n;
    if (x.rr && x.rr < 1) steps.push({ label: 'Invitations at ' + Math.round(x.rr * 100) + '% expected response', value: invite, assumption: true });
    var out = { mode: mode, analysable: n, invite: invite, steps: steps, effect: effect };
    if (mode === 'correlation') out.sentence = 'With ' + n + ' complete responses you have an ' + Math.round(x.power * 100) + '% chance of detecting a correlation of ' + x.r + ' or stronger, if it exists.';
    else if (mode === 'two_means') out.sentence = 'With ' + n + ' complete responses you have an ' + Math.round(x.power * 100) + '% chance of detecting a difference of ' + x.d + ' standard deviations between two groups.';
    else out.sentence = 'With ' + n + ' complete responses, a percentage you report will be within about ±' + Math.round(x.moe * 100) + ' points of the true value, 95 times in 100.';
    if (x.cap) {
      var reach = Math.round(x.cap);
      var analysableCap = rec && (rec.method === 'cluster' || rec.method === 'two_stage') ? Math.floor(reach / (1 + (Math.max(1, x.m) - 1) * x.icc)) : reach;
      if (mode === 'correlation') { var rr2 = detectableR(analysableCap, x.alpha, x.power); out.restricted = rr2 ? 'With ' + reach + ' responses you could detect correlations of about ' + rr2.toFixed(2) + ' or stronger.' : 'Fewer than 4 responses cannot test a correlation.'; }
      else if (mode === 'two_means') { var dd = detectableD(Math.floor(analysableCap / 2), x.alpha, x.power); out.restricted = dd ? 'With ' + reach + ' responses (' + Math.floor(analysableCap / 2) + ' per group) you could detect differences of about d = ' + dd.toFixed(2) + ' or larger.' : 'That is too few to compare two groups.'; }
      else { var mm = marginFor(analysableCap, x.conf, x.p, x.N); out.restricted = mm ? 'With ' + reach + ' responses, percentages would be within about ±' + (mm * 100).toFixed(1) + ' points.' : ''; }
    }
    if (rec && !rec.probability) out.bias = 'These numbers assume the people who answer are like those who do not. With a ' + low(METHOD_NAME[rec.method]) + ' that is not guaranteed, and more responses do not fix it.';
    return out;
  }

  // ---------- What the survey can show ----------
  function outputs(b, rec, constructs) {
    var who = low(b.population.group), out = [];
    var gv = (b.secondary || []).filter(function (s) { return s.on && s.groupVar; })[0];
    var extras = (b.extras || []).filter(function (e) { return e.on; }).map(function (e) { return e.name; });
    if (b.intent === 'feedback') {
      out.push({ title: 'How satisfied ' + who + ' were overall', chart: 'bars', method: 'Percentages for each answer, with the share satisfied or very satisfied.', module: 'describe', vars: ['Overall satisfaction'] });
      out.push({ title: 'What to keep and what to change', chart: 'themes', method: 'Open comments grouped into themes by hand.', module: 'describe', vars: ['Comments'] });
      return out;
    }
    if (b.intent === 'associate') {
      out.push({ title: 'How ' + low(b.exposure || 'the main behaviour') + ' varies among ' + who, chart: 'dist', method: 'Frequencies, median and range.', module: 'describe', vars: [b.exposure] });
      out.push({ title: 'Whether ' + low(b.exposure || 'it') + ' is associated with ' + low(b.outcome), chart: 'scatter', method: 'Spearman correlation' + (extras.length ? ', then linear regression adjusting for ' + extras.map(low).join(' and ') : '') + '.', module: extras.length ? 'linear_regression' : 'correlate', vars: [b.exposure, b.outcome].concat(extras) });
    } else if (b.intent === 'compare' || b.intent === 'experiment') {
      out.push({ title: 'Whether ' + low(b.outcome || 'the outcome') + ' differs ' + (b.compareGroups ? 'between ' + low(b.compareGroups) : 'between the groups'), chart: 'groups', method: 'Compare two groups: t test, or Mann-Whitney when the data are skewed. Report the difference with a 95% confidence interval.', module: 'compare_two', vars: [b.outcome] });
    } else if (b.intent === 'measure') {
      var ins = INSTRUMENTS[b.construct];
      out.push({ title: 'How common ' + low(ins ? ins.construct : b.topic) + ' is among ' + who, chart: 'dist', method: ins ? 'Score distribution and the share above the published cut-off, with a 95% confidence interval.' : 'Score distribution, with a 95% confidence interval.', module: 'describe', vars: [ins ? b.construct + ' score' : b.topic] });
      out.push({ title: 'Whether the scale holds together in this sample', chart: 'none', method: 'Cronbach\'s alpha.', module: 'reliability', vars: [b.construct || b.topic] });
    } else {
      out.push({ title: cap(b.topic) + ' among ' + who, chart: 'bars', method: 'Percentages with 95% confidence intervals.', module: 'describe', vars: [b.topic] });
    }
    if (gv && b.goal !== 'prevalence') out.push({ title: 'Whether patterns differ by ' + low(gv.groupVar), chart: 'groups', method: 'Compare three or more groups: ANOVA or Kruskal-Wallis, with adjusted follow-up tests.', module: 'compare_groups', vars: [gv.groupVar] });
    return out;
  }

  // Variables the plan needs, before the questions exist. Shown in the preview.
  function variables(b) {
    var v = [];
    var ins = INSTRUMENTS[b.construct];
    if (b.exposure) v.push({ name: b.exposure, role: 'Main factor', how: 'Direct question' });
    if (b.outcome) v.push({ name: b.outcome, role: 'Outcome', how: ins && ins.construct === b.outcome ? b.construct + ' (' + ins.items + ' items)' : /gpa|grade/i.test(b.outcome) ? 'Self-reported, in bands' : 'Direct question' });
    if (!b.exposure && !b.outcome && b.topic) v.push({ name: b.topic, role: 'Main topic', how: ins ? b.construct + ' (' + ins.items + ' items)' : 'Direct questions' });
    (b.extras || []).filter(function (e) { return e.on; }).forEach(function (e) { v.push({ name: e.name, role: 'Accounted for', how: 'Direct question' }); });
    (b.secondary || []).filter(function (s) { return s.on && s.groupVar; }).forEach(function (s) { v.push({ name: s.groupVar, role: 'Grouping', how: 'Single choice' }); });
    return v;
  }

  // Items of a free instrument, as Tahleel questions (single choice with the published options).
  function instrumentConstruct(key) {
    var ins = INSTRUMENTS[key];
    if (!ins || !ins.list) return null;
    return { name: ins.construct + ' (' + key + ')', description: ins.stem + ' Published scale; keep the wording and options.', instrument: key, locked: true,
      questions: ins.list.map(function (t) { return { text: t, responseType: 'single', options: ins.options.slice() }; }) };
  }

  // ---------- Fields used elsewhere (flags, exports, data dictionary) ----------
  function fields(b, rec, size) {
    var p = b.population;
    var sz = size && size.analysable ? size.analysable : 0;
    var studyType = rec && rec.design ? rec.design.name : 'Cross-sectional survey';
    return {
      population: [
        { id: 'who', stage: 'population', sub: 'who', label: 'Group', type: 'text', value: p.group },
        { id: 'inst', stage: 'population', sub: 'where', label: 'Setting', type: 'text', value: p.setting || '' },
        { id: 'region', stage: 'population', sub: 'where', label: 'Place', type: 'text', value: p.place || '' },
        { id: 'include', stage: 'population', sub: 'eligibility', label: 'Include', type: 'chips', options: b.include.slice(), value: b.include.slice() },
        { id: 'exclude', stage: 'population', sub: 'eligibility', label: 'Exclude', type: 'chips', options: b.exclude.slice(), value: b.exclude.slice() },
        { id: 'size', stage: 'population', sub: 'size', label: 'Completed responses needed', type: 'number', min: 1, max: 100000, value: sz || 0 }
      ],
      design: [
        { id: 'studyType', stage: 'design', sub: 'type', label: 'Study type', type: 'text', value: studyType },
        { id: 'method', stage: 'design', sub: 'method', label: 'Method', type: 'text', value: rec && rec.method ? METHOD_FIELD[rec.method] : '' },
        { id: 'refine', stage: 'design', sub: 'method', label: 'Detail', type: 'text', value: rec ? (rec.strata ? 'By ' + low(rec.strata) : rec.clusterUnit ? 'By ' + rec.clusterUnit : rec.reach ? rec.reach.label : '') : '' }
      ]
    };
  }

  function summaryLine(b) {
    var p = b.population;
    return p.group + whereText(b);
  }

  var API = {
    INTENTS: INTENTS, KINDS: KINDS, ASK_IDS: ASK_IDS, INSTRUMENTS: INSTRUMENTS, METHOD_NAME: METHOD_NAME, REACH: REACH,
    inferBrief: inferBrief, mergeBrief: mergeBrief, answer: answer, statementFor: statementFor, asksFor: asksFor,
    reachOptions: reachOptions, reachById: reachById, matchReach: matchReach,
    recommend: recommend, designAnswers: designAnswers,
    sizeCorrelation: sizeCorrelation, detectableR: detectableR, sizeProportion: sizeProportion, marginFor: marginFor,
    sizeTwoMeans: sizeTwoMeans, detectableD: detectableD, sizeMode: sizeMode, defaultSizeInputs: defaultSizeInputs, sizePlan: sizePlan,
    outputs: outputs, variables: variables, instrumentConstruct: instrumentConstruct, fields: fields, summaryLine: summaryLine,
    whereText: whereText, low: low, cap: cap, plural: plural
  };
  if (isNode) module.exports = API;
  else root.TR = API;
})(this);
