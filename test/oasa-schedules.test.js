import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { PACE_MS, RETRY_WAITS_MS, requestsFile } from '../server/data/oasa-network.js';
import {
    DAILY_LINE, NIGHTS, SCHEDULES_MAX_AGE_MS, SCHEDULE_MAX_AGE_MS,
    dayOf, dueTonight, fetchSchedules, lastSchedulesFile, liveSchedules, minutes, noteOf, tripsOf,
} from '../server/data/oasa-schedules.js';
import { readJson } from '../server/files.js';
import { fakeOasa } from './fixtures/network.js';
import { tempDir } from './fixtures/gtfs.js';

// OASA's bus schedules for the line pages (server/data/oasa-schedules.js,
// decision 86), and how gently they're asked: the numbers agreed on 2026-12-03

const DAY = 86_400_000;
const T0 = Date.parse('2026-12-03T02:40:00Z');
const TODAY = '2026-12-03';
const CODES = ['938', '1020', '1446', '1648', '999'];
const noWait = async () => {};
const quiet = () => {};
// The fake network's lines, for liveSchedules
const network = { fetched: new Date(T0).toISOString(), lines: CODES.map(code => ({ code, line: code === '938' ? '040' : code, name: { el: '', en: '' } })), routes: {}, stops: {} };

test('the agreed numbers', () => {
    assert.equal(PACE_MS, 1000);
    assert.deepEqual(RETRY_WAITS_MS, [10_000, 30_000, 60_000]);
    assert.equal(SCHEDULES_MAX_AGE_MS, 20 * 3_600_000);
    assert.equal(SCHEDULE_MAX_AGE_MS, 7 * DAY);
    assert.equal(NIGHTS, 7);
    assert.equal(DAILY_LINE, '040');
});

test('OASA\'s times are minutes after the day\'s midnight, past it after 1440', () => {
    assert.equal(minutes('1900-01-01 05:00:00'), 300);
    assert.equal(minutes('1900-01-01 23:40:00'), 1420);
    assert.equal(minutes('1900-01-02 00:25:00'), 1465);
    for (const odd of [null, undefined, '', '05:00', '2026-12-03 05:00:00', '1900-01-03 00:10:00']) assert.equal(minutes(odd), null, String(odd));
});

test('a schedule\'s trips each way once, by when they leave, without another code\'s or a slip\'s', () => {
    const half = (start, end, line = 938) => ({ sde_line1: line, sde_start1: start, sde_end1: end, sde_line2: null, sde_start2: null, sde_end2: null });
    const go = [
        half('1900-01-01 06:00:00', '1900-01-01 06:45:00'),
        half('1900-01-01 05:30:00', '1900-01-01 06:15:00'),
        half('1900-01-01 23:50:00', '1900-01-02 00:30:00'),
        half('1900-01-01 07:00:00', '1900-01-01 07:30:00', 1446),
        // Due a day later, and before it leaves
        half('1900-01-01 02:15:00', '1900-01-02 03:00:00'),
        half('1900-01-01 09:00:00', '1900-01-01 08:00:00'),
    ];
    const come = [{ sde_line1: 938, sde_start1: '1900-01-01 06:00:00', sde_end1: '1900-01-01 06:45:00', sde_line2: 938, sde_start2: '1900-01-01 06:50:00', sde_end2: '1900-01-01 07:35:00' }];
    assert.deepEqual(tripsOf({ go, come }, '938', 'test'), [[[330, 375], [360, 405], [1430, 1470]], [[410, 455]]]);
    assert.deepEqual(tripsOf(null, '938', 'test'), [[], []]);
    assert.deepEqual(tripsOf({ go: [] }, '938', 'test'), [[], []]);
    assert.throws(() => tripsOf({ error: 'x', go: 'no' }, '938', 'the test'), /OASA answered .* for the test/);
    assert.throws(() => tripsOf('nothing', '938', 'the test'), /for the test/);
});

