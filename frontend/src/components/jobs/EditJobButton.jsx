'use client';

// Edit an open service request (Module 3, FE-5). The backend only accepts
// edits while the job is open and re-runs the price estimate when the work
// description changes.

import React, { useState } from 'react';
import { Pencil, AlertCircle } from 'lucide-react';
import * as api from '@/lib/api';
import Button from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { CATEGORIES, CITIES, BUDGET_RANGES, URGENCY_LEVELS } from '@/config/job-constants';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

import { useToast } from '@/components/ui/ToastProvider';
const fieldClass = 'mt-1 w-full rounded-2xl border border-neutral-300 bg-white px-4 py-3 text-base font-normal outline-none focus:border-green-800 focus:ring-4 focus:ring-green-800/10';

function initialForm(job) {
  return {
    title: job.title || '',
    description: job.description || '',
    category: job.category || '',
    budgetRange: job.budgetRange || '',
    urgency: job.urgency || '',
    city: job.location?.city || '',
    area: job.location?.area || '',
  };
}

export default function EditJobButton({ job, onSaved }) {
  const { t, tCategory, tCity, tUrgency, tBudget } = useLanguage();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => initialForm(job));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  // Keep a stored value selectable even if it is no longer in the lists.
  const withCurrent = (options, current) => (current && !options.includes(current) ? [current, ...options] : options);
  const categories = withCurrent(CATEGORIES.map((c) => c.name), form.category);
  const cities = withCurrent(CITIES, form.city);
  const budgets = withCurrent(BUDGET_RANGES.map((b) => b.range), form.budgetRange);
  const urgencies = withCurrent(URGENCY_LEVELS.map((u) => u.id), form.urgency);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    // Send only what changed so the price estimate is rebuilt only when needed.
    const original = initialForm(job);
    const changes = Object.fromEntries(Object.entries(form).filter(([key, value]) => value.trim() !== original[key]));
    if (!Object.keys(changes).length) {
      setOpen(false);
      setSaving(false);
      return;
    }
    try {
      const data = await api.updateJob(job._id, changes);
      onSaved?.(data.job);
      setOpen(false);
      toast.success(t('toasts.jobUpdated'));
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        size="md"
        icon={Pencil}
        onClick={() => { setForm(initialForm(job)); setError(''); setOpen(true); }}
      >
        {t('jobEdit.edit')}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('jobEdit.title')} subtitle={t('jobEdit.onlyOpen')}>
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm font-bold text-neutral-800">
            {t('jobEdit.fieldTitle')}
            <input className={fieldClass} value={form.title} onChange={set('title')} minLength={5} maxLength={120} required />
          </label>
          <label className="block text-sm font-bold text-neutral-800">
            {t('jobEdit.fieldDescription')}
            <textarea className={`${fieldClass} resize-y`} rows={5} value={form.description} onChange={set('description')} minLength={20} maxLength={5000} required />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-bold text-neutral-800">
              {t('jobEdit.fieldCategory')}
              <select className={fieldClass} value={form.category} onChange={set('category')} required>
                {categories.map((name) => <option key={name} value={name}>{tCategory(name)}</option>)}
              </select>
            </label>
            <label className="block text-sm font-bold text-neutral-800">
              {t('jobEdit.fieldBudget')}
              <select className={fieldClass} value={form.budgetRange} onChange={set('budgetRange')} required>
                {budgets.map((range) => <option key={range} value={range}>{tBudget(range)}</option>)}
              </select>
            </label>
            <label className="block text-sm font-bold text-neutral-800">
              {t('jobEdit.fieldUrgency')}
              <select className={fieldClass} value={form.urgency} onChange={set('urgency')} required>
                {urgencies.map((id) => <option key={id} value={id}>{tUrgency(id)}</option>)}
              </select>
            </label>
            <label className="block text-sm font-bold text-neutral-800">
              {t('jobEdit.fieldCity')}
              <select className={fieldClass} value={form.city} onChange={set('city')} required>
                {cities.map((city) => <option key={city} value={city}>{tCity(city)}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-sm font-bold text-neutral-800">
            {t('jobEdit.fieldArea')}
            <input className={fieldClass} value={form.area} onChange={set('area')} maxLength={150} required />
          </label>
          {error && (
            <p role="alert" className="flex items-center gap-2 rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700">
              <AlertCircle className="h-4 w-4" aria-hidden="true" /> <AutoText text={error} />
            </p>
          )}
          <Button type="submit" size="lg" full disabled={saving}>
            {saving ? t('jobEdit.saving') : t('jobEdit.save')}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
