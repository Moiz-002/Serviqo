'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ShieldCheck,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Eye,
  FileText,
  Calendar,
  User,
  MapPin,
  X,
  Search,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import * as api from '@/lib/api';
import { getRealtimeSocket } from '@/lib/realtime';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';

import { toast } from '@/components/ui/ToastProvider';
export default function WorkerVerificationPage() {
  const [verifications, setVerifications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedVerification, setSelectedVerification] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState('');
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState('all');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('newest');
  const [refreshing, setRefreshing] = useState(false);
  const [liveIds, setLiveIds] = useState(() => new Set());
  // Time of the last load; "new" is measured against it, not the render clock.
  const [now, setNow] = useState(0);

  const submittedAt = (v) => new Date(v.submittedAt || v.cnicSubmittedAt || v.updatedAt || v.createdAt).getTime();

  const load = useCallback(({ quiet = false } = {}) => api.getPendingVerifications()
    .then((data) => {
      setNow(Date.now());
      const list = data.verifications || data.workers || [];
      setVerifications((previous) => {
        // Anything not in the previous list arrived while the page was open.
        if (quiet && previous.length) {
          const known = new Set(previous.map((v) => v._id));
          const fresh = list.filter((v) => !known.has(v._id)).map((v) => v._id);
          if (fresh.length) setLiveIds((ids) => new Set([...ids, ...fresh]));
        }
        return list;
      });
      setLoadError('');
      return list;
    })
    .catch((error) => {
      setLoadError(error.message || 'Unable to load pending verifications.');
      return [];
    })
    .finally(() => {
      setIsLoading(false);
      setRefreshing(false);
    }), []);

  useEffect(() => {
    let cancelled = false;
    load().then((list) => {
      if (cancelled) return;
      // Deep link from the admin notification: /admin/verification?worker=<id>
      const wanted = new URLSearchParams(window.location.search).get('worker');
      const match = wanted && list.find((v) => String(v._id) === wanted);
      if (match) setSelectedVerification(match);
    });
    return () => { cancelled = true; };
  }, [load]);

  // A worker submitted documents: refresh the queue live.
  useEffect(() => {
    const socket = getRealtimeSocket();
    const onNotification = (notification) => {
      if (notification?.type === 'worker_verification_submitted') {
        setRefreshing(true);
        load({ quiet: true });
      }
    };
    socket.on('notification:created', onNotification);
    return () => socket.off('notification:created', onNotification);
  }, [load]);

  const categories = useMemo(
    () => [...new Set(verifications.map((v) => v.serviceCategory).filter(Boolean))].sort(),
    [verifications],
  );

  const DAY = 24 * 60 * 60 * 1000;
  const counts = useMemo(() => {
    return {
      all: verifications.length,
      new: verifications.filter((v) => now - submittedAt(v) <= DAY || liveIds.has(v._id)).length,
      week: verifications.filter((v) => now - submittedAt(v) <= 7 * DAY).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verifications, liveIds, now]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return verifications
      .filter((v) => {
        if (period === 'new' && !(now - submittedAt(v) <= DAY || liveIds.has(v._id))) return false;
        if (period === 'week' && now - submittedAt(v) > 7 * DAY) return false;
        if (category && v.serviceCategory !== category) return false;
        if (!q) return true;
        return [v.name, v.phone, v.city, v.email].some((field) => String(field || '').toLowerCase().includes(q));
      })
      .sort((a, b) => (sort === 'newest' ? submittedAt(b) - submittedAt(a) : submittedAt(a) - submittedAt(b)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verifications, query, period, category, sort, liveIds, now]);

  const isNew = (v) => liveIds.has(v._id) || now - submittedAt(v) <= DAY;

  if (isLoading) return <PageDataSkeleton label="Loading worker verifications" rows={4} />;

  const handleApprove = async () => {
    if (!selectedVerification || actionLoading) return;
    setActionLoading(true);
    setActionError('');
    try {
      await api.approveVerification(selectedVerification._id);
      toast.success('Worker verified.');
      setVerifications((prev) => prev.filter((v) => v._id !== selectedVerification._id));
      setSelectedVerification(null);
    } catch (error) {
      setActionError(error.message || 'Unable to approve this worker verification.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!selectedVerification || actionLoading) return;
    if (rejectReason.trim().length < 10) return;
    setActionLoading(true);
    setActionError('');
    try {
      await api.rejectVerification(selectedVerification._id, { reason: rejectReason.trim() });
      toast.info('Verification rejected. The worker has been told why.');
      setVerifications((prev) => prev.filter((v) => v._id !== selectedVerification._id));
      setSelectedVerification(null);
      setRejectReason('');
    } catch (error) {
      setActionError(error.message || 'Unable to reject this worker verification.');
    } finally {
      setActionLoading(false);
    }
  };

  const documents = selectedVerification
    ? [
      { src: selectedVerification.cnicFront, label: 'CNIC front' },
      { src: selectedVerification.cnicBack, label: 'CNIC back' },
    ].filter((item) => item.src)
    : [];

  return (
    <div className="space-y-8 animate-fade-in">
      {loadError && (
        <InlineLoadError message={loadError} onRetry={() => window.location.reload()} />
      )}
      {/* Header Section */}
      <div>
        <h1 className="text-3xl font-bold text-neutral-900">Worker Verification</h1>
        <p className="text-neutral-500 mt-2">Review and approve worker identification documents and skills.</p>
      </div>

      {/* Verification Queue */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
        <div className="xl:col-span-2 space-y-4">
          <div className="bg-white rounded-[32px] border border-neutral-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-neutral-100 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl font-bold text-neutral-900">Pending Requests</h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { setRefreshing(true); load({ quiet: true }); }}
                    disabled={refreshing}
                    aria-label="Refresh pending requests"
                    className="rounded-xl p-2 text-neutral-500 hover:bg-neutral-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                  </button>
                  <span className="px-3 py-1 bg-green-50 text-green-800 text-xs font-bold rounded-full">
                    {verifications.length} PENDING
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by submission date">
                {[
                  { id: 'new', label: 'New (24h)', count: counts.new },
                  { id: 'week', label: 'This week', count: counts.week },
                  { id: 'all', label: 'All', count: counts.all },
                ].map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={period === chip.id}
                    onClick={() => setPeriod(chip.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${period === chip.id ? 'border-green-800 bg-green-800 text-white' : 'border-neutral-200 text-neutral-600 hover:border-green-200'}`}
                  >
                    {chip.id === 'new' && <UserPlus className="h-3.5 w-3.5" />}
                    {chip.label}
                    <span className={`rounded-full px-1.5 ${period === chip.id ? 'bg-white/20' : 'bg-neutral-100'}`}>{chip.count}</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]">
                <label className="relative">
                  <span className="sr-only">Search pending workers</span>
                  <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search name, phone or city"
                    className="w-full rounded-xl border border-neutral-200 bg-neutral-50 py-2.5 pe-3 ps-9 text-sm outline-none focus:border-primary"
                  />
                </label>
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  aria-label="Filter by skill"
                  className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm outline-none focus:border-primary"
                >
                  <option value="">All skills</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value)}
                  aria-label="Sort requests"
                  className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm outline-none focus:border-primary"
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                </select>
              </div>
            </div>
            <div className="divide-y divide-neutral-100">
              {verifications.length === 0 ? (
                <div className="p-12 text-center text-neutral-400">No pending verifications.</div>
              ) : visible.length === 0 ? (
                <div className="p-12 text-center text-neutral-400">No requests match these filters.</div>
              ) : visible.map((verification) => (
                <div
                  key={verification._id}
                  className={`p-6 hover:bg-neutral-50 transition-all cursor-pointer group ${
                    selectedVerification?._id === verification._id ? 'bg-green-50/30' : ''
                  }`}
                  onClick={() => setSelectedVerification(verification)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-2xl bg-secondary-50 flex items-center justify-center text-secondary-600 overflow-hidden">
                        {verification.profilePicture ? (
                          <img src={api.getImageUrl(verification.profilePicture)} alt={`${verification.name} profile`} className="h-full w-full object-cover" />
                        ) : (
                          <User className="w-6 h-6" />
                        )}
                      </div>
                      <div>
                        <h3 className="flex items-center gap-2 text-sm font-bold text-neutral-900 group-hover:text-green-800 transition-colors">
                          {verification.name}
                          {isNew(verification) && (
                            <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-neutral-900">New</span>
                          )}
                        </h3>
                        <p className="text-xs text-neutral-500">{verification.serviceCategory || verification.phone}</p>
                      </div>
                    </div>
                    <div className="text-end">
                      <p className="text-xs font-medium text-neutral-400">Submitted</p>
                      <p className="text-xs font-bold text-neutral-900">
                        {new Date(submittedAt(verification)).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center gap-3">
                    {[verification.cnicFront, verification.cnicBack].filter(Boolean).length > 0 ? (
                      <div className="flex -space-x-2">
                        {[verification.cnicFront, verification.cnicBack].filter(Boolean).map((img, i) => (
                          <div key={i} className="w-8 h-8 rounded-lg border-2 border-white bg-neutral-100 overflow-hidden">
                            <img src={api.getImageUrl(img)} alt={`CNIC ${i + 1}`} className="w-full h-full object-cover" />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-neutral-400">No documents yet</span>
                    )}
                    {[verification.cnicFront, verification.cnicBack].filter(Boolean).length > 0 && (
                      <span className="text-xs text-neutral-400">{[verification.cnicFront, verification.cnicBack].filter(Boolean).length} Document(s)</span>
                    )}
                    <button type="button" onClick={(event) => { event.stopPropagation(); setSelectedVerification(verification); }} aria-label={`Review documents for ${verification.name}`} className="ms-auto p-2 bg-white border border-neutral-200 rounded-xl text-neutral-400 group-hover:text-green-800 group-hover:border-green-200 transition-all">
                      <Eye className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Detailed View Panel */}
        <div className="xl:col-span-1">
          {selectedVerification ? (
            <div className="bg-white rounded-[32px] border border-neutral-200 shadow-sm p-4 sm:p-6 space-y-6 sticky top-24">
              <div className="flex justify-end">
                <button type="button" onClick={() => setSelectedVerification(null)} aria-label="Close verification details" className="rounded-xl p-2 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="text-center">
                <div className="w-20 h-20 rounded-full bg-secondary-50 flex items-center justify-center text-secondary-600 mx-auto border-4 border-secondary-100">
                  {selectedVerification.profilePicture ? (
                    <img src={api.getImageUrl(selectedVerification.profilePicture)} alt="" className="w-full h-full object-cover rounded-full" />
                  ) : (
                    <User className="w-10 h-10" />
                  )}
                </div>
                <h2 className="mt-4 text-xl font-bold text-neutral-900">{selectedVerification.name}</h2>
                <p className="text-sm text-neutral-500">{selectedVerification.serviceCategory || selectedVerification.phone}</p>
              </div>

              <div className="space-y-4 pt-4 border-t border-neutral-100">
                <div className="flex items-center gap-3">
                  <Calendar className="w-5 h-5 text-neutral-400" />
                  <div>
                    <p className="text-xs text-neutral-400">Application Date</p>
                    <p className="text-sm font-bold text-neutral-900">
                      {selectedVerification.createdAt ? new Date(selectedVerification.createdAt).toLocaleDateString() : '—'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <FileText className="w-5 h-5 text-neutral-400" />
                  <div>
                    <p className="text-xs text-neutral-400">Worker ID</p>
                    <p className="text-sm font-bold text-neutral-900">{String(selectedVerification._id).slice(-8)}</p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Documents</p>
                {documents.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3">
                    {documents.map((item) => (
                      <div key={item.label} className="aspect-[3/2] rounded-2xl bg-neutral-100 border border-neutral-200 overflow-hidden relative group cursor-zoom-in">
                        <a
                          href={api.getImageUrl(item.src)}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${item.label} in a new tab`}
                          className="block h-full w-full"
                        >
                          <img src={api.getImageUrl(item.src)} alt={item.label} className="h-full w-full object-contain bg-neutral-100" />
                        </a>
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                          <ExternalLink className="w-5 h-5 text-white" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-neutral-400 text-center py-4">No documents uploaded yet</p>
                )}
              </div>

              <div className="flex flex-col gap-3 pt-6">
                {actionError && (
                  <p role="alert" className="rounded-xl border border-error/20 bg-error-light p-3 text-sm text-error">
                    {actionError}
                  </p>
                )}
                <label htmlFor="rejection-reason" className="text-sm font-bold text-neutral-700">Note for worker when rejecting</label>
                <textarea id="rejection-reason" value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} rows={3} placeholder="Example: Upload a clear CNIC back image." className="w-full rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" />
                <button
                  onClick={handleApprove}
                  disabled={actionLoading}
                  className="w-full py-3.5 bg-accent text-neutral-900 font-bold rounded-2xl hover:bg-accent-hover transition-colors shadow-lg shadow-accent/20 flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  {actionLoading ? 'Processing…' : 'Approve Worker'}
                </button>
                <button
                  onClick={handleReject}
                  disabled={actionLoading || rejectReason.trim().length < 10}
                  className="w-full py-3.5 bg-white border border-error text-error font-bold rounded-2xl hover:bg-error-light transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <XCircle className="w-5 h-5" />
                  Reject Application
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-neutral-50 rounded-[32px] border-2 border-dashed border-neutral-200 p-12 text-center flex flex-col items-center justify-center min-h-[400px]">
              <div className="w-16 h-16 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-400 mb-4">
                <ShieldCheck className="w-8 h-8" />
              </div>
              <p className="text-neutral-500 font-medium">Select an application from the queue to review details</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
