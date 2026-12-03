import * as THREE from "three";
import { applyVehicleSurface } from "./vehicleSurfaces.js";
import { blockTerrainStep } from "./drivingPhysics.js";
import { getHandlingDimensions, getHandlingProfile, stepVehicleHandling, resetHandling } from "./vehicleHandling.js";
import { stepVehicleSuspension, resetSuspension } from "./vehicleSuspension.js";
import { PoseInterpolation } from "./poseInterpolation.js";
import { ChaseHeightFilter } from "./chaseHeightFilter.js";
import { createBrowserBenchmark } from "./browserBenchmark.js";
import { FrameTiming } from "./frameTiming.js";
import { PerformanceMonitor } from "./performanceMonitor.js";
import { getQualitySettings, getRenderPixelRatio, AdaptiveResolution } from "./graphicsQuality.js";
import { ArenaPropBatch } from "./arenaPropBatch.js";
import { cloneAssetInstance, disposeAssetInstance, disposeTransientVehicleEffects } from "./assetInstances.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { setupVehicleLods } from "./vehicleLod.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import { ArenaCombatSystem, VEHICLE_SPECIALS, WEAPONS_DB, MAX_WEAPON_SLOTS, getNormalizedVehicleStats } from "./arenaCombat.js";
import { ArenaAudioEngine } from "./arenaAudio.js";
import { NativeMediaPlayer } from "./nativeMedia.js";
import { normalizeVehicleIndex, readGameKey } from "./inputPolicy.js";
import { ArenaDecalSystem } from "./arenaDecals.js";
import { NextGenVfxSystem } from "./arenaVfxNextGen.js";
import { ArenaLivingWorldSystem } from "./arenaLivingWorld.js";
import { resolveCarAgainstArenaColliders, sampleDrivableDeckHeight } from "./arenaCollision.js";
import {
  ARIZONA_SUN_DIR,
  PS3ColorGradeShader,
  evaluateTimeOfDay,
  loadArenaDetailTextures,
  createArenaAtmosphereUniforms,
  classifyPropSurfaceProfile,
  patchTerrainMaterialPS3,
  patchRoadMaterialPS3,
  patchPropMaterialPS3,
  buildPS3ArizonaSkyDome,
  createDesertDustVolume,
  createSunLensFlareSprite,
  createVehicleLightingRig,
  createArenaAtmosphereRig,
} from "./arenaGraphics.js";

// ---------------------------------------------------------------------------
// Scene, Camera & Renderer Setup
// ---------------------------------------------------------------------------
const browserBenchmark = createBrowserBenchmark();
const benchmarkSize = browserBenchmark && new URLSearchParams(location.search).get('benchmark_resolution') === '720p'
  ? { width: 1280, height: 720 } : null;
const getRenderViewport = () => benchmarkSize || { width: window.innerWidth, height: window.innerHeight };
const initialViewport = getRenderViewport();
const container = document.getElementById("viewport");
const loadingEl = document.getElementById("loading");

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(42, initialViewport.width / initialViewport.height, 0.15, 1800);
camera.position.set(5.4, 2.7, 6.2);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
renderer.info.autoReset = false;
renderer.setSize(initialViewport.width, initialViewport.height);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);
if (benchmarkSize) {
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.setProperty('height', 'auto', 'important');
}
renderer.domElement.addEventListener("webglcontextlost", () => browserBenchmark?.fail("WebGL context lost"));

// Post-Processing Composer for Next-Gen Remake HD (Optional GTAO + UnrealBloom + Volumetric God Rays/Grade + ACES Output)
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
gtaoPass.enabled = false; // Disabled by default for high FPS (enable in Ultra preset or GTAO checkbox!)
gtaoPass.blendIntensity = 0.52;
gtaoPass.updateGtaoMaterial({
  radius: 1.1,
  distanceExponent: 1.8,
  thickness: 1.3,
  scale: 1.1,
  samples: 6,
});
gtaoPass.updatePdMaterial({
  lumaPhi: 10,
  depthPhi: 2,
  normalPhi: 3,
  radius: 5,
  rings: 1,
  samples: 4,
});
// Exclude sky dome, sprites, decals, volumetric cones & additive VFX from GTAO G-Buffer!
gtaoPass.overrideVisibility = function () {
  const cache = this._visibilityCache;
  this.scene.traverse((object) => {
    cache.set(object, object.visible);
    if (!object.visible) return;
    if (object.isPoints || object.isLine || object.isSprite || object.userData?.noGTAO) {
      object.visible = false;
      return;
    }
    if (object.isMesh && object.material) {
      const m = Array.isArray(object.material) ? object.material[0] : object.material;
      if (m && (m.transparent || m.depthWrite === false || m.blending === THREE.AdditiveBlending)) {
        object.visible = false;
      }
    }
  });
};
// Guard scene.background during normal G-buffer render so sky pixels keep neutral 0x7777ff normals!
const _origGtaoRenderOverride = gtaoPass.renderOverride.bind(gtaoPass);
gtaoPass.renderOverride = function (rend, overrideMaterial, renderTarget, clearColor, clearAlpha) {
  const savedBg = this.scene.background;
  this.scene.background = null;
  _origGtaoRenderOverride(rend, overrideMaterial, renderTarget, clearColor, clearAlpha);
  this.scene.background = savedBg;
};
composer.addPass(gtaoPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.24, // strength: subtle cinematic glow on HDR plasma thrusters, sparks & peak chrome glints
  0.42, // radius
  1.06  // threshold: keep clearcoat paint crisp; bloom only true HDR plasma, sirens, sparks & sun glints
);
composer.addPass(bloomPass);
const ps3GradePass = new ShaderPass(PS3ColorGradeShader);
composer.addPass(ps3GradePass);
const outputPass = new OutputPass();
composer.addPass(outputPass);
const fxaaPass = new ShaderPass(FXAAShader);
composer.addPass(fxaaPass);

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

// Authentic PS1 I_Hover Pod Thruster Rig (activates whenever player picks up Hover Pods!)
const hoverPodRig = new THREE.Group();
hoverPodRig.visible = false;
hoverPodRig.userData.noGTAO = true;
const hoverPodUniforms = [];
for (const [hx, hz] of [[-1.15, 1.35], [1.15, 1.35], [-1.15, -1.35], [1.15, -1.35]]) {
  const g = new THREE.Group();
  g.position.set(hx, 0.36, hz);
  const coneGeo = new THREE.CylinderGeometry(0.28, 0.08, 0.95, 16, 6, true);
  coneGeo.translate(0, -0.475, 0);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0x38e8ff,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.userData.noGTAO = true;
  g.add(cone);
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.18, 0.50, 20),
    new THREE.MeshBasicMaterial({
      color: 0x80f8ff,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  halo.rotation.x = -Math.PI / 2;
  halo.userData.noGTAO = true;
  g.add(halo);
  hoverPodRig.add(g);
  hoverPodUniforms.push(cone);
}
arenaCarRoot.add(hoverPodRig);

const arenaContactShadow = createContactShadow();
arenaContactShadow.position.y = 0.08;
arenaCarRoot.add(arenaContactShadow);

const vehicleLightRig = createVehicleLightingRig();
arenaCarRoot.add(vehicleLightRig.group);

// Optimized Single-Cascade Sun Shadow (±88m @ 1024x1024) — 8x lighter than dual 2048x2048!
const arenaSunLight = new THREE.DirectionalLight(0xffe7bd, 3.35);
arenaSunLight.castShadow = true;
arenaSunLight.shadow.mapSize.set(1024, 1024);
arenaSunLight.shadow.camera.near = 10;
arenaSunLight.shadow.camera.far = 340;
const sFrustNear = 88;
arenaSunLight.shadow.camera.left = -sFrustNear;
arenaSunLight.shadow.camera.right = sFrustNear;
arenaSunLight.shadow.camera.top = sFrustNear;
arenaSunLight.shadow.camera.bottom = -sFrustNear;
arenaSunLight.shadow.bias = -0.00055;
arenaSunLight.shadow.normalBias = 0.055;
arenaSunLight.visible = false;
scene.add(arenaSunLight);
scene.add(arenaSunLight.target);

// Optional Far Cascade (enabled ONLY in Ultra preset!)
const arenaSunFarLight = new THREE.DirectionalLight(0xffe7bd, 0.0);
arenaSunFarLight.castShadow = false;
arenaSunFarLight.shadow.mapSize.set(1024, 1024);
arenaSunFarLight.shadow.camera.near = 10;
arenaSunFarLight.shadow.camera.far = 620;
const sFrustFar = 195;
arenaSunFarLight.shadow.camera.left = -sFrustFar;
arenaSunFarLight.shadow.camera.right = sFrustFar;
arenaSunFarLight.shadow.camera.top = sFrustFar;
arenaSunFarLight.shadow.camera.bottom = -sFrustFar;
arenaSunFarLight.shadow.bias = -0.0008;
arenaSunFarLight.shadow.normalBias = 0.12;
arenaSunFarLight.visible = false;
scene.add(arenaSunFarLight);
scene.add(arenaSunFarLight.target);

// Cool Arizona sky-bounce counter-light for shadow depth (toggled off in PS1 mode!)
const arenaRimLight = new THREE.DirectionalLight(0x7eb8ff, 0.85);
arenaRimLight.position.set(-90, 48, -110);
arenaRimLight.visible = false;
scene.add(arenaRimLight);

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
  arenaSunFarLight.visible = false;
  arenaRimLight.visible = false;
  gtaoPass.enabled = state.renderMode === "remaster" && state.gtaoEnabled;
  ps3GradePass.uniforms.uEnabled.value = state.renderMode === "remaster" ? 1.0 : 0.0;
  ps3GradePass.uniforms.uArenaMode.value = 0.0;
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
  timeOfDay: "golden", // "golden" | "sunset" | "night" | "cycle"
  todCyclePhase: 0.0,
  gtaoEnabled: false,
  qualityPreset: "balanced",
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
  detailTextures: null,
  atmosFogUniforms: createArenaAtmosphereUniforms(),
  desertDust: null,
  sunFlare: null,
  atmosRig: null,
  activeTod: null,
  shockwave: { active: false, x: 0, y: 0, z: 0, age: 0, duration: 0.65, strength: 0 },
  boostChroma: 0,
  boostVisual: 0,
  camKick: { back: 0, up: 0, side: 0, fov: 0 },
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
  const firstEffect = markerNode.children.length;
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
  for (const child of markerNode.children.slice(firstEffect)) child.userData.transientVehicleFX = true;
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

    if (!isPS1 && !isArenaWorld) {
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(upgradeToPhysicalMaterial);
      } else {
        obj.material = upgradeToPhysicalMaterial(obj.material);
      }
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    let meshIsTerrain = false;
    let meshIsRoad = false;
    let meshIsPitchBlack = false;
    for (let mi = 0; mi < mats.length; mi++) {
      const mat = mats[mi];
      if (mat.userData?.pitchBlackPortal || mat.name === "pitch_black_portal") {
        if (mat.isMeshBasicMaterial && mat.userData?.pitchBlackPortal) {
          meshIsPitchBlack = true;
          continue;
        }
        // Authentic PS1 pitch-black Mine Tunnel & Observatory Garage Bay interior opening!
        const blackMat = new THREE.MeshBasicMaterial({
          color: 0x000000,
          fog: false,
          side: THREE.DoubleSide,
        });
        blackMat.name = "pitch_black_portal";
        blackMat.userData = { pitchBlackPortal: true };
        if (Array.isArray(obj.material)) obj.material[mi] = blackMat;
        else obj.material = blackMat;
        mat.dispose();
        meshIsPitchBlack = true;
        continue;
      }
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
          if (mat.userData.isTerrain && mat.normalScale) {
            mat.normalScale.set(0.55, 0.55);
          } else if (mat.userData.isRoad && mat.normalScale) {
            mat.normalScale.set(0.50, 0.50);
          }
          mat.envMapIntensity = mat.userData.isTerrain
            ? 0.26
            : mat.userData.isRoad
            ? 0.22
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

      if (!isPS1) applyVehicleSurface(mat);
      for (const texKey of ["map", "normalMap", "roughnessMap", "metalnessMap"]) {
        const tex = mat[texKey];
        if (!tex) continue;
        const magFilter = texKey === 'map' ? (nearest ? THREE.NearestFilter : THREE.LinearFilter) : tex.magFilter;
        const minFilter = texKey === 'map' ? (nearest ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter) : tex.minFilter;
        const anisotropy = nearest ? 1 : Math.min(maxAniso, getQualitySettings(state.qualityPreset).anisotropy);
        if (tex.anisotropy !== anisotropy || tex.magFilter !== magFilter || tex.minFilter !== minFilter) {
          tex.anisotropy = anisotropy; tex.magFilter = magFilter; tex.minFilter = minFilter; tex.needsUpdate = true;
        }
      }
      mat.needsUpdate = true;
    }

    if (meshIsPitchBlack) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    } else if (meshIsRoad || meshIsTerrain) {
      obj.castShadow = false;
      obj.receiveShadow = !isPS1;
    } else if (!obj.material?.userData?.ps1Blend) {
      obj.castShadow = !isPS1;
      obj.receiveShadow = !isPS1;
    }
  });
}

