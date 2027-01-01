// ---------------------------------------------------------------------------
// Food kit + low-poly character kit
// ---------------------------------------------------------------------------
const MEAT_GEO = {
  steak: new THREE.CylinderGeometry(0.165, 0.185, 0.075, 7),
  sausage: new THREE.CapsuleGeometry(0.066, 0.27, 2, 6),
};
MEAT_GEO.sausage.rotateZ(Math.PI / 2);
const MEAT_MATS = MEAT_COLORS.map((c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
// Per-kind level materials (raw, rare, golden, burnt)
const FOOD_MATS = FOOD_COLORS.map((cols) => cols.map((c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true })));
const STICK_MAT = lam(0xc9a77a);
const CHAR_GEO = {
  torso: new THREE.BoxGeometry(0.56, 0.62, 0.30),
  hips: new THREE.BoxGeometry(0.50, 0.22, 0.28),
  head: new THREE.IcosahedronGeometry(0.235, 1),
  hair: new THREE.SphereGeometry(0.247, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.55),
  eyes: new THREE.BoxGeometry(0.2, 0.048, 0.03),
  lid: new THREE.BoxGeometry(0.21, 0.05, 0.02),
  upperArm: new THREE.BoxGeometry(0.14, 0.32, 0.16),
  forearm: new THREE.BoxGeometry(0.125, 0.30, 0.14),
  thigh: new THREE.BoxGeometry(0.19, 0.42, 0.21),
  shin: new THREE.BoxGeometry(0.17, 0.42, 0.19),
  shoe: new THREE.BoxGeometry(0.2, 0.12, 0.3),
  hat: new THREE.ConeGeometry(0.135, 0.3, 5),
  pom: new THREE.IcosahedronGeometry(0.047, 0),
  blob: new THREE.CircleGeometry(0.43, 12),
  corn: new THREE.CapsuleGeometry(0.085, 0.3, 2, 8),
  cube: new THREE.BoxGeometry(0.11, 0.11, 0.11),
  stick: new THREE.CylinderGeometry(0.012, 0.012, 0.52, 4),
  balloon: new THREE.IcosahedronGeometry(0.19, 1),
};
CHAR_GEO.blob.rotateX(-Math.PI / 2);
CHAR_GEO.corn.rotateZ(Math.PI / 2);
CHAR_GEO.stick.rotateZ(Math.PI / 2);
const BALLOON_COLORS = [0xff5d73, 0xffd166, 0x63e6a6, 0x74c0fc, 0xb197fc, 0xffa94d, 0xffffff, 0xf783ac];

// Build a food mesh group for a kind; setFoodLevel() swaps the level material.
function makeFoodMesh(kind) {
  const g = new THREE.Group();
  if (kind === 0) {
    const m = new THREE.Mesh(MEAT_GEO.steak, FOOD_MATS[0][0]); m.userData.food = true; g.add(m);
  } else if (kind === 1) {
    const m = new THREE.Mesh(MEAT_GEO.sausage, FOOD_MATS[1][0]); m.userData.food = true; g.add(m);
  } else if (kind === 2) {
    const m = new THREE.Mesh(CHAR_GEO.corn, FOOD_MATS[2][0]); m.userData.food = true; g.add(m);
  } else {
    const stick = new THREE.Mesh(CHAR_GEO.stick, STICK_MAT); g.add(stick);
    for (let i = -1; i <= 1; i++) {
      const m = new THREE.Mesh(CHAR_GEO.cube, FOOD_MATS[3][0]);
      m.position.x = i * 0.13;
      m.userData.food = true;
      m.rotation.set(i * 0.4, i * 0.3, 0.2);
      g.add(m);
    }
  }
  g.userData.kind = kind;
  return g;
}
function setFoodLevel(g, level) {
  const kind = g.userData.kind || 0;
  g.traverse((o) => { if (o.isMesh && o.userData.food) o.material = FOOD_MATS[kind][clamp(level, 0, 3)]; });
}

const SKIN_TONES = ['#f2c9a5', '#e2ad80', '#c98d66', '#a16c4c', '#7e533b', '#f5d7bd'];
const HAIR_TONES = ['#2b1d17', '#3c2a1f', '#171315', '#5a3a23', '#8a5a35', '#c48a4a'];
const SHARED_MATS = {
  pants: lam(0x2e3853),
  shoe: lam(0x1c1c25),
  hat: lam(0xffd166),
  pom: lam(0xff7a8a),
  eye: lam(0x1b1519),
  lid: lam(0x000000),
  tagDot: basic(0xffffff, { toneMapped: false }),
};
const chars = new Map();
let localChar = null;

function makeCanvasTexture(w, h, draw) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return { c, ctx, tex };
}