test('a trip keeps OASA\'s note on it, without its asterisks, from either list', () => {
    // As OASA wrote the 021's short working's on 3 December 2026
    const note = '**ΤΟ ΔΡΟΜΟΛΟΓΙΟ ΕΚΤΕΛΕΙΤΑΙ ΑΠΟ ΣΤΑΣΗ ΠΛΑΤΕΙΑ ΓΚΥΖΗ.';
    const round = (descr1, descr2 = null) => ({
        sde_line1: 1574, sde_start1: '1900-01-01 06:00:00', sde_end1: '1900-01-01 06:30:00', sde_descr1: descr1,
        sde_line2: 1574, sde_start2: '1900-01-01 07:00:00', sde_end2: '1900-01-01 07:40:00', sde_descr2: descr2,
    });
    // The round with no note in one list, with it in the other: the note's kept
    assert.deepEqual(tripsOf({ go: [round(null, '  ')], come: [round(note)] }, '1574', 'test'),
        [[[360, 390, 'ΤΟ ΔΡΟΜΟΛΟΓΙΟ ΕΚΤΕΛΕΙΤΑΙ ΑΠΟ ΣΤΑΣΗ ΠΛΑΤΕΙΑ ΓΚΥΖΗ.']], [[420, 460]]]);
    assert.equal(noteOf(null), '');
    assert.equal(noteOf(' * ΜΕΣΩ  ΖΑΠΠΕΙΟΥ '), 'ΜΕΣΩ ΖΑΠΠΕΙΟΥ');
});

test('today\'s day type is the one most of today\'s trips have', () => {
    assert.equal(dayOf({ go: [{ sdc_code: '60' }, { sdc_code: '54' }], come: [{ sdc_code: '60' }] }), '60');
    assert.equal(dayOf({ go: [], come: [] }), null);
    assert.equal(dayOf(null), null);
});

test('a seventh of the line codes a night: the daily line\'s first, then those never fetched, then the oldest over a week', () => {
    const codes = Array.from({ length: 20 }, (_, i) => String(100 + i));
    // 3 a night
    assert.deepEqual(dueTonight(codes, {}, null, T0), ['100', '101', '102']);
    assert.deepEqual(dueTonight(codes, {}, '115', T0), ['115', '100', '101']);
    const at = days => ({ at: new Date(T0 - days * DAY).toISOString(), days: [], trips: {} });
    const kept = Object.fromEntries(codes.map((code, i) => [code, at(i % 9)]));
    // Over a week old: 108 (8 days), 117 (8), 107 (7.0 isn't over), so the two
    assert.deepEqual(dueTonight(codes, kept, '115', T0), ['108', '117']);
    delete kept['104'];
    assert.deepEqual(dueTonight(codes, kept, '115', T0), ['104', '108', '117']);
    // The daily line's own copy is old like the others: no hurry
    assert.deepEqual(dueTonight(codes, { ...kept, 115: at(30) }, '115', T0), ['104', '115', '108']);
});

