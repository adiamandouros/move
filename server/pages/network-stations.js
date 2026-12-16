/** @typedef {import('../../types/data.js').Rail} Rail */
/** @typedef {import('../../types/data.js').Trains} Trains */
/** @typedef {import('../../types/data.js').Timetable} Timetable */
/** @typedef {import('../../types/data.js').TramLine} TramLine */
/** @typedef {import('../../types/data.js').BusStops} BusStops */
/** @typedef {import('../../types/pages.js').Lang} Lang */
import { format, formatDate, localName, walkingUrl } from '../../public/js/core/html.js';
import { favouriteButton } from '../../public/js/core/favourites.js';
import { linePill, pillList, stationSign } from '../../public/js/core/lines.js';
import { clockTime, STATION_PAGES } from '../../public/js/core/metro.js';
import { athensDate, suburbanId, withSuburban, withTram } from '../../tools/subway/client/network.js';
import { stringGetter } from './i18n.js';
import { railReader } from './rail-file.js';
import { stationChanges, stationWalks } from './station-changes.js';
import { daysText, directionCard, firstAndLast, infoLinks, lineNumber, placeData, seeAlso, stationRouter, stationStrings } from './stations.js';
import { view } from './templates.js';
import { busesHere } from './bus-near.js';

// A page for every tram stop and every suburban railway station, and an
// index of each, in English and Greek, beside the metro's (stations.js): one
// page per network, Syntagma the tram stop apart from Syntagma the metro
// station, joined by the walk between them (decision 55). They show what the
// data has: the stops either side, the walks to other stations, and first
// and last trains. No exits or lifts are recorded for them. Every tram stop
// is step-free from the street, as rail.json's tram says (decision 101); the
// suburban railway's access is not known yet. No lifts, so no lift caution.
//   /tram/stops, /tram/stops/<id>: rail.json's tram, by its timetable's typical week
//   /suburban/stations, /suburban/stations/<id>: trains.json, by date, for the days it holds

const TRAM_PATH = STATION_PAGES.tram;
const SUBURBAN_PATH = STATION_PAGES.suburban;

// A date's weekday (0 = Sunday)
/** @param {string} date */
const weekday = date => new Date(`${date}T12:00:00Z`).getUTCDay();

// First and last train leaving stop `index` on one direction on each of
// `dates` ('YYYY-MM-DD'), from a timetable by date (timetable.dates, as
// withSuburban builds the railway's): [{ date, first, last }], times in
// seconds since that day's midnight; first and last null on a date with no
// trains from here.
/** @param {Timetable} timetable @param {number} index @param {string[]} dates */
export function firstAndLastByDate(timetable, index, dates) {
    return dates.map(date => {
        const pattern = timetable.dates?.[date];
        const times = (pattern === undefined ? [] : timetable.patterns[pattern]).flatMap(([start, p]) => {
            const { stops, offsets } = timetable.profiles[p];
            const i = stops.indexOf(index);
            // Only trains that go on from here
            return i !== -1 && i < stops.length - 1 ? [start + offsets[i]] : [];
        });
        return times.length ? { date, first: Math.min(...times), last: Math.max(...times) } : { date, first: null, last: null };
    });
}

// "Today, Sun 15/11", or "Mon 16/11"
/** @param {string} date @param {string} today @param {(key: string) => string} s */
function dateText(date, today, s) {
    const [, m, d] = date.split('-');
    const day = `${s(`stations.day.${weekday(date)}`)} ${d}/${m}`;
    return date === today ? `${s('stations.today')}, ${day}` : day;
}

// The cards of a station on a network (rail.json's shape): one per direction
// of each of its lines that leaves from there, with its neighbours (link(id)),
// how its platform is reached from the street (the stop's stepFree, not known
// yet without one) and the first and last trains from here
// (times(direction, index), table rows). None for a direction that ends
// here: with no exits recorded, its card would only say the stop before,
// which the other direction's names.
// network: the tram's (trams: its cards say trams), or the suburban
// railway's (suburbanNetwork), typed by the tram's lines, which have the
// least of rail.json's shape.
/**
 * @template R
 * @param {{ stations: Record<string, import('../../types/data.js').Station>, lines: Record<string, TramLine>, trams?: boolean }} network
 * @param {string} id @param {Lang} lang @param {(key: string) => string} s
 * @param {(id: string | undefined) => { href: string, name: string } | null} link
 * @param {(direction: TramLine['directions'][string], index: number) => R[]} times
 */
