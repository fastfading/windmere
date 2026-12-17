import * as THREE from 'three';

export const TITLE = {
  zh: '风栖原',
  en: 'WINDMERE',
  tagline: '风与旅途的开放世界',
};

export const LAYERS = {
  MAIN: 0,
  DETAIL: 1, // grass, flowers, particles: visible to the main camera only
};

/** Convert azimuth (deg, 0 = north / -Z, +90 = east / +X) & elevation to a unit vector toward the sun. */
export function dirFromAzEl(azDeg, elDeg) {
  const az = THREE.MathUtils.degToRad(azDeg);
  const el = THREE.MathUtils.degToRad(elDeg);
  const ce = Math.cos(el);
  return new THREE.Vector3(Math.sin(az) * ce, Math.sin(el), -Math.cos(az) * ce).normalize();
}

const RAW_PRESETS = [
  {
    id: 'dawn', label: '晨', name: '薄雾清晨', en: 'MISTY DAWN',
    sun: { az: 62, el: 13 }, sunColor: 0xffd0a0, sunIntensity: 2.5,
    hemiSky: 0xb9d0ff, hemiGround: 0x8b8b72, hemiIntensity: 0.82,
    fillColor: 0xffb88a, fillIntensity: 0.35,
    skyTop: 0x4d82cf, skyHorizon: 0xffd2b3, skySun: 0xffe6c2,
    fogColor: 0xe9d5c6, fogDensity: 0.00098,
    cloudLit: 0xfff0dc, cloudShade: 0x8f8fc2,
    waterDeep: 0x1b5b82, waterShallow: 0x66c4c9, waterTint: 0xffe7d6,
    exposure: 1.0, bloom: 0.36, night: 0.0, windowGlow: 0.38, fireflies: 0.0,
    sunDiscSize: 0.99955,
  },
  {
    id: 'day', label: '昼', name: '晴空午后', en: 'CLEAR AFTERNOON',
    sun: { az: -102, el: 41 }, sunColor: 0xfff1d6, sunIntensity: 3.0,
    hemiSky: 0xbfe3ff, hemiGround: 0x708a52, hemiIntensity: 0.95,
    fillColor: 0x9fd1ff, fillIntensity: 0.35,
    skyTop: 0x1659c2, skyHorizon: 0x7cc4ef, skySun: 0xfff5da,
    fogColor: 0xa6d4ee, fogDensity: 0.00044,
    cloudLit: 0xfffdf8, cloudShade: 0x8aa6d8,
    waterDeep: 0x0f587b, waterShallow: 0x3ebcc4, waterTint: 0xffffff,
    exposure: 1.0, bloom: 0.25, night: 0.0, windowGlow: 0.06, fireflies: 0.0,
    sunDiscSize: 0.99968,
  },
  {
    id: 'dusk', label: '暮', name: '琥珀黄昏', en: 'AMBER DUSK',
    sun: { az: -54, el: 8 }, sunColor: 0xffa166, sunIntensity: 2.7,
    hemiSky: 0x9fa2e6, hemiGround: 0x725c55, hemiIntensity: 0.72,
    fillColor: 0xff9d7a, fillIntensity: 0.4,
    skyTop: 0x3b4fa3, skyHorizon: 0xffb17a, skySun: 0xffd8a4,
    fogColor: 0xe4a98d, fogDensity: 0.00092,
    cloudLit: 0xffd0a6, cloudShade: 0x76659f,
    waterDeep: 0x2b4678, waterShallow: 0xce9799, waterTint: 0xffd4b0,
    exposure: 1.0, bloom: 0.46, night: 0.18, windowGlow: 0.95, fireflies: 0.35,
    sunDiscSize: 0.99945,
  },
  {
    id: 'night', label: '夜', name: '星河静夜', en: 'STARLIT NIGHT',
    sun: { az: 20, el: 40 }, sunColor: 0xb6cafb, sunIntensity: 1.7,
    hemiSky: 0x6f8dd6, hemiGround: 0x35466b, hemiIntensity: 0.98,
    fillColor: 0x8ba8ff, fillIntensity: 0.3,
    skyTop: 0x061231, skyHorizon: 0x213d76, skySun: 0xe4edff,
    fogColor: 0x1d3360, fogDensity: 0.00062,
    cloudLit: 0xc4d5f6, cloudShade: 0x435589,
    waterDeep: 0x102a4a, waterShallow: 0x2f7592, waterTint: 0xc6dcff,
    exposure: 1.05, bloom: 0.52, night: 1.0, windowGlow: 1.0, fireflies: 1.0,
    sunDiscSize: 0.99955,
  },
];

export const TIME_PRESETS = RAW_PRESETS.map((p) => {
  const out = { ...p, sunDir: dirFromAzEl(p.sun.az, p.sun.el) };
  for (const k of ['sunColor','hemiSky','hemiGround','fillColor','skyTop','skyHorizon','skySun','fogColor','cloudLit','cloudShade','waterDeep','waterShallow','waterTint']) {
    out[k] = new THREE.Color(p[k]);
  }
  return out;
});

export const TIME_PRESET_MAP = Object.fromEntries(TIME_PRESETS.map((p) => [p.id, p]));

export const PALETTE = {
  paper: '#f6efdf',
  ink: '#1f3a32',
  gold: '#e2ad58',
  teal: '#3f8f9b',
  terracotta: '#c86b4a',
};
