// ---------------------------------------------------------------------------
// Party jukebox — shared YouTube music, mirrored on the laptop on the stage.
//
// Host-authoritative like the rest of the game: the host keeps the queue and
// the playback position (on the host's clock) and broadcasts it; each browser
// plays the audio locally through the official YouTube IFrame player, seeked
// to the host's timeline so everyone hears the same thing at the same time.
//
// Permissions: the host controls everything and may appoint one DJ. Everyone
// else can request songs (rate-limited) and vote to skip the current track.
// ---------------------------------------------------------------------------
const jukebox = {
  player: null,          // YT.Player (hidden) that plays the music
  prober: null,          // YT.Player (host only) used to look up durations
  apiReady: false,
  playerReady: false,
  proberReady: false,
  currentVideoId: null,
  wantPlaying: false,
  stalledAt: 0,
  ytErrors: 0,
  blocked: false,        // autoplay was refused — show "tap to play"
  playRequestedAt: 0,
  lastUiAt: 0,
  lastStateKey: '',
  probeQueue: [],
  probing: null,
  lastScreenAt: 0,
  screenKey: '',
};

const JUKEBOX_MAX_QUEUE = 14;
const JUKEBOX_MAX_HISTORY = 8;
const JUKEBOX_REQUEST_COOLDOWN = 10000;
const JUKEBOX_MAX_OWN = 3;
const JUKEBOX_SAFETY_MAX = 15 * 60;    // unknown-length tracks end after 15 min

function jukeboxInitialState() {
  return { queue: [], playing: false, pos: 0, at: 0, serial: 0, dj: 0, history: [], votes: [] };
}

function parseYouTubeId(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^[\w-]{11}$/.test(s)) return s;
  let m;
  m = /[?&]v=([\w-]{11})/.exec(s);
  if (m) return m[1];
  m = /(?:youtu\.be|youtube\.com\/(?:embed|shorts|live|v)|music\.youtube\.com\/(?:watch|embed))\/?([\w-]{11})/.exec(s);
  if (m) return m[1];
  return null;
}

function youTubeThumb(vid) {
  return /^[\w-]{11}$/.test(String(vid || '')) ? `https://i.ytimg.com/vi/${vid}/mqdefault.jpg` : '';
}

// Fetch title/author via YouTube oEmbed (CORS-enabled, no API key).
function fetchYouTubeMeta(vid) {
  const url = 'https://www.youtube.com/oembed?url='
    + encodeURIComponent('https://www.youtube.com/watch?v=' + vid)
    + '&format=json';
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error('oembed-' + r.status);
    return r.json();
  }).then((j) => ({
    ok: true,
    title: cleanText(j.title, 90, 'YouTube track'),
    by: cleanText(j.author_name, 48, 'Unknown'),
    thumb: youTubeThumb(vid),
  })).catch(() => ({ ok: false }));
}

// ---------------------------------------------------------------------------
// YouTube IFrame API (loaded lazily so people who never use music don't pay
// for it). The player lives in the hidden #jukeboxPlayer holder.
// ---------------------------------------------------------------------------
function ensureJukeboxApi() {
  if (jukebox.apiReady) return Promise.resolve(true);
  if (jukebox._apiPromise) return jukebox._apiPromise;
  jukebox._apiPromise = new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 12000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(t);
      jukebox.apiReady = true;
      resolve(true);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { clearTimeout(t); resolve(false); };
    document.head.appendChild(s);
  });
  return jukebox._apiPromise;
}

// The IFrame player refuses to embed on file:// pages (no origin) — be clear
// about it instead of failing silently.
function jukeboxEmbedSupported() {
  return /^https?:/i.test(location.protocol);
}

function makeJukeboxPlayer() {
  if (jukebox.player || !UI.jukeboxPlayer || !window.YT || !YT.Player) return false;
  try {
    const holder = document.createElement('div');
    holder.id = 'jbPlayerInner';
    UI.jukeboxPlayer.appendChild(holder);
    jukebox.player = new YT.Player('jbPlayerInner', {
      height: '1',
      width: '1',
      playerVars: { autoplay: 0, controls: 0, disablekb: 1, playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: () => {
          jukebox.playerReady = true;
          setMusicVolume(local.musicVol, local.musicMuted);
          applyLocalPlayback(true);
        },
        onStateChange: onJukeboxPlayerState,
        onError: onJukeboxPlayerError,
      },
    });
    return true;
  } catch (err) {
    console.warn('[jukebox] player create failed', err);
    return false;
  }
}

