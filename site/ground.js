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
    ctx.beginPath();
    for (const ring of a.polygons) ring.forEach((p, i) => { const [x, y] = cam.toScreen(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.fillStyle = pattern(ctx, a.kind, cam, el, col.dark); ctx.fill('evenodd');
  }
  return true;
}

const insideRing = ([x, y], ring) => {
  let c = false;
  for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [xa, ya] = ring[a], [xb, yb] = ring[b];
    if ((ya > y) !== (yb > y) && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) c = !c;
  }
  return c;
};
export const insidePolygons = (pt, polygons) => polygons.some((ring) => insideRing(pt, ring));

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
