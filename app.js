import * as THREE from './assets/vendor/three.module.min.js';
import { OrbitControls } from './assets/vendor/OrbitControls.js';

const V = '20261221v3';
const canvas = document.getElementById('stage');
const loadingEl = document.getElementById('loading');
const compassNeedle = document.getElementById('compassNeedle');

// ── Renderer ────────────────────────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.10;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const DAY_BG = new THREE.Color(0xe6e2d8);
const DUSK_BG = new THREE.Color(0x1a1d2a);
scene.background = DAY_BG.clone();
scene.fog = new THREE.FogExp2(0xe6e2d8, 0.00028);

const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.6, 3200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minPolarAngle = 0.08;
controls.minDistance = 16;
controls.maxDistance = 1450;
controls.screenSpacePanning = false;

// ── Lighting ────────────────────────────────────────────────────────────────
const hemiLight = new THREE.HemisphereLight(0xe4f0ff, 0x6b7660, 0.90);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff7e8, 2.15);
sunLight.position.set(360, 480, 260);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.left = -560;
sunLight.shadow.camera.right = 560;
sunLight.shadow.camera.top = 680;
sunLight.shadow.camera.bottom = -680;
sunLight.shadow.camera.near = 40;
sunLight.shadow.camera.far = 1600;
sunLight.shadow.bias = -0.0004;
sunLight.shadow.normalBias = 0.05;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0xc2d8f8, 0.46);
fillLight.position.set(-320, 220, -280);
scene.add(fillLight);

const worldGroup = new THREE.Group();
scene.add(worldGroup);
const objects3DGroup = new THREE.Group();
worldGroup.add(objects3DGroup);
const duskLightsGroup = new THREE.Group();
duskLightsGroup.visible = false;
objects3DGroup.add(duskLightsGroup);

// ── Runtime State ───────────────────────────────────────────────────────────
let parkData = null;
let demArray = null;
let waterShaders = [];
let fountainMeshes = [];
let skirtMat = null;
let currentLight = 'day';
let currentMode = '3d';
let flyAnim = null;
let VIEWS = {};

// ── Helpers ─────────────────────────────────────────────────────────────────
function loadTex(url, srgb = true, repX = 1, repY = 1) {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(url, (tex) => {
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      if (repX !== 1 || repY !== 1) {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repX, repY);
      }
      resolve(tex);
    }, undefined, reject);
  });
}

function getY(x, z) {
  const { ground_w, ground_h, cols, rows } = parkData.meta;
  const u = Math.max(0, Math.min(cols - 1.0001, ((x + ground_w * 0.5) / ground_w) * (cols - 1)));
  const v = Math.max(0, Math.min(rows - 1.0001, ((z + ground_h * 0.5) / ground_h) * (rows - 1)));
  const c0 = Math.floor(u), c1 = Math.min(c0 + 1, cols - 1);
  const r0 = Math.floor(v), r1 = Math.min(r0 + 1, rows - 1);
  const fu = u - c0, fv = v - r0;
  const y00 = demArray[r0 * cols + c0];
  const y10 = demArray[r0 * cols + c1];
  const y01 = demArray[r1 * cols + c0];
  const y11 = demArray[r1 * cols + c1];
  const y0 = y00 + (y10 - y00) * fu;
  const y1 = y01 + (y11 - y01) * fu;
  return y0 + (y1 - y0) * fv;
}

function distToPolygonEdge(x, z, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const ax = ring[i][0], az = ring[i][1];
    const bx = ring[i + 1][0], bz = ring[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

// ── Procedural High-Res Textures ────────────────────────────────────────────
function makeWeldedWireFenceTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Dark forest green welded-wire mesh matching Marco's Photo 10 (#1e4d2b)
  ctx.strokeStyle = '#256336';
  // Vertical wires (fine spacing)
  ctx.lineWidth = 4;
  for (let x = 0; x <= 512; x += 16) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
  }
  // Horizontal wires (rectangular grid)
  ctx.lineWidth = 3.5;
  for (let y = 0; y <= 512; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
  }
  // 3 horizontal V-fold reinforcing ribs (signature detail of Gradil Eurograd/Belgo in Photo 10)
  const ribYs = [96, 256, 416];
  for (const ry of ribYs) {
    ctx.fillStyle = '#1d522c';
    ctx.fillRect(0, ry - 9, 512, 18);
    ctx.fillStyle = '#38854d';
    ctx.fillRect(0, ry - 4, 512, 5);
  }
  // Top & bottom horizontal stiffening rails
  ctx.fillStyle = '#163b20';
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 498, 512, 14);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

function makeAsphaltTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#383b3e';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle aggregate grain
  let seed = 1337;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 6500; i++) {
    const x = rnd() * 256, y = rnd() * 256;
    const v = 42 + Math.floor(rnd() * 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

function makeTerracottaPaverTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8b5c47';
  ctx.fillRect(0, 0, 256, 256);
  const bw = 32, bh = 16;
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let row = 0; row < 16; row++) {
    const off = (row % 2) * (bw / 2);
    for (let col = -1; col < 9; col++) {
      const x = col * bw + off;
      const y = row * bh;
      const r = 172 + Math.floor((rnd() - 0.5) * 26);
      const g = 109 + Math.floor((rnd() - 0.5) * 20);
      const b = 82 + Math.floor((rnd() - 0.5) * 18);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

function makePortalSignTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 220;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 1024, 220);
  ctx.font = '800 112px "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('Parque do Ingá', 512, 114);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makePlaqueTexture(title, lines) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 192;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f2f3f0';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 184);
  ctx.fillStyle = '#1f4e2d';
  ctx.fillRect(16, 18, 224, 26);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 36);
  ctx.fillStyle = '#333';
  ctx.font = '12px sans-serif';
  lines.forEach((ln, i) => ctx.fillText(ln, 128, 72 + i * 24));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ── Stage 1: Smooth Real MDT Terrain + Clean 13 cm Orthophoto ───────────────
function buildTerrain(orthoTex, bumpTex) {
  const { ground_w: W, ground_h: H, cols, rows } = parkData.meta;
  const geo = new THREE.PlaneGeometry(W, H, cols - 1, rows - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, demArray[i]);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: orthoTex,
    bumpMap: bumpTex,
    bumpScale: 0.24,
    roughness: 0.90,
    metalness: 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  worldGroup.add(mesh);

  // Clean architectural limestone cutaway skirt (Parque do Japão diorama standard)
  const baseY = -20;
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
  for (let c = 0; c < cols; c++) { topEdge.push(c); botEdge.push((rows - 1) * cols + (cols - 1 - c)); }
  for (let r = 0; r < rows; r++) { rightEdge.push(r * cols + (cols - 1)); leftEdge.push((rows - 1 - r) * cols); }
  addWall(topEdge); addWall(rightEdge); addWall(botEdge); addWall(leftEdge);

  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtVerts, 3));
  skirtGeo.computeVertexNormals();
  skirtMat = new THREE.MeshStandardMaterial({
    color: 0x8f887b, roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide
  });
  worldGroup.add(new THREE.Mesh(skirtGeo, skirtMat));
}

