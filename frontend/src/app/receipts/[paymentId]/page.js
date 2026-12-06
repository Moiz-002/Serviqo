'use client';

// Printable receipt for a simulated payment (Module 6, FE-5). Opened by the
// customer, the paid worker or an admin; the API enforces who may see it.

import React, { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Printer, CheckCircle2, XCircle } from 'lucide-react';
import * as api from '@/lib/api';
import Button from '@/components/ui/Button';
import Logo from '@/components/brand/Logo';
import { DemoBadge, SafepayBadge } from '@/components/payments/PaymentPanel';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

function Row({ label, children, latin = false }) {
  return (
    <div className="flex justify-between gap-6 py-2">
      <dt className="text-neutral-600">{label}</dt>
      <dd className={`text-end font-bold text-neutral-900 ${latin ? 'font-latin' : ''}`} dir={latin ? 'ltr' : undefined}>{children}</dd>
    </div>
  );
}

export default function ReceiptPage({ params }) {
  const { paymentId } = use(params);
  const router = useRouter();
  const { t, formatMoney, formatDate } = useLanguage();
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.getPayment(paymentId)
      .then((data) => { if (!cancelled) setPayment(data.payment); })
      .catch((err) => { if (!cancelled) setError(err.message || t('payments.loadError')); });
    return () => { cancelled = true; };
    // t is stable per locale; refetching on language change is unnecessary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentId]);

  if (error) {
    return (
      <main className="mx-auto max-w-xl p-6 text-center">
        <AutoText as="p" className="rounded-2xl bg-red-50 p-4 text-red-700" role="alert" text={error} />
        <Button variant="tertiary" size="md" className="mt-4" icon={ArrowLeft} onClick={() => router.back()}>{t('common.back')}</Button>
      </main>
    );
  }
  if (!payment) {
    return <main className="p-10 text-center text-neutral-500" role="status">{t('common.loading')}</main>;
  }

  const succeeded = payment.status === 'succeeded';
  const rate = Math.round(payment.commissionRate * 1000) / 10;
  const when = payment.paidAt || payment.createdAt;

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-xl">
        <div className="mb-4 flex items-center justify-between print:hidden">
          <Button variant="tertiary" size="md" icon={ArrowLeft} onClick={() => router.back()}>{t('common.back')}</Button>
          <Button variant="secondary" size="md" icon={Printer} onClick={() => window.print()}>{t('payments.print')}</Button>
        </div>

        <article className="relative overflow-hidden rounded-3xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8 print:border-0 print:shadow-none">
          {/* Sandbox and old demo receipts carry a watermark so they never pass as real. */}
          {payment.isSimulated && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="-rotate-[24deg] whitespace-nowrap text-4xl font-black uppercase tracking-widest text-neutral-900/[0.05] sm:text-5xl">
                {payment.environment === 'demo' ? t('payments.watermark') : t('payments.watermarkSandbox')}
              </span>
            </div>
          )}

          <header className="relative flex items-start justify-between gap-4 border-b border-neutral-200 pb-5">
            <div>
              <Logo href={null} className="h-8" />
              <h1 className="mt-4 text-2xl font-black text-neutral-900">{t('payments.receiptTitle')}</h1>
            </div>
            {payment.environment === 'demo' ? <DemoBadge /> : <SafepayBadge environment={payment.environment} />}
          </header>

          <div className={`relative mt-5 flex items-center gap-3 rounded-2xl p-4 ${succeeded ? 'bg-green-50 text-green-900' : 'bg-red-50 text-red-800'}`}>
            {succeeded ? <CheckCircle2 className="h-7 w-7" aria-hidden="true" /> : <XCircle className="h-7 w-7" aria-hidden="true" />}
            <div>
              <p className="text-2xl font-black font-latin">{formatMoney(payment.amount)}</p>
              <p className="text-sm font-semibold">
                {succeeded
                  ? t('payments.statusSucceeded')
                  : payment.status === 'pending'
                    ? t('payments.statusPending')
                    : <>{t('payments.statusFailed')}: <AutoText text={payment.failureReason || ''} /></>}
              </p>
            </div>
          </div>

          <dl className="relative mt-5 divide-y divide-neutral-100 text-sm">
            {payment.receiptNumber && <Row label={t('payments.receiptNumber')} latin>{payment.receiptNumber}</Row>}
            <Row label={t('payments.reference')} latin>{payment.reference}</Row>
            <Row label={t('payments.date')}>{formatDate(when, { dateStyle: 'medium', timeStyle: 'short' })}</Row>
            <Row label={t('payments.job')}><AutoText text={payment.job?.title || '—'} /></Row>
            <Row label={t('payments.customer')}>{payment.customer?.name || '—'}</Row>
            <Row label={t('payments.worker')}>{payment.worker?.name || '—'}</Row>
            <Row label={t('payments.paidWith')} latin>{payment.instrumentLabel}</Row>
            {payment.gatewayTracker && <Row label={t('payments.gatewayTxn')} latin>{payment.gatewayTracker}</Row>}
          </dl>

          <dl className="relative mt-5 space-y-1 rounded-2xl bg-neutral-50 p-4 text-sm">
            <Row label={t('payments.agreedAmount')} latin>{formatMoney(payment.amount)}</Row>
            <Row label={t('payments.platformFee', { rate })} latin>− {formatMoney(payment.commissionAmount)}</Row>
            <Row label={t('payments.workerReceives')} latin>{formatMoney(payment.workerPayout)}</Row>
          </dl>

          <p className="relative mt-6 border-t border-dashed border-neutral-300 pt-4 text-center text-xs font-semibold text-neutral-500">
            {payment.environment === 'demo'
              ? t('payments.receiptFooter')
              : payment.isSimulated ? t('payments.sandboxFooter') : t('payments.safepayFooter')}
          </p>
        </article>
      </div>
    </main>
  );
}
