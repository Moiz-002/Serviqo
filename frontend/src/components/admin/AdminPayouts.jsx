'use client';

// Admin: worker withdrawal requests. In live mode an administrator sends the
// money from the bank/wallet and records the transfer reference here, or
// returns the request to the worker's balance with a reason. Sandbox
// withdrawals complete automatically and appear here for monitoring.

import React, { useCallback, useEffect, useState } from 'react';
import * as api from '@/lib/api';

const money = (value) => `PKR ${Number(value || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
const STATUS = {
  pending: ['Waiting to send', 'bg-neutral-100 text-neutral-700'],
  completed: ['Sent', 'bg-green-50 text-green-800'],
  rejected: ['Returned', 'bg-red-50 text-red-700'],
};

export default function AdminPayouts() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [acting, setActing] = useState(null); // { id, action, value }
  const [actionError, setActionError] = useState('');

  const load = useCallback(() => api.getAdminPayouts(status)
    .then((result) => { setData(result); setError(''); })
    .catch((err) => setError(err.message)), [status]);
  useEffect(() => { load(); }, [load]);

  const submit = async () => {
    setActionError('');
    try {
      await api.processPayout(acting.id, acting.action === 'complete'
        ? { action: 'complete', transferReference: acting.value }
        : { action: 'reject', reason: acting.value });
      setActing(null);
      load();
    } catch (err) {
      setActionError(err.message);
    }
  };

  return (
    <div id="withdrawals" className="bg-white rounded-3xl border border-neutral-200 shadow-sm overflow-hidden scroll-mt-24">
      <div className="p-5 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-neutral-900">Worker withdrawals</h2>
          <p className="text-sm text-neutral-500">
            Check each request, send it from the company bank account within 24 hours, then click Mark sent and enter the transfer reference.
            {data?.environment !== 'live' && ' (Sandbox: test data, no real money.)'}
          </p>
        </div>
        <select aria-label="Withdrawal status" className="rounded-full border border-neutral-200 bg-white px-3 py-2 text-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>
          <option value="pending">Waiting to send</option>
          <option value="completed">Sent</option>
          <option value="rejected">Returned</option>
        </select>
      </div>
      {error && <p className="p-5 text-sm text-red-700">{error}</p>}
      {data && data.payouts.length === 0 && <p className="p-12 text-center text-neutral-400">No withdrawals.</p>}
      {data && data.payouts.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-semibold text-neutral-400 uppercase tracking-wider border-b border-neutral-100">
                <th className="p-4 text-start">Reference</th>
                <th className="p-4 text-start">Worker</th>
                <th className="p-4 text-start">Send to</th>
                <th className="p-4 text-end">Amount</th>
                <th className="p-4 text-start">Status</th>
                <th className="p-4 text-start">Action</th>
              </tr>
            </thead>
            <tbody>
              {data.payouts.map((p) => (
                <tr key={p._id} className="border-b border-neutral-50 align-top">
                  <td className="p-4">
                    <span className="font-mono text-xs text-neutral-600">{p.reference}</span>
                    <p className="text-xs text-neutral-400">{new Date(p.createdAt).toLocaleString('en-PK')}</p>
                  </td>
                  <td className="p-4 text-neutral-700">{p.worker?.name || '—'}<p className="text-xs text-neutral-400">{p.worker?.phone}</p></td>
                  <td className="p-4 text-neutral-700">{p.destination}<p className="text-xs text-neutral-400">{p.accountTitle}</p></td>
                  <td className="p-4 text-end font-bold text-neutral-900">{money(p.amount)}</td>
                  <td className="p-4">
                    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span>
                    {p.isSimulated && <span className="ms-1 inline-block rounded-full bg-warning-light px-2 py-0.5 text-xs font-bold text-warning">Sandbox</span>}
                    {p.transferReference && <p className="mt-1 font-mono text-xs text-neutral-500">{p.transferReference}</p>}
                    {p.status === 'pending' && p.expectedBy && (
                      <p className={`mt-1 text-xs font-semibold ${new Date(p.expectedBy) < new Date() ? 'text-red-700' : 'text-neutral-500'}`}>
                        Due by {new Date(p.expectedBy).toLocaleString('en-PK')}
                      </p>
                    )}
                    {p.rejectionReason && <p className="mt-1 text-xs text-neutral-500">{p.rejectionReason}</p>}
                  </td>
                  <td className="p-4">
                    {p.status !== 'pending' ? '—' : acting?.id === p._id ? (
                      <div className="space-y-2 min-w-56">
                        <input
                          aria-label={acting.action === 'complete' ? 'Transfer reference' : 'Reason'}
                          className="w-full rounded-xl border border-neutral-300 px-3 py-2"
                          placeholder={acting.action === 'complete' ? 'Bank / wallet transfer ref.' : 'Reason for the worker'}
                          value={acting.value}
                          onChange={(e) => setActing({ ...acting, value: e.target.value })}
                        />
                        {actionError && <p className="text-xs text-red-700">{actionError}</p>}
                        <div className="flex gap-2">
                          <button type="button" onClick={submit} className="rounded-full bg-green-800 px-3 py-1.5 text-xs font-bold text-white">Save</button>
                          <button type="button" onClick={() => { setActing(null); setActionError(''); }} className="rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-bold">Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setActing({ id: p._id, action: 'complete', value: '' })} className="rounded-full bg-green-800 px-3 py-1.5 text-xs font-bold text-white">Mark sent</button>
                        <button type="button" onClick={() => setActing({ id: p._id, action: 'reject', value: '' })} className="rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-bold text-red-700">Return</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
