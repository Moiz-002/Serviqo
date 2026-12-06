# Safepay (Module 6) — enabling real sandbox payments

The mobile app and backend are fully wired for Safepay hosted checkout. To make
the **"Pay with Safepay"** button open the real Safepay sandbox screens, add
these to the **deployed backend's environment** (on `api.13-54-228-199.sslip.io`)
and redeploy. No code changes are needed.

## 1. Get sandbox keys
Safepay sandbox dashboard → <https://sandbox.api.getsafepay.com/dashboard>
- **Developers → API**: copy the **public API key** and the **secret key**.
- **Developers → Endpoints**: add a webhook
  `https://api.13-54-228-199.sslip.io/api/payments/safepay/webhook`,
  subscribe to `payment.succeeded` and `payment.failed`, then **View shared
  secret**.

## 2. Backend env (then redeploy)
```
SAFEPAY_ENV=sandbox
SAFEPAY_API_KEY=<public API key>
SAFEPAY_SECRET_KEY=<secret key>
SAFEPAY_WEBHOOK_SECRET=<webhook shared secret>
# REQUIRED so Safepay redirects back to the right place and the app can detect it:
PUBLIC_API_URL=https://api.13-54-228-199.sslip.io
FRONTEND_ORIGIN=https://<your web app origin>   # for the web redirect
# SAFEPAY_INTENT=CYBERSOURCE   # or MPGS, if that is what your account uses
```

## 3. How it behaves
- Without these keys the API returns *"online payments are not available"* and the
  app says so (this is what you are seeing now).
- With them, tapping **Pay** opens Safepay's **sandbox** checkout in an in-app
  browser. Test card **4456 5300 0000 1005** is approved; **4456 5300 0000 1013**
  is declined. Any future expiry and any CVV.
- No real money moves in sandbox; every transaction shows in the Safepay sandbox
  dashboard.
- The result is always confirmed server-side (redirect + signed webhook +
  status check), so a closed tab never loses a payment.

## Test coverage
The full Safepay flow (checkout, redirect, cancel, webhook, status check,
withdrawals) is covered by `backend/test/safepay.test.js`. The old simulated
end-to-end test is skipped (it cannot run without sandbox credentials).
