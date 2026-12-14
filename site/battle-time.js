// Battle time and the battlefield's flat projection: what the build, the site
// and the tests all need, in one place (World at War's CODING_STANDARDS,
// "One source of truth").
//
// Battle time is local clock time, written "YYYY-MM-DDTHH:MM" in battle.yaml
// and counted here in minutes from midnight at the start of the battle's first
// day, so a battle that runs past midnight goes on past 1440.

const M_PER_DEG_LAT = 110540;
const M_PER_DEG_LON = 111320;

/** A flat projection in metres east and north of `center` ([lon, lat]); exact enough over 20 km or so. */
export function projection([lon0, lat0]) {
  const kx = M_PER_DEG_LON * Math.cos((lat0 * Math.PI) / 180);
  return {
    toXY: ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * M_PER_DEG_LAT],
    toLonLat: ([x, y]) => [lon0 + x / kx, lat0 + y / M_PER_DEG_LAT],
  };
}

// A year before 1 has a minus sign and is counted as historians count it, with
// no year 0, as in World at War: "-490-09-12" is 12 September 490 BCE. Dates
// before 15 October 1582 are Julian, as historians give them; later ones are
// Gregorian.
const DAY = /^(-?)(\d{1,4})-(\d{2})-(\d{2})$/;
const TIME = /^(-?\d{1,4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

/** A date's year (counted with a 0: 490 BCE is -489), month and day, and whether it is Gregorian; null if no such day was. */
function dateOf(day) {
  const d = DAY.exec(day);
  if (!d || Number(d[2]) === 0) return null;
  const Y = d[1] ? 1 - Number(d[2]) : Number(d[2]), M = Number(d[3]), D = Number(d[4]);
  const gregorian = Y > 1582 || (Y === 1582 && (M > 10 || (M === 10 && D >= 15)));
  const leap = Y % 4 === 0 && (!gregorian || Y % 100 !== 0 || Y % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][M - 1];
  if (!days || D < 1 || D > days || (Y === 1582 && M === 10 && D > 4 && D < 15)) return null;   // 5–14 October 1582 never were
  return { Y, M, D, gregorian };
}

/** Whether a value is a battle time ("1632-11-16T11:00", "-490-09-12T06:00"). */
export const isTime = (t) => typeof t === 'string' && TIME.test(t) && dateOf(t.split('T')[0]) !== null;

/** The Julian day number of a date ("YYYY-MM-DD", as above): days counted on through every calendar. */
export function dayNumber(day) {
  const d = dateOf(day);
  if (!d) throw new Error(`not a date: ${day}`);
  const a = Math.floor((14 - d.M) / 12), y = d.Y + 4800 - a, mo = d.M + 12 * a - 3;
  const n = d.D + Math.floor((153 * mo + 2) / 5) + 365 * y + Math.floor(y / 4);
  return d.gregorian ? n - Math.floor(y / 100) + Math.floor(y / 400) - 32045 : n - 32083;
}

/** The date `n` days after `day` ("YYYY-MM-DD", as above): Julian before 15 October 1582, Gregorian from then. */
export function dayAfter(day, n) {
  // Richards's inverse of the day number; Julian day 2299161 is 15 October 1582.
  const j = dayNumber(day) + n, greg = j >= 2299161;
  const b = greg ? Math.floor((4 * (j + 32044) + 3) / 146097) : 0;
  const c = greg ? j + 32044 - Math.floor((146097 * b) / 4) : j + 32082;
  const d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor((1461 * d) / 4), m = Math.floor((5 * e + 2) / 153);
  const D = e - Math.floor((153 * m + 2) / 5) + 1, M = m + 3 - 12 * Math.floor(m / 10), Y = 100 * b + d - 4800 + Math.floor(m / 10);
  const pad = (v) => String(v).padStart(2, '0');
  return `${Y > 0 ? Y : `-${1 - Y}`}-${pad(M)}-${pad(D)}`;
}

/** Minutes from midnight at the start of `day` ("YYYY-MM-DD") to the time `t`. */
export function minutes(t, day) {
  const m = TIME.exec(t);
  if (!m) throw new Error(`not a battle time: ${t}`);
  return (dayNumber(m[1]) - dayNumber(day)) * 1440 + Number(m[2]) * 60 + Number(m[3]);
}

/** A number of minutes as a clock time, "11:05"; on a later day with "+1", "+2"… */
export function clock(m) {
  const whole = Math.floor(m + 1e-6), day = Math.floor(whole / 1440), inDay = whole - day * 1440;
  const hh = String(Math.floor(inDay / 60)).padStart(2, '0'), mm = String(inDay % 60).padStart(2, '0');
  return `${hh}:${mm}${day > 0 ? ` +${day}` : ''}`;
}

/** "HH:MM" (or "HH:MM+1") from an address, in minutes from midnight of day 0; null if it is not one. */
export function parseClock(text) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)(?:\+(\d))?$/.exec(text || '');
  return m ? Number(m[3] || 0) * 1440 + Number(m[1]) * 60 + Number(m[2]) : null;
}

