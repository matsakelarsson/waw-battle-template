// Brings battle repositories up to date with the template: copies the
// template's site/, tools/, tests/, git hooks, workflow and package files over
// the battle's, and writes its community files (CONTRIBUTING, issue forms…)
// from community/, with {{repo}} and {{name}} filled in from its battle.yaml;
// leaves its battle.yaml, terrain/, research/ and README.md alone. Battle
// repositories are clones next to the template (../waw-battle-<id>).
//
//   node tools/sync.mjs ../waw-battle-lutzen-1632   copy into one battle (run from the template)
//   node tools/sync.mjs --all                       copy into every battle next to the template,
//                                                   then test and build each
//   node tools/sync.mjs --all --commit "<message>"  and in each that passed, commit the template's
//                                                   files (only those) with the message as given
//                                                   (trailers included), and push
//   node tools/sync.mjs --check [--staged] [battle]  exit 1 if the battle (default: this repository)
//                                                   differs from the template's working tree;
//                                                   --staged: what is staged in the battle
//
// Copying also points the battle's git at the template's hooks (.githooks/),
// whose pre-commit runs --check --staged: a battle commit then cannot leave
// out a template change, synced or not yet.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = resolve(fileURLToPath(new URL('..', import.meta.url)));
// This script runs from the template, or from a battle's copy of it.
const TEMPLATE = process.env.WAW_TEMPLATE ? resolve(process.env.WAW_TEMPLATE)
  : basename(HERE) === 'waw-battle-template' ? HERE : resolve(HERE, '../waw-battle-template');
const COPY = ['site', 'tools', 'tests', '.githooks', '.github/workflows/pages.yml', 'package.json', 'package-lock.json', 'BATTLES.md', 'LICENSE', 'NOTICE.md', '.gitignore'];
const isBattle = (dir) => existsSync(join(dir, 'battle.yaml')) && resolve(dir) !== TEMPLATE;
// community/<path> is written to <path> in each battle (community/README.md says how).
const COMMUNITY = 'community', FORMS = '.github/ISSUE_TEMPLATE';
const communityFiles = () => files(TEMPLATE, COMMUNITY).filter((f) => f !== join(COMMUNITY, 'README.md'))
  .map((f) => ({ from: f, to: relative(COMMUNITY, f) }));
/** A community file as the battle should have it: {{repo}} its repository (from its id), {{name}} its name. */
function rendered(target, from) {
  const yaml = readFileSync(join(target, 'battle.yaml'), 'utf8');
  const field = (k) => new RegExp(`^${k}:\\s*["']?(.*?)["']?\\s*$`, 'm').exec(yaml)?.[1];
  const id = field('id'), name = field('name');
  if (!id || !name) throw new Error(`${join(target, 'battle.yaml')}: no id or name for the community files`);
  return Buffer.from(readFileSync(join(TEMPLATE, from), 'utf8').replaceAll('{{repo}}', `waw-battle-${id}`).replaceAll('{{name}}', name));
}

/** Every file under a path (or the path itself), relative to root. */
function files(root, p) {
  const full = join(root, p);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return [p];
  return readdirSync(full, { withFileTypes: true }).flatMap((d) => files(root, join(p, d.name)));
}

/** The files git has staged under a path, relative to root. */
function staged(root, p) {
  return execFileSync('git', ['-C', root, 'ls-files', '--cached', '--', p], { encoding: 'utf8' }).split('\n').filter(Boolean);
}

/** The files where a battle (its working tree, or what it has staged) differs from the template, each with how. */
function differences(target, fromIndex) {
  const out = [];
  const read = fromIndex ? (f) => execFileSync('git', ['-C', target, 'show', `:${f}`], { maxBuffer: 1 << 28 }) : (f) => readFileSync(join(target, f));
  for (const p of COPY) {
    const ours = new Set(files(TEMPLATE, p)), theirs = new Set(fromIndex ? staged(target, p) : files(target, p));
    for (const f of ours) {
      if (!theirs.has(f)) out.push(`missing   ${f}`);
      else if (!readFileSync(join(TEMPLATE, f)).equals(read(f))) out.push(`differs   ${f}`);
    }
    for (const f of theirs) if (!ours.has(f)) out.push(`extra     ${f}`);
  }
  const has = fromIndex ? (f) => staged(target, f).length > 0 : (f) => existsSync(join(target, f));
  const community = communityFiles();
  for (const { from, to } of community) {
    if (!has(to)) out.push(`missing   ${to}`);
    else if (!rendered(target, from).equals(read(to))) out.push(`differs   ${to}`);
  }
  const forms = new Set(community.map((c) => c.to));
  for (const f of fromIndex ? staged(target, FORMS) : files(target, FORMS)) if (!forms.has(f)) out.push(`extra     ${f}`);
  return out;
}

