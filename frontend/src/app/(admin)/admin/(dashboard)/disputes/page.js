'use client';

import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  MessageSquare,
  User,
  Clock,
  CheckCircle2,
  Flag,
  Search,
  XCircle,
} from 'lucide-react';
import * as api from '@/lib/api';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';

import { toast } from '@/components/ui/ToastProvider';
const OPEN_STATUSES = ['open', 'under-review'];

const STATUS_STYLE = {
  open: 'bg-error-light text-error',
  'under-review': 'bg-warning-light text-warning',
  resolved: 'bg-green-50 text-green-800',
  dismissed: 'bg-neutral-100 text-neutral-600',
};

const STATUS_LABEL = {
  open: 'Open',
  'under-review': 'Under review',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' });
}

function DisputeActions({ dispute, onUpdated }) {
  const [note, setNote] = useState(dispute.resolution || '');
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');

  const submit = async (status) => {
    setError('');
    if (status !== 'under-review' && note.trim().length < 3) {
      setError('Write a short resolution note. Both parties will see it.');
      return;
    }
    setSaving(status);
    try {
      const data = await api.resolveDispute(dispute._id, { status, resolution: note.trim() || undefined });
      onUpdated(data.dispute);
      toast.success({ 'under-review': 'Dispute moved to review.', resolved: 'Dispute resolved.', dismissed: 'Dispute dismissed.' }[status] || 'Dispute updated.');
    } catch (err) {
      setError(err.message || 'Could not update this dispute.');
    } finally {
      setSaving('');
    }
  };

  return (
    <div className="w-full lg:w-80 shrink-0 space-y-3">
      <label htmlFor={`note-${dispute._id}`} className="block text-xs font-bold uppercase tracking-wider text-neutral-500">
        Resolution note
      </label>
      <textarea
        id={`note-${dispute._id}`}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="Explain the decision. Both parties are notified."
        className="w-full resize-y rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-green-800 focus:ring-4 focus:ring-green-800/10"
      />
      {error && <p role="alert" className="text-xs font-semibold text-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {dispute.status === 'open' && (
          <button
            type="button"
            onClick={() => submit('under-review')}
            disabled={Boolean(saving)}
            className="px-3 py-2 rounded-full border border-neutral-200 text-xs font-bold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
          >
            {saving === 'under-review' ? 'Saving…' : 'Mark under review'}
          </button>
        )}
        <button
          type="button"
          onClick={() => submit('resolved')}
          disabled={Boolean(saving)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-green-800 text-xs font-bold text-white hover:bg-green-900 disabled:opacity-50"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {saving === 'resolved' ? 'Saving…' : 'Resolve'}
        </button>
        <button
          type="button"
          onClick={() => submit('dismissed')}
          disabled={Boolean(saving)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-red-200 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
        >
          <XCircle className="w-3.5 h-3.5" />
          {saving === 'dismissed' ? 'Saving…' : 'Dismiss'}
        </button>
      </div>
    </div>
  );
}

export default function DisputeManagementPage() {
  const [disputes, setDisputes] = useState([]);
  const [filter, setFilter] = useState('open');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.getAdminDisputes()
      .then((data) => { if (!cancelled) setDisputes(data.disputes || []); })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message || 'Unable to load disputes.');
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
  }, []);

  if (isLoading) return <PageDataSkeleton label="Loading disputes" rows={4} />;

  const handleUpdated = (updated) => {
    setDisputes((prev) => prev.map((d) => (d._id === updated._id ? { ...d, ...updated } : d)));
  };

  const openCount = disputes.filter((d) => OPEN_STATUSES.includes(d.status || 'open')).length;
  const term = search.trim().toLowerCase();
  const displayed = disputes
    .filter((d) => (filter === 'open'
      ? OPEN_STATUSES.includes(d.status || 'open')
      : !OPEN_STATUSES.includes(d.status || 'open')))
    .filter((d) => !term || [d.reason, d.description, d.job?.title, d.raisedBy?.name, d.against?.name]
      .some((value) => String(value || '').toLowerCase().includes(term)));

  return (
    <div className="space-y-8 animate-fade-in">
      {loadError && (
        <InlineLoadError message={loadError} onRetry={() => window.location.reload()} />
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-neutral-900">Disputes & Complaints</h1>
          <p className="text-neutral-500 mt-2">Review complaints between customers and workers and record a decision. Both parties are notified.</p>
        </div>
        {openCount > 0 && (
          <div className="px-4 py-2 bg-error-light text-error text-sm font-bold rounded-full flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            {openCount} awaiting a decision
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-neutral-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-neutral-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex gap-2">
            {[['open', 'Needs action'], ['closed', 'Closed']].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                aria-pressed={filter === value}
                className={`px-4 py-2 text-sm font-semibold rounded-full transition-colors border ${filter === value ? 'bg-green-800 text-white border-green-800' : 'text-neutral-600 hover:bg-neutral-50 border-neutral-200'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search reason, job or person"
              aria-label="Search disputes"
              className="w-full rounded-full border border-neutral-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-green-800"
            />
          </div>
        </div>

        <div className="divide-y divide-neutral-100">
          {displayed.length === 0 ? (
            <div className="p-12 text-center text-neutral-400">
              {filter === 'open' ? 'No disputes need action.' : 'No closed disputes yet.'}
            </div>
          ) : displayed.map((dispute) => {
            const status = dispute.status || 'open';
            const isOpen = OPEN_STATUSES.includes(status);
            return (
              <div key={dispute._id} className="p-6">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
                  <div className="flex items-start gap-4 flex-1 min-w-0">
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${STATUS_STYLE[status]}`}>
                      {isOpen ? <AlertTriangle className="w-6 h-6" /> : <CheckCircle2 className="w-6 h-6" />}
                    </div>
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-3">
                        <h3 className="text-base font-bold text-neutral-900">{dispute.reason || 'Dispute'}</h3>
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider ${STATUS_STYLE[status]}`}>
                          {STATUS_LABEL[status] || status}
                        </span>
                      </div>
                      {dispute.description && (
                        <p className="text-sm text-neutral-600 whitespace-pre-line">{dispute.description}</p>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1 text-sm">
                        <div className="flex items-center gap-2 text-neutral-500">
                          <User className="w-4 h-4" />
                          <span className="font-semibold text-neutral-700">Raised by:</span>
                          {dispute.raisedBy?.name || 'Unknown'} {dispute.raisedBy?.role ? `(${dispute.raisedBy.role})` : ''}
                        </div>
                        <div className="flex items-center gap-2 text-neutral-500">
                          <Flag className="w-4 h-4" />
                          <span className="font-semibold text-neutral-700">Against:</span>
                          {dispute.against?.name || 'Unknown'} {dispute.against?.role ? `(${dispute.against.role})` : ''}
                        </div>
                        <div className="flex items-center gap-2 text-neutral-500">
                          <MessageSquare className="w-4 h-4" />
                          <span className="font-semibold text-neutral-700">Job:</span>
                          {dispute.job?.title || '—'}
                        </div>
                        <div className="flex items-center gap-2 text-neutral-500">
                          <Clock className="w-4 h-4" />
                          <span className="font-semibold text-neutral-700">Raised:</span>
                          {formatDate(dispute.createdAt)}
                        </div>
                      </div>
                      {!isOpen && dispute.resolution && (
                        <p className="mt-2 rounded-xl bg-neutral-50 p-3 text-sm text-neutral-700">
                          <span className="font-bold">Decision: </span>{dispute.resolution}
                        </p>
                      )}
                    </div>
                  </div>
                  {isOpen && <DisputeActions dispute={dispute} onUpdated={handleUpdated} />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
