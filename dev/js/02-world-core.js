// ---------------------------------------------------------------------------
// Renderer, scene, textures and global world handles
// ---------------------------------------------------------------------------
let renderer, scene, camera, clock;
const world = {
  colliders: [],
  camOccluders: [],       // meshes the third-person camera pulls in front of
  grills: [],             // per grill: { visuals[], light, smoke, coals, on }
  slotMarker: null,
  slotMarkerMat: null,
  fires: [],              // campfires: { light, glow, flames[], embers, smoke, group }
  fireflies: null,
  banner: null,
  lakeMat: null,
  quality: 'high',
  heavy: [],              // objects hidden on low quality
  lights: [],             // optional point lights (medium/high only)
};
const fireworks = { bursts: [], pool: [], rockets: [], confetti: [], balloons: [], budget: 1 };

// Quality tiers — "auto" picks by device and adapts to measured fps.
function detectQuality() {
  if (!isTouchDevice) return 'high';
  const mem = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  return mem >= 6 && cores >= 8 ? 'medium' : 'low';
}
function effectiveQuality() {
  const q = settings.quality;
  if (q === 'auto') return world.autoQuality || detectQuality();
  return q;
}
function pixelRatioFor() {
  const q = effectiveQuality();
  const dpr = window.devicePixelRatio || 1;
  return q === 'high' ? Math.min(dpr, 1.75) : q === 'medium' ? Math.min(dpr, 1.35) : Math.min(dpr, 1.0);
}
function applyQuality(q) {
  if (!renderer) return;
  world.quality = q === 'auto' ? effectiveQuality() : q;
  renderer.setPixelRatio(pixelRatioFor());
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  for (const o of world.heavy) if (o) o.visible = world.quality !== 'low';
  for (const l of world.lights) if (l) l.visible = world.quality === 'high';
  fireworks.budget = world.quality === 'high' ? 1 : world.quality === 'medium' ? 0.65 : 0.4;
  if (scene && scene.fog) scene.fog.far = world.quality === 'low' ? 95 : 150;
}
function autoQualitySample(fps, now) {
  if (settings.quality !== 'auto') return;
  if (!world.autoQuality) world.autoQuality = detectQuality();
  if (fps < 36) { if (!world.lowSince) world.lowSince = now; } else world.lowSince = 0;
  if (fps > 56) { if (!world.highSince) world.highSince = now; } else world.highSince = 0;
  const order = ['low', 'medium', 'high'];
  const idx = order.indexOf(world.autoQuality);
  if (world.lowSince && now - world.lowSince > 4000 && idx > 0 && now - (world.lastAdapt || 0) > 8000) {
    world.autoQuality = order[idx - 1]; world.lastAdapt = now; world.lowSince = 0; applyQuality('auto');
    netLog('perf', 'quality → ' + world.autoQuality);
  } else if (world.highSince && now - world.highSince > 15000 && idx < 2 && now - (world.lastAdapt || 0) > 20000) {
    world.autoQuality = order[idx + 1]; world.lastAdapt = now; world.highSince = 0; applyQuality('auto');
  }
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeRadialTexture(stops, size = 64) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const gr = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TEX = {
  glow: makeRadialTexture([
    [0, 'rgba(255,255,255,1)'], [0.22, 'rgba(255,255,255,0.9)'],
    [0.55, 'rgba(255,255,255,0.28)'], [1, 'rgba(255,255,255,0)'],
  ]),
  dot: makeRadialTexture([
    [0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.85)'], [1, 'rgba(255,255,255,0)'],
  ], 32),
  smoke: makeRadialTexture([
    [0, 'rgba(255,255,255,0.6)'], [0.45, 'rgba(255,255,255,0.28)'], [1, 'rgba(255,255,255,0)'],
  ], 64),
};

function lam(color, opts = {}) { return new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts }); }
function basic(color, opts = {}) { return new THREE.MeshBasicMaterial({ color, ...opts }); }
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

function addCircleCollider(x, z, r) { world.colliders.push({ type: 0, x, z, r }); }
function addSegmentCollider(ax, az, bx, bz, r) { world.colliders.push({ type: 1, ax, az, bx, bz, r, dx: bx - ax, dz: bz - az, len2: (bx - ax) ** 2 + (bz - az) ** 2 }); }

