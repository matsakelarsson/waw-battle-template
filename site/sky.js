// The air over the battle: the light of the day, haze, the smoke of the guns
// and of anything burning. All of it follows from the minute shown, so the
// dial can be turned either way and the smoke is always the same at the same
// minute. Gun smoke rises wherever a unit that fires is engaged; the weather
// (battle.yaml "weather") gives first and last light, haze over the day, the
// wind if it is known, and fires.
import { trackAt } from './battle-time.js';

const FIRING = { infantry: 1, musketeers: 1, pike: 0.4, dragoons: 0.7, cavalry: 0.25, artillery: 2.4, ship: 2, armour: 1 };
const STEP = 2;          // minutes between puffs
const LIFE = 55;         // minutes a puff of gun smoke lasts
const FIRE_LIFE = 45;    // and a puff from a fire
const PALL = 90;         // minutes the pall over long fighting lingers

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
        const x = f.at[0] + Math.sin(a) * rr * spread + dx * age + (hash(n, t, k + 9) - 0.5) * age * 4;
        const y = f.at[1] + Math.cos(a) * rr * spread + dy * age + (hash(n, t, k + 7) - 0.5) * age * 4;
        put(dark, x, y, 25 + age * 3.5, 0.13 * (1 - age / FIRE_LIFE) ** 1.3 * Math.min(1, (m - f.from) / 10 + 0.3));
      }
    }
  }
  // The pall: where fighting has gone on a while, wide clouds that build up and
  // linger over the lines, the smoke the eyewitnesses saw (and in which, at
  // Lützen, the King lost his way): one every 5 minutes a unit is engaged,
  // cavalry with its pistols and carbines included.
  for (const u of battle.units) {
    const fire = FIRING[u.type];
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
  for (const u of battle.units) {
    const fire = FIRING[u.type];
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

/** The flames of the fires, flickering with the minute: drawn after the light, so they glow at dusk. */
export function drawFlames(ctx, cam, battle, m) {
  const glow = puff('rgba(255,150,60,0.9)'), dim = lightAt(battle.weather?.light, m)?.a || 0;
  ctx.save();
  if (dim > 0.3) ctx.globalCompositeOperation = 'lighter';
  for (const [n, f] of (battle.weather?.fires || []).entries()) {
    if (m < f.from) continue;
    const ending = f.until != null ? Math.max(0, Math.min(1, (f.until - m) / 30)) : 1;
    for (let k = 0; k < 16; k++) {
      const a = hash(n + 3, k) * Math.PI * 2, rr = Math.sqrt(hash(n + 5, k)) * f.radius * 0.85;
      const flick = 0.55 + 0.45 * Math.sin(m * 7 + k * 1.7), r = Math.max(4, (30 + 30 * hash(n, k)) * cam.scale);
      const [sx, sy] = cam.toScreen([f.at[0] + Math.sin(a) * rr, f.at[1] + Math.cos(a) * rr]);
      if (sx < -r || sx > cam.w + r || sy < -r || sy > cam.h + r) continue;
      ctx.globalAlpha = Math.min(1, (0.5 + dim * 0.6) * flick * ending * Math.min(1, (m - f.from) / 5));
      ctx.drawImage(glow, sx - r, sy - r, r * 2, r * 2);
    }
  }
  ctx.restore();
}

/** Haze, and the light of the hour, over everything drawn so far. */
export function drawAir(ctx, cam, battle, m, col) {
  const weather = battle.weather;
  if (!weather) return;
  const haze = along(weather.haze, m);
  if (haze > 0) {
    ctx.save();
    ctx.globalAlpha = haze * (col.dark ? 0.22 : 0.32);
    ctx.fillStyle = col.dark ? '#8a8f96' : '#f4f2ec';
    ctx.fillRect(0, 0, cam.w, cam.h);
    ctx.restore();
  }
  const tint = lightAt(weather.light, m);
  if (tint) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = col.dark ? tint.a * 0.6 : tint.a;
    ctx.fillStyle = tint.c;
    ctx.fillRect(0, 0, cam.w, cam.h);
    ctx.restore();
  }
}

/** The tint of the light at minute m: night, lifting through the 45 minutes before
 * first light into a warm dawn that fades over the next 45; warm towards the
 * last light, then through dusk back to night. Every change is a blend, never a step. */
const NIGHT = { c: [0x5b, 0x65, 0x85], a: 0.55 }, DAWN = { c: [0xf2, 0xc7, 0x9a], a: 0.45 };
const EVENING = { c: [0xe9, 0xb4, 0x8c], a: 0.4 }, DUSK = { c: [0xc7, 0x9a, 0x88], a: 0.5 };
const DAY = (t) => ({ c: t.c, a: 0 });
function blend(x, y, f) {
  f = Math.max(0, Math.min(1, f)); f = f * f * (3 - 2 * f); // eased, so neither end has a corner
  const c = x.c.map((v, i) => Math.round(v + (y.c[i] - v) * f));
  return { c: `rgb(${c.join(',')})`, a: x.a + (y.a - x.a) * f };
}
export function lightAt(light, m) {
  if (!light) return null;
  const { first, last } = light;
  if (m < first) return blend(NIGHT, DAWN, (m - (first - 45)) / 45);
  if (m < first + 45) return blend(DAWN, DAY(DAWN), (m - first) / 45);
  if (m < last - 50) return null;
  if (m < last) return blend(DAY(EVENING), EVENING, (m - (last - 50)) / 50);
  if (m < last + 20) return blend(EVENING, DUSK, (m - last) / 20);
  return blend(DUSK, NIGHT, (m - last - 20) / 25);
}

/** For the panel: how the air was at minute m, in a few words. */
export function airWords(weather, m) {
  if (!weather) return '';
  const words = [];
  if (weather.light) {
    if (m < weather.light.first) words.push('Before first light');
    else if (m < weather.light.first + 45) words.push('First light');
    else if (m >= weather.light.last + 30) words.push('Dark');
    else if (m >= weather.light.last) words.push('Dusk');
    else if (m > weather.light.last - 50) words.push('Late light');
  }
  const haze = along(weather.haze, m);
  if (haze >= 0.45) words.push('thick haze'); else if (haze >= 0.2) words.push('haze');
  return words.join(', ');
}
