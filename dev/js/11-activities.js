// ---------------------------------------------------------------------------
// Activities & mini-games — host-run state machines with a shared lifecycle:
//   lobby (join window) → running → results (8 s) → reset.
// The host owns state.activity and broadcasts it whenever it changes (plus a
// 1 Hz refresh). Clients render the activities panel and the world props
// (treasure chests, race beacons, chair highlights) from that state.
// ---------------------------------------------------------------------------
const ACTIVITY_NAMES = {
  musical: 'Musical Chairs', treasure: 'Treasure Hunt', race: 'Campsite Race', cookoff: 'BBQ Cook-off',
  danceoff: 'Dance-off', reaction: 'Reaction Duel', hide: 'Hide & Seek', truth: 'Truth or Dare',
};
const ACTIVITY_DESC = {
  musical: 'Circle the chairs while the tune plays — when it stops, grab a seat! Last one sitting wins.',
  treasure: '8 glowing chests are hidden around the grounds. Find the most before time runs out!',
  race: 'Sprint through all 8 checkpoints around the campsite in order. First back to the gate wins.',
  cookoff: '90 seconds on the clock — serve and eat golden food. Most points wins.',
  danceoff: 'Tap GROOVE on the beat! Perfect timing scores double. Groove master wins.',
  reaction: 'Wait for GO… then tap as fast as you can. Tap early and you lose the round. Best of 3.',
  hide: 'One seeker, everyone else hides. The seeker has 2 minutes to tag everyone.',
  truth: 'Take turns answering a truth or taking a dare. Nothing recorded — just for laughs.',
};
const ACTIVITY_MIN = { musical: 2, treasure: 1, race: 2, cookoff: 1, danceoff: 2, reaction: 2, hide: 2, truth: 2 };
const ACTIVITY_LOBBY_MS = { musical: 25000, treasure: 20000, race: 20000, cookoff: 20000, danceoff: 20000, reaction: 20000, hide: 30000, truth: 25000 };
const TRUTH_PROMPTS = [
  'What is your New Year resolution?', 'What was the best thing you ate this year?', 'Who here would you swap lives with for a day?',
  'What is the most useless skill you have?', 'Describe your perfect party in three words.', 'What song will you dance to first this year?',
  'What is a small thing that made you smile this week?', 'If you could teleport anywhere right now, where?', 'What is your go-to karaoke song?',
  'What is the best gift you have ever given?', 'Cake or ice cream — defend your answer.', 'What are you most looking forward to this year?',
];
const DARE_PROMPTS = [
  'Do your best dance move for 5 seconds!', 'Tell everyone a joke — right now.', 'Speak in a dramatic movie-trailer voice for your next 3 messages.',
  'Give the person on your left a compliment.', 'Do 3 jumping jacks (press Space!).', 'Sing the first line of any song.',
  'Wave at everyone for 10 seconds.', 'Say "Happy New Year" in three different accents.', 'Trade seats with someone.',
  'Make a toast to the grill master.', 'Do your best robot dance.', 'Post a wish on the wishes board!',
];

function emptyActivity() { return null; }

function activityEncodeState() {
  const a = state.activity;
  if (!a) return null;
  return JSON.parse(JSON.stringify({
    kind: a.kind, phase: a.phase, at: a.at, players: a.players, data: a.data, results: a.results || null,
  }));
}
function activityDecodeState(d) {
  if (!d || typeof d !== 'object' || !ACTIVITY_NAMES[d.kind]) return null;
  const players = {};
  if (d.players && typeof d.players === 'object') {
    for (const k of Object.keys(d.players)) {
      const nid = Number(k);
      if (Number.isInteger(nid) && d.players[k] && typeof d.players[k] === 'object') players[nid] = Object.assign({ score: 0, out: false }, d.players[k]);
    }
  }
  return {
    kind: d.kind, phase: ['lobby', 'running', 'results'].includes(d.phase) ? d.phase : 'lobby', at: d.at || {},
    players, data: d.data && typeof d.data === 'object' ? d.data : {}, results: Array.isArray(d.results) ? d.results.slice(0, 20) : null,
  };
}

function activityCommit(reason) {
  if (state.role !== 'host' || !state.activity) return;
  bcast({ t: 'game', d: activityEncodeState() });
  updateActivityUI();
  refreshActivityWorld();
  void reason;
}

