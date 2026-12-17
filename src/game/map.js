import { fbm, smoothstep, clamp, lerp, makeRng } from '../core/noise.js';
import { heightAt, lakeDistance, glacierCenterX, glacierHalfWidth, glacierT, WORLD } from '../world/height.js';
import { MAP_BOUNDS, PATH_ROUTES } from '../world/pois.js';

const MAP_BOUNDS_W = MAP_BOUNDS.maxX - MAP_BOUNDS.minX;
const MAP_BOUNDS_H = MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ;

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Paint a stylised top-down map of the whole world once. */
export function createMap() {
  const W = 880, H = Math.round(W * MAP_BOUNDS_H / MAP_BOUNDS_W);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const d = img.data;

  // --- sample the terrain once, then colour & hill-shade from the grid --------
  const hs = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    const z = lerp(MAP_BOUNDS.minZ, MAP_BOUNDS.maxZ, (j + 0.5) / H);
    for (let i = 0; i < W; i++) {
      const x = lerp(MAP_BOUNDS.minX, MAP_BOUNDS.maxX, (i + 0.5) / W);
      hs[j * W + i] = heightAt(x, z);
    }
  }

  const cDeep = [26, 92, 134], cMid = [46, 142, 174], cShallow = [118, 200, 202];
  const cGrassA = [96, 154, 82], cGrassB = [130, 181, 97], cGrassC = [70, 127, 76];
  const cDry = [167, 190, 116], cSand = [230, 214, 166], cRock = [148, 148, 152], cSnow = [242, 247, 250];
  const cIceA = [142, 208, 230], cIceB = [196, 235, 245], cAlpine = [98, 136, 108];

  for (let j = 0; j < H; j++) {
    const z = lerp(MAP_BOUNDS.minZ, MAP_BOUNDS.maxZ, (j + 0.5) / H);
    for (let i = 0; i < W; i++) {
      const x = lerp(MAP_BOUNDS.minX, MAP_BOUNDS.maxX, (i + 0.5) / W);
      const idx0 = j * W + i;
      const h = hs[idx0];
      const hl = hs[j * W + Math.max(0, i - 1)], hr = hs[j * W + Math.min(W - 1, i + 1)];
      const hu = hs[Math.max(0, j - 1) * W + i], hd = hs[Math.min(H - 1, j + 1) * W + i];
      const cellM = MAP_BOUNDS_W / W;
      const slope = Math.hypot((hr - hl) / (2 * cellM), (hd - hu) / (2 * cellM));
      // hillshade: light from the west / upper-left (matches the afternoon sun)
      const shade = clamp(1 + ((hr - hl) * 0.55 - (hd - hu) * 0.38) * 0.11, 0.82, 1.16);
      let c;
      if (h < 0) {
        const t = clamp(-h / 17, 0, 1);
        c = mix(cShallow, cMid, smoothstep(0.02, 0.36, t));
        c = mix(c, cDeep, smoothstep(0.3, 0.92, t));
        // painted horizontal ripple flecks
        const rip = Math.sin(z * 1.15 + Math.sin(x * 0.25) * 2.2 + fbm(x * 0.08, z * 0.08, 2, 5) * 4.0);
        c = mix(c, cShallow, smoothstep(0.7, 0.98, rip) * 0.18);
        if (z < -118) c = mix(c, [150, 207, 222], 0.28);
      } else {
        const n = fbm(x * 0.014 + 4.2, z * 0.014 - 1.3, 2, 911) * 0.5 + 0.5;
        const n2 = fbm(x * 0.03 - 1.2, z * 0.03 + 3.3, 2, 733) * 0.5 + 0.5;
        c = mix(cGrassA, cGrassB, smoothstep(0.2, 0.8, n));
        c = mix(c, cGrassC, smoothstep(0.35, 0.85, n2) * 0.62);
        c = mix(c, cGrassC, smoothstep(0.35, 0.85, slope) * 0.3);
        if (z > 120 && h < 22) c = mix(c, cDry, 0.24 * smoothstep(0.4, 0.8, n));
        c = mix(c, cAlpine, smoothstep(34, 92, h) * 0.7);
        const ld = lakeDistance(x, z);
        const sandEdge = smoothstep(1.1, 1.025, ld) * (1 - smoothstep(1.3, 3.4, h + n2 * 1.4));
        c = mix(c, cSand, sandEdge * 0.95);
        c = mix(c, cRock, smoothstep(72, 118, h + (n - 0.5) * 14) * 0.85);
        c = mix(c, cSnow, smoothstep(94, 132, h + (n - 0.5) * 20) * 0.92);
      }
      if (z < -130 && z > MAP_BOUNDS.minZ) {
        const gx = glacierCenterX(z);
        const hw = glacierHalfWidth(z) * 0.92;
        const gd = Math.abs(x - gx);
        const along = smoothstep(-130, -142, z);
        const g = (1 - smoothstep(hw * 0.8, hw * 1.0, gd)) * along;
        if (g > 0.01) {
          const t = glacierT(z);
          const stripe = 0.5 + 0.5 * Math.sin(z * 0.42 + Math.sin(x * 0.22) * 2.2);
          let ic = mix(cIceA, cIceB, clamp(stripe * 0.55 + t * 0.55, 0, 1));
          ic = mix(ic, [236, 248, 252], smoothstep(0.5, 0.92, fbm(x * 0.055, z * 0.055, 2, 61) * 0.5 + 0.5) * 0.5);
          ic = mix(ic, [74, 150, 202], smoothstep(0.62, 0.95, stripe) * (1 - smoothstep(0.5, 0.9, t)) * 0.35);
          c = mix(c, ic, g);
        }
      }
      // apply hillshade to land, light shading to water
      const sm = h < 0 ? 1 + (shade - 1) * 0.35 : shade;
      const idx = idx0 * 4;
      d[idx] = clamp(c[0] * sm, 0, 255);
      d[idx + 1] = clamp(c[1] * sm, 0, 255);
      d[idx + 2] = clamp(c[2] * sm, 0, 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // watercolour mottling
  ctx.save();
  ctx.globalAlpha = 0.055;
  const rng = makeRng(81);
  for (let k = 0; k < 2000; k++) {
    ctx.fillStyle = rng() < 0.5 ? '#ffffff' : '#1e3a32';
    ctx.beginPath();
    ctx.ellipse(rng() * W, rng() * H, 4 + rng() * 18, 2 + rng() * 9, rng() * 3.14, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // footpaths
  const px = (x) => (x - MAP_BOUNDS.minX) / MAP_BOUNDS_W * W;
  const pz = (z) => (z - MAP_BOUNDS.minZ) / MAP_BOUNDS_H * H;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const k = W / 520;
  for (const [name, pts] of Object.entries(PATH_ROUTES)) {
    const drawPath = (width, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = width * k;
      ctx.beginPath();
      ctx.moveTo(px(pts[0][0]), pz(pts[0][1]));
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2, mz = (pts[i][1] + pts[i + 1][1]) / 2;
        ctx.quadraticCurveTo(px(pts[i][0]), pz(pts[i][1]), px(mx), pz(mz));
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(px(last[0]), pz(last[1]));
      ctx.stroke();
    };
    drawPath(name.startsWith('island') ? 3.2 : 4.2, 'rgba(88,68,44,0.45)');
    drawPath(name.startsWith('island') ? 1.9 : 2.6, 'rgba(244,228,188,0.96)');
  }
  return { canvas, width: W, height: H };
}

export function mapToPercent(x, z) {
  return {
    left: (x - MAP_BOUNDS.minX) / MAP_BOUNDS_W * 100,
    top: (z - MAP_BOUNDS.minZ) / MAP_BOUNDS_H * 100,
  };
}

export function drawPoiGlyph(ctx, icon, cx, cy, r, discovered) {
  ctx.save();
  ctx.translate(cx, cy);
  // badge
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = discovered ? 'rgba(250,243,226,0.97)' : 'rgba(246,239,223,0.78)';
  ctx.fill();
  ctx.lineWidth = Math.max(1.6, r * 0.14);
  ctx.strokeStyle = discovered ? '#b47c3c' : 'rgba(56,84,78,0.5)';
  ctx.stroke();
  // glyph
  const s = r * 0.62;
  ctx.strokeStyle = discovered ? '#29483f' : 'rgba(41,72,63,0.62)';
  ctx.fillStyle = discovered ? '#29483f' : 'rgba(41,72,63,0.55)';
  ctx.lineWidth = Math.max(1.5, r * 0.12);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  switch (icon) {
    case 'grass': // three little blades
      for (const a of [-0.5, 0, 0.5]) {
        ctx.beginPath(); ctx.moveTo(a * s * 0.7, s * 0.5); ctx.quadraticCurveTo(a * s * 1.1, 0, a * s * 1.4 + a * 0.2 * s, -s * 0.6); ctx.stroke();
      }
      break;
    case 'mill': // windmill sails
      ctx.beginPath(); ctx.moveTo(0, s * 0.62); ctx.lineTo(0, -s * 0.62); ctx.stroke();
      for (let i = 0; i < 4; i++) {
        ctx.save(); ctx.rotate(i * Math.PI / 2 + 0.78);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * 0.42, -s * 0.12); ctx.lineTo(s * 0.32, -s * 0.55); ctx.lineTo(0, -s * 0.3); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.beginPath(); ctx.arc(0, 0, s * 0.1, 0, Math.PI * 2); ctx.fill();
      break;
    case 'wave':
      for (const off of [-0.26, 0.22]) {
        ctx.beginPath(); ctx.moveTo(-s * 0.62, off * s); ctx.quadraticCurveTo(-s * 0.28, (off - 0.36) * s, 0, off * s); ctx.quadraticCurveTo(s * 0.28, (off + 0.36) * s, s * 0.62, off * s); ctx.stroke();
      }
      break;
    case 'island':
      ctx.beginPath(); ctx.moveTo(-s * 0.62, s * 0.42); ctx.quadraticCurveTo(0, s * 0.05, s * 0.62, s * 0.42); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, s * 0.22); ctx.lineTo(0, -s * 0.35); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -s * 0.42, s * 0.33, 0, Math.PI * 2); ctx.fill();
      break;
    case 'tent':
      ctx.beginPath(); ctx.moveTo(-s * 0.62, s * 0.45); ctx.lineTo(0, -s * 0.5); ctx.lineTo(s * 0.62, s * 0.45); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -s * 0.5); ctx.lineTo(0, s * 0.45); ctx.stroke();
      break;
    case 'arch':
      ctx.beginPath(); ctx.moveTo(-s * 0.55, s * 0.58); ctx.lineTo(-s * 0.55, -s * 0.15); ctx.quadraticCurveTo(0, -s * 0.78, s * 0.55, -s * 0.15); ctx.lineTo(s * 0.55, s * 0.58); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, s * 0.1, s * 0.16, 0, Math.PI * 2); ctx.fill();
      break;
    case 'ice':
      ctx.beginPath(); ctx.moveTo(0, -s * 0.62); ctx.lineTo(s * 0.45, -s * 0.05); ctx.lineTo(s * 0.28, s * 0.55); ctx.lineTo(-s * 0.28, s * 0.55); ctx.lineTo(-s * 0.45, -s * 0.05); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -s * 0.62); ctx.lineTo(0, s * 0.55); ctx.moveTo(-s * 0.45, -s * 0.05); ctx.lineTo(s * 0.45, -s * 0.05); ctx.stroke();
      break;
  }
  ctx.restore();
}

