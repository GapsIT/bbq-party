// ---------------------------------------------------------------------------
// HUD helpers — toast, scoreboard, countdown, connection status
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
    name.textContent = p.name + (p.nid === state.myNid ? ' (you)' : '') + (p.nid === state.hostNid ? ' 👑' : '');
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
  UI.playerCount.textContent = `${roster.length} / ${state.capacity || MAX_PLAYERS} online`;
  if (!UI.playersModal.classList.contains('hidden')) renderPlayerList();
}

function renderPlayerList() {
  const roster = Array.from(state.players.values()).sort((a, b) => (a.nid === state.hostNid ? -1 : b.nid === state.hostNid ? 1 : a.nid - b.nid));
  UI.playerList.textContent = '';
  for (const p of roster) {
    const li = document.createElement('li');
    if (p.nid === state.myNid) li.classList.add('me');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = p.name;
    if (p.nid === state.hostNid) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = 'HOST'; nm.appendChild(b); }
    if (state.jukebox && state.jukebox.dj === p.nid) { const b = document.createElement('span'); b.className = 'badge dj'; b.textContent = 'DJ'; nm.appendChild(b); }
    const st = document.createElement('span');
    st.className = 'st';
    st.textContent = p.spot >= 0 ? (SPOTS[p.spot].lie ? (p.sleeping ? '😴 sleeping' : '🛏 lying down') : '🪑 seated') : (p.emote ? '💃 dancing' : `${p.score} pts`);
    const act = document.createElement('span');
    act.className = 'act';
    if (state.role === 'host' && p.nid !== state.myNid && state.jukebox) {
      const dj = document.createElement('button');
      dj.className = 'mini-btn';
      dj.type = 'button';
      dj.textContent = state.jukebox.dj === p.nid ? 'Un-DJ' : 'Make DJ';
      dj.addEventListener('click', () => { jukeboxSend('dj', { nid: p.nid }); });
      act.appendChild(dj);
    }
    li.append(dot, nm, st, act);
    UI.playerList.appendChild(li);
  }
  const jb = state.jukebox;
  UI.roomInfo.textContent = `Room ${state.code} · ${roster.length}/${state.capacity || MAX_PLAYERS} · ${state.isPublic ? 'public' : 'private'} · ${state.transport === 'relay' ? 'relay connection' : state.role === 'host' ? 'you are hosting' : 'direct connection'}`;
}

let nyeCache = { label: '', text: '', hot: null };
function updateNye() {
  let label, text;
  const remaining = state.targetMidnight - serverNow();
  if (state.showActive) {
    label = '🎆 Fireworks!';
    text = 'HAPPY NEW YEAR!';
  } else if (remaining <= 0) {
    label = `🎆 Happy New Year ${newYearFor(state.targetMidnight)}!`;
    text = '00:00:00';
  } else {
    label = `🎆 New Year ${newYearFor(state.targetMidnight)} in`;
    text = formatCountdown(remaining);
  }
  const hot = !!state.showActive;
  if (nyeCache.text !== text) { UI.countdown.textContent = text; nyeCache.text = text; }
  if (nyeCache.label !== label) { UI.nyeLabel.textContent = label; nyeCache.hot = null; UI.nyeLabel.textContent = label; nyeCache.label = label; }
  if (nyeCache.hot !== hot) {
    UI.nyePanel.classList.toggle('celebrating', hot);
    nyeCache.hot = hot;
  }
}

function updateLockHint() {
  const show = state.mode === 'playing' && !local.locked && !local.chatOpen && !local.helpOpen && !local.modal && !isTouchDevice && settings.camMode === 'fps';
  UI.lockHint.classList.toggle('hidden', !show);
}

function updateNetStatus() {
  const el = UI.netStatus;
  el.classList.remove('ok', 'warn', 'bad', 'relay');
  let text = '—';
  if (state.mode === 'reconnecting') { el.classList.add('bad'); text = 'Reconnecting…'; }
  else if (state.mode === 'playing' && state.role === 'host') {
    let relay = 0, p2p = 0;
    for (const p of state.players.values()) if (p.conn) { if (p.conn._isRelayConn) relay++; else p2p++; }
    el.classList.add('ok');
    text = `Hosting · ${p2p} direct${relay ? ` · ${relay} relay` : ''}`;
  } else if (state.mode === 'playing') {
    const rtt = Math.round(state.rtt || 0);
    if (state.transport === 'relay') { el.classList.add('relay'); text = `Relay · ${rtt} ms`; }
    else if (rtt > 450) { el.classList.add('warn'); text = `Direct · ${rtt} ms`; }
    else { el.classList.add('ok'); text = `Direct · ${rtt} ms`; }
  }
  UI.netText.textContent = text;
}

function updateZoneLabel() {
  let best = null, bestD = Infinity;
  for (const z of ZONES) {
    const d = Math.hypot(local.x - z.x, local.z - z.z) - z.r;
    if (d < bestD) { bestD = d; best = z; }
  }
  UI.zoneLabel.textContent = best && bestD < 4 ? best.name : '';
}

