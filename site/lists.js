// The fixed lists of a battle site: what battle.yaml may use, and the defaults.
// The build checks content against them and the site draws from them.

/** World at War's inks (its site/lists.js), drawn from the shared tokens.css as var(--ink-<name>). */
export const INKS = ['blue', 'red', 'purple', 'orange', 'green', 'teal', 'brown', 'magenta', 'gold', 'slate', 'navy', 'olive', 'none'];

/**
 * Unit types. `kind` says how a unit is drawn: a block to scale on land, a
 * ship's hull, or an aircraft. `depth` is the default depth of a block in
 * metres, `frontage` its default width; `glyph` is the mark on it.
 */
export const UNIT_TYPES = {
  infantry: { kind: 'land', glyph: 'cross', frontage: 150, depth: 40 },
  airborne: { kind: 'land', glyph: 'airborne', frontage: 150, depth: 60 },
  pike: { kind: 'land', glyph: 'cross', frontage: 100, depth: 50 },
  musketeers: { kind: 'land', glyph: 'cross', frontage: 100, depth: 30 },
  cavalry: { kind: 'land', glyph: 'slash', frontage: 150, depth: 40 },
  dragoons: { kind: 'land', glyph: 'slash-cross', frontage: 100, depth: 30 },
  artillery: { kind: 'land', glyph: 'dot', frontage: 80, depth: 30 },
  baggage: { kind: 'land', glyph: 'wheel', frontage: 100, depth: 60 },
  engineers: { kind: 'land', glyph: 'bridge', frontage: 60, depth: 30 },
  armour: { kind: 'land', glyph: 'oval', frontage: 300, depth: 200 },
  headquarters: { kind: 'land', glyph: 'flag', frontage: 40, depth: 40 },
  ship: { kind: 'ship', glyph: 'hull', frontage: 15, depth: 55 },
  carrier: { kind: 'ship', glyph: 'deck', frontage: 30, depth: 250 },
  submarine: { kind: 'ship', glyph: 'submarine', frontage: 8, depth: 95 },
  galley: { kind: 'ship', glyph: 'hull', frontage: 6, depth: 40 },
  'landing-craft': { kind: 'ship', glyph: 'hull', frontage: 9, depth: 50 },
  aircraft: { kind: 'air', glyph: 'plane', frontage: 30, depth: 30 },
};

/** Echelons, smallest first, with the mark drawn above a block (NATO-style). */
export const ECHELONS = {
  company: '|', squadron: '|', battalion: '||', regiment: '|||', brigade: 'X', division: 'XX', corps: 'XXX', army: 'XXXX',
  // Ships are rated, not grouped; aircraft fly in formations.
  'first-rate': 'I', 'second-rate': 'II', 'third-rate': 'III', 'fourth-rate': 'IV', 'fifth-rate': 'V', 'sixth-rate': 'VI',
  flight: '·', wing: '··',
};

/**
 * What a unit may be doing; each is drawn differently, and a unit `gone` from
 * the field (marched off, or aboard ship) is not drawn. `captured`: taken by
 * the enemy (a ship that struck its colours, troops that laid down their arms).
 * `disabled`: out of the fight but still there (a ship dead in the water,
 * burning or abandoned, that has not yet sunk).
 */
export const UNIT_STATES = ['formed', 'moving', 'engaged', 'routed', 'disabled', 'destroyed', 'captured', 'gone'];

/** What can happen to a person. */
export const PERSON_EVENTS = ['wounded', 'killed', 'captured', 'command', 'arrives', 'leaves', 'action'];

/**
 * Period features drawn over the ground, by kind: the shapes each may take
 * (an area is a polygon, a line a polyline, a point one place; `label` is a
 * name at a place). Towns are drawn from blocks, streets, squares, walls,
 * gates and moats.
 */
export const TERRAIN_KINDS = {
  woods: ['area'], village: ['area'], town: ['area'], building: ['area'], block: ['area'], square: ['area'], fields: ['area'], marsh: ['area'], water: ['area'], shoal: ['area'],
  road: ['line'], track: ['line'], railway: ['line'], runway: ['line'], street: ['line'], ditch: ['line'], stream: ['line'], river: ['line'], depth: ['line'], wall: ['line'], moat: ['line'], hedge: ['line'], fence: ['line'], earthwork: ['line'],
  hill: ['label', 'line'], windmill: ['point'], strongpoint: ['point'], battery: ['point'], beach: ['label'], cape: ['label'], island: ['label'], sector: ['label'], church: ['point', 'area'], castle: ['point', 'area'], monument: ['point'], gate: ['point'],
};

/** A fence (rail or board) is drawn and labelled only when the map is closer in than this, in pixels per metre: a field's many fences would hide the ground further out. */
export const FENCE_SCALE = 0.2;

/**
 * What the ground was, under the feet and hooves: each kind with a name for
 * the key and a default line on what it meant for troops (battle.yaml can say
 * more for each area). The site draws each with its own texture.
 */