// ── Realistic 3-Octave GLSL Water Shader (ZERO checkerboard!) ───────────────
function createLakeShaderMaterial(deepHex, shallowHex, opacityMax = 0.94) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
      uDeepCol: { value: new THREE.Color(deepHex) },
      uShallowCol: { value: new THREE.Color(shallowHex) },
      uSkyCol: { value: new THREE.Color(0xc8e2f5) },
      uSunCol: { value: new THREE.Color(0xfff5dc) },
      uOpacityMax: { value: opacityMax },
      uCenter: { value: new THREE.Vector2(0, 0) },
      uRadius: { value: 80.0 },
    },
    vertexShader: `
      uniform vec2 uCenter;
      uniform float uRadius;
      varying vec3 vWorldPos;
      varying float vCenterDist;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vCenterDist = length(wp.xz - uCenter) / max(uRadius, 1.0);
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
      uniform float uOpacityMax;
      varying vec3 vWorldPos;
      varying float vCenterDist;

      // Smooth organic hash-free trig waves in 3 rotated octaves (zero grid/checkerboard!)
      float waveH(vec2 p, float t) {
        float w1 = sin(dot(p, vec2(0.31, 0.19)) + t * 0.95);
        float w2 = sin(dot(p, vec2(-0.24, 0.47)) - t * 1.15) * 0.65;
        float w3 = sin(dot(p, vec2(0.73, -0.51)) + t * 1.65) * 0.32;
        return (w1 + w2 + w3) * 0.04;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime * 0.85;
        float e = 0.25;
        float h0 = waveH(p, t);
        float hx = waveH(p + vec2(e, 0.0), t);
        float hz = waveH(p + vec2(0.0, e), t);
        vec3 N = normalize(vec3((h0 - hx) * 1.8, 1.0, (h0 - hz) * 1.8));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NoV = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.06 + 0.52 * pow(1.0 - NoV, 3.2);

        float depthT = clamp(1.0 - vCenterDist * 0.72, 0.0, 1.0);
        vec3 baseCol = mix(uShallowCol, uDeepCol, depthT);

        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 80.0) * 0.62;
        vec3 col = mix(baseCol, uSkyCol, fresnel * 0.55) + uSunCol * spec;

        gl_FragColor = vec4(col, uOpacityMax);
      }
    `,
  });
  waterShaders.push(mat);
  return mat;
}

function buildWaterPolygon(ring, waterY, mat, subdivStep = 3.5) {
  const shape = new THREE.Shape();
  ring.forEach((p, i) => {
    // Shape in (x, -z) so rotateX(-PI/2) maps (x, y, 0) -> (x, 0, -y) = (x, 0, z)
    if (i === 0) shape.moveTo(p[0], -p[1]);
    else shape.lineTo(p[0], -p[1]);
  });
  const geo = new THREE.ShapeGeometry(shape, 18);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, waterY);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  mat.uniforms.uCenter.value.set((minX + maxX) * 0.5, (minZ + maxZ) * 0.5);
  mat.uniforms.uRadius.value = Math.hypot(maxX - minX, maxZ - minZ) * 0.45;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  objects3DGroup.add(mesh);
  return mesh;
}

