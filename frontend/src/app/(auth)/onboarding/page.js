'use client';

import { useEffect, useReducer, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ImagePlus,
  Lock,
  Mic,
  Plus,
  Trash2,
  TrendingUp,
  User,
} from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import { AuthShell, AuthCard, FieldError } from '@/components/auth/AuthShell';
import Button from '@/components/ui/Button';
import Chip, { fieldClass, textareaClass } from '@/components/ui/Chip';
import VoiceInputButton from '@/components/a11y/VoiceInputButton';
import VoiceRegistrationGuide from '@/components/auth/VoiceRegistrationGuide';
import { CategoryIcon } from '@/config/job-category-icons';
import { CATEGORIES, CITIES, DAYS_OF_WEEK, HOURS, RESPONSE_TIMES } from '@/config/worker-constants';
import AutoText from '@/components/i18n/AutoText';

const STEPS = ['profile', 'skills', 'photos', 'identity', 'hours'];
const EXPERIENCE = ['less-1', '1-2', '3-5', '6-10', '10'];
const MAX_PHOTOS = 8;
const DRAFT_KEY = 'serviqo_onboarding_draft';
// Text answers survive a dropped connection or a closed tab. Files cannot be
// stored, so photos and CNIC images are picked again if the page reloads.
const DRAFT_FIELDS = ['step', 'displayName', 'bio', 'city', 'area', 'yearsExperience', 'primaryCategory', 'skills', 'hourlyRate', 'workingDays', 'startTime', 'endTime', 'responseTime'];

const MARKET_RATES = {
  electrical: { min: 1200, max: 3500 },
  plumbing: { min: 800, max: 2500 },
  carpentry: { min: 1000, max: 3000 },
  cleaning: { min: 500, max: 1500 },
  appliance: { min: 1500, max: 4000 },
  hvac: { min: 2000, max: 5000 },
};

const DAY_MAP = { Mon: 'monday', Tue: 'tuesday', Wed: 'wednesday', Thu: 'thursday', Fri: 'friday', Sat: 'saturday', Sun: 'sunday' };
const buildAvailability = (days, from, to) =>
  Object.fromEntries(Object.entries(DAY_MAP).map(([short, full]) => [full, { available: days.includes(short), from, to }]));

