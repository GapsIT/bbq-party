// ---------------------------------------------------------------------------
// Interaction system — one registry for everything you can walk up to and use.
//
// Each interactable: { id, type, x, z, r, priority, prompt() -> {text, sub,
// keyLabel, bar} | null, run(tg) }. Every frame computeTarget() collects the
// candidates in range, scores them by distance and where the camera looks,
// and returns the best one. run() always goes through performAction(), so
// the host validates and broadcasts the result like any other action.
// ---------------------------------------------------------------------------
const INTERACTABLES = [];

function addInteractable(def) {
  INTERACTABLES.push(def);
  return def;
}

function foodLabel(k, q) {
  return `${Q_LABELS[q]} ${ITEM_NAMES[k]}`;
}

function heldLabel() {
  const me = state.players.get(state.myNid);
  if (!me || !me.held) return null;
  return foodLabel(me.held.k, me.held.q);
}

// Grill slot aiming: where does the camera ray cross the grate plane?
function aimedGrillSlot(gr) {
  const dg = dist2D(local.x, local.z, gr.x, gr.z);
  if (dg > 3.05) return -1;
  const dir = viewDir();
  const eye = eyePos();
  const planeY = gr.topY + 0.05;
  if (dir.y < -0.015) {
    const tHit = (planeY - eye.y) / dir.y;
    if (tHit > 0.1 && tHit < 8) {
      const hx = eye.x + dir.x * tHit;
      const hz = eye.z + dir.z * tHit;
      if (Math.hypot(hx - gr.x, hz - gr.z) < 1.08) {
        let best = 0, bestD = Infinity;
        for (let i = 0; i < NUM_SLOTS; i++) {
          const sp = slotWorldPos(gr.id, i);
          const d = Math.hypot(hx - sp.x, hz - sp.z);
          if (d < bestD) { bestD = d; best = i; }
        }
        return best;
      }
    }
  }
  // Forgiving fallback when standing right at the grill with a level gaze.
  if (dg < 2.3) {
    const toX = (gr.x - local.x) / dg;
    const toZ = (gr.z - local.z) / dg;
    const flatLen = Math.hypot(dir.x, dir.z) || 1;
    const dot = (dir.x * toX + dir.z * toZ) / flatLen;
    if (dot > 0.55 && dir.y < 0.12) {
      const empty = state.grills[gr.id].slots.findIndex((s) => !s);
      return empty >= 0 ? empty : state.grills[gr.id].slots.findIndex((s) => s && s.o === state.myNid);
    }
  }
  return -1;
}

function currentGrillLevel(slot) {
  // Visual level: authoritative lvl from the host, advanced locally while lit
  return clamp(slot.lvl | 0, 0, 3);
}

