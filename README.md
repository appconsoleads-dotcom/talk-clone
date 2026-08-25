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
- **Photo moderation** — automated check (or manual review queue)
  before a photo is visible to others, to catch inappropriate content.
- **Age verification** at signup.
- **Rate limiting** on `register-profile` and `call-request` to
  prevent spam/abuse.
- **TURN server** (e.g. metered.ca's free Open Relay, or Twilio) in
  addition to the STUN servers already configured, for users behind
  strict NATs/firewalls.
- Profiles are in-memory only right now (reset on server restart /
  don't persist across multiple server instances) — fine for a single
  instance, but you'd want a database once this scales.
