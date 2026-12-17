import * as THREE from 'three';
import { fbm, smoothstep, clamp, lerp, makeRng } from '../core/noise.js';
import {
  WORLD, glacierCenterX, glacierHalfWidth, glacierBedHeight, glacierT, heightAt,
} from './height.js';

const ICE_VERT = /* glsl */`
attribute vec4 aData; // x: crevasse, y: edge/moraine, z: t, w: type (0 surface, 1 cliff)
attribute vec2 aMisc; // x: variation, y: cross position |u|
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec4 vData;
varying vec2 vMisc;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vData = aData;
  vMisc = aMisc;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const ICE_FRAG = /* glsl */`
precision highp float;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmb;
uniform vec3 uGroundAmb;
uniform vec3 uIceLight;
uniform vec3 uIceMid;
uniform vec3 uIceDeep;
uniform vec3 uSnow;
uniform vec3 uMoraine;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uNight;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec4 vData;
varying vec2 vMisc;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1,0)), f.x), mix(hash12(i + vec2(0,1)), hash12(i + vec2(1,1)), f.x), f.y);
}

void main() {
  vec3 N = normalize(vNormalW);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 sunD = normalize(uSunDir);
  float ndl = dot(N, sunD);
  float crev = clamp(vData.x, 0.0, 1.0);
  float edge = clamp(vData.y, 0.0, 1.0);
  float t = vData.z;
  float isCliff = vData.w;
  float var = vMisc.x;
  float q = vMisc.y;

  float n1 = vnoise(vWorldPos.xz * 0.085 + 3.0);
  float n2 = vnoise(vWorldPos.xz * 0.28 - 7.0);
  float n3 = vnoise(vWorldPos.xz * 0.9 + 1.0);

  // --- base ice palette ------------------------------------------------------
  vec3 iceLight = uIceLight;
  vec3 iceMid = uIceMid;
  vec3 iceDeep = uIceDeep;

  vec3 base = mix(iceMid, iceLight, smoothstep(0.1, 0.7, var * 0.7 + n1 * 0.5));
  base = mix(base, iceMid * 0.86, smoothstep(0.2, 0.7, n2) * 0.5);
  base = mix(base, iceDeep, smoothstep(0.22, 0.9, crev) * 0.95);
  // long blue meltwater veins running with the glacier flow
  float vein = smoothstep(0.56, 0.86, vnoise(vec2(vWorldPos.x * 0.34 + n1 * 2.4, vWorldPos.z * 0.05)));
  base = mix(base, iceDeep, vein * 0.62 * (1.0 - smoothstep(0.7, 0.95, q)));

  // streaky snow dusting along ridges and crests, heavier upstream
  float streak = smoothstep(0.45, 0.78, vnoise(vec2(vWorldPos.x * 0.26 + n1 * 3.0, vWorldPos.z * 0.055)));
  float snowLine = smoothstep(0.46, 0.84, N.y) * streak * (0.35 + 0.65 * smoothstep(0.08, 0.8, t));
  snowLine *= 1.0 - smoothstep(0.15, 0.5, crev);
  base = mix(base, uSnow, snowLine * 0.58);

  // grey moraine debris hugging the edges & lower margins
  float moraine = edge * (0.28 + 0.62 * n1) * (0.35 + 0.65 * smoothstep(0.55, 0.2, t));
  moraine = clamp(moraine + smoothstep(0.72, 0.94, n2) * edge * 0.5, 0.0, 0.92);
  base = mix(base, mix(uMoraine, uSnow, 0.35 + 0.35 * n3), moraine * 0.8);

  // --- calving cliff face ----------------------------------------------------
  float yNorm = clamp((vWorldPos.y + 2.0) / 32.0, 0.0, 1.0);
  vec3 cliffCol = mix(iceDeep * 1.02, iceMid, smoothstep(0.02, 0.82, yNorm));
  cliffCol = mix(cliffCol, iceLight, smoothstep(0.72, 1.0, yNorm) * 0.46);
  // long, smooth vertical melt flutes: light ribs and blue grooves
  float rib = vnoise(vec2(vWorldPos.x * 0.78 + n1 * 1.4, vWorldPos.y * 0.055 + 2.0));
  cliffCol = mix(cliffCol, iceLight, smoothstep(0.5, 0.86, rib) * 0.36);
  float groove = smoothstep(0.42, 0.86, vnoise(vec2(vWorldPos.x * 0.36 + 4.7 + n2 * 1.2, vWorldPos.y * 0.04)));
  cliffCol = mix(cliffCol, iceDeep * 0.8, groove * 0.44);
  // a few thin vertical fractures
  float crack = smoothstep(0.87, 0.98, vnoise(vec2(vWorldPos.x * 0.9 + 11.0, vWorldPos.y * 0.07 + n1 * 1.5)));
  cliffCol = mix(cliffCol, iceDeep * 0.62, crack * 0.55);
  // cool shade right beneath the overhanging lip, damp blue at the waterline
  float lipShade = smoothstep(0.86, 0.95, yNorm) * (1.0 - smoothstep(0.95, 1.0, yNorm));
  cliffCol = mix(cliffCol, iceDeep * 0.85, lipShade * 0.35);
  cliffCol = mix(cliffCol, iceDeep * 0.72, (1.0 - smoothstep(0.0, 0.22, yNorm)) * 0.55);
  base = mix(base, cliffCol, isCliff * 0.95);

  // --- painterly banded lighting ---------------------------------------------
  float band = smoothstep(-0.22, 0.12, ndl) * 0.32 + smoothstep(0.12, 0.58, ndl) * 0.48 + smoothstep(0.58, 0.92, ndl) * 0.20;
  vec3 amb = mix(uGroundAmb, uSkyAmb, N.y * 0.5 + 0.5);
  vec3 shadeTint = vec3(0.40, 0.56, 0.86);
  vec3 col = base * (amb * 0.55 + mix(shadeTint, uSunColor, 0.26 + 0.6 * band) * (0.34 + 0.64 * band));

  // bright icy rim & subsurface glow on sunlit ridges
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.4);
  col += vec3(0.18, 0.52, 0.82) * rim * (0.2 + 0.36 * max(ndl, 0.0) + 0.08) * (0.6 + 0.4 * (1.0 - uNight));

  // crevasse depth
  col = mix(col, iceDeep * (0.36 + 0.34 * amb.b), crev * 0.64);
  // faceted crystal-like brightness variation
  col *= 0.86 + 0.25 * n3;

  // sun glints & small painted sparkles
  vec3 H = normalize(V + sunD);
  float spec = pow(max(dot(N, H), 0.0), 110.0) * 1.2 + pow(max(dot(N, H), 0.0), 26.0) * 0.10;
  col += uSunColor * spec * (1.0 - 0.55 * uNight) * (1.0 - crev * 0.6);

  vec3 spc = vWorldPos * 2.4;
  vec3 cell = floor(spc);
  vec3 f = fract(spc) - 0.5;
  float sh = hash13(cell);
  vec3 off = (vec3(hash13(cell + 1.7), hash13(cell + 3.1), hash13(cell + 5.3)) - 0.5) * 0.72;
  float sd = length(f - off);
  float spark = smoothstep(0.15, 0.02, sd) * step(0.86, sh) * (0.5 + 0.5 * sin(uTime * 3.4 + sh * 90.0));
  spark *= smoothstep(0.05, 0.45, ndl) * (1.0 - crev) * (1.0 - isCliff * 0.6);
  col += (uSunColor * 1.4 + vec3(0.35, 0.65, 1.0)) * spark * 1.1 * (1.0 - 0.4 * uNight);

  // fog
  float dist = length(uCameraPos - vWorldPos);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, fogF);

  gl_FragColor = vec4(col, 1.0);
}`;

export const GLACIER_VISUAL = {
  cave: null, fallTop: null, fallBottom: null, crystals: [],
};

/** Surface point of the ice tongue (t=0 terminus, t=1 head). u in [-1, 1] across. */
export function glacierSurfacePoint(t, u, target = new THREE.Vector3()) {
  const zStart = WORLD.GLACIER.zStart;
  const zEnd = WORLD.GLACIER.zEnd;
  const z = lerp(zStart, zEnd, t);
  const gx = glacierCenterX(z);
  // gentle terminal lobe: slightly wider & bulbous at the snout
  const lobe = 1 + 0.07 * Math.exp(-Math.pow(t * 9.0, 2));
  const halfW = (glacierHalfWidth(z) * 0.9 - 1.2) * lobe;
  const q = Math.abs(u);
  const x = gx + u * halfW;
  const bulge = Math.pow(Math.max(0, 1 - q * q), 0.62);
  const bed = glacierBedHeight(z);
  const nA = fbm(x * 0.045 + 3.1, z * 0.045 - 1.2, 2, 31);
  const nB = fbm(x * 0.14, z * 0.14 + 5.5, 2, 47);

  const phase = z * 0.5 + u * 1.8 + nA * 4.2 + Math.sin(z * 0.11 + u * 2.2) * 1.5;
  let crev = smoothstep(0.68, 0.93, Math.sin(phase) * 0.5 + 0.5) * (0.5 + 0.5 * smoothstep(-0.2, 0.3, nB));
  const phase2 = z * 0.17 - u * 4.6 + nA * 2.6;
  const crev2 = smoothstep(0.82, 0.97, Math.sin(phase2) * 0.5 + 0.5) * smoothstep(0.22, 0.65, t) * 0.65;
  crev = clamp(Math.max(crev, crev2) * smoothstep(0.02, 0.08, t) + (1 - smoothstep(0.0, 0.05, t)) * 0.16 * (0.5 + 0.5 * nB), 0, 1);

  const serac = 0.9 * Math.max(0, fbm(x * 0.16 + 7.0, z * 0.16, 2, 61));
  const thick = 5.8 + 2.0 * fbm(x * 0.03 + 1.0, z * 0.03, 2, 71) + 0.8;
  const y = bed - 0.6 + bulge * (thick + nA * 1.3 + serac * bulge) - crev * (2.9 + 1.2 * nB) * (0.35 + 0.65 * bulge) + bulge * 0.6;

  target.set(x, y, z);
  return { crev, bulge, nB, halfW, gx, z, thick };
}

export function buildGlacierGeometry() {
  const NT = 112, NU = 26;
  const R = 1; // half width index cells -> columns = NU*2+1
  const cols = NU * 2 + 1;
  const rows = NT + 1;
  const surfCount = rows * cols;
  const cliffRows = 8;
  const cliffCols = 31;
  const cliffCount = cliffRows * cliffCols;
  const total = surfCount + cliffCount;

  const positions = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);
  const data = new Float32Array(total * 4);
  const misc = new Float32Array(total * 2);
  const indices = [];

  for (let r = 0; r < rows; r++) {
    const t = r / NT;
    for (let c = 0; c < cols; c++) {
      const u = (c / NU) - 1;
      const idx = r * cols + c;
      const info = glacierSurfacePoint(t, u, _v);
      positions[idx * 3] = _v.x; positions[idx * 3 + 1] = _v.y; positions[idx * 3 + 2] = _v.z;
      uvs[idx * 2] = c / cols; uvs[idx * 2 + 1] = t * 8;
      const q = Math.abs(u);
      const edge = smoothstep(0.68, 0.97, q) * (0.55 + 0.45 * (info.nB * 0.5 + 0.5));
      data[idx * 4] = info.crev;
      data[idx * 4 + 1] = edge;
      data[idx * 4 + 2] = t;
      data[idx * 4 + 3] = 0;
      misc[idx * 2] = info.nB * 0.5 + 0.5;
      misc[idx * 2 + 1] = q;
    }
  }
  for (let r = 0; r < NT; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, c2 = a + cols, d = c2 + 1;
      indices.push(a, b, c2, b, d, c2);
    }
  }

  // --- calving cliff at the terminus ------------------------------------------
  const zStart = WORLD.GLACIER.zStart;
  const topXs = [];
  const topYs = [];
  const topZs = [];
  const base = surfCount;
  for (let c = 0; c < cliffCols; c++) {
    const u = (c / (cliffCols - 1)) * 2 - 1;
    const s = glacierSurfacePoint(0, u, _v);
    topXs.push(_v.x); topYs.push(_v.y); topZs.push(_v.z);
  }
  for (let r = 0; r < cliffRows; r++) {
    const v = r / (cliffRows - 1);
    for (let c = 0; c < cliffCols; c++) {
      const u = (c / (cliffCols - 1)) * 2 - 1;
      const idx = base + r * cliffCols + c;
      const jag = 0.45 * Math.sin(u * 19.0 + 1.3) + 0.25 * Math.sin(u * 47.0);
      const bulge = Math.sin(Math.PI * clamp(v, 0, 1));
      const x = topXs[c] * (1 - v * 0.02) + Math.sin(v * 4.2 + u * 3.0) * 0.35 * bulge + Math.sin(v * 3.0 + u * 6.0) * 0.3 * bulge;
      let y;
      if (r === 0) y = topYs[c] - 0.05;
      else y = lerp(topYs[c] - 0.05, -3.2 + 0.5 * Math.sin(u * 23.0), Math.pow(v, 0.9));
      // keep the lip attached, bulge out below it with irregular ice flutes
      const flutes = 0.72 * Math.sin(u * 25.0 + v * 3.4 + Math.sin(v * 5.0) * 1.3) + 0.38 * Math.sin(u * 51.0 - v * 6.0 + 1.2) + 0.32 * Math.sin(u * 11.0 + 0.7);
      const z = (r === 0 ? zStart - 0.06 : zStart + 0.25 + bulge * (1.78 + flutes) + 0.32) + jag * 0.1 * v;
      positions[idx * 3] = x; positions[idx * 3 + 1] = y; positions[idx * 3 + 2] = z;
      uvs[idx * 2] = (u + 1) * 0.5; uvs[idx * 2 + 1] = 1 - v;
      const crev = clamp(0.22 + 0.42 * smoothstep(0.45, 0.9, Math.sin(v * 15.0 + u * 8.0 + Math.sin(u * 6.0) * 2.0) * 0.5 + 0.5) + 0.25 * Math.sin(u * 31.0 + v * 9.0) * 0.5, 0, 1);
      data[idx * 4] = crev;
      data[idx * 4 + 1] = 0.0;
      data[idx * 4 + 2] = 0.0;
      data[idx * 4 + 3] = 1.0;
      misc[idx * 2] = 0.5 + 0.5 * Math.sin(u * 17.0 + v * 3.0);
      misc[idx * 2 + 1] = Math.abs(u);
    }
  }
  for (let r = 0; r < cliffRows - 1; r++) {
    for (let c = 0; c < cliffCols - 1; c++) {
      const a = base + r * cliffCols + c;
      const b = a + 1;
      const c2 = a + cliffCols;
      const d = c2 + 1;
      indices.push(a, c2, b, b, c2, d);
    }
  }

  // --- underside cap? (not needed; clipped by terrain)
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aData', new THREE.BufferAttribute(data, 4));
  geo.setAttribute('aMisc', new THREE.BufferAttribute(misc, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

const _v = new THREE.Vector3();

function buildCaveGeometry(width, height, depth) {
  // arched mouth facing +Z
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(-width / 2, height * 0.38);
  shape.bezierCurveTo(-width / 2, height * 0.88, -width * 0.22, height, 0, height);
  shape.bezierCurveTo(width * 0.24, height, width / 2, height * 0.86, width / 2, height * 0.38);
  shape.lineTo(width / 2, 0);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape, 22);
  // ShapeGeometry uses raw XY as UVs — normalise them to 0..1 for the cave shader
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (pos.getY(i) - bb.min.y) / (bb.max.y - bb.min.y));
  }
  return geo;
}

const CAVE_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const CAVE_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform vec3 uDeep;
uniform vec3 uGlow;
uniform vec3 uRim;
uniform float uTime;
void main() {
  vec2 p = vUv - vec2(0.5, 0.38);
  float d = length(vec2(p.x * 1.25, p.y));
  vec3 col = mix(uDeep, uGlow, smoothstep(0.06, 0.46, d));
  col += uRim * smoothstep(0.36, 0.52, d) * (0.55 + 0.15 * sin(uTime * 1.3));
  // faint hanging icicle silhouettes
  float ic = smoothstep(0.78, 0.98, sin(vUv.x * 46.0) * 0.5 + 0.5) * smoothstep(0.68, 0.95, vUv.y);
  col = mix(col, uDeep * 0.7, ic * 0.55);
  gl_FragColor = vec4(col, 1.0);
}`;

