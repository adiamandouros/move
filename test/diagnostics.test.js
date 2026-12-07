import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { loadConfig } from '../server/config.js';
import { formatReport, runDiagnostics } from '../server/diagnostics/index.js';
import { classifyError } from '../server/diagnostics/probe.js';
import { createUsage } from '../server/oasa/usage.js';
import { browserModule } from './support/browser-modules.js';

const NOW = Date.parse('2026-10-03T12:00:00Z');
const RELAY = 'https://relay.example/';
const ENV = { CONTACT_EMAIL: 'me@example.com', OASA_RELAY_URL: RELAY, OASA_RELAY_KEY: 'k' };

const netError = code => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

// A fake internet. Each service answers normally unless overridden.
function world(overrides = {}) {
    const services = {
        internet: () => new Response('ip=203.0.113.7\nloc=GR\n'),
        oasa: () => json([{ route_code: '1', veh_code: '2', btime2: '3' }]),
        relay: (headers, url) => headers['X-Relay-Key'] !== 'k' ? new Response('Unauthorized', { status: 401 })
            : url.includes('act=whereami') ? json({ colo: 'ATH', loc: 'GR' })
                : json([]),
        portal: () => json({ success: true }),
        ...overrides,
    };
    const fetch = async (url, init = {}) => {
        const headers = init.headers ?? {};
        const pick = url.startsWith('https://www.cloudflare.com') ? 'internet'
            : url.startsWith('https://telematics.oasa.gr') ? 'oasa'
                : url.startsWith(RELAY) ? 'relay' : 'portal';
        const answer = await services[pick](headers, url);
        if (answer instanceof Error) throw answer;
        return answer;
    };
    return fetch;
}

// lastFetch: data/raw/oasa/last-fetch.json (server/data/oasa-network.js)
// stasy: STASY's last fetch (server/data/stasy.js) and the date of the copy rail.json uses
const STASY_OK = { last: { at: '2026-10-01T02:30:00.000Z', ok: true, route: 'home relay' }, fetched: '2026-10-01', warnings: [] };

// airportCheck: the last check of STASY's airport timetable (null: none yet)
const AIRPORT_OK = { at: '2026-10-14T02:30:00.000Z', checked: '2026-10-14T02:30:00.000Z', changes: [], route: 'home relay' };
// trainDates: the dates trains.json has, and railwayFetch: the last fetch of
// railway.gov.gr's boards (server/data/railway.js); neither: before the first
function dataDir({ hoursAgo = 2, failed = null, lastFetch = null, lastSchedules = null, stasy = STASY_OK, airportCheck = AIRPORT_OK, validTo = null, trainDates = null, railwayFetch = null } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'move-diag-'));
    mkdirSync(join(dir, 'build'));
    if (trainDates) writeFileSync(join(dir, 'build', 'trains.json'), JSON.stringify({ schema: 1, stations: {}, dates: Object.fromEntries(trainDates.map(date => [date, []])) }));
    if (railwayFetch) {
        mkdirSync(join(dir, 'raw', 'railway'), { recursive: true });
        writeFileSync(join(dir, 'raw', 'railway', 'last-fetch.json'), JSON.stringify(railwayFetch));
    }
    if (lastFetch) {
        mkdirSync(join(dir, 'raw', 'oasa'), { recursive: true });
        writeFileSync(join(dir, 'raw', 'oasa', 'last-fetch.json'), JSON.stringify(lastFetch));
    }
    if (lastSchedules) {
        mkdirSync(join(dir, 'raw', 'oasa'), { recursive: true });
        writeFileSync(join(dir, 'raw', 'oasa', 'last-schedules.json'), JSON.stringify(lastSchedules));
    }
    if (stasy.last) {
        mkdirSync(join(dir, 'raw', 'stasy'), { recursive: true });
        writeFileSync(join(dir, 'raw', 'stasy', 'last-fetch.json'), JSON.stringify(stasy.last));
    }
    if (airportCheck) {
        mkdirSync(join(dir, 'raw', 'stasy'), { recursive: true });
        writeFileSync(join(dir, 'raw', 'stasy', 'airport-check.json'), JSON.stringify(airportCheck));
    }
    // The last build's own log (server/data/build-log.js): it ended well
    mkdirSync(join(dir, 'local'));
    const at = new Date(NOW - hoursAgo * 3_600_000).toISOString();
    writeFileSync(join(dir, 'local', 'build.log'), `${at}  pid 5  rss 150 MB  heap 60 MB  Build started\n${at}  pid 5  rss 150 MB  heap 60 MB  Ended: done after 300 s, most memory 300 MB\n`);
    writeFileSync(join(dir, 'build', 'rail.json'), JSON.stringify({ ...(stasy.fetched && { hours: { fetched: stasy.fetched } }), ...(validTo && { feed: { validTo } }) }));
    writeFileSync(join(dir, 'build', 'meta.json'), JSON.stringify({
        generated: new Date(NOW - hoursAgo * 3_600_000).toISOString(),
        outputs: { 'rail.json': failed ? { ok: false, error: failed, keptPrevious: true } : { ok: true, warnings: stasy.warnings ?? [], checks: stasy.checks } },
    }));
    return dir;
}

