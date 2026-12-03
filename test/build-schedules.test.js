import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBusSchedules, kindOf } from '../server/data/build-schedules.js';
import { fetchNetwork } from '../server/data/oasa-network.js';
import { dayTypesOf } from '../server/data/oasa-schedules.js';
import { checkOutput } from '../server/data/check-output.js';
import { fakeOasa } from './fixtures/network.js';

// bus-schedules.json, the line pages' times (server/data/build-schedules.js,
// decision 86): OASA's schedules on today's lines, the August feed's where
// OASA has none

const T0 = Date.parse('2026-12-03T02:40:00Z');
const quiet = () => {};
// The fake network: the 040 (938) both ways, the Α10 (1020, and a short
// working 1446) both ways, the 830 (1648) circular
const network = async () => (await fetchNetwork({ request: fakeOasa({ stops: 10 }).request, now: () => T0, sleep: async () => {}, log: quiet })).network;

const day = (code, el, en = '') => ({ code, el, en });
const WEEKDAY = day('54', 'ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝΗ', 'WINTER DAILY');
const SATURDAY = day('59', 'ΧΕΙΜΕΡΙΝΟ ΣΑΒΒΑΤΟ', 'WINTER SATURDAY');
const SUNDAY = day('60', 'ΧΕΙΜΕΡΙΝO ΚΥΡΙΑΚΗ', 'WINTER SUNDAY');
// Fetched late on 2 December UTC: 3 December in Athens
const AT = '2026-12-02T23:30:00.000Z';

// The feed's week: the Α10 from Larissis (6052), at 07:00 on a Wednesday,
// 08:00 on other weekdays, 09:00 on Saturdays, none on Sundays; 3 stops, 2' apart
const WEEK = {
    schema: 1, feed: { modified: '2026-08-06', validFrom: '2026-08-03', validTo: '2026-08-24' },
    routes: [{
        line: 'Α10', mode: 'trolley', stops: ['10007', '10006', '10005'], profiles: [[0, 60, 120]],
        patterns: [[], [[28_800, 0]], [[25_200, 0]], [[32_400, 0]]], days: [0, 1, 1, 2, 1, 1, 3],
    }],
};

test('a day type\'s kind, by its name in either language', () => {
    assert.equal(kindOf(WEEKDAY), 'weekday');
    assert.equal(kindOf(SATURDAY), 'saturday');
    assert.equal(kindOf(SUNDAY), 'sunday');
    assert.equal(kindOf(day('70', 'ΘΕΡΙΝΟ ΣΑΒΒΑΤΟ')), 'saturday');
    assert.equal(kindOf(day('71', '', 'SUMMER SUNDAY')), 'sunday');
    assert.equal(kindOf(day('72', 'ΑΡΓΙΕΣ', 'HOLIDAYS')), null);
    // As OASA answers them
    assert.deepEqual(dayTypesOf([{ sdc_descr: 'ΧΕΙΜΕΡΙΝΟ  ΚΑΘΗΜΕΡΙΝΗ ', sdc_descr_eng: 'WINTER DAILY', sdc_code: 54, '': '0' }, { sdc_descr: 'X', sdc_code: null }], 'test'), [WEEKDAY]);
    assert.deepEqual(dayTypesOf(null, 'test'), []);
});

test('OASA\'s trips by direction and kind of day, each with its ride; the others by the feed', async () => {
    const schedules = {
        fetched: AT, today: null,
        codes: {
            938: { at: AT, days: [WEEKDAY, SATURDAY, SUNDAY], trips: {
                54: [[[300, 345], [290, 335]], [[310, 352]]],
                59: [[[360, 400]], []],
                60: [[], []],
            } },
            // Day types, but no trips: the feed's
            1020: { at: AT, days: [WEEKDAY], trips: { 54: [[], []] } },
            1648: { at: AT, days: [WEEKDAY], trips: { 54: [[[420, 455], [1450, 1480]], [[999, 1000]]] } },
        },
    };
    const { data, warnings } = buildBusSchedules(await network(), schedules, WEEK, '20261203');
    assert.deepEqual(checkOutput('bus-schedules.json', data), []);
    assert.deepEqual(data, {
        schema: 1, today: null,
        lines: [
            { line: '040', mode: 'bus', from: 'oasa', at: '2026-12-03', directions: [
                { weekday: [[290, 45], [300, 45]], saturday: [[360, 40]], sunday: [] },
                { weekday: [[310, 42]], saturday: [], sunday: [] },
            ] },
            // Circular: one direction, OASA's trips back left out
            { line: '830', mode: 'bus', from: 'oasa', at: '2026-12-03', directions: [{ weekday: [[420, 35], [1450, 30]], saturday: [], sunday: [] }] },
            // A Wednesday for a weekday
            { line: 'Α10', mode: 'trolley', from: 'feed', at: '2026-08-06', directions: [
                { weekday: [[420, 2]], saturday: [[540, 2]], sunday: [] },
                { weekday: [], saturday: [], sunday: [] },
            ] },
        ],
    });
    assert.deepEqual(warnings, ['2 lines timed by OASA\'s schedules, 1 by the August feed']);
});

test('a day type of no kind is left out and said; of two of a kind, the one with more trips', async () => {
    const friday = day('70', 'ΚΑΘΗΜΕΡΙΝΗ ΠΑΡΑΣΚΕΥΗΣ', 'FRIDAY');
    const schedules = {
        fetched: AT, today: null,
        codes: { 938: { at: AT, days: [friday, WEEKDAY, day('72', 'ΑΡΓΙΕΣ')], trips: {
            70: [[[300, 340]], []],
            54: [[[300, 340], [330, 370]], [[400, 440]]],
            72: [[[500, 540]], []],
        } } },
    };
    const { data, warnings } = buildBusSchedules(await network(), schedules, null, '20261203');
    assert.deepEqual(data.lines.map(l => l.line), ['040']);
    assert.deepEqual(data.lines[0].directions[0].weekday, [[300, 40], [330, 40]]);
    assert.deepEqual(warnings, [
        '1 lines timed by OASA\'s schedules, 0 by the August feed',
        '2 lines with no times, left out: 830, Α10',
        'OASA\'s day types not read: ΑΡΓΙΕΣ, ΚΑΘΗΜΕΡΙΝΗ ΠΑΡΑΣΚΕΥΗΣ',
    ]);
});

test('today\'s kind of day is OASA\'s, said this morning by the 040\'s day types', async () => {
    const net = await network();
    const schedules = date => ({
        fetched: AT, today: { date, code: '938', day: '60' },
        codes: { 938: { at: AT, days: [WEEKDAY, SUNDAY], trips: { 54: [[[300, 340]], []], 60: [[], []] } } },
    });
    // A Thursday that OASA runs as a Sunday
    assert.deepEqual(buildBusSchedules(net, schedules('2026-12-03'), WEEK, '20261203').data.today, { date: '2026-12-03', day: 'sunday' });
    // Yesterday's say isn't today's
    assert.equal(buildBusSchedules(net, schedules('2026-12-02'), WEEK, '20261203').data.today, null);
    // A day type the 040 doesn't list
    const odd = schedules('2026-12-03');
    odd.today.day = '99';
    assert.equal(buildBusSchedules(net, odd, WEEK, '20261203').data.today, null);
});

test('no network, or no line with times from either, builds nothing', async () => {
    assert.throws(() => buildBusSchedules(null, null, WEEK, '20261203'), /no bus network from OASA yet/);
    const net = await network();
    assert.throws(() => buildBusSchedules(net, null, null, '20261203'), /no line has times, from OASA or the feed/);
});