test('the first night: today\'s day type, the master lines, then each due code\'s day types and schedules, a second apart', async () => {
    const oasa = fakeOasa({ stops: 10 });
    const pauses = [];
    const progress = {};
    const saved = [];
    // 14 codes: 2 a night
    const codes = [...CODES, ...Array.from({ length: 9 }, (_, i) => String(5000 + i))];
    const { schedules, requests } = await fetchSchedules({
        request: oasa.request, codes, dailyCode: '938', today: TODAY, now: () => T0,
        sleep: async ms => { pauses.push(ms); }, log: () => assert.fail('nothing to log'), progress, saved: code => saved.push(code),
    });
    assert.deepEqual(oasa.calls, [
        ['getDailySchedule', { line_code: '938' }],
        ['webGetLinesWithMLInfo', ''],
        ['getScheduleDaysMasterline', '938'],
        ['getSchedLines', { p1: '107', p2: '54', p3: '938' }],
        ['getSchedLines', { p1: '107', p2: '59', p3: '938' }],
        ['getSchedLines', { p1: '107', p2: '60', p3: '938' }],
        ['getScheduleDaysMasterline', '1020'],
        ['getSchedLines', { p1: '5', p2: '54', p3: '1020' }],
        ['getSchedLines', { p1: '5', p2: '60', p3: '1020' }],
    ]);
    assert.equal(requests, 9);
    assert.deepEqual(progress, { requests: 9, codes: { done: 2, total: 2 } });
    // A second before the first (after the network's last) and between each
    assert.deepEqual(pauses, Array(9).fill(PACE_MS));
    assert.deepEqual(saved, ['938', '1020']);

    assert.deepEqual(schedules.today, { date: TODAY, code: '938', day: '54' });
    assert.equal(schedules.fetched, new Date(T0).toISOString());
    assert.deepEqual(Object.keys(schedules.codes), ['938', '1020']);
    const s040 = schedules.codes['938'];
    assert.equal(s040.at, new Date(T0).toISOString());
    assert.deepEqual(s040.days, [
        { code: '54', el: 'ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝΗ', en: 'WINTER DAILY' },
        { code: '59', el: 'ΧΕΙΜΕΡΙΝΟ ΣΑΒΒΑΤΟ', en: 'WINTER SATURDAY' },
        { code: '60', el: 'ΧΕΙΜΕΡΙΝO ΚΥΡΙΑΚΗ', en: 'WINTER SUNDAY' },
    ]);
    // Every 30' from 05:00 to 00:30 there, and one at 04:50; back 45' later,
    // and one at 05:10; the short working's half left to it; each once
    const [there, back] = s040.trips['54'];
    assert.equal(there.length, 41);
    assert.deepEqual(there.slice(0, 2), [[290, 335], [300, 345]]);
    assert.deepEqual(there.at(-1), [1470, 1515]);
    assert.equal(back.length, 41);
    assert.deepEqual(back.slice(0, 2), [[310, 355], [345, 390]]);
    assert.equal(s040.trips['59'][0].length, 20);
    assert.deepEqual(s040.trips['60'], [[], []]);
});

test('a code with no master line asks nothing more, and waits its week like the others', async () => {
    const oasa = fakeOasa({ stops: 10 });
    const { schedules, requests } = await fetchSchedules({ request: oasa.request, codes: ['999'], dailyCode: null, today: TODAY, now: () => T0, sleep: noWait, log: quiet });
    assert.deepEqual(oasa.calls, [['webGetLinesWithMLInfo', '']]);
    assert.equal(requests, 1);
    assert.deepEqual(schedules.codes, { 999: { at: new Date(T0).toISOString(), days: [], trips: {} } });
    assert.equal(schedules.today, null);
});

test('today\'s day type is asked once a day; a night with nothing due asks nothing else', async () => {
    const oasa = fakeOasa({ stops: 10 });
    const fresh = { at: new Date(T0 - DAY).toISOString(), days: [], trips: {} };
    const previous = { today: { date: TODAY, code: '938', day: '60' }, codes: Object.fromEntries(CODES.map(code => [code, fresh])) };
    const first = await fetchSchedules({ request: oasa.request, codes: CODES, dailyCode: '938', today: TODAY, previous, now: () => T0, sleep: noWait, log: quiet });
    assert.equal(first.requests, 0);
    assert.deepEqual(first.schedules.today, previous.today);
    oasa.today('60');
    const next = await fetchSchedules({ request: oasa.request, codes: CODES, dailyCode: '938', today: '2026-12-04', previous, now: () => T0 + DAY, sleep: noWait, log: quiet });
    assert.deepEqual(oasa.calls, [['getDailySchedule', { line_code: '938' }]]);
    assert.deepEqual(next.schedules.today, { date: '2026-12-04', code: '938', day: '60' });
});