export const GROUND_KINDS = {
  ploughland: { name: 'Ploughland', text: 'Ploughed fields: heavy, uneven going, worse when wet.' },
  stubble: { name: 'Stubble', text: 'Harvested fields: open and firm, good going for horse and foot.' },
  'winter-grain': { name: 'Winter grain', text: 'Fields sown with winter rye or wheat: soft and open.' },
  fallow: { name: 'Fallow', text: 'Fields left to rest this year, grazed: rough grass, firm going.' },
  meadow: { name: 'Meadow', text: 'Mown grassland, often wet: soft going for horse.' },
  pasture: { name: 'Pasture', text: 'Grazed grassland: open and firm.' },
  gardens: { name: 'Gardens', text: 'Fenced or walled plots by the houses: broken ground and cover.' },
  marsh: { name: 'Wet ground', text: 'Marsh and wet meadow: slow, hard going for horse.' },
  heath: { name: 'Heath', text: 'Rough grazing and scrub on poor soil.' },
  woods: { name: 'Woods', text: 'Woodland: no room for formed troops.' },
  vineyard: { name: 'Vineyard', text: 'Vines on stakes: an obstacle to formed troops.' },
  pond: { name: 'Pond', text: 'Standing water: impassable.' },
  sand: { name: 'Sand', text: 'Beach and dunes: loose, tiring going; ships could be drawn up on it.' },
  bocage: { name: 'Bocage', text: 'Small fields and orchards behind banked hedgerows: every field a little fort; tanks and men got through only by the gates or by cutting a way.' },
  paddy: { name: 'Rice paddies', text: 'Rice fields between low earth banks, flooded in the growing season and mud after rain: deep, clinging going, crossed on the banks.' },
  flooded: { name: 'Flooded meadows', text: 'Low meadows flooded on purpose: shallow water over soft ground, with deep ditches hidden beneath it.' },
  camp: { name: 'Camp', text: 'Tents in rows, with their ropes, horse lines and baggage: no room for formed troops.' },
};

/** Elevation landforms added to the smoothed base (tools/terrain.mjs). */
export const LANDFORM_KINDS = ['hill', 'ridge', 'valley', 'bank'];

/**
 * The keys each part of a battle.yaml may have (README, "battle.yaml"). The
 * build rejects any other, so a misspelt key, or one put where it does
 * nothing (aliases on a unit), is not silently ignored. `source` and `why`
 * are for the reader of battle.yaml; `estimate` also marks an area or the
 * relief as estimated in the key.
 */
export const KEYS = {
  top: ['id', 'name', 'war', 'step', 'start', 'end', 'utc_offset', 'view', 'sides', 'terrain', 'units', 'people', 'moments', 'weather', 'notes', 'sources'],
  view: ['center', 'size_km'],
  side: ['id', 'name', 'ink', 'polities'],
  terrain: ['relief', 'ground', 'features'],
  relief: ['base_smoothing_m', 'exaggeration', 'contour_interval_m', 'margin', 'resolution_m', 'elevation', 'exclude', 'landforms'],
  elevation: ['grid', 'source'],
  exclude: ['name', 'polygon', 'line', 'width_m', 'source', 'why'],
  landform: ['kind', 'name', 'at', 'line', 'height_m', 'depth_m', 'width_m', 'radius_m', 'source', 'estimate', 'why'],
  ground: ['default', 'areas'],
  groundDefault: ['kind', 'text', 'source', 'estimate', 'why'],
  area: ['kind', 'name', 'label', 'aliases', 'polygon', 'polygons', 'text', 'source', 'estimate', 'why'],
  feature: ['kind', 'name', 'at', 'line', 'lines', 'polygon', 'polygons', 'width_m', 'smooth', 'text', 'named', 'aliases', 'settlement', 'from', 'until', 'source', 'estimate', 'why'],
  unit: ['id', 'side', 'name', 'short', 'named', 'type', 'echelon', 'strength', 'commander', 'track'],
  unitPoint: ['t', 'at', 'facing', 'frontage_m', 'depth_m', 'state', 'strength', 'note', 'side'],
  person: ['id', 'name', 'role', 'side', 'commander', 'track', 'events'],
  personPoint: ['t', 'at', 'with'],
  event: ['t', 'kind', 'text', 'at'],
  moment: ['t', 'title', 'body', 'facts', 'view'],
  weather: ['text', 'source', 'haze', 'sun', 'wind', 'fires'],
  weatherPoint: ['t', 'amount'],
  wind: ['from', 'kmh'],
  fire: ['name', 'at', 'with', 'radius_m', 'from', 'until', 'text'],
  source: ['title', 'url'],
};

/** World at War, whose shared files the site loads and to which it links back. */
export const WAW = 'https://matsakelarsson.github.io/world-at-war/';
