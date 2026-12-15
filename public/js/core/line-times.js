import { format, html } from './html.js';

// A bus line's times at its stops (decision 86): its page's stop list and
// timetable, worked out from bus-schedules.json's ways (build-schedules.js)
// the same way by the server, which draws the page, and the page's script
// (tools/buses/client/line.js), which draws it again for the stop and day
// picked. No DOM, so it's tested in Node.
//
// A direction's trips each take a way: a route with its stops and the
// share of the ride to each. Its stops are its own route's (the first way's),
// with those only some of its trips call at put in where they come: the
// 040's night route's ΖΑΠΠΕΙΟ before ΣΥΝΤΑΓΜΑ, a short working's first stop
// off the route. A trip at a stop: its start plus its ride's share there, an
// estimate (~) after its first stop.

/** @typedef {import('../../../types/data.js').BusWay} Way */
/**
 * A direction: its ways, and its trips [start, ride, way] on each of its
 * line's days (bus-schedules.json's, decision 99)
 * @typedef {{ ways: Way[], trips: [number, number, number][][] }} Direction
 */
/**
 * A stop of a direction: its code, the ways calling at it ([way, where in
 * its stops]), and whether it's off the direction's own route (`side`)
 * @typedef {{ code: string, calls: [number, number][], side: boolean }} LineStop
 */
/**
 * A bus at a stop: when (minutes after the day's midnight, past 1440 in the
 * night), its way, whether that's worked out rather than when it leaves, and
 * when it leaves its way's first stop (so whether it's on its way yet)
 * @typedef {{ at: number, way: number, est: boolean, leaves: number }} StopTime
 */

// A day's buses run from 04:30 to 04:30, the night's the day's last
export const DAY_STARTS = 4 * 60 + 30;
const DAY = 24 * 60;
// Marks for the trips of a way other than the direction's own, in order
const MARKS = ['*', '†', '‡', '§', '¶'];

/**
 * A direction's stops in order: its own route's, and every other way's
 * stops it doesn't call at, put in after the last stop before them both
 * share (or before the first, for those at a way's start)
 * @param {Pick<Direction, 'ways'>} direction @returns {LineStop[]}
 */
export function lineStops({ ways }) {
    /** @type {LineStop[]} */
    const stops = ways[0].stops.map((code, i) => ({ code, calls: [[0, i]], side: false }));
    ways.forEach((way, w) => {
        if (!w) return;
        // Where the last stop both share is in the list; the way's stops
        // before the first one shared wait to go before it
        let last = -1;
        /** @type {[string, number][]} */
        let waiting = [];
        /** @param {number} at */
        const putIn = at => {
            stops.splice(at, 0, ...waiting.map(([code, i]) => /** @type {LineStop} */ ({ code, calls: [[w, i]], side: true })));
            const moved = waiting.length;
            waiting = [];
            return moved;
        };
        way.stops.forEach((code, i) => {
            const at = stops.findIndex((stop, k) => k > last && stop.code === code);
            if (at < 0) {
                if (last < 0) waiting.push([code, i]);
                else stops.splice(++last, 0, { code, calls: [[w, i]], side: true });
                return;
            }
            last = at + putIn(at);
            stops[last].calls.push([w, i]);
        });
        putIn(stops.length);
    });
    return stops;
}

// A trip's time at the stop it reaches `share` thousandths into its ride, in
// the day's order: a time before 04:30 is the night's, at the day's end
/** @param {number} start @param {number} ride @param {number} share */
const timeOf = (start, ride, share) => {
    const at = start + Math.round(ride * share / 1000);
    return at < DAY_STARTS ? at + DAY : at;
};

/**
 * The buses at a stop on one of its line's days (its place in the line's
 * days), in the order they come
 * @param {Direction} direction @param {number} day @param {LineStop} stop
 * @returns {StopTime[]}
 */
export function timesAt(direction, day, stop) {
    const calls = new Map(stop.calls);
    return (direction.trips[day] ?? []).flatMap(([start, ride, way]) => {
        const i = calls.get(way);
        return i === undefined ? [] : [{ at: timeOf(start, ride, direction.ways[way].share[i]), way, est: i > 0, leaves: timeOf(start, ride, 0) }];
    }).sort((a, b) => a.at - b.at || a.way - b.way);
}

