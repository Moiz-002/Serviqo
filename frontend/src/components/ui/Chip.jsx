'use client';

import { Check } from 'lucide-react';

/** Large text-field style: 56px tall, 2px border, rounded. */
export const fieldClass =
  'h-14 w-full rounded-2xl border-2 border-neutral-300 bg-white px-4 text-lg text-text outline-none transition-colors placeholder:text-neutral-500 focus:border-green-800 disabled:bg-neutral-50';
export const textareaClass =
  'w-full rounded-2xl border-2 border-neutral-300 bg-white p-4 text-lg text-text outline-none transition-colors placeholder:text-neutral-500 focus:border-green-800';

/**
 * Toggleable pill. Selected chips show a tick so state is not carried by
 * colour alone.
 */
export default function Chip({ selected = false, onClick, icon: Icon, children, className = '', ...props }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`inline-flex h-12 shrink-0 items-center gap-2 rounded-full border-2 px-5 text-base font-bold transition-colors ${
        selected ? 'border-green-500 bg-green-50 text-green-800' : 'border-neutral-300 bg-white text-text hover:bg-neutral-50'
      } ${className}`}
      {...props}
    >
      {selected ? <Check className="h-5 w-5" aria-hidden="true" /> : Icon ? <Icon className="h-5 w-5" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
