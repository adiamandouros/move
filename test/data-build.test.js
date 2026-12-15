import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';
import { builderFingerprint, runBuild } from '../server/data/index.js';
import { checkOutput } from '../server/data/check-output.js';
import { SOURCES } from '../server/data/sources.js';
import { curatedDir, fakePortal, railCurated, railFeed, tempDir } from './fixtures/gtfs.js';
import { fakeOasa } from './fixtures/network.js';
import { fakeRailway } from './fixtures/railway.js';
import { stasyPage, stasyTable } from './fixtures/stasy.js';

// The whole data build (runBuild in server/data/index.js), in a folder of
// its own against a fake portal and a fake OASA: what it publishes, when it
// rebuilds, and that a failure never replaces files the site is serving.

const DAY = 86_400_000;

// OASA's bus timetable (server/data/bus-timetable.js), with one route of the
// fake network's: the Α10 from Larissis (6052), at 08:00 every day
const BUS_WEEK = {
    schema: 1, feed: { modified: '2026-08-06', validFrom: '2026-08-03', validTo: '2026-08-24' },
    routes: [{ line: 'Α10', mode: 'bus', stops: ['10007', '10006', '10005'], profiles: [[0, 60, 120]], patterns: [[[28_800, 0]]], days: [0, 0, 0, 0, 0, 0, 0] }],
};

function setup({ busStops = 1500, curated = undefined } = {}) {
    const portal = fakePortal();
    portal.publish(SOURCES.rail.dataset, railFeed());
    const oasa = fakeOasa({ stops: busStops });
    const railway = fakeRailway();
    // The build's clock: the bus network is fetched at most once a day
    const clock = { now: Date.parse('2026-08-05T01:30:00Z') };
    const dataDir = tempDir();
    const busTimetable = join(dataDir, 'bus-timetable.json');
    writeFileSync(busTimetable, JSON.stringify(BUS_WEEK));
    const logs = [];
    const options = {
        dataDir, curatedDir: curatedDir(curated), overlayDir: join(dataDir, 'local'), fetch: portal.fetch, today: '20260805', log: m => logs.push(m),
        oasa: oasa.request, oasaDirect: oasa.request, railway: railway.fetch, now: () => clock.now, sleep: async () => {}, busTimetable,
    };
    const build = (more = {}) => runBuild({ ...options, ...more });
    const served = name => JSON.parse(readFileSync(join(dataDir, 'build', name), 'utf8'));
    // The next night: a day later, a new day for the timetable
    const nextNight = (more = {}) => { clock.now += DAY; return build({ today: '20260806', ...more }); };
    return { portal, oasa, railway, dataDir, logs, build, nextNight, served, clock, busTimetable };
}

// STASY's site, as server/stasy.js's client, with pages the build can read
// for the fixture's stations (Α, Β, Γ)
function fakeStasy() {
    const T = ['ΑΠΟ ΣΤΑΘΜΟ', 'ΠΡΩΤΟ', 'ΤΕΛΕΥΤΑΙΟ'];
    const page = stasyPage([stasyTable(T, [['Α', '08:00', '00:30'], ['ΑΦΙΞΗ ΣΤΟ ΣΤΑΘΜΟ Γ', '08:05', '00:35']]), stasyTable(T, [['Γ', '08:00', '23:00'], ['Α', '08:05', '23:05']])]);
    return {
        asked: /** @type {number[]} */ ([]), down: false, route: 'home relay',
        async timetable(line) {
            this.asked.push(line);
            if (this.down) throw new Error('home relay: HTTP 502');
            return page;
        },
        async file(url) {
            this.asked.push(url);
            return Buffer.from('a PDF');
        },
    };
}

