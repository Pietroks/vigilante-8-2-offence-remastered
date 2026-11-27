import * as THREE from "three";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — PS3-Era Visual Remaster Graphics Engine
//   - Dual-octave World-Space Micro-Detail + Tri-Planar Stratified Canyon Cliffs
//   - Grazing Sun Specular & Cracked Asphalt Micro-Relief on Route 40 Highways
//   - Animated Golden-Hour Arizona Sky Dome with Drifting Desert Cirrus Clouds
//   - Native ROUTE66 SunLensFlare Corona & Drifting Sunlit Desert Dust Motes
//   - Subtle PS3 Filmic Split-Tone / Vignette Post-Process Shader
// ---------------------------------------------------------------------------

export const ARIZONA_SUN_DIR = new THREE.Vector3(0.56, 0.44, 0.70).normalize();

export const PS3ColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uEnabled: { value: 1.0 },
    uArenaMode: { value: 0.0 },
    uTime: { value: 0.0 },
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
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      if (uEnabled < 0.5) {
        gl_FragColor = tex;
        return;
      }
      vec3 col = tex.rgb;

      if (uArenaMode > 0.5) {
        // Subtle PS3 MotorStorm / RDR Arizona Golden-Hour Color Grade
        // Cool dusty indigo-slate shadows + warm sunlit golden-amber highlights
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 shadowTint = vec3(0.95, 0.97, 1.04);
        vec3 highTint   = vec3(1.04, 1.00, 0.94);
        col *= mix(shadowTint, highTint, smoothstep(0.12, 0.72, lum));

        // Gentle filmic S-curve micro-contrast & natural vibrance
        vec3 sCurve = col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0));
        col = mix(col, sCurve, 0.14);
        float newLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(newLum), col, 1.08);

        // Soft cinematic edge vignette (keeps center crisp, frames the desert horizon)
        vec2 d = vUv - 0.5;
        float vig = 1.0 - dot(d, d) * 0.44;
        col *= clamp(vig, 0.78, 1.0);
      }

      gl_FragColor = vec4(max(col, 0.0), tex.a);
    }
  `,
};

/**
 * Load seamless PS3 world-space detail textures (Ground Sand/Pebbles, Canyon Rock Strata, Asphalt).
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
 * Upgrade the HD terrain material with a PS3-era World-Space Multi-Layer Detail +
 * Tri-Planar Stratified Arizona Canyon Cliff Rock Shader!
 * Preserves 100% of the authentic PS1 terrain atlas color layout while adding crisp
 * centimeter-scale pebbles, cracks, chiseled horizontal cliff strata & sunlight micro-bump.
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

          // 1) Dual-octave anti-tiling desert sand/pebble micro-detail
          vec2 uvNear = vPs3WorldPos.xz * 0.125;
          vec2 uvFar  = vPs3WorldPos.xz * 0.027 + vec2(0.37, 0.71);
          vec3 gNear = texture2D(uDetailGround, uvNear).rgb;
          vec3 gFar  = texture2D(uDetailGround, uvFar).rgb;
          vec3 gDet  = mix(gFar, gNear, 0.62 * nearFade + 0.18);

          // 2) Tri-planar stratified Arizona sandstone cliff rock on steep walls & Meteor Crater rim!
          float cliffMask = smoothstep(0.24, 0.62, 1.0 - abs(wN.y));
          vec3 triW = pow(abs(wN), vec3(4.0));
          float triSum = max(triW.x + triW.z, 0.0001);
          vec2 uvCliffX = vec2(vPs3WorldPos.z * 0.068, vPs3WorldPos.y * 0.095);
          vec2 uvCliffZ = vec2(vPs3WorldPos.x * 0.068, vPs3WorldPos.y * 0.095);
          vec3 cliffAlb = (texture2D(uDetailCliff, uvCliffX).rgb * triW.x +
                           texture2D(uDetailCliff, uvCliffZ).rgb * triW.z) / triSum;

          // Subtle macro desert earth variation so large flat plains feel organic & hand-painted
          float macroWave = sin(vPs3WorldPos.x * 0.014) * cos(vPs3WorldPos.z * 0.017) * 0.5 + 0.5;
          vec3 macroTint = mix(vec3(0.94, 0.91, 0.88), vec3(1.06, 1.02, 0.96), macroWave);

          // Normalize detail around 1.0 so original PS1 palette stays 100% faithful with clean PS3 micro-grain!
          vec3 gMod = clamp(gDet * 1.88, 0.72, 1.30);
          vec3 flatCol = diffuseColor.rgb * mix(vec3(1.0), gMod, 0.36 * nearFade + 0.14) * macroTint;

          // On steep cliffs, blend crisp triplanar Arizona sedimentary strata while keeping native color warmth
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

          // Ground micro-normal in world space (subtle tactile sand/pebble relief without crunchy black speckles!)
          vec3 gn = texture2D(uDetailGroundNrm, vPs3WorldPos.xz * 0.17).xyz * 2.0 - 1.0;
          vec3 wBumpGround = vec3(gn.x, 0.0, gn.y) * (0.17 * nearFade);

          // Cliff tri-planar rock-ledge micro-normal (crisp chiseled Arizona sandstone!)
          vec3 triW = pow(abs(wN), vec3(4.0));
          float triSum = max(triW.x + triW.z, 0.0001);
          vec3 cnX = texture2D(uDetailCliffNrm, vec2(vPs3WorldPos.z * 0.068, vPs3WorldPos.y * 0.095)).xyz * 2.0 - 1.0;
          vec3 cnZ = texture2D(uDetailCliffNrm, vec2(vPs3WorldPos.x * 0.068, vPs3WorldPos.y * 0.095)).xyz * 2.0 - 1.0;
          vec3 wBumpCliff = (vec3(0.0, cnX.y, cnX.x * sign(wN.x)) * triW.x +
                             vec3(cnZ.x * sign(wN.z), cnZ.y, 0.0) * triW.z) / triSum * (0.48 * nearFade + 0.16);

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
          // Keep desert ground warm matte and cliff ledges gently sun-kissed
          roughnessFactor = clamp(roughnessFactor - cliffMask * 0.06, 0.72, 0.97);
        }
        `
      );
  };
  mat.customProgramCacheKey = () => "v8_ps3_terrain_v1";
  mat.needsUpdate = true;
}