function makeGrillInteractable(gr) {
  addInteractable({
    id: 'grill' + gr.id, type: 'grill', x: gr.x, z: gr.z, r: 3.1, priority: 0,
    prompt() {
      const g = state.grills[gr.id];
      if (!g) return null;
      const slotIdx = aimedGrillSlot(gr);
      const me = state.players.get(state.myNid);
      if (slotIdx >= 0) {
        const slot = g.slots[slotIdx];
        if (slot) {
          const owner = state.players.get(slot.o);
          const lvl = currentGrillLevel(slot);
          const prog = levelProgress(slot.cook || 0, slot.k);
          if (slot.o === state.myNid) {
            let sub;
            if (lvl === 0) sub = 'Still raw — give it a few more seconds';
            else if (lvl === 1) sub = slot.fl ? 'Rare — turning golden soon' : 'Rare — Shift+E to flip (+1 if timed right)';
            else if (lvl === 2) sub = 'Perfectly golden — grab it before it burns!';
            else sub = 'Burnt to a crisp…';
            return { text: `Pick up ${foodLabel(slot.k, lvl)}`, sub, bar: prog, slot: slotIdx, grill: gr.id, action: 'pick', alt: 'flip' };
          }
          return { text: `${owner ? owner.name : 'Someone'}'s ${ITEM_NAMES[slot.k]} is cooking`, sub: 'You can only pick up your own food', blocked: true, bar: prog, slot: slotIdx, grill: gr.id };
        }
        if (me && me.held) return { text: 'Hands full — eat or serve what you are holding first', blocked: true, slot: slotIdx, grill: gr.id };
        return {
          text: `Put ${ITEM_NAMES[local.nextFood || 0]} on the grill`,
          sub: 'Shift+E changes food · golden = +3 · flip in the rare window = +1', slot: slotIdx, grill: gr.id, action: 'place', alt: 'cycle',
        };
      }
      // Not aiming at the grate: the grill's on/off knob
      return { text: g.on ? `Put out the ${gr.name}` : `Light the ${gr.name}`, sub: g.on ? 'Food only cooks while the grill is lit' : 'Nothing cooks while it is out', action: 'grill' };
    },
    run(tg, alt) {
      const t = tg.promptData || {};
      if (alt && t.alt === 'flip') performAction('flip', { g: gr.id, i: t.slot });
      else if (alt && t.alt === 'cycle') { local.nextFood = ((local.nextFood || 0) + 1) % ITEM_NAMES.length; showToast(`Next food: ${ITEM_NAMES[local.nextFood]}`, 1200); }
      else if (t.action === 'pick') performAction('pick', { g: gr.id, i: t.slot });
      else if (t.action === 'place') performAction('place', { g: gr.id, i: t.slot, k: local.nextFood || 0 });
      else if (t.action === 'grill') performAction('grill', { g: gr.id, on: !state.grills[gr.id].on });
    },
  });
}

function makeSpotInteractable(sp) {
  addInteractable({
    id: 'spot' + sp.id, type: sp.lie ? 'lie' : 'sit', x: sp.x, z: sp.z, r: 2.7, priority: 2,
    prompt() {
      if (local.seat >= 0) return null;
      const occ = state.spotOcc[sp.id];
      const who = occ != null ? state.players.get(occ) : null;
      if (occ != null) {
        return { text: `${who ? who.name : 'Someone'} is ${sp.lie ? (who && who.sleeping ? 'sleeping' : 'lying') : 'sitting'} here`, sub: 'Find a free spot', blocked: true, seat: sp.id };
      }
      if (sp.group === 'mc' && state.activity && state.activity.kind === 'musical' && state.activity.phase === 'running') {
        return { text: 'Grab a chair!', sub: 'Sit before the music stops', seat: sp.id };
      }
      return {
        text: sp.lie ? `Lie down on the ${sp.name.toLowerCase()}` : `Sit on the ${sp.name.toLowerCase()}`,
        sub: sp.lie ? 'Look up at the stars · E again to sleep · Space to get up' : 'Relax and chat · Space to stand',
        seat: sp.id,
      };
    },
    run(tg) {
      performAction(sp.lie ? 'lie' : 'sit', { s: tg.seat });
    },
  });
}

function makeSocialMenu() {
  if (document.getElementById('socialModal')) return;
  const wrap = document.createElement('div');
  wrap.id = 'socialModal';
  wrap.className = 'modal hidden';
  wrap.setAttribute('role', 'dialog');
  wrap.innerHTML = '<div class="modal-card narrow wide"><div class="modal-head"><h2 id="socTitle">👋 Say hi</h2><button id="socClose" class="icon-btn" type="button" aria-label="Close">✕</button></div><div id="socGrid" class="emote-grid"></div></div>';
  document.body.appendChild(wrap);
  MODAL_EL.social = 'socialModal';
  UI.socialModal = wrap;
  UI.socClose = document.getElementById('socClose');
  UI.socGrid = document.getElementById('socGrid');
  UI.socTitle = document.getElementById('socTitle');
  UI.socClose.addEventListener('click', () => closeModal());
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeModal(); });
}

