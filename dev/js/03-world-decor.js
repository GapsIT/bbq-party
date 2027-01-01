// ---------------------------------------------------------------------------
// Seats for every spot, enterable tents, banner, lights, vegetation, mountains,
// party zones (stage, dance floor, deck, launchers, gate, boards, game props)
// and the particle systems (fireworks, confetti, balloons).
// ---------------------------------------------------------------------------
const FIREWORK_NAMES = ['Peony', 'Ring', 'Willow', 'Corkscrew', 'Crackle'];
const BALLOON_SPOTS = [{ x: -1.8, z: 5.5 }, { x: 2.0, z: 7.5 }, { x: -3.2, z: 27.8 }, { x: 3.2, z: 27.8 }, { x: -10.5, z: 9.5 }, { x: 15.5, z: 3.0 }];
const POPPER_SPOTS = [{ x: -5.2, z: 3.2 }, { x: 5.2, z: 2.2 }, { x: -16, z: 9.5 }, { x: 17.5, z: 18.5 }];
const _v = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() };

function buildSeats() {
  const barkMat = lam(0x563a27), cutMat = lam(0xc9995f);
  const logGeo = new THREE.CylinderGeometry(0.25, 0.25, 1.9, 7);
  logGeo.rotateZ(Math.PI / 2);
  const cushionCols = [0x2f8f8a, 0xc95f6f, 0xd8a24a, 0x6f5fb5, 0x4d8a5a, 0xbb6f4a];
  const chairMat = lam(0x3a6ea5), chairMat2 = lam(0xd94848), legMat = lam(0x9aa0ad);
  const wood = lam(0x8a5a36), woodDark = lam(0x5a3a22);
  const bagCols = [0x2f8f8a, 0xd9485f, 0x6f5fb5, 0x3b9b9b];
  const cotMat = lam(0x4a5a7a);
  const cushionCols2 = [0xff8a8a, 0xffd166, 0x74c0fc, 0xb197fc];
  for (const sp of SPOTS) {
    const yaw = sp.yaw;
    const g = new THREE.Group();
    g.position.set(sp.x, 0, sp.z);
    g.rotation.y = yaw;
    if (sp.kind === 'log') {
      const log = mesh(logGeo, [barkMat, cutMat, cutMat], 0, 0.25, 0);
      scene.add(g); g.add(log);
      g.add(mesh(new THREE.BoxGeometry(0.54, 0.055, 0.46), lam(cushionCols[sp.id % cushionCols.length]), 0, 0.512, 0));
      addSegmentCollider(sp.x - Math.cos(yaw) * 0.86, sp.z + Math.sin(yaw) * 0.86, sp.x + Math.cos(yaw) * 0.86, sp.z - Math.sin(yaw) * 0.86, 0.25);
    } else if (sp.kind === 'chair') {
      const isMc = sp.group === 'mc';
      const m = isMc ? (sp.id % 2 ? chairMat : chairMat2) : chairMat;
      g.add(mesh(new THREE.BoxGeometry(0.5, 0.06, 0.46), m, 0, 0.46, 0));
      g.add(mesh(new THREE.BoxGeometry(0.5, 0.5, 0.06), m, 0, 0.72, 0.22));
      for (const [lx, lz] of [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.2], [0.2, 0.2]]) g.add(mesh(new THREE.BoxGeometry(0.05, 0.46, 0.05), legMat, lx, 0.23, lz));
      scene.add(g);
      if (isMc) { g.userData.mc = true; world.mcChairs = world.mcChairs || []; world.mcChairs.push(g); }
      addCircleCollider(sp.x, sp.z, 0.3);
    } else if (sp.kind === 'cushion') {
      const c = mesh(new THREE.CylinderGeometry(0.48, 0.52, 0.16, 10), lam(cushionCols2[sp.id % 4]), 0, 0.08, 0);
      g.add(c);
      scene.add(g);
    } else if (sp.kind === 'hammock') {
      const fabric = lam(0xe9b95e, { side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(2.4, 0.9, 8, 1);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setY(i, pos.getY(i) * (1 - 0.55 * Math.cos((x / 1.2) * Math.PI / 2))); pos.setZ(i, -Math.cos((x / 1.2) * Math.PI / 2) * 0.25); }
      geo.computeVertexNormals();
      const h = new THREE.Mesh(geo, fabric);
      h.position.set(0, 0.75, 0);
      g.add(h);
      for (const px of [-1.25, 1.25]) g.add(mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.3, 5), woodDark, px, 0.65, 0));
      scene.add(g);
      addCircleCollider(sp.x - Math.cos(yaw) * 1.25, sp.z + Math.sin(yaw) * 1.25, 0.2);
      addCircleCollider(sp.x + Math.cos(yaw) * 1.25, sp.z - Math.sin(yaw) * 1.25, 0.2);
    } else if (sp.kind === 'cot' || sp.kind === 'bag') {
      if (sp.kind === 'cot') {
        g.add(mesh(new THREE.BoxGeometry(0.8, 0.1, 1.9), cotMat, 0, 0.36, 0));
        for (const [lx, lz] of [[-0.35, -0.85], [0.35, -0.85], [-0.35, 0.85], [0.35, 0.85]]) g.add(mesh(new THREE.BoxGeometry(0.05, 0.34, 0.05), legMat, lx, 0.17, lz));
        g.add(mesh(new THREE.BoxGeometry(0.5, 0.12, 0.3), lam(0xf4f1ea), 0, 0.46, -0.65));
        const blanket = mesh(new THREE.BoxGeometry(0.78, 0.06, 1.0), lam(bagCols[sp.id % 4]), 0, 0.44, 0.35);
        g.add(blanket);
      } else {
        const bag = mesh(new THREE.BoxGeometry(0.75, 0.12, 1.8), lam(bagCols[sp.id % 4]), 0, 0.08, 0);
        g.add(bag);
        g.add(mesh(new THREE.BoxGeometry(0.75, 0.1, 0.5), lam(0x2b2b3a), 0, 0.11, 0.6));
        g.add(mesh(new THREE.BoxGeometry(0.45, 0.1, 0.28), lam(0xf4f1ea), 0, 0.14, -0.65));
      }
      scene.add(g);
    } else if (sp.kind === 'bench') {
      // Bench belonging to a picnic/camping table (tables are built separately)
    }
  }
  // Picnic + camping tables with benches
  const twood = lam(0x8a5a36), tweed = lam(0x5a3a22);
  for (const t of PICNIC_TABLES) {
    const g = new THREE.Group();
    g.position.set(t.x, 0, t.z);
    g.rotation.y = t.rot;
    g.add(mesh(new THREE.BoxGeometry(1.9, 0.08, 0.9), twood, 0, 0.78, 0));
    for (const sx of [-0.75, 0.75]) g.add(mesh(new THREE.BoxGeometry(0.1, 0.78, 0.8), tweed, sx, 0.39, 0));
    for (const bz of [-0.74, 0.74]) {
      g.add(mesh(new THREE.BoxGeometry(1.8, 0.06, 0.32), twood, 0, 0.46, bz));
      for (const lx of [-0.7, 0.7]) g.add(mesh(new THREE.BoxGeometry(0.07, 0.46, 0.28), tweed, lx, 0.23, bz));
    }
    scene.add(g);
    addCircleCollider(t.x, t.z, 0.55);
    // Plates, cups and a pitcher on top
    const cupMat = lam(0xe8e2d2);
    for (const [cx, cz] of [[-0.5, 0.1], [0.3, -0.2], [0.6, 0.25]]) g.add(mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.12, 7), cupMat, cx, 0.88, cz));
    g.add(mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.3, 8), lam(0xffa94d, { transparent: true, opacity: 0.8 }), -0.1, 0.97, -0.2));
    g.add(mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.025, 12), lam(0xf4f1ea), 0.55, 0.83, -0.15));
  }
  // Deck benches
  for (const bx of [-2.8, 2.8]) {
    const g = new THREE.Group();
    g.position.set(bx, DECK.h, DECK.z + 0.6);
    g.add(mesh(new THREE.BoxGeometry(1.7, 0.07, 0.42), wood, 0, 0.42, 0));
    g.add(mesh(new THREE.BoxGeometry(1.7, 0.4, 0.06), wood, 0, 0.65, 0.2));
    for (const lx of [-0.7, 0.7]) g.add(mesh(new THREE.BoxGeometry(0.08, 0.42, 0.38), woodDark, lx, 0.21, 0));
    scene.add(g);
    addSegmentCollider(bx - 0.85, DECK.z + 0.8, bx + 0.85, DECK.z + 0.8, 0.2);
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

// Enterable tents: side walls + back wall collide, the front stays open.
function makeTent(x, z, rotY, color, roofColor) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  const angle = Math.atan2(2.2, 1.45);
  const slabW = Math.hypot(2.2, 1.45);
  const roofMat = lam(roofColor);
  const clothMat = lam(color);
  const clothDark = lam(new THREE.Color(color).multiplyScalar(0.72).getHex());
  const slabGeo = new THREE.BoxGeometry(slabW, 0.09, 3.15);
  const left = mesh(slabGeo, roofMat, -0.725, 1.15, 0); left.rotation.z = angle; g.add(left);
  const right = mesh(slabGeo, roofMat, 0.725, 1.15, 0); right.rotation.z = -angle; g.add(right);
  g.add(triMesh(-1.565, 1.42, 2.2, clothDark));
  // Front: two cloth halves with a door gap in the middle
  const doorW = 0.55;
  const frontL = triMesh(1.565, 1.42, 2.2, clothMat);
  frontL.scale.x = 0.5;
  frontL.position.x = -0.71 - doorW * 0.25;
  g.add(frontL);
  const frontR = triMesh(1.565, 1.42, 2.2, clothMat);
  frontR.scale.x = 0.5;
  frontR.position.x = 0.71 + doorW * 0.25;
  g.add(frontR);
  const flap = mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.0, 6), clothDark, 0, 1.62, 1.62);
  flap.rotation.z = Math.PI / 2;
  g.add(flap);
  const ridge = mesh(new THREE.CylinderGeometry(0.045, 0.045, 3.35, 6), lam(0x3c2a1e), 0, 2.27, 0);
  ridge.rotation.x = Math.PI / 2;
  g.add(ridge);
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.55, 0.16, 0, 0, 0.34, 0], 3));
  flagGeo.computeVertexNormals();
  const flag = new THREE.Mesh(flagGeo, lam(0xffd166, { side: THREE.DoubleSide }));
  flag.position.set(0, 2.6, 1.6);
  g.add(flag);
  g.add(mesh(new THREE.BoxGeometry(0.85, 0.045, 1.15), lam(0xd8b98a), 0, 0.035, 1.95));
  // Lantern hanging inside
  const lantern = mesh(new THREE.IcosahedronGeometry(0.12, 0), basic(0xffe9a8, { toneMapped: false }), 0, 1.7, -0.2);
  g.add(lantern);
  scene.add(g);
  // Colliders: side slabs and the back wall (in world space)
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const W = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  let p1 = W(-1.45, 1.6), p2 = W(-1.45, -1.6);
  addSegmentCollider(p1[0], p1[1], p2[0], p2[1], 0.12);
  p1 = W(1.45, 1.6); p2 = W(1.45, -1.6);
  addSegmentCollider(p1[0], p1[1], p2[0], p2[1], 0.12);
  p1 = W(-1.45, -1.58); p2 = W(1.45, -1.58);
  addSegmentCollider(p1[0], p1[1], p2[0], p2[1], 0.12);
  world.camOccluders.push(left, right);
  return g;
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
  for (const t of TENTS) makeTent(t.x, t.z, t.rot, t.color, t.roof);

  const postMat = lam(0x3b2a20);
  const goldMat = lam(0xffcf5a);
  for (const px of [-4.3, 4.3]) {
    scene.add(mesh(new THREE.CylinderGeometry(0.085, 0.11, 4.15, 6), postMat, px, 2.075, -7.56));
    const cap = mesh(new THREE.IcosahedronGeometry(0.15, 0), goldMat, px, 4.2, -7.56);
    cap.scale.y = 0.7;
    scene.add(cap);
    addCircleCollider(px, -7.56, 0.22);
  }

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
  const bcols = ['#ffd166', '#ff8a8a', '#7bdff2', '#9ae6a0', '#ffb04a'];
  for (let i = 0; i < 12; i++) {
    ctx.beginPath(); ctx.arc(46 + i * 84.5, 31, 7.5, 0, Math.PI * 2); ctx.fillStyle = bcols[i % bcols.length]; ctx.fill();
    ctx.beginPath(); ctx.arc(46 + i * 84.5, 163, 7.5, 0, Math.PI * 2); ctx.fillStyle = bcols[(i + 2) % bcols.length]; ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 86px "Trebuchet MS", "Segoe UI", sans-serif';
  const grad = ctx.createLinearGradient(0, 44, 0, 128);
  grad.addColorStop(0, '#fff4c2'); grad.addColorStop(0.5, '#ffd166'); grad.addColorStop(1, '#ff9f43');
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
  const banner = mesh(new THREE.PlaneGeometry(7.3, 1.36), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 0, 3.16, -7.52);
  banner.renderOrder = 4;
  world.banner = banner;
  scene.add(banner);
  const ropeMat = new THREE.LineBasicMaterial({ color: 0x1d1714 });
  for (const s of [-1, 1]) {
    const pts = [new THREE.Vector3(s * 3.25, 3.7, -7.52), new THREE.Vector3(s * 3.8, 4.12, -7.55), new THREE.Vector3(s * 4.3, 4.12, -7.56)];
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ropeMat));
  }
}

