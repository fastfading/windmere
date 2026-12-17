import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from '../core/noise.js';

/** Shared, reusable scene materials for architecture & props. */
export function createArchMaterials() {
  const std = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...opts });
  return {
    wood: std(0x8b6443, { roughness: 0.86 }),
    woodDark: std(0x5f412c, { roughness: 0.88 }),
    woodLight: std(0xb48a5d, { roughness: 0.84 }),
    plank: std(0x9b7650, { roughness: 0.88 }),
    plaster: std(0xf1e6cf, { roughness: 0.95 }),
    plasterWarm: std(0xe8d7b8, { roughness: 0.95 }),
    stone: std(0x99958c, { roughness: 0.96 }),
    stoneDark: std(0x6f6d70, { roughness: 0.95 }),
    stoneWarm: std(0xb0a48f, { roughness: 0.96 }),
    stoneCool: std(0x7f8994, { roughness: 0.95 }),
    terracotta: std(0xc35f3d, { roughness: 0.85 }),
    iron: std(0x3c3d41, { roughness: 0.6, metalness: 0.35 }),
    rope: std(0xc8b389, { roughness: 1 }),
    clothCream: std(0xf0e2c4, { roughness: 0.98, side: THREE.DoubleSide }),
    clothTeal: std(0x4b8f94, { roughness: 0.98, side: THREE.DoubleSide }),
    clothRed: std(0xc65a45, { roughness: 0.98, side: THREE.DoubleSide }),
    moss: std(0x6f8e5a, { roughness: 1 }),
    crystal: new THREE.MeshStandardMaterial({ color: 0x9fe8f4, emissive: 0x2f9fc4, emissiveIntensity: 0.8, roughness: 0.25 }),
    rune: new THREE.MeshStandardMaterial({ color: 0x8de6ef, emissive: 0x55d6e6, emissiveIntensity: 1.4, roughness: 0.4 }),
  };
}

export function addBox(parent, mat, w, h, d, x, y, z, opts = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
  mesh.castShadow = opts.cast !== false;
  mesh.receiveShadow = opts.recv !== false;
  parent.add(mesh);
  return mesh;
}

export function addCyl(parent, mat, rTop, rBot, h, x, y, z, opts = {}) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, opts.seg || 10, opts.hseg || 1, !!opts.open), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
  mesh.castShadow = opts.cast !== false;
  mesh.receiveShadow = opts.recv !== false;
  parent.add(mesh);
  return mesh;
}

export function addSphere(parent, mat, r, x, y, z, opts = {}) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, opts.seg || 12, opts.rings || 9), mat);
  mesh.position.set(x, y, z);
  mesh.scale.set(opts.sx || 1, opts.sy || 1, opts.sz || 1);
  mesh.castShadow = opts.cast !== false;
  mesh.receiveShadow = opts.recv !== false;
  parent.add(mesh);
  return mesh;
}

export function addCone(parent, mat, r, h, x, y, z, opts = {}) {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, opts.seg || 8, opts.hseg || 1), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
  mesh.castShadow = opts.cast !== false;
  mesh.receiveShadow = opts.recv !== false;
  parent.add(mesh);
  return mesh;
}

