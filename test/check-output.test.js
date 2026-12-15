import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { checkOutput, shrinkage } from '../server/data/check-output.js';

// The checks a build's files pass before the site serves them
// (server/data/check-output.js). The browser tests' copies of the real files
// are the reference: they must pass, and breaking any one thing must not.

const real = name => JSON.parse(readFileSync(new URL(`./browser/data/${name}`, import.meta.url), 'utf8'));
const rail = () => real('rail.json');
const bus = () => real('bus-stops.json');
const lines = () => real('bus-lines.json');
const reference = { 'rail.json': rail, 'bus-stops.json': bus, 'bus-lines.json': lines };

test('the real rail.json, bus-stops.json and bus-lines.json pass', () => {
    assert.deepEqual(checkOutput('rail.json', rail()), []);
    assert.deepEqual(checkOutput('bus-stops.json', bus()), []);
    assert.deepEqual(checkOutput('bus-lines.json', lines()), []);
});

// A time for each day, all night on Saturday
const WEEK = [19_800, 19_800, 19_800, 19_800, 19_800, 19_800, null];

test('STASY\'s first and last trains on the stops pass when they\'re right', () => {
    const r = rail();
    r.hours = { fetched: '2026-10-01' };
    const stops = Object.values(r.lines.M2.directions)[0].stops;
    stops[0].hours = [{ to: stops[1].station, first: WEEK, last: WEEK }, { to: stops.at(-1).station, first: WEEK, last: WEEK }];
    assert.deepEqual(checkOutput('rail.json', r), []);
});

