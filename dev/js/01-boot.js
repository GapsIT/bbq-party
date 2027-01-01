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

// Protocol v2: the wire format changed (spots, grills, jukebox, activities),
// so old and new builds must never talk to each other. Both the PeerJS id
// prefix and the relay topic prefix carry the version.
const PROTOCOL = 2;
const APP_PREFIX = 'cfbbq-v2-';
const RELAY_PREFIX = 'cfbbq/v2/';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_LEN = 5;
const MAX_PLAYERS = 20;                 // default room capacity
const HARD_MAX_PLAYERS = 30;            // ceiling — the host browser relays everyone
const CAPACITY_OPTIONS = [8, 12, 16, 20, 24, 30];
const NET_HZ = 15;
const NET_DT = 1000 / NET_HZ;
const FULL_SYNC_TICKS = 30;             // full state every 2 s (15 Hz ticks)
const INTERP_DELAY_MS = 110;            // remote players are rendered this far in the past
const GHOST_GRACE_MS = 60000;           // how long a dropped player keeps their identity
const RECONNECT_MAX_MS = 45000;         // how long a dropped guest keeps trying to rejoin
const COOK = { RARE: 5, READY: 9.5, BURNT: 16, CLEAN_AFTER: 24 };
// Per food kind: seconds to reach rare / golden / burnt
const COOK_TIMES = [
  [COOK.RARE, COOK.READY, COOK.BURNT],
  [6, 11, 18],
  [7, 14, 24],
  [5, 10, 17],
];
const Q_NAMES = ['raw', 'rare', 'golden', 'burnt'];
const Q_LABELS = ['raw', 'rare', 'golden', 'burnt'];
const Q_POINTS = [0, 1, 3, 0];
const ITEM_NAMES = ['steak', 'sausage', 'corn cob', 'veggie skewer'];
const FOOD_KINDS = [0, 1, 2, 3];
// [kind][level] body colours — pink/brown/gold/charcoal for meat, pale/gold for veg
const FOOD_COLORS = [
  [0xf58a9c, 0xd07a4f, 0xe0a032, 0x2b2420],
  [0xe07a7a, 0xb85c3a, 0xd98b2b, 0x2b2420],
  [0xf3e9b5, 0xe9d27a, 0xf0b93a, 0x2f2a1e],
  [0x9fcf7a, 0xc9c56a, 0xe0b23a, 0x2f2a1e],
];
const MEAT_COLORS = FOOD_COLORS[0];
const PLAYER_COLORS = [
  '#ff6b6b', '#ffa94d', '#ffd43b', '#a9e34b', '#51cf66',
  '#38d9a9', '#3bc9db', '#4dabf7', '#748ffc', '#9775fa',
  '#da77f2', '#f783ac', '#ff8787', '#ffc078', '#ffe066',
  '#c0eb75', '#8ce99a', '#66d9e8', '#91a7ff', '#e599f7',
  '#74c0fc', '#63e6a6', '#ffa94d', '#f783ac', '#b197fc',
  '#ffd43b', '#38d9a9', '#ff8787', '#91a7ff', '#ffc078',
];
// STUN + PeerJS's own public TURN relay. Without TURN, players behind symmetric
// NAT / CGNAT can never open a direct channel; the TURN entry is what PeerJS
// ships by default and is what makes the direct path work on those networks.
const ICE_CONFIG = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
  ],
};
// Relay brokers used when direct WebRTC connections fail (strict NATs / CGNAT /
// blocked UDP). Public MQTT-over-WebSocket servers — outbound WSS only, so they
// work on almost any network. The game tries WebRTC first for low latency.
const RELAY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];
const FIREWORKS_COLORS = [0xffd166, 0xff7a8a, 0x74c0fc, 0x63e6a6, 0xda77f2, 0xffa94d, 0xffffff];
const NUM_SEATS = 6;
const NUM_SLOTS = 4;
const SEAT_RADIUS = 3.15;