// Host-only: a second hidden player, muted, used to look up a track's duration
// (oEmbed has no duration and the Data API needs a key).
function makeJukeboxProber() {
  if (jukebox.prober || !UI.jukeboxPlayer || !window.YT || !YT.Player) return false;
  try {
    const holder = document.createElement('div');
    holder.id = 'jbProberInner';
    UI.jukeboxPlayer.appendChild(holder);
    jukebox.prober = new YT.Player('jbProberInner', {
      height: '1',
      width: '1',
      playerVars: { autoplay: 0, controls: 0, disablekb: 1, playsinline: 1, rel: 0, mute: 1, origin: location.origin },
      events: {
        onReady: () => {
          jukebox.proberReady = true;
          try { jukebox.prober.mute(); } catch (err) { /* ignore */ }
          jukeboxProbeNext();
        },
        onStateChange: (ev) => {
          if (ev.data === YT.PlayerState.CUED || ev.data === YT.PlayerState.PLAYING || ev.data === YT.PlayerState.PAUSED) jukeboxProbeResolved(null);
        },
        onError: (ev) => jukeboxProbeResolved(ev.data),
      },
    });
    return true;
  } catch (err) {
    console.warn('[jukebox] prober create failed', err);
    return false;
  }
}

// Queue a video for a duration lookup (host). Resolves with { dur } or { bad }.
function jukeboxProbeDuration(vid) {
  return new Promise((resolve) => {
    const job = { vid, resolve, started: false };
    jukebox.probeQueue.push(job);
    // Never let a lookup hang the queue (API blocked, prober never ready…)
    setTimeout(() => { if (!job.started) { jukebox.probeQueue = jukebox.probeQueue.filter((j) => j !== job); job.resolve({ dur: 0 }); } }, 9000);
    jukeboxProbeNext();
  });
}
function jukeboxProbeNext() {
  if (!jukebox.proberReady || jukebox.probing || !jukebox.probeQueue.length || !state.jukebox) return;
  const job = jukebox.probeQueue.shift();
  job.started = true;
  jukebox.probing = job;
  try {
    jukebox.prober.cueVideoById({ videoId: job.vid, startSeconds: 0 });
  } catch (err) { jukeboxProbeResolved(-1); }
  job.timer = setTimeout(() => jukeboxProbeResolved('timeout'), 7000);
}
function jukeboxProbeResolved(errCode) {
  const job = jukebox.probing;
  if (!job) return;
  jukebox.probing = null;
  clearTimeout(job.timer);
  // Only an objectively invalid video is rejected here. "Embedding disabled"
  // codes (101/150) also fire for perfectly good videos on unusual origins
  // (e.g. an IP-literal host), so those are NOT trusted — the track is added
  // with an unknown length and the real players skip it if it truly can't play.
  let dur = 0;
  if (errCode === 2 || errCode === 100) {
    jukebox.lastProbeError = errCode;
    job.resolve({ bad: errCode });
  } else {
    if (errCode != null && errCode !== 'timeout') jukebox.lastProbeError = errCode;
    try { dur = Math.round(jukebox.prober.getDuration() || 0); } catch (err) { dur = 0; }
    job.resolve({ dur });
  }
  jukeboxProbeNext();
}

// Where the party is in the current track, in seconds (host clock).
function jukeboxPosition(nowMs) {
  const jb = state.jukebox;
  if (!jb || !jb.queue.length) return 0;
  const now = nowMs != null ? nowMs : serverNow();
  return Math.max(0, jb.playing ? jb.pos + (now - jb.at) / 1000 : jb.pos);
}

// Drive the hidden player toward the host's state.
function applyLocalPlayback(force = false) {
  const jb = state.jukebox;
  if (!jukebox.playerReady || !jukebox.player || !jb) return;
  const pl = jukebox.player;
  const track = jb.queue[0];
  const shouldPlay = !!(track && jb.playing && local.musicOn && state.mode === 'playing' && (track.dur === 0 || jukeboxPosition() < track.dur + 0.3));
  jukebox.wantPlaying = shouldPlay;
  try {
    if (!track) {
      if (jukebox.currentVideoId) { pl.stopVideo(); jukebox.currentVideoId = null; }
      jukebox.blocked = false;
      return;
    }
    if (jukebox.currentVideoId !== track.vid) {
      jukebox.currentVideoId = track.vid;
      jukebox.ytErrors = 0;
      const pos = Math.floor(jukeboxPosition());
      if (shouldPlay) pl.loadVideoById({ videoId: track.vid, startSeconds: pos });
      else pl.cueVideoById({ videoId: track.vid, startSeconds: pos });
      if (shouldPlay) jukebox.playRequestedAt = performance.now();
      return;
    }
    const target = jukeboxPosition();
    const st = pl.getPlayerState ? pl.getPlayerState() : -1;
    if (!shouldPlay) {
      if (st === 1 || st === 3) {
        // Keep our position aligned with the host's pause point.
        if (jb.playing === false && Math.abs((pl.getCurrentTime() || 0) - jb.pos) > 1.5) pl.seekTo(jb.pos, true);
        else pl.pauseVideo();
      }
      return;
    }
    const cur = pl.getCurrentTime ? (pl.getCurrentTime() || 0) : target;
    const drift = Math.abs(cur - target);
    if (force || stalledTooLong() || drift > 3) {
      pl.seekTo(target, true);
      pl.playVideo();
      jukebox.playRequestedAt = performance.now();
    } else if (st !== 1 && st !== 3) {
      pl.playVideo();
      jukebox.playRequestedAt = performance.now();
    }
  } catch (err) { /* player not ready for this call yet */ }
}