// ── Stage 3.1: Portal Arquitetônico de Entrada (Photos 7 & 8) ───────────────
function buildPortal(wireTex, paverTex) {
  const { x, z, yaw } = parkData.landmarks.portal;
  const y0 = getY(x, z);
  const g = new THREE.Group();
  g.position.set(x, y0, z);
  // Local +Z faces West (Av. São Paulo), +X = South (right side = guardhouse), -X = North (left = green gate)
  g.rotation.y = -Math.PI / 2 + (yaw || 0);

  // Terracotta interlocking paver entrance plaza
  const pTex = paverTex.clone();
  pTex.needsUpdate = true;
  pTex.repeat.set(9, 8);
  const plaza = new THREE.Mesh(
    new THREE.PlaneGeometry(18.5, 16.0),
    new THREE.MeshStandardMaterial({
      map: pTex, roughness: 0.86,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    })
  );
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(0, 0.14, 0.5);
  plaza.receiveShadow = true;
  g.add(plaza);

  // Materials matching Photos 7 & 8
  const glulamMat = new THREE.MeshStandardMaterial({ color: 0xc88438, roughness: 0.58, metalness: 0.04 });
  const concMat = new THREE.MeshStandardMaterial({ color: 0x9e9e9e, roughness: 0.85 });
  const redSteelMat = new THREE.MeshStandardMaterial({ color: 0xb83227, roughness: 0.45, metalness: 0.35 });
  const greenWallMat = new THREE.MeshStandardMaterial({ color: 0x5c8760, roughness: 0.80 });
  const darkFrameMat = new THREE.MeshStandardMaterial({ color: 0x3b2a22, roughness: 0.5 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 0.2, metalness: 0.4 });

  // Two parallel curved golden laminated wood arches (span 13.6m, peak 5.85m, spaced 1.8m front/back)
  const halfSpan = 6.8;
  const peakH = 5.85;
  const archZOffsets = [0.9, -0.9];
  const segs = 28;

  for (const az of archZOffsets) {
    // Segmented rectangular laminated beam along parabolic arch
    for (let i = 0; i < segs; i++) {
      const t0 = -1 + (2 * i) / segs;
      const t1 = -1 + (2 * (i + 1)) / segs;
      const x0 = t0 * halfSpan, yA = peakH * (1 - t0 * t0) + 0.55;
      const x1 = t1 * halfSpan, yB = peakH * (1 - t1 * t1) + 0.55;
      const len = Math.hypot(x1 - x0, yB - yA) + 0.06;
      const ang = Math.atan2(yB - yA, x1 - x0);
      const seg = new THREE.Mesh(new THREE.BoxGeometry(len, 0.58, 0.26), glulamMat);
      seg.position.set((x0 + x1) * 0.5, (yA + yB) * 0.5, az);
      seg.rotation.z = ang;
      seg.castShadow = true;
      seg.receiveShadow = true;
      g.add(seg);
    }

    // Angled concrete footings + red steel collar shoes at both ends
    for (const side of [-1, 1]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.95, 0.62), concMat);
      foot.position.set(side * (halfSpan + 0.15), 0.35, az);
      foot.rotation.z = side * 0.32;
      foot.castShadow = true;
      foot.receiveShadow = true;
      g.add(foot);

      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.38, 0.36), redSteelMat);
      collar.position.set(side * (halfSpan - 0.12), 0.78, az);
      collar.rotation.z = side * 0.58;
      collar.castShadow = true;
      g.add(collar);
    }
  }

  // Horizontal cylindrical golden-wood beam (length 15.6m, height 3.35m)
  const beamY = 3.35;
  const hBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 15.6, 18), glulamMat);
  hBeam.rotation.z = Math.PI / 2;
  hBeam.position.set(0, beamY, 0);
  hBeam.castShadow = true;
  hBeam.receiveShadow = true;
  g.add(hBeam);

  // Subtle slatted soffit deck between the two arches at beam height
  const soffit = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.08, 1.55), new THREE.MeshStandardMaterial({ color: 0x7c4f28, roughness: 0.75 }));
  soffit.position.set(0, beamY - 0.08, 0);
  g.add(soffit);

  // Vertical red steel tie-rods + red square anchor plates on arches (matching Photo 8!)
  const rodXs = [-3.2, -1.6, 0.0, 1.6, 3.2];
  for (const rx of rodXs) {
    const t = rx / halfSpan;
    const archY = peakH * (1 - t * t) + 0.55;
    const rodH = Math.max(0.2, archY - beamY);
    for (const az of archZOffsets) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, rodH, 8), redSteelMat);
      rod.position.set(rx, beamY + rodH * 0.5, az * 0.85);
      g.add(rod);
    }
    // Red square steel gusset plates on front arch face
    if (Math.abs(rx) === 0 || Math.abs(rx) === 3.2) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.30), redSteelMat);
      plate.position.set(rx, archY - 0.15, archZOffsets[0]);
      g.add(plate);
    }
  }

  // Crisp white "Parque do Ingá" sign centered on front of horizontal beam
  const signTex = makePortalSignTexture();
  const signPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 1.15),
    new THREE.MeshBasicMaterial({ map: signTex, transparent: true, alphaTest: 0.05 })
  );
  signPlane.position.set(0, beamY + 0.14, 0.38);
  g.add(signPlane);

  // Sage-green rectangular guardhouse (guarita) under RIGHT (+X) side of arch (Photo 7 & 8)
  const guarita = new THREE.Group();
  guarita.position.set(3.25, 0, -0.15);
  const gBody = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.85, 2.65), greenWallMat);
  gBody.position.y = 1.425;
  gBody.castShadow = true;
  gBody.receiveShadow = true;
  guarita.add(gBody);

  // Dark-framed sliding brown window on front-left of guarita
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.88, 0.08), darkFrameMat);
  winFrame.position.set(-0.78, 1.62, 1.33);
  guarita.add(winFrame);
  const winGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.74), glassMat);
  winGlass.position.set(-0.78, 1.62, 1.38);
  guarita.add(winGlass);

  // Two framed informational plaques on right side of guarita front wall (Photo 7)
  const pl1 = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.72),
    new THREE.MeshBasicMaterial({ map: makePlaqueTexture('MARINGÁ', ['Parque do Ingá', 'Horário: 8h–17h', 'Entrada Gratuita']) })
  );
  pl1.position.set(0.28, 1.56, 1.34);
  guarita.add(pl1);
  const pl2 = new THREE.Mesh(
    new THREE.PlaneGeometry(0.72, 0.56),
    new THREE.MeshBasicMaterial({ map: makePlaqueTexture('REGRAS', ['Preserve a Fauna', 'Não alimente', 'os animais']) })
  );
  pl2.position.set(1.05, 1.56, 1.34);
  guarita.add(pl2);
  g.add(guarita);

  // Dark green metal gate (portão gradil) on LEFT (-X) side under arch
  const gateFrameMat = new THREE.MeshStandardMaterial({ color: 0x163b20, roughness: 0.48, metalness: 0.35 });
  const gateMeshMat = new THREE.MeshStandardMaterial({ map: wireTex, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.55 });
  const gatePanel = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.25), gateMeshMat);
  gatePanel.position.set(-2.6, 1.25, -0.35);
  g.add(gatePanel);
  for (const gx of [-4.9, -2.6, -0.3]) {
    const gp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.35, 0.09), gateFrameMat);
    gp.position.set(gx, 1.25, -0.35);
    g.add(gp);
  }
  const gTop = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.09, 0.09), gateFrameMat);
  gTop.position.set(-2.6, 2.38, -0.35);
  g.add(gTop);
  // Green center pedestrian bollard in front
  const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.95, 10), gateFrameMat);
  bollard.position.set(0.35, 0.48, 2.2);
  g.add(bollard);

  // Warm dusk light under portal
  const pLight = new THREE.PointLight(0xffd28a, 14, 24, 1.6);
  pLight.position.set(x - 1.5, y0 + 3.0, z);
  duskLightsGroup.add(pLight);

  objects3DGroup.add(g);
}

