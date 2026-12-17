import * as THREE from 'three';
import { fbm, smoothstep, clamp, lerp, makeRng } from '../core/noise.js';
import {
  WORLD, heightAt, lakeDistance, lakeFactorAt,
  glacierCenterX, glacierHalfWidth, glacierT,
} from './height.js';

// textures and masks used by water / minimap
export const HEIGHT_MAP_INFO = {
  minX: -200, maxX: 200, minZ: -190, maxZ: 170,
  size: 256, minH: -30, range: 40,
};

const COL = {
  lush: new THREE.Color(0x448a43),
  lime: new THREE.Color(0x7db450),
  sun: new THREE.Color(0xa8c35c),
  deep: new THREE.Color(0x2f6c3d),
  olive: new THREE.Color(0x789450),
  alpine: new THREE.Color(0x5d855c),
  sand: new THREE.Color(0xe0cf9f),
  wetSand: new THREE.Color(0x9da286),
  lakeBed: new THREE.Color(0x4f7d72),
  rockWarm: new THREE.Color(0x97897c),
  rockCool: new THREE.Color(0x737d8f),
  rockDark: new THREE.Color(0x5d5c68),
  snow: new THREE.Color(0xf4f8fc),
  snowBlue: new THREE.Color(0xcfe1f5),
  ice: new THREE.Color(0xa9dceb),
  dirt: new THREE.Color(0xb0966d),
};

const _c = new THREE.Color();
const _c2 = new THREE.Color();
const _c3 = new THREE.Color();

/** Painterly colour of the terrain at a point (returns linear THREE.Color in out). */
export function terrainColorAt(x, z, h, slope, out = new THREE.Color()) {
  const n1 = fbm(x * 0.014 + 4.2, z * 0.014 - 1.3, 3, 911);
  const n2 = fbm(x * 0.035 - 2.7, z * 0.035 + 6.1, 3, 733);
  const n3 = fbm(x * 0.085 + 8.4, z * 0.085 - 3.9, 2, 577);
  const n4 = fbm(x * 0.007 + 1.1, z * 0.007 + 4.8, 3, 389);

  // --- lush meadow gradient ------------------------------------------------
  out.copy(COL.lush).lerp(COL.lime, smoothstep(-0.35, 0.45, n2 * 0.65 + n1 * 0.45));
  out.lerp(COL.deep, smoothstep(0.05, 0.55, -n2) * 0.55);
  out.lerp(COL.sun, smoothstep(0.12, 0.62, n1 * 0.6 + n4 * 0.55) * 0.52);
  out.lerp(COL.olive, smoothstep(0.15, 0.6, n4) * 0.26);

  // high / northern meadows turn cooler and more alpine
  const alpineMix = clamp(
    smoothstep(40, 92, h) * 0.72 +
    smoothstep(-105, -205, z) * 0.55 +
    smoothstep(0.45, 0.9, n4) * 0.12,
    0, 1
  );
  _c.copy(COL.alpine).lerp(COL.olive, smoothstep(-0.2, 0.4, n2) * 0.45);
  out.lerp(_c, alpineMix * 0.82);

  // --- steep rocky faces ---------------------------------------------------
  const r0 = lerp(1.55, 0.92, smoothstep(20, 68, h));
  let rockAmt = smoothstep(r0, r0 + 0.8, slope) * 0.92;
  const highRock = smoothstep(72, 150, h) * 0.55;
  rockAmt = clamp(rockAmt + highRock * (0.5 + 0.5 * smoothstep(-0.2, 0.35, n3)), 0, 1);
  _c.copy(COL.rockWarm).lerp(COL.rockCool, smoothstep(-0.3, 0.45, n1) * 0.75);
  _c.lerp(COL.rockDark, smoothstep(0.9, 1.6, slope) * 0.7 + smoothstep(0.2, 0.6, n3) * 0.22);
  _c.lerp(COL.snowBlue, smoothstep(0.2, 0.7, n3) * 0.14);
  out.lerp(_c, rockAmt);

  // --- snow caps -----------------------------------------------------------
  const snowLine = 76 + 14 * n1 + 10 * smoothstep(1.0, 1.65, slope) + 6 * n4;
  const snowBase = 68 + 13 * n1 + 9 * smoothstep(1.0, 1.65, slope) + 6 * n4;
  let snowAmt = smoothstep(snowBase - 8, snowBase + 16, h + 10 * n3);
  snowAmt *= 1 - 0.42 * smoothstep(1.15, 1.9, slope);
  snowAmt *= smoothstep(-68, -122, z);
  _c.copy(COL.snow).lerp(COL.snowBlue, smoothstep(-0.2, 0.45, n2) * 0.45);
  out.lerp(_c, clamp(snowAmt, 0, 1));

  // --- glacier bed (mostly hidden under the ice ribbon, tints the edges) ----
  if (z < -118) {
    const gx = glacierCenterX(z);
    const hw = glacierHalfWidth(z) * 1.12;
    const gd = Math.abs(x - gx);
    const t = glacierT(z);
    const fade = smoothstep(-118, -138, z) * (1 - smoothstep(-430, -470, z));
    const iceAmt = (1 - smoothstep(hw * 0.72, hw * 1.04, gd)) * fade;
    if (iceAmt > 0.002) {
      _c.copy(COL.ice).lerp(COL.snowBlue, clamp(t * 1.1 + n2 * 0.2, 0, 1) * 0.72);
      out.lerp(_c, iceAmt * 0.92);
    }
  }

  // --- lakeside sand, pebbles and underwater bed ----------------------------
  const ld = lakeDistance(x, z);
  if (hdNearShore(ld, h)) {
    const sandJitter = 1.35 + 0.85 * n2 + 0.4 * n3;
    if (h < 0) {
      const depth = clamp(-h / 15, 0, 1);
      _c.copy(COL.wetSand).lerp(COL.lakeBed, smoothstep(0.05, 0.72, depth));
      out.lerp(_c, 0.93);
    } else {
      const sandAmt = (1 - smoothstep(sandJitter * 0.35, sandJitter * 1.25, h)) * smoothstep(1.16, 1.03, ld);
      _c.copy(COL.sand).lerp(COL.wetSand, smoothstep(0.7, 0.05, h) * 0.55);
      _c.lerp(COL.lime, smoothstep(-0.1, 0.4, n3) * 0.16);
      out.lerp(_c, clamp(sandAmt * 1.1, 0, 1));
    }
  }

  // tiny value variation keeps flat areas painterly instead of flat CG
  const v = 1 + 0.055 * n3 + 0.035 * n1;
  out.r = clamp(out.r * v, 0, 1);
  out.g = clamp(out.g * v, 0, 1);
  out.b = clamp(out.b * v, 0, 1);
  return out;
}