function stringLights(poleList, strings, bulbSize = 0.1) {
  const poleMat = lam(0x39291f), capMat = lam(0xffcf5a);
  for (const [x, z, topY] of poleList) {
    scene.add(mesh(new THREE.CylinderGeometry(0.075, 0.11, topY, 6), poleMat, x, topY / 2, z));
    const cap = mesh(new THREE.IcosahedronGeometry(0.14, 0), capMat, x, topY + 0.05, z);
    cap.scale.y = 0.75;
    scene.add(cap);
    addCircleCollider(x, z, 0.22);
  }
  const bulbCols = [0xffd166, 0xffb04a, 0xff7a8a, 0x7bdff2, 0x9ae6a0, 0xffe9a8];
  const bulbs = [];
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1a1622, transparent: true, opacity: 0.9 });
  let colorIdx = 0;
  for (const [p0, p1, sag, count] of strings) {
    const wirePts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      wirePts.push(new THREE.Vector3(lerp(p0.x, p1.x, t), lerp(p0.y, p1.y, t) - sag * 4 * t * (1 - t), lerp(p0.z, p1.z, t)));
    }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(wirePts), wireMat));
    for (let i = 1; i <= count; i++) {
      const t = i / (count + 1);
      bulbs.push({ x: lerp(p0.x, p1.x, t), y: lerp(p0.y, p1.y, t) - sag * 4 * t * (1 - t) - 0.075, z: lerp(p0.z, p1.z, t), c: bulbCols[colorIdx++ % bulbCols.length] });
    }
  }
  const inst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(bulbSize, 0), basic(0xffffff, { toneMapped: false }), bulbs.length);
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  bulbs.forEach((b, i) => { m4.makeTranslation(b.x, b.y, b.z); inst.setMatrixAt(i, m4); col.set(b.c); inst.setColorAt(i, col); });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  scene.add(inst);
  world.bulbs = world.bulbs || [];
  world.bulbs.push(inst);
}

function buildStringLights() {
  const A = new THREE.Vector3(-8.6, 3.88, 3.2), B = new THREE.Vector3(8.6, 3.88, 3.2);
  const C = new THREE.Vector3(-8.4, 3.88, -4.7), D = new THREE.Vector3(8.4, 3.88, -4.7);
  const BL = new THREE.Vector3(-4.3, 4.08, -7.56), BR = new THREE.Vector3(4.3, 4.08, -7.56);
  stringLights([[-8.6, 3.2, 3.88], [8.6, 3.2, 3.88], [-8.4, -4.7, 3.88], [8.4, -4.7, 3.88]],
    [[A, B, 0.7, 19], [A, C, 0.5, 14], [B, D, 0.5, 14], [C, BL, 0.32, 10], [D, BR, 0.32, 10], [BL, BR, 0.17, 10]]);
  for (const [x, z] of [[-3.8, 1.4], [3.8, 1.4]]) {
    const l = new THREE.PointLight(0xffb86b, 11, 11, 2);
    l.position.set(x, 3.25, z);
    scene.add(l);
    world.lights.push(l);
  }
}

