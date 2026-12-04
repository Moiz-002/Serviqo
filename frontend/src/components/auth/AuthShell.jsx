'use client';

import Link from 'next/link';
import { HelpCircle } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';
import Logo from '@/components/brand/Logo';
import LanguageToggle from '@/components/i18n/LanguageToggle';

/** Frame for sign-in, sign-up and verification screens. */
export const AuthShell = ({ children }) => {
  const { t } = useLanguage();
  return (
    <div className="flex min-h-screen flex-col bg-green-50">
      <header className="border-b border-neutral-200 bg-white">
        <div className="container-rr flex h-[72px] items-center justify-between gap-3 lg:h-[88px]">
          <Logo className="h-8 sm:h-10 lg:h-12" />
          <div className="flex items-center gap-2 sm:gap-4">
            <a href="mailto:help@serviqo.com" className="hidden min-h-11 items-center gap-1.5 px-2 font-bold hover:text-green-800 sm:inline-flex">
              <HelpCircle className="h-5 w-5" aria-hidden="true" /> {t('auth.shellHelp')}
            </a>
            <LanguageToggle className="!h-11" />
          </div>
        </div>
      </header>

      <main id="main-content" className="flex flex-1 items-start justify-center px-4 py-8 sm:items-center sm:py-12">
        {children}
      </main>

      <footer className="border-t border-neutral-200 bg-white">
        <div className="container-rr t-body-sm flex flex-col items-center justify-between gap-3 py-5 text-neutral-600 sm:flex-row">
          <span>{t('common.allRights', { year: new Date().getFullYear() })}</span>
          <nav aria-label={t('a11y.legalNav')} className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <Link href="/privacy-policy" className="hover:text-green-800">{t('common.privacy')}</Link>
            <Link href="/terms-of-service" className="hover:text-green-800">{t('common.terms')}</Link>
            <Link href="/cookie-policy" className="hover:text-green-800">{t('common.cookies')}</Link>
            <a href="mailto:help@serviqo.com" className="hover:text-green-800">{t('common.contact')}</a>
          </nav>
        </div>
      </footer>
    </div>
  );
};

/** White card used inside AuthShell. */
export function AuthCard({ children, className = '' }) {
  return (
    <div className={`animate-fade-up w-full rounded-3xl border border-neutral-200 bg-white p-6 sm:p-9 ${className}`}>
      {children}
    </div>
  );
}

/** Field error line, linked to its input with aria-describedby. */
export function FieldError({ id, children }) {
  if (!children) return null;
  return (
    <p id={id} className="mt-2 flex items-start gap-1.5 font-bold text-red-600">
      <span aria-hidden="true">!</span> {typeof children === 'string' ? <AutoText text={children} /> : children}
    </p>
  );
}
