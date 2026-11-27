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
 * World-Space Multi-Layer Detail + Tri-Planar Stratified Arizona Canyon Cliff Rock Shader!
 */
export function patchTerrainMaterialPS3(mat, details) {
  if (!mat || !details || !details.groundAlbedo || !details.cliffAlbedo) return;
  if (mat.userData.__ps3TerrainPatched) return;
  mat.userData.__ps3TerrainPatched = true;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailGround = { value: details.groundAlbedo };
    shader.uniforms.uDetailGroundNrm = { value: details.groundNormal || details.groundAlbedo };
    shader.uniforms.uDetailCliff = { value: details.cliffAlbedo };
    shader.uniforms.uDetailCliffNrm = { value: details.cliffNormal || details.cliffAlbedo };
    shader.uniforms.uSunDir = { value: ARIZONA_SUN_DIR };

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

    shader.fragmentShader = shader.fragmentShader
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
          vec3 gNear = texture2D(uDetailGround, uvNear).rgb;
          vec3 gFar  = texture2D(uDetailGround, uvFar).rgb;
          vec3 gDet  = mix(gFar, gNear, 0.62 * nearFade + 0.18);

          float cliffMask = smoothstep(0.24, 0.62, 1.0 - abs(wN.y));
          vec3 triW = pow(abs(wN), vec3(4.0));
          float triSum = max(triW.x + triW.z, 0.0001);
          vec2 uvCliffX = vec2(vPs3WorldPos.z * 0.068, vPs3WorldPos.y * 0.095);
          vec2 uvCliffZ = vec2(vPs3WorldPos.x * 0.068, vPs3WorldPos.y * 0.095);
          vec3 cliffAlb = (texture2D(uDetailCliff, uvCliffX).rgb * triW.x +
                           texture2D(uDetailCliff, uvCliffZ).rgb * triW.z) / triSum;

          float macroWave = sin(vPs3WorldPos.x * 0.014) * cos(vPs3WorldPos.z * 0.017) * 0.5 + 0.5;
          vec3 macroTint = mix(vec3(0.94, 0.91, 0.88), vec3(1.06, 1.02, 0.96), macroWave);

          vec3 gMod = clamp(gDet * 1.88, 0.72, 1.30);
          vec3 flatCol = diffuseColor.rgb * mix(vec3(1.0), gMod, 0.36 * nearFade + 0.14) * macroTint;

          vec3 cliffMod = clamp(cliffAlb * 1.85, 0.48, 1.56);
          vec3 cliffCol = mix(diffuseColor.rgb * cliffMod, cliffAlb * 1.06, 0.44);

          diffuseColor.rgb = mix(flatCol, cliffCol, cliffMask);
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

          vec3 gn = texture2D(uDetailGroundNrm, vPs3WorldPos.xz * 0.17).xyz * 2.0 - 1.0;
          vec3 wBumpGround = vec3(gn.x, 0.0, gn.y) * (0.18 * nearFade);

          vec3 triW = pow(abs(wN), vec3(4.0));
          float triSum = max(triW.x + triW.z, 0.0001);
          vec3 cnX = texture2D(uDetailCliffNrm, vec2(vPs3WorldPos.z * 0.068, vPs3WorldPos.y * 0.095)).xyz * 2.0 - 1.0;
          vec3 cnZ = texture2D(uDetailCliffNrm, vec2(vPs3WorldPos.x * 0.068, vPs3WorldPos.y * 0.095)).xyz * 2.0 - 1.0;
          vec3 wBumpCliff = (vec3(0.0, cnX.y, cnX.x * sign(wN.x)) * triW.x +
                             vec3(cnZ.x * sign(wN.z), cnZ.y, 0.0) * triW.z) / triSum * (0.50 * nearFade + 0.16);

          vec3 wPerturb = mix(wBumpGround, wBumpCliff, cliffMask);
          vec3 vPerturb = (viewMatrix * vec4(wPerturb, 0.0)).xyz;
          normal = normalize(normal + vPerturb);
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
  };
  mat.customProgramCacheKey = () => "v8_ps3_terrain_v1";
  mat.needsUpdate = true;
}