function addInstances(geo, mat, list) {
  if (!list.length) return null;
  const inst = new THREE.InstancedMesh(geo, mat, list.length);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  list.forEach((o, i) => {
    dummy.position.set(o.x, o.y || 0, o.z);
    dummy.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
    dummy.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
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

// Zones that must stay clear of trees
function inZone(x, z, pad = 0) {
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 2.5 + pad) return true;
  for (const zn of ZONES) if (Math.hypot(x - zn.x, z - zn.z) < zn.r + pad) return true;
  if (Math.abs(x) < 3 && z > 6 && z < 30) return true;
  return false;
}

function buildVegetation() {
  const rng = makeRng(20261231);
  const trunks = [], cones = [], blobs = [], trees = [];
  const leafPal = ['#1f5138', '#256b43', '#2f7a4a', '#3c8c54', '#1c4a3d', '#2a5e56'];
  const coniferPal = ['#184638', '#1f5640', '#266348', '#2d7050', '#1b4f43'];
  const target = isTouchDevice ? 90 : 140;
  let tries = 0;
  while (trees.length < target && tries++ < 6000) {
    const ang = rng() * Math.PI * 2;
    const rad = 15.2 + rng() * 30;
    const x = Math.cos(ang) * rad;
    const z = 4 + Math.sin(ang) * rad;
    if (inZone(x, z, 1.5)) continue;
    if (Math.abs(x) < 6.4 && z < -12.5 && z > -32) continue;
    if (trees.some((t) => Math.hypot(t.x - t.x, t.z - t.z) < 2.6)) continue;
    const type = rng() < 0.5 ? 0 : 1;
    const base = 0.86 + rng() * 0.5;
    const trunkH = (type === 0 ? 2.7 + rng() * 0.8 : 2.9 + rng() * 0.8) * base;
    trees.push({ x, z });
    trunks.push({ x, y: trunkH / 2, z, sx: base * (0.82 + rng() * 0.25), sy: trunkH / 3.6, sz: base * (0.82 + rng() * 0.25), ry: rng() * 6.28, color: varyColor(rng() < 0.5 ? 0x4c3526 : 0x5a3d2a, rng, 0.03, 0.08, 0.05) });
    if (type === 0) {
      for (let l = 0; l < 3; l++) {
        const f = [1.14, 0.9, 0.66][l];
        cones.push({ x, y: trunkH * 0.74 + l * 1.02 * base, z, sx: f * base, sy: base * [1.02, 0.94, 0.86][l], sz: f * base, ry: rng() * 6.28, color: varyColor(coniferPal[Math.floor(rng() * coniferPal.length)], rng, 0.03, 0.1, 0.06) });
      }
    } else {
      const n = 3 + (rng() < 0.4 ? 1 : 0);
      for (let l = 0; l < n; l++) {
        const f = (1.2 - l * 0.13) * base * (0.85 + rng() * 0.3);
        blobs.push({ x: x + (rng() - 0.5) * 1.3 * base, y: trunkH + (0.45 + l * 0.74) * base, z: z + (rng() - 0.5) * 1.3 * base, sx: f, sy: f * (0.82 + rng() * 0.2), sz: f, rx: rng() * 3, ry: rng() * 6.28, rz: rng() * 3, color: varyColor(leafPal[Math.floor(rng() * leafPal.length)], rng, 0.04, 0.1, 0.06) });
      }
    }
    if (Math.hypot(x - BOUNDARY.x, z - BOUNDARY.z) < BOUNDARY.r + 0.7) addCircleCollider(x, z, 0.55);
  }
  addInstances(new THREE.CylinderGeometry(0.26, 0.42, 3.6, 6), lam(0xffffff), trunks);
  addInstances(new THREE.ConeGeometry(1.55, 2.4, 7), lam(0xffffff), cones);
  addInstances(new THREE.IcosahedronGeometry(1, 0), lam(0xffffff), blobs);

  const bushes = [];
  tries = 0;
  while (bushes.length < 70 && tries++ < 1500) {
    const ang = rng() * Math.PI * 2;
    const rad = 10.1 + rng() * 14;
    const x = -0.2 + Math.cos(ang) * rad, z = 4 + Math.sin(ang) * rad;
    if (inZone(x, z, 0.5)) continue;
    const s = 0.45 + rng() * 0.55;
    bushes.push({ x, y: s * 0.55, z, sx: s * (1.0 + rng() * 0.4), sy: s * (0.75 + rng() * 0.3), sz: s * (1.0 + rng() * 0.4), ry: rng() * 6.28, color: varyColor(leafPal[Math.floor(rng() * leafPal.length)], rng, 0.04, 0.1, 0.07) });
  }
  addInstances(new THREE.IcosahedronGeometry(1, 0), lam(0xffffff), bushes);

  const grass = [];
  const grassPal = ['#3e8a4e', '#4a9a56', '#357b46', '#56a95e', '#2f6f41'];
  const grassN = isTouchDevice ? 500 : 1100;
  tries = 0;
  while (grass.length < grassN && tries++ < 6000) {
    const ang = rng() * Math.PI * 2;
    const rad = 8.85 + Math.sqrt(rng()) * 28;
    const x = -0.2 + Math.cos(ang) * rad, z = 4 + Math.sin(ang) * rad;
    if (inZone(x, z)) continue;
    const s = 0.7 + rng() * 0.9;
    grass.push({ x, y: 0.2 * s, z, sx: s * (0.85 + rng() * 0.5), sy: s, sz: s * (0.85 + rng() * 0.5), ry: rng() * 6.28, color: varyColor(grassPal[Math.floor(rng() * grassPal.length)], rng, 0.04, 0.1, 0.07) });
  }
  world.heavy.push(addInstances(new THREE.ConeGeometry(0.075, 0.4, 3), lam(0xffffff), grass));

  const rocks = [];
  tries = 0;
  while (rocks.length < 40 && tries++ < 1200) {
    const ang = rng() * Math.PI * 2;
    const rad = 9.6 + rng() * 20;
    const x = -0.2 + Math.cos(ang) * rad, z = 4 + Math.sin(ang) * rad;
    if (inZone(x, z)) continue;
    const s = 0.2 + rng() * 0.34;
    rocks.push({ x, y: s * 0.55, z, sx: s * (0.9 + rng() * 0.4), sy: s * (0.65 + rng() * 0.3), sz: s * (0.9 + rng() * 0.4), rx: rng() * 3, ry: rng() * 6.28, rz: rng() * 3, color: varyColor(rng() < 0.5 ? 0x777270 : 0x66625f, rng, 0.02, 0.04, 0.07) });
  }
  addInstances(new THREE.DodecahedronGeometry(1, 0), lam(0xffffff), rocks);

  const blossom = [];
  const bcols = [0xff8fb1, 0xffd166, 0x7bdff2, 0xffffff, 0xd8a2ff];
  tries = 0;
  while (blossom.length < 50 && tries++ < 900) {
    const ang = rng() * Math.PI * 2;
    const rad = 9.4 + rng() * 14;
    const x = -0.2 + Math.cos(ang) * rad, z = 4 + Math.sin(ang) * rad;
    if (inZone(x, z)) continue;
    const s = 0.8 + rng() * 0.8;
    blossom.push({ x, y: 0.14, z, sx: s, sy: s * 0.8, sz: s, ry: rng() * 6.28, color: bcols[Math.floor(rng() * blossom.length + 3) % bcols.length] });
  }
  addInstances(new THREE.IcosahedronGeometry(0.1, 0), basic(0xffffff, { toneMapped: false }), blossom);

  // Mountains ringing the valley
  const mts = [], caps = [];
  const mr = makeRng(4242);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + mr() * 0.2;
    const d = 88 + mr() * 40;
    const h = 26 + mr() * 30;
    const r = 16 + mr() * 14;
    const x = Math.cos(a) * d, z = 4 + Math.sin(a) * d;
    mts.push({ x, y: h / 2 - 2, z, sx: r, sy: h / 2, sz: r * (0.8 + mr() * 0.4), ry: mr() * 6, color: varyColor(0x2d2a4a, mr, 0.02, 0.05, 0.08) });
    caps.push({ x, y: h - 2 - h * 0.12, z, sx: r * 0.32, sy: h * 0.14, sz: r * 0.32 * (0.8 + mr() * 0.4), ry: mr() * 6, color: 0xdfe6ff });
  }
  addInstances(new THREE.ConeGeometry(1, 2, 6), lam(0xffffff), mts);
  addInstances(new THREE.ConeGeometry(1, 2, 6), lam(0xffffff), caps);
}

// ---------------------------------------------------------------------------
// Jukebox laptop screen (3D) — the queue lives in 09-jukebox.js
// ---------------------------------------------------------------------------
function drawJukeboxScreen() {
  const c = world.jukeboxCanvas;
  if (!c || !state.jukebox) return;
  const jb = state.jukebox;
  const track = jb.queue[0];
  const key = [jb.serial, track ? track.vid : '', track && track.dur ? Math.floor(jukeboxPosition() / 5) : ''].join('|');
  if (key === jukebox.screenKey) return;
  jukebox.screenKey = key;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#1b1035'); grad.addColorStop(1, '#0c0a1c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  let y = 34;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = '700 26px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#ff8a5c';
  ctx.fillText(jb.playing && track ? '🎵 PARTY JUKEBOX · LIVE' : '🎵 PARTY JUKEBOX', 22, y);
  y += 34;
  if (!track) {
    ctx.font = '500 21px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#9d94c6';
    ctx.fillText('Queue is empty — press E to add music!', 22, y + 8);
    ctx.font = '500 18px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#6d6596';
    ctx.fillText('Paste a YouTube link and party together 🎉', 22, y + 40);
    world.jukeboxTex.needsUpdate = true;
    return;
  }
  const elapsed = jukeboxPosition();
  const total = track.dur || 0;
  ctx.font = '600 15px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#ffd166'; ctx.fillText(jb.playing ? 'NOW PLAYING' : 'PAUSED', 22, y); y += 28;
  ctx.font = '700 24px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#ffffff'; ctx.fillText(fitText(ctx, track.title, W - 44), 22, y); y += 20;
  ctx.font = '500 15px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#b0a7d9'; ctx.fillText('by ' + fitText(ctx, track.by + ' · ' + track.addedBy, W - 44), 22, y); y += 14;
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(22, y, W - 44, 8);
  ctx.fillStyle = '#ff8a5c'; ctx.fillRect(22, y, (W - 44) * (total ? Math.min(1, elapsed / total) : 0), 8); y += 24;
  ctx.font = '600 14px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#8d84b8';
  ctx.fillText(fmtJukeboxTime(elapsed), 22, y);
  ctx.textAlign = 'right'; ctx.fillText(fmtJukeboxTime(total), W - 22, y); ctx.textAlign = 'left'; y += 26;
  if (jb.queue.length > 1) {
    ctx.font = '600 15px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#ffd166'; ctx.fillText('UP NEXT', 22, y); y += 24;
    ctx.font = '500 17px "Segoe UI", Arial, sans-serif';
    for (let i = 1; i <= Math.min(4, jb.queue.length - 1); i++) {
      const it = jb.queue[i];
      ctx.fillStyle = '#7f76ab'; ctx.fillText(i + '.', 22, y);
      ctx.fillStyle = '#e6e0f7'; ctx.fillText(fitText(ctx, it.title, W - 96), 52, y);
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

function buildJukeboxLaptop() {
  const g = new THREE.Group();
  g.position.set(LAPTOP_POS.x, STAGE_POS.h, LAPTOP_POS.z);
  g.rotation.y = LAPTOP_POS.rot;
  const bodyGrey = lam(0x9aa0ad), lidGrey = lam(0x5d626e);
  // DJ table
  const dark = lam(0x1d1f2a);
  g.add(mesh(new THREE.BoxGeometry(1.7, 0.06, 0.7), dark, 0, 0.95, 0));
  for (const [sx, sz] of [[-0.78, -0.28], [0.78, -0.28], [-0.78, 0.28], [0.78, 0.28]]) g.add(mesh(new THREE.BoxGeometry(0.06, 0.95, 0.06), lidGrey, sx, 0.47, sz));
  // DJ lights strip
  g.add(mesh(new THREE.BoxGeometry(1.6, 0.03, 0.05), basic(0xff4fa3, { toneMapped: false }), 0, 0.99, -0.3));
  const laptop = new THREE.Group();
  laptop.position.set(0, 0.98, 0.02);
  g.add(laptop);
  laptop.add(mesh(new THREE.BoxGeometry(0.62, 0.03, 0.42), bodyGrey, 0, 0.015, 0));
  laptop.add(mesh(new THREE.BoxGeometry(0.46, 0.008, 0.26), lam(0x2e3340), 0, 0.033, 0.03));
  laptop.add(mesh(new THREE.BoxGeometry(0.14, 0.008, 0.1), lam(0x39404e), 0, 0.033, -0.14));
  const lid = new THREE.Group();
  lid.position.set(0, 0.03, 0.2);
  lid.rotation.x = Math.PI / 2 - 1.95;
  laptop.add(lid);
  lid.add(mesh(new THREE.BoxGeometry(0.62, 0.02, 0.42), lidGrey, 0, 0.21, 0));
  const c = makeCanvas(512, 341);
  world.jukeboxCanvas = c;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  world.jukeboxTex = tex;
  const screen = mesh(new THREE.PlaneGeometry(0.58, 0.39), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), 0, 0.21, 0.012);
  lid.add(screen);
  // Screen faces +z (toward the dance floor): the laptop's local +z is the front.
  lid.rotation.x = -(Math.PI / 2 - 1.95);
  lid.position.z = -0.2;
  const screenLight = new THREE.PointLight(0x6ea8ff, 1.2, 4, 2);
  screenLight.position.set(0, 0.4, 0.6);
  g.add(screenLight);
  scene.add(g);
  addCircleCollider(LAPTOP_POS.x, LAPTOP_POS.z + 0.1, 0.7);
  world.jukeboxTable = g;
  jukebox.screenKey = '';
  drawJukeboxScreen();
}

function buildExtras() {
  buildJukeboxLaptop();
  const torchMat = lam(0x4b3525);
  for (const [x, z] of [[-5.55, 4.85], [5.55, 4.85], [8.5, 20], [-8.5, 20], [22, -4], [9, -6]]) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.add(mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.15, 6), torchMat, 0, 1.075, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.13, 0.085, 0.2, 6), torchMat, 0, 2.2, 0));
    g.add(mesh(new THREE.ConeGeometry(0.13, 0.42, 5), basic(0xff8a2a, { transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }), 0, 2.52, 0));
    g.add(mesh(new THREE.ConeGeometry(0.07, 0.24, 5), basic(0xffe08a, { transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }), 0, 2.46, 0));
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
    [[[-0.18, 0.11], [0, 0.11], [0.18, 0.11]], [[-0.09, 0.3], [0.09, 0.3]], [[0, 0.49]]].forEach((row, ri) => row.forEach(([ox, oy], i) => {
      const l = mesh(geo, [logMat, cutMat, cutMat][(i + ri) % 3] || logMat, ox, oy, (i % 2 ? 0.05 : -0.05));
      l.rotation.y = (i - 1) * 0.07;
      g.add(l);
    }));
    scene.add(g);
    addCircleCollider(-6.85, -1.6, 0.5);
  }
  // Gifts
  for (const [x, z, size, color, ribbon, baseY = 0] of [[-2.75, -8.35, 0.55, 0xd9485f, 0xffd166], [-1.95, -8.55, 0.4, 0x3b9b9b, 0xffe9a8], [-2.55, -8.3, 0.34, 0x6f5fb5, 0xffd166, 0.55 + 0.07]]) {
    const g = new THREE.Group();
    g.position.set(x, baseY, z);
    g.rotation.y = x * 1.7;
    g.add(mesh(new THREE.BoxGeometry(size, size, size), lam(color), 0, size / 2, 0));
    g.add(mesh(new THREE.BoxGeometry(size * 1.02, size * 1.02, size * 0.14), lam(ribbon), 0, size / 2, 0));
    g.add(mesh(new THREE.BoxGeometry(size * 0.14, size * 1.02, size * 1.02), lam(ribbon), 0, size / 2, 0));
    scene.add(g);
  }
  addCircleCollider(-2.5, -8.4, 0.58);
  // Balloon bunches & party poppers
  for (const b of BALLOON_SPOTS) {
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const bl = mesh(new THREE.IcosahedronGeometry(0.22, 1), lam(BALLOON_COLORS[i % BALLOON_COLORS.length]), Math.cos(a) * 0.22, 1.7 + (i % 2) * 0.25 + Math.sin(a * 3) * 0.1, Math.sin(a) * 0.22);
      bl.scale.y = 1.2;
      g.add(bl);
      const pts = [new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(Math.cos(a) * 0.22, 1.6, Math.sin(a) * 0.22)];
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xeeeeee, transparent: true, opacity: 0.6 })));
    }
    g.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 8), lam(0xffd166), 0, 0.05, 0));
    scene.add(g);
    g.userData.sway = true;
    world.swayers = world.swayers || [];
    world.swayers.push(g);
  }
  for (const p of POPPER_SPOTS) {
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    const cone = mesh(new THREE.ConeGeometry(0.12, 0.5, 8), lam(0xff4fa3), 0, 0.3, 0);
    cone.rotation.z = 0.6;
    g.add(cone);
    g.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), lam(0xffd166), -0.17, 0.52, 0));
    scene.add(g);
  }
  // Fireflies
  const n = 44;
  const pos = new Float32Array(n * 3);
  const seeds = [];
  const rng = makeRng(9911);
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const r = 4 + rng() * 26;
    seeds.push({ x: Math.cos(a) * r, z: 4 + Math.sin(a) * r, y: 0.5 + rng() * 2.6, ax: 0.4 + rng() * 0.9, ay: 0.2 + rng() * 0.45, az: 0.4 + rng() * 0.9, sx: 0.25 + rng() * 0.5, sy: 0.5 + rng() * 0.8, sz: 0.25 + rng() * 0.5, ph: rng() * 6.28 });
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
// Party zones: stage + dance floor, fireworks deck + launchers, entrance gate,
// wishes board, activity post, photo spot, musical-chairs ring, treasure
// chests, race beacons.
// ---------------------------------------------------------------------------
function buildPartyWorld() {
  buildPaths();
  const wood = lam(0x8a5a36), woodDark = lam(0x4a3220), plank = lam(0x6b4a2f);
  // ---- Stage ----
  {
    const g = new THREE.Group();
    g.position.set(STAGE_POS.x, 0, STAGE_POS.z);
    g.add(mesh(new THREE.BoxGeometry(STAGE_POS.w, STAGE_POS.h, STAGE_POS.d), plank, 0, STAGE_POS.h / 2, 0));
    g.add(mesh(new THREE.BoxGeometry(STAGE_POS.w + 0.3, 0.06, STAGE_POS.d + 0.3), wood, 0, STAGE_POS.h, 0));
    // Back wall with the year + countdown board
    g.add(mesh(new THREE.BoxGeometry(STAGE_POS.w, 3.2, 0.2), lam(0x1a1430), 0, 1.6, -STAGE_POS.d / 2));
    const c = makeCanvas(1024, 384);
    world.countdownCanvas = c;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    world.countdownTex = tex;
    g.add(mesh(new THREE.PlaneGeometry(6.6, 2.4), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), 0, 1.75, -STAGE_POS.d / 2 + 0.11));
    // Speakers
    for (const sx of [-2.8, 2.8]) {
      const sp = mesh(new THREE.BoxGeometry(0.9, 1.4, 0.7), lam(0x15161c), sx, STAGE_POS.h + 0.7, -0.6);
      g.add(sp);
      for (const [oy, r] of [[0.3, 0.28], [-0.3, 0.2]]) g.add(mesh(new THREE.CylinderGeometry(r, r, 0.03, 12), lam(0x3a3d44), sx, STAGE_POS.h + 0.7 + oy, -0.24).rotateX(Math.PI / 2));
    }
    // Light beams
    world.beams = [];
    for (const sx of [-3.2, 0, 3.2]) {
      const beam = mesh(new THREE.ConeGeometry(1.6, 9, 10, 1, true), basic(sx === 0 ? 0xff4fa3 : sx < 0 ? 0x74c0fc : 0x63e6a6, { transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }), sx, 5.2, -1.0);
      beam.rotation.x = Math.PI;
      beam.userData.baseX = sx;
      g.add(beam);
      world.beams.push(beam);
    }
    // Bunting flags
    const flagCols = [0xff4fa3, 0xffd166, 0x63e6a6, 0x74c0fc, 0xff8a5c];
    for (let i = 0; i < 9; i++) {
      const f = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.18, 0, 0), new THREE.Vector3(0.18, 0, 0), new THREE.Vector3(0, -0.36, 0)]), lam(flagCols[i % 5], { side: THREE.DoubleSide }));
      f.position.set(-3.2 + i * 0.8, 3.25, -STAGE_POS.d / 2 + 0.15);
      g.add(f);
    }
    scene.add(g);
    addSegmentCollider(STAGE_POS.x - STAGE_POS.w / 2, STAGE_POS.z - STAGE_POS.d / 2 + 0.3, STAGE_POS.x + STAGE_POS.w / 2, STAGE_POS.z - STAGE_POS.d / 2 + 0.3, 0.3);
    addSegmentCollider(STAGE_POS.x - STAGE_POS.w / 2, STAGE_POS.z - STAGE_POS.d / 2 + 0.3, STAGE_POS.x - STAGE_POS.w / 2, STAGE_POS.z + STAGE_POS.d / 2, 0.3);
    addSegmentCollider(STAGE_POS.x + STAGE_POS.w / 2, STAGE_POS.z - STAGE_POS.d / 2 + 0.3, STAGE_POS.x + STAGE_POS.w / 2, STAGE_POS.z + STAGE_POS.d / 2, 0.3);
    addSegmentCollider(STAGE_POS.x - STAGE_POS.w / 2, STAGE_POS.z + STAGE_POS.d / 2, STAGE_POS.x - 1.2, STAGE_POS.z + STAGE_POS.d / 2, 0.3);
    addSegmentCollider(STAGE_POS.x + 1.2, STAGE_POS.z + STAGE_POS.d / 2, STAGE_POS.x + STAGE_POS.w / 2, STAGE_POS.z + STAGE_POS.d / 2, 0.3);
    // Stairs up to the stage at the front centre
    g.add(mesh(new THREE.BoxGeometry(2.0, 0.25, 0.5), plank, 0, 0.125, STAGE_POS.d / 2 + 0.25));
    const sl = new THREE.PointLight(0xff4fa3, 14, 14, 2);
    sl.position.set(STAGE_POS.x, 4, STAGE_POS.z + 2);
    scene.add(sl);
    world.lights.push(sl);
    world.camOccluders.push(g.children[0]);
  }
  // ---- Dance floor: glowing tiles ----
  {
    const tiles = [];
    const cols = [0xff4fa3, 0x74c0fc, 0xffd166, 0x63e6a6, 0xb197fc, 0xff8a5c];
    const n = 6;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      tiles.push({ x: DANCE_FLOOR.x - DANCE_FLOOR.w / 2 + (i + 0.5) * (DANCE_FLOOR.w / n), y: 0.035, z: DANCE_FLOOR.z - DANCE_FLOOR.d / 2 + (j + 0.5) * (DANCE_FLOOR.d / n), sx: DANCE_FLOOR.w / n - 0.08, sy: 0.03, sz: DANCE_FLOOR.d / n - 0.08, color: cols[(i + j) % cols.length] });
    }
    world.floorTiles = addInstances(new THREE.BoxGeometry(1, 1, 1), basic(0xffffff, { toneMapped: false }), tiles);
    world.floorTileData = tiles;
    stringLights([[-19, 4, 4.2], [-9, 4, 4.2], [-19, 10.5, 4.2], [-9, 10.5, 4.2]], [
      [new THREE.Vector3(-19, 4.2, 4), new THREE.Vector3(-9, 4.2, 4), 0.6, 14],
      [new THREE.Vector3(-19, 4.2, 10.5), new THREE.Vector3(-9, 4.2, 10.5), 0.6, 14],
      [new THREE.Vector3(-19, 4.2, 4), new THREE.Vector3(-19, 4.2, 10.5), 0.5, 12],
      [new THREE.Vector3(-9, 4.2, 4), new THREE.Vector3(-9, 4.2, 10.5), 0.5, 12],
    ], 0.13);
    // Zone sign
    addSign(-9, 12.5, 0.6, 'DANCE FLOOR', '💃 press E to dance');
  }
  // ---- Fireworks deck + launchers ----
  {
    const g = new THREE.Group();
    g.position.set(DECK.x, 0, DECK.z);
    for (let i = 0; i < 22; i++) g.add(mesh(new THREE.BoxGeometry(DECK.w / 22 - 0.03, 0.08, DECK.d), i % 2 ? wood : plank, -DECK.w / 2 + (i + 0.5) * (DECK.w / 22), DECK.h, 0));
    for (const [px, pz] of [[-DECK.w / 2 + 0.2, -DECK.d / 2 + 0.2], [DECK.w / 2 - 0.2, -DECK.d / 2 + 0.2], [-DECK.w / 2 + 0.2, DECK.d / 2 - 0.2], [DECK.w / 2 - 0.2, DECK.d / 2 - 0.2], [0, 0]]) g.add(mesh(new THREE.BoxGeometry(0.14, DECK.h + 0.1, 0.14), woodDark, px, (DECK.h + 0.1) / 2, pz));
    // Railing on the lake side
    g.add(mesh(new THREE.BoxGeometry(DECK.w, 0.06, 0.06), wood, 0, DECK.h + 0.95, -DECK.d / 2 + 0.05));
    for (let i = 0; i <= 10; i++) g.add(mesh(new THREE.BoxGeometry(0.06, 0.95, 0.06), woodDark, -DECK.w / 2 + i * (DECK.w / 10), DECK.h + 0.475, -DECK.d / 2 + 0.05));
    scene.add(g);
    addSegmentCollider(DECK.x - DECK.w / 2, DECK.z - DECK.d / 2 + 0.05, DECK.x + DECK.w / 2, DECK.z - DECK.d / 2 + 0.05, 0.12);
    world.deck = g;
    for (const L of LAUNCHERS) {
      const lg = new THREE.Group();
      lg.position.set(L.x, DECK.h, L.z);
      lg.add(mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.7, 10), lam(0x2f3140), 0, 0.35, 0));
      lg.add(mesh(new THREE.TorusGeometry(0.22, 0.04, 6, 12), basic(0xffd166, { toneMapped: false }), 0, 0.7, 0).rotateX(Math.PI / 2));
      lg.add(mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 10), lam(0xff4fa3), 0, 0.025, 0));
      scene.add(lg);
      addCircleCollider(L.x, L.z, 0.3);
      L.group = lg;
    }
    addSign(5.5, -13.5, -0.5, 'FIREWORKS DECK', '🚀 press E at a launcher');
    // Photo spot marker
    const ring = mesh(new THREE.RingGeometry(0.7, 0.85, 24), basic(0xffd166, { toneMapped: false, transparent: true, opacity: 0.7 }), PHOTO_SPOT.x, DECK.h + 0.045, PHOTO_SPOT.z);
    ring.rotation.x = -Math.PI / 2;
    scene.add(ring);
    world.photoRing = ring;
  }
  // ---- Entrance gate ----
  {
    const g = new THREE.Group();
    g.position.set(GATE.x, 0, GATE.z);
    for (const sx of [-3, 3]) { g.add(mesh(new THREE.CylinderGeometry(0.18, 0.24, 4.6, 8), woodDark, sx, 2.3, 0)); addCircleCollider(GATE.x + sx, GATE.z, 0.3); }
    g.add(mesh(new THREE.BoxGeometry(6.6, 0.35, 0.35), woodDark, 0, 4.5, 0));
    const c = makeCanvas(1024, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(22,13,32,0.9)'; ctx.fillRect(0, 0, 1024, 256);
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 10; ctx.strokeRect(14, 14, 996, 228);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '900 110px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffd166'; ctx.fillText('WELCOME TO THE PARTY', 512, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = mesh(new THREE.PlaneGeometry(6.2, 1.55), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide }), 0, 4.1, 0.05);
    g.add(sign);
    // Balloon arch
    for (let i = 0; i <= 14; i++) {
      const a = Math.PI * (i / 14);
      g.add(mesh(new THREE.IcosahedronGeometry(0.24, 1), lam(BALLOON_COLORS[i % BALLOON_COLORS.length]), Math.cos(a) * 3.1, 4.5 + Math.sin(a) * 1.3, 0));
    }
    scene.add(g);
    world.camOccluders.push(g.children[2]);
  }
  // ---- Wishes board ----
  {
    const g = new THREE.Group();
    g.position.set(WISH_BOARD.x, 0, WISH_BOARD.z);
    g.rotation.y = WISH_BOARD.rot;
    for (const sx of [-1.1, 1.1]) g.add(mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), woodDark, sx, 1.1, 0));
    g.add(mesh(new THREE.BoxGeometry(2.4, 1.4, 0.08), plank, 0, 1.45, 0));
    const c = makeCanvas(512, 300);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f1e4c8'; ctx.fillRect(0, 0, 512, 300);
    ctx.fillStyle = '#ffd166'; ctx.font = '900 40px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🌟 NEW YEAR WISHES 🌟', 256, 52);
    ctx.fillStyle = '#c9b993';
    for (let i = 0; i < 6; i++) { ctx.save(); ctx.translate(80 + (i % 3) * 176, 120 + Math.floor(i / 3) * 100); ctx.rotate((i % 2 ? 1 : -1) * 0.08); ctx.fillStyle = ['#fff3c4', '#ffd9e2', '#d6f5ff'][i % 3]; ctx.fillRect(-70, -36, 140, 78); ctx.fillStyle = '#7a6a4a'; ctx.font = '500 16px sans-serif'; ctx.fillText(['peace', 'health', 'fun', 'love', 'luck', 'BBQ'][i], 0, 6); ctx.restore(); }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    g.add(mesh(new THREE.PlaneGeometry(2.2, 1.25), new THREE.MeshBasicMaterial({ map: tex }), 0, 1.45, 0.05));
    scene.add(g);
    addCircleCollider(WISH_BOARD.x, WISH_BOARD.z, 0.5);
  }
  // ---- Activities post ----
  addSign(ACTIVITY_POST.x, ACTIVITY_POST.z, 0.3, 'ACTIVITIES', '🎮 press E · musical chairs · treasure hunt · race');
  // ---- Musical chairs ring marker ----
  scene.add(mesh(new THREE.RingGeometry(MC_RING.r - 2.2, MC_RING.r + 0.6, 28), new THREE.MeshLambertMaterial({ color: 0x4a3a2a, flatShading: true, side: THREE.DoubleSide, transparent: true, opacity: 0.6 }), MC_RING.x, 0.02, MC_RING.z).rotateX(-Math.PI / 2));
  addSign(MC_RING.x, MC_RING.z + MC_RING.r + 1.6, 0, 'GAME GROUND', '🎮 start from the activities board');
  // ---- Treasure chests (hidden until a hunt starts) ----
  world.chests = [];
  const chestMat = lam(0x8a5a2b), goldMat = basic(0xffd166, { toneMapped: false });
  for (let i = 0; i < 8; i++) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(0.6, 0.4, 0.42), chestMat, 0, 0.2, 0));
    g.add(mesh(new THREE.BoxGeometry(0.62, 0.06, 0.44), goldMat, 0, 0.42, 0));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xffe08a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    glow.scale.set(1.8, 1.8, 1);
    glow.position.y = 0.6;
    g.add(glow);
    g.visible = false;
    scene.add(g);
    world.chests.push(g);
  }
  // ---- Race checkpoints: numbered glowing beacons ----
  world.raceCps = [];
  for (let i = 0; i < RACE_CP.length; i++) {
    const c = RACE_CP[i];
    const g = new THREE.Group();
    g.position.set(c.x, 0, c.z);
    const pole = mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6), lam(0xdddddd), 0, 1.6, 0);
    g.add(pole);
    const flag = mesh(new THREE.PlaneGeometry(0.9, 0.6), new THREE.MeshBasicMaterial({ color: i === 0 ? 0xffd166 : i === RACE_CP.length - 1 ? 0xff6b6b : 0x74c0fc, side: THREE.DoubleSide, toneMapped: false }), 0.5, 2.9, 0);
    g.add(flag);
    const halo = mesh(new THREE.RingGeometry(2.4, 3.2, 28), new THREE.MeshBasicMaterial({ color: 0x74c0fc, transparent: true, opacity: 0.35, side: THREE.DoubleSide, toneMapped: false, depthWrite: false }), 0, 0.05, 0);
    halo.rotation.x = -Math.PI / 2;
    g.add(halo);
    g.visible = false;
    scene.add(g);
    world.raceCps.push(g);
  }
  // ---- Chill corner: hammock posts already placed; add a tea table + lanterns ----
  {
    const g = new THREE.Group();
    g.position.set(15.4, 0, 17.5);
    g.add(mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 12), plank, 0, 0.42, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.42, 6), woodDark, 0, 0.21, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.2, 8), lam(0xe8e2d2), 0.2, 0.55, 0.1));
    for (const [lx, lz] of [[12.2, 19.6], [17.8, 20.6], [19.6, 15.2]]) { g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 4), woodDark, lx - 15.4, 1.3, lz - 17.5)); g.add(mesh(new THREE.IcosahedronGeometry(0.16, 0), basic(0xffe9a8, { toneMapped: false }), lx - 15.4, 1.85, lz - 17.5)); }
    scene.add(g);
    addCircleCollider(15.4, 17.5, 0.6);
    addSign(13, 21.5, 0.4, 'CHILL CORNER', '😌 hammocks · cushions · tea');
  }
  // Camping lanterns (point lights on the campsite only on high)
  for (const [x, z] of [[-17, -10], [-20, -16], [-14, -17]]) {
    const l = new THREE.PointLight(0xffb86b, 8, 10, 2);
    l.position.set(x, 1.8, z);
    scene.add(l);
    world.lights.push(l);
    const post = mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 4), lam(0x3a2a20), x, 0.9, z);
    scene.add(post);
    scene.add(mesh(new THREE.IcosahedronGeometry(0.16, 0), basic(0xffe9a8, { toneMapped: false }), x, 1.85, z));
  }
  addSign(9, 8.8, 0.9, 'BBQ AREA', '🍖 grill · serve · share');
  addSign(-7, -6, 0.9, 'CAMPSITE', '🏕️ tents · camp beds · campfire');
  addSign(-6, 22, -0.4, 'PARTY PLAZA', '🔥 campfire · the original grill');
  initFireworkPools();
}

