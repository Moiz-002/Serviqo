'use client';

// Lets the customer or hired worker on a job report a problem (Module 8,
// FE-4 needs disputes to be submitted before an admin can resolve them).
// The parent passes the user's existing disputes so a list of jobs makes one
// request, not one per job.

import React, { useState } from 'react';
import { Flag, AlertTriangle } from 'lucide-react';
import * as api from '@/lib/api';
import Button from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

const REASONS = ['notDone', 'quality', 'noShow', 'payment', 'behaviour', 'other'];
const OPEN = ['open', 'under-review'];

export function disputesForJob(disputes, jobId) {
  return (disputes || []).filter((d) => String(d.job?._id || d.job) === String(jobId));
}

export default function DisputeButton({ jobId, disputes = [], onCreated, size = 'md' }) {
  const { t, formatDate } = useLanguage();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const mine = disputesForJob(disputes, jobId);
  const hasOpen = mine.some((d) => OPEN.includes(d.status));

  const submit = async (event) => {
    event.preventDefault();
    if (!reason) return;
    setSending(true);
    setError('');
    try {
      // The reason is stored in English so admins read one language.
      const data = await api.createDispute({
        jobId,
        reason: {
          notDone: 'Work not done', quality: 'Poor quality of work', noShow: 'Did not show up',
          payment: 'Payment problem', behaviour: 'Rude or unsafe behaviour', other: 'Other',
        }[reason],
        description: details.trim(),
      });
      setSent(true);
      setReason('');
      setDetails('');
      onCreated?.(data.dispute);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Button variant="secondary" size={size} icon={Flag} onClick={() => { setOpen(true); setSent(false); }}>
        {t('disputes.report')}
      </Button>

      <Sheet open={open} onClose={() => setOpen(false)} title={t('disputes.title')} subtitle={t('disputes.subtitle')}>
        {mine.length > 0 && (
          <section className="mb-6">
            <h3 className="text-sm font-bold text-neutral-800">{t('disputes.yourReports')}</h3>
            <ul className="mt-2 space-y-2">
              {mine.map((d) => (
                <li key={d._id} className="rounded-2xl border border-neutral-200 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <AutoText className="font-bold" text={d.reason} />
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${OPEN.includes(d.status) ? 'bg-warning-light text-warning' : 'bg-green-50 text-green-800'}`}>
                      {t(`disputes.statusLabel.${d.status}`)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-neutral-500">{formatDate(d.createdAt)}</p>
                  {d.resolution && (
                    <p className="mt-2 rounded-xl bg-neutral-50 p-2 text-neutral-700">
                      <span className="font-bold">{t('disputes.decision')}: </span><AutoText text={d.resolution} />
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {sent ? (
          <p role="status" className="rounded-2xl bg-green-50 p-4 font-semibold text-green-800">{t('disputes.sent')}</p>
        ) : hasOpen ? null : (
          <form onSubmit={submit} className="space-y-5">
            <fieldset>
              <legend className="text-sm font-bold text-neutral-800">{t('disputes.reason')}</legend>
              <div className="mt-2 flex flex-wrap gap-2" role="radiogroup">
                {REASONS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={reason === key}
                    onClick={() => setReason(key)}
                    className={`rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors ${reason === key ? 'border-green-800 bg-green-50 text-green-800' : 'border-neutral-200 text-neutral-700 hover:border-green-200'}`}
                  >
                    {t(`disputes.reasons.${key}`)}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="block text-sm font-bold text-neutral-800">
              {t('disputes.details')}
              <textarea
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                maxLength={2000}
                rows={4}
                placeholder={t('disputes.detailsHint')}
                className="mt-1 w-full resize-y rounded-2xl border border-neutral-300 px-4 py-3 text-base font-normal outline-none focus:border-green-800 focus:ring-4 focus:ring-green-800/10"
              />
            </label>
            {error && (
              <p role="alert" className="flex items-center gap-2 rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" /> <AutoText text={error} />
              </p>
            )}
            <Button type="submit" size="lg" full disabled={!reason || sending}>
              {sending ? t('disputes.sending') : t('disputes.submit')}
            </Button>
          </form>
        )}
      </Sheet>
    </>
  );
}
