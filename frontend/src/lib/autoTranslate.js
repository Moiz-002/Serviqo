// Client side of content translation. Interface text comes from the
// dictionaries; text people write (job titles, descriptions, proposals,
// reviews, messages) and text the server generates (notifications, price
// guidance) is translated through POST /api/translate.
//
// Every component on a page asks for its own strings; requests made within a
// few milliseconds are merged into one call, and results are kept in memory
// and localStorage so a text is fetched once per browser.

import { translateTexts } from '@/lib/api';

const STORAGE_KEY = 'serviqo_translations_v1';
const MAX_STORED = 3000;
const MAX_TEXT_CHARS = 2000;
const BATCH_DELAY_MS = 30;
const MAX_BATCH = 40;

const cache = new Map();
const inflight = new Set();
const queue = new Map();
const listeners = new Set();
let flushTimer = null;
let loaded = false;
let saveTimer = null;
let version = 0;

const keyOf = (target, text) => `${target}\u0000${text}`;

export function needsTranslation(text, target) {
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT_CHARS) return false;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const arabic = (text.match(/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g) || []).length;
  return target === 'ur' ? latin >= 2 && latin > arabic : arabic >= 2 && arabic > latin;
}

function loadStored() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
    if (Array.isArray(stored)) stored.forEach(([key, value]) => cache.set(key, value));
  } catch {
    // A corrupt cache is simply rebuilt.
  }
}

function persist() {
  if (typeof window === 'undefined') return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const entries = [...cache.entries()].slice(-MAX_STORED);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // Storage full or blocked: the in-memory cache still works.
    }
  }, 500);
}

function notify() {
  version += 1;
  listeners.forEach((listener) => listener());
}

async function flush() {
  flushTimer = null;
  const items = [...queue.values()];
  queue.clear();
  for (let i = 0; i < items.length; i += MAX_BATCH) {
    const batch = items.slice(i, i + MAX_BATCH);
    const byTarget = new Map();
    batch.forEach((item) => {
      if (!byTarget.has(item.target)) byTarget.set(item.target, []);
      byTarget.get(item.target).push(item.text);
    });
    await Promise.all([...byTarget.entries()].map(async ([target, texts]) => {
      try {
        const data = await translateTexts(texts, target);
        texts.forEach((text, index) => {
          const translated = data.translations?.[index];
          // Unchanged text from a partial (AI unavailable) answer is not cached,
          // so it is retried on the next page view.
          if (translated && (translated !== text || !data.partial)) cache.set(keyOf(target, text), translated);
        });
        persist();
      } catch {
        // Network or rate-limit failure: keep showing the original text.
      } finally {
        texts.forEach((text) => inflight.delete(keyOf(target, text)));
      }
    }));
  }
  notify();
}

/** Returns the cached translation, or undefined if there is none yet. */
export function getTranslation(text, target) {
  loadStored();
  return cache.get(keyOf(target, text));
}

/** Queues text for translation unless it is cached or already requested. */
export function requestTranslation(text, target) {
  if (!needsTranslation(text, target)) return;
  loadStored();
  const key = keyOf(target, text);
  if (cache.has(key) || inflight.has(key) || queue.has(key)) return;
  inflight.add(key);
  queue.set(key, { text, target });
  if (!flushTimer) flushTimer = setTimeout(flush, BATCH_DELAY_MS);
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getVersion = () => version;
