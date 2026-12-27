import * as THREE from 'three';
import { worldFbm2D } from './noise';
import type { TimeOfDay } from './types';

export interface IblResult {
  envMap: THREE.Texture;
  dispose: () => void;
}

/**
 * Generates a procedural HDR equirectangular environment map matching the track's
 * sky dome, sun disc, drifting fBM cloud bands, ground bounce, and twilight stadium
 * floodlights, then pre-filters it via PMREMGenerator for physically accurate
 * Image-Based Lighting (IBL) on clearcoat hypercars, curtain-wall glass, and metals.
 */
export function buildProceduralIbl(
  renderer: THREE.WebGLRenderer,
  timeOfDay: TimeOfDay,
  sunDir: THREE.Vector3,
): IblResult {
  const twilight = timeOfDay === 'twilight';
  const width = 512;
  const height = 256;
  const data = new Uint16Array(width * height * 4);

  const sun = sunDir.clone().normalize();
  const dir = new THREE.Vector3();

  // Linear HDR color palette matching the sky shader in trackBuilder.ts
  const zenith = twilight ? [0.015, 0.03, 0.09] : [0.08, 0.25, 0.62];
  const midSky = twilight ? [0.06, 0.1, 0.22] : [0.28, 0.56, 0.85];
  const horizon = twilight ? [0.42, 0.18, 0.24] : [0.95, 0.68, 0.42];
  const groundCol = twilight ? [0.025, 0.025, 0.038] : [0.16, 0.14, 0.11];
  const sunRadiance = twilight ? [9.5, 4.2, 2.2] : [14.0, 11.5, 8.2];
  const sunHalo = twilight ? [1.8, 0.72, 0.42] : [2.4, 1.85, 1.15];

  // Virtual floodlight softbox directions around the pit/paddock in twilight
  const floodDirs = [
    new THREE.Vector3(0.55, 0.34, 0.76).normalize(),
    new THREE.Vector3(-0.52, 0.32, 0.79).normalize(),
    new THREE.Vector3(0.75, 0.28, -0.58).normalize(),
    new THREE.Vector3(-0.72, 0.3, -0.62).normalize(),
  ];

  for (let y = 0; y < height; y++) {
    // v = 0 bottom (-Y), v = 1 top (+Y) in DataTexture flipped default false
    const v = (y + 0.5) / height;
    const phi = (1 - v) * Math.PI; // 0 zenith -> PI nadir
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = u * Math.PI * 2;
      dir.set(sinPhi * Math.cos(theta), cosPhi, sinPhi * Math.sin(theta));

      let r = 0;
      let g = 0;
      let b = 0;

      if (dir.y >= 0) {
        const h = dir.y;
        const tMid = THREE.MathUtils.smoothstep(h, 0.0, 0.26);
        const tTop = THREE.MathUtils.smoothstep(h, 0.18, 0.78);
        r = THREE.MathUtils.lerp(THREE.MathUtils.lerp(horizon[0], midSky[0], tMid), zenith[0], tTop);
        g = THREE.MathUtils.lerp(THREE.MathUtils.lerp(horizon[1], midSky[1], tMid), zenith[1], tTop);
        b = THREE.MathUtils.lerp(THREE.MathUtils.lerp(horizon[2], midSky[2], tMid), zenith[2], tTop);

        // Soft wispy fBM cloud layer for crisp glossy car-hood & roof reflection breakup
        const cu = Math.atan2(dir.z, dir.x) * 0.9 + 4.0;
        const cv = h * 3.8 + 1.5;
        const cloud = worldFbm2D(cu, cv, 3, twilight ? 41 : 19);
        const cloudMask =
          THREE.MathUtils.smoothstep(cloud, 0.48, 0.78) *
          THREE.MathUtils.smoothstep(h, 0.04, 0.22) *
          THREE.MathUtils.smoothstep(h, 0.85, 0.35);
        const cGain = twilight ? 0.28 : 0.65;
        r += cloudMask * (twilight ? 0.75 : 1.0) * cGain;
        g += cloudMask * (twilight ? 0.42 : 0.92) * cGain;
        b += cloudMask * (twilight ? 0.45 : 0.82) * cGain;

        // HDR solar disc + warm Mie aureole
        const sunDot = Math.max(0, dir.dot(sun));
        const halo = Math.pow(sunDot, 14) * 0.65;
        const disc = Math.pow(sunDot, 220);
        r += sunHalo[0] * halo + sunRadiance[0] * disc;
        g += sunHalo[1] * halo + sunRadiance[1] * disc;
        b += sunHalo[2] * halo + sunRadiance[2] * disc;

        // Crisp stadium/paddock floodlight softboxes at twilight (rich specular ribbons)
        if (twilight) {
          for (let f = 0; f < floodDirs.length; f++) {
            const fd = Math.max(0, dir.dot(floodDirs[f]));
            const bulb = Math.pow(fd, 85) * 4.5 + Math.pow(fd, 16) * 0.28;
            r += bulb * 1.0;
            g += bulb * 0.88;
            b += bulb * 0.72;
          }
        }
      } else {
        // Hemisphere ground bounce (brighter near horizon for smooth automotive lower-door reflections)
        const gb = THREE.MathUtils.smoothstep(-dir.y, 0.0, 0.55);
        r = THREE.MathUtils.lerp(horizon[0] * 0.42, groundCol[0], gb);
        g = THREE.MathUtils.lerp(horizon[1] * 0.4, groundCol[1], gb);
        b = THREE.MathUtils.lerp(horizon[2] * 0.38, groundCol[2], gb);
      }

      // Subtle overhead studio skylight strip to make carbon-fiber weave & clearcoat edges pop
      const overhead = Math.pow(Math.max(0, dir.y), 10) * (twilight ? 0.18 : 0.32);
      r += overhead * 0.78;
      g += overhead * 0.88;
      b += overhead * 1.0;

      const idx = (y * width + x) * 4;
      data[idx] = THREE.DataUtils.toHalfFloat(Math.min(65500, Math.max(0, r)));
      data[idx + 1] = THREE.DataUtils.toHalfFloat(Math.min(65500, Math.max(0, g)));
      data[idx + 2] = THREE.DataUtils.toHalfFloat(Math.min(65500, Math.max(0, b)));
      data[idx + 3] = THREE.DataUtils.toHalfFloat(1.0);
    }
  }

  const equirect = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.LinearSRGBColorSpace;
  equirect.minFilter = THREE.LinearFilter;
  equirect.magFilter = THREE.LinearFilter;
  equirect.flipY = false;
  equirect.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(equirect);

  equirect.dispose();
  pmrem.dispose();

  return {
    envMap: envRT.texture,
    dispose: () => {
      envRT.dispose();
    },
  };
}
