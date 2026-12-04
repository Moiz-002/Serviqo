'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useLanguage } from '@/i18n/LanguageProvider';
import { getTranslation, getVersion, requestTranslation, subscribe } from '@/lib/autoTranslate';

const serverVersion = () => 0;
// The translation service takes up to 2000 characters per text; longer text
// (job descriptions can be 5000) is translated in pieces and joined again.
const CHUNK_CHARS = 1800;

function splitLongText(text) {
  if (text.length <= CHUNK_CHARS) return null;
  const pieces = [];
  text.split(/\n+/).forEach((paragraph) => {
    if (paragraph.length <= CHUNK_CHARS) {
      pieces.push({ text: paragraph, sep: '\n' });
      return;
    }
    let current = '';
    paragraph.split(/(?<=[.!?۔])\s+/).forEach((sentence) => {
      for (let i = 0; i < sentence.length; i += CHUNK_CHARS) {
        const part = sentence.slice(i, i + CHUNK_CHARS);
        if (current && current.length + part.length + 1 > CHUNK_CHARS) {
          pieces.push({ text: current, sep: ' ' });
          current = '';
        }
        current = current ? `${current} ${part}` : part;
      }
    });
    if (current) pieces.push({ text: current, sep: '\n' });
  });
  // Merge short neighbouring pieces so a long text needs few requests.
  const chunks = [];
  pieces.forEach((piece) => {
    const last = chunks[chunks.length - 1];
    if (last && last.text.length + piece.text.length + 1 <= CHUNK_CHARS) {
      last.text = `${last.text}${last.sep}${piece.text}`;
      last.sep = piece.sep;
    } else {
      chunks.push({ ...piece });
    }
  });
  return chunks;
}

/**
 * Shows content text (anything not in the dictionaries) in the current
 * language. In Urdu mode English text is translated to Urdu; in English mode
 * Urdu text is translated to English. The original shows until the
 * translation arrives, and stays if translation is unavailable.
 */
export function useAutoTranslate(text) {
  const { locale } = useLanguage();
  useSyncExternalStore(subscribe, getVersion, serverVersion);
  useEffect(() => {
    if (typeof text !== 'string') return;
    const chunks = splitLongText(text);
    if (chunks) chunks.forEach((chunk) => requestTranslation(chunk.text, locale));
    else requestTranslation(text, locale);
  }, [text, locale]);
  if (typeof text !== 'string') return text;
  const chunks = splitLongText(text);
  if (!chunks) return getTranslation(text, locale) ?? text;
  return chunks
    .map((chunk, index) => (getTranslation(chunk.text, locale) ?? chunk.text) + (index < chunks.length - 1 ? chunk.sep : ''))
    .join('');
}

/** Same as useAutoTranslate for a list of strings (keeps order and length). */
export function useAutoTranslateList(texts) {
  const { locale } = useLanguage();
  useSyncExternalStore(subscribe, getVersion, serverVersion);
  const joined = Array.isArray(texts) ? texts.join('\u0001') : '';
  useEffect(() => {
    if (!joined) return;
    joined.split('\u0001').forEach((text) => requestTranslation(text, locale));
  }, [joined, locale]);
  if (!Array.isArray(texts)) return [];
  return texts.map((text) => (typeof text === 'string' ? getTranslation(text, locale) ?? text : text));
}

/**
 * Translates a function of text, for strings built in code.
 * Returns a translator usable inside render: tr('Fix tap') -> 'نل ٹھیک کریں'.
 */
export function useContentTranslator() {
  const { locale } = useLanguage();
  useSyncExternalStore(subscribe, getVersion, serverVersion);
  return (text) => {
    if (typeof text !== 'string') return text;
    const cached = getTranslation(text, locale);
    if (cached === undefined) requestTranslation(text, locale);
    return cached ?? text;
  };
}
