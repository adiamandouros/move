import { athensDate } from '../../tools/subway/client/network.js';
import { lineDirections } from './build-bus.js';
import { onLiveRoutes } from './bus-timetable.js';
import { isoDate } from './calendar.js';
import { DAY_KINDS } from './check-output.js';

// bus-schedules.json, the line pages' times (decision 86), built every night
// from OASA's schedules (oasa-schedules.js) on today's lines as bus-lines.json
// has them, and from the August feed (decision 30) for a line OASA has none
// for (yet):
// {
//   schema,
//   today: { date: '2026-12-03', day: 'sunday' } | null,   the day type OASA runs today, where it said
//   lines: [{ line: '040', mode: 'bus' | 'trolley', from: 'oasa' | 'feed', at: '2026-12-03',
//             directions: [{ weekday: [[start, ride], …], saturday: […], sunday: […] }, …] }, …]
// }
// A line's directions are bus-lines.json's, and its times its own line
// code's. A trip leaves the line's end `start` minutes after the day's
// midnight (more than 1440 after it: a day runs into the night), and is due
// at the other end `ride` minutes later. A day with no buses has none. `at`:
// the day OASA's were fetched (Athens), or the feed was published. A line
// with no times from either is left out.
//
// OASA names its day types by the days they run on: "ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝΗ"
// (Monday to Friday), "ΧΕΙΜΕΡΙΝΟ ΔΕΥΤΕΡΑ - ΠΕΜΠΤΗ", "ΧΕΙΜΕΡΙΝΟ ΔΕ, ΤΡ, ΤΕ,
// ΠΕ, ΠΑ, ΣΑ", "ΧΕΙΜΕΡΙΝΟ ΟΛΕΣ", "WINTER ALL DAYS EXCEPT SUNDAY" (daysOf, the
// Greek name first). A kind of day takes a day type running on its own day,
// the feed's (a Wednesday, a Saturday, a Sunday): of several, the one with
// the fewest days of other kinds (a Saturday's own before all days), then
// with the most of the kind's (Monday to Friday before Monday to Thursday),
// then with the most trips. So a Friday of its own is left out, its buses
// the weekday's. A day type no kind takes, or whose days can't be told
// ("ΑΡΓΙΕΣ"), is said in the warnings.

const SCHEDULES_SCHEMA = 1;
/** @typedef {import('../../types/data.js').DayKind} DayKind */
// The feed's weekday for each: a Wednesday, a Saturday, a Sunday (0)
const FEED_DAY = { weekday: 3, saturday: 6, sunday: 0 };
// The days of each kind, counted as the feed's (0: Sunday)
/** @type {Record<DayKind, number[]>} */
const KIND_DAYS = { weekday: [1, 2, 3, 4, 5], saturday: [6], sunday: [0] };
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
 * @typedef {[number, number][]} Trips [start, ride] by start
 * @typedef {Record<DayKind, Trips>} Days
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

/** @param {[number, number][]} trips @returns {Trips} */
const sorted = trips => trips.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
/** @returns {Days} */
const noDays = () => ({ weekday: [], saturday: [], sunday: [] });
/** @param {Days} days */
const anyTrips = days => DAY_KINDS.some(kind => days[kind].length);

/**
 * A line code's directions from OASA's schedules: for each of `types` ('1'
 * there, '2' back), its trips by kind of day. Day types whose days can't be
 * told go into `unknown`, and those no kind takes into `unused`, by name.
 * @param {import('./oasa-schedules.js').CodeSchedules} code @param {string[]} types
 * @param {{ unknown: Set<string>, unused: Set<string> }} left
 * @returns {Days[]}
 */
