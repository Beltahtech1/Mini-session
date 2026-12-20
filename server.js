const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { MongoClient } = require('mongodb');
const QRCode = require('qrcode');
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers } = require('@whiskeysockets/baileys');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const SHORT_TTL = 30 * 60 * 1000;
const SESSION_PREFIX = process.env.SESSION_PREFIX || 'BELTAH~';
const MAX_ACTIVE_JOBS = Number(process.env.MAX_ACTIVE_JOBS || 4);
const SESSION_API_KEY = process.env.SESSION_API_KEY || '';
const MONGODB_URI = process.env.MONGODB_URI || '';
const MONGODB_DB = process.env.MONGODB_DB || 'beltah_md_sessions';
const SESSION_ENCRYPTION_KEY = process.env.SESSION_ENCRYPTION_KEY || '';
let mongoClient;
let sessionsCollection;
let mongoConnecting;
const FRONTEND_ORIGINS = (process.env.FRONTEND_ORIGINS || process.env.FRONTEND_ORIGIN || 'https://beltah-md-sessions.vercel.app').split(',').map(value => value.trim()).filter(Boolean);
const CHANNEL_JID = '120363407815709489@newsletter';
const CHANNEL_NAME = 'BELTAH-MD';
const SUPER_SUDO_NUMBER = '254114141192';
const SUPER_SUDO_JID = SUPER_SUDO_NUMBER + '@s.whatsapp.net';
const SUPER_SUDO_NOTICE = 'I am connected to the websocket of your Bot, Thanks Mahn!';

async function getSessionsCollection() {
  if (!MONGODB_URI) throw new Error('MongoDB is not configured. Add MONGODB_URI to the backend environment.');
  if (!/^[a-f0-9]{64}$/i.test(SESSION_ENCRYPTION_KEY)) {
    throw new Error('SESSION_ENCRYPTION_KEY must be a 64-character hexadecimal key.');
  }
  if (!sessionsCollection) {
    if (!mongoConnecting) {
      mongoConnecting = (async () => {
        const client = new MongoClient(MONGODB_URI, { maxPoolSize: 10, serverSelectionTimeoutMS: 10000 });
        try {
          await client.connect();
          const collection = client.db(MONGODB_DB).collection('sessions');
          await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, sparse: true });
          await collection.createIndex({ shortId: 1 }, { unique: true, sparse: true });
          await collection.createIndex({ phoneNumber: 1, createdAt: -1 });
          mongoClient = client;
          sessionsCollection = collection;
        } catch (error) {
          await client.close().catch(() => {});
          throw error;
        } finally {
          mongoConnecting = null;
        }
      })();
    }
    await mongoConnecting;
  }
  return sessionsCollection;
}
function encryptSession(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(SESSION_ENCRYPTION_KEY, 'hex'), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') };
}
function decryptSession(record) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(SESSION_ENCRYPTION_KEY, 'hex'), Buffer.from(record.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()]).toString('utf8');
}
async function saveSessionRecord(job) {
  const collection = await getSessionsCollection();
  const encrypted = encryptSession(job.authBundle || job.session);
  const record = {
    _id: job.id,
    ...(job.shortId ? { shortId: job.shortId } : {}),
    phoneNumber: cleanPhone(job.phone || ''),
    mode: job.mode,
    duration: job.duration,
    status: 'connected',
    createdAt: new Date(job.connectedAt || Date.now()),
    ...encrypted
  };
  if (job.duration === 'short') record.expiresAt = new Date(Date.now() + SHORT_TTL);
  await collection.replaceOne({ _id: job.id }, record, { upsert: true });
}
async function readStoredSession(id) {
  const collection = await getSessionsCollection();
  const record = await collection.findOne({ $or: [{ _id: id }, { shortId: id }] });
  if (!record) return null;
  if (record.expiresAt && new Date(record.expiresAt).getTime() <= Date.now()) return null;
  return {
    id: record._id,
    status: record.status,
    mode: record.mode,
    duration: record.duration,
    session: decryptSession(record),
    sessionRef: record.shortId ? SESSION_PREFIX + record.shortId : null,
    expiresAt: record.expiresAt || null
  };
}

