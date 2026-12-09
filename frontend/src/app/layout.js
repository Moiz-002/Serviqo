import { Figtree, Noto_Naskh_Arabic } from 'next/font/google';
import { cookies } from 'next/headers';
import './globals.css';
import { ToastProvider } from '@/components/ui/ToastProvider';
import MotionProvider from '@/components/motion/MotionProvider';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALES, RTL_LOCALES } from '@/i18n/dictionaries';
import SkipLink from '@/components/a11y/SkipLink';
import StaleDeployRecovery from '@/components/system/StaleDeployRecovery';

const figtree = Figtree({
  variable: '--font-figtree',
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

// Urdu face: Noto Naskh Arabic. Clear, upright letterforms that stay readable
// at small sizes on budget phones. Its files are only fetched when Urdu
// characters are on screen (unicode-range), so English visitors pay nothing.
const naskh = Noto_Naskh_Arabic({
  variable: '--font-naskh',
  subsets: ['arabic'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  preload: false,
});

export const metadata = {
  icons: { icon: '/brand/logo-mark.png', apple: '/brand/logo-mark.png' },
  other: { google: 'notranslate' },
  title: {
    default: 'Serviqo — Every skill, work nearby',
    template: '%s · Serviqo',
  },
  description:
    'Hire verified electricians, plumbers, carpenters and cleaners across Pakistan, or find work near you. Fair prices in rupees. Available in English and Urdu.',
  openGraph: {
    title: 'Serviqo — Skilled work, fairly paid',
    description: 'Verified home-service workers across Pakistan, in English and Urdu.',
    type: 'website',
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: '#0e4b35',
};

export default async function RootLayout({ children }) {
  const cookieStore = await cookies();
  const stored = cookieStore.get(LOCALE_COOKIE)?.value;
  const locale = LOCALES.includes(stored) ? stored : DEFAULT_LOCALE;
  const dir = RTL_LOCALES.includes(locale) ? 'rtl' : 'ltr';

  return (
    // translate="no" + notranslate: the site has its own English/Urdu switch.
    // Without this, Chrome's auto-translate turns Urdu pages back into
    // machine-translated English the moment the user picks Urdu.
    <html
      lang={locale}
      dir={dir}
      translate="no"
      className={`notranslate ${figtree.variable} ${naskh.variable} h-full antialiased`}
      data-scroll-behavior="smooth"
    >
      <body className="min-h-full flex flex-col font-sans">
        <LanguageProvider initialLocale={locale}>
          <SkipLink />
          <StaleDeployRecovery />
          <MotionProvider>
            <ToastProvider>{children}</ToastProvider>
          </MotionProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
