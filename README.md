# TalkKaro v2 — Real User Profiles + Direct Calling

Every user sets up their own profile with their own photo (camera or
gallery) and name — no scraped or fake profiles. Online users appear
in an Explore grid; tap Voice or Video to call a specific person
directly. The other person sees an incoming-call screen and can
accept or decline.

## What's new vs. v1 (random stranger match)
- `register-profile` — user uploads their own photo (auto-resized/
  compressed client-side to keep things light) + name.
- Explore grid (`profiles-updated` event) shows everyone currently
  connected, with their own photo, name, and Online badge.
- Direct call flow: `call-request` → `incoming-call` shown to the
  target → `call-response` (accept/decline) → `call-connected` sets
  up a private room for WebRTC + text chat, same as before.
- Voice-only mode now has its own screen (avatar + name, no camera
  used) alongside the existing video mode.

## Profile persistence across refresh

Your name + photo are saved in the browser's `localStorage` once your
profile is created. On refresh, the page skips straight back to the
Explore screen and silently re-registers you with the server (a
refresh always gets a new server-side connection, so this
re-registration is required — the server itself doesn't remember you
between refreshes, only your browser does).

New profiles also sort to the **top** of the Explore grid (most
recently created first), so a fresh signup is immediately visible.

Tap the **✕** next to your name/photo (top right, Explore screen) to
clear your saved profile and set up a new one.

## ⚠️ Photo moderation is currently OFF

Every profile photo is approved automatically the instant someone
registers — nothing is checked. This means adult/inappropriate
photos can appear in the Explore grid with no filtering at all.

The moderation code is still in `server.js` (the `moderatePhoto`
function, the Sightengine integration, `/admin.html`) — it's just not
being called right now. To turn it back on, restore the version of
the `register-profile` handler that calls `moderatePhoto()` and
branches on `approve` / `reject` / `manual`, and set the
`SIGHTENGINE_API_USER` / `SIGHTENGINE_API_SECRET` / `ADMIN_KEY` env
vars as described earlier in this conversation. Ask me any time and
I'll restore it for you.

## Run locally
```bash
npm install
npm start
```
Open `http://localhost:3000` in two tabs to test: set up two
different profiles (use two different photos/names), then in one tab
tap Voice or Video on the other profile's card.

## Deploy
Same as before — Render.com or Railway.app (free, HTTPS included,
required for camera/mic in production). See the deployment steps
already covered in this chat, or the general steps below:
1. Push this folder to a GitHub repo.
2. Render.com → New → Web Service → connect the repo.
3. Build command: `npm install`, Start command: `npm start`.
4. Deploy → you get an `https://yourapp.onrender.com` URL.

## Important: this only works with real users
This version is built around real people registering their own
photo and name when they open the site — that's what makes the
Explore grid legitimate. Please don't seed it with photos that
aren't your own or that people haven't consented to share; doing so
would turn this into exactly the kind of fake/scraped-profile
directory this build intentionally avoids.

## Things worth adding before real-world launch
- **Report / block button** on profile cards and in the call screen.
- **Automated photo moderation** (see above) to reduce manual review
  load — manual approve/reject is in place now as the safety net.
- **Age verification** at signup.
- **Rate limiting** on `register-profile` and `call-request` to
  prevent spam/abuse.
- **TURN server** (e.g. metered.ca's free Open Relay, or Twilio) in
  addition to the STUN servers already configured, for users behind
  strict NATs/firewalls.
- Profiles are in-memory only right now (reset on server restart /
  don't persist across multiple server instances) — fine for a single
  instance, but you'd want a database once this scales.