// ---------------------------------------------------------------------------
// World layout — shared by the world builders, the interaction system and the
// host's validation. Everything is deterministic so every client agrees.
// ---------------------------------------------------------------------------
const FIRE_POS = { x: -2.6, z: -1.6 };
const GRILL_POS = { x: 2.5, z: -0.9, topY: 1.07 };
const FIRE2_POS = { x: -17.5, z: -12.5 };
const BOUNDARY = { x: 0, z: 4, r: 40 };
const LAKE = { x: 0, z: -24, r: 6.5 };
const EYE_HEIGHT = 1.64;
const SIT_RIG_Y = -0.30;
const SEATED_EYE = EYE_HEIGHT + SIT_RIG_Y;
const WALK_SPEED = 4.3;
const SPRINT_SPEED = 7.0;
const JUMP_VY = 7.2;
const GRAVITY = 22;
const PLAYER_RADIUS = 0.32;
const SLOT_OFFSETS = [
  [-0.25, -0.19],
  [0.25, -0.19],
  [-0.25, 0.21],
  [0.25, 0.21],
];
// Grills: 0 is the original kettle next to the campfire, 1 the big BBQ pit.
const GRILLS = [
  { id: 0, x: GRILL_POS.x, z: GRILL_POS.z, topY: GRILL_POS.topY, r: 0.62, name: 'kettle grill' },
  { id: 1, x: 11.5, z: 3.2, topY: 0.98, r: 0.9, name: 'BBQ pit' },
];
const SERVE_TABLE = { x: 9.2, z: 7.2, r: 1.0 };
const NUM_PLATES = 4;
const ZONES = [
  { id: 'plaza', name: 'Party Plaza', x: 0, z: 0, r: 11 },
  { id: 'bbq', name: 'BBQ Area', x: 12.5, z: 3.5, r: 9 },
  { id: 'dance', name: 'Dance Floor', x: -14, z: 6, r: 9 },
  { id: 'camp', name: 'Campsite', x: -17, z: -13, r: 11 },
  { id: 'deck', name: 'Fireworks Deck', x: 0, z: -15.5, r: 8 },
  { id: 'relax', name: 'Chill Corner', x: 15, z: 17, r: 8 },
  { id: 'games', name: 'Game Ground', x: 19, z: -10, r: 9 },
  { id: 'gate', name: 'Entrance', x: 0, z: 27, r: 7 },
];
const STAGE_POS = { x: -14, z: 1.2, w: 7, d: 3.2, h: 0.5 };
const DANCE_FLOOR = { x: -14, z: 7.2, w: 9, d: 7 };
const LAPTOP_POS = { x: -14, z: 2.2, rot: 0 };
const DECK = { x: 0, z: -15.5, w: 11, d: 4.2, h: 0.35 };
const LAUNCHERS = [{ x: -4.2, z: -17.2 }, { x: 4.2, z: -17.2 }];
const WISH_BOARD = { x: -3.6, z: 9.2, rot: 0.55 };
const GATE = { x: 0, z: 27.5 };
const ACTIVITY_POST = { x: 4.2, z: 9.5 };
const PHOTO_SPOT = { x: 0, z: -16.6 };
const RACE_CP = [
  { x: 16, z: 22 }, { x: 29, z: 6 }, { x: 25, z: -16 }, { x: 10, z: -34 },
  { x: -14, z: -31 }, { x: -31, z: -12 }, { x: -31, z: 14 }, { x: 0, z: 26 },
];
const TREASURE_SPOTS = [
  [14, 24], [24, 14], [30, -3], [22, -22], [6, -36], [-8, -35], [-24, -26], [-34, -16],
  [-35, 4], [-28, 22], [-12, 29], [8, 33], [22, 28], [34, 20], [-6, -19], [26, -30],
];
const MC_RING = { x: 19, z: -10, r: 4.2, n: 10 };

// Poses on the wire
const POSE = { IDLE: 0, WALK: 1, SIT: 2, LIE: 3, SLEEP: 4, RUN: 5, JUMP: 6 };
// Looping emotes (dance styles) — sticky until cancelled
const DANCES = ['Groove', 'Robot', 'Disco', 'Wave'];
// One-shot acts
const ACTS = ['cheer', 'wave', 'highfive', 'handshake', 'hug', 'jump', 'flip', 'pop', 'cheer2'];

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

