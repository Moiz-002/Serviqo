'use client';

import React, { useEffect, useState } from 'react';
import { Calculator, Target, Gauge, Scale, RefreshCw } from 'lucide-react';
import * as api from '@/lib/api';

function formatPercent(value, signed = false) {
  if (value === null || value === undefined) return '—';
  return `${signed && value > 0 ? '+' : ''}${value}%`;
}

function Stat({ icon: Icon, label, value, hint }) {
  return (
    <div className="rounded-2xl border border-border bg-background/60 p-4">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-text-secondary">
        <Icon className="h-4 w-4 text-text-accent" aria-hidden="true" />
        {label}
      </div>
      <p className="mt-2 text-2xl font-bold text-text-primary">{value}</p>
      {hint && <p className="mt-1 text-xs text-text-secondary">{hint}</p>}
    </div>
  );
}

/**
 * Admin view of how Pricing Advisor estimates compare with the bids customers
 * finally accepted, plus customer feedback, per category.
 */
export default function PricingPerformancePanel() {
  const [performance, setPerformance] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.getPricingPerformance()
      .then((data) => {
        if (cancelled) return;
        setPerformance(data.performance);
        setStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message || 'Unable to load pricing accuracy.');
        setStatus('error');
      });
    return () => { cancelled = true; };
  }, [reloadToken]);

  const retry = () => {
    setStatus('loading');
    setReloadToken((value) => value + 1);
  };

  const feedbackTotal = performance
    ? performance.feedback.too_low + performance.feedback.about_right + performance.feedback.too_high
    : 0;

  return (
    <section aria-labelledby="pricing-performance-heading" className="rounded-[32px] border border-neutral-200 bg-white p-5 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl bg-green-800 p-2.5 text-white">
            <Calculator className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id="pricing-performance-heading" className="text-xl font-bold text-neutral-900">Pricing Advisor accuracy</h2>
            <p className="mt-1 text-sm text-neutral-500">
              Saved estimates compared with the bids customers accepted. All-time, not limited to the date range above.
            </p>
          </div>
        </div>
        {performance && (
          <span className="rounded-full border border-border bg-background px-3 py-1 text-xs font-bold text-text-secondary">
            Model {performance.modelVersion}
          </span>
        )}
      </div>

      <div aria-live="polite">
        {status === 'loading' && (
          <p role="status" className="mt-6 flex items-center gap-2 text-sm font-medium text-neutral-500">
            <RefreshCw className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            Loading pricing accuracy…
          </p>
        )}
        {status === 'error' && (
          <div role="alert" className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-error/20 bg-error-light p-4 text-sm text-error">
            {error}
            <button type="button" onClick={retry} className="rounded-lg border border-error/30 px-3 py-1 font-bold hover:bg-white">Retry</button>
          </div>
        )}
        {status === 'ready' && performance && (
          <>
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat icon={Target} label="Jobs evaluated" value={performance.evaluatedJobs.toLocaleString()} hint="With an estimate and an accepted bid" />
              <Stat icon={Gauge} label="Within range" value={formatPercent(performance.withinRangeRate)} hint="Accepted bid inside the estimate" />
              <Stat icon={Scale} label="Median error" value={formatPercent(performance.medianAbsoluteError)} hint="Distance from estimate midpoint" />
              <Stat
                icon={Calculator}
                label="Customer feedback"
                value={feedbackTotal.toLocaleString()}
                hint={`${performance.feedback.about_right} about right · ${performance.feedback.too_low} too low · ${performance.feedback.too_high} too high`}
              />
            </div>

            {performance.categories.length ? (
              <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-100">
                <table className="w-full min-w-[640px] text-start text-sm">
                  <caption className="sr-only">Pricing accuracy by service category</caption>
                  <thead className="bg-neutral-50 text-xs uppercase tracking-wider text-neutral-500">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-bold">Category</th>
                      <th scope="col" className="px-4 py-3 font-bold">Evaluated</th>
                      <th scope="col" className="px-4 py-3 font-bold">Within range</th>
                      <th scope="col" className="px-4 py-3 font-bold">Median error</th>
                      <th scope="col" className="px-4 py-3 font-bold">Calibration</th>
                      <th scope="col" className="px-4 py-3 font-bold">Feedback (low / right / high)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {performance.categories.map((row) => (
                      <tr key={row.category}>
                        <th scope="row" className="px-4 py-3 font-semibold text-neutral-800">{row.category}</th>
                        <td className="px-4 py-3 text-neutral-700">{row.evaluated}</td>
                        <td className="px-4 py-3 text-neutral-700">{formatPercent(row.withinRangeRate)}</td>
                        <td className="px-4 py-3 text-neutral-700">{formatPercent(row.medianAbsoluteError)}</td>
                        <td className="px-4 py-3 text-neutral-700">
                          {row.calibrationFactor === 1 ? 'None' : formatPercent(Math.round((row.calibrationFactor - 1) * 1000) / 10, true)}
                        </td>
                        <td className="px-4 py-3 text-neutral-700">
                          {row.feedback.too_low} / {row.feedback.about_right} / {row.feedback.too_high}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-6 rounded-2xl bg-neutral-50 p-8 text-center text-sm text-neutral-500">
                No jobs with both an estimate and an accepted bid yet. Accuracy appears once customers hire workers.
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
