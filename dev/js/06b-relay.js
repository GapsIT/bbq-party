// ---------------------------------------------------------------------------
// MQTT relay fallback — used when direct WebRTC connections fail.
//
// Strict NATs, carrier-grade NAT and UDP-blocking networks often make direct
// WebRTC connections impossible even through TURN. This module tunnels the
// exact same host↔guest message protocol over public MQTT brokers via plain
// outbound WebSocket (WSS), which virtually every network allows. WebRTC is
// still tried first — it has far lower latency and carries voice chat; the
// relay is a fallback.
//
// Topics (room code keeps rooms separated):
//   cfbbq/v2/<code>/beacon        host → anyone: "the room exists" heartbeat
//   cfbbq/v2/<code>/c2h/<gid>     guest → host (one topic per guest)
//   cfbbq/v2/<code>/h2c/<gid>     host → one guest (unicast; no cross-talk)
//   cfbbq/v2/lobby                public rooms advertise themselves here
//
// The host opens a link to every broker in RELAY_BROKERS so guests can use
// whichever one their network allows. Guests probe all brokers in parallel and
// use the first one that shows a beacon, then send the normal `hello` and
// receive `welcome` — everything downstream of the join is the unchanged game
// protocol.
//
// Note: public brokers are shared sandboxes; room codes gate access the same
// way the WebRTC path uses them. Each guest also gets a random 40-bit id, so
// third parties cannot read or forge that guest's host stream without it.
// ---------------------------------------------------------------------------
function relayLog(...a) { try { console.info('[relay]', ...a); } catch (err) { /* ignore */ } }

// ---- minimal MQTT 3.1.1 codec (QoS 0) ---------------------------------------
function mqttRemainingLen(n) {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 128;
    out.push(b);
  } while (n > 0);
  return out;
}

function mqttStrBytes(s) {
  const bytes = new TextEncoder().encode(s);
  return [bytes.length >> 8, bytes.length & 255, ...bytes];
}

function mqttPkt(type, flags, bodyBytes) {
  const len = mqttRemainingLen(bodyBytes.length);
  return new Uint8Array([(type << 4) | flags, ...len, ...bodyBytes]);
}

function mqttConnectPkt(clientId) {
  return mqttPkt(1, 0, [...mqttStrBytes('MQTT'), 4, 0x02, 0, 30, ...mqttStrBytes(clientId)]);
}

function mqttSubscribePkt(pktId, topic) {
  return mqttPkt(8, 2, [pktId >> 8, pktId & 255, ...mqttStrBytes(topic), 0]);
}

function mqttUnsubscribePkt(pktId, topic) {
  return mqttPkt(10, 2, [pktId >> 8, pktId & 255, ...mqttStrBytes(topic)]);
}

function mqttPublishPkt(topic, payloadStr) {
  const head = mqttStrBytes(topic);
  const pl = new TextEncoder().encode(payloadStr);
  const out = new Uint8Array(head.length + pl.length);
  out.set(head, 0);
  out.set(pl, head.length);
  return mqttPkt(3, 0, out);
}

// Parse one MQTT packet from buf at offset; null when incomplete.
function mqttTakePacket(buf, off) {
  if (off + 2 > buf.length) return null;
  const type = buf[off] >> 4;
  let p = off + 1, mult = 1, len = 0, b;
  do {
    if (p >= buf.length) return null;
    b = buf[p++];
    len += (b & 127) * mult;
    mult *= 128;
  } while (b & 128);
  if (p + len > buf.length) return null;
  return { type, body: buf.subarray(p, p + len), nextOff: p + len };
}

