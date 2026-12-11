import { athensDate } from '../../tools/subway/client/network.js';
import { meters } from '../places/search.js';
import { lineDirections } from './build-bus.js';
import { onLiveRoutes, shared, withRides } from './bus-timetable.js';
import { isoDate } from './calendar.js';
import { DAY_KINDS, STOP_CODE } from './check-output.js';

// bus-schedules.json, the line pages' times (decision 86), built every night
// from OASA's schedules (oasa-schedules.js) on today's lines as bus-lines.json
// has them, and from the August feed (decision 30) for a line OASA has none
// for (yet):
// {
//   schema,
//   today: { date: '2026-12-03', day: 'sunday' } | null,   the day type OASA runs today, where it said
//   lines: [{ line: '040', mode: 'bus' | 'trolley', from: 'oasa' | 'feed', at: '2026-12-03',
//             directions: [{ ways: [{ route: '3922', stops: ['10361', …], share: [0, 31, …, 1000],
//                                     hours?: [[1320, 360]], note?: 'ΤΟ ΔΡΟΜΟΛΟΓΙΟ …' }, …],
//                            weekday: [[start, ride, way], …], saturday: […], sunday: […] }, …] }, …]
// }
// A line's directions are bus-lines.json's. A trip leaves its route's first
// stop `start` minutes after the day's midnight (more than 1440 after it: a
// day runs into the night), and is due at its last `ride` minutes later. A
// day with no buses has none. `at`: the day OASA's were fetched (Athens), or
// the feed was published. A line with no times from either is left out.
//
// Its trips are its own line code's, and its other codes' (short workings,
// "ΑΠΟ ΣΤΑΣΗ ΚΑΡΑΒΟΣ"), each on the direction most of its stops are on
// (decision 86). Each trip takes one of its direction's ways: a route with
// its stops, and OASA's note on the trip, where it has one. The first way is
// the direction's own route, bus-lines.json's. OASA doesn't say which of a
// code's routes a trip takes: a route whose name has hours ("[22:00-06:00]",
// the 040's night buses via Zappeio) takes those leaving in them (`hours`),
// the rest the code's main route. `share`: how much of the ride it takes to
// reach each stop, in thousandths, from the feed's trips on the route and the
// rides we measured; by how far along the route a stop is where the feed has
// none. A trip at a stop: start + ride × share / 1000, an estimate (~).
//
// OASA names its day types by the days they run on: "ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝΗ"
// (Monday to Friday), "ΧΕΙΜΕΡΙΝΟ ΔΕΥΤΕΡΑ - ΠΕΜΠΤΗ", "ΧΕΙΜΕΡΙΝΟ ΔΕ, ΤΡ, ΤΕ,
// ΠΕ, ΠΑ, ΣΑ", "ΧΕΙΜΕΡΙΝΟ ΟΛΕΣ", "WINTER ALL DAYS EXCEPT SUNDAY" (daysOf, the
// Greek name first). On a day of the week a line code runs the trips of
// every day type running on it, added up (onDay): on 10 December 2026,
// OASA's schedule of the day had the 750 running both its Monday to Thursday
// and its Monday to Friday types. A line's street-market day is a day type
// of its own: on it the line's own code runs part of the day and a code on
// the market's detour the rest (the 811's Wednesday, the 750's Friday). Of
// two day types for the very same days, only the newer runs, the higher
// code: the 724 had "ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝH" (70) and "ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝΗ"
// (157), and OASA ran 157. A kind of day is one day of the week (lineDays):
// Saturday, Sunday, and for weekdays the one whose buses most weekdays
// share, Wednesday of as many, as the feed's. So a weekday with other buses
// (the market's day, the 051's Friday) isn't shown. Those weekdays, the
// older of two day types and a day type whose days can't be told ("ΑΡΓΙΕΣ")
// are said in the warnings, by line.

