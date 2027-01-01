// ---------------------------------------------------------------------------
// Realistic sound effects — MP3 recordings (embedded data URIs) with a
// synthesized fallback for browsers that cannot decode them.
// ---------------------------------------------------------------------------
const sfx = {
  ctx: null,
  lastPlay: Object.create(null),
  buffers: Object.create(null),   // name -> AudioBuffer (decoded)
  pending: Object.create(null),   // name -> decode promise
  failed: Object.create(null),     // name -> true if decode failed (fall back to synth)
  fireNode: null,                 // ambient campfire loop
  sizzleNode: null,               // ambient grill loop
};

function getSfxCtx() {
  if (!sfx.ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    try { sfx.ctx = new C(); } catch (err) { return null; }
  }
  if (sfx.ctx.state === 'suspended') sfx.ctx.resume().catch(() => {});
  return sfx.ctx;
}

// Decode a data-URI MP3 once; resolves null when the browser can't decode it.
function loadSfxBuffer(name) {
  if (sfx.buffers[name]) return Promise.resolve(sfx.buffers[name]);
  if (sfx.pending[name]) return sfx.pending[name];
  const uri = SFX_DATA[name];
  if (!uri) return Promise.resolve(null);
  const ctx = getSfxCtx();
  if (!ctx || !ctx.decodeAudioData) return Promise.resolve(null);
  const promise = fetch(uri)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((ab) => (ab ? new Promise((resolve) => {
      const p = ctx.decodeAudioData(ab, resolve, () => resolve(null));
      if (p && p.then) p.then(resolve, () => resolve(null));
    }) : null))
    .then((buf) => {
      if (buf) sfx.buffers[name] = buf;
      else sfx.failed[name] = true;
      delete sfx.pending[name];
      return buf || null;
    })
    .catch(() => { sfx.failed[name] = true; delete sfx.pending[name]; return null; });
  sfx.pending[name] = promise;
  return promise;
}

function playSfxBuffer(name, vol, loop = false, rate = 1) {
  const ctx = getSfxCtx();
  if (!ctx || !sfx.buffers[name]) return null;
  const src = ctx.createBufferSource();
  src.buffer = sfx.buffers[name];
  src.loop = !!loop;
  if (rate !== 1) {
    try { src.playbackRate.value = rate; } catch (err) { /* ignore */ }
  }
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(gain).connect(ctx.destination);
  src.start(0, loop ? Math.random() * sfx.buffers[name].duration : 0);
  return { src, gain, ctx };
}

// --- synthesized fallback (kept tiny; used only if MP3 decoding fails) -------
function sfxTone(freq, dur, opts = {}) {
  const ctx = getSfxCtx();
  if (!ctx) return;
  const { type = 'sine', vol = 0.08, delay = 0, slideTo = null } = opts;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

function sfxNoise(dur, opts = {}) {
  const ctx = getSfxCtx();
  if (!ctx) return;
  const { vol = 0.08, freq = 1200, q = 0.9, type = 'bandpass', delay = 0 } = opts;
  if (!sfx.noiseBuf) {
    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    sfx.noiseBuf = buf;
  }
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = sfx.noiseBuf;
  const filt = ctx.createBiquadFilter();
  filt.type = type;
  filt.frequency.value = freq;
  filt.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filt).connect(gain).connect(ctx.destination);
  src.start(t0, Math.random() * 0.3, dur + 0.05);
}

