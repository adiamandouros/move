// What kind of answer a trip has, from every departure in a window: one
// instant can't tell a clear answer from a lucky connection. The answer is
// one clear way, a decision on the way, or "it depends". A decision gives the
// directions that stay on the first ride, and offers the quicker way only if it
// comes up, for the rider to take or not. Apart from that, a
// way's last stretch by bus is a bundle: any of the lines from that change
// to the door, as the first to come is what counts.

import { AFTER_WALK_SECONDS, CHANGE_SECONDS } from './city.js';
import { findWays, fold, secondsTo, wayKey } from './ways.js';
import { cost } from './weights.js';

// The window, from the time you leave, and how often it's tried: every 2
// minutes since the phone test (6 Nov: every minute took twice as long, and
// on 39 trips 2 minutes changed 2 answers and no top 5)
export const WINDOW_SECONDS = 1800;
const STEP_SECONDS = 120;
// A way this close to the fastest is as good as it, to a rider, and isn't
// worth changing to on the way
export const TIE_SECONDS = 180;
// The share of departures that makes a way clear. A decision is worth it
// when each choice beats the other by a tie or more this often (agreed 3 Nov)
const CLEAR_SHARE = 0.8;
const DECISION_SHARE = 0.15;
// The range shown leaves out the quickest and the slowest tenth
const RANGE_TAIL = 0.1;
// How much later than OASA says a bus comes, by how far ahead it said it
// (rush-hour test, 2 Nov: the median at each distance)
const LATENESS = [[15 * 60, 60], [20 * 60, 90], [30 * 60, 150], [45 * 60, 210], [Infinity, 420]];
const ON_THE_ROAD = new Set(['bus', 'trolley']);

/** @typedef {ReturnType<typeof import('./city.js').createPlanner>} Planner */
/** @typedef {import('./ways.js').Way & { cost: number }} Way what it costs a rider by the weights (weights.js), seconds */
/**
 * One row of an answer: a way, its last stretch by bus as a bundle of lines.
 * onward: the lines of its second ride. best: its earliest arrival for each
 * departure, null where its rides can't be made then. range: minutes, quickest to slowest
 * but a tenth at each end. every: seconds between buses of the bundle, null
 * when fewer than two come. first, close: the share of departures it's the
 * fastest on (a tie too), and within a tie of it. cost: the median over the
 * departures of what it costs by the weights, Infinity where it can't be ridden, which only puts rows in order (agreed 3 Nov): real
 * times decide what kind of answer it is. stops: where its last bus is
 * caught, nearest first, each with the walk to it (seconds, from the change
 * or from the start) and its lines: a bundle's buses can leave from several.
 * @typedef {{ key: string, way: Way, lines: string[], onward: string[], bundle: boolean, best: (Way | null)[], range: [number, number], every: number | null, first: number, close: number, cost: number,
 *   stops: { stop: number, walk: number, lines: string[] }[] }} Row
 */
/**
 * stop: where the onward bus is caught. ready: the earliest the rider is
 * there. latest: the latest it can leave and still beat staying on. reaches:
 * when the first ride gets to the change, by the timetable.
 * @typedef {{ stayOn: Row, getOff: Row, stop: number, lines: string[], ready: number, latest: number, reaches: number }} Decision
 */
/**
 * last: near the end of service, the way that is the last chance to get there
 * sooner (lastChance), and the last departure that catches it (`by`)
 * @typedef {{ kind: 'clear' | 'decision' | 'depends' | 'none', rows: Row[], departures: number[], clear?: Row, decision?: Decision,
 *   last?: { row: Row, by: number } }} Answer
 */

/** @param {import('./ways.js').Way} way */
const lastIsBus = way => ON_THE_ROAD.has(way.legs[way.legs.length - 1].mode);

// Ways that are the same up to their last bus, from the same change, are one
// row (a way the search found, weighed or not)
/** @param {Planner} planner @param {import('./ways.js').Way} way */
export function rowKey(planner, way) {
    if (!lastIsBus(way)) return wayKey(planner, way);
    const before = way.legs.slice(0, -1);
    if (!before.length) return 'a bus from the start';
    return `${wayKey(planner, { ...way, legs: before })} at ${planner.stops[before[before.length - 1].alight].name}, a bus`;
}

// The value a share `q` of the way up a sorted list
/** @param {number[]} sorted @param {number} q */
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

