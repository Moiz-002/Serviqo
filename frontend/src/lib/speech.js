'use client';

// One speech player for the whole app (assistant replies, "Listen" buttons,
// voice registration). Rules:
//  - Only one clip ever plays: starting a new one stops the current one and
//    aborts its pending request.
//  - Asking for the clip that is already loading or playing is ignored, so a
//    double tap or a bubbled click never speaks twice or sends a second request.
//  - A request that finishes after a newer one started is thrown away instead
//    of playing over it.
//  - Clips are cached per language + text, so replaying costs no request
//    (Gemini's free tier allows only ~10 speech requests per model per day).

import { useSyncExternalStore } from 'react';

const MAX_CACHED = 30;
const cache = new Map(); // `${lang}:${text}` -> data URL
const listeners = new Set();

let current = { key: null, status: 'idle' }; // status: idle | loading | playing
let token = 0;
let audio = null;
let controller = null;

function emit(next) {
  current = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => current;
const getServerSnapshot = () => ({ key: null, status: 'idle' });

/** { key, status } of the clip currently loading or playing. */
export function useSpeechState() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export const URDU_SCRIPT = /[؀-ۿ]/;

/** Language to speak in: follows the text's script, not the page. */
export function speechLanguage(text, fallback = 'en') {
  return URDU_SCRIPT.test(text) ? 'ur' : fallback;
}

function deviceVoice(lang) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  return window.speechSynthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith(lang)) || null;
}

/** Stops whatever is speaking and cancels its pending request. */
export function stopSpeech() {
  token += 1;
  controller?.abort();
  controller = null;
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio = null;
  }
  if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  if (current.status !== 'idle') emit({ key: null, status: 'idle' });
}

/** Stops only if `key` is the clip loading or playing (e.g. on unmount). */
export function stopSpeechFor(key) {
  if (current.key === key && current.status !== 'idle') stopSpeech();
}

function speakWithDevice(text, lang, myToken, key) {
  const voice = deviceVoice(lang);
  if (!voice) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = lang === 'ur' ? 'ur-PK' : 'en-US';
  utterance.rate = 0.95;
  const done = () => { if (token === myToken) emit({ key: null, status: 'idle' }); };
  utterance.onend = done;
  utterance.onerror = done;
  emit({ key, status: 'playing' });
  window.speechSynthesis.speak(utterance);
  return true;
}

/**
 * Speaks `text` once.
 * @param {object} options
 * @param {string} options.text  exactly what should be heard
 * @param {'ur'|'en'} [options.language]  defaults to the text's script
 * @param {string} [options.key]  identifies the button/message; defaults to the text
 * @param {(body: object, signal: AbortSignal) => Promise<{audioBase64: string, mimeType: string}>} options.fetchAudio
 *        server speech; receives an AbortSignal
 * @param {boolean} [options.preferDevice]  use the on-device voice first when one exists (free)
 * @returns {Promise<'played'|'ignored'|'failed'|'cancelled'>}
 */
export async function speak({ text, language, key, fetchAudio, preferDevice = false }) {
  const clean = String(text || '').trim().slice(0, 1500);
  if (!clean || typeof window === 'undefined') return 'failed';
  const lang = language || speechLanguage(clean);
  const id = key || `${lang}:${clean}`;

  // Same clip already loading or playing: do not repeat it.
  if (current.key === id && current.status !== 'idle') return 'ignored';

  stopSpeech();
  const myToken = token;

  if (preferDevice && speakWithDevice(clean, lang, myToken, id)) return 'played';

  const cacheKey = `${lang}:${clean}`;
  let src = cache.get(cacheKey);
  if (!src) {
    if (!fetchAudio) return speakWithDevice(clean, lang, myToken, id) ? 'played' : 'failed';
    emit({ key: id, status: 'loading' });
    controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    try {
      const result = await fetchAudio({ text: clean, language: lang }, controller?.signal);
      if (token !== myToken) return 'cancelled';
      src = `data:${result.mimeType || 'audio/wav'};base64,${result.audioBase64}`;
      cache.set(cacheKey, src);
      if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
    } catch (error) {
      if (token !== myToken) return 'cancelled';
      controller = null;
      // Server voice unavailable (e.g. daily quota): use the device voice if any.
      if (speakWithDevice(clean, lang, myToken, id)) return 'played';
      emit({ key: null, status: 'idle' });
      const failure = new Error(error?.message || 'Speech failed');
      failure.status = error?.status;
      throw failure;
    } finally {
      if (token === myToken) controller = null;
    }
  }

  if (token !== myToken) return 'cancelled';
  const player = new Audio(src);
  audio = player;
  const done = () => {
    if (token !== myToken) return;
    audio = null;
    emit({ key: null, status: 'idle' });
  };
  player.onended = done;
  player.onerror = done;
  emit({ key: id, status: 'playing' });
  try {
    await player.play();
    return 'played';
  } catch {
    // Autoplay blocked or decoding failed.
    done();
    return 'failed';
  }
}

/** Toggle helper for "Listen" buttons: stops if this key is active, else speaks. */
export function toggleSpeech(options) {
  const id = options.key || `${options.language || speechLanguage(options.text)}:${String(options.text || '').trim()}`;
  if (current.key === id && current.status !== 'idle') {
    stopSpeech();
    return Promise.resolve('cancelled');
  }
  return speak(options);
}
