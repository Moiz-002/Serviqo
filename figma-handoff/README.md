# Serviqo Figma handoff

Open `output/Serviqo-Figma-Handoff.zip` for the four separate design files, SVGs, screen references, licensed fonts and screen index. See `Start Here.md` inside the package for Figma instructions.

## Build on Windows

Run these commands in PowerShell from the web repository. The Flutter project should be alongside it as `../serviqo-app-main`. Use the Python environment already provided by the FYP pilot.

```powershell
& fyp-demo/.venv/Scripts/python.exe -m pip install pymupdf pillow opencv-python-headless fastjsonschema
npm install --prefix figma-handoff/.runtime/schema @sketch-hq/sketch-file-format@6.5.0
New-Item -ItemType Directory -Force figma-handoff/.runtime/native | Out-Null
$env:AI_SERVICE_URL = 'http://127.0.0.1:1'
node fyp-demo/run.cjs test --config ../figma-handoff/source/web.config.cjs
Remove-Item Env:AI_SERVICE_URL

$capture = Join-Path (Resolve-Path ../serviqo-app-main) 'test/serviqo_figma_capture_test.dart'
$env:SERVIQO_DOC_FIGURES = (Resolve-Path figma-handoff/.runtime/native).Path
& fyp-demo/.venv/Scripts/python.exe figma-handoff/source/native-prepare.py $capture
Push-Location ../serviqo-app-main
try { flutter test --no-pub test/serviqo_figma_capture_test.dart }
finally { Pop-Location; Remove-Item -LiteralPath $capture; Remove-Item Env:SERVIQO_DOC_FIGURES }

& fyp-demo/.venv/Scripts/python.exe figma-handoff/source/build.py
& fyp-demo/.venv/Scripts/python.exe figma-handoff/source/verify.py
```

`SERVIQO_DESIGN_ONLY` accepts a comma-separated list of web slugs for targeted recaptures. The Flutter capture extends the existing fixture runner in `docs/section-4.5/capture.mobile.dart`. The web capture uses the pilot’s isolated development backend and dummy database. Keep `SERVIQO_DOC_FIGURES` pointed at `.runtime/native` during this build.

The package includes the Figtree font files checked into the Flutter app. To include Noto Naskh Arabic when rebuilding, place the [Google Fonts source TTF and OFL license](https://github.com/google/fonts/tree/main/ofl/notonaskharabic) in `.runtime/fonts` before packaging.
