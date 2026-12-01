// Release automation for the local macOS build. The manual checklist in
// AGENTS.md is easy to half-run (0.3.21 shipped a Release without its dmg and
// 0.3.22/0.3.23 shipped no Release at all), so the steps that can be checked
// mechanically live here:
//
//   node scripts/release.mjs prepare 0.3.24   bump + ff-merge + doc checks
//   node scripts/release.mjs gate             full gate + desktop artifacts
//   node scripts/release.mjs publish          annotated tag + GitHub Release
//   node scripts/release.mjs status           read-only release-gap audit
//
// `publish` is the only step that talks to GitHub. It looks up the
// `chore(release): X.Y.Z` commit on origin/main, tags that commit (never the
// merge commit), creates the Release with the dmg/zip/SHA256SUMS assets and
// verifies the uploaded asset list, which is exactly what the in-app update
// check reads through releases/latest.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const appName = 'PR Helper Git';
const releaseDir = path.join(root, 'build', 'release');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;

const log = (msg) => console.log(`[release] ${msg}`);
const fail = (msg) => {
  console.error(`[release] ${msg}`);
  process.exit(1);
};

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: root,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    ...options,
  });
}

function git(args, options) {
  return run('git', args, options);
}

function gh(args, options) {
  try {
    return run('gh', args, options);
  } catch (error) {
    const stderr = options?.capture ? String(error.stderr || '').trim() : '';
    fail(`gh ${args.join(' ')} failed${stderr ? `: ${stderr}` : ''}`);
  }
}

function artifactPath(kind) {
  return path.join(releaseDir, `${appName}-${version}-macos.${kind}`);
}

async function sha256(file) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    fs.createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', resolve);
  });
  return hash.digest('hex');
}

function requireCleanTree() {
  const status = git(['status', '--porcelain'], { capture: true }).trim();
  if (status) fail(`working tree is not clean:\n${status}`);
}

function requireSemver(value, label) {
  if (!/^\d+\.\d+\.\d+$/.test(value)) fail(`${label} must be X.Y.Z, got ${value}`);
}

function changelogSection(target) {
  const text = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const start = text.indexOf(`## [${target}]`);
  if (start === -1) return null;
  const next = text.indexOf('\n## [', start + 1);
  return text.slice(start, next === -1 ? undefined : next).trimEnd();
}

function releaseCommitOnMain(target) {
  const sha = git(['log', 'origin/main', '--grep', `chore(release): ${target}`, '-1', '--format=%H'], { capture: true }).trim();
  return sha || null;
}

async function verifyArtifacts(target) {
  const dmg = artifactPath('dmg');
  const zip = artifactPath('zip');
  const sums = path.join(releaseDir, 'SHA256SUMS');
  for (const file of [dmg, zip, sums]) {
    if (!fs.existsSync(file)) fail(`missing artifact ${path.relative(root, file)} (run: node scripts/release.mjs gate)`);
  }
  const lines = fs.readFileSync(sums, 'utf8').trim().split('\n');
  const expected = new Map(lines.map((line) => {
    const match = line.match(/^([a-f0-9]{64})  (.+)$/);
    if (!match) fail(`malformed SHA256SUMS line: ${line}`);
    return [match[2], match[1]];
  }));
  for (const [name, hash] of [[path.basename(dmg), 'dmg'], [path.basename(zip), 'zip']]) {
    if (!expected.has(name)) fail(`SHA256SUMS does not cover ${name}`);
    const actual = await sha256(path.join(releaseDir, name));
    if (actual !== expected.get(name)) fail(`${name} checksum mismatch; rebuild before publishing`);
  }
  log(`artifacts verified for ${appName} ${target}`);
  return { dmg, zip, sums };
}

async function prepare(target) {
  requireSemver(target, 'version');
  requireCleanTree();
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'], { capture: true }).trim();
    if (branch !== 'dev') fail(`prepare must run on dev, currently on ${branch}`);
  log('fast-forwarding dev from origin/main');
  git(['fetch', 'origin', 'main']);
  git(['merge', '--ff-only', 'origin/main']);
  // Validate the prose before touching package.json so a missing section fails
  // without leaving a half-bumped version in the working tree.
  const changelog = changelogSection(target);
  if (!changelog) fail(`CHANGELOG.md has no "## [${target}]" section`);
  if (!/^## \[\d+\.\d+\.\d+\] - \d{4}-\d{2}-\d{2}$/m.test(changelog.split('\n')[0])) {
    fail(`CHANGELOG heading must be "## [${target}] - YYYY-MM-DD"`);
  }
  const handoff = fs.readFileSync(path.join(root, 'handoff.md'), 'utf8');
  if (!handoff.includes(`## Release ${target}`)) fail(`handoff.md has no "## Release ${target}" section`);
  run('npm', ['version', target, '--no-git-tag-version']);
  log(`prepared ${target}; edit the changelog/handoff if needed, then run: node scripts/release.mjs gate`);
}

async function gate() {
  log(`full gate for ${version}`);
  for (const script of ['lint', 'typecheck:server', 'test', 'build', 'e2e', 'desktop:native-test']) {
    log(`npm run ${script}`);
    run('npm', ['run', script]);
  }
  log('BUNDLE_NODE=1 npm run desktop:dist');
  run('npm', ['run', 'desktop:dist'], { env: { ...process.env, BUNDLE_NODE: '1' } });
  log('BUNDLE_NODE=1 npm run desktop:smoke');
  run('npm', ['run', 'desktop:smoke'], { env: { ...process.env, BUNDLE_NODE: '1' } });
  await verifyArtifacts(version);
  log('gate passed; commit the release and open the dev -> main PR');
}

