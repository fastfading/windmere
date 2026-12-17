import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, fbm, smoothstep, clamp, lerp } from '../core/noise.js';
import { heightAt, slopeAt, lakeDistance } from './height.js';
import { makeToonRamp } from './vegetation.js';
import { createArchMaterials, addBox, addCyl, addSphere, addCone, makeRoofTexture, mergeStaticGroup } from './builders.js';

const _c = new THREE.Color();

function gradientColor(y, minY, maxY, ny, out) {
  const yf = clamp((y - minY) / Math.max(0.001, maxY - minY), 0, 1);
  const t = clamp(yf * 0.62 + (ny * 0.5 + 0.5) * 0.3 + 0.06, 0, 1);
  if (t < 0.38) return out.lerpColors(_TREE_DARK, _TREE_MID, t / 0.38);
  if (t < 0.68) return out.lerpColors(_TREE_MID, _TREE_LIGHT, (t - 0.38) / 0.30);
  if (t < 0.9) return out.lerpColors(_TREE_LIGHT, _TREE_HI, (t - 0.68) / 0.22);
  return out.lerpColors(_TREE_HI, _TREE_GOLD, (t - 0.9) / 0.1);
}
const _TREE_DARK = new THREE.Color(0x163d2b);
const _TREE_MID = new THREE.Color(0x255c35);
const _TREE_LIGHT = new THREE.Color(0x3f7e3d);
const _TREE_HI = new THREE.Color(0x70a54a);
const _TREE_GOLD = new THREE.Color(0xa4c260);
const BARK_LOW = new THREE.Color(0x43302a);
const BARK_MID = new THREE.Color(0x654837);
const BARK_HI = new THREE.Color(0x8a674c);

function stripNonIndexed(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  }
  return g;
}

function paintVertices(geo, fn) {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const col = fn(pos.getX(i), pos.getY(i), pos.getZ(i), i);
    colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function limbGeo(from, to, r0, r1, sides = 6) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 2, false);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  g.translate(from.x, from.y, from.z);
  g.computeVertexNormals();
  return stripNonIndexed(g);
}

