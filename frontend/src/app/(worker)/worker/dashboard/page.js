'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  Bot,
  Briefcase,
  Camera,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  Image as ImageIcon,
  Lightbulb,
  MapPin,
  Send,
  Star,
  Upload,
  Wrench,
} from 'lucide-react';
import * as api from '@/lib/api';
import { getRealtimeSocket } from '@/lib/realtime';
import { useLanguage } from '@/i18n/LanguageProvider';
import DisputeButton from '@/components/disputes/DisputeButton';
import { useToast } from '@/components/ui/ToastProvider';
import { DashboardSkeleton, InlineLoadError } from '@/components/ui/LoadingStates';
import Button from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import BidForm from '@/components/worker/BidForm';
import ListenButton from '@/components/a11y/ListenButton';
import { OPEN_ASSISTANT_EVENT } from '@/components/assistant/AssistantWidget';
import { CategoryIcon } from '@/config/job-category-icons';
import AutoText from '@/components/i18n/AutoText';

const STATUS_STYLES = {
  accepted: 'bg-green-50 text-green-800',
  rejected: 'bg-red-50 text-red-800',
  withdrawn: 'bg-neutral-75 text-neutral-700',
  pending: 'bg-yellow-50 text-yellow-800',
};

function Stat({ icon: Icon, label, value }) {
  return (
    <div className="flex items-center gap-4 rounded-3xl border border-neutral-200 bg-white p-4 sm:p-5">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-800">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="t-body-sm text-neutral-600">{label}</p>
        <p className="font-latin text-2xl font-bold">{value}</p>
      </div>
    </div>
  );
}

