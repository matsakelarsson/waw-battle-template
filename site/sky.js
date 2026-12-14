// The air over the battle: the light of the day, the low sun at rising and
// setting, haze, the smoke of the guns and of anything burning. All of it
// follows from the minute shown, so the dial can be turned either way and the
// smoke is always the same at the same minute. Gun smoke rises wherever a unit
// that fires is engaged: cannon from 1300, handguns from 1450; the light follows the height
// of the sun, worked out from the date and place; the weather (battle.yaml
// "weather") gives haze over the day, how much cloud let the sun through, the
// wind if it is known, and fires.
import { dayNumber, trackAt } from './battle-time.js';

const FIRING = { infantry: 1, musketeers: 1, pike: 0.4, dragoons: 0.7, cavalry: 0.25, artillery: 2.4, ship: 2, armour: 1 };
const STEP = 2;          // minutes between puffs
const LIFE = 55;         // minutes a puff of gun smoke lasts
const FIRE_LIFE = 45;    // and a puff from a fire
const PALL = 90;         // minutes the pall over long fighting lingers
const FIRST_GUNS = 1300; // no gun smoke in battles older than this: guns came to European battle in the 14th century
const HAND_GUNS = 1450;  // before this only cannon fire: handguns were too few to smoke a battle (none at Agincourt)

/** How much smoke a unit of this battle's year makes when engaged (0: none). */
const firing = (battle, u) => {
  const year = parseInt(battle.day, 10);
  if (year < FIRST_GUNS) return 0;
  if (year < HAND_GUNS && u.type !== 'artillery' && u.type !== 'ship') return 0;
  return FIRING[u.type] || 0;
};
/** Whether the battle was fought with guns, and so has gun smoke. */
export const hasGuns = (battle) => battle.units.some((u) => firing(battle, u) > 0);