function playSfxSynth(name) {
  switch (name) {
    case 'ui':
      sfxTone(520, 0.07, { type: 'triangle', vol: 0.045, slideTo: 700 });
      break;
    case 'place':
      sfxTone(300, 0.09, { type: 'triangle', vol: 0.07, slideTo: 180 });
      sfxNoise(0.42, { vol: 0.06, freq: 3600, q: 0.7, type: 'highpass', delay: 0.03 });
      break;
    case 'pick':
      sfxTone(460, 0.09, { type: 'triangle', vol: 0.06, slideTo: 760 });
      sfxNoise(0.18, { vol: 0.035, freq: 3200, q: 0.8, type: 'highpass' });
      break;
    case 'ready':
      sfxTone(880, 0.16, { type: 'sine', vol: 0.075 });
      sfxTone(1174.7, 0.24, { type: 'sine', vol: 0.07, delay: 0.12 });
      break;
    case 'eat':
      sfxNoise(0.07, { vol: 0.09, freq: 800, q: 1.2, type: 'lowpass' });
      sfxNoise(0.08, { vol: 0.08, freq: 650, q: 1.2, type: 'lowpass', delay: 0.13 });
      sfxTone(220, 0.12, { type: 'sine', vol: 0.05, slideTo: 150, delay: 0.02 });
      break;
    case 'bad':
      sfxTone(190, 0.25, { type: 'sawtooth', vol: 0.04, slideTo: 95 });
      break;
    case 'join':
      sfxTone(587, 0.1, { type: 'sine', vol: 0.045 });
      sfxTone(784, 0.14, { type: 'sine', vol: 0.045, delay: 0.08 });
      break;
    case 'firework':
      sfxNoise(0.55, { vol: 0.075, freq: 380, q: 0.6, type: 'lowpass' });
      sfxTone(88, 0.45, { type: 'sine', vol: 0.085, slideTo: 42 });
      sfxNoise(0.25, { vol: 0.035, freq: 2600, q: 0.5, type: 'highpass', delay: 0.06 });
      break;
    case 'cheer':
      [523, 659, 784, 1046].forEach((f, i) => sfxTone(f, 0.15, { type: 'triangle', vol: 0.05, delay: i * 0.06 }));
      break;
    case 'pop':
      sfxNoise(0.09, { vol: 0.12, freq: 2400, q: 0.8, type: 'highpass' });
      sfxTone(660, 0.08, { type: 'square', vol: 0.03, slideTo: 220 });
      [880, 1175, 1568].forEach((f, i) => sfxTone(f, 0.1, { type: 'triangle', vol: 0.03, delay: 0.04 + i * 0.05 }));
      break;
    case 'launch':
      sfxNoise(0.7, { vol: 0.07, freq: 900, q: 0.5, type: 'bandpass' });
      sfxTone(180, 0.7, { type: 'sine', vol: 0.05, slideTo: 900 });
      break;
    case 'jump':
      sfxTone(300, 0.12, { type: 'sine', vol: 0.04, slideTo: 520 });
      break;
    case 'land':
      sfxNoise(0.08, { vol: 0.07, freq: 300, q: 1, type: 'lowpass' });
      break;
    case 'shutter':
      sfxNoise(0.05, { vol: 0.1, freq: 3000, q: 0.7, type: 'highpass' });
      sfxNoise(0.05, { vol: 0.08, freq: 2200, q: 0.7, type: 'highpass', delay: 0.07 });
      break;
    default:
      break;
  }
}

