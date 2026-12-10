// Houses within the blocks of a town or village. The sources give the blocks
// (battle.yaml, kind block), not each house, so close in the site lines each
// block's street fronts with houses of the period's sizes: in a town a closed
// row, gable or eaves to the street, with yards behind; in a village farmsteads
// with gaps between. The same block always gets the same houses.

/** Houses for a block (a ring in metres): [{ pts: [4 corners], ridge: [a, b] }]. */
export function housesFor(ring, dense) {
  let seed = 1;
  for (const [x, y] of ring) seed = (seed * 31 + Math.round(x * 7 + y * 13)) % 2147483647;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Which side of each edge the block's inside lies on.
  let area = 0;
  for (let i = 0; i < ring.length; i++) { const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length]; area += x0 * y1 - x1 * y0; }
  const inward = area > 0 ? 1 : -1;
  // Walk the whole street front, round the corners: houses go along it, each
  // turned to the stretch of front it stands on.
  const n = ring.length, closed = ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1];
  const pts = closed ? ring.slice(0, -1) : ring, cum = [0];
  for (let k = 1; k <= pts.length; k++) { const a = pts[k - 1], b = pts[k % pts.length]; cum.push(cum[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const total = cum[pts.length];
  const at = (t) => {
    t = ((t % total) + total) % total;
    let k = 1; while (k < cum.length - 1 && cum[k] < t) k++;
    const a = pts[k - 1], b = pts[k % pts.length], f = (t - cum[k - 1]) / (cum[k] - cum[k - 1] || 1);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const out = [];
  let t = rnd() * 6;
  while (t < total - 6) {
    const w = dense ? 7 + rnd() * 6 : 12 + rnd() * 10, d = dense ? 9 + rnd() * 4 : 9 + rnd() * 5;
    const a = at(t), b = at(t + w), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > w * 0.6) {   // not across a sharp corner
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy * inward, ny = ux * inward;
      const q = (p, k) => [p[0] + nx * k, p[1] + ny * k];
      out.push({ pts: [q(a, 0.5), q(b, 0.5), q(b, d), q(a, d)], ridge: [q(a, d / 2), q(b, d / 2)] });
      // A village farmstead: a barn or stable back into the yard.
      if (!dense && rnd() < 0.5) {
        const bw = 6 + rnd() * 3, bl = 12 + rnd() * 8, c = [b[0] - ux * bw, b[1] - uy * bw];
        out.push({ pts: [q(c, d + 2), q(b, d + 2), q(b, d + 2 + bl), q(c, d + 2 + bl)], ridge: [q([b[0] - ux * bw / 2, b[1] - uy * bw / 2], d + 2), q([b[0] - ux * bw / 2, b[1] - uy * bw / 2], d + 2 + bl)] });
      }
    }
    t += w + (dense ? (rnd() < 0.12 ? 3 : 0.4) : 10 + rnd() * 18);
  }
  return out;
}

// A house standing in a road (the block outlines are rough where a road runs past): left out.
function onRoad(h, roads) {
  for (const r of roads) {
    const clear = (r.width || 12) / 2 + 1.5;
    for (const line of r.lines) for (let k = 1; k < line.length; k++) {
      const [x0, y0] = line[k - 1], [x1, y1] = line[k], dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy;
      for (const [x, y] of h.pts) {
        const t = L ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L)) : 0;
        if (Math.hypot(x - x0 - t * dx, y - y0 - t * dy) < clear) return true;
      }
    }
  }
  return false;
}

const cache = new WeakMap();
/** Draw the houses of the town blocks in view. */
export function drawHouses(ctx, cam, features, col, visible) {
  const roads = features.filter((f) => f.kind === 'road' && f.lines);
  const counts = new Map();
  for (const f of features) if (f.kind === 'block' && f.settlement) counts.set(f.settlement, (counts.get(f.settlement) || 0) + 1);
  for (const f of features) {
    if (f.kind !== 'block' || !f.polygons || !visible(f)) continue;
    const ring = f.polygons[0];
    const [sx, sy] = cam.toScreen(ring[0]);
    if (sx < -400 || sx > cam.w + 400 || sy < -400 || sy > cam.h + 400) continue;
    if (!cache.has(f)) cache.set(f, f.polygons.flatMap((r) => housesFor(r, (counts.get(f.settlement) || 0) > 12)).filter((h) => !onRoad(h, roads)));
    // The yard ground, then the roofs.
    ctx.beginPath(); ring.forEach((p, i) => { const [x, y] = cam.toScreen(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath();
    ctx.fillStyle = col.yard; ctx.fill();
    for (const h of cache.get(f)) {
      ctx.beginPath(); h.pts.forEach((p, i) => { const [x, y] = cam.toScreen(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath();
      ctx.fillStyle = col.roof; ctx.fill(); ctx.strokeStyle = col.roofEdge; ctx.lineWidth = 0.8; ctx.stroke();
      if (cam.scale > 0.9) { const [x0, y0] = cam.toScreen(h.ridge[0]), [x1, y1] = cam.toScreen(h.ridge[1]); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
    }
  }
}
