'use client';

import { useState } from 'react';
import { AlertCircle, CheckCircle2, MapPin, Plus, Send, Tag } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import Button from '@/components/ui/Button';
import Chip, { fieldClass, textareaClass } from '@/components/ui/Chip';
import VoiceInputButton from '@/components/a11y/VoiceInputButton';

import { useToast } from '@/components/ui/ToastProvider';
const DAY_OPTIONS = [1, 2, 3, 7];

/**
 * Offer form used on the worker dashboard and the public job page.
 * Designed for low typing effort: number keypad for price, one-tap days,
 * ready-made sentences, and voice dictation for the message.
 */
export default function BidForm({ job, verified = true, onSubmitted }) {
  const { t, tCity, tBudget } = useLanguage();
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState(null);
  const [customDays, setCustomDays] = useState('');
  const [showCustomDays, setShowCustomDays] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const phrases = t('bid.phrases');
  const addText = (text) => setMessage((current) => (current.trim() ? `${current.trim()} ${text}` : text).slice(0, 3000));

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!verified) return setError(t('bid.errors.verify'));

    const price = Number(String(amount).replace(/[^\d.]/g, ''));
    if (!Number.isFinite(price) || price <= 0) return setError(t('bid.errors.amount'));
    const proposal = message.trim();
    if (proposal.length < 10) return setError(t('bid.errors.message'));
    const estimatedDays = showCustomDays ? (customDays ? Number(customDays) : undefined) : days || undefined;
    if (estimatedDays !== undefined && (!Number.isInteger(estimatedDays) || estimatedDays < 1 || estimatedDays > 365)) {
      return setError(t('bid.errors.days'));
    }

    setSubmitting(true);
    try {
      await api.submitBid({ jobId: job._id, amount: price, proposal, estimatedDays });
      setSuccess(t('bid.success'));
      toast.success(t('toasts.offerSent'));
      setAmount('');
      setMessage('');
      setDays(null);
      onSubmitted?.();
    } catch (err) {
      setError(err.message || t('bid.errors.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-2xl bg-green-50 p-5 text-green-800">
        <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
        <p className="text-lg font-bold">{success}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-neutral-50 p-4">
        <div>
          <dt className="t-body-sm text-neutral-600">{t('bid.budget')}</dt>
          <dd className="mt-0.5 flex items-center gap-1.5 font-bold"><Tag className="h-4 w-4 text-green-700" aria-hidden="true" />{tBudget(job.budgetRange) || '—'}</dd>
        </div>
        <div>
          <dt className="t-body-sm text-neutral-600">{t('bid.location')}</dt>
          <dd className="mt-0.5 flex items-center gap-1.5 font-bold"><MapPin className="h-4 w-4 text-green-700" aria-hidden="true" />{tCity(job.location?.city) || '—'}</dd>
        </div>
      </dl>

      <div>
        <label htmlFor={`bid-amount-${job._id}`} className="t-label block">{t('bid.amount')}</label>
        <p id={`bid-amount-help-${job._id}`} className="t-body-sm mt-1 text-neutral-600">{t('bid.amountHelp')}</p>
        <div className="relative mt-2">
          <span className="pointer-events-none absolute inset-y-0 start-4 flex items-center text-lg font-bold text-neutral-600" lang="en">Rs</span>
          <input
            id={`bid-amount-${job._id}`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, '').slice(0, 9))}
            aria-describedby={`bid-amount-help-${job._id}`}
            placeholder="5000"
            className={`${fieldClass} ps-14 font-bold font-latin`}
          />
        </div>
      </div>

      <fieldset>
        <legend className="t-label">{t('bid.days')} <span className="font-normal text-neutral-600">({t('common.optional')})</span></legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {DAY_OPTIONS.map((count) => (
            <Chip
              key={count}
              selected={!showCustomDays && days === count}
              onClick={() => { setShowCustomDays(false); setDays(days === count ? null : count); }}
            >
              {t(count === 1 ? 'bid.day' : 'bid.daysPlural', { count })}
            </Chip>
          ))}
          <Chip selected={showCustomDays} onClick={() => setShowCustomDays((v) => !v)}>{t('bid.daysCustom')}</Chip>
        </div>
        {showCustomDays && (
          <input
            type="text"
            inputMode="numeric"
            aria-label={t('bid.days')}
            value={customDays}
            onChange={(e) => setCustomDays(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
            className={`${fieldClass} mt-3 max-w-40 font-latin`}
            placeholder="10"
          />
        )}
      </fieldset>

      <div>
        <label htmlFor={`bid-message-${job._id}`} className="t-label block">{t('bid.message')}</label>
        <p className="t-body-sm mt-1 text-neutral-600">{t('bid.messageHelp')}</p>
        <ul className="mt-3 flex flex-wrap gap-2" aria-label={t('bid.messageHelp')}>
          {Array.isArray(phrases) && phrases.map((phrase) => (
            <li key={phrase}>
              <button
                type="button"
                onClick={() => addText(phrase)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-green-50 px-3 py-2 text-start font-bold text-green-800 hover:bg-green-100"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                {phrase}
              </button>
            </li>
          ))}
        </ul>
        <textarea
          id={`bid-message-${job._id}`}
          rows={4}
          maxLength={3000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t('bid.messagePlaceholder')}
          className={`${textareaClass} mt-3 resize-y`}
        />
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <VoiceInputButton onText={addText} />
          <span className="t-caption text-neutral-500 font-latin">{t('bid.characters', { count: message.length })}</span>
        </div>
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-2xl bg-red-50 p-4 font-bold text-red-800">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      <Button type="submit" full isLoading={submitting} icon={submitting ? undefined : Send}>
        {submitting ? t('bid.submitting') : t('bid.submit')}
      </Button>
    </form>
  );
}
