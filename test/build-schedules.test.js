import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBusSchedules, daysOf, kindOf } from '../server/data/build-schedules.js';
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

// More of OASA's, as it named them on 3 December 2026: the 051's
// (1523) and the 142's (942); and the "all days" seen in that night's fetch
const MON_THU = day('113', 'ΧΕΙΜΕΡΙΝΟ ΔΕΥΤΕΡΑ - ΠΕΜΠΤΗ', 'WINTER MONDAY TO THURSDAY');
const FRIDAY = day('58', 'ΧΕΙΜΕΡΙΝΟ ΠΑΡΑΣΚΕΥΗ', 'WINTER FRIDAY');
const MON_SAT = day('64', 'ΧΕΙΜΕΡΙΝΟ ΔΕ, ΤΡ, ΤΕ, ΠΕ, ΠΑ, ΣΑ', 'WINTER ALL DAYS EXCEPT SUNDAY');
const ALL = day('61', 'ΧΕΙΜΕΡΙΝΟ ΟΛΕΣ');

/** @param {{ el: string, en: string }} type */
const daysSaid = type => [...daysOf(type)].sort();

test('a day type\'s days of the week, by its name, the Greek first', () => {
    assert.deepEqual(daysSaid(WEEKDAY), [1, 2, 3, 4, 5]);
    assert.deepEqual(daysSaid(SATURDAY), [6]);
    assert.deepEqual(daysSaid(SUNDAY), [0]);
    assert.deepEqual(daysSaid(MON_THU), [1, 2, 3, 4]);
    assert.deepEqual(daysSaid(FRIDAY), [5]);
    // "WINTER ALL DAYS EXCEPT SUNDAY" says Sunday, but not as a day it runs
    assert.deepEqual(daysSaid(MON_SAT), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(daysSaid(ALL), [0, 1, 2, 3, 4, 5, 6]);
    // Written otherwise: in English alone, in small letters with accents, across Sunday
    assert.deepEqual(daysSaid(day('1', '', 'WINTER ALL DAYS EXCEPT SUNDAY')), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(daysSaid(day('2', '', 'SUMMER MONDAY TO THURSDAY')), [1, 2, 3, 4]);
    assert.deepEqual(daysSaid(day('3', 'Θερινό Σάββατο – Κυριακή')), [0, 6]);
    assert.deepEqual(daysSaid(day('4', 'ΟΛΕΣ ΕΚΤΟΣ ΚΥΡΙΑΚΗΣ')), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(daysSaid(day('5', 'ΠΑΡΑΣΚΕΥΗ - ΔΕΥΤΕΡΑ')), [0, 1, 5, 6]);
    assert.deepEqual(daysSaid(day('6', 'ΑΡΓΙΕΣ', 'HOLIDAYS')), []);
});

test('a day type\'s kind of day, where all its days are one kind', () => {
    assert.equal(kindOf(WEEKDAY), 'weekday');
    assert.equal(kindOf(SATURDAY), 'saturday');
    assert.equal(kindOf(SUNDAY), 'sunday');
    assert.equal(kindOf(MON_THU), 'weekday');
    assert.equal(kindOf(FRIDAY), 'weekday');
    assert.equal(kindOf(day('70', 'ΘΕΡΙΝΟ ΣΑΒΒΑΤΟ')), 'saturday');
    assert.equal(kindOf(day('71', '', 'SUMMER SUNDAY')), 'sunday');
    // More than one kind, or none
    assert.equal(kindOf(MON_SAT), null);
    assert.equal(kindOf(ALL), null);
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

test('each kind of day takes the day type closest to it that runs on its day; the rest are said', async () => {
    const net = await network();
    /** @param {Record<string, { days: { code: string, el: string, en: string }[], trips: Record<string, [number, number][][]> }>} codes */
    const build = codes => buildBusSchedules(net, {
        fetched: AT, today: null,
        codes: Object.fromEntries(Object.entries(codes).map(([code, line]) => [code, { at: AT, ...line }])),
    }, null, '20261203');
    const the040 = ({ data }) => data.lines.find(l => l.line === '040').directions[0];

    // The 051's: Monday to Thursday the weekday, its Friday left out (the
    // weekday's buses then); the 142's: Monday to Saturday both the weekday
    // and Saturday, so no buses on Sunday (it was Sunday's by "EXCEPT SUNDAY")
    const the051 = build({ 938: { days: [MON_THU, FRIDAY, SATURDAY, SUNDAY], trips: {
        113: [[[300, 340]], []], 58: [[[310, 350]], []], 59: [[[320, 360]], []], 60: [[[330, 370]], []],
    } } });
    assert.deepEqual(the040(the051), { weekday: [[300, 40]], saturday: [[320, 40]], sunday: [[330, 40]] });
    const the142 = build({ 938: { days: [MON_SAT], trips: { 64: [[[300, 340]], []] } } });
    assert.deepEqual(the040(the142), { weekday: [[300, 40]], saturday: [[300, 40]], sunday: [] });

    // All days, for the days with none of their own
    const all = build({ 938: { days: [ALL, SUNDAY], trips: { 61: [[[300, 340]], []], 60: [[[330, 370]], []] } } });
    assert.deepEqual(the040(all), { weekday: [[300, 40]], saturday: [[300, 40]], sunday: [[330, 40]] });

    // Of two the same, the one with more trips; a day type of no days we can
    // tell, and one no kind takes, are said
    const { data, warnings } = build({ 938: { days: [day('70', 'ΚΑΘΗΜΕΡΙΝΗ', 'DAILY'), WEEKDAY, FRIDAY, day('72', 'ΑΡΓΙΕΣ')], trips: {
        70: [[[300, 340]], []],
        54: [[[300, 340], [330, 370]], [[400, 440]]],
        58: [[[310, 350]], []],
        72: [[[500, 540]], []],
    } } });
    assert.deepEqual(data.lines.map(l => l.line), ['040']);
    assert.deepEqual(data.lines[0].directions[0].weekday, [[300, 40], [330, 40]]);
    assert.deepEqual(warnings, [
        '1 lines timed by OASA\'s schedules, 0 by the August feed',
        '2 lines with no times, left out: 830, Α10',
        'OASA\'s day types not understood: ΑΡΓΙΕΣ',
        'OASA\'s day types left out: ΚΑΘΗΜΕΡΙΝΗ, ΧΕΙΜΕΡΙΝΟ ΠΑΡΑΣΚΕΥΗ',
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
    // A Friday of its own is a weekday; all days says no kind
    /** @param {{ code: string, el: string, en: string }} type */
    const runs = type => {
        const said = schedules('2026-12-03');
        said.codes[938].days.push(type);
        said.today.day = type.code;
        return buildBusSchedules(net, said, WEEK, '20261203').data.today;
    };
    assert.deepEqual(runs(FRIDAY), { date: '2026-12-03', day: 'weekday' });
    assert.equal(runs(ALL), null);
});

test('no network, or no line with times from either, builds nothing', async () => {
    assert.throws(() => buildBusSchedules(null, null, WEEK, '20261203'), /no bus network from OASA yet/);
    const net = await network();
    assert.throws(() => buildBusSchedules(net, null, null, '20261203'), /no line has times, from OASA or the feed/);
});