test('a line code OASA no longer has is dropped; one not due is kept as it was', async () => {
    const oasa = fakeOasa({ stops: 10 });
    const old = { at: new Date(T0 - 8 * DAY).toISOString(), days: [], trips: {} };
    const recent = { at: new Date(T0 - DAY).toISOString(), days: [{ code: '54', el: '', en: '' }], trips: { 54: [[[300, 340]], []] } };
    const previous = { today: null, codes: { 938: recent, 1020: recent, 1446: recent, 1648: recent, 777: old } };
    const { schedules } = await fetchSchedules({ request: oasa.request, codes: ['938', '1020', '1446', '1648', '999'], dailyCode: null, today: TODAY, previous, now: () => T0, sleep: noWait, log: quiet });
    assert.deepEqual(Object.keys(schedules.codes).sort(), ['1020', '1446', '1648', '938', '999']);
    assert.equal(schedules.codes['938'], recent);
});

test('a failed request is tried again after 10, 30 and 60 seconds, then the fetch stops', async () => {
    const oasa = fakeOasa({ stops: 10 });
    oasa.fail('getSchedLines', { p1: '107', p2: '59', p3: '938' }, { times: 1 });
    const pauses = [];
    const logged = [];
    const { schedules } = await fetchSchedules({ request: oasa.request, codes: ['938'], dailyCode: '938', today: TODAY, now: () => T0, sleep: async ms => { pauses.push(ms); }, log: m => logged.push(m) });
    assert.equal(schedules.codes['938'].trips['59'][0].length, 20);
    assert.deepEqual(logged, ['[data] OASA getSchedLines 107 59 938 (line code 938\'s schedule for day type 59) failed: HTTP 502 — trying again in 10 s']);
    assert.deepEqual(pauses.filter(ms => ms !== PACE_MS), [10_000]);

    oasa.fail('getSchedLines', { p1: '107', p2: '60', p3: '938' });
    pauses.length = 0;
    await assert.rejects(
        fetchSchedules({ request: oasa.request, codes: ['938'], dailyCode: null, today: TODAY, now: () => T0, sleep: async ms => { pauses.push(ms); }, log: quiet }),
        /line code 938's schedule for day type 60: HTTP 502 \(4 tries\)/,
    );
    assert.deepEqual(pauses.filter(ms => ms !== PACE_MS), RETRY_WAITS_MS);
});

test('every line code is fetched within a week, then again a week later', async () => {
    const oasa = fakeOasa({ stops: 10 });
    // 7 codes, so 1 a night
    const codes = [...CODES, '5001', '5002'];
    let previous = null;
    const nights = [];
    for (let night = 0; night < 9; night++) {
        const { schedules } = await fetchSchedules({ request: oasa.request, codes, dailyCode: '938', today: TODAY, previous, now: () => T0 + night * DAY + 60_000, sleep: noWait, log: quiet });
        nights.push(Object.keys(schedules.codes).filter(code => schedules.codes[code] !== previous?.codes[code]));
        previous = schedules;
    }
    assert.deepEqual(nights, [['938'], ['1020'], ['1446'], ['1648'], ['999'], ['5001'], ['5002'], [], ['938']]);
});

