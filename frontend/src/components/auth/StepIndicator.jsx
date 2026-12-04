'use client';

import { User, Briefcase, Lock, ShieldCheck, CheckCircle } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageProvider';

export const StepIndicator = ({ currentStep = 1, completedSteps = [], steps = [] }) => {
  const { t } = useLanguage();
  const displaySteps = steps.length > 0 ? steps : [
    { id: 1, label: t('steps.profile'), icon: User },
    { id: 2, label: t('steps.details'), icon: Briefcase },
    { id: 3, label: t('steps.security'), icon: Lock },
    { id: 4, label: t('steps.verify'), icon: ShieldCheck },
  ];

  return (
    <div className="w-full mb-8 sm:mb-12">
      {/* Steps Container */}
      <div className="flex items-center justify-center gap-2 sm:gap-4">
        {displaySteps.map((step, idx) => {
          const isActive = step.id === currentStep;
          const isCompleted = completedSteps.includes(step.id);
          const Icon = step.icon;
          const CheckIcon = CheckCircle;

          return (
            <div key={step.id} className="flex items-center">
              {/* Step Circle */}
              <div className="flex flex-col items-center">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm transition-all duration-300 ${
                    isActive
                      ? 'bg-primary text-primary-fg shadow-lg scale-110'
                      : isCompleted
                      ? 'bg-accent text-accent-foreground shadow-md'
                      : 'bg-surface border-2 border-border text-text-tertiary'
                  }`}
                  aria-current={isActive ? 'step' : undefined}
                  role="img"
                  aria-label={t('steps.aria', {
                    n: step.id,
                    label: step.label,
                    status: t(isActive ? 'steps.current' : isCompleted ? 'steps.completed' : 'steps.upcoming'),
                  })}
                >
                  {isCompleted ? (
                    <CheckIcon className="w-5 h-5" strokeWidth={2.5} />
                  ) : (
                    <Icon className="w-5 h-5" strokeWidth={2} />
                  )}
                </div>

                {/* Step Label */}
                <span
                  className={`text-xs font-semibold uppercase tracking-wide mt-2 ${
                    isActive || isCompleted ? 'text-text-brand' : 'text-text-tertiary'
                  }`}
                >
                  {step.label}
                </span>
              </div>

              {/* Connecting Line */}
              {idx < displaySteps.length - 1 && (
                <div
                  className={`h-1.5 w-6 sm:w-10 mx-2 sm:mx-3 rounded-full transition-all duration-300 ${
                    isCompleted || completedSteps.includes(step.id + 1)
                      ? 'bg-green-800 shadow-sm'
                      : 'bg-neutral-200'
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
