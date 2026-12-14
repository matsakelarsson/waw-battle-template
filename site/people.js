// People on the battlefield: each a ringed mark in their side's ink, riding
// with a unit or standing where the sources put them. The one being followed
// has the camera kept on them. What happened to someone (wounded, killed,
// captured) shows on the map when it happened, and stays as a mark after
// (aboard a ship, for half an hour: the sea keeps no place). Several riding
// with one unit sit in a row above it, the first named, with how many more.
import { trackAt } from './battle-time.js';
import { UNIT_TYPES } from './lists.js';

const RIDE = 200;   // metres a minute: someone riding from one place to the next (12 km/h)

/**
 * Where a person is at minute `m`, given where the units are; null before they
 * appear. Someone riding with a unit stays with it until it is time to ride
 * to their next place, and then rides there at a horseman's pace, arriving on
 * time; between two places given without a unit they move evenly.
 */
export function personAt(person, m, unitsById) {
  const place = placeFor(unitsById), tr = person.track;
  const s = trackAt(tr, m, place);
  if (!s) return null;
  const p = tr[s.i], q = tr[s.i + 1];
  if (!q || (!p.with && !q.with)) return s;
  const a = place(p, m), b = place(q, m);
  // Aboard a ship or an aircraft no one rides off: they stay aboard until it brings them near their next place
  // (a plane landing on its carrier, a boat across to another ship), so the way left is measured on arrival.
  const aboard = p.with && ['ship', 'air'].includes(UNIT_TYPES[unitsById.get(p.with)?.type]?.kind);
  const [ea, eb] = aboard ? [place(p, q.m), place(q, q.m)] : [a, b], d = Math.hypot(eb[0] - ea[0], eb[1] - ea[1]);
  const ride = Math.min(q.m - p.m, Math.max(3, d / RIDE)), f = Math.max(0, Math.min(1, (m - (q.m - ride)) / ride));
  return { ...s, at: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], moving: f > 0 && f < 1 };
}
// A point "with" a unit is wherever that unit is at the time asked.
const placeFor = (unitsById) => (p, m) => {
  if (!p.with) return p.at;
  const u = unitsById.get(p.with), s = u && trackAt(u.track, Math.max(m, u.track[0].m));
  return s ? s.at : [0, 0];
};

/** The last event of a person at or before minute `m` that changes how they are drawn. */
export function fate(person, m) {
  let out = null;
  for (const e of person.events) if (e.m <= m && (e.kind === 'killed' || e.kind === 'captured' || e.kind === 'wounded')) out = e;
  return out;
}

const initials = (name) => name.replace(/\b(of|von|af|the|de|van|zu)\b/gi, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** Draw everyone at minute `m`; returns their screen places for hit tests. */
export function drawPeople(ctx, people, m, cam, col, ink, unitsById, followed) {
  const out = [];
  // Who rides with which unit just now (not on their way to another): a row above it.
  const gone = (p) => p.events.some((e) => e.kind === 'leaves' && e.m <= m) && p.id !== followed;
  const rows = new Map(), where = new Map();
  for (const p of people) {
    const s = personAt(p, m, unitsById);
    if (!s || gone(p)) continue;
    where.set(p.id, s);
    const w = p.track[s.i]?.with;
    if (w && !s.moving) { if (!rows.has(w)) rows.set(w, []); rows.get(w).push(p.id); }
  }
  const aboardShip = (p, t) => {
    const s = trackAt(p.track, t, placeFor(unitsById)), w = s && p.track[s.i]?.with, u = w && unitsById.get(w);
    return !!u && UNIT_TYPES[u.type]?.kind === 'ship';
  };
  for (const p of people) {
    const s = personAt(p, m, unitsById);
    if (!s) continue;
    const f = fate(p, m);
    const dead = f?.kind === 'killed';
    // Where a fatal or telling event happened, if the sources say: a mark there.
    for (const e of p.events) {
      if (!e.at || e.m > m) continue;
      const age = m - e.m, ship = aboardShip(p, e.m);
      if (ship && age >= 30) continue;
      const [ex, ey] = cam.toScreen(e.at), fresh = age < 20;
      ctx.strokeStyle = ink(p.side); ctx.lineWidth = fresh ? 2.5 : 1.5; ctx.globalAlpha = (fresh ? 1 : 0.7) * (ship ? 1 - age / 30 : 1);
      ctx.beginPath(); ctx.moveTo(ex - 5, ey - 5); ctx.lineTo(ex + 5, ey + 5); ctx.moveTo(ex + 5, ey - 5); ctx.lineTo(ex - 5, ey + 5); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Gone from the field (carried off, rode away): no longer drawn.
    if (gone(p)) continue;
    const [x, y] = cam.toScreen(s.at);
    // Above the unit they ride with, so both can be seen; several in a row.
    const ridingWith = p.track[s.i]?.with, row = ridingWith && !s.moving ? rows.get(ridingWith) : null;
    const k = row ? row.indexOf(p.id) : 0, n = row ? row.length : 1;
    const isF = p.id === followed, r = isF ? 9 : 7.5;
    const px = x + (k - (n - 1) / 2) * 17, py = ridingWith ? y - 14 : y;
    ctx.globalAlpha = dead ? 0.55 : 1;
    ctx.fillStyle = col.surface; ctx.strokeStyle = ink(p.side); ctx.lineWidth = isF ? 3 : 2;
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ink(p.side); ctx.font = `600 ${isF ? 8.5 : 7.5}px ${col.body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(dead ? '†' : initials(p.name), px, py + 0.5);
    if (f?.kind === 'wounded' && m - f.m < 30) { ctx.strokeStyle = ink(p.side); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, r + 4 + ((m * 4) % 4), 0, Math.PI * 2); ctx.stroke(); }
    // Named: the one followed, or close in the first of a row (with how many more), after the row's last ring.
    const named = isF || (cam.scale > 0.4 && k === 0 && !(row && followed && row.includes(followed)));
    let label = null;
    if (named) {
      const text = !isF && n > 1 ? `${p.name} +${n - 1}` : p.name, tx = x + ((n - 1) / 2) * 17 + r + 4, ty = isF && n > 1 ? py - 16 : py;
      ctx.font = `${isF ? 600 : 500} 12px ${col.body}`; ctx.textAlign = 'left';
      ctx.strokeStyle = col.halo; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeText(text, tx, ty);
      ctx.fillStyle = col.ink; ctx.fillText(text, tx, ty);
      label = [tx - 2, ty - 8, tx + ctx.measureText(text).width + 2, ty + 8];
    }
    ctx.globalAlpha = 1;
    out.push({ p, x: px, y: py, r, at: s.at, label });   // label: the box of the name beside it, if named
  }
  return out;
}

/** The person under a point on screen, if any. */
export function personAtScreen(placed, [sx, sy]) {
  return placed.find((q) => Math.hypot(q.x - sx, q.y - sy) <= q.r + 3) || null;
}
