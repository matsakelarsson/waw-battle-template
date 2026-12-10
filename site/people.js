// People on the battlefield: each a ringed mark in their side's ink, riding
// with a unit or standing where the sources put them. The one being followed
// has their way so far drawn and the camera kept on them. What happened to
// someone (wounded, killed, captured) shows on the map when it happened, and
// stays as a mark after.
import { pathUntil, trackAt } from './battle-time.js';

/** Where a person is at minute `m`, given where the units are; null before they appear. */
export function personAt(person, m, unitsById) {
  return trackAt(person.track, m, placeFor(unitsById));
}
/** The way a person went up to minute `m`, in metres. */
export function personPath(person, m, unitsById) {
  return pathUntil(person.track, m, placeFor(unitsById));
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
  if (followed) {
    const p = people.find((q) => q.id === followed), path = p && personPath(p, m, unitsById);
    if (path?.length > 1) {
      ctx.strokeStyle = ink(p.side); ctx.lineWidth = 2.5; ctx.setLineDash([1, 4]); ctx.lineCap = 'round';
      ctx.beginPath(); path.forEach((q, i) => { const [x, y] = cam.toScreen(q); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  for (const p of people) {
    const s = personAt(p, m, unitsById);
    if (!s) continue;
    const f = fate(p, m);
    const dead = f?.kind === 'killed';
    // Where a fatal or telling event happened, if the sources say: a mark there.
    for (const e of p.events) {
      if (!e.at || e.m > m) continue;
      const [ex, ey] = cam.toScreen(e.at), fresh = m - e.m < 20;
      ctx.strokeStyle = ink(p.side); ctx.lineWidth = fresh ? 2.5 : 1.5; ctx.globalAlpha = fresh ? 1 : 0.7;
      ctx.beginPath(); ctx.moveTo(ex - 5, ey - 5); ctx.lineTo(ex + 5, ey + 5); ctx.moveTo(ex + 5, ey - 5); ctx.lineTo(ex - 5, ey + 5); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const [x, y] = cam.toScreen(s.at);
    // Off to one side of the unit they ride with, so both can be seen.
    const ridingWith = p.track[s.i]?.with;
    const px = x, py = ridingWith ? y - 14 : y, isF = p.id === followed;
    const r = isF ? 9 : 7.5;
    ctx.globalAlpha = dead ? 0.55 : 1;
    ctx.fillStyle = col.surface; ctx.strokeStyle = ink(p.side); ctx.lineWidth = isF ? 3 : 2;
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ink(p.side); ctx.font = `600 ${isF ? 8.5 : 7.5}px ${col.body}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(dead ? '†' : initials(p.name), px, py + 0.5);
    if (f?.kind === 'wounded' && m - f.m < 30) { ctx.strokeStyle = ink(p.side); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, r + 4 + ((m * 4) % 4), 0, Math.PI * 2); ctx.stroke(); }
    if (isF || cam.scale > 0.18) {
      ctx.font = `${isF ? 600 : 500} 12px ${col.body}`; ctx.textAlign = 'left';
      ctx.strokeStyle = col.halo; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeText(p.name, px + r + 4, py);
      ctx.fillStyle = col.ink; ctx.fillText(p.name, px + r + 4, py);
    }
    ctx.globalAlpha = 1;
    out.push({ p, x: px, y: py, r, at: s.at });
  }
  return out;
}

/** The person under a point on screen, if any. */
export function personAtScreen(placed, [sx, sy]) {
  return placed.find((q) => Math.hypot(q.x - sx, q.y - sy) <= q.r + 3) || null;
}
