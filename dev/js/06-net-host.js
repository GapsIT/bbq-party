// ---------------------------------------------------------------------------
// Shared protocol helpers and event reactions
// ---------------------------------------------------------------------------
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

function openPeer(id, onRuntimeError, timeoutMs = 16000) {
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
    }, timeoutMs);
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

// Every host→client message is stamped with a sequence number; clients drop
// anything older than what they have already applied (duplicate protection).
function sendTo(conn, msg, seq = false) {
  if (!conn || !conn.open) return false;
  if (seq) msg.q = ++state.outSeq;
  try {
    conn.send(msg);
    state.stats.sent++;
    state.stats.sentBytes += JSON.stringify(msg).length;
    return true;
  } catch (err) {
    return false;
  }
}

function serializeWirePlayer(p) {
  return {
    n: p.nid, nm: p.name, c: p.color, sc: p.score,
    h: p.held ? { k: p.held.k, q: p.held.q, pts: p.held.pts } : null,
    x: round2(p.x), z: round2(p.z), y: round3(p.yaw), po: p.pose, sp: p.spot, em: p.emote || 0, bl: p.balloon != null ? p.balloon : -1,
    sh: p.sidHash || '',
  };
}

function clampNum(v, lo, hi, fallback) {
  return Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
}

function validPose(pose, lie) {
  if (lie) return pose === POSE.LIE || pose === POSE.SLEEP ? pose : POSE.LIE;
  if (pose === POSE.SIT) return POSE.SIT;
  return [POSE.WALK, POSE.RUN, POSE.JUMP].includes(pose) ? pose : POSE.IDLE;
}

function wireToClientPlayer(w) {
  if (!w || typeof w !== 'object') return null;
  const nid = Number(w.n);
  if (!Number.isInteger(nid) || nid <= 0) return null;
  const color = /^#[0-9a-fA-F]{6}$/.test(String(w.c || '')) ? w.c : PLAYER_COLORS[0];
  const spot = Number.isInteger(w.sp) && w.sp >= 0 && w.sp < SPOTS.length ? w.sp : -1;
  let held = null;
  if (w.h && typeof w.h === 'object') {
    const k = Number.isInteger(w.h.k) && w.h.k >= 0 && w.h.k < ITEM_NAMES.length ? w.h.k : 0;
    const q = clamp(Math.trunc(Number(w.h.q) || 0), 0, 3);
    held = { k, q, pts: Q_POINTS[q] };
  }
  let pose = clamp(Math.trunc(Number(w.po) || 0), 0, 6);
  if (spot >= 0) pose = validPose(pose, SPOTS[spot].lie);
  return {
    nid, peerId: null, name: cleanName(w.nm) || 'Guest', color,
    score: clamp(Math.round(Number(w.sc) || 0), 0, 999999), held,
    x: clampNum(Number(w.x), -60, 60, 0), z: clampNum(Number(w.z), -60, 60, 24),
    yaw: clampNum(Number(w.y), -1e4, 1e4, 0), pose, spot,
    emote: clamp(Math.trunc(Number(w.em) || 0), 0, DANCES.length),
    balloon: Number.isInteger(w.bl) ? clamp(w.bl, -1, 7) : -1,
    sidHash: typeof w.sh === 'string' ? w.sh.slice(0, 16) : '',
    spk: false, voiceOn: false, lastEat: null, chatTimes: [],
    // interpolation buffer for remote motion
    buf: [], lastSnapAt: 0,
  };
}

// ---------------------------------------------------------------------------
// World bounds — used by the host to validate every reported position
// ---------------------------------------------------------------------------
function clampToWorld(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return [0, 24];
  // Lake: push out of the water
  const lx = x - LAKE.x, lz = z - LAKE.z;
  const ld = Math.hypot(lx, lz);
  if (ld < LAKE.r + 0.2) {
    const k = (LAKE.r + 0.2) / (ld || 1);
    x = LAKE.x + lx * k;
    z = LAKE.z + lz * k;
  }
  // Party grounds
  const bx = x - BOUNDARY.x;
  const bz = z - BOUNDARY.z;
  const d = Math.hypot(bx, bz);
  if (d > BOUNDARY.r) {
    x = BOUNDARY.x + (bx / d) * BOUNDARY.r;
    z = BOUNDARY.z + (bz / d) * BOUNDARY.r;
  }
  return [x, z];
}
const clampToBoundary = clampToWorld;

