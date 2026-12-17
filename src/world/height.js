import { fbm, ridged, smoothstep, lerp, clamp, gauss2 } from '../core/noise.js';

export const WORLD = {
  WATER_LEVEL: 0,
  LAKE: { cx: 0, cz: -14, rx: 130, rz: 134 },
  ISLAND: { x: 16, z: -26, rx: 36, rz: 34 },
  GLACIER: { zStart: -136, zEnd: -392, xStart: -10 },
  BOUNDS: { minX: -318, maxX: 318, minZ: -356, maxZ: 268 },
  START: { x: -64, z: 143 },
};

// [x, z, amplitude, radiusX, radiusZ]
const PEAKS = [
  [-170, -208, 88, 58, 66],
  [-128, -290, 112, 52, 58],
  [-88, -410, 104, 58, 58],
  [-222, -332, 94, 64, 72],
  [110, -204, 90, 56, 64],
  [84, -294, 116, 52, 62],
  [38, -410, 106, 56, 58],
  [176, -304, 88, 66, 74],
  [250, -216, 64, 64, 62],
  [-276, -236, 66, 68, 66],
];

const SMALL_ISLETS = [
  // x, z, rx, rz, height, noise
  [62, -82, 10, 9, 4.2, 201],
  [-60, 26, 11, 9, 4.6, 311],
  [-44, -96, 12, 10, 6.2, 419],
  [72, 52, 7, 6, 3.1, 503],
  [-96, -52, 7, 6, 2.9, 607],
];

/** Center line (x) of the glacier valley for a given z. */
export function glacierCenterX(z) {
  const d = z - WORLD.GLACIER.zStart;
  return WORLD.GLACIER.xStart + 34 * Math.sin(d * 0.0125) + 8 * Math.sin(d * 0.031);
}

export function glacierHalfWidth(z) {
  const t = clamp((WORLD.GLACIER.zStart - z) / (WORLD.GLACIER.zStart - WORLD.GLACIER.zEnd), 0, 1);
  return lerp(39, 25, t) + 3.5 * Math.sin(z * 0.045);
}

/** Elevation of the valley floor / glacier bed. */
export function glacierBedHeight(z) {
  const t = clamp((WORLD.GLACIER.zStart - z) / (WORLD.GLACIER.zStart - WORLD.GLACIER.zEnd), 0, 1);
  return 22 + 126 * Math.pow(t, 1.22);
}

/** Normalized position of a glacier fragment (for shaders / colors). */
export function glacierT(z) {
  return clamp((WORLD.GLACIER.zStart - z) / (WORLD.GLACIER.zStart - WORLD.GLACIER.zEnd), 0, 1);
}

export function lakeDistance(x, z) {
  const L = WORLD.LAKE;
  const wx = x + 15 * fbm(x * 0.012 + 5.1, z * 0.012 + 2.3, 2, 71);
  const wz = z + 13 * fbm(x * 0.011 - 7.7, z * 0.011 + 9.4, 2, 113);
  const dx = (wx - L.cx) / L.rx;
  const dz = (wz - L.cz) / L.rz;
  let d = Math.sqrt(dx * dx + dz * dz);
  const ang = Math.atan2(dz, dx);
  d *= 1 + 0.045 * Math.sin(ang * 3 + 0.7) + 0.025 * Math.sin(ang * 5 - 1.2);
  return d;
}

