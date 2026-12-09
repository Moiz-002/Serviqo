'use client';

import React, { useState, useEffect, use } from 'react';
import {
  ArrowLeft,
  MapPin,
  Clock,
  Tag,
  Star,
  CheckCircle2,
  XCircle,
  Briefcase,
  Calendar,
  User,
  MessageSquare,
  AlertCircle,
  ChevronRight,
  Trash2,
  Send,
  UserRoundCheck,
  ThumbsUp,
  ThumbsDown,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as api from '@/lib/api';
import { getRealtimeSocket } from '@/lib/realtime';
import { useToast } from '@/components/ui/ToastProvider';
import { PageDataSkeleton } from '@/components/ui/LoadingStates';
import PricingGuidance, { BidGuidanceBadge } from '@/components/pricing/PricingGuidance';
import PaymentPanel from '@/components/payments/PaymentPanel';
import JobProgress from '@/components/jobs/JobProgress';
import DisputeButton from '@/components/disputes/DisputeButton';
import EditJobButton from '@/components/jobs/EditJobButton';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

const STATUS_CONFIG = {
  open: { label: 'jobPage.statusOpen', color: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  active: { label: 'status.active', color: 'bg-green-100 text-green-700 border-green-200' },
  completed: { label: 'status.completed', color: 'bg-neutral-100 text-neutral-600 border-neutral-200' },
  cancelled: { label: 'status.cancelled', color: 'bg-red-100 text-red-700 border-red-200' },
};

function BidCard({ bid, jobId, jobStatus, acceptedBidId, pricingEstimate, onAccept, onReject, isActing }) {
  const { t, tCategory, tCity, formatMoney } = useLanguage();
  const isAccepted = acceptedBidId && bid._id === acceptedBidId;
  const isRejected = bid.status === 'rejected';
  const isPending = bid.status === 'pending';
  const canAct = jobStatus === 'open' && isPending && !isActing;

  return (
    <div className={`p-6 rounded-2xl border transition-all ${
      isAccepted ? 'bg-emerald-50 border-emerald-200 shadow-sm' :
      isRejected ? 'bg-neutral-50 border-neutral-200 opacity-60' :
      'bg-white border-neutral-200 hover:border-green-200 hover:shadow-sm'
    }`}>
      <div className="flex items-start gap-4">
        <img
          src={bid.worker?.profilePicture || `https://ui-avatars.com/api/?name=${encodeURIComponent(bid.worker?.name || 'W')}&background=1E3A8A&color=fff`}
          alt={bid.worker?.name}
          className="w-12 h-12 rounded-full object-cover border-2 border-neutral-100 shrink-0"
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h4 className="font-bold text-neutral-900">{bid.worker?.name || t('payments.worker')}</h4>
              <p className="text-xs text-neutral-500 mt-0.5">{bid.worker?.serviceCategory ? tCategory(bid.worker.serviceCategory) : tCity(bid.worker?.city || '')}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isAccepted && (
                <span className="flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-100 px-2 py-1 rounded-full">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {t('jobPage.hired')}
                </span>
              )}
              {isRejected && (
                <span className="text-xs font-bold text-neutral-400 bg-neutral-100 px-2 py-1 rounded-full">{t('jobPage.declined')}</span>
              )}
              {isPending && !isAccepted && (
                <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-1 rounded-full">{t('status.pending')}</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 mt-3">
            <div className="flex items-center gap-1.5">
              <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
              <span className="text-sm font-bold text-neutral-700">{bid.worker?.rating?.toFixed(1) || '—'}</span>
              <span className="text-xs text-neutral-400">({t('jobPage.jobsCount', { count: bid.worker?.completedJobs || 0 })})</span>
            </div>
            {bid.estimatedDays && (
              <div className="flex items-center gap-1.5 text-xs text-neutral-500">
                <Calendar className="w-3.5 h-3.5" />
                {t(bid.estimatedDays === 1 ? 'jobPage.oneDay' : 'jobPage.days', { count: bid.estimatedDays })}
              </div>
            )}
            <div className="text-lg font-bold text-green-700">
              {formatMoney(bid.amount)}
            </div>
            <BidGuidanceBadge amount={bid.amount} estimate={pricingEstimate} />
          </div>

          {bid.proposal && (
            <AutoText as="p" className="mt-3 text-sm text-neutral-600 leading-relaxed border-t border-neutral-100 pt-3 whitespace-pre-line" text={bid.proposal} />
          )}

          {canAct && (
            <div className="flex gap-3 mt-4 pt-4 border-t border-neutral-100">
              <button
                onClick={() => onAccept(bid._id)}
                disabled={isActing}
                className="flex items-center gap-2 px-5 py-2 bg-primary text-white rounded-xl text-sm font-bold hover:bg-green-800 disabled:bg-green-300 transition-all shadow-sm shadow-green-800/20"
              >
                <CheckCircle2 className="w-4 h-4" />
                {t('jobPage.acceptHire')}
              </button>
              <button
                onClick={() => onReject(bid._id)}
                disabled={isActing}
                className="flex items-center gap-2 px-5 py-2 bg-white border border-neutral-200 text-neutral-600 rounded-xl text-sm font-bold hover:bg-red-50 hover:border-red-200 hover:text-red-600 disabled:opacity-50 transition-all"
              >
                <XCircle className="w-4 h-4" />
                {t('jobPage.decline')}
              </button>
              <Link
                href={`/customer/messages?participantId=${encodeURIComponent(bid.worker?._id || '')}&jobId=${encodeURIComponent(jobId)}`}
                className="flex items-center gap-2 px-4 py-2 bg-neutral-50 border border-neutral-200 text-neutral-600 rounded-xl text-sm font-bold hover:bg-neutral-100 transition-all"
              >
                <MessageSquare className="w-4 h-4" />
                {t('jobPage.message')}
              </Link>
            </div>
          )}

          {isAccepted && (
            <div className="flex gap-3 mt-4 pt-4 border-t border-emerald-100">
              <Link
                href={`/customer/messages?participantId=${encodeURIComponent(bid.worker?._id || '')}&jobId=${encodeURIComponent(jobId)}`}
                className="flex items-center gap-2 px-5 py-2 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700 transition-all"
              >
                <MessageSquare className="w-4 h-4" />
                {t('jobPage.chatWorker')}
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function JobDetailPage({ params }) {
  const { id } = use(params);
  const router = useRouter();
  const [job, setJob] = useState(null);
  const [bids, setBids] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isActing, setIsActing] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [isManaging, setIsManaging] = useState(false);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [recommendationData, setRecommendationData] = useState(null);
  const [recommendationStatus, setRecommendationStatus] = useState('idle');
  const [recommendationError, setRecommendationError] = useState('');
  const [recommendationRetry, setRecommendationRetry] = useState(0);
  const [recommendationConsentJobId, setRecommendationConsentJobId] = useState('');
  const [feedbackSavingWorker, setFeedbackSavingWorker] = useState('');
  const [invitingWorker, setInvitingWorker] = useState('');
  const [submittedRecommendationFeedback, setSubmittedRecommendationFeedback] = useState({});
  const [pricingFeedback, setPricingFeedback] = useState(null);
  const [pricingFeedbackSaving, setPricingFeedbackSaving] = useState(false);
  const [disputes, setDisputes] = useState([]);
  const { push: showToast } = useToast();
  const { t, tCategory, tCity, tUrgency, tBudget, tSkill, formatMoney } = useLanguage();
  const recommendationJobStatus = job?.status;
  const recommendationViewStatus = recommendationConsentJobId === id ? recommendationStatus : 'idle';

  useEffect(() => {
    const load = async () => {
      try {
        const [jobData, bidsData] = await Promise.all([
          api.getJobById(id),
          api.getJobBids(id),
        ]);
        const loadedJob = jobData.job || jobData;
        setJob(loadedJob);
        setBids(bidsData.bids || []);
        if (loadedJob?.assignedWorker) {
          api.getMyDisputes()
            .then((data) => setDisputes(data.disputes || []))
            .catch(() => {});
        }
        if (loadedJob?.pricingEstimate?.max > 0) {
          api.getPricingFeedback(id)
            .then((data) => setPricingFeedback(data.rating || null))
            .catch(() => {});
        }
      } catch (err) {
        setError(err.message || t('jobPage.loadError'));
      } finally {
        setIsLoading(false);
      }
    };
    load();
    // t only supplies fallback error text; a language switch must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (recommendationJobStatus !== 'open' || recommendationConsentJobId !== id) return undefined;
    let isCurrent = true;
    api.getJobRecommendations(id)
      .then((data) => {
        if (!isCurrent) return;
        setRecommendationData(data);
        setRecommendationStatus('ready');
      })
      .catch((err) => {
        if (!isCurrent) return;
        setRecommendationError(err.message || t('jobPage.recLoadError'));
        setRecommendationStatus('error');
      });
    return () => {
      isCurrent = false;
    };
    // t only supplies fallback error text; a language switch must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, recommendationJobStatus, recommendationConsentJobId, recommendationRetry]);

  useEffect(() => {
    const socket = getRealtimeSocket();
    socket.emit('job:join', id);
    const onBidCreated = ({ jobId, bid: incomingBid, totalBids }) => {
      if (String(jobId) !== String(id)) return;
      setBids((current) => (
        current.some((bid) => bid._id === incomingBid._id) ? current : [incomingBid, ...current]
      ));
      setJob((current) => current ? { ...current, totalBids } : current);
    };
    const onJobStatus = ({ jobId, status }) => {
      if (String(jobId) === String(id)) setJob((current) => current ? { ...current, status } : current);
    };
    socket.on('bid:created', onBidCreated);
    socket.on('job:status', onJobStatus);
    return () => {
      socket.off('bid:created', onBidCreated);
      socket.off('job:status', onJobStatus);
    };
  }, [id]);

  const handleAccept = async (bidId) => {
    setIsActing(true);
    setActionMessage('');
    try {
      await api.acceptBid(bidId);
      showToast(t('toasts.offerAccepted'), 'success');
      const [jobData, bidsData] = await Promise.all([
        api.getJobById(id),
        api.getJobBids(id),
      ]);
      setJob(jobData.job || jobData);
      setBids(bidsData.bids || []);
    } catch (err) {
      setActionMessage({ ok: false, text: err.message || t('jobPage.acceptFailed') });
    } finally {
      setIsActing(false);
    }
  };

  const handleReject = async (bidId) => {
    setIsActing(true);
    setActionMessage('');
    try {
      await api.rejectBid(bidId);
      showToast(t('toasts.offerDeclined'), 'info');
      const bidsData = await api.getJobBids(id);
      setBids(bidsData.bids || []);
    } catch (err) {
      setActionMessage({ ok: false, text: err.message || t('jobPage.declineFailed') });
    } finally {
      setIsActing(false);
    }
  };

  const handlePricingFeedback = async (rating) => {
    setPricingFeedbackSaving(true);
    try {
      await api.submitPricingFeedback(id, rating);
      setPricingFeedback(rating);
      showToast(t('toasts.feedbackThanks'), 'success');
    } catch (err) {
      showToast(err.message || t('jobPage.pricingFeedbackFailed'), 'error');
    } finally {
      setPricingFeedbackSaving(false);
    }
  };

  const handleRecommendationFeedback = async (workerId, helpful) => {
    setFeedbackSavingWorker(workerId);
    try {
      await api.submitRecommendationFeedback(id, { workerId, helpful });
      setSubmittedRecommendationFeedback((current) => ({ ...current, [workerId]: helpful }));
      showToast(t('jobPage.recFeedbackSaved'), 'success');
    } catch (err) {
      showToast(err.message || t('jobPage.recFeedbackFailed'), 'error');
    } finally {
      setFeedbackSavingWorker('');
    }
  };

  const handleInviteRecommendedWorker = async (workerId) => {
    if (invitingWorker) return;
    setInvitingWorker(workerId);
    try {
      await api.inviteRecommendedWorker(id, { workerId });
      setRecommendationData((current) => current ? {
        ...current,
        recommendations: current.recommendations.map((item) => (
          String(item.worker._id) === workerId ? { ...item, invited: true } : item
        )),
      } : current);
      showToast(t('jobPage.inviteSent'), 'success');
    } catch (err) {
      showToast(err.message || t('jobPage.inviteFailed'), 'error');
    } finally {
      setInvitingWorker('');
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(t('jobPage.deleteConfirm'))) return;
    setIsManaging(true);
    setActionMessage('');
    try {
      await api.deleteJob(id);
      showToast(t('toasts.jobDeleted'), 'success');
      router.push('/customer/my-jobs');
    } catch (err) {
      setActionMessage({ ok: false, text: err.message || t('jobPage.deleteFailed') });
      setIsManaging(false);
    }
  };

  const handleComplete = async () => {
    setIsManaging(true);
    setActionMessage('');
    try {
      const data = await api.completeJob(id);
      setJob(data.job || data);
      showToast(t('toasts.jobCompleted'), 'success');
    } catch (err) {
      setActionMessage({ ok: false, text: err.message || t('jobPage.completeFailed') });
    } finally {
      setIsManaging(false);
    }
  };

  const handleReviewSubmit = async (event) => {
    event.preventDefault();
    if (!reviewRating) {
      showToast(t('jobPage.chooseRating'), 'error');
      return;
    }
    if (reviewComment.trim().length > 2000) {
      showToast(t('jobPage.reviewTooLong'), 'error');
      return;
    }
    setIsReviewing(true);
    try {
      const data = await api.postReview({
        jobId: id,
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      setJob((current) => current ? { ...current, review: data.review } : current);
      setReviewSubmitted(true);
      showToast(t('jobPage.reviewSaved'), 'success');
    } catch (err) {
      showToast(err.message || t('jobPage.reviewFailed'), 'error');
    } finally {
      setIsReviewing(false);
    }
  };

  if (isLoading) {
    return <PageDataSkeleton label={t('common.loading')} rows={4} />;
  }

  if (error || !job) {
    return (
      <div className="max-w-4xl mx-auto py-20 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-red-400 mx-auto" />
        <AutoText as="p" className="text-neutral-600" text={error || t('jobPage.notFound')} />
        <Link href="/customer/my-jobs" className="inline-flex items-center gap-2 text-sm font-bold text-green-800 hover:underline">
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" /> {t('jobPage.backToJobs')}
        </Link>
      </div>
    );
  }

  const statusCfg = STATUS_CONFIG[job.status] || STATUS_CONFIG.open;
  const pendingBids = bids.filter((b) => b.status === 'pending');
  const acceptedBidId = job.acceptedBid?._id || job.acceptedBid;

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Back */}
      <Link href="/customer/my-jobs" className="inline-flex items-center gap-2 text-sm font-bold text-neutral-500 hover:text-neutral-800 transition-colors">
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" /> {t('jobPage.backToJobs')}
      </Link>

      {/* Job Header */}
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-sm overflow-hidden">
        {job.images?.[0] && (
          <div className="h-48 w-full overflow-hidden">
            <img src={api.getImageUrl(job.images[0])} alt="" className="w-full h-full object-cover" />
          </div>
        )}
        <div className="p-6 md:p-8">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-neutral-400 uppercase tracking-widest mb-1">{tCategory(job.category)}</p>
              <AutoText as="h1" className="text-2xl font-bold text-neutral-900" text={job.title} />
            </div>
            <span className={`shrink-0 text-xs font-bold px-3 py-1.5 rounded-full border ${statusCfg.color}`}>
              {t(statusCfg.label)}
            </span>
          </div>

          <div className="flex flex-wrap gap-3 mt-6 pt-6 border-t border-neutral-100">
            {job.status === 'open' && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={isManaging}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-red-200 text-red-600 font-bold text-sm hover:bg-red-50 disabled:opacity-50 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                {t('jobPage.deleteRequest')}
              </button>
            )}
            {job.status === 'open' && (
              <EditJobButton
                job={job}
                onSaved={(saved) => {
                  // Keep populated references; the update returns raw IDs.
                  setJob((current) => ({ ...current, ...saved, customer: current.customer, assignedWorker: current.assignedWorker, acceptedBid: current.acceptedBid }));
                  showToast(t('jobEdit.saved'), 'success');
                }}
              />
            )}
            {job.assignedWorker && ['active', 'completed'].includes(job.status) && (
              <DisputeButton
                jobId={id}
                disputes={disputes}
                onCreated={(dispute) => setDisputes((current) => [dispute, ...current])}
              />
            )}
            {job.status === 'active' && (
              <button
                type="button"
                onClick={handleComplete}
                disabled={isManaging}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white font-bold text-sm hover:bg-primary-hover disabled:opacity-50 transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                {t('jobPage.markComplete')}
              </button>
            )}
          </div>

          <AutoText as="p" className="mt-4 text-neutral-600 leading-relaxed whitespace-pre-line" text={job.description} />

          {job.status === 'completed' && job.assignedWorker && !reviewSubmitted && (
            <form onSubmit={handleReviewSubmit} className="mt-8 rounded-2xl border border-primary/15 bg-primary-subtle/40 p-5 md:p-6">
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-bold text-text-primary">{t('jobPage.experienceTitle')}</h2>
                <p className="text-sm font-medium text-text-secondary">
                  {t('jobPage.experienceBody', { name: job.assignedWorker.name || t('payments.worker') })}
                </p>
              </div>
              <fieldset className="mt-5">
                <legend className="text-sm font-bold text-text-primary">{t('jobPage.yourRating')}</legend>
                <div className="mt-2 flex items-center gap-1" role="radiogroup" aria-label={t('jobPage.yourRating')}>
                  {[1, 2, 3, 4, 5].map((rating) => (
                    <button
                      key={rating}
                      type="button"
                      role="radio"
                      aria-checked={reviewRating === rating}
                      aria-label={t('jobPage.stars', { count: rating })}
                      onClick={() => setReviewRating(rating)}
                      className="rounded-lg p-1 transition-transform hover:scale-110 focus:outline-none focus:ring-4 focus:ring-primary/15"
                    >
                      <Star className={`h-8 w-8 ${rating <= reviewRating ? 'fill-warning text-warning' : 'text-neutral-300'}`} />
                    </button>
                  ))}
                </div>
              </fieldset>
              <label htmlFor="job-review" className="mt-5 block text-sm font-bold text-text-primary">
                {t('jobPage.review')} <span className="font-medium text-text-tertiary">({t('jobPage.optional')})</span>
              </label>
              <textarea
                id="job-review"
                value={reviewComment}
                onChange={(event) => setReviewComment(event.target.value)}
                maxLength={2000}
                rows={4}
                placeholder={t('jobPage.reviewPlaceholder')}
                className="mt-2 w-full resize-y rounded-xl border border-border bg-white px-4 py-3 text-sm font-medium text-text-primary outline-none transition-all focus:border-primary focus:ring-4 focus:ring-primary/10"
              />
              <div className="mt-3 flex items-center justify-between gap-4">
                <span className="text-xs font-medium text-text-tertiary">{reviewComment.length}/2000</span>
                <button
                  type="submit"
                  disabled={isReviewing || !reviewRating}
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {isReviewing ? t('jobEdit.saving') : t('jobPage.submitReview')}
                </button>
              </div>
            </form>
          )}

          {job.status === 'completed' && (reviewSubmitted || job.review) && (
            <div className="mt-8 rounded-2xl border border-success/20 bg-success-light p-5">
              <h2 className="text-lg font-bold text-text-primary">{t('jobPage.reviewSubmitted')}</h2>
              <div className="mt-2 flex items-center gap-1" aria-label={t('jobPage.outOfFive', { count: job.review?.rating || reviewRating })}>
                {[1, 2, 3, 4, 5].map((rating) => (
                  <Star key={rating} className={`h-5 w-5 ${rating <= (job.review?.rating || reviewRating) ? 'fill-warning text-warning' : 'text-neutral-300'}`} />
                ))}
              </div>
              {(job.review?.comment || reviewComment) && (
                <p className="mt-2 text-sm font-medium italic text-text-secondary">
                  &quot;<AutoText text={job.review?.comment || reviewComment} />&quot;
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mt-6 pt-6 border-t border-neutral-100">
            <div className="flex items-center gap-2 text-sm text-neutral-600">
              <MapPin className="w-4 h-4 text-neutral-400 shrink-0" />
              <span className="font-medium">
                {job.location?.area ? <><AutoText text={job.location.area} />{t('jobPage.sep')}</> : ''}{tCity(job.location?.city)}
              </span>
            </div>
            <div className="flex items-center gap-2 text-sm text-neutral-600">
              <Tag className="w-4 h-4 text-neutral-400 shrink-0" />
              <span className="font-medium">{tBudget(job.budgetRange)}</span>
            </div>
            <div className="flex items-center gap-2 text-sm text-neutral-600">
              <Clock className="w-4 h-4 text-neutral-400 shrink-0" />
              <span className="font-medium capitalize">{tUrgency(job.urgency)}</span>
            </div>
          </div>
          {job.pricingEstimate?.max > 0 && (
            <PricingGuidance
              className="mt-6"
              title={t('jobPage.priceGuidanceTitle')}
              estimate={job.pricingEstimate}
              collapsibleDrivers
              feedback={pricingFeedback}
              onFeedback={bids.length > 0 ? handlePricingFeedback : undefined}
              feedbackPending={pricingFeedbackSaving}
            />
          )}

          {job.images?.length > 1 && (
            <div className="flex gap-2 mt-4 overflow-x-auto pb-1">
              {job.images.map((img, i) => (
                <img key={i} src={api.getImageUrl(img)} alt={t('jobPage.photoN', { n: i + 1 })} className="w-20 h-20 rounded-xl object-cover shrink-0 border border-neutral-200" />
              ))}
            </div>
          )}
        </div>
      </div>

      <JobProgress jobId={id} job={job} mode="customer" />

      <PaymentPanel
        jobId={id}
        jobStatus={job.status}
        onPaid={() => {
          setJob((current) => (current ? { ...current, paymentStatus: 'paid' } : current));
          showToast(t('payments.success'), 'success');
        }}
      />

      {job.status === 'open' && (
        <section className="overflow-hidden rounded-2xl border border-green-100 bg-white shadow-sm" aria-labelledby="worker-recommendations-heading">
          <div className="flex flex-col gap-4 border-b border-green-100 bg-green-50 p-5 sm:p-7 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <div className="rounded-xl bg-green-800 p-3 text-white">
                <UserRoundCheck className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-green-700">
                  {t('jobPage.recEyebrow')}
                </p>
                <h2 id="worker-recommendations-heading" className="mt-1 text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl">
                  {t('jobPage.recTitle')}
                </h2>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-neutral-600">
                  {t('jobPage.recSubtitle')}
                </p>
              </div>
            </div>
            {recommendationViewStatus === 'ready' && (
              <div className="flex flex-wrap items-center gap-2 md:justify-end">
                <span className="rounded-full border border-neutral-200 bg-white/90 px-3 py-1.5 text-xs font-bold text-neutral-600">
                  {t('jobPage.matches', { count: recommendationData?.recommendations?.length || 0 })}
                </span>
                {recommendationData?.analysisMode === 'gemini_hybrid' && (
                  <span className="rounded-full border border-green-100 bg-white px-3 py-1.5 text-xs font-bold text-green-700">
                    {t('jobPage.aiMatching')}
                  </span>
                )}
                {recommendationData?.analysisMode === 'keyword_fallback' && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">
                    {t('jobPage.basicMatching')}
                  </span>
                )}
              </div>
            )}
          </div>

          {recommendationViewStatus === 'loading' && (
            <div className="p-5 sm:p-7" role="status" aria-label={t('jobPage.findingTitle')}>
              <div className="flex items-start gap-4 rounded-2xl border border-green-100 bg-green-50/60 p-4 sm:p-5">
                <span className="mt-0.5 h-6 w-6 shrink-0 animate-spin rounded-full border-[3px] border-green-200 border-t-green-700" />
                <div>
                  <p className="font-bold text-neutral-900">{t('jobPage.findingTitle')}</p>
                  <p className="mt-1 text-sm leading-relaxed text-neutral-600">
                    {t('jobPage.findingBody')}
                  </p>
                </div>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {[0, 1].map((item) => (
                  <div key={item} className="animate-pulse rounded-2xl border border-neutral-100 p-4">
                    <div className="flex items-center gap-3">
                      <div className="h-12 w-12 rounded-full bg-neutral-100" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-2/3 rounded bg-neutral-100" />
                        <div className="h-2.5 w-1/2 rounded bg-neutral-100" />
                      </div>
                    </div>
                    <div className="mt-4 h-2 rounded-full bg-neutral-100" />
                    <div className="mt-4 h-3 w-full rounded bg-neutral-100" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {recommendationViewStatus === 'idle' && (
            <div className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <div className="flex flex-wrap gap-2">
                  {['jobPage.chipVerified', 'jobPage.chipSkills', 'jobPage.chipRatings'].map((label) => (
                    <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-600">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      {t(label)}
                    </span>
                  ))}
                </div>
                <p className="mt-4 max-w-3xl text-sm leading-relaxed text-neutral-600">
                  {t('jobPage.privacyNote')}
                </p>
                <p className="mt-2 text-xs font-medium text-neutral-500">
                  {t('jobPage.scoreNote')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRecommendationData(null);
                  setRecommendationError('');
                  setRecommendationStatus('loading');
                  setRecommendationConsentJobId(id);
                }}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl !bg-primary px-6 py-3 text-sm font-bold text-white shadow-md shadow-primary/20 transition hover:bg-green-700 focus:outline-none focus:ring-4 focus:ring-green-200"
              >
                <UserRoundCheck className="h-4 w-4" aria-hidden="true" />
                {t('jobPage.findWorkers')}
                <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              </button>
            </div>
          )}

          {recommendationViewStatus === 'error' && (
            <div className="flex flex-col gap-4 p-5 sm:p-7 sm:flex-row sm:items-center sm:justify-between" role="alert">
              <div>
                <p className="font-bold text-neutral-900">{t('jobPage.recLoadError')}</p>
                <AutoText as="p" className="mt-1 text-sm text-neutral-600" text={recommendationError} />
              </div>
              <button
                type="button"
                onClick={() => {
                  setRecommendationError('');
                  setRecommendationStatus('loading');
                  setRecommendationRetry((attempt) => attempt + 1);
                }}
                className="inline-flex w-fit shrink-0 items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm font-bold text-neutral-700 transition hover:bg-neutral-50"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {t('common.retry')}
              </button>
            </div>
          )}

          {recommendationViewStatus === 'ready' && (
            recommendationData?.recommendations?.length ? (
              <div className="p-4 sm:p-6">
                <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h3 className="text-base font-extrabold text-neutral-900">{t('jobPage.bestMatches')}</h3>
                    <p className="mt-1 text-xs text-neutral-500">{t('jobPage.rankedBy')}</p>
                  </div>
                  <span className="text-xs font-semibold text-neutral-500">{t('jobPage.topVerified', { count: recommendationData.recommendations.length })}</span>
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                {recommendationData.recommendations.map(({ worker, score, reasons, feedback, invited }, index) => {
                  const workerId = String(worker._id);
                  const submittedFeedback = submittedRecommendationFeedback[workerId];
                  return (
                    <article key={workerId} className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm transition hover:border-green-200 hover:shadow-md sm:p-5">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                        <img
                          src={worker.profilePicture || `https://ui-avatars.com/api/?name=${encodeURIComponent(worker.name || 'W')}&background=1E3A8A&color=fff`}
                          alt=""
                          className="h-14 w-14 rounded-full border border-neutral-200 object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <span className="mb-1 inline-flex rounded-full bg-green-50 px-2.5 py-1 text-xs font-extrabold uppercase tracking-wide text-green-700">
                                {t('jobPage.matchN', { n: index + 1 })}
                              </span>
                              <Link href={`/workers/${workerId}`} className="font-bold text-neutral-900 hover:text-green-700 hover:underline">
                                {worker.name}
                              </Link>
                              <p className="mt-1 text-sm text-neutral-500">
                                {[tCategory(worker.serviceCategory), tCity(worker.city)].filter(Boolean).join(' · ')}
                              </p>
                            </div>
                            <div className="rounded-xl bg-green-50 px-3 py-2 text-start sm:text-end">
                              <span className="text-xl font-bold text-green-700">{Math.round(score)}%</span>
                              <p className="text-xs font-bold uppercase tracking-wide text-green-800">{t('jobPage.fitScore')}</p>
                            </div>
                          </div>

                          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-label={t('jobPage.matchScoreAria', { score: Math.round(score) })}>
                            <div className="h-full rounded-full bg-green-800" style={{ width: `${Math.max(0, Math.min(100, score))}%` }} />
                          </div>

                          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-neutral-600">
                            <span className="inline-flex items-center gap-1">
                              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                              {Number(worker.rating || 0).toFixed(1)} ({t('jobPage.reviewsCount', { count: worker.totalReviews || 0 })})
                            </span>
                            <span>{t('jobPage.yearsExperience', { count: worker.experience || 0 })}</span>
                            <span>{t('jobPage.completedJobs', { count: worker.completedJobs || 0 })}</span>
                            {worker.hourlyRate > 0 && <span>{t('jobPage.perHour', { amount: formatMoney(worker.hourlyRate) })}</span>}
                          </div>

                          {Array.isArray(worker.skills) && worker.skills.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {worker.skills.slice(0, 5).map((skill) => (
                                <span key={skill} className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-600">
                                  {tSkill(skill)}
                                </span>
                              ))}
                            </div>
                          )}

                          {Array.isArray(reasons) && reasons.length > 0 && (
                            <ul className="mt-3 space-y-1 text-sm text-neutral-600">
                              {reasons.map((reason) => <li key={reason}>• <AutoText text={reason} /></li>)}
                            </ul>
                          )}

                          <div className="mt-4 flex flex-wrap items-center gap-2">
                            <Link
                              href={`/workers/${workerId}`}
                              className="rounded-xl bg-green-800 px-4 py-2 text-sm font-bold text-white transition hover:bg-green-700"
                            >
                              {t('jobPage.viewProfile')}
                            </Link>
                            <Link
                              href={`/customer/messages?participantId=${encodeURIComponent(workerId)}&jobId=${encodeURIComponent(id)}`}
                              className="inline-flex items-center gap-2 rounded-xl border border-green-200 px-4 py-2 text-sm font-bold text-green-700 transition hover:bg-green-50"
                            >
                              <MessageSquare className="h-4 w-4" aria-hidden="true" />
                              {t('jobPage.messageWorker')}
                            </Link>
                            <button
                              type="button"
                              onClick={() => handleInviteRecommendedWorker(workerId)}
                              disabled={Boolean(invitingWorker) || invited || job.status !== 'open'}
                              className="rounded-xl border border-emerald-200 px-4 py-2 text-sm font-bold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {invited ? t('jobPage.invited') : invitingWorker === workerId ? t('jobPage.inviting') : t('jobPage.invite')}
                            </button>
                            <span className="ms-1 text-xs text-neutral-500">{t('jobPage.recUseful')}</span>
                            <button
                              type="button"
                              aria-label={t('jobPage.markHelpful', { name: worker.name })}
                              aria-pressed={submittedFeedback === true}
                              disabled={feedbackSavingWorker === workerId}
                              onClick={() => handleRecommendationFeedback(workerId, true)}
                              className={`rounded-lg p-2 transition disabled:opacity-50 ${submittedFeedback === true ? 'bg-emerald-50 text-emerald-700' : 'text-neutral-500 hover:bg-neutral-100'}`}
                            >
                              <ThumbsUp className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={t('jobPage.markNotHelpful', { name: worker.name })}
                              aria-pressed={submittedFeedback === false}
                              disabled={feedbackSavingWorker === workerId}
                              onClick={() => handleRecommendationFeedback(workerId, false)}
                              className={`rounded-lg p-2 transition disabled:opacity-50 ${submittedFeedback === false ? 'bg-red-50 text-red-700' : 'text-neutral-500 hover:bg-neutral-100'}`}
                            >
                              <ThumbsDown className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <span className="text-[11px] text-neutral-400">
                              {t('jobPage.helpfulCounts', { helpful: feedback?.helpful || 0, notHelpful: feedback?.notHelpful || 0 })}
                            </span>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
                </div>
              </div>
            ) : (
              <div className="p-6 sm:p-8">
                <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-5">
                  <h3 className="font-bold text-neutral-900">{t('jobPage.noMatchesTitle')}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-neutral-600">
                    {t('jobPage.noMatchesBody')}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setRecommendationError('');
                      setRecommendationStatus('loading');
                      setRecommendationRetry((attempt) => attempt + 1);
                    }}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm font-bold text-neutral-700 transition hover:bg-neutral-100"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    {t('jobPage.searchAgain')}
                  </button>
                </div>
              </div>
            )
          )}
        </section>
      )}

      {/* Action message */}
      {actionMessage && (
        <div className={`p-4 rounded-2xl flex items-center gap-3 text-sm font-medium ${
          actionMessage.ok
            ? 'bg-emerald-50 border border-emerald-100 text-emerald-700'
            : 'bg-red-50 border border-red-100 text-red-700'
        }`}>
          {actionMessage.ok
            ? <CheckCircle2 className="w-5 h-5 shrink-0" />
            : <AlertCircle className="w-5 h-5 shrink-0" />
          }
          <AutoText text={actionMessage.text} />
        </div>
      )}

      {/* Bids Section */}
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-neutral-100 flex items-center justify-between">
          <h2 className="text-lg font-bold text-neutral-900">
            {t('jobPage.proposals')}
          </h2>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-green-800 bg-green-50 px-3 py-1 rounded-full">
              {t('jobPage.totalCount', { count: bids.length })}
            </span>
            {pendingBids.length > 0 && job.status === 'open' && (
              <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-1 rounded-full animate-pulse">
                {t('jobPage.pendingCount', { count: pendingBids.length })}
              </span>
            )}
          </div>
        </div>

        {bids.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <div className="w-16 h-16 bg-neutral-50 rounded-full flex items-center justify-center mx-auto">
              <Briefcase className="w-7 h-7 text-neutral-300" />
            </div>
            <p className="text-neutral-500 font-medium">{t('jobPage.noProposals')}</p>
            <p className="text-sm text-neutral-400">{t('jobPage.noProposalsBody')}</p>
          </div>
        ) : (
          <div className="p-4 md:p-6 space-y-4">
            {/* Show accepted bid first */}
            {bids
              .slice()
              .sort((a, b) => {
                if (a._id === acceptedBidId) return -1;
                if (b._id === acceptedBidId) return 1;
                if (a.status === 'pending' && b.status !== 'pending') return -1;
                if (b.status === 'pending' && a.status !== 'pending') return 1;
                return 0;
              })
              .map((bid) => (
                <BidCard
                  key={bid._id}
                  bid={bid}
                  jobId={id}
                  jobStatus={job.status}
                  acceptedBidId={acceptedBidId}
                  pricingEstimate={job.pricingEstimate}
                  onAccept={handleAccept}
                  onReject={handleReject}
                  isActing={isActing}
                />
              ))
            }
          </div>
        )}
      </div>

      {/* Job Active Notice */}
      {job.status === 'active' && (
        <div className="p-5 bg-green-50 border border-green-100 rounded-2xl flex items-start gap-4">
          <div className="p-2 bg-green-100 rounded-xl shrink-0">
            <CheckCircle2 className="w-5 h-5 text-green-800" />
          </div>
          <div>
            <p className="font-bold text-neutral-900">{t('jobPage.workerHired')}</p>
            <p className="text-sm text-neutral-600 mt-1">
              {t('jobPage.workerHiredBody')}
            </p>
            <Link href="/customer/messages" className="inline-flex items-center gap-1 text-sm font-bold text-green-800 mt-3 hover:underline">
              {t('jobPage.openMessages')} <ChevronRight className="w-4 h-4 rtl:rotate-180" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