// ---------------------------------------------------------------------------
// Chat helpers
// ---------------------------------------------------------------------------
function addSystemLine(text, cls = '') {
  const div = document.createElement('div');
  div.className = 'chat-line sys' + (cls ? ' ' + cls : '');
  div.textContent = text;
  UI.chatLog.appendChild(div);
  trimChatLog();
  if (state.role === 'host') bcast({ t: 'sys', text, cls });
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
// Occupancy + spot helpers (shared)
// ---------------------------------------------------------------------------
function freeSpot(p) {
  if (p.spot >= 0 && state.spotOcc[p.spot] === p.nid) state.spotOcc[p.spot] = null;
  p.spot = -1;
}
function occupySpot(p, spotId, sleeping) {
  const s = SPOTS[spotId];
  if (p.spot >= 0 && p.spot !== spotId && state.spotOcc[p.spot] === p.nid) state.spotOcc[p.spot] = null;
  state.spotOcc[spotId] = p.nid;
  p.spot = spotId;
  p.sleeping = !!sleeping;
  p.pose = s.lie ? (sleeping ? POSE.SLEEP : POSE.LIE) : POSE.SIT;
  p.x = s.x;
  p.z = s.z;
  p.yaw = s.yaw;
}
function poseForSpot(p) {
  if (p.spot < 0) return p.pose;
  const s = SPOTS[p.spot];
  return s.lie ? (p.sleeping ? POSE.SLEEP : POSE.LIE) : POSE.SIT;
}
function localPoseCode() {
  if (local.seat >= 0) {
    const s = SPOTS[local.seat];
    return s.lie ? (local.sleeping ? POSE.SLEEP : POSE.LIE) : POSE.SIT;
  }
  if (local.y > 0.04) return POSE.JUMP;
  if (local.sprint && local.moving) return POSE.RUN;
  return local.moving ? POSE.WALK : POSE.IDLE;
}

// ---------------------------------------------------------------------------
// Shared event reactions — used by the host for its own broadcasts and by
// clients when they receive the matching event.
// ---------------------------------------------------------------------------
function applyActEvent(msg) {
  const p = state.players.get(msg.n);
  if (!p) return;
  const isMe = p.nid === state.myNid;
  const ch = chars.get(p.nid);
  const a = msg.a;
  if (a === 'sit' || a === 'lie' || a === 'sleep') {
    const s = Number(msg.s);
    if (a !== 'sleep') {
      if (!Number.isInteger(s) || s < 0 || s >= SPOTS.length) return;
      occupySpot(p, s, a === 'sleep');
    } else {
      if (p.spot < 0 || !SPOTS[p.spot].lie) return;
      p.sleeping = true;
      p.pose = POSE.SLEEP;
    }
    if (ch) ch.snap = true;
    if (isMe) {
      local.seat = p.spot;
      local.sleeping = !!p.sleeping;
      local.pose = p.pose;
      local.x = p.x; local.z = p.z; local.yaw = p.yaw;
      local.pitch = clamp(local.pitch, SPOTS[p.spot].lie ? -1.1 : -0.5, 0.4);
      local.standPending = false;
      local.moveBlend = 0;
      local.y = 0; local.vy = 0;
      clearMovementKeys();
      if (a === 'sleep') { playSfx('ui'); showToast(`Sleeping in the ${SPOTS[p.spot].name.toLowerCase()} — press Space to wake up`, 2600); }
    }
    if (p.nid !== state.myNid && a === 'sleep') showBubble(p.nid, 'Zzz… 💤', 6000);
  } else if (a === 'stand' || a === 'wake') {
    const spot = p.spot;
    const s = spot >= 0 ? SPOTS[spot] : null;
    freeSpot(p);
    p.sleeping = false;
    p.pose = POSE.IDLE;
    const nx = Number.isFinite(msg.x) ? msg.x : (s ? s.x + s.ox * s.stand : p.x);
    const nz = Number.isFinite(msg.z) ? msg.z : (s ? s.z + s.oz * s.stand : p.z);
    p.x = nx;
    p.z = nz;
    if (ch) ch.snap = true;
    if (isMe) {
      local.seat = -1;
      local.sleeping = false;
      local.pose = POSE.IDLE;
      local.x = nx;
      local.z = nz;
      local.standPending = false;
      local.pitch = clamp(local.pitch, -1.1, 1.05);
    }
  } else if (a === 'emote') {
    // one-shot act: wave, cheer, highfive, handshake, hug, jump, flip, pop
    const e = String(msg.e || '');
    if (!ACTS.includes(e)) return;
    if (ch) playAct(p.nid, e, msg.d || 900);
    if (isMe && msg.d) local.actUntil = performance.now() + msg.d;
  } else if (a === 'dance') {
    const e = clamp(Math.trunc(Number(msg.e) || 0), 0, DANCES.length);
    p.emote = e;
    if (isMe) local.dance = e;
    if (e && p.nid !== state.myNid) showBubble(p.nid, pickOne(['💃', '🕺', '✨', '🎵']), 1500);
  } else if (a === 'balloon') {
    p.balloon = clamp(Math.trunc(Number(msg.c) || 0), 0, 7);
    if (isMe) local.balloon = p.balloon;
  } else if (a === 'release') {
    p.balloon = -1;
    if (isMe) local.balloon = -1;
    if (ch) spawnBalloonRelease(p.x, 1.8, p.z, clamp(Math.trunc(Number(msg.c) || 0), 0, 7));
  } else if (a === 'pop') {
    if (ch || isMe) spawnConfetti(p.x, 1.5, p.z, 46, isMe ? 1 : 0.8);
    playSfx('pop');
  }
}

function applyGrillState(msg) {
  const gi = Number(msg.g);
  if (!Number.isInteger(gi) || !state.grills[gi]) return;
  const gr = state.grills[gi];
  gr.on = !!msg.on;
  if (Array.isArray(msg.d)) {
    gr.slots = msg.d.map((it) => (Array.isArray(it) && Number.isInteger(it[0]) ? { o: it[0], k: clamp(it[1], 0, 3), lvl: clamp(it[2], 0, 3), cook: Number(it[3]) || 0, fl: clamp(it[4] || 0, 0, 9) } : null));
    while (gr.slots.length < NUM_SLOTS) gr.slots.push(null);
  }
  const ev = msg.ev;
  if (!ev || typeof ev !== 'object') return;
  const isMe = ev.n === state.myNid;
  if (ev.a === 'place') {
    const p = state.players.get(ev.n);
    if (p) p.held = null;
    if (isMe) local.heldDirty = true;
    playAct(ev.n, 'place', 680);
    if (isMe) { playSfx('place'); showToast('On the grill! Watch it closely.', 1600); }
  } else if (ev.a === 'pick') {
    const p = state.players.get(ev.n);
    const q = clamp(Math.trunc(Number(ev.q) || 0), 0, 3);
    const k = clamp(Math.trunc(Number(ev.k) || 0), 0, 3);
    if (p) p.held = { k, q, pts: Q_POINTS[q] };
    if (isMe) local.heldDirty = true;
    playAct(ev.n, 'pick', 620);
    if (isMe) {
      playSfx('pick');
      showToast(`Picked up a ${Q_LABELS[q]} ${ITEM_NAMES[k]}. Press E to eat, or offer it to a friend!`, 2400);
    }
  } else if (ev.a === 'flip') {
    const p = state.players.get(ev.n);
    playAct(ev.n, 'flip', 520);
    playSfx('pick');
    if (p) showBubble(p.nid, msg.ev.bonus ? 'Perfect flip! +1 🔥' : 'Flipped! 🍳', 1800);
    if (isMe) showToast(msg.ev.bonus ? 'Perfect flip! +1 bonus' : 'Flipped', 1600);
  } else if (ev.a === 'clean') {
    addSystemLine('The grill scraped off a burnt piece.', 'warn');
  } else if (ev.a === 'grill') {
    addSystemLine(`${ev.on ? '🔥 The' : '💨 The'} ${GRILLS[gi].name} ${ev.on ? 'is lit' : 'has been put out'}.`, ev.on ? 'good' : '');
    if (isMe) playSfx('ui');
  }
}

function applyGrillLevelEvent(msg) {
  const lvl = Number(msg.lvl) | 0;
  const gi = Number(msg.g) | 0;
  const i = Number(msg.i) | 0;
  const owner = state.players.get(msg.o);
  const slot = state.grills[gi] && state.grills[gi].slots[i];
  const k = slot ? slot.k : 0;
  const item = ITEM_NAMES[k];
  const isMe = msg.o === state.myNid;
  if (lvl === 2) {
    if (owner) showBubble(owner.nid, `Ready! Golden ${item}! 🔥`, 3300);
    addSystemLine(`${owner ? owner.name : 'Someone'}'s ${item} is perfectly golden — grab it!`, 'good');
    if (isMe) { playSfx('ready'); showToast(`Your ${item} is ready! Take it off the grill before it burns.`, 3200); }
  } else if (lvl === 3) {
    if (owner) showBubble(owner.nid, 'Oh no, burnt! 💀', 3300);
    addSystemLine(`${owner ? owner.name : 'Someone'}'s ${item} is burnt to a crisp.`, 'warn');
    if (isMe) { playSfx('bad'); showToast(`Your ${item} is burning!`, 2800); }
  }
}

function applyPlateState(msg) {
  if (Array.isArray(msg.d)) {
    state.plates = msg.d.map((it) => (Array.isArray(it) ? { k: clamp(it[0], 0, 3), q: clamp(it[1], 0, 3), by: Number(it[2]) || 0 } : null));
    while (state.plates.length < NUM_PLATES) state.plates.push(null);
  }
  const ev = msg.ev;
  if (!ev) return;
  const p = state.players.get(ev.n);
  const isMe = ev.n === state.myNid;
  if (ev.a === 'serve') {
    if (p) p.held = null;
    if (isMe) { local.heldDirty = true; playSfx('place'); showToast('Served! Anyone can take a plate from the table.', 2200); }
    playAct(ev.n, 'place', 600);
  } else if (ev.a === 'take') {
    if (p) p.held = { k: ev.k, q: ev.q, pts: Q_POINTS[ev.q] };
    if (isMe) { local.heldDirty = true; playSfx('pick'); showToast(`Took a ${Q_LABELS[ev.q]} ${ITEM_NAMES[ev.k]} — enjoy!`, 2200); }
    playAct(ev.n, 'pick', 600);
  }
}

function applyEatEvent(msg) {
  const p = state.players.get(msg.n);
  if (!p) return;
  const q = clamp(Math.trunc(Number(msg.q) || 0), 0, 3);
  const k = clamp(Math.trunc(Number(msg.k) || 0), 0, 3);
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
    local.heldDirty = true;
    local.eatViewItem = { k, q };
    local.eatViewUntil = performance.now() + 780;
  }
  showBubble(p.nid, bubble, 3500);
  if (state.role === 'host') hostActivityEvent('eat', p);
  updateScoreboard();
}