function directionCards(network, id, lang, s, link, times) {
    let n = 0;
    return network.stations[id].lines.map(lineId => {
        const line = network.lines[lineId];
        return {
            key: lineId.toLowerCase(),
            badge: linePill(lineId, line.name),
            directions: Object.entries(line.directions)
                .filter(([, direction]) => direction.stops.slice(0, -1).some(stop => stop.station === id))
                .map(([dirId, direction]) => {
                    const index = direction.stops.findIndex(stop => stop.station === id);
                    const next = direction.stops[index + 1]?.station;
                    return {
                        ...directionCard({
                            n: n++, lineId, lineName: line.name, dirId, end: localName(direction.toward, lang),
                            previous: link(direction.stops[index - 1]?.station), next: link(next), stepFree: direction.stops[index].stepFree, trams: network.trams, s,
                        }),
                        arriving: null,
                        times: times(direction, index),
                        timesToward: localName(direction.toward, lang),
                        others: [],
                        fromStasy: false,
                    };
                }),
        };
    });
}

// ── The tram ────────────────────────────────────────────────────────────────

// The subway planner's id for tram stop `id`: "-tram" where a metro station has its id (withTram)
// The tram's pages are drawn only from a rail.json with the tram (their ids are its stops)
/** @param {Rail} rail */
const tramOf = rail => /** @type {NonNullable<Rail['tram']>} */ (rail.tram);

/** @param {Rail} rail @param {string} id */
const tramPlannerId = (rail, id) => Object.hasOwn(rail.stations, id) ? `${id}-tram` : id;

/** @param {Rail} rail @param {string | null} id @param {Lang} lang @param {(key: string) => string} s */
function tramBreadcrumb(rail, id, lang, s) {
    return [
        { name: s('stations.subway'), path: '/subway' },
        { name: s('stations.tram-title'), path: TRAM_PATH },
        ...(id ? [{ name: localName(tramOf(rail).stations[id].name, lang), path: `${TRAM_PATH}/${id}` }] : []),
    ];
}

// What a tram stop's page shows, as data for server/views/stations/station.hbs
/**
 * @param {Rail} rail @param {string} id @param {Lang} lang @param {(key: string) => string} s
 * @param {Trains | null} [trains] for the walks to the suburban railway
 * @param {BusStops | null} [busStops] for the bus lines that stop near it
 */
export function tramStopView(rail, id, lang, s, trains = null, busStops = null) {
    const tram = tramOf(rail);
    const stop = tram.stations[id];
    const name = localName(stop.name, lang);
    /** @param {string | undefined} stopId */
    const link = stopId => stopId ? { href: `${TRAM_PATH}/${stopId}`, name: localName(tram.stations[stopId].name, lang) } : null;
    /** @param {number | null} seconds */
    const time = seconds => seconds === null ? s('stations.all-night') : clockTime(seconds);
    /** @param {{ days: number[], first: number | null, last: number | null }} t */
    const row = t => ({ days: daysText(t.days, s), first: time(t.first), last: time(t.last) });
    const lines = directionCards({ stations: tram.stations, lines: tram.lines, trams: true }, id, lang, s, link, (direction, index) => firstAndLast(direction.timetable, index).map(row));
    const plannerId = tramPlannerId(rail, id);
    const [lat, lng] = stop.coords;
    return {
        id,
        plannerId,
        name,
        sign: stationSign(name, stop.lines, 'l'),
        here: s('stations.tram-lines-here'),
        crumbs: tramBreadcrumb(rail, id, lang, s),
        changes: stationChanges(rail, trains, `tram:${id}`, lang, s),
        buses: busesHere([stop.coords], busStops),
        lines,
        walking: walkingUrl(lat, lng),
        favourite: favouriteButton({ kind: 'station', key: plannerId, text: s('favourites.star'), cls: 'btn btn-sm btn-outline-secondary rounded-pill', hidden: true }),
        // The tram's closing times are in Info's, with the metro's
        moreInfo: infoLinks(['hours'], s),
        // The tram's timetable is the metro's feed
        timetable: { gtfs: lines.some(line => line.directions.some(d => d.times.length)) ? { old: athensDate() > rail.feed.validTo, date: formatDate(rail.feed.validTo) } : null },
    };
}