// A soft round puff, drawn once per colour.
const sprites = new Map();
function puff(color) {
  if (sprites.has(color)) return sprites.get(color);
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, color); r.addColorStop(0.45, color.replace(/[\d.]+\)$/, '0.55)')); r.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  sprites.set(color, c);
  return c;
}
// The same "random" number for the same thing every time.
const hash = (a, b, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const idHash = new Map();
const idNum = (id) => { if (!idHash.has(id)) { let h = 7; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0; idHash.set(id, h); } return idHash.get(id); };

/** A value from a list of { m, amount } at minute m, straight between them. */
function along(list, m, key = 'amount') {
  if (!list?.length) return 0;
  if (m <= list[0].m) return list[0][key];
  for (let i = 1; i < list.length; i++) if (m <= list[i].m) { const a = list[i - 1], b = list[i]; return a[key] + ((b[key] - a[key]) * (m - a.m)) / (b.m - a.m || 1); }
  return list[list.length - 1][key];
}

/** Where smoke drifts per minute, in metres: with the wind if known, else a slow spread in place. */
function drift(weather) {
  const w = weather?.wind;
  if (!w || w.kmh == null) return [0, 0];
  const to = ((w.from + 180) * Math.PI) / 180, mpm = (w.kmh * 1000) / 60 * 0.35;   // smoke lags the wind near the ground
  return [Math.sin(to) * mpm, Math.cos(to) * mpm];
}

// Smoke is soft, so it is painted on a canvas a third of the map's size and
// laid over it stretched: it looks the same and costs a small part of the time.
const smoke = { canvas: null, ctx: null };
// The minutes a unit was engaged, worked out once per unit.
const spans = new WeakMap();
function engagedSpans(u) {
  if (!spans.has(u)) {
    const out = [];
    u.track.forEach((p, i) => { if (p.state === 'engaged') out.push([p.m, u.track[i + 1]?.m ?? Infinity]); });
    spans.set(u, out);
  }
  return spans.get(u);
}

/** Gun smoke and fire smoke, over the units. */
export function drawSmoke(mainCtx, cam, battle, m, col) {
  // Close in, the puffs are few and large: a finer canvas, so no banding shows.
  const LOW = cam.scale > 0.6 ? 2 : 3;
  const w = Math.ceil(cam.w / LOW), h = Math.ceil(cam.h / LOW);
  if (!smoke.canvas) { smoke.canvas = document.createElement('canvas'); smoke.ctx = smoke.canvas.getContext('2d'); }
  if (smoke.canvas.width !== w || smoke.canvas.height !== h) { smoke.canvas.width = w; smoke.canvas.height = h; }
  const ctx = smoke.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
  ctx.setTransform(1 / LOW, 0, 0, 1 / LOW, 0, 0);
  paintSmoke(ctx, cam, battle, m, col, LOW);
  mainCtx.save(); mainCtx.imageSmoothingEnabled = true; mainCtx.drawImage(smoke.canvas, 0, 0, cam.w, cam.h); mainCtx.restore();
}

function paintSmoke(ctx, cam, battle, m, col, LOW) {
  const weather = battle.weather || {};
  const guns = hasGuns(battle);
  const [dx, dy] = drift(weather);
  const gun = puff(col.dark ? 'rgba(170,170,165,0.9)' : 'rgba(244,243,240,0.95)');
  const dark = puff(col.dark ? 'rgba(95,90,85,0.9)' : 'rgba(120,112,104,0.9)');
  const pad = 80, s = cam.scale;
  const put = (img, x, y, r, a) => {
    const [sx, sy] = cam.toScreen([x, y]), rp = Math.max(LOW, r * s);
    if (sx < -rp - pad || sx > cam.w + rp + pad || sy < -rp - pad || sy > cam.h + rp + pad || a <= 0.004) return;
    ctx.globalAlpha = Math.min(1, a); ctx.drawImage(img, sx - rp, sy - rp, rp * 2, rp * 2);
  };
  ctx.save();
  // Fires: a glow where it burns, and a plume of dark smoke.
  const fireAt = fireSpot(battle);
  for (const [n, f] of (weather.fires || []).entries()) {
    if (m < f.from) continue;
    const ending = f.until != null ? Math.max(0, Math.min(1, (f.until - m) / 30)) : 1;
    const t0 = Math.max(f.from, Math.floor((m - FIRE_LIFE) / STEP) * STEP);
    for (let t = Math.ceil(t0 / STEP) * STEP; t <= m; t += STEP) {
      if (f.until != null && t > f.until) break;
      const age = m - t;
      for (let k = 0; k < 2; k++) {
        const a = hash(n + 11, t, k) * Math.PI * 2, rr = Math.sqrt(hash(n + 13, t, k)) * f.radius;
        const spread = 1 + age * 0.04;
        const at = fireAt(f, t); if (!at) continue;
        const x = at[0] + Math.sin(a) * rr * spread + dx * age + (hash(n, t, k + 9) - 0.5) * age * 4;
        const y = at[1] + Math.cos(a) * rr * spread + dy * age + (hash(n, t, k + 7) - 0.5) * age * 4;
        put(dark, x, y, 25 + age * 3.5, 0.13 * (1 - age / FIRE_LIFE) ** 1.3 * Math.min(1, (m - f.from) / 10 + 0.3));
      }
    }
  }
  // The pall: where fighting has gone on a while, wide clouds that build up and
  // linger over the lines, the smoke the eyewitnesses saw (and in which, at
  // Lützen, the King lost his way): one every 5 minutes a unit is engaged,
  // cavalry with its pistols and carbines included.
  for (const u of guns ? battle.units : []) {
    const fire = firing(battle, u);
    if (!fire) continue;
    const sp = engagedSpans(u);
    if (!sp.some(([a, b]) => a <= m && b > m - PALL)) continue;
    const id = idNum(u.id);
    for (let t = Math.ceil((m - PALL) / 5) * 5; t <= m; t += 5) {
      if (!sp.some(([a, b]) => a <= t && t < b)) continue;
      const st = trackAt(u.track, t);
      if (!st) continue;
      const age = m - t, f = (st.facing * Math.PI) / 180;
      const side = (hash(id, t, 33) - 0.5) * (st.frontage || 100);
      const x = st.at[0] + Math.cos(f) * side + Math.sin(f) * 50 + dx * age + (hash(id, t, 31) - 0.5) * 120;
      const y = st.at[1] - Math.sin(f) * side + Math.cos(f) * 50 + dy * age + (hash(id, t, 32) - 0.5) * 120;
      put(gun, x, y, 120 + age * 1.8 + (st.frontage || 100) * 0.4, 0.22 * Math.min(1.2, Math.max(0.5, fire)) * (1 - age / PALL) ** 0.8 * Math.min(1, age / 6 + 0.25));
    }
  }
  // Gun smoke: puffs along the front of every unit that fires, while engaged,
  // growing and thinning as they drift.
  for (const u of guns ? battle.units : []) {
    const fire = firing(battle, u);
    if (!fire) continue;
    const sp = engagedSpans(u);
    if (!sp.some(([a, b]) => a <= m && b > m - LIFE)) continue;
    const id = idNum(u.id);
    for (let t = Math.ceil((m - LIFE) / STEP) * STEP; t <= m; t += STEP) {
      if (!sp.some(([a, b]) => a <= t && t < b)) continue;
      const st = trackAt(u.track, t);
      if (!st) continue;
      const age = m - t, front = st.frontage || 100;
      // Older smoke is large and faint: half as many puffs, a little larger and
      // stronger, so the cloud looks the same for far less painting.
      const old = age > 12;
      if (old && (t / STEP) % 2) continue;
      const all = Math.max(1, Math.round((front / 45) * Math.min(fire, 1.5))), n = old ? Math.ceil(all / 2) : all, boost = old ? 1.7 : 1;
      const f = (st.facing * Math.PI) / 180, fx = Math.sin(f), fy = Math.cos(f), ax = Math.cos(f), ay = -Math.sin(f);
      for (let k = 0; k < n; k++) {
        const side = (hash(id, t, k) - 0.5) * front, ahead = (st.depth || 30) / 2 + 6 + hash(id, t, k + 5) * 14;
        const x = st.at[0] + ax * side + fx * ahead + dx * age + (hash(id, t, k + 2) - 0.5) * age * 3;
        const y = st.at[1] + ay * side + fy * ahead + dy * age + (hash(id, t, k + 3) - 0.5) * age * 3;
        const r = ((u.type === 'artillery' ? 22 : 11) + age * (u.type === 'artillery' ? 3.2 : 2.2)) * (old ? 1.12 : 1);
        put(gun, x, y, r, 0.44 * boost * Math.min(1.3, fire) * (1 - age / LIFE) ** 1.6 * Math.min(1, 0.4 + age));
      }
    }
  }
  ctx.restore();
}

/** Where a fire burns at minute t: its place, or the unit it burns aboard (`with`) wherever that is. */
function fireSpot(battle) {
  return (f, t) => {
    if (!f.with) return f.at;
    const u = battle.units.find((x) => x.id === f.with), s = u && trackAt(u.track, t);
    return s ? s.at : null;
  };
}

/** The flames of the fires, flickering with the minute: drawn after the light, so they glow at dusk. */
export function drawFlames(ctx, cam, battle, m) {
  const glow = puff('rgba(255,150,60,0.9)'), dim = lightAt(battle, m)?.a || 0, fireAt = fireSpot(battle);
  ctx.save();
  if (dim > 0.3) ctx.globalCompositeOperation = 'lighter';
  for (const [n, f] of (battle.weather?.fires || []).entries()) {
    if (m < f.from) continue;
    const ending = f.until != null ? Math.max(0, Math.min(1, (f.until - m) / 30)) : 1, at = fireAt(f, m);
    if (!at) continue;
    for (let k = 0; k < 16; k++) {
      const a = hash(n + 3, k) * Math.PI * 2, rr = Math.sqrt(hash(n + 5, k)) * f.radius * 0.85;
      const flick = 0.55 + 0.45 * Math.sin(m * 7 + k * 1.7), r = Math.max(4, (30 + 30 * hash(n, k)) * cam.scale);
      const [sx, sy] = cam.toScreen([at[0] + Math.sin(a) * rr, at[1] + Math.cos(a) * rr]);
      if (sx < -r || sx > cam.w + r || sy < -r || sy > cam.h + r) continue;
      ctx.globalAlpha = Math.min(1, (0.5 + dim * 0.6) * flick * ending * Math.min(1, (m - f.from) / 5));
      ctx.drawImage(glow, sx - r, sy - r, r * 2, r * 2);
    }
  }
  ctx.restore();
}

// Haze lies in banks, thicker in some places than others: a soft uneven veil,
// worked out once, the same every time, and laid over the ground by the metre.
const HAZE_BANK = 5000;   // metres across one turn of the pattern
const hazeTiles = new Map();
function hazeTile(rgb) {
  const key = rgb.join(',');
  if (hazeTiles.has(key)) return hazeTiles.get(key);
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), ease = (t) => t * t * (3 - 2 * t);
  const noise = (cells, x, y, seed) => {   // smooth value noise that wraps at the edge, so the pattern repeats without a seam
    const fx = (x / N) * cells, fy = (y / N) * cells, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = ease(fx - x0), ty = ease(fy - y0);
    const h = (i, j) => hash(i % cells, j % cells, seed);
    const a = h(x0, y0) + (h(x0 + 1, y0) - h(x0, y0)) * tx, b = h(x0, y0 + 1) + (h(x0 + 1, y0 + 1) - h(x0, y0 + 1)) * tx;
    return a + (b - a) * ty;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = 0.55 * noise(3, x, y, 11) + 0.3 * noise(6, x, y, 12) + 0.15 * noise(12, x, y, 13), i = (y * N + x) * 4;
    img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2];
    img.data[i + 3] = Math.round(255 * Math.max(0.4, Math.min(1, (v - 0.25) / 0.5)));
  }
  g.putImageData(img, 0, 0);
  hazeTiles.set(key, c);
  return c;
}

