# Beltah-MD Sessions

Beltah Tech WhatsApp session generator for BELTAH-MD. Supports pairing-code and QR authentication, long-lived and temporary sessions, and selectable Baileys browser identities.

## Requirements
- Node.js 20+
- Persistent writable storage for long sessions (set `DATA_DIR` to the mounted disk path on your host)
- HTTPS in production

## Run locally
```bash
npm install
npm start
```
Open http://localhost:3000.

## Hosting
Deploy as a persistent Node.js web service on a VPS, Render, Railway, Koyeb, Replit, Fly.io, or another host that supports long-running processes and writable storage. Configure persistent storage and set `DATA_DIR` to its mount path for long sessions. A serverless-only deployment is not suitable for maintaining the Baileys socket. Vercel can host a separate static frontend, but run this Baileys backend on a persistent service.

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

// Example:
// const result = importBeltahSession(process.env.BELTAH_SESSION);
// console.log('Imported auth for', result.number);
module.exports = { importBeltahSession };
```

After import, start the BELTAH-MD bot normally. Ensure it is not already running with the same WhatsApp account elsewhere. The generator closes its temporary socket after exporting the auth files so the bot can take over.

## Security and session duration
- Never share session strings or commit auth files.
- Use HTTPS and restrict public access to the generator.
- Long-session auth files remain on the generator host's persistent storage until manually removed.
- Short-session auth files are automatically removed after 30 minutes.
- Base64URL is encoding only, not encryption.
- Log out any session you no longer trust.

## Brand
Beltah Tech · BELTAH-MD Sessions  
WhatsApp Channel: https://whatsapp.com/channel/0029Vb7MQIbJUM2bMMV5PM1O