// Per-sound mixing volume for the realistic samples (they are normalized to
// roughly comparable loudness; this just balances them against each other).
const SFX_VOL = {
  ui: 0.7, join: 0.7, ready: 0.85, place: 0.9, pick: 0.75,
  eat: 1.0, bad: 1.0, firework: 0.8, cheer: 0.65, sizzle: 0.9,
  pop: 0.9, launch: 0.8, jump: 0.9, land: 0.9, shutter: 0.9,
};
// Synth note at an absolute audio time (used for the musical-chairs tune).
function sfxToneAt(ctx, freq, dur, vol, when, type = 'triangle') {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(vol, when + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(when);
  osc.stop(when + dur + 0.02);
}

function playSfx(name) {
  if (!local.sfxOn) return;
  if (name !== 'sizzle' && name !== 'firework') {
    const last = sfx.lastPlay[name] || 0;
    if (performance.now() - last < 70) return;
    sfx.lastPlay[name] = performance.now();
  }
  if (sfx.buffers[name]) {
    // Slight pitch variety so repeated samples don't sound mechanical.
    const rate = name === 'firework' || name === 'eat' ? 1 + (Math.random() - 0.5) * 0.08 : 1;
    playSfxBuffer(name, SFX_VOL[name] != null ? SFX_VOL[name] : 0.8, false, rate);
    return;
  }
  if (sfx.failed[name] || !SFX_DATA[name]) { playSfxSynth(name); return; }
  // Not decoded yet: kick off the decode and fall back this once.
  loadSfxBuffer(name).then((buf) => { if (buf) playSfxBuffer(name, SFX_VOL[name] != null ? SFX_VOL[name] : 0.8); });
}

// Ambient campfire crackle — starts when entering the game, follows the SFX mute.
function updateFireAmbient() {
  const ctx = getSfxCtx();
  if (!ctx) return;
  const want = local.sfxOn && state.mode === 'playing';
  if (want && !sfx.fireNode) {
    loadSfxBuffer('fire').then((buf) => {
      if (!buf || !local.sfxOn || state.mode !== 'playing' || sfx.fireNode) return;
      const node = playSfxBuffer('fire', 0.5, true);
      if (node) sfx.fireNode = node;
    });
  } else if (!want && sfx.fireNode) {
    try { sfx.fireNode.src.stop(); } catch (err) { /* ignore */ }
    try { sfx.fireNode.src.disconnect(); } catch (err) { /* ignore */ }
    sfx.fireNode = null;
  }
}

// Grill sizzle while any meat is cooking and the player stands close to it.
function updateGrillSizzle() {
  const ctx = getSfxCtx();
  if (!ctx) return;
  let cooking = false;
  for (const gr of state.grills) for (let i = 0; i < NUM_SLOTS; i++) { if (gr.slots[i] && gr.on) { cooking = true; break; } }
  const near = cooking && GRILLS.some((gr) => dist2D(local.x, local.z, gr.x, gr.z) < 6.5);
  const want = local.sfxOn && state.mode === 'playing' && near;
  if (want && !sfx.sizzleNode) {
    loadSfxBuffer('sizzle').then((buf) => {
      if (!buf) return;
      if (!local.sfxOn || state.mode !== 'playing' || sfx.sizzleNode) return;
      const node = playSfxBuffer('sizzle', 0.9, true);
      if (node) sfx.sizzleNode = node;
    });
  } else if (!want && sfx.sizzleNode) {
    try { sfx.sizzleNode.src.stop(); } catch (err) { /* ignore */ }
    try { sfx.sizzleNode.src.disconnect(); } catch (err) { /* ignore */ }
    sfx.sizzleNode = null;
  }
}

// ---------------------------------------------------------------------------
// Voice chat — host mixes every client's mic into one stream per listener
// (each listener's mix excludes their own voice), clients make one call.
// ---------------------------------------------------------------------------
function newAudioContext() {
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return null;
  try { return new C(); } catch (err) { return null; }
}

function resumeAudioCtx(ctx) {
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

function prepareHostAudio() {
  if (voice.hostAudio) return voice.hostAudio;
  const ctx = newAudioContext();
  if (!ctx) return null;
  resumeAudioCtx(ctx);
  voice.hostAudio = { ctx, outputs: new Map(), sources: new Map(), hostMonitor: false };
  return voice.hostAudio;
}

function attachHostRoute(ha, src, out) {
  if (src.nid === out.nid) return; // nobody hears themselves
  if (src.routes.has(out.nid)) return;
  const gain = ha.ctx.createGain();
  gain.gain.value = 0.9;
  src.node.connect(gain);
  gain.connect(out.comp);
  src.routes.set(out.nid, gain);
  out.routes.set(src.nid, gain);
}

function attachHostMonitor(ha, src) {
  if (src.isHost || src.monitor || !ha.hostMonitor) return;
  const gain = ha.ctx.createGain();
  gain.gain.value = 0.95;
  src.node.connect(gain);
  gain.connect(ha.ctx.destination);
  src.monitor = gain;
}

function setHostMonitor(on) {
  const ha = voice.hostAudio;
  if (!ha) return;
  resumeAudioCtx(ha.ctx);
  ha.hostMonitor = !!on;
  for (const src of ha.sources.values()) {
    if (src.isHost) continue;
    if (on) attachHostMonitor(ha, src);
    else if (src.monitor) {
      try { src.monitor.disconnect(); } catch (err) { /* ignore */ }
      src.monitor = null;
    }
  }
}

function createHostVoiceOutput(nid) {
  const ha = voice.hostAudio;
  const ctx = ha.ctx;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 20;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.16;
  const dest = ctx.createMediaStreamDestination();
  comp.connect(dest);
  const out = { nid, comp, dest, stream: dest.stream, routes: new Map(), call: null };
  for (const src of ha.sources.values()) attachHostRoute(ha, src, out);
  ha.outputs.set(nid, out);
  return out;
}

function removeHostVoiceSource(nid) {
  const ha = voice.hostAudio;
  if (!ha) return;
  const src = ha.sources.get(nid);
  if (!src) return;
  for (const route of src.routes.values()) { try { route.disconnect(); } catch (err) { /* ignore */ } }
  try { src.node.disconnect(); } catch (err) { /* ignore */ }
  if (src.raw) { try { src.raw.disconnect(); } catch (err) { /* ignore */ } }
  if (src.monitor) { try { src.monitor.disconnect(); } catch (err) { /* ignore */ } }
  ha.sources.delete(nid);
}

function addHostVoiceSource(nid, stream, isHost, keepAliveTag) {
  const ha = voice.hostAudio;
  if (!ha) return null;
  removeHostVoiceSource(nid);
  const ctx = ha.ctx;
  let node, raw = null;
  try {
    raw = ctx.createMediaStreamSource(stream);
  } catch (err) {
    return null;
  }
  if (isHost) {
    const gain = ctx.createGain();
    gain.gain.value = voice.muted ? 0 : 0.9;
    raw.connect(gain);
    node = gain;
  } else {
    node = raw;
  }
  const src = { nid, isHost: !!isHost, node, raw, routes: new Map(), monitor: null, tag: keepAliveTag || null };
  ha.sources.set(nid, src);
  for (const out of ha.outputs.values()) attachHostRoute(ha, src, out);
  attachHostMonitor(ha, src);
  return src;
}

function cleanupHostVoiceClient(nid, expectedOut) {
  const ha = voice.hostAudio;
  if (!ha) return;
  const out = ha.outputs.get(nid);
  if (!out) {
    removeHostVoiceSource(nid);
    return;
  }
  if (expectedOut && expectedOut !== out) return;
  // Disconnect this listener's output from every remaining source
  for (const src of ha.sources.values()) {
    const route = src.routes.get(nid);
    if (route) {
      try { route.disconnect(); } catch (err) { /* ignore */ }
      src.routes.delete(nid);
    }
  }
  for (const route of out.routes.values()) { try { route.disconnect(); } catch (err) { /* ignore */ } }
  try { out.comp.disconnect(); } catch (err) { /* ignore */ }
  try { out.stream.getTracks().forEach((t) => t.stop()); } catch (err) { /* ignore */ }
  ha.outputs.delete(nid);
  removeHostVoiceSource(nid);
  const pl = state.players.get(nid);
  if (pl) {
    pl.voiceOn = false;
    pl.speaking = false;
  }
}

function handleHostVoiceCall(call) {
  const ha = voice.hostAudio;
  if (!ha || state.mode !== 'playing') { try { call.close(); } catch (err) { /* ignore */ } return; }
  resumeAudioCtx(ha.ctx);
  let player = null;
  for (const p of state.players.values()) {
    if (p.peerId === call.peer) { player = p; break; }
  }
  if (!player || player.nid === state.myNid) { try { call.close(); } catch (err) { /* ignore */ } return; }
  if (ha.outputs.has(player.nid)) cleanupHostVoiceClient(player.nid);
  const out = createHostVoiceOutput(player.nid);
  out.call = call;
  player.voiceOn = true;
  try {
    call.answer(out.stream);
  } catch (err) {
    cleanupHostVoiceClient(player.nid, out);
    return;
  }
  let gotStream = false;
  call.on('stream', (remoteStream) => {
    if (gotStream || !state.players.has(player.nid)) return;
    const stillThere = ha.outputs.get(player.nid) === out;
    if (!stillThere) return;
    gotStream = true;
    addHostVoiceSource(player.nid, remoteStream, false, out);
  });
  const onGone = () => { cleanupHostVoiceClient(player.nid, out); };
  call.on('close', onGone);
  call.on('error', onGone);
}

function attachHostMic(stream) {
  const ha = voice.hostAudio;
  if (!ha || !stream) return false;
  resumeAudioCtx(ha.ctx);
  const src = addHostVoiceSource(state.myNid, stream, true);
  if (!src) return false;
  voice.want = true;
  setupVoiceAnalyser(ha.ctx, stream);
  updateVoiceHud();
  return true;
}

// ---------------------------------------------------------------------------
// Microphone capture + speaking detection (shared by host and clients)
// ---------------------------------------------------------------------------
function acquireMic() {
  if (voice.micStream) return Promise.resolve(voice.micStream);
  if (voice.micPromise) return voice.micPromise;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    voice.available = false;
    voice.error = 'no-media';
    return Promise.resolve(null);
  }
  const epoch = voice.micEpoch;
  voice.requesting = true;
  voice.error = '';
  updateVoiceHud();
  voice.micPromise = navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false,
  }).then((stream) => {
    voice.requesting = false;
    if (epoch !== voice.micEpoch || state.mode === 'ended') {
      stream.getTracks().forEach((t) => t.stop());
      return null;
    }
    voice.micStream = stream;
    voice.available = true;
    voice.error = '';
    stream.getAudioTracks().forEach((t) => { t.enabled = !voice.muted; });
    return stream;
  }).catch((err) => {
    voice.requesting = false;
    voice.available = false;
    voice.error = (err && err.name) || 'denied';
    voice.micPromise = null;
    updateVoiceHud();
    return null;
  });
  return voice.micPromise;
}

