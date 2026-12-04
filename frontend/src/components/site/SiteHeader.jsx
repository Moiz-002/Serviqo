'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronDown, LayoutDashboard, LogOut, Menu, PlusSquare, X } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import Logo from '@/components/brand/Logo';
import LanguageToggle from '@/components/i18n/LanguageToggle';
import Button from '@/components/ui/Button';

export function dashboardHref(user) {
  if (!user) return '/login';
  if (user.role === 'admin') return '/admin/dashboard';
  if (user.role === 'worker') return '/worker/dashboard';
  return '/customer/dashboard';
}

export function postJobHref(user) {
  if (!user) return '/login?role=customer&intendedUrl=%2Fcustomer%2Fpost-job';
  if (user.role === 'customer') return '/customer/post-job';
  return dashboardHref(user);
}

function Avatar({ user, size = 48 }) {
  const initial = (user?.name || 'U').charAt(0).toUpperCase();
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-green-50 font-bold text-green-800"
      style={{ width: size, height: size }}
    >
      {user?.profilePicture ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={api.getImageUrl(user.profilePicture)} alt="" className="h-full w-full object-cover" />
      ) : (
        initial
      )}
    </span>
  );
}

/**
 * Public site header. Loads the session and reports it via onUserChange so
 * the page can tailor its links without a second request.
 */
export default function SiteHeader({ onUserChange }) {
  const { t } = useLanguage();
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef(null);
  const reportUser = useRef(onUserChange);

  useEffect(() => {
    reportUser.current = onUserChange;
  }, [onUserChange]);

  useEffect(() => {
    let cancelled = false;
    api.getMe()
      .then((data) => data?.user || data || null)
      .catch(() => null)
      .then((found) => {
        if (cancelled) return;
        setUser(found);
        setReady(true);
        reportUser.current?.(found);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const close = (event) => accountRef.current && !accountRef.current.contains(event.target) && setAccountOpen(false);
    const escape = (event) => event.key === 'Escape' && (setAccountOpen(false), setMenuOpen(false));
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  const logout = async () => {
    try { await api.logout(); } catch { /* session may already be gone */ }
    setUser(null);
    onUserChange?.(null);
    setAccountOpen(false);
    router.push('/');
    router.refresh();
  };

  const links = [
    { href: '/jobs', label: t('nav.findWork'), active: pathname.startsWith('/jobs') },
    { href: '/#services', label: t('nav.services'), active: false },
    { href: '/#how', label: t('nav.howItWorks'), active: false },
    { href: '/#for-workers', label: t('nav.forWorkers'), active: false },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white">
      <div className="container-rr flex h-[72px] items-center justify-between gap-4 lg:h-[100px]">
        <Logo />

        <nav aria-label={t('a11y.mainNav')} className="hidden h-full items-stretch gap-8 lg:flex xl:gap-14">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={link.active ? 'page' : undefined}
              className={`relative flex items-center px-1 text-lg ${link.active ? 'font-bold text-green-800' : 'text-text hover:text-green-800'}`}
            >
              {link.label}
              {link.active && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-green-800" />}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-4 lg:flex">
          <LanguageToggle />
          {!ready ? (
            <span className="rr-skeleton h-12 w-40 rounded-full" aria-hidden="true" />
          ) : user ? (
            <div className="relative" ref={accountRef}>
              <button
                type="button"
                onClick={() => setAccountOpen((v) => !v)}
                aria-expanded={accountOpen}
                aria-haspopup="menu"
                className="flex items-center gap-3 rounded-full py-1 ps-1 pe-3 hover:bg-neutral-50"
              >
                <Avatar user={user} />
                <span className="text-lg font-bold">{user.name?.split(' ')[0]}</span>
                <ChevronDown className="h-5 w-5 text-neutral-500" aria-hidden="true" />
              </button>
              {accountOpen && (
                <div role="menu" className="absolute end-0 top-full mt-2 w-64 rounded-2xl border border-neutral-200 bg-white p-2 shadow-strong">
                  <p className="px-3 py-2 t-body-sm text-neutral-600">
                    {t('nav.signedInAs')} · {t(`nav.roles.${user.role}`)}
                  </p>
                  <Link role="menuitem" href={dashboardHref(user)} className="flex h-12 items-center gap-3 rounded-xl px-3 font-bold hover:bg-neutral-50">
                    <LayoutDashboard className="h-5 w-5 text-green-800" aria-hidden="true" /> {t('common.dashboard')}
                  </Link>
                  {user.role === 'customer' && (
                    <Link role="menuitem" href="/customer/post-job" className="flex h-12 items-center gap-3 rounded-xl px-3 font-bold hover:bg-neutral-50">
                      <PlusSquare className="h-5 w-5 text-green-800" aria-hidden="true" /> {t('nav.postJob')}
                    </Link>
                  )}
                  <button role="menuitem" type="button" onClick={logout} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-start font-bold text-red-600 hover:bg-red-50">
                    <LogOut className="h-5 w-5" aria-hidden="true" /> {t('common.signOut')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <Link href="/login" className="px-2 text-lg font-bold hover:text-green-800">{t('common.signIn')}</Link>
              <Button href="/signup" size="lg">{t('common.getStarted')}</Button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 lg:hidden">
          <LanguageToggle className="!h-11" />
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? t('common.closeMenu') : t('common.openMenu')}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-neutral-50"
          >
            {menuOpen ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <div id="mobile-menu" className="border-t border-neutral-200 bg-white lg:hidden">
          <nav aria-label={t('a11y.mobileNav')} className="container-rr flex flex-col gap-1 py-4">
            {links.map((link) => (
              <Link key={link.href} href={link.href} onClick={() => setMenuOpen(false)} className="flex h-14 items-center rounded-xl px-3 text-lg hover:bg-neutral-50">
                {link.label}
              </Link>
            ))}
            <div className="mt-3 flex flex-col gap-3 border-t border-neutral-200 pt-4">
              {user ? (
                <>
                  <div className="flex items-center gap-3 px-1">
                    <Avatar user={user} />
                    <div>
                      <p className="text-lg font-bold">{user.name}</p>
                      <p className="t-body-sm text-neutral-600">{t(`nav.roles.${user.role}`)}</p>
                    </div>
                  </div>
                  <Button href={dashboardHref(user)} full>{t('common.dashboard')}</Button>
                  <Button variant="secondary" full onClick={logout} icon={LogOut}>{t('common.signOut')}</Button>
                </>
              ) : (
                <>
                  <Button href="/signup" full>{t('common.getStarted')}</Button>
                  <Button href="/login" variant="secondary" full>{t('common.signIn')}</Button>
                </>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
