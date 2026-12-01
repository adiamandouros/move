import { clockTime } from '../../public/js/core/metro.js';

// The Info page's suburban railway to the airport (tools/info/page.hbs), from
// trains.json, so it says what railway.gov.gr's timetable says. `spec` is the
// info tool's data.json "airportRailway": { to, from: [station ids] }. For
// each station in `from`, on the first weekday trains.json has (Monday to
// Friday, so a Sunday's thinner timetable never stands for every day):
//   { first, last } its first and last train to `to` ("04:13"), and
//   ride           how many minutes the ride takes, the most usual of that day's
// Before the first build, or with no train from it that day: null, and the
// page leaves out what it would have said.

/** @typedef {{ first: string, last: string, ride: number }} FromStation */

/** @param {string} date YYYY-MM-DD → whether it's Monday to Friday */
const weekday = date => {
    const day = new Date(`${date}T12:00:00Z`).getUTCDay();
    return day >= 1 && day <= 5;
};

/** @param {number[]} values → the one that comes most often (the smallest of a tie) */
const mostUsual = values => {
    /** @type {Map<number, number>} */
    const counts = new Map();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
};

/**
 * @param {import('../../types/data.js').Trains | null} trains
 * @param {{ to: string, from: string[] }} spec
 * @returns {Record<string, FromStation | null>}
 */
export function airportRailway(trains, spec) {
    const date = Object.keys(trains?.dates ?? {}).sort().find(weekday);
    const day = date && trains ? trains.dates[date] : [];
    return Object.fromEntries(spec.from.map(from => {
        /** @type {{ leaves: number, minutes: number }[]} */
        const rides = day.flatMap(({ stops, profiles, trips }) => {
            const [i, j] = [stops.indexOf(from), stops.indexOf(spec.to)];
            if (i < 0 || j <= i) return [];
            return trips.map(([start, p]) => ({ leaves: start + profiles[p][i], minutes: Math.round((profiles[p][j] - profiles[p][i]) / 60) }));
        });
        if (!rides.length) return [from, null];
        const leaves = rides.map(r => r.leaves);
        return [from, {
            first: clockTime(Math.min(...leaves)),
            last: clockTime(Math.max(...leaves)),
            ride: mostUsual(rides.map(r => r.minutes)),
        }];
    }));
}