function enterGameUI() {
  UI.landing.classList.add('hidden');
  UI.hud.classList.remove('hidden');
  UI.roomCodeHud.textContent = state.code;
  UI.fireworksBtn.classList.remove('hidden');
  UI.endModal.classList.add('hidden');
  UI.reconnectOverlay.classList.add('hidden');
  closeModal(true);
  UI.chatForm.classList.add('hidden');
  UI.chatHint.classList.remove('hidden');
  UI.prompt.classList.add('hidden');
  UI.toast.classList.remove('show');
  UI.leaveBtn.textContent = state.role === 'host' ? 'End party for everyone' : 'Leave party';
  UI.handoverBtn.classList.toggle('hidden', state.role !== 'host');
  UI.chatLog.textContent = '';
  UI.chatInput.value = '';
  local.chatOpen = false;
  local.helpOpen = false;
  local.locked = false;
  local.target = null;
  local.promptKey = '';
  local.photoMode = false;
  UI.photoUI.classList.add('hidden');
  UI.hud.classList.remove('photo');
  nyeCache = { label: '', text: '', hot: null };
  updateScoreboard();
  updateVoiceHud();
  updateNye();
  updateLockHint();
  updateFireAmbient();
  updateGrillSizzle();
  updateNetStatus();
  if (state.jukebox) renderJukeboxUI();
  applySettings();
}

// ---------------------------------------------------------------------------
// Local player: movement, camera, sitting
// ---------------------------------------------------------------------------
// Camera look direction and eye position, derived from yaw/pitch so they are
// correct even when the render loop has not run yet (background tab, tests).
function viewDir() {
  const cp = Math.cos(local.pitch);
  return { x: -Math.sin(local.camYaw) * cp, y: Math.sin(local.pitch), z: -Math.cos(local.camYaw) * cp };
}
function eyePos() {
  if (settings.camMode === 'fps' || local.seat >= 0 && SPOTS[local.seat].lie) {
    return { x: local.x, y: (local.seat >= 0 ? SPOTS[local.seat].eye : EYE_HEIGHT) + local.y, z: local.z };
  }
  const headY = EYE_HEIGHT - 0.25 + local.y;
  const cp = Math.cos(local.pitch), sp = Math.sin(local.pitch);
  const d = camDistance();
  return { x: local.x + Math.sin(local.camYaw) * cp * d, y: Math.max(0.35, headY - sp * d + 0.1), z: local.z + Math.cos(local.camYaw) * cp * d };
}

function clearMovementKeys() {
  local.keys.clear();
  local.moving = false;
  if (local.look) { local.look.joyX = 0; local.look.joyY = 0; }
}

function camDistance() {
  return local.camDist || 3.4;
}

// Third-person: pull the camera in when something solid is between it and us.
const _camRay = new THREE.Raycaster();
function placeThirdPersonCamera(targetDist) {
  const headY = EYE_HEIGHT - 0.25 + local.y;
  const cp = Math.cos(local.pitch), sp = Math.sin(local.pitch);
  const dir = { x: Math.sin(local.camYaw) * cp, y: -sp, z: Math.cos(local.camYaw) * cp }; // from head toward camera
  let dist = targetDist;
  if (world.camOccluders && world.camOccluders.length) {
    _camRay.set(new THREE.Vector3(local.x, headY, local.z), new THREE.Vector3(dir.x, dir.y, dir.z).normalize());
    _camRay.far = targetDist + 0.3;
    const hits = _camRay.intersectObjects(world.camOccluders, false);
    if (hits.length && hits[0].distance < dist) dist = Math.max(0.6, hits[0].distance - 0.25);
  }
  const cx = local.x + dir.x * dist;
  const cz = local.z + dir.z * dist;
  const cy = headY + dir.y * dist + 0.1;
  camera.position.set(cx, Math.max(0.35, cy), cz);
  camera.rotation.set(local.pitch, local.camYaw, 0, 'YXZ');
}