async function sync(target) {
  for (const p of COPY) {
    const from = join(TEMPLATE, p), to = join(target, p);
    if (!existsSync(from)) continue;
    // A folder is replaced whole, so files the template dropped go too.
    if ((await readdir(TEMPLATE, { withFileTypes: true })).some((d) => d.name === p && d.isDirectory())) await rm(to, { recursive: true, force: true });
    await cp(from, to, { recursive: true });
  }
  await rm(join(target, FORMS), { recursive: true, force: true });
  for (const { from, to } of communityFiles()) {
    await mkdir(dirname(join(target, to)), { recursive: true });
    await writeFile(join(target, to), rendered(target, from));
  }
  if (existsSync(join(target, '.git'))) execFileSync('git', ['-C', target, 'config', 'core.hooksPath', '.githooks']);
  console.log(`synced ${basename(target)}`);
}

const args = process.argv.slice(2);
if (args[0] === '--check') {
  const fromIndex = args[1] === '--staged';
  const target = resolve(args[fromIndex ? 2 : 1] || HERE);
  if (target === TEMPLATE) process.exit(0);
  if (!existsSync(TEMPLATE)) { console.log(`sync check skipped: no template at ${TEMPLATE} (set WAW_TEMPLATE)`); process.exit(0); }
  const diff = differences(target, fromIndex);
  if (diff.length) {
    console.error(`${basename(target)}${fromIndex ? ' as staged' : ''} is out of step with the template (${TEMPLATE}):\n  ${diff.join('\n  ')}`);
    if (process.env.CI) console.error('These files are copied from waw-battle-template into every battle: make the change there (https://github.com/matsakelarsson/waw-battle-template), and leave them as they are here.');
    else console.error(`Run \`node tools/sync.mjs ${relative(TEMPLATE, target)}\` in the template, then build, test and \`git add\` the files; or, if the template change is not ready for this battle, commit with --no-verify.`);
    process.exit(1);
  }
} else if (args[0] === '--all') {
  const ci = args.indexOf('--commit'), message = ci >= 0 ? args[ci + 1] : null;
  if (ci >= 0 && !message?.trim()) { console.error('usage: node tools/sync.mjs --all [--commit "<message>"]'); process.exit(2); }
  const parent = dirname(TEMPLATE);
  const battles = readdirSync(parent).filter((d) => d.startsWith('waw-battle-')).map((d) => join(parent, d)).filter(isBattle);
  let failed = 0;
  for (const target of battles) {
    await sync(target);
    let ok = true;
    for (const cmd of [['npm', 'test'], ['npm', 'run', 'build']]) {
      try { execFileSync(cmd[0], cmd.slice(1), { cwd: target, stdio: 'pipe' }); }
      catch (e) { ok = false; failed++; console.error(`  ${cmd.join(' ')} failed in ${basename(target)}:\n${String(e.stdout).slice(-2000)}${String(e.stderr).slice(-2000)}`); }
    }
    if (!message || !ok) continue;
    // Only the template's files: whatever else the battle has in hand stays out of the commit.
    const git = (...a) => execFileSync('git', ['-C', target, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const paths = [...COPY, FORMS, ...communityFiles().map((c) => c.to)];
    git('add', '-A', '--', ...new Set(paths.filter((p) => existsSync(join(target, p)) || staged(target, p).length)));
    if (!git('diff', '--cached', '--name-only')) { console.log(`  ${basename(target)}: nothing to commit`); continue; }
    try {
      git('commit', '-q', '-m', message);
      git('push', '-q');
      const left = git('status', '--short').split('\n').filter(Boolean).length;
      console.log(`  ${basename(target)}: ${git('rev-parse', '--short', 'HEAD')} pushed${left ? `; ${left} other change(s) left uncommitted` : ''}`);
    } catch (e) { failed++; console.error(`  commit or push failed in ${basename(target)}:\n${String(e.stderr ?? e).slice(-2000)}`); }
  }
  console.log(`${battles.length} battles synced${failed ? `, ${failed} failures` : message ? ', tested, built, committed and pushed; watch them with node tools/deploy-watch.mjs --all' : ', tested and built'}${message ? '' : '; look at each diff, then commit and push each (or rerun with --commit)'}`);
  process.exit(failed ? 1 : 0);
} else if (args[0] && isBattle(resolve(args[0]))) {
  await sync(resolve(args[0]));
} else {
  console.error('usage: node tools/sync.mjs <battle repository> | --all | --check [--staged] [battle repository]');
  process.exit(2);
}
