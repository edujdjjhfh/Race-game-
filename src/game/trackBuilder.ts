import * as THREE from 'three';
import { createRiggedCharacter, type RiggedCharacterHandle } from './characterRig';
import type { MocapClipName } from './mocap';
import { buildModularPaddockFacade } from './modularFacade';
import { GLSL_NOISE_LIB, worldFbm2D, worldRidgedFbm, hash2 } from './noise';
import {
  applyLayeredTerrainFog,
  applyOverlappingDetailFog,
  applySubsurfaceScattering,
  createVolumetricLightShafts,
} from './shaders';
import type { MinimapPoint, TimeOfDay, WeatherMode } from './types';
import type { TrackDefinition } from './tracks';
import {
  createAsphaltPbr,
  createBarkPbr,
  createChevronBannerTexture,
  createCurbPbr,
  createFoliageCardTexture,
  createGrassPbr,
  createStartFinishLineTexture,
  createTireWallPbr,
} from './textures';
import { createWaterSystem } from './waterSystem';

const PHOTO_ASPHALT_URL = '/src/assets/images/asphalt_map_1798345004171.jpg';
const PHOTO_ROCK_URL = '/src/assets/images/rock_cliff_map_1798345004980.jpg';
const PHOTO_MEADOW_URL = '/src/assets/images/terrain_meadow_map_1798345004639.jpg';

