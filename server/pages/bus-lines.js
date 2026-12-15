/** @typedef {import('../../types/data.js').BusLines} BusLines */
/** @typedef {BusLines['lines'][number]} BusLine */
/** @typedef {import('../../types/data.js').BusStops} BusStops */
/** @typedef {import('../../types/data.js').BusSchedules} BusSchedules */
/** @typedef {BusSchedules['lines'][number]} LineSchedule */
/** @typedef {import('../../types/data.js').Rail} Rail */
/** @typedef {import('../../types/data.js').Trains} Trains */
/** @typedef {import('../../types/pages.js').Lang} Lang */
/** @typedef {import('../../public/js/core/days.js').DayKind} DayKind */
/** @typedef {import('../../types/data.js').BusWay} Way */
/** @typedef {import('./bus-near.js').Place} Place */
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { dayType, FROM_MONDAY } from '../../public/js/core/days.js';
import { favouriteButton, lineFavourite } from '../../public/js/core/favourites.js';
import { format, formatDate, formatHtml, html, localName } from '../../public/js/core/html.js';
import { BUS_LINES_PATH, busPlate, linePath, linePill, lineSlug, pillList } from '../../public/js/core/lines.js';
import { latinName } from '../../public/js/core/text.js';
import { DAY_STARTS, hourRows, lineStops, marksOf, middleRides, minutesIn, timesAt, timetableRows, wayWords } from '../../public/js/core/line-times.js';
import { minutesMark } from '../../public/js/core/times.js';
import { tripLink } from '../../public/js/core/trip-link.js';
import { athensNow } from '../../tools/subway/client/network.js';
import { LANGS, localPath, mergeStrings, stringGetter } from './i18n.js';
import { nearStop, stationPlaces } from './bus-near.js';
import { railReader } from './rail-file.js';
import { breadcrumbData, STATION_STRINGS, stationRouter } from './stations.js';
import { view } from './templates.js';

// A page for every bus line, in English and Greek (decision 86): /buses/040,
// /el/buses/x95. Drawn on the server from bus-lines.json (the line's stops
// both ways), bus-stops.json (their names and places), bus-schedules.json
// (its buses on each of its own days, decision 99, and the ways they take)
// and rail.json and trains.json (the stations near its stops, bus-near.js),
// as design G has it: the line and its two directions on top with today's
// hours; a stop picked from the direction's stops (its first here), its buses
// by the hour today (/js/core/line-times.js); and the whole line for each of
// its days at the bottom: first and last bus, the whole ride, how often by
// part of the day, the stations to change to. tools/buses/client/line.js
// picks the stop nearest you or the one in the address, asks for its live
// times, draws its buses again for the stop and day picked, and says how
// often buses run now. /buses?line=040, the Buses page's view of a line until
// then, is moved here for good.

// How many drawn line pages the server keeps, the ones opened last (about
// 85 KB each, so about 8 MB): drawing one takes a few milliseconds
export const KEPT_PAGES = 100;
// A line whose last bus and the next day's first are this close runs all day
const ALL_DAY_GAP = 60;
// How often buses run, by part of the day: from each of these to the next
// (04:30 the next morning the end of the last)
const PARTS = [DAY_STARTS, 6 * 60, 10 * 60, 16 * 60, 20 * 60, 22 * 60, 24 * 60 + DAY_STARTS];

const DAY = 24 * 60;
/** @param {number} n */
const two = n => String(n).padStart(2, '0');
// Minutes after a day's midnight as a clock time, past midnight too: 1505 → "01:05"
/** @param {number} minutes */
export const clock = minutes => `${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}`;

// The day whose buses run now: today's, from 04:30 (Athens), with its
// weekday (0 = Sunday)
/** @param {Date} [now] */
export const serviceDay = (now = new Date()) => athensNow(new Date(now.getTime() - DAY_STARTS * 60_000));