function releaseVoice() {
  voice.micEpoch++;
  if (voice.micStream) {
    try { voice.micStream.getTracks().forEach((t) => t.stop()); } catch (err) { /* ignore */ }
  }
  voice.micStream = null;
  voice.micPromise = null;
  voice.available = false;
  voice.requesting = false;
  voice.muted = false;
  voice.connected = false;
  voice.want = false;
  voice.monitorHost = false;
  voice.error = '';
  voice.analyser = null;
  voice.analyserData = null;
  if (voice.analyserSrc) { try { voice.analyserSrc.disconnect(); } catch (err) { /* ignore */ } voice.analyserSrc = null; }
  if (voice.call) { try { voice.call.close(); } catch (err) { /* ignore */ } voice.call = null; }
  if (voice.localCtx) { try { voice.localCtx.close(); } catch (err) { /* ignore */ } voice.localCtx = null; }
  UI.voiceAudio.srcObject = null;
}

function setupVoiceAnalyser(ctx, stream) {
  if (voice.analyserSrc) { try { voice.analyserSrc.disconnect(); } catch (err) { /* ignore */ } }
  voice.analyser = null;
  voice.analyserSrc = null;
  if (!ctx || !stream) return;
  try {
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    an.smoothingTimeConstant = 0.45;
    src.connect(an);
    voice.analyser = an;
    voice.analyserSrc = src;
    voice.analyserData = new Uint8Array(an.fftSize);
  } catch (err) {
    voice.analyser = null;
  }
}