function addSign(x, z, rot, title, sub) {
  const c = makeCanvas(512, 200);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2a1a0c'; ctx.fillRect(0, 0, 512, 200);
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 8; ctx.strokeRect(10, 10, 492, 180);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffe9b0'; ctx.font = '800 44px "Trebuchet MS", sans-serif'; ctx.fillText(title, 256, 78);
  ctx.fillStyle = '#d8c9a8'; ctx.font = '600 24px "Segoe UI", sans-serif'; ctx.fillText(sub, 256, 140);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.6, 5), lam(0x3a2a20), 0, 0.8, 0));
  g.add(mesh(new THREE.PlaneGeometry(1.6, 0.62), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }), 0, 1.5, 0.03));
  scene.add(g);
  addCircleCollider(x, z, 0.15);
  return g;
}

// ---------------------------------------------------------------------------
// Fireworks — pooled particles, rockets with ascent trails, 5 burst types
// ---------------------------------------------------------------------------
const FW_CAP = 150;
function initFireworkPools() {
  for (let i = 0; i < 28; i++) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FW_CAP * 3), 3));
    const mat = new THREE.PointsMaterial({ map: TEX.glow, color: 0xffffff, size: 0.7, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false, toneMapped: false });
    const pts = new THREE.Points(geo, mat);
    pts.visible = false;
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    scene.add(pts);
    fireworks.pool.push({ pts, vel: new Float32Array(FW_CAP * 3), active: false, life: 0, maxLife: 1, gravity: 3, drag: 0.5, baseSize: 0.7, count: 0, type: 0, crackled: false, color: 0 });
  }
  // Confetti pool
  const cgeo = new THREE.BufferGeometry();
  cgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(400 * 3), 3));
  cgeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(400 * 3), 3));
  fireworks.confettiPts = new THREE.Points(cgeo, new THREE.PointsMaterial({ map: TEX.dot, size: 0.16, vertexColors: true, transparent: true, opacity: 1, depthWrite: false, sizeAttenuation: true, toneMapped: false }));
  fireworks.confettiPts.visible = false;
  fireworks.confettiPts.frustumCulled = false;
  scene.add(fireworks.confettiPts);
  fireworks.confettiVel = new Float32Array(400 * 3);
  fireworks.confettiLife = new Float32Array(400);
  fireworks.confettiNext = 0;
  // Rocket sprites
  for (let i = 0; i < 10; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xffe9a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    sp.scale.set(0.5, 0.5, 1);
    sp.visible = false;
    scene.add(sp);
    fireworks.rockets.push({ sp, active: false });
  }
}

