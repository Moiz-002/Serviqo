# Serviqo web authentication pilot

COMSATS University Islamabad · Department of Computer Science · FYP 100% Implementation

The pilot tests Module 1 on the Serviqo web app. The two Playwright runs use disposable users, the real Express handlers, Next.js and a temporary local MongoDB. The video shows six of the ten checks. The MP4 includes burned-in English captions and an optional English subtitle track. An SRT is also available.

## Windows PowerShell setup

From the Serviqo repository root, install the project dependencies if they are missing. Node.js 20 or later, npm, and Python 3 are required.

```powershell
npm ci --prefix backend
npm ci --prefix frontend
Set-Location fyp-demo
npm ci
$env:PLAYWRIGHT_SKIP_BROWSER_GC = '1'
npm exec playwright -- install chromium --only-shell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
winget install --id Gyan.FFmpeg --exact --source winget
```

The runner uses installed frontend and backend dependencies. FFmpeg and FFprobe can be on PATH or in the WinGet links directory. The first test run may download a MongoDB binary through the project's existing harness. Browser setup and Edge neural narration require an internet connection.

## Run the pilot

```powershell
npm run pilot
```

From `fyp-demo`, run individual stages as needed.

| Command | Output and inputs |
| --- | --- |
| `npm test` | Runs all ten cases without video or presentation pauses. Writes functional HTML and JSON reports. |
| `npm run narration` | Generates WAV scene clips and MP3 cues with Edge TTS. Measures WAV lengths and writes word timings. Set a different voice with `npm run narration -- --voice en-US-AvaNeural`. |
| `npm run record` | Reruns the six on-screen cases with the existing narration timings. Writes 1920×1080 Playwright WebMs, cue logs and recording reports. |
| `npm run build` | Uses the existing reports, recordings, scene definitions and speech marks to build the MP4, timed WAVs and SRTs. |
| `npm run qa` | Checks reports, codecs, dimensions, frame rate, runtime, audio level and English caption timings. Saves one full-resolution frame per scene. |

After editing narration, regenerate narration and record again so the browser actions use the new timings. A build requires successful recordings for every narrated case because the narration describes passing assertions.

The logout and guest edits use the AuthShell background to identify the visible sign-in screens and shorten loading waits. If the authentication palette or layout changes, check these scenes in the QA frames and adjust the sampled gutter if necessary.

## Test inventory

| ID | Evidence checked | Video |
| --- | --- | --- |
| AUTH-01 | Empty login fields show specific messages, focus the identifier, and make zero login requests. | Yes |
| AUTH-02 | A known account with a wrong password returns 401, shows an error and gets no session. | Yes |
| AUTH-03 | Customer reaches the customer dashboard, stays signed in after reload and has an HttpOnly token. | Yes |
| AUTH-04 | Worker reaches the worker dashboard, is redirected back from customer/admin pages, and receives 403 from the admin API. | Yes |
| AUTH-05 | Sign out clears both browser cookies. The protected page redirects to login and the profile API returns 401. | Yes |
| AUTH-06 | Fresh guests are redirected to the appropriate login for customer, worker and admin pages. Private APIs return 401. | Yes |
| AUTH-07 | Customer registration rejects a weak password, blocks login until verification and consumes the successful OTP. | Report |
| AUTH-08 | Worker registration checks the same gates and sends the verified user to onboarding. | Report |
| AUTH-09 | Reset rejects incorrect OTPs and weak passwords, consumes the code, rejects the old password and accepts the new one. | Report |
| AUTH-10 | The public login rejects admin credentials, and admin sign-in requires the authenticator step before access. | Report |

## Targeted implementation notes

- The web routes are `/login`, `/signup`, `/verify`, `/login-otp`, `/forgot-password`, `/reset-password` and `/admin/login`. The worker, customer and admin dashboards use separate role routes. Worker registration continues to `/onboarding`.
- Express mounts authentication under `/api/auth`. The suite uses `/signup`, `/check-availability`, `/verify-otp`, `/login`, `/logout`, `/forgot-password`, `/reset-password`, `/admin-login/verify-credentials` and `/admin-login`. Protected checks use `GET /api/user/me` and `GET /api/admin/analytics`. The phone-code login and resend endpoints exist separately.
- Web sessions use a signed seven-day JWT in an HttpOnly cookie. The frontend includes role-marker middleware and dashboard layouts that check `/api/user/me` before rendering private content. Express verifies the JWT and applies role checks on protected APIs. Logout clears the browser cookies. This suite checks post-logout access with that browser.
- Login accepts email or Pakistani mobile number and requires a password of at least eight characters on the web form. Signup requires name, Pakistani mobile number and password. Email is optional. Signup and reset require eight or more characters including an uppercase letter, a digit and a special character. Account verification uses a six-digit code. Admin uses a separate authenticator code.
- `run.cjs` reuses `backend/e2e/helpers.js` and forces the temporary local database path. It prepares an ignored Next.js snapshot on a loopback port with the same Figtree and Noto Naskh Arabic typefaces loaded locally and the development indicator hidden. The production environment files and real accounts are outside the test run.
- Local development supplies the OTP for tests with WhatsApp disabled. Live WhatsApp, phone-code sign-in, mobile clients, production HTTPS cookie attributes and server-side revocation of copied tokens are outside the verified scope.

## Artifact map

| Location relative to `fyp-demo` | Contents |
| --- | --- |
| `tests/authentication.spec.cjs` | Playwright browser and API tests |
| `lib/presentation.cjs` | Cursor, click highlights, timed typing and browser capture |
| `scenes.json` | Scene order, test IDs, report evidence labels and English narration |
| `lib/cards.cjs`, `production.py` | Branded title cards, narration generation, captions, rendering and media checks |
| `output/reports/{functional,recording}` | HTML and JSON reports for each run |
| `output/audio` | Scene WAVs, synchronized WAVs, MP3 cues and speech timings |
| `output/raw` | Six native browser recordings and their timing logs |
| `output/subtitles` | Per-scene SRTs and the combined English SRT |
| `output/final` | MP4, FFprobe metadata and the scene timeline |
| `output/qa` | Media checks and representative frames |

Generated media and reports remain local under the ignored `output` directory. `REVIEWER-HANDOFF.md` records what to check before approval.