function createNameSprite(name, color) {
  const { tex } = makeCanvasTexture(512, 112, (ctx) => {
    ctx.clearRect(0, 0, 512, 112);
    roundedRectPath(ctx, 6, 14, 500, 84, 42);
    ctx.fillStyle = 'rgba(9, 7, 17, 0.72)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(50, 56, 15, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.font = '800 44px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff6e8';
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 4;
    ctx.fillText(name, 80, 59, 408);
  });
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.center.set(0.5, 0.5);
  sp.scale.set(2.05, 0.45, 1);
  sp.position.set(0, 2.28, 0);
  sp.renderOrder = 20;
  return { sprite: sp, mat, tex };
}

function createBubbleKit() {
  const c = makeCanvas(640, 256);
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.center.set(0.5, 0.5);
  sp.scale.set(2.5, 1.0, 1);
  sp.position.set(0, 3.04, 0);
  sp.visible = false;
  sp.renderOrder = 25;
  return { canvas: c, ctx, tex, mat, sprite: sp };
}

function wrapCanvasLines(ctx, text, maxWidth, maxLines) {
  const words = [];
  for (const rawWord of String(text).split(/\s+/)) {
    if (!rawWord) continue;
    if (ctx.measureText(rawWord).width <= maxWidth) {
      words.push(rawWord);
      continue;
    }
    let chunk = '';
    for (const ch of Array.from(rawWord)) {
      if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
        words.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    if (chunk) words.push(chunk);
  }
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (!cur || ctx.measureText(test).width <= maxWidth) {
      cur = test;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) last = Array.from(last).slice(0, -1).join('');
    kept[maxLines - 1] = last + '…';
    return kept;
  }
  return lines;
}

function drawBubble(bubble, text, color) {
  const { ctx } = bubble;
  ctx.clearRect(0, 0, 640, 256);
  ctx.font = '700 42px "Segoe UI Emoji", "Segoe UI", system-ui, sans-serif';
  const lines = wrapCanvasLines(ctx, text, 548, 3);
  const lineH = 51;
  const blockH = lines.length * lineH;
  const boxY = 12, boxH = 188;
  // tail
  ctx.beginPath();
  ctx.moveTo(286, boxY + boxH - 6);
  ctx.lineTo(320, 246);
  ctx.lineTo(354, boxY + boxH - 6);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 246, 232, 0.96)';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = color || '#ffd166';
  ctx.stroke();
  roundedRectPath(ctx, 18, boxY, 604, boxH, 34);
  ctx.fillStyle = 'rgba(255, 246, 232, 0.96)';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = color || '#ffd166';
  ctx.stroke();
  // Cover the box's bottom border where the tail joins
  ctx.fillStyle = 'rgba(255, 246, 232, 0.96)';
  ctx.fillRect(294, boxY + boxH - 12, 52, 18);
  ctx.fillStyle = '#2b1808';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const startY = boxY + boxH / 2 - blockH / 2 + lineH / 2 + 2;
  lines.forEach((line, i) => ctx.fillText(line, 320, startY + i * lineH));
  bubble.tex.needsUpdate = true;
}

function makeArm(side, rig, shirtMat, skinMat) {
  const shoulder = new THREE.Group();
  shoulder.position.set(side * 0.36, 1.4, 0);
  shoulder.rotation.z = side * 0.075;
  rig.add(shoulder);
  shoulder.add(mesh(CHAR_GEO.upperArm, shirtMat, 0, -0.16, 0));
  const elbow = new THREE.Group();
  elbow.position.set(0, -0.32, 0);
  shoulder.add(elbow);
  elbow.add(mesh(CHAR_GEO.forearm, skinMat, 0, -0.15, 0));
  elbow.rotation.x = -0.18;
  return { shoulder, elbow };
}

function makeLeg(side, rig, pantsMat) {
  const hip = new THREE.Group();
  hip.position.set(side * 0.145, 0.9, 0);
  rig.add(hip);
  hip.add(mesh(CHAR_GEO.thigh, pantsMat, 0, -0.21, 0));
  const knee = new THREE.Group();
  knee.position.set(0, -0.42, 0);
  hip.add(knee);
  knee.add(mesh(CHAR_GEO.shin, pantsMat, 0, -0.21, 0));
  knee.add(mesh(CHAR_GEO.shoe, SHARED_MATS.shoe, 0, -0.42, -0.05));
  return { hip, knee };
}