function hostActivityMessage(nid, msg) {
  const a = state.activity;
  const p = state.players.get(nid);
  if (!p) return;
  if (msg.a === 'start') {
    if (a) { sendTo(p.conn, { t: 'sys', text: `Finish ${ACTIVITY_NAMES[a.kind]} first — one activity at a time.` }, true); return; }
    if (!rateOk(p, 'gstart', 4000)) return;
    hostActivityStart(String(msg.kind), nid);
    return;
  }
  if (msg.a === 'cancel') {
    if (nid !== state.myNid) return;
    hostActivityEnd(`Activity cancelled by the host.`);
    return;
  }
  if (!a) return;
  if (msg.a === 'join') { if (a.phase === 'lobby') { a.players[nid] = a.players[nid] || { score: 0, out: false, order: Object.keys(a.players).length }; addSystemLine(`${p.name} joined ${ACTIVITY_NAMES[a.kind]}!`, ''); activityCommit('join'); } return; }
  if (msg.a === 'leave') { if (a.players[nid]) { delete a.players[nid]; activityCommit('leave'); } return; }
  if (!a.players[nid] || a.players[nid].out) return;
  const d = a.data;
  switch (a.kind) {
    case 'treasure':
      if (msg.a === 'find' && a.phase === 'running') {
        const c = d.chests && d.chests[Number(msg.i)];
        if (!c || c.by) return;
        if (dist2D(p.x, p.z, c.x, c.z) > 3.0) return;
        c.by = nid;
        a.players[nid].score = (a.players[nid].score || 0) + 1;
        bcast({ t: 'act', a: 'emote', n: nid, e: 'cheer2', d: 1400 });
        applyActEvent({ t: 'act', a: 'emote', n: nid, e: 'cheer2', d: 1400 });
        addSystemLine(`⭐ ${p.name} found a treasure chest (${a.players[nid].score})!`, 'good');
        if (a.players[nid].score >= 5) hostActivityFinish();
        else activityCommit('find');
      }
      break;
    case 'danceoff':
      if (msg.a === 'tap' && a.phase === 'running') {
        const now = Date.now();
        const beat = d.bpm / 60;
        const since = (now - d.beatStart) / 1000;
        const phase = since * beat;
        const off = Math.abs(phase - Math.round(phase)) / beat * 1000; // ms from nearest beat
        const beatIdx = Math.round(phase);
        if (a.players[nid].lastBeat === beatIdx) return; // one tap per beat
        a.players[nid].lastBeat = beatIdx;
        if (off <= 90) a.players[nid].score += 2; else if (off <= 240) a.players[nid].score += 1; else a.players[nid].score += 0;
        if (off <= 240) { p.emote = p.emote || 1; }
      }
      break;
    case 'reaction':
      if (msg.a === 'tap' && a.phase === 'running') {
        const r = d.rounds && d.rounds[d.round];
        if (!r) return;
        if (!r.goAt) { a.players[nid].early = true; a.players[nid].score -= 1; activityCommit('early'); return; }
        if (r.winner) return;
        if (Date.now() < r.goAt) { a.players[nid].early = true; a.players[nid].score -= 1; activityCommit('early'); return; }
        if (a.players[nid].early) return;
        r.winner = nid;
        a.players[nid].score += 3;
        r.reaction = Date.now() - r.goAt;
        addSystemLine(`⚡ ${p.name} wins the round (${r.reaction} ms)!`, 'good');
        activityCommit('round');
      }
      break;
    case 'hide':
      if (msg.a === 'tag' && a.phase === 'running' && d.phase === 'seeking' && d.seeker === nid) {
        const t = state.players.get(Number(msg.to));
        if (!t || !a.players[t.nid] || a.players[t.nid].out) return;
        if (dist2D(p.x, p.z, t.x, t.z) > 2.4) return;
        a.players[t.nid].out = true;
        t.canMove = false;
        bcast({ t: 'act', a: 'emote', n: t.nid, e: 'cheer', d: 1200 });
        applyActEvent({ t: 'act', a: 'emote', n: t.nid, e: 'cheer', d: 1200 });
        addSystemLine(`🔍 ${p.name} found ${t.name}! ${Object.values(a.players).filter((q) => !q.out && q.role !== 'seeker').length} left.`, '');
        activityCommit('tag');
      }
      break;
    case 'truth':
      if (msg.a === 'choose' && a.phase === 'running' && d.turn === nid && !d.prompt) {
        const c = msg.c === 'dare' ? 'dare' : 'truth';
        const list = c === 'dare' ? DARE_PROMPTS : TRUTH_PROMPTS;
        d.choice = c;
        d.prompt = list[Math.floor(Math.random() * list.length)];
        addSystemLine(`🎯 ${p.name} chose ${c}: ${d.prompt}`, 'good');
        activityCommit('choose');
      } else if (msg.a === 'done' && a.phase === 'running' && d.turn === nid && d.prompt) {
        hostTruthNext();
      }
      break;
    default:
      break;
  }
}

