import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'fs';

// GitHub's workflows (.github/workflows): each says what its built-in token
// may do, and a secret token is given to the steps that use it, never kept
// by a checkout for every step after it (review SEC-06).

const DIR = new URL('../.github/workflows/', import.meta.url);
const workflows = readdirSync(DIR).filter(f => f.endsWith('.yml')).map(name => ({ name, text: readFileSync(new URL(name, DIR), 'utf8') }));

test('every workflow says what its built-in token may do', () => {
    assert.ok(workflows.length >= 5);
    for (const { name, text } of workflows) assert.match(text, /^permissions:\n/m, name);
});

test('no checkout keeps a secret token for the steps after it', () => {
    for (const { name, text } of workflows) {
        // Each step from its "- " to the next
        for (const step of text.split(/^\s+- (?=uses:|name:|run:)/m).filter(s => /^\s*uses: actions\/checkout@/m.test(s))) {
            assert.doesNotMatch(step, /token:\s*\$\{\{\s*secrets\./, name);
        }
    }
});