// Food hand-off: offer → accept (direct) or via the serving table
function applyOfferEvent(msg) {
  const isTarget = msg.to === state.myNid;
  const from = state.players.get(msg.from);
  if (msg.a === 'new' && isTarget && from) {
    local.invite = { kind: 'food', from: msg.from, k: msg.k, q: msg.q, pts: msg.pts };
    local.inviteAt = performance.now();
    showInviteBar(`${from.name} offers you a ${Q_LABELS[msg.q]} ${ITEM_NAMES[msg.k]} (+${msg.pts})`);
    playSfx('ui');
  } else if (msg.a === 'done' && isTarget && local.invite && local.invite.kind === 'food' && local.invite.from === msg.from) {
    local.invite = null;
    hideInviteBar();
    if (msg.ok) showToast('Bon appétit! 🍽️', 1500);
  } else if (msg.a === 'accepted' && msg.from === state.myNid) {
    showToast('They accepted — food passed over! 🍽️', 1800);
  } else if (msg.a === 'sent' && msg.from === state.myNid) {
    showToast(`Offered to ${(state.players.get(msg.to) || {}).name || 'them'} — waiting…`, 1600);
  } else if (msg.a === 'declined' && msg.to === state.myNid && from) {
    showToast(`${from.name} passed on the food.`, 1800);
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
  // Everyone cheers
  for (const nid of state.players.keys()) {
    if (nid !== state.myNid) playAct(nid, 'cheer2', 2600);
  }
  local.actUntil = performance.now() + 2600;
  spawnConfetti(local.x, 2.2, local.z, 120, 1.4);
}

let lastFireworkSfxAt = 0;
function applyFireworksEvent(msg) {
  // `d` = ascent time in ms: a rocket climbs from the launcher, then bursts.
  spawnFireworkRocket(msg);
  const now = performance.now();
  const delay = Number(msg.d) || 0;
  if (delay > 0) setTimeout(() => playSfx('launch'), 10);
  setTimeout(() => {
    const n2 = performance.now();
    if (n2 - lastFireworkSfxAt > 150) { lastFireworkSfxAt = n2; playSfx('firework'); }
  }, delay);
}

function applyWishEvent(msg) {
  const w = msg.w;
  if (!w || typeof w !== 'object') return;
  const existing = state.wishes.find((x) => x.id === w.id);
  if (existing) Object.assign(existing, w);
  else state.wishes.push(w);
  if (state.wishes.length > 24) state.wishes.shift();
  if (msg.announce) addSystemLine(`🌠 ${w.nm} wished: “${w.text}”`, 'good');
  renderWishList();
}

function applySysEvent(msg) {
  const text = cleanText(msg.text, 200, '');
  if (!text) return;
  const div = document.createElement('div');
  div.className = 'chat-line sys' + (msg.cls ? ' ' + cleanText(msg.cls, 12, '') : '');
  div.textContent = text;
  UI.chatLog.appendChild(div);
  trimChatLog();
}

// ---------------------------------------------------------------------------
// HOST — room lifecycle, authoritative game state, snapshots, fireworks
// ---------------------------------------------------------------------------
function hostRuntimeError(err) {
  const type = err && err.type;
  console.warn('[host] peer error:', type, err && err.message);
  netLog('host-peer', type || 'error');
  if (type === 'network' || type === 'server-error' || type === 'socket-error') {
    const now = performance.now();
    if (!hostRuntimeError.lastToast || now - hostRuntimeError.lastToast > 12000) {
      hostRuntimeError.lastToast = now;
      showToast('Matchmaking hiccup — existing guests stay connected. Retrying…', 3000);
    }
  }
}

function makeHostPlayer(nid, name, color, peerId, conn, isHost, sid) {
  const sp = spawnForNid(nid);
  return {
    nid, sid: sid || '', peerId, conn, isHost: !!isHost, name, color, score: 0, held: null,
    x: sp.x, z: sp.z, yaw: sp.yaw, pose: 0, spot: -1, sleeping: false, emote: 0, balloon: -1,
    spk: false, voiceOn: false, chatTimes: [], lastEat: null, joinedAt: Date.now(), _lastSeen: Date.now(),
    canMove: true,
  };
}

async function startHosting(name, voiceWanted, opts = {}) {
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

  const capacity = clamp(Math.trunc(opts.capacity) || MAX_PLAYERS, 2, HARD_MAX_PLAYERS);
  const inherit = opts.inherit || null;
  let peer = null;
  let code = inherit ? inherit.code : '';
  let lastErr = null;
  // Register the room id. When taking over a room the old host's id may still
  // be registered for a moment, so keep retrying for a while.
  const attempts = inherit ? 14 : 5;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (!code) code = randomRoomCode();
    try {
      peer = await openPeer(roomPeerId(code), hostRuntimeError);
      break;
    } catch (err) {
      lastErr = err;
      if (err && err.type === 'unavailable-id') {
        if (inherit) { await new Promise((r) => setTimeout(r, 2500)); continue; }
        code = '';
        continue;
      }
      throw err;
    }
  }
  if (!peer) throw lastErr || { type: 'unavailable-id' };
  if (state.mode !== 'menu') { try { peer.destroy(); } catch (err) { /* ignore */ } return; }

  state.mode = 'playing';
  state.role = 'host';
  state.transport = 'p2p';
  state.peer = peer;
  state.conn = null;
  state.connecting = false;
  state.code = code;
  state.hostId = peer.id;
  state.capacity = inherit ? clamp(inherit.capacity || MAX_PLAYERS, 2, HARD_MAX_PLAYERS) : capacity;
  state.isPublic = inherit ? !!inherit.isPublic : !!opts.isPublic;
  state.bestRtt = Infinity;
  state.rtt = 0;
  resetSharedState();
  state.mySid = state.mySid || getSessionSid();
  state.jukebox = inherit && inherit.jb ? jukeboxDecodeState(inherit.jb) : jukeboxInitialState();
  state.showActive = false;
  state.showUntilLocal = 0;
  state.joinedAt = Date.now();
  state.lastSnapshotAt = 0;
  state.targetMidnight = inherit && inherit.target ? inherit.target : nextServerMidnight(Date.now());

  let me;
  if (inherit) {
    // Taking over a room: rebuild everyone from the inherited roster. Players
    // who are not yet connected become ghosts so they can reclaim their identity.
    state.nextNid = 2;
    for (const w of inherit.players) {
      const p = makeHostPlayer(w.n, w.nm, w.c, null, null, false, w.sid || '');
      p.score = w.sc; p.yaw = w.y; p.spot = -1;
      p.x = w.x; p.z = w.z;
      // Seated players come back standing beside their seat (their ghost
      // remembers the spot so the welcome puts them next to it).
      if (Number.isInteger(w.sp) && w.sp >= 0 && w.sp < SPOTS.length) {
        const s = SPOTS[w.sp];
        p.x = round2(s.x + s.ox * s.stand); p.z = round2(s.z + s.oz * s.stand); p.yaw = s.yaw;
      }
      state.nextNid = Math.max(state.nextNid, w.n + 1);
      if (w.n === state.myNid) {
        me = p; p.isHost = true; p.peerId = peer.id;
      } else {
        // Ghosts are keyed by the hash of their session token (never the token).
        const gh = {
          nid: p.n, sid: p.sid || '', sh: w.sh || '', name: p.name, color: p.color, score: p.score, held: w.h, spot: Number.isInteger(w.sp) ? w.sp : -1, emote: 0, balloon: -1, at: Date.now(),
        };
        const key = w.sh || 'pending:' + p.n;
        state.ghosts.set(key, gh);
        if (!w.sh && p.sid) {
          sidHash(p.sid).then((h) => { if (state.ghosts.get(key) === gh) { gh.sh = h; state.ghosts.delete(key); state.ghosts.set(h, gh); } }).catch(() => {});
        }
      }
    }
    if (!me) me = makeHostPlayer(state.myNid, name, PLAYER_COLORS[0], peer.id, null, true, state.mySid);
    state.players.set(me.nid, me);
    me.sidHash = await sidHash(state.mySid);
    // Inherited ghosts (players a previous host already lost) keep their identity too.
    if (Array.isArray(inherit.ghosts)) {
      for (const gh of inherit.ghosts) {
        if (gh.sh && !state.ghosts.has(gh.sh) && !state.players.has(gh.nid)) {
          state.ghosts.set(gh.sh, { nid: gh.nid, sid: '', sh: gh.sh, name: cleanName(gh.nm) || 'Guest', color: PLAYER_COLORS[gh.nid % PLAYER_COLORS.length], score: gh.sc || 0, held: Array.isArray(gh.held) ? { k: gh.held[0], q: gh.held[1], pts: gh.held[2] } : null, spot: -1, emote: 0, balloon: -1, at: Date.now() });
          state.nextNid = Math.max(state.nextNid, gh.nid + 1);
        }
      }
    }
    if (inherit.grills) state.grills = jukeboxSafeDecode(inherit.grills, decodeGrillsWire, makeGrillState());
    if (Array.isArray(inherit.plates)) state.plates = inherit.plates.map((it) => it || null);
    if (Array.isArray(inherit.wishes)) state.wishes = inherit.wishes.slice(-24);
    if (inherit.act) state.activity = activityDecodeState(inherit.act);
  } else {
    state.myNid = 1;
    state.hostNid = 1;
    state.nextNid = 2;
    state.clockOffset = 0;
    me = makeHostPlayer(1, name, PLAYER_COLORS[0], peer.id, null, true, state.mySid);
    state.players.set(1, me);
  }
  state.hostNid = state.myNid;
  me.spot = -1; me.pose = POSE.IDLE; me.held = me.held || null;
  local.x = me.x; local.z = me.z; local.yaw = me.yaw; local.camYaw = me.yaw; local.pitch = -0.03; local.y = 0; local.vy = 0;
  local.seat = -1; local.sleeping = false; local.pose = POSE.IDLE; local.moving = false; local.sprint = false; local.moveBlend = 0; local.dance = 0; local.balloon = me.balloon;
  local.standPending = false; local.speaking = false; local.eatViewUntil = 0; local.heldDirty = true;
  local.target = null; local.promptKey = ''; local.invite = null;
  clearMovementKeys();
  for (const nid of Array.from(chars.keys())) removeCharacter(nid);
  syncCharacters();

  peer.on('connection', (conn) => { hostOnConnection(conn); });
  peer.on('call', (call) => { handleHostVoiceCall(call); });

  // Relay fallback: also listen on public MQTT brokers so guests on strict
  // networks (symmetric NAT / CGNAT / UDP blocked) can still join.
  relayHostStart(code);

  updateVoiceHud();
  enterGameUI();
  updateScoreboard();
  addSystemLine(inherit ? `You are now the host of room ${code}.` : `Your party is ready — share code ${code}!`, 'good');

  // Host's own microphone (if allowed). The mixer works even without it.
  micPromise.then((stream) => {
    if (!stream) { updateVoiceHud(); return; }
    if (state.mode !== 'playing' || state.role !== 'host' || !voice.monitorHost) return;
    attachHostMic(stream);
  });

  startNetworkTimers();
}