function hostActivityStart(kind, byNid) {
  if (!ACTIVITY_NAMES[kind]) return;
  const by = state.players.get(byNid);
  state.activity = {
    kind, phase: 'lobby', at: { lobbyEnd: Date.now() + (ACTIVITY_LOBBY_MS[kind] || 20000) },
    players: byNid === state.myNid ? { [state.myNid]: { score: 0, out: false, order: 0 } } : { [byNid]: { score: 0, out: false, order: 0 } },
    data: {}, results: null,
  };
  addSystemLine(`🎮 ${by ? by.name : 'Someone'} started ${ACTIVITY_NAMES[kind]}! Open the activities board (G) to join — ${Math.round((ACTIVITY_LOBBY_MS[kind] || 20000) / 1000)}s to join.`, 'good');
  playSfx('ready');
  activityCommit('start');
}

function hostActivityBegin() {
  const a = state.activity;
  const n = Object.keys(a.players).length;
  if (n < (ACTIVITY_MIN[a.kind] || 1)) { hostActivityEnd(`Not enough players for ${ACTIVITY_NAMES[a.kind]} (need ${ACTIVITY_MIN[a.kind]}).`); return; }
  a.phase = 'running';
  const now = Date.now();
  const d = a.data;
  switch (a.kind) {
    case 'musical': {
      d.round = 1; d.musicOn = true; d.musicUntil = now + rndRange(5000, 11000); d.grabUntil = 0; d.allowed = n - 1;
      addSystemLine('🎵 Musical chairs: circle the chairs — sit only when the music stops!', 'good');
      break;
    }
    case 'treasure': {
      const spots = TREASURE_SPOTS.slice();
      for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
      d.chests = spots.slice(0, 8).map(([x, z], i) => ({ i, x, z, by: 0 }));
      a.at.end = now + 180000;
      addSystemLine('⭐ Treasure hunt: 8 glowing chests are hidden around the grounds — find 5 to win instantly!', 'good');
      break;
    }
    case 'race': {
      d.cp = {}; // nid -> next checkpoint index
      a.at.end = now + 240000; a.at.goAt = now + 5000;
      for (const nid of Object.keys(a.players)) { const pl = state.players.get(Number(nid)); if (pl) { pl.x = RACE_CP[0].x + (Math.random() - 0.5) * 3; pl.z = RACE_CP[0].z + (Math.random() - 0.5) * 3; pl.canMove = false; pl._mt = now; pl._credit = 0; const ch = chars.get(pl.nid); if (ch) ch.snap = true; } }
      addSystemLine('🏁 Race: everyone is at the start gate. GO in 5 seconds — follow the glowing checkpoints in order!', 'good');
      break;
    }
    case 'cookoff': { a.at.end = now + 90000; addSystemLine('🍖 BBQ cook-off: 90 seconds — eat golden food for points!', 'good'); break; }
    case 'danceoff': { d.bpm = 100; d.beatStart = now + 2000; a.at.end = now + 42000; addSystemLine('💃 Dance-off: hit GROOVE! on every beat. Perfect = 2 pts.', 'good'); break; }
    case 'reaction': { d.round = 0; d.rounds = [0, 1, 2].map(() => ({ goAt: 0, winner: 0, reaction: 0, startAt: 0 })); d.rounds[0].startAt = now + 1500; addSystemLine('⚡ Reaction duel: wait for GO, then tap as fast as you can!', 'good'); break; }
    case 'hide': {
      const ids = Object.keys(a.players).map(Number);
      d.seeker = ids[Math.floor(Math.random() * ids.length)];
      d.phase = 'hiding'; d.hideUntil = now + 20000; a.at.end = now + 140000;
      for (const nid of ids) { a.players[nid].role = nid === d.seeker ? 'seeker' : 'hider'; a.players[nid].out = false; }
      const sk = state.players.get(d.seeker);
      if (sk) { sk.x = GATE.x; sk.z = GATE.z; sk.canMove = false; sk._mt = now; sk._credit = 0; const ch = chars.get(sk.nid); if (ch) ch.snap = true; }
      addSystemLine(`🔍 ${sk ? sk.name : 'Someone'} is the seeker! Hiders, you have 20 seconds — scatter!`, 'good');
      break;
    }
    case 'truth': { d.turns = 0; d.maxTurns = 8; d.turn = 0; d.choice = null; d.prompt = null; hostTruthNext(true); addSystemLine('🎲 Truth or Dare: take turns — be kind and have fun!', 'good'); break; }
    default: break;
  }
  if (a.kind !== 'truth') activityCommit('begin');
}

function hostTruthNext(first = false) {
  const a = state.activity;
  const d = a.data;
  if (!first) d.turns++;
  if (d.turns >= d.maxTurns) { hostActivityFinish(); return; }
  const ids = Object.keys(a.players).map(Number).filter((nid) => state.players.has(nid));
  if (!ids.length) { hostActivityEnd('Nobody left to play.'); return; }
  d.turn = first ? ids[0] : ids[d.turns % ids.length];
  d.choice = null;
  d.prompt = null;
  activityCommit('truth-turn');
}