function applyRenderMode(reloadModel = true) {
  renderer.shadowMap.needsUpdate = true;
  const isPS1 = state.renderMode === "ps1";
  container.classList.toggle("ps1-pixelated", isPS1);
  if (isPS1) {
    const scale = 240 / Math.max(window.innerHeight, 240);
    renderer.setPixelRatio(Math.max(scale, 0.22));
    renderer.shadowMap.enabled = false;
    renderer.toneMappingExposure = 1.0;
    gtaoPass.enabled = false;
    contactShadow.visible = false;
    arenaContactShadow.visible = false;
    arenaDecals.setVisible(false);
    nextGenVfx.setVisible(false);
    livingWorld.setVisible(false);
  } else {
    const qp = state.qualityPreset;
    const quality = getQualitySettings(qp);
    applyResolutionSettings();
    renderer.shadowMap.enabled = quality.shadows;
    renderer.toneMappingExposure = state.sceneMode === "arena" ? 1.13 : 1.16;
    gtaoPass.enabled = state.gtaoEnabled;
    bloomPass.enabled = quality.bloom;
    contactShadow.visible = true;
    arenaContactShadow.visible = true;
    arenaDecals.setVisible(true);
    nextGenVfx.setVisible(true);
    livingWorld.setVisible(true);
    nextGenVfx.setQuality(quality);
  }
  renderer.setSize(getRenderViewport().width, getRenderViewport().height, false);
  applyEnvironment(currentEnv);

  document.getElementById("btn-mode-remaster").classList.toggle("active", !isPS1);
  document.getElementById("btn-mode-ps1").classList.toggle("active", isPS1);

  if (reloadModel && state.manifest) {
    loadVehicle(state.vehicleIdx, state.variant, state.sceneMode === "garage").catch(showLoadError);
    if (state.sceneMode === "arena") {
      loadArenaAssets().catch(showLoadError);
    }
  } else {
    applyMaterialSettings(state.currentRoot);
    if (state.sceneMode === "arena") {
      applyMaterialSettings(arenaWorldGroup, true);
    }
  }
}

function applyResolutionSettings() {
  const viewport = getRenderViewport();
  const pr = getRenderPixelRatio(state.qualityPreset, viewport.width, viewport.height, window.devicePixelRatio, adaptiveResolution.scale);
  renderer.setPixelRatio(pr);
  renderer.setSize(getRenderViewport().width, getRenderViewport().height, false);
  composer.setPixelRatio(pr);
  composer.setSize(viewport.width, viewport.height);
  bloomPass.setSize(Math.floor(viewport.width * pr * 0.5), Math.floor(viewport.height * pr * 0.5));
  fxaaPass.uniforms.resolution.value.set(1 / Math.max(1, Math.floor(viewport.width * pr)), 1 / Math.max(1, Math.floor(viewport.height * pr)));
}

function updateVehicleUI(veh, varBundle) {
  const identity = veh.presentation;
  const pose = identity?.poses?.[0];
  document.getElementById('pilot-art').style.backgroundImage = identity?.background ? `url('/${identity.background}')` : '';
  for (const id of ['pilot-pose', 'quest-pilot-pose']) {
    const image = document.getElementById(id);
    image.hidden = !pose;
    if (pose) image.src = `/${pose}`;
    else image.removeAttribute('src');
    image.alt = `Imagem original de ${veh.driver}`;
  }
  document.getElementById('pilot-name').textContent = veh.driver;
  document.getElementById('pilot-faction').textContent = identity?.faction || '';
  document.getElementById('pilot-profile').hidden = !identity?.biography;
  document.getElementById('pilot-age').textContent = identity?.age ? `Idade: ${identity.age}` : '';
  document.getElementById('pilot-special').textContent = identity?.special_name ? `Especial: ${identity.special_name}` : '';
  document.getElementById('pilot-biography').textContent = identity?.biography || '';
  const saved = combatSystem.progressStore.load(state.vehicleIdx);
  const upgrades = saved.bonuses;
  const best = saved.bestQuestSeconds;
  document.getElementById('vehicle-progress').textContent =
    `SAVE • Salvage ${saved.salvage} • VEL ${upgrades.speed}/5 • ACEL ${upgrades.accel}/5 • BLIND ${upgrades.armor}/5 • ESQUIVA ${upgrades.avoid}/5` +
    ` • Hotrod: ${saved.hotrodUnlocked ? 'EVOLUÍDO' : 'SEM EVOLUÇÃO SALVA'}` +
    ` • Quest: ${saved.questCompleted ? 'CONCLUÍDA' : 'PENDENTE'}` +
    (best ? ` • Melhor tempo: ${String(Math.floor(best / 60)).padStart(2, '0')}:${String(Math.floor(best % 60)).padStart(2, '0')}` : '');
  const qualityKey = state.renderMode === "ps1" ? "ps1" : "hd";
  const varMeta = varBundle[qualityKey];
  const ps1Meta = varBundle.ps1;

  document.getElementById("veh-driver").textContent = veh.driver;
  document.getElementById("veh-name").textContent = veh.name;
  document.getElementById("veh-meta").textContent =
    `ID #${String(veh.index).padStart(2, "0")} • Overlay: SHARED/${veh.dll.toUpperCase()}.DLL`;

  // Native selection ratings use four separate bytes, with 200 as full scale.
  const norm = (key) => Math.max(0, Math.min(100, veh.raw_stats[key] / 2));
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
    const texLabel = qualityKey === 'hd' && varMeta.geometry_source === 'native_preserved'
      ? `${veh.textures_count} <span class="sub-val">originais restauradas + PBR</span>`
      : qualityKey === 'hd' && varMeta.geometry_source === 'authored'
      ? `${varMeta.texture_images} <span class="sub-val">mapas • materiais PBR</span>`
      : qualityKey === "hd"
        ? veh.ai_overrides_count > 0
          ? `${veh.textures_count} <span class="sub-val">(${veh.native_hd_matched} Nat 4× + ${veh.ai_overrides_count} IA)</span>`
          : veh.native_hd_matched > 0
          ? `${veh.textures_count} <span class="sub-val">(${veh.native_hd_matched} Nat 4× + PBR)</span>`
          : `${veh.textures_count} × 4× + PBR`
        : `${veh.textures_count} TIM`;

    document.getElementById("tech-title").textContent = varMeta.geometry_source === 'authored' ? 'MODELO REMASTERIZADO' : "TELEMETRIA DO ASSET EXTRAÍDO";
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
    const icon = state.manifest.vehicles[idx].presentation?.icons?.[idx === state.vehicleIdx ? 2 : 1];
    if (icon && el.querySelector('img')) el.querySelector('img').src = `/${icon}`;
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
function sampleArenaHeight(wx, wz, refY = null) {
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
  const terrainY = val * w.height_scale_cm;
  if (refY !== null) {
    const deckY = sampleDrivableDeckHeight(wx, wz, refY, arenaState.meta, combatSystem?.disabledColliderNodes);
    if (deckY > terrainY) return deckY;
  }
  return terrainY;
}

const _sunProjVec = new THREE.Vector3();
const _camFwdVec = new THREE.Vector3();
const _shockProjVec = new THREE.Vector3();
const _chaseTargetPos = new THREE.Vector3();
const _chaseTargetLook = new THREE.Vector3();
const _heightFogTargetCol = new THREE.Color();

function triggerCameraKick(back = 0, up = 0, side = 0, fov = 0) {
  if (state.sceneMode !== "arena") return;
  const ck = arenaState.camKick;
  ck.back = Math.max(-1.2, Math.min(1.4, ck.back + back));
  ck.up = Math.max(-0.4, Math.min(0.5, ck.up + up));
  ck.side = Math.max(-0.8, Math.min(0.8, ck.side + side));
  ck.fov = Math.max(-3.5, Math.min(4.5, ck.fov + fov));
}

function triggerScreenShockwave(wx, wy, wz, scale = 1.0, isBig = false) {
  if (state.renderMode === "ps1" || state.sceneMode !== "arena") return;
  const dist = camera.position.distanceTo(_shockProjVec.set(wx, wy, wz));
  if (dist > 145) return;
  const prox = Math.max(0.22, 1.0 - dist / 145);
  const str = Math.min(1.4, (isBig ? 1.25 : 0.85) * Math.min(1.5, scale) * prox);
  const sw = arenaState.shockwave;
  if (!sw.active || str >= sw.strength * (1 - sw.age / Math.max(sw.duration, 0.01))) {
    sw.active = true;
    sw.x = wx;
    sw.y = wy;
    sw.z = wz;
    sw.age = 0;
    sw.duration = isBig ? 0.72 : 0.52;
    sw.strength = str;
  }
}

function setTimeOfDay(mode, announce = false) {
  const valid = ["golden", "sunset", "night", "cycle"];
  state.timeOfDay = valid.includes(mode) ? mode : "golden";
  document.querySelectorAll(".chip[data-tod]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tod === state.timeOfDay);
  });
  if (state.sceneMode === "arena") {
    applyArenaEnvironment();
    applyTimeOfDay(0, clock.elapsedTime);
    syncArenaCarTransform();
  }
  if (announce) {
    const tod = evaluateTimeOfDay(state.timeOfDay, state.todCyclePhase);
    showActionPopup(`CLIMA: ${tod.label.toUpperCase()}`, state.timeOfDay === "night" ? "#7ab8ff" : "#ffd166");
  }
}

function applyTimeOfDay(dt = 0, elapsed = 0) {
  const isPS1 = state.renderMode === "ps1";
  if (isPS1) {
    ARIZONA_SUN_DIR.set(0.56, 0.44, 0.70).normalize();
    ps3GradePass.uniforms.uEnabled.value = 0.0;
    ps3GradePass.uniforms.uArenaMode.value = 0.0;
    arenaState.atmosRig?.update(elapsed, 0, false, true);
    return;
  }

  if (state.timeOfDay === "cycle" && dt > 0) {
    state.todCyclePhase = (state.todCyclePhase + dt / 95.0) % 1.0;
  }
  const tod = evaluateTimeOfDay(state.timeOfDay, state.todCyclePhase);
  arenaState.activeTod = tod;
  ARIZONA_SUN_DIR.copy(tod.sunDir);

  // Single-Cascade Sun Shadow by default (Ultra preset enables Far Cascade!)
  const useFarCascade = state.qualityPreset === "ultra";
  arenaSunLight.color.setHex(tod.sunColor);
  arenaSunLight.intensity = tod.sunIntensity * (useFarCascade ? 0.68 : 1.02);
  arenaSunFarLight.visible = useFarCascade;
  arenaSunFarLight.castShadow = useFarCascade;
  if (useFarCascade) {
    arenaSunFarLight.color.setHex(tod.sunColor);
    arenaSunFarLight.intensity = tod.sunIntensity * 0.36;
  } else {
    arenaSunFarLight.intensity = 0;
  }

  arenaRimLight.color.setHex(tod.rimColor);
  arenaRimLight.intensity = tod.rimIntensity;
  arenaRimLight.position.set(-tod.sunDir.x * 130, 52, -tod.sunDir.z * 130);

  hemiLight.color.setHex(tod.hemiSky);
  hemiLight.groundColor.setHex(tod.hemiGnd);
  hemiLight.intensity = tod.hemiInt;

  if (scene.background?.isColor) scene.background.setHex(tod.fogColor);
  else scene.background = new THREE.Color(tod.fogColor);
  if (scene.fog?.isFogExp2) {
    scene.fog.color.setHex(tod.fogColor);
    scene.fog.density = tod.fogDensity;
  } else {
    scene.fog = new THREE.FogExp2(tod.fogColor, tod.fogDensity);
  }
  renderer.toneMappingExposure = tod.exposure;

  if (arenaState.atmosFogUniforms) {
    _heightFogTargetCol.setHex(tod.nightFactor > 0.5 ? 0x16223a : 0xe0b57c);
    arenaState.atmosFogUniforms.uHeightFogColor.value.setHex(tod.fogColor).lerp(_heightFogTargetCol, 0.35);
    arenaState.atmosFogUniforms.uHeightFogDensity.value = 0.0044 + tod.nightFactor * 0.0008;
  }

  // Sync Sky Dome, Sun/Moon Corona Flare, Desert Dust & Volumetric Smoke Lighting
  if (arenaState.skyMesh?.material?.uniforms) {
    const u = arenaState.skyMesh.material.uniforms;
    u.uSunDir.value.copy(tod.sunDir);
    u.uSunCol.value.setHex(tod.sunColor);
    u.uZenith.value.setHex(tod.zenith);
    u.uMidSky.value.setHex(tod.midSky);
    u.uHorizon.value.setHex(tod.horizon);
    u.uGround.value.setHex(tod.ground);
    u.uNightFactor.value = tod.nightFactor;
  }
  if (arenaState.sunFlare) {
    arenaState.sunFlare.material.color.setHex(tod.nightFactor > 0.65 ? 0xbad6ff : tod.sunColor);
    arenaState.sunFlare.material.opacity = 0.72 * (1.0 - tod.nightFactor * 0.55);
  }
  if (arenaState.desertDust) {
    arenaState.desertDust.mat.opacity = 0.50 * (1.0 - tod.nightFactor * 0.65);
  }
  nextGenVfx.syncLighting(tod.sunDir, tod.sunColor, tod.nightFactor);
  arenaState.atmosRig?.update(elapsed, tod.nightFactor, combatSystem.events?.projectorAlive ?? true, false);

  // Project live Sun/Moon position onto screen space for Volumetric Crepuscular God Rays!
  camera.updateMatrixWorld();
  camera.getWorldDirection(_camFwdVec);
  const sunDot = _camFwdVec.dot(tod.sunDir);
  const sunFacing = THREE.MathUtils.smoothstep(sunDot, 0.12, 0.72);
  _sunProjVec.copy(camera.position).addScaledVector(tod.sunDir, 800).project(camera);

  const gu = ps3GradePass.uniforms;
  gu.uEnabled.value = 1.0;
  gu.uArenaMode.value = 1.0;
  gu.uTime.value = elapsed;
  gu.uSunScreenPos.value.set(_sunProjVec.x * 0.5 + 0.5, _sunProjVec.y * 0.5 + 0.5);
  gu.uSunFacing.value = _sunProjVec.z < 1.0 ? sunFacing : 0.0;
  gu.uGodRayStrength.value = tod.godRayStrength;
  gu.uSunRayColor.value.setHex(tod.sunColor);
  gu.uHeatHaze.value = tod.heatHaze;
  gu.uShadowTint.value.set(tod.gradeShadow[0], tod.gradeShadow[1], tod.gradeShadow[2]);
  gu.uHighTint.value.set(tod.gradeHigh[0], tod.gradeHigh[1], tod.gradeHigh[2]);
  gu.uChroma.value = Math.min(1.0, arenaState.boostChroma + combatSystem.player.shake * 0.45);

  // Update Screen-Space Refractive Explosion Shockwave Ring
  const sw = arenaState.shockwave;
  if (sw.active) {
    sw.age += dt;
    if (sw.age >= sw.duration) {
      sw.active = false;
      gu.uShockStrength.value = 0.0;
    } else {
      const t = sw.age / sw.duration;
      _shockProjVec.set(sw.x, sw.y, sw.z).project(camera);
      if (_shockProjVec.z < 1.0) {
        gu.uShockCenter.value.set(_shockProjVec.x * 0.5 + 0.5, _shockProjVec.y * 0.5 + 0.5);
        gu.uShockRadius.value = 0.04 + t * 0.58;
        gu.uShockStrength.value = sw.strength * (1.0 - t) * (1.0 - t);
      } else {
        gu.uShockStrength.value = 0.0;
      }
    }
  } else {
    gu.uShockStrength.value = 0.0;
  }
}

