'use client';

import Link from 'next/link';
import { useLanguage } from '@/i18n/LanguageProvider';
import Logo from '@/components/brand/Logo';

export default function SiteFooter() {
  const { t } = useLanguage();
  const columns = [
    {
      title: t('landing.footer.platform'),
      links: [
        [t('nav.findWork'), '/jobs'],
        [t('nav.postJob'), '/login?role=customer&intendedUrl=%2Fcustomer%2Fpost-job'],
        [t('nav.joinAsWorker'), '/signup?role=worker'],
        [t('nav.howItWorks'), '/#how'],
      ],
    },
    {
      title: t('landing.footer.support'),
      links: [
        [t('common.helpCenter'), 'mailto:help@serviqo.com'],
        [t('landing.footer.safety'), 'mailto:help@serviqo.com?subject=Serviqo%20Trust%20and%20Safety'],
        [t('common.contact'), 'mailto:help@serviqo.com'],
      ],
    },
    {
      title: t('landing.footer.legal'),
      links: [
        [t('common.privacy'), '/privacy-policy'],
        [t('common.terms'), '/terms-of-service'],
        [t('common.cookies'), '/cookie-policy'],
      ],
    },
  ];

  return (
    <footer className="mt-auto bg-green-800 text-green-100">
      <div className="container-rr py-10 lg:py-12">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-sm">
            <Logo reversed className="h-12 lg:h-[62px]" />
            <p className="mt-4 text-green-200">{t('landing.footer.about')}</p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:gap-16 xl:gap-24">
            {columns.map((column) => (
              <div key={column.title}>
                <p className="mb-3 font-bold text-white">{column.title}</p>
                <ul className="space-y-2">
                  {column.links.map(([label, href]) => (
                    <li key={href + label}>
                      {href.startsWith('/') ? (
                        <Link href={href} className="inline-flex min-h-8 items-center text-green-300 hover:text-white">{label}</Link>
                      ) : (
                        <a href={href} className="inline-flex min-h-8 items-center text-green-300 hover:text-white">{label}</a>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <p className="t-body-sm mt-8 text-green-300 lg:mt-6">
          {t('common.allRights', { year: new Date().getFullYear() })} · {t('landing.footer.made')}
        </p>
      </div>
    </footer>
  );
}