// ---------------------------------------------------------------------------
// Timers — driven from a Web Worker so a host who switches tabs keeps the
// room running at full rate (browsers throttle window timers in background
// tabs, but not timers inside a dedicated worker).
// ---------------------------------------------------------------------------
let netWorker = null;
function startNetworkTimers() {
  stopRoomTimers();
  let n = 0;
  const tick = () => {
    if (state.mode !== 'playing') return;
    n++;
    if (state.role === 'host') {
      if (n % 3 === 0) hostLogicTick();
      if (n % 2 === 0) hostBroadcastSnapshot();
    } else {
      if (n % 2 === 0) clientSendMovement();
      if (n % 15 === 0) clientPing();
    }
  };
  try {
    const src = `let id=null;onmessage=function(e){if(e.data==='start'){id=setInterval(function(){postMessage(0)},33)}else{clearInterval(id)}};`;
    netWorker = new Worker(URL.createObjectURL(new Blob([src], { type: 'application/javascript' })));
    netWorker.onmessage = tick;
    netWorker.onerror = () => { netWorker = null; state.snapTimer = setInterval(tick, 33); };
    netWorker.postMessage('start');
    netLog('timer', 'worker ticker started');
  } catch (err) {
    netWorker = null;
    state.snapTimer = setInterval(tick, 33);
  }
}

function hostOnConnection(conn) {
  const ctx = { welcomed: false, nid: 0, done: false };
  conn._ctx = ctx;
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
    if (ctx.nid) {
      const p = state.players.get(ctx.nid);
      // A restored session may already own this nid with a newer conn — then
      // this stale close must not remove the live player.
      if (p && p.conn === conn) hostRemovePlayer(ctx.nid, ctx.voluntary ? 'left' : 'dropped');
    }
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
    if (msg.t !== 'hello' || ctx.helloBusy) return;
    ctx.helloBusy = true;
    hostHello(conn, ctx, msg).catch((err) => {
      console.warn('[host] hello failed:', err);
      ctx.helloBusy = false;
      try { conn.close(); } catch (e) { /* ignore */ }
    });
    return;
  }
  if (ctx.done) return;
  state.stats.recv++;
  state.stats.recvBytes += 40;
  hostHandleGuestMessage(ctx.nid, msg);
}

// Handshake: validate protocol + capacity, then either restore a dropped
// player (matched by the hash of their session token) or create a new one.
async function hostHello(conn, ctx, msg) {
  if (ctx.done || state.mode !== 'playing') { try { conn.close(); } catch (err) { /* ignore */ } return; }
  if (Number(msg.v) !== PROTOCOL) {
    sendTo(conn, { t: 'rejected', reason: 'version' });
    ctx.done = true;
    setTimeout(() => { try { conn.close(); } catch (err) { /* ignore */ } }, 600);
    return;
  }
  const sid = typeof msg.sid === 'string' && /^[0-9a-zA-Z]{8,24}$/.test(msg.sid) ? msg.sid : '';
  const sh = sid ? await sidHash(sid) : '';
  const ghost = sh ? state.ghosts.get(sh) : null;
  if (!ghost && state.players.size >= state.capacity) {
    sendTo(conn, { t: 'full', max: state.capacity });
    ctx.done = true;
    setTimeout(() => { try { conn.close(); } catch (err) { /* ignore */ } }, 600);
    return;
  }
  let name = cleanName(msg.name) || 'Guest';
  let nid;
  let restored = false;
  if (ghost) {
    nid = ghost.nid;
    name = ghost.name;
    state.ghosts.delete(sh);
    restored = true;
    // If the old connection is somehow still open, retire it first.
    const old = state.players.get(nid);
    if (old) {
      if (old.conn && old.conn !== conn) { try { old.conn.close(); } catch (err) { /* ignore */ } }
      state.players.delete(nid);
      removeCharacter(nid);
    }
  } else {
    name = uniqueHostName(name);
    nid = state.nextNid++;
  }
  const color = restored ? ghost.color : pickFreeColor();
  const p = makeHostPlayer(nid, name, color, conn.peer, conn, false, sid);
  p.sidHash = sh;
  if (restored) {
    p.score = ghost.score;
    p.held = ghost.held || null;
    const near = ghost.spot != null && ghost.spot >= 0 ? SPOTS[ghost.spot] : null;
    if (near) { p.x = round2(near.x + near.ox * near.stand); p.z = round2(near.z + near.oz * near.stand); p.yaw = near.yaw; }
  }
  ctx.welcomed = true;
  ctx.nid = nid;
  state.players.set(nid, p);
  addCharacterFor(nid);
  const welcome = {
    t: 'welcome', v: PROTOCOL, you: nid, sid, restored, now: Date.now(), target: state.targetMidnight,
    max: state.capacity, pub: state.isPublic ? 1 : 0, host: state.myNid,
    players: Array.from(state.players.values(), serializeWirePlayer),
    grills: encodeGrillsWire(), occ: state.spotOcc.slice(), plates: encodePlatesWire(),
    jb: jukeboxEncodeState(), act: activityEncodeState(), wishes: state.wishes.slice(),
    q: state.outSeq,
  };
  sendTo(conn, welcome);
  netLog('host', `${restored ? 'restored' : 'welcomed'} ${name} (#${nid}${conn._isRelayConn ? ', relay' : ''})`);
  const joinMsg = { t: 'join', p: serializeWirePlayer(p), r: restored ? 1 : 0 };
  for (const other of state.players.values()) {
    if (other.nid !== nid && other.conn) sendTo(other.conn, joinMsg, true);
  }
  addSystemLine(restored ? `${name} is back!` : `${name} joined the party.`, restored ? 'good' : '');
  playSfx('join');
  updateScoreboard();
  if (state.activity) hostActivityEvent('join', p);
}