test('a first build publishes every file, which pass their checks', async () => {
    const { build, served, dataDir } = setup();
    const meta = await build();
    assert.deepEqual(Object.fromEntries(Object.entries(meta.outputs).map(([k, o]) => [k, o.ok])), { 'rail.json': true, 'bus-stops.json': true, 'bus-lines.json': true, 'bus-rides.json': true, 'buses.json': true, 'bus-schedules.json': true, 'trains.json': true });
    assert.deepEqual(checkOutput('rail.json', served('rail.json')), []);
    // rail.json's nightly checks (rail-checks.js): without STASY's copy, nothing to compare
    assert.deepEqual(meta.outputs['rail.json'].checks, { problems: [], notes: [] });
    assert.deepEqual(checkOutput('bus-stops.json', served('bus-stops.json')), []);
    assert.deepEqual(checkOutput('bus-lines.json', served('bus-lines.json')), []);
    assert.deepEqual(served('bus-lines.json').lines.map(l => l.line), ['040', '830', 'Α10']);
    // No buses seen passing yet: a table with no rides, and a warning
    assert.deepEqual(served('bus-rides.json'), { schema: 1, from: null, to: null, days: 0, rides: [] });
    assert.deepEqual(meta.outputs['bus-rides.json'].warnings, ['No buses seen passing yet: no ride times']);
    // The timetable on the live route it fits, the others left out of the search
    assert.deepEqual(checkOutput('buses.json', served('buses.json')), []);
    assert.deepEqual(served('buses.json').routes.map(r => [r.line, r.code, r.runs]), [['Α10', '6052', [[60, 60]]]]);
    assert.deepEqual(meta.outputs['buses.json'].warnings, ['6 of OASA\'s routes have no times in the feed, so the search leaves them out']);
    assert.equal(served('bus-stops.json').stops.length, 1500);
    // The line pages' times (decision 86): a seventh of OASA's 5 line codes
    // the first night, the 040's, and today's day type by it; the Α10 by the
    // feed meanwhile, and the 830 with none from either
    assert.deepEqual(checkOutput('bus-schedules.json', served('bus-schedules.json')), []);
    const schedules = served('bus-schedules.json');
    assert.deepEqual(schedules.today, { date: '2026-08-05', day: 'weekday' });
    assert.deepEqual(schedules.lines.map(l => [l.line, l.from, l.at, l.days, l.directions.map(d => d.trips.map(trips => trips.length))]),
        [['040', 'oasa', '2026-08-05', [[1, 2, 3, 4, 5], [6], [0]], [[41, 20, 0], [41, 20, 0]]], ['Α10', 'feed', '2026-08-06', [[1, 2, 3, 4, 5, 6, 0]], [[1], [0]]]]);
    assert.deepEqual(meta.outputs['bus-schedules.json'].warnings, ['1 lines timed by OASA\'s schedules, 1 by the August feed', '1 lines with no times, left out: 830']);
    // The suburban railway's trains, yesterday's to 4 days from now (decision 41)
    assert.deepEqual(checkOutput('trains.json', served('trains.json')), []);
    assert.deepEqual(Object.keys(served('trains.json').dates), ['2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08', '2026-08-09']);
    assert.deepEqual(meta.outputs['trains.json'].warnings, []);
    assert.deepEqual(served('meta.json').fingerprint.today, '20260805');
    assert.equal(served('meta.json').fingerprint.sources.network, '2026-08-05T01:30:00.000Z');
    for (const leftover of ['build.next', '.build.lock']) assert.ok(!existsSync(join(dataDir, leftover)), `${leftover} is cleaned up`);
});

