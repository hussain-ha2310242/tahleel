# Tahleel (تحليل)

A research-design workspace for education, social science and public health researchers in Qatar and the Gulf.

- **v0.1, objective to plan:** population, sampling design, constructs, questions with response types and times, flags, optional consent and demographics, and a form preview in English or Arabic. Each step is confirmed by the researcher.
- **v0.2, data to report:** synthetic or uploaded data, rule-based checks, analysis chosen by an agent from a tested module pool, and a report whose numbers all come from computed results.
- **v0.4, review an existing questionnaire:** upload Word, XLSForm, CSV or text; 24 rule checks plus an AI expert review (QAS-99) and a simulated cognitive interview; suggested rewrites that are re-checked by the rules and applied only when accepted; export to XLSForm, CSV, a review report, or a Tahleel plan.

- **Workspace cleanup (Nov 2026):** three doors (plan, improve, analyse) instead of demo entry points; plan export to XLSForm, a Google Forms script, a printable document and CSV; data-first analysis (columns inferred from any CSV, including Google Forms tick boxes, then confirmed); plain messages when the AI is offline; plans, reviews and analysis set-ups kept in the browser across reloads (survey answers are not kept).

- `/` landing page with the three jobs
- `/app/` workspace. `?start=plan`, `?start=improve` and `?start=analyse` open a job directly; `?review=1` opens the questionnaire review, `?review=sample` loads a sample with planted problems. Developer routes: `?demo=1` (or `/demo`) opens the demo plan and `?dev=1` shows synthetic-data and test-file buttons.
- `/api/chat` Groq proxy. The browser never sees the key.

## How analysis works (v0.2)

