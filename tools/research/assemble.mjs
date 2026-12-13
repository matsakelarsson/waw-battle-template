// Writes a battle's battle.yaml from research/battle.in.yaml, filling its
// placeholders: @@EXCLUDES@@, @@AREAS@@ and @@FEATURES@@ from
// research/downloads/geometry.json ({ excludes, areas, features }: lists of
// YAML lines), which research/geometry.mjs writes, and @@UNITS@@ and
// @@PEOPLE@@ from what research/units.mjs prints (JSON { units, people } of
// YAML text; tools/research/tracks.mjs). Run from the battle:
//
//   node tools/research/assemble.mjs && npm run tracks
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.argv[2] ?? '.'), at = (f) => resolve(root, f);
const run = (f) => execFileSync('node', [at(f)], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
run('research/geometry.mjs');
const { areas, features, excludes } = JSON.parse(readFileSync(at('research/downloads/geometry.json'), 'utf8'));
const { units, people } = JSON.parse(run('research/units.mjs'));
let s = readFileSync(at('research/battle.in.yaml'), 'utf8');
for (const [k, v] of [['EXCLUDES', excludes.join('\n')], ['AREAS', areas.join('\n')], ['FEATURES', features.join('\n')], ['UNITS', units], ['PEOPLE', people]]) {
  if (!s.includes(`@@${k}@@`)) throw new Error(`battle.in.yaml has no @@${k}@@`);
  s = s.replace(`@@${k}@@`, () => v);
}
if (/@@[^@]+@@/.test(s)) throw new Error(`an unknown placeholder: ${/@@[^@]+@@/.exec(s)[0]}`);
writeFileSync(at('battle.yaml'), s);
console.log('written', s.split('\n').length, 'lines,', Math.round(s.length / 1024), 'KB');
