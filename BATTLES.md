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
- Licence GPL-3.0, as World at War, with its attribution terms (NOTICE.md).
- The text is in English; there are no translations.

## Making a battle

Every battle, sea battle and siege World at War marks has an id waiting
(its `data/battle-list.json`; CONTENT_GUIDE, "Battles"), and anyone can claim
one with World at War's "Claim a battle" issue form. The owner accepts a
claim with World at War's `node tools/new-battle.mjs <issue>`, which does
steps 1 and 4 below (the repository, Pages, its settings and description),
starts `battle.yaml` with the battle's id, name, war and step, and invites
the claimant with write access. The claimant then does steps 2 and 3 on a
branch and opens pull requests, each built and checked before it is merged;
when the battle is done, the owner does step 5 by taking `status: building`
out of its entry. The [World at War plugin for Claude Code](https://github.com/matsakelarsson/waw-claude-plugin)
walks a claimant through claiming and building. The owner making a battle alone does all five:

1. On GitHub, open `matsakelarsson/waw-battle-template`, choose **Use this
   template**, and name the repository `waw-battle-<id>`, public.
2. Clone it, `npm install`, and replace `battle.yaml` with the battle
   (README.md, "battle.yaml"): first `view`, `sides` and `start`/`end`, then
   research the ground: write `terrain.relief` and `terrain.ground` (README,
   "Terrain") and run `node tools/terrain.mjs`; draw the period features and
   the towns; then units, people and moments. Cite a source for every feature
   and in the notes; where sources disagree, say so in the text.
3. `npm test`, `npm run build`, `npm run tracks` (below, "Checking the
   tracks"), `node tools/serve.mjs` and look at it at desktop and phone
   width, in light and dark.
4. In the repository's settings, under **Pages**, choose **GitHub Actions**
   as the source; push to `main`, then `node tools/deploy-watch.mjs`: it
   watches the run of the commit just pushed (a new repository's first run
   is the template's own commit, and shows the sample battle) and checks the
   live `data/battle.json` is this battle's.
   Then `GH_TOKEN=$(gh auth token --user matsakelarsson) node tools/repo-settings.mjs waw-battle-<id>`
   (below, "Repository settings"), and give the repository a description:
   "The Battle of …, <date>, minute by minute: part of World at War".
5. In World at War, add the battle to `content/battles.yaml` (its
   CONTENT_GUIDE, "Battles"), build, and push.

## Keeping battles up to date with the template

From a clone of the template: `node tools/sync.mjs --all` copies the site,
tools, tests, hooks and workflow into every `../waw-battle-*` clone, then
tests and builds each; `node tools/sync.mjs ../waw-battle-<id>` does one. It
leaves each battle's `battle.yaml`, `terrain/`, `research/` and `README.md`
alone. Look at the diffs (`git -C ../waw-battle-<id> diff --stat`), then
rerun it with `--commit "<message with its trailers>"`: in each battle that
passes it commits only the synced files and pushes. `node tools/deploy-watch.mjs
--all` then watches every battle's Pages run at once, a line each. (In zsh a
hand-written loop's `git add $paths` does not split the list; these two save
writing one.)

Syncing points the battle's git at `.githooks/`, whose pre-commit runs
`node tools/sync.mjs --check --staged`: a battle commit fails unless what
it stages of the synced files matches the template's working tree. It can
then leave out neither a template change not yet synced nor a synced file
not yet added. A template
change that touches the build output (`terrain.json`'s format, say) may also
need `node tools/terrain.mjs` in each battle; the README says when.

## Repository settings

Every battle repository, and the template, has the same settings, which
`tools/repo-settings.mjs` applies (its header lists them; run it with the
owner's token, as in "Making a battle"). In short: `main` takes changes by
pull request with the Pages workflow's `build` job passing, squash-merged;
the admin role bypasses that, so the owner's pushes and `sync.mjs --commit`
still go straight to `main`. Only GitHub's own actions run. Issues and
Discussions are on, the wiki is off.

Each battle takes its own reports: `sync.mjs` writes its CONTRIBUTING,
code of conduct, security policy, issue forms (correction, bug) and pull
request template from `community/`, with the battle's repository and name
filled in, and `--check` checks them like the rest. On a battle's pull
request the workflow checks out the template's `main` and runs its
`sync.mjs --check`, so a change to the shared code made in a battle fails:
it belongs here. Sync the template into the battles before a pull request
to one of them is merged, or it fails on the template's newer files.

Dependabot and CodeQL run in the template only. A battle's workflow and
packages come from the template, so a Dependabot pull request there would
fail the check, and CodeQL would scan the same code sixteen times.

## Checking the tracks

`npm run tracks` (`tools/check-tracks.mjs`) finds what the build does not:
enemy units close with neither engaged, friendly blocks over each other,
moves faster than a trot, events far from their person, units in the river
(from `research/downloads/wet.{json,bin}`, written with
`tools/research/grid.mjs`'s `writeWet`, bridges dry), and units `formed` at
a point yet far off at the next; `--summary` counts them by unit. An event
it cannot place its person at is an error: the times are being read wrong.
A finding the battle means (a surrender, horse swimming a river) goes in
`research/check-allow.txt`, one per line as printed after "allow:", with a
`#` comment saying why. Sides allied on the field go in it as one line,
`allies: <side> <side> …`: they are checked as friends (their blocks must not
stack), not enemies. A unit's size, where its track leaves it out, is the
one the site draws; aircraft are held to no speed, ships and landing craft to
700 m/min (1,150 m/min, 37 knots, in a battle from 1900 on), and troops aboard
a ship or aircraft overhead do not overlap it. Ships and aircraft are checked
as drawn: turning faster than they can, a ship turning about between two
legs under way, and pointing more than 45° off the way they move for longer
than a turn takes (an aircraft 2 minutes; a ship moving 8 m/min or more, 20
minutes; slower is drift). Below 10 m/min the site draws a ship with her
written facing, so one keeping station on something slow (a tow) needs the
facing of what she keeps station on written.
Ships are checked as drawn: a ship forced round on a circle under half her
own, or turning more than 135° between two legs under way, is a finding.
A battle with that file has the check run by the
pre-commit hook and the Pages workflow; give a new battle one once it is
clean.

## Checking a battle in a browser

`node tools/probe.mjs` serves `dist/`, opens a headless browser, and closes
both whatever happens. Screenshots at deep links:
`node tools/probe.mjs --phone --dark --at 33.59,44.54,1.6 '#/t/10:00' out.png '#/t/11:00+1' out2.png`
(several in one browser; `+1` is the day after the battle's first).
`--on akagi,12` instead of `--at` frames a unit 12 km wide where it is at each
shot's time.
For dragging the dial, following someone, or timing frames, import
`withSite` from it (the file's header has an example); its pages open with
`?debug`, which gives `window.battleDebug.go(lon, lat, km)`, `.on(unit, km)` and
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

`tools/research/` (synced like the rest of `tools/`) has what such scripts
share, so that a fix reaches every battle:

- `assemble.mjs`: `battle.yaml` from `research/battle.in.yaml`, filling
  `@@EXCLUDES@@`, `@@AREAS@@` and `@@FEATURES@@` from the
  `research/downloads/geometry.json` that `research/geometry.mjs` writes,
  and `@@UNITS@@` and `@@PEOPLE@@` from what `research/units.mjs` prints.
- `tracks.mjs`: what `units.mjs` builds units and people with (places in
  metres from an origin; times "HH:MM", "pHH:MM" the day before, "nHH:MM"
  the day after, "n2HH:MM" the day after that, and so on) and the printer that writes their YAML.
- `grid.mjs`: a raster over the frame, the way back to polygons, and
  `writeWet` for the river the checks read.
- `features.mjs`: `item()`, one YAML line for an area or feature, which
  gives a labelled ground area with `aliases` its `label`.
- `fetch.sh`: runs each `research/fetch.d/*.sh` in turn.

A battle keeps its own `geometry.mjs`, `units.mjs`, `battle.in.yaml`, notes
and fetch blocks. One that places things on a unit while still building the
units (Midway's `research/lib.mjs`, `here()` and `shipAt()`) has its own
helper beside `tracks.mjs`'s `where()`, which only knows units already given
to the printer: both must place on the track as the site draws it
(`shipTrack`, `airTrack`). Changing how units are drawn, `grep -rn
"shipTrack\|airTrack" ../waw-battle-*/research` finds them.

Write each moment from the notes, with them open, not from memory: after the
moment's `t:` a comment names the notes it is written from
(`- t: 1700-11-30T14:45   # chronology B10-B12`), and every number, name
and quotation in it is in those notes. A moment without one stands out.

## Gotchas

What went wrong in earlier battles, and what to do instead.

**Tracks**
- A unit moves straight from one point to the next, so a unit given only
  its morning and noon places creeps all morning: put a hold point where it
  stays until it moves.
- Frontage and depth blend between points: a column turning into a line
  swells into a diamond. Put the deploy point a few minutes before the line.
- A point without `facing` turns the unit to its next point, so a unit
  standing for hours lies along its later retreat: carry its facing across
  still stretches. A ship stopped without one swings to north: give a ship
  lying to her facing.
- A rider `with:` a unit that goes `gone` needs a `leaves` event.
- Check leg speeds against what the sources say ("scarcely a knot and a
  half"), not only against the check's limits.
- Lay a wing out as one formation (an anchor, offsets along and forward) and
  stagger the columns' departures, so they do not cross.
- With a winding river, check every leg for a crossing, not only the points;
  a ford's point sits on the river line.

**Ground**
- A data layer can hold one feature in many pieces (the 1829 Danube was ten):
  take them all, not the first `.find`.
- The sign of an outward normal, the side of a line: check by drawing.
- A box drawn as ground shows as a rectangle: give it an irregular outline.
- A bridge is river in `wet.bin` unless a stroke along it is cleared.
- `research/geometry.mjs` must not parse `battle.in.yaml` as YAML: it holds
  `@@placeholders@@`.
- The sea's straight edges at the terrain frame's edge are the frame, not a
  bug.

**Checking in a browser**
- `probe.mjs` serves `dist/`: rebuild before every screenshot, or it shows
  the build before your change.
- A suspiciously clean check is a sign of a bug in the check (a day count
  broke across 30 November → 1 December and found nothing at all).
- Screenshots with smoke differ between browser sessions: measure the noise
  with a second session before reading a diff.
- In a scripted check: `key()` needs keyCode 27 for Escape in a dialog, and
  a button scrolled into view before it is clicked.
- Headless drawing is software raster: judge a speed-up by JavaScript self
  time in a profile, not by `getImageData`.
- A canvas drawing that sets thin-line joins (bevel, butt) restores round
  ones, or other battles' label halos change.

**Research**
- Before moving a place that looks wrong, read the note it came from (the
  king's litter at Poltava was where its source put it).
