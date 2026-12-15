import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { browserModule } from './support/browser-modules.js';

// My location following the rider on the Trip page (decisions 45 and 60): when the
// trip is planned again from where they are, and, with Plan 7 (agreed 12
// Nov 2026), where each fix puts them on the way they're on
// (tools/trip/client/follow.js). The page's side: test/browser/location.spec.js.

const follow = await browserModule('tools/trip/client/follow.js');
const { MOVED_METRES, REPLAN_MS, replanDue, waySteps, starting, placeOn, stepOf, offDue, leftStart, stillDue, segmentMeters } = follow;

// Syntagma, and about 0.0009° of latitude to 100 m north of it
const SYNTAGMA = { lat: 37.9755, lng: 23.7348 };
const north = (metres, from = SYNTAGMA) => ({ lat: from.lat + metres / 111_195, lng: from.lng });
const east = (metres, from = SYNTAGMA) => ({ lat: from.lat, lng: from.lng + metres / (111_195 * Math.cos(from.lat * Math.PI / 180)) });
const T = 1_000_000;

test('the numbers agreed for OASA: 20 m from where the trip was planned, at most every 2 minutes', () => {
    assert.equal(MOVED_METRES, 20);
    assert.equal(REPLAN_MS, 120_000);
});

test('planned again once the rider is 20 m or more from where it was planned, and 2 minutes or more after', () => {
    const planned = { ...SYNTAGMA, at: T };
    assert.equal(replanDue(planned, north(20), T + REPLAN_MS), true);
    assert.equal(replanDue(planned, north(2_000), T + 10 * REPLAN_MS), true);
    // Not far enough, however long
    assert.equal(replanDue(planned, north(18), T + 10 * REPLAN_MS), false);
    assert.equal(replanDue(planned, SYNTAGMA, T + 10 * REPLAN_MS), false);
    // Far enough, but too soon, however far: a ride doesn't plan it again every second
    assert.equal(replanDue(planned, north(20), T + REPLAN_MS - 1), false);
    assert.equal(replanDue(planned, north(5_000), T + 1_000), false);
});

test('a fix less exact than 20 m must move as far as its accuracy: GPS wandering isn\'t moving', () => {
    const planned = { ...SYNTAGMA, at: T };
    assert.equal(replanDue(planned, { ...north(40), accuracy: 50 }, T + REPLAN_MS), false);
    assert.equal(replanDue(planned, { ...north(50), accuracy: 50 }, T + REPLAN_MS), true);
    assert.equal(replanDue(planned, { ...north(20), accuracy: 8 }, T + REPLAN_MS), true, 'more exact than 20 m: 20 m');
    assert.equal(replanDue(planned, { ...north(20), accuracy: null }, T + REPLAN_MS), true, 'no accuracy given: 20 m');
});

test('the distance is from where it was planned, in any direction', () => {
    const planned = { ...SYNTAGMA, at: T };
    assert.equal(replanDue(planned, east(25), T + REPLAN_MS), true);
    assert.equal(replanDue({ ...north(30), at: T }, north(15), T + REPLAN_MS), false);
});

// ── Following the way (Plan 7) ──────────────────────────────────────────────

test('the numbers agreed 12 Nov 2026 for following a ride, its distances 20 m since 17 Nov', () => {
    assert.equal(follow.ROUGH_METRES, 200);
    assert.equal(follow.NEAR_METRES, 20);
    assert.equal(follow.OFF_METRES, 300);
    assert.equal(follow.OFF_CLOSE_METRES, 100);
    assert.equal(follow.OFF_MS, 60_000);
    assert.equal(follow.GAP_MS, 120_000);
    assert.equal(follow.LEFT_METRES, 20);
    assert.equal(follow.STILL_METRES, 50);
    assert.equal(follow.STILL_MS, 600_000);
});

test('the numbers agreed 10 Dec 2026 for following by speed (decision 92): a walk ends by a fix good to 50 m, off a bus, a trolley or a tram only within 50 m of a stop, faster than walking at 3 m/s', () => {
    assert.equal(follow.EXACT_METRES, 50);
    assert.equal(follow.AT_STOP_METRES, 50);
    assert.deepEqual([2.9, 3, 0, -1, null, undefined, NaN].map(speed => follow.fast({ lat: 0, lng: 0, at: 0, speed })), [false, true, false, null, null, null, null]);
});

test('the number agreed 15 Dec 2026 (decision 94): off a bus, a trolley or a tram 500 m from all of its ride', () => {
    assert.equal(follow.FAR_METRES, 500);
});

test('how far a point is from the straight line between two others, in metres', () => {
    const a = SYNTAGMA;
    const b = north(1_000);
    assert.equal(segmentMeters(north(500), a, b), 0, 'on the line');
    assert.equal(segmentMeters(east(120, north(500)), a, b), 120, 'beside it');
    assert.equal(segmentMeters(north(1_300), a, b), 300, 'past its end: from the end');
    assert.equal(segmentMeters(east(300, north(-400)), a, b), 500, 'before its start: from the start');
    assert.equal(segmentMeters(east(70), a, a), 70, 'a line of no length is its point');
});

// A way of the city's search: 300 m east to the stop, a bus north through 5
// stops 400 m apart (two more past it), 300 m east to the door
const pair = ({ lat, lng }) => [lat, lng];
const BOARD = east(300);
const STOPS = [0, 1, 2, 3, 4].map(i => north(i * 400, BOARD));
const PAST = [5, 6].map(i => north(i * 400, BOARD));
const DOOR = east(300, STOPS[4]);
const bus = { city: true, firstWalk: { minutes: 4, meters: 300 }, lastWalk: { minutes: 4, meters: 300 },
    rides: [{ line: '040', mode: 'bus', along: STOPS.map(pair), past: PAST.map(pair), walkBefore: null }] };
const steps = waySteps(bus, SYNTAGMA, DOOR, null);
const fixAt = (point, at, more = {}) => ({ ...point, at, ...more });
// At the stop a second before `at`, then at `point` moving at 8 m/s: on the
// bus, at `point`'s stop (boarded by speed, decision 92)
const onBus = (point, at, on = steps) => placeOn(on, placeOn(on, starting(), fixAt(BOARD, at - 1_000), at - 1_000), fixAt(point, at, { speed: 8 }), at);

test('a way with a bus as the steps it\'s followed by: the walk, waiting, the ride, the last walk', () => {
    assert.deepEqual(steps, [
        { kind: 'walk', ride: 0, from: SYNTAGMA, to: BOARD },
        { kind: 'wait', ride: 0, at: BOARD },
        { kind: 'ride', ride: 0, points: STOPS, past: PAST, close: true },
        { kind: 'last', from: STOPS[4], to: DOOR },
    ]);
    // Starting at the stop, and getting off at the door: no walks
    const atStops = { ...bus, firstWalk: null, lastWalk: null };
    assert.deepEqual(waySteps(atStops, BOARD, STOPS[4], null).map(step => step.kind), ['wait', 'ride']);
    // A change: the walk between rides is a step; the same stop isn't
    const change = { ...bus, rides: [bus.rides[0], { line: '106', mode: 'bus', along: [pair(STOPS[4]), pair(north(400, STOPS[4]))], past: [], walkBefore: null },
        { line: '136', mode: 'bus', along: [pair(east(200, STOPS[4])), pair(DOOR)], past: [], walkBefore: { minutes: 3, meters: 200 } }] };
    assert.deepEqual(waySteps(change, SYNTAGMA, DOOR, null).map(step => step.kind), ['walk', 'wait', 'ride', 'wait', 'ride', 'walk', 'wait', 'ride', 'last']);
});

