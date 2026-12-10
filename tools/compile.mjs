// Checks a battle.yaml and compiles it for the site: times become minutes from
// midnight of the battle's first day, places become metres east and north of
// the view's centre (site/battle-time.js). Returns { battle, errors, warnings }.
// The format is in README.md ("battle.yaml").
import { isTime, minutes, projection } from '../site/battle-time.js';
import { ECHELONS, INKS, PERSON_EVENTS, TERRAIN_KINDS, TOP_KEYS, UNIT_STATES, UNIT_TYPES } from '../site/lists.js';

const isLonLat = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
const ID = /^[a-z0-9][a-z0-9-]*$/;

export function compileBattle(b, { terrain = null } = {}) {
  const errors = [], warnings = [];
  const err = (m) => errors.push(m), warn = (m) => warnings.push(m);
  if (!b || typeof b !== 'object') return { battle: null, errors: ['battle.yaml is empty'], warnings };
  for (const k of Object.keys(b)) if (!TOP_KEYS.includes(k)) err(`unknown top-level key ${k}`);
  if (!b.id || !ID.test(b.id)) err('id: lower-case letters, digits and hyphens');
  if (!b.name) err('name is missing');
  if (!isTime(b.start) || !isTime(b.end)) { err('start and end must be battle times, "YYYY-MM-DDTHH:MM"'); return { battle: null, errors, warnings }; }
  const day = b.start.slice(0, 10);
  const t0 = minutes(b.start, day), t1 = minutes(b.end, day);
  if (t1 <= t0) err('end must come after start');
  const time = (t, where) => {
    if (!isTime(t)) { err(`${where}: time ${JSON.stringify(t)} is not "YYYY-MM-DDTHH:MM"`); return t0; }
    const m = minutes(t, day);
    if (m < t0 || m > t1) err(`${where}: ${t} is outside the battle (${b.start} – ${b.end})`);
    return m;
  };
  const v = b.view || {};
  if (!isLonLat(v.center) || !Array.isArray(v.size_km) || v.size_km.length !== 2 || !v.size_km.every((n) => n > 0)) {
    err('view needs center: [lon, lat] and size_km: [width, height]');
    return { battle: null, errors, warnings };
  }
  const proj = projection(v.center);
  const halfW = v.size_km[0] * 500, halfH = v.size_km[1] * 500;
  const place = (p, where, inside = true) => {
    if (!isLonLat(p)) { err(`${where}: expected [lon, lat], got ${JSON.stringify(p)}`); return [0, 0]; }
    const xy = proj.toXY(p);
    if (inside && (Math.abs(xy[0]) > halfW * 1.5 || Math.abs(xy[1]) > halfH * 1.5)) warn(`${where}: ${JSON.stringify(p)} lies well outside the view`);
    return xy.map((n) => Math.round(n * 10) / 10);
  };

  // Sides.
  const sides = (b.sides || []).map((s, i) => {
    const where = `sides[${i}]`;
    if (!s.id || !ID.test(s.id)) err(`${where}: id`);
    if (!s.name) err(`${where}: name`);
    if (!INKS.includes(s.ink)) err(`${where}: ink must be one of ${INKS.join(', ')}`);
    return { id: s.id, name: s.name, ink: s.ink, polities: s.polities || [] };
  });
  const sideIds = new Set(sides.map((s) => s.id));
  if (sides.length < 2) err('a battle needs at least two sides');

  // Terrain: the hillshade (tools/terrain.mjs) and features drawn from period maps.
  const T = b.terrain || {};
  const features = (T.features || []).map((f, i) => {
    const where = `terrain.features[${i}] (${f.name || f.kind})`;
    const shape = TERRAIN_KINDS[f.kind];
    if (!shape) { err(`${where}: kind must be one of ${Object.keys(TERRAIN_KINDS).join(', ')}`); return null; }
    if (!f.source) warn(`${where}: no source`);
    const out = { kind: f.kind, name: f.name || '' };
    if (shape === 'area') {
      const polys = f.polygons || (f.polygon ? [f.polygon] : null);
      if (!polys) { err(`${where}: needs polygon or polygons`); return null; }
      out.polygons = polys.map((ring, j) => ring.map((p, k) => place(p, `${where} polygon ${j} point ${k}`)));
    } else if (shape === 'line') {
      const lines = f.lines || (f.line ? [f.line] : null);
      if (!lines) { err(`${where}: needs line or lines`); return null; }
      out.lines = lines.map((line, j) => line.map((p, k) => place(p, `${where} line ${j} point ${k}`)));
      if (f.width_m) out.width = f.width_m;
    } else {
      if (!f.at) { err(`${where}: needs at`); return null; }
      out.at = place(f.at, where);
    }
    if (f.from) out.from = time(f.from, where);
    if (f.until) out.until = time(f.until, where);
    return out;
  }).filter(Boolean);

  // People first, so units can name their commanders.
  const personIds = new Set((b.people || []).map((p) => p.id));
  const unitIds = new Set((b.units || []).map((u) => u.id));

  const units = (b.units || []).map((u, i) => {
    const where = `units[${i}] (${u.id})`;
    if (!u.id || !ID.test(u.id)) err(`${where}: id`);
    if (!sideIds.has(u.side)) err(`${where}: side ${u.side} is not one of the sides`);
    const type = UNIT_TYPES[u.type];
    if (!type) err(`${where}: type must be one of ${Object.keys(UNIT_TYPES).join(', ')}`);
    if (u.echelon && !(u.echelon in ECHELONS)) err(`${where}: echelon must be one of ${Object.keys(ECHELONS).join(', ')}`);
    if (u.commander && !personIds.has(u.commander)) err(`${where}: commander ${u.commander} is not one of the people`);
    if (!Array.isArray(u.track) || !u.track.length) { err(`${where}: needs a track`); return null; }
    let last = -Infinity;
    const track = u.track.map((p, k) => {
      const w = `${where} track[${k}]`;
      const m = time(p.t, w);
      if (m < last) err(`${w}: out of time order`);
      last = m;
      if (p.state && !UNIT_STATES.includes(p.state)) err(`${w}: state must be one of ${UNIT_STATES.join(', ')}`);
      const pt = { m, at: place(p.at, w) };
      if (p.facing != null) pt.facing = Number(p.facing);
      pt.frontage = p.frontage_m ?? type?.frontage;
      pt.depth = p.depth_m ?? type?.depth;
      pt.state = p.state || 'formed';
      if (p.strength != null) pt.strength = p.strength;
      if (p.note) pt.note = p.note;
      return pt;
    });
    // A state carries on until a point changes it.
    for (let k = 1; k < track.length; k++) if (!u.track[k].state) track[k].state = track[k - 1].state === 'moving' ? 'formed' : track[k - 1].state;
    return { id: u.id, side: u.side, name: u.name || u.id, short: u.short || '', type: u.type, echelon: u.echelon || '', strength: u.strength ?? null, commander: u.commander || null, track };
  }).filter(Boolean);

  const people = (b.people || []).map((p, i) => {
    const where = `people[${i}] (${p.id})`;
    if (!p.id || !ID.test(p.id)) err(`${where}: id`);
    if (!p.name) err(`${where}: name`);
    if (!sideIds.has(p.side)) err(`${where}: side ${p.side} is not one of the sides`);
    if (!Array.isArray(p.track) || !p.track.length) { err(`${where}: needs a track`); return null; }
    let last = -Infinity;
    const track = p.track.map((q, k) => {
      const w = `${where} track[${k}]`;
      const m = time(q.t, w);
      if (m < last) err(`${w}: out of time order`);
      last = m;
      if (q.with) { if (!unitIds.has(q.with)) err(`${w}: with ${q.with} is not one of the units`); return { m, with: q.with }; }
      return { m, at: place(q.at, w) };
    });
    const events = (p.events || []).map((e, k) => {
      const w = `${where} events[${k}]`;
      if (!PERSON_EVENTS.includes(e.kind)) err(`${w}: kind must be one of ${PERSON_EVENTS.join(', ')}`);
      const out = { m: time(e.t, w), kind: e.kind, text: e.text || '' };
      if (e.at) out.at = place(e.at, w);
      return out;
    });
    return { id: p.id, name: p.name, role: p.role || '', side: p.side, commander: p.commander || null, track, events };
  }).filter(Boolean);

  const moments = (b.moments || []).map((mo, i) => {
    const where = `moments[${i}]`;
    if (!mo.title || !Array.isArray(mo.body)) err(`${where}: needs title and body (a list of paragraphs)`);
    const out = { m: time(mo.t, where), title: mo.title, body: mo.body || [] };
    if (mo.facts) out.facts = mo.facts;
    if (mo.view) {
      if (!isLonLat(mo.view.center) || !Array.isArray(mo.view.size_km)) err(`${where}: view needs center and size_km`);
      else out.view = { center: place(mo.view.center, where), size: mo.view.size_km.map((k) => k * 1000) };
    }
    return out;
  }).sort((a, z) => a.m - z.m);
  if (!moments.length || moments[0].m > t0) warn('no moment at the start: the panel is empty until the first one');

  if (!Array.isArray(b.sources) || !b.sources.length) warn('no sources');

  let hillshade = null;
  if (T.dem) {
    if (!terrain) warn('terrain.dem is set but terrain/terrain.json is missing: run node tools/terrain.mjs');
    else {
      const [w, s, e, n] = terrain.bbox;
      hillshade = { image: 'terrain/hillshade.png', sw: place([w, s], 'terrain bbox', false), ne: place([e, n], 'terrain bbox', false), min: terrain.min, max: terrain.max, interval: terrain.interval };
      hillshade.contours = terrain.contours.map((c) => ({ elev: c.elev, lines: c.lines.map((l) => l.map((p) => place(p, 'contour', false))) }));
    }
  }

  const battle = {
    id: b.id, name: b.name, war: b.war || null, step: b.step || null,
    day, start: t0, end: t1,
    view: { center: v.center, size: v.size_km.map((k) => k * 1000) },
    sides, terrain: { hillshade, features }, units, people, moments,
    notes: b.notes || [], sources: b.sources || [],
  };
  return { battle, errors, warnings };
}
