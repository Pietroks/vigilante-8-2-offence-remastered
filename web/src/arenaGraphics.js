import * as THREE from "three";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — Next-Gen Remake Graphics Engine (WebGL2)
//   - Dynamic Time-of-Day Lighting (Golden Hour / Sunset / Desert Night / Auto-Cycle)
//   - Volumetric Screen-Space Sun God Rays (Crepuscular Shafts)
//   - Arizona Desert Heat Haze Mirage & Explosion Shockwave Air Distortion
//   - Dual-Octave World-Space Micro-Detail + Tri-Planar Stratified Canyon Cliffs
//   - Live Vehicle Headlight SpotLights, Volumetric Cones & Red Brake Light Flares
//   - 66 Drive-In Projector Volumetric Light Beam & Route 66 Night Neon Accents
// ---------------------------------------------------------------------------

export const ARIZONA_SUN_DIR = new THREE.Vector3(0.56, 0.44, 0.70).normalize();

export const TIME_OF_DAY_PRESETS = {
  golden: {
    label: "Tarde Dourada",
    sunAzimuth: 0.67,
    sunElevation: 0.45,
    sunColor: 0xffe5b8,
    sunIntensity: 3.35,
    rimColor: 0x7ab8ff,
    rimIntensity: 0.88,
    hemiSky: 0xffe8c6,
    hemiGnd: 0x6c4c34,
    hemiInt: 0.86,
    fogColor: 0xe4c694,
    fogDensity: 0.00098,
    zenith: 0x1e5398,
    midSky: 0x6ba2d8,
    horizon: 0xf7d396,
    ground: 0x7e6248,
    exposure: 1.13,
    nightFactor: 0.0,
    godRayStrength: 0.34,
    heatHaze: 1.0,
    headlights: 0.0,
    gradeShadow: [0.95, 0.97, 1.04],
    gradeHigh: [1.05, 1.0, 0.93],
  },
  sunset: {
    label: "Pôr do Sol",
    sunAzimuth: 0.78,
    sunElevation: 0.165,
    sunColor: 0xff8e47,
    sunIntensity: 3.1,
    rimColor: 0x5c72c8,
    rimIntensity: 0.95,
    hemiSky: 0xffa06b,
    hemiGnd: 0x3b2226,
    hemiInt: 0.78,
    fogColor: 0xc96f52,
    fogDensity: 0.00122,
    zenith: 0x161d46,
    midSky: 0x824468,
    horizon: 0xff8644,
    ground: 0x3d221c,
    exposure: 1.12,
    nightFactor: 0.28,
    godRayStrength: 0.56,
    heatHaze: 0.75,
    headlights: 0.55,
    gradeShadow: [0.94, 0.90, 1.08],
    gradeHigh: [1.10, 0.96, 0.86],
  },
  night: {
    label: "Noite no Deserto",
    sunAzimuth: 2.35,
    sunElevation: 0.42,
    sunColor: 0x88b4ff,
    sunIntensity: 1.35,
    rimColor: 0x334d88,
    rimIntensity: 0.65,
    hemiSky: 0x263c6e,
    hemiGnd: 0x10131e,
    hemiInt: 0.52,
    fogColor: 0x10182b,
    fogDensity: 0.00155,
    zenith: 0x040712,
    midSky: 0x0b152c,
    horizon: 0x1a2844,
    ground: 0x090c14,
    exposure: 1.18,
    nightFactor: 1.0,
    godRayStrength: 0.16,
    heatHaze: 0.0,
    headlights: 1.0,
    gradeShadow: [0.88, 0.94, 1.12],
    gradeHigh: [1.02, 1.02, 1.06],
  },
};

