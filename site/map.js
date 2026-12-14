// The battlefield: a camera over the flat projection (metres east and north of
// the view's centre, site/battle-time.js), moved with the pointer as World at
// War's map is (drag to move; wheel, pinch or the buttons to zoom), and the
// terrain under the units: the ground cover (site/ground.js), the relief as
// estimated for the battle (tools/terrain.mjs), then the period features:
// woods, waters, roads, and towns drawn block by block within their walls.
import { drawGround, lod, polygonsBox } from './ground.js';
import { FENCE_SCALE } from './lists.js';
import { drawHouses } from './town.js';

const MIN_SCALE = 0.02, MAX_SCALE = 3;   // px per metre: about 50 km to 300 m across a phone; a wider battle may zoom out further (Camera.fits)

/** The colours the map draws in, from the tokens (shared tokens.css and style.css). */
export function mapColors(el) {
  const cs = getComputedStyle(el), v = (n) => cs.getPropertyValue(n).trim();
  return {
    land: v('--land'), ink: v('--ink'), muted: v('--muted'), line: v('--line'), halo: v('--halo'), accent: v('--accent'),
    fire: v('--gold-fill'), river: v('--river-major'), water: v('--sea'), marsh: v('--marsh'), surface: v('--surface'),
    woods: v('--woods'), woodsEdge: v('--woods-edge'), fields: v('--fields'), village: v('--village'), building: v('--building'),
    road: v('--road'), roadEdge: v('--road-edge'), contour: v('--contour'),
    roof: v('--roof'), roofEdge: v('--roof-edge'), yard: v('--yard'), stone: v('--stone'), square: v('--square'), display: v('--display'), body: v('--body'),
    dark: el.closest('[data-theme]')?.dataset.theme === 'dark',
  };
}

