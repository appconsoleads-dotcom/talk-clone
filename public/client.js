const socket = io();

// ---------- Elements ----------
const landingScreen = document.getElementById('landingScreen');
const videoCallEntryBtn = document.getElementById('videoCallEntryBtn');
const setupScreen = document.getElementById('setupScreen');
const pendingScreen = document.getElementById('pendingScreen');
const backToGridBtn = document.getElementById('backToGridBtn');
const cameraInput = document.getElementById('cameraInput');
const galleryInput = document.getElementById('galleryInput');
const photoPreview = document.getElementById('photoPreview');
const photoImg = document.getElementById('photoImg');
const photoPlaceholder = document.getElementById('photoPlaceholder');
const nicknameInput = document.getElementById('nicknameInput');
const continueBtn = document.getElementById('continueBtn');

const exploreScreen = document.getElementById('exploreScreen');
const meChip = document.getElementById('meChip');
const meAvatar = document.getElementById('meAvatar');
const meName = document.getElementById('meName');
const makeProfileBtn = document.getElementById('makeProfileBtn');
const onlineCountEl = document.getElementById('onlineCount');
const gridEl = document.getElementById('grid');
const emptyState = document.getElementById('emptyState');
const createFirstProfileBtn = document.getElementById('createFirstProfileBtn');

const incomingCallModal = document.getElementById('incomingCallModal');
const incomingPhoto = document.getElementById('incomingPhoto');
const incomingName = document.getElementById('incomingName');
const incomingModeEl = document.getElementById('incomingMode');
const declineBtn = document.getElementById('declineBtn');
const acceptBtn = document.getElementById('acceptBtn');

const outgoingCallOverlay = document.getElementById('outgoingCallOverlay');
const outgoingPhoto = document.getElementById('outgoingPhoto');
const outgoingName = document.getElementById('outgoingName');
const cancelOutgoingBtn = document.getElementById('cancelOutgoingBtn');

const callScreen = document.getElementById('callScreen');
const partnerNameEl = document.getElementById('partnerName');
const endCallBtn = document.getElementById('endCallBtn');
const videoArea = document.getElementById('videoArea');
const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');
const micBtn = document.getElementById('micBtn');
const camBtn = document.getElementById('camBtn');
const voiceArea = document.getElementById('voiceArea');
const voicePartnerPhoto = document.getElementById('voicePartnerPhoto');
const voicePartnerName = document.getElementById('voicePartnerName');
const voiceMicBtn = document.getElementById('voiceMicBtn');

const messagesEl = document.getElementById('messages');
const messageForm = document.getElementById('messageForm');
const messageInput = document.getElementById('messageInput');
const toastEl = document.getElementById('toast');

// ---------- Saved-profile persistence (survives refresh) ----------
const SAVED_PROFILE_KEY = 'talkkaro_profile';