/**
 * walkMost: seconds on foot a way must walk less than to be offered: the
 * walk from the door to the door, as a way that walks as long as that is
 * never one (decision 93)
 * @typedef {{ window?: number, step?: number, walkLimit?: number, badDay?: Planner, walkMost?: number }} Options
 */

/**
 * The rows of every departure from `now` to the end of the window, the best
 * by the weights first, and what kind of answer their real times make. badDay: the same
 * stops with buses' slowest tenth, where measured, to rank by (weights.js)
 * @param {Planner} planner @param {number[]} access @param {number[]} egress @param {number} now @param {Options} [options]
 * @returns {Answer}
 */
export function answer(planner, access, egress, now, options) {
    const steps = answering(planner, access, egress, now, options);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
}

/**
 * The same answer a departure at a time: it pauses after each, so the Trip
 * page can stop it for another trip (tools/trip/client/searcher.js)
 * @param {Planner} planner @param {number[]} access @param {number[]} egress @param {number} now @param {Options} [options]
 * @returns {Generator<void, Answer>}
 */
export function* answering(planner, access, egress, now, { window = WINDOW_SECONDS, step = STEP_SECONDS, walkLimit, badDay = planner, walkMost = Infinity } = {}) {
    /** @type {number[]} */
    const departures = [];
    for (let at = now; at <= now + window; at += step) departures.push(at);
    /**
     * @type {Map<string, { key: string, best: (Way | null)[], lines: Set<string>, onward: Set<string>, buses: Set<string>,
     *   stops: Map<number, { stop: number, walk: number, lines: Set<string> }> }>}
     */
    const byKey = new Map();
    for (const [d, at] of departures.entries()) {
        for (const found of fold(findWays(planner, access, egress, at, { walkLimit }))) {
            if (found.walk >= walkMost) continue;
            const way = { ...found, cost: cost(badDay, found, at, access, egress) };
            const key = rowKey(planner, way);
            let row = byKey.get(key);
            if (!row) byKey.set(key, row = { key, best: departures.map(() => null), lines: new Set(), onward: new Set(), buses: new Set(), stops: new Map() });
            const last = way.legs[way.legs.length - 1];
            if (way.legs.length > 1) row.onward.add(way.legs[1].line);
            if (lastIsBus(way)) {
                row.lines.add(last.line);
                row.buses.add(`${last.line} ${last.boards}`);
                const walk = way.legs.length > 1 ? last.walkBefore : secondsTo(access, last.board);
                let stop = row.stops.get(last.board);
                if (!stop) row.stops.set(last.board, stop = { stop: last.board, walk, lines: new Set() });
                stop.lines.add(last.line);
            }
            if (!row.best[d] || way.at < row.best[d].at) row.best[d] = way;
        }
        yield;
    }
    // The search leaves a way out for a departure when it finds others no
    // worse (measured 15 Dec 2026: most answers showed one found for only
    // some): each row is timed on every departure all the same, by riding the
    // rides it was found as, the soonest there of them, and left out only
    // where they can't be ridden (decision 98)
    for (const row of byKey.values()) {
        const foundAs = [...new Map(row.best.flatMap(way => way ? [[way.legs.map(({ line, board, alight }) => `${line} ${board} ${alight}`).join('|'), way]] : [])).values()];
        for (const [d, at] of departures.entries()) {
            if (row.best[d]) continue;
            /** @type {import('./ways.js').Way | null} */
            let soonest = null;
            for (const way of foundAs) {
                const legs = planner.ride(way.legs, at + secondsTo(access, way.legs[0].board));
                if (!legs) continue;
                const last = legs[legs.length - 1];
                const there = last.arrives + secondsTo(egress, last.alight);
                if (!soonest || there < soonest.at) soonest = { ...way, legs, at: there };
            }
            if (soonest) row.best[d] = { ...soonest, cost: cost(badDay, soonest, at, access, egress) };
        }
    }
    const fastest = departures.map((_, d) => Math.min(...[...byKey.values()].map(({ best }) => best[d]?.at ?? Infinity)));

    /** @type {Row[]} */
    const rows = [...byKey.values()].map(({ key, best, lines, onward, buses, stops }) => {
        const found = best.map((way, d) => way && way.at - departures[d]).filter(seconds => seconds !== null).sort((a, b) => a - b);
        // A departure it can't be ridden from costs all there is: one that's rarely there sinks
        const costs = best.map(way => way?.cost ?? Infinity).sort((a, b) => a - b);
        const leaving = [...buses].map(bus => Number(bus.split(' ')[1])).sort((a, b) => a - b);
        return {
            key, best, lines: [...lines].sort(), onward: [...onward].sort(), bundle: lines.size > 1,
            // A row is made for a way found
            way: /** @type {Way} */ (best.find(Boolean)),
            range: /** @type {[number, number]} */ ([quantile(found, RANGE_TAIL), quantile(found, 1 - RANGE_TAIL)].map(s => Math.round(s / 60))),
            every: leaving.length > 1 ? Math.round((leaving[leaving.length - 1] - leaving[0]) / (leaving.length - 1)) : null,
            first: best.filter((way, d) => way?.at === fastest[d]).length / departures.length,
            close: best.filter((way, d) => way && way.at <= fastest[d] + TIE_SECONDS).length / departures.length,
            cost: quantile(costs, 0.5),
            stops: [...stops.values()].map(({ stop, walk, lines: at }) => ({ stop, walk, lines: [...at].sort() })).sort((a, b) => a.walk - b.walk),
        };
    }).sort((a, b) => a.cost - b.cost || b.close - a.close);
    if (!rows.length) return { kind: 'none', rows, departures };

    const decision = decisionIn(rows, departures);
    const most = rows.reduce((best, row) => row.close > best.close ? row : best);
    const clear = !decision && most.close >= CLEAR_SHARE ? most : null;
    const last = lastChance(planner, access, rows, departures, clear ?? decision?.stayOn ?? rows[0]);
    const near = last ? { last } : {};
    if (decision) return { kind: 'decision', rows, departures, decision, ...near };
    if (clear) return { kind: 'clear', rows, departures, clear, ...near };
    return { kind: 'depends', rows, departures, ...near };
}

