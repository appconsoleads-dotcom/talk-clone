# TalkKaro Clone — Anonymous Text / Voice / Video Chat

Random-stranger chat website: no login, pick a nickname, choose Text or
Voice/Video, and you're matched instantly with someone else who's online.

## What's inside
- `server.js` — Node.js + Express + Socket.io backend. Handles the
  matchmaking queue and relays WebRTC signaling (offer/answer/ICE) plus
  text chat messages between the two matched users.
- `public/` — the frontend (plain HTML/CSS/JS, no build step needed):
  `index.html`, `style.css`, `client.js`.

## Run it locally
```bash
npm install
npm start
```
Open `http://localhost:3000` in two different browser tabs/windows (or
two devices) to test matching with yourself.

> Voice/video needs camera & mic permissions and works over `localhost`
> without HTTPS, but once deployed it needs **HTTPS** (see below) —
> browsers block camera/mic access on plain HTTP.

## Deploy it for real (free options)
This needs a server that keeps a WebSocket connection open, so it can't
run as a static site (Netlify/Vercel static hosting won't work for the
signaling part). Easiest free options that support Node + WebSockets:

### Option A: Render.com
1. Push this folder to a GitHub repo.
2. On [render.com](https://render.com) → **New → Web Service** → connect
   the repo.
3. Build command: `npm install`. Start command: `npm start`.
4. Deploy — Render gives you a free `https://yourapp.onrender.com` URL
   (HTTPS included, so camera/mic will work).

### Option B: Railway.app
1. Push to GitHub, then **New Project → Deploy from GitHub repo** on
   [railway.app](https://railway.app).
2. It auto-detects Node and runs `npm start`. Free HTTPS URL included.

### Option C: Your own VPS
1. Install Node 18+, copy this folder over, run `npm install`.
2. Run with a process manager: `pm2 start server.js --name talkkaro`.
3. Put Nginx (or Caddy) in front for HTTPS + your domain
   (`talkkaro.com`), reverse-proxying to `http://localhost:3000` —
   make sure WebSocket upgrade headers are passed through.

## Connecting your domain
Once deployed (Render/Railway/VPS), point `talkkaro.com`'s DNS
(A record or CNAME, per your host's instructions) at the deployment.
HTTPS is required for camera/mic access in production.

## How matching works
- Users joining the same mode (`text` or `video`) are paired FIFO from
  a waiting queue on the server.
- On match, both sides get a shared `roomId`; one side is designated
  `initiator` and creates the WebRTC offer.
- "Next" leaves the current room, notifies the ex-partner, and re-joins
  the queue. "બંધ કરો" (Stop) leaves and returns to the landing page.

## Notes / production hardening ideas
Current version is a solid working base but is intentionally simple.
Before going fully live, consider adding:
- **Rate limiting / abuse protection** (e.g. per-IP connection caps).
- **Report/block button** — the UI has room for it in the chat header.
- **Profanity filter** for text chat.
- **TURN server** (e.g. via [Twilio](https://www.twilio.com/stun-turn)
  or [metered.ca](https://www.metered.ca/tools/openrelay/)) in addition
  to the STUN servers already configured — some users behind strict
  NATs/firewalls won't connect on STUN alone.
- **Persistent online-count / analytics** — currently in-memory only,
  resets if the server restarts, and won't be accurate across multiple
  server instances (fine for one instance; needs Redis for scaling).
- **Age gate / terms of use** page, since anonymous stranger chat
  platforms carry real moderation responsibilities.
