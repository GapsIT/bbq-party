// ---------------------------------------------------------------------------
// CLIENT — joining a room, receiving host state, sending movement
// ---------------------------------------------------------------------------
let joinCtx = null;

function pendingPlayerName() {
  return cleanName(UI.nameInput.value) || (state.players.get(state.myNid) || {}).name || 'Guest';
}

function sendToHost(msg) {
  const ok = sendTo(state.conn, msg);
  if (!ok && state.mode === 'playing' && state.role === 'client') {
    // The channel is gone — go straight to reconnecting instead of failing silently.
    netLog('client', 'send failed: ' + msg.t);
    onConnectionLost();
  }
  return ok;
}

function setLandingBusy(busy, msg) {
  state.connecting = !!busy;
  UI.hostBtn.disabled = !!busy;
  UI.joinBtn.disabled = !!busy;
  UI.hostBtn.textContent = busy ? '⏳ Connecting…' : '🔥 Host a party';
  UI.joinBtn.textContent = busy ? '⏳ Connecting…' : '🎉 Join';
  if (msg != null) {
    UI.landingMsg.textContent = msg;
    UI.landingMsg.classList.remove('hidden', 'ok');
  }
}

function showLandingMsg(text, ok = false) {
  UI.landingMsg.textContent = text;
  UI.landingMsg.classList.remove('hidden');
  UI.landingMsg.classList.toggle('ok', !!ok);
}

function clearLandingMsg() {
  UI.landingMsg.textContent = '';
  UI.landingMsg.classList.add('hidden');
}