// The day of the week whose buses run now (0: Sunday): today's, but as
// OASA's word for the day says where it gave one (a Saturday's, a Sunday's),
// else by the calendar, a Greek holiday running as a Sunday; a weekday's
// buses on a weekend day, Wednesday's. `holiday`: Sunday's buses on another
// day.
/** @param {BusSchedules | null} schedules @param {Date} [now] @returns {{ day: number, holiday: boolean }} */
export function todayDay(schedules, now = new Date()) {
    const { date, weekday } = serviceDay(now);
    const kind = schedules?.today?.date === date ? schedules.today.day : dayType(date, weekday);
    const day = kind === 'sunday' ? 0 : kind === 'saturday' ? 6 : weekday === 0 || weekday === 6 ? 3 : weekday;
    return { day, holiday: kind === 'sunday' && weekday !== 0 };
}

// Which of a line's days a day of the week is
/** @param {number[][]} days @param {number} weekday */
export const dayOn = (days, weekday) => Math.max(0, days.findIndex(day => day.includes(weekday)));

// A day's trips from a line's end in the order they leave, each [start, ride]
// in minutes, a start before 04:30 moved to the night at the day's end
/** @param {[number, number][]} trips @returns {[number, number][]} */
export const inDayOrder = trips => trips
    .map(([start, ride]) => /** @type {[number, number]} */ ([start < DAY_STARTS ? start + DAY : start, ride]))
    .sort((a, b) => a[0] - b[0]);

/**
 * A direction's trips on one of its line's days that run its whole way,
 * from its first stop to its last as its own route does, each [start, ride]:
 * the 040's night route via Zappeio does, a short working doesn't
 * @param {LineSchedule['directions'][number] | undefined} direction @param {number} day
 * @returns {[number, number][]}
 */
export function wholeTrips(direction, day) {
    if (!direction) return [];
    const [main] = direction.ways;
    const whole = direction.ways.map(way => way.stops[0] === main.stops[0] && way.stops[way.stops.length - 1] === main.stops[main.stops.length - 1]);
    return (direction.trips[day] ?? []).flatMap(([start, ride, way]) => whole[way] ? [/** @type {[number, number]} */ ([start, ride])] : []);
}

/**
 * What a direction's buses on one of its days add up to: the first and last
 * to leave (minutes after the day's midnight), whether it runs all day, the
 * whole ride's shortest and longest, and how often they leave in each part
 * of the day (`from`, where the part starts, or the first bus in the first
 * part of a line that doesn't run all day; `every`, the shortest and longest
 * gaps after a bus leaving in it, to a bus by the next part's end: a longer
 * one is a break, not how often). null: no buses that day.
 * @param {[number, number][]} trips as bus-schedules.json has them
 */
export function lineFacts(trips) {
    const day = inDayOrder(trips);
    if (!day.length) return null;
    const starts = day.map(([start]) => start);
    const rides = day.map(([, ride]) => ride);
    const [first, last] = [starts[0], starts[starts.length - 1]];
    const allDay = starts.length > 1 && first + DAY - last <= ALL_DAY_GAP;
    /** @type {{ from: number, to: number, every: [number, number] }[]} */
    const parts = [];
    for (let p = 0; p < PARTS.length - 1; p++) {
        const end = PARTS[p + 2] ?? PARTS[p + 1];
        const gaps = starts.slice(1).flatMap((start, i) => starts[i] >= PARTS[p] && starts[i] < PARTS[p + 1] && start <= end ? [start - starts[i]] : []);
        if (!gaps.length) continue;
        parts.push({ from: !allDay && !parts.length ? Math.max(first, PARTS[p]) : PARTS[p], to: PARTS[p + 1], every: [Math.min(...gaps), Math.max(...gaps)] });
    }
    return { first, last, allDay, ride: /** @type {[number, number]} */ ([Math.min(...rides), Math.max(...rides)]), parts };
}

// ── The page ────────────────────────────────────────────────────────────────

// Weekdays, Saturday and Sunday, as a line's days: a line with no times
// has them, and so has every line in a file from before a line's own days
const THREE_KINDS = [[1, 2, 3, 4, 5], [6], [0]];

