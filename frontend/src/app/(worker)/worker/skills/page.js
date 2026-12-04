'use client';

import React, { useState, useEffect } from 'react';
import { Wrench, CheckCircle2, Plus, X, Info, Save } from 'lucide-react';
import { CATEGORIES } from '@/config/worker-constants';
import TagInput from '@/components/ui/TagInput';
import * as api from '@/lib/api';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

export default function WorkerSkillsPage() {
  const { t, tCategory } = useLanguage();
  const [primaryCategory, setPrimaryCategory] = useState('');
  const [skills, setSkills] = useState([]);
  const [hourlyRate, setHourlyRate] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.getMe().then((data) => {
      if (cancelled) return;
      const u = data.user || data;
      const cat = CATEGORIES.find(c => c.name === u.serviceCategory || c.id === u.serviceCategory);
      setPrimaryCategory(cat?.id || 'electrical');
      setSkills(u.skills || []);
      setHourlyRate(String(u.hourlyRate || ''));
    }).catch((error) => {
      if (!cancelled) setLoadError(error.message || t('skillsPage.loadFailed'));
    }).finally(() => {
      if (!cancelled) setIsLoading(false);
    });
    return () => { cancelled = true; };
    // Runs once; t only supplies fallback error text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (isLoading) return <PageDataSkeleton rows={3} />;

  const selectedCategoryData = CATEGORIES.find(c => c.id === primaryCategory);

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError('');
    try {
      await api.updateSkills({
        skills,
        serviceCategory: selectedCategoryData?.name || primaryCategory,
        hourlyRate: Number(hourlyRate) || 0,
      });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      setSaveError(err.message || t('customerProfile.saveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto">
      {loadError && (
        <InlineLoadError message={loadError} onRetry={() => window.location.reload()} className="mb-6" />
      )}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">{t('skillsPage.title')}</h1>
          <p className="text-neutral-500 mt-1">{t('skillsPage.subtitle')}</p>
        </div>
        <button 
          onClick={handleSave}
          disabled={isSaving}
          className="flex items-center gap-2 px-6 py-2.5 bg-primary text-white rounded-xl font-semibold hover:bg-green-800 shadow-md shadow-green-800/20 transition-all disabled:opacity-60"
        >
          {isSaving ? t('workerProfileEdit.saving') : t('customerProfile.save')}
        </button>
      </div>

      {saveSuccess && (
        <div className="mb-6 p-4 bg-emerald-50 border border-emerald-100 text-emerald-700 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          {t('skillsPage.saved')}
        </div>
      )}
      {saveError && (
        <div className="mb-6 p-4 bg-red-50 border border-red-100 text-red-700 rounded-xl text-sm"><AutoText text={saveError} /></div>
      )}

      <div className="space-y-8">
        {/* Category Selection */}
        <section className="bg-white p-6 md:p-8 rounded-2xl border border-neutral-200 shadow-sm">
          <h3 className="text-lg font-bold text-neutral-900 mb-6 flex items-center gap-2">
            <Wrench className="w-5 h-5 text-green-800" />
            {t('skillsPage.category')}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={primaryCategory === cat.id}
                onClick={() => setPrimaryCategory(cat.id)}
                className={`p-4 rounded-2xl border-2 text-start transition-all duration-200 relative ${
                  primaryCategory === cat.id
                    ? 'border-green-800 bg-green-50'
                    : 'border-neutral-100 bg-white hover:border-green-200 hover:bg-neutral-50'
                }`}
              >
                <div className="flex items-start justify-between mb-2">
                  <span className="text-2xl">{cat.icon}</span>
                  {primaryCategory === cat.id && (
                    <CheckCircle2 className="w-5 h-5 text-green-700" />
                  )}
                </div>
                <h4 className="font-bold text-neutral-900">{tCategory(cat.name)}</h4>
                <p className="text-xs text-neutral-500 mt-1">{t(`postJob.cat_${cat.id}`)}</p>
              </button>
            ))}
          </div>
        </section>

        {/* Specific Skills */}
        <section className="bg-white p-6 md:p-8 rounded-2xl border border-neutral-200 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold text-neutral-900">{t('skillsPage.skills')}</h3>
            <span className="text-xs font-medium text-green-800 bg-green-50 px-2 py-1 rounded-md">
              {t('skillsPage.count', { count: skills.length })}
            </span>
          </div>
          
          <div className="mb-6 p-4 bg-green-50/50 border border-green-100 rounded-xl flex gap-3">
            <Info className="w-5 h-5 text-green-800 shrink-0 mt-0.5" />
            <p className="text-sm text-neutral-600 leading-relaxed">
              {t('skillsPage.tip')}
            </p>
          </div>

          <TagInput
            value={skills}
            onChange={setSkills}
            suggestions={selectedCategoryData?.skills || []}
            placeholder={t('skillsPage.typeSkill')}
          />
        </section>

        {/* Hourly Rate */}
        <section className="bg-white p-6 md:p-8 rounded-2xl border border-neutral-200 shadow-sm">
          <h3 className="text-lg font-bold text-neutral-900 mb-6">{t('skillsPage.rates')}</h3>
          <div className="max-w-md">
            <label htmlFor="hourly-rate" className="block text-sm font-medium text-neutral-700 mb-2">{t('skillsPage.hourlyRate')}</label>
            <div className="flex gap-3">
              <div className="flex-1 flex items-center px-4 bg-neutral-50 border border-neutral-200 rounded-xl focus-within:border-green-800 focus-within:ring-1 focus-within:ring-green-800 transition-all">
                <span className="text-neutral-500 font-bold me-2 text-sm">{t('skillsPage.currency')}</span>
                <input
                  id="hourly-rate"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={hourlyRate}
                  onChange={(e) => setHourlyRate(e.target.value)}
                  className="w-full py-3 bg-transparent text-neutral-900 font-semibold outline-none"
                />
                <span className="text-neutral-400 text-sm ms-2">{t('skillsPage.perHour')}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
