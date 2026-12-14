# Contributing: {{name}}

This repository is one battle of [World at War](https://matsakelarsson.github.io/world-at-war/),
told minute by minute at https://matsakelarsson.github.io/{{repo}}/.
The main rule is simple: **bring a source.**

## Reporting an error

- **A unit, ship or person in the wrong place or at the wrong time, wrong
  ground, or a wrong fact in the text:** open a
  [correction](https://github.com/matsakelarsson/{{repo}}/issues/new?template=correction.yml).
  Include a link to the moment (the address bar holds the time, as `#/t/10:25`),
  what is wrong, what it should be, and a source a reader can open.
- **Something on the site is broken:** open a
  [bug report](https://github.com/matsakelarsson/{{repo}}/issues/new?template=bug.yml).
- **A question or an idea:** start a
  [discussion](https://github.com/matsakelarsson/{{repo}}/discussions).

## What lives where

| Here, in this repository | |
| --- | --- |
| `battle.yaml` | The battle: sides, terrain, units, people, moments, sources. Where `research/battle.in.yaml` exists, `battle.yaml` is made from it and the scripts beside it: change those, then run `sh tools/research/fetch.sh` once (the downloads stay out of git) and `node tools/research/assemble.mjs` (BATTLES.md, "Research"). |
| `terrain/`, `research/` | The relief, and the notes and scripts the battle is written from |
| `README.md` | This battle's own page |

`site/`, `tools/`, `tests/`, the workflow and the package files are copied
from [waw-battle-template](https://github.com/matsakelarsson/waw-battle-template)
into every battle: change them there, not here. A pull request here that
changes them fails Check. Which step of World at War opens this battle is set
in [World at War](https://github.com/matsakelarsson/world-at-war)'s
`content/battles.yaml`.

## Changing the battle yourself

1. Fork the repository and make a branch for your change.
2. Install Node 22 or newer, then run `npm install`.
3. Make your change. The template's README describes `battle.yaml`, and its
   BATTLES.md (copied here) how a battle is researched and checked. Then:

   ```sh
   npm test
   npm run build
   npm run tracks   # if research/check-allow.txt exists
   npm run serve    # look at it, at desktop and phone width
   ```

4. Open a pull request. Keep it to one unit's movements, one moment or one
   piece of ground, and say which sources you used.

Write in your own words, and cite your sources rather than copy them. Where
sources disagree, say so in the text.

## What happens to a pull request

- The **Pages** workflow's `build` job runs the tests, builds the site, checks
  the tracks, and checks the files copied from the template are unchanged.
  A pull request can only be merged once it passes.
- The maintainer reviews it, sources first. It is merged as a single commit
  and goes live within a few minutes.

## Conduct and security

Everyone follows World at War's [code of conduct](CODE_OF_CONDUCT.md).
Security problems are reported privately ([SECURITY.md](SECURITY.md)).

## Licence

GNU GPL v3.0, as World at War, with the attribution terms in
[NOTICE.md](NOTICE.md). By submitting a contribution you agree that it is
licensed under the same terms.