test('a metro option as its steps, the stations from rail: the walk to the station, each ride\'s stations, the walk between, the walk to the door', () => {
    const station = (id, point) => [id, { coords: pair(point) }];
    const rail = {
        stations: Object.fromEntries([station('a', BOARD), station('b', STOPS[1]), station('c', STOPS[2]), station('d', STOPS[3]), station('e', STOPS[4]), station('f', east(200, STOPS[4]))]),
        lines: { M1: { directions: { up: { stops: ['a', 'b', 'c', 'd', 'e'].map(id => ({ station: id })) } } }, M2: { directions: { out: { stops: ['f', 'e', 'd'].map(id => ({ station: id })) } } } },
    };
    const metro = { city: false, start: { station: 'a', walk: { minutes: 4 } }, end: { station: 'd', walk: { minutes: 4 } },
        plan: { legs: [{ line: 'M1', dir: 'up', from: 'a', to: 'c', fromIndex: 0, toIndex: 2 }, { line: 'M2', dir: 'out', from: 'f', to: 'd', fromIndex: 0, toIndex: 2 }] } };
    assert.deepEqual(waySteps(metro, SYNTAGMA, DOOR, rail), [
        { kind: 'walk', ride: 0, from: SYNTAGMA, to: BOARD },
        { kind: 'wait', ride: 0, at: BOARD },
        { kind: 'ride', ride: 0, points: [BOARD, STOPS[1], STOPS[2]], past: [STOPS[3], STOPS[4]], close: false },
        { kind: 'walk', ride: 1, from: STOPS[2], to: east(200, STOPS[4]) },
        { kind: 'wait', ride: 1, at: east(200, STOPS[4]) },
        { kind: 'ride', ride: 1, points: [east(200, STOPS[4]), STOPS[4], STOPS[3]], past: [], close: false },
        { kind: 'last', from: STOPS[3], to: DOOR },
    ]);
    // Two stations on the same platforms (a walk of 0, suburban.json): no walk between, as within one station
    const sharing = { ...rail, walks: { c: { f: 0 }, f: { c: 0 } } };
    assert.deepEqual(waySteps(metro, SYNTAGMA, DOOR, sharing).map(step => step.kind), ['walk', 'wait', 'ride', 'wait', 'ride', 'last']);
    // A walk from the first station to the line, and from the line to the last station (plan.js walkFirst, walkLast)
    const walked = { ...metro, start: { station: 'b', walk: null }, plan: { ...metro.plan, legs: [metro.plan.legs[0]], walkFirst: 3, walkLast: 5 }, end: { station: 'd', walk: null } };
    assert.deepEqual(waySteps(walked, BOARD, STOPS[3], rail).map(step => [step.kind, step.ride]), [['walk', 0], ['wait', 0], ['ride', 0], ['walk', 1]]);
});

test('through a metro station\'s exits (decision 51): a walk into it ends at its way in, one out of it starts at its way out; a walk from the door past a station to a stop beside it doesn\'t', () => {
    const station = (id, point, exits) => [id, { coords: pair(point), ...exits && { exits } }];
    const IN = north(80, BOARD);
    const OUT = east(60, STOPS[2]);
    const rail = {
        stations: Object.fromEntries([station('a', BOARD, [{ at: pair(IN) }]), station('b', STOPS[1]), station('c', STOPS[2], [{ at: pair(north(50, STOPS[2])) }, { at: pair(OUT) }]), station('t', east(200, STOPS[2]))]),
        lines: { M1: { directions: { up: { stops: ['a', 'b', 'c'].map(id => ({ station: id })) } } }, T1: { directions: { out: { stops: ['t', 'b'].map(id => ({ station: id })) } } } },
        walkExits: { c: { t: 1 }, t: { c: 1 } },
    };
    const metro = { city: false, start: { station: 'a', walk: { minutes: 4, in: 0 } }, end: { station: 'c', walk: { minutes: 4, out: 1 } },
        plan: { legs: [{ line: 'M1', dir: 'up', from: 'a', to: 'c', fromIndex: 0, toIndex: 2 }] } };
    const steps = waySteps(metro, SYNTAGMA, DOOR, rail);
    assert.deepEqual([steps[0].to, steps.at(-1).from], [IN, OUT]);
    // Off the M1 at c, out by its exit to the tram, as tram.json says
    const toTram = { ...metro, end: { station: 't', walk: null }, plan: { legs: [metro.plan.legs[0], { line: 'T1', dir: 'out', from: 't', to: 'b', fromIndex: 0, toIndex: 1 }] } };
    assert.deepEqual(waySteps(toTram, SYNTAGMA, DOOR, rail)[3], { kind: 'walk', ride: 1, from: OUT, to: east(200, STOPS[2]) });
    // From the door to c, then on foot to the tram stop beside it: never through c's exits
    const pastIt = { city: false, start: { station: 'c', walk: { minutes: 3, in: 0 } }, end: { station: 'b', walk: null }, plan: { legs: [toTram.plan.legs[1]], walkFirst: 4 } };
    assert.deepEqual(waySteps(pastIt, SYNTAGMA, DOOR, rail).slice(0, 2).map(step => [step.from, step.to]), [[SYNTAGMA, STOPS[2]], [STOPS[2], east(200, STOPS[2])]]);
    // A way of the city's search: its walks say the exits of the stops they leave and walk into
    const exits = [{ at: pair(IN) }];
    const city = { ...bus, firstWalk: { minutes: 3, meters: 200, in: 0 }, lastWalk: { minutes: 4, meters: 300, out: 0 },
        rides: [{ ...bus.rides[0], board: { exits }, alight: { exits: [{ at: pair(OUT) }] } }] };
    const followed = waySteps(city, SYNTAGMA, DOOR, null);
    assert.deepEqual([followed[0].to, followed.at(-1).from], [IN, OUT]);
});

