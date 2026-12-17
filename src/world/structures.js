import * as THREE from 'three';
import { makeRng, smoothstep, clamp } from '../core/noise.js';
import { heightAt } from './height.js';
import { createArchMaterials, addBox, addCyl, addSphere, addCone, makeRoofTexture, makeGlowTexture, addSignpost, mergeStaticGroup } from './builders.js';

// ===========================================================================
//  Echo Windmill
// ===========================================================================
export function buildWindmill(scene) {
  const mats = createArchMaterials();
  const roofTex = makeRoofTexture();
  roofTex.repeat.set(2.0, 1.8);
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.84 });
  const plaster = mats.plasterWarm;
  const X = -142, Z = 48;
  const baseY = heightAt(X, Z) - 0.25;
  const g = new THREE.Group();
  g.position.set(X, baseY, Z);
  g.rotation.y = Math.atan2(-64 - X, 143 - Z); // face the traveller's lookout
  g.name = 'windmill';

  const windowMat = new THREE.MeshStandardMaterial({ color: 0xffd98f, emissive: 0xffb347, emissiveIntensity: 0.35, roughness: 0.5 });
  const roofTowerMat = new THREE.MeshStandardMaterial({ color: 0xf2e7d1, roughness: 0.95 });

  // ---- stone base + tapered plaster tower ----------------------------------
  addCyl(g, mats.stone, 3.05, 3.35, 3.4, 0, 1.3, 0, { seg: 12 });
  addCyl(g, mats.stoneDark, 3.45, 3.55, 0.45, 0, 0.1, 0, { seg: 12 });
  addCyl(g, roofTowerMat, 2.05, 3.0, 9.6, 0, 7.8, 0, { seg: 12 });
  addCyl(g, mats.stoneWarm, 2.18, 2.25, 0.3, 0, 3.3, 0, { seg: 12 });
  addCyl(g, mats.woodDark, 2.12, 2.16, 0.28, 0, 12.55, 0, { seg: 12 });
  // gallery deck
  addCyl(g, mats.plank, 3.65, 3.65, 0.24, 0, 7.3, 0, { seg: 14 });
  addCyl(g, mats.woodDark, 3.75, 3.75, 0.16, 0, 7.12, 0, { seg: 14 });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    addBox(g, mats.woodDark, 0.1, 1.05, 0.1, Math.cos(a) * 3.45, 7.95, Math.sin(a) * 3.45, { ry: -a, cast: false });
  }
  const rail = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.065, 6, 28), mats.wood);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = 8.45;
  rail.castShadow = true;
  g.add(rail);
  // support struts under gallery
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    addBox(g, mats.woodDark, 0.13, 1.7, 0.13, Math.cos(a) * 3.05, 6.35, Math.sin(a) * 3.05, { ry: -a, rz: 0.62, cast: false });
  }

  // ---- cap roof -------------------------------------------------------------
  const cap = addCone(g, roofMat, 2.75, 3.1, 0, 14.25, 0, { seg: 12 });
  addCyl(g, mats.woodDark, 2.78, 2.82, 0.2, 0, 12.75, 0, { seg: 12 });
  addSphere(g, mats.iron, 0.22, 0, 15.95, 0, { seg: 8, rings: 6 });
  addCyl(g, mats.iron, 0.035, 0.035, 1.1, 0, 16.55, 0, { seg: 5, cast: false });
  addBox(g, mats.iron, 0.6, 0.06, 0.04, 0.18, 16.95, 0, { cast: false });
  addBox(g, mats.iron, 0.26, 0.28, 0.04, -0.12, 16.95, 0, { rz: 0.5, cast: false });
  addBox(g, mats.iron, 0.26, 0.28, 0.04, -0.12, 16.95, 0, { rz: -0.5, cast: false });

  // ---- door & windows (front is local +Z) -----------------------------------
  const doorShape = new THREE.Shape();
  doorShape.moveTo(-0.58, 0); doorShape.lineTo(-0.58, 1.75);
  doorShape.absarc(0, 1.75, 0.58, Math.PI, 0, true);
  doorShape.lineTo(0.58, 0); doorShape.closePath();
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x6f442b, roughness: 0.85 });
  const door = new THREE.Mesh(new THREE.ExtrudeGeometry(doorShape, { depth: 0.17, bevelEnabled: false, curveSegments: 10 }), doorMat);
  door.position.set(0, 1.15, 2.92);
  door.castShadow = true;
  g.add(door);
  addBox(g, mats.woodDark, 0.16, 2.65, 0.22, -0.7, 2.42, 2.98);
  addBox(g, mats.woodDark, 0.16, 2.65, 0.22, 0.7, 2.42, 2.98);
  addBox(g, mats.woodDark, 1.55, 0.18, 0.22, 0, 3.78, 2.98);
  addSphere(g, mats.iron, 0.075, 0.32, 2.4, 3.13, { seg: 8, rings: 6 });
  addBox(g, mats.stoneWarm, 2.1, 0.3, 1.45, 0, 1.05, 3.55);
  addBox(g, mats.stone, 2.4, 0.24, 1.0, 0, 0.55, 4.2);
  // lantern above the door
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffb44f, emissiveIntensity: 0.4, roughness: 0.5 });
  addBox(g, mats.iron, 0.12, 0.12, 0.55, 1.15, 3.35, 3.25, { cast: false });
  addBox(g, lanternMat, 0.26, 0.36, 0.26, 1.15, 3.08, 3.46, { cast: false });
  addCone(g, mats.iron, 0.2, 0.16, 1.15, 3.34, 3.46, { seg: 4, ry: Math.PI / 4, cast: false });

  function roundWindow(y, z, r, x = 0) {
    addCyl(g, mats.woodDark, r + 0.15, r + 0.15, 0.18, x, y, z, { rx: Math.PI / 2, seg: 14 });
    addCyl(g, windowMat, r, r, 0.2, x, y, z + 0.02, { rx: Math.PI / 2, seg: 14, cast: false });
    addBox(g, mats.woodDark, 0.08, r * 2, 0.22, x, y, z + 0.05, { cast: false });
    addBox(g, mats.woodDark, r * 2, 0.08, 0.22, x, y, z + 0.05, { cast: false });
  }
  roundWindow(5.0, 2.74, 0.42);
  roundWindow(9.45, 2.14, 0.36, 0.0);
  // small side windows
  for (const side of [-1, 1]) {
    const w = addCyl(g, mats.woodDark, 0.52, 0.52, 0.18, side * (2.62), 5.4, 0.2, { rz: Math.PI / 2, seg: 12 });
    const gl = addCyl(g, windowMat, 0.38, 0.38, 0.2, side * 2.65, 5.4, 0.2, { rz: Math.PI / 2, seg: 12, cast: false });
  }

  // ---- sails ---------------------------------------------------------------
  const spinner = new THREE.Group();
  spinner.position.set(0, 11.35, 2.55);
  g.add(spinner);
  // hub axle
  addCyl(spinner, mats.woodDark, 0.42, 0.48, 1.3, 0, 0, -0.35, { rx: Math.PI / 2, seg: 10 });
  addSphere(spinner, mats.iron, 0.34, 0, 0, 0.42, { seg: 10, rings: 7 });
  const clothSail = new THREE.MeshStandardMaterial({ color: 0xf1e3c6, roughness: 0.95, side: THREE.DoubleSide });
  const clothAccent = new THREE.MeshStandardMaterial({ color: 0xc86647, roughness: 0.95, side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Group();
    blade.rotation.z = i * Math.PI / 2 + 0.35;
    spinner.add(blade);
    // main spar
    addBox(blade, mats.woodDark, 0.22, 7.7, 0.2, 0, 3.9, 0.1);
    addBox(blade, mats.woodLight, 0.14, 6.9, 0.16, 1.05, 4.5, 0.1);
    // sail cloth
    addBox(blade, clothSail, 1.55, 4.9, 0.055, 0.55, 4.55, 0.1, { cast: false });
    addBox(blade, clothAccent, 1.55, 0.42, 0.06, 0.55, 6.58, 0.11, { cast: false });
    addBox(blade, clothAccent, 1.55, 0.16, 0.06, 0.55, 2.55, 0.11, { cast: false });
    // lattice
    for (let k = 0; k < 7; k++) {
      addBox(blade, mats.woodDark, 2.0, 0.085, 0.15, 0.68, 2.2 + k * 0.8, 0.13, { cast: false });
    }
  }

  // ---- props around the base ------------------------------------------------
  addCyl(g, mats.wood, 0.4, 0.48, 1.0, 2.9, 0.7, 3.2, { seg: 9 });
  addCyl(g, mats.woodDark, 0.46, 0.46, 0.08, 2.9, 1.24, 3.2, { seg: 9 });
  addBox(g, mats.wood, 0.85, 0.75, 0.85, -3.25, 0.62, 2.6, { ry: 0.4 });
  addBox(g, mats.woodLight, 0.72, 0.6, 0.72, -2.55, 0.55, 3.35, { ry: -0.25 });
  addSignpost(g, mats, 3.9, 0, 5.65, 0.5, 1);

  const doorLight = new THREE.PointLight(0xffb45e, 0, 20, 1.8);
  doorLight.position.set(1.1, 3.4, 3.6);
  g.add(doorLight);

  mergeStaticGroup(g, [spinner]);
  mergeStaticGroup(spinner, []);
  scene.add(g);
  let glow = 0.2;
  function applyParams(p) {
    glow = p.windowGlow;
    windowMat.emissiveIntensity = 0.12 + glow * 1.9;
    lanternMat.emissiveIntensity = 0.16 + glow * 2.7;
    doorLight.intensity = glow * 22;
  }
  function update(dt, time) {
    spinner.rotation.z -= dt * 0.42;
    lanternMat.emissiveIntensity = 0.4 + glow * 2.5;
  }
  return { group: g, spinner, applyParams, update };
}

