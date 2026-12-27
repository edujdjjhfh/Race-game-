import * as THREE from 'three';
import { GLSL_NOISE_LIB } from './noise';

/**
 * Extends a MeshStandardMaterial with backlit Subsurface Scattering (SSS)
 * wrap-transmission lighting, ideal for sunlit foliage canopies and translucent curbs.
 */
export function applySubsurfaceScattering(
  material: THREE.MeshStandardMaterial,
  options: {
    sunDir: THREE.Vector3;
    sssColor: THREE.Color;
    strength: number;
    distortion?: number;
    power?: number;
  },
): void {
  const sunDir = options.sunDir.clone().normalize();
  const sssColor = options.sssColor.clone();
  const distortion = options.distortion ?? 0.35;
  const power = options.power ?? 2.6;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSssSunDir = { value: sunDir };
    shader.uniforms.uSssColor = { value: sssColor };
    shader.uniforms.uSssStrength = { value: options.strength };
    shader.uniforms.uSssDistortion = { value: distortion };
    shader.uniforms.uSssPower = { value: power };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vSssWorldPos;
         varying vec3 vSssWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 sssWp = vec4( transformed, 1.0 );
         #ifdef USE_INSTANCING
           sssWp = instanceMatrix * sssWp;
         #endif
         sssWp = modelMatrix * sssWp;
         vSssWorldPos = sssWp.xyz;
         vec3 sssWn = objectNormal;
         #ifdef USE_INSTANCING
           sssWn = mat3( instanceMatrix ) * sssWn;
         #endif
         vSssWorldNormal = normalize( mat3( modelMatrix ) * sssWn );`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uSssSunDir;
         uniform vec3 uSssColor;
         uniform float uSssStrength;
         uniform float uSssDistortion;
         uniform float uSssPower;
         varying vec3 vSssWorldPos;
         varying vec3 vSssWorldNormal;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `
         // View-dependent backlit subsurface transmission + soft wrap scatter
         vec3 sssViewDir = normalize( cameraPosition - vSssWorldPos );
         vec3 sssLightVec = normalize( uSssSunDir );
         vec3 sssH = normalize( sssLightVec + vSssWorldNormal * uSssDistortion );
         float sssBack = pow( clamp( dot( sssViewDir, -sssH ), 0.0, 1.0 ), uSssPower );
         float sssWrap = max( 0.0, ( dot( vSssWorldNormal, sssLightVec ) + 0.45 ) / 1.45 );
         outgoingLight += uSssColor * diffuseColor.rgb * ( sssBack * uSssStrength + sssWrap * uSssStrength * 0.22 );
         #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `sss_${options.strength.toFixed(2)}_${power.toFixed(1)}`;
}

/**
 * Extends a MeshStandardMaterial with height-layered exponential volumetric mist
 * so low valleys and lakeside basins gather luminous atmospheric fog while ridges stay crisp.
 */
