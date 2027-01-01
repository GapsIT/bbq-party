// ---------------------------------------------------------------------------
// Party jukebox — anyone can queue music from a YouTube link.
//
// Host-authoritative like the rest of the game: the host keeps the queue and
// tells everyone what is playing and when it started. Each browser plays the
// audio locally through a hidden YouTube iframe player, seeked to the host's
// timeline so everyone is (roughly) in sync.
//
// The queue is also mirrored on the 3D laptop screen next to the campfire.
// ---------------------------------------------------------------------------
const jukebox = {
  player: null,          // YT.Player
  apiReady: false,       // IFrame API loaded
  playerReady: false,    // player created and ready for commands
  currentVideoId: null,   // video the player is cued/playing
  wantPlaying: false,     // should the local player be playing music?
  pendingSeekTo: 0,      // seconds — set when we need to seek after loading
  stalledAt: 0,           // Date.now() when playback stalled (buffering)
  uiOpen: false,         // jukebox panel open
  ytErrors: 0,           // consecutive player errors
  lastToastAt: 0,
};

// Shared queue state (host = source of truth; clients mirror it).
state.jukebox = {
  queue: [],             // [{ vid, title, by, dur, addedBy }]
  startedAt: 0,          // Date.now() when track 0 started (host clock)
  startedVid: '',         // video id of the current track, for sanity checks
  serial: 0,              // bumped on every change (cheap freshness check)
};

const JUKEBOX_MAX_QUEUE = 12;
const JUKEBOX_MIN_LENGTH = 30;    // seconds — ignore broken/preview metas
const JUKEBOX_MAX_LENGTH = 12 * 60;

function parseYouTubeId(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  // Raw 11-char id
  if (/^[\w-]{11}$/.test(s)) return s;
  let m;
  // Watch URLs
  m = /[?&]v=([\w-]{11})/.exec(s);
  if (m) return m[1];
  // youtu.be/ID, /embed/ID, /shorts/ID, /live/ID
  m = /(?:youtu\.be|youtube\.com\/(?:embed|shorts|live|v))\/([\w-]{11})/.exec(s);
  if (m) return m[1];
  return null;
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
  })).catch(() => ({ ok: false }));
}

// ---------------------------------------------------------------------------
// YouTube IFrame API (loaded lazily so people who never use music don't pay
// for it). The player is a 1x1 hidden iframe.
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

function makeJukeboxPlayer() {
  if (jukebox.player) return;
  const holder = document.getElementById('jukeboxPlayer');
  if (!holder) return;
  try {
    jukebox.player = new YT.Player('jukeboxPlayer', {
      height: '1',
      width: '1',
      playerVars: { autoplay: 0, controls: 0, disablekb: 1, playsinline: 1, origin: location.origin },
      events: {
        onReady: () => {
          jukebox.playerReady = true;
          applyLocalPlayback(true);
        },
        onStateChange: (ev) => {
          const s = ev.data;
          if (s === YT.PlayerState.PLAYING) {
            jukebox.stalledAt = 0;
            // Resync if we drifted from the host timeline.
            const target = jukeboxTargetSeconds();
            if (target != null && Math.abs((jukebox.player.getCurrentTime() || 0) - target) > 4) {
              try { jukebox.player.seekTo(target, true); } catch (err) { /* ignore */ }
            }
          } else if (s === YT.PlayerState.BUFFERING) {
            if (!jukebox.stalledAt) jukebox.stalledAt = Date.now();
          } else {
            jukebox.stalledAt = 0;
          }
        },
        onError: () => {
          jukebox.ytErrors++;
          if (jukebox.ytErrors <= 2 && jukebox.wantPlaying) {
            showToast('That track cannot be played here — skipping…', 2400);
            if (state.role === 'host') jukeboxHostSkip(0, 'error');
          }
        },
      },
    });
  } catch (err) {
    console.warn('[jukebox] player create failed', err);
  }
}

// Where should the local player be, in seconds into the current track?
function jukeboxTargetSeconds() {
  const jb = state.jukebox;
  if (!jb.queue.length || !jb.startedAt) return null;
  if (jb.startedVid !== jb.queue[0].vid) return null; // stale until next sync
  const off = (Date.now() + (state.role === 'host' ? 0 : state.clockOffset)) - jb.startedAt;
  const pausedMs = jukeboxPauseBudget();
  return Math.max(0, (off - pausedMs) / 1000);
}