/**
 * Upgrade Route 40 Bezier Highways & Dirt Trails with crisp PS3 micro-asphalt
 * aggregate relief and subtle afternoon grazing sun sheen!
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
          vec3 vPert = (viewMatrix * vec4(an.x * 0.22 * nearFade, 0.0, an.y * 0.22 * nearFade, 0.0)).xyz;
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
            // Dry sun-baked Arizona desert tarmac: crisp gritty matte-satin (never glossy/wet blue!)
            float wear = sin(vRoadWorldPos.x * 0.12 + vRoadWorldPos.z * 0.11) * 0.04;
            roughnessFactor = clamp(0.84 + wear, 0.76, 0.94);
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
 * Enhanced PS3-era Arizona Route 66 Golden-Hour Sky Dome with drifting cirrus clouds,
 * physically inspired Rayleigh/Mie horizon haze & glowing desert sun corona.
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
      uZenith: { value: new THREE.Color(isPS1 ? "#5f8dc4" : "#22589c") },
      uMidSky: { value: new THREE.Color(isPS1 ? "#b8c7d4" : "#6fa4d8") },
      uHorizon: { value: new THREE.Color(isPS1 ? "#f5d39c" : "#f7d49a") },
      uGround: { value: new THREE.Color("#7e6248") },
      uSunDir: { value: ARIZONA_SUN_DIR.clone() },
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
      uniform vec3 uZenith, uMidSky, uHorizon, uGround, uSunDir;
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

        // Native / AI-Remastered 360-deg Arizona horizon panorama
        float u = fract(atan(d.x, d.z) / 6.2831853 + 0.5) * 3.0;
        float v = clamp((h + 0.03) / 0.36, 0.0, 1.0);
        vec3 pano = texture2D(uPano, vec2(u, v)).rgb;

        vec3 skyGrad = mix(uHorizon, uMidSky, smoothstep(0.02, 0.36, h));
        skyGrad = mix(skyGrad, uZenith, smoothstep(0.28, 0.86, h));

        // Blend desert mesas & warm horizon band cleanly
        float panoMask = smoothstep(-0.04, 0.02, h) * (1.0 - smoothstep(0.20, 0.35, h));
        vec3 col = mix(skyGrad, pano * vec3(1.03, 1.0, 0.96), panoMask * 0.90);

        // Animated wispy PS3 desert cirrus clouds drifting overhead (HD mode only)
        if (uIsPS1 < 0.5 && h > 0.05) {
          vec2 cloudUv = d.xz / (h + 0.16) * 0.92 + vec2(uTime * 0.0085, uTime * 0.003);
          float c1 = fbm(cloudUv * 2.2);
          float c2 = fbm(cloudUv * 4.6 - vec2(uTime * 0.004, 0.0));
          float cloud = smoothstep(0.50, 0.82, c1 * 0.72 + c2 * 0.38) * smoothstep(0.05, 0.28, h) * (1.0 - smoothstep(0.68, 0.95, h));
          float sunSide = pow(max(dot(d, normalize(uSunDir)), 0.0), 3.0);
          vec3 cloudCol = mix(vec3(0.95, 0.91, 0.85), vec3(1.08, 0.95, 0.78), 0.45 + 0.55 * sunSide);
          col = mix(col, cloudCol, cloud * 0.48);
        }

        if (h < 0.0) {
          col = mix(uHorizon * 0.92, uGround, smoothstep(0.0, -0.22, h));
        }

        // Mie forward-scattering golden afternoon sun halo + crisp HDR solar disc
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float mie = pow(sunDot, 7.0) * (uIsPS1 > 0.5 ? 0.14 : 0.28);
        float corona = pow(sunDot, 36.0) * (uIsPS1 > 0.5 ? 0.25 : 0.55);
        float disc = pow(sunDot, 320.0) * (uIsPS1 > 0.5 ? 0.5 : 1.85);
        col += vec3(1.0, 0.86, 0.58) * mie + vec3(1.0, 0.94, 0.78) * (corona + disc);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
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

      // Wrap smoothly around car/camera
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

  return { points, update };
}

/**
 * Subtle screen-space PS3 Arizona Sun Lens Flare (honors ROUTE66.EXP's native SunLensFlare!).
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

  // Subtle horizontal anamorphic streak
  const streak = ctx.createLinearGradient(0, 128, 256, 128);
  streak.addColorStop(0.0, "rgba(255, 210, 130, 0)");
  streak.addColorStop(0.5, "rgba(255, 240, 200, 0.45)");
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
