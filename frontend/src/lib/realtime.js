'use client';

import { io } from 'socket.io-client';
import { SOCKET_BASE } from './api';

let socket;

export function getRealtimeSocket() {
  if (!socket) {
    socket = io(SOCKET_BASE, {
      withCredentials: true,
      autoConnect: false,
      transports: ['websocket', 'polling'],
    });
    // The server rejects a socket opened before sign-in, and socket.io does
    // not retry after such a rejection. Retry shortly so a session that
    // starts later (or a token refreshed in another tab) still gets live
    // notifications without a page reload.
    let retries = 0;
    socket.on('connect', () => { retries = 0; });
    socket.on('connect_error', () => {
      if (retries >= 5 || socket.active) return;
      retries += 1;
      setTimeout(() => { if (!socket.connected) socket.connect(); }, 2000 * retries);
    });
  }
  if (!socket.connected) socket.connect();
  return socket;
}

/** Drops the socket so the next user/session opens a fresh, correctly authenticated one. */
export function resetRealtimeSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = undefined;
}