function NextSteps({ worker, bids }) {
  const { t } = useLanguage();
  const uploaded = Boolean(worker?.cnicFront) && !worker?.cnicRejectionReason;
  const steps = [
    worker?.cnicVerified
      ? { key: 'cnic', done: true, title: t('worker.dashboard.nextSteps.cnic') }
      : uploaded
        ? { key: 'review', done: false, waiting: true, title: t('worker.dashboard.nextSteps.review'), body: t('worker.dashboard.nextSteps.reviewBody') }
        : { key: 'cnic', done: false, title: t('worker.dashboard.nextSteps.cnic'), body: t('worker.dashboard.nextSteps.cnicBody'), href: '#verify' },
    { key: 'photo', done: Boolean(worker?.profilePicture), title: t('worker.dashboard.nextSteps.photo'), body: t('worker.dashboard.nextSteps.photoBody'), href: '/worker/profile', Icon: Camera },
    { key: 'skills', done: (worker?.skills?.length || 0) > 0, title: t('worker.dashboard.nextSteps.skills'), body: t('worker.dashboard.nextSteps.skillsBody'), href: '/worker/skills', Icon: Wrench },
    { key: 'portfolio', done: (worker?.portfolio?.length || 0) > 0, title: t('worker.dashboard.nextSteps.portfolio'), body: t('worker.dashboard.nextSteps.portfolioBody'), href: '/worker/portfolio', Icon: ImageIcon },
    { key: 'firstBid', done: bids.length > 0, title: t('worker.dashboard.nextSteps.firstBid'), body: t('worker.dashboard.nextSteps.firstBidBody'), href: '#jobs', Icon: Send },
  ];
  const done = steps.filter((s) => s.done).length;
  const percent = Math.round((done / steps.length) * 100);

  if (done === steps.length) {
    return (
      <section className="flex items-center gap-3 rounded-3xl bg-green-50 p-5 font-bold text-green-800">
        <BadgeCheck className="h-6 w-6 shrink-0" aria-hidden="true" /> {t('worker.dashboard.nextSteps.doneAll')}
      </section>
    );
  }

  return (
    <section aria-labelledby="next-steps-h" className="rounded-3xl border border-neutral-200 bg-white p-5 sm:p-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="next-steps-h" className="t-heading-md">{t('worker.dashboard.nextSteps.title')}</h2>
        <p className="font-bold text-green-800">{t('worker.dashboard.nextSteps.body', { done, total: steps.length })}</p>
      </div>
      <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-green-50" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={t('worker.dashboard.nextSteps.title')}>
        <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${percent}%` }} />
      </div>
      <ol className="mt-5 grid gap-2 md:grid-cols-2">
        {steps.map((step) => {
          const content = (
            <>
              {step.done ? (
                <CheckCircle2 className="h-6 w-6 shrink-0 text-green-600" aria-hidden="true" />
              ) : step.waiting ? (
                <Clock className="h-6 w-6 shrink-0 text-yellow-700" aria-hidden="true" />
              ) : (
                <Circle className="h-6 w-6 shrink-0 text-neutral-300" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1">
                <span className={`block font-bold ${step.done ? 'text-neutral-500 line-through' : ''}`}>{step.title}</span>
                {!step.done && step.body && <span className="t-body-sm block text-neutral-600">{step.body}</span>}
              </span>
              {!step.done && step.href && <ArrowRight className="h-5 w-5 shrink-0 text-green-800" aria-hidden="true" />}
              <span className="sr-only">{step.done ? '✓' : ''}</span>
            </>
          );
          const cls = 'flex min-h-16 items-center gap-3 rounded-2xl px-3 py-2';
          return (
            <li key={step.key}>
              {!step.done && step.href ? (
                <Link href={step.href} className={`${cls} hover:bg-green-50`}>{content}</Link>
              ) : (
                <div className={cls}>{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function VerifyCard({ worker, onUploaded }) {
  const { t } = useLanguage();
  const { push: toast } = useToast();
  const [files, setFiles] = useState({ front: null, back: null });
  const [busy, setBusy] = useState(false);

  if (worker?.cnicVerified) return null;
  const rejected = Boolean(worker?.cnicRejectionReason);
  const inReview = Boolean(worker?.cnicFront) && !rejected;

  const upload = async () => {
    if (!files.front || !files.back) return;
    const form = new FormData();
    form.append('cnicFront', files.front);
    form.append('cnicBack', files.back);
    setBusy(true);
    try {
      const data = await api.uploadCnic(form);
      onUploaded(data.user || {});
      setFiles({ front: null, back: null });
      toast(t('worker.dashboard.verify.uploaded'), 'success');
    } catch (error) {
      toast(error.message || t('worker.dashboard.verify.uploadError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="verify" aria-labelledby="verify-h" className="scroll-mt-24 rounded-3xl border-2 border-yellow-100 bg-yellow-50 p-5 sm:p-7">
      <div className="flex items-start gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-yellow-800">
          {inReview ? <Clock className="h-6 w-6" aria-hidden="true" /> : <FileText className="h-6 w-6" aria-hidden="true" />}
        </span>
        <div>
          <p className="font-bold text-yellow-800">{t('worker.dashboard.verify.eyebrow')}</p>
          <h2 id="verify-h" className="t-heading-md mt-0.5">
            {rejected ? t('worker.dashboard.verify.fixTitle') : inReview ? t('worker.dashboard.verify.reviewTitle') : t('worker.dashboard.verify.needTitle')}
          </h2>
          <p className="mt-1 max-w-3xl text-neutral-700">
            {rejected ? worker.cnicRejectionReason : inReview ? t('worker.dashboard.verify.reviewBody') : t('worker.dashboard.verify.needBody')}
          </p>
        </div>
      </div>

      {!inReview && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
          {['front', 'back'].map((side) => (
            <div key={side}>
              <span className="t-label mb-2 block">{t(`worker.dashboard.verify.${side}`)}</span>
              <label
                htmlFor={`cnic-${side}`}
                className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed bg-white px-4 py-3 transition-colors focus-within:border-green-800 hover:border-green-500 ${
                  files[side] ? 'border-green-500' : 'border-neutral-300'
                }`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-800">
                  {files[side] ? <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> : <Camera className="h-5 w-5" aria-hidden="true" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-bold">{files[side]?.name || t('worker.dashboard.verify.choose')}</span>
                  <span className="t-body-sm block text-neutral-600">{t('worker.dashboard.verify.hint')}</span>
                </span>
                <input
                  id={`cnic-${side}`}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="sr-only"
                  onChange={(event) => setFiles((current) => ({ ...current, [side]: event.target.files?.[0] || null }))}
                />
              </label>
            </div>
          ))}
          <Button onClick={upload} isLoading={busy} disabled={!files.front || !files.back} icon={Upload} className="!h-16">
            {t('worker.dashboard.verify.upload')}
          </Button>
        </div>
      )}
    </section>
  );
}

