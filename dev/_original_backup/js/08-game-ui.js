// ---------------------------------------------------------------------------
// HUD helpers — toast, scoreboard, countdown
// ---------------------------------------------------------------------------
let toastTimer = 0;
function showToast(text, ms = 2200) {
  UI.toast.textContent = text;
  UI.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => UI.toast.classList.remove('show'), ms);
}

function updateScoreboard() {
  const roster = Array.from(state.players.values()).sort((a, b) => (b.score - a.score) || (a.nid - b.nid));
  UI.scoreList.textContent = '';
  const medals = ['🥇', '🥈', '🥉'];
  const limit = 8;
  roster.slice(0, limit).forEach((p, i) => {
    const li = document.createElement('li');
    if (p.nid === state.myNid) li.classList.add('me');
    const rank = document.createElement('span');
    rank.className = 'rank';
    rank.textContent = i < 3 ? medals[i] : String(i + 1);
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    const name = document.createElement('span');
    name.className = 'sname';
    name.textContent = p.name + (p.nid === state.myNid ? ' (you)' : '');
    const pts = document.createElement('span');
    pts.className = 'pts';
    pts.textContent = String(p.score);
    li.append(rank, dot, name, pts);
    UI.scoreList.appendChild(li);
  });
  if (roster.length > limit) {
    const li = document.createElement('li');
    li.className = 'more';
    li.textContent = `…and ${roster.length - limit} more around the fire`;
    UI.scoreList.appendChild(li);
  }
  UI.playerCount.textContent = `${roster.length} / ${MAX_PLAYERS} online`;
}

let nyeCache = { label: '', text: '', hot: null };
function updateNye() {
  let label, text;
  const remaining = state.targetMidnight - serverNow();
  if (state.showActive) {
    label = '🎆 Fireworks!';
    text = 'HAPPY NEW YEAR!';
  } else if (remaining <= 0) {
    label = '🎆 Happy New Year!';
    text = '00:00:00';
  } else {
    label = '🎆 New Year in';
    text = formatCountdown(remaining);
  }
  const hot = !!state.showActive;
  if (nyeCache.text !== text) { UI.countdown.textContent = text; nyeCache.text = text; }
  if (nyeCache.label !== label) { UI.nyeLabel.textContent = label; nyeCache.label = label; }
  if (nyeCache.hot !== hot) {
    UI.nyePanel.classList.toggle('celebrating', hot);
    nyeCache.hot = hot;
  }
}

function updateLockHint() {
  const show = state.mode === 'playing' && !local.locked && !local.chatOpen && !local.helpOpen;
  UI.lockHint.classList.toggle('hidden', !show);
}

function enterGameUI() {
  UI.landing.classList.add('hidden');
  UI.hud.classList.remove('hidden');
  UI.roomCodeHud.textContent = state.code;
  UI.fireworksBtn.classList.remove('hidden');
  UI.endModal.classList.add('hidden');
  UI.helpModal.classList.add('hidden');
  UI.chatForm.classList.add('hidden');
  UI.chatHint.classList.remove('hidden');
  UI.prompt.classList.add('hidden');
  UI.toast.classList.remove('show');
  UI.leaveBtn.textContent = state.role === 'host' ? 'End party for everyone' : 'Leave party';
  UI.chatLog.textContent = '';
  UI.chatInput.value = '';
  local.chatOpen = false;
  local.helpOpen = false;
  local.locked = false;
  local.target = null;
  local.promptKey = '';
  nyeCache = { label: '', text: '', hot: null };
  updateScoreboard();
  updateVoiceHud();
  updateNye();
  updateLockHint();
  updateFireAmbient();
  updateGrillSizzle();
}

// ---------------------------------------------------------------------------
// Local player: movement, camera, sitting
// ---------------------------------------------------------------------------
function viewDir() {
  const cp = Math.cos(local.pitch);
  return { x: -Math.sin(local.yaw) * cp, y: Math.sin(local.pitch), z: -Math.cos(local.yaw) * cp };
}

function clearMovementKeys() {
  local.keys.clear();
  local.moving = false;
}

