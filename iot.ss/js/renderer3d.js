/**
 * MULTI-SAFE True WebGL 3D Simulation Renderer (Three.js)
 * - Real hardware Z-buffer, directional sunlight + soft shadows, PBR shading
 * - Interactive 360° orbit drag + mouse-wheel zoom + 1-click camera presets
 * - Detailed 3D Container Truck & 3D Freight Train with spinning wheels, curving 3D road/rail
 * - Crystal-clear X-Ray ISO Container with 3D sliding wooden crates, real 3D roll tilt, CoG sphere
 * - Clean 2D HUD overlay for active hazard callouts & optional hardware location pins
 */

let THREE = null;
let threeLoadFailed = false;
let threeLoadingPromise = null;

function setupHiDPI(canvas) {
  const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(120, Math.round(rect.width));
  const h = Math.max(120, Math.round(rect.height));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function loadThreeJS() {
  if (THREE) return Promise.resolve(THREE);
  if (threeLoadingPromise) return threeLoadingPromise;
  threeLoadingPromise = import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js')
    .catch(() => import('https://unpkg.com/three@0.160.0/build/three.module.js'))
    .then((mod) => {
      THREE = mod;
      return THREE;
    })
    .catch(() => {
      threeLoadFailed = true;
      return null;
    });
  return threeLoadingPromise;
}

// Start loading Three.js immediately in browser
if (typeof window !== 'undefined') {
  loadThreeJS();
}

export const HARDWARE_CATALOG = [
  {
    id: 'gnss',
    short: '1',
    name: 'GNSS u-blox NEO-M8N (1 unit)',
    location: 'Atap kontainer (pandangan langit terbuka)',
    spec: 'UART 5–10 Hz',
    desc: 'Membaca koordinat GPS dan kecepatan kendaraan untuk dicocokkan dengan peta waypoint offline (Menger Curvature).',
    color: '#2563eb',
    camYaw: 0.72,
    camPitch: 0.44
  },
  {
    id: 'hall',
    short: '2',
    name: 'Sensor Hall-Effect + Magnet (4 unit)',
    location: '4 tuas pengunci sudut Twist-Lock (FL, FR, RL, RR)',
    spec: '4 GPIO Pull-Up',
    desc: 'Mendeteksi posisi mekanis setiap twist-lock secara independen dari gaya beban. Jika 1 pengunci terbuka, langsung memicu KRITIS.',
    color: '#16a34a',
    camYaw: 0.58,
    camPitch: 0.24
  },
  {
    id: 'loadcell',
    short: '3',
    name: 'Load Cell + HX711 (4 set)',
    location: '4 sudut tumpuan dasar kontainer (FL, FR, RL, RR)',
    spec: 'ADC 24-bit · SCK paralel + 4 DT',
    desc: 'Mengukur gaya vertikal di keempat sudut dari luar kontainer tersegel untuk menghitung titik berat (x_CG, y_CG) dan beban total.',
    color: '#0284c7',
    camYaw: 2.35,
    camPitch: 0.28
  },
  {
    id: 'esp32',
    short: '4',
    name: 'ESP32-S3 + Modul microSD (1 unit)',
    location: 'Kotak kontrol tahan air di sisi kanan chassis',
    spec: 'Dual-Core INT8 TinyML · SPI microSD · ESP-NOW',
    desc: 'Otak utama sistem: memfilter sinyal, menjalankan TinyML (1.588 param), RLS h_CG, baca waypoint offline microSD, dan kirim telemetri.',
    color: '#0ea5e9',
    camYaw: 1.28,
    camPitch: 0.22
  },
  {
    id: 'imu',
    short: '5',
    name: 'IMU 6-Sumbu LSM6DSO32 / MPU6050 (2 unit)',
    location: 'Chassis utama (I2C 0x68) & bodi kontainer (I2C 0x69)',
    spec: 'Bus I2C · 100–200 Hz',
    desc: 'Mengukur percepatan lateral (a_y), sudut roll, dan gerak relatif kontainer agar sistem bisa membedakan belokan normal vs Cargo Shifting.',
    color: '#6366f1',
    camYaw: 0.85,
    camPitch: 0.45
  },
  {
    id: 'cabin',
    short: '6',
    name: 'Dashboard Kabin: OLED/TFT + 3 LED + Buzzer',
    location: 'Terpasang di dashboard ruang kemudi pengemudi/masinis',
    spec: 'I2C 0x3C · 3 GPIO · ESP-NOW + Checksum',
    desc: 'Menampilkan status keselamatan (NORMAL s.d. KRITIS), keseimbangan beban, status 4 twist-lock, batas kecepatan aman, serta alarm suara.',
    color: '#0f172a',
    camYaw: 0.48,
    camPitch: 0.26
  },
  {
    id: 'power',
    short: '7',
    name: 'Baterai Li-Ion + Step-Down DC-DC (1 set)',
    location: 'Kompartemen daya di sisi kiri chassis',
    spec: 'Regulasi Stabil 5 V & 3,3 V Terproteksi',
    desc: 'Menyuplai daya stabil ke ESP32-S3, sensor load cell, IMU, GNSS, dan modul komunikasi agar tahan terhadap getaran perjalanan.',
    color: '#475569',
    camYaw: -1.15,
    camPitch: 0.26
  }
];

// Last frame's projected 2D screen coordinates of each hardware hotspot for click/hover hit-testing
let lastProjectedPins = [];

export function hitTest3DHardwarePin(x, y) {
  let best = null;
  let bestDist = 24; // 24px generous click radius
  for (const p of lastProjectedPins) {
    const d = Math.hypot(x - p.sx, y - p.sy);
    if (d < bestDist) {
      bestDist = d;
      best = p.id;
    }
  }
  return best;
}

export function focusHardwareIn3D(hwId) {
  camera3D.highlightedHw = hwId;
  if (!hwId) return;
  const item = HARDWARE_CATALOG.find((h) => h.id === hwId);
  if (item) {
    camera3D.targetYaw = item.camYaw;
    camera3D.targetPitch = item.camPitch;
    camera3D.targetDistance = 10.6;
  }
}

export const camera3D = {
  yaw: 0.78,         // Clean 3/4 front-right angle
  pitch: 0.34,
  targetYaw: 0.78,
  targetPitch: 0.34,
  distance: 11.8,
  targetDistance: 11.8,
  showPins: true,    // Show clean clickable numbered hotspot dots on the 3D vehicle
  highlightedHw: null
};

export function setCameraPreset(preset) {
  if (preset === 'iso') {
    camera3D.targetYaw = 0.78;
    camera3D.targetPitch = 0.34;
    camera3D.targetDistance = 11.8;
  } else if (preset === 'rear') {
    camera3D.targetYaw = Math.PI - 0.16;
    camera3D.targetPitch = 0.22;
    camera3D.targetDistance = 9.2;
  } else if (preset === 'top') {
    camera3D.targetYaw = 0.22;
    camera3D.targetPitch = 1.15;
    camera3D.targetDistance = 13.0;
  } else if (preset === 'side') {
    camera3D.targetYaw = Math.PI / 2;
    camera3D.targetPitch = 0.16;
    camera3D.targetDistance = 11.5;
  }
}

const vis = {
  initialized: false,
  dist: 0,
  rollDeg: 0,
  xCG: 0,
  yCG: 0,
  hCG: 1.55,
  unloading: 0,
  speedMs: 0
};

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function getStatusHex(level) {
  switch (level) {
    case 'NORMAL': return 0x16a34a;
    case 'WASPADA': return 0xd97706;
    case 'TINGGI': return 0xea580c;
    case 'KRITIS': return 0xdc2626;
    case 'DEGRADASI': return 0x7c3aed;
    default: return 0x2563eb;
  }
}

function getStatusCss(level) {
  switch (level) {
    case 'NORMAL': return '#16a34a';
    case 'WASPADA': return '#d97706';
    case 'TINGGI': return '#ea580c';
    case 'KRITIS': return '#dc2626';
    case 'DEGRADASI': return '#7c3aed';
    default: return '#2563eb';
  }
}

// --- THREE.JS SCENE SINGLETON ---
let engine = null;

function createWheelMesh(T, radius, width, isRail) {
  const group = new T.Group();

  const tireMat = new T.MeshStandardMaterial({
    color: isRail ? 0x475569 : 0x1e293b,
    roughness: isRail ? 0.45 : 0.85,
    metalness: isRail ? 0.6 : 0.1
  });
  const tireGeo = new T.CylinderGeometry(radius, radius, width, 24);
  tireGeo.rotateX(Math.PI / 2);
  const tire = new T.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  group.add(tire);

  // Metallic rim
  const rimMat = new T.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.65 });
  const rimGeo = new T.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.03, 18);
  rimGeo.rotateX(Math.PI / 2);
  const rim = new T.Mesh(rimGeo, rimMat);
  group.add(rim);

  // Spokes so rotation is crystal clear
  const spokeMat = new T.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });
  const spoke1 = new T.Mesh(new T.BoxGeometry(radius * 0.9, radius * 0.13, width + 0.05), spokeMat);
  const spoke2 = new T.Mesh(new T.BoxGeometry(radius * 0.13, radius * 0.9, width + 0.05), spokeMat);
  group.add(spoke1, spoke2);

  return group;
}