const _cA = new THREE.Color();
const _cB = new THREE.Color();
function lerpHex(hexA, hexB, t) {
  _cA.setHex(hexA);
  _cB.setHex(hexB);
  return _cA.lerp(_cB, t).getHex();
}
function lerpNum(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Evaluate lighting/atmosphere state for either a fixed preset ("golden"|"sunset"|"night")
 * or a smooth continuous cycle phase in [0..1): 0.00=Golden -> 0.36=Sunset -> 0.66=Night -> 1.00=Golden.
 */
export function evaluateTimeOfDay(mode, cyclePhase = 0) {
  if (mode !== "cycle" && TIME_OF_DAY_PRESETS[mode]) {
    const p = TIME_OF_DAY_PRESETS[mode];
    const dir = new THREE.Vector3(
      Math.cos(p.sunElevation) * Math.sin(p.sunAzimuth),
      Math.sin(p.sunElevation),
      Math.cos(p.sunElevation) * Math.cos(p.sunAzimuth)
    ).normalize();
    return { ...p, sunDir: dir };
  }

  // Smooth looping cycle: Golden (0..0.33) -> Sunset (0.33..0.64) -> Night (0.64..1.0)
  const ph = ((cyclePhase % 1) + 1) % 1;
  let a, b, u;
  if (ph < 0.34) {
    a = TIME_OF_DAY_PRESETS.golden;
    b = TIME_OF_DAY_PRESETS.sunset;
    u = ph / 0.34;
  } else if (ph < 0.66) {
    a = TIME_OF_DAY_PRESETS.sunset;
    b = TIME_OF_DAY_PRESETS.night;
    u = (ph - 0.34) / 0.32;
  } else {
    a = TIME_OF_DAY_PRESETS.night;
    b = TIME_OF_DAY_PRESETS.golden;
    u = (ph - 0.66) / 0.34;
  }
  const s = u * u * (3 - 2 * u);
  const az = lerpNum(a.sunAzimuth, b.sunAzimuth, s);
  const el = lerpNum(a.sunElevation, b.sunElevation, s);
  const dir = new THREE.Vector3(
    Math.cos(el) * Math.sin(az),
    Math.max(0.11, Math.sin(el)),
    Math.cos(el) * Math.cos(az)
  ).normalize();

  return {
    label: "Ciclo Dinâmico",
    sunDir: dir,
    sunColor: lerpHex(a.sunColor, b.sunColor, s),
    sunIntensity: lerpNum(a.sunIntensity, b.sunIntensity, s),
    rimColor: lerpHex(a.rimColor, b.rimColor, s),
    rimIntensity: lerpNum(a.rimIntensity, b.rimIntensity, s),
    hemiSky: lerpHex(a.hemiSky, b.hemiSky, s),
    hemiGnd: lerpHex(a.hemiGnd, b.hemiGnd, s),
    hemiInt: lerpNum(a.hemiInt, b.hemiInt, s),
    fogColor: lerpHex(a.fogColor, b.fogColor, s),
    fogDensity: lerpNum(a.fogDensity, b.fogDensity, s),
    zenith: lerpHex(a.zenith, b.zenith, s),
    midSky: lerpHex(a.midSky, b.midSky, s),
    horizon: lerpHex(a.horizon, b.horizon, s),
    ground: lerpHex(a.ground, b.ground, s),
    exposure: lerpNum(a.exposure, b.exposure, s),
    nightFactor: lerpNum(a.nightFactor, b.nightFactor, s),
    godRayStrength: lerpNum(a.godRayStrength, b.godRayStrength, s),
    heatHaze: lerpNum(a.heatHaze, b.heatHaze, s),
    headlights: lerpNum(a.headlights, b.headlights, s),
    gradeShadow: [
      lerpNum(a.gradeShadow[0], b.gradeShadow[0], s),
      lerpNum(a.gradeShadow[1], b.gradeShadow[1], s),
      lerpNum(a.gradeShadow[2], b.gradeShadow[2], s),
    ],
    gradeHigh: [
      lerpNum(a.gradeHigh[0], b.gradeHigh[0], s),
      lerpNum(a.gradeHigh[1], b.gradeHigh[1], s),
      lerpNum(a.gradeHigh[2], b.gradeHigh[2], s),
    ],
  };
}

/**
 * Next-Gen Remake Screen-Space Post-Process Shader:
 *  - Volumetric Crepuscular Sun God Rays (12-tap radial shafts)
 *  - Arizona Desert Thermal Heat Haze / Mirage Shimmer
 *  - Dynamic Explosion Shockwave Refractive Air Ring
 *  - Subtle Boost/Impact Chromatic Edge Punch + Filmic Split-Tone Grading
 */
export const PS3ColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uEnabled: { value: 1.0 },
    uArenaMode: { value: 0.0 },
    uTime: { value: 0.0 },
    uSunScreenPos: { value: new THREE.Vector2(0.7, 0.75) },
    uSunFacing: { value: 0.0 },
    uGodRayStrength: { value: 0.34 },
    uSunRayColor: { value: new THREE.Color(0xffd28c) },
    uHeatHaze: { value: 1.0 },
    uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uShockRadius: { value: 0.0 },
    uShockStrength: { value: 0.0 },
    uChroma: { value: 0.0 },
    uShadowTint: { value: new THREE.Vector3(0.95, 0.97, 1.04) },
    uHighTint: { value: new THREE.Vector3(1.05, 1.0, 0.93) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uEnabled;
    uniform float uArenaMode;
    uniform float uTime;
    uniform vec2 uSunScreenPos;
    uniform float uSunFacing;
    uniform float uGodRayStrength;
    uniform vec3 uSunRayColor;
    uniform float uHeatHaze;
    uniform vec2 uShockCenter;
    uniform float uShockRadius;
    uniform float uShockStrength;
    uniform float uChroma;
    uniform vec3 uShadowTint;
    uniform vec3 uHighTint;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      if (uEnabled < 0.5) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      vec2 uv = vUv;

      if (uArenaMode > 0.5) {
        // 1) Arizona Desert Heat Mirage Shimmer (subtle rising thermal ripple near the sun-baked horizon band)
        if (uHeatHaze > 0.01) {
          float horizonBand = smoothstep(0.24, 0.48, uv.y) * (1.0 - smoothstep(0.56, 0.78, uv.y));
          float edgeFade = smoothstep(0.0, 0.15, uv.x) * smoothstep(1.0, 0.85, uv.x);
          float w1 = sin(uv.y * 92.0 - uTime * 5.8 + sin(uv.x * 22.0 + uTime * 1.4));
          float w2 = cos(uv.x * 68.0 + uTime * 4.1 - uv.y * 36.0);
          float amp = 0.00115 * uHeatHaze * horizonBand * edgeFade;
          uv.x += w1 * amp;
          uv.y += w2 * amp * 0.55;
        }

        // 2) Explosive Air-Pressure Shockwave Refractive Distortion Ring!
        if (uShockStrength > 0.001) {
          vec2 toShock = uv - uShockCenter;
          float dShock = length(toShock);
          float ring = exp(-pow((dShock - uShockRadius) / 0.055, 2.0));
          vec2 dir = toShock / max(dShock, 0.0001);
          uv += dir * ring * uShockStrength * 0.022;
        }
      }

      uv = clamp(uv, 0.001, 0.999);

      // 3) Subtle dynamic chromatic aberration on boost / heavy blast impacts
      vec3 col;
      if (uArenaMode > 0.5 && uChroma > 0.0005) {
        vec2 cOff = (uv - 0.5) * uChroma * 0.014;
        col.r = texture2D(tDiffuse, clamp(uv + cOff, 0.001, 0.999)).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, clamp(uv - cOff, 0.001, 0.999)).b;
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }

      if (uArenaMode > 0.5) {
        // 4) Volumetric Screen-Space Sun God Rays (12-tap jittered crepuscular scattering)
        if (uSunFacing > 0.02 && uGodRayStrength > 0.01) {
          vec2 delta = (uSunScreenPos - uv) * (0.72 / 12.0);
          float jitter = hash12(uv * 512.0 + fract(uTime));
          vec2 sUv = uv + delta * jitter;
          float decay = 1.0;
          vec3 rayAccum = vec3(0.0);
          for (int i = 0; i < 12; i++) {
            sUv += delta;
            vec3 smp = texture2D(tDiffuse, clamp(sUv, 0.002, 0.998)).rgb;
            float l = dot(smp, vec3(0.2126, 0.7152, 0.0722));
            // Only bright sky & blazing sun slivers contribute crepuscular rays (canyon cliffs & buildings occlude!)
            float bright = smoothstep(0.62, 1.25, l);
            rayAccum += smp * bright * decay;
            decay *= 0.88;
          }
          float sunProx = 1.0 - smoothstep(0.0, 1.05, length(uv - uSunScreenPos));
          vec3 shafts = (rayAccum / 12.0) * uSunRayColor * uSunFacing * uGodRayStrength * (0.55 + 0.65 * sunProx);
          col += shafts;
        }

        // 5) Filmic Next-Gen Split-Tone Color Grade & Natural Vibrance
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col *= mix(uShadowTint, uHighTint, smoothstep(0.10, 0.74, lum));

        vec3 sCurve = col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0));
        col = mix(col, sCurve, 0.14);
        float newLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(newLum), col, 1.08);

        // Soft cinematic edge vignette
        vec2 d = vUv - 0.5;
        float vig = 1.0 - dot(d, d) * 0.42;
        col *= clamp(vig, 0.78, 1.0);
      }

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

/**
 * Load seamless world-space PBR detail textures (Ground Sand/Pebbles, Canyon Rock Strata, Asphalt).
 */
export async function loadArenaDetailTextures(texLoader, baseUrl = "/assets/arenas/route66", maxAniso = 16) {
  const loadTex = (url, isColor) =>
    new Promise((resolve) => {
      texLoader.load(
        url,
        (t) => {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = Math.min(maxAniso, 16);
          t.needsUpdate = true;
          resolve(t);
        },
        undefined,
        () => resolve(null)
      );
    });

  const [groundAlbedo, groundNormal, cliffAlbedo, cliffNormal, asphaltNormal] = await Promise.all([
    loadTex(`${baseUrl}/detail_ground_albedo.jpg`, true),
    loadTex(`${baseUrl}/detail_ground_normal.png`, false),
    loadTex(`${baseUrl}/detail_cliff_albedo.jpg`, true),
    loadTex(`${baseUrl}/detail_cliff_normal.png`, false),
    loadTex(`${baseUrl}/detail_asphalt_normal.png`, false),
  ]);

  return { groundAlbedo, groundNormal, cliffAlbedo, cliffNormal, asphaltNormal };
}

