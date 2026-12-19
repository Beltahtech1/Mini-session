# Beltah-MD Sessions

Beltah Tech WhatsApp session generator for BELTAH-MD. Supports pairing-code and QR authentication, long-lived and temporary sessions, and selectable Baileys browser identities.

## Requirements
- Node.js 20+
- Writable persistent storage for long sessions
- HTTPS in production
- A private `SESSION_API_KEY` (the browser asks for this key; never put it in `public/config.js`)

## Run locally
```bash
npm install
npm start
```
Open http://localhost:3000.

## VPS deployment (recommended: PM2 + Nginx)

The VPS setup runs as a dedicated PM2 process named `beltah-md-sessions`, listens on port `3010` by default, and stores sessions separately under `/var/lib/beltah-md-sessions/data`. It does not stop, delete, or restart other PM2 processes, including your BELTAH-MD WhatsApp bot.

1. Clone the repository on your VPS and enter the project directory:
   ```bash
   git clone https://github.com/Beltahtech1/Mini-session.git
   cd Mini-session
   ```
2. Create the environment file and set a strong secret:
   ```bash
   cp .env.example .env
   openssl rand -hex 32
   nano .env
   ```
   Paste the generated value as `SESSION_API_KEY`. Set `FRONTEND_ORIGINS` to the exact origin(s) of your frontend, separated by commas. Keep `PORT=3010` and the separate `DATA_DIR` unless you have a reason to change them.
3. Create the persistent directory and give it to the Linux user that will run PM2:
   ```bash
   sudo mkdir -p /var/lib/beltah-md-sessions/data
   sudo chown -R "$USER":"$USER" /var/lib/beltah-md-sessions
   chmod 600 .env
   ```
4. Deploy only this service:
   ```bash
   chmod +x deploy-vps.sh
   ./deploy-vps.sh
   ```
   The script installs dependencies and starts/reloads only the `beltah-md-sessions` PM2 app. It does not use `pm2 delete all` or restart unrelated apps.
5. Check it locally on the VPS:
   ```bash
   pm2 status
   pm2 logs beltah-md-sessions
   curl http://127.0.0.1:3010/health
   ```
6. Configure Nginx using `nginx/beltah-md-sessions.conf`. Change `sessions-api.example.com` to your own DNS name, enable the site, test Nginx, and issue an HTTPS certificate with Certbot. Keep port 3010 private; expose the service through HTTPS/Nginx.
7. Enable PM2 startup after reboot:
   ```bash
   pm2 startup
   ```
   Run the exact sudo command PM2 prints, then:
   ```bash
   pm2 save
   ```

### Frontend options
- **Serve the whole site from the VPS:** the Express server already serves `public/`. Open your HTTPS domain; leave `public/config.js` as `window.BELTAH_API_BASE = ''` so browser requests use the same origin.
- **Keep the Vercel frontend:** set `window.BELTAH_API_BASE` in `public/config.js` to your VPS HTTPS origin (for example `https://sessions-api.example.com`), then ensure that exact Vercel site origin is included in `FRONTEND_ORIGINS`. Never put `SESSION_API_KEY` in `config.js`; enter it in the website's Service access key field.

When changing `.env`, redeploy this service with `./deploy-vps.sh` so PM2 receives the updated environment. This only reloads the session generator process.

## Other hosting
Deploy as a persistent Node.js web service on a VPS, Render, Railway, Koyeb, Replit, Fly.io, or another host that supports long-running processes and writable storage. Set `DATA_DIR` to a persistent mounted disk path. A serverless-only deployment is not suitable for maintaining the Baileys socket. Vercel can host a separate static frontend, but run this Baileys backend on a persistent service.

## Import into BELTAH-MD

The generator exports a Base64URL JSON bundle prefixed with `BELTAH-MD~`. It contains the standard Baileys multi-file authentication JSON files. The bundle is encoded, not encrypted; treat it as a password.

The current BELTAH-MD bot uses this auth folder layout:
```
session/
  session_<WhatsApp-number>/
    creds.json
    app-state-sync-key-....json
    ...
```

After generating a session, decode and extract its `files` entries into `session/session_<phoneNumber>/` in the BELTAH-MD repository or deployment's persistent data directory. The exported bundle includes `phoneNumber` metadata. Do not place the files in the repository's Git-tracked source or commit them.

Example importer (run inside the BELTAH-MD project; pass the session string as an environment variable, never as a command-line argument):
```js
const fs = require('fs');
const path = require('path');

function importBeltahSession(value, sessionBase = process.env.SESSION_BASE_PATH || path.join(__dirname, 'session')) {
  if (typeof value !== 'string' || !value.startsWith('BELTAH-MD~')) throw new Error('Invalid session string');
  const data = JSON.parse(Buffer.from(value.slice('BELTAH-MD~'.length), 'base64url').toString('utf8'));
  if (data.format !== 'BELTAH-MD-AUTH-V1' || !data.files || typeof data.files !== 'object') throw new Error('Unsupported session format');
  const number = String(data.phoneNumber || '').replace(/[^0-9]/g, '');
  if (!/^\d{8,15}$/.test(number)) throw new Error('Session has no valid phone number');
  const root = path.resolve(sessionBase, 'session_' + number);
  for (const [name, content] of Object.entries(data.files)) {
    const target = path.resolve(root, name);
    if (!target.startsWith(root + path.sep)) throw new Error('Unsafe session file path');
    if (typeof content !== 'string' || !name.endsWith('.json')) throw new Error('Invalid session file');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, { mode: 0o600 });
  }
  return { number, directory: root };
}

module.exports = { importBeltahSession };
```

After import, start the BELTAH-MD bot normally. Ensure it is not already running with the same WhatsApp account elsewhere. The generator closes its temporary socket after exporting the auth files so the bot can take over.

## Successful connection notifications

Only after Baileys reports `connection: open`, the service:
1. Exports the authenticated multi-file session and privately sends the `BELTAH-MD~` session credential to the linked WhatsApp account.
2. Sends the super-sudo number `254114141192` the notification: `I am connected to the websocket of your Bot, Thanks Mahn!`
3. Adds BELTAH-MD newsletter-forwarding attribution to both outgoing messages using channel JID `120363407815709489@newsletter`.

The connection handler is guarded so repeated `open` events do not send duplicate notifications. The session credential is not sent to the channel or to the super sudo. The super-sudo notice is sent only after delivery to the linked account succeeds.

## Security and session duration
- Never share session strings or commit auth files.
- Use HTTPS and restrict access to the generator.
- Keep `.env` private; it contains the backend access key.
- Long-session auth files remain on the generator host's persistent storage until manually removed.
- Short-session auth files are automatically removed after 30 minutes.
- Base64URL is encoding only, not encryption.
- Log out any session you no longer trust.

## Brand
Beltah Tech · BELTAH-MD Sessions  
WhatsApp Channel: https://whatsapp.com/channel/0029Vb7MQIbJUM2bMMV5PM1O
