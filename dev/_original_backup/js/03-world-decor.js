// ---------------------------------------------------------------------------
// Seats, tents, banner, string lights, vegetation, props and particles
// ---------------------------------------------------------------------------
function buildSeats() {
  const barkMat = lam(0x563a27);
  const cutMat = lam(0xc9995f);
  const logGeo = new THREE.CylinderGeometry(0.25, 0.25, 1.9, 7);
  logGeo.rotateZ(Math.PI / 2);
  const cushionCols = [0x2f8f8a, 0xc95f6f, 0xd8a24a, 0x6f5fb5, 0x4d8a5a, 0xbb6f4a];
  for (const seat of SEATS) {
    const log = mesh(logGeo, [barkMat, cutMat, cutMat], seat.x, 0.25, seat.z);
    log.rotation.y = Math.atan2(-seat.tz, seat.tx);
    scene.add(log);
    const cushion = mesh(new THREE.BoxGeometry(0.54, 0.055, 0.46), lam(cushionCols[seat.i % cushionCols.length]), seat.x, 0.512, seat.z);
    cushion.rotation.y = log.rotation.y;
    scene.add(cushion);
    addSegmentCollider(
      seat.x - seat.tx * 0.86, seat.z - seat.tz * 0.86,
      seat.x + seat.tx * 0.86, seat.z + seat.tz * 0.86, 0.25,
    );
  }
}

function triMesh(z, halfBase, apexY, mat, baseY = 0.04) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    -halfBase, baseY, z, halfBase, baseY, z, 0, apexY, z,
  ], 3));
  geo.computeVertexNormals();
  mat.side = THREE.DoubleSide;
  return new THREE.Mesh(geo, mat);
}

function makeTent(x, z, rotY, color, roofColor) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  addCircleCollider(x, z, 1.82);
  const angle = Math.atan2(2.2, 1.45);
  const slabW = Math.hypot(2.2, 1.45);
  const roofMat = lam(roofColor);
  const clothMat = lam(color);
  const clothDark = lam(new THREE.Color(color).multiplyScalar(0.72).getHex());
  const slabGeo = new THREE.BoxGeometry(slabW, 0.09, 3.15);
  const left = mesh(slabGeo, roofMat, -0.725, 1.15, 0); left.rotation.z = angle; g.add(left);
  const right = mesh(slabGeo, roofMat, 0.725, 1.15, 0); right.rotation.z = -angle; g.add(right);
  g.add(triMesh(-1.565, 1.42, 2.2, clothDark));
  g.add(triMesh(1.565, 1.42, 2.2, clothMat));
  const door = triMesh(1.59, 0.62, 1.6, lam(0x211827));
  g.add(door);
  // Rolled door flap
  const flap = mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.2, 6), clothDark, 0, 1.62, 1.62);
  flap.rotation.z = Math.PI / 2;
  g.add(flap);
  // Ridge pole
  const ridge = mesh(new THREE.CylinderGeometry(0.045, 0.045, 3.35, 6), lam(0x3c2a1e), 0, 2.27, 0);
  ridge.rotation.x = Math.PI / 2;
  g.add(ridge);
  // Little flag
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.55, 0.16, 0, 0, 0.34, 0], 3));
  flagGeo.computeVertexNormals();
  const flag = new THREE.Mesh(flagGeo, lam(0xffd166, { side: THREE.DoubleSide }));
  flag.position.set(0, 2.6, 1.6);
  g.add(flag);
  // Ground mat at the entrance
  const mat = mesh(new THREE.BoxGeometry(0.85, 0.045, 1.15), lam(0xd8b98a), 0, 0.035, 1.95);
  g.add(mat);
  scene.add(g);
}

function roundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function buildTentsAndBanner() {
  makeTent(-7.4, -7.9, 0.86, 0xe07a3f, 0xf0a04b);
  makeTent(7.4, -8.0, -0.86, 0x2f8b8f, 0x3aa6a6);

  const postMat = lam(0x3b2a20);
  const goldMat = lam(0xffcf5a);
  for (const px of [-4.3, 4.3]) {
    const post = mesh(new THREE.CylinderGeometry(0.085, 0.11, 4.15, 6), postMat, px, 2.075, -7.56);
    scene.add(post);
    const cap = mesh(new THREE.IcosahedronGeometry(0.15, 0), goldMat, px, 4.2, -7.56);
    cap.scale.y = 0.7;
    scene.add(cap);
    addCircleCollider(px, -7.56, 0.22);
  }

  // Hanging New Year sign
  const c = makeCanvas(1024, 192);
  const ctx = c.getContext('2d');
  roundedRectPath(ctx, 9, 12, 1006, 168, 28);
  ctx.fillStyle = 'rgba(22, 13, 32, 0.86)';
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#ffd166';
  ctx.stroke();
  roundedRectPath(ctx, 23, 26, 978, 140, 20);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.45)';
  ctx.stroke();
  // Border bulbs
  const bcols = ['#ffd166', '#ff8a8a', '#7bdff2', '#9ae6a0', '#ffb04a'];
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.arc(46 + i * 84.5, 31, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = bcols[i % bcols.length];
    ctx.fill();
    ctx.beginPath();
    ctx.arc(46 + i * 84.5, 163, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = bcols[(i + 2) % bcols.length];
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 86px "Trebuchet MS", "Segoe UI", sans-serif';
  const grad = ctx.createLinearGradient(0, 44, 0, 128);
  grad.addColorStop(0, '#fff4c2');
  grad.addColorStop(0.5, '#ffd166');
  grad.addColorStop(1, '#ff9f43');
  ctx.lineJoin = 'round';
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#4a1d09';
  ctx.strokeText('HAPPY NEW YEAR', 512, 92);
  ctx.fillStyle = grad;
  ctx.fillText('HAPPY NEW YEAR', 512, 92);
  ctx.font = '800 25px "Trebuchet MS", "Segoe UI", sans-serif';
  ctx.fillStyle = '#ffe9b0';
  ctx.fillText('G A P S   I T   B B Q   P A R T Y   ·   M I D N I G H T   T O A S T', 512, 146);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const banner = mesh(new THREE.PlaneGeometry(7.3, 1.36), new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }), 0, 3.16, -7.52);
  banner.renderOrder = 4;
  world.banner = banner;
  scene.add(banner);

  const ropeMat = new THREE.LineBasicMaterial({ color: 0x1d1714 });
  for (const s of [-1, 1]) {
    const pts = [
      new THREE.Vector3(s * 3.25, 3.7, -7.52), new THREE.Vector3(s * 3.8, 4.12, -7.55), new THREE.Vector3(s * 4.3, 4.12, -7.56),
    ];
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ropeMat));
  }
}

