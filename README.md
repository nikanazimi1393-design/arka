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
- Built-in official AI assistant `arka_ai` ("دستیار هوشمند آرکا") powered by Cloudflare Workers AI (`env.AI`). Every account gets an automatic private room with it; replies are generated in the background and pushed live over the room's Durable Object.
- The assistant can be added to any group: the room header has an **＋ دستیار آرکا** button for the room owner/admin (one click adds `arka_ai` via `POST /api/rooms/:id/members`). When the assistant joins, it posts a short Persian welcome message and the room header shows «✓ دستیار عضو است». In a group the assistant answers when a message mentions `arka_ai` / `@arka_ai`, `@دستیار`, «دستیار آرکا», «دستیار هوشمند» or «دستیار رسمی».

## Important security status
This is a development foundation, **not production-ready**. It does not yet provide end-to-end encryption (E2EE), secure account recovery, email verification, robust rate limiting/anti-abuse controls, message edit/delete, push notifications, file uploads, or a full admin/moderation system. Messages are stored as plaintext in D1 in this milestone. Do not use it for sensitive conversations or real private data. The WebSocket authentication token is sent as a WebSocket subprotocol; review logging and session/token handling before public launch.

## Cloudflare architecture
- Workers: API and static asset delivery.
- D1: accounts, rooms, membership and message history.
- Durable Objects: live WebSocket fan-out per room.
- Workers AI: the built-in Persian-speaking assistant `arka_ai` (binding `AI` in `wrangler.toml`).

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
- `GET /api/rooms` — each room includes `role` (the caller's role) and `is_ai` (whether `arka_ai` is a member of that room)
- `POST /api/rooms` — `{ name, type: "private" | "group" | "channel" }`
- `POST /api/rooms/:id/members` — `{ username }` (owner/admin only). Adding `arka_ai` posts a welcome message from the assistant and broadcasts it to the room
- `GET /api/rooms/:id/messages`
- `POST /api/rooms/:id/messages` — `{ body }`
- `GET /api/rooms/:id/socket` — authenticated WebSocket upgrade

A private room is limited to two members. A channel only accepts posts from its owner/admins. Group/channel membership is invitation-only in this milestone.
نسخه ی وب را میتوانید از طریق arka.nurnik.ir دسترسی داشته باشید 