function makeHeldKit() {
  const heldGroup = new THREE.Group();
  heldGroup.position.set(0, -0.3, -0.05);
  const items = [];
  for (let k = 0; k < ITEM_NAMES.length; k++) {
    const fg = makeFoodMesh(k);
    fg.scale.setScalar(1.35);
    fg.position.y = k === 0 ? 0.05 : 0.02;
    fg.rotation.set(k === 0 ? 0.55 : 0.2, k === 0 ? 0.3 : 0.35, k === 0 ? 0.3 : 1.05);
    fg.visible = false;
    heldGroup.add(fg);
    items.push(fg);
  }
  return { group: heldGroup, items };
}
function updateHeldKit(kit, held, forceLevel) {
  if (!held) { kit.group.visible = false; return false; }
  kit.group.visible = true;
  kit.items.forEach((fg, k) => {
    fg.visible = k === held.k;
    if (fg.visible) setFoodLevel(fg, forceLevel != null ? forceLevel : held.q);
  });
  return true;
}

function createCharacter(p) {
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.yaw;

  const rig = new THREE.Group();
  g.add(rig);

  const shirtMat = lam(p.color);
  const skinMat = lam(SKIN_TONES[p.nid % SKIN_TONES.length]);
  const hairMat = lam(HAIR_TONES[(p.nid * 3 + 1) % HAIR_TONES.length]);

  rig.add(mesh(CHAR_GEO.torso, shirtMat, 0, 1.16, 0));
  rig.add(mesh(CHAR_GEO.hips, SHARED_MATS.pants, 0, 0.88, 0));

  const headG = new THREE.Group();
  headG.position.y = 1.66;
  rig.add(headG);
  headG.add(mesh(CHAR_GEO.head, skinMat, 0, 0, 0));
  const hair = mesh(CHAR_GEO.hair, hairMat, 0, 0.035, 0.015);
  hair.rotation.x = -0.1;
  headG.add(hair);
  const eyes = mesh(CHAR_GEO.eyes, SHARED_MATS.eye, 0, 0.015, -0.222);
  headG.add(eyes);
  const hat = mesh(CHAR_GEO.hat, SHARED_MATS.hat, 0, 0.3, 0);
  hat.rotation.set(-0.1, 0.3, 0.07);
  headG.add(hat);
  headG.add(mesh(CHAR_GEO.pom, SHARED_MATS.pom, 0.04, 0.46, 0.01));

  const armL = makeArm(-1, rig, shirtMat, skinMat);
  const armR = makeArm(1, rig, shirtMat, skinMat);
  const held = makeHeldKit();
  armR.elbow.add(held.group);

  const legL = makeLeg(-1, rig, SHARED_MATS.pants);
  const legR = makeLeg(1, rig, SHARED_MATS.pants);

  // Balloon on a string, tied to the left wrist
  const balloon = new THREE.Group();
  const balloonMesh = new THREE.Mesh(CHAR_GEO.balloon, lam(BALLOON_COLORS[0]));
  balloonMesh.scale.set(1, 1.18, 1);
  balloon.add(balloonMesh);
  const stringGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.22, 0), new THREE.Vector3(0, -1.0, 0)]);
  balloon.add(new THREE.Line(stringGeo, new THREE.LineBasicMaterial({ color: 0xeeeeee, transparent: true, opacity: 0.7 })));
  balloon.position.set(0, -0.1, -0.62);
  balloon.visible = false;
  armL.elbow.add(balloon);

  const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
  const blob = mesh(CHAR_GEO.blob, blobMat, 0, 0.032, 0);
  blob.renderOrder = 1;
  g.add(blob);

  const nameKit = createNameSprite(p.name, p.color);
  g.add(nameKit.sprite);

  const speakerMat = new THREE.SpriteMaterial({
    map: TEX.glow, color: 0x63e6a6, transparent: true, opacity: 0.95, depthTest: false,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const speakerSprite = new THREE.Sprite(speakerMat);
  speakerSprite.scale.set(0.34, 0.34, 1);
  speakerSprite.position.set(0, 2.63, 0);
  speakerSprite.visible = false;
  speakerSprite.renderOrder = 22;
  g.add(speakerSprite);

  const bubble = createBubbleKit();
  g.add(bubble.sprite);

  const char = {
    nid: p.nid, group: g, rig, headG, armL, armR, legL, legR, held, balloon, balloonMesh, eyes,
    shirtMat, skinMat, hairMat, blobMat, nameMat: nameKit.mat, nameTex: nameKit.tex,
    speakerSprite, speakerMat, bubble,
    rx: p.x, rz: p.z, ryaw: p.yaw, rigY: p.pose === POSE.SIT ? SIT_RIG_Y : 0, lastPose: p.pose, snap: true,
    phase: (p.nid * 1.37) % 6.28, walkPhase: 0,
    actUntil: 0, actType: '', eatItem: null,
    bubbleUntil: 0, lastZzz: 0, jumpY: 0, lieBlend: 0,
    isLocal: !!p.isLocal,
  };
  return char;
}

function addCharacterFor(nid) {
  const p = state.players.get(nid);
  if (!p || nid === state.myNid) return;
  if (chars.has(nid)) removeCharacter(nid);
  const ch = createCharacter(p);
  chars.set(nid, ch);
  scene.add(ch.group);
}

function removeCharacter(nid) {
  const ch = chars.get(nid);
  if (!ch) return;
  scene.remove(ch.group);
  ch.shirtMat.dispose();
  ch.skinMat.dispose();
  ch.hairMat.dispose();
  ch.blobMat.dispose();
  ch.nameMat.dispose();
  ch.nameTex.dispose();
  ch.speakerMat.dispose();
  ch.bubble.mat.dispose();
  ch.bubble.tex.dispose();
  chars.delete(nid);
}

// The local avatar: only shown in third-person / photo mode.
function syncLocalAvatar() {
  const want = state.mode === 'playing' && (settings.camMode === 'tps' || local.photoMode);
  if (want && !localChar) {
    const me = state.players.get(state.myNid);
    if (!me) return;
    localChar = createCharacter(Object.assign({}, me, { isLocal: true }));
    localChar.group.getObjectByName('__none');
    // No name tag for yourself in third person (it would block the view)
    localChar.group.children.forEach((c) => { if (c.isSprite && c !== localChar.speakerSprite && c !== localChar.bubble.sprite) c.visible = false; });
    scene.add(localChar.group);
  } else if (!want && localChar) {
    scene.remove(localChar.group);
    localChar = null;
  }
}

function syncCharacters() {
  for (const nid of Array.from(chars.keys())) {
    if (nid === state.myNid || !state.players.has(nid)) removeCharacter(nid);
  }
  for (const nid of state.players.keys()) {
    if (nid !== state.myNid && !chars.has(nid)) addCharacterFor(nid);
  }
  syncLocalAvatar();
}

function showBubble(nid, text, duration = 5200) {
  const ch = chars.get(nid) || (nid === state.myNid ? localChar : null);
  const p = state.players.get(nid);
  if (!ch || !p) return;
  drawBubble(ch.bubble, text, p.color);
  ch.bubble.sprite.visible = true;
  ch.bubble.mat.opacity = 1;
  ch.bubbleUntil = performance.now() + duration;
}

function playAct(nid, type, duration = 750) {
  const ch = chars.get(nid) || (nid === state.myNid ? localChar : null);
  if (!ch) return;
  ch.actType = type;
  ch.actUntil = performance.now() + duration;
  if (type === 'eat') {
    const p = state.players.get(nid);
    ch.eatItem = p && p.lastEat ? p.lastEat : { k: 0, q: 2 };
  }
}

// ---------------------------------------------------------------------------
// Snapshot interpolation for remote players
// ---------------------------------------------------------------------------
function pushSample(p, t, x, z, yaw, pose) {
  const b = p.buf || (p.buf = []);
  const last = b[b.length - 1];
  if (last && last.t >= t) { last.t = t; last.x = x; last.z = z; last.yaw = yaw; last.pose = pose; return; }
  b.push({ t, x, z, yaw, pose });
  while (b.length > 24) b.shift();
  // Drop samples older than 1.5 s
  const cutoff = t - 1500;
  while (b.length > 2 && b[1].t < cutoff) b.shift();
}

function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function samplePlayer(p, renderTime) {
  const b = p.buf;
  if (!b || !b.length) return { x: p.x, z: p.z, yaw: p.yaw, pose: p.pose };
  if (b.length === 1 || renderTime >= b[b.length - 1].t) {
    const l = b[b.length - 1];
    return { x: l.x, z: l.z, yaw: l.yaw, pose: l.pose };
  }
  for (let i = b.length - 1; i > 0; i--) {
    if (b[i - 1].t <= renderTime) {
      const a = b[i - 1], c = b[i];
      const u = (renderTime - a.t) / Math.max(1, c.t - a.t);
      return { x: lerp(a.x, c.x, u), z: lerp(a.z, c.z, u), yaw: angleLerp(a.yaw, c.yaw, u), pose: u < 0.5 ? a.pose : c.pose };
    }
  }
  const f = b[0];
  return { x: f.x, z: f.z, yaw: f.yaw, pose: f.pose };
}

// ---------------------------------------------------------------------------
// Animation
// ---------------------------------------------------------------------------
function animateCharacter(ch, p, dt, now, time, sample) {
  const sitting = sample.pose === POSE.SIT;
  const lying = sample.pose === POSE.LIE || sample.pose === POSE.SLEEP;
  const sleeping = sample.pose === POSE.SLEEP;
  const walking = sample.pose === POSE.WALK || sample.pose === POSE.RUN;
  const running = sample.pose === POSE.RUN;
  const jumping = sample.pose === POSE.JUMP;
  const poseChanged = sample.pose !== ch.lastPose;

  if (ch.snap || poseChanged) {
    ch.rx = sample.x; ch.rz = sample.z; ch.ryaw = sample.yaw;
    ch.snap = false;
  } else {
    ch.rx = damp(ch.rx, sample.x, 18, dt);
    ch.rz = damp(ch.rz, sample.z, 18, dt);
    ch.ryaw = dampAngle(ch.ryaw, sample.yaw, lying || sitting ? 8 : 14, dt);
  }
  ch.lastPose = sample.pose;
  const bobY = ch._bob || 0;
  ch.group.position.set(ch.rx, (ch.jumpY || 0) + (ch._hop || 0), ch.rz);
  ch.group.rotation.y = ch.ryaw;

  // Rig vertical offset per spot, smoothly
  const spot = p.spot >= 0 ? SPOTS[p.spot] : null;
  const targetRigY = lying ? (spot ? spot.rigY : 0.42) : sitting ? (spot ? spot.rigY : SIT_RIG_Y) : 0;
  ch.rigY = damp(ch.rigY, targetRigY, 11, dt);
  // Lie blend: rotate the rig onto its back
  ch.lieBlend = damp(ch.lieBlend, lying ? 1 : 0, 9, dt);
  ch.rig.rotation.x = -Math.PI / 2 * ch.lieBlend;
  ch.rig.position.z = lying ? 0.25 * ch.lieBlend : 0;

  const acting = now < ch.actUntil;
  const act = acting ? ch.actType : '';
  const dance = !acting && !lying && !sitting && p.emote ? p.emote : 0;
  const t = time + ch.phase;
  const eatKind = act === 'eat';

  let hipL = 0, hipR = 0, kneeL = 0, kneeR = 0;
  let shL = 0.05, shR = 0.05, elL = -0.2, elR = -0.2;
  let shLZ = -0.075, shRZ = 0.075;
  let headX = 0, headY = 0, bob = 0, roll = 0, torsoTwist = 0;

  if (lying) {
    // On a bed: legs straight, arms resting, slow breathing; sleepers are still.
    hipL = hipR = 0.05; kneeL = kneeR = 0.02;
    shLZ = -0.9; shRZ = 0.9; shL = shR = 0.1; elL = elR = -0.35;
    const br = Math.sin(t * (sleeping ? 1.0 : 1.6));
    bob = br * 0.006;
    headY = sleeping ? 0 : Math.sin(t * 0.4) * 0.2;
    headX = sleeping ? -0.05 : 0.05;
    if (spot && spot.sway) { roll = Math.sin(t * 0.9) * 0.06; ch.rig.rotation.z = roll; } else ch.rig.rotation.z = 0;
    ch.eyes.scale.y = sleeping ? 0.15 : 1;
    if (sleeping && now - ch.lastZzz > 2400) { ch.lastZzz = now; showBubble(p.nid, 'Zzz… 💤', 1800); }
  } else if (sitting) {
    hipL = hipR = Math.PI / 2;
    kneeL = kneeR = -Math.PI / 2;
    shL = 0.38 + 0.04 * Math.sin(t * 1.2);
    elL = -0.85;
    shR = 0.48;
    elR = -0.98;
    headY = Math.sin(t * 0.55) * 0.24;
    headX = Math.sin(t * 0.7 + 1) * 0.04;
    roll = Math.sin(t * 0.9) * 0.018;
    if (p.held && !acting) { shR = 1.05; elR = -1.22; }
    if (eatKind) {
      const u = clamp((now - (ch.actUntil - 900)) / 900, 0, 1);
      const w = Math.sin(u * Math.PI);
      shR = 1.2 + 0.36 * w; elR = -1.3 - 0.42 * w;
      headX = 0.15 * Math.sin(u * Math.PI * 3);
      headY *= 0.25;
    }
    if (act === 'cheer' || act === 'cheer2') {
      shL = shR = 2.5 + 0.18 * Math.sin(now * 0.018);
      elL = elR = -0.25;
      roll = Math.sin(now * 0.02) * 0.04;
    }
    ch.eyes.scale.y = 1;
  } else if (dance) {
    const b = now * 0.001;
    ch.walkPhase = 0;
    if (dance === 1) { // Groove
      hipL = Math.sin(b * 6) * 0.25; hipR = -Math.sin(b * 6) * 0.25;
      kneeL = -0.5 - Math.sin(b * 6) * 0.3; kneeR = -0.5 + Math.sin(b * 6) * 0.3;
      shL = 1.2 + Math.sin(b * 6) * 0.9; shR = 1.2 - Math.sin(b * 6) * 0.9;
      elL = -1.4; elR = -1.4; shLZ = -0.5; shRZ = 0.5;
      bob = Math.abs(Math.sin(b * 6)) * 0.05; roll = Math.sin(b * 6) * 0.08;
      headY = Math.sin(b * 6) * 0.3; headX = 0.12;
    } else if (dance === 2) { // Robot
      const s = Math.sign(Math.sin(b * 4)) || 1;
      const s2 = Math.sign(Math.sin(b * 4 + 1.5)) || 1;
      shL = 1.57 * s; shR = 1.57 * s2; elL = -1.57; elR = -1.57; shLZ = -0.1; shRZ = 0.1;
      headY = s * 0.6; torsoTwist = s * 0.2; hipL = 0.3 * s; hipR = 0.3 * s2; kneeL = -0.3 * s; kneeR = -0.3 * s2;
      bob = Math.abs(s) * 0.02;
    } else if (dance === 3) { // Disco
      const s = Math.sin(b * 5);
      shR = 2.6 + s * 0.5; elR = -0.6; shRZ = 0.6;
      shL = -0.6 - s * 0.4; elL = -1.2; shLZ = -0.9;
      hipL = Math.max(0, s) * 0.5; hipR = Math.max(0, -s) * 0.5; kneeL = -Math.max(0, s) * 0.8; kneeR = -Math.max(0, -s) * 0.8;
      bob = Math.abs(s) * 0.06; roll = s * 0.12; headY = -s * 0.4;
    } else { // Wave
      shL = 2.4 + Math.sin(b * 7) * 0.4; shR = 2.4 - Math.sin(b * 7) * 0.4; elL = elR = -0.9; shLZ = -0.9; shRZ = 0.9;
      hipL = hipR = 0.1; kneeL = kneeR = -0.2; roll = Math.sin(b * 3.5) * 0.14; bob = Math.abs(Math.sin(b * 3.5)) * 0.03;
    }
    ch.eyes.scale.y = 1;
  } else {
    if (jumping) {
      ch._hop = ch._hop || 0;
      ch._hop = Math.max(ch._hop, 0.01);
      ch._hop = damp(ch._hop, 0.75, 14, dt);
      hipL = hipR = 0.6; kneeL = kneeR = -1.1;
      shL = shR = 1.4; elL = elR = -0.6; shLZ = -0.5; shRZ = 0.5;
    } else {
      ch._hop = damp(ch._hop || 0, 0, 14, dt);
    }
    if (walking) {
      ch.walkPhase += dt * (running ? 13.5 : 9.4);
      const s = Math.sin(ch.walkPhase);
      hipL = s * (running ? 0.85 : 0.62); hipR = -s * (running ? 0.85 : 0.62);
      kneeL = -(running ? 1.2 : 0.85) * Math.max(0, -s); kneeR = -(running ? 1.2 : 0.85) * Math.max(0, s);
      shL = -s * (running ? 0.9 : 0.55); shR = s * (running ? 0.9 : 0.55);
      elL = -0.28 - (running ? 0.9 : 0.2) * Math.max(0, s); elR = -0.28 - (running ? 0.9 : 0.2) * Math.max(0, -s);
      bob = Math.abs(Math.cos(ch.walkPhase)) * (running ? 0.07 : 0.042);
      roll = s * 0.024;
      headY = Math.sin(ch.walkPhase * 0.5) * 0.05;
      if (running) headX = 0.12;
    } else {
      shL = 0.05 + 0.05 * Math.sin(t * 1.6);
      shR = -0.05 - 0.05 * Math.sin(t * 1.6);
      elL = -0.2 - 0.03 * Math.sin(t * 1.6);
      elR = -0.2 + 0.03 * Math.sin(t * 1.6);
      bob = Math.sin(t * 1.8) * 0.008;
      headY = Math.sin(t * 0.45) * 0.16;
      headX = Math.sin(t * 0.6) * 0.02;
    }
    const u1 = act ? clamp((now - (ch.actUntil - (act === 'cheer2' ? 2600 : 900))) / (act === 'cheer2' ? 2600 : 900), 0, 1) : 0;
    if (act === 'place' || act === 'flip') {
      shL = shR = 1.2; elL = elR = -0.3;
      headX = 0.26; hipL = hipR = 0.24; kneeL = kneeR = -0.34; bob = -0.05; roll = 0;
      if (act === 'flip') { shR = 1.2 + Math.sin(u1 * Math.PI) * 0.5; shL = 0.2; }
    } else if (act === 'pick') {
      shL = shR = 1.25; elL = elR = -0.34; headX = 0.18; roll = 0;
    } else if (act === 'eat') {
      const u = clamp((now - (ch.actUntil - 900)) / 900, 0, 1);
      const w = Math.sin(u * Math.PI);
      shR = 1.2 + 0.5 * w; elR = -1.2 - 0.55 * w;
      shL = 0.1; elL = -0.3;
      headX = 0.16 * Math.sin(u * Math.PI * 3);
      roll = 0;
    } else if (act === 'cheer' || act === 'cheer2') {
      shL = shR = 2.5 + 0.18 * Math.sin(now * 0.018);
      elL = elR = -0.25;
      bob = 0.07 * Math.abs(Math.sin(now * 0.009));
      roll = Math.sin(now * 0.014) * 0.035;
      if (act === 'cheer2') { ch._hop = Math.abs(Math.sin(u1 * Math.PI * 3)) * 0.25; }
    } else if (act === 'wave') {
      shR = 2.5; elR = -0.5 + Math.sin(u1 * Math.PI * 8) * 0.5; shRZ = 0.4; headY = -0.2;
    } else if (act === 'highfive' || act === 'handshake' || act === 'hug') {
      const w = Math.sin(u1 * Math.PI);
      if (act === 'hug') { shL = shR = 1.5; elL = elR = -1.4; shLZ = -0.6; shRZ = 0.6; headX = 0.1; }
      else { shR = 1.5 + w * 0.1; elR = -0.2; shRZ = 0.1; headX = 0.1; if (act === 'handshake') elR = -0.3 + Math.sin(u1 * Math.PI * 10) * 0.2; }
      if (act === 'highfive') { shL = 2.6; elL = -0.3; shLZ = -0.3; }
    } else if (act === 'pop') {
      shR = 2.8; elR = -0.1; shRZ = 0.3; headX = -0.2;
    } else if (act === 'jump') {
      ch._hop = Math.sin(u1 * Math.PI) * 0.9;
      hipL = hipR = 0.5; kneeL = kneeR = -0.9; shL = shR = 2.2; elL = elR = -0.3; shLZ = -0.4; shRZ = 0.4;
    } else if (p.held) {
      shR = 1.08; elR = -1.14;
    }
    ch.eyes.scale.y = 1;
  }

  const k = acting ? 22 : 15;
  ch.legL.hip.rotation.x = damp(ch.legL.hip.rotation.x, hipL, k, dt);
  ch.legR.hip.rotation.x = damp(ch.legR.hip.rotation.x, hipR, k, dt);
  ch.legL.knee.rotation.x = damp(ch.legL.knee.rotation.x, kneeL, k, dt);
  ch.legR.knee.rotation.x = damp(ch.legR.knee.rotation.x, kneeR, k, dt);
  ch.armL.shoulder.rotation.x = damp(ch.armL.shoulder.rotation.x, shL, k, dt);
  ch.armR.shoulder.rotation.x = damp(ch.armR.shoulder.rotation.x, shR, k, dt);
  ch.armL.shoulder.rotation.z = damp(ch.armL.shoulder.rotation.z, shLZ, k, dt);
  ch.armR.shoulder.rotation.z = damp(ch.armR.shoulder.rotation.z, shRZ, k, dt);
  ch.armL.elbow.rotation.x = damp(ch.armL.elbow.rotation.x, elL, k, dt);
  ch.armR.elbow.rotation.x = damp(ch.armR.elbow.rotation.x, elR, k, dt);
  ch.headG.rotation.x = damp(ch.headG.rotation.x, headX, 8, dt);
  ch.headG.rotation.y = damp(ch.headG.rotation.y, headY, 8, dt);
  if (!lying) ch.rig.rotation.z = damp(ch.rig.rotation.z, roll, 10, dt);
  ch.rig.rotation.y = damp(ch.rig.rotation.y, torsoTwist, 10, dt);
  ch.rig.position.y = ch.rigY + bob;
  ch._bob = bobY;

  // Held food (or the snack currently being eaten)
  let shown = null;
  if (eatKind) {
    const u = (now - (ch.actUntil - 900)) / 900;
    if (u < 0.62) shown = ch.eatItem || { k: 0, q: 2 };
  } else if (p.held) {
    shown = p.held;
  }
  updateHeldKit(ch.held, shown);

  // Balloon
  const hasBalloon = p.balloon != null && p.balloon >= 0;
  ch.balloon.visible = hasBalloon;
  if (hasBalloon) {
    ch.balloonMesh.material.color.setHex(BALLOON_COLORS[p.balloon % BALLOON_COLORS.length]);
    ch.balloon.position.y = -0.1 + Math.sin(time * 1.8 + ch.phase) * 0.03;
    ch.balloon.position.x = Math.sin(time * 1.2 + ch.phase) * 0.05;
  }

  // Speaking indicator
  ch.speakerSprite.visible = !!p.spk;
  if (p.spk) {
    const sc = 0.32 + 0.06 * Math.sin(now * 0.012 + ch.nid);
    ch.speakerSprite.scale.set(sc, sc, 1);
  }

  // Bubble fade
  if (ch.bubble.sprite.visible) {
    const rem = ch.bubbleUntil - now;
    if (rem <= 0) {
      ch.bubble.sprite.visible = false;
    } else if (rem < 500) {
      ch.bubble.mat.opacity = rem / 500;
    }
  }
}

function updateCharacters(dt, now, time) {
  const renderTime = now - INTERP_DELAY_MS;
  syncLocalAvatar();
  for (const [nid, ch] of chars) {
    const p = state.players.get(nid);
    if (!p) continue;
    let sample;
    if (p.spot >= 0) {
      const s = SPOTS[p.spot];
      sample = { x: s.x, z: s.z, yaw: p.yaw, pose: p.pose };
    } else {
      sample = samplePlayer(p, renderTime);
      if (p.buf && p.buf.length && renderTime - p.buf[p.buf.length - 1].t > 600) {
        // No news for a while: hold the last known pose as idle
        sample.pose = POSE.IDLE;
      }
    }
    animateCharacter(ch, p, dt, now, time, sample);
  }
  // Our own avatar in third person follows the camera's yaw exactly
  if (localChar) {
    const me = state.players.get(state.myNid);
    if (me) {
      const sample = local.seat >= 0 ? (() => { const s = SPOTS[local.seat]; return { x: s.x, z: s.z, yaw: local.yaw, pose: localPoseCode() }; })()
        : { x: local.x, z: local.z, yaw: local.yaw, pose: localPoseCode() };
      localChar.jumpY = local.y;
      animateCharacter(localChar, Object.assign(me, { held: me.held, emote: local.dance || 0, balloon: local.balloon, spk: local.speaking }), dt, now, time, sample);
    }
  }
}

// ---------------------------------------------------------------------------
// First-person held snack + tiny personal light
// ---------------------------------------------------------------------------
const HELD_VIEW_BASE = { x: 0.47, y: -0.4, z: -1.0 };
function initLocalViewExtras() {
  const g = new THREE.Group();
  g.position.set(HELD_VIEW_BASE.x, HELD_VIEW_BASE.y, HELD_VIEW_BASE.z);
  g.rotation.set(0.1, -0.32, 0.1);
  const held = makeHeldKit();
  held.items.forEach((fg) => {
    fg.scale.setScalar(1.05);
    if (fg.userData.kind === 0) fg.rotation.set(-0.95, 0.25, 0.3);
    else fg.rotation.set(0.3, -0.35, 0.32);
  });
  g.add(held.group);
  g.visible = false;
  camera.add(g);
  world.heldView = { group: g, held };

  const l = new THREE.PointLight(0xffe0b8, 1.6, 3.4, 2);
  l.position.set(0.12, 0.1, 0.15);
  camera.add(l);
  world.camLight = l;
}

function updateLocalHeldView(now, time) {
  const hv = world.heldView;
  if (!hv) return;
  const me = state.players.get(state.myNid);
  let item = me && me.held ? me.held : null;
  let eating = false;
  if (local.eatViewUntil > now && local.eatViewItem) {
    item = local.eatViewItem;
    eating = true;
  }
  const fps = settings.camMode === 'fps' && !local.photoMode;
  if (!item || !fps) {
    hv.group.visible = false;
    return;
  }
  hv.group.visible = true;
  hv.group.position.set(HELD_VIEW_BASE.x, HELD_VIEW_BASE.y + Math.sin(time * 1.7) * 0.007, HELD_VIEW_BASE.z);
  hv.group.rotation.set(0.1, -0.32, 0.1 + Math.sin(time * 1.4) * 0.025);
  if (eating) {
    const u = clamp(1 - (local.eatViewUntil - now) / 760, 0, 1);
    const w = Math.sin(u * Math.PI);
    // Bring the snack up to the mouth, take a bite, then it vanishes.
    hv.group.position.set(HELD_VIEW_BASE.x - 0.34 * w, HELD_VIEW_BASE.y + 0.17 * w, HELD_VIEW_BASE.z + 0.24 * w);
    hv.group.rotation.set(0.1 - 0.35 * w, -0.32 + 0.22 * w, 0.1 + 0.45 * w + 0.16 * Math.sin(u * Math.PI * 3));
    if (u > 0.62) { hv.group.visible = false; return; }
  }
  updateHeldKit(hv.held, item);
}