// ===========================================================================
//  Starfall Ruins
// ===========================================================================
export function buildRuins(scene) {
  const mats = createArchMaterials();
  const X = 156, Z = 18;
  const baseY = heightAt(X, Z) - 0.1;
  const g = new THREE.Group();
  g.position.set(X, baseY, Z);
  g.rotation.y = Math.atan2(-64 - X, 143 - Z); // gateway opens toward the meadow
  g.name = 'starfall-ruins';
  const rng = makeRng(1701);

  const stoneA = mats.stoneCool;
  const stoneB = mats.stone;
  const stoneC = mats.stoneWarm;
  const stoneMats = [stoneA, stoneB, stoneC];

  // ---- circular paved platform ---------------------------------------------
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2 + rng() * 0.2;
    const rr = 2.6 + (i % 3) * 1.15 + rng() * 0.3;
    const slab = addCyl(g, stoneMats[i % 3], 2.3 + rng() * 0.6, 2.6 + rng() * 0.6, 1.1, Math.cos(a) * rr, -0.25, Math.sin(a) * rr, { seg: 7, ry: rng() * 3 });
    slab.scale.x = 1.0 + rng() * 0.2;
    slab.scale.z = 0.8 + rng() * 0.2;
    slab.receiveShadow = true;
    slab.castShadow = false;
  }
  addCyl(g, mats.stoneDark, 4.4, 5.0, 0.9, 0, -0.42, 0, { seg: 14, cast: false });
  // entry steps
  for (let i = 0; i < 3; i++) {
    addBox(g, i % 2 ? stoneB : stoneC, 4.6 - i * 0.25, 0.28, 0.95, 0, 0.32 - i * 0.06, 6.1 + i * 0.82, { cast: false });
  }

  // ---- gateway ---------------------------------------------------------------
  const pillarH = 6.3;
  for (const sx of [-1, 1]) {
    addBox(g, stoneA, 1.2, pillarH, 1.3, sx * 2.35, 0.3 + pillarH / 2, 2.3);
    addBox(g, stoneC, 1.55, 0.42, 1.6, sx * 2.35, 0.42, 2.3);
    addBox(g, stoneB, 1.48, 0.45, 1.55, sx * 2.35, 0.36 + pillarH, 2.3);
    addBox(g, stoneA, 1.42, 0.34, 1.5, sx * 2.35, 0.66 + pillarH, 2.3);
    // glowing rune strip
    addBox(g, mats.rune, 0.09, 3.4, 0.06, sx * 1.72, 3.6, 2.94, { cast: false });
    addBox(g, mats.rune, 0.5, 0.09, 0.06, sx * 1.72, 5.55, 2.94, { cast: false });
    addBox(g, mats.rune, 0.09, 0.06, 0.9, sx * 2.95, 4.8, 2.3, { cast: false });
    // moss tufts
    addSphere(g, mats.moss, 0.45, sx * 2.9, 1.15, 2.95, { seg: 8, rings: 6, sy: 0.35, sz: 0.8, cast: false });
  }
  // lintel & arch stones
  const lintel = addBox(g, stoneA, 6.5, 0.72, 1.45, 0, 7.22, 2.3, { rz: 0.025 });
  addBox(g, stoneC, 1.15, 0.85, 1.55, 0, 7.24, 2.3, { rz: 0.025 }); // keystone
  addBox(g, stoneB, 1.3, 0.62, 1.5, -2.95, 7.77, 2.3, { rz: 0.04 });
  addBox(g, stoneB, 1.05, 0.55, 1.5, 2.98, 7.07, 2.3, { rz: 0.02 });
  addBox(g, stoneC, 0.7, 0.46, 1.3, -3.8, 8.08, 2.3, { rz: 0.14 });
  // hanging vines over the gate
  const vineMat = new THREE.MeshStandardMaterial({ color: 0x4a7d4e, roughness: 0.95 });
  for (const [vx, vl] of [[-2.8, 2.1], [-1.9, 1.4], [2.5, 2.4], [3.2, 1.6], [0.9, 1.1]]) {
    addCyl(g, vineMat, 0.035, 0.05, vl, vx, 6.9 - vl / 2, 3.02, { seg: 5, cast: false });
    addSphere(g, vineMat, 0.16, vx + 0.05, 6.9 - vl, 3.02, { seg: 6, rings: 4, cast: false });
  }

  // ---- ring of standing stones ------------------------------------------------
  const stones = [];
  const nStones = 9;
  for (let i = 0; i < nStones; i++) {
    const a = -Math.PI * 0.5 + ((i + 0.5) / nStones) * Math.PI * 2;
    // leave the front sector open for the gateway
    const zz = Math.sin(a) * 5.6, xx = Math.cos(a) * 5.6;
    if (zz > 2.6 && Math.abs(xx) < 3.2) continue;
    const h = (i % 3 === 0 ? 4.4 : 2.6) + rng() * 1.5;
    const w = 0.85 + rng() * 0.35;
    const d = 0.55 + rng() * 0.25;
    const piece = new THREE.Group();
    piece.position.set(xx, 0.25, zz);
    piece.rotation.y = -a + Math.PI / 2;
    g.add(piece);
    addBox(piece, stoneMats[i % 3], w, h, d, 0, h / 2, 0);
    if (rng() < 0.45) addBox(piece, stoneB, w * 0.92, 0.55, d * 0.95, 0, h + 0.24, 0, { rz: (rng() - 0.5) * 0.25, ry: 0.15 });
    if (rng() < 0.5) addBox(piece, mats.rune, 0.07, h * 0.45, 0.05, 0, h * 0.55, d / 2 + 0.02, { cast: false });
    addSphere(piece, mats.moss, w * 0.55, -w * 0.2, 0.35, d * 0.3, { seg: 8, rings: 6, sy: 0.38, cast: false });
    addSphere(piece, mats.moss, w * 0.42, w * 0.25, h + 0.04, 0, { seg: 8, rings: 6, sy: 0.22, cast: false });
    piece.rotation.z = (rng() - 0.5) * 0.12;
    stones.push(piece);
  }

  // ---- altar & star shard ------------------------------------------------------
  addCyl(g, stoneB, 1.15, 1.35, 0.34, 0, 0.45, -0.4, { seg: 8 });
  addCyl(g, stoneA, 0.82, 1.0, 1.05, 0, 1.12, -0.4, { seg: 8 });
  addCyl(g, stoneC, 1.08, 0.86, 0.3, 0, 1.78, -0.4, { seg: 8 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.045, 6, 28), mats.rune);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0, 1.96, -0.4);
  g.add(ring);

  const crystalMat = new THREE.MeshStandardMaterial({ color: 0xb4f2fb, emissive: 0x49c8e0, emissiveIntensity: 1.0, roughness: 0.15, metalness: 0.1 });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), crystalMat);
  crystal.scale.set(0.8, 1.45, 0.8);
  crystal.position.set(0, 3.3, -0.4);
  crystal.castShadow = true;
  g.add(crystal);
  const haloMat = new THREE.SpriteMaterial({
    map: makeGlowTexture('rgba(150,235,255,1)', 'rgba(80,190,255,0)', 128),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.75,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.set(3.8, 3.8, 1);
  halo.position.set(0, 3.3, -0.4);
  g.add(halo);
  // orbiting shards
  const shardGroup = new THREE.Group();
  shardGroup.position.set(0, 3.3, -0.4);
  g.add(shardGroup);
  const shards = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.TetrahedronGeometry(0.16 + i * 0.025, 0), crystalMat);
    const a = (i / 4) * Math.PI * 2;
    m.position.set(Math.cos(a) * 1.15, Math.sin(i * 2.1) * 0.3, Math.sin(a) * 1.15);
    shardGroup.add(m);
    shards.push({ mesh: m, a, r: 1.15, yoff: Math.sin(i * 2.1) * 0.3, speed: 0.5 + i * 0.08 });
  }
  const runeLight = new THREE.PointLight(0x6fdcf0, 0, 26, 1.8);
  runeLight.position.set(0, 2.8, -0.2);
  g.add(runeLight);

  // broken column stumps between stones
  for (const [sx, sz, sh] of [[-4.4, 1.8, 1.4], [4.7, 1.4, 1.1], [1.8, -5.2, 1.6], [-2.3, -5.0, 0.9]]) {
    addCyl(g, stoneB, 0.5, 0.6, sh, sx, 0.25 + sh / 2, sz, { seg: 7, ry: rng() * 3 });
    addCyl(g, stoneC, 0.62, 0.62, 0.22, sx + (rng() - 0.5) * 0.1, 0.32 + sh, sz, { seg: 7, ry: rng() * 3 });
  }

  // a weathered signpost at the foot of the steps
  addSignpost(g, mats, 3.9, 0, 7.5, -0.5, -1);

  mergeStaticGroup(g, [crystal, halo, shardGroup, ring]);
  scene.add(g);
  let glow = 0.2;
  function applyParams(p) {
    glow = p.windowGlow;
    mats.rune.emissiveIntensity = 0.45 + glow * 2.2;
    crystalMat.emissiveIntensity = 0.5 + glow * 2.2;
    haloMat.opacity = 0.24 + glow * 0.52;
    runeLight.intensity = glow * 26;
  }
  function update(dt, time) {
    crystal.rotation.y += dt * 0.5;
    crystal.position.y = 3.3 + Math.sin(time * 1.25) * 0.16;
    halo.position.y = crystal.position.y;
    halo.scale.setScalar = halo.scale.setScalar || 1;
    const s = 3.6 + Math.sin(time * 1.5) * 0.25 + glow * 0.6;
    halo.scale.set(s, s, 1);
    shardGroup.rotation.y += dt * 0.45;
    for (const s2 of shards) {
      s2.mesh.rotation.x += dt * 0.8;
      s2.mesh.rotation.z += dt * 0.6;
      s2.mesh.position.y = s2.yoff + Math.sin(time * 1.3 + s2.a) * 0.16;
    }
    ring.rotation.z += dt * 0.15;
  }
  return { group: g, applyParams, update, crystalWorld: new THREE.Vector3(X, baseY + 3.3, Z - 0.4) };
}

