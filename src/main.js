import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { TIME_PRESET_MAP, TIME_PRESETS, TITLE, LAYERS } from './core/config.js';
import { clamp, lerp, smoothstep, makeRng } from './core/noise.js';
import { WORLD, heightAt, lakeDistance } from './world/height.js';
import { walkableHeightAt } from './world/ground.js';
import { POIS, BELLS, poiById } from './world/pois.js';
import { createSky } from './world/sky.js';
import { createTerrain } from './world/terrain.js';
import { createWater } from './world/water.js';
import { createGlacier, GLACIER_VISUAL } from './world/glacier.js';
import { createVegetation } from './world/vegetation.js';
import { buildGiantTree, buildCottage, addSteppingStones } from './world/island.js';
import { buildWindmill, buildRuins, buildCamp } from './world/structures.js';
import { buildPaths, buildPier, buildBoats, buildBells, buildPathDecor } from './world/docks.js';
import { createEffects } from './world/effects.js';
import { createInput } from './game/input.js';
import { createPlayer } from './game/player.js';
import { createAudio } from './game/audio.js';
import { createMap, drawMinimap, drawFullMap, mapToPercent, MAP_BOUNDS_W, MAP_BOUNDS_H } from './game/map.js';
import { drawCompass } from './game/compass.js';

const $ = (s) => document.querySelector(s);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const angleLerp = (a, b, t) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

// ============================================================================
//  Renderer & basic scene
// ============================================================================
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false, alpha: false });
const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
let pixelRatio = Math.min(window.devicePixelRatio || 1, IS_TOUCH ? 1.35 : 1.6);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xaed9ef, 0.00046);
const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.28, 2600);
camera.layers.enable(LAYERS.DETAIL);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.25, 0.72, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ============================================================================
//  Atmosphere (time of day)
// ============================================================================
const COLOR_KEYS = ['sunColor', 'hemiSky', 'hemiGround', 'fillColor', 'skyTop', 'skyHorizon', 'skySun', 'fogColor', 'cloudLit', 'cloudShade', 'waterDeep', 'waterShallow', 'waterTint'];
const SCALAR_KEYS = ['sunIntensity', 'hemiIntensity', 'fillIntensity', 'fogDensity', 'exposure', 'bloom', 'night', 'windowGlow', 'fireflies', 'sunDiscSize'];
const TIME_LABELS = {
  dawn: '薄雾清晨 · 风带着露水',
  day: '晴空午后 · 风从西来',
  dusk: '琥珀黄昏 · 云被染成蜜色',
  night: '星河静夜 · 风铃与萤火',
};
function makeAtmo(p) {
  const o = { ...p };
  for (const k of COLOR_KEYS) o[k] = p[k].clone();
  o.sunDir = p.sunDir.clone();
  return o;
}
function lerpAtmo(out, a, b, t) {
  for (const k of COLOR_KEYS) out[k].copy(a[k]).lerp(b[k], t);
  for (const k of SCALAR_KEYS) out[k] = lerp(a[k], b[k], t);
  out.sunDir.copy(a.sunDir).lerp(b.sunDir, t).normalize();
}
const atmo = { current: makeAtmo(TIME_PRESET_MAP.day), from: null, to: null, t: 1, targetId: 'day' };
let modules = null;

function applyAtmosphere(p) {
  if (modules) modules.forEach((m) => m && m.applyParams && m.applyParams(p));
  scene.fog.color.copy(p.fogColor);
  scene.fog.density = p.fogDensity;
  renderer.toneMappingExposure = p.exposure;
  bloom.strength = p.bloom;
}

function setTime(id, opts = {}) {
  const target = TIME_PRESET_MAP[id];
  if (!target) return;
  atmo.targetId = id;
  if (opts.instant || !modules) {
    for (const k of COLOR_KEYS) atmo.current[k].copy(target[k]);
    for (const k of SCALAR_KEYS) atmo.current[k] = target[k];
    atmo.current.sunDir.copy(target.sunDir);
    atmo.t = 1; atmo.from = null; atmo.to = null;
    applyAtmosphere(atmo.current);
  } else {
    atmo.from = makeAtmo(atmo.current);
    atmo.to = makeAtmo(target);
    atmo.t = 0;
  }
  document.querySelectorAll('#time-switch button').forEach((b) => b.classList.toggle('active', b.dataset.time === id));
  const tl = $('#time-label');
  if (tl) tl.textContent = TIME_LABELS[id] || '';
  if (game.started && !opts.instant && !opts.silent) showToast(target.name, target.en, iconForTime(id));
}
function iconForTime(id) { return id === 'dawn' ? '◔' : id === 'day' ? '☀' : id === 'dusk' ? '◑' : '☾'; }
function updateAtmosphere(dt) {
  if (atmo.t < 1 && atmo.from && atmo.to) {
    atmo.t = Math.min(1, atmo.t + dt / 2.6);
    const k = smoothstep(0, 1, atmo.t);
    lerpAtmo(atmo.current, atmo.from, atmo.to, k);
    applyAtmosphere(atmo.current);
  }
}

