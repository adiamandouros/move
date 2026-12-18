import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// The git hooks (.githooks/), run with a stand-in npm that fails what it's
// told to, so what a failed commit prints can be checked without failing
// anything for real.

const HOOK = new URL('../.githooks/pre-commit', import.meta.url).pathname;

function hooks() {
    const dir = mkdtempSync(join(tmpdir(), 'wayhop-hooks-'));
    const temp = join(dir, 'tmp');
    spawnSync('mkdir', [temp]);
    // npm run lint / npm run typecheck / npm test: each written down, and
    // failed when FAIL names it
    writeFileSync(join(dir, 'npm'), `#!/bin/sh
step=$3; [ "$1" = test ] && step=test
echo "$step" >> "${dir}/ran"
case " $FAIL " in *" $step "*) echo "$step: broken"; [ "$step" = test ] && echo "not ok 1 - a test"; exit 1;; esac
[ "$step" = test ] && echo "# pass 1"
exit 0
`);
    chmodSync(join(dir, 'npm'), 0o755);
    const commit = (fail = '') => {
        rmSync(join(dir, 'ran'), { force: true });
        const run = spawnSync('sh', [HOOK], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, TMPDIR: temp, FAIL: fail } });
        return { status: run.status, said: run.stdout + run.stderr, ran: readFileSync(join(dir, 'ran'), 'utf8').trim().split('\n') };
    };
    return { commit, leftOver: () => readdirSync(temp), done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('pre-commit: lint, type checks, then the tests, and only the lines of the tests\' log that say what failed', () => {
    const { commit, leftOver, done } = hooks();
    try {
        assert.deepEqual(commit(), { status: 0, said: '[pre-commit] lint, type checks, Node tests…\n', ran: ['lint', 'typecheck', 'test'] });
        const failed = commit('test');
        assert.equal(failed.status, 1);
        assert.match(failed.said, /^not ok 1 - a test$/m);
        assert.doesNotMatch(failed.said, /test: broken/, 'only the lines that matter');
        assert.deepEqual(leftOver(), [], 'its log is gone');
    } finally {
        done();
    }
});

test('pre-commit: lint or the type checks failing say so themselves; no tests run, and no log of earlier ones is shown', () => {
    const { commit, done } = hooks();
    try {
        commit('test');
        for (const step of ['lint', 'typecheck']) {
            const failed = commit(step);
            assert.equal(failed.status, 1, step);
            assert.match(failed.said, new RegExp(`^${step}: broken$`, 'm'), step);
            assert.doesNotMatch(failed.said, /not ok/, `${step}: the tests' log from the commit before`);
            assert.ok(!failed.ran.includes('test'), step);
        }
    } finally {
        done();
    }
});