function hdNearShore(ld, h) {
  return (ld < 1.17 && h < 6) || h < 0.2;
}

/** A mottled, brush-like monochrome texture multiplied over the terrain colour. */
function makeTerrainDetailTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f1efe9';
  ctx.fillRect(0, 0, size, size);
  const rng = makeRng(4242);
  for (let i = 0; i < 2600; i++) {
    const x = rng() * size, y = rng() * size;
    const rx = 4 + rng() * 26, ry = 1.2 + rng() * 5;
    const rot = rng() * Math.PI;
    const dark = rng() < 0.55;
    const alpha = 0.04 + rng() * 0.075;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = dark ? `rgba(40,55,38,${alpha})` : `rgba(255,252,235,${alpha})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // fine grain
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = (rng() - 0.5) * 20;
    d[i] = clamp(d[i] + g, 0, 255);
    d[i + 1] = clamp(d[i + 1] + g, 0, 255);
    d[i + 2] = clamp(d[i + 2] + g, 0, 255);
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Heightmap texture (R8) used by the water shader to derive depth. */
export function buildHeightTexture() {
  const { size, minX, maxX, minZ, maxZ, minH, range } = HEIGHT_MAP_INFO;
  const data = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) {
    const z = lerp(minZ, maxZ, j / (size - 1));
    for (let i = 0; i < size; i++) {
      const x = lerp(minX, maxX, i / (size - 1));
      const h = heightAt(x, z);
      data[j * size + i] = Math.round(clamp((h - minH) / range, 0, 1) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createTerrain(scene) {
  const SEG = 384;
  const SIZE_X = 1040;
  const SIZE_Z = 1040;
  const CX = 0;
  const CZ = -40;
  const N = SEG + 1;
  const dx = SIZE_X / SEG;
  const dz = SIZE_Z / SEG;
  const startX = CX - SIZE_X / 2;
  const startZ = CZ - SIZE_Z / 2;

  const heights = new Float32Array(N * N);
  const positions = new Float32Array(N * N * 3);
  const colors = new Float32Array(N * N * 3);
  const uvs = new Float32Array(N * N * 2);

  for (let j = 0; j < N; j++) {
    const z = startZ + j * dz;
    for (let i = 0; i < N; i++) {
      const x = startX + i * dx;
      const idx = j * N + i;
      const h = heightAt(x, z);
      heights[idx] = h;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = h;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = i / SEG;
      uvs[idx * 2 + 1] = j / SEG;
    }
  }

  const col = new THREE.Color();
  for (let j = 0; j < N; j++) {
    const z = startZ + j * dz;
    for (let i = 0; i < N; i++) {
      const x = startX + i * dx;
      const idx = j * N + i;
      const h = heights[idx];
      const hL = heights[j * N + Math.max(0, i - 1)];
      const hR = heights[j * N + Math.min(N - 1, i + 1)];
      const hD = heights[Math.max(0, j - 1) * N + i];
      const hU = heights[Math.min(N - 1, j + 1) * N + i];
      const gx = (hR - hL) / (2 * dx);
      const gz = (hU - hD) / (2 * dz);
      const slope = Math.hypot(gx, gz);
      terrainColorAt(x, z, h, slope, col);
      colors[idx * 3] = col.r;
      colors[idx * 3 + 1] = col.g;
      colors[idx * 3 + 2] = col.b;
    }
  }

  const indices = new Uint32Array(SEG * SEG * 6);
  let p = 0;
  for (let j = 0; j < SEG; j++) {
    for (let i = 0; i < SEG; i++) {
      const a = j * N + i;
      const b = a + 1;
      const c = a + N;
      const d = c + 1;
      indices[p++] = a; indices[p++] = c; indices[p++] = b;
      indices[p++] = b; indices[p++] = c; indices[p++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const detailTex = makeTerrainDetailTexture();
  detailTex.repeat.set(88, 88);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: detailTex,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.25,
  });
  // expand the shadow bias slightly to avoid any acne on the huge mesh
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  mesh.layers.set(0);
  scene.add(mesh);

  return { mesh, material: mat, heights };
}

/** Estimate slope from heightAt for arbitrary placement queries. */
export function slopeAt(x, z, eps = 1.25) {
  const hx = (heightAt(x + eps, z) - heightAt(x - eps, z)) / (2 * eps);
  const hz = (heightAt(x, z + eps) - heightAt(x, z - eps)) / (2 * eps);
  return Math.hypot(hx, hz);
}
