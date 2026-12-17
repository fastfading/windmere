import * as THREE from 'three';
import { fbm, makeRng, clamp, lerp, smoothstep } from '../core/noise.js';
import { heightAt, WORLD } from './height.js';
import { PATH_ROUTES, BELLS } from './pois.js';
import { createArchMaterials, addBox, addCyl, addSphere, addCone, makeGlowTexture, addSignpost, addFence, mergeStaticGroup } from './builders.js';

// ===========================================================================
//  Footpath ribbons
// ===========================================================================
function buildPathRibbon(scene, points, width, seed) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal', 0.5);
  const totalLen = curve.getLength();
  const n = Math.max(4, Math.ceil(totalLen / 0.95));
  const pts = curve.getSpacedPoints(n);
  const positions = [], colors = [], uvs = [], indices = [];
  const cBase = new THREE.Color(0xb99c72);
  const cWarm = new THREE.Color(0xa0825e);
  const cCool = new THREE.Color(0xccb68c);
  const cMoss = new THREE.Color(0x8f946a);
  const tmp = new THREE.Color();
  const rng = makeRng(seed);
  const valid = [];

  for (let i = 0; i <= n; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(n, i + 1)];
    let tx = next.x - prev.x, tz = next.z - prev.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    const nx = -tz, nz = tx;
    const hc = heightAt(p.x, p.z);
    valid.push(hc > 0.28);
    const taper = Math.min(1, 0.72 + 0.28 * Math.min(i / (n * 0.06), (n - i) / (n * 0.06)));
    const w = width * taper;
    const jagL = fbm(p.x * 0.21 + 3.1, p.z * 0.21 + seed, 2, 77) * 0.22;
    const jagR = fbm(p.x * 0.21 - 5.7, p.z * 0.21 + seed + 7, 2, 91) * 0.22;
    const offL = -(w * 0.5 + jagL), offR = (w * 0.5 + jagR);
    const xl = p.x + nx * offL, zl = p.z + nz * offL;
    const xr = p.x + nx * offR, zr = p.z + nz * offR;
    const yl = heightAt(xl, zl) + 0.085, yr = heightAt(xr, zr) + 0.085, yc = hc + 0.02;
    positions.push(xl, Math.max(yl, yc + 0.04), zl, xr, Math.max(yr, yc + 0.04), zr);
    uvs.push(0, i * 0.7, 1, i * 0.7);
    const edge = Math.abs(fbm(p.x * 0.13 + 1.1, p.z * 0.13 - 3.3, 2, seed + 5));
    for (let k = 0; k < 2; k++) {
      const nn = fbm(p.x * 0.16 + k * 2.7, p.z * 0.16 - k * 1.9, 2, seed + 11) * 0.5 + 0.5;
      tmp.copy(cBase).lerp(cWarm, smoothstep(0.25, 0.8, nn)).lerp(cCool, smoothstep(0.55, 0.95, fbm(p.x * 0.3, p.z * 0.3, 2, seed + 3) * 0.5 + 0.5) * 0.5);
      tmp.lerp(cMoss, (k === 0 ? smoothstep(0.05, 0.5, edge) : 0) * 0.35 + smoothstep(-0.1, 0.3, fbm(p.x * 0.4 + 2, p.z * 0.4, 2, seed + 8)) * 0.2);
      tmp.multiplyScalar(0.92 + 0.14 * rng());
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let i = 0; i < n; i++) {
    if (!valid[i] || !valid[i + 1]) continue;
    const base = i * 2;
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1.0, metalness: 0, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.layers.set(0);
  mesh.name = 'footpath';
  scene.add(mesh);
  return mesh;
}

export function buildPaths(scene) {
  const widths = {
    startDock: 2.0, dockCamp: 1.7, shore: 1.5, startWindmill: 1.8, meadowLoop: 1.6,
    eastTrail: 1.5, ruinsSpur: 1.4, islandDock: 1.7, islandTree: 1.45,
  };
  let seed = 500;
  for (const [name, pts] of Object.entries(PATH_ROUTES)) {
    buildPathRibbon(scene, pts, widths[name] || 2.0, seed++ * 37);
  }
}