// Join progress shown step by step so nobody stares at a frozen button.
const JOIN_STEPS = ['Contacting matchmaking', 'Opening a direct link', 'Trying the relay', 'Syncing the party'];
function joinStep(ctx, activeIdx, note) {
  if (state.mode === 'reconnecting') {
    UI.reconnectText.textContent = note || UI.reconnectText.textContent;
    return;
  }
  if (!ctx || joinCtx !== ctx) return;
  if (activeIdx < 0) { UI.landingSteps.classList.add('hidden'); return; }
  UI.landingSteps.classList.remove('hidden');
  UI.landingSteps.textContent = '';
  JOIN_STEPS.forEach((label, i) => {
    const div = document.createElement('div');
    div.className = 'step' + (i < activeIdx ? ' done' : i === activeIdx ? ' active' : '');
    div.textContent = i === activeIdx && note ? note : label;
    UI.landingSteps.appendChild(div);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// opts.reconnect: this is a reconnection attempt (no landing UI, no new mic)
// opts.onFail(reason): called instead of showing an error when the attempt fails
async function startJoining(rawCode, voiceWanted, opts = {}) {
  if (state.connecting) return false;
  if (state.mode !== 'menu' && !(opts.reconnect && state.mode === 'reconnecting')) return false;
  const code = normalizeCodeInput(rawCode);
  if (!validRoomCode(code)) {
    showLandingMsg('Enter the 5-character room code from your host (letters and numbers).', false);
    UI.codeInput.focus();
    return false;
  }
  UI.codeInput.value = code;
  state.connecting = true;
  state.mySid = state.mySid || getSessionSid();
  const reconnect = !!opts.reconnect;
  if (!reconnect) {
    setLandingBusy(true, null);
    clearLandingMsg();
    // Voice intent is set before any await, and the mic request is kicked off
    // immediately while still inside the click gesture.
    voice.want = !!voiceWanted;
    voice.monitorHost = false;
    voice.muted = false;
    voice.error = '';
    voice.connected = false;
    voice.available = false;
    if (voiceWanted) ensureClientAudio();
  }
  const micPromise = !reconnect && voiceWanted ? acquireMic() : Promise.resolve(null);

  const ctx = {
    code, peer: null, p2pConn: null, conn: null, link: null, usingRelay: false, reconnect,
    timer: null, done: false, cancel: false, helloSent: false, winner: null, micPromise,
    p2p: 'pending', relay: 'pending', p2pErr: null, relayErr: null, notFound: false,
    relayGo: null, onFail: opts.onFail || null,
  };
  ctx.relayGo = sleep(1300);
  joinCtx = ctx;
  netLog('join', `joining ${code}${reconnect ? ' (reconnect)' : ''}`);
  joinStep(ctx, 0, 'Contacting matchmaking…');

  // ---- Path A: direct WebRTC through the PeerJS cloud -----------------------
  (async () => {
    let peer;
    try {
      peer = await openPeer(null, (err) => clientRuntimeError(err, ctx), 12000);
    } catch (err) {
      ctx.p2p = 'failed';
      ctx.p2pErr = (err && err.type) || 'error';
      netLog('join', 'matchmaking failed: ' + ctx.p2pErr);
      // Signalling is unreachable → the relay is the only way in, start it now.
      ctx.relayGo = Promise.resolve();
      joinEvaluate(ctx);
      return;
    }
    if (ctx.done || ctx.cancel) { try { peer.destroy(); } catch (err) { /* ignore */ } return; }
    ctx.peer = peer;
    joinStep(ctx, 1, 'Opening a direct link…');
    let conn;
    try {
      conn = peer.connect(roomPeerId(code), { reliable: true, metadata: { v: PROTOCOL, bbq: 1 } });
    } catch (err) {
      ctx.p2p = 'failed';
      ctx.p2pErr = 'webrtc-blocked';
      joinEvaluate(ctx);
      return;
    }
    if (!conn) { ctx.p2p = 'failed'; ctx.p2pErr = 'webrtc-blocked'; joinEvaluate(ctx); return; }
    ctx.p2pConn = conn;
    ctx.conn = conn; // the winning path's connection (applyWelcome wires the session to it)
    // Hard cap on the direct handshake; the relay path continues regardless.
    setTimeout(() => { if (!ctx.done && !ctx.cancel && ctx.p2p === 'pending') { ctx.p2p = 'timeout'; ctx.p2pErr = 'timeout'; joinEvaluate(ctx); try { conn.close(); } catch (err) { /* ignore */ } } }, 7000);
    conn.on('open', () => {
      if (ctx.done || ctx.cancel || ctx.winner) return;
      ctx.helloSent = true;
      ctx.p2p = 'hello';
      joinStep(ctx, 3, 'Direct link open — saying hello…');
      sendTo(conn, { t: 'hello', name: pendingPlayerName(), v: PROTOCOL, sid: state.mySid });
      netLog('join', 'p2p open, hello sent');
    });
    conn.on('data', (msg) => onJoinData(ctx, 'p2p', msg));
    conn.on('close', () => { if (ctx.done || ctx.cancel || ctx.winner) return; ctx.p2p = 'closed'; ctx.p2pErr = 'closed'; joinEvaluate(ctx); });
    conn.on('error', (err) => {
      if (ctx.done || ctx.cancel || ctx.winner) return;
      ctx.p2p = 'error';
      ctx.p2pErr = (err && err.type) || 'error';
      netLog('join', 'p2p error: ' + ctx.p2pErr);
      joinEvaluate(ctx);
    });
  })();

  // ---- Path B: relay through public MQTT brokers (starts a moment later) --
  (async () => {
    await ctx.relayGo;
    if (ctx.done || ctx.cancel || ctx.winner) return;
    joinStep(ctx, 2, 'Also trying the relay…');
    const link = await relayGuestProbe(code, 6500);
    if (ctx.done || ctx.cancel || ctx.winner) { if (link) link.close(); return; }
    if (!link) {
      ctx.relay = 'nobeacon';
      ctx.relayErr = 'nobeacon';
      netLog('join', 'relay: no beacon on any broker');
      joinEvaluate(ctx);
      return;
    }
    ctx.link = link;
    const gid = randomHex(10);
    ctx.conn = relayGuestJoin(link, code, gid, (wire) => {
      wire.on('data', (msg) => onJoinData(ctx, 'relay', msg));
      wire.on('close', () => { if (ctx.done || ctx.cancel || ctx.winner) return; ctx.relay = 'closed'; ctx.relayErr = 'closed'; joinEvaluate(ctx); });
    });
    ctx.usingRelay = true;
    ctx.relay = 'hello';
    joinStep(ctx, 3, 'Relay link open — saying hello…');
    netLog('join', 'relay link ready, hello sent');
  })();

  ctx.timer = setTimeout(() => { if (joinCtx === ctx) failJoin('timeout'); }, 24000);
  return true;
}

function onJoinData(ctx, path, msg) {
  if (joinCtx !== ctx || ctx.done || ctx.cancel) return;
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'full') { failJoin('full', msg.max); return; }
  if (msg.t === 'rejected') { failJoin(msg.reason === 'version' ? 'version' : 'rejected'); return; }
  if (msg.t === 'welcome') {
    ctx.winner = path;
    ctx.usingRelay = path === 'relay';
    ctx.done = true;
    clearTimeout(ctx.timer);
    joinCtx = null;
    // Close the losing path.
    if (ctx.usingRelay) { try { if (ctx.p2pConn) ctx.p2pConn.close(); } catch (err) { /* ignore */ } }
    else if (ctx.link) { try { ctx.link.close(); } catch (err) { /* ignore */ } }
    applyWelcome(ctx, msg);
  }
}

// Decide whether a join can still succeed after one of the paths failed.
function joinEvaluate(ctx) {
  if (joinCtx !== ctx || ctx.done || ctx.cancel || ctx.winner) return;
  const p2pDead = ['failed', 'error', 'closed', 'timeout'].includes(ctx.p2p);
  const relayDead = ['nobeacon', 'closed', 'failed'].includes(ctx.relay);
  const p2pGone = ctx.p2pErr === 'peer-unavailable';
  if (p2pDead && relayDead) {
    if (p2pGone && ctx.relay === 'nobeacon') failJoin('notfound');
    else if (ctx.relay === 'nobeacon') failJoin('unreachable');
    else failJoin(ctx.p2p === 'failed' ? 'matchmaking' : 'timeout');
  } else if (p2pDead) {
    // Direct link is out — make sure the relay is running and tell the user.
    ctx.relayGo = Promise.resolve();
    joinStep(ctx, 2, p2pGone ? 'No direct route to the host — trying the relay…' : 'Direct link blocked — trying the relay…');
  } else if (relayDead && ctx.p2p !== 'pending') {
    joinStep(ctx, 3, 'Relay not available — waiting for the direct link…');
  }
}

function failJoin(reason, extra) {
  const ctx = joinCtx;
  // Tear down any half-open join state.
  joinCtx = null;
  if (ctx) {
    ctx.done = true;
    ctx.cancel = true;
    clearTimeout(ctx.timer);
    try { if (ctx.p2pConn) ctx.p2pConn.close(); } catch (err) { /* ignore */ }
    try { if (ctx.conn) ctx.conn.close(false); } catch (err) { /* ignore */ }
    try { if (ctx.link) ctx.link.close(); } catch (err) { /* ignore */ }
    try { if (ctx.peer) ctx.peer.destroy(); } catch (err) { /* ignore */ }
  }
  if (state.peer) { try { state.peer.destroy(); } catch (err) { /* ignore */ } }
  state.peer = null;
  state.conn = null;
  state.connecting = false;
  netLog('join', 'failed: ' + reason);
  if (ctx && ctx.onFail) { ctx.onFail(reason, extra); return; }
  if (state.mode === 'reconnecting') { scheduleReconnect(reason); return; }
  if (state.mode === 'playing') return;
  if (!ctx || !ctx.reconnect) releaseVoice();
  setLandingBusy(false);
  joinStep(null, -1);
  let text;
  if (reason === 'full') text = `This party is full (${extra || MAX_PLAYERS} players max). Ask the host to start a second room.`;
  else if (reason === 'notfound') text = 'Room not found. Double-check the code — and make sure the host still has the game open.';
  else if (reason === 'timeout') text = 'The host did not answer in time. Check the room code — and make sure the host still has the game open.';
  else if (reason === 'matchmaking') text = 'Could not reach the matchmaking service. Check your internet connection (or try a phone hotspot) and try again.';
  else if (reason === 'unreachable') text = 'Could not reach the party directly or through the relay. Check the room code and your internet connection, then try again.';
  else if (reason === 'version') text = 'The host is running a different version of the game. Ask them to reload the page (or reload yours) and try again.';
  else if (reason === 'closed' || reason === 'conn-error') text = 'The connection dropped while joining. Check your internet connection and try again.';
  else if (reason === 'relay-failed') text = 'Could not reach the party through the relay. Check the room code and your internet connection, then try again.';
  else text = peerErrorMessage({ type: reason }, 'client');
  showLandingMsg(text, false);
}

function clientRuntimeError(err, ctx) {
  const type = err && err.type;
  netLog('client-peer', type || 'error');
  if (state.connecting && ctx && joinCtx === ctx) {
    if (type === 'peer-unavailable') {
      ctx.p2p = 'error';
      ctx.p2pErr = 'peer-unavailable';
      try { if (ctx.p2pConn) ctx.p2pConn.close(); } catch (e) { /* ignore */ }
      joinEvaluate(ctx);
    }
    return;
  }
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
    console.warn('[client] peer warning:', type);
    return;
  }
  if (state.mode === 'playing' && state.role === 'client' && type === 'unavailable-id') {
    addSystemLine('The matchmaking service lost this room id — if nobody can join, the host should reload.', 'warn');
  }
}

// ---------------------------------------------------------------------------
// Session-token hashing: the host never shares raw tokens; clients keep a hash
// per player so a successor host can verify returning players after recovery.
// ---------------------------------------------------------------------------
const sidHashMap = new Map();
async function sidHash(sid) {
  const s = String(sid || '');
  if (sidHashMap.has(s)) return sidHashMap.get(s);
  let out = '';
  try {
    if (window.crypto && crypto.subtle && window.isSecureContext) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cfbbq:' + s));
      out = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
    }
  } catch (err) { out = ''; }
  if (!out) {
    // Non-crypto fallback (file:// pages have no SubtleCrypto): 64-bit FNV mix
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (const ch of 'cfbbq:' + s) {
      h1 ^= ch.charCodeAt(0); h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= ch.charCodeAt(0); h2 = Math.imul(h2, 0x811c9dc5) >>> 0;
    }
    out = 'f' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }
  if (sidHashMap.size > 500) sidHashMap.clear();
  sidHashMap.set(s, out);
  return out;
}

