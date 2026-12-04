'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Camera, Save, User, MapPin, Briefcase, Phone, Mail } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import BrandedSelect from '@/components/ui/BrandedSelect';
import { CITIES } from '@/config/worker-constants';
import * as api from '@/lib/api';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

const EXPERIENCE_YEARS = ['1', '2', '3', '5', '8', '10'];

export default function WorkerProfilePage() {
  const { t, tCity } = useLanguage();
  const [formData, setFormData] = useState({
    displayName: '',
    bio: '',
    city: '',
    area: '',
    yearsExperience: '1',
    phone: '',
    email: '',
    avatar: '',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [avatarPreview, setAvatarPreview] = useState(null);
  const avatarFileRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    api.getMe().then((data) => {
      if (cancelled) return;
      const u = data.user || data;
      setFormData({
        displayName: u.name || '',
        bio: u.bio || '',
        city: u.city || '',
        area: u.address || '',
        yearsExperience: String(u.yearsExperience || u.experience || '1'),
        phone: u.phone || '',
        email: u.email || '',
        avatar: u.profilePicture || '',
      });
    }).catch((error) => {
      if (!cancelled) setLoadError(error.message || t('customerProfile.loadFailed'));
    }).finally(() => {
      if (!cancelled) setIsLoading(false);
    });
    return () => { cancelled = true; };
    // Runs once; t only supplies fallback error text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (isLoading) return <PageDataSkeleton rows={4} />;

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setAvatarPreview(URL.createObjectURL(file));
      avatarFileRef.current = file;
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError('');
    try {
      const fd = new FormData();
      fd.append('name', formData.displayName);
      fd.append('bio', formData.bio);
      fd.append('city', formData.city);
      fd.append('address', formData.area);
      fd.append('experience', formData.yearsExperience);
      if (avatarFileRef.current) fd.append('profilePicture', avatarFileRef.current);
      await api.updateWorkerProfile(fd);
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
          <h1 className="text-2xl font-bold text-neutral-900">{t('workerProfileEdit.title')}</h1>
          <p className="text-neutral-500 mt-1">{t('workerProfileEdit.subtitle')}</p>
        </div>
        <button 
          onClick={handleSave}
          disabled={isSaving}
          className="flex items-center gap-2 px-6 py-2.5 bg-primary text-white rounded-xl font-semibold hover:bg-green-800 disabled:bg-green-300 transition-all shadow-md shadow-green-800/20"
        >
          {isSaving ? (
            <>
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
              {t('workerProfileEdit.saving')}
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              {t('customerProfile.save')}
            </>
          )}
        </button>
      </div>

      {saveSuccess && (
        <div className="mb-6 p-4 bg-emerald-50 border border-emerald-100 text-emerald-700 rounded-xl flex items-center gap-2 animate-in fade-in slide-in-from-top-2">
          <div className="w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center text-white">
            <Save className="w-3 h-3" />
          </div>
          {t('customerProfile.saved')}
        </div>
      )}
      {saveError && (
        <div className="mb-6 p-4 bg-red-50 border border-red-100 text-red-700 rounded-xl text-sm"><AutoText text={saveError} /></div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        {/* Left: Photo Upload */}
        <div className="md:col-span-1">
          <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm text-center">
            <h3 className="text-sm font-bold text-neutral-900 mb-4">{t('customerProfile.photo')}</h3>
            <div className="relative w-32 h-32 mx-auto mb-4 group">
              <img
                src={avatarPreview || formData.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(formData.displayName || 'W')}&background=1E3A8A&color=fff`}
                alt={t('customerProfile.photo')}
                className="w-full h-full rounded-full object-cover border-4 border-neutral-50"
              />
              <button
                type="button"
                onClick={() => document.getElementById('worker-avatar-upload').click()}
                aria-label={t('customerProfile.changePhoto')}
                className="absolute bottom-0 end-0 p-2 bg-green-800 text-white rounded-full border-4 border-white hover:bg-green-800 transition-colors shadow-lg"
              >
                <Camera className="w-4 h-4" />
              </button>
              <input id="worker-avatar-upload" type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
            </div>
            <p className="text-xs text-neutral-500 leading-relaxed px-4">
              {t('workerProfileEdit.photoHint')}
            </p>
          </div>
        </div>

        {/* Right: Form Fields */}
        <div className="md:col-span-2 space-y-6">
          <div className="bg-white p-6 md:p-8 rounded-2xl border border-neutral-200 shadow-sm space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <FormField label={t('customerProfile.name')} htmlFor="displayName">
                <div className="relative">
                  <User className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <input
                    type="text"
                    id="displayName"
                    name="displayName"
                    value={formData.displayName}
                    onChange={handleInputChange}
                    className="w-full ps-10 pe-4 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:border-green-800 focus:ring-1 focus:ring-green-800 transition-all outline-none"
                  />
                </div>
              </FormField>

              <FormField label={t('workerProfileEdit.experience')} htmlFor="yearsExperience">
                <div className="relative">
                  <Briefcase className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <BrandedSelect
                    id="yearsExperience"
                    name="yearsExperience"
                    value={formData.yearsExperience}
                    onChange={handleInputChange}
                    className="w-full ps-10 pe-4 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:border-green-800 focus:ring-1 focus:ring-green-800 transition-all outline-none appearance-none"
                  >
                    {!EXPERIENCE_YEARS.includes(formData.yearsExperience) && (
                      <option value={formData.yearsExperience}>{t('workerProfile.years', { count: formData.yearsExperience })}</option>
                    )}
                    {EXPERIENCE_YEARS.map((years) => (
                      <option key={years} value={years}>
                        {years === '10' ? t('workerProfileEdit.yearsPlus', { count: 10 }) : t('workerProfile.years', { count: years })}
                      </option>
                    ))}
                  </BrandedSelect>
                </div>
              </FormField>
            </div>

            <FormField label={t('workerProfileEdit.bio')} htmlFor="bio" hint={t('workerProfileEdit.bioHint')}>
              <textarea
                id="bio"
                name="bio"
                rows={5}
                value={formData.bio}
                onChange={handleInputChange}
                className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:border-green-800 focus:ring-1 focus:ring-green-800 transition-all outline-none resize-none"
              ></textarea>
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-neutral-100">
              <FormField label={t('postJob.city')} htmlFor="city">
                <div className="relative">
                  <MapPin className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <BrandedSelect
                    id="city"
                    name="city"
                    value={formData.city}
                    onChange={handleInputChange}
                    className="w-full ps-10 pe-4 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:border-green-800 focus:ring-1 focus:ring-green-800 transition-all outline-none appearance-none"
                  >
                    {CITIES.map(city => (
                      <option key={city} value={city}>{tCity(city)}</option>
                    ))}
                  </BrandedSelect>
                </div>
              </FormField>

              <FormField label={t('postJob.area')} htmlFor="area">
                <input
                  type="text"
                  id="area"
                  name="area"
                  value={formData.area}
                  onChange={handleInputChange}
                  placeholder={t('postJob.areaPlaceholder')}
                  className="w-full px-4 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-900 focus:border-green-800 focus:ring-1 focus:ring-green-800 transition-all outline-none"
                />
              </FormField>
            </div>
          </div>

          <div className="bg-white p-6 md:p-8 rounded-2xl border border-neutral-200 shadow-sm space-y-6">
            <h3 className="text-lg font-bold text-neutral-900">{t('workerProfileEdit.contact')}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <FormField label={t('customerProfile.phone')} htmlFor="phone" hint={t('customerProfile.phoneHint')}>
                <div className="relative">
                  <Phone className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <input
                    type="tel"
                    id="phone"
                    name="phone"
                    value={formData.phone}
                    dir="ltr"
                    disabled
                    className="w-full ps-10 pe-4 py-2.5 bg-neutral-100 border border-neutral-200 rounded-xl text-neutral-500 cursor-not-allowed outline-none"
                  />
                </div>
              </FormField>

              <FormField label={t('customerProfile.email')} htmlFor="email">
                <div className="relative">
                  <Mail className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                  <input
                    type="email"
                    id="email"
                    name="email"
                    value={formData.email}
                    dir="ltr"
                    disabled
                    className="w-full ps-10 pe-4 py-2.5 bg-neutral-100 border border-neutral-200 rounded-xl text-neutral-500 cursor-not-allowed outline-none text-start"
                  />
                </div>
              </FormField>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