// ===========================================================================
//  Wayfarer's Camp
// ===========================================================================
export function buildCamp(scene) {
  const mats = createArchMaterials();
  const cx = 52, cz = 122;
  const g = new THREE.Group();
  g.position.set(cx, heightAt(cx, cz) - 0.05, cz);
  g.name = 'camp';
  const rng = makeRng(3301);

  // ---- tent -----------------------------------------------------------------
  const tentPos = [6.2, -3.0];
  const tentRot = Math.atan2(-6.5, 3.0);
  const tent = new THREE.Group();
  const ty = heightAt(cx + tentPos[0], cz + tentPos[1]) - g.position.y;
  tent.position.set(tentPos[0], ty, tentPos[1]);
  tent.rotation.y = tentRot;
  g.add(tent);
  const halfW = 1.75, ridgeH = 2.55, depth = 4.0;
  const sideLen = Math.hypot(halfW, ridgeH);
  const ang = Math.atan2(ridgeH, halfW);
  const tentMat = new THREE.MeshStandardMaterial({ color: 0xefe1c1, roughness: 0.97, side: THREE.DoubleSide });
  const tentBand = new THREE.MeshStandardMaterial({ color: 0xc96545, roughness: 0.95, side: THREE.DoubleSide });
  const tentTrim = new THREE.MeshStandardMaterial({ color: 0x4a8588, roughness: 0.95, side: THREE.DoubleSide });
  const tentDark = new THREE.MeshStandardMaterial({ color: 0x3c2f2a, roughness: 1, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    addBox(tent, tentMat, sideLen + 0.15, 0.075, depth, side * halfW * 0.5, ridgeH * 0.5, 0, { rz: -side * ang });
    // painted stripe ribbon
    addBox(tent, tentBand, 0.42, 0.085, depth + 0.02, side * halfW * 0.76, ridgeH * 0.24, 0, { rz: -side * ang, cast: false });
    addBox(tent, tentTrim, 0.16, 0.09, depth + 0.02, side * halfW * 0.9, ridgeH * 0.1, 0, { rz: -side * ang, cast: false });
  }
  // back triangle
  function tri(mat, z, flip) {
    const geo = new THREE.BufferGeometry();
    const v = flip ? [halfW, 0.02, z, -halfW, 0.02, z, 0, ridgeH, z] : [-halfW, 0.02, z, halfW, 0.02, z, 0, ridgeH, z];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    tent.add(m);
    return m;
  }
  tri(tentMat, -depth / 2, false);
  tri(tentMat, depth / 2 - 0.01, true);
  // dark opening
  const opening = new THREE.Shape();
  opening.moveTo(-0.95, 0.03); opening.lineTo(-0.95, 1.1); opening.quadraticCurveTo(0, 2.2, 0.95, 1.1); opening.lineTo(0.95, 0.03); opening.closePath();
  const openMesh = new THREE.Mesh(new THREE.ShapeGeometry(opening, 10), tentDark);
  openMesh.position.set(0, 0, depth / 2 + 0.02);
  tent.add(openMesh);
  // rolled-up door flaps
  addBox(tent, tentMat, 0.95, 0.16, 0.5, -0.85, 1.72, depth / 2 + 0.12, { rz: 0.25, ry: 0.35, cast: false });
  addBox(tent, tentMat, 0.95, 0.16, 0.5, 0.85, 1.72, depth / 2 + 0.12, { rz: -0.25, ry: -0.35, cast: false });
  // ridge pole & uprights
  addCyl(tent, mats.woodDark, 0.055, 0.065, depth + 1.0, 0, ridgeH + 0.07, 0, { rx: Math.PI / 2, seg: 6 });
  addCyl(tent, mats.woodDark, 0.05, 0.06, ridgeH + 0.35, 0, (ridgeH + 0.35) / 2, depth / 2 + 0.22, { seg: 6 });
  // guy ropes + pegs
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const rope = addCyl(tent, mats.rope, 0.016, 0.016, 3.3, sx * 1.25, 1.36, sz * (2.75), { seg: 4, rz: sx * 1.06, rx: -sz * 0.24, cast: false });
    addCyl(tent, mats.woodDark, 0.04, 0.05, 0.42, sx * 2.8, 0.16, sz * 3.15, { seg: 5, rx: sz * 0.28, rz: -sx * 0.3, cast: false });
  }
  // ground mat at the entrance
  addBox(tent, mats.clothTeal, 1.5, 0.05, 1.25, 0, 0.03, depth / 2 + 0.8, { cast: false });
  // little flag on ridge
  const flag = new THREE.Group();
  flag.position.set(0, ridgeH + 0.38, depth / 2 + 0.25);
  addCyl(flag, mats.woodDark, 0.025, 0.03, 1.1, 0, 0.35, 0, { seg: 5, cast: false });
  const flagCloth = addBox(flag, tentBand, 0.85, 0.42, 0.035, 0.45, 0.72, 0, { cast: false });
  tent.add(flag);

  // ---- campfire ---------------------------------------------------------------
  const firePos = [-0.5, 0.3]; // local
  const fireY = heightAt(cx + firePos[0], cz + firePos[1]) - g.position.y;
  const fire = new THREE.Group();
  fire.position.set(firePos[0], fireY, firePos[1]);
  g.add(fire);
  addCyl(fire, new THREE.MeshStandardMaterial({ color: 0x332d2a, roughness: 1 }), 0.95, 1.05, 0.12, 0, 0.02, 0, { seg: 10, cast: false });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rng() * 0.2;
    const r = 0.95 + rng() * 0.16;
    addSphere(fire, i % 2 ? mats.stone : mats.stoneCool, 0.24 + rng() * 0.1, Math.cos(a) * r, 0.14, Math.sin(a) * r, { seg: 7, rings: 5, sy: 0.62, sx: 1.1, cast: false });
  }
  const logMat = new THREE.MeshStandardMaterial({ color: 0x553b2a, roughness: 0.95 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI + 0.4;
    const log = addCyl(fire, logMat, 0.11, 0.13, 1.25, Math.cos(a) * 0.18, 0.34, Math.sin(a) * 0.18, { seg: 6, rz: Math.PI / 2 - 0.3, ry: a });
  }
  // tripod & pot
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const pole = addCyl(fire, mats.woodDark, 0.035, 0.045, 2.5, Math.cos(a) * 0.45, 1.05, Math.sin(a) * 0.45, { seg: 5, rz: Math.cos(a) * 0.38, rx: -Math.sin(a) * 0.38, cast: false });
  }
  addCyl(fire, mats.iron, 0.018, 0.018, 0.85, 0, 1.72, 0, { seg: 4, cast: false });
  addCyl(fire, mats.iron, 0.34, 0.25, 0.42, 0, 1.12, 0, { seg: 10 });
  addCyl(fire, mats.iron, 0.37, 0.37, 0.06, 0, 1.35, 0, { seg: 10, cast: false });
  addBox(fire, mats.iron, 0.56, 0.055, 0.07, 0.36, 1.33, 0, { cast: false });

  // stylised flames (animated)
  const flameMatOuter = new THREE.MeshBasicMaterial({ color: 0xff7a22, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
  const flameMatInner = new THREE.MeshBasicMaterial({ color: 0xffd772, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const flames = [];
  const flameSpecs = [
    [0, 0.52, 0, 0.34, 1.15, 0.0, flameMatOuter],
    [0.16, 0.42, 0.08, 0.24, 0.85, 0.7, flameMatOuter],
    [-0.15, 0.4, -0.08, 0.23, 0.8, 1.9, flameMatOuter],
    [0.02, 0.38, 0.08, 0.2, 0.72, 3.1, flameMatInner],
  ];
  for (const [fx, fy, fz, fr, fh, ph, fm] of flameSpecs) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(fr, fh, 7, 1), fm);
    m.position.set(fx, fy + 0.2, fz);
    m.renderOrder = 5;
    fire.add(m);
    flames.push({ mesh: m, baseY: fy + 0.2, h: fh, ph });
  }
  const fireHaloMat = new THREE.SpriteMaterial({
    map: makeGlowTexture('rgba(255,170,80,1)', 'rgba(255,120,40,0)', 128),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8,
  });
  const fireHalo = new THREE.Sprite(fireHaloMat);
  fireHalo.scale.set(4.4, 4.4, 1);
  fireHalo.position.set(0, 0.85, 0);
  fire.add(fireHalo);
  const fireLight = new THREE.PointLight(0xff8d3a, 24, 24, 1.7);
  fireLight.position.set(0, 1.0, 0.15);
  fire.add(fireLight);

  // log seats around the fire
  const seatPositions = [[-2.35, 0.35, 0.35, 1], [0.25, 2.5, -0.2, 1.85], [-0.15, -2.45, 0.15, 0.2]];
  for (const [sx, sz, sy, sry] of seatPositions) {
    const s = addCyl(g, logMat, 0.3, 0.33, 2.25, sx, heightAt(cx + sx, cz + sz) - g.position.y + 0.28, sz, { seg: 8, rz: Math.PI / 2, ry: sry });
    // flatten top face colour variation: add light end caps? already cylinders ends visible
  }

  // ---- lantern pole & supplies ------------------------------------------------
  const polePos = [2.2, 3.6];
  const py = heightAt(cx + polePos[0], cz + polePos[1]) - g.position.y;
  const pole = new THREE.Group();
  pole.position.set(polePos[0], py, polePos[1]);
  g.add(pole);
  addCyl(pole, mats.woodDark, 0.07, 0.09, 3.0, 0, 1.5, 0, { seg: 6 });
  addBox(pole, mats.woodDark, 1.05, 0.08, 0.09, 0.42, 2.88, 0);
  addCyl(pole, mats.woodDark, 0.015, 0.015, 0.42, 0.84, 2.62, 0, { seg: 4, cast: false });
  const campLanternMat = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffb44f, emissiveIntensity: 0.45, roughness: 0.5 });
  addBox(pole, campLanternMat, 0.26, 0.34, 0.26, 0.84, 2.28, 0, { cast: false });
  addCyl(pole, mats.iron, 0.18, 0.11, 0.1, 0.84, 2.48, 0, { seg: 4, cast: false });
  addCyl(pole, mats.iron, 0.11, 0.16, 0.08, 0.84, 2.09, 0, { seg: 4, cast: false });
  const campLight = new THREE.PointLight(0xffb45e, 0, 20, 1.8);
  campLight.position.set(0.84, 2.3, 0);
  pole.add(campLight);

  // crates, barrels, bedroll
  const supPos = [4.6, 3.3];
  const sy = heightAt(cx + supPos[0], cz + supPos[1]) - g.position.y;
  addBox(g, mats.wood, 0.95, 0.8, 0.9, supPos[0], sy + 0.4, supPos[1], { ry: 0.35 });
  addBox(g, mats.woodLight, 0.75, 0.65, 0.75, supPos[0] - 0.25, sy + 1.1, supPos[1] + 0.1, { ry: -0.2 });
  const bedroll = addCyl(g, mats.clothCream, 0.19, 0.19, 1.05, supPos[0] - 0.25, sy + 1.5, supPos[1] + 0.12, { seg: 9, rz: Math.PI / 2, ry: -0.2 });
  addCyl(g, tentBand, 0.2, 0.2, 0.12, supPos[0] - 0.52, sy + 1.5, supPos[1] + 0.2, { seg: 9, rz: Math.PI / 2, ry: -0.2, cast: false });
  addCyl(g, mats.clothTeal, 0.2, 0.2, 0.12, supPos[0] + 0.02, sy + 1.5, supPos[1] + 0.02, { seg: 9, rz: Math.PI / 2, ry: -0.2, cast: false });
  addCyl(g, mats.wood, 0.42, 0.46, 0.98, supPos[0] + 0.95, sy + 0.48, supPos[1] - 0.45, { seg: 10 });
  addCyl(g, mats.iron, 0.45, 0.45, 0.08, supPos[0] + 0.95, sy + 0.74, supPos[1] - 0.45, { seg: 10, cast: false });
  addCyl(g, mats.iron, 0.45, 0.45, 0.08, supPos[0] + 0.95, sy + 0.24, supPos[1] - 0.45, { seg: 10, cast: false });

  // a tiny clothesline with drying cloths between pole and tree-side post
  addCyl(g, mats.woodDark, 0.055, 0.07, 2.3, -3.6, heightAt(cx - 3.6, cz - 1.6) - g.position.y + 1.15, -1.6, { seg: 6 });
  const line = addCyl(g, mats.rope, 0.015, 0.015, 3.9, -0.8, 2.42, 2.9, { seg: 4, rz: Math.PI / 2 + 0.1, ry: -0.5, cast: false });
  for (const [lx, lz, c] of [[-2.1, 2.05, mats.clothCream], [-1.5, 2.35, tentBand], [-0.9, 2.6, mats.clothTeal]]) {
    addBox(g, c, 0.5, 0.58, 0.03, lx, 2.22, lz, { ry: -0.5, cast: false });
  }

  mergeStaticGroup(g, [flag, fireHalo, ...flames.map((f) => f.mesh)]);
  scene.add(g);
  let glow = 0.2;
  const fireWorld = new THREE.Vector3(cx + firePos[0], g.position.y + fireY + 0.7, cz + firePos[1]);

  function applyParams(p) {
    glow = p.windowGlow;
    campLanternMat.emissiveIntensity = 0.16 + glow * 2.7;
    campLight.intensity = glow * 22;
    fireLight.intensity = 12 + glow * 20;
  }
  function update(dt, time) {
    // flames dance
    for (const f of flames) {
      const n = Math.sin(time * 9.0 + f.ph) * 0.12 + Math.sin(time * 14.3 + f.ph * 2.0) * 0.06;
      f.mesh.scale.set(1 + n * 0.5, 1 + n * 1.3, 1 + n * 0.5);
      f.mesh.position.y = f.baseY + n * 0.2;
      f.mesh.rotation.y = time * 0.8 + f.ph;
    }
    const flick = 0.86 + 0.1 * Math.sin(time * 11.0) + 0.06 * Math.sin(time * 17.3 + 1.2);
    fireLight.intensity = (14 + glow * 18) * flick;
    fireHalo.material.opacity = 0.55 + 0.2 * flick;
    fireHalo.scale.setScalar = fireHalo.scale.setScalar || 1;
    const hs = 4.2 + 0.35 * Math.sin(time * 8.0);
    fireHalo.scale.set(hs, hs, 1);
    flagCloth.rotation.y = Math.sin(time * 2.4) * 0.22;
    flagCloth.scale.x = 1 + 0.12 * Math.sin(time * 3.1);
    campLight.intensity = (glow * 20) * (0.96 + 0.04 * Math.sin(time * 5.0));
  }
  return { group: g, applyParams, update, fireWorld, tentWorld: new THREE.Vector3(cx + tentPos[0], g.position.y + ty, cz + tentPos[1]), firePos: new THREE.Vector3(cx + firePos[0], g.position.y + fireY, cz + firePos[1]) };
}