function applyWelcome(ctx, msg) {
  if ((state.mode !== 'menu' && state.mode !== 'reconnecting') || !msg || !Number.isInteger(msg.you)) {
    try { if (ctx.peer) ctx.peer.destroy(); } catch (err) { /* ignore */ }
    return;
  }
  if (Number(msg.v) !== PROTOCOL) {
    try { if (ctx.peer) ctx.peer.destroy(); } catch (err) { /* ignore */ }
    state.peer = null; state.conn = null; state.connecting = false;
    if (state.mode === 'reconnecting') { scheduleReconnect('version'); return; }
    setLandingBusy(false);
    joinStep(null, -1);
    showLandingMsg('The host is running a different version of the game. Ask them to reload the page.', false);
    return;
  }
  // Roster
  const players = new Map();
  const occ = new Array(SPOTS.length).fill(null);
  if (Array.isArray(msg.players)) {
    for (const w of msg.players) {
      const p = wireToClientPlayer(w);
      if (p && !players.has(p.nid)) players.set(p.nid, p);
    }
  }
  if (!players.has(msg.you)) {
    try { ctx.peer.destroy(); } catch (err) { /* ignore */ }
    state.peer = null; state.conn = null; state.connecting = false;
    if (state.mode === 'reconnecting') { scheduleReconnect('welcome'); return; }
    setLandingBusy(false);
    showLandingMsg('The host sent an incomplete welcome. Please try joining again.', false);
    return;
  }
  if (Array.isArray(msg.occ)) {
    for (let i = 0; i < SPOTS.length && i < msg.occ.length; i++) {
      const nid = msg.occ[i];
      if (Number.isInteger(nid) && players.has(nid) && occ[i] == null) {
        occ[i] = nid;
        const p = players.get(nid);
        p.spot = i;
      }
    }
  }
  for (const p of players.values()) {
    if (p.spot >= 0 && occ[p.spot] !== p.nid) { p.spot = -1; p.pose = [POSE.WALK, POSE.RUN, POSE.JUMP].includes(p.pose) ? p.pose : POSE.IDLE; }
    if (p.spot >= 0) {
      const spot = SPOTS[p.spot];
      p.pose = validPose(p.pose, spot.lie);
      p.x = spot.x; p.z = spot.z; p.yaw = spot.yaw;
    }
  }

  const wasReconnect = state.mode === 'reconnecting';
  state.mode = 'playing';
  state.role = 'client';
  state.transport = ctx.usingRelay ? 'relay' : 'p2p';
  state.peer = ctx.peer;
  state.conn = ctx.conn;
  state.code = ctx.code;
  state.hostId = roomPeerId(ctx.code);
  state.myNid = msg.you;
  state.hostNid = Number.isInteger(msg.host) ? msg.host : 1;
  state.capacity = clamp(Math.trunc(msg.max) || MAX_PLAYERS, 2, HARD_MAX_PLAYERS);
  state.isPublic = !!msg.pub;
  state.players = players;
  state.spotOcc = occ;
  state.grills = jukeboxSafeDecode(msg.grills, decodeGrillsWire, makeGrillState());
  state.plates = Array.isArray(msg.plates) ? msg.plates.map((it) => (Array.isArray(it) ? { k: clamp(it[0], 0, 3), q: clamp(it[1], 0, 3), by: Number(it[2]) || 0 } : null)) : new Array(NUM_PLATES).fill(null);
  while (state.plates.length < NUM_PLATES) state.plates.push(null);
  state.jukebox = jukeboxDecodeState(msg.jb);
  state.activity = msg.act ? activityDecodeState(msg.act) : null;
  state.wishes = Array.isArray(msg.wishes) ? msg.wishes.slice(-24) : [];
  state.clockOffset = Number.isFinite(msg.now) ? msg.now - Date.now() : 0;
  state.bestRtt = Infinity;
  state.rtt = 0;
  state.targetMidnight = Number.isFinite(msg.target) ? msg.target : nextServerMidnight(Date.now());
  state.showActive = false;
  state.showUntilLocal = 0;
  state.inSeq = Number(msg.q) || 0;
  state.joinedAt = wasReconnect ? state.joinedAt : Date.now();
  state.localConnectedAt = Date.now();
  state.lastSnapshotAt = Date.now();
  state.connecting = false;
  joinCtx = null;
  state.recovery = buildRecoveryFromState();

  // Local avatar state
  const me = players.get(state.myNid);
  local.x = me.x; local.z = me.z; local.yaw = me.yaw; local.camYaw = me.yaw; local.pitch = -0.03; local.y = 0; local.vy = 0;
  local.seat = me.spot;
  local.sleeping = me.pose === POSE.SLEEP;
  local.dance = me.emote || 0;
  local.balloon = me.balloon;
  if (local.seat >= 0) {
    const spot = SPOTS[local.seat];
    local.pose = validPose(me.pose, spot.lie); local.x = spot.x; local.z = spot.z; local.yaw = spot.yaw; local.camYaw = spot.yaw;
  } else {
    local.pose = POSE.IDLE;
  }
  local.moving = false; local.sprint = false; local.moveBlend = 0; local.standPending = false;
  local.target = null; local.promptKey = ''; local.invite = null; hideInviteBar();
  local.lastBoundaryToast = 0;
  local.eatViewUntil = 0; local.eatViewItem = null; local.heldDirty = true;
  local.speaking = false;
  local.lastSent = null; local.lastSentAt = 0;
  clearMovementKeys();

  for (const nid of Array.from(chars.keys())) removeCharacter(nid);
  syncCharacters();

  // Ongoing host → client messages for the rest of the session.
  const connRef = ctx.conn;
  connRef.on('data', (m) => {
    if (state.conn !== connRef || state.mode !== 'playing') return;
    try { clientOnData(m); } catch (err) { console.warn('[client] bad host message:', err); }
  });
  connRef.on('close', () => {
    if (state.conn === connRef && state.mode === 'playing') onConnectionLost();
  });

  startNetworkTimers();

  enterGameUI();
  updateScoreboard();
  renderWishList();
  updateActivityUI();
  if (wasReconnect) {
    UI.reconnectOverlay.classList.add('hidden');
    UI.landing.classList.add('hidden');
    UI.hud.classList.remove('hidden');
    const sys = msg.restored ? `You're back! Your score and seat were kept.` : `You're back in room ${ctx.code}.`;
    addSystemLine(sys, 'good');
    showToast('Reconnected! 🎉', 2200);
    netLog('client', 'reconnected' + (msg.restored ? ' (restored)' : ''));
  } else {
    joinStep(null, -1);
    setLandingBusy(false);
    addSystemLine(`You joined room ${ctx.code} as ${me.name}.`, 'good');
  }
  if (state.transport === 'relay' && !wasReconnect) {
    addSystemLine('Connected through the relay — voice chat is unavailable on this network, text chat works fine.', 'warn');
  }

  // Clock sync: a few quick pings, then steady background pings.
  clientPing();
  setTimeout(() => { if (state.role === 'client' && state.mode === 'playing') clientPing(); }, 350);
  setTimeout(() => { if (state.role === 'client' && state.mode === 'playing') clientPing(); }, 950);

  // Voice: connect the call once we have both a welcome and a microphone.
  const wireVoice = (stream) => {
    if (!stream) { updateVoiceHud(); return; }
    if (state.transport === 'relay') {
      releaseVoice();
      updateVoiceHud();
      return;
    }
    if (state.mode === 'playing' && state.role === 'client' && state.conn === connRef && voice.want) joinVoiceAsClient(stream);
  };
  if (wasReconnect) { if (voice.micStream && voice.want) wireVoice(voice.micStream); else updateVoiceHud(); }
  else ctx.micPromise.then(wireVoice);
  updateVoiceHud();
}

