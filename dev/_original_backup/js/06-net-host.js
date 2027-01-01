// ---------------------------------------------------------------------------
// Shared protocol helpers and event reactions
// ---------------------------------------------------------------------------
const Q_LABELS = ['raw', 'rare', 'golden', 'burnt'];
const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;

function ensurePeerLib() {
  if (window.Peer) return Promise.resolve(window.Peer);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
    s.onload = () => (window.Peer ? resolve(window.Peer) : reject({ type: 'peer-lib' }));
    s.onerror = () => reject({ type: 'peer-lib' });
    document.head.appendChild(s);
  });
}

function openPeer(id, onRuntimeError) {
  return ensurePeerLib().then((PeerCtor) => new Promise((resolve, reject) => {
    let peer;
    try {
      peer = new PeerCtor(id || undefined, { debug: 0, config: ICE_CONFIG });
    } catch (err) {
      reject(err || { type: 'unknown' });
      return;
    }
    let opened = false;
    let settled = false;
    const timer = setTimeout(() => {
      if (opened || settled) return;
      settled = true;
      try { peer.destroy(); } catch (err) { /* ignore */ }
      reject({ type: 'timeout' });
    }, 16000);
    peer.on('open', () => {
      if (settled) return;
      settled = true;
      opened = true;
      clearTimeout(timer);
      resolve(peer);
    });
    peer.on('error', (err) => {
      if (!opened) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { peer.destroy(); } catch (e) { /* ignore */ }
        reject(err || { type: 'unknown' });
        return;
      }
      if (onRuntimeError) onRuntimeError(err || { type: 'unknown' });
    });
    peer.on('disconnected', () => {
      if (!opened || peer.destroyed) return;
      try { peer.reconnect(); } catch (err) { /* ignore */ }
    });
  }));
}

function peerErrorMessage(err, role) {
  const type = err && err.type;
  if (type === 'peer-lib') return 'Could not load the networking library (PeerJS). Check your connection and reload the page.';
  if (type === 'timeout') return role === 'host'
    ? 'The matchmaking service took too long to answer. Check your internet connection and try again.'
    : 'Could not reach the party in time. Check the room code and try again.';
  if (type === 'peer-unavailable') return 'Room not found. Double-check the code — or ask the host to open a new party.';
  if (type === 'unavailable-id') return 'That room code is busy. Press Host again to get a fresh code.';
  if (type === 'browser-incompatible') return 'This browser does not support WebRTC connections. Try a recent Chrome, Edge, Firefox or Safari.';
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
    return 'Could not reach the matchmaking service. Check your internet connection (or try a phone hotspot) and try again.';
  }
  if (type === 'invalid-id') return 'That room code is not valid. Use the 5-character code from the host.';
  return 'Could not connect. Check your internet connection and try again.';
}

function sendTo(conn, msg) {
  if (!conn || !conn.open) return false;
  try {
    conn.send(msg);
    return true;
  } catch (err) {
    return false;
  }
}

function serializeWirePlayer(p) {
  return {
    n: p.nid, nm: p.name, c: p.color, sc: p.score,
    h: p.held ? { k: p.held.k, q: p.held.q, pts: p.held.pts } : null,
    x: round2(p.x), z: round2(p.z), y: round3(p.yaw), po: p.pose, se: p.seat,
  };
}

function clampNum(v, lo, hi, fallback) {
  return Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
}

function wireToClientPlayer(w) {
  if (!w || typeof w !== 'object') return null;
  const nid = Number(w.n);
  if (!Number.isInteger(nid) || nid <= 0) return null;
  const color = /^#[0-9a-fA-F]{6}$/.test(String(w.c || '')) ? w.c : PLAYER_COLORS[0];
  const se = Number.isInteger(w.se) && w.se >= 0 && w.se < NUM_SEATS ? w.se : -1;
  let held = null;
  if (w.h && typeof w.h === 'object') {
    const k = w.h.k === 1 ? 1 : 0;
    const q = clamp(Math.trunc(Number(w.h.q) || 0), 0, 3);
    held = { k, q, pts: Q_POINTS[q] };
  }
  let pose = w.po === 1 ? 1 : 0;
  if (se >= 0) pose = 2;
  return {
    nid, peerId: null, name: cleanName(w.nm) || 'Guest', color,
    score: clamp(Math.round(Number(w.sc) || 0), 0, 999999), held,
    x: clampNum(Number(w.x), -30, 30, 0), z: clampNum(Number(w.z), -36, 32, 0),
    yaw: clampNum(Number(w.y), -1e4, 1e4, 0), pose, seat: se,
    spk: false, voiceOn: false, lastEat: null, chatTimes: [],
  };
}

