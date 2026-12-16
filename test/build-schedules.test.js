import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBusSchedules, daysOf, kindOf, routeHours, timedShares } from '../server/data/build-schedules.js';
import { fetchNetwork } from '../server/data/oasa-network.js';
import { dayTypesOf } from '../server/data/oasa-schedules.js';
import { checkOutput } from '../server/data/check-output.js';
import { fakeOasa } from './fixtures/network.js';

// bus-schedules.json, the line pages' times (server/data/build-schedules.js,
// decisions 86 and 99): OASA's schedules on today's lines, the August feed's
// where OASA has none, on each line's own days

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

// The fake network's stops are evenly spaced, 10000 to 10009
const codes = (...stops) => stops.map(i => String(10000 + i));
// A route's shares where the feed doesn't time it: by how far along each stop is
const even = n => Array.from({ length: n }, (_, i) => Math.round(i / (n - 1) * 1000));

test('OASA\'s trips by direction and the line\'s own days, each with its ride and its way; the others by the feed', async () => {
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
        schema: 3, today: null,
        lines: [
            // There, the night route via 10002 ("[22:00-06:00]") takes the
            // trips leaving before 06:00; at 06:00, the route itself
            { line: '040', mode: 'bus', from: 'oasa', at: '2026-12-03', days: [[1, 2, 3, 4, 5], [6], [0]], directions: [
                { ways: [
                    { route: '3922', stops: codes(0, 1, 2, 3, 4, 5, 6, 7, 8, 9), share: even(10) },
                    { route: '3924', stops: codes(0, 2, 9), share: [0, 222, 1000], hours: [[1320, 360]] },
                ], trips: [[[290, 45, 1], [300, 45, 1]], [[360, 40, 0]], []] },
                { ways: [{ route: '3923', stops: codes(9, 8, 7, 6, 5, 4, 3, 2, 1, 0), share: even(10) }], trips: [[[310, 42, 0]], [], []] },
            ] },
            // Circular: one direction, OASA's trips back left out; no buses
            // on Saturday and Sunday alike
            { line: '830', mode: 'bus', from: 'oasa', at: '2026-12-03', days: [[1, 2, 3, 4, 5], [6, 0]], directions: [
                { ways: [{ route: '6038', stops: codes(8, 9, 8), share: [0, 500, 1000] }], trips: [[[420, 35, 0], [1450, 30, 0]], []] },
            ] },
            // The feed's Wednesday a day of its own; shared out as the feed's trip is
            { line: 'Α10', mode: 'trolley', from: 'feed', at: '2026-08-06', days: [[1, 2, 4, 5], [3], [6], [0]], directions: [
                { ways: [{ route: '6052', stops: codes(7, 6, 5), share: [0, 500, 1000] }], trips: [[[480, 2, 0]], [[420, 2, 0]], [[540, 2, 0]], []] },
                { ways: [{ route: '6051', stops: codes(5, 6, 7), share: even(3) }], trips: [[], [], [], []] },
            ] },
        ],
    });
    assert.deepEqual(warnings, ['2 lines timed by OASA\'s schedules, 1 by the August feed']);
});

