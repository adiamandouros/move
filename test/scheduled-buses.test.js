import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { callsByStop, createScheduled, MOST_EACH, scheduledAt, WITHIN_MINUTES } from '../server/oasa/scheduled.js';

// A stop's buses not on their way yet, by the timetable (decision 87;
// server/oasa/scheduled.js): what /api/arrivals sends beside OASA's buses

const way = (route, stops) => ({ route, stops, share: stops.map((_, i) => Math.round(i / (stops.length - 1) * 1000)) });
// A line both ways over stops A B C D, a ride of 30' each way; a short
// working there from B (4198); on weekdays buses leave every 10' from 12:00
// (720); on its Saturdays and Sundays, one an hour
const LINE = {
    line: '040', mode: 'bus', from: 'oasa', at: '2026-10-21', days: [[1, 2, 3, 4, 5], [6, 0]],
    directions: [
        { ways: [way('3922', ['A', 'B', 'C', 'D']), way('4198', ['B', 'C', 'D'])],
            trips: [[[700, 30, 0], [710, 30, 0], [720, 30, 0], [725, 20, 1], [730, 30, 0], [740, 30, 0], [790, 30, 0]], [[730, 30, 0]]] },
        { ways: [way('3923', ['D', 'C', 'B', 'A'])], trips: [[[715, 30, 0], [745, 30, 0]], []] },
    ],
};
const NAMES = { lines: [{ line: '040', name: { el: 'Π - Σ', en: 'P - S' }, directions: [
    { to: { el: 'Δ', en: 'D' }, route: '3922', stops: ['A', 'B', 'C', 'D'] },
    { to: { el: 'Α', en: 'A' }, route: '3923', stops: ['D', 'C', 'B', 'A'] },
] }] };
const calls = callsByStop({ schema: 3, today: null, lines: [LINE] }, NAMES);
// On a Wednesday (3), or another day of the week
const at = (code, now, live = [], weekday = 3) => scheduledAt(calls.get(code) ?? [], weekday, now, live).map(s => `${s.line}>${s.to?.en} ${s.route} ${s.minutes}`);

test('the agreed numbers', () => {
    assert.equal(WITHIN_MINUTES, 60);
    assert.equal(MOST_EACH, 2);
});

test('a stop\'s buses not yet left their first stop, within the hour, two a direction, the soonest first', () => {
    // At A at 12:00 (720): the 12:00 is leaving now; the 12:10 next; the
    // 12:20 a third (two a direction); the 3923's back end there (it ends)
    assert.deepEqual(at('A', 720), ['040>D 3922 0', '040>D 3922 10']);
    // At C, two thirds of the way: the short working leaving B at 12:05,
    // half its ride on (15'), then the 12:00 leaving A now (20'); the 11:50
    // and 11:40 left A already, so they're OASA's to show. Back, D's 12:15
    // left before noon: its 12:45, a third of the ride on (35')
    assert.deepEqual(at('C', 720), ['040>D 4198 15', '040>D 3922 20', '040>A 3923 35']);
    // A bus due later than the hour isn't offered: at D at 11:20, the 11:55
    // back is, the 12:25 not; nor is anything of the way there, which ends at D
    assert.deepEqual(at('D', 680), ['040>A 3923 35']);
    // None at a stop no line calls at
    assert.deepEqual(at('Z', 720), []);
});

test('a line and direction OASA shows a bus for has none by the timetable', () => {
    // A bus of the way's route, or of the line on a route we don't know, this way
    assert.deepEqual(at('C', 720, [{ line: '040', route: '3922' }]), ['040>A 3923 35']);
    assert.deepEqual(at('C', 720, [{ line: '040', route: '9999' }]), []);
    // A bus of the other direction's route leaves this one's
    assert.deepEqual(at('C', 720, [{ line: '040', route: '3923' }]), ['040>D 4198 15', '040>D 3922 20']);
    // Another line's bus changes nothing
    assert.deepEqual(at('C', 720, [{ line: '550', route: '2951' }]), at('C', 720));
});

test('the buses of the line\'s own day that today is (decision 99)', () => {
    // Its Saturday and Sunday: one an hour, at A at 12:00 the 12:10
    assert.deepEqual(at('A', 720, [], 6), ['040>D 3922 10']);
    assert.deepEqual(at('A', 720, [], 0), ['040>D 3922 10']);
    assert.deepEqual(at('A', 720, [], 1), at('A', 720));
});

// A deploy's code can come before the build that makes the file in its shape
test('a schedules file from before a line\'s own days has weekdays, Saturday and Sunday; one from before ways offers none', () => {
    const [there, back] = LINE.directions;
    const old = { ...LINE, directions: [there, back].map(({ ways, trips }) => ({ ways, weekday: trips[0], saturday: trips[1], sunday: [] })) };
    delete old.days;
    const before = callsByStop({ schema: 2, today: null, lines: [old] }, NAMES);
    // (A is called at both ways)
    assert.deepEqual(before.get('A')?.map(call => call.days), [[[1, 2, 3, 4, 5], [6], [0]], [[1, 2, 3, 4, 5], [6], [0]]]);
    const atBefore = (weekday) => scheduledAt(before.get('A') ?? [], weekday, 720, []).map(s => s.minutes);
    assert.deepEqual([atBefore(3), atBefore(6), atBefore(0)], [[0, 10], [10], []]);
    assert.equal(callsByStop({ schema: 1, today: null, lines: [{ ...old, directions: [{ weekday: [[700, 30]], saturday: [], sunday: [] }] }] }, NAMES).size, 0);
});

test('from the build\'s files: the Χ95 at its second stop on a Wednesday at noon, the 040 at its first', () => {
    const files = { schedulesFile: new URL('./browser/data/bus-schedules.json', import.meta.url).pathname, linesFile: new URL('./browser/data/bus-lines.json', import.meta.url).pathname };
    const scheduled = createScheduled(files);
    const noon = new Date('2026-10-21T12:00:00+03:00');
    assert.deepEqual(scheduled.at('60589', [{ line: '3', route: '1' }], noon).map(s => [s.line, s.to?.en, s.minutes]), [['Χ95', 'AEROL. ATHINON', 3], ['Χ95', 'AEROL. ATHINON', 15]]);
    assert.deepEqual(scheduled.at('10183', [], noon).map(s => [s.line, s.to?.en, s.route]), [['040', 'SYNTAGMA', '3922'], ['040', 'SYNTAGMA', '3922']]);
    assert.deepEqual(scheduled.at('10183', [{ line: '040', route: '3922' }], noon), []);
    // No file yet: none
    assert.deepEqual(createScheduled({ schedulesFile: '/nowhere/bus-schedules.json', linesFile: files.linesFile }).at('10183', [], noon), []);
    assert.ok(readFileSync(files.schedulesFile).length);
});