test('kept for a day, fetched again after; a fetch that stops keeps the last and picks up where it stopped', async () => {
    const rawDir = tempDir();
    const oasa = fakeOasa({ stops: 10 });
    const logged = [];
    const log = m => logged.push(m);
    // 5 codes: 1 a night
    const first = await liveSchedules({ rawDir, network, today: TODAY, request: oasa.request, now: () => T0, sleep: noWait, log });
    assert.deepEqual(Object.keys(first.schedules.codes), ['938']);
    assert.deepEqual(readJson(join(rawDir, 'oasa', 'schedules.json')), first.schedules);
    assert.deepEqual(readJson(lastSchedulesFile(rawDir)), { at: new Date(T0).toISOString(), ok: true, seconds: 0, requests: 6, codes: { done: 1, total: 1 } });
    assert.match(logged.at(-1), /Fetched bus schedules from OASA: 1 line code\(s\), 6 requests/);
    // Counted for /admin/usage as they're made
    assert.deepEqual(readJson(requestsFile(rawDir)), { '2026-12-03': { schedules: 6 } });

    // A restart the same day reuses it, and so does an offline build or one with no network
    oasa.calls.length = 0;
    for (const options of [{ now: () => T0 + 3_600_000 }, { offline: true, now: () => T0 + DAY }, { network: null, now: () => T0 + DAY }]) {
        const again = await liveSchedules({ rawDir, network, today: TODAY, request: oasa.request, sleep: noWait, log, ...options });
        assert.deepEqual(again.schedules, first.schedules);
    }
    assert.deepEqual(oasa.calls, []);

    // The next night stops at its second code's (the 1020's) Sunday
    const codes = ['938', '1020', '1446', '1648', '999', '5001', '5002', '5003'];
    const wider = { ...network, lines: codes.map(code => ({ code, line: code === '938' ? '040' : code, name: { el: '', en: '' } })) };
    oasa.fail('getSchedLines', { p1: '5', p2: '60', p3: '1020' });
    const failed = await liveSchedules({ rawDir, network: wider, today: '2026-12-04', request: oasa.request, now: () => T0 + DAY, sleep: noWait, log });
    assert.deepEqual(failed.schedules, first.schedules);
    const record = readJson(lastSchedulesFile(rawDir));
    assert.equal(record.ok, false);
    assert.match(record.error, /line code 1020's schedule for day type 60: HTTP 502/);
    assert.deepEqual(record.codes, { done: 0, total: 2 });
    assert.match(logged.at(-1), /Couldn't fetch bus schedules from OASA .* 0 line code\(s\) saved for the next try — using the schedules from/);
    assert.equal(readJson(requestsFile(rawDir))['2026-12-04'].schedules, record.requests);

    // The night after: the same two, and not the 040 again
    oasa.fail('getSchedLines', { p1: '5', p2: '60', p3: '1020' }, { times: 0 });
    oasa.calls.length = 0;
    const next = await liveSchedules({ rawDir, network: wider, today: '2026-12-05', request: oasa.request, now: () => T0 + 2 * DAY, sleep: noWait, log });
    assert.deepEqual(Object.keys(next.schedules.codes).sort(), ['1020', '1446', '938']);
    assert.deepEqual(oasa.calls.filter(([act]) => act === 'getScheduleDaysMasterline').map(([, code]) => code), ['1020', '1446']);
    assert.equal(existsSync(join(rawDir, 'oasa', 'schedules-progress.jsonl')), false);
});

test('a fetch cut off mid-way leaves what it got for the next', async () => {
    const rawDir = tempDir();
    mkdirSync(join(rawDir, 'oasa'), { recursive: true });
    const entry = { at: new Date(T0).toISOString(), days: [{ code: '54', el: '', en: '' }], trips: { 54: [[[300, 340]], []] } };
    writeFileSync(join(rawDir, 'oasa', 'schedules-progress.jsonl'), `${JSON.stringify({ code: '938', ...entry })}\n{"code":"1020","da`);
    const oasa = fakeOasa({ stops: 10 });
    const logged = [];
    const { schedules } = await liveSchedules({ rawDir, network, today: TODAY, request: oasa.request, now: () => T0, sleep: noWait, log: m => logged.push(m) });
    assert.deepEqual(schedules.codes['938'], entry);
    // The 040's is there, so the next due is the 1020
    assert.deepEqual(Object.keys(schedules.codes), ['938', '1020']);
    assert.ok(!oasa.calls.some(([act, p1]) => act === 'getScheduleDaysMasterline' && p1 === '938'));
    assert.match(logged[0], /with 1 line code\(s\) saved by the last try/);
    assert.deepEqual(JSON.parse(readFileSync(join(rawDir, 'oasa', 'schedules.json'), 'utf8')).codes['938'], entry);
});

test('never fetched and unable to: no schedules, and why', async () => {
    const rawDir = tempDir();
    const oasa = fakeOasa({ stops: 10 });
    assert.deepEqual(await liveSchedules({ rawDir, network, today: TODAY, request: null }), { schedules: null, error: 'not fetched yet' });
    oasa.down();
    const { schedules, error } = await liveSchedules({ rawDir, network, today: TODAY, request: oasa.request, now: () => T0, sleep: noWait, log: quiet });
    assert.equal(schedules, null);
    assert.match(error, /today's day type: fake OASA: down \(4 tries\)/);
});