// Slide the player capsule out of props and keep them inside the party grounds.
function moveWithCollisions(x, z, dx, dz) {
  let nx = x + dx;
  let nz = z + dz;
  for (let pass = 0; pass < 2; pass++) {
    for (const c of world.colliders) {
      let qx, qz, minD;
      if (c.type === 0) {
        qx = c.x; qz = c.z; minD = c.r + PLAYER_RADIUS;
      } else {
        let t = ((nx - c.ax) * c.dx + (nz - c.az) * c.dz) / c.len2;
        t = clamp(t, 0, 1);
        qx = c.ax + c.dx * t; qz = c.az + c.dz * t;
        minD = c.r + PLAYER_RADIUS;
      }
      let vx = nx - qx;
      let vz = nz - qz;
      let d = Math.hypot(vx, vz);
      if (d < minD) {
        if (d < 1e-5) {
          vx = x - qx; vz = z - qz;
          d = Math.hypot(vx, vz) || 1;
          if (vx === 0 && vz === 0) { vx = 1; vz = 0; }
        }
        nx = qx + (vx / d) * minD;
        nz = qz + (vz / d) * minD;
      }
    }
  }
  const bx = nx - BOUNDARY.x;
  const bz = nz - BOUNDARY.z;
  const bd = Math.hypot(bx, bz);
  if (bd > BOUNDARY.r) {
    nx = BOUNDARY.x + (bx / bd) * BOUNDARY.r;
    nz = BOUNDARY.z + (bz / bd) * BOUNDARY.r;
  }
  return [nx, nz];
}

function makeWorld() {
  renderer = new THREE.WebGLRenderer({
    canvas: UI.canvas, antialias: !isTouchDevice, powerPreference: 'high-performance', alpha: false,
  });
  renderer.setPixelRatio(pixelRatioFor());
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;

  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x2b213f, 30, 150);

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 320);
  camera.rotation.order = 'YXZ';
  camera.position.set(8, 4.2, 10);
  scene.add(camera);

  clock = new THREE.Clock();

  buildSky();
  buildLights();
  buildTerrain();
  buildCampfire(FIRE_POS, 1);
  buildCampfire(FIRE2_POS, 0.85);
  for (const gr of GRILLS) buildGrill(gr);
  buildServingTable();
  // Target ring that follows whatever the local player is looking at
  world.slotMarkerMat = basic(0xffd166, { toneMapped: false, transparent: true, opacity: 0.95 });
  world.slotMarker = mesh(new THREE.TorusGeometry(0.22, 0.022, 6, 20), world.slotMarkerMat, 0, 1.08, 0);
  world.slotMarker.rotation.x = Math.PI / 2;
  world.slotMarker.visible = false;
  world.slotMarker.renderOrder = 3;
  scene.add(world.slotMarker);
}

