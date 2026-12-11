// The ground under the feet and hooves (battle.yaml terrain.ground): what most
// of the field was, and the areas that differed, each kind drawn with its own
// texture (strips and furrows for ploughland, short stalks for stubble, tufts
// for meadow…) in the colours of style.css (--ground-<kind>, and -mark for the
// texture). Textures stay put on the ground as the map moves.
import { GROUND_KINDS } from './lists.js';

const SIZE = 48;   // px: one tile of a texture
const cache = new Map();

/** A texture tile for a kind, in the theme's colours. */
function tile(kind, fill, mark) {
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  const g = c.getContext('2d');
  g.fillStyle = fill; g.fillRect(0, 0, SIZE, SIZE);
  g.strokeStyle = mark; g.fillStyle = mark; g.lineWidth = 1; g.lineCap = 'round';
  // A fixed pseudo-random sequence, so tiles look the same every time.
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  if (kind === 'ploughland' || kind === 'winter-grain' || kind === 'fallow') {
    // Strips of an open field, a little different in tone, with furrows along them.
    for (let x = 0; x < SIZE; x += 12) { g.globalAlpha = 0.10 + rnd() * 0.12; g.fillRect(x, 0, 12, SIZE); }
    g.globalAlpha = kind === 'fallow' ? 0.22 : 0.35;
    const step = kind === 'ploughland' ? 3 : 4;
    for (let x = 1; x < SIZE; x += step) { if (kind === 'fallow' && rnd() < 0.5) continue; line(x + 0.5, 0, x + 0.5, SIZE); }
    if (kind === 'winter-grain') { g.globalAlpha = 0.5; for (let k = 0; k < 40; k++) { const x = Math.floor(rnd() * 12) * 4 + 1.5, y = rnd() * SIZE; line(x, y, x, y - 2); } }
  } else if (kind === 'stubble') {
    for (let x = 0; x < SIZE; x += 12) { g.globalAlpha = 0.08 + rnd() * 0.1; g.fillRect(x, 0, 12, SIZE); }
    g.globalAlpha = 0.4;
    for (let x = 2; x < SIZE; x += 4) for (let y = 1 + (x % 8) / 2; y < SIZE; y += 4) line(x, y, x + 0.6, y - 1.8);
  } else if (kind === 'meadow' || kind === 'pasture' || kind === 'heath') {
    g.globalAlpha = 0.6;
    const n = kind === 'meadow' ? 26 : 16;
    for (let k = 0; k < n; k++) {
      const x = rnd() * SIZE, y = rnd() * SIZE;
      if (kind === 'heath') { g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill(); }
      else { line(x - 1.5, y, x - 2.5, y - 2.5); line(x, y, x, y - 3); line(x + 1.5, y, x + 2.5, y - 2.5); }
    }
  } else if (kind === 'marsh') {
    g.globalAlpha = 0.6;
    for (let y = 4; y < SIZE; y += 8) for (let x = (y % 16 ? 6 : 0); x < SIZE; x += 12) { line(x, y, x + 6, y); line(x + 3, y, x + 3, y - 3); }
  } else if (kind === 'gardens') {
    g.globalAlpha = 0.55;
    for (let x = 0; x <= SIZE; x += 16) line(x + 0.5, 0, x + 0.5, SIZE);
    for (let y = 0; y <= SIZE; y += 12) line(0, y + 0.5, SIZE, y + 0.5);
    g.globalAlpha = 0.45; for (let k = 0; k < 10; k++) { g.beginPath(); g.arc(rnd() * SIZE, rnd() * SIZE, 1.8, 0, Math.PI * 2); g.fill(); }
  } else if (kind === 'woods') {
    g.globalAlpha = 0.55;
    for (const [x, y] of [[8, 8], [32, 14], [20, 30], [42, 38], [6, 40]]) { g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); }
  } else if (kind === 'pond') {
    g.globalAlpha = 0.45;
    for (let y = 6; y < SIZE; y += 12) for (let x = (y % 24 ? 8 : 0); x < SIZE; x += 16) { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 3, y - 2, x + 6, y); g.stroke(); }
  } else if (kind === 'sand') {
    g.globalAlpha = 0.5;
    for (let k = 0; k < 70; k++) g.fillRect(rnd() * SIZE, rnd() * SIZE, 1, 1);
  } else if (kind === 'camp') {
    // Tents in rows, each a small ridge tent seen from above: a peak line with its two slopes.
    g.globalAlpha = 0.6;
    for (let y = 6; y < SIZE; y += 12) for (let x = (y % 24 === 6 ? 4 : 10); x < SIZE; x += 12) {
      g.beginPath(); g.moveTo(x, y + 3); g.lineTo(x + 3, y - 2); g.lineTo(x + 6, y + 3); g.closePath(); g.globalAlpha = 0.25; g.fill(); g.globalAlpha = 0.6; g.stroke();
    }
  } else if (kind === 'vineyard') {
    g.globalAlpha = 0.6;
    for (let x = 3; x < SIZE; x += 6) for (let y = 3; y < SIZE; y += 6) { g.beginPath(); g.arc(x, y, 0.9, 0, Math.PI * 2); g.fill(); }
  }
  return c;
}

