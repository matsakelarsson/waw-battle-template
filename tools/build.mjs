// Checks battle.yaml and writes the site into dist/:
//   dist/index.html, *.js, style.css     (copied from site/)
//   dist/data/battle.json                (the battle, compiled: tools/compile.mjs)
//   dist/terrain/hillshade.png           (from terrain/, made by tools/terrain.mjs)
// node tools/build.mjs [--check]: with --check it only checks.
// Exit code 1 on errors; warnings are printed but do not fail.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { compileBattle } from './compile.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist');
const check = process.argv.includes('--check');

const source = YAML.parse(await readFile(join(ROOT, 'battle.yaml'), 'utf8'));
const terrainFile = join(ROOT, 'terrain/terrain.json');
const terrain = existsSync(terrainFile) ? JSON.parse(await readFile(terrainFile, 'utf8')) : null;
const { battle, errors, warnings } = compileBattle(source, { terrain });
for (const w of warnings) console.warn(`WARNING: ${w}`);
for (const e of errors) console.error(`ERROR: ${e}`);
if (errors.length) { console.error(`${errors.length} error(s)`); process.exit(1); }
if (!check) {
  await rm(OUT, { recursive: true, force: true });
  await cp(join(ROOT, 'site'), OUT, { recursive: true });
  await mkdir(join(OUT, 'data'), { recursive: true });
  await writeFile(join(OUT, 'data/battle.json'), JSON.stringify(battle));
  if (battle.terrain.hillshade) {
    await mkdir(join(OUT, 'terrain'), { recursive: true });
    await cp(join(ROOT, 'terrain/hillshade.png'), join(OUT, 'terrain/hillshade.png'));
  }
  console.log(`dist/: ${battle.name}, ${battle.units.length} units, ${battle.people.length} people, ${battle.moments.length} moments`);
}
