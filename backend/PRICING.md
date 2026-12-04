# Pricing Advisor (Module 10)

The Pricing Advisor gives customers PKR guidance for a service request. It is
advisory only: it never replaces a worker's proposal or the final agreement.

## Endpoints

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| POST | `/api/pricing/estimate` | customer | Estimate a draft request (`title`, `description`, `category`, `city`, `urgency`, optional `area`, `quantity` 1–100) |
| GET | `/api/pricing/jobs/:jobId/feedback` | customer (owner) | Read the customer's rating of a saved estimate |
| PUT | `/api/pricing/jobs/:jobId/feedback` | customer (owner) | Rate a saved estimate: `too_low`, `about_right`, `too_high` |
| GET | `/api/pricing/performance` | admin | Accuracy of saved estimates against accepted bids, per category |

## AI agent (Gemini + embeddings)

The Python AI service (`ai_service/app/pricing.py`, `POST /v1/pricing/analyze`)
runs in the same FastAPI app as Module 9 and reads each request first:

- **Gemini (LLM)** reads the redacted title and description (English, Urdu, or
  Roman Urdu) and returns structured output:
  - `primary_service_ids`: one or two catalog services that cover the main
    work. Alternatives are averaged.
  - `add_on_service_ids`: separate extra work. These prices are added.
  - The item count and complexity (simple, standard or complex) with reasons.
  - Follow-up questions about missing details.

  Gemini may only choose catalog IDs it is given, and it never produces prices.
- **Gemini embeddings** check each Gemini pick against the request and drop
  picks below 0.45 cosine similarity. When Gemini picks nothing usable, they
  choose the closest service (at least 0.65). They also retrieve the past
  accepted Serviqo jobs that are semantically most similar (at least 0.75,
  top 25).

The backend turns these signals into numbers deterministically, with
complexity multipliers of simple ×0.9, standard ×1 and complex ×1.2. Analyses
are cached for 10 minutes. If the AI service is disabled
(`PRICING_AI_ENABLED=false`), unreachable, or slower than
`PRICING_AI_TIMEOUT_MS` (15 s), the keyword engine below takes over and the
estimate reports `analysisMode: "keyword"` instead of `"gemini_hybrid"`.

Comparable job titles and descriptions from other customers are sent to Gemini
only after email, phone and CNIC redaction.

## How an estimate is built (`services/pricing.js`)

1. **Reference rates**: `dataset/reference/market_rates.csv` (Islamabad 2026).
   AI-selected services are used when available. Otherwise request words are
   stemmed and matched against service names (weighted double) and related
   skills. With no match, the category average is used.
2. **Quantity**: the form value, or the count the AI read from the text. It
   scales per-item rates (per piece, unit, camera, and so on). Per-job rates
   do not scale.
3. **Urgency**: emergency +25%, today +10%, scheduled 0%, flexible −5%.
4. **History**: accepted bids on active or completed jobs in the same
   category. When at least 3 exist, the match is narrowed first to jobs the AI
   found semantically similar, then to keyword matches in the same city. The interquartile range is blended 60/40 with the reference
   range. Pending and rejected bids are never used.
5. **Calibration**: once 5 or more saved estimates in a category have an
   accepted bid, the median ratio of accepted amount to estimate midpoint
   corrects reference-only estimates (clamped to 0.75–1.35). The ratio is
   measured against the uncalibrated midpoint so corrections do not compound.
6. **Feedback**: after 5 or more customer ratings in a category, the net
   too-low/too-high balance nudges the range by up to ±5%.

Each estimate returns `summary`, structured `drivers` (`label`, `detail`,
`effect`), `confidence` (`high`/`medium`/`low`/`fallback`), and `source`
(`reference`/`historical`/`hybrid`/`fallback`). It also returns the
`calibrationFactor` it used, `modelVersion`, and a disclaimer. An unsupported
category returns a `fallback` estimate with a 0–0 range. Job posting is never
blocked.

## Snapshots and privacy

The estimate is recalculated and stored in `Job.pricingEstimate` when a job is
posted. It is refreshed when a pricing-relevant field (title, description,
category, urgency, city, quantity) is edited. The snapshot is visible only to
the job owner and admins. Workers' job lists, job details, and public listings
omit it, so it does not anchor bids.

## Tests

- `npm test`: unit and controller tests in `test/module10.test.js`, including
  the AI path with a mocked agent.
- `ai_service/.venv/Scripts/python.exe -m pytest ai_service/tests`: agent
  tests with a fake Gemini client.
- `npm run test:e2e`: the full HTTP lifecycle against a real MongoDB
  (`mongodb-memory-server`, or `E2E_MONGODB_URI` whose database name contains
  `e2e` or `test`).
