'use client';

// Module 6: simulated payment for a hired job. Shows the commission
// breakdown, collects a demo card or mobile-wallet payment, and links to the
// receipt. Nothing here moves real money; the UI says so at every step.

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CreditCard, Smartphone, ShieldCheck, Receipt, CheckCircle2, AlertCircle, FlaskConical } from 'lucide-react';
import * as api from '@/lib/api';
import Button from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

const METHODS = [
  { id: 'card', icon: CreditCard },
  { id: 'jazzcash', icon: Smartphone },
  { id: 'easypaisa', icon: Smartphone },
];

const inputClass = 'mt-1 w-full rounded-2xl border border-neutral-300 bg-white px-4 py-3 text-base outline-none focus:border-green-800 focus:ring-4 focus:ring-green-800/10';

export function DemoBadge({ className = '' }) {
  const { t } = useLanguage();
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-warning-light px-2.5 py-1 text-xs font-bold text-warning ${className}`}>
      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
      {t('payments.demoBadge')}
    </span>
  );
}

function formatCardNumber(value) {
  return value.replace(/\D/g, '').slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiry(value) {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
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

function PaymentForm({ jobId, quote, onPaid }) {
  const { t, formatMoney } = useLanguage();
  const [method, setMethod] = useState('card');
  const [card, setCard] = useState({ cardNumber: '', cardholderName: '', expiry: '', cvc: '' });
  const [walletNumber, setWalletNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [declined, setDeclined] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    const body = method === 'card' ? { method, ...card } : { method, walletNumber };
    try {
      const data = await api.payForJob(jobId, body);
      setCard({ cardNumber: '', cardholderName: '', expiry: '', cvc: '' });
      onPaid(data.payment);
    } catch (err) {
      setDeclined(err.status === 402);
      setError(err.message || t('payments.loadError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form id="payment-form" onSubmit={submit} className="space-y-5" noValidate>
      <p className="flex items-start gap-2 rounded-2xl bg-warning-light p-3 text-sm font-semibold text-warning">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {t('payments.demoNotice')}
      </p>

      <Breakdown quote={quote} />

      <fieldset>
        <legend className="text-sm font-bold text-neutral-800">{t('payments.method')}</legend>
        <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup">
          {METHODS.map(({ id, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={method === id}
              onClick={() => { setMethod(id); setError(''); }}
              className={`flex flex-col items-center gap-1 rounded-2xl border-2 px-2 py-3 text-sm font-bold transition-colors ${method === id ? 'border-green-800 bg-green-50 text-green-800' : 'border-neutral-200 text-neutral-600 hover:border-green-200'}`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              {t(`payments.${id}`)}
            </button>
          ))}
        </div>
      </fieldset>

      {method === 'card' ? (
        <div className="space-y-3">
          <label className="block text-sm font-bold text-neutral-800">
            {t('payments.cardNumber')}
            <input
              className={`${inputClass} font-latin tracking-wider`}
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              placeholder="4242 4242 4242 4242"
              value={card.cardNumber}
              onChange={(e) => setCard((c) => ({ ...c, cardNumber: formatCardNumber(e.target.value) }))}
              required
            />
          </label>
          <label className="block text-sm font-bold text-neutral-800">
            {t('payments.cardholderName')}
            <input
              className={inputClass}
              autoComplete="off"
              value={card.cardholderName}
              onChange={(e) => setCard((c) => ({ ...c, cardholderName: e.target.value }))}
              maxLength={80}
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-bold text-neutral-800">
              {t('payments.expiry')}
              <input
                className={`${inputClass} font-latin`}
                inputMode="numeric"
                autoComplete="off"
                dir="ltr"
                placeholder="12/28"
                value={card.expiry}
                onChange={(e) => setCard((c) => ({ ...c, expiry: formatExpiry(e.target.value) }))}
                required
              />
            </label>
            <label className="block text-sm font-bold text-neutral-800">
              {t('payments.cvc')}
              <input
                className={`${inputClass} font-latin`}
                inputMode="numeric"
                autoComplete="off"
                dir="ltr"
                placeholder="123"
                value={card.cvc}
                onChange={(e) => setCard((c) => ({ ...c, cvc: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                required
              />
            </label>
          </div>
          <p className="text-xs text-neutral-500">{t('payments.testHint')}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-sm font-bold text-neutral-800">
            {t('payments.walletNumber')}
            <input
              className={`${inputClass} font-latin`}
              inputMode="tel"
              autoComplete="off"
              dir="ltr"
              placeholder="03001234567"
              value={walletNumber}
              onChange={(e) => setWalletNumber(e.target.value.replace(/[^\d+]/g, '').slice(0, 13))}
              required
            />
          </label>
          <p className="text-xs text-neutral-500">{t('payments.walletHint')}</p>
        </div>
      )}

      <p className="flex items-center gap-1.5 text-xs text-neutral-500">
        <ShieldCheck className="h-4 w-4 text-green-700" aria-hidden="true" />
        {t('payments.noStore')}
      </p>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{declined && t('payments.declined', { reason: '' })}<AutoText text={error} /></span>
        </p>
      )}

      <Button type="submit" size="lg" full disabled={submitting} icon={CreditCard}>
        {submitting ? t('payments.paying') : t('payments.payNow', { amount: formatMoney(quote?.amount || 0) })}
      </Button>
    </form>
  );
}

export default function PaymentPanel({ jobId, jobStatus, onPaid }) {
  const { t, formatMoney, formatDate } = useLanguage();
  const [state, setState] = useState({ status: 'loading', quote: null, payment: null, error: '' });
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    api.getPaymentQuote(jobId)
      .then((data) => setState({ status: 'ready', quote: data.quote, payment: data.payment, error: '' }))
      .catch((err) => setState({ status: 'error', quote: null, payment: null, error: err.message }));
  }, [jobId]);

  useEffect(() => {
    if (!['active', 'completed'].includes(jobStatus)) return;
    load();
  }, [jobStatus, load]);

  if (!['active', 'completed'].includes(jobStatus) || state.status === 'loading') return null;
  if (state.status === 'error') {
    return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700"><AutoText text={state.error || t('payments.loadError')} /></p>;
  }

  const { quote, payment } = state;
  const paidDate = payment?.paidAt
    ? (formatDate ? formatDate(payment.paidAt) : new Date(payment.paidAt).toLocaleDateString())
    : '';

  return (
    <section aria-labelledby="payment-heading" className="rounded-3xl border border-neutral-200 bg-white p-5 shadow-sm md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="payment-heading" className="text-lg font-black text-neutral-900">{t('payments.title')}</h2>
          <p className="mt-1 text-sm text-neutral-600">{payment ? t('payments.paidOn', { date: paidDate }) : t('payments.subtitle')}</p>
        </div>
        <DemoBadge />
      </div>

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
          <Button size="lg" onClick={() => setOpen(true)} icon={CreditCard}>
            {t('payments.payNow', { amount: formatMoney(quote.amount) })}
          </Button>
        </div>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title={t('payments.title')} subtitle={t('payments.subtitle')}>
        <PaymentForm
          jobId={jobId}
          quote={quote}
          onPaid={(paid) => {
            setOpen(false);
            setState((s) => ({ ...s, payment: paid }));
            onPaid?.(paid);
          }}
        />
      </Sheet>
      {payment && (
        <p className="mt-3 text-xs text-neutral-500">
          <Link href={`/receipts/${payment._id}`} className="font-bold text-green-800 hover:underline">{t('payments.receipt')}</Link>
          {' · '}{t('payments.demoNotice')}
        </p>
      )}
    </section>
  );
}
