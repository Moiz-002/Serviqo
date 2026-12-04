'use client';

import Link from 'next/link';
import { ArrowLeft, Cookie, FileText, Mail, ShieldCheck } from 'lucide-react';
import SiteHeader from '@/components/site/SiteHeader';
import SiteFooter from '@/components/site/SiteFooter';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

const policyIcons = {
  terms: FileText,
  privacy: ShieldCheck,
  cookies: Cookie,
};

// Policy pages pass English text. The frame is translated from the dictionary;
// the policy wording itself goes through the cached AI translation in Urdu mode.
export function PolicyPage({ type, title, summary, sections }) {
  const Icon = policyIcons[type] || FileText;
  const { t, isUrdu } = useLanguage();
  const pageTitle = t(`policy.title_${type}`) || title;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />

      <main id="main-content" className="flex-1">
        <section className="bg-green-50">
          <div className="container-rr py-10 sm:py-14">
            <Link href="/" className="mb-6 inline-flex min-h-11 items-center gap-2 font-bold text-green-800 hover:underline">
              <ArrowLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />
              {t('policy.back')}
            </Link>
            <div className="flex max-w-3xl items-start gap-4">
              <span className="mt-1 hidden h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white text-green-800 sm:flex">
                <Icon className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <p className="font-bold text-green-800">{t('policy.eyebrow')}</p>
                <h1 className="t-display mt-2 !text-[clamp(2rem,1.6rem+2vw,3.25rem)]">{pageTitle}</h1>
                <AutoText as="p" className="t-body-lg mt-4 max-w-2xl text-neutral-600" text={summary} />
                <p className="mt-5 font-bold text-neutral-600">{t('policy.effective')}</p>
                {isUrdu && <p className="mt-2 text-sm text-neutral-500">{t('policy.machineNote')}</p>}
              </div>
            </div>
          </div>
        </section>

        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[240px_minmax(0,1fr)] lg:px-8">
          <aside className="h-fit rounded-2xl border border-border bg-white p-5 shadow-sm lg:sticky lg:top-6">
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-text-tertiary">{t('policy.onThisPage')}</p>
            <nav aria-label={t('policy.onThisPage')} className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">
              {sections.map((section, index) => (
                <a
                  key={section.heading}
                  href={`#section-${index + 1}`}
                  className="shrink-0 rounded-lg px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-primary-subtle hover:text-primary"
                >
                  <AutoText text={section.heading} />
                </a>
              ))}
            </nav>
          </aside>

          <article className="min-w-0 rounded-2xl border border-border bg-white p-5 shadow-sm sm:p-8 lg:p-10">
            <div className="mb-8 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-6">
              <div>
                <p className="text-sm font-semibold text-text-primary">{pageTitle}</p>
                <p className="mt-1 text-sm text-text-secondary">{t('policy.readCarefully')}</p>
              </div>
              <a
                href="mailto:help@serviqo.com"
                className="inline-flex items-center gap-2 rounded-full bg-primary-subtle px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary-light"
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                {t('policy.contact')}
              </a>
            </div>

            <div className="space-y-9">
              {sections.map((section, index) => (
                <section key={section.heading} id={`section-${index + 1}`} className="scroll-mt-8">
                  <h2 className="text-xl font-bold tracking-tight text-text-primary sm:text-2xl">
                    <span className="me-2 text-text-accent">{String(index + 1).padStart(2, '0')}</span>
                    <AutoText text={section.heading} />
                  </h2>
                  <div className="mt-4 space-y-4 text-sm leading-7 text-text-secondary sm:text-base">
                    {section.paragraphs?.map((paragraph) => <AutoText as="p" key={paragraph} text={paragraph} />)}
                    {section.items && (
                      <ul className="list-disc space-y-2 ps-6 marker:text-text-accent">
                        {section.items.map((item) => <li key={item}><AutoText text={item} /></li>)}
                      </ul>
                    )}
                  </div>
                </section>
              ))}
            </div>

            <div className="mt-10 rounded-2xl bg-green-50 p-5 sm:p-6">
              <h2 className="font-bold text-text-primary">{t('policy.questions')}</h2>
              <p className="mt-2 text-sm leading-6 text-text-secondary">
                {t('policy.contactAt')}{' '}
                <a className="font-semibold text-text-accent underline underline-offset-2" href="mailto:help@serviqo.com">
                  help@serviqo.com
                </a>
                .
              </p>
            </div>

            <nav aria-label={t('policy.other')} className="mt-8 flex flex-wrap gap-x-5 gap-y-3 border-t border-border pt-6 text-sm font-semibold">
              <Link href="/terms-of-service" className="text-text-accent hover:underline">{t('policy.title_terms')}</Link>
              <Link href="/privacy-policy" className="text-text-accent hover:underline">{t('policy.title_privacy')}</Link>
              <Link href="/cookie-policy" className="text-text-accent hover:underline">{t('policy.title_cookies')}</Link>
            </nav>
          </article>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
