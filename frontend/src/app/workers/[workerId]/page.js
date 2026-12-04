'use client';

import { use, useState, useEffect } from 'react';
import Link from 'next/link';
import { MapPin, Star, Clock, Shield, MessageSquare, Share2, TrendingUp } from 'lucide-react';
import * as api from '@/lib/api';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function ReviewBars({ distribution }) {
  return (
    <div className="space-y-2">
      {[5, 4, 3, 2, 1].map((stars) => (
        <div key={stars} className="flex items-center gap-3">
          <span className="font-latin text-sm text-text-secondary w-12" dir="ltr">{stars}★</span>
          <div className="flex-1 h-2 bg-border rounded-full overflow-hidden">
            <div className="h-full bg-accent transition-all duration-700 ease-out" style={{ width: `${distribution[stars] || 0}%` }} />
          </div>
          <span className="font-latin text-xs text-text-tertiary w-8">{distribution[stars] || 0}%</span>
        </div>
      ))}
    </div>
  );
}

function PortfolioLightbox({ images }) {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const previous = () => setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
  const next = () => setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        {images.map((image, index) => (
          <button
            key={image.url}
            type="button"
            onClick={() => { setCurrentIndex(index); setIsOpen(true); }}
            className="relative aspect-square rounded-2xl overflow-hidden group cursor-pointer"
            aria-label={t('workerProfile.openPhoto', { n: index + 1 })}
          >
            <img src={image.url} alt="" className="h-full w-full object-cover group-hover:scale-110 transition-transform duration-300" />
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors" />
            {image.caption && (
              <AutoText as="span" text={image.caption} className="absolute inset-x-0 bottom-0 bg-black/50 p-2 text-start text-xs text-white line-clamp-2" />
            )}
          </button>
        ))}
      </div>

      {isOpen && (
        <div
          className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4"
          onClick={() => setIsOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setIsOpen(false);
            if (e.key === 'ArrowLeft') previous();
            if (e.key === 'ArrowRight') next();
          }}
          role="dialog"
          aria-modal="true"
          aria-label={t('workerProfile.photoViewer')}
        >
          <div className="relative max-w-3xl max-h-screen w-full h-full flex items-center justify-center">
            <img src={images[currentIndex].url} alt="" className="h-full w-full object-contain" />
            {images[currentIndex].caption && (
              <AutoText as="div" text={images[currentIndex].caption} className="absolute bottom-0 start-0 end-0 bg-black/60 text-white p-4 text-center text-sm" />
            )}
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); previous(); }}
                  className="absolute start-4 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/20 hover:bg-white/30 transition-colors text-white"
                  aria-label={t('workerProfile.previousPhoto')}
                >
                  <span className="rtl:rotate-180 inline-block">←</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); next(); }}
                  className="absolute end-4 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/20 hover:bg-white/30 transition-colors text-white"
                  aria-label={t('workerProfile.nextPhoto')}
                >
                  <span className="rtl:rotate-180 inline-block">→</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="absolute top-4 end-4 p-2 rounded-full bg-white/20 hover:bg-white/30 transition-colors text-white"
              aria-label={t('common.close')}
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function Stars({ rating }) {
  return (
    <div className="flex gap-0.5" dir="ltr">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`w-4 h-4 ${i <= Math.round(rating) ? 'fill-yellow-400 text-yellow-400' : 'text-gray-300'}`}
          strokeWidth={0}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

export default function WorkerProfilePage({ params }) {
  const { workerId } = use(params);
  const { t, tCategory, tCity, tSkill, tDay, tTime, tResponse, formatMoney, formatDate } = useLanguage();
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [shared, setShared] = useState(false);

  useEffect(() => {
    api.getWorkerPublicProfile(workerId)
      .then((result) => setData(result))
      .catch((error) => setProfileError(error.message || ''))
      .finally(() => setIsLoading(false));
  }, [workerId]);

  if (isLoading) {
    return <div className="mx-auto max-w-5xl px-4 py-20 text-center text-text-secondary" role="status">{t('common.loading')}</div>;
  }

  if (!data?.worker) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-20 text-center">
        <h1 className="text-xl font-bold text-text-primary">{t('workerProfile.unavailable')}</h1>
        <AutoText as="p" className="mt-2 text-sm text-text-secondary" text={profileError || t('workerProfile.notFound')} />
      </div>
    );
  }

  const w = data.worker;
  const reviews = data.reviews || [];
  const availability = Object.entries(w.availability || {}).filter(([, value]) => value?.available);
  const workingDays = availability.map(([day]) => day.charAt(0).toUpperCase() + day.slice(1, 3));
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
  const availableToday = Boolean(w.availability?.[today]?.available);
  const distribution = Object.fromEntries([1, 2, 3, 4, 5].map((rating) => [
    rating,
    reviews.length ? Math.round((reviews.filter((review) => review.rating === rating).length / reviews.length) * 100) : 0,
  ]));
  const portfolio = (w.portfolio || []).filter((item) => item.image).map((item) => ({
    url: item.image,
    caption: item.title || item.description || '',
  }));
  const rating = Number(w.rating || 0);
  const name = w.name || t('payments.worker');
  const firstName = (w.name || '').split(' ')[0] || name;
  const avatar = w.profilePicture || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=0e4b35&color=fff`;

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: name, url });
      else await navigator.clipboard.writeText(url);
      setShared(true);
    } catch {
      // The user closed the share sheet.
    }
  };

  return (
    <div className="min-h-screen bg-background py-8">
      <div className="max-w-5xl mx-auto px-4">
        <div className="bg-surface rounded-3xl shadow-md p-6 md:p-8 mb-8">
          <div className="grid md:grid-cols-[auto_1fr] gap-6 items-start">
            <div className="relative w-24 md:w-32 h-24 md:h-32 flex-shrink-0">
              <img src={avatar} alt={name} className="h-full w-full rounded-full object-cover border-4 border-accent" />
              {w.cnicVerified && (
                <div className="absolute bottom-0 end-0 w-6 h-6 md:w-7 md:h-7 bg-accent rounded-full border-2 border-surface flex items-center justify-center" title={t('workerProfile.verified')}>
                  <Shield className="w-3.5 h-3.5 md:w-4 md:h-4 text-white" strokeWidth={2} aria-hidden="true" />
                </div>
              )}
            </div>

            <div className="flex-1">
              <h1 className="text-2xl md:text-3xl font-bold text-text-primary">{name}</h1>
              <div className="flex flex-wrap items-center gap-3 mt-2">
                <div className="px-3 py-1 bg-primary-light text-primary rounded-full text-xs font-semibold">
                  {w.serviceCategory
                    ? t('workerProfile.categoryPro', { category: tCategory(w.serviceCategory) })
                    : t('workerProfile.servicePro')}
                </div>
                <div className="flex items-center gap-1 text-sm text-text-secondary">
                  <MapPin className="w-4 h-4 text-green-700" strokeWidth={2} aria-hidden="true" />
                  {w.city ? <AutoText text={tCity(w.city)} /> : t('workerProfile.noLocation')}
                </div>
              </div>

              <div className="flex items-center gap-2 mt-4">
                <Stars rating={rating} />
                <span className="font-latin font-bold text-text-primary">{rating.toFixed(1)}</span>
                <span className="text-sm text-text-secondary">({t('jobPage.reviewsCount', { count: Number(w.totalReviews || 0) })})</span>
              </div>

              <div className="flex flex-wrap gap-6 mt-4 text-sm">
                <div>
                  <p className="font-bold text-text-primary">{Number(w.completedJobs || 0)}</p>
                  <p className="text-text-tertiary text-xs">{t('workerProfile.jobsCompleted')}</p>
                </div>
                <div className="border-s border-border" />
                <div>
                  <p className="font-bold text-text-primary">{t('workerProfile.years', { count: Number(w.experience || 0) })}</p>
                  <p className="text-text-tertiary text-xs">{t('workerProfile.experience')}</p>
                </div>
                <div className="border-s border-border" />
                <div>
                  <p className="font-bold text-text-primary">{w.responseTime ? tResponse(w.responseTime) : '—'}</p>
                  <p className="text-text-tertiary text-xs">{t('workerProfile.responseTime')}</p>
                </div>
                {Number(w.hourlyRate) > 0 && (
                  <>
                    <div className="border-s border-border" />
                    <div>
                      <p className="font-bold text-text-primary">{formatMoney(w.hourlyRate)}</p>
                      <p className="text-text-tertiary text-xs">{t('workerProfile.hourlyRate')}</p>
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 mt-4">
                <div className={`w-2 h-2 rounded-full ${availableToday ? 'bg-success animate-pulse' : 'bg-text-tertiary'}`} />
                <span className="text-sm font-medium text-text-secondary">
                  {availableToday ? t('workerProfile.availableToday') : t('workerProfile.notToday')}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 mt-6 md:col-span-2">
              <Link
                href={`/customer/messages?participantId=${encodeURIComponent(w._id)}`}
                className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-primary text-white rounded-full font-medium hover:bg-primary-hover transition-colors"
              >
                {t('jobPage.messageWorker')}
                <MessageSquare className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={share}
                className="flex items-center justify-center gap-2 px-5 py-3 border border-border text-text-primary rounded-full hover:bg-surface transition-colors"
              >
                <Share2 className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                {shared ? t('workerProfile.linkShared') : t('workerProfile.share')}
              </button>
            </div>
          </div>
        </div>

        <section className="bg-surface rounded-3xl shadow-md p-8 mb-8">
          <h2 className="text-2xl font-bold text-text-primary mb-4">{t('workerProfile.about', { name: firstName })}</h2>
          <AutoText
            as="p"
            className="text-text-secondary leading-relaxed text-base whitespace-pre-line"
            text={w.bio || t('workerProfile.noBio')}
          />
        </section>

        <section className="bg-surface rounded-3xl shadow-md p-8 mb-8">
          <h2 className="text-2xl font-bold text-text-primary mb-4">{t('workerProfile.skills')}</h2>
          {w.serviceCategory && (
            <div className="mb-6">
              <div className="inline-block px-4 py-2 bg-primary-light text-primary rounded-full text-sm font-semibold">
                {tCategory(w.serviceCategory)}
              </div>
            </div>
          )}
          <p className="text-xs font-semibold uppercase text-text-secondary mb-3">{t('workerProfile.specificSkills')}</p>
          {(w.skills || []).length ? (
            <div className="flex flex-wrap gap-2">
              {w.skills.map((skill) => (
                <AutoText
                  key={skill}
                  as="div"
                  text={tSkill(skill)}
                  className="px-3 py-1.5 bg-surface border border-border text-text-primary rounded-full text-sm"
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-text-tertiary">{t('workerProfile.noSkills')}</p>
          )}
        </section>

        {portfolio.length > 0 && (
          <section className="bg-surface rounded-3xl shadow-md p-8 mb-8">
            <h2 className="text-2xl font-bold text-text-primary mb-6">{t('workerProfile.portfolio')}</h2>
            <PortfolioLightbox images={portfolio} />
          </section>
        )}

        <section className="bg-surface rounded-3xl shadow-md p-8 mb-8">
          <h2 className="text-2xl font-bold text-text-primary mb-6">{t('workerProfile.availability')}</h2>
          <div className="space-y-4">
            <div>
              <p className="text-xs font-semibold uppercase text-text-secondary mb-2">{t('workerProfile.workingDays')}</p>
              <div className="flex flex-wrap gap-2">
                {DAYS.map((day) => (
                  <div
                    key={day}
                    className={`px-3 py-1 rounded-full text-sm font-medium ${
                      workingDays.includes(day)
                        ? 'bg-accent-light text-green-700 border border-accent'
                        : 'bg-surface text-text-disabled border border-border line-through'
                    }`}
                  >
                    {tDay(day)}
                  </div>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <Clock className="w-5 h-5 text-green-700" strokeWidth={2} aria-hidden="true" />
              <div>
                <span className="font-semibold text-text-primary">
                  {availability.length
                    ? `${tTime(availability[0][1].from)} – ${tTime(availability[0][1].to)}`
                    : t('workerProfile.noAvailability')}
                </span>
                <p className="text-xs text-text-tertiary">{t('workerProfile.standardHours')}</p>
              </div>
            </div>
            {w.responseTime && (
              <div className="flex items-center gap-3 text-sm">
                <TrendingUp className="w-5 h-5 text-green-700" strokeWidth={2} aria-hidden="true" />
                <span className="text-text-secondary">{t('workerProfile.respondsWithin', { time: tResponse(w.responseTime) })}</span>
              </div>
            )}
          </div>
        </section>

        <section className="bg-surface rounded-3xl shadow-md p-8">
          <div className="mb-8">
            <h2 className="text-2xl font-bold text-text-primary mb-6">{t('workerProfile.reviews')}</h2>
            <div className="flex flex-col md:flex-row gap-8">
              <div className="md:w-48">
                <div className="flex items-baseline gap-3 mb-6">
                  <span className="font-latin text-4xl font-bold text-text-primary">{rating.toFixed(1)}</span>
                  <Stars rating={rating} />
                </div>
                <p className="text-sm text-text-secondary">{t('workerProfile.basedOn', { count: reviews.length })}</p>
              </div>
              <div className="flex-1">
                <ReviewBars distribution={distribution} />
              </div>
            </div>
          </div>

          {reviews.length === 0 ? (
            <p className="text-sm text-text-tertiary">{t('workerProfile.noReviews')}</p>
          ) : (
            <div className="space-y-4">
              {reviews.map((review) => (
                <div key={review._id} className="border border-border rounded-2xl p-6">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={review.customer?.profilePicture || `https://ui-avatars.com/api/?name=${encodeURIComponent(review.customer?.name || 'C')}&background=0e4b35&color=fff`}
                        alt=""
                        className="w-10 h-10 rounded-full object-cover"
                      />
                      <div>
                        <p className="font-semibold text-text-primary">{review.customer?.name || t('workerProfile.anonymous')}</p>
                        <p className="text-xs text-text-tertiary">{t('payments.customer')}</p>
                      </div>
                    </div>
                    <span className="text-xs text-text-tertiary">{formatDate(review.createdAt)}</span>
                  </div>
                  <div className="mb-3"><Stars rating={review.rating} /></div>
                  {review.comment && (
                    <AutoText as="p" className="text-sm text-text-secondary whitespace-pre-line" text={review.comment} />
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