const SCHEDULES_SCHEMA = 2;
// A ride's share, in thousandths
const SHARE = 1000;
// Another code's route counts on a direction when this much of its stops are on it, in order, and two at least
const ALONG = 0.5;
// A day's buses run until 04:30 (decision 86)
const DAY_ENDS = 4 * 60 + 30;
/** @typedef {import('../../types/data.js').DayKind} DayKind */
// The feed's weekday for each: a Wednesday, a Saturday, a Sunday (0)
const FEED_DAY = { weekday: 3, saturday: 6, sunday: 0 };
// The days of each kind, counted as the feed's (0: Sunday)
/** @type {Record<DayKind, number[]>} */
const KIND_DAYS = { weekday: [1, 2, 3, 4, 5], saturday: [6], sunday: [0] };
// The weekdays in the order a line's weekday is picked from those as common: the feed's first
const WEEKDAYS = [3, 1, 2, 4, 5];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// The days of the week from Sunday, as OASA writes them: in Greek, whole (a
// word starting so: ΚΥΡΙΑΚΗ, ΚΥΡΙΑΚΗΣ) or shortened (that word alone: ΚΥ),
// and in English (SUN, SUNDAY)
const WEEK = [['ΚΥΡΙΑΚ', 'ΚΥ', 'SUN'], ['ΔΕΥΤΕΡ', 'ΔΕ', 'MON'], ['ΤΡΙΤ', 'ΤΡ', 'TUE'], ['ΤΕΤΑΡΤ', 'ΤΕ', 'WED'],
    ['ΠΕΜΠΤ', 'ΠΕ', 'THU'], ['ΠΑΡΑΣΚΕΥ', 'ΠΑ', 'FRI'], ['ΣΑΒΒΑΤ', 'ΣΑ', 'SAT']];
// Words for several days
/** @type {[RegExp, number[]][]} */
const SEVERAL = [[/^(ΚΑΘΗΜΕΡΙΝ|DAILY|WEEKDAY)/, KIND_DAYS.weekday], [/^(ΟΛΕΣ|ΟΛΗ|ALL)$/, [0, 1, 2, 3, 4, 5, 6]]];
const EXCEPT = /^(ΕΚΤΟΣ|ΠΛΗΝ|EXCEPT)$/;
const TO = /^(-|–|ΕΩΣ|ΜΕΧΡΙ|TO)$/;

/**
 * @typedef {import('./oasa-network.js').Network} Network
 * @typedef {import('./oasa-schedules.js').Schedules} Schedules
 * @typedef {import('./oasa-schedules.js').DayType} DayType
 * @typedef {import('./bus-timetable.js').Week} Week
 * @typedef {import('./oasa-schedules.js').Trips} OasaTrips
 * @typedef {import('../../types/data.js').BusWay} Way
 * @typedef {Record<DayKind, [number, number, number][]>} Days [start, ride, way] by start
 */

// The days of the week a name says (0: Sunday): days, ranges ("ΔΕΥΤΕΡΑ -
// ΠΕΜΠΤΗ", "MONDAY TO THURSDAY", across Sunday too) and words for several
// days, less those after "ΕΚΤΟΣ" or "EXCEPT"
/** @param {string} name @returns {Set<number>} */
function daysIn(name) {
    /** @type {Set<number>} */
    const days = new Set();
    let except = false, range = false, last = -1;
    for (const word of name.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().match(/\p{L}+|[-–]/gu) ?? []) {
        if (EXCEPT.test(word)) { except = true; continue; }
        if (TO.test(word)) { range = last >= 0; continue; }
        const day = WEEK.findIndex(([greek, short, english]) => word.startsWith(greek) || word === short || word.startsWith(english));
        const these = day < 0 ? SEVERAL.find(([words]) => words.test(word))?.[1] ?? []
            : range ? Array.from({ length: (day - last + 7) % 7 + 1 }, (_, i) => (last + i) % 7) : [day];
        if (!these.length) continue;
        for (const d of these) except ? days.delete(d) : days.add(d);
        last = day;
        range = false;
    }
    return days;
}

// The days of the week a day type runs on, by its Greek name, else its English
/** @param {Pick<DayType, 'el' | 'en'>} day */
export function daysOf({ el, en }) {
    const days = daysIn(el);
    return days.size ? days : daysIn(en);
}

// The one kind of day a day type runs on; null: none, or more than one
/** @param {Pick<DayType, 'el' | 'en'>} day @returns {DayKind | null} */
export function kindOf(day) {
    const days = [...daysOf(day)];
    return DAY_KINDS.find(kind => days.length && days.every(d => KIND_DAYS[kind].includes(d))) ?? null;
}


// ── Routes ──────────────────────────────────────────────────────────────────

