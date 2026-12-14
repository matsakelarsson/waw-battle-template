// What a battle's research/units.mjs builds its units and people with, and the
// printer that turns them into battle.yaml's YAML. Places are metres east (x)
// and north (y) of an origin; times are "HH:MM" on the battle's main day,
// "pHH:MM" on the day before, "nHH:MM" on the day after, and "n2HH:MM",
// "n3HH:MM" (or "p2HH:MM") further on (or back).
//
//   import { tracks } from '../tools/research/tracks.mjs';
//   const T = tracks({ origin: [28.1655, 59.3856], kx, ky, day: '1700-11-30' });
//   const { U, P, where, ev, add, dist, bearing } = T;
//   U('se-guard', 'se', 'Life Guard', 'Guard', 'infantry', 'battalion', 755, 'posse', [
//     ['10:30', [-1500, -900], null, 40, 80, 'moving'],         // [time, [x, y], facing (null: the way it moves),
//     ['11:00', [-1350, -950], 90, 190, 10, 'formed', 'note'],  //  frontage, depth, state, note?, strength?, side?] (side: goes over to it)
//   ]);
//   P('charles', 'Charles XII', 'King', 'se', [['10:30', 'se-guard'], ['15:32', [-90, 1480]]],
//     [ev('15:32', 'action', 'Falls into a ditch.', [-90, 1480])], 'charles-xii');   // last: World at War commander id, if any
//   T.print({ wet: 'research/downloads' });   // to stdout: JSON { units, people } of YAML text
//
// A unit given `named = false` (u.named, after U()) is printed with `named: false`.
// The printer carries a frontage or depth left null on from the point before;
// when a column becomes a line (or back) it puts in a point DEPLOY minutes
// from the change; `formed` with the next point over 60 m off becomes
// `moving`; a null facing faces the next point. It warns on stderr of a track
// out of time order and of a point in the river.
import { resolve } from 'node:path';
import { airTrack, dayAfter, shipTrack, trackAt } from '../../site/battle-time.js';
import { UNIT_TYPES } from '../../site/lists.js';
import { readWet } from '../check-tracks.mjs';

export const DEPLOY = 4;
const warn = (m) => process.stderr.write(m + '\n');