- Statistics run in the browser (`site/app/stats.js`, `site/app/pool.js`). No respondent data is sent to Groq.
- Groq is the agent: it picks modules from the pool and sets their variables. It never writes code. Every choice is validated against the pool and the data columns, and you can edit it.
- Each module checks its assumptions (Shapiro-Wilk, Levene, expected counts) and picks the test from a fixed decision table, documented at the top of `pool.js`. A test set by hand that differs from the rule is flagged.
- Pool (14 modules): describe, multiple-choice summary, summary by group, reliability (Cronbach's alpha), normality, compare two groups (Student, Welch, Mann-Whitney), compare three or more groups (ANOVA, Welch ANOVA, Kruskal-Wallis, with Holm-adjusted follow-ups), paired, one-sample, two categorical variables (chi-square, Fisher), correlation (Pearson, Spearman), correlation matrix, linear regression (HC3 when needed), logistic regression.
- Confirmatory tests are Holm-adjusted together. The report story is written by Groq from the results only; any number not found in the results is rejected.

## How questionnaire review works (v0.4)

- **Upload.** `.docx`, XLSForm `.xlsx` (Kobo, ODK, SurveyCTO), the Tahleel CSV template, `.txt`, or pasted text. Files are read in the browser (`q-office.js` unzips Office files with no library). Only question text and options go to Groq.
- **Structure.** A deterministic reader (`q-parse.js`) splits text into items, options, sections and blocks. For text and Word files Groq also proposes a split (`q_structure`); every item and option must appear word for word in the file, or the reply is rejected. The AI split is offered, never applied silently. Items from WHO-5, PHQ-9 and GAD-7 are recognised and locked.
- **Rules.** `q-rules.js` runs 24 checks (R1 to R24), each mapped to a QAS-99 code: double-barrelled, leading and loaded wording, negatives, length, reading level, vague words, missing time periods, absolutes, abbreviations, agree/disagree format, overlapping or gapped ranges, missing options, unbalanced scales, end-only labels, scale direction changes, missing "don't know", sensitive topics and their placement, long blocks, one-item sections, near duplicates, broken skip logic, length, and answer types that do not fit. Thresholds are in `q-schema.js`.
- **AI review.** Two passes: an expert review with QAS-99 codes (`q_appraise`) and a simulated cognitive interview (`q_cognitive`). Each runs three times; a flag is kept when at least two runs agree. A flag whose quoted evidence is not in the question is dropped. Rule and AI flags on the same item and QAS step are shown as one "Rule + AI" flag.
- **Improve.** `q_rewrite` suggests new wording, new options, or a split. The rules re-check every suggestion and show which flags it clears and any new warning. Nothing changes until you accept (or edit and accept).
- **Outputs.** XLSForm, CSV, a printable review report with every change, open and dismissed flag, and the full AI use log, or "Open as a plan" (sections become constructs).
- **Checks.** `node --test tests/unit/*.test.js` (rules with 4 or more positive and negative cases each, parsers on Word and XLSForm fixtures, contracts, merge and exports). `node scripts/q-benchmark.js` scores the rules on `tests/golden/q-benchmark.json` (60 seeded problems, 20 well-formed controls); add `--ai` with the local server running to score the AI passes. `python3 tests/browser/q_review_check.py` runs the whole flow in Chrome with Groq mocked.

## How the workspace is checked as a new user meets it

`python3 tests/browser/workspace_check.py` walks the landing page, the three doors, a plan with the AI offline, every plan export, a data-first analysis of `site/app/samples/test-survey.csv`, and a reload (work kept, answers not). `tests/unit/data-first.test.js` covers column inference, tick-box expansion, the exports and the cause-and-effect check.

## Validation

`python3 tests/golden/make_reference.py` builds fixed datasets and reference values with scipy and statsmodels; `node tests/golden/check.js` compares the JavaScript statistics with them (121 values, tolerance one part in a million).

## Layout

| Path | What it is |
|---|---|
| `site/index.html` | Landing page |
| `site/app/` | Workspace: `index.html`, `app.css`, `app-state.js` (state and Groq calls), `app-view.js` (plan rendering), `app-work.js` (data, analysis, report), `app-main.js` (events) |
| `site/app/stats.js`, `pool.js`, `data.js` | Statistics library, analysis module pool, data dictionary (from a plan or inferred from a file), synthetic data, CSV, checks |
| `site/app/plan-export.js` | Plan export: XLSForm, Google Forms Apps Script, printable questionnaire, CSV |
| `site/app/q-*.js`, `q-review.css` | Questionnaire review: schema (`q-schema`), Office reader and writer (`q-office`), parsers (`q-parse`), rules (`q-rules`), merge and export (`q-merge`), sample (`q-sample`), UI (`q-review-ui`) |
| `tests/golden/` | Reference values from scipy/statsmodels and the comparison script. Not deployed. |
| `site/assets/` | Shared tokens (`base.css`), icons, defaults, rules and Arabic form text (`common.js`) |
| `netlify/functions/chat.js` | Groq proxy with schema validation and retries |
| `netlify.toml` | Publish `site`, functions folder, redirects, headers |
| `scripts/serve-local.js` | Local server, no Netlify needed |
| `scripts/check-groq.js`, `scripts/test_groq.py` | Key, model and end-to-end checks |
| `archive/` | Earlier UI drafts, brainstorm and notes. Not deployed. |

## Run locally

Needs Node 20 or newer.

1. Create `.env` from `.env.example` and set `GROQ_API_KEY`. The file is git-ignored.
2. `node scripts/serve-local.js`, then open http://localhost:8080. Stop with Ctrl+C.
3. `python3 scripts/test_groq.py` checks the key, the models on your account, JSON replies, and (while the server runs) a real planning call.

If port 8080 is busy, an older server is still running: `lsof -ti :8080 | xargs kill`.

## Groq

- Model: `openai/gpt-oss-120b` (low reasoning effort, JSON mode). On HTTP 400 or 404 it falls back to `openai/gpt-oss-20b`. Set `GROQ_MODEL` to change it.
- Groq is called only when starting a plan, reviewing a questionnaire (structure, appraisal, cognitive interview, rewrite), moving to the next stage, sending a prompt, regenerating, asking in the plan chat, switching the form preview to Arabic, planning analyses, or writing the report story. Manual edits, data generation, checks and statistics never call Groq.
- Each request has a 9 second budget on Netlify (its synchronous function limit is 10 seconds) and 25 seconds locally. Override with `GROQ_BUDGET_MS`.
- Invalid replies are retried once with the validation error. A dropped connection is retried once. If Groq is unavailable, the stage loads starter content and says why.

## Deploy on Netlify

1. Push the repo to GitHub. In Netlify: Add new site, Import from Git.
2. Build settings come from `netlify.toml`: no build command, publish `site`, functions `netlify/functions`.
3. Site configuration, Environment variables: add `GROQ_API_KEY` (and optionally `GROQ_MODEL`).
4. Deploy.

Before deploying, rotate the Groq key if it was ever shared, and keep `.env` out of git (`.gitignore` covers it).

Later, the same request and reply contract moves to a Supabase Edge Function, with sign-in and saved plans.
