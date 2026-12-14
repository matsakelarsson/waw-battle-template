// Estimates the battlefield's ground as it was at the time of the battle, and
// draws it as a hillshade image and contour lines for the area of battle.yaml's
// view (and a margin round it).
//
//   node tools/terrain.mjs [--margin 0.25] [--res 15]
//
// The margin is terrain.relief.margin and the metres per pixel
// terrain.relief.resolution_m if battle.yaml gives them; --margin and --res override them.
//
// Today's ground is not drawn: it has railway embankments, spoil heaps,
// buildings and roads in it. What is kept of it is only the broad lie of the
// land, which centuries hardly change: today's elevation smoothed over
// terrain.relief.base_smoothing_m, leaving out the areas listed under
// terrain.relief.exclude (modern works; they are filled in from the ground
// round them). On that go the landforms the sources tell of
// (terrain.relief.landforms: hills, ridges, valleys, banks), each with its
// source, or marked as an estimate and why. README.md, "Terrain".
//
// Elevation: terrain.relief.elevation's grid where it reaches (a better local
// model, such as a national lidar terrain model: README, "Terrain"), and
// Copernicus GLO-30 (30 m) elsewhere, from the open bucket on AWS
// (https://registry.opendata.aws/copernicus-dem/), © DLR e.V. 2010-2014 and
// © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the
// European Union and ESA; all rights reserved. Downloads are cached in
// .terrain-cache/ (not in git). Writes terrain/hillshade.png (shadow and
// light, both see-through, so it suits light and dark maps) and
// terrain/terrain.json (bbox, lowest and highest ground, contours, method).
// A flat plain gets its relief exaggerated so that low rises still show; the
// factor is in terrain.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync, createWriteStream, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import YAML from 'yaml';
import { fromFile } from 'geotiff';
import { contours as d3contours } from 'd3-contour';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : dflt; };
const battle = YAML.parse(await readFile(join(ROOT, 'battle.yaml'), 'utf8'));
const R = battle.terrain?.relief;
const RES = arg('res', R?.resolution_m ?? 15);   // metres per pixel of the outputs
const MARGIN = arg('margin', R?.margin ?? 0.25);   // of the view's size, on each side: one share, or [across, up and down]
const [MX, MY] = Array.isArray(MARGIN) ? MARGIN : [MARGIN, MARGIN];
if (!R || !(R.base_smoothing_m > 0)) {
  console.error('battle.yaml: terrain.relief needs base_smoothing_m (and exclude, landforms): README.md, "Terrain". Today\'s raw elevation is never drawn.');
  process.exit(1);
}
const [lon0, lat0] = battle.view.center, [wKm, hKm] = battle.view.size_km;
const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
const halfW = (wKm * 1000 * (1 + 2 * MX)) / 2, halfH = (hKm * 1000 * (1 + 2 * MY)) / 2;
const bbox = [lon0 - halfW / kx, lat0 - halfH / ky, lon0 + halfW / kx, lat0 + halfH / ky].map((n) => Math.round(n * 1e5) / 1e5);
const W = Math.round((2 * halfW) / RES), H = Math.round((2 * halfH) / RES);

// The 1° tiles the area touches. Across the 180° meridian the battle's
// longitudes run on past it (-180.5 for 179.5° E): a tile is named for its
// longitude brought back within ±180, and placed where the battle's run.
const wrap = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;
const tileName = (lat, lon) => {
  lon = wrap(lon);
  const ns = lat >= 0 ? 'N' : 'S', ew = lon >= 0 ? 'E' : 'W';
  return `Copernicus_DSM_COG_10_${ns}${String(Math.abs(lat)).padStart(2, '0')}_00_${ew}${String(Math.abs(lon)).padStart(3, '0')}_00_DEM`;
};
const cache = join(ROOT, '.terrain-cache');
await mkdir(cache, { recursive: true });
const tiles = [];
for (let lat = Math.floor(bbox[1]); lat <= Math.floor(bbox[3]); lat++) {
  for (let lon = Math.floor(bbox[0]); lon <= Math.floor(bbox[2]); lon++) {
    const name = tileName(lat, lon), file = join(cache, `${name}.tif`), sea = join(cache, `${name}.sea`);
    // A tile of open sea has no file in the bucket: its ground is sea level.
    if (existsSync(sea)) { tiles.push({ sea: true, w: lon, s: lat, e: lon + 1, n: lat + 1 }); continue; }
    if (!existsSync(file)) {
      const url = `https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`;
      console.log(`downloading ${url}`);
      const res = await fetch(url);
      if (res.status === 403 || res.status === 404) { console.log(`  no tile: open sea`); await writeFile(sea, ''); tiles.push({ sea: true, w: lon, s: lat, e: lon + 1, n: lat + 1 }); continue; }
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
    }
    const image = await (await fromFile(file)).getImage();
    const [w, s, e, n] = image.getBoundingBox(), shift = lon - wrap(lon);
    tiles.push({ image, w: w + shift, s, e: e + shift, n, width: image.getWidth(), height: image.getHeight() });
  }
}