test('buses seen passing become ride times the next night: by route, stretch and hour', async () => {
    const { build, nextNight, served, dataDir } = setup();
    await build();
    const network = JSON.parse(readFileSync(join(dataDir, 'raw', 'oasa', 'network.json'), 'utf8'));
    const [, second, , fourth] = network.stops['3922'].stops.map(s => s.code);
    // One 040 seen at the second stop and then the fourth, 6 minutes later, at 08:10 Athens time
    const at = Date.parse('2026-08-05T05:10:00Z') / 1000;
    const pass = (stop, t) => JSON.stringify({ at: t, stop, route: '3922', line: '040', vehicle: '9' });
    mkdirSync(join(dataDir, 'local', 'bus-passes'), { recursive: true });
    writeFileSync(join(dataDir, 'local', 'bus-passes', '2026-08-05.jsonl'), `${pass(second, at)}\n${pass(fourth, at + 360)}\n`);
    const meta = await nextNight();
    assert.equal(meta.outputs['bus-rides.json'].ok, true);
    assert.deepEqual(served('bus-rides.json'), {
        schema: 1, from: '2026-08-05', to: '2026-08-05', days: 1,
        rides: [{ route: '3922', line: '040', from: second, to: fourth, times: { 'wd 8': [1, 360, 360] } }],
    });
});

test('nothing changed: no rebuild; a new day: rebuilt without downloading', async () => {
    const { build, portal, oasa, railway, logs } = setup();
    const first = await build();
    const downloads = portal.downloads.length;
    const asked = oasa.calls.length;
    assert.equal(railway.calls.length, 6);

    // A restart the same night: OASA and railway.gov.gr aren't asked again
    const again = await build();
    assert.equal(again.generated, first.generated);
    assert.ok(logs.includes('[data] Build is up to date'));
    assert.equal(portal.downloads.length, downloads);
    assert.equal(oasa.calls.length, asked);
    assert.equal(railway.calls.length, 6);

    // A new Athens day: the trains' boards are, once (railway.js)
    const nextDay = await build({ today: '20260806' });
    assert.notEqual(nextDay.generated, first.generated);
    assert.equal(nextDay.fingerprint.today, '20260806');
    assert.equal(portal.downloads.length, downloads);
    assert.equal(railway.calls.length, 12);
});

test('a change to the build\'s code rebuilds, with the same feeds on the same day', async () => {
    const { build, portal } = setup();
    const first = await build({ builder: 'aaaaaaaaaaaa' });
    const downloads = portal.downloads.length;
    assert.equal((await build({ builder: 'aaaaaaaaaaaa' })).generated, first.generated);
    const rebuilt = await build({ builder: 'bbbbbbbbbbbb' });
    assert.notEqual(rebuilt.generated, first.generated);
    assert.equal(rebuilt.fingerprint.builder, 'bbbbbbbbbbbb');
    assert.equal(portal.downloads.length, downloads, 'nothing downloaded again');
});

test('the builder\'s fingerprint follows its code', () => {
    const dir = tempDir('wayhop-builder-');
    cpSync(new URL('../server/data/', import.meta.url), dir, { recursive: true });
    const before = builderFingerprint(dir);
    assert.match(before, /^[0-9a-f]{12}$/);
    assert.equal(builderFingerprint(dir), before, 'the same code, the same fingerprint');
    writeFileSync(join(dir, 'build-bus.js'), `${readFileSync(join(dir, 'build-bus.js'), 'utf8')}\n// a fix\n`);
    assert.notEqual(builderFingerprint(dir), before);
    assert.equal(builderFingerprint(), builderFingerprint(new URL('../server/data/', import.meta.url).pathname), 'by default, server/data/');
});

test('the next night\'s network is fetched and built, and the replaced files are kept in build.prev', async () => {
    const { build, nextNight, oasa, served, dataDir } = setup();
    await build();
    // A diversion: new routes, so their stops are asked for at once
    oasa.divert(1600);
    const meta = await nextNight();
    assert.equal(meta.outputs['bus-stops.json'].ok, true);
    assert.equal(served('bus-stops.json').stops.length, 1600);
    assert.equal(JSON.parse(readFileSync(join(dataDir, 'build.prev', 'bus-stops.json'), 'utf8')).stops.length, 1500);
    assert.equal(meta.fingerprint.sources.network, '2026-08-06T01:30:00.000Z');
});