export function createGlacier(scene) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uCameraPos: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3(-0.6, 0.6, 0.2).normalize() },
      uSunColor: { value: new THREE.Color(0xfff1d6) },
      uSkyAmb: { value: new THREE.Color(0xbfe3ff) },
      uGroundAmb: { value: new THREE.Color(0x708a52) },
      uIceLight: { value: new THREE.Color(0xc7ebf9) },
      uIceMid: { value: new THREE.Color(0x51b0e2) },
      uIceDeep: { value: new THREE.Color(0x1556a8) },
      uSnow: { value: new THREE.Color(0xf7fbff) },
      uMoraine: { value: new THREE.Color(0x8e877c) },
      uFogColor: { value: new THREE.Color(0xaed9ef) },
      uFogDensity: { value: 0.00046 },
      uTime: { value: 0 },
      uNight: { value: 0 },
    },
    vertexShader: ICE_VERT,
    fragmentShader: ICE_FRAG,
    fog: false,
    side: THREE.FrontSide,
  });

  const geo = buildGlacierGeometry();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'glacier';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.layers.set(0);
  scene.add(mesh);

  // --- the Whispering Ice Gate (cave mouth) + waterfall markers ---------------
  const zF = WORLD.GLACIER.zStart;
  const caveX = glacierCenterX(zF) + 0.8;
  const caveZ = zF + 3.55;
  const caveWidth = 10.2;
  const caveHeight = 9.2;
  const caveY = 4.4;
  const caveGeo = buildCaveGeometry(caveWidth, caveHeight, 1);
  const caveMat = new THREE.ShaderMaterial({
    uniforms: {
      uDeep: { value: new THREE.Color(0x04182c) },
      uGlow: { value: new THREE.Color(0x0b4470) },
      uRim: { value: new THREE.Color(0x7ad0ee) },
      uTime: { value: 0 },
    },
    vertexShader: CAVE_VERT,
    fragmentShader: CAVE_FRAG,
    fog: false,
  });
  const cave = new THREE.Mesh(caveGeo, caveMat);
  cave.position.set(caveX, caveY, caveZ);
  cave.renderOrder = 1;
  scene.add(cave);

  // jagged ice spires clustered asymmetrically around the cave like broken teeth of blue glass
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x9fd8ee, roughness: 0.24, metalness: 0.0, emissive: 0x1b5a82, emissiveIntensity: 0.22, flatShading: true });
  const rng = makeRng(7781);
  const crystalGroup = new THREE.Group();
  function addPillar(x, y, z, h, r, rot) {
    const geoP = new THREE.ConeGeometry(r, h, 5, 2);
    const pos = geoP.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const yy = pos.getY(i);
      const k = (yy + h / 2) / h;
      pos.setX(i, pos.getX(i) * (1 - 0.28 * k) + Math.sin(k * 1.7) * r * 0.16);
      pos.setZ(i, pos.getZ(i) * (1 - 0.28 * k));
    }
    geoP.computeVertexNormals();
    const m = new THREE.Mesh(geoP, pillarMat);
    m.position.set(x, y + h / 2, z);
    m.rotation.set(rot[0], rot[1], rot[2]);
    m.castShadow = false;
    crystalGroup.add(m);
  }
  const leftX = caveX - caveWidth / 2 - 0.8;
  const rightX = caveX + caveWidth / 2 + 0.8;
  // left cluster (no symmetry — natural seracs)
  addPillar(leftX - 1.9, caveY - 2.4, caveZ - 0.1, 13.2, 1.65, [0.05, 0.4, 0.09]);
  addPillar(leftX + 0.35, caveY - 2.8, caveZ + 0.2, 8.6, 1.25, [-0.06, 1.5, -0.13]);
  addPillar(leftX - 3.9, caveY - 3.5, caveZ - 0.5, 7.4, 1.3, [0.08, 2.2, 0.14]);
  // right cluster
  addPillar(rightX + 1.1, caveY - 2.2, caveZ - 0.1, 14.0, 1.7, [-0.04, 2.1, -0.07]);
  addPillar(rightX - 0.9, caveY - 2.9, caveZ + 0.25, 8.2, 1.15, [0.07, 0.3, 0.12]);
  addPillar(rightX + 3.2, caveY - 3.7, caveZ - 0.4, 6.6, 1.2, [-0.08, 1.0, -0.12]);
  // low blue crystal teeth guarding the meltwater pool
  addPillar(caveX - 4.7, 0.3, caveZ + 3.0, 2.6, 0.8, [0.05, 0.7, -0.35]);
  addPillar(caveX + 4.2, 0.3, caveZ + 3.4, 3.1, 0.85, [-0.06, 1.7, 0.38]);
  addPillar(caveX - 1.6, 0.3, caveZ + 4.3, 1.7, 0.6, [0.1, 2.4, 0.5]);
  addPillar(caveX + 1.2, 0.3, caveZ + 4.5, 1.4, 0.52, [-0.12, 0.5, -0.48]);
  // a few tiny chunks frozen to the cliff face
  for (let k = 0; k < 7; k++) {
    const bx = caveX + (rng() - 0.5) * 34;
    const by = 8 + rng() * 12;
    addPillar(bx, by, caveZ - 0.6, 2.0 + rng() * 2.2, 0.6 + rng() * 0.5, [Math.PI + (rng() - 0.5) * 0.3, rng() * 3, (rng() - 0.5) * 0.5]);
  }
  scene.add(crystalGroup);

  // --- floating ice crystals & snow-dusted boulders near the glacier foot ----
  GLACIER_VISUAL.cave = { x: caveX, yBase: caveY, height: caveHeight, width: caveWidth, z: caveZ };
  GLACIER_VISUAL.fallTop = new THREE.Vector3(caveX - 0.3, caveY + 2.0, caveZ + 0.7);
  // the meltwater plunges from the cave mouth into the proglacial lagoon
  const fallZ = caveZ + 10.5;
  let bz = fallZ;
  for (let k = 0; k < 24; k++) {
    if (heightAt(caveX - 0.3, bz) < -0.8) break;
    bz += 1.5;
  }
  GLACIER_VISUAL.fallBottom = new THREE.Vector3(caveX - 0.3, 0.08, bz);

  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x8fd9f1, roughness: 0.18, metalness: 0.05, emissive: 0x1e6f9c, emissiveIntensity: 0.35, flatShading: true,
  });
  const crystalSpots = [
    [-17, -121, 1.9], [-11, -118, 1.3], [-24, -124, 1.5], [13, -117, 1.5], [19, -122, 1.8], [8, -124, 1.1],
    [-30, -131, 1.3], [26, -130, 1.4], [-5, -114, 0.9], [5, -113.5, 0.8], [30, -112, 1.0], [-20, -112, 1.1],
    [-38, -122, 1.2], [16, -128, 0.9], [33, -124, 0.8], [-29, -115, 0.8],
  ];
  for (const [cx, cz, scale] of crystalSpots) {
    const hy = heightAt(cx, cz);
    if (hy < 0.15 || hy > 35) continue;
    const count = 2 + Math.floor(rng() * 3);
    for (let k = 0; k < count; k++) {
      const h = (1.0 + rng() * 1.8) * scale;
      const r = (0.18 + rng() * 0.2) * scale;
      const geo2 = new THREE.ConeGeometry(r, h, 5, 1);
      const m = new THREE.Mesh(geo2, crystalMat);
      const ox = (rng() - 0.5) * 0.9, oz = (rng() - 0.5) * 0.9;
      m.position.set(cx + ox, heightAt(cx + ox, cz + oz) + h * 0.42, cz + oz);
      m.rotation.set((rng() - 0.5) * 0.6, rng() * 6.28, (rng() - 0.5) * 0.6);
      crystalGroup.add(m);
    }
    GLACIER_VISUAL.crystals.push([cx, hy, cz]);
  }

  function applyParams(p) {
    material.uniforms.uSunDir.value.copy(p.sunDir);
    material.uniforms.uSunColor.value.copy(p.sunColor);
    material.uniforms.uSkyAmb.value.copy(p.hemiSky);
    material.uniforms.uGroundAmb.value.copy(p.hemiGround);
    material.uniforms.uFogColor.value.copy(p.fogColor);
    material.uniforms.uFogDensity.value = p.fogDensity;
    material.uniforms.uNight.value = p.night;
    // ice palette shifts with the light of day
    material.uniforms.uIceLight.value.copy(p.night > 0.6 ? _tmpA.set(0.5, 0.68, 0.96) : _tmpA.set(0xc7ebf9).lerp(p.sunColor, 0.06));
    material.uniforms.uIceMid.value.copy(p.night > 0.6 ? _tmpA.set(0.15, 0.34, 0.68) : _tmpA.set(0x51b0e2).lerp(p.sunColor, 0.04));
    material.uniforms.uIceDeep.value.copy(p.night > 0.6 ? _tmpA.set(0.05, 0.14, 0.4) : _tmpA.set(0x1556a8));
    caveMat.uniforms.uDeep.value.copy(p.night > 0.6 ? _tmpA.set(0x030914) : _tmpA.set(0x061b30));
    caveMat.uniforms.uGlow.value.copy(p.night > 0.6 ? _tmpA.set(0x0b2b5a) : _tmpA.set(0x0e4f7e));
    caveMat.uniforms.uTime.value = 0;
  }

  function update(time, camera) {
    material.uniforms.uCameraPos.value.copy(camera.position);
    material.uniforms.uTime.value = time;
    caveMat.uniforms.uTime.value = time;
    // gentle shimmer on cave / crystal materials
    pillarMat.emissiveIntensity = 0.18 + 0.05 * Math.sin(time * 1.4);
  }

  return { mesh, material, cave, caveMat, crystalGroup, applyParams, update };
}

const _tmpA = new THREE.Color();
