import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserModule } from './support/browser-modules.js';

// The bus the rider moves with (decision 91, tools/trip/client/bus-positions.js):
// which routes are asked for as they board, where they were at a moment, and
// the bus whose positions moved with them

const {
    BESIDE_METRES, busMovedWith, busPositionsUrl, HEADING_DEGREES, MAX_ROUTES, MOVED_METRES, MOVING, riderAt, routesDue, seenWith, SOON_SECONDS, TRAIL_MS, trailWith,
} = await browserModule('tools/trip/client/bus-positions.js');

// 8:30 on a weekday, in ms and in seconds from midnight
const AT = 8.5 * 3600;
const MS = AT * 1000;
// Metres north and east of a point
const north = (metres, from) => ({ lat: from.lat + metres / 111_195, lng: from.lng });
const east = (metres, from) => ({ lat: from.lat, lng: from.lng + metres / (111_195 * Math.cos(from.lat * Math.PI / 180)) });
// ΟΜΟΝΟΙΑ's stop, and the road north from it
const STOP = { lat: 37.9842, lng: 23.7281 };
// The rider's fix at `at` (ms), 5 m exact
const fix = (point, at, accuracy = 5) => ({ lat: point.lat, lng: point.lng, at, accuracy });
// A bus's position, as /api/bus-positions sends it
const position = (vehicle, point, at, heading = 0) => ({ vehicle, lat: point.lat, lng: point.lng, heading, at });

test('asked as /api/bus-positions with the routes', () => {
    assert.equal(busPositionsUrl(['1810', '5086']), '/api/bus-positions?routes=1810,5086');
});

test('the routes asked for: those of the ride\'s lines due at the stop, soonest first, once each, at most 4; soon when one is due within 2 minutes', () => {
    assert.equal(MAX_ROUTES, 4);
    assert.equal(SOON_SECONDS, 120);
    const bus = (route, line, minutes) => ({ route, vehicle: null, line, to: null, at: AT + minutes * 60 });
    const answer = { buses: [bus('5086', '12', 3), bus('1810', '057', 1), bus('2020', '1', 0), bus('1810', '057', 9), bus('3967', '051', 5), bus('1873', 'Α13', 6), bus('3922', '040', 7), bus(null, '057', 0)] };
    assert.deepEqual(routesDue(answer, ['057', '12'], AT), { routes: [{ route: '1810', line: '057' }, { route: '5086', line: '12' }], soon: true });
    assert.deepEqual(routesDue(answer, ['12', '051', 'Α13', '040', '057'], AT).routes.map(r => r.route), ['1810', '5086', '3967', '1873']);
    assert.deepEqual(routesDue(answer, ['12'], AT), { routes: [{ route: '5086', line: '12' }], soon: false });
    assert.deepEqual(routesDue(answer, ['12'], AT + 60).soon, true);
    assert.deepEqual(routesDue(undefined, ['12'], AT), { routes: [], soon: false });
    assert.deepEqual(routesDue({ buses: [], unavailable: true }, ['12'], AT), { routes: [], soon: false });
});

test('the rider\'s fixes kept to compare with: the last 3 minutes', () => {
    assert.equal(TRAIL_MS, 180_000);
    const trail = [fix(STOP, MS - 200_000), fix(STOP, MS - 180_000), fix(STOP, MS - 1_000)];
    assert.deepEqual(trailWith(trail, fix(STOP, MS)).map(f => f.at), [MS - 180_000, MS - 1_000, MS]);
});

test('each bus\'s positions so far: added once each, oldest first, by route and vehicle', () => {
    const a = position('10128', STOP, MS);
    const b = position('10128', north(100, STOP), MS + 30_000);
    let seen = seenWith(new Map(), { 1810: { buses: [b] }, 5086: { buses: [] } });
    seen = seenWith(seen, { 1810: { buses: [a, b] }, 5086: { unavailable: true } });
    assert.deepEqual([...seen.values()], [{ route: '1810', vehicle: '10128', positions: [a, b] }]);
});

test('where the rider was at a moment: between the fixes either side within 30 s, else a fix within 5 s; rough fixes don\'t count', () => {
    const trail = [fix(STOP, MS), fix(north(100, STOP), MS + 20_000), fix(north(500, STOP), MS + 120_000)];
    const at = riderAt(trail, MS + 10_000);
    assert.ok(Math.abs(at.lat - north(50, STOP).lat) < 1e-9);
    assert.deepEqual(riderAt(trail, MS + 20_000), { lat: trail[1].lat, lng: trail[1].lng });
    // 100 s between fixes: only within 5 s of one
    assert.deepEqual(riderAt(trail, MS + 24_000), { lat: trail[1].lat, lng: trail[1].lng });
    assert.equal(riderAt(trail, MS + 60_000), null);
    assert.equal(riderAt(trail, MS - 10_000), null, 'before the first fix');
    assert.equal(riderAt([fix(STOP, MS, BESIDE_METRES + 1)], MS), null);
});