test('a file that comes out the same as the one served is left as it was, so browsers keep their copy', async () => {
    const { build, nextNight, oasa, served, dataDir } = setup();
    await build();
    // The same file on disk: a replaced one would be a new file (rename), with a new time and ETag
    const file = name => statSync(join(dataDir, 'build', name));
    const before = Object.fromEntries(['rail.json', 'bus-stops.json', 'bus-lines.json'].map(name => [name, file(name)]));

    // The next night: the network is fetched again, and it's the same
    const meta = await nextNight();
    assert.equal(meta.fingerprint.sources.network, '2026-08-06T01:30:00.000Z', 'fetched again');
    for (const [name, was] of Object.entries(before)) {
        assert.equal(file(name).ino, was.ino, `${name} untouched`);
        assert.equal(file(name).mtimeMs, was.mtimeMs, `${name} keeps its time`);
        assert.ok(!existsSync(join(dataDir, 'build.prev', name)), `${name} wasn't replaced`);
        assert.ok(meta.outputs[name].ok);
    }
    // Nothing in them says when they were built or fetched (meta.json does)
    assert.equal(served('rail.json').generated, undefined);
    assert.equal(served('bus-stops.json').fetched, undefined);
    assert.equal(served('bus-lines.json').fetched, undefined);
    assert.equal(served('meta.json').fingerprint.today, '20260806');

    // A night with a change: only the files it changes are replaced
    oasa.divert(1600);
    await nextNight();
    assert.notEqual(file('bus-stops.json').ino, before['bus-stops.json'].ino);
    assert.ok(existsSync(join(dataDir, 'build.prev', 'bus-stops.json')));
    assert.equal(file('rail.json').ino, before['rail.json'].ino);
});

test('STASY\'s timetables come with the build at most every 14 days, and one that can\'t be fetched doesn\'t stop it', async () => {
    const stasy = fakeStasy();
    const { build, nextNight, clock, logs } = setup();
    const meta = await build({ stasy });
    assert.deepEqual(stasy.asked, [1, 2, 3]);
    assert.equal(meta.fingerprint.sources.stasy, '2026-08-05T01:30:00.000Z');
    // The fixture's line isn't one of STASY's, so its first and last trains stay the GTFS's
    assert.ok(meta.outputs['rail.json'].warnings.includes('STASY M9: not in the copy; its first and last trains come from the GTFS'));

    await nextNight({ stasy });
    assert.deepEqual(stasy.asked, [1, 2, 3]);
    // 14 days on, STASY can't be reached: the build goes on with the copy
    stasy.down = true;
    clock.now += 13 * DAY;
    const later = await nextNight({ stasy });
    assert.deepEqual(stasy.asked, [1, 2, 3, 1]);
    assert.equal(later.outputs['rail.json'].ok, true);
    assert.equal(later.fingerprint.sources.stasy, '2026-08-05T01:30:00.000Z');
    assert.ok(logs.includes('[data] Couldn\'t fetch STASY\'s timetables: home relay: HTTP 502 — using the copy from 2026-08-05'));
});

test('a broken new feed keeps the files the site serves', async () => {
    const { build, portal, served } = setup();
    await build();
    const before = served('rail.json');
    // OASA publishes a stops.txt without coordinates
    portal.publishFile(SOURCES.rail.dataset, 'stops.txt', 'stop_id,stop_code\n1,A1\n', '2026-09-01T00:00:00');
    const meta = await build();
    assert.equal(meta.outputs['rail.json'].ok, false);
    assert.equal(meta.outputs['rail.json'].keptPrevious, true);
    assert.match(meta.outputs['rail.json'].error, /stop_lat/);
    assert.deepEqual(served('rail.json'), before);
    assert.equal(meta.outputs['bus-stops.json'].ok, true, 'the other files are unaffected');
});

