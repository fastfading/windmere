import * as THREE from 'three';
import { makeToonRamp } from '../world/vegetation.js';
import { heightAt, slopeAt, WORLD } from '../world/height.js';
import { walkableHeightAt } from '../world/ground.js';
import { clamp, lerp, smoothstep } from '../core/noise.js';

const _up = new THREE.Vector3(0, 1, 0);
const _fwd = new THREE.Vector3();

function angleLerp(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function toonMat(color, ramp, opts = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...opts });
}

export function createPlayer(scene) {
  const ramp = makeToonRamp([0.45, 0.62, 0.8, 0.92, 1.0]);
  const mats = {
    skin: toonMat(0xf1c6a0, ramp),
    hair: toonMat(0x4a3124, ramp),
    cream: toonMat(0xeee0c0, ramp),
    creamDark: toonMat(0xd8c7a2, ramp),
    teal: toonMat(0x3f7e84, ramp),
    tealDark: toonMat(0x2f646c, ramp),
    trousers: toonMat(0x465f68, ramp),
    boot: toonMat(0x5b3d2b, ramp),
    leather: toonMat(0x7a5437, ramp),
    leatherDark: toonMat(0x573b28, ramp),
    scarf: toonMat(0xcf5a3e, ramp),
    scarfDark: toonMat(0xb34832, ramp),
    straw: toonMat(0xe8cd8f, ramp),
    eye: toonMat(0x2a1f1c, ramp),
    blush: toonMat(0xe79a86, ramp),
    cloth: toonMat(0xf1e3c4, ramp),
    clothRed: toonMat(0xc75c40, ramp),
    clothTeal: toonMat(0x4b8d92, ramp),
    wood: toonMat(0x7f5a3a, ramp),
    woodDark: toonMat(0x5a3d29, ramp),
  };

  const root = new THREE.Group();
  root.name = 'traveller';
  scene.add(root);
  const rig = new THREE.Group();
  root.add(rig);

  function mesh(geo, mat, x = 0, y = 0, z = 0, opts = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(opts.rx || 0, opts.ry || 0, opts.rz || 0);
    m.scale.set(opts.sx || 1, opts.sy || 1, opts.sz || 1);
    m.castShadow = opts.cast !== false;
    m.receiveShadow = false;
    (opts.parent || rig).add(m);
    return m;
  }
  function group(parent, x = 0, y = 0, z = 0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    (parent || rig).add(g);
    return g;
  }

  // ---- body -----------------------------------------------------------------
  const body = group(rig, 0, 0, 0); // bobbing root for walk cycle
  // cream tunic base
  const torso = mesh(new THREE.CylinderGeometry(0.205, 0.278, 0.58, 12), mats.cream, 0, 1.17, 0, { parent: body });
  torso.scale.z = 0.82;
  // subtle tunic hem
  mesh(new THREE.CylinderGeometry(0.278, 0.3, 0.1, 12, 1, true), mats.creamDark, 0, 0.87, 0, { parent: body, cast: false }).scale.z = 0.82;
  // fitted teal bodice
  const bodice = mesh(new THREE.CylinderGeometry(0.218, 0.262, 0.32, 12), mats.teal, 0, 1.27, 0, { parent: body, cast: false });
  bodice.scale.z = 0.86;
  // front placket
  mesh(new THREE.BoxGeometry(0.055, 0.28, 0.03), mats.tealDark, 0, 1.27, 0.225, { parent: body, cast: false });
  // cream shoulder capelet
  const capelet = mesh(new THREE.CylinderGeometry(0.135, 0.33, 0.25, 12, 1, true), mats.cream, 0, 1.44, 0, { parent: body });
  capelet.scale.z = 0.82;
  mesh(new THREE.CylinderGeometry(0.325, 0.338, 0.048, 12, 1, true), mats.creamDark, 0, 1.325, 0, { parent: body, cast: false }).scale.z = 0.82;
  mesh(new THREE.SphereGeometry(0.085, 10, 7), mats.cream, -0.27, 1.47, 0, { parent: body });
  mesh(new THREE.SphereGeometry(0.085, 10, 7), mats.cream, 0.27, 1.47, 0, { parent: body });
  // belt
  mesh(new THREE.CylinderGeometry(0.268, 0.282, 0.085, 12), mats.leatherDark, 0, 1.07, 0, { parent: body }).scale.z = 0.85;
  mesh(new THREE.BoxGeometry(0.115, 0.105, 0.05), mats.straw, 0, 1.07, 0.232, { parent: body, cast: false });
  // leather satchel on the right hip
  const bag = mesh(new THREE.BoxGeometry(0.19, 0.27, 0.15), mats.leather, 0.315, 0.96, 0.03, { parent: body, ry: 0.15 });
  bag.rotation.z = 0.12;
  mesh(new THREE.BoxGeometry(0.2, 0.095, 0.16), mats.leatherDark, 0.325, 1.045, 0.03, { parent: body, cast: false }).rotation.z = 0.12;
  mesh(new THREE.SphereGeometry(0.026, 6, 5), mats.straw, 0.335, 1.02, 0.115, { parent: body, cast: false });
  // strap across the chest & back
  const strap = mesh(new THREE.TorusGeometry(0.285, 0.026, 6, 18), mats.leatherDark, 0, 1.24, 0, { parent: body, cast: false });
  strap.scale.set(1.02, 1.28, 0.8);
  strap.rotation.set(0.2, 0.0, 0.72);

  // ---- head -----------------------------------------------------------------
  const head = group(body, 0, 1.65, 0);
  const skull = mesh(new THREE.SphereGeometry(0.225, 18, 14), mats.skin, 0, 0, 0, { parent: head });
  skull.scale.set(0.96, 1.0, 0.94);
  // hair back & sides
  const hairBack = mesh(new THREE.SphereGeometry(0.238, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.72), mats.hair, 0, 0.035, -0.035, { parent: head });
  hairBack.rotation.x = -0.42;
  hairBack.scale.set(1.0, 1.02, 1.0);
  // fringe
  mesh(new THREE.SphereGeometry(0.13, 10, 8), mats.hair, -0.12, 0.13, 0.13, { parent: head, cast: false, sz: 0.8 });
  mesh(new THREE.SphereGeometry(0.11, 10, 8), mats.hair, 0.08, 0.155, 0.15, { parent: head, cast: false, sz: 0.75 });
  mesh(new THREE.SphereGeometry(0.09, 10, 8), mats.hair, 0.19, 0.08, 0.08, { parent: head, cast: false });
  // side locks
  mesh(new THREE.CapsuleGeometry(0.055, 0.2, 4, 8), mats.hair, -0.205, -0.08, 0.02, { parent: head, rz: -0.1, cast: false });
  mesh(new THREE.CapsuleGeometry(0.055, 0.2, 4, 8), mats.hair, 0.205, -0.08, 0.02, { parent: head, rz: 0.1, cast: false });
  // eyes, nose, cheeks
  mesh(new THREE.SphereGeometry(0.027, 8, 6), mats.eye, -0.078, 0.015, 0.205, { parent: head, cast: false, sy: 1.25 });
  mesh(new THREE.SphereGeometry(0.027, 8, 6), mats.eye, 0.078, 0.015, 0.205, { parent: head, cast: false, sy: 1.25 });
  mesh(new THREE.SphereGeometry(0.02, 6, 5), mats.skin, 0, -0.035, 0.223, { parent: head, cast: false, sy: 0.8 });
  mesh(new THREE.SphereGeometry(0.036, 6, 5), mats.blush, -0.13, -0.06, 0.175, { parent: head, cast: false, sy: 0.55, sz: 0.4 });
  mesh(new THREE.SphereGeometry(0.036, 6, 5), mats.blush, 0.13, -0.06, 0.175, { parent: head, cast: false, sy: 0.55, sz: 0.4 });

  // ---- straw hat ---------------------------------------------------------------
  const hat = group(head, 0, 0.19, -0.01);
  const brim = mesh(new THREE.CylinderGeometry(0.5, 0.555, 0.045, 20), mats.straw, 0, 0.045, 0, { parent: hat });
  // slightly droop the brim
  {
    const pos = brim.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (r > 0.3) pos.setY(i, pos.getY(i) - (r - 0.3) * 0.16);
    }
    brim.geometry.computeVertexNormals();
  }
  mesh(new THREE.CylinderGeometry(0.2, 0.255, 0.23, 16), mats.straw, 0, 0.2, 0, { parent: hat });
  mesh(new THREE.SphereGeometry(0.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.straw, 0, 0.31, 0, { parent: hat, sy: 0.45 });
  mesh(new THREE.CylinderGeometry(0.258, 0.263, 0.07, 16, 1, true), mats.scarfDark, 0, 0.165, 0, { parent: hat, cast: false });
  // little flower tucked into the ribbon
  mesh(new THREE.SphereGeometry(0.055, 8, 6), mats.cream, 0.22, 0.2, 0.15, { parent: hat, cast: false, sz: 0.5 });
  mesh(new THREE.SphereGeometry(0.03, 6, 5), mats.clothRed, 0.245, 0.2, 0.165, { parent: hat, cast: false });

  // ---- scarf --------------------------------------------------------------------
  mesh(new THREE.TorusGeometry(0.175, 0.082, 8, 18), mats.scarf, 0, 1.49, 0.005, { parent: body, rx: Math.PI / 2 }).scale.set(1.06, 0.9, 1.0);
  const scarfTails = [];
  function makeScarfTail(x, len, phase) {
    const segs = [];
    let parent = group(body, x, 1.47, -0.2);
    parent.rotation.x = 0.25;
    for (let i = 0; i < len; i++) {
      const seg = group(parent, 0, 0, i === 0 ? 0 : -0.19);
      const w = 0.16 - i * 0.012;
      mesh(new THREE.BoxGeometry(w, 0.03, 0.2), i % 2 ? mats.scarfDark : mats.scarf, 0, 0, -0.095, { parent: seg, cast: i < 3 });
      segs.push(seg);
      parent = seg;
    }
    scarfTails.push({ segs, phase });
  }
  makeScarfTail(0.075, 6, 0);
  makeScarfTail(-0.085, 5, 1.7);

  // ---- arms ---------------------------------------------------------------------
  function makeArm(side) {
    const shoulder = group(body, side * 0.275, 1.4, 0);
    // sleeve
    mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.34, 8), mats.cream, side * 0.02, -0.16, 0, { parent: shoulder });
    mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.28, 8), mats.creamDark, side * 0.025, -0.44, 0, { parent: shoulder });
    // cuff
    mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.06, 8), mats.teal, side * 0.025, -0.56, 0, { parent: shoulder, cast: false });
    // hand
    mesh(new THREE.SphereGeometry(0.072, 10, 8), mats.skin, side * 0.025, -0.64, 0, { parent: shoulder });
    return shoulder;
  }
  const armL = makeArm(-1), armR = makeArm(1);

  // ---- legs ---------------------------------------------------------------------
  function makeLeg(side) {
    const hip = group(body, side * 0.135, 0.86, 0);
    mesh(new THREE.CylinderGeometry(0.105, 0.09, 0.42, 8), mats.trousers, 0, -0.21, 0, { parent: hip });
    mesh(new THREE.CylinderGeometry(0.088, 0.095, 0.3, 8), mats.boot, 0, -0.56, 0, { parent: hip });
    mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 8), mats.leather, 0, -0.43, 0, { parent: hip, cast: false });
    const foot = mesh(new THREE.BoxGeometry(0.155, 0.11, 0.27), mats.boot, 0, -0.72, 0.075, { parent: hip });
    return hip;
  }
  const legL = makeLeg(-1), legR = makeLeg(1);

  // ---- wind glider (hidden unless gliding) ------------------------------------------
  const glider = group(root, 0, 2.62, -0.06);
  glider.visible = false;
  {
    const nose = new THREE.Vector3(0, 0.08, 1.72);
    const tail = new THREE.Vector3(0, 0.0, -1.25);
    const tipL = new THREE.Vector3(-3.0, 0.14, -0.38);
    const tipR = new THREE.Vector3(3.0, 0.14, -0.38);
    function wingPanel(a, b, c, d, colorA, colorB) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.computeVertexNormals();
      const ca = new THREE.Color(colorA), cb = new THREE.Color(colorB);
      g.setAttribute('color', new THREE.Float32BufferAttribute([ca.r, ca.g, ca.b, ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cb.r, cb.g, cb.b], 3));
      return g;
    }
    const parts = [];
    const cream = 0xf4e7ca, sand = 0xe3cd9c, red = 0xc95a3e, teal = 0x3f858c, deep = 0xa9432f, gold = 0xe6b65e;
    const aL = new THREE.Vector3(-0.9, 0.16, 0.25), aR = new THREE.Vector3(0.9, 0.16, 0.25);
    const bL = new THREE.Vector3(-0.78, 0.03, -0.9), bR = new THREE.Vector3(0.78, 0.03, -0.9);
    // inner wing panels (terracotta with golden sand trailing edge)
    parts.push(wingPanel(nose, aL, bL, tail, red, gold));
    parts.push(wingPanel(nose, tail, bR, aR, red, gold));
    // outer wing panels (cream & warm sand)
    parts.push(wingPanel(aL, tipL, new THREE.Vector3(-2.3, 0.08, -0.45), bL, cream, sand));
    parts.push(wingPanel(aR, bR, new THREE.Vector3(2.3, 0.08, -0.45), tipR, sand, cream));
    // teal wingtips
    parts.push(wingPanel(tipL, new THREE.Vector3(-3.16, 0.34, -0.52), new THREE.Vector3(-2.72, 0.3, -0.62), new THREE.Vector3(-2.3, 0.08, -0.45), teal, deep));
    parts.push(wingPanel(tipR, new THREE.Vector3(2.3, 0.08, -0.45), new THREE.Vector3(2.72, 0.3, -0.62), new THREE.Vector3(3.16, 0.34, -0.52), teal, deep));
    // winglets / raised tips make the silhouette readable from behind
    parts.push(wingPanel(new THREE.Vector3(-3.0, 0.14, -0.38), new THREE.Vector3(-3.28, 0.72, -0.5), new THREE.Vector3(-2.78, 0.74, -0.7), new THREE.Vector3(-2.3, 0.08, -0.45), teal, deep));
    parts.push(wingPanel(new THREE.Vector3(3.0, 0.14, -0.38), new THREE.Vector3(2.3, 0.08, -0.45), new THREE.Vector3(2.78, 0.74, -0.7), new THREE.Vector3(3.28, 0.72, -0.5), teal, deep));
    const wingGeo = mergeSimple(parts);
    const wingMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9, metalness: 0.0 });
    const wings = new THREE.Mesh(wingGeo, wingMat);
    wings.castShadow = true;
    glider.add(wings);

    const beam = (from, to, r = 0.035, mat = mats.wood) => {
      const dir = new THREE.Vector3().subVectors(to, from);
      const len = dir.length();
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r, len, 6), mat);
      m.position.copy(from).addScaledVector(dir, 0.5);
      m.quaternion.setFromUnitVectors(_up, dir.clone().normalize());
      m.castShadow = true;
      glider.add(m);
      return m;
    };
    // wooden skeleton
    beam(nose, tail, 0.048, mats.woodDark);
    beam(tipL, tipR, 0.04, mats.wood);
    beam(nose, tipL, 0.032, mats.wood);
    beam(nose, tipR, 0.032, mats.wood);
    beam(tail, tipL, 0.028, mats.wood);
    beam(tail, tipR, 0.028, mats.wood);
    beam(new THREE.Vector3(-3.0, 0.14, -0.38), new THREE.Vector3(-3.28, 0.72, -0.5), 0.028, mats.woodDark);
    beam(new THREE.Vector3(3.0, 0.14, -0.38), new THREE.Vector3(3.28, 0.72, -0.5), 0.028, mats.woodDark);
    // control triangle
    beam(new THREE.Vector3(-0.36, -0.02, 0.42), new THREE.Vector3(-0.4, -0.98, 0.46), 0.03, mats.woodDark);
    beam(new THREE.Vector3(0.36, -0.02, 0.42), new THREE.Vector3(0.4, -0.98, 0.46), 0.03, mats.woodDark);
    beam(new THREE.Vector3(-0.46, -0.98, 0.46), new THREE.Vector3(0.46, -0.98, 0.46), 0.034, mats.woodDark);
    // vertical tail fin
    const fin = wingPanel(tail, new THREE.Vector3(0.0, 0.86, -1.26), new THREE.Vector3(0.0, 0.16, -1.62), new THREE.Vector3(0, -0.02, -1.25), red, teal);
    const finMesh = new THREE.Mesh(fin, wingMat);
    finMesh.castShadow = true;
    glider.add(finMesh);
    beam(new THREE.Vector3(0, 0.0, -1.25), new THREE.Vector3(0.0, 0.88, -1.26), 0.028, mats.woodDark);
    // little fluttering ribbon at the tail
    const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.5), mats.scarf);
    ribbon.position.set(0, 0.08, -1.6);
    ribbon.rotation.x = -Math.PI / 2 + 0.2;
    glider.add(ribbon);
    glider.userData.ribbon = ribbon;
  }

  // ============================================================================
  //  state & physics
  // ============================================================================
  const state = {
    x: WORLD.START.x, y: 0, z: WORLD.START.z,
    vx: 0, vz: 0, vy: 0,
    heading: 2.7,
    grounded: true, swimming: false, gliding: false, sitting: false, inBoat: false,
    speed: 0, glideSpeed: 13, bank: 0, glidePitch: 0,
    walkPhase: 0, wasJumpHeld: false, launchCooldown: 0,
    mode: 'walk',
  };
  state.y = walkableHeightAt(state.x, state.z);

  const _desired = new THREE.Vector3();
  const _camF = new THREE.Vector3(), _camR = new THREE.Vector3();

  function teleport(x, z, yaw = null) {
    state.x = x; state.z = z;
    state.y = walkableHeightAt(x, z);
    state.vx = state.vz = state.vy = 0;
    state.grounded = true; state.swimming = false; state.gliding = false; state.sitting = state.inBoat = false;
    state.speed = 0;
    if (yaw !== null && yaw !== undefined) state.heading = yaw;
    state.bank = 0; state.glidePitch = 0;
    glider.visible = false;
    glider.scale.setScalar(1);
    syncTransform(0, 0);
  }

  function startGlide(fromGround = false) {
    if (state.swimming || state.sitting) return;
    if (!state.gliding) {
      state.gliding = true;
      state.grounded = false;
      state.glideSpeed = Math.max(8.5, Math.abs(state.speed) * 0.5 + 8.0);
      if (fromGround) {
        state.vy = 4.6;
        state.heading = state.camYaw ?? state.heading;
      } else {
        state.vy = Math.max(state.vy, -1.0) + 1.8;
      }
      glider.visible = true;
      glider.scale.setScalar(0.01);
      state.bank = 0; state.glidePitch = 0;
    } else {
      stopGlide();
    }
  }
  function stopGlide() {
    if (!state.gliding) return;
    state.gliding = false;
    state.vy = Math.min(state.vy, -0.5);
    glider.visible = false;
  }

  function syncTransform(time, dt, camYaw) {
    root.position.set(state.x, state.y, state.z);
    root.rotation.y = state.heading;
    if (state.sitting) root.visible = true;
  }

  /**
   * @param dt seconds
   * @param input { mx, mz, sprint, jump, jumpPressed, glidePressed, lookYaw } where mx = right(+)/left(-), mz = forward(+)/back(-)
   * @param camYaw camera facing direction (character moves relative to it)
   * @returns state
   */
  function update(dt, input, camYaw, time) {
    state.camYaw = camYaw;
    if (state.sitting) {
      // pose handled externally (boat), just animate scarf & subtle bob
      animateIdle(dt, time, 0.2);
      root.position.set(state.x, state.y, state.z);
      root.rotation.y = state.heading;
      return state;
    }
    state.launchCooldown = Math.max(0, state.launchCooldown - dt);

    // camera-relative basis
    const cf = Math.sin(camYaw), cfz = Math.cos(camYaw);
    // right vector = (-cos, 0, sin)
    const rx = -cfz, rz = cf;
    let wishX = cf * input.mz + rx * input.mx;
    let wishZ = cfz * input.mz + rz * input.mx;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) { wishX /= wishLen; wishZ /= wishLen; }
    const moving = wishLen > 0.05;

    const ground = walkableHeightAt(state.x, state.z);

    if (input.glidePressed) {
      if (state.gliding) stopGlide();
      else if (state.grounded || state.swimming) startGlide(true);
      else startGlide(false);
    }

    if (state.gliding) {
      // ---------------- gliding flight ----------------
      // steering
      const turn = (input.mx !== 0 ? -input.mx : 0) * 1.15;
      state.heading += turn * dt;
      // W/S pitch: forward dives & speeds up, back flares & slows
      let pitchTarget = 0;
      if (input.mz > 0.1) pitchTarget = -0.32;       // nose down
      else if (input.mz < -0.1) pitchTarget = 0.30;  // nose up
      if (input.boost && ground > -1) pitchTarget = Math.min(pitchTarget, -0.55);
      state.glidePitch += (pitchTarget - state.glidePitch) * Math.min(1, dt * 3.2);
      state.bank += (turn * 0.52 - state.bank) * Math.min(1, dt * 4.0);

      let targetSpeed = 13.2 - state.glidePitch * 9.0;
      let vy = -1.7 + state.glidePitch * 6.8;
      if (input.boost) { targetSpeed = 19.5; vy = -7.5; }
      if (input.jump && state.y < 175) { // ride a warm thermal upward
        vy = 4.2;
        targetSpeed = 11.0;
      }
      state.glideSpeed += (targetSpeed - state.glideSpeed) * Math.min(1, dt * 1.4);
      state.vy += (vy - state.vy) * Math.min(1, dt * 2.6);
      // gentle natural floating swell
      state.vy += Math.sin(time * 0.9 + state.x * 0.02) * 0.22 * dt;
      if (state.y > 170) state.vy = Math.min(state.vy, -0.5);

      const fwdX = Math.sin(state.heading), fwdZ = Math.cos(state.heading);
      const sp = state.glideSpeed;
      state.vx = fwdX * sp;
      state.vz = fwdZ * sp;
      state.x += state.vx * dt;
      state.z += state.vz * dt;
      state.y += state.vy * dt;
      state.speed = sp;

      // world bounds
      clampToWorld();

      const gNow = walkableHeightAt(state.x, state.z);
      // landing on terrain
      if (state.y <= gNow + 0.02) {
        state.y = gNow;
        state.gliding = false;
        state.grounded = true;
        glider.visible = false;
        state.vy = 0;
        state.speed = sp * 0.45;
        state.vx *= 0.4; state.vz *= 0.4;
      } else if (gNow < -0.85 && state.y <= -0.15) {
        // splashing down in deep water -> swim
        state.y = -0.85;
        state.gliding = false;
        glider.visible = false;
        state.swimming = true;
        state.grounded = false;
        state.vy = 0;
      }
      if (state.gliding) {
        glider.scale.setScalar(Math.min(1, glider.scale.x + dt * 5));
        animateGlide(dt, time, input);
        root.position.set(state.x, state.y, state.z);
        root.rotation.y = state.heading;
        return state;
      }
    }

    // ---------------- water / walking / swimming ----------------
    const deepWater = ground < -0.85;
    if (state.swimming) {
      if (!deepWater && ground > -0.55) {
        state.swimming = false;
        state.grounded = true;
      }
    } else if (deepWater && state.y <= ground + 0.35) {
      // walked or fell into deep water
      state.swimming = true;
      state.grounded = false;
      state.gliding = false;
      glider.visible = false;
      state.vy = 0;
    }

    if (state.swimming) {
      const swimSpeed = 3.5;
      const targetVx = wishX * swimSpeed, targetVz = wishZ * swimSpeed;
      state.vx += (targetVx - state.vx) * Math.min(1, dt * 3.0);
      state.vz += (targetVz - state.vz) * Math.min(1, dt * 3.0);
      state.x += state.vx * dt; state.z += state.vz * dt;
      state.y += (-0.86 + Math.sin(time * 2.2) * 0.05 - state.y) * Math.min(1, dt * 5.0);
      state.vy = 0;
      state.speed = Math.hypot(state.vx, state.vz);
      if (moving) state.heading = angleLerp(state.heading, Math.atan2(wishX, wishZ), Math.min(1, dt * 6.0));
      clampToWorld();
      animateSwim(dt, time, state.speed);
      root.position.set(state.x, state.y, state.z);
      root.rotation.y = state.heading;
      return state;
    }

    // ground movement
    const onSnow = state.y > 72 && state.z < -70;
    const wading = ground < -0.05 && ground >= -0.85;
    const speedMax = (input.sprint && !wading ? 10.8 : 6.6) * (wading ? 0.62 : 1.0) * (onSnow ? 0.88 : 1.0);
    const targetVx = wishX * speedMax, targetVz = wishZ * speedMax;
    const accel = state.grounded ? 11.0 : 3.2;
    state.vx += (targetVx - state.vx) * Math.min(1, dt * accel);
    state.vz += (targetVz - state.vz) * Math.min(1, dt * accel);
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    state.speed = Math.hypot(state.vx, state.vz);

    if (moving) {
      const targetHeading = Math.atan2(wishX, wishZ);
      state.heading = angleLerp(state.heading, targetHeading, Math.min(1, dt * 10.0));
    }
    clampToWorld();

    const g2 = walkableHeightAt(state.x, state.z);
    if (state.grounded) {
      if (state.vy <= 0.01) {
        state.y = g2;
        state.vy = 0;
      }
      if (input.jumpPressed) {
        state.vy = 7.2;
        state.grounded = false;
        state.y += 0.05;
      }
    }
    if (!state.grounded) {
      state.vy -= 19.5 * dt;
      state.y += state.vy * dt;
      if (state.y <= g2) {
        state.y = g2;
        state.vy = 0;
        state.grounded = true;
      }
      // holding jump / re-press while airborne can also unfurl wings? (F is primary)
    }

    animateWalk(dt, time, state.speed, wading);
    root.position.set(state.x, state.y, state.z);
    root.rotation.y = state.heading;
    return state;
  }

  function clampToWorld() {
    const B = WORLD.BOUNDS;
    if (state.x < B.minX) { state.x = B.minX; state.vx = Math.max(0, state.vx); }
    if (state.x > B.maxX) { state.x = B.maxX; state.vx = Math.min(0, state.vx); }
    if (state.z < B.minZ) { state.z = B.minZ; state.vz = Math.max(0, state.vz); }
    if (state.z > B.maxZ) { state.z = B.maxZ; state.vz = Math.min(0, state.vz); }
  }

  // ============================================================================
  //  procedural animation
  // ============================================================================
  let leanX = 0;
  function animateScarf(time, speedFactor, trailBack = 1) {
    for (const tail of scarfTails) {
      tail.segs.forEach((seg, i) => {
        const wave = Math.sin(time * (4.2 + speedFactor * 4.5) - i * 0.95 + tail.phase);
        const wave2 = Math.sin(time * 3.1 - i * 0.7 + tail.phase * 1.7);
        seg.rotation.x = wave * (0.12 + 0.16 * speedFactor) * (1 - i * 0.06) - (i === 0 ? 0.32 * trailBack + speedFactor * 0.38 : 0.05 * trailBack);
        seg.rotation.y = wave2 * (0.08 + 0.12 * speedFactor);
      });
    }
  }

  function resetPose() {
    glider.visible = false;
    glider.rotation.set(0, 0, 0);
    rig.position.set(0, 0, 0);
    rig.rotation.set(0, 0, 0);
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    armL.rotation.set(0, 0, -0.06);
    armR.rotation.set(0, 0, 0.06);
    legL.rotation.set(0, 0, 0);
    legR.rotation.set(0, 0, 0);
  }

  function animateIdle(dt, time, speedFactor = 0) {
    resetPose();
    body.position.y = Math.sin(time * 1.6) * 0.012;
    rig.rotation.x = 0.04;
    // seated pose (boat): legs forward, hands resting
    legL.rotation.x = -1.35; legR.rotation.x = -1.35;
    legL.rotation.z = 0.08; legR.rotation.z = -0.08;
    armL.rotation.x = -0.55; armR.rotation.x = -0.55;
    armL.rotation.z = -0.18; armR.rotation.z = 0.18;
    head.rotation.x = Math.sin(time * 0.7) * 0.04;
    state.gliding = false; state.swimming = false;
    glider.visible = false;
    animateScarf(time, speedFactor, 0.7);
  }

  function animateWalk(dt, time, speed, wading) {
    resetPose();
    const airborne = !state.grounded;
    const sp = clamp(speed / 9.5, 0, 1.2);
    state.walkPhase += dt * (4.0 + speed * 1.25);
    const ph = state.walkPhase;
    if (airborne) {
      rig.rotation.x += 0.06;
      legL.rotation.x = 0.35 + state.vy * -0.025; legR.rotation.x = -0.25;
      armL.rotation.x = -0.55; armR.rotation.x = -0.35;
      armL.rotation.z = -0.35; armR.rotation.z = 0.35;
      body.position.y = 0;
    } else {
      const amp = Math.min(0.95, 0.18 + sp * 0.88);
      const s = Math.sin(ph), c = Math.cos(ph);
      legL.rotation.x = s * amp;
      legR.rotation.x = -s * amp;
      armL.rotation.x = -s * amp * 0.78;
      armR.rotation.x = s * amp * 0.78;
      armL.rotation.z = -0.07 - sp * 0.06;
      armR.rotation.z = 0.07 + sp * 0.06;
      body.position.y = Math.abs(Math.sin(ph)) * (0.035 + sp * 0.045);
      body.rotation.x = 0.05 + sp * 0.10;
      body.rotation.z = c * 0.025 * sp;
      head.rotation.x = -0.03 - sp * 0.05;
      if (sp < 0.08) {
        // idle breathing
        body.position.y = Math.sin(time * 1.6) * 0.012;
        armL.rotation.x = Math.sin(time * 1.6) * 0.04;
        armR.rotation.x = -Math.sin(time * 1.6) * 0.04;
        head.rotation.y = Math.sin(time * 0.4) * 0.12;
        head.rotation.x = 0;
      }
      if (wading) body.position.y += 0;
    }
    animateScarf(time, sp + (airborne ? 0.35 : 0), 0.8);
  }

  function animateSwim(dt, time, speed) {
    resetPose();
    const sp = clamp(speed / 3.5, 0, 1);
    rig.rotation.x = 0.98; // lean forward, prone-ish
    body.position.y = 0.35;
    const ph = time * (2.6 + sp * 2.0);
    armL.rotation.x = -1.4 + Math.sin(ph) * 1.1;
    armR.rotation.x = -1.4 + Math.sin(ph + Math.PI) * 1.1;
    armL.rotation.z = -0.25; armR.rotation.z = 0.25;
    legL.rotation.x = Math.sin(ph * 1.6) * 0.45;
    legR.rotation.x = Math.sin(ph * 1.6 + Math.PI) * 0.45;
    head.rotation.x = -0.72;
    animateScarf(time, 0.5, 0.3);
  }

  function animateGlide(dt, time, input) {
    resetPose();
    glider.visible = true;
    glider.rotation.x = -0.28 - state.glidePitch * 0.45;
    glider.rotation.z = state.bank * 1.05;
    glider.rotation.y = Math.sin(time * 0.9) * 0.015;
    if (glider.userData.ribbon) {
      glider.userData.ribbon.rotation.z = Math.sin(time * 8.0) * 0.35;
      glider.userData.ribbon.rotation.x = -Math.PI / 2 + 0.25 + Math.sin(time * 5.5) * 0.18;
    }
    // body leans into the flight; legs trail back, arms hold the control bar
    rig.rotation.x = 0.3 + state.glidePitch * 0.45;
    rig.rotation.z = state.bank * 0.55;
    rig.position.y = 0.14;
    body.position.y = Math.sin(time * 2.0) * 0.025;
    body.rotation.x = 0.1;
    const sway = Math.sin(time * 2.2) * 0.06;
    legL.rotation.x = 0.46 + sway + state.glidePitch * 0.25;
    legR.rotation.x = 0.34 - sway + state.glidePitch * 0.25;
    legL.rotation.z = 0.06; legR.rotation.z = -0.06;
    armL.rotation.x = -2.38; armR.rotation.x = -2.38;
    armL.rotation.z = -0.24; armR.rotation.z = 0.24;
    head.rotation.x = -0.25 + state.glidePitch * 0.35;
    head.rotation.y = input.mx * -0.28;
    animateScarf(time, 1.28, 0.12);
  }

  function resetTo(x, z, yaw) {
    teleport(x, z, yaw);
  }

  return {
    root, rig, state, glider, update, teleport, resetTo,
    startGlide, stopGlide,
    setSitting(sitting) {
      state.sitting = sitting;
      if (sitting) { state.gliding = false; state.swimming = false; state.grounded = false; state.vx = state.vz = state.vy = 0; glider.visible = false; }
    },
    getFocus(out = new THREE.Vector3()) {
      out.set(state.x, state.y + (state.swimming ? 0.9 : 1.55), state.z);
      return out;
    },
  };
}

function mergeSimple(geos) {
  // small local merge for non-indexed position+color geometries
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const idx = [];
  let vo = 0;
  for (const g of geos) {
    const gp = g.attributes.position, gc = g.attributes.color, gi = g.index;
    pos.set(gp.array, vo * 3);
    col.set(gc.array, vo * 3);
    for (let i = 0; i < gi.count; i++) idx.push(gi.getX(i) + vo);
    vo += gp.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(idx);
  out.computeVertexNormals();
  return out;
}