function stalledTooLong() {
  return jukebox.stalledAt && performance.now() - jukebox.stalledAt > 5000;
}

function onJukeboxPlayerState(ev) {
  const s = ev.data;
  const pl = jukebox.player;
  const jb = state.jukebox;
  if (!jb) return;
  if (s === 1) { // PLAYING
    jukebox.stalledAt = 0;
    jukebox.blocked = false;
    UI.mbEnable.classList.add('hidden');
    const target = jukeboxPosition();
    if (target != null && Math.abs((pl.getCurrentTime() || 0) - target) > 4 && jb.playing) {
      try { pl.seekTo(target, true); } catch (err) { /* ignore */ }
    }
  } else if (s === 3) { // BUFFERING
    if (!jukebox.stalledAt) jukebox.stalledAt = performance.now();
  } else if (s === 0) { // ENDED
    if (state.role === 'client' && jb.queue[0] && jb.queue[0].vid === jukebox.currentVideoId) sendToHost({ t: 'jb', a: 'ended', vid: jukebox.currentVideoId });
    else if (state.role === 'host') jukeboxHostAdvance(true);
  } else {
    jukebox.stalledAt = 0;
  }
}

function onJukeboxPlayerError(ev) {
  const code = ev && ev.data;
  jukebox.ytErrors++;
  const jb = state.jukebox;
  const vid = jukebox.currentVideoId;
  netLog('jukebox', 'player error ' + code + ' for ' + vid);
  const why = code === 101 || code === 150 ? 'Embedding is disabled for this video'
    : code === 100 ? 'This video is private or no longer exists'
      : code === 2 ? 'Invalid video id'
        : code === 5 ? 'The video could not be loaded in this browser' : 'This video cannot be played here';
  UI.lpStatus.textContent = `⚠️ ${why}.`;
  if (state.role === 'host') {
    if (jb && jb.queue[0] && jb.queue[0].vid === vid && jukebox.ytErrors <= 2) jukeboxHostSkip(0, why);
  } else if (vid && jukebox.ytErrors <= 1) {
    sendToHost({ t: 'jb', a: 'error', vid, code: Number(code) || 0 });
    showToast(`That track can't play here: ${why}.`, 3200);
  }
  jukebox.currentVideoId = null;
}

// Autoplay refused by the browser? Offer a one-tap fix.
function updateJukeboxBlocked() {
  if (!jukebox.wantPlaying || jukebox.blocked || !jukebox.playerReady) return;
  const since = performance.now() - jukebox.playRequestedAt;
  if (since < 2600) return;
  let st = -1;
  try { st = jukebox.player.getPlayerState(); } catch (err) { /* ignore */ }
  if (st === 1 || st === 3) return;
  if (st === 5 && !local.musicOn) return;
  jukebox.blocked = true;
  UI.mbEnable.classList.remove('hidden');
  showToast('Your browser blocked autoplay — tap "Tap to play" to hear the party music.', 3600);
}
function jukeboxUnblock() {
  jukebox.blocked = false;
  UI.mbEnable.classList.add('hidden');
  if (!jukebox.playerReady) return;
  try {
    jukebox.player.seekTo(jukeboxPosition(), true);
    jukebox.player.playVideo();
  } catch (err) { /* ignore */ }
  jukebox.playRequestedAt = performance.now();
}

// Tick from the render loop: keep the player, the laptop screen and the UI current.
function updateJukebox() {
  if (state.mode !== 'playing' || !state.jukebox) return;
  applyLocalPlayback();
  updateJukeboxBlocked();
  const now = performance.now();
  if (now - jukebox.lastUiAt > 250) {
    jukebox.lastUiAt = now;
    renderJukeboxProgress();
  }
  if (now - jukebox.lastScreenAt > 500) {
    jukebox.lastScreenAt = now;
    drawJukeboxScreen();
  }
}

