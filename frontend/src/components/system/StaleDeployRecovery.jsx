'use client';

import { useEffect } from 'react';

const RELOAD_KEY = 'serviqo_chunk_reload_at';
const CHUNK_ERROR = /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed/i;

/**
 * After a new deployment, a tab that was already open asks for JavaScript
 * files that no longer exist and the page stops working until a hard
 * refresh. Reload once (at most every 30 s, so a real outage cannot loop)
 * to pick up the new version.
 */
export default function StaleDeployRecovery() {
  useEffect(() => {
    const recover = (reason) => {
      const message = String(reason?.message || reason || '');
      if (!CHUNK_ERROR.test(message) && reason?.name !== 'ChunkLoadError') return;
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
        if (Date.now() - last < 30_000) return;
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      } catch { /* storage blocked: still reload once */ }
      window.location.reload();
    };
    const onError = (event) => recover(event.error || event.message);
    const onRejection = (event) => recover(event.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}