// ===========================================================================
//  Piers
// ===========================================================================
export function buildPier(scene, opts) {
  const { from, to, width = 2.4, yEnd = 1.3, seed = 11, lantern = true } = opts;
  const group = new THREE.Group();
  group.name = opts.name || 'pier';
  const g = new THREE.Group();
  g.position.set(0, 0, 0);
  group.add(g);
  const rng = makeRng(seed);
  const [x1, z1] = from, [x2, z2] = to;
  const yStart = heightAt(x1, z1) + 0.12;
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const ry = Math.atan2(dx, dz);
  const ux = dx / len, uz = dz / len;
  const plankMats = [
    new THREE.MeshStandardMaterial({ color: 0x9e7852, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x8a6543, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0xb08a60, roughness: 0.88 }),
  ];
  const postMat = new THREE.MeshStandardMaterial({ color: 0x5f432e, roughness: 0.92 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xcdb88e, roughness: 1 });

  // planks
  const nPlanks = Math.floor(len / 0.46);
  for (let i = 0; i < nPlanks; i++) {
    const t = (i + 0.5) / nPlanks;
    const x = lerp(x1, x2, t) + (rng() - 0.5) * 0.03;
    const z = lerp(z1, z2, t);
    const y = lerp(yStart, yEnd, t);
    const p = new THREE.Mesh(new THREE.BoxGeometry(width + (rng() - 0.5) * 0.12, 0.12, 0.4), plankMats[Math.floor(rng() * 3)]);
    p.position.set(x, y, z);
    p.rotation.y = ry + (rng() - 0.5) * 0.025;
    p.rotation.x = -Math.atan2(yStart - yEnd, len);
    p.castShadow = true;
    p.receiveShadow = true;
    g.add(p);
  }
  // stringers
  for (const side of [-1, 1]) {
    const off = side * width * 0.36;
    const sx = Math.cos(ry) * off, sz = -Math.sin(ry) * off;
    const ax = x1 + sx, az = z1 + sz, ay = yStart - 0.18;
    const bx = x2 + sx, bz = z2 + sz, by = yEnd - 0.18;
    const segLen = Math.hypot(bx - ax, by - ay, bz - az);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, segLen), postMat);
    beam.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    beam.lookAt(bx, by, bz);
    beam.castShadow = true;
    g.add(beam);
  }
  // posts & rope rails
  const nPosts = Math.max(2, Math.ceil(len / 2.7));
  const postTops = [[], []];
  for (let i = 0; i <= nPosts; i++) {
    const t = i / nPosts;
    const x = lerp(x1, x2, t), z = lerp(z1, z2, t), y = lerp(yStart, yEnd, t);
    for (const side of [-1, 1]) {
      const off = side * (width * 0.5 - 0.08);
      const px = x + Math.cos(ry) * off, pz = z - Math.sin(ry) * off;
      const isEnd = i === nPosts || i === 0;
      const top = y + (isEnd ? 0.85 : 0.45);
      const bottom = -5.0;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, top - bottom, 7), postMat);
      post.position.set(px, (top + bottom) / 2, pz);
      post.castShadow = true;
      g.add(post);
      // post cap
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 7), postMat);
      cap.position.set(px, top + 0.04, pz);
      g.add(cap);
      postTops[side < 0 ? 0 : 1].push(new THREE.Vector3(px, top - 0.08, pz));
    }
  }
  // rope handrails along both sides (subtle sag)
  for (let s = 0; s < 2; s++) {
    for (let i = 0; i < postTops[s].length - 1; i++) {
      const a = postTops[s][i], b = postTops[s][i + 1];
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      mid.y -= 0.14;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 7, 0.028, 5, false), ropeMat);
      g.add(tube);
    }
  }

  // lanterns at the lake end
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffb44f, emissiveIntensity: 0.4, roughness: 0.5 });
  const light = new THREE.PointLight(0xffb45e, 0, 22, 1.8);
  if (lantern) {
    // tall posts at end corners
    for (const side of [-1, 1]) {
      const off = side * (width * 0.5 - 0.08);
      const px = x2 + Math.cos(ry) * off, pz = z2 - Math.sin(ry) * off;
      addCyl(g, postMat, 0.075, 0.095, 1.9, px, yEnd + 1.3, pz, { seg: 6 });
      addBox(g, postMat, 0.44, 0.07, 0.06, px - Math.cos(ry) * side * 0.0, yEnd + 2.18, pz, { ry });
      const lx = px + Math.cos(ry) * (side === -1 ? 0.22 : -0.22), lz = pz - Math.sin(ry) * (side === -1 ? 0.22 : -0.22);
      const armX = px + (side === -1 ? 1 : -1) * Math.cos(ry) * 0.18;
      const armZ = pz - (side === -1 ? 1 : -1) * Math.sin(ry) * 0.18;
      addCyl(g, postMat, 0.012, 0.012, 0.22, armX, yEnd + 2.06, armZ, { seg: 4, cast: false });
      addBox(g, lanternMat, 0.23, 0.3, 0.23, armX, yEnd + 1.82, armZ, { ry, cast: false });
      addCone(g, postMat, 0.19, 0.15, armX, yEnd + 2.04, armZ, { seg: 4, ry: ry + Math.PI / 4, cast: false });
    }
    light.position.set(x2, yEnd + 1.8, z2);
    g.add(light);
  }
  // crates/barrel props near the shore end
  if (opts.props !== false) {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.65, 0.75), plankMats[1]);
    crate.position.set(x1 + Math.cos(ry) * (width * 0.5 + 0.55), yStart + 0.05, z1 - Math.sin(ry) * (width * 0.5 + 0.55));
    crate.rotation.y = ry + 0.3;
    crate.castShadow = true;
    const groundY = heightAt(crate.position.x, crate.position.z);
    crate.position.y = groundY + 0.33;
    g.add(crate);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.86, 10), plankMats[0]);
    barrel.position.set(crate.position.x - Math.cos(ry) * 0.95, heightAt(crate.position.x - Math.cos(ry) * 0.95, crate.position.z) + 0.43, crate.position.z + Math.sin(ry) * 0.95);
    barrel.castShadow = true;
    g.add(barrel);
  }

  mergeStaticGroup(g, []);
  scene.add(group);
  let glow = 0.2;
  return {
    group, g, lanternMat, light,
    shore: new THREE.Vector3(x1, yStart, z1),
    end: new THREE.Vector3(x2, yEnd, z2),
    dir: new THREE.Vector3(ux, 0, uz),
    applyParams(p) { glow = p.windowGlow; lanternMat.emissiveIntensity = 0.16 + glow * 2.8; light.intensity = glow * 22; },
    update(dt, time) { light.intensity = glow * 22 * (0.95 + 0.05 * Math.sin(time * 7.0)); },
  };
}