/**
 * A line's schedule as bus-schedules.json's schema 3 has it (decision 99).
 * One from before (schema 2: each direction's trips by kind of day) has
 * weekdays, Saturday and Sunday as its days: so a deploy whose page comes
 * before the build that makes the file again (or a build that can't) still
 * draws its pages. One older still (no ways): null, as if it had no times.
 * @param {LineSchedule} schedule @returns {LineSchedule | null}
 */
export function lineSchedule(schedule) {
    if (Array.isArray(schedule.days)) return schedule;
    if (!schedule.directions.every(direction => Array.isArray(direction?.ways))) return null;
    const old = /** @type {({ ways: Way[] } & Record<DayKind, [number, number, number][]>)[]} */ (/** @type {unknown} */ (schedule.directions));
    return { ...schedule, days: THREE_KINDS, directions: old.map(d => ({ ways: d.ways, trips: [d.weekday, d.saturday, d.sunday] })) };
}

/**
 * What the line pages are drawn from, read once per change of any of them
 * @typedef {{
 *   lines: BusLine[], bySlug: Map<string, BusLine>,
 *   stops: Map<string, BusStops['stops'][number]>, at: Record<string, number>,
 *   schedules: Map<string, LineSchedule>, today: { day: number, holiday: boolean },
 *   places: Place[],
 * }} LineData
 */

/**
 * The line pages' data from the files as they are. today: the day of the
 * week whose buses run now (todayDay).
 * @param {BusLines} lines @param {BusStops} stops @param {BusSchedules | null} schedules
 * @param {Rail | null} rail @param {Trains | null} trains @param {{ day: number, holiday: boolean }} today
 * @returns {LineData}
 */
export function lineData(lines, stops, schedules, rail, trains, today) {
    return {
        lines: lines.lines,
        bySlug: new Map(lines.lines.map(line => [lineSlug(line.line), line])),
        stops: new Map(stops.stops.map(row => [/** @type {string} */ (row[stops.fields.indexOf('code')]), row])),
        at: Object.fromEntries(stops.fields.map((field, i) => [field, i])),
        schedules: new Map((schedules?.lines ?? []).flatMap(line => {
            const schedule = lineSchedule(line);
            return schedule ? [[line.line, schedule]] : [];
        })),
        today,
        places: stationPlaces(rail, trains),
    };
}

// Days with names of their own, by their days from Monday: the key of the
// button's name (line.day-…) and of the days' words (line.…)
const NAMED = new Map([['1,2,3,4,5', 'weekdays'], ['6', 'saturday'], ['0', 'sunday'], ['1,2,3,4,5,6,0', 'every-day']]);

/**
 * A line's days as its page names them (decision 99): a line whose days are
 * weekdays, Saturday and Sunday, or every day, by those names ("Weekdays");
 * any other line's by the days' short names, two or more in a row a range,
 * the others with commas ("Mon-Tue, Thu-Fri", "Sat-Sun"). `label`: the
 * button's for the eye; `heard`: its words for screen readers, the days
 * whole for short names ("Monday to Thursday", as DESIGN.md's minutes);
 * `words`: the whole line's heading's, the day with Sunday "and holidays"
 * @param {number[][]} days @param {(key: string) => string} s
 * @returns {{ label: string, heard: string, words: string }[]}
 */