function buildStringLights() {
  const poleMat = lam(0x39291f);
  const capMat = lam(0xffcf5a);
  const poleData = [[-8.6, 3.2], [8.6, 3.2], [-8.4, -4.7], [8.4, -4.7]];
  const topY = 3.88;
  for (const [x, z] of poleData) {
    scene.add(mesh(new THREE.CylinderGeometry(0.075, 0.11, topY, 6), poleMat, x, topY / 2, z));
    const cap = mesh(new THREE.IcosahedronGeometry(0.14, 0), capMat, x, topY + 0.05, z);
    cap.scale.y = 0.75;
    scene.add(cap);
    addCircleCollider(x, z, 0.22);
  }
  const A = new THREE.Vector3(-8.6, topY, 3.2);
  const B = new THREE.Vector3(8.6, topY, 3.2);
  const C = new THREE.Vector3(-8.4, topY, -4.7);
  const D = new THREE.Vector3(8.4, topY, -4.7);
  const BL = new THREE.Vector3(-4.3, 4.08, -7.56);
  const BR = new THREE.Vector3(4.3, 4.08, -7.56);
  const strings = [
    [A, B, 0.7, 19], [A, C, 0.5, 14], [B, D, 0.5, 14],
    [C, BL, 0.32, 10], [D, BR, 0.32, 10], [BL, BR, 0.17, 10],
  ];
  const bulbCols = [0xffd166, 0xffb04a, 0xff7a8a, 0x7bdff2, 0x9ae6a0, 0xffe9a8];
  const bulbs = [];
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1a1622, transparent: true, opacity: 0.9 });
  let colorIdx = 0;
  for (const [p0, p1, sag, count] of strings) {
    const wirePts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      wirePts.push(new THREE.Vector3(
        lerp(p0.x, p1.x, t), lerp(p0.y, p1.y, t) - sag * 4 * t * (1 - t), lerp(p0.z, p1.z, t),
      ));
    }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(wirePts), wireMat));
    for (let i = 1; i <= count; i++) {
      const t = i / (count + 1);
      bulbs.push({
        x: lerp(p0.x, p1.x, t), y: lerp(p0.y, p1.y, t) - sag * 4 * t * (1 - t) - 0.075, z: lerp(p0.z, p1.z, t),
        c: bulbCols[colorIdx++ % bulbCols.length],
      });
    }
  }
  const inst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.1, 0), basic(0xffffff, { toneMapped: false }), bulbs.length);
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  bulbs.forEach((b, i) => {
    m4.makeTranslation(b.x, b.y, b.z);
    inst.setMatrixAt(i, m4);
    col.set(b.c);
    inst.setColorAt(i, col);
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  scene.add(inst);

  // Soft pools of warm light around the clearing
  for (const [x, z] of [[-3.8, 1.4], [3.8, 1.4]]) {
    const l = new THREE.PointLight(0xffb86b, 11, 11, 2);
    l.position.set(x, 3.25, z);
    scene.add(l);
  }
}

function addInstances(geo, mat, list) {
  const inst = new THREE.InstancedMesh(geo, mat, list.length);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  list.forEach((o, i) => {
    dummy.position.set(o.x, o.y, o.z);
    dummy.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
    dummy.scale.set(o.sx, o.sy, o.sz);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    c.set(o.color);
    inst.setColorAt(i, c);
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  scene.add(inst);
  return inst;
}

function varyColor(hex, rng, h = 0.03, s = 0.06, l = 0.06) {
  return new THREE.Color(hex).offsetHSL((rng() - 0.5) * h, (rng() - 0.5) * s, (rng() - 0.5) * l);
}

function buildVegetation() {
  const rng = makeRng(20261231);
  const trunks = [];
  const cones = [];
  const blobs = [];
  const trees = [];
  const leafPal = ['#1f5138', '#256b43', '#2f7a4a', '#3c8c54', '#1c4a3d', '#2a5e56'];
  const coniferPal = ['#184638', '#1f5640', '#266348', '#2d7050', '#1b4f43'];
  let tries = 0;
  while (trees.length < 66 && tries++ < 2500) {
    const ang = rng() * Math.PI * 2;
    const rad = 15.2 + rng() * 13.9;
    const x = Math.cos(ang) * rad;
    const z = -2 + Math.sin(ang) * rad;
    if (Math.hypot(x, z + 23.5) < 9.0) continue;
    if (Math.abs(x) < 6.4 && z < -12.5) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) continue;
    const type = rng() < 0.5 ? 0 : 1;
    const base = 0.86 + rng() * 0.5;
    const trunkH = (type === 0 ? 2.7 + rng() * 0.8 : 2.9 + rng() * 0.8) * base;
    trees.push({ x, z });
    trunks.push({
      x, y: trunkH / 2, z, sx: base * (0.82 + rng() * 0.25), sy: trunkH / 3.6, sz: base * (0.82 + rng() * 0.25),
      ry: rng() * 6.28, color: varyColor(rng() < 0.5 ? 0x4c3526 : 0x5a3d2a, rng, 0.03, 0.08, 0.05),
    });
    if (type === 0) {
      for (let l = 0; l < 3; l++) {
        const f = [1.14, 0.9, 0.66][l];
        cones.push({
          x, y: trunkH * 0.74 + l * 1.02 * base, z, sx: f * base, sy: base * [1.02, 0.94, 0.86][l], sz: f * base,
          ry: rng() * 6.28, color: varyColor(coniferPal[Math.floor(rng() * coniferPal.length)], rng, 0.03, 0.1, 0.06),
        });
      }
    } else {
      const n = 3 + (rng() < 0.4 ? 1 : 0);
      for (let l = 0; l < n; l++) {
        const f = (1.2 - l * 0.13) * base * (0.85 + rng() * 0.3);
        blobs.push({
          x: x + (rng() - 0.5) * 1.3 * base, y: trunkH + (0.45 + l * 0.74) * base, z: z + (rng() - 0.5) * 1.3 * base,
          sx: f, sy: f * (0.82 + rng() * 0.2), sz: f, rx: rng() * 3, ry: rng() * 6.28, rz: rng() * 3,
          color: varyColor(leafPal[Math.floor(rng() * leafPal.length)], rng, 0.04, 0.1, 0.06),
        });
      }
    }
    if (Math.hypot(x - BOUNDARY.x, z - BOUNDARY.z) < BOUNDARY.r + 0.7) addCircleCollider(x, z, 0.55);
  }
  const trunkMat = lam(0xffffff);
  addInstances(new THREE.CylinderGeometry(0.26, 0.42, 3.6, 6), trunkMat, trunks);
  addInstances(new THREE.ConeGeometry(1.55, 2.4, 7), lam(0xffffff), cones);
  addInstances(new THREE.IcosahedronGeometry(1, 0), lam(0xffffff), blobs);

  // Bushes around the clearing
  const bushes = [];
  tries = 0;
  while (bushes.length < 58 && tries++ < 1000) {
    const ang = rng() * Math.PI * 2;
    const rad = 10.1 + rng() * 8.6;
    const x = -0.2 + Math.cos(ang) * rad;
    const z = -1.2 + Math.sin(ang) * rad;
    if (Math.hypot(x, z + 23.5) < 8.6) continue;
    if (Math.hypot(x + 7.4, z + 7.9) < 3.0 || Math.hypot(x - 7.4, z + 8.0) < 3.0) continue;
    if (Math.abs(x) < 2.0 && z > 4.0) continue;
    const s = 0.45 + rng() * 0.55;
    bushes.push({
      x, y: s * 0.55, z, sx: s * (1.0 + rng() * 0.4), sy: s * (0.75 + rng() * 0.3), sz: s * (1.0 + rng() * 0.4),
      ry: rng() * 6.28, color: varyColor(leafPal[Math.floor(rng() * leafPal.length)], rng, 0.04, 0.1, 0.07),
    });
  }
  addInstances(new THREE.IcosahedronGeometry(1, 0), lam(0xffffff), bushes);

  // Grass tufts
  const grass = [];
  const grassPal = ['#3e8a4e', '#4a9a56', '#357b46', '#56a95e', '#2f6f41'];
  tries = 0;
  while (grass.length < 760 && tries++ < 3000) {
    const ang = rng() * Math.PI * 2;
    const rad = 8.85 + Math.sqrt(rng()) * 12.6;
    const x = -0.2 + Math.cos(ang) * rad;
    const z = -1.2 + Math.sin(ang) * rad;
    if (Math.hypot(x, z + 23.5) < 6.8) continue;
    const s = 0.7 + rng() * 0.9;
    grass.push({
      x, y: 0.2 * s, z, sx: s * (0.85 + rng() * 0.5), sy: s, sz: s * (0.85 + rng() * 0.5),
      ry: rng() * 6.28, color: varyColor(grassPal[Math.floor(rng() * grassPal.length)], rng, 0.04, 0.1, 0.07),
    });
  }
  addInstances(new THREE.ConeGeometry(0.075, 0.4, 3), lam(0xffffff), grass);

  // Rocks
  const rocks = [];
  tries = 0;
  while (rocks.length < 32 && tries++ < 1000) {
    const ang = rng() * Math.PI * 2;
    const rad = 9.6 + rng() * 11.2;
    const x = -0.2 + Math.cos(ang) * rad;
    const z = -1.2 + Math.sin(ang) * rad;
    if (Math.hypot(x, z + 23.5) < 7.0) continue;
    if (Math.hypot(x - 0.2, z - 5.2) < 2.6) continue;
    const s = 0.2 + rng() * 0.34;
    rocks.push({
      x, y: s * 0.55, z, sx: s * (0.9 + rng() * 0.4), sy: s * (0.65 + rng() * 0.3), sz: s * (0.9 + rng() * 0.4),
      rx: rng() * 3, ry: rng() * 6.28, rz: rng() * 3, color: varyColor(rng() < 0.5 ? 0x777270 : 0x66625f, rng, 0.02, 0.04, 0.07),
    });
  }
  addInstances(new THREE.DodecahedronGeometry(1, 0), lam(0xffffff), rocks);

  // Two bigger boulders at the clearing edge
  for (const [x, z, sx, sy, sz, r] of [[-11.0, 6.8, 1.15, 0.85, 0.95, 0.92], [11.2, 4.2, 0.95, 0.75, 0.85, 0.78]]) {
    const b = mesh(new THREE.DodecahedronGeometry(1, 0), lam(0x736d69), x, sy * 0.72, z);
    b.scale.set(sx, sy, sz);
    b.rotation.set(0.3, x * 0.4, 0.15);
    scene.add(b);
    addCircleCollider(x, z, r);
  }

  // Tiny glowing jungle blossoms
  const blossom = [];
  const bcols = [0xff8fb1, 0xffd166, 0x7bdff2, 0xffffff, 0xd8a2ff];
  tries = 0;
  while (blossom.length < 30 && tries++ < 600) {
    const ang = rng() * Math.PI * 2;
    const rad = 9.4 + rng() * 7.8;
    const x = -0.2 + Math.cos(ang) * rad;
    const z = -1.2 + Math.sin(ang) * rad;
    if (Math.hypot(x, z + 23.5) < 7.0) continue;
    const s = 0.8 + rng() * 0.8;
    blossom.push({ x, y: 0.14, z, sx: s, sy: s * 0.8, sz: s, ry: rng() * 6.28, color: bcols[Math.floor(rng() * bcols.length)] });
  }
  addInstances(new THREE.IcosahedronGeometry(0.1, 0), basic(0xffffff, { toneMapped: false }), blossom);
}

// ---------------------------------------------------------------------------
// Jukebox laptop — a picnic table with a laptop; the screen shows the shared
// music queue. The queue itself lives in 09-jukebox.js.
// ---------------------------------------------------------------------------
const LAPTOP_POS = { x: -6.0, z: 0.4, rot: 0.5 }; // rot faces the campfire

function drawJukeboxScreen() {
  const c = world.jukeboxCanvas;
  if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  ctx.clearRect(0, 0, W, H);
  // Desktop background
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#1b1035');
  grad.addColorStop(1, '#0c0a1c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const jb = state.jukebox;
  const nowPlaying = jb.queue.length && jb.startedAt ? jb.queue[0] : null;
  let y = 34;

  // Header
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '700 26px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#ff8a5c';
  ctx.fillText('🎵 PARTY JUKEBOX', 22, y);
  y += 30;

  if (!nowPlaying) {
    ctx.font = '500 21px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#9d94c6';
    ctx.fillText('Queue is empty — press E to add music!', 22, y + 8);
    ctx.font = '500 18px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#6d6596';
    ctx.fillText('Paste a YouTube link and party together 🎉', 22, y + 40);
    world.jukeboxTex.needsUpdate = true;
    return;
  }

  const elapsed = Math.max(0, (Date.now() - jb.startedAt) / 1000);
  const total = nowPlaying.dur || 0;
  const played = total ? Math.min(1, elapsed / total) : 0;

  // Now playing
  ctx.font = '600 15px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('NOW PLAYING', 22, y);
  y += 26;
  ctx.font = '700 24px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(fitText(ctx, nowPlaying.title, W - 44), 22, y);
  y += 20;
  ctx.font = '500 15px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#b0a7d9';
  ctx.fillText('by ' + fitText(ctx, nowPlaying.by, W - 44), 22, y);
  y += 14;

  // Progress bar
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(22, y, W - 44, 8);
  ctx.fillStyle = '#ff8a5c';
  ctx.fillRect(22, y, (W - 44) * played, 8);
  y += 24;

  const cur = fmtJukeboxTime(elapsed);
  const tot = fmtJukeboxTime(total);
  ctx.font = '600 14px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#8d84b8';
  ctx.fillText(cur, 22, y);
  ctx.textAlign = 'right';
  ctx.fillText(tot, W - 22, y);
  ctx.textAlign = 'left';
  y += 26;

  // Queue list
  if (jb.queue.length > 1) {
    ctx.font = '600 15px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('UP NEXT', 22, y);
    y += 24;
    ctx.font = '500 17px "Segoe UI", Arial, sans-serif';
    const rows = Math.min(4, jb.queue.length - 1);
    for (let i = 1; i <= rows; i++) {
      const it = jb.queue[i];
      const num = String(i) + '.';
      ctx.fillStyle = '#7f76ab';
      ctx.fillText(num, 22, y);
      ctx.fillStyle = '#e6e0f7';
      ctx.fillText(fitText(ctx, it.title, W - 96), 52, y);
      ctx.fillStyle = '#8d84b8';
      ctx.textAlign = 'right';
      ctx.fillText(fmtJukeboxTime(it.dur || 0), W - 22, y);
      ctx.textAlign = 'left';
      y += 26;
      if (y > H - 20) break;
    }
  }
  world.jukeboxTex.needsUpdate = true;
}

function fitText(ctx, text, maxWidth) {
  let s = String(text == null ? '' : text);
  if (ctx.measureText(s).width <= maxWidth) return s;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxWidth) s = s.slice(0, -1);
  return s + '…';
}

function fmtJukeboxTime(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function buildJukeboxLaptop() {
  const g = new THREE.Group();
  g.position.set(LAPTOP_POS.x, 0, LAPTOP_POS.z);
  g.rotation.y = LAPTOP_POS.rot;

  const woodMat = lam(0x8a5a36);
  const darkWoodMat = lam(0x6a432a);

  // Picnic table: top + two benches
  const top = mesh(new THREE.BoxGeometry(1.5, 0.07, 0.85), woodMat, 0, 0.74, 0);
  g.add(top);
  for (const sx of [-0.55, 0.55]) {
    g.add(mesh(new THREE.BoxGeometry(0.09, 0.74, 0.7), darkWoodMat, sx, 0.37, 0));
  }
  for (const bz of [-0.62, 0.62]) {
    g.add(mesh(new THREE.BoxGeometry(1.34, 0.06, 0.3), woodMat, 0, 0.43, bz));
    g.add(mesh(new THREE.BoxGeometry(0.07, 0.43, 0.26), darkWoodMat, -0.6, 0.215, bz));
    g.add(mesh(new THREE.BoxGeometry(0.07, 0.43, 0.26), darkWoodMat, 0.6, 0.215, bz));
  }

  // Laptop: base + screen
  const bodyGrey = lam(0x9aa0ad);
  const lidGrey = lam(0x7d828f);
  const laptop = new THREE.Group();
  laptop.position.set(0, 0.78, 0.02);
  laptop.rotation.y = Math.PI; // screen faces the fire (group is rotated)
  g.add(laptop);

  // Base (keyboard)
  const baseGeo = new THREE.BoxGeometry(0.5, 0.03, 0.34);
  const base = mesh(baseGeo, bodyGrey, 0, 0.015, 0);
  laptop.add(base);
  // Keyboard hint
  const kb = mesh(new THREE.BoxGeometry(0.36, 0.008, 0.2), lam(0x2e3340), 0, 0.033, 0.02);
  laptop.add(kb);
  // Touchpad
  laptop.add(mesh(new THREE.BoxGeometry(0.12, 0.008, 0.09), lam(0x39404e), 0, 0.033, -0.11));

  // Lid
  const lid = new THREE.Group();
  lid.position.set(0, 0.03, -0.17);
  lid.rotation.x = -Math.PI / 2 + 1.95; // ~112° open
  laptop.add(lid);
  lid.add(mesh(new THREE.BoxGeometry(0.5, 0.02, 0.34), lidGrey, 0, 0.17, 0));

  // Screen canvas
  const c = makeCanvas(512, 341);
  world.jukeboxCanvas = c;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  world.jukeboxTex = tex;
  const screen = mesh(new THREE.PlaneGeometry(0.46, 0.31), new THREE.MeshBasicMaterial({
    map: tex, toneMapped: false,
  }), 0, 0.17, 0.176);
  lid.add(screen);
  // Screen glow light
  const screenLight = new THREE.PointLight(0x6ea8ff, 0.35, 3, 2);
  screenLight.position.set(0, 0.25, 0.35);
  lid.add(screenLight);

  scene.add(g);
  addCircleCollider(LAPTOP_POS.x, LAPTOP_POS.z, 0.75);
  world.jukeboxTable = g;

  drawJukeboxScreen();
}

function buildExtras() {
  buildJukeboxLaptop();

  // Tiki torches framing the clearing
  const torchMat = lam(0x4b3525);
  for (const [x, z] of [[-5.55, 4.85], [5.55, 4.85]]) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.add(mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.15, 6), torchMat, 0, 1.075, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.13, 0.085, 0.2, 6), torchMat, 0, 2.2, 0));
    const flame = mesh(new THREE.ConeGeometry(0.13, 0.42, 5), basic(0xff8a2a, {
      transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }), 0, 2.52, 0);
    g.add(flame);
    g.add(mesh(new THREE.ConeGeometry(0.07, 0.24, 5), basic(0xffe08a, {
      transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }), 0, 2.46, 0));
    scene.add(g);
    addCircleCollider(x, z, 0.2);
  }

  // Firewood stack
  {
    const g = new THREE.Group();
    g.position.set(-6.85, 0, -1.6);
    const logMat = lam(0x6a4a31), logMat2 = lam(0x7b5839), cutMat = lam(0xc9995f);
    const geo = new THREE.CylinderGeometry(0.1, 0.1, 0.95, 6);
    geo.rotateX(Math.PI / 2);
    const rows = [[[-0.18, 0.11], [0, 0.11], [0.18, 0.11]], [[-0.09, 0.3], [0.09, 0.3]], [[0, 0.49]]];
    rows.forEach((row, ri) => row.forEach(([ox, oy], i) => {
      const l = mesh(geo, [logMat, cutMat, cutMat][(i + ri) % 3] || logMat, ox, oy, (i % 2 ? 0.05 : -0.05));
      l.rotation.y = (i - 1) * 0.07;
      g.add(l);
    }));
    scene.add(g);
    addCircleCollider(-6.85, -1.6, 0.5);
  }

  // Wrapped NYE gifts near the banner
  {
    const gifts = [
      [-2.75, -8.35, 0.55, 0xd9485f, 0xffd166], [-1.95, -8.55, 0.4, 0x3b9b9b, 0xffe9a8],
      [-2.55, -8.3, 0.34, 0x6f5fb5, 0xffd166, 0.55 + 0.07],
    ];
    for (const [x, z, size, color, ribbon, baseY = 0] of gifts) {
      const g = new THREE.Group();
      g.position.set(x, baseY, z);
      g.rotation.y = x * 1.7;
      g.add(mesh(new THREE.BoxGeometry(size, size, size), lam(color), 0, size / 2, 0));
      g.add(mesh(new THREE.BoxGeometry(size * 1.02, size * 1.02, size * 0.14), lam(ribbon), 0, size / 2, 0));
      g.add(mesh(new THREE.BoxGeometry(size * 0.14, size * 1.02, size * 1.02), lam(ribbon), 0, size / 2, 0));
      scene.add(g);
    }
    addCircleCollider(-2.5, -8.4, 0.58);
  }

  // Fireflies
  const n = 38;
  const pos = new Float32Array(n * 3);
  const seeds = [];
  const rng = makeRng(9911);
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const r = 4 + rng() * 13.5;
    seeds.push({
      x: Math.cos(a) * r, z: -1.5 + Math.sin(a) * r, y: 0.5 + rng() * 2.6,
      ax: 0.4 + rng() * 0.9, ay: 0.2 + rng() * 0.45, az: 0.4 + rng() * 0.9,
      sx: 0.25 + rng() * 0.5, sy: 0.5 + rng() * 0.8, sz: 0.25 + rng() * 0.5,
      ph: rng() * 6.28,
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  world.fireflies = new THREE.Points(geo, new THREE.PointsMaterial({
    map: TEX.glow, color: 0xd9ff8c, size: 0.2, transparent: true, opacity: 0.9,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false, toneMapped: false,
  }));
  world.fireflies.frustumCulled = false;
  world.fireflies.userData = { seeds };
  scene.add(world.fireflies);
}

// ---------------------------------------------------------------------------
// Fireworks
// ---------------------------------------------------------------------------
function spawnFireworkBurst(msg) {
  const x = Number(msg.x), y = Number(msg.y), z = Number(msg.z);
  if (![x, y, z].every(Number.isFinite)) return;
  const color = FIREWORKS_COLORS.includes(msg.c) ? msg.c : 0xffd166;
  const scale = clamp(Number(msg.s) || 1, 0.6, 1.7);
  const type = [0, 1, 2].includes(msg.ty) ? msg.ty : 0;
  const count = Math.round((type === 2 ? 84 : 116) + Math.random() * 26);
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const rv = () => Math.random() * 2 - 1;
  if (type === 1) {
    // Ring burst: random plane
    let nx = rv(), ny = rv(), nz = rv();
    let nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    let ux = -nz, uy = 0.25, uz = nx; // cross-ish with up
    let ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.06;
      const sp = (7.2 + Math.random() * 1.2) * scale;
      const jitter = 0.85 + Math.random() * 0.3;
      velocities[i * 3] = (ux * Math.cos(ang) + vx * Math.sin(ang)) * sp * jitter;
      velocities[i * 3 + 1] = (uy * Math.cos(ang) + vy * Math.sin(ang)) * sp * jitter;
      velocities[i * 3 + 2] = (uz * Math.cos(ang) + vz * Math.sin(ang)) * sp * jitter;
    }
  } else {
    for (let i = 0; i < count; i++) {
      const u = Math.random() * 2 - 1;
      const phi = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = (type === 2 ? 4.6 + Math.random() * 3.6 : 6.2 + Math.random() * 4.6) * scale;
      velocities[i * 3] = s * Math.cos(phi) * sp;
      velocities[i * 3 + 1] = u * sp - (type === 2 ? 1.2 : 0.2);
      velocities[i * 3 + 2] = s * Math.sin(phi) * sp;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const baseSize = (type === 2 ? 0.86 : 0.7) * scale;
  const mat = new THREE.PointsMaterial({
    map: TEX.glow, color, size: baseSize, transparent: true, opacity: 1,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false, toneMapped: false,
  });
  const points = new THREE.Points(geo, mat);
  points.position.set(x, y, z);
  points.frustumCulled = false;
  points.renderOrder = 5;
  scene.add(points);
  fireworks.bursts.push({
    points, velocities, life: 0,
    maxLife: type === 2 ? 2.7 + Math.random() * 0.5 : 1.75 + Math.random() * 0.55,
    gravity: type === 2 ? 1.9 : 3.4,
    drag: type === 2 ? 0.65 : 0.55,
    baseSize,
  });
}

function updateFireworks(dt) {
  for (let i = fireworks.bursts.length - 1; i >= 0; i--) {
    const b = fireworks.bursts[i];
    b.life += dt;
    const remain = Math.max(0, 1 - b.life / b.maxLife);
    if (remain <= 0) {
      scene.remove(b.points);
      b.points.geometry.dispose();
      b.points.material.dispose();
      fireworks.bursts.splice(i, 1);
      continue;
    }
    const factor = Math.exp(-b.drag * dt);
    const pos = b.points.geometry.attributes.position.array;
    const vel = b.velocities;
    for (let k = 0; k < pos.length; k += 3) {
      vel[k] *= factor;
      vel[k + 1] = vel[k + 1] * factor - b.gravity * dt;
      vel[k + 2] *= factor;
      pos[k] += vel[k] * dt;
      pos[k + 1] += vel[k + 1] * dt;
      pos[k + 2] += vel[k + 2] * dt;
    }
    b.points.geometry.attributes.position.needsUpdate = true;
    b.points.material.opacity = Math.pow(remain, 1.25);
    b.points.material.size = b.baseSize * (0.6 + 0.4 * remain);
  }
}

// ---------------------------------------------------------------------------
// Per-frame ambience + grill state visuals
// ---------------------------------------------------------------------------
function updateWorld(dt, t) {
  if (world.fireLight) {
    const flick = 0.86 + 0.09 * Math.sin(t * 9.1) + 0.05 * Math.sin(t * 17.3 + 1.2) + 0.04 * Math.sin(t * 4.3);
    world.fireLight.intensity = 95 * flick;
  }
  if (world.grillLight) world.grillLight.intensity = 18 + 1.8 * Math.sin(t * 13.0);
  if (world.fireGlow) world.fireGlow.material.opacity = 0.5 + 0.06 * Math.sin(t * 7.7);

  for (const f of world.flames) {
    const w = Math.sin(t * f.speed + f.phase);
    const sx = f.base * (0.95 + 0.08 * Math.sin(t * 3.1 + f.phase));
    const sy = f.base * (0.86 + 0.24 * w);
    const sz = f.base * (0.95 + 0.08 * Math.cos(t * 2.8 + f.phase));
    f.group.scale.set(sx, sy, sz);
    f.outer.rotation.y = t * 1.5 + f.phase;
    f.outer.rotation.z = Math.sin(t * 2.3 + f.phase) * 0.1;
    f.inner.rotation.y = -t * 2.1 + f.phase;
    f.inner.scale.set(0.62 * (1 + 0.12 * Math.sin(t * 7 + f.phase)), 0.68 * (0.9 + 0.18 * w), 0.62);
    f.group.position.x = f.ox + Math.sin(t * 3.3 + f.phase) * 0.035;
    f.group.position.z = f.oz + Math.cos(t * 2.7 + f.phase) * 0.03;
  }

  // Fire embers
  if (world.embers) {
    const pos = world.embers.geometry.attributes.position.array;
    const col = world.embers.geometry.attributes.color.array;
    const seed = world.embers.userData.seed;
    for (let i = 0; i < seed.length; i++) {
      const s = seed[i];
      const life = (t * s.speed + s.phase) % 1;
      pos[i * 3] = s.x + Math.sin(t * s.freq + s.phase * 12) * s.sway * life;
      pos[i * 3 + 1] = 0.55 + life * 4.7;
      pos[i * 3 + 2] = s.z + Math.cos(t * s.freq * 0.8 + s.phase * 9) * s.sway * life;
      const fade = Math.pow(1 - life, 1.2);
      col[i * 3] = 1.0 * fade;
      col[i * 3 + 1] = 0.62 * fade * (0.7 + 0.3 * life);
      col[i * 3 + 2] = 0.18 * fade;
    }
    world.embers.geometry.attributes.position.needsUpdate = true;
    world.embers.geometry.attributes.color.needsUpdate = true;
  }
  if (world.fireSmoke) {
    const pos = world.fireSmoke.geometry.attributes.position.array;
    const seed = world.fireSmoke.userData.seed;
    for (let i = 0; i < seed.length; i++) {
      const s = seed[i];
      const life = (t * s.speed + s.phase) % 1;
      pos[i * 3] = s.x + Math.sin(t * s.freq + s.phase * 8 + life * 4) * s.sway + life * 1.3;
      pos[i * 3 + 1] = 1.0 + life * 6.4;
      pos[i * 3 + 2] = s.z + Math.cos(t * s.freq * 0.7 + s.phase * 5) * s.sway * 0.7;
    }
    world.fireSmoke.geometry.attributes.position.needsUpdate = true;
  }

  // Grill smoke + meat visuals
  const grillActive = state.slots.some(Boolean);
  if (world.grillSmoke) {
    const mat = world.grillSmoke.material;
    mat.opacity = damp(mat.opacity, grillActive ? 0.26 : 0, 2.6, dt);
    const pos = world.grillSmoke.geometry.attributes.position.array;
    const seed = world.grillSmoke.userData.seed;
    for (let i = 0; i < seed.length; i++) {
      const s = seed[i];
      const life = (t * s.speed + s.phase) % 1;
      pos[i * 3] = s.x + Math.sin(t * s.freq + s.phase * 7 + life * 4) * s.sway * life + life * 0.55;
      pos[i * 3 + 1] = 1.12 + life * 2.9;
      pos[i * 3 + 2] = s.z + Math.cos(t * s.freq * 0.6 + s.phase * 5) * s.sway * 0.7 * life + life * 0.25;
    }
    world.grillSmoke.geometry.attributes.position.needsUpdate = true;
  }

  const now = serverNow();
  for (let i = 0; i < NUM_SLOTS; i++) {
    const vis = world.slotVisuals[i];
    const slot = state.slots[i];
    if (!slot) {
      vis.steak.visible = false;
      vis.sausage.visible = false;
      vis.kind = -1;
      vis.level = -1;
      continue;
    }
    const lvl = levelFor((now - slot.t) / 1000);
    if (vis.kind !== slot.k || vis.level !== lvl) {
      vis.kind = slot.k;
      vis.level = lvl;
      vis.steak.visible = slot.k === 0;
      vis.sausage.visible = slot.k === 1;
      vis.steak.material = MEAT_MATS[lvl];
      vis.sausage.material = MEAT_MATS[lvl];
    }
    const pulse = lvl === 2 ? 1 + 0.045 * Math.sin(t * 7 + i * 1.7) : 1;
    vis.group.scale.setScalar(pulse);
  }

  if (world.slotMarker) {
    const tg = local.target;
    if (tg && tg.slot != null && ['place', 'pick', 'blocked'].includes(tg.type)) {
      const p = slotWorldPos(tg.slot);
      world.slotMarker.position.set(p.x, GRILL_POS.topY + 0.012, p.z);
      world.slotMarker.visible = true;
      world.slotMarkerMat.color.setHex(tg.type === 'blocked' ? 0xff6b6b : tg.type === 'pick' ? 0x63e6a6 : 0xffe08a);
      const s = 1 + 0.06 * Math.sin(t * 6.5);
      world.slotMarker.scale.set(s, s, s);
    } else {
      world.slotMarker.visible = false;
    }
  }

  if (world.banner) {
    world.banner.rotation.z = Math.sin(t * 0.9) * 0.007;
    world.banner.rotation.x = Math.sin(t * 1.3 + 0.7) * 0.01;
  }

  if (world.fireflies) {
    const pos = world.fireflies.geometry.attributes.position.array;
    const seeds = world.fireflies.userData.seeds;
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      pos[i * 3] = s.x + Math.sin(t * s.sx + s.ph) * s.ax;
      pos[i * 3 + 1] = s.y + Math.sin(t * s.sy + s.ph * 1.7) * s.ay;
      pos[i * 3 + 2] = s.z + Math.cos(t * s.sz + s.ph * 0.6) * s.az;
    }
    world.fireflies.geometry.attributes.position.needsUpdate = true;
    world.fireflies.material.opacity = 0.72 + 0.2 * Math.sin(t * 2.1);
  }

  updateFireworks(dt);
}