/**
 * Upgrade Route 40 Bezier Highways & Dirt Trails with micro-asphalt aggregate relief.
 */
export function patchRoadMaterialPS3(mat, details) {
  if (!mat || !details || !details.asphaltNormal) return;
  if (mat.userData.__ps3RoadPatched) return;
  mat.userData.__ps3RoadPatched = true;
  const isAsphalt = mat.name === "road_0";

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphaltNrm = { value: details.asphaltNormal };
    shader.uniforms.uGroundDet = { value: details.groundAlbedo || details.asphaltNormal };
    shader.uniforms.uIsAsphalt = { value: isAsphalt ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying vec3 vRoadWorldPos;
        `
      )
      .replace(
        "#include <worldpos_vertex>",
        /* glsl */ `
        #include <worldpos_vertex>
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform sampler2D uAsphaltNrm;
        uniform sampler2D uGroundDet;
        uniform float uIsAsphalt;
        varying vec3 vRoadWorldPos;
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
          vec3 modC = clamp(det * 1.88, 0.65, 1.38);
          diffuseColor.rgb *= mix(vec3(1.0), modC, (uIsAsphalt > 0.5 ? 0.32 : 0.44) * nearFade + 0.10);
        }
        `
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        #include <normal_fragment_maps>
        {
          float camDist = length(vViewPosition);
          float nearFade = 1.0 - smoothstep(55.0, 170.0, camDist);
          vec3 an = texture2D(uAsphaltNrm, vRoadWorldPos.xz * 0.30).xyz * 2.0 - 1.0;
          vec3 vPert = (viewMatrix * vec4(an.x * 0.24 * nearFade, 0.0, an.y * 0.24 * nearFade, 0.0)).xyz;
          normal = normalize(normal + vPert);
        }
        `
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        {
          if (uIsAsphalt > 0.5) {
            float wear = sin(vRoadWorldPos.x * 0.12 + vRoadWorldPos.z * 0.11) * 0.05;
            roughnessFactor = clamp(0.82 + wear, 0.72, 0.93);
          } else {
            roughnessFactor = 0.94;
          }
        }
        `
      );
  };
  mat.customProgramCacheKey = () => (isAsphalt ? "v8_ps3_road_asphalt_v1" : "v8_ps3_road_dirt_v1");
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

        // Animated wispy desert cirrus clouds (lit by golden sun, crimson sunset, or silver moonlight!)
        if (uIsPS1 < 0.5 && h > 0.05) {
          vec2 cloudUv = d.xz / (h + 0.16) * 0.92 + vec2(uTime * 0.0085, uTime * 0.003);
          float c1 = fbm(cloudUv * 2.2);
          float c2 = fbm(cloudUv * 4.6 - vec2(uTime * 0.004, 0.0));
          float cloud = smoothstep(0.50, 0.82, c1 * 0.72 + c2 * 0.38) * smoothstep(0.05, 0.28, h) * (1.0 - smoothstep(0.68, 0.95, h));
          float sunSide = pow(max(dot(d, normalize(uSunDir)), 0.0), 3.0);
          vec3 dayCloud = mix(vec3(0.95, 0.91, 0.85), uSunCol * 1.15, 0.45 + 0.55 * sunSide);
          vec3 nightCloud = mix(vec3(0.07, 0.11, 0.20), vec3(0.24, 0.35, 0.58), sunSide);
          vec3 cloudCol = mix(dayCloud, nightCloud, uNightFactor);
          col = mix(col, cloudCol, cloud * mix(0.48, 0.34, uNightFactor));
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

  // Subtle close-range bumper bounce light so the road immediately in front of the hood catches warm sheen
  const hoodFill = new THREE.PointLight(0xffe6b8, 0, 16, 1.5);
  hoodFill.position.set(0, 0.72, 3.8);
  group.add(hoodFill);

  // Tight crisp headlamp bulb lens glows (NO floating solid cones!)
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

  // Crisp red taillight lenses + subtle road-facing brake reflection behind the car (won't flood tires!)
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

  const brakeLight = new THREE.PointLight(0xff2626, 0, 11, 1.75);
  brakeLight.position.set(0, 0.52, -3.25);
  group.add(brakeLight);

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
    hoodFill.position.set(0, Math.max(0.55, yOff - 0.15), zFront + 1.85);

    headL.position.set(xOff, yOff, zFront + 0.06);
    headR.position.set(-xOff, yOff, zFront + 0.06);
    tailL.position.set(xOff * 0.92, yOff, zBack - 0.06);
    tailR.position.set(-xOff * 0.92, yOff, zBack - 0.06);
    brakeLight.position.set(0, Math.max(0.42, yOff * 0.58), zBack - 1.25);
  };

  const update = (headlightAmt, braking, isPS1) => {
    group.visible = !isPS1;
    if (isPS1) return;
    const h = Math.max(0, Math.min(1, headlightAmt));
    const beamInt = h * 92.0;
    spotL.intensity = beamInt;
    spotR.intensity = beamInt;
    spotL.visible = h > 0.04;
    spotR.visible = h > 0.04;
    hoodFill.intensity = h * 7.5;
    hoodFill.visible = h > 0.04;

    headMat.opacity = h * 0.88;
    headL.visible = h > 0.05;
    headR.visible = h > 0.05;

    const tailOp = braking ? 0.92 : 0.14 + h * 0.44;
    const tailSc = braking ? 0.68 : 0.42 + h * 0.12;
    tailMat.opacity = tailOp;
    tailL.scale.set(tailSc, tailSc, 1);
    tailR.scale.set(tailSc, tailSc, 1);
    brakeLight.intensity = braking ? (4.8 + h * 2.8) : h * 1.1;
  };

  return { group, fitToBounds, update };
}

/**
 * 66 Drive-In Projector Dusty Volumetric Light Cone + Route 66 Landmark Night Accent Lights!
 */
export function createArenaAtmosphereRig(meta) {
  const group = new THREE.Group();
  group.name = "arena_nextgen_atmosphere";

  const accentLights = [];
  const lm = meta?.landmarks || {};
  const addAccent = (x, y, z, color, maxInt, dist) => {
    const l = new THREE.PointLight(color, 0, dist, 1.3);
    l.position.set(x, y, z);
    group.add(l);
    accentLights.push({ light: l, maxInt });
  };

  if (lm.ServiceStation) {
    addAccent(lm.ServiceStation.x, lm.ServiceStation.y + 6.5, lm.ServiceStation.z, 0xffaa44, 78, 56);
  }
  if (lm.DonutShop) {
    addAccent(lm.DonutShop.x, lm.DonutShop.y + 9.0, lm.DonutShop.z, 0xff66cc, 68, 52);
  }
  if (lm.Theatre) {
    addAccent(lm.Theatre.x, lm.Theatre.y + 11.0, lm.Theatre.z + 8.0, 0x99d6ff, 96, 74);
  }
  if (lm.Observatory) {
    addAccent(lm.Observatory.x, lm.Observatory.y + 10.5, lm.Observatory.z, 0x48e5ff, 72, 60);
  }

  const update = (elapsed, nightFactor, _projectorAlive, isPS1) => {
    group.visible = !isPS1;
    if (isPS1) return;
    const glowAmt = Math.max(0.0, Math.min(1.0, nightFactor * 1.15));
    for (const a of accentLights) {
      a.light.intensity = a.maxInt * glowAmt;
    }
  };

  return { group, update };
}
