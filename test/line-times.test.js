import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockOf, hourRows, lineStops, marksOf, middleRides, minutesIn, timesAt, timetableRows, wayWords } from '../public/js/core/line-times.js';
import { LINE_STRINGS } from '../server/pages/bus-lines.js';
import { SHELL_STRINGS, stringGetter } from '../server/pages/i18n.js';

// A bus line's times at its stops (public/js/core/line-times.js, decision
// 86): its stops from every way of a direction, a bus's time at each, and
// the timetable's rows, as the line page's server and script draw them

const s = stringGetter({ ...SHELL_STRINGS.en, ...LINE_STRINGS.en }, 'en');
/** @param {string} route @param {string[]} stops @param {Partial<import('../types/data.js').BusWay>} [extra] */
const way = (route, stops, extra = {}) => ({ route, stops, share: stops.map((_, i) => Math.round(i / (stops.length - 1) * 1000)), ...extra });
const codes = (/** @type {string} */ list) => list.split(' ');
/** @param {import('../public/js/core/line-times.js').LineStop[]} stops */
const listed = stops => stops.map(stop => `${stop.code}${stop.side ? '?' : ''}`).join(' ');

test('a direction\'s stops: its own route\'s, with the stops only some of its buses call at put in where they come', () => {
    // The 040's night route calls at Z before the end; a short working
    // starts off the route at X and joins at C; another runs on past the end
    const ways = [
        way('3922', codes('A B C D E')),
        way('3924', codes('A B C D Z E'), { hours: [[1320, 360]] }),
        way('4198', codes('X C D E')),
        way('5569', codes('C D E F G')),
    ];
    const stops = lineStops({ ways });
    assert.equal(listed(stops), 'A B X? C D Z? E F? G?');
    assert.deepEqual(stops.find(stop => stop.code === 'C').calls, [[0, 2], [1, 2], [2, 1], [3, 0]]);
    assert.deepEqual(stops.find(stop => stop.code === 'Z').calls, [[1, 4]]);
    // Two routes off the route at the same stop: listed once
    assert.equal(listed(lineStops({ ways: [way('1', codes('A B C')), way('2', codes('A Y C')), way('3', codes('A Y C'))] })), 'A Y? B C');
    // Round a loop: the end is the start again, and a way joins at the end's
    const round = lineStops({ ways: [way('2484', codes('K L M K')), way('4199', codes('K L N'))] });
    assert.equal(listed(round), 'K L N? M K');
    // A way along none of it: its stops at the end
    assert.equal(listed(lineStops({ ways: [way('1', codes('A B')), way('2', codes('P Q'))] })), 'A B P? Q?');
});

test('a bus at a stop: its start and its ride\'s share there; worked out (~) after its way\'s first stop, the night at the day\'s end', () => {
    const direction = {
        ways: [{ route: '1', stops: codes('A B C'), share: [0, 250, 1000] }, way('2', codes('B C'))],
        trips: [[[300, 40, 0], [1430, 40, 0], [60, 20, 0], [400, 10, 1]], []],
    };
    const stops = lineStops(direction);
    assert.deepEqual(timesAt(direction, 0, stops[0]), [{ at: 300, way: 0, est: false, leaves: 300 }, { at: 1430, way: 0, est: false, leaves: 1430 }, { at: 1500, way: 0, est: false, leaves: 1500 }]);
    // B: a quarter of the ride in, each with when it left A; the second way leaves from it
    assert.deepEqual(timesAt(direction, 0, stops[1]), [
        { at: 310, way: 0, est: true, leaves: 300 }, { at: 400, way: 1, est: false, leaves: 400 }, { at: 1440, way: 0, est: true, leaves: 1430 }, { at: 1505, way: 0, est: true, leaves: 1500 }]);
    // Another of the line's days, with none; one it doesn't have, none
    assert.deepEqual(timesAt(direction, 1, stops[1]), []);
    assert.deepEqual(timesAt(direction, 2, stops[1]), []);
    // Past midnight, a time before 04:30 is the night's
    assert.equal(clockOf(1505), '01:05');
});