function createCrateMesh(T, w, h, d) {
  const group = new T.Group();
  const bodyMat = new T.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.65, metalness: 0.05 });
  const body = new T.Mesh(new T.BoxGeometry(w, h, d), bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Dark wooden corner trim + packing tape strip
  const edges = new T.EdgesGeometry(new T.BoxGeometry(w + 0.01, h + 0.01, d + 0.01));
  const line = new T.LineSegments(edges, new T.LineBasicMaterial({ color: 0x92400e }));
  group.add(line);

  const strapMat = new T.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.5 });
  const strap = new T.Mesh(new T.BoxGeometry(w * 0.16, h + 0.02, d + 0.02), strapMat);
  group.add(strap);

  group.userData.bodyMat = bodyMat;
  return group;
}

function initThreeEngine(hostCanvas) {
  const T = THREE;
  const parent = hostCanvas.parentElement;

  // Create wrapper for WebGL canvas + crisp 2D HUD overlay
  const wrapper = document.createElement('div');
  wrapper.className = 'canvas-3d-wrap';
  wrapper.style.position = 'relative';
  wrapper.style.width = '100%';
  wrapper.style.height = '345px';
  wrapper.style.borderRadius = '10px';
  wrapper.style.overflow = 'hidden';
  wrapper.style.border = '1px solid #cbd5e1';

  parent.insertBefore(wrapper, hostCanvas);

  // WebGL Renderer
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.domElement.style.position = 'absolute';
  renderer.domElement.style.inset = '0';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  wrapper.appendChild(renderer.domElement);

  // Reuse hostCanvas as transparent 2D HUD overlay on top (preserves all pointer events & DOM ID!)
  hostCanvas.style.position = 'absolute';
  hostCanvas.style.inset = '0';
  hostCanvas.style.width = '100%';
  hostCanvas.style.height = '100%';
  hostCanvas.style.border = 'none';
  hostCanvas.style.background = 'transparent';
  hostCanvas.style.zIndex = '2';
  wrapper.appendChild(hostCanvas);

  // Scene & Camera
  const scene = new T.Scene();
  scene.background = new T.Color(0xdbeafe);
  scene.fog = new T.Fog(0xe2e8f0, 22, 54);

  const camera = new T.PerspectiveCamera(40, 1.6, 0.2, 100);

  // Lights
  const hemi = new T.HemisphereLight(0xffffff, 0x94a3b8, 0.95);
  scene.add(hemi);

  const sun = new T.DirectionalLight(0xffffff, 1.35);
  sun.position.set(10, 16, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.width = 1024;
  sun.shadow.mapSize.height = 1024;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 45;
  sun.shadow.camera.left = -12;
  sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 12;
  sun.shadow.camera.bottom = -12;
  sun.shadow.bias = -0.001;
  scene.add(sun);

  // Ground grass plane
  const ground = new T.Mesh(
    new T.PlaneGeometry(140, 140),
    new T.MeshStandardMaterial({ color: 0xdcfce7, roughness: 0.95 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // --- DYNAMIC 3D ROAD / RAILWAY SEGMENTS ---
  const roadGroup = new T.Group();
  scene.add(roadGroup);

  const roadSegments = [];
  const segCount = 24;
  const segLen = 2.0;
  const asphaltMat = new T.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 });
  const ballastMat = new T.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.95 });
  const dashMat = new T.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 });
  const edgeMat = new T.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
  const tieMat = new T.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
  const railSteelMat = new T.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.3 });

  for (let i = 0; i < segCount; i++) {
    const g = new T.Group();

    const slab = new T.Mesh(new T.BoxGeometry(segLen + 0.08, 0.06, 5.4), asphaltMat);
    slab.position.y = 0.03;
    slab.receiveShadow = true;
    g.add(slab);

    const dash = new T.Mesh(new T.BoxGeometry(1.1, 0.02, 0.16), dashMat);
    dash.position.y = 0.07;
    g.add(dash);

    const edgeL = new T.Mesh(new T.BoxGeometry(segLen + 0.08, 0.02, 0.12), edgeMat);
    edgeL.position.set(0, 0.07, -2.45);
    const edgeR = new T.Mesh(new T.BoxGeometry(segLen + 0.08, 0.02, 0.12), edgeMat);
    edgeR.position.set(0, 0.07, 2.45);
    g.add(edgeL, edgeR);

    // Railway ties & rails (visible in RAIL mode)
    const railSub = new T.Group();
    const tie1 = new T.Mesh(new T.BoxGeometry(0.22, 0.08, 2.1), tieMat);
    tie1.position.set(-0.5, 0.08, 0);
    const tie2 = new T.Mesh(new T.BoxGeometry(0.22, 0.08, 2.1), tieMat);
    tie2.position.set(0.5, 0.08, 0);
    const rL = new T.Mesh(new T.BoxGeometry(segLen + 0.1, 0.1, 0.1), railSteelMat);
    rL.position.set(0, 0.14, -0.78);
    const rR = new T.Mesh(new T.BoxGeometry(segLen + 0.1, 0.1, 0.1), railSteelMat);
    rR.position.set(0, 0.14, 0.78);
    railSub.add(tie1, tie2, rL, rR);
    railSub.visible = false;
    g.add(railSub);

    roadGroup.add(g);
    roadSegments.push({ group: g, slab, dash, edgeL, edgeR, railSub, idx: i });
  }

  // Roadside Trees (parallax motion)
  const trees = [];
  const trunkMat = new T.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
  const leafMat = new T.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.8 });
  for (let i = 0; i < 12; i++) {
    const tg = new T.Group();
    const trunk = new T.Mesh(new T.CylinderGeometry(0.12, 0.16, 1.1, 8), trunkMat);
    trunk.position.y = 0.55;
    trunk.castShadow = true;
    const crown = new T.Mesh(new T.ConeGeometry(0.75, 1.9, 10), leafMat);
    crown.position.y = 1.9;
    crown.castShadow = true;
    tg.add(trunk, crown);
    scene.add(tg);
    trees.push({ group: tg, side: i % 2 === 0 ? -1 : 1, baseOffset: i * 4.5 });
  }

  // Curve Warning Sign (3D roadside pole + yellow diamond)
  const curveSign = new T.Group();
  const pole = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 2.4, 8), new T.MeshStandardMaterial({ color: 0x64748b }));
  pole.position.y = 1.2;
  const diamond = new T.Mesh(new T.BoxGeometry(0.1, 0.95, 0.95), new T.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 }));
  diamond.position.y = 2.45;
  diamond.rotation.x = Math.PI / 4;
  curveSign.add(pole, diamond);
  curveSign.visible = false;
  scene.add(curveSign);

  // --- TRUCK CHASSIS & CAB GROUP ---
  const truckGroup = new T.Group();
  scene.add(truckGroup);

  const darkSteel = new T.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.35 });
  const trailerBed = new T.Mesh(new T.BoxGeometry(7.8, 0.28, 2.2), darkSteel);
  trailerBed.position.set(0.2, 0.96, 0);
  trailerBed.castShadow = true;
  trailerBed.receiveShadow = true;
  truckGroup.add(trailerBed);

  // ESP32-S3 Control Box (right side under chassis)
  const espMat = new T.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.4 });
  const espBox = new T.Mesh(new T.BoxGeometry(0.72, 0.40, 0.42), espMat);
  espBox.position.set(1.5, 0.72, 1.02);
  espBox.castShadow = true;
  truckGroup.add(espBox);

  // Battery + DC-DC Box (left side under chassis)
  const pwrMat = new T.MeshStandardMaterial({ color: 0x475569, roughness: 0.5 });
  const pwrBox = new T.Mesh(new T.BoxGeometry(0.84, 0.42, 0.42), pwrMat);
  pwrBox.position.set(1.5, 0.72, -1.02);
  pwrBox.castShadow = true;
  truckGroup.add(pwrBox);

  // Truck Cab (Front +X)
  const whitePaint = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.1 });
  const bluePaint = new T.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.35, metalness: 0.15 });
  const glassMat = new T.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.5 });

  const cabBody = new T.Mesh(new T.BoxGeometry(2.05, 1.92, 2.22), whitePaint);
  cabBody.position.set(3.55, 1.98, 0);
  cabBody.castShadow = true;
  truckGroup.add(cabBody);

  const cabStripe = new T.Mesh(new T.BoxGeometry(2.09, 0.28, 2.26), bluePaint);
  cabStripe.position.set(3.55, 1.54, 0);
  truckGroup.add(cabStripe);

  // Windshield & Side Windows
  const windshield = new T.Mesh(new T.BoxGeometry(0.1, 0.72, 1.96), glassMat);
  windshield.position.set(4.56, 2.34, 0);
  truckGroup.add(windshield);

  const sideWinL = new T.Mesh(new T.BoxGeometry(0.88, 0.62, 0.08), glassMat);
  sideWinL.position.set(3.82, 2.34, -1.10);
  const sideWinR = sideWinL.clone();
  sideWinR.position.z = 1.10;
  truckGroup.add(sideWinL, sideWinR);

  // Front Grille & Headlights
  const grille = new T.Mesh(new T.BoxGeometry(0.08, 0.65, 1.45), darkSteel);
  grille.position.set(4.57, 1.48, 0);
  truckGroup.add(grille);

  const headMat = new T.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfef08a, emissiveIntensity: 0.7 });
  const hlL = new T.Mesh(new T.BoxGeometry(0.09, 0.2, 0.32), headMat);
  hlL.position.set(4.58, 1.24, -0.82);
  const hlR = hlL.clone();
  hlR.position.z = 0.82;
  truckGroup.add(hlL, hlR);

  // Aerodynamic Roof Spoiler
  const spoiler = new T.Mesh(new T.BoxGeometry(1.05, 0.42, 2.04), bluePaint);
  spoiler.position.set(3.15, 3.12, 0);
  spoiler.rotation.z = -0.25;
  spoiler.castShadow = true;
  truckGroup.add(spoiler);

  // Roof Hazard Beacon
  const beaconMat = new T.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0x000000 });
  const beacon = new T.Mesh(new T.CylinderGeometry(0.14, 0.16, 0.22, 12), beaconMat);
  beacon.position.set(3.95, 3.04, 0);
  truckGroup.add(beacon);

  // Rear Brake Lights
  const brakeMat = new T.MeshStandardMaterial({ color: 0x991b1b, emissive: 0x000000 });
  const brL = new T.Mesh(new T.BoxGeometry(0.09, 0.18, 0.34), brakeMat);
  brL.position.set(-3.72, 0.96, -0.84);
  const brR = brL.clone();
  brR.position.z = 0.84;
  truckGroup.add(brL, brR);

  // 6 Truck Wheels
  const truckWheels = [];
  for (const wx of [-2.75, -1.65, 3.65]) {
    const wL = createWheelMesh(T, 0.50, 0.34, false);
    wL.position.set(wx, 0.50, -1.14);
    const wR = createWheelMesh(T, 0.50, 0.34, false);
    wR.position.set(wx, 0.50, 1.14);
    truckGroup.add(wL, wR);
    truckWheels.push(wL, wR);
  }

  // --- RAILWAY FLATCAR GROUP ---
  const railGroup = new T.Group();
  railGroup.visible = false;
  scene.add(railGroup);

  const flatcarDeck = new T.Mesh(new T.BoxGeometry(7.5, 0.28, 2.35), darkSteel);
  flatcarDeck.position.set(-0.2, 0.96, 0);
  flatcarDeck.castShadow = true;
  railGroup.add(flatcarDeck);

  const locoNose = new T.Mesh(new T.BoxGeometry(0.68, 0.58, 1.9), new T.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 }));
  locoNose.position.set(3.85, 1.1, 0);
  locoNose.castShadow = true;
  railGroup.add(locoNose);

  const railWheelsLeft = [];
  const railWheelsRight = [];
  for (const wx of [-2.8, -1.8, 1.4, 2.4]) {
    const wL = createWheelMesh(T, 0.42, 0.22, true);
    wL.position.set(wx, 0.52, -0.78);
    const wR = createWheelMesh(T, 0.42, 0.22, true);
    wR.position.set(wx, 0.52, 0.78);
    railGroup.add(wL, wR);
    railWheelsLeft.push(wL);
    railWheelsRight.push(wR);
  }

  // --- 4 CORNER LOAD CELLS & TWIST-LOCKS ---
  const cornerDefs = [
    { key: 'fl', x: 2.05, z: -1.06 },
    { key: 'fr', x: 2.05, z:  1.06 },
    { key: 'rl', x: -3.15, z: -1.06 },
    { key: 'rr', x: -3.15, z:  1.06 }
  ];
  const cornerMeshes = {};
  for (const c of cornerDefs) {
    const lcMat = new T.MeshStandardMaterial({ color: 0x64748b, roughness: 0.4, metalness: 0.5 });
    const lc = new T.Mesh(new T.BoxGeometry(0.32, 0.16, 0.32), lcMat);
    lc.position.set(c.x, 1.14, c.z);
    scene.add(lc);

    const lockMat = new T.MeshStandardMaterial({ color: 0x16a34a, emissive: 0x000000, roughness: 0.3 });
    const lock = new T.Mesh(new T.BoxGeometry(0.24, 0.26, 0.24), lockMat);
    lock.position.set(c.x, 1.28, c.z + (c.z > 0 ? 0.14 : -0.14));
    scene.add(lock);

    cornerMeshes[c.key] = { lc, lcMat, lock, lockMat, def: c };
  }

  // --- ROLLING X-RAY ISO CONTAINER + 3D SLIDING CARGO CRATES ---
  const containerPivot = new T.Group();
  containerPivot.position.set(-0.55, 1.12, 0);
  scene.add(containerPivot);

  const contL = 5.7, contH = 2.34, contW = 2.26;

  // Solid blue steel frame beams (12 edges of the ISO container)
  const frameMat = new T.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4, metalness: 0.35 });
  const beamT = 0.12;
  const addBeam = (x, y, z, sx, sy, sz) => {
    const m = new T.Mesh(new T.BoxGeometry(sx, sy, sz), frameMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    containerPivot.add(m);
  };
  // 4 longitudinal rails
  for (const sy of [0.06, contH - 0.06]) {
    for (const sz of [-contW / 2 + 0.06, contW / 2 - 0.06]) {
      addBeam(0, sy, sz, contL, beamT, beamT);
    }
  }
  // 4 vertical corner posts
  for (const sx of [-contL / 2 + 0.06, contL / 2 - 0.06]) {
    for (const sz of [-contW / 2 + 0.06, contW / 2 - 0.06]) {
      addBeam(sx, contH / 2, sz, beamT, contH, beamT);
    }
  }
  // 4 lateral crossbeams
  for (const sx of [-contL / 2 + 0.06, contL / 2 - 0.06]) {
    for (const sy of [0.06, contH - 0.06]) {
      addBeam(sx, sy, 0, beamT, beamT, contW);
    }
  }

  // Container wooden floor deck
  const floorDeck = new T.Mesh(
    new T.BoxGeometry(contL - 0.12, 0.08, contW - 0.12),
    new T.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.85 })
  );
  floorDeck.position.set(0, 0.06, 0);
  floorDeck.receiveShadow = true;
  containerPivot.add(floorDeck);

  // Crystal-clear translucent blue X-ray walls (depthWrite: false prevents ANY sorting glitches!)
  const glassWallMat = new T.MeshStandardMaterial({
    color: 0x3b82f6,
    transparent: true,
    opacity: 0.16,
    roughness: 0.2,
    depthWrite: false,
    side: T.DoubleSide
  });
  const glassShell = new T.Mesh(new T.BoxGeometry(contL - 0.04, contH - 0.04, contW - 0.04), glassWallMat);
  glassShell.position.set(0, contH / 2, 0);
  containerPivot.add(glassShell);

  // GNSS White Dome on container roof
  const gnssMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
  const gnssDome = new T.Mesh(new T.SphereGeometry(0.24, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), gnssMat);
  gnssDome.position.set(-1.3, contH + 0.02, 0);
  containerPivot.add(gnssDome);

  // IMU Sensor Chip (center floor of container)
  const imuMat = new T.MeshStandardMaterial({ color: 0x6366f1, roughness: 0.4 });
  const imuBox = new T.Mesh(new T.BoxGeometry(0.28, 0.12, 0.28), imuMat);
  imuBox.position.set(0, 0.14, 0);
  containerPivot.add(imuBox);

  // 3D Sliding Cargo Crates Group
  const cargoGroup = new T.Group();
  containerPivot.add(cargoGroup);

  const crate1 = createCrateMesh(T, 1.18, 0.86, 0.96);
  crate1.position.set(-0.66, 0.53, 0);
  const crate2 = createCrateMesh(T, 1.18, 0.86, 0.96);
  crate2.position.set(0.66, 0.53, 0);
  const crate3 = createCrateMesh(T, 1.26, 0.78, 0.92);
  crate3.position.set(0, 1.36, 0);
  cargoGroup.add(crate1, crate2, crate3);

  // 3D Center of Gravity (CoG) Glowing Sphere + Vertical Plumb Line
  const cogMat = new T.MeshStandardMaterial({ color: 0x16a34a, emissive: 0x16a34a, emissiveIntensity: 0.5 });
  const cogSphere = new T.Mesh(new T.SphereGeometry(0.18, 16, 16), cogMat);
  containerPivot.add(cogSphere);

  const plumbGeo = new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0, 0), new T.Vector3(0, 1, 0)]);
  const plumbLine = new T.Line(plumbGeo, new T.LineBasicMaterial({ color: 0x16a34a }));
  containerPivot.add(plumbLine);

  engine = {
    T,
    wrapper,
    renderer,
    scene,
    camera,
    roadSegments,
    asphaltMat,
    ballastMat,
    trees,
    curveSign,
    truckGroup,
    railGroup,
    truckWheels,
    railWheelsLeft,
    railWheelsRight,
    espMat,
    pwrMat,
    gnssMat,
    imuMat,
    beaconMat,
    brakeMat,
    frameMat,
    cornerMeshes,
    containerPivot,
    cargoGroup,
    crates: [crate1, crate2, crate3],
    cogSphere,
    cogMat,
    plumbLine
  };
}