// Time the host says nobody could hear (loading etc.) — small so sync is easy.
function jukeboxPauseBudget() { return 0; }

// Drive the hidden player toward the desired state.
function applyLocalPlayback(force = false) {
  if (!jukebox.playerReady || !jukebox.player) return;
  const jb = state.jukebox;
  const track = jb.queue[0];
  const target = jukeboxTargetSeconds();
  const shouldPlay = !!(track && local.musicOn && target != null
    && (state.mode === 'playing') && target < (track.dur || 1e9) - 2);
  jukebox.wantPlaying = shouldPlay;

  if (!track) {
    if (jukebox.currentVideoId) {
      try { jukebox.player.stopVideo(); } catch (err) { /* ignore */ }
      jukebox.currentVideoId = null;
    }
    return;
  }
  if (jukebox.currentVideoId !== track.vid) {
    // Load the new track and seek to where the party already is.
    jukebox.currentVideoId = track.vid;
    try {
      jukebox.player.loadVideoById({ videoId: track.vid, startSeconds: Math.floor(target || 0) });
    } catch (err) { /* ignore */ }
    return;
  }
  if (!shouldPlay) {
    const st = jukebox.player.getPlayerState?.();
    if (st === 1) { try { jukebox.player.pauseVideo(); } catch (err) { /* ignore */ } }
    return;
  }
  // Correct drift (and don't fight the user's own volume/mute state).
  const cur = jukebox.player.getCurrentTime?.() || 0;
  if (stalledTooLong() || Math.abs(cur - target) > 4 || force) {
    try {
      jukebox.player.seekTo(target, true);
      jukebox.player.playVideo();
    } catch (err) { /* ignore */ }
  } else if (jukebox.player.getPlayerState?.() !== 1) {
    try { jukebox.player.playVideo(); } catch (err) { /* ignore */ }
  }
}

function stalledTooLong() {
  return jukebox.stalledAt && Date.now() - jukebox.stalledAt > 5000;
}

// Tick called from the render loop: keeps the player and the laptop screen in
// sync with the queue state.
function updateJukebox() {
  if (state.mode !== 'playing') return;
  const jb = state.jukebox;
  // Host: advance the queue when the current track ends.
  if (state.role === 'host') jukeboxHostAdvance();
  applyLocalPlayback();
  drawJukeboxScreen();
}

// ---------------------------------------------------------------------------
// Host side: authoritative queue operations
// ---------------------------------------------------------------------------
function jukeboxHostAdd(nid, vid, meta) {
  const jb = state.jukebox;
  if (jb.queue.length >= JUKEBOX_MAX_QUEUE) return { ok: false, reason: 'full' };
  const p = state.players.get(nid);
  const track = {
    vid,
    title: meta.title,
    by: meta.by,
    dur: meta.dur || 0,
    addedBy: p ? p.name : 'Someone',
    addedByNid: nid,
  };
  const wasIdle = jb.queue.length === 0;
  jb.queue.push(track);
  if (wasIdle) {
    jb.startedAt = Date.now();
    jb.startedVid = vid;
  }
  jb.serial++;
  bcast({ t: 'jb', d: jukeboxEncodeState() });
  addSystemLine(`🎵 ${track.addedBy} queued "${track.title}"`, 'good');
  if (state.role === 'host' && wasIdle) ensureJukeboxStarted();
  return { ok: true };
}

function jukeboxEncodeState() {
  const jb = state.jukebox;
  return {
    q: jb.queue.map((t) => [t.vid, t.title, t.by, Math.round(t.dur || 0), t.addedBy, t.addedByNid]),
    s: jb.startedAt || 0,
    v: jb.startedVid || '',
    n: jb.serial,
  };
}

