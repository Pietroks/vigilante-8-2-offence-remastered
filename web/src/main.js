import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ArenaCombatSystem, WEAPONS_DB, MAX_WEAPON_SLOTS } from "./arenaCombat.js";

// ---------------------------------------------------------------------------
// Scene, Camera & Renderer Setup
// ---------------------------------------------------------------------------
const container = document.getElementById("viewport");
const loadingEl = document.getElementById("loading");

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.15, 1800);
camera.position.set(5.4, 2.7, 6.2);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

// Post-Processing Composer for Remaster HD (UnrealBloom + ACES Output)
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.24, // strength: subtle cinematic glow on HDR plasma thrusters & peak chrome glints
  0.42, // radius
  1.08  // threshold: keep clearcoat paint crisp; bloom only true HDR plasma & sun glints
);
composer.addPass(bloomPass);
const outputPass = new OutputPass();
composer.addPass(outputPass);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 2.2;
controls.maxDistance = 18;
controls.maxPolarAngle = Math.PI * 0.485;
controls.target.set(0, 0.9, 0);

// ---------------------------------------------------------------------------
// Procedural Environment Reflection Map (Desert Sunset / Studio / Neon)
// ---------------------------------------------------------------------------
const pmrem = new THREE.PMREMGenerator(renderer);

function buildProceduralEnv(preset) {
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(40, 32, 24);
  const colors = {
    sunset: { top: "#243b66", horizon: "#d4854a", bottom: "#272226", sun: "#fff0cc" },
    studio: { top: "#232c3d", horizon: "#7888a6", bottom: "#161a24", sun: "#ffffff" },
    night:  { top: "#070914", horizon: "#241744", bottom: "#080b12", sun: "#27d3c6" },
  }[preset];

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uTop: { value: new THREE.Color(colors.top) },
      uHorizon: { value: new THREE.Color(colors.horizon) },
      uBottom: { value: new THREE.Color(colors.bottom) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop, uHorizon, uBottom;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = h >= 0.0
          ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(uHorizon, uBottom, pow(clamp(-h, 0.0, 1.0), 0.45));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(geo, mat));

  // High-contrast overhead automotive showroom softbox strips + sun disc for dramatic chrome & clearcoat reflections!
  const addPanel = (w, h, color, intensity, pos) => {
    const c = new THREE.Color(color).multiplyScalar(intensity);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    p.position.set(pos[0], pos[1], pos[2]);
    p.lookAt(0, 0, 0);
    envScene.add(p);
  };
  // Bright overhead garage LED strips
  addPanel(26, 2.4, "#ffffff", 2.4, [0, 18, 8]);
  addPanel(26, 2.4, "#e8f2ff", 2.0, [0, 18, -8]);
  // Strong key sunset/studio softbox
  addPanel(16, 7, colors.sun, 3.2, [18, 11, 16]);
  // Cool side rim strip (creates sweeping specular curve across doors/fenders!)
  addPanel(22, 3.2, preset === "night" ? "#ff4d94" : "#8ec5ff", 2.2, [-20, 6, -6]);
  // Low horizon bounce strip
  addPanel(20, 2.5, preset === "sunset" ? "#ff9234" : "#567090", 1.5, [14, 2.5, -18]);

  const rt = pmrem.fromScene(envScene, 0.02);
  geo.dispose();
  mat.dispose();
  return rt.texture;
}

// ---------------------------------------------------------------------------
// Lighting & Stylized Garage Turntable Platform
// ---------------------------------------------------------------------------
const hemiLight = new THREE.HemisphereLight(0xffdcb8, 0x2d2420, 0.75);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xffe0b2, 2.6);
keyLight.position.set(8, 11, 7);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 35;
const d = 8.5;
keyLight.shadow.camera.left = -d;
keyLight.shadow.camera.right = d;
keyLight.shadow.camera.top = d;
keyLight.shadow.camera.bottom = -d;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x5ec8ff, 1.25);
rimLight.position.set(-9, 5, -8);
scene.add(rimLight);

const underFill = new THREE.PointLight(0xff7722, 1.1, 14);
underFill.position.set(0, 0.6, 4.5);
scene.add(underFill);

// Procedural Asphalt + Racing Ring Texture for Turntable Floor
function createGarageFloor() {
  const group = new THREE.Group();

  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#1b1e27";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle asphalt grain
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 22 + Math.floor(Math.random() * 22);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Concentric garage turntable rings
  ctx.strokeStyle = "rgba(255, 140, 43, 0.55)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(256, 256, 232, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.arc(256, 256, 216, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center crosshair
  ctx.strokeStyle = "rgba(39, 211, 198, 0.22)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(256, 40);
  ctx.lineTo(256, 472);
  ctx.moveTo(40, 256);
  ctx.lineTo(472, 256);
  ctx.stroke();

  const floorTex = new THREE.CanvasTexture(canvas);
  floorTex.colorSpace = THREE.SRGBColorSpace;
  floorTex.anisotropy = 8;

  const discGeo = new THREE.CylinderGeometry(6.2, 6.5, 0.24, 64);
  const discMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.72,
    metalness: 0.15,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.y = -0.12;
  disc.receiveShadow = true;
  group.add(disc);

  // Outer infinite ground plane
  const groundGeo = new THREE.PlaneGeometry(140, 140);
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x11141c,
    roughness: 0.92,
    metalness: 0.05,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.245;
  ground.receiveShadow = true;
  group.add(ground);

  return { group, disc };
}

const turntableGroup = new THREE.Group();
scene.add(turntableGroup);

const floorObj = createGarageFloor();
turntableGroup.add(floorObj.group);

// Soft feathered Contact Shadow / Ground AO disc directly beneath the vehicle
function createContactShadow() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 124);
  g.addColorStop(0.0, "rgba(0, 0, 0, 0.82)");
  g.addColorStop(0.55, "rgba(0, 0, 0, 0.48)");
  g.addColorStop(0.82, "rgba(0, 0, 0, 0.14)");
  g.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.92,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.008;
  return mesh;
}
const contactShadow = createContactShadow();
turntableGroup.add(contactShadow);

const vehicleAnchor = new THREE.Group();
turntableGroup.add(vehicleAnchor);

// Arena Scene Group (Meteor Crater — Route 40, Arizona)
const arenaGroup = new THREE.Group();
arenaGroup.visible = false;
scene.add(arenaGroup);

const arenaWorldGroup = new THREE.Group();
arenaGroup.add(arenaWorldGroup);

const arenaCarRoot = new THREE.Group();
arenaGroup.add(arenaCarRoot);

const arenaCarPivot = new THREE.Group();
arenaCarRoot.add(arenaCarPivot);

const arenaContactShadow = createContactShadow();
arenaContactShadow.position.y = 0.08;
arenaCarRoot.add(arenaContactShadow);

const arenaSunLight = new THREE.DirectionalLight(0xfff1d4, 2.95);
arenaSunLight.castShadow = true;
arenaSunLight.shadow.mapSize.set(2048, 2048);
arenaSunLight.shadow.camera.near = 10;
arenaSunLight.shadow.camera.far = 380;
const sFrust = 78;
arenaSunLight.shadow.camera.left = -sFrust;
arenaSunLight.shadow.camera.right = sFrust;
arenaSunLight.shadow.camera.top = sFrust;
arenaSunLight.shadow.camera.bottom = -sFrust;
arenaSunLight.shadow.bias = -0.0006;
arenaSunLight.shadow.normalBias = 0.04;
arenaSunLight.visible = false;
scene.add(arenaSunLight);
scene.add(arenaSunLight.target);

// Environment Presets
const ENV_CONFIGS = {
  sunset: {
    bg: 0x181720,
    fog: 0x181720,
    keyColor: 0xfff0db,
    keyInt: 2.75,
    rimColor: 0x7ac0ff,
    rimInt: 1.45,
    hemiSky: 0xffe8cc,
    hemiGnd: 0x2a252a,
    fillColor: 0xffa666,
    fillInt: 0.42,
  },
  studio: {
    bg: 0x131722,
    fog: 0x131722,
    keyColor: 0xffffff,
    keyInt: 2.55,
    rimColor: 0x99ccff,
    rimInt: 1.45,
    hemiSky: 0xdbe7ff,
    hemiGnd: 0x222632,
    fillColor: 0x62d2f5,
    fillInt: 0.48,
  },
  night: {
    bg: 0x070914,
    fog: 0x070914,
    keyColor: 0x70e4ff,
    keyInt: 2.1,
    rimColor: 0xff4d94,
    rimInt: 2.2,
    hemiSky: 0x4361ee,
    hemiGnd: 0x12091c,
    fillColor: 0xff7b00,
    fillInt: 0.85,
  },
};

const envCache = {};
let currentEnv = "sunset";

function applyEnvironment(preset) {
  currentEnv = preset;
  if (!envCache[preset]) {
    envCache[preset] = buildProceduralEnv(preset);
  }
  if (state.sceneMode === "arena") {
    applyArenaEnvironment();
    return;
  }
  const cfg = ENV_CONFIGS[preset];
  scene.background = new THREE.Color(cfg.bg);
  scene.fog = new THREE.FogExp2(cfg.fog, 0.022);
  scene.environment = state.renderMode === "remaster" ? envCache[preset] : null;
  keyLight.visible = true;
  rimLight.visible = true;
  underFill.visible = true;
  arenaSunLight.visible = false;
  keyLight.color.setHex(cfg.keyColor);
  keyLight.intensity = state.renderMode === "remaster" ? cfg.keyInt : 1.75;
  rimLight.color.setHex(cfg.rimColor);
  rimLight.intensity = state.renderMode === "remaster" ? cfg.rimInt : 0.25;
  hemiLight.color.setHex(cfg.hemiSky);
  hemiLight.groundColor.setHex(cfg.hemiGnd);
  hemiLight.intensity = state.renderMode === "remaster" ? 0.75 : 1.1;
  underFill.color.setHex(cfg.fillColor);
  underFill.intensity = state.renderMode === "remaster" ? cfg.fillInt : 0.0;
}

