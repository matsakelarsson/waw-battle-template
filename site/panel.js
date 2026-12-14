// The panel beside the map, laid out as a World at War story: the battle and
// the time, the moment's title and text, its facts; then the people to follow,
// with what happened to the one followed, the map key, and the sources.
import { clock, dayAfter } from './battle-time.js';
import { typeSwatch } from './units.js';
import { groundName, groundSwatch } from './ground.js';
import { GROUND_KINDS } from './lists.js';
import { hasGuns } from './sky.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (id) => document.getElementById(id);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "18 June 1815"; a date before year 1 as "12 September 490 BCE". */
export const dateText = (day, year = true) => { const [, bce, y, mo, d] = /^(-?)(\d+)-(\d+)-(\d+)$/.exec(day); return `${Number(d)} ${MONTHS[mo - 1]}${year ? ` ${Number(y)}${bce ? ' BCE' : ''}` : ''}`; };
/** Whether the battle runs past midnight: then times are given with their date. */
export const manyDays = (battle) => battle.end >= 1440;
/** The day minute `m` falls on, counted from the battle's first (0), its date, and the minute within it. */
export const dayOf = (battle, m) => { const n = Math.floor((m + 1e-6) / 1440); return { n, day: dayAfter(battle.day, n), inDay: m - n * 1440 }; };
/** Minute `m` as a clock time; in a battle of more than one day with its date, "15:25, 3 July". */
export const whenText = (battle, m) => { if (!manyDays(battle)) return clock(m); const { day, inDay } = dayOf(battle, m); return `${clock(inDay)}, ${dateText(day, false)}`; };

/** The moment told at minute `m`: the last at or before it. */
export function momentAt(moments, m) {
  let out = null;
  for (const mo of moments) { if (mo.m > m + 1e-6) break; out = mo; }
  return out;
}

export function renderMoment(battle, mo) {
  const { day, inDay } = dayOf(battle, mo ? mo.m : battle.start);
  $('eyebrow').innerHTML = `<b>${esc(battle.name)}</b> · ${esc(dateText(day))}${mo ? ` · ${esc(clock(inDay))}` : ''}`;
  $('momentTitle').textContent = mo ? mo.title : battle.name;
  // The places named in the text are links: they put the place at the map's centre.
  // A line may break on either side of a button, so the text touching it, such as
  // "'s" after or "(" before, goes with it in one piece that does not break.
  const linked = (text, links = []) => {
    let out = '', at = 0;
    links.forEach(([a, z, i], n) => {
      const pre = a - /\S*$/.exec(text.slice(at, a))[0].length, post = z + /^\S*/.exec(text.slice(z, links[n + 1]?.[0] ?? text.length))[0].length;
      out += `${esc(text.slice(at, pre))}<span class="nobreak">${esc(text.slice(pre, a))}<button type="button" class="placelink" data-place="${i}" title="Show ${esc(battle.places[i].name)} on the map">${esc(text.slice(a, z))}</button>${esc(text.slice(z, post))}</span>`;
      at = post;
    });
    return out + esc(text.slice(at));
  };
  $('momentBody').innerHTML = mo ? mo.body.map((p, k) => `<p>${linked(p, mo.links?.[k])}</p>`).join('') : '';
  const facts = $('facts');
  facts.hidden = !mo?.facts?.length;
  facts.innerHTML = mo?.facts?.length ? mo.facts.map((f) => `<dt>${esc(f[0])}</dt><dd>${esc(f[1])}</dd>`).join('') : '';
}

export function renderPeople(battle, followed, onFollow) {
  const box = $('people');
  box.innerHTML = battle.people.map((p) => {
    const ink = battle.sides.find((s) => s.id === p.side)?.ink || 'none';
    return `<button type="button" class="chip" data-id="${esc(p.id)}" aria-pressed="${p.id === followed}" style="--side: var(--ink-${ink})"><span class="ring" aria-hidden="true"></span>${esc(p.name)}</button>`;
  }).join('');
  for (const b of box.querySelectorAll('.chip')) b.addEventListener('click', () => onFollow(b.dataset.id === followed ? null : b.dataset.id));
}

/** What happened to the person followed, up to minute `m`: past events plain, later ones faint. */
export function renderEvents(battle, followed, m) {
  const list = $('events'), p = battle.people.find((q) => q.id === followed);
  list.hidden = !p;
  if (!p) { list.innerHTML = ''; return; }
  const head = `<li class="who"><b>${esc(p.name)}</b>${p.role ? ` · ${esc(p.role)}` : ''}</li>`;
  list.innerHTML = head + (p.events.length ? p.events.map((e) => `<li class="${e.m <= m ? 'past' : 'later'}"><button type="button" data-m="${e.m}" class="evt"><time>${esc(whenText(battle, e.m))}</time> ${esc(e.text || e.kind)}</button></li>`).join('') : '<li class="later">Nothing recorded happened to them.</li>');
}