// ---- a single broker connection ---------------------------------------------
function makeRelayLink(url) {
  const link = {
    url,
    ws: null,
    open: false,
    connecting: false,
    buf: null,
    pktId: 1,
    keepAlive: 0,
    closedByUs: false,
    onPublish: null, // (topic, payloadString) => void
    onDown: null,   // () => void — unexpected disconnect
    connect() {
      if (link.connecting || link.open) return Promise.resolve(link);
      link.connecting = true;
      link.closedByUs = false;
      return new Promise((resolve, reject) => {
        let settled = false;
        let ws = null;
        const fail = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; ws.close(); } } catch (err) { /* ignore */ }
          link.connecting = false;
          reject(new Error('relay-link'));
        };
        const timer = setTimeout(fail, 5000);
        try {
          ws = new WebSocket(url, 'mqtt');
        } catch (err) { fail(); return; }
        ws.binaryType = 'arraybuffer';
        ws.onopen = () => { try { ws.send(mqttConnectPkt('cfbbq-' + randomId())); } catch (err) { fail(); } };
        ws.onmessage = (ev) => {
          const arr = new Uint8Array(ev.data);
          if (arr.length < 4 || arr[0] !== 0x20) return fail(); // not CONNACK / rejected
          clearTimeout(timer);
          settled = true;
          link.ws = ws;
          link.open = true;
          link.connecting = false;
          link.buf = null;
          link.keepAlive = setInterval(() => {
            if (link.ws && link.ws.readyState === 1) { try { link.ws.send(new Uint8Array([0xc0, 0x00])); } catch (err) { /* ignore */ } }
          }, 20000);
          ws.onmessage = (e2) => relayFeedParser(link, e2.data);
          ws.onclose = () => relayLinkDown(link);
          ws.onerror = () => relayLinkDown(link);
          resolve(link);
        };
        ws.onclose = fail;
        ws.onerror = fail;
      });
    },
    subscribe(topic) {
      if (!link.ws || link.ws.readyState !== 1) return;
      try { link.ws.send(mqttSubscribePkt(link.pktId++, topic)); } catch (err) { /* ignore */ }
    },
    unsubscribe(topic) {
      if (!link.ws || link.ws.readyState !== 1) return;
      try { link.ws.send(mqttUnsubscribePkt(link.pktId++, topic)); } catch (err) { /* ignore */ }
    },
    publish(topic, payloadStr) {
      if (!link.ws || link.ws.readyState !== 1) return false;
      try { link.ws.send(mqttPublishPkt(topic, payloadStr)); return true; } catch (err) { return false; }
    },
    close() {
      link.closedByUs = true;
      if (link.keepAlive) { clearInterval(link.keepAlive); link.keepAlive = 0; }
      try { if (link.ws) link.ws.close(); } catch (err) { /* ignore */ }
      link.ws = null;
      link.open = false;
      link.buf = null;
    },
  };
  return link;
}

function relayFeedParser(link, chunk) {
  let buf = link.buf;
  const incoming = chunk instanceof ArrayBuffer ? new Uint8Array(chunk) : new Uint8Array(chunk);
  if (buf && buf.length) {
    const merged = new Uint8Array(buf.length + incoming.length);
    merged.set(buf);
    merged.set(incoming, buf.length);
    buf = merged;
  } else {
    buf = incoming;
  }
  let off = 0;
  for (;;) {
    const pkt = mqttTakePacket(buf, off);
    if (!pkt) break;
    off = pkt.nextOff;
    if (pkt.type === 3 && link.onPublish) {
      const tl = (pkt.body[0] << 8) | pkt.body[1];
      const topic = new TextDecoder().decode(pkt.body.subarray(2, 2 + tl));
      const payload = new TextDecoder().decode(pkt.body.subarray(2 + tl));
      try { link.onPublish(topic, payload); } catch (err) { console.warn('[relay] handler error', err); }
    }
  }
  link.buf = off < buf.length ? buf.subarray(off) : null;
}

function relayLinkDown(link) {
  if (!link.open) return;
  if (link.keepAlive) { clearInterval(link.keepAlive); link.keepAlive = 0; }
  link.ws = null;
  link.open = false;
  link.buf = null;
  if (link.onDown) link.onDown();
}

// ---- host side ----------------------------------------------------------------
const relayHost = {
  links: [],          // one link per broker
  guests: new Map(),  // guestId -> { conn, ctx, link, lastSeen }
  beaconTimer: null,
  lobbyTimer: null,
  retryTimer: null,
  started: false,
  code: '',
  lobbyCb: null,      // test hook: called with the lobby payload
};