// The hours a route's name says its trips run, as [from, to) in minutes
// after midnight: "[22:00-06:00]" → [[1320, 360]]; "[19:00 ΕΩΣ ΛΗΞΗ]",
// "[20:30 - ΛΗΞΗ]" and "[FROM 20:00]" to the day's end at 04:30. null: none,
// or a route for some days of the week (a market's, "[ΚΑΘΕ ΠΕΜΠΤΗ
// 05:00-17:00]"), whose trips the hours alone can't tell from the others'.
/** @param {string} name @returns {[number, number][] | null} */
export function routeHours(name) {
    const at = name.indexOf('[');
    if (at < 0) return null;
    const notes = name.slice(at).normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
    if (daysIn(notes).size || /ΛΑΙΚ|MARKET/.test(notes)) return null;
    /** @param {string} h @param {string} m */
    const minutes = (h, m) => Number(h) * 60 + Number(m);
    /** @type {[number, number][]} */
    const ranges = [...notes.matchAll(/(\d{1,2}):(\d\d)\s*(?:-|–|ΕΩΣ|TO)\s*(\d{1,2}):(\d\d)/g)]
        .map(m => [minutes(m[1], m[2]), minutes(m[3], m[4])]);
    if (ranges.length) return ranges;
    const toEnd = /(\d{1,2}):(\d\d)\s*(?:-|–|ΕΩΣ|TO|TILL)?\s*(?:ΛΗΞΗ|END|TILL END)/.exec(notes) ?? /(?:ΑΠΟ|FROM)\s*(\d{1,2}):(\d\d)/.exec(notes);
    return toEnd ? [[minutes(toEnd[1], toEnd[2]), DAY_ENDS]] : null;
}

// Whether a trip leaving at `start` (past midnight too) is in a route's hours
/** @param {[number, number][]} hours @param {number} start */
const inHours = (hours, start) => hours.some(([from, to]) => {
    const t = start % 1440;
    return from < to ? t >= from && t < to : t >= from || t < to;
});

/** @param {import('./oasa-network.js').NetworkRoute} route */
const variant = route => /\[/.test(route.name.el);

/**
 * Each live route's share of the ride to each of its stops, in thousandths:
 * the mean of the feed's trips on it over a week, with the rides we measured
 * (withRides), so a stop the buses take long to reach gets its share
 * @param {(import('./bus-timetable.js').WeekRoute & { code: string })[]} timed
 * @returns {Map<string, number[]>}
 */
export function timedShares(timed) {
    /** @type {Map<string, { total: number[], n: number }>} */
    const sums = new Map();
    for (const route of timed) {
        // How many trips of the week run each profile
        const uses = route.profiles.map(() => 0);
        for (const pattern of route.days) for (const [, profile] of route.patterns[pattern]) uses[profile]++;
        route.profiles.forEach((offsets, profile) => {
            const end = offsets[offsets.length - 1];
            if (!uses[profile] || !(end > 0)) return;
            let sum = sums.get(route.code);
            if (!sum) sums.set(route.code, sum = { total: offsets.map(() => 0), n: 0 });
            if (sum.total.length !== offsets.length) return;
            offsets.forEach((offset, i) => { sum.total[i] += uses[profile] * offset / end; });
            sum.n += uses[profile];
        });
    }
    return new Map([...sums].map(([code, { total, n }]) => [code, steady(total.map(t => t / n))]));
}

// Shares from 0 to 1 as thousandths, never back, the last the whole ride
/** @param {number[]} shares */
function steady(shares) {
    let most = 0;
    return shares.map((share, i) => (most = i === shares.length - 1 ? SHARE : Math.min(SHARE, Math.max(most, Math.round(share * SHARE)))));
}

// A route the feed doesn't time: its shares by how far along it each stop is
/** @param {import('./oasa-network.js').NetworkStop[]} stops */
function sharesByDistance(stops) {
    let walked = 0;
    const along = stops.map((stop, i) => (walked += i ? meters(stops[i - 1], stop) : 0));
    return steady(along.map((at, i) => walked > 0 ? at / walked : i / (stops.length - 1)));
}

// ── Trips ───────────────────────────────────────────────────────────────────

/** @returns {Days} */
const noDays = () => ({ weekday: [], saturday: [], sunday: [] });
/** @param {[number, number, number][]} trips */
const sorted = trips => trips.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);

/**
 * OASA's day types a build leaves out, by name, each with the lines that
 * have it: those whose days can't be told, and the older of two for the
 * same days
 * @typedef {{ unknown: Map<string, Set<string>>, older: Map<string, Set<string>> }} Left
 * A day type that runs, with its days of the week
 * @typedef {{ day: DayType, days: number[] }} Running
 */

