// ---------------------------------------------------------------------------
// Debug / test API and the actual boot call (last, after every part exists)
// ---------------------------------------------------------------------------
function makeDebugApi() {
  return {
    state, local, voice, world, chars, fireworks, SEATS, SPOTS, GRILLS, COOK, COOK_TIMES, PROTOCOL, settings, perf, INTERACTABLES, jukebox,
    fetchYouTubeMeta, ensureJukeboxApi, jukeboxProbeDuration,
    get camera() { return camera; },
    get scene() { return scene; },
    get renderer() { return renderer; },
    get localChar() { return localChar; },
    computeTarget, interact, performAction, requestStand, startHosting, startJoining, leaveParty,
    hostLeaveParty, hostHandOver, triggerHostFireworks, requestFireworks, sendChatMessage, openChat, closeChat,
    openModal, closeModal, openLaptop, enterPhotoMode, exitPhotoMode, toggleActivityPanel, activitySend, jukeboxSend,
    toggleVoice, setMutedState, updateScoreboard, spawnFireworkBurst, spawnConfetti,
    hostHandleAction, hostHandleJukeboxAction, hostActivityMessage, hostActivityStart, hostEncodeFullState,
    teleport(x, z, yaw = local.yaw, pitch = local.pitch) {
      if (local.seat >= 0) return false;
      local.x = x; local.z = z; local.yaw = yaw; local.camYaw = yaw; local.pitch = pitch;
      return true;
    },
    lookAt(x, y, z) {
      const dx = x - local.x, dz = z - local.z;
      const dy = y - EYE_HEIGHT;
      local.yaw = Math.atan2(-dx, -dz);
      local.camYaw = local.yaw;
      local.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      local.pitch = local.seat >= 0 ? clamp(local.pitch, -0.5, 0.4) : clamp(local.pitch, -1.15, 1.05);
    },
    forceSnapshots() { if (state.role === 'host') hostBroadcastSnapshot(); },
    forceTarget() { updatePromptAndTarget(); return local.target; },
    netStats() {
      return { ...state.stats, outSeq: state.outSeq, inSeq: state.inSeq, tick: state.tick, players: state.players.size, ghosts: state.ghosts.size, rtt: state.rtt, transport: state.transport };
    },
    perfStats() {
      const inf = renderer.info;
      return { fps: perf.fps, calls: inf.render.calls, triangles: inf.render.triangles, geometries: inf.memory.geometries, textures: inf.memory.textures, quality: world.quality, pixelRatio: renderer.getPixelRatio() };
    },
    // Move to a point the way a walking player would — many small movement
    // packets — so the host's speed validation accepts it (no teleporting).
    walkTo(x, z) {
      if (local.seat >= 0 || state.mode !== 'playing') return false;
      const maxSteps = 1200;
      for (let i = 0; i < maxSteps; i++) {
        const dx = x - local.x, dz = z - local.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.12) break;
        const m = Math.min(d, 0.1);
        const [nx, nz] = moveWithCollisions(local.x, local.z, dx / d * m, dz / d * m);
        if (Math.hypot(nx - local.x, nz - local.z) < 1e-4) break; // blocked by a prop
        local.x = nx; local.z = nz;
        local.camYaw = local.yaw = Math.atan2(-dx, -dz);
        if (state.role === 'client') sendToHost({ t: 'p', d: [round2(local.x), round2(local.z), round3(local.yaw), POSE.RUN] });
      }
      if (state.role === 'client') sendToHost({ t: 'p', d: [round2(local.x), round2(local.z), round3(local.yaw), POSE.IDLE] });
      return Math.hypot(x - local.x, z - local.z) < 0.6;
    },
    // Simulate a dropped connection (guest) without leaving the page.
    dropConnection() {
      if (state.role !== 'client' || !state.conn) return false;
      try { state.conn.close(false); } catch (err) { /* ignore */ }
      onConnectionLost();
      return true;
    },
    win: () => { if (state.role === 'host') state.targetMidnight = Date.now() + 1200; },
    // In-process load simulator: N fake guests over an in-memory "link".
    simulateGuests(n, opts = {}) {
      if (state.role !== 'host') return null;
      return createSimulatedGuests(n, opts);
    },
    relayHost, hostBroadcastFull,
  };
}

// Fake relay guests for load testing the host's message path (no network).
function createSimulatedGuests(n, opts) {
  const sims = [];
  const hostLink = { open: true, publish(topic, payload) { const m = topic.match(/\/h2c\/(\w+)$/); if (m) { const g = sims.find((s) => s.id === m[1]); if (g) g.onHost(payload); } return true; } };
  for (let i = 0; i < n; i++) {
    const sim = { id: randomHex(10), nid: 0, onHost: null, timer: 0, x: 20 + (i % 6), z: 24 + Math.floor(i / 6), yaw: 0 };
    sim.onHost = (payload) => {
      const msg = JSON.parse(payload);
      if (msg.t === 'welcome') {
        sim.nid = msg.you;
        if (opts.moving) {
          sim.timer = setInterval(() => {
            sim.x += Math.sin(Date.now() / 400 + i) * 0.15;
            sim.z += Math.cos(Date.now() / 500 + i) * 0.12;
            relayInjectGuest(hostLink, sim.id, { t: 'p', d: [round2(sim.x), round2(sim.z), 0, 1] });
          }, 66);
        } else if (opts.heartbeat !== false) {
          sim.timer = setInterval(() => relayInjectGuest(hostLink, sim.id, { t: 'hb' }), 2500);
        }
      }
    };
    sims.push(sim);
    relayInjectGuest(hostLink, sim.id, { t: 'hello', name: 'Sim' + (i + 1), v: PROTOCOL, sid: randomHex(16) });
  }
  window.__bbqSims = { sims, hostLink, stop() { for (const s of sims) { clearInterval(s.timer); relayInjectGuest(hostLink, s.id, { t: 'bye' }); } } };
  return window.__bbqSims;
}

// Never leave the player staring at a dead page: surface boot errors clearly.
try {
  boot();
} catch (err) {
  console.error('[boot] failed', err);
  window.__bbqBootError = err;
  const el = document.getElementById('landingMsg');
  if (el) {
    el.textContent = 'The game failed to start: ' + (err && err.message ? err.message : err) + ' — reload the page; if it persists, update your browser.';
    el.classList.remove('hidden', 'ok');
  }
  window.__bbqBooted = true;
}
