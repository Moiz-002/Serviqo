'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import { getTranslation, needsTranslation } from '@/lib/autoTranslate';
import { speak, stopSpeech, stopSpeechFor, speechLanguage, useSpeechState } from '@/lib/speech';

/**
 * Reads text aloud for people who find reading hard or are on the move.
 * Uses the shared player (lib/speech): only one clip plays across the page,
 * a second tap while loading does nothing, and a tap while playing stops it.
 * Voice language follows the *content*: Urdu text is read in Urdu.
 */
export default function ListenButton({ text, size = 'md', tone = 'light', className = '' }) {
  const { t, locale } = useLanguage();
  const id = `listen-${useId()}`;
  const speech = useSpeechState();
  const [preparing, setPreparing] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const busyRef = useRef(false);
  const active = speech.key === id && speech.status !== 'idle';

  // Leaving the page stops this button's clip (and only this one).
  useEffect(() => () => stopSpeechFor(id), [id]);

  // Reads what the page shows: in Urdu mode, the Urdu translation of the text.
  // Translated only when pressed, so list pages do not translate every card twice.
  const shownText = async (full) => {
    // Read-aloud is capped at 1500 characters, so only that much is translated.
    const raw = full.slice(0, 1500);
    if (!needsTranslation(raw, locale)) return raw;
    const cached = getTranslation(raw, locale);
    if (cached) return cached;
    try {
      const result = await api.translateTexts([raw], locale);
      return result.translations?.[0] || raw;
    } catch {
      return raw;
    }
  };

  const onClick = async (event) => {
    event.stopPropagation();
    event.preventDefault();
    if (active) {
      stopSpeech();
      return;
    }
    const raw = String(text || '').trim();
    if (!raw || busyRef.current) return;
    busyRef.current = true;
    setUnavailable(false);
    setPreparing(true);
    try {
      const value = await shownText(raw);
      setPreparing(false);
      const lang = speechLanguage(value);
      const outcome = await speak({
        text: value,
        language: lang,
        key: id,
        preferDevice: true,
        fetchAudio: api.speakAssistantText,
      });
      if (outcome === 'failed') setUnavailable(true);
    } catch {
      setUnavailable(true);
    } finally {
      setPreparing(false);
      busyRef.current = false;
    }
  };

  const state = preparing ? 'loading' : (active ? speech.status : 'idle');
  const playing = state === 'playing';
  const pad = size === 'sm' ? 'h-10 px-4 text-sm' : 'h-12 px-5 text-base';
  const colors = tone === 'dark'
    ? 'border-2 border-white/30 text-white hover:bg-white/10'
    : 'border-2 border-neutral-300 bg-white text-green-800 hover:border-green-500 hover:bg-green-50';

  return (
    <span className={`inline-flex flex-col items-start gap-1 ${className}`}>
      <button
        type="button"
        onClick={onClick}
        aria-busy={state === 'loading'}
        aria-pressed={playing}
        className={`inline-flex items-center gap-2 rounded-full font-bold transition-colors duration-200 disabled:opacity-60 ${pad} ${colors}`}
      >
        {state === 'loading' ? (
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        ) : playing ? (
          <Square aria-hidden="true" className="h-3.5 w-3.5 fill-current" />
        ) : (
          <Volume2 aria-hidden="true" className="h-4 w-4" />
        )}
        {playing ? t('common.stopListening') : t('common.listen')}
      </button>
      {unavailable && (
        <span role="status" className="text-xs font-medium text-neutral-600">{t('common.listenUnavailable')}</span>
      )}
    </span>
  );
}