export function applyVolumetricHeightFog(
  material: THREE.MeshStandardMaterial,
  options: {
    fogColor: THREE.Color;
    sunDir: THREE.Vector3;
    sunGlowColor: THREE.Color;
    density: number;
    heightFalloff: number;
    baseHeight: number;
  },
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uVfColor = { value: options.fogColor.clone() };
    shader.uniforms.uVfSunDir = { value: options.sunDir.clone().normalize() };
    shader.uniforms.uVfSunGlow = { value: options.sunGlowColor.clone() };
    shader.uniforms.uVfDensity = { value: options.density };
    shader.uniforms.uVfFalloff = { value: options.heightFalloff };
    shader.uniforms.uVfBaseH = { value: options.baseHeight };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vVfWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 vfWp = vec4( transformed, 1.0 );
         #ifdef USE_INSTANCING
           vfWp = instanceMatrix * vfWp;
         #endif
         vfWp = modelMatrix * vfWp;
         vVfWorldPos = vfWp.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uVfColor;
         uniform vec3 uVfSunDir;
         uniform vec3 uVfSunGlow;
         uniform float uVfDensity;
         uniform float uVfFalloff;
         uniform float uVfBaseH;
         varying vec3 vVfWorldPos;`,
      )
      .replace(
        '#include <fog_fragment>',
        `
         // Height-stratified volumetric scattering fog with Mie sun phase glow
         vec3 vfRay = vVfWorldPos - cameraPosition;
         float vfDist = length( vfRay );
         vec3 vfDir = vfRay / max( vfDist, 0.0001 );
         float vfHeight = max( 0.0, vVfWorldPos.y - uVfBaseH );
         float vfLayer = exp( -vfHeight * uVfFalloff );
         float vfAmount = 1.0 - exp( -vfDist * uVfDensity * ( 0.55 + 1.45 * vfLayer ) );
         vfAmount = clamp( vfAmount, 0.0, 0.88 );
         float vfSunPhase = pow( max( dot( vfDir, uVfSunDir ), 0.0 ), 5.0 );
         vec3 vfScatterCol = mix( uVfColor, uVfSunGlow, vfSunPhase * 0.62 );
         gl_FragColor.rgb = mix( gl_FragColor.rgb, vfScatterCol, vfAmount );
         #include <fog_fragment>`,
      );
  };
  material.customProgramCacheKey = () =>
    `volfog_${options.density.toFixed(4)}_${options.baseHeight.toFixed(1)}`;
}

/**
 * Overlaps a high-resolution photographic detail map at an independent world-space
 * scale over a base PBR material while applying volumetric height fog.
 */