/** @param {Map<string, Set<string>>} left @param {DayType} day @param {string} line */
function leaveOut(left, day, line) {
    const name = day.el || day.en || day.code;
    let lines = left.get(name);
    if (!lines) left.set(name, lines = new Set());
    lines.add(line);
}

// A line code's day types that run: those whose days can be told, and of two
// for the very same days the newer, the higher code. The rest go into `left`.
/** @param {DayType[]} days @param {string} line @param {Left} left @returns {Running[]} */
function running(days, line, left) {
    /** @type {Map<string, Running>} */
    const bySet = new Map();
    for (const day of days) {
        const on = [...daysOf(day)].sort();
        if (!on.length) {
            leaveOut(left.unknown, day, line);
            continue;
        }
        const key = on.join();
        const other = bySet.get(key);
        if (!other) {
            bySet.set(key, { day, days: on });
            continue;
        }
        const newer = day.code.localeCompare(other.day.code, 'en', { numeric: true }) > 0;
        leaveOut(left.older, newer ? other.day : day, line);
        if (newer) bySet.set(key, { day, days: on });
    }
    return [...bySet.values()];
}

// A line code's trips on a day of the week (0: Sunday), there and back: those
// of every day type running on it, added up; a trip in two of them once,
// with OASA's note where one has it
/** @param {Running[]} types @param {Record<string, [OasaTrips, OasaTrips]>} trips @param {number} day @returns {[OasaTrips, OasaTrips]} */
function onDay(types, trips, day) {
    /** @type {Map<string, OasaTrips[number]>[]} */
    const ways = [new Map(), new Map()];
    for (const type of types) {
        if (!type.days.includes(day)) continue;
        (trips[type.day.code] ?? [[], []]).forEach((way, i) => {
            for (const trip of way) {
                const key = `${trip[0]} ${trip[1]}`;
                const kept = ways[i].get(key);
                if (!kept || (trip.length > 2 && kept.length < 3)) ways[i].set(key, trip);
            }
        });
    }
    return [[...ways[0].values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]), [...ways[1].values()].sort((a, b) => a[0] - b[0] || a[1] - b[1])];
}

/**
 * A line's trips from OASA's schedules, for each of its line codes (null:
 * none fetched), by kind of day, there (route type '1') and back ('2'), as
 * kept ([start, end, note?]). Each kind is a day of the week: Saturday,
 * Sunday, and for weekdays the one whose buses, every code's, most weekdays
 * share (Wednesday, of as many). `other`: the weekdays with other buses.
 * @param {string} line @param {(import('./oasa-schedules.js').CodeSchedules | undefined)[]} codes @param {Left} left
 * @returns {{ trips: (Record<DayKind, [OasaTrips, OasaTrips]> | null)[], other: number[] }}
 */
function fromOasa(line, codes, left) {
    const read = codes.map(code => code ? { types: running(code.days, line, left), trips: code.trips } : null);
    /** @param {number} day */
    const buses = day => JSON.stringify(read.map(code => code && onDay(code.types, code.trips, day)));
    const week = WEEKDAYS.map(day => ({ day, buses: buses(day) }));
    /** @param {string} these */
    const days = these => week.filter(w => w.buses === these).length;
    // (the first of as many: Wednesday's)
    const weekday = week.reduce((best, w) => days(w.buses) > days(best.buses) ? w : best);
    /** @type {Record<DayKind, number>} */
    const dayOf = { weekday: weekday.day, saturday: FEED_DAY.saturday, sunday: FEED_DAY.sunday };
    return {
        trips: read.map(code => code && /** @type {Record<DayKind, [OasaTrips, OasaTrips]>} */ (
            Object.fromEntries(DAY_KINDS.map(kind => [kind, onDay(code.types, code.trips, dayOf[kind])])))),
        other: week.filter(w => w.buses !== weekday.buses).map(w => w.day).sort(),
    };
}

/**
 * The feed's trips on one live route, by kind of day: [start, ride] in minutes
 * @param {(import('./bus-timetable.js').WeekRoute & { code: string })[]} routes the feed's on it
 * @returns {Record<DayKind, [number, number][]>}
 */
function fromFeed(routes) {
    return /** @type {Record<DayKind, [number, number][]>} */ (Object.fromEntries(DAY_KINDS.map(kind => [kind, routes.flatMap(route =>
        route.patterns[route.days[FEED_DAY[kind]]].map(([start, profile]) => /** @type {[number, number]} */ (
            [Math.round(start / 60), Math.max(1, Math.round(/** @type {number} */ (route.profiles[profile].at(-1)) / 60))])))])));
}

