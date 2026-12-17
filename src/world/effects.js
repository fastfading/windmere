import * as THREE from 'three';
import { makeRng, smoothstep, clamp, lerp } from '../core/noise.js';
import { GLACIER_VISUAL } from './glacier.js';
import { LAYERS } from '../core/config.js';
import { makeGlowTexture } from './builders.js';

// ---------------------------------------------------------------------------
//  textures
// ---------------------------------------------------------------------------
function makeSoftBlobTexture(seed = 1) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rng = makeRng(seed);
  // a few overlapping soft blobs make smoke look painterly
  for (let i = 0; i < 7; i++) {
    const x = 64 + (rng() - 0.5) * 36, y = 64 + (rng() - 0.5) * 36;
    const r = 26 + rng() * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.34)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRingTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 126);
  g.addColorStop(0, 'rgba(255,255,255,0.70)');
  g.addColorStop(0.35, 'rgba(230,248,255,0.40)');
  g.addColorStop(0.68, 'rgba(230,248,255,0.16)');
  g.addColorStop(1, 'rgba(230,248,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // broken foam flecks
  const rng = makeRng(303);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 80; i++) {
    const a = rng() * Math.PI * 2, r = 12 + Math.sqrt(rng()) * 118;
    ctx.fillStyle = `rgba(0,0,0,${0.2 + rng() * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 3 + rng() * 12, 2 + rng() * 5, a, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
//  Waterfall ribbon + splash + mist
// ---------------------------------------------------------------------------
const FALL_VERT = /* glsl */`
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const FALL_FRAG = /* glsl */`
precision highp float;
uniform float uTime;
uniform float uFogDensity;
uniform vec3 uFogColor;
uniform vec3 uCameraPos;
uniform vec3 uTint;
varying vec2 vUv;
varying vec3 vWorldPos;
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1,0)), f.x), mix(hash21(i + vec2(0,1)), hash21(i + vec2(1,1)), f.x), f.y);
}
void main() {
  // vUv.y: 1 at the top, 0 at the base
  vec2 p = vec2(vUv.x * 9.5 + sin(vUv.y * 8.0 + uTime * 0.8) * 0.45, vUv.y * 6.2 + uTime * 2.55);
  float streak = vnoise(p);
  float streak2 = vnoise(p * vec2(2.2, 2.0) + vec2(4.1, uTime * 0.8));
  float foam = smoothstep(0.30, 0.82, streak * 0.62 + streak2 * 0.38 + (1.0 - vUv.y) * 0.22);
  vec3 waterBlue = vec3(0.20, 0.56, 0.80) * 1.25;
  vec3 white = vec3(0.94, 0.985, 1.0) * 1.35;
  vec3 col = mix(waterBlue, white, foam) * mix(vec3(1.0), uTint, 0.35);
  // bright plunge zone near the bottom
  col = mix(col, vec3(1.0) * 1.25, smoothstep(0.72, 1.0, 1.0 - vUv.y) * 0.28);
  float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(0.0, 0.16, 1.0 - vUv.x);
  float alpha = edge * (0.60 + 0.34 * foam);
  alpha *= smoothstep(0.0, 0.07, vUv.y);
  float dist = length(uCameraPos - vWorldPos);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor * 1.1, fog * 0.5);
  alpha *= 1.0 - fog * 0.45;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
}`;

// ---------------------------------------------------------------------------
//  Generic billboard particle material (points with dynamic attributes)
// ---------------------------------------------------------------------------
const POINT_VERT = /* glsl */`
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uPixelRatio;
uniform float uPerspective;
varying float vAlpha;
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPerspective / max(0.5, -mv.z), 1.0, 130.0);
  vAlpha = aAlpha * smoothstep(0.7, 2.8, -mv.z);
  vColor = aColor;
  vWorldPos = position;
}`;
const POINT_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tSprite;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uCameraPos;
uniform float uUseFog;
uniform float uOpacity;
uniform float uNight;
varying float vAlpha;
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  vec4 tex = texture2D(tSprite, gl_PointCoord);
  float a = tex.a * vAlpha * uOpacity;
  if (a < 0.004) discard;
  vec3 col = vColor * tex.rgb;
  col = mix(col, col * vec3(0.42, 0.5, 0.72), uNight);
  if (uUseFog > 0.5) {
    float dist = length(uCameraPos - vWorldPos);
    float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    col = mix(col, uFogColor, fog * 0.85);
    a *= 1.0 - fog * 0.6;
  }
  gl_FragColor = vec4(col, a);
}`;

class ParticleCloud {
  constructor(scene, opts) {
    this.count = opts.count;
    this.additive = !!opts.additive;
    this.layer = opts.layer ?? LAYERS.DETAIL;
    this.positions = new Float32Array(this.count * 3);
    this.colors = new Float32Array(this.count * 3);
    this.sizes = new Float32Array(this.count);
    this.alphas = new Float32Array(this.count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5000);
    this.uniforms = {
      tSprite: { value: opts.texture },
      uPixelRatio: { value: 1 },
      uPerspective: { value: opts.perspective ?? 700 },
      uFogColor: { value: new THREE.Color(0xaed9ef) },
      uFogDensity: { value: 0.00046 },
      uCameraPos: { value: new THREE.Vector3() },
      uUseFog: { value: opts.fog ? 1 : 0 },
      uOpacity: { value: 1 },
      uNight: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: this.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.layers.set(this.layer);
    this.points.renderOrder = opts.renderOrder ?? 6;
    scene.add(this.points);
    this.geo = geo;
  }
  commit() {
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
//  Main world FX kit
// ---------------------------------------------------------------------------
export function createEffects(scene, anchors) {
  const rng = makeRng(777);
  const blobTex = makeSoftBlobTexture(3);
  const glowTex = makeGlowTexture('rgba(255,250,225,1)', 'rgba(255,210,120,0)', 64);
  const fx = {};

  // ============================================================ waterfall
  {
    const top = GLACIER_VISUAL.fallTop, bottom = GLACIER_VISUAL.fallBottom;
    const R = 18, C = 5;
    const pos = [], uv = [], idx = [];
    const H = top.y - bottom.y;
    for (let r = 0; r <= R; r++) {
      const s = r / R; // 0 top, 1 bottom
      for (let c = 0; c < C; c++) {
        const u = c / (C - 1);
        const halfW = lerp(1.45, 2.7, Math.pow(s, 0.8));
        const x = top.x + (u - 0.5) * 2 * halfW + Math.sin(s * 3.4 + 0.6) * 0.3 * (0.3 + s);
        const y = top.y - H * Math.pow(s, 1.48);
        let z = lerp(top.z, bottom.z, Math.pow(s, 0.82));
        z += Math.sin(u * Math.PI) * (0.3 + 0.55 * s);
        pos.push(x, y, z);
        uv.push(u, 1 - s);
      }
    }
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C - 1; c++) {
        const a = r * C + c, b = a + 1, c2 = a + C, d = c2 + 1;
        idx.push(a, c2, b, b, c2, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const uniforms = {
      uTime: { value: 0 },
      uFogDensity: { value: 0.00046 },
      uFogColor: { value: new THREE.Color(0xaed9ef) },
      uCameraPos: { value: new THREE.Vector3() },
      uTint: { value: new THREE.Color(0xffffff) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms, vertexShader: FALL_VERT, fragmentShader: FALL_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 4;
    mesh.layers.set(0);
    scene.add(mesh);
    fx.waterfall = { mesh, uniforms };

    // splash ring at the lagoon surface
    const ringMat = new THREE.MeshBasicMaterial({
      map: makeRingTexture(), transparent: true, depthWrite: false, opacity: 0.75,
      blending: THREE.AdditiveBlending, color: 0xdff4ff,
    });
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(bottom.x, 0.1, bottom.z + 1.2);
    ring.layers.set(LAYERS.DETAIL);
    ring.renderOrder = 5;
    scene.add(ring);
    fx.splashRing = ring;

    // rising mist
    const mistCount = 44;
    const cloud = new ParticleCloud(scene, { count: mistCount, texture: blobTex, additive: false, fog: true, perspective: 720, layer: LAYERS.DETAIL });
    const parts = [];
    for (let i = 0; i < mistCount; i++) {
      parts.push({
        x: bottom.x + (rng() - 0.5) * 5.5, z: bottom.z + 1.0 + (rng() - 0.5) * 3.4,
        y: 0.3 + rng() * 4.0, vy: 0.55 + rng() * 0.9, vx: (rng() - 0.5) * 0.4, vz: (rng() - 0.5) * 0.3,
        life: rng() * 4, maxLife: 3.0 + rng() * 2.4, size: 1.6 + rng() * 2.6,
      });
    }
    fx.mist = {
      cloud, parts,
      update(dt) {
        for (let i = 0; i < mistCount; i++) {
          const p = parts[i];
          p.life += dt;
          if (p.life > p.maxLife) {
            p.life = 0; p.x = bottom.x + (rng() - 0.5) * 5.5; p.z = bottom.z + 1.0 + (rng() - 0.5) * 3.4; p.y = 0.3 + rng() * 1.5;
          }
          p.y += p.vy * dt; p.x += (p.vx + Math.sin(p.y * 0.7 + i) * 0.3) * dt; p.z += p.vz * dt;
          const k = p.life / p.maxLife;
          cloud.positions[i * 3] = p.x; cloud.positions[i * 3 + 1] = p.y; cloud.positions[i * 3 + 2] = p.z;
          const a = Math.sin(Math.PI * clamp(k, 0, 1)) * 0.42;
          cloud.alphas[i] = a;
          cloud.sizes[i] = p.size * (0.7 + k * 1.5);
          const c = 0.88 + k * 0.08;
          cloud.colors[i * 3] = c; cloud.colors[i * 3 + 1] = c * 1.0; cloud.colors[i * 3 + 2] = c * 1.05;
        }
        cloud.commit();
      },
    };
  }

  // ============================================================ chimney & campfire smoke
  {
    const makeSmoke = (count, origin, opts = {}) => {
      const cloud = new ParticleCloud(scene, { count, texture: blobTex, additive: false, fog: true, perspective: 760, layer: LAYERS.DETAIL });
      const parts = [];
      for (let i = 0; i < count; i++) parts.push({ life: rng() * (opts.life || 6), maxLife: (opts.life || 6) * (0.8 + rng() * 0.4), x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, rot: 0 });
      let acc = 0;
      return {
        cloud, parts, origin,
        update(dt) {
          for (let i = 0; i < count; i++) {
            const p = parts[i];
            p.life += dt;
            if (p.life > p.maxLife) {
              p.life = 0;
              p.x = origin.x + (rng() - 0.5) * (opts.spread || 0.5);
              p.y = origin.y + (rng() - 0.5) * 0.2;
              p.z = origin.z + (rng() - 0.5) * (opts.spread || 0.5);
              p.vx = (opts.vx ?? 0.55) + (rng() - 0.5) * 0.3;
              p.vy = (opts.vy ?? 0.9) + rng() * 0.5;
              p.vz = (opts.vz ?? 0.25) + (rng() - 0.5) * 0.25;
              p.size = (opts.size ?? 1.7) * (0.8 + rng() * 0.5);
              p.maxLife = (opts.life ?? 6) * (0.75 + rng() * 0.5);
            }
            const k = p.life / p.maxLife;
            p.x += (p.vx + Math.sin(p.life * 0.9 + i) * 0.25) * dt;
            p.y += p.vy * (1 - k * 0.45) * dt;
            p.z += (p.vz + Math.cos(p.life * 0.7 + i * 1.7) * 0.2) * dt;
            const fadeIn = smoothstep(0, 0.08, k);
            const fadeOut = 1 - smoothstep(0.45, 1.0, k);
            cloud.positions[i * 3] = p.x; cloud.positions[i * 3 + 1] = p.y; cloud.positions[i * 3 + 2] = p.z;
            cloud.sizes[i] = p.size * (0.55 + k * 2.1);
            cloud.alphas[i] = fadeIn * fadeOut * (opts.alpha ?? 0.42);
            const shade = (opts.shade ?? 0.86) + k * 0.1;
            cloud.colors[i * 3] = shade; cloud.colors[i * 3 + 1] = shade * 0.985; cloud.colors[i * 3 + 2] = shade * 0.97;
          }
          cloud.commit();
        },
      };
    };
    if (anchors?.smokeAnchor) fx.chimneySmoke = makeSmoke(26, anchors.smokeAnchor, { life: 6.5, size: 1.4, alpha: 0.36, vx: 0.62, vy: 0.95, vz: 0.28, spread: 0.35 });
    if (anchors?.firePos) fx.campSmoke = makeSmoke(20, anchors.firePos.clone().add(new THREE.Vector3(0, 1.0, 0)), { life: 4.8, size: 1.05, alpha: 0.3, vx: 0.5, vy: 1.3, vz: 0.25, spread: 0.25, shade: 0.78 });
  }

  // ============================================================ fireflies (night)
  {
    const count = 120;
    const cloud = new ParticleCloud(scene, { count, texture: glowTex, additive: true, fog: false, perspective: 640, layer: LAYERS.DETAIL, renderOrder: 7 });
    const zones = [
      { x: -60, z: 132, r: 26, yBase: 2.0 }, { x: 18, z: -26, r: 28, yBase: 2.0 },
      { x: 52, z: 122, r: 14, yBase: 2.0 }, { x: 156, z: 18, r: 16, yBase: 2.0 },
      { x: -142, z: 48, r: 20, yBase: 2.0 }, { x: 36, z: 80, r: 30, yBase: 1.5 },
    ];
    const parts = [];
    for (let i = 0; i < count; i++) {
      const zn = zones[i % zones.length];
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * zn.r;
      const x = zn.x + Math.cos(a) * r, z = zn.z + Math.sin(a) * r;
      const y = (zn.yBase) + heightAtSafe(x, z) + rng() * 4.0;
      parts.push({ x, z, baseY: y, ph: rng() * 10, sp: 0.3 + rng() * 0.5, rad: 1.0 + rng() * 2.0 });
    }
    fx.fireflies = {
      cloud,
      update(time, strength) {
        for (let i = 0; i < count; i++) {
          const p = parts[i];
          const bx = p.x + Math.sin(time * p.sp + p.ph) * p.rad;
          const bz = p.z + Math.cos(time * p.sp * 0.8 + p.ph * 1.3) * p.rad;
          const by = p.baseY + Math.sin(time * p.sp * 1.3 + p.ph * 2.1) * 1.1;
          cloud.positions[i * 3] = bx; cloud.positions[i * 3 + 1] = by; cloud.positions[i * 3 + 2] = bz;
          const blink = Math.pow(0.5 + 0.5 * Math.sin(time * (1.2 + p.sp * 2.0) + p.ph * 3.0), 2.2);
          cloud.alphas[i] = blink * strength;
          cloud.sizes[i] = 0.2 + blink * 0.22;
          cloud.colors[i * 3] = 1.0; cloud.colors[i * 3 + 1] = 0.86 + blink * 0.1; cloud.colors[i * 3 + 2] = 0.42;
        }
        cloud.commit();
      },
    };
  }

  // ============================================================ drifting pollen & petals
  {
    const count = 190;
    const cloud = new ParticleCloud(scene, { count, texture: blobTex, additive: false, fog: true, perspective: 420, layer: LAYERS.DETAIL, renderOrder: 7 });
    const parts = [];
    const spots = [
      { x: -64, z: 140, r: 46, n: 70 }, { x: 16, z: -22, r: 34, n: 50 }, { x: 52, z: 122, r: 28, n: 26 },
      { x: -142, z: 48, r: 30, n: 24 }, { x: 156, z: 18, r: 28, n: 20 },
    ];
    spots.forEach((s) => {
      for (let i = 0; i < s.n; i++) {
        const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * s.r;
        parts.push({ cx: s.x + Math.cos(a) * r, cz: s.z + Math.sin(a) * r, ph: rng() * 10, sp: 0.3 + rng(), amp: 1.5 + rng() * 3.5, yOff: 1.2 + rng() * 5.5, size: 0.28 + rng() * 0.24 });
      }
    });
    while (parts.length < count) {
      const a = rng() * Math.PI * 2, r = rng() * 150;
      parts.push({ cx: Math.cos(a) * r, cz: 20 + Math.sin(a) * r, ph: rng() * 10, sp: 0.3 + rng(), amp: 2 + rng() * 4, yOff: 1.2 + rng() * 5, size: 0.26 + rng() * 0.22 });
    }
    fx.pollen = {
      cloud,
      update(time) {
        for (let i = 0; i < count; i++) {
          const p = parts[i];
          const x = p.cx + Math.sin(time * 0.23 * p.sp + p.ph) * p.amp + Math.sin(time * 0.77 + p.ph) * 0.6;
          const z = p.cz + Math.cos(time * 0.19 * p.sp + p.ph * 1.4) * p.amp + Math.cos(time * 0.6 + p.ph) * 0.5;
          const gy = heightAtSafe(x, z);
          const y = Math.max(gy + 0.7, gy + p.yOff + Math.sin(time * 0.8 * p.sp + p.ph * 2.2) * 0.8);
          cloud.positions[i * 3] = x; cloud.positions[i * 3 + 1] = y; cloud.positions[i * 3 + 2] = z;
          const tw = 0.4 + 0.6 * Math.pow(0.5 + 0.5 * Math.sin(time * (1.0 + p.sp) + p.ph * 4.0), 1.5);
          cloud.alphas[i] = tw * 0.36;
          cloud.sizes[i] = p.size;
          cloud.colors[i * 3] = 1.0; cloud.colors[i * 3 + 1] = 0.965; cloud.colors[i * 3 + 2] = 0.84;
        }
        cloud.commit();
      },
    };
  }

  // ============================================================ collectible burst
  {
    const count = 80;
    const cloud = new ParticleCloud(scene, { count, texture: glowTex, additive: true, fog: false, perspective: 520, layer: LAYERS.DETAIL, renderOrder: 8 });
    const parts = [];
    for (let i = 0; i < count; i++) parts.push({ life: 99, maxLife: 1.0, x: 0, y: -9999, z: 0, vx: 0, vy: 0, vz: 0 });
    let cursor = 0;
    fx.burst = {
      trigger(pos) {
        for (let k = 0; k < 26; k++) {
          const p = parts[cursor % count]; cursor++;
          const a = rng() * Math.PI * 2, el = (rng() - 0.3) * Math.PI, sp = 2.4 + rng() * 3.8;
          p.life = 0; p.maxLife = 0.7 + rng() * 0.6;
          p.x = pos.x; p.y = pos.y; p.z = pos.z;
          p.vx = Math.cos(a) * Math.cos(el) * sp; p.vy = Math.abs(Math.sin(el)) * sp + 1.2; p.vz = Math.sin(a) * Math.cos(el) * sp;
        }
      },
      update(dt) {
        for (let i = 0; i < count; i++) {
          const p = parts[i];
          p.life += dt;
          if (p.life < p.maxLife) {
            p.vy -= 5.0 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
            const k = p.life / p.maxLife;
            cloud.positions[i * 3] = p.x; cloud.positions[i * 3 + 1] = p.y; cloud.positions[i * 3 + 2] = p.z;
            cloud.alphas[i] = (1 - k) * 0.95;
            cloud.sizes[i] = 0.55 * (1 - k * 0.4);
            cloud.colors[i * 3] = 1.0; cloud.colors[i * 3 + 1] = 0.84; cloud.colors[i * 3 + 2] = 0.45;
          } else {
            cloud.alphas[i] = 0; cloud.positions[i * 3 + 1] = -9999;
          }
        }
        cloud.commit();
      },
    };
  }

  // ============================================================ soaring birds
  {
    const birds = [];
    const birdMat = new THREE.MeshBasicMaterial({ color: 0xf4ecd8, side: THREE.DoubleSide, fog: false });
    const tipMat = new THREE.MeshBasicMaterial({ color: 0x7b8798, side: THREE.DoubleSide, fog: false });
    function makeBird() {
      const g = new THREE.Group();
      const wingGeo = new THREE.BufferGeometry();
      wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.22, 1.55, 0, 0.08, 0, 0, 0.36, 0.42, 0, 0.3], 3));
      wingGeo.setIndex([0, 1, 2, 0, 2, 3]);
      wingGeo.computeVertexNormals();
      const tipGeo = new THREE.BufferGeometry();
      tipGeo.setAttribute('position', new THREE.Float32BufferAttribute([1.55, 0, 0.08, 2.05, 0.02, 0.3, 1.15, 0, 0.25], 3));
      tipGeo.setIndex([0, 1, 2]);
      tipGeo.computeVertexNormals();
      for (const side of [1, -1]) {
        const wing = new THREE.Group();
        const m1 = new THREE.Mesh(wingGeo, birdMat);
        m1.scale.x = side;
        wing.add(m1);
        const m2 = new THREE.Mesh(tipGeo, tipMat);
        m2.scale.x = side;
        wing.add(m2);
        g.add(wing);
        g.userData.wings = g.userData.wings || [];
        wing.userData.side = side;
        g.userData.wings.push(wing);
      }
      g.scale.setScalar(0.82);
      g.layers.set(0);
      g.traverse((o) => o.layers && o.layers.set(0));
      scene.add(g);
      return g;
    }
    const rngB = makeRng(451);
    const specs = [];
    // flock circling above the lake & island
    for (let i = 0; i < 9; i++) {
      specs.push({ cx: 8 + (rngB() - 0.5) * 20, cz: -18 + (rngB() - 0.5) * 16, r: 34 + rngB() * 38, y: 26 + rngB() * 20, speed: 0.11 + rngB() * 0.06, phase: rngB() * Math.PI * 2, dir: rngB() < 0.5 ? 1 : -1, flap: 3.6 + rngB() * 1.5 });
    }
    // a few near the glacier
    for (let i = 0; i < 3; i++) {
      specs.push({ cx: -4 + (rngB() - 0.5) * 14, cz: -108 + (rngB() - 0.5) * 16, r: 30 + rngB() * 22, y: 56 + rngB() * 14, speed: 0.12 + rngB() * 0.04, phase: rngB() * Math.PI * 2, dir: 1, flap: 2.6 + rngB() * 0.8 });
    }
    for (const s of specs) birds.push({ mesh: makeBird(), ...s });
    fx.birds = {
      update(time) {
        for (const b of birds) {
          const a = b.phase + time * b.speed * b.dir;
          const x = b.cx + Math.cos(a) * b.r, z = b.cz + Math.sin(a) * b.r * 0.72;
          const y = b.y + Math.sin(time * 0.4 + b.phase) * 2.0;
          b.mesh.position.set(x, y, z);
          const dx = -Math.sin(a) * b.r * b.dir, dz = Math.cos(a) * b.r * 0.72 * b.dir;
          b.mesh.rotation.y = Math.atan2(dx, dz);
          b.mesh.rotation.z = -0.28 * b.dir;
          const flap = Math.sin(time * b.flap + b.phase * 3.0) * 0.34 + 0.08;
          for (const w of b.mesh.userData.wings) w.rotation.z = (w.userData.side > 0 ? -flap : flap);
        }
      },
    };
  }

  // ============================================================ API
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
  const cloudSet = new Set([fx.mist?.cloud, fx.chimneySmoke?.cloud, fx.campSmoke?.cloud, fx.fireflies?.cloud, fx.pollen?.cloud, fx.burst?.cloud].filter(Boolean));
  const allClouds = () => [...cloudSet];

  function applyParams(p) {
    for (const c of [fx.mist?.cloud, fx.chimneySmoke?.cloud, fx.campSmoke?.cloud, fx.pollen?.cloud]) {
      if (c) c.uniforms.uNight.value = p.night;
    }
    if (fx.waterfall) {
      fx.waterfall.uniforms.uFogColor.value.copy(p.fogColor);
      fx.waterfall.uniforms.uFogDensity.value = p.fogDensity;
      fx.waterfall.uniforms.uTint.value.copy(p.waterTint);
    }
    if (fx.splashRing) fx.splashRing.material.color.setRGB(0.86, 0.95, 1.0).lerp(p.cloudLit, 0.4);
  }

  function update(dt, time, camera, state = {}) {
    fx.waterfall && (fx.waterfall.uniforms.uTime.value = time, fx.waterfall.uniforms.uCameraPos.value.copy(camera.position));
    if (fx.splashRing) {
      const s = 1.0 + Math.sin(time * 2.1) * 0.05;
      fx.splashRing.scale.set(s, s, 1);
      fx.splashRing.material.opacity = 0.58 + 0.1 * Math.sin(time * 1.7);
    }
    fx.mist?.update(dt);
    fx.chimneySmoke?.update(dt);
    fx.campSmoke?.update(dt);
    fx.fireflies?.update(time, state.fireflies ?? 0);
    fx.pollen?.update(time);
    fx.burst?.update(dt);
    fx.birds?.update(time);
    for (const c of allClouds()) {
      c.uniforms.uCameraPos.value.copy(camera.position);
      c.uniforms.uPixelRatio.value = pixelRatio;
    }
  }

  function resize(w, h) {
    pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
  }

  // call after all clouds were created (constructor collects)
  function finalize() {
    cloudSet.clear();
    for (const c of [fx.mist?.cloud, fx.chimneySmoke?.cloud, fx.campSmoke?.cloud, fx.fireflies?.cloud, fx.pollen?.cloud, fx.burst?.cloud]) if (c) cloudSet.add(c);
  }
  finalize();

  return { ...fx, applyParams, update, resize };
}

// cheap terrain sampler that avoids an import cycle
import { heightAt } from './height.js';
function heightAtSafe(x, z) {
  return heightAt(x, z);
}
