// Units on the battlefield. A body of troops is a block in its side's ink,
// drawn to scale (its frontage across, its depth along the way it faces) and
// never smaller than can be seen, with a NATO-style mark on it for its type
// and its size above. A ship is a hull pointing along its course, with a wake;
// aircraft are a plane. What a unit is doing shows in how it is drawn: hatched
// while engaged, broken and fading when routed, an outline when destroyed.
import { pathUntil, trackAt } from './battle-time.js';
import { ECHELONS, UNIT_TYPES } from './lists.js';

const MIN_W = 16, MIN_D = 9;   // px: the smallest a block is drawn

/** Every unit where it stands at minute `m`, in screen space, for drawing and hit tests. */
export function placeUnits(units, m, cam) {
  const out = [];
  for (const u of units) {
    const s = trackAt(u.track, m);
    if (!s) continue;
    const [x, y] = cam.toScreen(s.at);
    const kind = UNIT_TYPES[u.type].kind;
    const w = kind === 'land' ? Math.max(MIN_W, s.frontage * cam.scale) : Math.max(kind === 'ship' ? 6 : 14, s.frontage * cam.scale);
    const d = kind === 'land' ? Math.max(MIN_D, s.depth * cam.scale) : Math.max(kind === 'ship' ? 18 : 14, s.depth * cam.scale);
    const strength = latest(u.track, m, 'strength') ?? u.strength;
    out.push({ u, s, x, y, w, d, kind, strength, note: latest(u.track, m, 'note') });
  }
  return out;
}
const latest = (track, m, key) => { let v; for (const p of track) { if (p.m > m) break; if (p[key] != null) v = p[key]; } return v; };

/** Draw the units: trails first, then blocks, then their labels. `ink(side)` is a side's colour. */
export function drawUnits(ctx, placed, m, cam, col, ink, { moveMarks, focus } = {}) {
  // Where each unit went in the last half hour: a fading line, with chevrons while it moves.
  const moves = [];
  for (const p of placed) {
    const recent = p.u.track.filter((q) => q.m > m - 30 && q.m <= m);
    if (!p.s.moving && !recent.length) continue;
    const pts = pathUntil(p.u.track.filter((q, i, a) => q.m >= m - 30 || (a[i + 1] && a[i + 1].m > m - 30)), m).map((q) => cam.toScreen(q));
    if (pts.length < 2) continue;
    ctx.strokeStyle = ink(p.u.side); ctx.globalAlpha = 0.35; ctx.lineWidth = 2; ctx.setLineDash(p.kind === 'ship' ? [] : [3, 3]);
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    if (p.s.moving && moveMarks) moves.push({ side: p.u.side, pieces: [pts], gap: 12 });
  }
  if (moves.length && moveMarks) {
    const marks = moveMarks(moves, { w: cam.w, h: cam.h }, 3);
    marks.forEach((d, i) => { if (!d) return; ctx.strokeStyle = ink(moves[i].side); ctx.lineWidth = 1.4; ctx.globalAlpha = 0.8; ctx.stroke(new Path2D(d)); });
    ctx.globalAlpha = 1;
  }
  for (const p of placed) drawUnit(ctx, p, col, ink(p.u.side), p.u.id === focus);
  // Labels where there is room: short names always, full names once zoomed in.
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.font = `500 11px ${col.body}`;
  const taken = [];
  for (const p of placed) {
    if (p.s.state === 'destroyed') continue;
    const text = cam.scale > (cam.w < 600 ? 1 : 0.6) || !p.u.short ? (cam.scale > 0.2 ? p.u.name : '') : p.u.short;
    if (!text) continue;
    const r = Math.max(p.w, p.d) / 2 + 4, x = p.x + r, y = p.y, tw = ctx.measureText(text).width;
    if (taken.some((b) => x < b[2] && x + tw > b[0] && y - 7 < b[3] && y + 7 > b[1])) continue;
    taken.push([x, y - 7, x + tw, y + 7]);
    ctx.strokeStyle = col.halo; ctx.lineWidth = 3; ctx.strokeText(text, x, y);
    ctx.fillStyle = col.ink; ctx.fillText(text, x, y);
  }
}

