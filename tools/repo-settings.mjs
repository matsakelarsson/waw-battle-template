// Applies the GitHub settings every battle repository shares, and the
// template's own, with the gh CLI (run as the repositories' owner; BATTLES.md
// says how). It can be run again at any time: each setting is set, not added.
//
//   node tools/repo-settings.mjs waw-battle-<id> …   these repositories
//   node tools/repo-settings.mjs --all               the template and every battle cloned next to it
//
// What it sets:
// - main: no force-push or deletion, linear history; changes by pull request
//   with the Pages workflow's build job passing. The admin role bypasses, so
//   the owner still pushes directly.
// - squash merges only, titled by the pull request; branches deleted on merge
// - issues and Discussions on, wiki and projects off; the site as homepage
// - Actions: GitHub's own actions only; the workflow token read-only
// - private vulnerability reporting and Dependabot alerts on; Dependabot
//   security pull requests and CodeQL in the template only (a battle gets
//   the template's code and packages from tools/sync.mjs)
// - the `correction` label the issue form uses; topics
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OWNER = 'matsakelarsson', TEMPLATE_REPO = 'waw-battle-template';
const RULESET = 'Protect main';
const TOPICS = ['history', 'military-history', 'battle', 'interactive-map', 'world-at-war'];
const ADMIN_ROLE = 5, GITHUB_ACTIONS_APP = 15368;

function api(method, path, body) {
  const args = ['api', '-X', method, `repos/${OWNER}/${path}`, ...(body ? ['--input', '-'] : [])];
  const out = execFileSync('gh', args, { input: body ? JSON.stringify(body) : undefined, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return out.trim() ? JSON.parse(out) : null;
}

function apply(repo) {
  const template = repo === TEMPLATE_REPO;
  api('PATCH', repo, {
    homepage: `https://${OWNER}.github.io/${repo}/`,
    has_issues: true, has_discussions: true, has_wiki: false, has_projects: false,
    allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false,
    squash_merge_commit_title: 'PR_TITLE', squash_merge_commit_message: 'PR_BODY',
    delete_branch_on_merge: true, allow_update_branch: true,
  });
  api('PUT', `${repo}/topics`, { names: template ? [...TOPICS, 'template'] : TOPICS });
  api('PUT', `${repo}/actions/permissions`, { enabled: true, allowed_actions: 'selected' });
  api('PUT', `${repo}/actions/permissions/selected-actions`, { github_owned_allowed: true, verified_allowed: false, patterns_allowed: [] });
  api('PUT', `${repo}/actions/permissions/workflow`, { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false });
  api('PUT', `${repo}/private-vulnerability-reporting`);
  api('PUT', `${repo}/vulnerability-alerts`);
  api(template ? 'PUT' : 'DELETE', `${repo}/automated-security-fixes`);
  if (template) api('PATCH', `${repo}/code-scanning/default-setup`, { state: 'configured', query_suite: 'default' });
  try { api('POST', `${repo}/labels`, { name: 'correction', color: 'c5def5', description: 'A wrong place, time or fact' }); }
  catch (e) { if (!String(e.stderr).includes('already_exists')) throw e; }
  const ruleset = {
    name: RULESET, target: 'branch', enforcement: 'active',
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    bypass_actors: [{ actor_id: ADMIN_ROLE, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
    rules: [
      { type: 'deletion' }, { type: 'non_fast_forward' }, { type: 'required_linear_history' },
      { type: 'pull_request', parameters: { required_approving_review_count: 0, dismiss_stale_reviews_on_push: false, require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: true, allowed_merge_methods: ['squash'] } },
      { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, do_not_enforce_on_create: false, required_status_checks: [{ context: 'build', integration_id: GITHUB_ACTIONS_APP }] } },
    ],
  };
  const existing = api('GET', `${repo}/rulesets`).find((r) => r.name === RULESET);
  if (existing) api('PUT', `${repo}/rulesets/${existing.id}`, ruleset);
  else api('POST', `${repo}/rulesets`, ruleset);
  console.log(`${repo}: settings applied`);
}

const args = process.argv.slice(2);
const here = resolve(fileURLToPath(new URL('..', import.meta.url)));
const repos = args[0] === '--all'
  ? [TEMPLATE_REPO, ...readdirSync(dirname(here)).filter((d) => d.startsWith('waw-battle-') && d !== TEMPLATE_REPO)]
  : args.map((a) => basename(a));
if (!repos.length) { console.error('usage: node tools/repo-settings.mjs <waw-battle-<id>> … | --all'); process.exit(2); }
let failed = 0;
for (const repo of repos) {
  try { apply(repo); } catch (e) { failed++; console.error(`${repo}: ${String(e.stderr || e.message).trim().slice(0, 500)}`); }
}
process.exit(failed ? 1 : 0);
