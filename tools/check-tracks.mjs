// Checks a battle's tracks for what the build cannot: enemy units close but
// neither engaged, friendly blocks lying over each other, moves faster than a
// horse trots, events far from the person they happen to, units standing in
// the river, and units `formed` at a point yet far off at the next.
//
//   node tools/check-tracks.mjs [--summary] [battle.yaml]
//
// A finding the battle means (a surrender, horse swimming a river) goes in
// research/check-allow.txt, one per line as printed after "allow:", with a
// `#` comment saying why. The command exits 1 on any finding not allowed, and
// on any event the check cannot place its person at (a sign the times are
// read wrong, not of a bad track). The pre-commit hook runs it in a battle
// that has research/check-allow.txt.
//
// The river is research/downloads/wet.{json,bin} if the battle has it: a grid
// over `frame` ({ w, e, s, n }) of `nx` × `ny` cells, row 0 at the north, a
// byte per cell, non-zero for water; leave bridges dry. Without it (as in CI,
// where downloads/ is not checked in) the river is not checked.
// Sides allied on the field (Wellington's and Blücher's armies, the Ottomans
// beside the British) go in the allow file as `allies: <side> <side> …`: they
// are checked as friends, not enemies. A unit's size, when its track leaves
// it out, is the one the site draws (site/lists.js). Aircraft are not held to
// a speed, ships and landing craft to 700 m/min (1,150 m/min, 37 knots, in a
// battle from 1900 on, when warships ran on turbines); units aboard a ship, and
// aircraft over anything, are not overlaps, nor aircraft over the enemy close.
// Ships and aircraft are checked as they are drawn (site/battle-time.js, shipTrack, airTrack): a ship
// coming round on a circle tighter than half the one she turns on, or faster
// than twice SHIP_TURN lying to, or turning more than shipReverse degrees
// between two legs under way (a wear or a tack wants its own points), is a
// finding. So is one pointing more than 45° off the way it moves for longer
// than a turn takes: an aircraft in the air for 2 minutes, a ship moving at
// 8 m/min or more (keeping station on a tow, too) for 20; slower is drift.
// --summary counts the findings of each kind by unit instead of listing them.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { AIR_RADIUS, AIR_TURN, AIR_UNDER_WAY, SHIP_RADIUS, SHIP_TURN, SHIP_UNDER_WAY, airTrack, clock, minutes, projection, shipTrack } from '../site/battle-time.js';
import { UNIT_TYPES } from '../site/lists.js';

export const LIMITS = { headingOff: 45, airHeadingMin: 2, shipHeadingMin: 20, shipDriftMPerMin: 8, closeM: 120, overlapMin: 10, fastMPerMin: 250, shipMPerMin: 700, steamMPerMin: 1150, eventM: 120, formedM: 150, stepMin: 2, shipReverse: 135 };
// From 1900 warships ran on turbines: destroyers and the fastest carriers made 35 knots (1,080 m/min) and more.
const STEAM = 1900;
const kindOf = (type) => UNIT_TYPES[type]?.kind ?? 'land';

/** Reads a wet grid (see the header) into a test of [lon, lat]; null if absent. */
export function readWet(dir) {
  const j = join(dir, 'wet.json'), b = join(dir, 'wet.bin');
  if (!existsSync(j) || !existsSync(b)) return null;
  const W = JSON.parse(readFileSync(j, 'utf8')), B = readFileSync(b);
  return ([lon, lat]) => { const i = Math.floor(((lon - W.frame.w) / (W.frame.e - W.frame.w)) * W.nx), k = Math.floor(((W.frame.n - lat) / (W.frame.n - W.frame.s)) * W.ny);
    return i >= 0 && k >= 0 && i < W.nx && k < W.ny && B[k * W.nx + i] > 0; };
}