function updateLocalPlayer(dt, time) {
  const me = state.players.get(state.myNid);
  if (!me) return;
  const nowP = performance.now();

  if (local.seat >= 0) {
    const seat = SEATS[local.seat];
    local.x = seat.x;
    local.z = seat.z;
    local.moving = false;
    local.moveBlend = damp(local.moveBlend, 0, 8, dt);
    local.pitch = clamp(local.pitch, -0.5, 0.4);
    camera.position.set(seat.x, SEATED_EYE + Math.sin(time * 1.25) * 0.004, seat.z);
    camera.rotation.set(local.pitch, local.yaw, 0, 'YXZ');
  } else {
    const k = local.keys;
    const f = ((k.has('KeyW') || k.has('ArrowUp')) ? 1 : 0) - ((k.has('KeyS') || k.has('ArrowDown')) ? 1 : 0);
    const r = ((k.has('KeyD') || k.has('ArrowRight')) ? 1 : 0) - ((k.has('KeyA') || k.has('ArrowLeft')) ? 1 : 0);
    let dx = 0, dz = 0;
    if (f !== 0 || r !== 0) {
      const sy = Math.sin(local.yaw), cy = Math.cos(local.yaw);
      dx = -sy * f + cy * r;
      dz = -cy * f - sy * r;
      const len = Math.hypot(dx, dz) || 1;
      const dist = WALK_SPEED * dt;
      dx = (dx / len) * dist;
      dz = (dz / len) * dist;
      const [nx, nz] = moveWithCollisions(local.x, local.z, dx, dz);
      local.x = nx;
      local.z = nz;
    }
    local.moving = f !== 0 || r !== 0;
    local.moveBlend = damp(local.moveBlend, local.moving ? 1 : 0, 9, dt);
    if (local.moving) local.bobPhase += dt * 10.6; else local.bobPhase = 0;
    const bobY = local.moving ? Math.sin(local.bobPhase * 2) * 0.028 * local.moveBlend : 0;
    const bobX = local.moving ? Math.cos(local.bobPhase) * 0.022 * local.moveBlend : 0;
    local.pitch = clamp(local.pitch, -1.15, 1.05);
    camera.position.set(local.x, EYE_HEIGHT + bobY + (local.moving ? Math.abs(Math.sin(local.bobPhase)) * 0.018 : 0), local.z);
    camera.rotation.set(local.pitch, local.yaw, 0, 'YXZ');
    // Subtle first-person camera roll while strafing/walking
    camera.rotation.z = -bobX * 0.25;
  }

  // Keep our own record current for snapshots, tags and UI.
  me.x = local.x;
  me.z = local.z;
  me.yaw = local.yaw;
  me.seat = local.seat;
  me.pose = local.seat >= 0 ? 2 : (local.moving ? 1 : 0);
  me.spk = state.role === 'host' ? !!me.speaking : !!me.spk;
  me.voiceOn = !!(voice.micStream || voice.connected);
  if (state.role === 'host') {
    me.speaking = !!local.speaking;
    // host uses `speaking` on the record (set by voice logic); snapshot reads `spk`
    me.spk = !!me.speaking;
  }
  void nowP;
}

function updateMenuCamera(dt) {
  local.menuT += dt;
  const a = local.menuT * 0.065 + 0.55;
  const rad = 15.2 + Math.sin(local.menuT * 0.11) * 1.6;
  camera.position.set(-0.2 + Math.cos(a) * rad, 4.7 + Math.sin(local.menuT * 0.19) * 0.55, -1.6 + Math.sin(a) * rad);
  camera.lookAt(-0.1, 1.25, -3.0);
}

