// Procedural noise utilities: seamless tileable value noise, fBM, ridged noise, and Voronoi cellular noise

export function hash2(ix: number, iy: number, seed = 0): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Tileable 2D smooth value noise on a periodic integer lattice of period `period`. */
export function tileableValueNoise(
  x: number,
  y: number,
  period: number,
  seed = 0,
): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const wrap = (v: number) => ((v % period) + period) % period;
  const x0 = wrap(ix);
  const y0 = wrap(iy);
  const x1 = wrap(ix + 1);
  const y1 = wrap(iy + 1);

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);

  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

/** Tileable multi-octave fractal Brownian motion (fBM) in [0, 1]. */
export function tileableFbm(
  u: number,
  v: number,
  basePeriod = 8,
  octaves = 4,
  seed = 0,
): number {
  let value = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;

  for (let i = 0; i < octaves; i++) {
    value += amp * tileableValueNoise(u * period, v * period, period, seed + i * 19.3);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return value / norm;
}

/** Non-periodic world-space fBM for terrain sculpting and natural features. */
export function worldNoise2D(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);

  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

export function worldFbm2D(x: number, y: number, octaves = 4, seed = 0): number {
  let val = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * worldNoise2D(x * freq, y * freq, seed + i * 31.7);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return val / norm;
}

/** Ridged multifractal noise [0, 1] for crisp mountain peaks and crags. */
export function worldRidgedFbm(x: number, y: number, octaves = 4, seed = 0): number {
  let val = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const n = worldNoise2D(x * freq, y * freq, seed + i * 47.1);
    const ridge = 1 - Math.abs(n * 2 - 1);
    val += amp * ridge * ridge;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return val / norm;
}

/** Shared GLSL noise & caustic library embedded inside custom shaders. */
export const GLSL_NOISE_LIB = /* glsl */ `
  float apexHash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float apexValueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = apexHash21(i);
    float b = apexHash21(i + vec2(1.0, 0.0));
    float c = apexHash21(i + vec2(0.0, 1.0));
    float d = apexHash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float apexFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * apexValueNoise(p);
      p = rot * p * 2.03 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  vec2 apexVoronoiHash(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }

  // Smooth cellular caustic web (returns bright ridge intensity at cell borders)
  float apexCaustics(vec2 uv, float t) {
    vec2 n = floor(uv);
    vec2 f = fract(uv);
    float md = 8.0;
    float md2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = apexVoronoiHash(n + g);
        o = 0.5 + 0.45 * sin(t + 6.2831 * o);
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < md) {
          md2 = md;
          md = d;
        } else if (d < md2) {
          md2 = d;
        }
      }
    }
    float edge = sqrt(md2) - sqrt(md);
    return pow(clamp(1.0 - edge * 2.25, 0.0, 1.0), 3.0);
  }
`;