test('each fix places the rider: along the walk, at the stop, on the bus stop by stop, off at the last, to the door', () => {
    let state = starting();
    const place = (point, at, more) => { state = placeOn(steps, state, fixAt(point, at, more), at); return state; };
    const kind = () => stepOf(steps, state).kind;

    place(SYNTAGMA, T);
    assert.equal(kind(), 'walk');
    assert.deepEqual([state.moved, state.off, state.at], [false, false, T]);
    place(east(150), T + 60_000);
    assert.equal(kind(), 'walk');
    assert.equal(state.moved, false);
    // 60 m short of the stop with a fix good to 10 m: still walking
    place(east(240), T + 100_000, { accuracy: 10 });
    assert.equal(kind(), 'walk');
    // At the stop (within 20 m): waiting
    place(east(285), T + 120_000);
    assert.equal(kind(), 'wait');
    assert.deepEqual([state.moved, state.at], [true, T + 120_000]);
    // Drifting 80 m while waiting isn't boarding
    place(north(80, BOARD), T + 180_000);
    assert.equal(kind(), 'wait');
    // Nearer the next stop than the one waited at: on the bus
    place(north(300, BOARD), T + 240_000);
    assert.equal(kind(), 'ride');
    assert.deepEqual([state.stop, state.moved], [1, true]);
    place(north(850, BOARD), T + 300_000);
    assert.deepEqual([state.stop, state.moved], [2, true]);
    // A wander 80 m to the side of the road: the same stop, not off
    place(east(80, STOPS[2]), T + 330_000);
    assert.deepEqual([state.stop, state.moved, state.off, state.offSince], [2, false, false, null]);
    // 150 m: off the bus's road, off the way once that lasts a minute (decision 60)
    place(east(150, STOPS[2]), T + 340_000);
    assert.deepEqual([state.stop, state.off, state.offSince], [2, false, T + 340_000]);
    // GPS behind the bus never moves the rider back
    place(north(500, BOARD), T + 360_000);
    assert.equal(state.stop, 2);
    place(north(1250, BOARD), T + 420_000);
    assert.equal(state.stop, 3);
    // At the last stop: off the bus, on the last walk
    place(north(1620, BOARD), T + 480_000);
    assert.equal(kind(), 'last');
    assert.equal(state.moved, true);
    place(east(150, STOPS[4]), T + 540_000);
    assert.equal(kind(), 'last');
    place(east(285, STOPS[4]), T + 600_000);
    assert.equal(kind(), 'arrived');
    assert.deepEqual([state.moved, state.off], [true, false]);
    // Arrived, nothing more happens
    place(north(400, DOOR), T + 660_000);
    assert.deepEqual([kind(), state.off], ['arrived', false]);
});

test('a fix at the stop ends the walk and starts the wait in one go; one past the first stop moving faster than walking boards at once', () => {
    const state = placeOn(steps, starting(), fixAt(BOARD, T), T);
    assert.equal(stepOf(steps, state).kind, 'wait');
    const boarded = placeOn(steps, state, fixAt(north(1_200, BOARD), T + 60_000, { speed: 8 }), T + 60_000);
    assert.deepEqual([stepOf(steps, boarded).kind, boarded.stop], ['ride', 3]);
});

test('boarded only moving towards the stop after: a bus the other way, leaving the stop a little ahead of it, isn\'t the way\'s (decision 94)', () => {
    const waiting = placeOn(steps, starting(), fixAt(north(15, BOARD), T, { speed: 0 }), T);
    assert.equal(stepOf(steps, waiting).kind, 'wait');
    // 10 m past the stop at 4 m/s, nearer the next stop than the stop is, but
    // further from it than the fix before: the other way
    const other = north(10, BOARD);
    const toNext = p => segmentMeters(p, STOPS[1], STOPS[1]);
    assert.ok(toNext(other) < toNext(BOARD) && toNext(other) > toNext(north(15, BOARD)));
    const away = placeOn(steps, waiting, fixAt(other, T + 1_000, { speed: 4 }), T + 1_000);
    assert.deepEqual([stepOf(steps, away).kind, away.moved], ['wait', false]);
    // From the stop to there: towards it, on the bus
    const atStop = placeOn(steps, starting(), fixAt(BOARD, T, { speed: 0 }), T);
    const towards = placeOn(steps, atStop, fixAt(other, T + 1_000, { speed: 4 }), T + 1_000);
    assert.deepEqual([stepOf(steps, towards).kind, towards.stop], ['ride', 0]);
    // No fix before to tell which way: not yet; the next one does
    const first = placeOn(steps, { ...starting(), step: 1 }, fixAt(other, T, { speed: 4 }), T);
    assert.equal(stepOf(steps, first).kind, 'wait');
    assert.equal(stepOf(steps, placeOn(steps, first, fixAt(north(40, BOARD), T + 1_000, { speed: 4 }), T + 1_000)).kind, 'ride');
    // The phone not saying how fast: by distance, as before (decision 92)
    const unsaid = placeOn(steps, waiting, fixAt(north(250, BOARD), T + 1_000), T + 1_000);
    assert.deepEqual([stepOf(steps, unsaid).kind, unsaid.stop], ['ride', 1]);
});

test('off a bus, a trolley or a tram 500 m from every point of its ride for a minute, wherever they are; nearer, only at a stop (decision 94)', () => {
    let state = onBus(north(450, BOARD), T);
    assert.equal(state.stop, 1);
    // 450 m beside the road, moving: on the way, a bus's way round
    state = placeOn(steps, state, fixAt(east(450, STOPS[1]), T + 10_000, { speed: 8 }), T + 10_000);
    assert.deepEqual([state.offSince, state.atStop], [null, false]);
    // 550 m: off the way once that lasts a minute
    state = placeOn(steps, state, fixAt(east(550, STOPS[1]), T + 20_000, { speed: 8 }), T + 20_000);
    assert.deepEqual([state.offSince, state.off, state.atStop], [T + 20_000, false, false]);
    state = placeOn(steps, state, fixAt(east(700, STOPS[2]), T + 79_000, { speed: 8 }), T + 79_000);
    assert.deepEqual([state.offSince, state.off], [T + 20_000, false]);
    const off = placeOn(steps, state, fixAt(east(800, STOPS[2]), T + 80_000, { speed: 8 }), T + 80_000);
    assert.equal(off.off, true);
    // Back within 500 m before the minute: forgotten
    const back = placeOn(steps, state, fixAt(east(400, STOPS[2]), T + 79_500, { speed: 8 }), T + 79_500);
    assert.deepEqual([back.offSince, back.off], [null, false]);
    // Far from the stretch ahead but near the ride's start: not far from all of it
    const ride = onBus(STOPS[3], T);
    assert.equal(placeOn(steps, ride, fixAt(east(150, STOPS[0]), T + 10_000, { speed: 8 }), T + 10_000).offSince, null);
});

test('off the way: over 300 m from every point of the step for a minute; back within it, forgotten', () => {
    let state = onBus(north(850, BOARD), T);
    assert.equal(state.stop, 2);
    // The bus stands at its stop: they may get off there (decision 92)
    state = placeOn(steps, state, fixAt(STOPS[2], T + 5_000, { speed: 0 }), T + 5_000);
    assert.equal(state.atStop, true);
    const aside = east(350, STOPS[2]);
    state = placeOn(steps, state, fixAt(aside, T + 10_000), T + 10_000);
    assert.deepEqual([state.off, state.offSince], [false, T + 10_000]);
    state = placeOn(steps, state, fixAt(aside, T + 50_000), T + 50_000);
    assert.equal(state.off, false, 'not a minute yet');
    // Back near the road: forgotten
    state = placeOn(steps, state, fixAt(east(100, STOPS[2]), T + 55_000), T + 55_000);
    assert.deepEqual([state.off, state.offSince], [false, null]);
    state = placeOn(steps, state, fixAt(aside, T + 60_000), T + 60_000);
    // No fix since (a phone standing still): off once the minute has gone by
    assert.equal(offDue(state, T + 119_000), false);
    assert.equal(offDue(state, T + 120_000), true);
    state = placeOn(steps, state, fixAt(aside, T + 120_000), T + 120_000);
    assert.equal(state.off, true);
    assert.equal(offDue(state, T + 120_000), true);
    assert.equal(offDue(starting(), T), false);
    // On the walk, it's the distance from the straight line, not the ends
    let walking = placeOn(steps, starting(), fixAt(north(250, east(150)), T), T);
    assert.deepEqual([walking.off, walking.offSince], [false, null]);
    walking = placeOn(steps, walking, fixAt(north(320, east(150)), T + 1_000), T + 1_000);
    assert.equal(walking.offSince, T + 1_000);
});

