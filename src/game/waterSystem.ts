import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { GLSL_NOISE_LIB } from './noise';

export interface WaterSystemRig {
  group: THREE.Group;
  update: (time: number) => void;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Creates a scenic infield lake combining:
 * 1) A submerged sandy/pebbly lake bed lit by animated Voronoi water caustics.
 * 2) A real-time planar Reflector surface blended with fBM ripple distortion,
 *    Schlick Fresnel reflectance, sun specular glint, shoreline foam, and
 *    transparency revealing the caustics underneath.
 */
export function createWaterSystem(options: {
  center: THREE.Vector2;
  radiusX: number;
  radiusZ: number;
  waterY: number;
  sunDir: THREE.Vector3;
  twilight: boolean;
  isSoftwareGl: boolean;
}): WaterSystemRig {
  const { center, radiusX, radiusZ, waterY, sunDir, twilight, isSoftwareGl } = options;
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const timeUniform = { value: 0 };

  // 1. Submerged lake bed with animated Voronoi WATER CAUSTICS
  const bedGeo = new THREE.CircleGeometry(1.02, 48);
  bedGeo.rotateX(-Math.PI / 2);
  bedGeo.scale(radiusX, 1, radiusZ);

  const bedMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uShallowColor: { value: new THREE.Color(twilight ? 0x1b3a4a : 0x5c8f87) },
      uDeepColor: { value: new THREE.Color(twilight ? 0x091624 : 0x0f475c) },
      uCausticColor: { value: new THREE.Color(twilight ? 0x7dd3fc : 0xe0fff4) },
      uRadiusX: { value: radiusX },
      uRadiusZ: { value: radiusZ },
      uCenter: { value: center.clone() },
      uSunGlow: { value: twilight ? 0.55 : 1.15 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL_NOISE_LIB}
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uCausticColor;
      uniform float uRadiusX;
      uniform float uRadiusZ;
      uniform vec2 uCenter;
      uniform float uSunGlow;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vec2 normP = (vWorldPos.xz - uCenter) / vec2(uRadiusX, uRadiusZ);
        float radial = length(normP);
        float depthMix = smoothstep(0.95, 0.25, radial);

        // Pebbly sand micro-variation via fBM
        float sandNoise = apexFbm(vWorldPos.xz * 0.14);
        vec3 baseBed = mix(uShallowColor, uDeepColor, depthMix) * (0.82 + sandNoise * 0.32);

        // Dual-layer animated Voronoi water caustics refracting across lake floor
        vec2 cUv1 = vWorldPos.xz * 0.16 + vec2(uTime * 0.06, -uTime * 0.04);
        vec2 cUv2 = vWorldPos.xz * 0.21 - vec2(uTime * 0.05, uTime * 0.07) + vec2(3.7, 1.9);
        float c1 = apexCaustics(cUv1, uTime * 1.15);
        float c2 = apexCaustics(cUv2, uTime * 0.92 + 2.4);
        float caustics = clamp(c1 * 0.72 + c2 * 0.65, 0.0, 1.4);

        // Brightest in shallow-to-mid clear water near shoreline
        float causticMask = smoothstep(1.0, 0.72, radial) * (0.55 + 0.45 * (1.0 - depthMix));
        vec3 col = baseBed + uCausticColor * caustics * causticMask * uSunGlow * 0.92;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const bedMesh = new THREE.Mesh(bedGeo, bedMat);
  bedMesh.position.set(center.x, waterY - 1.65, center.y);
  group.add(bedMesh);
  disposables.push(bedGeo, bedMat);

  // 2. Real-time PLANAR REFLECTION water surface using Three.js Reflector + custom Fresnel/ripple shader
  const waterGeo = new THREE.CircleGeometry(1.0, 48);
  waterGeo.scale(radiusX, radiusZ, 1);

  const customWaterShader = {
    name: 'ApexPlanarWaterShader',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uTime: timeUniform,
      uSunDir: { value: sunDir.clone().normalize() },
      uSunColor: { value: new THREE.Color(twilight ? 0xffb38a : 0xfff1cc) },
      uWaterTint: { value: new THREE.Color(twilight ? 0x10283d : 0x1c6d7d) },
      uFoamColor: { value: new THREE.Color(twilight ? 0x94a3b8 : 0xf1f5f9) },
      uCenter: { value: center.clone() },
      uRadiusX: { value: radiusX },
      uRadiusZ: { value: radiusZ },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vReflUv;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vReflUv = textureMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${GLSL_NOISE_LIB}
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uWaterTint;
      uniform vec3 uFoamColor;
      uniform vec2 uCenter;
      uniform float uRadiusX;
      uniform float uRadiusZ;
      varying vec4 vReflUv;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz;
        // Procedural multi-octave fBM wave ripple normal perturbation
        float eps = 0.35;
        float n0 = apexFbm(p * 0.14 + vec2(uTime * 0.22, uTime * 0.14));
        float nx = apexFbm((p + vec2(eps, 0.0)) * 0.14 + vec2(uTime * 0.22, uTime * 0.14));
        float nz = apexFbm((p + vec2(0.0, eps)) * 0.14 + vec2(uTime * 0.22, uTime * 0.14));
        float nDetail = apexFbm(p * 0.42 - vec2(uTime * 0.31, -uTime * 0.24));
        vec3 rippleN = normalize(vec3((n0 - nx) * 1.15 + (nDetail - 0.5) * 0.14, 1.0, (n0 - nz) * 1.15));

        // Distort planar reflection UVs by wave ripples
        vec4 reflUv = vReflUv;
        reflUv.xy += rippleN.xz * 0.08 * reflUv.w;
        vec3 reflColor = texture2DProj(tDiffuse, reflUv).rgb;

        // Schlick Fresnel term blends crisp planar reflection vs transparent water body revealing caustics
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(rippleN, viewDir), 0.0, 1.0);
        float fresnel = 0.12 + 0.88 * pow(1.0 - ndotv, 3.6);

        // Specular sun glint across ripples (exceeds 1.0 to drive selective emissive bloom!)
        vec3 halfVec = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(rippleN, halfVec), 0.0), 190.0) * 2.2;
        float specBroad = pow(max(dot(rippleN, halfVec), 0.0), 28.0) * 0.26;

        // Animated shoreline foam collar
        vec2 normP = (p - uCenter) / vec2(uRadiusX, uRadiusZ);
        float radial = length(normP);
        float foamNoise = apexFbm(p * 0.28 + uTime * 0.18);
        float foam = smoothstep(0.84, 0.99, radial + (foamNoise - 0.5) * 0.08);

        vec3 col = mix(uWaterTint, reflColor, clamp(fresnel * 0.92 + 0.25, 0.0, 0.96));
        col += uSunColor * (spec + specBroad);
        col = mix(col, uFoamColor, foam * 0.55);

        // Alpha allows submerged Voronoi caustics to shine through clear water near viewer
        float alpha = clamp(mix(0.46, 0.92, fresnel) + foam * 0.35, 0.42, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  };

  const reflector = new Reflector(waterGeo, {
    clipBias: 0.004,
    textureWidth: isSoftwareGl ? 256 : 512,
    textureHeight: isSoftwareGl ? 256 : 512,
    color: twilight ? 0x162b42 : 0x2b6b7d,
    shader: customWaterShader,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(center.x, waterY, center.y);
  const reflMat = reflector.material as THREE.ShaderMaterial;
  reflMat.transparent = true;
  reflMat.depthWrite = false;
  reflector.renderOrder = 2;

  group.add(reflector);
  disposables.push(waterGeo, reflMat);

  return {
    group,
    update: (time: number) => {
      timeUniform.value = time;
    },
    disposables,
  };
}
