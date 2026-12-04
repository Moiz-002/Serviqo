'use client';

import { useT } from '@/i18n/LanguageProvider';

// Pages mark their primary region with id="main-content".
export default function SkipLink() {
  const t = useT();
  return (
    <a href="#main-content" className="skip-link">
      {t('common.skipToContent')}
    </a>
  );
}