// ---------------------------------------------------------------------------
// Sky
// ---------------------------------------------------------------------------
function buildSky() {
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x040818) },
      mid: { value: new THREE.Color(0x2a1d4c) },
      bottom: { value: new THREE.Color(0x93474d) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bottom;',
      'void main(){',
      '  float h = normalize(vP).y;',
      '  vec3 c = mix(bottom, mid, smoothstep(-0.03, 0.24, h));',
      '  c = mix(c, top, smoothstep(0.2, 0.78, h));',
      '  gl_FragColor = vec4(c, 1.0);',
      '}',
    ].join('\n'),
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 28, 14), skyMat);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  scene.add(sky);

  // Stars
  const rng = makeRng(77123);
  const n = 360;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const az = rng() * Math.PI * 2;
    const el = Math.asin(0.08 + rng() * 0.9);
    const r = 180;
    pos[i * 3] = Math.cos(el) * Math.cos(az) * r;
    pos[i * 3 + 1] = Math.sin(el) * r;
    pos[i * 3 + 2] = Math.cos(el) * Math.sin(az) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    map: TEX.dot, color: 0xfff4dc, size: 1.3, sizeAttenuation: true, transparent: true,
    opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
  }));
  stars.frustumCulled = false;
  stars.renderOrder = -90;
  scene.add(stars);

  // Moon + soft halo
  const moon = mesh(new THREE.IcosahedronGeometry(4.6, 2), basic(0xfff1c9, { fog: false, toneMapped: false }), -46, 52, -96);
  scene.add(moon);
  const haloMat = new THREE.SpriteMaterial({
    map: TEX.glow, color: 0xffdf9e, transparent: true, opacity: 0.42,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.position.copy(moon.position);
  halo.scale.set(26, 26, 1);
  halo.renderOrder = -95;
  scene.add(halo);

  // A few sleepy clouds near the horizon
  const cloudMat = basic(0x3a2f5a, { transparent: true, opacity: 0.55, fog: false, depthWrite: false });
  const clouds = [
    [-52, 30, -86, 17, 3.4, 6.5], [38, 36, -98, 22, 2.8, 6], [68, 26, -56, 14, 2.6, 5],
    [-70, 30, 16, 18, 2.8, 6], [10, 32, 92, 20, 3, 6],
  ];
  for (const [x, y, z, sx, sy, sz] of clouds) {
    const c = mesh(new THREE.IcosahedronGeometry(1, 0), cloudMat, x, y, z);
    c.scale.set(sx, sy, sz);
    c.rotation.set(0.2, x * 0.1, 0.1);
    scene.add(c);
  }
}

// ---------------------------------------------------------------------------
// Lights
// ---------------------------------------------------------------------------
function buildLights() {
  const hemi = new THREE.HemisphereLight(0x9db2ff, 0x4b3a2c, 0.78);
  scene.add(hemi);

  const moonLight = new THREE.DirectionalLight(0xa8bcff, 0.82);
  moonLight.position.set(-14, 24, 12);
  scene.add(moonLight);

  const ambient = new THREE.AmbientLight(0x4b3d68, 0.34);
  scene.add(ambient);
}

// ---------------------------------------------------------------------------
// Terrain
// ---------------------------------------------------------------------------
function facetedDisc(radius, segments, cx, cz, palette, y = 0.01, rot = 0) {
  const positions = [];
  const colors = [];
  const c = new THREE.Color();
  for (let i = 0; i < segments; i++) {
    const a0 = rot + (i / segments) * Math.PI * 2;
    const a1 = rot + ((i + 1) / segments) * Math.PI * 2;
    const r0 = radius * (0.93 + 0.09 * Math.sin(i * 12.9898 + 4.1));
    const r1 = radius * (0.93 + 0.09 * Math.sin((i + 1) * 12.9898 + 4.1));
    const p0 = [cx + Math.cos(a0) * r0, y, cz + Math.sin(a0) * r0];
    const p1 = [cx + Math.cos(a1) * r1, y, cz + Math.sin(a1) * r1];
    c.set(palette[Math.floor((Math.sin(i * 78.233 + rot * 31.7) * 0.5 + 0.5) * palette.length) % palette.length]);
    positions.push(cx, y, cz, p1[0], p1[1], p1[2], p0[0], p0[1], p0[2]);
    for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  return new THREE.Mesh(geo, mat);
}

function buildTerrain() {
  const ground = facetedDisc(70, 46, 0, 4, [0x214a33, 0x27543a, 0x1e4430, 0x2b5c3d, 0x224d35], 0, 0.3);
  ground.position.y = -0.01;
  scene.add(ground);

  const clearing = facetedDisc(8.7, 20, -0.2, -1.2, [0x7a5b3d, 0x866445, 0x705237, 0x8d6b49, 0x7f6040], 0.014, 0.15);
  scene.add(clearing);
  // Zone clearings
  const dirt = [0x6f5338, 0x7a5c3f, 0x66503a, 0x806344];
  for (const [x, z, r] of [[12.5, 3.5, 7.5], [-17, -13, 8.5], [19, -10, 7], [15, 17, 6], [0, 27, 6]]) {
    scene.add(facetedDisc(r, 16, x, z, dirt, 0.012, x));
  }

  const fireWorn = facetedDisc(2.55, 12, FIRE_POS.x, FIRE_POS.z, [0x6a543e, 0x765d45, 0x5e4a38, 0x7d644a], 0.02, 0.6);
  scene.add(fireWorn);
  scene.add(facetedDisc(2.2, 12, FIRE2_POS.x, FIRE2_POS.z, [0x6a543e, 0x765d45, 0x5e4a38, 0x7d644a], 0.02, 0.2));

  // Lake
  const lake = facetedDisc(LAKE.r, 20, LAKE.x, LAKE.z, [0x123c60, 0x17517c, 0x0f3354, 0x1b5884], 0.025, 0.2);
  world.lakeMat = lake.material;
  scene.add(lake);
  const shore = mesh(new THREE.RingGeometry(LAKE.r - 0.05, LAKE.r + 1.0, 22, 1), new THREE.MeshLambertMaterial({ color: 0x4e4a46, flatShading: true, side: THREE.DoubleSide }), LAKE.x, 0.02, LAKE.z);
  shore.rotation.x = -Math.PI / 2;
  scene.add(shore);
  addCircleCollider(LAKE.x, LAKE.z, LAKE.r + 0.1);
  const padMat = lam(0x2f7a4a);
  for (const [x, z, r] of [[-2.2, -22.2, 0.5], [1.6, -24.8, 0.42], [2.6, -21.5, 0.34], [-1.0, -25.4, 0.38]]) {
    const p = mesh(new THREE.CylinderGeometry(r, r, 0.03, 7, 1, false, 0.3, Math.PI * 1.7), padMat, x, 0.07, z);
    p.rotation.y = x * 2.1;
    scene.add(p);
  }
}

// ---------------------------------------------------------------------------
// Paths (paver stones + lantern posts) — built with instancing
// ---------------------------------------------------------------------------
function buildPaths() {
  const pavers = [];
  const lanterns = [];
  const paths = [
    [[0, 8], [0, 27]], [[0, 1], [12, 4]], [[-1, 1], [-12, 6]], [[-3, -2], [-15, -11]], [[0, -3], [0, -14]],
    [[3, 4], [13, 16]], [[4, -1], [15, -8]], [[-6, 0], [-12, 0]],
  ];
  for (const [[ax, az], [bx, bz]] of paths) {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.floor(len / 1.1);
    const rng = makeRng(Math.round(ax * 31 + az * 17 + bx * 7 + bz));
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n);
      pavers.push({ x: lerp(ax, bx, t) + (rng() - 0.5) * 0.3, y: 0.03, z: lerp(az, bz, t) + (rng() - 0.5) * 0.3, sx: 0.3 + rng() * 0.12, sy: 0.05, sz: 0.26 + rng() * 0.1, ry: rng() * 3, color: [0x8d8a86, 0x7d7a79, 0x9a948c][i % 3] });
    }
    const m = Math.floor(len / 7);
    for (let i = 1; i < m; i++) {
      const t = i / m;
      const px = lerp(ax, bx, t), pz = lerp(az, bz, t);
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      lanterns.push({ x: px + nx * 1.0, z: pz + nz * 1.0 });
    }
  }
  addInstances(new THREE.CylinderGeometry(1, 1.1, 1, 6), lam(0xffffff), pavers.map((p) => ({ ...p, sx: p.sx, sz: p.sz })));
  const posts = lanterns.map((l) => ({ x: l.x, y: 0.75, z: l.z, sx: 0.05, sy: 1.5, sz: 0.05, color: 0x3a2a20 }));
  addInstances(new THREE.CylinderGeometry(1, 1, 1, 5), lam(0xffffff), posts);
  const lamps = lanterns.map((l, i) => ({ x: l.x, y: 1.6, z: l.z, sx: 0.14, sy: 0.18, sz: 0.14, color: [0xffd166, 0xffb04a, 0xff7a8a][i % 3] }));
  addInstances(new THREE.IcosahedronGeometry(1, 0), basic(0xffffff, { toneMapped: false }), lamps);
}