function applyArenaEnvironment() {
  const isPS1 = state.renderMode === "ps1";
  if (!envCache["sunset"]) {
    envCache["sunset"] = buildProceduralEnv("sunset");
  }
  scene.environment = isPS1 ? null : envCache["sunset"];

  keyLight.visible = false;
  rimLight.visible = false;
  underFill.visible = false;
  arenaSunLight.visible = true;
  const qp = state.qualityPreset || "high";
  arenaSunLight.castShadow = !isPS1 && qp !== "low";
  arenaSunFarLight.visible = !isPS1 && qp === "ultra";
  arenaSunFarLight.castShadow = !isPS1 && qp === "ultra";
  arenaRimLight.visible = !isPS1;
  gtaoPass.enabled = !isPS1 && state.gtaoEnabled;

  if (isPS1) {
    scene.background = new THREE.Color(0xd9c298);
    scene.fog = new THREE.FogExp2(0xd9c298, 0.0024);
    arenaSunLight.color.setHex(0xffe7bd);
    arenaSunLight.intensity = 1.85;
    hemiLight.color.setHex(0xffe9c7);
    hemiLight.groundColor.setHex(0x5a4332);
    hemiLight.intensity = 1.05;
    ps3GradePass.uniforms.uEnabled.value = 0.0;
    ps3GradePass.uniforms.uArenaMode.value = 0.0;
    vehicleLightRig.update(0, false, true);
  } else {
    applyTimeOfDay(0, clock.elapsedTime);
  }

  if (arenaState.desertDust) arenaState.desertDust.points.visible = !isPS1;
  if (arenaState.sunFlare) arenaState.sunFlare.visible = !isPS1;
  arenaDecals.setVisible(!isPS1);
  nextGenVfx.setVisible(!isPS1);
  livingWorld.setVisible(!isPS1);
}

let arenaLoadSeq = 0;
let arenaPropBatch = null;

let arenaLoading = false;
let questChanging = false;

function showLoadError(error) {
  console.error(error);
  const message = error?.message || (typeof error === 'string' ? error : 'Falha ao carregar um recurso');
  loadingEl.textContent = `Não foi possível carregar o jogo: ${message}. Recarregue a página para tentar novamente.`;
  loadingEl.classList.add("visible");
}

async function changeQuestMode(enabled) {
  if (questChanging || arenaLoading) return;
  questChanging = true;
  try {
    combatSystem.setGameMode("ffa");
    await loadArenaAssets();
    if (state.sceneMode === "arena") {
      combatSystem.setGameMode(enabled ? "quest" : "ffa");
      if (enabled && combatSystem.enemies.length !== 5) {
        await combatSystem.ensureEnemiesSpawned(state.renderMode);
        combatSystem.quest.enemiesTotal = combatSystem.enemies.length;
        combatSystem.player.hudDirty = true;
      }
      const rivalSelect = document.getElementById("arena-rival-count");
      if (rivalSelect) rivalSelect.disabled = enabled;
    }
    arenaState.chaseInit = false;
    audioEngine.playUI("ui_toggle_mode");
  } finally {
    questChanging = false;
  }
}

async function loadArenaAssets() {
  const sequence = ++arenaLoadSeq;
  arenaLoading = true;
  for (const id of ['btn-quest-toggle', 'btn-quest-restart']) document.getElementById(id).disabled = true;
  try {
    await loadArenaAssetsInternal(sequence);
  } finally {
    if (sequence === arenaLoadSeq) {
      arenaLoading = false;
      for (const id of ['btn-quest-toggle', 'btn-quest-restart']) document.getElementById(id).disabled = false;
    }
  }
}

async function loadArenaAssetsInternal(mySeq) {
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
    if (arenaAssetCache.has(url)) return cloneAssetInstance(arenaAssetCache.get(url));
    const gltf = await loader.loadAsync(url);
    arenaAssetCache.set(url, gltf.scene);
    return cloneAssetInstance(gltf.scene);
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

  if (q === "hd" && !arenaState.detailTextures) {
    arenaState.detailTextures = await loadArenaDetailTextures(
      texLoader,
      "/assets/arenas/route66",
      renderer.capabilities.getMaxAnisotropy()
    );
  }

  if (mySeq !== arenaLoadSeq) return;

  arenaPropBatch?.dispose();
  arenaPropBatch = null;
  while (arenaWorldGroup.children.length) {
    const child = arenaWorldGroup.children[0];
    disposeAssetInstance(child);
    arenaWorldGroup.remove(child);
  }
  arenaState.pickups = [];

  applyMaterialSettings(terrainScn, true);
  applyMaterialSettings(roadsScn, true);
  applyMaterialSettings(propsScn, true);

  // Inject PS3-Era World-Space Micro-Detail + Stratified Canyon Cliffs + Cracked Asphalt + Landmark PBR Shaders (HD only!)
  if (q === "hd" && arenaState.detailTextures) {
    const hf = arenaState.atmosFogUniforms;
    terrainScn.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) patchTerrainMaterialPS3(m, arenaState.detailTextures, hf);
    });
    roadsScn.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) patchRoadMaterialPS3(m, arenaState.detailTextures, hf);
    });
    const patchedByKey = new Map();
    propsScn.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      let cur = obj;
      let propName = obj.name || "";
      while (cur && !cur.name?.startsWith("obj_") && !cur.name?.startsWith("rubble_")) {
        cur = cur.parent;
      }
      if (cur?.name) propName = cur.name;
      const profile = classifyPropSurfaceProfile(propName);

      const applyPropPatch = (mat) => {
        if (!mat) return mat;
        const key = `${mat.uuid}:${profile}`;
        if (patchedByKey.has(key)) return patchedByKey.get(key);
        if (mat.userData?.__ps3PropPatched && mat.userData.__ps3Profile !== profile) {
          const cloned = mat.clone();
          cloned.userData = { ...cloned.userData, __ps3PropPatched: false };
          patchPropMaterialPS3(cloned, arenaState.detailTextures, profile, hf);
          patchedByKey.set(key, cloned);
          return cloned;
        }
        patchPropMaterialPS3(mat, arenaState.detailTextures, profile, hf);
        patchedByKey.set(key, mat);
        return mat;
      };

      obj.material = Array.isArray(obj.material) ? obj.material.map(applyPropPatch) : applyPropPatch(obj.material);
    });
  }

  propsScn.traverse((obj) => {
    if (obj.name && obj.name.startsWith("pickup_")) {
      arenaState.pickups.push({ obj, baseY: obj.position.y, phase: obj.position.x * 0.13 + obj.position.z * 0.09 });
    }
  });

  arenaWorldGroup.add(terrainScn);
  arenaWorldGroup.add(roadsScn);
  arenaWorldGroup.add(propsScn);

  // Build 66 Drive-In Projector Volumetric Cone & Route 66 Landmark Night Accent Lights!
  arenaState.atmosRig = createArenaAtmosphereRig(arenaState.meta);
  arenaWorldGroup.add(arenaState.atmosRig.group);

  if (arenaState.skyMesh) {
    arenaGroup.remove(arenaState.skyMesh);
    arenaState.skyMesh.geometry.dispose();
    arenaState.skyMesh.material.dispose();
  }
  arenaState.skyMesh = buildPS3ArizonaSkyDome(skyTex, state.renderMode === "ps1");
  arenaGroup.add(arenaState.skyMesh);

  if (!arenaState.desertDust) {
    arenaState.desertDust = createDesertDustVolume(260);
    arenaGroup.add(arenaState.desertDust.points);
  }
  if (!arenaState.sunFlare) {
    arenaState.sunFlare = createSunLensFlareSprite();
    arenaGroup.add(arenaState.sunFlare);
  }

  arenaState.loadedQuality = q;
  applyArenaEnvironment();
  updateArenaTelemetryUI();

  // Load real 3D PS1 weapons, Brown '?' & Green 'U.S. ARMY' crates, portals, flipbook VFX & 4 FFA AI rivals!
  await combatSystem.ensureEnemiesSpawned(state.renderMode, propsScn);
  if (mySeq !== arenaLoadSeq) return;
  // Build Pillar 4 High-Poly Living Landmarks (Opening Observatory Dome, Chain-Exploding Gas Pumps,
  // Reflective Diner/Station Interiors, 66 Drive-In Projector Beam & GPU-Instanced Desert Flora/Rocks)!
  livingWorld.buildForArena(
    arenaState.meta,
    propsScn,
    state.renderMode === "ps1",
    q === "hd" ? arenaState.detailTextures : null
  );
  arenaPropBatch = new ArenaPropBatch(propsScn, arenaWorldGroup);
  if (state.currentRoot) {
    combatSystem.attachPlayerVehicle(state.currentRoot, state.vehicleIdx, state.variant, state.renderMode);
  }
  if (combatSystem.gameMode === "quest") combatSystem.setGameMode("quest");
  renderWeaponStripUI();

  // Pre-compile scene & combat VFX shaders while loading overlay is visible to prevent mid-combat hitches
  combatSystem.prewarmVfxMaterials(renderer, scene, camera);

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
  resetHandling(c);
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
  const mine0 = arenaState.meta.portals?.find((p) => p.id === "mine_0051") || arenaState.meta.portals?.[0];
  const presets = {
    crater: { x: 88, z: -48, yaw: Math.PI * 0.5 }, // Facing Meteor_Ant central meteorite & Giant Alien Ant!
    donut: { x: -252, z: 14, yaw: Math.PI }, // Facing Super Donuts, Police #1 & Speed Limit 55!
    portal: mine0
      ? {
          x: mine0.exit_x + Math.sin(mine0.exit_yaw) * 16,
          z: mine0.exit_z + Math.cos(mine0.exit_yaw) * 16,
          yaw: mine0.exit_yaw + Math.PI, // Facing straight into Mine Tunnel #1 pitch-black entrance!
        }
      : { x: -246, z: -186, yaw: 0 },
    special: { x: 266, z: 54, yaw: 1.4 }, // Ridge facing the authentic rare Green 'U.S. ARMY' Special Crate!
    drivein: lm.Theatre ? { x: lm.Theatre.x - 16, z: lm.Theatre.z + 32, yaw: 2.68 } : { x: -96, z: 46, yaw: 2.68 },
    observatory: lm.Observatory
      ? { x: lm.Observatory.x + 2.0, z: lm.Observatory.z + 32.0, yaw: Math.PI } // Driveway facing Front Garage Bay Door!
      : { x: -190, z: -80, yaw: Math.PI },
    station: lm.ServiceStation ? { x: lm.ServiceStation.x - 12, z: lm.ServiceStation.z + 18, yaw: 2.55 } : { x: -65, z: -96, yaw: 2.55 },
    billboard: { x: -256, z: 18.5, yaw: Math.PI * 0.5 }, // Straight approach underneath Billboard #49!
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
  resetHandling(c);
  c.grounded = true;
  arenaState.chaseInit = false;
  syncArenaCarTransform();
  if (key === "observatory") {
    livingWorld.triggerObservatoryDomeOpen(7.5);
  }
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
  nativeMedia.stopVoice();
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
    ? "Free-For-All Meteor Crater • Caixas Marrons (?) & Caixas Verdes (Especial) • 3 Túneis Portal"
    : "Arraste para orbitar • Scroll para zoom • Botão direito para mover";
  document.getElementById("hint-right").innerHTML = isArena
    ? "<kbd>WASD</kbd> Dirigir • <kbd>F</kbd>/Clique Atirar • <kbd>V/B/Z</kbd> Combos • <kbd>G</kbd> Especial • <kbd>C</kbd> Retrovisor • <kbd>TAB</kbd> Mira • <kbd>L</kbd> Clima • <kbd>M</kbd> Menu"
    : "<kbd>←</kbd> <kbd>→</kbd> Veículo • <kbd>U</kbd> Stock/Hotrod • <kbd>R</kbd> Remaster/PS1 • <kbd>N</kbd> Som • <kbd>H</kbd> HUD";

  audioEngine.syncMusicForMode(mode);
  audioEngine.playUI(isArena ? "ui_enter_arena" : "ui_toggle_mode");

  if (isArena) {
    setArenaCameraMode(arenaState.cameraMode);
    await loadArenaAssets();
    syncArenaCarTransform();
    applyRenderMode(false);
  } else {
    if (combatSystem.gameMode === "quest") combatSystem.setGameMode("ffa");
    audioEngine.stopAllArenaLoops();
    combatSystem.attachPlayerVehicle(null, state.vehicleIdx, state.variant, state.renderMode);
    controls.enabled = true;
    camera.fov = 42;
    camera.updateProjectionMatrix();
    applyRenderMode(false);
    // Reframe showroom camera on current car
    if (state.manifest) {
      await loadVehicle(state.vehicleIdx, state.variant, true);
    }
  }
}

