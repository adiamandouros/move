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
// OASA names its day types ("ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝΗ", "WINTER SUNDAY"): a
// weekday, Saturday or Sunday is told by its name (kindOf). One that's none
// of these is left out and said in the warnings, and of two of a kind, the
// one with more trips is taken.

const SCHEDULES_SCHEMA = 1;
/** @typedef {import('../../types/data.js').DayKind} DayKind */
// The feed's weekday for each: a Wednesday, a Saturday, a Sunday (0)
const FEED_DAY = { weekday: 3, saturday: 6, sunday: 0 };
/** @type {[DayKind, RegExp][]} */
const KIND_NAMES = [['sunday', /ΚΥΡΙΑΚ|SUNDAY/i], ['saturday', /ΣΑΒΒΑΤ|SATURDAY/i], ['weekday', /ΚΑΘΗΜΕΡΙΝ|DAILY|WEEKDAY/i]];

/**
 * @typedef {import('./oasa-network.js').Network} Network
 * @typedef {import('./oasa-schedules.js').Schedules} Schedules
 * @typedef {import('./oasa-schedules.js').DayType} DayType
 * @typedef {import('./bus-timetable.js').Week} Week
 * @typedef {[number, number][]} Trips [start, ride] by start
 * @typedef {Record<DayKind, Trips>} Days
 */

// A day type's kind, by its name; null: none of the three
/** @param {Pick<DayType, 'el' | 'en'>} day @returns {DayKind | null} */
export const kindOf = ({ el, en }) => KIND_NAMES.find(([, name]) => name.test(`${el} ${en}`))?.[0] ?? null;

/** @param {[number, number][]} trips @returns {Trips} */
const sorted = trips => trips.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
/** @returns {Days} */
const noDays = () => ({ weekday: [], saturday: [], sunday: [] });
/** @param {Days} days */
const anyTrips = days => DAY_KINDS.some(kind => days[kind].length);

/**
 * A line code's directions from OASA's schedules: for each of `types` ('1'
 * there, '2' back), its trips by kind of day. `unread`: the names of day
 * types that are none of the kinds, or a kind's second.
 * @param {import('./oasa-schedules.js').CodeSchedules} code @param {string[]} types @param {Set<string>} unread
 * @returns {Days[]}
 */
function fromOasa({ days, trips }, types, unread) {
    /** @type {Partial<Record<DayKind, DayType>>} */
    const chosen = {};
    /** @param {DayType} day */
    const count = day => (trips[day.code] ?? [[], []]).reduce((n, way) => n + way.length, 0);
    for (const day of days) {
        const kind = kindOf(day);
        if (!kind) { unread.add(day.el || day.en || day.code); continue; }
        const other = chosen[kind];
        if (other && count(other) >= count(day)) { unread.add(day.el || day.code); continue; }
        if (other) unread.add(other.el || other.code);
        chosen[kind] = day;
    }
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
    /** @type {Set<string>} */
    const unread = new Set();
    const count = { oasa: 0, feed: 0, none: /** @type {string[]} */ ([]) };

    /** @type {import('../../types/data.js').BusSchedules['lines']} */
    const lines = [];
    for (const { line, own, directions } of lineDirections(network)) {
        const types = directions.map(d => d.type);
        const code = schedules?.codes[own.code];
        const oasa = code ? fromOasa(code, types, unread) : [];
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
            ...unread.size ? [`OASA's day types not read: ${[...unread].sort().join(', ')}`] : [],
        ],
    };
}