function openSocialMenu(nid) {
  const p = state.players.get(nid);
  if (!p) return;
  makeSocialMenu();
  UI.socTitle.textContent = `👋 With ${p.name}`;
  UI.socGrid.textContent = '';
  const items = [
    { ic: '🙋', label: 'Wave', run: () => performAction('emote', { e: 'wave' }) },
    { ic: '🙌', label: 'High-five', run: () => socialSend({ t: 'soc', a: 'req', k: 'highfive', to: nid }) },
    { ic: '🤝', label: 'Handshake', run: () => socialSend({ t: 'soc', a: 'req', k: 'handshake', to: nid }) },
    { ic: '🤗', label: 'Hug', run: () => socialSend({ t: 'soc', a: 'req', k: 'hug', to: nid }) },
    { ic: '✂️', label: 'Rock-paper-scissors', run: () => socialSend({ t: 'soc', a: 'req', k: 'rps', to: nid }) },
  ];
  if (state.players.get(state.myNid) && state.players.get(state.myNid).held) {
    items.push({ ic: '🍽️', label: `Offer ${heldLabel()}`, run: () => performAction('offer', { to: nid }) });
  }
  if (local.seat >= 0 && !SPOTS[local.seat].lie) {
    items.push({ ic: '🪑', label: 'Invite to sit nearby', run: () => sendChatMessage(`Come sit with me, ${p.name}! 🪑`, 1) });
  }
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emote-btn';
    const ic = document.createElement('span');
    ic.className = 'ic';
    ic.textContent = it.ic;
    b.appendChild(ic);
    b.appendChild(document.createTextNode(it.label));
    b.addEventListener('click', () => { it.run(); closeModal(); });
    UI.socGrid.appendChild(b);
  }
  openModal('social');
}

