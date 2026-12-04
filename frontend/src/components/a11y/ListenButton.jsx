'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import { getTranslation, needsTranslation } from '@/lib/autoTranslate';

const URDU_SCRIPT = /[؀-ۿ]/;

// Voice language follows the *content*, not the interface: a job written in
// Urdu is read in Urdu even when the page is in English.
function languageOf(text) {
  return URDU_SCRIPT.test(text) ? 'ur' : 'en';
}

function deviceVoice(lang) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  return window.speechSynthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith(lang)) || null;
}

/**
 * Reads text aloud for people who find reading hard or are on the move.
 * Tries the free on-device voice first, then the server voice (signed-in
 * users only), and otherwise explains that read-aloud is unavailable.
 */
export default function ListenButton({ text, size = 'md', tone = 'light', className = '' }) {
  const { t, locale } = useLanguage();
  const [state, setState] = useState('idle'); // idle | loading | playing | unavailable
  const audioRef = useRef(null);

  useEffect(() => () => {
    audioRef.current?.pause();
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }, []);

  const stop = () => {
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
    setState('idle');
  };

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

  const play = async () => {
    const raw = String(text || '').trim();
    if (!raw) return;
    setState('loading');
    const value = await shownText(raw);
    const lang = languageOf(value);
    const voice = deviceVoice(lang);

    if (voice) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(value);
      utterance.voice = voice;
      utterance.lang = lang === 'ur' ? 'ur-PK' : 'en-US';
      utterance.rate = 0.95;
      utterance.onend = () => setState('idle');
      utterance.onerror = () => setState('idle');
      setState('playing');
      window.speechSynthesis.speak(utterance);
      return;
    }

    setState('loading');
    try {
      const audio = await api.speakAssistantText({ text: value.slice(0, 1500), language: lang });
      const player = new Audio(`data:${audio.mimeType};base64,${audio.audioBase64}`);
      audioRef.current = player;
      player.onended = () => setState('idle');
      setState('playing');
      await player.play();
    } catch {
      setState('unavailable');
    }
  };

  const playing = state === 'playing';
  const pad = size === 'sm' ? 'h-10 px-4 text-sm' : 'h-12 px-5 text-base';
  const colors = tone === 'dark'
    ? 'border-2 border-white/30 text-white hover:bg-white/10'
    : 'border-2 border-neutral-300 bg-white text-green-800 hover:border-green-500 hover:bg-green-50';

  return (
    <span className={`inline-flex flex-col items-start gap-1 ${className}`}>
      <button
        type="button"
        onClick={playing ? stop : play}
        disabled={state === 'loading'}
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
      {state === 'unavailable' && (
        <span role="status" className="text-xs font-medium text-neutral-600">{t('common.listenUnavailable')}</span>
      )}
    </span>
  );
}