const lerp = (a, b, f) => a + (b - a) * f;
/** The shorter way round from one bearing to another, in degrees. */
export function lerpAngle(a, b, f) {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + d * f + 360) % 360;
}
/** The bearing from one point to another, in degrees clockwise from north, on the flat projection. */
export const bearing = ([x0, y0], [x1, y1]) => ((Math.atan2(x1 - x0, y1 - y0) * 180) / Math.PI + 360) % 360;

/**
 * Where a track stands at minute `m`: { at: [x, y], facing, frontage, depth,
 * state, moving, i } between the two points either side, or null before its
 * first point. After its last point it stays there. Points are
 * { m, at: [x, y], facing?, frontage?, depth?, state? }, in time order; a point
 * without a facing faces the way to the next point (or from the one before).
 * `place(p, m)` may give a point's position at a time (a person riding with a unit).
 */
export function trackAt(points, m, place = (p) => p.at) {
  if (!points.length || m < points[0].m) return null;
  let i = 0;
  while (i + 1 < points.length && points[i + 1].m <= m) i++;
  const p = points[i], q = points[i + 1];
  const facingOf = (k) => {
    const pt = points[k];
    if (pt.facing != null) return pt.facing;
    const a = place(pt, pt.m), next = points[k + 1], prev = points[k - 1];
    if (next) { const b = place(next, next.m); if (a[0] !== b[0] || a[1] !== b[1]) return bearing(a, b); }
    if (prev) { const b = place(prev, prev.m); if (a[0] !== b[0] || a[1] !== b[1]) return bearing(b, a); }
    return 0;
  };
  if (!q) {
    const at = place(p, m);
    return { at, facing: facingOf(i), frontage: p.frontage, depth: p.depth, state: p.state, moving: false, i };
  }
  const f = (m - p.m) / (q.m - p.m);
  const a = place(p, m), b = place(q, m);
  const moved = Math.hypot(place(q, q.m)[0] - place(p, p.m)[0], place(q, q.m)[1] - place(p, p.m)[1]) > 1;
  return {
    at: [lerp(a[0], b[0], f), lerp(a[1], b[1], f)],
    facing: lerpAngle(facingOf(i), facingOf(i + 1), f),
    frontage: p.frontage != null && q.frontage != null ? lerp(p.frontage, q.frontage, f) : p.frontage,
    depth: p.depth != null && q.depth != null ? lerp(p.depth, q.depth, f) : p.depth,
    state: p.state,
    moving: moved,
    i,
  };
}

/** The side a unit fights for at minute `m`: its own, or the last it went over to (compiled `turns`). */
export function sideAt(u, m) {
  let side = u.side;
  for (const t of u.turns || []) { if (t.m > m) break; side = t.side; }
  return side;
}