test('a line\'s other codes count on the direction most of their stops are on; OASA\'s notes are ways of their own', async () => {
    const net = await network();
    // Another code of the 040's that runs nowhere near it
    net.lines.push({ code: '2000', line: '040', name: { el: 'ΑΛΛΟΥ', en: 'ELSEWHERE' } });
    net.routes[2000] = [{ code: '7000', type: '1', name: { el: 'ΑΛΛΟΥ', en: 'ELSEWHERE' } }];
    net.stops[7000] = { at: AT, stops: [20001, 20002].map((code, i) => ({ code: String(code), el: 'Χ', en: 'X', lat: 38 + i / 100, lng: 23.8 })) };
    const note = 'ΤΟ ΔΡΟΜΟΛΟΓΙΟ ΕΚΤΕΛΕΙΤΑΙ ΑΠΟ ΣΤΑΣΗ 6.';
    const { data, warnings } = buildBusSchedules(net, {
        fetched: AT, today: null,
        codes: {
            1020: { at: AT, days: [WEEKDAY], trips: { 54: [[[400, 410]], [[500, 510], [520, 530, note]]] } },
            // The Α10's short working (1446): its route back (10006 to 10008) is along the line's back (10005 to 10007)
            1446: { at: AT, days: [WEEKDAY, SATURDAY], trips: { 54: [[], [[420, 425]]], 59: [[], [[600, 605]]] } },
            2000: { at: AT, days: [WEEKDAY], trips: { 54: [[[700, 720]], []] } },
        },
    }, null, '20261203');
    assert.deepEqual(checkOutput('bus-schedules.json', data), []);
    const a10 = data.lines.find(l => l.line === 'Α10');
    assert.equal(a10.from, 'oasa');
    assert.deepEqual(a10.directions[1], {
        // Numbered as their trips first come: the line's own code's, then the short working's
        ways: [
            { route: '6051', stops: codes(5, 6, 7), share: even(3) },
            { route: '6051', stops: codes(5, 6, 7), share: even(3), note },
            { route: '3690', stops: codes(6, 7, 8), share: even(3) },
        ],
        trips: [[[420, 5, 2], [500, 10, 0], [520, 10, 1]], [[600, 5, 2]], []],
    });
    assert.deepEqual(a10.days, [[1, 2, 3, 4, 5], [6], [0]]);
    assert.deepEqual(a10.directions[0].trips[0], [[400, 10, 0]]);
    // The 040's other code is left out, and said; the 040's own code has no
    // schedule fetched, so it has no times
    assert.equal(data.lines.find(l => l.line === '040'), undefined);
    assert.ok(warnings.includes('1 routes of another line code along neither direction of their line, left out: 040 7000'), warnings.join('\n'));
});

test('another code\'s route that runs on past the line counts on the direction it shares stops with, in order, however few of its own; one sharing a single stop is left out (decision 99)', async () => {
    const net = await network();
    /** @param {string} code @param {string} route @param {string[]} stops */
    const otherCode = (code, route, stops) => {
        net.lines.push({ code, line: 'Α10', name: { el: 'ΠΕΡΑ ΑΠΟ ΤΗ ΓΡΑΜΜΗ', en: 'PAST THE LINE' } });
        net.routes[code] = [{ code: route, type: '1', name: { el: 'Α10 [ΕΩΣ ΑΚΑΔΗΜΙΑ]', en: 'A10 [TO AKADIMIA]' } }];
        net.stops[route] = { at: AT, stops: stops.map((stop, i) => ({ code: stop, el: 'Χ', en: 'X', lat: 37.98 + i / 1000, lng: 23.73 })) };
    };
    // On along the line's back (10005, 10006), then four stops of its own,
    // as the 164's one bus a day runs on to Akadimia: 2 of its 6 stops the line's
    otherCode('2001', '7001', ['10005', '10006', '20011', '20012', '20013', '20014']);
    // One stop of the line's, then elsewhere
    otherCode('2002', '7002', ['10005', '20021', '20022']);
    const { data, warnings } = buildBusSchedules(net, {
        fetched: AT, today: null,
        codes: {
            1020: { at: AT, days: [WEEKDAY], trips: { 54: [[[400, 410]], [[500, 510]]] } },
            2001: { at: AT, days: [WEEKDAY], trips: { 54: [[[450, 470]], []] } },
            2002: { at: AT, days: [WEEKDAY], trips: { 54: [[[460, 470]], []] } },
        },
    }, null, '20261203');
    assert.deepEqual(checkOutput('bus-schedules.json', data), []);
    const back = /** @type {NonNullable<typeof data.lines[number]>} */ (data.lines.find(l => l.line === 'Α10')).directions[1];
    const past = back.ways.findIndex(way => way.route === '7001');
    assert.deepEqual(back.ways[past].stops, ['10005', '10006', '20011', '20012', '20013', '20014'], 'on the line\'s back, all its stops its way\'s');
    assert.deepEqual(back.trips[0], [[450, 20, past], [500, 10, 0]], 'its bus among the line\'s, at the stops it shares');
    assert.ok(!back.ways.some(way => way.route === '7002'));
    assert.ok(warnings.includes('1 routes of another line code along neither direction of their line, left out: Α10 7002'), warnings.join('\n'));
});

