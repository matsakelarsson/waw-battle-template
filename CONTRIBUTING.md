# Contributing to the battle template

This repository is the code every World at War battle site shares: the site,
the build, the checks and the workflow. `tools/sync.mjs` copies it into each
battle repository, `waw-battle-<id>`, so a change here reaches all of them.

## Where a change belongs

- **A battle's units, moments, ground or text:** in that battle's repository,
  which has its own issue forms and contributing guide. The battles are listed
  in World at War's [content/battles.yaml](https://github.com/matsakelarsson/world-at-war/blob/main/content/battles.yaml).
- **How every battle is drawn, built or checked:** here.
- **A new battle:** start a [discussion in World at War](https://github.com/matsakelarsson/world-at-war/discussions)
  first; [BATTLES.md](BATTLES.md), "Making a battle", says how one is made.

## Changing the template

1. Fork the repository and make a branch for your change.
2. Install Node 22 or newer, then run `npm install`.
3. Make the change; `npm test`, `npm run build` and `npm run serve` show it on
   the sample battle, which is made up.
4. A change to how units are drawn or checked can change every battle. Clone
   the battles next to this repository and run `node tools/sync.mjs --all`:
   it copies the change into each and tests and builds them (BATTLES.md,
   "Keeping battles up to date with the template"). Say in the pull request
   which battles you looked at.
5. Open a pull request, one change each.

## What happens to a pull request

- The **Pages** workflow's `build` job runs the tests and builds the sample
  battle. A pull request can only be merged once it passes.
- After it is merged, the maintainer syncs it into every battle.

## Conduct, security and licence

Everyone follows World at War's [code of conduct](CODE_OF_CONDUCT.md).
Security problems are reported privately ([SECURITY.md](SECURITY.md)).
The code is GPL-3.0, as World at War; by submitting a contribution you agree
that it is licensed under the same terms.
