'use client';

// Live progress of a hired job. The hired worker moves it forward
// (on the way → arrived → started → work done); the customer sees the same
// timeline update in real time and then confirms completion.

import React, { useEffect, useRef, useState } from 'react';
import { Car, MapPinCheck, Hammer, CheckCircle2, Handshake, Loader2, AlertCircle } from 'lucide-react';
import * as api from '@/lib/api';
import { getRealtimeSocket } from '@/lib/realtime';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

import { useToast } from '@/components/ui/ToastProvider';
export const PROGRESS_STEPS = [
  { id: 'on_the_way', icon: Car },
  { id: 'arrived', icon: MapPinCheck },
  { id: 'started', icon: Hammer },
  { id: 'work_done', icon: CheckCircle2 },
];

const stepIndex = (progress) => PROGRESS_STEPS.findIndex((s) => s.id === progress);

export default function JobProgress({ jobId, job: initialJob, mode = 'customer', className = '' }) {
  const { t, formatDate } = useLanguage();
  const toast = useToast();
  const [state, setState] = useState(() => ({
    progress: initialJob?.progress || null,
    history: initialJob?.progressHistory || [],
    status: initialJob?.status || null,
  }));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const busy = useRef(false);

  useEffect(() => {
    if (!initialJob) return;
    // The parent may pass a stale copy (e.g. after a payment update) while
    // live events already moved progress on: keep whichever is newer.
    setState((s) => {
      const incoming = initialJob.progressHistory || [];
      const newer = incoming.length >= s.history.length;
      return {
        progress: newer ? (initialJob.progress || null) : s.progress,
        history: newer ? incoming : s.history,
        status: initialJob.status || s.status,
      };
    });
  }, [initialJob]);

  // Live updates from the other side.
  useEffect(() => {
    const socket = getRealtimeSocket();
    const onProgress = (payload) => {
      if (String(payload?.jobId) !== String(jobId)) return;
      setState((s) => ({ ...s, progress: payload.progress, history: payload.progressHistory || s.history }));
    };
    const onStatus = (payload) => {
      if (String(payload?.jobId) !== String(jobId)) return;
      setState((s) => ({ ...s, status: payload.status }));
    };
    socket.on('job:progress', onProgress);
    socket.on('job:status', onStatus);
    return () => {
      socket.off('job:progress', onProgress);
      socket.off('job:status', onStatus);
    };
  }, [jobId]);

  if (!['active', 'completed'].includes(state.status)) return null;

  const completed = state.status === 'completed';
  const current = completed ? PROGRESS_STEPS.length - 1 : stepIndex(state.progress);
  const next = completed ? null : PROGRESS_STEPS[current + 1];
  const timeOf = (id) => state.history.filter((h) => h.step === id).pop()?.at;

  const advance = async (step) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(step);
    setError('');
    try {
      const data = await api.updateJobProgress(jobId, { step, note: note.trim() || undefined });
      setState((s) => ({ ...s, progress: data.progress, history: data.progressHistory || s.history }));
      setNote('');
      toast.success(t('toasts.progressUpdated'));
    } catch (err) {
      if (err.status === 409 && err.data?.progress) setState((s) => ({ ...s, progress: err.data.progress }));
      setError(err.message || t('progress.error'));
    } finally {
      busy.current = false;
      setSaving('');
    }
  };

  return (
    <section aria-labelledby={`progress-${jobId}`} className={`rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm md:p-6 ${className}`}>
      <h2 id={`progress-${jobId}`} className="text-lg font-bold text-neutral-900">{t('progress.title')}</h2>
      <p className="mt-1 text-sm text-neutral-600">
        {completed ? t('progress.completed') : mode === 'worker' ? t('progress.workerHint') : t('progress.customerHint')}
      </p>

      <ol className="mt-5 space-y-0">
        <li className="flex gap-3">
          <div className="flex flex-col items-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-green-800 text-white">
              <Handshake className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="w-0.5 flex-1 bg-green-800" aria-hidden="true" />
          </div>
          <p className="pb-5 pt-1.5 text-sm font-bold text-neutral-900">{t('progress.hired')}</p>
        </li>
        {PROGRESS_STEPS.map(({ id, icon: Icon }, index) => {
          const done = index <= current;
          const at = timeOf(id);
          const last = index === PROGRESS_STEPS.length - 1;
          return (
            <li key={id} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span className={`flex h-9 w-9 items-center justify-center rounded-full ${done ? 'bg-green-800 text-white' : 'border-2 border-neutral-200 bg-white text-neutral-400'}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                {!last && <span className={`w-0.5 flex-1 ${index < current ? 'bg-green-800' : 'bg-neutral-200'}`} aria-hidden="true" />}
              </div>
              <div className={last ? 'pt-1.5' : 'pb-5 pt-1.5'}>
                <p className={`text-sm font-bold ${done ? 'text-neutral-900' : 'text-neutral-500'}`}>
                  {t(`progress.${id}`)}
                  {done && <span className="sr-only"> · {t('progress.done')}</span>}
                </p>
                {at && <p className="text-xs text-neutral-500">{formatDate ? formatDate(at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : new Date(at).toLocaleString()}</p>}
                {state.history.filter((h) => h.step === id && h.note).map((h, i) => (
                  <AutoText key={i} as="p" className="mt-0.5 text-xs text-neutral-600" text={h.note} />
                ))}
              </div>
            </li>
          );
        })}
      </ol>

      {mode === 'worker' && next && (
        <div className="mt-5 space-y-3 border-t border-neutral-100 pt-5">
          <label className="block text-sm font-bold text-neutral-800">
            {t('progress.noteLabel')}
            <input
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 200))}
              placeholder={t('progress.notePlaceholder')}
              className="mt-1 w-full rounded-2xl border border-neutral-300 px-4 py-3 text-base outline-none focus:border-green-800 focus:ring-4 focus:ring-green-800/10"
            />
          </label>
          <button
            type="button"
            onClick={() => advance(next.id)}
            disabled={Boolean(saving)}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-green-800 px-6 text-base font-bold text-white transition-colors hover:bg-green-900 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <next.icon className="h-5 w-5" aria-hidden="true" />}
            {t(`progress.action_${next.id}`)}
          </button>
        </div>
      )}

      {mode === 'customer' && state.progress === 'work_done' && !completed && (
        <p className="mt-4 rounded-2xl bg-green-50 p-3 text-sm font-semibold text-green-900">{t('progress.confirmPrompt')}</p>
      )}

      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <AutoText text={error} />
        </p>
      )}
    </section>
  );
}
