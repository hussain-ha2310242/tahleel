"""Browser check for the questionnaire review (v0.4).
Groq is mocked at /api/chat, so the check runs offline and is repeatable.
Usage: start `PORT=8091 node scripts/serve-local.js`, then `python3 tests/browser/q_review_check.py [base_url] [shot_dir]`."""
import json, re, sys, os, io, zipfile
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8091'
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
FIX = os.path.join(os.path.dirname(__file__), '..', 'fixtures')
results = []
def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (' -- ' + str(detail) if detail and not ok else ''))

def mock(route):
    body = json.loads(route.request.post_data or '{}')
    ins, st = body.get('instruction'), body.get('state') or {}
    data = None
    if ins == 'q_structure':
        src = st.get('source', '')
        qs = [l.split('. ', 1)[1] for l in src.split('\n') if re.match(r'^\d+\. ', l)]
        data = {'items': [{'text': q, 'options': [], 'section': '', 'type': ''} for q in qs[:5]]}
    elif ins in ('q_appraise', 'q_cognitive'):
        flags = []
        for it in st.get('items', []):
            t = it['text'].lower()
            if ins == 'q_appraise' and 'speed and accuracy' in t:
                flags.append({'item': it['id'], 'code': '4c', 'span': 'speed and accuracy', 'reason': 'Two qualities in one question.', 'stage': '', 'pass': 'appraise'})
            if ins == 'q_appraise' and 'lecturers' in t:
                flags.append({'item': it['id'], 'code': '5a', 'span': '', 'reason': 'Students may not know what all lecturers do.', 'stage': '', 'pass': 'appraise'})
            if ins == 'q_cognitive' and 'hours' in t:
                flags.append({'item': it['id'], 'code': '5c', 'span': 'hours', 'reason': 'I would have to guess a total.', 'stage': 'retrieval', 'pass': 'cognitive'})
        data = {'flags': flags, 'dropped': 0}
    elif ins == 'q_rewrite':
        it = st.get('item', {})
        if 'speed and accuracy' in it.get('text', ''):
            data = {'split': [{'text': 'How satisfied are you with the speed of ChatGPT?', 'options': ['Very dissatisfied', 'Dissatisfied', 'Neither satisfied nor dissatisfied', 'Satisfied', 'Very satisfied']},
                              {'text': 'How satisfied are you with the accuracy of ChatGPT?', 'options': ['Very dissatisfied', 'Dissatisfied', 'Neither satisfied nor dissatisfied', 'Satisfied', 'Very satisfied']}],
                    'meaning_before': 'Satisfaction with ChatGPT.', 'meaning_after': 'Satisfaction with speed and with accuracy, separately.', 'note': 'Split into two balanced questions.'}
        else:
            data = {'text': 'In the past 7 days, ' + it.get('text', 'how many days?')[0].lower() + it.get('text', '')[1:], 'meaning_before': 'Before.', 'meaning_after': 'After, with a period.', 'note': 'Added a time period.'}
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'data': data}))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    page.route('**/api/chat', mock)
    def shot(n):
        if SHOTS:
            page.wait_for_timeout(450)
            page.screenshot(path=os.path.join(SHOTS, n + '.png'), full_page=True)

    page.goto(BASE + '/app/')
    page.click('[data-act="q-open"]')
    check('home button opens the upload step', page.locator('input[data-role="q-file"]').count() == 1)
    shot('1-upload')

    page.click('[data-act="q-sample"]')
    page.wait_for_selector('.qitem')
    check('sample parses into 18 items', page.locator('.qitem').count() == 18, page.locator('.qitem').count())
    check('PHQ-9 items are locked', page.locator('.qitem.locked').count() == 2)
    page.wait_for_selector('.qnote.qalt', timeout=8000)
    check('AI structure difference is offered, not applied', page.locator('.qitem').count() == 18 and 'Use the AI split' in page.inner_text('.qnote.qalt'))
    shot('2-structure')
    page.click('[data-act="q-keep"]')

    # Edit a question text and an option list in the structure table.
    page.fill('.qitem >> nth=2 >> textarea.qtext', 'What is your gender?')
    page.locator('.qitem >> nth=2 >> input.qopts').fill('Male | Female | Prefer not to say')
    page.locator('.qitem >> nth=2 >> input.qopts').dispatch_event('change')
    check('option edit is kept', page.locator('.qitem >> nth=2 >> input.qopts').input_value() == 'Male | Female | Prefer not to say')

    page.click('button.btn-dark[data-act="q-go"][data-k="context"]')
    check('about step asks only purpose, respondents and wording level', page.locator('text=Wording for').count() == 1 and page.locator('.qadv').count() == 0)
    shot('3-context')
    page.click('.convo [data-act="q-run"]')
    page.wait_for_selector('.convo [data-act="c-rvgo"]', timeout=20000)
    shot('4-review')
    flags = page.evaluate("TA.state().review.flags")
    check('review finds rule flags', len(flags) >= 25, len(flags))
    check('AI flag merged with rule as Rule + AI', any(f['source'] == 'both' for f in flags))
    check('AI-only flags kept with 3/3 agreement', sum(1 for f in flags if f['source'] == 'ai' and f.get('agree') == 3) >= 2)
    check('canvas shows the questionnaire with problem counts, not a list of cards', page.locator('.canvas .rvi').count() == 18 and page.locator('.canvas .qcard').count() == 0)

    # One question at a time: keep the first ones until the double-barrelled question, use its split.
    page.click('.convo [data-act="c-rvgo"]')
    for _ in range(20):
        page.wait_for_selector('.convo .rvcard')
        if 'speed and accuracy' in page.inner_text('.convo .rvcard'): break
        page.wait_for_function("() => document.querySelector('.convo [data-act=\"c-rvuse\"]') || document.querySelector('.convo .rvcard .note')", timeout=20000)
        page.click('.convo [data-act="c-rvkeep"]')
    check('chat shows one question card at a time', page.locator('.convo .rvcard').count() == 1)
    page.wait_for_selector('.convo .rvnew')
    shot('5-improve')
    check('split suggestion shows two questions', page.locator('.convo .rvnew > p:not(.rvo)').count() == 2)
    page.click('.convo [data-act="c-rvuse"]')
    check('using the fix replaces one item with two', page.evaluate("TA.state().review.items.length") == 19)
    check('kept questions are logged as rejected', page.evaluate("TA.state().review.log.some(l => /rejected the rewrite/.test(l.detail))"))

    # Exports
    with page.expect_download() as d:
        page.click('.canvas [data-act="q-xlsform"]')
    data = open(d.value.path(), 'rb').read()
    z = zipfile.ZipFile(io.BytesIO(data))
    check('XLSForm download is a workbook with survey, choices, settings', 'xl/worksheets/sheet3.xml' in z.namelist())
    with page.expect_download() as d2:
        page.click('.canvas [data-act="q-csv"]')
    csv = open(d2.value.path(), encoding='utf-8').read()
    check('CSV download contains the split questions', 'accuracy of ChatGPT' in csv and 'speed of ChatGPT' in csv)
    with ctx.expect_page() as pop:
        page.click('.canvas [data-act="q-report"]')
    rep = pop.value
    rep.wait_for_load_state()
    rtxt = rep.inner_text('body')
    check('report has changes, open flags and the AI log', 'Changes' in rtxt and 'Open flags' in rtxt and 'AI expert review' in rtxt)
    if SHOTS: rep.screenshot(path=os.path.join(SHOTS, '7-report.png'), full_page=True)
    rep.close()

    page.click('.canvas [data-act="q-plan"]')
    page.wait_for_selector('.doc, .plan, main.is-plan', timeout=5000)
    check('open as plan creates a plan with the sections as constructs', page.evaluate("TA.state().view === 'plan' && TA.state().constructs.length === 4"))
    shot('8-plan')

    # Word upload
    page.goto(BASE + '/app/?review=1')
    page.wait_for_selector('input[data-role="q-file"]', state='attached')
    page.set_input_files('input[data-role="q-file"]', os.path.join(FIX, 'clinic.docx'))
    page.wait_for_selector('.qitem')
    check('Word upload parses 7 items', page.locator('.qitem').count() == 7, page.locator('.qitem').count())
    page.goto(BASE + '/app/?review=1')
    page.wait_for_selector('input[data-role="q-file"]', state='attached')
    page.set_input_files('input[data-role="q-file"]', os.path.join(FIX, 'health-xlsform.xlsx'))
    page.wait_for_selector('.qitem')
    check('XLSForm upload parses 6 items', page.locator('.qitem').count() == 6)
    page.goto(BASE + '/app/?review=1')
    page.wait_for_selector('input[data-role="q-file"]', state='attached')
    page.set_input_files('input[data-role="q-file"]', {'name': 'scan.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4'})
    page.wait_for_selector('.qerr')
    check('PDF gets a clear message', 'paste it' in page.inner_text('.qerr'))

    # Rules-only mode with the AI off, and the AI unavailable.
    page.unroute('**/api/chat')
    page.route('**/api/chat', lambda r: r.fulfill(status=502, content_type='application/json', body=json.dumps({'ok': False, 'error': 'Groq rate limit reached. Wait a minute and try again.'})))
    page.goto(BASE + '/app/?review=sample')
    page.wait_for_selector('.qitem')
    page.click('button.btn-dark[data-act="q-go"][data-k="context"]')
    page.click('.convo [data-act="q-run"]')
    page.wait_for_selector('.convo [data-act="c-rvgo"]', timeout=60000)
    check('AI failure falls back to rule flags with a message', 'built-in checks still ran' in page.inner_text('.convo') and page.evaluate("TA.state().review.flags.length") >= 25)
    shot('9-ai-unavailable')

    check('no console errors', not errors, errors[:3])
    b.close()

failed = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(failed), len(failed)))
sys.exit(1 if failed else 0)