function hostHandleGuestMessage(nid, msg) {
  const p = state.players.get(nid);
  if (!p) return;
  p._lastSeen = Date.now();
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
      hostHandleFireworksRequest(nid, msg);
      break;
    case 'jb':
      hostHandleJukeboxAction(nid, msg);
      break;
    case 'game':
      hostActivityMessage(nid, msg);
      break;
    case 'soc':
      hostHandleSocial(nid, msg);
      break;
    case 'wish':
      hostHandleWish(nid, msg);
      break;
    case 'bye':
      if (p.conn && p.conn._ctx) p.conn._ctx.voluntary = true;
      hostRemovePlayer(nid, 'left');
      try { p.conn.close(); } catch (err) { /* ignore */ }
      break;
    default:
      break;
  }
}

// Token-bucket speed check: normal packets pass untouched; short bursts are
// absorbed by the credit; sustained super-human speed is clamped server-side.
function hostApplyMove(p, d) {
  if (!Array.isArray(d) || d.length < 4) return;
  const x = Number(d[0]), z = Number(d[1]), yaw = Number(d[2]), pose = Number(d[3]);
  if (![x, z, yaw, pose].every(Number.isFinite)) return;
  p.yaw = clampNum(yaw, -1e4, 1e4, 0);
  if (p.spot >= 0) { p.pose = poseForSpot(p); return; }
  if (!p.canMove) return;
  const [cx, cz] = clampToWorld(x, z);
  const now = Date.now();
  const dt = clamp((now - (p._mt || now - NET_DT)) / 1000, 0.02, 1);
  p._mt = now;
  const maxSpeed = pose === POSE.RUN ? SPRINT_SPEED : WALK_SPEED;
  const allow = maxSpeed * dt * 1.35 + 0.05;
  const dx = cx - p.x, dz = cz - p.z;
  const dist = Math.hypot(dx, dz);
  const credit = p._credit == null ? 2.5 : p._credit;
  if (dist > allow + credit && dist > 0.001) {
    const reach = allow + credit;
    p.x += (dx / dist) * reach;
    p.z += (dz / dist) * reach;
    p._credit = 0;
    p._viol = (p._viol || 0) + 1;
    if (p._viol === 20) netLog('host', `speed violations from ${p.name}`);
  } else {
    p.x = cx;
    p.z = cz;
    p._credit = Math.min(2.5, credit + allow - dist);
    p._viol = Math.max(0, (p._viol || 0) - 1);
  }
  p.pose = validPose(pose, false);
}

function bcast(msg) {
  if (state.role !== 'host') return;
  msg.q = ++state.outSeq;
  const size = msg.t ? msg.t.length : 0;
  for (const p of state.players.values()) {
    if (p.conn) sendTo(p.conn, msg);
  }
  void size;
}

// Simple per-player cooldowns for anything that could be spammed.
function rateOk(p, key, ms) {
  const now = Date.now();
  const k = '_rt_' + key;
  if (p[k] && now - p[k] < ms) return false;
  p[k] = now;
  return true;
}

