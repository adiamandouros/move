import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBuses, TIMETABLE_SCHEMA } from '../server/data/bus-timetable.js';
import { buildTrains } from '../server/data/build-suburban.js';
import { readFileSync } from 'fs';
import { PIRAEUS_EXITS } from './fixtures/piraeus.js';
import { busDay, changeExit, changeWalk, createPlanner, joinNetwork, MAX_RIDES, stationWalk, streetEnd, trainDay, walkSeconds } from '../tools/subway/client/city.js';
import { board, suburbanCurated, train } from './fixtures/railway.js';
import { findWays } from '../tools/subway/client/ways.js';

// The whole city for the trip search (tools/subway/client/city.js): a day of
// buses.json and of trains.json as the search reads them. The search itself, its walks and the
// ways it finds are tested on the planner lab's trips (planner-lab.test.js).

const H8 = 8 * 3600;
const DAY = 86_400;
const place = (code, n) => ({ code, el: `Στάση ${code}`, en: '', lat: 37.97 + n * 0.01, lng: 23.7 });
const network = {
    lines: [{ code: 'L1', line: '040', name: { el: '040', en: '040' } }],
    routes: { L1: [{ code: '3922', type: '1', name: { el: 'Α - Β', en: 'A - B' } }] },
    stops: { 3922: { at: '', stops: ['1', '2', '3'].map((code, i) => place(code, i)) } },
};
// Weekdays: 08:00 and 08:10; Saturday: one at 23:50 that's still out at 00:10
const week = {
    schema: TIMETABLE_SCHEMA, feed: { modified: '2026-08-06', validFrom: '2026-08-03', validTo: '2026-08-24' },
    routes: [{
        line: '040', mode: 'bus', stops: ['1', '2', '3'], profiles: [[0, 124, 1200]],
        patterns: [[], [[H8, 0], [H8 + 600, 0]], [[DAY - 600, 0]]], days: [0, 1, 1, 1, 1, 1, 2],
    }],
};
const buses = buildBuses(week, network, { rides: [] }).data;

test('a day of buses.json is the day it was built from, to the 10 s', () => {
    assert.deepEqual(busDay(buses, 3), {
        day: 3,
        // With each stop's English, '' where it's the Greek in Latin letters
        stops: { 1: [37.97, 23.7, 'Στάση 1', ''], 2: [37.98, 23.7, 'Στάση 2', ''], 3: [37.99, 23.7, 'Στάση 3', ''] },
        routes: [{ line: '040', mode: 'bus', code: '3922', stops: ['1', '2', '3'], profiles: [[0, 120, 1200]], trips: [[H8, 0], [H8 + 600, 0]] }],
    });
});

test('after midnight, last night\'s buses still on the road come first, at times before it', () => {
    // Sunday: Saturday's 23:50 gets to its last stop at 00:10, so it's still out
    assert.deepEqual(busDay(buses, 0).routes[0].trips, [[-600, 0]]);
    // Monday: Sunday has none, so only Monday's own
    assert.deepEqual(busDay(buses, 1).routes[0].trips, [[H8, 0], [H8 + 600, 0]]);
    // Friday's last bus left at 08:10, long gone by Saturday
    assert.deepEqual(busDay(buses, 6).routes[0].trips, [[DAY - 600, 0]]);
});

test('a route with no trips that day isn\'t in it, nor are stops only it calls at', () => {
    const quiet = { ...buses, routes: [{ ...buses.routes[0], days: [0, 0, 0, 0, 0, 0, 0] }] };
    assert.deepEqual(busDay(quiet, 3), { day: 3, stops: {}, routes: [] });
});

test('each stop has its names and each route where it goes: a bus\'s last stop, and which of OASA\'s routes it is', () => {
    const { stops, routes } = joinNetwork({ schema: 1, stations: {}, lines: {} }, busDay(buses, 3), 3);
    assert.deepEqual(stops.map(stop => [stop.id, stop.names]), [1, 2, 3].map(n => [`bus:${n}`, { el: `Στάση ${n}`, en: '' }]));
    assert.deepEqual(routes[0].toward, { el: 'Στάση 3', en: '' });
    // As OASA's live times name it (the Trip page's live times, decision 35)
    assert.equal(routes[0].code, '3922');
});