function drawUnit(ctx, p, col, color, focused) {
  const { s, x, y, w, d, kind } = p;
  const state = s.state;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((s.facing * Math.PI) / 180);   // the block's "up" is the way it faces
  ctx.globalAlpha = state === 'destroyed' ? 0.35 : state === 'routed' ? 0.6 : 1;
  if (kind === 'land') {
    if (state === 'routed') {
      // Broken: the block in pieces, drifting apart.
      ctx.fillStyle = color;
      for (const [ox, oy, k] of [[-0.3, 0.1, 0.4], [0.05, -0.15, 0.35], [0.32, 0.2, 0.3]]) ctx.fillRect(ox * w - (k * w) / 2, oy * d - (k * d) / 1.2, k * w, k * d * 1.6);
    } else {
      ctx.fillStyle = state === 'destroyed' ? 'transparent' : color;
      ctx.globalAlpha *= state === 'destroyed' ? 1 : 0.88;
      ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.globalAlpha = state === 'destroyed' ? 0.5 : 1;
      ctx.strokeStyle = state === 'destroyed' ? color : col.surface; ctx.lineWidth = 1; ctx.setLineDash(state === 'destroyed' ? [2, 2] : []);
      ctx.strokeRect(-w / 2, -d / 2, w, d); ctx.setLineDash([]);
      // The front: a heavier edge on the side it faces.
      ctx.strokeStyle = state === 'destroyed' ? color : col.ink; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-w / 2, -d / 2); ctx.lineTo(w / 2, -d / 2); ctx.stroke();
      if (state === 'engaged') {
        // Hatched, with the front flashing.
        ctx.save(); ctx.beginPath(); ctx.rect(-w / 2, -d / 2, w, d); ctx.clip();
        ctx.strokeStyle = col.surface; ctx.globalAlpha = 0.55; ctx.lineWidth = 1;
        ctx.beginPath(); for (let k = -d; k < w + d; k += 4) { ctx.moveTo(-w / 2 + k, -d / 2); ctx.lineTo(-w / 2 + k - d, d / 2); } ctx.stroke();
        ctx.restore();
        ctx.fillStyle = col.fire; ctx.globalAlpha = 0.9;
        for (let k = -w / 2 + 3; k < w / 2; k += 7) { ctx.beginPath(); ctx.arc(k, -d / 2 - 2.5, 1.4, 0, Math.PI * 2); ctx.fill(); }
        ctx.globalAlpha = 1;
      }
      if (state !== 'destroyed') glyph(ctx, UNIT_TYPES[p.u.type].glyph, w, d, col.surface);
    }
  } else if (kind === 'ship') {
    ctx.fillStyle = color; ctx.strokeStyle = col.surface; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -d / 2); ctx.quadraticCurveTo(w / 2, -d / 6, w / 2, d / 2); ctx.lineTo(-w / 2, d / 2); ctx.quadraticCurveTo(-w / 2, -d / 6, 0, -d / 2); ctx.closePath();
    if (state !== 'destroyed') ctx.fill(); ctx.stroke();
    if (s.moving) { ctx.strokeStyle = col.surface; ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.moveTo(-w / 2, d / 2 + 2); ctx.lineTo(-w, d / 2 + 10); ctx.moveTo(w / 2, d / 2 + 2); ctx.lineTo(w, d / 2 + 10); ctx.stroke(); }
  } else {
    ctx.fillStyle = color;
    const k = Math.max(w, d) / 2;
    ctx.beginPath(); ctx.moveTo(0, -k); ctx.lineTo(k * 0.15, -k * 0.2); ctx.lineTo(k, k * 0.1); ctx.lineTo(k * 0.15, k * 0.15); ctx.lineTo(k * 0.12, k * 0.7); ctx.lineTo(k * 0.4, k);
    ctx.lineTo(-k * 0.4, k); ctx.lineTo(-k * 0.12, k * 0.7); ctx.lineTo(-k * 0.15, k * 0.15); ctx.lineTo(-k, k * 0.1); ctx.lineTo(-k * 0.15, -k * 0.2); ctx.closePath();
    ctx.fill(); ctx.strokeStyle = col.surface; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.restore();
  // The size above, upright, and a ring round the unit being looked at.
  const mark = ECHELONS[p.u.echelon];
  const r = Math.hypot(w, d) / 2;
  if (mark && state !== 'destroyed' && kind === 'land') {
    ctx.font = `600 9px ${col.body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.strokeStyle = col.halo; ctx.lineWidth = 2.5; ctx.strokeText(mark, x, y - r - 1);
    ctx.fillStyle = color; ctx.fillText(mark, x, y - r - 1);
  }
  if (focused) { ctx.strokeStyle = col.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + 5, 0, Math.PI * 2); ctx.stroke(); }
}

/** The type mark inside a block of w × d px, in the block's own frame. */
function glyph(ctx, name, w, d, color) {
  const x0 = -w / 2 + 2, x1 = w / 2 - 2, y0 = -d / 2 + 2, y1 = d / 2 - 2;
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.2; ctx.beginPath();
  if (name === 'cross' || name === 'slash-cross') { ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.moveTo(x1, y0); ctx.lineTo(x0, y1); }
  if (name === 'slash') { ctx.moveTo(x0, y1); ctx.lineTo(x1, y0); }
  if (name === 'slash-cross') { ctx.moveTo(0, y0); ctx.lineTo(0, y1); }
  if (name === 'bridge') { ctx.moveTo(x0, y1); ctx.lineTo(x0, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y1); ctx.moveTo(0, y0); ctx.lineTo(0, y1); }
  if (name === 'oval') ctx.ellipse(0, 0, (x1 - x0) / 2.6, (y1 - y0) / 2.4, 0, 0, Math.PI * 2);
  if (name === 'wheel') { ctx.moveTo(x0, 0); ctx.lineTo(x1, 0); }
  if (name === 'flag') { ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); }
  ctx.stroke();
  if (name === 'dot') { ctx.beginPath(); ctx.arc(0, 0, Math.min(w, d) / 5, 0, Math.PI * 2); ctx.fill(); }
  if (name === 'wheel') { for (const x of [x0 + 3, x1 - 3]) { ctx.beginPath(); ctx.arc(x, y1 - 1, 1.5, 0, Math.PI * 2); ctx.fill(); } }
}

/** The unit under a point on screen, if any (the topmost). */
export function unitAt(placed, [sx, sy]) {
  for (let i = placed.length - 1; i >= 0; i--) {
    const p = placed[i], a = (-p.s.facing * Math.PI) / 180;
    const dx = sx - p.x, dy = sy - p.y;
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) <= p.w / 2 + 4 && Math.abs(ly) <= p.d / 2 + 4) return p;
  }
  return null;
}

/** A key entry for a unit type: a small SVG of its block and mark. */
export function typeSwatch(type) {
  const t = UNIT_TYPES[type], s = 'stroke="var(--surface)" stroke-width="1.2" fill="none"';
  if (t.kind === 'ship') return '<svg viewBox="0 0 26 16" aria-hidden="true"><path d="M2 8 Q6 2 24 4 L24 12 Q6 14 2 8Z" fill="var(--ink)"/></svg>';
  if (t.kind === 'air') return '<svg viewBox="0 0 26 16" aria-hidden="true"><path d="M13 1 L14.5 6 L24 8 L14.5 9 L14 13 L16 15 L10 15 L12 13 L11.5 9 L2 8 L11.5 6Z" fill="var(--ink)"/></svg>';
  const marks = {
    cross: `<path d="M4 3 L22 13 M22 3 L4 13" ${s}/>`, slash: `<path d="M4 13 L22 3" ${s}/>`, 'slash-cross': `<path d="M4 3 L22 13 M22 3 L4 13 M13 3 L13 13" ${s}/>`,
    dot: '<circle cx="13" cy="8" r="2.6" fill="var(--surface)"/>', wheel: `<path d="M4 8 L22 8" ${s}/><circle cx="7" cy="12" r="1.5" fill="var(--surface)"/><circle cx="19" cy="12" r="1.5" fill="var(--surface)"/>`,
    bridge: `<path d="M4 13 L4 3 L22 3 L22 13 M13 3 L13 13" ${s}/>`, oval: `<ellipse cx="13" cy="8" rx="7" ry="4" ${s}/>`, flag: `<path d="M4 3 L4 13" ${s}/>`,
  };
  return `<svg viewBox="0 0 26 16" aria-hidden="true"><rect x="1" y="1" width="24" height="14" fill="var(--ink)"/><path d="M1 1.5 H25" stroke="var(--ink)" stroke-width="2"/>${marks[t.glyph] || ''}</svg>`;
}
