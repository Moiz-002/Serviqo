'use client';

/**
 * Branded toast notifications, built on Sonner (~10 KB, accessible,
 * swipe-to-dismiss, stacks and pauses on hover).
 *
 * Use anywhere in a client component:
 *   const toast = useToast();
 *   toast.success(t('toasts.saved'));
 *   toast.error(err.message);
 *   toast.promise(api.save(), { loading: '…', success: '…', error: '…' });
 *
 * `push(message, type)` is kept for older call sites. English messages from
 * the server are shown through AutoText, so they appear in Urdu when the
 * user has chosen Urdu.
 */
import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { Toaster, toast as sonner } from 'sonner';
import { CheckCircle2, Info, Loader2, TriangleAlert, XCircle } from 'lucide-react';
import { getRealtimeSocket } from '@/lib/realtime';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

const ToastContext = createContext(null);

const asNode = (value) => (typeof value === 'string' ? <AutoText as="span" text={value} /> : value);

function show(message, type = 'info', options = {}) {
  if (!message) return undefined;
  // The same text already on screen is updated, not stacked (bursts of socket events).
  const id = options.id ?? (typeof message === 'string' ? `${type}:${message}` : undefined);
  const fn = sonner[type] || sonner;
  return fn(asNode(message), {
    ...options,
    id,
    description: options.description ? asNode(options.description) : undefined,
  });
}

/** Imperative API, usable outside React components too. */
export const toast = {
  success: (message, options) => show(message, 'success', options),
  error: (message, options) => show(message, 'error', options),
  info: (message, options) => show(message, 'info', options),
  warning: (message, options) => show(message, 'warning', options),
  promise: (promise, messages) => sonner.promise(promise, {
    loading: asNode(messages.loading),
    success: (value) => asNode(typeof messages.success === 'function' ? messages.success(value) : messages.success),
    error: (err) => asNode(typeof messages.error === 'function' ? messages.error(err) : (messages.error || err?.message)),
  }),
  dismiss: (id) => sonner.dismiss(id),
};

const iconBox = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full';
const ICONS = {
  success: <span className={`${iconBox} bg-green-50 text-green-700`}><CheckCircle2 className="h-5 w-5" aria-hidden="true" /></span>,
  error: <span className={`${iconBox} bg-red-50 text-red-600`}><XCircle className="h-5 w-5" aria-hidden="true" /></span>,
  warning: <span className={`${iconBox} bg-yellow-50 text-yellow-600`}><TriangleAlert className="h-5 w-5" aria-hidden="true" /></span>,
  info: <span className={`${iconBox} bg-green-50 text-green-800`}><Info className="h-5 w-5" aria-hidden="true" /></span>,
  loading: <span className={`${iconBox} bg-neutral-50 text-green-800`}><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /></span>,
};

export function ToastProvider({ children }) {
  const { t, dir } = useLanguage();

  useEffect(() => {
    const socket = getRealtimeSocket();
    const onBid = () => show(t('toasts.newBid'), 'info');
    const onDecision = ({ status }) => show(
      status === 'accepted' ? t('toasts.bidAccepted') : t('toasts.bidDeclined'),
      status === 'accepted' ? 'success' : 'info',
    );
    // No popup for a chat the user is already looking at.
    const onMessage = ({ conversationId } = {}) => {
      const { pathname, search } = window.location;
      if (pathname.endsWith('/messages')) {
        const open = new URLSearchParams(search).get('conversation');
        if (!open || !conversationId || open === String(conversationId)) return;
      }
      show(t('toasts.newMessage'), 'info');
    };
    // Server notifications that no other event already announces, e.g. a
    // worker's verification documents for admins, job progress, payments.
    const TOAST_TYPES = new Set([
      'worker_verification_submitted', 'dispute_raised', 'dispute_update', 'job_progress',
      'payment_received', 'payout_requested', 'job_invite', 'job_cancelled', 'bid_countered',
    ]);
    const onNotification = (notification = {}) => {
      if (!TOAST_TYPES.has(notification.type) || !notification.title) return;
      show(notification.title, 'info', { description: notification.message || undefined });
    };
    const onJob = ({ status }) => show(t('toasts.jobStatus', { status: t(`status.${status}`) }), 'info');
    const onVerification = ({ status, reason }) => show(
      status === 'approved'
        ? t('toasts.verificationApproved')
        : `${t('toasts.verificationUpdate')} ${reason || t('toasts.updateDocuments')}`,
      status === 'approved' ? 'success' : 'error',
    );
    socket.on('bid:created', onBid);
    socket.on('bid:decision', onDecision);
    socket.on('message:created', onMessage);
    socket.on('job:status', onJob);
    socket.on('worker:verification', onVerification);
    socket.on('notification:created', onNotification);
    return () => {
      socket.off('notification:created', onNotification);
      socket.off('bid:created', onBid);
      socket.off('bid:decision', onDecision);
      socket.off('message:created', onMessage);
      socket.off('job:status', onJob);
      socket.off('worker:verification', onVerification);
    };
  }, [t]);

  const value = useMemo(() => ({ ...toast, push: (message, type = 'info', options) => show(message, type, options) }), []);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Toaster
        dir={dir}
        position={dir === 'rtl' ? 'top-left' : 'top-right'}
        offset={{ top: 88, right: 24, left: 24 }}
        mobileOffset={{ top: 80, right: 12, left: 12 }}
        visibleToasts={3}
        gap={10}
        duration={5000}
        closeButton
        icons={ICONS}
        containerAriaLabel={t('toasts.region')}
        toastOptions={{
          unstyled: true,
          closeButtonAriaLabel: t('toasts.dismiss'),
          classNames: {
            toast: 'serviqo-toast group pointer-events-auto relative flex w-[min(24rem,calc(100vw-1.5rem))] items-start gap-3 rounded-2xl border border-neutral-200 bg-white p-4 pe-10 text-text shadow-[0_12px_32px_-12px_rgba(8,55,42,0.28),0_2px_6px_rgba(35,35,35,0.06)]',
            icon: 'flex shrink-0 items-center',
            content: 'flex min-w-0 flex-1 flex-col gap-0.5 pt-1.5',
            title: 'text-sm font-bold leading-snug text-neutral-900',
            description: 'text-sm leading-snug text-neutral-600',
            closeButton: 'absolute end-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-neutral-75 hover:text-neutral-900 [&_svg]:h-4 [&_svg]:w-4',
            actionButton: 'mt-2 inline-flex h-8 items-center rounded-full bg-green-800 px-3 text-xs font-bold text-white hover:bg-green-700',
            cancelButton: 'mt-2 inline-flex h-8 items-center rounded-full px-3 text-xs font-bold text-neutral-600 hover:bg-neutral-75',
          },
        }}
      />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