test('the search rides the day\'s buses, from the stops a walk away', () => {
    const rail = { schema: 1, stations: {}, lines: {} };
    const planner = createPlanner(joinNetwork(rail, busDay(buses, 3), 3));
    const from = planner.near({ lat: 37.9701, lng: 23.7 }, 300);
    const to = planner.near({ lat: 37.9899, lng: 23.7 }, 300);
    planner.search(from, H8 - 120, { egress: to });
    assert.equal(planner.arrival(to).at > H8 + 1200, true, 'the 08:00 bus, then the walk to the door');
    assert.equal(planner.arrival(to).at < H8 + 1800, true, 'not the 08:10');
});

test('a bus that can be caught at more than one stop is boarded at the one the rider gets to first, not the first along its route: the same arrival, less walking', () => {
    // The 040 north from stop 1 (08:00) by stop 2 (08:02) to stop 3; the
    // rider 390 m south of stop 2, 720 m north of stop 1 at 07:45, so can
    // walk back to stop 1 in time. The tram ride of 7 Dec: 643 m back to
    // Evangeliki Scholi for the tram passing Agia Paraskevi, 155 m away
    const rail = { schema: 1, stations: {}, lines: {} };
    const planner = createPlanner(joinNetwork(rail, busDay(buses, 3), 3));
    const here = { lat: 37.9765, lng: 23.7 };
    const from = planner.near(here, 15 * 60);
    const to = planner.near({ lat: 37.9899, lng: 23.7 }, 300);
    const stopAt = code => planner.stops.findIndex(stop => stop.id === `bus:${code}`);
    assert.ok(walkSeconds(here, planner.stops[stopAt('1')]) < 15 * 60, 'stop 1 within reach');
    const [way] = findWays(planner, from, to, H8 - 15 * 60);
    assert.deepEqual(way.legs.map(leg => [leg.line, planner.stops[leg.board].id, leg.boards]), [['040', 'bus:2', H8 + 120]], 'the 08:00, at stop 2');
    assert.ok(way.walk < walkSeconds(here, planner.stops[stopAt('1')]), 'walking less than to stop 1');
    planner.search(from, H8 - 15 * 60, { egress: to });
    assert.equal(way.at, planner.arrival(to).at, 'there as soon as it can be');
});

// trains.json (decision 41): Sunday the 8th as the fixture's board has it,
// with a train on Saturday the 7th that's still running after midnight
const trains = buildTrains({
    '2026-11-07': { schedules: [train('2026-11-07', '1290', [['o1', '23:40'], ['o2', '23:55'], ['o3', '24:45']]), train('2026-11-07', '1288', [['o1', '20:00'], ['o3', '21:05']])] },
    '2026-11-08': board('2026-11-08'),
}, suburbanCurated()).data;

test('a day of trains.json: its own trains, and the day before\'s still running after midnight at times before it', () => {
    const day = trainDay(trains, '2026-11-08');
    assert.equal(day.stations, trains.stations);
    assert.equal(day.walks, trains.walks);
    assert.deepEqual(day.outside, ['airport']);
    assert.deepEqual(day.routes, [
        // Saturday's 23:40 gets to the airport at 00:45, so it's still out; its 20:00 isn't
        { line: 'A1', stops: ['piraeus', 'athens', 'airport'], profiles: [[0, 900, 3900]], trips: [[-1200, 0, '1290']] },
        ...trains.dates['2026-11-08'],
    ]);
    // Saturday: the day before it wasn't fetched
    assert.deepEqual(trainDay(trains, '2026-11-07').routes, trains.dates['2026-11-07']);
    // A day with no board: no trains at all, so the Trip page can say so
    assert.equal(trainDay(trains, '2026-11-09'), null);
});

