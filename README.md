# Arka Messenger

A Telegram-inspired messaging application built on Cloudflare Workers, Durable Objects and D1.

## Implemented in this milestone
- Responsive web interface and account registration/login.
- Password hashing with PBKDF2 and signed, expiring sessions.
- Private rooms (two members), multi-member groups and channels.
- Room invitations by exact username; only owners/admins can invite.
- D1 message history with membership checks.
- Live room messaging over WebSockets using one Durable Object per room.
- Polling fallback if a WebSocket disconnects.

## Desktop app (Windows)
The Windows desktop wrapper uses Tauri 2 and loads the hosted Arka web app:
- Install Node.js LTS, Rust/Cargo, Microsoft C++ Build Tools, and WebView2 Runtime.
- Run `npm install`.
- Run `npm run desktop:dev` to launch the desktop app.
- Run `npm run desktop:build:win` to build the NSIS installer.
- Build output: `src-tauri/target/release/bundle/nsis`.

The desktop wrapper still requires an internet connection because authentication, messaging, and the API are hosted on Cloudflare Workers.

## Important security status
This is a development foundation, **not production-ready**. It does not yet provide end-to-end encryption (E2EE), secure account recovery, email verification, robust rate limiting/anti-abuse controls, message edit/delete, push notifications, file uploads, or a full admin/moderation system. Messages are stored as plaintext in D1 in this milestone. Do not use it for sensitive conversations or real private data. The WebSocket authentication token is sent as a WebSocket subprotocol; review logging and session/token handling before public launch.

## Cloudflare architecture
- Workers: API and static asset delivery.
- D1: accounts, rooms, membership and message history.
- Durable Objects: live WebSocket fan-out per room.

## Setup
1. Install Node.js LTS.
2. Run `npm install`.
3. Create D1: `npx wrangler d1 create arka-db`.
4. Copy the returned database ID into `wrangler.toml`.
5. Apply schema: `npm run db:migrate:remote` (or `npm run db:migrate:local` for local development).
6. Set a long random secret: `npx wrangler secret put JWT_SECRET`.
7. Start locally: `npm run dev`.
8. Deploy: `npm run deploy`.

The Durable Object binding and initial SQLite-class migration are declared in `wrangler.toml`. If this project has already been deployed with a different Durable Object migration history, reconcile migration tags before deploying.

## API
- `POST /api/register` and `POST /api/login`
- `GET /api/me`
- `GET /api/rooms`
- `POST /api/rooms` — `{ name, type: "private" | "group" | "channel" }`
- `POST /api/rooms/:id/members` — `{ username }` (owner/admin only)
- `GET /api/rooms/:id/messages`
- `POST /api/rooms/:id/messages` — `{ body }`
- `GET /api/rooms/:id/socket` — authenticated WebSocket upgrade

A private room is limited to two members. A channel only accepts posts from its owner/admins. Group/channel membership is invitation-only in this milestone.
