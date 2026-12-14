// Units on the battlefield. A body of troops is a block in its side's ink,
// drawn to scale (its frontage across, its depth along the way it faces) and
// never smaller than can be seen, with a NATO-style mark on it for its type
// and its size above. A ship is a hull pointing along its course, with a wake
// (a carrier its flight deck and island, a submarine a slim hull); aircraft
// are a plane. What a unit is doing shows in how it is drawn: hatched
// while engaged (a ship flashing along its broadsides), broken and fading when
// routed, pale with a broken outline when disabled, an outline when destroyed, pale with a cross when captured, and not
// at all once gone from the field.
import { pathUntil, sideAt, trackAt } from './battle-time.js';
import { ECHELONS, UNIT_TYPES } from './lists.js';

const MIN_W = 16, MIN_D = 9;   // px: the smallest a block is drawn

/** Every unit where it stands at minute `m`, in screen space, for drawing and hit tests. */
export function placeUnits(units, m, cam) {
  const out = [];
  for (const u of units) {
    const s = trackAt(u.track, m);
    if (!s || s.state === 'gone') continue;
    const [x, y] = cam.toScreen(s.at);
    const kind = UNIT_TYPES[u.type].kind;
    const w = kind === 'land' ? Math.max(MIN_W, s.frontage * cam.scale) : Math.max(kind === 'ship' ? 6 : 14, s.frontage * cam.scale);
    const d = kind === 'land' ? Math.max(MIN_D, s.depth * cam.scale) : Math.max(kind === 'ship' ? 18 : 14, s.depth * cam.scale);
    const strength = latest(u.track, m, 'strength') ?? u.strength;
    out.push({ u, s, x, y, w, d, kind, strength, side: sideAt(u, m), note: latest(u.track, m, 'note') });
  }
  return out;
}
const latest = (track, m, key) => { let v; for (const p of track) { if (p.m > m) break; if (p[key] != null) v = p[key]; } return v; };

