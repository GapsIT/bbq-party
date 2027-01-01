// ---------------------------------------------------------------------------
// CLIENT — joining a room, receiving host state, sending movement
// ---------------------------------------------------------------------------
let joinCtx = null;

function pendingPlayerName() {
  return cleanName(UI.nameInput.value) || 'Guest';
}

function sendToHost(msg) {
  return sendTo(state.conn, msg);
}

function setLandingBusy(busy, msg) {
  state.connecting = !!busy;
  UI.hostBtn.disabled = !!busy;
  UI.joinBtn.disabled = !!busy;
  UI.hostBtn.textContent = busy ? '⏳ Connecting…' : '🔥 Host a party';
  UI.joinBtn.textContent = busy ? '⏳ Connecting…' : '🎉 Join the party';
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

async function startJoining(rawCode, voiceWanted) {
  if (state.connecting || state.mode !== 'menu') return;
  const code = normalizeCodeInput(rawCode);
  if (!validRoomCode(code)) {
    showLandingMsg('Enter the 5-character room code from your host (letters and numbers).', false);
    UI.codeInput.focus();
    return;
  }
  UI.codeInput.value = code;
  state.connecting = true;
  setLandingBusy(true, `Connecting to room ${code}…`);

  // Voice intent is set before any await, and the mic request is kicked off
  // immediately while still inside the click gesture.
  voice.want = !!voiceWanted;
  voice.monitorHost = false;
  voice.muted = false;
  voice.error = '';
  voice.connected = false;
  voice.available = false;
  // Create/resume the local audio context while we're still inside the click
  // gesture so the voice mix can play once the host answers.
  if (voiceWanted) ensureClientAudio();
  const micPromise = voiceWanted ? acquireMic() : Promise.resolve(null);

  let peer;
  try {
    peer = await openPeer(null, clientRuntimeError);
  } catch (err) {
    setLandingBusy(false);
    if (voiceWanted) releaseVoice();
    updateVoiceHud();
    showLandingMsg(peerErrorMessage(err, 'client'), false);
    return;
  }
  if (!state.connecting || state.mode !== 'menu') {
    try { peer.destroy(); } catch (err) { /* ignore */ }
    return;
  }
  state.peer = peer;
  let conn;
  let connCtx = null;
  try {
    conn = peer.connect(roomPeerId(code), { reliable: true, metadata: { v: 1 } });
  } catch (err) {
    // WebRTC itself is unusable (blocked/unsupported) — go straight to the relay.
    connCtx = { peer, conn: null, code, timer: null, done: false, micPromise, helloSent: false };
    joinCtx = connCtx;
    tryRelayJoin(connCtx);
    return;
  }
  if (!conn) {
    connCtx = { peer, conn: null, code, timer: null, done: false, micPromise, helloSent: false };
    joinCtx = connCtx;
    tryRelayJoin(connCtx);
    return;
  }
  const ctx = { peer, conn, code, timer: null, done: false, micPromise };
  joinCtx = ctx;
  state.conn = conn;
  // Direct connection attempt. If it stalls (strict NAT, blocked UDP), fall
  // back to the MQTT relay so anyone on any network can still join.
  ctx.timer = setTimeout(() => { if (joinCtx === ctx) tryRelayJoin(ctx); }, 4500);

  conn.on('open', () => {
    if (joinCtx !== ctx || ctx.done) return;
    clearTimeout(ctx.timer); // direct path working — cancel relay fallback
    ctx.timer = setTimeout(() => { if (joinCtx === ctx) failJoin('timeout'); }, 15000);
    ctx.helloSent = true;
    sendTo(conn, { t: 'hello', name: pendingPlayerName(), v: 1 });
  });
  conn.on('data', (msg) => {
    if (joinCtx !== ctx || ctx.done) return;
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'full') { failJoin('full', msg.max); return; }
    if (msg.t === 'welcome') {
      ctx.done = true;
      clearTimeout(ctx.timer);
      joinCtx = null;
      applyWelcome(ctx, msg);
    }
  });
  conn.on('close', () => {
    if (joinCtx !== ctx) return;
    if (ctx.helloSent) failJoin('closed');
    else tryRelayJoin(ctx);
  });
  conn.on('error', () => {
    if (joinCtx !== ctx) return;
    if (ctx.helloSent) failJoin('conn-error');
    else tryRelayJoin(ctx);
  });
}

