'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Briefcase, Search, ExternalLink, ChevronLeft, ChevronRight } from 'lucide-react';
import * as api from '@/lib/api';
import { CATEGORIES, CITIES } from '@/config/worker-constants';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';

const PAGE_SIZE = 20;
const STATUS_OPTIONS = [
  ['', 'All statuses'],
  ['open', 'Open for bids'],
  ['active', 'In progress'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
];

const STATUS_STYLE = {
  completed: 'bg-green-50 text-green-700 border border-green-100',
  active: 'bg-info-light text-info border border-info-light',
  cancelled: 'bg-neutral-100 text-neutral-500 border border-neutral-200',
  open: 'bg-warning-light text-warning border border-warning-light',
};

const selectClass = 'rounded-full border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-700 outline-none focus:border-green-800';

export default function PlatformActivityPage() {
  const [jobs, setJobs] = useState([]);
  const [stats, setStats] = useState({ open: 0, active: 0, completed: 0, cancelled: 0 });
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ q: '', status: '', category: '', city: '', paymentStatus: '' });
  const [query, setQuery] = useState('');
  // The key of the last request that finished; while it differs from the
  // current one, a newer request is in flight.
  const [loadedKey, setLoadedKey] = useState(null);
  const [loadError, setLoadError] = useState('');

  // Debounce the free-text search so each keystroke is not a request.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.q === query ? prev : { ...prev, q: query }));
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
    const key = params.toString();
    api.getAdminJobs(key)
      .then((data) => {
        if (cancelled) return;
        setJobs(data.jobs || []);
        setTotal(data.total || 0);
        setTotalPages(Math.max(1, data.totalPages || 1));
        if (data.statusCounts) setStats(data.statusCounts);
        setLoadError('');
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message || 'Unable to load platform activity.');
      })
      .finally(() => { if (!cancelled) setLoadedKey(key); });
    return () => { cancelled = true; };
  }, [filters, page]);

  const setFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const currentParams = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  Object.entries(filters).forEach(([key, value]) => { if (value) currentParams.set(key, value); });
  const isRefreshing = loadedKey !== currentParams.toString();

  if (loadedKey === null) return <PageDataSkeleton label="Loading platform activity" rows={5} />;

  return (
    <div className="space-y-8 animate-fade-in">
      {loadError && (
        <InlineLoadError message={loadError} onRetry={() => setFilters((prev) => ({ ...prev }))} />
      )}
      <div>
        <h1 className="text-3xl font-bold text-neutral-900">Platform Activity</h1>
        <p className="text-neutral-500 mt-2">Monitor and filter every service request on the platform.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          ['open', 'Open for bids'],
          ['active', 'In progress'],
          ['completed', 'Completed'],
          ['cancelled', 'Cancelled'],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter('status', filters.status === key ? '' : key)}
            aria-pressed={filters.status === key}
            className={`text-start bg-white p-5 rounded-3xl border shadow-sm transition-colors ${filters.status === key ? 'border-green-800 ring-2 ring-green-800/10' : 'border-neutral-200 hover:border-green-200'}`}
          >
            <p className="text-sm font-medium text-neutral-500">{label}</p>
            <p className="text-2xl font-bold text-neutral-900 mt-1">{stats[key] ?? 0}</p>
          </button>
        ))}
      </div>

      <div className="bg-white rounded-3xl border border-neutral-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-neutral-100 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-xl font-bold text-neutral-900">Jobs</h2>
            <span className="text-sm text-neutral-500" aria-live="polite">
              {isRefreshing ? 'Updating…' : `${total} matching`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
              <input
                type="search"
                placeholder="Search title or description"
                aria-label="Search jobs"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full ps-9 pe-4 py-2 bg-white border border-neutral-200 rounded-full text-sm outline-none focus:border-green-800"
              />
            </div>
            <select aria-label="Status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} className={selectClass}>
              {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select aria-label="Category" value={filters.category} onChange={(e) => setFilter('category', e.target.value)} className={selectClass}>
              <option value="">All categories</option>
              {CATEGORIES.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}
            </select>
            <select aria-label="City" value={filters.city} onChange={(e) => setFilter('city', e.target.value)} className={selectClass}>
              <option value="">All cities</option>
              {CITIES.map((city) => <option key={city} value={city}>{city}</option>)}
            </select>
            <select aria-label="Payment" value={filters.paymentStatus} onChange={(e) => setFilter('paymentStatus', e.target.value)} className={selectClass}>
              <option value="">Any payment</option>
              <option value="paid">Paid (demo)</option>
              <option value="unpaid">Unpaid</option>
            </select>
          </div>
        </div>

        <div className={`divide-y divide-neutral-100 ${isRefreshing ? 'opacity-60' : ''}`}>
          {jobs.length === 0 ? (
            <div className="p-12 text-center text-neutral-400">No jobs match these filters.</div>
          ) : jobs.map((job) => (
            <div key={job._id} className="p-6 hover:bg-neutral-50 transition-colors group">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div className="flex items-start gap-4 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-green-50 flex items-center justify-center text-green-800 shrink-0">
                    <Briefcase className="w-6 h-6" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-neutral-900">{job.title}</h3>
                      <span className="px-2 py-0.5 bg-neutral-100 text-neutral-500 text-[10px] font-bold rounded-md uppercase">
                        {String(job._id).slice(-6)}
                      </span>
                      {job.paymentStatus === 'paid' && (
                        <span className="px-2 py-0.5 bg-green-50 text-green-700 text-[10px] font-bold rounded-md uppercase">Paid · demo</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-neutral-500">
                      <span><span className="font-semibold text-neutral-700">Customer:</span> {job.customer?.name || 'Unknown'}</span>
                      <span><span className="font-semibold text-neutral-700">Worker:</span> {job.assignedWorker?.name || 'Not hired yet'}</span>
                      <span>{[job.category, job.location?.city].filter(Boolean).join(' · ')}</span>
                      <span>{job.totalBids || 0} bids</span>
                      <span>{new Date(job.createdAt).toLocaleDateString('en-PK')}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 lg:gap-8">
                  <div className="text-end hidden sm:block">
                    <p className="text-xs font-medium text-neutral-400 uppercase tracking-wider">Budget</p>
                    <p className="text-sm font-bold text-neutral-900">{job.budgetRange || '—'}</p>
                  </div>
                  <span className={`inline-flex min-w-[110px] justify-center px-3 py-1 rounded-full text-xs font-bold ${STATUS_STYLE[job.status] || STATUS_STYLE.open}`}>
                    {(job.status || 'open').toUpperCase()}
                  </span>
                  {job.status === 'open' && (
                    <Link
                      href={`/jobs/${job._id}`}
                      target="_blank"
                      aria-label={`Open public listing for ${job.title}`}
                      className="p-2.5 bg-white border border-neutral-200 rounded-xl text-neutral-400 hover:text-green-800 hover:border-green-200 transition-all"
                    >
                      <ExternalLink className="w-5 h-5" />
                    </Link>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="p-4 bg-neutral-50/50 border-t border-neutral-100 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1 || isRefreshing}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-full text-sm font-bold text-neutral-600 hover:bg-white disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" /> Previous
          </button>
          <span className="text-sm text-neutral-500">Page {page} of {totalPages}</span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages || isRefreshing}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-full text-sm font-bold text-neutral-600 hover:bg-white disabled:opacity-40"
          >
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