/**
 * Near the end of service (decision 96): a way caught leaving now (the
 * window's first departure) whose own lines can't be ridden for a later
 * departure of the window, as they've stopped for the night, and that gets
 * there more than a tie sooner than `first` leaving now, or `first` can't
 * be caught now. Of those, the soonest there, then the least by the
 * weights, with the last departure that catches it (`by`); null when none
 * is. Only "not found" isn't enough: the search leaves out ways it finds no
 * better than others, by day too (measured 15 Dec 2026: a third of the day's
 * answers)
 * @param {Planner} planner @param {number[]} access @param {Row[]} rows @param {number[]} departures @param {Row} first
 * @returns {{ row: Row, by: number } | null}
 */
export function lastChance(planner, access, rows, departures, first) {
    const now = first.best[0];
    /** @param {Row} row */
    const lastFound = row => row.best.findLastIndex(Boolean);
    // Departure `d` can still ride the lines of a way found of it
    /** @param {Row} row @param {number} d */
    const rides = (row, d) => row.best.some(way => way && planner.ride(way.legs, departures[d] + secondsTo(access, way.legs[0].board)));
    /** @param {Row} row */
    const ended = row => departures.some((_, d) => d > lastFound(row) && !rides(row, d));
    const [best] = rows
        .filter(row => row !== first && row.best[0] && lastFound(row) < departures.length - 1
            && (!now || now.at - /** @type {Way} */ (row.best[0]).at > TIE_SECONDS) && ended(row))
        .sort((a, b) => /** @type {Way} */ (a.best[0]).at - /** @type {Way} */ (b.best[0]).at || /** @type {Way} */ (a.best[0]).cost - /** @type {Way} */ (b.best[0]).cost);
    return best ? { row: best, by: departures[lastFound(best)] } : null;
}