test('on the ride, the line into the stop ahead is on the way: past the middle of a stretch, over 100 m from its next stop, still on it', () => {
    // 250 m past stop 1, 50 m beside the road: stop 2, 158 m on, is the
    // nearest ahead
    let state = onBus(north(450, BOARD), T);
    assert.equal(state.stop, 1);
    state = placeOn(steps, state, fixAt(east(50, north(650, BOARD)), T + 10_000), T + 10_000);
    assert.deepEqual([state.stop, state.offSince, state.off], [2, null, false]);
    // Off the line into it all the same, but not at a stop since the bus
    // last moved faster than walking: a bus's way round, still on it (decision 92)
    const round = placeOn(steps, state, fixAt(east(150, north(650, BOARD)), T + 20_000), T + 20_000);
    assert.deepEqual([round.offSince, round.atStop], [null, false]);
    // At its stop since: off the way
    state = placeOn(steps, state, fixAt(STOPS[2], T + 15_000, { speed: 0 }), T + 15_000);
    state = placeOn(steps, state, fixAt(east(150, STOPS[2]), T + 20_000), T + 20_000);
    assert.deepEqual([state.offSince, state.atStop], [T + 20_000, true]);
});

test('the tram of 7 Dec from Kasomouli to past Aegeou: on the way all along, within 36 m of its stops\' line (off for a minute past Baknana before)', () => {
    const f = JSON.parse(readFileSync(new URL('./fixtures/follow/t6-out.json', import.meta.url), 'utf8'));
    const along = [f.ride, { kind: 'last', from: f.ride.points.at(-1), to: f.ride.points.at(-1) }];
    assert.equal(f.ride.close, true, 'a tram: 100 m');
    let state = { ...starting(), step: 0 };
    const stops = [];
    for (const fix of f.fixes) {
        state = placeOn(along, state, fix, fix.got);
        assert.deepEqual([state.step, state.offSince, state.off], [0, null, false], `${new Date(fix.at).toISOString()}: on the tram`);
        if (stops.at(-1) !== state.stop) stops.push(state.stop);
        const line = Math.min(...f.ride.points.slice(1).map((p, i) => segmentMeters(fix, f.ride.points[i], p)));
        assert.ok(line <= 36, `${Math.round(line)} m from the line`);
    }
    assert.deepEqual(stops.map(i => f.stops[i]), ['neos-kosmos-tram', 'baknana', 'aigaiou', 'agia-fotini'], 'the stop ahead, stop by stop');
});

// The tram rides of 7 Dec 2026 (decision 92), replayed as the phone sent them
const trace = name => JSON.parse(readFileSync(new URL(`./fixtures/follow/${name}.json`, import.meta.url), 'utf8'));
// Each fix placed in turn from `state`: what it ends at, and each change of step or stop with the fix that made it
function replay(steps, state, fixes, each = () => {}) {
    const changes = [];
    for (const fix of fixes) {
        state = placeOn(steps, state, fix, fix.at);
        each(state, fix);
        const kind = stepOf(steps, state).kind;
        if (kind !== changes.at(-1)?.kind || state.stop !== changes.at(-1)?.stop) changes.push({ kind, stop: state.stop, accuracy: fix.accuracy, speed: fix.speed });
    }
    return { state, changes };
}
// Athens time, UTC+2 in December
const when = fix => new Date(fix.at + 2 * 3600_000).toISOString().slice(11, 19);

test('the tram of 7 Dec at Syntagma: fixes good to 100 to 600 m underground never end the walk to it; waiting at its stop; on it as it leaves down Filellinon, 330 m off the line to Zappio, never off the way', () => {
    const f = trace('t6-syntagma');
    const { state, changes } = replay(f.steps, starting(), f.fixes, (state, fix) => assert.equal(state.off, false, `${when(fix)}: on the way`));
    assert.deepEqual(changes.map(c => [c.kind, c.stop]), [['walk', 0], ['wait', 0], ['ride', 0], ['ride', 2]]);
    // The walk ended by a fix good to 3 m; the tram boarded by one moving at 3 m/s
    assert.deepEqual(changes.slice(1, 3).map(c => [c.accuracy, c.speed]), [[3, 0.9], [4, 3]]);
    // Before decision 92, the fix good to 200 m, 100 m from the tram stop, ended the walk
    const rough = f.fixes.find(fix => fix.accuracy === 200);
    assert.ok(segmentMeters(rough, f.steps[0].to, f.steps[0].to) <= 200);
    assert.equal(state.step, 2);
});

test('the tram of 7 Dec back: waiting at Agia Paraskevi, a later stop than the way\'s, till the tram leaves; on it then; standing 71 s at the lights by Amalias, 453 to 470 m from any stop, never off the way; off it at Syntagma', () => {
    const f = trace('t6-back');
    const waiting = replay(f.steps, starting(), f.waiting, (state, fix) => assert.equal(state.off, false, `${when(fix)}: on the way`));
    assert.deepEqual(waiting.changes.map(c => [c.kind, c.stop]), [['wait', 0], ['wait', 2], ['ride', 2], ['ride', 3], ['ride', 4]]);
    assert.deepEqual([waiting.changes[2].speed, when(f.waiting.find(fix => fix.speed === waiting.changes[2].speed))], [7.7, '23:33:02'], 'boarded as the tram left');
    const { state } = replay(f.steps, { ...starting(), step: 1, stop: 10 }, f.zappio, (state, fix) => assert.deepEqual([state.off, state.offSince], [false, null], `${when(fix)}: on the tram`));
    assert.equal(stepOf(f.steps, state).kind, 'arrived', 'off at Syntagma, where the ride ends');
});

// The ride back of 14 Dec 2026 (decision 94): on the T6 toward Syntagma, the
// way's T6 the other way from the stop it stood at
const first = (fixes, states, test) => fixes.find((fix, i) => test(states[i]));
test('the tram of 14 Dec back: waiting for the T6 south at Megalou Alexandrou, on the T6 north there as it leaves, further from the stop after with each fix: never boarded; off the way a minute after 100 m from the stop, at 23:36:39', () => {
    const f = trace('t6-wrong-way');
    const states = [];
    const { changes } = replay(f.steps, starting(), f.fixes, state => states.push(state));
    assert.deepEqual(changes.map(c => [c.kind, c.stop]), [['walk', 0], ['wait', 0]]);
    assert.equal(when(first(f.fixes, states, state => state.off)), '23:36:39');
    // Before decision 94 this fix boarded the T6 south: faster than walking,
    // nearer the stop after than the stop is, but further from it than the fix before
    const i = f.fixes.findIndex(fix => when(fix) === '23:35:26');
    const next = f.steps[2].points[1];
    const toNext = fix => segmentMeters(fix, next, next);
    assert.ok(f.fixes[i].speed >= 3);
    assert.ok(toNext(f.fixes[i]) < toNext(f.steps[2].points[0]) && toNext(f.fixes[i]) > toNext(f.fixes[i - 1]));
});