/**
 * A route of a line on one of its directions
 * @typedef {{ code: string, route: import('./oasa-network.js').NetworkRoute, dir: number, main: boolean,
 *   stops: import('./oasa-network.js').NetworkStop[], hours: [number, number][] | null }} LineRoute
 */

/**
 * The routes of every line code of a line number that run along one of its
 * directions: its own code's by their type, another code's (a short
 * working) the direction most of its stops are on, in order. left: another
 * code's routes along neither, by route code.
 * @param {Network} network @param {ReturnType<typeof lineDirections>[number]} line @param {string[]} left
 * @returns {LineRoute[]}
 */
function lineRoutes(network, { line, own, directions }, left) {
    /** @param {string} route */
    const stopsOf = route => (network.stops[route]?.stops ?? []).filter(stop => STOP_CODE.test(stop.code));
    const mains = directions.map(d => stopsOf(d.route.code).map(stop => stop.code));
    const codes = [own, ...network.lines.filter(l => l.line.trim() === line && l.code !== own.code)];
    return codes.flatMap(({ code }) => (network.routes[code] ?? []).flatMap(route => {
        const stops = stopsOf(route.code);
        if (stops.length < 2) return [];
        let dir = -1;
        if (code === own.code) dir = directions.findIndex(d => d.type === route.type);
        else {
            const along = mains.map(main => shared(stops.map(stop => stop.code), main).length);
            const most = Math.max(...along);
            if (most >= 2 && most >= stops.length * ALONG) dir = along.indexOf(most);
            else left.push(`${line} ${route.code}`);
        }
        if (dir < 0) return [];
        const main = code === own.code && route.code === directions[dir].route.code;
        return [{ code, route, dir, main, stops, hours: main ? null : routeHours(route.name.el) ?? routeHours(route.name.en) }];
    }));
}

// Day types left out, each with its lines: "ΑΡΓΙΕΣ (040, 550)"
/** @param {Map<string, Set<string>>} left */
const byName = left => [...left].sort(([a], [b]) => a.localeCompare(b)).map(([name, lines]) => `${name} (${[...lines].join(', ')})`).join(', ');

/**
 * bus-schedules.json from today's network, OASA's schedules (null: none
 * fetched yet), the feed's week (null: none) and the rides we measured
 * (bus-rides.json's, for the shares of a ride). today: 'YYYYMMDD'.
 * @param {Network | null} network @param {Schedules | null} schedules @param {Week | null} week @param {string} today
 * @param {Parameters<typeof withRides>[1]} [rides]
 * @returns {{ data: import('../../types/data.js').BusSchedules, warnings: string[] }}
 */