// ── Stage 3.2: Jardim Japonês (Photos 2 & 3 — STRICTLY ZERO TORII!) ─────────
function buildJardimJapones(paverTex, woodTex, slateTex) {
  const jp = parkData.landmarks.jardim_japones;
  const [cx, cz] = jp.center;
  const yBase = getY(cx, cz);

  const woodColMat = new THREE.MeshStandardMaterial({ color: 0xc87a2e, roughness: 0.62 });
  const darkSlateMat = new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 0.72, metalness: 0.08 });
  const bridgeWoodMat = new THREE.MeshStandardMaterial({ color: 0x8a4230, roughness: 0.58 });
  const finialMat = new THREE.MeshStandardMaterial({ color: 0xc98a3e, roughness: 0.50 });
  const concSlabMat = new THREE.MeshStandardMaterial({ color: 0xcac6bc, roughness: 0.88 });

  // 1. Curved terracotta interlocking paver walkway around the garden (Photo 3)
  const pathPts = [
    [-178.5, -356.5], [-174.5, -354.5], [-169.0, -353.8], [-163.0, -354.8],
    [-157.5, -357.2], [-153.5, -361.5], [-152.5, -367.0], [-155.0, -372.5]
  ];
  const pTex = paverTex.clone();
  pTex.needsUpdate = true;
  pTex.repeat.set(14, 1.6);
  const wPos = [], wUvs = [], wIdx = [];
  let cum = 0;
  for (let i = 0; i < pathPts.length; i++) {
    const p = pathPts[i];
    const prev = pathPts[Math.max(0, i - 1)];
    const next = pathPts[Math.min(pathPts.length - 1, i + 1)];
    if (i > 0) cum += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    const dx = next[0] - prev[0], dz = next[1] - prev[1];
    const L = Math.hypot(dx, dz) || 1;
    const nx = -dz / L, nz = dx / L;
    const hw = 1.45;
    const ax = p[0] - nx * hw, az = p[1] - nz * hw;
    const bx = p[0] + nx * hw, bz = p[1] + nz * hw;
    wPos.push(ax, getY(ax, az) + 0.14, az, bx, getY(bx, bz) + 0.14, bz);
    wUvs.push(cum * 0.4, 0, cum * 0.4, 1);
    if (i < pathPts.length - 1) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      wIdx.push(a, b, c, b, d, c);
    }
  }
  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
  wGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wUvs, 2));
  wGeo.setIndex(wIdx);
  wGeo.computeVertexNormals();
  const walkway = new THREE.Mesh(
    wGeo,
    new THREE.MeshStandardMaterial({
      map: pTex, roughness: 0.85, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    })
  );
  walkway.receiveShadow = true;
  objects3DGroup.add(walkway);

  // 2. Small stone-lined carp pond with custom GLSL water shader (Photos 2 & 3)
  const jpWaterMat = createLakeShaderMaterial(0x3a645d, 0x6c8d80, 0.92);
  buildWaterPolygon(parkData.japao_pond, yBase + 0.30, jpWaterMat);

  // Natural reddish-brown & basalt boulders ringing the carp pond (48 varied rocks)
  const rockCols = [0x7a543c, 0x664c3e, 0x8a6042, 0x58524d, 0x916849];
  const rockGeo = new THREE.DodecahedronGeometry(0.55, 1);
  const jpRing = parkData.japao_pond;
  let rSeed = 9001;
  const rnd = () => { rSeed = (rSeed * 16807) % 2147483647; return (rSeed - 1) / 2147483646; };
  for (let i = 0; i < jpRing.length - 1; i++) {
    const [rx, rz] = jpRing[i];
    for (let k = 0; k < 2; k++) {
      const ox = (rnd() - 0.5) * 1.1, oz = (rnd() - 0.5) * 1.1;
      const bx = rx + ox, bz = rz + oz;
      const rock = new THREE.Mesh(
        rockGeo,
        new THREE.MeshStandardMaterial({ color: rockCols[Math.floor(rnd() * rockCols.length)], roughness: 0.92 })
      );
      const sx = 0.65 + rnd() * 1.1, sy = 0.42 + rnd() * 0.65, sz = 0.65 + rnd() * 1.1;
      rock.scale.set(sx, sy, sz);
      rock.position.set(bx, getY(bx, bz) + sy * 0.25, bz);
      rock.rotation.set(rnd() * 0.5, rnd() * Math.PI, rnd() * 0.5);
      rock.castShadow = true;
      rock.receiveShadow = true;
      objects3DGroup.add(rock);
    }
  }

  // 3. Arched Dark Reddish-Brown Wooden Bridge with Turned Golden Finials (Photos 2 & 3)
  const [brX, brZ] = jp.bridge;
  const bridgeG = new THREE.Group();
  bridgeG.position.set(brX, getY(brX, brZ) + 0.15, brZ);
  bridgeG.rotation.y = 0.35;

  const brLen = 8.4, brW = 2.25, archRise = 0.88;
  const plankCount = 24;
  for (let i = 0; i < plankCount; i++) {
    const t = -1 + (2 * (i + 0.5)) / plankCount;
    const pz = t * (brLen * 0.5);
    const py = archRise * (1 - t * t) + 0.16;
    const slope = -2 * archRise * t / (brLen * 0.5);
    const plank = new THREE.Mesh(new THREE.BoxGeometry(brW, 0.11, brLen / plankCount - 0.03), bridgeWoodMat);
    plank.position.set(0, py, pz);
    plank.rotation.x = -Math.atan(slope);
    plank.castShadow = true;
    plank.receiveShadow = true;
    bridgeG.add(plank);
  }
  // Concrete abutment pads at both bridge ends
  for (const s of [-1, 1]) {
    const ab = new THREE.Mesh(new THREE.BoxGeometry(brW + 0.45, 0.26, 0.9), concSlabMat);
    ab.position.set(0, 0.06, s * (brLen * 0.5 + 0.32));
    ab.receiveShadow = true;
    bridgeG.add(ab);
  }
  // Side arched handrails (3 horizontal rails + vertical posts with rounded golden finials!)
  const postCount = 7;
  for (const side of [-1, 1]) {
    const sx = side * (brW * 0.5 - 0.06);
    for (let i = 0; i < postCount; i++) {
      const t = -1 + (2 * i) / (postCount - 1);
      const pz = t * (brLen * 0.5 - 0.15);
      const basePy = archRise * (1 - t * t) + 0.16;
      const postH = 1.05;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, postH, 10), bridgeWoodMat);
      post.position.set(sx, basePy + postH * 0.5, pz);
      post.castShadow = true;
      bridgeG.add(post);

      // Golden turned wooden finial cap (Photo 2 signature detail!)
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.18, 10), finialMat);
      fin.position.set(sx, basePy + postH + 0.09, pz);
      bridgeG.add(fin);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), finialMat);
      cap.position.set(sx, basePy + postH + 0.18, pz);
      bridgeG.add(cap);

      // 3 horizontal arched rails connecting to next post
      if (i < postCount - 1) {
        const t2 = -1 + (2 * (i + 1)) / (postCount - 1);
        const pz2 = t2 * (brLen * 0.5 - 0.15);
        const basePy2 = archRise * (1 - t2 * t2) + 0.16;
        const rLen = Math.hypot(pz2 - pz, basePy2 - basePy);
        const rPitch = Math.atan2(basePy2 - basePy, pz2 - pz);
        for (const rh of [0.30, 0.62, 0.94]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, rLen), bridgeWoodMat);
          rail.position.set(sx, (basePy + basePy2) * 0.5 + rh, (pz + pz2) * 0.5);
          rail.rotation.x = -rPitch;
          rail.castShadow = true;
          bridgeG.add(rail);
        }
      }
    }
  }
  objects3DGroup.add(bridgeG);

  // 4. Rectangular Open Wooden Pavilion (LEFT bank, Photos 2 & 3)
  const [prX, prZ] = jp.pavilion_rect;
  const rectG = new THREE.Group();
  rectG.position.set(prX, getY(prX, prZ) + 0.65, prZ);
  rectG.rotation.y = 0.22;

  // Raised grassy/earth terrace plinth + concrete floor slab
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.9, 5.0), new THREE.MeshStandardMaterial({ color: 0x5d7042, roughness: 0.95 }));
  plinth.position.y = -0.45;
  plinth.receiveShadow = true;
  rectG.add(plinth);
  const rSlab = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.18, 4.2), concSlabMat);
  rSlab.position.y = 0.09;
  rSlab.receiveShadow = true;
  rectG.add(rSlab);

  const rW = 6.8, rD = 3.4, rH = 2.75;
  const colXs = [-rW / 2, -rW / 6, rW / 6, rW / 2];
  const colZs = [-rD / 2, rD / 2];
  for (const x of colXs) {
    for (const z of colZs) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.22, rH, 0.22), woodColMat);
      col.position.set(x, 0.18 + rH / 2, z);
      col.castShadow = true;
      rectG.add(col);
    }
  }
  // Vertical wooden slat railings & inner benches on front/sides/back (leaving middle front entry open)
  const addSlatRail = (x1, z1, x2, z2) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const ang = Math.atan2(x2 - x1, z2 - z1);
    const rg = new THREE.Group();
    rg.position.set((x1 + x2) * 0.5, 0.18, (z1 + z2) * 0.5);
    rg.rotation.y = ang;
    const topR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, len), woodColMat);
    topR.position.y = 0.88;
    const botR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, len), woodColMat);
    botR.position.y = 0.14;
    rg.add(topR, botR);
    const nSlats = Math.max(3, Math.floor(len / 0.18));
    for (let s = 0; s < nSlats; s++) {
      const sl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), woodColMat);
      sl.position.set(0, 0.51, -len / 2 + (s + 0.5) * (len / nSlats));
      rg.add(sl);
    }
    rectG.add(rg);
  };
  addSlatRail(-rW / 2, rD / 2, -rW / 6, rD / 2);
  addSlatRail(rW / 6, rD / 2, rW / 2, rD / 2);
  addSlatRail(-rW / 2, -rD / 2, rW / 2, -rD / 2);
  addSlatRail(-rW / 2, -rD / 2, -rW / 2, rD / 2);
  addSlatRail(rW / 2, -rD / 2, rW / 2, rD / 2);

  // Dark charcoal-slate hipped roof (Photos 2 & 3)
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(rW + 1.2, 0.22, rD + 1.2), bridgeWoodMat);
  fascia.position.y = 0.18 + rH;
  fascia.castShadow = true;
  rectG.add(fascia);
  const hipRoof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(rW + 1.5, rD + 1.5) * 0.52, 1.35, 4), darkSlateMat);
  hipRoof.rotation.y = Math.PI / 4;
  hipRoof.scale.set(1.42, 1.0, 0.78);
  hipRoof.position.y = 0.18 + rH + 0.76;
  hipRoof.castShadow = true;
  rectG.add(hipRoof);
  objects3DGroup.add(rectG);

  // 5. Hexagonal Open Wooden Pavilion (RIGHT bank, Photos 2 & 3)
  const [phX, phZ] = jp.pavilion_hex;
  const hexG = new THREE.Group();
  hexG.position.set(phX, getY(phX, phZ) + 0.25, phZ);

  const hexR = 2.85, hexH = 2.65;
  const hSlab = new THREE.Mesh(new THREE.CylinderGeometry(hexR + 0.55, hexR + 0.65, 0.24, 6), concSlabMat);
  hSlab.position.y = 0.12;
  hSlab.receiveShadow = true;
  hexG.add(hSlab);

  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const cxP = Math.cos(a) * hexR, czP = Math.sin(a) * hexR;
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.20, hexH, 0.20), woodColMat);
    col.position.set(cxP, 0.24 + hexH / 2, czP);
    col.rotation.y = -a;
    col.castShadow = true;
    hexG.add(col);
    // Railings on 5 of 6 sides (leaving entrance facing bridge open)
    if (i !== 2) {
      const a2 = ((i + 1) * Math.PI) / 3;
      const mx = (cxP + Math.cos(a2) * hexR) * 0.5;
      const mz = (czP + Math.sin(a2) * hexR) * 0.5;
      const railBar = new THREE.Mesh(new THREE.BoxGeometry(hexR * 0.92, 0.78, 0.08), woodColMat);
      railBar.position.set(mx, 0.68, mz);
      railBar.rotation.y = -(a + Math.PI / 6) + Math.PI / 2;
      hexG.add(railBar);
    }
  }
  const hexRoof = new THREE.Mesh(new THREE.ConeGeometry(hexR + 0.95, 1.55, 6), darkSlateMat);
  hexRoof.position.y = 0.24 + hexH + 0.75;
  hexRoof.castShadow = true;
  hexG.add(hexRoof);
  objects3DGroup.add(hexG);

  // 6. White Stone Japanese Lantern (Tōrō) + Stepping Stones (Photos 2 & 3)
  const [ltX, ltZ] = jp.lantern;
  const toroMat = new THREE.MeshStandardMaterial({ color: 0xdcded9, roughness: 0.85 });
  const toro = new THREE.Group();
  toro.position.set(ltX, getY(ltX, ltZ) + 0.08, ltZ);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.14), toroMat);
    leg.position.set(Math.cos(a) * 0.22, 0.21, Math.sin(a) * 0.22);
    toro.add(leg);
  }
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.14, 6), toroMat);
  basePlate.position.y = 0.46;
  const firebox = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.38, 6), toroMat);
  firebox.position.y = 0.72;
  const roofCap = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.36, 6), toroMat);
  roofCap.position.y = 1.08;
  const bud = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), toroMat);
  bud.position.y = 1.30;
  toro.add(basePlate, firebox, roofCap, bud);
  toro.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  objects3DGroup.add(toro);

  // Stepping stone slabs along grassy bank (Photo 3)
  const stepPts = [[-174.5, -363.2], [-173.4, -363.6], [-172.3, -364.1], [-171.2, -364.7], [-170.0, -365.1]];
  for (const [sx, sz] of stepPts) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.40, 0.08, 7), toroMat);
    st.position.set(sx, getY(sx, sz) + 0.08, sz);
    st.receiveShadow = true;
    objects3DGroup.add(st);
  }

  // Warm dusk lantern glow in Jardim Japonês
  const jpLight = new THREE.PointLight(0xffcb7a, 10, 18, 1.8);
  jpLight.position.set(ltX, getY(ltX, ltZ) + 1.0, ltZ);
  duskLightsGroup.add(jpLight);
}

