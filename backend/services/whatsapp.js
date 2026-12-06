const fs = require('fs');
const path = require('path');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const {
  default: makeWASocket,
  DisconnectReason,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
} = require('@whiskeysockets/baileys');

// libsignal (inside Baileys) prints a full stack trace with console.error
// every time it cannot decrypt an *incoming* message to the linked number
// ("Session error: Bad MAC", "Failed to decrypt message…"), plus info lines
// for every session change. Serviqo only sends OTPs and never reads incoming
// messages, so these are harmless; they are counted and summarised instead of
// flooding the server log. Every other console message is untouched.
const LIBSIGNAL_NOISE = [
  /^Session error:/,
  /^Failed to decrypt message with any known session/,
  /^Closing open session in favor of incoming prekey bundle/,
  /^Decrypted message with closed session/,
  /^Closing session:/,
  /^Opening session:/,
  /^Removing old closed session:/,
  /^Session already (closed|open)/,
  /^Migrating session to:/,
];
let suppressedSignalLogs = 0;
let signalSummaryTimer;
function installLibsignalLogFilter() {
  if (process.env.WHATSAPP_VERBOSE_SIGNAL_LOGS === 'true' || console.__serviqoSignalFilter) return;
  for (const level of ['error', 'warn', 'info', 'log']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      if (typeof args[0] === 'string' && LIBSIGNAL_NOISE.some((re) => re.test(args[0]))) {
        suppressedSignalLogs += 1;
        if (!signalSummaryTimer) {
          signalSummaryTimer = setTimeout(() => {
            signalSummaryTimer = null;
            const count = suppressedSignalLogs;
            suppressedSignalLogs = 0;
            process.stdout.write(`[whatsapp] ${count} incoming-message decryption notice(s) hidden (harmless for OTP sending). Set WHATSAPP_VERBOSE_SIGNAL_LOGS=true to show them.\n`);
          }, 60_000);
          signalSummaryTimer.unref?.();
        }
        return;
      }
      original(...args);
    };
  }
  console.__serviqoSignalFilter = true;
}
installLibsignalLogFilter();

const CONNECT_TIMEOUT_MS = Number(process.env.WHATSAPP_CONNECT_TIMEOUT_MS) || 20000;
const MAX_BACKOFF_MS = 60000;

let socket;
let reconnectTimer;
let connecting;
let connectionState = 'closed'; // closed | connecting | qr | open | logged_out | replaced
let connectionWaiters = [];
let reconnectAttempts = 0;
let lastDisconnect = null;
let lastSendError = null;
let connectedAt = null;
let waVersion = null;

const DISCONNECT_NAMES = Object.fromEntries(
  Object.entries(DisconnectReason).map(([name, code]) => [code, name]),
);

function isEnabled() {
  return process.env.WHATSAPP_OTP_ENABLED === 'true';
}

function getAuthDirectory() {
  return path.resolve(process.env.WHATSAPP_AUTH_DIR || './auth_info_baileys');
}

function settleWaiters(error) {
  const waiters = connectionWaiters;
  connectionWaiters = [];
  waiters.forEach(({ resolve, reject }) => (error ? reject(error) : resolve()));
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectAttempts += 1;
  const delay = Math.min(MAX_BACKOFF_MS, 2000 * 2 ** Math.min(reconnectAttempts - 1, 5));
  reconnectTimer = setTimeout(() => {
    connectWhatsApp().catch((error) => console.error('WhatsApp reconnect failed:', error.message));
  }, delay);
  reconnectTimer.unref?.();
}

// WhatsApp rejects clients that announce an old web version (the connection
// closes with 405 before a QR or session is accepted), so ask for the
// current version instead of relying on the one bundled with the package.
async function resolveWaVersion() {
  if (waVersion) return waVersion;
  try {
    const latest = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(8000) });
    if (latest?.version) waVersion = latest.version;
  } catch {
    // Fall back to the version bundled with Baileys.
  }
  return waVersion;
}