test('a line timed by the feed takes its other codes\' trips from the feed too, each on its own route', async () => {
    const week = { ...WEEK, routes: [...WEEK.routes, {
        line: 'Α10', mode: 'trolley', stops: ['10006', '10007', '10008'], profiles: [[0, 120, 180]],
        patterns: [[[30_000, 0]]], days: [0, 0, 0, 0, 0, 0, 0],
    }] };
    const { data } = buildBusSchedules(await network(), null, week, '20261203');
    const a10 = data.lines.find(l => l.line === 'Α10');
    assert.equal(a10.from, 'feed');
    assert.deepEqual(a10.directions[1].ways[1], { route: '3690', stops: codes(6, 7, 8), share: [0, 667, 1000] });
    // Every day back, the line's days by its trips there
    assert.deepEqual(a10.days, [[1, 2, 4, 5], [3], [6], [0]]);
    assert.deepEqual(a10.directions[1].trips, [[[500, 3, 1]], [[500, 3, 1]], [[500, 3, 1]], [[500, 3, 1]]]);
});

test('a ride\'s share to each stop: the feed\'s trips on the route over the week, with the rides we measured', async () => {
    const route = (profiles, patterns, days) => ({ line: 'Α10', mode: 'trolley', code: '6052', stops: codes(7, 6, 5), profiles, patterns, days });
    // One profile all week
    assert.deepEqual(timedShares([route([[0, 60, 120]], [[[0, 0]]], [0, 0, 0, 0, 0, 0, 0])]), new Map([['6052', [0, 500, 1000]]]));
    // Two, one on six days with a trip each, the other on Sundays: 6 to 1
    assert.deepEqual(timedShares([route([[0, 30, 120], [0, 100, 120]], [[[0, 1]], [[0, 0]]], [0, 1, 1, 1, 1, 1, 1])]).get('6052'), [0, Math.round((6 * 250 + 833.3) / 7), 1000]);
    // The rides measured between two stops weigh in, as the trip search's do
    const net = await network();
    const rides = { rides: [{ route: '6052', line: 'Α10', from: '10007', to: '10006', times: Object.fromEntries(
        Array.from({ length: 24 }, (_, h) => [`wd ${h}`, [5, 300, 360]])) }] };
    const [line] = buildBusSchedules(net, null, WEEK, '20261203', rides).data.lines.filter(l => l.line === 'Α10');
    // 300 s to 10006 (measured), then the feed's 60 s on to 10005: weekdays' trips only
    assert.deepEqual(line.directions[0].ways[0].share, [0, Math.round((5 * 300 / 360 + 1 * 0.5) / 6 * 1000), 1000]);
    // Its trips stay as planned: the measured rides only share them out
    assert.deepEqual(line.directions[0].trips, [[[480, 2, 0]], [[420, 2, 0]], [[540, 2, 0]], []]);
});