function saveProfileLocally(name, photo) {
  try {
    localStorage.setItem(SAVED_PROFILE_KEY, JSON.stringify({ name, photo }));
  } catch (err) { /* storage full/unavailable — profile just won't survive refresh */ }
}
function loadSavedProfile() {
  try {
    const raw = localStorage.getItem(SAVED_PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) { return null; }
}
function clearSavedProfile() {
  try { localStorage.removeItem(SAVED_PROFILE_KEY); } catch (err) { /* ignore */ }
}

// ---------- State ----------
let myPhoto = null; // compressed dataURL
let myName = '';
let hasProfile = false;
let pendingCallIntent = null; // { targetId, mode } — set when a guest taps call before creating a profile
let onlineProfiles = [];
let pendingIncoming = null; // { fromId, fromNickname, fromPhoto, mode }
let pendingOutgoingTargetId = null;
let localStream = null;
let peerConnection = null;
let currentCallMode = null; // 'video' | 'voice'
let micOn = true, camOn = true;

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

// ---------- Screen 1 -> Screen 3 (browse Explore grid immediately, no profile needed yet) ----------
videoCallEntryBtn.addEventListener('click', () => {
  landingScreen.classList.add('hidden');
  exploreScreen.classList.remove('hidden');
});

// ---------- Auto-restore saved profile on page load / refresh ----------
const savedProfile = loadSavedProfile();
if (savedProfile && savedProfile.name && savedProfile.photo) {
  myName = savedProfile.name;
  myPhoto = savedProfile.photo;
  landingScreen.classList.add('hidden');
  setupScreen.classList.add('hidden');
  exploreScreen.classList.remove('hidden');
  // pre-fill the setup form too, in case they open it later to change their photo
  nicknameInput.value = myName;
  photoImg.src = myPhoto;
  photoImg.classList.remove('hidden');
  photoPlaceholder.classList.add('hidden');
  updateContinueState();
  socket.emit('register-profile', { nickname: myName, photo: myPhoto });
}

// Entry points into profile setup (Screen 2), reachable from the grid at any time
makeProfileBtn.addEventListener('click', () => openSetupScreen());
createFirstProfileBtn.addEventListener('click', () => openSetupScreen());

document.getElementById('changeProfileBtn').addEventListener('click', () => {
  socket.emit('clear-profile');
  clearSavedProfile();
  hasProfile = false;
  myName = '';
  myPhoto = null;
  meChip.classList.add('hidden');
  makeProfileBtn.classList.remove('hidden');
  nicknameInput.value = '';
  photoImg.classList.add('hidden');
  photoPlaceholder.classList.remove('hidden');
  updateContinueState();
  openSetupScreen();
});

function openSetupScreen() {
  exploreScreen.classList.add('hidden');
  setupScreen.classList.remove('hidden');
  backToGridBtn.classList.toggle('hidden', !hasProfile);
}

backToGridBtn.addEventListener('click', () => {
  setupScreen.classList.add('hidden');
  exploreScreen.classList.remove('hidden');
});

// ---------- Photo capture & compression ----------
function handlePhotoFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const size = 480; // square output, keeps payload small
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const scale = Math.max(size / img.width, size / img.height);
      const w = img.width * scale, h = img.height * scale;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      myPhoto = canvas.toDataURL('image/jpeg', 0.82);
      photoImg.src = myPhoto;
      photoImg.classList.remove('hidden');
      photoPlaceholder.classList.add('hidden');
      updateContinueState();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

cameraInput.addEventListener('change', (e) => handlePhotoFile(e.target.files[0]));
galleryInput.addEventListener('change', (e) => handlePhotoFile(e.target.files[0]));

nicknameInput.addEventListener('input', updateContinueState);
function updateContinueState() {
  myName = nicknameInput.value.trim();
  continueBtn.disabled = !(myName && myPhoto);
}

continueBtn.addEventListener('click', () => {
  if (!myName || !myPhoto) return;
  socket.emit('register-profile', { nickname: myName, photo: myPhoto });
});

// ---------- Registration result ----------
socket.on('profile-status', ({ status }) => {
  if (status === 'pending') {
    setupScreen.classList.add('hidden');
    pendingScreen.classList.remove('hidden');
  }
});

socket.on('profile-approved', () => {
  hasProfile = true;
  saveProfileLocally(myName, myPhoto);
  meAvatar.src = myPhoto;
  meName.textContent = myName;
  meChip.classList.remove('hidden');
  makeProfileBtn.classList.add('hidden');
  pendingScreen.classList.add('hidden');
  setupScreen.classList.add('hidden');
  exploreScreen.classList.remove('hidden');
  showToast('તમારું પ્રોફાઈલ live થઈ ગયું ✅');

  if (pendingCallIntent) {
    const { targetId, mode } = pendingCallIntent;
    pendingCallIntent = null;
    startOutgoingCall(targetId, mode);
  }
});

socket.on('profile-rejected', ({ reason }) => {
  hasProfile = false;
  clearSavedProfile();
  pendingScreen.classList.add('hidden');
  setupScreen.classList.remove('hidden');
  photoImg.classList.add('hidden');
  photoPlaceholder.classList.remove('hidden');
  myPhoto = null;
  updateContinueState();
  pendingCallIntent = null;
  showToast(`તમારો ફોટો reject થયો: ${reason || 'guidelines ને અનુસરતો નથી'}. બીજો ફોટો try કરો.`);
});

// ---------- Explore grid ----------
socket.on('profiles-updated', (list) => {
  onlineProfiles = list;
  renderGrid();
});

function renderGrid() {
  const visibleProfiles = onlineProfiles.filter((p) => p.id !== socket.id);
  onlineCountEl.textContent = visibleProfiles.length;
  gridEl.innerHTML = '';
  if (visibleProfiles.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }
  emptyState.classList.add('hidden');

  visibleProfiles.forEach((p) => {
    const card = document.createElement('div');
    card.className = 'profile-card';

    const media = p.photo
      ? `<img src="${p.photo}" alt="${escapeHtml(p.nickname)}">`
      : `<div class="no-photo">${escapeHtml((p.nickname || '?')[0].toUpperCase())}</div>`;

    card.innerHTML = `
      ${media}
      <div class="card-fade"></div>
      <div class="card-online-badge"><span class="pulse-dot"></span>Online</div>
      <div class="card-name">${escapeHtml(p.nickname)}</div>
      <div class="card-call-row">
        <button class="card-call-btn voice" data-id="${p.id}" data-mode="voice">📞 Voice</button>
        <button class="card-call-btn video" data-id="${p.id}" data-mode="video">🎥 Video</button>
      </div>
      ${p.busy ? `<div class="card-busy">કૉલમાં વ્યસ્ત</div>` : ''}
    `;
    gridEl.appendChild(card);
  });

  gridEl.querySelectorAll('.card-call-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const mode = btn.dataset.mode;
      if (!hasProfile) {
        // Guest browsing without a profile yet — send them to create one first,
        // then resume this exact call automatically.
        pendingCallIntent = { targetId: id, mode };
        openSetupScreen();
        showToast('પહેલા તમારું પ્રોફાઈલ બનાવો, પછી કૉલ આપોઆપ શરૂ થશે.');
        return;
      }
      startOutgoingCall(id, mode);
    });
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ---------- Outgoing call ----------
function startOutgoingCall(targetId, mode) {
  const target = onlineProfiles.find((p) => p.id === targetId);
  if (!target || target.busy) return;
  pendingOutgoingTargetId = targetId;
  currentCallMode = mode;
  outgoingPhoto.src = target.photo || '';
  outgoingName.textContent = `${target.nickname} ને કૉલ કરી રહ્યા છીએ…`;
  outgoingCallOverlay.classList.remove('hidden');
  socket.emit('call-request', { targetId, mode });
}

cancelOutgoingBtn.addEventListener('click', () => {
  if (pendingOutgoingTargetId) socket.emit('call-cancel', { targetId: pendingOutgoingTargetId });
  outgoingCallOverlay.classList.add('hidden');
  pendingOutgoingTargetId = null;
});

socket.on('call-declined', () => {
  outgoingCallOverlay.classList.add('hidden');
  pendingOutgoingTargetId = null;
  showToast('કૉલ decline કરવામાં આવ્યો.');
});

socket.on('call-failed', ({ reason }) => {
  outgoingCallOverlay.classList.add('hidden');
  pendingOutgoingTargetId = null;
  if (reason === 'busy') showToast('એ યુઝર હાલ કૉલમાં વ્યસ્ત છે.');
  else if (reason === 'no-profile') showToast('પહેલા તમારું પ્રોફાઈલ બનાવો.');
  else showToast('એ યુઝર ઓફલાઈન થઈ ગયું.');
});

// ---------- Incoming call ----------
socket.on('incoming-call', (data) => {
  pendingIncoming = data;
  incomingPhoto.src = data.fromPhoto || '';
  incomingName.textContent = data.fromNickname;
  incomingModeEl.textContent = data.mode === 'video' ? 'video call…' : 'voice call…';
  incomingCallModal.classList.remove('hidden');
});

socket.on('call-cancelled', () => {
  incomingCallModal.classList.add('hidden');
  pendingIncoming = null;
});

declineBtn.addEventListener('click', () => {
  if (pendingIncoming) socket.emit('call-response', { callerId: pendingIncoming.fromId, accepted: false });
  incomingCallModal.classList.add('hidden');
  pendingIncoming = null;
});

acceptBtn.addEventListener('click', () => {
  if (!pendingIncoming) return;
  socket.emit('call-response', { callerId: pendingIncoming.fromId, accepted: true, mode: pendingIncoming.mode });
  incomingCallModal.classList.add('hidden');
  pendingIncoming = null;
});

// ---------- Call connected ----------
socket.on('call-connected', async ({ roomId, mode, initiator, partnerNickname, partnerPhoto }) => {
  outgoingCallOverlay.classList.add('hidden');
  pendingOutgoingTargetId = null;
  currentCallMode = mode;

  exploreScreen.classList.add('hidden');
  callScreen.classList.remove('hidden');
  partnerNameEl.textContent = partnerNickname;
  messagesEl.innerHTML = '';
  addSystemMessage(`${partnerNickname} સાથે જોડાયા 👋`);

  if (mode === 'video') {
    videoArea.classList.remove('hidden');
    voiceArea.classList.add('hidden');
    document.getElementById('remoteLabel').textContent = partnerNickname;
    await setupMedia(true);
  } else {
    videoArea.classList.add('hidden');
    voiceArea.classList.remove('hidden');
    voicePartnerPhoto.src = partnerPhoto || '';
    voicePartnerName.textContent = partnerNickname;
    await setupMedia(false);
  }

  await setupPeerConnection();
  if (initiator) await createOffer();
});

socket.on('call-ended', () => {
  showToast('બીજી વ્યક્તિએ કૉલ કાપી નાખ્યો.');
  endCallCleanup();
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
  if (peerConnection) await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
});
socket.on('webrtc-ice-candidate', async ({ candidate }) => {
  if (peerConnection && candidate) {
    try { await peerConnection.addIceCandidate(new RTCIceCandidate(candidate)); }
    catch (err) { console.warn('ICE error', err); }
  }
});

async function setupMedia(withVideo) {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: withVideo, audio: true });
    if (withVideo) localVideo.srcObject = localStream;
  } catch (err) {
    showToast('કેમેરા/માઈક એક્સેસ ન મળ્યું.');
  }
}