function relayTopicBase(code) {
  return RELAY_PREFIX + code;
}

function relayHostStart(code) {
  relayHostStop();
  relayHost.started = true;
  relayHost.code = code;
  relayHost.links = RELAY_BROKERS.map((url) => {
    const link = makeRelayLink(url);
    link.onPublish = (topic, payload) => relayHostPublish(code, link, topic, payload);
    link.onDown = () => {
      setTimeout(() => {
        if (!relayHost.started || relayHost.code !== code || link.open) return;
        link.connect().then(() => {
          if (!relayHost.started) { link.close(); return; }
          link.subscribe(relayTopicBase(code) + '/c2h/+');
          relayLog('link re-established', link.url);
        }).catch(() => {});
      }, 15000);
    };
    return link;
  });
  const connectAll = () => {
    for (const link of relayHost.links) {
      if (link.open || link.connecting) continue;
      link.connect().then(() => {
        if (!relayHost.started) { link.close(); return; }
        link.subscribe(relayTopicBase(code) + '/c2h/+');
        netLog('relay', 'listening on ' + link.url.replace('wss://', ''));
        relayLog('listening on', link.url);
      }).catch(() => relayLog('broker unreachable:', link.url));
    }
  };
  connectAll();
  relayHost.retryTimer = setInterval(() => { if (relayHost.started) connectAll(); }, 20000);
  relayHost.beaconTimer = setInterval(relayHostBeacon, 2000);
  relayHost.lobbyTimer = setInterval(relayHostLobby, 8000);
}

function relayHostBeacon() {
  if (!relayHost.started || state.mode !== 'playing' || state.role !== 'host') return;
  const payload = JSON.stringify({
    t: 'hb', v: PROTOCOL, n: state.players.size, max: state.capacity, host: state.players.get(state.myNid)?.name || '',
  });
  for (const link of relayHost.links) link.publish(relayTopicBase(relayHost.code) + '/beacon', payload);
}

function relayHostLobby() {
  if (!relayHost.started || !state.isPublic || state.mode !== 'playing' || state.role !== 'host') return;
  const me = state.players.get(state.myNid);
  const payload = JSON.stringify({
    t: 'lobby', v: PROTOCOL, code: relayHost.code, host: me ? me.name : '', n: state.players.size, max: state.capacity,
    act: state.activity ? state.activity.kind : '',
  });
  for (const link of relayHost.links) link.publish(RELAY_PREFIX + 'lobby', payload);
  if (relayHost.lobbyCb) { try { relayHost.lobbyCb(JSON.parse(payload)); } catch (err) { /* ignore */ } }
}

function relayHostPublish(code, link, topic, payload) {
  const base = relayTopicBase(code) + '/';
  if (!topic.startsWith(base)) return;
  const rest = topic.slice(base.length);
  let msg = null;
  try { msg = JSON.parse(payload); } catch (err) { return; }
  if (rest === 'beacon') return; // our own echo
  if (rest.startsWith('c2h/')) {
    const guestId = rest.slice(4);
    if (!/^[0-9a-f]{8,16}$/.test(guestId)) return;
    relayHostGuestMessage(code, link, guestId, msg);
  }
}

// Cap on half-open relay handshakes so a flooder cannot exhaust the host.
const RELAY_MAX_PENDING = 8;
function relayHostGuestMessage(code, link, guestId, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'hb' || msg.t === 'lobby') return;
  let entry = relayHost.guests.get(guestId);
  if (!entry && msg.t === 'hello') {
    if (state.mode !== 'playing' || state.role !== 'host') return;
    let pending = 0;
    for (const e of relayHost.guests.values()) if (!e.ctx.welcomed) pending++;
    if (pending >= RELAY_MAX_PENDING) return;
    if (relayHost.guests.size >= state.capacity + RELAY_MAX_PENDING) {
      // Room is packed — tell the guest politely instead of ignoring them.
      link.publish(relayTopicBase(code) + '/h2c/' + guestId, JSON.stringify({ t: 'full', max: state.capacity }));
      return;
    }
    entry = relayMakeGuestConn(code, link, guestId);
    relayHost.guests.set(guestId, entry);
    hostOnConnection(entry.conn); // registers the data/close handlers
  }
  if (!entry) return;
  entry.lastSeen = Date.now();
  if (msg.t === 'bye') {
    relayCloseGuest(null, guestId);
    return;
  }
  if (entry.conn.open && entry.conn._dataHandler) {
    try { entry.conn._dataHandler(msg); } catch (err) { console.warn('[relay] bad message from guest', err); }
  }
}

