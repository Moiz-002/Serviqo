'use client';

import React, { useState, useEffect } from 'react';
import {
  PlusCircle,
  Briefcase,
  Clock,
  Bell,
  ChevronRight,
  MapPin,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import * as api from '@/lib/api';
import { getRealtimeSocket } from '@/lib/realtime';
import { DashboardSkeleton, InlineLoadError } from '@/components/ui/LoadingStates';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

const StatCard = ({ icon: Icon, label, value, colorClass }) => (
  <Card className="p-6 border-neutral-200/60 shadow-sm hover:shadow-md transition-shadow">
    <div className="flex items-start justify-between">
      <div className={`p-3 rounded-2xl ${colorClass}`}>
        <Icon className="w-6 h-6" aria-hidden="true" />
      </div>
    </div>
    <div className="mt-4">
      <p className="text-xs font-black text-text-tertiary uppercase tracking-[0.15em]">{label}</p>
      <p className="text-3xl font-black text-text-primary mt-1">{value}</p>
    </div>
  </Card>
);

export default function CustomerDashboard() {
  const { t, tCity, tStatus, formatDate } = useLanguage();
  const [user, setUser] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([api.getMe(), api.getJobs(), api.getNotifications()]).then(([userResult, jobsResult, notificationResult]) => {
      if (cancelled) return;
      if (userResult.status === 'fulfilled') setUser(userResult.value.user || userResult.value);
      if (jobsResult.status === 'fulfilled') setJobs(jobsResult.value.jobs || []);
      if (notificationResult.status === 'fulfilled') setNotifications(notificationResult.value.notifications || []);
      setLoadFailed(userResult.status === 'rejected' || jobsResult.status === 'rejected');
      setIsLoading(false);
    });
    const socket = getRealtimeSocket();
    const onBidCreated = ({ jobId, totalBids }) => {
      setJobs((current) => current.map((job) => (
        String(job._id) === String(jobId) ? { ...job, totalBids } : job
      )));
    };
    const onJobStatus = ({ jobId, status }) => {
      setJobs((current) => current.map((job) => (
        String(job._id) === String(jobId) ? { ...job, status } : job
      )));
    };
    const onNotification = (notification) => {
      setNotifications((current) => (
        current.some((item) => String(item._id) === String(notification._id)) ? current : [notification, ...current]
      ));
    };
    socket.on('bid:created', onBidCreated);
    socket.on('job:status', onJobStatus);
    socket.on('notification:created', onNotification);
    return () => {
      cancelled = true;
      socket.off('bid:created', onBidCreated);
      socket.off('job:status', onJobStatus);
      socket.off('notification:created', onNotification);
    };
  }, []);

  if (isLoading) return <DashboardSkeleton />;

  const firstName = user?.name?.split(' ')[0] || '';
  const count = (status) => jobs.filter((job) => job.status === status).length;

  return (
    <div className="max-w-7xl mx-auto space-y-8 animate-in fade-in duration-500 pb-12">
      {loadFailed && (
        <InlineLoadError message={t('customerDashboard.partialLoad')} onRetry={() => window.location.reload()} />
      )}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h1 className="text-3xl font-black text-text-primary tracking-tight">
            {firstName ? t('customerDashboard.hello', { name: firstName }) : t('customerDashboard.helloNoName')}
          </h1>
          <p className="text-text-secondary mt-1 font-medium text-lg">{t('customerDashboard.subtitle')}</p>
        </div>
        <Link href="/customer/post-job">
          <Button variant="primary" size="lg" className="rounded-2xl gap-2 shadow-xl shadow-primary/20 group px-8 py-4">
            <PlusCircle className="w-5 h-5 transition-transform group-hover:rotate-90" aria-hidden="true" />
            {t('customerDashboard.postJob')}
          </Button>
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard icon={Clock} label={t('customerDashboard.open')} value={count('open')} colorClass="bg-warning-light text-warning" />
        <StatCard icon={Briefcase} label={t('customerDashboard.active')} value={count('active')} colorClass="bg-primary-subtle text-primary" />
        <StatCard icon={CheckCircle2} label={t('customerDashboard.completed')} value={count('completed')} colorClass="bg-success-light text-success" />
        <StatCard icon={Briefcase} label={t('customerDashboard.total')} value={jobs.length} colorClass="bg-info-light text-info" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-6">
          <Card className="p-0 border-neutral-200/60 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50">
              <h2 className="text-lg font-black text-text-primary uppercase tracking-tight">{t('customerDashboard.recent')}</h2>
              <Link href="/customer/my-jobs" className="text-primary text-sm font-bold hover:underline flex items-center gap-1">
                {t('customerDashboard.viewAll')} <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
              </Link>
            </div>
            {jobs.length === 0 ? (
              <div className="p-10 text-center">
                <p className="font-bold text-text-secondary">{t('customerDashboard.noJobs')}</p>
                <Link href="/customer/post-job" className="mt-3 inline-block text-sm font-bold text-primary hover:underline">
                  {t('customerDashboard.postFirst')}
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-neutral-100">
                {jobs.slice(0, 3).map((job) => (
                  <Link
                    key={job._id}
                    href={`/customer/job/${job._id}`}
                    className="p-6 hover:bg-neutral-50 transition-colors flex items-center justify-between gap-4 group"
                  >
                    <div className="min-w-0">
                      <AutoText as="h3" className="font-black text-text-primary text-lg group-hover:text-primary transition-colors" text={job.title} />
                      <div className="flex flex-wrap items-center gap-3 mt-1">
                        <span className="text-xs text-text-tertiary font-bold flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-green-700" aria-hidden="true" /> {tCity(job.location?.city || '')}
                        </span>
                        <span className="text-xs text-neutral-300" aria-hidden="true">•</span>
                        <span className="text-xs font-black text-green-700">
                          {t('customerDashboard.offers', { count: job.totalBids || 0 })}
                        </span>
                        <span className="text-xs text-neutral-300" aria-hidden="true">•</span>
                        <span className="text-xs font-bold text-text-secondary">{tStatus(job.status)}</span>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 shrink-0 text-text-tertiary group-hover:text-primary rtl:rotate-180" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            )}
          </Card>

          <div className="bg-green-900 text-white rounded-[2rem] p-8 md:p-10 shadow-2xl border border-green-900">
            <h3 className="!text-white text-2xl md:text-3xl font-black mb-6 tracking-tight">{t('customerDashboard.tipsTitle')}</h3>
            <ol className="space-y-6">
              {[1, 2, 3].map((n) => (
                <li key={n} className="flex gap-5">
                  <div className="w-8 h-8 rounded-xl bg-accent text-neutral-900 flex items-center justify-center text-sm font-black shrink-0">{n}</div>
                  <div>
                    <p className="text-base text-green-50 font-bold">{t(`customerDashboard.tip${n}`)}</p>
                    <p className="text-sm text-green-200 mt-1">{t(`customerDashboard.tip${n}Body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="space-y-6">
          <Card className="p-6 border-neutral-200/60 shadow-sm">
            <h3 className="text-lg font-black text-text-primary mb-6 flex items-center gap-2 uppercase tracking-tight">
              <Bell className="w-5 h-5 text-success" aria-hidden="true" />
              {t('notifications.title')}
            </h3>
            {notifications.length === 0 ? (
              <p className="text-sm text-text-tertiary">{t('notifications.caughtUp')}</p>
            ) : (
              <div className="space-y-6">
                {notifications.slice(0, 3).map((n) => (
                  <Link key={n._id} href={n.href || '/customer/notifications'} className="flex gap-4 group">
                    <div className={`w-2 h-2 rounded-full mt-2 shrink-0 ${n.read ? 'bg-neutral-300' : 'bg-primary'}`} aria-hidden="true" />
                    <div className="min-w-0">
                      <AutoText as="p" className="text-sm font-black text-text-primary group-hover:text-primary transition-colors" text={n.title} />
                      <AutoText as="p" className="text-xs text-text-secondary mt-1 leading-relaxed font-medium" text={n.message} />
                      <span className="text-[10px] font-black text-text-tertiary mt-2 block">{formatDate(n.createdAt)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
            <Link
              href="/customer/notifications"
              className="block w-full mt-8 py-3 text-center text-xs font-black uppercase tracking-widest text-primary hover:bg-primary-subtle rounded-xl transition-all border border-primary/10"
            >
              {t('notifications.viewAll')}
            </Link>
          </Card>

          <Card className="p-8 bg-accent text-neutral-900 border-none shadow-2xl shadow-accent/20">
            <ShieldCheck className="w-8 h-8" aria-hidden="true" />
            <h4 className="mt-3 font-black text-xl tracking-tight">{t('customerDashboard.safetyTitle')}</h4>
            <p className="text-sm text-neutral-900/80 mt-3 leading-relaxed font-bold">{t('customerDashboard.safetyBody')}</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
