# Serviqo Assistant (Module 11)

An AI assistant for customers and workers on web and mobile. It supports English
and Urdu, typed or spoken. It helps users discover services, prepare, edit or
cancel job requests, check jobs and bids, and find their way around Serviqo.
Every change needs an explicit user confirmation.

## How it works

```
Web widget / Flutter app
  │ voice clip ──► POST /api/assistant/transcribe ──► AI service ──► Gemini (speech → text)
  │ text ────────► POST /api/assistant/message
  ▼
Express backend (auth + role checks, conversation history)
  │  ① asks the AI service to plan: reply directly, or call tools
  │  ② runs the requested tools itself, as the signed-in user
  │  ③ sends tool results back; Gemini writes the reply
  ▼
reply + data cards (+ pending action) ──► client shows a confirmation card
  │
  └─ user taps Confirm ──► POST /api/assistant/confirm ──► job created / updated / cancelled
     (spoken replies: POST /api/assistant/speak ──► Gemini TTS ──► WAV)
```

* **Gemini never touches the database.** It only names tools. The backend runs
  them with `req.user`, so customers only see their own jobs. Workers see open
  jobs and their own bids. Admins cannot use the assistant (FE-6, FE-8).
* **Nothing changes without confirmation (FE-9).** `draft_job_request`,
  `draft_job_update` and `draft_job_cancel` only store a pending
  `AssistantAction`, valid for 15 minutes. `POST /confirm` claims it atomically,
  so a double tap cannot submit twice, and applies it through the same
  validation as the job form (`services/jobs.js`). A short "yes"/"ہاں" or
  "no"/"نہیں" reply to an open card is matched by fixed rules, never by the
  model.
* **Graceful degradation.** If Gemini or the AI service is unavailable, a
  deterministic English/Urdu rules engine answers. It handles the same data
  questions, navigation help and multi-turn job drafting; the response's `mode`
  is `"rules"` in that case.
* **Prompt-injection hardening.** The prompt marks user text and tool results
  as untrusted data. The AI service drops any tool the role was not offered, and
  the backend re-checks the role and ownership on every tool call. Contact
  details (phone, email, CNIC) are redacted before text reaches Gemini.

## Models and APIs

| Job | Default | Setting |
|---|---|---|
| Chat planning and replies | `gemini-3.5-flash-lite` (Interactions API, JSON schema output) | `GEMINI_MODEL`, `GEMINI_ASSISTANT_THINKING=low` |
| Speech → text | same model with audio input | `GEMINI_TRANSCRIBE_MODEL`, `GEMINI_TRANSCRIBE_THINKING=minimal` |
| Text → speech | `gemini-2.5-flash-preview-tts`, voice `Kore` | `GEMINI_TTS_MODEL`, `GEMINI_TTS_VOICE` |

Measured live (Dec 2026, Windows dev machine → Gemini):

* A planning call takes about 2.5 s with `low`/`minimal` thinking. The default
  thinking level took 5–24 s with no quality gain on these tasks.
* A chat turn that needs data makes two Gemini calls (plan + reply), typically
  5–8 s with occasional spikes. Answers that need no tools take about 2.5 s.
* Transcribing a 3 s clip takes 2–8 s. Speech synthesis takes 4–6 s and is
  cached in memory for 6 hours.
* Urdu transcription explicitly requests Perso-Arabic script. Without that rule
  Gemini sometimes answered in Devanagari (Hindi script).

The web widget uses the free on-device voice for English when the browser has
one, and Gemini TTS for Urdu, since few devices ship an Urdu voice.

## API (all require a customer or worker session: cookie or `Authorization: Bearer`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/assistant/config` | Languages, voice availability and limits, categories, suggested prompts for the role |
| POST | `/api/assistant/message` | `{ text, language: en\|ur\|auto, inputMode: text\|voice, conversationId?, pagePath? }` → `{ conversationId, language, reply, data?, pendingAction, mode }` |
| POST | `/api/assistant/confirm` | `{ actionId, confirmed: true\|false }` → `{ status, message, job? }`. Errors: 404 not yours, 409 already handled, 410 expired |
| POST | `/api/assistant/transcribe` | multipart field `audio` (+ `language`), or JSON `{ audioBase64, mimeType, language }` → `{ text, language }` |
| POST | `/api/assistant/speak` | `{ text, language }` → `{ audioBase64, mimeType: "audio/wav" }`; add `?format=binary` for raw WAV bytes |
| GET | `/api/assistant/conversations` | Recent conversations |
| GET | `/api/assistant/conversations/:id?before=&limit=` | Message history (with data cards) and any open pending action |
| DELETE | `/api/assistant/conversations/:id` | Delete a conversation and cancel its pending action |

`data` may contain `jobs`, `bids`, `draft` and `navigation` (each entry has a
web `path` and a platform-neutral `screen` key that the Flutter app maps to its
own routes).

Audio: up to 2 MB (about 60 s at typical voice bitrates) in `audio/mp4`
(m4a/AAC), `aac`, `wav`, `mpeg`, `ogg`, `webm`, `flac`, `3gpp` or `amr`.
Recordings labelled `application/octet-stream` are recognised by file
extension. Audio is forwarded to Gemini and never stored.

Rate limits per user: 20 messages/min (`ASSISTANT_MESSAGES_PER_MINUTE`) and 12
voice calls/min (`ASSISTANT_VOICE_PER_MINUTE`). Over the limit the API answers
`429 { code: "RATE_LIMITED" }` with a `Retry-After` header.

## Data

`AssistantConversation` (with the in-progress `draft`), `AssistantMessage`
(user, assistant and tool-audit rows; `data` lets clients re-render cards) and
`AssistantAction` (pending, confirmed, cancelled or failed). Actions are kept 30
days as an audit trail (TTL on `purgeAt`). These are separate from
customer–worker messaging. Each turn writes one `assistant_turn` JSON log line
(mode, tools, latencies; no message text) for monitoring.

## Running and testing

```powershell
cd backend
npm run ai:dev          # AI service on 127.0.0.1:8001 (needs GEMINI_API_KEY)
npm run dev             # API
npm test                # unit tests
npm run test:e2e        # E2E with a stand-in AI service (no Gemini calls)
# Live Gemini E2E (uses your API quota):
$env:ASSISTANT_LIVE_E2E="1"; node --test e2e/module11.live.test.js
```

Python tests: `backend\ai_service\.venv\Scripts\python.exe -m pytest backend\ai_service\tests -q`
(run from the repository root).
