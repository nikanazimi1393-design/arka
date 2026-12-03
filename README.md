# Arka Messenger

A Telegram-inspired messaging app foundation built for Cloudflare Workers + D1.

## Current milestone
This repository contains the first deployable foundation:
- Responsive web chat interface
- Account registration and login (PBKDF2 password hashing)
- Signed session tokens
- Private room creation and membership checks
- Text message history and polling
- D1 schema and Wrangler configuration

**Important:** this is an early development build, not a production-ready secure messenger. End-to-end encryption, group/channel administration, rate limiting, email verification, abuse controls, attachments and push notifications are not implemented yet. Do not use it for sensitive conversations.

## Stack
- Cloudflare Workers: API
- Cloudflare D1: users, rooms, memberships and messages
- Static assets served by the Worker

## Setup
1. Install Node.js LTS and Wrangler: `npm install`.
2. Create a D1 database: `npx wrangler d1 create arka-db`.
3. Put the returned database_id into `wrangler.toml`.
4. Apply schema: `npm run db:migrate:local` (or `npm run db:migrate:remote`).
5. Set a strong secret: `npx wrangler secret put JWT_SECRET`.
6. Run locally: `npm run dev`.
7. Deploy: `npm run deploy`.

For production, also configure an appropriate custom domain, abuse/rate controls, backups, monitoring and a security review.

## API
- `POST /api/register` — `{ username, password }`
- `POST /api/login` — `{ username, password }`
- `GET /api/me`
- `GET /api/rooms`
- `POST /api/rooms` — `{ name, type: "private" | "group" | "channel" }`
- `GET /api/rooms/:id/messages`
- `POST /api/rooms/:id/messages` — `{ body }`

All room and message endpoints require a Bearer token. The first release uses polling; realtime WebSocket delivery will be added in a later milestone.
