const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(__dirname, 'public')));

// ---- In-memory state ----
// waitingQueue: array of { socketId, mode } waiting to be paired
// rooms: Map<roomId, { members: [socketId, socketId], mode }>
// socketMeta: Map<socketId, { nickname, roomId, mode }>

let waitingQueue = [];
const rooms = new Map();
const socketMeta = new Map();

let onlineCount = 0;

function broadcastOnlineCount() {
  io.emit('online-count', onlineCount);
}

function removeFromQueue(socketId) {
  waitingQueue = waitingQueue.filter((entry) => entry.socketId !== socketId);
}

function makeRoomId(a, b) {
  return `room-${a}-${b}-${Date.now()}`;
}

function tryMatch(socketId) {
  const meta = socketMeta.get(socketId);
  if (!meta) return;

  // find a waiting partner with the same mode
  const partnerIndex = waitingQueue.findIndex(
    (entry) => entry.socketId !== socketId && entry.mode === meta.mode
  );

  if (partnerIndex === -1) {
    // no partner yet, join the queue
    removeFromQueue(socketId);
    waitingQueue.push({ socketId, mode: meta.mode });
    io.to(socketId).emit('status', { state: 'waiting' });
    return;
  }

  const partnerEntry = waitingQueue[partnerIndex];
  waitingQueue.splice(partnerIndex, 1);
  removeFromQueue(socketId);

  const partnerMeta = socketMeta.get(partnerEntry.socketId);
  if (!partnerMeta) {
    // partner disconnected in the meantime, retry
    tryMatch(socketId);
    return;
  }

  const roomId = makeRoomId(socketId, partnerEntry.socketId);
  rooms.set(roomId, { members: [socketId, partnerEntry.socketId], mode: meta.mode });

  meta.roomId = roomId;
  partnerMeta.roomId = roomId;

  const s1 = io.sockets.sockets.get(socketId);
  const s2 = io.sockets.sockets.get(partnerEntry.socketId);
  if (s1) s1.join(roomId);
  if (s2) s2.join(roomId);

  // Tell each side who they're matched with, and who should initiate the WebRTC offer
  io.to(socketId).emit('matched', {
    roomId,
    partnerNickname: partnerMeta.nickname,
    initiator: true
  });
  io.to(partnerEntry.socketId).emit('matched', {
    roomId,
    partnerNickname: meta.nickname,
    initiator: false
  });
}

function leaveRoom(socketId, { notifyPartner = true } = {}) {
  const meta = socketMeta.get(socketId);
  if (!meta || !meta.roomId) return;

  const room = rooms.get(meta.roomId);
  if (room) {
    const partnerId = room.members.find((id) => id !== socketId);
    if (partnerId && notifyPartner) {
      io.to(partnerId).emit('partner-left');
      const partnerMeta = socketMeta.get(partnerId);
      if (partnerMeta) partnerMeta.roomId = null;
    }
    const s1 = io.sockets.sockets.get(socketId);
    if (s1) s1.leave(meta.roomId);
    if (partnerId) {
      const s2 = io.sockets.sockets.get(partnerId);
      if (s2) s2.leave(meta.roomId);
    }
    rooms.delete(meta.roomId);
  }
  meta.roomId = null;
}

io.on('connection', (socket) => {
  onlineCount += 1;
  broadcastOnlineCount();

  socket.on('join-queue', ({ nickname, mode }) => {
    const cleanNickname = (nickname || 'Anonymous').toString().slice(0, 24).trim() || 'Anonymous';
    const cleanMode = mode === 'video' ? 'video' : 'text'; // 'text' or 'video' (video includes voice)

    socketMeta.set(socket.id, { nickname: cleanNickname, roomId: null, mode: cleanMode });
    tryMatch(socket.id);
  });

  socket.on('leave-queue', () => {
    removeFromQueue(socket.id);
  });

  // Relay chat messages within the room
  socket.on('chat-message', ({ text }) => {
    const meta = socketMeta.get(socket.id);
    if (!meta || !meta.roomId || !text) return;
    const safeText = text.toString().slice(0, 2000);
    socket.to(meta.roomId).emit('chat-message', {
      text: safeText,
      from: meta.nickname
    });
  });

  socket.on('typing', () => {
    const meta = socketMeta.get(socket.id);
    if (!meta || !meta.roomId) return;
    socket.to(meta.roomId).emit('typing');
  });

  // WebRTC signaling relay
  socket.on('webrtc-offer', ({ offer }) => {
    const meta = socketMeta.get(socket.id);
    if (!meta || !meta.roomId) return;
    socket.to(meta.roomId).emit('webrtc-offer', { offer });
  });

  socket.on('webrtc-answer', ({ answer }) => {
    const meta = socketMeta.get(socket.id);
    if (!meta || !meta.roomId) return;
    socket.to(meta.roomId).emit('webrtc-answer', { answer });
  });

  socket.on('webrtc-ice-candidate', ({ candidate }) => {
    const meta = socketMeta.get(socket.id);
    if (!meta || !meta.roomId) return;
    socket.to(meta.roomId).emit('webrtc-ice-candidate', { candidate });
  });

  // Skip to next stranger
  socket.on('next', ({ mode } = {}) => {
    leaveRoom(socket.id);
    const meta = socketMeta.get(socket.id);
    if (meta && mode) meta.mode = mode === 'video' ? 'video' : 'text';
    tryMatch(socket.id);
  });

  socket.on('stop', () => {
    leaveRoom(socket.id);
    removeFromQueue(socket.id);
    socketMeta.delete(socket.id);
  });

  socket.on('disconnect', () => {
    onlineCount = Math.max(0, onlineCount - 1);
    leaveRoom(socket.id);
    removeFromQueue(socket.id);
    socketMeta.delete(socket.id);
    broadcastOnlineCount();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`TalkKaro clone server running on port ${PORT}`);
});