function syncArenaCarTransform() {
  const c = arenaState.car;
  arenaCarRoot.position.set(c.x, c.y, c.z);
  arenaCarRoot.rotation.order = "YXZ";
  arenaCarRoot.rotation.set(c.pitch, c.yaw, c.roll);

  // Dual-Cascade Sun Shadows along live ARIZONA_SUN_DIR:
  //   1) Near Cascade (±36m) snapped to 0.25m texel grid for rock-solid razor-sharp car & prop shadows!
  const sxNear = Math.round(c.x * 4) * 0.25;
  const szNear = Math.round(c.z * 4) * 0.25;
  arenaSunLight.position.set(
    sxNear + ARIZONA_SUN_DIR.x * 130,
    c.y + ARIZONA_SUN_DIR.y * 130,
    szNear + ARIZONA_SUN_DIR.z * 130
  );
  arenaSunLight.target.position.set(sxNear, c.y, szNear);
  arenaSunLight.target.updateMatrixWorld();

  //   2) Optional Far Cascade (Ultra preset only — skipped in High/Medium/Low for huge GPU savings!)
  if (arenaSunFarLight.visible) {
    const sxFar = Math.round(c.x * 0.5) * 2.0;
    const szFar = Math.round(c.z * 0.5) * 2.0;
    arenaSunFarLight.position.set(
      sxFar + ARIZONA_SUN_DIR.x * 240,
      c.y + ARIZONA_SUN_DIR.y * 240,
      szFar + ARIZONA_SUN_DIR.z * 240
    );
    arenaSunFarLight.target.position.set(sxFar, c.y, szFar);
    arenaSunFarLight.target.updateMatrixWorld();
  }

  if (arenaState.skyMesh) {
    arenaState.skyMesh.position.set(c.x, c.y, c.z);
  }
  if (arenaState.sunFlare) {
    arenaState.sunFlare.position.set(
      c.x + ARIZONA_SUN_DIR.x * 760,
      c.y + ARIZONA_SUN_DIR.y * 760,
      c.z + ARIZONA_SUN_DIR.z * 760
    );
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

  const wheelSusp = [];
  gltfScene.updateMatrixWorld(true);
  for (const wObj of topWheelNodes) {
    wheelNodes.push(wObj);
    let suspNode = wObj;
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
        suspNode = steerPivot;
      } else {
        frontWheelNodes.push(wObj);
      }
    }
    wheelSusp.push({
      node: suspNode,
      baseY: suspNode.position.y,
      lx: suspNode.position.x,
      lz: suspNode.position.z,
      travel: 0,
    });
  }

  applyMaterialSettings(gltfScene);
  setupVehicleLods(gltfScene);
  return {
    wheelNodes,
    frontWheelNodes,
    wheelSusp,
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
  popupTimer = 2.2;
}

const killFeedItems = [];
function pushKillFeed(text, color = "#ffa502") {
  const el = document.getElementById("kill-feed");
  if (!el) return;
  const item = document.createElement("div");
  item.className = "kill-feed-item";
  item.style.color = color;
  item.textContent = text;
  el.prepend(item);
  killFeedItems.unshift({ el: item, life: 4.5 });
  while (killFeedItems.length > 3) {
    const old = killFeedItems.pop();
    old.el.remove();
  }
}

function triggerPortalWarpFlash() {
  arenaState.chaseInit = false; // Snap chase camera cleanly behind exit mine tunnel!
  const el = document.getElementById("warp-flash");
  if (!el) return;
  el.classList.add("active");
  requestAnimationFrame(() => {
    setTimeout(() => el.classList.remove("active"), 40);
  });
}

