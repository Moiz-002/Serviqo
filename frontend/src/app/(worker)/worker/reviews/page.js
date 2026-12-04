'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Star } from 'lucide-react';
import * as api from '@/lib/api';
import BrandedSelect from '@/components/ui/BrandedSelect';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

const SORTS = {
  recent: (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0),
  highest: (a, b) => (b.rating || 0) - (a.rating || 0),
  lowest: (a, b) => (a.rating || 0) - (b.rating || 0),
};

function Stars({ rating, size = 'w-5 h-5' }) {
  return (
    <div className="flex items-center gap-0.5" dir="ltr" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((s) => (
        <Star key={s} className={`${size} ${s <= Math.round(rating) ? 'text-amber-400 fill-amber-400' : 'text-neutral-200'}`} />
      ))}
    </div>
  );
}

export default function WorkerReviewsPage() {
  const { t, tCategory, formatDate } = useLanguage();
  const [reviews, setReviews] = useState([]);
  const [sort, setSort] = useState('recent');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.getMyReviews()
      .then((data) => {
        if (!cancelled) setReviews(data.reviews || []);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message || t('workerReviews.loadFailed'));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => { cancelled = true; };
    // Runs once; t only supplies fallback error text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const avgRating = reviews.length ? reviews.reduce((sum, r) => sum + (r.rating || 0), 0) / reviews.length : 0;
  const distribution = useMemo(() => Object.fromEntries([1, 2, 3, 4, 5].map((rating) => [
    rating,
    reviews.length ? Math.round((reviews.filter((r) => r.rating === rating).length / reviews.length) * 100) : 0,
  ])), [reviews]);
  const sorted = useMemo(() => [...reviews].sort(SORTS[sort]), [reviews, sort]);

  if (isLoading) return <PageDataSkeleton />;

  return (
    <div className="max-w-5xl mx-auto">
      {loadError && (
        <InlineLoadError message={loadError} onRetry={() => window.location.reload()} className="mb-6" />
      )}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">{t('workerReviews.title')}</h1>
          <p className="text-neutral-500 mt-1">{t('workerReviews.subtitle')}</p>
        </div>
        {reviews.length > 1 && (
          <BrandedSelect
            aria-label={t('workerReviews.sort')}
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="bg-white px-4 py-2 rounded-xl border border-neutral-200 text-sm font-medium text-neutral-600"
          >
            <option value="recent">{t('workerReviews.sortRecent')}</option>
            <option value="highest">{t('workerReviews.sortHighest')}</option>
            <option value="lowest">{t('workerReviews.sortLowest')}</option>
          </BrandedSelect>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        <div className="lg:col-span-1 space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm text-center">
            <p className="text-sm font-bold text-neutral-500 uppercase tracking-wider">{t('workerReviews.overall')}</p>
            <h2 className="font-latin text-5xl font-black text-neutral-900 mt-2">{avgRating ? avgRating.toFixed(1) : '—'}</h2>
            <div className="flex justify-center mt-3"><Stars rating={avgRating} /></div>
            <p className="text-sm text-neutral-500 mt-4 font-medium">{t('workerProfile.basedOn', { count: reviews.length })}</p>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-neutral-900">{t('workerReviews.breakdown')}</h3>
            {[5, 4, 3, 2, 1].map((rating) => (
              <div key={rating} className="flex items-center gap-3">
                <span className="font-latin text-sm font-bold text-neutral-600 w-3">{rating}</span>
                <div className="flex-1 h-2 bg-neutral-100 rounded-full overflow-hidden">
                  <div className="h-full bg-amber-400 rounded-full" style={{ width: `${distribution[rating]}%` }} />
                </div>
                <span className="font-latin text-xs text-neutral-400 w-8 text-end">{distribution[rating]}%</span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-3 space-y-4">
          {sorted.length === 0 ? (
            <div className="bg-white p-12 rounded-2xl border border-neutral-200 text-center text-neutral-400">{t('workerProfile.noReviews')}</div>
          ) : sorted.map((review) => {
            const name = review.customer?.name || review.reviewer?.name || t('workerProfile.anonymous');
            const category = review.job?.category || review.job?.serviceCategory;
            return (
              <div key={review._id} className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm hover:border-green-200 transition-colors">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex gap-4">
                    <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center text-green-700 font-bold text-lg">
                      {name.charAt(0)}
                    </div>
                    <div>
                      <h4 className="font-bold text-neutral-900">{name}</h4>
                      <div className="flex items-center gap-2 mt-1">
                        <Stars rating={review.rating} size="w-3 h-3" />
                        <span className="sr-only">{t('workerReviews.stars', { count: review.rating })}</span>
                        <span className="text-xs text-neutral-400">•</span>
                        <span className="text-xs text-neutral-400 font-medium">{formatDate(review.createdAt)}</span>
                      </div>
                      {review.job?.title && (
                        <AutoText as="p" className="mt-1 text-xs text-neutral-500" text={review.job.title} />
                      )}
                    </div>
                  </div>
                  {category && (
                    <div className="px-3 py-1 bg-neutral-50 rounded-lg border border-neutral-100 shrink-0">
                      <span className="text-[10px] font-bold text-neutral-500 uppercase">{tCategory(category)}</span>
                    </div>
                  )}
                </div>
                {review.comment && (
                  <AutoText as="p" className="mt-4 text-neutral-700 leading-relaxed whitespace-pre-line" text={review.comment} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