function loadTileablePhotoMap(
  loader: THREE.TextureLoader,
  url: string,
  maxAnisotropy: number,
): THREE.Texture {
  const tex = loader.load(url);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a concentric 360-degree jagged mountain ridge ring for multi-layer
 * parallax horizon depth and aerial perspective.
 */
function buildMountainRidgeRing(options: {
  innerRadius: number;
  outerRadius: number;
  baseY: number;
  minPeak: number;
  maxPeak: number;
  segments: number;
  seed: number;
  rockMap: THREE.Texture;
  fogColor: THREE.Color;
  sunDir: THREE.Vector3;
  sunGlowColor: THREE.Color;
  snowColor: THREE.Color;
  hazeStrength: number;
}): { mesh: THREE.Mesh; disposables: Array<{ dispose: () => void }> } {
  const segs = options.segments;
  const ringRows = 4; // base inner -> flank -> jagged crest -> outer drop
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const angle = u * Math.PI * 2;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);

    // Sculpt realistic jagged alpine/coastal peaks with distinct saddles
    const nx = ca * 2.4 + options.seed * 0.37;
    const nz = sa * 2.4 + options.seed * 0.61;
    const r1 = worldRidgedFbm(nx, nz, 4, options.seed);
    const r2 = worldRidgedFbm(nx * 2.6 + 5.1, nz * 2.6 - 3.7, 3, options.seed + 19);
    const saddle = 0.55 + 0.45 * Math.sin(angle * 3.0 + options.seed);
    const peakH =
      options.minPeak +
      (options.maxPeak - options.minPeak) * Math.pow(r1 * 0.72 + r2 * 0.28, 1.15) * saddle;

    for (let r = 0; r < ringRows; r++) {
      let rad = options.innerRadius;
      let y = options.baseY;
      let v = 0;
      if (r === 0) {
        rad = options.innerRadius;
        y = options.baseY - 18;
        v = 0;
      } else if (r === 1) {
        rad = THREE.MathUtils.lerp(options.innerRadius, options.outerRadius, 0.34);
        y = options.baseY + peakH * (0.44 + r2 * 0.14);
        v = 0.38;
      } else if (r === 2) {
        rad = THREE.MathUtils.lerp(options.innerRadius, options.outerRadius, 0.62);
        y = options.baseY + peakH;
        v = 0.78;
      } else {
        rad = options.outerRadius;
        y = options.baseY - 22;
        v = 1.0;
      }
      positions.push(ca * rad, y, sa * rad);
      uvs.push(u * 14, v * 3);
    }

    if (i < segs) {
      for (let r = 0; r < ringRows - 1; r++) {
        const a = i * ringRows + r;
        const b = a + 1;
        const c = a + ringRows;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uRockMap: { value: options.rockMap },
      uFogColor: { value: options.fogColor.clone() },
      uSunDir: { value: options.sunDir.clone().normalize() },
      uSunGlow: { value: options.sunGlowColor.clone() },
      uSnowCol: { value: options.snowColor.clone() },
      uHaze: { value: options.hazeStrength },
      uSnowStart: { value: options.minPeak + (options.maxPeak - options.minPeak) * 0.56 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uRockMap;
      uniform vec3 uFogColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunGlow;
      uniform vec3 uSnowCol;
      uniform float uHaze;
      uniform float uSnowStart;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        // Overlap dual scales of real rock cliff photography for craggy alpine ridges
        vec3 rockA = texture2D(uRockMap, vUv).rgb;
        vec3 rockB = texture2D(uRockMap, vUv * 0.34 + vec2(0.17, 0.31)).rgb;
        vec3 baseCol = mix(rockA, rockA * (rockB * 1.75), 0.44);

        float ndl = max(dot(vWorldNorm, uSunDir), 0.0);
        float slope = 1.0 - clamp(vWorldNorm.y, 0.0, 1.0);
        float snowMask = smoothstep(uSnowStart - 16.0, uSnowStart + 26.0, vWorldPos.y)
          * smoothstep(0.68, 0.25, slope);
        baseCol = mix(baseCol, uSnowCol, snowMask * 0.82);

        // Wrap sunlight + cool alpine shadow fill
        vec3 lit = baseCol * (vec3(0.42, 0.46, 0.56) + vec3(0.95, 0.88, 0.78) * ndl);

        // Strong aerial-perspective haze increases depth separation between mountain rings
        vec3 viewDir = normalize(vWorldPos - cameraPosition);
        float sunPhase = pow(max(dot(viewDir, uSunDir), 0.0), 4.0);
        vec3 hazeCol = mix(uFogColor, uSunGlow, sunPhase * 0.55);
        float valleyFog = exp(-max(0.0, vWorldPos.y + 8.0) * 0.015);
        float hazeAmt = clamp(uHaze + valleyFog * 0.28, 0.0, 0.86);
        vec3 finalCol = mix(lit, hazeCol, hazeAmt);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, disposables: [geo, mat] };
}

export interface TrackSample {
  t: number;
  s: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
}

export interface RoadMirrorUniforms {
  uMirrorMap: { value: THREE.Texture | null };
  uMirrorMatrix: { value: THREE.Matrix4 };
  uMirrorStrength: { value: number };
  uTime: { value: number };
  uWetness: { value: number };
}

export interface RampSurfaceInfo {
  onRamp: boolean;
  surfaceY: number;
  slopeAngle: number;
  nearLip: boolean;
  launchDirX: number;
  launchDirZ: number;
}

export interface BuiltTrack {
  group: THREE.Group;
  definition: TrackDefinition;
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  minimapPoints: MinimapPoint[];
  gantryLights: THREE.MeshStandardMaterial[];
  disposables: Array<{ dispose: () => void }>;
  skyMesh: THREE.Mesh;
  roadMesh: THREE.Mesh;
  roadMirrorUniforms: RoadMirrorUniforms;
  lampLights: THREE.MeshStandardMaterial[];
  updateAtmosphere: (time: number, dt?: number) => void;
  setCharacterMood: (mood: 'idle' | 'active' | 'celebrate') => void;
  setRacingLineVisible: (visible: boolean) => void;
  setWeather: (weather: WeatherMode) => void;
  evalGroundHeightAt: (x: number, z: number, hintIndex?: number) => number;
  queryRampSurface: (x: number, z: number, hintY?: number) => RampSurfaceInfo;
  queryNearestSample: (x: number, z: number, hintIndex?: number) => {
    sample: TrackSample;
    index: number;
    lateralOffset: number;
    distSq: number;
  };
}

function buildRibbonGeometry(
  samples: TrackSample[],
  offsetLeft: number,
  offsetRight: number,
  yOffset: number,
  uvRepeatPerMeter: number,
  edgeDrop: number = 0,
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const sample = samples[i % n];
    const s =
      i === n
        ? samples[n - 1].s + samples[0].position.distanceTo(samples[n - 1].position)
        : sample.s;

    const lx = sample.position.x + sample.right.x * offsetLeft;
    const ly = sample.position.y + yOffset - (edgeDrop > 0 ? edgeDrop : 0);
    const lz = sample.position.z + sample.right.z * offsetLeft;

    const rx = sample.position.x + sample.right.x * offsetRight;
    const ry = sample.position.y + yOffset - (edgeDrop < 0 ? -edgeDrop : 0);
    const rz = sample.position.z + sample.right.z * offsetRight;

    positions.push(lx, ly, lz, rx, ry, rz);
    uvs.push(0, s * uvRepeatPerMeter, 1, s * uvRepeatPerMeter);

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWallRibbonGeometry(
  samples: TrackSample[],
  offset: number,
  yBottom: number,
  yTop: number,
  uvRepeatPerMeter: number,
  faceInward: boolean,
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const sample = samples[i % n];
    const s =
      i === n
        ? samples[n - 1].s + samples[0].position.distanceTo(samples[n - 1].position)
        : sample.s;

    const x = sample.position.x + sample.right.x * offset;
    const z = sample.position.z + sample.right.z * offset;

    positions.push(x, sample.position.y + yBottom, z, x, sample.position.y + yTop, z);
    uvs.push(s * uvRepeatPerMeter, 0, s * uvRepeatPerMeter, 1);

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (faceInward) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSkyDome(timeOfDay: TimeOfDay, sunDir: THREE.Vector3): {
  mesh: THREE.Mesh;
  timeUniform: { value: number };
  stormUniform: { value: number };
} {
  const twilight = timeOfDay === 'twilight';
  const geo = new THREE.SphereGeometry(1850, 40, 24);
  const timeUniform = { value: 0 };
  const stormUniform = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(twilight ? 0x0b1024 : 0x1e4e8c) },
      midColor: { value: new THREE.Color(twilight ? 0x2c3460 : 0x6ca2cf) },
      horizonColor: { value: new THREE.Color(twilight ? 0x9b4f5e : 0xf2c58d) },
      sunDir: { value: sunDir.clone().normalize() },
      sunColor: { value: new THREE.Color(twilight ? 0xff9a62 : 0xfff3d1) },
      cloudColor: { value: new THREE.Color(twilight ? 0xf29f88 : 0xfff7e6) },
      cloudShadow: { value: new THREE.Color(twilight ? 0x353152 : 0x7a92b5) },
      uTime: timeUniform,
      uStorm: stormUniform,
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      ${GLSL_NOISE_LIB}
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      uniform vec3 cloudColor;
      uniform vec3 cloudShadow;
      uniform float uTime;
      uniform float uStorm;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
        col = mix(col, topColor, smoothstep(0.18, 0.78, h));

        // Drifting volumetric fBM cloud strata for sky depth
        if (d.y > 0.03) {
          vec2 cloudUv = d.xz / (d.y + 0.14);
          float drift = uTime * (0.006 + uStorm * 0.012);
          float c1 = apexFbm(cloudUv * 0.9 + vec2(drift, drift * 0.4));
          float c2 = apexFbm(cloudUv * 2.1 - vec2(drift * 1.4, 0.0));
          float cloudDensity = smoothstep(mix(0.46, 0.18, uStorm), mix(0.78, 0.56, uStorm), c1 * 0.72 + c2 * 0.34);
          float horizonFade = smoothstep(0.03, 0.16, d.y) * smoothstep(0.95, mix(0.38, 0.05, uStorm), d.y);
          float sunEdge = pow(max(dot(d, sunDir), 0.0), 3.0) * (1.0 - uStorm * 0.85);
          vec3 stormLight = vec3(0.44, 0.51, 0.60);
          vec3 stormDark = vec3(0.16, 0.20, 0.27);
          vec3 cCol = mix(
            mix(cloudShadow, stormDark, uStorm),
            mix(cloudColor, stormLight, uStorm),
            smoothstep(0.32, 0.78, c2 + sunEdge * 0.45)
          );
          col = mix(col, cCol, cloudDensity * horizonFade * mix(0.68, 0.94, uStorm));
        }

        // Overcast storm sky darkening & soft desaturation
        vec3 overcastCol = mix(vec3(0.36, 0.42, 0.50), vec3(0.14, 0.18, 0.25), h);
        col = mix(col, overcastCol, uStorm * 0.72);

        float sunAmt = max(dot(d, sunDir), 0.0);
        float sunFade = 1.0 - uStorm * 0.88;
        col += sunColor * pow(sunAmt, 12.0) * 0.42 * sunFade;
        // HDR sun disc gently drives selective bloom
        col += sunColor * pow(sunAmt, 240.0) * 1.9 * sunFade;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, mat), timeUniform, stormUniform };
}

export function buildTrack(
  definition: TrackDefinition,
  timeOfDay: TimeOfDay,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): BuiltTrack {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const twilight = timeOfDay === 'twilight';

  const sunDir = new THREE.Vector3(
    twilight ? -0.6 : 0.62,
    twilight ? 0.1 : 0.28,
    -0.7,
  ).normalize();
  const fogColor = new THREE.Color(twilight ? 0x262a40 : 0xdcc5a4);
  const sunGlowColor = new THREE.Color(twilight ? 0xe07a5f : 0xffe4b5);

  const trackVecs = definition.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(trackVecs, true, 'centripetal', 0.5);
  const totalLength = curve.getLength();
  const sampleCount = 360;
  const samples: TrackSample[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const position = curve.getPointAt(t);
    const tangent3 = curve.getTangentAt(t);
    const tangent = new THREE.Vector3(tangent3.x, 0, tangent3.z).normalize();
    const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    samples.push({
      t,
      s: t * totalLength,
      position,
      tangent,
      right,
      curvature: 0,
    });
  }

  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 2 + sampleCount) % sampleCount];
    const next = samples[(i + 2) % sampleCount];
    const dt = next.tangent.clone().sub(prev.tangent);
    const ds = Math.max(0.01, (4 / sampleCount) * totalLength);
    samples[i].curvature = dt.dot(samples[i].right) / ds;
  }

  const minimapPoints: MinimapPoint[] = [];
  for (let i = 0; i < sampleCount; i += 3) {
    minimapPoints.push({ x: samples[i].position.x, z: samples[i].position.z });
  }

  // Infield scenic lagoon / alpine glacial lake parameters (sits inside the loop, visible from grid!)
  const lakeCenter =
    definition.id === 'coastal' ? new THREE.Vector2(-30, -8) : new THREE.Vector2(-12, -24);
  const lakeRx = definition.id === 'coastal' ? 76 : 62;
  const lakeRz = definition.id === 'coastal' ? 42 : 36;
  const lakeWaterY = -1.2;

  const evalLakeFactor = (vx: number, vz: number): number => {
    const dx = (vx - lakeCenter.x) / lakeRx;
    const dz = (vz - lakeCenter.y) / lakeRz;
    return Math.sqrt(dx * dx + dz * dz);
  };

  // Shared terrain height evaluator using multi-octave fBM + dramatic ridged peaks + lake basin carving
  const evalTerrainHeight = (vx: number, vz: number, minDistToRoad: number, nearestRoadY: number): number => {
    const clearRadius = definition.guardrailOffset + 4.5;
    let h = nearestRoadY - 0.35;

    if (minDistToRoad > clearRadius) {
      const blend = THREE.MathUtils.smoothstep(minDistToRoad, clearRadius, clearRadius + 38);
      // Multi-octave procedural fBM rolling hills + dramatic ridged alpine peaks
      const fbm = worldFbm2D(vx * 0.0085, vz * 0.0085, 4, definition.id === 'alpine' ? 13 : 5);
      const ridged = worldRidgedFbm(vx * 0.0062, vz * 0.0062, 5, definition.id === 'alpine' ? 29 : 17);
      const gully = worldRidgedFbm(vx * 0.015 + 4.2, vz * 0.015 - 2.1, 3, 59);
      const detail = (worldFbm2D(vx * 0.032, vz * 0.032, 2, 73) - 0.5) * 4.8;

      const roll = (fbm - 0.42) * 20 + detail;
      const edgeDist = Math.max(Math.abs(vx), Math.abs(vz));
      const ridgeStart = definition.id === 'alpine' ? 185 : 215;
      const ridgeMask = THREE.MathUtils.smoothstep(minDistToRoad, 82, 270);
      const outerMask = THREE.MathUtils.smoothstep(edgeDist, ridgeStart, 490);
      const peakShape = Math.pow(0.28 + ridged * 0.78 + gully * 0.24, 1.15);
      const mountainHeight =
        (definition.id === 'alpine' ? 102 : 66) * peakShape * ridgeMask +
        outerMask * (definition.id === 'alpine' ? 88 : 58);

      h = nearestRoadY - 0.35 + blend * (roll + mountainHeight);
    }

    // Carve scenic sandy basin strictly inside the infield lake (never cutting near road)
    const lakeRad = evalLakeFactor(vx, vz);
    if (lakeRad < 1.18 && minDistToRoad > definition.guardrailOffset + 3.2) {
      const roadSafety = THREE.MathUtils.smoothstep(
        minDistToRoad,
        definition.guardrailOffset + 3.2,
        definition.guardrailOffset + 18,
      );
      const carve = THREE.MathUtils.smoothstep(lakeRad, 1.18, 0.72);
      const targetBedY = lakeWaterY - 2.3;
      h = THREE.MathUtils.lerp(h, targetBedY, carve * roadSafety);
    }
    return h;
  };

  // Sky dome with drifting procedural fBM volumetric cloud strata
  const sky = createSkyDome(timeOfDay, sunDir);
  const skyMesh = sky.mesh;
  group.add(skyMesh);
  disposables.push(skyMesh.geometry, skyMesh.material as THREE.Material);

  // Downloaded/bundled seamless photographic PBR map textures overlapped over procedural maps
  const texLoader = new THREE.TextureLoader();
  const photoAsphaltMap = loadTileablePhotoMap(texLoader, PHOTO_ASPHALT_URL, maxAnisotropy);
  const photoRockMap = loadTileablePhotoMap(texLoader, PHOTO_ROCK_URL, maxAnisotropy);
  const photoMeadowMap = loadTileablePhotoMap(texLoader, PHOTO_MEADOW_URL, maxAnisotropy);

  // Full PBR procedural texture sets (albedo + normal + roughness + AO)
  const asphalt = createAsphaltPbr(maxAnisotropy);
  const curbPbr = createCurbPbr(maxAnisotropy);
  const grassPbr = createGrassPbr(maxAnisotropy, twilight);
  const tireWallPbr = createTireWallPbr(maxAnisotropy);
  const sfTex = createStartFinishLineTexture(maxAnisotropy);
  const chevronTex = createChevronBannerTexture(maxAnisotropy);
  disposables.push(
    photoAsphaltMap,
    photoRockMap,
    photoMeadowMap,
    asphalt.map,
    asphalt.normalMap,
    asphalt.roughnessMap,
    asphalt.aoMap,
    curbPbr.map,
    curbPbr.normalMap,
    curbPbr.roughnessMap,
    curbPbr.aoMap,
    grassPbr.map,
    grassPbr.normalMap,
    grassPbr.roughnessMap,
    grassPbr.aoMap,
    tireWallPbr.map,
    tireWallPbr.normalMap,
    tireWallPbr.aoMap,
    sfTex,
    chevronTex,
  );

  const halfRoad = definition.roadWidth * 0.5;
  const curbWidth = 1.15;

  // Road surface ribbon overlapping procedural rubber lanes + photographic tarmac + planar reflection
  const roadMirrorUniforms: RoadMirrorUniforms = {
    uMirrorMap: { value: null },
    uMirrorMatrix: { value: new THREE.Matrix4() },
    uMirrorStrength: { value: twilight ? 0.68 : 0.48 },
    uTime: { value: 0 },
    uWetness: { value: 0 },
  };
  const roadGeo = buildRibbonGeometry(samples, -halfRoad, halfRoad, 0.04, 0.055);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map,
    normalMap: asphalt.normalMap,
    normalScale: new THREE.Vector2(0.86, 0.86),
    roughnessMap: asphalt.roughnessMap,
    roughness: 0.78,
    aoMap: asphalt.aoMap,
    aoMapIntensity: 0.82,
    metalness: 0.14,
  });
  applyOverlappingDetailFog(roadMat, {
    detailMap: photoAsphaltMap,
    detailScale: 0.16,
    detailStrength: 0.5,
    fogColor,
    sunDir,
    sunGlowColor,
    density: twilight ? 0.0022 : 0.0014,
    heightFalloff: 0.075,
    baseHeight: lakeWaterY,
    mirrorUniforms: roadMirrorUniforms,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);
  disposables.push(roadGeo, roadMat);

  // Runoff shoulders
  const leftRunoffGeo = buildRibbonGeometry(
    samples,
    -definition.guardrailOffset - 0.8,
    -halfRoad - curbWidth + 0.08,
    -0.06,
    0.04,
    0.16,
  );
  const rightRunoffGeo = buildRibbonGeometry(
    samples,
    halfRoad + curbWidth - 0.08,
    definition.guardrailOffset + 0.8,
    -0.06,
    0.04,
    -0.16,
  );
  const runoffMat = new THREE.MeshStandardMaterial({
    color: twilight ? 0x3b3d3a : 0x8b836f,
    normalMap: grassPbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.96,
    metalness: 0.0,
  });
  const leftRunoff = new THREE.Mesh(leftRunoffGeo, runoffMat);
  const rightRunoff = new THREE.Mesh(rightRunoffGeo, runoffMat);
  leftRunoff.receiveShadow = true;
  rightRunoff.receiveShadow = true;
  group.add(leftRunoff, rightRunoff);
  disposables.push(leftRunoffGeo, rightRunoffGeo, runoffMat);

  // Rumble curbs with normal, roughness, AO, and subtle backlit SSS
  const leftCurbGeo = buildRibbonGeometry(samples, -halfRoad - curbWidth, -halfRoad + 0.12, 0.075, 0.22);
  const rightCurbGeo = buildRibbonGeometry(samples, halfRoad - 0.12, halfRoad + curbWidth, 0.075, 0.22);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbPbr.map,
    normalMap: curbPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: curbPbr.roughnessMap,
    roughness: 1.0,
    aoMap: curbPbr.aoMap,
    aoMapIntensity: 0.85,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  applySubsurfaceScattering(curbMat, {
    sunDir,
    sssColor: new THREE.Color(twilight ? 0xff7b54 : 0xffe8c2),
    strength: 0.18,
    power: 3.0,
  });
  const leftCurb = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurb = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  group.add(leftCurb, rightCurb);
  disposables.push(leftCurbGeo, rightCurbGeo, curbMat);

  // Guardrails / tire walls with normal + AO
  const barrierMat = new THREE.MeshStandardMaterial({
    map: tireWallPbr.map,
    normalMap: tireWallPbr.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    aoMap: tireWallPbr.aoMap,
    aoMapIntensity: 0.9,
    roughness: 0.78,
    metalness: 0.12,
  });
  const leftWallGeo = buildWallRibbonGeometry(
    samples,
    -definition.guardrailOffset,
    -0.25,
    1.15,
    0.1,
    false,
  );
  const rightWallGeo = buildWallRibbonGeometry(
    samples,
    definition.guardrailOffset,
    -0.25,
    1.15,
    0.1,
    true,
  );
  const leftWall = new THREE.Mesh(leftWallGeo, barrierMat);
  const rightWall = new THREE.Mesh(rightWallGeo, barrierMat);
  leftWall.castShadow = !isSoftwareGl;
  rightWall.castShadow = !isSoftwareGl;
  leftWall.receiveShadow = true;
  rightWall.receiveShadow = true;
  group.add(leftWall, rightWall);
  disposables.push(leftWallGeo, rightWallGeo, barrierMat);

  // Metallic rail cap
  const railCapMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.85,
    roughness: 0.3,
  });
  const leftCapGeo = buildRibbonGeometry(
    samples,
    -definition.guardrailOffset - 0.45,
    -definition.guardrailOffset + 0.05,
    1.16,
    0.1,
  );
  const rightCapGeo = buildRibbonGeometry(
    samples,
    definition.guardrailOffset - 0.05,
    definition.guardrailOffset + 0.45,
    1.16,
    0.1,
  );
  group.add(new THREE.Mesh(leftCapGeo, railCapMat), new THREE.Mesh(rightCapGeo, railCapMat));
  disposables.push(leftCapGeo, rightCapGeo, railCapMat);

  // Checkered start / finish strip
  const sfSample = samples[0];
  const sfAngle = Math.atan2(sfSample.tangent.x, sfSample.tangent.z);
  const sfGeo = new THREE.PlaneGeometry(definition.roadWidth - 0.8, 3.6);
  sfGeo.rotateX(-Math.PI / 2);
  const sfMat = new THREE.MeshStandardMaterial({
    map: sfTex,
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const sfMesh = new THREE.Mesh(sfGeo, sfMat);
  sfMesh.position.set(sfSample.position.x, sfSample.position.y + 0.065, sfSample.position.z);
  sfMesh.rotation.y = sfAngle;
  sfMesh.receiveShadow = true;
  group.add(sfMesh);
  disposables.push(sfGeo, sfMat);

  // Starting grid white boxes
  const gridBoxMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const gridBarGeo = new THREE.BoxGeometry(2.6, 0.03, 0.2);
  disposables.push(gridBoxMat, gridBarGeo);
  for (let i = 0; i < 4; i++) {
    const idx = (sampleCount - 3 - i * 2 + sampleCount) % sampleCount;
    const gs = samples[idx];
    const side = i % 2 === 0 ? -3.1 : 3.1;
    const bar = new THREE.Mesh(gridBarGeo, gridBoxMat);
    bar.position.set(
      gs.position.x + gs.right.x * side + gs.tangent.x * 2.2,
      gs.position.y + 0.06,
      gs.position.z + gs.right.z * side + gs.tangent.z * 2.2,
    );
    bar.rotation.y = Math.atan2(gs.tangent.x, gs.tangent.z);
    group.add(bar);
  }

  // Overhead Start / Finish Gantry with HDR emissive countdown lights
  const gantryGroup = new THREE.Group();
  const steelDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.75,
    roughness: 0.32,
  });
  const trussAccentMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    metalness: 0.3,
    roughness: 0.42,
  });
  const gantrySpan = definition.roadWidth + 7.4;
  const pillarGeo = new THREE.BoxGeometry(1.1, 10.4, 1.4);
  const leftPillar = new THREE.Mesh(pillarGeo, steelDarkMat);
  leftPillar.position.set(-gantrySpan * 0.5, 5.2, 0);
  leftPillar.castShadow = !isSoftwareGl;
  const rightPillar = new THREE.Mesh(pillarGeo, steelDarkMat);
  rightPillar.position.set(gantrySpan * 0.5, 5.2, 0);
  rightPillar.castShadow = !isSoftwareGl;

  const beamGeo = new THREE.BoxGeometry(gantrySpan + 1.4, 1.8, 1.7);
  const mainBeam = new THREE.Mesh(beamGeo, steelDarkMat);
  mainBeam.position.set(0, 9.6, 0);
  mainBeam.castShadow = !isSoftwareGl;

  const bannerStripGeo = new THREE.BoxGeometry(gantrySpan - 1.2, 0.32, 1.82);
  const bannerStrip = new THREE.Mesh(bannerStripGeo, trussAccentMat);
  bannerStrip.position.set(0, 10.35, 0);

  const podGeo = new THREE.BoxGeometry(8.4, 1.35, 1.0);
  const lightPod = new THREE.Mesh(podGeo, steelDarkMat);
  lightPod.position.set(0, 8.2, -0.75);
  gantryGroup.add(leftPillar, rightPillar, mainBeam, bannerStrip, lightPod);

  const gantryLights: THREE.MeshStandardMaterial[] = [];
  const lensGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.25, 18);
  lensGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const lMat = new THREE.MeshStandardMaterial({
      color: 0x22262f,
      emissive: 0x111111,
      emissiveIntensity: 0.2,
      roughness: 0.25,
      metalness: 0.1,
      toneMapped: false,
    });
    const lens = new THREE.Mesh(lensGeo, lMat);
    lens.position.set(-2.7 + i * 1.8, 8.2, -1.22);
    gantryGroup.add(lens);
    gantryLights.push(lMat);
    disposables.push(lMat);
  }
  disposables.push(steelDarkMat, trussAccentMat, pillarGeo, beamGeo, bannerStripGeo, podGeo, lensGeo);

  gantryGroup.position.copy(sfSample.position);
  gantryGroup.rotation.y = sfAngle;
  group.add(gantryGroup);

  // --- Modular Architectural Paddock & Pit-Lane Facade alongside Start/Finish Straight ---
  const facadeSample = samples[Math.floor(sampleCount * 0.992) % sampleCount];
  const facade = buildModularPaddockFacade({
    bayCount: 8,
    bayWidth: 7.4,
    twilight,
    isSoftwareGl,
    accentColor: definition.id === 'coastal' ? 0xdc2626 : 0x0284c7,
  });
  const facadeSide = -1; // Outside (-Z) straightaway opposite the infield lake
  const facadeDist = definition.guardrailOffset + 8.6;
  facade.group.position.set(
    facadeSample.position.x + facadeSample.right.x * facadeSide * facadeDist,
    facadeSample.position.y - 0.12,
    facadeSample.position.z + facadeSample.right.z * facadeSide * facadeDist,
  );
  const facadeLook = facadeSample.position.clone();
  facadeLook.y = facade.group.position.y;
  facade.group.lookAt(facadeLook);
  group.add(facade.group);
  disposables.push(...facade.disposables);

  // --- Rigged SkinnedMesh Characters with 30fps Motion Capture Animations ---
  const characters: Array<{ handle: RiggedCharacterHandle; role: 'marshal' | 'pit_crew' | 'spectator' }> = [];

  // Raised starter marshal platform beside the gantry overlooking the grid
  const platGeo = new THREE.BoxGeometry(2.6, 0.36, 2.4);
  const platPostGeo = new THREE.CylinderGeometry(0.12, 0.15, 1.5, 8);
  const platMesh = new THREE.Mesh(platGeo, steelDarkMat);
  const platX =
    sfSample.position.x + sfSample.right.x * -(halfRoad + 2.8) + sfSample.tangent.x * 1.4;
  const platZ =
    sfSample.position.z + sfSample.right.z * -(halfRoad + 2.8) + sfSample.tangent.z * 1.4;
  platMesh.position.set(platX, sfSample.position.y + 1.48, platZ);
  platMesh.rotation.y = sfAngle;
  platMesh.castShadow = !isSoftwareGl;
  platMesh.receiveShadow = true;
  const platPost = new THREE.Mesh(platPostGeo, steelDarkMat);
  platPost.position.set(platX, sfSample.position.y + 0.72, platZ);
  group.add(platMesh, platPost);
  disposables.push(platGeo, platPostGeo);

  const marshal = createRiggedCharacter({
    suitColor: 0xf8fafc,
    accentColor: 0xf97316,
    helmetColor: 0xef4444,
    role: 'marshal',
    initialClip: 'flag_wave',
    isSoftwareGl,
    scale: 1.08,
  });
  marshal.root.position.set(platX, sfSample.position.y + 1.66, platZ);
  // Face oncoming cars waiting on the grid
  marshal.root.rotation.y = Math.atan2(-sfSample.tangent.x, -sfSample.tangent.z);
  group.add(marshal.root);
  characters.push({ handle: marshal, role: 'marshal' });
  disposables.push(...marshal.disposables);

  // 3 Pit Crew / Race Engineers positioned along the apron in front of the modular facade
  const crewDefs: Array<{ idxOffset: number; suit: number; accent: number; helmet: number }> = [
    { idxOffset: -2, suit: 0x1e293b, accent: 0x65a30d, helmet: 0xfacc15 },
    { idxOffset: -7, suit: 0xb91c1c, accent: 0xf8fafc, helmet: 0xfef08a },
    { idxOffset: -12, suit: 0x0f172a, accent: 0xea580c, helmet: 0x38bdf8 },
  ];
  for (const cd of crewDefs) {
    const cs = samples[(sampleCount + cd.idxOffset) % sampleCount];
    const cx = cs.position.x + cs.right.x * -(definition.guardrailOffset + 1.85);
    const cz = cs.position.z + cs.right.z * -(definition.guardrailOffset + 1.85);
    const crew = createRiggedCharacter({
      suitColor: cd.suit,
      accentColor: cd.accent,
      helmetColor: cd.helmet,
      role: 'pit_crew',
      initialClip: 'pit_signal',
      isSoftwareGl,
      scale: 1.02,
    });
    crew.root.position.set(cx, cs.position.y - 0.05, cz);
    crew.root.lookAt(cs.position.x, cs.position.y - 0.05, cs.position.z);
    group.add(crew.root);
    characters.push({ handle: crew, role: 'pit_crew' });
    disposables.push(...crew.disposables);
  }

  // High-resolution terrain overlapping meadow, triplanar rock cliffs, shore sand & alpine snow
  const terrainSize = 1040;
  const terrainSegs = 128;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vz = tPos.getZ(i);

    let minDistSq = Infinity;
    let nearestY = 0;
    for (let s = 0; s < sampleCount; s += 3) {
      const sp = samples[s].position;
      const dx = vx - sp.x;
      const dz = vz - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDistSq) {
        minDistSq = d2;
        nearestY = sp.y;
      }
    }
    tPos.setY(i, evalTerrainHeight(vx, vz, Math.sqrt(minDistSq), nearestY));
  }
  terrainGeo.setAttribute('uv1', terrainGeo.attributes.uv);
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: grassPbr.map,
    normalMap: grassPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: grassPbr.roughnessMap,
    roughness: 1.0,
    aoMap: grassPbr.aoMap,
    aoMapIntensity: 0.85,
    metalness: 0.0,
  });
  applyLayeredTerrainFog(terrainMat, {
    meadowMap: photoMeadowMap,
    rockMap: photoRockMap,
    snowColor: new THREE.Color(twilight ? 0xb8c2dc : 0xf4f0e8),
    fogColor,
    sunDir,
    sunGlowColor,
    density: twilight ? 0.0026 : 0.0019,
    heightFalloff: 0.064,
    baseHeight: lakeWaterY,
    rockStartH: definition.id === 'alpine' ? 24 : 30,
    snowStartH: definition.id === 'alpine' ? 70 : 96,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat);

  // Two concentric panoramic distant mountain ridge rings for deep parallax horizons
  const innerRidge = buildMountainRidgeRing({
    innerRadius: 430,
    outerRadius: 650,
    baseY: -6,
    minPeak: definition.id === 'alpine' ? 78 : 54,
    maxPeak: definition.id === 'alpine' ? 195 : 138,
    segments: 96,
    seed: definition.id === 'alpine' ? 41 : 19,
    rockMap: photoRockMap,
    fogColor,
    sunDir,
    sunGlowColor,
    snowColor: new THREE.Color(twilight ? 0xa5b4cf : 0xf5efe6),
    hazeStrength: twilight ? 0.36 : 0.28,
  });
  group.add(innerRidge.mesh);
  disposables.push(...innerRidge.disposables);

  const outerRidge = buildMountainRidgeRing({
    innerRadius: 620,
    outerRadius: 940,
    baseY: -8,
    minPeak: definition.id === 'alpine' ? 135 : 92,
    maxPeak: definition.id === 'alpine' ? 290 : 210,
    segments: 112,
    seed: definition.id === 'alpine' ? 83 : 61,
    rockMap: photoRockMap,
    fogColor,
    sunDir,
    sunGlowColor,
    snowColor: new THREE.Color(twilight ? 0x9aa9c9 : 0xede7df),
    hazeStrength: twilight ? 0.62 : 0.52,
  });
  group.add(outerRidge.mesh);
  disposables.push(...outerRidge.disposables);

  // Scenic infield lake with PLANAR REFLECTION + animated Voronoi WATER CAUSTICS
  const waterSystem = createWaterSystem({
    center: lakeCenter,
    radiusX: lakeRx,
    radiusZ: lakeRz,
    waterY: lakeWaterY,
    sunDir,
    twilight,
    isSoftwareGl,
  });
  group.add(waterSystem.group);
  disposables.push(...waterSystem.disposables);

  // Drifting volumetric sunbeam shafts slicing over the lake and straightaway
  const shafts = createVolumetricLightShafts({
    sunDir,
    color: twilight ? 0xff9b71 : 0xffe4b0,
    twilight,
    center: new THREE.Vector3(lakeCenter.x, 0, lakeCenter.y),
  });
  group.add(shafts.group);
  disposables.push(...shafts.disposables);

  // Circling flock of soaring coastal/alpine birds for organic sky depth
  const birdGroup = new THREE.Group();
  const birdWingGeo = new THREE.PlaneGeometry(1.15, 0.28);
  const birdMat = new THREE.MeshBasicMaterial({
    color: twilight ? 0x161922 : 0x262932,
    side: THREE.DoubleSide,
  });
  disposables.push(birdWingGeo, birdMat);
  const birds: Array<{
    pivot: THREE.Group;
    left: THREE.Mesh;
    right: THREE.Mesh;
    radius: number;
    speed: number;
    phase: number;
    baseY: number;
  }> = [];
  for (let i = 0; i < 7; i++) {
    const pivot = new THREE.Group();
    const left = new THREE.Mesh(birdWingGeo, birdMat);
    left.position.x = -0.52;
    left.rotation.x = Math.PI * 0.5;
    const right = new THREE.Mesh(birdWingGeo, birdMat);
    right.position.x = 0.52;
    right.rotation.x = Math.PI * 0.5;
    pivot.add(left, right);
    birdGroup.add(pivot);
    birds.push({
      pivot,
      left,
      right,
      radius: 42 + i * 9 + (i % 2) * 8,
      speed: 0.22 + (i % 3) * 0.045,
      phase: (i / 7) * Math.PI * 2,
      baseY: 28 + (i % 4) * 5.5,
    });
  }
  group.add(birdGroup);

  // Corner chevron warning signs
  const chevronGeo = new THREE.BoxGeometry(5.5, 1.35, 0.2);
  const chevronMat = new THREE.MeshStandardMaterial({
    map: chevronTex,
    roughness: 0.6,
    metalness: 0.1,
  });
  const postGeo = new THREE.CylinderGeometry(0.1, 0.1, 2.2, 6);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.6 });
  disposables.push(chevronGeo, chevronMat, postGeo, postMat);

  for (let i = 0; i < sampleCount; i += 7) {
    const sp = samples[i];
    if (Math.abs(sp.curvature) > 0.0115) {
      const outsideSign = sp.curvature > 0 ? -1 : 1;
      const offset = definition.guardrailOffset + 1.5;
      const board = new THREE.Mesh(chevronGeo, chevronMat);
      board.position.set(
        sp.position.x + sp.right.x * outsideSign * offset,
        sp.position.y + 1.8,
        sp.position.z + sp.right.z * outsideSign * offset,
      );
      board.rotation.y = Math.atan2(-sp.tangent.x, -sp.tangent.z) - outsideSign * 0.25;
      group.add(board);

      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(board.position.x, sp.position.y + 0.9, board.position.z);
      group.add(post);
    }
  }

  // Spectator grandstands with stepped concrete bleachers & ONLY real rigged cheering spectators (no billboard planes)
  const standConcreteMat = new THREE.MeshStandardMaterial({
    color: 0xc9c6c1,
    normalMap: asphalt.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.86,
    metalness: 0.05,
  });
  const standRoofMat = new THREE.MeshStandardMaterial({
    color: definition.id === 'coastal' ? 0xb45309 : 0x334155,
    roughness: 0.58,
    metalness: 0.32,
  });
  const standRailMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.42,
    metalness: 0.75,
  });
  const baseRearGeo = new THREE.BoxGeometry(36, 5.2, 4.6);
  const step1Geo = new THREE.BoxGeometry(36, 2.0, 2.9);
  const step2Geo = new THREE.BoxGeometry(36, 3.4, 2.9);
  const step3Geo = new THREE.BoxGeometry(36, 4.8, 2.8);
  const backWallGeo = new THREE.BoxGeometry(36, 4.2, 0.65);
  const roofGeo = new THREE.BoxGeometry(38, 0.7, 13.4);
  const colGeo = new THREE.BoxGeometry(0.65, 9.2, 0.65);
  const railGeo = new THREE.BoxGeometry(36, 0.14, 0.14);
  disposables.push(
    standConcreteMat,
    standRoofMat,
    standRailMat,
    baseRearGeo,
    step1Geo,
    step2Geo,
    step3Geo,
    backWallGeo,
    roofGeo,
    colGeo,
    railGeo,
  );

  const fanPalette = [
    [0xdc2626, 0xf8fafc, 0x1e293b],
    [0x0284c7, 0xfef08a, 0x0f172a],
    [0xea580c, 0x1e293b, 0x334155],
    [0x10b981, 0xf8fafc, 0x111827],
    [0xf59e0b, 0x0f172a, 0x1e293b],
    [0x6366f1, 0xf8fafc, 0x111827],
    [0xec4899, 0xf8fafc, 0x334155],
    [0x14b8a6, 0x0f172a, 0x1e293b],
  ];

  for (let g = 0; g < definition.grandstandIndices.length; g++) {
    const idx = Math.floor(definition.grandstandIndices[g] * sampleCount) % sampleCount;
    const sp = samples[idx];
    const side = g % 2 === 0 ? 1 : -1;
    const distFromCenter = definition.guardrailOffset + 12.8;
    const stand = new THREE.Group();

    const step1 = new THREE.Mesh(step1Geo, standConcreteMat);
    step1.position.set(0, 1.0, 4.1);
    step1.receiveShadow = true;

    const step2 = new THREE.Mesh(step2Geo, standConcreteMat);
    step2.position.set(0, 1.7, 1.5);
    step2.receiveShadow = true;

    const step3 = new THREE.Mesh(step3Geo, standConcreteMat);
    step3.position.set(0, 2.4, -1.1);
    step3.castShadow = !isSoftwareGl;
    step3.receiveShadow = true;

    const baseRear = new THREE.Mesh(baseRearGeo, standConcreteMat);
    baseRear.position.set(0, 2.6, -4.4);
    baseRear.castShadow = !isSoftwareGl;
    baseRear.receiveShadow = true;

    const backWall = new THREE.Mesh(backWallGeo, standConcreteMat);
    backWall.position.set(0, 6.8, -6.2);

    const rail = new THREE.Mesh(railGeo, standRailMat);
    rail.position.set(0, 2.85, 5.42);

    const roof = new THREE.Mesh(roofGeo, standRoofMat);
    roof.position.set(0, 9.5, 0.2);
    roof.rotation.x = 0.08;
    roof.castShadow = !isSoftwareGl;

    const c1 = new THREE.Mesh(colGeo, standConcreteMat);
    c1.position.set(-16.5, 4.6, 4.8);
    const c2 = new THREE.Mesh(colGeo, standConcreteMat);
    c2.position.set(0, 4.6, 4.8);
    const c3 = new THREE.Mesh(colGeo, standConcreteMat);
    c3.position.set(16.5, 4.6, 4.8);

    stand.add(step1, step2, step3, baseRear, backWall, rail, roof, c1, c2, c3);
    stand.position.set(
      sp.position.x + sp.right.x * side * distFromCenter,
      sp.position.y - 0.1,
      sp.position.z + sp.right.z * side * distFromCenter,
    );
    const lookTarget = sp.position.clone();
    lookTarget.y = stand.position.y;
    stand.lookAt(lookTarget);
    group.add(stand);

    // Populate EVERY grandstand with 12 real rigged SkinnedMesh cheering spectators (3 rows x 4 or 2 rows x 6)
    const rows = [
      { y: 2.0, z: 4.15, count: 4 },
      { y: 3.4, z: 1.55, count: 4 },
      { y: 4.8, z: -1.05, count: 4 },
    ];
    let fanIdx = 0;
    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      for (let f = 0; f < row.count; f++) {
        const pal = fanPalette[(fanIdx + g * 3 + rIdx) % fanPalette.length];
        const jitterX = (hash2(fanIdx, g, 131) - 0.5) * 1.4;
        const scale = 0.94 + hash2(fanIdx, g, 149) * 0.16;
        const fan = createRiggedCharacter({
          suitColor: pal[0],
          accentColor: pal[1],
          helmetColor: pal[2],
          role: 'spectator',
          initialClip: 'crowd_cheer',
          isSoftwareGl: isSoftwareGl || g >= 2,
          scale,
        });
        const spanX = -12.6 + (f / (row.count - 1)) * 25.2 + (rIdx % 2 === 1 ? 1.3 : -1.1) + jitterX;
        fan.root.position.set(spanX, row.y, row.z);
        fan.root.rotation.y = (hash2(fanIdx, g, 157) - 0.5) * 0.35;
        stand.add(fan.root);
        characters.push({ handle: fan, role: 'spectator' });
        disposables.push(...fan.disposables);
        fanIdx++;
      }
    }
  }

  // Trackside light poles with HDR emissive floodlamps in twilight mode
  const lampLights: THREE.MeshStandardMaterial[] = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.75, roughness: 0.36 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: twilight ? 0xfff3c4 : 0xe2e8f0,
    emissive: twilight ? 0xffd27d : 0x000000,
    emissiveIntensity: twilight ? 3.2 : 0.0,
    roughness: 0.2,
    toneMapped: false,
  });
  lampLights.push(lampMat);
  const poleGeo = new THREE.CylinderGeometry(0.16, 0.24, 9.5, 6);
  const armGeo = new THREE.BoxGeometry(0.22, 0.22, 2.8);
  const bulbGeo = new THREE.BoxGeometry(1.8, 0.28, 0.65);
  disposables.push(poleMat, lampMat, poleGeo, armGeo, bulbGeo);

  for (let i = 0; i < sampleCount; i += 15) {
    const sp = samples[i];
    const side = (i / 15) % 2 === 0 ? 1 : -1;
    const ox = sp.right.x * side * (definition.guardrailOffset + 2.6);
    const oz = sp.right.z * side * (definition.guardrailOffset + 2.6);
    const poleGroup = new THREE.Group();
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 4.75;
    const arm = new THREE.Mesh(armGeo, poleMat);
    arm.position.set(0, 9.3, 1.3);
    const bulb = new THREE.Mesh(bulbGeo, lampMat);
    bulb.position.set(0, 9.12, 2.25);
    poleGroup.add(pole, arm, bulb);
    poleGroup.position.set(sp.position.x + ox, sp.position.y - 0.15, sp.position.z + oz);
    poleGroup.lookAt(sp.position.x, sp.position.y - 0.15, sp.position.z);
    group.add(poleGroup);
  }

  // Realistic multi-tier branching pine/spruce & Mediterranean cypress trees
  // with furrowed bark PBR, scalloped drooping bough tiers, alpha-cutout needle cards & SSS
  const barkPbr = createBarkPbr(maxAnisotropy);
  const foliageCardTex = createFoliageCardTexture(maxAnisotropy);
  disposables.push(
    barkPbr.map,
    barkPbr.normalMap,
    barkPbr.roughnessMap,
    barkPbr.aoMap,
    foliageCardTex,
  );

  // Helper: deform a cone into scalloped drooping conifer bough lobes
  const buildScallopedBough = (
    radius: number,
    height: number,
    yBase: number,
    lobes: number,
    radialSegs: number,
    seed: number,
  ): THREE.BufferGeometry => {
    const g = new THREE.ConeGeometry(radius, height, radialSegs, 3);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const px = pos.getX(v);
      const py = pos.getY(v);
      const pz = pos.getZ(v);
      const r = Math.hypot(px, pz);
      if (r > 0.05) {
        const ang = Math.atan2(pz, px);
        const hNorm = (py + height * 0.5) / height; // 0 at rim, 1 at apex
        const scallop =
          1.0 +
          Math.sin(ang * lobes + seed) * 0.24 * (1 - hNorm * 0.5) +
          Math.cos(ang * (lobes + 3) + seed * 1.9) * 0.14 * (1 - hNorm * 0.4);
        const droop = -Math.pow(1 - hNorm, 1.8) * (0.42 + Math.sin(ang * lobes + seed) * 0.24);
        pos.setXYZ(v, px * scallop, py + droop, pz * scallop);
      }
    }
    g.translate(0, yBase + height * 0.5, 0);
    g.computeVertexNormals();
    return g;
  };

  const pineList: Array<{ x: number; y: number; z: number; scale: number; tint: number; tiltX: number; tiltZ: number }> = [];
  const cypressList: Array<{ x: number; y: number; z: number; scale: number; tint: number }> = [];
  const treeCandidates = 380;
  for (let i = 0; i < treeCandidates; i++) {
    const angle = hash2(i, 3, 11) * Math.PI * 2;
    const rad = 30 + hash2(i, 7, 17) * 248;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;

    // Never place trees inside the lake basin
    if (evalLakeFactor(x, z) < 1.15) continue;

    let minDistSq = Infinity;
    let nearestY = 0;
    for (let s = 0; s < sampleCount; s += 3) {
      const sp = samples[s].position;
      const dx = x - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDistSq) {
        minDistSq = d2;
        nearestY = sp.y;
      }
    }
    const minDist = Math.sqrt(minDistSq);
    if (minDist < definition.guardrailOffset + 10.5) continue;

    const y = evalTerrainHeight(x, z, minDist, nearestY);
    const scale = 0.8 + hash2(i, 11, 23) * 0.82;
    const tint = hash2(i, 5, 29);
    const isCypress =
      definition.id === 'coastal' && hash2(i, 17, 37) > 0.62 && minDist < definition.guardrailOffset + 78;
    if (isCypress) {
      cypressList.push({ x, y, z, scale: scale * 0.92, tint });
    } else {
      pineList.push({
        x,
        y,
        z,
        scale,
        tint,
        tiltX: (hash2(i, 19, 41) - 0.5) * 0.08,
        tiltZ: (hash2(i, 23, 43) - 0.5) * 0.08,
      });
    }
  }

  // Tapered furrowed bark trunk with subtle root flare
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.54, 7.6, 8, 3);
  {
    const tp = trunkGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < tp.count; v++) {
      const py = tp.getY(v);
      const px = tp.getX(v);
      const pz = tp.getZ(v);
      if (py < -2.6) {
        const flare = 1.0 + Math.pow((-2.6 - py) / 1.2, 1.5) * 0.42;
        tp.setX(v, px * flare);
        tp.setZ(v, pz * flare);
      }
    }
    trunkGeo.translate(0, 3.8, 0);
    trunkGeo.computeVertexNormals();
    if (trunkGeo.attributes.uv && !trunkGeo.attributes.uv1) {
      trunkGeo.setAttribute('uv1', trunkGeo.attributes.uv);
    }
  }
  const trunkMat = new THREE.MeshStandardMaterial({
    map: barkPbr.map,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: barkPbr.roughnessMap,
    aoMap: barkPbr.aoMap,
    aoMapIntensity: 0.9,
    roughness: 1.0,
  });

  // Lower bare woody branch stubs sticking out beneath lower pine tier
  const stubGeo = new THREE.CylinderGeometry(0.05, 0.11, 2.2, 5);
  stubGeo.rotateZ(Math.PI * 0.42);
  stubGeo.translate(0.9, 2.6, 0);

  // 5 sculpted irregular drooping conifer bough tiers with pointed botanical crown spire
  const tierGeos = [
    buildScallopedBough(3.25, 4.15, 2.25, 8, 18, 0.4),
    buildScallopedBough(2.62, 3.75, 4.35, 7, 16, 1.5),
    buildScallopedBough(2.02, 3.35, 6.25, 6, 14, 2.8),
    buildScallopedBough(1.38, 2.85, 7.85, 6, 12, 4.1),
    buildScallopedBough(0.72, 2.2, 9.15, 5, 10, 5.4),
  ];

  // Shared GPU wind sway uniforms (whips stronger automatically during rain storms!)
  const treeWindTime = { value: 0 };
  const treeWindStrength = { value: 0.14 };

  const attachLeafTextureAndWind = (mat: THREE.MeshStandardMaterial): void => {
    const prevCompile = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      if (prevCompile) prevCompile(shader, renderer);
      shader.uniforms.uWindTime = treeWindTime;
      shader.uniforms.uWindStrength = treeWindStrength;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWindTime;
           uniform float uWindStrength;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float hMask = smoothstep(1.2, 9.5, position.y);
           #ifdef USE_INSTANCING
             vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
             float phase = instOrigin.x * 0.11 + instOrigin.z * 0.09;
           #else
             float phase = 0.0;
           #endif
           float swayX = sin(uWindTime * 1.45 + phase + position.y * 0.32) * uWindStrength * hMask;
           float swayZ = cos(uWindTime * 1.18 + phase * 1.3 + position.x * 0.4) * uWindStrength * 0.65 * hMask;
           transformed.x += swayX;
           transformed.z += swayZ;`,
        );
    };
  };

  foliageCardTex.repeat.set(2.5, 2.5);
  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: foliageCardTex,
    roughness: 0.8,
    metalness: 0.02,
    alphaTest: 0.16,
    side: THREE.DoubleSide,
  });
  applySubsurfaceScattering(foliageMat, {
    sunDir,
    sssColor: new THREE.Color(twilight ? 0x6ea87f : 0xc6e878),
    strength: twilight ? 0.45 : 0.84,
    distortion: 0.46,
    power: 2.1,
  });
  attachLeafTextureAndWind(foliageMat);

  // 3-plane intersecting alpha-cutout pine frond cards for feathery organic edge silhouettes
  const cardGeo = new THREE.PlaneGeometry(5.9, 6.8);
  cardGeo.translate(0, 3.4, 0);
  const cardMat = new THREE.MeshStandardMaterial({
    map: foliageCardTex,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
  });
  applySubsurfaceScattering(cardMat, {
    sunDir,
    sssColor: new THREE.Color(twilight ? 0x76b888 : 0xd2f088),
    strength: twilight ? 0.52 : 0.92,
    distortion: 0.48,
    power: 2.0,
  });
  attachLeafTextureAndWind(cardMat);

  const pCount = pineList.length;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, pCount);
  const stubInst = new THREE.InstancedMesh(stubGeo, trunkMat, pCount * 3);
  const tierInsts = tierGeos.map((g) => {
    const im = new THREE.InstancedMesh(g, foliageMat, pCount);
    im.castShadow = !isSoftwareGl;
    im.receiveShadow = !isSoftwareGl;
    return im;
  });
  const cardInst = new THREE.InstancedMesh(cardGeo, cardMat, pCount * 3);
  cardInst.castShadow = !isSoftwareGl;

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  for (let i = 0; i < pCount; i++) {
    const tp = pineList[i];
    const yaw = tp.tint * Math.PI * 2;
    dummy.position.set(tp.x, tp.y - 0.3, tp.z);
    dummy.rotation.set(tp.tiltX, yaw, tp.tiltZ);
    dummy.scale.set(tp.scale, tp.scale * (0.94 + tp.tint * 0.24), tp.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);
    for (const im of tierInsts) im.setMatrixAt(i, dummy.matrix);

    // Three radiating woody lower branch stubs for visible botanical structure
    for (let s = 0; s < 3; s++) {
      dummy.rotation.set(tp.tiltX, yaw + (s * Math.PI * 2) / 3 + 0.3, tp.tiltZ);
      dummy.updateMatrix();
      stubInst.setMatrixAt(i * 3 + s, dummy.matrix);
    }

    // Three intersecting vertical foliage frond cards protruding out crown edges (0, 60, 120 deg)
    for (let c = 0; c < 3; c++) {
      dummy.position.set(tp.x, tp.y + 1.85 * tp.scale, tp.z);
      dummy.rotation.set(tp.tiltX * 0.5, yaw + (c * Math.PI) / 3 + 0.25, tp.tiltZ * 0.5);
      dummy.scale.set(tp.scale * 1.14, tp.scale * 1.32, tp.scale * 1.14);
      dummy.updateMatrix();
      cardInst.setMatrixAt(i * 3 + c, dummy.matrix);
    }

    if (twilight) {
      cTmp.setHSL(0.36 + (tp.tint - 0.5) * 0.06, 0.38, 0.21 + tp.tint * 0.09);
    } else if (definition.id === 'alpine') {
      cTmp.setHSL(0.35 + (tp.tint - 0.5) * 0.06, 0.44, 0.23 + tp.tint * 0.13);
    } else {
      cTmp.setHSL(0.31 + (tp.tint - 0.5) * 0.09, 0.48, 0.26 + tp.tint * 0.15);
    }
    for (let ti = 0; ti < tierInsts.length; ti++) {
      tierInsts[ti].setColorAt(i, cTmp);
      cTmp.offsetHSL(0, 0.01, 0.025);
    }
    cardInst.setColorAt(i * 3, cTmp);
    cardInst.setColorAt(i * 3 + 1, cTmp);
    cardInst.setColorAt(i * 3 + 2, cTmp);
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  stubInst.instanceMatrix.needsUpdate = true;
  cardInst.instanceMatrix.needsUpdate = true;
  if (cardInst.instanceColor) cardInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  stubInst.computeBoundingSphere();
  cardInst.computeBoundingSphere();
  for (const im of tierInsts) {
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  group.add(trunkInst, stubInst, cardInst);
  disposables.push(trunkGeo, trunkMat, stubGeo, cardGeo, cardMat, foliageMat, ...tierGeos);

  // Mediterranean slender sculpted cypresses on Coastal GP
  if (cypressList.length > 0) {
    const cypTrunkGeo = new THREE.CylinderGeometry(0.14, 0.3, 3.2, 6);
    cypTrunkGeo.translate(0, 1.6, 0);
    const cypGeo = new THREE.SphereGeometry(1.15, 10, 12);
    const cp = cypGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < cp.count; v++) {
      const px = cp.getX(v);
      const py = cp.getY(v);
      const pz = cp.getZ(v);
      const hT = (py + 1.15) / 2.3;
      const taper = Math.sin(Math.pow(hT, 0.72) * Math.PI);
      const ripple = 1.0 + Math.sin(Math.atan2(pz, px) * 5 + py * 3.2) * 0.14;
      cp.setXYZ(v, px * taper * ripple * 0.92, py * 4.4 + 4.8, pz * taper * ripple * 0.92);
    }
    cypGeo.computeVertexNormals();

    const cypCount = cypressList.length;
    const cypTrunkInst = new THREE.InstancedMesh(cypTrunkGeo, trunkMat, cypCount);
    const cypInst = new THREE.InstancedMesh(cypGeo, foliageMat, cypCount);
    cypInst.castShadow = !isSoftwareGl;
    for (let i = 0; i < cypCount; i++) {
      const cpItem = cypressList[i];
      dummy.position.set(cpItem.x, cpItem.y - 0.25, cpItem.z);
      dummy.rotation.set(0, cpItem.tint * Math.PI * 2, 0);
      dummy.scale.set(cpItem.scale, cpItem.scale * (0.95 + cpItem.tint * 0.28), cpItem.scale);
      dummy.updateMatrix();
      cypTrunkInst.setMatrixAt(i, dummy.matrix);
      cypInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHSL(
        twilight ? 0.35 : 0.28 + (cpItem.tint - 0.5) * 0.05,
        twilight ? 0.32 : 0.42,
        twilight ? 0.18 + cpItem.tint * 0.06 : 0.21 + cpItem.tint * 0.09,
      );
      cypInst.setColorAt(i, cTmp);
    }
    cypTrunkInst.instanceMatrix.needsUpdate = true;
    cypInst.instanceMatrix.needsUpdate = true;
    if (cypInst.instanceColor) cypInst.instanceColor.needsUpdate = true;
    cypTrunkInst.computeBoundingSphere();
    cypInst.computeBoundingSphere();
    group.add(cypTrunkInst, cypInst);
    disposables.push(cypTrunkGeo, cypGeo);
  }

  // Instanced lakeside boulders & rocky outcrops with displaced procedural facets
  const rockData: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; rx: number; tint: number }> = [];
  for (let i = 0; i < 160; i++) {
    let x = 0;
    let z = 0;
    if (i < 90) {
      // Shoreline ring hugging the scenic infield lake
      const ang = (i / 90) * Math.PI * 2 + (hash2(i, 2, 41) - 0.5) * 0.12;
      const rf = 0.94 + hash2(i, 9, 43) * 0.24;
      x = lakeCenter.x + Math.cos(ang) * lakeRx * rf;
      z = lakeCenter.y + Math.sin(ang) * lakeRz * rf;
    } else {
      // Outer cliff / ridge rocky scatter
      const ang = hash2(i, 5, 47) * Math.PI * 2;
      const rad = 115 + hash2(i, 13, 53) * 185;
      x = Math.cos(ang) * rad;
      z = Math.sin(ang) * rad;
      if (evalLakeFactor(x, z) < 1.12) continue;
    }

    let minDistSq = Infinity;
    let nearestY = 0;
    for (let s = 0; s < sampleCount; s += 3) {
      const sp = samples[s].position;
      const dx = x - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDistSq) {
        minDistSq = d2;
        nearestY = sp.y;
      }
    }
    const minDist = Math.sqrt(minDistSq);
    if (minDist < definition.guardrailOffset + 3.6) continue;

    const baseScale = i < 90 ? 0.9 + hash2(i, 19, 59) * 1.9 : 1.8 + hash2(i, 19, 59) * 3.4;
    const y = evalTerrainHeight(x, z, minDist, nearestY);
    rockData.push({
      x,
      y: y + baseScale * 0.22,
      z,
      sx: baseScale * (0.85 + hash2(i, 1, 61) * 0.65),
      sy: baseScale * (0.55 + hash2(i, 3, 67) * 0.45),
      sz: baseScale * (0.85 + hash2(i, 7, 71) * 0.65),
      ry: hash2(i, 11, 73) * Math.PI * 2,
      rx: (hash2(i, 17, 79) - 0.5) * 0.4,
      tint: hash2(i, 23, 83),
    });
  }

  if (rockData.length > 0) {
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
    const rPos = rockGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < rPos.count; v++) {
      const vx = rPos.getX(v);
      const vy = rPos.getY(v);
      const vz = rPos.getZ(v);
      const disp = 0.78 + worldFbm2D(vx * 1.4 + 3.1, vz * 1.4 + vy * 0.9, 3, 37) * 0.42;
      rPos.setXYZ(v, vx * disp, vy * disp, vz * disp);
    }
    rockGeo.computeVertexNormals();
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: photoRockMap,
      normalMap: asphalt.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: asphalt.roughnessMap,
      roughness: 0.92,
      metalness: 0.04,
    });
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockData.length);
    rockInst.castShadow = !isSoftwareGl;
    rockInst.receiveShadow = true;
    for (let i = 0; i < rockData.length; i++) {
      const r = rockData[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rx, r.ry, 0);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
      if (twilight) {
        cTmp.setHSL(0.62 + (r.tint - 0.5) * 0.08, 0.08, 0.24 + r.tint * 0.12);
      } else if (r.tint > 0.72) {
        // Subtle moss-dusted granite variation
        cTmp.setHSL(0.24, 0.14, 0.36 + r.tint * 0.12);
      } else {
        cTmp.setHSL(0.08 + (r.tint - 0.5) * 0.04, 0.08, 0.34 + r.tint * 0.18);
      }
      rockInst.setColorAt(i, cTmp);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    rockInst.computeBoundingSphere();
    group.add(rockInst);
    disposables.push(rockGeo, rockMat);
  }

  // Instanced flexible apex marker bollards along inside curbs of tight corners
  const bollardData: Array<{ x: number; y: number; z: number; isTip: boolean }> = [];
  for (let i = 0; i < sampleCount; i += 3) {
    const sp = samples[i];
    if (Math.abs(sp.curvature) > 0.01) {
      const insideSign = sp.curvature > 0 ? 1 : -1;
      const offset = halfRoad + curbWidth + 0.35;
      bollardData.push({
        x: sp.position.x + sp.right.x * insideSign * offset,
        y: sp.position.y + 0.06,
        z: sp.position.z + sp.right.z * insideSign * offset,
        isTip: i % 6 === 0,
      });
    }
  }
  if (bollardData.length > 0) {
    const bolGeo = new THREE.CylinderGeometry(0.075, 0.1, 0.86, 8);
    bolGeo.translate(0, 0.43, 0);
    const bolMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.1,
    });
    const bolTipGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.2, 8);
    bolTipGeo.translate(0, 0.68, 0);
    const bolTipMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: twilight ? 0xffedd5 : 0x000000,
      emissiveIntensity: twilight ? 1.15 : 0.0,
      roughness: 0.25,
    });
    const bolInst = new THREE.InstancedMesh(bolGeo, bolMat, bollardData.length);
    const bolTipInst = new THREE.InstancedMesh(bolTipGeo, bolTipMat, bollardData.length);
    bolInst.castShadow = !isSoftwareGl;
    for (let i = 0; i < bollardData.length; i++) {
      const b = bollardData[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      bolInst.setMatrixAt(i, dummy.matrix);
      bolTipInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(b.isTip ? 0xf97316 : 0xea580c);
      bolInst.setColorAt(i, cTmp);
    }
    bolInst.instanceMatrix.needsUpdate = true;
    bolTipInst.instanceMatrix.needsUpdate = true;
    if (bolInst.instanceColor) bolInst.instanceColor.needsUpdate = true;
    bolInst.computeBoundingSphere();
    bolTipInst.computeBoundingSphere();
    group.add(bolInst, bolTipInst);
    disposables.push(bolGeo, bolMat, bolTipGeo, bolTipMat);
  }

  // Instanced trackside grass tufts & shrubs with backlit SSS shading
  const tuftData: Array<{ x: number; y: number; z: number; s: number; ry: number; tint: number }> = [];
  for (let i = 0; i < 480; i++) {
    const idx = Math.floor(hash2(i, 4, 89) * sampleCount) % sampleCount;
    const sp = samples[idx];
    const side = hash2(i, 6, 97) > 0.5 ? 1 : -1;
    const offset = definition.guardrailOffset + 1.8 + hash2(i, 12, 101) * 10.2;
    const x = sp.position.x + sp.right.x * side * offset;
    const z = sp.position.z + sp.right.z * side * offset;
    if (evalLakeFactor(x, z) < 1.06) continue;
    const y = evalTerrainHeight(x, z, offset, sp.position.y);
    tuftData.push({
      x,
      y: y - 0.04,
      z,
      s: 0.72 + hash2(i, 15, 103) * 0.85,
      ry: hash2(i, 18, 107) * Math.PI * 2,
      tint: hash2(i, 21, 109),
    });
  }
  if (tuftData.length > 0) {
    // Two crossed angled blades forming one low-poly instanced tuft cluster
    const tuftPos = new Float32Array([
      // Blade A
      -0.42, 0, 0, 0.42, 0, 0, 0.06, 0.88, 0.14,
      // Blade B
      0, 0, -0.42, 0, 0, 0.42, -0.14, 0.78, 0.05,
      // Blade C (diagonal)
      -0.3, 0, -0.3, 0.3, 0, 0.3, 0.0, 0.7, -0.12,
    ]);
    const tuftGeo = new THREE.BufferGeometry();
    tuftGeo.setAttribute('position', new THREE.BufferAttribute(tuftPos, 3));
    tuftGeo.computeVertexNormals();
    const tuftMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    applySubsurfaceScattering(tuftMat, {
      sunDir,
      sssColor: new THREE.Color(twilight ? 0x6ea87f : 0xd9f99d),
      strength: twilight ? 0.38 : 0.65,
      distortion: 0.35,
      power: 2.0,
    });
    const tuftInst = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftData.length);
    for (let i = 0; i < tuftData.length; i++) {
      const td = tuftData[i];
      dummy.position.set(td.x, td.y, td.z);
      dummy.rotation.set(0, td.ry, 0);
      dummy.scale.set(td.s, td.s * (0.8 + td.tint * 0.45), td.s);
      dummy.updateMatrix();
      tuftInst.setMatrixAt(i, dummy.matrix);
      if (twilight) {
        cTmp.setHSL(0.3 + (td.tint - 0.5) * 0.08, 0.32, 0.22 + td.tint * 0.08);
      } else {
        cTmp.setHSL(0.24 + (td.tint - 0.5) * 0.08, 0.45, 0.28 + td.tint * 0.14);
      }
      tuftInst.setColorAt(i, cTmp);
    }
    tuftInst.instanceMatrix.needsUpdate = true;
    if (tuftInst.instanceColor) tuftInst.instanceColor.needsUpdate = true;
    tuftInst.computeBoundingSphere();
    group.add(tuftInst);
    disposables.push(tuftGeo, tuftMat);
  }

  // Instanced tire barrier stack rings protecting heavy-braking outer corners
  const tireStackPositions: Array<{ x: number; y: number; z: number; isRed: boolean }> = [];
  for (let i = 0; i < sampleCount; i += 2) {
    const sp = samples[i];
    if (Math.abs(sp.curvature) > 0.012) {
      const outsideSign = sp.curvature > 0 ? -1 : 1;
      const offset = definition.guardrailOffset - 0.68;
      const bx = sp.position.x + sp.right.x * outsideSign * offset;
      const bz = sp.position.z + sp.right.z * outsideSign * offset;
      const isRed = Math.floor(i / 4) % 2 === 0;
      tireStackPositions.push({ x: bx, y: sp.position.y + 0.24, z: bz, isRed });
      tireStackPositions.push({ x: bx, y: sp.position.y + 0.68, z: bz, isRed: !isRed });
    }
  }
  if (tireStackPositions.length > 0) {
    const tireRingGeo = new THREE.TorusGeometry(0.4, 0.19, 8, 16);
    tireRingGeo.rotateX(Math.PI / 2);
    const tireRingMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.05,
    });
    const tireInst = new THREE.InstancedMesh(tireRingGeo, tireRingMat, tireStackPositions.length);
    tireInst.castShadow = !isSoftwareGl;
    tireInst.receiveShadow = true;
    for (let i = 0; i < tireStackPositions.length; i++) {
      const tp = tireStackPositions[i];
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      tireInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(tp.isRed ? 0xdc2626 : 0xf1f5f9);
      tireInst.setColorAt(i, cTmp);
    }
    tireInst.instanceMatrix.needsUpdate = true;
    if (tireInst.instanceColor) tireInst.instanceColor.needsUpdate = true;
    tireInst.computeBoundingSphere();
    group.add(tireInst);
    disposables.push(tireRingGeo, tireRingMat);
  }

  const queryNearestSample = (x: number, z: number, hintIndex?: number) => {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < sampleCount) {
      const windowRadius = 18;
      for (let offset = -windowRadius; offset <= windowRadius; offset++) {
        const idx = (hintIndex + offset + sampleCount) % sampleCount;
        const p = samples[idx].position;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
    }

    if (bestDistSq > 900) {
      for (let i = 0; i < sampleCount; i++) {
        const p = samples[i].position;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const sample = samples[bestIdx];
    const relX = x - sample.position.x;
    const relZ = z - sample.position.z;
    const lateralOffset = relX * sample.right.x + relZ * sample.right.z;
    return { sample, index: bestIdx, lateralOffset, distSq: bestDistSq };
  };

  // --- AI Assistive Driving: Animated Optimal Racing Line Ribbon (Green / Amber / Red Braking Zones) ---
  const rlPositions: number[] = [];
  const rlColors: number[] = [];
  const rlUvs: number[] = [];
  const rlIndices: number[] = [];
  const rlWidth = 1.05;
  const colFast = new THREE.Color(0x22c55e);
  const colLift = new THREE.Color(0xf59e0b);
  const colBrake = new THREE.Color(0xef4444);
  const rlTmp = new THREE.Color();

  for (let i = 0; i <= sampleCount; i++) {
    const idx = i % sampleCount;
    const sp = samples[idx];
    const far1 = samples[(idx + 9) % sampleCount];
    const far2 = samples[(idx + 18) % sampleCount];
    const upcomingCurv = Math.max(
      Math.abs(sp.curvature),
      Math.abs(far1.curvature) * 0.92,
      Math.abs(far2.curvature) * 0.72,
    );
    // Subtle apex offset shifting gently inside corners
    const apexShift = THREE.MathUtils.clamp(
      (sp.curvature + far1.curvature * 0.5) * 210,
      -halfRoad * 0.44,
      halfRoad * 0.44,
    );
    const cx = sp.position.x + sp.right.x * apexShift;
    const cy = sp.position.y + 0.085;
    const cz = sp.position.z + sp.right.z * apexShift;

    const lx = cx - sp.right.x * rlWidth;
    const lz = cz - sp.right.z * rlWidth;
    const rx = cx + sp.right.x * rlWidth;
    const rz = cz + sp.right.z * rlWidth;
    rlPositions.push(lx, cy, lz, rx, cy, rz);

    const sVal = i === sampleCount ? totalLength : sp.s;
    rlUvs.push(0, sVal * 0.14, 1, sVal * 0.14);

    if (upcomingCurv > 0.0155) {
      rlTmp.copy(colBrake);
    } else if (upcomingCurv > 0.0102) {
      const k = THREE.MathUtils.clamp((upcomingCurv - 0.0102) / 0.0053, 0, 1);
      rlTmp.copy(colLift).lerp(colBrake, k);
    } else {
      const k = THREE.MathUtils.clamp((upcomingCurv - 0.005) / 0.0052, 0, 1);
      rlTmp.copy(colFast).lerp(colLift, k);
    }
    rlColors.push(rlTmp.r, rlTmp.g, rlTmp.b, rlTmp.r, rlTmp.g, rlTmp.b);

    if (i < sampleCount) {
      const a = i * 2;
      rlIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const rlGeo = new THREE.BufferGeometry();
  rlGeo.setAttribute('position', new THREE.Float32BufferAttribute(rlPositions, 3));
  rlGeo.setAttribute('color', new THREE.Float32BufferAttribute(rlColors, 3));
  rlGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rlUvs, 2));
  rlGeo.setIndex(rlIndices);

  const rlTimeUniform = { value: 0 };
  const rlMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: { uTime: rlTimeUniform },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        vUv = uv;
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        float x = abs(vUv.x - 0.5) * 2.0;
        // Crisp directional forward chevron arrows
        float chevron = fract(vUv.y - uTime * 1.4 - x * 0.48);
        float arrow = smoothstep(0.08, 0.16, chevron) * smoothstep(0.56, 0.34, chevron);
        float edge = smoothstep(1.0, 0.15, x);
        float centerLine = smoothstep(0.28, 0.0, x) * 0.25;
        float alpha = clamp((arrow * edge * 0.52) + centerLine, 0.0, 0.62);
        gl_FragColor = vec4(vColor * 1.15, alpha);
      }
    `,
  });
  const racingLineMesh = new THREE.Mesh(rlGeo, rlMat);
  racingLineMesh.renderOrder = 2;
  group.add(racingLineMesh);
  disposables.push(rlGeo, rlMat);

  // --- Ambient Floating Sunlit Dust Motes / Twilight Embers for Living 3D Depth ---
  const moteCount = isSoftwareGl ? 60 : 180;
  const motePos = new Float32Array(moteCount * 3);
  const moteSeed = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    const ang = hash2(i, 1, 173) * Math.PI * 2;
    const rad = 20 + hash2(i, 2, 179) * 225;
    motePos[i * 3] = Math.cos(ang) * rad;
    motePos[i * 3 + 1] = 1.8 + hash2(i, 3, 181) * 18;
    motePos[i * 3 + 2] = Math.sin(ang) * rad;
    moteSeed[i] = hash2(i, 4, 191) * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({
    color: twilight ? 0xffb36b : 0xfff0c4,
    size: twilight ? 0.62 : 0.48,
    transparent: true,
    opacity: twilight ? 0.56 : 0.36,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  group.add(motePoints);
  disposables.push(moteGeo, moteMat);

  // --- Stunt & Circuit Launch Ramps (Steel truss kickers + glowing launch chevrons) ---
  interface RampDef {
    cx: number;
    cy: number;
    cz: number;
    dirX: number;
    dirZ: number;
    rightX: number;
    rightZ: number;
    length: number;
    width: number;
    height: number;
    isTrackRamp: boolean;
  }

  const rampDefs: RampDef[] = [];
  const rampSteelMat = new THREE.MeshStandardMaterial({
    color: 0x26303d,
    metalness: 0.72,
    roughness: 0.38,
  });
  const rampAccentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.25,
    roughness: 0.42,
    emissive: 0xd97706,
    emissiveIntensity: 0.65,
  });
  const rampBeaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: twilight ? 3.8 : 2.1,
    roughness: 0.2,
    metalness: 0.1,
  });
  const rampDeckTimeUniform = { value: 0 };
  const rampDeckMat = new THREE.ShaderMaterial({
    uniforms: { uTime: rampDeckTimeUniform },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      void main() {
        vUv = uv;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalW;
      void main() {
        float x = abs(vUv.x - 0.5) * 2.0;
        // Diamond-plate steel base + sweeping luminous boost chevrons up the deck
        vec3 steel = vec3(0.11, 0.13, 0.17);
        float rib = smoothstep(0.45, 0.55, abs(fract(vUv.y * 9.0) - 0.5));
        steel += vec3(0.03) * rib;
        float chevron = fract(vUv.y * 3.5 - uTime * 1.9 - x * 0.65);
        float arrow = smoothstep(0.08, 0.15, chevron) * smoothstep(0.44, 0.28, chevron);
        float sideRail = smoothstep(0.84, 0.94, x);
        vec3 glowCol = mix(vec3(1.0, 0.62, 0.12), vec3(0.18, 0.86, 1.0), smoothstep(0.25, 0.95, vUv.y));
        vec3 col = steel + glowCol * arrow * 1.1 * (1.0 - sideRail * 0.5);
        col = mix(col, vec3(0.95, 0.62, 0.08), sideRail * 0.9);
        float topLight = 0.65 + 0.35 * max(vNormalW.y, 0.0);
        gl_FragColor = vec4(col * topLight, 1.0);
      }
    `,
  });
  disposables.push(rampSteelMat, rampAccentMat, rampBeaconMat, rampDeckMat);

  const buildRampMesh = (def: RampDef): void => {
    const rGroup = new THREE.Group();
    rGroup.position.set(def.cx, def.cy, def.cz);
    const yaw = Math.atan2(def.dirX, def.dirZ);
    rGroup.rotation.y = yaw;

    // Parabolic curved transition profile (smooth entry, punchy launch lip)
    const halfL = def.length * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-halfL, 0);
    const segs = 14;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const zLocal = -halfL + u * def.length;
      const yLocal = def.height * Math.pow(u, 1.55);
      shape.lineTo(zLocal, yLocal);
    }
    shape.lineTo(halfL, 0);
    shape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(shape, {
      depth: def.width,
      bevelEnabled: false,
      curveSegments: 8,
    });
    // Shape X is along ramp forward (+Z after rotation), extrude Z becomes centered X
    bodyGeo.translate(0, 0, -def.width * 0.5);
    bodyGeo.rotateY(-Math.PI / 2);
    const bodyMesh = new THREE.Mesh(bodyGeo, rampSteelMat);
    bodyMesh.castShadow = !isSoftwareGl;
    bodyMesh.receiveShadow = true;
    rGroup.add(bodyMesh);
    disposables.push(bodyGeo);

    // Top animated chevron deck ribbon following exact ramp curve
    const dPos: number[] = [];
    const dUvs: number[] = [];
    const dIdx: number[] = [];
    const hw = def.width * 0.5 - 0.08;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const zLocal = -halfL + u * def.length;
      const yLocal = def.height * Math.pow(u, 1.55) + 0.025;
      dPos.push(-hw, yLocal, zLocal, hw, yLocal, zLocal);
      dUvs.push(0, u, 1, u);
      if (i < segs) {
        const a = i * 2;
        dIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(dUvs, 2));
    deckGeo.setIndex(dIdx);
    deckGeo.computeVertexNormals();
    const deckMesh = new THREE.Mesh(deckGeo, rampDeckMat);
    deckMesh.receiveShadow = true;
    rGroup.add(deckMesh);
    disposables.push(deckGeo);

    // Side safety bumper rails & pulsing launch lip beacons
    const postGeo = new THREE.BoxGeometry(0.18, 0.95, 0.18);
    const beaconGeo = new THREE.BoxGeometry(0.28, 0.16, 0.28);
    const railGeo = new THREE.BoxGeometry(0.14, 0.22, def.length * 0.92);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, rampSteelMat);
      post.position.set(side * (def.width * 0.5 + 0.06), def.height + 0.35, halfL - 0.22);
      const beacon = new THREE.Mesh(beaconGeo, rampBeaconMat);
      beacon.position.set(side * (def.width * 0.5 + 0.06), def.height + 0.88, halfL - 0.22);
      const rail = new THREE.Mesh(railGeo, rampAccentMat);
      rail.position.set(side * (def.width * 0.5 + 0.04), def.height * 0.52 + 0.08, 0);
      rail.rotation.x = -Math.atan2(def.height, def.length);
      rGroup.add(post, beacon, rail);
    }
    disposables.push(postGeo, beaconGeo, railGeo);
    group.add(rGroup);
  };

  // Pick 2 clean straightaway sections for optional on-circuit launch ramps
  const candidateFractions = [0.23, 0.67];
  candidateFractions.forEach((frac, idx) => {
    let bestI = Math.floor(frac * sampleCount);
    let bestCurv = Infinity;
    for (let offset = -18; offset <= 18; offset++) {
      const ti = (Math.floor(frac * sampleCount) + offset + sampleCount) % sampleCount;
      const c = Math.abs(samples[ti].curvature) + Math.abs(samples[(ti + 4) % sampleCount].curvature);
      if (c < bestCurv) {
        bestCurv = c;
        bestI = ti;
      }
    }
    const sp = samples[bestI];
    const sideSign = idx % 2 === 0 ? -1 : 1;
    const latShift = sideSign * (halfRoad * 0.44);
    const def: RampDef = {
      cx: sp.position.x + sp.right.x * latShift,
      cy: sp.position.y + 0.02,
      cz: sp.position.z + sp.right.z * latShift,
      dirX: sp.tangent.x,
      dirZ: sp.tangent.z,
      rightX: sp.right.x,
      rightZ: sp.right.z,
      length: 13.5,
      width: 4.5,
      height: 2.35,
      isTrackRamp: true,
    };
    rampDefs.push(def);
    buildRampMesh(def);
  });

  // Add 3 big-air festival stunt ramps outside the track for Free Roam airtime
  const freeRoamCandidates = [
    { x: lakeCenter.x + lakeRx * 1.18, z: lakeCenter.y + 18, yaw: 0.4 },
    { x: lakeCenter.x - lakeRx * 1.15, z: lakeCenter.y - 26, yaw: -1.1 },
    { x: 112, z: -88, yaw: 2.2 },
  ];
  for (const fc of freeRoamCandidates) {
    const q = queryNearestSample(fc.x, fc.z);
    const distRoad = Math.sqrt(q.distSq);
    if (distRoad < definition.guardrailOffset + 9.5) continue;
    const gy = evalTerrainHeight(fc.x, fc.z, distRoad, q.sample.position.y);
    if (gy < lakeWaterY + 0.45) continue;
    const dirX = Math.sin(fc.yaw);
    const dirZ = Math.cos(fc.yaw);
    const def: RampDef = {
      cx: fc.x,
      cy: gy - 0.12,
      cz: fc.z,
      dirX,
      dirZ,
      rightX: -dirZ,
      rightZ: dirX,
      length: 16,
      width: 6.2,
      height: 3.4,
      isTrackRamp: false,
    };
    rampDefs.push(def);
    buildRampMesh(def);
  }

  const evalGroundHeightAt = (x: number, z: number, hintIndex?: number): number => {
    const q = queryNearestSample(x, z, hintIndex);
    const dist = Math.sqrt(q.distSq);
    if (dist <= definition.guardrailOffset + 2.5) {
      return q.sample.position.y;
    }
    return evalTerrainHeight(x, z, dist, q.sample.position.y);
  };

  const queryRampSurface = (x: number, z: number, _hintY = 0): RampSurfaceInfo => {
    for (const r of rampDefs) {
      const dx = x - r.cx;
      const dz = z - r.cz;
      const localZ = dx * r.dirX + dz * r.dirZ;
      const localX = dx * r.rightX + dz * r.rightZ;
      const halfL = r.length * 0.5;
      if (Math.abs(localX) <= r.width * 0.52 && localZ >= -halfL - 0.3 && localZ <= halfL + 0.35) {
        const u = THREE.MathUtils.clamp((localZ + halfL) / r.length, 0, 1);
        const surfaceY = r.cy + r.height * Math.pow(u, 1.55);
        const dyDz = (r.height * 1.55 * Math.pow(Math.max(0.02, u), 0.55)) / r.length;
        const slopeAngle = Math.atan(dyDz);
        return {
          onRamp: true,
          surfaceY,
          slopeAngle,
          nearLip: u >= 0.87,
          launchDirX: r.dirX,
          launchDirZ: r.dirZ,
        };
      }
    }
    return {
      onRamp: false,
      surfaceY: -999,
      slopeAngle: 0,
      nearLip: false,
      launchDirX: 0,
      launchDirZ: 1,
    };
  };

  // --- Living Sky Animation: Broadcast Camera Helicopter orbiting the circuit ---
  const heliGroup = new THREE.Group();
  const heliBodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.35 });
  const heliTrimMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.25 });
  const heliGlassMat = new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.85, clearcoat: 1 });
  const heliBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: 0xff3b30,
    emissiveIntensity: 3.4,
    roughness: 0.2,
  });
  const hFuselageGeo = new THREE.CapsuleGeometry(0.95, 2.2, 6, 12);
  hFuselageGeo.rotateX(Math.PI / 2);
  const hCanopyGeo = new THREE.SphereGeometry(0.86, 12, 10);
  const hBoomGeo = new THREE.BoxGeometry(0.32, 0.38, 4.4);
  const hFinGeo = new THREE.BoxGeometry(0.14, 1.25, 0.85);
  const hSkidGeo = new THREE.CylinderGeometry(0.06, 0.06, 3.2, 6);
  hSkidGeo.rotateX(Math.PI / 2);
  const hBladeGeo = new THREE.BoxGeometry(8.6, 0.06, 0.26);
  const hTailRotorGeo = new THREE.BoxGeometry(0.06, 1.45, 0.16);
  const hBeaconGeo = new THREE.SphereGeometry(0.16, 8, 8);

  const hFuselage = new THREE.Mesh(hFuselageGeo, heliBodyMat);
  const hCanopy = new THREE.Mesh(hCanopyGeo, heliGlassMat);
  hCanopy.position.set(0, 0.06, 1.15);
  hCanopy.scale.set(0.98, 0.85, 1.12);
  const hBoom = new THREE.Mesh(hBoomGeo, heliTrimMat);
  hBoom.position.set(0, 0.18, -3.1);
  const hFin = new THREE.Mesh(hFinGeo, heliTrimMat);
  hFin.position.set(0, 0.62, -5.05);
  const hSkidL = new THREE.Mesh(hSkidGeo, heliGlassMat);
  hSkidL.position.set(-0.85, -1.05, 0.2);
  const hSkidR = new THREE.Mesh(hSkidGeo, heliGlassMat);
  hSkidR.position.set(0.85, -1.05, 0.2);

  const heliMainRotor = new THREE.Group();
  heliMainRotor.position.set(0, 1.25, 0.1);
  const hb1 = new THREE.Mesh(hBladeGeo, heliGlassMat);
  const hb2 = new THREE.Mesh(hBladeGeo, heliGlassMat);
  hb2.rotation.y = Math.PI / 2;
  heliMainRotor.add(hb1, hb2);

  const heliTailRotor = new THREE.Mesh(hTailRotorGeo, heliGlassMat);
  heliTailRotor.position.set(0.24, 0.72, -5.12);

  const hBeacon = new THREE.Mesh(hBeaconGeo, heliBeaconMat);
  hBeacon.position.set(0, 1.32, -5.05);

  heliGroup.add(hFuselage, hCanopy, hBoom, hFin, hSkidL, hSkidR, heliMainRotor, heliTailRotor, hBeacon);
  group.add(heliGroup);
  disposables.push(
    heliBodyMat, heliTrimMat, heliGlassMat, heliBeaconMat,
    hFuselageGeo, hCanopyGeo, hBoomGeo, hFinGeo, hSkidGeo, hBladeGeo, hTailRotorGeo, hBeaconGeo,
  );

  // --- Kinetic Scenery: Spinning valley wind turbines outside perimeter ---
  const turbineRotors: THREE.Group[] = [];
  const tTowerGeo = new THREE.CylinderGeometry(0.45, 1.05, 34, 10);
  const tNacelleGeo = new THREE.BoxGeometry(1.8, 1.6, 3.8);
  const tBladeGeo = new THREE.BoxGeometry(0.85, 14.5, 0.22);
  const tMat = new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.42, metalness: 0.18 });
  const tPlacements = [
    { x: -195, z: -135 },
    { x: 185, z: -155 },
    { x: -165, z: 162 },
  ];
  for (const tp of tPlacements) {
    const q = queryNearestSample(tp.x, tp.z);
    const ty = evalTerrainHeight(tp.x, tp.z, Math.sqrt(q.distSq), q.sample.position.y);
    const tGrp = new THREE.Group();
    tGrp.position.set(tp.x, ty - 1.5, tp.z);
    tGrp.rotation.y = Math.atan2(-tp.x, -tp.z) + 0.35;
    const tower = new THREE.Mesh(tTowerGeo, tMat);
    tower.position.y = 17;
    const nacelle = new THREE.Mesh(tNacelleGeo, tMat);
    nacelle.position.set(0, 34.3, 0.3);
    const rotor = new THREE.Group();
    rotor.position.set(0, 34.3, 2.35);
    for (let k = 0; k < 3; k++) {
      const bWrap = new THREE.Group();
      bWrap.rotation.z = (k * Math.PI * 2) / 3;
      const blade = new THREE.Mesh(tBladeGeo, tMat);
      blade.position.y = 7.25;
      bWrap.add(blade);
      rotor.add(bWrap);
    }
    tGrp.add(tower, nacelle, rotor);
    group.add(tGrp);
    turbineRotors.push(rotor);
  }
  disposables.push(tTowerGeo, tNacelleGeo, tBladeGeo, tMat);

  return {
    group,
    definition,
    curve,
    samples,
    totalLength,
    minimapPoints,
    gantryLights,
    disposables,
    skyMesh,
    roadMesh,
    roadMirrorUniforms,
    lampLights,
    updateAtmosphere: (time: number, dt = 0.016) => {
      sky.timeUniform.value = time;
      rlTimeUniform.value = time;
      rampDeckTimeUniform.value = time;
      treeWindTime.value = time;
      roadMirrorUniforms.uTime.value = time;
      rampBeaconMat.emissiveIntensity = (twilight ? 3.2 : 1.7) + Math.sin(time * 7.5) * 1.1;
      motePoints.position.y = Math.sin(time * 0.35) * 0.85;
      motePoints.rotation.y = time * 0.008;
      // Orbit soaring bird flock with organic wing-flap cadence
      if (birdGroup.visible) {
        for (const b of birds) {
          const ang = time * b.speed + b.phase;
          const bx = lakeCenter.x + Math.cos(ang) * b.radius;
          const bz = lakeCenter.y + Math.sin(ang) * b.radius * 0.78;
          b.pivot.position.set(bx, b.baseY + Math.sin(time * 0.9 + b.phase) * 2.1, bz);
          b.pivot.rotation.y = -ang;
          const flap = Math.sin(time * 7.2 + b.phase * 3.1) * 0.52;
          b.left.rotation.y = flap;
          b.right.rotation.y = -flap;
        }
      }
      // Orbit broadcast helicopter smoothly around the circuit
      const hAng = time * 0.14;
      const hRadX = 112 + Math.sin(time * 0.21) * 26;
      const hRadZ = 84 + Math.cos(time * 0.17) * 22;
      const hx = Math.cos(hAng) * hRadX;
      const hz = Math.sin(hAng) * hRadZ;
      heliGroup.position.set(hx, 38 + Math.sin(time * 0.8) * 2.2, hz);
      heliGroup.rotation.y = -hAng;
      heliGroup.rotation.z = 0.14;
      heliMainRotor.rotation.y += dt * 36;
      heliTailRotor.rotation.x += dt * 48;
      heliBeaconMat.emissiveIntensity = Math.sin(time * 12) > 0.3 ? 4.2 : 0.4;
      for (let i = 0; i < turbineRotors.length; i++) {
        turbineRotors[i].rotation.z += dt * (0.95 + i * 0.12);
      }
      waterSystem.update(time);
      shafts.update(time);
      for (const ch of characters) {
        ch.handle.update(dt);
      }
    },
    setRacingLineVisible: (visible: boolean) => {
      racingLineMesh.visible = visible;
    },
    setWeather: (weather: WeatherMode) => {
      const rainy = weather === 'rain';
      sky.stormUniform.value = rainy ? 1.0 : 0.0;
      shafts.group.visible = !rainy;
      birdGroup.visible = !rainy;
      treeWindStrength.value = rainy ? 0.36 : 0.14;
      roadMirrorUniforms.uWetness.value = rainy ? 1.0 : 0.0;
      roadMirrorUniforms.uMirrorStrength.value = rainy ? 0.86 : twilight ? 0.56 : 0.42;
      moteMat.opacity = rainy ? 0.14 : twilight ? 0.56 : 0.36;
    },
    setCharacterMood: (mood: 'idle' | 'active' | 'celebrate') => {
      for (const ch of characters) {
        let clip: MocapClipName;
        if (mood === 'celebrate') {
          clip = 'celebrate';
        } else if (mood === 'idle') {
          clip =
            ch.role === 'marshal'
              ? 'flag_wave'
              : ch.role === 'spectator'
                ? 'crowd_cheer'
                : 'idle_breathe';
        } else {
          clip =
            ch.role === 'marshal'
              ? 'flag_wave'
              : ch.role === 'spectator'
                ? 'crowd_cheer'
                : 'pit_signal';
        }
        ch.handle.playClip(clip, 0.35);
      }
    },
    evalGroundHeightAt,
    queryRampSurface,
    queryNearestSample,
  };
}
