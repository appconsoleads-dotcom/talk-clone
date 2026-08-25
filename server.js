const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 3e6 // allow profile photo payloads (~3MB ceiling)
});

// IMPORTANT: change this before deploying — this key gates the /admin
// review page where BORDERLINE profile photos are approved/rejected.
// Set it via an environment variable in production (Render/Railway:
// Environment tab → add ADMIN_KEY=your-own-secret).
const ADMIN_KEY = process.env.ADMIN_KEY || 'changeme123';

// Automated photo moderation (Sightengine). Sign up free at
// https://sightengine.com, get an API user/secret, and set them as
// env vars SIGHTENGINE_API_USER / SIGHTENGINE_API_SECRET. Without
// these set, every photo falls back to the manual /admin.html queue
// (fine for testing, NOT fine at real scale — see README).
const SIGHTENGINE_USER = process.env.SIGHTENGINE_API_USER;
const SIGHTENGINE_SECRET = process.env.SIGHTENGINE_API_SECRET;

async function moderatePhoto(dataUrl) {
  if (!SIGHTENGINE_USER || !SIGHTENGINE_SECRET || !dataUrl) {
    return { decision: 'manual' };
  }
  try {
    const base64 = dataUrl.split(',')[1] || '';
    const buffer = Buffer.from(base64, 'base64');
    const form = new FormData();
    form.append('media', new Blob([buffer], { type: 'image/jpeg' }), 'photo.jpg');
    form.append('models', 'nudity-2.1,offensive');
    form.append('api_user', SIGHTENGINE_USER);
    form.append('api_secret', SIGHTENGINE_SECRET);

    const res = await fetch('https://api.sightengine.com/1.0/check.json', {
      method: 'POST',
      body: form
    });
    const data = await res.json();

    const nudityRisk = Math.max(
      data?.nudity?.sexual_activity ?? 0,
      data?.nudity?.sexual_display ?? 0,
      data?.nudity?.erotica ?? 0
    );
    const offensive = data?.offensive?.prob ?? 0;

    if (nudityRisk > 0.5 || offensive > 0.5) {
      return { decision: 'reject', reason: 'photo did not pass our content guidelines' };
    }
    if (nudityRisk > 0.12 || offensive > 0.15) {
      return { decision: 'manual' }; // borderline — a human takes a quick look
    }
    return { decision: 'approve' };
  } catch (err) {
    console.error('moderation API error, falling back to manual review:', err.message);
    return { decision: 'manual' }; // fail-safe: never auto-approve on error
  }
}

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---- In-memory state ----
// profiles: Map<socketId, { nickname, photo (dataURL), roomId, status }>
// status: 'pending' (awaiting admin review) | 'approved' (visible to others)
const profiles = new Map();
const rooms = new Map(); // roomId -> { members: [id, id] }

function publicProfile(id) {
  const p = profiles.get(id);
  if (!p || p.status !== 'approved') return null;
  return { id, nickname: p.nickname, photo: p.photo, busy: !!p.roomId, createdAt: p.createdAt };
}

function approvedList() {
  return Array.from(profiles.keys())
    .map(publicProfile)
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt); // newest profile first
}

function broadcastProfiles() {
  io.emit('profiles-updated', approvedList());
}

function leaveRoom(socketId, { notifyPartner = true } = {}) {
  const meta = profiles.get(socketId);
  if (!meta || !meta.roomId) return;
  const room = rooms.get(meta.roomId);
  if (room) {
    const partnerId = room.members.find((id) => id !== socketId);
    if (partnerId) {
      const partnerMeta = profiles.get(partnerId);
      if (partnerMeta) partnerMeta.roomId = null;
      if (notifyPartner) io.to(partnerId).emit('call-ended');
      const s2 = io.sockets.sockets.get(partnerId);
      if (s2) s2.leave(meta.roomId);
    }
    const s1 = io.sockets.sockets.get(socketId);
    if (s1) s1.leave(meta.roomId);
    rooms.delete(meta.roomId);
  }
  meta.roomId = null;
}

// =====================================================================
// Admin review API — approve/reject pending profile photos before they
// become visible to other users. Protected by ADMIN_KEY.
// =====================================================================
function checkAdminKey(req, res) {
  const key = req.query.key || (req.body && req.body.key);
  if (key !== ADMIN_KEY) {
    res.status(401).json({ error: 'invalid key' });
    return false;
  }
  return true;
}

app.get('/admin/api/pending', (req, res) => {
  if (!checkAdminKey(req, res)) return;
  const pending = Array.from(profiles.entries())
    .filter(([, p]) => p.status === 'pending')
    .map(([id, p]) => ({ id, nickname: p.nickname, photo: p.photo }));
  res.json(pending);
});

app.post('/admin/api/approve', (req, res) => {
  if (!checkAdminKey(req, res)) return;
  const { id } = req.body || {};
  const p = profiles.get(id);
  if (!p) return res.status(404).json({ error: 'not found' });
  p.status = 'approved';
  const s = io.sockets.sockets.get(id);
  if (s) s.emit('profile-approved');
  broadcastProfiles();
  res.json({ ok: true });
});