// Snapshot of everything needed to rebuild the room if the host disappears.
function buildRecoveryFromState() {
  return {
    code: state.code, capacity: state.capacity, isPublic: state.isPublic, target: state.targetMidnight, hostNid: state.hostNid,
    players: Array.from(state.players.values(), (p) => ({ n: p.nid, nm: p.name, c: p.color, sc: p.score, h: p.held, x: round2(p.x), z: round2(p.z), y: round3(p.yaw), sp: p.spot, em: p.emote || 0, bl: p.balloon, sh: p.sidHash || '' })),
    grills: encodeGrillsWire(), plates: encodePlatesWire(), occ: state.spotOcc.slice(),
    jb: jukeboxEncodeState(), act: activityEncodeState(), wishes: state.wishes.slice(),
    at: Date.now(),
  };
}

function clientSendMovement() {
  if (state.mode !== 'playing' || state.role !== 'client') return;
  const now = Date.now();
  if (state.lastSnapshotAt && now - state.lastSnapshotAt > 13000) { onConnectionLost(); return; }
  if (!state.conn || !state.conn.open) return;
  const pose = localPoseCode();
  const cur = { x: round2(local.x), z: round2(local.z), yaw: round3(local.yaw), pose };
  const ls = local.lastSent;
  const changed = !ls || ls.x !== cur.x || ls.z !== cur.z || ls.yaw !== cur.yaw || ls.pose !== cur.pose;
  // Send only when something changed — plus a slow keep-alive so the host knows we are alive.
  if (changed || now - local.lastSentAt > 400) {
    sendToHost({ t: 'p', d: [cur.x, cur.z, cur.yaw, pose] });
    local.lastSent = cur;
    local.lastSentAt = now;
  }
}

