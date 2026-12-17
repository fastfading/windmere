import { heightAt } from './height.js';

export const MAP_BOUNDS = { minX: -238, maxX: 238, minZ: -236, maxZ: 204, width: 476, depth: 440 };

export const POIS = [
  {
    id: 'meadow', name: '风吟草原', en: 'WHISPERING MEADOWS', icon: 'grass',
    x: -48, z: 120, r: 34, spawn: [-60, 132], spawnYaw: 0.42,
    desc: '风从山岗出发，掠过齐腰的野花与草浪。',
  },
  {
    id: 'windmill', name: '回声风车', en: 'ECHO WINDMILL', icon: 'mill',
    x: -142, z: 48, r: 27, spawn: [-122, 58], spawnYaw: -0.35,
    desc: '风车缓缓转动，把麦浪与云影磨成时光。',
  },
  {
    id: 'lake', name: '镜风湖', en: 'MIRRORWIND LAKE', icon: 'wave',
    x: 36, z: 98, r: 26, spawn: [39, 120], spawnYaw: 0.1,
    desc: '湖面把天空与群山轻轻折成两半。',
  },
  {
    id: 'island', name: '风栖岛', en: 'WINDREST ISLE', icon: 'island',
    x: 16, z: -25, r: 34, spawn: [20, -4], spawnYaw: 0.95,
    desc: '千年古树守望着镜风湖，红顶小屋的烟囱里飘着松木香。',
  },
  {
    id: 'camp', name: '旅人营地', en: 'WAYFARER’S CAMP', icon: 'tent',
    x: 52, z: 122, r: 18, spawn: [44, 126], spawnYaw: 0.5,
    desc: '篝火噼啪作响，远行的故事在茶香里慢慢展开。',
  },
  {
    id: 'ruins', name: '星坠遗迹', en: 'STARFALL RUINS', icon: 'arch',
    x: 156, z: 18, r: 25, spawn: [143, 27], spawnYaw: -1.1,
    desc: '古老的石拱门伫立在山丘上，风铃仍在替星辰歌唱。',
  },
  {
    id: 'glacier', name: '霜歌冰川', en: 'FROSTSONG GLACIER', icon: 'ice',
    x: -2, z: -128, r: 96, spawn: [91, -111], spawnYaw: -1.7,
    desc: '蓝色冰舌从雪峰间探入湖湾，冰语之扉下瀑布长鸣。',
  },
];

export const BELLS = [
  { id: 'lookout', name: '山丘上的风铃', hint: '旅人出发的山丘', x: -61, z: 136.5 },
  { id: 'windmill', name: '麦田边的风铃', hint: '回声风车脚下', x: -135.5, z: 58 },
  { id: 'oldtree', name: '古树下的风铃', hint: '风栖岛古树的秋千旁', x: 28.5, z: -30.5 },
  { id: 'cottage', name: '窗前的风铃', hint: '红顶小屋的门廊前', x: 8.8, z: -14.8 },
  { id: 'camp', name: '篝火旁的风铃', hint: '旅人营地的篝火边', x: 56, z: 126 },
  { id: 'ruins', name: '遗迹中的风铃', hint: '星坠遗迹的石拱下', x: 156, z: 23 },
  { id: 'glacier', name: '冰川前的风铃', hint: '霜歌冰川东侧的山台', x: 91, z: -109 },
  { id: 'islet', name: '孤岛上的风铃', hint: '湖心小岛上，只有风与飞鸟知道', x: 62, z: -82 },
].map((b) => ({ ...b, y: heightAt(b.x, b.z) }));

/** Fixed spots that scattering should keep clear of. */
export const CLEARINGS = [
  { x: -64, z: 143, r: 24 },
  { x: -142, z: 48, r: 21 },
  { x: 156, z: 18, r: 20 },
  { x: 52, z: 122, r: 18 },
  { x: 38, z: 115, r: 11 },
  { x: 24, z: -34, r: 14 },
  { x: 4, z: -19, r: 12 },
  { x: 20, z: -3, r: 8 },
  { x: 91, z: -110, r: 16 },
  { x: -136, z: 57, r: 5 },
  { x: 62, z: -82, r: 5 },
  { x: -60, z: 26, r: 5 },
  { x: -44, z: -96, r: 5 },
];

export function poiById(id) {
  return POIS.find((p) => p.id === id);
}

/** Footpaths (polylines of [x, z]); shared by path ribbons, scatter exclusion & minimap. */
export const PATH_ROUTES = {
  startDock: [[-62, 138], [-54, 131], [-42, 125], [-25, 123], [-6, 126], [16, 126], [31, 122], [38, 118], [38, 115]],
  dockCamp: [[38, 118], [44, 121], [50, 125]],
  shore: [[38, 118], [22, 126], [2, 130], [-20, 130], [-40, 132], [-55, 134], [-62, 139]],
  startWindmill: [[-62, 138], [-78, 133], [-96, 124], [-114, 112], [-128, 96], [-140, 78], [-144, 63], [-140, 58], [-136, 56]],
  meadowLoop: [[-62, 138], [-51, 152], [-28, 164], [0, 176], [28, 172], [50, 160], [62, 144], [60, 132], [52, 126]],
  eastTrail: [[40, 118], [54, 129], [72, 129], [90, 119], [104, 104], [116, 88], [124, 68], [134, 52], [142, 34], [148, 15], [147, -6], [141, -26], [139, -44], [134, -62], [127, -82], [116, -98], [102, -107], [92, -110]],
  ruinsSpur: [[134, 52], [142, 38], [150, 29], [155, 23]],
  islandDock: [[20, -4.5], [16, -7], [10, -11], [6.5, -13.5]],
  islandTree: [[6.5, -15], [9, -20], [12, -24], [17, -27.5], [22, -30], [27, -30.5]],
};

const _pathSamples = [];
for (const pts of Object.values(PATH_ROUTES)) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 1.5));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      _pathSamples.push([x1 + (x2 - x1) * t, z1 + (z2 - z1) * t]);
    }
  }
}

export function distToPath(x, z) {
  let best = Infinity;
  for (let i = 0; i < _pathSamples.length; i++) {
    const dx = x - _pathSamples[i][0], dz = z - _pathSamples[i][1];
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
export function isNearPath(x, z, margin = 2.0) {
  return distToPath(x, z) < margin;
}
