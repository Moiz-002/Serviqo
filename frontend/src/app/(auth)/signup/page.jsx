'use client';

import { useEffect, useReducer, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, Check, CheckCircle2, Circle, ClipboardList, Eye, EyeOff, Mic, RotateCcw, ShieldCheck, Wrench } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import { AuthShell, AuthCard, FieldError } from '@/components/auth/AuthShell';
import { OtpInput } from '@/components/auth/OtpInput';
import Button from '@/components/ui/Button';
import { fieldClass } from '@/components/ui/Chip';
import AutoText from '@/components/i18n/AutoText';
import VoiceRegistrationGuide from '@/components/auth/VoiceRegistrationGuide';

// Step order: who you are first, so the rest can speak to you.
const STEPS = ['role', 'details', 'password', 'verify'];

const initialState = {
  step: 1,
  role: null,
  fullName: '',
  phone: '',
  email: '',
  password: '',
  confirmPassword: '',
  showPassword: false,
  errors: {},
  isLoading: false,
  userId: null,
  timeLeft: 59,
};

function reducer(state, action) {
  switch (action.type) {
    case 'field':
      return { ...state, [action.field]: action.value, errors: { ...state.errors, [action.field]: null, general: null } };
    case 'errors':
      return { ...state, errors: action.errors };
    case 'step':
      return { ...state, step: action.step, errors: {} };
    case 'loading':
      return { ...state, isLoading: action.value };
    case 'merge':
      return { ...state, ...action.values, errors: {} };
    case 'tick':
      return { ...state, timeLeft: Math.max(0, state.timeLeft - 1) };
    case 'resetTimer':
      return { ...state, timeLeft: 59 };
    default:
      return state;
  }
}

// Letters from any script (so Urdu names work), spaces, dots, apostrophes and hyphens.
const NAME_PATTERN = /^[\p{L}\p{M}\s.'-]+$/u;
const SPECIAL = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/;

// Voice sign-up: the worker never has to type or remember a password; they
// sign in later with a WhatsApp code. The account still gets a strong one.
function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint32Array(14);
  window.crypto.getRandomValues(bytes);
  const body = Array.from(bytes, (n) => alphabet[n % alphabet.length]).join('');
  return `Sq${body}#7`;
}

const spacedDigits = (digits) => digits.split('').join(' ');

const passwordRules = (password) => [
  { key: 'length', ok: password.length >= 8 },
  { key: 'upper', ok: /[A-Z]/.test(password) },
  { key: 'number', ok: /[0-9]/.test(password) },
  { key: 'special', ok: SPECIAL.test(password) },
];

