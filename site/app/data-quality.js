/* Tahleel Data Quality Engine.
   Deterministic profiling, rule-based validation, severity grouping, proposed actions.
   Browser + Node. No external dependencies.
   ALL DATA IS SYNTHETIC AND ILLUSTRATIVE. */
(function (root) {
  'use strict';

  var DQ = {};

  // ================================================================
  // Statistical helpers (self-contained, no dependency on stats.js)
  // ================================================================

  function isMissing(v) { return v == null || v === '' || (typeof v === 'number' && !isFinite(v)); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function toNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'string') { var n = Number(v); return isFinite(n) ? n : null; }
    return null;
  }

  function sortedNums(arr) {
    return arr.filter(function (v) { return isNum(v); }).slice().sort(function (a, b) { return a - b; });
  }

  function mean(arr) {
    if (!arr.length) return NaN;
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
  }

  function median(sorted) {
    var n = sorted.length;
    if (!n) return NaN;
    if (n % 2 === 1) return sorted[(n - 1) / 2];
    return (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  }

  function sd(arr, mu) {
    if (arr.length < 2) return 0;
    if (mu == null) mu = mean(arr);
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += (arr[i] - mu) * (arr[i] - mu);
    return Math.sqrt(s / (arr.length - 1));
  }

  function quantile(sorted, q) {
    if (!sorted.length) return NaN;
    var idx = q * (sorted.length - 1);
    var lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  function iqr(sorted) {
    return quantile(sorted, 0.75) - quantile(sorted, 0.25);
  }

  function round2(v) { return Math.round(v * 100) / 100; }
  function pct1(v) { return Math.round(v * 1000) / 10; }

  var _issueId = 0;
  function nextId() { return 'DQ-' + (++_issueId); }

  // ================================================================
  // Variable profiling
  // ================================================================

  function profileVariable(varDef, rows) {
    var id = varDef.id;
    var vals = rows.map(function (r) { return r[id]; });
    var n = vals.length;
    var missingCount = vals.filter(isMissing).length;
    var present = vals.filter(function (v) { return !isMissing(v); });
    var unique = {};
    present.forEach(function (v) { unique[String(v)] = (unique[String(v)] || 0) + 1; });
    var uniqueCount = Object.keys(unique).length;

    var profile = {
      id: id,
      label: varDef.label,
      type: varDef.type,
      n: n,
      present: present.length,
      missing: missingCount,
      missingPct: n ? pct1(missingCount / n) : 0,
      uniqueCount: uniqueCount
    };

    var isNumType = varDef.type === 'numeric' || varDef.type === 'ordinal';

    if (isNumType || varDef.type === 'identifier') {
      var nums = sortedNums(present.map(toNum));
      if (nums.length) {
        var mu = mean(nums);
        profile.min = nums[0];
        profile.max = nums[nums.length - 1];
        profile.mean = round2(mu);
        profile.median = round2(median(nums));
        profile.sd = round2(sd(nums, mu));
        profile.q1 = round2(quantile(nums, 0.25));
        profile.q3 = round2(quantile(nums, 0.75));
        profile.iqr = round2(profile.q3 - profile.q1);
      }
    }

    if (varDef.type === 'categorical' || varDef.type === 'ordinal' || varDef.type === 'binary') {
      var freq = [];
      var keys = Object.keys(unique);
      // Sort by count desc
      keys.sort(function (a, b) { return unique[b] - unique[a]; });
      keys.forEach(function (k) {
        freq.push({ value: k, count: unique[k], pct: pct1(unique[k] / (present.length || 1)) });
      });
      profile.frequencies = freq;
      if (varDef.levels) profile.expectedLevels = varDef.levels.slice();
    }

    if (varDef.range) {
      profile.expectedRange = varDef.range.slice();
    }

    return profile;
  }

  // ================================================================
  // Issue detection rules
  // ================================================================

  // Rule 1: Duplicate identifiers
  function detectDuplicateIds(rows, variables) {
    var issues = [];
    var idVars = variables.filter(function (v) { return v.type === 'identifier'; });
    idVars.forEach(function (v) {
      var seen = {}, dupes = {};
      rows.forEach(function (r, i) {
        var val = r[v.id];
        if (isMissing(val)) return;
        var k = String(val);
        if (seen[k] != null) {
          if (!dupes[k]) dupes[k] = [seen[k]];
          dupes[k].push(i);
        } else {
          seen[k] = i;
        }
      });
      var allDupeRows = [];
      var details = [];
      Object.keys(dupes).forEach(function (k) {
        allDupeRows = allDupeRows.concat(dupes[k]);
        details.push(k + ' (rows ' + dupes[k].map(function (r) { return r + 1; }).join(', ') + ')');
      });
      if (allDupeRows.length) {
        issues.push({
          id: nextId(), severity: 'critical', variable: v.id, type: 'duplicate_id',
          count: allDupeRows.length, rows: allDupeRows,
          detail: 'Duplicate identifier values: ' + details.join('; '),
          proposed: { action: 'review', description: 'Review and assign unique identifiers or remove duplicate records.', consequence: 'Duplicate IDs can cause data linkage errors and inflate sample size.' }
        });
      }
    });
    return issues;
  }

  // Rule 2: Missing values
  function detectMissing(rows, variables) {
    var issues = [];
    variables.forEach(function (v) {
      if (v.type === 'identifier') return;
      var missingRows = [];
      rows.forEach(function (r, i) { if (isMissing(r[v.id])) missingRows.push(i); });
      if (!missingRows.length) return;
      var pctMissing = pct1(missingRows.length / rows.length);
      var sev = pctMissing > 10 ? 'warning' : 'info';
      if (pctMissing > 25) sev = 'critical';
      issues.push({
        id: nextId(), severity: sev, variable: v.id, type: 'missing_value',
        count: missingRows.length, rows: missingRows,
        detail: missingRows.length + ' missing values (' + pctMissing + '% of ' + rows.length + ' rows).',
        proposed: {
          action: pctMissing > 25 ? 'review' : 'flag',
          description: pctMissing > 25
            ? 'High missingness. Investigate whether data is missing at random before imputation.'
            : 'Flag missing values. Consider listwise deletion or multiple imputation depending on mechanism.',
          consequence: 'Missing data may bias results if not missing completely at random.'
        }
      });
    });
    return issues;
  }

  // Rule 3: Out-of-range values (using variable definitions)
  function detectOutOfRange(rows, variables) {
    var issues = [];
    variables.forEach(function (v) {
      if (!v.range || v.range.length !== 2) return;
      var lo = v.range[0], hi = v.range[1];
      var badRows = [];
      var badVals = [];
      rows.forEach(function (r, i) {
        var val = toNum(r[v.id]);
        if (val === null) return;
        if (val < lo || val > hi) {
          badRows.push(i);
          badVals.push(val);
        }
      });
      if (!badRows.length) return;
      issues.push({
        id: nextId(), severity: 'critical', variable: v.id, type: 'out_of_range',
        count: badRows.length, rows: badRows,
        detail: badRows.length + ' values outside expected range [' + lo + ', ' + hi + ']. Values: ' + badVals.slice(0, 10).join(', ') + (badVals.length > 10 ? '...' : '') + '.',
        proposed: { action: 'review', description: 'Verify whether out-of-range values are data entry errors or genuine extreme observations.', consequence: 'Invalid values will distort descriptive statistics and model estimates.' }
      });
    });
    return issues;
  }

  // Rule 4: Impossible values (domain-specific hard rules)
  function detectImpossible(rows, variables) {
    var issues = [];
    var rules = [
      { variable: 'age', check: function (v) { return isNum(v) && (v < 0 || v > 130); }, label: 'Impossible age (< 0 or > 130)' },
      { variable: 'bmi', check: function (v) { return isNum(v) && (v < 10 || v > 70); }, label: 'Implausible BMI (< 10 or > 70)' },
      { variable: 'weekly_activity_minutes', check: function (v) { return isNum(v) && v < 0; }, label: 'Negative activity duration' },
      { variable: 'sleep_hours', check: function (v) { return isNum(v) && (v < 0 || v > 24); }, label: 'Impossible sleep hours' },
      { variable: 'monthly_income', check: function (v) { return isNum(v) && v < 0; }, label: 'Negative income' },
      { variable: 'survey_completion_time', check: function (v) { return isNum(v) && v < 0; }, label: 'Negative completion time' }
    ];
    rules.forEach(function (rule) {
      var varDef = variables.filter(function (v) { return v.id === rule.variable; })[0];
      if (!varDef) return;
      var badRows = [];
      var badVals = [];
      rows.forEach(function (r, i) {
        var val = r[rule.variable];
        if (!isMissing(val) && rule.check(typeof val === 'string' ? toNum(val) : val)) {
          badRows.push(i);
          badVals.push(val);
        }
      });
      if (!badRows.length) return;
      issues.push({
        id: nextId(), severity: 'critical', variable: rule.variable, type: 'impossible_value',
        count: badRows.length, rows: badRows,
        detail: rule.label + '. Values: ' + badVals.slice(0, 10).join(', ') + '.',
        proposed: { action: 'remove', description: 'Set to missing. These values are biologically or logically impossible.', consequence: 'Impossible values will corrupt all statistical analyses involving this variable.' }
      });
    });
    return issues;
  }

  // Rule 5: Inconsistent categorical labels
  function detectInconsistentLabels(rows, variables) {
    var issues = [];
    variables.forEach(function (v) {
      if (!v.levels || !v.levels.length) return;
      var expected = {};
      var expectedLower = {};
      v.levels.forEach(function (l) {
        expected[l] = true;
        expectedLower[l.toLowerCase()] = l;
      });
      var inconsistent = {};
      rows.forEach(function (r, i) {
        var val = r[v.id];
        if (isMissing(val)) return;
        var s = String(val);
        if (!expected[s]) {
          if (!inconsistent[s]) inconsistent[s] = { rows: [], suggestion: null };
          inconsistent[s].rows.push(i);
          // Try to match by lowercase
          var lower = s.toLowerCase();
          if (expectedLower[lower]) {
            inconsistent[s].suggestion = expectedLower[lower];
          } else {
            // Fuzzy: check if any expected level starts with same letters or similar
            v.levels.forEach(function (l) {
              if (l.toLowerCase().indexOf(lower.slice(0, 3)) === 0 || lower.indexOf(l.toLowerCase().slice(0, 3)) === 0) {
                if (!inconsistent[s].suggestion) inconsistent[s].suggestion = l;
              }
            });
          }
        }
      });
      var keys = Object.keys(inconsistent);
      if (!keys.length) return;
      var allRows = [];
      var details = keys.map(function (k) {
        allRows = allRows.concat(inconsistent[k].rows);
        var sug = inconsistent[k].suggestion ? ' → suggest "' + inconsistent[k].suggestion + '"' : '';
        return '"' + k + '" (' + inconsistent[k].rows.length + ' rows)' + sug;
      });
      issues.push({
        id: nextId(), severity: 'warning', variable: v.id, type: 'inconsistent_label',
        count: allRows.length, rows: allRows,
        detail: 'Non-standard labels found: ' + details.join('; ') + '. Expected: ' + v.levels.join(', ') + '.',
        proposed: { action: 'standardize', description: 'Remap to canonical labels.', consequence: 'Inconsistent labels will split categories and distort frequency counts.' },
        fixes: keys.map(function (k) {
          return { from: k, to: inconsistent[k].suggestion || null, variable: v.id, rows: inconsistent[k].rows };
        })
      });
    });
    return issues;
  }

  // Rule 6: Logical contradictions
  function detectContradictions(rows, variables) {
    var issues = [];
    // Physical activity level vs weekly minutes
    var hasPa = variables.some(function (v) { return v.id === 'physical_activity'; });
    var hasMins = variables.some(function (v) { return v.id === 'weekly_activity_minutes'; });
    if (hasPa && hasMins) {
      var contradictRows = [];
      var details = [];
      rows.forEach(function (r, i) {
        var pa = r.physical_activity;
        var mins = toNum(r.weekly_activity_minutes);
        if (isMissing(pa) || mins === null) return;
        // High activity but very low minutes
        if ((pa === 'High' || pa === 'Moderate') && mins <= 5) {
          contradictRows.push(i);
          details.push('Row ' + (i + 1) + ': ' + pa + ' activity but ' + mins + ' min/week');
        }
        // Inactive but very high minutes
        if (pa === 'Inactive' && mins > 200) {
          contradictRows.push(i);
          details.push('Row ' + (i + 1) + ': Inactive but ' + mins + ' min/week');
        }
      });
      if (contradictRows.length) {
        issues.push({
          id: nextId(), severity: 'warning', variable: 'physical_activity', type: 'contradiction',
          count: contradictRows.length, rows: contradictRows,
          detail: 'Activity level contradicts weekly minutes: ' + details.slice(0, 5).join('; ') + (details.length > 5 ? ' (and ' + (details.length - 5) + ' more)' : '') + '.',
          proposed: { action: 'review', description: 'Investigate whether the activity level or the minutes value is incorrect.', consequence: 'Contradictory values reduce measurement validity.' }
        });
      }
    }
    return issues;
  }

  // Rule 7: Suspicious survey completion times
  function detectSuspiciousCompletion(rows, variables) {
    var issues = [];
    var hasTime = variables.some(function (v) { return v.id === 'survey_completion_time'; });
    if (!hasTime) return issues;
    var fastRows = [];
    var fastVals = [];
    var slowRows = [];
    rows.forEach(function (r, i) {
      var t = toNum(r.survey_completion_time);
      if (t === null) return;
      if (t < 30) { fastRows.push(i); fastVals.push(t); }
      if (t > 3000) { slowRows.push(i); }
    });
    if (fastRows.length) {
      issues.push({
        id: nextId(), severity: 'warning', variable: 'survey_completion_time', type: 'suspicious_completion',
        count: fastRows.length, rows: fastRows,
        detail: fastRows.length + ' responses completed in under 30 seconds (values: ' + fastVals.join(', ') + 's). Likely insufficient time for genuine responses.',
        proposed: { action: 'flag', description: 'Flag for potential careless or automated responses. Consider exclusion.', consequence: 'Implausibly fast responses may contain random or patterned answers.' }
      });
    }
    if (slowRows.length) {
      issues.push({
        id: nextId(), severity: 'info', variable: 'survey_completion_time', type: 'slow_completion',
        count: slowRows.length, rows: slowRows,
        detail: slowRows.length + ' responses took over 50 minutes. May indicate interruptions.',
        proposed: { action: 'flag', description: 'Note but do not exclude. Long times may reflect breaks.', consequence: 'Unlikely to affect response quality.' }
      });
    }
    return issues;
  }

  // Rule 8: Potential outliers (IQR method)
  function detectOutliers(rows, variables) {
    var issues = [];
    variables.forEach(function (v) {
      if (v.type !== 'numeric') return;
      if (v.id === 'survey_completion_time') return; // handled separately
      var vals = [];
      var valIdx = [];
      rows.forEach(function (r, i) {
        var n = toNum(r[v.id]);
        if (n !== null) { vals.push(n); valIdx.push(i); }
      });
      if (vals.length < 10) return;
      var sorted = vals.slice().sort(function (a, b) { return a - b; });
      var q1 = quantile(sorted, 0.25);
      var q3 = quantile(sorted, 0.75);
      var iqrVal = q3 - q1;
      if (iqrVal === 0) return;
      var lo15 = q1 - 1.5 * iqrVal;
      var hi15 = q3 + 1.5 * iqrVal;
      var lo3 = q1 - 3 * iqrVal;
      var hi3 = q3 + 3 * iqrVal;

      var mild = [];
      var extreme = [];
      for (var i = 0; i < vals.length; i++) {
        if (vals[i] < lo3 || vals[i] > hi3) {
          extreme.push(valIdx[i]);
        } else if (vals[i] < lo15 || vals[i] > hi15) {
          mild.push(valIdx[i]);
        }
      }
      if (extreme.length) {
        issues.push({
          id: nextId(), severity: 'warning', variable: v.id, type: 'extreme_outlier',
          count: extreme.length, rows: extreme,
          detail: extreme.length + ' extreme outliers (beyond 3×IQR). IQR = ' + round2(iqrVal) + ', bounds [' + round2(lo3) + ', ' + round2(hi3) + '].',
          proposed: { action: 'review', description: 'Verify extreme values. May be errors or genuine extremes.', consequence: 'Extreme outliers can heavily influence means and regression coefficients.' }
        });
      }
      if (mild.length) {
        issues.push({
          id: nextId(), severity: 'info', variable: v.id, type: 'mild_outlier',
          count: mild.length, rows: mild,
          detail: mild.length + ' mild outliers (beyond 1.5×IQR). Bounds [' + round2(lo15) + ', ' + round2(hi15) + '].',
          proposed: { action: 'flag', description: 'Flag as unusual but do not exclude without justification.', consequence: 'May warrant sensitivity analysis (with and without outliers).' }
        });
      }
    });
    return issues;
  }

  // ================================================================
  // Quality score
  // ================================================================

  function computeScore(rows, variables, issues) {
    var totalCells = 0;
    var invalidCells = 0;
    var issuesByVar = {};

    variables.forEach(function (v) {
      if (v.type === 'identifier') return;
      totalCells += rows.length;
    });

    // Count unique affected cells (variable × row combos)
    var affected = {};
    issues.forEach(function (iss) {
      if (iss.severity === 'info') return; // info doesn't count against score
      if (!iss.variable || !iss.rows) return;
      iss.rows.forEach(function (r) {
        var key = iss.variable + ':' + r;
        if (!affected[key]) {
          affected[key] = true;
          invalidCells++;
        }
      });
      if (!issuesByVar[iss.variable]) issuesByVar[iss.variable] = 0;
      issuesByVar[iss.variable] += iss.count;
    });

    var score = totalCells > 0 ? round2((1 - invalidCells / totalCells) * 100) : 100;

    return {
      score: score,
      totalCells: totalCells,
      validCells: totalCells - invalidCells,
      invalidCells: invalidCells,
      formula: '(valid_cells / total_cells) × 100',
      note: 'Score counts cells affected by critical or warning issues. Informational items are excluded.',
      byVariable: issuesByVar
    };
  }

  // ================================================================
  // Main profile function
  // ================================================================

  DQ.profile = function (rows, variables) {
    _issueId = 0; // Reset for reproducible IDs

    // 1. Profile each variable
    var profiles = variables.map(function (v) { return profileVariable(v, rows); });

    // 2. Detect issues
    var issues = [].concat(
      detectDuplicateIds(rows, variables),
      detectMissing(rows, variables),
      detectImpossible(rows, variables),
      detectOutOfRange(rows, variables),
      detectInconsistentLabels(rows, variables),
      detectContradictions(rows, variables),
      detectSuspiciousCompletion(rows, variables),
      detectOutliers(rows, variables)
    );

    // Sort: critical first, then warning, then info
    var sevOrder = { critical: 0, warning: 1, info: 2 };
    issues.sort(function (a, b) {
      var sa = sevOrder[a.severity] != null ? sevOrder[a.severity] : 3;
      var sb = sevOrder[b.severity] != null ? sevOrder[b.severity] : 3;
      return sa - sb;
    });

    // 3. Compute score
    var score = computeScore(rows, variables, issues);

    // 4. Summary
    var summary = {
      totalRows: rows.length,
      totalVariables: variables.length,
      totalIssues: issues.length,
      bySeverity: {
        critical: issues.filter(function (i) { return i.severity === 'critical'; }).length,
        warning: issues.filter(function (i) { return i.severity === 'warning'; }).length,
        info: issues.filter(function (i) { return i.severity === 'info'; }).length
      },
      byType: {}
    };
    issues.forEach(function (i) {
      summary.byType[i.type] = (summary.byType[i.type] || 0) + 1;
    });

    return { variables: profiles, issues: issues, score: score, summary: summary };
  };

  // ================================================================
  // Apply a fix (transformation)
  // ================================================================

  DQ.applyFix = function (rows, fix) {
    // Deep-copy rows
    var newRows = rows.map(function (r) {
      var copy = {};
      for (var k in r) if (r.hasOwnProperty(k)) copy[k] = r[k];
      return copy;
    });

    var log = {
      type: fix.action,
      variable: fix.variable || null,
      issueId: fix.issueId || null,
      timestamp: new Date().toISOString(),
      affected: 0,
      before: [],
      after: []
    };

    switch (fix.action) {
      case 'standardize':
        // Remap categorical labels
        if (fix.mapping && fix.variable) {
          fix.mapping.forEach(function (m) {
            (m.rows || []).forEach(function (i) {
              if (i >= 0 && i < newRows.length) {
                var before = newRows[i][fix.variable];
                newRows[i][fix.variable] = m.to;
                log.before.push({ row: i, value: before });
                log.after.push({ row: i, value: m.to });
                log.affected++;
              }
            });
          });
        }
        break;

      case 'remove':
        // Set affected values to null (mark as missing, not delete rows)
        if (fix.variable && fix.rows) {
          fix.rows.forEach(function (i) {
            if (i >= 0 && i < newRows.length) {
              log.before.push({ row: i, value: newRows[i][fix.variable] });
              newRows[i][fix.variable] = null;
              log.after.push({ row: i, value: null });
              log.affected++;
            }
          });
        }
        break;

      case 'exclude_rows':
        // Mark rows for exclusion (add _excluded flag, don't delete)
        if (fix.rows) {
          fix.rows.forEach(function (i) {
            if (i >= 0 && i < newRows.length) {
              newRows[i]._excluded = true;
              log.affected++;
            }
          });
        }
        break;

      case 'flag':
        // Add a flag column without changing data
        if (fix.variable && fix.rows) {
          var flagCol = '_flag_' + fix.variable;
          fix.rows.forEach(function (i) {
            if (i >= 0 && i < newRows.length) {
              newRows[i][flagCol] = fix.reason || 'flagged';
              log.affected++;
            }
          });
        }
        break;

      default:
        log.error = 'Unknown action: ' + fix.action;
    }

    return { rows: newRows, log: log };
  };

  // ================================================================
  // Utility: build fix from an issue
  // ================================================================

  DQ.fixFromIssue = function (issue) {
    var fix = {
      action: issue.proposed.action,
      variable: issue.variable,
      issueId: issue.id,
      rows: issue.rows ? issue.rows.slice() : []
    };

    if (issue.type === 'inconsistent_label' && issue.fixes) {
      fix.action = 'standardize';
      fix.mapping = issue.fixes;
    }

    if (issue.type === 'impossible_value' || issue.type === 'out_of_range') {
      fix.action = 'remove';
    }

    return fix;
  };

  // ================================================================
  // Utility: apply all approved fixes and return cleaned data with full log
  // ================================================================

  DQ.applyAll = function (rows, approvedIssueIds, issues) {
    var current = rows;
    var logs = [];

    issues.forEach(function (iss) {
      if (approvedIssueIds.indexOf(iss.id) === -1) return;
      var fix = DQ.fixFromIssue(iss);
      var result = DQ.applyFix(current, fix);
      current = result.rows;
      logs.push(result.log);
    });

    return { rows: current, logs: logs, appliedCount: logs.length };
  };

  // ================================================================
  // Utility: compare before/after profiles
  // ================================================================

  DQ.compareProfiles = function (before, after) {
    var changes = [];
    before.variables.forEach(function (bv) {
      var av = after.variables.filter(function (v) { return v.id === bv.id; })[0];
      if (!av) return;
      var diffs = {};
      if (bv.missing !== av.missing) diffs.missing = { before: bv.missing, after: av.missing };
      if (bv.uniqueCount !== av.uniqueCount) diffs.uniqueCount = { before: bv.uniqueCount, after: av.uniqueCount };
      if (bv.min !== av.min) diffs.min = { before: bv.min, after: av.min };
      if (bv.max !== av.max) diffs.max = { before: bv.max, after: av.max };
      if (Object.keys(diffs).length) changes.push({ variable: bv.id, changes: diffs });
    });
    return {
      scoreBefore: before.score.score,
      scoreAfter: after.score.score,
      issuesBefore: before.summary.totalIssues,
      issuesAfter: after.summary.totalIssues,
      variableChanges: changes
    };
  };

  // ================================================================
  // Export
  // ================================================================

  if (typeof module !== 'undefined') module.exports = DQ;
  else root.DQ = DQ;

})(typeof globalThis !== 'undefined' ? globalThis : this);