/** Canvas texture of hand-painted terracotta roof tiles. */
export function makeRoofTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rng = makeRng(814);
  ctx.fillStyle = '#c4613f';
  ctx.fillRect(0, 0, size, size);
  const rows = 8, cols = 8;
  const rh = size / rows, cw = size / cols;
  for (let r = 0; r < rows; r++) {
    for (let cc = -1; cc < cols + 1; cc++) {
      const off = (r % 2) * cw * 0.5;
      const x = cc * cw + off;
      const y = r * rh;
      const hue = 12 + rng() * 10;
      const sat = 58 + rng() * 14;
      const light = 48 + rng() * 12;
      // rounded tile with scalloped bottom
      const grad = ctx.createLinearGradient(x, y, x, y + rh);
      grad.addColorStop(0, `hsl(${hue} ${sat}% ${light + 8}%)`);
      grad.addColorStop(0.72, `hsl(${hue} ${sat}% ${light}%)`);
      grad.addColorStop(1, `hsl(${hue - 4} ${sat}% ${light - 16}%)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x + 1, y);
      ctx.lineTo(x + cw - 1, y);
      ctx.lineTo(x + cw - 1, y + rh * 0.74);
      ctx.quadraticCurveTo(x + cw - 1, y + rh * 0.98, x + cw * 0.5, y + rh * 0.98);
      ctx.quadraticCurveTo(x + 1, y + rh * 0.98, x + 1, y + rh * 0.74);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,28,18,0.34)';
      ctx.lineWidth = 2;
      ctx.stroke();
      // highlight
      ctx.strokeStyle = 'rgba(255,210,170,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + cw * 0.3, y + 5);
      ctx.lineTo(x + cw * 0.3, y + rh * 0.6);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Soft radial glow texture (for collectible halos, fireflies, mist). */
export function makeGlowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.28, inner.replace(/[\d.]+\)$/, '0.72)'));
  g.addColorStop(0.62, inner.replace(/[\d.]+\)$/, '0.22)'));
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A wooden signpost with a small arrow board. */
export function addSignpost(parent, mats, x, y, z, ry, arrow = 1) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  addCyl(g, mats.woodDark, 0.06, 0.09, 2.0, 0, 1.0, 0, { seg: 6 });
  const board = addBox(g, mats.woodLight, 1.15, 0.26, 0.07, 0.32 * arrow, 1.68, 0.04, { rz: 0.04 });
  addBox(g, mats.woodDark, 0.12, 0.3, 0.09, 0.86 * arrow, 1.69, 0.04, { rz: 0.04 });
  parent.add(g);
  return g;
}

/** Simple post-and-rail fence along a polyline of [x,z] points. */
export function addFence(parent, mats, points, opts = {}) {
  const height = opts.height || 1.0;
  const spacing = opts.spacing || 1.8;
  const g = new THREE.Group();
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, z1] = points[i], [x2, z2] = points[i + 1];
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.round(len / spacing));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const x = x1 + dx * t, z = z1 + dz * t;
      const h = opts.heightAt ? opts.heightAt(x, z) : (opts.y ?? 0);
      addCyl(g, mats.woodDark, 0.055, 0.07, height, x, h + height / 2, z, { seg: 5 });
    }
    // two horizontal rails per section (subdivide for terrain-following)
    for (let r = 0; r < 2; r++) {
      const hOff = r === 0 ? height * 0.55 : height * 0.88;
      for (let k = 0; k < n; k++) {
        const ta = k / n, tb = (k + 1) / n;
        const xa = x1 + dx * ta, za = z1 + dz * ta, xb = x1 + dx * tb, zb = z1 + dz * tb;
        const ya = opts.heightAt ? opts.heightAt(xa, za) : (opts.y ?? 0);
        const yb = opts.heightAt ? opts.heightAt(xb, zb) : (opts.y ?? 0);
        const mx = (xa + xb) / 2, mz = (za + zb) / 2;
        const segLen = Math.hypot(xb - xa, yb - ya, zb - za);
        const rail = addBox(g, mats.wood, 0.065, 0.09, segLen + 0.08, mx, (ya + yb) / 2 + hOff, mz, { cast: opts.cast !== false });
        rail.lookAt(xb, yb + hOff, zb);
      }
    }
  }
  parent.add(g);
  return g;
}


/**
 * Collapse static child meshes of a group into a handful of material batches.
 * Cuts draw calls & shadow-map work dramatically while preserving every material
 * (so emissive windows, runes, etc. keep responding to time-of-day updates).
 */
export function mergeStaticGroup(root, skip = []) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const skipSet = new Set(skip);
  const buckets = new Map();
  const remove = [];
  root.traverse((o) => {
    if (o === root) return;
    let p = o, skipped = false;
    while (p && p !== root) { if (skipSet.has(p)) { skipped = true; break; } p = p.parent; }
    if (skipped) return;
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    if (Array.isArray(o.material) || o.material.isShaderMaterial) return;
    if (o.material.transparent) return;
    if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
    const rel = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    }
    const attrs = Object.keys(g.attributes).sort().join(',');
    const key = [o.material.uuid, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, o.layers.mask, attrs, o.renderOrder].join('|');
    g.applyMatrix4(rel);
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, mask: o.layers.mask, order: o.renderOrder, geos: [] });
    buckets.get(key).geos.push(g);
    remove.push(o);
  });
  for (const o of remove) if (o.parent) o.parent.remove(o);
  let mergedCount = 0;
  for (const b of buckets.values()) {
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    mesh.layers.mask = b.mask;
    mesh.renderOrder = b.order;
    root.add(mesh);
    mergedCount++;
  }
  return { removed: remove.length, batches: mergedCount };
}