function clientPing() {
  if (state.mode !== 'playing' || state.role !== 'client') return;
  if (!state.conn || !state.conn.open) return;
  sendToHost({ t: 'ping', c: Date.now() });
}

function handlePong(msg) {
  if (!Number.isFinite(msg.c) || !Number.isFinite(msg.s)) return;
  const now = Date.now();
  const rtt = now - msg.c;
  if (rtt < 0 || rtt > 6000) return;
  state.rtt = state.rtt ? state.rtt * 0.7 + rtt * 0.3 : rtt;
  const offset = msg.s + rtt / 2 - now;
  if (!Number.isFinite(state.bestRtt)) {
    state.bestRtt = rtt;
    state.clockOffset = offset;
    return;
  }
  if (rtt <= state.bestRtt + 40) {
    state.clockOffset += (offset - state.clockOffset) * 0.3;
    if (rtt < state.bestRtt) state.bestRtt = rtt;
  } else {
    // Slowly forget an old best-RTT sample so we can re-sync on a better route.
    state.bestRtt += 2;
  }
}

// Delta snapshot: push samples into each player's interpolation buffer.
function applyClientSnapshot(msg) {
  state.lastSnapshotAt = Date.now();
  if (!Array.isArray(msg.p)) return;
  const now = performance.now();
  for (const e of msg.p) {
    if (!Array.isArray(e) || e.length < 5) continue;
    const p = state.players.get(e[0]);
    if (!p || p.nid === state.myNid) continue;
    if (![e[1], e[2], e[3], e[4]].every(Number.isFinite)) continue;
    let pose = e[4];
    if (p.spot >= 0) pose = poseForSpot(p);
    pushSample(p, now, e[1], e[2], e[3], pose);
  }
}

function applyClientFull(msg) {
  state.lastSnapshotAt = Date.now();
  const now = performance.now();
  if (Array.isArray(msg.p)) {
    const seen = new Set();
    for (const e of msg.p) {
      if (!Array.isArray(e) || e.length < 10) continue;
      const nid = e[0];
      const p = state.players.get(nid);
      if (!p) continue;
      seen.add(nid);
      if (p.nid !== state.myNid && [e[1], e[2], e[3]].every(Number.isFinite)) {
        let pose = e[4];
        if (Number.isInteger(e[9]) && e[9] !== p.spot) {
          // Spot changed without an act event (lossy relay) — reconcile
          if (p.spot >= 0 && state.spotOcc[p.spot] === nid) state.spotOcc[p.spot] = null;
          p.spot = e[9] >= 0 && e[9] < SPOTS.length ? e[9] : -1;
          p.sleeping = pose === POSE.SLEEP;
          if (p.spot >= 0) state.spotOcc[p.spot] = nid;
          const ch = chars.get(nid);
          if (ch) ch.snap = true;
        }
        if (p.spot >= 0) pose = poseForSpot(p);
        pushSample(p, now, e[1], e[2], e[3], pose);
      } else if (p.nid === state.myNid) {
        // Host authoritative copy of me (score/held may have changed)
        if (e[9] !== p.spot && Number.isInteger(e[9])) {
          const wasSeat = local.seat;
          p.spot = e[9] >= 0 ? e[9] : -1;
          local.seat = p.spot;
          if (p.spot < 0 && wasSeat >= 0) { local.sleeping = false; local.pose = POSE.IDLE; }
        }
      }
      if (Number.isFinite(e[5])) p.emote = clamp(e[5] | 0, 0, DANCES.length);
      if (Number.isFinite(e[6])) p.score = Math.max(0, Math.round(e[6]));
      const hk = e[7], hq = e[8];
      if (Number.isInteger(hk) && hk >= 0 && Number.isInteger(hq) && hq >= 0) { if (!p.held || p.held.k !== hk || p.held.q !== hq) { p.held = { k: hk, q: hq, pts: Q_POINTS[hq] }; if (p.nid === state.myNid) local.heldDirty = true; } }
      else if (hk === -1 && p.held) { p.held = null; if (p.nid === state.myNid) local.heldDirty = true; }
      if (Number.isInteger(e[10])) p.balloon = e[10];
      if (typeof e[11] === 'string' && e[11]) p.sidHash = e[11];
    }
    void seen;
  }
  if (Array.isArray(msg.occ)) {
    for (let i = 0; i < SPOTS.length && i < msg.occ.length; i++) {
      const nid = msg.occ[i];
      const cur = state.spotOcc[i];
      if (cur === nid) continue;
      if (cur != null) { const cp = state.players.get(cur); if (cp && cp.spot === i) cp.spot = -1; }
      state.spotOcc[i] = Number.isInteger(nid) ? nid : null;
      const np = state.players.get(nid);
      if (np) { np.spot = i; const ch = chars.get(nid); if (ch) ch.snap = true; }
    }
  }
  if (Array.isArray(msg.grills)) state.grills = decodeGrillsWire(msg.grills);
  if (Array.isArray(msg.plates)) { state.plates = msg.plates.map((it) => (Array.isArray(it) ? { k: clamp(it[0], 0, 3), q: clamp(it[1], 0, 3), by: Number(it[2]) || 0 } : null)); while (state.plates.length < NUM_PLATES) state.plates.push(null); }
  if (Array.isArray(msg.sp)) {
    const speaking = new Set(msg.sp);
    for (const p of state.players.values()) p.spk = speaking.has(p.nid);
  }
  updateScoreboard();
  state.recovery = buildRecoveryFromState();
}