// ── Stage 3.3: Lago do Ingá + Deck dos Pedalinhos + Quiosque + Lanchonete ──
function buildLakeAndWaterfront(woodTex, slateTex, paverTex) {
  const waterY = parkData.meta.lake_level_y;

  // Main Lake GLSL water (ZERO checkerboard, natural lake teal-blue!)
  const lakeMat = createLakeShaderMaterial(0x185c72, 0x348f9c, 0.90);
  buildWaterPolygon(parkData.lake, waterY + 0.55, lakeMat);

  const deckMat = new THREE.MeshStandardMaterial({ color: 0xc69b6d, roughness: 0.74 });
  const pilingMat = new THREE.MeshStandardMaterial({ color: 0x5c432c, roughness: 0.88 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xe6b822, roughness: 0.55 });
  const slateMat = new THREE.MeshStandardMaterial({ color: 0x2f343a, map: slateTex, roughness: 0.75 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f7, roughness: 0.45 });

  // Deck dos Pedalinhos (verified on patch_lago_pier.jpg)
  const dockG = new THREE.Group();
  const deckY = waterY + 0.95;

  // Main floating N-S dock (44m long x 4.4m wide at x=-33, z=-55)
  const mainDock = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.30, 44.0), deckMat);
  mainDock.position.set(-33.0, deckY, -55.0);
  mainDock.rotation.y = 0.14;
  mainDock.castShadow = true;
  mainDock.receiveShadow = true;
  dockG.add(mainDock);

  // Two wooden access walkways from shore (z=-76 and z=-60)
  for (const wz of [-76.0, -60.0]) {
    const walk = new THREE.Mesh(new THREE.BoxGeometry(22.0, 0.28, 2.8), deckMat);
    walk.position.set(-22.5, deckY + 0.04, wz);
    walk.rotation.y = 0.14;
    walk.castShadow = true;
    walk.receiveShadow = true;
    dockG.add(walk);
  }
  // Timber pilings along dock
  for (let i = -20; i <= 20; i += 5) {
    for (const sx of [-1.9, 1.9]) {
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 2.0, 8), pilingMat);
      pil.position.set(-33.0 + sx - i * 0.14, deckY - 0.8, -55.0 + i);
      dockG.add(pil);
    }
  }
  // Yellow ticket booth at NW corner of dock (visible on orthophoto!)
  const booth = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, 3.2), yellowMat);
  booth.position.set(-38.0, deckY + 1.4, -76.5);
  booth.castShadow = true;
  dockG.add(booth);
  const boothRoof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.1, 4), slateMat);
  boothRoof.rotation.y = Math.PI / 4;
  boothRoof.position.set(-38.0, deckY + 3.2, -76.5);
  boothRoof.castShadow = true;
  dockG.add(boothRoof);

  // 10 docked Pedalinhos moored along west edge of dock (matching orthophoto!)
  const pedColors = [0xf5f7f8, 0xe8f1f5, 0xfdf2d0, 0xd8ecf8, 0xf5f7f8];
  for (let i = 0; i < 10; i++) {
    const ped = new THREE.Group();
    const pz = -71.5 + i * 3.85;
    const px = -36.2 + (i - 4.5) * 0.54;
    ped.position.set(px, waterY + 0.68, pz);
    ped.rotation.y = Math.PI / 2 + 0.14;
    const pMat = new THREE.MeshStandardMaterial({ color: pedColors[i % pedColors.length], roughness: 0.42 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.42, 2.9), pMat);
    hull.castShadow = true;
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 1.6), i % 2 === 0 ? whiteMat : yellowMat);
    canopy.position.set(0, 1.15, -0.1);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.16, 0.9, 8), whiteMat);
    neck.position.set(0, 0.65, 1.15);
    neck.rotation.x = 0.25;
    ped.add(hull, canopy, neck);
    dockG.add(ped);
  }
  objects3DGroup.add(dockG);

  // Quiosque Circular (#6 Loja/Quiosque at x=-17, z=-109)
  const [qx, qz] = [parkData.landmarks.quiosque.x, parkData.landmarks.quiosque.z];
  const qG = new THREE.Group();
  qG.position.set(qx, getY(qx, qz), qz);
  const qPad = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.5, 0.35, 16), new THREE.MeshStandardMaterial({ map: paverTex, roughness: 0.85 }));
  qPad.position.y = 0.18;
  qPad.receiveShadow = true;
  qG.add(qPad);
  const qCore = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.2, 3.0, 10), new THREE.MeshStandardMaterial({ color: 0xe6dfd1, roughness: 0.82 }));
  qCore.position.y = 1.75;
  qCore.castShadow = true;
  qG.add(qCore);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.1, 8), deckMat);
    p.position.set(Math.cos(a) * 5.0, 1.8, Math.sin(a) * 5.0);
    p.castShadow = true;
    qG.add(p);
  }
  const qRoof = new THREE.Mesh(new THREE.ConeGeometry(6.3, 2.4, 12), slateMat);
  qRoof.position.y = 4.45;
  qRoof.castShadow = true;
  qG.add(qRoof);
  objects3DGroup.add(qG);

  // Lanchonete (#5 at x=-21.5, z=-93)
  const [lx, lz] = [parkData.landmarks.lanchonete.x, parkData.landmarks.lanchonete.z];
  const lG = new THREE.Group();
  lG.position.set(lx, getY(lx, lz), lz);
  lG.rotation.y = 0.22;
  const lBody = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.1, 4.6), new THREE.MeshStandardMaterial({ color: 0xddd4c2, roughness: 0.84 }));
  lBody.position.y = 1.55;
  lBody.castShadow = true;
  lBody.receiveShadow = true;
  const lRoof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 1.6, 4), slateMat);
  lRoof.rotation.y = Math.PI / 4;
  lRoof.scale.set(1.18, 1, 0.82);
  lRoof.position.y = 3.85;
  lRoof.castShadow = true;
  lG.add(lBody, lRoof);
  objects3DGroup.add(lG);

  // Píer Sul (x=-5, z=3) & Torre de Captação (x=-30.5, z=115)
  const ps = parkData.landmarks.pier_sul;
  const pierSul = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.35, 3.4), deckMat);
  pierSul.position.set(ps.x, waterY + 0.38, ps.z);
  pierSul.rotation.y = 0.18;
  pierSul.castShadow = true;
  objects3DGroup.add(pierSul);

  const tc = parkData.landmarks.torre_captacao;
  const torre = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.4, 3.2), new THREE.MeshStandardMaterial({ color: 0xa6a49d, roughness: 0.86 }));
  torre.position.set(tc.x, waterY + 1.2, tc.z);
  torre.castShadow = true;
  objects3DGroup.add(torre);

  // 2 subtle animated water fountains (chafarizes) in the lake
  const sprayMat = new THREE.MeshBasicMaterial({ color: 0xe6f7ff, transparent: true, opacity: 0.65 });
  for (const [fx, fz] of parkData.landmarks.chafarizes) {
    const fCone = new THREE.Mesh(new THREE.ConeGeometry(1.6, 4.2, 12, 1, true), sprayMat);
    fCone.position.set(fx, waterY + 2.1, fz);
    objects3DGroup.add(fCone);
    fountainMeshes.push(fCone);
  }
}