test('the hours a route\'s name says it runs, but not a route for some days of the week', () => {
    // As OASA named them on 3 December 2026
    assert.deepEqual(routeHours('ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ [22:00-06:00]'), [[1320, 360]]);
    assert.deepEqual(routeHours('ΣΤ. ΚΑΤΕΧΑΚΗ - ΠΟΛΥΤΕXNΕΙΟΥΠΟΛΗ [19:00 ΕΩΣ ΛΗΞΗ]'), [[1140, 270]]);
    assert.deepEqual(routeHours('ΣΤ. ΔΑΦΝΗ - ΠΕΙΡΑΙΑΣ [20:30 - ΛΗΞΗ]'), [[1230, 270]]);
    assert.deepEqual(routeHours('ΣΤ.Δ.ΠΛΑΚΕΝΤΙΑΣ - ΓΛ.ΝΕΡΑ - ΣΤ.ΠΡΟΑΣΤ.ΚΟΡΩΠΙ [22:00 ΕΩΣ ΛΗΞΗ ΩΡΑΡΙΟΥ]'), [[1320, 270]]);
    assert.deepEqual(routeHours('ACHARNAI - K.MYLOS - ST.KATO PATHSIA [FROM 20:00]'), [[1200, 270]]);
    assert.deepEqual(routeHours('ΠΕΙΡΑΙΑΣ - ΑΕΡ/ΝΑΣ ΑΘΗΝΩΝ [EXPRESS]-[20:00-04:30 ΑΠΟ ΠΛ.ΚΑΡΑΪΣΚΑΚΗ]'), [[1200, 270]]);
    assert.deepEqual(routeHours('ΠΕΙΡΑΙΑΣ - ΑΝΩ ΓΛΥΦΑΔΑ [Προσωρινή λόγω έργων 07:30-15:30]'), [[450, 930]]);
    // Some days only: the hours can't tell its trips from the others'
    for (const name of [
        'ΠΕΙΡΑΙΑΣ - ΑΙΓΑΛΕΩ [ΕΝΑΛΛΑΚΤΙΚΗ ΛΟΓΩ ΛΑΪΚΗΣ ΚΑΘΕ ΠΕΜΠΤΗ 05:00-17:00]',
        'ΜΟΥΣΕΙΟ - ΕΛΛΗΝΟΡΩΣΩΝ [Εναλλακτική λόγω έργων κάθε Σάββατο 07:30-11:00]',
        'ΚΡΑΤ. ΝΙΚΑΙΑΣ - ΑΓ. ΣΟΦΙΑ - ΑΓ. ΒΑΣΙΛΕΙΟΣ [ΔΕ-ΠΕ 20:00-23:59 ΠΑ-ΚΥ 18:00-23:59]',
        'ΣΤΑΘΜΟΣ ΚΗΦΙΣΙΑΣ - ΑΔΑΜΕΣ Β [Εναλλακτική λόγω λαϊκης κάθε τρίτη [06:00-16:00]',
        'ΝΕΑΠΟΛΗ - ΜΕΤΡΟ ΑΙΓΑΛΕΩ [ΕΝΑΛΛΑΚΤΙΚΗ ΛΟΓΩ ΛΑΪΚΗΣ ΚΑΘΕ ΣΑΒΒΑΤΟ ΕΩΣ 17:00]',
    ]) assert.equal(routeHours(name), null, name);
    // No hours
    assert.equal(routeHours('ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ'), null);
    assert.equal(routeHours('ΣΥΝΤΑΓΜΑ - ΑΕΡΟΛ. ΑΘΗΝΩΝ [EXPRESS]'), null);
});

// As OASA named them in the fetch of 10 December 2026: the 811's market day
// (its own Wednesday, and Monday, Tuesday, Thursday and Friday), the 831's
// (Monday, and Tuesday to Friday), and the trolleys' weekday that the 724 has
// beside its own
const NOT_WEDNESDAY = day('61', 'ΧΕΙΜΕΡΙΝΟ ΔΕ, ΤΡ, ΠΕ, ΠΑ', 'WINTER MONDAY,TUESDAY,THURSDAY,FRIDAY');
const WEDNESDAY = day('63', 'ΧΕΙΜΕΡΙΝΟ ΤΕΤΑΡΤΗ', 'WINTER WEDNESDAY');
const MONDAY = day('65', 'ΧΕΙΜΕΡΙΝΟ ΔΕΥΤΕΡΑ', 'WINTER MONDAY');
const TUE_FRI = day('67', 'ΧΕΙΜΕΡΙΝΟ ΤΡ, ΤΕ, ΠΕ, ΠΑ', 'WINTER TUESDAY,WEDNESDAY,THURSDAY,FRIDAY');
const TROLLEY_WEEKDAY = day('70', 'ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝH', 'WINTER DAILY');
const NEWER_WEEKDAY = day('157', 'ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝΗ', 'WINTER DAILY');

