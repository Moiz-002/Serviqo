'use client';

import { Home, Search } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageProvider';
import { LogoMark } from '@/components/brand/Logo';
import Button from '@/components/ui/Button';

export default function NotFound() {
  const { t } = useLanguage();
  return (
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-green-50 px-4 py-16">
      <section className="w-full max-w-xl rounded-2xl border border-neutral-200 bg-white p-7 text-center sm:p-10">
        <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-green-50">
          <LogoMark className="h-12 w-12" />
        </span>
        <p className="font-latin mt-6 text-6xl font-bold text-green-800">404</p>
        <h1 className="t-heading-xl mt-3">{t('notFound.title')}</h1>
        <p className="t-body-lg mx-auto mt-3 max-w-md text-neutral-600">{t('notFound.body')}</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button href="/" icon={Home}>{t('notFound.home')}</Button>
          <Button href="/jobs" variant="secondary" icon={Search}>{t('notFound.jobs')}</Button>
        </div>
      </section>
    </main>
  );
}
