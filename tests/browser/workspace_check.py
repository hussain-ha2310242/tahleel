"""Browser check for the workspace as a new user meets it: landing, the three doors, a plan with the AI offline,
plan export, data-first analysis and work kept across a reload. The AI is unreachable on purpose (/api/chat returns 500),
so the check also proves that every step still works and says so in plain words.
Usage: start `PORT=8091 GROQ_API_KEY= node scripts/serve-local.js`, then
`python3 tests/browser/workspace_check.py [base_url] [shot_dir]`."""
import io, os, sys, zipfile, json
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8091'
SHOTS = sys.argv[2] if len(sys.argv) > 2 else None
results = []
def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (' -- ' + str(detail) if detail and not ok else ''))

CHROME = '/usr/bin/google-chrome'
with sync_playwright() as p:
    b = p.chromium.launch(**({'executable_path': CHROME, 'args': ['--no-sandbox']} if os.path.exists(CHROME) else {}))
    ctx = b.new_context(viewport={'width': 1366, 'height': 860}, accept_downloads=True)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/api/chat', lambda r: r.fulfill(status=500, content_type='application/json', body=json.dumps({'ok': False, 'error': 'GROQ_API_KEY is not set on the server.'})))
    def shot(n):
        if SHOTS:
            page.wait_for_timeout(300)
            page.screenshot(path=os.path.join(SHOTS, n + '.png'), full_page=True)

    # Landing: three jobs, no demo entry points.
    page.goto(BASE + '/', wait_until='domcontentloaded')
    check('landing offers the three jobs', page.locator('a.door').count() == 3)
    check('landing has no demo buttons', page.locator('a[href*="demo"]').count() == 0)
    shot('1-landing')

    # Home: one prompt with three actions, no demo session, no fake profile.
    page.goto(BASE + '/app/', wait_until='domcontentloaded')
    check('home shows the prompt and three actions', page.locator('#cin-t').count() == 1 and page.locator('.starter').count() == 3)
    check('no demo session on a fresh start', page.evaluate('TA.sessions().length') == 0)
    check('no fake signed-in profile', page.locator('.profile').count() == 0)

    # Plan in the chat, with the AI offline.
    page.click('.starter[data-act="door"]')
    check('Plan action asks what you want to find out', 'What do you want to find out' in page.inner_text('.hello'))
    page.fill('#cin-t', 'Does social media use affect the GPA of undergraduate students in Qatar?')
    page.press('#cin-t', 'Enter')
    page.wait_for_selector('.convo [data-act="c-subok"]')
    check('specific objectives are offered first, even offline', page.locator('.sobj.on').count() == 4)
    page.click('.convo [data-act="c-subok"]')
    check('chosen objectives appear on the canvas', page.locator('.canvas ol.subo li').count() == 4)
    for k in ['population', 'design', 'constructs', 'questions', 'flags']:
        if k == 'constructs':
            page.wait_for_selector('.convo [data-act="c-szok"]')
            check('sample size step offers a calculation', page.locator('.szres b').count() >= 1 and page.locator('#cv-size .inprog').count() == 1)
            page.click('.convo [data-act="c-szset"][data-v="proportion"]')
            check('precision calculation gives 385 for 50% within 5 points', page.locator('.szres b').first.inner_text() == '385')
            page.click('.convo [data-act="c-szok"]')
            check('consent and background come before the topics', page.locator('.convo [data-act="c-cdok"]').count() == 1 and page.locator('.convo button[data-act="confirm"][data-k="constructs"]').count() == 0)
            page.click('.convo [data-act="c-cdok"]')
        page.wait_for_selector('.convo button[data-act="confirm"][data-k="%s"]' % k)
        if k == 'population':
            check('survey canvas fills in beside the chat', page.locator('.canvas .psec').count() >= 3)
        if k == 'constructs':
            warn = page.locator('.convo .note.warn')
            check('offline reply says the topics are an example', warn.count() == 1 and 'example from another study' in warn.inner_text())
            check('no server jargon on screen', 'GROQ_API_KEY' not in page.inner_text('main'))
            shot('2-constructs-offline')
        if k == 'flags':
            check('cause-and-effect wording is flagged', page.locator('.convo .flag', has_text='Cause and effect').count() == 1)
        page.locator('.convo button[data-act="confirm"][data-k="%s"]' % k).click()
    page.wait_for_selector('.canvas .wtabs')
    check('finished steps collapse to one line each', page.locator('.done-line').count() == 8)
    check('analysis plan with conditions is in the plan', page.locator('.canvas .ap').count() >= 2 and 'If not met' in page.inner_text('.canvas'))
    check('the reply offers exports', page.locator('.convo [data-act="pexport"]').count() >= 3)
    check('plan name has no ellipsis', not page.evaluate('TA.state().name').endswith('…'))
    check('ethics section does not claim the study is fine', 'Tahleel cannot give that approval' in page.inner_text('.canvas'))
    shot('3-plan')

    # Export.
    page.click('details.menu > summary')
    with page.expect_download() as dl:
        page.click('[data-act="pexport"][data-v="xlsform"]')
    data = open(dl.value.path(), 'rb').read()
    z = zipfile.ZipFile(io.BytesIO(data))
    check('XLSForm export is a workbook with survey, choices and settings', len([n for n in z.namelist() if n.startswith('xl/worksheets/')]) == 3)
    page.click('details.menu > summary')
    with page.expect_download() as dl:
        page.click('[data-act="pexport"][data-v="csv"]')
    check('questions CSV export has a row per question', open(dl.value.path(), encoding='utf-8').read().count('\n') >= 10)
    page.click('details.menu > summary')
    page.click('[data-act="pexport"][data-v="gform"]')
    check('Google Forms export explains the steps', page.locator('.gsteps li').count() == 4)
    page.click('[data-act="closemodal"]')
    page.click('details.menu > summary')
    with ctx.expect_page() as np:
        page.click('[data-act="pexport"][data-v="doc"]')
    doc = np.value
    doc.wait_for_load_state()
    check('printable questionnaire opens with a print button', doc.locator('button', has_text='Print').count() == 1 and doc.locator('.q').count() >= 8)
    check('printed form asks consent and background before the topics', doc.inner_text('body').find('ABOUT YOU') < doc.inner_text('body').find('AI USE') if 'AI USE' in doc.inner_text('body') else True)
    doc.close()

    page.click('.canvas [data-act="wtab"][data-v="data"]')
    check('plan data tab offers upload, not synthetic data', page.locator('[data-role="w-file"]').count() == 1 and page.locator('[data-act="wgen"]').count() == 0)

    # Analyse, data first.
    page.goto(BASE + '/app/?start=analyse', wait_until='domcontentloaded')
    page.click('.convo [data-act="wtest"]')
    page.wait_for_selector('[data-role="w-kind"]')
    check('columns are inferred for checking', page.locator('[data-role="w-kind"]').count() == 25)
    shot('4-columns')
    page.fill('[data-role="w-goal"]', 'Do students who use AI more trust it more?')
    page.click('.canvas [data-act="wuse"]')
    page.wait_for_selector('.studio')
    check('data studio opens with consent and speeder checks', page.locator('.ichk', has_text='Did not consent').count() == 1 and page.locator('.ichk', has_text='Speeders').count() == 1)
    page.click('.canvas [data-act="wtab"][data-v="analysis"]')
    check('standard analyses are ready without the AI', page.locator('.sitem').count() >= 5)
    page.click('[data-act="wplan"]')
    page.wait_for_function("() => !TA.state().busy")
    check('AI failure in analysis is explained plainly', "not reachable" in page.inner_text('.sstatus') and 'GROQ' not in page.inner_text('.sstatus'))
    page.click('.canvas [data-act="wtab"][data-v="report"]')
    check('report says data-first analyses are exploratory', 'exploratory' in (page.evaluate('TA.state().report.limitations') or ''))
    shot('5-report')

    # Reload: work kept, answers not kept.
    page.wait_for_timeout(600)
    page.goto(BASE + '/app/', wait_until='domcontentloaded')
    check('recent work is listed after a reload', page.locator('.hitem').count() == 2)
    page.locator('.hitem', has_text='Do students who use AI').click()
    check('survey answers are not kept after a reload', page.evaluate('TA.state().data') is None and 'Upload test-survey.csv again' in page.inner_text('main'))

    # Improve door.
    page.goto(BASE + '/app/?start=improve', wait_until='domcontentloaded')
    check('improve opens the upload step in the chat', page.locator('.convo input[data-role="q-file"]').count() == 1 and page.locator('.convo [data-act="q-sample"]').count() == 1)

    check('no page errors', not errors, errors[:3])
    b.close()

failed = [r for r in results if not r[1]]
print('\n%d passed, %d failed' % (len(results) - len(failed), len(failed)))
sys.exit(1 if failed else 0)