test('how far into the direction each stop is, about: its own route\'s middle ride, and a stop off it from its neighbour', () => {
    const direction = {
        ways: [way('1', codes('A B C')), { route: '2', stops: codes('A B Z C'), share: [0, 400, 700, 1000] }, way('3', codes('X B C'))],
        trips: [[[300, 40, 0], [320, 60, 0], [340, 50, 0], [360, 50, 1], [380, 20, 2]], [[400, 40, 0]], []],
    };
    // Of 40', 60', 50' and another day's 40', the upper middle one
    assert.deepEqual(middleRides(direction), [50, 50, 20]);
    const stops = lineStops(direction);
    assert.equal(listed(stops), 'A X? B Z? C');
    // A 0, B 25' (half of 50'), C 50'; Z: B's 25' and the night route's 15' on; X: B's 25' less its way's 10'
    assert.deepEqual(minutesIn(direction, stops, middleRides(direction)), [0, 15, 25, 40, 50]);
});

test('marks for the buses of more than one way at a stop: none for the direction\'s own route\'s, then *, †, ‡', () => {
    assert.deepEqual([...marksOf([{ at: 1, way: 0, est: false }, { at: 2, way: 0, est: false }])], []);
    assert.deepEqual([...marksOf([{ at: 1, way: 2, est: false }])], [], 'only one way\'s buses: nothing to tell apart');
    assert.deepEqual([...marksOf([{ at: 1, way: 3, est: false }, { at: 2, way: 0, est: false }, { at: 3, way: 1, est: false }])], [[1, '*'], [3, '†']]);
});

test('what a way\'s mark says: its hours, where it starts and ends otherwise, the stops it adds, OASA\'s note', () => {
    const ways = [
        way('3922', codes('A B C D')),
        way('3924', codes('A B Z C D'), { hours: [[1320, 360]] }),
        way('4198', codes('X B C')),
        way('3922', codes('A B C D'), { note: 'ΤΟ ΔΡΟΜΟΛΟΓΙΟ ΕΚΤΕΛΕΙΤΑΙ ΑΠΟ ΣΤΑΣΗ Β.' }),
        way('5000', codes('A P Q R S D')),
    ];
    const names = (/** @type {string} */ code) => `Stop ${code}`;
    assert.deepEqual(ways.slice(1).map((_, i) => wayWords({ ways }, i + 1, names, s)), [
        '22:00-06:00, also via Stop Z',
        'From Stop X, to Stop C',
        'ΤΟ ΔΡΟΜΟΛΟΓΙΟ ΕΚΤΕΛΕΙΤΑΙ ΑΠΟ ΣΤΑΣΗ Β.',
        'Also via Stop P, Stop Q, Stop R and 1 more',
    ]);
});

test('a stop\'s timetable an hour a row: today, the buses gone greyed, the next marked and its hour now; said whole for screen readers', () => {
    const times = [{ at: 545, way: 0, est: true }, { at: 590, way: 1, est: true }, { at: 610, way: 0, est: true }, { at: 1470, way: 0, est: false }];
    const marks = marksOf(times);
    const rows = hourRows(times, marks, 600);
    assert.deepEqual(rows.map(row => [row.hour, row.now, row.buses.map(bus => `${bus.at}${bus.mark}${bus.gone ? ' gone' : ''}${bus.next ? ' next' : ''}`)]), [
        [9, false, ['545 gone', '590* gone']],
        [10, true, ['610 next']],
        [24, false, ['1470']],
    ]);
    assert.deepEqual(hourRows(times, marks, null).map(row => [row.now, row.buses.some(bus => bus.gone || bus.next)]), [[false, false], [false, false], [false, false]]);
    const html = String(timetableRows(rows, new Map([[1, '22:00-06:00, also via Stop Z']]), s));
    assert.match(html, /<li class="tt-row" data-hour="9"><span class="tt-hour" aria-hidden="true">09<\/span>/);
    assert.match(html, /<span class="tt-min tt-gone"><span aria-hidden="true"><span class="tt-about">~<\/span>50<span class="tt-mark">\*<\/span><\/span><span class="sr-only">about 09:50, 22:00-06:00, also via Stop Z, gone<\/span><\/span>/);
    assert.match(html, /<li class="tt-row tt-now" data-hour="10">.*<span class="sr-only">about 10:10, the next<\/span>.*<span class="tt-now-tag">Now<\/span><\/li>/);
    // Past midnight: hour 00, the time leaving said as it is
    assert.match(html, /<li class="tt-row" data-hour="24"><span class="tt-hour" aria-hidden="true">00<\/span><span class="tt-mins"><span class="tt-min"><span aria-hidden="true">30<\/span><span class="sr-only">00:30<\/span>/);
});