/** Draw the units: where they went lately, then the blocks. Labels are drawn after the air (drawUnitLabels). */
export function drawUnits(ctx, placed, m, cam, col, ink, { focus } = {}) {
  // Where each unit went in the last half hour: a trail that narrows and fades
  // behind it, with two chevrons just behind a unit on the move.
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const p of placed) {
    const recent = p.u.track.filter((q) => q.m > m - 30 && q.m <= m);
    if (!p.s.moving && !recent.length) continue;
    const pts = pathUntil(p.u.track.filter((q, i, a) => q.m >= m - 30 || (a[i + 1] && a[i + 1].m > m - 30)), m).map((q) => cam.toScreen(q));
    const trail = resample(pts, 6);
    if (trail.length < 2) continue;
    const color = ink(p.side), n = trail.length, wide = Math.min(3.5, Math.max(1.5, p.d * 0.25));
    ctx.strokeStyle = color;
    for (let k = 1; k < n; k++) {
      const f = k / (n - 1);
      ctx.globalAlpha = 0.04 + 0.32 * f * f; ctx.lineWidth = 0.8 + wide * f;
      ctx.beginPath(); ctx.moveTo(trail[k - 1][0], trail[k - 1][1]); ctx.lineTo(trail[k][0], trail[k][1]); ctx.stroke();
    }
    if (p.s.moving && p.kind === 'land') {
      const [hx, hy] = trail[n - 1], [bx, by] = trail[Math.max(0, n - 3)], a = Math.atan2(hy - by, hx - bx);
      ctx.globalAlpha = 0.85; ctx.lineWidth = 1.8;
      for (const back of [p.d / 2 + 7, p.d / 2 + 14]) {
        const cx = hx - Math.cos(a) * back, cy = hy - Math.sin(a) * back, k = 4.5;
        ctx.beginPath();
        ctx.moveTo(cx - Math.cos(a - 0.7) * k, cy - Math.sin(a - 0.7) * k); ctx.lineTo(cx, cy); ctx.lineTo(cx - Math.cos(a + 0.7) * k, cy - Math.sin(a + 0.7) * k);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  for (const p of placed) drawUnit(ctx, p, col, ink(p.side), p.u.id === focus, m);
}

/** A polyline in screen space, cut into pieces about `step` px long. */
function resample(pts, step) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  step = Math.max(step, total / 28);   // never more than about 28 pieces
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], L = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(L / step);
    for (let k = 1; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  return out;
}

/**
 * Names beside the units, where there is room: short names, full names once
 * zoomed in; none for a unit `named: false`. `taken` collects the boxes used (so later labels keep clear).
 */
export function drawUnitLabels(ctx, placed, cam, col, taken = []) {
  for (const p of placed) { const r = Math.max(p.w, p.d) / 2; taken.push([p.x - r, p.y - r, p.x + r, p.y + r]); }
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.font = `500 11px ${col.body}`;
  const blocks = taken.length;
  for (const p of placed) {
    if (p.s.state === 'destroyed' || p.u.named === false) continue;
    const text = cam.scale > (cam.w < 600 ? 1 : 0.6) || !p.u.short ? (cam.scale > 0.2 ? p.u.name : '') : p.u.short;
    if (!text) continue;
    const r = Math.max(p.w, p.d) / 2 + 4, tw = ctx.measureText(text).width;
    // To the right, else to the left, else below; never over another label.
    const spots = [[p.x + r, p.y], [p.x - r - tw, p.y], [p.x - tw / 2, p.y + r + 6]];
    const fits = ([x, y]) => !taken.slice(blocks).some((b) => x < b[2] && x + tw > b[0] && y - 7 < b[3] && y + 7 > b[1])
      && !taken.slice(0, blocks).some((b) => x < b[2] - 2 && x + tw > b[0] + 2 && y - 5 < b[3] - 2 && y + 5 > b[1] + 2);
    const at = spots.find(fits);
    if (!at) continue;
    const [x, y] = at;
    taken.push([x - 2, y - 7, x + tw + 2, y + 7]);
    ctx.globalAlpha = p.s.state === 'routed' ? 0.7 : 1;
    ctx.strokeStyle = col.halo; ctx.lineWidth = 3.5; ctx.strokeText(text, x, y);
    ctx.fillStyle = col.ink; ctx.fillText(text, x, y);
    ctx.globalAlpha = 1;
  }
  return taken;
}

function drawUnit(ctx, p, col, color, focused, m) {
  const { s, x, y, w, d, kind } = p;
  const state = s.state;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((s.facing * Math.PI) / 180);   // the block's "up" is the way it faces
  ctx.globalAlpha = state === 'destroyed' ? 0.35 : state === 'routed' ? 0.6 : state === 'captured' ? 0.45 : state === 'disabled' ? 0.5 : 1;
  if (kind === 'land') {
    if (state === 'routed') {
      // Broken: the block in pieces, drifting apart.
      ctx.fillStyle = color;
      for (const [ox, oy, k] of [[-0.3, 0.1, 0.4], [0.05, -0.15, 0.35], [0.32, 0.2, 0.3]]) ctx.fillRect(ox * w - (k * w) / 2, oy * d - (k * d) / 1.2, k * w, k * d * 1.6);
    } else {
      ctx.fillStyle = state === 'destroyed' ? 'transparent' : color;
      if (state !== 'destroyed') {
        // A soft shadow, cheaply: two offset, faint copies of the block (no canvas blur).
        const a = ctx.globalAlpha;
        ctx.fillStyle = 'rgba(60,40,20,0.16)';
        ctx.fillRect(-w / 2 - 0.5, -d / 2 + 1, w + 1, d + 1.5); ctx.fillRect(-w / 2 + 0.5, -d / 2 + 2, w, d + 1);
        ctx.globalAlpha = a; ctx.fillStyle = color;
      }
      ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.globalAlpha = state === 'destroyed' ? 0.5 : 1;
      ctx.strokeStyle = state === 'destroyed' ? color : state === 'disabled' ? col.ink : col.surface; ctx.lineWidth = 1; ctx.setLineDash(state === 'destroyed' || state === 'disabled' ? [2, 2] : []);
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
        // The firing line: flashes along the front that come and go with the minute.
        ctx.fillStyle = col.fire;
        const tick = Math.floor(m * 4), big = p.u.type === 'artillery';
        for (let k = -w / 2 + 3, j = 0; k < w / 2; k += big ? 9 : 6, j++) {
          const on = ((j * 7919 + tick * 104729) % 13) / 13;
          if (on > 0.55) continue;
          ctx.globalAlpha = 0.6 + on * 0.7;
          ctx.beginPath(); ctx.arc(k, -d / 2 - 2.5, big ? 2.4 : 1.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      if (state !== 'destroyed') glyph(ctx, UNIT_TYPES[p.u.type].glyph, w, d, col.surface);
    }
  } else if (kind === 'ship') {
    ctx.fillStyle = color; ctx.strokeStyle = col.surface; ctx.lineWidth = 1;
    const g = UNIT_TYPES[p.u.type].glyph;
    ctx.beginPath();
    if (g === 'deck') {
      // A carrier: the long flat deck, square at the stern and narrowing to the bow.
      ctx.moveTo(-w / 2, d / 2); ctx.lineTo(-w / 2, -d / 2 + w); ctx.lineTo(-w / 4, -d / 2); ctx.lineTo(w / 4, -d / 2); ctx.lineTo(w / 2, -d / 2 + w); ctx.lineTo(w / 2, d / 2); ctx.closePath();
    } else if (g === 'submarine') {
      // A submarine: a slim hull, round at both ends.
      ctx.ellipse(0, 0, w / 2, d / 2, 0, 0, Math.PI * 2);
    } else { ctx.moveTo(0, -d / 2); ctx.quadraticCurveTo(w / 2, -d / 6, w / 2, d / 2); ctx.lineTo(-w / 2, d / 2); ctx.quadraticCurveTo(-w / 2, -d / 6, 0, -d / 2); ctx.closePath(); }
    if (state !== 'destroyed') ctx.fill();
    // Disabled: pale, with a broken outline in ink.
    if (state === 'disabled') { ctx.save(); ctx.globalAlpha = 0.9; ctx.strokeStyle = col.ink; ctx.setLineDash([2, 1.5]); ctx.stroke(); ctx.restore(); } else ctx.stroke();
    if (g === 'deck' && state !== 'destroyed') {
      // The deck's centre line, and the island on the starboard side.
      ctx.globalAlpha *= 0.8; ctx.beginPath(); ctx.moveTo(0, -d / 2 + w * 0.8); ctx.lineTo(0, d / 2 - 2); ctx.stroke();
      ctx.fillStyle = col.surface; ctx.fillRect(w / 2 - Math.max(1.5, w * 0.22), -d * 0.12, Math.max(1.5, w * 0.22), Math.max(3, d * 0.14));
      ctx.fillStyle = color; ctx.globalAlpha = state === 'captured' ? 0.45 : state === 'disabled' ? 0.5 : 1;
    }
    if (g === 'submarine' && state !== 'destroyed') { ctx.fillStyle = col.surface; ctx.fillRect(-Math.max(1, w * 0.15), -d * 0.12, Math.max(2, w * 0.3), Math.max(3, d * 0.18)); ctx.fillStyle = color; }
    if (state === 'engaged') {
      // Broadsides: flashes along both sides that come and go with the minute.
      ctx.fillStyle = col.fire; const tick = Math.floor(m * 4);
      for (const side of [-1, 1]) for (let k = -d / 2 + 4, j = 0; k < d / 2 - 2; k += 4, j++) {
        const on = ((j * 7919 + tick * 104729 + (side > 0 ? 31 : 0)) % 13) / 13;
        if (on > 0.5) continue;
        ctx.globalAlpha = 0.6 + on * 0.7;
        ctx.beginPath(); ctx.arc(side * (w / 2 + 2.5), k, 1.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (s.moving) { ctx.strokeStyle = col.surface; ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.moveTo(-w / 2, d / 2 + 2); ctx.lineTo(-w, d / 2 + 10); ctx.moveTo(w / 2, d / 2 + 2); ctx.lineTo(w, d / 2 + 10); ctx.stroke(); }
  } else {
    ctx.fillStyle = color;
    const k = Math.max(w, d) / 2;
    ctx.beginPath(); ctx.moveTo(0, -k); ctx.lineTo(k * 0.15, -k * 0.2); ctx.lineTo(k, k * 0.1); ctx.lineTo(k * 0.15, k * 0.15); ctx.lineTo(k * 0.12, k * 0.7); ctx.lineTo(k * 0.4, k);
    ctx.lineTo(-k * 0.4, k); ctx.lineTo(-k * 0.12, k * 0.7); ctx.lineTo(-k * 0.15, k * 0.15); ctx.lineTo(-k, k * 0.1); ctx.lineTo(-k * 0.15, -k * 0.2); ctx.closePath();
    // Destroyed (shot down, ditched): an outline in the side's colour, as a ship is.
    if (state !== 'destroyed') ctx.fill();
    ctx.strokeStyle = state === 'destroyed' ? color : col.surface; ctx.lineWidth = 1; ctx.stroke();
  }
  if (state === 'captured') {
    // Taken: a cross over the pale block or hull.
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 1.5;
    const a = Math.min(w, d) / 2;
    ctx.beginPath(); ctx.moveTo(-a, -a); ctx.lineTo(a, a); ctx.moveTo(a, -a); ctx.lineTo(-a, a); ctx.stroke();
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
  if (name === 'airborne') {   // NATO: foot's cross, and wings beneath for troops landed from the air
    ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.moveTo(x1, y0); ctx.lineTo(x0, y1);
    const k = Math.min(x1 - x0, y1 - y0) * 0.28, y = y1 - 0.5;
    ctx.moveTo(-2 * k, y); ctx.quadraticCurveTo(-k, y - 1.4 * k, 0, y); ctx.quadraticCurveTo(k, y - 1.4 * k, 2 * k, y);
  }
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
  if (t.glyph === 'deck') return '<svg viewBox="0 0 26 16" aria-hidden="true"><path d="M1 4 L19 4 L25 6.5 L25 9.5 L19 12 L1 12Z" fill="var(--ink)"/><path d="M11 3 H16 V5 H11Z" fill="var(--surface)"/></svg>';
  if (t.glyph === 'submarine') return '<svg viewBox="0 0 26 16" aria-hidden="true"><ellipse cx="13" cy="9" rx="12" ry="3" fill="var(--ink)"/><path d="M10 5 H14 V7 H10Z" fill="var(--ink)"/></svg>';
  if (t.kind === 'ship') return '<svg viewBox="0 0 26 16" aria-hidden="true"><path d="M2 8 Q6 2 24 4 L24 12 Q6 14 2 8Z" fill="var(--ink)"/></svg>';
  if (t.kind === 'air') return '<svg viewBox="0 0 26 16" aria-hidden="true"><path d="M13 1 L14.5 6 L24 8 L14.5 9 L14 13 L16 15 L10 15 L12 13 L11.5 9 L2 8 L11.5 6Z" fill="var(--ink)"/></svg>';
  const marks = {
    cross: `<path d="M4 3 L22 13 M22 3 L4 13" ${s}/>`, slash: `<path d="M4 13 L22 3" ${s}/>`, 'slash-cross': `<path d="M4 3 L22 13 M22 3 L4 13 M13 3 L13 13" ${s}/>`,
    dot: '<circle cx="13" cy="8" r="2.6" fill="var(--surface)"/>', wheel: `<path d="M4 8 L22 8" ${s}/><circle cx="7" cy="12" r="1.5" fill="var(--surface)"/><circle cx="19" cy="12" r="1.5" fill="var(--surface)"/>`,
    bridge: `<path d="M4 13 L4 3 L22 3 L22 13 M13 3 L13 13" ${s}/>`, oval: `<ellipse cx="13" cy="8" rx="7" ry="4" ${s}/>`, flag: `<path d="M4 3 L4 13" ${s}/>`, airborne: `<path d="M4 3 L22 13 M22 3 L4 13 M8 13 Q10.5 9 13 13 Q15.5 9 18 13" ${s}/>`,
  };
  return `<svg viewBox="0 0 26 16" aria-hidden="true"><rect x="1" y="1" width="24" height="14" fill="var(--ink)"/><path d="M1 1.5 H25" stroke="var(--ink)" stroke-width="2"/>${marks[t.glyph] || ''}</svg>`;
}