function hostActivityFinish() {
  const a = state.activity;
  a.phase = 'results';
  a.at.resultsUntil = Date.now() + 9000;
  const rows = Object.keys(a.players).map((nid) => ({ n: Number(nid), name: (state.players.get(Number(nid)) || {}).name || 'Someone', score: a.players[nid].score || 0, out: !!a.players[nid].out }));
  rows.sort((x, y) => y.score - x.score || (x.out ? 1 : 0) - (y.out ? 1 : 0));
  a.results = rows.slice(0, 8);
  const winners = rows.filter((r) => r.score === rows[0].score && (rows[0].score > 0 || !r.out));
  for (const w of winners) { const p = state.players.get(w.n); if (p) p.trophies = (p.trophies || 0) + 1; }
  const names = winners.map((w) => w.name).join(', ');
  addSystemLine(a.kind === 'hide' && a.data.phase === 'seeking' && Object.values(a.players).some((q) => q.role === 'hider' && !q.out)
    ? `🏆 The hiders win hide & seek! Time ran out. 🎉` : `🏆 ${names || 'Nobody'} win${winners.length === 1 ? 's' : ''} ${ACTIVITY_NAMES[a.kind]}! 🎉`, 'good');
  bcast({ t: 'act', a: 'emote', n: winners[0] ? winners[0].n : 0, e: 'cheer2', d: 2600 });
  if (winners[0]) applyActEvent({ t: 'act', a: 'emote', n: winners[0].n, e: 'cheer2', d: 2600 });
  for (const nid of Object.keys(a.players)) { const p = state.players.get(Number(nid)); if (p) p.canMove = true; }
  playSfx('cheer');
  activityCommit('results');
}

function hostActivityEnd(text) {
  const a = state.activity;
  if (!a) return;
  for (const nid of Object.keys(a.players)) { const p = state.players.get(Number(nid)); if (p) p.canMove = true; }
  state.activity = null;
  if (text) addSystemLine(text, 'warn');
  activityCommit('end');
}

// Hooks from other systems
function hostActivityEvent(type, p) {
  const a = state.activity;
  if (!a || !p) return;
  if (type === 'eat' && a.kind === 'cookoff' && a.phase === 'running' && a.players[p.nid]) {
    if (p.lastEat && p.lastEat.q === 2) a.players[p.nid].score = (a.players[p.nid].score || 0) + 3;
    else if (p.lastEat) a.players[p.nid].score = (a.players[p.nid].score || 0) + (p.lastEat.q === 1 ? 1 : 0);
    activityCommit('eat');
  }
  if (type === 'left' && a.players[p.nid]) {
    if (a.phase === 'lobby') delete a.players[p.nid];
    else { a.players[p.nid].out = true; }
    activityCommit('left');
  }
  if (type === 'stand' && a.kind === 'musical' && a.phase === 'running' && a.data.phase === 'grab' && a.players[p.nid]) {
    // Standing up during the grab window is allowed; sitting counts at the end.
  }
}

// Only alive players may grab a chair, only when the music is off, and only
// the chairs still in play (the rest are "removed" each round).
function activityCanUseSpot(nid, spotId) {
  const a = state.activity;
  if (!a) return true;
  const sp = SPOTS[spotId];
  if (a.kind === 'musical' && sp.group === 'mc' && a.phase === 'running') {
    const me = a.players[nid];
    if (!me || me.out) return false;
    const idx = spotId - SPOTS.findIndex((s) => s.group === 'mc');
    if (idx >= a.data.allowed) return false;
    if (a.data.musicOn) {
      // Sat while the music was still playing → out!
      me.out = true;
      addSystemLine(`🎵 ${(state.players.get(nid) || {}).name || 'Someone'} sat too early — out!`, 'warn');
      activityCommit('early-sit');
      return false;
    }
    return a.data.phase === 'grab';
  }
  return true;
}