function updateLocalPlayer(dt, time) {
  const me = state.players.get(state.myNid);
  if (!me) return;

  if (local.seat >= 0) {
    const spot = SPOTS[local.seat];
    local.x = spot.x;
    local.z = spot.z;
    local.moving = false;
    local.y = 0; local.vy = 0; local.grounded = true;
    local.moveBlend = damp(local.moveBlend, 0, 8, dt);
    const lie = spot.lie;
    local.pitch = clamp(local.pitch, lie ? -0.6 : -0.5, lie ? 1.25 : 0.4);
    // Lying down: look up at the stars (default), free to look around.
    if (lie && !local.lookTouchedLie) local.pitch = damp(local.pitch, 0.95, 3, dt);
    const breathe = Math.sin(time * (local.sleeping ? 0.9 : 1.25)) * 0.006;
    if (settings.camMode === 'fps' || lie) {
      camera.position.set(spot.x, spot.eye + breathe, spot.z);
      camera.rotation.set(local.pitch, local.yaw, 0, 'YXZ');
    } else {
      placeThirdPersonCamera(2.6);
    }
    local.yaw = local.camYaw;
  } else {
    const k = local.keys;
    let f = ((k.has('KeyW') || k.has('ArrowUp')) ? 1 : 0) - ((k.has('KeyS') || k.has('ArrowDown')) ? 1 : 0);
    let r = ((k.has('KeyD') || k.has('ArrowRight')) ? 1 : 0) - ((k.has('KeyA') || k.has('ArrowLeft')) ? 1 : 0);
    if (local.look && (local.look.joyX || local.look.joyY)) {
      f = -local.look.joyY;
      r = local.look.joyX;
      const m = Math.hypot(f, r);
      if (m > 1) { f /= m; r /= m; }
    }
    const hasInput = (f !== 0 || r !== 0) && me.canMove !== false;
    if (hasInput) {
      const sy = Math.sin(local.camYaw), cy = Math.cos(local.camYaw);
      let dx = -sy * f + cy * r;
      let dz = -cy * f - sy * r;
      const len = Math.hypot(dx, dz) || 1;
      const speed = (local.sprint && f > 0 ? SPRINT_SPEED : WALK_SPEED);
      const analog = isTouchDevice ? Math.min(1, Math.hypot(f, r)) : 1;
      const dist = speed * dt * (0.35 + 0.65 * analog);
      dx = (dx / len) * dist;
      dz = (dz / len) * dist;
      const [nx, nz] = moveWithCollisions(local.x, local.z, dx, dz);
      local.x = nx;
      local.z = nz;
      // Character faces where it walks (third-person); in first-person it faces the camera.
      if (settings.camMode === 'tps') local.yaw = dampAngle(local.yaw, Math.atan2(-dx, -dz), 12, dt);
      else local.yaw = local.camYaw;
      if (local.dance) stopDance();
    } else if (settings.camMode === 'fps') {
      local.yaw = local.camYaw;
    }
    local.moving = hasInput;
    local.sprinting = hasInput && local.sprint;
    local.moveBlend = damp(local.moveBlend, hasInput ? 1 : 0, 9, dt);
    if (hasInput) local.bobPhase += dt * (local.sprint ? 13.4 : 10.6); else local.bobPhase = 0;
    // Jump
    if (local.jumpQueued && local.grounded && me.canMove !== false) {
      local.vy = JUMP_VY;
      local.grounded = false;
      playSfx('jump');
    }
    local.jumpQueued = false;
    if (!local.grounded) {
      local.y += local.vy * dt;
      local.vy -= GRAVITY * dt;
      if (local.y <= 0) { local.y = 0; local.vy = 0; local.grounded = true; playSfx('land'); }
    }
    local.pitch = clamp(local.pitch, -1.15, 1.05);
    if (local.locked || local.look.dragging || isTouchDevice || local.modal) { /* look handled by input */ }
    if (settings.camMode === 'fps') {
      const bobY = local.moving ? Math.sin(local.bobPhase * 2) * 0.028 * local.moveBlend : 0;
      const bobX = local.moving ? Math.cos(local.bobPhase) * 0.022 * local.moveBlend : 0;
      camera.position.set(local.x, EYE_HEIGHT + local.y + bobY + (local.moving ? Math.abs(Math.sin(local.bobPhase)) * 0.018 : 0), local.z);
      camera.rotation.set(local.pitch, local.camYaw, 0, 'YXZ');
      camera.rotation.z = -bobX * 0.25;
    } else {
      placeThirdPersonCamera(camDistance());
    }
  }
  if (local.seat >= 0) local.lookTouchedLie = false;

  // Keep our own record current for snapshots, tags and UI.
  me.x = local.x;
  me.z = local.z;
  me.yaw = local.yaw;
  me.seat = local.seat;
  me.spot = local.seat;
  me.sleeping = !!local.sleeping;
  me.pose = localPoseCode();
  me.emote = local.dance || 0;
  me.balloon = local.balloon == null ? -1 : local.balloon;
  me.spk = state.role === 'host' ? !!me.speaking : !!me.spk;
  me.voiceOn = !!(voice.micStream || voice.connected);
  if (state.role === 'host') {
    me.speaking = !!local.speaking;
    me.spk = !!me.speaking;
  }
}

function updateMenuCamera(dt) {
  local.menuT += dt;
  const a = local.menuT * 0.065 + 0.55;
  const rad = 15.2 + Math.sin(local.menuT * 0.11) * 1.6;
  camera.position.set(-0.2 + Math.cos(a) * rad, 4.7 + Math.sin(local.menuT * 0.19) * 0.55, -1.6 + Math.sin(a) * rad);
  camera.lookAt(-0.1, 1.25, -3.0);
}

function stopDance() {
  if (!local.dance) return;
  local.dance = 0;
  performAction('dance', { e: 0 });
}