function jukeboxCanControl() {
  const jb = state.jukebox;
  if (!jb) return false;
  return state.role === 'host' || (jb.dj && jb.dj === state.myNid);
}
function jukeboxIsHost() { return state.role === 'host'; }

// Send a jukebox command (guests → host; the host applies directly).
function jukeboxSend(a, extra = {}) {
  if (state.mode !== 'playing') return;
  if (state.role === 'host') hostHandleJukeboxAction(state.myNid, Object.assign({ a }, extra));
  else sendToHost(Object.assign({ t: 'jb', a }, extra));
}

// ---------------------------------------------------------------------------
// Wire state
// ---------------------------------------------------------------------------
function jukeboxEncodeState() {
  const jb = state.jukebox || jukeboxInitialState();
  return {
    q: jb.queue.map((t) => [t.vid, t.title, t.by, Math.round(t.dur || 0), t.addedBy, t.addedByNid]),
    h: (jb.history || []).map((t) => [t.vid, t.title, t.by, Math.round(t.dur || 0)]),
    p: jb.playing ? 1 : 0, pos: Math.round(jukeboxPosition() * 10) / 10, at: Date.now() + (state.role === 'host' ? 0 : state.clockOffset),
    n: jb.serial, dj: jb.dj || 0, v: (jb.votes || []).slice(),
  };
}
function jukeboxDecodeState(d) {
  const jb = jukeboxInitialState();
  if (!d || typeof d !== 'object') return jb;
  if (Array.isArray(d.q)) {
    jb.queue = d.q.filter((e) => Array.isArray(e) && /^[\w-]{11}$/.test(String(e[0]))).map((e) => ({
      vid: String(e[0]), title: cleanText(e[1], 90, 'Track'), by: cleanText(e[2], 48, 'Unknown'),
      dur: Math.max(0, Number(e[3]) || 0), thumb: youTubeThumb(e[0]), addedBy: cleanText(e[4], 14, 'Someone'), addedByNid: Number(e[5]) || 0,
    })).slice(0, JUKEBOX_MAX_QUEUE);
  }
  if (Array.isArray(d.h)) {
    jb.history = d.h.filter((e) => Array.isArray(e)).map((e) => ({ vid: String(e[0]), title: cleanText(e[1], 90, 'Track'), by: cleanText(e[2], 48, ''), dur: Math.max(0, Number(e[3]) || 0), thumb: youTubeThumb(e[0]) })).slice(-JUKEBOX_MAX_HISTORY);
  }
  jb.playing = d.p === 1;
  jb.pos = Math.max(0, Number(d.pos) || 0);
  jb.at = Number(d.at) || Date.now();
  jb.serial = Number(d.n) || 0;
  jb.dj = Number(d.dj) || 0;
  jb.votes = Array.isArray(d.v) ? d.v.map(Number).filter(Number.isInteger) : [];
  return jb;
}

function jukeboxApplyState(d, force = false) {
  const jb = state.jukebox || (state.jukebox = jukeboxInitialState());
  if (!d || !Array.isArray(d.q)) return;
  if (!force && Number.isFinite(d.n) && d.n <= jb.serial) return;
  const prevVid = jb.queue[0] ? jb.queue[0].vid : '';
  const fresh = jukeboxDecodeState(d);
  Object.assign(jb, fresh);
  const curVid = jb.queue[0] ? jb.queue[0].vid : '';
  if (curVid !== prevVid) jukebox.currentVideoId = null;
  // Late joiners: make sure the player exists so they hear the party.
  if (curVid && local.musicOn) ensureJukeboxStarted();
  applyLocalPlayback(true);
  renderJukeboxUI();
  drawJukeboxScreen();
}

function jukeboxRequestResult(msg) {
  const map = {
    'bad-url': 'That does not look like a YouTube link. Paste a full video URL.',
    full: `The queue is full (${JUKEBOX_MAX_QUEUE} tracks) — wait for a song to finish.`,
    dup: 'That song is already in the queue.',
    cool: `Easy there — one request every ${JUKEBOX_REQUEST_COOLDOWN / 1000} seconds.`,
    own: `You already have ${JUKEBOX_MAX_OWN} songs queued — wait for one to play.`,
    meta: 'Could not read that video. Check the link — it may be private or age-restricted.',
    bad: 'That video cannot be played here (private, removed, or embedding disabled).',
    denied: 'Only the host or the DJ can do that.',
    nothing: 'Nothing to skip.',
  };
  const text = msg.ok ? (msg.text || 'Added to the queue! 🎵') : (map[msg.reason] || 'Could not add that song.');
  if (state.role === 'host') showToast(text, 2400);
  else {
    UI.lpStatus.textContent = msg.ok ? '' : text;
    if (!UI.laptopModal.classList.contains('hidden')) UI.lpStatus.className = 'lp-status' + (msg.ok ? ' ok' : '');
    showToast(text, 2400);
  }
}