function encodeSlots() {
  return state.slots.map((s) => (s ? [s.o, s.t, s.k] : null));
}

function decodeSlots(d) {
  const out = new Array(NUM_SLOTS).fill(null);
  if (!Array.isArray(d)) return out;
  for (let i = 0; i < NUM_SLOTS; i++) {
    const it = d[i];
    if (Array.isArray(it) && Number.isInteger(it[0]) && Number.isFinite(it[1]) && (it[2] === 0 || it[2] === 1)) {
      out[i] = { o: it[0], t: it[1], k: it[2] };
    }
  }
  return out;
}

function clampToBoundary(x, z) {
  const dx = x - BOUNDARY.x;
  const dz = z - BOUNDARY.z;
  const d = Math.hypot(dx, dz);
  if (d > BOUNDARY.r) {
    x = BOUNDARY.x + (dx / d) * BOUNDARY.r;
    z = BOUNDARY.z + (dz / d) * BOUNDARY.r;
  }
  return [x, z];
}

function addSystemLine(text, cls = '') {
  const div = document.createElement('div');
  div.className = 'chat-line sys' + (cls ? ' ' + cls : '');
  div.textContent = text;
  UI.chatLog.appendChild(div);
  trimChatLog();
}

function trimChatLog() {
  while (UI.chatLog.children.length > 45) UI.chatLog.removeChild(UI.chatLog.firstChild);
  UI.chatLog.scrollTop = UI.chatLog.scrollHeight;
}

function addChatLine(nid, text) {
  const p = state.players.get(nid);
  const div = document.createElement('div');
  div.className = 'chat-line';
  const nameSpan = document.createElement('span');
  nameSpan.className = 'cn';
  nameSpan.style.color = p ? p.color : '#ffd166';
  nameSpan.textContent = p ? p.name : 'Guest';
  const msgSpan = document.createElement('span');
  msgSpan.textContent = text;
  div.append(nameSpan, msgSpan);
  UI.chatLog.appendChild(div);
  trimChatLog();
}

// ---------------------------------------------------------------------------
// Shared event reactions — used by the host for its own broadcasts and by
// clients when they receive the matching event.
// ---------------------------------------------------------------------------
function applyActEvent(msg) {
  const p = state.players.get(msg.n);
  if (!p) return;
  if (msg.a === 'sit') {
    const s = Number(msg.s);
    if (!Number.isInteger(s) || s < 0 || s >= NUM_SEATS) return;
    const seat = SEATS[s];
    if (p.seat >= 0 && p.seat !== s && state.seats[p.seat] === p.nid) state.seats[p.seat] = null;
    state.seats[s] = p.nid;
    p.seat = s;
    p.pose = 2;
    p.x = seat.x;
    p.z = seat.z;
    p.yaw = seat.yaw;
    const ch = chars.get(p.nid);
    if (ch) ch.snap = true;
    if (p.nid === state.myNid) {
      local.seat = s;
      local.pose = 2;
      local.x = seat.x;
      local.z = seat.z;
      local.yaw = seat.yaw;
      local.pitch = clamp(local.pitch, -0.45, 0.35);
      local.standPending = false;
      local.moveBlend = 0;
      clearMovementKeys();
    }
  } else if (msg.a === 'stand') {
    if (p.seat >= 0 && state.seats[p.seat] === p.nid) state.seats[p.seat] = null;
    else if (Number.isInteger(msg.s) && state.seats[msg.s] === p.nid) state.seats[msg.s] = null;
    p.seat = -1;
    p.pose = 0;
    const nx = Number.isFinite(msg.x) ? msg.x : p.x;
    const nz = Number.isFinite(msg.z) ? msg.z : p.z;
    p.x = nx;
    p.z = nz;
    const ch = chars.get(p.nid);
    if (ch) ch.snap = true;
    if (p.nid === state.myNid) {
      local.seat = -1;
      local.pose = 0;
      local.x = nx;
      local.z = nz;
      local.standPending = false;
      local.pitch = clamp(local.pitch, -1.1, 1.1);
    }
  }
}

