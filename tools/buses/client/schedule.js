// A bus line's times by its schedule (decision 86), for its page (line.js).
// No DOM access, so it can be unit-tested in Node.

// A day's buses run from 04:30 to 04:30 (server/pages/bus-lines.js, DAY_STARTS)
export const DAY_STARTS = 4 * 60 + 30;
// "Now every …": the gaps between buses leaving within this many minutes of now
const NOW_MINUTES = 30;

// A time of day in minutes after the day's midnight, the night's after 24:00
// (before 04:30 it's the day before's)
/** @param {number} seconds since midnight */
export function dayMinutes(seconds) {
    const minutes = Math.floor(seconds / 60);
    return minutes < DAY_STARTS ? minutes + 24 * 60 : minutes;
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