// A rider on the bus: a fix a second as it pulls out of ΟΜΟΝΟΙΑ north,
// 5 m/s from MS + 10 s, and its positions where it was at those moments
const onTheBus = seconds => seconds <= 10 ? STOP : north((seconds - 10) * 5, STOP);
const riding = Array.from({ length: 100 }, (_, s) => fix(onTheBus(s), MS + s * 1000));
const seenOf = (...buses) => seenWith(new Map(), Object.fromEntries(buses.map(([route, list]) => [route, { buses: list }])));

test('the bus moved with: two positions in a row beside where the rider was then, the bus and the rider moving with each other faster than walking, the heading the rider\'s way', () => {
    assert.deepEqual([BESIDE_METRES, MOVED_METRES, MOVING, HEADING_DEGREES], [50, 50, 2, 45]);
    // At the stop with the rider, then 34 s on, 140 m up the road
    const theirs = [position('10128', STOP, MS + 5_000), position('10128', onTheBus(39), MS + 39_000, 0)];
    assert.deepEqual(busMovedWith(seenOf(['1810', theirs]), riding), { route: '1810', vehicle: '10128', from: { lat: STOP.lat, lng: STOP.lng } });
    // One position isn't enough
    assert.equal(busMovedWith(seenOf(['1810', theirs.slice(1)]), riding), null);
    // Each 20 m to the side of the rider: still theirs
    const aside = theirs.map(p => ({ ...p, ...east(20, p) }));
    assert.equal(busMovedWith(seenOf(['1810', aside]), riding)?.vehicle, '10128');
    // The rider's fixes too rough to tell
    assert.equal(busMovedWith(seenOf(['1810', theirs]), riding.map(f => ({ ...f, accuracy: 80 }))), null);
    // No fix of the rider's near those moments
    assert.equal(busMovedWith(seenOf(['1810', theirs]), riding.filter(f => f.at < MS + 20_000)), null);
});

test('not the bus moved with: one passing a rider who stands at the stop, one going the other way, one standing in traffic beside them, one 60 m off', () => {
    const waiting = Array.from({ length: 100 }, (_, s) => fix(STOP, MS + s * 1000));
    const passing = [position('1', north(-40, STOP), MS + 5_000), position('1', north(40, STOP), MS + 39_000)];
    assert.equal(busMovedWith(seenOf(['1810', passing]), waiting), null);
    // Its heading south as the rider goes north
    const backwards = [position('2', STOP, MS + 5_000, 180), position('2', onTheBus(39), MS + 39_000, 180)];
    assert.equal(busMovedWith(seenOf(['1810', backwards]), riding), null);
    // Both at the stop, 30 s apart: nobody has moved
    const standing = [position('3', STOP, MS + 1_000), position('3', STOP, MS + 9_000)];
    assert.equal(busMovedWith(seenOf(['1810', standing]), riding), null);
    // Moved with them, but 60 m to the side the second time
    const off = [position('4', STOP, MS + 5_000), position('4', east(60, onTheBus(39)), MS + 39_000)];
    assert.equal(busMovedWith(seenOf(['1810', off]), riding), null);
});

test('not the bus moved with: a bus as slow as the rider walking beside it, both under 2 m/s', () => {
    // Walking north at 1.5 m/s, a bus beside them in traffic at the same pace
    const walking = Array.from({ length: 100 }, (_, s) => fix(north(s * 1.5, STOP), MS + s * 1000));
    const crawling = [position('5', STOP, MS), position('5', north(51, STOP), MS + 34_000)];
    assert.equal(busMovedWith(seenOf(['1810', crawling]), walking), null);
});

test('of two buses moving with the rider (two lines bunched on one road), the one nearest them; with no heading, the rest decides', () => {
    const near = [position('10128', STOP, MS + 5_000), position('10128', onTheBus(39), MS + 39_000)];
    const behind = [position('7044', north(-30, STOP), MS + 5_000), position('7044', north(-30, onTheBus(39)), MS + 39_000)];
    assert.equal(busMovedWith(seenOf(['5086', behind], ['1810', near]), riding)?.route, '1810');
    const headless = near.map(p => ({ ...p, heading: null }));
    assert.equal(busMovedWith(seenOf(['1810', headless]), riding)?.vehicle, '10128');
});
