/** @typedef {import('../../types/data.js').BusLines} BusLines */
/** @typedef {BusLines['lines'][number]} BusLine */
/** @typedef {import('../../types/data.js').BusStops} BusStops */
/** @typedef {import('../../types/data.js').BusSchedules} BusSchedules */
/** @typedef {BusSchedules['lines'][number]} LineSchedule */
/** @typedef {import('../../types/data.js').Rail} Rail */
/** @typedef {import('../../types/data.js').Trains} Trains */
/** @typedef {import('../../types/pages.js').Lang} Lang */
/** @typedef {import('../../public/js/core/days.js').DayKind} DayKind */
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { dayType } from '../../public/js/core/days.js';
import { favouriteButton, lineFavourite } from '../../public/js/core/favourites.js';
import { distanceMeters } from '../../public/js/core/geo.js';
import { format, formatDate, formatHtml, localName } from '../../public/js/core/html.js';
import { BUS_LINES_PATH, busPlate, linePath, linePill, lineSlug, pillList } from '../../public/js/core/lines.js';
import { STATION_PAGES } from '../../public/js/core/metro.js';
import { latinName } from '../../public/js/core/text.js';
import { minutesMark } from '../../public/js/core/times.js';
import { athensNow } from '../../tools/subway/client/network.js';
import { LANGS, localPath, mergeStrings, stringGetter } from './i18n.js';
import { railReader } from './rail-file.js';
import { breadcrumbData, STATION_STRINGS, stationRouter } from './stations.js';
import { view } from './templates.js';

// A page for every bus line, in English and Greek (decision 86): /buses/040,
// /el/buses/x95. Drawn on the server from bus-lines.json (the line's stops
// both ways), bus-stops.json (their names and places), bus-schedules.json
// (its buses by kind of day) and rail.json and trains.json (the stations
// near its stops), as design G has it: the line and its two directions on
// top with today's hours, its stops, and the whole line for today at the
// bottom: first and last bus, the whole ride, how often by part of the day,
// the stations to change to. tools/buses/client/line.js gives the stops
// their live times, as the Buses page does, and says how often buses run
// now. /buses?line=040, the Buses page's view of a line until then, is
// moved here for good.

// A stop this near a metro or suburban railway station, or one of its ways
// in, is a change to it: about 3' on foot
export const NEAR_METRES = 200;
// A day's buses run from 04:30 to 04:30, so the night's are the day's last
// (decision 86): a bus leaving before 04:30 is the day before's
export const DAY_STARTS = 4 * 60 + 30;
// How many drawn line pages the server keeps, the ones opened last (about
// 45 KB each, so a few MB): drawing one takes a few milliseconds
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

// ── The stations near a line ────────────────────────────────────────────────

/**
 * A metro or suburban railway station, where a bus stop can be near it:
 * its own place and its ways in
 * @typedef {{ href: string, name: import('../../types/data.js').Names, lines: string[], lineNames: Record<string, string>, points: [number, number][] }} Place
 */

/** @param {Rail | null} rail @param {Trains | null} trains @returns {Place[]} */
export function stationPlaces(rail, trains) {
    /** @type {Place[]} */
    const places = Object.entries(rail?.stations ?? {}).map(([id, station]) => ({
        href: `${STATION_PAGES.metro}/${id}`,
        name: station.name,
        lines: station.lines,
        lineNames: Object.fromEntries(station.lines.map(line => [line, rail?.lines[line]?.name ?? line])),
        points: [station.coords, ...(station.exits ?? []).map(exit => exit.at)],
    }));
    // The railway's lines by station, from its trains (A1-A4)
    /** @type {Record<string, Set<string>>} */
    const linesAt = {};
    for (const day of Object.values(trains?.dates ?? {})) {
        for (const train of day) for (const id of train.stops) (linesAt[id] ??= new Set()).add(train.line);
    }
    for (const [id, [lat, lng, el, en]] of Object.entries(trains?.stations ?? {})) {
        const lines = [...linesAt[id] ?? []].sort();
        places.push({ href: `${STATION_PAGES.suburban}/${id}`, name: { el, en: en || el }, lines, lineNames: Object.fromEntries(lines.map(line => [line, trains?.lines?.[line]?.name ?? line])), points: [[lat, lng]] });
    }
    return places;
}