// ---------------------------------------------------------------------------
// Host side: authoritative queue operations
// ---------------------------------------------------------------------------
function jukeboxHostCommit(reason) {
  const jb = state.jukebox;
  jb.serial++;
  const d = jukeboxEncodeState();
  bcast({ t: 'jb', d });
  jukeboxApplyState(d, true);
  if (reason) netLog('jukebox', 'state: ' + reason);
}

function jukeboxHostAdd(nid, vid, meta, dur = 0) {
  const jb = state.jukebox;
  if (jb.queue.length >= JUKEBOX_MAX_QUEUE) return { ok: false, reason: 'full' };
  const p = state.players.get(nid);
  const track = {
    vid,
    title: meta.title,
    by: meta.by,
    dur: dur || meta.dur || 0,
    thumb: youTubeThumb(vid),
    addedBy: p ? p.name : 'Someone',
    addedByNid: nid,
  };
  const wasIdle = jb.queue.length === 0;
  jb.queue.push(track);
  if (wasIdle) {
    jb.pos = 0;
    jb.at = Date.now();
    jb.playing = true;
    jb.votes = [];
  }
  addSystemLine(`🎵 ${track.addedBy} queued "${track.title}"`, 'good');
  jukeboxHostCommit('add');
  if (wasIdle) ensureJukeboxStarted();
  return { ok: true };
}

function jukeboxHostSkip(index, why) {
  const jb = state.jukebox;
  if (!jb.queue.length) return;
  const i = Number.isInteger(index) && index >= 0 && index < jb.queue.length ? index : 0;
  const removed = jb.queue.splice(i, 1)[0];
  if (i === 0) {
    if (removed && why && why !== 'owner' && why !== 'vote') addSystemLine(`🎵 Skipped "${removed.title}" — ${why}.`, 'warn');
    else if (removed && why === 'vote') addSystemLine(`🎵 The party voted to skip "${removed.title}".`, '');
    if (jb.queue.length) {
      jb.history.push({ vid: removed.vid, title: removed.title, by: removed.by, dur: removed.dur });
      if (jb.history.length > JUKEBOX_MAX_HISTORY) jb.history.shift();
      jb.pos = 0;
      jb.at = Date.now();
      addSystemLine(`🎵 Now playing "${jb.queue[0].title}"`, 'good');
    } else {
      if (removed) { jb.history.push({ vid: removed.vid, title: removed.title, by: removed.by, dur: removed.dur }); if (jb.history.length > JUKEBOX_MAX_HISTORY) jb.history.shift(); }
      jb.playing = false;
      jb.pos = 0;
      jb.at = Date.now();
    }
    jb.votes = [];
  }
  jukeboxHostCommit('skip');
}

function jukeboxHostAdvance(force = false) {
  const jb = state.jukebox;
  if (!jb.queue.length) return;
  const pos = jukeboxPosition();
  const dur = jb.queue[0].dur || 0;
  // Known length → the host clock decides (plus ENDED reports); unknown → safety cap.
  if (force || (dur ? pos > dur + 1.2 : pos > JUKEBOX_SAFETY_MAX)) jukeboxHostSkip(0, '');
}

