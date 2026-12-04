'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, BriefcaseBusiness, MapPin, Search, Users, X } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';
import SiteHeader from '@/components/site/SiteHeader';
import SiteFooter from '@/components/site/SiteFooter';
import Button from '@/components/ui/Button';
import Chip, { fieldClass } from '@/components/ui/Chip';
import ListenButton from '@/components/a11y/ListenButton';
import { CategoryIcon, getJobCategoryIcon } from '@/config/job-category-icons';
import { CATEGORIES, CITIES } from '@/config/worker-constants';
import { URGENCY_LEVELS } from '@/config/job-constants';
import { InlineLoadError } from '@/components/ui/LoadingStates';

const PAGE_SIZE = 12;
const EMPTY = { q: '', city: '', category: '', urgency: '' };

function buildParams(filters, page) {
  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  Object.entries(filters).forEach(([key, value]) => {
    if (value.trim()) params.set(key, value.trim());
  });
  return params;
}

function JobCard({ job }) {
  const { t, tCategory, tCity, tBudget, tUrgency, formatDate } = useLanguage();
  const urgency = URGENCY_LEVELS.find((u) => u.id === job.urgency);
  const place = job.location?.area || job.location?.city
    ? <>{job.location?.area && <><AutoText text={job.location.area} />{job.location?.city ? ' · ' : ''}</>}{tCity(job.location?.city)}</>
    : null;

  return (
    <li className="flex flex-col rounded-3xl border border-neutral-200 bg-white p-5 transition-colors hover:border-green-500 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 font-bold text-green-800">
          <CategoryIcon category={job.category} className="h-4 w-4" aria-hidden="true" /> {tCategory(job.category)}
        </span>
        {job.urgency && (
          <span className={`rounded-full px-3 py-1 text-sm font-bold ${urgency?.color || 'bg-neutral-75 text-neutral-700'}`}>{tUrgency(job.urgency)}</span>
        )}
      </div>
      <h3 className="t-heading-sm mt-4">
        <Link href={`/jobs/${job._id}`} className="hover:text-green-800 hover:underline"><AutoText text={job.title} /></Link>
      </h3>
      <AutoText as="p" className="mt-2 line-clamp-2 flex-1 text-neutral-600" text={job.description} />
      <dl className="mt-4 grid grid-cols-1 gap-x-5 gap-y-1.5 text-neutral-700 sm:grid-cols-2">
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">{t('jobs.board.city')}</dt>
          <MapPin className="h-4 w-4 shrink-0 text-neutral-500" aria-hidden="true" />
          <dd>{place || t('jobs.board.noLocation')}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">{t('jobs.detail.offers')}</dt>
          <Users className="h-4 w-4 shrink-0 text-neutral-500" aria-hidden="true" />
          <dd>{t('jobs.board.offers', { count: job.totalBids || 0 })}</dd>
        </div>
      </dl>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-4">
        <div>
          <p className="text-lg font-bold">{tBudget(job.budgetRange)}</p>
          <p className="t-body-sm text-neutral-600">
            {job.createdAt ? t('jobs.board.posted', { date: formatDate(job.createdAt) }) : t('jobs.board.recently')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ListenButton text={[job.title, job.description].filter(Boolean).join('. ')} size="sm" />
          <Button href={`/jobs/${job._id}`} size="md" variant="quiet">
            {t('common.viewJob')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </li>
  );
}

export default function PublicJobsPage() {
  const { t, tCategory, tCity, tUrgency } = useLanguage();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [filters, setFilters] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [jobs, setJobs] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initial = {
      q: params.get('q') || params.get('query') || '',
      city: params.get('city') || params.get('location') || '',
      category: params.get('category') || '',
      urgency: params.get('urgency') || '',
    };
    startTransition(() => {
      setFilters(initial);
      setApplied(initial);
    });
  }, []);

  useEffect(() => {
    let current = true;
    api.getPublicJobs(buildParams(applied, page).toString())
      .then((result) => {
        if (!current) return;
        setJobs(result.jobs || []);
        setPagination({ total: result.total || 0, totalPages: result.totalPages || 0 });
        setLoadError('');
      })
      .catch((error) => current && setLoadError(error.message || t('jobs.board.error')))
      .finally(() => current && setIsLoading(false));
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, page, reloadKey]);

  const apply = (next) => {
    setIsLoading(true);
    setPage(1);
    setFilters(next);
    setApplied(next);
    const params = buildParams(next, 1);
    params.delete('page');
    params.delete('limit');
    const query = params.toString();
    router.replace(`/jobs${query ? `?${query}` : ''}`, { scroll: false });
  };

  const submit = (event) => {
    event.preventDefault();
    apply(filters);
  };

  // Chips apply immediately: one tap, no extra "Search" step.
  const toggle = (key, value) => apply({ ...filters, [key]: filters[key] === value ? '' : value });

  const changePage = (next) => {
    setIsLoading(true);
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const hasFilters = Object.values(applied).some(Boolean);

  return (
    <>
      <SiteHeader />
      <main id="main-content" className="flex-1">
        <section className="bg-green-50">
          <div className="container-rr pb-10 pt-8 sm:pt-12 lg:pb-14">
            <p className="inline-flex items-center gap-2 font-bold text-green-800">
              <BriefcaseBusiness className="h-5 w-5" aria-hidden="true" /> {t('jobs.board.eyebrow')}
            </p>
            <h1 className="t-display mt-2 !text-[clamp(2.25rem,1.6rem+2.4vw,3.5rem)]">{t('jobs.board.title')}</h1>
            <p className="t-body-lg mt-3 max-w-[720px] text-neutral-600">{t('jobs.board.body')}</p>

            <form onSubmit={submit} role="search" className="mt-8 rounded-3xl border border-neutral-200 bg-white p-4 sm:p-6">
              <div className="grid gap-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] md:items-end">
                <div>
                  <label htmlFor="job-q" className="t-label block">{t('jobs.board.search')}</label>
                  <div className="relative mt-2">
                    <Search className="pointer-events-none absolute inset-y-0 start-4 my-auto h-5 w-5 text-neutral-500" aria-hidden="true" />
                    <input
                      id="job-q"
                      type="search"
                      value={filters.q}
                      onChange={(e) => setFilters((c) => ({ ...c, q: e.target.value }))}
                      placeholder={t('jobs.board.searchPlaceholder')}
                      className={`${fieldClass} ps-12`}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="job-city" className="t-label block">{t('jobs.board.city')}</label>
                  <select
                    id="job-city"
                    value={filters.city}
                    onChange={(e) => apply({ ...filters, city: e.target.value })}
                    className={`${fieldClass} mt-2`}
                  >
                    <option value="">{t('landing.workers.anyCity')}</option>
                    {CITIES.map((city) => <option key={city} value={city}>{tCity(city)}</option>)}
                  </select>
                </div>
                <Button type="submit" icon={Search}>{t('jobs.board.submit')}</Button>
              </div>

              <fieldset className="mt-5">
                <legend className="t-label">{t('jobs.board.service')}</legend>
                <div className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
                  {CATEGORIES.map((category) => (
                    <Chip
                      key={category.id}
                      selected={filters.category === category.name}
                      icon={getJobCategoryIcon(category.name)}
                      onClick={() => toggle('category', category.name)}
                    >
                      {tCategory(category.name)}
                    </Chip>
                  ))}
                </div>
              </fieldset>

              <fieldset className="mt-4">
                <legend className="t-label">{t('jobs.board.when')}</legend>
                <div className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
                  {URGENCY_LEVELS.map((level) => (
                    <Chip key={level.id} selected={filters.urgency === level.id} onClick={() => toggle('urgency', level.id)}>
                      {tUrgency(level.id)}
                    </Chip>
                  ))}
                </div>
              </fieldset>

              {hasFilters && (
                <button type="button" onClick={() => apply(EMPTY)} className="mt-4 inline-flex min-h-11 items-center gap-1.5 font-bold text-green-800 hover:underline">
                  <X className="h-4 w-4" aria-hidden="true" /> {t('jobs.board.clear')}
                </button>
              )}
            </form>
          </div>
        </section>

        <section className="container-rr py-10 lg:py-14" aria-labelledby="results-h">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="results-h" className="t-heading-xl">{t('jobs.board.latest')}</h2>
            <p aria-live="polite" className="font-bold text-neutral-600">{isLoading ? t('common.loading') : t('jobs.board.results', { count: pagination.total })}</p>
          </div>

          {isLoading ? (
            <div className="grid gap-4 lg:grid-cols-2" aria-busy="true">
              {[0, 1, 2, 3].map((i) => <div key={i} className="rr-skeleton h-72 rounded-3xl" />)}
            </div>
          ) : loadError ? (
            <InlineLoadError message={loadError} onRetry={() => { setIsLoading(true); setReloadKey((k) => k + 1); }} />
          ) : jobs.length ? (
            <>
              <ul className="grid gap-4 lg:grid-cols-2">
                {jobs.map((job) => <JobCard key={job._id} job={job} />)}
              </ul>
              {pagination.totalPages > 1 && (
                <nav aria-label={t('jobs.board.page', { page, total: pagination.totalPages })} className="mt-8 flex items-center justify-center gap-3">
                  <Button variant="secondary" size="lg" disabled={page <= 1} onClick={() => changePage(page - 1)}>{t('jobs.board.previous')}</Button>
                  <span className="font-bold text-neutral-600">{t('jobs.board.page', { page, total: pagination.totalPages })}</span>
                  <Button variant="secondary" size="lg" disabled={page >= pagination.totalPages} onClick={() => changePage(page + 1)}>{t('jobs.board.next')}</Button>
                </nav>
              )}
            </>
          ) : (
            <div className="rounded-3xl border border-neutral-200 bg-white px-6 py-14 text-center">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-50 text-green-800">
                <Search className="h-7 w-7" aria-hidden="true" />
              </span>
              <h3 className="t-heading-md mt-4">{t('jobs.board.empty')}</h3>
              <p className="mt-2 text-neutral-600">{t('jobs.board.emptyBody')}</p>
              {hasFilters && <Button className="mt-6" size="lg" onClick={() => apply(EMPTY)}>{t('jobs.board.clear')}</Button>}
            </div>
          )}
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