export function applyOverlappingDetailFog(
  material: THREE.MeshStandardMaterial,
  options: {
    detailMap: THREE.Texture;
    detailScale: number;
    detailStrength: number;
    fogColor: THREE.Color;
    sunDir: THREE.Vector3;
    sunGlowColor: THREE.Color;
    density: number;
    heightFalloff: number;
    baseHeight: number;
    mirrorUniforms?: {
      uMirrorMap: { value: THREE.Texture | null };
      uMirrorMatrix: { value: THREE.Matrix4 };
      uMirrorStrength: { value: number };
      uTime?: { value: number };
      uWetness?: { value: number };
    };
  },
): void {
  const mirrorUniforms = options.mirrorUniforms;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetMap = { value: options.detailMap };
    shader.uniforms.uDetScale = { value: options.detailScale };
    shader.uniforms.uDetStrength = { value: options.detailStrength };
    shader.uniforms.uVfColor = { value: options.fogColor.clone() };
    shader.uniforms.uVfSunDir = { value: options.sunDir.clone().normalize() };
    shader.uniforms.uVfSunGlow = { value: options.sunGlowColor.clone() };
    shader.uniforms.uVfDensity = { value: options.density };
    shader.uniforms.uVfFalloff = { value: options.heightFalloff };
    shader.uniforms.uVfBaseH = { value: options.baseHeight };

    if (mirrorUniforms) {
      shader.uniforms.uMirrorMap = mirrorUniforms.uMirrorMap;
      shader.uniforms.uMirrorMatrix = mirrorUniforms.uMirrorMatrix;
      shader.uniforms.uMirrorStrength = mirrorUniforms.uMirrorStrength;
      shader.uniforms.uRoadTime = mirrorUniforms.uTime ?? { value: 0 };
      shader.uniforms.uRoadWetness = mirrorUniforms.uWetness ?? { value: 0 };
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vVfWorldPos;
         ${mirrorUniforms ? 'uniform mat4 uMirrorMatrix;\n         varying vec4 vMirrorClip;' : ''}`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 vfWp = vec4( transformed, 1.0 );
         #ifdef USE_INSTANCING
           vfWp = instanceMatrix * vfWp;
         #endif
         vfWp = modelMatrix * vfWp;
         vVfWorldPos = vfWp.xyz;
         ${mirrorUniforms ? 'vMirrorClip = uMirrorMatrix * vfWp;' : ''}`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uDetMap;
         uniform float uDetScale;
         uniform float uDetStrength;
         uniform vec3 uVfColor;
         uniform vec3 uVfSunDir;
         uniform vec3 uVfSunGlow;
         uniform float uVfDensity;
         uniform float uVfFalloff;
         uniform float uVfBaseH;
         varying vec3 vVfWorldPos;
         ${
           mirrorUniforms
             ? `uniform sampler2D uMirrorMap;
         uniform float uMirrorStrength;
         uniform float uRoadTime;
         uniform float uRoadWetness;
         varying vec4 vMirrorClip;
         float roadHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
         }
         float roadNoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), f.x),
             mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), f.x),
             f.y
           );
         }`
             : ''
         }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         // Overlap rotated dual-scale photographic map texture to eliminate tiling repeats
         vec2 detUvA = vVfWorldPos.xz * uDetScale;
         vec2 detUvB = mat2(0.8, -0.6, 0.6, 0.8) * (vVfWorldPos.xz * uDetScale * 0.37);
         vec3 detA = texture2D(uDetMap, detUvA).rgb;
         vec3 detB = texture2D(uDetMap, detUvB).rgb;
         vec3 detOverlap = mix(detA, detB, 0.42);
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (detOverlap * 1.95), uDetStrength);`,
      )
      .replace(
        '#include <fog_fragment>',
        `
         ${
           mirrorUniforms
             ? `if (uMirrorStrength > 0.001 && vMirrorClip.w > 0.05) {
           vec2 mUv = (vMirrorClip.xy / vMirrorClip.w) * 0.5 + 0.5;
           if (mUv.x > 0.002 && mUv.x < 0.998 && mUv.y > 0.002 && mUv.y < 0.998) {
             // Subtle micro-aggregate ripple + broad glossy/damp tarmac sheen patches + raindrop puddle rings
             float patchN = roadNoise(vVfWorldPos.xz * 0.055) * 0.65 + roadNoise(vVfWorldPos.xz * 0.14) * 0.35;
             float wetMask = smoothstep(0.26, 0.76, patchN);
             float puddleMask = smoothstep(0.56, 0.80, patchN) * uRoadWetness;
             float grainN = (roadNoise(vVfWorldPos.xz * 2.3) - 0.5) * 0.0038 * (1.0 - wetMask * 0.55);
             // Animated concentric raindrop ripples across wet puddles
             vec2 pCell = floor(vVfWorldPos.xz * 0.85);
             vec2 pLocal = fract(vVfWorldPos.xz * 0.85) - 0.5;
             float pSeed = roadHash(pCell);
             float pAge = fract(uRoadTime * 0.85 + pSeed);
             float pDist = length(pLocal);
             float rippleRing = sin((pDist - pAge * 0.45) * 52.0) * exp(-pDist * 7.5) * (1.0 - pAge) * smoothstep(0.0, 0.06, pAge);
             vec2 rippleOff = normalize(pLocal + vec2(0.0001)) * rippleRing * 0.011 * puddleMask;
             vec2 mUvD = clamp(mUv + vec2(grainN, grainN * 0.7) + rippleOff, 0.002, 0.998);
             // Crisp center sample + subtle soft tarmac blur taps
             vec3 reflC = texture2D(uMirrorMap, mUvD).rgb * 0.56
               + texture2D(uMirrorMap, clamp(mUvD + vec2(0.0018, 0.0), 0.002, 0.998)).rgb * 0.14
               + texture2D(uMirrorMap, clamp(mUvD - vec2(0.0018, 0.0), 0.002, 0.998)).rgb * 0.14
               + texture2D(uMirrorMap, clamp(mUvD + vec2(0.0, 0.0032), 0.002, 0.998)).rgb * 0.08
               + texture2D(uMirrorMap, clamp(mUvD - vec2(0.0, 0.0032), 0.002, 0.998)).rgb * 0.08;
             // Real wet asphalt darkens & saturates where water fills surface pores
             float darkenFactor = 1.0 - (wetMask * 0.18 + puddleMask * 0.22) * (0.35 + uRoadWetness * 0.65);
             gl_FragColor.rgb *= darkenFactor;
             vec3 vDir = normalize(cameraPosition - vVfWorldPos);
             float ndv = clamp(abs(vDir.y), 0.0, 1.0);
             float fresnel = 0.08 + 0.92 * pow(1.0 - ndv, 3.0);
             float distFade = 1.0 - smoothstep(65.0, 210.0, length(cameraPosition - vVfWorldPos));
             float edgeFade = smoothstep(0.002, 0.06, min(min(mUv.x, 1.0 - mUv.x), min(mUv.y, 1.0 - mUv.y)));
             float reflAmt = uMirrorStrength * (0.34 + 0.66 * wetMask + puddleMask * 0.22) * (0.28 + 0.72 * fresnel) * distFade * edgeFade;
             reflAmt = clamp(reflAmt, 0.0, 0.74);
             gl_FragColor.rgb = mix(gl_FragColor.rgb, reflC * 1.12, reflAmt);
           }
         }`
             : ''
         }
         vec3 vfRay = vVfWorldPos - cameraPosition;
         float vfDist = length( vfRay );
         vec3 vfDir = vfRay / max( vfDist, 0.0001 );
         float vfHeight = max( 0.0, vVfWorldPos.y - uVfBaseH );
         float vfLayer = exp( -vfHeight * uVfFalloff );
         float vfAmount = 1.0 - exp( -vfDist * uVfDensity * ( 0.55 + 1.45 * vfLayer ) );
         vfAmount = clamp( vfAmount, 0.0, 0.88 );
         float vfSunPhase = pow( max( dot( vfDir, uVfSunDir ), 0.0 ), 5.0 );
         vec3 vfScatterCol = mix( uVfColor, uVfSunGlow, vfSunPhase * 0.62 );
         gl_FragColor.rgb = mix( gl_FragColor.rgb, vfScatterCol, vfAmount );
         #include <fog_fragment>`,
      );
  };
  material.customProgramCacheKey = () =>
    `detfog_${options.detailScale.toFixed(3)}_${options.density.toFixed(4)}_${options.baseHeight.toFixed(1)}_${mirrorUniforms ? 'mirror' : 'nomirror'}`;
}

