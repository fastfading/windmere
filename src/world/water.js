import * as THREE from 'three';
import { HEIGHT_MAP_INFO, buildHeightTexture } from './terrain.js';
import { LAYERS } from '../core/config.js';

const WATER_VERT = /* glsl */`
uniform mat4 uTextureMatrix;
varying vec4 vReflCoord;
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vReflCoord = uTextureMatrix * wp;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const WATER_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tReflection;
uniform sampler2D tHeight;
uniform vec4 uHeightRect;   // minX, minZ, 1/width, 1/depth
uniform vec2 uHeightDecode; // minH, range
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uTint;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uNight;
uniform float uDistort;
uniform float uReflectivity;
varying vec4 vReflCoord;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1,0)), f.x), mix(hash21(i + vec2(0,1)), hash21(i + vec2(1,1)), f.x), f.y);
}

vec2 waveGrad(vec2 p, float t) {
  vec2 g = vec2(0.0);
  vec2 d; float k; float ph;
  d = normalize(vec2(0.86, 0.42)); k = 6.2831 / 27.0; ph = dot(p, d) * k + t * 1.15;
  g += d * 0.090 * cos(ph);
  d = normalize(vec2(0.55, -0.72)); k = 6.2831 / 14.5; ph = dot(p, d) * k + t * 1.55 + 1.7;
  g += d * 0.070 * cos(ph);
  d = normalize(vec2(0.96, 0.1)); k = 6.2831 / 7.2; ph = dot(p, d) * k + t * 2.1 + 0.6;
  g += d * 0.044 * cos(ph);
  d = normalize(vec2(-0.35, 0.9)); k = 6.2831 / 4.3; ph = dot(p, d) * k + t * 2.65 + 2.9;
  g += d * 0.036 * cos(ph);
  d = normalize(vec2(0.58, 0.78)); k = 6.2831 / 2.15; ph = dot(p, d) * k + t * 3.4 + 4.1;
  g += d * 0.028 * cos(ph);
  d = normalize(vec2(0.68, -0.5)); k = 6.2831 / 1.25; ph = dot(p, d) * k + t * 4.2 + 1.1;
  g += d * 0.019 * cos(ph);
  return g;
}

void main() {
  vec2 p = vWorldPos.xz;
  float t = uTime;

  // sample depth from the terrain heightmap
  vec2 huv = (p - uHeightRect.xy) * uHeightRect.zw;
  float hTerr = texture2D(tHeight, huv).r * uHeightDecode.y + uHeightDecode.x;
  float depth = max(0.0, -hTerr);

  // organic domain warp
  vec2 wp = p + vec2(sin(p.y * 0.065 + t * 0.18), cos(p.x * 0.058 - t * 0.15)) * 2.6
              + vec2(vnoise(p * 0.045 + t * 0.03), vnoise(p * 0.045 - 4.3 - t * 0.025)) * 5.0;
  float calm = smoothstep(0.0, 2.2, depth);
  vec2 grad = waveGrad(wp, t) * mix(0.35, 1.0, calm);
  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));

  vec3 V = normalize(uCameraPos - vWorldPos);
  float dist = length(uCameraPos - vWorldPos);
  float ndv = max(dot(N, V), 0.0);

  // --- body colour: turquoise shallows fading into deep glacier blue --------
  float shallow = exp(-depth * 0.33);
  float bodyMix = clamp(shallow * 0.80 + 0.04, 0.0, 1.0);
  vec3 body = mix(uDeep, uShallow, bodyMix);
  // sunlit variation & painted currents
  float current = vnoise(wp * 0.04 + vec2(t * 0.012, 0.0)) * 0.65 + vnoise(wp * 0.11 - vec2(0.0, t * 0.02)) * 0.35;
  body *= 0.84 + 0.30 * current + 0.20 * clamp(uSunDir.y, 0.0, 1.0);
  // gentle light scattering near shores
  body += uShallow * 0.09 * smoothstep(0.45, 1.0, bodyMix);

  // --- planar reflection ----------------------------------------------------
  vec2 reflUv = vReflCoord.xy / max(vReflCoord.w, 0.0001);
  vec2 distort = N.xz;
  // slightly calmer near the camera, livelier far away
  distort *= uDistort * mix(0.55, 1.35, smoothstep(4.0, 95.0, dist));
  reflUv += vec2(distort.x * 0.65, distort.y) * (0.65 + 0.35 * vnoise(wp * 0.35 + t * 0.6));
  reflUv = clamp(reflUv, vec2(0.002), vec2(0.998));
  vec3 reflCol = texture2D(tReflection, reflUv).rgb;
  // soften with a second tap
  vec3 reflCol2 = texture2D(tReflection, clamp(reflUv + vec2(distort.x, -distort.y) * 0.22, vec2(0.002), vec2(0.998))).rgb;
  reflCol = mix(reflCol, reflCol2, 0.35);
  reflCol *= mix(vec3(1.0), uTint, 0.24);

  // grazing-angle Fresnel
  float fres = pow(1.0 - ndv, 4.2);
  fres = mix(0.075, 0.94, fres) * uReflectivity;
  // a little extra mirror sheen far away
  fres = clamp(fres + smoothstep(120.0, 420.0, dist) * 0.10, 0.0, 0.97);

  vec3 col = mix(body, reflCol, fres);

  // --- sun glints -----------------------------------------------------------
  vec3 H = normalize(V + normalize(uSunDir));
  float nh = max(dot(N, H), 0.0);
  float glint = pow(nh, 240.0) * 2.2 + pow(nh, 44.0) * 0.16;
  col += uSunColor * glint * (1.0 - 0.55 * uNight);
  // tiny painted sparkles
  float sparkleField = vnoise(wp * 2.3 + vec2(t * 0.7, -t * 0.45)) * vnoise(wp * 3.7 - vec2(t * 0.5, t * 0.8));
  float sparkle = smoothstep(0.62, 0.82, sparkleField) * smoothstep(0.15, 0.6, ndv);
  col += uSunColor * sparkle * 0.10 * (1.0 - 0.6 * uNight);

  // --- shore foam & lapping lines --------------------------------------------
  float n1 = vnoise(p * 0.21 + vec2(t * 0.16, -t * 0.11));
  float n2 = vnoise(p * 0.62 - vec2(t * 0.11, t * 0.07));
  float n3 = vnoise(p * 1.55 + vec2(t * 0.35, t * 0.22));
  float pattern = n1 * 0.55 + n2 * 0.45;
  float lapArg = depth * 9.5 - t * 1.55 + pattern * 5.2 + sin(p.x * 0.17 + p.y * 0.13 + t * 0.3) * 1.3;
  float lap = smoothstep(0.42, 0.98, sin(lapArg));
  float lapMask = smoothstep(1.15, 0.16, depth) * smoothstep(0.02, 0.26, depth + 0.06);
  float foamLine = lap * lapMask * (0.35 + 0.65 * n2);
  float edgeBand = smoothstep(0.34, 0.015, depth + pattern * 0.26 - 0.07);
  float foam = clamp(edgeBand * (0.45 + 0.55 * n2) * 0.8 + foamLine * 0.5, 0.0, 1.0);
  foam *= 0.5 + 0.5 * n3;
  // broken-up painterly foam
  foam = smoothstep(0.26, 0.95, foam + n2 * 0.12 - 0.05);
  col = mix(col, uFoam, foam * 0.72);

  // --- atmospheric fog --------------------------------------------------------
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, fogF);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createWater(scene, opts = {}) {
  const heightTex = buildHeightTexture();
  const info = HEIGHT_MAP_INFO;
  const width = 430, depth = 380;
  const centerX = 0, centerZ = -15;
  const geo = new THREE.PlaneGeometry(width, depth, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const rt = new THREE.WebGLRenderTarget(1024, 576, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    samples: 0,
  });
  rt.texture.colorSpace = THREE.NoColorSpace;

  const uniforms = {
    tReflection: { value: rt.texture },
    tHeight: { value: heightTex },
    uHeightRect: { value: new THREE.Vector4(info.minX, info.minZ, 1 / (info.maxX - info.minX), 1 / (info.maxZ - info.minZ)) },
    uHeightDecode: { value: new THREE.Vector2(info.minH, info.range) },
    uCameraPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.6, 0.2).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1d6) },
    uDeep: { value: new THREE.Color(0x145c7e) },
    uShallow: { value: new THREE.Color(0x55c1c2) },
    uFoam: { value: new THREE.Color(0xf7fbff) },
    uTint: { value: new THREE.Color(0xffffff) },
    uFogColor: { value: new THREE.Color(0xc5e1ef) },
    uFogDensity: { value: 0.00066 },
    uTime: { value: 0 },
    uNight: { value: 0 },
    uDistort: { value: 0.085 },
    uReflectivity: { value: 1.0 },
    uTextureMatrix: { value: new THREE.Matrix4() },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    fog: false,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(centerX, 0, centerZ);
  mesh.name = 'water';
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  scene.add(mesh);

  // --- planar reflection internals -------------------------------------------
  const reflCam = new THREE.PerspectiveCamera();
  reflCam.layers.set(LAYERS.MAIN);
  const textureMatrix = uniforms.uTextureMatrix.value;
  const clipBias = 0.003;

  const _camPos = new THREE.Vector3();
  const _target = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _bias = new THREE.Matrix4().set(
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.5, 0.0, 0.5,
    0.0, 0.0, 0.5, 0.5,
    0.0, 0.0, 0.0, 1.0
  );
  const _plane = new THREE.Plane();
  const _clip = new THREE.Vector4();
  const _q = new THREE.Vector4();
  const _rot = new THREE.Matrix4();

  function resize(w, h) {
    const rw = Math.max(256, Math.min(1280, Math.round(w * 0.55)));
    const rh = Math.max(144, Math.min(720, Math.round(h * 0.55)));
    if (rt.width !== rw || rt.height !== rh) rt.setSize(rw, rh);
  }

  function updateReflection(renderer, scene, camera) {
    camera.getWorldPosition(_camPos);
    if (_camPos.y < 0.15) return;

    _rot.extractRotation(camera.matrixWorld);
    _target.set(0, 0, -1).applyMatrix4(_rot).add(_camPos);
    _target.y = -_target.y;
    _up.set(0, 1, 0).applyMatrix4(_rot);
    _up.y = -_up.y;

    reflCam.position.set(_camPos.x, -_camPos.y, _camPos.z);
    reflCam.up.copy(_up);
    reflCam.lookAt(_target);
    reflCam.near = camera.near;
    reflCam.far = camera.far;
    reflCam.updateMatrixWorld();
    reflCam.projectionMatrix.copy(camera.projectionMatrix);

    // texture matrix: NDC -> [0,1] uv, mapping world positions into reflection texture
    textureMatrix.copy(_bias);
    textureMatrix.multiply(reflCam.projectionMatrix);
    textureMatrix.multiply(reflCam.matrixWorldInverse);

    // oblique near plane clipping (keeps the lake bed out of the reflection)
    _plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0));
    _plane.applyMatrix4(reflCam.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = reflCam.projectionMatrix;
    _q.x = (Math.sign(_clip.x) + pm.elements[8]) / pm.elements[0];
    _q.y = (Math.sign(_clip.y) + pm.elements[9]) / pm.elements[5];
    _q.z = -1.0;
    _q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    _clip.multiplyScalar(2.0 / _clip.dot(_q));
    pm.elements[2] = _clip.x;
    pm.elements[6] = _clip.y;
    pm.elements[10] = _clip.z + 1.0 - clipBias;
    pm.elements[14] = _clip.w;

    // update camera position based shader widths
    uniforms.uCameraPos.value.copy(_camPos);

    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    mesh.visible = false;
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, reflCam);
    renderer.setRenderTarget(prevTarget);
    mesh.visible = true;
  }

  function applyParams(p) {
    uniforms.uSunDir.value.copy(p.sunDir);
    uniforms.uSunColor.value.copy(p.sunColor);
    uniforms.uDeep.value.copy(p.waterDeep);
    uniforms.uShallow.value.copy(p.waterShallow);
    uniforms.uTint.value.copy(p.waterTint);
    uniforms.uFogColor.value.copy(p.fogColor);
    uniforms.uFogDensity.value = p.fogDensity;
    uniforms.uNight.value = p.night;
    uniforms.uFoam.value.setRGB(p.night > 0.6 ? 0.72 : 0.97, p.night > 0.6 ? 0.82 : 0.985, p.night > 0.6 ? 0.98 : 1.0);
    material.uniforms.uFoam.value.lerp(p.cloudLit, 0.25);
  }

  function update(time) {
    uniforms.uTime.value = time;
  }

  resize(opts.width || 1280, opts.height || 720);

  return { mesh, material, uniforms, rt, reflCam, updateReflection, applyParams, update, resize, heightTex };
}