/**
 * About how many minutes into the direction each stop is, for its list
 * ("~12'"): its own route's share of the middle ride; a stop off it, the
 * stop before it on the list and its way's minutes on from there (or the
 * stop after it, less them). Rides: each way's middle ride, in minutes.
 * @param {Pick<Direction, 'ways'>} direction @param {LineStop[]} stops @param {number[]} rides
 * @returns {number[]}
 */
export function minutesIn({ ways }, stops, rides) {
    /** @param {number} way @param {number} i */
    const into = (way, i) => rides[way] * ways[way].share[i] / 1000;
    /** @type {(number | null)[]} */
    const minutes = stops.map(stop => {
        const own = stop.calls.find(([way]) => way === 0);
        return own ? Math.round(into(0, own[1])) : null;
    });
    stops.forEach((stop, k) => {
        if (minutes[k] !== null) return;
        const [way, i] = stop.calls[0];
        // The nearest stop on the list before it, then after it, that its way calls at too, with minutes
        const near = (/** @type {number} */ step) => {
            for (let j = k + step; j >= 0 && j < stops.length; j += step) {
                const call = stops[j].calls.find(([w]) => w === way);
                if (call && minutes[j] !== null) return { j, i: call[1] };
            }
            return null;
        };
        const before = near(-1);
        const after = before ? null : near(1);
        minutes[k] = before ? Math.round(/** @type {number} */ (minutes[before.j]) + into(way, i) - into(way, before.i))
            : after ? Math.max(0, Math.round(/** @type {number} */ (minutes[after.j]) - into(way, after.i) + into(way, i)))
            : Math.round(into(way, i));
    });
    return /** @type {number[]} */ (minutes);
}

// The middle ride of each way's trips, in minutes (over all its days)
/** @param {Direction} direction @returns {number[]} */
export function middleRides(direction) {
    return direction.ways.map((_, w) => {
        const rides = direction.trips.flat().filter(([, , way]) => way === w).map(([, ride]) => ride).sort((a, b) => a - b);
        return rides.length ? rides[Math.floor(rides.length / 2)] : 0;
    });
}

/**
 * What marks a way's trips at a stop, where buses of more than one way call:
 * every way but the direction's own route gets the next of MARKS, in order.
 * Where only one way's buses call, nothing needs telling apart.
 * @param {StopTime[]} times @returns {Map<number, string>}
 */
export function marksOf(times) {
    const ways = [...new Set(times.map(t => t.way))].sort((a, b) => a - b);
    /** @type {Map<number, string>} */
    const marks = new Map();
    if (ways.length < 2) return marks;
    for (const way of ways) if (way) marks.set(way, MARKS[marks.size] ?? MARKS[MARKS.length - 1]);
    return marks;
}

// "05:07", "00:40" for a time past midnight
/** @param {number} minutes */
export const clockOf = minutes => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * How a way differs from the direction's own route, as words: the hours its
 * name says, where it starts and ends when it's not the route's ends, the
 * stops it calls at that the route doesn't, and OASA's note on its trips.
 * names: a stop's name by its code
 * @param {Pick<Direction, 'ways'>} direction @param {number} w @param {(code: string) => string} names
 * @param {(key: string) => string} s
 * @returns {string}
 */
export function wayWords({ ways }, w, names, s) {
    const way = ways[w];
    const own = ways[0];
    const onRoute = new Set(own.stops);
    const extra = way.stops.filter(code => !onRoute.has(code));
    const shown = extra.slice(0, 3).map(names);
    /** @type {string[]} */
    const parts = [];
    if (way.hours) parts.push(way.hours.map(([from, to]) => `${clockOf(from)}-${clockOf(to)}`).join(', '));
    if (way.route !== own.route) {
        const [first, last] = [way.stops[0], way.stops[way.stops.length - 1]];
        if (first !== own.stops[0]) parts.push(format(s('line.way-from'), { stop: names(first) }));
        if (last !== own.stops[own.stops.length - 1]) parts.push(format(s('line.way-to'), { stop: names(last) }));
        const via = extra.filter(code => code !== first && code !== last);
        if (via.length) parts.push(format(s('line.way-via'), { stops: via.slice(0, 3).map(names).join(', ') + (via.length > 3 ? ` ${format(s('line.way-more'), { n: via.length - 3 })}` : '') }));
    }
    if (way.note) parts.push(way.note);
    const said = parts.join(', ');
    return said ? said.charAt(0).toLocaleUpperCase() + said.slice(1) : shown.join(', ');
}

