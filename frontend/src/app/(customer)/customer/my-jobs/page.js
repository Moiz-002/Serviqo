'use client';

import React, { useState, useEffect } from 'react';
import {
  Search,
  Filter,
  MapPin,
  Clock,
  Tag,
  MessageSquare,
  ChevronRight,
  Plus,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  Briefcase
} from 'lucide-react';
import Link from 'next/link';
import { CATEGORIES, BUDGET_RANGES } from '@/config/job-constants';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import * as api from '@/lib/api';
import { InlineLoadError, SkeletonBlock } from '@/components/ui/LoadingStates';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

export default function MyJobsPage() {
  const { t, tCategory, tCity, tUrgency, tBudget, tStatus } = useLanguage();
  const [filter, setFilter] = useState('all');
  const [jobs, setJobs] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.getJobs()
      .then((data) => { if (!cancelled) setJobs(data.jobs || []); })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message || t('myJobs.loadFailed'));
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
    // Runs once; t only supplies fallback error text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredJobs = jobs.filter((job) => {
    const matchesFilter = filter === 'all' || job.status === filter;
    const matchesSearch = !searchTerm || job.title?.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const getStatusBadge = (status) => {
    switch (status) {
      case 'open': 
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 bg-success-light text-success font-black text-[10px] uppercase tracking-widest rounded-full border border-success/20">
            <div className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
            {t('myJobs.openForOffers')}
          </span>
        );
      case 'active': 
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 bg-primary-subtle text-primary font-black text-[10px] uppercase tracking-widest rounded-full border border-primary/20">
            <div className="w-1.5 h-1.5 rounded-full bg-primary" />
            {tStatus('active')}
          </span>
        );
      case 'completed': 
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 bg-neutral-100 text-text-secondary font-black text-[10px] uppercase tracking-widest rounded-full border border-border">
            <CheckCircle2 className="w-3 h-3" />
            {tStatus('completed')}
          </span>
        );
      case 'cancelled':
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 bg-neutral-100 text-text-secondary font-black text-[10px] uppercase tracking-widest rounded-full border border-border">
            {tStatus('cancelled')}
          </span>
        );
      default: return null;
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in duration-500 pb-12">
    {loadError && (
      <InlineLoadError message={loadError} onRetry={() => window.location.reload()} />
    )}
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h1 className="text-3xl font-black text-text-primary tracking-tight">{t('myJobs.title')}</h1>
          <p className="text-text-secondary mt-1 font-medium">{t('myJobs.subtitle')}</p>
        </div>
        <Link href="/customer/post-job">
          <Button variant="primary" size="lg" className="rounded-2xl gap-2 shadow-xl shadow-primary/20 group">
            <Plus className="w-5 h-5 transition-transform group-hover:rotate-90" />
            {t('customerDashboard.postJob')}
          </Button>
        </Link>
      </div>

      {/* Control Bar */}
      <Card className="p-4 border-neutral-200/60 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex bg-neutral-100 p-1 rounded-xl w-full md:w-fit">
          {['all', 'open', 'active', 'completed'].map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`
                flex-1 md:flex-none px-6 py-2 rounded-lg text-xs font-black capitalize transition-all
                ${filter === f 
                  ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' 
                  : 'text-text-tertiary hover:text-text-secondary'}
              `}
            >
              {f === 'all' ? t('notifications.filter_all') : tStatus(f)}
            </button>
          ))}
        </div>
        
        <div className="relative w-full md:w-72">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary" />
          <input
            type="text"
            placeholder={t('myJobs.search')}
            aria-label={t('myJobs.search')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full ps-10 pe-4 py-2.5 bg-neutral-50 border border-border rounded-xl text-sm font-medium outline-none focus:border-primary transition-all text-text-primary placeholder:text-text-tertiary"
          />
        </div>
      </Card>

      {/* Jobs List */}
      <div className="space-y-6">
        {isLoading ? (
          <div className="space-y-6" role="status" aria-label={t('common.loading')}>
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="flex gap-6 rounded-2xl border border-neutral-200 bg-white p-6">
                <SkeletonBlock className="hidden h-36 w-40 shrink-0 rounded-xl sm:block" />
                <div className="flex-1 space-y-4">
                  <SkeletonBlock className="h-5 w-40" />
                  <SkeletonBlock className="h-7 w-2/3 max-w-lg" />
                  <SkeletonBlock className="h-4 w-full" />
                  <SkeletonBlock className="h-4 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredJobs.length > 0 ? (
          filteredJobs.map((job) => (
            <Link key={job._id || job.id} href={`/customer/job/${job._id || job.id}`}>
              <Card className="p-0 hover:border-primary/40 hover:shadow-2xl hover:shadow-primary/5 transition-all group overflow-hidden border-neutral-200/60 mb-6 block relative">
                <div className="flex flex-col lg:flex-row">
                  {/* Image Section */}
                  <div className="w-full lg:w-56 h-48 lg:h-auto shrink-0 relative overflow-hidden bg-neutral-100">
                    {(job.images?.[0]) ? (
                      <img
                        src={api.getImageUrl(job.images[0])}
                        alt=""
                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-neutral-300">
                        <Briefcase className="w-12 h-12" />
                      </div>
                    )}
                    <div className="absolute top-3 start-3">
                      {getStatusBadge(job.status)}
                    </div>
                  </div>

                  {/* Content Section */}
                  <div className="flex-1 p-6 md:p-8 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-4 mb-4">
                        <div>
                          <p className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] mb-1">
                            {tCategory(job.category || job.serviceCategory || CATEGORIES.find(c => c.id === job.category)?.name) || t('postJob.stepService')}
                          </p>
                          <AutoText
                            as="h2"
                            className="text-xl font-black text-text-primary truncate group-hover:text-primary transition-colors leading-tight"
                            text={job.title}
                          />
                        </div>
                        <div className="p-2 bg-neutral-50 rounded-xl group-hover:bg-primary-subtle transition-colors">
                          <ArrowUpRight className="w-5 h-5 text-text-tertiary group-hover:text-primary rtl:-scale-x-100" />
                        </div>
                      </div>

                      <AutoText
                        as="p"
                        className="text-text-secondary text-sm line-clamp-2 mb-8 leading-relaxed font-medium"
                        text={job.description}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-y-4 gap-x-8 pt-6 border-t border-neutral-100">
                      <div className="flex items-center gap-2 text-text-secondary">
                        <MapPin className="w-4 h-4 text-green-700" />
                        <span className="text-xs font-black uppercase tracking-tight">
                          {job.location?.area && <><AutoText text={job.location.area} />{t('jobPage.sep')}</>}
                          {job.location?.city ? tCity(job.location.city) : '—'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-text-secondary">
                        <Clock className="w-4 h-4 text-warning" />
                        <span className="text-xs font-black uppercase tracking-tight">{job.urgency ? tUrgency(job.urgency) : '—'}</span>
                      </div>
                      <div className="flex items-center gap-2 text-text-secondary">
                        <Tag className="w-4 h-4 text-primary" />
                        <span className="text-xs font-black uppercase tracking-tight">
                          {tBudget(job.budgetRange || BUDGET_RANGES.find(b => b.id === job.budget)?.range) || '—'}
                        </span>
                      </div>

                      <div className="ms-auto flex items-center gap-3">
                        <div className="flex items-center gap-2 px-4 py-1.5 bg-primary-subtle text-primary rounded-full border border-primary/10">
                          <MessageSquare className="w-4 h-4" />
                          <span className="text-xs font-black">{t('customerDashboard.offers', { count: job.totalBids || 0 })}</span>
                        </div>
                        {job.status === 'open' && (job.totalBids || 0) > 0 && (
                          <div className="text-[10px] font-black text-green-700 uppercase">
                            {t('myJobs.reviewOffers')}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </Card>
            </Link>
          ))
        ) : (
          <div className="text-center py-24 bg-white rounded-3xl border-2 border-dashed border-neutral-200 space-y-6">
            <div className="w-24 h-24 bg-neutral-50 rounded-full flex items-center justify-center mx-auto ring-8 ring-neutral-50/50">
              <Briefcase className="w-10 h-10 text-text-tertiary" />
            </div>
            <div>
              <h3 className="text-2xl font-black text-text-primary">{t('myJobs.none')}</h3>
              <p className="text-text-secondary mt-2 max-w-sm mx-auto font-medium">{t('myJobs.noneHint')}</p>
            </div>
            <Link href="/customer/post-job" className="inline-block">
              <Button variant="primary" size="lg" className="rounded-2xl px-12">
                {t('customerDashboard.postJob')}
              </Button>
            </Link>
          </div>
        )}
      </div>

      {/* Safety Notice */}
      <Card className="p-6 bg-primary-subtle border-primary/10 flex gap-6 items-center">
        <div className="p-4 bg-white rounded-2xl shadow-sm shrink-0">
          <AlertCircle className="w-8 h-8 text-primary" />
        </div>
        <div>
          <h4 className="font-black text-primary uppercase tracking-widest text-xs">{t('myJobs.safetyTitle')}</h4>
          <p className="text-sm text-text-secondary mt-1 font-medium leading-relaxed">{t('myJobs.safetyBody')}</p>
        </div>
      </Card>
    </div>
  );
}
