'use client';

// Module 6: payment for a hired job through Safepay hosted checkout.
// The customer confirms the amount here, pays on Safepay's secure page
// (debit/credit card, Google Pay / wallets as enabled on the Safepay
// account) and is sent back to the job page, where the result is confirmed
// with the server (which itself confirms with Safepay). Card details never
// touch Serviqo.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CreditCard, Smartphone, ShieldCheck, Receipt, CheckCircle2, AlertCircle,
  FlaskConical, Loader2, Lock, Landmark, Wallet,
} from 'lucide-react';
import * as api from '@/lib/api';
import Button from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

const POLL_INTERVAL_MS = 2500;
const POLL_ATTEMPTS = 8;

// Records made by the earlier demo gateway (kept for old receipts).
export function DemoBadge({ className = '' }) {
  const { t } = useLanguage();
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-warning-light px-2.5 py-1 text-xs font-bold text-warning ${className}`}>
      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
      {t('payments.demoBadge')}
    </span>
  );
}

// "Secured by Safepay", plus a sandbox marker when no real money moves.
export function SafepayBadge({ environment, className = '' }) {
  const { t } = useLanguage();
  const sandbox = environment !== 'live' && environment !== 'production';
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-xs font-bold text-green-800">
        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
        {t('payments.securedBySafepay')}
      </span>
      {sandbox && (
        <span className="inline-flex items-center gap-1 rounded-full bg-warning-light px-2.5 py-1 text-xs font-bold text-warning">
          <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
          {t('payments.sandbox')}
        </span>
      )}
    </span>
  );
}

function Breakdown({ quote }) {
  const { t, formatMoney } = useLanguage();
  if (!quote) return null;
  const rate = Math.round(quote.commissionRate * 1000) / 10;
  return (
    <dl className="space-y-2 rounded-2xl bg-neutral-50 p-4 text-sm">
      <div className="flex justify-between gap-4">
        <dt className="text-neutral-600">{t('payments.agreedAmount')}</dt>
        <dd className="font-latin font-bold">{formatMoney(quote.amount)}</dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt className="text-neutral-600">
          {t('payments.platformFee', { rate })}
          {quote.minimumFeeApplied && <span className="ms-1 text-xs text-neutral-500">· {t('payments.minimumFee')}</span>}
        </dt>
        <dd className="font-latin text-neutral-700">− {formatMoney(quote.commissionAmount)}</dd>
      </div>
      <div className="flex justify-between gap-4 border-t border-neutral-200 pt-2">
        <dt className="text-neutral-600">{t('payments.workerReceives')}</dt>
        <dd className="font-latin font-bold text-green-800">{formatMoney(quote.workerPayout)}</dd>
      </div>
      <p className="pt-1 text-xs text-neutral-500">{t('payments.feeNote')}</p>
    </dl>
  );
}

const ACCEPTED = [
  { id: 'methodCard', icon: CreditCard },
  { id: 'methodGpay', icon: Smartphone },
  { id: 'methodWallet', icon: Wallet },
  { id: 'methodBank', icon: Landmark },
];

function AcceptedMethods() {
  const { t } = useLanguage();
  return (
    <div>
      <p className="text-sm font-bold text-neutral-800">{t('payments.acceptedTitle')}</p>
      <ul className="mt-2 grid grid-cols-2 gap-2">
        {ACCEPTED.map(({ id, icon: Icon }) => (
          <li key={id} className="flex items-center gap-2 rounded-2xl border border-neutral-200 px-3 py-2.5 text-sm font-semibold text-neutral-700">
            <Icon className="h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
            {t(`payments.${id}`)}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-neutral-500">{t('payments.methodsNote')}</p>
    </div>
  );
}

function CheckoutConfirm({ jobId, quote, gateway }) {
  const { t, formatMoney } = useLanguage();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  // Guards against double clicks before React re-renders the disabled button.
  const inFlight = useRef(false);
  const sandbox = gateway?.environment !== 'production';

  const start = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError('');
    setSubmitting(true);
    try {
      const data = await api.startPayment(jobId, { client: 'web' });
      if (!data?.checkoutUrl) throw new Error(t('payments.paymentsUnavailable'));
      // Leave the app for Safepay's page; keep the button locked meanwhile.
      window.location.assign(data.checkoutUrl);
    } catch (err) {
      inFlight.current = false;
      setSubmitting(false);
      setError(err.status === 503 ? t('payments.paymentsUnavailable') : (err.message || t('payments.loadError')));
    }
  };

  return (
    <div className="space-y-5">
      {sandbox && (
        <p className="flex items-start gap-2 rounded-2xl bg-warning-light p-3 text-sm font-semibold text-warning">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {t('payments.sandboxNotice')}
        </p>
      )}

      <Breakdown quote={quote} />
      <AcceptedMethods />

      <p className="flex items-start gap-2 text-sm text-neutral-600">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
        {t('payments.safepayIntro')}
      </p>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <AutoText text={error} />
        </p>
      )}

      <Button size="lg" full onClick={start} disabled={submitting} icon={submitting ? Loader2 : Lock}>
        {submitting ? t('payments.redirecting') : t('payments.payWithSafepay', { amount: formatMoney(quote?.amount || 0) })}
      </Button>
    </div>
  );
}

// The backend adds ?payment=…&paymentId=… when Safepay sends the customer back.
function returnedPaymentId() {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('paymentId');
}

// Removes those parameters so a refresh does not repeat the check.
function clearReturnParams() {
  const params = new URLSearchParams(window.location.search);
  params.delete('payment');
  params.delete('paymentId');
  const rest = params.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
}

export default function PaymentPanel({ jobId, jobStatus, onPaid }) {
  const { t, formatMoney, formatDate } = useLanguage();
  const [state, setState] = useState({ status: 'loading', quote: null, payment: null, gateway: null, error: '' });
  const [open, setOpen] = useState(false);
  // idle | checking | succeeded | failed | pending
  const [returnedId] = useState(returnedPaymentId);
  const [result, setResult] = useState(() => (returnedId ? 'checking' : 'idle'));
  const onPaidRef = useRef(onPaid);
  useEffect(() => { onPaidRef.current = onPaid; }, [onPaid]);

  const payable = ['active', 'completed'].includes(jobStatus);

  const load = useCallback(() => {
    api.getPaymentQuote(jobId)
      .then((data) => setState({ status: 'ready', quote: data.quote, payment: data.payment, gateway: data.gateway, error: '' }))
      .catch((err) => setState({ status: 'error', quote: null, payment: null, gateway: null, error: err.message }));
  }, [jobId]);

  useEffect(() => {
    if (payable) load();
  }, [payable, load]);

  // Returning from Safepay: confirm the outcome with the server.
  useEffect(() => {
    if (!returnedId) return undefined;
    clearReturnParams();
    let cancelled = false;
    let timer;

    const check = async (attempt) => {
      try {
        const data = await api.getPaymentStatus(returnedId);
        if (cancelled) return;
        if (data.status === 'succeeded') {
          setResult('succeeded');
          setState((s) => ({ ...s, payment: data.payment }));
          onPaidRef.current?.(data.payment);
          return;
        }
        if (data.status === 'failed') { setResult('failed'); return; }
      } catch {
        if (cancelled) return;
      }
      if (attempt + 1 >= POLL_ATTEMPTS) { setResult('pending'); return; }
      timer = setTimeout(() => check(attempt + 1), POLL_INTERVAL_MS);
    };
    check(0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [returnedId]);

  if (!payable || state.status === 'loading') return null;
  if (state.status === 'error') {
    return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700"><AutoText text={state.error || t('payments.loadError')} /></p>;
  }

  const { quote, payment, gateway } = state;
  const paidDate = payment?.paidAt
    ? (formatDate ? formatDate(payment.paidAt) : new Date(payment.paidAt).toLocaleDateString())
    : '';
  const enabled = gateway?.enabled !== false;

  return (
    <section aria-labelledby="payment-heading" className="rounded-3xl border border-neutral-200 bg-white p-5 shadow-sm md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="payment-heading" className="text-lg font-black text-neutral-900">{t('payments.title')}</h2>
          <p className="mt-1 text-sm text-neutral-600">{payment ? t('payments.paidOn', { date: paidDate }) : t('payments.subtitle')}</p>
        </div>
        {payment?.environment === 'demo' ? <DemoBadge /> : <SafepayBadge environment={payment?.environment || gateway?.environment} />}
      </div>

      {!payment && result !== 'idle' && result !== 'succeeded' && (
        <p
          role="status"
          className={`mt-4 flex items-start gap-2 rounded-2xl p-3 text-sm font-semibold ${result === 'failed' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-900'}`}
        >
          {result === 'checking'
            ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          {result === 'checking' && t('payments.resultPending')}
          {result === 'failed' && t('payments.resultFailed')}
          {result === 'pending' && t('payments.resultUnknown')}
        </p>
      )}

      {payment ? (
        <div className="mt-4 flex flex-col gap-4 rounded-2xl border border-green-100 bg-green-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-8 w-8 shrink-0 text-green-700" aria-hidden="true" />
            <div>
              <p className="font-bold text-green-900">{t('payments.paid')} · <span className="font-latin">{formatMoney(payment.amount)}</span></p>
              <p className="font-latin text-xs text-green-800" dir="ltr">{payment.receiptNumber} · {payment.instrumentLabel}</p>
            </div>
          </div>
          <Button href={`/receipts/${payment._id}`} variant="secondary" size="md" icon={Receipt}>
            {t('payments.viewReceipt')}
          </Button>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <Breakdown quote={quote} />
          {enabled ? (
            <Button size="lg" onClick={() => setOpen(true)} icon={CreditCard} disabled={result === 'checking'}>
              {result === 'failed' ? t('payments.tryAgain') : t('payments.payNow', { amount: formatMoney(quote.amount) })}
            </Button>
          ) : (
            <p className="rounded-2xl bg-neutral-50 p-3 text-sm text-neutral-600">{t('payments.paymentsUnavailable')}</p>
          )}
        </div>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title={t('payments.title')} subtitle={t('payments.subtitle')}>
        <CheckoutConfirm jobId={jobId} quote={quote} gateway={gateway} />
      </Sheet>
      {payment && (
        <p className="mt-3 text-xs text-neutral-500">
          <Link href={`/receipts/${payment._id}`} className="font-bold text-green-800 hover:underline">{t('payments.receipt')}</Link>
          {payment.isSimulated && <>{' · '}{payment.environment === 'demo' ? t('payments.demoNotice') : t('payments.sandboxReceiptNote')}</>}
        </p>
      )}
    </section>
  );
}
