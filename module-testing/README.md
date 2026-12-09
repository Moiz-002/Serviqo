# Serviqo module testing and presentation videos

**COMSATS University Islamabad · Department of Computer Science**  
**FYP 100% Implementation**

Open `output/videos` for the presentation MP4s. Open `output/reports/index.html` to see the checks and media verification by module. The sidecar captions are in `output/subtitles`, individual narration clips are in `output/audio`, and the Playwright raw sessions and proof frames are in `output/raw`.

## Run from PowerShell

Run these commands from the web project. The Flutter project lives beside it as `../serviqo-app-main`. The existing authentication pilot supplies Playwright, FFmpeg discovery, font assets and the isolated browser server runner.

```powershell
node module-testing/test-modules.cjs
node module-testing/test-modules.cjs flutter

$env:AI_SERVICE_URL = 'http://127.0.0.1:1'
$env:ASSISTANT_AI_ENABLED = 'false'
$env:PRICING_AI_ENABLED = 'false'
node fyp-demo/run.cjs test --config ../module-testing/playwright.config.cjs

$env:SERVIQO_MODULE_RECORD = '1'
node fyp-demo/run.cjs test --config ../module-testing/playwright.config.cjs
Remove-Item Env:SERVIQO_MODULE_RECORD, Env:AI_SERVICE_URL, Env:ASSISTANT_AI_ENABLED, Env:PRICING_AI_ENABLED

& fyp-demo/.venv/Scripts/python.exe module-testing/narration.py
& fyp-demo/.venv/Scripts/python.exe module-testing/produce.py
& fyp-demo/.venv/Scripts/python.exe module-testing/produce.py --verify-only
```

The Node suite accepts individual IDs, for example `node module-testing/test-modules.cjs 06 08`. The narration and video scripts accept IDs, for example `produce.py 07 11`. Set `SERVIQO_RECHECK=1` and use `-g M11-WEB` with Playwright to save a targeted rerun separately. Video production uses the latest available per-module result. For a fresh full run, use the full suite and archive the preceding rerun report first.

## Evidence and review

- The Playwright recording uses a local Next.js instance, isolated Express and ephemeral MongoDB, synthetic credentials and real assertions. The functional mode leaves out capture pauses and video. Browser scenes with a reference image are identified on screen.
- Mobile scenes replay actual Flutter widget captures with fixture data. `flutter.json` records separate client and widget checks. The Module 7 shared API test exercises the Flutter-style bearer session, posting, bids, messaging, and completion on the local backend.
- The gateway integration suite uses controlled responses. No payment is processed. Identity and image upload coverage depends on test fixtures. Playback shows only synthetic data. The recommendation, pricing and assistant tests identify local rules, controlled responses and unavailable live dependencies. External voice and push delivery require separately configured services.
- The Python AI rule and fallback tests have a separate JUnit report at `output/reports/ai-rules.xml`. Their provider integrations use stand-ins. The mobile API suite records the Firebase device-registration response separately from Flutter widget outcomes.
- For an independent review, compare the counts on each conclusion card with `reports/summary.json`, then inspect the named cases in the HTML and JSON files. Use the per-video media JSON to check caption ranges and 1080p, 30 FPS, H.264/AAC metadata. Inspect the Flutter fixtures and browser videos separately when checking the scope of each claim.

The videos use Flutter widget screenshots and fallback browser reference images generated for the design handoff. Regenerate those fixtures using the capture commands in `figma-handoff/README.md` if the source screens change.

## Live browser demo

```powershell
node fyp-demo/run.cjs test --config ../module-testing/playwright.config.cjs --headed --workers 1 --grep 'M03-WEB' --reporter=list
```

`--reporter=list` prints the demo result in PowerShell and preserves the saved presentation reports. A `Mongod internal error (fassert() failure)` at startup can occur when the temporary drive is full. Use `Get-PSDrive C` to check available space when Windows stores `%TEMP%` on C:. The in-memory test harness still creates temporary MongoDB files. Allow it to finish before starting the next run so it can clean up those files.