function hostActivityTick() {
  const a = state.activity;
  if (!a) return;
  const now = Date.now();
  const d = a.data;
  if (a.phase === 'lobby') {
    if (now >= a.at.lobbyEnd) hostActivityBegin();
    return;
  }
  if (a.phase === 'results') {
    if (now >= a.at.resultsUntil) state.activity = null, activityCommit('reset');
    return;
  }
  switch (a.kind) {
    case 'musical': {
      const alive = Object.keys(a.players).filter((nid) => !a.players[nid].out);
      if (alive.length <= 1) { hostActivityFinish(); return; }
      if (d.musicOn && now >= d.musicUntil) {
        d.musicOn = false; d.phase = 'grab'; d.grabUntil = now + 6500; d.allowed = alive.length - 1;
        addSystemLine('🎵 Music stopped — grab a chair!', 'warn');
        playSfx('ui');
        activityCommit('grab');
      } else if (!d.musicOn && now >= d.grabUntil) {
        // Anyone not seated on an mc chair is out
        let outCount = 0;
        for (const nid of alive) {
          const p = state.players.get(Number(nid));
          const seated = p && p.spot >= 0 && SPOTS[p.spot].group === 'mc';
          if (!seated) { a.players[nid].out = true; outCount++; }
        }
        const still = Object.keys(a.players).filter((nid) => !a.players[nid].out).length;
        if (still <= 1) { hostActivityFinish(); return; }
        addSystemLine(`🎵 Round ${d.round} over — ${outCount} out, ${still} left. Next round…`, '');
        // Stand everyone up for the next round
        for (const nid of alive) {
          const p = state.players.get(Number(nid));
          if (p && p.spot >= 0) {
            const s = SPOTS[p.spot];
            freeSpot(p); p.sleeping = false; p.pose = POSE.IDLE;
            p.x = s.x + s.ox * s.stand; p.z = s.z + s.oz * s.stand;
            const ev = { t: 'act', a: 'stand', n: p.nid, s: p.spot, x: round2(p.x), z: round2(p.z) };
            // p.spot was freed; send the original spot id
            ev.s = s.id;
            bcast(ev); applyActEvent(ev);
          }
        }
        d.round++; d.musicOn = true; d.phase = 'music'; d.musicUntil = now + rndRange(5000, 11000); d.allowed = still - 1;
        activityCommit('round');
      }
      break;
    }
    case 'treasure': if (now >= a.at.end) hostActivityFinish(); break;
    case 'race': {
      if (a.at.goAt && now >= a.at.goAt) {
        a.at.goAt = 0;
        for (const nid of Object.keys(a.players)) { const pl = state.players.get(Number(nid)); if (pl) { pl.canMove = true; pl._mt = now; } }
        addSystemLine('🏁 GO!', 'good');
        playSfx('ready');
        activityCommit('go');
      }
      if (!a.at.goAt) {
        let finishers = 0;
        for (const nid of Object.keys(a.players)) {
          const pl = state.players.get(Number(nid));
          if (!pl || a.players[nid].out) continue;
          const next = d.cp[nid] || 0;
          if (next >= RACE_CP.length) { finishers++; continue; }
          const c = RACE_CP[next];
          if (dist2D(pl.x, pl.z, c.x, c.z) < 3.6) {
            d.cp[nid] = next + 1;
            if (d.cp[nid] >= RACE_CP.length) {
              a.players[nid].out = true; // finished
              a.players[nid].score = Math.max(1, Object.keys(a.players).length - finishers);
              finishers++;
              a.players[nid].finishAt = now;
              addSystemLine(`🏁 ${pl.name} finished the race!`, 'good');
              bcast({ t: 'act', a: 'emote', n: pl.nid, e: 'cheer2', d: 2000 });
              applyActEvent({ t: 'act', a: 'emote', n: pl.nid, e: 'cheer2', d: 2000 });
            } else {
              addSystemLine(`📍 ${pl.name} reached checkpoint ${d.cp[nid]}/${RACE_CP.length}`, '');
            }
            activityCommit('cp');
          }
        }
        if (finishers > 0 && !a.at.firstFinish) a.at.firstFinish = now;
        if (a.at.firstFinish && now - a.at.firstFinish > 20000) { hostActivityFinish(); return; }
      }
      if (now >= a.at.end) hostActivityFinish();
      break;
    }
    case 'cookoff': if (now >= a.at.end) hostActivityFinish(); break;
    case 'danceoff': {
      for (const nid of Object.keys(a.players)) { const pl = state.players.get(Number(nid)); if (pl) pl.emote = pl.emote || ((Number(nid) % DANCES.length) + 1); }
      if (now >= a.at.end) hostActivityFinish();
      break;
    }
    case 'reaction': {
      const r = d.rounds[d.round];
      if (!r) { hostActivityFinish(); return; }
      if (!r.goAt && !r.winner && now >= r.startAt) { r.goAt = now + rndRange(2500, 7000); }
      if (r.goAt && !r.winner && now >= r.goAt) { bcast({ t: 'game', go: d.round, at: r.goAt }); addSystemLine('⚡ GO!', 'good'); playSfx('ready'); r.announced = true; }
      if (r.goAt && (r.winner || now > r.goAt + 2500)) {
        if (!r.winner) addSystemLine('⚡ Nobody reacted in time!', 'warn');
        d.round++;
        const nr = d.rounds[d.round];
        if (nr) { nr.startAt = now + 1500; activityCommit('next-round'); } else { hostActivityFinish(); return; }
      }
      break;
    }
    case 'hide': {
      if (d.phase === 'hiding' && now >= d.hideUntil) {
        d.phase = 'seeking';
        const sk = state.players.get(d.seeker);
        if (sk) sk.canMove = true;
        addSystemLine('🔍 Ready or not, here comes the seeker! You have 2 minutes.', 'good');
        playSfx('ready');
        activityCommit('seek');
      } else if (d.phase === 'seeking') {
        const left = Object.keys(a.players).filter((nid) => a.players[nid].role === 'hider' && !a.players[nid].out).length;
        if (left === 0) { a.players[d.seeker] && (a.players[d.seeker].score = 10); hostActivityFinish(); return; }
        if (now >= a.at.end) { for (const nid of Object.keys(a.players)) if (a.players[nid].role === 'hider' && !a.players[nid].out) a.players[nid].score = 5; hostActivityFinish(); return; }
      }
      break;
    }
    case 'truth': break;
    default: break;
  }
}