function applySlotsEvent(msg) {
  state.slots = decodeSlots(msg.d);
  const ev = msg.ev;
  if (!ev || typeof ev !== 'object') return;
  const isMe = ev.n === state.myNid;
  if (ev.a === 'place') {
    const p = state.players.get(ev.n);
    if (p) p.held = null;
    playAct(ev.n, 'place', 680);
    if (isMe) {
      playSfx('place');
      showToast('On the grill! Watch it closely.', 1600);
    }
  } else if (ev.a === 'pick') {
    const p = state.players.get(ev.n);
    const q = clamp(Math.trunc(Number(ev.q) || 0), 0, 3);
    const k = ev.k === 1 ? 1 : 0;
    if (p) p.held = { k, q, pts: Q_POINTS[q] };
    playAct(ev.n, 'pick', 620);
    if (isMe) {
      playSfx('pick');
      showToast(`Picked up a ${Q_LABELS[q]} ${ITEM_NAMES[k]}. Press E to eat!`, 2400);
    }
  } else if (ev.a === 'clean') {
    addSystemLine('The grill scraped off a burnt piece.', 'warn');
  }
}

function applyEatEvent(msg) {
  const p = state.players.get(msg.n);
  if (!p) return;
  const q = clamp(Math.trunc(Number(msg.q) || 0), 0, 3);
  const k = msg.k === 1 ? 1 : 0;
  const pts = Number(msg.pts) || 0;
  p.held = null;
  p.lastEat = { k, q };
  p.score = Number.isFinite(msg.score) ? Math.max(0, Math.round(msg.score)) : p.score + pts;
  playAct(p.nid, 'eat', 900);
  const item = ITEM_NAMES[k];
  const isMe = p.nid === state.myNid;
  let bubble;
  if (q === 2) {
    bubble = `Perfectly golden ${item}! +${pts} 🔥`;
    addSystemLine(`${p.name} pulled off a perfectly golden ${item}! +${pts}`, 'good');
    if (isMe) { playSfx('ready'); showToast(`Perfect! Golden ${item} +${pts} points ✨`, 2800); }
  } else if (q === 1) {
    bubble = `Rare ${item}… +${pts}`;
    addSystemLine(`${p.name} ate a rare ${item}. +${pts}`, '');
    if (isMe) { playSfx('eat'); showToast(`A bit rare… +${pts} point${pts === 1 ? '' : 's'}`, 2500); }
  } else if (q === 0) {
    bubble = 'Raw?! 🤢 +0';
    addSystemLine(`${p.name} ate a RAW ${item}. Bold move. +0`, 'warn');
    if (isMe) { playSfx('bad'); showToast('That was still raw… +0', 2500); }
  } else {
    bubble = 'Burnt… 💀 +0';
    addSystemLine(`${p.name} ate a burnt ${item}. +0`, 'warn');
    if (isMe) { playSfx('bad'); showToast('Burnt to a crisp… +0', 2500); }
  }
  if (isMe) {
    local.eatViewItem = { k, q };
    local.eatViewUntil = performance.now() + 780;
  }
  showBubble(p.nid, bubble, 3500);
  updateScoreboard();
}