/**
 * Shared height-fog uniform bundle for canyon floor / Meteor Crater atmospheric depth.
 */
export function createArenaAtmosphereUniforms() {
  return {
    uHeightFogColor: { value: new THREE.Color(0xdcb47e) },
    uHeightFogBaseY: { value: -14.0 },
    uHeightFogTopY: { value: 18.0 },
    uHeightFogDensity: { value: 0.0042 },
  };
}

function bindHeightFogUniforms(shader, atmosFogUniforms) {
  const hf = atmosFogUniforms || createArenaAtmosphereUniforms();
  shader.uniforms.uHeightFogColor = hf.uHeightFogColor;
  shader.uniforms.uHeightFogBaseY = hf.uHeightFogBaseY;
  shader.uniforms.uHeightFogTopY = hf.uHeightFogTopY;
  shader.uniforms.uHeightFogDensity = hf.uHeightFogDensity;
}

function injectHeightFogFragment(fragShader, worldPosExpr) {
  return fragShader
    .replace(
      "#include <common>",
      /* glsl */ `
      #include <common>
      uniform vec3 uHeightFogColor;
      uniform float uHeightFogBaseY;
      uniform float uHeightFogTopY;
      uniform float uHeightFogDensity;
      `
    )
    .replace(
      "#include <fog_fragment>",
      /* glsl */ `
      #include <fog_fragment>
      {
        float hfCamDist = length(vViewPosition);
        float hfMask = smoothstep(uHeightFogTopY, uHeightFogBaseY, ${worldPosExpr}.y);
        float hfAmt = clamp((1.0 - exp(-hfCamDist * uHeightFogDensity)) * hfMask * 0.62, 0.0, 0.56);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hfAmt);
      }
      `
    );
}

/**
 * Classify props_hd.glb node names into PS3 PBR surface profiles.
 */
export function classifyPropSurfaceProfile(nodeName = "") {
  const s = String(nodeName).toLowerCase();
  if (
    s.includes("rocket") ||
    s.includes("pole") ||
    s.includes("railing") ||
    s.includes("speaker") ||
    s.includes("dumpster") ||
    s.includes("vendingmachine") ||
    s.includes("sign")
  ) {
    return "metal_rust";
  }
  if (s.includes("billboard") || s.includes("mineentry") || s.includes("fruitstand")) {
    return "wood_sign";
  }
  if (s.includes("cactus")) {
    return "cactus_bark";
  }
  return "concrete_stucco";
}

/**
 * World-Space Multi-Layer Detail + Tri-Planar Stratified Arizona Canyon Cliff Rock Shader!
 */
