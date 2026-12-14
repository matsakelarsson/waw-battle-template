// Checks a battle.yaml and compiles it for the site: times become minutes from
// midnight of the battle's first day, places become metres east and north of
// the view's centre (site/battle-time.js). Returns { battle, errors, warnings }.
// The format is in README.md ("battle.yaml").
import { isTime, minutes, projection } from '../site/battle-time.js';
import { ECHELONS, GROUND_KINDS, INKS, LANDFORM_KINDS, KEYS, PERSON_EVENTS, TERRAIN_KINDS, UNIT_STATES, UNIT_TYPES } from '../site/lists.js';

/** Chaikin's corner cutting, three times: a smooth curve near the points, through both ends. */
const SMOOTH = new Set(['road', 'track', 'railway', 'stream', 'river', 'ditch']);
function smooth(line) {
  let pts = line;
  for (let k = 0; k < 3 && pts.length > 2; k++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      next.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return thin(pts, 0.25).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}
/** Douglas–Peucker in metres: the smoothed curve's points that stray less than `tol` from it go (a long, gentle bend needs few). */
function thin(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(), [ax, ay] = pts[a], [bx, by] = pts[b], L = Math.hypot(bx - ax, by - ay) || 1;
    let best = 0, k = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L; if (d > best) { best = d; k = i; } }
    if (best > tol) { keep[k] = 1; st.push([a, k], [k, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// A battle across the 180° meridian writes the longitudes past it on from the
// view's side, as continuous values (179.5° E is -180.5 beside Midway), so
// they are allowed up to 360° either way.
const isLonLat = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 360 && Math.abs(p[1]) <= 90;
const ID = /^[a-z0-9][a-z0-9-]*$/;
/** Whether point p lies inside ring (both [lon, lat]), by the even-odd rule. */
const inRing = (p, ring) => { let c = false; for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) { const [xi, yi] = ring[i], [xk, yk] = ring[k]; if ((yi > p[1]) !== (yk > p[1]) && p[0] < ((xk - xi) * (p[1] - yi)) / (yk - yi) + xi) c = !c; } return c; };

/**
 * The places the moments can name: every named feature, the settlements its
 * blocks belong to, and the ground areas drawn with a label. Each is found in
 * the text under its name, under the name without a trailing "(…)" and the
 * capitalised name inside it ("Redoubt No. 1 (Canrobert's Hill)" is also
 * "Redoubt No. 1" and "Canrobert's Hill"), with a leading "The" also as "the",
 * and under its aliases. Features sharing a name are one place.
 */
export function gazetteer(features, ground) {
  const byName = new Map();
  const add = (name, ref, pts, aliases = []) => {
    if (!byName.has(name)) byName.set(name, { name, features: [], areas: [], box: [Infinity, Infinity, -Infinity, -Infinity], names: new Set() });
    const p = byName.get(name);
    if (ref.f != null) p.features.push(ref.f); else p.areas.push(ref.a);
    for (const [x, y] of pts) { p.box[0] = Math.min(p.box[0], x); p.box[1] = Math.min(p.box[1], y); p.box[2] = Math.max(p.box[2], x); p.box[3] = Math.max(p.box[3], y); }
    const plain = name.replace(/\s*\(([^)]*)\)\s*$/, '');
    for (const n of [name, plain, ...(/\(([A-Z][^)]*)\)\s*$/.exec(name)?.slice(1) || []), ...aliases]) {
      p.names.add(n);
      if (/^The /.test(n)) p.names.add(`the ${n.slice(4)}`);
    }
  };
  const points = (f) => f.at ? [f.at] : (f.lines || f.polygons || []).flat();
  features.forEach((f, i) => {
    if (f.name && f.kind !== 'block') add(f.name, { f: i }, points(f), f.aliases);
    if (f.kind === 'block' && f.settlement) add(f.settlement, { f: i }, points(f));
  });
  ground.areas.forEach((a, i) => { if (a.label) add(a.label, { a: i }, a.polygons.flat(), a.aliases); });
  return [...byName.values()].map((p) => ({ name: p.name, features: p.features, areas: p.areas, box: p.box.map((v) => Math.round(v)), names: [...p.names] }));
}

/** Where `text` names a place: [from, to, place index] for each mention, longest names first, none overlapping. */
export function mentions(text, places) {
  const names = places.flatMap((p, i) => p.names.map((n) => [n, i])).sort((a, z) => z[0].length - a[0].length);
  const found = [], word = /[\p{L}\p{N}]/u;
  for (const [n, i] of names) {
    for (let k = text.indexOf(n); k !== -1; k = text.indexOf(n, k + 1)) {
      const a = k, z = k + n.length;
      if (word.test(text[a - 1] || '') || word.test(text[z] || '')) continue;
      if (found.some(([b, y]) => a < y && z > b)) continue;
      found.push([a, z, i]);
    }
  }
  return found.sort((a, z) => a[0] - z[0]);
}

/**
 * The estimated ground's height at a place ([lon, lat]), from the coarse grid
 * tools/terrain.mjs writes into terrain.json (`elevation`); null outside it.
 */
export function heightAt(terrain, [lon, lat]) {
  const E = terrain?.elevation;
  if (!E) return null;
  if (!E.cells) { const b = Buffer.from(E.data, 'base64'); E.cells = new Int16Array(b.buffer, b.byteOffset, b.length / 2); }
  const [w, s, e, n] = terrain.bbox;
  const fx = ((lon - w) / (e - w)) * (terrain.width / E.cell) - 0.5, fy = ((n - lat) / (n - s)) * (terrain.height / E.cell) - 0.5;
  if (fx < 0 || fy < 0 || fx > E.width - 1 || fy > E.height - 1) return null;
  const i = Math.min(E.width - 2, Math.floor(fx)), j = Math.min(E.height - 2, Math.floor(fy)), u = fx - i, v = fy - j;
  const c = (I, J) => E.cells[J * E.width + I] / 10;
  return (c(i, j) * (1 - u) + c(i + 1, j) * u) * (1 - v) + (c(i, j + 1) * (1 - u) + c(i + 1, j + 1) * u) * v;
}

/**
 * Where a road climbs: marks every `spacing` metres or so along a line (in
 * metres) where the grade over 100 m is 5 % or more, as [x, y, ux, uy, level],
 * (ux, uy) pointing uphill along the road and level 1 (5-9 %), 2 (9-13 %) or 3
 * (steeper), as road maps mark them with chevrons.
 */
export function gradeMarks(line, height, spacing = 140) {
  // Points every 20 m along the line, with their heights.
  const pts = [];
  let d = 0;
  for (let k = 1; k < line.length; k++) {
    const [x0, y0] = line[k - 1], [x1, y1] = line[k], L = Math.hypot(x1 - x0, y1 - y0);
    for (; d < L; d += 20) pts.push({ x: x0 + ((x1 - x0) * d) / L, y: y0 + ((y1 - y0) * d) / L });
    d -= L;
  }
  pts.push({ x: line.at(-1)[0], y: line.at(-1)[1] });
  for (const p of pts) p.z = height([p.x, p.y]);
  const marks = [];
  let last = -Infinity;
  for (let i = 2; i < pts.length - 2; i++) {
    const a = pts[Math.max(0, i - 3)], b = pts[Math.min(pts.length - 1, i + 3)];
    if (a.z == null || b.z == null) continue;
    const run = Math.hypot(b.x - a.x, b.y - a.y);
    if (run < 60) continue;
    const grade = (b.z - a.z) / run, g = Math.abs(grade);
    if (g < 0.05 || i * 20 - last < spacing) continue;
    const sign = grade > 0 ? 1 : -1, ux = ((b.x - a.x) / run) * sign, uy = ((b.y - a.y) / run) * sign;
    marks.push([Math.round(pts[i].x), Math.round(pts[i].y), +ux.toFixed(3), +uy.toFixed(3), g < 0.09 ? 1 : g < 0.13 ? 2 : 3]);
    last = i * 20;
  }
  return marks;
}

export function compileBattle(b, { terrain = null } = {}) {
  const errors = [], warnings = [];
  const err = (m) => errors.push(m), warn = (m) => warnings.push(m);
  if (!b || typeof b !== 'object') return { battle: null, errors: ['battle.yaml is empty'], warnings };
  // Only the keys each part may have (site/lists.js, KEYS); `hint` says where a known mistake belongs.
  const keys = (o, kind, where, hint = {}) => {
    if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o)) if (!KEYS[kind].includes(k)) err(`${where}: unknown key ${k}${hint[k] ? ` (${hint[k]})` : ''}`);
  };
  keys(b, 'top', 'battle.yaml');
  if (!b.id || !ID.test(b.id)) err('id: lower-case letters, digits and hyphens');
  if (!b.name) err('name is missing');
  if (!isTime(b.start) || !isTime(b.end)) { err('start and end must be battle times, "YYYY-MM-DDTHH:MM"'); return { battle: null, errors, warnings }; }
  const day = b.start.split('T')[0];
  const t0 = minutes(b.start, day), t1 = minutes(b.end, day);
  if (t1 <= t0) err('end must come after start');
  const time = (t, where) => {
    if (!isTime(t)) { err(`${where}: time ${JSON.stringify(t)} is not "YYYY-MM-DDTHH:MM"`); return t0; }
    const m = minutes(t, day);
    if (m < t0 || m > t1) err(`${where}: ${t} is outside the battle (${b.start} – ${b.end})`);
    return m;
  };
  // Battle times are local mean time unless utc_offset says what clock they keep.
  let utcOffset = null;
  if (b.utc_offset != null) {
    const o = /^([+-])(\d\d):(\d\d)$/.exec(b.utc_offset);
    if (!o) err(`utc_offset: ${JSON.stringify(b.utc_offset)} is not "+HH:MM" or "-HH:MM"`);
    else utcOffset = (o[1] === '-' ? -1 : 1) * (Number(o[2]) + Number(o[3]) / 60);
  }
  const v = b.view || {};
  keys(v, 'view', 'view');
  if (!isLonLat(v.center) || !Array.isArray(v.size_km) || v.size_km.length !== 2 || !v.size_km.every((n) => n > 0)) {
    err('view needs center: [lon, lat] and size_km: [width, height]');
    return { battle: null, errors, warnings };
  }
  const proj = projection(v.center);
  const halfW = v.size_km[0] * 500, halfH = v.size_km[1] * 500;
  const farOff = new Set();
  const place = (p, where, inside = true) => {
    if (!isLonLat(p)) { err(`${where}: expected [lon, lat], got ${JSON.stringify(p)}`); return [0, 0]; }
    const xy = proj.toXY(p);
    const item = where.replace(/ (polygon|line|point) \d+.*$/, '');
    if (inside && (Math.abs(xy[0]) > halfW * 2 || Math.abs(xy[1]) > halfH * 2) && !farOff.has(item)) { farOff.add(item); warn(`${item}: ${JSON.stringify(p)} lies well outside the view`); }
    return xy.map((n) => Math.round(n * 10) / 10);
  };

  // Sides.
  const sides = (b.sides || []).map((s, i) => {
    const where = `sides[${i}]`;
    keys(s, 'side', where);
    if (!s.id || !ID.test(s.id)) err(`${where}: id`);
    if (!s.name) err(`${where}: name`);
    if (!INKS.includes(s.ink)) err(`${where}: ink must be one of ${INKS.join(', ')}`);
    return { id: s.id, name: s.name, ink: s.ink, polities: s.polities || [] };
  });
  const sideIds = new Set(sides.map((s) => s.id));
  if (sides.length < 2) err('a battle needs at least two sides');

  // Terrain: the hillshade (tools/terrain.mjs) and features drawn from period maps.
  const T = b.terrain || {};
  keys(T, 'terrain', 'terrain', { dem: 'terrain.dem is now terrain.relief: README, "Terrain"' });
  if (T.relief) {
    keys(T.relief, 'relief', 'terrain.relief');
    if (T.relief.elevation) keys(T.relief.elevation, 'elevation', 'terrain.relief.elevation');
    (T.relief.exclude || []).forEach((x, i) => keys(x, 'exclude', `terrain.relief.exclude[${i}] (${x.name})`));
    (T.relief.landforms || []).forEach((l, i) => keys(l, 'landform', `terrain.relief.landforms[${i}] (${l.name || l.kind})`));
  }
  const features = (T.features || []).map((f, i) => {
    const where = `terrain.features[${i}] (${f.name || f.kind})`;
    keys(f, 'feature', where);
    const shapes = TERRAIN_KINDS[f.kind];
    if (!shapes) { err(`${where}: kind must be one of ${Object.keys(TERRAIN_KINDS).join(', ')}`); return null; }
    if (!f.source) warn(`${where}: no source`);
    const shape = f.polygon || f.polygons ? 'area' : f.line || f.lines ? 'line' : f.at ? (shapes.includes('label') ? 'label' : 'point') : null;
    if (!shape || !shapes.includes(shape)) { err(`${where}: a ${f.kind} needs ${shapes.map((x) => ({ area: 'polygon', line: 'line', point: 'at', label: 'at' })[x]).join(' or ')}`); return null; }
    const out = { kind: f.kind, name: f.name || '' };
    // The open sea round an island or a fleet is one water ring about the whole view, reaching as far as the map
    // can be zoomed out: its far corners are meant, so they are not warned of.
    const around = (ring) => f.kind === 'water' && Array.isArray(ring) && ring.every(isLonLat) && inRing(v.center, ring);
    if (shape === 'area') out.polygons = (f.polygons || [f.polygon]).map((ring, j) => { const far = around(ring); return ring.map((p, k) => place(p, `${where} polygon ${j} point ${k}`, !far)); });
    else if (shape === 'line') {
      out.lines = (f.lines || [f.line]).map((line, j) => line.map((p, k) => place(p, `${where} line ${j} point ${k}`)));
      // Roads and waters bend; they are drawn through their points as smooth curves.
      if (SMOOTH.has(f.kind) && f.smooth !== false) out.lines = out.lines.map(smooth);
      if (f.width_m) out.width = f.width_m;
    } else out.at = place(f.at, where);
    if (f.text) out.text = f.text;
    if (f.named === false) out.named = false;   // drawn without its name (tap it for the name)
    if (f.aliases != null) {
      if (!Array.isArray(f.aliases) || !f.aliases.every((a) => typeof a === 'string' && a.trim())) err(`${where}: aliases must be a list of names`);
      else out.aliases = f.aliases;   // other names the moments use for it ("No. 4" for "Redoubt No. 4")
    }
    if (f.settlement) out.settlement = f.settlement;
    if (f.from) out.from = time(f.from, where);
    if (f.until) out.until = time(f.until, where);
    return out;
  }).filter(Boolean);

  // The ground: what most of the field was, and the areas that differ.
  const G = T.ground || {};
  keys(G, 'ground', 'terrain.ground');
  keys(G.default, 'groundDefault', 'terrain.ground.default');
  const groundKind = (g, where) => { if (!GROUND_KINDS[g?.kind]) { err(`${where}: kind must be one of ${Object.keys(GROUND_KINDS).join(', ')}`); return false; } return true; };
  const ground = { default: null, areas: [] };
  if (G.default && groundKind(G.default, 'terrain.ground.default')) ground.default = { kind: G.default.kind, text: G.default.text || GROUND_KINDS[G.default.kind].text };
  ground.areas = (G.areas || []).map((g, i) => {
    const where = `terrain.ground.areas[${i}] (${g.name || g.kind})`;
    keys(g, 'area', where);
    if (!groundKind(g, where)) return null;
    if (!g.source) warn(`${where}: no source`);
    const polys = g.polygons || (g.polygon ? [g.polygon] : null);
    if (!polys) { err(`${where}: needs polygon or polygons`); return null; }
    const out = { kind: g.kind, name: g.name || '', label: g.label ?? (['woods', 'marsh'].includes(g.kind) ? g.name || '' : ''), text: g.text || GROUND_KINDS[g.kind].text, estimate: !!g.estimate, polygons: polys.map((ring, j) => ring.map((p, k) => place(p, `${where} polygon ${j} point ${k}`))) };
    if (g.aliases != null) {
      // Other names the moments use for it; only an area with a label is a place they can name.
      if (!out.label) err(`${where}: aliases need a label (only woods and marsh are labelled unless label: says so)`);
      else if (!Array.isArray(g.aliases) || !g.aliases.every((a) => typeof a === 'string' && a.trim())) err(`${where}: aliases must be a list of names`);
      else out.aliases = g.aliases;
    }
    return out;
  }).filter(Boolean);
  for (const [i, l] of (T.relief?.landforms || []).entries()) if (!LANDFORM_KINDS.includes(l.kind)) err(`terrain.relief.landforms[${i}]: kind must be one of ${LANDFORM_KINDS.join(', ')}`);

  // People first, so units can name their commanders.
  const personIds = new Set((b.people || []).map((p) => p.id));
  const unitIds = new Set((b.units || []).map((u) => u.id));

  const units = (b.units || []).map((u, i) => {
    const where = `units[${i}] (${u.id})`;
    keys(u, 'unit', where);
    if (!u.id || !ID.test(u.id)) err(`${where}: id`);
    if (!sideIds.has(u.side)) err(`${where}: side ${u.side} is not one of the sides`);
    const type = UNIT_TYPES[u.type];
    if (!type) err(`${where}: type must be one of ${Object.keys(UNIT_TYPES).join(', ')}`);
    if (u.echelon && !(u.echelon in ECHELONS)) err(`${where}: echelon must be one of ${Object.keys(ECHELONS).join(', ')}`);
    if (u.commander && !personIds.has(u.commander)) err(`${where}: commander ${u.commander} is not one of the people`);
    if (u.named != null && u.named !== false) err(`${where}: named can only be false (drawn without its name)`);
    if (!Array.isArray(u.track) || !u.track.length) { err(`${where}: needs a track`); return null; }
    let last = -Infinity;
    const track = u.track.map((p, k) => {
      const w = `${where} track[${k}]`;
      keys(p, 'unitPoint', w);
      const m = time(p.t, w);
      if (m < last) err(`${w}: out of time order`);
      last = m;
      // Frontage and depth are not carried on from the point before: one left out falls back to the type's.
      for (const key of ['frontage_m', 'depth_m']) if (p[key] == null && k && u.track[k - 1][key] != null) warn(`${w}: no ${key}, so it is drawn at the ${u.type}'s default, not the ${u.track[k - 1][key]} m before`);
      if (p.state && !UNIT_STATES.includes(p.state)) err(`${w}: state must be one of ${UNIT_STATES.join(', ')}`);
      const pt = { m, at: place(p.at, w) };
      if (p.facing != null) pt.facing = Number(p.facing);
      pt.frontage = p.frontage_m ?? type?.frontage;
      pt.depth = p.depth_m ?? type?.depth;
      pt.state = p.state || 'formed';
      if (p.strength != null) pt.strength = p.strength;
      if (p.note) pt.note = p.note;
      if (p.side != null && !sideIds.has(p.side)) err(`${w}: side ${p.side} is not one of the sides`);
      return pt;
    });
    // A state carries on until a point changes it.
    for (let k = 1; k < track.length; k++) if (!u.track[k].state) track[k].state = track[k - 1].state === 'moving' ? 'formed' : track[k - 1].state;
    // Going over to another side: from that point on it fights, and is drawn, for that side.
    const turns = u.track.flatMap((p, k) => (p.side != null ? [{ m: track[k].m, side: p.side }] : []));
    return { id: u.id, side: u.side, ...(turns.length && { turns }), name: u.name || u.id, short: u.short || '', type: u.type, echelon: u.echelon || '', strength: u.strength ?? null, commander: u.commander || null, ...(u.named === false && { named: false }), track };
  }).filter(Boolean);

  const people = (b.people || []).map((p, i) => {
    const where = `people[${i}] (${p.id})`;
    keys(p, 'person', where);
    if (!p.id || !ID.test(p.id)) err(`${where}: id`);
    if (!p.name) err(`${where}: name`);
    if (!sideIds.has(p.side)) err(`${where}: side ${p.side} is not one of the sides`);
    if (!Array.isArray(p.track) || !p.track.length) { err(`${where}: needs a track`); return null; }
    let last = -Infinity;
    const track = p.track.map((q, k) => {
      const w = `${where} track[${k}]`;
      keys(q, 'personPoint', w);
      const m = time(q.t, w);
      if (m < last) err(`${w}: out of time order`);
      last = m;
      if (q.with) { if (!unitIds.has(q.with)) err(`${w}: with ${q.with} is not one of the units`); return { m, with: q.with }; }
      return { m, at: place(q.at, w) };
    });
    const events = (p.events || []).map((e, k) => {
      const w = `${where} events[${k}]`;
      keys(e, 'event', w);
      if (!PERSON_EVENTS.includes(e.kind)) err(`${w}: kind must be one of ${PERSON_EVENTS.join(', ')}`);
      const out = { m: time(e.t, w), kind: e.kind, text: e.text || '' };
      if (e.at) out.at = place(e.at, w);
      return out;
    });
    return { id: p.id, name: p.name, role: p.role || '', side: p.side, commander: p.commander || null, track, events };
  }).filter(Boolean);

  const moments = (b.moments || []).map((mo, i) => {
    const where = `moments[${i}]`;
    keys(mo, 'moment', where);
    keys(mo.view, 'view', `${where} view`);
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
  for (let i = 1; i < moments.length; i++) if (moments[i].m === moments[i - 1].m) err(`moments "${moments[i - 1].title}" and "${moments[i].title}" are at the same time: only one would ever be shown`);

  if (!Array.isArray(b.sources) || !b.sources.length) warn('no sources');
  else b.sources.forEach((s, i) => keys(s, 'source', `sources[${i}]`));

  // The weather: haze over the day, the sun through the cloud, the wind, fires. The light
  // itself follows the sun, from the date and the place.
  let weather = null;
  if (b.weather) {
    const W = b.weather, where = 'weather';
    weather = { text: W.text || '', source: W.source || '' };
    keys(W, 'weather', where, { light: 'the light now follows the sun, from the date and the place; give utc_offset if times are not local mean time: README, "battle.yaml"' });
    for (const part of ['haze', 'sun']) (W[part] || []).forEach((h, i) => keys(h, 'weatherPoint', `${where}.${part}[${i}]`));
    keys(W.wind, 'wind', `${where}.wind`);
    const anyTime = (t, w) => { if (!isTime(t)) { err(`${w}: time ${JSON.stringify(t)} is not "YYYY-MM-DDTHH:MM"`); return t0; } return minutes(t, day); };
    if (W.haze) weather.haze = W.haze.map((h, i) => {
      if (!(h.amount >= 0 && h.amount <= 1)) err(`${where}.haze[${i}]: amount from 0 (clear) to 1 (thick)`);
      return { m: anyTime(h.t, `${where}.haze[${i}]`), amount: h.amount };
    }).sort((a, z) => a.m - z.m);
    if (W.sun) weather.sun = W.sun.map((h, i) => {
      if (!(h.amount >= 0 && h.amount <= 1)) err(`${where}.sun[${i}]: amount from 0 (hidden by cloud) to 1 (clear)`);
      return { m: anyTime(h.t, `${where}.sun[${i}]`), amount: h.amount };
    }).sort((a, z) => a.m - z.m);
    if (W.wind) {
      if (W.wind.kmh != null && !(W.wind.kmh >= 0 && W.wind.from >= 0 && W.wind.from <= 360)) err(`${where}.wind: from (degrees, where it blows from) and kmh`);
      weather.wind = { from: W.wind.from ?? 0, kmh: W.wind.kmh ?? null };
    }
    weather.fires = (W.fires || []).map((f, i) => {
      const w = `${where}.fires[${i}]`;
      keys(f, 'fire', w);
      if (!f.name || !f.from || !f.at === !f.with) err(`${w}: needs name, from, and at or with (a unit it burns aboard)`);
      if (f.with && !(b.units || []).some((u) => u.id === f.with)) err(`${w}: with ${f.with}: no such unit`);
      return { name: f.name, ...(f.with ? { with: f.with } : { at: place(f.at, w) }), radius: f.radius_m || 100, from: time(f.from, w), until: f.until ? time(f.until, w) : null, text: f.text || '' };
    });
  }

  const places = gazetteer(features, ground);
  for (const mo of moments) {
    mo.links = mo.body.map((text) => mentions(text, places));
    mo.places = [...new Set(mo.links.flat().map((l) => l[2]))];
  }

  let hillshade = null;
  if (T.relief) {
    if (!terrain) warn('terrain.relief is set but terrain/terrain.json is missing: run node tools/terrain.mjs');
    else {
      const [w, s, e, n] = terrain.bbox;
      hillshade = { image: 'terrain/hillshade.png', sw: place([w, s], 'terrain bbox', false), ne: place([e, n], 'terrain bbox', false), min: terrain.min, max: terrain.max, interval: terrain.interval, method: terrain.method };
      hillshade.contours = terrain.contours.map((c) => ({ elev: c.elev, lines: c.lines.map((l) => l.map((p) => place(p, 'contour', false))) }));
      // How steep the roads and tracks are, on the ground as estimated.
      if (terrain.elevation) {
        const height = (xy) => heightAt(terrain, proj.toLonLat(xy));
        for (const f of features) if ((f.kind === 'road' || f.kind === 'track') && f.lines) {
          const marks = f.lines.flatMap((l) => gradeMarks(l, height));
          if (marks.length) f.grades = marks;
        }
      }
    }
  }

  const battle = {
    id: b.id, name: b.name, war: b.war || null, step: b.step || null,
    day, start: t0, end: t1, utc_offset: utcOffset,
    view: { center: v.center, size: v.size_km.map((k) => k * 1000) },
    sides, terrain: { hillshade, ground, features }, places, units, people, moments, weather,
    notes: b.notes || [], sources: b.sources || [],
  };
  return { battle, errors, warnings };
}
