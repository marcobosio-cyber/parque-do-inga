import * as THREE from './assets/vendor/three.module.min.js';
import { OrbitControls } from './assets/vendor/OrbitControls.js';

const V = '20261221v1';
const canvas = document.getElementById('stage');
const loadingEl = document.getElementById('loading');
const compassNeedle = document.getElementById('compassNeedle');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const DAY_BG = new THREE.Color(0xeae6dc);
const DUSK_BG = new THREE.Color(0x1d1c2b);
scene.background = DAY_BG.clone();
scene.fog = new THREE.FogExp2(0xeae6dc, 0.00018);

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 2, 4600);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.465;
controls.minPolarAngle = 0.08;
controls.minDistance = 45;
controls.maxDistance = 1950;
controls.screenSpacePanning = false;

// Lighting (exact Passo 6c palette)
const hemiLight = new THREE.HemisphereLight(0xdfecff, 0x8a9a6e, 0.98);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff7e6, 2.35);
sunLight.position.set(420, 580, 340);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.left = -680;
sunLight.shadow.camera.right = 680;
sunLight.shadow.camera.top = 720;
sunLight.shadow.camera.bottom = -720;
sunLight.shadow.camera.near = 60;
sunLight.shadow.camera.far = 1900;
sunLight.shadow.bias = -0.00045;
sunLight.shadow.normalBias = 0.08;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0xc0d6f5, 0.48);
fillLight.position.set(-380, 260, -340);
scene.add(fillLight);

const duskLightsGroup = new THREE.Group();
duskLightsGroup.visible = false;
scene.add(duskLightsGroup);

const worldGroup = new THREE.Group();
scene.add(worldGroup);
const objects3DGroup = new THREE.Group();
worldGroup.add(objects3DGroup);

let parkData = null;
let waterMat = null;
let skirtMat = null;
let pedalinhoMeshes = [];
let windowMats = [];
let currentLight = 'day';
let currentMode = '3d';
let flyAnim = null;

// Remember Three.js Z = -parkY (North is -Z, South is +Z)
const VIEWS = {
  geral: { target: [-30, 6, -30],    pos: [-660, 540, 730] },
  lago:  { target: [-42, 1, -52],    pos: [-205, 108, 105] },
  cat:   { target: [-252, 10, 94],   pos: [-420, 105, 240] },
  mata:  { target: [-95, 8, -265],   pos: [175, 190, -35] },
  topo:  { target: [0, 8, 0],        pos: [0, 1520, 95] },
};

function setView(name, instant = false) {
  const v = VIEWS[name] || VIEWS.geral;
  document.querySelectorAll('.views .btn').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  if (instant) {
    camera.position.set(...v.pos);
    controls.target.set(...v.target);
    controls.update();
    flyAnim = null;
    return;
  }
  flyAnim = {
    t: 0, dur: 0.78,
    p0: camera.position.clone(), p1: new THREE.Vector3(...v.pos),
    t0: controls.target.clone(), t1: new THREE.Vector3(...v.target),
  };
}
controls.addEventListener('start', () => { flyAnim = null; });

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function findWaterPolyIndex(x, y, waterPolys) {
  for (let p = 0; p < waterPolys.length; p++) {
    const poly = waterPolys[p];
    if (pointInRing(x, y, poly[0])) {
      let inHole = false;
      for (let h = 1; h < poly.length; h++) {
        if (pointInRing(x, y, poly[h])) { inHole = true; break; }
      }
      if (!inHole) return p;
    }
  }
  return -1;
}

function makeGetZ(data) {
  const N = data.dem_n;
  const hw = data.half_w;
  const hh = data.half_h;
  const grid = data.dem_cm;
  return function getZ(x, y) {
    const u = THREE.MathUtils.clamp((x + hw) / (2 * hw), 0, 1) * (N - 1);
    const v = THREE.MathUtils.clamp((hh - y) / (2 * hh), 0, 1) * (N - 1);
    const c0 = Math.floor(u), c1 = Math.min(N - 1, c0 + 1);
    const r0 = Math.floor(v), r1 = Math.min(N - 1, r0 + 1);
    const fu = u - c0, fv = v - r0;
    const z00 = grid[r0][c0], z10 = grid[r0][c1];
    const z01 = grid[r1][c0], z11 = grid[r1][c1];
    const z0 = z00 + (z10 - z00) * fu;
    const z1 = z01 + (z11 - z01) * fu;
    return (z0 + (z1 - z0) * fv) * 0.01;
  };
}