/** The points a track passed through up to minute `m`, ending where it stands. */
export function pathUntil(points, m) {
  const out = [];
  for (const p of points) { if (p.m > m) break; out.push(p.at); }
  const now = trackAt(points, m);
  if (now) out.push(now.at);
  return out;
}

// A ship sails the way she points: under way her heading is her course, and
// she turns through a bend, not on a corner: on a circle SHIP_RADIUS of her
// lengths across the middle (a 74 in light airs, or a destroyer at speed,
// alike), so the faster she goes the faster she comes round. Slower than
// SHIP_UNDER_WAY she is lying to or drifting, points as her track says, and
// turns towards her next course at SHIP_TURN (her boats towing her round, or
// her screws) before she goes.
export const SHIP_RADIUS = 4;        // ship lengths
export const SHIP_TURN = 8;          // degrees a minute
export const SHIP_UNDER_WAY = 10;    // metres a minute
export const SHIP_WAY = 4;           // minutes she takes to gather way, or to lose it
// Aircraft are flown (airTrack): nose along the way they go, turning no tighter
// than AIR_RADIUS (a formation's turn at 200 to 400 km/h, a rate-one turn or
// gentler); slower than AIR_UNDER_WAY one is on the ground or on deck, and turns
// there at AIR_TURN.
export const AIR_RADIUS = 1500;      // metres
export const AIR_TURN = 90;          // degrees a minute
export const AIR_UNDER_WAY = 100;    // metres a minute
const AIR_AHEAD = 0.25;              // minutes: a pilot steers for the next written point at least this far ahead
const AIR_STEP = 0.05;               // minutes: the step it is flown in

const angleTo = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;

/**
 * A ship's track as she is drawn: corners between legs under way rounded into
 * bends, the heading along the course, and turns in place at SHIP_TURN. Points
 * as for trackAt ({ m, at, facing?, … }), `length` hers in metres; every point keeps its time and its
 * other keys (state, note, strength), and points every minute (every half minute in a bend) through each
 * bend and turn are added between them.
 */
export function shipTrack(points, length = 55) {
  return craftTrack(points, { radius: SHIP_RADIUS * length, turn: SHIP_TURN, underWay: SHIP_UNDER_WAY, way: SHIP_WAY });
}

/**
 * An aircraft's track as it is drawn: flown, not ruled from point to point. It steers for its next written
 * point (the one after when that is under AIR_AHEAD away), turning no tighter than AIR_RADIUS at its speed (or
 * AIR_TURN, when slow), and flies as fast as it needs to get there on time (from half to twice the written pace),
 * so it always points the way it goes, passes over its points and swings wide where the track doubles back.
 * In the last AIR_AHEAD before it lands it closes onto its written place. Slower than AIR_UNDER_WAY and
 * `engaged` (over its target, dropping, laying smoke) it circles its written place at the speed it came in at. On deck or on the ground (slower than AIR_UNDER_WAY) it is where its track says, pointing as given.
 * Points as for trackAt; each written point keeps its time and keys, at the place flown; points every half
 * minute in the air (every tenth of a minute in a turn) are added between.
 */