function applyClientJoin(msg) {
  const p = wireToClientPlayer(msg.p);
  if (!p || state.players.has(p.nid)) return;
  p.sidHash = typeof msg.p.sh === 'string' ? msg.p.sh : '';
  state.players.set(p.nid, p);
  if (p.spot >= 0 && state.spotOcc[p.spot] == null) state.spotOcc[p.spot] = p.nid;
  else if (p.spot >= 0) { p.spot = -1; p.pose = POSE.IDLE; }
  addCharacterFor(p.nid);
  addSystemLine(msg.r ? `${p.name} is back!` : `${p.name} joined the party.`, msg.r ? 'good' : '');
  playSfx('join');
  updateScoreboard();
}

function applyClientLeft(msg) {
  const nid = msg.n;
  const p = state.players.get(nid);
  if (!p) return;
  if (p.seat >= 0 && state.spotOcc[p.seat] === nid) state.spotOcc[p.seat] = null;
  if (p.spot >= 0 && state.spotOcc[p.spot] === nid) state.spotOcc[p.spot] = null;
  removeCharacter(nid);
  state.players.delete(nid);
  addSystemLine(msg.tmp ? `${p.name} lost connection…` : `${p.name} left the party.`, '');
  updateScoreboard();
}

// Host is stamping every broadcast; ignore anything older than what we have.
function applySeq(msg) {
  if (!Number.isFinite(msg.q)) return true;
  if (msg.q <= state.inSeq) return false;
  state.inSeq = msg.q;
  return true;
}

function clientOnData(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (!applySeq(msg)) return;
  state.stats.recv++;
  state.stats.recvBytes += JSON.stringify(msg).length;
  switch (msg.t) {
    case 's': applyClientSnapshot(msg); break;
    case 'f': applyClientFull(msg); break;
    case 'pong': handlePong(msg); break;
    case 'join': applyClientJoin(msg); break;
    case 'left': applyClientLeft(msg); break;
    case 'act': applyActEvent(msg); break;
    case 'grill': applyGrillState(msg); break;
    case 'glevel': applyGrillLevelEvent(msg); break;
    case 'slots': break; // legacy v1 message — ignored
    case 'eat': applyEatEvent(msg); break;
    case 'plates': applyPlateState(msg); break;
    case 'offer': applyOfferEvent(msg); break;
    case 'chat': applyChatEvent(msg); break;
    case 'sys': applySysEvent(msg); break;
    case 'target': if (Number.isFinite(msg.at)) state.targetMidnight = msg.at; break;
    case 'nye': applyNyeEvent(msg); break;
    case 'fw': applyFireworksEvent(msg); break;
    case 'wish': applyWishEvent(msg); break;
    case 'jb': jukeboxApplyState(msg.d); break;
    case 'jbr': jukeboxRequestResult(msg); break;
    case 'soc': applySocialEvent(msg); break;
    case 'game': applyActivityEvent(msg); break;
    case 'group': applyGroupEvent(msg); break;
    case 'migrate': onMigrate(msg); break;
    case 'end': onHostEnded(msg.reason === 'host-left' ? 'host-left' : 'connection'); break;
    default: break;
  }
}

// ---------------------------------------------------------------------------
// Connection loss → automatic reconnection → host recovery
// ---------------------------------------------------------------------------
function onConnectionLost() {
  if (state.mode !== 'playing' || state.role !== 'client') return;
  const code = state.code;
  netLog('client', 'connection lost');
  state.mode = 'reconnecting';
  // Keep the mic stream so voice can resume; drop the call itself.
  if (voice.call) { try { voice.call.close(); } catch (err) { /* ignore */ } voice.call = null; }
  voice.connected = false;
  UI.voiceAudio.srcObject = null;
  teardownConnection();
  clearMovementKeys();
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (err) { /* ignore */ } }
  UI.lockHint.classList.add('hidden');
  UI.prompt.classList.add('hidden');
  closeModal(true);
  local.chatOpen = false;
  UI.chatForm.classList.add('hidden');
  local.invite = null;
  hideInviteBar();
  if (!state.recovery) state.recovery = buildRecoveryFromState();
  state.reconnect = { startedAt: Date.now(), attempt: 0, notFoundSince: 0, cancel: false, scheduled: null };
  UI.reconnectTitle.textContent = 'Reconnecting…';
  UI.reconnectText.textContent = `Lost touch with room ${code}. Trying to get back in — your score and seat are saved.`;
  UI.reconnectOverlay.classList.remove('hidden');
  reconnectAttempt();
}