function loadTex(url, srgb = true, repeat = 1) {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(url, (tex) => {
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      if (repeat !== 1) {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeat, repeat);
      }
      resolve(tex);
    }, undefined, reject);
  });
}

function computeLakeLevels(data, getZ) {
  return data.water.map((poly) => {
    const zs = poly[0].map(pt => getZ(pt[0], pt[1])).sort((a, b) => a - b);
    const p25 = zs[Math.floor(zs.length * 0.25)] || 0;
    return p25 + 0.12;
  });
}

function buildTerrain(data, lakeLevels, orthoTex, bumpTex) {
  const N = data.dem_n;
  const W = data.half_w * 2;
  const H = data.half_h * 2;
  const geo = new THREE.PlaneGeometry(W, H, N - 1, N - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const idx = r * N + c;
      const x = pos.getX(idx);
      const z3 = pos.getZ(idx);
      const yPark = -z3;
      let elev = data.dem_cm[r][c] * 0.01;
      const wIdx = findWaterPolyIndex(x, yPark, data.water);
      if (wIdx >= 0) {
        elev = Math.min(elev, lakeLevels[wIdx] - 0.65);
      }
      pos.setY(idx, elev);
    }
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: orthoTex,
    bumpMap: bumpTex,
    bumpScale: 0.35,
    roughness: 0.90,
    metalness: 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  worldGroup.add(mesh);

  // Clean architectural limestone/earth cutaway skirt
  const baseY = -28;
  const skirtVerts = [];
  const addWall = (indices) => {
    for (let i = 0; i < indices.length - 1; i++) {
      const a = indices[i], b = indices[i + 1];
      const ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a);
      const bx = pos.getX(b), by = pos.getY(b), bz = pos.getZ(b);
      skirtVerts.push(ax, ay, az, bx, by, bz, bx, baseY, bz);
      skirtVerts.push(ax, ay, az, bx, baseY, bz, ax, baseY, az);
    }
  };
  const topEdge = [], botEdge = [], leftEdge = [], rightEdge = [];
  for (let c = 0; c < N; c++) { topEdge.push(c); botEdge.push((N - 1) * N + (N - 1 - c)); }
  for (let r = 0; r < N; r++) { rightEdge.push(r * N + (N - 1)); leftEdge.push((N - 1 - r) * N); }
  addWall(topEdge); addWall(rightEdge); addWall(botEdge); addWall(leftEdge);

  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtVerts, 3));
  skirtGeo.computeVertexNormals();
  skirtMat = new THREE.MeshStandardMaterial({
    color: 0x8f887b, roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide
  });
  worldGroup.add(new THREE.Mesh(skirtGeo, skirtMat));
}