// Read each tile's part of the area once, then sample the grid bilinearly.
for (const t of tiles) {
  if (t.sea) continue;
  const px = (lon) => ((lon - t.w) / (t.e - t.w)) * t.width, py = (lat) => ((t.n - lat) / (t.n - t.s)) * t.height;
  t.x0 = Math.max(0, Math.floor(px(bbox[0])) - 1); t.x1 = Math.min(t.width, Math.ceil(px(bbox[2])) + 2);
  t.y0 = Math.max(0, Math.floor(py(bbox[3])) - 1); t.y1 = Math.min(t.height, Math.ceil(py(bbox[1])) + 2);
  if (t.x1 <= t.x0 || t.y1 <= t.y0) { t.data = null; continue; }
  [t.data] = await t.image.readRasters({ window: [t.x0, t.y0, t.x1, t.y1] });
  t.ww = t.x1 - t.x0; t.px = px; t.py = py;
}
// terrain.relief.elevation.grid: <path>.json ({ w, s, e, n, nx, ny }, a lon/lat
// grid whose first row is the north edge) beside <path>.bin (nx × ny
// little-endian 32-bit floats, metres; cell centres at the middle of each cell).
const E = R.elevation;
if (E && !(E.grid && E.source)) { console.error('terrain.relief.elevation needs grid and source: README.md, "Terrain"'); process.exit(1); }
const local = E ? (() => {
  const meta = JSON.parse(readFileSync(join(ROOT, `${E.grid}.json`), 'utf8')), buf = readFileSync(join(ROOT, `${E.grid}.bin`));
  if (buf.length !== meta.nx * meta.ny * 4) throw new Error(`${E.grid}.bin: expected ${meta.nx}×${meta.ny} floats`);
  return { ...meta, data: new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4) };
})() : null;
let fromGrid = 0, fromTiles = 0;
function gridHeight(lon, lat) {
  const g = local, x = ((lon - g.w) / (g.e - g.w)) * g.nx - 0.5, y = ((g.n - lat) / (g.n - g.s)) * g.ny - 0.5;
  if (x < 0 || y < 0 || x > g.nx - 1 || y > g.ny - 1) return NaN;
  const i = Math.min(g.nx - 2, Math.floor(x)), j = Math.min(g.ny - 2, Math.floor(y)), u = x - i, v = y - j, at = (a, b) => g.data[b * g.nx + a];
  return at(i, j) * (1 - u) * (1 - v) + at(i + 1, j) * u * (1 - v) + at(i, j + 1) * (1 - u) * v + at(i + 1, j + 1) * u * v;
}
function height(lon, lat) {
  if (local) { const v = gridHeight(lon, lat); if (Number.isFinite(v)) { fromGrid++; return v; } }
  fromTiles++;
  const t = tiles.find((q) => (q.data || q.sea) && lon >= q.w && lon < q.e && lat > q.s && lat <= q.n);
  if (!t) return NaN;
  if (t.sea) return 0;
  const x = t.px(lon) - t.x0 - 0.5, y = t.py(lat) - t.y0 - 0.5;
  const x0 = Math.max(0, Math.min(t.ww - 2, Math.floor(x))), y0 = Math.max(0, Math.min(t.y1 - t.y0 - 2, Math.floor(y)));
  const fx = Math.min(1, Math.max(0, x - x0)), fy = Math.min(1, Math.max(0, y - y0));
  const at = (i, j) => t.data[j * t.ww + i];
  return at(x0, y0) * (1 - fx) * (1 - fy) + at(x0 + 1, y0) * fx * (1 - fy) + at(x0, y0 + 1) * (1 - fx) * fy + at(x0 + 1, y0 + 1) * fx * fy;
}
const z = new Float32Array(W * H);
let min = Infinity, max = -Infinity;
for (let j = 0; j < H; j++) {
  const lat = bbox[3] - ((j + 0.5) / H) * (bbox[3] - bbox[1]);
  for (let i = 0; i < W; i++) {
    const v = height(bbox[0] + ((i + 0.5) / W) * (bbox[2] - bbox[0]), lat);
    z[j * W + i] = v;
    if (v < min) min = v; if (v > max) max = v;
  }
}