function applyGrillEvent(msg) {
  const lvl = Number(msg.lvl) | 0;
  const i = Number(msg.i) | 0;
  const owner = state.players.get(msg.o);
  const slot = state.slots[i];
  const k = slot ? slot.k : 0;
  const item = ITEM_NAMES[k];
  const isMe = msg.o === state.myNid;
  if (lvl === 2) {
    if (owner) showBubble(owner.nid, `Ready! Golden ${item}! 🔥`, 3300);
    addSystemLine(`${owner ? owner.name : 'Someone'}'s ${item} is perfectly golden — grab it!`, 'good');
    if (isMe) {
      playSfx('ready');
      showToast(`Your ${item} is ready! Take it off the grill before it burns.`, 3200);
    }
  } else if (lvl === 3) {
    if (owner) showBubble(owner.nid, 'Oh no, burnt! 💀', 3300);
    addSystemLine(`${owner ? owner.name : 'Someone'}'s ${item} is burnt to a crisp.`, 'warn');
    if (isMe) {
      playSfx('bad');
      showToast(`Your ${item} is burning!`, 2800);
    }
  }
}

function applyChatEvent(msg) {
  const p = state.players.get(msg.n);
  if (!p) return;
  const text = cleanText(msg.text, 160, '');
  if (!text) return;
  addChatLine(p.nid, text);
  showBubble(p.nid, text, Math.min(8000, 4300 + text.length * 28));
  if (msg.q) {
    playAct(p.nid, 'cheer', 1100);
    playSfx('cheer');
  }
}

function applyNyeEvent(msg) {
  const dur = clamp(Number(msg.dur) || 18000, 3000, 60000);
  const nowP = performance.now();
  if (state.showUntilLocal > nowP + 900) return;
  state.showActive = true;
  state.showUntilLocal = nowP + dur;
  addSystemLine('🎆 The fireworks are starting — Happy New Year!', 'good');
  showToast('🎆 Fireworks are lighting up the sky!', 3200);
  UI.nyePanel.classList.add('celebrating');
  UI.nyeLabel.textContent = '🎆 Fireworks!';
  playSfx('cheer');
}

let lastFireworkSfxAt = 0;
function applyFireworksEvent(msg) {
  spawnFireworkBurst(msg);
  const now = performance.now();
  if (now - lastFireworkSfxAt > 150) {
    lastFireworkSfxAt = now;
    playSfx('firework');
  }
}

// ---------------------------------------------------------------------------
// HOST — room lifecycle, authoritative game state, snapshots, fireworks
// ---------------------------------------------------------------------------
function hostRuntimeError(err) {
  const type = err && err.type;
  console.warn('[host] peer error:', type, err && err.message);
  if (type === 'network' || type === 'server-error' || type === 'socket-error') {
    const now = performance.now();
    if (!hostRuntimeError.lastToast || now - hostRuntimeError.lastToast > 12000) {
      hostRuntimeError.lastToast = now;
      showToast('Matchmaking hiccup — existing guests stay connected. Retrying…', 3000);
    }
  }
}

function makeHostPlayer(nid, name, color, peerId, conn, isHost) {
  const sp = spawnForNid(nid);
  return {
    nid, peerId, conn, isHost: !!isHost, name, color, score: 0, held: null,
    x: sp.x, z: sp.z, yaw: sp.yaw, pose: 0, seat: -1, spk: false, voiceOn: false,
    chatTimes: [], lastEat: null,
  };
}