function scheduleReconnect(reason) {
  const r = state.reconnect;
  if (!r || r.cancel) return;
  if (state.mode !== 'reconnecting') return;
  if (reason === 'notfound') {
    if (!r.notFoundSince) r.notFoundSince = Date.now();
  } else if (reason !== 'timeout' && reason !== 'unreachable') {
    r.notFoundSince = 0;
  }
  const elapsed = Date.now() - r.startedAt;
  if (elapsed > RECONNECT_MAX_MS + 90000) { giveUpReconnect(); return; }
  r.scheduled = setTimeout(reconnectAttempt, reason === 'notfound' ? 2200 : 1500);
}

function reconnectAttempt() {
  const r = state.reconnect;
  if (!r || r.cancel || state.mode !== 'reconnecting') return;
  const now = Date.now();
  // Has the room been gone (no host on either path) for a while? Then the host
  // is really gone and the party elects a new host among the survivors.
  if (r.notFoundSince && now - r.notFoundSince > 9000 && !state.migrating) maybeBecomeHost();
  if (state.role === 'host' || state.mode === 'playing' || state.migrating) return;
  r.attempt++;
  UI.reconnectText.textContent = `Attempt ${r.attempt} — your score and seat are saved.`;
  state.connecting = false;
  startJoining(state.code, false, { reconnect: true, onFail: scheduleReconnect });
}

// Deterministic election: the surviving player with the lowest nid re-creates
// the room after a staggered delay, so only one of them ever tries at a time.
function maybeBecomeHost() {
  const rec = state.recovery;
  if (!rec) { giveUpReconnect(); return; }
  const survivors = rec.players.filter((p) => p.n !== rec.hostNid).sort((a, b) => a.n - b.n);
  const rank = survivors.findIndex((p) => p.n === state.myNid);
  if (rank < 0) { giveUpReconnect(); return; }
  const r = state.reconnect;
  const due = r.notFoundSince + 9000 + rank * 8000;
  if (Date.now() < due) {
    if (r.scheduled) clearTimeout(r.scheduled);
    r.scheduled = setTimeout(reconnectAttempt, due - Date.now() + 300);
    UI.reconnectText.textContent = rank === 0 ? 'The host is gone — taking over the party…' : 'The host is gone — waiting for the new host…';
    return;
  }
  becomeHostFromClient({
    v: PROTOCOL, code: rec.code, capacity: rec.capacity, isPublic: rec.isPublic, target: rec.target,
    players: rec.players.map((p) => ({ n: p.n, nm: p.nm, c: p.c, sc: p.sc, h: p.h, x: p.x, z: p.z, y: p.y, sp: p.sp, po: POSE.IDLE, em: p.em, bl: p.bl, sh: p.sh })),
    ghosts: [], occ: rec.occ, grills: rec.grills, plates: rec.plates, jb: rec.jb, act: rec.act, wishes: rec.wishes,
  }, 'recovered');
}

async function becomeHostFromClient(st, why) {
  if (state.role === 'host') return;
  state.migrating = true;
  if (state.reconnect && state.reconnect.scheduled) clearTimeout(state.reconnect.scheduled);
  UI.reconnectTitle.textContent = why === 'recovered' ? 'Taking over the party…' : 'Becoming the host…';
  UI.reconnectText.textContent = 'Rebuilding the room so everyone can rejoin with their score and seat.';
  netLog('client', 'becoming host (' + why + ')');
  teardownConnection();
  releaseVoice();
  state.connecting = false;
  state.mode = 'menu';
  try {
    await startHosting(pendingPlayerName(), false, { inherit: st });
    state.migrating = false;
    UI.reconnectOverlay.classList.add('hidden');
    addSystemLine(why === 'recovered' ? 'The previous host disappeared — you are hosting now. Others will rejoin automatically.' : 'You are the new host. Others will rejoin automatically.', 'good');
    showToast("You're the host now! 🎉", 3000);
  } catch (err) {
    state.migrating = false;
    state.mode = 'reconnecting';
    netLog('client', 'takeover failed: ' + (err && err.type));
    UI.reconnectText.textContent = 'Could not take over yet — trying again…';
    if (!state.reconnect) state.reconnect = { startedAt: Date.now(), attempt: 0, notFoundSince: Date.now(), cancel: false, scheduled: null };
    state.reconnect.scheduled = setTimeout(() => { maybeBecomeHost(); }, 4000);
  }
}

function giveUpReconnect() {
  state.reconnect = null;
  state.mode = 'ended';
  UI.reconnectOverlay.classList.add('hidden');
  UI.endEmoji.textContent = '📡';
  UI.endTitle.textContent = 'Could not rejoin';
  UI.endText.textContent = `The party in room ${state.code} could not be reached. Start a new party and invite everyone again.`;
  UI.rejoinBtn.classList.remove('hidden');
  UI.endModal.classList.remove('hidden');
}