// Host request handler (guests via 'jb' messages, and the host's own UI).
function hostHandleJukeboxAction(nid, msg) {
  const p = state.players.get(nid);
  const jb = state.jukebox;
  if (!p || !jb) return;
  const control = nid === state.myNid || jb.dj === nid;
  const me = nid === state.myNid;
  const reply = (r) => { if (!me && p.conn) sendTo(p.conn, Object.assign({ t: 'jbr' }, r), true); else if (!r.ok) showToast(JUKEBOX_REASONS[r.reason] || 'Could not do that.', 2200); };
  switch (msg.a) {
    case 'add': {
      if (!rateOk(p, 'jbadd', me ? 2500 : JUKEBOX_REQUEST_COOLDOWN)) { reply({ ok: false, reason: 'cool' }); return; }
      const vid = parseYouTubeId(msg.url);
      if (!vid) { reply({ ok: false, reason: 'bad-url' }); return; }
      if (jb.queue.length >= JUKEBOX_MAX_QUEUE) { reply({ ok: false, reason: 'full' }); return; }
      if (jb.queue.some((t) => t.vid === vid)) { reply({ ok: false, reason: 'dup' }); return; }
      if (!control && jb.queue.filter((t) => t.addedByNid === nid).length >= JUKEBOX_MAX_OWN) { reply({ ok: false, reason: 'own' }); return; }
      const reserved = { vid, nid, at: Date.now() };
      jb._pending = (jb._pending || []).concat(reserved);
      // Metadata first (title/author), then duration through the prober.
      fetchYouTubeMeta(vid).then((meta) => {
        if (state.mode !== 'playing' || state.role !== 'host') return;
        jb._pending = (jb._pending || []).filter((r) => r !== reserved);
        if (!meta.ok) { reply({ ok: false, reason: 'meta' }); return; }
        const finish = (dur) => {
          if (state.mode !== 'playing' || state.role !== 'host') return;
          if (dur && dur.bad) { reply({ ok: false, reason: 'bad' }); addSystemLine(`🎵 "${meta.title}" can't be played here (embedding disabled or unavailable).`, 'warn'); return; }
          const res = jukeboxHostAdd(nid, vid, meta, dur && dur.dur ? dur.dur : 0);
          reply(res.ok ? { ok: true, text: `Added "${meta.title}" 🎵` } : res);
        };
        // Only look up the duration through the hidden prober; if the YouTube
        // API is unreachable the queue still works on ENDED reports.
        ensureJukeboxApi().then((ok) => {
          if (!ok || !jukeboxEmbedSupported()) { finish({ dur: 0 }); return; }
          makeJukeboxProber();
          jukeboxProbeDuration(vid).then(finish);
        });
      });
      break;
    }
    case 'skip': {
      const i = Number(msg.i);
      if (!Number.isInteger(i) || !jb.queue[i]) { reply({ ok: false, reason: 'nothing' }); return; }
      const target = jb.queue[i];
      // Control may skip anything; requesters may only withdraw their own queued songs.
      if (!control && (i === 0 || target.addedByNid !== nid)) { reply({ ok: false, reason: 'denied' }); return; }
      if (!rateOk(p, 'jbskip', 1200)) return;
      if (i > 0) {
        jb.queue.splice(i, 1);
        addSystemLine(`🎵 Removed "${target.title}" from the queue.`, '');
        jukeboxHostCommit('remove');
        reply({ ok: true });
        return;
      }
      jukeboxHostSkip(0, 'owner');
      break;
    }
    case 'pause': {
      if (!control) { reply({ ok: false, reason: 'denied' }); return; }
      if (jb.queue.length && jb.playing) { jb.pos = jukeboxPosition(); jb.playing = false; jb.at = Date.now(); addSystemLine('⏸ Music paused.', ''); jukeboxHostCommit('pause'); }
      break;
    }
    case 'play': {
      if (!control) { reply({ ok: false, reason: 'denied' }); return; }
      if (jb.queue.length && !jb.playing) { jb.at = Date.now(); jb.playing = true; addSystemLine('▶ Music playing.', 'good'); jukeboxHostCommit('play'); ensureJukeboxStarted(); }
      break;
    }
    case 'prev': {
      if (!control) { reply({ ok: false, reason: 'denied' }); return; }
      if (!jb.history.length) { reply({ ok: false, reason: 'nothing' }); return; }
      const prev = jb.history.pop();
      jb.queue.unshift({ vid: prev.vid, title: prev.title, by: prev.by, dur: prev.dur, thumb: youTubeThumb(prev.vid), addedBy: p.name, addedByNid: nid });
      jb.pos = 0; jb.at = Date.now(); jb.playing = true; jb.votes = [];
      addSystemLine(`🎵 Back to "${prev.title}"`, 'good');
      jukeboxHostCommit('prev');
      ensureJukeboxStarted();
      break;
    }
    case 'vote': {
      if (!jb.queue.length) return;
      jb.votes = jb.votes || [];
      if (jb.votes.includes(nid)) return;
      jb.votes.push(nid);
      const needed = Math.max(2, Math.ceil(state.players.size / 2));
      if (control || jb.votes.length >= needed) jukeboxHostSkip(0, 'vote');
      else { addSystemLine(`🎵 ${p.name} voted to skip (${jb.votes.length}/${needed}).`, ''); jukeboxHostCommit('vote'); }
      break;
    }
    case 'dj': {
      if (!me) return;
      const target = Number(msg.nid);
      if (!state.players.has(target)) return;
      jb.dj = jb.dj === target ? 0 : target;
      const t = state.players.get(target);
      if (jb.dj) addSystemLine(`🎧 ${t.name} is now the DJ — they control the music.`, 'good');
      else addSystemLine('🎧 The host took the decks back.', '');
      jukeboxHostCommit('dj');
      break;
    }
    case 'ended': {
      if (!jb.queue[0] || jb.queue[0].vid !== msg.vid || !rateOk(p, 'jbend', 3000)) return;
      jukeboxHostSkip(0, '');
      break;
    }
    case 'error': {
      if (!jb.queue[0] || jb.queue[0].vid !== msg.vid) return;
      jb._errs = (jb._errs || 0) + 1;
      if (jb._errs >= 1 && !jukebox.playerReady) {
        jb._errs = 0;
        jukeboxHostSkip(0, 'it cannot be played here');
      }
      break;
    }
    default:
      break;
  }
}
const JUKEBOX_REASONS = { 'bad-url': 'Not a YouTube link.', full: 'Queue is full.', dup: 'Already queued.', cool: 'Wait a moment between requests.', own: 'Too many of your songs queued.', meta: 'Could not read that video.', bad: 'That video cannot be played here.', denied: 'Only the host or DJ can do that.', nothing: 'Nothing to do.' };