/**
 * Multi-layer elevation & slope splatted terrain shader overlapping photographic
 * meadow, stratified cliff rock, and alpine snow peaks with height volumetric fog.
 */
export function applyLayeredTerrainFog(
  material: THREE.MeshStandardMaterial,
  options: {
    meadowMap: THREE.Texture;
    rockMap: THREE.Texture;
    snowColor: THREE.Color;
    fogColor: THREE.Color;
    sunDir: THREE.Vector3;
    sunGlowColor: THREE.Color;
    density: number;
    heightFalloff: number;
    baseHeight: number;
    rockStartH: number;
    snowStartH: number;
  },
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMeadowMap = { value: options.meadowMap };
    shader.uniforms.uRockMap = { value: options.rockMap };
    shader.uniforms.uSnowCol = { value: options.snowColor.clone() };
    shader.uniforms.uRockStartH = { value: options.rockStartH };
    shader.uniforms.uSnowStartH = { value: options.snowStartH };
    shader.uniforms.uVfColor = { value: options.fogColor.clone() };
    shader.uniforms.uVfSunDir = { value: options.sunDir.clone().normalize() };
    shader.uniforms.uVfSunGlow = { value: options.sunGlowColor.clone() };
    shader.uniforms.uVfDensity = { value: options.density };
    shader.uniforms.uVfFalloff = { value: options.heightFalloff };
    shader.uniforms.uVfBaseH = { value: options.baseHeight };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vVfWorldPos;
         varying vec3 vTerWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 vfWp = modelMatrix * vec4( transformed, 1.0 );
         vVfWorldPos = vfWp.xyz;
         vTerWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         ${GLSL_NOISE_LIB}
         uniform sampler2D uMeadowMap;
         uniform sampler2D uRockMap;
         uniform vec3 uSnowCol;
         uniform float uRockStartH;
         uniform float uSnowStartH;
         uniform vec3 uVfColor;
         uniform vec3 uVfSunDir;
         uniform vec3 uVfSunGlow;
         uniform float uVfDensity;
         uniform float uVfFalloff;
         uniform float uVfBaseH;
         varying vec3 vVfWorldPos;
         varying vec3 vTerWorldNormal;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         // Dual-scale overlapping meadow photo texture (eliminates uniform tile grid)
         vec2 mUvA = vVfWorldPos.xz * 0.036;
         vec2 mUvB = mat2(0.82, -0.57, 0.57, 0.82) * (vVfWorldPos.xz * 0.011);
         vec3 meadow = mix(
           texture2D(uMeadowMap, mUvA).rgb,
           texture2D(uMeadowMap, mUvB).rgb,
           0.46
         );
         // Subtle organic macro color breakup
         float macroVar = apexFbm(vVfWorldPos.xz * 0.009);
         meadow *= mix(0.82, 1.18, macroVar);

         // Triplanar-style photographic stratified rock cliff sampling
         vec3 triW = pow(abs(vTerWorldNormal), vec3(4.0));
         triW /= max(dot(triW, vec3(1.0)), 0.0001);
         vec3 rockX = texture2D(uRockMap, vVfWorldPos.zy * 0.022).rgb;
         vec3 rockY = texture2D(uRockMap, vVfWorldPos.xz * 0.024).rgb;
         vec3 rockZ = texture2D(uRockMap, vVfWorldPos.xy * 0.022).rgb;
         vec3 rock = rockX * triW.x + rockY * triW.y + rockZ * triW.z;
         // Overlap second broader rock strata scale for geological depth
         vec3 rockMacro = texture2D(uRockMap, vec2(vVfWorldPos.x + vVfWorldPos.z, vVfWorldPos.y * 2.2) * 0.0075).rgb;
         rock = mix(rock, rock * (rockMacro * 1.65), 0.36);

         // Slope & elevation weights
         float slope = 1.0 - clamp(vTerWorldNormal.y, 0.0, 1.0);
         float rockMask = smoothstep(0.11, 0.31, slope) + smoothstep(uRockStartH, uRockStartH + 26.0, vVfWorldPos.y) * 0.85;
         rockMask = clamp(rockMask, 0.0, 1.0);

         // Subtle dry sandy beach shoreline ring near water level
         float shoreMask = 1.0 - smoothstep(-1.6, 1.4, vVfWorldPos.y);
         vec3 shoreCol = vec3(0.56, 0.49, 0.36) * (0.75 + 0.45 * meadow.r);

         // High alpine snow / sunlit pale limestone peaks
         float snowNoise = (macroVar - 0.5) * 14.0;
         float snowMask = smoothstep(uSnowStartH + snowNoise, uSnowStartH + 22.0 + snowNoise, vVfWorldPos.y)
           * smoothstep(0.52, 0.24, slope);

         // Blend procedural AO-rich base map slightly into meadow, then rock & snow layers
         vec3 blended = mix(meadow, diffuseColor.rgb * 1.15, 0.22);
         blended = mix(blended, shoreCol, shoreMask * 0.72);
         blended = mix(blended, rock, rockMask);
         blended = mix(blended, uSnowCol * (0.86 + 0.2 * rock.r), snowMask * 0.88);
         diffuseColor.rgb = blended;`,
      )
      .replace(
        '#include <fog_fragment>',
        `
         // Layered aerial perspective & valley height volumetric fog
         vec3 vfRay = vVfWorldPos - cameraPosition;
         float vfDist = length( vfRay );
         vec3 vfDir = vfRay / max( vfDist, 0.0001 );
         float vfHeight = max( 0.0, vVfWorldPos.y - uVfBaseH );
         float vfLayer = exp( -vfHeight * uVfFalloff );
         float vfAmount = 1.0 - exp( -vfDist * uVfDensity * ( 0.6 + 1.55 * vfLayer ) );
         vfAmount = clamp( vfAmount, 0.0, 0.90 );
         float vfSunPhase = pow( max( dot( vfDir, uVfSunDir ), 0.0 ), 4.5 );
         vec3 vfScatterCol = mix( uVfColor, uVfSunGlow, vfSunPhase * 0.58 );
         gl_FragColor.rgb = mix( gl_FragColor.rgb, vfScatterCol, vfAmount );
         #include <fog_fragment>`,
      );
  };
  material.customProgramCacheKey = () =>
    `terrain_layered_${options.rockStartH.toFixed(0)}_${options.snowStartH.toFixed(0)}_${options.density.toFixed(4)}`;
}

