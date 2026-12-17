import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from '../core/noise.js';

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // push to far plane
}`;

const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uNight;
uniform float uTime;
uniform float uSunSize;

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
float fbm2(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(13.1, 7.7); a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float y = d.y;

  // vertical gradient: warm horizon -> cerulean zenith
  float up = clamp(y, 0.0, 1.0);
  float t = pow(up, 0.40);
  vec3 col = mix(uHorizon, uTop, t);

  // horizon haze + warm glow toward the sun
  vec3 sunFlat = normalize(vec3(uSunDir.x, max(uSunDir.y, -0.05), uSunDir.z));
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  float sunAmt = pow(sd, 5.0);
  col = mix(col, uHorizon * 1.02, (1.0 - smoothstep(0.0, 0.20, y)) * 0.38);
  col += uSunColor * 0.20 * pow(sd, 9.0) + uSunColor * 0.34 * pow(sd, 70.0);

  // stylised sun / moon disc with soft corona
  float disc = smoothstep(uSunSize, uSunSize + 0.00028, sd);
  float halo = smoothstep(uSunSize - 0.006, uSunSize + 0.001, sd);
  col += uSunColor * (halo * 0.28 + disc * (2.2 - uNight * 1.1));

  // subtle painted cirrus streaks near horizon
  if (y > 0.02) {
    vec2 cp = d.xz / (y + 0.22);
    float streak = fbm2(cp * vec2(1.2, 3.4) + vec2(uTime * 0.0025, 0.0));
    streak = smoothstep(0.54, 0.78, streak) * smoothstep(0.02, 0.18, y) * (1.0 - smoothstep(0.38, 0.72, y));
    vec3 cirrusCol = mix(uHorizon * 1.12, mix(uSunColor, vec3(1.0), 0.45), 0.55);
    col = mix(col, cirrusCol, streak * (0.24 + 0.16 * (1.0 - uNight)) * (1.0 - 0.82 * uNight));
  }

  // stars & moon dust at night
  if (uNight > 0.015) {
    vec3 p = d * 210.0;
    vec3 cell = floor(p);
    vec3 f = fract(p) - 0.5;
    float h = hash13(cell);
    float present = step(0.955, h);
    vec3 off = (vec3(hash13(cell + 3.1), hash13(cell + 7.3), hash13(cell + 13.7)) - 0.5) * 0.55;
    float dist = length(f - off);
    float twinkle = 0.65 + 0.35 * sin(uTime * (1.2 + h * 2.0) + h * 60.0);
    float star = smoothstep(0.11, 0.0, dist) * present * twinkle;
    // second smaller layer
    vec3 p2 = d * 390.0;
    vec3 cell2 = floor(p2);
    float h2 = hash13(cell2 + 17.0);
    float star2 = smoothstep(0.085, 0.0, length(fract(p2) - 0.5)) * step(0.975, h2);
    float starMask = smoothstep(0.02, 0.25, y) * (1.0 - smoothstep(0.88, 0.99, sd));
    col += vec3(0.82, 0.89, 1.0) * (star * 1.7 + star2 * 0.7) * uNight * starMask;
    // milky way band
    vec3 bandN = normalize(vec3(0.55, 0.35, 0.76));
    float band = exp(-pow(dot(d, bandN) * 3.1, 2.0));
    float dust = fbm2(d.xz * 5.0 + d.y * 3.0 + 2.0);
    col += vec3(0.28, 0.38, 0.68) * band * smoothstep(0.35, 0.8, dust) * 0.22 * uNight * smoothstep(0.05, 0.3, y);
  }

  // below the horizon, sink into haze
  col = mix(col, uHorizon * 0.9, smoothstep(0.0, -0.10, y));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const CLOUD_VERT = /* glsl */`