const NAME_PATTERN = /^[\p{L}\p{M}\s.'-]+$/u;

const initialState = {
  step: 1,
  displayName: '',
  bio: '',
  city: '',
  area: '',
  yearsExperience: '',
  phone: '',
  avatar: null,
  avatarPreview: '',
  primaryCategory: '',
  skills: [],
  hourlyRate: '',
  photos: [],
  cnicFront: null,
  cnicFrontPreview: '',
  cnicBack: null,
  cnicBackPreview: '',
  workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  startTime: '09:00 AM',
  endTime: '06:00 PM',
  responseTime: '',
  errors: {},
};

function reducer(state, action) {
  switch (action.type) {
    case 'set':
      return { ...state, [action.field]: action.value, errors: { ...state.errors, [action.field]: null } };
    case 'merge':
      return { ...state, ...action.values };
    case 'errors':
      return { ...state, errors: action.errors };
    case 'step':
      return { ...state, step: action.step, errors: {} };
    case 'addSkill':
      return state.skills.includes(action.skill)
        ? state
        : { ...state, skills: [...state.skills, action.skill].slice(0, 12), errors: { ...state.errors, skills: null } };
    case 'toggleSkill': {
      const has = state.skills.includes(action.skill);
      return { ...state, skills: has ? state.skills.filter((s) => s !== action.skill) : [...state.skills, action.skill].slice(0, 12), errors: { ...state.errors, skills: null } };
    }
    case 'toggleDay': {
      const has = state.workingDays.includes(action.day);
      const days = has ? state.workingDays.filter((d) => d !== action.day) : [...state.workingDays, action.day];
      return { ...state, workingDays: DAYS_OF_WEEK.filter((d) => days.includes(d)), errors: { ...state.errors, workingDays: null } };
    }
    case 'addPhotos':
      return { ...state, photos: [...state.photos, ...action.photos].slice(0, MAX_PHOTOS) };
    case 'captionPhoto':
      return { ...state, photos: state.photos.map((p, i) => (i === action.index ? { ...p, caption: action.caption } : p)) };
    case 'removePhoto':
      return { ...state, photos: state.photos.filter((_, i) => i !== action.index) };
    default:
      return state;
  }
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------
function Progress({ step }) {
  const { t } = useLanguage();
  return (
    <div className="mb-6">
      <p className="mb-3 text-center font-bold text-green-800">{t('onboarding.stepOf', { step, total: STEPS.length })}</p>
      <ol className="grid grid-cols-5 gap-1.5 sm:gap-2">
        {STEPS.map((key, index) => {
          const n = index + 1;
          const done = n < step;
          const active = n === step;
          return (
            <li key={key} aria-current={active ? 'step' : undefined} className="flex flex-col items-center gap-1.5 text-center">
              <span className={`h-2 w-full rounded-full ${done ? 'bg-green-500' : active ? 'bg-green-800' : 'bg-neutral-200'}`} aria-hidden="true" />
              <span className={`t-caption sm:t-body-sm flex items-center gap-1 ${active ? 'font-bold text-green-800' : done ? 'text-green-700' : 'text-neutral-600'}`}>
                {done && <Check className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />}
                {t(`onboarding.steps.${key}`)}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StepHeading({ title, body, headingRef }) {
  return (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="t-heading-xl outline-none">{title}</h1>
      {body && <p className="mt-2 text-lg text-neutral-600">{body}</p>}
    </>
  );
}

function Field({ id, label, help, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="t-label block">{label}</label>
      {help && <p id={`${id}-help`} className="t-body-sm mt-1 text-neutral-600">{help}</p>}
      <div className="mt-2">{children}</div>
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

function PhotoPicker({ id, label, preview, onFile, capture, actionLabel, retakeLabel, error, aspect = 'aspect-[1.6/1]' }) {
  return (
    <div>
      <span className="t-label block">{label}</span>
      <label
        htmlFor={id}
        className={`mt-2 flex ${aspect} w-full cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border-2 border-dashed bg-white transition-colors focus-within:border-green-800 hover:border-green-500 hover:bg-green-50 ${
          error ? 'border-red-600 bg-red-50' : preview ? 'border-green-500' : 'border-neutral-300'
        }`}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="h-full w-full object-cover" />
        ) : (
          <>
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-800">
              <Camera className="h-7 w-7" aria-hidden="true" />
            </span>
            <span className="font-bold text-green-800">{actionLabel}</span>
          </>
        )}
        <input id={id} type="file" accept="image/*" capture={capture} className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </label>
      {preview && (
        <label htmlFor={id} className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-1.5 font-bold text-green-800 hover:underline">
          <Camera className="h-4 w-4" aria-hidden="true" /> {retakeLabel}
        </label>
      )}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function OnboardingPage() {
  const { t, isUrdu, tCategory, tCity, tSkill, tDay, tResponse, tTime, formatMoney } = useLanguage();
  const router = useRouter();
  const [state, dispatch] = useReducer(reducer, initialState);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [customSkill, setCustomSkill] = useState('');
  const [voiceOpen, setVoiceOpen] = useState(false);
  const headingRef = useRef(null);
  const previews = useRef([]);

  // Load the account, then any saved draft on top of it.
  useEffect(() => {
    let cancelled = false;
    api.getMe()
      .then(({ user }) => {
        if (cancelled || !user) return;
        let draft = {};
        try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}'); } catch { /* ignore bad draft */ }
        dispatch({
          type: 'merge',
          values: {
            displayName: user.name || '',
            phone: (user.phone || '').replace(/^\+92/, ''),
            city: user.city || '',
            ...Object.fromEntries(Object.entries(draft).filter(([key]) => DRAFT_FIELDS.includes(key))),
          },
        });
      })
      .catch((err) => !cancelled && setLoadError(err.message || t('onboarding.errors.load')))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save text answers as the worker goes.
  useEffect(() => {
    if (loading) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(Object.fromEntries(DRAFT_FIELDS.map((key) => [key, state[key]]))));
    } catch { /* storage full or blocked */ }
  }, [state, loading]);

  // New step: start at the top and announce the heading.
  useEffect(() => {
    if (loading) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    headingRef.current?.focus({ preventScroll: true });
  }, [state.step, loading]);

  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const preview = (file) => {
    const url = URL.createObjectURL(file);
    previews.current.push(url);
    return url;
  };
  const set = (field, value) => dispatch({ type: 'set', field, value });
  const fail = (errors) => {
    dispatch({ type: 'errors', errors });
    const first = Object.keys(errors)[0];
    document.getElementById(first)?.focus();
  };

  const selectedCategory = CATEGORIES.find((c) => c.id === state.primaryCategory);
  const market = MARKET_RATES[state.primaryCategory];

  // Voice-assisted profile: trade, skills, city, experience and rate are
  // asked aloud in Urdu and filled from the spoken answers.
  const voiceLanguage = isUrdu ? 'ur' : 'en';
  const listJoin = (items, lang) => items.join(lang === 'ur' ? '، ' : ', ');
  const voiceQuestions = [
    {
      id: 'category',
      field: 'category',
      prompt: {
        ur: 'آپ کون سا کام کرتے ہیں؟ جیسے بجلی کا کام، پلمبنگ، بڑھئی، صفائی، اے سی، یا فریج اور واشنگ مشین کی مرمت۔',
        en: 'What work do you do? For example electrical, plumbing, carpentry, cleaning, AC, or appliance repair.',
      },
      readback: (r) => {
        const category = CATEGORIES.find((c) => c.id === r.value);
        return { ur: tCategory(category?.name || r.value), en: category?.name || r.value };
      },
      accept: (r) => CATEGORIES.some((c) => c.id === r.value),
      apply: (r) => {
        if (r.value !== state.primaryCategory) {
          dispatch({ type: 'merge', values: { primaryCategory: r.value, skills: [], errors: { ...state.errors, primaryCategory: null } } });
        }
      },
    },
    {
      id: 'skills',
      field: 'skills',
      category: state.primaryCategory || undefined,
      prompt: {
        ur: 'آپ کون کون سے کام کر سکتے ہیں؟ کم از کم دو کام بتائیں۔',
        en: 'Which jobs can you do? Please name at least two.',
      },
      readback: (r) => ({ ur: listJoin((r.values || []).map((skill) => tSkill(skill)), 'ur'), en: listJoin(r.values || [], 'en') }),
      accept: (r) => (r.values || []).length > 0,
      apply: (r) => {
        (r.values || []).forEach((skill) => dispatch({ type: 'addSkill', skill }));
      },
    },
    {
      id: 'city',
      field: 'city',
      prompt: { ur: 'آپ کس شہر میں کام کرتے ہیں؟', en: 'Which city do you work in?' },
      readback: (r) => ({ ur: tCity(r.value), en: r.value }),
      apply: (r) => set('city', r.value),
    },
    {
      id: 'experience',
      field: 'experience',
      prompt: { ur: 'آپ کتنے سال سے یہ کام کر رہے ہیں؟', en: 'How many years have you been doing this work?' },
      readback: (r) => ({ ur: t(`onboarding.profile.exp.${r.value}`), en: t(`onboarding.profile.exp.${r.value}`) }),
      apply: (r) => set('yearsExperience', r.value),
    },
    {
      id: 'rate',
      field: 'amount',
      optional: true,
      prompt: {
        ur: 'ایک گھنٹے کے کام کے آپ کتنے روپے لیتے ہیں؟',
        en: 'How many rupees do you charge for one hour of work?',
      },
      readback: (r) => ({ ur: formatMoney(r.value), en: formatMoney(r.value) }),
      accept: (r) => r.value >= 100 && r.value <= 50000,
      apply: (r) => set('hourlyRate', String(r.value)),
    },
  ];

  // ---- validation per step -------------------------------------------------
  const validate = () => {
    const e = {};
    if (state.step === 1) {
      const name = state.displayName.trim();
      if (name.length < 3 || name.length > 60 || !NAME_PATTERN.test(name)) e.displayName = t('onboarding.errors.name');
      if (!state.city) e.city = t('onboarding.errors.city');
      if (!state.yearsExperience) e.yearsExperience = t('onboarding.errors.experience');
    }
    if (state.step === 2) {
      if (!state.primaryCategory) e.primaryCategory = t('onboarding.errors.category');
      if (state.skills.length < 2) e.skills = t('onboarding.errors.skills');
      const rate = Number(state.hourlyRate);
      if (!Number.isFinite(rate) || rate < 100 || rate > 50000) e.hourlyRate = t('onboarding.errors.rate');
    }
    if (state.step === 4) {
      if (!state.cnicFront) e.cnicFront = t('onboarding.identity.errFront');
      if (!state.cnicBack) e.cnicBack = t('onboarding.identity.errBack');
    }
    if (state.step === 5) {
      if (!state.workingDays.length) e.workingDays = t('onboarding.hours.errDays');
      const from = HOURS.indexOf(state.startTime);
      const to = HOURS.indexOf(state.endTime);
      if (from < 0 || to < 0) e.startTime = t('onboarding.hours.errTime');
      else if (to <= from) e.endTime = t('onboarding.hours.errOrder');
      if (!state.responseTime) e.responseTime = t('onboarding.hours.errResponse');
    }
    return e;
  };

  const finish = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const profile = new FormData();
      profile.append('name', state.displayName.trim());
      profile.append('bio', state.bio.trim());
      profile.append('city', state.city);
      profile.append('address', state.area.trim());
      profile.append('experience', state.yearsExperience === 'less-1' ? '0' : String(parseInt(state.yearsExperience, 10) || 1));
      if (state.avatar) profile.append('profilePicture', state.avatar);
      await api.updateWorkerProfile(profile);

      await api.updateSkills({
        skills: state.skills,
        serviceCategory: selectedCategory?.name || state.primaryCategory,
        hourlyRate: Number(state.hourlyRate),
      });

      for (const photo of state.photos) {
        const fd = new FormData();
        fd.append('image', photo.file);
        fd.append('title', photo.caption.trim() || t('portfolio.defaultCaption'));
        await api.addPortfolioItem(fd);
      }

      const cnic = new FormData();
      cnic.append('cnicFront', state.cnicFront);
      cnic.append('cnicBack', state.cnicBack);
      await api.uploadCnic(cnic);

      await api.updateAvailability({
        availability: buildAvailability(state.workingDays, state.startTime, state.endTime),
        responseTime: state.responseTime,
      });

      try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
      const intended = sessionStorage.getItem('signupIntendedUrl');
      sessionStorage.removeItem('signupIntendedUrl');
      router.push(intended?.startsWith('/jobs/') ? intended : '/worker/dashboard?welcome=true');
    } catch (err) {
      setSaveError(err.message || t('onboarding.errors.save'));
      setSaving(false);
    }
  };

  const next = (event) => {
    event.preventDefault();
    const errors = validate();
    if (Object.keys(errors).length) return fail(errors);
    if (state.step === STEPS.length) return finish();
    return dispatch({ type: 'step', step: state.step + 1 });
  };

  const addCustomSkill = () => {
    const skill = customSkill.trim().slice(0, 60);
    if (skill && !state.skills.includes(skill)) dispatch({ type: 'toggleSkill', skill });
    setCustomSkill('');
  };

  const pickImage = (field, previewField, file, maxMb = 5) => {
    if (file.size > maxMb * 1024 * 1024) return dispatch({ type: 'errors', errors: { ...state.errors, [field]: t('onboarding.errors.photoSize') } });
    dispatch({ type: 'merge', values: { [field]: file, [previewField]: preview(file), errors: { ...state.errors, [field]: null } } });
    return undefined;
  };

  const addPhotos = (files) => {
    const ok = Array.from(files).filter((f) => f.size <= 10 * 1024 * 1024);
    dispatch({ type: 'addPhotos', photos: ok.map((file) => ({ file, preview: preview(file), caption: '' })) });
  };

  const errorClass = (field) => (state.errors[field] ? '!border-red-600 bg-red-50' : '');
  const describedBy = (id, help) => [help && `${id}-help`, state.errors[id] && `${id}-error`].filter(Boolean).join(' ') || undefined;

  if (loading) {
    return (
      <AuthShell>
        <div className="w-full max-w-[720px] space-y-4" aria-busy="true" aria-label={t('common.loading')}>
          <div className="rr-skeleton h-10 rounded-full" />
          <div className="rr-skeleton h-[28rem] rounded-2xl" />
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="w-full max-w-[720px]">
        <Progress step={state.step} />

        {loadError && (
          <p role="alert" className="mb-4 rounded-2xl bg-red-50 p-4 font-bold text-red-800"><AutoText text={loadError} /></p>
        )}

        <VoiceRegistrationGuide
          open={voiceOpen}
          onClose={() => setVoiceOpen(false)}
          language={voiceLanguage}
          questions={voiceQuestions}
          onTypeInstead={() => setVoiceOpen(false)}
        />

        <AuthCard>
          <form onSubmit={next} noValidate>
            {/* STEP 1 — PROFILE ------------------------------------------------ */}
            {state.step === 1 && (
              <div>
                <StepHeading headingRef={headingRef} title={t('onboarding.profile.title')} body={t('onboarding.profile.body')} />

                <button
                  type="button"
                  onClick={() => setVoiceOpen(true)}
                  className="mt-6 flex w-full items-center gap-4 rounded-2xl bg-green-800 p-5 text-start text-white shadow-lg shadow-green-900/20 transition-colors hover:bg-green-900"
                >
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/15">
                    <Mic className="h-7 w-7" aria-hidden="true" />
                  </span>
                  <span className="flex-1">
                    <span className="t-heading-sm block text-white">{t('onboarding.voice.title')}</span>
                    <span className="mt-1 block text-green-50">{t('onboarding.voice.body')}</span>
                  </span>
                </button>

                <div className="mt-7 flex flex-col items-center gap-3 text-center sm:flex-row sm:text-start">
                  <label htmlFor="avatar" className="relative flex h-28 w-28 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-green-500 bg-green-50 focus-within:border-green-800">
                    {state.avatarPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={state.avatarPreview} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <User className="h-12 w-12 text-green-800" strokeWidth={1.5} aria-hidden="true" />
                    )}
                    <span className="absolute bottom-1 end-1 flex h-9 w-9 items-center justify-center rounded-full bg-green-800 text-white">
                      <Camera className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <input id="avatar" type="file" accept="image/*" capture="user" className="sr-only" onChange={(e) => e.target.files?.[0] && pickImage('avatar', 'avatarPreview', e.target.files[0])} />
                  </label>
                  <div>
                    <label htmlFor="avatar" className="inline-flex min-h-11 cursor-pointer items-center text-lg font-bold text-green-800 hover:underline">
                      {state.avatarPreview ? t('onboarding.profile.changePhoto') : t('onboarding.profile.photo')}
                    </label>
                    <p className="t-body-sm text-neutral-600">{t('onboarding.profile.photoHelp')}</p>
                    <FieldError id="avatar-error">{state.errors.avatar}</FieldError>
                  </div>
                </div>

                <div className="mt-7 space-y-6">
                  <Field id="displayName" label={t('onboarding.profile.name')} error={state.errors.displayName}>
                    <input
                      id="displayName"
                      type="text"
                      autoComplete="name"
                      value={state.displayName}
                      onChange={(e) => set('displayName', e.target.value)}
                      aria-invalid={Boolean(state.errors.displayName)}
                      aria-describedby={describedBy('displayName')}
                      className={`${fieldClass} ${errorClass('displayName')}`}
                    />
                  </Field>

                  <div className="grid gap-6 sm:grid-cols-2">
                    <Field id="city" label={t('onboarding.profile.city')} error={state.errors.city}>
                      <select
                        id="city"
                        value={state.city}
                        onChange={(e) => set('city', e.target.value)}
                        aria-invalid={Boolean(state.errors.city)}
                        aria-describedby={describedBy('city')}
                        className={`${fieldClass} ${errorClass('city')}`}
                      >
                        <option value="">{t('onboarding.profile.chooseCity')}</option>
                        {CITIES.map((c) => <option key={c} value={c}>{tCity(c)}</option>)}
                      </select>
                    </Field>
                    <Field id="area" label={<>{t('onboarding.profile.area')} <span className="font-normal text-neutral-600">({t('common.optional')})</span></>}>
                      <input
                        id="area"
                        type="text"
                        value={state.area}
                        onChange={(e) => set('area', e.target.value)}
                        placeholder={t('onboarding.profile.areaPlaceholder')}
                        className={fieldClass}
                      />
                    </Field>
                  </div>

                  <fieldset>
                    <legend className="t-label">{t('onboarding.profile.experience')}</legend>
                    <div id="yearsExperience" tabIndex={-1} className="mt-3 flex flex-wrap gap-2 outline-none">
                      {EXPERIENCE.map((value) => (
                        <Chip key={value} selected={state.yearsExperience === value} onClick={() => set('yearsExperience', value)}>
                          {t(`onboarding.profile.exp.${value}`)}
                        </Chip>
                      ))}
                    </div>
                    <FieldError id="yearsExperience-error">{state.errors.yearsExperience}</FieldError>
                  </fieldset>

                  <Field id="bio" label={<>{t('onboarding.profile.about')} <span className="font-normal text-neutral-600">({t('common.optional')})</span></>} help={t('onboarding.profile.aboutHelp')}>
                    <ul className="mb-3 flex flex-wrap gap-2">
                      {t('onboarding.profile.aboutPhrases').map((phrase) => (
                        <li key={phrase}>
                          <button
                            type="button"
                            onClick={() => set('bio', (state.bio.trim() ? `${state.bio.trim()} ${phrase}` : phrase).slice(0, 500))}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-green-50 px-3 py-2 text-start font-bold text-green-800 hover:bg-green-100"
                          >
                            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" /> {phrase}
                          </button>
                        </li>
                      ))}
                    </ul>
                    <textarea
                      id="bio"
                      rows={4}
                      maxLength={500}
                      value={state.bio}
                      onChange={(e) => set('bio', e.target.value)}
                      placeholder={t('onboarding.profile.aboutPlaceholder')}
                      aria-describedby="bio-help"
                      className={`${textareaClass} resize-y`}
                    />
                    <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
                      <VoiceInputButton onText={(text) => set('bio', (state.bio.trim() ? `${state.bio.trim()} ${text}` : text).slice(0, 500))} />
                      <span className="font-latin t-caption text-neutral-500">{state.bio.length} / 500</span>
                    </div>
                  </Field>

                  <Field id="phone" label={t('onboarding.profile.phone')} help={t('onboarding.profile.phoneHelp')}>
                    <div dir="ltr" className="flex h-14 overflow-hidden rounded-2xl border-2 border-neutral-200 bg-neutral-50 text-neutral-600">
                      <span className="font-latin flex items-center border-e-2 border-neutral-200 px-4 text-lg font-bold">+92</span>
                      <input id="phone" type="tel" readOnly value={state.phone} aria-describedby="phone-help" className="font-latin min-w-0 flex-1 bg-transparent px-4 text-lg outline-none" />
                    </div>
                  </Field>
                </div>
              </div>
            )}

            {/* STEP 2 — SKILLS ------------------------------------------------- */}
            {state.step === 2 && (
              <div>
                <StepHeading headingRef={headingRef} title={t('onboarding.skills.title')} body={t('onboarding.skills.body')} />

                <fieldset className="mt-7">
                  <legend className="t-label">{t('onboarding.skills.category')}</legend>
                  <div id="primaryCategory" tabIndex={-1} className="mt-3 grid grid-cols-2 gap-3 outline-none sm:grid-cols-3">
                    {CATEGORIES.map((category) => {
                      const selected = state.primaryCategory === category.id;
                      return (
                        <button
                          key={category.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            if (!selected) dispatch({ type: 'merge', values: { primaryCategory: category.id, skills: [], errors: { ...state.errors, primaryCategory: null } } });
                          }}
                          className={`relative flex min-h-[120px] flex-col items-start gap-2 rounded-2xl border-2 p-4 text-start transition-colors ${
                            selected ? 'border-green-500 bg-green-50' : 'border-neutral-300 bg-white hover:bg-neutral-50'
                          }`}
                        >
                          <span className={`flex h-11 w-11 items-center justify-center rounded-full ${selected ? 'bg-green-800 text-white' : 'bg-green-50 text-green-800'}`}>
                            <CategoryIcon category={category.name} className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <span className="font-bold sm:text-lg">{tCategory(category.name)}</span>
                          <span className="t-body-sm text-neutral-600">{t(`categories.desc.${category.name}`)}</span>
                          {selected && <CheckCircle2 className="absolute end-3 top-3 h-6 w-6 text-green-700" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                  <FieldError id="primaryCategory-error">{state.errors.primaryCategory}</FieldError>
                </fieldset>

                {selectedCategory && (
                  <fieldset className="mt-7">
                    <legend className="t-label">{t('onboarding.skills.skills')}</legend>
                    <p className="t-body-sm mt-1 text-neutral-600">{t('onboarding.skills.skillsHelp')}</p>
                    <div id="skills" tabIndex={-1} className="mt-3 flex flex-wrap gap-2 outline-none">
                      {[...new Set([...selectedCategory.skills, ...state.skills])].map((skill) => (
                        <Chip key={skill} selected={state.skills.includes(skill)} onClick={() => dispatch({ type: 'toggleSkill', skill })}>
                          {tSkill(skill)}
                        </Chip>
                      ))}
                    </div>
                    <FieldError id="skills-error">{state.errors.skills}</FieldError>
                    <div className="mt-4">
                      <label htmlFor="customSkill" className="font-bold">{t('onboarding.skills.custom')}</label>
                      <div className="mt-2 flex gap-2">
                        <input
                          id="customSkill"
                          type="text"
                          value={customSkill}
                          onChange={(e) => setCustomSkill(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomSkill(); } }}
                          placeholder={t('onboarding.skills.customPlaceholder')}
                          className={fieldClass}
                        />
                        <Button variant="quiet" icon={Plus} onClick={addCustomSkill} disabled={!customSkill.trim()}>{t('onboarding.skills.add')}</Button>
                      </div>
                    </div>
                  </fieldset>
                )}

                <div className="mt-7">
                  <Field id="hourlyRate" label={t('onboarding.skills.rate')} help={t('onboarding.skills.rateHelp')} error={state.errors.hourlyRate}>
                    <div className="relative">
                      <span className="font-latin pointer-events-none absolute inset-y-0 start-4 flex items-center text-lg font-bold text-neutral-600" lang="en">Rs</span>
                      <input
                        id="hourlyRate"
                        type="text"
                        inputMode="numeric"
                        value={state.hourlyRate}
                        onChange={(e) => set('hourlyRate', e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="1500"
                        aria-invalid={Boolean(state.errors.hourlyRate)}
                        aria-describedby={describedBy('hourlyRate', true)}
                        className={`${fieldClass} font-latin ps-14 font-bold ${errorClass('hourlyRate')}`}
                      />
                    </div>
                  </Field>
                  {market && (
                    <p className="mt-3 flex items-start gap-2 rounded-2xl bg-green-50 p-4 text-green-800">
                      <TrendingUp className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                      {t('onboarding.skills.market', { min: formatMoney(market.min), max: formatMoney(market.max) })}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* STEP 3 — PHOTOS ------------------------------------------------- */}
            {state.step === 3 && (
              <div>
                <StepHeading headingRef={headingRef} title={t('onboarding.photos.title')} body={t('onboarding.photos.body')} />

                {state.photos.length < MAX_PHOTOS && (
                  <label htmlFor="photos" className="mt-7 flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-neutral-300 bg-white p-6 text-center transition-colors focus-within:border-green-800 hover:border-green-500 hover:bg-green-50">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-800">
                      <ImagePlus className="h-7 w-7" aria-hidden="true" />
                    </span>
                    <span className="text-lg font-bold text-green-800">{t('onboarding.photos.add')}</span>
                    <span className="t-body-sm text-neutral-600">{t('onboarding.photos.hint')}</span>
                    <input id="photos" type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { addPhotos(e.target.files || []); e.target.value = ''; }} />
                  </label>
                )}

                {state.photos.length > 0 && (
                  <>
                    <p className="mt-6 font-bold text-neutral-700" aria-live="polite">{t('onboarding.photos.count', { count: state.photos.length })}</p>
                    <ul className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {state.photos.map((photo, index) => (
                        <li key={photo.preview} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
                          <div className="relative aspect-[4/3] bg-neutral-75">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={photo.preview} alt="" className="h-full w-full object-cover" />
                            <button
                              type="button"
                              onClick={() => dispatch({ type: 'removePhoto', index })}
                              aria-label={t('onboarding.photos.remove', { n: index + 1 })}
                              className="absolute end-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-white text-red-600 shadow-medium hover:bg-red-50"
                            >
                              <Trash2 className="h-5 w-5" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="p-3">
                            <label htmlFor={`caption-${index}`} className="sr-only">{t('onboarding.photos.caption')}</label>
                            <input
                              id={`caption-${index}`}
                              type="text"
                              maxLength={80}
                              value={photo.caption}
                              onChange={(e) => dispatch({ type: 'captionPhoto', index, caption: e.target.value })}
                              placeholder={t('onboarding.photos.caption')}
                              className="h-12 w-full rounded-xl border-2 border-neutral-300 px-3 outline-none focus:border-green-800"
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {state.photos.length === 0 && (
                  <button type="button" onClick={() => dispatch({ type: 'step', step: 4 })} className="mt-5 inline-flex min-h-11 w-full items-center justify-center font-bold text-neutral-600 hover:text-green-800 hover:underline">
                    {t('onboarding.photos.skip')}
                  </button>
                )}
              </div>
            )}

            {/* STEP 4 — CNIC --------------------------------------------------- */}
            {state.step === 4 && (
              <div>
                <StepHeading headingRef={headingRef} title={t('onboarding.identity.title')} body={t('onboarding.identity.body')} />

                <p className="mt-6 flex items-start gap-3 rounded-2xl bg-blue-50 p-4 text-blue-800">
                  <Lock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> {t('onboarding.identity.safe')}
                </p>

                <div className="mt-6 grid gap-6 sm:grid-cols-2">
                  <PhotoPicker
                    id="cnicFront"
                    label={t('onboarding.identity.front')}
                    preview={state.cnicFrontPreview}
                    capture="environment"
                    actionLabel={t('onboarding.identity.take')}
                    retakeLabel={t('onboarding.identity.retake')}
                    error={state.errors.cnicFront}
                    onFile={(file) => pickImage('cnicFront', 'cnicFrontPreview', file)}
                  />
                  <PhotoPicker
                    id="cnicBack"
                    label={t('onboarding.identity.back')}
                    preview={state.cnicBackPreview}
                    capture="environment"
                    actionLabel={t('onboarding.identity.take')}
                    retakeLabel={t('onboarding.identity.retake')}
                    error={state.errors.cnicBack}
                    onFile={(file) => pickImage('cnicBack', 'cnicBackPreview', file)}
                  />
                </div>

                <ul className="mt-6 space-y-2">
                  {['tipCorners', 'tipClear', 'tipOriginal'].map((tip) => (
                    <li key={tip} className="flex items-center gap-2 text-neutral-700">
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-green-600" aria-hidden="true" /> {t(`onboarding.identity.${tip}`)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* STEP 5 — HOURS -------------------------------------------------- */}
            {state.step === 5 && (
              <div>
                <StepHeading headingRef={headingRef} title={t('onboarding.hours.title')} body={t('onboarding.hours.body')} />

                <fieldset className="mt-7">
                  <legend className="t-label">{t('onboarding.hours.days')}</legend>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="quiet" size="md" onClick={() => set('workingDays', [...DAYS_OF_WEEK])}>{t('onboarding.hours.everyday')}</Button>
                    <Button variant="quiet" size="md" onClick={() => set('workingDays', DAYS_OF_WEEK.slice(0, 6))}>{t('onboarding.hours.weekdays')}</Button>
                  </div>
                  <div id="workingDays" tabIndex={-1} className="mt-3 flex flex-wrap gap-2 outline-none">
                    {DAYS_OF_WEEK.map((day) => (
                      <Chip key={day} selected={state.workingDays.includes(day)} onClick={() => dispatch({ type: 'toggleDay', day })}>
                        {tDay(day)}
                      </Chip>
                    ))}
                  </div>
                  <FieldError id="workingDays-error">{state.errors.workingDays}</FieldError>
                </fieldset>

                <div className="mt-7 grid gap-6 sm:grid-cols-2">
                  <Field id="startTime" label={t('onboarding.hours.from')} error={state.errors.startTime}>
                    <select id="startTime" value={state.startTime} onChange={(e) => set('startTime', e.target.value)} aria-describedby={describedBy('startTime')} className={`${fieldClass} ${errorClass('startTime')}`}>
                      <option value="">{t('onboarding.hours.chooseTime')}</option>
                      {HOURS.map((hour) => <option key={hour} value={hour}>{tTime(hour)}</option>)}
                    </select>
                  </Field>
                  <Field id="endTime" label={t('onboarding.hours.to')} error={state.errors.endTime}>
                    <select id="endTime" value={state.endTime} onChange={(e) => set('endTime', e.target.value)} aria-describedby={describedBy('endTime')} className={`${fieldClass} ${errorClass('endTime')}`}>
                      <option value="">{t('onboarding.hours.chooseTime')}</option>
                      {HOURS.map((hour) => <option key={hour} value={hour}>{tTime(hour)}</option>)}
                    </select>
                  </Field>
                </div>

                <fieldset className="mt-7">
                  <legend className="t-label">{t('onboarding.hours.response')}</legend>
                  <div id="responseTime" tabIndex={-1} className="mt-3 flex flex-wrap gap-2 outline-none">
                    {RESPONSE_TIMES.map((time) => (
                      <Chip key={time} selected={state.responseTime === time} onClick={() => set('responseTime', time)}>
                        {tResponse(time)}
                      </Chip>
                    ))}
                  </div>
                  <FieldError id="responseTime-error">{state.errors.responseTime}</FieldError>
                </fieldset>

                {state.workingDays.length > 0 && state.startTime && state.endTime && (
                  <div className="mt-7 flex items-start gap-3 rounded-2xl bg-green-50 p-5 text-green-800">
                    <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-bold">{t('onboarding.hours.ready')}</p>
                      <p className="mt-1">
                        {t('onboarding.hours.summary', {
                          days: state.workingDays.map(tDay).join(isUrdu ? '، ' : ', '),
                          from: tTime(state.startTime),
                          to: tTime(state.endTime),
                        })}
                      </p>
                    </div>
                  </div>
                )}

                {saveError && (
                  <p role="alert" className="mt-6 rounded-2xl bg-red-50 p-4 font-bold text-red-800"><AutoText text={saveError} /></p>
                )}
              </div>
            )}

            {/* Navigation ------------------------------------------------------ */}
            <div className="mt-8 flex flex-col-reverse gap-3 border-t border-neutral-200 pt-6 sm:flex-row">
              {state.step > 1 && (
                <Button variant="secondary" icon={ArrowLeft} disabled={saving} onClick={() => dispatch({ type: 'step', step: state.step - 1 })}>
                  {t('onboarding.back')}
                </Button>
              )}
              <Button type="submit" full className="sm:flex-1" isLoading={saving}>
                {state.step === STEPS.length ? (saving ? t('onboarding.finishing') : t('onboarding.finish')) : t('onboarding.next')}
                {!saving && <ArrowRight className="h-5 w-5" aria-hidden="true" />}
              </Button>
            </div>
            <p className="t-body-sm mt-4 text-center text-neutral-600">{t('onboarding.saved')}</p>
          </form>
        </AuthCard>
      </div>
    </AuthShell>
  );
}