function ensureClientAudio() {
  if (!voice.localCtx) voice.localCtx = newAudioContext();
  resumeAudioCtx(voice.localCtx);
  return voice.localCtx;
}

function joinVoiceAsClient(stream) {
  if (state.role !== 'client' || !state.peer || !state.hostId || !stream) return;
  if (voice.call) return;
  const ctx = ensureClientAudio();
  let call;
  try {
    call = state.peer.call(state.hostId, stream, { metadata: { bbqVoice: true } });
  } catch (err) {
    voice.error = 'call-failed';
    updateVoiceHud();
    return;
  }
  if (!call) { voice.error = 'call-failed'; updateVoiceHud(); return; }
  voice.call = call;
  voice.connected = false;
  voice.error = '';
  setupVoiceAnalyser(ctx, stream);
  updateVoiceHud();
  const timeout = setTimeout(() => {
    if (voice.call === call && !voice.connected) {
      voice.error = 'voice-timeout';
      try { call.close(); } catch (err) { /* ignore */ }
      if (voice.call === call) voice.call = null;
      updateVoiceHud();
    }
  }, 12000);
  call.on('stream', (remoteStream) => {
    if (voice.call !== call) return;
    clearTimeout(timeout);
    if (voice.connected) return;
    voice.connected = true;
    voice.error = '';
    UI.voiceAudio.srcObject = remoteStream;
    const pr = UI.voiceAudio.play();
    if (pr && pr.catch) pr.catch(() => {});
    updateVoiceHud();
  });
  call.on('error', () => {
    if (voice.call === call) {
      clearTimeout(timeout);
      voice.error = 'call-error';
      voice.connected = false;
      updateVoiceHud();
    }
  });
  call.on('close', () => {
    if (voice.call === call) {
      clearTimeout(timeout);
      voice.connected = false;
      voice.call = null;
      updateVoiceHud();
    }
  });
}