async function publish(options) {
  requireSemver(version, 'package.json version');
  const target = version;
  if (!/^(main|dev)$/.test(git(['rev-parse', '--abbrev-ref', 'HEAD'], { capture: true }).trim())) {
    fail('publish syncs origin/main; run it from main or dev');
  }
  git(['fetch', 'origin', 'main', '--tags']);
  const commit = options.commit || releaseCommitOnMain(target);
  if (!commit) fail(`origin/main has no "chore(release): ${target}" commit; merge the release PR first`);
  const resolved = git(['rev-parse', '--verify', `${commit}^{commit}`], { capture: true }).trim();
  try {
    git(['merge-base', '--is-ancestor', resolved, 'origin/main'], { stdio: 'ignore' });
  } catch {
    fail(`${resolved} is not on origin/main`);
  }
  const tag = `v${target}`;
  const existingLocal = git(['tag', '--list', tag], { capture: true }).trim();
  if (existingLocal) fail(`local tag ${tag} already exists`);
  const remoteTag = git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], { capture: true }).trim();
  if (remoteTag) fail(`remote tag ${tag} already exists`);
  const changelog = changelogSection(target);
  if (!changelog) fail(`CHANGELOG.md has no "## [${target}]" section`);
  const summary = options.summary || `pr-helper-git ${target}`;
  const { dmg, zip, sums } = await verifyArtifacts(target);
  if (options['dry-run']) {
    log(`would tag ${tag} on ${resolved}`);
    log(`would create release ${tag} and upload ${path.basename(dmg)}, ${path.basename(zip)}, SHA256SUMS`);
    return;
  }
  log(`tagging ${tag} on release commit ${resolved}`);
  git(['tag', '-a', tag, resolved, '-m', summary]);
  git(['push', 'origin', `refs/tags/${tag}`]);
  const notesFile = path.join(releaseDir, `release-notes-${target}.md`);
  fs.writeFileSync(notesFile, `${changelog}\n`, 'utf8');
  log(`creating GitHub Release ${tag}`);
  try {
    gh(['release', 'create', tag, '--verify-tag', '--title', `${appName} ${target}`, '--notes-file', notesFile]);
    gh(['release', 'upload', tag, dmg, zip, sums, '--clobber']);
  } catch (error) {
    fs.rmSync(notesFile, { force: true });
    throw error;
  }
  fs.rmSync(notesFile, { force: true });
  const json = gh(['release', 'view', tag, '--json', 'tagName,assets,url'], { capture: true });
  const release = JSON.parse(json);
  const names = (release.assets || []).map((asset) => asset.name);
  const required = [
    ['dmg', names.some((name) => name.endsWith('-macos.dmg'))],
    ['zip', names.some((name) => name.endsWith('-macos.zip'))],
    ['SHA256SUMS', names.includes('SHA256SUMS')],
  ].filter(([, present]) => !present).map(([label]) => label);
  if (required.length) fail(`release ${tag} is missing assets: ${required.join(', ')}`);
  log(`published ${release.url} (${names.join(', ')})`);
}

async function status() {
  const localTags = git(['tag', '--list', 'v*', '--sort=-v:refname'], { capture: true }).trim().split('\n').filter(Boolean);
  const remoteTags = git(['ls-remote', '--tags', 'origin'], { capture: true }).trim().split('\n').filter(Boolean);
  let latest = null;
  try {
    latest = JSON.parse(gh(['release', 'view', '--json', 'tagName,assets,url'], { capture: true }));
  } catch {
    log('no GitHub Release found');
  }
  log(`package version: ${version}`);
  log(`local tags: ${localTags.join(', ') || '(none)'}`);
  log(`origin tags: ${remoteTags.map((line) => line.split('refs/tags/')[1]).filter(Boolean).join(', ') || '(none)'}`);
  if (latest) {
    const names = (latest.assets || []).map((asset) => asset.name);
    log(`latest release: ${latest.tagName} ${latest.url}`);
    log(`assets: ${names.join(', ') || '(none)'}`);
    const hasDmg = names.some((name) => name.endsWith('-macos.dmg'));
    const hasZip = names.some((name) => name.endsWith('-macos.zip'));
    const hasSums = names.includes('SHA256SUMS');
    if (!hasDmg || !hasZip || !hasSums) log('WARNING: latest release is missing a required asset');
    if (latest.tagName !== `v${version}` && localTags.includes(`v${version}`)) {
      log(`WARNING: package version v${version} is not the latest release; publish it to keep the update check current`);
    }
  } else {
    log('WARNING: GitHub has no Release; desktop update checks will fail');
  }
}

const commands = { prepare, gate, publish, status };
const command = process.argv[2];
if (!command || !commands[command]) {
  fail(`usage: node scripts/release.mjs <prepare X.Y.Z|gate|publish|status> [--commit SHA] [--summary TEXT] [--dry-run]`);
}
const options = process.argv.slice(3).reduce((acc, arg, index, list) => {
  if (arg.startsWith('--')) {
    const key = arg.slice(2);
    acc[key] = list[index + 1] && !list[index + 1].startsWith('--') ? list[index + 1] : true;
  }
  return acc;
}, {});
try {
  await commands[command](command === 'prepare' ? process.argv[3] : options);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
