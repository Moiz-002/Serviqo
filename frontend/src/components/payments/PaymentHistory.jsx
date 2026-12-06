'use client';

// Transaction history (Module 6, FE-4). Customers see every attempt they
// made; workers see successful payouts after the platform fee.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Receipt, Wallet, Percent, AlertCircle } from 'lucide-react';
import * as api from '@/lib/api';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';
import { SafepayBadge } from '@/components/payments/PaymentPanel';
import WithdrawPanel from '@/components/payments/WithdrawPanel';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

function Stat({ icon: Icon, label, value }) {
  return (
    <div className="rounded-3xl border border-neutral-200 bg-white p-5">
      <Icon className="h-5 w-5 text-green-700" aria-hidden="true" />
      <p className="mt-2 text-sm text-neutral-600">{label}</p>
      <p className="font-latin text-2xl font-black text-neutral-900">{value}</p>
    </div>
  );
}

export default function PaymentHistory({ role }) {
  const { t, formatMoney, formatDate } = useLanguage();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const isWorker = role === 'worker';

  useEffect(() => {
    let cancelled = false;
    api.getMyPayments()
      .then((result) => { if (!cancelled) { setData(result); setError(''); } })
      .catch((err) => { if (!cancelled) setError(err.message || t('payments.loadError')); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  if (error) return <InlineLoadError message={error} onRetry={() => setAttempt((a) => a + 1)} />;
  if (!data) return <PageDataSkeleton label={t('common.loading')} rows={4} />;

  const { payments = [], summary = {} } = data;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="t-heading-xl">{isWorker ? t('payments.earningsTitle') : t('payments.historyTitle')}</h1>
          <p className="mt-1 text-neutral-600">{isWorker ? t('payments.earningsSubtitle') : t('payments.historySubtitle')}</p>
        </div>
        <SafepayBadge environment={data.gateway?.environment} />
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {isWorker ? (
          <>
            <Stat icon={Wallet} label={t('payments.totalEarned')} value={formatMoney(summary.totalPayout)} />
            <Stat icon={Percent} label={t('payments.totalFees')} value={formatMoney(summary.totalCommission)} />
            <Stat icon={Receipt} label={t('payments.transactions')} value={summary.transactions || 0} />
          </>
        ) : (
          <>
            <Stat icon={Wallet} label={t('payments.totalPaid')} value={formatMoney(summary.totalAmount)} />
            <Stat icon={Receipt} label={t('payments.transactions')} value={summary.transactions || 0} />
            <Stat icon={AlertCircle} label={t('payments.failedAttempts')} value={summary.failedAttempts || 0} />
          </>
        )}
      </div>

      {isWorker && <WithdrawPanel />}

      <section className="overflow-hidden rounded-3xl border border-neutral-200 bg-white">
        {payments.length === 0 ? (
          <p className="px-6 py-12 text-center text-neutral-600">{isWorker ? t('payments.emptyWorker') : t('payments.empty')}</p>
        ) : (
          <ul className="divide-y divide-neutral-200">
            {payments.map((payment) => {
              const ok = payment.status === 'succeeded';
              return (
                <li key={payment._id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div className="min-w-0">
                    <AutoText as="p" className="truncate font-bold text-neutral-900" text={payment.job?.title || '—'} />
                    <p className="mt-0.5 text-sm text-neutral-600">
                      {formatDate(payment.paidAt || payment.createdAt)} · {isWorker ? payment.customer?.name : payment.worker?.name}
                    </p>
                    <p className="font-latin mt-0.5 text-xs text-neutral-500" dir="ltr">{payment.instrumentLabel} · {payment.reference}</p>
                  </div>
                  <div className="flex items-center gap-4 sm:text-end">
                    <div>
                      <p className="font-latin text-lg font-black text-neutral-900">
                        {formatMoney(isWorker ? payment.workerPayout : payment.amount)}
                      </p>
                      {isWorker && (
                        <p className="text-xs text-neutral-500">
                          {t('payments.agreedAmount')} {formatMoney(payment.amount)} − {formatMoney(payment.commissionAmount)}
                        </p>
                      )}
                      <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>
                        {ok ? t('payments.statusSucceeded') : payment.status === 'pending' ? t('payments.statusPending') : t('payments.statusFailed')}
                      </span>
                    </div>
                    {ok && (
                      <Link href={`/receipts/${payment._id}`} className="inline-flex h-10 items-center gap-1 rounded-full px-3 text-sm font-bold text-green-800 hover:bg-green-50">
                        <Receipt className="h-4 w-4" aria-hidden="true" /> {t('payments.receipt')}
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