// The index of every tram stop by line
/** @param {Rail} rail @param {Lang} lang @param {(key: string) => string} s */
export function tramIndexView(rail, lang, s) {
    const tram = tramOf(rail);
    return {
        crumbs: tramBreadcrumb(rail, null, lang, s),
        title: s('stations.tram-title'),
        intro: s('stations.tram-index-intro'),
        seeAlso: seeAlso('tram', s),
        lines: Object.entries(tram.lines).map(([lineId, line]) => ({
            key: lineId.toLowerCase(),
            heading: linePill(lineId, line.name, 'l'),
            number: lineNumber(lineId),
            // The direction with the most stops (T7's loop at Piraeus is one way only)
            stops: longest(line).map(id => {
                const stop = tram.stations[id];
                const others = [
                    ...stop.lines.filter(l => l !== lineId).map(l => linePill(l, tram.lines[l].name, 's')),
                    ...(stop.metro?.lines ?? []).map(l => linePill(l, rail.lines[l]?.name ?? l, 's')),
                ];
                return { href: `${TRAM_PATH}/${id}`, name: localName(stop.name, lang), changes: others.length ? pillList(others) : null };
            }),
        })),
    };
}

// A line's stops in the order of its direction with the most of them, each once
/** @param {TramLine} line */
const longest = line => [...new Set(Object.values(line.directions).reduce((a, b) => b.stops.length > a.stops.length ? b : a).stops.map(stop => stop.station))];

/**
 * @param {Rail} rail @param {string | null} id
 * @param {{ tools: import('../../types/pages.js').Tool[], origin?: string, trains?: Trains | null, busStops?: BusStops | null }} options
 * @returns {import('../../types/pages.js').Page}
 */
export function tramStopPage(rail, id, { tools, origin = '', trains = null, busStops = null }) {
    const common = commonPage(tools);
    if (!id) {
        return {
            ...common, path: TRAM_PATH, title: 'stations.tram-page-title', description: 'stations.tram-index-description',
            content: (lang, strings) => view('server/views/stations/index.hbs')(tramIndexView(rail, lang, stringGetter(strings, lang)), { lang, strings }),
        };
    }
    const stop = tramOf(rail).stations[id];
    return {
        ...common,
        path: `${TRAM_PATH}/${id}`,
        title: 'stations.tram-station-title',
        description: 'stations.tram-description',
        values: lang => ({ name: localName(stop.name, lang), lines: stop.lines.join(', ') }),
        structuredData: (lang, s) => placeData({ type: 'LightRailStation', name: localName(stop.name, lang), coords: stop.coords, crumbs: tramBreadcrumb(rail, id, lang, s) }, lang, origin),
        content: (lang, strings) => view('server/views/stations/station.hbs')(tramStopView(rail, id, lang, stringGetter(strings, lang), trains, busStops), { lang, strings }),
    };
}

// ── The suburban railway ────────────────────────────────────────────────────

// trains.json as rail.json's shape (withSuburban), by trains.json's own
// station ids: a direction for each station its trains end at, with every
// date's trains. null when it holds no trains.
/** @param {Trains} trains */
export function suburbanNetwork(trains) {
    const date = Object.keys(trains.dates ?? {}).find(d => trains.dates[d].length);
    if (!date) return null;
    return withSuburban(/** @type {Rail} */ ({ stations: {}, lines: {} }), trains, date);
}

// The suburban railway's pages are drawn only when it has trains (createNetworkStationPages)
/** @param {Trains} trains */
const networkOf = trains => /** @type {NonNullable<ReturnType<typeof suburbanNetwork>>} */ (suburbanNetwork(trains));

/** @param {Trains} trains @param {string | null} id @param {Lang} lang @param {(key: string) => string} s */
function suburbanBreadcrumb(trains, id, lang, s) {
    const [, , el = '', en = ''] = id ? trains.stations[id] : [];
    return [
        { name: s('stations.subway'), path: '/subway' },
        { name: s('stations.suburban-title'), path: SUBURBAN_PATH },
        ...(id ? [{ name: lang === 'el' ? el : en || el, path: `${SUBURBAN_PATH}/${id}` }] : []),
    ];
}

