import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { generateReply } from './aiBrain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = path.resolve(__dirname, '..', 'auth_info_baileys');

let sock = null;
const waState = {
  status: 'disconnected', // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
  qrDataUrl: null,
  phoneNumber: null,
  lastError: null
};

function extractMessageText(msg) {
  const m = msg.message;
  if (!m) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    ''
  ).trim();
}

export function getWhatsAppStatus() {
  return { ...waState };
}

export async function startWhatsApp() {
  if (process.env.ENABLE_WHATSAPP === 'false') {
    waState.status = 'disabled';
    return;
  }

  try {
    waState.status = 'connecting';
    waState.lastError = null;

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['JADE AI', 'Chrome', '1.0.0']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        waState.status = 'qr_ready';
        waState.qrDataUrl = await QRCode.toDataURL(qr);
      }

      if (connection === 'open') {
        waState.status = 'connected';
        waState.qrDataUrl = null;
        waState.phoneNumber = sock.user?.id?.split(':')[0] || null;
        console.log('[WhatsApp] Connected as:', waState.phoneNumber);
      } else if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        waState.status = 'disconnected';
        waState.qrDataUrl = null;
        waState.phoneNumber = null;

        if (shouldReconnect) {
          console.log('[WhatsApp] Connection closed, reconnecting in 5s...');
          setTimeout(() => startWhatsApp(), 5000);
        } else {
          console.log('[WhatsApp] Logged out. Please scan QR again from Admin Portal.');
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages) {
        if (!msg.message || msg.key.fromMe) continue;
        const remoteJid = msg.key.remoteJid;
        if (!remoteJid || remoteJid === 'status@broadcast' || remoteJid.endsWith('@g.us')) {
          continue;
        }

        const text = extractMessageText(msg);
        if (!text) continue;

        try {
          await sock.sendPresenceUpdate('composing', remoteJid);
          const result = await generateReply({
            sessionId: `wa_${remoteJid}`,
            userMessage: text,
            source: 'whatsapp'
          });
          await sock.sendMessage(remoteJid, { text: result.reply });
          await sock.sendPresenceUpdate('paused', remoteJid);
        } catch (err) {
          console.error('[WhatsApp] Reply error:', err);
        }
      }
    });
  } catch (err) {
    waState.status = 'disconnected';
    waState.lastError = err.message;
    console.error('[WhatsApp] Startup error:', err);
  }
}

export async function logoutWhatsApp() {
  try {
    if (sock) {
      await sock.logout().catch(() => {});
      sock = null;
    }
    await fs.rm(AUTH_DIR, { recursive: true, force: true });
    waState.status = 'disconnected';
    waState.qrDataUrl = null;
    waState.phoneNumber = null;
    setTimeout(() => startWhatsApp(), 1000);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