attribute vec3 aCloud; // x: height01, y: bank phase, z: brightness jitter
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vCloud;
uniform float uTime;
void main() {
  vec3 p = position;
  float phase = aCloud.y * 6.2831;
  p.x += sin(uTime * 0.014 + phase) * 26.0 + sin(uTime * 0.006 + phase * 2.0) * 16.0;
  p.z += cos(uTime * 0.011 + phase) * 14.0;
  p.y += sin(uTime * 0.035 + phase) * 1.4;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vCloud = aCloud;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const CLOUD_FRAG = /* glsl */`
precision highp float;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vCloud;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uHaze;
uniform vec3 uCameraPos;
void main() {
  vec3 n = normalize(vNormalW);
  vec3 sunD = normalize(uSunDir);
  float ndl = dot(n, sunD);
  float up = clamp(vCloud.x, 0.0, 1.0);
  float jit = vCloud.z;

  // painterly, stepped cumulus shading: blue-violet base -> cream body -> sunlit crown
  float lightField = up * 0.62 + n.y * 0.22 + ndl * 0.34 + 0.02 + (jit - 0.95) * 0.15;
  float b1 = smoothstep(0.26, 0.40, lightField);
  float b2 = smoothstep(0.46, 0.60, lightField);
  float b3 = smoothstep(0.66, 0.82, lightField);

  vec3 shade = uShade;
  vec3 bodyCol = mix(uShade, uLit, 0.55);
  vec3 col = mix(shade * 0.82, shade, b1);
  col = mix(col, bodyCol, b2);
  col = mix(col, uLit * 1.12, b3);

  // cool violet in the deepest underbelly
  float under = 1.0 - smoothstep(0.0, 0.34, up + n.y * 0.12);
  col = mix(col, uShade * vec3(0.74, 0.80, 1.04), under * 0.55);

  // warm sun kiss on the crown & sunward rims
  float rim = pow(max(ndl, 0.0), 2.2);
  col += uSunColor * rim * (0.05 + 0.10 * up);
  col *= 1.02;

  // slightly flatten contrast near the bottom edge so it blends into the horizon
  float dist = length(vWorld - uCameraPos);
  float haze = smoothstep(520.0, 1450.0, dist);
  col = mix(col, uHaze, haze * 0.5);

  gl_FragColor = vec4(col, 1.0);
}`;

// Cumulus banks: [x, y, z, spanX, spanY, spanZ, seed, basePuffs, midPuffs, towerPuffs]
const CLOUD_BANKS = [
  [218, 148, -292, 186, 132, 96, 11, 6, 5, 4],     // hero cumulus to the right of the glacier
  [-42, 170, -478, 154, 96, 82, 23, 5, 4, 3],      // bank floating above the ice gate
  [-150, 168, -520, 160, 84, 76, 31, 5, 4, 3],     // high crown over the west peaks
  [-395, 150, -245, 165, 86, 80, 41, 5, 4, 3],     // far west sky
  [420, 150, -170, 160, 86, 80, 53, 5, 4, 3],      // far east sky
  [88, 142, -338, 86, 50, 44, 67, 3, 3, 2],        // small cumulus beside the east peak
  [-95, 162, -392, 78, 48, 42, 71, 3, 2, 2],       // little cloud hugging the pass
  [-120, 160, 475, 190, 86, 80, 83, 5, 4, 3],      // southern sky behind the traveller
  [410, 156, 255, 170, 82, 76, 97, 5, 4, 3],
  [-420, 156, 285, 170, 82, 76, 101, 5, 4, 3],
  [650, 260, -380, 200, 92, 90, 113, 5, 4, 3],
  [-690, 236, -300, 185, 86, 86, 127, 5, 4, 3],
  [40, 136, 645, 215, 82, 82, 131, 6, 4, 3],
  [-640, 196, 200, 170, 76, 76, 149, 5, 3, 2],
  [680, 188, 120, 160, 76, 76, 157, 5, 3, 2],
  [-60, 146, -770, 190, 88, 84, 163, 5, 4, 3],
  [270, 118, 40, 150, 76, 74, 173, 5, 3, 2],       // drifting bank above the eastern downs
  [-260, 126, 70, 142, 72, 70, 181, 5, 3, 2],      // drifting bank above the western downs
];

function buildCloudGeometry() {
  const parts = [];
  const baseSphere = new THREE.SphereGeometry(1, 14, 10);
  baseSphere.deleteAttribute('uv');

  for (const bank of CLOUD_BANKS) {
    const [cx, cy, cz, spanX, spanY, spanZ, seed, nBase, nMid, nTop] = bank;
    const brng = makeRng(seed * 7919 + 13);
    const baseY = cy - spanY * 0.04;
    const phase = brng();
    // choose where the tower rises (slightly off-centre makes the silhouette charming)
    const towerX = (brng() - 0.5) * 0.34;
    const bankLobes = [];
    // --- base row -------------------------------------------------------------
    for (let i = 0; i < nBase; i++) {
      const t = nBase === 1 ? 0.5 : i / (nBase - 1);
      const x = (t - 0.5) * spanX * 0.78 + (brng() - 0.5) * spanX * 0.08;
      const rx = spanX * (0.115 + brng() * 0.055);
      const ry = spanY * (0.15 + brng() * 0.06);
      const rz = spanZ * (0.26 + brng() * 0.09);
      bankLobes.push({ x, y: baseY + ry * 0.78, z: (brng() - 0.5) * spanZ * 0.26, rx, ry, rz });
    }
    // --- middle row -----------------------------------------------------------
    for (let i = 0; i < nMid; i++) {
      const t = nMid === 1 ? 0.5 : i / (nMid - 1);
      const spread = 0.62;
      const x = ((t - 0.5) * spread + towerX * 0.55) * spanX + (brng() - 0.5) * spanX * 0.12;
      const rx = spanX * (0.11 + brng() * 0.055);
      const ry = spanY * (0.2 + brng() * 0.07);
      const rz = spanZ * (0.22 + brng() * 0.08);
      bankLobes.push({ x, y: baseY + spanY * (0.22 + brng() * 0.08) + ry * 0.45, z: (brng() - 0.5) * spanZ * 0.34, rx, ry, rz });
    }
    // --- tower puffs ----------------------------------------------------------
    for (let i = 0; i < nTop; i++) {
      const k = nTop <= 1 ? 0 : i / (nTop - 1);
      const x = towerX * spanX + (brng() - 0.5) * spanX * 0.26 * (1 - k * 0.45);
      const rx = spanX * (0.085 + brng() * 0.05) * (1 - k * 0.15);
      const ry = spanY * (0.2 + brng() * 0.07) * (1 - k * 0.12);
      const rz = spanZ * (0.2 + brng() * 0.06) * (1 - k * 0.1);
      bankLobes.push({ x, y: baseY + spanY * (0.4 + k * 0.27) + ry * 0.4, z: (brng() - 0.5) * spanZ * 0.26, rx, ry, rz });
    }
    const bankTop = Math.max(...bankLobes.map((l) => l.y + l.ry));
    for (const l of bankLobes) {
      const geo = baseSphere.clone();
      const pos = geo.attributes.position;
      const ph = brng() * 10;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const lump = 1 + 0.1 * Math.sin(x * 3.2 + ph) * Math.sin(y * 2.7 + ph * 1.7) + 0.08 * Math.sin(z * 4.1 + ph * 0.6);
        x = x * l.rx * lump + l.x;
        y = y * l.ry * lump + l.y;
        z = z * l.rz * lump + l.z;
        // flat, painterly cumulus base
        if (y < baseY + (brng() - 0.5) * 0.02) y = baseY + (y - baseY) * 0.14;
        pos.setXYZ(i, x, y, z);
      }
      geo.computeVertexNormals();
      const n = pos.count;
      const aCloud = new Float32Array(n * 3);
      const jit = 0.88 + brng() * 0.2;
      for (let i = 0; i < n; i++) {
        const yy = pos.getY(i);
        aCloud[i * 3] = Math.min(1, Math.max(0, (yy - baseY) / Math.max(1, bankTop - baseY)));
        aCloud[i * 3 + 1] = phase;
        aCloud[i * 3 + 2] = jit;
      }
      geo.setAttribute('aCloud', new THREE.BufferAttribute(aCloud, 3));
      geo.translate(cx, cy, cz);
      parts.push(geo);
    }
  }
  return mergeGeometries(parts, false);
}

