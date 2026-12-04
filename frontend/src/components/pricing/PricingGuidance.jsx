'use client';

import React, { useId } from 'react';
import {
  Sparkles,
  TrendingUp,
  TrendingDown,
  CircleDot,
  Info,
  ThumbsUp,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  HelpCircle,
} from 'lucide-react';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

export function formatPkr(value) {
  return `Rs ${Math.round(Number(value) || 0).toLocaleString('en-PK')}`;
}

// Mirrors the backend's compareAmount: a 10% tolerance keeps bids that sit just
// outside a rounded range from being flagged.
export function compareToEstimate(amount, estimate, tolerance = 0.1) {
  const value = Number(amount);
  if (!estimate?.max || !Number.isFinite(value) || value <= 0) return null;
  if (value < estimate.min * (1 - tolerance)) {
    return { position: 'below', percent: Math.round((1 - value / estimate.min) * 100) };
  }
  if (value > estimate.max * (1 + tolerance)) {
    return { position: 'above', percent: Math.round((value / estimate.max - 1) * 100) };
  }
  return { position: 'within', percent: 0 };
}

// Picks the budget tier that contains the estimate's midpoint.
export function suggestBudgetTier(estimate, tiers) {
  if (!estimate?.max) return null;
  const midpoint = (estimate.min + estimate.max) / 2;
  return tiers.find((tier) => midpoint >= tier.min && midpoint < tier.max)
    || (midpoint < tiers[0].min ? tiers[0] : null);
}

const CONFIDENCE_STYLES = {
  high: { label: 'pricing.confHigh', className: 'bg-success-light text-success border-success/20' },
  medium: { label: 'pricing.confMedium', className: 'bg-primary-subtle text-primary border-primary/15' },
  low: { label: 'pricing.confLow', className: 'bg-warning-light text-warning border-warning/20' },
  fallback: { label: 'pricing.confNone', className: 'bg-neutral-100 text-text-secondary border-border' },
};

const EFFECT_ICONS = {
  increase: { icon: TrendingUp, className: 'text-warning', label: 'pricing.raises' },
  decrease: { icon: TrendingDown, className: 'text-success', label: 'pricing.lowers' },
  neutral: { icon: CircleDot, className: 'text-text-accent', label: 'pricing.basis' },
};

const FEEDBACK_OPTIONS = [
  { id: 'too_low', label: 'pricing.tooLow', icon: ArrowDown },
  { id: 'about_right', label: 'pricing.aboutRight', icon: ThumbsUp },
  { id: 'too_high', label: 'pricing.tooHigh', icon: ArrowUp },
];

function ConfidenceChip({ confidence }) {
  const { t } = useLanguage();
  const style = CONFIDENCE_STYLES[confidence] || CONFIDENCE_STYLES.fallback;
  return (
    <span className={`inline-flex shrink-0 self-start items-center rounded-full border px-3 py-1 text-xs font-bold ${style.className}`}>
      {t(style.label)}
    </span>
  );
}