/**
 * A stop's timetable, an hour a row: each bus's minutes, "~" before those
 * worked out, its way's mark after; with `now` (today, in the day's
 * minutes), the buses gone greyed and the next one marked, and its hour's
 * row the one now
 * @param {StopTime[]} times @param {Map<number, string>} marks @param {number | null} now
 * @returns {{ hour: number, now: boolean, buses: (StopTime & { mark: string, gone: boolean, next: boolean })[] }[]}
 */
export function hourRows(times, marks, now) {
    const next = now === null ? -1 : times.findIndex(t => t.at >= now);
    /** @type {ReturnType<typeof hourRows>} */
    const rows = [];
    times.forEach((time, i) => {
        const hour = Math.floor(time.at / 60);
        let row = rows[rows.length - 1];
        if (!row || row.hour !== hour) rows.push(row = { hour, now: now !== null && Math.floor(now / 60) === hour, buses: [] });
        row.buses.push({ ...time, mark: marks.get(time.way) ?? '', gone: now !== null && time.at < now, next: i === next });
    });
    return rows;
}

/**
 * The timetable's rows as list items: the hour, then its buses, each said
 * whole for screen readers ("about 05:07, the next"); a mark's words said
 * with it (`said`, by way)
 * @param {ReturnType<typeof hourRows>} rows @param {Map<number, string>} said @param {(key: string) => string} s
 */
export const timetableRows = (rows, said, s) => html`${rows.map(row => html`
            <li class="tt-row${row.now ? ' tt-now' : ''}" data-hour="${row.hour}"><span class="tt-hour" aria-hidden="true">${String(row.hour % 24).padStart(2, '0')}</span><span class="tt-mins">${row.buses.map(bus => html`<span class="tt-min${bus.gone ? ' tt-gone' : ''}${bus.next ? ' tt-next' : ''}"><span aria-hidden="true">${bus.est ? html`<span class="tt-about">~</span>` : ''}${String(bus.at % 60).padStart(2, '0')}${bus.mark ? html`<span class="tt-mark">${bus.mark}</span>` : ''}</span><span class="sr-only">${bus.est ? format(s('shell.about'), { what: clockOf(bus.at) }) : clockOf(bus.at)}${said.get(bus.way) ? `, ${said.get(bus.way)}` : ''}${bus.next ? `, ${s('line.next')}` : ''}${bus.gone ? `, ${s('line.gone')}` : ''}</span></span>`)}</span>${row.now ? html`<span class="tt-now-tag">${s('line.now-tag')}</span>` : ''}</li>`)}`;

// "Now every …": the gaps between buses leaving within this many minutes of now
const NOW_MINUTES = 30;

// A time of day in minutes after the day's midnight, the night's after 24:00
// (before 04:30 it's the day before's)
/** @param {number} seconds since midnight */
export function dayMinutes(seconds) {
    const minutes = Math.floor(seconds / 60);
    return minutes < DAY_STARTS ? minutes + DAY : minutes;
}

// How often buses leave around `now`, from when the day's leave (sorted,
// minutes as dayMinutes): the shortest and longest gaps between two buses
// within half an hour of now; null with none around now
/** @param {number[]} starts @param {number} now @returns {number | [number, number] | null} */
export function everyNow(starts, now) {
    const gaps = starts.slice(1).flatMap((start, i) => start > now - NOW_MINUTES && starts[i] < now + NOW_MINUTES ? [start - starts[i]] : []);
    if (!gaps.length) return null;
    const [low, high] = [Math.min(...gaps), Math.max(...gaps)];
    return low === high ? low : [low, high];
}