// ── Stage 3.4: Gruta N. Sra. (#3/#4), Locomotiva (#1), CAT (#15), Museu (#11)
function buildSecondaryLandmarks(stoneTex, slateTex, woodTex, paverTex) {
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6e6257, map: stoneTex, roughness: 0.92 });
  const slateMat = new THREE.MeshStandardMaterial({ color: 0x2f343a, map: slateTex, roughness: 0.74 });
  const greenRailMat = new THREE.MeshStandardMaterial({ color: 0x3b6e58, roughness: 0.5, metalness: 0.35 });

  // 1. Gruta / Capela Nossa Senhora Aparecida (matching ref_gruta.png!)
  const gr = parkData.landmarks.gruta;
  const grG = new THREE.Group();
  grG.position.set(gr.x, getY(gr.x, gr.z), gr.z);
  grG.rotation.y = gr.yaw || 0;

  // Hexagonal stone paver terrace
  const gTerr = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.6, 0.32, 12),
    new THREE.MeshStandardMaterial({ color: 0x9b9284, map: paverTex, roughness: 0.9 })
  );
  gTerr.position.y = 0.16;
  gTerr.receiveShadow = true;
  grG.add(gTerr);

  // Curved natural stone retaining wall behind the terrace
  for (let i = -4; i <= 4; i++) {
    const ang = i * 0.18;
    const seg = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.8, 0.95), stoneMat);
    seg.position.set(Math.sin(ang) * 5.6, 1.45, -Math.cos(ang) * 5.6 + 2.2);
    seg.rotation.y = -ang;
    seg.castShadow = true;
    seg.receiveShadow = true;
    grG.add(seg);
  }
  // Arched recessed stone grotto niche in the center
  const nicheBack = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.2, 0.5), new THREE.MeshStandardMaterial({ color: 0x272422, roughness: 0.95 }));
  nicheBack.position.set(0, 1.35, -3.0);
  grG.add(nicheBack);
  const statueMantle = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.82, 8), new THREE.MeshStandardMaterial({ color: 0x1e3a6e, roughness: 0.5 }));
  statueMantle.position.set(0, 0.95, -2.72);
  const statueCrown = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), new THREE.MeshStandardMaterial({ color: 0xdcb43a, metalness: 0.6, roughness: 0.3 }));
  statueCrown.position.set(0, 1.42, -2.72);
  grG.add(statueMantle, statueCrown);

  // Green tubular steel guardrail around front of terrace (ref_gruta.png!)
  for (let i = -3; i <= 3; i++) {
    const ang = i * 0.28;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.05, 8), greenRailMat);
    post.position.set(Math.sin(ang) * 6.4, 0.82, Math.cos(ang) * 6.4 - 1.2);
    grG.add(post);
  }
  const grLight = new THREE.PointLight(0xffd796, 8, 14, 1.8);
  grLight.position.set(gr.x, getY(gr.x, gr.z) + 2.2, gr.z);
  duskLightsGroup.add(grLight);
  objects3DGroup.add(grG);

  // 2. Locomotiva Maria Fumaça nº 608 (#1 at NW entrance)
  const mf = parkData.landmarks.maria_fumaca;
  const mfG = new THREE.Group();
  mfG.position.set(mf.x, getY(mf.x, mf.z), mf.z);
  mfG.rotation.y = mf.yaw || 0;

  const ironMat = new THREE.MeshStandardMaterial({ color: 0x222629, roughness: 0.52, metalness: 0.55 });
  const redWheelMat = new THREE.MeshStandardMaterial({ color: 0xa82820, roughness: 0.45, metalness: 0.35 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a038, roughness: 0.35, metalness: 0.7 });

  // Gravel rail bed & rails
  const bed = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, 13.5), new THREE.MeshStandardMaterial({ color: 0x7a756c, roughness: 0.94 }));
  bed.position.y = 0.11;
  bed.receiveShadow = true;
  mfG.add(bed);
  // Boiler, smokestack, dome, cab & coal tender
  const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 5.2, 16), ironMat);
  boiler.rotation.x = Math.PI / 2;
  boiler.position.set(0, 1.85, 1.4);
  boiler.castShadow = true;
  const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.20, 1.35, 12), ironMat);
  stack.position.set(0, 3.05, 3.2);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), brassMat);
  dome.position.set(0, 2.75, 1.5);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.6, 2.5), ironMat);
  cab.position.set(0, 2.1, -2.1);
  cab.castShadow = true;
  const tender = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.85, 3.4), ironMat);
  tender.position.set(0, 1.65, -5.2);
  tender.castShadow = true;
  mfG.add(boiler, stack, dome, cab, tender);
  // Red spoked wheels
  for (const wz of [3.0, 1.4, -0.2, -1.8, -4.4, -6.0]) {
    for (const wx of [-1.05, 1.05]) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.18, 14), redWheelMat);
      wh.rotation.z = Math.PI / 2;
      wh.position.set(wx, 0.72, wz);
      mfG.add(wh);
    }
  }
  objects3DGroup.add(mfG);

  // 3. Central de Visitantes / CAT (#15 octagonal building at SW)
  const cat = parkData.landmarks.cat;
  const catG = new THREE.Group();
  catG.position.set(cat.x, getY(cat.x, cat.z), cat.z);
  catG.rotation.y = cat.yaw || 0;
  const catBody = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.4, 3.8, 8), new THREE.MeshStandardMaterial({ color: 0xe2d9c8, roughness: 0.84 }));
  catBody.position.y = 1.9;
  catBody.castShadow = true;
  catBody.receiveShadow = true;
  const catRoof = new THREE.Mesh(new THREE.ConeGeometry(8.5, 2.5, 8), slateMat);
  catRoof.position.y = 5.0;
  catRoof.castShadow = true;
  catG.add(catBody, catRoof);
  objects3DGroup.add(catG);

  // 4. Museu / Construção Interna (#11)
  const mus = parkData.landmarks.museu;
  const musG = new THREE.Group();
  musG.position.set(mus.x, getY(mus.x, mus.z), mus.z);
  musG.rotation.y = mus.yaw || 0;
  const mBody = new THREE.Mesh(new THREE.BoxGeometry(10.5, 3.6, 6.8), new THREE.MeshStandardMaterial({ color: 0xd9cfc0, roughness: 0.85 }));
  mBody.position.y = 1.8;
  mBody.castShadow = true;
  mBody.receiveShadow = true;
  const mRoof = new THREE.Mesh(new THREE.ConeGeometry(8.2, 2.0, 4), slateMat);
  mRoof.rotation.y = Math.PI / 4;
  mRoof.scale.set(1.18, 1.0, 0.82);
  mRoof.position.y = 4.55;
  mRoof.castShadow = true;
  musG.add(mBody, mRoof);
  objects3DGroup.add(musG);
}