/** The pattern for a kind, anchored to the ground so it does not swim as the map moves. */
function pattern(ctx, kind, cam, el, dark) {
  const key = `${kind}:${dark}`;
  if (!cache.has(key)) {
    const cs = getComputedStyle(el);
    cache.set(key, ctx.createPattern(tile(kind, cs.getPropertyValue(`--ground-${kind}`).trim(), cs.getPropertyValue(`--ground-${kind}-mark`).trim()), 'repeat'));
  }
  const p = cache.get(key), [ox, oy] = cam.toScreen([0, 0]);
  p.setTransform(new DOMMatrix([1, 0, 0, 1, ((ox % SIZE) + SIZE) % SIZE, ((oy % SIZE) + SIZE) % SIZE]));
  return p;
}

/** Fill the ground: the default kind everywhere, then the areas that differ. */
export function drawGround(ctx, cam, ground, col, el) {
  if (!ground?.default && !ground?.areas?.length) return false;
  if (ground.default) { ctx.fillStyle = pattern(ctx, ground.default.kind, cam, el, col.dark); ctx.fillRect(0, 0, cam.w, cam.h); }
  for (const a of ground.areas) {
    const [x0, y0, x1, y1] = polygonsBox(a.polygons), [sx0, sy0] = cam.toScreen([x0, y1]), [sx1, sy1] = cam.toScreen([x1, y0]);
    if (sx1 < 0 || sy1 < 0 || sx0 > cam.w || sy0 > cam.h) continue;   // off the picture
    ctx.beginPath();
    for (const ring of a.polygons) ring.forEach((p, i) => { const [x, y] = cam.toScreen(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.fillStyle = pattern(ctx, a.kind, cam, el, col.dark); ctx.fill('evenodd');
    if (a.kind === 'woods') drawTrees(ctx, cam, a);
  }
  return true;
}

// Woods as a canopy of crowns: on a grid fixed to the ground (so they stay put
// as the map moves), each crown a little different in place, size and green,
// lit from the north-west with its shadow to the south-east; the edge darker.
const CROWN_M = 9;   // metres between trees in a wood
const GREENS = ['#5f7f4c', '#6c8a55', '#56763f', '#7a9660', '#4f6e3d'];
const rand = (i, j, k) => { let h = (i * 374761393 + j * 668265263 + k * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function drawTrees(ctx, cam, area) {
  const step = Math.max(CROWN_M, 3.2 / cam.scale);   // never closer than about 3 px apart
  const px = step * cam.scale;
  let [x0, y0, x1, y1] = polygonsBox(area.polygons);
  // Only what is on screen.
  const [wx0, wy1] = cam.toWorld ? cam.toWorld([0, 0]) : [x0, y1], [wx1, wy0] = cam.toWorld ? cam.toWorld([cam.w, cam.h]) : [x1, y0];
  x0 = Math.max(x0, wx0 - step); x1 = Math.min(x1, wx1 + step); y0 = Math.max(y0, wy0 - step); y1 = Math.min(y1, wy1 + step);
  if (x0 > x1 || y0 > y1) return;
  const trees = [];
  for (let i = Math.floor(x0 / step); i <= Math.ceil(x1 / step); i++) for (let j = Math.floor(y0 / step); j <= Math.ceil(y1 / step); j++) {
    const x = (i + rand(i, j, 1) * 0.8) * step, y = (j + rand(i, j, 2) * 0.8) * step;
    if (!insidePolygons([x, y], area.polygons)) continue;
    trees.push([x, y, 0.5 + rand(i, j, 3) * 0.35, Math.floor(rand(i, j, 4) * GREENS.length)]);
  }
  const r0 = px * 0.62;
  ctx.save();
  // Shadows first, then crowns, then their lit sides, so neighbours overlap like a canopy.
  ctx.fillStyle = 'rgba(35,45,25,0.28)';
  for (const [x, y, k] of trees) { const [sx, sy] = cam.toScreen([x, y]); ctx.beginPath(); ctx.arc(sx + r0 * 0.3, sy + r0 * 0.35, r0 * (k + 0.45), 0, Math.PI * 2); ctx.fill(); }
  for (const [x, y, k, g] of trees) { const [sx, sy] = cam.toScreen([x, y]); ctx.fillStyle = GREENS[g]; ctx.beginPath(); ctx.arc(sx, sy, r0 * (k + 0.4), 0, Math.PI * 2); ctx.fill(); }
  if (px > 6) {
    ctx.fillStyle = 'rgba(214,230,180,0.35)';
    for (const [x, y, k] of trees) { const [sx, sy] = cam.toScreen([x, y]); ctx.beginPath(); ctx.arc(sx - r0 * 0.25, sy - r0 * 0.28, r0 * (k + 0.4) * 0.5, 0, Math.PI * 2); ctx.fill(); }
  }
  // The edge of the wood.
  ctx.strokeStyle = 'rgba(60,80,45,0.55)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (const ring of area.polygons) ring.forEach((p, i) => { const [x, y] = cam.toScreen(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.closePath(); ctx.stroke();
  ctx.restore();
}

// Each outline's edges sorted into bands of height, made once per outline, so
// a point is tested only against the edges at its height: a wood is tested
// for every tree it might hold.
const BAND = 40;   // metres
const bands = new WeakMap();   // polygons → { box, rows: Map(band → [xa, ya, xb, yb, …]) }
function edgeBands(polygons) {
  let e = bands.get(polygons);
  if (e) return e;
  const rows = new Map(), box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of polygons) for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [xa, ya] = ring[a], [xb, yb] = ring[b];
    box[0] = Math.min(box[0], xa); box[1] = Math.min(box[1], ya); box[2] = Math.max(box[2], xa); box[3] = Math.max(box[3], ya);
    if (ya === yb) continue;   // never crossed by a level ray
    for (let i = Math.floor(Math.min(ya, yb) / BAND), hi = Math.floor(Math.max(ya, yb) / BAND); i <= hi; i++) {
      let row = rows.get(i);
      if (!row) rows.set(i, (row = []));
      row.push(xa, ya, xb, yb);
    }
  }
  bands.set(polygons, (e = { box, rows }));
  return e;
}
/** The box round an outline's rings: [x0, y0, x1, y1] in metres. */
export const polygonsBox = (polygons) => edgeBands(polygons).box;
/** Inside the rings taken even-odd, as they are filled: a ring inside another is a hole. */
export function insidePolygons([x, y], polygons) {
  const row = edgeBands(polygons).rows.get(Math.floor(y / BAND));
  if (!row) return false;
  let c = false;
  for (let i = 0; i < row.length; i += 4) {
    const xa = row[i], ya = row[i + 1], xb = row[i + 2], yb = row[i + 3];
    if ((ya > y) !== (yb > y) && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) c = !c;
  }
  return c;
}

/** What the ground is at a point (metres): the topmost area there, else the default. */
export function groundAt(ground, pt) {
  for (let i = ground.areas.length - 1; i >= 0; i--) if (insidePolygons(pt, ground.areas[i].polygons)) return ground.areas[i];
  return ground.default;
}

/** A key swatch for a ground kind: a small canvas tile as a data URL. */
export function groundSwatch(kind, el) {
  const cs = getComputedStyle(el);
  return tile(kind, cs.getPropertyValue(`--ground-${kind}`).trim(), cs.getPropertyValue(`--ground-${kind}-mark`).trim()).toDataURL();
}
export const groundName = (kind) => GROUND_KINDS[kind]?.name || kind;
export function clearGroundCache() { cache.clear(); }