/** Findings [{ kind, key, unit(s), text }] and errors [text] for a parsed battle. */
export function checkTracks(b, { wet = null, limits = LIMITS, allies = [] } = {}) {
  const day = String(b.start).split('T')[0], m = (t) => minutes(String(t), day), hm = clock;
  const P = projection(b.view.center), xy = (ll) => P.toXY(ll), ll = (p) => P.toLonLat(p);
  const findings = [], errors = [];
  const add = (kind, subject, units, text) => findings.push({ kind, key: `${kind} ${subject}`, units, text });
  const tracks = new Map(b.units.map((u) => {
    const tr = u.track.map((p) => ({ ...p, m: m(p.t), xy: xy(p.at) }));
    const length = tr[0].depth_m ?? UNIT_TYPES[u.type]?.depth ?? 55;
    const kind = kindOf(u.type), drawn = kind === 'ship' ? shipTrack(tr.map((p) => ({ ...p, at: p.xy })), length) : kind === 'air' ? airTrack(tr.map((p) => ({ ...p, at: p.xy }))) : null;
    return [u.id, drawn ? drawn.map((p) => ({ ...p, xy: p.at })) : tr];
  }));
  const types = new Map(b.units.map((u) => [u.id, u.type]));
  // Each side's camp: allied sides share one.
  const camp = new Map(b.sides?.map((d) => [d.id, d.id]) ?? []);
  for (const group of allies) for (const id of group) camp.set(id, group[0]);
  const sameCamp = (a, c) => (camp.get(a) ?? a) === (camp.get(c) ?? c);
  // The side a unit fights for at minute t: a track point's `side` turns it over from then on.
  const turns = new Map(b.units.map((u) => [u.id, u.track.filter((p) => p.side != null).map((p) => ({ m: m(p.t), side: p.side }))]));
  const sideOf = (u, t) => { let s = u.side; for (const x of turns.get(u.id)) { if (x.m > t) break; s = x.side; } return s; };
  /** Where a unit is at minute t: centre in metres, facing, frontage, depth, state. */
  const pos = (id, t) => {
    const tr = tracks.get(id); if (!tr || t < tr[0].m) return null; let i = 0; while (i < tr.length - 1 && tr[i + 1].m <= t) i++;
    const a = tr[i], c = tr[i + 1], T = UNIT_TYPES[types.get(id)], d = T ? [T.frontage, T.depth] : [100, 15];
    const fr = (p) => p.frontage_m ?? d[0], dp = (p) => p.depth_m ?? d[1];
    if (!c) return { x: a.xy[0], y: a.xy[1], f: a.facing ?? 0, w: fr(a), h: dp(a), s: a.state };
    const k = (t - a.m) / (c.m - a.m), turn = (((c.facing ?? 0) - (a.facing ?? 0) + 540) % 360) - 180;
    return { x: a.xy[0] + (c.xy[0] - a.xy[0]) * k, y: a.xy[1] + (c.xy[1] - a.xy[1]) * k, f: (a.facing ?? 0) + turn * k, w: fr(a) + (fr(c) - fr(a)) * k, h: dp(a) + (dp(c) - dp(a)) * k, s: a.state };
  };
  const corners = (p) => { const r = (p.f * Math.PI) / 180, fx = Math.sin(r), fy = Math.cos(r), sx = fy, sy = -fx;
    return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, c]) => [p.x + (sx * a * p.w) / 2 + (fx * c * p.h) / 2, p.y + (sy * a * p.w) / 2 + (fy * c * p.h) / 2]); };
  const overlap = (p, q, slack = 5) => {
    const A = corners(p), B = corners(q);
    for (const Q of [A, B]) for (let i = 0; i < 2; i++) {
      const [x0, y0] = Q[i], [x1, y1] = Q[i + 1], ax = y0 - y1, ay = x1 - x0, L = Math.hypot(ax, ay);
      const pa = A.map(([x, y]) => (x * ax + y * ay) / L), pb = B.map(([x, y]) => (x * ax + y * ay) / L);
      if (Math.max(...pa) < Math.min(...pb) + slack || Math.max(...pb) < Math.min(...pa) + slack) return false;
    }
    return true;
  };
  const t0 = m(b.start), t1 = m(b.end), step = limits.stepMin;

  // Enemies close, friends overlapping.
  const close = new Map(), over = new Map();
  for (let t = t0; t <= t1; t += step) for (let i = 0; i < b.units.length; i++) for (let j = i + 1; j < b.units.length; j++) {
    const u = b.units[i], v = b.units[j], p = pos(u.id, t), q = pos(v.id, t);
    if (!p || !q || p.s === 'gone' || q.s === 'gone') continue;
    const k = `${u.id} × ${v.id}`;
    const ku = kindOf(u.type), kv = kindOf(v.type);
    if (!sameCamp(sideOf(u, t), sideOf(v, t))) {
      if ((u.type === 'artillery' && v.type === 'artillery') || ku === 'air' || kv === 'air') continue;
      if ([p.s, q.s].some((s) => s === 'engaged' || s === 'routed' || s === 'disabled' || s === 'destroyed' || s === 'captured')) continue;
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < limits.closeM) { const c = close.get(k); if (!c || d < c.d) close.set(k, { d, t, s: `${p.s}/${q.s}`, units: [u.id, v.id] }); }
    } else if (ku !== 'air' && ku === kv && overlap(p, q)) { const o = over.get(k); if (!o) over.set(k, { from: t, to: t, min: step, units: [u.id, v.id] }); else { o.to = t; o.min += step; } }
  }
  for (const [k, c] of close) add('close', k, c.units, `enemy units ${Math.round(c.d)} m apart at ${hm(c.t)}, neither engaged (${c.s})`);
  // Passing through each other on the march for a few minutes is allowed: friendly lines did let each other through.
  for (const [k, o] of over) if (o.min > limits.overlapMin) add('overlap', k, o.units, `friendly blocks over each other ${hm(o.from)}–${hm(o.to)}, ${o.min} min`);

  for (const u of b.units) {
    const tr = tracks.get(u.id), written = u.track.map((p) => ({ ...p, m: m(p.t), xy: xy(p.at) }));
    for (let i = 1; i < written.length; i++) {
      const a = written[i - 1], c = written[i], d = Math.hypot(c.xy[0] - a.xy[0], c.xy[1] - a.xy[1]), dt = c.m - a.m;
      const kind = kindOf(u.type), limit = kind === 'air' ? Infinity : kind === 'ship' ? (parseInt(day, 10) >= STEAM ? limits.steamMPerMin : limits.shipMPerMin) : limits.fastMPerMin;
      if (d / Math.max(dt, 0.5) > limit) add('fast', `${u.id} ${hm(a.m)}`, [u.id], `${Math.round(d)} m in ${dt} min, ${hm(a.m)} → ${hm(c.m)}`);
      if (a.state === 'formed' && d > limits.formedM) add('formed', `${u.id} ${hm(a.m)}`, [u.id], `formed at ${hm(a.m)}, yet ${Math.round(d)} m off at ${hm(c.m)}`);
    }
    if (kindOf(u.type) === 'ship' || kindOf(u.type) === 'air') {
      // Coming round too fast, as drawn; a ship turning about between legs under way, as written (an aircraft is flown round).
      let run = null;
      const flush = () => { if (run) add('turn', `${u.id} ${hm(run.from)}`, [u.id], `comes round ${Math.round(run.worst)}° a minute ${hm(run.from)}–${hm(run.to + 1)}, twice as fast as it can or more`); run = null; };
      const air = kindOf(u.type) === 'air', TURN = air ? AIR_TURN : SHIP_TURN;
      const R = air ? AIR_RADIUS : SHIP_RADIUS * (tr[0].h ?? tr[0].depth_m ?? UNIT_TYPES[u.type]?.depth ?? 55);
      for (let t = tr[0].m; t < tr.at(-1).m; t++) {
        const p = pos(u.id, t), q = pos(u.id, t + 1), r = Math.abs(((q.f - p.f + 540) % 360) - 180), v = Math.hypot(q.x - p.x, q.y - p.y);
        if (r > 2 * Math.max(TURN, ((v / R) * 180) / Math.PI)) { if (run && run.to === t - 1) { run.to = t; run.worst = Math.max(run.worst, r); } else { flush(); run = { from: t, to: t, worst: r }; } }
      }
      flush();
      // Pointing off the way it moves, as drawn: sideways or backwards for longer than a turn onto a course takes.
      const minV = air ? AIR_UNDER_WAY : limits.shipDriftMPerMin, minRun = air ? limits.airHeadingMin : limits.shipHeadingMin;
      let off = null;
      const flushOff = () => { if (off && off.to + 1 - off.from >= minRun) add('heading', `${u.id} ${hm(off.from)}`, [u.id], `points up to ${Math.round(off.worst)}° off the way it moves ${hm(off.from)}–${hm(off.to + 1)}; give its facing, or the course it keeps station on`); off = null; };
      // The way it moves over a short stretch against its facing halfway along it (exact on a circle).
      const dt = air ? 0.25 : 1;
      for (let t = tr[0].m; t < tr.at(-1).m; t += dt) {
        const p = pos(u.id, t), q = pos(u.id, t + dt), h = pos(u.id, t + dt / 2), v = Math.hypot(q.x - p.x, q.y - p.y) / dt;
        const way = (Math.atan2(q.x - p.x, q.y - p.y) * 180) / Math.PI, d = Math.abs(((((way - h.f) % 360) + 540) % 360) - 180);
        if (v >= minV && d > limits.headingOff && !['gone', 'destroyed'].includes(p.s)) { if (off && off.to >= t - dt - 1e-9) { off.to = t + dt - 1; off.worst = Math.max(off.worst, d); } else { flushOff(); off = { from: t, to: t + dt - 1, worst: d }; } }
      }
      flushOff();
      if (kindOf(u.type) === 'air') continue;
      const raw = written, sp = (a, c) => Math.hypot(c.xy[0] - a.xy[0], c.xy[1] - a.xy[1]) / Math.max(c.m - a.m, 0.5);
      const course = (a, c) => (Math.atan2(c.xy[0] - a.xy[0], c.xy[1] - a.xy[1]) * 180) / Math.PI;
      for (let i = 1; i + 1 < raw.length; i++) {
        const a = raw[i - 1], p = raw[i], c = raw[i + 1];
        if (sp(a, p) < SHIP_UNDER_WAY || sp(p, c) < SHIP_UNDER_WAY) continue;
        const turn = Math.abs(((course(p, c) - course(a, p) + 540) % 360) - 180);
        if (turn > limits.shipReverse) add('reverse', `${u.id} ${hm(p.m)}`, [u.id], `turns ${Math.round(turn)}° at ${hm(p.m)} between two legs under way; put in the points she wears or tacks at`);
      }
    }
    if (wet) {
      const hits = [];
      for (let t = t0; t <= t1; t += step) { const p = pos(u.id, t); if (p && p.s !== 'gone' && corners(p).some((c) => wet(ll(c)))) hits.push(t); }
      if (hits.length) add('river', u.id, [u.id], `in the river ${hm(hits[0])}–${hm(hits.at(-1))}, ${hits.length * step} min`);
    }
  }

  // Events far from their person; a person not placed at an event's time is an error.
  const personAt = (p, t) => {
    const tr = p.track.map((k) => ({ ...k, m: m(k.t) })); let i = 0; while (i < tr.length - 1 && tr[i + 1].m <= t) i++;
    const place = (k, tt) => (k.with ? pos(k.with, tt) : { x: xy(k.at)[0], y: xy(k.at)[1] });
    const a = tr[i], c = tr[i + 1]; if (t < a.m) return null; if (!c || (a.with && c.with)) return place(a, t);
    const pa = place(a, Math.max(t, a.m)), pc = place(c, c.m); if (!pa || !pc) return null;
    const f = (t - a.m) / (c.m - a.m); return { x: pa.x + (pc.x - pa.x) * f, y: pa.y + (pc.y - pa.y) * f };
  };
  for (const p of b.people || []) for (const e of p.events || []) {
    if (!e.at) continue;
    const t = m(e.t), q = personAt(p, t);
    if (!q) { errors.push(`${p.id} ${hm(t)} ${e.kind}: not placed at the event's time; are the times read right?`); continue; }
    const [ex, ey] = xy(e.at), d = Math.hypot(q.x - ex, q.y - ey);
    if (d > limits.eventM) add('event', `${p.id} ${hm(t)}`, [p.id], `${e.kind} ${Math.round(d)} m from ${p.id}`);
  }
  return { findings, errors };
}