export class Camera {
  constructor(canvas, onMove) {
    this.canvas = canvas; this.onMove = onMove;
    this.cx = 0; this.cy = 0; this.scale = 0.1; this.w = 1; this.h = 1;
    this.minScale = MIN_SCALE; this.fit = null;
    this.byHand = false;   // the reader moved the map: stop framing moments for them
    this.anim = 0;
    this.listen();
  }
  resize() {
    const r = this.canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * dpr); this.canvas.height = Math.round(this.h * dpr);
    this.canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.fit) this.minScale = Math.min(MIN_SCALE, Math.min(this.w / this.fit[0], this.h / this.fit[1]) * 0.7);
  }
  /** Let the map zoom out until a box of `size` metres ([w, h]), the battle's view, fills about 70 % of it. */
  fits(size) { this.fit = size; this.resize(); }
  toScreen([x, y]) { return [this.w / 2 + (x - this.cx) * this.scale, this.h / 2 - (y - this.cy) * this.scale]; }
  toWorld([sx, sy]) { return [this.cx + (sx - this.w / 2) / this.scale, this.cy - (sy - this.h / 2) / this.scale]; }
  /** The camera that shows a box of `size` metres ([w, h]) round `center`. */
  framing(center, [w, h]) {
    return { cx: center[0], cy: center[1], scale: clamp(Math.min(this.w / w, this.h / h) * 0.94, this.minScale, MAX_SCALE) };
  }
  /** Move to a camera, gliding there unless `now` (or the reader prefers less motion). */
  go({ cx, cy, scale }, now = false) {
    cancelAnimationFrame(this.anim);
    if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) { Object.assign(this, { cx, cy, scale }); this.onMove(); return; }
    const from = { cx: this.cx, cy: this.cy, scale: this.scale }, t0 = performance.now(), ms = 450;
    const step = (t) => {
      const f = Math.min(1, (t - t0) / ms), e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
      const ls = Math.log(from.scale) + (Math.log(scale) - Math.log(from.scale)) * e;
      Object.assign(this, { cx: from.cx + (cx - from.cx) * e, cy: from.cy + (cy - from.cy) * e, scale: Math.exp(ls) });
      this.onMove();
      if (f < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }
  /**
   * Follow a moving point: glide to where `where()` is (it may move during the
   * glide), at `scale`, then keep it at the centre (`lock`) until unfollowed,
   * or until the reader drags the map (onUnlock).
   */
  follow(where, scale = this.scale, now = false) {
    cancelAnimationFrame(this.anim);
    this.lock = null; this.toward = where;   // gliding to them: a drag now lets go too
    const done = () => { this.toward = null; this.lock = where; this.onMove(); };
    if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) { this.scale = scale; done(); return; }
    const from = { cx: this.cx, cy: this.cy, scale: this.scale }, t0 = performance.now(), ms = 500;
    const step = (t) => {
      const f = Math.min(1, (t - t0) / ms), e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2, to = where();
      if (!to) { done(); return; }
      this.cx = from.cx + (to[0] - from.cx) * e; this.cy = from.cy + (to[1] - from.cy) * e;
      this.scale = Math.exp(Math.log(from.scale) + (Math.log(scale) - Math.log(from.scale)) * e);
      if (f < 1) { this.onMove(); this.anim = requestAnimationFrame(step); } else done();
    };
    this.anim = requestAnimationFrame(step);
  }
  unfollow() { cancelAnimationFrame(this.anim); this.lock = this.toward = null; }
  /** Centre on the point followed, if any: called before each draw. */
  keepLocked() { const at = this.lock?.(); if (at) { this.cx = at[0]; this.cy = at[1]; } }
  // The reader moved the map: stop following.
  release() { if (this.lock || this.toward) { cancelAnimationFrame(this.anim); this.lock = this.toward = null; this.onUnlock?.(); } }
  zoomAt(factor, sx = this.w / 2, sy = this.h / 2) {
    if (this.toward) this.release();   // still gliding to someone: zooming by hand lets go
    if (this.lock) { sx = this.w / 2; sy = this.h / 2; } else cancelAnimationFrame(this.anim);   // following: zoom round them
    const before = this.toWorld([sx, sy]);
    this.scale = clamp(this.scale * factor, this.minScale, MAX_SCALE);
    const after = this.toWorld([sx, sy]);
    this.cx += before[0] - after[0]; this.cy += before[1] - after[1];
    this.byHand = true; this.onMove();
  }
  /** Move the camera so that the world point `at` lies under the screen point [sx, sy]. */
  pin(at, [sx, sy]) { this.cx = at[0] - (sx - this.w / 2) / this.scale; this.cy = at[1] + (sy - this.h / 2) / this.scale; }
  // Drag and pinch keep the place under each finger under it, as World at
  // War's map does: a finger takes hold of the place under it when the move
  // starts, both fingers of a pinch hold the place under their midpoint, and
  // when one lifts the other takes hold of the place now under it. Nothing is
  // added up move by move, so nothing can drift or jump.
  listen() {
    const c = this.canvas, pts = new Map();   // pointer id → { x, y, at }
    let moved = 0, pinch = null, wheelAt = -1e9, sideways = null, held = [0, 0];
    const mid = () => { const [a, b] = [...pts.values()]; return [(a.x + b.x) / 2, (a.y + b.y) / 2]; };
    const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    // Take hold anew from the camera as it is now (it may have glided or followed someone since).
    const grip = () => {
      for (const p of pts.values()) p.at = null;
      pinch = pts.size === 2 ? { d: spread(), scale: this.scale, at: this.toWorld(mid()) } : null;
    };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY, at: null });
      if (pts.size === 1) moved = 0;
      if (pts.size === 2) { if (this.toward) this.release(); cancelAnimationFrame(this.anim); grip(); }   // still gliding to someone: a pinch lets go
    });
    c.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      moved += Math.abs(e.offsetX - p.x) + Math.abs(e.offsetY - p.y);
      const from = [p.x, p.y];
      p.x = e.offsetX; p.y = e.offsetY;
      if (pts.size === 2 && pinch) {
        this.scale = clamp(pinch.scale * spread() / pinch.d, this.minScale, MAX_SCALE);
        if (!this.lock) this.pin(pinch.at, mid());   // following: zoom round them
        moved += 10; this.byHand = true; this.onMove(); return;
      }
      if (pts.size !== 1 || moved < 4) return;
      if (!p.at) { cancelAnimationFrame(this.anim); this.release(); p.at = this.toWorld(from); }
      this.pin(p.at, [p.x, p.y]);
      this.byHand = true; this.dragging = true; this.onMove();
    });
    const up = (e) => {
      if (!pts.delete(e.pointerId)) return;
      grip();
      if (!pts.size) setTimeout(() => { this.dragging = false; }, 0);
      if (e.type === 'pointerup' && moved < 4 && !pts.size) this.onTap?.([e.offsetX, e.offsetY]);
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      // A pinch on a trackpad comes as a wheel with ctrlKey; a mouse wheel scrolls in lines.
      let dx = e.deltaX, dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      // A swipe pans sideways or zooms, kept until it pauses, so a swipe that
      // wanders does not switch between the two. Which it is waits until the
      // swipe has gone far enough to show its direction; until then its moves
      // are saved up, then made at once.
      if (e.timeStamp - wheelAt > 200) { sideways = null; held = [0, 0]; }
      wheelAt = e.timeStamp;
      if (sideways === null) {
        held[0] += dx; held[1] += dy; [dx, dy] = held;
        if (!e.ctrlKey && Math.abs(dx) + Math.abs(dy) < 4) return;
        sideways = !e.ctrlKey && Math.abs(dx) > Math.abs(dy) * 1.5;
      }
      if (!e.ctrlKey && sideways) {
        this.release(); this.cx += dx / this.scale; this.byHand = true; this.onMove(); return;
      }
      // At most about a factor of 1.6 an event, so one big event cannot fling the zoom.
      this.zoomAt(Math.exp(clamp(-dy * (e.ctrlKey ? 0.01 : 0.0022), -0.5, 0.5)), e.offsetX, e.offsetY);
    }, { passive: false });
  }
}