function cancelReconnect() {
  if (state.reconnect) state.reconnect.cancel = true;
  releaseVoice();
  teardownConnection();
  location.replace(cleanPageUrl());
}

// Graceful handover: the current host is leaving and named a successor.
function onMigrate(msg) {
  if (state.mode !== 'playing') return;
  const st = msg.st;
  const to = Number(msg.to);
  const delay = clamp(Number(msg.delay) || 3500, 1500, 10000);
  const succ = state.players.get(to);
  netLog('client', `migrate → #${to} (${succ ? succ.name : '?'})`);
  state.mode = 'reconnecting';
  state.migrating = true;
  if (voice.call) { try { voice.call.close(); } catch (err) { /* ignore */ } voice.call = null; }
  voice.connected = false;
  UI.voiceAudio.srcObject = null;
  clearMovementKeys();
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (err) { /* ignore */ } }
  UI.prompt.classList.add('hidden');
  UI.lockHint.classList.add('hidden');
  UI.reconnectOverlay.classList.remove('hidden');
  addSystemLine(succ ? `${succ.name} is taking over as host — the party continues!` : 'Handing over the party…', 'good');
  if (to === state.myNid) {
    UI.reconnectTitle.textContent = 'Becoming the host…';
    UI.reconnectText.textContent = 'The host handed you the party. Setting up your room…';
    teardownConnection();
    setTimeout(() => { becomeHostFromClient(st, 'handover'); }, delay);
  } else {
    UI.reconnectTitle.textContent = 'Switching hosts…';
    UI.reconnectText.textContent = 'The host left — reconnecting you to the new host. Your score and seat are saved.';
    teardownConnection();
    state.reconnect = { startedAt: Date.now(), attempt: 0, notFoundSince: 0, cancel: false, scheduled: null };
    state.recovery = Object.assign({}, state.recovery || buildRecoveryFromState(), { hostNid: to });
    setTimeout(() => { state.migrating = false; reconnectAttempt(); }, delay + 1200);
  }
}

// ---------------------------------------------------------------------------
// Leaving / ending / losing connection
// ---------------------------------------------------------------------------
function stopRoomTimers() {
  if (netWorker) { try { netWorker.terminate(); } catch (err) { /* ignore */ } netWorker = null; }
  if (state.snapTimer) { clearInterval(state.snapTimer); state.snapTimer = null; }
  if (state.logicTimer) { clearInterval(state.logicTimer); state.logicTimer = null; }
  if (state.clientTimer) { clearInterval(state.clientTimer); state.clientTimer = null; }
  if (state.pingTimer) { clearInterval(state.pingTimer); state.pingTimer = null; }
}

function teardownConnection(sendBye = false) {
  stopRoomTimers();
  try {
    if (state.conn) {
      if (sendBye) sendToHost({ t: 'bye' });
      if (state.conn._hb) clearInterval(state.conn._hb);
      state.conn.close(!!sendBye);
    }
  } catch (err) { /* ignore */ }
  state.conn = null;
  try { if (state.peer) state.peer.destroy(); } catch (err) { /* ignore */ }
  state.peer = null;
  state.hostId = null;
  relayTeardown();
}

function onHostEnded(reason) {
  if (state.mode !== 'playing') return;
  const code = state.code;
  state.mode = 'ended';
  releaseVoice();
  teardownConnection();
  clearMovementKeys();
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (err) { /* ignore */ } }
  UI.lockHint.classList.add('hidden');
  UI.prompt.classList.add('hidden');
  UI.helpModal.classList.add('hidden');
  UI.chatForm.classList.add('hidden');
  local.chatOpen = false;
  UI.voiceAudio.srcObject = null;
  if (reason === 'host-left') {
    UI.endEmoji.textContent = '🏕️';
    UI.endTitle.textContent = 'The host packed up';
    UI.endText.textContent = 'The party has ended because the host closed the room. Start your own fire and invite everyone again!';
    UI.rejoinBtn.classList.add('hidden');
  } else {
    UI.endEmoji.textContent = '📡';
    UI.endTitle.textContent = 'Lost connection to the party';
    UI.endText.textContent = `We lost touch with room ${code}. Check your internet connection, then rejoin — or start your own party.`;
    UI.rejoinBtn.classList.remove('hidden');
  }
  UI.endModal.classList.remove('hidden');
  updateScoreboard();
}

// Host pressed "End party for everyone": bring the whole room down cleanly.
function hostLeaveParty() {
  if (state.mode !== 'playing' || state.role !== 'host') return;
  state.mode = 'ended';
  try { bcast({ t: 'end', reason: 'host-left' }); } catch (err) { /* ignore */ }
  releaseVoice();
  stopRoomTimers();
  // Give the 'end' messages a moment to flush over the data channels.
  setTimeout(() => {
    relayHostStop();
    try { if (state.peer) state.peer.destroy(); } catch (err) { /* ignore */ }
    state.peer = null;
    location.replace(cleanPageUrl());
  }, 420);
}

function leaveParty() {
  if (state.mode !== 'playing') return;
  if (state.role === 'host') {
    hostLeaveParty();
    return;
  }
  // Guest: say goodbye so the host frees the seat immediately (no ghost).
  state.mode = 'ended';
  releaseVoice();
  teardownConnection(true);
  clearMovementKeys();
  location.replace(cleanPageUrl());
}

// "Rejoin" from the lost-connection modal: reload straight into an invite URL.
function rejoinAfterDrop() {
  const code = state.code;
  if (!validRoomCode(code)) { location.replace(cleanPageUrl()); return; }
  releaseVoice();
  teardownConnection();
  location.replace(inviteUrlFor(code));
}
