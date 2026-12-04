'use client';

import React, { useEffect, useState, useReducer } from 'react';
import { 
  ChevronRight, 
  ChevronLeft, 
  Upload, 
  MapPin, 
  Clock, 
  CheckCircle2, 
  AlertCircle,
  Briefcase,
  Wrench,
  Camera,
  Trash2,
  Sparkles,
  Info,
  ShieldCheck
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { CATEGORIES, CITIES, BUDGET_RANGES, URGENCY_LEVELS } from '@/config/job-constants';
import * as api from '@/lib/api';
import FormField from '@/components/ui/FormField';
import BrandedSelect from '@/components/ui/BrandedSelect';
import FileUpload from '@/components/ui/FileUpload';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { StepIndicator } from '@/components/auth/StepIndicator';
import { useToast } from '@/components/ui/ToastProvider';
import PricingGuidance, { suggestBudgetTier } from '@/components/pricing/PricingGuidance';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

const initialState = {
  step: 1,
  category: '',
  title: '',
  description: '',
  city: '',
  area: '',
  quantity: '1',
  budget: '',
  urgency: '',
  images: [],
  imagePreviews: [],
};

function reducer(state, action) {
  switch (action.type) {
    case 'SET_FIELD':
      return { ...state, [action.field]: action.value };
    case 'NEXT_STEP':
      return { ...state, step: state.step + 1 };
    case 'PREV_STEP':
      return { ...state, step: state.step - 1 };
    case 'ADD_IMAGES':
      return { 
        ...state, 
        images: [...state.images, ...action.files],
        imagePreviews: [...state.imagePreviews, ...action.previews]
      };
    case 'REMOVE_IMAGE':
      const newImages = [...state.images];
      const newPreviews = [...state.imagePreviews];
      newImages.splice(action.index, 1);
      newPreviews.splice(action.index, 1);
      return { ...state, images: newImages, imagePreviews: newPreviews };
    default:
      return state;
  }
}

export default function PostJobPage() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [pricingEstimate, setPricingEstimate] = useState(null);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingError, setPricingError] = useState('');
  const { push: showToast } = useToast();
  const { t, tCategory, tCity, tUrgency, tBudget } = useLanguage();

  const quantity = Number.isInteger(Number(state.quantity)) && Number(state.quantity) >= 1 && Number(state.quantity) <= 100
    ? Number(state.quantity)
    : 1;

  useEffect(() => {
    const category = CATEGORIES.find((item) => item.id === state.category)?.name;
    if (!category || state.title.trim().length < 5 || state.description.trim().length < 20
      || !state.city || !state.urgency) {
      const clearTimer = setTimeout(() => {
        setPricingEstimate(null);
        setPricingError('');
      }, 0);
      return () => clearTimeout(clearTimer);
    }
    let active = true;
    const timer = setTimeout(async () => {
      setPricingLoading(true);
      setPricingError('');
      try {
        const result = await api.getPriceEstimate({
          title: state.title,
          description: state.description,
          category,
          city: state.city,
          area: state.area,
          urgency: state.urgency,
          quantity,
        });
        if (active) setPricingEstimate(result.estimate);
      } catch (error) {
        if (active) setPricingError(error.message || t('pricing.unavailable'));
      } finally {
        if (active) setPricingLoading(false);
      }
    }, 800);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // t only changes with the language; the fallback text is read when an error happens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.title, state.description, state.category, state.city, state.area, state.urgency, quantity]);

  const jobSteps = [
    { id: 1, label: t('postJob.stepService'), icon: Wrench },
    { id: 2, label: t('postJob.stepDetails'), icon: Info },
    { id: 3, label: t('postJob.stepBudget'), icon: Briefcase },
    { id: 4, label: t('postJob.stepReview'), icon: CheckCircle2 },
  ];

  const handleNext = () => {
    if (validateStep()) {
      dispatch({ type: 'NEXT_STEP' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBack = () => {
    dispatch({ type: 'PREV_STEP' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const validateStep = () => {
    if (state.step === 1 && !state.category) return false;
    if (state.step === 2 && (!state.title || !state.description || !state.city || !state.area)) return false;
    if (state.step === 3 && (!state.budget || !state.urgency)) return false;
    return true;
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    setSubmitError('');
    try {
      const formData = new FormData();
      formData.append('title', state.title);
      formData.append('description', state.description);
      formData.append('category', CATEGORIES.find(c => c.id === state.category)?.name || state.category);
      formData.append('city', state.city);
      formData.append('area', state.area);
      formData.append('budgetRange', BUDGET_RANGES.find(b => b.id === state.budget)?.range || state.budget);
      formData.append('urgency', state.urgency);
      formData.append('quantity', String(quantity));
      state.images.forEach((file) => formData.append('images', file));
      await api.createJob(formData);
      showToast(t('postJob.posted'), 'success');
      router.push('/customer/my-jobs');
    } catch (err) {
      setSubmitError(err.message || t('postJob.postFailed'));
      showToast(err.message || t('postJob.postFailed'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFilesChange = (files) => {
    const previews = files.map(file => URL.createObjectURL(file));
    dispatch({ type: 'ADD_IMAGES', files, previews });
  };

  const pricingStatus = pricingLoading ? 'loading' : pricingError ? 'error' : pricingEstimate ? 'ready' : 'idle';
  const suggestedTier = suggestBudgetTier(pricingEstimate, BUDGET_RANGES);
  const idleMessage = state.urgency ? t('postJob.idleNeedText') : t('postJob.idleNeedUrgency');
  const budgetLabel = (tier) => t(`postJob.budget_${tier.id}`);

  const renderPricingCard = (showBudgetAction) => (
    <PricingGuidance
      estimate={pricingEstimate}
      status={pricingStatus}
      error={pricingError}
      idleMessage={idleMessage}
      collapsibleDrivers={!showBudgetAction}
      showMissingDetails={showBudgetAction}
    >
      {showBudgetAction && suggestedTier && (
        <div className="flex flex-col gap-3 rounded-2xl border border-accent/40 bg-accent-subtle p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-semibold text-text-primary">
            {t('postJob.suggestedBudget')} <span className="font-black text-text-brand">{budgetLabel(suggestedTier)} ({tBudget(suggestedTier.range)})</span>
          </p>
          <Button
            type="button"
            variant={state.budget === suggestedTier.id ? 'outline' : 'primary'}
            size="sm"
            disabled={state.budget === suggestedTier.id}
            onClick={() => dispatch({ type: 'SET_FIELD', field: 'budget', value: suggestedTier.id })}
            className="rounded-xl px-4"
          >
            {state.budget === suggestedTier.id ? t('postJob.suggestedSelected') : t('postJob.useSuggested')}
          </Button>
        </div>
      )}
    </PricingGuidance>
  );

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500 pb-12">
      <div className="text-center mb-4">
        <h1 className="text-4xl font-black text-text-primary tracking-tight">{t('postJob.title')}</h1>
        <p className="text-text-secondary mt-2 font-medium text-lg">{t('postJob.subtitle')}</p>
      </div>
      {submitError && (
        <div role="alert" className="p-4 bg-error-light border border-error/20 text-error rounded-2xl text-sm font-semibold">
          <AutoText text={submitError} />
        </div>
      )}

      <StepIndicator 
        currentStep={state.step} 
        completedSteps={Array.from({ length: state.step - 1 }, (_, i) => i + 1)}
        steps={jobSteps}
      />

      <div className="mt-8">
        {state.step === 1 && (
          <div className="space-y-6 animate-in slide-in-from-bottom-4 duration-300">
            <Card className="p-8 md:p-10 border-neutral-200/60 shadow-lg">
              <h2 className="text-xl font-black text-text-primary mb-8 uppercase tracking-tight">{t('postJob.whatHelp')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={state.category === cat.id}
                    onClick={() => {
                      // handleNext would validate against the pre-click state, so advance directly.
                      dispatch({ type: 'SET_FIELD', field: 'category', value: cat.id });
                      dispatch({ type: 'NEXT_STEP' });
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`
                      p-8 rounded-3xl border-2 transition-all duration-300 group text-start relative overflow-hidden
                      ${state.category === cat.id 
                        ? 'border-primary bg-primary-subtle shadow-xl ring-4 ring-primary/5' 
                        : 'border-neutral-100 bg-white hover:border-primary/30 hover:bg-neutral-50'}
                    `}
                  >
                    <div className={`
                      w-14 h-14 rounded-2xl flex items-center justify-center text-3xl mb-6 transition-colors shadow-sm
                      ${state.category === cat.id ? 'bg-primary text-white' : 'bg-neutral-100 group-hover:bg-primary-subtle'}
                    `}>
                      {cat.icon}
                    </div>
                    <h3 className="font-black text-text-primary text-lg">{tCategory(cat.name)}</h3>
                    <p className="text-[10px] text-text-tertiary mt-2 uppercase tracking-[0.15em] font-black leading-relaxed">{t(`postJob.cat_${cat.id}`)}</p>
                    {state.category === cat.id && (
                      <div className="absolute -top-1 -end-1">
                        <div className="bg-primary p-1.5 rounded-es-2xl shadow-lg">
                          <CheckCircle2 className="w-4 h-4 text-white" />
                        </div>
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </Card>
          </div>
        )}

        {state.step === 2 && (
          <div className="space-y-6 animate-in slide-in-from-bottom-4 duration-300">
            <Card className="p-8 md:p-10 border-neutral-200/60 shadow-lg space-y-10">
              <div className="space-y-8">
                <FormField htmlFor="job-title" label={t('postJob.jobTitle')} required hint={t('postJob.jobTitleHint')}>
                  <input
                    type="text"
                    id="job-title"
                    value={state.title}
                    onChange={(e) => dispatch({ type: 'SET_FIELD', field: 'title', value: e.target.value })}
                    placeholder={t('postJob.jobTitlePlaceholder')}
                    className="w-full px-6 py-4 bg-neutral-50 border border-border rounded-2xl outline-none focus:border-primary focus:ring-4 focus:ring-primary/5 transition-all font-bold text-text-primary"
                  />
                </FormField>

                <FormField htmlFor="job-description" label={t('postJob.description')} required hint={t('postJob.descriptionHint')}>
                  <textarea
                    rows={5}
                    id="job-description"
                    value={state.description}
                    onChange={(e) => dispatch({ type: 'SET_FIELD', field: 'description', value: e.target.value })}
                    placeholder={t('postJob.descriptionPlaceholder')}
                    className="w-full px-6 py-5 bg-neutral-50 border border-border rounded-2xl outline-none focus:border-primary focus:ring-4 focus:ring-primary/5 transition-all resize-none font-medium text-text-primary leading-relaxed"
                  ></textarea>
                </FormField>
              </div>

              <div className="pt-10 border-t border-neutral-100 space-y-8">
                <h3 className="text-xl font-black text-text-primary flex items-center gap-3 uppercase tracking-tight">
                  <MapPin className="w-6 h-6 text-green-700" />
                  {t('postJob.where')}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                  <FormField label={t('postJob.city')} required>
                    <BrandedSelect
                      value={state.city}
                      onChange={(e) => dispatch({ type: 'SET_FIELD', field: 'city', value: e.target.value })}
                      className="w-full px-6 py-4 bg-neutral-50 border border-border rounded-2xl outline-none focus:border-primary transition-all font-black text-text-primary appearance-none cursor-pointer"
                    >
                      <option value="">{t('postJob.chooseCity')}</option>
                      {CITIES.map(c => <option key={c} value={c}>{tCity(c)}</option>)}
                    </BrandedSelect>
                  </FormField>
                  <FormField htmlFor="job-area" label={t('postJob.area')} required>
                    <input
                      type="text"
                      id="job-area"
                      value={state.area}
                      onChange={(e) => dispatch({ type: 'SET_FIELD', field: 'area', value: e.target.value })}
                      placeholder={t('postJob.areaPlaceholder')}
                      className="w-full px-6 py-4 bg-neutral-50 border border-border rounded-2xl outline-none focus:border-primary transition-all font-black text-text-primary placeholder:text-text-tertiary"
                    />
                  </FormField>
                  <FormField htmlFor="job-quantity" label={t('postJob.quantity')} optional hint={t('postJob.quantityHint')}>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={100}
                      step={1}
                      id="job-quantity"
                      value={state.quantity}
                      onChange={(e) => dispatch({ type: 'SET_FIELD', field: 'quantity', value: e.target.value })}
                      className="w-full px-6 py-4 bg-neutral-50 border border-border rounded-2xl outline-none focus:border-primary transition-all font-black text-text-primary"
                    />
                  </FormField>
                </div>
              </div>
            </Card>
          </div>
        )}

        {state.step === 3 && (
          <div className="space-y-8 animate-in slide-in-from-bottom-4 duration-300">
            <Card className="p-5 sm:p-8 md:p-10 border-neutral-200/60 shadow-lg space-y-10 sm:space-y-12">
              <section aria-labelledby="urgency-heading">
                <h3 id="urgency-heading" className="text-xl font-black text-text-primary mb-6 sm:mb-8 flex items-center gap-3 uppercase tracking-tight">
                  <div className="p-2.5 bg-warning-light text-warning rounded-2xl shadow-sm"><Clock className="w-6 h-6" aria-hidden="true" /></div>
                  {t('postJob.urgency')}
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:gap-4">
                  {URGENCY_LEVELS.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      aria-pressed={state.urgency === u.id}
                      onClick={() => dispatch({ type: 'SET_FIELD', field: 'urgency', value: u.id })}
                      className={`
                        px-4 py-4 sm:px-8 sm:py-5 rounded-2xl border-2 text-center transition-all sm:min-w-[160px]
                        ${state.urgency === u.id ? 'border-primary bg-primary-subtle shadow-md' : 'border-neutral-100 bg-white hover:border-primary/20'}
                      `}
                    >
                      <p className="font-black text-text-primary">{tUrgency(u.id)}</p>
                      <p className="text-[10px] uppercase tracking-widest text-text-secondary mt-1.5 font-black">{t(`postJob.urgencyTime_${u.id}`)}</p>
                    </button>
                  ))}
                </div>
              </section>

              <section aria-labelledby="budget-heading" className="pt-10 border-t border-neutral-100 space-y-6 sm:space-y-8">
                <h3 id="budget-heading" className="text-xl font-black text-text-primary flex items-center gap-3 uppercase tracking-tight">
                  <div className="p-2.5 bg-primary-subtle text-primary rounded-2xl shadow-sm"><Briefcase className="w-6 h-6" aria-hidden="true" /></div>
                  {t('postJob.budgetRange')}
                </h3>
                {renderPricingCard(true)}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                  {BUDGET_RANGES.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      aria-pressed={state.budget === b.id}
                      onClick={() => dispatch({ type: 'SET_FIELD', field: 'budget', value: b.id })}
                      className={`
                        p-5 sm:p-6 rounded-3xl border-2 text-start transition-all relative overflow-hidden
                        ${state.budget === b.id ? 'border-primary bg-primary-subtle shadow-xl ring-4 ring-primary/5' : 'border-neutral-100 bg-white hover:border-primary/20'}
                      `}
                    >
                      <h4 className="font-black text-text-primary text-lg pe-8">{budgetLabel(b)}</h4>
                      <p className="text-primary font-black text-base mt-1">{tBudget(b.range)}</p>
                      <p className="text-[10px] text-text-secondary mt-3 font-black uppercase tracking-[0.15em] leading-relaxed">{t(`postJob.budgetDesc_${b.id}`)}</p>
                      {suggestedTier?.id === b.id && (
                        <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-accent-light px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-accent-fg">
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          {t('postJob.suggested')}
                        </span>
                      )}
                      {state.budget === b.id && (
                        <div className="absolute top-3 end-3">
                          <CheckCircle2 className="w-5 h-5 text-primary" aria-hidden="true" />
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </section>

              <section className="pt-10 border-t border-neutral-100">
                <h3 className="text-xl font-black text-text-primary mb-6 flex items-center gap-3 uppercase tracking-tight">
                  <div className="p-2.5 bg-info-light text-info rounded-2xl shadow-sm"><Camera className="w-6 h-6" /></div>
                  {t('postJob.photos')}
                </h3>
                <p className="text-sm text-text-secondary mb-6 font-medium">{t('postJob.photosHint')}</p>
                
                <FileUpload 
                  multiple 
                  onFilesChange={handleFilesChange}
                  label={t('postJob.dropPhotos')}
                />

                {state.imagePreviews.length > 0 && (
                  <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-4 mt-8">
                    {state.imagePreviews.map((preview, index) => (
                      <div key={index} className="relative aspect-square rounded-2xl overflow-hidden border-2 border-neutral-100 group shadow-lg">
                        <img src={preview} alt={t('postJob.photoAlt')} className="w-full h-full object-cover" />
                        <button 
                          type="button"
                          aria-label={t('postJob.removePhoto')}
                          onClick={() => dispatch({ type: 'REMOVE_IMAGE', index })}
                          className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
                        >
                          <Trash2 className="w-6 h-6 text-white" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </Card>
          </div>
        )}

        {state.step === 4 && (
          <div className="space-y-8 animate-in slide-in-from-bottom-4 duration-300">
            <Card className="p-8 md:p-12 border-neutral-200/60 shadow-2xl space-y-12 relative overflow-hidden bg-white">
               <div className="absolute top-0 end-0 p-6 pointer-events-none opacity-10">
                  <Sparkles className="w-24 h-24 text-primary rotate-12" />
               </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-y-12 gap-x-16">
                <div>
                  <h4 className="text-[10px] font-black uppercase tracking-[0.25em] text-text-tertiary mb-3">{t('postJob.serviceCategory')}</h4>
                  <p className="text-xl font-black text-text-primary flex items-center gap-4">
                    <span className="w-12 h-12 flex items-center justify-center bg-primary-subtle rounded-2xl text-2xl shadow-sm">{CATEGORIES.find(c => c.id === state.category)?.icon}</span>
                    {tCategory(CATEGORIES.find(c => c.id === state.category)?.name)}
                  </p>
                </div>
                <div className="md:col-span-2">{renderPricingCard(false)}</div>
                <div>
                  <h4 className="text-[10px] font-black uppercase tracking-[0.25em] text-text-tertiary mb-3">{t('postJob.location')}</h4>
                  <p className="text-xl font-black text-text-primary flex items-center gap-4">
                    <span className="w-12 h-12 flex items-center justify-center bg-success-light rounded-2xl shadow-sm"><MapPin className="w-6 h-6 text-success" /></span>
                    <span><AutoText text={state.area} />{t('jobPage.sep')}{tCity(state.city)}</span>
                  </p>
                </div>
                <div className="md:col-span-2">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.25em] text-text-tertiary mb-3">{t('postJob.details')}</h4>
                  <AutoText as="p" className="text-3xl font-black text-text-primary leading-tight tracking-tight" text={state.title} />
                  <div className="mt-6 p-6 bg-neutral-50 rounded-[2rem] border border-neutral-100">
                    <AutoText as="p" className="text-text-secondary leading-relaxed font-medium whitespace-pre-wrap" text={state.description} />
                  </div>
                  <p className="mt-2 text-xs text-text-tertiary">{t('postJob.previewNote')}</p>
                </div>
                <div>
                  <h4 className="text-[10px] font-black uppercase tracking-[0.25em] text-text-tertiary mb-3">{t('postJob.estimatedBudget')}</h4>
                  <div className="inline-flex items-center gap-3 px-5 py-3 bg-primary-subtle rounded-2xl border border-primary/10">
                    <Briefcase className="w-5 h-5 text-primary" />
                    <p className="text-xl font-black text-primary">
                      {tBudget(BUDGET_RANGES.find(b => b.id === state.budget)?.range)}
                    </p>
                  </div>
                </div>
                <div>
                  <h4 className="text-[10px] font-black uppercase tracking-[0.25em] text-text-tertiary mb-3">{t('postJob.requiredBy')}</h4>
                  <div className="inline-flex items-center gap-3 px-5 py-3 bg-warning-light rounded-2xl border border-warning/10">
                    <Clock className="w-5 h-5 text-warning" />
                    <p className="text-xl font-black text-warning">
                      {tUrgency(state.urgency)}
                    </p>
                  </div>
                </div>
              </div>

              {state.imagePreviews.length > 0 && (
                <div className="pt-10 border-t border-neutral-100">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.25em] text-text-tertiary mb-6">{t('postJob.photosCount', { count: state.imagePreviews.length })}</h4>
                  <div className="flex flex-wrap gap-5">
                    {state.imagePreviews.map((p, i) => (
                      <div key={i} className="w-28 h-28 rounded-2xl overflow-hidden border-2 border-neutral-100 shadow-md transform hover:scale-105 transition-transform">
                        <img src={p} alt={t('postJob.photoAlt')} className="w-full h-full object-cover" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>

            <div className="p-8 bg-green-800 text-white rounded-[2.5rem] flex flex-col sm:flex-row items-start sm:items-center gap-5 sm:gap-8 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 end-0 w-48 h-48 bg-accent/10 rounded-full blur-3xl"></div>
                <div className="p-5 bg-white/10 rounded-3xl shrink-0 backdrop-blur-md shadow-inner">
                  <ShieldCheck className="w-10 h-10 text-green-300" />
                </div>
                <div>
                  <h4 className="font-black text-2xl tracking-tight">{t('postJob.guaranteeTitle')}</h4>
                  <p className="text-green-100 text-sm mt-1 font-medium leading-relaxed max-w-lg">{t('postJob.guaranteeBody')}</p>
                </div>
            </div>
          </div>
        )}

        <div className="mt-16 flex items-center justify-between">
          <Button
            variant="outline"
            size="lg"
            onClick={handleBack}
            className={`rounded-2xl px-10 gap-2 border-2 ${state.step === 1 ? 'invisible' : ''}`}
          >
            <ChevronLeft className="w-5 h-5 rtl:rotate-180" />
            {t('postJob.back')}
          </Button>

          {state.step < 4 ? (
            <Button
              variant="primary"
              size="lg"
              onClick={handleNext}
              disabled={!validateStep()}
              className="rounded-2xl px-12 gap-2 shadow-2xl shadow-primary/20 group font-black"
            >
              {t('postJob.next')}
              <ChevronRight className="w-5 h-5 rtl:rotate-180 group-hover:translate-x-1 rtl:group-hover:-translate-x-1 transition-transform" />
            </Button>
          ) : (
            <Button
              variant="primary"
              size="xl"
              onClick={handleSubmit}
              isLoading={isSubmitting}
              className="rounded-[2rem] px-16 gap-3 shadow-2xl shadow-primary/30 group scale-105 hover:scale-110 active:scale-95 transition-all font-black text-xl"
            >
              {t('postJob.submit')}
              {!isSubmitting && <Sparkles className="w-6 h-6 animate-pulse text-green-300" />}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