export function dayNames(days, s) {
    /** @param {number[]} day */
    const fromMonday = day => [...day].sort((a, b) => FROM_MONDAY.indexOf(a) - FROM_MONDAY.indexOf(b));
    if (days.every(day => NAMED.has(fromMonday(day).join()))) return days.map(day => {
        const key = NAMED.get(fromMonday(day).join());
        return { label: s(`line.day-${key}`), heard: s(`line.day-${key}`), words: s(`line.${key}`) };
    });
    const [short, long] = [s('line.days-short').split(' '), s('line.days-long').split(' ')];
    return days.map(day => {
        // Its days in a row, as where they are in the week from Monday
        /** @type {[number, number][]} */
        const runs = [];
        for (const at of fromMonday(day).map(d => FROM_MONDAY.indexOf(d))) {
            const run = runs.at(-1);
            if (run && run[1] === at - 1) run[1] = at;
            else runs.push([at, at]);
        }
        const label = runs.map(([a, b]) => a === b ? short[a] : `${short[a]}-${short[b]}`).join(', ');
        const said = runs.flatMap(([a, b]) => b - a >= 2 ? [format(s('line.days-range'), { from: long[a], to: long[b] })] : long.slice(a, b + 1));
        /** @param {string[]} items */
        const list = items => items.length > 1 ? `${items.slice(0, -1).join(', ')} ${s('line.and')} ${items[items.length - 1]}` : items[0];
        return { label, heard: list(said), words: list(day.includes(0) ? [...said, s('line.holidays')] : said) };
    });
}

/**
 * A direction as bus-schedules.json has it, or with no schedule its own
 * route alone, with no buses
 * @param {LineSchedule | undefined} schedule @param {BusLine['directions'][number]} direction @param {number} i
 * @returns {import('../../public/js/core/line-times.js').Direction}
 */
const directionTimes = (schedule, direction, i) => schedule?.directions[i] ?? {
    ways: [{ route: direction.route, stops: direction.stops, share: direction.stops.map(() => 0) }], trips: [],
};

/**
 * What a line's page shows, as data for server/views/buses/line.hbs (design
 * G, decisions 86 and 99): the line and its directions with today's hours; a
 * stop picked from the direction's stops (its first, until the page's script
 * picks the nearest or the one in the address), its buses by the hour on one
 * of its days (today's), and the whole line for each of its days.
 * dir: the direction shown (the other is there, hidden until found);
 * dated: false leaves out what changes by itself, today's day (the line's
 * day of the most days of the week is shown) and the day the times were
 * fetched (the page as the sitemap's dates see it, decision 85)
 * @param {LineData} data @param {BusLine} line @param {Lang} lang @param {(key: string) => string} s
 * @param {{ dir?: number, dated?: boolean }} [options]
 */
