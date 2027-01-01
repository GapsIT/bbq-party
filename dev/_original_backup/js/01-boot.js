// ---------------------------------------------------------------------------
// Campfire BBQ — a cozy multiplayer 3D BBQ party game in a single HTML file.
// Three.js (rendering) + PeerJS (WebRTC networking / voice).
// ---------------------------------------------------------------------------

let THREE;
try {
  THREE = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js');
} catch (err) {
  THREE = await import('https://unpkg.com/three@0.160.0/build/three.module.js');
}
window.__bbqBooted = true;

const APP_PREFIX = 'cfbbq-v1-';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_LEN = 5;
const MAX_PLAYERS = 20;
const NET_HZ = 15;
const NET_DT = 1000 / NET_HZ;
const NET_SEND_EVERY = 1 / NET_HZ;
const COOK = { RARE: 5, READY: 9.5, BURNT: 16, CLEAN_AFTER: 24 };
const Q_NAMES = ['raw', 'rare', 'golden', 'burnt'];
const Q_POINTS = [0, 1, 3, 0];
const ITEM_NAMES = ['steak', 'sausage'];
const MEAT_COLORS = [0xf58a9c, 0xd07a4f, 0xe0a032, 0x2b2420];
const PLAYER_COLORS = [
  '#ff6b6b', '#ffa94d', '#ffd43b', '#a9e34b', '#51cf66',
  '#38d9a9', '#3bc9db', '#4dabf7', '#748ffc', '#9775fa',
  '#da77f2', '#f783ac', '#ff8787', '#ffc078', '#ffe066',
  '#c0eb75', '#8ce99a', '#66d9e8', '#91a7ff', '#e599f7',
];
const ICE_CONFIG = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};
// Relay brokers used when direct WebRTC connections fail (strict NATs / CGNAT /
// blocked UDP). Public MQTT-over-WebSocket servers — outbound WSS only, so they
// work on almost any network. The game tries WebRTC first for low latency.
const RELAY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];
const RELAY_PREFIX = 'cfbbq/v1/';
const FIREWORKS_COLORS = [0xffd166, 0xff7a8a, 0x74c0fc, 0x63e6a6, 0xda77f2, 0xffa94d, 0xffffff];
const NUM_SEATS = 6;
const NUM_SLOTS = 4;
const SEAT_RADIUS = 3.15;

const FIRE_POS = { x: -2.6, z: -1.6 };
const GRILL_POS = { x: 2.5, z: -0.9, topY: 1.07 };
const BOUNDARY = { x: 0, z: -0.5, r: 18.2 };
const EYE_HEIGHT = 1.64;
const SIT_RIG_Y = -0.30;
const SEATED_EYE = EYE_HEIGHT + SIT_RIG_Y;
const WALK_SPEED = 4.3;
const PLAYER_RADIUS = 0.32;
const SLOT_OFFSETS = [
  [-0.25, -0.19],
  [0.25, -0.19],
  [-0.25, 0.21],
  [0.25, 0.21],
];

const SEATS = [];
for (let i = 0; i < NUM_SEATS; i++) {
  const a = THREE.MathUtils.degToRad(30 + i * 60);
  const cx = Math.cos(a);
  const cz = Math.sin(a);
  SEATS.push({
    i,
    x: FIRE_POS.x + cx * SEAT_RADIUS,
    z: FIRE_POS.z + cz * SEAT_RADIUS,
    yaw: Math.atan2(cx, cz),
    tx: -cz,
    tz: cx,
    ox: cx,
    oz: cz,
  });
}

const SPAWN_POINTS = [{ x: 0.2, z: 5.3 }];
for (let k = 0; k < MAX_PLAYERS + 2; k++) {
  const col = k % 6;
  const row = Math.floor(k / 6);
  SPAWN_POINTS.push({ x: -3.6 + col * 1.42, z: 4.15 + row * 1.05 });
}

function spawnForNid(nid) {
  const p = SPAWN_POINTS[(nid - 1) % SPAWN_POINTS.length];
  return { x: p.x, z: p.z, yaw: Math.atan2(-(0.1 - p.x), -(-1.6 - p.z)) };
}

function levelFor(elapsedSec) {
  if (elapsedSec < COOK.RARE) return 0;
  if (elapsedSec < COOK.READY) return 1;
  if (elapsedSec < COOK.BURNT) return 2;
  return 3;
}

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const dampAngle = (a, b, lambda, dt) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * (1 - Math.exp(-lambda * dt));
};
const dist2D = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const rndRange = (a, b) => a + Math.random() * (b - a);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];

function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cleanText(raw, maxLen, fallback = '') {
  let s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  s = Array.from(s).slice(0, maxLen).join('');
  return s || fallback;
}

function cleanName(raw) {
  return cleanText(raw, 14, '');
}

function normalizeCodeInput(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.includes('room=') || /^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s, location.href);
      const r = u.searchParams.get('room');
      if (r) s = r;
    } catch (err) { /* fall through */ }
  }
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

