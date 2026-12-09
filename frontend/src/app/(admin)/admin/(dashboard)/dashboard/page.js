'use client';

// Admin overview (Module 8, FE-5). Every number here comes from the API;
// nothing is a placeholder, so a card shows "—" when its source fails.

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Users,
  ShieldCheck,
  Briefcase,
  TrendingUp,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Wallet,
} from 'lucide-react';
import * as api from '@/lib/api';
import { InlineLoadError } from '@/components/ui/LoadingStates';

const StatsCard = ({ title, value, note, icon: Icon, colorClass, href }) => {
  const body = (
    <div className="flex items-start justify-between">
      <div>
        <p className="text-sm font-medium text-neutral-500">{title}</p>
        <h3 className="text-2xl font-bold text-neutral-900 mt-1">{value}</h3>
        {note && <p className="text-xs font-medium mt-2 text-neutral-500">{note}</p>}
      </div>
      <div className={`p-3 rounded-2xl ${colorClass}`}>
        <Icon className="w-6 h-6" />
      </div>
    </div>
  );
  const cls = 'block bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm hover:shadow-md transition-shadow';
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
};

const fmt = (value) => (value === null || value === undefined ? '—' : Number(value).toLocaleString('en-PK'));

function StatusRow({ label, state }) {
  const up = state === 'up';
  const unknown = state === 'unknown';
  return (
    <div className={`flex items-center justify-between p-3 rounded-2xl border ${up ? 'bg-green-50/50 border-green-200' : unknown ? 'bg-neutral-50 border-neutral-200' : 'bg-red-50 border-red-200'}`}>
      <div className="flex items-center gap-3">
        {up ? <CheckCircle2 className="w-5 h-5 text-green-700" /> : <AlertCircle className={`w-5 h-5 ${unknown ? 'text-neutral-400' : 'text-red-600'}`} />}
        <span className="text-sm font-medium text-neutral-900">{label}</span>
      </div>
      <span className={`text-xs font-bold ${up ? 'text-green-700' : unknown ? 'text-neutral-500' : 'text-red-700'}`}>
        {up ? 'OPERATIONAL' : unknown ? 'UNKNOWN' : 'DOWN'}
      </span>
    </div>
  );
}