// ---------------------------------------------------------------------------
// Campfires (the plaza fire and the campsite fire)
// ---------------------------------------------------------------------------
function buildCampfire(pos, scale) {
  const fx = pos.x, fz = pos.z;
  const g = new THREE.Group();
  g.position.set(fx, 0, fz);
  g.scale.setScalar(scale);
  addCircleCollider(fx, fz, 1.3 * scale);

  const glowMat = basic(0xff8438, {
    map: TEX.glow, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, toneMapped: false,
  });
  const fireGlow = mesh(new THREE.PlaneGeometry(11, 11), glowMat, 0, 0.032, 0);
  fireGlow.rotation.x = -Math.PI / 2;
  fireGlow.renderOrder = 2;
  g.add(fireGlow);

  g.add(mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.06, 10), lam(0x2b211b), 0, 0.045, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.43, 0.47, 0.035, 9), basic(0xff5d1a, { toneMapped: false, fog: false }), 0, 0.085, 0));

  const stoneMats = [lam(0x6f6a68), lam(0x817b76), lam(0x5e5957)];
  const stoneGeo = new THREE.DodecahedronGeometry(0.24, 0);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + 0.2;
    const r = 0.77 + (i % 2) * 0.05;
    const s = mesh(stoneGeo, stoneMats[i % 3], Math.cos(a) * r, 0.14 + (i % 3) * 0.025, Math.sin(a) * r);
    s.scale.set(1.05 + (i % 3) * 0.1, 0.75 + (i % 2) * 0.2, 0.95);
    s.rotation.set(i * 0.9, i * 0.7, i * 0.4);
    g.add(s);
  }

  const logGeo = new THREE.CylinderGeometry(0.085, 0.105, 1.05, 6);
  const logMat = lam(0x3d2a1e), logMat2 = lam(0x4b3324);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.35;
    const base = new THREE.Vector3(Math.cos(a) * 0.43, 0.08, Math.sin(a) * 0.43);
    const top = new THREE.Vector3(-Math.cos(a) * 0.06, 0.88, -Math.sin(a) * 0.06);
    const dir = top.clone().sub(base);
    const len = dir.length();
    const log = mesh(logGeo, k % 2 ? logMat : logMat2, (base.x + top.x) / 2, (base.y + top.y) / 2, (base.z + top.z) / 2);
    log.scale.y = len / 1.05;
    log.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(log);
  }

  const outerMat = basic(0xff5a1f, { transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
  const innerMat = basic(0xffc24d, { transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
  const outerGeo = new THREE.ConeGeometry(0.36, 1.25, 5); outerGeo.translate(0, 0.625, 0);
  const innerGeo = new THREE.ConeGeometry(0.21, 0.82, 5); innerGeo.translate(0, 0.41, 0);
  const flames = [];
  [[0, 0, 1], [0.18, 0.05, 0.82], [-0.17, 0.08, 0.9], [0.05, -0.18, 0.75], [-0.07, 0.19, 0.68]].forEach(([ox, oz, sc], i) => {
    const fg = new THREE.Group();
    fg.position.set(ox, 0.18, oz);
    fg.scale.setScalar(sc);
    const outer = new THREE.Mesh(outerGeo, outerMat);
    const inner = new THREE.Mesh(innerGeo, innerMat);
    inner.scale.set(0.62, 0.68, 0.62);
    inner.position.y = 0.06;
    fg.add(outer, inner);
    g.add(fg);
    flames.push({ group: fg, outer, inner, phase: i * 1.73, speed: 5.2 + i * 0.83, base: sc, ox, oz });
  });

  const emberCount = 24;
  const ePos = new Float32Array(emberCount * 3);
  const eCol = new Float32Array(emberCount * 3);
  const eSeed = [];
  for (let i = 0; i < emberCount; i++) eSeed.push({ phase: Math.random(), speed: 0.11 + Math.random() * 0.12, x: rndRange(-0.2, 0.2), z: rndRange(-0.2, 0.2), sway: rndRange(0.15, 0.5), freq: rndRange(1.5, 3.5) });
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  emberGeo.setAttribute('color', new THREE.BufferAttribute(eCol, 3));
  const embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({
    map: TEX.glow, size: 0.17, vertexColors: true, transparent: true, opacity: 0.95,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false, toneMapped: false,
  }));
  embers.frustumCulled = false;
  embers.userData = { seed: eSeed };
  g.add(embers);

  const light = new THREE.PointLight(0xff8a3d, 95 * scale, 27, 2);
  light.position.set(fx, 1.35, fz);
  scene.add(light);

  scene.add(g);
  world.fires.push({ pos, scale, light, glow: fireGlow, flames, embers });
}

// ---------------------------------------------------------------------------
// Grills, serving table
// ---------------------------------------------------------------------------
function slotWorldPos(gi, i) {
  const gr = GRILLS[gi] || GRILLS[0];
  return { x: gr.x + SLOT_OFFSETS[i][0] * (gr.id === 1 ? 1.5 : 1), y: gr.topY, z: gr.z + SLOT_OFFSETS[i][1] * (gr.id === 1 ? 1.5 : 1) };
}

function buildGrill(gr) {
  const gx = gr.x, gz = gr.z;
  const big = gr.id === 1;
  const g = new THREE.Group();
  g.position.set(gx, 0, gz);
  addCircleCollider(gx, gz, gr.r);

  const metal = lam(0x33353d), metalDark = lam(0x24262c), metalLight = lam(0x8e93a0);
  const coals = basic(0xff5b1c, { toneMapped: false });
  const visuals = [];
  const light = new THREE.PointLight(0xff6a2a, 18, 8, 2);
  light.position.set(gx, 1.35, gz);
  scene.add(light);

  if (!big) {
    g.add(mesh(new THREE.CylinderGeometry(0.52, 0.43, 0.46, 12), metal, 0, 0.72, 0));
    const rim = mesh(new THREE.TorusGeometry(0.51, 0.045, 6, 16), metalLight, 0, 0.955, 0);
    rim.rotation.x = Math.PI / 2;
    g.add(rim);
    g.add(mesh(new THREE.CylinderGeometry(0.44, 0.42, 0.03, 12), metalDark, 0, 0.952, 0));
    const c = mesh(new THREE.CircleGeometry(0.4, 10), coals, 0, 0.972, 0);
    c.rotation.x = -Math.PI / 2;
    g.add(c);
    visuals.push(c);
    const legGeo = new THREE.CylinderGeometry(0.032, 0.038, 0.72, 5);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const top = new THREE.Vector3(Math.cos(a) * 0.36, 0.56, Math.sin(a) * 0.36);
      const bottom = new THREE.Vector3(Math.cos(a) * 0.5, 0.02, Math.sin(a) * 0.5);
      const dir = bottom.clone().sub(top);
      const leg = mesh(legGeo, metalDark, (top.x + bottom.x) / 2, (top.y + bottom.y) / 2, (top.z + bottom.z) / 2);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      g.add(leg);
    }
    const grate = new THREE.Group();
    grate.position.y = gr.topY - 0.045;
    const ring = mesh(new THREE.TorusGeometry(0.5, 0.024, 5, 18), metalLight, 0, 0, 0);
    ring.rotation.x = Math.PI / 2;
    grate.add(ring);
    const barGeoX = new THREE.BoxGeometry(1.0, 0.022, 0.024);
    for (let i = -2; i <= 2; i++) grate.add(mesh(barGeoX, metalLight, 0, 0, i * 0.19));
    g.add(grate);
  } else {
    // Brick BBQ pit with a rectangular grate
    const brick = lam(0x7a3f2e), brick2 = lam(0x8c4a36);
    const body = mesh(new THREE.BoxGeometry(2.2, 0.9, 1.2), brick, 0, 0.45, 0);
    g.add(body);
    for (let i = 0; i < 6; i++) g.add(mesh(new THREE.BoxGeometry(0.36, 0.2, 0.02), brick2, -0.9 + i * 0.36, 0.3 + (i % 2) * 0.25, 0.61));
    g.add(mesh(new THREE.BoxGeometry(2.3, 0.08, 1.3), metalDark, 0, 0.92, 0));
    const c = mesh(new THREE.BoxGeometry(1.7, 0.02, 0.8), coals, 0, 0.93, 0);
    g.add(c);
    visuals.push(c);
    const barGeo = new THREE.BoxGeometry(1.9, 0.022, 0.03);
    for (let i = -3; i <= 3; i++) g.add(mesh(barGeo, metalLight, 0, gr.topY - 0.02, i * 0.12));
    g.add(mesh(new THREE.BoxGeometry(0.05, 0.05, 1.0), metalLight, -0.95, gr.topY - 0.02, 0));
    g.add(mesh(new THREE.BoxGeometry(0.05, 0.05, 1.0), metalLight, 0.95, gr.topY - 0.02, 0));
    // Chimney
    g.add(mesh(new THREE.BoxGeometry(0.5, 1.8, 0.5), brick, -0.8, 1.6, -0.3));
    g.add(mesh(new THREE.BoxGeometry(0.6, 0.1, 0.6), metalDark, -0.8, 2.55, -0.3));
    // Knob plate
    g.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 8), metalLight, 0.6, 0.6, 0.62).rotateX(Math.PI / 2));
  }

  // Smoke from the grate
  const smokeCount = 22;
  const sPos = new Float32Array(smokeCount * 3);
  const sSeed = [];
  for (let i = 0; i < smokeCount; i++) sSeed.push({ phase: Math.random(), speed: 0.12 + Math.random() * 0.08, x: rndRange(-0.3, 0.3) * (big ? 2 : 1), z: rndRange(-0.25, 0.25), sway: rndRange(0.2, 0.7), freq: rndRange(0.8, 1.9) });
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  const smoke = new THREE.Points(sGeo, new THREE.PointsMaterial({
    map: TEX.smoke, color: 0xd8d3e2, size: 0.62, transparent: true, opacity: 0.0,
    depthWrite: false, sizeAttenuation: true, fog: false,
  }));
  smoke.position.set(gx, 0, gz);
  smoke.frustumCulled = false;
  smoke.userData = { seed: sSeed };
  scene.add(smoke);

  scene.add(g);

  // Food meshes per slot
  const slotVisuals = [];
  for (let i = 0; i < NUM_SLOTS; i++) {
    const p = slotWorldPos(gr.id, i);
    const sg = new THREE.Group();
    sg.position.set(p.x, p.y, p.z);
    const items = [];
    for (let k = 0; k < ITEM_NAMES.length; k++) {
      const fg = makeFoodMesh(k);
      fg.position.y = k === 0 ? 0.05 : k === 1 ? 0.07 : 0.05;
      fg.rotation.y = (i % 2) * 0.5 - 0.25 + (k === 3 ? 0.4 : 0);
      fg.visible = false;
      sg.add(fg);
      items.push(fg);
    }
    scene.add(sg);
    slotVisuals.push({ group: sg, items, kind: -1, level: -1 });
  }
  world.grills.push({ id: gr.id, light, smoke, coals: visuals, visuals: slotVisuals });
}