test('the tram of 14 Dec back, taken for the T6 south as it was before decision 94: off the way a minute after 500 m from all of its ride, at 23:37:54, never at a stop of it', () => {
    const f = trace('t6-wrong-way');
    const i = f.fixes.findIndex(fix => when(fix) === '23:35:26');
    const states = [];
    const boarded = { ...starting(), step: 2, fix: f.fixes[i], at: f.fixes[i].at, atStop: false };
    const { changes } = replay(f.steps, boarded, f.fixes.slice(i + 1), state => states.push(state));
    assert.deepEqual(changes.map(c => [c.kind, c.stop]), [['ride', 0]]);
    assert.ok(states.every(state => !state.atStop));
    const fixes = f.fixes.slice(i + 1);
    assert.equal(when(first(fixes, states, state => state.offSince !== null)), '23:36:53');
    assert.equal(when(first(fixes, states, state => state.off)), '23:37:54');
});

test('after two minutes without a fix (underground), one fix that doesn\'t fit is enough', () => {
    let state = placeOn(steps, starting(), fixAt(BOARD, T), T);
    assert.equal(stepOf(steps, state).kind, 'wait');
    // A fix 119 s later is weighed as any other
    const nearly = placeOn(steps, state, fixAt(east(500, BOARD), T + 119_000), T + 119_000);
    assert.deepEqual([nearly.off, nearly.offSince], [false, T + 119_000]);
    state = placeOn(steps, state, fixAt(east(500, BOARD), T + 121_000), T + 121_000);
    assert.equal(state.off, true);
    // One that fits after the gap places them as usual
    const fits = placeOn(steps, placeOn(steps, starting(), fixAt(BOARD, T), T), fixAt(north(1_250, BOARD), T + 600_000), T + 600_000);
    assert.deepEqual([stepOf(steps, fits).kind, fits.stop, fits.off], ['ride', 3, false]);
});

// Road · 7: GPS gone on a station's stairs, the walk to it never ended, and
// the first fix on the train, minutes later, put the rider off the way. By
// distance alone, on the metro and the suburban railway (decision 92)
test('boarded with no fix at the station: off the walk but on its train past the first station, on the train once that would be off the way; off both, or by the first station, off the way', () => {
    const steps = waySteps({ ...bus, rides: [{ ...bus.rides[0], mode: 'metro' }] }, SYNTAGMA, DOOR, null);
    const halfway = placeOn(steps, starting(), fixAt(east(150), T), T);
    assert.equal(stepOf(steps, halfway).kind, 'walk');
    // Underground for 4 minutes, then two stops on: at once
    let state = placeOn(steps, halfway, fixAt(STOPS[2], T + 240_000), T + 240_000);
    assert.deepEqual([stepOf(steps, state).kind, state.stop, state.moved, state.off, state.offSince], ['ride', 2, true, false, null]);
    // With fixes coming, not on one (a stray fix boards nobody), but after a minute of them
    let seen = placeOn(steps, halfway, fixAt(STOPS[2], T + 1_000), T + 1_000);
    assert.deepEqual([stepOf(steps, seen).kind, seen.off, seen.offSince], ['walk', false, T + 1_000]);
    seen = placeOn(steps, seen, fixAt(STOPS[3], T + 60_000), T + 60_000);
    assert.equal(stepOf(steps, seen).kind, 'walk');
    seen = placeOn(steps, seen, fixAt(STOPS[3], T + 61_000), T + 61_000);
    assert.deepEqual([stepOf(steps, seen).kind, seen.stop, seen.off, seen.offSince], ['ride', 3, false, null]);
    // The ride goes on from there
    state = placeOn(steps, state, fixAt(STOPS[4], T + 360_000), T + 360_000);
    assert.equal(stepOf(steps, state).kind, 'last');
    // Off the walk and the ride, after the gap: off the way, as before
    const elsewhere = placeOn(steps, halfway, fixAt(east(600, STOPS[2]), T + 240_000), T + 240_000);
    assert.deepEqual([stepOf(steps, elsewhere).kind, elsewhere.off], ['walk', true]);
    // Off the walk, by the stop it goes to rather than any later: not boarded
    const before = placeOn(steps, halfway, fixAt(north(-350, BOARD), T + 240_000), T + 240_000);
    assert.deepEqual([stepOf(steps, before).kind, before.off], ['walk', true]);
});

test('on a bus, a trolley or a tram, boarded with no fix at the stop: off the walk, moving faster than walking along the ride, the fix before off the walk too; standing at a stop of it, waiting there; after a gap, slower than walking, off the way (decision 92)', () => {
    const halfway = placeOn(steps, starting(), fixAt(east(150), T), T);
    // Two stops on at 8 m/s: the first fix off the walk could be a stray, the second boards
    let state = placeOn(steps, halfway, fixAt(north(700, BOARD), T + 1_000, { speed: 8 }), T + 1_000);
    assert.deepEqual([stepOf(steps, state).kind, state.offSince], ['walk', T + 1_000]);
    state = placeOn(steps, state, fixAt(north(708, BOARD), T + 2_000, { speed: 8 }), T + 2_000);
    assert.deepEqual([stepOf(steps, state).kind, state.stop, state.off, state.offSince, state.atStop], ['ride', 2, false, null, false]);
    // Standing at a stop of it, off the walk: waiting there, though a stray
    const standing = placeOn(steps, halfway, fixAt(STOPS[2], T + 1_000, { speed: 0 }), T + 1_000);
    assert.deepEqual([stepOf(steps, standing).kind, standing.stop], ['wait', 2]);
    // After a gap underground, two stops on, slower than walking between stops: off the way
    const slow = placeOn(steps, halfway, fixAt(north(700, BOARD), T + 240_000, { speed: 1 }), T + 240_000);
    assert.deepEqual([stepOf(steps, slow).kind, slow.off], ['walk', true]);
    // The phone not saying how fast, a minute off the walk: by distance, as before
    let unsaid = placeOn(steps, halfway, fixAt(north(700, BOARD), T + 1_000), T + 1_000);
    unsaid = placeOn(steps, unsaid, fixAt(north(700, BOARD), T + 61_000), T + 61_000);
    assert.deepEqual([stepOf(steps, unsaid).kind, unsaid.stop, unsaid.off], ['ride', 2, false]);
});

test('on the walk to a stop whose place is off where people wait: once the bus leaves, the first fix by its road a stop on boards them (decision 60)', () => {
    // Waiting 30 m from the stop's place, GPS good to 5 m: still the walk
    let state = placeOn(steps, starting(), fixAt(east(270), T, { accuracy: 5 }), T);
    assert.equal(stepOf(steps, state).kind, 'walk');
    // The bus leaves: by its road, nearer the next stop than this one
    state = placeOn(steps, state, fixAt(north(250, BOARD), T + 60_000, { accuracy: 5 }), T + 60_000);
    assert.deepEqual([stepOf(steps, state).kind, state.stop, state.moved, state.off], ['ride', 1, true, false]);
    // Nearer the stop it walks to than any later: still walking
    const short = placeOn(steps, starting(), fixAt(north(150, BOARD), T, { accuracy: 5 }), T);
    assert.equal(stepOf(steps, short).kind, 'walk');
    // Walking to the stop along the ride's road, past its next stop: walking, as the walk's as near
    const along = { ...bus, rides: [{ ...bus.rides[0], along: [pair(BOARD), pair(SYNTAGMA), pair(north(400))] }] };
    const alongSteps = waySteps(along, east(-200), DOOR, null);
    const by = placeOn(alongSteps, starting(), fixAt(east(50), T), T);
    assert.equal(stepOf(alongSteps, by).kind, 'walk');
});

