import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import express from 'express';
import { lineSlug, linePath } from '../public/js/core/lines.js';
import { dayType, holidays } from '../public/js/core/days.js';
import { loadConfig } from '../server/config.js';
import { clock, dayNames, dayOn, inDayOrder, lineData, lineFacts, linePage, lineView, todayDay, wholeTrips, KEPT_PAGES } from '../server/pages/bus-lines.js';
import { busesNear, nearStop, stationPlaces, stationPoints, NEAR_METRES } from '../server/pages/bus-near.js';
import { drawn } from './support/station-pages.js';
import { mergeStrings, stringGetter } from '../server/pages/i18n.js';
import { createPages, renderPages } from '../server/pages/index.js';
import { loadTools, stringTables } from '../server/pages/registry.js';
import { stationRouter } from '../server/pages/stations.js';

import { distanceMeters } from '../public/js/core/geo.js';
import { listen } from './support/listen.js';

// A page for every bus line (decision 86, server/pages/bus-lines.js): its
// address, what it says of the line's buses, which stations it changes to,
// and the pages over HTTP, from the browser tests' data (the 040 by OASA's
// schedule of 20 Oct, the Χ95 by the August feed). The page's script:
// test/browser/bus-line.spec.js.

const browserData = name => JSON.parse(readFileSync(new URL(`./browser/data/${name}`, import.meta.url), 'utf8'));
const [rail, trains, lines, stops, schedules] = ['rail.json', 'trains.json', 'bus-lines.json', 'bus-stops.json', 'bus-schedules.json'].map(browserData);
const tools = loadTools();
// Every string, the line pages' own (line.*) and the tools' names among them
const STRINGS = mergeStrings(...stringTables(tools));
const s = lang => stringGetter(STRINGS[lang], lang);
// A Wednesday
const WEEKDAY = { day: 3, holiday: false };
const data = lineData(lines, stops, schedules, rail, trains, WEEKDAY);
const line = number => data.bySlug.get(lineSlug(number));
// What a reader sees of a piece of HTML
const text = html => String(html).replace(/<span class="sr-only">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('a line\'s address: its number in Latin letters, lower case, however it\'s typed', () => {
    for (const typed of ['Χ95', 'χ95', 'x95', 'X 95']) assert.equal(lineSlug(typed), 'x95', typed);
    assert.equal(lineSlug('Α10'), 'a10');
    assert.equal(lineSlug('040'), '040');
    assert.equal(linePath('Χ95'), '/buses/x95');
    assert.equal(linePath('Χ95', 1), '/buses/x95?dir=1');
    // The Greek letters in OASA's numbers each have a Latin letter of their own
    const letters = ['Α', 'Β', 'Γ', 'Ε', 'Τ', 'Χ'].map(letter => lineSlug(`${letter}1`));
    assert.equal(new Set(letters).size, letters.length);
    for (const slug of letters) assert.match(slug, /^[a-z]1$/);
});

test('the kind of day: weekdays, Saturdays, and Sundays with Greece\'s public holidays, Easter\'s moving with it', () => {
    assert.equal(dayType('2026-11-27', 5), 'weekday');
    assert.equal(dayType('2026-11-28', 6), 'saturday');
    assert.equal(dayType('2026-11-29', 0), 'sunday');
    assert.equal(dayType('2026-10-28', 3), 'sunday', 'Ochi day, a Wednesday');
    assert.equal(dayType('2026-12-26', 6), 'sunday', 'a holiday on a Saturday runs as a Sunday');
    // Orthodox Easter 2026: 12 April; 2027: 2 May
    const y2026 = holidays(2026);
    for (const day of ['02-23', '04-10', '04-13', '06-01', '01-06', '03-25', '05-01', '08-15', '12-25']) assert.ok(y2026.has(day), day);
    assert.ok(!y2026.has('04-12'), 'Easter Sunday is a Sunday anyway');
    const y2027 = holidays(2027);
    for (const day of ['03-15', '04-30', '05-03', '06-21']) assert.ok(y2027.has(day), `2027 ${day}`);
    assert.equal(y2026.size, 12);
});

test('whose buses run now: OASA\'s word for the day where it gave one, else the calendar\'s, the night still the day before\'s', () => {
    // Athens is UTC+3 until 25 October 2026; the day of the week, 0 a Sunday
    assert.deepEqual(todayDay(null, new Date('2026-10-21T10:00:00Z')), { day: 3, holiday: false });
    assert.deepEqual(todayDay(null, new Date('2026-10-23T10:00:00Z')), { day: 5, holiday: false }, 'a Friday its own');
    assert.deepEqual(todayDay(null, new Date('2026-10-24T10:00:00Z')), { day: 6, holiday: false });
    assert.deepEqual(todayDay(null, new Date('2026-10-28T10:00:00Z')), { day: 0, holiday: true }, 'Ochi day');
    // 01:30 on Sunday: Saturday's night buses
    assert.deepEqual(todayDay(null, new Date('2026-10-24T22:30:00Z')), { day: 6, holiday: false });
    // 04:30 Sunday: Sunday's
    assert.deepEqual(todayDay(null, new Date('2026-10-25T01:30:00Z')), { day: 0, holiday: false });
    const oasa = { today: { date: '2026-10-21', day: 'sunday' } };
    assert.deepEqual(todayDay(oasa, new Date('2026-10-21T10:00:00Z')), { day: 0, holiday: true });
    assert.deepEqual(todayDay(oasa, new Date('2026-10-22T10:00:00Z')), { day: 4, holiday: false }, 'another day: the calendar\'s');
    // OASA running a weekday on a Sunday: Wednesday's
    assert.deepEqual(todayDay({ today: { date: '2026-10-25', day: 'weekday' } }, new Date('2026-10-25T10:00:00Z')), { day: 3, holiday: false });
    // Which of a line's days that is
    assert.equal(dayOn([[1, 2, 4, 5], [3], [6, 0]], 3), 1);
    assert.equal(dayOn([[1, 2, 4, 5], [3], [6, 0]], 0), 2);
});

test('a line\'s days as its page names them: weekdays, Saturday and Sunday as before; others by the days\' short names, in a row a range', () => {
    const names = (days, lang = 'en') => dayNames(days, s(lang)).map(name => [name.label, name.words]);
    assert.deepEqual(names([[1, 2, 3, 4, 5], [6], [0]]), [['Weekdays', 'weekdays'], ['Saturday', 'Saturdays'], ['Sunday', 'Sundays and holidays']]);
    assert.deepEqual(names([[1, 2, 3, 4, 5], [6], [0]], 'el'), [['Καθημερινές', 'καθημερινές'], ['Σάββατο', 'Σάββατο'], ['Κυριακή', 'Κυριακή και αργίες']]);
    assert.deepEqual(names([[1, 2, 3, 4, 5, 6, 0]]), [['Every day', 'every day']]);
    assert.deepEqual(names([[0, 1, 2, 3, 4, 5, 6]], 'el'), [['Κάθε μέρα', 'κάθε μέρα']], 'in any order');
    // The 051's, the 811's, the 831's, the 316's, the 052's, the 142's (decision 99)
    assert.deepEqual(names([[1, 2, 3, 4], [5], [6], [0]]), [['Mon-Thu', 'Monday to Thursday'], ['Fri', 'Friday'], ['Sat', 'Saturday'], ['Sun', 'Sunday and holidays']]);
    assert.deepEqual(names([[1, 2, 4, 5], [3], [6], [0]]), [['Mon-Tue, Thu-Fri', 'Monday, Tuesday, Thursday and Friday'], ['Wed', 'Wednesday'], ['Sat', 'Saturday'], ['Sun', 'Sunday and holidays']]);
    assert.deepEqual(names([[1], [2, 3, 4, 5], [6], [0]]).map(([l]) => l), ['Mon', 'Tue-Fri', 'Sat', 'Sun']);
    assert.deepEqual(names([[1, 2, 3, 4, 5, 0], [6]]), [['Mon-Fri, Sun', 'Monday to Friday, Sunday and holidays'], ['Sat', 'Saturday']]);
    assert.deepEqual(names([[1, 2, 3, 4, 5], [6, 0]]), [['Mon-Fri', 'Monday to Friday'], ['Sat-Sun', 'Saturday, Sunday and holidays']]);
    assert.deepEqual(names([[1, 2, 3, 4, 5, 6], [0]]).map(([l]) => l), ['Mon-Sat', 'Sun']);
    assert.deepEqual(names([[1, 2, 3, 4], [5], [6], [0]], 'el'), [['Δευ-Πέμ', 'Δευτέρα έως Πέμπτη'], ['Παρ', 'Παρασκευή'], ['Σάβ', 'Σάββατο'], ['Κυρ', 'Κυριακή και αργίες']]);
    assert.deepEqual(names([[1, 2, 4, 5], [3], [6, 0]], 'el'), [['Δευ-Τρί, Πέμ-Παρ', 'Δευτέρα, Τρίτη, Πέμπτη και Παρασκευή'], ['Τετ', 'Τετάρτη'], ['Σάβ-Κυρ', 'Σάββατο, Κυριακή και αργίες']]);
    // Short names for the eye, the days whole for screen readers (DESIGN.md's
    // minutes), Sunday without the holidays; today's names heard as they are
    assert.deepEqual(dayNames([[1, 2, 3, 4], [5], [6, 0]], s('en')).map(name => name.heard), ['Monday to Thursday', 'Friday', 'Saturday and Sunday']);
    assert.deepEqual(dayNames([[1, 2, 3, 4, 5], [6], [0]], s('el')).map(name => name.heard), ['Καθημερινές', 'Σάββατο', 'Κυριακή']);
});

test('a day\'s buses in the order they leave, the night\'s after midnight at its end', () => {
    assert.deepEqual(inDayOrder([[1500, 50], [300, 40], [30, 45]]), [[300, 40], [1470, 45], [1500, 50]]);
    assert.equal(clock(1505), '01:05');
    assert.equal(clock(285), '04:45');
});

test('a direction\'s day: first and last bus, the whole ride, and how often in each part of the day; a break isn\'t how often', () => {
    // 05:00, 05:20, 05:40 and on every 15' from 06:00 to 09:45, then one at 23:30 and one at 00:30 (night)
    const day = [[300, 40], [320, 42], [340, 41], ...Array.from({ length: 16 }, (_, i) => [360 + 15 * i, 45]), [1410, 38], [30, 36]];
    const facts = lineFacts(day);
    assert.deepEqual([facts.first, facts.last, facts.allDay], [300, 1470, false]);
    assert.deepEqual(facts.ride, [36, 45]);
    // 05:00 (the first bus) every 20'; 06:00 every 15' (09:45 → 23:30 is a break); 22:00 every 60'
    assert.deepEqual(facts.parts.map(p => [clock(p.from), p.every]), [['05:00', [20, 20]], ['06:00', [15, 15]], ['22:00', [60, 60]]]);
    assert.equal(lineFacts([]), null);
    // All day: the last bus within an hour of the next day's first
    const allDay = lineFacts(Array.from({ length: 48 }, (_, i) => [270 + 30 * i, 50]));
    assert.equal(allDay.allDay, true);
    assert.equal(clock(allDay.parts[0].from), '04:30');
    assert.equal(allDay.parts.at(-1).to, 24 * 60 + 270);
});

test('the whole line counts the trips that run all of it: a night route from end to end does, a short working doesn\'t', () => {
    const way = (route, stops) => ({ route, stops, share: stops.map((_, i) => Math.round(i / (stops.length - 1) * 1000)) });
    const direction = {
        ways: [way('3922', ['1', '2', '3', '4']), way('3924', ['1', '2', '5', '3', '4']), way('4198', ['6', '2', '3', '4']), way('4199', ['1', '2', '3'])],
        trips: [[[290, 45, 1], [300, 50, 0], [310, 30, 2], [320, 40, 3]], [[400, 50, 2]]],
    };
    assert.deepEqual(wholeTrips(direction, 0), [[290, 45], [300, 50]]);
    assert.deepEqual(wholeTrips(direction, 1), []);
    assert.deepEqual(wholeTrips(undefined, 0), []);
});

test('the stations a stop is near: within 200 m of the station or one of its ways in; the railway\'s lines from its trains', () => {
    const places = stationPlaces({
        stations: { a: { name: { el: 'Α', en: 'A' }, coords: [37.97, 23.73], lines: ['M1'], exits: [{ name: {}, at: [37.972, 23.73] }] } },
        lines: { M1: { name: 'M1' } },
    }, { stations: { s: [37.9, 23.7, 'Σ', 'S'] }, lines: { A1: { name: 'A1', color: '#000' } }, dates: { '2026-10-21': [{ line: 'A1', stops: ['s'], profiles: [], trips: [] }] } });
    assert.deepEqual(places.map(p => [p.href, p.lines]), [['/subway/stations/a', ['M1']], ['/suburban/stations/s', ['A1']]]);
    const byExit = { lat: 37.9735, lng: 23.73 };
    assert.ok(distanceMeters(byExit.lat, byExit.lng, 37.97, 23.73) > NEAR_METRES, 'far from the station\'s middle');
    assert.deepEqual(nearStop(places, byExit).map(p => p.href), ['/subway/stations/a'], 'near its way in');
    assert.deepEqual(nearStop(places, { lat: 37.9685, lng: 23.73 }).map(p => p.href), ['/subway/stations/a']);
    assert.deepEqual(nearStop(places, { lat: 37.967, lng: 23.73 }), [], '333 m from the station, more from its way in');
    assert.deepEqual(nearStop(places, { lat: 37.9005, lng: 23.7 }).map(p => p.href), ['/suburban/stations/s']);
});

test('the 040\'s page: both directions, their stops in order with the stations near them, the whole line for today', () => {
    const view = lineView(data, line('040'), 'en', s('en'));
    assert.equal(view.name, 'PEIRAIAS - SINTAGMA');
    // Towards Syntagma, the night route's ZAPPEIO too
    assert.deepEqual(view.directions.map(d => [d.to, d.shown, d.stops.length]), [['SYNTAGMA', true, 39], ['PEIRAIAS', false, 38]]);
    const [there] = view.directions;
    assert.deepEqual(there.stops.slice(-2).map(stop => [stop.name, stop.side, stop.only]), [['ZAPPEIO', true, 'Only 22:00-06:00'], ['SYNTAGMA', false, '']]);
    assert.deepEqual([there.stops[0].name, there.first.name], ['PEIRAIAS', 'PEIRAIAS']);
    // A trip from the stop, on the Trip page (decision 88): its place and name
    const [first] = view.data.directions[0].stops;
    assert.equal(String(there.trip), `/trip?from=${first.lat.toFixed(5)},${first.lng.toFixed(5)}&amp;from-name=PEIRAIAS`);
    // How far in each stop is, about: none for the first
    assert.equal(there.stops[0].into, '');
    assert.match(text(there.stops[14].into), /^~\d+'$/);
    // The stations it changes to, in the order it reaches them, each once
    assert.deepEqual(there.changes.map(c => c.href), ['/subway/stations/faliro', '/subway/stations/syggrou-fix', '/subway/stations/acropolis', '/subway/stations/syntagma']);
    assert.equal(text(there.changes.at(-1).pills), 'M2 M3');
    assert.deepEqual(there.stops.at(-1).stations.map(c => c.name), ['Syntagma']);
    // Its buses on a weekday, by OASA's schedule: all day
    assert.equal(there.hours, 'All day');
    const [weekday, saturday, sunday] = there.facts;
    assert.deepEqual([weekday.day, weekday.today, saturday.today, sunday.day], [0, true, false, 2]);
    assert.equal(weekday.facts.allDay, true);
    assert.equal(text(weekday.facts.ride), '~40-70\'');
    assert.deepEqual(weekday.facts.parts.map(p => p.clock), ['04:30', '06:00', '10:00', '16:00', '20:00', '22:00']);
    assert.ok(saturday.facts && sunday.facts);
    assert.deepEqual(view.wholeTitles.map(w => [w.title, w.shown]), [['The whole line, weekdays', true], ['The whole line, Saturdays', false], ['The whole line, Sundays and holidays', false]]);
    assert.deepEqual(view.days.map(d => [d.label, d.pressed, d.today]), [['Weekdays', true, ', today'], ['Saturday', false, ''], ['Sunday', false, '']]);
    assert.equal(view.source, 'Times from OASA\'s schedule of 20/10/2026.');
    // Its first stop's buses that day, leaving: the night route's marked, and said
    const rows = String(there.timetable.rows);
    assert.equal(there.timetable.empty, false);
    assert.doesNotMatch(rows, /tt-about|tt-gone|tt-next|tt-now/, 'leaving, and nothing marked by the time');
    assert.match(rows, /<li class="tt-row" data-hour="5"><span class="tt-hour" aria-hidden="true">05<\/span>/);
    assert.match(rows, /<li class="tt-row" data-hour="4">.*<span aria-hidden="true">45<span class="tt-mark">\*<\/span><\/span><span class="sr-only">04:45, 22:00-06:00, also via ZAPPEIO<\/span>/);
    assert.deepEqual(there.timetable.notes, [{ mark: '*', words: '22:00-06:00, also via ZAPPEIO' }]);
    // The star of each direction
    assert.match(String(there.star), /data-favourite="line" data-key="040\/0"/);
    assert.match(String(there.star), /<span class="sr-only">Favourite: Line 040, To SYNTAGMA<\/span>/);
    assert.match(String(view.directions[1].star), /data-key="040\/1"/);
    // What the script gets: each direction's ways and buses, its stops (where,
    // which ways call, the stations near), the marks' words, and today's buses
    const script = view.data.directions[0];
    assert.deepEqual([view.data.dir, view.data.day, view.data.timed], [0, 0, true]);
    assert.deepEqual(script.ways.map(w => w.route), ['3922', '3924']);
    assert.equal(script.stops.length, 39);
    assert.deepEqual(script.stops.at(-2), { code: '61197', lat: script.stops.at(-2).lat, lng: script.stops.at(-2).lng, calls: [[1, 37]], side: true,
        stations: [{ href: '/subway/stations/syntagma', name: 'Syntagma', lines: [['M2', 'M2'], ['M3', 'M3']] }] });
    assert.deepEqual(script.words, ['', '22:00-06:00, also via ZAPPEIO']);
    assert.deepEqual(script.today, inDayOrder(schedules.lines.find(l => l.line === '040').directions[0].trips[0]).map(([start]) => start));
});

test('a line\'s page in Greek, its other direction, on a holiday, and as the sitemap\'s dates see it', () => {
    const el = lineView(data, line('040'), 'el', s('el'), { dir: 1 });
    assert.deepEqual(el.directions.map(d => [d.to, d.shown]), [['ΣΥΝΤΑΓΜΑ', false], ['ΠΕΙΡΑΙΑΣ', true]]);
    assert.equal(el.source, 'Ώρες από το πρόγραμμα του ΟΑΣΑ της 20/10/2026.');
    assert.equal(el.directions[0].stops.at(-2).only, 'Μόνο 22:00-06:00');
    assert.match(String(el.directions[1].trip), /^\/trip\?from=[\d.]+,[\d.]+&amp;from-name=%CE%A3%CE%A5%CE%9D%CE%A4%CE%91%CE%93%CE%9C%CE%91$/, 'the shown direction\'s first stop, ΣΥΝΤΑΓΜΑ, by its Greek name');
    assert.deepEqual(el.directions[0].timetable.notes, [{ mark: '*', words: '22:00-06:00, περνούν και από ΖΑΠΠΕΙΟ' }]);
    const holiday = lineView({ ...data, today: { day: 0, holiday: true } }, line('040'), 'el', s('el'));
    assert.deepEqual(holiday.wholeTitles.filter(w => w.shown).map(w => w.title), ['Όλη η γραμμή, Κυριακή και αργίες']);
    assert.deepEqual(holiday.days.map(d => [d.label, d.pressed]), [['Καθημερινές', false], ['Σάββατο', false], ['Κυριακή', true]]);
    assert.deepEqual(holiday.directions[0].facts.map(f => f.today), [false, false, true]);
    assert.equal(holiday.holiday, true);
    assert.notEqual(String(holiday.directions[0].timetable.rows), String(lineView(data, line('040'), 'el', s('el')).directions[0].timetable.rows));
    // Undated: a weekday's, and not the day the times were fetched
    const steady = lineView({ ...data, today: { day: 0, holiday: true } }, line('040'), 'en', s('en'), { dated: false });
    assert.deepEqual(steady.wholeTitles.filter(w => w.shown).map(w => w.title), ['The whole line, weekdays']);
    assert.equal(steady.holiday, false);
    assert.equal(steady.source, 'Times from OASA\'s schedule.');
});

test('a line timed by the August feed says so; one with no times, or going round, says what it has', () => {
    assert.equal(String(lineView(data, line('Χ95'), 'en', s('en')).source), 'These times are from OASA&#39;s timetable of August 2026: we don&#39;t have its current one for the <span class="bus-plate pill-m">Χ95</span> yet.');
    const none = lineView({ ...data, schedules: new Map() }, line('040'), 'en', s('en'));
    assert.equal(none.source, 'OASA gives no timetable for this line.');
    assert.equal(none.timed, false);
    assert.deepEqual(none.directions.map(d => [d.hours, d.timetable, d.facts.map(f => f.facts)]), [['No buses today', null, [null, null, null]], ['No buses today', null, [null, null, null]]]);
    // Its own route's stops, to pick for their live times
    assert.deepEqual(none.directions.map(d => d.stops.length), [38, 38]);
    assert.ok(none.directions[0].changes.length, 'the stations still');
    const round = { ...line('040'), line: 'Κ1', directions: [line('040').directions[0]] };
    const view = lineView(data, round, 'en', s('en'), { dir: 1 });
    assert.equal(view.circular, true);
    assert.deepEqual(view.directions.map(d => d.shown), [true]);
});

// A deploy's page code can come before the build that makes the file in its
// shape (3 Dec 2026: every line page 500 until it did), or a build may keep
// the old file when the new one fails its checks
test('a schedules file from before a line\'s own days (schema 2) still draws the pages, on weekdays, Saturday and Sunday', () => {
    // The Χ95's Saturday and Sunday one day now; in the old file, two kinds
    const kinds = { weekday: 1, saturday: 6, sunday: 0 };
    const old = { ...schedules, schema: 2, lines: schedules.lines.map(({ days, directions, ...l }) => ({ ...l, directions: directions.map(d => ({
        ways: d.ways, ...Object.fromEntries(Object.entries(kinds).map(([kind, day]) => [kind, d.trips[dayOn(days, day)]])) })) })) };
    const older = lineData(lines, stops, old, rail, trains, WEEKDAY);
    const [before, now] = [older, data].map(d => lineView(d, line('040'), 'en', s('en')));
    assert.deepEqual(before.days.map(d => [d.label, d.pressed]), [['Weekdays', true], ['Saturday', false], ['Sunday', false]]);
    assert.deepEqual(before.directions.map(d => d.stops.length), [39, 38], 'its ways: ZAPPEIO too');
    assert.equal(String(before.directions[0].timetable.rows), String(now.directions[0].timetable.rows));
    assert.deepEqual(before.data.directions, now.data.directions);
    const x95 = lineView(older, line('Χ95'), 'en', s('en'));
    assert.deepEqual(x95.days.map(d => d.label), ['Weekdays', 'Saturday', 'Sunday']);
    // One from before ways (schema 1): as if it had no times
    const oldest = { ...old, schema: 1, lines: old.lines.map(l => ({ ...l, directions: l.directions.map(({ ways, ...d }) => d) })) };
    assert.equal(lineView(lineData(lines, stops, oldest, rail, trains, WEEKDAY), line('040'), 'en', s('en')).timed, false);
    // A file in today's shape is read as it is
    assert.equal(data.schedules.get('040'), schedules.lines.find(l => l.line === '040'));
});

// Decision 99: the 040 as if its Friday were a day of its own (the 051's
// days), its Friday with only the weekdays' buses from 06:00
test('a line\'s own days: a button each, today\'s pressed; its buses, its hours and the whole line that day', () => {
    const own = structuredClone(schedules.lines.find(l => l.line === '040'));
    own.days = [[1, 2, 3, 4], [5], [6], [0]];
    for (const direction of own.directions) {
        const [weekdays, saturday, sunday] = direction.trips;
        direction.trips = [weekdays, weekdays.filter(([start]) => start >= 360), saturday, sunday];
    }
    const withOwn = today => ({ ...data, today, schedules: new Map([...data.schedules, ['040', own]]) });
    const friday = lineView(withOwn({ day: 5, holiday: false }), line('040'), 'en', s('en'));
    assert.deepEqual(friday.days.map(d => [d.label, d.heard, d.pressed, d.today]), [
        ['Mon-Thu', 'Monday to Thursday', false, ''], ['Fri', 'Friday', true, ', today'], ['Sat', 'Saturday', false, ''], ['Sun', 'Sunday', false, ''],
    ]);
    assert.deepEqual(friday.wholeTitles.map(w => [w.title, w.shown]), [
        ['The whole line, Monday to Thursday', false], ['The whole line, Friday', true], ['The whole line, Saturday', false], ['The whole line, Sunday and holidays', false],
    ]);
    assert.deepEqual(friday.directions[0].facts.map(f => [f.day, f.today]), [[0, false], [1, true], [2, false], [3, false]]);
    assert.equal(friday.directions[0].facts[1].facts.first, '06:00');
    assert.match(friday.directions[0].hours, /^06:00-/);
    assert.equal(friday.data.day, 1);
    assert.equal(friday.directions[0].script.today[0], 360);
    assert.doesNotMatch(String(friday.directions[0].timetable.rows), /data-hour="4"/, 'no night buses before 06:00');
    // On a Wednesday, Monday to Thursday's; undated, the day of the most days of the week
    const wednesday = lineView(withOwn(WEEKDAY), line('040'), 'en', s('en'));
    assert.deepEqual(wednesday.days.map(d => d.pressed), [true, false, false, false]);
    assert.equal(wednesday.directions[0].hours, 'All day');
    assert.deepEqual(lineView(withOwn({ day: 5, holiday: false }), line('040'), 'en', s('en'), { dated: false }).days.map(d => d.pressed), [true, false, false, false]);
    // The Χ95, Saturday and Sunday alike (the browser tests' data): two buttons
    const x95 = lineView({ ...data, today: { day: 0, holiday: false } }, line('Χ95'), 'el', s('el'));
    assert.deepEqual(x95.days.map(d => [d.label, d.pressed]), [['Δευ-Παρ', false], ['Σάβ-Κυρ', true]]);
    assert.deepEqual(x95.wholeTitles.filter(w => w.shown).map(w => w.title), ['Όλη η γραμμή, Σάββατο, Κυριακή και αργίες']);
});

// The pages' markup is checked with every page's in accessibility.test.js
test('a line\'s page as a page of the site: its title and description by mode, and its breadcrumb for search engines', () => {
    const { renderPage } = renderPages(tools, loadConfig({ SITE_URL: 'https://wayhop.example' }));
    const page = linePage(data, line('040'), { tools, origin: 'https://wayhop.example' });
    const html = renderPage(page, 'el');
    assert.match(html, /<title>Λεωφορείο 040 ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ: δρομολόγια, ώρες και στάσεις - Wayhop<\/title>/);
    assert.match(html, /<meta name="description" content="Πότε περνά το 040: το πρώτο και το τελευταίο, κάθε πόσο, οι στάσεις του προς ΣΥΝΤΑΓΜΑ και προς ΠΕΙΡΑΙΑΣ, και το επόμενο σε πραγματικό χρόνο.">/);
    assert.match(html, /"@type":"BreadcrumbList","itemListElement":\[\{"@type":"ListItem","position":1,"name":"Λεωφορεία","item":"https:\/\/wayhop.example\/el\/buses"\},\{"@type":"ListItem","position":2,"name":"040","item":"https:\/\/wayhop.example\/el\/buses\/040"\}\]/);
    assert.match(html, /<h1 class="line-heading" tabindex="-1"><span class="bus-plate pill-l"><span class="sr-only">Γραμμή <\/span>040<\/span>/);
    assert.match(html, /<script type="module" src="\/tools\/buses\/line.js\?v=/);
    const trolley = linePage({ ...data, schedules: new Map([['040', { ...data.schedules.get('040'), mode: 'trolley' }]]) }, line('040'), { tools });
    assert.match(renderPage(trolley, 'en'), /<title>Trolley 040 PEIRAIAS - SINTAGMA: timetable, stops and live times - Wayhop<\/title>/);
    // No public address, no structured data
    assert.equal(linePage(data, line('040'), { tools }).structuredData('en', s('en')), null);
});

test('the sitemap\'s dates don\'t count the day\'s kind, nor the day the times were fetched', () => {
    const { renderPage, fingerprintPage } = renderPages(tools, loadConfig({}));
    const main = html => html.match(/<main[\s\S]*<\/main>/)[0];
    const sunday = { ...data, today: { day: 0, holiday: true }, schedules: new Map([...data.schedules].map(([k, v]) => [k, { ...v, at: '2026-10-27' }])) };
    for (const lang of /** @type {const} */ (['en', 'el'])) {
        const [weekday, holiday] = [data, sunday].map(d => linePage(d, line('040'), { tools }));
        assert.notEqual(main(renderPage(weekday, lang)), main(renderPage(holiday, lang)));
        assert.equal(fingerprintPage(weekday, lang), fingerprintPage(holiday, lang));
        assert.notEqual(fingerprintPage(weekday, lang), fingerprintPage(linePage(data, line('Χ95'), { tools }), lang));
    }
});

test('the page\'s script: how often buses leave around now, and the time of day the night runs on', async () => {
    const { everyNow, dayMinutes } = await import('../public/js/core/line-times.js');
    assert.equal(dayMinutes(13 * 3600 + 59), 13 * 60);
    assert.equal(dayMinutes(3600), 25 * 60, '01:00 is the night of the day before');
    // 10:00, 10:10, then every 15' to 10:55, then hourly
    const starts = [600, 610, 625, 640, 655, 700, 760];
    // At 10:20, the gaps between buses within half an hour of it: 10' and 15'
    assert.deepEqual(everyNow(starts, 620), [10, 15]);
    // At 11:30: 10:55 → 11:40 and 11:40 → 12:40
    assert.deepEqual(everyNow(starts, 690), [45, 60]);
    assert.equal(everyNow([600, 615, 630, 645], 620), 15);
    assert.equal(everyNow([600, 610], 900), null);
});

// The same rule the other way: a station's page lists the bus lines that stop near it
test('"Buses here": the lines with a stop within 200 m of a station or its ways in, in number order, each a link to its page', () => {
    const syntagma = busesNear(stationPoints(rail.stations.syntagma), stops);
    for (const line of ['040', 'Χ95', '2', 'Α2']) assert.ok(syntagma.includes(line), line);
    assert.deepEqual(syntagma.slice(0, 4), ['1', '2', '4', '5'], 'by number: 1 before 025');
    assert.ok(syntagma.indexOf('15') < syntagma.indexOf('025') && syntagma.indexOf('040') < syntagma.indexOf('106'));
    assert.deepEqual(busesNear(stationPoints(rail.stations.syntagma), null), []);
    // Under "Buses here" on the page, or no heading at all
    const buses = (network, id, data) => drawn(network, id, 'en', { rail, trains, today: '2026-10-21', ...data }).match(/<h2 class="station-subheading">Buses here<\/h2>\s*<p class="station-buses mb-4">([\s\S]*?)<\/p>/)?.[1] ?? null;
    const metro = buses('metro', 'syntagma', { busStops: stops });
    assert.match(metro, /<a class="plate-link" href="\/buses\/040"><span class="bus-plate pill-m">040<\/span><\/a>/);
    assert.match(metro, /href="\/buses\/x95"><span class="bus-plate pill-m">Χ95<\/span>/);
    assert.equal(buses('metro', 'syntagma', {}), null, 'without the bus stops');
    assert.doesNotMatch(drawn('metro', 'syntagma', 'en', { rail, trains }), /Buses here/);
    assert.match(buses('tram', 'syntagma', { busStops: stops }), /href="\/buses\/040"/);
    assert.deepEqual(busesNear([[trains.stations.airport[0], trains.stations.airport[1]]], stops), ['Χ93', 'Χ95', 'Χ96', 'Χ97']);
    assert.match(buses('suburban', 'airport', { busStops: stops }), /href="\/buses\/x96"/);
    assert.equal(buses('tram', 'kallithea', { busStops: { ...stops, stops: [] } }), null);
});

// 582 pages of about 45 KB: the server keeps the ones opened last
test('the drawn pages kept are the ones opened last; another is drawn again when opened', async () => {
    assert.ok(KEPT_PAGES >= 50 && KEPT_PAGES <= 200, 'a few MB');
    const drawn = [];
    const router = stationRouter({
        base: '/things', index: false, keep: 2,
        read: () => ({ key: 'k', data: {} }),
        ids: () => ['a', 'b', 'c'],
        page: (_data, id, way) => { drawn.push(`${id}${way}`); return { title: id }; },
        renderPage: page => `<p>${page.title}</p>`,
        variant: req => req.query.way === '1' ? 1 : 0,
    });
    const app = express();
    app.use(router.router);
    const own = await listen(app);
    try {
        for (const path of ['a', 'b', 'a', 'c', 'a', 'b', 'b?way=1', 'b', 'a']) assert.equal(await (await fetch(`${own.url}/things/${path}`)).text(), `<p>${path[0]}</p>`);
        // a stays (opened again before c came); b goes when c comes, and is
        // drawn again; b?way=1 is a page of its own; a went when it came
        assert.deepEqual(drawn, ['a0', 'b0', 'c0', 'b0', 'b1', 'a0']);
        assert.equal((await fetch(`${own.url}/things`)).status, 404, 'no index');
        assert.deepEqual(router.paths(), ['/things/a', '/things/b', '/things/c']);
    } finally {
        own.close();
    }
});

// ── Over HTTP ──────────────────────────────────────────────────────────────

const dir = mkdtempSync(join(tmpdir(), 'bus-line-pages-'));
const file = name => join(dir, name);
for (const name of ['rail.json', 'trains.json']) writeFileSync(file(name), JSON.stringify(browserData(name)));
let server;
let get;
let pages;
before(async () => {
    const app = express();
    pages = createPages(tools, {
        railFile: file('rail.json'), trainsFile: file('trains.json'),
        busFiles: { linesFile: file('bus-lines.json'), stopsFile: file('bus-stops.json'), schedulesFile: file('bus-schedules.json') },
        config: loadConfig({ SITE_URL: 'https://wayhop.example' }),
        schedule: () => {},
        now: () => new Date('2026-10-21T10:00:00Z'),
    });
    app.use(pages.router);
    app.use(pages.notFound);
    app.use((err, _req, res, _next) => res.status(err.status ?? 500).send(''));
    server = await listen(app);
    get = async path => {
        const res = await fetch(server.url + path, { redirect: 'manual' });
        return { status: res.status, location: res.headers.get('location'), html: await res.text() };
    };
});
after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
});

test('before the bus files are built, a line\'s page can\'t be drawn yet (503), and the sitemap has none', async () => {
    assert.equal((await get('/buses/040')).status, 503);
    assert.doesNotMatch((await get('/sitemap.xml')).html, /\/buses\/040/);
    assert.equal(await pages.datePages(), false, 'no pass, which would drop their dates');
});

test('the pages in both languages, either direction, a 404 for a line that isn\'t one, the moves to them, and the sitemap', async () => {
    for (const name of ['bus-lines.json', 'bus-stops.json']) writeFileSync(file(name), JSON.stringify(browserData(name)));
    // No schedules yet: the pages are there, without times
    assert.match((await get('/buses/040')).html, /OASA gives no timetable for this line/);
    writeFileSync(file('bus-schedules.json'), JSON.stringify(schedules));
    const page = await get('/buses/040');
    assert.equal(page.status, 200);
    assert.match(page.html, /<link rel="canonical" href="https:\/\/wayhop.example\/buses\/040">/);
    assert.match(page.html, /<link rel="alternate" hreflang="el" href="https:\/\/wayhop.example\/el\/buses\/040">/);
    assert.match(page.html, /Times from OASA&#x27;s schedule of 20\/10\/2026/);
    assert.match(page.html, /data-direction="0" aria-pressed="true"/);
    // The other direction: its own address, the same page for search engines
    const back = await get('/buses/040?dir=1');
    assert.match(back.html, /data-direction="1" aria-pressed="true"/);
    assert.match(back.html, /<link rel="canonical" href="https:\/\/wayhop.example\/buses\/040">/);
    assert.match((await get('/el/buses/x95')).html, /<title>Λεωφορείο Χ95 ΣΥΝΤΑΓΜΑ - ΑΕΡΟΛ. ΑΘΗΝΩΝ \(EXPRESS\): δρομολόγια, ώρες και στάσεις - Wayhop<\/title>/);
    // Links in the Greek page stay Greek
    assert.match((await get('/el/buses/040')).html, /href="\/el\/subway\/stations\/syntagma"/);
    assert.match((await get('/el/buses/040')).html, /<a id="line-trip" class="line-trip" href="\/el\/trip\?from=[\d.]+,[\d.]+&amp;from-name=[^"]+">/);
    for (const path of ['/buses/nope', '/buses/constructor', '/el/buses/__proto__']) assert.equal((await get(path)).status, 404, path);
    // The Buses page's view of a line, and a number written otherwise, moved for good
    for (const [from, to] of [
        ['/buses?line=040', '/buses/040'], ['/buses?line=%CE%A795&dir=1', '/buses/x95?dir=1'], ['/el/buses?line=x95&dir=0', '/el/buses/x95'],
        ['/buses/X95', '/buses/x95'], ['/el/buses/%CE%A795?dir=1', '/el/buses/x95?dir=1'], ['/buses?line=999', '/buses/999'],
    ]) {
        const moved = await get(from);
        assert.deepEqual([moved.status, moved.location], [301, to], from);
    }
    assert.equal((await get('/buses/999')).status, 404);
    // The stations' pages list the lines near them, linking here
    const syntagma = (await get('/el/subway/stations/syntagma')).html;
    assert.match(syntagma, /<h2 class="station-subheading">Λεωφορεία εδώ<\/h2>/);
    assert.match(syntagma, /href="\/el\/buses\/040"/);
    assert.match((await get('/tram/stops/syntagma')).html, /href="\/buses\/x95"/);
    assert.equal((await get('/buses?line=')).status, 200, 'the Buses page');
    const sitemap = (await get('/sitemap.xml')).html;
    for (const path of ['/buses/040', '/el/buses/040', '/buses/x95', '/el/buses/x95']) assert.ok(sitemap.includes(`<loc>https://wayhop.example${path}</loc>`), path);
    assert.equal((sitemap.match(/<loc>https:\/\/wayhop.example(\/el)?\/buses<\/loc>/g) ?? []).length, 2, 'the Buses page once in each language');
    // Dated with the rest
    assert.equal(await pages.datePages(), true);
    assert.match((await get('/sitemap.xml')).html, /<loc>https:\/\/wayhop.example\/el\/buses\/x95<\/loc>\n\s*<lastmod>\d{4}-\d\d-\d\d<\/lastmod>/);
});