export function lineView(data, line, lang, s, { dir = 0, dated = true } = {}) {
    const schedule = data.schedules.get(line.line);
    const days = schedule?.days ?? THREE_KINDS;
    const names = dayNames(days, s);
    // The day shown: today's, or undated the one of the most days of the week (the first of as many)
    const today = dated ? dayOn(days, data.today.day) : days.reduce((most, day, d) => day.length > days[most].length ? d : most, 0);
    const holiday = dated && data.today.holiday;
    const shown = Math.min(dir, line.directions.length - 1);
    const { at } = data;
    /** @param {string} code */
    const stopOf = code => {
        const row = data.stops.get(code);
        if (!row) return null;
        const el = /** @type {string} */ (row[at.el]);
        return {
            code, lat: /** @type {number} */ (row[at.lat]), lng: /** @type {number} */ (row[at.lng]),
            name: { el, en: /** @type {string} */ (row[at.en]) || latinName(el) },
            lines: /** @type {string[]} */ (row[at.lines]), row,
        };
    };
    /** @param {Place} place */
    const station = place => ({
        href: place.href,
        name: localName(place.name, lang),
        pills: pillList(place.lines.map(id => linePill(id, place.lineNames[id], 's'))),
    });
    const directions = line.directions.map((direction, i) => {
        const to = localName(direction.to, lang);
        const times = directionTimes(schedule, direction, i);
        const own = direction.stops.flatMap(code => stopOf(code) ?? []);
        // Its stops, those only some of its buses call at put in (a stop
        // bus-stops.json doesn't have left out)
        const stops = lineStops(times).flatMap(stop => {
            const found = stopOf(stop.code);
            return found ? [{ ...stop, ...found }] : [];
        });
        /** @param {string} code */
        const nameOf = code => localName(stopOf(code)?.name ?? { el: code, en: code }, lang);
        const words = times.ways.map((_, w) => w ? wayWords(times, w, nameOf, s) : '');
        const rides = middleRides(times);
        const minutes = minutesIn(times, stops, rides);
        const facts = days.map((_, d) => schedule ? lineFacts(wholeTrips(schedule.directions[i], d)) : null);
        const todays = facts[today];
        // The stations to change to, each once, in the order the line reaches them
        /** @type {Map<string, Place>} */
        const changes = new Map();
        for (const stop of own) for (const place of nearStop(data.places, stop)) if (!changes.has(place.href)) changes.set(place.href, place);
        const listed = stops.map((stop, k) => {
            const near = nearStop(data.places, stop);
            return {
                k, code: stop.code, name: localName(stop.name, lang),
                into: k ? minutesMark(minutes[k], s, { about: true }) : '',
                side: stop.side, only: stop.side ? sideWords(times, stop, s) : '',
                stations: near.map(station),
                script: { code: stop.code, lat: stop.lat, lng: stop.lng, calls: stop.calls, side: stop.side, stations: near.map(place => ({ href: place.href, name: localName(place.name, lang), lines: place.lines.map(id => [id, place.lineNames[id]]) })) },
            };
        });
        return {
            i,
            shown: i === shown,
            to,
            star: favouriteButton({
                kind: 'line', key: lineFavourite(line.line, i), cls: 'line-favourite', hidden: true,
                label: `${s('favourites.star')}: ${s('buses.line')} ${line.line}, ${s('buses.toward')} ${to}`,
            }),
            hours: !todays ? s('line.no-buses-today') : todays.allDay ? s('line.all-day') : `${clock(todays.first)}-${clock(todays.last)}`,
            stops: listed,
            first: listed[0],
            // A trip from it, on the Trip page (decision 88): the page's
            // script follows the stop picked
            trip: listed.length ? html`${tripLink({ from: { lat: stops[0].lat, lng: stops[0].lng, name: listed[0].name } })}` : null,
            timetable: schedule && listed.length ? stopTimetable(times, stops[0], today, words, s) : null,
            facts: facts.map((f, d) => ({ day: d, today: d === today, facts: factsView(f, s) })),
            changes: [...changes.values()].map(station),
            // For the page's script: its ways and buses, its stops (where they
            // are, which ways call at them, the stations near them), what marks
            // each way's buses say, and when today's buses leave its first
            // stop, for how often they run now
            script: {
                to: direction.to, ways: times.ways, trips: times.trips,
                stops: listed.map(stop => stop.script), words,
                today: todays ? inDayOrder(wholeTrips(schedule?.directions[i], today)).map(([start]) => start) : [],
            },
        };
    });
    const name = localName(line.name, lang);
    return {
        line: line.line,
        slug: lineSlug(line.line),
        // The line itself as its plate (a line is always its plate, DESIGN.md)
        crumbs: lineCrumbs(line, s).map((crumb, i, all) => i === all.length - 1 ? { ...crumb, name: busPlate(line.line, 's') } : crumb),
        numberPlate: busPlate(line.line, 'l', s('buses.line')),
        name,
        directions,
        circular: line.directions.length === 1,
        holiday,
        timed: Boolean(schedule),
        days: names.map((name, d) => ({ day: d, label: name.label, heard: name.heard, pressed: d === today, today: d === today ? `, ${s('line.today')}` : '' })),
        wholeTitles: names.map((name, d) => ({ day: d, title: format(s('line.whole'), { days: name.words }), shown: d === today })),
        source: !schedule ? s('line.no-schedule')
            : schedule.from === 'oasa' ? (dated ? format(s('line.from-oasa'), { date: formatDate(schedule.at) }) : s('line.from-oasa-undated'))
            : formatHtml(s('line.from-feed'), { line: busPlate(line.line) }),
        data: { line: line.line, dir: shown, day: today, timed: Boolean(schedule), directions: directions.map(d => d.script) },
    };
}