function PasswordChecklist({ password }) {
  const { t } = useLanguage();
  const rules = passwordRules(password);
  return (
    <div id="password-rules" className="mt-3 rounded-2xl bg-neutral-50 p-4">
      <p className="font-bold">{t('auth.password.rulesTitle')}</p>
      <ul className="mt-2 space-y-1.5">
        {rules.map(({ key, ok }) => (
          <li key={key} className={`flex items-center gap-2 ${ok ? 'font-bold text-green-700' : 'text-neutral-600'}`}>
            {ok ? <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Circle className="h-5 w-5 shrink-0 text-neutral-300" aria-hidden="true" />}
            {t(`auth.password.${key}`)}
            <span className="sr-only">{ok ? '✓' : ''}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Steps({ current }) {
  const { t } = useLanguage();
  return (
    <ol className="mb-6 grid grid-cols-4 gap-2" aria-label={`${current} / ${STEPS.length}`}>
      {STEPS.map((key, index) => {
        const n = index + 1;
        const done = n < current;
        const active = n === current;
        return (
          <li key={key} aria-current={active ? 'step' : undefined} className="flex flex-col items-center gap-1.5 text-center">
            <span
              className={`flex h-10 w-10 items-center justify-center rounded-full border-2 font-latin font-bold ${
                done ? 'border-green-500 bg-green-500 text-green-900' : active ? 'border-green-800 bg-green-800 text-white' : 'border-neutral-300 bg-white text-neutral-600'
              }`}
            >
              {done ? <Check className="h-5 w-5" aria-hidden="true" /> : n}
            </span>
            <span className={`t-body-sm ${active ? 'font-bold text-green-800' : 'text-neutral-600'}`}>{t(`auth.signup.steps.${key}`)}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default function SignupPage() {
  const { t, locale } = useLanguage();
  const router = useRouter();
  const [state, dispatch] = useReducer(reducer, initialState);
  const headingRef = useRef(null);
  const voiceLanguage = locale === 'en' ? 'en' : 'ur';
  // details | code | null
  const [voiceMode, setVoiceMode] = useState(null);
  const [voiceSignup, setVoiceSignup] = useState(false);
  const voiceAnswers = useRef({});

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedRole = params.get('role');
    const intendedUrl = params.get('intendedUrl');
    if (requestedRole === 'customer' || requestedRole === 'worker') {
      dispatch({ type: 'field', field: 'role', value: requestedRole });
    }
    if (intendedUrl?.startsWith('/') && !intendedUrl.startsWith('//')) {
      sessionStorage.setItem('signupIntendedUrl', intendedUrl);
    }
  }, []);

  // Move focus to each new step's heading so screen readers announce it.
  useEffect(() => {
    headingRef.current?.focus();
  }, [state.step]);

  useEffect(() => {
    if (state.step !== 4 || state.timeLeft <= 0) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'tick' }), 1000);
    return () => clearTimeout(timer);
  }, [state.step, state.timeLeft]);

  const set = (field, value) => dispatch({ type: 'field', field, value });
  const fail = (errors) => {
    dispatch({ type: 'errors', errors });
    const first = Object.keys(errors)[0];
    if (first) document.getElementById(first)?.focus();
  };

  const validateDetails = () => {
    const errors = {};
    const name = state.fullName.trim();
    if (!name) errors.fullName = t('auth.signup.errors.nameRequired');
    else if (name.length < 3) errors.fullName = t('auth.signup.errors.nameShort');
    else if (!NAME_PATTERN.test(name)) errors.fullName = t('auth.signup.errors.nameInvalid');
    if (!state.phone) errors.phone = t('auth.signup.errors.phoneRequired');
    else if (!/^3\d{9}$/.test(state.phone)) errors.phone = t('auth.signup.errors.phoneInvalid');
    if (state.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email)) errors.email = t('auth.signup.errors.emailInvalid');
    return errors;
  };

  const validatePassword = () => {
    const errors = {};
    if (!state.password) errors.password = t('auth.signup.errors.passwordRequired');
    else if (passwordRules(state.password).some((r) => !r.ok)) errors.password = t('auth.signup.errors.passwordWeak');
    if (!state.confirmPassword) errors.confirmPassword = t('auth.signup.errors.confirmRequired');
    else if (state.password !== state.confirmPassword) errors.confirmPassword = t('auth.signup.errors.mismatch');
    return errors;
  };

  const createAccount = async (overrides = {}) => {
    const name = overrides.name ?? state.fullName.trim();
    const phone = overrides.phone ?? state.phone;
    dispatch({ type: 'loading', value: true });
    try {
      const data = await api.signup({
        name,
        phone: `+92${phone}`,
        email: overrides.email ?? (state.email || undefined),
        role: overrides.role ?? state.role,
        password: overrides.password ?? state.password,
      });
      set('userId', data.userId);
      localStorage.setItem('pendingUserId', data.userId);
      localStorage.setItem('pendingPhone', `+92${phone}`);
      if (data.otp) localStorage.setItem('devOtp', data.otp);
      dispatch({ type: 'step', step: 4 });
    } catch (err) {
      dispatch({ type: 'errors', errors: { general: err.message } });
    } finally {
      dispatch({ type: 'loading', value: false });
    }
  };

  const next = async (event) => {
    event?.preventDefault();
    if (state.step === 1) {
      if (!state.role) return fail({ role: t('auth.signup.errors.roleRequired') });
      return dispatch({ type: 'step', step: 2 });
    }
    if (state.step === 2) {
      const errors = validateDetails();
      if (Object.keys(errors).length) return fail(errors);
      dispatch({ type: 'loading', value: true });
      try {
        const { phoneAvailable, emailAvailable } = await api.checkAvailability({ phone: `+92${state.phone}`, email: state.email || undefined });
        const taken = {};
        if (!phoneAvailable) taken.phone = t('auth.signup.errors.phoneTaken');
        if (!emailAvailable) taken.email = t('auth.signup.errors.emailTaken');
        if (Object.keys(taken).length) return fail(taken);
        dispatch({ type: 'step', step: 3 });
      } catch {
        dispatch({ type: 'errors', errors: { general: t('auth.signup.errors.availability') } });
      } finally {
        dispatch({ type: 'loading', value: false });
      }
      return undefined;
    }
    if (state.step === 3) {
      const errors = validatePassword();
      if (Object.keys(errors).length) return fail(errors);
      return createAccount();
    }
    return undefined;
  };

  // Voice sign-up finished asking: check the number, then create the account.
  const finishVoiceDetails = async () => {
    const { name, phone } = voiceAnswers.current;
    setVoiceMode(null);
    if (!name || !phone) return;
    const password = generatePassword();
    dispatch({ type: 'merge', values: { role: 'worker', fullName: name, phone, password, confirmPassword: password } });
    dispatch({ type: 'loading', value: true });
    try {
      const { phoneAvailable } = await api.checkAvailability({ phone: `+92${phone}` });
      if (!phoneAvailable) {
        dispatch({ type: 'step', step: 2 });
        fail({ phone: t('auth.signup.errors.phoneTaken') });
        dispatch({ type: 'loading', value: false });
        return;
      }
    } catch {
      dispatch({ type: 'step', step: 2 });
      dispatch({ type: 'errors', errors: { general: t('auth.signup.errors.availability') } });
      dispatch({ type: 'loading', value: false });
      return;
    }
    setVoiceSignup(true);
    await createAccount({ name, phone, password, role: 'worker', email: undefined });
  };

  const voiceDetailQuestions = [
    {
      id: 'name',
      field: 'name',
      prompt: {
        ur: 'السلام علیکم! سرویقو میں خوش آمدید۔ اپنا پورا نام بتائیں۔',
        en: 'Welcome to Serviqo! Please say your full name.',
      },
      readback: (r) => ({ ur: r.value, en: r.value }),
      accept: (r) => typeof r.value === 'string' && r.value.trim().length >= 3 && NAME_PATTERN.test(r.value.trim()),
      apply: (r) => { voiceAnswers.current.name = r.value.trim(); set('fullName', r.value.trim()); },
    },
    {
      id: 'phone',
      field: 'phone',
      prompt: {
        ur: 'اپنا موبائل نمبر بولیں، جیسے صفر تین سو، ایک دو تین، چار پانچ چھ سات۔ اسی نمبر پر واٹس ایپ کوڈ آئے گا۔',
        en: 'Say your mobile number, for example zero three hundred, one two three, four five six seven. We will send a WhatsApp code to it.',
      },
      readback: (r) => ({ ur: `0${spacedDigits(r.value)}`, en: `0${spacedDigits(r.value)}` }),
      apply: (r) => { voiceAnswers.current.phone = r.value; set('phone', r.value); },
    },
  ];

  const voiceCodeQuestions = [
    {
      id: 'code',
      field: 'code',
      prompt: {
        ur: 'واٹس ایپ پر آنے والا چھ ہندسوں کا کوڈ بولیں۔',
        en: 'Say the six-digit code we sent you on WhatsApp.',
      },
      readback: (r) => ({ ur: spacedDigits(r.value), en: spacedDigits(r.value) }),
      accept: (r) => /^\d{6}$/.test(r.value || ''),
      apply: (r) => { voiceAnswers.current.code = r.value; },
    },
  ];

  const verify = async (otp) => {
    const userId = state.userId || localStorage.getItem('pendingUserId');
    if (!userId) return dispatch({ type: 'errors', errors: { otp: t('auth.signup.errors.session') } });
    dispatch({ type: 'loading', value: true });
    try {
      const data = await api.verifyOtp({ userId, otp });
      ['pendingUserId', 'pendingPhone', 'devOtp'].forEach((key) => localStorage.removeItem(key));
      const role = data.user?.role || state.role;
      if (role === 'worker') {
        api.navigateAfterAuth('/onboarding');
      } else {
        const intended = sessionStorage.getItem('signupIntendedUrl');
        sessionStorage.removeItem('signupIntendedUrl');
        api.navigateAfterAuth(intended?.startsWith('/customer/') ? intended : '/customer/dashboard');
      }
    } catch (err) {
      dispatch({ type: 'errors', errors: { otp: err.message || t('auth.signup.errors.code') } });
      dispatch({ type: 'loading', value: false });
    }
    return undefined;
  };

  const resend = async () => {
    dispatch({ type: 'resetTimer' });
    const userId = state.userId || localStorage.getItem('pendingUserId');
    if (!userId) return;
    try {
      const data = await api.resendOtp({ userId });
      if (data.otp) localStorage.setItem('devOtp', data.otp);
    } catch (err) {
      dispatch({ type: 'errors', errors: { otp: err.message } });
    }
  };

  const errorClass = (field) => (state.errors[field] ? '!border-red-600 bg-red-50' : '');
  const heading = (title, body) => (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="t-heading-xl outline-none">{title}</h1>
      {body && <p className="mt-2 text-lg text-neutral-600">{body}</p>}
    </>
  );

  return (
    <AuthShell>
      <div className="w-full max-w-[560px]">
        <Steps current={state.step} />
        <AuthCard>
          <form onSubmit={next} noValidate>
            {state.step === 1 && (
              <fieldset>
                <legend className="w-full">{heading(t('auth.signup.roleTitle'), t('auth.signup.roleBody'))}</legend>
                <div id="role" tabIndex={-1} className="mt-6 grid gap-3 outline-none">
                  {[
                    { id: 'worker', Icon: Wrench, title: t('auth.signup.workerTitle'), body: t('auth.signup.workerBody') },
                    { id: 'customer', Icon: ClipboardList, title: t('auth.signup.customerTitle'), body: t('auth.signup.customerBody') },
                  ].map(({ id, Icon, title, body }) => {
                    const selected = state.role === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => set('role', id)}
                        className={`flex w-full items-center gap-4 rounded-3xl border-2 p-5 text-start transition-colors ${
                          selected ? 'border-green-500 bg-green-50' : 'border-neutral-300 bg-white hover:bg-neutral-50'
                        }`}
                      >
                        <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full ${selected ? 'bg-green-800 text-white' : 'bg-green-50 text-green-800'}`}>
                          <Icon className="h-7 w-7" aria-hidden="true" />
                        </span>
                        <span className="flex-1">
                          <span className="t-heading-sm block">{title}</span>
                          <span className="mt-1 block text-neutral-600">{body}</span>
                        </span>
                        {selected && <CheckCircle2 className="h-7 w-7 shrink-0 text-green-700" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                <FieldError id="role-error">{state.errors.role}</FieldError>
                {state.role !== 'customer' && (
                  <button
                    type="button"
                    onClick={() => { set('role', 'worker'); voiceAnswers.current = {}; setVoiceMode('details'); }}
                    className="mt-5 flex w-full items-center gap-4 rounded-3xl bg-green-800 p-5 text-start text-white shadow-lg shadow-green-900/20 transition-colors hover:bg-green-900"
                  >
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/15">
                      <Mic className="h-7 w-7" aria-hidden="true" />
                    </span>
                    <span className="flex-1">
                      <span className="t-heading-sm block text-white">{t('auth.signup.voiceTitle')}</span>
                      <span className="mt-1 block text-green-50">{t('auth.signup.voiceBody')}</span>
                    </span>
                  </button>
                )}
              </fieldset>
            )}

            {state.step === 2 && (
              <div>
                {heading(t('auth.signup.detailsTitle'), t('auth.signup.detailsBody'))}
                <div className="mt-6 space-y-5">
                  <div>
                    <label htmlFor="fullName" className="t-label block">{t('auth.signup.name')}</label>
                    <input
                      id="fullName"
                      type="text"
                      autoComplete="name"
                      placeholder={t('auth.signup.namePlaceholder')}
                      value={state.fullName}
                      onChange={(e) => set('fullName', e.target.value)}
                      aria-invalid={Boolean(state.errors.fullName)}
                      aria-describedby={state.errors.fullName ? 'fullName-error' : undefined}
                      className={`${fieldClass} mt-2 ${errorClass('fullName')}`}
                    />
                    <FieldError id="fullName-error">{state.errors.fullName}</FieldError>
                  </div>

                  <div>
                    <label htmlFor="phone" className="t-label block">{t('auth.signup.phone')}</label>
                    <p id="phone-help" className="t-body-sm mt-1 text-neutral-600">{t('auth.signup.phoneHelp')}</p>
                    <div dir="ltr" className={`mt-2 flex h-14 overflow-hidden rounded-2xl border-2 border-neutral-300 bg-white focus-within:border-green-800 ${errorClass('phone')}`}>
                      <span className="font-latin flex items-center border-e-2 border-neutral-300 bg-neutral-50 px-4 text-lg font-bold">+92</span>
                      <input
                        id="phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        placeholder="300 1234567"
                        value={state.phone}
                        onChange={(e) => {
                          let digits = e.target.value.replace(/\D/g, '');
                          if (digits.startsWith('92')) digits = digits.slice(2);
                          if (digits.startsWith('0')) digits = digits.slice(1);
                          set('phone', digits.slice(0, 10));
                        }}
                        aria-invalid={Boolean(state.errors.phone)}
                        aria-describedby={`phone-help${state.errors.phone ? ' phone-error' : ''}`}
                        className="font-latin min-w-0 flex-1 bg-transparent px-4 text-lg outline-none"
                      />
                    </div>
                    <FieldError id="phone-error">{state.errors.phone}</FieldError>
                  </div>

                  <div>
                    <label htmlFor="email" className="t-label block">
                      {t('auth.signup.email')} <span className="font-normal text-neutral-600">({t('common.optional')})</span>
                    </label>
                    <input
                      id="email"
                      type="email"
                      dir="ltr"
                      autoComplete="email"
                      placeholder="name@example.com"
                      value={state.email}
                      onChange={(e) => set('email', e.target.value.trim())}
                      aria-invalid={Boolean(state.errors.email)}
                      aria-describedby={state.errors.email ? 'email-error' : undefined}
                      className={`${fieldClass} mt-2 text-start ${errorClass('email')}`}
                    />
                    <FieldError id="email-error">{state.errors.email}</FieldError>
                  </div>
                </div>
              </div>
            )}

            {state.step === 3 && (
              <div>
                {heading(t('auth.signup.passwordTitle'), t('auth.signup.passwordBody'))}
                <div className="mt-6 space-y-5">
                  <div>
                    <label htmlFor="password" className="t-label block">{t('auth.signup.password')}</label>
                    <div className="relative mt-2">
                      <input
                        id="password"
                        type={state.showPassword ? 'text' : 'password'}
                        dir="ltr"
                        autoComplete="new-password"
                        placeholder={t('auth.signup.passwordPlaceholder')}
                        value={state.password}
                        onChange={(e) => set('password', e.target.value)}
                        aria-invalid={Boolean(state.errors.password)}
                        aria-describedby={`password-rules${state.errors.password ? ' password-error' : ''}`}
                        className={`${fieldClass} pe-14 text-start ${errorClass('password')}`}
                      />
                      <button
                        type="button"
                        onClick={() => set('showPassword', !state.showPassword)}
                        aria-label={state.showPassword ? t('auth.login.hidePassword') : t('auth.login.showPassword')}
                        aria-pressed={state.showPassword}
                        className="absolute inset-y-0 end-1 my-auto flex h-12 w-12 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-75"
                      >
                        {state.showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
                      </button>
                    </div>
                    <FieldError id="password-error">{state.errors.password}</FieldError>
                    <PasswordChecklist password={state.password} />
                  </div>
                  <div>
                    <label htmlFor="confirmPassword" className="t-label block">{t('auth.signup.confirm')}</label>
                    <input
                      id="confirmPassword"
                      type={state.showPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="new-password"
                      value={state.confirmPassword}
                      onChange={(e) => set('confirmPassword', e.target.value)}
                      aria-invalid={Boolean(state.errors.confirmPassword)}
                      aria-describedby={state.errors.confirmPassword ? 'confirmPassword-error' : undefined}
                      className={`${fieldClass} mt-2 text-start ${errorClass('confirmPassword')}`}
                    />
                    <FieldError id="confirmPassword-error">{state.errors.confirmPassword}</FieldError>
                  </div>
                </div>
              </div>
            )}

            {state.step === 4 && (
              <div className="text-center">
                <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-50 text-green-800">
                  <ShieldCheck className="h-8 w-8" aria-hidden="true" />
                </span>
                {heading(t('auth.signup.verifyTitle'))}
                <p className="mt-2 text-lg text-neutral-600">{t('auth.signup.verifyBody')}</p>
                <p className="font-latin mt-1 text-lg font-bold text-green-800" dir="ltr">+92 {state.phone.slice(0, 3)} ••••{state.phone.slice(-3)}</p>
                {state.errors.otp && (
                  <p role="alert" className="mt-5 flex items-start gap-2 rounded-2xl bg-red-50 p-4 text-start font-bold text-red-800">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> {state.errors.otp}
                  </p>
                )}
                {voiceSignup && (
                  <p className="mt-4 rounded-2xl bg-green-50 p-3 text-start text-sm font-semibold text-green-900">
                    {t('auth.signup.voicePasswordNote')}
                  </p>
                )}
                <div className="mt-6" dir="ltr">
                  <OtpInput length={6} onComplete={verify} isError={Boolean(state.errors.otp)} />
                </div>
                <Button
                  variant="secondary"
                  icon={Mic}
                  className="mt-4"
                  disabled={state.isLoading}
                  onClick={() => setVoiceMode('code')}
                >
                  {t('auth.signup.voiceCode')}
                </Button>
                <div className="mt-6" aria-live="polite">
                  {state.timeLeft > 0 ? (
                    <p className="text-neutral-600">{t('auth.signup.resendIn', { seconds: state.timeLeft })}</p>
                  ) : (
                    <Button variant="quiet" size="lg" icon={RotateCcw} onClick={resend}>{t('auth.signup.resend')}</Button>
                  )}
                </div>
                <p className="t-body-sm mt-6 border-t border-neutral-200 pt-4 text-neutral-600">{t('auth.signup.noCode')}</p>
              </div>
            )}

            {state.errors.general && (
              <p role="alert" className="mt-5 flex items-start gap-2 rounded-2xl bg-red-50 p-4 font-bold text-red-800">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> <AutoText text={state.errors.general} />
              </p>
            )}

            {state.step < 4 && (
              <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row">
                {state.step > 1 && (
                  <Button variant="secondary" icon={ArrowLeft} disabled={state.isLoading} onClick={() => dispatch({ type: 'step', step: state.step - 1 })}>
                    {t('common.back')}
                  </Button>
                )}
                <Button type="submit" full className="sm:flex-1" isLoading={state.isLoading}>
                  {state.step === 3 ? t('auth.signup.create') : t('common.continue')}
                </Button>
              </div>
            )}
          </form>
        </AuthCard>

        <VoiceRegistrationGuide
          open={voiceMode === 'details'}
          onClose={() => setVoiceMode(null)}
          language={voiceLanguage}
          questions={voiceDetailQuestions}
          onTypeInstead={() => dispatch({ type: 'step', step: 2 })}
          onDone={finishVoiceDetails}
        />
        <VoiceRegistrationGuide
          open={voiceMode === 'code'}
          onClose={() => setVoiceMode(null)}
          language={voiceLanguage}
          questions={voiceCodeQuestions}
          onTypeInstead={() => setVoiceMode(null)}
          onDone={() => {
            setVoiceMode(null);
            if (voiceAnswers.current.code) verify(voiceAnswers.current.code);
          }}
        />

        {state.step < 4 && (
          <p className="mt-6 text-center text-neutral-600">
            {t('auth.signup.haveAccount')}{' '}
            <Link href={`/login${state.role ? `?role=${state.role}` : ''}`} className="inline-flex min-h-11 items-center font-bold text-green-800 hover:underline">
              {t('common.signIn')}
            </Link>
          </p>
        )}
      </div>
    </AuthShell>
  );
}
