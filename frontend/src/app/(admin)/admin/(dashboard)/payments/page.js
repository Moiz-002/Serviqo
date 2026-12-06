'use client';

// Admin view of Safepay transactions (Module 6, FE-4) with platform revenue
// totals, the active commission rules (FE-3) and worker withdrawals.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Search, Wallet, Percent, Receipt, AlertCircle, FlaskConical } from 'lucide-react';
import * as api from '@/lib/api';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';
import AdminPayouts from '@/components/admin/AdminPayouts';

const money = (value) => `PKR ${Number(value || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
const selectClass = 'rounded-full border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-700 outline-none focus:border-green-800';

function Stat({ icon: Icon, label, value }) {
  return (
    <div className="bg-white p-5 rounded-3xl border border-neutral-200 shadow-sm">
      <Icon className="w-5 h-5 text-green-700" />
      <p className="mt-2 text-sm text-neutral-500">{label}</p>
      <p className="text-2xl font-bold text-neutral-900">{value}</p>
    </div>
  );
}

export default function AdminPaymentsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ status: '', method: '', q: '' });
  const [query, setQuery] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setFilters((f) => (f.q === query ? f : { ...f, q: query })), 350);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ limit: '200' });
    Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
    api.getAdminPayments(params.toString())
      .then((result) => { if (!cancelled) { setData(result); setError(''); } })
      .catch((err) => { if (!cancelled) setError(err.message || 'Unable to load payments.'); });
    return () => { cancelled = true; };
  }, [filters, reload]);

  if (error && !data) return <InlineLoadError message={error} onRetry={() => setReload((r) => r + 1)} />;
  if (!data) return <PageDataSkeleton label="Loading payments" rows={5} />;

  const { payments = [], summary = {}, rules } = data;

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-neutral-900">Payments</h1>
          <p className="text-neutral-500 mt-2">Safepay transactions, platform commission and worker payouts.</p>
        </div>
        <span className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ${data?.gateway?.enabled ? 'bg-green-50 text-green-800' : 'bg-warning-light text-warning'}`}>
          <FlaskConical className="w-4 h-4" />
          {data?.gateway?.enabled
            ? `Safepay · ${data.gateway.environment === 'production' ? 'Live' : 'Sandbox'}`
            : 'Safepay not configured'}
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat icon={Wallet} label="Gross volume" value={money(summary.grossVolume)} />
        <Stat icon={Percent} label="Platform revenue" value={money(summary.platformRevenue)} />
        <Stat icon={Receipt} label="Successful payments" value={summary.transactions || 0} />
        <Stat icon={AlertCircle} label="Declined attempts" value={summary.failedAttempts || 0} />
      </div>

      {rules && (
        <div className="bg-white rounded-3xl border border-neutral-200 shadow-sm p-6">
          <h2 className="text-lg font-bold text-neutral-900">Commission rules</h2>
          <p className="text-sm text-neutral-500 mt-1">
            Deducted from the worker&apos;s payout. Minimum fee {money(rules.minimumFee)}. Configure with the COMMISSION_RULES setting.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {rules.tiers.map((tier) => (
              <div key={tier.label} className="rounded-2xl bg-green-50 px-4 py-3">
                <p className="text-xs font-semibold text-green-800">{tier.label}</p>
                <p className="text-xl font-black text-green-900">{Math.round(tier.rate * 1000) / 10}%</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-3xl border border-neutral-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-neutral-100 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search reference, receipt or Safepay tracker"
              aria-label="Search payments"
              className="w-full ps-9 pe-4 py-2 border border-neutral-200 rounded-full text-sm outline-none focus:border-green-800"
            />
          </div>
          <select aria-label="Status" className={selectClass} value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
            <option value="">All outcomes</option>
            <option value="succeeded">Successful</option>
            <option value="pending">Processing</option>
            <option value="failed">Declined</option>
          </select>
          <select aria-label="Method" className={selectClass} value={filters.method} onChange={(e) => setFilters((f) => ({ ...f, method: e.target.value }))}>
            <option value="">All methods</option>
            <option value="safepay">Safepay</option>
            <option value="card">Card (demo, legacy)</option>
            <option value="jazzcash">JazzCash (demo, legacy)</option>
            <option value="easypaisa">EasyPaisa (demo, legacy)</option>
          </select>
        </div>

        {payments.length === 0 ? (
          <p className="p-12 text-center text-neutral-400">No transactions match.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs font-semibold text-neutral-400 uppercase tracking-wider border-b border-neutral-100">
                  <th className="p-4 text-start">Reference</th>
                  <th className="p-4 text-start">Job</th>
                  <th className="p-4 text-start">Customer → Worker</th>
                  <th className="p-4 text-start">Method</th>
                  <th className="p-4 text-end">Amount</th>
                  <th className="p-4 text-end">Fee</th>
                  <th className="p-4 text-start">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-50">
                {payments.map((p) => (
                  <tr key={p._id}>
                    <td className="p-4">
                      {p.status === 'succeeded' ? (
                        <Link href={`/receipts/${p._id}`} className="font-mono text-xs font-bold text-green-800 hover:underline">{p.reference}</Link>
                      ) : (
                        <span className="font-mono text-xs text-neutral-600">{p.reference}</span>
                      )}
                      <p className="text-xs text-neutral-400">{new Date(p.createdAt).toLocaleString('en-PK')}</p>
                    </td>
                    <td className="p-4 text-neutral-700">{p.job?.title || '—'}</td>
                    <td className="p-4 text-neutral-600">{p.customer?.name || '—'} → {p.worker?.name || '—'}</td>
                    <td className="p-4 text-neutral-600">{p.instrumentLabel}</td>
                    <td className="p-4 text-end font-bold text-neutral-900">{money(p.amount)}</td>
                    <td className="p-4 text-end text-neutral-600">{p.status === 'succeeded' ? money(p.commissionAmount) : '—'}</td>
                    <td className="p-4">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${p.status === 'succeeded' ? 'bg-green-50 text-green-800' : p.status === 'pending' ? 'bg-neutral-100 text-neutral-700' : 'bg-red-50 text-red-700'}`}>
                        {p.status === 'succeeded' ? 'Successful' : p.status === 'pending' ? 'Processing' : 'Declined'}
                      </span>
                      {p.failureReason && <p className="mt-1 text-xs text-neutral-500">{p.failureReason}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminPayouts />
    </div>
  );
}