test('waiting at the stop: off the way 100 m from it, or the fix\'s accuracy; a metro ride\'s line 300 m (decision 60)', () => {
    const waiting = placeOn(steps, starting(), fixAt(BOARD, T), T);
    assert.equal(stepOf(steps, waiting).kind, 'wait');
    assert.equal(placeOn(steps, waiting, fixAt(east(90, BOARD), T + 1_000), T + 1_000).offSince, null);
    assert.equal(placeOn(steps, waiting, fixAt(east(110, BOARD), T + 1_000), T + 1_000).offSince, T + 1_000);
    assert.equal(placeOn(steps, waiting, fixAt(east(110, BOARD), T + 1_000, { accuracy: 120 }), T + 1_000).offSince, null);
    // A suburban train's line between stations far apart: 300 m
    const train = { ...bus, rides: [{ ...bus.rides[0], mode: 'suburban' }] };
    const trainSteps = waySteps(train, SYNTAGMA, DOOR, null);
    const riding = onBus(STOPS[1], T, trainSteps);
    assert.equal(stepOf(trainSteps, riding).kind, 'ride');
    assert.equal(placeOn(trainSteps, riding, fixAt(east(250, STOPS[2]), T + 1_000), T + 1_000).offSince, null);
    assert.equal(placeOn(trainSteps, riding, fixAt(east(350, STOPS[2]), T + 1_000), T + 1_000).offSince, T + 1_000);
});

test('a fix still near the walk stays on it, though it\'s nearer a later stop of the ride than the first (a walk beside the bus\'s road, 150 m from it)', () => {
    const halfway = placeOn(steps, starting(), fixAt(east(150), T), T);
    const beside = east(150, north(250));
    assert.ok(segmentMeters(beside, SYNTAGMA, BOARD) <= 300);
    const state = placeOn(steps, halfway, fixAt(beside, T + 60_000), T + 60_000);
    assert.deepEqual([stepOf(steps, state).kind, state.moved, state.off, state.offSince], ['walk', false, false, null]);
});

test('riding past the stop: nearer a stop after it than to it, off at once', () => {
    let state = onBus(north(1_250, BOARD), T);
    assert.equal(state.stop, 3);
    // Just past the last stop, still nearer it: not yet
    state = placeOn(steps, state, fixAt(north(1_690, BOARD), T + 30_000), T + 30_000);
    assert.deepEqual([stepOf(steps, state).kind, state.off], ['last', false]);
    // Nearer the stop after it
    const past = placeOn(steps, onBus(north(1_250, BOARD), T), fixAt(north(1_900, BOARD), T + 30_000), T + 30_000);
    assert.deepEqual([stepOf(steps, past).kind, past.off], ['ride', true]);
    // A ride with no stops after it (the line ends there) can't be ridden past
    const ending = waySteps({ ...bus, rides: [{ ...bus.rides[0], past: [] }] }, SYNTAGMA, DOOR, null);
    const end = placeOn(ending, onBus(north(1_250, BOARD), T, ending), fixAt(north(1_900, BOARD), T + 30_000), T + 30_000);
    assert.deepEqual([stepOf(ending, end).kind, end.off], ['last', false]);
});

test('a rough fix (over 200 m) places nobody and isn\'t remembered', () => {
    const state = placeOn(steps, starting(), fixAt(BOARD, T), T);
    const rough = placeOn(steps, state, fixAt(north(1_250, BOARD), T + 60_000, { accuracy: 250 }), T + 60_000);
    assert.deepEqual([rough.step, rough.stop, rough.moved, rough.off, rough.fix], [state.step, state.stop, false, false, state.fix]);
    const fine = placeOn(steps, state, fixAt(north(1_250, BOARD), T + 60_000, { accuracy: 199, speed: 8 }), T + 60_000);
    assert.equal(fine.stop, 3);
});

test('at a stop within 20 m, or within a less exact fix\'s accuracy; a fix rougher than 50 m never ends a walk (decision 92)', () => {
    const at = (point, accuracy) => stepOf(steps, placeOn(steps, starting(), fixAt(point, T, { accuracy }), T)).kind;
    assert.equal(at(east(285), 5), 'wait');
    assert.equal(at(east(240), 10), 'walk', '60 m short with a fix good to 10 m');
    assert.equal(at(east(255), 50), 'wait', '45 m short with a fix good to 50 m');
    assert.equal(at(east(240), 70), 'walk', '60 m short with a fix good to 70 m');
    assert.equal(at(BOARD, 51), 'walk', 'at the stop with a fix good to 51 m');
    assert.equal(stepOf(steps, placeOn(steps, { ...starting(), step: 3 }, fixAt(DOOR, T, { accuracy: 80 }), T)).kind, 'last', 'nor the walk to the door');
});

test('left the start at 20 m; standing still 10 minutes with the page untouched as long pauses', () => {
    assert.equal(leftStart(fixAt(north(19), T), SYNTAGMA), false);
    assert.equal(leftStart(fixAt(north(20), T), SYNTAGMA), true);
    // A fix less exact than that: its accuracy instead
    assert.equal(leftStart(fixAt(north(30), T, { accuracy: 35 }), SYNTAGMA), false);
    assert.equal(leftStart(fixAt(north(35), T, { accuracy: 35 }), SYNTAGMA), true);

    let state = placeOn(steps, starting(), fixAt(SYNTAGMA, T), T);
    assert.deepEqual(state.anchor, { ...SYNTAGMA, at: T });
    // 40 m on: still where they were
    state = placeOn(steps, state, fixAt(east(40), T + 300_000), T + 300_000);
    assert.equal(state.anchor.at, T);
    assert.equal(stillDue(state, T, T + 599_000), false);
    assert.equal(stillDue(state, T, T + 600_000), true);
    // Touched 5 minutes ago: not paused, however still
    assert.equal(stillDue(state, T + 300_000, T + 600_000), false);
    // 50 m on: moving
    state = placeOn(steps, state, fixAt(east(90), T + 400_000), T + 400_000);
    assert.deepEqual(state.anchor, { ...east(90), at: T + 400_000 });
    assert.equal(stillDue(state, T, T + 600_000), false);
    assert.equal(stillDue(starting(), T, T + 600_000), false, 'no fix yet: not still');
});