/** A hill along a crest (screen points), `w` px across. */
function drawHill(ctx, pts, w, col) {
  if (w < 6) return;
  // Points along the crest, about a fifth of the width apart.
  const crest = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (w / 5)));
    for (let k = 1; k <= n; k++) crest.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  const blob = (x, y, r, color, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color},${a})`); g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };
  ctx.save();
  // Faint: a hill of a few metres; the shading only hints at it.
  const a = Math.min(0.09, 0.6 / crest.length + 0.03);
  for (const [x, y] of crest) blob(x + w * 0.14, y + w * 0.14, w * 0.5, '110,80,45', a);
  for (const [x, y] of crest) blob(x - w * 0.1, y - w * 0.1, w * 0.36, '255,252,238', a * 1.8);
  // Form lines: the outline of the crest widened, twice.
  ctx.strokeStyle = col.contour; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
  for (const k of [0.25, 0.45]) {
    const ring = outline(crest, w * k);
    ctx.globalAlpha = k < 0.4 ? 0.6 : 0.35;
    ctx.beginPath(); ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
  }
  ctx.restore();
}
/** The outline of a line widened by r on each side, with round ends. */
function outline(pts, r) {
  const left = [], right = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[Math.max(0, i - 1)], [bx, by] = pts[Math.min(n - 1, i + 1)], L = Math.hypot(bx - ax, by - ay) || 1;
    const nx = -(by - ay) / L, ny = (bx - ax) / L;
    // A gentle, fixed wobble, so the sides read as ground rather than a drawn shape (none at the ends, where the caps join).
    const ends = Math.min(1, Math.min(i, n - 1 - i) / 3), wl = 1 + ends * (0.12 * Math.sin(i * 0.9 + 1) + 0.06 * Math.sin(i * 2.3)), wr = 1 + ends * (0.1 * Math.sin(i * 0.7 + 4) + 0.07 * Math.sin(i * 1.9 + 2));
    left.push([pts[i][0] + nx * r * wl, pts[i][1] + ny * r * wl]); right.push([pts[i][0] - nx * r * wr, pts[i][1] - ny * r * wr]);
  }
  // Round ends: half circles from one side to the other, round the far side of each end.
  const cap = (c, from, to) => { const out = []; for (let k = 1; k < 12; k++) { const t = from + ((to - from) * k) / 12; out.push([c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r]); } return out; };
  const ang = (c, p) => Math.atan2(p[1] - c[1], p[0] - c[0]);
  const end = pts[n - 1], start = pts[0];
  const [ex, ey] = [end[0] - pts[n - 2][0], end[1] - pts[n - 2][1]], [sx, sy] = [pts[1][0] - start[0], pts[1][1] - start[1]];
  // Turn from the left side through the forward direction to the right side.
  const sweep = (c, a, dir) => { let d = Math.atan2(dir[1], dir[0]) - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + 2 * d; };
  const ea = ang(end, left[n - 1]), sa = ang(start, right[0]);
  return [...left, ...cap(end, ea, sweep(end, ea, [ex, ey])), ...right.slice().reverse(), ...cap(start, sa, sweep(start, sa, [-sx, -sy]))];
}

const HIDDEN_LABELS = new Set(['block', 'street', 'square', 'gate', 'church', 'castle', 'moat', 'wall', 'building', 'fence']);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let woodsPattern = null, woodsKey = '';
function woods(ctx, col) {
  const key = col.woods + col.woodsEdge;
  if (woodsKey === key) return woodsPattern;
  const p = document.createElement('canvas'); p.width = p.height = 14;
  const g = p.getContext('2d');
  g.fillStyle = col.woods; g.fillRect(0, 0, 14, 14);
  g.fillStyle = col.woodsEdge; g.globalAlpha = 0.55;
  for (const [x, y] of [[3.5, 3.5], [10.5, 10.5]]) { g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill(); }
  woodsPattern = ctx.createPattern(p, 'repeat'); woodsKey = key;
  return woodsPattern;
}

// A canvas to draw on aside (the relief over the roads), kept between frames.
let scratchCtx = null;
function scratch(w, h) {
  if (!scratchCtx) scratchCtx = document.createElement('canvas').getContext('2d');
  if (scratchCtx.canvas.width !== w || scratchCtx.canvas.height !== h) { scratchCtx.canvas.width = w; scratchCtx.canvas.height = h; }
  return scratchCtx;
}

// The box round a feature's shapes (or a contour line), once: what is off the picture, or
// smaller than a pixel on it, is not drawn.
const boxes = new WeakMap();
const boxOf = (f) => { let b = boxes.get(f); if (!b) { b = polygonsBox(f.polygons || f.lines || [f]); boxes.set(f, b); } return b; };
function onPicture(cam, f, tiny = 0) {
  const [x0, y0, x1, y1] = boxOf(f), [sx0, sy0] = cam.toScreen([x0, y1]), [sx1, sy1] = cam.toScreen([x1, y0]);
  return !(sx1 < 0 || sy1 < 0 || sx0 > cam.w || sy0 > cam.h) && (sx1 - sx0 >= tiny || sy1 - sy0 >= tiny);
}

// The hillshade halved, and halved again, once: drawn small it is copied from the nearest size,
// not shrunk from the whole picture every time.
const halves = new WeakMap();
function hillshadeAt(img, w) {
  let list = halves.get(img);
  if (!list) {
    list = [img];
    for (let k = img; k.width > 600;) { const c = document.createElement('canvas'); c.width = Math.ceil(k.width / 2); c.height = Math.ceil(k.height / 2); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(k, 0, 0, c.width, c.height); list.push(c); k = c; }
    halves.set(img, list);
  }
  let best = list[0];
  for (const c of list) if (c.width >= w) best = c;
  return best;
}

/** Draw the terrain for the camera: hillshade, contours, period features and their names. */
export function drawTerrain(ctx, cam, terrain, m, col, hillshadeImage, el) {
  ctx.fillStyle = col.land; ctx.fillRect(0, 0, cam.w, cam.h);
  drawGround(ctx, cam, terrain.ground, col, el);
  const T = (p) => cam.toScreen(p);
  const visible = (f) => f.from == null || f.from <= m ? (f.until == null || m < f.until) : false;
  const tol = 0.5 / cam.scale;   // half a pixel, in metres
  const path = (pts, close) => { ctx.beginPath(); lod(pts, tol).forEach((p, i) => { const [x, y] = T(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); if (close) ctx.closePath(); };
  const areas = (kind, fill, stroke, lw = 1) => {
    for (const f of terrain.features) {
      if (f.kind !== kind || !f.polygons || !visible(f) || !onPicture(cam, f, 0.8)) continue;
      // All the rings as one shape, filled even-odd: a ring inside another is a hole (an island in a river).
      ctx.beginPath();
      for (const ring of f.polygons) { lod(ring, tol).forEach((p, i) => { const [x, y] = T(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); }
      if (fill) { ctx.fillStyle = fill; ctx.fill('evenodd'); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    }
  };
  areas('fields', col.fields, null);
  areas('water', col.water, col.river, 1);
  // On the sea: lines of equal depth (named for their depth, "20 fathoms"), dashed, and shoals paler, with a dotted edge.
  for (const f of terrain.features) if (f.kind === 'depth' && f.lines && visible(f)) {
    ctx.strokeStyle = col.river; ctx.lineWidth = 0.8; ctx.globalAlpha = 0.5; ctx.setLineDash([5, 4]);
    for (const l of f.lines) { if (!onPicture(cam, l, 1)) continue; path(l, false); ctx.stroke(); }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  ctx.save(); ctx.globalAlpha = 0.45; areas('shoal', col.surface, null); ctx.restore();
  ctx.save(); ctx.setLineDash([1.5, 2.5]); areas('shoal', null, col.river, 1); ctx.restore();
  areas('marsh', col.water, null);
  // Marsh: short strokes like reeds over its fill.
  for (const f of terrain.features) if (f.kind === 'marsh' && visible(f) && onPicture(cam, f, 2)) for (const ring of f.polygons) {
    ctx.save(); path(ring, true); ctx.clip();
    const xs = ring.map((p) => T(p)), x0 = Math.min(...xs.map((p) => p[0])), x1 = Math.max(...xs.map((p) => p[0])), y0 = Math.min(...xs.map((p) => p[1])), y1 = Math.max(...xs.map((p) => p[1]));
    ctx.strokeStyle = col.marsh; ctx.lineWidth = 1; ctx.beginPath();
    for (let y = y0 + 3; y < y1; y += 7) for (let x = x0 + ((y / 7) % 2) * 5; x < x1; x += 10) { ctx.moveTo(x, y); ctx.lineTo(x + 5, y); }
    ctx.stroke(); ctx.restore();
  }
  // The ground: the hillshade over the fields, then contours.
  if (terrain.hillshade && hillshadeImage?.complete && hillshadeImage.naturalWidth) {
    const [x0, y1] = T(terrain.hillshade.sw), [x1, y0] = T(terrain.hillshade.ne);
    ctx.globalAlpha = col.dark ? 0.55 : 0.85;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(hillshadeAt(hillshadeImage, (x1 - x0) * (ctx.getTransform().a || 1)), x0, y0, x1 - x0, y1 - y0);
    ctx.globalAlpha = 1;
  }
  if (terrain.hillshade?.contours) {
    const step = terrain.hillshade.interval;
    ctx.strokeStyle = col.contour;
    for (const c of terrain.hillshade.contours) {
      const index = Math.round(c.elev / step) % 5 === 0;
      if (!index && cam.scale < 0.06) continue;
      ctx.lineWidth = index ? 1.1 : 0.6; ctx.globalAlpha = index ? 0.85 : 0.6;
      for (const l of c.lines) { if (!onPicture(cam, l, 1)) continue; path(l, false); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }
  // Hills drawn along their crest: lit from the north-west, in shadow to the
  // south-east, with faint form lines round them.
  for (const f of terrain.features) if (f.kind === 'hill' && f.lines && visible(f)) for (const line of f.lines) drawHill(ctx, line.map(T), (f.width || 300) * cam.scale, col);
  areas('woods', woods(ctx, col), col.woodsEdge, 1);
  areas('town', col.village, col.building, 1.2);
  areas('village', col.village, col.building, 0.8);
  // Towns and villages as they were: moats, squares and streets, the blocks of
  // houses, walls with towers and gates, castles and churches.
  const px0 = (metres, min) => Math.max(min, metres * cam.scale);
  for (const f of terrain.features) if (f.kind === 'moat' && visible(f)) {
    ctx.strokeStyle = col.water; ctx.lineWidth = px0(f.width || 12, 3); ctx.lineJoin = 'round';
    for (const l of f.lines) { path(l, false); ctx.stroke(); }
    ctx.strokeStyle = col.river; ctx.lineWidth = 0.8; for (const l of f.lines) { path(l, false); ctx.stroke(); }
  }
  areas('square', col.square, null);
  for (const f of terrain.features) if (f.kind === 'street' && visible(f)) {
    ctx.strokeStyle = col.square; ctx.lineWidth = px0(f.width || 7, 1.2); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const l of f.lines) { path(l, false); ctx.stroke(); }
  }
  // Blocks of houses: far out, a block; close in, its houses and yards (site/town.js).
  if (cam.scale > 0.35) drawHouses(ctx, cam, terrain.features, col, visible);
  else areas('block', col.roof, col.roofEdge, 0.6);
  areas('building', col.roof, col.roofEdge, 0.8);
  areas('castle', col.stone, col.ink, 1.2);
  areas('church', col.stone, col.ink, 1);
  for (const f of terrain.features) if (f.kind === 'wall' && f.lines && visible(f)) {
    const w = px0(f.width || 3, 2.2);
    ctx.strokeStyle = col.ink; ctx.lineWidth = w + 1.2; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
    for (const l of f.lines) { path(l, false); ctx.stroke(); }
    ctx.strokeStyle = col.stone; ctx.lineWidth = w;
    for (const l of f.lines) { path(l, false); ctx.stroke(); }
    // A town wall (a closed ring): round towers about every 60 m, once there is room.
    if (cam.scale > 0.25) for (const l of f.lines) {
      if (Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]) > 20) continue;
      let carry = 0;
      for (let k = 1; k < l.length; k++) {
        const [x0, y0] = T(l[k - 1]), [x1, y1] = T(l[k]), L = Math.hypot(x1 - x0, y1 - y0), gap = 60 * cam.scale;
        for (let d = carry; d < L; d += gap) { const x = x0 + ((x1 - x0) * d) / L, y = y0 + ((y1 - y0) * d) / L, r = w * 1.1; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = col.stone; ctx.fill(); ctx.strokeStyle = col.ink; ctx.lineWidth = 1; ctx.stroke(); }
        carry = (carry - L) % gap; if (carry < 0) carry += gap;
      }
    }
  }
  // Lines: streams and rivers, ditches, hedges, fences (once close enough to tell them apart) and earthworks, then roads on top.
  const lines = (f, width, color, dash = []) => {
    const thin = width < 2.5 && !dash.length;   // plain joins for thin solid lines: round ones cost much more and look the same
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineCap = thin ? 'butt' : 'round'; ctx.lineJoin = thin ? 'bevel' : 'round';
    // All of a feature's lines as one path, stroked once.
    ctx.beginPath();
    for (const l of f.lines) lod(l, tol).forEach((p, i) => { const [x, y] = T(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
    ctx.setLineDash([]); ctx.lineCap = 'round'; ctx.lineJoin = 'round';   // as the names' halos expect
  };
  const px = (metres, min) => Math.max(min, metres * cam.scale);
  for (const f of terrain.features) {
    if (!visible(f) || !f.lines || !onPicture(cam, f)) continue;
    if (f.kind === 'river') lines(f, px(f.width || 25, 2.5), col.river);
    else if (f.kind === 'stream') lines(f, px(f.width || 4, cam.scale < 0.03 ? 0.7 : 1.4), col.river);   // thinner on a map of many kilometres
    else if (f.kind === 'ditch') lines(f, px(f.width || 3, 1.2), col.river, [4, 2]);
    else if (f.kind === 'hedge') lines(f, px(f.width || 3, 1.5), col.woodsEdge, [1.5, 2.5]);
    else if (f.kind === 'fence' && cam.scale > FENCE_SCALE) lines(f, px(f.width || 1, 0.8), col.roadEdge, [3, 2]);
    else if (f.kind === 'earthwork') { lines(f, px(f.width || 8, 2.5), col.building); lines(f, px(f.width || 8, 2.5) * 0.4, col.land); }
  }
  const roads = terrain.features.filter((f) => visible(f) && f.lines && (f.kind === 'road' || f.kind === 'track') && onPicture(cam, f));
  const far = cam.scale < 0.03;   // a map of many kilometres: roads thinner, and no chevrons
  const roadWidth = (f) => px(f.width || (f.kind === 'road' ? 12 : 5), f.kind === 'road' ? (far ? 1.4 : 2.6) : (far ? 0.8 : 1.4));
  // Roads of one width in one path: the edges of them all, then the roads on top (so they join cleanly).
  const byWidth = new Map();
  for (const f of roads) { const k = `${f.kind}|${roadWidth(f)}`; if (!byWidth.has(k)) byWidth.set(k, []); byWidth.get(k).push(f); }
  const strokeAll = (fs, width, color, dash = []) => {
    // Far out, plain joins: round ones cost much more, and at a pixel or two look the same.
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.lineCap = far ? 'butt' : 'round'; ctx.lineJoin = far ? 'bevel' : 'round';
    ctx.beginPath();
    for (const f of fs) for (const l of f.lines) lod(l, tol).forEach((p, i) => { const [x, y] = T(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  };
  for (const [k, fs] of byWidth) { const [kind, w] = k.split('|'); if (kind === 'road') strokeAll(fs, +w + (far ? 1 : 2), col.roadEdge); }
  for (const [k, fs] of byWidth) { const [kind, w] = k.split('|'); strokeAll(fs, +w, col.road, kind === 'track' ? [5, 3] : []); }
  // Runways: paved strips to their width, pale with a darker edge.
  for (const f of terrain.features) if (f.kind === 'runway' && f.lines && visible(f) && onPicture(cam, f)) {
    const w = px(f.width || 45, 1.6);
    lines(f, w + 1, col.roadEdge); lines(f, w, col.road);
  }
  // Railways as on a map of the time: a dark line broken by light dashes.
  for (const f of terrain.features) if (f.kind === 'railway' && f.lines && visible(f)) {
    const w = px(f.width || 5, far ? 1.6 : 2.4);
    lines(f, w, col.ink); lines(f, w * 0.5, col.road, [w * 2.5, w * 2.5]);
  }
  // The relief over the roads as over the ground round them: a road darkens
  // where it runs down into a slope's shadow and lightens where it climbs into
  // the light. The hillshade is drawn again, only where the roads are.
  if (roads.length && !far && terrain.hillshade && hillshadeImage?.complete && hillshadeImage.naturalWidth) {
    const o = scratch(ctx.canvas.width, ctx.canvas.height);
    o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, o.canvas.width, o.canvas.height); o.setTransform(ctx.getTransform());
    o.strokeStyle = '#000'; o.lineCap = 'round'; o.lineJoin = 'round';
    for (const f of roads) { o.lineWidth = roadWidth(f); for (const l of f.lines) { o.beginPath(); lod(l, tol).forEach((p, i) => { const [x, y] = T(p); i ? o.lineTo(x, y) : o.moveTo(x, y); }); o.stroke(); } }
    const [x0, y1] = T(terrain.hillshade.sw), [x1, y0] = T(terrain.hillshade.ne);
    o.globalCompositeOperation = 'source-in'; o.globalAlpha = col.dark ? 0.6 : 0.9;
    o.drawImage(hillshadeImage, x0, y0, x1 - x0, y1 - y0);
    o.globalCompositeOperation = 'source-over'; o.globalAlpha = 1;
    // Twice: a road is pale, and once would barely show the slope.
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(o.canvas, 0, 0); ctx.drawImage(o.canvas, 0, 0); ctx.restore();
  }
  // Steep stretches marked as road maps mark them: chevrons pointing uphill,
  // one for 5-9 %, two for 9-13 %, three for steeper (tools/compile.mjs).
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const f of roads) {
    if (!f.grades || far) continue;
    const w = roadWidth(f), s = Math.max(5, Math.min(8, w * 1.1)), gap = s * 0.8, lw = Math.max(1.5, Math.min(2.2, w * 0.25));
    let last = null;
    for (const [mx, my, ux, uy, level] of f.grades) {
      const [x, y] = T([mx, my]);
      if (x < -20 || y < -20 || x > cam.w + 20 || y > cam.h + 20) continue;
      if (last && Math.hypot(x - last[0], y - last[1]) < 34) continue;   // far out, fewer
      last = [x, y];
      const dx = ux, dy = -uy;   // uphill, on screen
      ctx.beginPath();
      for (let k = 0; k < level; k++) {
        const cx = x + dx * (k - (level - 1) / 2) * gap, cy = y + dy * (k - (level - 1) / 2) * gap;
        ctx.moveTo(cx - dx * s * 0.4 - dy * s * 0.65, cy - dy * s * 0.4 + dx * s * 0.65);
        ctx.lineTo(cx + dx * s * 0.4, cy + dy * s * 0.4);
        ctx.lineTo(cx - dx * s * 0.4 + dy * s * 0.65, cy - dy * s * 0.4 - dx * s * 0.65);
      }
      ctx.strokeStyle = col.halo; ctx.lineWidth = lw + 2; ctx.stroke();
      ctx.strokeStyle = col.ink; ctx.lineWidth = lw; ctx.stroke();
    }
  }
  // Points: windmills, churches, castles, monuments.
  for (const f of terrain.features) {
    if (!f.at || !visible(f) || f.kind === 'hill' || f.kind === 'beach' || f.kind === 'sector') continue;
    const [x, y] = T(f.at);
    ctx.strokeStyle = col.ink; ctx.fillStyle = col.ink; ctx.lineWidth = 1.4;
    if (f.kind === 'windmill') {
      ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); for (const a of [0.6, 2.17, 3.74, 5.31]) { ctx.moveTo(x, y); ctx.lineTo(x + 7 * Math.cos(a), y + 7 * Math.sin(a)); } ctx.stroke();
    } else if (f.kind === 'church') {
      ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x, y + 6); ctx.moveTo(x - 4, y - 2); ctx.lineTo(x + 4, y - 2); ctx.stroke();
    } else if (f.kind === 'castle') {
      ctx.strokeRect(x - 5, y - 4, 10, 8); ctx.fillRect(x - 6, y - 6, 3, 3); ctx.fillRect(x + 3, y - 6, 3, 3);
    } else if (f.kind === 'gate') {
      ctx.fillStyle = col.stone; ctx.fillRect(x - 4.5, y - 4.5, 9, 9); ctx.lineWidth = 1.4; ctx.strokeRect(x - 4.5, y - 4.5, 9, 9);
      ctx.beginPath(); ctx.arc(x, y + 1.5, 2.2, Math.PI, 0); ctx.stroke();
    } else if (f.kind === 'strongpoint' && cam.scale > 0.012) {
      // A strongpoint of a coast's defences: a small bunker, a filled square in a ring.
      ctx.fillRect(x - 2.5, y - 2.5, 5, 5); ctx.lineWidth = 1; ctx.strokeRect(x - 4.5, y - 4.5, 9, 9);
    } else if (f.kind === 'battery' && cam.scale > 0.008) {
      // A battery of guns: a ring round a dot, with a barrel pointing out.
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
    } else if (f.kind === 'monument') {
      ctx.beginPath(); ctx.moveTo(x - 3, y + 4); ctx.lineTo(x - 1.5, y - 6); ctx.lineTo(x + 1.5, y - 6); ctx.lineTo(x + 3, y + 4); ctx.closePath(); ctx.fill();
    }
  }
}

/**
 * The names on the map, with a halo; small things only once zoomed in. A
 * settlement drawn from blocks is named at their middle. `which` is 'places'
 * (towns and villages, drawn before the units' names) or 'rest' (drawn after,
 * where they do not cover a unit or its name); `taken` holds the boxes in use.
 */
export function drawTerrainLabels(ctx, cam, terrain, m, col, which, taken = [], mentioned = new Set()) {
  const T = (p) => cam.toScreen(p);
  const visible = (f) => f.from == null || f.from <= m ? (f.until == null || m < f.until) : false;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const named = new Set(terrain.features.filter((f) => f.kind === 'town' || f.kind === 'village').map((f) => f.name));
  const places = new Map();
  for (const f of terrain.features) if (f.kind === 'block' && f.settlement && !named.has(f.settlement)) {
    const e = places.get(f.settlement) || { x: 0, y: 0, n: 0, big: false };
    for (const p of f.polygons[0]) { e.x += p[0]; e.y += p[1]; e.n++; }
    places.set(f.settlement, e);
  }
  const blockCount = new Map();
  for (const f of terrain.features) if (f.kind === 'block' && f.settlement) blockCount.set(f.settlement, (blockCount.get(f.settlement) || 0) + 1);
  const labels = [...terrain.features];
  // Named woods, ponds and wet ground, and the areas given a label (a canal's banks).
  for (const a of terrain.ground?.areas || []) if (a.label) { const r = a.polygons[0]; labels.push({ kind: a.kind === 'meadow' ? 'stream' : a.kind, name: a.label, label: r[Math.floor(r.length / 4)] }); }
  for (const [name, e] of places) labels.push({ kind: blockCount.get(name) > 12 ? 'town' : 'village', name, label: [e.x / e.n, e.y / e.n] });
  const done = new Set();
  for (const f of labels) {
    // The places the moment names come first, whatever the zoom; they are not drawn again after.
    const told = mentioned.has(f.name);
    if (told !== (which === 'mentioned') || !f.name || !visible(f) || done.has(f.name)) continue;
    if (f.kind === 'fence' && cam.scale <= FENCE_SCALE) continue;
    if (!told) {
      // Inside towns only the town's name.
      if (HIDDEN_LABELS.has(f.kind) || f.named === false) continue;
      const place = f.kind === 'town' || f.kind === 'village';
      if ((which === 'places') !== place) continue;
      const big = f.kind === 'town' || f.kind === 'hill' || f.kind === 'river' || f.kind === 'beach' || f.kind === 'depth' || f.kind === 'shoal' || f.kind === 'cape' || f.kind === 'island';
      if (f.kind === 'sector' && cam.scale < 0.04) continue;   // a beach's sectors once its beach fills the map
      if (!big && cam.scale < 0.12 && f.kind !== 'village' && f.kind !== 'sector') continue;
      if (f.kind === 'village' && cam.scale < 0.025) continue;   // on a map of many kilometres, only the towns
    }
    let at;
    if (f.label) at = T(f.label);
    else if (f.at) at = T(f.at);
    else if (f.polygons) { const r = f.polygons[0], s = r.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]); at = T([s[0] / r.length, s[1] / r.length]); }
    else { const l = f.lines[0]; at = T(l[Math.floor(l.length * (f.kind === 'road' ? 0.3 : 0.5))]); }   // a road's name out on the open road, not in a town
    if (f.at && f.kind !== 'hill' && f.kind !== 'beach' && f.kind !== 'sector' && f.kind !== 'island') at = [at[0], at[1] + 12];
    if (at[0] < -50 || at[0] > cam.w + 50 || at[1] < -20 || at[1] > cam.h + 20) continue;
    const size = f.kind === 'beach' ? 16 : f.kind === 'town' || f.kind === 'island' ? 14 : f.kind === 'sector' ? 11 : 12, weight = f.kind === 'town' || f.kind === 'beach' || f.kind === 'island' ? 600 : 500;
    ctx.font = `${weight} ${size}px ${col.body}`;
    const tw = ctx.measureText(f.name).width, box = [at[0] - tw / 2 - 2, at[1] - 8, at[0] + tw / 2 + 2, at[1] + 8];
    if (!told && taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    taken.push(box); done.add(f.name);
    const italic = f.kind === 'hill' || f.kind === 'stream' || f.kind === 'river' || f.kind === 'depth' || f.kind === 'shoal' || f.kind === 'cape' || f.kind === 'woods' || f.kind === 'marsh' || f.kind === 'ditch' || f.kind === 'beach' || f.kind === 'sector';
    ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${italic ? col.display : col.body}`;
    ctx.strokeStyle = col.halo; ctx.lineWidth = 3; ctx.strokeText(f.name, at[0], at[1]);
    ctx.fillStyle = f.kind === 'stream' || f.kind === 'river' || f.kind === 'ditch' || f.kind === 'depth' || f.kind === 'shoal' ? col.river : col.muted;
    if (f.kind === 'town' || f.kind === 'village' || f.kind === 'beach' || f.kind === 'island' || told) ctx.fillStyle = col.ink;
    ctx.fillText(f.name, at[0], at[1]);
  }
}