async function connectWhatsApp() {
  if (!isEnabled() || socket) return;
  if (connecting) return connecting;

  connecting = (async () => {
    const authDirectory = getAuthDirectory();
    fs.mkdirSync(authDirectory, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(authDirectory);
    const version = await resolveWaVersion();

    const sock = makeWASocket({
      auth: state,
      logger: pino({ level: 'silent' }),
      ...(version && { version }),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    socket = sock;
    connectionState = 'connecting';

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', ({ connection, lastDisconnect: closeInfo, qr }) => {
      if (socket !== sock) return; // An older socket closing after a reconnect.

      if (qr) {
        connectionState = 'qr';
        console.log('Scan this QR code with the WhatsApp number used for OTP delivery (WhatsApp > Linked devices):');
        qrcode.generate(qr, { small: true });
      }

      if (connection === 'open') {
        connectionState = 'open';
        connectedAt = new Date();
        reconnectAttempts = 0;
        lastSendError = null;
        settleWaiters();
        console.log('WhatsApp OTP service connected');
      }

      if (connection === 'close') {
        socket = undefined;
        const statusCode = closeInfo?.error?.output?.statusCode;
        const reason = DISCONNECT_NAMES[statusCode] || closeInfo?.error?.message || 'unknown';
        lastDisconnect = { statusCode: statusCode ?? null, reason, at: new Date() };

        if (statusCode === DisconnectReason.loggedOut) {
          connectionState = 'logged_out';
          settleWaiters(new Error('WhatsApp session was logged out. Delete the auth folder and scan a new QR code.'));
          console.error(`WhatsApp session logged out. Delete ${getAuthDirectory()} and restart the backend to scan a new QR code.`);
          return;
        }
        if (statusCode === DisconnectReason.connectionReplaced) {
          // Another process opened the same session (a second backend, or the
          // same auth folder on another machine). Reconnecting here would just
          // kick that one off in a loop.
          connectionState = 'replaced';
          settleWaiters(new Error('This WhatsApp session was opened somewhere else.'));
          console.error('WhatsApp session was opened by another process using the same auth folder. Only one backend can use a session.');
          return;
        }

        connectionState = 'closed';
        console.warn(`WhatsApp connection closed (${statusCode ?? '-'} ${reason}); reconnecting.`);
        // 515 (restartRequired) after pairing is expected and is not an error.
        if (statusCode !== DisconnectReason.restartRequired) {
          settleWaiters(new Error(`WhatsApp connection closed: ${reason}`));
        }
        scheduleReconnect();
      }
    });
  })();

  try {
    await connecting;
  } finally {
    connecting = undefined;
  }
}

function waitForConnection(timeoutMs = CONNECT_TIMEOUT_MS) {
  if (connectionState === 'open' && socket) return Promise.resolve();
  if (connectionState === 'logged_out') {
    return Promise.reject(new Error('WhatsApp session is logged out. Delete the auth folder and scan a new QR code.'));
  }
  if (connectionState === 'qr') {
    return Promise.reject(new Error('WhatsApp is waiting for its QR code to be scanned in the backend terminal.'));
  }
  // Not connected and no retry pending (e.g. replaced): try again now.
  if (!socket) {
    clearTimeout(reconnectTimer);
    connectWhatsApp().catch((error) => console.error('WhatsApp connect failed:', error.message));
  }

  return new Promise((resolve, reject) => {
    const waiter = {
      resolve: () => { clearTimeout(timer); resolve(); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    };
    const timer = setTimeout(() => {
      connectionWaiters = connectionWaiters.filter((item) => item !== waiter);
      reject(new Error(`WhatsApp did not connect within ${Math.round(timeoutMs / 1000)}s (state: ${connectionState}).`));
    }, timeoutMs);
    connectionWaiters.push(waiter);
  });
}

async function startWhatsAppOtp() {
  if (isEnabled()) await connectWhatsApp();
}

function toWhatsAppNumber(phone) {
  let digits = String(phone).replace(/\D/g, '');
  if (/^03\d{9}$/.test(digits)) digits = `92${digits.slice(1)}`; // 0300 1234567
  if (/^3\d{9}$/.test(digits)) digits = `92${digits}`; // 300 1234567
  if (/^0092\d{10}$/.test(digits)) digits = digits.slice(2); // 0092 300 1234567
  return digits;
}

async function sendWhatsAppOtp(phone, otp) {
  if (!isEnabled()) return;
  const number = toWhatsAppNumber(phone);
  if (!/^\d{8,15}$/.test(number)) {
    throw new Error('Invalid phone number for WhatsApp delivery');
  }

  try {
    await waitForConnection();

    const [account] = await socket.onWhatsApp(number).catch(() => []);
    if (account && account.exists === false) {
      const error = new Error('This number is not on WhatsApp');
      error.code = 'NOT_ON_WHATSAPP';
      throw error;
    }
    const jid = account?.jid || `${number}@s.whatsapp.net`;

    const message = await socket.sendMessage(jid, {
      text: `Your Serviqo verification code is: *${otp}*\nThis code expires in 10 minutes. Do not share it with anyone.`,
    });
    if (!message?.key?.id) {
      throw new Error('WhatsApp did not confirm the OTP message');
    }
    lastSendError = null;
  } catch (error) {
    lastSendError = { message: error.message, at: new Date() };
    throw error;
  }
}

/** Connection details for /api/health and troubleshooting. No secrets. */
function getWhatsAppStatus() {
  if (!isEnabled()) return { enabled: false };
  return {
    enabled: true,
    state: connectionState,
    connectedAt,
    lastDisconnect,
    lastSendError,
    reconnectAttempts,
    webVersion: waVersion ? waVersion.join('.') : 'bundled',
  };
}

module.exports = { startWhatsAppOtp, sendWhatsAppOtp, getWhatsAppStatus, toWhatsAppNumber };