function hostHandleAction(nid, msg) {
  const p = state.players.get(nid);
  if (!p || !msg || typeof msg !== 'object') return;
  if (!rateOk(p, 'act', 120)) return;
  const now = Date.now();
  const a = msg.a;
  if (a === 'sit' || a === 'lie') {
    const s = Number(msg.s);
    if (!Number.isInteger(s) || s < 0 || s >= SPOTS.length) return;
    const spot = SPOTS[s];
    const wantLie = a === 'lie';
    if (wantLie !== spot.lie) return;
    if (p.spot >= 0 || state.spotOcc[s] != null) return;
    if (state.activity && !activityCanUseSpot(nid, s)) return;
    if (dist2D(p.x, p.z, spot.x, spot.z) > 2.8) return;
    occupySpot(p, s, false);
    const ev = { t: 'act', a, n: nid, s };
    bcast(ev);
    applyActEvent(ev);
  } else if (a === 'sleep') {
    if (p.spot < 0 || !SPOTS[p.spot].lie) return;
    p.sleeping = true;
    p.pose = POSE.SLEEP;
    const ev = { t: 'act', a: 'sleep', n: nid };
    bcast(ev);
    applyActEvent(ev);
  } else if (a === 'stand' || a === 'wake') {
    if (p.spot < 0) return;
    const s = p.spot;
    const spot = SPOTS[s];
    freeSpot(p);
    p.sleeping = false;
    p.pose = POSE.IDLE;
    const [nx, nz] = clampToWorld(spot.x + spot.ox * spot.stand, spot.z + spot.oz * spot.stand);
    p.x = nx; p.z = nz;
    const ev = { t: 'act', a: 'stand', n: nid, s, x: round2(nx), z: round2(nz) };
    bcast(ev);
    applyActEvent(ev);
    if (state.activity) hostActivityEvent('stand', p);
  } else if (a === 'place') {
    const gi = Number(msg.g), i = Number(msg.i), k = Number(msg.k);
    if (!Number.isInteger(gi) || !state.grills[gi] || !Number.isInteger(i) || i < 0 || i >= NUM_SLOTS) return;
    if (!Number.isInteger(k) || k < 0 || k >= ITEM_NAMES.length) return;
    if (state.grills[gi].slots[i] || p.spot >= 0 || p.held) return;
    if (dist2D(p.x, p.z, GRILLS[gi].x, GRILLS[gi].z) > 3.4) return;
    state.grills[gi].slots[i] = { o: nid, k, t: now, lvl: 0, cook: 0, fl: 0 };
    const ev = { t: 'grill', g: gi, on: state.grills[gi].on, d: encodeGrillSlots(gi), ev: { a: 'place', n: nid, i, k, tm: now } };
    bcast(ev);
    applyGrillState(ev);
  } else if (a === 'pick') {
    const gi = Number(msg.g), i = Number(msg.i);
    if (!state.grills[gi] || !Number.isInteger(i) || i < 0 || i >= NUM_SLOTS) return;
    const slot = state.grills[gi].slots[i];
    if (!slot || slot.o !== nid || p.spot >= 0 || p.held) return;
    if (dist2D(p.x, p.z, GRILLS[gi].x, GRILLS[gi].z) > 3.4) return;
    const q = slot.lvl;
    state.grills[gi].slots[i] = null;
    p.held = { k: slot.k, q, pts: Q_POINTS[q] + (slot.fl && q === 2 ? 1 : 0), flipped: slot.fl > 0 };
    const ev = { t: 'grill', g: gi, on: state.grills[gi].on, d: encodeGrillSlots(gi), ev: { a: 'pick', n: nid, i, k: slot.k, q } };
    bcast(ev);
    applyGrillState(ev);
  } else if (a === 'flip') {
    const gi = Number(msg.g), i = Number(msg.i);
    if (!state.grills[gi] || !Number.isInteger(i) || i < 0 || i >= NUM_SLOTS) return;
    const slot = state.grills[gi].slots[i];
    if (!slot || slot.o !== nid) return;
    if (dist2D(p.x, p.z, GRILLS[gi].x, GRILLS[gi].z) > 3.4) return;
    const times = cookTimes(slot.k);
    const bonus = slot.fl === 0 && slot.lvl === 1 && slot.cook >= times[0] && slot.cook <= times[1];
    slot.fl = Math.min(9, slot.fl + 1);
    const ev = { t: 'grill', g: gi, on: state.grills[gi].on, d: encodeGrillSlots(gi), ev: { a: 'flip', n: nid, i, bonus: bonus ? 1 : 0 } };
    bcast(ev);
    applyGrillState(ev);
  } else if (a === 'eat') {
    if (!p.held) return;
    const item = p.held;
    p.held = null;
    const pts = item.pts || 0;
    p.score += pts;
    const ev = { t: 'eat', n: nid, k: item.k, q: item.q, pts, score: p.score };
    bcast(ev);
    applyEatEvent(ev);
  } else if (a === 'grill') {
    const gi = Number(msg.g);
    if (!state.grills[gi] || !rateOk(p, 'grill', 3000)) return;
    if (dist2D(p.x, p.z, GRILLS[gi].x, GRILLS[gi].z) > 3.6) return;
    state.grills[gi].on = !!msg.on;
    const ev = { t: 'grill', g: gi, on: state.grills[gi].on, d: encodeGrillSlots(gi), ev: { a: 'grill', n: nid, on: state.grills[gi].on } };
    bcast(ev);
    applyGrillState(ev);
  } else if (a === 'serve') {
    if (!p.held || dist2D(p.x, p.z, SERVE_TABLE.x, SERVE_TABLE.z) > 3.0) return;
    let i = Number(msg.i);
    if (!Number.isInteger(i) || i < 0 || i >= NUM_PLATES || state.plates[i]) i = state.plates.indexOf(null);
    if (i < 0) return;
    state.plates[i] = { k: p.held.k, q: p.held.q, by: nid };
    p.held = null;
    const ev = { t: 'plates', d: encodePlatesWire(), ev: { a: 'serve', n: nid, i } };
    bcast(ev);
    applyPlateState(ev);
  } else if (a === 'take') {
    const i = Number(msg.i);
    if (p.held || !Number.isInteger(i) || !state.plates[i] || dist2D(p.x, p.z, SERVE_TABLE.x, SERVE_TABLE.z) > 3.0) return;
    const it = state.plates[i];
    state.plates[i] = null;
    p.held = { k: it.k, q: it.q, pts: Q_POINTS[it.q] };
    const ev = { t: 'plates', d: encodePlatesWire(), ev: { a: 'take', n: nid, i, k: it.k, q: it.q } };
    bcast(ev);
    applyPlateState(ev);
  } else if (a === 'offer') {
    const to = Number(msg.to);
    const t = state.players.get(to);
    if (!p.held || !t || to === nid || p.spot >= 0 && SPOTS[p.spot].lie) return;
    if (dist2D(p.x, p.z, t.x, t.z) > 4.5) return;
    if (!rateOk(p, 'offer', 4000)) return;
    state.offers = state.offers || new Map();
    state.offers.set(to, { from: nid, k: p.held.k, q: p.held.q, pts: p.held.pts, at: now });
    // Guests get it over the wire; the host's own UI applies it in-process.
    const deliver = (target, ev) => { const pl = state.players.get(target); if (pl && pl.conn) sendTo(pl.conn, ev, true); else if (target === state.myNid) applyOfferEvent(ev); };
    deliver(to, { t: 'offer', a: 'new', from: nid, to, k: p.held.k, q: p.held.q, pts: p.held.pts });
    deliver(nid, { t: 'offer', a: 'sent', from: nid, to });
    netLog('host', `offer ${nid}->${to}`);
  } else if (a === 'accept') {
    const from = Number(msg.from);
    const f = state.players.get(from);
    const off = state.offers && state.offers.get(nid);
    if (!f || !off || off.from !== from || now - off.at > 15000 || !f.held) { if (off) state.offers.delete(nid); return; }
    state.offers.delete(nid);
    if (p.held) return;
    p.held = f.held;
    f.held = null;
    const ev = { t: 'offer', a: 'done', from, to: nid, ok: 1 };
    bcast(ev);
    applyOfferEvent(ev);
    const fe = state.players.get(from);
    const evOk = { t: 'offer', a: 'accepted', from, to: nid };
    if (fe && fe.conn) sendTo(fe.conn, evOk, true);
    if (from === state.myNid) applyOfferEvent(evOk);
    addSystemLine(`${p.name} took a ${Q_LABELS[p.held.q]} ${ITEM_NAMES[p.held.k]} from ${f.name}. 🍽️`, 'good');
  } else if (a === 'emote') {
    if (!rateOk(p, 'emote', 900)) return;
    const e = String(msg.e || '');
    if (!ACTS.includes(e)) return;
    const d = e === 'cheer2' ? 2600 : 900;
    const ev = { t: 'act', a: 'emote', n: nid, e, d };
    bcast(ev);
    applyActEvent(ev);
  } else if (a === 'dance') {
    if (!rateOk(p, 'dance', 700)) return;
    const e = clamp(Math.trunc(Number(msg.e) || 0), 0, DANCES.length);
    const ev = { t: 'act', a: 'dance', n: nid, e };
    bcast(ev);
    applyActEvent(ev);
  } else if (a === 'balloon') {
    if (!rateOk(p, 'balloon', 1500)) return;
    const ev = { t: 'act', a: 'balloon', n: nid, c: clamp(Math.trunc(Number(msg.c) || 0), 0, 7) };
    bcast(ev);
    applyActEvent(ev);
  } else if (a === 'release') {
    if (p.balloon < 0) return;
    const ev = { t: 'act', a: 'release', n: nid, c: p.balloon };
    bcast(ev);
    applyActEvent(ev);
  } else if (a === 'pop') {
    if (!rateOk(p, 'pop', 2500)) return;
    const ev = { t: 'act', a: 'pop', n: nid };
    bcast(ev);
    applyActEvent(ev);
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
    else sendTo(p.conn, { t: 'sys', text: 'Easy there — give the chat a second! 🐢' }, true);
    return;
  }
  p.chatTimes.push(now);
  const ev = { t: 'chat', n: nid, text, q: msg.q ? 1 : 0 };
  bcast(ev);
  applyChatEvent(ev);
}

function hostHandleWish(nid, msg) {
  const p = state.players.get(nid);
  if (!p) return;
  if (!rateOk(p, 'wish', 8000)) { sendTo(p.conn, { t: 'sys', text: 'One wish at a time — wait a moment before posting another.' }, true); return; }
  const text = cleanText(msg.text, 80, '');
  if (!text) return;
  const w = { id: randomHex(6), n: nid, nm: p.name, text, at: Date.now() };
  const ev = { t: 'wish', w, announce: 1 };
  bcast(ev);
  applyWishEvent(ev);
}

// reason: 'left' (said goodbye) | 'dropped' (connection lost) | 'kicked'
function hostRemovePlayer(nid, reason) {
  const p = state.players.get(nid);
  if (!p || p.isHost) return;
  const conn = p.conn;
  p.conn = null;
  const spot = p.spot;
  freeSpot(p);
  if (state.offers) {
    for (const [k, v] of state.offers) if (v.from === nid || k === nid) state.offers.delete(k);
  }
  let slotsChanged = false;
  cleanupHostVoiceClient(nid);
  if (reason === 'dropped') {
    // Keep their identity (and their food on the grill) for the grace period.
    state.ghosts.set(p.sidHash || ('n' + nid), {
      nid, sid: p.sid || '', sh: p.sidHash || '', name: p.name, color: p.color, score: p.score, held: p.held, spot, emote: 0, balloon: -1, at: Date.now(),
    });
    netLog('host', `${p.name} dropped — identity kept ${GHOST_GRACE_MS / 1000}s`);
  } else {
    for (let gi = 0; gi < state.grills.length; gi++) {
      for (let i = 0; i < NUM_SLOTS; i++) {
        if (state.grills[gi].slots[i] && state.grills[gi].slots[i].o === nid) { state.grills[gi].slots[i] = null; slotsChanged = true; }
      }
    }
    for (let i = 0; i < NUM_PLATES; i++) if (state.plates[i] && state.plates[i].by === nid) { /* plates are shared, they stay */ }
  }
  state.players.delete(nid);
  removeCharacter(nid);
  bcast({ t: 'left', n: nid, nm: p.name, tmp: reason === 'dropped' ? 1 : 0 });
  if (slotsChanged) bcast({ t: 'grill', g: 0, on: state.grills[0].on, d: encodeGrillSlots(0), ev: null });
  if (state.activity) hostActivityEvent('left', p);
  addSystemLine(reason === 'dropped' ? `${p.name} lost connection — keeping their spot warm…` : `${p.name} left the party.`, '');
  updateScoreboard();
  if (conn) { try { conn.close(); } catch (err) { /* ignore */ } }
}