function initInteractables() {
  INTERACTABLES.length = 0;
  // Grills
  for (const gr of GRILLS) makeGrillInteractable(gr);
  // Seats & beds
  for (const sp of SPOTS) makeSpotInteractable(sp);
  // Serving table (plates)
  addInteractable({
    id: 'serve', type: 'serve', x: SERVE_TABLE.x, z: SERVE_TABLE.z, r: 3.0, priority: 1,
    prompt() {
      const me = state.players.get(state.myNid);
      if (me && me.held) {
        const free = state.plates.indexOf(null);
        if (free < 0) return { text: 'Serving table is full', sub: 'Wait until someone takes a plate', blocked: true };
        return { text: `Serve your ${heldLabel()} on a plate`, sub: 'Anyone at the table can then take it' };
      }
      const idx = state.plates.findIndex(Boolean);
      if (idx < 0) return { text: 'Serving table', sub: 'Serve cooked food here to share it', blocked: false };
      const it = state.plates[idx];
      return { text: `Take the ${foodLabel(it.k, it.q)} plate`, sub: 'Shared by a fellow partier', plate: idx };
    },
    run(tg) {
      const me = state.players.get(state.myNid);
      if (me && me.held) performAction('serve', { i: -1 });
      else if (Number.isInteger(tg.plate)) performAction('take', { i: tg.plate });
    },
  });
  // Laptop / jukebox
  addInteractable({
    id: 'laptop', type: 'laptop', x: LAPTOP_POS.x, z: LAPTOP_POS.z, r: 3.4, priority: 0,
    prompt() {
      const jb = state.jukebox;
      const track = jb && jb.queue[0];
      return { text: 'Open the party laptop', sub: track ? `Now playing: ${track.title}` : 'Queue is empty — add the first song!' };
    },
    run() { openLaptop(); },
  });
  // Firework launchers
  LAUNCHERS.forEach((L, li) => {
    addInteractable({
      id: 'launcher' + li, type: 'launcher', x: L.x, z: L.z, r: 2.4, priority: 1,
      prompt() {
        const ty = local.nextRocketType || 0;
        return { text: `Launch a ${FIREWORK_NAMES[ty]} rocket`, sub: 'E launches · Shift+E changes the type', li };
      },
      run(tg, alt) {
        if (alt) { local.nextRocketType = ((local.nextRocketType || 0) + 1) % FIREWORK_NAMES.length; showToast(`Next rocket: ${FIREWORK_NAMES[local.nextRocketType]}`, 1200); return; }
        const ty = local.nextRocketType || 0;
        local.nextRocketType = (ty + 1) % FIREWORK_NAMES.length;
        requestFireworks({ kind: 'rocket', ty, li: tg.li, c: pickOne(FIREWORKS_COLORS) });
      },
    });
  });
  // Dance floor
  addInteractable({
    id: 'dance', type: 'dance', x: DANCE_FLOOR.x, z: DANCE_FLOOR.z, r: Math.max(DANCE_FLOOR.w, DANCE_FLOOR.d) / 2 + 0.8, priority: 3,
    prompt() {
      if (local.seat >= 0) return null;
      if (local.dance) return { text: 'Stop dancing', sub: 'B opens all emotes' };
      return { text: 'Dance! 💃', sub: 'E starts a dance · E again to change style' };
    },
    run() {
      const next = ((local.dance || 0) % DANCES.length) + 1;
      local.dance = next;
      performAction('dance', { e: next });
    },
  });
  // Activities post
  addInteractable({
    id: 'activities', type: 'activity', x: ACTIVITY_POST.x, z: ACTIVITY_POST.z, r: 2.6, priority: 1,
    prompt() {
      const a = state.activity;
      return { text: 'Activities board', sub: a ? `Now: ${ACTIVITY_NAMES[a.kind] || a.kind}` : 'Musical chairs · treasure hunt · race · cook-off…' };
    },
    run() { toggleActivityPanel(true); },
  });
  // Wishes board
  addInteractable({
    id: 'wish', type: 'wish', x: WISH_BOARD.x, z: WISH_BOARD.z, r: 2.6, priority: 1,
    prompt() {
      const n = (state.wishes || []).length;
      return { text: 'New Year wishes board', sub: n ? `${n} wish${n === 1 ? '' : 'es'} posted — read & add yours` : 'Be the first to post a wish' };
    },
    run() { openModal('wish'); },
  });
  // Photo spot on the deck
  addInteractable({
    id: 'photo', type: 'photo', x: PHOTO_SPOT.x, z: PHOTO_SPOT.z, r: 2.3, priority: 1,
    prompt() { return { text: 'Photo mode 📸', sub: 'Hide the HUD, orbit the camera and snap a picture' }; },
    run() { enterPhotoMode(0); },
  });
  // Balloon bunches & party poppers (positions filled by the world builder)
  for (const b of BALLOON_SPOTS) {
    addInteractable({
      id: 'balloon' + b.x, type: 'balloon', x: b.x, z: b.z, r: 2.1, priority: 2,
      prompt() {
        if ((local.balloon == null ? -1 : local.balloon) >= 0) return { text: 'Release your balloon 🎈', sub: 'Watch it float up to the stars' };
        return { text: 'Take a balloon 🎈', sub: 'E picks a colour at random' };
      },
      run() {
        if ((local.balloon == null ? -1 : local.balloon) >= 0) performAction('release', {});
        else performAction('balloon', { c: Math.floor(Math.random() * 8) });
      },
    });
  }
  for (const p of POPPER_SPOTS) {
    addInteractable({
      id: 'popper' + p.x, type: 'popper', x: p.x, z: p.z, r: 2.1, priority: 2,
      prompt() { return { text: 'Pull the party popper! 🎊', sub: 'Confetti for everyone nearby' }; },
      run() { performAction('emote', { e: 'pop' }); },
    });
  }
  // Other players → social menu (position = the nearest other player)
  addInteractable({
    id: 'players', type: 'player', r: 2.6, priority: 1.5,
    pos() {
      let best = null, bestD = this.r;
      for (const p of state.players.values()) {
        if (p.nid === state.myNid) continue;
        const d = dist2D(local.x, local.z, p.x, p.z);
        if (d < bestD) { bestD = d; best = p; }
      }
      return best ? { x: best.x, z: best.z, nid: best.nid } : null;
    },
    prompt(pos) {
      const best = state.players.get(pos.nid);
      if (!best) return null;
      const a = state.activity;
      if (a && a.kind === 'hide' && a.phase === 'running' && a.data.phase === 'seeking' && a.data.seeker === state.myNid && a.players[best.nid] && !a.players[best.nid].out) {
        return { text: `Tag ${best.name}!`, sub: '🔍 gotcha', nid: best.nid };
      }
      return { text: `Interact with ${best.name}`, sub: 'Wave · high-five · handshake · hug · rock-paper-scissors', nid: best.nid };
    },
    run(tg) {
      if (!Number.isInteger(tg.nid)) return;
      const a = state.activity;
      if (a && a.kind === 'hide' && a.phase === 'running' && a.data.phase === 'seeking' && a.data.seeker === state.myNid) activitySend('tag', { to: tg.nid });
      else openSocialMenu(tg.nid);
    },
  });
}

