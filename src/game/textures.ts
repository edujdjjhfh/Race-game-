import * as THREE from 'three';
import { tileableFbm, hash2 } from './noise';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
}

/**
 * Generates a tileable tangent-space normal map (linear color space) from a
 * scalar height buffer via a Sobel gradient kernel.
 */
function buildNormalMapFromHeight(
  height: Float32Array,
  w: number,
  h: number,
  strength: number,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return height[wy * w + wx];
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;

      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = dz * invLen;

      const idx = (y * w + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Full procedural PBR set for circuit asphalt: albedo, Sobel normal map,
 * fBM roughness map (rubberized glossy lanes vs matte coarse aggregate),
 * and AO map (edge shadows & aggregate cavities).
 */
export function createAsphaltPbr(maxAnisotropy: number): PbrTextureSet {
  const w = 512;
  const h = 512;
  const height = new Float32Array(w * h);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const actx = albedoCanvas.getContext('2d')!;
  const aImg = actx.createImageData(w, h);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rctx = roughCanvas.getContext('2d')!;
  const rImg = rctx.createImageData(w, h);

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = w;
  aoCanvas.height = h;
  const octx = aoCanvas.getContext('2d')!;
  const oImg = octx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const macro = tileableFbm(u, v, 4, 4, 1);
      const mid = tileableFbm(u, v, 16, 3, 7);
      const grain = hash2(x, y, 23);

      // Two darker rubberized racing tracks at u ~ 0.31 and u ~ 0.69
      const dLaneL = Math.abs(u - 0.31);
      const dLaneR = Math.abs(u - 0.69);
      const rubber =
        Math.exp(-(dLaneL * dLaneL) / 0.011) * 0.72 +
        Math.exp(-(dLaneR * dLaneR) / 0.011) * 0.72;

      // Subtle hairline cracks driven by ridged fBM
      const crackField = Math.abs(tileableFbm(u, v, 6, 3, 41) * 2 - 1);
      const crack = crackField < 0.022 ? (0.022 - crackField) / 0.022 : 0;

      // Height field for normal map
      const hVal =
        0.5 +
        (mid - 0.5) * 0.28 +
        (grain - 0.5) * 0.42 -
        rubber * 0.14 -
        crack * 0.48;
      height[y * w + x] = hVal;

      // Base tarmac color with fBM weathering and rubberized lanes
      let base = 54 + macro * 22 + mid * 14 + (grain - 0.5) * 16 - rubber * 24 - crack * 22;

      // Edge dirt/dust tint near shoulders
      const edgeDist = Math.min(u, 1 - u);
      const edgeAO = Math.min(1, edgeDist / 0.085);
      base = Math.max(18, Math.min(115, base));

      const idx = (y * w + x) * 4;
      aImg.data[idx] = Math.round(base * (edgeAO < 1 ? 1.06 : 1.0));
      aImg.data[idx + 1] = Math.round(base + 2);
      aImg.data[idx + 2] = Math.round(base + 7 - (1 - edgeAO) * 8);
      aImg.data[idx + 3] = 255;

      // Roughness map: worn tire grooves noticeably shinier (~0.46) than coarse edges (~0.92)
      const roughVal = Math.max(
        0.38,
        Math.min(0.96, 0.86 - rubber * 0.34 + (macro - 0.5) * 0.14 + (grain - 0.5) * 0.12),
      );
      const rv = Math.round(roughVal * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      // Ambient occlusion: crevices, cracks, and curb-adjacent shadow gutters
      const aoVal = Math.max(
        0.32,
        Math.min(1.0, (0.72 + 0.28 * edgeAO) * (1 - crack * 0.45) * (0.9 + hVal * 0.15)),
      );
      const ov = Math.round(aoVal * 255);
      oImg.data[idx] = ov;
      oImg.data[idx + 1] = ov;
      oImg.data[idx + 2] = ov;
      oImg.data[idx + 3] = 255;
    }
  }

  actx.putImageData(aImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  octx.putImageData(oImg, 0, 0);

  // Crisp outer white boundary lines (slightly lower roughness for glossy road paint)
  actx.fillStyle = '#e5e7eb';
  actx.fillRect(14, 0, 12, h);
  actx.fillRect(w - 26, 0, 12, h);
  rctx.fillStyle = '#737373';
  rctx.fillRect(14, 0, 12, h);
  rctx.fillRect(w - 26, 0, 12, h);

  // Dashed center guideline
  actx.fillStyle = 'rgba(241, 245, 249, 0.48)';
  for (let y = 0; y < h; y += 128) {
    actx.fillRect(w / 2 - 4, y + 18, 8, 56);
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  const aoMap = new THREE.CanvasTexture(aoCanvas);
  aoMap.wrapS = THREE.ClampToEdgeWrapping;
  aoMap.wrapT = THREE.RepeatWrapping;
  aoMap.anisotropy = maxAnisotropy;

  const normalMap = buildNormalMapFromHeight(height, w, h, 1.85, maxAnisotropy, 1, 1);

  return { map, normalMap, roughnessMap, aoMap };
}

/**
 * Full procedural PBR set for rumble curbs: red/white blocks with beveled
 * seam grooves, paint scuff roughness, and seam AO.
 */
export function createCurbPbr(maxAnisotropy: number): PbrTextureSet {
  const w = 128;
  const h = 256;
  const height = new Float32Array(w * h);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const actx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rctx = roughCanvas.getContext('2d')!;

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = w;
  aoCanvas.height = h;
  const octx = aoCanvas.getContext('2d')!;

  const stripeCount = 4;
  const stripeH = h / stripeCount;

  for (let i = 0; i < stripeCount; i++) {
    actx.fillStyle = i % 2 === 0 ? '#d92626' : '#f1f5f9';
    actx.fillRect(0, i * stripeH, w, stripeH);
    rctx.fillStyle = '#9e9e9e';
    rctx.fillRect(0, i * stripeH, w, stripeH);
    octx.fillStyle = '#f5f5f5';
    octx.fillRect(0, i * stripeH, w, stripeH);

    // Recessed block seam
    actx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    actx.fillRect(0, i * stripeH, w, 5);
    octx.fillStyle = '#555555';
    octx.fillRect(0, i * stripeH, w, 7);
    rctx.fillStyle = '#dedede';
    rctx.fillRect(0, i * stripeH, w, 6);
  }

  for (let y = 0; y < h; y++) {
    const localY = y % stripeH;
    const seamDip = localY < 5 ? -0.75 * (1 - localY / 5) : 0;
    const bevel = Math.min(1, localY / 10) * Math.min(1, (stripeH - localY) / 10);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const n = tileableFbm(u, v, 8, 3, 53);
      // Slight tire scrub ripple ridges along curb top
      const rib = Math.sin(u * Math.PI * 10) * 0.14;
      height[y * w + x] = 0.55 + rib * bevel + seamDip + (n - 0.5) * 0.25;
      if (n > 0.62) {
        actx.fillStyle = `rgba(15,23,42,${(n - 0.6) * 0.22})`;
        actx.fillRect(x, y, 1, 1);
      }
    }
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  const aoMap = new THREE.CanvasTexture(aoCanvas);
  aoMap.wrapS = THREE.ClampToEdgeWrapping;
  aoMap.wrapT = THREE.RepeatWrapping;
  aoMap.anisotropy = maxAnisotropy;

  const normalMap = buildNormalMapFromHeight(height, w, h, 2.4, maxAnisotropy, 1, 1);
  return { map, normalMap, roughnessMap, aoMap };
}

/**
 * Full procedural PBR set for circuit terrain grass with mowed bands,
 * fBM micro-soil variation, normal relief, roughness, and clump AO.
 */
export function createGrassPbr(maxAnisotropy: number, twilight: boolean): PbrTextureSet {
  const w = 512;
  const h = 512;
  const repeat = 32;
  const height = new Float32Array(w * h);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const actx = albedoCanvas.getContext('2d')!;
  const aImg = actx.createImageData(w, h);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rctx = roughCanvas.getContext('2d')!;
  const rImg = rctx.createImageData(w, h);

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = w;
  aoCanvas.height = h;
  const octx = aoCanvas.getContext('2d')!;
  const oImg = octx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const macro = tileableFbm(u, v, 4, 4, 11);
      const blade = tileableFbm(u, v, 24, 3, 29);
      const grit = hash2(x, y, 71);
      const mowStripe = Math.sin(u * Math.PI * 8) > 0 ? 1.0 : 0.0;

      const hVal = 0.4 + macro * 0.25 + blade * 0.25 + grit * 0.12;
      height[y * w + x] = hVal;

      const dryMix = Math.max(0, (macro - 0.52) * 1.9);
      let r: number;
      let g: number;
      let b: number;
      if (twilight) {
        r = 28 + macro * 18 + mowStripe * 6 + dryMix * 10;
        g = 46 + macro * 26 + mowStripe * 9 + blade * 12;
        b = 34 + macro * 14 + mowStripe * 4;
      } else {
        r = 66 + macro * 36 + mowStripe * 10 + dryMix * 42 + blade * 10;
        g = 98 + macro * 42 + mowStripe * 14 + dryMix * 16 + blade * 18;
        b = 46 + macro * 22 + dryMix * 6;
      }

      const idx = (y * w + x) * 4;
      aImg.data[idx] = Math.min(255, Math.round(r));
      aImg.data[idx + 1] = Math.min(255, Math.round(g));
      aImg.data[idx + 2] = Math.min(255, Math.round(b));
      aImg.data[idx + 3] = 255;

      // Dewy patches slightly smoother, dry grass very matte
      const rough = Math.max(0.68, Math.min(0.98, 0.88 + dryMix * 0.09 - (1 - macro) * 0.1));
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      // Clump AO darkens recessed turf pockets
      const ao = Math.max(0.45, Math.min(1.0, 0.65 + hVal * 0.42));
      const ov = Math.round(ao * 255);
      oImg.data[idx] = ov;
      oImg.data[idx + 1] = ov;
      oImg.data[idx + 2] = ov;
      oImg.data[idx + 3] = 255;
    }
  }

  actx.putImageData(aImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  octx.putImageData(oImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeat, repeat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeat, repeat);
  roughnessMap.anisotropy = maxAnisotropy;

  const aoMap = new THREE.CanvasTexture(aoCanvas);
  aoMap.wrapS = THREE.RepeatWrapping;
  aoMap.wrapT = THREE.RepeatWrapping;
  aoMap.repeat.set(repeat, repeat);
  aoMap.anisotropy = maxAnisotropy;

  const normalMap = buildNormalMapFromHeight(height, w, h, 1.55, maxAnisotropy, repeat, repeat);
  return { map, normalMap, roughnessMap, aoMap };
}

/**
 * Woven carbon-fiber PBR set for race car aero wings, diffuser, and underbody floor.
 */
export function createCarbonFiberPbr(maxAnisotropy: number): PbrTextureSet {
  const s = 128;
  const height = new Float32Array(s * s);
  const aCanvas = document.createElement('canvas');
  aCanvas.width = s;
  aCanvas.height = s;
  const actx = aCanvas.getContext('2d')!;
  const aImg = actx.createImageData(s, s);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = s;
  rCanvas.height = s;
  const rctx = rCanvas.getContext('2d')!;
  const rImg = rctx.createImageData(s, s);

  const oCanvas = document.createElement('canvas');
  oCanvas.width = s;
  oCanvas.height = s;
  const octx = oCanvas.getContext('2d')!;
  const oImg = octx.createImageData(s, s);

  const cell = 8;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const tx = Math.floor(x / cell);
      const ty = Math.floor(y / cell);
      const lx = (x % cell) / cell;
      const ly = (y % cell) / cell;
      const twill = (tx + ty) % 2 === 0;
      const arch = twill ? Math.sin(lx * Math.PI) : Math.sin(ly * Math.PI);
      const hVal = 0.25 + arch * 0.72;
      height[y * s + x] = hVal;

      const c = Math.round(18 + hVal * 26);
      const idx = (y * s + x) * 4;
      aImg.data[idx] = c;
      aImg.data[idx + 1] = c + 2;
      aImg.data[idx + 2] = c + 6;
      aImg.data[idx + 3] = 255;

      const rv = Math.round((twill ? 0.36 : 0.62) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const ov = Math.round((0.68 + hVal * 0.32) * 255);
      oImg.data[idx] = ov;
      oImg.data[idx + 1] = ov;
      oImg.data[idx + 2] = ov;
      oImg.data[idx + 3] = 255;
    }
  }
  actx.putImageData(aImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  octx.putImageData(oImg, 0, 0);

  const rep = 4;
  const map = new THREE.CanvasTexture(aCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(rep, rep);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(rep, rep);
  roughnessMap.anisotropy = maxAnisotropy;

  const aoMap = new THREE.CanvasTexture(oCanvas);
  aoMap.wrapS = THREE.RepeatWrapping;
  aoMap.wrapT = THREE.RepeatWrapping;
  aoMap.repeat.set(rep, rep);
  aoMap.anisotropy = maxAnisotropy;

  const normalMap = buildNormalMapFromHeight(height, s, s, 1.35, maxAnisotropy, rep, rep);
  return { map, normalMap, roughnessMap, aoMap };
}

export function createStartFinishLineTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const cols = 16;
  const rows = 4;
  const cw = c.width / cols;
  const rh = c.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#f8fafc' : '#111827';
      ctx.fillRect(col * cw, r * rh, cw, rh);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, c.width, c.height);
  const grad = ctx.createRadialGradient(128, 256, 20, 128, 256, 120);
  grad.addColorStop(0, 'rgba(0,0,0,0.78)');
  grad.addColorStop(0.52, 'rgba(0,0,0,0.42)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');

  ctx.save();
  ctx.scale(1, 1.85);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 256 / 1.85, 118, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGrandstandCrowdTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  for (let row = 0; row < 8; row++) {
    ctx.fillStyle = row % 2 === 0 ? '#334155' : '#475569';
    ctx.fillRect(0, row * 16, 512, 16);

    for (let col = 0; col < 64; col++) {
      if (hash2(col, row + 20) > 0.28) {
        const palette = [
          '#e11d48',
          '#f8fafc',
          '#f59e0b',
          '#0284c7',
          '#10b981',
          '#cbd5e1',
          '#ea580c',
          '#1e293b',
        ];
        const color = palette[Math.floor(hash2(col * 3, row * 7) * palette.length)];
        ctx.fillStyle = color;
        ctx.fillRect(col * 8 + 1, row * 16 + 4, 6, 9);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createChevronBannerTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = '#f59e0b';
  for (let x = -32; x < 280; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 28, 0);
    ctx.lineTo(x + 48, 32);
    ctx.lineTo(x + 28, 64);
    ctx.lineTo(x, 64);
    ctx.lineTo(x + 20, 32);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createTireWallPbr(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  aoMap: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 64;
  const height = new Float32Array(w * h);

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const aoC = document.createElement('canvas');
  aoC.width = w;
  aoC.height = h;
  const octx = aoC.getContext('2d')!;

  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d92626' : '#f1f5f9';
    ctx.fillRect(i * 64, 0, 64, h);
    octx.fillStyle = '#ececec';
    octx.fillRect(i * 64, 0, 64, h);
    // Vertical seam gap AO
    octx.fillStyle = '#484848';
    octx.fillRect(i * 64, 0, 8, h);
  }
  // Bottom ground contact AO strip
  const botGrad = octx.createLinearGradient(0, h, 0, h - 22);
  botGrad.addColorStop(0, '#3a3a3a');
  botGrad.addColorStop(1, 'rgba(236,236,236,0)');
  octx.fillStyle = botGrad;
  octx.fillRect(0, h - 22, w, 22);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const localX = x % 64;
      const rib = Math.sin(v * Math.PI * 6) * 0.25;
      const seam = localX < 6 ? -0.65 : 0;
      height[y * w + x] = 0.5 + rib + seam + (hash2(x, y, 89) - 0.5) * 0.14;
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const aoMap = new THREE.CanvasTexture(aoC);
  aoMap.wrapS = THREE.RepeatWrapping;
  aoMap.wrapT = THREE.ClampToEdgeWrapping;
  aoMap.anisotropy = maxAnisotropy;

  const normalMap = buildNormalMapFromHeight(height, w, h, 2.2, maxAnisotropy, 1, 1);
  return { map, normalMap, aoMap };
}

export function createParticleSprite(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Fine isotropic metallic-flake micro-normal map sitting beneath clearcoat lacquer,
 * giving hypercar paint subtle crystalline sparkle as sunlight sweeps across body curves.
 */
export function createMetallicFlakeNormal(maxAnisotropy: number): THREE.DataTexture {
  const s = 128;
  const data = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const n1 = hash2(x, y, 101) * 2 - 1;
      const n2 = hash2(x, y, 207) * 2 - 1;
      const nx = n1 * 0.14;
      const ny = n2 * 0.14;
      const nz = Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny));
      const idx = (y * s + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, s, s, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural radial semi-slick racing tire tread normal + roughness maps.
 */
export function createTireTreadPbr(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 128;
  const h = 256;
  const height = new Float32Array(w * h);

  const aCanvas = document.createElement('canvas');
  aCanvas.width = w;
  aCanvas.height = h;
  const actx = aCanvas.getContext('2d')!;
  actx.fillStyle = '#181a1f';
  actx.fillRect(0, 0, w, h);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rctx = rCanvas.getContext('2d')!;
  rctx.fillStyle = '#dcdcdc';
  rctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const groove =
        Math.abs(u - 0.25) < 0.03 || Math.abs(u - 0.5) < 0.032 || Math.abs(u - 0.75) < 0.03;
      const diag = Math.sin((v * 24 + Math.abs(u - 0.5) * 6) * Math.PI * 2) > 0.72;
      const rubberGrain = (hash2(x, y, 313) - 0.5) * 0.14;
      const hVal = groove ? 0.12 : diag && Math.abs(u - 0.5) > 0.08 ? 0.3 : 0.85 + rubberGrain;
      height[y * w + x] = hVal;

      if (groove || (diag && Math.abs(u - 0.5) > 0.08)) {
        actx.fillStyle = '#0c0d10';
        actx.fillRect(x, y, 1, 1);
        rctx.fillStyle = '#f2f2f2';
        rctx.fillRect(x, y, 1, 1);
      }
    }
  }

  const map = new THREE.CanvasTexture(aCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  const normalMap = buildNormalMapFromHeight(height, w, h, 2.0, maxAnisotropy, 1, 1);
  return { map, normalMap, roughnessMap };
}

/**
 * Drilled carbon-ceramic brake rotor disc albedo texture visible behind wheel spokes.
 */
export function createBrakeRotorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const cx = s / 2;
  const cy = s / 2;

  ctx.fillStyle = '#1e2026';
  ctx.fillRect(0, 0, s, s);

  const grad = ctx.createRadialGradient(cx, cy, 14, cx, cy, 60);
  grad.addColorStop(0, '#181a1f');
  grad.addColorStop(0.32, '#3b3f48');
  grad.addColorStop(0.42, '#757b87');
  grad.addColorStop(0.92, '#5a606b');
  grad.addColorStop(1, '#262930');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.fill();

  // Concentric swept rotor machining grooves
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  for (let r = 28; r < 58; r += 4) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Cross-drilled ventilation holes
  ctx.fillStyle = '#0f1115';
  for (let a = 0; a < 12; a++) {
    const baseAngle = (a / 12) * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const r = 32 + k * 9.5;
      const ang = baseAngle + k * 0.14;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Brushed radial metallic normal map for forged alloy wheel rims and exhaust tips.
 */
export function createBrushedMetalNormal(maxAnisotropy: number): THREE.DataTexture {
  const s = 128;
  const height = new Float32Array(s * s);
  for (let y = 0; y < s; y++) {
    const streak = hash2(0, y, 409) * 0.6;
    for (let x = 0; x < s; x++) {
      height[y * s + x] = streak + hash2(x, y, 521) * 0.18;
    }
  }
  return buildNormalMapFromHeight(height, s, s, 0.7, maxAnisotropy, 2, 2);
}

/**
 * Furrowed conifer/cypress bark PBR texture set (albedo, normal, roughness, AO).
 */
export function createBarkPbr(maxAnisotropy: number): PbrTextureSet {
  const s = 128;
  const height = new Float32Array(s * s);
  const aCanvas = document.createElement('canvas');
  aCanvas.width = s;
  aCanvas.height = s;
  const actx = aCanvas.getContext('2d')!;
  const aImg = actx.createImageData(s, s);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = s;
  rCanvas.height = s;
  const rctx = rCanvas.getContext('2d')!;
  const rImg = rctx.createImageData(s, s);

  const oCanvas = document.createElement('canvas');
  oCanvas.width = s;
  oCanvas.height = s;
  const octx = oCanvas.getContext('2d')!;
  const oImg = octx.createImageData(s, s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = x / s;
      const v = y / s;
      // Vertically elongated bark fissures + knot plates
      const ridge =
        tileableFbm(u, v * 0.25, 12, 4, 311) * 0.7 +
        tileableFbm(u, v * 0.25, 26, 2, 353) * 0.3;
      const fissure = Math.pow(Math.max(0, 1 - Math.abs(ridge * 2 - 1) * 1.45), 1.6);
      const hVal = Math.max(0, Math.min(1, 1 - fissure * 0.75));
      height[y * s + x] = hVal;

      const idx = (y * s + x) * 4;
      const r = Math.round(52 + hVal * 58 + hash2(x, y, 71) * 10);
      const g = Math.round(38 + hVal * 42 + hash2(x, y, 73) * 8);
      const b = Math.round(28 + hVal * 28 + hash2(x, y, 79) * 6);
      aImg.data[idx] = r;
      aImg.data[idx + 1] = g;
      aImg.data[idx + 2] = b;
      aImg.data[idx + 3] = 255;

      const rv = Math.round((0.82 + fissure * 0.16) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const ov = Math.round((0.45 + hVal * 0.55) * 255);
      oImg.data[idx] = ov;
      oImg.data[idx + 1] = ov;
      oImg.data[idx + 2] = ov;
      oImg.data[idx + 3] = 255;
    }
  }
  actx.putImageData(aImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  octx.putImageData(oImg, 0, 0);

  const map = new THREE.CanvasTexture(aCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 2.2);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 2.2);
  roughnessMap.anisotropy = maxAnisotropy;

  const aoMap = new THREE.CanvasTexture(oCanvas);
  aoMap.wrapS = THREE.RepeatWrapping;
  aoMap.wrapT = THREE.RepeatWrapping;
  aoMap.repeat.set(1, 2.2);
  aoMap.anisotropy = maxAnisotropy;

  const normalMap = buildNormalMapFromHeight(height, s, s, 2.2, maxAnisotropy, 1, 2.2);
  return { map, normalMap, roughnessMap, aoMap };
}

/**
 * High-detail branching pine needle / frond cluster card texture with crisp alpha cutout.
 * Neutral white-tinted greens allow per-instance HSL variation + SSS backlighting.
 */
export function createFoliageCardTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  // Central woody twig radiating upward
  ctx.strokeStyle = '#5c4636';
  ctx.lineCap = 'round';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(s * 0.5, s * 0.96);
  ctx.quadraticCurveTo(s * 0.49, s * 0.52, s * 0.5, s * 0.14);
  ctx.stroke();

  // Secondary lateral twigs + lush radiating needle tufts
  const twigCount = 12;
  for (let t = 0; t < twigCount; t++) {
    const frac = t / (twigCount - 1);
    const baseY = s * (0.86 - frac * 0.68);
    const span = s * (0.4 - frac * 0.24);
    for (const side of [-1, 1]) {
      const tipX = s * 0.5 + side * span * (0.82 + hash2(t, side + 2, 13) * 0.28);
      const tipY = baseY - s * (0.08 + frac * 0.06) + (hash2(t, side + 5, 29) - 0.5) * 14;

      ctx.strokeStyle = '#634c3a';
      ctx.lineWidth = 3 * (1 - frac * 0.45);
      ctx.beginPath();
      ctx.moveTo(s * 0.5, baseY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      // Pine needle strokes fanning along each sub-branch
      const needles = 28;
      for (let n = 0; n < needles; n++) {
        const nf = n / needles;
        const bx = s * 0.5 + (tipX - s * 0.5) * nf;
        const by = baseY + (tipY - baseY) * nf;
        const len = (14 + hash2(t * 31 + n, side + 3, 41) * 18) * (1 - frac * 0.22);
        const dir =
          Math.atan2(tipY - baseY, tipX - s * 0.5) +
          (hash2(t * 17 + n, side + 9, 53) - 0.5) * 1.65;
        const shade = 148 + Math.round((nf * 0.55 + frac * 0.35 + hash2(n, t, 61) * 0.2) * 102);
        const gCol = Math.min(255, Math.round(shade * 1.05));
        const rCol = Math.min(255, Math.round(shade * 0.86));
        const bCol = Math.min(255, Math.round(shade * 0.72));
        ctx.strokeStyle = `rgb(${rCol},${gCol},${bCol})`;
        ctx.lineWidth = 2.6 + hash2(n, t, 79) * 1.5;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(dir) * len, by + Math.sin(dir) * len);
        ctx.stroke();
      }
    }
  }

  // Crown tip needle burst
  for (let n = 0; n < 30; n++) {
    const ang = -Math.PI * 0.5 + (hash2(n, 3, 97) - 0.5) * 1.85;
    const len = 18 + hash2(n, 7, 101) * 26;
    const shade = 188 + Math.round(hash2(n, 11, 103) * 62);
    ctx.strokeStyle = `rgb(${Math.round(shade * 0.88)},${shade},${Math.round(shade * 0.72)})`;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.17);
    ctx.lineTo(s * 0.5 + Math.cos(ang) * len, s * 0.17 + Math.sin(ang) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Procedural automotive body panel seam normal + AO + roughness map aligned to
 * normalized [0,1] lofted car body UVs:
 * - u = 0 / 1: top roof/hood/deck centerline
 * - u = 0.25 / 0.75: left/right body beltlines & door flanks
 * - u = 0.5: underbody belly
 * - v = 0 (rear tail) -> v = 1 (front nose)
 * Produces razor-sharp door shutlines, hood/frunk seams, engine bay cover gaps,
 * bumper seams, shoulder character creases, and rocker panel cavity AO.
 */
export function createCarPanelPbr(maxAnisotropy: number): {
  normalMap: THREE.DataTexture;
  aoMap: THREE.CanvasTexture;
} {
  const s = 512;
  const height = new Float32Array(s * s);
  const aoC = document.createElement('canvas');
  aoC.width = s;
  aoC.height = s;
  const octx = aoC.getContext('2d')!;
  octx.fillStyle = '#f8f8f8';
  octx.fillRect(0, 0, s, s);

  const groove = (x: number, y: number, w: number, h: number, aoAlpha = 0.65) => {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(s - 1, Math.ceil(x + w));
    const y1 = Math.min(s - 1, Math.ceil(y + h));
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        height[yy * s + xx] -= 0.72;
      }
    }
    octx.fillStyle = `rgba(18, 20, 26, ${aoAlpha})`;
    octx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
  };

  // Base subtle sheet-metal stamping height + gentle lower belly AO
  for (let y = 0; y < s; y++) {
    const v = y / s;
    for (let x = 0; x < s; x++) {
      const u = x / s;
      // Subtle character crease lines along left/right upper flanks
      const sideDist = Math.min(Math.abs(u - 0.22), Math.abs(u - 0.78));
      const crease = Math.exp(-(sideDist * sideDist) / 0.00018) * 0.22;
      // Lower door undercut shadow crease
      const lowDist = Math.min(Math.abs(u - 0.34), Math.abs(u - 0.66));
      const lowCrease = Math.exp(-(lowDist * lowDist) / 0.0002) * -0.18;
      // Faint aluminum micro-undulation
      const wave = (tileableFbm(u, v, 6, 2, 131) - 0.5) * 0.06;
      height[y * s + x] = 0.5 + crease + lowCrease + wave;
    }
  }

  // Lower belly ambient occlusion gradient centered at u = 0.5
  const bellyGrad = octx.createLinearGradient(s * 0.26, 0, s * 0.74, 0);
  bellyGrad.addColorStop(0, 'rgba(0,0,0,0)');
  bellyGrad.addColorStop(0.22, 'rgba(15,18,24,0.22)');
  bellyGrad.addColorStop(0.5, 'rgba(8,10,14,0.62)');
  bellyGrad.addColorStop(0.78, 'rgba(15,18,24,0.22)');
  bellyGrad.addColorStop(1, 'rgba(0,0,0,0)');
  octx.fillStyle = bellyGrad;
  octx.fillRect(0, 0, s, s);

  // Horizontal bumper shutlines (front & rear wraps)
  groove(0, s * 0.12, s, 2.5, 0.52);
  groove(0, s * 0.85, s, 2.5, 0.52);

  // Front hood/frunk shutlines (wraps around u=0 & u=1 top crown)
  groove(s * 0.14, s * 0.74, 2.5, s * 0.19, 0.62);
  groove(s * 0.86, s * 0.74, 2.5, s * 0.19, 0.62);
  groove(0, s * 0.74, s * 0.145, 2.5, 0.62);
  groove(s * 0.855, s * 0.74, s * 0.145, 2.5, 0.62);
  groove(0, s * 0.93, s * 0.145, 2.5, 0.52);
  groove(s * 0.855, s * 0.93, s * 0.145, 2.5, 0.52);

  // Rear engine bay / decklid shutlines
  groove(s * 0.13, s * 0.12, 2.5, s * 0.22, 0.62);
  groove(s * 0.87, s * 0.12, 2.5, s * 0.22, 0.62);
  groove(0, s * 0.34, s * 0.135, 2.5, 0.62);
  groove(s * 0.865, s * 0.34, s * 0.135, 2.5, 0.62);

  // Side door vertical shutlines (left flank u ~ 0.14..0.37, right flank u ~ 0.63..0.86)
  groove(s * 0.14, s * 0.42, s * 0.23, 2.5, 0.68); // rear door cut
  groove(s * 0.14, s * 0.66, s * 0.23, 2.5, 0.68); // front door cut
  groove(s * 0.37, s * 0.42, 2.5, s * 0.24, 0.62); // bottom sill seam

  groove(s * 0.63, s * 0.42, s * 0.23, 2.5, 0.68); // rear door cut
  groove(s * 0.63, s * 0.66, s * 0.23, 2.5, 0.68); // front door cut
  groove(s * 0.63, s * 0.42, 2.5, s * 0.24, 0.62); // bottom sill seam

  // Subtle fender character slash & circular fuel cap recess on right rear haunch
  for (let i = 0; i < 42; i++) {
    groove(s * 0.2 + i * 0.45, s * 0.72 + i * 1.1, 2, 2, 0.36);
    groove(s * 0.8 - i * 0.45, s * 0.72 + i * 1.1, 2, 2, 0.36);
  }
  // Fuel filler cap ring
  const fcX = s * 0.74;
  const fcY = s * 0.3;
  const fcR = 9;
  for (let a = 0; a < 40; a++) {
    const ang = (a / 40) * Math.PI * 2;
    groove(fcX + Math.cos(ang) * fcR, fcY + Math.sin(ang) * fcR, 2, 2, 0.58);
  }

  // Clamp height
  for (let i = 0; i < height.length; i++) {
    height[i] = Math.max(0, Math.min(1, height[i]));
  }

  const aoMap = new THREE.CanvasTexture(aoC);
  aoMap.wrapS = THREE.RepeatWrapping;
  aoMap.wrapT = THREE.ClampToEdgeWrapping;
  aoMap.anisotropy = maxAnisotropy;

  const normalMap = buildNormalMapFromHeight(height, s, s, 2.35, maxAnisotropy, 1, 1);
  normalMap.wrapT = THREE.ClampToEdgeWrapping;
  return { normalMap, aoMap };
}

/**
 * Hexagonal honeycomb racing mesh grille PBR set with dark recessed radiator core depth.
 */
export function createHoneycombGrillePbr(maxAnisotropy: number): PbrTextureSet {
  const s = 128;
  const height = new Float32Array(s * s);
  const aCanvas = document.createElement('canvas');
  aCanvas.width = s;
  aCanvas.height = s;
  const actx = aCanvas.getContext('2d')!;
  actx.fillStyle = '#07090d';
  actx.fillRect(0, 0, s, s);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = s;
  rCanvas.height = s;
  const rctx = rCanvas.getContext('2d')!;
  rctx.fillStyle = '#ececec';
  rctx.fillRect(0, 0, s, s);

  const oCanvas = document.createElement('canvas');
  oCanvas.width = s;
  oCanvas.height = s;
  const octx = oCanvas.getContext('2d')!;
  octx.fillStyle = '#242424';
  octx.fillRect(0, 0, s, s);

  const hexR = 11;
  const hexH = hexR * Math.sqrt(3);
  const drawHex = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  };

  actx.strokeStyle = '#333b48';
  actx.lineWidth = 3.2;
  rctx.strokeStyle = '#686868';
  rctx.lineWidth = 3.2;
  octx.strokeStyle = '#f2f2f2';
  octx.lineWidth = 3.5;

  for (let row = -1; row < s / (hexH * 0.5) + 2; row++) {
    for (let col = -1; col < s / (hexR * 1.5) + 2; col++) {
      const cx = col * hexR * 1.5;
      const cy = row * hexH + (col % 2 === 0 ? 0 : hexH * 0.5);
      drawHex(actx, cx, cy, hexR * 0.88);
      drawHex(rctx, cx, cy, hexR * 0.88);
      drawHex(octx, cx, cy, hexR * 0.88);
    }
  }

  // Extract height directly from AO canvas brightness
  const aoImg = octx.getImageData(0, 0, s, s).data;
  for (let i = 0; i < s * s; i++) {
    height[i] = aoImg[i * 4] / 255;
  }

  const rep = 4;
  const map = new THREE.CanvasTexture(aCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(rep, rep);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(rep, rep);
  roughnessMap.anisotropy = maxAnisotropy;

  const aoMap = new THREE.CanvasTexture(oCanvas);
  aoMap.wrapS = THREE.RepeatWrapping;
  aoMap.wrapT = THREE.RepeatWrapping;
  aoMap.repeat.set(rep, rep);
  aoMap.anisotropy = maxAnisotropy;

  const normalMap = buildNormalMapFromHeight(height, s, s, 2.5, maxAnisotropy, rep, rep);
  return { map, normalMap, roughnessMap, aoMap };
}

/**
 * High-performance racing tire sidewall texture with concentric molding ribs
 * and crisp white/accent compound branding stenciled radially around the ring.
 */
export function createTireSidewallTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const cx = s / 2;
  const cy = s / 2;

  ctx.clearRect(0, 0, s, s);

  // Subtle ribbed rubber sheen bands on sidewall
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 2;
  for (const r of [178, 194, 212, 232]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Thin crisp racing stripe ring (P Zero / Michelin Cup style)
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.72)';
  ctx.lineWidth = 4;
  ctx.setLineDash([74, 180]);
  ctx.beginPath();
  ctx.arc(cx, cy, 206, -0.3, Math.PI * 2 - 0.3);
  ctx.stroke();
  ctx.setLineDash([]);

  // Crisp stenciled radial tire lettering
  const drawArcText = (text: string, radius: number, startAngle: number, color: string) => {
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const step = 0.088;
    for (let i = 0; i < text.length; i++) {
      const a = startAngle + (i - (text.length - 1) * 0.5) * step;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillText(text[i], 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };

  drawArcText('APEX CORSA', 206, -Math.PI * 0.5, '#f8fafc');
  drawArcText('P-ZERO TROFEO', 206, Math.PI * 0.5, '#e2e8f0');
  drawArcText('355/25 ZR21', 186, 0, 'rgba(203,213,225,0.65)');
  drawArcText('TRACK SPEC', 186, Math.PI, 'rgba(203,213,225,0.65)');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Illuminated digital GT supercar instrument cluster display (tach arc, gear, shift LEDs).
 */
export function createCockpitDashTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal scanlines & blue frame accent
  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  // Top RPM shift LED bar
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = i < 6 ? '#22c55e' : i < 10 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(28 + i * 14.5, 10, 10, 6);
  }

  // Central tach arc
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(w / 2, 68, 34, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
  ctx.strokeStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(w / 2, 68, 34, Math.PI * 1.08, Math.PI * 1.72);
  ctx.stroke();

  // Digital gear + speed telemetry
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('4', w / 2, 68);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('214', 52, 54);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '9px sans-serif';
  ctx.fillText('KM/H', 52, 67);
  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('DRS', 204, 52);
  ctx.fillStyle = '#22c55e';
  ctx.fillText('RACE', 204, 67);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Embossed rear license plate texture ("APEX • GP") with subtle carbon surround.
 */
export function createLicensePlateTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 28, h);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, w - 5, h - 5);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('GP', 14, 48);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 30px monospace';
  ctx.fillText('APEX-99', 142, 43);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Laminated automotive canopy glass tint map featuring dark ceramic frit borders,
 * subtle pillar bands, and an upper windshield racing sunstrip banner.
 */
export function createCanopyGlassTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  // Cool smoked-blue optical glass core
  ctx.fillStyle = '#0e1d30';
  ctx.fillRect(0, 0, s, s);

  // Darker ceramic frit perimeter seal (top/rear/front roof edge)
  const frontGrad = ctx.createLinearGradient(0, s * 0.72, 0, s);
  frontGrad.addColorStop(0, 'rgba(5, 8, 12, 0)');
  frontGrad.addColorStop(0.55, 'rgba(5, 8, 12, 0.78)');
  frontGrad.addColorStop(1, 'rgba(5, 8, 12, 0.96)');
  ctx.fillStyle = frontGrad;
  ctx.fillRect(0, s * 0.72, s, s * 0.28);

  // Rear louver/hatch tint transition
  const rearGrad = ctx.createLinearGradient(0, 0, 0, s * 0.26);
  rearGrad.addColorStop(0, 'rgba(5, 8, 12, 0.96)');
  rearGrad.addColorStop(1, 'rgba(5, 8, 12, 0)');
  ctx.fillStyle = rearGrad;
  ctx.fillRect(0, 0, s, s * 0.26);

  // Subtle side B-pillar frit divider strips along u = 0.22 / 0.78
  ctx.fillStyle = 'rgba(5, 8, 12, 0.85)';
  ctx.fillRect(s * 0.17, s * 0.34, s * 0.08, s * 0.14);
  ctx.fillRect(s * 0.75, s * 0.34, s * 0.08, s * 0.14);

  // Crisp subtle upper windshield racing sunstrip band
  ctx.fillStyle = 'rgba(8, 12, 20, 0.92)';
  ctx.fillRect(0, s * 0.56, s, s * 0.055);
  ctx.fillStyle = 'rgba(241, 245, 249, 0.26)';
  ctx.fillRect(s * 0.88, s * 0.578, s * 0.12, 3);
  ctx.fillRect(0, s * 0.578, s * 0.12, 3);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}