async function setupPeerConnection() {
  peerConnection = new RTCPeerConnection(ICE_SERVERS);
  if (localStream) {
    localStream.getTracks().forEach((track) => peerConnection.addTrack(track, localStream));
  }
  peerConnection.ontrack = (event) => {
    if (currentCallMode === 'video') {
      remoteVideo.srcObject = event.streams[0];
    } else {
      // voice-only: attach remote audio via a hidden element
      let audioEl = document.getElementById('remoteAudio');
      if (!audioEl) {
        audioEl = document.createElement('audio');
        audioEl.id = 'remoteAudio';
        audioEl.autoplay = true;
        document.body.appendChild(audioEl);
      }
      audioEl.srcObject = event.streams[0];
    }
  };
  peerConnection.onicecandidate = (event) => {
    if (event.candidate) socket.emit('webrtc-ice-candidate', { candidate: event.candidate });
  };
}

async function createOffer() {
  const offer = await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);
  socket.emit('webrtc-offer', { offer });
}

function endCallCleanup() {
  if (peerConnection) { peerConnection.close(); peerConnection = null; }
  if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
  remoteVideo.srcObject = null;
  localVideo.srcObject = null;
  const audioEl = document.getElementById('remoteAudio');
  if (audioEl) audioEl.srcObject = null;
  callScreen.classList.add('hidden');
  exploreScreen.classList.remove('hidden');
}

endCallBtn.addEventListener('click', () => {
  socket.emit('end-call');
  endCallCleanup();
});

// ---------- Chat ----------
messageForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;
  socket.emit('chat-message', { text });
  addMessage(text, 'me');
  messageInput.value = '';
});
socket.on('chat-message', ({ text }) => addMessage(text, 'them'));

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

// ---------- Mic/cam controls ----------
micBtn.addEventListener('click', () => toggleMic(micBtn));
voiceMicBtn.addEventListener('click', () => toggleMic(voiceMicBtn));
function toggleMic(btn) {
  if (!localStream) return;
  micOn = !micOn;
  localStream.getAudioTracks().forEach((t) => (t.enabled = micOn));
  [micBtn, voiceMicBtn].forEach((b) => {
    b.classList.toggle('off', !micOn);
    b.textContent = micOn ? '🎤' : '🔇';
  });
}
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