// Fallback join over the MQTT relay (used when the direct WebRTC connection
// cannot be established within a few seconds).
let relayJoinBusy = false;
function tryRelayJoin(ctx) {
  if (joinCtx !== ctx || ctx.done || relayJoinBusy) return;
  relayJoinBusy = true;
  clearTimeout(ctx.timer);
  showLandingMsg('Direct connection blocked — trying the relay…', false);
  // Close the stalled direct attempt but keep the peer alive for voice calls.
  try { ctx.conn.close(); } catch (err) { /* ignore */ }
  const guestId = randomId().slice(0, 8);
  relayGuestProbe(ctx.code)
    .then((link) => {
      relayJoinBusy = false;
      if (joinCtx !== ctx || ctx.done) { if (link) link.close(); return; }
      if (!link) { failJoin('relay-failed'); return; }
      ctx.usingRelay = true;
      const rconn = relayGuestJoin(link, ctx.code, guestId, (wireConn) => {
        wireConn.on('data', (msg) => {
          if (joinCtx !== ctx || ctx.done) return;
          if (!msg || typeof msg !== 'object') return;
          if (msg.t === 'full') { failJoin('full', msg.max); return; }
          if (msg.t === 'welcome') {
            ctx.done = true;
            clearTimeout(ctx.timer);
            joinCtx = null;
            ctx.conn = rconn;
            applyWelcome(ctx, msg);
          }
        });
        wireConn.on('close', () => { if (joinCtx === ctx) failJoin('closed'); });
      });
      ctx.conn = rconn;
      state.conn = rconn;
      ctx.timer = setTimeout(() => { if (joinCtx === ctx) failJoin('timeout'); }, 12000);
    })
    .catch(() => {
      relayJoinBusy = false;
      if (joinCtx === ctx) failJoin('relay-failed');
    });
}

function failJoin(reason, extra) {
  const ctx = joinCtx;
  // Tear down any half-open join state.
  joinCtx = null;
  relayJoinBusy = false;
  if (ctx) {
    ctx.done = true;
    clearTimeout(ctx.timer);
    try { ctx.conn.close(); } catch (err) { /* ignore */ }
    try { if (!ctx.usingRelay && ctx.peer) ctx.peer.destroy(); } catch (err) { /* ignore */ }
  }
  if (state.mode === 'playing') return;
  if (state.peer) { try { state.peer.destroy(); } catch (err) { /* ignore */ } }
  state.peer = null;
  state.conn = null;
  state.connecting = false;
  releaseVoice();
  setLandingBusy(false);
  let text;
  if (reason === 'full') text = `This party is full (${extra || MAX_PLAYERS} players max). Ask the host to start a second room.`;
  else if (reason === 'timeout') text = 'The host did not answer in time. Check the room code — and make sure the host still has the game open.';
  else if (reason === 'relay-failed') text = 'Could not reach the party directly or through the relay. Check the room code and your internet connection, then try again.';
  else if (reason === 'closed' || reason === 'conn-error') text = 'The connection dropped while joining. Check your internet connection and try again.';
  else text = peerErrorMessage({ type: reason }, 'client');
  showLandingMsg(text, false);
}

function clientRuntimeError(err) {
  const type = err && err.type;
  if (state.connecting) {
    const ctx = joinCtx;
    if (ctx && !ctx.done && !ctx.helloSent) {
      // Direct path died before opening (blocked WebRTC / dead NAT route) —
      // fall back to the relay instead of giving up.
      tryRelayJoin(ctx);
      return;
    }
    failJoin(type || 'unknown');
    return;
  }
  if (type === 'network' || type === 'server-error' || type === 'socket-error') {
    console.warn('[client] peer warning:', type);
  }
}

