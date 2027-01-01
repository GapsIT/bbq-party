// ---------------------------------------------------------------------------
// Renderer, scene, textures and global world handles
// ---------------------------------------------------------------------------
let renderer, scene, camera, clock;
const world = {
  colliders: [],
  slotVisuals: [],
  slotMarker: null,
  slotMarkerMat: null,
  fireLight: null,
  grillLight: null,
  flames: [],
  embers: null,
  fireSmoke: null,
  grillSmoke: null,
  fireflies: null,
  banner: null,
  lakeMat: null,
  fireGlow: null,
};
const fireworks = { bursts: [] };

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

// Slide the player capsule out of props and keep them inside the jungle clearing.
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
    canvas: UI.canvas, antialias: true, powerPreference: 'high-performance', alpha: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;

  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x2b213f, 24, 82);

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 230);
  camera.rotation.order = 'YXZ';
  camera.position.set(8, 4.2, 10);
  scene.add(camera);

  clock = new THREE.Clock();

  buildSky();
  buildLights();
  buildTerrain();
  buildCampfire();
  buildGrill();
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
  const sky = new THREE.Mesh(new THREE.SphereGeometry(130, 28, 14), skyMat);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  scene.add(sky);

  // Stars
  const rng = makeRng(77123);
  const n = 300;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const az = rng() * Math.PI * 2;
    const el = Math.asin(0.08 + rng() * 0.9);
    const r = 112;
    pos[i * 3] = Math.cos(el) * Math.cos(az) * r;
    pos[i * 3 + 1] = Math.sin(el) * r;
    pos[i * 3 + 2] = Math.cos(el) * Math.sin(az) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    map: TEX.dot, color: 0xfff4dc, size: 0.95, sizeAttenuation: true, transparent: true,
    opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
  }));
  stars.frustumCulled = false;
  stars.renderOrder = -90;
  scene.add(stars);

  // Moon + soft halo
  const moon = mesh(new THREE.IcosahedronGeometry(3.4, 2), basic(0xfff1c9, { fog: false, toneMapped: false }), -30, 37, -68);
  scene.add(moon);
  const haloMat = new THREE.SpriteMaterial({
    map: TEX.glow, color: 0xffdf9e, transparent: true, opacity: 0.42,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.position.copy(moon.position);
  halo.scale.set(19, 19, 1);
  halo.renderOrder = -95;
  scene.add(halo);

  // A few sleepy clouds near the horizon
  const cloudMat = basic(0x3a2f5a, { transparent: true, opacity: 0.55, fog: false, depthWrite: false });
  const clouds = [
    [-38, 23, -62, 13, 2.8, 5], [28, 28, -70, 17, 2.3, 5], [50, 20, -40, 11, 2.2, 4],
    [-52, 24, 12, 14, 2.4, 5],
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

  world.fireLight = new THREE.PointLight(0xff8a3d, 95, 27, 2);
  world.fireLight.position.set(FIRE_POS.x, 1.35, FIRE_POS.z);
  scene.add(world.fireLight);

  world.grillLight = new THREE.PointLight(0xff6a2a, 18, 8, 2);
  world.grillLight.position.set(GRILL_POS.x, 1.35, GRILL_POS.z);
  scene.add(world.grillLight);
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
    // center, edge1, edge0 gives an upward-facing normal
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
  const ground = facetedDisc(44, 38, 0, 1, [0x214a33, 0x27543a, 0x1e4430, 0x2b5c3d, 0x224d35], 0, 0.3);
  scene.add(ground);

  const clearing = facetedDisc(8.7, 20, -0.2, -1.2, [0x7a5b3d, 0x866445, 0x705237, 0x8d6b49, 0x7f6040], 0.014, 0.15);
  scene.add(clearing);

  const fireWorn = facetedDisc(2.55, 12, FIRE_POS.x, FIRE_POS.z, [0x6a543e, 0x765d45, 0x5e4a38, 0x7d644a], 0.02, 0.6);
  scene.add(fireWorn);

  // Small stone pavers leading from the spawn area toward the fire
  const pavers = [
    [0.6, 3.9, 0.38, 0.5], [-0.1, 2.9, 0.33, -0.2], [-0.7, 1.9, 0.36, 0.8], [-1.2, 0.9, 0.32, 0.3],
    [1.3, 3.2, 0.28, 0.2], [1.8, 2.3, 0.3, -0.5],
  ];
  const paverMat = lam(0x8d8a86), paverMat2 = lam(0x7d7a79), paverMat3 = lam(0x9a948c);
  pavers.forEach(([x, z, r, rot], i) => {
    const p = mesh(new THREE.CylinderGeometry(r, r * 1.12, 0.055, 6), [paverMat, paverMat2, paverMat3][i % 3], x, 0.025, z);
    p.rotation.y = rot;
    p.scale.z = 0.72;
    scene.add(p);
  });

  // A quiet lake beyond the party clearing
  const lake = facetedDisc(5.9, 20, 0, -23.5, [0x123c60, 0x17517c, 0x0f3354, 0x1b5884], 0.025, 0.2);
  world.lakeMat = lake.material;
  scene.add(lake);
  const shore = mesh(new THREE.RingGeometry(5.85, 6.9, 22, 1), new THREE.MeshLambertMaterial({ color: 0x4e4a46, flatShading: true, side: THREE.DoubleSide }), 0, 0.02, -23.5);
  shore.rotation.x = -Math.PI / 2;
  scene.add(shore);

  // A couple of low-poly lily pads and shore reeds
  const padMat = lam(0x2f7a4a);
  for (const [x, z, r] of [[-2.2, -22.2, 0.5], [1.6, -24.8, 0.42], [2.6, -21.5, 0.34], [-1.0, -25.4, 0.38]]) {
    const p = mesh(new THREE.CylinderGeometry(r, r, 0.03, 7, 1, false, 0.3, Math.PI * 1.7), padMat, x, 0.07, z);
    p.rotation.y = x * 2.1;
    scene.add(p);
  }
  const reedGeo = new THREE.ConeGeometry(0.06, 1.5, 4);
  const reedMat = lam(0x3f7a4c);
  for (let i = 0; i < 12; i++) {
    const a = 0.35 + i * 0.2;
    const r = 6.45 + (i % 3) * 0.18;
    const reed = mesh(reedGeo, reedMat, Math.cos(a) * r, 0.72, -23.5 + Math.sin(a) * r);
    reed.rotation.z = Math.sin(i * 3.3) * 0.12;
    reed.scale.y = 0.8 + (i % 4) * 0.1;
    scene.add(reed);
  }
}

// ---------------------------------------------------------------------------
// Campfire
// ---------------------------------------------------------------------------
function buildCampfire() {
  const fx = FIRE_POS.x, fz = FIRE_POS.z;
  const g = new THREE.Group();
  g.position.set(fx, 0, fz);
  addCircleCollider(fx, fz, 1.3);

  // Warm glow pool on the ground
  const glowMat = basic(0xff8438, {
    map: TEX.glow, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, toneMapped: false,
  });
  world.fireGlow = mesh(new THREE.PlaneGeometry(11, 11), glowMat, 0, 0.032, 0);
  world.fireGlow.rotation.x = -Math.PI / 2;
  world.fireGlow.renderOrder = 2;
  g.add(world.fireGlow);

  // Ash bed
  const ash = mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.06, 10), lam(0x2b211b), 0, 0.045, 0);
  g.add(ash);
  const emberMat = basic(0xff5d1a, { toneMapped: false, fog: false });
  const embers = mesh(new THREE.CylinderGeometry(0.43, 0.47, 0.035, 9), emberMat, 0, 0.085, 0);
  g.add(embers);

  // Stone ring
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

  // Teepee logs
  const logGeo = new THREE.CylinderGeometry(0.085, 0.105, 1.05, 6);
  const logMat = lam(0x3d2a1e);
  const logMat2 = lam(0x4b3324);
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

  // Flames — additive low-poly cones that breathe and sway
  const outerMat = basic(0xff5a1f, { transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
  const innerMat = basic(0xffc24d, { transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
  const outerGeo = new THREE.ConeGeometry(0.36, 1.25, 5); outerGeo.translate(0, 0.625, 0);
  const innerGeo = new THREE.ConeGeometry(0.21, 0.82, 5); innerGeo.translate(0, 0.41, 0);
  const flameOffsets = [[0, 0, 1], [0.18, 0.05, 0.82], [-0.17, 0.08, 0.9], [0.05, -0.18, 0.75], [-0.07, 0.19, 0.68]];
  flameOffsets.forEach(([ox, oz, sc], i) => {
    const fg = new THREE.Group();
    fg.position.set(ox, 0.18, oz);
    fg.scale.setScalar(sc);
    const outer = new THREE.Mesh(outerGeo, outerMat);
    const inner = new THREE.Mesh(innerGeo, innerMat);
    inner.scale.set(0.62, 0.68, 0.62);
    inner.position.y = 0.06;
    fg.add(outer, inner);
    g.add(fg);
    world.flames.push({ group: fg, outer, inner, phase: i * 1.73, speed: 5.2 + i * 0.83, base: sc, ox, oz });
  });

  // Rising embers
  const emberCount = 30;
  const ePos = new Float32Array(emberCount * 3);
  const eCol = new Float32Array(emberCount * 3);
  const eSeed = [];
  for (let i = 0; i < emberCount; i++) {
    eSeed.push({ phase: Math.random(), speed: 0.11 + Math.random() * 0.12, x: rndRange(-0.2, 0.2), z: rndRange(-0.2, 0.2), sway: rndRange(0.15, 0.5), freq: rndRange(1.5, 3.5), base: rndRange(0.15, 0.3) });
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  emberGeo.setAttribute('color', new THREE.BufferAttribute(eCol, 3));
  world.embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({
    map: TEX.glow, size: 0.17, vertexColors: true, transparent: true, opacity: 0.95,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false, toneMapped: false,
  }));
  world.embers.frustumCulled = false;
  world.embers.userData = { seed: eSeed };
  g.add(world.embers);

  // Fire smoke
  const smokeCount = 18;
  const sPos = new Float32Array(smokeCount * 3);
  const sSeed = [];
  for (let i = 0; i < smokeCount; i++) sSeed.push({ phase: Math.random(), speed: 0.055 + Math.random() * 0.04, x: rndRange(-0.15, 0.15), z: rndRange(-0.15, 0.15), sway: rndRange(0.3, 1.0), freq: rndRange(0.6, 1.6) });
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  world.fireSmoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({
    map: TEX.smoke, color: 0x9a93b3, size: 1.25, transparent: true, opacity: 0.22,
    depthWrite: false, sizeAttenuation: true, fog: false,
  }));
  world.fireSmoke.frustumCulled = false;
  world.fireSmoke.userData = { seed: sSeed };
  g.add(world.fireSmoke);

  scene.add(g);
}

// ---------------------------------------------------------------------------
// BBQ grill, grate, meat slots and prep table
// ---------------------------------------------------------------------------
function slotWorldPos(i) {
  return { x: GRILL_POS.x + SLOT_OFFSETS[i][0], y: GRILL_POS.topY, z: GRILL_POS.z + SLOT_OFFSETS[i][1] };
}

function buildGrill() {
  const gx = GRILL_POS.x, gz = GRILL_POS.z;
  const g = new THREE.Group();
  g.position.set(gx, 0, gz);
  addCircleCollider(gx, gz, 0.62);

  const metal = lam(0x33353d);
  const metalDark = lam(0x24262c);
  const metalLight = lam(0x8e93a0);

  const body = mesh(new THREE.CylinderGeometry(0.52, 0.43, 0.46, 12), metal, 0, 0.72, 0);
  g.add(body);
  const rim = mesh(new THREE.TorusGeometry(0.51, 0.045, 6, 16), metalLight, 0, 0.955, 0);
  rim.rotation.x = Math.PI / 2;
  g.add(rim);
  const inner = mesh(new THREE.CylinderGeometry(0.44, 0.42, 0.03, 12), metalDark, 0, 0.952, 0);
  g.add(inner);
  const coalMat = basic(0xff5b1c, { toneMapped: false });
  const coals = mesh(new THREE.CircleGeometry(0.4, 10), coalMat, 0, 0.972, 0);
  coals.rotation.x = -Math.PI / 2;
  g.add(coals);
  // A few dark charcoal lumps peeking out under the grate
  const lumpGeo = new THREE.DodecahedronGeometry(0.07, 0);
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9;
    g.add(mesh(lumpGeo, metalDark, Math.cos(a) * 0.34, 0.99, Math.sin(a) * 0.34));
  }

  // Legs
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
  // Little wheels on the back legs
  const wheelGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.05, 8);
  for (const a of [Math.PI * 0.75, Math.PI * 1.25]) {
    const w = mesh(wheelGeo, metalDark, Math.cos(a) * 0.5, 0.1, Math.sin(a) * 0.5);
    w.rotation.x = Math.PI / 2; w.rotation.z = -a;
    g.add(w);
  }

  // Grate ring and bars
  const grate = new THREE.Group();
  grate.position.y = GRILL_POS.topY - 0.045;
  const ring = mesh(new THREE.TorusGeometry(0.5, 0.024, 5, 18), metalLight, 0, 0, 0);
  ring.rotation.x = Math.PI / 2;
  grate.add(ring);
  const barGeoX = new THREE.BoxGeometry(1.0, 0.022, 0.024);
  for (let i = -2; i <= 2; i++) grate.add(mesh(barGeoX, metalLight, 0, 0, i * 0.19));
  const barGeoZ = new THREE.BoxGeometry(0.024, 0.022, 0.88);
  for (const x of [-0.23, 0.23]) grate.add(mesh(barGeoZ, metalLight, x, 0.003, 0));
  g.add(grate);

  // Smoke from the grate
  const smokeCount = 22;
  const sPos = new Float32Array(smokeCount * 3);
  const sSeed = [];
  for (let i = 0; i < smokeCount; i++) sSeed.push({ phase: Math.random(), speed: 0.12 + Math.random() * 0.08, x: rndRange(-0.3, 0.3), z: rndRange(-0.25, 0.25), sway: rndRange(0.2, 0.7), freq: rndRange(0.8, 1.9) });
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  world.grillSmoke = new THREE.Points(sGeo, new THREE.PointsMaterial({
    map: TEX.smoke, color: 0xd8d3e2, size: 0.62, transparent: true, opacity: 0.0,
    depthWrite: false, sizeAttenuation: true, fog: false,
  }));
  world.grillSmoke.position.set(gx, 0, gz);
  world.grillSmoke.frustumCulled = false;
  world.grillSmoke.userData = { seed: sSeed };
  scene.add(world.grillSmoke);

  scene.add(g);

  // Slot meat meshes (meat geometry/materials are defined with the character kit)
  for (let i = 0; i < NUM_SLOTS; i++) {
    const p = slotWorldPos(i);
    const sg = new THREE.Group();
    sg.position.set(p.x, p.y, p.z);
    const steak = new THREE.Mesh(MEAT_GEO.steak, MEAT_MATS[0]);
    steak.position.y = 0.052;
    const sausage = new THREE.Mesh(MEAT_GEO.sausage, MEAT_MATS[0]);
    sausage.position.y = 0.078;
    sausage.rotation.y = (i % 2) * 0.5 - 0.25;
    sg.add(steak, sausage);
    steak.visible = false;
    sausage.visible = false;
    scene.add(sg);
    world.slotVisuals.push({ group: sg, steak, sausage, kind: -1, level: -1 });
  }

  // Target ring that follows whatever the local player is looking at
  world.slotMarkerMat = basic(0xffd166, { toneMapped: false, transparent: true, opacity: 0.95 });
  world.slotMarker = mesh(new THREE.TorusGeometry(0.205, 0.022, 6, 20), world.slotMarkerMat, gx, GRILL_POS.topY + 0.012, gz);
  world.slotMarker.rotation.x = Math.PI / 2;
  world.slotMarker.visible = false;
  world.slotMarker.renderOrder = 3;
  scene.add(world.slotMarker);

  // Prep table beside the grill with raw meat waiting to be cooked
  const tx = gx + 1.42, tz = gz - 0.12;
  const table = new THREE.Group();
  table.position.set(tx, 0, tz);
  addCircleCollider(tx, tz, 0.56);
  const wood = lam(0x6b4a2f), woodLight = lam(0x8a6240), woodDark = lam(0x4a3220);
  table.add(mesh(new THREE.BoxGeometry(1.15, 0.08, 0.64), woodLight, 0, 0.84, 0));
  for (const [lx, lz] of [[-0.48, -0.24], [0.48, -0.24], [-0.48, 0.24], [0.48, 0.24]]) {
    table.add(mesh(new THREE.BoxGeometry(0.09, 0.82, 0.09), woodDark, lx, 0.41, lz));
  }
  table.add(mesh(new THREE.BoxGeometry(0.98, 0.055, 0.47), wood, 0, 0.42, 0));
  const board = mesh(new THREE.BoxGeometry(0.62, 0.035, 0.42), lam(0xc79862), -0.18, 0.9, 0.02);
  board.rotation.y = 0.08;
  table.add(board);
  const rawMat = lam(MEAT_COLORS[0]);
  for (const [x, z, ry, kind] of [[-0.31, 0.0, 0.3, 0], [-0.12, 0.08, -0.4, 0], [0.03, -0.05, 0.15, 1]]) {
    const m = kind === 0 ? new THREE.Mesh(MEAT_GEO.steak, rawMat) : new THREE.Mesh(MEAT_GEO.sausage, rawMat);
    m.position.set(x, 0.955, z);
    m.rotation.y = ry;
    m.scale.setScalar(0.85);
    table.add(m);
  }
  // Tongs resting on the board
  const tongMat = lam(0x9aa0ad);
  for (const s of [-1, 1]) {
    const tong = mesh(new THREE.BoxGeometry(0.018, 0.012, 0.3), tongMat, 0.32 + s * 0.035, 0.925, 0.03);
    tong.rotation.y = 0.38;
    table.add(tong);
  }
  // Cooler under the table
  const cooler = mesh(new THREE.BoxGeometry(0.72, 0.36, 0.44), lam(0x2f7f9a), 0.08, 0.2, 0.02);
  table.add(cooler);
  const coolerLid = mesh(new THREE.BoxGeometry(0.74, 0.08, 0.46), lam(0xe8e2d2), 0.08, 0.4, 0.02);
  table.add(coolerLid);
  scene.add(table);
}