/** @param {Record<string, { days: { code: string, el: string, en: string }[], trips: Record<string, [number, number, string?][][]> }>} codes */
const buildWith = async codes => buildBusSchedules(await network(), {
    fetched: AT, today: null,
    codes: Object.fromEntries(Object.entries(codes).map(([code, line]) => [code, { at: AT, ...line }])),
}, null, '20261203');
// A line's trips in a direction, as [start, ride], by its own days, each
// named by its days of the week from Monday (0: Sunday): '1234', '5', '60'
const tripsOf = ({ data }, line, direction = 0) => {
    const found = data.lines.find(l => l.line === line);
    return Object.fromEntries(found.days.map((days, d) => [days.join(''), found.directions[direction].trips[d].map(([start, ride]) => [start, ride])]));
};

test('a day\'s buses are those of every day type running on it, added up', async () => {
    // The 750's, as OASA ran them on 10 December 2026: Monday to Thursday's
    // and Monday to Friday's three more trips (it showed those three alone);
    // a trip in both once, with OASA's note
    const note = 'ΤΟ ΔΡΟΜΟΛΟΓΙΟ ΕΚΤΕΛΕΙΤΑΙ ΑΠΟ ΣΤΑΣΗ 6.';
    const the750 = await buildWith({ 938: { days: [WEEKDAY, MON_THU, FRIDAY, SATURDAY, SUNDAY], trips: {
        54: [[[965, 1025, note], [1070, 1130]], [[1005, 1060]]],
        113: [[[400, 440], [600, 640], [965, 1025]], [[410, 450]]],
        58: [[[985, 1045]], []], 59: [[[420, 460]], []], 60: [[[480, 520]], []],
    } } });
    assert.deepEqual(tripsOf(the750, '040'), {
        1234: [[400, 40], [600, 40], [965, 60], [1070, 60]], 5: [[965, 60], [985, 60], [1070, 60]], 6: [[420, 40]], 0: [[480, 40]],
    });
    assert.deepEqual(tripsOf(the750, '040', 1)[1234], [[410, 40], [1005, 55]]);
    const there = the750.data.lines[0].directions[0];
    assert.equal(there.ways[there.trips[0].find(([start]) => start === 965)[2]].note, note);

    // The 142's: Monday to Saturday both the weekday and Saturday, so no
    // buses on Sunday (it was Sunday's by "EXCEPT SUNDAY")
    assert.deepEqual(tripsOf(await buildWith({ 938: { days: [MON_SAT], trips: { 64: [[[300, 340]], []] } } }), '040'),
        { 123456: [[300, 40]], 0: [] });
    // All days, and Sunday's own on Sundays too
    assert.deepEqual(tripsOf(await buildWith({ 938: { days: [ALL, SUNDAY], trips: { 61: [[[300, 340]], []], 60: [[[330, 370]], []] } } }), '040'),
        { 123456: [[300, 40]], 0: [[300, 40], [330, 40]] });
});