function applyWelcome(ctx, msg) {
  if (state.mode !== 'menu' || !msg || !Number.isInteger(msg.you)) {
    try { ctx.peer.destroy(); } catch (err) { /* ignore */ }
    return;
  }
  // Roster
  const players = new Map();
  const seats = new Array(NUM_SEATS).fill(null);
  if (Array.isArray(msg.players)) {
    for (const w of msg.players) {
      const p = wireToClientPlayer(w);
      if (p && !players.has(p.nid)) players.set(p.nid, p);
    }
  }
  if (!players.has(msg.you)) {
    try { ctx.peer.destroy(); } catch (err) { /* ignore */ }
    state.peer = null; state.conn = null; state.connecting = false;
    setLandingBusy(false);
    showLandingMsg('The host sent an incomplete welcome. Please try joining again.', false);
    return;
  }
  if (Array.isArray(msg.seats)) {
    for (let i = 0; i < NUM_SEATS; i++) {
      const nid = msg.seats[i];
      if (Number.isInteger(nid) && players.has(nid) && seats[i] == null) {
        seats[i] = nid;
        const p = players.get(nid);
        p.seat = i; p.pose = 2;
      }
    }
  }
  for (const p of players.values()) {
    if (p.seat >= 0 && seats[p.seat] !== p.nid) { p.seat = -1; p.pose = p.pose === 2 ? 0 : p.pose; }
    if (p.seat >= 0) {
      const seat = SEATS[p.seat];
      p.pose = 2; p.x = seat.x; p.z = seat.z; p.yaw = seat.yaw;
    }
  }

  const oldRole = state.role;
  state.mode = 'playing';
  state.role = 'client';
  state.transport = ctx.usingRelay ? 'relay' : 'p2p';
  state.peer = ctx.peer;
  state.conn = ctx.conn;
  state.code = ctx.code;
  state.hostId = roomPeerId(ctx.code);
  state.myNid = msg.you;
  state.hostNid = 1;
  state.players = players;
  state.seats = seats;
  state.slots = decodeSlots(msg.slots);
  state.clockOffset = Number.isFinite(msg.now) ? msg.now - Date.now() : 0;
  state.bestRtt = Infinity;
  state.targetMidnight = Number.isFinite(msg.target) ? msg.target : nextServerMidnight(Date.now());
  state.showActive = false;
  state.showUntilLocal = 0;
  state.joinedAt = Date.now();
  state.lastSnapshotAt = Date.now();
  state.connecting = false;
  joinCtx = null;

  // Local avatar state
  const me = players.get(state.myNid);
  local.x = me.x; local.z = me.z; local.yaw = me.yaw; local.pitch = -0.03;
  local.seat = me.seat;
  if (local.seat >= 0) {
    const seat = SEATS[local.seat];
    local.pose = 2; local.x = seat.x; local.z = seat.z; local.yaw = seat.yaw;
  } else {
    local.pose = 0;
  }
  local.moving = false; local.moveBlend = 0; local.standPending = false;
  local.target = null; local.promptKey = '';
  local.lastBoundaryToast = 0;
  local.eatViewUntil = 0; local.eatViewItem = null;
  local.speaking = false;
  local.connectedAt = Date.now();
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
    if (state.conn === connRef && state.mode === 'playing') onHostEnded('connection');
  });

  // Timers
  if (state.clientTimer) clearInterval(state.clientTimer);
  if (state.pingTimer) clearInterval(state.pingTimer);
  state.clientTimer = setInterval(clientSendMovement, NET_DT);
  state.pingTimer = setInterval(clientPing, 2000);

  enterGameUI();
  updateScoreboard();
  addSystemLine(`You joined room ${ctx.code} as ${me.name}.`, 'good');
  if (state.transport === 'relay') {
    addSystemLine('Connected through the relay — voice chat is unavailable on this network, text chat works fine.', 'warn');
  }

  // Clock sync: a few quick pings, then steady background pings.
  clientPing();
  setTimeout(() => { if (state.role === 'client' && state.mode === 'playing') clientPing(); }, 350);
  setTimeout(() => { if (state.role === 'client' && state.mode === 'playing') clientPing(); }, 950);

  // Voice: connect the call once we have both a welcome and a microphone.
  ctx.micPromise.then((stream) => {
    if (!stream) { updateVoiceHud(); return; }
    if (state.transport === 'relay') {
      // Voice needs a direct WebRTC link — not possible over the text relay.
      releaseVoice();
      updateVoiceHud();
      addSystemLine('You joined through the relay — text chat works everywhere, but voice needs a direct connection.', 'warn');
      return;
    }
    if (state.mode === 'playing' && state.role === 'client' && state.conn === connRef && voice.want) {
      joinVoiceAsClient(stream);
    }
  });

  if (oldRole === 'client') updateVoiceHud();
}

