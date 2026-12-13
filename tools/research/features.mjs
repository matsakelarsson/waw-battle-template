// YAML flow lines for a battle's research/geometry.mjs to write into
// geometry.json's areas and features.
//
//   areas.push(`      - ${item({ kind: 'camp', name: "Weide's camp", aliases: ["Weide's division"], polygons: raw(rings), text, source })}`);
//
// Values go out as JSON (which is YAML); raw(text) goes out as written (the
// coordinates, already formatted). A ground area of a kind other than woods or
// marsh is named on the map only with a `label`, and the build refuses
// `aliases` without one: item() gives such an area with aliases its name as
// label, unless it has one.
const LABELLED = new Set(['ploughland', 'stubble', 'winter-grain', 'fallow', 'meadow', 'pasture', 'gardens', 'heath', 'vineyard', 'pond', 'sand', 'bocage', 'flooded', 'camp']);

class Raw { constructor(text) { this.text = text; } }
/** A value item() writes as it is. */
export const raw = (text) => new Raw(text);

/** `{ k: v, … }` on one line, with a ground area's label filled in (above). */
export function item(o) {
  let v = o;
  if (LABELLED.has(o.kind) && o.aliases?.length && o.label == null) { const { kind, name, ...rest } = o; v = { kind, name, label: name, ...rest }; }
  const out = (x) => (x instanceof Raw ? x.text : JSON.stringify(x));
  return `{ ${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${k}: ${out(x)}`).join(', ')} }`;
}