// ============================================================================
//  Game state
// ============================================================================
const game = {
  started: false, booted: false,
  timeId: 'day',
  discovered: new Set(),
  currentPoiId: null,
  bellsCollected: 0,
  photoMode: false, mapOpen: false, boatRide: false, veil: false,
  promptAction: null, promptText: '',
  introT: 0, introTipShown: false, introTipHidden: false, moved: 0, age: 0,
  startedMoving: false,
  bannerTimeout: 0, toastCooldown: 0,
};
const cam = {
  yaw: 2.92,
  pitch: 0.235, dist: 9.5, targetDist: 9.5, fov: 56,
  focus: new THREE.Vector3(),
};
const START_HEADING = 2.72;
const plInput = { mx: 0, mz: 0, sprint: false, jump: false, jumpPressed: false, glidePressed: false, boost: false };

let sky, terrain, water, glacier, shared, vegetation, tree, cottage, windmill, ruins, camp, piers, boats, bells, effects, player, map, audio, input;

// ============================================================================
//  Loading
// ============================================================================
function setLoading(pct, text) {
  const fill = $('#loading-fill'), t = $('#loading-text');
  if (fill) fill.style.width = pct + '%';
  if (t && text) t.textContent = text;
}

async function boot() {
  setLoading(8, '正在唤醒沉睡的风…');
  await nextFrame();
  sky = createSky(scene);
  setLoading(18, '正在铺开无边的草原…');
  await nextFrame();
  terrain = createTerrain(scene);
  setLoading(32, '正在注满镜风湖…');
  await nextFrame();
  water = createWater(scene, { width: window.innerWidth, height: window.innerHeight });
  setLoading(42, '正在冻结霜歌冰川…');
  await nextFrame();
  glacier = createGlacier(scene);
  setLoading(50, '正在种下森林与野花…');
  await nextFrame();
  shared = { uTime: { value: 0 } };
  vegetation = createVegetation(scene);
  setLoading(68, '正在建造风车、小屋与渡船…');
  await nextFrame();
  tree = buildGiantTree(scene, shared);
  cottage = buildCottage(scene);
  windmill = buildWindmill(scene);
  ruins = buildRuins(scene);
  camp = buildCamp(scene);
  buildPaths(scene);
  buildPathDecor(scene);
  const pierMain = buildPier(scene, { name: 'mainland-pier', from: [38, 116.3], to: [36.8, 99.5], width: 2.6, yEnd: 1.35, seed: 21 });
  const pierIsland = buildPier(scene, { name: 'island-pier', from: [20, -4.3], to: [20, 10.0], width: 2.2, yEnd: 1.35, seed: 22 });
  piers = [pierMain, pierIsland];
  boats = buildBoats(scene, piers);
  bells = buildBells(scene);
  addSteppingStones(scene, [[20, -4], [15.5, -7.2], [10.2, -11], [6.2, -14.2]], { spacing: 1.4, seed: 31 });
  addSteppingStones(scene, [[6.2, -15.5], [9.2, -20], [12.2, -24.2], [17.2, -27.6], [22, -30.2], [27, -30.5]], { spacing: 1.5, seed: 32 });
  setLoading(82, '正在点亮旅人的灯火…');
  await nextFrame();
  effects = createEffects(scene, { smokeAnchor: cottage.smokeAnchor, firePos: camp.firePos });
  player = createPlayer(scene);
  setLoading(90, '正在绘制旅人舆图…');
  await nextFrame();
  map = createMap();
  audio = createAudio();
  input = createInput(canvas);
  modules = [sky, water, glacier, vegetation, tree, cottage, windmill, ruins, camp, piers[0], piers[1], boats, effects];
  const startAtmo = TIME_PRESET_MAP[atmo.targetId] || TIME_PRESET_MAP.day;
  setTime(startAtmo.id, { instant: true, silent: true });
  setupUI();
  setupMapUI();
  player.teleport(WORLD.START.x, WORLD.START.z, START_HEADING);
  syncJournal(null);
  updateCounters();

  // warm up shaders before revealing the world
  sky.update(0, camera, cam.focus, 0);
  updateCamera(0.016, true);
  await nextFrame();
  setLoading(100, '风已就绪，旅途开始。');
  await nextFrame();
  game.booted = true; game.started = true;
  $('#loading').classList.add('loaded');
  document.body.classList.add('ui-ready');
  if (IS_TOUCH) document.body.classList.add('touch-mode');
  setTimeout(() => showIntroTip(), 1400);
}

