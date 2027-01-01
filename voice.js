// Peer-to-peer voice chat (WebRTC). Uses the `socket` created in index.html.
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
const peers = new Map();
let mic = null;
let joining = false;
const $ = (id) => document.getElementById(id);

function status(text) {
  $('voiceStatus').textContent = text ||
    (peers.size ? `Voice on with ${peers.size} other${peers.size === 1 ? '' : 's'}.` : 'Voice on. Waiting for others to join.');
}

function getPeer(id) {
  if (peers.has(id)) return peers.get(id);
  const pc = new RTCPeerConnection(ICE);
  const audio = new Audio();
  audio.autoplay = true;
  const peer = { pc, audio, queue: Promise.resolve() };
  peers.set(id, peer);
  mic.getTracks().forEach((t) => pc.addTrack(t, mic));
  pc.onicecandidate = (e) => e.candidate && socket.emit('voice:signal', { to: id, data: { candidate: e.candidate } });
  pc.ontrack = (e) => { audio.srcObject = e.streams[0]; audio.play().catch(() => {}); };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') status('Couldn’t connect to a player. Their network or yours may be blocking voice.');
  };
  status();
  return peer;
}

function dropPeer(id) {
  const peer = peers.get(id);
  if (!peer) return;
  peer.pc.close();
  peer.audio.srcObject = null;
  peers.delete(id);
  if (mic) status();
}

function stopVoice() {
  [...peers.keys()].forEach(dropPeer);
  mic?.getTracks().forEach((t) => t.stop());
  mic = null;
  $('voiceBtn').textContent = 'Join voice chat';
  $('muteBtn').classList.add('hidden');
  status('Your mic is off.');
}

$('voiceBtn').onclick = async () => {
  if (joining) return;
  if (mic) { socket.emit('voice:leave'); return stopVoice(); }
  joining = true;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    $('voiceBtn').textContent = 'Leave voice';
    $('muteBtn').textContent = 'Mute';
    $('muteBtn').classList.remove('hidden');
    status();
    socket.emit('voice:join');
  } catch {
    status('No microphone access. Allow it in your browser, and use https or localhost.');
  }
  joining = false;
};

$('muteBtn').onclick = () => {
  const track = mic.getAudioTracks()[0];
  track.enabled = !track.enabled;
  $('muteBtn').textContent = track.enabled ? 'Mute' : 'Unmute';
};

// The newcomer calls everyone already in voice.
socket.on('voice:peers', (ids) => ids.forEach(async (id) => {
  const { pc } = getPeer(id);
  await pc.setLocalDescription(await pc.createOffer());
  socket.emit('voice:signal', { to: id, data: { description: pc.localDescription } });
}));

socket.on('voice:signal', ({ from, data }) => {
  if (!mic) return;
  const peer = getPeer(from);
  peer.queue = peer.queue.then(async () => {
    const { pc } = peer;
    if (data.candidate) return pc.addIceCandidate(data.candidate);
    await pc.setRemoteDescription(data.description);
    if (data.description.type === 'offer') {
      await pc.setLocalDescription(await pc.createAnswer());
      socket.emit('voice:signal', { to: from, data: { description: pc.localDescription } });
    }
  }).catch(console.error);
});

socket.on('voice:left', dropPeer);
socket.on('disconnect', stopVoice);
