// The panel beside the map, laid out as a World at War story: the battle and
// the time, the moment's title and text, its facts; then the people to follow,
// with what happened to the one followed, the map key, and the sources.
import { clock } from './battle-time.js';
import { typeSwatch } from './units.js';
import { groundAt, groundName, groundSwatch, insidePolygons } from './ground.js';
import { GROUND_KINDS } from './lists.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (id) => document.getElementById(id);
const dateText = (day) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00Z`));

/** The moment told at minute `m`: the last at or before it. */
export function momentAt(moments, m) {
  let out = null;
  for (const mo of moments) { if (mo.m > m + 1e-6) break; out = mo; }
  return out;
}

export function renderMoment(battle, mo) {
  $('eyebrow').innerHTML = `<b>${esc(battle.name)}</b> · ${esc(dateText(battle.day))}${mo ? ` · ${esc(clock(mo.m))}` : ''}`;
  $('momentTitle').textContent = mo ? mo.title : battle.name;
  $('momentBody').innerHTML = mo ? mo.body.map((p) => `<p>${esc(p)}</p>`).join('') : '';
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
  list.innerHTML = head + (p.events.length ? p.events.map((e) => `<li class="${e.m <= m ? 'past' : 'later'}"><button type="button" data-m="${e.m}" class="evt"><time>${esc(clock(e.m))}</time> ${esc(e.text || e.kind)}</button></li>`).join('') : '<li class="later">Nothing recorded happened to them.</li>');
}

export function renderLegend(battle) {
  const types = [...new Set(battle.units.map((u) => u.type))];
  const sides = battle.sides.map((s) => `<li><span class="sw" style="background: var(--ink-${esc(s.ink)})"></span>${esc(s.name)}</li>`).join('');
  const kinds = types.map((t) => `<li>${typeSwatch(t)}${esc(t[0].toUpperCase() + t.slice(1))}</li>`).join('');
  const states = '<li><span class="st-engaged" aria-hidden="true"></span>Engaged</li><li><span class="st-routed" aria-hidden="true"></span>Routed</li><li><span class="st-destroyed" aria-hidden="true"></span>Destroyed</li>';
  const g = battle.terrain.ground, groundKinds = [...new Set([g.default?.kind, ...g.areas.map((a) => a.kind)].filter(Boolean))];
  const ground = groundKinds.length ? `<h3>The ground</h3><ul class="groundkeys">${groundKinds.map((k) => {
    const text = k === g.default?.kind ? g.default.text : GROUND_KINDS[k].text;
    return `<li><img src="${groundSwatch(k, document.documentElement)}" alt=""><span><b>${esc(groundName(k))}</b>${k === g.default?.kind ? ' (most of the field)' : ''}: ${esc(text)}</span></li>`;
  }).join('')}</ul><p class="keynote">Tap the map for what the ground was at that spot.${battle.terrain.hillshade?.method ? ` ${esc(battle.terrain.hillshade.method)}` : ''}</p>` : '';
  $('legend').innerHTML = `${ground}<h3>Map key</h3><ul class="keys">${sides}</ul><ul class="keys">${kinds}</ul><ul class="keys">${states}</ul><p class="keynote">Blocks are drawn to scale where the sources give a frontage, and never smaller than can be seen; their heavier edge is their front. Marks above them give their size (X brigade, ||| regiment).</p>`;
}

export function renderNotes(battle, terrainSource) {
  const notes = battle.notes.map((n) => `<p>${esc(n)}</p>`).join('');
  const src = battle.sources.map((s) => `<li>${s.url ? `<a href="${esc(s.url)}">${esc(s.title)}</a>` : esc(s.title)}</li>`).join('');
  $('notes').innerHTML = `${notes}<h3>Sources</h3><ul>${src}</ul>${terrainSource ? `<p class="keynote">Elevation: ${esc(terrainSource)}.</p>` : ''}`;
  $('notesBox').hidden = !notes && !src;
}

const BUILT = { block: 'Houses', square: 'Market square', castle: 'Castle', church: 'Church', building: 'Building' };
/** The pop-up for a spot of ground (metres): the building there, or what the ground was. */
export function groundPop(battle, pt, m) {
  const visible = (f) => (f.from == null || f.from <= m) && (f.until == null || m < f.until);
  const built = [...battle.terrain.features].reverse().find((f) => BUILT[f.kind] && f.polygons && visible(f) && insidePolygons(pt, f.polygons))
    || [...battle.terrain.features].reverse().find((f) => (f.kind === 'woods' || f.kind === 'water' || f.kind === 'marsh' || f.kind === 'village' || f.kind === 'town') && f.polygons && visible(f) && insidePolygons(pt, f.polygons));
  if (built) {
    const title = built.name || (built.settlement ? `${BUILT[built.kind] || built.kind}, ${built.settlement}` : BUILT[built.kind] || built.kind);
    return `<h3>${esc(title)}</h3>${built.text ? `<p>${esc(built.text)}</p>` : ''}`;
  }
  const g = groundAt(battle.terrain.ground, pt);
  if (!g) return null;
  return `<h3>${esc(g.name || groundName(g.kind))}</h3><p>${esc(g.text)}</p>${g.estimate ? '<p class="keynote">Estimated: the sources do not say exactly.</p>' : ''}`;
}

/** The pop-up for a unit. */
export function unitPop(battle, p) {
  const side = battle.sides.find((s) => s.id === p.u.side);
  const cmd = p.u.commander && battle.people.find((q) => q.id === p.u.commander);
  const rows = [
    ['Side', side?.name], ['Type', `${p.u.type}${p.u.echelon ? `, ${p.u.echelon}` : ''}`],
    ['Strength', p.strength != null ? new Intl.NumberFormat('en-GB').format(p.strength) : null],
    ['Commander', cmd?.name], ['Now', p.s.state],
  ].filter((r) => r[1]);
  return `<h3>${esc(p.u.name)}</h3><dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${p.note ? `<p>${esc(p.note)}</p>` : ''}`;
}