// ===========================================================================
//  The Ancient Tree of Windrest Isle
// ===========================================================================
export function buildGiantTree(scene, shared) {
  const tree = new THREE.Group();
  const BX = 24, BZ = -34;
  const baseY = heightAt(BX, BZ) - 0.55;
  tree.position.set(BX, baseY, BZ);
  tree.name = 'ancient-tree';

  const toonRamp = makeToonRamp([0.4, 0.58, 0.76, 0.9, 1.0]);
  const trunkMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp });
  const leafMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp });
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec4 swayLocal = vec4(transformed, 1.0);
  float swayH = smoothstep(11.0, 25.0, transformed.y);
  #ifdef USE_INSTANCING
    vec4 swayW = modelMatrix * instanceMatrix * swayLocal;
  #else
    vec4 swayW = modelMatrix * swayLocal;
  #endif
  float sw = sin(uTime * 0.68 + swayW.x * 0.045 + swayW.z * 0.04) * 0.7 + sin(uTime * 1.3 + swayW.z * 0.11) * 0.3;
  transformed.x += sw * swayH * 0.42;
  transformed.z += sw * swayH * 0.26;
}`);
  };
  leafMat.customProgramCacheKey = () => 'giant-leaf-sway-v1';
  leafMat.needsUpdate = true;

  // ---- trunk ---------------------------------------------------------------
  const parts = [];
  const trunkH = 14.5;
  const trunk = new THREE.CylinderGeometry(1.45, 2.65, trunkH, 12, 10, false);
  trunk.translate(0, trunkH / 2, 0);
  {
    const pos = trunk.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const k = y / trunkH;
      const ang = Math.atan2(z, x);
      const flute = 1 + 0.075 * Math.sin(ang * 5 + y * 0.32) + 0.05 * Math.sin(ang * 3 - y * 0.21);
      x *= flute; z *= flute;
      x += Math.sin(k * Math.PI * 0.9) * 0.9 - k * 0.5;
      z += Math.sin(k * Math.PI * 1.3) * 0.45;
      pos.setXYZ(i, x, y, z);
    }
    trunk.computeVertexNormals();
  }
  const trunkG = paintVertices(stripNonIndexed(trunk), (x, y, z) => {
    const k = clamp(y / trunkH, 0, 1);
    const c = _c.lerpColors(BARK_LOW, BARK_MID, smoothstep(0, 0.55, k)).lerp(BARK_HI, smoothstep(0.45, 1, k) * 0.8);
    const ridge = 0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 6 + y * 0.55);
    c.multiplyScalar(0.86 + 0.22 * ridge);
    return c;
  });
  parts.push(trunkG);

  // ---- buttress roots -------------------------------------------------------
  const rng = makeRng(5501);
  const nRoots = 8;
  for (let i = 0; i < nRoots; i++) {
    const a = (i / nRoots) * Math.PI * 2 + (rng() - 0.5) * 0.34;
    const len = 5.8 + rng() * 2.8;
    const root = new THREE.CylinderGeometry(0.22, 0.95, len, 7, 4, false);
    root.translate(0, len / 2, 0);
    const rp = root.attributes.position;
    for (let v = 0; v < rp.count; v++) {
      const yy = rp.getY(v), k = yy / len;
      rp.setX(v, rp.getX(v) * (1 - k * 0.35) + Math.sin(k * 2.6) * 0.28);
      rp.setY(v, yy * 0.24 + Math.sin(k * Math.PI) * 0.18 - k * 0.4);
    }
    root.rotateZ(-Math.PI / 2 + 0.14);
    root.rotateY(-a);
    root.translate(Math.cos(a) * 1.7, 0.85, Math.sin(a) * 1.7);
    root.computeVertexNormals();
    const rg = paintVertices(stripNonIndexed(root), (x, y) => _c.lerpColors(BARK_LOW, BARK_MID, clamp(y / 2.2, 0, 1)).multiplyScalar(0.92));
    parts.push(rg);
  }

  // ---- branches -------------------------------------------------------------
  const branchSpecs = [
    { from: [0.4, 9.6, 0.2], to: [8.6, 17.0, 5.2], r0: 1.15, r1: 0.35 },
    { from: [-0.2, 10.4, 0.0], to: [-9.2, 17.2, 3.2], r0: 1.12, r1: 0.34 },
    { from: [0.1, 10.8, -0.1], to: [3.6, 18.4, -9.0], r0: 1.0, r1: 0.32 },
    { from: [0.2, 11.2, 0.2], to: [-4.6, 17.2, 8.6], r0: 0.95, r1: 0.3 },
    { from: [0.2, 12.4, 0.0], to: [2.0, 22.5, 1.2], r0: 0.85, r1: 0.28 },
    { from: [0.5, 10.6, 0.3], to: [5.4, 15.8, 4.3], r0: 0.55, r1: 0.22 }, // swing bough
    { from: [5.4, 15.8, 4.3], to: [8.8, 14.9, 6.4], r0: 0.34, r1: 0.14 },
  ];
  for (const b of branchSpecs) {
    const lg = limbGeo(new THREE.Vector3(...b.from), new THREE.Vector3(...b.to), b.r0, b.r1, 7);
    paintVertices(lg, (x, y) => _c.lerpColors(BARK_MID, BARK_HI, clamp((y - 8) / 12, 0, 1)).multiplyScalar(0.95));
    parts.push(lg);
  }
  const trunkMesh = new THREE.Mesh(mergeGeometries(parts, false), trunkMat);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = false;
  tree.add(trunkMesh);

  // ---- crown ---------------------------------------------------------------
  const lobes = [];
  const addLobe = (x, y, z, r, sy = 0.82, sz = 1.0, tint = 0) => lobes.push({ x, y, z, r, sy, sz, tint });
  // heart of the crown
  addLobe(0.6, 21.5, 0.2, 7.4, 0.84, 1.0);
  addLobe(6.0, 19.6, 2.2, 5.6, 0.82, 1.0, 0.07);
  addLobe(-5.8, 19.8, -0.8, 5.9, 0.82, 1.0);
  addLobe(2.0, 19.2, -5.6, 5.4, 0.8, 1.0);
  addLobe(-2.6, 19.0, 5.0, 5.5, 0.82, 1.0, 0.05);
  addLobe(1.4, 26.3, -0.4, 5.7, 0.84, 1.0, 0.1);
  addLobe(-3.2, 24.8, 2.4, 4.8, 0.8, 1.0, 0.08);
  // sweeping outer ring
  const ring = [
    [10.2, 17.4, 2.4, 4.5], [-9.8, 17.6, 2.0, 4.5], [7.2, 18.4, 7.0, 4.6], [-6.4, 18.6, 7.2, 4.4],
    [5.0, 18.4, -8.2, 4.3], [-5.2, 18.8, -7.6, 4.4], [10.4, 17.0, -3.2, 4.0], [-10.6, 17.2, -2.8, 4.1],
    [0.4, 17.2, 9.6, 4.2], [0.2, 17.6, -9.8, 4.1],
  ];
  for (const [x, y, z, r] of ring) addLobe(x, y, z, r, 0.8 + rng() * 0.1, 1.0, 0.03);
  // lower skirts & hanging clumps
  addLobe(8.4, 15.2, 3.6, 3.5, 0.84, 1.0, 0.02);
  addLobe(-8.0, 15.5, -2.6, 3.7, 0.84, 1.0);
  addLobe(2.4, 15.3, 8.0, 3.4, 0.84, 1.0, 0.02);
  addLobe(-2.8, 15.6, -8.2, 3.5, 0.84, 1.0);
  addLobe(4.0, 15.7, 7.2, 3.0, 0.8, 1.0, 0.01);

  let minY = Infinity, maxY = -Infinity;
  for (const l of lobes) { minY = Math.min(minY, l.y - l.r * l.sy); maxY = Math.max(maxY, l.y + l.r * l.sy); }
  const canopyParts = [];
  lobes.forEach((l, li) => {
    const g = new THREE.SphereGeometry(1, 15, 11);
    const pos = g.attributes.position;
    const ph = rng() * 10;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const bump = 1 + 0.13 * Math.sin(x * 3.4 + ph) * Math.sin(y * 2.8 + ph * 1.3) + 0.09 * Math.sin(z * 4.3 + ph * 0.7)
                     + 0.045 * Math.sin((x + z) * 6.2 + ph * 1.9);
      x *= l.r * bump; y *= l.r * l.sy * bump; z *= l.r * l.sz * bump;
      if (y < -l.r * l.sy * 0.52) y = -l.r * l.sy * 0.52 + (y + l.r * l.sy * 0.52) * 0.55;
      pos.setXYZ(i, x + l.x, y + l.y, z + l.z);
    }
    g.computeVertexNormals();
    const lobe = stripNonIndexed(g);
    const lp = lobe.attributes.position;
    const ln = lobe.attributes.normal;
    const colors = new Float32Array(lp.count * 3);
    for (let i = 0; i < lp.count; i++) {
      const wx = lp.getX(i), wy = lp.getY(i), wz = lp.getZ(i);
      const ny = ln.getY(i);
      const radial = clamp(Math.hypot(wx, wz) / 15.5, 0, 1);
      const puff = Math.sin(wx * 0.55 + wz * 0.45 + li * 1.7 + wy * 0.25) * 0.5 + 0.5;
      const col = gradientColor(wy, minY, maxY, ny, _c).clone();
      const j = clamp(wy * 0.016 + radial * 0.07 + (puff - 0.5) * 0.16 + l.tint, 0, 1);
      col.lerp(j > 0.55 ? _TREE_GOLD : _TREE_HI, Math.abs(j - 0.5) * 0.42);
      colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
    }
    lobe.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    canopyParts.push(lobe);
  });
  const canopyMesh = new THREE.Mesh(mergeGeometries(canopyParts, false), leafMat);
  canopyMesh.castShadow = true;
  canopyMesh.receiveShadow = false;
  tree.add(canopyMesh);

  // ---- hanging vines & little wind lanterns ---------------------------------
  const vineMat = new THREE.MeshStandardMaterial({ color: 0x3d7040, roughness: 0.95 });
  const vineSpecs = [
    [-7.8, 15.2, 2.6, 2.6], [8.0, 15.0, 3.0, 2.2], [-4.2, 15.6, 6.8, 2.8], [5.6, 15.4, -7.2, 2.4],
    [-6.5, 15.4, -6.6, 2.0], [0.5, 15.0, 9.2, 3.0], [9.6, 14.8, -2.0, 1.9], [-9.8, 15.4, -1.6, 2.2],
  ];
  for (const [x, y, z, len] of vineSpecs) {
    addCyl(tree, vineMat, 0.045, 0.06, len, x, y - len / 2, z, { seg: 5, cast: false });
    addSphere(tree, vineMat, 0.22 + rng() * 0.12, x + 0.1, y - len, z, { seg: 7, rings: 5, cast: false });
  }

  // ---- swing under the bough ------------------------------------------------
  const anchor = new THREE.Vector3(5.4, 10.8, 4.3);
  const ropeLen = 8.4;
  const swingPivot = new THREE.Group();
  swingPivot.position.copy(anchor);
  tree.add(swingPivot);
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xcbb68d, roughness: 1 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x7a5538, roughness: 0.85 });
  for (const dx of [-0.62, 0.62]) {
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, ropeLen, 5), ropeMat);
    rope.position.set(dx, -ropeLen / 2, 0);
    rope.castShadow = true;
    swingPivot.add(rope);
  }
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.12, 0.46), seatMat);
  seat.position.set(0, -ropeLen, 0);
  seat.castShadow = true;
  seat.receiveShadow = true;
  swingPivot.add(seat);
  for (const dx of [-0.62, 0.62]) {
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.56, 6), seatMat);
    peg.rotation.x = Math.PI / 2;
    peg.position.set(dx, -ropeLen + 0.02, 0);
    swingPivot.add(peg);
  }

  // ---- glowing paper lanterns in the crown (visible mostly at night) --------
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffb44f, emissiveIntensity: 0.6, roughness: 0.6 });
  const lanternGroup = new THREE.Group();
  tree.add(lanternGroup);
  const lanternPositions = [
    [3.4, 14.3, 3.6], [-3.6, 14.8, 2.2], [1.6, 14.9, -4.2], [6.2, 14.2, -1.2], [-6.0, 14.6, -2.2],
  ];
  for (const [x, y, z] of lanternPositions) {
    addCyl(lanternGroup, ropeMat, 0.018, 0.018, 1.1, x, y + 0.75, z, { seg: 4, cast: false });
    addSphere(lanternGroup, lanternMat, 0.23, x, y, z, { seg: 10, rings: 7, cast: false, sy: 1.15 });
    addCyl(lanternGroup, seatMat, 0.14, 0.17, 0.08, x, y + 0.28, z, { seg: 8, cast: false });
  }
  const treeLight = new THREE.PointLight(0xffbb66, 0, 30, 1.6);
  treeLight.position.set(2, 14.5, 2);
  tree.add(treeLight);

  // tiny glowing mushrooms around the roots
  const mushCap = new THREE.MeshStandardMaterial({ color: 0x9ee8f2, emissive: 0x43c9e0, emissiveIntensity: 0.5, roughness: 0.5 });
  const mushStem = new THREE.MeshStandardMaterial({ color: 0xf1ead9, roughness: 0.8 });
  const mushSpots = [[-3.6, 1.9], [4.4, 2.6], [2.9, -4.0], [-2.8, -3.4], [-5.4, 0.4], [5.6, -1.0], [1.2, 4.6]];
  for (const [mx, mz] of mushSpots) {
    const s = 0.12 + rng() * 0.1;
    addCyl(tree, mushStem, s * 0.35, s * 0.5, s * 2.2, mx, s * 1.1, mz, { seg: 6, cast: false });
    addSphere(tree, mushCap, s * 1.15, mx, s * 2.25, mz, { seg: 8, rings: 5, cast: false, sy: 0.52 });
  }

  scene.add(tree);

  function update(time) {
    swingPivot.rotation.x = Math.sin(time * 1.05) * 0.075 + Math.sin(time * 2.2) * 0.014;
    swingPivot.rotation.z = Math.sin(time * 0.8 + 1.2) * 0.02;
    lanternGroup.rotation.y = Math.sin(time * 0.4) * 0.05;
    lanternMat.emissiveIntensity = 0.25 + lanternGlow * 2.4 + 0.08 * Math.sin(time * 2.1);
    treeLight.intensity = lanternGlow * 34;
    mushCap.emissiveIntensity = 0.25 + lanternGlow * 1.6;
  }
  let lanternGlow = 0.15;
  function applyParams(p) { lanternGlow = p.windowGlow; lanternMat.emissiveIntensity = 0.25 + lanternGlow * 2.4; treeLight.intensity = lanternGlow * 34; }

  return { group: tree, update, applyParams, swingWorld: new THREE.Vector3(BX + anchor.x, baseY + anchor.y - ropeLen + 0.1, BZ + anchor.z) };
}

// ===========================================================================
//  The red-roofed cottage on Windrest Isle
// ===========================================================================
export function buildCottage(scene) {
  const mats = createArchMaterials();
  const CX = 4, CZ = -19;
  const baseY = heightAt(CX, CZ) + 0.02;
  const cottage = new THREE.Group();
  cottage.position.set(CX, baseY, CZ);
  cottage.rotation.y = Math.atan2(20 - CX, -5 - CZ); // face the island jetty
  cottage.name = 'island-cottage';

  const roofTex = makeRoofTexture();
  roofTex.repeat.set(2.2, 2.0);
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.82, metalness: 0.0 });
  const windowMat = new THREE.MeshStandardMaterial({ color: 0xffd98f, emissive: 0xffb347, emissiveIntensity: 0.35, roughness: 0.4 });
  const windowMat2 = windowMat.clone();
  windowMat2.emissiveIntensity = 0.35;
  const glassMats = [windowMat, windowMat2];
  const shutterMat = new THREE.MeshStandardMaterial({ color: 0x4b8788, roughness: 0.86 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x7b4b2f, roughness: 0.82 });
  const doorMatDark = new THREE.MeshStandardMaterial({ color: 0x5c3823, roughness: 0.85 });

  // ---- foundation & plaster body --------------------------------------------
  addBox(cottage, mats.stoneWarm, 7.6, 1.8, 6.3, 0, 0.1, 0);
  addBox(cottage, mats.stoneDark, 7.9, 0.35, 6.6, 0, -0.55, 0);
  addBox(cottage, mats.plaster, 6.6, 4.25, 5.4, 0, 3.15, 0);
  // timber frame accents
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(cottage, mats.woodDark, 0.2, 4.3, 0.2, sx * 3.24, 3.15, sz * 2.64);
  }
  for (const zz of [-2.66, 2.66]) addBox(cottage, mats.woodDark, 6.7, 0.2, 0.16, 0, 5.18, zz);
  for (const xx of [-3.3, 3.3]) addBox(cottage, mats.woodDark, 0.14, 0.2, 5.45, xx, 4.15, 0);
  // diagonal braces on the front corners
  addBox(cottage, mats.woodDark, 0.14, 1.25, 0.12, -2.75, 4.55, 2.72, { rz: -0.62 });
  addBox(cottage, mats.woodDark, 0.14, 1.25, 0.12, 2.75, 4.55, 2.72, { rz: 0.62 });

  // ---- gable triangles -------------------------------------------------------
  function gable(z, flip) {
    const g = new THREE.BufferGeometry();
    const v = flip
      ? [-3.35, 5.2, z, 0, 8.3, z, 3.35, 5.2, z]
      : [3.35, 5.2, z, 0, 8.3, z, -3.35, 5.2, z];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xf1e6cf, roughness: 0.95, side: THREE.DoubleSide }));
    m.castShadow = true; m.receiveShadow = true;
    cottage.add(m);
  }
  gable(2.71, false);
  gable(-2.71, true);

  // ---- roof -----------------------------------------------------------------
  const roofAngle = Math.atan2(3.15, 3.75);
  const slabLen = Math.hypot(3.75, 3.15) + 0.34;
  const leftRoof = addBox(cottage, roofMat, slabLen, 0.24, 7.0, -1.875, 6.68, 0, { rz: roofAngle });
  const rightRoof = addBox(cottage, roofMat, slabLen, 0.24, 7.0, 1.875, 6.68, 0, { rz: -roofAngle });
  // subtle eave boards
  addBox(cottage, mats.woodDark, 5.25, 0.16, 0.22, -1.875, 5.02, 3.48, { rz: roofAngle });
  addBox(cottage, mats.woodDark, 5.25, 0.16, 0.22, 1.875, 5.02, 3.48, { rz: -roofAngle });
  addBox(cottage, mats.woodDark, 5.25, 0.16, 0.22, -1.875, 5.02, -3.48, { rz: roofAngle });
  addBox(cottage, mats.woodDark, 5.25, 0.16, 0.22, 1.875, 5.02, -3.48, { rz: -roofAngle });
  addCyl(cottage, mats.terracotta, 0.18, 0.2, 7.25, 0, 8.3, 0, { seg: 8, rx: Math.PI / 2, cast: false });
  // barge boards on the gable edges
  for (const sz of [-3.5, 3.5]) {
    addBox(cottage, mats.woodDark, 5.1, 0.16, 0.12, -1.86, 6.7, sz, { rz: roofAngle });
    addBox(cottage, mats.woodDark, 5.1, 0.16, 0.12, 1.86, 6.7, sz, { rz: -roofAngle });
  }

  // ---- chimney --------------------------------------------------------------
  addBox(cottage, mats.stone, 0.95, 3.0, 0.95, 1.7, 7.75, -1.25);
  addBox(cottage, mats.stoneDark, 1.25, 0.24, 1.25, 1.7, 9.3, -1.25);
  addBox(cottage, mats.stoneWarm, 0.7, 0.3, 0.7, 1.7, 9.55, -1.25);
  addBox(cottage, mats.stoneWarm, 1.02, 0.2, 1.02, 1.7, 6.35, -1.25, { cast: false });
  const smokeAnchor = new THREE.Vector3(1.7, 9.85, -1.25).applyAxisAngle(new THREE.Vector3(0, 1, 0), cottage.rotation.y).add(cottage.position);

  // ---- front door with porch ------------------------------------------------
  const doorShape = new THREE.Shape();
  doorShape.moveTo(-0.56, 0);
  doorShape.lineTo(-0.56, 1.8);
  doorShape.absarc(0, 1.8, 0.56, Math.PI, 0, true);
  doorShape.lineTo(0.56, 0);
  doorShape.closePath();
  const doorGeo = new THREE.ExtrudeGeometry(doorShape, { depth: 0.14, bevelEnabled: false, curveSegments: 12 });
  const door = new THREE.Mesh(doorGeo, doorMat);
  door.position.set(-1.25, 1.02, 2.66);
  door.castShadow = true;
  cottage.add(door);
  // door frame
  addBox(cottage, mats.woodDark, 0.15, 2.4, 0.2, -1.92, 2.2, 2.74);
  addBox(cottage, mats.woodDark, 0.15, 2.4, 0.2, -0.58, 2.2, 2.74);
  addBox(cottage, mats.woodDark, 1.5, 0.16, 0.2, -1.25, 3.42, 2.74);
  addSphere(cottage, mats.iron, 0.07, -0.82, 2.15, 2.84, { seg: 8, rings: 6 });
  addBox(cottage, doorMatDark, 0.9, 0.06, 0.05, -1.25, 1.8, 2.82, { cast: false });
  addBox(cottage, doorMatDark, 0.9, 0.06, 0.05, -1.25, 2.85, 2.82, { cast: false });
  // little heart-shaped peek window in door
  addCyl(cottage, glassMats[0], 0.17, 0.17, 0.05, -1.25, 2.62, 2.82, { rx: Math.PI / 2, seg: 12, cast: false });

  // porch posts, awning & steps
  for (const px of [-2.25, -0.25]) {
    addCyl(cottage, mats.woodDark, 0.07, 0.085, 2.75, px, 2.2, 3.62, { seg: 6 });
    addBox(cottage, mats.woodDark, 0.11, 0.11, 1.3, px, 3.5, 3.18, { rx: -0.46 });
  }
  const doorRoof = addBox(cottage, roofMat, 2.5, 0.16, 1.55, -1.25, 3.55, 3.22, { rx: 0.44 });
  addBox(cottage, mats.woodDark, 2.55, 0.12, 0.12, -1.25, 3.24, 3.9, { cast: false });
  addBox(cottage, mats.stoneWarm, 2.5, 0.3, 1.35, -1.25, 1.0, 3.25);
  addBox(cottage, mats.stone, 2.8, 0.24, 0.85, -1.25, 0.62, 4.15);

  // ---- windows --------------------------------------------------------------
  function makeWindow(parent, x, y, z, w, h, ry, withShutters = true, withBox = false) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    addBox(g, mats.woodDark, w + 0.28, h + 0.28, 0.14, 0, 0, 0.0);
    addBox(g, glassMats[0], w, h, 0.08, 0, 0, 0.045, { cast: false });
    addBox(g, mats.woodDark, 0.09, h, 0.14, 0, 0, 0.07, { cast: false });
    addBox(g, mats.woodDark, w, 0.09, 0.14, 0, 0, 0.07, { cast: false });
    if (withShutters) {
      addBox(g, shutterMat, w * 0.42, h + 0.12, 0.08, -(w * 0.5 + w * 0.26), 0, 0.07, { cast: false });
      addBox(g, shutterMat, w * 0.42, h + 0.12, 0.08, (w * 0.5 + w * 0.26), 0, 0.07, { cast: false });
      // shutter slats
      for (const sx of [-1, 1]) for (let k = -1; k <= 1; k++) {
        addBox(g, doorMatDark, w * 0.32, 0.045, 0.05, sx * (w * 0.5 + w * 0.26), k * h * 0.28, 0.12, { cast: false });
      }
    }
    addBox(g, mats.woodLight, w + 0.42, 0.12, 0.3, 0, -h / 2 - 0.2, 0.1);
    if (withBox) {
      addBox(g, mats.woodDark, w + 0.3, 0.26, 0.34, 0, -h / 2 - 0.38, 0.26);
      const colors = [0xfff6e0, 0xffcf5c, 0xff9fbe, 0xff7b6e, 0xffffff];
      const rng = makeRng(99);
      for (let i = 0; i < 9; i++) {
        const bx = -w / 2 - 0.05 + (w + 0.1) * (i / 8);
        const col = colors[Math.floor(rng() * colors.length)];
        addSphere(g, new THREE.MeshStandardMaterial({ color: 0x4f8f4c, roughness: 0.9 }), 0.16, bx, -h / 2 - 0.22, 0.28, { seg: 7, rings: 5, cast: false });
        addSphere(g, new THREE.MeshStandardMaterial({ color: col, roughness: 0.8 }), 0.085, bx + (rng() - 0.5) * 0.1, -h / 2 - 0.08 + rng() * 0.05, 0.4, { seg: 6, rings: 4, cast: false });
      }
    }
    parent.add(g);
    return g;
  }
  const wFront = makeWindow(cottage, 1.15, 3.15, 2.74, 1.45, 1.3, 0, true, true);
  const wLeft = makeWindow(cottage, -3.34, 3.2, 0.3, 1.15, 1.25, -Math.PI / 2, true, false);
  const wRight = makeWindow(cottage, 3.34, 3.2, -0.6, 1.15, 1.25, Math.PI / 2, true, false);
  const wBack = makeWindow(cottage, 1.45, 3.2, -2.74, 1.2, 1.2, Math.PI, false, false);
  // attic round window
  addCyl(cottage, mats.woodDark, 0.55, 0.55, 0.16, 0.15, 6.58, 2.75, { rx: Math.PI / 2, seg: 16 });
  addCyl(cottage, glassMats[1], 0.4, 0.4, 0.18, 0.15, 6.58, 2.77, { rx: Math.PI / 2, seg: 16, cast: false });
  addBox(cottage, mats.woodDark, 0.08, 0.8, 0.2, 0.15, 6.58, 2.79, { cast: false });
  addBox(cottage, mats.woodDark, 0.8, 0.08, 0.2, 0.15, 6.58, 2.79, { cast: false });

  // ---- weather vane ---------------------------------------------------------
  const vane = new THREE.Group();
  vane.position.set(0, 8.55, 2.35);
  addCyl(vane, mats.iron, 0.03, 0.035, 1.3, 0, 0.5, 0, { seg: 6, cast: false });
  addBox(vane, mats.iron, 0.8, 0.06, 0.05, 0.1, 1.02, 0, { cast: false });
  const arrow = addCone(vane, mats.iron, 0.13, 0.3, 0.62, 1.02, 0, { seg: 4, rz: -Math.PI / 2, cast: false });
  addBox(vane, mats.iron, 0.28, 0.32, 0.04, -0.36, 1.02, 0, { rz: 0.5, cast: false });
  addBox(vane, mats.iron, 0.28, 0.32, 0.04, -0.36, 1.02, 0, { rz: -0.5, cast: false });
  addSphere(vane, mats.iron, 0.09, 0, 1.38, 0, { seg: 8, rings: 6, cast: false });
  cottage.add(vane);

  // ---- porch lantern & warm lights ------------------------------------------
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffb44f, emissiveIntensity: 0.4, roughness: 0.5 });
  addCyl(cottage, mats.iron, 0.02, 0.02, 0.45, -0.35, 3.0, 3.55, { seg: 5, cast: false });
  addBox(cottage, lanternMat, 0.22, 0.3, 0.22, -0.35, 2.72, 3.55, { cast: false });
  addCyl(cottage, mats.iron, 0.16, 0.1, 0.1, -0.35, 2.9, 3.55, { seg: 4, cast: false });
  addCyl(cottage, mats.iron, 0.1, 0.14, 0.08, -0.35, 2.54, 3.55, { seg: 4, cast: false });

  const porchLight = new THREE.PointLight(0xffb45e, 0, 22, 1.8);
  porchLight.position.set(-1.1, 2.9, 3.2);
  cottage.add(porchLight);
  const windowLight = new THREE.PointLight(0xffc06a, 0, 18, 1.8);
  windowLight.position.set(1.15, 3.1, 3.2);
  cottage.add(windowLight);

  // ---- garden patch & fence ---------------------------------------------------
  const bedSoil = addBox(cottage, new THREE.MeshStandardMaterial({ color: 0x6d513b, roughness: 1 }), 1.5, 0.16, 2.0, -2.85, 1.12, 4.1);
  const rng = makeRng(732);
  const vegMat = new THREE.MeshStandardMaterial({ color: 0x4c8c49, roughness: 0.9 });
  const bloomCols = [0xfff3d6, 0xffcf5a, 0xff9ab8, 0xff7a63, 0xa9b8ff];
  for (let i = 0; i < 10; i++) {
    const gx = -3.45 + (i % 3) * 0.58 + (rng() - 0.5) * 0.1;
    const gz = 3.35 + Math.floor(i / 3) * 0.62 + (rng() - 0.5) * 0.1;
    addSphere(cottage, vegMat, 0.18 + rng() * 0.08, gx, 0.95, gz, { seg: 7, rings: 5, sx: 1.1, sy: 0.75, sz: 1.1 });
    addSphere(cottage, new THREE.MeshStandardMaterial({ color: bloomCols[i % bloomCols.length], roughness: 0.8 }), 0.09, gx + 0.05, 1.08 + rng() * 0.08, gz, { seg: 6, rings: 4 });
  }
  // low picket fence around the garden (local)
  const fencePts = [[-3.85, 2.85], [-3.85, 5.55], [-1.85, 5.55]];
  for (let i = 0; i < fencePts.length - 1; i++) {
    const [x1, z1] = fencePts[i], [x2, z2] = fencePts[i + 1];
    const len = Math.hypot(x2 - x1, z2 - z1);
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
      addBox(cottage, mats.woodLight, 0.09, 0.75, 0.09, x, 0.62, z, { ry: Math.atan2(x2 - x1, z2 - z1), cast: false });
    }
    const mid = [(x1 + x2) / 2, (z1 + z2) / 2];
    const ry = Math.atan2(x2 - x1, z2 - z1);
    addBox(cottage, mats.woodLight, 0.06, 0.08, len, mid[0], 0.8, mid[1], { ry, cast: false });
    addBox(cottage, mats.woodLight, 0.06, 0.08, len, mid[0], 0.48, mid[1], { ry, cast: false });
  }

  // a little bench by the front window
  addBox(cottage, mats.woodLight, 1.5, 0.1, 0.42, 1.55, 1.28, 3.35);
  addBox(cottage, mats.woodDark, 0.12, 0.55, 0.38, 0.95, 1.02, 3.35);
  addBox(cottage, mats.woodDark, 0.12, 0.55, 0.38, 2.15, 1.02, 3.35);

  mergeStaticGroup(cottage, [vane]);
  scene.add(cottage);

  function applyParams(p) {
    const glow = p.windowGlow;
    windowMat.emissiveIntensity = 0.10 + glow * 1.55;
    windowMat2.emissiveIntensity = 0.10 + glow * 1.55;
    lanternMat.emissiveIntensity = 0.15 + glow * 2.7;
    porchLight.intensity = glow * 22;
    windowLight.intensity = glow * 16;
  }
  function update(dt, time) {
    vane.rotation.y = Math.sin(time * 0.23) * 0.9 + 0.4;
    porchLight.intensity *= 0.98 + 0.02 * Math.sin(time * 11.0);
  }

  const frontDir = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), cottage.rotation.y);
  const porchWorld = new THREE.Vector3(-1.25, 1.0, 4.7).applyAxisAngle(new THREE.Vector3(0, 1, 0), cottage.rotation.y).add(cottage.position);
  return { group: cottage, update, applyParams, smokeAnchor, porchWorld, frontDir, rotationY: cottage.rotation.y };
}

/** Stepping stones along a polyline, following the terrain. */
export function addSteppingStones(parent, points, opts = {}) {
  const rng = makeRng(opts.seed || 611);
  const mat = new THREE.MeshStandardMaterial({ color: 0xc9bda4, roughness: 0.96 });
  const mat2 = new THREE.MeshStandardMaterial({ color: 0xb3a891, roughness: 0.96 });
  const step = opts.spacing || 1.15;
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, z1] = points[i], [x2, z2] = points[i + 1];
    const len = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = x1 + (x2 - x1) * t + (rng() - 0.5) * 0.5;
      const z = z1 + (z2 - z1) * t + (rng() - 0.5) * 0.5;
      const h = heightAt(x, z);
      if (opts.waterLevel !== undefined && h < opts.waterLevel) continue;
      const rr = 0.34 + rng() * 0.22;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr * 1.08, 0.14, 6), rng() < 0.5 ? mat : mat2);
      m.position.set(x, h + 0.07, z);
      m.rotation.y = rng() * 6.28;
      m.scale.set(1 + rng() * 0.35, 1, 0.8 + rng() * 0.3);
      m.receiveShadow = true;
      parent.add(m);
    }
  }
}