test('the trains\' stations are stops with their names, their routes the suburban railway\'s, going where their last station is', () => {
    const { stops, routes, index } = joinNetwork({ schema: 1, stations: {}, lines: {} }, busDay(buses, 0), 0, trainDay(trains, '2026-11-08'));
    const station = stops[index.get('train:athens')];
    assert.deepEqual([station.lat, station.lng, station.names], [37.99284, 23.72015, { el: 'Αθήνα', en: 'Athens' }]);
    assert.equal(station.station, undefined, 'not a metro station');
    // Outside OASA's ticket: the airport's
    assert.equal(stops[index.get('train:airport')].oasaTicket, false);
    assert.equal(station.oasaTicket, undefined);
    const suburban = routes.filter(route => route.mode === 'suburban');
    assert.deepEqual(suburban.map(route => [route.line, route.stops.map(i => stops[i].id), route.toward.en, route.trips.length]), [
        ['A1', ['train:piraeus', 'train:athens', 'train:airport'], 'Airport', 1],
        ['A1', ['train:piraeus', 'train:athens', 'train:airport'], 'Airport', 2],
        ['A1', ['train:airport', 'train:athens', 'train:piraeus'], 'Piraeus', 1],
    ]);
    // Each trip's time at each station
    assert.deepEqual(suburban[1].trips, [[8 * 3600, 8 * 3600 + 900, 8 * 3600 + 3900], [9 * 3600, 9 * 3600 + 900, 9 * 3600 + 3900]]);
    // and its train, as live times name it (decision 42); a copy of trains.json from before has none
    assert.deepEqual(suburban.map(route => route.numbers), [['1290'], ['1200', '1202'], ['1201']]);
    const older = structuredClone(trains);
    for (const routes of Object.values(older.dates)) for (const route of routes) route.trips = route.trips.map(([start, profile]) => [start, profile]);
    assert.deepEqual(joinNetwork({ schema: 1, stations: {}, lines: {} }, busDay(buses, 0), 0, trainDay(older, '2026-11-08')).routes
        .filter(route => route.mode === 'suburban').map(route => route.numbers), [[null], [null, null], [null]]);
    // Without trains, no stations and no trains
    assert.equal(joinNetwork({ schema: 1, stations: {}, lines: {} }, busDay(buses, 0), 0).routes.filter(route => route.mode === 'suburban').length, 0);
});

test('the search rides the day\'s trains, from the stations a walk away', () => {
    const planner = createPlanner(joinNetwork({ schema: 1, stations: {}, lines: {} }, busDay(buses, 0), 0, trainDay(trains, '2026-11-08')));
    // Near Athens station, to near the airport's
    const from = planner.near({ lat: 37.9935, lng: 23.7205 }, 600);
    const to = planner.near({ lat: 37.9372, lng: 23.9440 }, 600);
    planner.search(from, 8 * 3600, { egress: to });
    const [leg] = planner.journey(planner.arrival(to).stop, MAX_RIDES).legs;
    assert.deepEqual([leg.mode, leg.line, planner.stops[leg.board].id, planner.stops[leg.alight].id, leg.boards], ['suburban', 'A1', 'train:athens', 'train:airport', 8 * 3600 + 900]);
});

test('a known walk is the search\'s, either way round and however far, with its note; one to a stop the network doesn\'t have is left out', () => {
    const rail = { schema: 1, stations: {}, lines: {} };
    const date = '2026-11-08';
    // From the airport to Athens, then from Piraeus to Ano Liosia; Piraeus and Athens are 8 km apart, so it takes the walk between them
    const day = {
        ...trainDay(buildTrains({ [date]: { schedules: [
            train(date, '1', [['o3', '08:00'], ['o2', '08:40']]),
            train(date, '2', [['o1', '08:50'], ['o4', '09:30']]),
        ] } }, suburbanCurated()).data, date),
        walks: [['train:piraeus', 'train:athens', 300, { el: 'Σήμα', en: 'A note' }], ['train:athens', 'rail:b', 240]],
    };
    const network = joinNetwork(rail, busDay(buses, 0), 0, day);
    const [piraeus, athens] = ['train:piraeus', 'train:athens'].map(id => network.index.get(id));
    assert.deepEqual(network.knownWalks, [[piraeus, athens, 300, { el: 'Σήμα', en: 'A note' }]], 'rail:b isn\'t in this network');
    const planner = createPlanner(network);
    assert.deepEqual(planner.walkNote(athens, piraeus), { el: 'Σήμα', en: 'A note' });
    assert.equal(planner.walkNote(athens, network.index.get('train:airport')), null);
    const from = planner.near({ lat: 37.9372, lng: 23.9445 }, 300);
    const to = planner.near({ lat: 38.0708, lng: 23.7099 }, 300);
    planner.search(from, 7 * 3600 + 55 * 60, { egress: to });
    const { legs } = planner.journey(planner.arrival(to).stop, MAX_RIDES);
    assert.deepEqual(legs.map(leg => [planner.stops[leg.board].id, planner.stops[leg.alight].id, leg.boards, leg.walkBefore]), [
        ['train:airport', 'train:athens', 8 * 3600, 0],
        // Off at 08:40, 5 minutes on foot and the minute after a walk: the 08:50
        ['train:piraeus', 'train:liosia', 8 * 3600 + 50 * 60, 300],
    ]);
});

