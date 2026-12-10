// Makes the battlefield's terrain from elevation data: a hillshade image and
// contour lines for the area of battle.yaml's view (and a margin round it).
//
//   node tools/terrain.mjs [--margin 0.25] [--res 15]
//
// Elevation: Copernicus GLO-30 (30 m), from the open bucket on AWS
// (https://registry.opendata.aws/copernicus-dem/), © DLR e.V. 2010-2014 and
// © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the
// European Union and ESA; all rights reserved. Downloads are cached in
// .terrain-cache/ (not in git). Writes terrain/hillshade.png (black shadow and
// white light, both see-through, so it suits light and dark maps) and
// terrain/terrain.json (bbox, lowest and highest ground, contours). A flat
// plain gets its relief exaggerated so that low rises still show; the factor is
// in terrain.json. Outputs over 50 MB belong in a Release, not in git
// (BATTLES.md).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync, createWriteStream } from 'node:fs';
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
const MARGIN = arg('margin', 0.25);   // of the view's size, on each side
const RES = arg('res', 15);           // metres per pixel of the outputs

const battle = YAML.parse(await readFile(join(ROOT, 'battle.yaml'), 'utf8'));
const [lon0, lat0] = battle.view.center, [wKm, hKm] = battle.view.size_km;
const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
const halfW = (wKm * 1000 * (1 + 2 * MARGIN)) / 2, halfH = (hKm * 1000 * (1 + 2 * MARGIN)) / 2;
const bbox = [lon0 - halfW / kx, lat0 - halfH / ky, lon0 + halfW / kx, lat0 + halfH / ky].map((n) => Math.round(n * 1e5) / 1e5);
const W = Math.round((2 * halfW) / RES), H = Math.round((2 * halfH) / RES);

// The 1° tiles the area touches.
const tileName = (lat, lon) => {
  const ns = lat >= 0 ? 'N' : 'S', ew = lon >= 0 ? 'E' : 'W';
  return `Copernicus_DSM_COG_10_${ns}${String(Math.abs(lat)).padStart(2, '0')}_00_${ew}${String(Math.abs(lon)).padStart(3, '0')}_00_DEM`;
};
const cache = join(ROOT, '.terrain-cache');
await mkdir(cache, { recursive: true });
const tiles = [];
for (let lat = Math.floor(bbox[1]); lat <= Math.floor(bbox[3]); lat++) {
  for (let lon = Math.floor(bbox[0]); lon <= Math.floor(bbox[2]); lon++) {
    const name = tileName(lat, lon), file = join(cache, `${name}.tif`);
    if (!existsSync(file)) {
      const url = `https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`;
      console.log(`downloading ${url}`);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${url} (a tile over open sea has no file)`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
    }
    const image = await (await fromFile(file)).getImage();
    const [w, s, e, n] = image.getBoundingBox();
    tiles.push({ image, w, s, e, n, width: image.getWidth(), height: image.getHeight() });
  }
}

// Read each tile's part of the area once, then sample the grid bilinearly.
for (const t of tiles) {
  const px = (lon) => ((lon - t.w) / (t.e - t.w)) * t.width, py = (lat) => ((t.n - lat) / (t.n - t.s)) * t.height;
  t.x0 = Math.max(0, Math.floor(px(bbox[0])) - 1); t.x1 = Math.min(t.width, Math.ceil(px(bbox[2])) + 2);
  t.y0 = Math.max(0, Math.floor(py(bbox[3])) - 1); t.y1 = Math.min(t.height, Math.ceil(py(bbox[1])) + 2);
  if (t.x1 <= t.x0 || t.y1 <= t.y0) { t.data = null; continue; }
  [t.data] = await t.image.readRasters({ window: [t.x0, t.y0, t.x1, t.y1] });
  t.ww = t.x1 - t.x0; t.px = px; t.py = py;
}
function height(lon, lat) {
  const t = tiles.find((q) => q.data && lon >= q.w && lon < q.e && lat > q.s && lat <= q.n);
  if (!t) return NaN;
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

// Hillshade (Horn's method), light from the north-west, 45° up. Low relief is
// exaggerated up to tenfold, so that a 20 m rise on a plain still reads.
const relief = max - min;
const exaggeration = Math.round(Math.max(1, Math.min(10, 120 / Math.max(relief, 1))) * 10) / 10;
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
  const a = Math.min(255, Math.round(Math.abs(d) * (d < 0 ? 520 : 360)));
  const c = d < 0 ? 0 : 255;
  rgba[o] = c; rgba[o + 1] = c; rgba[o + 2] = c; rgba[o + 3] = a;
}

// Contours at a round interval giving about a dozen levels, in lon/lat,
// simplified to a third of a pixel.
const interval = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200].find((n) => relief / n <= 14) || 250;
const levels = [];
for (let e = Math.ceil(min / interval) * interval; e <= max; e += interval) levels.push(Math.round(e * 10) / 10);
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
const contourLines = d3contours().size([W, H]).thresholds(levels)(grid).map((c) => ({
  elev: c.value,
  lines: c.coordinates.flatMap((poly) => poly.map((ring) => simplify(ring, 0.35).map(toLonLat))).filter((l) => l.length > 3),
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
const meta = { bbox, width: W, height: H, resolution_m: RES, min: Math.round(min * 10) / 10, max: Math.round(max * 10) / 10, exaggeration, interval, contours: contourLines,
  source: 'Copernicus GLO-30 DEM (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA)' };
await writeFile(join(ROOT, 'terrain/terrain.json'), JSON.stringify(meta));
console.log(`terrain/: ${W}×${H} px at ${RES} m, ground ${meta.min}–${meta.max} m, relief ×${exaggeration}, contours every ${interval} m (${contourLines.length} levels), hillshade ${(image.length / 1024).toFixed(0)} KB`);