function takePool() {
  for (const p of fireworks.pool) if (!p.active) return p;
  return null;
}

function spawnFireworkBurst(x, y, z, color, scale, type) {
  const p = takePool();
  if (!p) return;
  const budget = fireworks.budget;
  const count = Math.max(24, Math.round((type === 2 ? 90 : type === 4 ? 70 : 120) * budget));
  p.count = Math.min(FW_CAP, count);
  p.type = type;
  p.crackled = false;
  const pos = p.pts.geometry.attributes.position.array;
  const vel = p.vel;
  const rv = () => Math.random() * 2 - 1;
  let nx = 0, ny = 0, nz = 0, ux = 0, uy = 0, uz = 0, vx = 0, vy = 0, vz = 0;
  if (type === 1) {
    nx = rv(); ny = rv(); nz = rv();
    let nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    ux = -nz; uy = 0.25; uz = nx;
    let ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    vx = ny * uz - nz * uy; vy = nz * ux - nx * uz; vz = nx * uy - ny * ux;
  }
  for (let i = 0; i < p.count; i++) {
    pos[i * 3] = 0; pos[i * 3 + 1] = 0; pos[i * 3 + 2] = 0;
    if (type === 1) {
      const ang = (i / p.count) * Math.PI * 2 + Math.random() * 0.06;
      const sp = (7.2 + Math.random() * 1.2) * scale;
      const jitter = 0.85 + Math.random() * 0.3;
      vel[i * 3] = (ux * Math.cos(ang) + vx * Math.sin(ang)) * sp * jitter;
      vel[i * 3 + 1] = (uy * Math.cos(ang) + vy * Math.sin(ang)) * sp * jitter;
      vel[i * 3 + 2] = (uz * Math.cos(ang) + vz * Math.sin(ang)) * sp * jitter;
    } else if (type === 3) {
      // Two spiralling arms
      const arm = i % 2;
      const k = Math.floor(i / 2) / Math.max(1, Math.floor(p.count / 2));
      const ang = k * Math.PI * 4 + arm * Math.PI;
      const sp = (3 + 6 * k) * scale;
      vel[i * 3] = Math.cos(ang) * sp; vel[i * 3 + 1] = (k - 0.5) * 9 * scale; vel[i * 3 + 2] = Math.sin(ang) * sp;
    } else {
      const u = Math.random() * 2 - 1;
      const phi = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = (type === 2 ? 4.0 + Math.random() * 3.2 : 6.2 + Math.random() * 4.6) * scale;
      vel[i * 3] = s * Math.cos(phi) * sp;
      vel[i * 3 + 1] = u * sp - (type === 2 ? 1.5 : 0.2);
      vel[i * 3 + 2] = s * Math.sin(phi) * sp;
    }
  }
  p.pts.geometry.setDrawRange(0, p.count);
  p.pts.geometry.attributes.position.needsUpdate = true;
  p.pts.material.color.setHex(color);
  p.pts.material.opacity = 1;
  p.baseSize = (type === 2 ? 0.82 : type === 4 ? 0.6 : 0.7) * scale;
  p.pts.material.size = p.baseSize;
  p.pts.position.set(x, y, z);
  p.pts.visible = true;
  p.active = true;
  p.life = 0;
  p.maxLife = type === 2 ? 3.0 : type === 3 ? 2.2 : 1.75 + Math.random() * 0.55;
  p.gravity = type === 2 ? 1.6 : type === 3 ? 2.4 : 3.4;
  p.drag = type === 2 ? 0.75 : 0.55;
  p.color = color;
}

