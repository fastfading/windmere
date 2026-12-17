/** Canvas compass tape with cardinal points and a clean single landmark chip. */
const CARDINALS = [
  { deg: 0, zh: '北', en: 'N', major: true },
  { deg: 45, zh: '', en: 'NE', major: false },
  { deg: 90, zh: '东', en: 'E', major: true },
  { deg: 135, zh: '', en: 'SE', major: false },
  { deg: 180, zh: '南', en: 'S', major: true },
  { deg: 225, zh: '', en: 'SW', major: false },
  { deg: 270, zh: '西', en: 'W', major: true },
  { deg: 315, zh: '', en: 'NW', major: false },
];
function normDeg(d) { d = ((d + 180) % 360 + 360) % 360 - 180; return d; }
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function drawCompass(canvas, { camYaw, state, pois, discovered }) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = 460, cssH = 66;
  if (canvas.width !== cssW * dpr) {
    canvas.width = cssW * dpr; canvas.height = cssH * dpr;
    canvas.style.width = cssW + 'px'; canvas.style.height = cssH + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  const cx = cssW / 2;
  const bearing = Math.atan2(Math.sin(camYaw), -Math.cos(camYaw)) * 180 / Math.PI;
  const pxPerDeg = 3.2;
  const halfSpan = 60;
  const baseline = 31;
  const edgeFade = (d) => Math.max(0, 1 - Math.pow(Math.abs(d) / halfSpan, 3.2));

  // baseline
  ctx.strokeStyle = 'rgba(34,60,52,0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(30, baseline); ctx.lineTo(cssW - 30, baseline); ctx.stroke();

  // ticks
  for (let deg = 0; deg < 360; deg += 5) {
    const d = normDeg(deg - bearing);
    if (Math.abs(d) > halfSpan) continue;
    const x = cx + d * pxPerDeg;
    const a = edgeFade(d);
    const isMajor = deg % 45 === 0, isMid = deg % 15 === 0;
    ctx.strokeStyle = `rgba(34,60,52,${(isMajor ? 0.72 : isMid ? 0.46 : 0.26) * a})`;
    ctx.lineWidth = isMajor ? 1.8 : 1.1;
    const len = isMajor ? 11 : isMid ? 7 : 4;
    ctx.beginPath(); ctx.moveTo(x, baseline); ctx.lineTo(x, baseline - len); ctx.stroke();
  }

  // cardinals
  for (const c of CARDINALS) {
    const d = normDeg(c.deg - bearing);
    if (Math.abs(d) > halfSpan) continue;
    const x = cx + d * pxPerDeg;
    ctx.globalAlpha = edgeFade(d);
    ctx.textAlign = 'center';
    if (c.major) {
      ctx.fillStyle = '#223c34';
      ctx.font = '700 15px "Songti SC", "Noto Serif SC", "STSong", serif';
      ctx.fillText(c.zh, x, 48);
      ctx.fillStyle = 'rgba(34,60,52,0.52)';
      ctx.font = '600 7.5px "Iowan Old Style", Georgia, serif';
      ctx.fillText(c.en, x, 59);
    } else {
      ctx.fillStyle = 'rgba(34,60,52,0.5)';
      ctx.font = '600 8.5px "Iowan Old Style", Georgia, serif';
      ctx.fillText(c.en, x, 44);
    }
    ctx.globalAlpha = 1;
  }

  // landmark markers
  const marks = [];
  for (const p of pois) {
    const dx = p.x - state.x, dz = p.z - state.z;
    const dist = Math.hypot(dx, dz);
    const pb = Math.atan2(dx, -dz) * 180 / Math.PI;
    const d = normDeg(pb - bearing);
    if (Math.abs(d) <= halfSpan - 3) marks.push({ p, d, dist, x: cx + d * pxPerDeg, disc: discovered.has(p.id) });
  }
  marks.sort((a, b) => Math.abs(a.d) - Math.abs(b.d));
  const chipMark = marks.find((m) => m.disc) || null;

  // small diamonds + distances for secondary markers
  let lastDistLabelX = -999;
  for (const m of marks) {
    if (m === chipMark) continue;
    ctx.globalAlpha = 0.85 * edgeFade(m.d);
    ctx.save();
    ctx.translate(m.x, 9);
    ctx.rotate(Math.PI / 4);
    const s = 4.0;
    ctx.fillStyle = m.disc ? '#c38a41' : 'rgba(70,98,90,0.6)';
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.strokeStyle = 'rgba(250,244,230,0.95)'; ctx.lineWidth = 1.3; ctx.strokeRect(-s, -s, s * 2, s * 2);
    ctx.restore();
    if (Math.abs(m.x - lastDistLabelX) > 28) {
      ctx.font = '600 8px "PingFang SC", "Helvetica Neue", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(34,60,52,0.62)';
      ctx.fillText(Math.round(m.dist) + 'm', m.x, 24);
      lastDistLabelX = m.x;
    }
    ctx.globalAlpha = 1;
  }

  // main landmark chip (closest discovered POI)
  if (chipMark) {
    const label = `${chipMark.p.name} · ${Math.round(chipMark.dist)}m`;
    ctx.font = '600 10px "PingFang SC", "Helvetica Neue", sans-serif';
    const tw = ctx.measureText(label).width;
    const w = tw + 22;
    const h = 17;
    const x = Math.max(8, Math.min(cssW - w - 8, chipMark.x - w / 2));
    ctx.globalAlpha = 0.95 * edgeFade(chipMark.d);
    ctx.fillStyle = 'rgba(250,244,230,0.95)';
    rrect(ctx, x, 1, w, h, 8.5); ctx.fill();
    ctx.strokeStyle = 'rgba(195,138,65,0.65)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#c38a41';
    ctx.beginPath(); ctx.arc(x + 9, 9.5, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b4a40'; ctx.textAlign = 'left';
    ctx.fillText(label, x + 15, 12.8);
    // tiny pointer down toward the tape
    ctx.fillStyle = 'rgba(250,244,230,0.95)';
    ctx.beginPath(); ctx.moveTo(chipMark.x - 4, 18); ctx.lineTo(chipMark.x + 4, 18); ctx.lineTo(chipMark.x, 23); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // centre index
  ctx.save();
  ctx.translate(cx, baseline);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#c45f3d';
  ctx.fillRect(-3.6, -3.6, 7.2, 7.2);
  ctx.strokeStyle = 'rgba(250,244,230,0.95)'; ctx.lineWidth = 1.3; ctx.strokeRect(-3.6, -3.6, 7.2, 7.2);
  ctx.restore();
}