// A day's whole-line facts as the page shows them; null: no buses
/** @param {ReturnType<typeof lineFacts>} facts @param {(key: string) => string} s */
const factsView = (facts, s) => facts && {
    allDay: facts.allDay,
    first: clock(facts.first),
    last: clock(facts.last),
    ride: minutesMark(facts.ride[0] === facts.ride[1] ? facts.ride[0] : facts.ride, s, { about: true }),
    parts: facts.parts.map(part => ({
        from: part.from, to: part.to, clock: clock(part.from),
        every: minutesMark(part.every[0] === part.every[1] ? part.every[0] : part.every, s),
    })),
};

// What a stop off the direction's own route says: only the buses of the
// hours their routes' names say, or only some
/** @param {import('../../public/js/core/line-times.js').Direction} times @param {import('../../public/js/core/line-times.js').LineStop} stop @param {(key: string) => string} s */
function sideWords(times, stop, s) {
    const hours = stop.calls.map(([way]) => times.ways[way].hours);
    if (hours.every(Boolean)) return format(s('line.only-hours'), { hours: /** @type {[number, number][][]} */ (hours).flat().map(([from, to]) => `${clock(from)}-${clock(to % DAY)}`).join(', ') });
    return s('line.only-some');
}

/**
 * A stop's timetable on one of its line's days, as the page first shows it:
 * its rows (no time marked gone or next: the page's script does that), the
 * marks' words, and whether all its buses are worked out (~)
 * @param {import('../../public/js/core/line-times.js').Direction} times @param {import('../../public/js/core/line-times.js').LineStop} stop
 * @param {number} day @param {string[]} words @param {(key: string) => string} s
 */
function stopTimetable(times, stop, day, words, s) {
    const at = timesAt(times, day, stop);
    const marks = marksOf(at);
    const said = new Map([...marks.keys()].map(way => [way, words[way]]));
    return {
        rows: timetableRows(hourRows(at, marks, null), said, s),
        empty: !at.length,
        notes: [...marks].map(([way, mark]) => ({ mark, words: words[way] })),
    };
}

/** @param {BusLine} line @param {(key: string) => string} s */
const lineCrumbs = (line, s) => [
    { name: s('tool.buses.short'), path: BUS_LINES_PATH },
    { name: line.line, path: linePath(line.line) },
];

// A line page's own strings (line.*), beside the Buses page's
export const LINE_STRINGS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'views', 'bus-lines.json'), 'utf8'));

// The strings a line's page uses: the Buses page's (its script draws the
// stops as that page does), its own and the breadcrumb's name
/** @param {import('../../types/pages.js').Tool[]} tools */
const lineStrings = tools => mergeStrings(
    tools.find(t => t.id === 'buses')?.strings ?? {},
    LINE_STRINGS,
    Object.fromEntries(LANGS.map(lang => [lang, { 'stations.breadcrumb': STATION_STRINGS[lang]['stations.breadcrumb'] }])),
);

/**
 * One line's page, in either direction (dir)
 * @param {LineData} data @param {BusLine} line
 * @param {{ tools: import('../../types/pages.js').Tool[], origin?: string, dir?: number }} options
 * @returns {import('../../types/pages.js').Page}
 */
export function linePage(data, line, { tools, origin = '', dir = 0 }) {
    const mode = data.schedules.get(line.line)?.mode === 'trolley' ? 'trolley' : 'bus';
    return {
        path: linePath(line.line),
        title: `line.${mode}-page-title`,
        description: line.directions.length > 1 ? 'line.description' : 'line.circular-description',
        values: lang => ({
            line: line.line,
            name: localName(line.name, lang),
            to: localName(line.directions[0].to, lang),
            back: localName(line.directions[1]?.to ?? line.directions[0].to, lang),
        }),
        structuredData: (lang, s) => breadcrumbData(lineCrumbs(line, s), lang, origin),
        content: (lang, strings) => view('server/views/buses/line.hbs')(lineView(data, line, lang, stringGetter(strings, lang), { dir }), { lang, strings }),
        steadyContent: (lang, strings) => view('server/views/buses/line.hbs')(lineView(data, line, lang, stringGetter(strings, lang), { dated: false }), { lang, strings }),
        strings: lineStrings(tools),
        scripts: ['/tools/buses/line.js'],
        readyBuses: true,
        active: 'buses',
    };
}