export function airTrack(points) {
  const n = points.length;
  if (n < 2) return points;
  const legs = [];
  for (let k = 0; k < n - 1; k++) {
    const a = points[k].at, b = points[k + 1].at, dt = points[k + 1].m - points[k].m, d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    legs.push({ dt, v: dt > 0 ? d / dt : 0 });
  }
  const t0 = points[0].m, t1 = points[n - 1].m;
  // Times only go forward here, so the leg is found from the last one.
  let hint = 0;
  const legOf = (m) => { let k = points[hint].m <= m ? hint : 0; while (k < n - 2 && points[k + 1].m <= m) k++; hint = k; return k; };
  const W = (m) => { const k = legOf(m), a = points[k].at, b = points[k + 1].at, f = legs[k].dt > 0 ? Math.min(1, Math.max(0, (m - points[k].m) / legs[k].dt)) : 0; return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)]; };
  // Circling: a slow leg engaged in the air, after one flown. Its pace is the speed it came at.
  for (let k = 0; k < n - 1; k++) {
    const before = k > 0 && (legs[k - 1].v >= AIR_UNDER_WAY || legs[k - 1].circle);
    if (legs[k].v < AIR_UNDER_WAY && points[k].state === 'engaged' && before) legs[k].circle = Math.max(legs[k - 1].pace ?? legs[k - 1].v, AIR_UNDER_WAY);
    legs[k].pace = legs[k].circle || legs[k].v;
  }
  const up = (k) => legs[k].v >= AIR_UNDER_WAY || legs[k].circle;
  const flying = (m) => m < t1 && up(legOf(m));
  const given = (m) => { const k = legOf(m), f = legs[k].dt > 0 ? (m - points[k].m) / legs[k].dt : 0; return lerpAngle(points[k].facing ?? 0, points[k + 1].facing ?? points[k].facing ?? 0, f); };
  // When each flight ends: the first written point after which it is no longer in the air.
  const lands = []; for (let k = n - 2, e = t1; k >= 0; k--) { if (!up(k)) e = points[k].m; lands[k] = up(k) ? e : points[k].m; }
  const landing = (m) => lands[legOf(m)];
  const samples = [];
  let P = null, h = 0, air = false;
  const steps = Math.ceil((t1 - t0) / AIR_STEP);
  for (let i = 0; i <= steps; i++) {
    const m = Math.min(t1, t0 + i * AIR_STEP);
    if (!flying(m)) {
      // On deck or the ground, or come down: where the track says.
      P = W(m); h = air ? h : given(m); air = false;
      samples.push({ m, at: P, facing: h, air: false });
      continue;
    }
    const end = landing(m);
    if (!air) { P = W(m); const ahead = W(Math.min(end, m + AIR_AHEAD)); h = Math.hypot(ahead[0] - P[0], ahead[1] - P[1]) > 1 ? bearing(P, ahead) : given(m); air = true; samples.push({ m, at: P, facing: h, air: true, end }); continue; }
    const k = legOf(m);
    let j = k; while (j < n - 1 && points[j].m < m + AIR_AHEAD) j++;
    const dt = AIR_STEP, next = points[j].m >= m + AIR_AHEAD ? points[j].m : t1, tt = Math.min(end, next), lead = Math.max(dt, tt - m);
    let T = W(tt);
    if (legs[k].circle) {
      // Round the written place: steer for a point on the circle a little ahead of the one it is abreast of.
      const c = W(m), a = Math.hypot(P[0] - c[0], P[1] - c[1]) > 1 ? bearing(c, P) : h - 90, f = ((a + 40) * Math.PI) / 180;
      T = [c[0] + AIR_RADIUS * Math.sin(f), c[1] + AIR_RADIUS * Math.cos(f)];
    }
    const d = Math.hypot(T[0] - P[0], T[1] - P[1]), pace = legs[k].pace;
    const v = legs[k].circle ? pace : Math.min(2 * pace, Math.max(0.5 * pace, d / lead)), most = (Math.max(AIR_TURN, (v / AIR_RADIUS) * 180 / Math.PI) * dt);
    if (d > 1) h += Math.max(-most, Math.min(most, angleTo(h, bearing(P, T))));
    h = (h + 360) % 360;
    P = [P[0] + v * dt * Math.sin((h * Math.PI) / 180), P[1] + v * dt * Math.cos((h * Math.PI) / 180)];
    samples.push({ m, at: P, facing: h, air: true, end });
  }
  // Closing onto the written place before landing, and the heading along the way it then goes.
  for (let i = 0; i < samples.length; i++) {
    const q = samples[i];
    if (!q.air || q.end - q.m >= AIR_AHEAD) continue;
    const g = 1 - (q.end - q.m) / AIR_AHEAD, w = W(q.m);
    q.at = [lerp(q.at[0], w[0], g * g), lerp(q.at[1], w[1], g * g)];
  }
  for (let i = 0; i < samples.length; i++) {
    const q = samples[i], r = samples[i + 1];
    if (q.air && q.end - q.m < AIR_AHEAD && r && Math.hypot(r.at[0] - q.at[0], r.at[1] - q.at[1]) > 1) q.facing = bearing(q.at, r.at);
  }
  const placeAt = (m) => { const i = Math.max(0, Math.min(samples.length - 1, Math.round((m - t0) / AIR_STEP))); return samples[i]; };
  const out = [], own = new Set();
  for (let k = 0; k < n; k++) {
    const q = placeAt(points[k].m);
    out.push({ ...points[k], at: q.at, facing: q.facing }); own.add(out.at(-1));
    if (k === n - 1) break;
    const { note, strength, t, ...rest } = points[k];
    // Every half minute in the air, every tenth of one where it turns.
    for (let m = Math.floor(points[k].m * 10) / 10 + 0.1; m < points[k + 1].m - 0.01; m = Math.round((m + 0.1) * 10) / 10) {
      const s = placeAt(m);
      if (!s.air) continue;
      if (Math.abs(m * 2 - Math.round(m * 2)) > 0.01 && Math.abs(angleTo(placeAt(m - 0.1).facing, placeAt(m + 0.1).facing)) < 4) continue;
      out.push({ ...rest, m, at: s.at, facing: s.facing });
    }
  }
  return prune(out, own);
}