function encodeGrillSlots(gi) {
  return state.grills[gi].slots.map((s) => (s ? [s.o, s.k, s.lvl, Math.round((s.cook || 0) * 10), s.fl || 0] : null));
}
function encodeGrillsWire() {
  return state.grills.map((gr) => [gr.on ? 1 : 0, gr.slots.map((s) => (s ? [s.o, s.k, s.lvl, Math.round((s.cook || 0) * 10), s.fl || 0] : null))]);
}
function decodeGrillsWire(d) {
  const out = makeGrillState();
  if (!Array.isArray(d)) return out;
  d.forEach((g, gi) => {
    if (!out[gi] || !Array.isArray(g)) return;
    out[gi].on = g[0] !== 0;
    if (Array.isArray(g[1])) out[gi].slots = g[1].map((it) => (Array.isArray(it) ? { o: it[0], k: clamp(it[1], 0, 3), lvl: clamp(it[2], 0, 3), cook: Number(it[3]) / 10 || 0, fl: clamp(it[4] || 0, 0, 9) } : null));
    while (out[gi].slots.length < NUM_SLOTS) out[gi].slots.push(null);
  });
  return out;
}
function encodePlatesWire() {
  return state.plates.map((it) => (it ? [it.k, it.q, it.by] : null));
}
function jukeboxSafeDecode(v, dec, fallback) { try { return dec(v); } catch (err) { return fallback; } }

// Delta snapshots at 15 Hz: only players whose pose/position changed since
// the last tick are sent (plus a refresh every 2 s), and a full state sync
// goes out every FULL_SYNC_TICKS so late/lossy relays can self-heal.
function hostBroadcastSnapshot() {
  if (state.mode !== 'playing' || state.role !== 'host') return;
  state.tick++;
  hostSyncLocalPlayer();
  const ps = [];
  for (const p of state.players.values()) {
    const x = round2(p.x), z = round2(p.z), yaw = round3(p.yaw), pose = poseForSpot(p);
    const ls = p._ls;
    const changed = !ls || ls.x !== x || ls.z !== z || ls.yaw !== yaw || ls.pose !== pose;
    if (changed || state.tick - ls.tick >= 15) {
      ps.push([p.nid, x, z, yaw, pose]);
      p._ls = { x, z, yaw, pose, tick: state.tick };
    }
  }
  if (ps.length) bcast({ t: 's', p: ps });
  if (state.tick % FULL_SYNC_TICKS === 0) hostBroadcastFull();
}

function hostBroadcastFull() {
  const ps = [];
  const sp = [];
  for (const p of state.players.values()) {
    ps.push([p.nid, round2(p.x), round2(p.z), round3(p.yaw), poseForSpot(p), p.emote || 0, p.score, p.held ? p.held.k : -1, p.held ? p.held.q : -1, p.spot, p.balloon == null ? -1 : p.balloon]);
    if (p.spk) sp.push(p.nid);
  }
  bcast({ t: 'f', p: ps, sp, occ: state.spotOcc.slice(), grills: encodeGrillsWire(), plates: encodePlatesWire() });
}

// Everything a successor host needs to carry on the room.
function hostEncodeFullState() {
  const me = state.players.get(state.myNid);
  return {
    v: PROTOCOL, code: state.code, capacity: state.capacity, isPublic: state.isPublic, target: state.targetMidnight,
    hostName: me ? me.name : '',
    players: Array.from(state.players.values(), (p) => Object.assign(serializeWirePlayer(p), { sid: p.sid || '' })),
    ghosts: Array.from(state.ghosts.values(), (gh) => ({ nid: gh.nid, sh: gh.sh || '', nm: gh.name, c: gh.color, sc: gh.score, held: gh.held ? [gh.held.k, gh.held.q, gh.held.pts] : null })),
    occ: state.spotOcc.slice(), grills: encodeGrillsWire(), plates: encodePlatesWire(),
    jb: jukeboxEncodeState(), act: activityEncodeState(), wishes: state.wishes.slice(),
  };
}

function hostSyncLocalPlayer() {
  const me = state.players.get(state.myNid);
  if (!me) return;
  if (local.seat >= 0) {
    const spot = SPOTS[local.seat];
    me.pose = poseForSpot(me); me.x = spot.x; me.z = spot.z; me.yaw = local.yaw;
  } else {
    me.pose = localPoseCode(); me.x = local.x; me.z = local.z; me.yaw = local.yaw;
  }
  me.emote = local.dance || 0;
  me.balloon = local.balloon == null ? -1 : local.balloon;
}

