// Locks the CARD scoping contract of scripts/verify.sh (issue #61):
// `CARD=<n>` must run only specs/<n>/acceptance plus the tests/unit baseline,
// an unknown card must fail loudly, and an empty CARD must keep full scope.
// Zero dependencies: builds a throwaway tree and drives the real shell script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const verifyScript = path.join(repoRoot, 'scripts', 'verify.sh');

function makeTree(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-harness-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const writePassing = (rel) => {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(
      abs,
      `import test from 'node:test';\ntest(${JSON.stringify(rel)}, () => {});\n`,
    );
  };
  writePassing('tests/unit/base.test.js');
  writePassing('specs/1/acceptance/a1.test.js');
  writePassing('specs/2/acceptance/a1.test.js');
  return root;
}

function runVerify(root, card) {
  try {
    const out = execFileSync('bash', [verifyScript], {
      cwd: root,
      encoding: 'utf8',
      timeout: 120000,
      env: { ...process.env, CARD: card ?? '', TESTS: '' },
    });
    return { status: 0, out };
  } catch (err) {
    return { status: err.status ?? 1, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

function logFirstLine(root) {
  return fs.readFileSync(path.join(root, 'VERIFY.log'), 'utf8').split('\n')[0];
}

test('CARD=<n> 只跑该卡的 acceptance，外加 tests/unit 基线', (t) => {
  const root = makeTree(t);
  const { status, out } = runVerify(root, '1');
  assert.equal(status, 0, out);
  assert.match(out, /tests\/unit\/base\.test\.js/);
  assert.match(out, /specs\/1\/acceptance\/a1\.test\.js/);
  assert.doesNotMatch(out, /specs\/2\/acceptance\/a1\.test\.js/);
  assert.equal(logFirstLine(root), 'exit=0');
});

test('CARD 为空时保持全量：所有 specs/*/acceptance 都跑', (t) => {
  const root = makeTree(t);
  const { status, out } = runVerify(root, '');
  assert.equal(status, 0, out);
  assert.match(out, /specs\/1\/acceptance\/a1\.test\.js/);
  assert.match(out, /specs\/2\/acceptance\/a1\.test\.js/);
  assert.equal(logFirstLine(root), 'exit=0');
});

test('CARD 指向不存在的验收目录时明确报错并非零退出', (t) => {
  const root = makeTree(t);
  const { status, out } = runVerify(root, '999');
  assert.notEqual(status, 0, out);
  assert.match(out, /specs\/999\/acceptance/);
  assert.equal(logFirstLine(root), 'exit=1');
});

test('CARD 不是数字时明确报错并非零退出', (t) => {
  const root = makeTree(t);
  const { status, out } = runVerify(root, 'not-a-card');
  assert.notEqual(status, 0, out);
  assert.match(out, /CARD/);
  assert.equal(logFirstLine(root), 'exit=1');
});
