# World at War: battle template

A template for telling one battle minute by minute, as a part of
[World at War](https://matsakelarsson.github.io/world-at-war/). Each battle
lives in a repository of its own, `waw-battle-<id>`, made from this one with
GitHub's **Use this template**; World at War opens it from the war's step in a
full-screen overlay. How to make one, and why it is built this way:
[BATTLES.md](BATTLES.md).

What a battle site shows:

- **The ground as it was**: what the troops walked and rode on (ploughland,
  stubble, meadow, gardens, rice paddies, wet ground…), each with its own texture and a line
  on what it meant for horse and foot; the relief as estimated for the battle
  (never today's ground as it is); and the features of the time: woods,
  streams, roads and their ditches, windmills, and towns drawn block by block
  within their walls and gates.
- **The units**, to scale: blocks in their side's colour, frontage across and
  depth along the way they face, with a NATO-style mark for the arm (a cross
  for foot, a slash for horse, a dot for guns) and their size above; ships as
  hulls (a carrier as its flight deck and island, a submarine as a slim hull),
  aircraft as planes. Engaged units are hatched (ships flash along their broadsides), routed ones broken up,
  disabled ones (a ship dead in the water or abandoned, not yet sunk) pale with a broken outline,
  destroyed ones left as an outline, captured ones pale with a cross; one gone from the field (marched off,
  or aboard ship) is no longer drawn. Where a unit went in the last half hour
  trails behind it, with chevrons while it moves.
- **The people**: follow anyone and the map keeps them at its centre and
  lists what happened to them; zoom as you like while following, drag the
  map to let go. Someone in the air is followed wide (about 45 km across),
  everyone else close (about 3 km).
- **Time without steps**: World at War's dial, turning smoothly through the
  battle; drag it, flick it, swipe it, or play the battle. A battle that runs
  past midnight gives the date with the time ("15:25, 3 July"), and the dial
  marks each midnight with the date.

Addresses: `#/t/11:30` opens at a time (`#/t/11:30+1` on the battle's second
day), `#/follow/<person>` follows someone, both together as
`#/t/11:30/follow/<person>`; `?theme=light|dark`, and
`?embed=1` (used by the overlay) hides the header and footer.

## Working on it

```sh
npm install
npm test                     # unit tests, no build
node tools/terrain.mjs       # elevation → terrain/ (once, and when the view changes)
npm run build                # check battle.yaml and write dist/
node tools/serve.mjs         # http://localhost:8080/
node tools/probe.mjs --phone '#/t/10:00' shot.png   # a screenshot in a headless browser
```

| File | What it is |
| --- | --- |
| `battle.yaml` | The battle: its sides, terrain, units, people, moments and sources (below) |
| `terrain/` | The estimated relief's hillshade and contours, made by `tools/terrain.mjs`, committed |
| `site/` | The page; it loads the dial, chevrons and colour tokens from World at War's `shared/v1/` |
| `tools/compile.mjs` | Checks `battle.yaml` and compiles it to `dist/data/battle.json` |
| `tools/terrain.mjs` | The estimated relief (Copernicus GLO-30, smoothed, plus landforms) → `terrain/hillshade.png` and `terrain/terrain.json` |
| `tools/sync.mjs` | Copies the template's code into one battle repository, or `--all` of them (then tests and builds each; with `--commit "<message>"` commits the synced files in each and pushes); `--check` fails when a battle differs from the template, and `--check --staged` (what a battle commit holds) runs before every battle commit (`.githooks/pre-commit`) |
| `tools/probe.mjs` | Drives the built site in a headless browser with real input: screenshots at deep links (`--phone`, `--dark`, `--at lon,lat,km`, or `--on unit[,km]` to frame a unit where it is at each shot's time), or a library for scripted checks with `?debug`'s `window.battleDebug` (camera, frame times), mouse, wheel, keys and touch (`touch`, `pinch`); console warnings count as errors |
| `tools/check-tracks.mjs` | `npm run tracks`: what the build does not check of the tracks (enemies close, blocks over each other, fast moves, events far from their person, the river); BATTLES.md, "Checking the tracks" |
| `tools/deploy-watch.mjs` | After a push: watches the Pages run of that commit and checks the live site is this battle; `--all` watches every battle at once |
| `tools/research/` | What a battle's research scripts share: `assemble.mjs`, `tracks.mjs`, `grid.mjs`, `features.mjs`, `fetch.sh` (BATTLES.md, "Research") |
| `research/` | In a battle repository: what was measured or fetched to draw it (way IDs, the points a period map was fitted on, scripts), so a later check starts from it |
| `.github/workflows/pages.yml` | Tests, builds, checks the tracks (in a battle with `research/check-allow.txt`) and deploys to GitHub Pages on every push to `main`; on a battle's pull request also checks the files copied from the template are unchanged. Its `build` job must pass before a pull request is merged |
| `community/` | Each battle's CONTRIBUTING, code of conduct, security policy, issue forms and pull request template, which `tools/sync.mjs` writes with the battle's name filled in |
| `tools/repo-settings.mjs` | Applies the GitHub settings every battle shares (branch ruleset, squash merges, Actions allowlist, Discussions, security reporting) to one repository, or `--all`; BATTLES.md, "Repository settings" |

## battle.yaml

Words follow World at War's glossary. Times are local clock times,
`"YYYY-MM-DDTHH:MM"`, all between `start` and `end`; places are `[lon, lat]`.
A battle across the 180° meridian writes the longitudes past it on from the
view's side, as continuous values: beside Midway (177° W), 179.5° E is
`-180.5`. A point far outside the view (more than its own size beyond its
edge) is warned of, as a likely slip, except on a `water` ring that surrounds
the whole view: the open sea round an island or a fleet, which must reach as
far as the map can be zoomed out, or the land colour shows at its edges.
The build rejects a key not listed below (`site/lists.js`, `KEYS`), so a
misspelt one, or one where it does nothing, does not go unnoticed.
A year before 1 has a minus sign and no year 0, as in World at War:
`"-490-09-12T06:00"` is 12 September 490 BCE. Dates before 15 October 1582
are Julian, as historians give them, later ones Gregorian.

- `id`, `name`; `war` and `step`: the World at War war id and the step number
  (from 1) the battle opens from; `start`, `end`.
- `view`: `center: [lon, lat]` and `size_km: [width, height]`, the frame the
  battle opens on and the area `tools/terrain.mjs` covers (with a margin).
- `sides`: `id`, `name`, `ink` (one of World at War's inks: `site/lists.js`),
  `polities` (World at War polity ids, optional).
- `terrain`: `relief` (below, "Terrain"); `ground`: a `default` `{ kind,
  text, source }` for most of the field and `areas` that differ, each `{ kind,
  name, polygon, text, source, estimate, why }` (kinds: `site/lists.js`,
  `GROUND_KINDS`; `text` says what the going was like). Woods and marsh are
  named on the map; another area only with a `label` (the text to show), and
  then the moments can name it, by its label or its `aliases`; `features`, each with
  `kind`, `name`, `source`, and by kind a `polygon` (or `polygons`), a `line`
  (or `lines`, with an optional `width_m`), or a point `at` (kinds and their
  shapes: `TERRAIN_KINDS`). A town is drawn from `block`s (one polygon per
  block of houses, with its `settlement`), `street`s, a `square`, a `wall`
  with `gate`s, a `moat`, and a `castle` and `church` (polygon or point).
  At sea, a `depth` line joins places of one depth (named for it, "20
  fathoms") and a `shoal` is a bank or reef, drawn paler than the sea; a
  `cape` is a headland's name at its `label`, an `island` an island's (or
  an atoll's) name at its point, drawn upright like a town's. A `runway` is a
  paved strip, a line `width_m` wide (45 by default).
  `from` and `until` (times) show a feature only for part of the battle (a
  village set on fire). Roads and tracks are shaded with the relief, and where
  they climb 5 % or more (on the ground as estimated, from the elevation grid
  `tools/terrain.mjs` keeps in `terrain/terrain.json`) they get chevrons
  pointing uphill, as on road maps: one to 9 %, two to 13 %, three steeper;
  run `tools/terrain.mjs` again for a battle made before this. Draw a road
  with enough points to follow its bends: a few straight segments read as a
  modern ruler line (roads, tracks, streams, rivers and ditches are drawn
  through their points as smooth curves; `smooth: false` keeps one
  straight). `aliases` lists other names the moments use for a
  feature (`["No. 4"]` for "Redoubt No. 4"; "the castle"): see `moments`;
  `named: false` draws it without its name. A
  `fence` (rail or board) is drawn and labelled only once 1 km is
  over 200 px on screen (`FENCE_SCALE`: about 4.6 km across on a desktop,
  2 km on a phone), so a field's many fences can go in one feature's `lines`.
- `units`: `id`, `side`, `name`, `short` (a label for when zoomed out;
  `named: false` for none at all, as for many marks of one fleet),
  `type` and `echelon` (`site/lists.js`), `strength`, `commander` (a person's
  id), and a `track` of timed points: `{ t, at, facing, frontage_m, depth_m,
  state, strength, note, side }`. `side` on a point turns the unit over to that
  side from then on (a contingent changing sides in the battle): it is drawn
  in that side's ink and checked as that side's. `facing` is degrees clockwise from north; without
  it a unit faces the way it moves. A `state` (`formed`, `moving`, `engaged`,
  `routed`, `disabled`, `destroyed`, `captured`, `gone`) lasts until a later point changes it, but
  `frontage_m` and `depth_m` hold only at their point (one left out is the
  type's default); a unit
  is not drawn from a `gone` point on (it marched off the field or went aboard
  ship). Between points a unit moves in a straight line at an even pace, so
  add points where it turned or stood still. A ship (any type drawn as a
  hull) is drawn as she sails: under way she points along her course, whatever
  `facing` says; she turns through a bend on a circle four of her lengths
  across the middle, takes four minutes to gather or lose way, and lying to
  (slower than 10 m a minute) points as `facing` says, turning to her next
  course at 8° a minute before she goes (`shipTrack` in site/battle-time.js).
  Give a ship that turns about the points she wears or tacks at.
  An aircraft is flown, not ruled from point to point (`airTrack`): it
  steers for its next point, turning no tighter than a 1.5 km circle at its
  speed and flying as fast as it needs to be there on time, so it always
  points the way it goes, passes over its points (within a kilometre or so)
  and swings wide where its track doubles back; slower than 100 m a minute it
  is on deck or on the ground, where its track says, pointing as given.
- `people`: `id`, `name`, `role`, `side`, `commander` (their id on World
  at War, if they have a commander page there), and a `track` of `{ t, at }` or
  `{ t, with: <unit id> }` (riding with a unit, wherever it goes); `events`:
  `{ t, kind, text, at }`, kinds `wounded`, `killed`, `captured`, `command`,
  `arrives`, `leaves`, and `action` (anything else they did); someone riding
  with a unit that goes from the field needs a `leaves` event, or they are
  drawn where it was. Every event with `at`, of any kind (`action` too), is
  marked on the map with a cross in the side's colour from its time on,
  bolder for its first 20 minutes; after `leaves` the person is no longer
  drawn (unless followed).
- `moments`: the story, `{ t, title, body: [paragraphs], facts: [[label,
  value]], view: { center, size_km } }`. The panel tells the latest moment at
  or before the time on the dial; `view` frames the map when the site opens at
  that moment. After that the map moves only when the reader moves it or
  follows someone, or taps a place in the text. Places are found in the text
  by the build: a feature's or ground area's name (and a settlement's, from
  its blocks), the name without a trailing "(…)" and the capitalised name
  inside one ("Redoubt No. 3 (Arabtabia)" is also "Redoubt No. 3" and
  "Arabtabia"), a leading "The" also as "the", and its `aliases`; matching is
  case-sensitive and whole words. Each place found is a link that puts it at
  the map's centre and outlines it, and is named on the map, whatever the
  zoom, while the moment is told. Reword a name that is not the place
  ("Battery No. 3" would be Redoubt No. 3).
- `utc_offset` (optional): the clock the times keep, as `"+01:00"` hours
  ahead of Greenwich. Leave it out when they are local mean time, as for most
  battles before railway time; the sun rises and sets by it.
- `weather` (optional): `text` and `source` for the key; `haze: [{ t, amount
  }]` (0 clear to 1 thick, straight between the times given; it lies in
  uneven grey banks over the ground, under the units); `sun: [{ t, amount }]`
  (how much of the sun got through the cloud, 0 to 1, straight between the
  times given; without it the sky is clear); `wind: { from, kmh }` (degrees it
  blows from; smoke and haze drift with it, and an arrow on the map shows it; leave it out if not known, and
  smoke spreads where it rose and the haze stays still); `fires: [{ name, at, radius_m, from, until, text }]` (`with: <unit id>`
  instead of `at` for a fire aboard a ship or a moving unit) (a glow and a
  plume of smoke). With weather, the light follows the sun, worked out from
  the date and the view's centre: night, twilight, a warm dawn that fades as
  the sun climbs, full day once it stands 15° up, and back through evening and
  dusk. Each takes as long as the sun takes to climb or sink, so it changes
  with the place and the time of year: quickest near the equator and longer
  the farther from it; twilight is longest around midsummer, the climb from
  sunrise to full day longest in winter. The low sun lights the field from
  where it stands, less through haze.
  Gun smoke needs no data: it rises wherever a unit that fires is `engaged`,
  cannon (`artillery`, `ship`) from 1300 and every unit that fires from 1450
  (handguns were too few before then to smoke a battle).
- `notes`: paragraphs; `sources`: `[{ title, url }]`.

`npm run build` stops on errors (a unit on an unknown side, a track out of
time order, a time outside the battle) and warns of points far outside the
view and features without a source.

## Terrain

Today's ground is never drawn as it is: it has railway embankments, spoil
heaps, buildings and new roads in it. `tools/terrain.mjs` estimates the ground
at the time of the battle from `terrain.relief`:

```yaml
relief:
  base_smoothing_m: 350   # keep only the broad lie of the land from today's elevation
  exaggeration: 4         # so that the low rises of a plain read (default 4)
  contour_interval_m: 10  # optional; by default a round interval giving about a dozen levels
  resolution_m: 15        # optional: metres per pixel of the hillshade (default 15; coarser for a wide field)
  margin: 0.25            # optional: how far the relief reaches past the view, as a share of its size on each side; or [across, up and down]
  elevation:              # optional: a better local model where it reaches, GLO-30 elsewhere
    grid: research/downloads/dtm-5m   # <grid>.json { w, s, e, n, nx, ny } and <grid>.bin (float32, north row first)
    source: "BEV ALS terrain model, CC BY 4.0"
  exclude:                # modern works, filled in from the ground round them
    - { name: Railway embankment, polygon: [...], source: ..., why: ... }
  landforms:              # from the sources, in metres above (or below) the smoothed base
    - { kind: hill, name: ..., at: [lon, lat], height_m: 4, radius_m: 300, source: ... }
    - { kind: ridge, line: [...], height_m: 2, width_m: 200, source: ... }
    - { kind: valley, line: [...], depth_m: 1.5, width_m: 120, source: ... }
    - { kind: bank, line: [...], height_m: 1, width_m: 15, source: ... }   # negative: a sunken road
```

The broad lie of the land changes little in centuries, so it is kept; what the
sources tell (a windmill hill, a stream's valley, a causeway) is added; where
they are silent, make a reasoned estimate, mark it `estimate: true` and say
`why`. The method is shown in the site's key.

A surface model reads woods and houses as ground (GLO-30 stands 15–20 m high on a
wooded ridge); where a bare-earth model is open, such as a national lidar
terrain model, extract it to a lon/lat grid in the battle's `research/` and
name it in `elevation`. Its file stays out of git; `terrain/` is committed.

Elevation by default: Copernicus GLO-30 digital surface model, © DLR e.V. 2010–2014 and
© Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the
European Union and ESA; all rights reserved.

## Contributing

Changes to how every battle is drawn, built or checked come here
([CONTRIBUTING.md](CONTRIBUTING.md)); changes to one battle go to its own
repository. Everyone follows the [code of conduct](CODE_OF_CONDUCT.md), and
security problems are reported privately ([SECURITY.md](SECURITY.md)).

## Licence

GPL-3.0 (LICENSE), as World at War, whose code the site shares, with the same
attribution terms (NOTICE.md, synced into every battle): every copy shows
"Based on World at War by Mats Larsson" with a link, and changed versions say
so.
