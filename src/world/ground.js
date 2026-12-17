import { heightAt } from './height.js';

/** The two wooden piers are solid ground for the traveller. */
export const PIER_SPECS = [
  { id: 'mainland', x1: 38, z1: 116.3, x2: 36.8, z2: 99.5, width: 2.6, yEnd: 1.35 },
  { id: 'island', x1: 20, z1: -4.3, x2: 20, z2: 10.0, width: 2.2, yEnd: 1.35 },
].map((p) => ({ ...p, yStart: heightAt(p.x1, p.z1) + 0.12 }));

export function pierDeckAt(x, z) {
  let best = -Infinity;
  for (const p of PIER_SPECS) {
    const dx = p.x2 - p.x1, dz = p.z2 - p.z1;
    const len2 = dx * dx + dz * dz;
    const t = ((x - p.x1) * dx + (z - p.z1) * dz) / len2;
    if (t < -0.02 || t > 1.02) continue;
    const tc = Math.min(1, Math.max(0, t));
    const px = p.x1 + dx * tc, pz = p.z1 + dz * tc;
    const perp = Math.hypot(x - px, z - pz);
    if (perp <= p.width * 0.5 + 0.12) {
      best = Math.max(best, p.yStart + (p.yEnd - p.yStart) * tc + 0.08);
    }
  }
  return best;
}

/** Ground height the traveller actually walks on (terrain + pier decks). */
export function walkableHeightAt(x, z) {
  const h = heightAt(x, z);
  const deck = pierDeckAt(x, z);
  return deck > h ? deck : h;
}