export interface VolumetricShaftRig {
  group: THREE.Group;
  update: (time: number) => void;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Builds drifting additive volumetric sunbeam shafts angled from the sun direction
 * across the circuit basin using animated procedural fBM noise.
 */
export function createVolumetricLightShafts(options: {
  sunDir: THREE.Vector3;
  color: number;
  twilight: boolean;
  center: THREE.Vector3;
}): VolumetricShaftRig {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const timeUniform = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: timeUniform,
      uColor: { value: new THREE.Color(options.color) },
      uOpacity: { value: options.twilight ? 0.085 : 0.075 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDirW = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL_NOISE_LIB}
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        // Soft edge fade horizontally and vertically
        float edgeX = sin(vUv.x * 3.14159);
        edgeX = pow(max(edgeX, 0.0), 1.8);
        float edgeY = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        // Drifting volumetric dust streaks via fBM
        float mist = apexFbm(vec2(vUv.x * 3.6 + uTime * 0.035, vUv.y * 2.2 - uTime * 0.02));
        float streaks = 0.55 + 0.45 * sin(vUv.x * 18.0 + mist * 3.2);
        // Fade gracefully when viewed edge-on
        float facing = pow(abs(dot(vNormalW, vViewDirW)), 0.75);
        float alpha = edgeX * edgeY * mist * streaks * facing * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const geo = new THREE.PlaneGeometry(52, 130);
  disposables.push(geo, mat);

  const shaftOffsets: Array<[number, number, number]> = [
    [-70, 38, -22],
    [-12, 42, 8],
    [48, 40, -18],
    [95, 38, 28],
    [-40, 44, 52],
  ];

  // Align Y axis along sun direction so beams slant realistically across the track
  const up = new THREE.Vector3(0, 1, 0);
  const sunNorm = options.sunDir.clone().normalize();
  const alignQuat = new THREE.Quaternion().setFromUnitVectors(up, sunNorm);

  shaftOffsets.forEach(([ox, oy, oz], idx) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(options.center.x + ox, oy, options.center.z + oz);
    mesh.quaternion.copy(alignQuat);
    mesh.rotateY(idx * 0.55);
    mesh.renderOrder = 4;
    group.add(mesh);
  });