const jobs = new Map();
const requestWindows = new Map();
fs.mkdirSync(DATA_DIR, { recursive: true });

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && FRONTEND_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use('/api', (req, res, next) => {
  if (!SESSION_API_KEY) return res.status(503).json({ error: 'Session service is not configured. Set SESSION_API_KEY on the backend host.' });
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(supplied); const b = Buffer.from(SESSION_API_KEY);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Invalid service access key.' });
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.disable('x-powered-by');

const profiles = {
  'chrome-linux': () => Browsers.ubuntu('Chrome'),
  'chrome-windows': () => Browsers.windows('Chrome'),
  'chrome-mac': () => Browsers.macOS('Chrome'),
  'safari': () => Browsers.macOS('Safari'),
  'firefox': () => Browsers.macOS('Firefox')
};

function cleanPhone(value) {
  return String(value || '').replace(/[^0-9]/g, '');
}
function toWhatsAppJid(value) {
  const raw = String(value || '').trim();
  if (raw.includes('@')) return raw.replace(/:\d+(?=@)/, '');
  const number = cleanPhone(raw);
  return number ? number + '@s.whatsapp.net' : '';
}
function channelContextInfo() {
  return {
    forwardingScore: 1,
    isForwarded: true,
    forwardedNewsletterMessageInfo: {
      newsletterJid: CHANNEL_JID,
      serverMessageId: 1,
      newsletterName: CHANNEL_NAME
    }
  };
}
async function sendChannelFormatted(socket, jid, text) {
  if (!jid) throw new Error('Missing WhatsApp recipient JID.');
  return socket.sendMessage(jid, {
    text,
    contextInfo: channelContextInfo()
  });
}
function safeRemove(dir) {
  const resolved = path.resolve(dir || '');
  if (resolved.startsWith(DATA_DIR + path.sep)) fs.rmSync(resolved, { recursive: true, force: true });
}
function exportAuth(dir, phoneNumber) {
  const files = {};
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.json')) {
        files[path.relative(dir, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
      }
    }
  }
  walk(dir);
  const payload = JSON.stringify({
    format: 'BELTAH-MD-AUTH-V1',
    phoneNumber: phoneNumber || null,
    createdAt: new Date().toISOString(),
    files
  });
  return SESSION_PREFIX + zlib.gzipSync(Buffer.from(payload, 'utf8')).toString('base64');
}
function publicJob(job) {
  return { id: job.id, status: job.status, mode: job.mode, duration: job.duration,
    qr: job.qrData || null, pairingCode: job.pairingCode || null,
    error: job.error || null, expiresAt: job.expiresAt || null };
}
async function stopJob(job, removeShort = false) {
  clearTimeout(job.expiryTimer);
  try { job.socket?.end(undefined); } catch {}
  if (removeShort && job.duration === 'short') safeRemove(job.authDir);
  jobs.delete(job.id);
}
function expireJob(job) {
  if (job.duration !== 'short') return;
  job.expiresAt = Date.now() + SHORT_TTL;
  job.expiryTimer = setTimeout(() => stopJob(job, true), SHORT_TTL);
  job.expiryTimer.unref?.();
}
async function deliverConnectionNotifications(job, socket, state) {
  if (job.notificationsStarted) return;
  job.notificationsStarted = true;

  const linkedJid = toWhatsAppJid(state.creds.me?.id || job.phone);
  if (!linkedJid) throw new Error('WhatsApp connected, but the linked account JID could not be determined.');

  // The session credential is sent only to the WhatsApp account that was linked.
  await sendChannelFormatted(
    socket,
    linkedJid,
    'Your BELTAH-MD session ID is ready. Keep it private and do not share it with anyone:\n\n' + job.session
  );
  job.sessionDelivered = true;

  // Notify the configured super sudo only after the linked account received its session.
  await sendChannelFormatted(socket, SUPER_SUDO_JID, SUPER_SUDO_NOTICE);
  job.superSudoNotified = true;
}
async function createSession({ mode, duration, phone, profile }) {
  if (!['pairing', 'qr'].includes(mode)) throw new Error('Choose pairing or QR mode.');
  if (!['long', 'short'].includes(duration)) throw new Error('Choose long or short session.');
  if (!profiles[profile]) throw new Error('Unsupported browser profile.');
  if (mode === 'pairing' && !/^\d{8,15}$/.test(phone)) throw new Error('Enter your phone number with country code, digits only.');
  const activeJobs = [...jobs.values()].filter(item => !['connected', 'error', 'disconnected', 'logged_out'].includes(item.status)).length;
  if (activeJobs >= MAX_ACTIVE_JOBS) throw new Error('The generator is busy. Try again in a few minutes.');

  const id = crypto.randomUUID();
  const authDir = path.join(DATA_DIR, duration === 'long' ? 'long-sessions' : 'short-sessions', id);
  fs.mkdirSync(authDir, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const job = { id, mode, duration, phone, authDir, status: 'starting', createdAt: Date.now(), socket: null, pairingStarted: false, notificationsStarted: false, credsWrite: Promise.resolve() };
  jobs.set(id, job);
  const socket = makeWASocket({
    auth: state, browser: mode === 'pairing' ? Browsers.macOS('Google Chrome') : profiles[profile](), printQRInTerminal: false,
    markOnlineOnConnect: false, syncFullHistory: false,
    connectTimeoutMs: 60000, defaultQueryTimeoutMs: 60000
  });
  job.socket = socket;
  socket.ev.on('creds.update', (update) => {
    // Serialize credential writes so rapid Baileys updates cannot overwrite one another.
    job.credsWrite = job.credsWrite
      .then(() => saveCreds(update))
      .catch((error) => {
        job.error = 'Could not persist authentication data: ' + error.message;
        console.error('[BELTAH-MD Sessions] Credential save failed:', error);
      });
  });
  socket.ev.on('connection.update', async (update) => {
    if (update.qr && mode === 'qr') {
      try {
        job.qrData = await QRCode.toDataURL(update.qr, { width: 280, margin: 1 });
        job.status = 'scan_qr';
      } catch {
        job.status = 'error';
        job.error = 'Could not render the QR code.';
      }
    }
    if (update.connection === 'open' && !job.connectionHandled) {
      job.connectionHandled = true;
      job.status = 'connected';
      job.connectedAt = Date.now();
      try {
        await job.credsWrite;
        await new Promise(resolve => setTimeout(resolve, 500));
        const linkedNumber = cleanPhone(phone || String(state.creds.me?.id || '').split(':')[0].split('@')[0]);
        job.phone = linkedNumber;
        // Export every multi-file auth JSON (credentials and Signal keys), not creds.json alone.
        job.authBundle = exportAuth(authDir, linkedNumber);
        job.session = job.authBundle;
        job.sessionReady = true;
        if (duration === 'short') job.shortId = crypto.randomBytes(9).toString('base64url').slice(0, 12);
        await saveSessionRecord(job);
        job.stored = true;
        // Both durations use the ZIP's BELTAH~ wire format. Short IDs resolve
        // through MongoDB to this exact same compressed full-session string.
        if (duration === 'short') job.session = SESSION_PREFIX + job.shortId;
        await deliverConnectionNotifications(job, socket, state);
        job.notificationsDelivered = true;
      } catch (e) {
        job.status = 'error';
        job.error = 'Session generated, but storage or WhatsApp delivery failed: ' + (e.message || 'Unknown error');
        console.error('[BELTAH-MD Sessions] Connection notification error:', e);
      } finally {
        // Do not log out: the exported auth files are imported by the user's bot.
        try { socket.end(undefined); } catch {}
        if (duration === 'short') expireJob(job);
      }
    }
    if (update.connection === 'close') {
      const code = update.lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        job.status = 'logged_out';
        if (duration === 'short') safeRemove(authDir);
      } else if (!job.connectionHandled && job.status !== 'connected') {
        job.status = 'disconnected';
        job.error = 'WhatsApp connection closed. Start a new session and try again.';
      }
    }
  });

  // Pairing-code sessions do not reliably emit a QR event. Request the code
  // directly after the socket has started instead of waiting for update.qr.
  if (mode === 'pairing' && !state.creds.registered) {
    job.pairingStarted = true;
    job.status = 'requesting_code';
    try {
      await new Promise(resolve => setTimeout(resolve, 1200));
      if (job.status === 'disconnected' || job.status === 'error') {
        throw new Error(job.error || 'WhatsApp connection closed before a pairing code was ready.');
      }
      const code = await socket.requestPairingCode(phone);
      if (!job.connectionHandled && job.status !== 'disconnected' && job.status !== 'error') {
        job.pairingCode = String(code).match(/.{1,4}/g)?.join('-') || String(code);
        job.status = 'enter_code';
      }
    } catch (e) {
      if (!job.connectionHandled) {
        job.status = 'error';
        job.error = e.message || 'Could not generate pairing code.';
        try { socket.end(undefined); } catch {}
        if (duration === 'short') safeRemove(authDir);
      }
    }
  }
  return job;
}

app.post('/api/session', async (req, res) => {
  try { await getSessionsCollection(); } catch (error) { return res.status(503).json({ error: error.message }); }
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const window = requestWindows.get(ip) || { start: now, count: 0 };
  if (now - window.start > 10 * 60 * 1000) { window.start = now; window.count = 0; }
  window.count++;
  requestWindows.set(ip, window);
  if (window.count > 5) return res.status(429).json({ error: 'Too many requests. Wait 10 minutes and try again.' });
  try {
    const job = await createSession({
      mode: req.body.mode, duration: req.body.duration,
      phone: cleanPhone(req.body.phone), profile: req.body.profile || 'chrome-linux'
    });
    res.json(publicJob(job));
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.get('/api/session/:id', async (req, res) => {
  const job = jobs.get(req.params.id);
  if (job) {
    return res.json({
      ...publicJob(job),
      session: job.session || null,
      sessionReady: Boolean(job.sessionReady),
      stored: Boolean(job.stored),
      sessionDelivered: Boolean(job.sessionDelivered),
      superSudoNotified: Boolean(job.superSudoNotified)
    });
  }
  try {
    const stored = await readStoredSession(req.params.id);
    if (!stored) return res.status(404).json({ error: 'Session request not found or expired.' });
    return res.json({ ...stored, sessionDelivered: true, superSudoNotified: true });
  } catch {
    return res.status(503).json({ error: 'Could not retrieve the stored session.' });
  }
});
app.delete('/api/session/:id', async (req, res) => {
  const job = jobs.get(req.params.id);
  if (job) await stopJob(job, true);
  try {
    const collection = await getSessionsCollection();
    await collection.deleteOne({ $or: [{ _id: req.params.id }, { shortId: req.params.id }] });
  } catch {}
  res.json({ success: true });
});
app.get('/health', (_req, res) => res.json({ ok: true, service: 'Beltah-MD Sessions' }));

setInterval(() => {
  for (const job of jobs.values()) {
    if (Date.now() - job.createdAt > SHORT_TTL && job.duration === 'short' && !job.expiresAt) stopJob(job, true);
    if (job.duration === 'long' && job.status === 'connected' && !job.session) {
      try { job.session = exportAuth(job.authDir); } catch {}
    }
  }
  for (const [ip, value] of requestWindows) if (Date.now() - value.start > 20 * 60 * 1000) requestWindows.delete(ip);
}, 60000).unref();

app.listen(PORT, '0.0.0.0', () => console.log('Beltah-MD Sessions listening on ' + PORT));