// What a suburban station's page shows, as data for server/views/stations/station.hbs.
// today: Athens' date, the first of the dates shown; dated: false leaves
// the rows by date out (the page as the sitemap's dates see it, decision 85);
// busStops: for the bus lines that stop near it
/**
 * @param {Rail} rail @param {Trains} trains @param {string} id @param {Lang} lang @param {(key: string) => string} s
 * @param {string} [today] @param {boolean} [dated] @param {BusStops | null} [busStops]
 */
export function suburbanStationView(rail, trains, id, lang, s, today = athensDate(), dated = true, busStops = null) {
    const network = networkOf(trains);
    const station = network.stations[id];
    const name = localName(station.name, lang);
    /** @param {string | undefined} stationId */
    const link = stationId => stationId ? { href: `${SUBURBAN_PATH}/${stationId}`, name: localName(network.stations[stationId].name, lang) } : null;
    const dates = dated ? Object.keys(trains.dates).filter(date => date >= today).sort() : [];
    /** @param {{ date: string, first: number | null, last: number | null }} t */
    const row = t => ({ days: dateText(t.date, today, s), first: t.first === null ? '' : clockTime(t.first), last: t.last === null ? '' : clockTime(t.last), none: t.first === null ? s('stations.no-trains') : null });
    const lines = directionCards(network, id, lang, s, link, (direction, index) => firstAndLastByDate(direction.timetable, index, dates).map(row));
    const plannerId = suburbanId(withTram(rail), id);
    const [lat, lng] = station.coords;
    return {
        id,
        plannerId,
        name,
        sign: stationSign(name, station.lines, 'l'),
        here: s('stations.suburban-lines-here'),
        crumbs: suburbanBreadcrumb(trains, id, lang, s),
        changes: stationChanges(rail, trains, `suburban:${id}`, lang, s),
        buses: busesHere([station.coords], busStops),
        // Beyond OASA's ticket, as the planners say: a Hellenic Train ticket,
        // or at the Airport the airport ticket, the metro's too (Airport · ticket)
        ticket: id === 'airport' ? s('stations.airport-ticket') : station.oasaTicket === false ? format(s('subway.train-ticket'), { station: name }) : null,
        // Info's closing times are the metro's and the tram's: only the airport here
        airportInfo: id === 'airport' ? infoLinks(['airport'], s) : [],
        lines,
        walking: walkingUrl(lat, lng),
        favourite: favouriteButton({ kind: 'station', key: plannerId, text: s('favourites.star'), cls: 'btn btn-sm btn-outline-secondary rounded-pill', hidden: true }),
        timetable: { suburban: lines.some(line => line.directions.some(d => d.times.length)) },
    };
}

// The index of every suburban station by line
/** @param {Rail} rail @param {Trains} trains @param {Lang} lang @param {(key: string) => string} s */
export function suburbanIndexView(rail, trains, lang, s) {
    const network = networkOf(trains);
    // The metro lines a short walk from each station
    /** @type {Record<string, string[]>} */
    const metro = {};
    for (const [a, b] of stationWalks(rail, trains)) {
        for (const [from, to] of [[a, b], [b, a]]) {
            if (from.startsWith('suburban:') && to.startsWith('metro:')) (metro[from.slice(9)] ??= []).push(...rail.stations[to.slice(6)]?.lines ?? []);
        }
    }
    return {
        crumbs: suburbanBreadcrumb(trains, null, lang, s),
        title: s('stations.suburban-title'),
        intro: s('stations.suburban-index-intro'),
        seeAlso: seeAlso('suburban', s),
        lines: Object.keys(network.lines).sort().map(lineId => ({
            key: lineId.toLowerCase(),
            heading: linePill(lineId, network.lines[lineId].name, 'l'),
            number: lineNumber(lineId),
            // Only the metro: the railway's lines share their track, so one beside another isn't a change
            stops: longest(network.lines[lineId]).map(id => {
                const others = [...new Set(metro[id] ?? [])].sort().map(l => linePill(l, rail.lines[l].name, 's'));
                return { href: `${SUBURBAN_PATH}/${id}`, name: localName(network.stations[id].name, lang), changes: others.length ? pillList(others) : null };
            }),
        })),
    };
}

