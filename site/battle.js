// A battle site: the battlefield at any minute of the battle, moved through
// with World at War's dial (shared/v1/dial.js), which turns smoothly here
// rather than snapping. Addresses: #/t/HH:MM opens at a time (#/t/HH:MM+1 on the
// second day), #/follow/<id> follows someone; both may be given (#/t/12:30/follow/pappenheim).
// ?embed=1 drops the header (World at War shows the site in an overlay);
// ?theme=light|dark sets the theme; ?debug exposes window.battleDebug for
// tools/probe.mjs (aim the camera at a place, time the frames).
import { airTrack, clock, parseClock, projection, shipTrack, trackAt } from './battle-time.js';
import { UNIT_TYPES, WAW } from './lists.js';
import { Camera, TerrainLayer, drawPlaceMark, drawTerrainLabels, mapColors, scaleBar } from './map.js';
import { drawUnitLabels, drawUnits, placeUnits, unitAt } from './units.js';
import { airWords, drawAir, drawFlames, drawHaze, drawSmoke } from './sky.js';
import { drawPeople, personAt, personAtScreen } from './people.js';
import { dateText, dayOf, manyDays, momentAt, renderEvents, renderLegend, renderMoment, renderNotes, renderPeople, unitPop, whenText } from './panel.js';
import { clearGroundCache } from './ground.js';