// ---------------------------------------------------------------------------
// Interaction targeting
// ---------------------------------------------------------------------------
function nearestSlotTo(x, z) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < NUM_SLOTS; i++) {
    const sp = slotWorldPos(i);
    const d = Math.hypot(x - sp.x, z - sp.z);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

function nearestEmptySlotTo(x, z) {
  let best = -1, bestD = Infinity;
  for (let i = 0; i < NUM_SLOTS; i++) {
    if (state.slots[i]) continue;
    const sp = slotWorldPos(i);
    const d = Math.hypot(x - sp.x, z - sp.z);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

function computeTarget() {
  const me = state.players.get(state.myNid);
  if (!me) return null;
  const held = me.held;
  if (local.seat >= 0) {
    if (held) {
      const q = clamp(held.q, 0, 3);
      return {
        type: 'eat', key: 'eat-sit-' + held.k + '-' + q, slot: null, seat: null, blocked: false,
        text: `Eat your ${Q_LABELS[q]} ${ITEM_NAMES[held.k]} (+${held.pts})`,
        sub: 'Space to stand up',
      };
    }
    return { type: 'stand', key: 'stand', slot: null, seat: null, blocked: false, text: 'Stand up', sub: '' };
  }
  if (held) {
    const q = clamp(held.q, 0, 3);
    return {
      type: 'eat', key: 'eat-' + held.k + '-' + q, slot: null, seat: null, blocked: false,
      text: `Eat your ${Q_LABELS[q]} ${ITEM_NAMES[held.k]} (+${held.pts})`,
      sub: q === 0 ? 'Raw — maybe give it another go on the grill?' : (q === 2 ? 'Perfectly golden!' : ''),
    };
  }

  // 1) The grill, if we're close enough and looking at the grate.
  const dg = dist2D(local.x, local.z, GRILL_POS.x, GRILL_POS.z);
  let slotIdx = -1;
  if (dg <= 3.05) {
    const dir = viewDir();
    const eyeY = EYE_HEIGHT;
    const planeY = GRILL_POS.topY + 0.05;
    if (dir.y < -0.015) {
      const tHit = (planeY - eyeY) / dir.y;
      if (tHit > 0.15 && tHit < 6.5) {
        const hx = local.x + dir.x * tHit;
        const hz = local.z + dir.z * tHit;
        if (Math.hypot(hx - GRILL_POS.x, hz - GRILL_POS.z) < 1.02) {
          slotIdx = nearestSlotTo(hx, hz);
        }
      }
    }
    // Forgiving fallback when standing right at the grill with a level gaze.
    if (slotIdx < 0 && dg < 2.2) {
      const toX = (GRILL_POS.x - local.x) / dg;
      const toZ = (GRILL_POS.z - local.z) / dg;
      const flatLen = Math.hypot(dir.x, dir.z) || 1;
      const dot = (dir.x * toX + dir.z * toZ) / flatLen;
      if (dot > 0.5 && dir.y < 0.08) {
        const empty = nearestEmptySlotTo(GRILL_POS.x, GRILL_POS.z);
        slotIdx = empty >= 0 ? empty : 0;
      }
    }
  }
  if (slotIdx >= 0) {
    const slot = state.slots[slotIdx];
    if (slot) {
      if (slot.o === state.myNid) {
        const q = levelFor((serverNow() - slot.t) / 1000);
        const item = ITEM_NAMES[slot.k];
        let sub;
        if (q === 0) sub = 'Still raw — give it a few more seconds';
        else if (q === 1) sub = 'Rare — turning golden soon';
        else if (q === 2) sub = 'Perfectly golden — grab it before it burns!';
        else sub = 'Burnt to a crisp…';
        return {
          type: 'pick', key: 'pick-' + slotIdx, slot: slotIdx, seat: null, blocked: false,
          text: `Pick up ${Q_LABELS[q]} ${item}`, sub,
        };
      }
      const owner = state.players.get(slot.o);
      return {
        type: 'blocked', key: 'blocked-' + slotIdx, slot: slotIdx, seat: null, blocked: true,
        text: `${owner ? owner.name : 'Someone'}'s ${ITEM_NAMES[slot.k]} is cooking`,
        sub: 'You can only pick up your own meat',
      };
    }
    return {
      type: 'place', key: 'place-' + slotIdx, slot: slotIdx, seat: null, blocked: false,
      text: 'Slap raw meat on the grill', sub: 'Golden = +3 points · rare = +1 · burnt = 0',
    };
  }

  // 2) A free log seat near the campfire.
  let bestSeat = -1, bestSeatD = 1.85;
  for (const seat of SEATS) {
    if (state.seats[seat.i] != null) continue;
    const d = dist2D(local.x, local.z, seat.x, seat.z);
    if (d < bestSeatD) { bestSeatD = d; bestSeat = seat.i; }
  }
  if (bestSeat >= 0) {
    return {
      type: 'sit', key: 'sit-' + bestSeat, slot: null, seat: bestSeat, blocked: false,
      text: 'Sit by the campfire', sub: 'Warm up, chat and enjoy the flames',
    };
  }
  return null;
}

function updatePromptAndTarget() {
  const tg = computeTarget();
  local.target = tg ? { type: tg.type, slot: tg.slot, seat: tg.seat, blocked: !!tg.blocked } : null;
  const key = tg ? tg.key + '|' + tg.text + '|' + tg.sub + '|' + (tg.blocked ? '1' : '0') : '';
  if (key === local.promptKey) return;
  local.promptKey = key;
  if (!tg) {
    UI.prompt.classList.add('hidden');
    return;
  }
  UI.prompt.classList.remove('hidden');
  UI.prompt.classList.toggle('blocked', !!tg.blocked);
  UI.promptMain.firstElementChild.textContent = tg.type === 'blocked' ? '✋' : 'E';
  UI.promptText.textContent = tg.text;
  if (tg.sub) {
    UI.promptSub.textContent = tg.sub;
    UI.promptSub.classList.remove('hidden');
  } else {
    UI.promptSub.classList.add('hidden');
  }
}

function performAction(a, extra = {}) {
  if (state.mode !== 'playing') return;
  if (state.role === 'host') {
    hostSyncLocalPlayer();
    hostHandleAction(state.myNid, { t: 'a', a, ...extra });
  } else {
    // Flush our latest position first (ordered channel) so distance checks use it.
    const pose = local.seat >= 0 ? 2 : (local.moving ? 1 : 0);
    sendToHost({ t: 'p', d: [round2(local.x), round2(local.z), round3(local.yaw), pose] });
    sendToHost({ t: 'a', a, ...extra });
  }
}

function requestStand() {
  if (state.mode !== 'playing' || local.seat < 0 || local.standPending) return;
  local.standPending = true;
  local.standPendingAt = performance.now();
  performAction('stand', {});
  setTimeout(() => {
    if (local.standPending && performance.now() - local.standPendingAt > 550) local.standPending = false;
  }, 650);
}

function interact() {
  if (state.mode !== 'playing' || local.chatOpen || local.helpOpen) return;
  const tg = computeTarget();
  if (!tg) return;
  switch (tg.type) {
    case 'eat':
      performAction('eat', {});
      break;
    case 'pick':
      performAction('pick', { i: tg.slot });
      break;
    case 'place':
      performAction('place', { i: tg.slot });
      break;
    case 'sit':
      performAction('sit', { s: tg.seat });
      break;
    case 'stand':
      requestStand();
      break;
    case 'blocked':
      playSfx('bad');
      showToast('Hands off — that one belongs to someone else. Use a free spot!', 1800);
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Chat + quick shouts + voice toggle + sound toggle
// ---------------------------------------------------------------------------
const QUICK_SHOUTS = ['Cheers! 🍻', 'Happy New Year! 🎆', 'Yum! 😋'];

function sendChatMessage(text, quick = 0) {
  if (state.mode !== 'playing') return;
  const clean = cleanText(text, 160, '');
  if (!clean) return;
  if (state.role === 'host') {
    hostHandleChat(state.myNid, { text: clean, q: quick ? 1 : 0 });
  } else {
    sendToHost({ t: 'chat', text: clean, q: quick ? 1 : 0 });
  }
}

function openChat() {
  if (state.mode !== 'playing' || local.chatOpen || local.helpOpen) return;
  local.chatOpen = true;
  clearMovementKeys();
  UI.chatForm.classList.remove('hidden');
  UI.chatForm.classList.remove('no-send');
  UI.chatHint.classList.add('hidden');
  UI.chatInput.value = '';
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (err) { /* ignore */ } }
  updateLockHint();
  UI.chatInput.focus();
  requestAnimationFrame(() => { if (local.chatOpen) UI.chatInput.focus(); });
}

function closeChat() {
  if (!local.chatOpen) return;
  local.chatOpen = false;
  UI.chatForm.classList.add('hidden');
  UI.chatHint.classList.remove('hidden');
  UI.chatInput.blur();
  updateLockHint();
}

function openHelp() {
  if (state.mode !== 'playing' || local.helpOpen) return;
  if (local.chatOpen) closeChat();
  local.helpOpen = true;
  clearMovementKeys();
  resetLeaveButton();
  UI.helpModal.classList.remove('hidden');
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (err) { /* ignore */ } }
  updateLockHint();
}

function closeHelp() {
  if (!local.helpOpen) return;
  local.helpOpen = false;
  resetLeaveButton();
  UI.helpModal.classList.add('hidden');
  updateLockHint();
}

let leaveConfirmTimer = 0;
function resetLeaveButton() {
  clearTimeout(leaveConfirmTimer);
  UI.leaveBtn.textContent = state.role === 'host' ? 'End party for everyone' : 'Leave party';
  UI.leaveBtn.classList.remove('confirm');
}
function onLeaveClick() {
  if (state.role !== 'host') { leaveParty(); return; }
  if (!UI.leaveBtn.classList.contains('confirm')) {
    UI.leaveBtn.classList.add('confirm');
    UI.leaveBtn.textContent = 'Click again to end the party for everyone';
    clearTimeout(leaveConfirmTimer);
    leaveConfirmTimer = setTimeout(resetLeaveButton, 3200);
    return;
  }
  resetLeaveButton();
  leaveParty();
}

function toggleSfx() {
  local.sfxOn = !local.sfxOn;
  UI.sfxBtn.textContent = local.sfxOn ? '🔊' : '🔇';
  UI.sfxBtn.title = local.sfxOn ? 'Mute sound effects (M)' : 'Unmute sound effects (M)';
  playSfx('ui');
  updateFireAmbient();
  updateGrillSizzle();
  if (state.mode === 'playing') showToast(local.sfxOn ? 'Sound effects on' : 'Sound effects off', 1200);
}

function toggleVoice() {
  if (state.mode !== 'playing') return;
  if (state.role === 'client' && state.transport === 'relay') {
    showToast('Voice needs a direct connection — you are on the relay. Text chat works!', 2600);
    return;
  }
  if (voice.micStream) {
    // Client whose call dropped can use V to reconnect it.
    if (state.role === 'client' && !voice.call && voice.want) {
      ensureClientAudio();
      joinVoiceAsClient(voice.micStream);
      updateVoiceHud();
      return;
    }
    setMutedState(!voice.muted);
    updateVoiceHud();
    showToast(voice.muted ? '🎙 Microphone muted — press V to unmute' : '🎙 Microphone live!', 1500);
    return;
  }
  if (state.role === 'host') {
    voice.want = true;
    voice.monitorHost = true;
    if (voice.hostAudio) setHostMonitor(true);
    updateVoiceHud();
    acquireMic().then((stream) => {
      if (!stream) {
        if (state.mode === 'playing') showToast('Microphone unavailable — check the browser address bar for mic permission.', 2600);
        updateVoiceHud();
        return;
      }
      if (state.mode === 'playing' && state.role === 'host' && voice.want) attachHostMic(stream);
      else updateVoiceHud();
    });
    return;
  }
  // Client enabling voice later
  voice.want = true;
  ensureClientAudio();
  updateVoiceHud();
  acquireMic().then((stream) => {
    if (!stream) {
      if (state.mode === 'playing') showToast('Microphone unavailable — check the browser address bar for mic permission.', 2600);
      updateVoiceHud();
      return;
    }
    if (state.mode === 'playing' && state.role === 'client' && state.conn && voice.want) {
      if (!voice.call) joinVoiceAsClient(stream);
    } else {
      updateVoiceHud();
    }
  });
}

// ---------------------------------------------------------------------------
// Pointer lock + input
// ---------------------------------------------------------------------------
function requestLock() {
  if (state.mode !== 'playing' || local.chatOpen || local.helpOpen) return;
  if (document.pointerLockElement === UI.canvas) return;
  try {
    const p = UI.canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (err) { /* ignore */ }
}

function onPointerLockChange() {
  local.locked = document.pointerLockElement === UI.canvas;
  if (!local.locked) clearMovementKeys();
  updateLockHint();
}

function onMouseMove(e) {
  if (!local.locked || state.mode !== 'playing' || local.chatOpen || local.helpOpen) return;
  const mx = clamp(e.movementX || 0, -140, 140);
  const my = clamp(e.movementY || 0, -140, 140);
  const sens = 0.0022;
  local.yaw -= mx * sens;
  if (local.yaw > Math.PI) local.yaw -= Math.PI * 2;
  else if (local.yaw < -Math.PI) local.yaw += Math.PI * 2;
  local.pitch -= my * sens;
  local.pitch = local.seat >= 0 ? clamp(local.pitch, -0.5, 0.4) : clamp(local.pitch, -1.15, 1.05);
}

const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

function onKeyDown(e) {
  if (state.mode !== 'playing') {
    if (state.mode === 'menu' && e.key === 'Enter') {
      const target = UI.joinPane.classList.contains('hidden') ? UI.hostBtn : UI.joinBtn;
      if (document.activeElement === UI.nameInput) { e.preventDefault(); target.click(); }
      else if (document.activeElement === UI.codeInput) { e.preventDefault(); UI.joinBtn.click(); }
    }
    return;
  }
  const tag = e.target && e.target.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (local.chatOpen) {
    if (e.key === 'Escape') { e.preventDefault(); closeChat(); }
    return;
  }
  if (typing) return;
  if (local.helpOpen) {
    if (e.code === 'Escape' || e.code === 'KeyH') { e.preventDefault(); closeHelp(); }
    return;
  }
  if (e.code === 'Enter' || e.code === 'KeyT') { e.preventDefault(); openChat(); return; }
  if (e.code === 'KeyH') { e.preventDefault(); openHelp(); return; }
  if (e.code === 'KeyM') { e.preventDefault(); toggleSfx(); return; }
  if (e.code === 'KeyV') { e.preventDefault(); if (!e.repeat) toggleVoice(); return; }
  if (e.code === 'KeyF') {
    e.preventDefault();
    if (e.repeat) return;
    requestFireworks();
    return;
  }
  if (e.code === 'Digit1' || e.code === 'Numpad1') { if (!e.repeat) sendChatMessage(QUICK_SHOUTS[0], 1); return; }
  if (e.code === 'Digit2' || e.code === 'Numpad2') { if (!e.repeat) sendChatMessage(QUICK_SHOUTS[1], 1); return; }
  if (e.code === 'Digit3' || e.code === 'Numpad3') { if (!e.repeat) sendChatMessage(QUICK_SHOUTS[2], 1); return; }
  if (e.code === 'Escape') return;

  if (local.seat >= 0) {
    if (e.repeat) return;
    if (e.code === 'KeyE') { e.preventDefault(); interact(); return; }
    if (e.code === 'Space' || MOVE_CODES.has(e.code)) { e.preventDefault(); requestStand(); }
    return;
  }
  if (MOVE_CODES.has(e.code)) {
    e.preventDefault();
    local.keys.add(e.code);
    return;
  }
  if (e.code === 'KeyE') {
    e.preventDefault();
    if (!e.repeat) interact();
  }
}

function onKeyUp(e) {
  local.keys.delete(e.code);
}

function onCanvasMouseDown(e) {
  if (state.mode !== 'playing' || local.chatOpen || local.helpOpen) return;
  if (document.pointerLockElement === UI.canvas) {
    if (e.button === 0) {
      e.preventDefault();
      interact();
    }
    return;
  }
  if (e.button === 0) {
    e.preventDefault();
    requestLock();
  }
}

// ---------------------------------------------------------------------------
// Invite / copy helpers
// ---------------------------------------------------------------------------
async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fall through to legacy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return !!ok;
  } catch (err) {
    return false;
  }
}

async function copyInvite() {
  if (state.mode !== 'playing') return;
  const code = state.code;
  const url = inviteUrlFor(code);
  if (!isHttpUrl(url)) {
    const ok = await copyTextToClipboard(code);
    showToast(ok
      ? `Room code ${code} copied! To share a clickable link, put this page on a website (https://) first.`
      : `Share room code ${code}. To share a clickable link, put this page on a website (https://) first.`, 4200);
    return;
  }
  const ok = await copyTextToClipboard(url);
  if (ok) showToast(`Invite link copied! Room code: ${code}`, 2400);
  else showToast(`Couldn't copy automatically — share the room code ${code} or the link in your address bar.`, 3200);
}

// ---------------------------------------------------------------------------
// Landing wiring
// ---------------------------------------------------------------------------
function selectTab(which) {
  const host = which === 'host';
  UI.tabHost.classList.toggle('active', host);
  UI.tabJoin.classList.toggle('active', !host);
  UI.tabHost.setAttribute('aria-selected', host ? 'true' : 'false');
  UI.tabJoin.setAttribute('aria-selected', host ? 'false' : 'true');
  UI.hostPane.classList.toggle('hidden', !host);
  UI.joinPane.classList.toggle('hidden', host);
  clearLandingMsg();
}

function persistName() {
  try { localStorage.setItem('cfbbq-name', cleanName(UI.nameInput.value)); } catch (err) { /* ignore */ }
}

function initLanding() {
  try {
    const saved = localStorage.getItem('cfbbq-name');
    if (saved) UI.nameInput.value = cleanName(saved);
  } catch (err) { /* ignore */ }

  UI.nameInput.addEventListener('input', persistName);
  UI.tabHost.addEventListener('click', () => { if (!state.connecting) selectTab('host'); });
  UI.tabJoin.addEventListener('click', () => { if (!state.connecting) selectTab('join'); });
  UI.codeInput.addEventListener('input', () => {
    const pos = UI.codeInput.selectionStart;
    UI.codeInput.value = UI.codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    try { UI.codeInput.setSelectionRange(Math.min(pos, UI.codeInput.value.length), Math.min(pos, UI.codeInput.value.length)); } catch (err) { /* ignore */ }
  });
  UI.codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (!state.connecting) UI.joinBtn.click(); }
  });
  UI.nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (state.connecting) return;
      if (UI.joinPane.classList.contains('hidden')) UI.hostBtn.click(); else UI.joinBtn.click();
    }
  });

  UI.hostBtn.addEventListener('click', async () => {
    if (state.connecting || state.mode !== 'menu') return;
    persistName();
    const voiceWanted = UI.voiceCheck.checked;
    state.connecting = true;
    setLandingBusy(true, 'Opening your campsite…');
    try {
      await startHosting(pendingPlayerName(), voiceWanted);
    } catch (err) {
      if (state.mode === 'menu') {
        setLandingBusy(false);
        if (voiceWanted) releaseVoice();
        updateVoiceHud();
        showLandingMsg(peerErrorMessage(err, 'host'), false);
      }
    }
  });

  UI.joinBtn.addEventListener('click', () => {
    if (state.connecting || state.mode !== 'menu') return;
    persistName();
    startJoining(UI.codeInput.value, UI.voiceCheck.checked);
  });

  // Invite link (?room=CODE)
  const params = new URLSearchParams(location.search);
  const room = normalizeCodeInput(params.get('room') || '');
  if (room && validRoomCode(room)) {
    UI.codeInput.value = room;
    selectTab('join');
    UI.inviteBanner.textContent = `🎉 You're invited to room ${room}! Enter a camp name and hit Join.`;
    UI.inviteBanner.classList.remove('hidden');
  } else {
    selectTab('host');
    if (params.get('room')) {
      selectTab('join');
      showLandingMsg('That invite link is missing a valid room code. Ask the host for the 5-character code.', false);
    }
  }
  if (!UI.nameInput.value) UI.nameInput.focus();
}

