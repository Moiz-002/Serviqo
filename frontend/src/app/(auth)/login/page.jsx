'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Eye, EyeOff, MessageSquareText, UserRound, Wrench } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import { AuthShell, AuthCard, FieldError } from '@/components/auth/AuthShell';
import Button from '@/components/ui/Button';
import { fieldClass } from '@/components/ui/Chip';
import AutoText from '@/components/i18n/AutoText';

function subscribeToLocation(callback) {
  window.addEventListener('popstate', callback);
  return () => window.removeEventListener('popstate', callback);
}

function getRequestedRole() {
  const requestedRole = new URLSearchParams(window.location.search).get('role');
  return requestedRole === 'customer' || requestedRole === 'worker' ? requestedRole : null;
}

function getIntendedUrlForRole(role) {
  const intendedUrl = new URLSearchParams(window.location.search).get('intendedUrl');
  if (!intendedUrl || !intendedUrl.startsWith('/') || intendedUrl.startsWith('//')) return null;
  if (role === 'worker' && intendedUrl.startsWith('/jobs/')) return intendedUrl;
  if (role === 'customer' && intendedUrl.startsWith('/customer/')) return intendedUrl;
  return null;
}

function normalizePakistanMobile(value) {
  const digits = value.replace(/\D/g, '');
  const national = digits.startsWith('92') ? digits.slice(2) : digits.startsWith('0') ? digits.slice(1) : digits;
  return /^3\d{9}$/.test(national) ? `+92${national}` : null;
}

/** Replaces {terms}/{privacy} placeholders in a translated sentence with links. */
function Agreement() {
  const { t } = useLanguage();
  const links = {
    terms: <Link key="terms" href="/terms-of-service" className="font-bold text-green-800 hover:underline">{t('common.terms')}</Link>,
    privacy: <Link key="privacy" href="/privacy-policy" className="font-bold text-green-800 hover:underline">{t('common.privacy')}</Link>,
  };
  const parts = String(t('auth.login.agree')).split(/(\{terms\}|\{privacy\})/);
  return (
    <p className="t-body-sm mt-6 text-center text-neutral-600">
      {parts.map((part, i) => (part === '{terms}' ? links.terms : part === '{privacy}' ? links.privacy : <span key={i}>{part}</span>))}
    </p>
  );
}

