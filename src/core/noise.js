// Deterministic procedural noise helpers. No external dependencies.

export function hash2(ix, iy, seed = 0) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Smooth value noise in [0, 1]. */
export function valueNoise(x, y, seed = 0) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Signed fractal Brownian motion, roughly [-1, 1]. */
export function fbm(x, y, octaves = 4, seed = 0, lacunarity = 2.03, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  let px = x;
  let py = y;
  // rotate a little each octave to hide lattice alignment
  const c = 0.8, s = 0.6;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise(px * freq, py * freq, seed + i * 131) * 2 - 1;
    sum += n * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
    const nx = px * c - py * s;
    py = px * s + py * c;
    px = nx;
  }
  return sum / norm;
}

/** Ridged multifractal noise, [0, 1]. Sharp crests around 1. */
export function ridged(x, y, octaves = 4, seed = 0, lacunarity = 2.05, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  let px = x;
  let py = y;
  const c = 0.8, s = 0.6;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(valueNoise(px * freq, py * freq, seed + i * 173) * 2 - 1);
    n *= n;
    sum += n * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
    const nx = px * c - py * s;
    py = px * s + py * c;
    px = nx;
  }
  return sum / norm;
}

export function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function gauss2(x, z, cx, cz, rx, rz) {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return Math.exp(-0.5 * (dx * dx + dz * dz));
}

/** Small fast seeded RNG (mulberry32). */
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  const rng = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  rng.int = (lo, hi) => Math.floor(rng.range(lo, hi + 1));
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  return rng;
}