export default function AdminDashboardPage() {
  const [analytics, setAnalytics] = useState(null);
  const [payments, setPayments] = useState(null);
  const [health, setHealth] = useState({ api: 'unknown', database: 'unknown', uptime: null });
  const [recentJobs, setRecentJobs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let isMounted = true;
    (async () => {
      setLoadError('');
      const [analyticsResult, jobsResult, paymentsResult, healthResult] = await Promise.allSettled([
        api.getAdminAnalytics(),
        api.getAdminJobs('limit=5'),
        api.getAdminPayments('limit=1'),
        api.getHealth(),
      ]);
      if (!isMounted) return;

      if (analyticsResult.status === 'fulfilled') {
        const s = analyticsResult.value;
        const trend = Array.isArray(s.trend) ? s.trend : [];
        setAnalytics({
          totalUsers: s.users?.total ?? 0,
          totalWorkers: s.users?.workers ?? 0,
          totalCustomers: s.users?.customers ?? 0,
          totalJobs: s.jobs?.total ?? 0,
          activeJobs: s.jobs?.active ?? 0,
          completedJobs: s.jobs?.completed ?? 0,
          pendingVerifications: s.pendingVerifications ?? 0,
          openDisputes: s.openDisputes ?? 0,
          pendingPayouts: s.pendingPayouts ?? 0,
          trendDays: trend.length,
          newUsers: trend.reduce((sum, d) => sum + (d.users || 0), 0),
          newJobs: trend.reduce((sum, d) => sum + (d.jobs || 0), 0),
        });
      }
      if (jobsResult.status === 'fulfilled') setRecentJobs(jobsResult.value.jobs || []);
      if (paymentsResult.status === 'fulfilled') setPayments(paymentsResult.value.summary);

      // The health route answers 503 with a JSON body when the database is down.
      const healthBody = healthResult.status === 'fulfilled' ? healthResult.value : healthResult.reason?.data;
      setHealth(healthBody
        ? { api: 'up', database: healthBody.database === 'up' ? 'up' : 'down', uptime: healthBody.uptime }
        : { api: 'down', database: 'unknown', uptime: null });

      const failed = [
        analyticsResult.status === 'rejected' && 'summary',
        jobsResult.status === 'rejected' && 'recent jobs',
        paymentsResult.status === 'rejected' && 'payments',
      ].filter(Boolean);
      if (failed.length) setLoadError(`Some values could not be loaded (${failed.join(', ')}).`);
      setIsLoading(false);
    })();
    return () => { isMounted = false; };
  }, [reload]);

  if (isLoading) {
    return (
      <div className="space-y-8 animate-fade-in">
        <div className="h-8 w-56 animate-pulse rounded-xl bg-neutral-200" />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="h-32 rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const a = analytics || {};
  const period = a.trendDays ? `in the last ${a.trendDays} days` : '';

  return (
    <div className="space-y-8 animate-fade-in">
      {loadError && <InlineLoadError message={loadError} onRetry={() => setReload((r) => r + 1)} />}
      <div>
        <h1 className="text-3xl font-bold text-neutral-900">Dashboard Overview</h1>
        <p className="text-neutral-500 mt-2">Live platform summary. All figures come from the database.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatsCard
          title="Total Users"
          value={fmt(analytics && a.totalUsers)}
          note={analytics ? `${fmt(a.totalCustomers)} customers · +${fmt(a.newUsers)} ${period}` : null}
          icon={Users}
          colorClass="bg-neutral-50 text-neutral-600"
          href="/admin/users"
        />
        <StatsCard
          title="Workers"
          value={fmt(analytics && a.totalWorkers)}
          note={analytics ? `${fmt(a.pendingVerifications)} awaiting verification` : null}
          icon={ShieldCheck}
          colorClass="bg-green-50 text-green-700"
          href="/admin/verification"
        />
        <StatsCard
          title="Active Jobs"
          value={fmt(analytics && a.activeJobs)}
          note={analytics ? `${fmt(a.totalJobs)} total · +${fmt(a.newJobs)} ${period}` : null}
          icon={Briefcase}
          colorClass="bg-accent-light text-green-700"
          href="/admin/jobs"
        />
        <StatsCard
          title="Completed Jobs"
          value={fmt(analytics && a.completedJobs)}
          icon={TrendingUp}
          colorClass="bg-green-900 text-white"
        />
        <StatsCard
          title="Open Disputes"
          value={fmt(analytics && a.openDisputes)}
          icon={AlertTriangle}
          colorClass="bg-error-light text-error"
          href="/admin/disputes"
        />
        <StatsCard
          title="Platform Revenue (demo)"
          value={payments ? `PKR ${fmt(payments.platformRevenue)}` : '—'}
          note={payments ? `${fmt(payments.transactions)} simulated payments · PKR ${fmt(payments.grossVolume)} volume` : null}
          icon={Wallet}
          colorClass="bg-green-50 text-green-800"
          href="/admin/payments"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-xl font-bold text-neutral-900">Latest Jobs</h2>
            <Link href="/admin/jobs" className="text-sm font-bold text-green-800 hover:underline">View all</Link>
          </div>
          {recentJobs.length === 0 ? (
            <p className="py-8 text-center text-neutral-400">No jobs yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="text-start text-xs font-semibold text-neutral-400 uppercase tracking-wider border-b border-neutral-100">
                    <th className="pb-4 text-start">Job</th>
                    <th className="pb-4 text-start">Customer</th>
                    <th className="pb-4 text-start">Worker</th>
                    <th className="pb-4 text-start">Status</th>
                    <th className="pb-4 text-start">Budget</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-50">
                  {recentJobs.map((job) => (
                    <tr key={job._id}>
                      <td className="py-4">
                        <p className="text-sm font-semibold text-neutral-900">{job.title}</p>
                        <p className="text-xs text-neutral-400">ID: {String(job._id).slice(-6)}</p>
                      </td>
                      <td className="py-4 text-sm text-neutral-600">{job.customer?.name || 'Unknown'}</td>
                      <td className="py-4 text-sm text-neutral-600">{job.assignedWorker?.name || 'Not hired'}</td>
                      <td className="py-4">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          job.status === 'completed' ? 'bg-green-50 text-green-700'
                            : job.status === 'active' ? 'bg-primary-subtle text-primary'
                              : 'bg-warning-light text-warning'
                        }`}>
                          {job.status}
                        </span>
                      </td>
                      <td className="py-4 text-sm font-bold text-neutral-900">{job.budgetRange}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm">
            <h2 className="text-xl font-bold text-neutral-900 mb-6">System Status</h2>
            <div className="space-y-4">
              <StatusRow label="API Server" state={health.api} />
              <StatusRow label="Database" state={health.database} />
            </div>
            {health.uptime !== null && (
              <p className="mt-4 text-xs text-neutral-500">API uptime: {Math.floor(health.uptime / 3600)}h {Math.floor((health.uptime % 3600) / 60)}m</p>
            )}
          </div>

          <div className="bg-green-900 p-6 rounded-2xl text-white">
            <h2 className="text-lg font-bold mb-4 !text-white">Pending Verifications</h2>
            <p className="text-green-100 text-sm mb-6">
              {analytics
                ? `${fmt(a.pendingVerifications)} worker verification request${a.pendingVerifications === 1 ? '' : 's'} waiting for review.`
                : 'Verification queue unavailable.'}
            </p>
            <Link href="/admin/verification" className="block w-full py-3 bg-white text-neutral-900 font-bold rounded-full hover:bg-neutral-50 transition-colors text-center">
              Review Now
            </Link>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm">
            <h2 className="text-lg font-bold mb-2 text-neutral-900">Withdrawals to send</h2>
            <p className="text-neutral-600 text-sm mb-6">
              {analytics
                ? `${fmt(a.pendingPayouts)} worker withdrawal${a.pendingPayouts === 1 ? '' : 's'} waiting. Send from the company bank account within 24 hours, then mark as sent.`
                : 'Withdrawal queue unavailable.'}
            </p>
            <Link href="/admin/payments#withdrawals" className="block w-full py-3 bg-green-800 text-white font-bold rounded-full hover:bg-green-900 transition-colors text-center">
              Process withdrawals
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
