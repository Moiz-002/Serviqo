'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, CalendarDays, Clock, MapPin, ShieldCheck, Tag, Users } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import SiteHeader from '@/components/site/SiteHeader';
import SiteFooter from '@/components/site/SiteFooter';
import Button from '@/components/ui/Button';
import BidForm from '@/components/worker/BidForm';
import JobProgress from '@/components/jobs/JobProgress';
import ListenButton from '@/components/a11y/ListenButton';
import { CategoryIcon } from '@/config/job-category-icons';
import AutoText from '@/components/i18n/AutoText';

export default function PublicJobDetailPage() {
  const { t, tCategory, tCity, tBudget, tUrgency, tStatus, formatDate } = useLanguage();
  const { jobId } = useParams();
  const [job, setJob] = useState(null);
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!jobId) return undefined;
    let cancelled = false;
    api.getPublicJob(jobId)
      .then((data) => !cancelled && setJob(data.job || data))
      .catch((error) => !cancelled && setLoadError(error.message || t('jobs.detail.notFound')))
      .finally(() => !cancelled && setIsLoading(false));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, reloadKey]);

  // The hired worker loads the private job (with progress) to update it.
  const [hiredJob, setHiredJob] = useState(null);
  const jobOpen = job?.status === 'open';
  useEffect(() => {
    if (!jobId || !job || jobOpen || user?.role !== 'worker') return undefined;
    let cancelled = false;
    api.getJobById(jobId)
      .then((data) => {
        const full = data.job || data;
        const workerId = full?.assignedWorker?._id || full?.assignedWorker;
        if (!cancelled && String(workerId) === String(user._id)) setHiredJob(full);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [jobId, job, jobOpen, user]);

  const intendedUrl = encodeURIComponent(`/jobs/${jobId}`);
  const back = (
    <Link href="/jobs" className="inline-flex min-h-11 items-center gap-1.5 font-bold text-green-800 hover:underline">
      <ArrowLeft className="h-5 w-5" aria-hidden="true" /> {t('jobs.detail.back')}
    </Link>
  );

  let body;
  if (isLoading) {
    body = (
      <div className="container-rr grid gap-6 py-8 lg:grid-cols-[minmax(0,1fr)_420px] lg:py-12" aria-busy="true" aria-label={t('common.loading')}>
        <div className="rr-skeleton h-[28rem] rounded-2xl" />
        <div className="rr-skeleton h-80 rounded-2xl" />
      </div>
    );
  } else if (loadError || !job) {
    body = (
      <div className="container-rr py-12">
        <div className="mx-auto max-w-xl rounded-2xl border border-neutral-200 bg-white p-8 text-center">
          <h1 className="t-heading-lg">{t('jobs.detail.notFound')}</h1>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Button href="/jobs">{t('jobs.detail.browse')}</Button>
            <Button variant="secondary" onClick={() => { setIsLoading(true); setLoadError(''); setReloadKey((k) => k + 1); }}>{t('common.retry')}</Button>
          </div>
        </div>
      </div>
    );
  } else {
    const open = job.status === 'open';
    const isWorker = user?.role === 'worker';
    const place = job.location?.area || job.location?.city
      ? <>{job.location?.area && <><AutoText text={job.location.area} />{job.location?.city ? ' · ' : ''}</>}{tCity(job.location?.city)}</>
      : null;

    body = (
      <div className="container-rr py-6 lg:py-10">
        {back}
        <div className="mt-4 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-8">
          <article className="rounded-2xl border border-neutral-200 bg-white p-5 sm:p-8">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 font-bold text-green-800">
                <CategoryIcon category={job.category} className="h-4 w-4" aria-hidden="true" /> {tCategory(job.category)}
              </span>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold ${open ? 'bg-green-50 text-green-700' : 'bg-neutral-75 text-neutral-700'}`}>
                {open && <span className="h-2 w-2 rounded-full bg-green-500" aria-hidden="true" />}
                {open ? tStatus('accepting') : tStatus(job.status)}
              </span>
            </div>
            <AutoText as="h1" className="t-heading-xl mt-4 sm:!text-[2.5rem]" text={job.title} />
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-neutral-600">
              {place && <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" aria-hidden="true" />{place}</span>}
              {job.createdAt && <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4" aria-hidden="true" />{t('jobs.detail.posted', { date: formatDate(job.createdAt) })}</span>}
            </p>

            <dl className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { Icon: Tag, label: t('jobs.detail.budget'), value: tBudget(job.budgetRange) },
                { Icon: Clock, label: t('jobs.detail.timeline'), value: tUrgency(job.urgency) || '—' },
                { Icon: Users, label: t('jobs.detail.offers'), value: job.totalBids || 0 },
              ].map(({ Icon: ItemIcon, label, value }) => (
                <div key={label} className="flex items-center gap-3 rounded-2xl bg-neutral-50 p-4">
                  <ItemIcon className="h-5 w-5 shrink-0 text-green-800" aria-hidden="true" />
                  <div>
                    <dt className="t-body-sm text-neutral-600">{label}</dt>
                    <dd className="font-bold">{value}</dd>
                  </div>
                </div>
              ))}
            </dl>

            <section className="mt-8" aria-labelledby="about-h">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="about-h" className="t-heading-md">{t('jobs.detail.details')}</h2>
                <ListenButton text={[job.title, job.description].filter(Boolean).join('. ')} />
              </div>
              <AutoText as="p" className="mt-3 whitespace-pre-wrap text-lg text-neutral-700" text={job.description} />
            </section>

            {job.images?.length > 0 && (
              <section className="mt-8" aria-labelledby="photos-h">
                <h2 id="photos-h" className="t-heading-md">{t('jobs.detail.photos')}</h2>
                <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {job.images.map((image, index) => (
                    <li key={`${image}-${index}`}>
                      <a href={api.getImageUrl(image)} target="_blank" rel="noopener noreferrer" className="block aspect-[4/3] overflow-hidden rounded-2xl bg-neutral-75">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={api.getImageUrl(image)} alt={t('jobs.detail.photo', { n: index + 1 })} loading="lazy" className="h-full w-full object-cover transition-transform hover:scale-105" />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="mt-8 flex items-start gap-3 rounded-2xl bg-green-50 p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-green-800" aria-hidden="true" />
              <div>
                <p className="font-bold text-green-800">{t('jobs.detail.safety')}</p>
                <p className="t-body-sm mt-0.5 text-neutral-700">{t('jobs.detail.safetyBody')}</p>
              </div>
            </div>
          </article>

          <aside className="rounded-2xl border border-neutral-200 bg-white p-5 sm:p-7 lg:sticky lg:top-28" aria-labelledby={hiredJob ? undefined : 'offer-h'}>
            {!hiredJob && (
              <>
                <h2 id="offer-h" className="t-heading-md">{t('jobs.detail.sendOffer')}</h2>
                <p className="t-body-sm mt-1 text-neutral-600">{t('jobs.detail.offersReceived', { count: job.totalBids || 0 })}</p>
              </>
            )}
            <div className={hiredJob ? '' : 'mt-5'}>
              {!open && hiredJob ? (
                <JobProgress jobId={jobId} job={hiredJob} mode="worker" className="border-0 p-0 shadow-none md:p-0" />
              ) : !open ? (
                <p className="rounded-2xl bg-neutral-50 p-4 text-neutral-700">{t('jobs.detail.closed')}</p>
              ) : !authChecked ? (
                <div className="rr-skeleton h-40 rounded-2xl" />
              ) : isWorker ? (
                <BidForm job={job} verified={Boolean(user.cnicVerified)} />
              ) : user ? (
                <div className="rounded-2xl bg-yellow-50 p-4 text-yellow-800">
                  <p className="font-bold">{t('jobs.detail.workerOnly')}</p>
                  <p className="mt-1">{t('jobs.detail.workerOnlyBody')}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <Button href={`/login?role=worker&intendedUrl=${intendedUrl}`} full>{t('jobs.detail.signInToOffer')}</Button>
                  <Button href={`/signup?role=worker&intendedUrl=${intendedUrl}`} variant="secondary" full>{t('jobs.detail.createWorker')}</Button>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  return (
    <>
      <SiteHeader onUserChange={(found) => { setUser(found); setAuthChecked(true); }} />
      <main id="main-content" className="flex-1">{body}</main>
      <SiteFooter />
    </>
  );
}