function clientSendMovement() {
  if (state.mode !== 'playing' || state.role !== 'client') return;
  const now = Date.now();
  if (state.lastSnapshotAt && now - state.lastSnapshotAt > 13000) {
    onHostEnded('connection');
    return;
  }
  if (!state.conn || !state.conn.open) return;
  const pose = local.seat >= 0 ? 2 : (local.moving ? 1 : 0);
  sendToHost({ t: 'p', d: [round2(local.x), round2(local.z), round3(local.yaw), pose] });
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

function applyClientSnapshot(msg) {
  state.lastSnapshotAt = Date.now();
  if (Array.isArray(msg.p)) {
    for (const e of msg.p) {
      if (!Array.isArray(e) || e.length < 5) continue;
      const p = state.players.get(e[0]);
      if (!p) continue;
      if (![e[1], e[2], e[3], e[4]].every(Number.isFinite)) continue;
      p.x = e[1]; p.z = e[2]; p.yaw = e[3];
      p.pose = e[4] === 2 ? 2 : (e[4] === 1 ? 1 : 0);
      if (p.seat >= 0) p.pose = 2;
    }
  }
  const speaking = new Set(Array.isArray(msg.sp) ? msg.sp : []);
  for (const p of state.players.values()) p.spk = speaking.has(p.nid);
}

function applyClientJoin(msg) {
  const p = wireToClientPlayer(msg.p);
  if (!p || state.players.has(p.nid)) return;
  state.players.set(p.nid, p);
  if (p.seat >= 0 && state.seats[p.seat] == null) state.seats[p.seat] = p.nid;
  else if (p.seat >= 0) { p.seat = -1; p.pose = 0; }
  addCharacterFor(p.nid);
  addSystemLine(`${p.name} joined the party.`, '');
  playSfx('join');
  updateScoreboard();
}

function applyClientLeft(msg) {
  const nid = msg.n;
  const p = state.players.get(nid);
  if (!p) return;
  if (p.seat >= 0 && state.seats[p.seat] === nid) state.seats[p.seat] = null;
  removeCharacter(nid);
  state.players.delete(nid);
  addSystemLine(`${p.name} left the party.`, '');
  updateScoreboard();
}

function applyClientAct(msg) {
  applyActEvent(msg);
}

function applyClientSlots(msg) {
  applySlotsEvent(msg);
}

function applyClientEat(msg) {
  applyEatEvent(msg);
}

function applyClientGrill(msg) {
  applyGrillEvent(msg);
}

function applyClientChat(msg) {
  applyChatEvent(msg);
}

function applyClientTarget(msg) {
  if (Number.isFinite(msg.at)) state.targetMidnight = msg.at;
}

function applyClientNye(msg) {
  applyNyeEvent(msg);
}

function applyClientFireworks(msg) {
  applyFireworksEvent(msg);
}

function clientOnData(msg) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.t) {
    case 's': applyClientSnapshot(msg); break;
    case 'pong': handlePong(msg); break;
    case 'join': applyClientJoin(msg); break;
    case 'left': applyClientLeft(msg); break;
    case 'act': applyClientAct(msg); break;
    case 'slots': applyClientSlots(msg); break;
    case 'eat': applyClientEat(msg); break;
    case 'grill': applyClientGrill(msg); break;
    case 'chat': applyClientChat(msg); break;
    case 'target': applyClientTarget(msg); break;
    case 'nye': applyClientNye(msg); break;
    case 'fw': applyClientFireworks(msg); break;
    case 'jb': jukeboxApplyState(msg.d); break;
    case 'jbr': jukeboxRequestResult(msg); break;
    case 'end': onHostEnded(msg.reason === 'host-left' ? 'host-left' : 'connection'); break;
    default: break;
  }
}

// ---------------------------------------------------------------------------
// Leaving / ending / losing connection
// ---------------------------------------------------------------------------
function stopRoomTimers() {
  if (state.snapTimer) { clearInterval(state.snapTimer); state.snapTimer = null; }
  if (state.logicTimer) { clearInterval(state.logicTimer); state.logicTimer = null; }
  if (state.clientTimer) { clearInterval(state.clientTimer); state.clientTimer = null; }
  if (state.pingTimer) { clearInterval(state.pingTimer); state.pingTimer = null; }
}

function teardownConnection() {
  stopRoomTimers();
  try { if (state.conn) state.conn.close(); } catch (err) { /* ignore */ }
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
    UI.endText.textContent = 'The party has ended because the host left the campsite. Start your own fire and invite everyone again!';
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

// Host pressed "Leave party": bring the whole room down cleanly.
function hostLeaveParty() {
  if (state.mode !== 'playing' || state.role !== 'host') return;
  state.mode = 'ended';
  try { bcast({ t: 'end', reason: 'host-left' }); } catch (err) { /* ignore */ }
  releaseVoice();
  stopRoomTimers();
  // Give the 'end' messages a moment to flush over the data channels.
  setTimeout(() => {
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
  // Guest: closing the data connection and the call tells the host to clean up.
  state.mode = 'ended';
  releaseVoice();
  teardownConnection();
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