export function buildBusSchedules(network, schedules, week, today, rides = { rides: [] }) {
    if (!network) throw new Error('no bus network from OASA yet');
    // The feed's trips as planned, as OASA's are; the rides we measured only share them out
    const live = week ? onLiveRoutes(week.routes, network).routes : [];
    /** @type {Map<string, (import('./bus-timetable.js').WeekRoute & { code: string })[]>} */
    const feedRoutes = new Map();
    for (const route of live) feedRoutes.set(route.code, [...feedRoutes.get(route.code) ?? [], route]);
    const shares = timedShares(withRides(live, rides).routes);
    /** @type {Map<string, 'bus' | 'trolley'>} */
    const modes = new Map((week?.routes ?? []).map(route => [route.line, route.mode]));
    /** @type {Left} */
    const left = { unknown: new Map(), older: new Map() };
    const count = { oasa: 0, feed: 0, none: /** @type {string[]} */ ([]), along: /** @type {string[]} */ ([]), days: /** @type {string[]} */ ([]) };

    /** @type {import('../../types/data.js').BusSchedules['lines']} */
    const lines = [];
    for (const line of lineDirections(network)) {
        const routes = lineRoutes(network, line, count.along);
        const codes = [line.own, ...network.lines.filter(l => l.line.trim() === line.line && l.code !== line.own.code)].map(l => l.code);
        const oasa = schedules?.codes[line.own.code];
        const timed = oasa ? fromOasa(line.line, codes.map(code => schedules?.codes[code]), left) : null;
        const ownTrips = timed?.trips[0];
        const from = ownTrips && line.directions.some(d => DAY_KINDS.some(kind => ownTrips[kind][d.type === '1' ? 0 : 1].length)) ? 'oasa' : 'feed';
        if (from === 'oasa' && timed?.other.length) count.days.push(`${line.line} ${timed.other.map(d => DAY_NAMES[d]).join('/')}`);
        const directions = line.directions.map(d => ({ ways: /** @type {Way[]} */ ([]), byKey: new Map(), days: noDays(), main: d.route.code }));
        // A trip on a route, with OASA's note, as its direction's way
        /** @param {LineRoute} route @param {string} note */
        const wayOf = (route, note) => {
            const direction = directions[route.dir];
            const key = `${route.route.code} ${note}`;
            let way = direction.byKey.get(key);
            if (way === undefined) {
                direction.byKey.set(key, way = direction.ways.push({
                    route: route.route.code, stops: route.stops.map(stop => stop.code),
                    share: shares.get(route.route.code) ?? sharesByDistance(route.stops),
                    ...route.hours && { hours: route.hours }, ...note && { note },
                }) - 1);
            }
            return way;
        };
        // The main route of each direction is its first way, with buses or not
        for (const route of routes) if (route.main) wayOf(route, '');

        for (const [c, code] of codes.entries()) {
            const byKind = from === 'oasa' ? timed?.trips[c] : null;
            for (const type of ['1', '2']) {
                const ofType = routes.filter(r => r.code === code && r.route.type === type);
                if (!ofType.length) continue;
                if (from === 'feed') {
                    for (const route of ofType) {
                        const days = fromFeed(feedRoutes.get(route.route.code) ?? []);
                        for (const kind of DAY_KINDS) {
                            for (const [start, ride] of days[kind]) directions[route.dir].days[kind].push([start, ride, wayOf(route, '')]);
                        }
                    }
                    continue;
                }
                if (!byKind) continue;
                // Trips by the hours in a route's name, the rest the main one's
                const main = ofType.find(r => r.main) ?? ofType.find(r => !r.hours && !variant(r.route)) ?? ofType.find(r => !r.hours) ?? ofType[0];
                for (const kind of DAY_KINDS) {
                    for (const [start, end, note = ''] of byKind[kind][type === '1' ? 0 : 1]) {
                        const route = ofType.find(r => r !== main && r.hours && inHours(r.hours, start)) ?? main;
                        directions[route.dir].days[kind].push([start, Math.max(1, end - start), wayOf(route, note)]);
                    }
                }
            }
        }

        const base = { line: line.line, mode: modes.get(line.line) ?? 'bus' };
        if (!directions.some(d => DAY_KINDS.some(kind => d.days[kind].length))) {
            count.none.push(line.line);
            continue;
        }
        count[from]++;
        lines.push({
            ...base, from,
            at: from === 'oasa' ? athensDate(new Date(/** @type {import('./oasa-schedules.js').CodeSchedules} */ (oasa).at)) : /** @type {Week} */ (week).feed.modified,
            directions: directions.map(({ ways, days }) => ({ ways, weekday: sorted(days.weekday), saturday: sorted(days.saturday), sunday: sorted(days.sunday) })),
        });
    }
    if (!lines.length) throw new Error('no line has times, from OASA or the feed');

    // Today's day type, as OASA said it this morning
    const said = schedules?.today?.date === isoDate(today) ? schedules.today : null;
    const day = said && schedules?.codes[said.code]?.days.find(d => d.code === said.day);
    return {
        data: { schema: SCHEDULES_SCHEMA, today: said && day && kindOf(day) ? { date: said.date, day: /** @type {DayKind} */ (kindOf(day)) } : null, lines },
        warnings: [
            `${count.oasa} lines timed by OASA's schedules, ${count.feed} by the August feed`,
            ...count.none.length ? [`${count.none.length} lines with no times, left out: ${count.none.join(', ')}`] : [],
            ...left.unknown.size ? [`OASA's day types not understood, left out: ${byName(left.unknown)}`] : [],
            ...left.older.size ? [`OASA's day types for the same days as a newer one, left out: ${byName(left.older)}`] : [],
            ...count.days.length ? [`Weekdays with other buses than their line's weekdays, not shown: ${count.days.join(', ')}`] : [],
            ...count.along.length ? [`${count.along.length} routes of another line code along neither direction of their line, left out: ${count.along.join(', ')}`] : [],
        ],
    };
}