// Called from the host logic tick.
function jukeboxHostTick() {
  const jb = state.jukebox;
  if (!jb) return;
  if (jb.queue.length && jb.playing) jukeboxHostAdvance();
  if (jb.dj && !state.players.has(jb.dj)) { jb.dj = 0; addSystemLine('🎧 The DJ left — the host has the decks again.', ''); jukeboxHostCommit('dj-left'); }
}

// Make sure the local player exists once there is something to hear.
function ensureJukeboxStarted() {
  if (!local.musicOn || !jukeboxEmbedSupported()) return;
  ensureJukeboxApi().then((ok) => {
    if (!ok) { if (state.role === 'host') showToast('Could not load the YouTube player — music is unavailable right now.', 3000); return; }
    if (makeJukeboxPlayer()) applyLocalPlayback(true);
  });
}

// ---------------------------------------------------------------------------
// UI — music bar (always visible) + laptop modal
// ---------------------------------------------------------------------------
function fmtJukeboxTime(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function renderJukeboxProgress() {
  const jb = state.jukebox;
  if (!jb) return;
  const track = jb.queue[0];
  const pos = jukeboxPosition();
  const dur = track ? track.dur : 0;
  const pct = track && dur ? clamp(pos / dur, 0, 1) * 100 : 0;
  UI.mbProgFill.style.width = pct + '%';
  UI.lpProgFill.style.width = pct + '%';
  UI.mbTime.textContent = fmtJukeboxTime(pos);
  UI.lpTime.textContent = track ? `${fmtJukeboxTime(pos)} / ${fmtJukeboxTime(dur)}` : '0:00 / 0:00';
}

function renderJukeboxUI() {
  const jb = state.jukebox;
  if (!jb) return;
  const track = jb.queue[0];
  const control = jukeboxCanControl();
  // Music bar
  if (track) {
    UI.musicBar.classList.remove('hidden');
    UI.mbTitle.textContent = (jb.playing ? '' : '⏸ ') + track.title;
    UI.mbBy.textContent = `by ${track.by} · queued by ${track.addedBy}${state.jukebox.dj ? ' · DJ: ' + ((state.players.get(jb.dj) || {}).name || '') : ''}`;
    if (UI.mbThumb.dataset.vid !== track.vid) { UI.mbThumb.dataset.vid = track.vid; UI.mbThumb.src = track.thumb; }
    UI.mbMute.textContent = local.musicMuted ? '🔇' : (local.musicVol === 0 ? '🔇' : '🔊');
  } else {
    UI.musicBar.classList.add('hidden');
  }
  // Laptop
  if (track) {
    UI.lpTitle.textContent = track.title;
    UI.lpBy.textContent = `by ${track.by} · queued by ${track.addedBy}`;
    if (UI.lpThumb.dataset.vid !== track.vid) { UI.lpThumb.dataset.vid = track.vid; UI.lpThumb.src = track.thumb; }
    UI.lpPlay.textContent = jb.playing ? '⏸' : '▶';
  } else {
    UI.lpTitle.textContent = 'Nothing playing';
    UI.lpBy.textContent = 'Queue is empty — paste a YouTube link to start the party.';
    UI.lpThumb.removeAttribute('src');
    UI.lpPlay.textContent = '▶';
  }
  UI.lpRole.textContent = state.role === 'host' ? 'HOST — full control' : (jb.dj === state.myNid ? 'DJ — you control the music' : 'Request songs · vote to skip');
  UI.lpRole.classList.toggle('dj', state.role !== 'host' && jb.dj === state.myNid);
  UI.lpPlay.disabled = !track || !control;
  UI.lpNext.disabled = !track || !control;
  UI.lpPrev.disabled = !control || !(jb.history && jb.history.length);
  UI.lpVoteSkip.classList.toggle('hidden', !track || control);
  UI.lpVoteSkip.textContent = `👎 Vote to skip (${(jb.votes || []).length}/${Math.max(2, Math.ceil(state.players.size / 2))})`;
  // Queue
  UI.lpQueue.textContent = '';
  UI.lpQueueCount.textContent = jb.queue.length ? `· ${jb.queue.length}` : '';
  jb.queue.forEach((t, i) => {
    const li = document.createElement('li');
    if (i === 0) li.classList.add('now');
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = i === 0 ? '▶' : String(i) + '.';
    const body = document.createElement('span');
    body.className = 't';
    body.textContent = t.title;
    const small = document.createElement('small');
    small.textContent = `${t.by} · ${t.addedBy}`;
    body.appendChild(small);
    const dur = document.createElement('span');
    dur.className = 'dur';
    dur.textContent = t.dur ? fmtJukeboxTime(t.dur) : '–:––';
    li.append(num, body, dur);
    if (control && i > 0) {
      const rm = document.createElement('button');
      rm.className = 'rm';
      rm.type = 'button';
      rm.title = 'Remove from queue';
      rm.textContent = '✕';
      rm.addEventListener('click', () => jukeboxSend('skip', { i }));
      li.appendChild(rm);
    } else if (!control && t.addedByNid === state.myNid && i > 0) {
      const rm = document.createElement('button');
      rm.className = 'rm';
      rm.type = 'button';
      rm.title = 'Remove your song';
      rm.textContent = '✕';
      rm.addEventListener('click', () => jukeboxSend('skip', { i }));
      li.appendChild(rm);
    }
    UI.lpQueue.appendChild(li);
  });
  if (!jb.queue.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No songs yet — add one!';
    UI.lpQueue.appendChild(li);
  }
  // History
  UI.lpHistory.textContent = '';
  (jb.history || []).slice().reverse().forEach((t) => {
    const li = document.createElement('li');
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = '↺';
    const body = document.createElement('span');
    body.className = 't';
    body.textContent = t.title;
    const dur = document.createElement('span');
    dur.className = 'dur';
    dur.textContent = t.dur ? fmtJukeboxTime(t.dur) : '–:––';
    li.append(num, body, dur);
    if (control) {
      const rm = document.createElement('button');
      rm.className = 'rm';
      rm.type = 'button';
      rm.title = 'Queue again';
      rm.textContent = '+';
      rm.addEventListener('click', () => jukeboxSend('add', { url: 'https://www.youtube.com/watch?v=' + t.vid }));
      li.appendChild(rm);
    }
    UI.lpHistory.appendChild(li);
  });
  renderJukeboxProgress();
}

function nearLaptop() {
  return dist2D(local.x, local.z, LAPTOP_POS.x, LAPTOP_POS.z) <= 3.4;
}

function openLaptop() {
  if (state.mode !== 'playing') return;
  if (!nearLaptop()) { showToast('Walk up to the laptop on the stage to use the jukebox. 🎵', 2200); return; }
  openModal('laptop');
  UI.lpStatus.textContent = '';
  renderJukeboxUI();
  if (!jukeboxEmbedSupported()) UI.lpStatus.textContent = 'Music needs the game to be opened from a website (http/https). YouTube does not allow embedding on local files.';
}

function submitJukeboxUrl() {
  const url = UI.lpUrl.value.trim();
  if (!url) return;
  if (!jukeboxEmbedSupported()) { UI.lpStatus.textContent = 'Music needs the game to be opened from a website (http/https).'; return; }
  UI.lpUrl.value = '';
  UI.lpStatus.textContent = 'Looking up the video…';
  jukeboxSend('add', { url });
}

function setMusicVolume(v, muted) {
  local.musicVol = clamp(Math.round(v), 0, 100);
  if (muted != null) local.musicMuted = !!muted;
  settings.musicVol = local.musicVol;
  saveSettings();
  const eff = local.musicMuted ? 0 : local.musicVol;
  try { if (jukebox.playerReady && jukebox.player) jukebox.player.setVolume(eff); } catch (err) { /* ignore */ }
  UI.mbVol.value = String(local.musicVol);
  UI.lpVol.value = String(local.musicVol);
  UI.mbMute.textContent = eff === 0 ? '🔇' : '🔊';
  UI.lpMute.textContent = eff === 0 ? '🔇' : '🔊';
}

function toggleMusicMute() {
  setMusicVolume(local.musicVol, !local.musicMuted);
}