// ---------------------------------------------------------------------------
// Interaction dispatch — targets come from the registry in 10-interact.js
// ---------------------------------------------------------------------------
function performAction(a, extra = {}) {
  if (state.mode !== 'playing') return;
  if (state.role === 'host') {
    hostSyncLocalPlayer();
    hostHandleAction(state.myNid, { t: 'a', a, ...extra });
  } else {
    // Flush our latest position first (ordered channel) so distance checks use it.
    const pose = localPoseCode();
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
  if (state.mode !== 'playing' || local.chatOpen || local.modal || local.photoMode) return;
  // An invitation on screen wins over world targets.
  if (local.invite && local.invite.kind !== 'food') { acceptInvite(); return; }
  const tg = computeTarget();
  if (!tg) return;
  if (tg.blocked) {
    playSfx('bad');
    if (tg.sub) showToast(tg.sub, 1800);
    return;
  }
  if (typeof tg.run === 'function') tg.run(tg, !!local.altInteract);
  local.altInteract = false;
}

function updatePromptAndTarget() {
  const tg = state.mode === 'playing' && !local.photoMode ? computeTarget() : null;
  local.target = tg ? { type: tg.type, slot: tg.slot, seat: tg.seat, grill: tg.grill, blocked: !!tg.blocked, id: tg.id } : null;
  const key = tg ? [tg.type, tg.id, tg.text, tg.sub, tg.blocked ? 1 : 0, tg.keyLabel || 'E'].join('|') : '';
  const showBar = !!(tg && tg.bar != null);
  if (key !== local.promptKey || showBar) {
    local.promptKey = key;
    if (!tg) {
      UI.prompt.classList.add('hidden');
      return;
    }
    UI.prompt.classList.remove('hidden');
    UI.prompt.classList.toggle('blocked', !!tg.blocked);
    UI.promptKey.textContent = tg.keyLabel || (isTouchDevice ? 'E' : (tg.blocked ? '✋' : 'E'));
    UI.promptText.textContent = tg.text;
    if (tg.sub) {
      UI.promptSub.textContent = tg.sub;
      UI.promptSub.classList.remove('hidden');
    } else {
      UI.promptSub.classList.add('hidden');
    }
    UI.promptBar.classList.toggle('hidden', !showBar);
  }
  if (showBar) UI.promptBarFill.style.width = Math.round(clamp(tg.bar, 0, 1) * 100) + '%';
}

// ---------------------------------------------------------------------------
// Modals — one open at a time; gameplay input pauses while one is open
// ---------------------------------------------------------------------------
const MODAL_EL = {
  help: 'helpModal', settings: 'settingsModal', players: 'playersModal', laptop: 'laptopModal', wish: 'wishModal', emotes: 'emoteModal',
};
function openModal(name) {
  if (state.mode !== 'playing' && !(state.mode === 'reconnecting' && name === 'players')) return;
  if (local.modal && local.modal !== name) closeModal(true);
  local.modal = name;
  local.helpOpen = name === 'help';
  clearMovementKeys();
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (err) { /* ignore */ } }
  const el = UI[MODAL_EL[name]];
  if (el) el.classList.remove('hidden');
  if (name === 'help') resetLeaveButton();
  if (name === 'players') renderPlayerList();
  if (name === 'settings') renderSettings();
  if (name === 'emotes') renderEmotes();
  if (name === 'wish') renderWishList();
  updateLockHint();
}
function closeModal(force = false) {
  if (!local.modal) return;
  const name = local.modal;
  local.modal = '';
  local.helpOpen = false;
  const el = UI[MODAL_EL[name]];
  if (el) el.classList.add('hidden');
  if (name === 'help') resetLeaveButton();
  if (UI.chatInput.blur) UI.chatInput.blur();
  updateLockHint();
  void force;
}
function toggleModal(name) {
  if (local.modal === name) closeModal();
  else openModal(name);
}

// ---------------------------------------------------------------------------
// Invitations (food offers, high-five, handshake, hug, RPS)
// ---------------------------------------------------------------------------
function showInviteBar(text) {
  UI.inviteText.textContent = text;
  UI.inviteBar.classList.remove('hidden');
}
function hideInviteBar() {
  UI.inviteBar.classList.add('hidden');
}
function updateInviteBar() {
  if (local.invite && performance.now() - local.inviteAt > 15000) {
    declineInvite(true);
  }
}
function acceptInvite() {
  const inv = local.invite;
  if (!inv) return;
  local.invite = null;
  hideInviteBar();
  if (inv.kind === 'food') performAction('accept', { from: inv.from });
  else socialSend({ t: 'soc', a: 'accept', k: inv.kind, from: inv.from });
}
function declineInvite(silent = false) {
  const inv = local.invite;
  if (!inv) return;
  local.invite = null;
  hideInviteBar();
  if (!silent) {
    if (inv.kind === 'food') socialSend({ t: 'soc', a: 'cancel' }); // host clears the offer on timeout
    else socialSend({ t: 'soc', a: 'decline', k: inv.kind, to: inv.from });
  }
}

// ---------------------------------------------------------------------------
// Chat + quick shouts + voice toggle + sound toggle
// ---------------------------------------------------------------------------
const QUICK_SHOUTS = ['Cheers! 🍻', 'Happy New Year! 🎆', 'Yum! 😋', 'Let’s dance! 💃', 'GG! 🎉'];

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
  if (state.mode !== 'playing' || local.chatOpen || local.modal) return;
  local.chatOpen = true;
  clearMovementKeys();
  UI.chatForm.classList.remove('hidden');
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

function closeHelp() { if (local.modal === 'help') closeModal(); }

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
function onHandoverClick() {
  if (!UI.handoverBtn.classList.contains('confirm')) {
    UI.handoverBtn.classList.add('confirm');
    UI.handoverBtn.textContent = 'Click again to hand over & leave';
    setTimeout(() => { UI.handoverBtn.classList.remove('confirm'); UI.handoverBtn.textContent = 'Hand over host & leave'; }, 3200);
    return;
  }
  closeModal(true);
  hostHandOver();
}