// ===========================================================================
//  Rowboat
// ===========================================================================
function buildRowboatMesh() {
  const boat = new THREE.Group();
  const N = 12;
  const widthProfile = [0.44, 0.62, 0.78, 0.88, 0.93, 0.94, 0.9, 0.82, 0.7, 0.55, 0.36, 0.16, 0.03];
  const zs = [];
  for (let i = 0; i < N; i++) zs.push(lerp(-2.35, 2.55, i / (N - 1)));
  const M = 8;
  const pos = [], col = [], idx = [];
  const cLow = new THREE.Color(0x6b452b), cMid = new THREE.Color(0xa16e44), cTeal = new THREE.Color(0x4c8f93), cCream = new THREE.Color(0xe9d8b4);
  const tmp = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const z = zs[i];
    const w = widthProfile[i];
    const rocker = 0.24 * Math.pow(Math.abs(z) / 2.6, 2.0) * (z > 0 ? 1.15 : 0.8);
    for (let j = 0; j < M; j++) {
      const phi = (j / (M - 1)) * Math.PI;
      const x = w * Math.cos(phi);
      const y = 0.55 - 0.9 * Math.pow(Math.sin(phi), 0.78) + rocker;
      pos.push(x, y, z);
      // paint: teal sheer band near gunwale, cream pinstripe, warm wood hull
      const band = Math.sin(phi);
      tmp.copy(cMid).lerp(cLow, smoothstep(0.25, 0.95, band));
      if (band < 0.17) tmp.copy(cTeal).lerp(cMid, band / 0.17 * 0.25);
      if (band >= 0.17 && band < 0.23) tmp.copy(cCream);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let i = 0; i < N - 1; i++) {
    for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = a + M, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hullGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  hullGeo.setIndex(idx);
  hullGeo.computeVertexNormals();
  const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, side: THREE.DoubleSide });
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  boat.add(hull);

  // gunwale rails
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x6a452b, roughness: 0.85 });
  const woodLight = new THREE.MeshStandardMaterial({ color: 0xb08458, roughness: 0.84 });
  for (const side of [-1, 1]) {
    const pts = [];
    for (let i = 0; i < N; i++) {
      const z = zs[i];
      const rocker = 0.24 * Math.pow(Math.abs(z) / 2.6, 2.0) * (z > 0 ? 1.15 : 0.8);
      pts.push(new THREE.Vector3(side * widthProfile[i] * 1.01, 0.58 + rocker, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.06, 6, false), woodDark);
    rail.castShadow = true;
    boat.add(rail);
  }
  // seats
  function seat(z, w, yOff = 0.16) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.085, 0.36), woodLight);
    m.position.set(0, 0.55 - 0.9 * Math.pow(Math.sin(Math.acos(clamp(w / 2 / 0.925, -1, 1))), 0.78) + yOff + 0.12, z);
    // simpler robust height:
    m.position.y = 0.32;
    m.castShadow = true;
    boat.add(m);
  }
  seat(-1.15, 1.5);
  seat(0.3, 1.68);
  seat(1.55, 1.3);
  // stern & bow decks
  const deckMat = woodLight;
  const sternDeck = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.07, 0.62), deckMat);
  sternDeck.position.set(0, 0.54, -2.02);
  boat.add(sternDeck);
  const bowDeck = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.9, 3), deckMat);
  bowDeck.rotation.x = -Math.PI / 2;
  bowDeck.rotation.z = 0;
  bowDeck.position.set(0, 0.55, 2.1);
  bowDeck.scale.set(1, 1, 0.12);
  boat.add(bowDeck);
  // oars resting inside
  for (const side of [-1, 1]) {
    const oar = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.9, 6), woodLight);
    shaft.rotation.x = Math.PI / 2;
    oar.add(shaft);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.035, 0.7), woodLight);
    blade.position.z = 1.42;
    oar.add(blade);
    oar.position.set(side * 0.48, 0.46, 0.1);
    oar.rotation.y = side * 0.11;
    oar.rotation.z = side * 0.1;
    oar.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    boat.add(oar);
  }
  // rowlocks
  for (const side of [-1, 1]) {
    for (const z of [-0.25, 0.25]) {
      const lock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.12), woodDark);
      lock.position.set(side * 0.9, 0.62, z);
      boat.add(lock);
    }
  }
  // bow lantern post
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.85, 6), woodDark);
  post.position.set(0, 0.95, 2.25);
  boat.add(post);
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffb44f, emissiveIntensity: 0.5, roughness: 0.5 });
  const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.24, 0.19), lanternMat);
  lantern.position.set(0, 1.36, 2.25);
  boat.add(lantern);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.13, 4), woodDark);
  cap.position.set(0, 1.55, 2.25);
  cap.rotation.y = Math.PI / 4;
  boat.add(cap);
  const haloMat = new THREE.SpriteMaterial({
    map: makeGlowTexture('rgba(255,190,110,1)', 'rgba(255,140,60,0)', 128),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.position.set(0, 1.36, 2.25);
  halo.scale.set(1.5, 1.5, 1);
  boat.add(halo);
  const light = new THREE.PointLight(0xffb45e, 0, 12, 1.8);
  light.position.set(0, 1.45, 2.25);
  boat.add(light);
  return { boat, lanternMat, haloMat, light };
}

export function buildBoats(scene, piers) {
  const built = buildRowboatMesh();
  const boat = built.boat;
  boat.name = 'ferry-boat';
  scene.add(boat);

  const route = new THREE.CatmullRomCurve3([
    new THREE.Vector3(36.3, 0, 95.8),
    new THREE.Vector3(35.6, 0, 88.0),
    new THREE.Vector3(33.0, 0, 74.0),
    new THREE.Vector3(29.0, 0, 59.0),
    new THREE.Vector3(24.2, 0, 43.0),
    new THREE.Vector3(21.0, 0, 28.0),
    new THREE.Vector3(20.0, 0, 18.6),
    new THREE.Vector3(20.0, 0, 12.9),
  ], false, 'centripetal', 0.5);
  const routeLen = route.getLength();

  const state = {
    at: 'mainland',
    travelling: false,
    t: 0,
    from: null,
    to: null,
    duration: 14.5,
    onArrive: null,
    heading: 0.03,
  };
  const MAIN_POS = new THREE.Vector3(36.3, 0, 95.8);
  const ISLAND_POS = new THREE.Vector3(20, 0, 12.9);

  function placeIdle(side) {
    if (side === 'mainland') {
      boat.position.copy(MAIN_POS);
      state.heading = 0.04;
    } else {
      boat.position.copy(ISLAND_POS);
      state.heading = 0.02;
    }
    boat.rotation.set(0, state.heading, 0);
  }

  function startTrip(to, onArrive) {
    if (state.travelling) return false;
    state.travelling = true;
    state.t = 0;
    state.from = state.at;
    state.to = to;
    state.onArrive = onArrive;
    return true;
  }

  const _p = new THREE.Vector3(), _tan = new THREE.Vector3();
  function boatSeatWorld(out = new THREE.Vector3()) {
    return out.set(0, 0.42, 0.15).applyAxisAngle(new THREE.Vector3(0, 1, 0), boat.rotation.y).add(boat.position);
  }

  function update(dt, time) {
    if (state.travelling) {
      state.t += dt / state.duration;
      const p = Math.min(1, state.t);
      // ease in/out slightly
      const eased = clamp(p, 0, 1);
      const es = eased < 0.5 ? 2 * eased * eased : 1 - Math.pow(-2 * eased + 2, 2) / 2;
      const u = state.from === 'mainland' ? es : 1 - es;
      route.getPointAt(clamp(u, 0, 1), _p);
      route.getTangentAt(clamp(u, 0, 1), _tan);
      boat.position.set(_p.x, Math.sin(time * 1.4) * 0.035, _p.z);
      const targetHeading = Math.atan2(_tan.x, _tan.z) + (state.from === 'mainland' ? 0 : Math.PI);
      let dh = targetHeading - boat.rotation.y;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      boat.rotation.y += dh * Math.min(1, dt * 3.0);
      boat.rotation.z = Math.sin(time * 1.25) * 0.035 + Math.sin(time * 0.7) * 0.02;
      boat.rotation.x = Math.sin(time * 1.05 + 0.7) * 0.024;
      if (p >= 1) {
        state.travelling = false;
        state.at = state.to;
        placeIdle(state.at);
        const cb = state.onArrive;
        state.onArrive = null;
        if (cb) cb(state.at);
      }
    } else {
      const base = state.at === 'mainland' ? MAIN_POS : ISLAND_POS;
      boat.position.set(base.x, Math.sin(time * 1.35 + 0.3) * 0.035, base.z);
      boat.rotation.set(Math.sin(time * 1.05 + 0.7) * 0.022, state.heading + Math.sin(time * 0.5) * 0.025, Math.sin(time * 1.3) * 0.03);
    }
  }

  placeIdle('mainland');
  let glow = 0.2;
  function applyParams(p) {
    glow = p.windowGlow;
    built.lanternMat.emissiveIntensity = 0.16 + glow * 2.8;
    built.light.intensity = glow * 14;
    built.haloMat.opacity = 0.3 + glow * 0.55;
  }

  return {
    boat, state, route, routeLen, startTrip, update, applyParams, boatSeatWorld,
    MAIN_POS, ISLAND_POS, placeIdle,
  };
}

// ===========================================================================
//  Wind chimes (collectibles)
// ===========================================================================
export function buildBells(scene) {
  const glowTex = makeGlowTexture('rgba(255,238,180,1)', 'rgba(255,200,90,0)', 128);
  const sparkTex = makeGlowTexture('rgba(255,250,225,1)', 'rgba(255,220,140,0)', 64);
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xf3ead3, roughness: 0.9, side: THREE.DoubleSide });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7a5538, roughness: 0.85 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc95a43, roughness: 0.85 });
  const bells = [];
  BELLS.forEach((def, i) => {
    const g = new THREE.Group();
    const baseY = def.y + 1.55;
    g.position.set(def.x, baseY, def.z);
    const bellMat = new THREE.MeshStandardMaterial({
      color: 0xffe6a6, emissive: 0xffb84f, emissiveIntensity: 0.9, roughness: 0.22, metalness: 0.15,
      transparent: true, opacity: 0.93,
    });
    const innerMat = new THREE.MeshStandardMaterial({ color: 0xfff3cf, emissive: 0xffcf74, emissiveIntensity: 1.2, roughness: 0.4 });
    addCyl(g, woodMat, 0.2, 0.24, 0.08, 0, 0.48, 0, { seg: 10, cast: false });
    addCyl(g, woodMat, 0.035, 0.045, 0.3, 0, 0.64, 0, { seg: 6, cast: false });
    addSphere(g, woodMat, 0.05, 0, 0.82, 0, { seg: 7, rings: 5, cast: false });
    // bell body (open bottom)
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.70), bellMat);
    body.position.y = 0.34;
    body.scale.set(1, 1.06, 1);
    g.add(body);
    addCyl(g, bellMat, 0.245, 0.265, 0.05, 0, 0.14, 0, { seg: 12, open: true, cast: false });
    addSphere(g, innerMat, 0.09, 0, 0.2, 0, { seg: 8, rings: 6, cast: false });
    addCyl(g, woodMat, 0.018, 0.018, 0.28, 0, -0.02, 0, { seg: 4, cast: false });
    // paper wind catcher
    addBox(g, paperMat, 0.16, 0.36, 0.02, 0, -0.27, 0, { ry: i * 0.7, rz: 0.06 * (i % 2 ? 1 : -1), cast: false });
    addBox(g, redMat, 0.17, 0.06, 0.022, 0, -0.14, 0, { ry: i * 0.7, cast: false });
    // halo + orbiting sparkles
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7 }));
    halo.position.y = 0.3;
    halo.scale.set(2.0, 2.0, 1);
    g.add(halo);
    const sparks = [];
    for (let k = 0; k < 3; k++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 }));
      sp.scale.set(0.32, 0.32, 1);
      g.add(sp);
      sparks.push({ sprite: sp, a: k * 2.1 + i, r: 0.55 + k * 0.13, y: 0.15 + k * 0.22, speed: 0.8 + k * 0.27 });
    }
    scene.add(g);
    bells.push({ def, group: g, halo, sparks, bellMat, collected: false, baseY, worldPos: new THREE.Vector3(def.x, baseY + 0.3, def.z) });
  });

  function update(dt, time) {
    for (const b of bells) {
      if (b.collected) continue;
      b.group.position.y = b.baseY + Math.sin(time * 1.4 + b.def.x * 0.1) * 0.1;
      b.group.rotation.y += dt * 0.65;
      b.halo.material.opacity = 0.55 + 0.2 * Math.sin(time * 2.2 + b.def.z);
      const hs = 1.9 + 0.25 * Math.sin(time * 2.0 + b.def.x);
      b.halo.scale.set(hs, hs, 1);
      for (const s of b.sparks) {
        const a = time * s.speed + s.a;
        s.sprite.position.set(Math.cos(a) * s.r, 0.3 + s.y + Math.sin(a * 1.4) * 0.14, Math.sin(a) * s.r);
      }
    }
  }
  function collect(bell) {
    bell.collected = true;
    bell.group.visible = false;
  }
  function reset() {
    for (const b of bells) { b.collected = false; b.group.visible = true; }
  }
  return { bells, update, collect, reset };
}

