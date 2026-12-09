'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  Calendar,
  Home,
  Image as ImageIcon,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Star,
  User,
  Wrench,
  X,
  Wallet,
} from 'lucide-react';
import * as api from '@/lib/api';
import { resetRealtimeSocket } from '@/lib/realtime';
import { useLanguage } from '@/i18n/LanguageProvider';
import NotificationCenter from '@/components/ui/NotificationCenter';
import AssistantWidget from '@/components/assistant/AssistantWidget';
import Logo from '@/components/brand/Logo';
import LanguageToggle from '@/components/i18n/LanguageToggle';
import Button from '@/components/ui/Button';
import Drawer from '@/components/motion/Drawer';
import PageTransition from '@/components/motion/PageTransition';

const MENU = [
  { icon: Home, key: 'home', href: '/worker/dashboard' },
  { icon: Search, key: 'jobs', href: '/jobs' },
  { icon: User, key: 'profile', href: '/worker/profile' },
  { icon: Wrench, key: 'skills', href: '/worker/skills' },
  { icon: ImageIcon, key: 'portfolio', href: '/worker/portfolio' },
  { icon: Calendar, key: 'availability', href: '/worker/availability' },
  { icon: Star, key: 'reviews', href: '/worker/reviews' },
  { icon: Wallet, key: 'earnings', href: '/worker/earnings' },
  { icon: MessageSquare, key: 'messages', href: '/worker/messages' },
  { icon: Bell, key: 'notifications', href: '/worker/notifications' },
];

// The four things a worker does most, within thumb reach on a phone.
const BOTTOM = ['home', 'jobs', 'messages', 'profile'];

