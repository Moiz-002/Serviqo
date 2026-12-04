'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { dictionaries, LOCALE_COOKIE, LOCALES, RTL_LOCALES } from './dictionaries';

const LanguageContext = createContext(null);
const ONE_YEAR = 60 * 60 * 24 * 365;

function lookup(dictionary, key) {
  return key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), dictionary);
}

function interpolate(value, vars) {
  if (typeof value !== 'string' || !vars) return value;
  return value.replace(/\{(\w+)\}/g, (match, name) => (vars[name] ?? match));
}

// Western digits are standard in Pakistani Urdu UIs (prices, phone numbers),
// so Urdu formatting forces the Latin numbering system.
const INTL_LOCALE = { en: 'en-PK', ur: 'ur-PK-u-nu-latn' };

export function LanguageProvider({ initialLocale = 'en', children }) {
  const [locale, setLocaleState] = useState(LOCALES.includes(initialLocale) ? initialLocale : 'en');

  const setLocale = useCallback((next) => {
    if (!LOCALES.includes(next)) return;
    setLocaleState(next);
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
    document.documentElement.lang = next;
    document.documentElement.dir = RTL_LOCALES.includes(next) ? 'rtl' : 'ltr';
  }, []);

  const value = useMemo(() => {
    const dictionary = dictionaries[locale];

    const t = (key, vars) => {
      let result = lookup(dictionary, key);
      if (result === undefined) result = lookup(dictionaries.en, key);
      if (result === undefined) return key;
      return interpolate(result, vars);
    };

    const formatNumber = (amount) => Number(amount || 0).toLocaleString('en-PK');

    const formatMoney = (amount) => t('common.rupees', { amount: formatNumber(amount) });

    const formatDate = (date, options = { day: 'numeric', month: 'short', year: 'numeric' }) => {
      if (!date) return '';
      try {
        return new Intl.DateTimeFormat(INTL_LOCALE[locale], options).format(new Date(date));
      } catch {
        return new Date(date).toLocaleDateString();
      }
    };

    // Data values (category / city names) are stored in English in the
    // database; translate them for display only.
    const tCategory = (name) => (name ? dictionary.categories?.[name] || name : '');
    const tCity = (name) => (name ? dictionary.cities?.[name] || name : '');
    const tUrgency = (id) => (id ? dictionary.urgency?.[id] || id : '');
    const tStatus = (id) => (id ? dictionary.status?.[id] || id : '');
    const tSkill = (name) => (name ? dictionary.skills?.[name] || name : '');
    const tDay = (short) => (short ? dictionary.days?.[short] || short : '');
    const tResponse = (value) => (value ? dictionary.responseTimes?.[value] || value : '');
    // Times are stored as "06:00 AM"; Urdu names the part of the day instead
    // of AM / PM, the way people say it: صبح، دوپہر، شام، رات.
    const tTime = (value) => {
      if (!value || locale !== 'ur') return value || '';
      const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(String(value).trim());
      if (!match) return value;
      const [, h, m, period] = match;
      let hour24 = Number(h) % 12;
      if (period.toUpperCase() === 'PM') hour24 += 12;
      const part = hour24 < 12 ? 'صبح' : hour24 < 16 ? 'دوپہر' : hour24 < 19 ? 'شام' : 'رات';
      return `${Number(h)}:${m} ${part}`;
    };
    // Budget ranges are stored as text such as "2,000 - 10,000 PKR".
    const tBudget = (text) => {
      if (!text || locale !== 'ur') return text || '';
      return String(text).replace(/^Above\s+(.+)$/i, '$1 سے زیادہ').replace(/PKR/g, 'روپے');
    };

    return {
      locale,
      dir: RTL_LOCALES.includes(locale) ? 'rtl' : 'ltr',
      isUrdu: locale === 'ur',
      setLocale,
      t,
      formatNumber,
      formatMoney,
      formatDate,
      tCategory,
      tCity,
      tUrgency,
      tStatus,
      tBudget,
      tSkill,
      tDay,
      tResponse,
      tTime,
    };
  }, [locale, setLocale]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

// For screens that can render outside the provider (global-error.jsx replaces
// the root layout). Returns null there instead of throwing.
export function useOptionalLanguage() {
  return useContext(LanguageContext);
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside <LanguageProvider>');
  return context;
}

export const useT = () => useLanguage().t;
