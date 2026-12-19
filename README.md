# Beltah-MD Sessions

Beltah Tech WhatsApp session generator for BELTAH-MD. Supports pairing-code and QR authentication, long-lived and temporary sessions, and selectable Baileys browser identities.

## Requirements
- Node.js 20+
- Persistent writable storage for long sessions (set `DATA_DIR` to the mounted disk path on your host)
- HTTPS in production

## Run
```bash
npm install
npm start
```
Open http://localhost:3000.

## Hosting
Deploy as a persistent Node.js web service on a VPS, Render, Railway, Koyeb, Replit, Fly.io, or another host that supports long-running processes and writable storage. Configure a persistent disk and set `DATA_DIR` to its mount path for long sessions. A serverless-only deployment is not suitable for maintaining the WhatsApp socket. Vercel may host a separate static frontend, but run this Baileys backend on a persistent service.

## Session format and importing
A generated session is a Base64URL-encoded JSON bundle prefixed with `BELTAH-MD~`. It is an export format, not encryption. Treat it like a password. The bundle contains Baileys multi-file auth JSON files and must be imported into the bot's auth directory before the bot can use it. BELTAH-MD must be configured to decode this format; the generator does not automatically install credentials into a separate bot deployment.

Example importer logic:
```js
const fs = require('fs');
const path = require('path');
function importBeltahSession(value, destination) {
  if (!value.startsWith('BELTAH-MD~')) throw new Error('Invalid session');
  const data = JSON.parse(Buffer.from(value.slice(10), 'base64url').toString('utf8'));
  if (data.format !== 'BELTAH-MD-AUTH-V1' || !data.files) throw new Error('Unsupported session');
  const root = path.resolve(destination);
  for (const [name, content] of Object.entries(data.files)) {
    const target = path.resolve(root, name);
    if (!target.startsWith(root + path.sep)) throw new Error('Unsafe path');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, { mode: 0o600 });
  }
}
```

## Security
- Never share session strings or commit auth files.
- Use HTTPS and restrict access to the generator in production.
- Long sessions persist on the configured disk. Short-session auth directories are removed automatically after 30 minutes.
- Base64URL is encoding only, not encryption.
- Use a dedicated WhatsApp account where possible and log out any session you no longer trust.

## Brand
Beltah Tech · BELTAH-MD Sessions
WhatsApp Channel: https://whatsapp.com/channel/0029Vb7MQIbJUM2bMMV5PM1O