const lines = (text) => text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
/** The allowed keys of an allow file: each line up to a `#`, trimmed (not the `allies:` lines). */
export const readAllow = (text) => new Set(lines(text).filter((l) => !l.startsWith('allies:')));
/** The allow file's `allies:` lines, each a list of side ids. */
export const readAllies = (text) => lines(text).filter((l) => l.startsWith('allies:')).map((l) => l.slice(7).trim().split(/\s+/));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), summary = args.includes('--summary');
  const file = resolve(args.find((a) => !a.startsWith('--')) ?? 'battle.yaml'), root = dirname(file);
  const b = parse(readFileSync(file, 'utf8'));
  const wet = readWet(join(root, 'research/downloads'));
  const allowFile = join(root, 'research/check-allow.txt'), allowText = existsSync(allowFile) ? readFileSync(allowFile, 'utf8') : '';
  const allow = readAllow(allowText);
  const { findings, errors } = checkTracks(b, { wet, allies: readAllies(allowText) });
  const fresh = findings.filter((f) => !allow.has(f.key)), allowed = findings.length - fresh.length;
  const stale = [...allow].filter((k) => !findings.some((f) => f.key === k));
  for (const e of errors) console.log('ERROR', e);
  if (summary) {
    const by = new Map();
    for (const f of fresh) for (const u of f.units) { const k = `${f.kind} ${u}`; by.set(k, (by.get(k) || 0) + 1); }
    for (const [k, n] of [...by].sort((a, c) => c[1] - a[1])) console.log(`${String(n).padStart(4)}  ${k}`);
  } else for (const f of fresh) console.log(`${f.text}\n  allow: ${f.key}`);
  for (const k of stale) console.log(`allowed but not found (remove it from check-allow.txt): ${k}`);
  console.log(`${fresh.length} finding(s), ${allowed} allowed, ${errors.length} error(s)${wet ? '' : '; the river not checked (no research/downloads/wet.json)'}`);
  process.exit(fresh.length || errors.length ? 1 : 0);
}