function buildWater(data, lakeLevels) {
  waterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(420, 580, 340).normalize() },
      uDeepCol: { value: new THREE.Color(0x1565a8) },
      uShallowCol: { value: new THREE.Color(0x4fc3f7) },
      uSkyCol: { value: new THREE.Color(0xcfe8ff) },
      uSunCol: { value: new THREE.Color(0xfff8e6) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepCol;
      uniform vec3 uShallowCol;
      uniform vec3 uSkyCol;
      uniform vec3 uSunCol;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz * 0.52;
        float t = uTime * 0.75;
        float w1 = sin(p.x * 0.91 + p.y * 0.41 + t);
        float w2 = sin(-p.x * 0.53 + p.y * 1.27 - t * 1.15) * 0.65;
        float w3 = sin(p.x * 1.63 - p.y * 1.11 + t * 1.45) * 0.42;
        float w4 = cos(p.x * 0.31 + p.y * 0.27 - t * 0.55) * 0.55;
        float ripple = (w1 + w2 + w3 + w4) * 0.026;

        vec3 N = normalize(vec3(
          cos(p.x * 0.91 + p.y * 0.41 + t) * 0.045 - cos(-p.x * 0.53 + p.y * 1.27 - t * 1.15) * 0.035 + cos(p.x * 1.63 - p.y * 1.11 + t * 1.45) * 0.03,
          1.0,
          cos(p.x * 0.91 + p.y * 0.41 + t) * 0.022 + cos(-p.x * 0.53 + p.y * 1.27 - t * 1.15) * 0.055 - cos(p.x * 1.63 - p.y * 1.11 + t * 1.45) * 0.025
        ));
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 96.0) * 0.85;

        vec3 base = mix(uDeepCol, uShallowCol, clamp(0.46 + ripple * 2.8, 0.0, 1.0));
        vec3 col = mix(base, uSkyCol, clamp(fresnel * 0.65, 0.0, 0.62)) + uSunCol * spec;
        gl_FragColor = vec4(col, 0.93);
      }
    `,
  });

  data.water.forEach((poly, idx) => {
    const ext = poly[0];
    if (!ext || ext.length < 3) return;
    const shape = new THREE.Shape();
    ext.forEach((pt, i) => {
      if (i === 0) shape.moveTo(pt[0], pt[1]);
      else shape.lineTo(pt[0], pt[1]);
    });
    for (let h = 1; h < poly.length; h++) {
      const hole = new THREE.Path();
      poly[h].forEach((pt, i) => {
        if (i === 0) hole.moveTo(pt[0], pt[1]);
        else hole.lineTo(pt[0], pt[1]);
      });
      shape.holes.push(hole);
    }
    const geo = new THREE.ShapeGeometry(shape, 4);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.y = lakeLevels[idx];
    mesh.renderOrder = 2;
    worldGroup.add(mesh);
  });
}

function buildBuildings(data, getZ, textures) {
  const wallMat = new THREE.MeshStandardMaterial({
    map: textures.concrete, color: 0xf4efe5, roughness: 0.85, metalness: 0.0,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.roof, color: 0x3b444e, roughness: 0.72, metalness: 0.08,
  });
  const winMat = new THREE.MeshStandardMaterial({
    color: 0x33485c, emissive: 0xffc670, emissiveIntensity: 0.0, roughness: 0.25, metalness: 0.4,
  });
  windowMats.push(winMat);

  for (const b of (data.buildings || [])) {
    const ring = b.ring;
    if (!ring || ring.length < 3) continue;
    const zs = ring.map(p => getZ(p[0], p[1]));
    const baseZ = Math.min(...zs) - 0.6;
    const wallH = (b.wall_h || 3.6) + (Math.max(...zs) - baseZ);

    const shape = new THREE.Shape();
    ring.forEach((pt, i) => {
      if (i === 0) shape.moveTo(pt[0], pt[1]);
      else shape.lineTo(pt[0], pt[1]);
    });
    const wallGeo = new THREE.ExtrudeGeometry(shape, { depth: wallH, bevelEnabled: false });
    wallGeo.rotateX(-Math.PI / 2);
    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.position.y = baseZ;
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    objects3DGroup.add(wallMesh);

    if (b.obb) {
      const { c, ax, L, W } = b.obb;
      const angle = Math.atan2(ax[1], ax[0]);
      const roofH = b.roof_h || 1.8;
      const rGeo = new THREE.ConeGeometry(Math.hypot(L, W) * 0.56, roofH, 4);
      rGeo.rotateY(Math.PI / 4);
      const rMesh = new THREE.Mesh(rGeo, roofMat);
      rMesh.position.set(c[0], baseZ + wallH + roofH * 0.5, -c[1]);
      rMesh.rotation.y = angle;
      rMesh.scale.set(L / Math.hypot(L, W) * 1.48, 1, W / Math.hypot(L, W) * 1.48);
      rMesh.castShadow = true;
      rMesh.receiveShadow = true;
      objects3DGroup.add(rMesh);

      // Subtle architectural window band
      const wGeo = new THREE.BoxGeometry(L * 0.78, 1.1, W + 0.16);
      const wMesh = new THREE.Mesh(wGeo, winMat);
      wMesh.position.set(c[0], baseZ + wallH - 1.4, -c[1]);
      wMesh.rotation.y = angle;
      objects3DGroup.add(wMesh);

      const ptLight = new THREE.PointLight(0xffb860, 22, 48, 1.6);
      ptLight.position.set(c[0], baseZ + wallH + 2.5, -c[1]);
      duskLightsGroup.add(ptLight);
    }
  }
}

function buildLandmarks(data, getZ, lakeLevels, textures) {
  const ex = data.ex || {};
  const lakeY = lakeLevels[0] ?? 0;

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.wood, color: 0xc9a374, roughness: 0.82, metalness: 0.0,
  });
  const pilingMat = new THREE.MeshStandardMaterial({
    color: 0x4b3b2c, roughness: 0.92,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concrete, color: 0xd8d3c8, roughness: 0.88,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.roof, color: 0x3f4750, roughness: 0.74, metalness: 0.08,
  });

  // 1. Verified Piers & Wooden Walkways (Deck dos Pedalinhos)
  for (const p of (ex.piers || [])) {
    const [ax, ay] = p.a, [bx, by] = p.b;
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy);
    const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
    const angle = Math.atan2(dy, dx);
    const shoreZ = Math.max(getZ(ax, ay), getZ(bx, by));
    const deckY = p.id.includes('walkway') ? Math.max(lakeY + 0.85, shoreZ * 0.45 + lakeY + 0.55) : (lakeY + (p.h || 0.55));

    const deckGeo = new THREE.BoxGeometry(len, 0.34, p.w);
    const deckMesh = new THREE.Mesh(deckGeo, woodMat);
    deckMesh.position.set(mx, deckY, -my);
    deckMesh.rotation.y = angle;
    deckMesh.castShadow = true;
    deckMesh.receiveShadow = true;
    objects3DGroup.add(deckMesh);

    // Support pilings along pier
    const nPosts = Math.max(2, Math.floor(len / 7) + 1);
    const postGeo = new THREE.CylinderGeometry(0.16, 0.18, 2.2, 6);
    for (let i = 0; i < nPosts; i++) {
      const f = nPosts > 1 ? i / (nPosts - 1) : 0.5;
      const px = ax + dx * f, py = ay + dy * f;
      const nx = -dy / len * (p.w * 0.42), ny = dx / len * (p.w * 0.42);
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, pilingMat);
        post.position.set(px + nx * s, deckY - 1.0, -(py + ny * s));
        objects3DGroup.add(post);
      }
    }
  }

  // Warm dusk light at the pedalinhos pier
  const pierLight = new THREE.PointLight(0xffbe68, 28, 65, 1.5);
  pierLight.position.set(-28, lakeY + 5.5, -54);
  duskLightsGroup.add(pierLight);

  // 2. Verified Moored Pedalinhos along floating pier
  const boatHullMat = new THREE.MeshStandardMaterial({ color: 0xf6f7f9, roughness: 0.35, metalness: 0.08 });
  const boatTrimMat = new THREE.MeshStandardMaterial({ color: 0x2675b8, roughness: 0.45 });
  const hullGeo = new THREE.BoxGeometry(2.6, 0.55, 1.35);
  const trimGeo = new THREE.BoxGeometry(1.1, 0.48, 1.05);

  (ex.pedalinhos || []).forEach((pt, idx) => {
    const g = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo, boatHullMat);
    hull.castShadow = true;
    g.add(hull);
    const trim = new THREE.Mesh(trimGeo, boatTrimMat);
    trim.position.set(-0.35, 0.42, 0);
    g.add(trim);
    g.position.set(pt[0], lakeY + 0.16, -pt[1]);
    g.rotation.y = 0.21;
    objects3DGroup.add(g);
    pedalinhoMeshes.push({ mesh: g, baseY: lakeY + 0.16, phase: idx * 0.75 });
  });

  // 3. Verified Circular Lakeside Gazebo / Quiosque
  if (ex.gazebo) {
    const [gx, gy] = ex.gazebo.c;
    const gz = getZ(gx, gy);
    const r = ex.gazebo.r;
    const wh = ex.gazebo.wall_h;
    const rh = ex.gazebo.roof_h;

    const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.08, 0.8, 16), concreteMat);
    base.position.set(gx, gz + 0.2, -gy);
    base.receiveShadow = true;
    objects3DGroup.add(base);

    const colGeo = new THREE.CylinderGeometry(0.18, 0.20, wh, 8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const col = new THREE.Mesh(colGeo, woodMat);
      col.position.set(gx + Math.cos(a) * (r * 0.86), gz + 0.5 + wh * 0.5, -(gy + Math.sin(a) * (r * 0.86)));
      col.castShadow = true;
      objects3DGroup.add(col);
    }

    const roof = new THREE.Mesh(new THREE.ConeGeometry(r * 1.18, rh, 16), roofMat);
    roof.position.set(gx, gz + 0.5 + wh + rh * 0.5, -gy);
    roof.castShadow = true;
    roof.receiveShadow = true;
    objects3DGroup.add(roof);

    const gLight = new THREE.PointLight(0xffb860, 26, 55, 1.5);
    gLight.position.set(gx, gz + wh, -gy);
    duskLightsGroup.add(gLight);
  }

  // 4. Verified South Spillway / Intake Tower
  if (ex.intake_tower) {
    const [tx, ty] = ex.intake_tower.c;
    const tw = ex.intake_tower.w, th = ex.intake_tower.h;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(tw, th, tw), concreteMat);
    tower.position.set(tx, lakeY + th * 0.35, -ty);
    tower.castShadow = true;
    objects3DGroup.add(tower);
  }
}

// Passo 6c: canopies re-sampled from the LAB-recoloured orthophoto
const _folHSL = { h: 0, s: 0, l: 0 };
function enrichFoliage(col, i) {
  col.getHSL(_folHSL);
  let h = _folHSL.h * 360;
  if (h < 112) h = h + (108 - h) * 0.55;
  const variant = (i * 0.618034) % 1;
  h += (variant - 0.5) * 16;
  const s = Math.min(0.68, _folHSL.s * 1.08 + 0.03);
  let l = _folHSL.l * 1.12 + 0.05;
  l *= 0.88 + variant * 0.22;
  col.setHSL(((h % 360) + 360) % 360 / 360, s, Math.min(0.54, Math.max(0.19, l)));
}

function buildTrees(data, getZ) {
  const trees = data.trees || [];
  if (!trees.length) return;

  const crownGeo = new THREE.IcosahedronGeometry(1.0, 2);
  const cp = crownGeo.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const vx = cp.getX(i), vy = cp.getY(i), vz = cp.getZ(i);
    const n = 1.0
      + 0.12 * Math.sin(vx * 3.8 + vy * 2.9) * Math.cos(vz * 4.1)
      + 0.06 * Math.cos(vx * 6.5 - vz * 5.2);
    cp.setXYZ(i, vx * n, vy * n * 0.78, vz * n);
  }
  crownGeo.computeVertexNormals();

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1.0, 5);
  trunkGeo.translate(0, 0.5, 0);

  const crownMat = new THREE.MeshStandardMaterial({ roughness: 0.90, metalness: 0.0 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4e3c2c, roughness: 0.92 });

  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, trees.length);
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  crownInst.castShadow = true;
  crownInst.receiveShadow = true;
  trunkInst.castShadow = false;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  for (let i = 0; i < trees.length; i++) {
    const [tx, ty, tr, hexCol] = trees[i];
    const tz = getZ(tx, ty);
    const r = Math.max(3.6, Math.min(9.5, tr * 0.98));
    const trunkH = Math.min(6.2, r * 0.62);
    const rotY = (i * 2.39996) % (Math.PI * 2);

    dummy.position.set(tx, tz - 0.5, -ty);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(Math.min(1.6, r * 0.20), trunkH, Math.min(1.6, r * 0.20));
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, tz + trunkH + r * 0.36, -ty);
    dummy.rotation.set((i % 3 - 1) * 0.12, rotY, ((i + 1) % 3 - 1) * 0.12);
    dummy.scale.set(r, r * (0.78 + (i % 4) * 0.07), r * (0.94 + (i % 3) * 0.04));
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);

    col.setHex(hexCol);
    enrichFoliage(col, i);
    crownInst.setColorAt(i, col);
  }
  crownInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceColor.needsUpdate = true;
  trunkInst.instanceMatrix.needsUpdate = true;

  objects3DGroup.add(trunkInst);
  objects3DGroup.add(crownInst);
}

function setLighting(mode) {
  currentLight = mode;
  const isDusk = mode === 'dusk';
  document.body.classList.toggle('dusk', isDusk);
  document.getElementById('lightDay').classList.toggle('active', !isDusk);
  document.getElementById('lightDusk').classList.toggle('active', isDusk);

  if (!isDusk) {
    scene.background.copy(DAY_BG);
    scene.fog.color.copy(DAY_BG);
    scene.fog.density = 0.00018;
    sunLight.color.setHex(0xfff7e6);
    sunLight.intensity = 2.35;
    sunLight.position.set(420, 580, 340);
    hemiLight.color.setHex(0xdfecff);
    hemiLight.groundColor.setHex(0x8a9a6e);
    hemiLight.intensity = 0.98;
    fillLight.color.setHex(0xc0d6f5);
    fillLight.intensity = 0.48;
    renderer.toneMappingExposure = 1.12;
    if (skirtMat) skirtMat.color.setHex(0x8f887b);
    duskLightsGroup.visible = false;
    windowMats.forEach(m => m.emissiveIntensity = 0.0);
    if (waterMat) {
      waterMat.uniforms.uSunDir.value.set(420, 580, 340).normalize();
      waterMat.uniforms.uSkyCol.value.setHex(0xcfe8ff);
      waterMat.uniforms.uSunCol.value.setHex(0xfff8e6);
      waterMat.uniforms.uDeepCol.value.setHex(0x1565a8);
      waterMat.uniforms.uShallowCol.value.setHex(0x4fc3f7);
    }
  } else {
    scene.background.copy(DUSK_BG);
    scene.fog.color.copy(DUSK_BG);
    scene.fog.density = 0.00028;
    sunLight.color.setHex(0xff8e47);
    sunLight.intensity = 2.45;
    sunLight.position.set(-540, 155, 290);
    hemiLight.color.setHex(0x6a5b8c);
    hemiLight.groundColor.setHex(0x2d2430);
    hemiLight.intensity = 0.76;
    fillLight.color.setHex(0x5a6fa8);
    fillLight.intensity = 0.36;
    renderer.toneMappingExposure = 1.08;
    if (skirtMat) skirtMat.color.setHex(0x302c38);
    duskLightsGroup.visible = true;
    windowMats.forEach(m => m.emissiveIntensity = 1.65);
    if (waterMat) {
      waterMat.uniforms.uSunDir.value.set(-540, 155, 290).normalize();
      waterMat.uniforms.uSkyCol.value.setHex(0x6f8fc4);
      waterMat.uniforms.uSunCol.value.setHex(0xffc070);
      waterMat.uniforms.uDeepCol.value.setHex(0x1a4d80);
      waterMat.uniforms.uShallowCol.value.setHex(0x2f6fae);
    }
  }
}

function setMode(mode) {
  currentMode = mode;
  objects3DGroup.visible = (mode === '3d');
  document.getElementById('mode3D').classList.toggle('active', mode === '3d');
  document.getElementById('modeOrtho').classList.toggle('active', mode === 'ortho');
}

function zoomBy(factor) {
  flyAnim = null;
  const dir = camera.position.clone().sub(controls.target);
  const dist = THREE.MathUtils.clamp(dir.length() * factor, controls.minDistance, controls.maxDistance);
  dir.setLength(dist);
  camera.position.copy(controls.target).add(dir);
  controls.update();
}

document.querySelectorAll('.views .btn').forEach(btn => {
  btn.addEventListener('click', () => setView(btn.dataset.view));
});
document.getElementById('zIn').addEventListener('click', () => zoomBy(0.76));
document.getElementById('zOut').addEventListener('click', () => zoomBy(1.32));
document.getElementById('lightDay').addEventListener('click', () => setLighting('day'));
document.getElementById('lightDusk').addEventListener('click', () => setLighting('dusk'));
document.getElementById('mode3D').addEventListener('click', () => setMode('3d'));
document.getElementById('modeOrtho').addEventListener('click', () => setMode('ortho'));
document.getElementById('compass').addEventListener('click', () => {
  const dist = camera.position.distanceTo(controls.target);
  const polar = controls.getPolarAngle();
  camera.position.set(
    controls.target.x,
    controls.target.y + dist * Math.cos(polar),
    controls.target.z + dist * Math.sin(polar)
  );
  controls.update();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;

  if (flyAnim) {
    flyAnim.t = Math.min(1, flyAnim.t + dt / flyAnim.dur);
    const k = 1 - Math.pow(1 - flyAnim.t, 3);
    camera.position.lerpVectors(flyAnim.p0, flyAnim.p1, k);
    controls.target.lerpVectors(flyAnim.t0, flyAnim.t1, k);
    if (flyAnim.t >= 1) flyAnim = null;
  }

  controls.update();
  const az = controls.getAzimuthalAngle();
  compassNeedle.style.transform = `rotate(${(az * 180 / Math.PI).toFixed(1)}deg)`;

  if (waterMat) waterMat.uniforms.uTime.value = t;

  if (objects3DGroup.visible) {
    for (const pm of pedalinhoMeshes) {
      pm.mesh.position.y = pm.baseY + Math.sin(t * 1.9 + pm.phase) * 0.06;
      pm.mesh.rotation.z = Math.sin(t * 1.5 + pm.phase) * 0.03;
    }
  }

  renderer.render(scene, camera);
}

async function init() {
  const [data, orthoTex, bumpTex, roofTex, woodTex, concreteTex, stoneTex] = await Promise.all([
    fetch(`./assets/park_data.json?v=${V}`).then(r => r.json()),
    loadTex(`./assets/ortofoto_2021.webp?v=${V}`, true, 1),
    loadTex(`./assets/ortofoto_bump.webp?v=${V}`, false, 1),
    loadTex(`./assets/textures/roof_slate.webp?v=${V}`, true, 2),
    loadTex(`./assets/textures/wood.webp?v=${V}`, true, 3),
    loadTex(`./assets/textures/concrete.webp?v=${V}`, true, 3),
    loadTex(`./assets/textures/stone.webp?v=${V}`, true, 2),
  ]);
  parkData = data;
  const getZ = makeGetZ(data);
  const lakeLevels = computeLakeLevels(data, getZ);
  const textures = { roof: roofTex, wood: woodTex, concrete: concreteTex, stone: stoneTex };

  buildTerrain(data, lakeLevels, orthoTex, bumpTex);
  buildWater(data, lakeLevels);
  buildBuildings(data, getZ, textures);
  buildLandmarks(data, getZ, lakeLevels, textures);
  buildTrees(data, getZ);

  setView('geral', true);
  setLighting('day');

  window.PARQUE_APP = {
    ready: true,
    setView: (v) => setView(v, true),
    setLighting,
    setMode,
    zoomBy,
    getState: () => ({
      lighting: currentLight,
      mode: currentMode,
      dist: Math.round(camera.position.distanceTo(controls.target)),
      buildings: data.buildings.length,
      trees: data.trees.length,
      lakeLevels: lakeLevels.map(z => +z.toFixed(2)),
    }),
  };

  animate();
  loadingEl.classList.add('done');
  setTimeout(() => { loadingEl.hidden = true; }, 400);
}

init().catch(err => {
  console.error('Erro ao iniciar Maquete 3D:', err);
  loadingEl.querySelector('.msg').textContent = 'Erro ao carregar o mapa: ' + err.message;
});