function initHudButtons() {
  UI.helpBtn.addEventListener('click', () => openHelp());
  UI.helpCloseX.addEventListener('click', () => closeHelp());
  UI.helpCloseBtn.addEventListener('click', () => closeHelp());
  UI.leaveBtn.addEventListener('click', onLeaveClick);
  UI.copyBtn.addEventListener('click', () => { copyInvite(); });
  UI.sfxBtn.addEventListener('click', () => { toggleSfx(); UI.sfxBtn.blur(); });
  UI.fireworksBtn.addEventListener('click', () => { requestFireworks(); UI.fireworksBtn.blur(); });
  UI.rejoinBtn.addEventListener('click', () => rejoinAfterDrop());
  UI.menuBtn.addEventListener('click', () => {
    releaseVoice();
    teardownConnection();
    location.replace(cleanPageUrl());
  });
  UI.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = UI.chatInput.value;
    closeChat();
    if (text.trim()) sendChatMessage(text, 0);
  });
  UI.chatInput.addEventListener('blur', () => {
    // Clicking elsewhere closes an empty chat box so the player isn't stuck.
    if (local.chatOpen && !UI.chatInput.value) closeChat();
  });
  UI.helpModal.addEventListener('mousedown', (e) => {
    if (e.target === UI.helpModal) closeHelp();
  });
}