// Pilar 6: Hit-Marker Flash + Screen-Projected Floating Damage Numbers & TOTALED Slow-Mo Kill-Cam!
let _hitMarkerTimeout = null;
const _dmgProjVec = new THREE.Vector3();
function triggerHitDamageMarker(wx, wy, wz, dmg, isWhammy = false) {
  if (state.hitMarkersEnabled === false || state.sceneMode !== "arena") return;
  const hm = document.getElementById("hit-marker-x");
  if (hm) {
    hm.classList.add("flash");
    clearTimeout(_hitMarkerTimeout);
    _hitMarkerTimeout = setTimeout(() => hm.classList.remove("flash"), 130);
  }
  const layer = document.getElementById("damage-layer");
  if (!layer || dmg < 2) return;
  _dmgProjVec.set(wx, wy, wz).project(camera);
  if (_dmgProjVec.z > 1) return;
  const sx = (_dmgProjVec.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 28;
  const sy = (-_dmgProjVec.y * 0.5 + 0.5) * window.innerHeight + (Math.random() - 0.5) * 16;
  const el = document.createElement("div");
  el.className = `dmg-num${isWhammy ? " whammy" : ""}`;
  el.style.left = `${sx}px`;
  el.style.top = `${sy}px`;
  el.textContent = isWhammy ? `-${dmg} WHAMMY!` : `-${dmg}`;
  layer.appendChild(el);
  while (layer.children.length > 14) layer.firstChild.remove();
  setTimeout(() => el.remove(), 790);
}

function triggerTotaledKillCam() {
  if (state.killCamEnabled === false || state.sceneMode !== "arena") return;
  arenaState.killCamTimer = 0.68;
  document.getElementById("killcam-vignette")?.classList.add("active");
}

function applyQualityPreset(preset, announce = false) {
  state.qualityPreset = getQualitySettings(preset) === getQualitySettings('balanced') ? 'balanced' : preset;
  preset = state.qualityPreset;
  adaptiveResolution.reset();
  performanceMonitor.reset();
  const chkGtao = document.getElementById("chk-gtao");
  if (chkGtao) {
    state.gtaoEnabled = preset === "ultra";
    chkGtao.checked = state.gtaoEnabled;
  }
  document.querySelectorAll(".chip[data-qpreset]").forEach((b) => {
    b.classList.toggle("active", b.dataset.qpreset === preset);
  });
  applyRenderMode(false);
  if (state.sceneMode === "arena") applyArenaEnvironment();
  if (announce) {
    const names = {
      balanced: "EQUILIBRADO (RESOLUÇÃO AUTOMÁTICA)",
      ultra: "ULTRA (GTAO + DUAL SHADOWS)",
      high: "ALTO (OTIMIZADO • SOMBRAS + BLOOM)",
      medium: "MÉDIO (1× DPR • LEVE)",
      low: "LEVE (MÁXIMO FPS)",
    };
    showActionPopup(`GRÁFICOS: ${names[preset] || preset.toUpperCase()}`, "#27d3c6");
  }
}

const audioEngine = new ArenaAudioEngine();
const nativeMedia = new NativeMediaPlayer({
  audioEngine,
  onStatus: (message) => { document.getElementById('original-media-status').textContent = message; },
  onPauseChange: () => {
    for (const key of Object.keys(arenaState.keys)) arenaState.keys[key] = false;
    arenaState.mouseFire = false;
    frameTiming.reset();
  },
});
audioEngine.playOutcomeVoice = (vehicle, success) => nativeMedia.playOutcomeVoice(vehicle, success);
audioEngine.stopOutcomeVoice = () => nativeMedia.stopVoice();
const arenaDecals = new ArenaDecalSystem(arenaGroup, sampleArenaHeight);
const nextGenVfx = new NextGenVfxSystem(arenaGroup, sampleArenaHeight, ARIZONA_SUN_DIR, arenaState.car);

const combatSystem = new ArenaCombatSystem({
  arenaGroup,
  sampleHeight: sampleArenaHeight,
  getArenaMeta: () => arenaState.meta,
  getManifest: () => state.manifest,
  loadGlbClone: async (url) => {
    if (modelCache.has(url)) return cloneAssetInstance(modelCache.get(url));
    const gltf = await loader.loadAsync(url);
    modelCache.set(url, gltf.scene);
    return cloneAssetInstance(gltf.scene);
  },
  prepareVehicleRoot: setupVehicleRig,
  applyMaterials: applyMaterialSettings,
  createContactShadow,
  getPlayerCar: () => arenaState.car,
  getPlayerVehicleIndex: () => state.vehicleIdx,
  getPlayerVariant: () => state.variant,
  getRenderMode: () => state.renderMode,
  onPopup: showActionPopup,
  onKillFeed: pushKillFeed,
  onPortalWarp: triggerPortalWarpFlash,
  onSalvageHotrodEvolve: () => {
    const veh = state.manifest?.vehicles?.[state.vehicleIdx];
    if (state.variant === "stock" && veh?.variants?.upgraded) {
      audioEngine.playUI("ui_upgrade_car");
      loadVehicle(state.vehicleIdx, "upgraded", false).catch(showLoadError);
    }
  },
  onHitDamage: triggerHitDamageMarker,
  onTotaledKillCam: triggerTotaledKillCam,
  audio: audioEngine,
  decals: arenaDecals,
  nextGenVfx,
  onExplosionShock: triggerScreenShockwave,
  onCameraKick: triggerCameraKick,
});
const livingWorld = new ArenaLivingWorldSystem(arenaGroup, sampleArenaHeight, combatSystem);
combatSystem.livingWorld = livingWorld;

function renderWeaponStripUI() {
  const strip = document.getElementById("weapon-strip");
  if (!strip) return;
  const p = combatSystem.player;
  strip.innerHTML = "";

  // Slot [1]: Permanent Machine Gun (∞)
  const mgActive = p.activeSlot === -1;
  const mgBtn = document.createElement("button");
  mgBtn.className = `wep-slot${mgActive ? " active" : ""}`;
  mgBtn.innerHTML = `
    <div class="wep-slot-top"><span>1 MG</span><img class="wep-led" src="/assets/combat/hud/${mgActive ? "hud_led_amber.png" : "hud_led_green.png"}" alt="" /></div>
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
      const isAct = p.activeSlot === i;
      btn.className = `wep-slot${isAct ? " active" : ""}`;
      btn.innerHTML = `
        <div class="wep-slot-top"><span style="color:${def.color}">${i + 2} ${def.short}</span><img class="wep-led" src="/assets/combat/hud/${isAct ? "hud_led_amber.png" : "hud_led_green.png"}" alt="" /></div>
        <img class="wep-icon" src="${def.icon}" alt="${def.short}" />
        <div class="wep-ammo">${slot.ammo}</div>
      `;
      btn.addEventListener("click", () => combatSystem.selectSlot(i));
    } else {
      btn.className = "wep-slot empty";
      btn.innerHTML = `
        <div class="wep-slot-top"><span>${i + 2}</span><span>SLOT ${i + 1}</span></div>
        <div class="wep-empty-dash">VAZIO</div>
        <div class="wep-name">CAIXA ?</div>
      `;
    }
    strip.appendChild(btn);
  }

  // Slot [5]: Dedicated RARE GREEN CRATE Special Weapon Slot (unique per car!)
  const spInfo = combatSystem.getPlayerSpecialInfo();
  const spBtn = document.createElement("button");
  const spHas = p.specialAmmo > 0;
  const spAct = p.activeSlot === 3 && spHas;
  spBtn.className = `wep-slot special-slot${spAct ? " active" : ""}${spHas ? "" : " empty"}`;
  spBtn.innerHTML = spHas
    ? `
      <div class="wep-slot-top"><span style="color:#39ff88">5 SPEC</span><img class="wep-led" src="/assets/combat/hud/${spAct ? "hud_led_amber.png" : "hud_led_green.png"}" alt="" /></div>
      <img class="wep-icon" src="/assets/combat/hud/icon_special.png" alt="SPECIAL" />
      <div class="wep-ammo" style="color:#39ff88">${p.specialAmmo}</div>
    `
    : `
      <div class="wep-slot-top"><span style="color:#39ff88">5 SPEC</span><span>G</span></div>
      <img class="wep-icon" src="/assets/combat/hud/icon_special.png" alt="SPECIAL" style="opacity:0.35" />
      <div class="wep-name" style="color:#39ff88">CAIXA VERDE</div>
    `;
  spBtn.title = spInfo.name;
  spBtn.addEventListener("click", () => {
    if (p.specialAmmo > 0) combatSystem.selectSlot(3);
  });
  strip.appendChild(spBtn);

  const activeWep = combatSystem.getActivePlayerWeapon();
  const activeEl = document.getElementById("hud-active-wep");
  if (activeEl) {
    activeEl.textContent = activeWep.name;
    activeEl.style.color = activeWep.color;
  }

  // Live HUD badge showing all 3 Authentic PS1 Secret Combos ([V] / [B] / [Z]) for equipped weapon!
  const comboEl = document.getElementById("hud-combo-hint");
  if (comboEl) {
    const slot = (p.activeSlot >= 0 && p.activeSlot < MAX_WEAPON_SLOTS) ? p.slots[p.activeSlot] : null;
    if (slot && activeWep.combos?.length) {
      comboEl.innerHTML =
        "⚡ " +
        activeWep.combos
          .map((c) => {
            const ok = slot.ammo >= c.cost;
            return `<span class="combo-item${ok ? "" : " dim"}">[${c.key}] ${c.name} (${c.cost})</span>`;
          })
          .join(" • ");
      comboEl.classList.remove("hidden");
    } else {
      comboEl.classList.add("hidden");
    }
  }
  p.hudDirty = false;
}

const _projVec = new THREE.Vector3();
let hudAccum = 0;
function setHudText(id, value) {
  const element = document.getElementById(id);
  const text = String(value);
  if (element && element.textContent !== text) element.textContent = text;
}
function updateBattleHUD(dt) {
  hudAccum += dt;
  if (hudAccum < 1 / 30 && !combatSystem.player.hudDirty) return;
  dt = hudAccum;
  hudAccum = 0;
  if (popupTimer > 0) {
    popupTimer -= dt;
    if (popupTimer <= 0) document.getElementById("action-popup")?.classList.remove("visible");
  }
  for (let i = killFeedItems.length - 1; i >= 0; i--) {
    killFeedItems[i].life -= dt;
    if (killFeedItems[i].life <= 0) {
      killFeedItems[i].el.remove();
      killFeedItems.splice(i, 1);
    }
  }

  const p = combatSystem.player;
  const hpRatio = Math.max(0, Math.min(1, p.hp / Math.max(p.maxHp, 1)));
  // Authentic PS1 Vertical 18-Segment Armor Gauge (HUD.TBL[2] + HUD.TBL[3])!
  const armorMask = document.getElementById("hud-armor-mask");
  if (armorMask) armorMask.style.height = `${Math.round(hpRatio * 114)}px`;
  const armorVal = document.getElementById("hud-armor-val");
  if (armorVal) {
    armorVal.textContent = String(Math.ceil(p.hp));
    armorVal.style.color = hpRatio > 0.55 ? "#51ff9a" : hpRatio > 0.25 ? "#ffd32a" : "#ff4757";
  }

  setHudText("hud-kills", String(p.kills));
  const aliveEl = document.getElementById("hud-alive");
  if (aliveEl) {
    const totalRivals = combatSystem.enemies.length;
    let aliveRivals = 0;
    for (const en of combatSystem.enemies) if (en.alive) aliveRivals++;
    aliveEl.textContent = `${aliveRivals}/${totalRivals}`;
    aliveEl.style.color = aliveRivals === 0 ? "#51ff9a" : aliveRivals <= 1 ? "#ffd32a" : "#ff8c6b";
  }
  setHudText("hud-score", p.score.toLocaleString("pt-BR"));
  const salvEl = document.getElementById("hud-salvage");
  if (salvEl) salvEl.textContent = String(p.salvage);

  // Active PS1 Powerup Badges (Green Shield, Blue X 2x Damage, Yellow Zig-Zag Radar Jammer!)
  const bSh = document.getElementById("badge-shield");
  if (bSh) {
    bSh.classList.toggle("hidden", p.shield <= 0.5);
    if (p.shield > 0.5) setHudText("badge-shield-val", String(Math.ceil(p.shield)));
  }
  const bDb = document.getElementById("badge-double");
  if (bDb) {
    bDb.classList.toggle("hidden", p.doubleTimer <= 0.1);
    if (p.doubleTimer > 0.1) setHudText("badge-double-val", `2× ${Math.ceil(p.doubleTimer)}s`);
  }
  const bJm = document.getElementById("badge-jammer");
  if (bJm) {
    bJm.classList.toggle("hidden", p.jammerTimer <= 0.1);
    if (p.jammerTimer > 0.1) setHudText("badge-jammer-val", `JAM ${Math.ceil(p.jammerTimer)}s`);
  }
  const bHv = document.getElementById("badge-hover");
  if (bHv) {
    bHv.classList.toggle("hidden", p.hoverTimer <= 0.1);
    if (p.hoverTimer > 0.1) setHudText("badge-hover-val", `HOVER ${Math.ceil(p.hoverTimer)}s`);
  }

  // Active Special Status Badge + Incoming Rival Special Threat Alert (Star Power / Hades Gate / Tribal Magic / Chain Lightning)
  const specHud = combatSystem.getSpecialHudStatus();
  const bSp = document.getElementById("badge-special-active");
  if (bSp) {
    const act = specHud.playerActive;
    bSp.classList.toggle("hidden", !act);
    if (act) {
      setHudText("badge-special-label", act.label);
      const fill = document.getElementById("badge-special-fill");
      if (fill) fill.style.width = `${Math.round((1 - act.progress) * 100)}%`;
    }
  }
  const threatEl = document.getElementById("hud-threat-alert");
  if (threatEl) {
    const th = specHud.incomingThreat;
    threatEl.classList.toggle("hidden", !th);
    if (th) {
      threatEl.textContent = th.label;
      threatEl.style.borderColor = th.color;
      threatEl.style.boxShadow = `0 0 18px ${th.color}88`;
      threatEl.classList.toggle("urgent", Boolean(th.urgent));
    }
  }

  // Update Route 66 Quest Mode Objective Card when active!
  const qCard = document.getElementById("quest-card");
  if (qCard) {
    const q = combatSystem.quest;
    qCard.classList.toggle("hidden", !q.active);
    if (q.active) {
      const mm = String(Math.floor(q.elapsed / 60)).padStart(2, "0");
      const ss = String(Math.floor(q.elapsed % 60)).padStart(2, "0");
      const tEl = document.getElementById("quest-timer");
      if (tEl) tEl.textContent = `${q.completed ? "✔ " : q.failed ? "✖ " : ""}${mm}:${ss}`;
      setHudText("quest-faction", `★ QUEST: ${q.faction}`);
      setHudText("quest-briefing", q.briefing);
      setHudText("quest-original-objectives", q.objectives);
      const itemNames = { briefcase: "💼 Maletas", bomb: "💣 Bombas", gas: "⛽ Galões" };
      const itemsEl = document.getElementById("quest-obj-items");
      itemsEl.textContent = `${itemNames[q.kind]}: ${q.collected} / ${q.required}`;
      itemsEl.classList.toggle("done", q.collected >= q.required);
      const factionEl = document.getElementById("quest-obj-faction");
      factionEl.textContent = q.kind === "briefcase"
        ? `🔭 Observatório: ${q.observatoryAlive ? "PROTEGIDO" : "DESTRUÍDO"}`
        : q.kind === "bomb" ? `⛽ Postos destruídos: ${q.stationsDestroyed} / ${q.stationsTotal}`
        : `🚓 Polícia: ${q.policeClear ? "SEM PERSEGUIÇÃO" : "DESPISTE AS VIATURAS"}`;
      factionEl.classList.toggle("done", q.kind === "briefcase" ? q.observatoryAlive
        : q.kind === "bomb" ? q.stationsDestroyed >= q.stationsTotal : q.policeClear);
      factionEl.classList.toggle("warn", q.failed);
      const resultEl = document.getElementById("quest-result");
      resultEl.textContent = q.completed ? `VITÓRIA! ${p.score} PTS • ${mm}:${ss}`
        : q.failed ? `DERROTA: ${q.failureReason}` : "";
      resultEl.dataset.result = q.completed ? "completed" : q.failed ? "failed" : "active";
      const eEl = document.getElementById("quest-obj-enemies");
      if (eEl) {
        const value = `💀 Eliminar Rivais: <b>${q.enemiesDefeated} / ${q.enemiesTotal}</b>`;
        if (eEl.innerHTML !== value) eEl.innerHTML = value;
        eEl.classList.toggle("done", q.enemiesDefeated >= q.enemiesTotal);
      }
    }
  }

  const questButton = document.getElementById("btn-quest-toggle");
  questButton.classList.toggle("active", combatSystem.quest.active);
  questButton.textContent = combatSystem.quest.active ? "★ QUEST ON" : "★ QUEST";
  if (p.hudDirty) renderWeaponStripUI();

  // Draw rotating PS1 Radar at 20 Hz (cuts 2D Canvas CPU cost by 66% with identical smoothness!)
  arenaState.radarAccum = (arenaState.radarAccum || 0) + dt;
  if (arenaState.radarAccum >= 0.05) {
    arenaState.radarAccum = 0;
    const radarCanvas = document.getElementById("radar-canvas");
    if (radarCanvas) combatSystem.drawRadar(radarCanvas);
  }

  // Project Dynamic PS1 Target Lock-On Reticle over locked enemy!
  const retEl = document.getElementById("lock-reticle");
  const le = combatSystem.lockedEnemy;
  if (retEl && le && le.alive && arenaState.cameraMode === "chase") {
    _projVec.set(le.x, le.y + 1.85, le.z).project(camera);
    if (_projVec.z < 1.0) {
      const sx = (_projVec.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-_projVec.y * 0.5 + 0.5) * window.innerHeight;
      retEl.style.left = `${sx}px`;
      retEl.style.top = `${sy}px`;
      retEl.className = `lock-reticle arena-only visible state-${combatSystem.lockState}`;

      const distM = Math.round(Math.hypot(le.x - arenaState.car.x, le.z - arenaState.car.z));
      const stEl = document.getElementById("lock-status");
      if (stEl) {
        stEl.textContent =
          combatSystem.lockState === "wrecked" ? "WRECKED • TOTAL IT!" :
          combatSystem.lockState === "jammed"  ? "JAMMED!" :
          combatSystem.lockState === "locked"  ? `LOCKED • ${distM}m` :
          `TRACKING • ${distM}m`;
      }
      setHudText("lock-label", le.name.toUpperCase());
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
    lookBack: Boolean(gp.buttons[11]?.pressed || gp.buttons[8]?.pressed),
  };
}

function updateArenaDriving(dt, elapsed) {
  if (!arenaState.meta || arenaLoading) return;
  if (combatSystem.quest.active && (combatSystem.quest.completed || combatSystem.quest.failed)) {
    return;
  }
  const c = arenaState.car;
  const k = arenaState.keys;
  const gp = pollGamepad();
  const veh = state.manifest ? state.manifest.vehicles[state.vehicleIdx] : null;
  const alive = combatSystem.player.deadTimer <= 0 && !c.nativeControl;

  // Preserve the native relative ratings in the remaster handling model.
  const vStats = getNormalizedVehicleStats(veh?.raw_stats);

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

  // Sample exact terrain & drivable CraterPlatform deck slope beneath wheels!
  const hF = sampleArenaHeight(c.x + fx * 1.9, c.z + fz * 1.9, c.y);
  const hB = sampleArenaHeight(c.x - fx * 1.9, c.z - fz * 1.9, c.y);
  const hL = sampleArenaHeight(c.x + rx * 1.3, c.z + rz * 1.3, c.y);
  const hR = sampleArenaHeight(c.x - rx * 1.3, c.z - rz * 1.3, c.y);
  const forwardGrade = (hF - hB) / 3.8;
  const lateralGrade = (hL - hR) / 2.6;

  const isHovering = alive && combatSystem.player.hoverTimer > 0;
  const profile = arenaState.handlingProfile ||= getHandlingProfile(vStats);
  const handling = stepVehicleHandling(c, dt, {
    stats: vStats, profile, bonuses: combatSystem.player.salvageBonuses,
    throttle, steer: steerIn, handbrake, boost, hovering: isHovering,
    forwardGrade, lateralGrade,
  });
  const fwdSpeed = handling.forwardSpeed;
  const latSpeed = handling.lateralSpeed;
  const nfx = Math.sin(c.yaw), nfz = Math.cos(c.yaw);
  const nrx = Math.cos(c.yaw), nrz = -Math.sin(c.yaw);

  const groundY = sampleArenaHeight(c.x, c.z, c.y);
  if (!c.nativeControl) {
    const oldX = c.x, oldZ = c.z;
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    blockTerrainStep(c, oldX, oldZ, sampleArenaHeight, isHovering);

    // Keep inside playable Meteor Crater canyon basin
    const w = arenaState.meta.world;
    const pad = 16;
    if (c.x < w.min_x + pad) { c.x = w.min_x + pad; c.vx = Math.abs(c.vx) * 0.35; }
    if (c.x > w.max_x - pad) { c.x = w.max_x - pad; c.vx = -Math.abs(c.vx) * 0.35; }
    if (c.z < w.min_z + pad) { c.z = w.min_z + pad; c.vz = Math.abs(c.vz) * 0.35; }
    if (c.z > w.max_z - pad) { c.z = w.max_z - pad; c.vz = -Math.abs(c.vz) * 0.35; }

    // Exact native PS1 3D OBB & Convex Half-Space collision (height-aware: passes cleanly under Billboards & through alleys!)
    const preColSpd = Math.hypot(c.vx, c.vz);
    const hitDoors = resolveCarAgainstArenaColliders(
      c,
      arenaState.carRadius,
      profile.collisionHeight,
      arenaState.meta,
      combatSystem.disabledColliderNodes
    );
    const wallImpact = preColSpd - Math.hypot(c.vx, c.vz);
    if (wallImpact > 6.5) {
      audioEngine.playCarImpact(c.x, c.y + 1.0, c.z, wallImpact);
      nextGenVfx.spawnSparkBurst(c.x, c.y + 0.95, c.z, Math.min(24, Math.round(wallImpact * 1.5)), 13);
      triggerCameraKick(0.55, 0.12, (Math.random() - 0.5) * 0.45, -1.6);
    } else if (wallImpact > 1.8 && preColSpd > 6.0) {
      audioEngine.playCarScrape(c.x, c.y + 0.85, c.z, Math.min(0.68, wallImpact / 7.5));
      nextGenVfx.spawnSparkBurst(c.x, c.y + 0.85, c.z, 5, 9);
    }
    for (const dn of hitDoors) {
      combatSystem.breakDoor(dn, true, false);
    }

    // Gravity + terrain landing OR Authentic PS1 I_Hover Pod Flight (hold Space to ascend up to +19m!)
    if (isHovering) {
      const hoverCeiling = groundY + 19.0;
      const hoverCruise = groundY + 2.4 + Math.sin(elapsed * 4.2) * 0.24;
      if (handbrake) {
        // Holding Space thrusts cleanly upward to fly over Meteor Crater & reach elevated Mesa pickups!
        c.vy += (c.y < hoverCeiling ? 24.0 : -8.0) * dt;
        c.vy = Math.max(-6.0, Math.min(13.5, c.vy));
      } else if (c.y > hoverCruise + 0.8) {
        // Gentle controlled glide descent when releasing Space
        c.vy -= 9.5 * dt;
        c.vy = Math.max(-7.5, c.vy);
      } else {
        // Smooth spring-damped hover cushion at cruise height above terrain
        c.vy += ((hoverCruise - c.y) * 14.0 - c.vy * 5.2) * dt;
      }
      c.y += c.vy * dt;
      if (c.y < groundY + 0.7) {
        c.y = groundY + 0.7;
        if (c.vy < 0) c.vy = 0;
      }
      c.grounded = false;
      if (c.suspension) resetSuspension(c);
      c.pitch += (Math.max(-0.26, Math.min(0.26, -c.vy * 0.022 + throttle * 0.06)) - c.pitch) * (1 - Math.exp(-6.5 * dt));
      c.roll += (-c.steer * 0.22 - c.roll) * (1 - Math.exp(-6.5 * dt));
    } else {
      const contact = stepVehicleSuspension(c, dt, profile, sampleArenaHeight);
      if (contact.landingSpeed > 5.5) audioEngine.playLanding(c.x, c.y, c.z, contact.landingSpeed);
    }
  }
  arenaCarPivot.position.y = 0;

  // Spin wheels around X + steer front knuckles around Y + smooth V8:2O Hover-Pod fold + independent wheel strut travel!
  arenaState.hoverFold = (arenaState.hoverFold || 0) + ((isHovering ? 1 : 0) - (arenaState.hoverFold || 0)) * Math.min(1, dt * 8.0);
  const wheelSpin = isHovering ? 0 : (fwdSpeed * dt) / 0.52;
  for (const wn of state.wheelNodes) {
    wn.rotation.x += wheelSpin;
    const foldSign = wn.position.x >= 0 ? -1 : 1;
    wn.rotation.z = foldSign * arenaState.hoverFold * (Math.PI * 0.48);
  }
  for (const fw of state.frontWheelNodes) {
    fw.rotation.y = isHovering ? c.steer * 0.15 : handling.steeringAngle;
  }
  // Per-wheel independent strut compression/rebound against terrain/deck height beneath each wheel!
  const suspLerp = Math.min(1, dt * 16.0);
  for (const ws of state.wheelSusp || []) {
    let targetTravel = 0;
    if (isHovering) {
      targetTravel = 0;
    } else if (!c.grounded) {
      // Airborne realistic suspension droop (wheels hang downward on extended struts!)
      targetTravel = -profile.droopTravel;
    } else {
      const wWorldX = c.x + nrx * ws.lx + nfx * ws.lz;
      const wWorldZ = c.z + nrz * ws.lx + nfz * ws.lz;
      const wGround = sampleArenaHeight(wWorldX, wWorldZ, c.y);
      // Local wheel plane offset compensating for chassis pitch/roll + chassis spring compression
      const chassisPlaneY = c.y + c.suspY - ws.lz * Math.sin(c.pitch) + ws.lx * Math.sin(c.roll);
      targetTravel = Math.max(-profile.droopTravel, Math.min(profile.bumpTravel, wGround - chassisPlaneY));
    }
    ws.travel += (targetTravel - ws.travel) * suspLerp;
    ws.node.position.y = ws.baseY + ws.travel;
  }
  hoverPodRig.visible = isHovering && state.sceneMode === "arena";
  if (hoverPodRig.visible) {
    const pulse = 0.85 + Math.sin(elapsed * 24) * 0.18 + (handbrake ? 0.45 : 0);
    for (const cone of hoverPodUniforms) cone.scale.set(1, pulse, 1);
  }

  // Subtle drift-only tire dust on hard slides + Persistent Tire Skidmark Decals!
  c.dustCd -= dt;
  const absSpd = Math.hypot(c.vx, c.vz);
  const hardSlide =
    c.grounded &&
    ((Math.abs(latSpeed) > 7.5 && absSpd > 14) || (handbrake && absSpd > 12));
  if (hardSlide && c.dustCd <= 0) {
    c.dustCd = 0.18;
    combatSystem.spawnTireDust(c.x, c.y, c.z, c.yaw, absSpd, Math.min(0.65, Math.abs(latSpeed) / 14));
  }
  const isSkidding =
    alive &&
    c.grounded &&
    ((Math.abs(latSpeed) > 3.8 && absSpd > 8) ||
      (handbrake && absSpd > 5) ||
      (boost && throttle > 0.2 && absSpd < 22));
  const skidIntensity = Math.min(0.84, 0.36 + Math.abs(latSpeed) * 0.06 + (handbrake ? 0.35 : 0));
  arenaDecals.updateCarSkids("player", c, isSkidding, skidIntensity);

  // Dynamic Boost Chromatic Aberration Edge Punch
  const targetChroma = boost && throttle > 0.1 && absSpd > 14 ? 0.42 : 0.0;
  arenaState.boostChroma += (targetChroma - arenaState.boostChroma) * Math.min(1, dt * 8.0);

  // Real-Time Player Headlights (Sunset/Night) & Red Taillight / Brake Flare
  const isBraking = alive && ((throttle < -0.1 && fwdSpeed > 1.0) || handbrake);
  const headlightAmt = arenaState.activeTod ? arenaState.activeTod.headlights : 0.0;
  vehicleLightRig.update(headlightAmt, isBraking, state.renderMode === "ps1" || !alive);

  // Ground contact shadow fades gracefully during desert jumps and hides while underground (Hades Gate)
  const vehHidden = combatSystem.player.vehicleRoot?.visible === false;
  const heightAbove = Math.max(0, c.y - groundY);
  arenaContactShadow.visible = !vehHidden && combatSystem.player.deadTimer <= 0;
  arenaContactShadow.position.y = Math.max(0.06, -heightAbove + 0.08);
  arenaContactShadow.material.opacity = Math.max(0.15, (state.hasThrusters ? 0.52 : 0.85) * Math.exp(-heightAbove * 0.25));
  arenaCarPivot.visible = combatSystem.player.deadTimer <= 0;

  syncArenaCarTransform();

  // Live MPH speedometer readout (in both top strip & collapsible Arena menu!)
  const mph = Math.round(absSpd * 2.237);
  const mphColor = mph >= 110 ? "#ff4757" : mph >= 85 ? "#ffd166" : "#ff8c2b";
  for (const id of ["arena-speed", "hud-top-mph"]) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(mph);
      el.style.color = mphColor;
      el.title = `${Math.round(absSpd * 3.6)} km/h (${mph} MPH)`;
    }
  }

  // Animate PS3 Golden-Hour Sky Cirrus Clouds & Drifting Sunlit Desert Dust Motes!
  if (arenaState.skyMesh?.material?.uniforms?.uTime) {
    arenaState.skyMesh.material.uniforms.uTime.value = elapsed;
  }
  if (arenaState.desertDust && state.renderMode === "remaster") {
    arenaState.desertDust.update(dt, elapsed, c.x, c.y, c.z);
  }
  ps3GradePass.uniforms.uTime.value = elapsed;

  // Update AI Combatants, Weapons, Pickups, Collisions, Stage Events, Living World & VFX
  const curNightFactor = arenaState.activeTod ? arenaState.activeTod.nightFactor : 0.0;
  combatSystem.update(dt, elapsed, isFiring, state.renderMode, curNightFactor);
  livingWorld.update(
    dt,
    elapsed,
    curNightFactor,
    combatSystem.events?.projectorAlive ?? true,
    state.renderMode === "ps1",
    arenaState.meta
  );

  // Authentic PS1 4-Gear Engine RPM, Tire Skid, Nitro, Burnout, Shield, Fire & Spatial Stage Loops!
  if (boost && throttle > 0.1 && !arenaState.prevBoost) {
    audioEngine.playNitroIgnition(c.grounded && absSpd < 16);
  }
  arenaState.prevBoost = boost && throttle > 0.1;
  audioEngine.updatePlayerDriving(dt, {
    active: state.sceneMode === "arena",
    vehIdx: state.vehicleIdx,
    car: c,
    throttle,
    boost,
    handbrake,
    latSpeed,
    alive,
    hasThrusters: state.hasThrusters || isHovering,
    burning: combatSystem.player.burnTimer > 0 || combatSystem.player.hp < 30,
    shieldActive: combatSystem.player.shield > 0.5,
    repairing: combatSystem.player.repairing,
  });
  if (combatSystem.quest.active && (combatSystem.quest.completed || combatSystem.quest.failed)) audioEngine.stopAllArenaLoops();
  else audioEngine.updateArenaSpatialLoops(combatSystem);

  arenaState.cameraLookBack = Boolean(k["keyc"] || gp?.lookBack);
  arenaState.cameraBoost = boost;
}

const chaseHeightFilter = new ChaseHeightFilter();
function updateArenaCamera(dt, elapsed, c) {
  // Smooth spring-damped Chase Camera with racing-style dynamic FOV punch + Look-Back Rearview ([C]) + blast shake!
  const lookBack = Boolean(arenaState.cameraLookBack);
  const boost = Boolean(arenaState.cameraBoost);
  const absSpd = Math.hypot(arenaState.car.vx, arenaState.car.vz);
  const nfx = Math.sin(c.yaw), nfz = Math.cos(c.yaw);
  const rvBadge = document.getElementById("rearview-badge");
  if (rvBadge) rvBadge.classList.toggle("hidden", !lookBack || arenaState.cameraMode !== "chase");

  if (arenaState.cameraMode === "chase") {
    const boostTarget = boost && absSpd > 8 ? 1.0 : 0.0;
    arenaState.boostVisual += (boostTarget - arenaState.boostVisual) * Math.min(1, dt * 6.5);
    const ck = arenaState.camKick;
    const kDecay = Math.exp(-10.5 * dt);
    ck.back *= kDecay;
    ck.up *= kDecay;
    ck.side *= kDecay;
    ck.fov *= kDecay;

    const desiredFov = 44 + Math.min(16, absSpd * 0.26) + arenaState.boostVisual * 6.5 + ck.fov;
    if (Math.abs(camera.fov - desiredFov) > 0.05) {
      camera.fov += (desiredFov - camera.fov) * Math.min(1, dt * 8.0);
      camera.updateProjectionMatrix();
    }
    const camDist = 11.2 + Math.min(4.2, absSpd * 0.075) + arenaState.boostVisual * 0.65;
    const camHeight = 4.45;
    const carGroundY = sampleArenaHeight(c.x, c.z, c.y);
    const camAnchorY = arenaState.car.nativeControl ? Math.max(c.y, carGroundY) : c.y;
    const filteredHeight = chaseHeightFilter.update(camAnchorY, dt, { grounded: arenaState.car.grounded, reset: !arenaState.chaseInit });
    const dirSign = lookBack ? -1 : 1;
    const tx = c.x - nfx * camDist * dirSign;
    const tz = c.z - nfz * camDist * dirSign;
    const minCamY = sampleArenaHeight(tx, tz) + 1.8;
    const ty = Math.max(filteredHeight + camHeight, minCamY);

    const lx = c.x + nfx * 7.5 * dirSign;
    const ly = filteredHeight + 1.85;
    const lz = c.z + nfz * 7.5 * dirSign;

    const toggledLookBack = lookBack !== Boolean(arenaState.prevLookBack);
    arenaState.prevLookBack = lookBack;

    if (!arenaState.chaseInit || toggledLookBack) {
      arenaState.chasePos.set(tx, ty, tz);
      arenaState.chaseLook.set(lx, ly, lz);
      arenaState.chaseInit = true;
    } else {
      const kPos = 1 - Math.exp(-8.5 * dt);
      const kLook = 1 - Math.exp(-13.0 * dt);
      arenaState.chasePos.lerp(_chaseTargetPos.set(tx, ty, tz), kPos);
      arenaState.chaseLook.lerp(_chaseTargetLook.set(lx, ly, lz), kLook);
    }

    // Only impacts shake the camera. Speed alone must not make the image vibrate.
    const shakeMag = combatSystem.player.shake * 0.55;
    const shX = shakeMag ? (Math.sin(elapsed * 53) * shakeMag) : 0;
    const shY = shakeMag ? (Math.cos(elapsed * 67) * shakeMag * 0.8) : 0;
    const nrx = Math.cos(c.yaw), nrz = -Math.sin(c.yaw);
    const kickX = -nfx * ck.back * dirSign + nrx * ck.side;
    const kickZ = -nfz * ck.back * dirSign + nrz * ck.side;

    camera.position.set(arenaState.chasePos.x + shX + kickX, arenaState.chasePos.y + shY + ck.up, arenaState.chasePos.z + kickZ);
    camera.lookAt(arenaState.chaseLook);
  }

  // Update Dynamic Time-of-Day, God Ray Sun Screen-Space Projection & Shockwave Ring AFTER camera update!
  applyTimeOfDay(dt, elapsed);
}

let loadSeq = 0;
let requestedVehicleIndex = null;

async function loadVehicle(index, variant = state.variant, reframeCamera = true) {
  if (!state.manifest) return;
  nativeMedia.stopVoice();
  const mySeq = ++loadSeq;
  const total = state.manifest.vehicles.length;
  if (!total) throw new Error('Nenhum veículo disponível.');
  const vehicleIndex = normalizeVehicleIndex(index, total);
  requestedVehicleIndex = vehicleIndex;
  const veh = state.manifest.vehicles[vehicleIndex];

  if (!veh.variants[variant]) {
    variant = "stock";
  }
  const varBundle = veh.variants[variant];
  const qualityKey = state.renderMode === "ps1" ? "ps1" : "hd";
  const varMeta = varBundle[qualityKey];
  loadingEl.textContent = `Carregando ${veh.name}…`;
  loadingEl.classList.add("visible");
  const url = `/${varMeta.file}`;

  let gltfScene;
  try {
    if (modelCache.has(url)) {
      gltfScene = cloneAssetInstance(modelCache.get(url));
    } else {
      const gltf = await loader.loadAsync(url);
      modelCache.set(url, gltf.scene);
      gltfScene = cloneAssetInstance(gltf.scene);
    }
  } catch (error) {
    if (mySeq !== loadSeq) return;
    requestedVehicleIndex = null;
    throw error;
  }

  if (mySeq !== loadSeq) { disposeAssetInstance(gltfScene); return; }
  const previousVehicle = state.vehicleIdx;
  state.vehicleIdx = vehicleIndex;
  state.variant = variant;
  requestedVehicleIndex = null;
  if (previousVehicle !== vehicleIndex && combatSystem.quest.active) combatSystem.setGameMode('ffa');
  updateVehicleUI(veh, varBundle);
  audioEngine.preloadVehicleAudio(vehicleIndex);

  // Replace current vehicle in BOTH Garage anchor and Arena pivot
  for (const parent of [vehicleAnchor, arenaCarPivot]) {
    disposeTransientVehicleEffects(parent);
    disposeAssetInstance(parent);
  }
  while (vehicleAnchor.children.length) vehicleAnchor.remove(vehicleAnchor.children[0]);
  while (arenaCarPivot.children.length) arenaCarPivot.remove(arenaCarPivot.children[0]);

  state.currentRoot = gltfScene;
  state.wheelNodes = [];
  state.frontWheelNodes = [];
  state.wheelSusp = [];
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
  state.wheelSusp = rig.wheelSusp;
  arenaState.handlingProfile = getHandlingProfile(getNormalizedVehicleStats(veh.raw_stats), getHandlingDimensions(veh, variant, state.renderMode), rig.wheelSusp);
  resetHandling(arenaState.car);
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
  } else if (state.vehicleIdx === 10 && state.renderMode === "remaster") {
    // #10 Tsunami: authentic PS1 front dual hover/ski pods (0x8000 / 0x8001) + single rear drive wheel!
    const isUp = state.variant === "upgraded";
    const podX = isUp ? 1.18 : 1.24;
    const podY = isUp ? 0.28 : 0.16;
    const podZ = isUp ? 1.66 : 1.98;
    for (const side of [-1, 1]) {
      const podNode = new THREE.Group();
      podNode.userData.transientVehicleFX = true;
      podNode.position.set(side * podX, podY, podZ);
      const coneH = isUp ? 0.24 : 0.14;
      const plumeGeo = new THREE.CylinderGeometry(0.24, 0.14, coneH, 20, 6, true);
      plumeGeo.translate(0, -coneH * 0.5, 0);
      const plumeMat = createPlasmaPlumeMaterial("cyan");
      state.thrusterUniforms.push(plumeMat.uniforms.uTime);
      podNode.add(new THREE.Mesh(plumeGeo, plumeMat));

      // Ground-level cyan hover cushion halo right beneath each front ski pod
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.16, 0.46, 24),
        new THREE.MeshBasicMaterial({
          color: 0x38eeff,
          transparent: true,
          opacity: 0.58,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -(podY - 0.05);
      podNode.add(ring);

      const core = new THREE.Mesh(
        new THREE.CircleGeometry(0.20, 18),
        new THREE.MeshBasicMaterial({
          color: 0xd8ffff,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      core.rotation.x = Math.PI / 2;
      podNode.add(core);
      gltfScene.add(podNode);
    }
    const hoverLight = new THREE.PointLight(0x28e8ff, 3.2, 8.5);
    hoverLight.position.set(0, 0.36, podZ);
    activeParent.add(hoverLight);
    state.thrusterLight = hoverLight;
  }

  // Fit contact shadow & vehicle headlights/taillights cleanly in both Garage & Arena
  const box = new THREE.Box3().setFromObject(gltfScene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  contactShadow.scale.set(size.x * 1.18, size.z * 1.12, 1);
  contactShadow.material.opacity = state.hasThrusters ? 0.52 : 0.88;
  arenaContactShadow.scale.set(size.x * 1.18, size.z * 1.12, 1);
  arenaState.carRadius = Math.max(size.x, size.z) * 0.42;
  vehicleLightRig.fitToBounds(box);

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
  nativeMedia.bindDialog(document.getElementById('original-cinema'));
  document.getElementById('btn-original-cinema').addEventListener('click', () => nativeMedia.openCinema());
  for (const [id, success] of [['btn-original-win-voice', true], ['btn-original-loss-voice', false]]) {
    document.getElementById(id).addEventListener('click', () => nativeMedia.playOutcomeVoice(state.vehicleIdx, success));
  }
  audioEngine.onTrackChanged = (track) => {
    const select = document.getElementById('sel-ost-track');
    if (select) select.value = track.id;
  };
  document.getElementById("btn-view-garage").addEventListener("click", () => setSceneMode("garage").catch(showLoadError));
  document.getElementById("btn-view-arena").addEventListener("click", () => setSceneMode("arena").catch(showLoadError));
  document.getElementById("btn-arena-menu")?.addEventListener("click", () => {
    const open = document.body.classList.toggle("arena-menu-open");
    document.getElementById("btn-arena-menu")?.classList.toggle("active", open);
  });
  const rivalSelect = document.getElementById("arena-rival-count");
  if (rivalSelect) {
    try {
      const saved = localStorage.getItem("v8_rival_count");
      if (saved) combatSystem.setRivalCount(saved);
    } catch {}
    rivalSelect.value = String(combatSystem.rivalCount);
    rivalSelect.addEventListener("change", async () => {
      const n = combatSystem.setRivalCount(rivalSelect.value);
      rivalSelect.value = String(n);
      try { localStorage.setItem("v8_rival_count", String(n)); } catch {}
      audioEngine.playUI("ui_toggle_mode");
      if (state.sceneMode === "arena" && !combatSystem.quest.active) {
        await combatSystem.ensureEnemiesSpawned(state.renderMode);
        combatSystem.onPopup(`★ ${n} ${n === 1 ? "RIVAL" : "RIVAIS"} NA ARENA ★`, "#27d3c6");
        combatSystem.player.hudDirty = true;
      }
    });
  }
  document.getElementById("btn-quest-toggle")?.addEventListener("click", () => {
    changeQuestMode(combatSystem.gameMode !== "quest").catch(showLoadError);
  });
  document.getElementById("btn-quest-restart").addEventListener("click", () => {
    changeQuestMode(true).catch(showLoadError);
  });
  document.getElementById("btn-quest-garage").addEventListener("click", () => {
    setSceneMode("garage").catch(showLoadError);
  });

  document.getElementById("btn-mode-remaster").addEventListener("click", () => {
    state.renderMode = "remaster";
    applyRenderMode();
    audioEngine.playUI("ui_toggle_mode");
  });
  document.getElementById("btn-mode-ps1").addEventListener("click", () => {
    state.renderMode = "ps1";
    applyRenderMode();
    audioEngine.playUI("ui_toggle_mode");
  });

  // Authentic PS1 Audio Controls (SFX / Music OST / Track Skip)
  const syncAudioButtons = () => {
    const bSfx = document.getElementById("btn-audio-sfx");
    const bMus = document.getElementById("btn-audio-music");
    if (bSfx) {
      bSfx.classList.toggle("active", !audioEngine.muted);
      bSfx.classList.toggle("muted", audioEngine.muted);
      bSfx.textContent = audioEngine.muted ? "🔇 MUDO" : "🔊 SOM";
    }
    if (bMus) {
      const musOn = !audioEngine.muted && audioEngine.musicEnabled;
      bMus.classList.toggle("active", musOn);
      bMus.classList.toggle("muted", !musOn);
      bMus.textContent = musOn ? "♫ OST" : "♫ OFF";
    }
  };
  document.getElementById("btn-audio-sfx")?.addEventListener("click", () => {
    audioEngine.toggleMute();
    syncAudioButtons();
    if (!audioEngine.muted) audioEngine.playUI("ui_click");
  });
  document.getElementById("btn-audio-music")?.addEventListener("click", () => {
    audioEngine.setMusicEnabled(!audioEngine.musicEnabled);
    syncAudioButtons();
    audioEngine.playUI("ui_click");
  });
  document.getElementById("btn-audio-track")?.addEventListener("click", () => {
    const tr = audioEngine.cycleArenaTrack();
    syncAudioButtons();
    const sel = document.getElementById("sel-ost-track");
    if (sel && tr) sel.value = tr.id;
    if (tr) showActionPopup(`♫ ${tr.title.toUpperCase()}`, "#27d3c6");
  });
  document.getElementById("sel-ost-track")?.addEventListener("change", (e) => {
    const tr = audioEngine.selectTrackById(e.target.value);
    syncAudioButtons();
    if (tr) showActionPopup(`♫ ${tr.title.toUpperCase()}`, "#27d3c6");
  });

  document.getElementById("btn-var-stock").addEventListener("click", () => {
    audioEngine.playUI("ui_upgrade_car");
    loadVehicle(state.vehicleIdx, "stock", state.sceneMode === "garage").catch(showLoadError);
  });
  document.getElementById("btn-var-upgraded").addEventListener("click", () => {
    audioEngine.playUI("ui_upgrade_car");
    loadVehicle(state.vehicleIdx, "upgraded", state.sceneMode === "garage").catch(showLoadError);
  });

  document.getElementById("btn-cam-chase").addEventListener("click", () => setArenaCameraMode("chase"));
  document.getElementById("btn-cam-free").addEventListener("click", () => setArenaCameraMode("free"));

  document.querySelectorAll(".chip[data-tp]").forEach((btn) => {
    btn.addEventListener("click", () => teleportArenaLandmark(btn.dataset.tp));
  });

  document.querySelectorAll(".chip[data-tod]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setTimeOfDay(btn.dataset.tod, true);
      audioEngine.playUI("ui_click");
    });
  });

  document.getElementById("chk-gtao")?.addEventListener("change", (e) => {
    state.gtaoEnabled = e.target.checked;
    gtaoPass.enabled = state.renderMode === "remaster" && state.gtaoEnabled;
  });
  document.getElementById("chk-killcam")?.addEventListener("change", (e) => {
    state.killCamEnabled = e.target.checked;
  });
  document.getElementById("chk-hitmarkers")?.addEventListener("change", (e) => {
    state.hitMarkersEnabled = e.target.checked;
  });
  document.querySelectorAll(".chip[data-qpreset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyQualityPreset(btn.dataset.qpreset, true);
      audioEngine.playUI("ui_click");
    });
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
    const input = readGameKey(e, nativeMedia.isOpen);
    if (!input) return;
    const code = input.code;
    arenaState.keys[code] = true;
    if (state.sceneMode === 'arena' && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'space', 'tab'].includes(code)) e.preventDefault();
    if (!input.singlePress) return;

    if (state.sceneMode === "arena") {
      const kl = e.key.toLowerCase();
      if (input.toggleCamera) {
        setArenaCameraMode(arenaState.cameraMode === "chase" ? "free" : "chase");
      } else if (kl === "m") {
        const open = document.body.classList.toggle("arena-menu-open");
        document.getElementById("btn-arena-menu")?.classList.toggle("active", open);
      } else if (code === "tab" || kl === "t") {
        combatSystem.cycleLockedTarget();
      } else if (kl === "v") {
        combatSystem.firePlayerWeapon(false, true, 0);
      } else if (kl === "b") {
        combatSystem.firePlayerWeapon(false, true, 1);
      } else if (kl === "z") {
        combatSystem.firePlayerWeapon(false, true, 2);
      } else if (kl === "q") {
        combatSystem.cycleWeapon(-1);
      } else if (kl === "e") {
        combatSystem.cycleWeapon(1);
      } else if (kl === "g") {
        combatSystem.firePlayerWeapon(true, false);
      } else if (kl === "x") {
        combatSystem.dropActiveWeapon();
      } else if (e.key === "1") {
        combatSystem.selectSlot(-1);
      } else if (e.key >= "2" && e.key <= "4") {
        combatSystem.selectSlot(Number(e.key) - 2);
      } else if (e.key === "5") {
        combatSystem.selectSlot(3);
      } else if (kl === "k") {
        audioEngine.playVehicleHorn(state.vehicleIdx);
      } else if (kl === "l") {
        const order = ["golden", "sunset", "night", "cycle"];
        const next = order[(order.indexOf(state.timeOfDay) + 1) % order.length];
        setTimeOfDay(next, true);
        audioEngine.playUI("ui_click");
      } else if (e.key === "Backspace") {
        resetCarToSpawn(0);
      }
    } else {
      if (e.key === "ArrowRight") { audioEngine.playUI("ui_select_car"); loadVehicle((requestedVehicleIndex ?? state.vehicleIdx) + 1).catch(showLoadError); }
      else if (e.key === "ArrowLeft") { audioEngine.playUI("ui_select_car"); loadVehicle((requestedVehicleIndex ?? state.vehicleIdx) - 1).catch(showLoadError); }
    }

    if (e.key.toLowerCase() === "u") {
      audioEngine.playUI("ui_upgrade_car");
      loadVehicle(state.vehicleIdx, state.variant === "stock" ? "upgraded" : "stock", state.sceneMode === "garage").catch(showLoadError);
    } else if (e.key.toLowerCase() === "r") {
      state.renderMode = state.renderMode === "remaster" ? "ps1" : "remaster";
      applyRenderMode();
      audioEngine.playUI("ui_toggle_mode");
    } else if (e.key.toLowerCase() === "n") {
      audioEngine.toggleMute();
      const bSfx = document.getElementById("btn-audio-sfx");
      if (bSfx) {
        bSfx.classList.toggle("active", !audioEngine.muted);
        bSfx.classList.toggle("muted", audioEngine.muted);
        bSfx.textContent = audioEngine.muted ? "🔇 MUDO" : "🔊 SOM";
      }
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

  // Mouse click firing (LMB = Fire, MMB = Secret Combo, RMB = Special) & scroll weapon switching
  renderer.domElement.addEventListener("mousedown", (e) => {
    if (state.sceneMode === "arena" && arenaState.cameraMode === "chase") {
      if (e.button === 0) arenaState.mouseFire = true;
      else if (e.button === 1) { e.preventDefault(); combatSystem.firePlayerWeapon(false, true); }
      else if (e.button === 2) combatSystem.firePlayerWeapon(true, false);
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
    camera.aspect = getRenderViewport().width / getRenderViewport().height;
    camera.updateProjectionMatrix();
    applyRenderMode(false);
  });
}

async function boot() {
  wireUI();
  applyEnvironment("sunset");
  applyQualityPreset(state.qualityPreset);

  const res = await fetch("/assets/vehicles/manifest.json");
  state.manifest = await res.json();
  const presentation = await fetch('/assets/presentation/manifest.json').then((r) => {
    if (!r.ok) throw new Error(`Presentation HTTP ${r.status}`);
    return r.json();
  }).catch((error) => { console.warn('Imagens dos pilotos indisponíveis:', error); return null; });
  for (const vehicle of state.manifest.vehicles) {
    vehicle.presentation = presentation?.pilots.find((p) => p.vehicle_index === vehicle.index);
  }

  const listEl = document.getElementById("vehicle-list");
  state.manifest.vehicles.forEach((v, idx) => {
    const btn = document.createElement("button");
    btn.className = "veh-item";
    btn.innerHTML = `
      <span class="veh-idx">${String(idx + 1).padStart(2, "0")}</span>
      ${v.presentation?.icons ? `<img class="roster-pose" src="/${v.presentation.icons[1]}" width="32" height="32" loading="lazy" alt="" />` : ''}
      <span class="veh-item-text">
        <span class="veh-item-name">${v.name}</span>
        <span class="veh-item-driver">${v.driver}</span>
      </span>
    `;
    btn.addEventListener("click", () => {
      audioEngine.playUI("ui_select_car");
      loadVehicle(idx, state.variant, state.sceneMode === "garage").catch(showLoadError);
    });
    listEl.appendChild(btn);
  });

  // Support direct link to Vehicle & Arena mode (?veh=12&mode=arena&tp=portal|observatory|billboard|...)
  const params = new URLSearchParams(window.location.search);
  if (params.has('quality')) applyQualityPreset(params.get('quality'));
  const startVeh = params.has("veh") ? Number(params.get("veh")) || 0 : 0;
  const startVar = params.get("var") === "stock" ? "stock" : "upgraded";
  await loadVehicle(startVeh, startVar);

  if (params.has("gtao")) {
    state.gtaoEnabled = params.get("gtao") !== "0";
    const chk = document.getElementById("chk-gtao");
    if (chk) chk.checked = state.gtaoEnabled;
    gtaoPass.enabled = state.renderMode === "remaster" && state.gtaoEnabled;
  }
  if (params.has("tod")) {
    setTimeOfDay(params.get("tod"), false);
  }

  // Populate full 16-track PS1 Redbook CD-DA OST selector!
  fetch("/assets/audio/audio_manifest.json")
    .then((r) => r.json())
    .then((am) => {
      const sel = document.getElementById("sel-ost-track");
      if (!sel || !am?.music) return;
      sel.innerHTML = "";
      for (const tr of am.music) {
        const opt = document.createElement("option");
        opt.value = tr.id;
        opt.textContent = tr.title;
        sel.appendChild(opt);
      }
      if (audioEngine.currentTrackId) sel.value = audioEngine.currentTrackId;
    })
    .catch(() => {});

  if (params.get("mode") === "arena") {
    await setSceneMode("arena");
    const tp = params.get("tp");
    if (tp) teleportArenaLandmark(tp);
  }

  window.__V8_DEBUG = {
    state,
    arenaState,
    combatSystem,
    audioEngine,
    arenaDecals,
    nextGenVfx,
    livingWorld,
    gtaoPass,
    setTimeOfDay,
    loadVehicle,
    setSceneMode,
    applyQualityPreset,
    exerciseSpecial: (index) => {
      const pc = arenaState.car;
      const veh = state.manifest.vehicles[index];
      if (!veh) throw new Error('Índice de especial inválido');
      const x = pc.x + 22, z = pc.z + 18;
      const actor = { x, y: sampleArenaHeight(x, z, pc.y), z,
        yaw: Math.atan2(pc.x - x, pc.z - z), pitch: 0, vx: 0, vy: 0, vz: 0,
        alive: true, vehIdx: index, variant: 'stock', name: veh.name };
      combatSystem.executeUniqueSpecial(actor, actor, VEHICLE_SPECIALS[index], 'player');
    },
    getPerformanceSnapshot: () => ({
      fps: frameTiming.fps,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs.length,
      mode: state.renderMode,
      quality: state.qualityPreset,
    }),
  };
  if (browserBenchmark) {
    const gl = renderer.getContext();
    const gpu = gl.getExtension('WEBGL_debug_renderer_info');
    browserBenchmark.start(window.__V8_DEBUG, {
      renderer: gl.getParameter(gpu ? gpu.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      renderTarget: benchmarkSize ? "1280x720" : "viewport",
      devicePixelRatio: window.devicePixelRatio,
      pixelRatio: renderer.getPixelRatio(),
      vehicle: state.manifest.vehicles[state.vehicleIdx].name,
      variant: state.variant,
    });
  }
}

// ---------------------------------------------------------------------------
// Animation Loop
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();
let treadPhase = 0;
let fxPhase = 0;
const frameTiming = new FrameTiming();
const carPresentation = new PoseInterpolation();
let shadowSeconds = 0;
const adaptiveResolution = new AdaptiveResolution();
const performanceMonitor = new PerformanceMonitor();
let metricsSeconds = 0;

function simulateFrame(dt, elapsed) {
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
    carPresentation.begin(arenaState.car);
    updateArenaDriving(dt, elapsed);
    carPresentation.end(arenaState.car);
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
      arenaCarPivot.position.y = combatSystem.player.hoverTimer > 0 ? hoverBob : 0;
    }
  }

}

function animate() {
  requestAnimationFrame(animate);
  const cpuStart = performance.now();
  const realDelta = clock.getDelta();
  if (document.hidden || nativeMedia.isOpen || browserBenchmark?.finished) { frameTiming.reset(); return; }
  const scale = arenaState.killCamTimer > 0 ? 0.28 : 1;
  if (arenaState.killCamTimer > 0) {
    arenaState.killCamTimer = Math.max(0, arenaState.killCamTimer - realDelta);
    if (arenaState.killCamTimer === 0) document.getElementById("killcam-vignette")?.classList.remove("active");
  }
  browserBenchmark?.input();
  frameTiming.advance(realDelta, scale, simulateFrame);
  if (state.sceneMode === 'arena' && !arenaLoading) {
    const visualDelta = Math.min(realDelta, 0.25) * scale;
    const visualCar = carPresentation.sample(arenaState.car, frameTiming.accumulator / frameTiming.step);
    arenaCarRoot.position.set(visualCar.x, visualCar.y, visualCar.z);
    arenaCarRoot.rotation.set(visualCar.pitch, visualCar.yaw, visualCar.roll);
    updateArenaCamera(visualDelta, frameTiming.elapsed + frameTiming.accumulator, visualCar);
    updateBattleHUD(visualDelta);
    arenaDecals.update(visualDelta);
    nextGenVfx.update(visualDelta, frameTiming.elapsed);
    arenaPropBatch?.update();
    if (state.renderMode === 'remaster' && state.qualityPreset === 'balanced' &&
        !arenaState.killCamTimer && adaptiveResolution.sample(realDelta)) applyResolutionSettings();
  }
  if (frameTiming.fps !== null) {
    const fpsEl = document.getElementById("hud-fps");
    fpsEl.textContent = String(frameTiming.fps);
    fpsEl.style.color = frameTiming.fps >= 50 ? "#51ff9a" : frameTiming.fps >= 30 ? "#ffd166" : "#ff4757";
  }
  if (controls.enabled) {
    controls.update();
  }
  audioEngine.updateListener(camera);
  shadowSeconds += realDelta;
  const shadowHz = state.sceneMode === 'garage' ? 30
    : state.qualityPreset === 'balanced' || state.qualityPreset === 'medium' ? 15 : 60;
  if (shadowSeconds >= 1 / shadowHz) {
    renderer.shadowMap.needsUpdate = true;
    shadowSeconds %= 1 / shadowHz;
  }
  renderer.info.reset();
  if (state.renderMode === "remaster") {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
  if (state.sceneMode === 'arena' && !arenaLoading) {
    performanceMonitor.record(realDelta, performance.now() - cpuStart, renderer.info.render.calls, renderer.info.render.triangles);
    browserBenchmark?.frame(realDelta, {
      speedKmh: Math.hypot(arenaState.car.vx, arenaState.car.vz) * 3.6,
      x: arenaState.car.x, y: arenaState.car.y, z: arenaState.car.z,
      drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      quality: state.qualityPreset, mode: state.renderMode,
      resolution: `${renderer.domElement.width}×${renderer.domElement.height}`,
      dead: combatSystem.player.deadTimer > 0,
    }, () => renderer.domElement.toDataURL("image/jpeg", 0.85));
    metricsSeconds += realDelta;
    if (metricsSeconds >= 0.5) {
      metricsSeconds = 0;
      document.getElementById('performance-stats').textContent = JSON.stringify({
        ...performanceMonitor.summary(), preset: state.qualityPreset,
        resolution: `${renderer.domElement.width}×${renderer.domElement.height}`,
        textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries,
      });
    }
  }
}

document.addEventListener("visibilitychange", () => {
  clock.getDelta();
  frameTiming.reset();
  performanceMonitor.reset();
});
boot().catch(showLoadError);
animate();