// The shared files come from World at War; with ?localshared on a local
// server, from a local World at War build (`npm run build`, then
// `PORT=8000 node tools/serve.mjs` there, without --dev).
const local = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('localshared');
const SHARED = local ? 'http://localhost:8000/shared/v1/' : `${WAW}shared/v1/`;
const { Dial } = await import(`${SHARED}dial.js`);

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
let battle;
try {
  battle = await fetch('data/battle.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
} catch {
  $('loadError').hidden = false;
  throw new Error('battle.json could not be loaded');
}

document.title = `${battle.name} · World at War`;
$('battleName').textContent = battle.name;
if (battle.war) $('home').href = `${WAW}#/war/${encodeURIComponent(battle.war)}${battle.step ? `/${battle.step}` : ''}`;
// Ships sail and aircraft fly the way they point, and turn through bends (battle-time.js, shipTrack, airTrack).
for (const u of battle.units) {
  const kind = UNIT_TYPES[u.type]?.kind;
  if (kind === 'ship') u.track = shipTrack(u.track, u.track[0].depth ?? UNIT_TYPES[u.type].depth);
  else if (kind === 'air') u.track = airTrack(u.track);
}
const unitsById = new Map(battle.units.map((u) => [u.id, u]));
const sideInk = new Map(battle.sides.map((s) => [s.id, s.ink]));
// The map keeps the light theme's colours whatever the page's theme: the
// light tokens (the :root rules of tokens.css and style.css) are copied onto
// the map, its buttons and pop-ups; only the page round it turns dark.
const mapEl = $('mapwrap');
for (const sheet of document.styleSheets) {
  let rules;
  try { rules = sheet.cssRules; } catch { continue; }   // a sheet from elsewhere without CORS
  for (const r of rules) if (r.selectorText === ':root') for (const name of r.style) if (name.startsWith('--')) mapEl.style.setProperty(name, r.style.getPropertyValue(name).trim());
}
mapEl.dataset.theme = 'light';
let col = mapColors(mapEl), colVersion = 0;
const terrain = new TerrainLayer(() => draw());
const inkCache = new Map();
const ink = (side) => {
  if (!inkCache.has(side)) inkCache.set(side, getComputedStyle(mapEl).getPropertyValue(`--ink-${sideInk.get(side) || 'none'}`).trim());
  return inkCache.get(side);
};

// State: the minute shown, who is followed, and the moment told.
let m = battle.start, followed = null, moment = null, placedUnits = [], placedPeople = [], focus = null, air = true;
let marked = null, markRaf = 0;   // a place named in the text, outlined on the map

const canvas = $('map'), ctx = canvas.getContext('2d');
const cam = new Camera(canvas, () => draw());
let hillshade = null;
if (battle.terrain.hillshade) {
  hillshade = new Image();
  hillshade.onload = () => draw();
  hillshade.src = battle.terrain.hillshade.image;
}

// For tools/probe.mjs: go(lon, lat, km) frames a place km wide, and
// frames() reports the draws since the last call (count, mean and worst ms).
const debug = new URLSearchParams(location.search).has('debug') ? { n: 0, total: 0, worst: 0 } : null;
if (debug) {
  const proj = projection(battle.view.center);
  window.battleDebug = {
    cam,
    go(lon, lat, km) { cam.go(cam.framing(proj.toXY([lon, lat]), [km * 1000, km * 700]), true); },
    /** Frame unit `id` where it is drawn at the time shown, `km` wide; false if there is no such unit. */
    on(id, km) { const u = unitsById.get(id), s = u && trackAt(u.track, Math.max(m, u.track[0].m)); if (!s) return false; cam.go(cam.framing(s.at, [km * 1000, km * 700]), true); return true; },
    frames() { const r = { n: debug.n, mean: debug.n ? +(debug.total / debug.n).toFixed(2) : 0, worst: +debug.worst.toFixed(2) }; Object.assign(debug, { n: 0, total: 0, worst: 0 }); return r; },
  };
}

function draw() {
  const t0 = debug && performance.now();
  drawFrame();
  if (debug) { ctx.getImageData(0, 0, 1, 1); const ms = performance.now() - t0; debug.n++; debug.total += ms; debug.worst = Math.max(debug.worst, ms); }
}

function drawFrame() {
  cam.keepLocked();   // the person followed stays at the centre
  ctx.clearRect(0, 0, cam.w, cam.h);
  terrain.draw(ctx, cam, battle.terrain, m, col, hillshade, mapEl, colVersion);
  if (air) drawHaze(ctx, cam, battle, m, col);
  placedUnits = placeUnits(battle.units, m, cam);
  drawUnits(ctx, placedUnits, m, cam, col, ink, { focus });
  // The air over the units (smoke, haze, the light), then people and names on top, legible.
  if (air) { drawSmoke(ctx, cam, battle, m, col); drawAir(ctx, cam, battle, m, col); }
  drawFlames(ctx, cam, battle, m);
  placedPeople = drawPeople(ctx, battle.people, m, cam, col, ink, unitsById, followed);
  // Names of places and units keep clear of people's rings and of their names.
  const taken = placedPeople.flatMap((q) => [[q.x - q.r, q.y - q.r, q.x + q.r, q.y + q.r], ...(q.label ? [q.label] : [])]);
  // The places the moment names: outlined while picked, and always named.
  if (marked) drawPlaceMark(ctx, cam, battle.terrain, battle.places[marked.i], markAlpha(), col);
  const told = new Set((moment?.places || []).map((i) => battle.places[i].name));
  drawTerrainLabels(ctx, cam, battle.terrain, m, col, 'mentioned', taken, told);
  drawTerrainLabels(ctx, cam, battle.terrain, m, col, 'places', taken, told);
  drawUnitLabels(ctx, placedUnits, cam, col, taken);
  drawTerrainLabels(ctx, cam, battle.terrain, m, col, 'rest', taken, told);
  const bar = scaleBar(cam);
  $('scalebar').firstElementChild.style.width = `${bar.px}px`;
  $('scalebar').lastElementChild.textContent = bar.label;
}

// Time: the dial, the clock, the moment and the address.
const dial = new Dial($('dial'), {
  start: battle.start, end: battle.end, visible: 180, snap: 0, barEnd: 0, keys: { small: 5, big: 60 },
  steps: (perUnit) => {
    const minor = [1, 5, 10, 15, 30, 60].find((n) => n * perUnit >= 4) || 60;
    const label = [15, 30, 60, 120, 180].find((n) => n * perUnit >= 56) || 360;
    const major = [label / 2, label].find((n) => n >= minor && Number.isInteger(n / minor));
    return { minor, major, label };
  },
  // In a battle of more than one day the ticks give the time of day, and midnight the date
  // (setTime gives a screen reader the whole of it).
  format: (v) => { if (!manyDays(battle)) return clock(v); const { day, inDay } = dayOf(battle, v); return Math.floor(inDay + 1e-6) === 0 ? dateText(day, false) : clock(inDay); },
  onTurn: (v, { scrub }) => { setTime(v); if (!scrub) settled(); },
});
dial.setRange(battle.start, battle.end);
dial.setBars(battle.moments.map((mo, i) => ({ a: mo.m, b: (battle.moments[i + 1]?.m ?? battle.end) - 2 })));

function setTime(v) {
  m = Math.max(battle.start, Math.min(battle.end, v));
  $('clock').textContent = whenText(battle, m);
  // The dial speaks its tick label; with more than one day that lacks the date.
  if (manyDays(battle)) $('dial').setAttribute('aria-valuetext', whenText(battle, m));
  const words = airWords(battle, m);
  $('airWords').textContent = words; $('airWords').hidden = !words;
  const mo = momentAt(battle.moments, m);
  if (mo !== moment) {
    moment = mo;
    renderMoment(battle, mo);
  }
  renderEvents(battle, followed, m);
  closePop();
  draw();
}
let hashT = 0;
function settled() {
  clearTimeout(hashT);
  hashT = setTimeout(writeHash, 250);
}
function writeHash() {
  const parts = [`#/t/${clock(m).replace(' +', '+')}`];
  if (followed) parts.push(`follow/${followed}`);
  history.replaceState(null, '', location.search + parts.join('/'));
}

// Play: the battle runs at a chosen number of minutes per second.
let playing = 0, lastT = 0;
const playBtn = $('play');
function setPlaying(on) {
  cancelAnimationFrame(playing); playing = 0;
  playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play the battle'); playBtn.title = playBtn.getAttribute('aria-label');
  playBtn.classList.toggle('on', on);
  playBtn.innerHTML = on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5l12 7-12 7z" fill="currentColor"/></svg>';
  if (!on) { writeHash(); return; }
  if (m >= battle.end) setTime(battle.start);
  lastT = performance.now();
  const tick = (t) => {
    const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t;
    const v = Math.min(battle.end, m + dt * Number($('speed').value));
    dial.setValue(v, { animate: false });
    setTime(v);
    if (v >= battle.end) { setPlaying(false); return; }
    playing = requestAnimationFrame(tick);
  };
  playing = requestAnimationFrame(tick);
}
playBtn.addEventListener('click', () => setPlaying(!playing));
$('dial').addEventListener('pointerdown', () => { if (playing) setPlaying(false); });
$('dial').addEventListener('keydown', () => { if (playing) setPlaying(false); });

// Following someone: close in (about 3 km across a desktop map), or, for someone in the air or taking off
// within half an hour, wide enough (about 45 km) to see where they are flying. Closer in by hand stays closer.
const FOLLOW = 0.28, FOLLOW_AIR = 0.02;   // px per metre
const flies = (p, m) => p.track.some((q, k) => q.with && UNIT_TYPES[unitsById.get(q.with)?.type]?.kind === 'air' && q.m <= m + 30 && (p.track[k + 1]?.m ?? Infinity) >= m);
function follow(id, { now = false } = {}) {
  followed = battle.people.some((p) => p.id === id) ? id : null;
  if (id && !followed) console.warn(`follow: nobody with the id ${id} in this battle`);   // a stale link, or a check driving the wrong battle
  renderPeople(battle, followed, (next) => { follow(next); writeHash(); });
  renderEvents(battle, followed, m);
  if (followed) {
    // Where they are at the time shown (before they come on the field, where they first appear).
    const p = battle.people.find((q) => q.id === followed);
    cam.follow(() => personAt(p, Math.max(m, p.track[0].m), unitsById)?.at, Math.max(cam.scale, flies(p, m) ? FOLLOW_AIR : FOLLOW), now);
    cam.byHand = true;
  } else cam.unfollow();
  draw();
}
$('events').addEventListener('click', (e) => {
  const b = e.target.closest('.evt');
  if (!b) return;
  const v = Number(b.dataset.m);
  dial.setValue(v); setTime(v); writeHash();
});

// A place named in the moment's text: tapped, the map glides to put it at the
// centre (zooming out if it does not fit, in if it would be a speck) and
// outlines it for a few seconds; pointed at, it is outlined while pointed at.
const MARK_MS = 3500;
function markAlpha() {
  if (!marked) return 0;
  if (marked.hold) return 1;
  const t = (performance.now() - marked.t0) / MARK_MS;
  return t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.3);
}
function mark(i, hold) {
  marked = { i, t0: performance.now(), hold };
  cancelAnimationFrame(markRaf);
  const tick = () => {
    draw();
    if (marked && !marked.hold && markAlpha() <= 0) { marked = null; draw(); return; }
    if (marked && !marked.hold) markRaf = requestAnimationFrame(tick);
  };
  markRaf = requestAnimationFrame(tick);
}
function showPlace(i) {
  const p = battle.places[i];
  if (!p) return;
  const [x0, y0, x1, y1] = p.box, center = [(x0 + x1) / 2, (y0 + y1) / 2];
  const fit = cam.framing(center, [Math.max((x1 - x0) * 1.6, 2500), Math.max((y1 - y0) * 1.6, 1600)]).scale;
  // Keep the zoom if the place fits and is not lost in a wide view.
  const scale = cam.scale <= fit && cam.scale >= fit * 0.45 ? cam.scale : fit;
  if (followed) follow(null);
  cam.byHand = true;
  cam.go({ cx: center[0], cy: center[1], scale });
  writeHash();
  mark(i, false);
  // On a phone the text is below the map: bring the map back into view.
  const r = mapEl.getBoundingClientRect();
  if (r.top < -r.height / 3 || r.top > innerHeight - r.height / 2) mapEl.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
const body = $('momentBody');
body.addEventListener('click', (e) => { const b = e.target.closest('.placelink'); if (b) showPlace(Number(b.dataset.place)); });
body.addEventListener('pointerover', (e) => { const b = e.target.closest('.placelink'); if (b && e.pointerType === 'mouse' && !(marked && !marked.hold)) mark(Number(b.dataset.place), true); });
body.addEventListener('pointerout', (e) => { const b = e.target.closest('.placelink'); if (b && marked?.hold) { marked = null; draw(); } });

// Dragging the map lets go of the person followed.
cam.onUnlock = () => { follow(null); writeHash(); };

// The map: tap a unit for its pop-up, tap a person to follow them; a tap on
// the ground closes the pop-up.
const pop = $('pop');
function closePop() { if (!pop.hidden) { pop.hidden = true; focus = null; } }
cam.onTap = (pt) => {
  const person = personAtScreen(placedPeople, pt);
  if (person) { follow(person.p.id === followed ? null : person.p.id); writeHash(); return; }
  const u = unitAt(placedUnits, pt);
  if (!u) { closePop(); draw(); return; }
  focus = u.u.id;
  const html = unitPop(battle, u);
  pop.innerHTML = `${html}<button type="button" class="popclose" aria-label="Close">×</button>`;
  pop.hidden = false;
  const r = canvas.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  pop.style.left = `${Math.max(6, Math.min(r.width - pw - 6, pt[0] + 14))}px`;
  pop.style.top = `${Math.max(6, Math.min(r.height - ph - 6, pt[1] - ph / 2))}px`;
  pop.querySelector('.popclose').addEventListener('click', () => { closePop(); draw(); });
  draw();
};
// Escape closes a unit's pop-up; with none open, in World at War's overlay, it
// asks the overlay to close (keys pressed in here do not reach it).
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!pop.hidden) { closePop(); draw(); return; }
  if (root.classList.contains('embed') && window.parent !== window) window.parent.postMessage({ type: 'waw-battle-close' }, '*');
});
$('zoomIn').addEventListener('click', () => cam.zoomAt(1.6));
// Smoke and haze can be switched off, to see every unit clearly.
// The wind, where it is known: an arrow the way it blows, and where it comes from.
if (battle.weather?.wind) {
  const { from, kmh } = battle.weather.wind, mark = $('windMark');
  const point = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round((((from % 360) + 360) % 360) / 22.5) % 16];
  mark.querySelector('svg').style.transform = `rotate(${from}deg)`;
  mark.lastElementChild.innerHTML = `<span class="long">Wind from the </span>${point}, ${kmh} km/h`;
  mark.setAttribute('aria-label', `Wind from the ${point}, ${kmh} km/h`);
  mark.hidden = false;
}
const airBtn = $('airToggle');
airBtn.addEventListener('click', () => { air = !air; airBtn.setAttribute('aria-pressed', String(air)); draw(); });
$('zoomOut').addEventListener('click', () => cam.zoomAt(1 / 1.6));
$('frame').addEventListener('click', () => { cam.byHand = false; follow(null); writeHash(); cam.go(cam.framing([0, 0], battle.view.size)); });

