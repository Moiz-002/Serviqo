'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Globe,
  HelpCircle,
  User,
  LogOut,
  ChevronDown,
  Menu,
  X
} from 'lucide-react';
import { ADMIN_NAV_ITEMS } from '@/config/admin-constants';
import NotificationCenter from '@/components/ui/NotificationCenter';
import * as api from '@/lib/api';
import { resetRealtimeSocket } from '@/lib/realtime';
import PageTransition from '@/components/motion/PageTransition';

export default function AdminDashboardLayout({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [adminUser, setAdminUser] = useState(null);
  const [authStatus, setAuthStatus] = useState('checking');
  const [authRetry, setAuthRetry] = useState(0);

  // Keep dashboard content hidden until the server confirms the admin session.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api.getMe();
        if (cancelled) return;
        const user = data.user || data;
        if (!user || user.role !== 'admin') {
          setAuthStatus('checking');
          const destination = user?.role === 'worker'
            ? '/worker/dashboard'
            : user?.role === 'customer'
              ? '/customer/dashboard'
              : '/admin/login';
          router.replace(destination);
          return;
        }
        setAdminUser(user);
        setAuthStatus('authorized');
      } catch (err) {
        if (cancelled) return;
        if (err.status === 401 || err.status === 403) {
          setAuthStatus('checking');
          router.replace('/admin/login');
          return;
        }
        console.error('Failed to verify admin session:', err);
        setAuthStatus('error');
      }
    })();
    return () => { cancelled = true; };
  }, [authRetry, router]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch (err) {
      console.error('Logout failed:', err);
    } finally {
      // Hard navigation to ensure middleware re-evaluates and any cached
      // session state in the homepage navbar is fully cleared.
      resetRealtimeSocket();
      window.location.href = '/admin/login';
    }
  };

  // Close sidebar when route changes
  useEffect(() => {
    const closeTimer = window.setTimeout(() => setIsSidebarOpen(false), 0);
    return () => window.clearTimeout(closeTimer);
  }, [pathname]);

  // Prevent body scroll when mobile sidebar is open
  useEffect(() => {
    if (isSidebarOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
  }, [isSidebarOpen]);

  if (authStatus !== 'authorized') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-50 px-6 text-center">
        {authStatus === 'checking' ? (
          <div role="status" aria-label="Verifying admin session">
            <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-green-800/20 border-t-green-800" />
            <p className="mt-4 text-sm font-medium text-neutral-600">Verifying admin access…</p>
          </div>
        ) : (
          <div>
            <p className="font-semibold text-neutral-900">Unable to verify your admin session.</p>
            <p className="mt-1 text-sm text-neutral-600">Check your connection and try again.</p>
            <button
              type="button"
              onClick={() => {
                setAuthStatus('checking');
                setAuthRetry((attempt) => attempt + 1);
              }}
              className="mt-3 font-semibold text-primary hover:underline"
            >
              Try again
            </button>
          </div>
        )}
      </div>
    );
  }

  const NavContent = () => (
    <>
      {/* Only the links scroll, so Logout stays reachable on short screens. */}
      <div className="custom-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain p-4">
        {ADMIN_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setIsSidebarOpen(false)}
              className={`flex min-h-11 items-center gap-3 rounded-xl px-3.5 transition-colors group ${
                isActive
                  ? 'bg-green-50 font-bold text-green-800'
                  : 'font-medium text-neutral-700 hover:bg-neutral-50 hover:text-neutral-900'
              }`}
            >
              <Icon className={`h-5 w-5 shrink-0 ${isActive ? 'text-green-800' : 'text-neutral-400 group-hover:text-neutral-600'}`} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>

      <div className="shrink-0 border-t border-neutral-200 p-4">
        <button
          onClick={handleLogout}
          className="flex items-center gap-3 px-4 py-3 w-full text-start text-neutral-600 hover:bg-error-light hover:text-error rounded-xl transition-all duration-200 group"
        >
          <LogOut className="w-5 h-5 text-neutral-400 group-hover:text-error" />
          <span className="font-medium">Logout</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50">
      {/* Admin Navbar */}
      <nav className="sticky top-0 z-50 bg-white border-b border-neutral-200 shadow-sm">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between h-16">
          <div className="flex items-center gap-4">
            {/* Mobile Menu Toggle */}
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="lg:hidden p-2 text-neutral-500 hover:bg-neutral-100 rounded-lg transition-colors"
              aria-label="Toggle Menu"
            >
              {isSidebarOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>

            {/* Logo */}
            <Link href="/">
              <div className="flex items-center gap-2">
                <img src="/brand/logo-mark.png" alt="" className="w-8 h-8 object-contain" />
                <span className="text-xl font-bold text-neutral-900 hidden xs:block">Serviqo Admin</span>
              </div>
            </Link>
          </div>

          {/* Right Links */}
          <div className="flex items-center gap-2 sm:gap-6">
            <NotificationCenter role="admin" />

            <div className="h-8 w-px bg-neutral-200 hidden xs:block"></div>

            <div className="flex items-center gap-3 ps-2 group cursor-pointer" onClick={() => router.push('/admin/dashboard')}>
              <div className="w-8 h-8 rounded-full bg-green-800 flex items-center justify-center text-white font-semibold shrink-0 shadow-sm group-hover:bg-green-900 transition-colors">
                {adminUser?.name?.charAt(0).toUpperCase() || 'A'}
              </div>
              <div className="hidden sm:block text-start">
                <p className="text-sm font-bold text-neutral-900 leading-none">
                  {adminUser?.name || 'System Admin'}
                </p>
                <p className="text-xs font-bold text-green-700 uppercase tracking-widest mt-1">
                  {adminUser?.role === 'admin' ? 'Super Admin' : 'Admin'}
                </p>
              </div>
              <ChevronDown className="w-4 h-4 text-neutral-400 hidden sm:block group-hover:text-neutral-600 transition-colors" />
            </div>
          </div>
        </div>
      </nav>

      <div className="relative flex flex-1">
        {/* Mobile Sidebar Overlay */}
        {isSidebarOpen && (
          <div 
            className="fixed inset-0 z-[55] bg-green-950/45 lg:hidden animate-fade-in"
            onClick={() => setIsSidebarOpen(false)}
          ></div>
        )}

        {/* Mobile Sidebar Drawer */}
        <aside className={`
          fixed inset-y-0 start-0 z-[60] w-72 bg-white border-e border-neutral-200 shadow-xl transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:hidden flex flex-col
          ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'}
        `}>
          <div className="flex items-center justify-between p-4 border-b border-neutral-200">
            <div className="flex items-center gap-2">
              <img src="/brand/logo-mark.png" alt="" className="w-6 h-6 object-contain" />
              <span className="font-bold text-neutral-900">Admin Panel</span>
            </div>
            <button onClick={() => setIsSidebarOpen(false)} className="p-2 text-neutral-400">
              <X className="w-5 h-5" />
            </button>
          </div>
          {NavContent()}
        </aside>

        {/* Desktop Sidebar */}
        <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-64 shrink-0 flex-col self-start border-e border-neutral-200 bg-white lg:flex">
          {NavContent()}
        </aside>

        {/* Main Content */}
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <PageTransition className="max-w-7xl mx-auto">
            {children}
          </PageTransition>
          
          {/* Footer inside main content to stick at bottom if content is short */}
          <footer className="mt-12 py-6 border-t border-neutral-200 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-neutral-500">
            <span>© 2026 Serviqo Admin. All rights reserved.</span>
            <div className="flex items-center gap-4">
              <a href="#" className="hover:text-neutral-900 transition-colors">Privacy</a>
              <span className="text-neutral-300">·</span>
              <a href="#" className="hover:text-neutral-900 transition-colors">Terms</a>
              <span className="text-neutral-300">·</span>
              <a href="#" className="hover:text-neutral-900 transition-colors">Support</a>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
