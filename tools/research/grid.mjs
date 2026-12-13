// A raster over the ground's frame, for areas worked out from others (the sea
// from the coastline, the flooded meadows from the valleys and the relief),
// and the way back from cells to polygons. Taken from the Vienna battle's
// research/geometry.mjs and made to take any frame and cell size.
//   const G = makeGrid({ w, s, e, n }, 40);   // 40 m cells
//   writeWet(G, riverGrid, 'research/downloads', [bridgeLine]);   // the river for the checks, bridges dry
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contours } from 'd3-contour';

export function makeGrid(frame, CELL) {
  const { w: W, e: E, s: S, n: N } = frame;
  const lat0 = (S + N) / 2;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
  const NX = Math.round(((E - W) * kx) / CELL), NY = Math.round(((N - S) * ky) / CELL);
  const gx = (lon) => ((lon - W) / (E - W)) * NX, gy = (lat) => ((N - lat) / (N - S)) * NY;
  const back = ([x, y]) => [W + (x / NX) * (E - W), N - (y / NY) * (N - S)];
  const grid = () => new Uint8Array(NX * NY);

  /** Fill rings into a grid (even-odd across the rings, cell centres). */
  function fill(g, rings, v = 1) {
    let lo = Infinity, hi = -Infinity;
    for (const r of rings) for (const p of r) { const y = gy(p[1]); if (y < lo) lo = y; if (y > hi) hi = y; }
    const j0 = Math.max(0, Math.floor(lo)), j1 = Math.min(NY - 1, Math.ceil(hi));
    for (let j = j0; j <= j1; j++) {
      const yc = j + 0.5, xs = [];
      for (const ring of rings) for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        const ya = gy(ring[k][1]), yb = gy(ring[i][1]);
        if ((ya > yc) !== (yb > yc)) { const xa = gx(ring[k][0]), xb = gx(ring[i][0]); xs.push(xa + ((yc - ya) / (yb - ya)) * (xb - xa)); }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil(xs[k] - 0.5)); i <= Math.min(NX - 1, Math.floor(xs[k + 1] - 0.5)); i++) g[j * NX + i] = v;
    }
  }
  /** Draw a line into a grid, `half` cells either side of it. */
  function stroke(g, line, half = 0, v = 1) {
    for (let k = 1; k < line.length; k++) {
      const x0 = gx(line[k - 1][0]), y0 = gy(line[k - 1][1]), x1 = gx(line[k][0]), y1 = gy(line[k][1]);
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
      for (let t = 0; t <= n; t++) {
        const x = x0 + ((x1 - x0) * t) / n, y = y0 + ((y1 - y0) * t) / n;
        for (let dj = -half; dj <= half; dj++) for (let di = -half; di <= half; di++) {
          const i = Math.floor(x) + di, j = Math.floor(y) + dj;
          if (i >= 0 && j >= 0 && i < NX && j < NY) g[j * NX + i] = v;
        }
      }
    }
  }
  /** Flood from a cell through cells where `pass(c)` holds; returns a grid of the cells reached. */
  function flood(seeds, pass) {
    const out = grid(), stack = [];
    for (const [lon, lat] of seeds) { const c = Math.floor(gy(lat)) * NX + Math.floor(gx(lon)); if (pass(c)) { out[c] = 1; stack.push(c); } }
    while (stack.length) {
      const c = stack.pop(), i = c % NX, j = (c - i) / NX;
      for (const d of [i > 0 ? c - 1 : -1, i < NX - 1 ? c + 1 : -1, j > 0 ? c - NX : -1, j < NY - 1 ? c + NX : -1]) if (d >= 0 && !out[d] && pass(d)) { out[d] = 1; stack.push(d); }
    }
    return out;
  }
  /** Distance in cells to the nearest set cell (two-pass chamfer). */
  function distance(g) {
    const d = new Float32Array(NX * NY).fill(1e9);
    for (let i = 0; i < g.length; i++) if (g[i]) d[i] = 0;
    const pass = (dirs, fwd) => {
      for (let jj = 0; jj < NY; jj++) { const j = fwd ? jj : NY - 1 - jj;
        for (let ii = 0; ii < NX; ii++) { const i = fwd ? ii : NX - 1 - ii; let v = d[j * NX + i];
          for (const [di, dj, w] of dirs) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < NX && b < NY) v = Math.min(v, d[b * NX + a] + w); }
          d[j * NX + i] = v; } }
    };
    pass([[-1, 0, 1], [0, -1, 1], [-1, -1, 1.4142], [1, -1, 1.4142]], true);
    pass([[1, 0, 1], [0, 1, 1], [1, 1, 1.4142], [-1, 1, 1.4142]], false);
    return d;
  }
  /** Douglas–Peucker in metres; a closed ring is split at its far point, so both halves simplify. */
  function simplify(pts, tol) {
    const n = pts.length, closed = n > 3 && pts[0][0] === pts[n - 1][0] && pts[0][1] === pts[n - 1][1];
    if (closed) {
      let far = 1, fd = -1;
      for (let i = 1; i < n - 1; i++) { const d = Math.hypot((pts[i][0] - pts[0][0]) * kx, (pts[i][1] - pts[0][1]) * ky); if (d > fd) { fd = d; far = i; } }
      return [...simplifyOpen(pts.slice(0, far + 1), tol).slice(0, -1), ...simplifyOpen(pts.slice(far), tol)];
    }
    return simplifyOpen(pts, tol);
  }
  function simplifyOpen(pts, tol) {
    if (pts.length < 4) return pts;
    const m = pts.map(([x, y]) => [x * kx, y * ky]), keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const st = [[0, pts.length - 1]];
    while (st.length) { const [a, b] = st.pop(); let best = 0, k = -1;
      const [ax, ay] = m[a], [bx, by] = m[b], L = Math.hypot(bx - ax, by - ay) || 1;
      for (let i = a + 1; i < b; i++) { const dd = Math.abs((bx - ax) * (ay - m[i][1]) - (ax - m[i][0]) * (by - ay)) / L; if (dd > best) { best = dd; k = i; } }
      if (best > tol) { keep[k] = 1; st.push([a, k], [k, b]); } }
    return pts.filter((_, i) => keep[i]);
  }
  const ringArea = (r) => { let s = 0; for (let i = 0, k = r.length - 1; i < r.length; k = i++) s += (r[k][0] * kx) * (r[i][1] * ky) - (r[i][0] * kx) * (r[k][1] * ky); return Math.abs(s / 2); };
  /** The set cells of a grid as polygons (each [outer, holes…]) of at least minHa, simplified to tol metres. */
  function polygons(g, minHa = 0.5, tol = CELL / 2) {
    const [mp] = contours().size([NX, NY]).thresholds([0.5])(Float64Array.from(g));
    return mp.coordinates.map((poly) => poly.map((ring) => simplify(ring.map(back), tol)).filter((r) => r.length >= 4 && ringArea(r) > CELL * CELL * 2))
      .filter((poly) => poly.length && ringArea(poly[0]) / 1e4 >= minHa);
  }
  const at = (g, [lon, lat]) => { const i = Math.floor(gx(lon)), j = Math.floor(gy(lat)); return i >= 0 && j >= 0 && i < NX && j < NY ? g[j * NX + i] : 0; };
  /** The centre of a cell, [lon, lat]. */
  const lonlat = (c) => { const i = c % NX, j = (c - i) / NX; return back([i + 0.5, j + 0.5]); };
  return { frame, CELL, NX, NY, kx, ky, gx, gy, back, grid, fill, stroke, flood, distance, simplify, ringArea, polygons, at, lonlat };
}

/**
 * Writes `dir`/wet.json and wet.bin, the river that tools/check-tracks.mjs and
 * tools/research/tracks.mjs test units against: grid `g` of grid maker `G`,
 * with each line in `dry` (a bridge, a ford) cleared `half` cells either side,
 * so a unit crossing it is not in the river.
 */
export function writeWet(G, g, dir, dry = [], half = 2) {
  const wet = Uint8Array.from(g), clear = G.grid();
  for (const line of dry) G.stroke(clear, line, half);
  for (let c = 0; c < wet.length; c++) if (clear[c]) wet[c] = 0;
  writeFileSync(join(dir, 'wet.json'), JSON.stringify({ frame: G.frame, cell: G.CELL, nx: G.NX, ny: G.NY }));
  writeFileSync(join(dir, 'wet.bin'), wet);
}