// ── A metro station's exits (decision 51) ─────────────────────────────────────

// A station with an exit north that only has an escalator up (a way out
// only), one south by the stairs, and one east with how it's reached not
// recorded; a bus stop 300 m north and one 300 m east
const north = 0.001;
const metro = {
    id: 'rail:m', name: 'Μ', station: 'm', lat: 37.97, lng: 23.7,
    exits: [
        { name: { el: 'Βόρεια', en: 'North' }, at: [37.97 + north, 23.7], way: ['escalator-up'] },
        { name: { el: 'Νότια', en: 'South' }, at: [37.97 - north, 23.7], way: ['stairs'] },
        { at: [37.97, 23.7015] },
    ],
};
const stopNorth = { id: 'bus:n', name: 'Β', lat: 37.97 + 3 * north, lng: 23.7 };
const stopEast = { id: 'bus:e', name: 'Α', lat: 37.97, lng: 23.704 };
const exitAt = (station, i) => ({ lat: station.exits[i].at[0], lng: station.exits[i].at[1] });

test('a walk goes through the nearest exit that goes its way: in by the stairs or an escalator down, out by the stairs or an escalator up', () => {
    assert.deepEqual(streetEnd(metro, stopNorth, 'out'), { exit: 0, at: exitAt(metro, 0) }, 'out by the escalator up, north');
    assert.equal(streetEnd(metro, stopNorth, 'in').exit, 2, 'not in by an escalator that only goes up: the nearest other');
    assert.equal(streetEnd(metro, { lat: 37.96, lng: 23.7 }, 'in').exit, 1, 'south, by the stairs');
    assert.equal(streetEnd(metro, stopEast, 'in').exit, 2, 'one with no way recorded goes both ways');
    assert.equal(streetEnd(metro, stopEast, 'out').exit, 2);
    assert.deepEqual(streetEnd({ lat: 37.97, lng: 23.7 }, stopNorth, 'in'), { exit: null, at: { lat: 37.97, lng: 23.7 } }, 'no exits: the station itself');
    assert.deepEqual(stationWalk(metro, stopNorth, 'out'), { exit: 0, seconds: walkSeconds(stopNorth, exitAt(metro, 0)) });
});

test('a change walks out of a metro station by the exit nearest the other stop, and into one by its way in nearest where the walk comes from', () => {
    assert.deepEqual(changeWalk(metro, stopNorth), { out: 0, in: null, seconds: walkSeconds(exitAt(metro, 0), stopNorth) });
    assert.deepEqual(changeWalk(stopNorth, metro), { out: null, in: 2, seconds: walkSeconds(stopNorth, exitAt(metro, 2)) });
    assert.deepEqual(changeWalk(stopNorth, stopEast), { out: null, in: null, seconds: walkSeconds(stopNorth, stopEast) }, 'between two bus stops, the straight line');
});

test('the stops near a place are timed through the exits the way the rider walks, and how far a stop is stays to where it is', () => {
    const planner = createPlanner({ stops: [metro, stopNorth, stopEast], routes: [] });
    const door = { lat: 37.97 + 2 * north, lng: 23.7 };
    const seconds = (list, stop) => list[list.indexOf(stop) + 1];
    assert.equal(seconds(planner.near(door, 600, -1, 'out'), 0), Math.floor(walkSeconds(door, exitAt(metro, 0))), 'out by the north exit');
    assert.equal(seconds(planner.near(door, 600, -1, 'in'), 0), Math.floor(walkSeconds(door, exitAt(metro, 2))), 'in by the east one');
    assert.equal(seconds(planner.near(door, 600), 0), Math.floor(walkSeconds(door, metro)), 'no way: to where the station is');
    // 200 m from where the station is, 100 m from its north exit: a limit between the two keeps it out, as it was
    const limit = Math.floor(walkSeconds(door, metro)) - 1;
    assert.ok(walkSeconds(door, exitAt(metro, 0)) < limit);
    assert.equal(planner.near(door, limit, -1, 'out').indexOf(0), -1);
    // A change from the station to the bus stop north, and back
    assert.equal(seconds(planner.walks[0], 1), Math.floor(changeWalk(metro, stopNorth).seconds));
    assert.equal(seconds(planner.walks[1], 0), Math.floor(changeWalk(stopNorth, metro).seconds));
    assert.deepEqual(planner.walkExits(0, 1), { out: 0, in: null });
    assert.deepEqual(planner.walkExits(1, 0), { out: null, in: 2 });
});

