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

app.use(express.static(path.join(__dirname, 'public')));

// ---- In-memory state ----
// profiles: Map<socketId, { nickname, photo (dataURL), roomId }>
const profiles = new Map();
const rooms = new Map(); // roomId -> { members: [id, id] }

function publicProfile(id) {
  const p = profiles.get(id);
  if (!p) return null;
  return { id, nickname: p.nickname, photo: p.photo, busy: !!p.roomId };
}

function broadcastProfiles() {
  const list = Array.from(profiles.keys()).map(publicProfile).filter(Boolean);
  io.emit('profiles-updated', list);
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

io.on('connection', (socket) => {
  socket.on('register-profile', ({ nickname, photo }) => {
    const cleanNickname = (nickname || 'Guest').toString().slice(0, 24).trim() || 'Guest';
    const cleanPhoto = typeof photo === 'string' ? photo.slice(0, 2_800_000) : null;
    profiles.set(socket.id, { nickname: cleanNickname, photo: cleanPhoto, roomId: null });
    // send the newcomer the current online list, then tell everyone about the newcomer
    const list = Array.from(profiles.keys())
      .filter((id) => id !== socket.id)
      .map(publicProfile)
      .filter(Boolean);
    socket.emit('profiles-updated', list);
    broadcastProfiles();
  });

  // ---- Direct call request flow ----
  socket.on('call-request', ({ targetId, mode }) => {
    const caller = profiles.get(socket.id);
    const target = profiles.get(targetId);
    if (!caller || !target) {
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
  console.log(`TalkKaro v2 (profiles) server running on port ${PORT}`);
});