function toggleSfx() {
  local.sfxOn = !local.sfxOn;
  settings.sfxOn = local.sfxOn;
  saveSettings();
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
  if (state.mode !== 'playing' || local.chatOpen || local.modal || isTouchDevice) return;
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

function applyLook(dx, dy) {
  const sens = 0.0022 * (settings.sens || 1);
  local.camYaw -= dx * sens;
  if (local.camYaw > Math.PI) local.camYaw -= Math.PI * 2;
  else if (local.camYaw < -Math.PI) local.camYaw += Math.PI * 2;
  const invert = settings.invertY ? -1 : 1;
  local.pitch -= dy * sens * invert;
  const lie = local.seat >= 0 && SPOTS[local.seat].lie;
  if (lie) local.lookTouchedLie = true;
  local.pitch = lie ? clamp(local.pitch, -0.6, 1.25) : local.seat >= 0 ? clamp(local.pitch, -0.5, 0.4) : clamp(local.pitch, -1.15, 1.05);
}

function onMouseMove(e) {
  if (!local.locked || state.mode !== 'playing' || local.chatOpen || local.modal) return;
  const mx = clamp(e.movementX || 0, -140, 140);
  const my = clamp(e.movementY || 0, -140, 140);
  applyLook(mx, my);
}

const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

function onKeyDown(e) {
  if (state.mode !== 'playing') {
    if (state.mode === 'menu' && e.key === 'Enter') {
      const target = UI.joinPane.classList.contains('hidden') ? UI.hostBtn : UI.joinBtn;
      if (document.activeElement === UI.nameInput) { e.preventDefault(); target.click(); }
      else if (document.activeElement === UI.codeInput) { e.preventDefault(); UI.joinBtn.click(); }
    }
    if (state.mode === 'reconnecting' && e.key === 'Escape') { /* leave the overlay alone */ }
    return;
  }
  const tag = e.target && e.target.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (local.chatOpen) {
    if (e.key === 'Escape') { e.preventDefault(); closeChat(); }
    return;
  }
  if (typing) return;
  if (local.modal) {
    if (e.code === 'Escape' || e.code === 'KeyH' && local.modal === 'help' || (e.code === 'KeyJ' && local.modal === 'laptop') || (e.code === 'KeyB' && local.modal === 'emotes') || (e.code === 'KeyG' && local.modal === 'activities')) {
      e.preventDefault();
      closeModal();
    }
    if (e.code === 'KeyY' && local.invite) { e.preventDefault(); acceptInvite(); }
    if (e.code === 'KeyN' && local.invite) { e.preventDefault(); declineInvite(); }
    return;
  }
  if (e.code === 'KeyY' && local.invite) { e.preventDefault(); acceptInvite(); return; }
  if (e.code === 'KeyN' && local.invite) { e.preventDefault(); declineInvite(); return; }
  if (e.code === 'Enter' || e.code === 'KeyT') { e.preventDefault(); openChat(); return; }
  if (e.code === 'KeyH') { e.preventDefault(); openModal('help'); return; }
  if (e.code === 'KeyM') { e.preventDefault(); toggleSfx(); return; }
  if (e.code === 'KeyV') { e.preventDefault(); if (!e.repeat) toggleVoice(); return; }
  if (e.code === 'KeyF') {
    e.preventDefault();
    if (e.repeat) return;
    requestFireworks();
    return;
  }
  if (e.code === 'KeyB') { e.preventDefault(); if (!e.repeat) toggleModal('emotes'); return; }
  if (e.code === 'KeyJ') { e.preventDefault(); if (!e.repeat) { if (local.modal === 'laptop') closeModal(); else openLaptop(); } return; }
  if (e.code === 'KeyG') { e.preventDefault(); if (!e.repeat) toggleActivityPanel(); return; }
  if (e.code === 'KeyP') { e.preventDefault(); if (!e.repeat) { if (local.photoMode) snapPhoto(); else toggleModal('players'); } return; }
  if (e.code === 'KeyO') { e.preventDefault(); if (!e.repeat) toggleModal('settings'); return; }
  if (e.code === 'KeyC') { e.preventDefault(); if (!e.repeat) toggleCameraMode(); return; }
  if (e.code === 'Escape') {
    if (local.photoMode) { e.preventDefault(); exitPhotoMode(); }
    return;
  }
  if (e.code === 'Digit1' || e.code === 'Numpad1') { if (!e.repeat) sendChatMessage(QUICK_SHOUTS[0], 1); return; }
  if (e.code === 'Digit2' || e.code === 'Numpad2') { if (!e.repeat) sendChatMessage(QUICK_SHOUTS[1], 1); return; }
  if (e.code === 'Digit3' || e.code === 'Numpad3') { if (!e.repeat) sendChatMessage(QUICK_SHOUTS[2], 1); return; }
  if (e.code === 'Digit4' || e.code === 'Numpad4') { if (!e.repeat) sendChatMessage(QUICK_SHOUTS[3], 1); return; }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { local.sprint = true; return; }

  if (local.seat >= 0) {
    if (e.repeat) return;
    if (e.code === 'KeyE') { e.preventDefault(); local.altInteract = e.shiftKey; interact(); return; }
    if (e.code === 'Space' || MOVE_CODES.has(e.code)) { e.preventDefault(); requestStand(); }
    return;
  }
  if (MOVE_CODES.has(e.code)) {
    e.preventDefault();
    local.keys.add(e.code);
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) local.jumpQueued = true;
    return;
  }
  if (e.code === 'KeyE') {
    e.preventDefault();
    if (!e.repeat) { local.altInteract = e.shiftKey; interact(); }
  }
}

function onKeyUp(e) {
  local.keys.delete(e.code);
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') local.sprint = local.touchSprint === true;
}