// Two rows on the same first ride, a train or a bus, one leaving it sooner for
// a bus and one staying on, each beating the other by more than a tie often enough: the
// directions stay on, and the rider is offered the bus when OASA has it coming
// in time (quickerWay). Only when staying on is the first way by the weights:
// a decision never puts a worse way first (decision 98).
// One that's never much worse needs no decision, and a train onward is in the
// timetable, so the search decides that before anyone leaves
/** @param {Row[]} rows @param {number[]} departures @returns {Decision | null} */
function decisionIn(rows, departures) {
    const often = rows.filter(row => row.close >= DECISION_SHARE);
    /** @param {Row} a @param {Row} b */
    const share = (a, b) => departures.filter((_, d) => a.best[d] && (!b.best[d] || b.best[d].at - a.best[d].at >= TIE_SECONDS)).length / departures.length;
    for (const [i, a] of often.entries()) {
        for (const b of often.slice(i + 1)) {
            // (byBus after sameFirstRide: both found)
            const d = departures.findIndex((_, j) => sameFirstRide(a.best[j], b.best[j]) && byBus(/** @type {Way} */ (a.best[j]), /** @type {Way} */ (b.best[j])));
            const [wa, wb] = [a.best[d], b.best[d]];
            if (d < 0 || !wa || !wb || share(a, b) < DECISION_SHARE || share(b, a) < DECISION_SHARE) continue;
            const aFirst = wa.legs[0].arrives < wb.legs[0].arrives;
            const [getOff, stayOn] = aFirst ? [a, b] : [b, a];
            // The directions are the first way by the weights, and only it stays on (decision 98)
            if (stayOn !== rows[0]) continue;
            const [off, kept] = aFirst ? [wa, wb] : [wb, wa];
            const [, onward] = off.legs;
            // From the onward bus leaving to the door takes the same whenever it leaves
            const latest = kept.at - (off.at - onward.boards);
            const ready = off.legs[0].arrives + (onward.walkBefore ? onward.walkBefore + AFTER_WALK_SECONDS : CHANGE_SECONDS);
            return { stayOn, getOff, stop: onward.board, lines: getOff.onward, ready, latest, reaches: off.legs[0].arrives };
        }
    }
    return null;
}

// Both ways start on the same train or bus, and one leaves it sooner
/** @param {Way | null} a @param {Way | null} b */
const sameFirstRide = (a, b) => Boolean(a && b && a.legs.length > 1 && b.legs.length > 1
    && a.legs[0].line === b.legs[0].line && a.legs[0].board === b.legs[0].board && a.legs[0].boards === b.legs[0].boards
    && a.legs[0].alight !== b.legs[0].alight);

// The one that leaves the first ride sooner does it for a bus
/** @param {Way} a @param {Way} b */
const byBus = (a, b) => ON_THE_ROAD.has((a.legs[0].arrives < b.legs[0].arrives ? a : b).legs[1].mode);

// How much later a bus predicted `ahead` seconds out comes, as a rule
/** @param {number} ahead */
export const lateness = ahead => /** @type {number[]} */ (LATENESS.find(([upTo]) => ahead <= upTo))[1];

/**
 * Whether to offer the rider a quicker way: the directions stay on the first
 * ride, and say nothing of the decision. Only a bus that comes in time, late as
 * buses are that far out, and saves a tie or more is offered, for the rider to
 * take or not; no prediction doesn't mean no bus, but it isn't one to wait for.
 * From what OASA predicts at the decision's stop, asked at `asked`. When the
 * first ride is a bus, `here` is when OASA has the rider's own bus due at the
 * change: as late as it is, getting there and staying on are both later.
 * Staying on may be later still, if it misses a train, so this can only offer
 * too little, never too much. sooner: seconds it saves on staying on.
 * @param {Pick<Decision, 'lines' | 'ready' | 'latest'> & { reaches?: number }} decision
 * @param {{ line: string, at: number }[]} predictions when each bus is due at the stop, seconds from midnight
 * @param {number} asked
 * @param {{ here?: number }} [live]
 * @returns {{ offer: true, why: 'quicker', line: string, at: number, sooner: number } | { offer: false, why: 'not-quicker', line: string, at: number, sooner: number }
 *   | { offer: false, why: 'missed' | 'none' }}
 */
export function quickerWay({ lines, ready, latest, reaches }, predictions, asked, { here } = {}) {
    const late = here === undefined || reaches === undefined ? 0 : Math.max(0, here + lateness(here - asked) - reaches);
    const ours = predictions.filter(({ line }) => lines.includes(line)).sort((a, b) => a.at - b.at);
    if (!ours.length) return { offer: false, why: 'none' };
    const caught = ours.filter(({ at }) => at >= ready + late);
    if (!caught.length) return { offer: false, why: 'missed' };
    const [bus] = caught;
    // Staying on gets there `latest` plus the ride; so does this bus, leaving when it's due
    const sooner = latest + late - (bus.at + lateness(bus.at - asked));
    return sooner >= TIE_SECONDS ? { offer: true, why: 'quicker', ...bus, sooner } : { offer: false, why: 'not-quicker', ...bus, sooner };
}