// ---------------------------------------------------------------------------
// Spots — every place a player can sit, lie down or sleep. Built once here so
// the host and every client agree on ids. kind: log | chair | bench | cushion |
// hammock | cot | bag.  rigY: rig offset while using it. eye: camera height.
// ---------------------------------------------------------------------------
const SPOTS = [];
function addSpot(kind, x, z, yaw, opts = {}) {
  const id = SPOTS.length;
  const ox = -Math.sin(yaw);   // outward = behind the sitter (away from what they face)
  const oz = -Math.cos(yaw);
  const lie = kind === 'cot' || kind === 'bag' || kind === 'hammock';
  SPOTS.push({
    id, kind, x, z, yaw, ox, oz,
    group: opts.group || '',
    name: opts.name || (lie ? 'Sleeping spot' : 'Seat'),
    rigY: opts.rigY != null ? opts.rigY : (lie ? 0.42 : SIT_RIG_Y),
    eye: opts.eye != null ? opts.eye : (lie ? 0.62 : SEATED_EYE),
    stand: opts.stand || 0.9,
    lie,
    sway: kind === 'hammock',
  });
  return id;
}
// Campfire logs (ids 0-5) — same geometry as SEATS so the old seat code still works
for (const s of SEATS) addSpot('log', s.x, s.z, s.yaw, { name: 'Campfire log', group: 'fire1' });
// Picnic tables (4 bench seats each, facing the table centre)
const PICNIC_TABLES = [
  { x: 14.5, z: 0.6, rot: 0.25, name: 'Picnic table' },
  { x: 13.6, z: 6.6, rot: -0.35, name: 'Picnic table' },
  { x: -12.2, z: -10.6, rot: 1.2, name: 'Camping table' },
];
for (const t of PICNIC_TABLES) {
  const c = Math.cos(t.rot), s = Math.sin(t.rot);
  for (const side of [-1, 1]) {
    for (const off of [-0.42, 0.42]) {
      // local (off, side*0.72) → world; seat faces the table (toward -side locally)
      const lx = off, lz = side * 0.74;
      const wx = t.x + lx * c + lz * s;
      const wz = t.z - lx * s + lz * c;
      const fyaw = Math.atan2(-(t.x - wx), -(t.z - wz));
      addSpot('bench', wx, wz, fyaw, { name: t.name, group: 'picnic', rigY: -0.22, eye: EYE_HEIGHT - 0.22 });
    }
  }
}
// Fireworks-deck benches (face the lake, -z)
for (const bx of [-2.8, 2.8]) {
  for (const off of [-0.55, 0, 0.55]) addSpot('bench', bx + off, DECK.z + 0.6, 0, { name: 'Deck bench', group: 'deck', rigY: -0.22, eye: EYE_HEIGHT - 0.22 });
}
// Camping chairs
const CAMP_CHAIRS = [
  [-14.6, -9.4, 2.3], [-13.2, -11.2, 2.6], [-19.8, -10.2, -1.9], [-20.6, -14.6, -1.2],
  [-15.4, -15.6, 0.9], [-12.9, -7.6, 2.9],
];
for (const [x, z, yaw] of CAMP_CHAIRS) addSpot('chair', x, z, yaw, { name: 'Camping chair', group: 'camp', rigY: -0.26, eye: EYE_HEIGHT - 0.26 });
// Chill-corner cushions
for (const [x, z, yaw] of [[14.2, 16.2, 2.9], [16.3, 16.4, -2.9], [14.4, 18.6, 0.2], [16.6, 18.8, -0.3]]) {
  addSpot('cushion', x, z, yaw, { name: 'Floor cushion', group: 'relax', rigY: -0.52, eye: EYE_HEIGHT - 0.52 });
}
// Hammocks (lie)
for (const [x, z, yaw] of [[12.2, 19.6, 1.45], [17.8, 20.6, 1.65], [19.6, 15.2, 0.2]]) {
  addSpot('hammock', x, z, yaw, { name: 'Hammock', group: 'relax', rigY: 0.55, eye: 0.75 });
}
// Tents (enterable) with a cot inside
const TENTS = [
  { x: -7.4, z: -7.9, rot: 0.86, color: 0xe07a3f, roof: 0xf0a04b },
  { x: 7.4, z: -8.0, rot: -0.86, color: 0x2f8b8f, roof: 0x3aa6a6 },
  { x: -22.6, z: -9.0, rot: 1.1, color: 0xb5485f, roof: 0xd86a7c },
  { x: -23.6, z: -17.2, rot: 1.9, color: 0x6f5fb5, roof: 0x8f7fd6 },
  { x: -15.2, z: -20.4, rot: 0.3, color: 0x3b9b9b, roof: 0x54b8b8 },
  { x: 22.5, z: 10.5, rot: -2.2, color: 0xd8a24a, roof: 0xe9b95e },
];
for (const t of TENTS) {
  // The cot sits along the tent axis, head toward the back; the sleeper faces up.
  addSpot('cot', t.x, t.z, t.rot, { name: 'Camp bed', group: 'tent', rigY: 0.3, eye: 0.5 });
}
// Outdoor sleeping bags by the second campfire
for (const [x, z, yaw] of [[-14.2, -14.9, 2.2], [-20.9, -16.8, -1.1]]) {
  addSpot('bag', x, z, yaw, { name: 'Sleeping bag', group: 'camp', rigY: 0.06, eye: 0.42 });
}
// Second campfire logs
for (let i = 0; i < 5; i++) {
  const a = THREE.MathUtils.degToRad(-40 + i * 65);
  const cx = Math.cos(a), cz = Math.sin(a);
  addSpot('log', FIRE2_POS.x + cx * 3.0, FIRE2_POS.z + cz * 3.0, Math.atan2(cx, cz), { name: 'Campfire log', group: 'fire2' });
}
// Musical-chairs ring
for (let i = 0; i < MC_RING.n; i++) {
  const a = (i / MC_RING.n) * Math.PI * 2;
  const cx = Math.cos(a), cz = Math.sin(a);
  addSpot('chair', MC_RING.x + cx * MC_RING.r, MC_RING.z + cz * MC_RING.r, Math.atan2(-cx, -cz), {
    name: 'Chair', group: 'mc', rigY: -0.26, eye: EYE_HEIGHT - 0.26,
  });
}

