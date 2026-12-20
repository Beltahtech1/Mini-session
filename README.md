# BELTAH-MD Sessions

Beltah Tech WhatsApp session generator for BELTAH-MD.

## Features
- Pairing code and QR login
- Long and temporary sessions
- Chrome, Safari and Firefox browser profiles
- Encrypted MongoDB session storage
- Session delivery to the linked WhatsApp account

## Setup
1. Install Node.js 20 or newer.
2. Create a MongoDB Atlas database.
3. Copy `.env.example` to `.env`.
4. Set `MONGODB_URI`, `MONGODB_DB`, `SESSION_API_KEY` and `SESSION_ENCRYPTION_KEY`.
5. Install and start:

```bash
npm install
npm start
```

## Generate secrets
Create the API key and encryption key:

```bash
openssl rand -hex 32
```

Use one generated value for `SESSION_API_KEY` and another for `SESSION_ENCRYPTION_KEY`.

## Storage
Both session types use the ZIP reference format: `BELTAH~` followed by gzip-compressed JSON encoded as Base64 for long sessions, or `BELTAH~` plus a short MongoDB lookup token for temporary sessions. The temporary lookup token expires after 30 minutes; the bot resolves it to the same full compressed session format before importing. Session payloads are encrypted with AES-256-GCM in MongoDB.

Keep your MongoDB URI, API key and encryption key private. Never commit your `.env` file or share session strings.