// A PeerJS-DataConnection-compatible adapter for one relay guest. It supports
// the same on()/send()/close() surface the host code already uses.
function relayMakeGuestConn(code, link, guestId) {
  const conn = {
    open: false,
    peer: 'relay-' + guestId,
    _isRelayConn: true,
    _link: link,
    _guestId: guestId,
    _dataHandler: null,
    _closeHandler: null,
    _errorHandler: null,
    on(event, fn) {
      if (event === 'data') conn._dataHandler = fn;
      else if (event === 'close') conn._closeHandler = fn;
      else if (event === 'error') conn._errorHandler = fn;
    },
    send(msg) {
      if (!conn.open) return false;
      return link.publish(relayTopicBase(code) + '/h2c/' + guestId, JSON.stringify(msg));
    },
    close() {
      relayCloseGuest(code, guestId);
    },
  };
  conn.open = true;
  return { conn, link, lastSeen: Date.now() };
}

function relayCloseGuest(code, guestId) {
  const entry = relayHost.guests.get(guestId);
  if (!entry) return;
  relayHost.guests.delete(guestId);
  if (entry.conn.open) {
    entry.conn.open = false;
    if (entry.conn._closeHandler) { try { entry.conn._closeHandler(); } catch (err) { /* ignore */ } }
  }
}

// Called from the host logic tick: drop relay guests that went silent.
function relayHostSweep() {
  if (!relayHost.started) return;
  const now = Date.now();
  for (const [guestId, entry] of Array.from(relayHost.guests)) {
    const limit = entry.ctx.welcomed ? 13000 : 10000;
    if (now - entry.lastSeen > limit) {
      relayLog('guest went silent, dropping', guestId);
      relayCloseGuest(null, guestId);
    }
  }
}

function relayHostStop() {
  relayHost.started = false;
  if (relayHost.beaconTimer) { clearInterval(relayHost.beaconTimer); relayHost.beaconTimer = null; }
  if (relayHost.lobbyTimer) { clearInterval(relayHost.lobbyTimer); relayHost.lobbyTimer = null; }
  if (relayHost.retryTimer) { clearInterval(relayHost.retryTimer); relayHost.retryTimer = null; }
  for (const [, entry] of relayHost.guests) {
    if (entry.conn.open) {
      entry.conn.open = false;
      if (entry.conn._closeHandler) { try { entry.conn._closeHandler(); } catch (err) { /* ignore */ } }
    }
  }
  relayHost.guests.clear();
  for (const link of relayHost.links) link.close();
  relayHost.links = [];
}

// Test hook: feed a guest message straight into the host as if it arrived on a
// broker link. `link` only needs publish()/open — used by the load simulator.
function relayInjectGuest(link, guestId, msg) {
  const code = relayHost.code || state.code;
  relayHostGuestMessage(code, link, guestId, msg);
}