test('a line\'s own days: the days of the week with the very same buses, every direction\'s and code\'s, together', async () => {
    // The 811's: its own code runs all day but on Wednesdays, the market's,
    // when it runs from 16:15 and the detour (here the Α10's short working,
    // 1446) runs the morning: a day of its own (before decision 99 it
    // showed the other weekdays' on Wednesday)
    const the811 = await buildWith({
        1020: { days: [NOT_WEDNESDAY, WEDNESDAY, SATURDAY], trips: { 61: [[], [[330, 360], [975, 1005]]], 63: [[], [[975, 1005]]], 59: [[], [[420, 450]]] } },
        1446: { days: [WEDNESDAY], trips: { 63: [[], [[330, 335]]] } },
    });
    assert.deepEqual(tripsOf(the811, 'Α10', 1), { 1245: [[330, 30], [975, 30]], 3: [[330, 5], [975, 30]], 6: [[420, 30]], 0: [] });
    // In the order of the week from Monday
    assert.deepEqual(the811.data.lines[0].days, [[1, 2, 4, 5], [3], [6], [0]]);
    assert.ok(!the811.warnings.some(warning => /weekday/i.test(warning)), the811.warnings.join('\n'));

    // The 831's: Monday's own, Tuesday to Friday's, and a weekend with no buses
    const the831 = await buildWith({ 938: { days: [MONDAY, TUE_FRI], trips: { 65: [[[1045, 1085]], []], 67: [[[300, 340], [1045, 1085]], []] } } });
    assert.deepEqual(tripsOf(the831, '040'), { 1: [[1045, 40]], 2345: [[300, 40], [1045, 40]], 60: [] });

    // The 051's Friday, with more buses; and days in twos
    const the051 = await buildWith({ 938: { days: [MON_THU, FRIDAY], trips: { 113: [[[300, 340]], []], 58: [[[310, 350]], []] } } });
    assert.deepEqual(tripsOf(the051, '040'), { 1234: [[300, 40]], 5: [[310, 40]], 60: [] });
    const halves = await buildWith({ 938: { days: [day('80', 'ΔΕΥΤΕΡΑ - ΤΡΙΤΗ'), day('81', 'ΤΕΤΑΡΤΗ - ΠΕΜΠΤΗ'), FRIDAY], trips: {
        80: [[[300, 340]], []], 81: [[[310, 350]], []], 58: [[[320, 360]], []],
    } } });
    assert.deepEqual(tripsOf(halves, '040'), { 12: [[300, 40]], 34: [[310, 40]], 5: [[320, 40]], 60: [] });
    // The same buses there but not back: days of their own
    const back = await buildWith({ 938: { days: [WEEKDAY, FRIDAY], trips: { 54: [[[300, 340]], []], 58: [[], [[400, 440]]] } } });
    assert.deepEqual(back.data.lines[0].days, [[1, 2, 3, 4], [5], [6, 0]]);
    assert.deepEqual(tripsOf(back, '040', 1), { 1234: [], 5: [[400, 40]], 60: [] });
});

test('of two day types for the same days only the newer runs; one whose days can\'t be told is said', async () => {
    // The 724's: the trolleys' weekday (70) beside its own (157), which OASA
    // ran on 10 December 2026; the higher code either way round
    for (const days of [[TROLLEY_WEEKDAY, NEWER_WEEKDAY], [NEWER_WEEKDAY, TROLLEY_WEEKDAY]]) {
        const { data, warnings } = await buildWith({ 938: { days: [...days, day('72', 'ΑΡΓΙΕΣ')], trips: {
            70: [[[300, 340], [330, 370]], []],
            157: [[[310, 350]], [[400, 440]]],
            72: [[[500, 540]], []],
        } } });
        assert.deepEqual(data.lines.map(l => l.line), ['040']);
        // (before 06:00: the night route's)
        assert.deepEqual(data.lines[0].directions[0].trips[0], [[310, 40, 1]]);
        assert.deepEqual(warnings, [
            '1 lines timed by OASA\'s schedules, 0 by the August feed',
            '2 lines with no times, left out: 830, Α10',
            'OASA\'s day types not understood, left out: ΑΡΓΙΕΣ (040)',
            'OASA\'s day types for the same days as a newer one, left out: ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝH (040)',
        ]);
    }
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