/**
 * Haze over the ground, drawn under the units so the sides stay legible: grey
 * banks, uneven, that take the colour and the contrast out of the land, drifting
 * with the wind if it is known. A thin veil over everything follows in drawAir.
 */
export function drawHaze(ctx, cam, battle, m, col) {
  const haze = along(battle.weather?.haze, m);
  if (haze <= 0) return;
  ctx.save();
  const tile = hazeTile(col.dark ? [150, 156, 166] : [232, 233, 231]), p = ctx.createPattern(tile, 'repeat');
  const [dx, dy] = drift(battle.weather), k = (HAZE_BANK * cam.scale) / tile.width, [ox, oy] = cam.toScreen([dx * m * 0.5, dy * m * 0.5]);
  p.setTransform(new DOMMatrix([k, 0, 0, k, ox, oy]));
  ctx.globalAlpha = Math.min(1, haze * (col.dark ? 0.8 : 1));
  ctx.fillStyle = p;
  ctx.fillRect(0, 0, cam.w, cam.h);
  ctx.restore();
}

/** A thin veil of haze, the light of the hour and the low sun, over everything drawn so far. */
export function drawAir(ctx, cam, battle, m, col) {
  const weather = battle.weather;
  if (!weather) return;
  const haze = along(weather.haze, m);
  if (haze > 0) {
    ctx.save();
    ctx.globalAlpha = haze * (col.dark ? 0.12 : 0.18);
    ctx.fillStyle = col.dark ? '#8a8f96' : '#f4f2ec';
    ctx.fillRect(0, 0, cam.w, cam.h);
    ctx.restore();
  }
  const tint = lightAt(battle, m);
  if (tint) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = col.dark ? tint.a * 0.6 : tint.a;
    ctx.fillStyle = tint.c;
    ctx.fillRect(0, 0, cam.w, cam.h);
    ctx.restore();
  }
  drawSunGlow(ctx, cam, battle, m, col);   // last, so the dusk tint does not swallow it
}