test('switched to a way that leaves the bus sooner, or back: still on the bus at the same stop; a way that isn\'t the same there starts over', () => {
    // Off at the third stop for a 106 there
    const sooner = { ...bus, lastWalk: null, rides: [{ ...bus.rides[0], along: STOPS.slice(0, 3).map(pair), past: [] },
        { line: '106', mode: 'bus', along: [pair(STOPS[2]), pair(DOOR)], past: [], walkBefore: null }] };
    const switched = waySteps(sooner, SYNTAGMA, DOOR, null);
    const riding = onBus(STOPS[1], T);
    assert.equal(riding.step, 2);
    const carried = follow.carry(steps, riding, switched);
    assert.deepEqual([carried.step, carried.stop], [2, 1], 'on the bus at its second stop');
    assert.equal(stepOf(switched, carried).kind, 'ride');
    assert.deepEqual(carried.fix, riding.fix);
    // Further along than the new way rides: at its last stop, so the next fix gets them off
    const further = follow.carry(steps, onBus(STOPS[3], T), switched);
    assert.equal(further.stop, 2);
    // And back again
    assert.deepEqual(follow.carry(switched, carried, steps).stop, 1);
    // A way that isn't the same where they are: from its start, where the last fix had them
    const other = waySteps({ ...bus, firstWalk: null }, SYNTAGMA, DOOR, null);
    const over = follow.carry(steps, riding, other);
    assert.deepEqual([over.step, over.stop, over.at], [0, 0, riding.fix.at]);
    assert.deepEqual(over, follow.startOver(riding));
});

// Road · 15: a way's last bus that can be any of several. As on the road on
// 21 Nov: the way's own bus (here the 040) from its stop, BOARD, and "the
// 856" from another of its stops, OTHER, 110 m away, along another road;
// the rider walks to OTHER and boards the 856
const OTHER = east(110, BOARD);
const OTHER_STOPS = [0, 1, 2, 3].map(i => east(i * 400, OTHER));
const OTHER_PAST = [4].map(i => east(i * 400, OTHER));
// Two lines from BOARD that share its road for two stops, then part
const FORK = [0, 1, 2, 3, 4].map(i => i < 2 ? north(i * 400, BOARD) : east((i - 1) * 400, north(400, BOARD)));
const anyBus = { ...bus, rides: [{ ...bus.rides[0], any: [
    { board: 'bus:1', line: '040', along: STOPS.map(pair), past: PAST.map(pair), route: 0, from: 0, to: 4 },
    { board: 'bus:2', line: '856', along: OTHER_STOPS.map(pair), past: OTHER_PAST.map(pair), route: 1, from: 2, to: 5 },
    { board: 'bus:1', line: '829', along: FORK.map(pair), past: [], route: 2, from: 0, to: 4 },
] }] };
const anySteps = waySteps(anyBus, SYNTAGMA, DOOR, null);

test('a last bus that can be any of several: its walk, wait and ride carry every ride it can be (Road · 15)', () => {
    const any = [{ board: 'bus:1', line: '040', points: STOPS, past: PAST, route: 0, from: 0, to: 4 }, { board: 'bus:2', line: '856', points: OTHER_STOPS, past: OTHER_PAST, route: 1, from: 2, to: 5 },
        { board: 'bus:1', line: '829', points: FORK, past: [], route: 2, from: 0, to: 4 }];
    assert.deepEqual(anySteps, [
        { kind: 'walk', ride: 0, from: SYNTAGMA, to: BOARD, any },
        { kind: 'wait', ride: 0, at: BOARD, any },
        { kind: 'ride', ride: 0, points: STOPS, past: PAST, close: true, any },
        { kind: 'last', from: STOPS[4], to: DOOR },
    ]);
    assert.equal(starting().any, null);
});

test('walked to another of its stops, waiting there, and on its bus: followed on that ride to where it gets off, never off the way (Road · 15)', () => {
    let state = starting();
    const place = (point, at) => { state = placeOn(anySteps, state, fixAt(point, at), at); return state; };
    place(SYNTAGMA, T);
    // At the 856's stop, not the way's own: waiting
    place(OTHER, T + 120_000);
    assert.deepEqual([stepOf(anySteps, state).kind, state.any], ['wait', null]);
    // Three minutes there, 110 m from the way's own stop: still waiting, not off
    place(OTHER, T + 300_000);
    assert.deepEqual([stepOf(anySteps, state).kind, state.off, state.offSince], ['wait', false, null]);
    // On the 856 past its first stop: riding it
    place(east(380, OTHER), T + 360_000);
    assert.deepEqual([stepOf(anySteps, state).kind, state.any, state.stop, state.moved], ['ride', 1, 1, true]);
    // Along its road, nowhere near the way's own bus: on, stop by stop
    place(east(820, OTHER), T + 420_000);
    assert.deepEqual([state.stop, state.off, state.offSince], [2, false, null]);
    // At its last stop: off it, on the last walk
    place(OTHER_STOPS[3], T + 480_000);
    assert.equal(stepOf(anySteps, state).kind, 'last');
    // The same ride on the way's own steps alone (before Road · 15): off the way
    let before = starting();
    const steps040 = waySteps(bus, SYNTAGMA, DOOR, null);
    for (const [point, at] of [[SYNTAGMA, T], [OTHER, T + 120_000], [east(380, OTHER), T + 360_000], [east(820, OTHER), T + 420_000]]) before = placeOn(steps040, before, fixAt(point, at), at);
    assert.equal(offDue(before, T + 480_000), true);
});

test('boarded with no fix at its stop: from the walk, only a ride from the walk\'s own stop, at once or off the walk after a gap; one from another of its stops, from its wait (Road · 15)', () => {
    const start = placeOn(anySteps, starting(), fixAt(SYNTAGMA, T), T);
    // After a gap, far along the 040 from the walk's own stop: on it (Road · 7's rule)
    const gapOwn = placeOn(anySteps, start, fixAt(north(1_200, BOARD), T + 300_000), T + 300_000);
    assert.deepEqual([stepOf(anySteps, gapOwn).kind, anySteps[2].any[gapOwn.any].line, gapOwn.stop], ['ride', '040', 3]);
    // After a gap, far along the 856 from another stop: off the way, as dozens
    // of a step's rides can be within 300 m of anywhere near it
    const gapOther = placeOn(anySteps, start, fixAt(east(820, OTHER), T + 300_000), T + 300_000);
    assert.deepEqual([stepOf(anySteps, gapOther).kind, gapOther.off], ['walk', true]);
    // A moment on from the walk, on the 856's road past its stop: a walk past
    // a stop along a bus's road looks the same, so still walking
    const walking = placeOn(anySteps, starting(), fixAt(east(150), T), T);
    const along = placeOn(anySteps, walking, fixAt(east(380, OTHER), T + 20_000), T + 20_000);
    assert.equal(stepOf(anySteps, along).kind, 'walk');
    // On the road from the walk's own stop, as the way's own bus: boarded at once
    const own = placeOn(anySteps, walking, fixAt(north(250, BOARD), T + 20_000), T + 20_000);
    assert.deepEqual([stepOf(anySteps, own).kind, anySteps[2].any[own.any].board, own.stop], ['ride', 'bus:1', 1]);
    // By its first stop only: still walking
    const waiting = placeOn(anySteps, placeOn(anySteps, starting(), fixAt(SYNTAGMA, T), T), fixAt(east(60, BOARD), T + 60_000), T + 60_000);
    assert.equal(stepOf(anySteps, waiting).kind, 'walk');
});

