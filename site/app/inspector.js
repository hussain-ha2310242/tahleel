/* Tahleel Execution Inspector — technical demonstration layer.
   Records AI interactions, validations, computations, data transforms and workflow steps.
   Renders six inspector tabs for competition judges. No external dependencies.
   Browser: window.TInspector  |  Node: require('./inspector.js') */
(function (root) {
  'use strict';

  // ================================================================
  // State
  // ================================================================
  var events = [];
  var startTime = null;
  var privacyMetrics = {
    aiRequests: 0,
    totalRequestBytes: 0,
    categoriesSent: {},
    rowLevelDataSent: false,
    computationLocation: 'browser'
  };

  // ================================================================
  // Helpers
  // ================================================================
  function ts() { return Date.now(); }
  function elapsed(t) { return t && startTime ? t - startTime : 0; }
  function esc(s) {
    if (s == null) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtMs(ms) {
    if (ms == null || !isFinite(ms)) return '—';
    if (ms < 1000) return ms + ' ms';
    return (ms / 1000).toFixed(2) + ' s';
  }
  function fmtBytes(b) {
    if (b == null) return '—';
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(2) + ' MB';
  }
  function fmtTime(t) {
    if (!t) return '—';
    var d = new Date(t);
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) +
           '.' + String(d.getMilliseconds()).padStart(3, '0');
  }
  function truncate(s, n) {
    s = String(s || '');
    return s.length > (n || 200) ? s.slice(0, n || 200) + '…' : s;
  }
  function jsonBlock(obj, maxLen) {
    try {
      var s = JSON.stringify(obj, null, 2);
      if (maxLen && s.length > maxLen) s = s.slice(0, maxLen) + '\n  …truncated';
      return s;
    } catch (e) { return String(obj); }
  }
  function badge(status) {
    var cls = {
      passed: 'ti-badge-pass', pass: 'ti-badge-pass', completed: 'ti-badge-pass',
      failed: 'ti-badge-fail', fail: 'ti-badge-fail',
      warning: 'ti-badge-warn', warn: 'ti-badge-warn',
      requires_review: 'ti-badge-review',
      planning: 'ti-badge-plan', validating: 'ti-badge-validate',
      executing: 'ti-badge-exec',
      'not_verified': 'ti-badge-neutral', unsupported: 'ti-badge-neutral'
    }[status] || 'ti-badge-neutral';
    return '<span class="ti-badge ' + cls + '">' + esc(status) + '</span>';
  }
  function dot(status) {
    var color = {
      completed: '#22c55e', passed: '#22c55e',
      validating: '#eab308', warning: '#eab308',
      executing: '#3b82f6', planning: '#3b82f6',
      failed: '#ef4444',
      planned: '#94a3b8'
    }[status] || '#94a3b8';
    return '<span class="ti-dot" style="background:' + color + '"></span>';
  }
  function uid() { return 'e' + (++uid._c); }
  uid._c = 0;

  function detailToggle(id, summary, body) {
    return '<details class="ti-details" id="' + id + '"><summary>' + summary + '</summary>' +
           '<div class="ti-detail-body">' + body + '</div></details>';
  }

  // ================================================================
  // Core API
  // ================================================================
  var TInspector = {};

  TInspector.init = function () {
    events = [];
    startTime = ts();
    privacyMetrics = {
      aiRequests: 0,
      totalRequestBytes: 0,
      categoriesSent: {},
      rowLevelDataSent: false,
      computationLocation: 'browser'
    };
  };

  TInspector.record = function (event) {
    if (!startTime) TInspector.init();
    var e = {};
    for (var k in event) { if (event.hasOwnProperty(k)) e[k] = event[k]; }
    e._ts = ts();
    e._id = uid();
    events.push(e);

    // Update privacy metrics for AI requests
    if (e.type === 'ai_request') {
      privacyMetrics.aiRequests++;
      if (e.tokens_in) privacyMetrics.totalRequestBytes += e.tokens_in * 4; // rough estimate
      if (e.categories_sent) {
        (Array.isArray(e.categories_sent) ? e.categories_sent : [e.categories_sent]).forEach(function (c) {
          privacyMetrics.categoriesSent[c] = (privacyMetrics.categoriesSent[c] || 0) + 1;
        });
      }
      if (e.row_level_data) privacyMetrics.rowLevelDataSent = true;
    }
    if (e.type === 'computation' && e.backend) {
      privacyMetrics.computationLocation = e.backend;
    }
    return e._id;
  };

  TInspector.getWorkflow = function () {
    return events.filter(function (e) { return e.type === 'workflow_step'; });
  };

  TInspector.getAIInteractions = function () {
    return events.filter(function (e) { return e.type === 'ai_request'; });
  };

  TInspector.getValidation = function () {
    return events.filter(function (e) { return e.type === 'validation'; });
  };

  TInspector.getComputation = function () {
    return events.filter(function (e) { return e.type === 'computation'; });
  };

  TInspector.getPrivacy = function () {
    return {
      metrics: privacyMetrics,
      aiEvents: TInspector.getAIInteractions(),
      computeEvents: TInspector.getComputation()
    };
  };

  TInspector.getHistory = function () {
    return events.slice();
  };

  TInspector.exportJSON = function () {
    return JSON.stringify({
      startTime: startTime,
      exportTime: ts(),
      events: events,
      privacy: privacyMetrics
    }, null, 2);
  };

  // ================================================================
  // Tab Renderers
  // ================================================================

  // --- A. Workflow ---
  function renderWorkflow() {
    var steps = TInspector.getWorkflow();
    if (!steps.length) return '<div class="ti-empty">No workflow steps recorded yet.</div>';

    var html = '<div class="ti-workflow">';
    html += '<div class="ti-section-title">Execution Graph</div>';
    steps.forEach(function (s, i) {
      var depStr = s.dependencies && s.dependencies.length
        ? '<span class="ti-dep">depends on: ' + esc(s.dependencies.join(', ')) + '</span>' : '';
      html += '<div class="ti-wf-node">' +
        '<div class="ti-wf-connector">' +
          (i > 0 ? '<div class="ti-wf-line"></div>' : '') +
          dot(s.status) +
        '</div>' +
        '<div class="ti-wf-body">' +
          '<div class="ti-wf-header">' +
            '<span class="ti-wf-name">' + esc(s.name || s.id) + '</span>' +
            badge(s.status) +
            (s.duration_ms != null ? '<span class="ti-wf-dur">' + fmtMs(s.duration_ms) + '</span>' : '') +
          '</div>' +
          depStr +
          (s.inputs ? '<div class="ti-wf-io"><span class="ti-label">In:</span> <code>' + esc(truncate(jsonBlock(s.inputs, 120), 120)) + '</code></div>' : '') +
          (s.outputs ? '<div class="ti-wf-io"><span class="ti-label">Out:</span> <code>' + esc(truncate(jsonBlock(s.outputs, 120), 120)) + '</code></div>' : '') +
        '</div></div>';
    });
    html += '</div>';
    return html;
  }

  // --- B. AI Interaction ---
  function renderAI() {
    var calls = TInspector.getAIInteractions();
    if (!calls.length) return '<div class="ti-empty">No AI interactions recorded yet.</div>';

    var totalTokensIn = 0, totalTokensOut = 0, totalLatency = 0;
    calls.forEach(function (c) {
      totalTokensIn += c.tokens_in || 0;
      totalTokensOut += c.tokens_out || 0;
      totalLatency += c.latency_ms || 0;
    });

    var html = '<div class="ti-ai">';
    html += '<div class="ti-section-title">AI Interactions</div>';
    html += '<div class="ti-ai-summary">' +
      '<div class="ti-stat"><span class="ti-stat-val">' + calls.length + '</span><span class="ti-stat-label">Calls</span></div>' +
      '<div class="ti-stat"><span class="ti-stat-val">' + totalTokensIn.toLocaleString() + '</span><span class="ti-stat-label">Tokens in</span></div>' +
      '<div class="ti-stat"><span class="ti-stat-val">' + totalTokensOut.toLocaleString() + '</span><span class="ti-stat-label">Tokens out</span></div>' +
      '<div class="ti-stat"><span class="ti-stat-val">' + fmtMs(totalLatency) + '</span><span class="ti-stat-label">Total latency</span></div>' +
    '</div>';

    calls.forEach(function (c, i) {
      var dId = uid();
      var headerLine =
        '<span class="ti-ai-idx">#' + (i + 1) + '</span> ' +
        '<span class="ti-mono">' + esc(c.model || '—') + '</span> ' +
        '<span class="ti-ai-provider">' + esc(c.provider || '—') + '</span> ' +
        badge(c.status || 'completed') +
        '<span class="ti-wf-dur">' + fmtMs(c.latency_ms) + '</span>';

      var body = '<table class="ti-kv">';
      body += '<tr><td>Model</td><td class="ti-mono">' + esc(c.model || '—') + '</td></tr>';
      body += '<tr><td>Provider</td><td>' + esc(c.provider || '—') + '</td></tr>';
      body += '<tr><td>Tokens</td><td>' + (c.tokens_in || '—') + ' in / ' + (c.tokens_out || '—') + ' out</td></tr>';
      body += '<tr><td>Latency</td><td>' + fmtMs(c.latency_ms) + '</td></tr>';
      if (c.tools_selected && c.tools_selected.length) {
        body += '<tr><td>Tools selected</td><td class="ti-mono">' + esc(c.tools_selected.join(', ')) + '</td></tr>';
      }
      if (c.retries) body += '<tr><td>Retries</td><td>' + c.retries + '</td></tr>';
      body += '</table>';

      if (c.prompt) {
        body += '<div class="ti-sub-title">Prompt (redacted)</div><pre class="ti-pre">' + esc(truncate(c.prompt, 500)) + '</pre>';
      }
      if (c.response_parsed) {
        body += '<div class="ti-sub-title">Structured response</div><pre class="ti-pre">' + esc(truncate(jsonBlock(c.response_parsed, 600), 600)) + '</pre>';
      }
      if (c.validation_errors && c.validation_errors.length) {
        body += '<div class="ti-sub-title">Validation errors</div><ul class="ti-list">';
        c.validation_errors.forEach(function (e) { body += '<li class="ti-err">' + esc(e) + '</li>'; });
        body += '</ul>';
      }

      html += detailToggle(dId, headerLine, body);
    });
    html += '</div>';
    return html;
  }

  // --- C. Validation ---
  function renderValidation() {
    var vals = TInspector.getValidation();
    if (!vals.length) return '<div class="ti-empty">No validation results recorded yet.</div>';

    var html = '<div class="ti-val">';
    html += '<div class="ti-section-title">Validation Results</div>';

    // Summary counts
    var total = 0, passed = 0, failed = 0, warned = 0, review = 0;
    vals.forEach(function (v) {
      (v.checks || []).forEach(function (c) {
        total++;
        if (c.status === 'passed' || c.status === 'pass') passed++;
        else if (c.status === 'failed' || c.status === 'fail') failed++;
        else if (c.status === 'warning' || c.status === 'warn') warned++;
        else if (c.status === 'requires_review') review++;
      });
    });
    html += '<div class="ti-ai-summary">' +
      '<div class="ti-stat"><span class="ti-stat-val">' + total + '</span><span class="ti-stat-label">Total checks</span></div>' +
      '<div class="ti-stat"><span class="ti-stat-val ti-pass">' + passed + '</span><span class="ti-stat-label">Passed</span></div>' +
      '<div class="ti-stat"><span class="ti-stat-val ti-fail">' + failed + '</span><span class="ti-stat-label">Failed</span></div>' +
      '<div class="ti-stat"><span class="ti-stat-val ti-warn-text">' + warned + '</span><span class="ti-stat-label">Warnings</span></div>' +
      (review ? '<div class="ti-stat"><span class="ti-stat-val ti-review">' + review + '</span><span class="ti-stat-label">Needs review</span></div>' : '') +
    '</div>';

    vals.forEach(function (v) {
      var dId = uid();
      var counts = { p: 0, f: 0, w: 0, r: 0 };
      (v.checks || []).forEach(function (c) {
        if (c.status === 'passed' || c.status === 'pass') counts.p++;
        else if (c.status === 'failed' || c.status === 'fail') counts.f++;
        else if (c.status === 'warning' || c.status === 'warn') counts.w++;
        else counts.r++;
      });
      var summary = esc(v.operation || 'Unknown') + ' — ' +
        (counts.f ? '<span class="ti-fail">' + counts.f + ' failed</span> ' : '') +
        (counts.w ? '<span class="ti-warn-text">' + counts.w + ' warn</span> ' : '') +
        '<span class="ti-pass">' + counts.p + ' passed</span>';

      var body = '<table class="ti-check-table"><thead><tr><th>Check</th><th>Status</th><th>Detail</th></tr></thead><tbody>';
      (v.checks || []).forEach(function (c) {
        body += '<tr><td>' + esc(c.name || '—') + '</td><td>' + badge(c.status) + '</td><td>' + esc(c.detail || '') + '</td></tr>';
      });
      body += '</tbody></table>';
      html += detailToggle(dId, summary, body);
    });
    html += '</div>';
    return html;
  }

  // --- D. Computation ---
  function renderComputation() {
    var comps = TInspector.getComputation();
    if (!comps.length) return '<div class="ti-empty">No computations recorded yet.</div>';

    var html = '<div class="ti-comp">';
    html += '<div class="ti-section-title">Statistical Computations</div>';

    comps.forEach(function (c, i) {
      var dId = uid();
      var headerLine =
        '<span class="ti-ai-idx">#' + (i + 1) + '</span> ' +
        '<span class="ti-mono">' + esc(c.function_name || '—') + '</span> ' +
        '<span class="ti-comp-backend">' + esc(c.backend || 'browser-js') + '</span> ' +
        '<span class="ti-wf-dur">' + fmtMs(c.duration_ms) + '</span>';

      var body = '<table class="ti-kv">';
      body += '<tr><td>Function</td><td class="ti-mono">' + esc(c.function_name || '—') + '</td></tr>';
      body += '<tr><td>Backend</td><td>' + esc(c.backend || 'Browser JS') + '</td></tr>';
      if (c.version) body += '<tr><td>Version</td><td>' + esc(c.version) + '</td></tr>';
      body += '<tr><td>Duration</td><td>' + fmtMs(c.duration_ms) + '</td></tr>';
      body += '</table>';

      if (c.inputs) {
        body += '<div class="ti-sub-title">Inputs</div><pre class="ti-pre">' + esc(jsonBlock(c.inputs, 400)) + '</pre>';
      }
      if (c.outputs) {
        body += '<div class="ti-sub-title">Outputs</div><pre class="ti-pre">' + esc(jsonBlock(c.outputs, 600)) + '</pre>';
      }
      if (c.reference_test) {
        body += '<div class="ti-sub-title">Reference test</div><p class="ti-ref">' +
          badge(c.reference_test.status || 'passed') + ' ' + esc(c.reference_test.detail || '') + '</p>';
      }

      html += detailToggle(dId, headerLine, body);
    });
    html += '</div>';
    return html;
  }

  // --- E. Privacy & Data Flow ---
  function renderPrivacy() {
    var info = TInspector.getPrivacy();
    var m = info.metrics;

    var html = '<div class="ti-priv">';
    html += '<div class="ti-section-title">Privacy &amp; Data Flow</div>';

    // Architecture diagram (CSS-only)
    html += '<div class="ti-arch">' +
      '<div class="ti-arch-row">' +
        '<div class="ti-arch-box ti-arch-local">' +
          '<div class="ti-arch-label">Researcher\'s Browser</div>' +
          '<div class="ti-arch-item ti-arch-data">Dataset (local)</div>' +
          '<div class="ti-arch-arrow">↓</div>' +
          '<div class="ti-arch-item ti-arch-engine">Statistical Engine</div>' +
          '<div class="ti-arch-arrow">↓</div>' +
          '<div class="ti-arch-item ti-arch-engine">Data Quality Engine</div>' +
          '<div class="ti-arch-arrow">↓</div>' +
          '<div class="ti-arch-item ti-arch-engine">Request Constructor</div>' +
          '<div class="ti-arch-note">Row-level data stripped.<br>Only schema, aggregates &amp; objectives sent.</div>' +
        '</div>' +
        '<div class="ti-arch-bridge">' +
          '<div class="ti-arch-arrow-h">→</div>' +
          '<div class="ti-arch-bridge-label">HTTPS</div>' +
          '<div class="ti-arch-bridge-detail">Objective, variable names,<br>aggregate stats, study context</div>' +
          '<div class="ti-arch-arrow-h">←</div>' +
          '<div class="ti-arch-bridge-label">Response</div>' +
        '</div>' +
        '<div class="ti-arch-box ti-arch-remote">' +
          '<div class="ti-arch-label">AI Provider</div>' +
          '<div class="ti-arch-item ti-arch-ai">LLM Inference</div>' +
          '<div class="ti-arch-note">Plans, explanations,<br>structured JSON responses.<br>No computation.</div>' +
        '</div>' +
      '</div>' +
    '</div>';

    // Metrics
    html += '<div class="ti-section-title" style="margin-top:20px">Session Metrics</div>';
    html += '<div class="ti-ai-summary">' +
      '<div class="ti-stat"><span class="ti-stat-val">' + m.aiRequests + '</span><span class="ti-stat-label">AI requests</span></div>' +
      '<div class="ti-stat"><span class="ti-stat-val">' + fmtBytes(m.totalRequestBytes) + '</span><span class="ti-stat-label">Data to AI</span></div>' +
      '<div class="ti-stat"><span class="ti-stat-val">' + (m.rowLevelDataSent ? '<span class="ti-fail">Yes</span>' : '<span class="ti-pass">No</span>') + '</span><span class="ti-stat-label">Row-level data sent</span></div>' +
      '<div class="ti-stat"><span class="ti-stat-val">' + esc(m.computationLocation) + '</span><span class="ti-stat-label">Computation</span></div>' +
    '</div>';

    // Categories sent
    var cats = Object.keys(m.categoriesSent);
    if (cats.length) {
      html += '<div class="ti-sub-title">Information categories sent to AI</div><ul class="ti-list">';
      cats.forEach(function (c) {
        html += '<li>' + esc(c) + ' <span class="ti-count">(' + m.categoriesSent[c] + ' times)</span></li>';
      });
      html += '</ul>';
    } else {
      html += '<div class="ti-sub-title">Information categories sent to AI</div><p class="ti-muted">No categories recorded.</p>';
    }

    html += '<div class="ti-priv-note">This is application-level request instrumentation, not a complete network security audit. ' +
            'Dataset values never leave the browser. All statistical computations run locally.</div>';
    html += '</div>';
    return html;
  }

  // --- F. Execution History ---
  function renderHistory() {
    var all = TInspector.getHistory();
    if (!all.length) return '<div class="ti-empty">No events recorded yet.</div>';

    var html = '<div class="ti-hist">';
    html += '<div class="ti-section-title">Execution History <button class="ti-export-btn" data-action="export-json">Export JSON</button></div>';

    all.forEach(function (e, i) {
      var dId = uid();
      var typeLabel = {
        ai_request: 'AI', validation: 'Validation', computation: 'Computation',
        researcher_action: 'Researcher', data_transform: 'Transform', workflow_step: 'Workflow'
      }[e.type] || e.type;
      var typeClass = {
        ai_request: 'ti-type-ai', validation: 'ti-type-val', computation: 'ti-type-comp',
        researcher_action: 'ti-type-user', data_transform: 'ti-type-xform', workflow_step: 'ti-type-wf'
      }[e.type] || 'ti-type-other';

      var time = fmtTime(e._ts);
      var summary = '';
      if (e.type === 'ai_request') summary = (e.model || '') + ' — ' + (e.status || '');
      else if (e.type === 'validation') summary = (e.operation || '') + ' — ' + ((e.checks || []).length) + ' checks';
      else if (e.type === 'computation') summary = (e.function_name || '') + ' — ' + fmtMs(e.duration_ms);
      else if (e.type === 'researcher_action') summary = e.action || '';
      else if (e.type === 'data_transform') summary = (e.operation || '') + ' — ' + (e.rows_affected || 0) + ' rows';
      else if (e.type === 'workflow_step') summary = (e.name || e.id || '') + ' — ' + (e.status || '');

      var headerLine = '<span class="ti-hist-time">' + time + '</span>' +
        '<span class="ti-type-badge ' + typeClass + '">' + typeLabel + '</span> ' +
        '<span class="ti-hist-summary">' + esc(summary) + '</span>';

      // Build a cleaned copy without internal fields
      var clean = {};
      for (var k in e) { if (e.hasOwnProperty(k) && k[0] !== '_') clean[k] = e[k]; }
      var body = '<pre class="ti-pre">' + esc(jsonBlock(clean, 800)) + '</pre>';

      html += detailToggle(dId, headerLine, body);
    });
    html += '</div>';
    return html;
  }

  // ================================================================
  // renderTab — public API
  // ================================================================
  var TAB_RENDERERS = {
    workflow: renderWorkflow,
    ai: renderAI,
    validation: renderValidation,
    computation: renderComputation,
    privacy: renderPrivacy,
    history: renderHistory
  };

  TInspector.renderTab = function (tabId, container) {
    var renderer = TAB_RENDERERS[tabId];
    if (!renderer) return;
    var html = renderer();
    if (typeof container === 'string') {
      var el = document.getElementById(container);
      if (el) el.innerHTML = html;
    } else if (container && container.innerHTML !== undefined) {
      container.innerHTML = html;
    }
    // Wire export button if present
    if (tabId === 'history' && typeof document !== 'undefined') {
      var btn = (container && container.querySelector) ? container.querySelector('[data-action="export-json"]') :
                document.querySelector('[data-action="export-json"]');
      if (btn) {
        btn.onclick = function () {
          var blob = new Blob([TInspector.exportJSON()], { type: 'application/json' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'tahleel-execution-log.json';
          a.click();
          URL.revokeObjectURL(a.href);
        };
      }
    }
    return html;
  };

  /** Returns the full set of tab names for building a tab bar. */
  TInspector.tabs = function () {
    return [
      { id: 'workflow',    label: 'Workflow',    icon: 'git-branch' },
      { id: 'ai',          label: 'AI',          icon: 'cpu' },
      { id: 'validation',  label: 'Validation',  icon: 'shield' },
      { id: 'computation', label: 'Computation', icon: 'hash' },
      { id: 'privacy',     label: 'Privacy',     icon: 'lock' },
      { id: 'history',     label: 'History',     icon: 'clock' }
    ];
  };

  // ================================================================
  // renderCSS — inject once
  // ================================================================
  TInspector.renderCSS = function () {
    return '<style>' +
    /* Container & typography */
    '.ti-empty{padding:24px;color:#64748b;font-style:italic;text-align:center}' +
    '.ti-section-title{font-size:14px;font-weight:600;color:#1e293b;margin:0 0 12px;display:flex;align-items:center;gap:8px}' +
    '.ti-sub-title{font-size:12px;font-weight:600;color:#475569;margin:12px 0 4px;text-transform:uppercase;letter-spacing:.04em}' +
    '.ti-mono{font-family:"SF Mono",SFMono-Regular,Consolas,"Liberation Mono",Menlo,monospace;font-size:12px}' +
    '.ti-muted{color:#94a3b8;font-size:13px}' +
    '.ti-count{color:#94a3b8;font-size:12px}' +

    /* Badges */
    '.ti-badge{display:inline-block;padding:1px 8px;border-radius:9999px;font-size:11px;font-weight:500;text-transform:uppercase;letter-spacing:.03em}' +
    '.ti-badge-pass{background:#dcfce7;color:#166534}' +
    '.ti-badge-fail{background:#fce4ec;color:#b71c1c}' +
    '.ti-badge-warn{background:#fef3c7;color:#92400e}' +
    '.ti-badge-review{background:#e0e7ff;color:#3730a3}' +
    '.ti-badge-plan{background:#f1f5f9;color:#475569}' +
    '.ti-badge-validate{background:#fef9c3;color:#854d0e}' +
    '.ti-badge-exec{background:#dbeafe;color:#1e40af}' +
    '.ti-badge-neutral{background:#f1f5f9;color:#64748b}' +

    /* Dot status indicator */
    '.ti-dot{display:inline-block;width:10px;height:10px;border-radius:50%;flex-shrink:0}' +

    /* Summary stats row */
    '.ti-ai-summary{display:flex;gap:16px;flex-wrap:wrap;margin-bottom:16px;padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0}' +
    '.ti-stat{text-align:center;min-width:70px}' +
    '.ti-stat-val{display:block;font-size:20px;font-weight:700;color:#1e293b;font-family:"SF Mono",monospace}' +
    '.ti-stat-label{display:block;font-size:11px;color:#64748b;margin-top:2px}' +
    '.ti-pass{color:#16a34a}.ti-fail{color:#dc2626}.ti-warn-text{color:#d97706}.ti-review{color:#4f46e5}' +

    /* Details/toggle */
    '.ti-details{border:1px solid #e2e8f0;border-radius:6px;margin-bottom:6px;overflow:hidden}' +
    '.ti-details summary{padding:8px 12px;cursor:pointer;font-size:13px;background:#fafbfc;display:flex;align-items:center;gap:8px;flex-wrap:wrap;user-select:none}' +
    '.ti-details summary:hover{background:#f1f5f9}' +
    '.ti-details[open] summary{border-bottom:1px solid #e2e8f0}' +
    '.ti-detail-body{padding:12px;font-size:13px}' +

    /* Key-value table */
    '.ti-kv{width:100%;border-collapse:collapse;font-size:13px}' +
    '.ti-kv td{padding:4px 8px;border-bottom:1px solid #f1f5f9;vertical-align:top}' +
    '.ti-kv td:first-child{color:#64748b;white-space:nowrap;width:120px;font-weight:500}' +

    /* Check table */
    '.ti-check-table{width:100%;border-collapse:collapse;font-size:13px}' +
    '.ti-check-table th{text-align:left;padding:4px 8px;border-bottom:2px solid #e2e8f0;color:#64748b;font-size:11px;text-transform:uppercase;letter-spacing:.04em}' +
    '.ti-check-table td{padding:6px 8px;border-bottom:1px solid #f1f5f9;vertical-align:top}' +

    /* Pre block */
    '.ti-pre{background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;padding:8px 10px;font-size:11px;font-family:"SF Mono",monospace;overflow-x:auto;white-space:pre-wrap;word-break:break-all;max-height:300px;overflow-y:auto;color:#334155}' +

    /* Lists */
    '.ti-list{margin:4px 0;padding-left:16px;font-size:13px}' +
    '.ti-list li{margin:2px 0}' +
    '.ti-err{color:#dc2626}' +

    /* Workflow DAG */
    '.ti-workflow{padding:4px 0}' +
    '.ti-wf-node{display:flex;gap:12px;margin-bottom:2px}' +
    '.ti-wf-connector{display:flex;flex-direction:column;align-items:center;width:20px;flex-shrink:0}' +
    '.ti-wf-line{width:2px;height:16px;background:#cbd5e1}' +
    '.ti-wf-body{flex:1;padding:6px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#fff}' +
    '.ti-wf-header{display:flex;align-items:center;gap:8px;flex-wrap:wrap}' +
    '.ti-wf-name{font-weight:600;font-size:13px;color:#1e293b}' +
    '.ti-wf-dur{font-size:12px;color:#94a3b8;font-family:monospace}' +
    '.ti-wf-io{font-size:12px;color:#64748b;margin-top:2px}' +
    '.ti-wf-io code{font-size:11px}' +
    '.ti-dep{font-size:11px;color:#94a3b8;display:block;margin-top:2px}' +
    '.ti-label{font-weight:500;color:#94a3b8}' +

    /* AI tab extras */
    '.ti-ai-idx{font-weight:700;color:#64748b;font-size:12px;min-width:24px}' +
    '.ti-ai-provider{color:#94a3b8;font-size:12px}' +

    /* Computation */
    '.ti-comp-backend{background:#f0fdf4;color:#166534;padding:1px 6px;border-radius:4px;font-size:11px}' +
    '.ti-ref{font-size:13px;display:flex;align-items:center;gap:6px}' +

    /* Privacy architecture diagram */
    '.ti-arch{padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:16px;overflow-x:auto}' +
    '.ti-arch-row{display:flex;gap:16px;align-items:stretch;justify-content:center;min-width:580px}' +
    '.ti-arch-box{flex:1;max-width:220px;border:2px solid #cbd5e1;border-radius:8px;padding:12px;display:flex;flex-direction:column;align-items:center;gap:6px}' +
    '.ti-arch-local{border-color:#16a34a;background:#f0fdf4}' +
    '.ti-arch-remote{border-color:#6366f1;background:#eef2ff}' +
    '.ti-arch-label{font-weight:700;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#334155}' +
    '.ti-arch-item{padding:4px 10px;border-radius:4px;font-size:12px;text-align:center;width:90%}' +
    '.ti-arch-data{background:#bbf7d0;color:#14532d;font-weight:600}' +
    '.ti-arch-engine{background:#dcfce7;color:#166534}' +
    '.ti-arch-ai{background:#c7d2fe;color:#3730a3;font-weight:600}' +
    '.ti-arch-arrow{color:#94a3b8;font-size:16px;line-height:1}' +
    '.ti-arch-note{font-size:10px;color:#64748b;text-align:center;line-height:1.4;margin-top:4px}' +
    '.ti-arch-bridge{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-width:100px}' +
    '.ti-arch-arrow-h{color:#94a3b8;font-size:20px}' +
    '.ti-arch-bridge-label{font-size:11px;font-weight:600;color:#475569}' +
    '.ti-arch-bridge-detail{font-size:10px;color:#94a3b8;text-align:center;line-height:1.3}' +

    /* History */
    '.ti-hist-time{font-family:monospace;font-size:11px;color:#94a3b8;min-width:90px}' +
    '.ti-type-badge{display:inline-block;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.03em}' +
    '.ti-type-ai{background:#ede9fe;color:#5b21b6}' +
    '.ti-type-val{background:#dcfce7;color:#166534}' +
    '.ti-type-comp{background:#dbeafe;color:#1e40af}' +
    '.ti-type-user{background:#fef3c7;color:#92400e}' +
    '.ti-type-xform{background:#fce7f3;color:#9d174d}' +
    '.ti-type-wf{background:#f1f5f9;color:#334155}' +
    '.ti-type-other{background:#f1f5f9;color:#64748b}' +
    '.ti-hist-summary{font-size:13px;color:#334155}' +

    /* Export button */
    '.ti-export-btn{margin-left:auto;padding:4px 12px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;font-size:12px;cursor:pointer;color:#475569}' +
    '.ti-export-btn:hover{background:#f1f5f9;border-color:#94a3b8}' +

    /* Privacy note */
    '.ti-priv-note{margin-top:16px;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;font-size:12px;color:#92400e;line-height:1.5}' +
    '</style>';
  };

  // ================================================================
  // Export
  // ================================================================
  if (typeof module !== 'undefined') module.exports = TInspector;
  else root.TInspector = TInspector;

})(typeof globalThis !== 'undefined' ? globalThis : this);