// The line pages: → { router, paths(), pages() } (stationRouter, with no
// index: /buses is the Buses page). Before them, the moves to them: the
// Buses page's view of a line (/buses?line=Χ95&dir=1 → /buses/x95?dir=1),
// and a number written another way (/buses/Χ95, /buses/X95 → /buses/x95),
// whether or not there's such a line: the page says so (404).
// A page is drawn again once any file it's drawn from changes, or the day
// whose buses it shows (serviceDay).
/**
 * @param {{ linesFile: string, stopsFile: string, schedulesFile: string, railFile: string, trainsFile?: string,
 *   renderPage: (page: import('../../types/pages.js').Page, lang: Lang) => string,
 *   tools: import('../../types/pages.js').Tool[], origin?: string, now?: () => Date,
 *   opened?: (req: import('express').Request, lang: Lang) => void }} options
 */
export function createLinePages({ linesFile, stopsFile, schedulesFile, railFile, trainsFile, renderPage, tools, origin = '', now = () => new Date(), opened }) {
    /** @type {() => { key: string | null, rail: BusLines | null }} */
    const lines = railReader(linesFile);
    /** @type {() => { key: string | null, rail: BusStops | null }} */
    const stops = railReader(stopsFile);
    /** @type {() => { key: string | null, rail: BusSchedules | null }} */
    const schedules = railReader(schedulesFile);
    const rail = railReader(railFile);
    /** @type {() => { key: string | null, rail: Trains | null }} */
    const trains = trainsFile ? railReader(trainsFile) : () => ({ key: null, rail: null });
    let made = /** @type {{ key: string | null, data: LineData | null }} */ ({ key: null, data: null });
    // The pages' data, made again when a file or the day changed
    const read = () => {
        const [l, st, sc, r, t] = [lines(), stops(), schedules(), rail(), trains()];
        const today = todayDay(sc.rail, now());
        const key = l.key && st.key ? `${l.key} ${st.key} ${sc.key} ${r.key} ${t.key} ${today.day} ${today.holiday}` : null;
        if (key !== made.key) made = { key, data: l.rail && st.rail && lineData(l.rail, st.rail, sc.rail, r.rail, t.rail, today) };
        return made;
    };
    const pages = stationRouter({
        base: BUS_LINES_PATH,
        index: false,
        read,
        ids: data => [...data.bySlug.keys()],
        variant: req => req.query.dir === '1' ? 1 : 0,
        keep: KEPT_PAGES,
        page: (data, slug, dir = 0) => linePage(data, /** @type {BusLine} */ (data.bySlug.get(/** @type {string} */ (slug))), { tools, origin, dir }),
        renderPage,
        opened,
    });

    const router = express.Router();
    for (const lang of LANGS) {
        const base = localPath(BUS_LINES_PATH, lang);
        router.get(base, (req, res, next) => {
            const asked = req.query.line;
            if (typeof asked !== 'string' || !lineSlug(asked)) return next();
            res.redirect(301, localPath(linePath(asked, req.query.dir === '1' ? 1 : 0), lang));
        });
        router.get(`${base}/:id`, (req, res, next) => {
            const slug = lineSlug(req.params.id);
            if (!slug || slug === req.params.id) return next();
            const query = new URLSearchParams(/** @type {Record<string, string>} */ (req.query)).toString();
            res.redirect(301, `${localPath(linePath(slug), lang)}${query ? `?${query}` : ''}`);
        });
    }
    router.use(pages.router);
    return { router, paths: pages.paths, pages: pages.pages };
}