test('a known walk keeps its minutes, and names the exit it goes through only where it\'s said', () => {
    const tram = { id: 'rail:t', name: 'Τ', station: 't', lat: 37.97, lng: 23.7005 };
    const planner = createPlanner({ stops: [metro, tram, stopNorth], routes: [], knownWalks: [[0, 1, 240, null, [1]], [1, 2, 300]] });
    assert.equal(planner.walks[0][planner.walks[0].indexOf(1) + 1], 240);
    assert.deepEqual(planner.walkExits(0, 1), { out: 1, in: null });
    assert.deepEqual(planner.walkExits(1, 0), { out: null, in: 1 });
    assert.deepEqual(planner.walkExits(2, 1), { out: null, in: null });
});

// Piraeus as two buildings (test/fixtures/piraeus.js, decision 73); the
// suburban station north-east, a bus stop on the port side, west
const piraeus = { id: 'rail:piraeus', name: 'Πειραιάς', station: 'piraeus', lat: 37.94806, lng: 23.64228, exits: PIRAEUS_EXITS };
const suburbanPiraeus = { id: 'train:piraeus', name: 'Πειραιάς', lat: 37.94913, lng: 23.64372 };
const portStop = { id: 'bus:p', name: 'Λ', lat: 37.9481, lng: 23.6416 };

test('at a station that\'s two buildings, a walk goes through an exit of the ride\'s line, and with no line through any', () => {
    assert.equal(streetEnd(piraeus, portStop, 'out').exit, 0, 'any line: the port\'s exit');
    assert.equal(streetEnd(piraeus, portStop, 'out', 'M3').exit, 0);
    assert.equal(streetEnd(piraeus, portStop, 'out', 'M1').exit, 2, 'off the M1, its own exit toward the port');
    assert.equal(streetEnd(piraeus, portStop, 'in', 'M1').exit, 2);
    assert.equal(streetEnd(metro, stopNorth, 'out', 'M1').exit, 0, 'an exit that doesn\'t say serves every line');
    assert.deepEqual(changeWalk(piraeus, portStop, { from: 'M1' }), { out: 2, in: null, seconds: walkSeconds(exitAt(piraeus, 2), portStop) });
    assert.deepEqual(changeWalk(portStop, piraeus, { to: 'M3' }), { out: null, in: 0, seconds: walkSeconds(portStop, exitAt(piraeus, 0)) });
});

test('a change between a station\'s two buildings leaves by the exit nearest the other building\'s: Odissou Square from the M3, the stairs beside it from the M1', () => {
    assert.equal(changeExit(piraeus, 'M3', 'M1'), 1, 'M3 to M1: out by Odissou Square');
    assert.equal(changeExit(piraeus, 'M1', 'M3'), 3, 'M1 to M3: out by the stairs beside it');
    assert.equal(changeExit(piraeus, 'M3', 'M3'), null, 'the same building');
    assert.equal(changeExit(metro, 'M1', 'M3'), null, 'one building: no exit says its lines');
    const shared = { ...piraeus, exits: [...piraeus.exits, { at: [37.948, 23.6425] }] };
    assert.equal(changeExit(shared, 'M3', 'M1'), null, 'an exit serving both lines: one building after all');
    assert.equal(changeExit({ exits: piraeus.exits.slice(0, 2) }, 'M3', 'M1'), null, 'no exit for the M1');
});

