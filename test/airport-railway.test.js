import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import express from 'express';
import { airportRailway } from '../server/pages/airport-railway.js';
import { createPages } from '../server/pages/index.js';
import { loadTools } from '../server/pages/registry.js';
import { listen } from './support/listen.js';

// The Info page's suburban railway to the airport (server/pages/airport-railway.js),
// from trains.json: each station's first and last train there, and how long
// the ride takes, on the first weekday trains.json has

const H = 3600;
const spec = { to: 'airport', from: ['athens', 'piraeus', 'kiato'] };

// One date's trains: piraeus → athens → airport, starting at each of `starts`
// (the last one a slower train), and athens → airport alone at 04:13
/** @param {number[]} starts */
const day = starts => [
    {
        line: 'A1',
        stops: ['piraeus', 'athens', 'airport'],
        profiles: [[0, 21 * 60, 66 * 60], [0, 21 * 60, 70 * 60]],
        trips: starts.map((start, k) => /** @type {[number, number, string]} */ ([start, k === starts.length - 1 ? 1 : 0, String(1200 + k)])),
    },
    { line: 'A1', stops: ['athens', 'airport'], profiles: [[0, 45 * 60]], trips: [[4.2167 * H, 0, '3200']] },
    // The other way: never a train to the airport
    { line: 'A1', stops: ['airport', 'athens', 'piraeus'], profiles: [[0, 45 * 60, 66 * 60]], trips: [[5.5 * H, 0, '1203']] },
];

/** @param {Record<string, ReturnType<typeof day>>} dates */
const trains = dates => /** @type {import('../types/data.js').Trains} */ ({ schema: 1, lines: {}, stations: {}, walks: [], outside: [], dates });

test('each station: its first and last train to the airport, and the ride\'s most usual minutes', () => {
    const out = airportRailway(trains({ '2026-12-02': day([5.4 * H, 6.4 * H, 21.4 * H]) }), spec);
    assert.deepEqual(out.athens, { first: '04:13', last: '21:45', ride: 45 });
    // Two trains of 66 minutes and one of 70: 66
    assert.deepEqual(out.piraeus, { first: '05:24', last: '21:24', ride: 66 });
    // No train from there: nothing, so the page leaves it out
    assert.equal(out.kiato, null);
});

test('a weekday\'s trains, never a weekend\'s, and before the first build nothing', () => {
    // 2026-11-29 is a Sunday, with one train; Monday 30 November has three
    const out = airportRailway(trains({ '2026-11-30': day([5.4 * H, 6.4 * H, 21.4 * H]), '2026-11-29': day([9 * H]) }), spec);
    assert.equal(out.piraeus?.first, '05:24');
    // Only a weekend fetched: nothing
    assert.deepEqual(airportRailway(trains({ '2026-11-29': day([9 * H]) }), spec), { athens: null, piraeus: null, kiato: null });
    assert.deepEqual(airportRailway(null, spec), { athens: null, piraeus: null, kiato: null });
});

test('the Info page\'s stations are on the real railway', () => {
    const real = JSON.parse(readFileSync(new URL('./browser/data/trains.json', import.meta.url), 'utf8'));
    const info = loadTools().find(t => t.id === 'info');
    const out = airportRailway(real, /** @type {{ to: string, from: string[] }} */ (info?.data.airportRailway));
    for (const [from, times] of Object.entries(out)) {
        assert.ok(times, from);
        assert.match(times.first, /^\d\d:\d\d$/, from);
        assert.ok(times.ride > 10 && times.ride < 120, from);
    }
});

test('the Info page says it in both languages, and is drawn again when trains.json changes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'airport-railway-'));
    const railFile = join(dir, 'rail.json');
    const trainsFile = join(dir, 'trains.json');
    writeFileSync(railFile, readFileSync(new URL('./browser/data/rail.json', import.meta.url)));
    /** @param {number} start */
    const write = start => writeFileSync(trainsFile, JSON.stringify(trains({ '2026-12-02': day([5.4 * H, start]) })));
    write(21.4 * H);
    const app = express().use(createPages(loadTools(), { railFile, trainsFile }).router);
    const server = await listen(app);
    /** @param {string} path */
    const page = async path => (await fetch(`${server.url}${path}`)).text();
    try {
        assert.match(await page('/info'), /<strong>Suburban railway:<\/strong> from Athens \(Larissa\) station about every hour, <span aria-hidden="true">45'<\/span>.*?, first 04:13, last 21:45; from Piraeus <span aria-hidden="true">66'<\/span>/);
        assert.match(await page('/info'), /the suburban railway from Larissa station about every hour, <span aria-hidden="true">45'/);
        assert.match(await page('/el/info'), /<strong>Προαστιακός:<\/strong> από τον Σταθμό Λαρίσης κάθε μία ώρα περίπου, <span aria-hidden="true">45'<\/span>.*?, πρώτος 04:13, τελευταίος 21:45· από τον Πειραιά/);
        write(22.4 * H);
        utimesSync(trainsFile, new Date(), new Date(Date.now() + 60_000));
        assert.match(await page('/info'), /first 04:13, last 22:45;/);
    } finally {
        server.close();
    }
});

test('without trains.json the Info page leaves the suburban railway out of the airport section', async () => {
    const railFile = join(mkdtempSync(join(tmpdir(), 'airport-railway-')), 'rail.json');
    writeFileSync(railFile, readFileSync(new URL('./browser/data/rail.json', import.meta.url)));
    const server = await listen(express().use(createPages(loadTools(), { railFile }).router));
    try {
        const html = await (await fetch(`${server.url}/info`)).text();
        assert.doesNotMatch(html, /Suburban railway:/);
        assert.match(html, /To Athens airport from the centre: metro line 3 \(blue\) from Syntagma .*?, €9; or the /);
    } finally {
        server.close();
    }
});