// The estimate. Pixel centres in metres east and north of the view's centre.
const mx = (i) => (bbox[0] + ((i + 0.5) / W) * (bbox[2] - bbox[0]) - lon0) * kx;
const my = (j) => (bbox[3] - ((j + 0.5) / H) * (bbox[3] - bbox[1]) - lat0) * ky;
const toM = ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * ky];
const inside = (x, y, ring) => {
  let c = false;
  for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [xa, ya] = ring[a], [xb, yb] = ring[b];
    if ((ya > y) !== (yb > y) && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) c = !c;
  }
  return c;
};
// 1. Leave out modern works.
const keep = new Float32Array(W * H).fill(1);
// An area is a polygon; a road, railway or tree-lined stream a line with a width_m.
const excluded = (R.exclude || []).map((e) => (e.polygon ? { ring: e.polygon.map(toM) } : { line: e.line.map(toM), half: (e.width_m || 30) / 2 }));
for (const e of excluded) {
  const pts = e.ring || e.line, pad = e.half || 0;
  e.box = [Math.min(...pts.map((p) => p[0])) - pad, Math.min(...pts.map((p) => p[1])) - pad, Math.max(...pts.map((p) => p[0])) + pad, Math.max(...pts.map((p) => p[1])) + pad];
}
const segDistance = (x, y, line) => {
  let best = Infinity;
  for (let k = 1; k < line.length; k++) {
    const [x0, y0] = line[k - 1], [x1, y1] = line[k], dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(x - x0 - t * dx, y - y0 - t * dy));
  }
  return best;
};
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  if (!Number.isFinite(z[j * W + i])) { keep[j * W + i] = 0; continue; }
  const x = mx(i), y = my(j);
  if (excluded.some((e) => x >= e.box[0] && x <= e.box[2] && y >= e.box[1] && y <= e.box[3] && (e.ring ? inside(x, y, e.ring) : segDistance(x, y, e.line) <= e.half))) keep[j * W + i] = 0;
}
// 2. The broad lie of the land: a Gaussian blur (three box blurs) of what is
// kept, divided by the blur of the mask, so excluded areas fill from round them.
function blur(src, sigma) {
  const r = Math.max(1, Math.round(Math.sqrt((12 * sigma * sigma) / 3 + 1) / 2));
  let a = Float32Array.from(src), b = new Float32Array(W * H);
  const pass = (from, to, horizontal) => {
    const n = horizontal ? W : H, m = horizontal ? H : W;
    for (let q = 0; q < m; q++) {
      const at = (k) => (horizontal ? q * W + Math.max(0, Math.min(n - 1, k)) : Math.max(0, Math.min(n - 1, k)) * W + q);
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += from[at(k)];
      for (let k = 0; k < n; k++) {
        to[horizontal ? q * W + k : k * W + q] = sum / (2 * r + 1);
        sum += from[at(k + r + 1)] - from[at(k - r)];
      }
    }
  };
  for (let k = 0; k < 3; k++) { pass(a, b, true); pass(b, a, false); }
  return a;
}
const sigma = R.base_smoothing_m / RES;
const kept = z.map((v, k) => (keep[k] ? v : 0));
const num = blur(kept, sigma), den = blur(keep, sigma);
const base = new Float32Array(W * H);
for (let k = 0; k < W * H; k++) base[k] = den[k] > 0.05 ? num[k] / den[k] : NaN;
// An excluded area wider than the blur reaches (a long island, a large quarry)
// fills from wider and wider round it, until every pixel has ground.
for (let f = 3; f <= 729 && base.some((v) => Number.isNaN(v)); f *= 3) {
  const n = blur(kept, sigma * f), d = blur(keep, sigma * f);
  for (let k = 0; k < W * H; k++) if (Number.isNaN(base[k]) && d[k] > 0.01) base[k] = n[k] / d[k];
}
// 3. Landforms from the sources, in metres above (or below) the base.
const bell = (d, r) => (d >= r ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * d) / r));
const segDist = (x, y, line) => {
  let best = Infinity;
  for (let k = 1; k < line.length; k++) {
    const [x0, y0] = line[k - 1], [x1, y1] = line[k], dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(x - x0 - t * dx, y - y0 - t * dy));
  }
  return best;
};
const forms = (R.landforms || []).map((l) => ({ ...l, atM: l.at && toM(l.at), lineM: l.line && l.line.map(toM) }));
const est = new Float32Array(W * H);
min = Infinity; max = -Infinity;
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const k = j * W + i, x = mx(i), y = my(j);
  let v = Number.isFinite(base[k]) ? base[k] : 0;
  for (const l of forms) {
    if (l.kind === 'hill') v += l.height_m * bell(Math.hypot(x - l.atM[0], y - l.atM[1]), l.radius_m);
    else {
      const d = segDist(x, y, l.lineM), half = (l.width_m || 50) / 2;
      if (l.kind === 'ridge') v += l.height_m * bell(d, half);
      else if (l.kind === 'valley') v -= Math.abs(l.depth_m) * bell(d, half);
      else if (l.kind === 'bank') v += l.height_m * (d <= half * 0.6 ? 1 : bell(d - half * 0.6, half * 0.4));
    }
  }
  est[k] = v;
  if (v < min) min = v; if (v > max) max = v;
}
z.set(est);
const method = `The ground as estimated for the battle, not today's: today's elevation smoothed over ${R.base_smoothing_m} m to keep only the broad lie of the land, ${excluded.length} areas of modern works left out and filled in from round them, and ${forms.length} landforms from the sources (or estimated, where they are silent).`;