  return {
    group,
    update: (time: number) => {
      timeUniform.value = time;
    },
    disposables,
  };
}

/**
 * Velocity-driven radial screen-space motion blur ShaderPass.
 * Keeps the central vanishing point crisp while streaking peripheral track edges
 * dynamically with speed and nitro boost.
 */
export const MotionBlurShader = {
  name: 'ApexRadialMotionBlurShader',
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.54) },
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
    uniform float uStrength;
    uniform vec2 uCenter;
    varying vec2 vUv;
    void main() {
      if (uStrength <= 0.0005) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      vec2 dir = vUv - uCenter;
      float dist = length(dir);
      // Preserve crisp center focus around the car & upcoming apex
      float radialMask = smoothstep(0.18, 0.72, dist);
      vec2 stepVec = dir * uStrength * radialMask * 0.12;
      vec3 acc = vec3(0.0);
      acc += texture2D(tDiffuse, vUv).rgb * 0.24;
      acc += texture2D(tDiffuse, clamp(vUv - stepVec * 0.35, 0.0, 1.0)).rgb * 0.20;
      acc += texture2D(tDiffuse, clamp(vUv - stepVec * 0.70, 0.0, 1.0)).rgb * 0.16;
      acc += texture2D(tDiffuse, clamp(vUv - stepVec * 1.05, 0.0, 1.0)).rgb * 0.12;
      acc += texture2D(tDiffuse, clamp(vUv + stepVec * 0.35, 0.0, 1.0)).rgb * 0.12;
      acc += texture2D(tDiffuse, clamp(vUv + stepVec * 0.70, 0.0, 1.0)).rgb * 0.09;
      acc += texture2D(tDiffuse, clamp(vUv + stepVec * 1.05, 0.0, 1.0)).rgb * 0.07;
      gl_FragColor = vec4(acc, 1.0);
    }
  `,
};

/**
 * DLSS-style Contrast-Adaptive Sharpening (CAS) post-process pass.
 * Enhances fine micro-detail on hypercar bodywork, carbon weave, asphalt grain,
 * brake rotors, and botanical tree needles without introducing ringing halos.
 */
export const CrispSharpenShader = {
  name: 'ApexCrispSharpenShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uSharpness: { value: 0.48 },
    uWetTint: { value: 0.0 },
    uCAStrength: { value: 0.0012 },
    uVignette: { value: 0.24 },
    uWarmth: { value: 0.6 },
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
    uniform vec2 uResolution;
    uniform float uSharpness;
    uniform float uWetTint;
    uniform float uCAStrength;
    uniform float uVignette;
    uniform float uWarmth;
    uniform float uTime;
    varying vec2 vUv;

    float filmHash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      // Speed-reactive optical lens chromatic aberration (strongest toward frame corners)
      vec2 centered = vUv - 0.5;
      float edgeDist = dot(centered, centered);
      vec2 caOff = centered * uCAStrength * (0.65 + edgeDist * 3.8);

      vec3 c;
      if (uCAStrength > 0.0001) {
        c.r = texture2D(tDiffuse, clamp(vUv + caOff, 0.0, 1.0)).r;
        c.g = texture2D(tDiffuse, vUv).g;
        c.b = texture2D(tDiffuse, clamp(vUv - caOff, 0.0, 1.0)).b;
      } else {
        c = texture2D(tDiffuse, vUv).rgb;
      }

      if (uSharpness > 0.005) {
        vec2 px = 1.0 / max(uResolution, vec2(1.0));
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;

        vec3 minC = min(c, min(min(n, s), min(e, w)));
        vec3 maxC = max(c, max(max(n, s), max(e, w)));
        vec3 amp = clamp(min(minC, 1.0 - maxC) / max(maxC, vec3(0.001)), 0.0, 1.0);
        vec3 lap = (n + s + e + w) * 0.25;
        vec3 detail = (c - lap) * (0.55 + amp * 0.95) * uSharpness * 2.1;
        c = clamp(c + detail, 0.0, 1.32);
      }

      // GTA V filmic S-curve micro-contrast & subtle warm-highlight / cool-shadow split-toning
      float luma = dot(c, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = mix(vec3(0.95, 0.98, 1.07), vec3(0.94, 0.97, 1.04), uWarmth);
      vec3 hiTint = mix(vec3(1.01, 0.96, 1.04), vec3(1.06, 1.01, 0.92), uWarmth);
      vec3 grade = mix(shadowTint, hiTint, smoothstep(0.18, 0.82, luma));
      c *= mix(vec3(1.0), grade, 0.62 * (1.0 - uWetTint * 0.6));
      vec3 cc = clamp(c, 0.0, 1.0);
      vec3 scurve = cc * cc * (3.0 - 2.0 * cc);
      c = mix(c, mix(c, scurve, step(c, vec3(1.0))), 0.16);

      // Subtle cool overcast storm contrast grade when rain weather is active
      if (uWetTint > 0.001) {
        c = mix(c, mix(vec3(luma), c, 0.90) * vec3(0.90, 0.95, 1.05), uWetTint * 0.68);
      }

      // Optical lens vignette + ultra-fine anti-banding film grain
      float vig = 1.0 - smoothstep(0.32, 0.92, edgeDist * 1.65) * uVignette;
      c *= vig;
      float grain = (filmHash(vUv * uResolution + fract(uTime) * 19.7) - 0.5) * 0.011;
      c = max(c + grain, 0.0);

      gl_FragColor = vec4(c, 1.0);
    }
  `,
};