// extra.env: the settings, as in .env (ENV unless given)
const run = (fetch, { env = ENV, ...extra } = {}) => runDiagnostics({
    config: loadConfig(env), dataDir: dataDir(), fetch, dnsLookup: async () => ({ address: '192.0.2.1' }), now: () => NOW, nodeVersion: 'v20.20.2', ...extra,
});

test('classifyError names the usual network failures', () => {
    assert.equal(classifyError(netError('ENOTFOUND')), 'dns');
    assert.equal(classifyError(netError('ECONNREFUSED')), 'refused');
    assert.equal(classifyError(netError('ECONNRESET')), 'reset');
    assert.equal(classifyError(netError('UND_ERR_CONNECT_TIMEOUT')), 'timeout');
    assert.equal(classifyError(netError('CERT_HAS_EXPIRED')), 'tls');
    assert.equal(classifyError(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'timeout');
});

test('all healthy', async () => {
    const r = await run(world());
    assert.equal(r.summary.status, 'ok');
    assert.ok(r.checks.find(c => c.title === 'Internet access').detail.includes('203.0.113.7'));
    assert.ok(r.checks.filter(c => c.group !== 'Running app').every(c => c.status === 'ok'));
});

test('OASA blocks this server but the relay works', async () => {
    const r = await run(world({ oasa: () => new Response('<html>Forbidden</html>', { status: 403 }) }));
    assert.equal(r.summary.status, 'warn');
    assert.match(r.summary.text, /relay works.*blocked the server \(this server's public IP is 203\.0\.113\.7\)/);
    assert.match(r.checks.find(c => c.title.startsWith('OASA live API')).detail, /403.*blocked/);
});

test('OASA answers with a non-API page', async () => {
    const r = await run(world({ oasa: () => new Response('<html>Maintenance</html>') }));
    assert.match(r.checks.find(c => c.title.startsWith('OASA live API')).detail, /not with API data.*Maintenance/);
});

test('OASA is down for everyone', async () => {
    const r = await run(world({
        oasa: () => netError('UND_ERR_CONNECT_TIMEOUT'),
        relay: h => (h['X-Relay-Key'] ? new Response('Upstream error: timeout', { status: 502 }) : new Response('Unauthorized', { status: 401 })),
    }));
    assert.equal(r.summary.status, 'fail');
    assert.match(r.summary.text, /OASA itself is most likely down/);
});

test('wrong relay key', async () => {
    const r = await run(world({ oasa: () => netError('ECONNRESET') }), { env: { ...ENV, OASA_RELAY_KEY: 'wrong' } });
    assert.match(r.summary.text, /relay is misconfigured: The relay rejects the key/);
});

test('no relay configured and OASA unreachable', async () => {
    const r = await run(world({ oasa: () => netError('ECONNRESET') }), { env: { CONTACT_EMAIL: 'me@example.com' } });
    assert.equal(r.summary.status, 'fail');
    assert.match(r.summary.text, /no relay, so live times are down/);
    assert.equal(r.checks.find(c => c.title === 'Relay fallback').status, 'warn');
});

test('no internet at all', async () => {
    const r = await run(world({ internet: () => netError('ENETUNREACH'), oasa: () => netError('ENETUNREACH'), relay: () => netError('ENETUNREACH'), portal: () => netError('ENETUNREACH') }),
        { dnsLookup: async () => { throw Object.assign(new Error('x'), { code: 'EAI_AGAIN' }); } });
    assert.match(r.summary.text, /can't reach the internet at all.*contact Mediahost/);
});

test('data and running-app problems are reported', async () => {
    const appStatus = {
        at: NOW - 30_000,
        routes: [{ name: 'direct', resting: true, restUntil: NOW + 300_000, failuresInARow: 0, lastOk: NOW - 900_000, lastError: { at: NOW - 60_000, message: 'HTTP 403' } }],
    };
    const r = await run(world(), { dataDir: dataDir({ hoursAgo: 72, failed: 'feed changed' }), appStatus });
    const find = t => r.checks.find(c => c.title.startsWith(t));
    assert.equal(find('Last data build').status, 'warn');
    assert.match(find('rail.json').detail, /feed changed.*previous version is still served/);
    assert.match(find('Route: direct').detail, /Resting until 2026-10-03 12:05 UTC.*HTTP 403/);
    // OASA answers now, but the app hasn't noticed yet
    assert.match(r.summary.text, /reachable again.*within 10 minutes/);
});

test('requests over the OASA budget or over a visitor\'s limit are reported', async () => {
    const find = (r, t) => r.checks.find(c => c.title === t);
    const usage = createUsage({ now: () => NOW });
    const quiet = await run(world(), { appStatus: { at: NOW, routes: [], usage: usage.status() } });
    assert.equal(find(quiet, 'Request budget').status, 'ok');
    assert.equal(find(quiet, 'Visitor limit'), undefined);

    for (let i = 0; i < 4; i++) usage.dropped('arrivals-refresh');
    usage.limited();
    usage.limited();
    const busy = await run(world(), { appStatus: { at: NOW, routes: [], usage: usage.status() } });
    assert.match(find(busy, 'Request budget').detail, /^4 requests .* 2\/s budget/);
    assert.equal(find(busy, 'Request budget').status, 'warn');
    assert.match(find(busy, 'Visitor limit').detail, /^2 requests .* more than 30 new stops/);
});

test('the collector\'s skipped turns aren\'t requests someone lost: no budget warning, said in the usage line', async () => {
    const find = (r, t) => r.checks.find(c => c.title === t);
    const usage = createUsage({ now: () => NOW });
    usage.request('collector');
    usage.dropped('collector');
    usage.dropped('collector');
    usage.passes(3);
    const r = await run(world(), { appStatus: { at: NOW, routes: [], usage: usage.status() } });
    assert.equal(find(r, 'Request budget').status, 'ok');
    const line = r.checks.find(c => c.group === 'Use of OASA' && c.title === 'Today so far').detail;
    assert.match(line, /^1 requests \(.*0 route tests, 1 for the collector\);/);
    assert.match(line, /the collector skipped 2 turns while others waited; 3 buses seen passing a stop/);
    assert.doesNotMatch(line, /dropped/);
    assert.doesNotMatch(line, /bus positions/, 'none asked: not said');
});

test('the Trip page\'s bus positions (decision 91) said in the usage line, as requests of their own', async () => {
    const usage = createUsage({ now: () => NOW });
    usage.request('arrivals-refresh');
    usage.request('bus-positions');
    usage.request('bus-positions');
    const r = await run(world(), { appStatus: { at: NOW, routes: [], usage: usage.status() } });
    const line = r.checks.find(c => c.group === 'Use of OASA' && c.title === 'Today so far').detail;
    assert.match(line, /^3 requests \(0 first looks at a stop, 1 refreshes, 0 route names, 0 route tests, 2 for bus positions\);/);
});

test('what the running app asked of OASA, and how it answered: the past hour and today so far', async () => {
    let t = NOW;
    const usage = createUsage({ now: () => t });
    // A first look at a stop, answered in 0.3 s; a refresh the home relay failed after 3 s,
    // so the older answer was served; two answers from the cache
    usage.request('arrivals-new');
    usage.call('home relay', true, 300);
    usage.answer('10361', 'oasa');
    usage.request('arrivals-refresh');
    usage.call('home relay', false, 3000);
    usage.answer('10362', 'old');
    usage.answer('10361', 'cache');
    usage.answer('10363', 'cache');
    usage.waited(2500);
    t += 60_000;
    const { checks } = await run(world(), { appStatus: { at: t, routes: [], usage: usage.status() } });
    const of = title => checks.find(c => c.group === 'Use of OASA' && c.title === title);
    assert.equal(of('Past hour').status, 'info');
    assert.equal(of('Past hour').detail, '2 requests (1 first looks at a stop, 1 refreshes, 0 route names, 0 route tests); '
        + '50% of 4 stop answers from the cache; 3 different stops, at most 3 in one minute (about 60 can be kept fresh); '
        + 'longest wait for a slot 2.5 s; waited over 2 s in 1 minutes; OASA failed for 1 stop answers (1 served older arrivals)');
    assert.equal(of('Past hour, home relay').detail, '1 answers, 1 failed; half under 500 ms, 95% under 4 s');
    assert.equal(of('Today so far').detail, of('Past hour').detail);
    // Before the app had counted anything (a status file from before), nothing
    assert.equal((await run(world(), { appStatus: { at: t, routes: [] } })).checks.find(c => c.group === 'Use of OASA'), undefined);
});

test('the bus network\'s last fetch: how far a stopped one got, as a bar; a finished one, in a line', async () => {
    const network = async lastFetch => (await run(world(), { dataDir: dataDir({ lastFetch }) })).checks.find(c => c.title === 'Bus network from OASA');
    const at = '2026-10-20T08:20:00.000Z';
    const error = 'route 3923: HTTP 502: Upstream error: The operation was aborted due to timeout (4 tries)';

    const stopped = await network({ at, ok: false, seconds: 1580, error, lines: { done: 470, total: 470 }, stops: { done: 812, total: 1203 } });
    assert.equal(stopped.status, 'warn');
    assert.equal(stopped.detail, `The fetch at 2026-10-20 08:20 UTC stopped after 26 min, with 812 of 1203 routes' stops: ${error}. They're saved: the next build asks only for the other 391. Meanwhile the last network is used.`);
    assert.deepEqual(stopped.progress, { done: 812, total: 1203, label: 'Routes\' stops fetched' });
    assert.match(stopped.hint, /Restart the app.*"\[data\] OASA" lines/);

    const early = await network({ at, ok: false, seconds: 130, error: 'line Α10: HTTP 502 (4 tries)', lines: { done: 120, total: 470 } });
    assert.match(early.detail, /with the routes of 120 of 470 lines, before any route's stops: line Α10: HTTP 502 \(4 tries\)\. The next build starts again/);
    assert.deepEqual(early.progress, { done: 120, total: 470, label: 'Lines\' routes fetched' });

    const start = await network({ at, ok: false, seconds: 100, error: 'the lines: HTTP 502 (4 tries)' });
    assert.equal(start.detail, 'The fetch at 2026-10-20 08:20 UTC stopped at the start: the lines: HTTP 502 (4 tries). Meanwhile the last network is used.');
    assert.equal(start.progress, undefined);

    const done = await network({ at, ok: true, seconds: 700, lines: { done: 470, total: 470 }, stops: { done: 170, total: 170 } });
    assert.equal(done.status, 'ok');
    assert.equal(done.detail, 'Fetched 2026-10-20 08:20 UTC in 12 min: 470 lines, 170 routes\' stops asked for (the rest were less than a week old)');
    assert.equal(done.progress, undefined);

    // Never fetched: nothing to say (the bus files' own rows say if they're missing)
    assert.equal(await network(null), undefined);
});

test('the bus schedules\' last fetch: a finished one in a line, a stopped one with how far it got', async () => {
    const schedules = async lastSchedules => (await run(world(), { dataDir: dataDir({ lastSchedules }) })).checks.find(c => c.title === 'Bus schedules from OASA');
    const at = '2026-12-03T02:40:00.000Z';
    const done = await schedules({ at, ok: true, seconds: 280, requests: 271, codes: { done: 68, total: 68 } });
    assert.deepEqual([done.status, done.detail, done.progress], ['ok', 'Fetched 2026-12-03 02:40 UTC in 5 min: 68 line codes\' schedules, 271 requests (the rest were less than a week old)', undefined]);

    const error = 'line code 1020\'s schedule for day type 60: HTTP 502 (4 tries)';
    const stopped = await schedules({ at, ok: false, seconds: 130, error, requests: 90, codes: { done: 20, total: 68 } });
    assert.equal(stopped.status, 'warn');
    assert.equal(stopped.detail, `The fetch at 2026-12-03 02:40 UTC stopped after 2 min, with 20 of 68 line codes' schedules: ${error}. They're saved: the next build asks only for the rest. Meanwhile the kept schedules are used, and the August feed's for a line with none.`);
    assert.deepEqual(stopped.progress, { done: 20, total: 68, label: 'Line codes\' schedules fetched' });
    assert.match(stopped.hint, /04:30 build.*"\[data\] OASA" lines/);

    // Stopped before it knew which: no bar
    assert.equal((await schedules({ at, ok: false, seconds: 40, error: 'today\'s day type: HTTP 502 (4 tries)' })).progress, undefined);
    assert.equal(await schedules(null), undefined);
});

test('the suburban railway: the days of trains kept, how the last fetch went, and when there are none for today', async () => {
    const row = async more => (await run(world(), { dataDir: dataDir(more) })).checks.find(c => c.title === 'Suburban railway');
    const fetch = { at: '2026-10-03T01:30:00.000Z', today: '20261003', ok: true, seconds: 52, boards: { done: 6, total: 6 }, fetched: '2026-10-03T01:30:00.000Z' };
    const week = ['2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07'];
    // Before the first fetch: nothing to say
    assert.equal(await row({}), undefined);
    const fine = await row({ trainDates: week, railwayFetch: fetch });
    assert.deepEqual([fine.status, fine.detail], ['ok', 'Fetched 2026-10-03 01:30 UTC: 5 days of trains from today on']);
    const failed = { ...fetch, ok: false, error: 'the board for 2026-10-04: HTTP 502 (4 tries)' };
    const kept = await row({ trainDates: week, railwayFetch: failed });
    assert.deepEqual([kept.status, kept.detail], ['warn', 'The fetch at 2026-10-03 01:30 UTC failed: the board for 2026-10-04: HTTP 502 (4 tries). 5 days of trains from today on are kept, from earlier fetches.']);
    const gone = await row({ trainDates: ['2026-09-27', '2026-09-28'], railwayFetch: failed });
    assert.equal(gone.status, 'fail');
    assert.equal(gone.detail, 'No trains for today, so the Trip page leaves the railway out. Last fetch 2026-10-03 01:30 UTC, failed: the board for 2026-10-04: HTTP 502 (4 tries).');
    assert.match(gone.hint, /"\[data\] railway\.gov\.gr" lines/);
});

test('the metro timetable: how long it runs, and once its last day has passed, that it ended', async () => {
    const row = async validTo => (await run(world(), { dataDir: dataDir({ validTo }) })).checks.find(c => c.title === 'Metro timetable');
    assert.deepEqual([(await row('2026-10-31')).status, (await row('2026-10-31')).detail], ['ok', 'Runs until 2026-10-31 (in 28 days)']);
    assert.deepEqual([(await row('2026-10-06')).status, (await row('2026-10-06')).detail], ['warn', 'Ends on 2026-10-06 (in 3 days), and no newer one has been published yet']);
    assert.deepEqual([(await row('2026-10-01')).status, (await row('2026-10-01')).detail], ['warn', 'Ended on 2026-10-01, and no newer one has been published yet']);
});

test('STASY\'s timetables: the copy the pages use, and what went wrong with the last fetch', async () => {
    const row = async stasy => (await run(world(), { dataDir: dataDir({ stasy }) })).checks.find(c => c.title === 'STASY timetables');
    const at = '2026-10-15T02:30:00.000Z';

    const fine = await row(STASY_OK);
    assert.equal(fine.status, 'ok');
    assert.equal(fine.detail, 'The station pages use STASY\'s first and last trains from 2026-10-01, fetched 2026-10-01 02:30 UTC (home relay). Next fetch from 2026-10-15.');

    const changed = await row({ last: { at, ok: false, unreadable: true, error: 'M3: unknown column "ΤΕΛΕΥΤΑΙΟ (ΚΑΘΗΜΕΡΙΝΕΣ)"' }, fetched: '2026-10-01' });
    assert.equal(changed.status, 'fail');
    assert.match(changed.detail, /^STASY's pages changed: the fetch at 2026-10-15 02:30 UTC couldn't read them \(M3: unknown column .*\)\. The station pages use STASY's first and last trains from 2026-10-01\.$/);
    assert.match(changed.hint, /server\/data\/stasy\.js.*"stasy" names/);

    const failed = await row({ last: { at, ok: false, error: 'direct: HTTP 403; home relay: HTTP 400' }, fetched: null });
    assert.equal(failed.status, 'warn');
    assert.match(failed.detail, /^The fetch at 2026-10-15 02:30 UTC failed: direct: HTTP 403; home relay: HTTP 400\. The station pages use the GTFS's first and last trains/);
    assert.match(failed.hint, /relay rows above/);

    assert.match((await row({ fetched: null })).detail, /^Not fetched yet\./);

    // A copy over 45 days old (server/data/status.js, as /api/health judges it)
    const stale = await row({ last: { at: '2026-08-01T02:30:00.000Z', ok: true, route: 'home relay' }, fetched: '2026-08-01' });
    assert.equal(stale.status, 'warn');
    assert.equal(stale.detail, 'The station pages use STASY\'s first and last trains from 2026-08-01, a copy over 45 days old (63 days).');

    const partly = await row({ ...STASY_OK, warnings: ['positions.json: no exits for M1/kifisia/moschato', 'STASY M3: unknown station "ΝΕΟΣ ΣΤΑΘΜΟΣ"; its first and last trains come from the GTFS'] });
    assert.equal(partly.status, 'warn');
    assert.match(partly.detail, /from 2026-10-01, except: STASY M3: unknown station "ΝΕΟΣ ΣΤΑΘΜΟΣ"; its first and last trains come from the GTFS$/);
});

test('the diagnostics page draws a check\'s progress as a labelled bar with its numbers', async () => {
    const { progressBar } = await browserModule('admin/client/progress.js');
    assert.equal(String(progressBar({ done: 812, total: 1203, label: 'Routes\' stops fetched' })),
        '<div class="diag-progress"><progress max="1203" value="812" aria-label="Routes&#39; stops fetched"></progress><span>812 / 1203</span></div>');
});

test('formatReport lists the summary, every check and its hint', async () => {
    const text = formatReport(await run(world(), { env: {} }));
    assert.match(text, /^Wayhop diagnostics, 2026-10-03T12:00:00\.000Z\n\n\[ OK \]/);
    assert.match(text, /\[WARN\] Contact email: CONTACT_EMAIL is not set\n {9}→ Set it in \.env/);
});

// What actually happened on the German server in October 2026
test('server abroad and relay running abroad: the geo-block is named', async () => {
    const r = await run(world({
        internet: () => new Response('ip=157.90.210.32\nloc=DE\n'),
        oasa: () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }),
        relay: (h, url) => h['X-Relay-Key'] !== 'k' ? new Response('Unauthorized', { status: 401 })
            : url.includes('act=whereami') ? json({ colo: 'FRA', loc: 'DE' })
                : new Response('Upstream error: The operation was aborted due to timeout', { status: 502 }),
    }));
    assert.equal(r.summary.status, 'fail');
    assert.match(r.summary.text, /accept connections only from Greece again\. This server is in DE and the relay runs in FRA \(DE\)/);
    assert.match(r.checks.find(c => c.title.startsWith('OASA live API')).detail, /accept connections only from Greece again, and this server is in DE/);
    assert.equal(r.checks.find(c => c.title === 'Relay location').status, 'warn');
});

test('server abroad but relay in Greece: working as intended', async () => {
    const r = await run(world({
        internet: () => new Response('ip=157.90.210.32\nloc=DE\n'),
        oasa: () => Object.assign(new Error('timeout'), { name: 'TimeoutError' }),
    }));
    assert.equal(r.summary.status, 'ok');
    assert.match(r.summary.text, /through the relay \(ATH, GR\)\. Working as intended/);
    assert.equal(r.checks.find(c => c.title === 'Relay location').detail, 'Its requests come from GR (nearest Cloudflare data centre: ATH)');
});

test('an older relay without whereami is reported, not treated as a failure', async () => {
    const r = await run(world({
        relay: (h, url) => h['X-Relay-Key'] !== 'k' ? new Response('Unauthorized', { status: 401 })
            : url.includes('act=whereami') ? new Response('Bad request', { status: 400 }) : json([]),
    }));
    assert.equal(r.summary.status, 'ok');
    assert.equal(r.checks.find(c => c.title === 'Relay location').status, 'info');
});

// ── Two relays: the Cloudflare Worker, then the home relay ──────────────────

const HOME = 'https://home.example/';
const BOTH = { ...ENV, OASA_HOME_RELAY_URL: HOME, OASA_HOME_RELAY_KEY: 'h' };

// The world above, plus a home relay; requests to it are answered by `home`
function withHome(home, overrides = {}) {
    const base = world(overrides);
    return async (url, init = {}) => {
        if (!url.startsWith(HOME)) return base(url, init);
        const answer = await home(init.headers ?? {}, url);
        if (answer instanceof Error) throw answer;
        return answer;
    };
}
const homeUp = (h, url) => h['X-Relay-Key'] !== 'h' ? new Response('Unauthorized', { status: 401 })
    : url.includes('act=whereami') ? json({ colo: 'ATH', loc: 'GR' }) : json([]);
// Production from October to November 2026: the server and the Worker are outside Greece
const abroad = {
    internet: () => new Response('ip=157.90.210.32\nloc=DE\n'),
    oasa: () => Object.assign(new Error('timeout'), { name: 'TimeoutError' }),
    relay: (h, url) => h['X-Relay-Key'] !== 'k' ? new Response('Unauthorized', { status: 401 })
        : url.includes('act=whereami') ? json({ colo: 'FRA', loc: 'DE' })
            : new Response('Upstream error: The operation was aborted due to timeout', { status: 502 }),
};

test('both relays are configured and checked, each under its own name', async () => {
    const r = await run(withHome(homeUp), { env: BOTH });
    for (const title of ['Relay fallback', 'Home relay fallback', 'Relay with your key', 'Home relay with your key', 'Home relay location']) {
        assert.equal(r.checks.find(c => c.title === title)?.status, 'ok', title);
    }
});

test('server and Worker blocked, home relay working: as intended, and the Worker is only information', async () => {
    const r = await run(withHome(homeUp, abroad), { env: BOTH });
    assert.equal(r.summary.status, 'ok');
    assert.match(r.summary.text, /go through the home relay \(ATH, GR\)\. Working as intended/);
    const worker = r.checks.find(c => c.title === 'Relay with your key');
    assert.equal(worker.status, 'info');
    assert.match(worker.hint, /the home relay carries the traffic/);
    assert.equal(r.checks.find(c => c.title === 'Relay location').status, 'info');
});

test('server and Worker blocked, home relay down: live times are down and the hint points at home', async () => {
    const r = await run(withHome(() => netError('UND_ERR_CONNECT_TIMEOUT'), abroad), { env: BOTH });
    assert.equal(r.summary.status, 'fail');
    assert.match(r.summary.text, /nor the home relay \(no answer.*\) can be reached.*DDNS name/);
    assert.equal(r.checks.find(c => c.title === 'Relay with your key').status, 'fail');
});

test('home relay in Greece can\'t reach OASA either: OASA is down', async () => {
    const r = await run(withHome((h, url) => url.includes('act=whereami') ? json({ colo: 'ATH', loc: 'GR' })
        : new Response('Upstream error: timeout', { status: 502 }), abroad), { env: BOTH });
    assert.match(r.summary.text, /through the home relay, so OASA itself is most likely down/);
});

test('a wrong home relay key is named', async () => {
    const r = await run(withHome(homeUp, abroad), { env: { ...BOTH, OASA_HOME_RELAY_KEY: 'wrong' } });
    assert.match(r.summary.text, /home relay is misconfigured: The home relay rejects the key\. OASA_HOME_RELAY_KEY in \.env/);
});

test('a home relay without its key is reported, and the Worker still works', async () => {
    const r = await run(world(), { env: { ...ENV, OASA_HOME_RELAY_URL: HOME } });
    assert.equal(r.checks.find(c => c.title === 'Home relay fallback').status, 'fail');
    assert.match(r.checks.find(c => c.title === 'Home relay fallback').detail, /Only OASA_HOME_RELAY_URL is set/);
    assert.equal(r.checks.find(c => c.title === 'Relay fallback').status, 'ok');
});

test('STASY\'s airport timetable: the weekly check, and the airport trains the build added or wants checked', async () => {
    const rows = async (airportCheck, warnings = []) => (await run(world(), { dataDir: dataDir({ airportCheck, stasy: { ...STASY_OK, warnings } }) })).checks
        .filter(c => /airport/i.test(c.title)).map(c => ({ title: c.title, status: c.status, detail: c.detail }));
    const checked = '2026-10-14T02:30:00.000Z';

    assert.deepEqual(await rows(null), [{ title: 'STASY airport timetable', status: 'info', detail: 'Not checked yet: the nightly build checks it once a week' }]);
    assert.deepEqual(await rows({ at: checked, checked, changes: [], route: 'home relay' }, ['M3/doukissis: STASY\'s airport timetable adds trains the GTFS doesn\'t have, or has only part of: 22:18 (every day)']), [
        { title: 'STASY airport timetable', status: 'ok', detail: 'Unchanged, checked 2026-10-14 02:30 UTC (home relay). Next check from 2026-10-21.' },
        { title: 'Airport trains in the timetable', status: 'info', detail: 'M3/doukissis: STASY\'s airport timetable adds trains the GTFS doesn\'t have, or has only part of: 22:18 (every day)' },
    ]);
    assert.deepEqual(await rows({ at: checked, checked, changes: ['M3/doukissis\'s PDF changed: x.pdf', 'a new one'] }), [
        { title: 'STASY airport timetable', status: 'fail', detail: 'Changed since airport.json, checked 2026-10-14 02:30 UTC: M3/doukissis\'s PDF changed: x.pdf · a new one' },
    ]);
    // Not checked for over 21 days (server/data/status.js, as /api/health judges it)
    assert.deepEqual(await rows({ at: '2026-09-01T02:30:00.000Z', checked: '2026-09-01T02:30:00.000Z', changes: [], route: 'home relay' }), [
        { title: 'STASY airport timetable', status: 'warn', detail: 'Last checked 2026-09-01 02:30 UTC, over 21 days ago (32 days)' },
    ]);
    assert.deepEqual(await rows({ at: '2026-10-21T02:30:00.000Z', checked, changes: [], error: 'home relay: HTTP 400' }), [
        { title: 'STASY airport timetable', status: 'warn', detail: 'The check at 2026-10-21 02:30 UTC failed: home relay: HTTP 400. Last checked 2026-10-14 02:30 UTC: unchanged' },
    ]);
});

test('the rail data\'s nightly checks: problems fail, notes are shown for a look', async () => {
    const rows = async checks => (await run(world(), { dataDir: dataDir({ stasy: { ...STASY_OK, checks } }) })).checks
        .filter(c => ['Rail data checks', 'Where the GTFS and STASY differ'].includes(c.title)).map(c => [c.title, c.status, c.detail]);
    // From before the checks: nothing to show
    assert.deepEqual(await rows(undefined), []);
    assert.deepEqual(await rows({ problems: [], notes: [] }), [['Rail data checks', 'ok', 'Every stop has STASY\'s first and last trains, so depot runs are left out']]);
    assert.deepEqual(await rows({ problems: ['p1', 'p2'], notes: ['n1', 'n2'] }), [
        ['Rail data checks', 'fail', 'p1 · p2'],
        ['Where the GTFS and STASY differ', 'info', 'n1 · n2'],
    ]);
});

test('the last build\'s log: how it ended, where a running one is, and where one stopped without a word', async () => {
    const line = (min, pid, message, rss = 150) => `${new Date(NOW + min * 60_000).toISOString()}  pid ${pid}  ${rss === null ? '' : `rss ${rss} MB  heap 60 MB  `}${message}\n`;
    const withLog = (text, lock = null) => {
        const dir = dataDir();
        if (text === null) rmSync(join(dir, 'local', 'build.log'));
        else {
            writeFileSync(join(dir, 'local', 'build.log'), text);
        }
        if (lock !== null) writeFileSync(join(dir, '.build.lock'), String(lock));
        return dir;
    };
    const row = async (dir, now = NOW) => (await run(world(), { dataDir: dir, now: () => now })).checks.find(c => c.title === 'Last build\'s log');

    assert.equal((await row(withLog(null))).status, 'info');

    const done = await row(withLog(line(-20, 5, 'Build started') + line(-19, 5, 'Step: rail.json', 600) + line(-15, 5, 'Ended: done after 300 s, most memory 607 MB')));
    assert.equal(done.status, 'ok');
    assert.equal(done.detail, 'Started 2026-10-03 11:40 UTC (process 5); ended: done after 300 s, most memory 607 MB');

    const running = await row(withLog(line(-20, 5, 'Build started') + line(-19, 5, 'Step: OASA\'s bus network', 300) + line(-18, 5, 'Still running', 320), 5));
    assert.equal(running.status, 'info');
    assert.equal(running.detail, 'Started 2026-10-03 11:40 UTC (process 5), running for 20 min, at OASA\'s bus network; most memory seen 320 MB');

    const silent = await row(withLog(line(-90, 5, 'Build started') + line(-89, 5, 'Step: rail.json', 600) + line(-60, 5, 'Still running', 610)));
    assert.equal(silent.status, 'warn');
    assert.equal(silent.detail, 'Started 2026-10-03 10:30 UTC (process 5); stopped without a word 30 min in, at rail.json, last line at 2026-10-03 11:00 UTC; most memory seen 610 MB');

    const killed = await row(withLog(line(-90, 5, 'Build started') + line(-89, 5, 'Step: rail.json', 600) + line(-30, 5, 'Ended: stopped by SIGKILL (seen by the server)', null)));
    assert.equal(killed.status, 'warn');
    assert.equal(killed.detail, 'Started 2026-10-03 10:30 UTC (process 5); ended: stopped by SIGKILL (seen by the server); most memory seen 600 MB');
    assert.match(killed.hint, /at rail\.json then/);
});