function validRoomCode(code) {
  return /^[A-Z0-9]{4,8}$/.test(code);
}

function randomRoomCode() {
  const bytes = new Uint8Array(ROOM_LEN);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < ROOM_LEN; i++) bytes[i] = Math.floor(Math.random() * 256);
  let out = '';
  for (let i = 0; i < ROOM_LEN; i++) out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  return out;
}

function randomId() {
  const bytes = new Uint8Array(8);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function roomPeerId(code) {
  return APP_PREFIX + code;
}

function inviteUrlFor(code) {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', code);
  return u.toString();
}

function cleanPageUrl() {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  return u.toString();
}

function isHttpUrl(url) {
  return /^https?:\/\//i.test(url);
}

const serverNow = () => Date.now() + (state.role === 'host' ? 0 : state.clockOffset);

function nextServerMidnight(afterMs) {
  const d = new Date(afterMs);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

// ---------------------------------------------------------------------------
// Global game state
// ---------------------------------------------------------------------------
const state = {
  mode: 'menu',            // menu | playing | ended
  role: null,              // host | client
  transport: null,         // p2p | relay (clients only)
  peer: null,
  conn: null,
  code: '',
  hostId: null,
  myNid: 0,
  hostNid: 1,
  nextNid: 2,
  players: new Map(),      // nid -> player record
  seats: new Array(NUM_SEATS).fill(null),
  slots: new Array(NUM_SLOTS).fill(null),
  targetMidnight: 0,
  clockOffset: 0,
  bestRtt: Infinity,
  showUntilLocal: 0,
  showActive: false,
  snapTimer: null,
  logicTimer: null,
  clientTimer: null,
  pingTimer: null,
  connecting: false,
  joinedAt: 0,
  lastSnapshotAt: 0,
};

const local = {
  x: 0, z: 5.3, yaw: 0, pitch: -0.03,
  seat: -1, pose: 0, moving: false, moveBlend: 0, bobPhase: 0,
  keys: new Set(),
  locked: false,
  chatOpen: false,
  helpOpen: false,
  standPending: false, standPendingAt: 0,
  target: null, promptKey: '',
  lastBoundaryToast: 0,
  eatViewUntil: 0, eatViewItem: null, heldViewItem: null,
  speaking: false,
  sfxOn: true,
  menuT: 0,
  connectedAt: 0,
};

const voice = {
  want: false,          // user opted into voice / audio
  monitorHost: false,   // host also listens to speakers
  micStream: null,
  micPromise: null,
  micEpoch: 0,
  requesting: false,
  muted: false,
  available: false,
  connected: false,     // client: call with host answered / stream received
  call: null,
  error: '',
  analyser: null,
  analyserData: null,
  hostAudio: null,      // host mixer
  localCtx: null,       // client local analyser context
  initEpoch: 0,
};

// ---------------------------------------------------------------------------
// DOM shortcuts
// ---------------------------------------------------------------------------
const g = (id) => document.getElementById(id);
const UI = {
  canvas: g('scene'),
  landing: g('landing'),
  inviteBanner: g('inviteBanner'),
  nameInput: g('nameInput'),
  tabHost: g('tabHost'),
  tabJoin: g('tabJoin'),
  hostPane: g('hostPane'),
  joinPane: g('joinPane'),
  hostBtn: g('hostBtn'),
  joinBtn: g('joinBtn'),
  codeInput: g('codeInput'),
  voiceCheck: g('voiceCheck'),
  landingMsg: g('landingMsg'),
  hud: g('hud'),
  roomPanel: g('roomPanel'),
  roomCodeHud: g('roomCodeHud'),
  copyBtn: g('copyBtn'),
  playerCount: g('playerCount'),
  voiceStatus: g('voiceStatus'),
  voiceText: g('voiceText'),
  helpBtn: g('helpBtn'),
  sfxBtn: g('sfxBtn'),
  nyePanel: g('nyePanel'),
  nyeLabel: g('nyeLabel'),
  countdown: g('countdown'),
  fireworksBtn: g('fireworksBtn'),
  scoreList: g('scoreList'),
  crosshair: g('crosshair'),
  prompt: g('prompt'),
  promptMain: g('promptMain'),
  promptText: g('promptText'),
  promptSub: g('promptSub'),
  lockHint: g('lockHint'),
  toast: g('toast'),
  chatLog: g('chatLog'),
  chatHint: g('chatHint'),
  chatForm: g('chatForm'),
  chatInput: g('chatInput'),
  chatSend: g('chatSend'),
  chatPanel: g('chatPanel'),
  helpModal: g('helpModal'),
  helpCloseX: g('helpCloseX'),
  helpCloseBtn: g('helpCloseBtn'),
  leaveBtn: g('leaveBtn'),
  endModal: g('endModal'),
  endEmoji: g('endEmoji'),
  endTitle: g('endTitle'),
  endText: g('endText'),
  rejoinBtn: g('rejoinBtn'),
  menuBtn: g('menuBtn'),
  voiceAudio: g('voiceAudio'),
  controlsHint: g('controlsHint'),
};