function hostLogicTick() {
  if (state.mode !== 'playing' || state.role !== 'host') return;
  const now = Date.now();
  hostSyncLocalPlayer();
  relayHostSweep();

  // Cooking only progresses while a grill is lit.
  const dtL = clamp((now - (state._lastLogicAt || now - 100)) / 1000, 0, 1);
  state._lastLogicAt = now;
  for (let gi = 0; gi < state.grills.length; gi++) {
    const gr = state.grills[gi];
    for (let i = 0; i < NUM_SLOTS; i++) {
      const s = gr.slots[i];
      if (!s) continue;
      if (gr.on) s.cook = (s.cook || 0) + dtL;
      const lvl = levelFor(s.cook, s.k);
      if (lvl !== s.lvl) {
        s.lvl = lvl;
        const ev = { t: 'glevel', g: gi, i, lvl, o: s.o };
        bcast(ev);
        applyGrillLevelEvent(ev);
      }
      const times = cookTimes(s.k);
      if (lvl === 3 && s.cook > times[2] + COOK.CLEAN_AFTER) {
        gr.slots[i] = null;
        const ev = { t: 'grill', g: gi, on: gr.on, d: encodeGrillSlots(gi), ev: { a: 'clean', i } };
        bcast(ev);
        applyGrillState(ev);
      }
    }
  }

  // Expire identities of players who never came back
  for (const [sid, gh] of Array.from(state.ghosts)) {
    if (now - gh.at > GHOST_GRACE_MS) {
      state.ghosts.delete(sid);
      let cleared = false;
      for (const gr of state.grills) for (let i = 0; i < NUM_SLOTS; i++) if (gr.slots[i] && gr.slots[i].o === gh.nid) { gr.slots[i] = null; cleared = true; }
      if (cleared) bcast({ t: 'grill', g: 0, on: state.grills[0].on, d: encodeGrillSlots(0), ev: null });
      addSystemLine(`${gh.name} couldn't make it back — their food was cleared.`, '');
      updateScoreboard();
    }
  }

  // Half-open WebRTC channels: no data for 12 s → close them.
  for (const p of state.players.values()) {
    if (p.conn && !p.conn._isRelayConn && p._lastSeen && now - p._lastSeen > 12000) {
      netLog('host', `closing silent channel for ${p.name}`);
      try { p.conn.close(); } catch (err) { /* ignore */ }
      hostRemovePlayer(p.nid, 'dropped');
    }
  }

  // Midnight countdown → fireworks
  if (now >= state.targetMidnight) {
    state.targetMidnight = nextServerMidnight(now + 1500);
    bcast({ t: 'target', at: state.targetMidnight });
    if (state.showUntilLocal < performance.now() + 1500) startFireworksShow(26000);
  }
  hostFireworksTick();
  jukeboxHostTick();
  hostActivityTick();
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
function requestFireworks(opts = {}) {
  if (state.mode !== 'playing') return;
  if (state.role === 'host') {
    if (opts.kind === 'rocket') hostLaunchRocket(state.myNid, opts);
    else triggerHostFireworks();
    return;
  }
  playSfx('ui');
  sendToHost({ t: 'fwreq', kind: opts.kind === 'rocket' ? 'rocket' : 'show', ty: opts.ty | 0, c: opts.c | 0, li: opts.li | 0 });
  showToast(opts.kind === 'rocket' ? 'Whoosh! 🚀' : 'Asked the host to launch fireworks! 🎆', 1600);
}

let fwReqLastAt = -1e12;
let fwReqMsgAt = -1e12;
function hostHandleFireworksRequest(nid, msg) {
  if (state.mode !== 'playing' || state.role !== 'host') return;
  const nowP = performance.now();
  const p = state.players.get(nid);
  const who = p ? p.name : 'Someone';
  if (msg.kind === 'rocket') {
    if (!rateOk(p, 'rocket', 1500)) return;
    hostLaunchRocket(nid, msg);
    return;
  }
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

// One rocket from a launch station on the deck (or from anywhere for shows).
function hostLaunchRocket(nid, msg) {
  const li = clamp(msg.li | 0, 0, LAUNCHERS.length - 1);
  const L = LAUNCHERS[li] || LAUNCHERS[0];
  const ty = [0, 1, 2, 3, 4].includes(msg.ty) ? msg.ty : Math.floor(Math.random() * 5);
  const c = FIREWORKS_COLORS.includes(msg.c) ? msg.c : pickOne(FIREWORKS_COLORS);
  const tx = round2(rndRange(L.x - 7, L.x + 7));
  const tz = round2(rndRange(-40, -28));
  const tyh = round2(rndRange(16, 26));
  const d = Math.round(rndRange(950, 1250));
  const ev = { t: 'fw', x: tx, y: tyh, z: tz, c, s: round2(rndRange(0.9, 1.3)), ty, lx: round2(L.x), lz: round2(L.z), d };
  bcast(ev);
  applyFireworksEvent(ev);
  if (nid !== state.myNid) addSystemLine(`${(state.players.get(nid) || {}).name || 'Someone'} launched a rocket! 🚀`, '');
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
  const z = Math.random() < 0.62 ? rndRange(-38, -26) : rndRange(-44, -20);
  const y = rndRange(15, 26) + (finale ? 2 : 0);
  const ty = Math.floor(Math.random() * 5);
  const c = pickOne(FIREWORKS_COLORS);
  const s = round2((finale ? 1.0 : 0.85) + Math.random() * 0.35);
  const L = pickOne(LAUNCHERS);
  const ev = { t: 'fw', x: round2(x), y: round2(y), z: round2(z), c, s, ty, lx: L.x, lz: L.z, d: Math.round(rndRange(950, 1250)) };
  bcast(ev);
  applyFireworksEvent(ev);
  state.fwNextAt = nowP + (finale ? rndRange(130, 230) : rndRange(280, 560));
}

// ---------------------------------------------------------------------------
// Social invitations: high-five, handshake, hug, rock-paper-scissors
// ---------------------------------------------------------------------------
function hostHandleSocial(nid, msg) {
  const p = state.players.get(nid);
  if (!p) return;
  state.social = state.social || new Map(); // key "a-b" -> invitation
  const kind = String(msg.k || '');
  if (!['highfive', 'handshake', 'hug', 'rps'].includes(kind)) return;
  const isMe = nid === state.myNid;
  // Guests get events over the wire; the host's own UI applies them in-process.
  const emit = (ev) => { bcast(ev); applySocialEvent(ev); };
  const pairKey = (a, b) => Math.min(a, b) + '-' + Math.max(a, b);
  if (msg.a === 'req') {
    const to = Number(msg.to);
    const t = state.players.get(to);
    if (!t || to === nid || !rateOk(p, 'soc', 2500)) return;
    if (dist2D(p.x, p.z, t.x, t.z) > 5) return;
    // One pending invitation per pair
    const key = pairKey(nid, to);
    const old = state.social.get(key);
    if (old && Date.now() - old.at < 12000 && old.state === 'pending') {
      const ev = { t: 'soc', a: 'busy', k: kind, from: nid, to };
      if (p.conn) sendTo(p.conn, ev, true);
      if (isMe) applySocialEvent(ev);
      return;
    }
    state.social.set(key, { kind, from: nid, to, at: Date.now(), state: 'pending', picks: {} });
    emit({ t: 'soc', a: 'req', k: kind, from: nid, to });
    return;
  }
  if (msg.a === 'cancel') {
    // A food offer was passed on by the invited player (no pair key).
    const off = state.offers && state.offers.get(nid);
    if (!off) return;
    state.offers.delete(nid);
    const ev = { t: 'offer', a: 'declined', from: nid, to: off.from };
    const of = state.players.get(off.from);
    if (of && of.conn) sendTo(of.conn, ev, true);
    if (off.from === state.myNid) applyOfferEvent(ev);
    return;
  }
  if (msg.a === 'decline') {
    const inv = state.social.get(pairKey(nid, Number(msg.to)));
    if (!inv || inv.state !== 'pending') return;
    if (nid !== inv.from && nid !== inv.to) return;
    inv.state = 'closed';
    emit({ t: 'soc', a: 'decline', k: inv.kind, from: inv.from, to: inv.to, by: nid });
    state.social.delete(pairKey(nid, Number(msg.to)));
    return;
  }
  if (msg.a === 'accept') {
    const inv = state.social.get(pairKey(nid, Number(msg.from)));
    if (!inv || inv.state !== 'pending' || inv.to !== nid || Date.now() - inv.at > 20000) return;
    inv.state = 'active';
    if (inv.kind === 'rps') {
      inv.deadline = Date.now() + 12000;
      emit({ t: 'soc', a: 'rps', k: 'rps', from: inv.from, to: inv.to, deadline: inv.deadline });
    } else {
      emit({ t: 'soc', a: 'do', k: inv.kind, from: inv.from, to: inv.to });
      state.social.delete(pairKey(nid, Number(msg.from)));
    }
    return;
  }
  if (msg.a === 'pick') {
    // RPS pick: 0 rock, 1 paper, 2 scissors
    const from = Number(msg.from);
    const key = pairKey(nid, from);
    const inv = state.social.get(key);
    if (!inv || inv.state !== 'active' || inv.kind !== 'rps' || (nid !== inv.from && nid !== inv.to)) return;
    if (Date.now() > inv.deadline) { state.social.delete(key); return; }
    const pick = Number(msg.pick);
    if (![0, 1, 2].includes(pick) || inv.picks[nid] != null) return;
    inv.picks[nid] = pick;
    const a = inv.from, b = inv.to;
    if (inv.picks[a] != null && inv.picks[b] != null) {
      const pa = inv.picks[a], pb = inv.picks[b];
      const winner = pa === pb ? 0 : ((pa - pb + 3) % 3 === 1 ? a : b);
      inv.state = 'done';
      emit({ t: 'soc', a: 'rpsres', k: 'rps', from: a, to: b, pa, pb, winner });
      const na = (state.players.get(a) || {}).name, nb = (state.players.get(b) || {}).name;
      addSystemLine(`✊ ${na} vs ${nb}: ${winner ? (state.players.get(winner) || {}).name + ' wins!' : 'draw!'}`, 'good');
      state.social.delete(key);
    }
  }
}

// Host hands the room to the longest-connected guest and leaves.
function hostHandOver() {
  if (state.mode !== 'playing' || state.role !== 'host') return false;
  const guests = Array.from(state.players.values()).filter((p) => !p.isHost && p.conn);
  if (!guests.length) { showToast('Nobody else is here to hand over to.', 2200); return false; }
  guests.sort((a, b) => a.joinedAt - b.joinedAt);
  const succ = guests[0];
  const st = hostEncodeFullState();
  bcast({ t: 'migrate', to: succ.nid, delay: 3500, st });
  netLog('host', `handing over to ${succ.name}`);
  addSystemLine(`${succ.name} is taking over as host — the party goes on!`, 'good');
  state.mode = 'ended';
  releaseVoice();
  stopRoomTimers();
  // Let the migrate message flush, then release the room id.
  setTimeout(() => {
    relayHostStop();
    try { if (state.peer) state.peer.destroy(); } catch (err) { /* ignore */ }
    state.peer = null;
    location.replace(cleanPageUrl());
  }, 700);
  return true;
}