function onCanvasMouseDown(e) {
  if (state.mode !== 'playing' || local.chatOpen || local.modal) return;
  if (local.photoMode) return;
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

function toggleCameraMode() {
  settings.camMode = settings.camMode === 'fps' ? 'tps' : 'fps';
  if (isTouchDevice && settings.camMode === 'fps') { /* allowed: first-person on phones works with touch look too */ }
  saveSettings();
  applySettings();
  showToast(settings.camMode === 'fps' ? 'First-person camera' : 'Third-person camera', 1200);
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function applySettings() {
  local.sfxOn = settings.sfxOn !== false;
  UI.sfxBtn.textContent = local.sfxOn ? '🔊' : '🔇';
  document.body.classList.toggle('touch', isTouchDevice);
  document.body.classList.toggle('joy-right', isTouchDevice && settings.joySide === 'right');
  document.documentElement.style.setProperty('--ui-scale', String(settings.uiScale || 1));
  if (isTouchDevice) {
    UI.touchUI.classList.remove('hidden');
    document.querySelectorAll('.tbtn').forEach((b) => { b.style.transform = ''; });
    UI.joyBase.style.transform = `scale(${settings.uiScale || 1})`;
  } else {
    UI.touchUI.classList.add('hidden');
  }
  UI.fpsBadge.classList.toggle('hidden', !settings.showFps);
  setMusicVolume(settings.musicVol != null ? settings.musicVol : 70, local.musicMuted);
  if (typeof applyQuality === 'function') applyQuality(settings.quality);
  if (isTouchDevice && settings.camMode === 'fps' && !local._camWarned) {
    local._camWarned = true;
  }
  // Sync the form
  UI.setSens.value = String(settings.sens);
  UI.setInvert.checked = !!settings.invertY;
  UI.setCam.value = settings.camMode;
  UI.setQuality.value = settings.quality;
  UI.setJoySide.value = settings.joySide;
  UI.setUiScale.value = String(settings.uiScale);
  UI.setFps.checked = !!settings.showFps;
  UI.setUiScale.disabled = false;
}

function renderSettings() {
  applySettings();
  const st = state.stats;
  UI.netDetails.textContent = [
    `role: ${state.role || '-'}   transport: ${state.transport || '-'}   rtt: ${Math.round(state.rtt || 0)} ms`,
    `room: ${state.code || '-'}   capacity: ${state.capacity}   tick: ${state.tick}`,
    `messages  sent: ${st.sent}  recv: ${st.recv}`,
    `sequence  out: ${state.outSeq}  in: ${state.inSeq}`,
    `protocol: v${PROTOCOL}   secure: ${window.isSecureContext ? 'yes' : 'no'}`,
    '',
    ...state.netLog.slice(-14).map((l) => `${new Date(l.t).toLocaleTimeString()}  ${l.kind}  ${l.detail}`),
  ].join('\n');
}

function initSettingsUI() {
  UI.setSens.addEventListener('input', () => { settings.sens = Number(UI.setSens.value); saveSettings(); });
  UI.setInvert.addEventListener('change', () => { settings.invertY = UI.setInvert.checked; saveSettings(); });
  UI.setCam.addEventListener('change', () => { settings.camMode = UI.setCam.value; saveSettings(); applySettings(); });
  UI.setQuality.addEventListener('change', () => { settings.quality = UI.setQuality.value; saveSettings(); applyQuality(settings.quality); });
  UI.setJoySide.addEventListener('change', () => { settings.joySide = UI.setJoySide.value; saveSettings(); applySettings(); });
  UI.setUiScale.addEventListener('input', () => { settings.uiScale = Number(UI.setUiScale.value); saveSettings(); applySettings(); });
  UI.setFps.addEventListener('change', () => { settings.showFps = UI.setFps.checked; saveSettings(); applySettings(); });
  UI.settingsClose.addEventListener('click', () => closeModal());
  UI.settingsCloseBtn.addEventListener('click', () => closeModal());
}

// ---------------------------------------------------------------------------
// Photo mode
// ---------------------------------------------------------------------------
function enterPhotoMode(groupCountdown = 0) {
  if (state.mode !== 'playing' || local.photoMode) return;
  closeModal(true);
  closeChat();
  local.photoMode = true;
  local.photoDist = camDistance();
  clearMovementKeys();
  if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (err) { /* ignore */ } }
  UI.photoUI.classList.remove('hidden');
  UI.hud.classList.add('photo');
  if (groupCountdown > 0) {
    let n = groupCountdown;
    UI.photoCount.classList.remove('hidden');
    UI.photoCount.textContent = String(n);
    local.photoTimer = setInterval(() => {
      n--;
      if (n <= 0) {
        clearInterval(local.photoTimer);
        UI.photoCount.classList.add('hidden');
        snapPhoto();
        setTimeout(() => { if (local.photoMode) exitPhotoMode(); }, 1200);
      } else {
        UI.photoCount.textContent = String(n);
        playSfx('ui');
      }
    }, 1000);
  }
}
function exitPhotoMode() {
  if (!local.photoMode) return;
  local.photoMode = false;
  if (local.photoTimer) clearInterval(local.photoTimer);
  UI.photoUI.classList.add('hidden');
  UI.hud.classList.remove('photo');
  updateLockHint();
}
function snapPhoto() {
  if (!local.photoMode) return;
  playSfx('shutter');
  renderer.render(scene, camera);
  UI.canvas.toBlob((blob) => {
    if (!blob) { showToast('Could not save the photo.', 2000); return; }
    const name = `bbq-party-${state.code}-${Date.now()}.png`;
    const file = new File([blob], name, { type: 'image/png' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'GAPS IT BBQ Party' }).catch(() => {});
    }
    showToast('📸 Photo saved!', 1800);
  }, 'image/png');
}
function updatePhotoMode(dt) {
  if (!local.photoMode) return;
  // Orbit around the player; wheel / pinch zooms.
  local.yaw = local.camYaw;
  placeThirdPersonCamera(local.photoDist || 3.4);
  void dt;
}
function applyGroupEvent(msg) {
  if (msg.a === 'photo') {
    addSystemLine('📸 Group photo! Everyone look at the camera…', 'good');
    playSfx('ui');
    enterPhotoMode(3);
  } else if (msg.a === 'confetti') {
    spawnConfetti(local.x, 2.2, local.z, 160, 1.6);
    playSfx('pop');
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
  if (!host) refreshLobby();
}

function persistName() {
  try { localStorage.setItem('cfbbq-name', cleanName(UI.nameInput.value)); } catch (err) { /* ignore */ }
}

let lobbyBusy = false;
async function refreshLobby() {
  if (lobbyBusy || state.connecting) return;
  lobbyBusy = true;
  UI.lobbyNote.textContent = 'Looking for public parties…';
  UI.lobbyList.textContent = '';
  let rooms = [];
  try { rooms = await relayListPublicRooms(3000); } catch (err) { rooms = []; }
  lobbyBusy = false;
  if (UI.joinPane.classList.contains('hidden')) return;
  UI.lobbyList.textContent = '';
  if (!rooms.length) {
    UI.lobbyNote.textContent = 'No public parties right now — ask a friend for a room code, or host your own!';
    return;
  }
  UI.lobbyNote.textContent = '';
  for (const r of rooms.slice(0, 8)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lobby-item';
    const nm = document.createElement('span');
    nm.className = 'li-name';
    nm.textContent = `${r.host}'s party`;
    const sub = document.createElement('span');
    sub.className = 'li-sub';
    sub.textContent = `${r.n}/${r.max}${r.act ? ' · ' + r.act : ''}`;
    const code = document.createElement('span');
    code.className = 'li-code';
    code.textContent = r.code;
    const n = document.createElement('span');
    n.className = 'li-n';
    n.textContent = `${r.n} 👥`;
    nm.appendChild(sub);
    b.append(nm, code, n);
    b.addEventListener('click', () => {
      if (state.connecting || state.mode !== 'menu') return;
      persistName();
      startJoining(r.code, UI.voiceCheck.checked);
    });
    UI.lobbyList.appendChild(b);
  }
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
  UI.lobbyRefresh.addEventListener('click', () => refreshLobby());

  UI.hostBtn.addEventListener('click', async () => {
    if (state.connecting || state.mode !== 'menu') return;
    persistName();
    const voiceWanted = UI.voiceCheck.checked;
    state.connecting = true;
    setLandingBusy(true, null);
    showLandingMsg('Opening your campsite…', true);
    try {
      await startHosting(pendingPlayerName(), voiceWanted, {
        capacity: Number(UI.capacitySelect.value) || MAX_PLAYERS,
        isPublic: UI.publicCheck.checked,
      });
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
  if (!isTouchDevice && !UI.nameInput.value) UI.nameInput.focus();
}

function initHudButtons() {
  UI.helpBtn.addEventListener('click', () => openModal('help'));
  UI.helpCloseX.addEventListener('click', () => closeHelp());
  UI.helpCloseBtn.addEventListener('click', () => closeHelp());
  UI.leaveBtn.addEventListener('click', onLeaveClick);
  UI.handoverBtn.addEventListener('click', onHandoverClick);
  UI.copyBtn.addEventListener('click', () => { copyInvite(); });
  UI.sfxBtn.addEventListener('click', () => { toggleSfx(); UI.sfxBtn.blur(); });
  UI.fireworksBtn.addEventListener('click', () => { requestFireworks(); UI.fireworksBtn.blur(); });
  UI.rejoinBtn.addEventListener('click', () => rejoinAfterDrop());
  UI.reconnectCancel.addEventListener('click', () => cancelReconnect());
  UI.menuBtn.addEventListener('click', () => {
    releaseVoice();
    teardownConnection();
    location.replace(cleanPageUrl());
  });
  UI.playersBtn.addEventListener('click', () => toggleModal('players'));
  UI.playersClose.addEventListener('click', () => closeModal());
  UI.settingsBtn.addEventListener('click', () => toggleModal('settings'));
  UI.musicBtn.addEventListener('click', () => openLaptop());
  UI.activityBtn.addEventListener('click', () => toggleActivityPanel());
  UI.mbOpen.addEventListener('click', () => openLaptop());
  UI.mbEnable.addEventListener('click', () => jukeboxUnblock());
  UI.mbMute.addEventListener('click', () => toggleMusicMute());
  UI.lpMute.addEventListener('click', () => toggleMusicMute());
  UI.mbVol.addEventListener('input', () => setMusicVolume(Number(UI.mbVol.value)));
  UI.lpVol.addEventListener('input', () => setMusicVolume(Number(UI.lpVol.value)));
  UI.lpClose.addEventListener('click', () => closeModal());
  UI.lpPlay.addEventListener('click', () => { if (!jukeboxCanControl()) { showToast('Only the host or the DJ can control playback — you can request songs!', 2400); return; } jukeboxSend(state.jukebox && state.jukebox.playing ? 'pause' : 'play'); });
  UI.lpNext.addEventListener('click', () => jukeboxSend('skip', { i: 0 }));
  UI.lpPrev.addEventListener('click', () => jukeboxSend('prev'));
  UI.lpVoteSkip.addEventListener('click', () => jukeboxSend('vote'));
  UI.lpUrlForm.addEventListener('submit', (e) => { e.preventDefault(); submitJukeboxUrl(); });
  UI.inviteAccept.addEventListener('click', () => acceptInvite());
  UI.inviteDecline.addEventListener('click', () => declineInvite());
  UI.wishClose.addEventListener('click', () => closeModal());
  UI.wishForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = UI.wishInput.value.trim();
    if (!text) return;
    UI.wishInput.value = '';
    if (state.role === 'host') hostHandleWish(state.myNid, { text });
    else sendToHost({ t: 'wish', text });
  });
  UI.emoteClose.addEventListener('click', () => closeModal());
  UI.photoShutter.addEventListener('click', () => snapPhoto());
  UI.photoExit.addEventListener('click', () => exitPhotoMode());
  for (const m of ['helpModal', 'settingsModal', 'playersModal', 'laptopModal', 'wishModal', 'emoteModal']) {
    UI[m].addEventListener('mousedown', (e) => { if (e.target === UI[m]) closeModal(); });
  }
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
  initSettingsUI();
  initTouchControls();
}

function renderWishList() {
  if (!UI.wishList) return;
  UI.wishList.textContent = '';
  const list = (state.wishes || []).slice().reverse();
  if (!list.length) {
    const li = document.createElement('li');
    li.textContent = 'No wishes yet — be the first to post one! 🌠';
    li.style.fontStyle = 'italic';
    UI.wishList.appendChild(li);
    return;
  }
  for (const w of list) {
    const li = document.createElement('li');
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = `🌠 ${w.nm || 'Someone'}`;
    li.appendChild(who);
    li.appendChild(document.createTextNode(w.text || ''));
    UI.wishList.appendChild(li);
  }
}

function renderEmotes() {
  UI.emoteGrid.textContent = '';
  const items = [
    ...DANCES.map((d, i) => ({ ic: ['💃', '🤖', '🕺', '👋'][i], label: d, kind: 'dance', e: i + 1 })),
    { ic: '🙋', label: 'Wave', kind: 'act', e: 'wave' },
    { ic: '🙌', label: 'Cheer', kind: 'act', e: 'cheer' },
    { ic: '🎉', label: 'Celebrate', kind: 'act', e: 'cheer2' },
    { ic: '🤸', label: 'Jump', kind: 'act', e: 'jump' },
    { ic: '🎈', label: 'Balloon', kind: 'balloon' },
    { ic: '🎊', label: 'Party popper', kind: 'act', e: 'pop' },
    { ic: '📸', label: 'Photo mode', kind: 'photo' },
    { ic: '🛑', label: 'Stop dancing', kind: 'dance', e: 0 },
  ];
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emote-btn' + (it.kind === 'dance' && local.dance === it.e ? ' on' : '');
    const ic = document.createElement('span');
    ic.className = 'ic';
    ic.textContent = it.ic;
    b.appendChild(ic);
    b.appendChild(document.createTextNode(it.label));
    b.addEventListener('click', () => {
      if (it.kind === 'dance') { local.dance = it.e; performAction('dance', { e: it.e }); closeModal(); }
      else if (it.kind === 'act') { performAction('emote', { e: it.e }); closeModal(); }
      else if (it.kind === 'balloon') { performAction('balloon', { c: Math.floor(Math.random() * 8) }); closeModal(); }
      else if (it.kind === 'photo') { closeModal(); enterPhotoMode(0); }
    });
    UI.emoteGrid.appendChild(b);
  }
}

// ---------------------------------------------------------------------------
// Rendering loop + perf
// ---------------------------------------------------------------------------
let lastFrameMs = 0;
let worldTime = 0;
let lastAmbientAt = 0;
let lastHudAt = 0;
const perf = { fps: 60, frames: 0, acc: 0, lastAdapt: 0, lowSince: 0, highSince: 0 };

function perfFrame(nowMs, dt) {
  perf.frames++;
  perf.acc += dt;
  if (perf.acc >= 0.5) {
    perf.fps = perf.frames / perf.acc;
    perf.frames = 0;
    perf.acc = 0;
    if (settings.showFps) {
      const inf = renderer.info;
      UI.fpsBadge.textContent = `${perf.fps.toFixed(0)} fps · ${inf.render.calls} calls · ${(inf.render.triangles / 1000).toFixed(0)}k tris · ${state.players.size} players`;
    }
    // Adaptive quality: step down when sustained < 38 fps, back up when > 56 fps.
    if (settings.quality === 'auto' && typeof autoQualitySample === 'function') autoQualitySample(perf.fps, nowMs);
  }
}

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
    if (nowMs - lastAmbientAt > 250) { updateFireAmbient(); updateGrillSizzle(); lastAmbientAt = nowMs; }
    updateJukebox();
    updateActivityLocal(dt, nowMs);
    updateTouchUI();
    updateInviteBar();
    updatePhotoMode(dt);
    if (nowMs - lastHudAt > 1000) {
      lastHudAt = nowMs;
      updateNetStatus();
      updateZoneLabel();
      if (state.role === 'host') hostLobbyTick();
    }
  } else if (state.mode === 'reconnecting' || state.mode === 'ended') {
    updateCharacters(dt, nowMs, worldTime);
    if (state.mode === 'ended') { UI.prompt.classList.add('hidden'); UI.lockHint.classList.add('hidden'); }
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
  perfFrame(nowMs, dt);
}

function onWindowResize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(pixelRatioFor());
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  // Wider field of view in portrait so phones see enough of the scene
  camera.fov = h > w ? 80 : 72;
  camera.updateProjectionMatrix();
}

function hostLobbyTick() {
  // Nothing periodic here yet beyond the relay timers; kept as a hook for HUD
  // bits that only the host cares about (e.g. pending handover state).
}

function boot() {
  makeWorld();
  buildSeats();
  buildTentsAndBanner();
  buildStringLights();
  buildVegetation();
  buildExtras();
  buildPartyWorld();
  initLocalViewExtras();
  initInteractables();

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
    if (state.mode === 'playing' && state.role === 'host' && state.players.size > 1) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  local.musicVol = settings.musicVol != null ? settings.musicVol : 70;
  local.musicMuted = false;
  applySettings();
  onWindowResize();
  window.__bbq = makeDebugApi();
  lastFrameMs = performance.now();
  frame();
}
