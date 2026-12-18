import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';

// What's committed: nothing .gitignore keeps out. A tracked file stays
// tracked whatever .gitignore says later, as a copy of Claude Code's local
// settings did from October to December 2026.

test('no committed file is one .gitignore keeps out', () => {
    const root = new URL('..', import.meta.url).pathname;
    assert.equal(execFileSync('git', ['ls-files', '--cached', '--ignored', '--exclude-standard'], { cwd: root, encoding: 'utf8' }), '');
});