// ===========================================================================
//  Scenic fences, signs, stepping stones
// ===========================================================================
export function buildPathDecor(scene) {
  const mats = createArchMaterials();
  const groups = [];
  // overlook fence at the start knoll
  addFence(scene, mats, [[-83, 149], [-73, 152], [-61, 152], [-49, 148]], { height: 1.0, heightAt, spacing: 2.0 });
  // shoreline stretch beside the meadow loop
  addFence(scene, mats, [[-8, 132.2], [6, 133.0], [20, 132.6]], { height: 0.95, heightAt, spacing: 2.2 });
  // around the camp meadow, partial
  addFence(scene, mats, [[41, 129], [48, 132], [57, 131]], { height: 0.96, heightAt, spacing: 2.2 });
  // island garden railings already part of cottage; add small dock fence on island root
  addSignpost(scene, mats, -58, heightAt(-58, 136.5), 136.5, 0.9, 1);
  addSignpost(scene, mats, 40.5, heightAt(40.5, 119), 119, -0.9, -1);
  addSignpost(scene, mats, -133, heightAt(-133, 62), 62, 2.5, 1);
  addSignpost(scene, mats, 146, heightAt(146, 31), 31, 0.2, 1);
  addSignpost(scene, mats, 20.8, heightAt(20.8, -6.2) + 0.0, -6.2, 0.3, 1);
}