test('two of its lines sharing a road from the stop: taken for one, then on the other\'s once they part (Road · 15)', () => {
    let state = placeOn(anySteps, starting(), fixAt(BOARD, T), T);
    state = placeOn(anySteps, state, fixAt(north(400, BOARD), T + 60_000), T + 60_000);
    assert.deepEqual([stepOf(anySteps, state).kind, state.stop], ['ride', 1]);
    assert.equal(anySteps[2].any[state.any].board, 'bus:1');
    // Where they part, on the 829's road: on the 829, not off the way
    state = placeOn(anySteps, state, fixAt(east(800, north(400, BOARD)), T + 120_000), T + 120_000);
    assert.deepEqual([anySteps[2].any[state.any].line, state.stop, state.offSince], ['829', 3, null]);
});

test('at one of its stops that is a later stop of a ride from another (the same line, a stop before): waiting there, then on the ride from there (Road · 15)', () => {
    // The 856 also from a stop before OTHER, on the same road
    const BEFORE = east(-400, OTHER);
    const twice = waySteps({ ...anyBus, rides: [{ ...anyBus.rides[0], any: [
        { board: 'bus:3', line: '856', along: [BEFORE, ...OTHER_STOPS].map(pair), past: OTHER_PAST.map(pair), route: 1, from: 1, to: 5 },
        ...anyBus.rides[0].any,
    ] }] }, SYNTAGMA, DOOR, null);
    let state = placeOn(twice, starting(), fixAt(SYNTAGMA, T), T);
    state = placeOn(twice, state, fixAt(OTHER, T + 120_000), T + 120_000);
    assert.equal(stepOf(twice, state).kind, 'wait', 'at OTHER, waiting, not one stop on from BEFORE');
    state = placeOn(twice, state, fixAt(east(380, OTHER), T + 300_000), T + 300_000);
    assert.deepEqual([stepOf(twice, state).kind, twice[2].any[state.any].board, state.stop], ['ride', 'bus:2', 1], 'the one from where they waited');
});

test('the way timed again with the same bus boarded: still on it, at the same stop; one without it, on the way\'s own (Road · 15)', () => {
    const riding = placeOn(anySteps, placeOn(anySteps, placeOn(anySteps, starting(), fixAt(OTHER, T), T), fixAt(OTHER, T + 1_000), T + 1_000), fixAt(east(380, OTHER), T + 60_000), T + 60_000);
    assert.equal(riding.any, 1);
    const reordered = waySteps({ ...anyBus, rides: [{ ...anyBus.rides[0], any: [anyBus.rides[0].any[1], anyBus.rides[0].any[0]] }] }, SYNTAGMA, DOOR, null);
    const carried = follow.carry(anySteps, riding, reordered);
    assert.deepEqual([carried.step, carried.stop, carried.any], [2, 1, 0]);
    assert.deepEqual([follow.carry(anySteps, riding, waySteps(bus, SYNTAGMA, DOOR, null)).any], [null]);
});

// Decision 91: the bus the rider moves with, known by its positions, settles
// which bus they're on
test('known to be on a bus of the way\'s own ride, still waiting by distance: on it, at its stop nearest them, and known from then on', () => {
    const steps = waySteps(bus, SYNTAGMA, DOOR, null);
    const waiting = placeOn(steps, placeOn(steps, starting(), fixAt(SYNTAGMA, T), T), fixAt(BOARD, T + 60_000), T + 60_000);
    assert.equal(stepOf(steps, waiting).kind, 'wait');
    const fix = fixAt(north(150, BOARD), T + 120_000);
    const known = follow.boardBus(steps, waiting, { leg: 0, line: '040', from: BOARD }, fix, T + 120_000);
    assert.deepEqual([stepOf(steps, known).kind, known.stop, known.known, known.moved, known.at], ['ride', 0, 0, true, T + 120_000]);
    // Kept by the fixes after it, and gone for a way started over
    const on = placeOn(steps, known, fixAt(STOPS[2], T + 180_000), T + 180_000);
    assert.deepEqual([on.stop, on.known], [2, 0]);
    assert.equal(follow.startOver(on).known, undefined);
    assert.equal(starting().known, undefined);
    // Never back along the ride they're on
    assert.equal(follow.boardBus(steps, on, { leg: 0, line: '040', from: BOARD }, fixAt(STOPS[1], T + 190_000), T + 190_000).stop, 2);
});

test('known to be on another of a last bus\'s lines sharing its road (the 057 and the 12 from ΟΜΟΝΟΙΑ): on that one at once, and distance no longer moves them off it', () => {
    // Taken for the 040 by distance, along the road the 829 shares
    let state = placeOn(anySteps, starting(), fixAt(BOARD, T), T);
    state = placeOn(anySteps, state, fixAt(north(400, BOARD), T + 60_000), T + 60_000);
    assert.equal(anySteps[2].any[state.any].line, '040');
    // Its positions say the 829: on the 829 from the stop it was beside them
    state = follow.boardBus(anySteps, state, { leg: 0, line: '829', from: BOARD }, fixAt(north(400, BOARD), T + 70_000), T + 70_000);
    assert.deepEqual([anySteps[2].any[state.any].line, state.stop, state.known, state.moved], ['829', 1, 0, true]);
    // Where the roads part, on the 040's: still the 829 (off it, in time), not moved to the 040
    state = placeOn(anySteps, state, fixAt(north(800, BOARD), T + 120_000), T + 120_000);
    assert.equal(anySteps[2].any[state.any].line, '829');
    assert.notEqual(state.offSince, null);
});

test('known to be on a line from two of a last bus\'s stops: the ride from the stop nearest where the bus was beside them first', () => {
    const twice = waySteps({ ...anyBus, rides: [{ ...anyBus.rides[0], any: [...anyBus.rides[0].any,
        { board: 'bus:3', line: '829', along: FORK.slice(1).map(pair), past: [], route: 3, from: 1, to: 4 }] }] }, SYNTAGMA, DOOR, null);
    const waiting = placeOn(twice, starting(), fixAt(FORK[1], T), T);
    assert.equal(stepOf(twice, waiting).kind, 'wait');
    const known = follow.boardBus(twice, waiting, { leg: 0, line: '829', from: FORK[1] }, fixAt(FORK[2], T + 60_000), T + 60_000);
    assert.deepEqual([twice[2].any[known.any].board, known.stop], ['bus:3', 1]);
});

test('known to be on a bus they\'re already past, or of a line that isn\'t one of the ride\'s: as they were', () => {
    const steps = waySteps(bus, SYNTAGMA, DOOR, null);
    const last = placeOn(steps, onBus(STOPS[2], T), fixAt(STOPS[4], T + 60_000), T + 60_000);
    assert.equal(stepOf(steps, last).kind, 'last');
    const past = follow.boardBus(steps, last, { leg: 0, line: '040', from: BOARD }, fixAt(STOPS[4], T + 70_000), T + 70_000);
    assert.deepEqual({ ...past, moved: last.moved }, last);
    assert.equal(past.moved, false);
    const waiting = placeOn(anySteps, starting(), fixAt(BOARD, T), T);
    const other = follow.boardBus(anySteps, waiting, { leg: 0, line: '550', from: BOARD }, fixAt(north(400, BOARD), T + 60_000), T + 60_000);
    assert.deepEqual([stepOf(anySteps, other).kind, other.known], ['wait', undefined]);
});