// ── Camera Views & UI Controls ──────────────────────────────────────────────
function setupViews() {
  const p = parkData.landmarks.portal;
  const py = getY(p.x, p.z);
  const jp = parkData.landmarks.jardim_japones.center;
  const jpy = getY(jp[0], jp[1]);
  const ly = parkData.meta.lake_level_y;
  const gr = parkData.landmarks.gruta;
  const gry = getY(gr.x, gr.z);

  VIEWS = {
    geral:   { target: [-85, 22, -75],           pos: [-640, 470, 390] },
    portal:  { target: [p.x + 1, py + 2.8, p.z], pos: [p.x - 21, py + 7.2, p.z + 9] },
    japones: { target: [jp[0] - 1, jpy + 1.6, jp[1] - 1.5], pos: [jp[0] - 14, jpy + 12.5, jp[1] + 21] },
    lago:    { target: [-33, ly + 1.5, -65],     pos: [-112, ly + 36, -32] },
    gruta:   { target: [gr.x, gry + 1.8, gr.z],  pos: [gr.x - 16, gry + 12, gr.z + 22] },
  };
}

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

function setLight(mode) {
  currentLight = mode;
  document.querySelectorAll('[data-light]').forEach(b => b.classList.toggle('active', b.dataset.light === mode));
  const isDusk = mode === 'dusk';
  scene.background.copy(isDusk ? DUSK_BG : DAY_BG);
  scene.fog.color.copy(isDusk ? DUSK_BG : DAY_BG);
  hemiLight.intensity = isDusk ? 0.36 : 0.90;
  sunLight.intensity = isDusk ? 0.85 : 2.15;
  sunLight.color.setHex(isDusk ? 0xff9e5e : 0xfff7e8);
  sunLight.position.set(isDusk ? -380 : 360, isDusk ? 150 : 480, isDusk ? 220 : 260);
  fillLight.intensity = isDusk ? 0.25 : 0.46;
  duskLightsGroup.visible = isDusk;
  if (skirtMat) skirtMat.color.setHex(isDusk ? 0x3b3d46 : 0x8f887b);
  waterShaders.forEach(m => {
    m.uniforms.uSkyCol.value.setHex(isDusk ? 0x3c4366 : 0xc8e2f5);
    m.uniforms.uSunCol.value.setHex(isDusk ? 0xffaa64 : 0xfff5dc);
  });
}