export function tracks({ origin, kx, ky, day }) {
  // "n305:01": a day count after p or n wants the hours in two digits.
  const minutes = (s) => { const d = /^([pn])(\d)(\d{2}):(\d{2})$/.exec(s) || /^([pn]?)()(\d{1,2}):(\d{2})$/.exec(s); if (!d) throw new Error(`not a time: ${s}`); const k = (d[1] === 'p' ? -1 : d[1] === 'n' ? 1 : 0) * (d[2] ? +d[2] : 1); return +d[3] * 60 + +d[4] + k * 1440; };
  const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
  const inDay = (m) => ((m % 1440) + 1440) % 1440;
  const stamp = (m) => `${dayAfter(day, Math.floor(m / 1440))}T${hhmm(inDay(m))}`;
  /** Minutes from midnight of the main day as a time to write ("n2" + "05:01"), to the nearest minute. */
  const time = (m) => { m = Math.round(m); const d = Math.floor(m / 1440), n = Math.abs(d); return `${d < 0 ? 'p' : d > 0 ? 'n' : ''}${n > 1 ? n : ''}${hhmm(inDay(m))}`; };
  const LL = ([x, y]) => [origin[0] + x / kx, origin[1] + y / ky];
  const M = ([lon, lat]) => [(lon - origin[0]) * kx, (lat - origin[1]) * ky];
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const bearing = (a, b) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];

  const units = [], people = [];
  const U = (id, side, name, short, type, echelon, strength, commander, pts) => { const u = { id, side, name, short, type, echelon, strength, commander, pts }; units.push(u); return u; };
  const unit = (id) => units.find((u) => u.id === id);
  const P = (id, name, role, side, track, events = [], commander = null) => people.push({ id, name, role, side, track, events, commander });
  /** Where unit `id` is at time t, in metres: a ship or an aircraft where the site draws it (shipTrack, airTrack), others straight between their points. */
  function where(id, t) {
    const u = unit(id), kind = UNIT_TYPES[u.type]?.kind;
    if (kind === 'ship' || kind === 'air') {
      const pts = u.pts.map((p) => ({ m: minutes(p[0]), at: p[1], facing: p[2] ?? undefined })).sort((a, b) => a.m - b.m);
      const drawn = kind === 'air' ? airTrack(pts) : shipTrack(pts, u.pts.find((p) => p[4] != null)?.[4] ?? UNIT_TYPES[u.type].depth);
      const s = trackAt(drawn, Math.max(minutes(t), drawn[0].m));
      if (s) return s.at;
    }
    return straight(id, t);
  }
  function straight(id, t) {
    const u = unit(id), m = minutes(t), pts = u.pts.map((p) => [minutes(p[0]), p[1]]).sort((a, b) => a[0] - b[0]);
    let i = 0; while (i < pts.length - 1 && pts[i + 1][0] <= m) i++;
    const [a, b] = [pts[i], pts[i + 1]]; if (!b) return a[1];
    const k = Math.max(0, Math.min(1, (m - a[0]) / (b[0] - a[0]))); return [a[1][0] + (b[1][0] - a[1][0]) * k, a[1][1] + (b[1][1] - a[1][1]) * k];
  }
  /** An event, placed at a unit's place at its time (a unit id) or at [x, y]. */
  const ev = (t, kind, text, at) => [t, kind, text, typeof at === 'string' ? where(at, t) : at];

  /** Prints JSON { units, people } of YAML text to stdout; `wet` is the folder of wet.json/.bin, `extra` ends the summary line. */
  function print({ wet: wetDir = null, extra = '' } = {}) {
    const wet = (wetDir && readWet(resolve(wetDir))) || (() => false);
    const fmt = ([lon, lat]) => `[${lon.toFixed(5)}, ${lat.toFixed(5)}]`;
    const out = [];
    for (const u of units) {
      out.push(`  - id: ${u.id}\n    side: ${u.side}\n    name: ${JSON.stringify(u.name)}\n    short: ${JSON.stringify(u.short)}${u.named === false ? '\n    named: false' : ''}\n    type: ${u.type}\n    echelon: ${u.echelon}\n    strength: ${u.strength}${u.commander ? `\n    commander: ${u.commander}` : ''}\n    track:`);
      let fr = null, d = null;
      const pts = u.pts.map(([t, at, facing, f, dd, state, note, strength, side]) => { if (f != null) fr = f; if (dd != null) d = dd; return { m: minutes(t), at, facing, fr, d, state, note, strength, side }; });
      const all = [];
      pts.forEach((p, i) => {
        const q = pts[i - 1];
        if (q && (q.d > q.fr) !== (p.d > p.fr) && p.m - q.m > 2 * DEPLOY) {
          all.push(q.d > q.fr ? { ...q, m: p.m - DEPLOY, at: p.at, facing: p.facing, state: q.state === 'formed' ? 'moving' : q.state, note: null, strength: null, side: null }
            : { ...p, m: q.m + DEPLOY, at: q.at, facing: q.facing, state: q.state === 'formed' ? 'moving' : q.state, note: null, strength: null, side: null });
        }
        all.push(p);
      });
      all.forEach((p, i) => { const n = all[i + 1]; if (n && p.state === 'formed' && dist(p.at, n.at) > 60) p.state = 'moving'; });
      all.forEach((p, i) => { if (p.facing == null) { const n = all.slice(i + 1).find((x) => dist(x.at, p.at) > 5); const b = all[i - 1]; p.facing = Math.round(n ? bearing(p.at, n.at) : b ? b.facing : 0); } });
      let last = -Infinity;
      for (const p of all) {
        if (p.m <= last) warn(`${u.id} ${hhmm(inDay(p.m))}: out of time order`);
        last = p.m;
        const ll = LL(p.at);
        if (wet(ll) && p.state !== 'gone') warn(`${u.id} ${hhmm(inDay(p.m))}: in the river`);
        out.push(`      - { t: "${stamp(p.m)}", at: ${fmt(ll)}, facing: ${((Math.round(p.facing) % 360) + 360) % 360}, frontage_m: ${Math.round(p.fr)}, depth_m: ${Math.round(p.d)}, state: ${p.state}${p.strength != null ? `, strength: ${p.strength}` : ''}${p.side ? `, side: ${p.side}` : ''}${p.note ? `, note: ${JSON.stringify(p.note)}` : ''} }`);
      }
    }
    const pout = [];
    for (const p of people) {
      pout.push(`  - id: ${p.id}\n    name: ${JSON.stringify(p.name)}\n    role: ${JSON.stringify(p.role)}\n    side: ${p.side}${p.commander ? `\n    commander: ${p.commander}` : ''}\n    track:`);
      let last = -Infinity;
      for (const [t, w] of p.track) { if (minutes(t) <= last) warn(`${p.id} ${t}: out of time order`); last = minutes(t); pout.push(`      - { t: "${stamp(minutes(t))}", ${typeof w === 'string' ? `with: ${w}` : `at: ${fmt(LL(w))}`} }`); }
      if (p.events.length) { pout.push('    events:'); for (const [t, kind, text, at] of p.events) pout.push(`      - { t: "${stamp(minutes(t))}", kind: ${kind}, text: ${JSON.stringify(text)}${at ? `, at: ${fmt(LL(at))}` : ''} }`); }
    }
    console.log(JSON.stringify({ units: out.join('\n'), people: pout.join('\n') }));
    warn(`${units.length} units, ${people.length} people${extra}`);
  }

  return { minutes, hhmm, stamp, time, LL, M, dist, bearing, add, units, people, U, P, unit, where, ev, print };
}
