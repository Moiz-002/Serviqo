'use client';

// Module 6: a worker withdraws earnings to a bank account, JazzCash or
// Easypaisa. Shows the available balance, a withdrawal form and history.
// Every withdrawal is reviewed for security and sent by Serviqo from the
// company bank account within the processing window (24 hours).

import React, { useCallback, useEffect, useState } from 'react';
import { Landmark, Smartphone, Wallet, CheckCircle2, AlertCircle, Clock, Loader2, ArrowUpRight, FlaskConical } from 'lucide-react';
import * as api from '@/lib/api';
import Button from '@/components/ui/Button';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

import { useToast } from '@/components/ui/ToastProvider';
const inputClass = 'w-full rounded-2xl border border-neutral-300 bg-white px-4 py-3 text-base outline-none focus:border-green-800 focus:ring-2 focus:ring-green-100';
const METHOD_ICONS = { bank: Landmark, jazzcash: Smartphone, easypaisa: Smartphone };

function Field({ id, label, children, hint }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold text-neutral-800">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-neutral-500">{hint}</p>}
    </div>
  );
}

export default function WithdrawPanel() {
  const { t, formatMoney, formatDate } = useLanguage();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({ method: 'bank', bankName: '', accountTitle: '', accountNumber: '', amount: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const load = useCallback(() => api.getMyPayouts()
    .then((result) => { setData(result); setLoadError(''); })
    .catch((err) => setLoadError(err.message)), []);

  useEffect(() => { load(); }, [load]);

  if (loadError) return <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700"><AutoText text={loadError} /></p>;
  if (!data) return null;

  const { balance, payouts = [], minimum = 500, banks = [], environment } = data;
  const sandbox = environment !== 'live';
  const set = (key) => (e) => { setForm((f) => ({ ...f, [key]: e.target.value })); setError(''); setDone(null); };
  const amount = Number(form.amount);
  const canSubmit = balance.available >= minimum && amount >= minimum && amount <= balance.available;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api.requestPayout({ ...form, amount });
      setDone(result.payout);
      toast.success(t('toasts.payoutRequested'));
      setForm((f) => ({ ...f, amount: '' }));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = { pending: t('payouts.statusPending'), completed: t('payouts.statusCompleted'), rejected: t('payouts.statusRejected') };
  const statusClass = { pending: 'bg-neutral-100 text-neutral-700', completed: 'bg-green-50 text-green-800', rejected: 'bg-red-50 text-red-700' };

  return (
    <section aria-labelledby="withdraw-heading" className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="withdraw-heading" className="text-lg font-bold text-neutral-900">{t('payouts.title')}</h2>
          <p className="mt-1 text-sm text-neutral-600">{t('payouts.subtitle')}</p>
        </div>
        {sandbox && (
          <span className="inline-flex items-center gap-1 rounded-full bg-warning-light px-2.5 py-1 text-xs font-bold text-warning">
            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" /> {t('payments.sandbox')}
          </span>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-green-50 p-4">
          <p className="text-sm text-green-900">{t('payouts.available')}</p>
          <p className="font-latin text-2xl font-bold text-green-800">{formatMoney(balance.available)}</p>
        </div>
        <div className="rounded-2xl bg-neutral-50 p-4">
          <p className="text-sm text-neutral-600">{t('payouts.withdrawn')}</p>
          <p className="font-latin text-xl font-bold text-neutral-900">{formatMoney(balance.withdrawn)}</p>
        </div>
        <div className="rounded-2xl bg-neutral-50 p-4">
          <p className="text-sm text-neutral-600">{t('payouts.pending')}</p>
          <p className="font-latin text-xl font-bold text-neutral-900">{formatMoney(balance.pending)}</p>
        </div>
      </div>

      <p className={`mt-4 flex items-start gap-2 rounded-2xl p-3 text-sm font-semibold ${sandbox ? 'border border-warning/30 bg-warning-light text-neutral-800' : 'bg-neutral-50 text-neutral-700'}`}>
        {sandbox ? <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" /> : <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
        <span>{t('payouts.reviewNotice', { hours: data.processingHours || 24 })}{sandbox && <> {t('payouts.sandboxSuffix')}</>}</span>
      </p>

      {balance.available < minimum ? (
        <p className="mt-4 text-sm text-neutral-600">
          {balance.available > 0 ? t('payouts.minimum', { amount: formatMoney(minimum) }) : t('payouts.nothingAvailable')}
        </p>
      ) : (
        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-neutral-800">{t('payouts.method')}</legend>
            <div className="grid grid-cols-3 gap-2">
              {['bank', 'jazzcash', 'easypaisa'].map((id) => {
                const Icon = METHOD_ICONS[id];
                const on = form.method === id;
                return (
                  <label key={id} className={`flex cursor-pointer flex-col items-center gap-1 rounded-2xl border p-3 text-sm font-bold ${on ? 'border-2 border-green-800 bg-green-50 text-green-800' : 'border-neutral-300 text-neutral-700'}`}>
                    <input type="radio" name="method" value={id} checked={on} onChange={set('method')} className="sr-only" />
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    {t(`payouts.${id}`)}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {form.method === 'bank' && (
            <Field id="wd-bank" label={t('payouts.bankName')}>
              <select id="wd-bank" className={inputClass} value={form.bankName} onChange={set('bankName')} required>
                <option value="">{t('payouts.chooseBank')}</option>
                {banks.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </Field>
          )}
          <Field id="wd-title" label={t('payouts.accountTitle')}>
            <input id="wd-title" className={inputClass} value={form.accountTitle} onChange={set('accountTitle')} autoComplete="name" required />
          </Field>
          <Field id="wd-account" label={form.method === 'bank' ? t('payouts.accountNumber') : t('payouts.walletNumber')}>
            <input
              id="wd-account"
              className={`${inputClass} font-latin`}
              dir="ltr"
              inputMode={form.method === 'bank' ? 'text' : 'tel'}
              placeholder={form.method === 'bank' ? 'PK36SCBL0000001123456702' : '03001234567'}
              value={form.accountNumber}
              onChange={set('accountNumber')}
              required
            />
          </Field>
          <Field id="wd-amount" label={t('payouts.amount')} hint={t('payouts.minimum', { amount: formatMoney(minimum) })}>
            <div className="flex gap-2">
              <input id="wd-amount" className={`${inputClass} font-latin`} dir="ltr" type="number" inputMode="decimal" min={minimum} max={balance.available} value={form.amount} onChange={set('amount')} required />
              <Button type="button" variant="secondary" size="md" onClick={() => { setForm((f) => ({ ...f, amount: String(balance.available) })); setError(''); }}>
                {t('payouts.max')}
              </Button>
            </div>
          </Field>

          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><AutoText text={error} />
            </p>
          )}
          {done && (
            <p role="status" className="flex items-start gap-2 rounded-2xl bg-green-50 p-3 text-sm font-semibold text-green-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {t('payouts.requested', { amount: formatMoney(done.amount), destination: done.destination, hours: data.processingHours || 24 })}
            </p>
          )}
          <Button type="submit" size="lg" disabled={busy || !canSubmit} icon={busy ? Loader2 : ArrowUpRight}>
            {busy ? t('payouts.sending') : t('payouts.submit', { amount: formatMoney(amount || 0) })}
          </Button>
        </form>
      )}

      <h3 className="mt-6 text-base font-bold text-neutral-900">{t('payouts.history')}</h3>
      {payouts.length === 0 ? (
        <p className="mt-2 text-sm text-neutral-500">{t('payouts.empty')}</p>
      ) : (
        <ul className="mt-2 divide-y divide-neutral-100">
          {payouts.map((p) => (
            <li key={p._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <Wallet className="h-5 w-5 text-green-700" aria-hidden="true" />
                <div>
                  <p className="font-bold text-neutral-900 font-latin" dir="ltr">{p.destination}</p>
                  <p className="text-xs text-neutral-500">
                    {formatDate ? formatDate(p.createdAt) : new Date(p.createdAt).toLocaleDateString()}
                    {p.transferReference && <span className="font-latin" dir="ltr"> · {t('payouts.transferRef')} {p.transferReference}</span>}
                    {p.status === 'pending' && p.expectedBy && <> · {t('payouts.expectedBy', { date: formatDate ? formatDate(p.expectedBy) : new Date(p.expectedBy).toLocaleString() })}</>}
                    {p.isSimulated && <> · {t('payments.sandbox')}</>}
                  </p>
                  {p.rejectionReason && <p className="text-xs text-red-700"><AutoText text={p.rejectionReason} /></p>}
                </div>
              </div>
              <div className="text-end">
                <p className="font-latin font-bold text-neutral-900">{formatMoney(p.amount)}</p>
                <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${statusClass[p.status]}`}>{statusLabel[p.status]}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