const SPAWN_POINTS = [{ x: 0.2, z: 5.3 }];
for (let k = 0; k < HARD_MAX_PLAYERS + 4; k++) {
  const col = k % 6;
  const row = Math.floor(k / 6);
  SPAWN_POINTS.push({ x: -3.6 + col * 1.42, z: 22.5 + row * 1.1 });
}

function spawnForNid(nid) {
  const p = SPAWN_POINTS[(nid - 1) % SPAWN_POINTS.length];
  return { x: p.x, z: p.z, yaw: Math.PI * 0.98 }; // face the plaza
}

function cookTimes(kind) { return COOK_TIMES[kind] || COOK_TIMES[0]; }
function levelFor(elapsedSec, kind = 0) {
  const t = cookTimes(kind);
  if (elapsedSec < t[0]) return 0;
  if (elapsedSec < t[1]) return 1;
  if (elapsedSec < t[2]) return 2;
  return 3;
}
// 0..1 progress inside the current level (for progress bars)
function levelProgress(elapsedSec, kind = 0) {
  const t = cookTimes(kind);
  if (elapsedSec < t[0]) return elapsedSec / t[0];
  if (elapsedSec < t[1]) return (elapsedSec - t[0]) / (t[1] - t[0]);
  if (elapsedSec < t[2]) return (elapsedSec - t[1]) / (t[2] - t[1]);
  return 1;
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
  return randomHex(ROOM_LEN, ROOM_ALPHABET);
}

// Random string from an alphabet using the CSPRNG when available.
function randomHex(len, alphabet = '0123456789abcdef') {
  const bytes = new Uint8Array(len);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}
const randomId = () => randomHex(16);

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