export function renderLegend(battle) {
  const types = [...new Set(battle.units.map((u) => u.type))];
  const sides = battle.sides.map((s) => `<li><span class="sw" style="background: var(--ink-${esc(s.ink)})"></span>${esc(s.name)}</li>`).join('');
  const kinds = types.map((t) => `<li>${typeSwatch(t)}${esc(t[0].toUpperCase() + t.slice(1))}</li>`).join('');
  const states = '<li><span class="st-engaged" aria-hidden="true"></span>Engaged</li><li><span class="st-routed" aria-hidden="true"></span>Routed</li><li><span class="st-destroyed" aria-hidden="true"></span>Destroyed</li>'
    + (battle.units.some((u) => u.track.some((p) => p.state === 'captured')) ? '<li><span class="st-captured" aria-hidden="true"></span>Taken by the enemy</li>' : '')
    + (battle.units.some((u) => u.track.some((p) => p.state === 'disabled')) ? '<li><span class="st-disabled" aria-hidden="true"></span>Out of action</li>' : '');
  const g = battle.terrain.ground, groundKinds = [...new Set([g.default?.kind, ...g.areas.map((a) => a.kind)].filter(Boolean))];
  const ground = groundKinds.length ? `<h3>The ground</h3><ul class="groundkeys">${groundKinds.map((k) => {
    const text = k === g.default?.kind ? g.default.text : GROUND_KINDS[k].text;
    return `<li><img src="${groundSwatch(k, document.getElementById('mapwrap') || document.documentElement)}" alt=""><span><b>${esc(groundName(k))}</b>${k === g.default?.kind ? ' (most of the field)' : ''}: ${esc(text)}</span></li>`;
  }).join('')}</ul>${battle.terrain.hillshade?.method ? `<p class="keynote">${esc(battle.terrain.hillshade.method)}</p>` : ''}${battle.terrain.features.some((f) => f.grades) ? '<p class="keynote">Roads are shaded with the slopes they cross. Chevrons on a road point uphill, as on road maps: one for a grade of 5–9 %, two for 9–13 %, three for steeper (on the ground as estimated).</p>' : ''}` : '';
  const w = battle.weather;
  const air = w && (w.text || w.fires?.length) ? `<h3>The air</h3>${w.text ? `<p class="keynote">${esc(w.text)}</p>` : ''}${w.fires.map((f) => `<p class="keynote"><b>${esc(f.name)}</b>${f.text ? `: ${esc(f.text)}` : ''}</p>`).join('')}<p class="keynote">${hasGuns(battle) ? 'Gun smoke rises wherever a unit is engaged; the cloud button' : 'The cloud button'} over the map switches smoke and haze off.</p>` : '';
  $('legend').innerHTML = `${ground}${air}<h3>Map key</h3><ul class="keys">${sides}</ul><ul class="keys">${kinds}</ul><ul class="keys">${states}</ul><p class="keynote">Blocks are drawn to scale where the sources give a frontage, and never smaller than can be seen; their heavier edge is their front. Marks above them give their size (X brigade, ||| regiment).</p>`;
}

export function renderNotes(battle, terrainSource) {
  const notes = battle.notes.map((n) => `<p>${esc(n)}</p>`).join('');
  const src = battle.sources.map((s) => `<li>${s.url ? `<a href="${esc(s.url)}">${esc(s.title)}</a>` : esc(s.title)}</li>`).join('');
  $('notes').innerHTML = `${notes}<h3>Sources</h3><ul>${src}</ul>${terrainSource ? `<p class="keynote">Elevation: ${esc(terrainSource)}.</p>` : ''}`;
  $('notesBox').hidden = !notes && !src;
}

/** The pop-up for a unit. */
export function unitPop(battle, p) {
  const side = battle.sides.find((s) => s.id === (p.side ?? p.u.side));
  const was = p.side && p.side !== p.u.side ? battle.sides.find((s) => s.id === p.u.side) : null;
  const cmd = p.u.commander && battle.people.find((q) => q.id === p.u.commander);
  const rows = [
    ['Side', was ? `${side?.name} (went over from the ${was.name})` : side?.name], ['Type', `${p.u.type}${p.u.echelon ? `, ${p.u.echelon}` : ''}`],
    ['Strength', p.strength != null ? new Intl.NumberFormat('en-GB').format(p.strength) : null],
    ['Commander', cmd?.name], ['Now', p.s.state],
  ].filter((r) => r[1]);
  return `<h3>${esc(p.u.name)}</h3><dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${p.note ? `<p>${esc(p.note)}</p>` : ''}`;
}