// Theme: the toggle, and redrawing when it changes.
const themeBtn = $('themeToggle');
const themeLabel = () => { const l = root.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'; themeBtn.setAttribute('aria-label', l); themeBtn.title = l; };
themeLabel();
themeBtn.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  const url = new URL(location.href); url.searchParams.set('theme', root.dataset.theme); history.replaceState(null, '', url);
});
new MutationObserver(() => { col = mapColors(mapEl); colVersion++; inkCache.clear(); clearGroundCache(); renderLegend(battle); themeLabel(); dial.draw(); draw(); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

// The address, on load and when it changes by hand.
function readHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  let t = null, who = null;
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i] === 't') t = parts[i + 1] === 'start' ? battle.start : parseClock(decodeURIComponent(parts[i + 1] || ''));
    if (parts[i] === 'follow') who = decodeURIComponent(parts[i + 1] || '');
  }
  return { t, who };
}
function applyHash({ now = false } = {}) {
  const { t, who } = readHash();
  // An address outside the battle (#/t/08:30 when it begins at 21:00) opens at its nearer end.
  const v = t == null ? battle.start : Math.min(battle.end, Math.max(battle.start, t));
  // A jump: no spin, so the moment there frames the map at once.
  dial.setValue(v, { animate: false });
  setTime(v);
  // The camera moves only when asked: on opening, to the moment opened at; after that, only to follow someone.
  const mo = momentAt(battle.moments, v);
  if (now && !who && mo?.view) cam.go(cam.framing(mo.view.center, mo.view.size), true);
  if (who !== followed) follow(who, { now });
}
window.addEventListener('hashchange', () => applyHash());

// On GitHub Pages the repository is the first part of the path.
if (location.hostname.endsWith('.github.io')) $('repoLink').href = `https://github.com/${location.hostname.split('.')[0]}/${location.pathname.split('/')[1]}`;
$('clock').classList.toggle('days', manyDays(battle));
renderLegend(battle);
renderNotes(battle, battle.terrain.hillshade ? 'Copernicus GLO-30 DEM, © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA' : '');
renderPeople(battle, followed, (next) => { follow(next); writeHash(); });
const fit = () => { cam.resize(); dial.resize(); draw(); };
new ResizeObserver(fit).observe($('mapwrap'));
new ResizeObserver(() => dial.resize()).observe($('dial').parentElement);
cam.fits(battle.view.size); dial.resize();
const first = momentAt(battle.moments, battle.start);
cam.go(first?.view ? cam.framing(first.view.center, first.view.size) : cam.framing([0, 0], battle.view.size), true);
applyHash({ now: true });
