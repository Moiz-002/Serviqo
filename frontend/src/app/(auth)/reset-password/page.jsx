'use client';

import { useState } from 'react';
import { Lock, Eye, EyeOff, ArrowRight, AlertCircle, CheckCircle2 } from 'lucide-react';
import { AuthShell } from '@/components/auth/AuthShell';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import Link from 'next/link';
import * as api from '@/lib/api';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

export default function ResetPasswordPage() {
  const { t } = useLanguage();
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errors, setErrors] = useState({});
  const [userId] = useState(() => (
    typeof window === 'undefined'
      ? ''
      : window.localStorage.getItem('resetUserId') || ''
  ));

  const validateForm = () => {
    const newErrors = {};

    if (!/^\d{6}$/.test(otp)) {
      newErrors.otp = t('resetFlow.otpInvalid');
    }

    if (!password) {
      newErrors.password = t('resetFlow.passwordRequired');
    } else if (password.length < 8) {
      newErrors.password = t('resetFlow.passwordShort');
    } else if (!/[A-Z]/.test(password)) {
      newErrors.password = t('resetFlow.passwordUpper');
    } else if (!/[0-9]/.test(password)) {
      newErrors.password = t('resetFlow.passwordNumber');
    } else if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
      newErrors.password = t('resetFlow.passwordSymbol');
    }

    if (password !== confirmPassword) {
      newErrors.confirmPassword = t('resetFlow.mismatch');
    }

    return newErrors;
  };

  const handleReset = async (e) => {
    e.preventDefault();
    const newErrors = validateForm();
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsLoading(true);
    setErrors({});

    if (!userId) {
      setErrors({ general: t('resetFlow.expired') });
      setIsLoading(false);
      return;
    }

    try {
      await api.resetPassword({ userId, otp, newPassword: password });
      localStorage.removeItem('resetUserId');
      localStorage.removeItem('devResetOtp');
      setIsLoading(false);
      setIsSuccess(true);
    } catch (err) {
      setErrors({ general: err.message || t('resetFlow.resetFailed') });
      setIsLoading(false);
    }
  };

  const handleFieldChange = (field, value) => {
    if (field === 'otp') setOtp(value);
    if (field === 'password') setPassword(value);
    if (field === 'confirmPassword') setConfirmPassword(value);
    if (errors[field]) setErrors({ ...errors, [field]: null });
  };

  return (
    <AuthShell>
      <div className="w-full max-w-md">
        <div className="bg-surface rounded-2xl shadow-md p-9 border border-border space-y-6 animate-fade-up">
          {!isSuccess ? (
            <>
              <div>
                <h2 className="text-2xl font-bold text-text-primary">{t('resetFlow.resetTitle')}</h2>
                <p className="text-sm text-text-secondary mt-1">{t('resetFlow.resetBody')}</p>
              </div>

              {errors.general && (
                <div className="p-3 bg-error-light border border-error rounded-lg text-sm text-error">
                  <AutoText text={errors.general} />
                </div>
              )}

              <form onSubmit={handleReset} className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="otp" className="block text-sm font-medium text-text-primary">
                    {t('resetFlow.code')}
                  </label>
                  <input
                    id="otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder={t('resetFlow.codePlaceholder')}
                    dir="ltr"
                    value={otp}
                    onChange={(event) => handleFieldChange('otp', event.target.value.replace(/\D/g, '').slice(0, 6))}
                    className={`w-full rounded-lg border px-4 py-2.5 tracking-[0.3em] font-mono transition-all ${
                      errors.otp
                        ? 'border-error bg-error-light text-error'
                        : 'border-border focus:border-border-focus focus:ring-2 focus:ring-border-focus'
                    } outline-none text-text-primary placeholder-text-tertiary`}
                  />
                  {errors.otp && (
                    <p className="text-sm text-error flex items-center gap-1">
                      <AlertCircle className="w-4 h-4" />
                      <AutoText text={errors.otp} />
                    </p>
                  )}
                  <p className="text-xs text-text-secondary">
                    {t('resetFlow.expires')}{' '}
                    <Link href="/forgot-password" className="font-semibold text-text-accent hover:underline">
                      {t('resetFlow.another')}
                    </Link>
                  </p>
                </div>

                {/* New Password */}
                <div className="space-y-2">
                  <label htmlFor="password" className="block text-sm font-medium text-text-primary">
                    {t('resetFlow.newPassword')}
                  </label>
                  <div className="relative">
                    <Lock className="absolute start-3 top-3.5 w-5 h-5 text-text-tertiary" />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder={t('resetFlow.newPasswordPlaceholder')}
                      value={password}
                      onChange={(e) => handleFieldChange('password', e.target.value)}
                      className={`w-full ps-10 pe-12 py-2.5 rounded-lg border transition-all ${
                        errors.password
                          ? 'border-error bg-error-light text-error'
                          : 'border-border focus:border-border-focus focus:ring-2 focus:ring-border-focus'
                      } outline-none text-text-primary placeholder-text-tertiary`}
                    />
                    <button
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute end-3 top-3 text-text-tertiary hover:text-text-secondary transition-colors"
                      type="button"
                      aria-label={showPassword ? t('auth.login.hidePassword') : t('auth.login.showPassword')}
                    >
                      {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="text-sm text-error mt-1 flex items-center gap-1">
                      <AlertCircle className="w-4 h-4" />
                      <AutoText text={errors.password} />
                    </p>
                  )}
                </div>

                <PasswordStrength password={password} />

                {/* Confirm Password */}
                <div className="space-y-2">
                  <label htmlFor="confirmPassword" className="block text-sm font-medium text-text-primary">
                    {t('resetFlow.confirmPassword')}
                  </label>
                  <div className="relative">
                    <Lock className="absolute start-3 top-3.5 w-5 h-5 text-text-tertiary" />
                    <input
                      id="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      placeholder={t('resetFlow.confirmPlaceholder')}
                      value={confirmPassword}
                      onChange={(e) => handleFieldChange('confirmPassword', e.target.value)}
                      className={`w-full ps-10 pe-12 py-2.5 rounded-lg border transition-all ${
                        errors.confirmPassword
                          ? 'border-error bg-error-light text-error'
                          : 'border-border focus:border-border-focus focus:ring-2 focus:ring-border-focus'
                      } outline-none text-text-primary placeholder-text-tertiary`}
                    />
                    <button
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute end-3 top-3 text-text-tertiary hover:text-text-secondary transition-colors"
                      type="button"
                      aria-label={showConfirmPassword ? t('auth.login.hidePassword') : t('auth.login.showPassword')}
                    >
                      {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                  {errors.confirmPassword && (
                    <p className="text-sm text-error mt-1 flex items-center gap-1">
                      <AlertCircle className="w-4 h-4" />
                      <AutoText text={errors.confirmPassword} />
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-2.5 rounded-full bg-primary text-primary-fg font-semibold hover:bg-primary-hover disabled:opacity-70 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 mt-6 shadow-sm hover:shadow-md cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      {t('resetFlow.resetting')}
                    </>
                  ) : (
                    <>
                      {t('resetFlow.resetButton')}
                      <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                    </>
                  )}
                </button>
              </form>
            </>
          ) : (
            <div className="text-center py-4 space-y-6">
              <div className="flex justify-center">
                <div className="w-16 h-16 bg-success-light rounded-full flex items-center justify-center">
                  <CheckCircle2 className="w-10 h-10 text-success" />
                </div>
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl font-bold text-text-primary">{t('resetFlow.doneTitle')}</h2>
                <p className="text-sm text-text-secondary">{t('resetFlow.doneBody')}</p>
              </div>
              <div className="pt-4">
                <Link
                  href="/login"
                  className="w-full py-2.5 rounded-full bg-primary text-primary-fg font-semibold hover:bg-primary-hover transition-all flex items-center justify-center gap-2 shadow-sm hover:shadow-md cursor-pointer"
                >
                  {t('resetFlow.goToLogin')}
                  <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </AuthShell>
  );
}
