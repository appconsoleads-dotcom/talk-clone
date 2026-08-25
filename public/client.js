document.getElementById('year').textContent = new Date().getFullYear();

const socket = io();

// ---------- Landing screen state ----------
const landing = document.getElementById('landing');
const nicknameInput = document.getElementById('nicknameInput');
const modeBtns = document.querySelectorAll('.mode-btn');
const startBtn = document.getElementById('startBtn');
const onlineCountEl = document.getElementById('onlineCount');

const searchOverlay = document.getElementById('searchOverlay');
const cancelSearchBtn = document.getElementById('cancelSearchBtn');

const chatScreen = document.getElementById('chatScreen');
const partnerNameEl = document.getElementById('partnerName');
const nextBtn = document.getElementById('nextBtn');
const stopBtn = document.getElementById('stopBtn');

const videoArea = document.getElementById('videoArea');
const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');
const micBtn = document.getElementById('micBtn');
const camBtn = document.getElementById('camBtn');

const messagesEl = document.getElementById('messages');
const messageForm = document.getElementById('messageForm');
const messageInput = document.getElementById('messageInput');
const typingIndicator = document.getElementById('typingIndicator');

const toastEl = document.getElementById('toast');

let currentMode = 'text';
let localStream = null;
let peerConnection = null;
let isInitiator = false;
let micOn = true;
let camOn = true;
let typingTimeout = null;

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

// ---------- Mode toggle ----------
modeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    modeBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentMode = btn.dataset.mode;
  });
});

// ---------- Start button ----------
startBtn.addEventListener('click', () => {
  const nickname = nicknameInput.value.trim() || `Guest${Math.floor(Math.random() * 9000 + 1000)}`;
  beginSearch(nickname, currentMode);
});

nicknameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') startBtn.click();
});

function beginSearch(nickname, mode) {
  landing.classList.add('hidden');
  searchOverlay.classList.remove('hidden');
  socket.emit('join-queue', { nickname, mode });
}

cancelSearchBtn.addEventListener('click', () => {
  socket.emit('leave-queue');
  searchOverlay.classList.add('hidden');
  landing.classList.remove('hidden');
});

// ---------- Socket events ----------
socket.on('online-count', (count) => {
  onlineCountEl.textContent = count;
});

socket.on('status', ({ state }) => {
  if (state === 'waiting') {
    document.querySelector('.searching-text').textContent = 'કોઈ અજાણ્યાની શોધ ચાલુ છે…';
  }
});

socket.on('matched', async ({ roomId, partnerNickname, initiator }) => {
  isInitiator = initiator;
  searchOverlay.classList.add('hidden');
  chatScreen.classList.remove('hidden');
  partnerNameEl.textContent = partnerNickname || 'Stranger';
  document.getElementById('remoteLabel').textContent = partnerNickname || 'Stranger';
  messagesEl.innerHTML = '';
  addSystemMessage(`${partnerNickname || 'Stranger'} સાથે જોડાયા. Say hi 👋`);

  if (currentMode === 'video') {
    videoArea.classList.remove('hidden');
    await setupMedia();
    await setupPeerConnection();
    if (isInitiator) await createOffer();
  } else {
    videoArea.classList.add('hidden');
  }
});

socket.on('partner-left', () => {
  showToast('અજાણ્યાએ ચેટ છોડી દીધી. બીજા સાથે જોડાવવા "Next" દબાવો.');
  addSystemMessage('Stranger has disconnected.');
  teardownCall();
});

socket.on('chat-message', ({ text, from }) => {
  addMessage(text, 'them');
  typingIndicator.classList.add('hidden');
});

socket.on('typing', () => {
  typingIndicator.classList.remove('hidden');
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => typingIndicator.classList.add('hidden'), 1500);
});

// ---------- WebRTC signaling ----------
socket.on('webrtc-offer', async ({ offer }) => {
  if (!peerConnection) await setupPeerConnection();
  await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
  const answer = await peerConnection.createAnswer();
  await peerConnection.setLocalDescription(answer);
  socket.emit('webrtc-answer', { answer });
});

socket.on('webrtc-answer', async ({ answer }) => {
  if (peerConnection) {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
  }
});

socket.on('webrtc-ice-candidate', async ({ candidate }) => {
  if (peerConnection && candidate) {
    try {
      await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (err) {
      console.warn('ICE candidate error', err);
    }
  }
});

// ---------- Media / WebRTC setup ----------
async function setupMedia() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localVideo.srcObject = localStream;
  } catch (err) {
    showToast('કેમેરા/માઈક એક્સેસ ન મળ્યું. ટેક્સ્ટ ચેટ ચાલુ રાખો.');
    console.error(err);
  }
}

async function setupPeerConnection() {
  peerConnection = new RTCPeerConnection(ICE_SERVERS);

  if (localStream) {
    localStream.getTracks().forEach((track) => peerConnection.addTrack(track, localStream));
  }

  peerConnection.ontrack = (event) => {
    remoteVideo.srcObject = event.streams[0];
  };

  peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('webrtc-ice-candidate', { candidate: event.candidate });
    }
  };
}

async function createOffer() {
  const offer = await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);
  socket.emit('webrtc-offer', { offer });
}

function teardownCall() {
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  remoteVideo.srcObject = null;
  localVideo.srcObject = null;
}

// ---------- Chat ----------
messageForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;
  socket.emit('chat-message', { text });
  addMessage(text, 'me');
  messageInput.value = '';
});

messageInput.addEventListener('input', () => {
  socket.emit('typing');
});

function addMessage(text, who) {
  const div = document.createElement('div');
  div.className = `msg ${who}`;
  div.textContent = text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function addSystemMessage(text) {
  const div = document.createElement('div');
  div.className = 'msg system';
  div.textContent = text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

// ---------- Controls ----------
nextBtn.addEventListener('click', () => {
  teardownCall();
  socket.emit('next', { mode: currentMode });
  searchOverlay.classList.remove('hidden');
  chatScreen.classList.add('hidden');
  document.querySelector('.searching-text').textContent = 'આગળના અજાણ્યાની શોધ ચાલુ છે…';
});

stopBtn.addEventListener('click', () => {
  teardownCall();
  socket.emit('stop');
  chatScreen.classList.add('hidden');
  landing.classList.remove('hidden');
});

micBtn.addEventListener('click', () => {
  if (!localStream) return;
  micOn = !micOn;
  localStream.getAudioTracks().forEach((t) => (t.enabled = micOn));
  micBtn.classList.toggle('off', !micOn);
  micBtn.textContent = micOn ? '🎤' : '🔇';
});

camBtn.addEventListener('click', () => {
  if (!localStream) return;
  camOn = !camOn;
  localStream.getVideoTracks().forEach((t) => (t.enabled = camOn));
  camBtn.classList.toggle('off', !camOn);
  camBtn.textContent = camOn ? '🎥' : '📷';
});

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.remove('hidden');
  setTimeout(() => toastEl.classList.add('hidden'), 3500);
}