/** The tint of the light at minute m, from the height of the sun: night, lifting
 * through twilight into a warm dawn that holds while the sun is low and fades
 * as it climbs, full daylight only once it stands 15° up; at the end of the day
 * the same back through a warm evening and dusk to night. So dawn and dusk take
 * as long as the sun takes to climb or sink: quickest near the equator, longer
 * the farther from it, with the longest twilight around midsummer and the
 * longest climb to full day in winter. Where the sun stays low all day the
 * morning light turns into the evening's as it crosses the meridian. Every change is a
 * blend, never a step. Null in full daylight, and without weather. */
const NIGHT = { c: [0x5b, 0x65, 0x85], a: 0.55 }, DAWN = { c: [0xf2, 0xc7, 0x9a], a: 0.45 };
const EVENING = { c: [0xe9, 0xb4, 0x8c], a: 0.4 }, DUSK = { c: [0xc7, 0x9a, 0x88], a: 0.5 };
const DAY = (t) => ({ c: t.c, a: 0 });
const FULL_DAY = 15, LOW = 3, TWILIGHT = -4, DARK = -12;   // heights of the sun, in degrees
function blend(x, y, f) {
  f = Math.max(0, Math.min(1, f)); f = f * f * (3 - 2 * f); // eased, so neither end has a corner
  return { c: x.c.map((v, i) => v + (y.c[i] - v) * f), a: x.a + (y.a - x.a) * f };
}
export function lightAt(battle, m) {
  if (!battle.weather) return null;
  const { alt: h, az } = sunOf(battle, m);
  if (h >= FULL_DAY) return null;
  const morning = h < TWILIGHT ? blend(NIGHT, DAWN, (h - DARK) / (TWILIGHT - DARK)) : blend(DAWN, DAY(DAWN), (h - LOW) / (FULL_DAY - LOW));
  const evening = h >= LOW ? blend(DAY(EVENING), EVENING, (FULL_DAY - h) / (FULL_DAY - LOW))
    : h >= TWILIGHT ? blend(EVENING, DUSK, (LOW - h) / (LOW - TWILIGHT)) : blend(DUSK, NIGHT, (TWILIGHT - h) / (TWILIGHT - DARK));
  const east = Math.sin((az * Math.PI) / 180);   // 1 with the sun in the east, -1 in the west
  const t = blend(evening, morning, (east + 0.3) / 0.6);
  return { c: `rgb(${t.c.map(Math.round).join(',')})`, a: t.a };
}

