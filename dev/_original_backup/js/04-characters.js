// ---------------------------------------------------------------------------
// Meat + low-poly character kit
// ---------------------------------------------------------------------------
const MEAT_GEO = {
  steak: new THREE.CylinderGeometry(0.165, 0.185, 0.075, 7),
  sausage: new THREE.CapsuleGeometry(0.066, 0.27, 2, 6),
};
MEAT_GEO.sausage.rotateZ(Math.PI / 2);
const MEAT_MATS = MEAT_COLORS.map((c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));

const CHAR_GEO = {
  torso: new THREE.BoxGeometry(0.56, 0.62, 0.30),
  hips: new THREE.BoxGeometry(0.50, 0.22, 0.28),
  head: new THREE.IcosahedronGeometry(0.235, 1),
  hair: new THREE.SphereGeometry(0.247, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.55),
  eyes: new THREE.BoxGeometry(0.2, 0.048, 0.03),
  upperArm: new THREE.BoxGeometry(0.14, 0.32, 0.16),
  forearm: new THREE.BoxGeometry(0.125, 0.30, 0.14),
  thigh: new THREE.BoxGeometry(0.19, 0.42, 0.21),
  shin: new THREE.BoxGeometry(0.17, 0.42, 0.19),
  shoe: new THREE.BoxGeometry(0.2, 0.12, 0.3),
  hat: new THREE.ConeGeometry(0.135, 0.3, 5),
  pom: new THREE.IcosahedronGeometry(0.047, 0),
  blob: new THREE.CircleGeometry(0.43, 12),
};
CHAR_GEO.blob.rotateX(-Math.PI / 2);

const SKIN_TONES = ['#f2c9a5', '#e2ad80', '#c98d66', '#a16c4c', '#7e533b', '#f5d7bd'];
const HAIR_TONES = ['#2b1d17', '#3c2a1f', '#171315', '#5a3a23', '#8a5a35', '#c48a4a'];
const SHARED_MATS = {
  pants: lam(0x2e3853),
  shoe: lam(0x1c1c25),
  hat: lam(0xffd166),
  pom: lam(0xff7a8a),
  eye: lam(0x1b1519),
  tagDot: basic(0xffffff, { toneMapped: false }),
};
const chars = new Map();

function roundRectPath(ctx, x, y, w, h) { roundedRectPath(ctx, x, y, w, h); }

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
  headG.add(mesh(CHAR_GEO.eyes, SHARED_MATS.eye, 0, 0.015, -0.222));
  const hat = mesh(CHAR_GEO.hat, SHARED_MATS.hat, 0, 0.3, 0);
  hat.rotation.set(-0.1, 0.3, 0.07);
  headG.add(hat);
  headG.add(mesh(CHAR_GEO.pom, SHARED_MATS.pom, 0.04, 0.46, 0.01));

  const armL = makeArm(-1, rig, shirtMat, skinMat);
  const armR = makeArm(1, rig, shirtMat, skinMat);

  const heldGroup = new THREE.Group();
  heldGroup.position.set(0, -0.3, -0.05);
  const heldSteak = new THREE.Mesh(MEAT_GEO.steak, MEAT_MATS[0]);
  heldSteak.scale.setScalar(1.35);
  heldSteak.rotation.set(0.55, 0.3, 0.3);
  const heldSausage = new THREE.Mesh(MEAT_GEO.sausage, MEAT_MATS[0]);
  heldSausage.scale.setScalar(1.35);
  heldSausage.rotation.set(0.2, 0.35, 1.05);
  heldSteak.visible = false;
  heldSausage.visible = false;
  heldGroup.add(heldSteak, heldSausage);
  armR.elbow.add(heldGroup);

  const legL = makeLeg(-1, rig, SHARED_MATS.pants);
  const legR = makeLeg(1, rig, SHARED_MATS.pants);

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
    nid: p.nid, group: g, rig, headG, armL, armR, legL, legR, heldGroup, heldSteak, heldSausage,
    shirtMat, skinMat, hairMat, blobMat, nameMat: nameKit.mat, nameTex: nameKit.tex,
    speakerSprite, speakerMat, bubble,
    rx: p.x, rz: p.z, ryaw: p.yaw, rigY: p.pose === 2 ? SIT_RIG_Y : 0, lastPose: p.pose, snap: true,
    phase: (p.nid * 1.37) % 6.28, walkPhase: 0,
    actUntil: 0, actType: '', eatItem: null,
    bubbleUntil: 0,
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