// ---------------------------------------------------------------------------
// App State & GLTF Vehicle Loader
// ---------------------------------------------------------------------------
const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const modelCache = new Map();
const arenaAssetCache = new Map();

const state = {
  manifest: null,
  sceneMode: "garage", // "garage" | "arena"
  vehicleIdx: 0,
  variant: "upgraded", // "stock" | "upgraded"
  renderMode: "remaster", // "remaster" | "ps1"
  turntable: true,
  spinWheels: true,
  wireframe: false,
  crispTextures: false,
  currentRoot: null,
  wheelNodes: [],
  frontWheelNodes: [],
  animGroups: [], // { kind: "tread"|"fx", frames: Object3D[] }
  thrusterUniforms: [],
  thrusterSparks: [],
  thrusterLight: null,
  hasThrusters: false,
};

const arenaState = {
  meta: null,
  loadedQuality: null,
  skyMesh: null,
  skyTexCache: {},
  pickups: [],
  cameraMode: "chase", // "chase" | "free"
  keys: Object.create(null),
  mouseFire: false,
  prevGpWep: 0,
  prevGpSpec: false,
  car: {
    x: -97.0,
    y: -8.88,
    z: -54.2,
    vx: 0,
    vz: 0,
    vy: 0,
    yaw: -1.149,
    speed: 0,
    steer: 0,
    grounded: true,
    pitch: 0,
    roll: 0,
    dustCd: 0,
  },
  chasePos: new THREE.Vector3(),
  chaseLook: new THREE.Vector3(),
  chaseInit: false,
  carRadius: 2.2,
};

// ---------------------------------------------------------------------------
// Volumetric 3D Plasma Thruster FX (Palomino XIII & Grubb Dual Loader Stock)
// ---------------------------------------------------------------------------
function createPlasmaPlumeMaterial(theme) {
  const isCyan = theme === "cyan";
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uCore: { value: new THREE.Color(isCyan ? 0xe8ffff : 0xfff5c0) },
      uMid: { value: new THREE.Color(isCyan ? 0x1ee0ff : 0xff8c1a) },
      uOuter: { value: new THREE.Color(isCyan ? 0x0b4dff : 0xd92600) },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec3 p = position;
        float tip = 1.0 - uv.y;
        float wobble = sin(uTime * 28.0 + position.y * 14.0 + atan(position.z, position.x) * 3.0) * 0.045 * tip;
        p.x += normal.x * wobble;
        p.z += normal.z * wobble;
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCore, uMid, uOuter;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        // vUv.y = 1 at nozzle mouth, 0 at bottom tip
        float y = vUv.y;
        float fresnel = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.25);

        // High-speed downward scrolling plasma streaks
        float angle = vUv.x * 6.2831853;
        float flow = y * 10.0 + uTime * 22.0;
        float streaks = 0.55 + 0.45 * sin(angle * 4.0 + flow) * cos(angle * 7.0 - flow * 1.35);

        // Mach shock diamond compression rings along the jet axis
        float mach = pow(0.5 + 0.5 * sin(y * 19.0 + uTime * 12.0), 2.4);

        // Smooth fade at both tip and extreme nozzle rim
        float tipFade = smoothstep(0.0, 0.58, y);
        float topFade = smoothstep(1.0, 0.88, y);
        float flicker = 0.88 + 0.12 * sin(uTime * 43.0 + angle);

        float intensity = fresnel * tipFade * (0.65 + 0.35 * topFade) * (0.68 + 0.32 * streaks) * flicker;
        float coreHot = clamp(y * 0.9 + mach * 0.45 * fresnel, 0.0, 1.0);

        vec3 col = mix(uOuter, uMid, smoothstep(0.1, 0.55, coreHot));
        col = mix(col, uCore, smoothstep(0.55, 0.95, coreHot));
        float alpha = clamp(intensity * 1.15, 0.0, 0.95);
        gl_FragColor = vec4(col * (1.2 + mach * 0.6), alpha);
      }
    `,
  });
}

function createFloorWashMaterial(theme) {
  const isCyan = theme === "cyan";
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uInner: { value: new THREE.Color(isCyan ? 0x9ef9ff : 0xffd27d) },
      uOuter: { value: new THREE.Color(isCyan ? 0x1070ff : 0xff4500) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uInner, uOuter;
      varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        if (r > 1.0) discard;
        float core = exp(-r * r * 5.2);
        float ripple = pow(0.5 + 0.5 * sin(r * 16.0 - uTime * 16.0), 2.0) * smoothstep(1.0, 0.25, r) * smoothstep(0.05, 0.3, r);
        float flicker = 0.85 + 0.15 * sin(uTime * 34.0);
        vec3 col = mix(uOuter, uInner, clamp(core * 1.2, 0.0, 1.0));
        float alpha = clamp((core * 0.72 + ripple * 0.34) * flicker, 0.0, 0.85);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function attachThrusterFX(markerNode, theme) {
  const isCyan = theme === "cyan";
  const nozzleY = Math.max(markerNode.position.y, 0.45);
  const plumeH = Math.min(Math.max(nozzleY * 0.92, 0.48), 0.88);
  const rTop = isCyan ? 0.23 : 0.30;
  const rBot = isCyan ? 0.09 : 0.14;

  // 1) Outer volumetric plasma plume cone
  const outerGeo = new THREE.CylinderGeometry(rTop, rBot, plumeH, 24, 14, true);
  outerGeo.translate(0, -plumeH * 0.5, 0);
  const outerMat = createPlasmaPlumeMaterial(theme);
  state.thrusterUniforms.push(outerMat.uniforms.uTime);
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  markerNode.add(outerMesh);

  // 2) Brighter inner white-hot plasma spear
  const innerGeo = new THREE.CylinderGeometry(rTop * 0.55, rBot * 0.35, plumeH * 0.78, 16, 8, true);
  innerGeo.translate(0, -plumeH * 0.39, 0);
  const innerMat = createPlasmaPlumeMaterial(theme);
  innerMat.uniforms.uOuter.value.setHex(isCyan ? 0x60f4ff : 0xffc040);
  state.thrusterUniforms.push(innerMat.uniforms.uTime);
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  markerNode.add(innerMesh);

  // 3) Glowing circular exhaust core disc right inside nozzle mouth
  const coreDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rTop * 0.88, 20),
    new THREE.MeshBasicMaterial({
      color: isCyan ? 0xd8ffff : 0xfff0b0,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  coreDisc.rotation.x = Math.PI / 2;
  coreDisc.position.y = -0.01;
  markerNode.add(coreDisc);

  // 4) Ground plasma wash shock-ring directly on garage floor beneath this jet
  const washSize = isCyan ? 1.55 : 1.95;
  const washMat = createFloorWashMaterial(theme);
  state.thrusterUniforms.push(washMat.uniforms.uTime);
  const washMesh = new THREE.Mesh(new THREE.PlaneGeometry(washSize, washSize), washMat);
  washMesh.rotation.x = -Math.PI / 2;
  washMesh.position.y = -nozzleY + 0.025;
  markerNode.add(washMesh);

  // 5) Live downward plasma spark particles splashing outward at floor level
  const count = 20;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const angles = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = Math.random();
    angles[i] = Math.random() * Math.PI * 2;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const pMat = new THREE.PointsMaterial({
    color: isCyan ? 0x7df9ff : 0xffb347,
    size: isCyan ? 0.09 : 0.12,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pts = new THREE.Points(pGeo, pMat);
  markerNode.add(pts);
  state.thrusterSparks.push({ pts, phases, angles, drop: nozzleY - 0.04, rTop });
}

function upgradeToPhysicalMaterial(mat) {
  if (!mat || !mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) return mat;
  if (mat.userData && mat.userData.ps1Blend === "additive") return mat;

  const isGlass = Boolean(mat.userData && mat.userData.isGlass);
  const isWheel = Boolean(mat.userData && mat.userData.isWheel);
  const isTerrain = Boolean(mat.userData && mat.userData.isTerrain);
  const isRoad = Boolean(mat.userData && mat.userData.isRoad);
  const isChrome = !isGlass && !isTerrain && !isRoad && !mat.map && mat.metalness > 0.7;
  const isClearcoat = Boolean(mat.userData && mat.userData.clearcoat);

  // Smoked automotive glass: deep cool slate base + mirror-smooth 1.0 clearcoat Fresnel reflection
  const baseColor = isGlass ? new THREE.Color(0x283548) : mat.color.clone();
  const metalness = isGlass ? 0.16 : mat.metalness;
  const roughness = isGlass ? 0.05 : mat.roughness;

  const phys = new THREE.MeshPhysicalMaterial({
    name: mat.name,
    color: baseColor,
    map: mat.map,
    normalMap: mat.normalMap,
    normalScale: mat.normalScale ? mat.normalScale.clone() : new THREE.Vector2(1, 1),
    roughnessMap: mat.roughnessMap,
    metalnessMap: mat.metalnessMap,
    metalness,
    roughness,
    emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: mat.emissiveMap,
    emissiveIntensity: mat.emissiveIntensity,
    vertexColors: mat.vertexColors,
    transparent: mat.transparent,
    opacity: mat.opacity,
    alphaTest: mat.alphaTest,
    side: mat.side,
    polygonOffset: isRoad,
    polygonOffsetFactor: isRoad ? -2 : 0,
    polygonOffsetUnits: isRoad ? -2 : 0,
    clearcoat: isWheel || isTerrain || isRoad ? 0.0 : isGlass ? 1.0 : isChrome ? 0.85 : isClearcoat ? 0.92 : 0.22,
    clearcoatRoughness: isGlass ? 0.03 : isChrome ? 0.05 : isClearcoat ? 0.08 : 0.30,
    ior: isGlass ? 1.54 : 1.50,
    reflectivity: isGlass ? 1.0 : 0.88,
  });
  phys.userData = {
    ...mat.userData,
    origMetalness: metalness,
    origRoughness: roughness,
    isGlass,
    isWheel,
    isTerrain,
    isRoad,
    isChromeOrGlass: isChrome || isGlass,
  };
  mat.dispose();
  return phys;
}

function applyMaterialSettings(root, isArenaWorld = false) {
  if (!root) return;
  const isPS1 = state.renderMode === "ps1";
  const nearest = isPS1 || state.crispTextures;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  root.traverse((obj) => {
    if (!obj.isMesh) return;

    if (!isPS1) {
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(upgradeToPhysicalMaterial);
      } else {
        obj.material = upgradeToPhysicalMaterial(obj.material);
      }
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    let meshIsTerrain = false;
    let meshIsRoad = false;
    for (const mat of mats) {
      if (mat.userData && mat.userData.isTerrain) meshIsTerrain = true;
      if (mat.userData && mat.userData.isRoad) meshIsRoad = true;
      mat.wireframe = state.wireframe;
      if (meshIsRoad) {
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -2;
        mat.polygonOffsetUnits = -2;
      }

      // True PS1 additive blending for hover thrusters, flames & taillight glows
      if (mat.userData && mat.userData.ps1Blend === "additive") {
        mat.blending = THREE.AdditiveBlending;
        mat.transparent = true;
        mat.opacity = 0.72;
        mat.depthWrite = false;
        if (mat.emissive) mat.emissive.setRGB(0.08, 0.12, 0.18);
        obj.castShadow = false;
      }

      if (mat.isMeshStandardMaterial) {
        if (mat.userData.origMetalness === undefined) {
          mat.userData.origMetalness = mat.metalness;
          mat.userData.origRoughness = mat.roughness;
        }
        if (isPS1) {
          mat.metalness = 0.0;
          mat.roughness = 0.96;
          mat.envMapIntensity = 0.0;
          if (mat.isMeshPhysicalMaterial) mat.clearcoat = 0.0;
        } else {
          mat.metalness = mat.userData.origMetalness;
          mat.roughness = mat.userData.origRoughness;
          const isGlossy = Boolean(mat.userData.clearcoat) || Boolean(mat.userData.isChromeOrGlass) || mat.userData.origMetalness > 0.6;
          mat.envMapIntensity = mat.userData.isTerrain
            ? 0.45
            : mat.userData.isRoad
            ? 0.62
            : mat.userData.isGlass
            ? 1.45
            : mat.userData.isWheel
            ? 1.25
            : mat.userData.isChromeOrGlass
            ? 1.85
            : isGlossy
            ? 1.48
            : isArenaWorld
            ? 0.75
            : 1.05;
        }
      }

      for (const texKey of ["map", "normalMap", "roughnessMap", "metalnessMap"]) {
        const tex = mat[texKey];
        if (!tex) continue;
        if (texKey === "map") {
          tex.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
          tex.minFilter = nearest ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
        }
        tex.anisotropy = nearest ? 1 : Math.min(maxAniso, 16);
        tex.needsUpdate = true;
      }
      mat.needsUpdate = true;
    }

    if (meshIsRoad || meshIsTerrain) {
      obj.castShadow = false;
      obj.receiveShadow = !isPS1;
    } else if (!obj.material?.userData?.ps1Blend) {
      obj.castShadow = !isPS1;
      obj.receiveShadow = !isPS1;
    }
  });
}

function applyRenderMode(reloadModel = true) {
  const isPS1 = state.renderMode === "ps1";
  container.classList.toggle("ps1-pixelated", isPS1);
  if (isPS1) {
    const scale = 240 / Math.max(window.innerHeight, 240);
    renderer.setPixelRatio(Math.max(scale, 0.22));
    renderer.shadowMap.enabled = false;
    renderer.toneMappingExposure = 1.0;
    contactShadow.visible = false;
    arenaContactShadow.visible = false;
  } else {
    const pr = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(pr);
    renderer.shadowMap.enabled = true;
    renderer.toneMappingExposure = state.sceneMode === "arena" ? 1.12 : 1.16;
    composer.setPixelRatio(pr);
    composer.setSize(window.innerWidth, window.innerHeight);
    bloomPass.resolution.set(window.innerWidth, window.innerHeight);
    contactShadow.visible = true;
    arenaContactShadow.visible = true;
  }
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  applyEnvironment(currentEnv);

  document.getElementById("btn-mode-remaster").classList.toggle("active", !isPS1);
  document.getElementById("btn-mode-ps1").classList.toggle("active", isPS1);

  if (reloadModel && state.manifest) {
    loadVehicle(state.vehicleIdx, state.variant, state.sceneMode === "garage");
    if (state.sceneMode === "arena") {
      loadArenaAssets();
    }
  } else {
    applyMaterialSettings(state.currentRoot);
    if (state.sceneMode === "arena") {
      applyMaterialSettings(arenaWorldGroup, true);
    }
  }
}

function updateVehicleUI(veh, varBundle) {
  const qualityKey = state.renderMode === "ps1" ? "ps1" : "hd";
  const varMeta = varBundle[qualityKey];
  const ps1Meta = varBundle.ps1;

  document.getElementById("veh-driver").textContent = veh.driver;
  document.getElementById("veh-name").textContent = veh.name;
  document.getElementById("veh-meta").textContent =
    `ID #${String(veh.index).padStart(2, "0")} • Overlay: SHARED/${veh.dll.toUpperCase()}.DLL`;

  // Normalize raw stats from SLUS_008.68 across the 18 vehicles for visual bars
  const all = state.manifest.vehicles;
  const norm = (key) => {
    const vals = all.map((v) => v.raw_stats[key]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    if (hi === lo) return 60;
    return Math.round(18 + ((veh.raw_stats[key] - lo) / (hi - lo)) * 82);
  };
  document.getElementById("stat-speed").style.width = `${norm("top_speed")}%`;
  document.getElementById("stat-accel").style.width = `${norm("acceleration")}%`;
  document.getElementById("stat-armor").style.width = `${norm("armor")}%`;
  document.getElementById("stat-avoid").style.width = `${norm("avoidance")}%`;

  document.getElementById("btn-var-stock").classList.toggle("active", state.variant === "stock");
  document.getElementById("btn-var-upgraded").classList.toggle("active", state.variant === "upgraded");
  document.getElementById("btn-var-upgraded").disabled = !veh.variants.upgraded;

  if (state.sceneMode === "garage") {
    const dims = varMeta.dimensions;
    const trisLabel =
      qualityKey === "hd"
        ? `${varMeta.total_tris.toLocaleString("pt-BR")} <span class="sub-val">(PS1: ${ps1Meta.total_tris})</span>`
        : `${varMeta.total_tris.toLocaleString("pt-BR")}`;
    const texLabel =
      qualityKey === "hd"
        ? veh.ai_overrides_count > 0
          ? `${veh.textures_count} <span class="sub-val">(${veh.native_hd_matched} Nat 4× + ${veh.ai_overrides_count} IA)</span>`
          : veh.native_hd_matched > 0
          ? `${veh.textures_count} <span class="sub-val">(${veh.native_hd_matched} Nat 4× + PBR)</span>`
          : `${veh.textures_count} × 4× + PBR`
        : `${veh.textures_count} TIM`;

    document.getElementById("tech-title").textContent = "TELEMETRIA DO ASSET EXTRAÍDO";
    document.getElementById("tech-info").innerHTML = `
      <div class="tech-cell"><div class="tech-label">Triângulos</div><div class="tech-val">${trisLabel}</div></div>
      <div class="tech-cell"><div class="tech-label">Texturas</div><div class="tech-val">${texLabel}</div></div>
      <div class="tech-cell"><div class="tech-label">Dimensões (m)</div><div class="tech-val">${dims.width.toFixed(1)}×${dims.height.toFixed(1)}×${dims.length.toFixed(1)}</div></div>
      <div class="tech-cell"><div class="tech-label">Tamanho GLB</div><div class="tech-val">${(varMeta.file_size / 1024).toFixed(0)} KB</div></div>
    `;
  } else {
    updateArenaTelemetryUI();
  }

  document.querySelectorAll(".veh-item").forEach((el, idx) => {
    el.classList.toggle("active", idx === state.vehicleIdx);
  });
}