test('a known walk at a station that\'s two buildings goes through the exit it says from a line that exit serves, and from another line through that line\'s nearest', () => {
    const planner = createPlanner({ stops: [piraeus, suburbanPiraeus], routes: [], knownWalks: [[1, 0, 240, null, [1]]] });
    assert.deepEqual(planner.walkExits(0, 1, { from: 'M3' }), { out: 1, in: null }, 'from the M3: Odissou Square, as said');
    // By the straight line the M1's stairs are about a metre nearer the
    // trains than its level exit on Akti Kondyli
    assert.deepEqual(planner.walkExits(0, 1, { from: 'M1' }), { out: 3, in: null }, 'from the M1: its exit nearest the trains');
    assert.deepEqual(planner.walkExits(1, 0, { to: 'M1' }), { out: null, in: 3 });
    assert.deepEqual(planner.walkExits(0, 1), { out: 1, in: null }, 'no line: as said');
});

test('a known walk that says a list of exits goes through the first serving the ride\'s line: Akti Kondyli from the M1, Odissou Square from the M3 (decision 102)', () => {
    const planner = createPlanner({ stops: [piraeus, suburbanPiraeus], routes: [], knownWalks: [[1, 0, 240, null, [2, 1, 3]]] });
    assert.deepEqual(planner.walkExits(0, 1, { from: 'M1' }), { out: 2, in: null }, 'from the M1: by Akti Kondyli, not the stairs a metre nearer');
    assert.deepEqual(planner.walkExits(1, 0, { to: 'M1' }), { out: null, in: 2 });
    assert.deepEqual(planner.walkExits(0, 1, { from: 'M3' }), { out: 1, in: null }, 'from the M3: Odissou Square');
    assert.deepEqual(planner.walkExits(1, 0, { to: 'M3' }), { out: null, in: 1 });
});

test('the suburban railway\'s walks to the metro go through the exits suburban.json names, where the station has them, in its order (decision 102)', () => {
    const rail = { stations: { piraeus: { name: { el: 'Πειραιάς', en: 'Piraeus' }, coords: [piraeus.lat, piraeus.lng], lines: ['M1', 'M3'], exits: piraeus.exits } }, lines: {} };
    /** @param {import('../tools/subway/client/city.js').Trains['walks']} walks */
    const known = walks => {
        /** @type {import('../tools/subway/client/city.js').Trains} */
        const trains = {
            stations: { piraeus: [suburbanPiraeus.lat, suburbanPiraeus.lng, 'Πειραιάς', 'Piraeus'], athens: [37.99, 23.72, 'Αθήνα', 'Athens'] },
            walks, outside: [], routes: [],
        };
        const network = joinNetwork(rail, { day: 3, stops: {}, routes: [] }, 3, trains);
        const at = id => network.index.get(id);
        return { walks: network.knownWalks, piraeus: at('train:piraeus'), athens: at('train:athens'), metro: at('rail:piraeus') };
    };
    const one = known([['train:piraeus', 'rail:piraeus', 240, null, 'Πλατεία Οδησσού'], ['train:athens', 'rail:piraeus', 900, { el: 'Μ', en: 'N' }, 'Άγνωστη']]);
    assert.deepEqual(one.walks, [
        [one.piraeus, one.metro, 240, null, [1, 3]],
        [one.athens, one.metro, 900, { el: 'Μ', en: 'N' }],
    ], 'Odissou Square, the M3\'s and the M1\'s by that name; an exit the station doesn\'t have, none');
    const listed = known([['train:piraeus', 'rail:piraeus', 240, null, ['Ακτή Κονδύλη', 'Άγνωστη', 'Πλατεία Οδησσού']]]);
    assert.deepEqual(listed.walks, [[listed.piraeus, listed.metro, 240, null, [2, 1, 3]]], 'in the order said, one it doesn\'t have left out');
});

test('the tram\'s walks to the metro are the search\'s known walks, with the exit tram.json says they go through', () => {
    const rail = JSON.parse(readFileSync(new URL('browser/data/rail.json', import.meta.url), 'utf8'));
    const network = joinNetwork(rail, busDay(buses, 3), 3);
    const [syntagma, tram] = ['rail:syntagma', 'rail:syntagma-tram'].map(id => network.index.get(id));
    const walk = network.knownWalks.find(([a, b]) => [a, b].includes(syntagma) && [a, b].includes(tram));
    assert.deepEqual([walk[2], rail.stations.syntagma.exits[walk[4][0]].name.en, walk[4].length], [240, 'Amalias/National Garden', 1]);
    assert.equal(network.stops[syntagma].exits, rail.stations.syntagma.exits);
    assert.equal(network.stops[tram].exits, undefined);
});