export function createSky(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // --- sky dome ------------------------------------------------------------
  const skyUniforms = {
    uTop: { value: new THREE.Color(0x236dcc) },
    uHorizon: { value: new THREE.Color(0xa8d8f2) },
    uSunColor: { value: new THREE.Color(0xfff5da) },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.6, 0.2).normalize() },
    uFogColor: { value: new THREE.Color(0xc5e1ef) },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uSunSize: { value: 0.99968 },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1700, 48, 28), skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -100;
  skyMesh.matrixAutoUpdate = true;
  group.add(skyMesh);

  // --- cumulus clouds ------------------------------------------------------
  const cloudGeo = buildCloudGeometry();
  const cloudUniforms = {
    uLit: { value: new THREE.Color(0xffffff) },
    uShade: { value: new THREE.Color(0x9db6dc) },
    uSunColor: { value: new THREE.Color(0xfff5da) },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.6, 0.2).normalize() },
    uHaze: { value: new THREE.Color(0xc5e1ef) },
    uCameraPos: { value: new THREE.Vector3() },
    uTime: { value: 0 },
  };
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudUniforms,
    vertexShader: CLOUD_VERT,
    fragmentShader: CLOUD_FRAG,
    fog: false,
  });
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.frustumCulled = false;
  cloudMesh.layers.set(0);
  group.add(cloudMesh);

  // --- lights --------------------------------------------------------------
  const sunLight = new THREE.DirectionalLight(0xfff1d6, 3.0);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 520;
  sunLight.shadow.camera.left = -95;
  sunLight.shadow.camera.right = 95;
  sunLight.shadow.camera.top = 95;
  sunLight.shadow.camera.bottom = -95;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.55;
  sunLight.shadow.radius = 3.2;
  sunLight.shadow.autoUpdate = false;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0xbfe3ff, 0x708a52, 0.95);
  scene.add(hemiLight);

  const fillLight = new THREE.DirectionalLight(0x9fd1ff, 0.35);
  scene.add(fillLight);
  scene.add(fillLight.target);

  const _focus = new THREE.Vector3();
  const _sunDir = new THREE.Vector3(-0.6, 0.6, 0.2).normalize();

  function applyParams(p) {
    skyUniforms.uTop.value.copy(p.skyTop);
    skyUniforms.uHorizon.value.copy(p.skyHorizon);
    skyUniforms.uSunColor.value.copy(p.skySun);
    skyUniforms.uSunDir.value.copy(p.sunDir);
    skyUniforms.uFogColor.value.copy(p.fogColor);
    skyUniforms.uNight.value = p.night;
    skyUniforms.uSunSize.value = p.sunDiscSize;

    cloudUniforms.uLit.value.copy(p.cloudLit);
    cloudUniforms.uShade.value.copy(p.cloudShade);
    cloudUniforms.uSunColor.value.copy(p.sunColor);
    cloudUniforms.uSunDir.value.copy(p.sunDir);
    cloudUniforms.uHaze.value.copy(p.fogColor);

    _sunDir.copy(p.sunDir);
    sunLight.color.copy(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    hemiLight.color.copy(p.hemiSky);
    hemiLight.groundColor.copy(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;
    fillLight.color.copy(p.fillColor);
    fillLight.intensity = p.fillIntensity;
    // fill light roughly opposite the sun, high up
    fillLight.position.set(-_sunDir.x * 100 + 60, 80, -_sunDir.z * 100 - 40);
  }

  function update(dt, camera, focus, time) {
    skyUniforms.uTime.value = time;
    cloudUniforms.uTime.value = time;
    cloudUniforms.uCameraPos.value.copy(camera.position);
    // sky is centred on camera, slightly below so horizon sits nicely
    skyMesh.position.copy(camera.position);
    // shadow frustum follows the player / focus point
    _focus.copy(focus);
    _focus.x = Math.round(_focus.x / 4) * 4;
    _focus.z = Math.round(_focus.z / 4) * 4;
    sunLight.target.position.copy(_focus);
    sunLight.position.copy(_focus).addScaledVector(_sunDir, 280);
    sunLight.target.updateMatrixWorld();
    fillLight.target.position.copy(_focus);
    fillLight.target.updateMatrixWorld();
  }

  return {
    group, skyMesh, cloudMesh, sunLight, hemiLight, fillLight,
    skyUniforms, cloudUniforms, applyParams, update,
  };
}