// ---------------------------------------------------------------------------
// Client side
// ---------------------------------------------------------------------------
function applyActivityEvent(msg) {
  if (msg.go != null) { activityGo(msg.go); return; }
  state.activity = activityDecodeState(msg.d);
  updateActivityUI();
  refreshActivityWorld();
  if (state.activity && state.activity.kind === 'musical') syncMusicChairsAudio();
}

function activityGo(round) {
  UI.actMain.classList.remove('hidden');
  UI.actMain.textContent = '';
  const go = document.createElement('button');
  go.className = 'btn btn-small btn-primary act-go';
  go.type = 'button';
  go.textContent = 'GO!';
  go.addEventListener('click', () => { sendToHost({ t: 'game', a: 'tap' }); go.remove(); });
  UI.actMain.appendChild(go);
  playSfx('ready');
  showToast('⚡ GO! Tap GO! on the activities panel (or press E near the panel)!', 1200);
}

function toggleActivityPanel(force) {
  const show = force === true ? true : UI.activityPanel.classList.contains('hidden');
  UI.activityPanel.classList.toggle('hidden', !show);
  if (show) updateActivityUI();
}

function activitySend(a, extra = {}) {
  if (state.mode !== 'playing') return;
  if (state.role === 'host') hostActivityMessage(state.myNid, Object.assign({ a }, extra));
  else sendToHost(Object.assign({ t: 'game', a }, extra));
}

function isHostSide() { return state.role === 'host'; }

function updateActivityUI() {
  const a = state.activity;
  const panel = UI.activityPanel;
  if (!a) {
    if (panel.classList.contains('hidden') && !local.activityOpened) return;
    UI.actTitle.textContent = '🎮 Activities';
    UI.actInfo.textContent = 'Pick something to play. Anyone can start an activity — the whole party can join.';
    UI.actTimer.classList.add('hidden');
    UI.actPlayers.textContent = '';
    UI.actMain.classList.remove('hidden');
    UI.actMain.textContent = '';
    UI.actJoin.classList.add('hidden');
    UI.actLeave.classList.add('hidden');
    UI.actDance.classList.add('hidden');
    for (const k of Object.keys(ACTIVITY_NAMES)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-small';
      b.textContent = ACTIVITY_NAMES[k];
      b.title = ACTIVITY_DESC[k];
      b.addEventListener('click', () => activitySend('start', { kind: k }));
      UI.actMain.appendChild(b);
    }
    return;
  }
  UI.actTitle.textContent = '🎮 ' + ACTIVITY_NAMES[a.kind];
  const meIn = !!a.players[state.myNid];
  UI.actInfo.textContent = a.phase === 'lobby' ? ACTIVITY_DESC[a.kind] : (a.phase === 'results' ? 'Results' : ACTIVITY_DESC[a.kind]);
  UI.actPlayers.textContent = '';
  const rows = Object.keys(a.players).map((nid) => ({ n: Number(nid), s: a.players[nid] })).sort((x, y) => (y.s.score || 0) - (x.s.score || 0));
  for (const r of rows) {
    const p = state.players.get(r.n);
    const li = document.createElement('li');
    if (r.n === state.myNid) li.classList.add('me');
    if (r.s.out) li.classList.add('out');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p ? p.color : '#fff';
    const nm = document.createElement('span');
    nm.textContent = (p ? p.name : 'Someone') + (a.kind === 'hide' ? (r.s.role === 'seeker' ? ' 🔍' : '') : '');
    const sc = document.createElement('span');
    sc.className = 'st';
    sc.textContent = a.phase === 'results' ? `${r.s.score || 0} pts` : (a.kind === 'hide' ? (r.s.out ? 'found' : 'hiding') : `${r.s.score || 0}`);
    li.append(dot, nm, sc);
    UI.actPlayers.appendChild(li);
  }
  UI.actJoin.classList.toggle('hidden', a.phase !== 'lobby' || meIn);
  UI.actLeave.classList.toggle('hidden', !meIn || a.phase !== 'lobby');
  UI.actDance.classList.toggle('hidden', !(a.kind === 'danceoff' && a.phase === 'running' && meIn));
  UI.actMain.classList.add('hidden');
  if (a.phase === 'results' && a.results) {
    UI.actInfo.textContent = a.results.map((r, i) => `${i + 1}. ${r.name} — ${r.score}`).join('   ');
  }
  if (a.kind === 'truth' && a.phase === 'running') {
    const d = a.data;
    const me = d.turn === state.myNid;
    UI.actMain.classList.remove('hidden');
    UI.actMain.textContent = '';
    if (me && !d.prompt) {
      UI.actInfo.textContent = `${(state.players.get(d.turn) || {}).name || 'Someone'}, your turn — Truth or Dare?`;
      for (const c of ['truth', 'dare']) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-small btn-primary';
        b.textContent = c === 'truth' ? 'Truth' : 'Dare';
        b.addEventListener('click', () => activitySend('choose', { c }));
        UI.actMain.appendChild(b);
      }
    } else if (d.prompt) {
      const who = (state.players.get(d.turn) || {}).name || 'Someone';
      UI.actInfo.textContent = `${who} chose ${d.choice}: “${d.prompt}”`;
      if (me) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-small btn-primary';
        b.textContent = 'Done!';
        b.addEventListener('click', () => activitySend('done'));
        UI.actMain.appendChild(b);
      }
    }
  }
  if (a.kind === 'reaction' && a.phase === 'running' && meIn) {
    UI.actMain.classList.remove('hidden');
    const r = a.data.rounds && a.data.rounds[a.data.round];
    if (!r || !r.goAt) UI.actMain.textContent = `Round ${(a.data.round || 0) + 1}/3 — wait for it…`;
    else if (!r.winner) UI.actMain.textContent = 'GO!';
    else UI.actMain.textContent = `Round ${(a.data.round || 0) + 1}: ${(state.players.get(r.winner) || {}).name || 'Someone'} won (${r.reaction} ms)`;
  }
  if (a.kind === 'hide' && a.phase === 'running' && a.data.phase === 'hiding') {
    UI.actInfo.textContent = `${(state.players.get(a.data.seeker) || {}).name || 'The seeker'} is counting… hiders, hide!`;
  }
}

