'use strict';

/**
 * End-to-end check for the "fix the flaw" challenges.
 *
 * For every challenge in challengeCatalog with a `patch` field, this copies
 * the starter files from challenges/<id>/ into a temporary workspace and runs
 * the challenge's own test command, exactly as the terminal's checker does:
 *
 *   1. the untouched starter must fail at least one "security" test;
 *   2. with the reference fix from scripts/patch-challenge-fixes/<id>/ copied
 *      over it, every test must pass.
 *
 * A reference fix may end in .fixed (UserSearch.java.fixed), which is dropped
 * when it is copied. Java fixes need it: see docs/CODEQL.md.
 *
 * This proves each starter really is vulnerable, each challenge is solvable,
 * and the tests tell the two apart. It needs java/javac 17+, go and node on
 * PATH and no network.
 *
 * Usage:
 *   node scripts/patch-challenge-tests.js
 *   node scripts/patch-challenge-tests.js --only patch-stored-xss
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const repoRoot = path.join(__dirname, '..');
const timeoutMs = 180_000;
// A failing test whose name mentions security, in the formats our three
// runners print: Java "FAIL  security: ...", Go "--- FAIL: TestSecurity...",
// node --test spec "✖ security: ..." (or TAP "not ok 5 - security: ...").
const SECURITY_FAILURE = /(?:\bFAIL\b|✖|\bnot ok\b)[^\n]*security/i;

function loadCatalog() {
  const statePath = path.join(repoRoot, 'Javascript', 'terminal', 'state.js');
  const source = `${fs.readFileSync(statePath, 'utf8')}
globalThis.__cyberMindsCatalog = { challengeCatalog, challengeOrder };`;
  const context = {
    URL,
    URLSearchParams,
    window: { location: { hostname: 'localhost', origin: 'http://localhost', search: '' } },
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: statePath });
  return context.__cyberMindsCatalog;
}

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}

/** The challenge file a reference fix replaces. */
function fixTarget(name) {
  return name.replace(/\.fixed$/, '');
}

function runTests(workspace, patch) {
  const result = spawnSync('bash', ['-c', `cd ${patch.dir} && ${patch.testCommand}`], {
    cwd: workspace,
    encoding: 'utf8',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    env: { ...process.env, GOFLAGS: '-buildvcs=false', NO_COLOR: '1' },
  });
  if (result.error) throw new Error(`${patch.dir}: could not run tests: ${result.error.message}`);
  return { status: result.status, output: `${result.stdout || ''}${result.stderr || ''}` };
}

function indent(text) {
  return text.trim().split('\n').map((line) => `    ${line}`).join('\n');
}

function checkChallenge(id, challenge) {
  const { patch } = challenge;
  const starterDir = path.join(repoRoot, 'challenges', id);
  const fixDir = path.join(repoRoot, 'scripts', 'patch-challenge-fixes', id);

  // The terminal fetches exactly patch.files, so the folder must match it.
  const onDisk = listFiles(starterDir);
  const declared = [...patch.files].sort();
  if (JSON.stringify(onDisk) !== JSON.stringify(declared)) {
    throw new Error(`${id}: challenges/${id}/ holds [${onDisk}] but the catalog lists [${declared}]`);
  }
  if (!patch.files.includes(patch.focusFile)) {
    throw new Error(`${id}: focusFile ${patch.focusFile} is not one of its files`);
  }
  const fixes = fs.existsSync(fixDir) ? listFiles(fixDir) : [];
  if (!fixes.length) throw new Error(`${id}: no reference fix in scripts/patch-challenge-fixes/${id}/`);
  const strays = fixes.filter((name) => !patch.files.includes(fixTarget(name)));
  if (strays.length) throw new Error(`${id}: reference fix has files the challenge does not: ${strays}`);

  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), `${id}-`));
  try {
    const target = path.join(workspace, patch.dir);
    fs.mkdirSync(target);
    patch.files.forEach((name) => {
      fs.copyFileSync(path.join(starterDir, name), path.join(target, name));
    });

    const starter = runTests(workspace, patch);
    if (starter.status === 0) {
      throw new Error(`${id}: the starter passed its tests; it must fail a security test\n${indent(starter.output)}`);
    }
    if (!SECURITY_FAILURE.test(starter.output)) {
      throw new Error(`${id}: the starter failed, but no security test failed (does it compile?)\n${indent(starter.output)}`);
    }
    console.log(`ok ! ${id}: starter fails a security test`);

    fixes.forEach((name) => {
      fs.copyFileSync(path.join(fixDir, name), path.join(target, fixTarget(name)));
    });
    const fixed = runTests(workspace, patch);
    if (fixed.status !== 0) {
      throw new Error(`${id}: the reference fix did not pass every test\n${indent(fixed.output)}`);
    }
    console.log(`ok   ${id}: reference fix passes every test`);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

function main() {
  const args = process.argv.slice(2);
  const onlyIndex = args.indexOf('--only');
  const only = onlyIndex === -1 ? null : args[onlyIndex + 1];

  const { challengeCatalog, challengeOrder } = loadCatalog();
  const ids = challengeOrder.filter((id) => challengeCatalog[id].patch);
  if (!ids.length) throw new Error('no patch challenges found in challengeCatalog');
  if (only && !ids.includes(only)) throw new Error(`unknown patch challenge: ${only}`);

  const selected = only ? [only] : ids;
  selected.forEach((id) => checkChallenge(id, challengeCatalog[id]));
  console.log(`\n=== ${selected.length} patch challenge(s) verified ===`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