async function startHosting(name, voiceWanted) {
  // Must be called directly from the Host click: create/resume the audio
  // context before the first await so browsers allow it to run.
  const ha = prepareHostAudio();
  voice.want = !!voiceWanted;
  voice.monitorHost = !!voiceWanted;
  voice.muted = false;
  voice.error = '';
  voice.connected = false;
  if (ha) ha.hostMonitor = !!voiceWanted;
  const micPromise = voiceWanted ? acquireMic() : Promise.resolve(null);

  let peer = null;
  let code = '';
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    code = randomRoomCode();
    try {
      peer = await openPeer(roomPeerId(code), hostRuntimeError);
      break;
    } catch (err) {
      lastErr = err;
      if (err && err.type === 'unavailable-id') continue;
      throw err;
    }
  }
  if (!peer) throw lastErr || { type: 'unavailable-id' };
  if (state.mode !== 'menu') { try { peer.destroy(); } catch (err) { /* ignore */ } return; }

  state.mode = 'playing';
  state.role = 'host';
  state.peer = peer;
  state.conn = null;
  state.connecting = false;
  state.code = code;
  state.hostId = peer.id;
  state.myNid = 1;
  state.hostNid = 1;
  state.nextNid = 2;
  state.clockOffset = 0;
  state.bestRtt = Infinity;
  state.players.clear();
  state.seats.fill(null);
  state.slots.fill(null);
  state.charsResetNeeded = true;
  for (const nid of Array.from(chars.keys())) removeCharacter(nid);
  state.showActive = false;
  state.showUntilLocal = 0;
  state.joinedAt = Date.now();
  state.lastSnapshotAt = 0;
  state.targetMidnight = nextServerMidnight(Date.now());

  const me = makeHostPlayer(1, name, PLAYER_COLORS[0], peer.id, null, true);
  state.players.set(1, me);
  local.x = me.x; local.z = me.z; local.yaw = me.yaw; local.pitch = -0.03;
  local.seat = -1; local.pose = 0; local.moving = false; local.moveBlend = 0;
  local.standPending = false; local.speaking = false; local.eatViewUntil = 0;
  local.target = null; local.promptKey = '';
  clearMovementKeys();

  peer.on('connection', (conn) => { hostOnConnection(conn); });
  peer.on('call', (call) => { handleHostVoiceCall(call); });

  // Relay fallback: also listen on public MQTT brokers so guests on strict
  // networks (symmetric NAT / CGNAT / UDP blocked) can still join.
  relayHostStart(code);

  updateVoiceHud();
  enterGameUI();
  updateScoreboard();

  // Host's own microphone (if allowed). The mixer works even without it.
  micPromise.then((stream) => {
    if (!stream) { updateVoiceHud(); return; }
    if (state.mode !== 'playing' || state.role !== 'host' || !voice.monitorHost) return;
    attachHostMic(stream);
  });

  state.snapTimer = setInterval(hostBroadcastSnapshot, NET_DT);
  state.logicTimer = setInterval(hostLogicTick, 100);
}

function hostOnConnection(conn) {
  const ctx = { welcomed: false, nid: 0, done: false };
  const timer = setTimeout(() => {
    if (!ctx.welcomed && !ctx.done) {
      ctx.done = true;
      try { conn.close(); } catch (err) { /* ignore */ }
    }
  }, 10000);
  const cleanup = () => {
    if (ctx.done) return;
    ctx.done = true;
    clearTimeout(timer);
    if (ctx.nid) hostRemovePlayer(ctx.nid);
  };
  ctx.cleanup = cleanup;
  conn.on('data', (msg) => {
    try {
      hostOnConnData(conn, ctx, msg);
    } catch (err) {
      console.warn('[host] bad message from guest:', err);
    }
  });
  conn.on('close', cleanup);
  conn.on('error', cleanup);
}