/** A craft's track: bends of `radius` metres between legs faster than `underWay` m/min, `way` minutes to get up speed, turns at `turn`°/min when slower. */
function craftTrack(points, { radius, turn: TURN, underWay, way }) {
  const n = points.length;
  if (n < 2) return points;
  const legs = [];
  for (let k = 0; k < n - 1; k++) {
    const a = points[k].at, b = points[k + 1].at, dt = points[k + 1].m - points[k].m;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    legs.push({ dt, v: dt > 0 ? d / dt : 0, c: d > 0.5 ? bearing(a, b) : null });
  }
  const under = (k) => k >= 0 && k < n - 1 && legs[k].v >= underWay;
  // A leg under way from or to lying still gathers or loses way over SHIP_WAY minutes (at most 0.3 of it), and runs
  // the rest the faster to keep its times: ra and rb are those parts of it, V its top speed over its mean.
  for (let k = 0; k < n - 1; k++) {
    const L = legs[k], r = under(k) && L.dt > 0 ? Math.min(way / L.dt, 0.3) : 0;
    L.ra = under(k) && !under(k - 1) ? r : 0; L.rb = under(k) && !under(k + 1) ? r : 0;
    L.V = 1 / (1 - (L.ra + L.rb) / 2);
  }
  /** How far along leg k she is, 0 to 1, a fraction u of its time in. */
  const along = (k, u) => {
    const { ra, rb, V } = legs[k];
    if (u <= 0) return 0; if (u >= 1) return 1;
    if (u < ra) return (V * u * u) / (2 * ra);
    if (u <= 1 - rb) return V * (u - ra / 2);
    const e = 1 - u; return 1 - (V * e * e) / (2 * rb);
  };
  // The bend at each point between two legs under way: a circular arc tangent
  // to both, of radius SHIP_RADIUS lengths, or tighter where a leg is short (it
  // may take up to 0.45 of each); she runs it from the leg's minute of entry to
  // its minute of exit, her heading turning evenly.
  const bends = [];
  for (let w = 1; w < n - 1; w++) {
    if (!under(w - 1) || !under(w)) continue;
    const turn = angleTo(legs[w - 1].c, legs[w].c), th = (Math.abs(turn) * Math.PI) / 180;
    if (th < 0.02) continue;
    const vin = legs[w - 1].v * legs[w - 1].V, vout = legs[w].v * legs[w].V, half = Math.tan(th / 2);
    const L = Math.min(radius * half, 0.45 * legs[w - 1].v * legs[w - 1].dt, 0.45 * legs[w].v * legs[w].dt);
    const R = L / half, sg = Math.sign(turn), B = points[w].at, ci = (legs[w - 1].c * Math.PI) / 180;
    const A = [B[0] - L * Math.sin(ci), B[1] - L * Math.cos(ci)];
    const O = [A[0] + sg * R * Math.cos(ci), A[1] - sg * R * Math.sin(ci)];
    bends.push({ from: points[w].m - L / vin, to: points[w].m + L / vout, c: legs[w - 1].c, turn, R, sg, O });
  }
  const given = (k) => points[k].facing ?? legs[Math.min(k, n - 2)].c ?? 0;
  const line = (k, m) => { const a = points[k].at, b = points[k + 1].at, f = legs[k].dt > 0 ? along(k, (m - points[k].m) / legs[k].dt) : 0; return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)]; };
  const legOf = (m) => { let k = 0; while (k < n - 2 && points[k + 1].m <= m) k++; return k; };
  /** Where she is and which way she points at minute m (within the track). */
  const at = (m) => {
    for (const b of bends) {
      if (m <= b.from || m >= b.to) continue;
      const h = b.c + b.turn * ((m - b.from) / (b.to - b.from)), r = (h * Math.PI) / 180;
      return { at: [b.O[0] - b.sg * b.R * Math.cos(r), b.O[1] + b.sg * b.R * Math.sin(r)], facing: (h + 360) % 360 };
    }
    const k = legOf(m), pos = line(k, m);
    if (under(k)) return { at: pos, facing: legs[k].c };
    // Lying to: the given facings, turned from the course she came on and to the one she goes on.
    const f = legs[k].dt > 0 ? (m - points[k].m) / legs[k].dt : 0;
    let h = lerpAngle(given(k), given(k + 1), f);
    if (under(k - 1)) { const w = Math.min(Math.abs(angleTo(legs[k - 1].c, given(k))) / TURN, legs[k].dt / 2), e = m - points[k].m; if (e < w) h = lerpAngle(legs[k - 1].c, h, e / w); }
    if (under(k + 1)) { const w = Math.min(Math.abs(angleTo(given(k + 1), legs[k + 1].c)) / TURN, legs[k].dt / 2), e = points[k + 1].m - m; if (e < w) h = lerpAngle(legs[k + 1].c, h, e / w); }
    return { at: pos, facing: h };
  };
  const out = [], own = new Set();
  for (let k = 0; k < n; k++) {
    out.push({ ...points[k], ...at(points[k].m) }); own.add(out.at(-1));
    if (k === n - 1) break;
    const a = points[k].m, z = points[k + 1].m, times = new Set();
    for (let m = Math.floor(a * 2) / 2 + 0.5; m < z; m += 0.5) if (m % 1 === 0 || bends.some((bd) => m > bd.from && m < bd.to)) times.add(m);
    for (const bd of bends) for (const m of [bd.from, bd.to]) if (m > a && m < z) times.add(m);   // where a bend begins and ends
    for (const m of [...times].sort((x, y) => x - y)) {
      const s = at(m), { note, strength, t, ...rest } = points[k];
      out.push({ ...rest, m, at: s.at, facing: s.facing });
    }
  }
  return prune(out, own);
}

/** Drop the added points (not in `own`) that a straight run between their neighbours already gives. */
function prune(out, own) {
  const keep = [out[0]];
  for (let i = 1; i < out.length - 1; i++) {
    const p = out[i];
    if (own.has(p)) { keep.push(p); continue; }
    const a = keep.at(-1), b = out[i + 1], f = (p.m - a.m) / (b.m - a.m);
    const off = Math.hypot(lerp(a.at[0], b.at[0], f) - p.at[0], lerp(a.at[1], b.at[1], f) - p.at[1]);
    const turn = Math.abs(angleTo(lerpAngle(a.facing, b.facing, f), p.facing));
    if (off > 0.5 || turn > 0.5) keep.push(p);
  }
  keep.push(out.at(-1));
  return keep;
}