/**
 * Where the sun stood at minute m of the battle's first day (minutes after
 * midnight by a clock utc hours ahead of Greenwich; local mean time when not
 * given) seen from [lon, lat]: { alt, az } in degrees, azimuth clockwise from
 * north. The usual low-precision formulae (Meeus, as in NOAA's calculator):
 * good to a few minutes of time.
 */
export function sunAt(day, [lon, lat], m, utc = lon / 15) {
  const r = Math.PI / 180, jd = dayNumber(day) - 0.5 + (m / 60 - utc) / 24;
  const T = (jd - 2451545) / 36525, om = (125.04 - 1934.136 * T) * r;
  const L0 = 280.46646 + T * (36000.76983 + T * 0.0003032), Ma = (357.52911 + T * (35999.05029 - 0.0001537 * T)) * r;
  const C = Math.sin(Ma) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * Ma) * (0.019993 - 0.000101 * T) + Math.sin(3 * Ma) * 0.000289;
  const lam = (L0 + C - 0.00569 - 0.00478 * Math.sin(om)) * r, eps = (23.439291 - 0.0130042 * T + 0.00256 * Math.cos(om)) * r;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam)), ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const ha = (280.46061837 + 360.98564736629 * (jd - 2451545) + lon) * r - ra, phi = lat * r;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { alt: alt / r, az: ((az / r) % 360 + 360) % 360 };
}

/** The sun over the battle at minute m, by its clock: { alt, az, rising }. */
function sunOf(battle, m) {
  const at = (t) => sunAt(battle.day, battle.view.center, t, battle.utc_offset ?? undefined);
  const s = at(m);
  return { ...s, rising: at(m + 5).alt > s.alt };
}

