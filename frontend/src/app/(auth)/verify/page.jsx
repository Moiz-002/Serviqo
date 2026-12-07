'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, ChevronLeft, RotateCcw, AlertCircle } from 'lucide-react';
import { AuthShell } from '@/components/auth/AuthShell';
import { OtpInput } from '@/components/auth/OtpInput';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';
import * as api from '@/lib/api';

function readMaskedPhone() {
  if (typeof window === 'undefined') return '';
  const phone = window.localStorage.getItem('pendingPhone') || '';
  return phone ? `${phone.slice(0, 4)}****${phone.slice(-3)}` : '';
}

export default function VerifyPage() {
  const router = useRouter();
  const { t } = useLanguage();
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [timeLeft, setTimeLeft] = useState(59);
  const [maskedPhone] = useState(readMaskedPhone);
  const showResend = timeLeft <= 0;

  useEffect(() => {
    if (timeLeft <= 0) return undefined;
    const timer = setInterval(() => setTimeLeft((prev) => prev - 1), 1000);
    return () => clearInterval(timer);
  }, [timeLeft]);

  const handleOtpComplete = async (otp) => {
    setIsLoading(true);
    setErrorMsg('');

    const userId = localStorage.getItem('pendingUserId');
    if (!userId) {
      setErrorMsg(t('verifyPage.expired'));
      setIsLoading(false);
      return;
    }

    try {
      const data = await api.verifyOtp({ userId, otp });
      localStorage.removeItem('pendingUserId');
      localStorage.removeItem('pendingPhone');
      localStorage.removeItem('devOtp');

      const role = data.user?.role;
      if (role === 'worker') {
        try {
          const cnicRaw = sessionStorage.getItem('pendingCnic');
          if (cnicRaw) {
            sessionStorage.removeItem('pendingCnic');
            const cnicData = JSON.parse(cnicRaw);
            const fd = new FormData();
            if (cnicData.front) {
              const blob = await fetch(cnicData.front).then((r) => r.blob());
              fd.append('cnicFront', blob, 'cnic-front.jpg');
            }
            if (cnicData.back) {
              const blob = await fetch(cnicData.back).then((r) => r.blob());
              fd.append('cnicBack', blob, 'cnic-back.jpg');
            }
            if (fd.has('cnicFront') || fd.has('cnicBack')) {
              await api.uploadCnic(fd);
            }
          }
        } catch {
          // The worker can upload the CNIC again from onboarding.
        }
        api.navigateAfterAuth('/onboarding');
      } else if (role === 'admin') {
        api.navigateAfterAuth('/admin/dashboard');
      } else {
        api.navigateAfterAuth('/customer/dashboard');
      }
    } catch (err) {
      setErrorMsg(err.message || t('auth.signup.errors.code'));
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    setTimeLeft(59);
    const userId = localStorage.getItem('pendingUserId');
    if (!userId) return;
    try {
      const data = await api.resendOtp({ userId });
      if (data.otp) {
        console.log('DEV OTP:', data.otp);
        localStorage.setItem('devOtp', data.otp);
      }
    } catch (err) {
      setErrorMsg(err.message || t('otpLogin.resendFailed'));
    }
  };

  return (
    <AuthShell>
      <div className="w-full flex items-center justify-center flex-col max-w-sm">
        <button
          type="button"
          onClick={() => router.back()}
          className="flex gap-2 text-text-secondary hover:text-text-primary mb-6 text-sm font-medium transition-colors w-full items-start justify-start cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          {t('verifyPage.back')}
        </button>

        <div className="bg-surface rounded-2xl shadow-md p-10 border border-border space-y-6 animate-fade-up">
          <div className="flex justify-center">
            <div className="w-20 h-20 rounded-full bg-primary-subtle flex items-center justify-center">
              <ShieldCheck className="w-10 h-10 text-primary" strokeWidth={1.5} aria-hidden="true" />
            </div>
          </div>

          <div className="text-center space-y-1">
            <h2 className="text-2xl font-bold text-text-primary">{t('auth.signup.verifyTitle')}</h2>
            <p className="text-sm text-text-secondary">{t('auth.signup.verifyBody')}</p>
            {maskedPhone && <p className="font-latin text-sm font-semibold text-text-brand" dir="ltr">{maskedPhone}</p>}
          </div>

          {errorMsg && (
            <div role="alert" className="p-4 bg-error-light border border-error rounded-lg flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-error flex-shrink-0" aria-hidden="true" />
              <AutoText as="p" className="text-sm text-error" text={errorMsg} />
            </div>
          )}

          <OtpInput length={6} onComplete={handleOtpComplete} isError={Boolean(errorMsg)} />

          {isLoading && (
            <p className="flex items-center justify-center gap-2 text-sm font-semibold text-text-secondary" role="status">
              <span className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              {t('verifyPage.verifying')}
            </p>
          )}

          <div className="space-y-4 text-center">
            {!showResend ? (
              <p className="text-sm text-text-secondary flex items-center justify-center gap-1">
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                {t('auth.signup.resendIn', { seconds: String(timeLeft).padStart(2, '0') })}
              </p>
            ) : (
              <button
                type="button"
                onClick={handleResend}
                className="mx-auto flex items-center gap-1.5 text-sm text-text-accent hover:text-green-700 font-semibold transition-colors"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                {t('auth.signup.resend')}
              </button>
            )}
          </div>

          <div className="border-t border-border pt-4 text-center">
            <p className="text-xs text-text-secondary">{t('auth.signup.noCode')}</p>
          </div>
        </div>

        <p className="text-center mt-6 text-sm text-text-secondary">
          {t('verifyPage.wrongNumber')}{' '}
          <button type="button" onClick={() => router.push('/signup')} className="text-text-accent font-semibold hover:underline">
            {t('verifyPage.changeNumber')}
          </button>
        </p>
      </div>
    </AuthShell>
  );
}
