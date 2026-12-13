// After a push: waits for the Pages run of the commit just pushed (not an
// earlier one, such as a new repository's first run of the template's
// commit), watches it, then fetches the live data/battle.json and checks it
// is this battle's, as built from this commit. Uses the gh CLI as logged in
// (set GH_TOKEN for another account).
//
//   git push && node tools/deploy-watch.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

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
