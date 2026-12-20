import { athensNow } from '../../tools/subway/client/network.js';
import { dayMinutes, lineStops, timesAt } from '../../public/js/core/line-times.js';
import { railReader } from '../pages/rail-file.js';
import { dayOn, lineSchedule, todayDay } from '../pages/bus-lines.js';

// A stop's buses that aren't on their way yet, by the timetable (decision
// 87): OASA predicts the buses already running, not one still waiting at its
// line's first stop, so a stop half an hour down the line never sees the bus
// leaving the end in five minutes. For each line and direction calling at a
// stop that OASA shows no bus for, the next ones by bus-schedules.json
// (decision 86), on the line's own day today (decision 99), that haven't
// left their way's first stop yet, nor end at this stop, due within
// WITHIN_MINUTES, MOST_EACH of them. A bus that should already be on its way
// and that OASA doesn't show counts as not coming, as on the Trip page
// (decision 72). Nothing is asked of OASA.

export const WITHIN_MINUTES = 60;
export const MOST_EACH = 2;

/** @typedef {import('../../types/data.js').BusSchedules} BusSchedules */
/** @typedef {import('../../types/data.js').BusLines} BusLines */
/** @typedef {import('../../public/js/core/line-times.js').Direction} Direction */
/** @typedef {import('../../public/js/core/line-times.js').LineStop} LineStop */
/**
 * A scheduled bus at a stop, as /api/arrivals sends it beside OASA's: its
 * line, where it goes, its way's OASA route, and in how many minutes
 * @typedef {{ line: string, to: import('../../types/data.js').Names | null, route: string, minutes: number }} Scheduled
 */
/**
 * A direction of a line calling at a stop, with the line's own days
 * @typedef {{ line: string, days: number[][], direction: Direction, stop: LineStop, to: import('../../types/data.js').Names | null, routes: Set<string>, others: Set<string> }} Call
 */

/**
 * Every stop's calls, from bus-schedules.json (read as the line pages read
 * it, lineSchedule: a file in an older shape has none, nothing is offered
 * until the build makes it again)
 * @param {BusSchedules} schedules @param {BusLines | null} lines
 * @returns {Map<string, Call[]>}
 */
export function callsByStop(schedules, lines) {
    /** @type {Map<string, Call[]>} */
    const calls = new Map();
    const names = new Map((lines?.lines ?? []).map(line => [line.line, line]));
    for (const schedule of schedules.lines) {
        const read = lineSchedule(schedule);
        if (!read) continue;
        const { line, days, directions } = read;
        const routes = directions.map(direction => new Set(direction.ways.map(way => way.route)));
        directions.forEach((direction, d) => {
            const others = new Set(routes.flatMap((set, i) => i === d ? [] : [...set]));
            for (const stop of lineStops(direction)) {
                let at = calls.get(stop.code);
                if (!at) calls.set(stop.code, at = []);
                at.push({ line, days, direction, stop, to: names.get(line)?.directions[d]?.to ?? null, routes: routes[d], others });
            }
        });
    }
    return calls;
}

/**
 * The scheduled buses at a stop now that OASA doesn't show: for each line
 * and direction with no bus in `live` (its routes', or the line's on a route
 * that isn't the other direction's), the next not yet on their way, on the
 * line's day that `weekday` is (todayDay's, 0: Sunday)
 * @param {Call[]} calls @param {number} weekday @param {number} now minutes, as dayMinutes
 * @param {{ line?: string | null, route?: string | null }[]} live
 * @returns {Scheduled[]}
 */
export function scheduledAt(calls, weekday, now, live) {
    return calls.flatMap(({ line, days, direction, stop, to, routes, others }) => {
        const shown = live.some(a => (a.route && routes.has(a.route)) || (a.line === line && !(a.route && others.has(a.route))));
        if (shown) return [];
        // (not at its way's last stop: it ends there)
        const calls = new Map(stop.calls);
        return timesAt(direction, dayOn(days, weekday), stop)
            .filter(time => time.leaves >= now && time.at >= now && time.at - now <= WITHIN_MINUTES
                && /** @type {number} */ (calls.get(time.way)) < direction.ways[time.way].stops.length - 1)
            .slice(0, MOST_EACH)
            .map(time => ({ line, to, route: direction.ways[time.way].route, minutes: time.at - now }));
    }).sort((a, b) => a.minutes - b.minutes);
}

/**
 * The scheduled buses at any stop, from the build's files as they are; now:
 * the clock (the browser tests' site sets its own)
 * @param {{ schedulesFile: string, linesFile: string, now?: () => Date }} files
 */
export function createScheduled({ schedulesFile, linesFile, now: clock = () => new Date() }) {
    /** @type {() => { key: string | null, rail: BusSchedules | null }} */
    const schedules = railReader(schedulesFile);
    /** @type {() => { key: string | null, rail: BusLines | null }} */
    const lines = railReader(linesFile);
    let made = /** @type {{ key: string | null, calls: Map<string, Call[]> }} */ ({ key: null, calls: new Map() });
    return {
        /**
         * @param {string} code @param {{ line?: string | null, route?: string | null }[]} live OASA's buses there
         * @param {Date} [now]
         * @returns {Scheduled[]}
         */
        at(code, live, now = clock()) {
            const [s, l] = [schedules(), lines()];
            if (!s.rail) return [];
            const key = `${s.key} ${l.key}`;
            if (key !== made.key) made = { key, calls: callsByStop(s.rail, l.rail) };
            const calls = made.calls.get(code);
            if (!calls) return [];
            return scheduledAt(calls, todayDay(s.rail, now).day, dayMinutes(athensNow(now).seconds), live);
        },
    };
}
