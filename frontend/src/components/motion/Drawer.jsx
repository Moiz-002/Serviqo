'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useLanguage } from '@/i18n/LanguageProvider';

/**
 * Slide-in side drawer for the mobile menu: backdrop fades, the panel
 * slides from the start edge (left in English, right in Urdu).
 */
export default function Drawer({ open, onClose, id, label, closeLabel, className = '', children }) {
  const { dir } = useLanguage();
  const from = dir === 'rtl' ? '100%' : '-100%';
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80] lg:hidden" role="dialog" aria-modal="true" aria-label={label} id={id}>
          <m.button
            type="button"
            aria-label={closeLabel}
            className="absolute inset-0 bg-green-950/45"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />
          <m.div
            className={`absolute inset-y-0 start-0 flex w-[min(20rem,85vw)] flex-col bg-white shadow-xl ${className}`}
            initial={{ x: from }}
            animate={{ x: 0 }}
            exit={{ x: from }}
            transition={{ type: 'tween', duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            {children}
          </m.div>
        </div>
      )}
    </AnimatePresence>
  );
}