// ---------------------------------------------------------------------------
// Rendering loop + boot
// ---------------------------------------------------------------------------
let lastFrameMs = 0;
let worldTime = 0;

function frame() {
  requestAnimationFrame(frame);
  const nowMs = performance.now();
  let dt = (nowMs - lastFrameMs) / 1000;
  lastFrameMs = nowMs;
  if (!Number.isFinite(dt) || dt <= 0) dt = 0.016;
  dt = Math.min(dt, 0.05);
  worldTime += dt;

  if (state.mode === 'playing') {
    updateLocalPlayer(dt, worldTime);
    updatePromptAndTarget();
    updateCharacters(dt, nowMs, worldTime);
    updateLocalHeldView(nowMs, worldTime);
    updateNye();
    updateSpeaking(nowMs);
    updateFireAmbient();
    updateGrillSizzle();
  } else {
    updateMenuCamera(dt);
    if (chars.size > 0) updateCharacters(dt, nowMs, worldTime);
    UI.helpModal.classList.add('hidden');
    UI.lockHint.classList.add('hidden');
    UI.prompt.classList.add('hidden');
    if (local.helpOpen) { local.helpOpen = false; resetLeaveButton(); }
  }
  updateWorld(dt, worldTime);
  renderer.render(scene, camera);
}