// Hillshade (Horn's method), light from the north-west, 45° up.
const relief = max - min;
// Exaggerated (terrain.relief.exaggeration, default 4) so that the low rises of a plain read.
const exaggeration = R.exaggeration ?? 4;
const az = (315 * Math.PI) / 180, alt = (45 * Math.PI) / 180;
const rgba = Buffer.alloc(W * H * 4);
const Z = (i, j) => z[Math.max(0, Math.min(H - 1, j)) * W + Math.max(0, Math.min(W - 1, i))];
const flat = Math.sin(alt);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const dzdx = ((Z(i + 1, j - 1) + 2 * Z(i + 1, j) + Z(i + 1, j + 1)) - (Z(i - 1, j - 1) + 2 * Z(i - 1, j) + Z(i - 1, j + 1))) / (8 * RES) * exaggeration;
  const dzdy = ((Z(i - 1, j + 1) + 2 * Z(i, j + 1) + Z(i + 1, j + 1)) - (Z(i - 1, j - 1) + 2 * Z(i, j - 1) + Z(i + 1, j - 1))) / (8 * RES) * exaggeration;
  const slope = Math.atan(Math.hypot(dzdx, dzdy)), aspect = Math.atan2(dzdy, -dzdx);
  const shade = Math.max(0, Math.sin(alt) * Math.cos(slope) + Math.cos(alt) * Math.sin(slope) * Math.cos(az - Math.PI / 2 - aspect));
  const d = shade - flat, o = (j * W + i) * 4;
  // Shadow a warm dark brown, light a warm white, both faint: the ground's own colours show through.
  const a = Math.min(150, Math.round(Math.abs(d) * (d < 0 ? 300 : 200)));
  const [r, g, b] = d < 0 ? [70, 50, 30] : [255, 248, 230];
  rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
}

