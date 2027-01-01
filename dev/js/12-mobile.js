// ---------------------------------------------------------------------------
// Mobile / touch controls — virtual joystick, drag-to-look, action buttons.
//
// Joystick: left (or right, per setting) thumb zone. Look: drag anywhere on
// the scene that isn't a control. Pinch zooms the third-person / photo camera.
// A long-press on USE acts like Shift+E (flip food, change type).
// ---------------------------------------------------------------------------
function initTouchControls() {
  if (!isTouchDevice) return;
  UI.btnInteract.textContent = 'USE';
  const base = UI.joyBase;
  const knob = UI.joyKnob;
  const R = 46;
  let joyId = null;
  let lookId = null;
  let lastLX = 0, lastLY = 0;
  const pinch = { ids: [], dist: 0, x: {}, y: {} };
  let pressTimer = 0;

  const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
  const joyMove = (e) => {
    const r = base.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > R) { dx = dx / d * R; dy = dy / d * R; }
    local.look.joyX = dx / R;
    local.look.joyY = dy / R;
    setKnob(dx, dy);
  };
  base.addEventListener('pointerdown', (e) => {
    if (joyId !== null) return;
    joyId = e.pointerId;
    base.setPointerCapture(e.pointerId);
    joyMove(e);
    e.preventDefault();
  });
  base.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) { joyMove(e); e.preventDefault(); } });
  const joyEnd = (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null;
    local.look.joyX = 0;
    local.look.joyY = 0;
    setKnob(0, 0);
  };
  base.addEventListener('pointerup', joyEnd);
  base.addEventListener('pointercancel', joyEnd);

  // Look / pinch on the scene itself
  const canvas = UI.canvas;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return; // desktop keeps pointer-lock handling
    if (state.mode !== 'playing') return;
    pinch.x[e.pointerId] = e.clientX;
    pinch.y[e.pointerId] = e.clientY;
    pinch.ids.push(e.pointerId);
    if (pinch.ids.length === 2) {
      const [a, b] = pinch.ids;
      pinch.dist = Math.hypot(pinch.x[a] - pinch.x[b], pinch.y[a] - pinch.y[b]);
      lookId = null;
      local.look.dragging = false;
      return;
    }
    lookId = e.pointerId;
    lastLX = e.clientX; lastLY = e.clientY;
    local.look.dragging = true;
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') return;
    if (pinch.ids.includes(e.pointerId)) { pinch.x[e.pointerId] = e.clientX; pinch.y[e.pointerId] = e.clientY; }
    if (pinch.ids.length === 2) {
      const [a, b] = pinch.ids;
      const d = Math.hypot(pinch.x[a] - pinch.x[b], pinch.y[a] - pinch.y[b]);
      if (pinch.dist) {
        const delta = d - pinch.dist;
        const cur = local.photoMode ? (local.photoDist || 3.4) : camDistance();
        const next = clamp(cur - delta * 0.012, 1.4, 8);
        if (local.photoMode) local.photoDist = next; else local.camDist = next;
      }
      pinch.dist = d;
      return;
    }
    if (e.pointerId !== lookId) return;
    applyLook((e.clientX - lastLX) * 1.25, (e.clientY - lastLY) * 1.25);
    lastLX = e.clientX; lastLY = e.clientY;
    e.preventDefault();
  });
  const lookEnd = (e) => {
    pinch.ids = pinch.ids.filter((id) => id !== e.pointerId);
    if (e.pointerId === lookId) { lookId = null; local.look.dragging = false; }
  };
  canvas.addEventListener('pointerup', lookEnd);
  canvas.addEventListener('pointercancel', lookEnd);

  // Buttons
  const tap = (el, fn, hold) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      if (hold) { hold(true); return; }
      clearTimeout(pressTimer);
      pressTimer = setTimeout(() => { local.altInteract = true; interact(); local.altInteract = false; }, 420);
    });
    el.addEventListener('pointerup', (e) => {
      e.preventDefault();
      if (hold) { hold(false); return; }
      clearTimeout(pressTimer);
      fn();
    });
    el.addEventListener('pointercancel', () => { clearTimeout(pressTimer); if (hold) hold(false); });
  };
  tap(UI.btnInteract, () => interact());
  tap(UI.btnJump, () => { if (local.seat >= 0) requestStand(); else local.jumpQueued = true; });
  tap(UI.btnSprint, null, (down) => {
    // Hold to run (tap toggles when held < 250 ms)
    const t = performance.now();
    if (down) { local.sprint = true; local._sprintDownAt = t; }
    else { if (t - (local._sprintDownAt || 0) < 250) { local.touchSprint = !local.touchSprint; local.sprint = local.touchSprint; } else if (!local.touchSprint) local.sprint = false; }
    UI.btnSprint.classList.toggle('on', !!local.touchSprint);
  });
  tap(UI.btnDance, () => {
    if (local.seat >= 0) return;
    const next = ((local.dance || 0) % DANCES.length) + 1;
    local.dance = next;
    performAction('dance', { e: next });
    showToast(`Dancing: ${DANCES[next - 1]} — tap again to change`, 1400);
  });
  tap(UI.btnEmote, () => toggleModal('emotes'));
  tap(UI.btnChat, () => openChat());
  // Stop touch events from scrolling / zooming the page
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => { if (e.target === UI.canvas) e.preventDefault(); }, { passive: false });
}

let lastTouchUiAt = 0;
function updateTouchUI() {
  if (!isTouchDevice) return;
  const now = performance.now();
  if (now - lastTouchUiAt < 120) return;
  lastTouchUiAt = now;
  const has = !!(local.target && !local.target.blocked) || !!local.invite;
  UI.btnInteract.classList.toggle('has', has);
  UI.btnJump.textContent = local.seat >= 0 ? 'Get up' : 'Jump';
}