// Host event → rocket ascent from a launcher, then the burst.
function spawnFireworkRocket(msg) {
  const x = Number(msg.x), y = Number(msg.y), z = Number(msg.z);
  if (![x, y, z].every(Number.isFinite)) return;
  const color = FIREWORKS_COLORS.includes(msg.c) ? msg.c : 0xffd166;
  const scale = clamp(Number(msg.s) || 1, 0.6, 1.7);
  const type = [0, 1, 2, 3, 4].includes(msg.ty) ? msg.ty : 0;
  const delay = clamp(Number(msg.d) || 0, 0, 3000);
  const lx = Number.isFinite(msg.lx) ? msg.lx : x, lz = Number.isFinite(msg.lz) ? msg.lz : z;
  if (delay === 0) { spawnFireworkBurst(x, y, z, color, scale, type); return; }
  const r = fireworks.rockets.find((k) => !k.active) || fireworks.rockets[0];
  r.active = true;
  r.sp.visible = true;
  r.sp.material.opacity = 1;
  r.sp.material.color.setHex(0xffe9a8);
  r.from = { x: lx, y: 1.2, z: lz };
  r.to = { x, y, z };
  r.t = 0;
  r.dur = delay;
  r.color = color; r.scale = scale; r.type = type;
}

function spawnConfetti(x, y, z, n = 60, scale = 1) {
  const F = fireworks;
  const cap = 400;
  const pos = F.confettiPts.geometry.attributes.position.array;
  const col = F.confettiPts.geometry.attributes.color.array;
  const cols = [0xff4fa3, 0xffd166, 0x63e6a6, 0x74c0fc, 0xff8a5c, 0xffffff];
  n = Math.min(n, Math.round(n * (fireworks.budget + 0.3)));
  for (let i = 0; i < n; i++) {
    const k = F.confettiNext = (F.confettiNext + 1) % cap;
    pos[k * 3] = x + (Math.random() - 0.5) * 0.4; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z + (Math.random() - 0.5) * 0.4;
    const a = Math.random() * Math.PI * 2, s = (2 + Math.random() * 4) * scale, up = (3 + Math.random() * 4) * scale;
    F.confettiVel[k * 3] = Math.cos(a) * s; F.confettiVel[k * 3 + 1] = up; F.confettiVel[k * 3 + 2] = Math.sin(a) * s;
    F.confettiLife[k] = 1.6 + Math.random() * 0.8;
    const c = new THREE.Color(cols[i % cols.length]);
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
  }
  F.confettiPts.visible = true;
  F.confettiPts.geometry.attributes.position.needsUpdate = true;
  F.confettiPts.geometry.attributes.color.needsUpdate = true;
}