function fromOasa({ days, trips }, types, { unknown, unused }) {
    /** @param {DayType} day */
    const name = day => day.el || day.en || day.code;
    /** @param {DayType} day */
    const count = day => (trips[day.code] ?? [[], []]).reduce((n, way) => n + way.length, 0);
    const read = days.map(day => ({ day, days: [...daysOf(day)], trips: count(day) }));
    for (const { day, days } of read) if (!days.length) unknown.add(name(day));
    /** @type {Partial<Record<DayKind, DayType>>} */
    const chosen = {};
    for (const kind of DAY_KINDS) {
        /** @param {{ days: number[] }} type its days of other kinds */
        const others = ({ days }) => days.filter(d => !KIND_DAYS[kind].includes(d)).length;
        // Those running on its day: the fewest days of other kinds, then the most days, then the most trips
        chosen[kind] = read.filter(({ days }) => days.includes(FEED_DAY[kind]))
            .sort((a, b) => others(a) - others(b) || b.days.length - a.days.length || b.trips - a.trips)[0]?.day;
    }
    const taken = new Set(Object.values(chosen));
    for (const { day, days } of read) if (days.length && !taken.has(day)) unused.add(name(day));
    return types.map(type => {
        const days = noDays();
        for (const kind of DAY_KINDS) {
            const day = chosen[kind];
            const way = day ? trips[day.code]?.[type === '1' ? 0 : 1] ?? [] : [];
            days[kind] = sorted(way.map(([start, end]) => [start, Math.max(1, end - start)]));
        }
        return days;
    });
}

/**
 * The feed's trips on the routes of `routes` (a line code's of one type), by
 * kind of day: each leaves its first stop at `start`, due at its last a
 * profile later.
 * @param {Map<string, (import('./bus-timetable.js').WeekRoute & { code: string })[]>} feedRoutes @param {string[]} routes
 * @returns {Days}
 */
function fromFeed(feedRoutes, routes) {
    const days = noDays();
    for (const kind of DAY_KINDS) {
        days[kind] = sorted(routes.flatMap(code => feedRoutes.get(code) ?? []).flatMap(route =>
            route.patterns[route.days[FEED_DAY[kind]]].map(([start, profile]) => /** @type {[number, number]} */ (
                [Math.round(start / 60), Math.max(1, Math.round(/** @type {number} */ (route.profiles[profile].at(-1)) / 60))]))));
    }
    return days;
}

/**
 * bus-schedules.json from today's network, OASA's schedules (null: none
 * fetched yet) and the feed's week (null: none). today: 'YYYYMMDD'.
 * @param {Network | null} network @param {Schedules | null} schedules @param {Week | null} week @param {string} today
 * @returns {{ data: import('../../types/data.js').BusSchedules, warnings: string[] }}
 */
export function buildBusSchedules(network, schedules, week, today) {
    if (!network) throw new Error('no bus network from OASA yet');
    /** @type {Map<string, (import('./bus-timetable.js').WeekRoute & { code: string })[]>} */
    const feedRoutes = new Map();
    for (const route of week ? onLiveRoutes(week.routes, network).routes : []) feedRoutes.set(route.code, [...feedRoutes.get(route.code) ?? [], route]);
    /** @type {Map<string, 'bus' | 'trolley'>} */
    const modes = new Map((week?.routes ?? []).map(route => [route.line, route.mode]));
    const left = { unknown: /** @type {Set<string>} */ (new Set()), unused: /** @type {Set<string>} */ (new Set()) };
    const count = { oasa: 0, feed: 0, none: /** @type {string[]} */ ([]) };

    /** @type {import('../../types/data.js').BusSchedules['lines']} */
    const lines = [];
    for (const { line, own, directions } of lineDirections(network)) {
        const types = directions.map(d => d.type);
        const code = schedules?.codes[own.code];
        const oasa = code ? fromOasa(code, types, left) : [];
        const base = { line, mode: modes.get(line) ?? 'bus' };
        if (code && oasa.some(anyTrips)) {
            lines.push({ ...base, from: 'oasa', at: athensDate(new Date(code.at)), directions: oasa });
            count.oasa++;
            continue;
        }
        const feed = types.map(type => fromFeed(feedRoutes, (network.routes[own.code] ?? []).filter(r => r.type === type).map(r => r.code)));
        if (week && feed.some(anyTrips)) {
            lines.push({ ...base, from: 'feed', at: week.feed.modified, directions: feed });
            count.feed++;
            continue;
        }
        count.none.push(line);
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
            ...left.unknown.size ? [`OASA's day types not understood: ${[...left.unknown].sort().join(', ')}`] : [],
            ...left.unused.size ? [`OASA's day types left out: ${[...left.unused].sort().join(', ')}`] : [],
        ],
    };
}
