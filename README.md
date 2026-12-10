# World at War: battle template

A template for telling one battle minute by minute, as a part of
[World at War](https://matsakelarsson.github.io/world-at-war/). Each battle
lives in a repository of its own, `waw-battle-<id>`, made from this one with
GitHub's **Use this template**; World at War opens it from the war's step in a
full-screen overlay. How to make one, and why it is built this way:
[BATTLES.md](BATTLES.md).

What a battle site shows:

- **The ground**: a hillshade and contour lines from 30 m elevation data, and
  on top the features of the time drawn from period maps (woods, villages,
  roads and their ditches, streams, windmills).
- **The units**, to scale: blocks in their side's colour, frontage across and
  depth along the way they face, with a NATO-style mark for the arm (a cross
  for foot, a slash for horse, a dot for guns) and their size above; ships as
  hulls, aircraft as planes. Engaged units are hatched, routed ones broken up,
  destroyed ones left as an outline. Where a unit went in the last half hour
  trails behind it, with chevrons while it moves.
- **The people**: follow anyone and the map keeps them in view, draws the way
  they went and lists what happened to them.
- **Time without steps**: World at War's dial, turning smoothly through the
  battle; drag it, flick it, swipe it, or play the battle.

Addresses: `#/t/11:30` opens at a time, `#/follow/<person>` follows someone,
both together as `#/t/11:30/follow/<person>`; `?theme=light|dark`, and
`?embed=1` (used by the overlay) hides the header and footer.

## Working on it

```sh
npm install
npm test                     # unit tests, no build
node tools/terrain.mjs       # elevation → terrain/ (once, and when the view changes)
npm run build                # check battle.yaml and write dist/
node tools/serve.mjs         # http://localhost:8080/
```

| File | What it is |
| --- | --- |
| `battle.yaml` | The battle: its sides, terrain, units, people, moments and sources (below) |
| `terrain/` | The hillshade and contours made by `tools/terrain.mjs`, committed |
| `site/` | The page; it loads the dial, chevrons and colour tokens from World at War's `shared/v1/` |
| `tools/compile.mjs` | Checks `battle.yaml` and compiles it to `dist/data/battle.json` |
| `tools/terrain.mjs` | Copernicus GLO-30 tiles → `terrain/hillshade.png` and `terrain/terrain.json` |
| `tools/sync.mjs` | Copies a newer template's code into a battle repository |
| `.github/workflows/pages.yml` | Tests, builds and deploys to GitHub Pages on every push to `main` |

## battle.yaml

Words follow World at War's glossary. Times are local clock times,
`"YYYY-MM-DDTHH:MM"`, all between `start` and `end`; places are `[lon, lat]`.

- `id`, `name`; `war` and `step`: the World at War war id and the step number
  (from 1) the battle opens from; `start`, `end`.
- `view`: `center: [lon, lat]` and `size_km: [width, height]`, the frame the
  battle opens on and the area `tools/terrain.mjs` covers (with a margin).
- `sides`: `id`, `name`, `ink` (one of World at War's inks: `site/lists.js`),
  `polities` (World at War polity ids, optional).
- `terrain`: `dem: true` once `terrain/` is made; `features`, each with
  `kind`, `name`, `source`, and by kind a `polygon` (or `polygons`), a `line`
  (or `lines`, with an optional `width_m`), or a point `at`. Kinds:
  `site/lists.js`, `TERRAIN_KINDS`. `from` and `until` (times) show a feature
  only for part of the battle (a village set on fire).
- `units`: `id`, `side`, `name`, `short` (a label for when zoomed out),
  `type` and `echelon` (`site/lists.js`), `strength`, `commander` (a person's
  id), and a `track` of timed points: `{ t, at, facing, frontage_m, depth_m,
  state, strength, note }`. `facing` is degrees clockwise from north; without
  it a unit faces the way it moves. A `state` (`formed`, `moving`, `engaged`,
  `routed`, `destroyed`) lasts until a later point changes it. Between points a
  unit moves in a straight line at an even pace, so add points where it turned
  or stood still.
- `people`: `id`, `name`, `role`, `side`, and a `track` of `{ t, at }` or
  `{ t, with: <unit id> }` (riding with a unit, wherever it goes); `events`:
  `{ t, kind, text, at }`, kinds `wounded`, `killed`, `captured`, `command`,
  `arrives`, `leaves`. An event with `at` is marked on the map.
- `moments`: the story, `{ t, title, body: [paragraphs], facts: [[label,
  value]], view: { center, size_km } }`. The panel tells the latest moment at
  or before the time on the dial; `view` frames the map when it is reached,
  unless the reader has moved the map or follows someone.
- `notes`, `sources`: `[{ title, url }]`.

`npm run build` stops on errors (a unit on an unknown side, a track out of
time order, a time outside the battle) and warns of points far outside the
view and features without a source.

## Terrain

`tools/terrain.mjs` uses the Copernicus GLO-30 digital surface model:
© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided
under COPERNICUS by the European Union and ESA; all rights reserved. It is a
surface model, so today's towns, woods, railway embankments and spoil heaps
show in the hillshade: draw the period features over it, and say in the notes
where today's ground differs from the battle's. On a flat field the relief is
exaggerated (the factor is in `terrain/terrain.json`) so that low rises read.

## Licence

GPL-3.0 (LICENSE), as World at War, whose code the site shares.