/**
 * How strongly the low sun lights the field at minute m, 0 to 1: rising from
 * just before the sun clears the horizon, strongest as it rises (or sets), gone
 * by the time it stands 12° up; less through haze, none where weather.sun says
 * cloud hid it. With the sun's azimuth, for the glow's direction.
 */
export function sunGlow(battle, m) {
  const w = battle.weather;
  if (!w) return null;
  const s = sunOf(battle, m);
  const g = s.alt < -3 ? 0 : s.alt < 1 ? (s.alt + 3) / 4 : Math.max(0, 1 - (s.alt - 1) / 11);
  const through = (w.sun?.length ? along(w.sun, m) : 1) * (1 - along(w.haze, m) * 0.6);
  return { amount: g * g * (3 - 2 * g) * through, ...s };
}

// The low sun: warm light and a bright bloom from the edge of the map it
// stands beyond, and cool shade on the far side.
function drawSunGlow(ctx, cam, battle, m, col) {
  const sun = sunGlow(battle, m);
  if (!sun || sun.amount < 0.01) return;
  const a = (sun.az * Math.PI) / 180, ux = Math.sin(a), uy = -Math.cos(a);     // screen direction towards the sun
  const half = (Math.abs(ux) * cam.w + Math.abs(uy) * cam.h) / 2, cx = cam.w / 2, cy = cam.h / 2;
  const ex = cx + ux * half, ey = cy + uy * half;                                // the edge of the map towards the sun
  const k = sun.amount * (col.dark ? 0.7 : 1);
  ctx.save();
  // The side away from the low sun lies in cool shade…
  const far = ctx.createLinearGradient(ex, ey, cx - ux * half, cy - uy * half);
  far.addColorStop(0.35, 'rgba(110,120,160,0)'); far.addColorStop(1, `rgba(110,120,160,${0.3 * k})`);
  ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = far; ctx.fillRect(0, 0, cam.w, cam.h);
  // …and a golden wash comes from the sun's side, thinning across the field,
  ctx.globalCompositeOperation = 'source-over';
  const wash = ctx.createLinearGradient(ex, ey, cx - ux * half, cy - uy * half);
  wash.addColorStop(0, `rgba(255,160,60,${0.7 * k})`); wash.addColorStop(0.45, `rgba(255,180,95,${0.22 * k})`); wash.addColorStop(0.8, 'rgba(255,190,110,0)');
  ctx.fillStyle = wash; ctx.fillRect(0, 0, cam.w, cam.h);
  // with the bright bloom of the sun itself where it stands at the edge.
  if (col.dark) ctx.globalCompositeOperation = 'lighter';
  const R = Math.max(cam.w, cam.h) * 0.55;
  const bloom = ctx.createRadialGradient(ex, ey, 0, ex, ey, R);
  bloom.addColorStop(0, `rgba(255,236,180,${(col.dark ? 0.8 : 1.3) * k})`); bloom.addColorStop(0.3, `rgba(255,200,120,${(col.dark ? 0.3 : 0.5) * k})`); bloom.addColorStop(1, 'rgba(255,170,90,0)');
  ctx.fillStyle = bloom; ctx.fillRect(0, 0, cam.w, cam.h);
  ctx.restore();
}

/** For the panel: how the air was at minute m, in a few words. */
export function airWords(battle, m) {
  const weather = battle.weather;
  if (!weather) return '';
  const words = [];
  const sun = sunGlow(battle, m);
  const h = sun.alt, up = -0.83, civil = -6;   // the sun clears the horizon; the end of civil twilight
  const light = sun.rising ? (h < civil ? 'Before first light' : h < up ? 'First light' : h < FULL_DAY ? 'Early light' : '')
    : (h < civil ? 'Dark' : h < up ? 'Dusk' : h < FULL_DAY ? 'Late light' : '');
  if (light) words.push(light);
  if (sun.amount >= 0.25 && h > -1 && h < 5) words.push(sun.rising ? 'sunrise' : 'sunset');   // always after a light word
  const haze = along(weather.haze, m);
  if (haze >= 0.45) words.push('thick haze'); else if (haze >= 0.2) words.push('haze');
  return words.join(', ');
}