function jukeboxApplyState(d) {
  const jb = state.jukebox;
  if (!d || !Array.isArray(d.q) || (Number.isFinite(d.n) && d.n < jb.serial)) return;
  jb.queue = d.q.map((e) => ({
    vid: String(e[0] || '').slice(0, 16),
    title: cleanText(e[1], 90, 'Track'),
    by: cleanText(e[2], 48, 'Unknown'),
    dur: Math.max(0, Number(e[3]) || 0),
    addedBy: cleanText(e[4], 14, 'Someone'),
    addedByNid: Number(e[5]) || 0,
  })).slice(0, JUKEBOX_MAX_QUEUE);
  jb.startedAt = Number(d.s) || 0;
  jb.startedVid = String(d.v || '');
  jb.serial = Number(d.n) || jb.serial + 1;
}

function jukeboxHostAdvance() {
  const jb = state.jukebox;
  if (!jb.queue.length || !jb.startedAt) return;
  const now = Date.now();
  const elapsed = (now - jb.startedAt) / 1000;
  const dur = jb.queue[0].dur || 0;
  if (dur && elapsed > dur + 8) {
    // Track is over — drop it and start the next one (or clear).
    jb.queue.shift();
    if (jb.queue.length) {
      jb.startedAt = now;
      jb.startedVid = jb.queue[0].vid;
      addSystemLine(`🎵 Now playing "${jb.queue[0].title}"`, 'good');
    } else {
      jb.startedAt = 0;
      jb.startedVid = '';
    }
    jb.serial++;
    bcast({ t: 'jb', d: jukeboxEncodeState() });
  }
}

function jukeboxHostSkip(index, reason) {
  const jb = state.jukebox;
  if (!jb.queue.length) return;
  const i = index === 0 ? 0 : (Number.isInteger(index) && index > 0 && index < jb.queue.length ? index : -1);
  if (i < 0) return;
  const removed = jb.queue.splice(i, 1)[0];
  if (i === 0) {
    if (jb.queue.length) {
      jb.startedAt = Date.now();
      jb.startedVid = jb.queue[0].vid;
      addSystemLine(`🎵 Now playing "${jb.queue[0].title}"`, 'good');
    } else {
      jb.startedAt = 0;
      jb.startedVid = '';
    }
  }
  jb.serial++;
  bcast({ t: 'jb', d: jukeboxEncodeState() });
}

// Host request handlers (from guests via 'jba' messages).
function hostHandleJukeboxAction(nid, msg) {
  const p = state.players.get(nid);
  if (!p) return;
  switch (msg.a) {
    case 'add': {
      const vid = parseYouTubeId(msg.url);
      if (!vid) {
        sendTo(p.conn, { t: 'jbr', ok: false, reason: 'bad-url' });
        return;
      }
      const jb = state.jukebox;
      if (jb.queue.length >= JUKEBOX_MAX_QUEUE) {
        sendTo(p.conn, { t: 'jbr', ok: false, reason: 'full' });
        return;
      }
      if (jb.queue.some((t) => t.vid === vid)) {
        sendTo(p.conn, { t: 'jbr', ok: false, reason: 'dup' });
        return;
      }
      // Rate limit per player: no more than one add per 10 s.
      const now = Date.now();
      p.lastJbAdd = p.lastJbAdd || 0;
      if (now - p.lastJbAdd < 10000) {
        sendTo(p.conn, { t: 'jbr', ok: false, reason: 'cool' });
        return;
      }
      p.lastJbAdd = now;
      fetchYouTubeMeta(vid).then((meta) => {
        if (state.mode !== 'playing' || state.role !== 'host') return;
        if (!meta.ok) {
          sendTo(p.conn, { t: 'jbr', ok: false, reason: 'meta' });
          return;
        }
        const res = jukeboxHostAdd(nid, vid, meta);
        if (!res.ok) sendTo(p.conn, { t: 'jbr', ok: false, reason: res.reason });
      });
      break;
    }
    case 'skip': {
      // Guests may only skip their own tracks (or vote... keep simple: own only).
      const jb = state.jukebox;
      const i = Number(msg.i) | 0;
      const track = jb.queue[i];
      if (!track) return;
      if (track.addedByNid !== nid && state.myNid !== nid) return;
      jukeboxHostSkip(i, 'owner');
      break;
    }
    default:
      break;
  }
}

// The host also wants to hear the music — make sure the player exists once a
// track starts.
function ensureJukeboxStarted() {
  if (!local.musicOn) return;
  ensureJukeboxApi().then((ok) => { if (ok) makeJukeboxPlayer(); });
}