function DriverList({ drivers }) {
  const { t } = useLanguage();
  if (!drivers?.length) return null;
  return (
    <ul className="space-y-3">
      {drivers.map((driver) => {
        const effect = EFFECT_ICONS[driver.effect] || EFFECT_ICONS.neutral;
        const Icon = effect.icon;
        return (
          <li key={driver.key || driver.label} className="flex items-start gap-3">
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${effect.className}`} aria-hidden="true" />
            <span className="sr-only">{t(effect.label)}:</span>
            <div className="min-w-0">
              <AutoText as="p" className="text-sm font-bold text-text-primary" text={driver.label} />
              {driver.detail && <AutoText as="p" className="mt-0.5 text-sm leading-relaxed text-text-secondary" text={driver.detail} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function legacyDrivers(estimate) {
  return (estimate.factors || []).map((label) => ({ key: label, label, effect: 'neutral' }));
}

/**
 * Pricing Advisor card. Shows the estimated PKR range, the confidence and
 * the factors behind it, with optional customer feedback on saved estimates.
 *
 * status: 'idle' | 'loading' | 'ready' | 'error'
 */
export default function PricingGuidance({
  estimate,
  status = 'ready',
  error,
  idleMessage,
  title,
  collapsibleDrivers = false,
  showMissingDetails = false,
  feedback,
  onFeedback,
  feedbackPending = false,
  children,
  className = '',
}) {
  const headingId = useId();
  const { t, formatMoney } = useLanguage();
  const hasRange = status === 'ready' && estimate?.max > 0;
  const drivers = estimate?.drivers?.length ? estimate.drivers : estimate ? legacyDrivers(estimate) : [];

  return (
    <section
      aria-labelledby={headingId}
      aria-busy={status === 'loading'}
      className={`overflow-hidden rounded-3xl border border-primary/15 bg-surface shadow-sm ${className}`}
    >
      <div className="flex flex-col gap-4 border-b border-primary/10 bg-green-50 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="flex items-start gap-4">
          <div className="shrink-0 rounded-2xl bg-green-800 p-3 text-white shadow-lg shadow-primary/20">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-text-accent">{t('pricing.advisor')}</p>
            <h3 id={headingId} className="mt-1 text-lg font-black tracking-tight text-text-primary">{title || t('pricing.defaultTitle')}</h3>
          </div>
        </div>
        {status === 'ready' && estimate && (
          <div className="flex flex-wrap gap-2 self-start">
            {estimate.analysisMode === 'gemini_hybrid' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent-light px-3 py-1 text-xs font-bold text-accent-fg">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {t('pricing.aiAnalysis')}
              </span>
            )}
            <ConfidenceChip confidence={estimate.confidence} />
          </div>
        )}
      </div>

      <div className="space-y-5 p-5 sm:p-6" aria-live="polite">
        {status === 'loading' && (
          <div className="space-y-3" role="status">
            <p className="text-sm font-semibold text-text-secondary">
              {t('pricing.loading')}
            </p>
            <div className="h-8 w-2/3 max-w-xs animate-pulse rounded-xl bg-primary-subtle motion-reduce:animate-none" />
            <div className="h-4 w-full animate-pulse rounded-lg bg-neutral-100 motion-reduce:animate-none" />
            <div className="h-4 w-4/5 animate-pulse rounded-lg bg-neutral-100 motion-reduce:animate-none" />
          </div>
        )}

        {status === 'idle' && <p className="text-sm font-medium leading-relaxed text-text-secondary">{idleMessage || t('pricing.idle')}</p>}

        {status === 'error' && (
          <p className="flex items-start gap-2 text-sm font-semibold text-warning" role="alert">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span><AutoText text={error || t('pricing.unavailable')} /> {t('pricing.canContinue')}</span>
          </p>
        )}

        {status === 'ready' && estimate && (
          <>
            {hasRange ? (
              <div>
                <p className="flex flex-wrap items-baseline gap-x-2 text-2xl font-black tracking-tight text-primary sm:text-4xl">
                  <span className="whitespace-nowrap">{formatMoney(Math.round(estimate.min))}</span>
                  <span className="text-text-secondary" aria-hidden="true">–</span>
                  <span className="sr-only"> {t('pricing.to')} </span>
                  <span className="whitespace-nowrap">{formatMoney(Math.round(estimate.max))}</span>
                </p>
                {estimate.quantity > 1 && (
                  <p className="mt-1 text-xs font-bold uppercase tracking-wider text-text-secondary">
                    {t('pricing.totalFor', { count: estimate.quantity })}
                  </p>
                )}
              </div>
            ) : null}
            {estimate.summary && <AutoText as="p" className="text-sm leading-relaxed text-text-secondary" text={estimate.summary} />}

            {drivers.length > 0 && (collapsibleDrivers ? (
              <details className="group rounded-2xl border border-border bg-background/60 p-4">
                <summary className="cursor-pointer list-none text-sm font-bold text-text-brand outline-none marker:hidden focus-visible:ring-2 focus-visible:ring-primary/40 rounded">
                  <span className="group-open:hidden">{t('pricing.whyRange')}</span>
                  <span className="hidden group-open:inline">{t('pricing.hideWhy')}</span>
                </summary>
                <div className="mt-4"><DriverList drivers={drivers} /></div>
              </details>
            ) : (
              <div className="rounded-2xl border border-border bg-background/60 p-4">
                <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.15em] text-text-secondary">{t('pricing.whyRange')}</p>
                <DriverList drivers={drivers} />
              </div>
            ))}

            {showMissingDetails && estimate.missingDetails?.length > 0 && (
              <div className="rounded-2xl border border-primary/15 bg-primary-subtle p-4">
                <p className="flex items-center gap-2 text-sm font-bold text-text-primary">
                  <HelpCircle className="h-4 w-4 text-text-brand" aria-hidden="true" />
                  {t('pricing.addDetails')}
                </p>
                <ul className="mt-2 list-disc space-y-1 ps-6 text-sm text-text-secondary">
                  {estimate.missingDetails.map((question) => <li key={question}><AutoText text={question} /></li>)}
                </ul>
              </div>
            )}

            {children}

            {onFeedback && hasRange && (
              <fieldset className="rounded-2xl border border-border p-4">
                <legend className="px-1 text-sm font-bold text-text-primary">
                  {t('pricing.feedbackQuestion')}
                </legend>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {FEEDBACK_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const selected = feedback === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={selected}
                        disabled={feedbackPending}
                        onClick={() => onFeedback(option.id)}
                        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60 ${
                          selected
                            ? 'border-primary bg-primary text-primary-fg'
                            : 'border-border bg-surface text-text-primary hover:border-primary/40 hover:bg-primary-subtle'
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        {t(option.label)}
                      </button>
                    );
                  })}
                </div>
                {feedback && (
                  <p className="mt-3 flex items-center gap-2 text-xs font-semibold text-success" role="status">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {t('pricing.feedbackThanks')}
                  </p>
                )}
              </fieldset>
            )}

            <p className="flex items-start gap-2 text-xs font-medium leading-relaxed text-text-secondary">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <AutoText text={estimate.disclaimer || t('pricing.disclaimer')} />
            </p>
          </>
        )}
      </div>
    </section>
  );
}

const BID_BADGE_STYLES = {
  within: 'bg-success-light text-success border-success/20',
  below: 'bg-primary-subtle text-primary border-primary/15',
  above: 'bg-warning-light text-warning border-warning/20',
};

export function BidGuidanceBadge({ amount, estimate }) {
  const { t, formatMoney } = useLanguage();
  const comparison = compareToEstimate(amount, estimate);
  if (!comparison) return null;
  const text = comparison.position === 'within'
    ? t('pricing.within')
    : t(comparison.position === 'above' ? 'pricing.aboveBy' : 'pricing.belowBy', { percent: comparison.percent });
  const Icon = comparison.position === 'above' ? TrendingUp : comparison.position === 'below' ? TrendingDown : CheckCircle2;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${BID_BADGE_STYLES[comparison.position]}`}
      title={t('pricing.guidanceRange', { min: formatMoney(Math.round(estimate.min)), max: formatMoney(Math.round(estimate.max)) })}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {text}
    </span>
  );
}