export default function LoginPage() {
  const { t } = useLanguage();
  const router = useRouter();
  const requestedRole = useSyncExternalStore(subscribeToLocation, getRequestedRole, () => null);
  const [selectedRole, setSelectedRole] = useState(null);
  const role = selectedRole || requestedRole || 'customer';
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState({});

  const validate = () => {
    const next = {};
    const value = identifier.trim();
    if (!value) next.identifier = t('auth.login.errors.identifierRequired');
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !normalizePakistanMobile(value)) next.identifier = t('auth.login.errors.identifierInvalid');
    if (!password) next.password = t('auth.login.errors.passwordRequired');
    else if (password.length < 8) next.password = t('auth.login.errors.passwordShort');
    return next;
  };

  const handleLogin = async (event) => {
    event.preventDefault();
    const next = validate();
    if (Object.keys(next).length) {
      setErrors(next);
      document.getElementById(next.identifier ? 'identifier' : 'password')?.focus();
      return;
    }
    setIsLoading(true);
    setErrors({});
    try {
      const value = identifier.trim();
      const data = await api.login({ identifier: value.includes('@') ? value.toLowerCase() : normalizePakistanMobile(value), password });
      const userRole = data.user?.role;
      const intended = getIntendedUrlForRole(userRole);
      if (intended) api.navigateAfterAuth(intended);
      else if (userRole === 'worker') api.navigateAfterAuth('/worker/dashboard');
      else if (userRole === 'admin') api.navigateAfterAuth('/admin/dashboard');
      else api.navigateAfterAuth('/customer/dashboard');
    } catch (err) {
      setIsLoading(false);
      if (err.status === 403 && err.data?.userId) {
        localStorage.setItem('pendingUserId', err.data.userId);
        router.push('/verify');
        return;
      }
      setErrors({ general: err.status === 401 ? t('auth.login.errors.invalid') : err.message || t('auth.login.errors.invalid') });
    }
  };

  const change = (field, value) => {
    if (field === 'identifier') setIdentifier(value);
    else setPassword(value);
    if (errors[field] || errors.general) setErrors((current) => ({ ...current, [field]: null, general: null }));
  };

  const inputState = (field) => (errors[field] ? '!border-red-600 bg-red-50' : '');

  return (
    <AuthShell>
      <div className="w-full max-w-[520px]">
        <AuthCard>
          <div role="group" aria-label={t('auth.login.accountType')} className="grid grid-cols-2 gap-1 rounded-full border-2 border-neutral-300 bg-white p-1">
            {[
              { value: 'customer', label: t('auth.roleCustomer'), Icon: UserRound },
              { value: 'worker', label: t('auth.roleWorker'), Icon: Wrench },
            ].map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={role === value}
                onClick={() => setSelectedRole(value)}
                className={`flex h-11 items-center justify-center gap-2 rounded-full px-3 font-bold transition-colors ${
                  role === value ? 'bg-green-800 text-white' : 'text-text hover:bg-neutral-75'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" /> {label}
              </button>
            ))}
          </div>

          <h1 className="t-heading-xl mt-7">{t('auth.login.title')}</h1>
          <p className="mt-2 text-lg text-neutral-600">{t('auth.login.body')}</p>

          <form onSubmit={handleLogin} noValidate className="mt-7 space-y-5">
            {errors.general && (
              <p role="alert" className="flex items-start gap-2 rounded-2xl bg-red-50 p-4 font-bold text-red-800">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> <AutoText text={errors.general} />
              </p>
            )}

            <div>
              <label htmlFor="identifier" className="t-label block">{t('auth.login.identifier')}</label>
              <input
                id="identifier"
                type="text"
                dir="ltr"
                inputMode={identifier.includes('@') ? 'email' : 'tel'}
                autoComplete="username"
                placeholder={t('auth.login.identifierPlaceholder')}
                value={identifier}
                onChange={(e) => change('identifier', e.target.value)}
                aria-invalid={Boolean(errors.identifier)}
                aria-describedby={errors.identifier ? 'identifier-error' : undefined}
                className={`${fieldClass} font-latin mt-2 text-start ${inputState('identifier')}`}
              />
              <FieldError id="identifier-error">{errors.identifier}</FieldError>
            </div>

            <div>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="password" className="t-label block">{t('auth.login.password')}</label>
                <Link href="/forgot-password" className="inline-flex min-h-11 items-center font-bold text-green-800 hover:underline">{t('auth.login.forgot')}</Link>
              </div>
              <div className="relative mt-1">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="current-password"
                  placeholder={t('auth.login.passwordPlaceholder')}
                  value={password}
                  onChange={(e) => change('password', e.target.value)}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'password-error' : undefined}
                  className={`${fieldClass} pe-14 text-start ${inputState('password')}`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? t('auth.login.hidePassword') : t('auth.login.showPassword')}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 end-1 my-auto flex h-12 w-12 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-75"
                >
                  {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
                </button>
              </div>
              <FieldError id="password-error">{errors.password}</FieldError>
            </div>

            <Button type="submit" full isLoading={isLoading}>
              {isLoading ? t('auth.login.submitting') : t('auth.login.submit')}
            </Button>
          </form>

          <Button href="/login-otp" variant="secondary" full className="mt-3" icon={MessageSquareText}>
            {t('auth.login.otp')}
          </Button>

          <div className="mt-7 border-t border-neutral-200 pt-6 text-center">
            <p className="text-neutral-600">{t('auth.login.noAccount')}</p>
            <Link href={`/signup${role === 'worker' ? '?role=worker' : ''}`} className="mt-1 inline-flex min-h-11 items-center text-lg font-bold text-green-800 hover:underline">
              {t('auth.login.create')}
            </Link>
          </div>
        </AuthCard>
        <Agreement />
      </div>
    </AuthShell>
  );
}
