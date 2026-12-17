import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm, smoothstep, clamp, lerp, makeRng, gauss2 } from '../core/noise.js';
import { heightAt, slopeAt, lakeDistance, isGlacierZone } from './height.js';
import { CLEARINGS, isNearPath, distToPath } from './pois.js';
import { LAYERS } from '../core/config.js';

// ---------------------------------------------------------------------------
//  shared helpers
// ---------------------------------------------------------------------------
export function makeToonRamp(vals = [0.42, 0.6, 0.78, 0.92, 1.0]) {
  const n = vals.length;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = Math.round(vals[i] * 255);
    data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Inject a gentle wind sway into a built-in material's vertex stage. */
function addWindSway(material, shared, key, opts = {}) {
  const amp = opts.amp ?? 0.12;
  const freq = opts.freq ?? 1.0;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec4 swayLocal = vec4(transformed, 1.0);
  float swayH = ${opts.heightExpr || 'smoothstep(2.5, 8.5, transformed.y)'};
  #ifdef USE_INSTANCING
    vec4 swayW = modelMatrix * instanceMatrix * swayLocal;
  #else
    vec4 swayW = modelMatrix * swayLocal;
  #endif
  float sw = sin(uTime * ${(1.15 * freq).toFixed(3)} + swayW.x * 0.10 + swayW.z * 0.085) * 0.62
           + sin(uTime * ${(2.1 * freq).toFixed(3)} + swayW.z * 0.23 + swayW.x * 0.06) * 0.30;
  transformed.x += sw * swayH * ${amp.toFixed(3)};
  transformed.z += sw * swayH * ${(amp * 0.62).toFixed(3)};
}`);
  };
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
}

function stripTo(geo, keep = ['position', 'normal']) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) {
    if (!keep.includes(name)) g.deleteAttribute(name);
  }
  return g;
}

function colorAttribute(geo, colorOrFn) {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    if (typeof colorOrFn === 'function') {
      const col = colorOrFn(pos.getX(i), pos.getY(i), pos.getZ(i), i);
      c.copy(col);
    } else c.copy(colorOrFn);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function mergeParts(parts) {
  const fixed = parts.map((g) => {
    if (!g.index) {
      // keep indexed or non-indexed consistently: everything passed here is indexed
    }
    return g;
  });
  return mergeGeometries(fixed, false);
}

function scatterClearance(x, z, extra = 0) {
  for (const c of CLEARINGS) {
    const dx = x - c.x, dz = z - c.z;
    const r = c.r + extra;
    if (dx * dx + dz * dz < r * r) return false;
  }
  return true;
}

// Line-of-sight corridor from the starting knoll toward the island & glacier.
function inVistaCorridor(x, z, halfWidth = 20) {
  if (z > 58 && z < 160) {
    const t = clamp((143 - z) / 169, 0, 1);
    const lx = -64 + (16 - (-64)) * t;
    return Math.abs(x - lx) < halfWidth;
  }
  // keep the glacier tongue readable from the lake
  if (z <= 58 && z > -150) {
    const t = clamp((143 - z) / (143 + 136), 0, 1);
    const lx = -64 + (1 - (-64)) * t;
    return Math.abs(x - lx) < halfWidth * 0.85;
  }
  return false;
}

// ---------------------------------------------------------------------------
//  broadleaf trees
// ---------------------------------------------------------------------------
const LEAF_DARK = new THREE.Color(0x1a422e);
const LEAF_MID = new THREE.Color(0x2b6337);
const LEAF_LIGHT = new THREE.Color(0x4b8841);
const LEAF_HI = new THREE.Color(0x7eb050);

function leafGradient(t, out = new THREE.Color()) {
  if (t < 0.42) return out.lerpColors(LEAF_DARK, LEAF_MID, t / 0.42);
  if (t < 0.74) return out.lerpColors(LEAF_MID, LEAF_LIGHT, (t - 0.42) / 0.32);
  return out.lerpColors(LEAF_LIGHT, LEAF_HI, clamp((t - 0.74) / 0.26, 0, 1));
}

const TRUNK_LOW = new THREE.Color(0x4b3427);
const TRUNK_HIGH = new THREE.Color(0x7c5a41);

function makeLimb(from, to, rFrom, rTo, sides = 5) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(rTo, rFrom, len, sides, 1, false);
  geo.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  geo.applyQuaternion(q);
  geo.translate(from.x, from.y, from.z);
  return geo;
}

function makeTrunkGeometry(branches, height, rBottom, rTop, seed) {
  const rng = makeRng(seed);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(rTop, rBottom, height, 7, 5, false);
  trunk.translate(0, height / 2, 0);
  const pos = trunk.attributes.position;
  const bendX = (rng() - 0.5) * 0.7, bendZ = (rng() - 0.5) * 0.5;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const k = y / height;
    pos.setX(i, pos.getX(i) + Math.sin(k * Math.PI) * bendX * k);
    pos.setZ(i, pos.getZ(i) + Math.sin(k * Math.PI) * bendZ * k);
  }
  trunk.computeVertexNormals();
  parts.push(colorAttribute(stripTo(trunk), (x, y) => new THREE.Color().lerpColors(TRUNK_LOW, TRUNK_HIGH, clamp(y / height, 0, 1))));

  // root flares
  const nRoots = 5;
  for (let i = 0; i < nRoots; i++) {
    const a = (i / nRoots) * Math.PI * 2 + rng() * 0.5;
    const len = rBottom * (2.3 + rng() * 1.4);
    const root = new THREE.ConeGeometry(rBottom * 0.52, len, 5, 1);
    root.translate(0, len / 2, 0);
    root.rotateZ(Math.PI * 0.5 - 0.35);
    root.rotateY(-a);
    root.translate(Math.cos(a) * rBottom * 0.5, 0.25, Math.sin(a) * rBottom * 0.5);
    root.computeVertexNormals();
    parts.push(colorAttribute(stripTo(root), TRUNK_LOW.clone().lerp(TRUNK_HIGH, 0.25)));
  }

  // branches into the canopy
  for (const b of branches) {
    const limb = makeLimb(
      new THREE.Vector3(0, height * b.y0, 0),
      new THREE.Vector3(b.x, b.y, b.z),
      b.r0 || rTop * 0.85, b.r1 || rTop * 0.32, 5
    );
    limb.computeVertexNormals();
    parts.push(colorAttribute(stripTo(limb), TRUNK_LOW.clone().lerp(TRUNK_HIGH, 0.55)));
  }
  return mergeGeometries(parts, false);
}

/**
 * Build trunk + canopy geometries for a broadleaf tree. Local origin at ground.
 * lobes: [{x,y,z,r,sx,sy,sz}]
 */
function buildBroadleaf(seed, H, R, lobes, trunkR, branchTargets) {
  const trunkGeo = makeTrunkGeometry(branchTargets, H, trunkR, trunkR * 0.52, seed);
  const parts = [];
  let minY = Infinity, maxY = -Infinity;
  for (const l of lobes) {
    minY = Math.min(minY, l.y - l.r * l.sy);
    maxY = Math.max(maxY, l.y + l.r * l.sy);
  }
  const rng = makeRng(seed + 7);
  lobes.forEach((l, li) => {
    const g = new THREE.SphereGeometry(1, 11, 8);
    const pos = g.attributes.position;
    const ph = rng() * 10;
    for (let i = 0; i < pos.count; i++) {
      let px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      // lumpy painterly silhouette
      const bump = 1 + 0.13 * Math.sin(px * 3.2 + ph) * Math.sin(py * 2.6 + ph * 1.3)
                     + 0.09 * Math.sin(pz * 4.1 + ph * 0.7) + 0.05 * Math.sin((px + pz) * 6.0 + ph);
      px *= l.r * l.sx * bump;
      py *= l.r * l.sy * bump;
      pz *= l.r * l.sz * bump;
      // slightly flatten undersides
      if (py < -l.r * l.sy * 0.55) py = -l.r * l.sy * 0.55 + (py + l.r * l.sy * 0.55) * 0.55;
      pos.setXYZ(i, px, py, pz);
    }
    g.translate(l.x, l.y, l.z);
    g.computeVertexNormals();
    const lobe = stripTo(g, ['position', 'normal']);
    const lp = lobe.attributes.position;
    const ln = lobe.attributes.normal;
    const colors = new Float32Array(lp.count * 3);
    for (let i = 0; i < lp.count; i++) {
      const wx = lp.getX(i), wy = lp.getY(i), wz = lp.getZ(i);
      const yf = clamp((wy - minY) / Math.max(0.001, maxY - minY), 0, 1);
      const ny = ln.getY(i);
      const radial = clamp(Math.hypot(wx, wz) / (R * 1.15), 0, 1);
      const puff = Math.sin(wx * 0.9 + wz * 0.7 + li * 1.9) * 0.5 + 0.5;
      const t = clamp(yf * 0.54 + (ny * 0.5 + 0.5) * 0.32 + radial * 0.07 + puff * 0.17 - 0.08, 0, 1);
      const col = leafGradient(t, _colTmp);
      colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
    }
    lobe.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(lobe);
  });
  const canopyGeo = mergeGeometries(parts, false);
  return { trunkGeo, canopyGeo };
}

function ringLobes(R, count, ringY, ringR, lobeR, topR, topY, rng, yScale = 0.82) {
  const lobes = [{ x: 0, y: ringY + R * 0.22, z: 0, r: R * 0.70, sx: 1.04, sy: 0.86, sz: 1.0 }];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.45;
    const rr = ringR * (0.86 + rng() * 0.22);
    lobes.push({
      x: Math.cos(a) * rr, y: ringY + (rng() - 0.5) * R * 0.15, z: Math.sin(a) * rr,
      r: lobeR * (1.0 + rng() * 0.3), sx: 1.0, sy: yScale + (rng() - 0.5) * 0.12, sz: 0.98,
    });
  }
  lobes.push({ x: R * 0.12, y: ringY + R * 0.66, z: -R * 0.05, r: topR * 1.12, sx: 1.05, sy: 0.88, sz: 1.0 });
  lobes.push({ x: -R * 0.38, y: ringY + R * 0.5, z: R * 0.18, r: topR * 0.9, sx: 1.0, sy: 0.86, sz: 1.0 });
  return lobes;
}

function makeBroadleafPrototypes() {
  const protos = [];
  // A — classic rounded broadleaf
  {
    const rng = makeRng(101);
    const H = 7.2, R = 4.3;
    const lobes = ringLobes(R, 6, H * 0.86, R * 0.56, R * 0.56, R * 0.5, H * 0.88, rng, 0.86);
    const branches = [
      { x: R * 0.45, y: H * 1.05, z: R * 0.15, y0: 0.72, r0: 0.28, r1: 0.11 },
      { x: -R * 0.42, y: H * 1.0, z: R * 0.3, y0: 0.68, r0: 0.26, r1: 0.1 },
      { x: 0.05, y: H * 1.46, z: -R * 0.15, y0: 0.78, r0: 0.24, r1: 0.09 },
    ];
    protos.push({ ...buildBroadleaf(101, H, R, lobes, 0.62, branches), H });
  }
  // B — tall oval tree
  {
    const rng = makeRng(202);
    const H = 9.0, R = 3.9;
    const lobes = ringLobes(R, 6, H * 0.86, R * 0.46, R * 0.52, R * 0.58, H * 0.92, rng, 1.08);
    lobes.push({ x: 0.2, y: H * 1.55, z: 0.1, r: R * 0.52, sx: 1.0, sy: 1.1, sz: 1.0 });
    const branches = [
      { x: R * 0.35, y: H * 1.12, z: R * 0.2, y0: 0.7, r0: 0.27, r1: 0.1 },
      { x: -R * 0.38, y: H * 1.2, z: -R * 0.1, y0: 0.7, r0: 0.25, r1: 0.09 },
      { x: 0.15, y: H * 1.72, z: 0.1, y0: 0.8, r0: 0.22, r1: 0.08 },
    ];
    protos.push({ ...buildBroadleaf(202, H, R, lobes, 0.58, branches), H });
  }
  // C — wide shady oak
  {
    const rng = makeRng(303);
    const H = 6.6, R = 5.4;
    const lobes = ringLobes(R, 8, H * 0.82, R * 0.6, R * 0.52, R * 0.54, H * 0.86, rng, 0.8);
    lobes[0].r = R * 0.68;
    const branches = [
      { x: R * 0.55, y: H * 1.02, z: R * 0.2, y0: 0.66, r0: 0.33, r1: 0.13 },
      { x: -R * 0.52, y: H * 0.98, z: R * 0.22, y0: 0.64, r0: 0.3, r1: 0.12 },
      { x: 0.05, y: H * 1.38, z: 0, y0: 0.76, r0: 0.27, r1: 0.11 },
    ];
    protos.push({ ...buildBroadleaf(303, H, R, lobes, 0.78, branches), H });
  }
  // D — slender young tree
  {
    const rng = makeRng(404);
    const H = 5.4, R = 2.8;
    const lobes = ringLobes(R, 5, H * 0.88, R * 0.45, R * 0.56, R * 0.52, H * 0.92, rng, 1.0);
    const branches = [
      { x: R * 0.35, y: H * 1.08, z: 0.1, y0: 0.72, r0: 0.19, r1: 0.08 },
      { x: -R * 0.3, y: H * 1.28, z: -0.15, y0: 0.78, r0: 0.17, r1: 0.07 },
    ];
    protos.push({ ...buildBroadleaf(404, H, R, lobes, 0.36, branches), H });
  }
  return protos;
}

// ---------------------------------------------------------------------------
//  alpine pines
// ---------------------------------------------------------------------------
const PINE_DARK = new THREE.Color(0x224f45);
const PINE_MID = new THREE.Color(0x39705a);
const PINE_LIGHT = new THREE.Color(0x5a8d69);
const PINE_SNOW = new THREE.Color(0xe9f3fb);

function makePineGeometry(seed, H, R, tiers) {
  const rng = makeRng(seed);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.36, H * 0.55, 6, 2);
  trunk.translate(0, H * 0.275, 0);
  trunk.computeVertexNormals();
  parts.push(colorAttribute(stripTo(trunk), (x, y) => new THREE.Color().lerpColors(TRUNK_LOW, TRUNK_HIGH, clamp(y / H, 0, 1))));

  for (let k = 0; k < tiers; k++) {
    const f = k / (tiers - 1);
    const tierR = R * (1 - 0.74 * f) * (0.94 + rng() * 0.12);
    const tierH = H * (0.32 - 0.05 * f);
    const yBase = H * (0.19 + 0.62 * f);
    const cone = new THREE.ConeGeometry(tierR, tierH, 8, 2);
    const pos = cone.attributes.position;
    const wob = rng() * 8;
    for (let i = 0; i < pos.count; i++) {
      let px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      const kk = (py + tierH / 2) / tierH;
      const ang = Math.atan2(pz, px);
      const rr = 1 + 0.08 * Math.sin(ang * 4 + wob) * (1 - kk) + 0.05 * Math.sin(ang * 7 + kk * 5);
      px *= rr; pz *= rr;
      if (kk < 0.1) py -= 0.12 * tierR * (0.5 + 0.5 * Math.sin(ang * 3 + wob)); // droopy skirt
      pos.setXYZ(i, px, py + yBase + tierH / 2, pz);
    }
    cone.computeVertexNormals();
    const coneG = stripTo(cone, ['position', 'normal']);
    const cpos = coneG.attributes.position;
    const colors = new Float32Array(cpos.count * 3);
    for (let i = 0; i < cpos.count; i++) {
      const wx = cpos.getX(i), wy = cpos.getY(i), wz = cpos.getZ(i);
      const kk = clamp((wy - yBase) / tierH, 0, 1);
      const nz = fbm(wx * 1.4 + k * 2.1, wz * 1.4 + wy * 0.9, 2, seed + 3) * 0.5 + 0.5;
      let t = clamp(kk * 0.62 + f * 0.25 + (nz - 0.5) * 0.3, 0, 1);
      const col = _colTmp.lerpColors(PINE_DARK, PINE_MID, smoothstep(0, 0.55, t)).lerp(PINE_LIGHT, smoothstep(0.55, 0.95, t) * 0.85);
      // snow settles on the upper tiers & tips
      const snow = smoothstep(0.62, 0.9, kk + (nz - 0.5) * 0.4) * (0.35 + 0.65 * f) * smoothstep(0.25, 0.7, nz + f * 0.35);
      col.lerp(PINE_SNOW, clamp(snow * 0.9, 0, 0.88));
      colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
    }
    coneG.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(coneG);
  }
  return mergeGeometries(parts, false);
}

// ---------------------------------------------------------------------------
//  bushes & rocks
// ---------------------------------------------------------------------------
function makeBushGeometry(seed) {
  const rng = makeRng(seed);
  const parts = [];
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng();
    const r = i === 0 ? 1.0 : 0.62 + rng() * 0.25;
    const g = new THREE.SphereGeometry(1, 9, 7);
    const pos = g.attributes.position;
    const ph = rng() * 9;
    const cx = i === 0 ? 0 : Math.cos(a) * 0.72;
    const cz = i === 0 ? 0 : Math.sin(a) * 0.72;
    const cy = r * 0.52 + (i === 0 ? 0.2 : 0);
    for (let v = 0; v < pos.count; v++) {
      let px = pos.getX(v), py = pos.getY(v), pz = pos.getZ(v);
      const bump = 1 + 0.12 * Math.sin(px * 3 + ph) * Math.sin(pz * 3.4 + ph);
      px *= r * bump; py *= r * 0.78 * bump; pz *= r * bump;
      pos.setXYZ(v, px + cx, py + cy, pz + cz);
    }
    g.computeVertexNormals();
    const lobe = stripTo(g, ['position', 'normal']);
    const lp = lobe.attributes.position;
    const ln = lobe.attributes.normal;
    const colors = new Float32Array(lp.count * 3);
    for (let v = 0; v < lp.count; v++) {
      const yf = clamp(lp.getY(v) / 1.85, 0, 1);
      const nrmY = ln.getY(v) * 0.5 + 0.5;
      const col = leafGradient(clamp(yf * 0.55 + nrmY * 0.4 + (rng() - 0.5) * 0.15, 0, 1), _colTmp);
      colors[v * 3] = col.r; colors[v * 3 + 1] = col.g; colors[v * 3 + 2] = col.b;
    }
    lobe.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(lobe);
  }
  return mergeGeometries(parts, false);
}

const ROCK_WARM = new THREE.Color(0x9a8e84);
const ROCK_COOL = new THREE.Color(0x737b89);
const ROCK_DARK = new THREE.Color(0x565963);
const ROCK_MOSS = new THREE.Color(0x6c8a4e);

function makeRockGeometry(seed, stretch = [1, 0.72, 0.9]) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  g.deleteAttribute('uv');
  const pos = g.attributes.position;
  const rng = makeRng(seed);
  const o1 = rng() * 10, o2 = rng() * 10;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const bump = 1 + 0.19 * Math.sin(x * 3.4 + o1) * Math.cos(z * 2.9 + o2) + 0.12 * Math.sin(y * 4.3 + o1 * 1.4)
                   + 0.07 * Math.sin((x + y + z) * 6.1 + o2);
    // flatten base slightly
    let ny = y * stretch[1] * bump;
    if (ny < -0.45) ny = -0.45 + (ny + 0.45) * 0.4;
    pos.setXYZ(i, x * stretch[0] * bump, ny, z * stretch[2] * bump);
  }
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  const colors = new Float32Array(flat.attributes.position.count * 3);
  const nrm = flat.attributes.normal;
  const p2 = flat.attributes.position;
  for (let i = 0; i < p2.count; i++) {
    const wx = p2.getX(i), wy = p2.getY(i), wz = p2.getZ(i);
    const ny = nrm.getY(i);
    const n = fbm(wx * 1.7 + seed, wz * 1.7 + wy, 2, seed) * 0.5 + 0.5;
    const c = _colTmp.lerpColors(ROCK_WARM, ROCK_COOL, smoothstep(0.2, 0.8, n));
    c.lerp(ROCK_DARK, smoothstep(0.55, 0.95, fbm(wx * 3.1, wy * 3.4 + wz, 2, seed + 9) * 0.5 + 0.5) * 0.55);
    c.lerp(ROCK_MOSS, smoothstep(0.35, 0.85, ny) * smoothstep(0.45, 0.8, n) * 0.62);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}

// ---------------------------------------------------------------------------
//  grass shaders
// ---------------------------------------------------------------------------
const GRASS_VERT = /* glsl */`
attribute vec3 aTint;
attribute float aPhase;
uniform float uTime;
uniform float uWindStrength;
varying vec3 vTint;
varying float vH;
varying vec2 vUvG;
varying vec3 vWorldPos;
void main() {
  vec4 baseW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float t = uTime;
  float wave1 = sin(t * 1.65 + baseW.x * 0.17 + baseW.z * 0.12 + aPhase);
  float wave2 = sin(t * 2.8 + baseW.x * 0.41 - baseW.z * 0.23 + aPhase * 1.7);
  float gust = sin(baseW.x * 0.07 + baseW.z * 0.045 - t * 0.85);
  float bend = (wave1 * 0.5 + wave2 * 0.25 + gust * 0.55 + 0.22) * uWindStrength;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  float hh = uv.y;
  float hs = length(instanceMatrix[1].xyz);
  vec2 windDir = normalize(vec2(0.82, 0.42));
  wp.xz += windDir * bend * (0.12 + 0.2 * hs) * hh * hh;
  vTint = aTint;
  vH = hh;
  vUvG = uv;
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const GRASS_FRAG = /* glsl */`
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbient;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uNight;
uniform vec3 uCameraPos;
varying vec3 vTint;
varying float vH;
varying vec2 vUvG;
varying vec3 vWorldPos;
void main() {
  float h = clamp(vH, 0.0, 1.0);
  vec3 col = vTint * mix(0.46, 1.12, smoothstep(0.0, 0.94, h));
  // side shading across the blade gives each tuft some volume
  float edge = abs(vUvG.x - 0.5) * 2.0;
  col *= mix(1.04, 0.84, edge);
  float sun = clamp(uSunDir.y * 1.25 + 0.12, 0.2, 1.0);
  vec3 c = col * (uAmbient * 0.9 + uSunColor * 0.46 * sun);
  // warm, sun-through-the-blade glow at the tips
  c += uSunColor * vTint * smoothstep(0.45, 1.0, h) * 0.26 * (1.0 - 0.45 * uNight);
  float dist = length(vWorldPos - uCameraPos);
  float f = 1.0 - exp(-uFogDensity * uFogDensity * 0.72 * dist * dist);
  gl_FragColor = vec4(mix(c, uFogColor, f), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const FLOWER_VERT = /* glsl */`
attribute float aFlower;
attribute float aPhase;
attribute vec3 aTint;
uniform float uTime;
uniform float uWindStrength;
varying vec2 vUvAtlas;
varying vec3 vTint;
varying float vH;
varying vec3 vWorldPos;
void main() {
  vec4 baseW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float t = uTime;
  float wave1 = sin(t * 1.65 + baseW.x * 0.17 + baseW.z * 0.12 + aPhase);
  float wave2 = sin(t * 2.8 + baseW.x * 0.41 - baseW.z * 0.23 + aPhase * 1.7);
  float gust = sin(baseW.x * 0.07 + baseW.z * 0.045 - t * 0.85);
  float bend = (wave1 * 0.5 + wave2 * 0.25 + gust * 0.55 + 0.22) * uWindStrength;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  float hh = uv.y;
  vec2 windDir = normalize(vec2(0.82, 0.42));
  wp.xz += windDir * bend * 0.30 * hh * hh;
  vUvAtlas = vec2((uv.x + aFlower) * 0.25, uv.y);
  vTint = aTint;
  vH = hh;
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FLOWER_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tAtlas;
uniform vec3 uSunColor;
uniform vec3 uAmbient;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uNight;
uniform vec3 uCameraPos;
varying vec2 vUvAtlas;
varying vec3 vTint;
varying float vH;
varying vec3 vWorldPos;
void main() {
  vec4 tex = texture2D(tAtlas, vUvAtlas);
  if (tex.a < 0.42) discard;
  vec3 c = tex.rgb * vTint;
  c *= uAmbient * 0.85 + uSunColor * 0.58 * (0.72 + 0.3 * clamp(vH, 0.0, 1.0));
  c += uSunColor * tex.rgb * smoothstep(0.68, 1.0, vH) * 0.14 * (1.0 - 0.4 * uNight);
  float dist = length(vWorldPos - uCameraPos);
  float f = 1.0 - exp(-uFogDensity * uFogDensity * 0.7 * dist * dist);
  gl_FragColor = vec4(mix(c, uFogColor, f), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeGrassGeometry() {
  const positions = [], uvs = [], indices = [];
  const blades = [
    { ang: 0.0, ox: 0.0, oz: 0.0 },
    { ang: 2.12, ox: 0.04, oz: -0.03 },
    { ang: 4.3, ox: -0.035, oz: 0.04 },
  ];
  const levels = [0, 0.36, 0.7, 1.0];
  const widths = [0.068, 0.057, 0.038, 0.003];
  const curve = [0.0, 0.05, 0.15, 0.31];
  let vi = 0;
  for (const b of blades) {
    const ca = Math.cos(b.ang), sa = Math.sin(b.ang);
    const base = vi;
    for (let l = 0; l < 4; l++) {
      const y = levels[l];
      const cx = curve[l] * (1 - l * 0.04);
      const w = widths[l];
      for (const side of [-1, 1]) {
        const lx = cx, lz = side * w;
        const wx = lx * ca - lz * sa + b.ox;
        const wz = lx * sa + lz * ca + b.oz;
        positions.push(wx, y, wz);
        uvs.push(side === -1 ? 0 : 1, y);
        vi++;
      }
      if (l < 3) {
        const a = base + l * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

function makeFlowerGeometry() {
  const w = 0.56, h = 0.7;
  const pos = [
    -w / 2, 0, 0, w / 2, 0, 0, w / 2, h, 0, -w / 2, h, 0,
    0, 0, -w / 2, 0, 0, w / 2, 0, h, w / 2, 0, h, -w / 2,
  ];
  const uv = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
  const idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function makeFlowerAtlas() {
  const cell = 128, cols = 4;
  const canvas = document.createElement('canvas');
  canvas.width = cell * cols; canvas.height = cell;
  const ctx = canvas.getContext('2d');
  const kinds = [
    { petal: '#fffaf0', edge: '#efe4ff', center: '#ffd24f', stem: '#4f8a44' }, // daisy
    { petal: '#ffd64f', edge: '#ffb13a', center: '#d47a25', stem: '#4f8e45' }, // buttercup
    { petal: '#ffb4cd', edge: '#ff8fb7', center: '#ffe08a', stem: '#4e8a46' }, // cosmos
    { petal: '#9fb4ff', edge: '#7d94f2', center: '#ffe9a6', stem: '#4f8b4a' }, // bluebell poppy
  ];
  kinds.forEach((k, ci) => {
    ctx.save();
    ctx.translate(ci * cell, 0);
    // stem
    ctx.strokeStyle = k.stem;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(64, 128);
    ctx.quadraticCurveTo(58, 92, 64, 66);
    ctx.stroke();
    // leaves
    ctx.fillStyle = k.stem;
    for (const [lx, ly, rot, s] of [[56, 106, -0.7, 1], [70, 95, 0.7, 0.85]]) {
      ctx.save();
      ctx.translate(lx, ly); ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, 15 * s, 5.5 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // petals
    const cx = 64, cy = 60;
    const petals = 6;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2 - Math.PI / 2 + (ci === 2 ? 0.3 : 0);
      const px = cx + Math.cos(a) * 26, py = cy + Math.sin(a) * 26;
      const grad = ctx.createRadialGradient(px, py, 2, px, py, 24);
      grad.addColorStop(0, k.petal);
      grad.addColorStop(0.72, k.petal);
      grad.addColorStop(1, k.edge);
      ctx.fillStyle = grad;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a + Math.PI / 2);
      ctx.beginPath();
      ctx.ellipse(0, 0, 15, 21, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // center
    const cg = ctx.createRadialGradient(cx - 3, cy - 3, 1, cx, cy, 15);
    cg.addColorStop(0, '#fff3b8');
    cg.addColorStop(0.45, k.center);
    cg.addColorStop(1, '#b96a22');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, cy, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

// ---------------------------------------------------------------------------
//  scatter definitions
// ---------------------------------------------------------------------------
const FOREST_CLUSTERS = [
  // x, z, radius, strength
  [-186, 112, 58, 0.95], [-224, 36, 52, 0.9], [-160, -36, 44, 0.8], [-94, 198, 58, 0.9],
  [178, 96, 60, 0.95], [224, 28, 48, 0.85], [112, 190, 62, 0.9], [16, 226, 76, 0.85],
  [126, -92, 36, 0.82], [-136, -92, 38, 0.78], [198, -136, 46, 0.75], [-218, -156, 44, 0.62],
  [262, 156, 48, 0.8], [-100, 46, 24, 0.72], [104, 48, 28, 0.74], [-36, 172, 36, 0.36],
  [64, 152, 32, 0.32], [72, -42, 24, 0.66], [-78, -56, 20, 0.55],
];

function forestProb(x, z) {
  let p = 0.045;
  for (const c of FOREST_CLUSTERS) {
    const dx = (x - c[0]) / c[2], dz = (z - c[1]) / c[2];
    const g = Math.exp(-0.5 * (dx * dx + dz * dz));
    const v = g * c[3];
    if (v > p) p = v;
  }
  return p;
}

function sampleLand(rng, xMin, xMax, zMin, zMax) {
  const x = lerp(xMin, xMax, rng());
  const z = lerp(zMin, zMax, rng());
  return [x, z, heightAt(x, z)];
}

// ---------------------------------------------------------------------------
//  main vegetation builder
// ---------------------------------------------------------------------------
export function createVegetation(scene) {
  const group = new THREE.Group();
  group.name = 'vegetation';
  scene.add(group);

  const rng = makeRng(90210);
  const shared = {
    uTime: { value: 0 },
    uWindStrength: { value: 1.0 },
    uCameraPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.6, 0.2).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1d6) },
    uAmbient: { value: new THREE.Color(0x9fc4d8) },
    uFogColor: { value: new THREE.Color(0xaed9ef) },
    uFogDensity: { value: 0.00046 },
    uNight: { value: 0 },
  };

  const toonRamp = makeToonRamp();
  const leafMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp });
  const trunkMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp });
  addWindSway(leafMat, shared, 'leaf-sway-v2', { amp: 0.14, freq: 0.62, heightExpr: 'smoothstep(2.6, 8.8, transformed.y)' });
  addWindSway(trunkMat, shared, 'trunk-sway-v1', { amp: 0.012, freq: 0.5, heightExpr: 'smoothstep(3.0, 9.0, transformed.y)' });
  const pineMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp });
  addWindSway(pineMat, shared, 'pine-sway-v1', { amp: 0.10, freq: 0.55, heightExpr: 'smoothstep(3.2, 11.0, transformed.y)' });
  const bushMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp });
  addWindSway(bushMat, shared, 'bush-sway-v1', { amp: 0.05, freq: 0.7, heightExpr: 'smoothstep(0.2, 1.6, transformed.y)' });
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0, flatShading: true });

  // ============================================================ broadleaf trees
  const protos = makeBroadleafPrototypes();
  const treeInstances = protos.map(() => []);
  const treeTargets = [136, 86, 88, 58];
  const treeCounts = [0, 0, 0, 0];
  let guard = 0;
  const pickProto = () => {
    const r = rng();
    return r < 0.32 ? 0 : r < 0.56 ? 1 : r < 0.82 ? 2 : 3;
  };
  while (treeCounts.reduce((a, b) => a + b, 0) < 368 && guard++ < 20000) {
    const [x, z, h] = sampleLand(rng, -255, 265, -160, 252);
    if (h < 1.6 || h > 56) continue;
    const ld = lakeDistance(x, z);
    if (ld < 1.02) continue;
    if (isGlacierZone(x, z)) continue;
    const s = slopeAt(x, z);
    if (s > 0.95) continue;
    if (!scatterClearance(x, z, 2.5)) continue;
    if (inVistaCorridor(x, z, 19)) continue;
    if (isNearPath(x, z, 3.4)) continue;
    const p = forestProb(x, z);
    if (rng() > p) continue;
    const pi = pickProto();
    if (treeCounts[pi] >= treeTargets[pi]) continue;
    treeCounts[pi]++;
    const scale = 1.18 + rng() * 0.68;
    treeInstances[pi].push({ x, y: h - 0.35 * scale, z, rotY: rng() * Math.PI * 2, s: scale });
  }
  // hand-placed framing & landmark trees (mainland)
  const manualBroadleaf = [
    [-93, 121, 1.24, 0], [-102, 104, 1.05, 2], [-22, 118, 1.06, 2], [-6, 99, 0.94, 0],
    [71, 113, 1.06, 1], [88, 91, 0.96, 0], [22, 127, 0.92, 3], [-18, 137, 0.95, 1],
    [-110, 71, 0.9, 0], [-168, 68, 1.05, 2], [136, 42, 0.98, 1], [176, 43, 1.0, 0],
    [121, 9, 1.08, 2], [195, -6, 0.9, 1], [-290, 0, 0.55, 0], [290, 0, 0.55, 0],
    // island trees
    [-3.5, -33.5, 1.15, 1], [32.5, -11.0, 1.12, 0], [3.5, -42.5, 1.0, 1], [14, -46.5, 0.86, 3],
    // islets
    [67, -78.5, 0.82, 2], [-64, 29.5, 0.9, 0], [-47, -93, 0.95, 1],
  ];
  for (const [x, z, sc, pi] of manualBroadleaf) {
    treeInstances[pi].push({ x, y: heightAt(x, z) - 0.38 * sc, z, rotY: rng() * Math.PI * 2, s: sc });
  }

  const dummy = new THREE.Object3D();
  function makeInstanced(geo, mat, list, opts = {}) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(t.rx || 0, t.rotY || 0, t.rz || 0);
      if (Array.isArray(t.s)) dummy.scale.set(t.s[0], t.s[1], t.s[2]);
      else dummy.scale.setScalar(t.s || 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = opts.castShadow !== false;
    mesh.receiveShadow = opts.receiveShadow !== false;
    mesh.frustumCulled = false;
    mesh.layers.set(opts.layer ?? 0);
    group.add(mesh);
    return mesh;
  }
  protos.forEach((p, i) => {
    makeInstanced(p.trunkGeo, trunkMat, treeInstances[i]);
    makeInstanced(p.canopyGeo, leafMat, treeInstances[i]);
  });

  // ============================================================ alpine pines
  const pineProtos = [
    makePineGeometry(811, 12.5, 3.6, 6),
    makePineGeometry(822, 15.5, 4.0, 7),
    makePineGeometry(833, 9.0, 2.9, 5),
  ];
  const pineInstances = [[], [], []];
  const pineTargets = [34, 30, 38];
  const pineClusters = [
    [-190, -112, 44, 0.85], [-112, -124, 34, 0.68], [112, -138, 46, 0.85], [172, -156, 46, 0.78],
    [222, -90, 44, 0.7], [-236, -72, 46, 0.7], [146, -76, 30, 0.6], [-152, -64, 30, 0.55],
    [258, -170, 46, 0.7], [-262, -180, 50, 0.7],
  ];
  const pineProb = (x, z) => {
    let p = 0.03;
    for (const c of pineClusters) {
      const dx = (x - c[0]) / c[2], dz = (z - c[1]) / c[2];
      const v = Math.exp(-0.5 * (dx * dx + dz * dz)) * c[3];
      if (v > p) p = v;
    }
    return p;
  };
  guard = 0;
  while (pineInstances[0].length + pineInstances[1].length + pineInstances[2].length < 114 && guard++ < 12000) {
    const [x, z, h] = sampleLand(rng, -280, 280, -250, -48);
    if (h < 7 || h > 82) continue;
    if (isGlacierZone(x, z)) continue;
    // extra margin around the ice corridor
    const cxg = glacierCenterXLocal(z);
    if (Math.abs(x - cxg) < 52) continue;
    if (x > -42 && x < 46 && z < -62) continue; // keep the glacier vista clear
    const s = slopeAt(x, z);
    if (s > 1.0) continue;
    if (!scatterClearance(x, z, 2)) continue;
    if (rng() > pineProb(x, z)) continue;
    const pi = Math.floor(rng() * 3);
    if (pineInstances[pi].length >= pineTargets[pi]) continue;
    const sc = 1.05 + rng() * 0.65;
    pineInstances[pi].push({ x, y: h - 0.25 * sc, z, rotY: rng() * Math.PI * 2, s: sc });
  }
  const manualPines = [
    [58, -102, 1.05, 2], [-58, -108, 0.98, 2], [84, -120, 1.05, 0], [-72, -116, 1.0, 1],
  ];
  for (const [x, z, sc, pi] of manualPines) {
    const h = heightAt(x, z);
    if (h > 1.8) pineInstances[pi].push({ x, y: h - 0.2 * sc, z, rotY: rng() * 6, s: sc });
  }
  pineProtos.forEach((geo, i) => makeInstanced(geo, pineMat, pineInstances[i]));

  // ============================================================ bushes
  const bushProtos = [makeBushGeometry(31), makeBushGeometry(47), makeBushGeometry(59)];
  const bushInstances = [[], [], []];
  const manualBushes = [
    [8.5, -13.0, 0.75, 0], [1.2, -12.5, 0.85, 1], [-1.5, -17.2, 0.7, 2], [29.4, -37.2, 0.95, 0],
    [18.0, -31.0, 0.8, 1], [26.5, -15.5, 0.7, 2], [66, -85, 0.75, 1], [-63, 24, 0.8, 0],
    [-42.5, -93, 0.9, 2], [72, 49, 0.65, 0], [-53, 127, 0.8, 1], [35, 138, 0.6, 0],
    [63, 115, 0.9, 1], [30.5, 117, 0.72, 2], [-131, 44, 0.8, 0], [166, 28, 0.82, 2],
    [-79, 124, 0.75, 0], [-107, 115, 0.85, 1], [-44, 166, 0.7, 2],
  ];
  for (const [x, z, sc, pi] of manualBushes) {
    const h = heightAt(x, z);
    if (h > 0.8) bushInstances[pi].push({ x, y: h - 0.08 * sc, z, rotY: rng() * 6.28, s: sc });
  }
  guard = 0;
  while (bushInstances[0].length + bushInstances[1].length + bushInstances[2].length < 160 && guard++ < 8000) {
    const [x, z, h] = sampleLand(rng, -235, 245, -130, 238);
    if (h < 1.0 || h > 68) continue;
    if (lakeDistance(x, z) < 1.01) continue;
    if (isGlacierZone(x, z)) continue;
    if (slopeAt(x, z) > 1.0) continue;
    if (!scatterClearance(x, z, 1.5)) continue;
    if (inVistaCorridor(x, z, 15)) continue;
    if (isNearPath(x, z, 2.2)) continue;
    const nearShore = Math.exp(-Math.pow((lakeDistance(x, z) - 1.05) * 14, 2));
    const p = Math.min(0.9, forestProb(x, z) * 0.55 + nearShore * 0.25 + 0.03);
    if (rng() > p) continue;
    const pi = Math.floor(rng() * 3);
    const sc = 0.7 + rng() * 0.75;
    bushInstances[pi].push({ x, y: h - 0.08 * sc, z, rotY: rng() * 6.28, s: sc });
  }
  bushProtos.forEach((geo, i) => makeInstanced(geo, bushMat, bushInstances[i]));

  // ============================================================ rocks
  const rockProtos = [
    makeRockGeometry(111, [1.0, 0.7, 0.86]),
    makeRockGeometry(222, [0.85, 1.0, 0.9]),
    makeRockGeometry(333, [1.1, 0.55, 0.95]),
  ];
  const rockInstances = [[], [], []];
  const manualRocks = [
    [-73, 129, 0.75, 0], [-52, 147, 0.55, 2], [13, -34.5, 0.8, 1], [31.5, -35.5, 0.62, 0],
    [34, 110, 0.7, 0], [47, 114, 0.62, 2], [152, 25, 0.7, 1], [-140, 39, 0.6, 0],
    [-36, 110, 0.6, 1], [113, -106, 0.85, 0], [-115, -108, 0.8, 2],
  ];
  for (const [x, z, sc, pi] of manualRocks) {
    const h = heightAt(x, z);
    rockInstances[pi].push({ x, y: h + sc * 0.15, z, rotY: rng() * 6.28, s: sc });
  }
  guard = 0;
  while (rockInstances[0].length + rockInstances[1].length + rockInstances[2].length < 86 && guard++ < 5000) {
    const [x, z, h] = sampleLand(rng, -252, 260, -210, 242);
    if (h < 0.4 || h > 120) continue;
    if (lakeDistance(x, z) < 0.96) continue;
    if (isGlacierZone(x, z)) continue;
    if (!scatterClearance(x, z, 1.5)) continue;
    if (inVistaCorridor(x, z, 10)) continue;
    if (isNearPath(x, z, 2.2)) continue;
    const nearShore = Math.exp(-Math.pow((lakeDistance(x, z) - 1.04) * 11, 2));
    const p = 0.18 + nearShore * 0.5 + smoothstep(10, 80, h) * 0.35;
    if (rng() > p) continue;
    const pi = Math.floor(rng() * 3);
    const sc = 0.5 + rng() * 1.45 + (h > 40 ? rng() * 0.8 : 0);
    rockInstances[pi].push({ x, y: h + sc * 0.12, z, rotY: rng() * 6.28, rx: (rng() - 0.5) * 0.25, rz: (rng() - 0.5) * 0.25, s: [sc, sc * (0.8 + rng() * 0.3), sc] });
  }
  rockProtos.forEach((geo, i) => makeInstanced(geo, rockMat, rockInstances[i]));

  // ============================================================ grass
  const grassGeo = makeGrassGeometry();
  const grassMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: shared.uTime,
      uWindStrength: shared.uWindStrength,
      uCameraPos: shared.uCameraPos,
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uAmbient: shared.uAmbient,
      uFogColor: shared.uFogColor,
      uFogDensity: shared.uFogDensity,
      uNight: shared.uNight,
    },
    vertexShader: GRASS_VERT,
    fragmentShader: GRASS_FRAG,
    side: THREE.DoubleSide,
    fog: false,
  });

  const grassPalette = [
    new THREE.Color(0x3d7f41), new THREE.Color(0x4f9647), new THREE.Color(0x63a94c),
    new THREE.Color(0x7fbd54), new THREE.Color(0x9ccc60), new THREE.Color(0xb5d46b),
  ];
  const dryPalette = [new THREE.Color(0x8fa554), new THREE.Color(0xb1bb63), new THREE.Color(0xc6c474), new THREE.Color(0x6e9a4c)];
  const grassPositions = [];
  const grassColors = [];
  const grassPhases = [];
  const GRASS_COUNT = 50000;
  let gGuard = 0;
  let gPlaced = 0;
  while (gPlaced < GRASS_COUNT && gGuard++ < 320000) {
    const x = lerp(-242, 246, rng());
    const z = lerp(-146, 250, rng());
    // focus density around landmarks, the lake basin and the traveller's start
    const focus = Math.max(
      gauss2(x, z, -58, 132, 110, 92),
      gauss2(x, z, 28, 86, 185, 140),
      gauss2(x, z, 16, -24, 44, 40),
      gauss2(x, z, -142, 48, 74, 68),
      gauss2(x, z, 156, 18, 68, 68),
      gauss2(x, z, 52, 122, 46, 40)
    );
    const weight = 0.30 + 0.70 * Math.min(1, focus * 1.35);
    if (rng() > weight) continue;
    const h = heightAt(x, z);
    if (h < 0.85 || h > 74) continue;
    if (lakeDistance(x, z) < 1.012) continue;
    if (isGlacierZone(x, z)) continue;
    const sl = slopeAt(x, z, 1.5);
    if (sl > 1.05) continue;
    if (distToPath(x, z) < 1.0) continue;
    if (grassClearingAt(x, z)) continue;
    // thinner on steep or high alpine ground
    if (rng() < smoothstep(0.55, 1.05, sl) * 0.65) continue;
    if (h > 40 && rng() < smoothstep(40, 74, h) * 0.55) continue;
    // short grass on the ferry terrace & camp so props sit nicely
    let hs = 0.52 + rng() * 0.5;
    if (h < 3.2 && z > 100) hs *= 0.62 + 0.2 * rng();
    if (h > 44) hs *= 0.82;
    const ws = 0.78 + rng() * 0.5;
    // colour
    const n = fbm(x * 0.04 + 7.2, z * 0.04 - 2.1, 2, 555) * 0.5 + 0.5;
    let c;
    if (n + (rng() - 0.5) * 0.25 > 0.58) {
      c = dryPalette[Math.floor(rng() * dryPalette.length)];
    } else {
      c = grassPalette[Math.floor(clamp(rng() * grassPalette.length + (n - 0.45) * 2, 0, grassPalette.length - 1))];
    }
    grassPositions.push(x, h - 0.02, z, ws, hs, ws);
    grassColors.push(c.r, c.g, c.b);
    grassPhases.push(rng() * 6.28);
    gPlaced++;
  }
  // extra-dense meadow around the starting knoll, where the camera lingers most
  let extraPlaced = 0, eGuard = 0;
  const EXTRA_GRASS = 14000;
  while (extraPlaced < EXTRA_GRASS && eGuard++ < 90000) {
    const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * 62;
    const x = -60 + Math.cos(a) * rr, z = 142 + Math.sin(a) * rr;
    const h = heightAt(x, z);
    if (h < 1.2 || lakeDistance(x, z) < 1.015) continue;
    if (distToPath(x, z) < 1.0) continue;
    if (grassClearingAt(x, z)) continue;
    if (scatterClearance(x, z, -4)) continue; // allow a few tufts inside clearing margins but not on structures
    if (slopeAt(x, z, 1.3) > 0.9) continue;
    let hs = 0.44 + rng() * 0.42; // shorter, thicker lawn near the lookout
    if (h < 3.5 && z > 116) hs *= 0.7;
    const ws = 0.75 + rng() * 0.5;
    const n = fbm(x * 0.05 + 1.2, z * 0.05 - 3.3, 2, 777) * 0.5 + 0.5;
    const c2 = (n > 0.58 && rng() < 0.4) ? dryPalette[Math.floor(rng() * dryPalette.length)] : grassPalette[Math.floor(clamp(rng() * 4.2 + n * 1.2, 0, grassPalette.length - 1))];
    grassPositions.push(x, h - 0.02, z, ws, hs, ws);
    grassColors.push(c2.r, c2.g, c2.b);
    grassPhases.push(rng() * 6.28);
    extraPlaced++;
  }
  const grassCount = grassPhases.length;
  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
  const mMat = new THREE.Matrix4(), mPos = new THREE.Vector3(), mQuat = new THREE.Quaternion(), mScale = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < grassCount; i++) {
    mPos.set(grassPositions[i * 6], grassPositions[i * 6 + 1], grassPositions[i * 6 + 2]);
    mQuat.setFromAxisAngle(yAxis, rng() * Math.PI * 2);
    mScale.set(grassPositions[i * 6 + 3], grassPositions[i * 6 + 4], grassPositions[i * 6 + 5]);
    mMat.compose(mPos, mQuat, mScale);
    grassMesh.setMatrixAt(i, mMat);
  }
  grassGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(grassColors), 3));
  grassGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(grassPhases), 1));
  grassMesh.instanceMatrix.needsUpdate = true;
  grassMesh.frustumCulled = false;
  grassMesh.layers.set(LAYERS.DETAIL);
  group.add(grassMesh);

  // --- golden wheat around the windmill --------------------------------------
  const wheatPositions = [], wheatColors = [], wheatPhases = [];
  const wheatPalette = [new THREE.Color(0xd2a948), new THREE.Color(0xe0bd5c), new THREE.Color(0xbd903c), new THREE.Color(0xe8cc7a)];
  let wGuard = 0;
  while (wheatPhases.length < 6200 && wGuard++ < 20000) {
    const a = rng() * Math.PI * 2;
    const rr = 9.5 + Math.sqrt(rng()) * 19.5 + Math.sin(a * 3 + 1.2) * 2.0;
    const x = -142 + Math.cos(a) * rr, z = 48 + Math.sin(a) * rr * 0.92;
    const h = heightAt(x, z);
    if (h < 25) continue;
    if (lakeDistance(x, z) < 1.02) continue;
    if (distToPath(x, z) < 1.3) continue;
    if (!scatterClearance(x, z, -2.5)) continue;
    // leave a gap for the footpath from the south-east
    const pa = Math.atan2(z - 48, x + 142);
    if (Math.abs(pa - 0.72) < 0.16) continue;
    const hs = 0.86 + rng() * 0.5;
    const ws = 0.9 + rng() * 0.4;
    wheatPositions.push(x, h - 0.02, z, ws, hs, ws);
    const c = wheatPalette[Math.floor(rng() * wheatPalette.length)];
    wheatColors.push(c.r, c.g, c.b);
    wheatPhases.push(rng() * 6.28);
  }
  const wheatGeo = grassGeo.clone();
  // remove inherited instance attributes? clone carries geometry attributes only, fine
  const wheatMesh = new THREE.InstancedMesh(wheatGeo, grassMat, wheatPhases.length);
  for (let i = 0; i < wheatPhases.length; i++) {
    mPos.set(wheatPositions[i * 6], wheatPositions[i * 6 + 1], wheatPositions[i * 6 + 2]);
    mQuat.setFromAxisAngle(yAxis, rng() * Math.PI * 2);
    mScale.set(wheatPositions[i * 6 + 3], wheatPositions[i * 6 + 4], wheatPositions[i * 6 + 5]);
    mMat.compose(mPos, mQuat, mScale);
    wheatMesh.setMatrixAt(i, mMat);
  }
  wheatGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(wheatColors), 3));
  wheatGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(wheatPhases), 1));
  wheatMesh.instanceMatrix.needsUpdate = true;
  wheatMesh.frustumCulled = false;
  wheatMesh.layers.set(LAYERS.DETAIL);
  group.add(wheatMesh);

  // ============================================================ wildflowers
  const flowerGeo = makeFlowerGeometry();
  const flowerMat = new THREE.ShaderMaterial({
    uniforms: {
      tAtlas: { value: makeFlowerAtlas() },
      uTime: shared.uTime,
      uWindStrength: shared.uWindStrength,
      uCameraPos: shared.uCameraPos,
      uSunColor: shared.uSunColor,
      uAmbient: shared.uAmbient,
      uFogColor: shared.uFogColor,
      uFogDensity: shared.uFogDensity,
      uNight: shared.uNight,
    },
    vertexShader: FLOWER_VERT,
    fragmentShader: FLOWER_FRAG,
    side: THREE.DoubleSide,
    fog: false,
  });
  const FLOWER_PATCHES = [
    [-47, 128, 12, 0], [-79, 110, 14, 1], [-23, 119, 11, 2], [74, 116, 15, 3],
    [90, 136, 13, 1], [-106, 94, 15, 0], [-178, 86, 14, 1], [-162, 25, 13, 2],
    [120, 62, 17, 3], [146, 43, 13, 0], [190, 58, 15, 1], [20, 170, 17, 0],
    [-28, 194, 15, 2], [112, 198, 15, 3], [-180, 168, 15, 1], [204, 122, 14, 2],
    [8, -26, 8, 0], [24, -15, 8, 2], [16, -39, 7, 1], [-5, -14, 6, 3],
  ];
  const flMatrices = [], flColors = [], flPhases = [], flKinds = [];
  for (const [cx, cz, rad, kind] of FLOWER_PATCHES) {
    const nTry = Math.floor(rad * rad * 3.0);
    for (let i = 0; i < nTry; i++) {
      const a = rng() * Math.PI * 2;
      const rr = Math.sqrt(rng()) * rad * (0.75 + 0.35 * fbm(Math.cos(a) * 2 + cx, Math.sin(a) * 2 + cz, 2, 9));
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      const h = heightAt(x, z);
      if (h < 1.3 || h > 55) continue;
      if (lakeDistance(x, z) < 1.02) continue;
      if (slopeAt(x, z, 1.4) > 0.95) continue;
      if (distToPath(x, z) < 1.5) continue;
      const sc = 0.78 + rng() * 0.55;
      const k = rng() < 0.82 ? kind : Math.floor(rng() * 4);
      flMatrices.push({ x, y: h - 0.01, z, rotY: rng() * 6.28, s: sc });
      const v = 0.9 + rng() * 0.2;
      flColors.push(v, v, v);
      flPhases.push(rng() * 6.28);
      flKinds.push(k);
    }
  }
  // sparse lone flowers everywhere
  let fGuard = 0;
  let extra = 0;
  while (extra < 1500 && fGuard++ < 20000) {
    const x = lerp(-210, 220, rng()), z = lerp(-90, 235, rng());
    const h = heightAt(x, z);
    if (h < 1.3 || h > 50 || lakeDistance(x, z) < 1.03 || isGlacierZone(x, z)) continue;
    if (slopeAt(x, z, 1.5) > 0.8) continue;
    if (rng() > 0.25 + forestProb(x, z) * 0.2) continue;
    const sc = 0.7 + rng() * 0.5;
    flMatrices.push({ x, y: h - 0.01, z, rotY: rng() * 6.28, s: sc });
    const v = 0.88 + rng() * 0.22;
    flColors.push(v, v, v);
    flPhases.push(rng() * 6.28);
    flKinds.push(Math.floor(rng() * 4));
    extra++;
  }
  const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, flMatrices.length);
  for (let i = 0; i < flMatrices.length; i++) {
    const t = flMatrices[i];
    mPos.set(t.x, t.y, t.z);
    mQuat.setFromAxisAngle(yAxis, t.rotY);
    mScale.setScalar(t.s);
    mMat.compose(mPos, mQuat, mScale);
    flowerMesh.setMatrixAt(i, mMat);
  }
  flowerGeo.setAttribute('aFlower', new THREE.InstancedBufferAttribute(new Float32Array(flKinds), 1));
  flowerGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(flPhases), 1));
  flowerGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(flColors), 3));
  flowerMesh.instanceMatrix.needsUpdate = true;
  flowerMesh.frustumCulled = false;
  flowerMesh.layers.set(LAYERS.DETAIL);
  group.add(flowerMesh);

  // ============================================================ API
  function applyParams(p) {
    shared.uSunDir.value.copy(p.sunDir);
    shared.uSunColor.value.copy(p.sunColor);
    shared.uAmbient.value.copy(p.hemiSky).lerp(p.hemiGround, 0.42).multiplyScalar(0.86);
    shared.uFogColor.value.copy(p.fogColor);
    shared.uFogDensity.value = p.fogDensity;
    shared.uNight.value = p.night;
    shared.uWindStrength.value = 0.85 + 0.35 * Math.sin(0.7);
  }

  function update(time, camera) {
    shared.uTime.value = time;
    shared.uCameraPos.value.copy(camera.position);
    shared.uWindStrength.value = 1.0 + 0.22 * Math.sin(time * 0.37) + 0.1 * Math.sin(time * 0.83);
  }

  return { group, applyParams, update, _debug: { leafMat, trunkMat, grassCount, flowerCount: flMatrices.length, wheatCount: wheatPhases.length, treeInstances } };
}

// local helper to avoid circular import (centerline)
function glacierCenterXLocal(z) {
  const zStart = -136;
  const d = z - zStart;
  return -10 + 34 * Math.sin(d * 0.0125) + 8 * Math.sin(d * 0.031);
}

const GRASS_CLEARINGS = [[91, -110, 9.5], [143, 27, 6], [44, 126, 4.5]];
function grassClearingAt(x, z) {
  for (const g of GRASS_CLEARINGS) {
    const dx = x - g[0], dz = z - g[1];
    if (dx * dx + dz * dz < g[2] * g[2]) return true;
  }
  return false;
}

const _colTmp = new THREE.Color();
