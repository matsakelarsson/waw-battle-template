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
  galley: { kind: 'ship', glyph: 'hull', frontage: 6, depth: 40 },
  aircraft: { kind: 'air', glyph: 'plane', frontage: 30, depth: 30 },
};

/** Echelons, smallest first, with the mark drawn above a block (NATO-style). */
export const ECHELONS = {
  company: '|', squadron: '|', battalion: '||', regiment: '|||', brigade: 'X', division: 'XX', corps: 'XXX', army: 'XXXX',
  // Ships are rated, not grouped; aircraft fly in formations.
  'first-rate': 'I', 'second-rate': 'II', 'third-rate': 'III', 'fourth-rate': 'IV', 'fifth-rate': 'V', 'sixth-rate': 'VI',
  flight: '·', wing: '··',
};

/** What a unit may be doing; each is drawn differently. */
export const UNIT_STATES = ['formed', 'moving', 'engaged', 'routed', 'destroyed'];

/** What can happen to a person. */
export const PERSON_EVENTS = ['wounded', 'killed', 'captured', 'command', 'arrives', 'leaves'];

/** Period terrain on top of the hillshade; `area` kinds are polygons, the others lines (or points for a windmill). */
export const TERRAIN_KINDS = {
  woods: 'area', village: 'area', building: 'area', fields: 'area', marsh: 'area', water: 'area', town: 'area',
  road: 'line', track: 'line', ditch: 'line', stream: 'line', river: 'line', wall: 'line', hedge: 'line', earthwork: 'line',
  hill: 'label', windmill: 'point', church: 'point', castle: 'point', monument: 'point',
};

/** The keys a battle.yaml may have at the top. */
export const TOP_KEYS = ['id', 'name', 'war', 'step', 'start', 'end', 'view', 'sides', 'terrain', 'units', 'people', 'moments', 'notes', 'sources'];

/** World at War, whose shared files the site loads and to which it links back. */
export const WAW = 'https://matsakelarsson.github.io/world-at-war/';
