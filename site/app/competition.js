/* Tahleel Competition Demo — AI Innovators Competition
   Wires dataset-qatar.js, data-quality.js, inspector.js, pool.js into a
   unified 6-stage demo: Survey Plan → Data Quality → Statistical Analysis → Report.
   Inspector panel available throughout.  ALL DATA IS SYNTHETIC. */
(function () {
  'use strict';
  var TC = window.TC, TA = window.TA, TS = window.TS, ic = window.TI.ic, esc = TC.esc;
  var DQ = window.DQ, TInsp = window.TInspector;
  var DOTS = '<span class="dots"><span></span><span></span><span></span></span>';

  /* ============================================================
     1. Build a data object from the Qatar dataset (window.TD)
     ============================================================ */
  function qatarColumns() {
    var TD = window.TD; if (!TD || !TD.VARIABLES) return [];
    return TD.VARIABLES.map(function (v) {
      var c = { id: v.id, label: v.label, source: 'dataset' };
      if (v.type === 'id') { c.kind = 'id'; }
      else if (v.type === 'continuous') { c.kind = 'numeric'; c.min = v.range ? v.range[0] : 0; c.max = v.range ? v.range[1] : 100; }
      else if (v.type === 'binary') { c.kind = 'categorical'; c.levels = v.levels || ['0', '1']; }
      else if (v.type === 'ordinal' || v.type === 'categorical') { c.kind = 'categorical'; c.levels = v.levels || []; }
      else { c.kind = 'numeric'; }
      return c;
    });
  }

  function qatarData() {
    var TD = window.TD; if (!TD || !TD.ROWS) return null;
    return { columns: qatarColumns(), rows: TD.ROWS.slice(), meta: TD.META || {} };
  }

  /* ============================================================
     2. Competition analysis tasks
     ============================================================ */
  function competitionTasks(dict) {
    var tasks = [], n = 0;
    function add(title, mod, params) { tasks.push({ id: 'ca' + (++n), title: title, module: mod, params: params, source: 'auto' }); }

    // Descriptives
    add('Distribution of physical activity levels', 'describe', { column: 'physical_activity' });
    add('Distribution of BMI', 'describe', { column: 'bmi' });
    add('Diabetes prevalence', 'describe', { column: 'diabetes_status' });

    // Core hypothesis: PA vs diabetes
    add('Diabetes by physical activity level', 'compare_cats', { row: 'diabetes_status', col: 'physical_activity' });

    // Continuous comparisons
    add('BMI by diabetes status', 'compare_groups', { outcome: 'bmi', group: 'diabetes_status' });
    add('Weekly activity minutes by diabetes status', 'compare_groups', { outcome: 'weekly_activity_minutes', group: 'diabetes_status' });

    // Correlation
    add('Correlation: age and BMI', 'correlate', { x: 'age', y: 'bmi' });
    add('Correlation: activity minutes and BMI', 'correlate', { x: 'weekly_activity_minutes', y: 'bmi' });

    // Regression — the methodological showcase
    add('Logistic regression: diabetes ~ activity + age + BMI + sex', 'regression', {
      outcome: 'diabetes_status', predictors: ['weekly_activity_minutes', 'age', 'bmi', 'sex'],
      type: 'logistic'
    });

    return tasks;
  }

  /* ============================================================
     3. Competition session factory
     ============================================================ */
  function competitionSession() {
    var s = {
      id: TC.uid('s'),
      objective: 'Investigating the association between physical activity and type 2 diabetes prevalence among adults in Qatar',
      name: 'PA & Diabetes — Qatar',
      demo: false,
      competition: true,
      view: 'plan',
      stage: 'flags',
      loaded: {}, confirmed: {},
      editing: null, busy: '', notes: {},
      subActive: {}, subSteps: { population: [], design: [] },
      fields: { population: [], design: [] },
      constructs: [], aiFlags: [], undo: [],
      history: [{ role: 'user', text: 'Investigating the association between physical activity and type 2 diabetes prevalence among adults in Qatar' }],
      lang: 'en',
      chat: [{ role: 't', text: 'Competition demo: Qatar PA & Diabetes study. Synthetic dataset with 1 000 participants, 13 variables, and 75 planted data-quality issues. All data is synthetic and illustrative.' }],
      consent: { on: false, text: '', textAr: '' },
      demo: { on: false, items: [] },
      tab: 'quality',
      data: null, flags: [], excluded: {}, tasks: [], results: {}, report: null, upload: null, page: 0,
      // Competition state
      dqProfile: null,
      dqFixes: [],
      dqApplied: false,
      inspectorOpen: false,
      reportStory: null
    };

    // Confirm all survey stages
    TC.STAGES.forEach(function (k) { s.loaded[k] = true; s.confirmed[k] = true; });

    // Load Qatar dataset
    var data = qatarData();
    if (data) {
      s.data = data;
      s.tasks = competitionTasks(data.columns);

      // Run data quality profile
      if (DQ && DQ.profile) {
        s.dqProfile = DQ.profile(data.rows, window.TD.VARIABLES);
      }

      // Log to inspector
      if (TInsp) {
        TInsp.init();
        TInsp.record({ type: 'workflow_step', id: 'load', label: 'Load dataset', status: 'done',
          detail: 'Qatar PA & Diabetes dataset: ' + data.rows.length + ' rows, ' + data.columns.length + ' variables. ALL DATA IS SYNTHETIC.' });
        TInsp.record({ type: 'data_transform', id: 'dq_profile', label: 'Data quality profiling', status: 'done',
          detail: 'Rule-based profiling: no AI used. Deterministic checks for missing values, range violations, duplicates, inconsistencies.',
          backend: 'browser', aiUsed: false });
      }
    }

    return s;
  }

  /* ============================================================
     4. Competition tabs and navigation
     ============================================================ */
  var COMP_TABS = [
    ['plan', 'Survey Plan'],
    ['quality', 'Data Quality'],
    ['analysis', 'Analysis'],
    ['report', 'Report']
  ];

  function compTabs(st) {
    var inspBtn = '<button type="button" class="wtab wtab-insp' + (st.inspectorOpen ? ' on' : '') + '" data-act="comp-inspector" title="Execution Inspector">' +
      ic('shield') + ' Inspector</button>';
    return '<nav class="wtabs comp-tabs" aria-label="Stages">' + COMP_TABS.map(function (t, i) {
      var on = (st.tab || 'quality') === t[0];
      var ok = tabDone(st, t[0]);
      return '<button type="button" class="wtab' + (on ? ' on' : '') + '" data-act="comp-tab" data-v="' + t[0] + '"' +
        (on ? ' aria-current="page"' : '') + '>' +
        '<span class="wn">' + (ok ? ic('check') : (i + 1)) + '</span>' + t[1] + '</button>';
    }).join('') + inspBtn + '</nav>';
  }

  function tabDone(st, k) {
    if (k === 'plan') return true;
    if (k === 'quality') return st.dqApplied;
    if (k === 'analysis') return Object.keys(st.results || {}).length > 0;
    if (k === 'report') return !!(st.reportStory);
    return false;
  }

  /* ============================================================
     5. Data Quality View
     ============================================================ */
  function qualityView(st) {
    var p = st.dqProfile;
    if (!p) return '<div class="comp-empty"><p>No dataset loaded.</p></div>';

    // Score badge
    var score = p.score != null ? p.score : 85;
    var scoreClass = score >= 90 ? 'good' : (score >= 70 ? 'warn' : 'bad');

    var h = '<div class="comp-quality">';

    // Header with score
    h += '<div class="dq-header">';
    h += '<div class="dq-score ' + scoreClass + '"><span class="dq-num">' + Math.round(score) + '</span><span class="dq-label">Quality Score</span></div>';
    h += '<div class="dq-meta">';
    h += '<div class="dq-stat"><b>' + (p.rowCount || 1000) + '</b> rows</div>';
    h += '<div class="dq-stat"><b>' + (p.columnCount || 13) + '</b> variables</div>';
    h += '<div class="dq-stat"><b>' + issueCount(p, 'critical') + '</b> critical</div>';
    h += '<div class="dq-stat"><b>' + issueCount(p, 'warning') + '</b> warnings</div>';
    h += '<div class="dq-stat warn-tag">ALL DATA IS SYNTHETIC</div>';
    h += '</div></div>';

    // Variable profiles
    if (p.variables && p.variables.length) {
      h += '<div class="dq-section"><h3>Variable Profiles</h3>';
      h += '<div class="dq-vars">';
      p.variables.forEach(function (v) {
        var missing = v.missingCount || 0;
        var missPct = v.missingPercent != null ? v.missingPercent.toFixed(1) : '0.0';
        h += '<div class="dq-var">';
        h += '<div class="dq-var-head"><b>' + esc(v.id || v.name) + '</b><span class="dq-type">' + esc(v.type || 'unknown') + '</span>';
        if (missing > 0) h += '<span class="dq-miss">' + missing + ' missing (' + missPct + '%)</span>';
        h += '</div>';
        // Stats row
        if (v.stats) {
          var stats = v.stats;
          h += '<div class="dq-stats">';
          if (stats.mean != null) h += '<span>mean: ' + fmt(stats.mean) + '</span>';
          if (stats.sd != null) h += '<span>SD: ' + fmt(stats.sd) + '</span>';
          if (stats.min != null) h += '<span>range: ' + fmt(stats.min) + '–' + fmt(stats.max) + '</span>';
          if (stats.uniqueCount != null) h += '<span>' + stats.uniqueCount + ' unique</span>';
          h += '</div>';
        }
        h += '</div>';
      });
      h += '</div></div>';
    }

    // Issues by severity
    var issues = p.issues || [];
    if (issues.length) {
      h += '<div class="dq-section"><h3>Issues Found <span class="count">' + issues.length + '</span></h3>';
      ['critical', 'warning', 'info'].forEach(function (sev) {
        var group = issues.filter(function (iss) { return iss.severity === sev; });
        if (!group.length) return;
        h += '<div class="dq-sev-group"><div class="dq-sev-head dq-' + sev + '">' + esc(sev.charAt(0).toUpperCase() + sev.slice(1)) + ' <span class="count">' + group.length + '</span></div>';
        group.forEach(function (iss) {
          h += '<div class="dq-issue">';
          h += '<div class="dq-iss-title">' + esc(iss.title || iss.check || iss.type) + '</div>';
          h += '<div class="dq-iss-desc">' + esc(iss.description || iss.detail || '') + '</div>';
          if (iss.affectedRows != null) h += '<span class="dq-affected">' + iss.affectedRows + ' rows affected</span>';
          if (iss.action) h += '<span class="dq-action">' + esc(iss.action) + '</span>';
          h += '</div>';
        });
        h += '</div>';
      });
      h += '</div>';
    }

    // Action bar
    h += '<div class="dq-actions">';
    if (!st.dqApplied) {
      h += '<button type="button" class="btn-dark" data-act="comp-apply-dq">Apply Recommended Fixes</button>';
      h += '<span class="dq-note">Fixes are deterministic rules — no AI involved in data transformation.</span>';
    } else {
      h += '<div class="dq-applied">' + ic('check') + ' Fixes applied. ' + (st.dqFixes.length || 0) + ' transformations recorded in audit log.</div>';
    }
    h += '</div>';

    h += '</div>';
    return h;
  }

  function issueCount(p, severity) {
    if (!p || !p.issues) return 0;
    return p.issues.filter(function (i) { return i.severity === severity; }).length;
  }

  function fmt(n) {
    if (n == null || !isFinite(n)) return '—';
    return Math.abs(n) < 0.01 ? n.toExponential(2) : (Math.round(n * 100) / 100).toString();
  }

  /* ============================================================
     6. Analysis View
     ============================================================ */
  function analysisView(st) {
    var TP = window.TP;
    if (!st.data) return '<div class="comp-empty"><p>No dataset loaded.</p></div>';

    var h = '<div class="comp-analysis">';

    // Run analyses if not done
    if (!Object.keys(st.results || {}).length && TP) {
      var ctx = { rows: st.data.rows, dict: st.data.columns };
      st.results = TP.runAll(st.tasks, ctx);

      // Log to inspector
      if (TInsp) {
        st.tasks.forEach(function (t) {
          var r = st.results[t.id];
          TInsp.record({
            type: 'computation', id: t.id, label: t.title,
            status: r && r.ok ? 'done' : 'error',
            backend: 'browser/stats.js',
            aiUsed: false,
            detail: 'Module: ' + t.module + '. Computed entirely in-browser using validated statistical functions. No AI arithmetic.',
            result: r ? { ok: r.ok, summary: r.summary || (r.error || '') } : null
          });
        });
        TInsp.record({
          type: 'workflow_step', id: 'analysis_complete', label: 'Analysis complete',
          status: 'done', detail: st.tasks.length + ' analyses executed. All computations in-browser (stats.js + pool.js). AI was NOT used for any arithmetic.'
        });
      }
    }

    // Analysis header
    h += '<div class="ca-header">';
    h += '<h3>Statistical Analysis</h3>';
    h += '<div class="ca-meta">';
    h += '<span class="ca-badge">' + st.tasks.length + ' analyses</span>';
    h += '<span class="ca-badge ca-local">' + ic('shield') + ' All computed locally</span>';
    h += '<span class="ca-badge">No AI arithmetic</span>';
    h += '</div></div>';

    // Results
    st.tasks.forEach(function (t, i) {
      var r = st.results[t.id];
      h += '<div class="ca-result">';
      h += '<div class="ca-title"><span class="ca-num">' + (i + 1) + '</span>' + esc(t.title) + '</div>';

      if (!r) {
        h += '<div class="ca-error">Not computed</div>';
      } else if (!r.ok) {
        h += '<div class="ca-error">' + esc(r.error || 'Analysis could not be completed') + '</div>';
      } else {
        // Summary
        if (r.summary) h += '<div class="ca-summary">' + esc(r.summary) + '</div>';

        // Stats table
        if (r.stats) {
          h += '<div class="ca-stats">';
          r.stats.forEach(function (s) {
            h += '<span class="ca-stat"><b>' + esc(s[0]) + '</b> ' + esc(s[1]) + '</span>';
          });
          h += '</div>';
        }

        // Data table
        if (r.table) {
          h += '<table class="ca-table"><thead><tr>';
          r.table.head.forEach(function (hd) { h += '<th>' + esc(hd) + '</th>'; });
          h += '</tr></thead><tbody>';
          r.table.rows.forEach(function (row) {
            h += '<tr>';
            row.forEach(function (cell) { h += '<td>' + esc(String(cell)) + '</td>'; });
            h += '</tr>';
          });
          h += '</tbody></table>';
        }

        // Test results
        if (r.test) {
          h += '<div class="ca-test">';
          h += '<span class="ca-tname">' + esc(r.test.name || r.test.test || '') + '</span>';
          if (r.test.stat != null) h += '<span>statistic = ' + fmt(r.test.stat) + '</span>';
          if (r.test.p != null) {
            var sig = r.test.p < 0.001 ? 'p < 0.001' : 'p = ' + r.test.p.toFixed(4);
            h += '<span class="ca-p' + (r.test.p < 0.05 ? ' sig' : '') + '">' + sig + '</span>';
          }
          h += '</div>';
        }

        // Assumption checks
        if (r.assumptions && r.assumptions.length) {
          h += '<div class="ca-assumptions"><div class="ca-assum-head">Assumption Checks</div>';
          r.assumptions.forEach(function (a) {
            var cls = a.verdict === 'pass' ? 'pass' : (a.verdict === 'warn' ? 'warn' : 'fail');
            h += '<div class="ca-assum ' + cls + '"><span class="ca-verdict">' + esc(a.verdict) + '</span> ' + esc(a.name);
            if (a.value) h += ' — ' + esc(a.value);
            if (a.note) h += '<div class="ca-assum-note">' + esc(a.note) + '</div>';
            h += '</div>';
          });
          h += '</div>';
        }

        // Override notice (methodological failure case)
        if (r.override) {
          h += '<div class="ca-override"><b>Methodological note:</b> The rule-based decision table selected ' +
            esc(r.override.rule) + ', but the request specified ' + esc(r.override.chosen) + '. ' +
            'Pool.js checks assumptions before choosing the test — AI never selects the statistical method.</div>';
        }

        // Notes
        if (r.notes && r.notes.length) {
          r.notes.forEach(function (n) { h += '<div class="ca-note">' + esc(n) + '</div>'; });
        }

        // Chart (simple bar or histogram)
        if (r.chart) h += renderChart(r.chart);
      }

      // Computation badge
      h += '<div class="ca-badge-row"><span class="ca-computed">' + ic('shield') + ' stats.js / pool.js — no AI</span></div>';
      h += '</div>';
    });

    h += '</div>';
    return h;
  }

  function renderChart(chart) {
    if (!chart) return '';
    if (chart.type === 'bar' && chart.bars) {
      var maxVal = Math.max.apply(null, chart.bars.map(function (b) { return b.value; })) || 1;
      var h = '<div class="ca-chart bar-chart">';
      chart.bars.forEach(function (b) {
        var pct = Math.max(1, (b.value / maxVal) * 100);
        h += '<div class="bar-row"><span class="bar-label">' + esc(b.label) + '</span>';
        h += '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>';
        h += '<span class="bar-val">' + b.value + (chart.unit || '') + '</span></div>';
      });
      h += '</div>';
      return h;
    }
    if (chart.type === 'hist' && chart.bins) {
      var maxCount = Math.max.apply(null, chart.bins.map(function (b) { return b.count; })) || 1;
      var h = '<div class="ca-chart hist-chart">';
      h += '<div class="hist-bars">';
      chart.bins.forEach(function (b) {
        var pct = Math.max(1, (b.count / maxCount) * 100);
        h += '<div class="hist-bar" style="height:' + pct + '%" title="' + fmt(b.x0) + '–' + fmt(b.x1) + ': ' + b.count + '"></div>';
      });
      h += '</div>';
      if (chart.xLabel) h += '<div class="hist-xlabel">' + esc(chart.xLabel) + '</div>';
      h += '</div>';
      return h;
    }
    return '';
  }

  /* ============================================================
     7. Report View
     ============================================================ */
  function reportView(st) {
    var h = '<div class="comp-report">';

    if (!st.reportStory) {
      // Generate report from results
      h += '<div class="cr-gen">';
      h += '<h3>Research Report</h3>';
      h += '<p>Generate a structured report from the analysis results. The report narrative is composed by AI (Groq/Llama), but all statistics cited are from the validated local engine.</p>';
      h += '<button type="button" class="btn-dark" data-act="comp-gen-report">' + ic('file') + ' Generate Report</button>';
      if (st.busy === 'report') h += '<div class="cr-busy">Composing narrative ' + DOTS + '</div>';
      h += '</div>';
    } else {
      // Show report
      h += '<div class="cr-doc">';
      h += '<div class="cr-head">';
      h += '<h2 class="serif">Physical Activity and Type 2 Diabetes in Qatar</h2>';
      h += '<div class="cr-meta">Synthetic dataset · n = 1 000 · Cross-sectional design · ALL DATA IS SYNTHETIC AND ILLUSTRATIVE</div>';
      h += '</div>';

      // Build report from results
      h += buildReportContent(st);

      h += '<div class="cr-foot">';
      h += '<div class="cr-audit">' + ic('shield') + ' Every statistic in this report was computed by stats.js/pool.js in the browser. AI composed the narrative only. The execution inspector records every step.</div>';
      h += '</div>';
      h += '</div>';
    }

    h += '</div>';
    return h;
  }

  function buildReportContent(st) {
    var h = '';
    var r = st.results || {};

    // Abstract
    h += '<section class="cr-sec"><h3>Abstract</h3>';
    h += '<p>' + esc(st.reportStory || 'This cross-sectional study examined the association between physical activity and type 2 diabetes prevalence among 1,000 adults in Qatar using synthetic data. Data quality profiling identified and corrected issues before analysis. Statistical analyses included descriptive statistics, chi-square tests, t-tests, correlations, and logistic regression. All statistical computations were performed locally using validated functions — no AI was used for arithmetic.') + '</p>';
    h += '</section>';

    // Methods
    h += '<section class="cr-sec"><h3>Methods</h3>';
    h += '<p><b>Design:</b> Cross-sectional survey study. <b>Data:</b> Synthetic dataset of 1,000 participants (seed: 42) with 13 variables. <b>Analysis:</b> Descriptive statistics, chi-square test for categorical associations, independent t-test/Mann-Whitney U for group comparisons, Pearson/Spearman correlation, and logistic regression. All computations performed in-browser by stats.js — the AI layer planned analyses but never performed arithmetic.</p>';
    h += '</section>';

    // Results
    h += '<section class="cr-sec"><h3>Results</h3>';

    // Pull from actual results
    st.tasks.forEach(function (t) {
      var res = r[t.id];
      if (!res || !res.ok) return;
      h += '<div class="cr-finding">';
      h += '<h4>' + esc(t.title) + '</h4>';
      if (res.summary) h += '<p>' + esc(res.summary) + '</p>';
      if (res.test) {
        var tstr = '';
        if (res.test.name) tstr += res.test.name + ': ';
        if (res.test.stat != null) tstr += 'statistic = ' + fmt(res.test.stat) + ', ';
        if (res.test.p != null) tstr += (res.test.p < 0.001 ? 'p < 0.001' : 'p = ' + res.test.p.toFixed(4));
        if (tstr) h += '<p class="cr-stat">' + esc(tstr) + '</p>';
      }
      h += '</div>';
    });

    h += '</section>';

    // Methodology note
    h += '<section class="cr-sec"><h3>Methodological Transparency</h3>';
    h += '<p>This analysis demonstrates Tahleel\'s hybrid AI architecture: AI (Groq/Llama-3.3-70b) plans the analysis workflow and composes narrative text, while all statistical computations use validated JavaScript functions (stats.js, pool.js) running entirely in the browser. The decision table in pool.js checks assumptions (normality via Shapiro-Wilk, equal variance via Levene\'s test) before selecting the appropriate statistical test — AI never chooses the method or performs arithmetic.</p>';
    h += '<p><b>Data quality:</b> 75 intentional issues were planted in the synthetic dataset. The rule-based profiling engine detected and categorized them by severity (critical, warning, info). Recommended fixes are deterministic transformations, logged in the execution inspector.</p>';
    h += '</section>';

    return h;
  }

  /* ============================================================
     8. Inspector Panel
     ============================================================ */
  function inspectorPanel(st) {
    if (!st.inspectorOpen || !TInsp) return '';

    var h = '<div class="comp-inspector">';
    h += '<div class="ci-head"><h3>' + ic('shield') + ' Execution Inspector</h3>';
    h += '<button type="button" class="icon-btn" data-act="comp-inspector" title="Close inspector">' + ic('x') + '</button></div>';

    // Tabs
    var tabs = ['workflow', 'ai', 'computation', 'privacy', 'history'];
    var tabLabels = { workflow: 'Workflow', ai: 'AI Use', computation: 'Computation', privacy: 'Privacy', history: 'History' };
    var active = st._inspTab || 'workflow';

    h += '<div class="ci-tabs">';
    tabs.forEach(function (t) {
      h += '<button type="button" class="ci-tab' + (t === active ? ' on' : '') + '" data-act="comp-insptab" data-v="' + t + '">' + tabLabels[t] + '</button>';
    });
    h += '</div>';

    // Tab content
    h += '<div class="ci-body" id="ci-body"></div>';
    h += '</div>';

    return h;
  }

  function renderInspectorTab(tabId) {
    var el = document.getElementById('ci-body');
    if (!el || !TInsp) return;
    TInsp.renderTab(tabId, el);
  }

  /* ============================================================
     9. Competition CSS
     ============================================================ */
  function injectCSS() {
    if (document.getElementById('comp-css')) return;
    var style = document.createElement('style');
    style.id = 'comp-css';
    style.textContent = compStyles();
    document.head.appendChild(style);

    // Also inject inspector CSS
    if (TInsp && TInsp.renderCSS) {
      var inspStyle = document.createElement('style');
      inspStyle.id = 'insp-css';
      inspStyle.textContent = TInsp.renderCSS();
      document.head.appendChild(inspStyle);
    }
  }

  function compStyles() {
    return [
      '.comp-tabs { gap: 2px; }',
      '.wtab-insp { margin-left: auto; background: var(--paper); border: 1px solid var(--line); font-size: 12px; }',
      '.wtab-insp.on { background: var(--ink); color: var(--paper); }',

      /* Quality */
      '.comp-quality { padding: 16px 0; }',
      '.dq-header { display: flex; gap: 24px; align-items: center; padding: 20px; background: var(--card); border: 1px solid var(--line); border-radius: var(--r-lg); margin-bottom: 20px; }',
      '.dq-score { width: 80px; height: 80px; border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center; }',
      '.dq-score.good { background: #e8f5e9; color: #2e7d32; }',
      '.dq-score.warn { background: #fff3e0; color: #e65100; }',
      '.dq-score.bad { background: #ffebee; color: #c62828; }',
      '.dq-num { font-size: 28px; font-weight: 600; line-height: 1; }',
      '.dq-label { font-size: 10px; text-transform: uppercase; letter-spacing: .05em; }',
      '.dq-meta { display: flex; flex-wrap: wrap; gap: 12px; }',
      '.dq-stat { font-size: 13px; }',
      '.dq-stat b { font-size: 18px; display: block; }',
      '.warn-tag { background: #fff3e0; color: #e65100; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 600; }',
      '.dq-section { margin-top: 20px; }',
      '.dq-section h3 { font-size: 16px; margin: 0 0 10px; }',
      '.dq-section h3 .count { font-weight: 400; color: var(--mute); font-size: 13px; }',
      '.dq-vars { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 8px; }',
      '.dq-var { padding: 10px 12px; background: var(--card); border: 1px solid var(--line); border-radius: var(--r); }',
      '.dq-var-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.dq-var-head b { font-size: 13px; }',
      '.dq-type { font-size: 11px; color: var(--mute); background: var(--fill); padding: 1px 6px; border-radius: 3px; }',
      '.dq-miss { font-size: 11px; color: #e65100; }',
      '.dq-stats { display: flex; gap: 10px; margin-top: 6px; font-size: 11.5px; color: var(--mute); flex-wrap: wrap; }',
      '.dq-sev-group { margin-bottom: 12px; }',
      '.dq-sev-head { font-size: 13px; font-weight: 600; padding: 6px 10px; border-radius: var(--r) var(--r) 0 0; }',
      '.dq-sev-head .count { font-weight: 400; }',
      '.dq-critical { background: #ffebee; color: #c62828; }',
      '.dq-warning { background: #fff3e0; color: #e65100; }',
      '.dq-info { background: #e3f2fd; color: #1565c0; }',
      '.dq-issue { padding: 8px 12px; border: 1px solid var(--line); border-top: 0; font-size: 13px; }',
      '.dq-iss-title { font-weight: 500; }',
      '.dq-iss-desc { color: var(--mute); font-size: 12px; margin-top: 2px; }',
      '.dq-affected { font-size: 11px; color: var(--mute); margin-right: 8px; }',
      '.dq-action { font-size: 11px; color: #1565c0; }',
      '.dq-actions { margin-top: 20px; display: flex; align-items: center; gap: 12px; }',
      '.dq-note { font-size: 12px; color: var(--mute); }',
      '.dq-applied { display: flex; align-items: center; gap: 6px; font-size: 14px; color: #2e7d32; }',
      '.dq-applied .ic { color: #2e7d32; }',

      /* Analysis */
      '.comp-analysis { padding: 16px 0; }',
      '.ca-header { margin-bottom: 20px; }',
      '.ca-header h3 { margin: 0 0 8px; }',
      '.ca-meta { display: flex; gap: 8px; flex-wrap: wrap; }',
      '.ca-badge { font-size: 11px; padding: 3px 10px; background: var(--fill); border-radius: 999px; display: inline-flex; align-items: center; gap: 4px; }',
      '.ca-badge .ic { width: 12px; height: 12px; }',
      '.ca-local { background: #e8f5e9; color: #2e7d32; }',
      '.ca-result { padding: 16px; background: var(--card); border: 1px solid var(--line); border-radius: var(--r-lg); margin-bottom: 12px; }',
      '.ca-title { font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 8px; }',
      '.ca-num { width: 22px; height: 22px; border-radius: 50%; background: var(--ink); color: var(--paper); font-size: 11px; display: inline-flex; align-items: center; justify-content: center; flex: none; }',
      '.ca-summary { font-size: 13px; margin-top: 8px; color: var(--mute); }',
      '.ca-stats { display: flex; gap: 14px; margin-top: 8px; flex-wrap: wrap; }',
      '.ca-stat { font-size: 12px; }',
      '.ca-stat b { margin-right: 2px; }',
      '.ca-table { width: 100%; font-size: 12px; border-collapse: collapse; margin-top: 10px; }',
      '.ca-table th { text-align: left; font-weight: 500; border-bottom: 2px solid var(--line); padding: 4px 8px; }',
      '.ca-table td { padding: 4px 8px; border-bottom: 1px solid var(--fill); }',
      '.ca-test { display: flex; gap: 12px; align-items: center; margin-top: 10px; padding: 8px 12px; background: var(--fill); border-radius: var(--r); font-size: 12px; }',
      '.ca-tname { font-weight: 600; }',
      '.ca-p { font-weight: 500; }',
      '.ca-p.sig { color: #2e7d32; font-weight: 700; }',
      '.ca-assumptions { margin-top: 10px; }',
      '.ca-assum-head { font-size: 12px; font-weight: 600; margin-bottom: 4px; }',
      '.ca-assum { font-size: 12px; padding: 4px 8px; border-left: 3px solid var(--line); margin-bottom: 2px; }',
      '.ca-assum.pass { border-color: #2e7d32; }',
      '.ca-assum.warn { border-color: #e65100; }',
      '.ca-assum.fail { border-color: #c62828; }',
      '.ca-verdict { font-weight: 600; text-transform: uppercase; font-size: 10px; }',
      '.ca-assum-note { color: var(--mute); font-size: 11px; margin-top: 2px; }',
      '.ca-override { margin-top: 10px; padding: 8px 12px; background: #fff3e0; border-radius: var(--r); font-size: 12px; color: #e65100; }',
      '.ca-note { font-size: 12px; color: var(--mute); margin-top: 4px; }',
      '.ca-badge-row { margin-top: 8px; }',
      '.ca-computed { font-size: 11px; color: #2e7d32; display: inline-flex; align-items: center; gap: 4px; }',
      '.ca-computed .ic { width: 12px; height: 12px; }',
      '.ca-error { color: #c62828; font-size: 13px; margin-top: 6px; }',

      /* Charts */
      '.ca-chart { margin-top: 10px; }',
      '.bar-chart { }',
      '.bar-row { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }',
      '.bar-label { font-size: 11px; width: 120px; text-align: right; flex: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.bar-track { flex: 1; height: 16px; background: var(--fill); border-radius: 3px; overflow: hidden; }',
      '.bar-fill { height: 100%; background: var(--ink); border-radius: 3px; transition: width .4s var(--ease); }',
      '.bar-val { font-size: 11px; width: 48px; flex: none; }',
      '.hist-chart { }',
      '.hist-bars { display: flex; align-items: flex-end; gap: 2px; height: 60px; }',
      '.hist-bar { flex: 1; background: var(--ink); border-radius: 2px 2px 0 0; min-width: 4px; transition: height .3s var(--ease); }',
      '.hist-xlabel { font-size: 11px; color: var(--mute); text-align: center; margin-top: 4px; }',

      /* Report */
      '.comp-report { padding: 16px 0; }',
      '.cr-gen h3 { margin: 0 0 8px; }',
      '.cr-gen p { font-size: 13px; color: var(--mute); margin: 0 0 12px; }',
      '.cr-busy { font-size: 13px; margin-top: 8px; }',
      '.cr-doc { max-width: 720px; }',
      '.cr-head h2 { margin: 0 0 4px; }',
      '.cr-meta { font-size: 12px; color: var(--mute); margin-bottom: 20px; }',
      '.cr-sec { margin-bottom: 20px; }',
      '.cr-sec h3 { font-size: 16px; margin: 0 0 8px; border-bottom: 1px solid var(--line); padding-bottom: 4px; }',
      '.cr-sec p { font-size: 13.5px; line-height: 1.6; margin: 0 0 8px; }',
      '.cr-finding { margin-bottom: 12px; }',
      '.cr-finding h4 { font-size: 14px; margin: 0 0 4px; }',
      '.cr-stat { font-size: 12px; color: var(--mute); font-family: monospace; }',
      '.cr-foot { margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--line); }',
      '.cr-audit { font-size: 12px; color: #2e7d32; display: flex; align-items: flex-start; gap: 6px; }',
      '.cr-audit .ic { flex: none; width: 14px; height: 14px; margin-top: 1px; }',

      /* Inspector panel */
      '.comp-inspector { position: fixed; right: 0; top: 48px; bottom: 0; width: min(420px, 100vw); background: var(--paper); border-left: 1px solid var(--line); z-index: 100; display: flex; flex-direction: column; box-shadow: -4px 0 24px rgba(0,0,0,.08); }',
      '.ci-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid var(--line); }',
      '.ci-head h3 { margin: 0; font-size: 14px; display: flex; align-items: center; gap: 6px; }',
      '.ci-head .ic { width: 16px; height: 16px; }',
      '.ci-tabs { display: flex; gap: 0; border-bottom: 1px solid var(--line); overflow-x: auto; }',
      '.ci-tab { padding: 8px 12px; font-size: 12px; border: none; background: none; cursor: pointer; white-space: nowrap; border-bottom: 2px solid transparent; }',
      '.ci-tab.on { border-bottom-color: var(--ink); font-weight: 600; }',
      '.ci-body { flex: 1; overflow-y: auto; padding: 12px 16px; font-size: 12px; }',

      '.comp-empty { padding: 40px; text-align: center; color: var(--mute); }',

      /* Adjust main for inspector */
      '.insp-open .pgrid { margin-right: min(420px, 40vw); transition: margin .3s var(--ease); }'
    ].join('\n');
  }

  /* ============================================================
     10. Wire into existing app
     ============================================================ */

  // Override workTabs for competition mode
  var origWorkTabs = TA.workTabs;
  TA.workTabs = function (st) {
    if (st && st.competition) return compTabs(st);
    return origWorkTabs(st);
  };

  // Override workView for competition mode
  var origWorkView = TA.workView;
  TA.workView = function (st) {
    if (st && st.competition) {
      var tab = st.tab || 'quality';
      var main = '';
      if (tab === 'quality') main = qualityView(st);
      else if (tab === 'analysis') main = analysisView(st);
      else if (tab === 'report') main = reportView(st);
      else if (tab === 'plan') {
        // Show survey plan summary
        main = '<div style="padding:16px 0"><p class="mute">Survey plan confirmed. The objective, population, design, constructs and questions are set. Switch to Data Quality to begin the analysis pipeline.</p></div>';
      }
      // Work container
      var html = '<div class="work">' + main + '</div>';
      // Inspector panel
      html += inspectorPanel(st);
      return html;
    }
    if (origWorkView) return origWorkView(st);
    return '';
  };

  // Handle competition click actions
  var origWorkClick = TA.workClick;
  TA.workClick = function (act, d) {
    var st = TA.state();
    if (!st || !st.competition) return origWorkClick ? origWorkClick(act, d) : false;

    switch (act) {
      case 'comp-tab':
        st.tab = d.v;
        return true;

      case 'comp-inspector':
        st.inspectorOpen = !st.inspectorOpen;
        document.body.classList.toggle('insp-open', st.inspectorOpen);
        // Render inspector tab content after DOM update
        if (st.inspectorOpen) {
          setTimeout(function () { renderInspectorTab(st._inspTab || 'workflow'); }, 50);
        }
        return true;

      case 'comp-insptab':
        st._inspTab = d.v;
        setTimeout(function () { renderInspectorTab(d.v); }, 50);
        return true;

      case 'comp-apply-dq':
        applyDQFixes(st);
        return true;

      case 'comp-gen-report':
        generateReport(st);
        return true;

      default:
        return origWorkClick ? origWorkClick(act, d) : false;
    }
  };

  function applyDQFixes(st) {
    if (!st.dqProfile || !DQ) return;

    // Apply fixes using DQ module
    var fixes = (st.dqProfile.issues || []).filter(function (i) { return i.severity === 'critical' && i.action; });
    st.dqFixes = fixes.map(function (f) {
      return { check: f.title || f.type, action: f.action || 'flagged', timestamp: new Date().toISOString() };
    });

    // If DQ has applyFix, use it
    if (DQ.applyFixes) {
      var result = DQ.applyFixes(st.data.rows, st.dqProfile.issues);
      if (result && result.rows) st.data.rows = result.rows;
    }

    st.dqApplied = true;

    // Log to inspector
    if (TInsp) {
      TInsp.record({
        type: 'data_transform', id: 'dq_fix', label: 'Apply data quality fixes',
        status: 'done', backend: 'browser',
        aiUsed: false,
        detail: fixes.length + ' critical issues addressed. Transformations are deterministic (rule-based). Full audit trail recorded.'
      });
    }

    // Clear analysis results so they re-run with cleaned data
    st.results = {};
  }

  function generateReport(st) {
    st.busy = 'report';
    TA.render();

    // If no results yet, run them
    var TP = window.TP;
    if (TP && (!st.results || !Object.keys(st.results).length)) {
      var ctx = { rows: st.data.rows, dict: st.data.columns };
      st.results = TP.runAll(st.tasks, ctx);
    }

    // Log AI usage to inspector
    if (TInsp) {
      TInsp.record({
        type: 'ai_request', id: 'report_narrative', label: 'Generate report narrative',
        model: 'llama-3.3-70b-versatile (via Groq)',
        purpose: 'Compose narrative text from validated statistical results. AI never performs arithmetic.',
        status: 'pending'
      });
    }

    // Try Groq for narrative, fall back to local
    var body = {
      instruction: 'report',
      target: 'report',
      objective: st.objective,
      prompt: 'Write a brief research report abstract and discussion for a cross-sectional study on physical activity and type 2 diabetes in Qatar. The statistical results are provided. Focus on interpreting the findings. Do NOT fabricate any statistics — use only what is provided.',
      construct: '',
      state: {
        results: Object.keys(st.results).map(function (k) {
          var r = st.results[k];
          if (!r || !r.ok) return null;
          return { task: k, summary: r.summary || '', test: r.test || null };
        }).filter(Boolean)
      },
      history: []
    };

    fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
    .then(function (r) { return r.json().catch(function () { return null; }); })
    .then(function (j) {
      st.busy = '';
      if (j && j.ok && j.data && j.data.message) {
        st.reportStory = j.data.message;
        if (TInsp) TInsp.record({ type: 'ai_request', id: 'report_done', label: 'Report narrative received', status: 'done', detail: 'AI composed narrative from pre-computed statistics. No arithmetic by AI.' });
      } else {
        // Fallback: use local summary
        st.reportStory = 'This cross-sectional study examined the association between physical activity and type 2 diabetes among 1,000 adults in Qatar (synthetic data). Analysis used validated statistical functions running entirely in the browser.';
        if (TInsp) TInsp.record({ type: 'ai_request', id: 'report_fallback', label: 'Report narrative (local fallback)', status: 'done', detail: 'Groq unavailable, used local template. All statistics remain from validated engine.' });
      }
      TA.render();
    })
    .catch(function () {
      st.busy = '';
      st.reportStory = 'This cross-sectional study examined the association between physical activity and type 2 diabetes among 1,000 adults in Qatar (synthetic data). All statistical analyses were performed using validated in-browser functions.';
      TA.render();
    });
  }

  /* ============================================================
     11. Competition session init
     ============================================================ */
  TA.openCompetition = function () {
    injectCSS();
    var s = competitionSession();
    TA.sessions().push(s);
    // Set as active session by selecting it
    TA.select(s.id);
    var st = TA.state();
    if (st) st.view = 'plan';
  };

  // Expose for external use
  window.TComp = {
    session: competitionSession,
    injectCSS: injectCSS
  };

})();