export function patchTerrainMaterialPS3(mat, details, atmosFogUniforms = null) {
  if (!mat || !details || !details.groundAlbedo || !details.cliffAlbedo) return;
  if (mat.userData.__ps3TerrainPatched) return;
  mat.userData.__ps3TerrainPatched = true;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailGround = { value: details.groundAlbedo };
    shader.uniforms.uDetailGroundNrm = { value: details.groundNormal || details.groundAlbedo };
    shader.uniforms.uDetailCliff = { value: details.cliffAlbedo };
    shader.uniforms.uDetailCliffNrm = { value: details.cliffNormal || details.cliffAlbedo };
    shader.uniforms.uSunDir = { value: ARIZONA_SUN_DIR };
    bindHeightFogUniforms(shader, atmosFogUniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying vec3 vPs3WorldPos;
        varying vec3 vPs3WorldNorm;
        `
      )
      .replace(
        "#include <worldpos_vertex>",
        /* glsl */ `
        #include <worldpos_vertex>
        vPs3WorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vPs3WorldNorm = normalize(mat3(modelMatrix) * objectNormal);
        `
      );

    let fs = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform sampler2D uDetailGround;
        uniform sampler2D uDetailGroundNrm;
        uniform sampler2D uDetailCliff;
        uniform sampler2D uDetailCliffNrm;
        uniform vec3 uSunDir;
        varying vec3 vPs3WorldPos;
        varying vec3 vPs3WorldNorm;
        `
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        #include <map_fragment>
        {
          vec3 wN = normalize(vPs3WorldNorm);
          float camDist = length(vViewPosition);
          float nearFade = 1.0 - smoothstep(130.0, 340.0, camDist);

          vec2 uvNear = vPs3WorldPos.xz * 0.125;
          vec2 uvFar  = vPs3WorldPos.xz * 0.027 + vec2(0.37, 0.71);
          vec3 gFar  = texture2D(uDetailGround, uvFar).rgb;
          vec3 gDet  = nearFade > 0.02 ? mix(gFar, texture2D(uDetailGround, uvNear).rgb, 0.62 * nearFade + 0.18) : gFar;

          float cliffMask = smoothstep(0.24, 0.62, 1.0 - abs(wN.y));
          float macroWave = sin(vPs3WorldPos.x * 0.014) * cos(vPs3WorldPos.z * 0.017) * 0.5 + 0.5;
          vec3 macroTint = mix(vec3(0.94, 0.91, 0.88), vec3(1.06, 1.02, 0.96), macroWave);

          vec3 gMod = clamp(gDet * 1.88, 0.72, 1.30);
          vec3 flatCol = diffuseColor.rgb * mix(vec3(1.0), gMod, 0.36 * nearFade + 0.14) * macroTint;

          if (cliffMask > 0.02) {
            vec3 triW = pow(abs(wN), vec3(4.0));
            float triSum = max(triW.x + triW.z, 0.0001);
            vec2 uvCliffX = vec2(vPs3WorldPos.z * 0.068, vPs3WorldPos.y * 0.095);
            vec2 uvCliffZ = vec2(vPs3WorldPos.x * 0.068, vPs3WorldPos.y * 0.095);
            vec3 cliffAlb = (texture2D(uDetailCliff, uvCliffX).rgb * triW.x +
                             texture2D(uDetailCliff, uvCliffZ).rgb * triW.z) / triSum;
            vec3 cliffMod = clamp(cliffAlb * 1.85, 0.48, 1.56);
            vec3 cliffCol = mix(diffuseColor.rgb * cliffMod, cliffAlb * 1.06, 0.44);
            diffuseColor.rgb = mix(flatCol, cliffCol, cliffMask);
          } else {
            diffuseColor.rgb = flatCol;
          }
        }
        `
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        #include <normal_fragment_maps>
        {
          vec3 wN = normalize(vPs3WorldNorm);
          float camDist = length(vViewPosition);
          float nearFade = 1.0 - smoothstep(95.0, 260.0, camDist);
          float cliffMask = smoothstep(0.24, 0.62, 1.0 - abs(wN.y));

          if (nearFade > 0.02 || cliffMask > 0.02) {
            vec3 wBumpGround = vec3(0.0);
            if (nearFade > 0.02 && cliffMask < 0.98) {
              vec3 gn = texture2D(uDetailGroundNrm, vPs3WorldPos.xz * 0.17).xyz * 2.0 - 1.0;
              wBumpGround = vec3(gn.x, 0.0, gn.y) * (0.18 * nearFade);
            }
            vec3 wPerturb = wBumpGround;
            if (cliffMask > 0.02) {
              vec3 triW = pow(abs(wN), vec3(4.0));
              float triSum = max(triW.x + triW.z, 0.0001);
              vec3 cnX = texture2D(uDetailCliffNrm, vec2(vPs3WorldPos.z * 0.068, vPs3WorldPos.y * 0.095)).xyz * 2.0 - 1.0;
              vec3 cnZ = texture2D(uDetailCliffNrm, vec2(vPs3WorldPos.x * 0.068, vPs3WorldPos.y * 0.095)).xyz * 2.0 - 1.0;
              vec3 wBumpCliff = (vec3(0.0, cnX.y, cnX.x * sign(wN.x)) * triW.x +
                                 vec3(cnZ.x * sign(wN.z), cnZ.y, 0.0) * triW.z) / triSum * (0.50 * nearFade + 0.16);
              wPerturb = mix(wBumpGround, wBumpCliff, cliffMask);
            }
            vec3 vPerturb = (viewMatrix * vec4(wPerturb, 0.0)).xyz;
            normal = normalize(normal + vPerturb);
          }
        }
        `
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        {
          vec3 wN = normalize(vPs3WorldNorm);
          float cliffMask = smoothstep(0.25, 0.65, 1.0 - abs(wN.y));
          roughnessFactor = clamp(roughnessFactor - cliffMask * 0.06, 0.72, 0.97);
        }
        `
      );
    shader.fragmentShader = injectHeightFogFragment(fs, "vPs3WorldPos");
  };
  mat.customProgramCacheKey = () => "v8_ps3_terrain_v2";
  mat.needsUpdate = true;
}

/**
 * Upgrade Route 40 Bezier Highways & Dirt Trails with shoulder sand encroachment, tar cracks, tire sheen & height fog.
 */
export function patchRoadMaterialPS3(mat, details, atmosFogUniforms = null) {
  if (!mat || !details || !details.asphaltNormal) return;
  if (mat.userData.__ps3RoadPatched) return;
  mat.userData.__ps3RoadPatched = true;
  const isAsphalt = mat.name === "road_0";

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphaltNrm = { value: details.asphaltNormal };
    shader.uniforms.uGroundDet = { value: details.groundAlbedo || details.asphaltNormal };
    shader.uniforms.uGroundNrm = { value: details.groundNormal || details.asphaltNormal };
    shader.uniforms.uIsAsphalt = { value: isAsphalt ? 1.0 : 0.0 };
    bindHeightFogUniforms(shader, atmosFogUniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadUv;
        `
      )
      .replace(
        "#include <worldpos_vertex>",
        /* glsl */ `
        #include <worldpos_vertex>
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #ifdef USE_UV
          vRoadUv = uv;
        #else
          vRoadUv = vec2(0.5, 0.0);
        #endif
        `
      );

    let fs = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform sampler2D uAsphaltNrm;
        uniform sampler2D uGroundDet;
        uniform sampler2D uGroundNrm;
        uniform float uIsAsphalt;
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadUv;
        `
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        #include <map_fragment>
        {
          float camDist = length(vViewPosition);
          float nearFade = 1.0 - smoothstep(70.0, 210.0, camDist);
          vec3 det = texture2D(uGroundDet, vRoadWorldPos.xz * (uIsAsphalt > 0.5 ? 0.24 : 0.15)).rgb;
          vec3 sandMacro = texture2D(uGroundDet, vRoadWorldPos.xz * 0.055 + vec2(0.19, 0.43)).rgb;
          vec3 modC = clamp(det * 1.88, 0.65, 1.38);
          diffuseColor.rgb *= mix(vec3(1.0), modC, (uIsAsphalt > 0.5 ? 0.30 : 0.44) * nearFade + 0.10);

          float edgeDist = min(vRoadUv.x, 1.0 - vRoadUv.x);
          float shoulderNoise = (sandMacro.g - 0.5) * 0.08 + (det.r - 0.5) * 0.04;
          float shoulderBlend = 1.0 - smoothstep(0.032, 0.165 + shoulderNoise, edgeDist);
          vec3 desertSandCol = vec3(0.42, 0.31, 0.20) * clamp(sandMacro * 1.75, 0.72, 1.28);

          if (uIsAsphalt > 0.5) {
            // Subtle tar crack networks & repaired highway tar patches in driving lanes
            float laneMask = smoothstep(0.13, 0.22, edgeDist);
            float cA = abs(sin(vRoadWorldPos.x * 0.41 + sin(vRoadWorldPos.z * 0.29) * 2.1));
            float cB = abs(sin(vRoadWorldPos.z * 0.37 - cos(vRoadWorldPos.x * 0.33) * 1.8));
            float crack = (1.0 - smoothstep(0.0, 0.045, cA)) * smoothstep(0.35, 0.85, det.r) +
                          (1.0 - smoothstep(0.0, 0.040, cB)) * smoothstep(0.40, 0.88, sandMacro.b);
            crack = clamp(crack, 0.0, 1.0) * laneMask * (0.45 + 0.55 * nearFade);

            float patchNoise = sin(vRoadWorldPos.x * 0.085 + 1.4) * cos(vRoadWorldPos.z * 0.095 - 0.7);
            float tarPatch = smoothstep(0.68, 0.78, patchNoise) * laneMask * 0.55;

            // Tire polish tracks around vRoadUv.x ~ 0.28 & 0.72
            float trackL = exp(-pow((vRoadUv.x - 0.28) * 12.0, 2.0));
            float trackR = exp(-pow((vRoadUv.x - 0.72) * 12.0, 2.0));
            float tireWear = clamp(trackL + trackR, 0.0, 1.0) * 0.10;

            diffuseColor.rgb *= (1.0 - crack * 0.40 - tarPatch * 0.22 - tireWear);
            diffuseColor.rgb = mix(diffuseColor.rgb, desertSandCol, shoulderBlend * 0.88);
          } else {
            diffuseColor.rgb = mix(diffuseColor.rgb, desertSandCol, shoulderBlend * 0.72);
          }
        }
        `
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        #include <normal_fragment_maps>
        {
          float camDist = length(vViewPosition);
          float nearFade = 1.0 - smoothstep(55.0, 175.0, camDist);
          if (nearFade > 0.02) {
            float edgeDist = min(vRoadUv.x, 1.0 - vRoadUv.x);
            float shoulderBlend = 1.0 - smoothstep(0.035, 0.16, edgeDist);
            vec3 an = texture2D(uAsphaltNrm, vRoadWorldPos.xz * 0.30).xyz * 2.0 - 1.0;
            vec3 mixN = shoulderBlend > 0.02
              ? mix(an, texture2D(uGroundNrm, vRoadWorldPos.xz * 0.19).xyz * 2.0 - 1.0, shoulderBlend)
              : an;
            vec3 vPert = (viewMatrix * vec4(mixN.x * 0.25 * nearFade, 0.0, mixN.y * 0.25 * nearFade, 0.0)).xyz;
            normal = normalize(normal + vPert);
          }
        }
        `
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        {
          float edgeDist = min(vRoadUv.x, 1.0 - vRoadUv.x);
          float shoulderBlend = 1.0 - smoothstep(0.04, 0.16, edgeDist);
          if (uIsAsphalt > 0.5) {
            float patchNoise = sin(vRoadWorldPos.x * 0.085 + 1.4) * cos(vRoadWorldPos.z * 0.095 - 0.7);
            float tarPatch = smoothstep(0.68, 0.78, patchNoise) * smoothstep(0.14, 0.22, edgeDist);
            float trackL = exp(-pow((vRoadUv.x - 0.28) * 12.0, 2.0));
            float trackR = exp(-pow((vRoadUv.x - 0.72) * 12.0, 2.0));
            float tireWear = clamp(trackL + trackR, 0.0, 1.0);
            float wear = sin(vRoadWorldPos.x * 0.12 + vRoadWorldPos.z * 0.11) * 0.05;
            float baseRough = 0.80 + wear - tarPatch * 0.28 - tireWear * 0.10;
            roughnessFactor = clamp(mix(baseRough, 0.94, shoulderBlend), 0.44, 0.95);
          } else {
            roughnessFactor = 0.94;
          }
        }
        `
      );
    shader.fragmentShader = injectHeightFogFragment(fs, "vRoadWorldPos");
  };
  mat.customProgramCacheKey = () => (isAsphalt ? "v8_ps3_road_asphalt_v2" : "v8_ps3_road_dirt_v2");
  mat.needsUpdate = true;
}