function onWindowResize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
}

function boot() {
  makeWorld();
  buildSeats();
  buildTentsAndBanner();
  buildStringLights();
  buildVegetation();
  buildExtras();
  initLocalViewExtras();

  initLanding();
  initHudButtons();

  window.addEventListener('resize', onWindowResize);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearMovementKeys);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', () => { local.locked = false; updateLockHint(); });
  UI.canvas.addEventListener('mousedown', onCanvasMouseDown);
  UI.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearMovementKeys();
  });
  // Stop the host accidentally closing the tab and ending everyone's party.
  window.addEventListener('beforeunload', (e) => {
    if (state.mode === 'playing' && state.role === 'host') {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Test / debugging hook (also handy for tinkering from the console).
  window.__bbq = {
    state, local, voice, world, chars, fireworks, SEATS, GRILL_POS, FIRE_POS, SLOTS: SLOT_OFFSETS, COOK,
    get camera() { return camera; },
    get scene() { return scene; },
    get renderer() { return renderer; },
    computeTarget, interact, performAction, requestStand, startHosting, startJoining, leaveParty,
    hostLeaveParty, triggerHostFireworks, requestFireworks, sendChatMessage, openChat, closeChat, openHelp, closeHelp,
    __sfx: sfx, __loadSfx: loadSfxBuffer, __relayHost: relayHost,
    toggleVoice, setMutedState, updateScoreboard, spawnFireworkBurst,
    teleport(x, z, yaw = local.yaw, pitch = local.pitch) {
      if (local.seat >= 0) return false;
      local.x = x; local.z = z; local.yaw = yaw; local.pitch = pitch;
      return true;
    },
    lookAt(x, y, z) {
      const dx = x - local.x, dz = z - local.z;
      const dy = y - EYE_HEIGHT;
      local.yaw = Math.atan2(-dx, -dz);
      local.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      local.pitch = local.seat >= 0 ? clamp(local.pitch, -0.5, 0.4) : clamp(local.pitch, -1.15, 1.05);
    },
    forceSnapshots() { if (state.role === 'host') hostBroadcastSnapshot(); },
    forceTarget() { updatePromptAndTarget(); return local.target; },
    simLevel(slotIndex, elapsedSec) {
      const s = state.slots[slotIndex];
      if (s) s.t = Date.now() - elapsedSec * 1000;
    },
    win: () => {
      if (state.role === 'host') {
        state.targetMidnight = Date.now() + 1200;
      }
    },
  };

  lastFrameMs = performance.now();
  frame();
}

boot();