function updateActivityLocal(dt, now) {
  const a = state.activity;
  if (!a) return;
  if (now - (local.actUiAt || 0) > 500) {
    local.actUiAt = now;
    let text = '';
    if (a.phase === 'lobby') text = `Join in ${Math.max(0, Math.ceil((a.at.lobbyEnd - serverNow()) / 1000))}s`;
    else if (a.phase === 'results') text = 'Results';
    else if (a.at.end) text = `${Math.max(0, Math.ceil((a.at.end - serverNow()) / 1000))}s left`;
    UI.actTimer.textContent = text;
    UI.actTimer.classList.toggle('hidden', !text);
    if (a.kind === 'musical' && a.phase === 'running') {
      UI.actTimer.textContent = a.data.musicOn ? '🎵 Music playing — keep circling!' : `⏹ Music stopped — grab a chair! ${Math.max(0, Math.ceil((a.data.grabUntil - serverNow()) / 1000))}s`;
      syncMusicChairsAudio();
    }
    if (a.kind === 'race' && a.at.goAt) UI.actTimer.textContent = `Starts in ${Math.max(0, Math.ceil((a.at.goAt - serverNow()) / 1000))}s`;
  }
  // The seeker (or a racer before GO, or a tagged hider) cannot move.
  const me = state.players.get(state.myNid);
  if (me) {
    let frozen = false;
    if (a.phase === 'running') {
      if (a.kind === 'hide' && a.data.phase === 'hiding' && a.data.seeker === state.myNid) frozen = true;
      if (a.kind === 'hide' && a.players[state.myNid] && a.players[state.myNid].out) frozen = true;
      if (a.kind === 'race' && a.at.goAt) frozen = true;
      if (a.kind === 'race' && a.players[state.myNid] && a.players[state.myNid].out) frozen = true;
    }
    me.canMove = !frozen;
    if (frozen) clearMovementKeys();
  }
  updateActivityWorld(dt, now);
}

// A little looping tune for musical chairs, played locally while the host
// says the music is on (synthesised, no downloads).
let mcAudioNext = 0;
const MC_NOTES = [523, 659, 784, 659, 523, 659, 784, 1046, 784, 659, 523, 587, 659, 587, 523, 392];
function syncMusicChairsAudio() {
  const a = state.activity;
  const on = !!(a && a.kind === 'musical' && a.phase === 'running' && a.data.musicOn && state.mode === 'playing');
  if (on) {
    const ctx = getSfxCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    if (mcAudioNext < t - 0.5) mcAudioNext = t + 0.05;
    while (mcAudioNext < t + 0.35) {
      const idx = Math.round((mcAudioNext - t) * 4) % MC_NOTES.length;
      sfxToneAt(ctx, MC_NOTES[(mcNoteIdx++) % MC_NOTES.length], 0.22, 0.05, mcAudioNext);
      mcAudioNext += 0.25;
    }
  } else {
    mcAudioNext = 0;
  }
}
let mcNoteIdx = 0;

