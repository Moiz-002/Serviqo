# Serviqo — Software Testing Plan & Results (FYP-II)

This document answers the committee's "software testing practices" rubric. Serviqo
is tested at three levels — **unit, integration (end-to-end), and static analysis**
— across the Node backend, the Python AI service, and the Flutter app.

## 1. Test strategy

| Level | Tooling | What it covers |
|---|---|---|
| Unit | `node --test` (backend), `pytest` (AI service) | Controllers, services, validation, business rules in isolation (mocked DB where appropriate). |
| Integration / E2E | `node --test e2e` over an in-memory MongoDB + real HTTP | Full request flows: auth, bidding, payments, disputes, negotiation. |
| Static analysis | `flutter analyze`, ESLint | Type/compile errors, dead code, lint. |
| Manual / UAT | Device walkthroughs | Voice flows, Urdu RTL, demo scenarios. |

## 2. Current results (reproducible)

Run from `backend/`:

```
npm test            # unit:  124 passing, 0 failing
npm run test:e2e    # e2e:   63 passing, 1 skipped (live-payment, needs credentials)
python -m pytest ai_service/tests   # AI:  39 passing
```

Flutter (`serviqo-app-main/`): `flutter analyze` → **0 errors, 0 warnings** in app
code (only framework-level `info` deprecations).

**Totals: 226 automated tests passing.**

## 3. Representative test cases

| ID | Module | Scenario | Expected | Result |
|---|---|---|---|---|
| M1-01 | Auth | Login with wrong password | 401, no session | ✅ |
| M1-02 | Auth | Account verified via WhatsApp OTP before protected access | OTP required | ✅ |
| M4-01 | Bidding | Unverified worker submits a bid | 403 rejected | ✅ |
| M4-02 | Negotiation | Customer counters a worker's bid | status `countered`, worker notified, fair band returned | ✅ |
| M4-03 | Negotiation | Same party counters twice in a row | 409 "not your turn" | ✅ |
| M4-04 | Negotiation | Worker accepts customer counter | job hired at negotiated price | ✅ |
| M6-01 | Payment | Invalid card number | 400, no payment recorded | ✅ |
| M6-02 | Payment | Declined test card | 402, recorded as `failed`, job stays unpaid | ✅ |
| M6-03 | Payment | Valid card | 201, receipt `RCPT-…`, commission split, worker notified | ✅ |
| M6-04 | Payment | Pay an already-paid job (incl. concurrent) | exactly one success, rest 409 | ✅ |
| M8-01 | Admin | Approve verification on a non-worker account | 404 (role guard honoured) | ✅ |
| M8-02 | Admin | Dispute resolve without a note | 400 | ✅ |
| M9/10 | AI | Pricing estimate / recommendation ranking | valid range / ranked list | ✅ |
| M11-01 | Assistant | Draft a job request via chat | pending action, user must confirm (FE-9) | ✅ |

## 4. Defect log (found → fixed this cycle)

| # | Defect | Severity | Fix | Verified by |
|---|---|---|---|---|
| D1 | Admin "approve/reject verification" used `findByIdAndUpdate` with a filter object → role guard silently dropped (a customer could be marked worker-verified) | High | Switched to `findOneAndUpdate({_id, role})` | `module8-verification` test |
| D2 | Admin had a fake, always-on notification bell; admins never notified of verification submissions or disputes | Medium | Added `notifyAdmins`, wired real `NotificationCenter` | e2e dispute test |
| D3 | Module 6 payments half-migrated to an external gateway → e2e failing, broke the "simulated, no real funds" spec | High | Restored spec-compliant simulated gateway | `module6` e2e (14/14) |
| D4 | Assistant double-tap played overlapping audio; context lost on reopen | Medium | Request-token guard + conversation persistence | manual UAT |

## 5. How to demo testing to the committee

1. Run `npm test` and `npm run test:e2e` live — show the green counts.
2. Show this test-case table and the defect log (found-and-fixed shows QA maturity).
3. State the three test levels in one sentence: *"unit, end-to-end integration over a
   real in-memory database, and static analysis — 226 automated tests."*