function setMode(mode) {
  currentMode = mode;
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  objects3DGroup.visible = (mode === '3d');
}

controls.addEventListener('start', () => { flyAnim = null; });
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
document.querySelectorAll('[data-light]').forEach(b => b.addEventListener('click', () => setLight(b.dataset.light)));
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ── Boot ────────────────────────────────────────────────────────────────────
async function init() {
  const [dataRes, binRes, orthoTex, bumpTex, woodTex, slateTex, stoneTex] = await Promise.all([
    fetch(`./assets/park_data.json?v=${V}`).then(r => r.json()),
    fetch(`./assets/terrain_mdt.bin?v=${V}`).then(r => r.arrayBuffer()),
    loadTex(`./assets/ortofoto_2021.webp?v=${V}`, true),
    loadTex(`./assets/ortofoto_bump.webp?v=${V}`, false),
    loadTex(`./assets/textures/wood.webp?v=${V}`, true, 2, 2),
    loadTex(`./assets/textures/roof_slate.webp?v=${V}`, true, 2, 2),
    loadTex(`./assets/textures/stone.webp?v=${V}`, true, 2, 2),
  ]);

  parkData = dataRes;
  demArray = new Float32Array(binRes);

  const wireTex = makeWeldedWireFenceTexture();
  const paverTex = makeTerracottaPaverTexture();

  buildTerrain(orthoTex, bumpTex);
  buildPortal(wireTex, paverTex);
  buildJardimJapones(paverTex, woodTex, slateTex);
  buildLakeAndWaterfront(woodTex, slateTex, paverTex);
  buildSecondaryLandmarks(stoneTex, slateTex, woodTex, paverTex);

  setupViews();
  setView('geral', true);

  window.__INGA_V3__ = {
    setView, setLight, setMode,
    getState: () => ({
      lighting: currentLight,
      mode: currentMode,
      dist: Math.round(camera.position.distanceTo(controls.target)),
      orthoPx: parkData.meta.ortho_px,
      mdtGrid: [parkData.meta.cols, parkData.meta.rows],
      waterShaders: waterShaders.length,
      trailsPaintedOverCanopy: 0,
      hasTorii: false,
    }),
  };

  loadingEl.classList.add('hidden');
  animate();
}

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (flyAnim) {
    flyAnim.t = Math.min(1, flyAnim.t + dt / flyAnim.dur);
    const e = 1 - Math.pow(1 - flyAnim.t, 3);
    camera.position.lerpVectors(flyAnim.p0, flyAnim.p1, e);
    controls.target.lerpVectors(flyAnim.t0, flyAnim.t1, e);
    if (flyAnim.t >= 1) flyAnim = null;
  }
  controls.update();

  for (const m of waterShaders) m.uniforms.uTime.value = t;
  for (let i = 0; i < fountainMeshes.length; i++) {
    const s = 0.88 + 0.16 * Math.sin(t * 4.2 + i * 1.7);
    fountainMeshes[i].scale.set(0.95, s, 0.95);
  }

  const az = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
  compassNeedle.style.transform = `rotate(${(az * 180) / Math.PI}deg)`;

  renderer.render(scene, camera);
}

init().catch(err => {
  console.error('Init failed:', err);
  loadingEl.innerHTML = '<div style="padding:20px;text-align:center;">Erro ao carregar cena 3D.</div>';
});
