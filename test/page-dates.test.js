import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fingerprint, nextDates, pageDates } from '../server/pages/page-dates.js';
import { DATE_EVERY_MS, DATE_FIRST_MS, scheduleDating } from '../server/pages/index.js';

// When each page last changed, for the sitemap's <lastmod> (decision 85).
// How pages are fingerprinted and dated by a pass: seo.test.js,
// stations.test.js and network-stations.test.js

const tempFile = () => join(mkdtempSync(join(tmpdir(), 'page-dates-')), 'page-dates.json');

test('a page keeps its date while its fingerprint is the same; a changed or new one gets today\'s, and one that\'s gone is dropped', () => {
    const before = { '/a': ['aaa', '2026-11-01'], '/b': ['bbb', '2026-11-02'], '/gone': ['ggg', '2026-11-03'] };
    assert.deepEqual(nextDates(/** @type {Record<string, [string, string]>} */ (before), { '/a': 'aaa', '/b': 'BBB', '/new': 'nnn' }, '2026-12-01'),
        { '/a': ['aaa', '2026-11-01'], '/b': ['BBB', '2026-12-01'], '/new': ['nnn', '2026-12-01'] });
});

test('a fingerprint: the same parts give the same one; any part changed, or split elsewhere, another', () => {
    const print = fingerprint(['Title', 'Description', '<p>Content</p>']);
    assert.match(print, /^[\w-]{16}$/);
    assert.equal(fingerprint(['Title', 'Description', '<p>Content</p>']), print);
    for (const other of [['Title!', 'Description', '<p>Content</p>'], ['Title', 'Description.', '<p>Content</p>'], ['Title', 'Description', '<p>Other</p>'], ['TitleD', 'escription', '<p>Content</p>']]) {
        assert.notEqual(fingerprint(other), print, other.join(' | '));
    }
});

test('the dates are kept in their file, written only when something changed, and read back after a restart', () => {
    const file = tempFile();
    const dates = pageDates(file);
    assert.equal(dates.lastmod('/a'), undefined);
    dates.update({ '/a': 'aaa', '/el/a': 'eee' }, '2026-11-30');
    assert.deepEqual([dates.lastmod('/a'), dates.lastmod('/el/a')], ['2026-11-30', '2026-11-30']);
    // The next day, nothing changed: the file isn't written again
    rmSync(file);
    dates.update({ '/a': 'aaa', '/el/a': 'eee' }, '2026-12-01');
    assert.equal(existsSync(file), false);
    // The Greek page changed
    dates.update({ '/a': 'aaa', '/el/a': 'EEE' }, '2026-12-01');
    const restarted = pageDates(file);
    assert.deepEqual([restarted.lastmod('/a'), restarted.lastmod('/el/a')], ['2026-11-30', '2026-12-01']);
});

test('a missing or broken file starts again; an entry that isn\'t a fingerprint and a date is left out', () => {
    const file = tempFile();
    assert.equal(pageDates(file).lastmod('/a'), undefined);
    for (const text of ['not json', '[]', 'null', '"text"']) {
        writeFileSync(file, text);
        assert.equal(pageDates(file).lastmod('/a'), undefined, text);
    }
    writeFileSync(file, JSON.stringify({ '/a': ['aaa', '2026-11-30'], '/b': ['bbb'], '/c': ['ccc', 'yesterday'], '/d': 'ddd', '/e': [5, '2026-11-30'] }));
    const dates = pageDates(file);
    assert.deepEqual(['/a', '/b', '/c', '/d', '/e', '__proto__'].map(path => dates.lastmod(path)), ['2026-11-30', undefined, undefined, undefined, undefined, undefined]);
});

test('without a file, the dates are kept in memory only', () => {
    const dates = pageDates(null);
    dates.update({ '/a': 'aaa' }, '2026-11-30');
    assert.equal(dates.lastmod('/a'), '2026-11-30');
});

test('the pass runs 5 minutes after the server starts, then every hour', t => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    let runs = 0;
    scheduleDating(() => { runs++; });
    t.mock.timers.tick(DATE_FIRST_MS - 1);
    assert.equal(runs, 0);
    t.mock.timers.tick(1);
    assert.equal(runs, 1);
    t.mock.timers.tick(DATE_EVERY_MS - DATE_FIRST_MS);
    assert.equal(runs, 2);
    t.mock.timers.tick(DATE_EVERY_MS);
    assert.equal(runs, 3);
    assert.deepEqual([DATE_FIRST_MS, DATE_EVERY_MS], [5 * 60_000, 60 * 60_000]);
});