// ---- guest side ---------------------------------------------------------------
// Probe every broker in parallel; resolves the link that first shows a host
// beacon, or null when none does within the budget.
function relayGuestProbe(code, budgetMs = 6000) {
  const base = relayTopicBase(code);
  return new Promise((resolve) => {
    let settled = false;
    const links = [];
    const finish = (winner) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const l of links) {
        if (l !== winner) { l.onPublish = null; l.onDown = null; l.close(); }
      }
      resolve(winner || null);
    };
    const timer = setTimeout(() => finish(null), budgetMs);
    if (!window.WebSocket) { finish(null); return; }
    for (const url of RELAY_BROKERS) {
      const link = makeRelayLink(url);
      links.push(link);
      link.connect().then(() => {
        if (settled) { link.close(); return; }
        link.onPublish = (topic) => { if (topic === base + '/beacon') finish(link); };
        link.onDown = () => { /* one broker down is fine while the others are probing */ };
        link.subscribe(base + '/beacon');
      }).catch(() => { /* this broker is unreachable on this network */ });
    }
  });
}

// Landing page: collect public-room adverts for a short while.
function relayListPublicRooms(ms = 3500) {
  return new Promise((resolve) => {
    const rooms = new Map();
    const links = [];
    const done = () => {
      clearTimeout(timer);
      for (const l of links) { l.onPublish = null; l.onDown = null; l.close(); }
      resolve(Array.from(rooms.values()).sort((a, b) => b.n - a.n));
    };
    const timer = setTimeout(done, ms);
    if (!window.WebSocket) { done(); return; }
    for (const url of RELAY_BROKERS) {
      const link = makeRelayLink(url);
      links.push(link);
      link.connect().then(() => {
        link.onPublish = (topic, payload) => {
          if (topic !== RELAY_PREFIX + 'lobby') return;
          try {
            const m = JSON.parse(payload);
            if (m && m.t === 'lobby' && m.v === PROTOCOL && validRoomCode(String(m.code || ''))) {
              rooms.set(m.code, { code: m.code, host: cleanName(m.host) || 'Host', n: clamp(Math.trunc(m.n) || 1, 1, HARD_MAX_PLAYERS), max: clamp(Math.trunc(m.max) || MAX_PLAYERS, 1, HARD_MAX_PLAYERS), act: String(m.act || '').slice(0, 16) });
            }
          } catch (err) { /* ignore */ }
        };
        link.subscribe(RELAY_PREFIX + 'lobby');
      }).catch(() => { /* unreachable */ });
    }
  });
}

// Build the guest-side conn adapter and send the hello. `wire` receives the
// conn so the caller can register its join-phase handlers before the hello.
function relayGuestJoin(link, code, guestId, wire) {
  const base = relayTopicBase(code);
  const conn = {
    open: true,
    peer: 'relay-host',
    _isRelayConn: true,
    _handlers: Object.create(null),
    on(event, fn) {
      conn._handlers[event] = fn;
    },
    emit(event, arg) {
      const fn = conn._handlers[event];
      if (fn) { try { fn(arg); } catch (err) { console.warn('[relay] handler error', err); } }
    },
    send(msg) {
      if (!conn.open) return false;
      return link.publish(base + '/c2h/' + guestId, JSON.stringify(msg));
    },
    close(sendBye = true) {
      if (!conn.open) return;
      if (sendBye) { try { link.publish(base + '/c2h/' + guestId, JSON.stringify({ t: 'bye' })); } catch (err) { /* ignore */ } }
      conn.open = false;
      link.onPublish = null;
      link.onDown = null;
      link.close();
      conn.emit('close');
    },
  };
  link.onPublish = (topic, payload) => {
    if (topic !== base + '/h2c/' + guestId) return;
    let msg = null;
    try { msg = JSON.parse(payload); } catch (err) { return; }
    conn.emit('data', msg);
  };
  link.onDown = () => {
    if (conn.open) {
      conn.open = false;
      conn.emit('close');
    }
  };
  link.subscribe(base + '/h2c/' + guestId);
  wire(conn);
  conn.send({ t: 'hello', name: pendingPlayerName(), v: PROTOCOL, sid: state.mySid });
  // Keep-alive so the host's sweep never drops an idle (seated / sleeping) guest.
  conn._hb = setInterval(() => { if (conn.open) conn.send({ t: 'hb' }); else clearInterval(conn._hb); }, 2500);
  return conn;
}

// Shared cleanup for teardown paths (safe on both roles).
function relayTeardown() {
  if (state.role === 'host') relayHostStop();
}
