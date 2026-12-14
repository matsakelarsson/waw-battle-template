# Community files for each battle

`tools/sync.mjs` writes these files into every battle repository, at the same
paths without `community/`, with `{{repo}}` replaced by the repository's name
(`waw-battle-<id>`) and `{{name}}` by the battle's `name` in `battle.yaml`.
Its `--check` compares a battle's copies with these, rendered the same way.
The template's own CONTRIBUTING, issue forms and pull request template are
the ones at the top of this repository, written for changes to the code.