function setMutedState(muted) {
  voice.muted = !!muted;
  if (voice.micStream) voice.micStream.getAudioTracks().forEach((t) => { t.enabled = !voice.muted; });
  if (state.role === 'host') {
    const ha = voice.hostAudio;
    const src = ha && ha.sources.get(state.myNid);
    if (src && src.isHost) {
      const g = src.node.gain;
      g.cancelScheduledValues(ha.ctx.currentTime);
      g.setTargetAtTime(voice.muted ? 0 : 0.9, ha.ctx.currentTime, 0.025);
    }
  }
  if (voice.muted) setLocalSpeaking(false, true);
}

function onLocalSpeakingChange(on) {
  if (state.role === 'host') {
    const me = state.players.get(state.myNid);
    if (me) me.speaking = on;
  } else if (state.role === 'client') {
    sendToHost({ t: 'va', on: !!on });
  }
  updateVoiceHud();
}

function setLocalSpeaking(on, force = false) {
  if (!force && local.speaking === on) return;
  local.speaking = !!on;
  onLocalSpeakingChange(local.speaking);
}

function updateSpeaking(now) {
  const an = voice.analyser;
  let on = false;
  if (an && voice.analyserData && voice.micStream && !voice.muted) {
    const data = voice.analyserData;
    an.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / data.length);
    if (rms > 0.05) voice.speakHoldUntil = now + 420;
    on = now < voice.speakHoldUntil;
  }
  if (on !== local.speaking) {
    local.speaking = on;
    onLocalSpeakingChange(on);
  }
}

function updateVoiceHud() {
  const el = UI.voiceStatus;
  if (!el) return;
  el.classList.remove('on', 'muted', 'warn', 'talking');
  let text = 'Voice off';
  const hasMic = !!voice.micStream;
  if (state.role === 'host') {
    if (hasMic) {
      if (voice.muted) { el.classList.add('muted'); text = 'Mic muted'; }
      else { el.classList.add('on'); if (local.speaking) el.classList.add('talking'); text = 'Mic on'; }
    } else if (voice.requesting) {
      el.classList.add('warn'); text = 'Allow mic…';
    } else if (voice.want || voice.monitorHost) {
      el.classList.add('warn'); text = 'Mic unavailable';
    } else {
      el.classList.add('warn'); text = 'Voice off';
    }
  } else if (state.role === 'client') {
    if (state.transport === 'relay') {
      el.classList.add('warn');
      text = 'Relay — no voice';
    } else if (!voice.want && !hasMic) {
      el.classList.add('warn'); text = 'Voice off';
    } else if (hasMic) {
      if (voice.muted) { el.classList.add('muted'); text = 'Muted'; }
      else if (voice.connected) { el.classList.add('on'); if (local.speaking) el.classList.add('talking'); text = 'Voice on'; }
      else if (voice.error) { el.classList.add('warn'); text = voice.error === 'voice-timeout' ? 'Voice unavailable' : 'Voice trouble'; }
      else { el.classList.add('warn'); text = 'Voice connecting…'; }
    } else if (voice.requesting) {
      el.classList.add('warn'); text = 'Allow mic…';
    } else {
      el.classList.add('warn'); text = voice.error === 'no-media' ? 'Voice unsupported' : 'Mic unavailable';
    }
  } else {
    text = 'Voice off';
  }
  UI.voiceText.textContent = text;
}