function spawnBalloonRelease(x, y, z, c) {
  const m = mesh(new THREE.IcosahedronGeometry(0.19, 1), lam(BALLOON_COLORS[c % BALLOON_COLORS.length]));
  m.scale.y = 1.18;
  m.position.set(x, y, z);
  scene.add(m);
  fireworks.balloons.push({ m, life: 0, x, z });
}

function updateFireworks(dt) {
  for (const b of fireworks.pool) {
    if (!b.active) continue;
    b.life += dt;
    const remain = Math.max(0, 1 - b.life / b.maxLife);
    if (remain <= 0) { b.active = false; b.pts.visible = false; continue; }
    // Crackle: secondary mini-bursts mid-life
    if (b.type === 4 && !b.crackled && b.life > 0.45) {
      b.crackled = true;
      for (let i = 0; i < 3; i++) spawnFireworkBurst(b.pts.position.x + rndRange(-3, 3), b.pts.position.y + rndRange(-2, 2), b.pts.position.z + rndRange(-3, 3), pickOne(FIREWORKS_COLORS), 0.45, 0);
    }
    const factor = Math.exp(-b.drag * dt);
    const pos = b.pts.geometry.attributes.position.array;
    const vel = b.vel;
    for (let k = 0; k < b.count * 3; k += 3) {
      vel[k] *= factor;
      vel[k + 1] = vel[k + 1] * factor - b.gravity * dt;
      vel[k + 2] *= factor;
      pos[k] += vel[k] * dt;
      pos[k + 1] += vel[k + 1] * dt;
      pos[k + 2] += vel[k + 2] * dt;
    }
    b.pts.geometry.attributes.position.needsUpdate = true;
    b.pts.material.opacity = Math.pow(remain, 1.25) * (b.type === 4 ? 0.6 + 0.4 * Math.abs(Math.sin(b.life * 40)) : 1);
    b.pts.material.size = b.baseSize * (0.6 + 0.4 * remain);
  }
  for (const r of fireworks.rockets) {
    if (!r.active) continue;
    r.t += dt * 1000;
    const u = Math.min(1, r.t / r.dur);
    const e = 1 - Math.pow(1 - u, 2);
    r.sp.position.set(lerp(r.from.x, r.to.x, e), lerp(r.from.y, r.to.y, e), lerp(r.from.z, r.to.z, e));
    r.sp.material.opacity = 0.95 * (1 - u * 0.3);
    if (u >= 1) {
      r.active = false;
      r.sp.visible = false;
      spawnFireworkBurst(r.to.x, r.to.y, r.to.z, r.color, r.scale, r.type);
    }
  }
  // Confetti
  const F = fireworks;
  if (F.confettiPts && F.confettiPts.visible) {
    const pos = F.confettiPts.geometry.attributes.position.array;
    let any = false;
    for (let k = 0; k < 400; k++) {
      if (F.confettiLife[k] <= 0) continue;
      any = true;
      F.confettiLife[k] -= dt;
      F.confettiVel[k * 3 + 1] -= 6 * dt;
      F.confettiVel[k * 3] *= 0.985; F.confettiVel[k * 3 + 2] *= 0.985;
      pos[k * 3] += F.confettiVel[k * 3] * dt; pos[k * 3 + 1] += F.confettiVel[k * 3 + 1] * dt; pos[k * 3 + 2] += F.confettiVel[k * 3 + 2] * dt;
      if (pos[k * 3 + 1] < 0.05) { pos[k * 3 + 1] = 0.05; F.confettiVel[k * 3 + 1] = 0; }
    }
    F.confettiPts.geometry.attributes.position.needsUpdate = true;
    if (!any) F.confettiPts.visible = false;
  }
  for (let i = fireworks.balloons.length - 1; i >= 0; i--) {
    const b = fireworks.balloons[i];
    b.life += dt;
    b.m.position.y += dt * 1.6;
    b.m.position.x = b.x + Math.sin(b.life * 1.5) * 0.4;
    b.m.position.z = b.z + Math.cos(b.life * 1.1) * 0.3;
    if (b.life > 7) { scene.remove(b.m); b.m.geometry.dispose(); b.m.material.dispose(); fireworks.balloons.splice(i, 1); }
  }
}

// ---------------------------------------------------------------------------
// Activity world props
// ---------------------------------------------------------------------------
function refreshActivityWorld() {
  const a = state.activity;
  // Treasure chests
  if (world.chests) world.chests.forEach((g, i) => {
    const c = a && a.kind === 'treasure' && a.phase === 'running' && a.data.chests && a.data.chests[i];
    g.visible = !!(c && !c.by);
    if (c) g.position.set(c.x, 0, c.z);
  });
  // Race checkpoints
  if (world.raceCps) {
    const me = a && a.players ? a.players[state.myNid] : null;
    const next = me && a.data.cp ? (a.data.cp[state.myNid] || 0) : -1;
    world.raceCps.forEach((g, i) => {
      g.visible = !!(a && a.kind === 'race' && a.phase === 'running');
      if (!g.visible) return;
      const halo = g.children[2];
      halo.material.color.setHex(i === next ? 0xffd166 : i < next ? 0x63e6a6 : 0x74c0fc);
      halo.material.opacity = i === next ? 0.65 : 0.3;
    });
  }
  // Musical chairs: highlight in-play chairs
  if (world.mcChairs) {
    const firstMc = SPOTS.findIndex((s) => s.group === 'mc');
    world.mcChairs.forEach((g, i) => {
      const allowed = a && a.kind === 'musical' && a.phase === 'running' ? i < a.data.allowed : true;
      g.children[0].material = allowed ? g.userData.matA || (g.userData.matA = g.children[0].material) : (g.userData.matOff || (g.userData.matOff = lam(0x3a3a3a)));
    });
    void firstMc;
  }
}
const _raceKind = 'race';