/**
 * Upgrade props_hd.glb architectural landmarks & roadside props with tri-planar PS3 micro-detail,
 * profile-specific PBR weathering (rusted metal, concrete stucco, desert wood, cactus bark),
 * ArenaPropBatch instancing compatibility, and canyon height fog!
 */
export function patchPropMaterialPS3(mat, details, profile = "concrete_stucco", atmosFogUniforms = null) {
  if (!mat || !details || !details.cliffAlbedo || !details.groundAlbedo) return;
  if (mat.userData?.__ps3PropPatched) return;
  const emissiveSum = mat.emissive ? mat.emissive.r + mat.emissive.g + mat.emissive.b : 0;
  const isBrightEmissive = (mat.emissiveIntensity || 0) > 0.6 && (emissiveSum > 0.05 || Boolean(mat.emissiveMap));
  if (
    mat.transparent ||
    mat.name === "pitch_black_portal" ||
    mat.name === "theatre_screen_slot" ||
    isBrightEmissive
  ) {
    return;
  }

  mat.userData.__ps3PropPatched = true;
  mat.userData.__ps3Profile = profile;

  if (profile === "metal_rust") {
    mat.roughness = Math.min(mat.roughness ?? 0.85, 0.72);
    mat.metalness = Math.max(mat.metalness ?? 0.0, 0.24);
  } else if (profile === "concrete_stucco") {
    mat.roughness = Math.max(mat.roughness ?? 0.85, 0.86);
    mat.metalness = Math.min(mat.metalness ?? 0.0, 0.04);
  } else if (profile === "wood_sign") {
    mat.roughness = Math.max(mat.roughness ?? 0.85, 0.84);
    mat.metalness = Math.min(mat.metalness ?? 0.0, 0.06);
  } else if (profile === "cactus_bark") {
    mat.roughness = 0.88;
    mat.metalness = 0.0;
  }

  const profileId =
    profile === "metal_rust" ? 1.0 : profile === "wood_sign" ? 2.0 : profile === "cactus_bark" ? 3.0 : 0.0;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPropDet = { value: details.cliffAlbedo };
    shader.uniforms.uPropDetNrm = { value: details.cliffNormal || details.asphaltNormal || details.cliffAlbedo };
    shader.uniforms.uPropGround = { value: details.groundAlbedo };
    shader.uniforms.uPropAsphaltNrm = { value: details.asphaltNormal || details.groundNormal || details.cliffNormal };
    shader.uniforms.uProfileId = { value: profileId };
    bindHeightFogUniforms(shader, atmosFogUniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying vec3 vPropWorldPos;
        varying vec3 vPropWorldNorm;
        `
      )
      .replace(
        "#include <worldpos_vertex>",
        /* glsl */ `
        #include <worldpos_vertex>
        {
          vec4 ps3Wp = vec4(transformed, 1.0);
          vec3 ps3Wn = objectNormal;
          #ifdef USE_INSTANCING
            ps3Wp = instanceMatrix * ps3Wp;
            ps3Wn = mat3(instanceMatrix) * ps3Wn;
          #endif
          ps3Wp = modelMatrix * ps3Wp;
          vPropWorldPos = ps3Wp.xyz;
          vPropWorldNorm = normalize(mat3(modelMatrix) * ps3Wn);
        }
        `
      );

    let fs = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform sampler2D uPropDet;
        uniform sampler2D uPropDetNrm;
        uniform sampler2D uPropGround;
        uniform sampler2D uPropAsphaltNrm;
        uniform float uProfileId;
        varying vec3 vPropWorldPos;
        varying vec3 vPropWorldNorm;
        `
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        #include <map_fragment>
        float ps3PropGrain = 0.5;
        {
          vec3 wN = normalize(vPropWorldNorm);
          vec3 aN = abs(wN);
          float camDist = length(vViewPosition);
          float nearFade = 1.0 - smoothstep(45.0, 155.0, camDist);

          // Fast dominant-axis world UV projection (1 texture fetch instead of 4!)
          vec2 propUv = aN.y > 0.72 ? vPropWorldPos.xz : (aN.x > aN.z ? vPropWorldPos.zy : vPropWorldPos.xy);
          float sc = uProfileId > 1.5 && uProfileId < 2.5 ? 0.62 : 0.44;
          vec3 micro = texture2D(uPropDet, propUv * sc).rgb;
          ps3PropGrain = micro.r;
          float grain = clamp((micro.g * 0.7 + micro.r * 0.3) * 1.75, 0.66, 1.32);

          if (uProfileId > 0.5 && uProfileId < 1.5) {
            // metal_rust: brushed/pitted weathered steel + subtle rust pockets
            float rustMask = smoothstep(0.56, 0.80, micro.r);
            vec3 rustTint = vec3(0.44, 0.21, 0.11);
            diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, grain, 0.38 * nearFade + 0.14), diffuseColor.rgb * 0.62 + rustTint * 0.38, rustMask * 0.34);
          } else if (uProfileId > 1.5 && uProfileId < 2.5) {
            // wood_sign: directional wood-plank grain + dry desert sun bleach
            float plank = sin(vPropWorldPos.y * 13.0 + micro.r * 2.5) * 0.06 + 1.0;
            diffuseColor.rgb *= mix(1.0, grain * plank, 0.42 * nearFade + 0.16);
          } else if (uProfileId > 2.5) {
            // cactus_bark: olive desert tone + vertical saguaro ribs
            float ang = atan(wN.x, wN.z);
            float ribShade = 0.88 + 0.14 * sin(ang * 14.0);
            float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            vec3 muted = mix(vec3(lum), diffuseColor.rgb, 0.78) * vec3(0.95, 0.98, 0.86);
            diffuseColor.rgb = muted * ribShade * mix(1.0, grain, 0.32 * nearFade + 0.10);
          } else {
            // concrete_stucco: crisp stucco / adobe / sandstone masonry micro-texture + underside AO
            float underAO = mix(1.0, 0.82, smoothstep(0.0, -0.55, wN.y));
            diffuseColor.rgb *= mix(1.0, grain, 0.42 * nearFade + 0.16) * underAO;
          }
        }
        `
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        #include <normal_fragment_maps>
        {
          float camDist = length(vViewPosition);
          float nearFade = 1.0 - smoothstep(38.0, 125.0, camDist);
          if (nearFade > 0.02) {
            vec3 wN = normalize(vPropWorldNorm);
            vec3 aN = abs(wN);
            float nSc = uProfileId > 0.5 && uProfileId < 1.5 ? 0.85 : 0.52;
            vec3 wBump;
            if (aN.y > 0.72) {
              vec3 nY = texture2D(uPropAsphaltNrm, vPropWorldPos.xz * nSc).xyz * 2.0 - 1.0;
              wBump = vec3(nY.x, 0.0, nY.y * sign(wN.y));
            } else if (aN.x > aN.z) {
              vec3 nX = texture2D(uPropDetNrm, vPropWorldPos.zy * nSc).xyz * 2.0 - 1.0;
              wBump = vec3(0.0, nX.y, nX.x * sign(wN.x));
            } else {
              vec3 nZ = texture2D(uPropDetNrm, vPropWorldPos.xy * nSc).xyz * 2.0 - 1.0;
              wBump = vec3(nZ.x * sign(wN.z), nZ.y, 0.0);
            }
            float strength = (uProfileId > 0.5 && uProfileId < 1.5 ? 0.34 : 0.42) * nearFade;
            vec3 vPert = (viewMatrix * vec4(wBump * strength, 0.0)).xyz;
            normal = normalize(normal + vPert);
          }
        }
        `
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        if (uProfileId > 0.5 && uProfileId < 1.5) {
          roughnessFactor = clamp(roughnessFactor + (ps3PropGrain - 0.45) * 0.28, 0.38, 0.94);
        }
        `
      );
    shader.fragmentShader = injectHeightFogFragment(fs, "vPropWorldPos");
  };
  mat.customProgramCacheKey = () => `v8_ps3_prop_v1_${profile}`;
  mat.needsUpdate = true;
}

/**
 * Dynamic Next-Gen Arizona Sky Dome supporting Golden Hour, Crimson Sunset, and Starry Desert Night!
 */
export function buildPS3ArizonaSkyDome(skyTex, isPS1) {
  skyTex.wrapS = THREE.RepeatWrapping;
  skyTex.wrapT = THREE.ClampToEdgeWrapping;
  skyTex.colorSpace = THREE.SRGBColorSpace;
  skyTex.magFilter = isPS1 ? THREE.NearestFilter : THREE.LinearFilter;
  skyTex.minFilter = isPS1 ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
  skyTex.needsUpdate = true;

  const geo = new THREE.SphereGeometry(1050, 48, 28);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uPano: { value: skyTex },
      uTime: { value: 0 },
      uZenith: { value: new THREE.Color(isPS1 ? "#5f8dc4" : "#1e5398") },
      uMidSky: { value: new THREE.Color(isPS1 ? "#b8c7d4" : "#6ba2d8") },
      uHorizon: { value: new THREE.Color(isPS1 ? "#f5d39c" : "#f7d396") },
      uGround: { value: new THREE.Color("#7e6248") },
      uSunDir: { value: ARIZONA_SUN_DIR.clone() },
      uSunCol: { value: new THREE.Color("#ffe5b8") },
      uNightFactor: { value: 0.0 },
      uIsPS1: { value: isPS1 ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPano;
      uniform float uTime;
      uniform vec3 uZenith, uMidSky, uHorizon, uGround, uSunDir, uSunCol;
      uniform float uNightFactor;
      uniform float uIsPS1;
      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += amp * vnoise(p);
          p = p * 2.05 + vec2(11.3, 7.1);
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;

        float u = fract(atan(d.x, d.z) / 6.2831853 + 0.5) * 3.0;
        float v = clamp((h + 0.03) / 0.36, 0.0, 1.0);
        vec3 pano = texture2D(uPano, vec2(u, v)).rgb;

        vec3 skyGrad = mix(uHorizon, uMidSky, smoothstep(0.02, 0.36, h));
        skyGrad = mix(skyGrad, uZenith, smoothstep(0.28, 0.86, h));

        // Tint desert horizon panorama cleanly for Sunset & Desert Night
        vec3 panoTint = mix(vec3(1.03, 1.0, 0.96), uHorizon * 1.15, clamp(uNightFactor * 1.1, 0.0, 0.92));
        float panoMask = smoothstep(-0.04, 0.02, h) * (1.0 - smoothstep(0.20, 0.35, h));
        vec3 col = mix(skyGrad, pano * panoTint, panoMask * mix(0.90, 0.42, uNightFactor));

        // Delicate twinkling Arizona desert pinpoint stars + subtle Milky Way band at Twilight / Night!
        if (uIsPS1 < 0.5 && uNightFactor > 0.15 && h > 0.05) {
          float starVis = smoothstep(0.05, 0.30, h) * smoothstep(0.22, 0.85, uNightFactor);
          // Multi-scale circular pinpoint stars (sharp glowing dots, never blocky grid cells)
          for (int layer = 0; layer < 2; layer++) {
            float sc = layer == 0 ? 165.0 : 285.0;
            vec2 starUv = vec2(atan(d.x, d.z) * sc, asin(clamp(h, -1.0, 1.0)) * (sc * 1.45));
            vec2 cell = floor(starUv);
            vec2 local = fract(starUv) - 0.5;
            float rnd = hash21(cell + float(layer) * 73.1);
            float thresh = layer == 0 ? 0.976 : 0.962;
            if (rnd > thresh) {
              vec2 jit = (vec2(hash21(cell + 13.7), hash21(cell + 41.3)) - 0.5) * 0.56;
              float dist = length(local - jit);
              float radFall = layer == 0 ? 74.0 : 125.0;
              float pt = exp(-dist * dist * radFall);
              float tw = 0.65 + 0.35 * sin(uTime * (2.2 + fract(rnd * 91.7) * 4.5) + rnd * 100.0);
              vec3 starTint = mix(vec3(0.76, 0.87, 1.0), vec3(1.0, 0.93, 0.80), fract(rnd * 37.3));
              col += starTint * (pt * (layer == 0 ? 1.45 : 0.85) * tw * starVis);
            }
          }
          // Subtle Arizona desert Milky Way nebula glow arching overhead
          float mwBand = exp(-pow(d.x * 0.85 - d.z * 0.45 + 0.15, 2.0) * 6.5) * starVis;
          float mwNoise = fbm(d.xz * 3.2 + vec2(1.7, -2.3));
          col += vec3(0.08, 0.11, 0.20) * mwBand * mwNoise * 0.55;
        }

        // Dual-layer animated Arizona desert clouds: sculpted cumulus deck + high wispy cirrus!
        if (uIsPS1 < 0.5 && h > 0.03) {
          float sunSide = pow(max(dot(d, normalize(uSunDir)), 0.0), 3.0);
          float horFade = smoothstep(0.03, 0.20, h) * (1.0 - smoothstep(0.72, 0.96, h));

          // Layer 1: Sculpted mid-altitude desert cumulus bands with warm sun-edge lighting
          vec2 cumUv = (d.xz / (h + 0.14)) * vec2(0.75, 1.05) + vec2(uTime * 0.0055, uTime * 0.0022);
          float cm1 = fbm(cumUv * 1.65);
          float cm2 = fbm(cumUv * 3.4 - vec2(uTime * 0.0028, 0.0));
          float cumDens = smoothstep(0.49, 0.78, cm1 * 0.70 + cm2 * 0.36) * horFade;
          float cumLit = clamp((cm1 - cm2 * 0.35) * 1.55 + sunSide * 0.45, 0.0, 1.0);
          vec3 cumBaseDay = mix(vec3(0.46, 0.44, 0.48), uHorizon * 0.92, 0.45);
          vec3 cumTopDay = mix(vec3(0.98, 0.94, 0.88), uSunCol * 1.24, 0.50 + 0.50 * sunSide);
          vec3 cumNight = mix(vec3(0.05, 0.08, 0.16), vec3(0.22, 0.32, 0.52), cumLit);
          vec3 cumCol = mix(mix(cumBaseDay, cumTopDay, cumLit), cumNight, uNightFactor);
          col = mix(col, cumCol, cumDens * mix(0.62, 0.40, uNightFactor));

          // Layer 2: High-altitude drifting wispy cirrus streaks for atmospheric parallax
          vec2 cirUv = (d.xz / (h + 0.24)) * 1.15 + vec2(uTime * 0.0095, -uTime * 0.0038);
          float c1 = fbm(cirUv * 2.4);
          float c2 = fbm(cirUv * 5.2 - vec2(uTime * 0.0045, 0.0));
          float cirrus = smoothstep(0.54, 0.84, c1 * 0.68 + c2 * 0.38) * smoothstep(0.07, 0.30, h);
          vec3 dayCirrus = mix(vec3(0.96, 0.92, 0.87), uSunCol * 1.16, 0.40 + 0.60 * sunSide);
          vec3 nightCirrus = mix(vec3(0.08, 0.12, 0.22), vec3(0.26, 0.38, 0.60), sunSide);
          vec3 cirCol = mix(dayCirrus, nightCirrus, uNightFactor);
          col = mix(col, cirCol, cirrus * mix(0.36, 0.24, uNightFactor));
        }

        if (h < 0.0) {
          col = mix(uHorizon * 0.92, uGround, smoothstep(0.0, -0.22, h));
        }

        // Mie forward-scattering solar / lunar halo + crisp HDR disc
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float mie = pow(sunDot, 7.0) * (uIsPS1 > 0.5 ? 0.14 : mix(0.32, 0.14, uNightFactor));
        float corona = pow(sunDot, 36.0) * (uIsPS1 > 0.5 ? 0.25 : mix(0.60, 0.35, uNightFactor));
        float disc = pow(sunDot, 320.0) * (uIsPS1 > 0.5 ? 0.5 : mix(1.95, 1.45, uNightFactor));
        vec3 haloTint = mix(uSunCol, vec3(0.75, 0.88, 1.0), uNightFactor);
        col += haloTint * (mie + corona) + mix(vec3(1.0, 0.95, 0.82), vec3(0.88, 0.94, 1.0), uNightFactor) * disc;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.noGTAO = true;
  return mesh;
}

/**
 * Drifting golden sunlit Arizona desert dust motes (seamless camera-wrapped 3D volume).
 */
export function createDesertDustVolume(count = 260) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const span = 110;
  for (let i = 0; i < count; i++) {
    pos[i * 3 + 0] = (Math.random() - 0.5) * span;
    pos[i * 3 + 1] = Math.random() * 22;
    pos[i * 3 + 2] = (Math.random() - 0.5) * span;
    seeds[i] = Math.random() * Math.PI * 2;
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));

  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0.0, "rgba(255, 232, 185, 0.9)");
  g.addColorStop(0.5, "rgba(232, 188, 130, 0.35)");
  g.addColorStop(1.0, "rgba(232, 188, 130, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.PointsMaterial({
    map: tex,
    size: 0.55,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;

  const update = (dt, elapsed, centerX, centerY, centerZ) => {
    const arr = geo.attributes.position.array;
    const half = span * 0.5;
    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      const s = seeds[i];
      arr[ix + 0] += (2.4 + Math.sin(elapsed * 0.5 + s) * 0.8) * dt;
      arr[ix + 1] += Math.cos(elapsed * 0.9 + s) * 0.35 * dt;
      arr[ix + 2] += (0.9 + Math.cos(elapsed * 0.4 + s) * 0.6) * dt;

      let dx = arr[ix + 0] - centerX;
      let dz = arr[ix + 2] - centerZ;
      if (dx > half) arr[ix + 0] -= span;
      else if (dx < -half) arr[ix + 0] += span;
      if (dz > half) arr[ix + 2] -= span;
      else if (dz < -half) arr[ix + 2] += span;
      if (arr[ix + 1] < centerY - 2) arr[ix + 1] = centerY + 18;
      if (arr[ix + 1] > centerY + 24) arr[ix + 1] = centerY + 1;
    }
    geo.attributes.position.needsUpdate = true;
  };

  return { points, mat, update };
}

/**
 * Arizona Sun/Moon Anamorphic Lens Flare Corona Sprite.
 */
export function createSunLensFlareSprite() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 2, 128, 128, 124);
  g.addColorStop(0.0, "rgba(255, 252, 230, 0.95)");
  g.addColorStop(0.16, "rgba(255, 224, 150, 0.55)");
  g.addColorStop(0.45, "rgba(255, 170, 75, 0.16)");
  g.addColorStop(1.0, "rgba(255, 150, 50, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  const streak = ctx.createLinearGradient(0, 128, 256, 128);
  streak.addColorStop(0.0, "rgba(255, 210, 130, 0)");
  streak.addColorStop(0.5, "rgba(255, 240, 200, 0.48)");
  streak.addColorStop(1.0, "rgba(255, 210, 130, 0)");
  ctx.fillStyle = streak;
  ctx.fillRect(0, 123, 256, 10);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(210, 210, 1);
  return sprite;
}

export function createVolumetricBeamMaterial(colorHex, initialOpacity = 0.0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: initialOpacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        // Soft silky Fresnel edge falloff + smooth axial fade from source (vUv.y = 1) to tip (vUv.y = 0)
        float fresnel = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.75);
        float tipFade = smoothstep(0.0, 0.72, vUv.y);
        float srcFade = smoothstep(1.0, 0.92, vUv.y);
        float a = fresnel * tipFade * (0.45 + 0.55 * srcFade) * uOpacity;
        if (a <= 0.002) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
}

function createHeadlightIESTexture() {
  // Realistic automotive halogen low/high-beam gobo projection map (asymmetric road cutoff + bright center hot-spot)
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, 256, 256);

  // Outer wide road-spill oval
  ctx.save();
  ctx.translate(128, 138);
  ctx.scale(1.22, 0.78);
  const outer = ctx.createRadialGradient(0, 0, 12, 0, 0, 102);
  outer.addColorStop(0.0, "rgba(255, 246, 224, 0.96)");
  outer.addColorStop(0.35, "rgba(255, 232, 188, 0.68)");
  outer.addColorStop(0.72, "rgba(255, 212, 152, 0.22)");
  outer.addColorStop(1.0, "rgba(255, 200, 130, 0.0)");
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(0, 0, 104, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp bright hot-spot core focused down the highway
  const core = ctx.createRadialGradient(128, 132, 4, 128, 132, 54);
  core.addColorStop(0.0, "rgba(255, 254, 245, 1.0)");
  core.addColorStop(0.45, "rgba(255, 242, 210, 0.72)");
  core.addColorStop(1.0, "rgba(255, 230, 180, 0.0)");
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle automotive upper-beam cutoff feather so light hugs the road & oncoming cars naturally
  const cut = ctx.createLinearGradient(0, 28, 0, 118);
  cut.addColorStop(0.0, "rgba(0, 0, 0, 0.92)");
  cut.addColorStop(0.55, "rgba(0, 0, 0, 0.35)");
  cut.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
  ctx.fillStyle = cut;
  ctx.fillRect(0, 0, 256, 120);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Real-Time Automotive Vehicle Lighting Rig (ZERO fake cones!):
 *  - Dual physical Left & Right IES-mapped halogen SpotLights casting realistic overlapping
 *    pools of warm automotive light onto asphalt, canyon walls, props & rival cars
 *  - Subtle crisp headlamp housing lens flares + natural road-reflecting red taillights / brake light
 */
export function createVehicleLightingRig() {
  const group = new THREE.Group();
  group.name = "vehicle_lighting_rig";

  // Soft crisp circular lens sparkle texture
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 28);
  g.addColorStop(0.0, "rgba(255,255,255,1.0)");
  g.addColorStop(0.22, "rgba(255,248,232,0.72)");
  g.addColorStop(0.55, "rgba(255,220,165,0.18)");
  g.addColorStop(1.0, "rgba(255,200,130,0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;

  const iesMap = createHeadlightIESTexture();

  // Dual real physical Left & Right halogen headlight SpotLights (with IES beam pattern!)
  const makeHeadSpot = (xSign) => {
    const sp = new THREE.SpotLight(0xfff0d0, 0, 118, Math.PI * 0.27, 0.62, 1.18);
    sp.map = iesMap;
    sp.position.set(xSign * 0.76, 0.96, 1.95);
    sp.target.position.set(xSign * 1.15, -0.35, 30);
    group.add(sp);
    group.add(sp.target);
    return sp;
  };
  const spotL = makeHeadSpot(1);
  const spotR = makeHeadSpot(-1);

  // Tight crisp headlamp bulb lens glows (NO floating solid cones, zero redundant PointLights!)
  const headMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xfff5dc,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headL = new THREE.Sprite(headMat);
  const headR = new THREE.Sprite(headMat);
  headL.scale.set(0.54, 0.54, 1);
  headR.scale.set(0.54, 0.54, 1);
  headL.position.set(0.76, 0.92, 2.12);
  headR.position.set(-0.76, 0.92, 2.12);
  group.add(headL, headR);

  // Crisp red taillight lenses (HDR brightness blooms on braking at 0 fragment light cost!)
  const tailMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xff2828,
    transparent: true,
    opacity: 0.25,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tailL = new THREE.Sprite(tailMat);
  const tailR = new THREE.Sprite(tailMat);
  tailL.scale.set(0.46, 0.46, 1);
  tailR.scale.set(0.46, 0.46, 1);
  tailL.position.set(0.72, 0.90, -2.14);
  tailR.position.set(-0.72, 0.90, -2.14);
  group.add(tailL, tailR);

  const fitToBounds = (box) => {
    if (!box || box.isEmpty()) return;
    const sz = box.getSize(new THREE.Vector3());
    const xOff = Math.max(0.32, Math.min(1.08, sz.x * 0.30));
    const yOff = Math.max(0.64, Math.min(1.38, sz.y * 0.41));
    const zFront = box.max.z - 0.10;
    const zBack = box.min.z + 0.10;

    spotL.position.set(xOff, yOff + 0.06, zFront);
    spotL.target.position.set(xOff * 1.45, -0.35, zFront + 28);
    spotR.position.set(-xOff, yOff + 0.06, zFront);
    spotR.target.position.set(-xOff * 1.45, -0.35, zFront + 28);

    headL.position.set(xOff, yOff, zFront + 0.06);
    headR.position.set(-xOff, yOff, zFront + 0.06);
    tailL.position.set(xOff * 0.92, yOff, zBack - 0.06);
    tailR.position.set(-xOff * 0.92, yOff, zBack - 0.06);
  };

  const update = (headlightAmt, braking, isPS1) => {
    group.visible = !isPS1;
    if (isPS1) return;
    const h = Math.max(0, Math.min(1, headlightAmt));
    const beamInt = h * 98.0;
    spotL.intensity = beamInt;
    spotR.intensity = beamInt;
    // Keep the shader's spotlight count stable across day/night transitions.
    spotL.visible = true;
    spotR.visible = true;

    headMat.opacity = h * 0.88;
    headL.visible = h > 0.05;
    headR.visible = h > 0.05;

    const tailOp = braking ? 0.96 : 0.16 + h * 0.48;
    const tailSc = braking ? 0.78 : 0.44 + h * 0.12;
    tailMat.opacity = tailOp;
    tailL.scale.set(tailSc, tailSc, 1);
    tailR.scale.set(tailSc, tailSc, 1);
  };

  return { group, fitToBounds, update };
}

/**
 * Lightweight Atmosphere Rig (Landmarks glow via emissive neon & volumetric beams at 0 PointLight shader cost!)
 */
export function createArenaAtmosphereRig(_meta) {
  const group = new THREE.Group();
  group.name = "arena_nextgen_atmosphere";
  const update = (_elapsed, _nightFactor, _projectorAlive, isPS1) => {
    group.visible = !isPS1;
  };
  return { group, update };
}