function updateArenaTelemetryUI() {
  if (!arenaState.meta) return;
  const q = state.renderMode === "ps1" ? "ps1" : "hd";
  const a = arenaState.meta.assets[q];
  const hd = arenaState.meta.assets.hd;
  document.getElementById("tech-title").textContent = "TELEMETRIA DA ARENA 3D";
  document.getElementById("tech-info").innerHTML = `
    <div class="tech-cell"><div class="tech-label">Terreno + Estradas</div><div class="tech-val">${a.total_tris.toLocaleString("pt-BR")} <span class="sub-val">tris</span></div></div>
    <div class="tech-cell"><div class="tech-label">Texturas Nativas</div><div class="tech-val">${hd.native_terrain_tiles}+${hd.native_prop_textures} <span class="sub-val">${q === "hd" ? "4× PBR" : "TIM"}</span></div></div>
    <div class="tech-cell"><div class="tech-label">Objetos 3D</div><div class="tech-val">${hd.prop_instances} <span class="sub-val">instâncias</span></div></div>
    <div class="tech-cell"><div class="tech-label">Mapa GLB</div><div class="tech-val">${(a.total_size / (1024 * 1024)).toFixed(1)} MB</div></div>
  `;
}

// ---------------------------------------------------------------------------
// Arena 3D Engine: Meteor Crater (LEVELS/ROUTE66.EXP)
// ---------------------------------------------------------------------------
function sampleArenaHeight(wx, wz) {
  if (!arenaState.meta) return 0;
  const w = arenaState.meta.world;
  const col = Math.max(0, Math.min((w.origin_x - wx) / w.cell_size, w.nx - 1.001));
  const row = Math.max(0, Math.min((wz - w.origin_z) / w.cell_size, w.nz - 1.001));
  const c0 = Math.floor(col);
  const r0 = Math.floor(row);
  const c1 = Math.min(c0 + 1, w.nx - 1);
  const r1 = Math.min(r0 + 1, w.nz - 1);
  const tx = col - c0;
  const tz = row - r0;
  const h = w.heights_cm;
  const h00 = h[r0 * w.nx + c0];
  const h10 = h[r0 * w.nx + c1];
  const h01 = h[r1 * w.nx + c0];
  const h11 = h[r1 * w.nx + c1];
  const val = (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  return val * w.height_scale_cm;
}

function buildArizonaSkyDome(skyTex, isPS1) {
  skyTex.wrapS = THREE.RepeatWrapping;
  skyTex.wrapT = THREE.ClampToEdgeWrapping;
  skyTex.colorSpace = THREE.SRGBColorSpace;
  skyTex.magFilter = isPS1 ? THREE.NearestFilter : THREE.LinearFilter;
  skyTex.minFilter = isPS1 ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
  skyTex.needsUpdate = true;

  const geo = new THREE.SphereGeometry(950, 40, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uPano: { value: skyTex },
      uZenith: { value: new THREE.Color(isPS1 ? "#5f8dc4" : "#2560a8") },
      uMidSky: { value: new THREE.Color(isPS1 ? "#b8c7d4" : "#6ea8dc") },
      uHorizon: { value: new THREE.Color("#f5d39c") },
      uGround: { value: new THREE.Color("#7e6248") },
      uSunDir: { value: new THREE.Vector3(0.55, 0.52, 0.65).normalize() },
      uIsPS1: { value: isPS1 ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uPano;
      uniform vec3 uZenith, uMidSky, uHorizon, uGround, uSunDir;
      uniform float uIsPS1;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        // Native XBGM 360-deg horizon panorama mapped around the desert rim
        float u = fract(atan(d.x, d.z) / 6.2831853 + 0.5) * 3.0;
        float v = clamp((h + 0.03) / 0.34, 0.0, 1.0);
        vec3 pano = texture2D(uPano, vec2(u, v)).rgb;

        vec3 skyGrad = mix(uHorizon, uMidSky, smoothstep(0.02, 0.34, h));
        skyGrad = mix(skyGrad, uZenith, smoothstep(0.28, 0.85, h));

        // Blend native Arizona mesas/clouds seamlessly into sky dome
        float panoMask = smoothstep(-0.04, 0.02, h) * (1.0 - smoothstep(0.18, 0.33, h));
        vec3 col = mix(skyGrad, pano * vec3(1.03, 1.0, 0.96), panoMask * 0.88);
        if (h < 0.0) {
          col = mix(uHorizon * 0.92, uGround, smoothstep(0.0, -0.22, h));
        }

        // Warm Arizona sun disc & corona glow (HDR > 1.1 triggers gentle UnrealBloom in HD!)
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, 16.0) * 0.42 + pow(sunDot, 240.0) * (uIsPS1 > 0.5 ? 0.5 : 1.6);
        col += vec3(1.0, 0.92, 0.72) * sunHalo;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function applyArenaEnvironment() {
  const isPS1 = state.renderMode === "ps1";
  if (!envCache["sunset"]) {
    envCache["sunset"] = buildProceduralEnv("sunset");
  }
  scene.background = new THREE.Color(isPS1 ? 0xd9c298 : 0xe5cca0);
  scene.fog = new THREE.FogExp2(isPS1 ? 0xd9c298 : 0xe5cca0, isPS1 ? 0.0024 : 0.00125);
  scene.environment = isPS1 ? null : envCache["sunset"];

  keyLight.visible = false;
  rimLight.visible = false;
  underFill.visible = false;
  arenaSunLight.visible = true;
  arenaSunLight.intensity = isPS1 ? 1.85 : 2.95;
  arenaSunLight.castShadow = !isPS1;

  hemiLight.color.setHex(0xffe9c7);
  hemiLight.groundColor.setHex(0x5a4332);
  hemiLight.intensity = isPS1 ? 1.05 : 0.82;
}

let arenaLoadSeq = 0;

async function loadArenaAssets() {
  const mySeq = ++arenaLoadSeq;
  const q = state.renderMode === "ps1" ? "ps1" : "hd";

  loadingEl.textContent = "Carregando Arena Meteor Crater (Route 40)...";
  loadingEl.classList.add("visible");

  if (!arenaState.meta) {
    const res = await fetch("/assets/arenas/route66/arena.json");
    arenaState.meta = await res.json();
    document.getElementById("arena-title").textContent = arenaState.meta.title;
    document.getElementById("arena-subtitle").textContent = arenaState.meta.subtitle;
    resetCarToSpawn(0);
  }

  const a = arenaState.meta.assets[q];
  const loadCachedGlb = async (relUrl) => {
    const url = `/${relUrl}`;
    if (arenaAssetCache.has(url)) return arenaAssetCache.get(url).clone(true);
    const gltf = await loader.loadAsync(url);
    arenaAssetCache.set(url, gltf.scene);
    return gltf.scene.clone(true);
  };

  const loadCachedTex = (relUrl) =>
    new Promise((resolve, reject) => {
      const url = `/${relUrl}`;
      if (arenaState.skyTexCache[url]) {
        resolve(arenaState.skyTexCache[url]);
        return;
      }
      texLoader.load(
        url,
        (t) => {
          arenaState.skyTexCache[url] = t;
          resolve(t);
        },
        undefined,
        reject
      );
    });

  const [terrainScn, roadsScn, propsScn, skyTex] = await Promise.all([
    loadCachedGlb(a.terrain),
    loadCachedGlb(a.roads),
    loadCachedGlb(a.props),
    loadCachedTex(a.sky),
  ]);

  if (mySeq !== arenaLoadSeq) return;

  while (arenaWorldGroup.children.length) {
    arenaWorldGroup.remove(arenaWorldGroup.children[0]);
  }
  arenaState.pickups = [];

  applyMaterialSettings(terrainScn, true);
  applyMaterialSettings(roadsScn, true);
  applyMaterialSettings(propsScn, true);

  propsScn.traverse((obj) => {
    if (obj.name && obj.name.startsWith("pickup_")) {
      arenaState.pickups.push({ obj, baseY: obj.position.y, phase: obj.position.x * 0.13 + obj.position.z * 0.09 });
    }
  });

  arenaWorldGroup.add(terrainScn);
  arenaWorldGroup.add(roadsScn);
  arenaWorldGroup.add(propsScn);

  if (arenaState.skyMesh) {
    arenaGroup.remove(arenaState.skyMesh);
    arenaState.skyMesh.geometry.dispose();
    arenaState.skyMesh.material.dispose();
  }
  arenaState.skyMesh = buildArizonaSkyDome(skyTex, state.renderMode === "ps1");
  arenaGroup.add(arenaState.skyMesh);

  arenaState.loadedQuality = q;
  applyArenaEnvironment();
  updateArenaTelemetryUI();

  // Load real 3D PS1 weapons, destructible crates, flipbook VFX & spawn 3 live AI rivals!
  await combatSystem.ensureEnemiesSpawned(state.renderMode);
  if (mySeq !== arenaLoadSeq) return;
  if (state.currentRoot) {
    combatSystem.attachPlayerVehicle(state.currentRoot, state.vehicleIdx, state.variant, state.renderMode);
  }
  renderWeaponStripUI();

  loadingEl.classList.remove("visible");
  loadingEl.textContent = "Carregando modelo...";
}

function resetCarToSpawn(spawnIdx = 0) {
  if (!arenaState.meta || !arenaState.meta.spawns.length) return;
  const sp = arenaState.meta.spawns[spawnIdx % arenaState.meta.spawns.length];
  const c = arenaState.car;
  c.x = sp.x;
  c.z = sp.z;
  c.y = sampleArenaHeight(c.x, c.z);
  c.vx = 0;
  c.vz = 0;
  c.vy = 0;
  c.yaw = sp.yaw;
  c.speed = 0;
  c.steer = 0;
  c.pitch = 0;
  c.roll = 0;
  c.grounded = true;
  arenaState.chaseInit = false;
  syncArenaCarTransform();
}

function teleportArenaLandmark(key) {
  if (!arenaState.meta) return;
  const lm = arenaState.meta.landmarks || {};
  const c = arenaState.car;
  if (key === "spawn") {
    setArenaCameraMode("chase");
    resetCarToSpawn(0);
    return;
  }
  if (key === "aerial") {
    setArenaCameraMode("free");
    controls.target.set(0, -4, -30);
    camera.position.set(-145, 165, 175);
    controls.maxDistance = 680;
    controls.update();
    return;
  }
  const presets = {
    crater: { x: 64, z: -48, yaw: 1.57 },
    drivein: lm.Theatre ? { x: lm.Theatre.x - 16, z: lm.Theatre.z + 32, yaw: 2.68 } : { x: -96, z: 46, yaw: 2.68 },
    observatory: lm.Observatory ? { x: lm.Observatory.x + 34, z: lm.Observatory.z + 24, yaw: -2.25 } : { x: -160, z: -88, yaw: -2.2 },
    station: lm.ServiceStation ? { x: lm.ServiceStation.x - 16, z: lm.ServiceStation.z + 28, yaw: 2.85 } : { x: -70, z: -94, yaw: 2.8 },
  };
  const pt = presets[key];
  if (!pt) return;
  c.x = pt.x;
  c.z = pt.z;
  c.y = sampleArenaHeight(c.x, c.z);
  c.vx = 0;
  c.vz = 0;
  c.vy = 0;
  c.yaw = pt.yaw;
  c.speed = 0;
  c.steer = 0;
  c.grounded = true;
  arenaState.chaseInit = false;
  syncArenaCarTransform();
  if (arenaState.cameraMode === "free") {
    controls.target.set(c.x, c.y + 3.0, c.z);
    camera.position.set(c.x - Math.sin(c.yaw) * 18, c.y + 8.5, c.z - Math.cos(c.yaw) * 18);
    controls.update();
  }
}

function setArenaCameraMode(mode) {
  arenaState.cameraMode = mode;
  document.getElementById("btn-cam-chase").classList.toggle("active", mode === "chase");
  document.getElementById("btn-cam-free").classList.toggle("active", mode === "free");
  controls.enabled = state.sceneMode === "garage" || mode === "free";
  if (mode === "free" && state.sceneMode === "arena") {
    const c = arenaState.car;
    controls.target.set(c.x, c.y + 2.5, c.z);
    controls.maxDistance = 680;
    controls.update();
  } else {
    arenaState.chaseInit = false;
  }
}

async function setSceneMode(mode) {
  if (state.sceneMode === mode) return;
  state.sceneMode = mode;
  const isArena = mode === "arena";
  document.body.classList.toggle("mode-arena", isArena);
  document.getElementById("btn-view-garage").classList.toggle("active", !isArena);
  document.getElementById("btn-view-arena").classList.toggle("active", isArena);

  turntableGroup.visible = !isArena;
  arenaGroup.visible = isArena;

  // Move active vehicle between Garage Turntable and Arena Car Pivot
  if (state.currentRoot) {
    if (isArena) {
      arenaCarPivot.add(state.currentRoot);
      if (state.thrusterLight) arenaCarPivot.add(state.thrusterLight);
      arenaCarPivot.position.y = 0;
    } else {
      vehicleAnchor.add(state.currentRoot);
      if (state.thrusterLight) vehicleAnchor.add(state.thrusterLight);
      // Reset wheel steering angles back straight for showroom
      for (const fw of state.frontWheelNodes) fw.rotation.y = 0;
    }
  }

  document.getElementById("hint-left").textContent = isArena
    ? "Combate PS1 em Meteor Crater • Destrua caixas para equipar armas (máx. 3 slots)"
    : "Arraste para orbitar • Scroll para zoom • Botão direito para mover";
  document.getElementById("hint-right").innerHTML = isArena
    ? "<kbd>WASD</kbd> Dirigir • <kbd>F</kbd>/Clique Atirar • <kbd>G</kbd> Especial • <kbd>Q</kbd>/<kbd>E</kbd>/<kbd>1-4</kbd> Arma • <kbd>X</kbd> Soltar • <kbd>Shift</kbd> Nitro"
    : "<kbd>←</kbd> <kbd>→</kbd> Veículo • <kbd>U</kbd> Stock/Hotrod • <kbd>R</kbd> Remaster/PS1 • <kbd>H</kbd> HUD";

  if (isArena) {
    setArenaCameraMode(arenaState.cameraMode);
    await loadArenaAssets();
    syncArenaCarTransform();
    applyRenderMode(false);
  } else {
    combatSystem.attachPlayerVehicle(null, state.vehicleIdx, state.variant, state.renderMode);
    controls.enabled = true;
    camera.fov = 42;
    camera.updateProjectionMatrix();
    applyRenderMode(false);
    // Reframe showroom camera on current car
    if (state.manifest) {
      loadVehicle(state.vehicleIdx, state.variant, true);
    }
  }
}

function syncArenaCarTransform() {
  const c = arenaState.car;
  arenaCarRoot.position.set(c.x, c.y, c.z);
  arenaCarRoot.rotation.order = "YXZ";
  arenaCarRoot.rotation.set(c.pitch, c.yaw, c.roll);

  // Move dynamic shadow sun with car (snapped to 0.5m texel grid for rock-solid shadows)
  const sx = Math.round(c.x * 2) * 0.5;
  const sz = Math.round(c.z * 2) * 0.5;
  arenaSunLight.position.set(sx + 85, c.y + 115, sz + 70);
  arenaSunLight.target.position.set(sx, c.y, sz);
  arenaSunLight.target.updateMatrixWorld();

  if (arenaState.skyMesh) {
    arenaState.skyMesh.position.set(c.x, c.y, c.z);
  }
}

// ---------------------------------------------------------------------------
// Reusable Vehicle Rig Builder (2-node Steering Knuckles + PBR Materials)
// ---------------------------------------------------------------------------
function setupVehicleRig(gltfScene) {
  const wheelNodes = [];
  const frontWheelNodes = [];
  const animMap = new Map();
  const thrusterNodes = [];
  const topWheelNodes = [];

  gltfScene.traverse((obj) => {
    if (!obj.name) return;
    if (obj.name.startsWith("wheel_")) {
      const parentIsWheel = Boolean(obj.parent && obj.parent.name && obj.parent.name.startsWith("wheel_"));
      if (!parentIsWheel) topWheelNodes.push(obj);
    } else if (obj.name.startsWith("anim_")) {
      const m = obj.name.match(/^anim_([a-z]+)_p(\d+)_f(\d+)_of_(\d+)$/);
      if (m) {
        const kind = m[1];
        const key = `${kind}_p${m[2]}`;
        const frameIdx = Number(m[3]);
        if (!animMap.has(key)) animMap.set(key, { kind, frames: [] });
        animMap.get(key).frames[frameIdx] = obj;
        obj.visible = frameIdx === 0;
      }
    } else if (obj.name.startsWith("thruster_")) {
      const theme = obj.name.startsWith("thruster_cyan_") ? "cyan" : "amber";
      thrusterNodes.push({ obj, theme });
    }
  });

  gltfScene.updateMatrixWorld(true);
  for (const wObj of topWheelNodes) {
    wheelNodes.push(wObj);
    if (wObj.name.startsWith("wheel_fl") || wObj.name.startsWith("wheel_fr")) {
      const wBox = new THREE.Box3().setFromObject(wObj);
      const wCenter = wBox.getCenter(new THREE.Vector3());
      const parent = wObj.parent;
      if (parent && !wBox.isEmpty()) {
        const localCenter = parent.worldToLocal(wCenter.clone());
        const dx = localCenter.x - wObj.position.x;
        const steerPivot = new THREE.Group();
        steerPivot.name = `steer_${wObj.name}`;
        steerPivot.position.set(wObj.position.x + dx, wObj.position.y, wObj.position.z);
        parent.add(steerPivot);
        wObj.position.set(-dx, 0, 0);
        steerPivot.add(wObj);
        frontWheelNodes.push(steerPivot);
      } else {
        frontWheelNodes.push(wObj);
      }
    }
  }

  applyMaterialSettings(gltfScene);
  return {
    wheelNodes,
    frontWheelNodes,
    animGroups: Array.from(animMap.values()).filter((g) => g.frames.length > 1),
    thrusterNodes,
  };
}

let popupTimer = 0;
function showActionPopup(text, color = "#ff8c2b", showTotaledIcon = false) {
  const el = document.getElementById("action-popup");
  if (!el) return;
  if (showTotaledIcon) {
    el.innerHTML = `<img src="/assets/combat/hud/icon_totaled.png" class="popup-totaled-icon" alt="" />${text}`;
  } else {
    el.textContent = text;
  }
  el.style.color = color;
  el.classList.add("visible");
  popupTimer = 2.1;
}

const combatSystem = new ArenaCombatSystem({
  arenaGroup,
  sampleHeight: sampleArenaHeight,
  getArenaMeta: () => arenaState.meta,
  getManifest: () => state.manifest,
  loadGlbClone: async (url) => {
    if (modelCache.has(url)) return modelCache.get(url).clone(true);
    const gltf = await loader.loadAsync(url);
    modelCache.set(url, gltf.scene);
    return gltf.scene.clone(true);
  },
  prepareVehicleRoot: setupVehicleRig,
  applyMaterials: applyMaterialSettings,
  createContactShadow,
  getPlayerCar: () => arenaState.car,
  getPlayerVehicleIndex: () => state.vehicleIdx,
  getPlayerVariant: () => state.variant,
  getRenderMode: () => state.renderMode,
  onPopup: showActionPopup,
});

function renderWeaponStripUI() {
  const strip = document.getElementById("weapon-strip");
  if (!strip) return;
  const p = combatSystem.player;
  strip.innerHTML = "";

  // Slot [1]: Permanent Machine Gun (∞)
  const mgBtn = document.createElement("button");
  mgBtn.className = `wep-slot${p.activeSlot === -1 ? " active" : ""}`;
  mgBtn.innerHTML = `
    <div class="wep-slot-top"><span>1</span><span>MG</span></div>
    <img class="wep-icon" src="${WEAPONS_DB.mg.icon}" alt="MG" />
    <div class="wep-ammo">∞</div>
  `;
  mgBtn.addEventListener("click", () => combatSystem.selectSlot(-1));
  strip.appendChild(mgBtn);

  // Slots [2..4]: 3 Authentic PS1 Collectible Hardpoint Slots (start EMPTY until crates are smashed!)
  for (let i = 0; i < MAX_WEAPON_SLOTS; i++) {
    const slot = p.slots[i];
    const btn = document.createElement("button");
    if (slot) {
      const def = WEAPONS_DB[slot.id];
      btn.className = `wep-slot${p.activeSlot === i ? " active" : ""}`;
      btn.innerHTML = `
        <div class="wep-slot-top"><span>${i + 2}</span><span style="color:${def.color}">${def.short}</span></div>
        <img class="wep-icon" src="${def.icon}" alt="${def.short}" />
        <div class="wep-ammo">${slot.ammo}</div>
      `;
      btn.addEventListener("click", () => combatSystem.selectSlot(i));
    } else {
      btn.className = "wep-slot empty";
      btn.innerHTML = `
        <div class="wep-slot-top"><span>${i + 2}</span><span>SLOT ${i + 1}</span></div>
        <div class="wep-empty-dash">VAZIO</div>
        <div class="wep-name">CAIXA</div>
      `;
    }
    strip.appendChild(btn);
  }

  const activeWep = combatSystem.getActivePlayerWeapon();
  const activeEl = document.getElementById("hud-active-wep");
  if (activeEl) {
    activeEl.textContent = activeWep.name;
    activeEl.style.color = activeWep.color;
  }
  p.hudDirty = false;
}

const _projVec = new THREE.Vector3();
function updateBattleHUD(dt) {
  if (popupTimer > 0) {
    popupTimer -= dt;
    if (popupTimer <= 0) {
      document.getElementById("action-popup")?.classList.remove("visible");
    }
  }

  const p = combatSystem.player;
  const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
  document.getElementById("hud-armor-fill").style.width = `${hpPct}%`;
  document.getElementById("hud-armor-val").textContent = String(Math.ceil(p.hp));
  document.getElementById("hud-special-fill").style.width = `${Math.round(p.specialCharge)}%`;
  document.getElementById("hud-special-val").textContent = `${Math.round(p.specialCharge)}%`;
  document.getElementById("hud-kills").textContent = String(p.kills);
  document.getElementById("hud-score").textContent = p.score.toLocaleString("pt-BR");

  const shRow = document.getElementById("hud-shield-bar");
  if (shRow) {
    const hasSh = p.shield > 0.5;
    shRow.classList.toggle("hidden", !hasSh);
    if (hasSh) {
      document.getElementById("hud-shield-fill").style.width = `${Math.min(100, (p.shield / p.shieldMax) * 100)}%`;
      document.getElementById("hud-shield-val").textContent = String(Math.ceil(p.shield));
    }
  }

  if (p.hudDirty) {
    renderWeaponStripUI();
  }

  // Draw real-time rotating Radar Minimap
  const radarCanvas = document.getElementById("radar-canvas");
  if (radarCanvas) combatSystem.drawRadar(radarCanvas);

  // Project 2D Target Lock-On Reticle over locked enemy!
  const retEl = document.getElementById("lock-reticle");
  const le = combatSystem.lockedEnemy;
  if (retEl && le && le.alive && arenaState.cameraMode === "chase") {
    _projVec.set(le.x, le.y + 1.8, le.z).project(camera);
    if (_projVec.z < 1.0) {
      const sx = (_projVec.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-_projVec.y * 0.5 + 0.5) * window.innerHeight;
      retEl.style.left = `${sx}px`;
      retEl.style.top = `${sy}px`;
      retEl.classList.add("visible");
      document.getElementById("lock-label").textContent = le.name.toUpperCase();
      document.getElementById("lock-hp-fill").style.width = `${Math.max(0, (le.hp / le.maxHp) * 100)}%`;
    } else {
      retEl.classList.remove("visible");
    }
  } else if (retEl) {
    retEl.classList.remove("visible");
  }
}

function pollGamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads[0];
  if (!gp) return null;
  const dz = (v) => (Math.abs(v) < 0.14 ? 0 : v);
  const rt = gp.buttons[7] ? gp.buttons[7].value : 0;
  const lt = gp.buttons[6] ? gp.buttons[6].value : 0;
  const lb = Boolean(gp.buttons[4]?.pressed);
  const rb = Boolean(gp.buttons[5]?.pressed);
  const wepDir = (rb ? 1 : 0) - (lb ? 1 : 0);
  if (wepDir !== 0 && arenaState.prevGpWep === 0) {
    combatSystem.cycleWeapon(wepDir);
  }
  arenaState.prevGpWep = wepDir;

  const specBtn = Boolean(gp.buttons[3]?.pressed);
  if (specBtn && !arenaState.prevGpSpec) {
    combatSystem.firePlayerWeapon(true);
  }
  arenaState.prevGpSpec = specBtn;

  return {
    throttle: rt - lt,
    steer: -dz(gp.axes[0] || 0),
    fire: Boolean(gp.buttons[0]?.pressed),
    handbrake: Boolean(gp.buttons[1]?.pressed),
    boost: Boolean(gp.buttons[2]?.pressed),
  };
}

function updateArenaDriving(dt, elapsed) {
  if (!arenaState.meta) return;
  const c = arenaState.car;
  const k = arenaState.keys;
  const gp = pollGamepad();
  const veh = state.manifest ? state.manifest.vehicles[state.vehicleIdx] : null;
  const alive = combatSystem.player.deadTimer <= 0;

  // Authentic SLUS_008.68 stat scaling -> natural flat equilibrium ~82..108 MPH, NO hard speed cap!
  const spdBonus = veh ? (veh.raw_stats.top_speed - 3500) / 5500 : 0;
  const accBonus = veh ? (veh.raw_stats.acceleration - 3500) / 5500 : 0;

  const keyThrottle = (k["keyw"] || k["arrowup"] ? 1 : 0) - (k["keys"] || k["arrowdown"] ? 1 : 0);
  const keySteer = (k["keya"] || k["arrowleft"] ? 1 : 0) - (k["keyd"] || k["arrowright"] ? 1 : 0);
  const throttle = alive ? Math.max(-1, Math.min(1, keyThrottle + (gp ? gp.throttle : 0))) : 0;
  const steerIn = alive ? Math.max(-1, Math.min(1, keySteer + (gp ? gp.steer : 0))) : 0;
  const handbrake = alive && Boolean(k["space"] || gp?.handbrake);
  const boost = alive && Boolean(k["shiftleft"] || k["shiftright"] || gp?.boost);
  const isFiring = alive && Boolean(k["keyf"] || k["enter"] || arenaState.mouseFire || gp?.fire);

  // Heading basis vectors (vehicle local +Z is forward, +X is left)
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  const rx = Math.cos(c.yaw);
  const rz = -Math.sin(c.yaw);

  // Sample exact terrain slope beneath wheels for REAL downhill/uphill gravity projection!
  const hF = sampleArenaHeight(c.x + fx * 1.9, c.z + fz * 1.9);
  const hB = sampleArenaHeight(c.x - fx * 1.9, c.z - fz * 1.9);
  const hL = sampleArenaHeight(c.x + rx * 1.3, c.z + rz * 1.3);
  const hR = sampleArenaHeight(c.x - rx * 1.3, c.z - rz * 1.3);
  const slopeSin = Math.max(-0.65, Math.min(0.65, (hF - hB) / 3.8));

  let fwdSpeed = c.vx * fx + c.vz * fz;
  let latSpeed = c.vx * rx + c.vz * rz;

  if (c.grounded) {
    // 1) Engine torque curve (strong off-the-line launch, smoothly tapering at high RPM — NO hard wall!)
    const flatEqSpd = 40.0 + Math.max(-5, Math.min(8, spdBonus * 12)); // ~88..108 MPH flat equilibrium
    const baseThrust = 34.0 + Math.max(-4, Math.min(8, accBonus * 10));
    let engineAcc = 0;
    if (throttle > 0) {
      // Torque tapers smoothly above flatEqSpd instead of clamping — downhill gravity keeps accelerating!
      const rpmFactor = Math.max(0.18, 1.0 - Math.max(0, fwdSpeed) / (flatEqSpd * 1.48));
      engineAcc = throttle * baseThrust * rpmFactor;
      if (boost) engineAcc += 28.0; // real jet afterburner thrust!
    } else if (throttle < 0) {
      engineAcc = fwdSpeed > 1.5 ? throttle * 46.0 : throttle * 20.0;
    }

    // 2) Quadratic aerodynamic drag + rolling resistance (natural racing-game top speed equilibrium!)
    const aeroDrag = 0.0088 * fwdSpeed * Math.abs(fwdSpeed);
    const rollDrag = (handbrake ? 3.2 : Math.abs(throttle) < 0.05 ? 0.55 : 0.14) * fwdSpeed;

    // 3) REAL downhill / uphill gravity along slope (-g * sin(theta)):
    //    Diving down the Meteor Crater rim accelerates you cleanly to 125-155+ MPH!
    const slopeGravityAcc = -28.0 * slopeSin;

    fwdSpeed += (engineAcc - aeroDrag - rollDrag + slopeGravityAcc) * dt;
    if (Math.abs(throttle) < 0.05 && Math.abs(fwdSpeed) < 0.12 && Math.abs(slopeSin) < 0.04) {
      fwdSpeed = 0;
    }

    // 4) Realistic lateral tire grip (high grip normally, smooth powerslide drift when holding Space!)
    const latGrip = handbrake ? 1.8 : 6.4;
    latSpeed *= Math.exp(-latGrip * dt);
  } else {
    // Airborne gentle air drag
    fwdSpeed *= Math.exp(-0.18 * dt);
    latSpeed *= Math.exp(-0.25 * dt);
  }

  // Smooth speed-sensitive steering (responsive at low speed, stable & controlled at 130+ MPH!)
  const targetSteer = steerIn * (handbrake ? 1.32 : 1.0);
  c.steer += (targetSteer - c.steer) * Math.min(1, dt * 10.0);
  const lowSpeedFactor = Math.min(Math.abs(fwdSpeed) / 7.5, 1.0);
  const highSpeedStability = 1.0 / (1.0 + Math.abs(fwdSpeed) * 0.011);
  const revSign = fwdSpeed >= -0.2 ? 1 : -1;
  const turnRate = (handbrake ? 2.55 : 2.05) * lowSpeedFactor * highSpeedStability;
  c.yaw += c.steer * turnRate * revSign * dt;

  // Reconstruct world velocity (preserving momentum into drifts!)
  const nfx = Math.sin(c.yaw);
  const nfz = Math.cos(c.yaw);
  const nrx = Math.cos(c.yaw);
  const nrz = -Math.sin(c.yaw);
  c.vx = nfx * fwdSpeed + nrx * latSpeed;
  c.vz = nfz * fwdSpeed + nrz * latSpeed;
  c.speed = Math.hypot(c.vx, c.vz) * (fwdSpeed >= -0.2 ? 1 : -1);

  c.x += c.vx * dt;
  c.z += c.vz * dt;

  // Keep inside playable Meteor Crater canyon basin
  const w = arenaState.meta.world;
  const pad = 16;
  if (c.x < w.min_x + pad) { c.x = w.min_x + pad; c.vx = Math.abs(c.vx) * 0.35; }
  if (c.x > w.max_x - pad) { c.x = w.max_x - pad; c.vx = -Math.abs(c.vx) * 0.35; }
  if (c.z < w.min_z + pad) { c.z = w.min_z + pad; c.vz = Math.abs(c.vz) * 0.35; }
  if (c.z > w.max_z - pad) { c.z = w.max_z - pad; c.vz = -Math.abs(c.vz) * 0.35; }

  // Soft circle collision against solid landmarks/rocks
  const carR = arenaState.carRadius;
  for (const col of arenaState.meta.colliders) {
    const dx = c.x - col.x;
    const dz = c.z - col.z;
    const minD = col.r + carR;
    const d2 = dx * dx + dz * dz;
    if (d2 < minD * minD && d2 > 1e-4) {
      const dist = Math.sqrt(d2);
      const nx = dx / dist;
      const nz = dz / dist;
      c.x = col.x + nx * minD;
      c.z = col.z + nz * minD;
      const vn = c.vx * nx + c.vz * nz;
      if (vn < 0) {
        c.vx -= nx * vn * 1.35;
        c.vz -= nz * vn * 1.35;
        c.vx *= 0.65;
        c.vz *= 0.65;
      }
    }
  }

  // Gravity + terrain landing & launch off Crater crests!
  const groundY = sampleArenaHeight(c.x, c.z);
  c.vy -= 26.0 * dt;
  c.y += c.vy * dt;
  if (c.y <= groundY) {
    if (c.grounded && fwdSpeed > 22 && slopeSin < -0.22 && c.y < groundY - 0.14) {
      c.grounded = false;
    } else {
      c.y = groundY;
      c.vy = Math.max(0, slopeSin * Math.max(fwdSpeed, 0) * 0.38);
      c.grounded = true;
    }
  } else if (c.y > groundY + 0.38) {
    c.grounded = false;
  }

  // Dynamic body pitch/roll (including acceleration squat & cornering body roll!)
  const bodySquat = throttle > 0 ? -0.025 * (boost ? 1.8 : 1.0) : throttle < 0 && fwdSpeed > 2 ? 0.035 : 0;
  const cornerRoll = -c.steer * Math.min(Math.abs(fwdSpeed) / 30, 1.0) * 0.075;
  const targetPitch = (c.grounded ? -Math.atan2(hF - hB, 3.8) : Math.max(-0.45, Math.min(0.45, -c.vy * 0.025))) + bodySquat;
  const targetRoll = (c.grounded ? Math.atan2(hL - hR, 2.6) : 0) + cornerRoll;
  const alignRate = Math.min(1, dt * (c.grounded ? 11.0 : 3.5));
  c.pitch += (targetPitch - c.pitch) * alignRate;
  c.roll += (targetRoll - c.roll) * alignRate;

  // Spin wheels strictly around their local X axle + steer front knuckles strictly around Y!
  const wheelSpin = (fwdSpeed * dt) / 0.52;
  for (const wn of state.wheelNodes) {
    wn.rotation.x += wheelSpin;
  }
  for (const fw of state.frontWheelNodes) {
    fw.rotation.y = c.steer * 0.42;
  }

  // Desert tire dust & drift smoke trails (adds huge visceral speed sensation!)
  c.dustCd -= dt;
  const absSpd = Math.hypot(c.vx, c.vz);
  const driftFactor = Math.abs(latSpeed) > 4.5 ? 1.8 : 1.0;
  if (c.grounded && absSpd > 9 && c.dustCd <= 0) {
    c.dustCd = Math.max(0.035, 0.12 - absSpd * 0.0014);
    combatSystem.spawnTireDust(c.x, c.y, c.z, c.yaw, absSpd, Math.min(2.0, (absSpd / 28) * driftFactor));
  }

  // Ground contact shadow fades gracefully during desert jumps
  const heightAbove = Math.max(0, c.y - groundY);
  arenaContactShadow.position.y = Math.max(0.06, -heightAbove + 0.08);
  arenaContactShadow.material.opacity = Math.max(0.15, (state.hasThrusters ? 0.52 : 0.85) * Math.exp(-heightAbove * 0.25));
  arenaCarPivot.visible = combatSystem.player.deadTimer <= 0;

  syncArenaCarTransform();

  // Live MPH speedometer readout (color shifts to fiery amber/red above 100 MPH!)
  const mph = Math.round(absSpd * 2.237);
  const spdEl = document.getElementById("arena-speed");
  spdEl.textContent = String(mph);
  spdEl.style.color = mph >= 110 ? "#ff4757" : mph >= 85 ? "#ffd166" : "#ff8c2b";

  // Update AI Combatants, Weapons, Pickups, Collisions & VFX
  combatSystem.update(dt, elapsed, isFiring, state.renderMode);
  updateBattleHUD(dt);

  // Smooth spring-damped Chase Camera with racing-style dynamic FOV punch + speed rumble + blast shake!
  if (arenaState.cameraMode === "chase") {
    const desiredFov = 44 + Math.min(18, absSpd * 0.28) + (boost && absSpd > 8 ? 5 : 0);
    if (Math.abs(camera.fov - desiredFov) > 0.05) {
      camera.fov += (desiredFov - camera.fov) * Math.min(1, dt * 6.5);
      camera.updateProjectionMatrix();
    }
    const camDist = 11.2 + Math.min(4.2, absSpd * 0.075);
    const camHeight = 4.45;
    const tx = c.x - nfx * camDist;
    const tz = c.z - nfz * camDist;
    const minCamY = sampleArenaHeight(tx, tz) + 1.8;
    const ty = Math.max(c.y + camHeight, minCamY);

    const lx = c.x + nfx * 7.5;
    const ly = c.y + 1.85;
    const lz = c.z + nfz * 7.5;

    if (!arenaState.chaseInit) {
      arenaState.chasePos.set(tx, ty, tz);
      arenaState.chaseLook.set(lx, ly, lz);
      arenaState.chaseInit = true;
    } else {
      const kPos = 1 - Math.exp(-8.5 * dt);
      const kLook = 1 - Math.exp(-13.0 * dt);
      arenaState.chasePos.lerp(new THREE.Vector3(tx, ty, tz), kPos);
      arenaState.chaseLook.lerp(new THREE.Vector3(lx, ly, lz), kLook);
    }

    // Subtle off-road speed rumble + combat explosion camera shake
    const speedRumble = c.grounded && absSpd > 18 ? (absSpd - 18) * 0.0022 : 0;
    const shakeMag = combatSystem.player.shake * 0.55 + speedRumble;
    const shX = shakeMag ? (Math.sin(elapsed * 53) * shakeMag) : 0;
    const shY = shakeMag ? (Math.cos(elapsed * 67) * shakeMag * 0.8) : 0;

    camera.position.set(arenaState.chasePos.x + shX, arenaState.chasePos.y + shY, arenaState.chasePos.z);
    camera.lookAt(arenaState.chaseLook);
  }
}

let loadSeq = 0;

async function loadVehicle(index, variant = state.variant, reframeCamera = true) {
  if (!state.manifest) return;
  const mySeq = ++loadSeq;
  const total = state.manifest.vehicles.length;
  state.vehicleIdx = ((index % total) + total) % total;
  const veh = state.manifest.vehicles[state.vehicleIdx];

  if (!veh.variants[variant]) {
    variant = "stock";
  }
  state.variant = variant;
  const varBundle = veh.variants[variant];
  const qualityKey = state.renderMode === "ps1" ? "ps1" : "hd";
  const varMeta = varBundle[qualityKey];
  updateVehicleUI(veh, varBundle);

  loadingEl.classList.add("visible");
  const url = `/${varMeta.file}`;

  let gltfScene;
  if (modelCache.has(url)) {
    gltfScene = modelCache.get(url).clone(true);
  } else {
    const gltf = await loader.loadAsync(url);
    modelCache.set(url, gltf.scene);
    gltfScene = gltf.scene.clone(true);
  }

  if (mySeq !== loadSeq) return; // superseded by newer selection

  // Replace current vehicle in BOTH Garage anchor and Arena pivot
  while (vehicleAnchor.children.length) vehicleAnchor.remove(vehicleAnchor.children[0]);
  while (arenaCarPivot.children.length) arenaCarPivot.remove(arenaCarPivot.children[0]);

  state.currentRoot = gltfScene;
  state.wheelNodes = [];
  state.frontWheelNodes = [];
  state.animGroups = [];
  state.thrusterUniforms = [];
  state.thrusterSparks = [];
  state.thrusterLight = null;
  state.hasThrusters = false;
  vehicleAnchor.position.y = 0;
  arenaCarPivot.position.y = 0;

  const rig = setupVehicleRig(gltfScene);
  state.wheelNodes = rig.wheelNodes;
  state.frontWheelNodes = rig.frontWheelNodes;
  state.animGroups = rig.animGroups;
  const thrusterNodes = rig.thrusterNodes;

  const activeParent = state.sceneMode === "arena" ? arenaCarPivot : vehicleAnchor;
  activeParent.add(gltfScene);

  // In Arena mode, mount permanent MG + any collected 3D weapons onto this vehicle's exact PS1 hardpoints!
  if (state.sceneMode === "arena" && combatSystem.combatManifest) {
    combatSystem.attachPlayerVehicle(gltfScene, state.vehicleIdx, state.variant, state.renderMode);
  }

  // Attach real-time volumetric 3D plasma thrusters & under-body light in Remaster HD mode!
  if (thrusterNodes.length > 0 && state.renderMode === "remaster") {
    state.hasThrusters = true;
    for (const { obj, theme } of thrusterNodes) {
      attachThrusterFX(obj, theme);
    }
    const isCyan = thrusterNodes[0].theme === "cyan";
    const glowLight = new THREE.PointLight(isCyan ? 0x1ee0ff : 0xff7b1c, 4.5, 11);
    glowLight.position.set(0, 0.45, 0);
    activeParent.add(glowLight);
    state.thrusterLight = glowLight;
  }

  // Fit contact shadow cleanly in both Garage & Arena
  const box = new THREE.Box3().setFromObject(gltfScene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  contactShadow.scale.set(size.x * 1.18, size.z * 1.12, 1);
  contactShadow.material.opacity = state.hasThrusters ? 0.52 : 0.88;
  arenaContactShadow.scale.set(size.x * 1.18, size.z * 1.12, 1);
  arenaState.carRadius = Math.max(size.x, size.z) * 0.42;

  if (reframeCamera && state.sceneMode === "garage") {
    const radius = Math.max(size.length() * 0.5, 1.8);
    controls.target.set(center.x, Math.max(center.y * 0.92, 0.7), center.z);

    const usableRatio = Math.max((window.innerWidth - 510) / Math.max(window.innerWidth, 1), 0.38);
    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * camera.aspect * usableRatio);
    const minFov = Math.min(vFovRad, hFovRad);
    const fitDist = Math.min(Math.max((radius / Math.sin(minFov / 2)) * 1.22, 6.2), 23.0);

    const dir = new THREE.Vector3(0.66, 0.34, 0.76).normalize();
    camera.position.copy(controls.target).addScaledVector(dir, fitDist);
    controls.maxDistance = Math.max(24, fitDist * 2.2);
    controls.update();

    const padScale = Math.max(1.0, (Math.max(size.x, size.z) * 0.62) / 5.4);
    floorObj.disc.scale.set(padScale, 1, padScale);
  }

  loadingEl.classList.remove("visible");
}

// ---------------------------------------------------------------------------
// Initialize UI & Event Listeners
// ---------------------------------------------------------------------------
function wireUI() {
  document.getElementById("btn-view-garage").addEventListener("click", () => setSceneMode("garage"));
  document.getElementById("btn-view-arena").addEventListener("click", () => setSceneMode("arena"));

  document.getElementById("btn-mode-remaster").addEventListener("click", () => {
    state.renderMode = "remaster";
    applyRenderMode();
  });
  document.getElementById("btn-mode-ps1").addEventListener("click", () => {
    state.renderMode = "ps1";
    applyRenderMode();
  });

  document.getElementById("btn-var-stock").addEventListener("click", () => loadVehicle(state.vehicleIdx, "stock", state.sceneMode === "garage"));
  document.getElementById("btn-var-upgraded").addEventListener("click", () => loadVehicle(state.vehicleIdx, "upgraded", state.sceneMode === "garage"));

  document.getElementById("btn-cam-chase").addEventListener("click", () => setArenaCameraMode("chase"));
  document.getElementById("btn-cam-free").addEventListener("click", () => setArenaCameraMode("free"));

  document.querySelectorAll(".chip[data-tp]").forEach((btn) => {
    btn.addEventListener("click", () => teleportArenaLandmark(btn.dataset.tp));
  });

  document.querySelectorAll(".chip[data-env]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".chip[data-env]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      applyEnvironment(btn.dataset.env);
    });
  });

  document.getElementById("chk-turntable").addEventListener("change", (e) => {
    state.turntable = e.target.checked;
  });
  document.getElementById("chk-wheels").addEventListener("change", (e) => {
    state.spinWheels = e.target.checked;
  });
  document.getElementById("chk-wireframe").addEventListener("change", (e) => {
    state.wireframe = e.target.checked;
    applyMaterialSettings(state.currentRoot);
    if (state.sceneMode === "arena") applyMaterialSettings(arenaWorldGroup, true);
  });
  document.getElementById("chk-crisp").addEventListener("change", (e) => {
    state.crispTextures = e.target.checked;
    applyMaterialSettings(state.currentRoot);
    if (state.sceneMode === "arena") applyMaterialSettings(arenaWorldGroup, true);
  });

  window.addEventListener("keydown", (e) => {
    const code = e.code.toLowerCase();
    arenaState.keys[code] = true;

    if (state.sceneMode === "arena") {
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "space"].includes(code)) {
        e.preventDefault();
      }
      const kl = e.key.toLowerCase();
      if (kl === "c") {
        setArenaCameraMode(arenaState.cameraMode === "chase" ? "free" : "chase");
      } else if (kl === "q") {
        combatSystem.cycleWeapon(-1);
      } else if (kl === "e") {
        combatSystem.cycleWeapon(1);
      } else if (kl === "g") {
        combatSystem.firePlayerWeapon(true);
      } else if (kl === "x") {
        combatSystem.dropActiveWeapon();
      } else if (e.key === "1") {
        combatSystem.selectSlot(-1);
      } else if (e.key >= "2" && e.key <= "4") {
        combatSystem.selectSlot(Number(e.key) - 2);
      } else if (e.key === "Backspace") {
        resetCarToSpawn(0);
      }
    } else {
      if (e.key === "ArrowRight") loadVehicle(state.vehicleIdx + 1);
      else if (e.key === "ArrowLeft") loadVehicle(state.vehicleIdx - 1);
    }

    if (e.key.toLowerCase() === "u") {
      loadVehicle(state.vehicleIdx, state.variant === "stock" ? "upgraded" : "stock", state.sceneMode === "garage");
    } else if (e.key.toLowerCase() === "r") {
      state.renderMode = state.renderMode === "remaster" ? "ps1" : "remaster";
      applyRenderMode();
    } else if (e.key.toLowerCase() === "h") {
      document.body.classList.toggle("hud-hidden");
    }
  });

  window.addEventListener("keyup", (e) => {
    arenaState.keys[e.code.toLowerCase()] = false;
  });
  window.addEventListener("blur", () => {
    for (const k of Object.keys(arenaState.keys)) arenaState.keys[k] = false;
    arenaState.mouseFire = false;
  });

  // Mouse click firing & scroll weapon switching in Arena Chase mode
  renderer.domElement.addEventListener("mousedown", (e) => {
    if (state.sceneMode === "arena" && arenaState.cameraMode === "chase") {
      if (e.button === 0) arenaState.mouseFire = true;
      else if (e.button === 2) combatSystem.firePlayerWeapon(true);
    }
  });
  window.addEventListener("mouseup", (e) => {
    if (e.button === 0) arenaState.mouseFire = false;
  });
  renderer.domElement.addEventListener("contextmenu", (e) => {
    if (state.sceneMode === "arena" && arenaState.cameraMode === "chase") e.preventDefault();
  });
  renderer.domElement.addEventListener("wheel", (e) => {
    if (state.sceneMode === "arena" && arenaState.cameraMode === "chase") {
      combatSystem.cycleWeapon(e.deltaY > 0 ? 1 : -1);
    }
  }, { passive: true });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    applyRenderMode(false);
  });
}