// Contours at a round interval giving about a dozen levels, in lon/lat,
// simplified to a third of a pixel.
// terrain.relief.contour_interval_m sets it, for hilly ground where a dozen levels are too few.
const interval = R.contour_interval_m > 0 ? R.contour_interval_m : [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200].find((n) => relief / n <= 16) || 250;
const levels = [];
// None at sea level or below: the coast is the water's outline, and a 0 m contour
// follows the noise in a model's flat sea.
for (let e = Math.ceil(min / interval) * interval; e <= max; e += interval) if (e > 0) levels.push(Math.round(e * 10) / 10);
const toLonLat = ([x, y]) => [Math.round((bbox[0] + (x / W) * (bbox[2] - bbox[0])) * 1e5) / 1e5, Math.round((bbox[3] - (y / H) * (bbox[3] - bbox[1])) * 1e5) / 1e5];
const simplify = (pts, tol) => {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = 0, bi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], L = Math.hypot(bx - ax, by - ay);
    // From the line between the ends; a closed ring's ends meet, so from that point.
    for (let k = a + 1; k < b; k++) {
      const [px, py] = pts[k];
      const d = L ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / L : Math.hypot(px - ax, py - ay);
      if (d > best) { best = d; bi = k; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, k) => keep[k]);
};
const grid = Array.from(z, (v) => (Number.isFinite(v) ? v : min));
// A ring that reaches the grid's edge runs along it (d3 closes rings round
// the outside), which is no contour: such a ring is cut where it meets the
// edge (a sea level contour at 0 m would otherwise frame the whole sea).
const offEdge = (ring) => {
  const out = []; let cur = [];
  for (const p of ring) {
    if (p[0] <= 0.5 || p[1] <= 0.5 || p[0] >= W - 0.5 || p[1] >= H - 0.5) { if (cur.length) out.push(cur); cur = []; } else cur.push(p);
  }
  if (cur.length) out.push(cur);
  // A ring cut once: its last piece runs on into its first.
  if (out.length > 1 && cur.length && !(ring[0][0] <= 0.5 || ring[0][1] <= 0.5 || ring[0][0] >= W - 0.5 || ring[0][1] >= H - 0.5)) out[0] = [...out.pop(), ...out[0]];
  return out;
};
const contourLines = d3contours().size([W, H]).thresholds(levels)(grid).map((c) => ({
  elev: c.value,
  lines: c.coordinates.flatMap((poly) => poly.flatMap((ring) => offEdge(ring).map((l) => simplify(l, 0.35).map(toLonLat)))).filter((l) => l.length > 3),
})).filter((c) => c.lines.length);

// A PNG, written by hand: one IDAT of filter-0 rows.
function png(width, height, data) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, body) => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const tb = Buffer.concat([Buffer.from(type), body]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb)); return Buffer.concat([len, tb, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let j = 0; j < height; j++) data.copy(raw, j * (width * 4 + 1) + 1, j * width * 4, (j + 1) * width * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
await mkdir(join(ROOT, 'terrain'), { recursive: true });
const image = png(W, H, rgba);
await writeFile(join(ROOT, 'terrain/hillshade.png'), image);
// The estimated ground's height on a coarse grid (about 60 m), for the grades of the roads
// (tools/compile.mjs): decimetres as little-endian 16-bit integers, base64.
const F = Math.max(1, Math.round(60 / RES)), gw = Math.ceil(W / F), gh = Math.ceil(H / F), cells = new Int16Array(gw * gh);
for (let J = 0; J < gh; J++) for (let I = 0; I < gw; I++) {
  let sum = 0, n = 0;
  for (let j = J * F; j < Math.min(H, J * F + F); j++) for (let i = I * F; i < Math.min(W, I * F + F); i++) { const v = z[j * W + i]; if (Number.isFinite(v)) { sum += v; n++; } }
  cells[J * gw + I] = Math.round((n ? sum / n : min) * 10);
}
const elevation = { width: gw, height: gh, cell: F, data: Buffer.from(cells.buffer).toString('base64') };
const meta = { method, bbox, width: W, height: H, resolution_m: RES, min: Math.round(min * 10) / 10, max: Math.round(max * 10) / 10, exaggeration, interval, contours: contourLines, elevation,
  source: [E && fromGrid ? E.source : null, fromTiles ? 'Copernicus GLO-30 DEM (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA)' : null].filter(Boolean).join('; ') };
await writeFile(join(ROOT, 'terrain/terrain.json'), JSON.stringify(meta));
console.log(`terrain/: ${W}×${H} px at ${RES} m, ground ${meta.min}–${meta.max} m, relief ×${exaggeration}, contours every ${interval} m (${contourLines.length} levels), hillshade ${(image.length / 1024).toFixed(0)} KB`);
