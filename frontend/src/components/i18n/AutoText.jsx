'use client';

import { useAutoTranslate } from '@/i18n/useAutoTranslate';

/**
 * Renders user-written or server-generated text in the current interface
 * language: <AutoText text={job.title} />. Use `as` for the element (span by
 * default). Line breaks in the text are kept.
 */
export default function AutoText({ text, as: Tag = 'span', className, ...props }) {
  const shown = useAutoTranslate(text);
  if (shown === undefined || shown === null || shown === '') return null;
  return <Tag className={className} {...props}>{shown}</Tag>;
}