// Score candidates: distance + how far the camera is turned away from them.
function computeTarget() {
  const me = state.players.get(state.myNid);
  if (!me) return null;
  const held = me.held;
  if (local.seat >= 0) {
    const spot = SPOTS[local.seat];
    if (spot.lie) {
      if (local.sleeping) return { type: 'stand', key: 'wake', id: 'wake', text: 'Wake up', sub: 'Space also gets you up', run: () => requestStand() };
      return { type: 'sleep', key: 'sleep', id: 'sleep', text: 'Sleep under the stars 😴', sub: 'E sleeps · Space to get up', run: () => performAction('sleep', {}) };
    }
    if (held) return { type: 'eat', id: 'eat-sit', text: `Eat your ${foodLabel(held.k, held.q)} (+${held.pts})`, sub: 'Space to stand up', run: () => performAction('eat', {}) };
    return { type: 'stand', key: 'stand', id: 'stand', text: 'Stand up', sub: '', run: () => requestStand() };
  }
  const dir = viewDir();
  let best = null, bestScore = Infinity;
  for (const it of INTERACTABLES) {
    const pos = it.pos ? it.pos() : { x: it.x, z: it.z };
    if (!pos) continue;
    const d = dist2D(local.x, local.z, pos.x, pos.z);
    if (d > it.r) continue;
    const pr = it.prompt(pos);
    if (!pr) continue;
    // Facing score: how aligned the camera is with the object (0..1)
    const tx = pos.x - local.x, tz = pos.z - local.z;
    const tl = Math.hypot(tx, tz) || 1;
    const flatLen = Math.hypot(dir.x, dir.z) || 1;
    const facing = (dir.x * tx + dir.z * tz) / (tl * flatLen); // -1..1
    const score = d + (1 - facing) * 0.9 + (it.priority || 0) * 0.35;
    if (score < bestScore) {
      bestScore = score;
      best = Object.assign({ type: it.type, id: it.id, run: it.run, blocked: !!pr.blocked }, pr, { promptData: pr });
    }
  }
  if (best) return best;
  // Nothing nearby: eating what you hold is always possible.
  if (held) {
    return {
      type: 'eat', id: 'eat', text: `Eat your ${foodLabel(held.k, held.q)} (+${held.pts})`,
      sub: held.q === 0 ? 'Raw — maybe give it another go on the grill?' : (held.q === 2 ? 'Perfectly golden!' : ''),
      run: () => performAction('eat', {}),
    };
  }
  return null;
}