/** Draw the round minimap (north-up, following the traveller). */
export function drawMinimap(canvas, map, state, camYaw, pois, bells, discovered, time) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssR = 92;
  const px = Math.round(cssR * 2 * dpr);
  if (canvas.width !== px) { canvas.width = px; canvas.height = px; canvas.style.width = cssR * 2 + 'px'; canvas.style.height = cssR * 2 + 'px'; }
  const ctx = canvas.getContext('2d');
  const R = px / 2;
  const zoomRadiusM = 125;
  ctx.clearRect(0, 0, px, px);
  ctx.save();
  ctx.beginPath(); ctx.arc(R, R, R - 2 * dpr, 0, Math.PI * 2); ctx.clip();
  // background map region around player
  const srcPerPx = map.width / MAP_BOUNDS_W;
  const srcPerPxZ = map.height / MAP_BOUNDS_H;
  const cxPx = (state.x - MAP_BOUNDS.minX) * srcPerPx;
  const czPx = (state.z - MAP_BOUNDS.minZ) * srcPerPxZ;
  const halfSrc = zoomRadiusM * srcPerPx;
  const halfSrcZ = zoomRadiusM * srcPerPxZ;
  ctx.fillStyle = '#3c896f';
  ctx.fillRect(0, 0, px, px);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(map.canvas, cxPx - halfSrc, czPx - halfSrcZ, halfSrc * 2, halfSrcZ * 2, 0, 0, px, px);

  const scale = (R - 2 * dpr) / zoomRadiusM; // pixels per meter
  const toMini = (wx, wz) => [R + (wx - state.x) * scale, R + (wz - state.z) * scale];

  // bells nearby
  for (const b of bells) {
    if (b.collected) continue;
    const [bx, by] = toMini(b.def.x, b.def.z);
    const d = Math.hypot(bx - R, by - R);
    if (d < R - 10 * dpr) {
      const tw = 0.7 + 0.3 * Math.sin(time * 4 + b.def.x);
      ctx.fillStyle = `rgba(255,216,120,${0.55 + 0.35 * tw})`;
      ctx.beginPath(); ctx.arc(bx, by, 3.6 * dpr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.2 * dpr; ctx.stroke();
    }
  }
  // POIs
  for (const p of pois) {
    const [ix, iy] = toMini(p.x, p.z);
    const d = Math.hypot(ix - R, iy - R);
    if (d > R - 11 * dpr) {
      // clamp to rim with an arrow-ish dot
      const a = Math.atan2(iy - R, ix - R);
      const rx = R + Math.cos(a) * (R - 12 * dpr), ry = R + Math.sin(a) * (R - 12 * dpr);
      ctx.fillStyle = 'rgba(250,243,226,0.9)';
      ctx.beginPath(); ctx.arc(rx, ry, 3.2 * dpr, 0, Math.PI * 2); ctx.fill();
    } else {
      drawPoiGlyph(ctx, p.icon, ix, iy, 9 * dpr, discovered.has(p.id));
    }
  }
  // player arrow
  const arrowRot = Math.PI - state.heading;
  ctx.save();
  ctx.translate(R, R);
  // view cone
  ctx.save();
  ctx.rotate(Math.PI - camYaw);
  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 44 * dpr);
  grad.addColorStop(0, 'rgba(255,248,225,0.5)');
  grad.addColorStop(1, 'rgba(255,248,225,0)');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 44 * dpr, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.rotate(arrowRot);
  ctx.fillStyle = '#fff7e3';
  ctx.strokeStyle = '#26483f';
  ctx.lineWidth = 2.2 * dpr;
  ctx.beginPath();
  ctx.moveTo(0, -9 * dpr); ctx.lineTo(6.2 * dpr, 7 * dpr); ctx.lineTo(0, 3.6 * dpr); ctx.lineTo(-6.2 * dpr, 7 * dpr); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();

  // N compass mark
  ctx.save();
  ctx.translate(R, 12 * dpr);
  ctx.font = `700 ${10.5 * dpr}px "Iowan Old Style", Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(38,58,50,0.85)';
  ctx.beginPath(); ctx.arc(0, 0, 8 * dpr, 0, Math.PI * 2); ctx.fillStyle = 'rgba(250,243,226,0.92)'; ctx.fill();
  ctx.fillStyle = '#2b4a40'; ctx.fillText('N', 0, 0.5 * dpr);
  ctx.restore();
}

/** Draw the large world map inside the journal overlay. */
export function drawFullMap(canvas, map, state, pois, bells, discovered, time) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = 760, cssH = Math.round(cssW * MAP_BOUNDS_H / MAP_BOUNDS_W);
  if (canvas.width !== cssW * dpr) {
    canvas.width = cssW * dpr; canvas.height = cssH * dpr;
    canvas.style.width = '100%'; canvas.style.height = 'auto';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(map.canvas, 0, 0, cssW, cssH);
  const toPx = (x, z) => [(x - MAP_BOUNDS.minX) / MAP_BOUNDS_W * cssW, (z - MAP_BOUNDS.minZ) / MAP_BOUNDS_H * cssH];
  // bells
  for (const b of bells) {
    if (b.collected) continue;
    const [bx, by] = toPx(b.def.x, b.def.z);
    const tw = 0.75 + 0.25 * Math.sin(time * 3.5 + b.def.x);
    ctx.fillStyle = `rgba(255,214,110,${0.75 + 0.2 * tw})`;
    ctx.strokeStyle = 'rgba(110,72,26,0.85)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(bx, by, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  // POIs
  for (const p of pois) {
    const [ix, iy] = toPx(p.x, p.z);
    drawPoiGlyph(ctx, p.icon, ix, iy, 14, discovered.has(p.id));
  }
  // player marker
  const [pxp, pyp] = toPx(state.x, state.z);
  ctx.save();
  ctx.translate(pxp, pyp);
  ctx.rotate(Math.PI - state.heading);
  ctx.fillStyle = '#d2573c';
  ctx.strokeStyle = '#fff7e3';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4.2); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  // soft vignette frame
  const g = ctx.createRadialGradient(cssW / 2, cssH / 2, cssH * 0.35, cssW / 2, cssH / 2, cssW * 0.68);
  g.addColorStop(0, 'rgba(30,50,42,0)');
  g.addColorStop(1, 'rgba(30,50,42,0.34)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, cssW, cssH);
}

export { MAP_BOUNDS_W, MAP_BOUNDS_H };