function projectTo2D(worldVec3, camera, w, h) {
  const v = worldVec3.clone().project(camera);
  if (v.z > 1) return null;
  return {
    sx: (v.x * 0.5 + 0.5) * w,
    sy: (-v.y * 0.5 + 0.5) * h
  };
}

function drawBadge2D(ctx, sx, sy, text, bgColor, isPulse = false, pulse = 0) {
  ctx.save();
  if (isPulse) {
    ctx.beginPath();
    ctx.arc(sx, sy, 8 + pulse * 6, 0, Math.PI * 2);
    ctx.fillStyle = bgColor + '55';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(sx, sy, 5, 0, Math.PI * 2);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  const tw = ctx.measureText(text).width;
  const px = sx - tw / 2 - 8;
  const py = sy - 27;

  ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(px, py, tw + 16, 20, 999);
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, sx, py + 10);
  ctx.restore();
}

/**
 * Main 60 FPS Render Entry Point
 */
export function render3DVehicleCanvas(canvas, state, params, animPhase, dtSec = 0.016, isPlaying = true) {
  // Smooth camera & physics interpolation
  const camRate = Math.min(1, dtSec * 8);
  camera3D.yaw = lerp(camera3D.yaw, camera3D.targetYaw, camRate);
  camera3D.pitch = lerp(camera3D.pitch, camera3D.targetPitch, camRate);
  camera3D.distance = lerp(camera3D.distance, camera3D.targetDistance, camRate);

  const smoothRate = Math.min(1, dtSec * 8.5);
  if (!vis.initialized || Math.abs(state.distTraveled - vis.dist) > 25) {
    vis.initialized = true;
    vis.dist = state.distTraveled;
    vis.rollDeg = state.rollDeg;
    vis.xCG = state.cog.xCG;
    vis.yCG = state.cog.yCG;
    vis.hCG = state.rls.hCG;
    vis.unloading = state.railStability.unloadingRatio;
    vis.speedMs = state.speedMs;
  } else {
    if (isPlaying) {
      vis.dist += state.speedMs * dtSec;
      vis.dist = lerp(vis.dist, state.distTraveled, 0.12);
    }
    vis.rollDeg = lerp(vis.rollDeg, state.rollDeg, smoothRate);
    vis.xCG = lerp(vis.xCG, state.cog.xCG, smoothRate);
    vis.yCG = lerp(vis.yCG, state.cog.yCG, smoothRate);
    vis.hCG = lerp(vis.hCG, state.rls.hCG, smoothRate);
    vis.unloading = lerp(vis.unloading, state.railStability.unloadingRatio, smoothRate);
    vis.speedMs = lerp(vis.speedMs, state.speedMs, smoothRate);
  }

  // Wait for Three.js module if still loading
  if (!THREE) {
    const { ctx, w, h } = setupHiDPI(canvas);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#334155';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      threeLoadFailed ? 'Mode WebGL 3D memerlukan akses CDN Three.js.' : 'Memuat Engine 3D WebGL...',
      w / 2,
      h / 2
    );
    return;
  }

  if (!engine) {
    initThreeEngine(canvas);
  }

  const {
    T,
    wrapper,
    renderer,
    scene,
    camera,
    roadSegments,
    asphaltMat,
    ballastMat,
    trees,
    curveSign,
    truckGroup,
    railGroup,
    truckWheels,
    railWheelsLeft,
    railWheelsRight,
    espMat,
    pwrMat,
    gnssMat,
    imuMat,
    beaconMat,
    brakeMat,
    frameMat,
    cornerMeshes,
    containerPivot,
    cargoGroup,
    crates,
    cogSphere,
    cogMat,
    plumbLine
  } = engine;

  // Resize WebGL & HUD overlay cleanly
  const rect = wrapper.getBoundingClientRect();
  const w = Math.max(200, Math.round(rect.width));
  const h = Math.max(200, Math.round(rect.height));
  if (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio()) ||
      renderer.domElement.height !== Math.round(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // Update Orbit Camera Position
  const lookAt = new T.Vector3(0.4, 1.55, 0);
  const camX = lookAt.x + camera3D.distance * Math.cos(camera3D.pitch) * Math.cos(camera3D.yaw);
  const camY = lookAt.y + camera3D.distance * Math.sin(camera3D.pitch);
  const camZ = lookAt.z + camera3D.distance * Math.cos(camera3D.pitch) * Math.sin(camera3D.yaw);
  camera.position.set(camX, Math.max(0.8, camY), camZ);
  camera.lookAt(lookAt);

  const isRail = state.mode === 'RAIL';
  const isWarning = state.decision.level !== 'NORMAL';
  const isShifted = state.tinyml.className === 'Cargo Shifting';
  const blink = Math.sin(animPhase * 11) > 0;
  const pulse = 0.5 + 0.5 * Math.sin(animPhase * 7);
  const statusHex = getStatusHex(state.decision.level);

  // Toggle Truck vs Railway model
  truckGroup.visible = !isRail;
  railGroup.visible = isRail;

  // Dynamic 3D Curving Road / Railway
  const curveK = !state.lookAhead.isStraight
    ? Math.min(0.025, 1.9 / Math.max(55, state.lookAhead.minRadius))
    : 0;
  const roadZ = (x) => (x > 3.5 ? -(x - 3.5) * (x - 3.5) * curveK : 0);
  const roadSlope = (x) => (x > 3.5 ? -2 * (x - 3.5) * curveK : 0);

  const scroll = (vis.dist * 1.1) % 2.0;
  for (const seg of roadSegments) {
    const x = -14 + seg.idx * 2.0 - scroll;
    seg.group.position.set(x, 0, roadZ(x));
    seg.group.rotation.y = -Math.atan(roadSlope(x));
    seg.slab.material = isRail ? ballastMat : asphaltMat;
    seg.dash.visible = !isRail;
    seg.edgeL.visible = !isRail;
    seg.edgeR.visible = !isRail;
    seg.railSub.visible = isRail;
  }

  // Parallax Trees
  const treeSpan = 54;
  for (const tr of trees) {
    let x = ((tr.baseOffset - vis.dist * 1.1) % treeSpan + treeSpan) % treeSpan - 18;
    const zBase = roadZ(x) + tr.side * 5.2;
    tr.group.position.set(x, 0, zBase);
  }

  // Upcoming Curve Sign in 3D
  if (!state.lookAhead.isStraight) {
    curveSign.visible = true;
    const sx = 8.5 + Math.min(8, state.lookAhead.distToCurve * 0.05);
    curveSign.position.set(sx, 0, roadZ(sx) + 3.4);
  } else {
    curveSign.visible = false;
  }

  // Spin 3D Wheels
  const spin = -vis.dist * 2.0;
  for (const wh of truckWheels) wh.rotation.z = spin;
  const railLift = isRail && vis.unloading >= 0.40 ? Math.min(0.26, (vis.unloading - 0.35) * 0.55) : 0;
  for (const wh of railWheelsLeft) {
    wh.rotation.z = spin;
    wh.position.y = 0.52 + railLift;
  }
  for (const wh of railWheelsRight) {
    wh.rotation.z = spin;
  }

  // Lights & Beacons
  beaconMat.color.setHex(isWarning ? statusHex : 0xf59e0b);
  beaconMat.emissive.setHex(isWarning && blink ? statusHex : 0x000000);
  beaconMat.emissiveIntensity = isWarning && blink ? 1.5 : 0;

  brakeMat.emissive.setHex(isWarning ? 0xef4444 : 0x000000);
  brakeMat.emissiveIntensity = isWarning ? 1.2 : 0;

  // Hardware Highlight Colors (when user clicks a hardware card below!)
  const hi = camera3D.highlightedHw;
  espMat.color.setHex(hi === 'esp32' ? 0xf59e0b : 0x0ea5e9);
  pwrMat.color.setHex(hi === 'power' ? 0xf59e0b : 0x475569);
  gnssMat.color.setHex(hi === 'gnss' ? 0xf59e0b : 0xffffff);
  imuMat.color.setHex(hi === 'imu' ? 0xf59e0b : 0x6366f1);

  // 4 Corner Load Cells & Twist-Locks
  for (const [key, obj] of Object.entries(cornerMeshes)) {
    const locked = !!state.locks[key];
    const isFault = state.rawForces[key] <= 10;

    obj.lcMat.color.setHex(isFault ? 0x7c3aed : hi === 'loadcell' ? 0xf59e0b : 0x64748b);
    obj.lockMat.color.setHex(!locked ? 0xdc2626 : hi === 'hall' ? 0xf59e0b : 0x16a34a);
    obj.lockMat.emissive.setHex(!locked && blink ? 0xef4444 : 0x000000);
    // Physically swing open the twist-lock latch when unlocked!
    obj.lock.rotation.x = locked ? 0 : (obj.def.z > 0 ? 0.65 : -0.65);
    obj.lock.position.y = locked ? 1.28 : 1.38 + pulse * 0.06;
  }

  // Roll the 3D ISO Container & Slide the 3D Cargo Crates inside!
  const rollRad = Math.max(-0.34, Math.min(0.34, (vis.rollDeg * Math.PI) / 180));
  containerPivot.rotation.x = rollRad;
  frameMat.color.setHex(state.decision.level === 'NORMAL' ? 0x1d4ed8 : statusHex);

  const shiftX3D = Math.max(-1.3, Math.min(1.3, -vis.xCG * 1.9));
  const shiftZ3D = Math.max(-0.56, Math.min(0.56, vis.yCG * 1.45));
  cargoGroup.position.set(shiftX3D, 0, shiftZ3D);
  for (const cr of crates) {
    cr.userData.bodyMat.color.setHex(isShifted ? 0xf97316 : 0xf59e0b);
  }

  // Update 3D CoG Sphere & Plumb Line
  const cgH = Math.max(0.45, Math.min(2.05, vis.hCG * 0.78));
  cogSphere.position.set(shiftX3D, cgH, shiftZ3D);
  cogMat.color.setHex(statusHex);
  cogMat.emissive.setHex(statusHex);

  const posAttr = plumbLine.geometry.attributes.position;
  posAttr.setXYZ(0, shiftX3D, 0.1, shiftZ3D);
  posAttr.setXYZ(1, shiftX3D, cgH, shiftZ3D);
  posAttr.needsUpdate = true;
  plumbLine.material.color.setHex(statusHex);

  // Render True WebGL 3D Scene!
  renderer.render(scene, camera);

  // --- RENDER CRISP 2D HUD OVERLAY ON TOP ---
  const { ctx } = setupHiDPI(canvas);
  ctx.clearRect(0, 0, w, h);

  // Project all 7 IoT Hardware Hotspots for interactive click & highlight
  const hwPositions = {
    gnss: new T.Vector3(-1.85, 3.65, 0),
    hall: new T.Vector3(2.05, 1.45, 1.25),
    loadcell: new T.Vector3(-3.15, 1.15, 1.15),
    esp32: new T.Vector3(1.5, 0.75, 1.25),
    imu: new T.Vector3(-0.55, 1.35, 0),
    power: new T.Vector3(1.5, 0.75, -1.25),
    cabin: new T.Vector3(isRail ? 3.8 : 4.1, isRail ? 1.5 : 2.55, 0.45)
  };

  lastProjectedPins = [];
  for (const item of HARDWARE_CATALOG) {
    const pos = hwPositions[item.id];
    const proj = projectTo2D(pos, camera, w, h);
    if (!proj) continue;
    lastProjectedPins.push({ id: item.id, sx: proj.sx, sy: proj.sy, item });
  }

  // Draw clean clickable numbered hotspot dots (so users can click any IoT part right on the 3D model!)
  for (const p of lastProjectedPins) {
    const isHi = hi === p.id;
    if (!camera3D.showPins && !isHi) continue;

    ctx.save();
    if (isHi) {
      // Pulsing golden/blue target ring + clear callout tag when selected!
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 14 + pulse * 8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Leader line + crisp callout label pointing to exact mounting spot
      const labelY = Math.max(48, p.sy - 36);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy - 11);
      ctx.lineTo(p.sx, labelY + 10);
      ctx.stroke();

      ctx.font = '800 11.5px system-ui, -apple-system, sans-serif';
      const labelTxt = `📍 ${p.item.name}`;
      const tw = ctx.measureText(labelTxt).width;
      const boxW = tw + 18;
      const boxX = Math.max(10, Math.min(w - boxW - 10, p.sx - boxW / 2));

      ctx.shadowColor = 'rgba(15, 23, 42, 0.28)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(boxX, labelY - 12, boxW, 24, 999);
      ctx.fill();
      ctx.shadowColor = 'transparent';

      ctx.fillStyle = '#fef3c7';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelTxt, boxX + boxW / 2, labelY);
    } else {
      // Compact, clean numbered circular pin (uncluttered!)
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 9.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.item.short, p.sx, p.sy + 0.5);
    }
    ctx.restore();
  }

  // Active Hazard Callouts (Always shown clearly when an incident occurs)
  if (!state.twistLock.allLocked) {
    const first = state.twistLock.unlockedCorners[0];
    const cm = cornerMeshes[first.toLowerCase()];
    if (cm) {
      const proj = projectTo2D(new T.Vector3(cm.def.x, 1.65, cm.def.z), camera, w, h);
      if (proj) drawBadge2D(ctx, proj.sx, proj.sy, `🔓 TWIST-LOCK ${first} TERBUKA!`, '#dc2626', true, pulse);
    }
  }
  if (isShifted) {
    const proj = projectTo2D(new T.Vector3(-0.55 + shiftX3D, 3.2, shiftZ3D), camera, w, h);
    if (proj) drawBadge2D(ctx, proj.sx, proj.sy, '⚠ MUATAN BERGESER!', '#ea580c', true, pulse);
  }
  if (state.rawForces.rl <= 10) {
    const proj = projectTo2D(new T.Vector3(-3.15, 1.65, -1.06), camera, w, h);
    if (proj) drawBadge2D(ctx, proj.sx, proj.sy, '⚡ LOAD CELL RL PUTUS!', '#7c3aed', true, pulse);
  }
  if (!state.commHealth.heartbeatOk || !state.commHealth.checksumOk) {
    const proj = projectTo2D(new T.Vector3(2.35, 2.3, 0), camera, w, h);
    if (proj) drawBadge2D(ctx, proj.sx, proj.sy, '✕ SINYAL ESP-NOW PUTUS!', '#7c3aed', true, pulse);
  }

  // Clean Top-Left Mode Pill
  ctx.font = '700 11px system-ui, sans-serif';
  const modeText = !state.mqttOnline
    ? '💾 OFFLINE-FIRST (microSD)'
    : isRail
      ? '🚂 3D KERETA BARANG'
      : '🚚 3D TRUK KONTAINER';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.strokeStyle = !state.mqttOnline ? '#d97706' : '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(12, 12, 186, 26, 999);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = !state.mqttOnline ? '#b45309' : '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(modeText, 22, 25);

  // Clean Top-Right Curve Pill
  if (!state.lookAhead.isStraight) {
    const curveTxt = `↺ Tikungan R=${Math.round(state.lookAhead.minRadius)}m (${Math.round(state.lookAhead.distToCurve)}m)`;
    const tw = ctx.measureText(curveTxt).width + 20;
    ctx.fillStyle = state.truckStability.psi >= 1.0 ? '#dc2626' : '#d97706';
    ctx.beginPath();
    ctx.roundRect(w - tw - 12, 12, tw, 26, 999);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(curveTxt, w - tw / 2 - 12, 25);
  }

  // Bottom-Right Live Telemetry Strip
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  const footerTxt = `Geser: Putar 3D · Scroll: Zoom · Roll ${vis.rollDeg.toFixed(1)}° · h_CG ${vis.hCG.toFixed(2)}m`;
  const fw = ctx.measureText(footerTxt).width + 18;
  ctx.beginPath();
  ctx.roundRect(w - fw - 10, h - 28, fw, 20, 999);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(footerTxt, w - fw / 2 - 10, h - 18);
}