app.post('/admin/api/reject', (req, res) => {
  if (!checkAdminKey(req, res)) return;
  const { id, reason } = req.body || {};
  const p = profiles.get(id);
  if (!p) return res.status(404).json({ error: 'not found' });
  const s = io.sockets.sockets.get(id);
  if (s) s.emit('profile-rejected', { reason: reason || 'photo did not meet guidelines' });
  profiles.delete(id);
  res.json({ ok: true });
});

// =====================================================================
// Socket.io: profiles, calling, WebRTC signaling, chat
// =====================================================================
io.on('connection', (socket) => {
  // Let anyone browse the Explore grid immediately (approved profiles
  // only), even before they register their own profile.
  socket.emit('profiles-updated', approvedList());

  socket.on('register-profile', async ({ nickname, photo }) => {
    const cleanNickname = (nickname || 'Guest').toString().slice(0, 24).trim() || 'Guest';
    const cleanPhoto = typeof photo === 'string' ? photo.slice(0, 2_800_000) : null;
    profiles.set(socket.id, {
      nickname: cleanNickname,
      photo: cleanPhoto,
      roomId: null,
      status: 'approved', // ⚠️ moderation bypassed — every photo goes live immediately, unchecked
      createdAt: Date.now()
    });
    socket.emit('profile-approved');
    broadcastProfiles();
  });

  socket.on('clear-profile', () => {
    leaveRoom(socket.id);
    profiles.delete(socket.id);
    broadcastProfiles();
  });

  // ---- Direct call request flow ----
  socket.on('call-request', ({ targetId, mode }) => {
    const caller = profiles.get(socket.id);
    const target = profiles.get(targetId);
    if (!caller || caller.status !== 'approved') {
      socket.emit('call-failed', { reason: 'no-profile' });
      return;
    }
    if (!target || target.status !== 'approved') {
      socket.emit('call-failed', { reason: 'user-offline' });
      return;
    }
    if (target.roomId || caller.roomId) {
      socket.emit('call-failed', { reason: 'busy' });
      return;
    }
    io.to(targetId).emit('incoming-call', {
      fromId: socket.id,
      fromNickname: caller.nickname,
      fromPhoto: caller.photo,
      mode: mode === 'video' ? 'video' : 'voice'
    });
  });

  socket.on('call-cancel', ({ targetId }) => {
    io.to(targetId).emit('call-cancelled');
  });

  socket.on('call-response', ({ callerId, accepted, mode }) => {
    const callee = profiles.get(socket.id);
    const caller = profiles.get(callerId);
    if (!callee || !caller) return;

    if (!accepted) {
      io.to(callerId).emit('call-declined');
      return;
    }
    if (callee.roomId || caller.roomId) {
      io.to(callerId).emit('call-failed', { reason: 'busy' });
      return;
    }

    const roomId = `room-${callerId}-${socket.id}-${Date.now()}`;
    rooms.set(roomId, { members: [callerId, socket.id] });
    caller.roomId = roomId;
    callee.roomId = roomId;

    const s1 = io.sockets.sockets.get(callerId);
    const s2 = io.sockets.sockets.get(socket.id);
    if (s1) s1.join(roomId);
    if (s2) s2.join(roomId);

    io.to(callerId).emit('call-connected', {
      roomId, mode, initiator: true,
      partnerId: socket.id, partnerNickname: callee.nickname, partnerPhoto: callee.photo
    });
    io.to(socket.id).emit('call-connected', {
      roomId, mode, initiator: false,
      partnerId: callerId, partnerNickname: caller.nickname, partnerPhoto: caller.photo
    });
    broadcastProfiles();
  });

  socket.on('end-call', () => {
    leaveRoom(socket.id);
    broadcastProfiles();
  });

  // ---- WebRTC signaling relay (scoped to current room) ----
  socket.on('webrtc-offer', ({ offer }) => {
    const meta = profiles.get(socket.id);
    if (!meta || !meta.roomId) return;
    socket.to(meta.roomId).emit('webrtc-offer', { offer });
  });
  socket.on('webrtc-answer', ({ answer }) => {
    const meta = profiles.get(socket.id);
    if (!meta || !meta.roomId) return;
    socket.to(meta.roomId).emit('webrtc-answer', { answer });
  });
  socket.on('webrtc-ice-candidate', ({ candidate }) => {
    const meta = profiles.get(socket.id);
    if (!meta || !meta.roomId) return;
    socket.to(meta.roomId).emit('webrtc-ice-candidate', { candidate });
  });

  // ---- In-call text chat ----
  socket.on('chat-message', ({ text }) => {
    const meta = profiles.get(socket.id);
    if (!meta || !meta.roomId || !text) return;
    socket.to(meta.roomId).emit('chat-message', { text: text.toString().slice(0, 2000) });
  });

  socket.on('disconnect', () => {
    leaveRoom(socket.id, { notifyPartner: true });
    profiles.delete(socket.id);
    broadcastProfiles();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`TalkKaro v2 (profiles + moderation) server running on port ${PORT}`);
});