async function boot() {
  wireUI();
  applyEnvironment("sunset");

  const res = await fetch("/assets/vehicles/manifest.json");
  state.manifest = await res.json();

  const listEl = document.getElementById("vehicle-list");
  state.manifest.vehicles.forEach((v, idx) => {
    const btn = document.createElement("button");
    btn.className = "veh-item";
    btn.innerHTML = `
      <span class="veh-idx">${String(idx + 1).padStart(2, "0")}</span>
      <span class="veh-item-text">
        <span class="veh-item-name">${v.name}</span>
        <span class="veh-item-driver">${v.driver}</span>
      </span>
    `;
    btn.addEventListener("click", () => loadVehicle(idx, state.variant, state.sceneMode === "garage"));
    listEl.appendChild(btn);
  });

  await loadVehicle(0, "upgraded");

  // Support direct link to Arena mode (?mode=arena)
  const params = new URLSearchParams(window.location.search);
  if (params.get("mode") === "arena") {
    await setSceneMode("arena");
  }
}

// ---------------------------------------------------------------------------
// Animation Loop
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();
let treadPhase = 0;
let fxPhase = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  if (state.sceneMode === "garage") {
    if (state.turntable) {
      turntableGroup.rotation.y += dt * 0.28;
    }
    if (state.spinWheels && state.wheelNodes.length) {
      for (const w of state.wheelNodes) {
        w.rotation.x += dt * 3.2;
      }
    }
  } else {
    updateArenaDriving(dt, elapsed);
  }

  // Animate flipbooks: Goliath Halftrack rolling tank treads & Palomino/Tsunami energy domes
  if (state.animGroups.length) {
    const treadSpeed = state.sceneMode === "arena" ? Math.abs(arenaState.car.speed) * 1.4 : state.spinWheels ? 10.5 : 0;
    treadPhase += dt * treadSpeed;
    fxPhase += dt * 7.5;
    for (const grp of state.animGroups) {
      const n = grp.frames.length;
      const active = Math.floor((grp.kind === "tread" ? treadPhase : fxPhase)) % n;
      for (let i = 0; i < n; i++) {
        if (grp.frames[i]) grp.frames[i].visible = i === active;
      }
    }
  }

  // Animate volumetric 3D plasma thrusters, floor wash ripples, sparks & subtle hover bob
  if (state.hasThrusters) {
    for (const u of state.thrusterUniforms) {
      u.value = elapsed;
    }
    for (const sp of state.thrusterSparks) {
      const posAttr = sp.pts.geometry.attributes.position;
      const arr = posAttr.array;
      for (let i = 0; i < sp.phases.length; i++) {
        sp.phases[i] = (sp.phases[i] + dt * 2.1) % 1.0;
        const p = sp.phases[i];
        const ang = sp.angles[i] + elapsed * 1.4;
        if (p < 0.72) {
          const t = p / 0.72;
          const r = sp.rTop * (0.65 - 0.35 * t);
          arr[i * 3 + 0] = Math.cos(ang) * r;
          arr[i * 3 + 1] = -t * sp.drop;
          arr[i * 3 + 2] = Math.sin(ang) * r;
        } else {
          const t = (p - 0.72) / 0.28;
          const r = sp.rTop * 0.3 + t * 0.72;
          arr[i * 3 + 0] = Math.cos(ang) * r;
          arr[i * 3 + 1] = -sp.drop + Math.sin(t * Math.PI) * 0.08;
          arr[i * 3 + 2] = Math.sin(ang) * r;
        }
      }
      posAttr.needsUpdate = true;
    }
    if (state.thrusterLight) {
      state.thrusterLight.intensity = 4.2 + Math.sin(elapsed * 29.0) * 0.65;
    }
    const hoverBob = Math.sin(elapsed * 2.6) * 0.045;
    if (state.sceneMode === "garage") {
      vehicleAnchor.position.y = hoverBob;
    } else {
      arenaCarPivot.position.y = hoverBob;
    }
  }

  if (controls.enabled) {
    controls.update();
  }
  if (state.renderMode === "remaster") {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
}

boot();
animate();