/**
 * 2. Real-Time Sensor Signal Oscilloscope (used inside collapsible Technical Details)
 */
export function renderOscilloscopeCanvas(canvas, history) {
  const { ctx, w, h } = setupHiDPI(canvas);
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const y = (h / 4) * i;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  if (!history || history.length < 2) return;

  const padTop = 22;
  const padBot = 10;
  const plotH = h - padTop - padBot;
  const maxForceKn = 110;

  const series = [
    { key: 'fl', color: '#2563eb', label: 'FL' },
    { key: 'fr', color: '#16a34a', label: 'FR' },
    { key: 'rl', color: '#d97706', label: 'RL' },
    { key: 'rr', color: '#dc2626', label: 'RR' }
  ];

  for (const s of series) {
    ctx.beginPath();
    for (let i = 0; i < history.length; i++) {
      const x = (i / Math.max(1, history.length - 1)) * w;
      const val = Math.max(0, Math.min(maxForceKn, history[i][s.key]));
      const y = padTop + plotH * (1 - val / maxForceKn);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  ctx.font = '700 10.5px ui-monospace, monospace';
  ctx.textAlign = 'left';
  let lx = 10;
  for (const s of series) {
    ctx.fillStyle = s.color;
    ctx.fillText(`● ${s.label}`, lx, 14);
    lx += 42;
  }
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'right';
  ctx.fillText('Gaya 4 Sudut (kN)', w - 10, 14);
}