function updateActivityWorld(dt, now) {
  const a = state.activity;
  if (!a) return;
  if (world.chests && a.kind === 'treasure' && a.phase === 'running') {
    world.chests.forEach((g) => { if (g.visible) g.children[1].material.opacity = 0.6 + 0.4 * Math.sin(now * 0.004); });
  }
  if (world.raceCps && a.kind === _raceKind && a.phase === 'running') {
    world.raceCps.forEach((g) => { if (g.visible) g.children[2].rotation.z += dt * 0.4; });
  }
}

// ---------------------------------------------------------------------------
// Per-frame ambience + grill state visuals
// ---------------------------------------------------------------------------
let lastPlateKey = '';
function updateWorld(dt, t) {
  for (const f of world.fires) {
    const flick = 0.86 + 0.09 * Math.sin(t * 9.1) + 0.05 * Math.sin(t * 17.3 + 1.2) + 0.04 * Math.sin(t * 4.3);
    f.light.intensity = 95 * f.scale * flick;
    f.glow.material.opacity = 0.5 + 0.06 * Math.sin(t * 7.7);
    for (const fl of f.flames) {
      const w = Math.sin(t * fl.speed + fl.phase);
      fl.group.scale.set(fl.base * (0.95 + 0.08 * Math.sin(t * 3.1 + fl.phase)), fl.base * (0.86 + 0.24 * w), fl.base * (0.95 + 0.08 * Math.cos(t * 2.8 + fl.phase)));
      fl.outer.rotation.y = t * 1.5 + fl.phase;
      fl.outer.rotation.z = Math.sin(t * 2.3 + fl.phase) * 0.1;
      fl.inner.rotation.y = -t * 2.1 + fl.phase;
      fl.inner.scale.set(0.62 * (1 + 0.12 * Math.sin(t * 7 + fl.phase)), 0.68 * (0.9 + 0.18 * w), 0.62);
      fl.group.position.x = fl.ox + Math.sin(t * 3.3 + fl.phase) * 0.035;
      fl.group.position.z = fl.oz + Math.cos(t * 2.7 + fl.phase) * 0.03;
    }
    const pos = f.embers.geometry.attributes.position.array;
    const col = f.embers.geometry.attributes.color.array;
    const seed = f.embers.userData.seed;
    for (let i = 0; i < seed.length; i++) {
      const s = seed[i];
      const life = (t * s.speed + s.phase) % 1;
      pos[i * 3] = s.x + Math.sin(t * s.freq + s.phase * 12) * s.sway * life;
      pos[i * 3 + 1] = 0.55 + life * 4.7;
      pos[i * 3 + 2] = s.z + Math.cos(t * s.freq * 0.8 + s.phase * 9) * s.sway * life;
      const fade = Math.pow(1 - life, 1.2);
      col[i * 3] = fade; col[i * 3 + 1] = 0.62 * fade * (0.7 + 0.3 * life); col[i * 3 + 2] = 0.18 * fade;
    }
    f.embers.geometry.attributes.position.needsUpdate = true;
    f.embers.geometry.attributes.color.needsUpdate = true;
  }

  // Grills: smoke, coals, food colours (level from the host, advanced locally while lit)
  for (const gw of world.grills) {
    const gs = state.grills[gw.id];
    if (!gs) continue;
    const active = gs.on && gs.slots.some(Boolean);
    const lit = gs.on;
    gw.light.intensity = lit ? 18 + 1.8 * Math.sin(t * 13.0) : 0;
    for (const c of gw.coals) c.material = lit ? gw.coalsMat || (gw.coalsMat = basic(0xff5b1c, { toneMapped: false })) : (gw.coalsOff || (gw.coalsOff = lam(0x2a2a2a)));
    const mat = gw.smoke.material;
    mat.opacity = damp(mat.opacity, active ? 0.26 : 0, 2.6, dt);
    const pos = gw.smoke.geometry.attributes.position.array;
    const seed = gw.smoke.userData.seed;
    for (let i = 0; i < seed.length; i++) {
      const s = seed[i];
      const life = (t * s.speed + s.phase) % 1;
      pos[i * 3] = s.x + Math.sin(t * s.freq + s.phase * 7 + life * 4) * s.sway * life + life * 0.55;
      pos[i * 3 + 1] = 1.12 + life * 2.9;
      pos[i * 3 + 2] = s.z + Math.cos(t * s.freq * 0.6 + s.phase * 5) * s.sway * 0.7 * life + life * 0.25;
    }
    gw.smoke.geometry.attributes.position.needsUpdate = true;
    gw.visuals.forEach((vis, i) => {
      const slot = gs.slots[i];
      if (!slot) {
        vis.items.forEach((fg) => { fg.visible = false; });
        vis.kind = -1; vis.level = -1;
        return;
      }
      if (vis.kind !== slot.k) {
        vis.kind = slot.k;
        vis.items.forEach((fg, k) => { fg.visible = k === slot.k; });
      }
      vis.level = slot.lvl;
      vis.items.forEach((fg) => { if (fg.visible) setFoodLevel(fg, slot.lvl); });
      const pulse = slot.lvl === 2 ? 1 + 0.045 * Math.sin(t * 7 + i * 1.7) : 1;
      vis.group.scale.setScalar(pulse);
    });
  }

  // Target ring on the aimed grill slot
  if (world.slotMarker) {
    const tg = local.target;
    if (tg && tg.slot != null && tg.type === 'grill') {
      const gi = tg.grill != null ? tg.grill : 0;
      const p = slotWorldPos(gi, tg.slot);
      world.slotMarker.position.set(p.x, GRILLS[gi].topY + 0.012, p.z);
      world.slotMarker.visible = true;
      world.slotMarkerMat.color.setHex(tg.blocked ? 0xff6b6b : 0xffe08a);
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
  if (world.bulbs) {
    for (const b of world.bulbs) b.material.color.setScalar(0.85 + 0.15 * Math.sin(t * 2.2));
  }
  if (world.beams) {
    world.beams.forEach((b, i) => { b.rotation.z = Math.sin(t * 0.9 + i * 2.1) * 0.45; b.rotation.x = Math.PI + Math.sin(t * 1.3 + i) * 0.25; });
    const a = state.activity;
    const beat = a && a.kind === 'danceoff' && a.phase === 'running' ? (Math.floor((serverNow() - (a.data.beatStart || 0)) / 600) % 2 === 0) : (Math.floor(t * 2) % 2 === 0);
    for (const b of world.beams) b.material.opacity = beat ? 0.26 : 0.14;
  }
  if (world.floorTiles && world.floorTileData) {
    const a = state.activity;
    const party = state.jukebox && state.jukebox.queue[0] && state.jukebox.playing;
    const step = a && a.kind === 'danceoff' && a.phase === 'running' ? Math.floor((serverNow() - (a.data.beatStart || 0)) / 600) : Math.floor(t * (party ? 2 : 0.8));
    const col = new THREE.Color();
    world.floorTileData.forEach((td, i) => {
      const on = (i + step) % 6 < 2;
      col.setHex(td.color).multiplyScalar(on ? 1 : 0.35);
      world.floorTiles.setColorAt(i, col);
    });
    if (world.floorTiles.instanceColor) world.floorTiles.instanceColor.needsUpdate = true;
  }
  if (world.swayers) for (const g of world.swayers) g.rotation.z = Math.sin(t * 1.1 + g.position.x) * 0.03;
  if (world.photoRing) world.photoRing.material.opacity = 0.5 + 0.3 * Math.sin(t * 3);
  if (world.raceCps && state.activity && state.activity.kind === _raceKind) refreshActivityWorld();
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
  // Countdown board (2 Hz)
  if (world.countdownCanvas && (!world._cdAt || t - world._cdAt > 0.5)) {
    world._cdAt = t;
    const ctx = world.countdownCanvas.getContext('2d');
    ctx.fillStyle = '#0d0a1c'; ctx.fillRect(0, 0, 1024, 384);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const yr = newYearFor(state.targetMidnight);
    ctx.font = '900 150px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#ffd166'; ctx.fillText(String(yr), 512, 120);
    ctx.font = '800 86px "Trebuchet MS", sans-serif';
    ctx.fillStyle = state.showActive ? '#ff8a5c' : '#fff3df';
    ctx.fillText(state.showActive ? 'HAPPY NEW YEAR!' : formatCountdown(state.targetMidnight - serverNow()), 512, 290);
    ctx.font = '700 30px "Segoe UI", sans-serif'; ctx.fillStyle = '#9d94c6';
    ctx.fillText('NEW YEAR COUNTDOWN', 512, 356);
    world.countdownTex.needsUpdate = true;
  }
  // Plates
  const pk = JSON.stringify(state.plates);
  if (pk !== lastPlateKey) { lastPlateKey = pk; updatePlateVisuals(); }

  updateFireworks(dt);
}