// The stations a stop is near, nearest first
/** @param {Place[]} places @param {{ lat: number, lng: number }} stop @returns {Place[]} */
export function nearStop(places, { lat, lng }) {
    return places
        .map(place => ({ place, metres: Math.min(...place.points.map(([a, b]) => distanceMeters(lat, lng, a, b))) }))
        .filter(({ metres }) => metres <= NEAR_METRES)
        .sort((a, b) => a.metres - b.metres)
        .map(({ place }) => place);
}

// ── The page ────────────────────────────────────────────────────────────────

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
    return {
        lines: lines.lines,
        bySlug: new Map(lines.lines.map(line => [lineSlug(line.line), line])),
        stops: new Map(stops.stops.map(row => [/** @type {string} */ (row[stops.fields.indexOf('code')]), row])),
        at: Object.fromEntries(stops.fields.map((field, i) => [field, i])),
        schedules: new Map((schedules?.lines ?? []).map(line => [line.line, line])),
        today,
        places: stationPlaces(rail, trains),
    };
}

// The kinds of day in the order they're named, with their names' keys
const KIND_NAMES = { weekday: 'line.weekdays', saturday: 'line.saturday', sunday: 'line.sunday' };

/**
 * What a line's page shows, as data for server/views/buses/line.hbs.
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
        const stops = direction.stops.flatMap(code => stopOf(code) ?? []);
        const facts = schedule ? lineFacts(schedule.directions[i]?.[kind] ?? []) : null;
        // The stations to change to, each once, in the order the line reaches them
        /** @type {Map<string, Place>} */
        const changes = new Map();
        const listed = stops.map(stop => {
            const near = nearStop(data.places, stop);
            for (const place of near) if (!changes.has(place.href)) changes.set(place.href, place);
            return { code: stop.code, name: localName(stop.name, lang), stations: near.map(station) };
        });
        return {
            i,
            shown: i === shown,
            to,
            star: favouriteButton({
                kind: 'line', key: lineFavourite(line.line, i), cls: 'line-favourite', hidden: true,
                label: `${s('favourites.star')}: ${s('buses.line')} ${line.line}, ${s('buses.toward')} ${to}`,
            }),
            hours: !facts ? s('line.no-buses-today') : facts.allDay ? s('line.all-day') : `${clock(facts.first)}-${clock(facts.last)}`,
            stops: listed,
            facts: facts && {
                allDay: facts.allDay,
                first: clock(facts.first),
                last: clock(facts.last),
                ride: minutesMark(facts.ride[0] === facts.ride[1] ? facts.ride[0] : facts.ride, s, { about: true }),
                parts: facts.parts.map(part => ({
                    from: part.from, to: part.to, clock: clock(part.from),
                    every: minutesMark(part.every[0] === part.every[1] ? part.every[0] : part.every, s),
                })),
            },
            changes: [...changes.values()].map(station),
            // For the page's script: the stops' rows as bus-stops.json has
            // them, and when today's buses leave, for how often they run now
            script: { to: direction.to, stops: stops.map(stop => stop.row), today: facts ? inDayOrder(schedule?.directions[i]?.[kind] ?? []).map(([start]) => start) : [] },
        };
    });
    const name = localName(line.name, lang);
    const days = s(KIND_NAMES[kind]);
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
        wholeTitle: format(s('line.whole'), { days }),
        source: !schedule ? s('line.no-schedule')
            : schedule.from === 'oasa' ? (dated ? format(s('line.from-oasa'), { date: formatDate(schedule.at) }) : s('line.from-oasa-undated'))
            : formatHtml(s('line.from-feed'), { line: busPlate(line.line) }),
        data: { line: line.line, dir: shown, kind, directions: directions.map(d => d.script), fields: Object.keys(at) },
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