/**
 * @param {Rail} rail @param {Trains} trains @param {string | null} id
 * @param {{ tools: import('../../types/pages.js').Tool[], origin?: string, today?: string, busStops?: BusStops | null }} options today: Athens' date (the tests')
 * @returns {import('../../types/pages.js').Page}
 */
export function suburbanStationPage(rail, trains, id, { tools, origin = '', today, busStops = null }) {
    const common = commonPage(tools);
    if (!id) {
        return {
            ...common, path: SUBURBAN_PATH, title: 'stations.suburban-page-title', description: 'stations.suburban-index-description',
            content: (lang, strings) => view('server/views/stations/index.hbs')(suburbanIndexView(rail, trains, lang, stringGetter(strings, lang)), { lang, strings }),
        };
    }
    const [lat, lng, el, en] = trains.stations[id];
    /** @param {Lang} lang */
    const name = lang => lang === 'el' ? el : en || el;
    return {
        ...common,
        path: `${SUBURBAN_PATH}/${id}`,
        title: 'stations.suburban-station-title',
        description: 'stations.suburban-description',
        values: lang => ({ name: name(lang), lines: networkOf(trains).stations[id].lines.join(', ') }),
        structuredData: (lang, s) => placeData({ type: 'TrainStation', name: name(lang), coords: [lat, lng], crumbs: suburbanBreadcrumb(trains, id, lang, s) }, lang, origin),
        content: (lang, strings) => view('server/views/stations/station.hbs')(suburbanStationView(rail, trains, id, lang, stringGetter(strings, lang), today, true, busStops), { lang, strings }),
        // Its rows by date move on every day: the sitemap's dates count the
        // page without them (decision 85)
        steadyContent: (lang, strings) => view('server/views/stations/station.hbs')(suburbanStationView(rail, trains, id, lang, stringGetter(strings, lang), today, false, busStops), { lang, strings }),
    };
}

// ── The pages ───────────────────────────────────────────────────────────────

// What every station page shares (registry.js lists a page's fields)
/** @param {import('../../types/pages.js').Tool[]} tools */
const commonPage = tools => ({ active: 'subway', ad: 'station', readyBuses: true, strings: stationStrings(tools) });

// The tram's and the suburban railway's station pages: → [{ router, paths() }]
// (stationRouter). The tram's are drawn from rail.json, the railway's from
// trains.json and rail.json; each lists the walks to the others' stations,
// and the bus lines that stop near it (bus-stops.json, busStopsFile).
/**
 * @param {{ railFile: string, trainsFile?: string, busStopsFile?: string, renderPage: (page: import('../../types/pages.js').Page, lang: Lang) => string,
 *   tools: import('../../types/pages.js').Tool[], origin?: string,
 *   opened?: (req: import('express').Request, lang: Lang) => void }} options
 */
export function createNetworkStationPages({ railFile, trainsFile, busStopsFile, renderPage, tools, origin = '', opened }) {
    const rail = railReader(railFile);
    /** @type {() => { key: string | null, rail: Trains | null }} */
    const trains = trainsFile ? railReader(trainsFile) : () => ({ key: null, rail: null });
    /** @type {() => { key: string | null, rail: BusStops | null }} */
    const busStops = busStopsFile ? railReader(busStopsFile) : () => ({ key: null, rail: null });
    const all = () => {
        const [r, t, b] = [rail(), trains(), busStops()];
        return { key: `${r.key} ${t.key} ${b.key}`, rail: r.rail, trains: t.rail, busStops: b.rail };
    };
    return [
        stationRouter({
            base: TRAM_PATH,
            read: () => {
                const { key, rail, trains, busStops } = all();
                return { key, data: rail && { rail, trains, busStops } };
            },
            ids: ({ rail }) => Object.keys(rail.tram?.stations ?? {}),
            page: ({ rail, trains, busStops }, id) => tramStopPage(rail, id, { tools, origin, trains, busStops }),
            renderPage,
            opened,
        }),
        stationRouter({
            base: SUBURBAN_PATH,
            read: () => {
                const { key, rail, trains, busStops } = all();
                const network = rail && trains && suburbanNetwork(trains);
                return { key, data: network && { rail, trains, network, busStops } };
            },
            ids: ({ network }) => Object.keys(network.stations),
            page: ({ rail, trains, busStops }, id) => suburbanStationPage(rail, trains, id, { tools, origin, busStops }),
            renderPage,
            opened,
        }),
    ];
}
