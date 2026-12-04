# Serviqo API for the Flutter app

The web app and the Flutter app share one backend. Everything below works the
same for both. The only difference is how the session token is carried.

Base URL: `https://<api-host>/api` · JSON everywhere · errors are always
`{ "error": "message" }` (plus `"code"` for some), with a meaningful HTTP status.

## 1. Authentication

Browsers get an httpOnly cookie. Native apps cannot read that cookie, so send
this header on the auth calls:

```
X-Client-Platform: flutter        (also accepted: mobile, android, ios)
```

and the response includes the JWT:

```json
{ "message": "Login successful", "token": "<jwt>", "tokenType": "Bearer", "expiresIn": 604800,
  "user": { "_id": "...", "name": "...", "role": "customer" } }
```

Store it in secure storage (`flutter_secure_storage`) and send it on every request:

```
Authorization: Bearer <jwt>
```

| Flow | Calls |
|---|---|
| Sign up | `POST /auth/signup {name, phone, password, role}` → `userId`; OTP arrives on WhatsApp → `POST /auth/verify-otp {userId, otp}` → token |
| Password login | `POST /auth/login {identifier: phone or email, password}` → token (403 with `userId` if the account is not verified) |
| OTP login | `POST /auth/request-login-otp` → `POST /auth/verify-login-otp` → token |
| Restore session | `GET /user/me` (401 = token expired, sign in again) |
| Sign out | discard the token; `DELETE /notifications/device-token {token}` |

Tokens last 7 days. A suspended account gets `403` on every call. Phone numbers
may be sent as `3001234567`, `03001234567` or `+923001234567`.

## 2. Push notifications

After login register the FCM token, and again whenever it refreshes:

```
POST /notifications/device-token   { "token": "<fcm token>", "platform": "android" | "ios" }
```

Notification payloads carry an `href` web path (for example `/customer/job/<id>`
or `/jobs/<id>`); map it to the matching screen.

## 3. Real-time (Socket.IO)

Connect to the API origin (without `/api`) with `socket_io_client`:

```dart
final socket = IO.io(apiOrigin, IO.OptionBuilder()
  .setTransports(['websocket'])
  .setAuth({'token': jwt})
  .build());
```

The socket joins the signed-in user's private room automatically. Server events:
`message:sent`, `message:status`, `notification:created`, `bid:created`,
`bid:decision`, `job:status`, `worker:verification`, `conversation:typing`,
`payment:completed {jobId, paymentId}`.
Client events (with an acknowledgement callback): `conversation:join`,
`conversation:leave`, `conversation:typing {conversationId, isTyping}`,
`message:delivered {conversationId, messageIds}`, `job:join`.

## 4. Uploads

Endpoints with files (job images, profile picture, portfolio, CNIC, chat image)
take `multipart/form-data` with the same field names as the web app, e.g.
`POST /jobs` with `title, description, category, city, area, urgency,
budgetRange[, quantity]` and up to 5 `images`.

## 5. Assistant (Module 11)

See `ASSISTANT.md` for the full contract. A typical Flutter flow:

1. `GET /assistant/config` once to get languages, voice availability, limits and suggested prompts.
2. Text: `POST /assistant/message { text, language: "en"|"ur", conversationId, inputMode: "text" }`.
3. Voice: record with the `record` package (AAC-LC in `.m4a` works best), then
   ```
   POST /assistant/transcribe   multipart: audio=<file voice.m4a>, language=ur
   → { "text": "..." }
   ```
   Show the transcript, then send it with `inputMode: "voice"`.
4. Spoken reply: `POST /assistant/speak?format=binary { text, language }` returns
   `audio/wav` bytes you can play with `just_audio` (or omit `format` to get base64 JSON).
5. When the response has `pendingAction`, show a confirmation sheet with
   `pendingAction.summary` and `payload`, then call
   `POST /assistant/confirm { actionId, confirmed: true|false }`.
   The user may also just say "yes"/"ہاں" or "no"/"نہیں".
6. `data.navigation[].screen` names an app screen (`post_job`, `my_jobs`,
   `job_detail`, `messages`, `notifications`, `profile`, `jobs`, `dashboard`,
   `skills`, `availability`, `portfolio`, `reviews`, `onboarding`).
7. Pass `pagePath` (your current route) so answers fit the screen the user is on.

Show Urdu text right-to-left (`TextDirection.rtl`, or `Directionality` by detecting Arabic script).

## 5a. Payments (Module 6, simulated)

No real money moves. Every response carries `notice` saying so; show it.
The customer pays the accepted bid amount; the platform fee is taken from the
worker's share (tiered: 10% up to PKR 5,000, 8% up to 20,000, 6% above;
minimum PKR 50).

| Call | Who | Notes |
|---|---|---|
| `GET /payments/rules` | any | commission tiers |
| `GET /payments/jobs/:jobId/quote` | job owner | `{ paid, payment, quote: { amount, commissionRate, commissionAmount, workerPayout } }` |
| `POST /payments/jobs/:jobId` | job owner, job `active`/`completed` | card: `{ method:"card", cardNumber, expiry:"MM/YY", cvc, cardholderName }`; wallet: `{ method:"jazzcash"|"easypaisa", walletNumber:"03XXXXXXXXX" }` |
| `GET /payments/mine` | customer / worker | customer: all attempts; worker: successful payouts. Includes `summary` |
| `GET /payments/:paymentId` | payer, paid worker, admin | receipt data |

Outcomes of `POST`: `201` paid (receipt in `payment`), `402` declined (the
failed attempt is in `payment`; let the user retry), `409` already paid.
Test card `4242 4242 4242 4242` succeeds, `4000 0000 0000 0002` declines;
a wallet number ending `0000` declines. Jobs carry `paymentStatus: "unpaid"|"paid"`.

## 5b. Disputes

`POST /disputes { jobId, reason, description? }`: customer or hired worker only,
one open dispute per person per job (`409` otherwise). `GET /disputes/mine`
lists them with `status` (`open`, `under-review`, `resolved`, `dismissed`)
and the admin's `resolution`. Both parties get a notification
(`dispute_raised`, `dispute_update`).

## 6. Errors and limits

| Status | Meaning | App behaviour |
|---|---|---|
| 400 | Invalid input (message says what) | show message |
| 402 | Simulated payment declined | show reason, allow retry |
| 401 | Missing/expired token | go to sign-in |
| 403 | Wrong role or suspended | show message |
| 404 | Not found / not yours | refresh the list |
| 409 / 410 | Already done (paid job, open dispute, handled assistant action) / expired | refresh |
| 413 / 415 | Audio too long / unsupported format | re-record |
| 429 | Rate limited (`Retry-After` seconds) | back off |
| 503 | AI temporarily unavailable | retry, or fall back to typing |

`GET /api/health` returns `200 {status:"ok"}` when the API and database are up.
