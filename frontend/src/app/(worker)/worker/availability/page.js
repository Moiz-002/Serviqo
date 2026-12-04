'use client';

import React, { useState, useEffect } from 'react';
import { Calendar, Clock, CheckCircle2 } from 'lucide-react';
import { DAYS_OF_WEEK, HOURS, RESPONSE_TIMES } from '@/config/worker-constants';
import BrandedSelect from '@/components/ui/BrandedSelect';
import * as api from '@/lib/api';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

const DAY_MAP = {
  Mon: 'monday', Tue: 'tuesday', Wed: 'wednesday', Thu: 'thursday',
  Fri: 'friday', Sat: 'saturday', Sun: 'sunday',
};
const DAY_MAP_REVERSE = Object.fromEntries(Object.entries(DAY_MAP).map(([k, v]) => [v, k]));

export default function WorkerAvailabilityPage() {
  const { t, tDay, tTime, tResponse } = useLanguage();
  const [workingDays, setWorkingDays] = useState([]);
  const [startTime, setStartTime] = useState('09:00 AM');
  const [endTime, setEndTime] = useState('06:00 PM');

  const [responseTime, setResponseTime] = useState('');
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
      if (u.availability) {
        const days = Object.entries(u.availability)
          .filter(([, v]) => v?.available)
          .map(([k]) => DAY_MAP_REVERSE[k])
          .filter(Boolean);
        setWorkingDays(days);
        const firstDay = Object.values(u.availability).find((v) => v?.available);
        if (firstDay?.from) setStartTime(firstDay.from);
        if (firstDay?.to) setEndTime(firstDay.to);
      }
      if (u.responseTime) setResponseTime(u.responseTime);
    }).catch((error) => {
      if (!cancelled) setLoadError(error.message || t('availability.loadFailed'));
    }).finally(() => {
      if (!cancelled) setIsLoading(false);
    });
    return () => { cancelled = true; };
    // Runs once; t only supplies fallback error text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (isLoading) return <PageDataSkeleton rows={3} />;

  const toggleDay = (day) => {
    setWorkingDays(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
    );
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError('');
    try {
      const availability = {};
      DAYS_OF_WEEK.forEach((day) => {
        const fullDay = DAY_MAP[day];
        availability[fullDay] = {
          available: workingDays.includes(day),
          from: startTime,
          to: endTime,
        };
      });
      await api.updateAvailability({ availability, responseTime });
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
          <h1 className="text-2xl font-bold text-neutral-900">{t('availability.title')}</h1>
          <p className="text-neutral-500 mt-1">{t('availability.subtitle')}</p>
        </div>
        <button 
          onClick={handleSave}
          disabled={isSaving}
          className="flex items-center gap-2 px-6 py-2.5 bg-primary text-white rounded-xl font-semibold hover:bg-green-800 shadow-md shadow-green-800/20 transition-all disabled:opacity-60"
        >
          {isSaving ? t('workerProfileEdit.saving') : t('availability.save')}
        </button>
      </div>

      {saveSuccess && (
        <div className="mb-6 p-4 bg-emerald-50 border border-emerald-100 text-emerald-700 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          {t('availability.saved')}
        </div>
      )}
      {saveError && (
        <div className="mb-6 p-4 bg-red-50 border border-red-100 text-red-700 rounded-xl text-sm"><AutoText text={saveError} /></div>
      )}

      <div className="space-y-8">
        {/* Working Days */}
        <section className="bg-white p-6 md:p-8 rounded-2xl border border-neutral-200 shadow-sm">
          <h3 className="text-lg font-bold text-neutral-900 mb-6 flex items-center gap-2">
            <Calendar className="w-5 h-5 text-green-800" />
            {t('workerProfile.workingDays')}
          </h3>
          <div className="flex flex-wrap gap-3">
            {DAYS_OF_WEEK.map((day) => (
              <button
                key={day}
                type="button"
                aria-pressed={workingDays.includes(day)}
                onClick={() => toggleDay(day)}
                className={`w-14 h-14 md:w-16 md:h-16 rounded-2xl border-2 flex flex-col items-center justify-center transition-all duration-200 ${
                  workingDays.includes(day)
                    ? 'border-green-800 bg-green-50 text-green-800 shadow-sm'
                    : 'border-neutral-100 bg-white text-neutral-500 hover:border-neutral-200'
                }`}
              >
                <span className="text-xs font-bold uppercase">{tDay(day)}</span>
                {workingDays.includes(day) && (
                  <CheckCircle2 className="w-3 h-3 mt-1" />
                )}
              </button>
            ))}
          </div>
          <p className="text-xs text-neutral-500 mt-4 italic">
            {t('availability.daysHint')}
          </p>
        </section>

        {/* Working Hours */}
        <section className="bg-white p-6 md:p-8 rounded-2xl border border-neutral-200 shadow-sm">
          <h3 className="text-lg font-bold text-neutral-900 mb-6 flex items-center gap-2">
            <Clock className="w-5 h-5 text-green-800" />
            {t('workerProfile.availability')}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-xl">
            <div>
              <label className="block text-sm font-medium text-neutral-700 mb-2">{t('availability.start')}</label>
              <BrandedSelect
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:border-green-800 focus:ring-1 focus:ring-green-800 outline-none appearance-none cursor-pointer"
              >
                {HOURS.map(h => <option key={h} value={h}>{tTime(h)}</option>)}
              </BrandedSelect>
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-700 mb-2">{t('availability.end')}</label>
              <BrandedSelect
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:border-green-800 focus:ring-1 focus:ring-green-800 outline-none appearance-none cursor-pointer"
              >
                {HOURS.map(h => <option key={h} value={h}>{tTime(h)}</option>)}
              </BrandedSelect>
            </div>
          </div>
        </section>

        {/* Booking Preferences */}
        <section className="bg-white p-6 md:p-8 rounded-2xl border border-neutral-200 shadow-sm">
          <h3 className="text-lg font-bold text-neutral-900 mb-6">{t('availability.preferences')}</h3>
          
          <div className="space-y-8">
            <div>
              <p className="block text-sm font-bold text-neutral-900 mb-4">{t('availability.responseTime')}</p>
              <div className="flex flex-wrap gap-3">
                {RESPONSE_TIMES.map((time) => (
                  <button
                    key={time}
                    type="button"
                    aria-pressed={responseTime === time}
                    onClick={() => setResponseTime(time)}
                    className={`px-5 py-2.5 rounded-xl font-semibold text-sm transition-all ${
                      responseTime === time
                        ? 'bg-primary text-white shadow-md'
                        : 'bg-neutral-50 border border-neutral-200 text-neutral-600 hover:bg-neutral-100'
                    }`}
                  >
                    {tResponse(time)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

      </div>
    </div>
  );
}