function buildServingTable() {
  const tx = SERVE_TABLE.x, tz = SERVE_TABLE.z;
  const table = new THREE.Group();
  table.position.set(tx, 0, tz);
  table.rotation.y = -0.6;
  addCircleCollider(tx, tz, 1.0);
  const wood = lam(0x8a5a36), woodDark = lam(0x5a3a22), cloth = lam(0xe9e2d2);
  table.add(mesh(new THREE.BoxGeometry(2.0, 0.08, 0.8), wood, 0, 0.86, 0));
  table.add(mesh(new THREE.BoxGeometry(2.04, 0.02, 0.84), cloth, 0, 0.91, 0));
  for (const [lx, lz] of [[-0.85, -0.3], [0.85, -0.3], [-0.85, 0.3], [0.85, 0.3]]) table.add(mesh(new THREE.BoxGeometry(0.09, 0.84, 0.09), woodDark, lx, 0.42, lz));
  // Plates
  world.plates = [];
  const plateMat = lam(0xf4f1ea);
  for (let i = 0; i < NUM_PLATES; i++) {
    const px = -0.66 + i * 0.44;
    const plate = mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.025, 12), plateMat, px, 0.93, 0);
    table.add(plate);
    const food = makeFoodMesh(0);
    food.position.set(px, 1.0, 0);
    food.scale.setScalar(0.9);
    food.visible = false;
    table.add(food);
    world.plates.push({ group: food });
  }
  // Sign
  const c = makeCanvas(256, 96);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2a1a0c'; ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#ffe9b0'; ctx.font = '800 34px "Trebuchet MS", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('SERVING TABLE', 128, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sign = mesh(new THREE.PlaneGeometry(1.1, 0.42), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), 0, 1.45, 0.3);
  table.add(sign);
  table.add(mesh(new THREE.BoxGeometry(0.06, 0.6, 0.06), woodDark, 0, 1.15, 0.33));
  scene.add(table);
}

function updatePlateVisuals() {
  if (!world.plates) return;
  world.plates.forEach((pv, i) => {
    const it = state.plates[i];
    if (!it) { pv.group.visible = false; return; }
    if (pv.group.userData.kind !== it.k) {
      // Rebuild for the right food kind
      const parent = pv.group.parent;
      parent.remove(pv.group);
      pv.group = makeFoodMesh(it.k);
      pv.group.position.set(-0.66 + i * 0.44, 1.0, 0);
      pv.group.scale.setScalar(0.9);
      parent.add(pv.group);
    }
    pv.group.visible = true;
    setFoodLevel(pv.group, it.q);
  });
}
