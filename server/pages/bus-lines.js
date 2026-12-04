/** @typedef {import('../../types/data.js').BusLines} BusLines */
/** @typedef {BusLines['lines'][number]} BusLine */
/** @typedef {import('../../types/data.js').BusStops} BusStops */
/** @typedef {import('../../types/data.js').BusSchedules} BusSchedules */
/** @typedef {BusSchedules['lines'][number]} LineSchedule */
/** @typedef {import('../../types/data.js').Rail} Rail */
/** @typedef {import('../../types/data.js').Trains} Trains */
/** @typedef {import('../../types/pages.js').Lang} Lang */
/** @typedef {import('../../public/js/core/days.js').DayKind} DayKind */
/** @typedef {import('./bus-near.js').Place} Place */
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { dayType } from '../../public/js/core/days.js';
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
// (its buses by kind of day and the ways they take) and rail.json and
// trains.json (the stations near its stops, bus-near.js), as design G has
// it: the line and its two directions on top with today's hours; a stop
// picked from the direction's stops (its first here), its buses by the hour
// today (/js/core/line-times.js); and the whole line for each kind of day at
// the bottom: first and last bus, the whole ride, how often by part of the
// day, the stations to change to. tools/buses/client/line.js picks the
// stop nearest you or the one in the address, asks for its live times,
// draws its buses again for the stop and day picked, and says how often
// buses run now. /buses?line=040, the Buses page's view of a line until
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

// Which kind of day's buses run now: OASA's word for the day where it gave
// one, else by the calendar, a Greek holiday running as a Sunday. `holiday`:
// Sunday's buses on another day.
/** @param {BusSchedules | null} schedules @param {Date} [now] @returns {{ kind: DayKind, holiday: boolean }} */
export function todayKind(schedules, now = new Date()) {
    const { date, weekday } = serviceDay(now);
    const kind = schedules?.today?.date === date ? schedules.today.day : dayType(date, weekday);
    return { kind, holiday: kind === 'sunday' && weekday !== 0 };
}

// A day's trips from a line's end in the order they leave, each [start, ride]
// in minutes, a start before 04:30 moved to the night at the day's end
/** @param {[number, number][]} trips @returns {[number, number][]} */
export const inDayOrder = trips => trips
    .map(([start, ride]) => /** @type {[number, number]} */ ([start < DAY_STARTS ? start + DAY : start, ride]))
    .sort((a, b) => a[0] - b[0]);

/**
 * A direction's trips on a kind of day that run its whole way, from its
 * first stop to its last as its own route does, each [start, ride]: the
 * 040's night route via Zappeio does, a short working doesn't
 * @param {LineSchedule['directions'][number] | undefined} direction @param {DayKind} kind
 * @returns {[number, number][]}
 */
export function wholeTrips(direction, kind) {
    if (!direction) return [];
    const [main] = direction.ways;
    const whole = direction.ways.map(way => way.stops[0] === main.stops[0] && way.stops[way.stops.length - 1] === main.stops[main.stops.length - 1]);
    return direction[kind].flatMap(([start, ride, way]) => whole[way] ? [/** @type {[number, number]} */ ([start, ride])] : []);
}

/**
 * What a direction's buses on one kind of day add up to: the first and last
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

/**
 * A line's schedule as bus-schedules.json's schema 2 has it. One from before
 * (schema 1: each direction's trips [start, ride], no ways) has its own route
 * as its only way, shared out by its stops' order: so a deploy whose page
 * comes before the build that makes the file again (or a build that can't)
 * still draws its pages, its times along the way rougher
 * @param {LineSchedule} schedule @param {BusLine | undefined} line @returns {LineSchedule}
 */
function withWays(schedule, line) {
    if (schedule.directions.every(direction => Array.isArray(direction?.ways))) return schedule;
    return {
        ...schedule,
        directions: schedule.directions.flatMap((direction, i) => {
            const own = line?.directions[i];
            if (!own || own.stops.length < 2) return [];
            const old = /** @type {Record<DayKind, [number, number][]>} */ (/** @type {unknown} */ (direction));
            /** @param {DayKind} kind @returns {[number, number, number][]} */
            const trips = kind => (old[kind] ?? []).map(([start, ride]) => [start, ride, 0]);
            return [{
                ways: [{ route: own.route, stops: own.stops, share: own.stops.map((_, k) => Math.round(k / (own.stops.length - 1) * 1000)) }],
                weekday: trips('weekday'), saturday: trips('saturday'), sunday: trips('sunday'),
            }];
        }),
    };
}

/**
 * What the line pages are drawn from, read once per change of any of them
 * @typedef {{
 *   lines: BusLine[], bySlug: Map<string, BusLine>,
 *   stops: Map<string, BusStops['stops'][number]>, at: Record<string, number>,
 *   schedules: Map<string, LineSchedule>, today: { kind: DayKind, holiday: boolean },
 *   places: Place[],
 * }} LineData
 */

/**
 * The line pages' data from the files as they are. today: the kind of day
 * running now (todayKind).
 * @param {BusLines} lines @param {BusStops} stops @param {BusSchedules | null} schedules
 * @param {Rail | null} rail @param {Trains | null} trains @param {{ kind: DayKind, holiday: boolean }} today
 * @returns {LineData}
 */
