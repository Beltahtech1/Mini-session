const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers } = require('@whiskeysockets/baileys');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const SHORT_TTL = 30 * 60 * 1000;
const jobs = new Map();
fs.mkdirSync(DATA_DIR, { recursive: true });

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
function safeRemove(dir) {
  if (dir && path.resolve(dir).startsWith(DATA_DIR + path.sep)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
function exportAuth(dir) {
  const files = {};
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.json')) {
        const rel = path.relative(dir, full).split(path.sep).join('/');
        files[rel] = fs.readFileSync(full, 'utf8');
      }
    }
  }
  walk(dir);
  const payload = { format: 'BELTAH-MD-AUTH-V1', createdAt: new Date().toISOString(), files };
  return 'BELTAH-MD~' + Buffer.from(JSON.stringify(payload)).toString('base64url');
}
function publicJob(job) {
  return { id: job.id, status: job.status, mode: job.mode, duration: job.duration,
    qr: job.qrData || null, pairingCode: job.pairingCode || null,
    error: job.error || null, expiresAt: job.expiresAt || null };
}
async function stopJob(job, removeShort = false) {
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

async function createSession({ mode, duration, phone, profile }) {
  if (!['pairing', 'qr'].includes(mode)) throw new Error('Choose pairing or QR mode.');
  if (!['long', 'short'].includes(duration)) throw new Error('Choose long or short session.');
  if (!profiles[profile]) throw new Error('Unsupported browser profile.');
  if (mode === 'pairing' && (!/^\d{8,15}$/.test(phone))) throw new Error('Enter your phone number with country code, digits only.');
  const id = crypto.randomUUID();
  const authDir = path.join(DATA_DIR, duration === 'long' ? 'long-sessions' : 'short-sessions', id);
  fs.mkdirSync(authDir, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const job = { id, mode, duration, authDir, status: 'starting', createdAt: Date.now(), socket: null };
  jobs.set(id, job);
  const socket = makeWASocket({
    auth: state,
    browser: profiles[profile](),
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000
  });
  job.socket = socket;
  socket.ev.on('creds.update', saveCreds);
  socket.ev.on('connection.update', async (update) => {
    if (update.qr && mode === 'qr') {
      job.qrData = await QRCode.toDataURL(update.qr, { width: 280, margin: 1 });
      job.status = 'scan_qr';
    }
    if (update.connection === 'open') {
      job.status = 'connected';
      job.connectedAt = Date.now();
      try { job.session = exportAuth(authDir); } catch (e) { job.error = 'Could not export session files.'; }
      if (duration === 'short') expireJob(job);
    }
    if (update.connection === 'close') {
      const code = update.lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        job.status = 'logged_out';
        if (duration === 'short') safeRemove(authDir);
      } else if (job.status !== 'connected') {
        job.status = 'disconnected';
        job.error = 'WhatsApp connection closed. Start a new session and try again.';
      }
    }
  });
  if (mode === 'pairing') {
    job.status = 'requesting_code';
    try {
      await new Promise(resolve => setTimeout(resolve, 1800));
      const code = await socket.requestPairingCode(phone);
      job.pairingCode = String(code).match(/.{1,4}/g)?.join('-') || code;
      job.status = 'enter_code';
    } catch (e) {
      job.status = 'error';
      job.error = e.message || 'Could not generate pairing code.';
      try { socket.end(undefined); } catch {}
      if (duration === 'short') safeRemove(authDir);
    }
  }
  return job;
}

app.post('/api/session', async (req, res) => {
  try {
    const job = await createSession({
      mode: req.body.mode,
      duration: req.body.duration,
      phone: cleanPhone(req.body.phone),
      profile: req.body.profile || 'chrome-linux'
    });
    res.json(publicJob(job));
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.get('/api/session/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Session request not found or expired.' });
  res.json({ ...publicJob(job), session: job.status === 'connected' ? job.session : null });
});
app.delete('/api/session/:id', async (req, res) => {
  const job = jobs.get(req.params.id);
  if (job) await stopJob(job, true);
  res.json({ success: true });
});
app.get('/health', (_req, res) => res.json({ ok: true, service: 'Beltah-MD Sessions' }));

setInterval(() => {
  for (const job of jobs.values()) {
    if (job.duration === 'short' && Date.now() - job.createdAt > SHORT_TTL && !job.expiresAt) {
      stopJob(job, true);
    }
    if (job.duration === 'long' && job.status === 'connected' && !job.session) {
      try { job.session = exportAuth(job.authDir); } catch {}
    }
  }
}, 60000).unref();

app.listen(PORT, '0.0.0.0', () => console.log('Beltah-MD Sessions listening on ' + PORT));