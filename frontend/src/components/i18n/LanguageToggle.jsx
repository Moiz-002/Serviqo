'use client';

import { useLanguage } from '@/i18n/LanguageProvider';

/**
 * English / اردو switch. Each label is written in its own language so a
 * reader can always find theirs, whichever language the page is in.
 * tone: 'light' (on white) | 'dark' (on green-800 surfaces)
 */
export default function LanguageToggle({ tone = 'light', className = '' }) {
  const { locale, setLocale, t } = useLanguage();
  const dark = tone === 'dark';

  const option = (value, label) => {
    const active = locale === value;
    return (
      <button
        key={value}
        type="button"
        lang={value}
        aria-pressed={active}
        onClick={() => setLocale(value)}
        className={`flex h-full items-center rounded-full px-2.5 text-sm transition-colors sm:px-4 sm:text-base ${
          value === 'ur' ? 'urdu !leading-none' : ''
        } ${
          active
            ? dark
              ? 'bg-green-500 font-bold text-green-900'
              : 'bg-green-800 font-bold text-white'
            : dark
              ? 'text-white hover:bg-white/10'
              : 'text-text hover:bg-neutral-75'
        }`}
      >
        {label}
      </button>
    );
  };

  return (
    <div
      role="group"
      aria-label={`${t('lang.label')} / Language`}
      className={`inline-flex h-12 items-center gap-1 rounded-full border-2 p-1 ${
        dark ? 'border-white/30 bg-transparent' : 'border-neutral-300 bg-white'
      } ${className}`}
    >
      {option('en', 'English')}
      {option('ur', 'اردو')}
    </div>
  );
}
