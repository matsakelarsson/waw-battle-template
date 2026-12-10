// Brings a battle repository up to date with the template: copies the
// template's site/, tools/, tests/, workflow and package files over the
// battle's, leaving its battle.yaml, terrain/ and README.md alone.
//
//   node tools/sync.mjs ../waw-battle-lutzen-1632        (run from the template)
//
// Then look at the diff in the battle repository, build, test and commit there.
import { cp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = fileURLToPath(new URL('..', import.meta.url));
const target = process.argv[2] && resolve(process.argv[2]);
if (!target || !existsSync(join(target, 'battle.yaml'))) {
  console.error('usage: node tools/sync.mjs <battle repository with a battle.yaml>');
  process.exit(1);
}
const COPY = ['site', 'tools', 'tests', '.github/workflows/pages.yml', 'package.json', 'package-lock.json', 'BATTLES.md', 'LICENSE', '.gitignore'];
for (const p of COPY) {
  const from = join(TEMPLATE, p), to = join(target, p);
  if (!existsSync(from)) continue;
  // A folder is replaced whole, so files the template dropped go too.
  if ((await readdir(TEMPLATE, { withFileTypes: true })).some((d) => d.name === p && d.isDirectory())) await rm(to, { recursive: true, force: true });
  await cp(from, to, { recursive: true });
  console.log(`synced ${p}`);
}