function uniqueHostName(base) {
  const names = new Set(Array.from(state.players.values(), (p) => p.name.toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  for (let k = 2; k < 100; k++) {
    const suffix = ' ' + k;
    const stem = Array.from(base).slice(0, Math.max(1, 14 - suffix.length)).join('').trim();
    const cand = stem + suffix;
    if (!names.has(cand.toLowerCase())) return cand;
  }
  return base;
}

function pickFreeColor() {
  const used = new Set(Array.from(state.players.values(), (p) => p.color));
  for (const c of PLAYER_COLORS) if (!used.has(c)) return c;
  return PLAYER_COLORS[state.players.size % PLAYER_COLORS.length];
}

function hostOnConnData(conn, ctx, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (!ctx.welcomed) {
    if (msg.t !== 'hello') return;
    if (ctx.done || state.mode !== 'playing') { try { conn.close(); } catch (err) { /* ignore */ } return; }
    if (state.players.size >= MAX_PLAYERS) {
      sendTo(conn, { t: 'full', max: MAX_PLAYERS });
      ctx.done = true;
      setTimeout(() => { try { conn.close(); } catch (err) { /* ignore */ } }, 500);
      return;
    }
    let name = cleanName(msg.name) || 'Guest';
    name = uniqueHostName(name);
    const nid = state.nextNid++;
    const p = makeHostPlayer(nid, name, pickFreeColor(), conn.peer, conn, false);
    ctx.welcomed = true;
    ctx.nid = nid;
    state.players.set(nid, p);
    addCharacterFor(nid);
    const welcome = {
      t: 'welcome', you: nid, now: Date.now(), target: state.targetMidnight, max: MAX_PLAYERS,
      players: Array.from(state.players.values(), serializeWirePlayer),
      slots: encodeSlots(), seats: state.seats.slice(),
    };
    sendTo(conn, welcome);
    const joinMsg = { t: 'join', p: serializeWirePlayer(p) };
    for (const other of state.players.values()) {
      if (other.nid !== nid && other.conn) sendTo(other.conn, joinMsg);
    }
    addSystemLine(`${name} joined the party.`, '');
    playSfx('join');
    updateScoreboard();
    return;
  }
  if (ctx.done) return;
  hostHandleGuestMessage(ctx.nid, msg);
}

function hostHandleGuestMessage(nid, msg) {
  const p = state.players.get(nid);
  if (!p) return;
  switch (msg.t) {
    case 'p':
      hostApplyMove(p, msg.d);
      break;
    case 'a':
      hostHandleAction(nid, msg);
      break;
    case 'chat':
      hostHandleChat(nid, msg);
      break;
    case 'va':
      p.spk = !!msg.on;
      break;
    case 'ping':
      if (Number.isFinite(msg.c)) sendTo(p.conn, { t: 'pong', c: msg.c, s: Date.now() });
      break;
    case 'fwreq':
      hostHandleFireworksRequest(nid);
      break;
    default:
      break;
  }
}

function hostApplyMove(p, d) {
  if (!Array.isArray(d) || d.length < 4) return;
  const x = Number(d[0]), z = Number(d[1]), yaw = Number(d[2]), pose = Number(d[3]);
  if (![x, z, yaw, pose].every(Number.isFinite)) return;
  if (p.seat >= 0) {
    p.yaw = yaw;
    p.pose = 2;
    return;
  }
  const [cx, cz] = clampToBoundary(x, z);
  p.x = cx;
  p.z = cz;
  p.yaw = yaw;
  p.pose = pose === 1 ? 1 : 0;
}

function bcast(msg) {
  if (state.role !== 'host') return;
  // Works for both transports: relay conns publish to each guest's own
  // h2c/<id> topic via their send(); direct conns use the data channel.
  for (const p of state.players.values()) {
    if (p.conn) sendTo(p.conn, msg);
  }
}

function hostHandleAction(nid, msg) {
  const p = state.players.get(nid);
  if (!p || !msg || typeof msg !== 'object') return;
  const now = Date.now();
  const a = msg.a;
  if (a === 'sit') {
    const s = Number(msg.s);
    if (!Number.isInteger(s) || s < 0 || s >= NUM_SEATS) return;
    if (p.seat >= 0 || state.seats[s] != null || p.held) return;
    const seat = SEATS[s];
    if (dist2D(p.x, p.z, seat.x, seat.z) > 2.8) return;
    state.seats[s] = nid;
    p.seat = s; p.pose = 2; p.x = seat.x; p.z = seat.z; p.yaw = seat.yaw;
    const ev = { t: 'act', a: 'sit', n: nid, s, yaw: seat.yaw };
    bcast(ev);
    applyActEvent(ev);
  } else if (a === 'stand') {
    if (p.seat < 0) return;
    const s = p.seat;
    const seat = SEATS[s];
    state.seats[s] = null;
    p.seat = -1; p.pose = 0;
    const [nx, nz] = clampToBoundary(seat.x + seat.ox * 0.95, seat.z + seat.oz * 0.95);
    p.x = nx; p.z = nz;
    const ev = { t: 'act', a: 'stand', n: nid, s, x: round2(nx), z: round2(nz) };
    bcast(ev);
    applyActEvent(ev);
  } else if (a === 'place') {
    const i = Number(msg.i);
    if (!Number.isInteger(i) || i < 0 || i >= NUM_SLOTS) return;
    if (state.slots[i] || p.seat >= 0 || p.held) return;
    if (dist2D(p.x, p.z, GRILL_POS.x, GRILL_POS.z) > 3.3) return;
    const kind = Math.random() < 0.55 ? 0 : 1;
    state.slots[i] = { o: nid, k: kind, t: now, lvl: 0 };
    const ev = { t: 'slots', d: encodeSlots(), ev: { a: 'place', n: nid, i, k: kind, tm: now } };
    bcast(ev);
    applySlotsEvent(ev);
  } else if (a === 'pick') {
    const i = Number(msg.i);
    if (!Number.isInteger(i) || i < 0 || i >= NUM_SLOTS) return;
    const slot = state.slots[i];
    if (!slot || slot.o !== nid || p.seat >= 0) return;
    if (dist2D(p.x, p.z, GRILL_POS.x, GRILL_POS.z) > 3.3) return;
    const k = slot.k;
    const q = levelFor((now - slot.t) / 1000);
    state.slots[i] = null;
    p.held = { k, q, pts: Q_POINTS[q] };
    const ev = { t: 'slots', d: encodeSlots(), ev: { a: 'pick', n: nid, i, k, q, pts: Q_POINTS[q] } };
    bcast(ev);
    applySlotsEvent(ev);
  } else if (a === 'eat') {
    if (!p.held) return;
    const item = p.held;
    p.held = null;
    const pts = item.pts || 0;
    p.score += pts;
    const ev = { t: 'eat', n: nid, k: item.k, q: item.q, pts, score: p.score };
    bcast(ev);
    applyEatEvent(ev);
  }
}

function hostHandleChat(nid, msg) {
  const p = state.players.get(nid);
  if (!p) return;
  const text = cleanText(msg.text, 160, '');
  if (!text) return;
  const now = Date.now();
  p.chatTimes = (p.chatTimes || []).filter((t) => now - t < 3000);
  if (p.chatTimes.length >= 4) {
    if (nid === state.myNid) showToast('Easy there — give the chat a second! 🐢', 1600);
    return;
  }
  p.chatTimes.push(now);
  const ev = { t: 'chat', n: nid, text, q: msg.q ? 1 : 0 };
  bcast(ev);
  applyChatEvent(ev);
}

function hostRemovePlayer(nid) {
  const p = state.players.get(nid);
  if (!p || p.isHost) return;
  p.conn = null;
  if (p.seat >= 0) {
    if (state.seats[p.seat] === nid) state.seats[p.seat] = null;
    p.seat = -1;
  }
  let slotsChanged = false;
  for (let i = 0; i < NUM_SLOTS; i++) {
    if (state.slots[i] && state.slots[i].o === nid) {
      state.slots[i] = null;
      slotsChanged = true;
    }
  }
  cleanupHostVoiceClient(nid);
  state.players.delete(nid);
  removeCharacter(nid);
  bcast({ t: 'left', n: nid, nm: p.name });
  if (slotsChanged) bcast({ t: 'slots', d: encodeSlots(), ev: null });
  addSystemLine(`${p.name} left the party.`, '');
  updateScoreboard();
}

function hostBroadcastSnapshot() {
  if (state.mode !== 'playing' || state.role !== 'host') return;
  const ps = [];
  const sp = [];
  for (const p of state.players.values()) {
    ps.push([p.nid, round2(p.x), round2(p.z), round3(p.yaw), p.seat >= 0 ? 2 : (p.pose === 1 ? 1 : 0)]);
    if (p.spk) sp.push(p.nid);
  }
  bcast({ t: 's', p: ps, sp });
}

function hostSyncLocalPlayer() {
  const me = state.players.get(state.myNid);
  if (!me) return;
  if (local.seat >= 0) {
    const seat = SEATS[local.seat];
    me.pose = 2; me.x = seat.x; me.z = seat.z; me.yaw = local.yaw;
  } else {
    me.pose = local.pose; me.x = local.x; me.z = local.z; me.yaw = local.yaw;
  }
}

function hostLogicTick() {
  if (state.mode !== 'playing' || state.role !== 'host') return;
  const now = Date.now();
  hostSyncLocalPlayer();
  relayHostSweep();

  // Doneness transitions and auto-cleanup of abandoned burnt meat
  for (let i = 0; i < NUM_SLOTS; i++) {
    const s = state.slots[i];
    if (!s) continue;
    const elapsed = (now - s.t) / 1000;
    const lvl = levelFor(elapsed);
    if (lvl !== s.lvl) {
      s.lvl = lvl;
      if (lvl === 1 || lvl === 2 || lvl === 3) {
        const ev = { t: 'grill', i, lvl, o: s.o };
        bcast(ev);
        applyGrillEvent(ev);
      }
    }
    if (lvl === 3 && elapsed > COOK.BURNT + COOK.CLEAN_AFTER) {
      state.slots[i] = null;
      const ev = { t: 'slots', d: encodeSlots(), ev: { a: 'clean', i } };
      bcast(ev);
      applySlotsEvent(ev);
    }
  }

  // Midnight countdown → fireworks
  if (now >= state.targetMidnight) {
    state.targetMidnight = nextServerMidnight(now + 1500);
    bcast({ t: 'target', at: state.targetMidnight });
    if (state.showUntilLocal < performance.now() + 1500) startFireworksShow(21000);
  }
  hostFireworksTick();
}

function startFireworksShow(durationMs = 21000) {
  if (state.role !== 'host' || state.mode !== 'playing') return false;
  const nowP = performance.now();
  state.showActive = true;
  state.showUntilLocal = nowP + durationMs;
  state.fwNextAt = 0;
  state.fwFinaleSpawned = false;
  const ev = { t: 'nye', dur: durationMs };
  bcast(ev);
  applyNyeEvent(ev);
  return true;
}

function triggerHostFireworks() {
  if (state.role !== 'host' || state.mode !== 'playing') return;
  startFireworksShow(21000);
}

// Anyone can ask for fireworks: the host triggers directly, guests send a
// request that the host rate-limits so the sky can't be spammed.
function requestFireworks() {
  if (state.mode !== 'playing') return;
  if (state.role === 'host') {
    triggerHostFireworks();
    return;
  }
  playSfx('ui');
  sendToHost({ t: 'fwreq' });
  showToast('Asked the host to launch fireworks! 🎆', 1600);
}

let fwReqLastAt = -1e12;
let fwReqMsgAt = -1e12;
function hostHandleFireworksRequest(nid) {
  if (state.mode !== 'playing' || state.role !== 'host') return;
  const nowP = performance.now();
  const p = state.players.get(nid);
  const who = p ? p.name : 'Someone';
  if (state.showActive && nowP < state.showUntilLocal - 1500) {
    if (p && p.conn && nowP - fwReqMsgAt > 4000) {
      fwReqMsgAt = nowP;
      addSystemLine(`${who} wants more fireworks — wait for this show to wind down! 🎆`, '');
    }
    return;
  }
  if (nowP - fwReqLastAt < 12000) {
    if (p && p.conn && nowP - fwReqMsgAt > 4000) {
      fwReqMsgAt = nowP;
      addSystemLine(`${who} wants fireworks — cooling down the launch pad… 🎆`, '');
    }
    return;
  }
  fwReqLastAt = nowP;
  addSystemLine(`${who} launched the fireworks! 🎆`, 'good');
  startFireworksShow(21000);
}

function hostFireworksTick() {
  if (!state.showActive) return;
  const nowP = performance.now();
  if (nowP >= state.showUntilLocal) {
    state.showActive = false;
    return;
  }
  if (nowP < state.fwNextAt) return;
  const remaining = state.showUntilLocal - nowP;
  const finale = remaining < 3500;
  const x = Math.random() < 0.62 ? rndRange(-14, 14) : rndRange(-24, 24);
  const z = Math.random() < 0.62 ? rndRange(-34, -19) : rndRange(-22, 2);
  const y = rndRange(13, 24) + (finale ? 2 : 0);
  const ty = Math.random() < 0.26 ? 1 : (Math.random() < 0.22 ? 2 : 0);
  const c = pickOne(FIREWORKS_COLORS);
  const s = round2((finale ? 1.0 : 0.85) + Math.random() * 0.35);
  const ev = { t: 'fw', x: round2(x), y: round2(y), z: round2(z), c, s, ty };
  bcast(ev);
  applyFireworksEvent(ev);
  state.fwNextAt = nowP + (finale ? rndRange(130, 230) : rndRange(280, 560));
}