const broken = {
    'rail.json': [
        ['no schema', r => { delete r.schema; }, /no schema number/],
        ['dates the wrong way round', r => { r.feed.validFrom = '2027-01-01'; }, /validFrom 2027-01-01 is after validTo/],
        ['a weekday missing from the week', r => { delete r.feed.week.sat; }, /feed\.week\.sat/],
        ['other positions', r => { r.positions = ['front', 'back']; }, /positions must be/],
        ['no stations', r => { r.stations = {}; }, /no stations/],
        ['a station without its Greek name', r => { r.stations.syntagma.name.el = ''; }, /station syntagma: needs a name/],
        ['a station at 0,0', r => { r.stations.syntagma.coords = [0, 0]; }, /station syntagma: coordinates \[0,0\] aren't in Attica/],
        ['a station on an unknown line', r => { r.stations.syntagma.lines.push('M9'); }, /station syntagma: unknown line M9/],
        ['a line without a colour', r => { r.lines.M1.color = 'green'; }, /line M1: needs a name and a #rgb or #rrggbb colour/],
        ['a stop at an unknown station', r => { Object.values(r.lines.M2.directions)[0].stops[0].station = 'nowhere'; }, /unknown station nowhere/],
        ['an unknown exit position', r => { Object.values(r.lines.M2.directions)[0].stops[0].exits = ['middle']; }, /unknown position middle/],
        ['a week of six days', r => { Object.values(r.lines.M3.directions)[0].timetable.days.pop(); }, /a pattern for each of the 7 days/],
        ['a profile pointing past the last stop', r => { Object.values(r.lines.M1.directions)[0].timetable.profiles[0].stops[0] = 999; }, /points at a stop that doesn't exist/],
        ['a profile going back in time', r => { Object.values(r.lines.M1.directions)[0].timetable.profiles[0].offsets.reverse(); }, /goes back in time/],
        ['a date that isn\'t one', r => { Object.values(r.lines.M1.directions)[0].timetable.dates = { '28/10/2026': 0 }; }, /dates need to be YYYY-MM-DD/],
        ['a date pointing at no pattern', r => { Object.values(r.lines.M1.directions)[0].timetable.dates = { '2026-10-28': 99 }; }, /a date points at a pattern that doesn't exist/],
        ['no trips at all', r => { const t = Object.values(r.lines.M1.directions)[0].timetable; t.patterns = t.patterns.map(() => []); }, /no trips on any day/],
        ['STASY\'s copy without its date', r => { r.hours = { fetched: 'recently' }; }, /hours\.fetched must be YYYY-MM-DD/],
        ['first and last trains to a stop behind', r => { const stops = Object.values(r.lines.M2.directions)[0].stops; stops[1].hours = [{ to: stops[0].station, first: WEEK, last: WEEK }]; }, /hours to .*, which isn't further on/],
        ['first and last trains for six days', r => { const stops = Object.values(r.lines.M2.directions)[0].stops; stops[0].hours = [{ to: stops[1].station, first: WEEK.slice(1), last: WEEK }]; }, /need a first time or null for each of the 7 days/],
        ['first and last trains as text', r => { const stops = Object.values(r.lines.M2.directions)[0].stops; stops[0].hours = [{ to: stops[1].station, first: WEEK, last: Array(7).fill('00:30') }]; }, /need a last time or null for each of the 7 days/],
    ],
    'bus-stops.json': [
        ['other fields', b => { b.fields = ['code', 'lat', 'lng']; }, /fields must be/],
        ['no stops', b => { b.stops = []; }, /no stops/],
        ['a code the live times can\'t use', b => { b.stops[0][0] = '-2'; }, /the code must be numeric/],
        ['a stop listed twice', b => { b.stops.push([...b.stops[0]]); }, /listed twice/],
        ['a stop outside Attica', b => { b.stops[0][1] = 40.6; }, /aren't in Attica/],
        ['a stop without its Greek name', b => { b.stops[0][3] = ''; }, /no Greek name/],
        ['a stop without lines', b => { b.stops[0][5] = []; }, /needs its line numbers/],
    ],
    'bus-lines.json': [
        ['no schema', l => { delete l.schema; }, /no schema number/],
        ['no lines', l => { l.lines = []; }, /no lines/],
        ['a line without its number', l => { l.lines[0].line = ''; }, /needs its number/],
        ['a line listed twice', l => { l.lines.push(l.lines[0]); }, /line "040": listed twice/],
        ['a line without its English name', l => { l.lines[0].name.en = ''; }, /needs its name in Greek and English/],
        ['no directions', l => { l.lines[0].directions = []; }, /needs one or two directions/],
        ['three directions', l => { l.lines[0].directions.push(l.lines[0].directions[0]); }, /needs one or two directions/],
        ['a direction going nowhere', l => { l.lines[0].directions[0].to = { el: 'ΠΟΥΘΕΝΑ', en: '' }; }, /direction 0: needs where it goes, in Greek and English/],
        ['a direction without its route', l => { delete l.lines[0].directions[1].route; }, /direction 1: needs its OASA route code/],
        ['a direction with one stop', l => { l.lines[0].directions[1].stops = ['10341']; }, /direction 1: fewer than two stops/],
        ['a code the live times can\'t use', l => { l.lines[0].directions[0].stops[0] = '-2'; }, /stop codes must be numeric/],
    ],
};
for (const [name, cases] of Object.entries(broken)) {
    for (const [what, breakIt, expected] of cases) {
        test(`${name} fails with ${what}`, () => {
            const data = reference[name]();
            breakIt(data);
            const problems = checkOutput(name, data);
            assert.ok(problems.some(p => expected.test(p)), `${expected} in ${JSON.stringify(problems)}`);
        });
    }
}

test('a short colour is fine, as in CSS', () => {
    const r = rail();
    r.lines.M1.color = '#0a0';
    assert.deepEqual(checkOutput('rail.json', r), []);
});

test('at most ten problems are listed, then how many more', () => {
    const b = bus();
    for (const row of b.stops) row[3] = '';
    const problems = checkOutput('bus-stops.json', b);
    assert.equal(problems.length, 11);
    assert.match(problems[10], new RegExp(`… and ${b.stops.length - 10} more`));
});

test('a file with under 80% of the last good one\'s stations or stops is held back', () => {
    const before = bus();
    const after = bus();
    after.stops = after.stops.slice(0, Math.floor(before.stops.length * 0.79));
    assert.match(shrinkage('bus-stops.json', after, before)[0], /has \d+ stops, the last good build had \d+; if that's right, rebuild with --force/);
    after.stops = bus().stops.slice(0, Math.ceil(before.stops.length * 0.8));
    assert.deepEqual(shrinkage('bus-stops.json', after, before), []);

    const smaller = rail();
    for (const id of Object.keys(smaller.stations).slice(0, 20)) delete smaller.stations[id];
    assert.match(shrinkage('rail.json', smaller, rail())[0], /has 46 stations, the last good build had 66/);
    // No previous build: nothing to compare with
    assert.deepEqual(shrinkage('rail.json', smaller, null), []);

    const fewer = lines();
    fewer.lines = fewer.lines.slice(0, 1);
    assert.match(shrinkage('bus-lines.json', fewer, lines())[0], /bus-lines\.json has 1 lines, the last good build had 2/);
});

test('bus-schedules.json: each line once, its own days, its ways, and each day\'s trips [start, ride, way] in minutes by start', () => {
    const way = (route, stops, extra = {}) => ({ route, stops, share: stops.map((_, i) => Math.round(i / (stops.length - 1) * 1000)), ...extra });
    const good = () => ({
        schema: 3, today: { date: '2026-12-03', day: 'weekday' },
        lines: [{ line: '040', mode: 'bus', from: 'oasa', at: '2026-12-03', days: [[1, 2, 3, 4], [5], [6, 0]], directions: [
            { ways: [way('3922', ['10183', '400191', '10341']), way('3924', ['10183', '400191', '60860', '10341'], { hours: [[1320, 360]], note: 'ΑΠΟ ΖΑΠΠΕΙΟ' })],
                trips: [[[290, 45, 1], [300, 45, 0], [1470, 45, 1]], [], [[300, 40, 0]]] },
            { ways: [way('3923', ['10341', '10183'])], trips: [[[310, 45, 0]], [], []] },
        ] }, { line: '2', mode: 'trolley', from: 'feed', at: '2026-08-06', days: [[1, 2, 3, 4, 5, 6, 0]], directions: [{ ways: [way('2001', ['10001', '10002'])], trips: [[[360, 30, 0]]] }] }],
    });
    assert.deepEqual(checkOutput('bus-schedules.json', good()), []);
    assert.deepEqual(checkOutput('bus-schedules.json', { ...good(), today: null }), []);
    /** @type {[string, (d: ReturnType<typeof good>) => void, RegExp][]} */
    const broken = [
        ['no schema', d => { delete d.schema; }, /no schema number/],
        ['today wrong', d => { d.today.day = 'friday'; }, /today must be null or \{ date, day \}/],
        ['no lines', d => { d.lines = []; }, /no lines/],
        ['a line twice', d => { d.lines[1].line = '040'; }, /line "040": needs its number, once/],
        ['an unknown source', d => { d.lines[0].from = 'guess'; }, /line "040": needs its mode, where its times are from, and when/],
        ['three directions', d => { d.lines[0].directions.push(d.lines[0].directions[0]); }, /needs one or two directions/],
        ['no days', d => { delete d.lines[1].days; }, /line "2": its days must have every day of the week once/],
        ['a day of the week missing', d => { d.lines[0].days[2] = [6]; }, /line "040": its days must have every day of the week once/],
        ['a day of the week twice', d => { d.lines[0].days[1] = [5, 4]; }, /line "040": its days must have every day of the week once/],
        ['a day with no days of the week', d => { d.lines[0].days.push([]); }, /line "040": its days must have every day of the week once/],
        ['not a day of the week', d => { d.lines[1].days = [[1, 2, 3, 4, 5, 6, 7]]; }, /line "2": its days must have every day of the week once/],
        ['a day\'s trips missing', d => { d.lines[0].directions[1].trips.pop(); }, /line "040", direction 1: needs trips for each of its days/],
        ['out of order', d => { d.lines[0].directions[0].trips[0].reverse(); }, /direction 0: day 0 must be trips/],
        ['seconds, not minutes', d => { d.lines[0].directions[0].trips[2][0] = [18_000, 2_400, 0]; }, /direction 0: day 2 must be trips/],
        ['a ride of nothing', d => { d.lines[1].directions[0].trips[0][0][1] = 0; }, /line "2", direction 0: day 0 must be trips/],
        ['no way', d => { d.lines[0].directions[0].trips[0][0][2] = 2; }, /direction 0: day 0 must be trips \[start, ride, way\]/],
        ['the shape before ways', d => { d.lines[1].directions[0].trips[0][0] = [360, 30]; }, /line "2", direction 0: day 0 must be trips/],
        ['the shape before own days', d => { d.lines[1].directions[0] = { ways: d.lines[1].directions[0].ways, weekday: [[360, 30, 0]], saturday: [], sunday: [] }; }, /line "2", direction 0: needs trips for each of its days/],
        ['no ways', d => { d.lines[1].directions[0].ways = []; }, /line "2", direction 0: needs its ways/],
        ['one stop', d => { d.lines[1].directions[0].ways[0] = way('2001', ['10001']); }, /line "2", direction 0, way 0: needs its route, two stops or more/],
        ['shares for other stops', d => { d.lines[0].directions[0].ways[0].share.pop(); }, /line "040", direction 0, way 0/],
        ['a share back', d => { d.lines[0].directions[0].ways[1].share = [0, 600, 500, 1000]; }, /line "040", direction 0, way 1/],
        ['not the whole ride', d => { d.lines[0].directions[1].ways[0].share = [0, 999]; }, /line "040", direction 1, way 0/],
        ['hours past midnight', d => { d.lines[0].directions[0].ways[1].hours = [[1320, 1800]]; }, /line "040", direction 0, way 1/],
        ['an empty note', d => { d.lines[0].directions[0].ways[1].note = ''; }, /line "040", direction 0, way 1/],
    ];
    for (const [what, breakIt, problem] of broken) {
        const d = good();
        breakIt(d);
        assert.match(checkOutput('bus-schedules.json', d).join('\n'), problem, what);
    }
    const fewer = good();
    fewer.lines = fewer.lines.slice(0, 1);
    assert.deepEqual(shrinkage('bus-schedules.json', fewer, good()).length, 1);
});