function syncCharacters() {
  for (const nid of Array.from(chars.keys())) {
    if (nid === state.myNid || !state.players.has(nid)) removeCharacter(nid);
  }
  for (const nid of state.players.keys()) {
    if (nid !== state.myNid && !chars.has(nid)) addCharacterFor(nid);
  }
}

function showBubble(nid, text, duration = 5200) {
  const ch = chars.get(nid);
  const p = state.players.get(nid);
  if (!ch || !p) return;
  drawBubble(ch.bubble, text, p.color);
  ch.bubble.sprite.visible = true;
  ch.bubble.mat.opacity = 1;
  ch.bubbleUntil = performance.now() + duration;
}

function playAct(nid, type, duration = 750) {
  const ch = chars.get(nid);
  if (!ch) return;
  ch.actType = type;
  ch.actUntil = performance.now() + duration;
  if (type === 'eat') {
    const p = state.players.get(nid);
    ch.eatItem = p && p.lastEat ? p.lastEat : { k: 0, q: 2 };
  }
}

function updateCharacters(dt, now, time) {
  for (const [nid, ch] of chars) {
    const p = state.players.get(nid);
    if (!p) continue;

    const sitting = p.pose === 2;
    const poseChanged = p.pose !== ch.lastPose;
    if (ch.snap || poseChanged) {
      ch.rx = p.x;
      ch.rz = p.z;
      if (sitting || poseChanged) ch.ryaw = p.yaw;
      ch.snap = false;
    } else {
      ch.rx = damp(ch.rx, p.x, 13, dt);
      ch.rz = damp(ch.rz, p.z, 13, dt);
      ch.ryaw = dampAngle(ch.ryaw, p.yaw, sitting ? 8 : 11, dt);
    }
    ch.lastPose = p.pose;
    ch.group.position.set(ch.rx, 0, ch.rz);
    ch.group.rotation.y = ch.ryaw;
    ch.rigY = damp(ch.rigY, sitting ? SIT_RIG_Y : 0, 11, dt);
    if (Math.abs(ch.rigY - (sitting ? SIT_RIG_Y : 0)) < 0.002) ch.rigY = sitting ? SIT_RIG_Y : 0;

    const acting = now < ch.actUntil;
    const act = acting ? ch.actType : '';
    const t = time + ch.phase;
    const eatKind = act === 'eat';
    const quick = act === 'cheer';

    let hipL = 0, hipR = 0, kneeL = 0, kneeR = 0;
    let shL = 0.05, shR = 0.05, elL = -0.2, elR = -0.2;
    let headX = 0, headY = 0, bob = 0, roll = 0;

    if (sitting) {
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
      if (quick) {
        shL = shR = 2.5 + 0.18 * Math.sin(now * 0.018);
        elL = elR = -0.25;
        roll = Math.sin(now * 0.02) * 0.04;
      }
    } else {
      if (p.pose === 1) {
        ch.walkPhase += dt * 9.4;
        const s = Math.sin(ch.walkPhase);
        hipL = s * 0.62; hipR = -s * 0.62;
        kneeL = -0.85 * Math.max(0, -s); kneeR = -0.85 * Math.max(0, s);
        shL = -s * 0.55; shR = s * 0.55;
        elL = -0.28 - 0.2 * Math.max(0, s); elR = -0.28 - 0.2 * Math.max(0, -s);
        bob = Math.abs(Math.cos(ch.walkPhase)) * 0.042;
        roll = s * 0.024;
        headY = Math.sin(ch.walkPhase * 0.5) * 0.05;
      } else {
        shL = 0.05 + 0.05 * Math.sin(t * 1.6);
        shR = -0.05 - 0.05 * Math.sin(t * 1.6);
        elL = -0.2 - 0.03 * Math.sin(t * 1.6);
        elR = -0.2 + 0.03 * Math.sin(t * 1.6);
        bob = Math.sin(t * 1.8) * 0.008;
        headY = Math.sin(t * 0.45) * 0.16;
        headX = Math.sin(t * 0.6) * 0.02;
      }
      if (act === 'place') {
        shL = shR = 1.2; elL = elR = -0.3;
        headX = 0.26; hipL = hipR = 0.24; kneeL = kneeR = -0.34; bob = -0.05; roll = 0;
      } else if (act === 'pick') {
        shL = shR = 1.25; elL = elR = -0.34; headX = 0.18; roll = 0;
      } else if (act === 'eat') {
        const u = clamp((now - (ch.actUntil - 900)) / 900, 0, 1);
        const w = Math.sin(u * Math.PI);
        shR = 1.2 + 0.5 * w; elR = -1.2 - 0.55 * w;
        shL = 0.1; elL = -0.3;
        headX = 0.16 * Math.sin(u * Math.PI * 3);
        roll = 0;
      } else if (act === 'cheer') {
        shL = shR = 2.5 + 0.18 * Math.sin(now * 0.018);
        elL = elR = -0.25;
        bob = 0.07 * Math.abs(Math.sin(now * 0.009));
        roll = Math.sin(now * 0.014) * 0.035;
      } else if (p.held) {
        shR = 1.08; elR = -1.14;
      }
    }

    const k = 15;
    ch.legL.hip.rotation.x = damp(ch.legL.hip.rotation.x, hipL, k, dt);
    ch.legR.hip.rotation.x = damp(ch.legR.hip.rotation.x, hipR, k, dt);
    ch.legL.knee.rotation.x = damp(ch.legL.knee.rotation.x, kneeL, k, dt);
    ch.legR.knee.rotation.x = damp(ch.legR.knee.rotation.x, kneeR, k, dt);
    ch.armL.shoulder.rotation.x = damp(ch.armL.shoulder.rotation.x, shL, k, dt);
    ch.armR.shoulder.rotation.x = damp(ch.armR.shoulder.rotation.x, shR, k, dt);
    ch.armL.elbow.rotation.x = damp(ch.armL.elbow.rotation.x, elL, k, dt);
    ch.armR.elbow.rotation.x = damp(ch.armR.elbow.rotation.x, elR, k, dt);
    ch.headG.rotation.x = damp(ch.headG.rotation.x, headX, 8, dt);
    ch.headG.rotation.y = damp(ch.headG.rotation.y, headY, 8, dt);
    ch.rig.rotation.z = damp(ch.rig.rotation.z, roll, 10, dt);
    ch.rig.position.y = ch.rigY + bob;

    // Held food (or the snack currently being eaten)
    let shown = null;
    if (eatKind) {
      const u = (now - (ch.actUntil - 900)) / 900;
      if (u < 0.62) shown = ch.eatItem || { k: 0, q: 2 };
    } else if (p.held) {
      shown = p.held;
    }
    if (shown) {
      ch.heldGroup.visible = true;
      ch.heldSteak.visible = shown.k === 0;
      ch.heldSausage.visible = shown.k === 1;
      ch.heldSteak.material = MEAT_MATS[clamp(shown.q, 0, 3)];
      ch.heldSausage.material = MEAT_MATS[clamp(shown.q, 0, 3)];
    } else {
      ch.heldGroup.visible = false;
    }

    // Speaking indicator
    ch.speakerSprite.visible = !!p.spk;
    if (p.spk) {
      const sc = 0.32 + 0.06 * Math.sin(now * 0.012 + nid);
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
}

// ---------------------------------------------------------------------------
// First-person held snack + tiny personal light
// ---------------------------------------------------------------------------
const HELD_VIEW_BASE = { x: 0.47, y: -0.4, z: -1.0 };
function initLocalViewExtras() {
  const g = new THREE.Group();
  g.position.set(HELD_VIEW_BASE.x, HELD_VIEW_BASE.y, HELD_VIEW_BASE.z);
  g.rotation.set(0.1, -0.32, 0.1);
  const steak = new THREE.Mesh(MEAT_GEO.steak, MEAT_MATS[0]);
  steak.scale.setScalar(1.05);
  // Tip the steak so its seared face shows toward the player's eye.
  steak.rotation.set(-0.95, 0.25, 0.3);
  const sausage = new THREE.Mesh(MEAT_GEO.sausage, MEAT_MATS[0]);
  sausage.scale.setScalar(1.0);
  sausage.rotation.set(0.3, -0.35, 0.32);
  steak.visible = false;
  sausage.visible = false;
  g.add(steak, sausage);
  g.visible = false;
  camera.add(g);
  world.heldView = { group: g, steak, sausage };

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
  if (!item) {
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
    hv.group.position.set(
      HELD_VIEW_BASE.x - 0.34 * w,
      HELD_VIEW_BASE.y + 0.17 * w,
      HELD_VIEW_BASE.z + 0.24 * w,
    );
    hv.group.rotation.set(
      0.1 - 0.35 * w,
      -0.32 + 0.22 * w,
      0.1 + 0.45 * w + 0.16 * Math.sin(u * Math.PI * 3),
    );
    if (u > 0.62) {
      hv.group.visible = false;
      return;
    }
  }
  hv.steak.visible = item.k === 0;
  hv.sausage.visible = item.k === 1;
  hv.steak.material = MEAT_MATS[clamp(item.q, 0, 3)];
  hv.sausage.material = MEAT_MATS[clamp(item.q, 0, 3)];
}