const isTouchDevice = (() => {
  try {
    return ('ontouchstart' in window) || (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
  } catch (err) { return false; }
})();

const serverNow = () => Date.now() + (state.role === 'host' ? 0 : state.clockOffset);

function nextServerMidnight(afterMs) {
  const d = new Date(afterMs);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

function newYearFor(targetMs) {
  return new Date(targetMs).getFullYear();
}

function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

function loadSettings() {
  const def = {
    sens: 1, invertY: false, camMode: isTouchDevice ? 'tps' : 'fps', quality: 'auto',
    joySide: 'left', uiScale: 1, musicVol: 70, sfxOn: true, showFps: false,
  };
  try {
    const raw = localStorage.getItem('cfbbq-settings');
    if (raw) Object.assign(def, JSON.parse(raw));
  } catch (err) { /* ignore */ }
  return def;
}
function saveSettings() {
  try { localStorage.setItem('cfbbq-settings', JSON.stringify(settings)); } catch (err) { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Global game state
// ---------------------------------------------------------------------------
const state = {
  mode: 'menu',            // menu | playing | ended | reconnecting
  role: null,              // host | client
  transport: null,         // p2p | relay (clients only)
  peer: null,
  conn: null,
  code: '',
  hostId: null,
  myNid: 0,
  hostNid: 1,
  mySid: '',
  nextNid: 2,
  capacity: MAX_PLAYERS,
  isPublic: false,
  players: new Map(),      // nid -> player record
  spotOcc: new Array(SPOTS.length).fill(null),
  grills: [],              // [{ on, slots:[{o,k,t,lvl,cook,fl}|null ×4] }]
  plates: new Array(NUM_PLATES).fill(null),
  targetMidnight: 0,
  clockOffset: 0,
  bestRtt: Infinity,
  rtt: 0,
  showUntilLocal: 0,
  showActive: false,
  snapTimer: null,
  logicTimer: null,
  clientTimer: null,
  pingTimer: null,
  connecting: false,
  joinedAt: 0,
  lastSnapshotAt: 0,
  tick: 0,
  outSeq: 0,               // host: sequence stamped on every broadcast
  inSeq: 0,                // client: last accepted sequence
  ghosts: new Map(),       // host: sid -> identity kept for reconnection
  jukebox: null,
  activity: null,          // current mini-game state (see 11-activities.js)
  wishes: [],
  invite: null,            // pending social invitation (local)
  netLog: [],
  stats: { sent: 0, recv: 0, sentBytes: 0, recvBytes: 0 },
  recovery: null,          // client: info for host recovery
  migrated: null,
};
// Seats alias kept for the campfire logs so older helpers keep working
Object.defineProperty(state, 'seats', { get: () => state.spotOcc.slice(0, NUM_SEATS) });

function makeGrillState() {
  return GRILLS.map((gr) => ({ id: gr.id, on: true, slots: new Array(NUM_SLOTS).fill(null) }));
}
function resetSharedState() {
  state.players.clear();
  state.spotOcc = new Array(SPOTS.length).fill(null);
  state.grills = makeGrillState();
  state.plates = new Array(NUM_PLATES).fill(null);
  state.wishes = [];
  state.activity = null;
  state.ghosts.clear();
  state.outSeq = 0;
  state.inSeq = 0;
  state.tick = 0;
}

// Persisted session token — lets a player who reloads or drops reclaim their seat
function getSessionSid() {
  try {
    let sid = sessionStorage.getItem('cfbbq-sid');
    if (!sid || !/^[0-9a-f]{16}$/.test(sid)) {
      sid = randomHex(16);
      sessionStorage.setItem('cfbbq-sid', sid);
    }
    return sid;
  } catch (err) { return randomHex(16); }
}

const settings = loadSettings();

const local = {
  x: 0, z: 24, y: 0, vy: 0, yaw: Math.PI * 0.98, camYaw: Math.PI * 0.98, pitch: -0.03,
  seat: -1, pose: 0, moving: false, sprint: false, moveBlend: 0, bobPhase: 0, grounded: true,
  keys: new Set(),
  locked: false,
  chatOpen: false,
  helpOpen: false,
  modal: '',             // '' | help | laptop | settings | players | wish | emotes | activities
  standPending: false, standPendingAt: 0,
  target: null, promptKey: '',
  lastBoundaryToast: 0,
  eatViewUntil: 0, eatViewItem: null, heldViewItem: null,
  speaking: false,
  sfxOn: settings.sfxOn !== false,
  menuT: 0,
  connectedAt: 0,
  musicOn: true,
  photoMode: false,
  look: { joyX: 0, joyY: 0, dragging: false },
  lastSent: null, lastSentAt: 0,
  invite: null,          // { kind, from, fromName, ... }
  inviteAt: 0,
  sleeping: false, dance: 0, balloon: -1, heldDirty: true, actUntil: 0, jumpQueued: false, touchSprint: false,
  camDist: 3.4, photoDist: 3.4, photoTimer: 0, lookTouchedLie: false, altInteract: false, nextFood: 0, nextRocketType: 0,
  activityOpened: false, actUiAt: 0,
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
// Network log — ring buffer of recent protocol events (shown in Settings →
// Connection details, and handy when debugging a flaky network).
// ---------------------------------------------------------------------------
function netLog(kind, detail) {
  const line = { t: Date.now(), kind, detail: String(detail == null ? '' : detail).slice(0, 200) };
  state.netLog.push(line);
  if (state.netLog.length > 200) state.netLog.shift();
  if (window.__bbqNetDebug) console.debug('[net]', kind, line.detail);
}

// ---------------------------------------------------------------------------
// DOM shortcuts
// ---------------------------------------------------------------------------
const g = (id) => document.getElementById(id);
const UI = {};
[
  // landing
  'scene', 'landing', 'inviteBanner', 'nameInput', 'tabHost', 'tabJoin', 'hostPane', 'joinPane', 'hostBtn', 'joinBtn',
  'codeInput', 'voiceCheck', 'landingMsg', 'landingSteps', 'capacitySelect', 'publicCheck', 'lobbyList', 'lobbyRefresh', 'lobbyNote',
  // HUD
  'hud', 'roomPanel', 'roomCodeHud', 'copyBtn', 'playerCount', 'voiceStatus', 'voiceText', 'netStatus', 'netText', 'zoneLabel',
  'playersBtn', 'musicBtn', 'activityBtn', 'helpBtn', 'sfxBtn', 'settingsBtn',
  'nyePanel', 'nyeLabel', 'countdown', 'fireworksBtn', 'scorePanel', 'scoreList',
  'crosshair', 'prompt', 'promptMain', 'promptKey', 'promptText', 'promptSub', 'promptBar', 'promptBarFill', 'lockHint', 'toast',
  'chatPanel', 'chatLog', 'chatHint', 'chatForm', 'chatInput', 'chatSend', 'controlsHint',
  // music bar
  'musicBar', 'mbThumb', 'mbTitle', 'mbBy', 'mbProgFill', 'mbTime', 'mbVol', 'mbMute', 'mbOpen', 'mbEnable',
  // activity panel + invites
  'activityPanel', 'actTitle', 'actInfo', 'actTimer', 'actPlayers', 'actJoin', 'actLeave', 'actMain', 'actDance',
  'inviteBar', 'inviteText', 'inviteAccept', 'inviteDecline',
  // touch controls
  'touchUI', 'joyBase', 'joyKnob', 'btnInteract', 'btnJump', 'btnSprint', 'btnEmote', 'btnChat', 'btnDance',
  // overlays
  'reconnectOverlay', 'reconnectTitle', 'reconnectText', 'reconnectCancel',
  'photoUI', 'photoShutter', 'photoExit', 'photoCount', 'fpsBadge',
  // modals
  'helpModal', 'helpCloseX', 'helpCloseBtn', 'leaveBtn', 'handoverBtn',
  'settingsModal', 'settingsClose', 'settingsCloseBtn', 'setSens', 'setInvert', 'setCam', 'setQuality', 'setJoySide', 'setUiScale', 'setFps', 'netDetails',
  'playersModal', 'playersClose', 'playerList', 'roomInfo',
  'laptopModal', 'lpClose', 'lpThumb', 'lpTitle', 'lpBy', 'lpProgFill', 'lpTime', 'lpPrev', 'lpPlay', 'lpNext', 'lpVol', 'lpMute',
  'lpUrl', 'lpUrlForm', 'lpAdd', 'lpQueue', 'lpQueueCount', 'lpHistory', 'lpStatus', 'lpRole', 'lpVoteSkip',
  'wishModal', 'wishClose', 'wishList', 'wishInput', 'wishSend', 'wishForm',
  'emoteModal', 'emoteClose', 'emoteGrid',
  'endModal', 'endEmoji', 'endTitle', 'endText', 'rejoinBtn', 'menuBtn',
  'voiceAudio', 'jukeboxPlayer',
].forEach((id) => { UI[id] = g(id); });
UI.canvas = UI.scene; // the WebGL canvas is #scene
