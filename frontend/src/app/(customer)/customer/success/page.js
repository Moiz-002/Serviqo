'use client';

import React from 'react';
import { CheckCircle2, ArrowRight, LayoutDashboard, Briefcase } from 'lucide-react';
import Link from 'next/link';
import Button from '@/components/ui/Button';
import { useLanguage } from '@/i18n/LanguageProvider';

export default function JobSuccessPage() {
  const { t } = useLanguage();
  return (
    <div className="min-h-[80vh] flex items-center justify-center py-12 px-4 animate-in fade-in duration-500">
      <div className="max-w-md w-full text-center">
        <div className="mb-10 inline-block">
          <div className="w-32 h-32 bg-success-light rounded-full flex items-center justify-center shadow-inner">
            <CheckCircle2 className="w-16 h-16 text-success" strokeWidth={2.5} aria-hidden="true" />
          </div>
        </div>

        <h1 className="text-4xl font-black text-text-primary mb-6 tracking-tight">{t('jobSuccess.title')}</h1>
        <p className="text-text-secondary mb-12 leading-relaxed font-medium text-lg">{t('jobSuccess.body')}</p>

        <div className="space-y-4">
          <Link href="/customer/my-jobs" className="block w-full group">
            <Button variant="primary" size="xl" className="w-full rounded-[2rem] gap-3 shadow-2xl shadow-primary/30 font-black">
              <Briefcase className="w-6 h-6" aria-hidden="true" />
              {t('jobSuccess.manage')}
              <ArrowRight className="w-6 h-6 rtl:rotate-180" aria-hidden="true" />
            </Button>
          </Link>
          <Link href="/customer/dashboard" className="block w-full">
            <Button variant="outline" size="lg" className="w-full rounded-2xl border-2 font-black gap-2">
              <LayoutDashboard className="w-5 h-5" aria-hidden="true" />
              {t('jobSuccess.dashboard')}
            </Button>
          </Link>
        </div>

        <div className="mt-16 p-8 bg-primary-subtle rounded-[2.5rem] border border-primary/10 text-start">
          <h2 className="font-black text-primary text-xs uppercase tracking-[0.2em] mb-4">{t('jobSuccess.next')}</h2>
          <ol className="space-y-4">
            {[1, 2, 3].map((n) => (
              <li key={n} className="flex gap-4">
                <span className="w-6 h-6 bg-white rounded-lg flex items-center justify-center shrink-0 shadow-md text-primary font-black text-xs">{n}</span>
                <p className="text-xs text-text-secondary font-bold leading-relaxed">{t(`jobSuccess.step${n}`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