// ============================================================================
//  UI helpers
// ============================================================================
function showToast(title, sub = '', icon = '✦') {
  const wrap = $('#toast-wrap');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span class="t-ic">${icon}</span><span>${title}${sub ? `<span class="t-sub">${sub}</span>` : ''}</span>`;
  wrap.appendChild(el);
  while (wrap.children.length > 3) wrap.removeChild(wrap.firstChild);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 420); }, 3400);
}

function showLocationBanner(p) {
  const b = $('#location-banner');
  if (!b) return;
  $('#lb-title').textContent = p.name;
  $('#lb-en').textContent = p.en;
  $('#lb-desc').textContent = p.desc;
  b.classList.add('show');
  document.body.classList.add('banner-on');
  clearTimeout(game.bannerTimeout);
  game.bannerTimeout = setTimeout(() => { b.classList.remove('show'); document.body.classList.remove('banner-on'); }, 4600);
}

function showIntroTip() {
  const tip = $('#intro-tip');
  if (!tip || game.startedMoving || game.photoMode) return;
  tip.classList.add('show');
  game.introTipShown = true;
  setTimeout(() => tip.classList.remove('show'), 11000);
}
function hideIntroTip() {
  const tip = $('#intro-tip');
  if (tip) tip.classList.remove('show');
  game.startedMoving = true;
}

function syncJournal(p) {
  const loc = $('#journal-loc'), desc = $('#journal-desc');
  if (p) { loc.textContent = p.name; desc.textContent = p.desc; }
  else { loc.textContent = '风栖原'; desc.textContent = '风从山冈出发，掠过野花与草浪。往湖心去，古树与红顶小屋正在等你。'; }
  const cur = p ? p : (game.currentPoiId ? poiById(game.currentPoiId) : null);
  const region = $('#minimap-region');
  if (region) region.textContent = cur ? cur.name : '风栖原';
}
function updateCounters() {
  const pc = $('#poi-count'), bc = $('#bell-count');
  if (pc) pc.textContent = `${game.discovered.size} / ${POIS.length}`;
  if (bc) bc.textContent = `${game.bellsCollected} / ${BELLS.length}`;
  updateMapUI();
}

let promptBuilt = '';
function setPrompt(text, key = 'E') {
  const el = $('#prompt');
  if (!el) return;
  if (!text) { el.classList.remove('show'); return; }
  const sig = key + '|' + text;
  if (sig !== promptBuilt) {
    promptBuilt = sig;
    el.innerHTML = `<kbd>${key}</kbd><span>${text}</span>`;
  }
  el.classList.add('show');
}
function setGlideHud() {
  const alt = $('#glide-alt'), sp = $('#glide-speed');
  if (alt) alt.textContent = `高度 ${Math.max(0, Math.round(player.state.y))}m`;
  if (sp) sp.textContent = `风速 ${Math.round(player.state.glideSpeed * 3.6)} km/h`;
}

// ---- travel veil ------------------------------------------------------------
let veilEl = null;
function showVeil(label) {
  if (!veilEl) {
    veilEl = document.createElement('div');
    veilEl.id = 'travel-veil';
    veilEl.innerHTML = '<div class="veil-inner"><span class="veil-wind">〜</span><span class="veil-text"></span></div>';
    document.body.appendChild(veilEl);
  }
  veilEl.querySelector('.veil-text').textContent = label || '乘风前往…';
  requestAnimationFrame(() => veilEl.classList.add('show'));
}
function hideVeil() {
  if (!veilEl) return;
  veilEl.classList.remove('show');
}

// ============================================================================
//  Map overlay
// ============================================================================
let youMarker = null;
const markerEls = new Map();
const rowEls = new Map();

function setupMapUI() {
  const wrap = $('#bigmap-markers');
  const list = $('#map-poi-list');
  POIS.forEach((p) => {
    const pct = mapToPercent(p.x, p.z);
    const b = document.createElement('button');
    b.className = 'bm';
    b.style.left = pct.left + '%';
    b.style.top = pct.top + '%';
    b.dataset.id = p.id;
    b.innerHTML = `<span class="bm-label">${p.name}</span>`;
    b.addEventListener('click', () => { if (game.discovered.has(p.id)) fastTravel(p.id); });
    wrap.appendChild(b);
    markerEls.set(p.id, b);

    const row = document.createElement('button');
    row.className = 'poi-row';
    row.dataset.id = p.id;
    row.innerHTML = `<span class="pr-ic">${poiGlyphChar(p.icon)}</span><span class="pr-name"><b>${p.name}</b><small>${p.en}</small></span><span class="pr-state">尚未发现</span>`;
    row.addEventListener('click', () => { if (game.discovered.has(p.id)) fastTravel(p.id); });
    list.appendChild(row);
    rowEls.set(p.id, row);
  });
  youMarker = document.createElement('div');
  youMarker.className = 'bm you discovered';
  youMarker.innerHTML = '<span class="bm-label">你在这里</span>';
  youMarker.style.pointerEvents = 'none';
  wrap.appendChild(youMarker);
  updateMapUI();
}
function poiGlyphChar(icon) {
  return { grass: '草', mill: '车', wave: '湖', island: '岛', tent: '营', arch: '迹', ice: '川' }[icon] || '·';
}
function updateMapUI() {
  for (const p of POIS) {
    const disc = game.discovered.has(p.id);
    const current = game.currentPoiId === p.id;
    const b = markerEls.get(p.id);
    if (b) {
      b.classList.toggle('discovered', disc);
      b.classList.toggle('undiscovered', !disc);
      b.querySelector('.bm-label').textContent = disc ? p.name : p.name + '（尚未发现）';
    }
    const row = rowEls.get(p.id);
    if (row) {
      row.classList.toggle('discovered', disc);
      row.classList.toggle('current', current);
      row.querySelector('.pr-state').textContent = disc ? (current ? '所在 · 可前往' : '点击前往') : '尚未发现';
    }
  }
  if (game.mapOpen) refreshMapCanvases();
}
function refreshMapCanvases() {
  if (!map) return;
  const t = performance.now() / 1000;
  const stateForMap = player ? player.state : { x: WORLD.START.x, z: WORLD.START.z, heading: cam.yaw };
  const big = $('#bigmap');
  if (big && game.mapOpen) drawFullMap(big, map, stateForMap, POIS, bells.bells, game.discovered, t);
  if (youMarker) {
    const np = mapToPercent(stateForMap.x, stateForMap.z);
    youMarker.style.left = np.left + '%';
    youMarker.style.top = np.top + '%';
  }
}
function openMap() {
  if (game.mapOpen || !game.booted) return;
  game.mapOpen = true;
  document.body.classList.add('map-open');
  $('#map-overlay').classList.remove('hidden');
  refreshMapCanvases();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}
function closeMap() {
  if (!game.mapOpen) return;
  game.mapOpen = false;
  document.body.classList.remove('map-open');
  $('#map-overlay').classList.add('hidden');
}
function toggleMap() { game.mapOpen ? closeMap() : openMap(); }

function togglePhoto(force) {
  game.photoMode = force !== undefined ? force : !game.photoMode;
  document.body.classList.toggle('photo-mode', game.photoMode);
  if (game.photoMode) hideIntroTip();
}

function toggleSound() {
  const on = audio.toggle();
  document.body.classList.toggle('sound-on', on);
  $('#btn-sound').classList.toggle('on', on);
  if (on) showToast('环境声已开启', '风声、湖水与远处的风铃', '♪');
}

// ============================================================================
//  UI bindings
// ============================================================================
function setupUI() {
  document.querySelectorAll('#time-switch button').forEach((btn) => {
    btn.addEventListener('click', () => setTime(btn.dataset.time));
  });
  $('#btn-sound').addEventListener('click', toggleSound);
  $('#btn-photo').addEventListener('click', () => togglePhoto(true));
  $('#btn-fullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
    else document.exitFullscreen && document.exitFullscreen();
  });
  $('#btn-journal').addEventListener('click', openMap);
  $('#minimap-btn').addEventListener('click', openMap);
  $('#map-close').addEventListener('click', closeMap);
  $('#map-overlay').addEventListener('click', (e) => { if (e.target.id === 'map-overlay') closeMap(); });
  const m = $('#bigmap');
  if (m) m.addEventListener('click', (e) => { /* clicks handled by marker buttons */ });

  // ---- touch controls ----
  const joy = $('#joystick'), knob = $('#joystick-knob');
  if (joy && knob) {
    let joyId = null;
    const updateJoy = (e) => {
      const r = joy.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let dx = e.clientX - cx, dy = e.clientY - cy;
      const max = r.width * 0.34;
      const len = Math.hypot(dx, dy);
      if (len > max) { dx = dx / len * max; dy = dy / len * max; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      input.touchMove.x = dx / max; input.touchMove.y = -dy / max;
    };
    joy.addEventListener('pointerdown', (e) => { e.preventDefault(); joyId = e.pointerId; joy.setPointerCapture(e.pointerId); updateJoy(e); });
    joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) updateJoy(e); });
    const endJoy = (e) => { if (e.pointerId === joyId) { joyId = null; knob.style.transform = 'translate(0,0)'; input.touchMove.x = 0; input.touchMove.y = 0; } };
    joy.addEventListener('pointerup', endJoy);
    joy.addEventListener('pointercancel', endJoy);
  }
  const bindHold = (id, code) => {
    const el = $(id); if (!el) return;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); input.virtualDown(code); });
    const up = (e) => { input.virtualUp(code); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up);
  };
  bindHold('#tb-jump', 'VirtualJump');
  const tbGlide = $('#tb-glide');
  if (tbGlide) tbGlide.addEventListener('pointerdown', (e) => { e.preventDefault(); input.virtualTap('VirtualGlide'); });
  const tbRun = $('#tb-run');
  if (tbRun) {
    tbRun.addEventListener('pointerdown', (e) => { e.preventDefault(); input.touchMove.sprint = true; tbRun.classList.add('on'); });
    const off = () => { input.touchMove.sprint = false; tbRun.classList.remove('on'); };
    tbRun.addEventListener('pointerup', off); tbRun.addEventListener('pointercancel', off); tbRun.addEventListener('pointerleave', off);
  }
  window.addEventListener('touchstart', () => { if (!document.body.classList.contains('touch-mode')) { document.body.classList.add('touch-mode'); } }, { passive: true, once: true });
  window.addEventListener('resize', onResize);
}
function onResize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (water) water.resize(window.innerWidth, window.innerHeight);
  if (effects) effects.resize(window.innerWidth, window.innerHeight);
}

// ============================================================================
//  Discovery, collectibles, fast travel, boat
// ============================================================================
function discoverPoi(p, silent = false) {
  if (game.discovered.has(p.id)) return;
  game.discovered.add(p.id);
  game.currentPoiId = p.id;
  syncJournal(p);
  updateCounters();
  if (!silent) {
    showLocationBanner(p);
    if (audio && audio.chime) audio.chime(0.04);
  }
}
function checkDiscoveryAndRegion() {
  const px = player.state.x, pz = player.state.z;
  // discover entering POI radii
  for (const p of POIS) {
    if (game.discovered.has(p.id)) continue;
    if (Math.hypot(px - p.x, pz - p.z) < p.r) discoverPoi(p);
  }
  // nearest known region for the journal
  let best = null, bestD = Infinity;
  for (const p of POIS) {
    const d = Math.hypot(px - p.x, pz - p.z);
    if (game.discovered.has(p.id) && d < p.r * 1.15 && d < bestD) { best = p; bestD = d; }
  }
  if (best && game.currentPoiId !== best.id) {
    game.currentPoiId = best.id;
    syncJournal(best);
    updateMapUI();
  }
}
function checkBells() {
  if (game.boatRide) return;
  const px = player.state.x, pz = player.state.z;
  for (const b of bells.bells) {
    if (b.collected) continue;
    const d = Math.hypot(px - b.def.x, pz - b.def.z);
    const dy = Math.abs((player.state.y + 1.1) - (b.baseY + 0.35));
    if (d < 2.7 && dy < 3.6) {
      bells.collect(b);
      game.bellsCollected++;
      effects.burst.trigger(new THREE.Vector3(b.def.x, b.baseY + 0.4, b.def.z));
      updateCounters();
      const left = BELLS.length - game.bellsCollected;
      showToast('拾得风之铃', `${b.def.name} · ${left > 0 ? '还差 ' + left + ' 枚' : '风之铃已全部集齐！'}`, '铃');
      if (audio && audio.chime) audio.chime(0.05);
    }
  }
}

function startBoatTrip(to) {
  if (game.boatRide || boats.state.travelling) return;
  const ok = boats.startTrip(to, onBoatArrive);
  if (!ok) return;
  game.boatRide = true;
  player.setSitting(true);
  cam.pitch = 0.24;
  hideIntroTip();
  closeMap();
  showToast(to === 'island' ? '启航 · 前往风栖岛' : '启航 · 返回南岸渡口', '船桨划开镜风湖的倒影', '⛵');
}
function onBoatArrive(side) {
  game.boatRide = false;
  player.setSitting(false);
  if (side === 'island') {
    player.teleport(20, 8.1, Math.PI);
    cam.yaw = Math.atan2(4, -42);
  } else {
    player.teleport(37.2, 101.8, 0.06);
    cam.yaw = 0.06;
  }
  cam.pitch = 0.2; cam.targetDist = 9.0;
  snapCamera();
  hideVeil();
  const p = side === 'island' ? poiById('island') : poiById('lake');
  if (p) {
    if (!game.discovered.has(p.id)) discoverPoi(p);
    showToast(side === 'island' ? '靠岸 · 风栖岛' : '靠岸 · 南岸渡口', p.desc, '⚓');
  }
}

let travelTimer = null;
function fastTravel(poiId) {
  const p = poiById(poiId);
  if (!p || !game.discovered.has(poiId) || game.veil || game.boatRide) return;
  closeMap();
  game.veil = true;
  showVeil(`乘风前往 · ${p.name}`);
  clearTimeout(travelTimer);
  travelTimer = setTimeout(() => {
    const yaw = p.spawnYaw ?? 0;
    player.teleport(p.spawn[0], p.spawn[1], yaw);
    cam.yaw = yaw; cam.pitch = 0.2; cam.targetDist = 9.5; cam.dist = 9.5;
    snapCamera();
    game.currentPoiId = p.id;
    syncJournal(p);
    updateMapUI();
    hideVeil();
    setTimeout(() => { game.veil = false; showToast('抵达 · ' + p.name, p.desc, '✦'); }, 420);
  }, 460);
}

// ============================================================================
//  Camera
// ============================================================================
const _focusTarget = new THREE.Vector3();
const _desired = new THREE.Vector3();
const _tmpV = new THREE.Vector3();
function computeCameraDesired(dist, pitch) {
  const horiz = Math.cos(pitch) * dist;
  _desired.set(
    cam.focus.x - Math.sin(cam.yaw) * horiz,
    cam.focus.y + Math.sin(pitch) * dist,
    cam.focus.z - Math.cos(cam.yaw) * horiz
  );
  const floor = Math.max(heightAt(_desired.x, _desired.z) + 0.65, 0.55);
  if (_desired.y < floor) _desired.y = floor;
  return _desired;
}
function updateCamera(dt, snap = false) {
  if (game.freeCam) return;
  const st = player.state;
  const riding = game.boatRide;
  const gliding = st.gliding;
  const baseDist = riding ? 11.5 : gliding ? 13.2 : cam.targetDist;
  cam.dist += (baseDist - cam.dist) * (1 - Math.exp(-dt * 5.0));
  const baseFov = gliding ? 63 : (input && input.sprint && st.speed > 8.2 && st.grounded ? 58 : 56);
  cam.fov += (baseFov - cam.fov) * (1 - Math.exp(-dt * 4.0));
  if (Math.abs(camera.fov - cam.fov) > 0.02) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }

  let dist = cam.dist, pitch = cam.pitch;
  if (game.introT < 1 && game.started) {
    game.introT = Math.min(1, game.introT + dt / 3.4);
    const k = smoothstep(0, 1, game.introT);
    dist = lerp(15.0, cam.dist, k);
    pitch = lerp(0.32, cam.pitch, k);
  }
  const focusY = st.sitting ? 1.0 : gliding ? 2.15 : 1.55;
  _focusTarget.set(st.x, st.y + focusY, st.z);
  cam.focus.lerp(_focusTarget, snap ? 1 : 1 - Math.exp(-dt * 9.0));
  computeCameraDesired(dist, pitch);
  if (snap) camera.position.copy(_desired);
  else camera.position.lerp(_desired, 1 - Math.exp(-dt * 11.0));
  const floor2 = Math.max(heightAt(camera.position.x, camera.position.z) + 0.5, 0.45);
  if (camera.position.y < floor2) camera.position.y = floor2;
  camera.lookAt(cam.focus.x, cam.focus.y + 0.18, cam.focus.z);
}
function snapCamera() {
  player.getFocus(cam.focus);
  updateCamera(0.016, true);
}

// ============================================================================
//  Interaction prompts
// ============================================================================
function updatePrompt() {
  if (game.boatRide || game.mapOpen || game.veil || !game.started) { setPrompt(null); game.promptAction = null; return; }
  const st = player.state;
  let action = null;
  const dBoat = Math.hypot(st.x - boats.boat.position.x, st.z - boats.boat.position.z);
  if (!st.gliding && !st.swimming && dBoat < 8.0 && Math.abs(st.y - 0.9) < 6.0) {
    const to = boats.state.at === 'mainland' ? 'island' : 'mainland';
    action = { type: 'boat', to, label: to === 'island' ? '乘上渡船 · 前往风栖岛' : '乘上渡船 · 返回南岸渡口' };
  } else if (!st.gliding) {
    const df = Math.hypot(st.x - camp.firePos.x, st.z - camp.firePos.z);
    const dtTree = Math.hypot(st.x - 24, st.z + 34);
    if (df < 4.2) action = { type: 'fire', label: '在篝火旁歇一歇' };
    else if (dtTree < 8.5) action = { type: 'tree', label: '在古树下听风' };
  }
  game.promptAction = action;
  setPrompt(action ? action.label : null);
}
const CAMP_LINES = [
  '火苗噼啪作响，茶壶里飘出松针与蜂蜜的香气。',
  '你听见远处湖面传来桨声，像风在轻轻翻书。',
  '旅人把地图摊在膝上，上面的每一条路都通向新的风。',
  '火光把影子拉得很长，故事也慢慢变长。',
];
const TREE_LINES = [
  '千年古树的叶子沙沙作响，像在讲一个很慢很慢的故事。',
  '一片叶子落在你的帽檐上，带着湖水的凉意。',
  '秋千自己晃了一下——风替你说了声「欢迎」。',
  '你听见树冠深处有风铃的声音，那是风留下的记号。',
];
let lineIdx = 0;
function doInteract() {
  const a = game.promptAction;
  if (!a) return;
  if (a.type === 'boat') startBoatTrip(a.to);
  else if (a.type === 'fire') { showToast('篝火旁', CAMP_LINES[lineIdx++ % CAMP_LINES.length], '火'); if (audio && audio.chime) audio.chime(0.03); }
  else if (a.type === 'tree') { showToast('古树低语', TREE_LINES[lineIdx++ % TREE_LINES.length], '叶'); if (audio && audio.chime) audio.chime(0.04); }
}

// ============================================================================
//  Main loop
// ============================================================================
let time = 0;
let last = performance.now();
let frameCount = 0;
let fpsSmooth = 60;
let lastMinimapDraw = 0;

function frame(now) {
  requestAnimationFrame(frame);
  if (!game.booted) { last = now; return; }
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.1, Math.max(0.0005, rawDt));
  time += dt;
  frameCount++;
  fpsSmooth += (1 / Math.max(0.001, rawDt) - fpsSmooth) * 0.05;
  if (input) input.tick && input.tick();
  gameLoop(dt, time);
}

function gameLoop(dt, time) {
  shared.uTime.value = time;

  // ---- global hotkeys ---------------------------------------------------------
  if (input.wasPressed('KeyM')) toggleMap();
  if (input.wasPressed('Escape')) {
    if (game.mapOpen) closeMap();
    else if (game.photoMode) togglePhoto(false);
  }
  if (input.wasPressed('KeyH')) togglePhoto();
  if (input.wasPressed('KeyO')) toggleSound();
  if (input.wasPressed('Digit1')) setTime('dawn');
  if (input.wasPressed('Digit2')) setTime('day');
  if (input.wasPressed('Digit3')) setTime('dusk');
  if (input.wasPressed('Digit4')) setTime('night');

  updateAtmosphere(dt);

  // ---- input & camera look ------------------------------------------------------
  const look = input.consumeLook();
  const wheel = input.consumeWheel();
  const blocked = game.mapOpen || game.veil;
  if (!blocked) {
    const sens = 0.0027;
    cam.yaw -= look.dx * sens;
    cam.pitch = clamp(cam.pitch + look.dy * sens * 0.9, -0.16, 0.98);
    if (Math.abs(wheel) > 0.01) cam.targetDist = clamp(cam.targetDist + wheel * 0.0075, 3.8, 16.0);
  }

  const mv = blocked ? { mx: 0, mz: 0 } : input.moveVector();
  if (!blocked && Math.hypot(mv.mx, mv.mz) > 0.1 && !game.startedMoving) hideIntroTip();

  // ---- gameplay modes -------------------------------------------------------------
  const riding = game.boatRide;
  if (riding) {
    // sit in the rowboat while it glides across the lake
    const seat = boats.boatSeatWorld(_tmpV);
    player.state.x = seat.x;
    player.state.z = seat.z;
    player.state.y = seat.y - 0.72;
    player.state.heading = boats.boat.rotation.y;
    plInput.mx = 0; plInput.mz = 0; plInput.sprint = false; plInput.jump = false; plInput.jumpPressed = false; plInput.glidePressed = false; plInput.boost = false;
    player.update(dt, plInput, cam.yaw, time);
    cam.yaw = angleLerp(cam.yaw, boats.boat.rotation.y, 1 - Math.exp(-dt * 1.4));
    cam.pitch += (0.24 - cam.pitch) * (1 - Math.exp(-dt * 1.6));
  } else if (!blocked) {
    plInput.mx = mv.mx; plInput.mz = mv.mz;
    plInput.sprint = input.sprint;
    plInput.jump = input.jumpHeld;
    plInput.jumpPressed = input.jumpPressed;
    plInput.glidePressed = input.glidePressed && !player.state.swimming;
    plInput.boost = input.sprint;
    const prevX = player.state.x, prevZ = player.state.z;
    player.update(dt, plInput, cam.yaw, time);
    if (!game.startedMoving) game.moved += Math.hypot(player.state.x - prevX, player.state.z - prevZ);
    if (game.moved > 2.2 && !game.startedMoving) hideIntroTip();
    if (input.wasPressed('KeyE')) doInteract();
  } else {
    // keep idle animation ticking under overlays
    plInput.mx = 0; plInput.mz = 0; plInput.jump = false; plInput.jumpPressed = false; plInput.glidePressed = false; plInput.boost = false; plInput.sprint = false;
    player.update(dt, plInput, cam.yaw, time);
  }

  const st = player.state;
  document.body.classList.toggle('gliding', st.gliding && !game.boatRide);

  // ---- discovery & collectibles ---------------------------------------------------
  game.age += dt;
  if (!riding && !blocked && game.age > 0.85) {
    checkDiscoveryAndRegion();
    checkBells();
  }

  // ---- world animation ------------------------------------------------------------
  boats.update(dt, time);
  updateCamera(dt);
  const focus = _tmpV.set(st.x, walkableHeightAt(st.x, st.z), st.z);
  sky.update(dt, camera, focus, time);
  water.update(time);
  glacier.update(time, camera);
  vegetation.update(time, camera);
  tree.update(time);
  cottage.update(dt, time);
  windmill.update(dt, time);
  ruins.update(dt, time);
  camp.update(dt, time);
  piers[0].update(dt, time); piers[1].update(dt, time);
  bells.update(dt, time);
  effects.update(dt, time, camera, { fireflies: atmo.current.fireflies });
  updatePrompt();
  if (st.gliding) setGlideHud();

  // ---- audio ambience ---------------------------------------------------------------
  if (audio.enabled) {
    const ld = lakeDistance(st.x, st.z);
    const waterNear = clamp01(1.25 - ld);
    const fireNear = clamp01(1 - Math.hypot(st.x - camp.firePos.x, st.z - camp.firePos.z) / 9);
    audio.update(dt, {
      wind: (st.gliding ? 0.95 : 0.45) + (st.y > 55 ? 0.15 : 0),
      water: waterNear * 0.9,
      fire: fireNear,
      night: atmo.current.night,
      calm: 0.3,
    });
  }

  // ---- HUD canvases -------------------------------------------------------------------
  if (!game.photoMode) {
    if (frameCount % 2 === 0 && input) drawCompass($('#compass'), { camYaw: cam.yaw, state: st, pois: POIS, bells: bells.bells, discovered: game.discovered, time });
    if (time - lastMinimapDraw > 0.045) {
      lastMinimapDraw = time;
      drawMinimap($('#minimap'), map, st, cam.yaw, POIS, bells.bells, game.discovered, time);
      if (game.mapOpen) refreshMapCanvases();
    }
  }

  // ---- render -------------------------------------------------------------------------
  water.updateReflection(renderer, scene, camera);
  sky.sunLight.shadow.needsUpdate = true;
  composer.render();

  input.endFrame();
}

// ============================================================================
//  Debug / automation API (used by tests & screenshots)
// ============================================================================
window.__windmere = {
  get scene() { return scene; }, get camera() { return camera; }, get renderer() { return renderer; },
  get player() { return player; }, get cam() { return cam; }, get game() { return game; }, get boats() { return boats; },
  get atmo() { return atmo; }, get bells() { return bells; }, get effects() { return effects; },
  get fps() { return fpsSmooth; },
  setTime, fastTravel, discoverPoi, openMap, closeMap, togglePhoto, snapCamera,
  discoverAll() { for (const p of POIS) discoverPoi(p, true); game.discovered.add('meadow'); syncJournal(poiById(game.currentPoiId || 'meadow')); updateCounters(); },
  teleport(x, z, yaw, camYaw = yaw, pitch = 0.2, dist = 9.0) {
    player.teleport(x, z, yaw);
    cam.yaw = camYaw; cam.pitch = pitch; cam.targetDist = dist; cam.dist = dist;
    cam.focus.set(x, player.state.y + 1.55, z);
    game.introT = 1; snapCamera();
  },
  freeCam(px, py, pz, tx, ty, tz) {
    game.freeCam = true; game.photoMode = true; document.body.classList.add('photo-mode');
    camera.position.set(px, py, pz); camera.lookAt(tx, ty, tz);
    if (input) { input.consumeLook(); }
  },
  releaseCam() { game.freeCam = false; togglePhoto(false); },
  setFocus(x, y, z) {
    game.player.state.x = x; game.player.state.z = z; game.player.state.y = walkableHeightAt(x, z);
    snapCamera();
  },
  startBoat(to) { startBoatTrip(to); },
  dismissOverlays() { closeMap(); togglePhoto(false); },
};

// URL parameters for quick sharing / debugging
try {
  const q = new URLSearchParams(location.search);
  if (q.get('time') && TIME_PRESET_MAP[q.get('time')]) atmo.targetId = q.get('time');
} catch (_) {}

requestAnimationFrame(frame);
boot().catch((err) => {
  console.error(err);
  const t = $('#loading-text');
  if (t) t.textContent = '加载遇到了一点风阻：' + (err && err.message ? err.message : err);
});