function islandShape(x, z, isl) {
  const [cx, cz, rx, rz] = isl;
  const jx = x + 2.4 * fbm(x * 0.07 + 4.2, z * 0.07, 2, 47) * (rx / 31);
  const jz = z + 2.2 * fbm(x * 0.07, z * 0.07 + 6.8, 2, 83) * (rz / 31);
  const dx = (jx - cx) / rx;
  const dz = (jz - cz) / rz;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Core terrain height, before water / colors. */
export function heightAt(x, z) {
  // --- rolling meadow base -------------------------------------------------
  let h =
    7.2 +
    8.5 * fbm(x * 0.0062 + 11.3, z * 0.0062 - 4.7, 4, 17) +
    2.2 * fbm(x * 0.021 + 3.1, z * 0.021 + 8.2, 3, 43);

  // signature hills
  h += 27 * gauss2(x, z, -142, 48, 62, 58);      // windmill hill (west)
  h += 15 * gauss2(x, z, -64, 145, 36, 30);       // traveller's lookout (start)
  h += 4.8 * gauss2(x, z, -64, 140, 20, 17);      // little knoll underfoot
  h += 25 * gauss2(x, z, 156, 18, 56, 64);        // starfall hill (east)
  h += 12 * gauss2(x, z, 172, 164, 96, 84);       // south-east downs
  h += 16 * gauss2(x, z, -205, 150, 86, 74);      // western downs
  h += 9 * gauss2(x, z, 172, -98, 36, 50);        // east shore ridge

  // --- northern mountain range --------------------------------------------
  // Distinct peaks flanking the glacier valley, rather than one uniform wall.
  const mEnv = smoothstep(-108, -236, z) * (1 - 0.32 * smoothstep(-440, -505, z));
  if (mEnv > 0.0005) {
    const ridge = ridged(x * 0.012 + 3.3, z * 0.012 - 1.7, 4, 29);
    let m = mEnv * (3 + 20 * ridge + 8 * fbm(x * 0.006, z * 0.006, 3, 91));
    let peakField = 0;
    for (const p of PEAKS) {
      const dx = (x - p[0]) / p[3];
      const dz = (z - p[1]) / p[4];
      const r = Math.sqrt(dx * dx + dz * dz);
      const cone = Math.exp(-1.35 * Math.pow(r, 1.42));
      peakField += p[2] * cone;
    }
    // ridge detail that grows with altitude, giving craggy flanks
    const crag = 1 + 0.16 * (ridged(x * 0.035 + 1.1, z * 0.035 + 4.2, 3, 57) - 0.45);
    m += peakField * crag * smoothstep(-104, -168, z);
    h += m;
  }

  // --- glacier valley ------------------------------------------------------
  if (z < -118 && z > -440) {
    const gx = glacierCenterX(z);
    const gd = Math.abs(x - gx);
    const hw = glacierHalfWidth(z);
    const zMask = smoothstep(-119, -137, z) * (1 - smoothstep(-432, -468, z));
    const valley = (1 - smoothstep(hw * 0.88, hw * 1.66, gd)) * zMask;
    if (valley > 0.0005) {
      const q = Math.min(1.15, gd / hw);
      const bed = glacierBedHeight(z) + 5.2 * Math.pow(q, 1.9);
      h = lerp(h, bed - 1.2, valley);
    }
  }

  // --- outer rim hills keep the horizon soft and enclosed -------------------
  const southRim = smoothstep(218, 372, z);
  if (southRim > 0) h += southRim * (20 + 14 * fbm(x * 0.008 + 2.2, z * 0.008, 3, 211));
  const westRim = smoothstep(-238, -395, x);
  if (westRim > 0) h += westRim * (22 + 18 * fbm(x * 0.007, z * 0.007 + 5.5, 3, 307));
  const eastRim = smoothstep(252, 405, x);
  if (eastRim > 0) h += eastRim * (22 + 18 * fbm(x * 0.007 + 9.1, z * 0.007, 3, 401));

  // --- lake basin ----------------------------------------------------------
  const d = lakeDistance(x, z);
  if (d < 1.14) {
    const lakeF = 1 - smoothstep(0.735, 1.055, d);
    const target = -15.5 - 5.5 * fbm(x * 0.02 + 1.7, z * 0.02 - 3.4, 2, 151);
    h = lerp(h, target, lakeF);
  }

  // --- proglacial lagoon bay where the ice tongue meets the lake ------------
  if (z < -114 && z > -152) {
    const gx = glacierCenterX(z);
    const gd = Math.abs(x - gx);
    const hw = glacierHalfWidth(z);
    const bay = (1 - smoothstep(hw * 0.72, hw * 1.06, gd)) * smoothstep(-152, -138, z) * (1 - smoothstep(-133, -118, z));
    if (bay > 0.001) h = lerp(h, -5.5, bay);
  }

  // --- Windrest Island -----------------------------------------------------
  {
    const I = WORLD.ISLAND;
    const id = islandShape(x, z, [I.x, I.z, I.rx, I.rz]);
    if (id < 1.05) {
      const t = 1 - smoothstep(0.16, 1.03, id);
      let ih = -4.6 + 18.2 * Math.pow(t, 0.92) + 1.4 * fbm(x * 0.06 + 1.2, z * 0.06 - 7.1, 2, 199) * t;
      // a gentle shoulder for the cottage + a knoll for the old tree
      ih += 2.0 * gauss2(x, z, 24, -34, 10, 10) * t;
      h = Math.max(h, ih);
    }
  }

  // --- little islets -------------------------------------------------------
  for (const s of SMALL_ISLETS) {
    const id = islandShape(x, z, [s[0], s[1], s[2], s[3]]);
    if (id < 1.06) {
      const t = 1 - smoothstep(0.22, 1.02, id);
      const ih = -3.4 + (s[4] + 3.4) * Math.pow(t, 0.95) + 1.0 * fbm(x * 0.1, z * 0.1, 2, s[5]) * t;
      h = Math.max(h, ih);
    }
  }

  // --- hand-shaped terraces for the ferry landing, camp & island cottage -----
  const dockPad = gauss2(x, z, 38, 118, 14, 8.5);
  if (dockPad > 0.01) h = lerp(h, Math.max(h, 1.7 + 0.17 * (z - 113)), dockPad * 0.95);
  const campPad = gauss2(x, z, 52, 122, 9.5, 8.5);
  if (campPad > 0.01) h = lerp(h, 6.4, campPad * 0.82);
  const cottagePad = gauss2(x, z, 4, -19, 7.2, 6.6);
  if (cottagePad > 0.01) h = lerp(h, 10.45, cottagePad * 0.86);

  return h;
}

/** Approximate terrain slope (0 = flat) using finite differences. */
export function slopeAt(x, z, eps = 1.5) {
  const hx = heightAt(x + eps, z) - heightAt(x - eps, z);
  const hz = heightAt(x, z + eps) - heightAt(x, z - eps);
  return Math.sqrt(hx * hx + hz * hz) / (2 * eps);
}

/** Terrain normal via finite differences. */
export function normalAt(x, z, out = null, eps = 1.2) {
  const hx = heightAt(x + eps, z) - heightAt(x - eps, z);
  const hz = heightAt(x, z + eps) - heightAt(x, z - eps);
  const nx = -hx;
  const ny = 2 * eps;
  const nz = -hz;
  const l = Math.hypot(nx, ny, nz) || 1;
  if (out) {
    out.set(nx / l, ny / l, nz / l);
    return out;
  }
  return [nx / l, ny / l, nz / l];
}

export function isGlacierZone(x, z) {
  if (z > -120 || z < -450) return false;
  const gx = glacierCenterX(z);
  return Math.abs(x - gx) < glacierHalfWidth(z) * 1.08;
}

export function lakeFactorAt(x, z) {
  // 1 inside lake, 0 outside (sharp-ish informative helper)
  return 1 - smoothstep(0.9, 1.02, lakeDistance(x, z));
}

export { SMALL_ISLETS, PEAKS };