export function lineData(lines, stops, schedules, rail, trains, today) {
    const byLine = new Map(lines.lines.map(line => [line.line, line]));
    return {
        lines: lines.lines,
        bySlug: new Map(lines.lines.map(line => [lineSlug(line.line), line])),
        stops: new Map(stops.stops.map(row => [/** @type {string} */ (row[stops.fields.indexOf('code')]), row])),
        at: Object.fromEntries(stops.fields.map((field, i) => [field, i])),
        schedules: new Map((schedules?.lines ?? []).map(line => [line.line, withWays(line, byLine.get(line.line))])),
        today,
        places: stationPlaces(rail, trains),
    };
}

// The kinds of day in the order they're named, with their names' keys:
// the whole line's heading's, and the day buttons'
const KIND_NAMES = { weekday: 'line.weekdays', saturday: 'line.saturday', sunday: 'line.sunday' };
const DAY_BUTTONS = { weekday: 'line.day-weekdays', saturday: 'line.day-saturday', sunday: 'line.day-sunday' };
/** @type {DayKind[]} */
const KINDS = ['weekday', 'saturday', 'sunday'];

/**
 * A direction as bus-schedules.json has it, or with no schedule its own
 * route alone, with no buses
 * @param {LineSchedule | undefined} schedule @param {BusLine['directions'][number]} direction @param {number} i
 * @returns {import('../../public/js/core/line-times.js').Direction}
 */
const directionTimes = (schedule, direction, i) => schedule?.directions[i] ?? {
    ways: [{ route: direction.route, stops: direction.stops, share: direction.stops.map(() => 0) }], weekday: [], saturday: [], sunday: [],
};

/**
 * What a line's page shows, as data for server/views/buses/line.hbs (design
 * G, decision 86): the line and its directions with today's hours; a stop
 * picked from the direction's stops (its first, until the page's script
 * picks the nearest or the one in the address), its buses by the hour on a
 * kind of day (today's), and the whole line for each kind of day.
 * dir: the direction shown (the other is there, hidden until found);
 * dated: false leaves out what changes by itself, today's kind of day (a
 * weekday's shown) and the day the times were fetched (the page as the
 * sitemap's dates see it, decision 85)
 * @param {LineData} data @param {BusLine} line @param {Lang} lang @param {(key: string) => string} s
 * @param {{ dir?: number, dated?: boolean }} [options]
 */
export function lineView(data, line, lang, s, { dir = 0, dated = true } = {}) {
    const { kind, holiday } = dated ? data.today : { kind: /** @type {DayKind} */ ('weekday'), holiday: false };
    const schedule = data.schedules.get(line.line);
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
        const facts = Object.fromEntries(KINDS.map(k => [k, schedule ? lineFacts(wholeTrips(schedule.directions[i], k)) : null]));
        const today = facts[kind];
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
            hours: !today ? s('line.no-buses-today') : today.allDay ? s('line.all-day') : `${clock(today.first)}-${clock(today.last)}`,
            stops: listed,
            first: listed[0],
            // A trip from it, on the Trip page (decision 88): the page's
            // script follows the stop picked
            trip: listed.length ? html`${tripLink({ from: { lat: stops[0].lat, lng: stops[0].lng, name: listed[0].name } })}` : null,
            timetable: schedule && listed.length ? stopTimetable(times, stops[0], kind, words, s) : null,
            facts: KINDS.map(k => ({ kind: k, today: k === kind, facts: factsView(facts[k], s) })),
            changes: [...changes.values()].map(station),
            // For the page's script: its ways and buses, its stops (where they
            // are, which ways call at them, the stations near them), what marks
            // each way's buses say, and when today's buses leave its first
            // stop, for how often they run now
            script: {
                to: direction.to, ways: times.ways, weekday: times.weekday, saturday: times.saturday, sunday: times.sunday,
                stops: listed.map(stop => stop.script), words,
                today: today ? inDayOrder(wholeTrips(schedule?.directions[i], kind)).map(([start]) => start) : [],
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
        days: KINDS.map(k => ({ kind: k, label: s(DAY_BUTTONS[k]), pressed: k === kind, today: k === kind ? `, ${s('line.today')}` : '' })),
        wholeTitles: KINDS.map(k => ({ kind: k, title: format(s('line.whole'), { days: s(KIND_NAMES[k]) }), shown: k === kind })),
        source: !schedule ? s('line.no-schedule')
            : schedule.from === 'oasa' ? (dated ? format(s('line.from-oasa'), { date: formatDate(schedule.at) }) : s('line.from-oasa-undated'))
            : formatHtml(s('line.from-feed'), { line: busPlate(line.line) }),
        data: { line: line.line, dir: shown, kind, timed: Boolean(schedule), directions: directions.map(d => d.script) },
    };
}

// A kind of day's whole-line facts as the page shows them; null: no buses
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
 * A stop's timetable on a kind of day, as the page first shows it: its
 * rows (no time marked gone or next: the page's script does that), the
 * marks' words, and whether all its buses are worked out (~)
 * @param {import('../../public/js/core/line-times.js').Direction} times @param {import('../../public/js/core/line-times.js').LineStop} stop
 * @param {DayKind} kind @param {string[]} words @param {(key: string) => string} s
 */
function stopTimetable(times, stop, kind, words, s) {
    const at = timesAt(times, kind, stop);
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
        const today = todayKind(sc.rail, now());
        const key = l.key && st.key ? `${l.key} ${st.key} ${sc.key} ${r.key} ${t.key} ${today.kind} ${today.holiday}` : null;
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