/** A place picked from the text, outlined on the map in the accent colour; `a` fades it (0 to 1). */
export function drawPlaceMark(ctx, cam, terrain, place, a, col) {
  const T = (p) => cam.toScreen(p);
  ctx.save();
  ctx.globalAlpha = a; ctx.strokeStyle = col.accent; ctx.fillStyle = col.accent; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const shapes = [...place.features.map((i) => terrain.features[i]), ...place.areas.map((i) => terrain.ground.areas[i])];
  for (const f of shapes) {
    if (f.polygons) for (const ring of f.polygons) {
      ctx.beginPath(); ring.forEach((p, k) => { const [x, y] = T(p); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath();
      ctx.globalAlpha = a * 0.12; ctx.fill(); ctx.globalAlpha = a; ctx.lineWidth = 2.5; ctx.stroke();
    } else if (f.lines) for (const line of f.lines) {
      ctx.beginPath(); line.forEach((p, k) => { const [x, y] = T(p); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.globalAlpha = a * 0.35; ctx.lineWidth = 9; ctx.stroke();
    } else if (f.at) {
      const [x, y] = T(f.at);
      ctx.globalAlpha = a; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.stroke();
    }
  }
  // A small place (a redoubt, a church) may lie under the units: a ring round it as well.
  const [x0, y1] = T([place.box[0], place.box[1]]), [x1, y0] = T([place.box[2], place.box[3]]);
  const r = Math.hypot(x1 - x0, y1 - y0) / 2;
  if (r < 30 && !shapes.every((f) => f.at)) {
    ctx.globalAlpha = a; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc((x0 + x1) / 2, (y0 + y1) / 2, Math.max(22, r + 12), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

/** A scale bar for the camera: a round length about 100 px long. */
export function scaleBar(cam) {
  const target = 100 / cam.scale;
  const nice = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000, 200000].find((n) => n >= target * 0.6) || 200000;
  return { px: nice * cam.scale, label: nice >= 1000 ? `${nice / 1000} km` : `${nice} m` };
}

/**
 * The terrain drawn once into a picture a margin larger than the map, and
 * copied from it while time runs or the map is dragged: it changes only when
 * the zoom does, a feature comes or goes with the time, or the colours change.
 * While the zoom is changing (a wheel, a pinch, a glide) the picture is
 * stretched, and drawn afresh, sharp, once the zoom has stood still a moment.
 */
export class TerrainLayer {
  constructor(onIdle) {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.key = ''; this.view = null; this.drawnAt = 0; this.timer = 0; this.onIdle = onIdle;
  }
  draw(ctx, cam, terrain, m, col, hillshade, el, version) {
    const M = 160, dpr = window.devicePixelRatio || 1, W = cam.w + 2 * M, H = cam.h + 2 * M;
    // What the picture depends on besides the view.
    let shown = '';
    for (const f of terrain.features) if (f.from != null || f.until != null) shown += (f.from == null || f.from <= m) && (f.until == null || m < f.until) ? '1' : '0';
    const key = `${W}x${H}@${dpr}|${version}|${hillshade?.complete ? 1 : 0}|${shown}`;
    const v = this.view, now = performance.now();
    const fresh = () => {
      if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) { this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(H * dpr); }
      const g = this.ctx;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const c = { w: W, h: H, scale: cam.scale, cx: cam.cx, cy: cam.cy };
      c.toScreen = ([x, y]) => [W / 2 + (x - c.cx) * c.scale, H / 2 - (y - c.cy) * c.scale];
      c.toWorld = ([sx, sy]) => [c.cx + (sx - W / 2) / c.scale, c.cy - (sy - H / 2) / c.scale];
      drawTerrain(g, c, terrain, m, col, hillshade, el);
      this.key = key; this.view = { cx: cam.cx, cy: cam.cy, scale: cam.scale }; this.drawnAt = now;
    };
    if (!v || key !== this.key) fresh();
    else if (v.scale !== cam.scale) {
      if (now - this.drawnAt < 250 || this.stretching) {
        // Zooming: stretch the picture, and draw it afresh when the zoom rests.
        this.stretching = true;
        const f = cam.scale / v.scale;
        ctx.fillStyle = col.land; ctx.fillRect(0, 0, cam.w, cam.h);
        ctx.drawImage(this.canvas, cam.w / 2 + (v.cx - cam.cx) * cam.scale - (W / 2) * f, cam.h / 2 + (cam.cy - v.cy) * cam.scale - (H / 2) * f, W * f, H * f);
        // Only a change of zoom puts the fresh picture off: while the battle plays
        // the map is drawn every frame, and those draws must not hold it back.
        if (cam.scale !== this.stretchedAt) {
          this.stretchedAt = cam.scale;
          clearTimeout(this.timer);
          this.timer = setTimeout(() => { this.stretching = false; this.stretchedAt = null; this.view = null; this.onIdle(); }, 160);
        }
        return;
      }
      fresh();
    } else if (Math.abs((v.cx - cam.cx) * cam.scale) > M || Math.abs((v.cy - cam.cy) * cam.scale) > M) fresh();
    const w = this.view;
    ctx.drawImage(this.canvas, -M + (w.cx - cam.cx) * cam.scale, -M + (cam.cy - w.cy) * cam.scale, W, H);
  }
}