export default function WorkerLayout({ children }) {
  const { t } = useLanguage();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const pathname = usePathname() || '';
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    api.getMe()
      .then((data) => {
        if (cancelled) return;
        const current = data.user || data;
        if (current.role !== 'worker') {
          router.replace(current.role === 'admin' ? '/admin/dashboard' : '/customer/dashboard');
          return;
        }
        setUser(current);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401 || err.status === 403) {
          router.replace('/login?role=worker');
          return;
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [router]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (event) => event.key === 'Escape' && setDrawerOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const logout = async () => {
    try { await api.logout(); } catch { /* already signed out */ }
    resetRealtimeSocket();
    api.navigateAfterAuth('/');
  };

  const isActive = (href) => pathname === href || (href !== '/worker/dashboard' && pathname.startsWith(href));
  const rating = user?.rating ? Number(user.rating).toFixed(1) : '0.0';

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background" role="status" aria-label={t('common.loading')}>
        <span className="h-10 w-10 animate-spin rounded-full border-4 border-green-100 border-t-green-800" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6 text-center">
        <div>
          <p className="t-heading-sm">{t('common.sessionError')}</p>
          <Button className="mt-4" onClick={() => window.location.reload()}>{t('common.retry')}</Button>
        </div>
      </div>
    );
  }

  const navList = (onNavigate) => (
    <ul className="space-y-0.5">
      {MENU.map(({ icon: Icon, key, href }) => {
        const active = isActive(href);
        return (
          <li key={href}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-base transition-colors ${
                active ? 'bg-green-50 font-bold text-green-800' : 'font-medium text-neutral-700 hover:bg-neutral-50 hover:text-neutral-900'
              }`}
            >
              <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-green-800' : 'text-neutral-500'}`} aria-hidden="true" />
              {t(`worker.nav.${key}`)}
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-[60] border-b border-neutral-200 bg-white">
        <div className="flex h-[72px] items-center justify-between gap-3 px-4 lg:h-20 lg:px-8">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={t('common.openMenu')}
              aria-expanded={drawerOpen}
              aria-controls="worker-drawer"
              className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-neutral-50 lg:hidden"
              onClick={() => setDrawerOpen(true)}
            >
              <Menu className="h-6 w-6" aria-hidden="true" />
            </button>
            <Logo href="/worker/dashboard" className="h-8 sm:h-10" />
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-1.5 rounded-full bg-green-50 px-3 py-1.5 font-bold text-green-800 md:inline-flex">
              <Star className="h-4 w-4 fill-star text-star" aria-hidden="true" />
              <span className="font-latin">{rating}</span>
              <span className="sr-only">{t('worker.nav.rating')}</span>
            </span>
            <LanguageToggle className="!h-11" />
            <NotificationCenter role="worker" />
            <Link href="/worker/profile" className="hidden items-center gap-2 rounded-full py-1 pe-3 ps-1 hover:bg-neutral-50 sm:flex">
              <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-green-50 font-bold text-green-800">
                {user.profilePicture ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={api.getImageUrl(user.profilePicture)} alt="" className="h-full w-full object-cover" />
                ) : (
                  (user.name || 'W').charAt(0).toUpperCase()
                )}
              </span>
              <span className="hidden max-w-[10rem] truncate font-bold lg:block">{user.name || t('worker.nav.fallbackRole')}</span>
            </Link>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Desktop sidebar */}
        <aside className="sticky top-20 hidden h-[calc(100dvh-5rem)] w-72 shrink-0 flex-col border-e border-neutral-200 bg-white lg:flex">
          {/* Only the links scroll, so Sign out stays reachable on short screens. */}
          <nav aria-label={t('common.menu')} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-2">{navList()}</nav>
          <div className="shrink-0 border-t border-neutral-100 p-4">
            <button
              type="button"
              onClick={logout}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 text-base font-bold text-red-600 transition-colors hover:bg-red-50"
            >
              <LogOut className="h-5 w-5" aria-hidden="true" /> {t('common.signOut')}
            </button>
          </div>
        </aside>

        {/* Mobile drawer */}
        <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} id="worker-drawer" label={t('common.menu')} closeLabel={t('common.closeMenu')} className="p-4">
              <div className="mb-4 flex items-center justify-between">
                <Logo href={null} className="h-8" />
                <button type="button" onClick={() => setDrawerOpen(false)} aria-label={t('common.closeMenu')} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-neutral-50">
                  <X className="h-6 w-6" aria-hidden="true" />
                </button>
              </div>
              <div className="mb-4 flex items-center justify-between rounded-2xl bg-green-50 px-4 py-3 text-green-800">
                <span className="inline-flex items-center gap-2 font-bold">
                  <Star className="h-4 w-4 fill-star text-star" aria-hidden="true" /> {t('worker.nav.rating')}
                </span>
                <span className="font-latin font-bold">{rating}</span>
              </div>
              <nav aria-label={t('common.menu')} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">{navList(() => setDrawerOpen(false))}</nav>
              <button
                type="button"
                onClick={logout}
                className="mt-4 flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-base font-bold text-red-600 hover:bg-red-50"
              >
                <LogOut className="h-5 w-5" aria-hidden="true" /> {t('common.signOut')}
              </button>
        </Drawer>

        <main id="main-content" className="min-w-0 flex-1 pb-24 lg:pb-0">
          <div className="flex min-h-full flex-col p-4 sm:p-6 lg:p-8">
            <PageTransition className="flex-1">{children}</PageTransition>
            <footer className="mt-12 border-t border-neutral-200 pt-6 pb-4">
              <div className="t-body-sm flex flex-col items-center justify-between gap-3 text-neutral-600 sm:flex-row">
                <span>{t('common.allRights', { year: new Date().getFullYear() })}</span>
                <nav aria-label={t('a11y.legalNav')} className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                  <Link href="/privacy-policy" className="hover:text-green-800">{t('common.privacy')}</Link>
                  <Link href="/terms-of-service" className="hover:text-green-800">{t('common.terms')}</Link>
                  <Link href="/cookie-policy" className="hover:text-green-800">{t('common.cookies')}</Link>
                  <a href="mailto:help@serviqo.com" className="hover:text-green-800">{t('common.helpCenter')}</a>
                </nav>
              </div>
            </footer>
          </div>
        </main>
      </div>

      {/* Mobile bottom bar */}
      <nav aria-label={t('common.menu')} className="pb-safe fixed inset-x-0 bottom-0 z-[60] border-t border-neutral-200 bg-white lg:hidden">
        <ul className="grid grid-cols-5">
          {MENU.filter((item) => BOTTOM.includes(item.key)).map(({ icon: Icon, key, href }) => {
            const active = isActive(href);
            return (
              <li key={key}>
                <Link
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-16 flex-col items-center justify-center gap-0.5 px-1 text-xs ${active ? 'font-bold text-green-800' : 'text-neutral-600'}`}
                >
                  <span className={`flex h-8 w-14 items-center justify-center rounded-full ${active ? 'bg-green-100' : ''}`}>
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="max-w-full truncate leading-tight">{t(`worker.nav.${key}`)}</span>
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-expanded={drawerOpen}
              aria-controls="worker-drawer"
              className="flex min-h-16 w-full flex-col items-center justify-center gap-0.5 px-1 text-xs text-neutral-600"
            >
              <span className="flex h-8 w-14 items-center justify-center rounded-full"><Menu className="h-5 w-5" aria-hidden="true" /></span>
              <span className="leading-tight">{t('worker.nav.more')}</span>
            </button>
          </li>
        </ul>
      </nav>

      <AssistantWidget raised />
    </div>
  );
}