export default function WorkerDashboard() {
  const { t, tCategory, tCity, tBudget, tUrgency, tStatus, formatMoney } = useLanguage();
  const [worker, setWorker] = useState(null);
  const [bids, setBids] = useState([]);
  const [openJobs, setOpenJobs] = useState([]);
  const [bidJob, setBidJob] = useState(null);
  const [disputes, setDisputes] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadDashboard = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    const [workerResult, bidsResult, jobsResult] = await Promise.allSettled([api.getMe(), api.getMyBids(), api.getJobs()]);
    if (workerResult.status === 'fulfilled') setWorker(workerResult.value.user || workerResult.value);
    if (bidsResult.status === 'fulfilled') setBids(bidsResult.value.bids || []);
    if (jobsResult.status === 'fulfilled') setOpenJobs(jobsResult.value.jobs || []);
    if (bidsResult.status === 'fulfilled' && (bidsResult.value.bids || []).some((b) => b.status === 'accepted')) {
      api.getMyDisputes().then((data) => setDisputes(data.disputes || [])).catch(() => {});
    }
    if ([workerResult, bidsResult, jobsResult].some((r) => r.status === 'rejected')) setLoadError(t('worker.dashboard.loadError'));
    setIsLoading(false);
  }, [t]);

  useEffect(() => {
    // Initial load; state updates happen after the network calls resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadDashboard();
    const socket = getRealtimeSocket();
    const onDecision = ({ bidId, status }) => {
      setBids((current) => current.map((bid) => (String(bid._id) === String(bidId) ? { ...bid, status } : bid)));
    };
    const onVerification = ({ status, reason }) => {
      setWorker((current) => (current ? { ...current, cnicVerified: status === 'approved', cnicRejectionReason: reason || '' } : current));
    };
    socket.on('bid:decision', onDecision);
    socket.on('worker:verification', onVerification);
    return () => {
      socket.off('bid:decision', onDecision);
      socket.off('worker:verification', onVerification);
    };
    // Load once; translations changing should not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (isLoading) return <DashboardSkeleton />;

  const verified = Boolean(worker?.cnicVerified);
  const firstName = worker?.name?.split(' ')[0] || '';
  const alreadyBid = (jobId) => bids.some((b) => b.job?._id === jobId || b.job === jobId);
  const hiredBids = bids.filter((b) => b.status === 'accepted' && b.job && typeof b.job === 'object');
  const refreshBids = () => api.getMyBids().then((data) => setBids(data.bids || [])).catch(() => {});

  return (
    <div className="mx-auto max-w-7xl space-y-6 lg:space-y-8">
      {loadError && <InlineLoadError message={loadError} onRetry={loadDashboard} />}

      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="t-heading-xl">{t('worker.dashboard.greeting', { name: firstName })}</h1>
          <p className="t-body-lg mt-1 text-neutral-600">{t('worker.dashboard.subtitle')}</p>
        </div>
        <Button href="/jobs" variant="leaf" size="lg" icon={Briefcase}>{t('worker.nav.jobs')}</Button>
      </header>

      <VerifyCard
        worker={worker}
        onUploaded={(user) => setWorker((current) => ({ ...current, ...user, cnicVerified: false, cnicRejectionReason: '' }))}
      />

      <NextSteps worker={worker} bids={bids} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat icon={BadgeCheck} label={t('worker.dashboard.stats.completed')} value={worker?.completedJobs || 0} />
        <Stat icon={Star} label={t('worker.dashboard.stats.rating')} value={worker?.rating ? Number(worker.rating).toFixed(1) : '—'} />
        <Stat icon={Clock} label={t('worker.dashboard.stats.response')} value={worker?.responseTime || '—'} />
        <Stat icon={Send} label={t('worker.dashboard.stats.activeBids')} value={bids.filter((b) => b.status === 'pending').length} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-8">
        <div className="space-y-6 lg:col-span-2">
          {/* Jobs for you */}
          <section id="jobs" aria-labelledby="jobs-h" className="scroll-mt-24 rounded-3xl border border-neutral-200 bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-5 py-4 sm:px-7">
              <h2 id="jobs-h" className="t-heading-md">{t('worker.dashboard.jobs.title')}</h2>
              <span className="rounded-full bg-green-50 px-3 py-1 font-bold text-green-800">{t('worker.dashboard.jobs.count', { count: openJobs.length })}</span>
            </div>
            {openJobs.length ? (
              <ul className="divide-y divide-neutral-200">
                {openJobs.map((job) => {
                  const sent = alreadyBid(job._id);
                  return (
                    <li key={job._id} className="px-5 py-5 sm:px-7">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-sm font-bold text-green-800">
                          <CategoryIcon category={job.category} className="h-4 w-4" aria-hidden="true" /> {tCategory(job.category)}
                        </span>
                        {job.urgency && <span className="rounded-full bg-neutral-75 px-3 py-1 text-sm font-bold text-neutral-700">{tUrgency(job.urgency)}</span>}
                      </div>
                      <AutoText as="h3" className="t-heading-sm mt-3" text={job.title} />
                      <AutoText as="p" className="mt-1 line-clamp-2 text-neutral-600" text={job.description} />
                      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-neutral-600">
                        <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{tCity(job.location?.city)}{job.location?.area ? <> · <AutoText text={job.location.area} /></> : ''}</span>
                        <span className="font-bold text-text">{t('worker.dashboard.jobs.budget')}: {tBudget(job.budgetRange)}</span>
                      </p>
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <Button
                          size="lg"
                          onClick={() => setBidJob(job)}
                          disabled={sent || !verified}
                          icon={sent ? CheckCircle2 : Send}
                        >
                          {sent ? t('worker.dashboard.jobs.sent') : verified ? t('worker.dashboard.jobs.send') : t('worker.dashboard.jobs.verifyFirst')}
                        </Button>
                        <ListenButton text={[job.title, job.description].filter(Boolean).join('. ')} />
                        <Link href={`/jobs/${job._id}`} className="inline-flex h-12 items-center gap-1 rounded-full px-4 font-bold text-green-800 hover:bg-green-50">
                          {t('worker.dashboard.jobs.details')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-5 py-10 text-center text-neutral-600 sm:px-7">{t('worker.dashboard.jobs.empty')}</p>
            )}
          </section>

          {/* Hired jobs: work the worker has won, with status, chat and problem reporting */}
          <section aria-labelledby="hired-h" className="rounded-3xl border border-neutral-200 bg-white">
            <div className="border-b border-neutral-200 px-5 py-4 sm:px-7">
              <h2 id="hired-h" className="t-heading-md">{t('hired.title')}</h2>
            </div>
            {hiredBids.length ? (
              <ul className="divide-y divide-neutral-200">
                {hiredBids.map((bid) => (
                  <li key={bid._id} className="px-5 py-5 sm:px-7">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <AutoText as="p" className="font-bold" text={bid.job.title} />
                        <p className="t-body-sm mt-0.5 text-neutral-600">
                          {tCity(bid.job.location?.city)}{bid.job.location?.area ? <> · <AutoText text={bid.job.location.area} /></> : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-3 py-0.5 text-sm font-bold ${bid.job.status === 'completed' ? 'bg-green-50 text-green-800' : 'bg-warning-light text-warning'}`}>
                          {tStatus(bid.job.status)}
                        </span>
                        {bid.job.paymentStatus === 'paid' && (
                          <span className="rounded-full bg-green-800 px-3 py-0.5 text-sm font-bold text-white">{t('payments.paid')}</span>
                        )}
                      </div>
                    </div>
                    <p className="mt-2 text-neutral-700">
                      {t('hired.agreed')}: <span className="font-latin font-bold">{formatMoney(bid.amount)}</span>
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {bid.job.customer && (
                        <Button
                          href={`/worker/messages?participantId=${encodeURIComponent(String(bid.job.customer))}&jobId=${encodeURIComponent(String(bid.job._id))}`}
                          variant="quiet"
                          size="md"
                        >
                          {t('hired.messageCustomer')}
                        </Button>
                      )}
                      {bid.job.paymentStatus === 'paid' && (
                        <Button href="/worker/earnings" variant="tertiary" size="md">{t('worker.nav.earnings')}</Button>
                      )}
                      <DisputeButton
                        jobId={bid.job._id}
                        disputes={disputes}
                        onCreated={(dispute) => setDisputes((current) => [dispute, ...current])}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-8 text-center text-neutral-600 sm:px-7">{t('hired.empty')}</p>
            )}
          </section>

          {/* My offers */}
          <section aria-labelledby="offers-h" className="rounded-3xl border border-neutral-200 bg-white">
            <div className="border-b border-neutral-200 px-5 py-4 sm:px-7">
              <h2 id="offers-h" className="t-heading-md">{t('worker.dashboard.offers.title')}</h2>
            </div>
            {bids.length ? (
              <ul className="divide-y divide-neutral-200">
                {bids.slice(0, 6).map((bid) => (
                  <li key={bid._id} className="flex items-center justify-between gap-4 px-5 py-4 sm:px-7">
                    <div className="min-w-0">
                      <p className="truncate font-bold">{bid.job?.title || '—'}</p>
                      <p className="t-body-sm mt-0.5 text-neutral-600">{tCity(bid.job?.location?.city)}</p>
                    </div>
                    <div className="shrink-0 text-end">
                      <p className="font-latin font-bold">{bid.amount ? formatMoney(bid.amount) : '—'}</p>
                      <span className={`mt-1 inline-block rounded-full px-3 py-0.5 text-sm font-bold ${STATUS_STYLES[bid.status] || STATUS_STYLES.pending}`}>
                        {tStatus(bid.status || 'pending')}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="px-5 py-10 text-center sm:px-7">
                <p className="text-neutral-600">{t('worker.dashboard.offers.empty')}</p>
                <Button href="#jobs" variant="quiet" size="lg" className="mt-4">{t('worker.dashboard.offers.emptyCta')}</Button>
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-3xl bg-green-800 p-6 text-white sm:p-7">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-green-700 text-green-200">
              <Bot className="h-6 w-6" aria-hidden="true" />
            </span>
            <h2 className="t-heading-md mt-4 !text-white">{t('worker.dashboard.help.title')}</h2>
            <p className="mt-2 text-green-200">{t('worker.dashboard.help.body')}</p>
            <Button variant="leaf" size="lg" full className="mt-5" onClick={() => window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT))}>
              {t('worker.dashboard.help.cta')}
            </Button>
          </section>

          <section className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-7">
            <p className="inline-flex items-center gap-2 font-bold text-green-800">
              <Lightbulb className="h-5 w-5" aria-hidden="true" /> {t('worker.dashboard.tip.title')}
            </p>
            <p className="mt-2 text-neutral-700">{t('worker.dashboard.tip.body')}</p>
            <Button href="/worker/portfolio" variant="secondary" size="lg" full className="mt-5" icon={ImageIcon}>
              {t('worker.dashboard.tip.cta')}
            </Button>
          </section>
        </aside>
      </div>

      <Sheet open={Boolean(bidJob)} onClose={() => setBidJob(null)} title={t('worker.dashboard.jobs.send')} subtitle={bidJob ? <AutoText text={bidJob.title} /> : null}>
        {bidJob && <BidForm key={bidJob._id} job={bidJob} verified={verified} onSubmitted={refreshBids} />}
      </Sheet>
    </div>
  );
}
