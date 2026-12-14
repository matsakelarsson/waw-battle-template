// After a push: waits for the Pages run of the commit just pushed (not an
// earlier one, such as a new repository's first run of the template's
// commit), watches it, then fetches the live data/battle.json and checks it
// is this battle's, as built from this commit. Uses the gh CLI as logged in
// (set GH_TOKEN for another account).
//
//   git push && node tools/deploy-watch.mjs
//   node tools/deploy-watch.mjs --all   every battle next to this one at once, a line each
//                                       (each given 10 minutes); exit 1 if any is not live
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

if (process.argv[2] === '--all') {
  const self = fileURLToPath(import.meta.url), root = resolve(dirname(self), '..'), parent = dirname(root);
  const battles = readdirSync(parent).filter((d) => d.startsWith('waw-battle-') && d !== 'waw-battle-template' && existsSync(join(parent, d, 'battle.yaml')));
  const one = (d) => new Promise((done) => {
    const child = spawn(process.execPath, [self], { cwd: join(parent, d), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (b) => { out += b; }); child.stderr.on('data', (b) => { out += b; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); out += 'no result after 10 minutes'; }, 600_000);
    child.on('close', (code) => { clearTimeout(timer); done({ d, ok: code === 0, last: out.trim().split('\n').at(-1) }); });
  });
  const results = await Promise.all(battles.map(one));
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.d}: ${r.last}`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}

const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = sh('git', ['rev-parse', 'HEAD']);
const repo = sh('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']);
const want = parse(readFileSync('battle.yaml', 'utf8'));

let id = null;
for (let i = 0; i < 60 && !id; i++) {
  id = sh('gh', ['run', 'list', '-R', repo, '--commit', sha, '--workflow', 'pages.yml', '-L', '1', '--json', 'databaseId', '-q', '.[0].databaseId']) || null;
  if (!id) await sleep(3000);
}
if (!id) { console.error(`no Pages run for ${sha.slice(0, 7)} on ${repo} after 3 minutes`); process.exit(1); }
console.log(`watching run ${id} (${sha.slice(0, 7)})`);
const watch = spawnSync('gh', ['run', 'watch', id, '-R', repo, '--exit-status'], { stdio: ['ignore', 'ignore', 'inherit'] });
if (watch.status !== 0) { console.error(`run ${id} failed: gh run view ${id} -R ${repo} --log-failed`); process.exit(1); }

const site = sh('gh', ['api', `repos/${repo}/pages`, '-q', '.html_url']).replace(/\/?$/, '/');
for (let i = 0; i < 20; i++) {
  const r = await fetch(`${site}data/battle.json?v=${sha}`, { cache: 'no-store' });
  const b = r.ok ? await r.json() : null;
  if (b && b.id === want.id && b.name === want.name && (b.moments?.length ?? 0) === (want.moments?.length ?? 0)) {
    console.log(`live: ${site} is ${b.id}, ${b.moments.length} moments`);
    process.exit(0);
  }
  await sleep(3000);
}
console.error(`${site}data/battle.json is not yet ${want.id} as built from ${sha.slice(0, 7)}`);
process.exit(1);