test('when OASA can\'t be asked at night, the bus files stay as they were', async () => {
    const { build, nextNight, oasa, served, logs } = setup();
    await build();
    const before = [served('bus-stops.json'), served('bus-lines.json')];
    oasa.down();
    const meta = await nextNight();
    assert.ok(meta.outputs['bus-stops.json'].ok && meta.outputs['bus-lines.json'].ok);
    assert.deepEqual([served('bus-stops.json'), served('bus-lines.json')], before);
    assert.ok(logs.some(l => /Couldn't fetch the bus network from OASA \(the lines: fake OASA: down \(4 tries\)\) after \d+ s; 0 route\(s\) saved for the next try — using the network from/.test(l)));
});

test('without any network yet (OASA can\'t be asked), the bus files aren\'t published', async () => {
    const { build, oasa, dataDir } = setup();
    oasa.down();
    const meta = await build();
    for (const name of ['bus-stops.json', 'bus-lines.json', 'buses.json']) {
        assert.deepEqual(meta.outputs[name], { ok: false, error: 'source unavailable: network (the lines: fake OASA: down (4 tries))', keptPrevious: false });
        assert.ok(!existsSync(join(dataDir, 'build', name)));
    }
    assert.equal(meta.outputs['rail.json'].ok, true);
});

test('the bus timetable: without it buses.json isn\'t published, and a new copy is built the same night', async () => {
    const { build, served, busTimetable, logs } = setup();
    const missing = await build({ busTimetable: `${busTimetable}.gone` });
    assert.equal(missing.outputs['buses.json'].ok, false);
    assert.match(missing.outputs['buses.json'].error, /^source unavailable: busTimetable \(ENOENT/);
    assert.equal(missing.outputs['bus-stops.json'].ok, true, 'the other files are unaffected');
    await build();
    assert.equal(served('buses.json').routes[0].patterns[0][0][0], 28_800);
    writeFileSync(busTimetable, JSON.stringify({ ...BUS_WEEK, routes: [{ ...BUS_WEEK.routes[0], patterns: [[[32_400, 0]]] }] }));
    await build();
    assert.ok(!logs.includes('[data] Build is up to date'));
    assert.equal(served('buses.json').routes[0].patterns[0][0][0], 32_400);
});

test('a network that suddenly shrinks is held back, unless forced', async () => {
    const { nextNight, build, oasa, served } = setup();
    await build();
    // 1100 stops after 1500: under 80%, as if OASA answered with part of the network
    oasa.divert(1100);
    const held = await nextNight();
    assert.equal(held.outputs['bus-stops.json'].ok, false);
    assert.match(held.outputs['bus-stops.json'].error, /failed its checks: bus-stops\.json has 1100 stops, the last good build had 1500/);
    assert.equal(served('bus-stops.json').stops.length, 1500);

    const forced = await build({ today: '20260806', force: true });
    assert.equal(forced.outputs['bus-stops.json'].ok, true);
    assert.equal(served('bus-stops.json').stops.length, 1100);
});

test('when the portal goes down, builds go on from the last downloads', async () => {
    const { build, portal, logs } = setup();
    await build();
    portal.down();
    const meta = await build({ today: '20260806' });
    assert.ok(Object.values(meta.outputs).every(o => o.ok));
    assert.ok(logs.some(l => /fetch failed — using the copy from/.test(l)));
});

test('when the portal is down from the start, the build fails without publishing its data', async () => {
    const { build, portal, dataDir } = setup();
    portal.down();
    const meta = await build();
    assert.equal(meta.outputs['rail.json'].ok, false);
    assert.equal(meta.outputs['rail.json'].keptPrevious, false);
    assert.match(meta.outputs['rail.json'].error, /source unavailable/);
    assert.ok(!existsSync(join(dataDir, 'build', 'rail.json')));
    // The buses come from OASA's live API, not the portal
    assert.equal(meta.outputs['bus-stops.json'].ok, true);
});

test('a build waits its turn: a running build\'s lock is respected, a dead one\'s is not', async () => {
    const { build, dataDir } = setup();
    // Held by this (running) process
    writeFileSync(join(dataDir, '.build.lock'), String(process.pid));
    assert.equal(await build(), null);
    // Left behind by a process that has ended
    const ended = spawnSync(process.execPath, ['-e', '']).pid;
    writeFileSync(join(dataDir, '.build.lock'), String(ended));
    const meta = await build();
    assert.ok(meta.outputs['rail.json'].ok);
});

test('mistakes in the curated files stop the build before anything is downloaded', async () => {
    const { build, portal, oasa } = setup();
    const broken = railCurated();
    broken.stations.stations.a.name.en = '';
    await assert.rejects(build({ curatedDir: curatedDir(broken) }), /Curated data has errors:[\s\S]*a needs name\.el and name\.en/);
    assert.equal(portal.calls.length, 0);
    assert.equal(oasa.calls.length, 0);
});

test('with airport.json, the build checks STASY\'s airport timetable weekly, and adds its trains', async () => {
    const pdf = 'https://www.stasy.gr/wp-content/uploads/2024/06/a.pdf';
    const airport = {
        checked: '2026-10-20', page: 'https://www.stasy.gr/x/',
        lines: { M9: { north: { pdf, sha256: createHash('sha256').update('a PDF').digest('hex'), serves: 'c', stations: ['a', 'b', 'c'], trains: [{ train: '1', times: ['12:00', '12:02', '12:05'] }] } } },
    };
    const stasy = fakeStasy();
    const { build, dataDir, nextNight } = setup({ curated: railCurated({ airport }) });
    const meta = await build({ stasy });
    assert.ok(meta.outputs['rail.json'].warnings.includes('M9/north: STASY\'s airport timetable adds trains the GTFS doesn\'t have, or has only part of: 12:00 (every day)'));
    const check = JSON.parse(readFileSync(join(dataDir, 'raw', 'stasy', 'airport-check.json'), 'utf8'));
    // The fixture's page links no airport PDF; the PDF itself is unchanged
    assert.deepEqual(check.changes, ['STASY\'s M9 page no longer links M9/north\'s PDF: a.pdf']);
    assert.ok(stasy.asked.includes(pdf));
    // Not again the next night
    const asked = stasy.asked.length;
    await nextNight({ stasy });
    assert.equal(stasy.asked.length, asked);
});

test('with tram.json, rail.json has the tram; a tram that can\'t be built is left out, with a warning', async () => {
    const tram = {
        lines: { T1: { name: 'T1', color: '#b6d433', directions: { out: { gtfsDirection: '0', toward: { el: 'Ω', en: 'Z' } } } } },
        stops: { z: { name: { el: 'Ω', en: 'Z' }, gtfs: ['Z1'], metro: 'a', walks: [{ metro: 'a', minutes: 3 }] } },
    };
    const { build, served } = setup({ curated: railCurated({ tram }) });
    const meta = await build();
    assert.equal(meta.outputs['rail.json'].ok, true);
    assert.deepEqual(served('rail.json').tram.lines.T1.directions.out.stops, [{ station: 'z' }]);
    assert.deepEqual(served('rail.json').tram.stations.z.metro, { station: 'a', lines: ['M9'] });
    assert.deepEqual(served('rail.json').tram.stations.z.walks, [{ metro: 'a', minutes: 3 }]);
    assert.ok(served('rail.json').tram.lines.T1.directions.out.timetable);
    assert.deepEqual(checkOutput('rail.json', served('rail.json')), []);

    // tram.json passes its checks, but its line's directions aren't a list
    const broken = setup({ curated: railCurated({ tram: { ...tram, lines: { T1: { name: 'T1', color: '#b6d433', directions: { out: { gtfsDirection: '0', toward: { el: 'Ω', en: 'Z' } } } } }, stops: null } }) });
    const meta2 = await broken.build();
    assert.equal(meta2.outputs['rail.json'].ok, true);
    assert.equal(broken.served('rail.json').tram, undefined);
    assert.ok(meta2.outputs['rail.json'].warnings.some(w => w.startsWith('Tram left out: ')), meta2.outputs['rail.json'].warnings.join('\n'));
});