// ---------------------------------------------------------------------------
// Social invitations — high-five, handshake, hug, rock-paper-scissors (client)
// ---------------------------------------------------------------------------
const RPS_SYM = ['✊', '✋', '✌️'];
// Send a social message: guests → host; the host validates and applies it directly.
function socialSend(msg) {
  if (state.mode !== 'playing') return;
  if (state.role === 'host') hostHandleSocial(state.myNid, msg);
  else sendToHost(msg);
}
function applySocialEvent(msg) {
  const from = state.players.get(msg.from);
  const to = state.players.get(msg.to);
  const isTo = msg.to === state.myNid;
  const isFrom = msg.from === state.myNid;
  const kindName = { highfive: 'high-five', handshake: 'handshake', hug: 'hug', rps: 'rock-paper-scissors duel' }[msg.k] || msg.k;
  switch (msg.a) {
    case 'req':
      if (isTo && from) {
        local.invite = { kind: msg.k, from: msg.from };
        local.inviteAt = performance.now();
        showInviteBar(`${from.name} wants a ${kindName}!`);
        playSfx('ui');
      } else if (isFrom && to) {
        showToast(`Invitation sent to ${to.name}.`, 1600);
      }
      break;
    case 'busy':
      if (isFrom && to) showToast(`${to.name} already has an invitation — try again in a moment.`, 1800);
      break;
    case 'decline':
      if (isTo && msg.by !== state.myNid) { local.invite = null; hideInviteBar(); showToast(`${from ? from.name : 'They'} passed — maybe later!`, 1600); }
      else if (isFrom && msg.by !== state.myNid) showToast(`${to ? to.name : 'They'} declined.`, 1600);
      break;
    case 'do': {
      const ic = { highfive: '🙌', handshake: '🤝', hug: '🤗' }[msg.k] || '👋';
      playAct(msg.from, msg.k, 1300);
      playAct(msg.to, msg.k, 1300);
      if (isFrom || isTo) local.actUntil = performance.now() + 1300;
      showBubble(msg.from, ic, 1400);
      showBubble(msg.to, ic, 1400);
      playSfx('pop');
      if (isTo) { local.invite = null; hideInviteBar(); }
      break;
    }
    case 'rps':
      if (isTo || isFrom) {
        local.invite = null;
        hideInviteBar();
        openRpsChooser(isFrom ? msg.to : msg.from);
      }
      if (from && to) addSystemLine(`✊✋✌️ ${from.name} vs ${to.name} — make your picks!`, '');
      break;
    case 'rpsres': {
      closeRpsChooser();
      if (msg.winner) {
        const wPick = msg.winner === msg.from ? msg.pa : msg.pb;
        showBubble(msg.winner, `🏆 ${RPS_SYM[wPick] || ''}`, 2600);
        const loser = msg.winner === msg.from ? msg.to : msg.from;
        showBubble(loser, RPS_SYM[msg.winner === msg.from ? msg.pb : msg.pa] || '', 2600);
      } else {
        showBubble(msg.from, `🤝 ${RPS_SYM[msg.pa] || ''}`, 2200);
        showBubble(msg.to, `🤝 ${RPS_SYM[msg.pb] || ''}`, 2200);
      }
      if (isFrom || isTo) {
        const myPick = isFrom ? msg.pa : msg.pb;
        const won = msg.winner === state.myNid;
        showToast(won ? 'You win! 🎉' : (msg.winner ? 'You lose 😅' : 'Draw! 🤝') + `  (${RPS_SYM[myPick] || ''})`, 2200);
        if (won) playSfx('ready');
      }
      break;
    }
    default:
      break;
  }
}

function openRpsChooser(otherNid) {
  const p = state.players.get(otherNid);
  if (!p) return;
  makeSocialMenu();
  UI.socTitle.textContent = `✊✋✌️ vs ${p.name}`;
  UI.socGrid.textContent = '';
  ['Rock', 'Paper', 'Scissors'].forEach((label, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emote-btn';
    const ic = document.createElement('span');
    ic.className = 'ic';
    ic.textContent = RPS_SYM[i];
    b.appendChild(ic);
    b.appendChild(document.createTextNode(label));
    b.addEventListener('click', () => {
      socialSend({ t: 'soc', a: 'pick', from: otherNid, pick: i });
      closeModal();
      showToast(`You picked ${label} ${RPS_SYM[i]}`, 1500);
    });
    UI.socGrid.appendChild(b);
  });
  openModal('social');
}
function closeRpsChooser() {
  if (local.modal === 'social' && UI.socTitle && UI.socTitle.textContent.startsWith('✊')) closeModal();
}
