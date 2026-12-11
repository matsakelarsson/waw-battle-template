# Battle sites: how and why

World at War tells wars step by step at the scale of a continent. A battle
site tells one battle at the scale of a field, minute by minute. This note is
for whoever makes the next one.

## The plan, as agreed

1. **A template repository**, `waw-battle-template` (this one), from which
   each battle is made with **Use this template**.
2. **Shared code from the main site**: the dial, the colours, the chevrons
   and the colour and font tokens are loaded from
   `https://matsakelarsson.github.io/world-at-war/shared/v1/`, so the battle
   sites look and turn as World at War does without copying its code. World at
   War keeps `v1` working; a change that would break it goes into `v2`.
3. **A registry in the main repository**: one entry per battle in World at
   War's `content/battles.yaml`. A step with a battle gets a "Watch the
   battle" button that opens the site full screen over the story;
   `#/war/<war>/<step>/battle` opens it directly.
4. **Big files out of git**: anything over 50 MB (a finer elevation model, a
   scanned period map) goes in a GitHub Release of the battle's repository and
   is fetched by the build, not committed. A 30 m hillshade of a 10 km field is
   a few hundred KB and is committed.
5. **Names**: `waw-battle-<id>`, where `<id>` is the battle's id in
   `battle.yaml` and in the registry, such as `waw-battle-lutzen-1632`. The site
   is then `https://matsakelarsson.github.io/waw-battle-<id>/`, which is the
   registry's default address.

## Decisions

- One repository per battle keeps each well inside GitHub Pages' limits
  (1 GB a site, 100 MB a file) and lets a battle be worked on without
  touching the main site.
- The first battle is Lützen, 16 November 1632 (`waw-battle-lutzen-1632`).
- The ground is the battle's, not today's: the relief is estimated (today's
  elevation smoothed to its broad lie, modern works left out, landforms from
  the sources added, reasoned estimates where they are silent), the ground
  cover says what troops walked and rode on, and towns are drawn as they were.
- Following someone keeps them at the centre of the map.
- The map is a flat projection round the battle's centre, not World at War's
  globe: at 10 km the difference is under a metre.
- Units are drawn to scale and never smaller than can be seen, in NATO-style
  marks, so that formations read at a glance; people are ringed marks with
  their initials.
- Licence GPL-3.0, as World at War.
- The text is in English; there are no translations.

## Making a battle

1. On GitHub, open `matsakelarsson/waw-battle-template`, choose **Use this
   template**, and name the repository `waw-battle-<id>`, public.
2. Clone it, `npm install`, and replace `battle.yaml` with the battle
   (README.md, "battle.yaml"): first `view`, `sides` and `start`/`end`, then
   research the ground: write `terrain.relief` and `terrain.ground` (README,
   "Terrain") and run `node tools/terrain.mjs`; draw the period features and
   the towns; then units, people and moments. Cite a source for every feature
   and in the notes; where sources disagree, say so in the text.
3. `npm test`, `npm run build`, `node tools/serve.mjs` and look at it at
   desktop and phone width, in light and dark.
4. In the repository's settings, under **Pages**, choose **GitHub Actions**
   as the source; push to `main` and watch the run.
5. In World at War, add the battle to `content/battles.yaml` (its
   CONTENT_GUIDE, "Battles"), build, and push.

## Keeping battles up to date with the template

From a clone of the template: `node tools/sync.mjs --all` copies the site,
tools, tests, hooks and workflow into every `../waw-battle-*` clone, then
tests and builds each; `node tools/sync.mjs ../waw-battle-<id>` does one. It
leaves each battle's `battle.yaml`, `terrain/`, `research/` and `README.md`
alone. Look at each diff, then commit and push each.

Syncing points the battle's git at `.githooks/`, whose pre-commit runs
`node tools/sync.mjs --check --staged`: a battle commit fails unless what
it stages of the synced files matches the template's working tree. It can
then leave out neither a template change not yet synced nor a synced file
not yet added. A template
change that touches the build output (`terrain.json`'s format, say) may also
need `node tools/terrain.mjs` in each battle; the README says when.

## Checking a battle in a browser

`node tools/probe.mjs` serves `dist/`, opens a headless browser, and closes
both whatever happens. Screenshots at deep links:
`node tools/probe.mjs --phone --dark --at 33.59,44.54,1.6 '#/t/10:00' out.png`.
For dragging the dial, following someone, or timing frames, import
`withSite` from it (the file's header has an example); its pages open with
`?debug`, which gives `window.battleDebug.go(lon, lat, km)` and
`battleDebug.frames()`.

## Research

Keep what was measured or fetched to draw a battle in its `research/`
folder: the OpenStreetMap way IDs a road follows, the points a period map was
fitted on and how far off it was, the scripts that did it. Downloads stay
out of git (a script fetches them again); notes and scripts go in. When
`battle.yaml` is made by a script (units laid out in metres, outlines traced
from the elevation), the script and what it reads go in `research/` from the
first commit, and the battle's README says how to run it, so a fix is made
there and not lost the next time the script runs.
