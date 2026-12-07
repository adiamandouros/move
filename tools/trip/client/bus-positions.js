import { distanceMeters } from '/js/core/geo.js';

// The bus the rider moves with (decision 91). As they board a bus of the
// way followed, the page asks where the buses of its lines are (OASA's
// positions, through /api/bus-positions), and compares each bus's
// positions with where the rider was at the same moments: two in a row
// beside them, the bus moving with them, and that's their bus. The numbers
// were agreed with the rider on 7 December 2026, from a rush hour measured
// that morning. No DOM, so it's tested in Node; the controller asks and
// carries out (controller.js), main.js fetches.

// When to start asking, waiting at the stop: a bus of the ride's lines due
// within this, or the phone moving faster than this (m/s, walking is about 1.4)
export const SOON_SECONDS = 120;
export const FASTER_THAN_WALKING = 3;
// How often, for how long at most, and how many routes
export const ASK_EVERY_MS = 30_000;
export const ASKING_MS = 5 * 60_000;
export const MAX_ROUTES = 4;
// The bus moved with: each of two positions in a row within this of where
// the rider was then, the bus and the rider moving this far between them,
// faster than walking, and the bus's heading within this of the rider's way
export const BESIDE_METRES = 50;
export const MOVED_METRES = 50;
export const MOVING = 2;
export const HEADING_DEGREES = 45;
// The rider's fixes kept to compare with: a position is up to 2 minutes old
// when the server can't reach OASA (bus-positions.js)
export const TRAIL_MS = 3 * 60_000;
// Where the rider was at a moment: between the fixes either side of it, when
// they're this close together, or the fix this close to it
const BETWEEN_MS = 30_000;
const NEAR_MS = 5_000;

/** @typedef {import('./follow.js').Fix} Fix */
/** @typedef {import('./follow.js').Point} Point */
/** @typedef {{ vehicle: string, lat: number, lng: number, heading: number | null, at: number }} BusPosition a bus where it was, at `at` (ms), as /api/bus-positions sends it */
/** @typedef {{ buses?: BusPosition[], stale?: boolean, unavailable?: boolean }} RouteAnswer */
/** @typedef {Map<string, { route: string, vehicle: string, positions: BusPosition[] }>} Seen each bus's positions so far, by route and vehicle, oldest first */

/** @param {string[]} routes */
export const busPositionsUrl = routes => `/api/bus-positions?routes=${routes.join(',')}`;

/**
 * The routes to ask for, waiting at a stop whose last answer is `answer`:
 * OASA's routes of the buses of `lines` due there, soonest first, at most
 * MAX_ROUTES, each with its line; and whether one of them is due within
 * SOON_SECONDS of `seconds` (from midnight)
 * @param {import('./buses.js').StopLive | undefined} answer @param {string[]} lines @param {number} seconds
 * @returns {{ routes: { route: string, line: string }[], soon: boolean }}
 */
export function routesDue(answer, lines, seconds) {
    const theirs = (answer?.buses ?? []).filter(bus => bus.line && bus.route && lines.includes(bus.line)).sort((a, b) => a.at - b.at);
    /** @type {{ route: string, line: string }[]} */
    const routes = [];
    for (const { route, line } of theirs) {
        if (line && routes.length < MAX_ROUTES && !routes.some(r => r.route === route)) routes.push({ route, line });
    }
    return { routes, soon: theirs.some(bus => bus.at - seconds <= SOON_SECONDS) };
}

/**
 * The rider's fixes to compare positions with: `trail`'s of the last
 * TRAIL_MS before `fix`, and `fix`
 * @param {Fix[]} trail @param {Fix} fix @returns {Fix[]}
 */
export const trailWith = (trail, fix) => [...trail.filter(f => f.at < fix.at && fix.at - f.at <= TRAIL_MS), fix];

/**
 * Each bus's positions in the answer for some routes (`answer`, by route)
 * added to those seen so far, once each, oldest first
 * @param {Seen} seen @param {Record<string, RouteAnswer>} answer @returns {Seen}
 */
export function seenWith(seen, answer) {
    const next = new Map(seen);
    for (const [route, { buses = [] }] of Object.entries(answer)) {
        for (const bus of buses) {
            const key = `${route} ${bus.vehicle}`;
            const was = next.get(key)?.positions ?? [];
            if (was.some(p => p.at === bus.at)) continue;
            next.set(key, { route, vehicle: bus.vehicle, positions: [...was, bus].sort((a, b) => a.at - b.at) });
        }
    }
    return next;
}

/** @param {Point} a @param {Point} b */
const metres = (a, b) => distanceMeters(a.lat, a.lng, b.lat, b.lng);
// The direction from `a` to `b`, in degrees from north
/** @param {Point} a @param {Point} b */
function bearing(a, b) {
    const x = (b.lng - a.lng) * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180);
    return (Math.atan2(x, b.lat - a.lat) * 180 / Math.PI + 360) % 360;
}
/** @param {number} a @param {number} b */
const apart = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/**
 * Where the rider was at `at` (ms), from their fixes no rougher than
 * BESIDE_METRES: on the line between the fixes either side of it, or the
 * fix at most NEAR_MS from it; null when there's none to tell
 * @param {Fix[]} trail @param {number} at @returns {Point | null}
 */
export function riderAt(trail, at) {
    const usable = trail.filter(f => (f.accuracy ?? 0) <= BESIDE_METRES);
    const before = usable.filter(f => f.at <= at).at(-1) ?? null;
    const after = usable.find(f => f.at >= at) ?? null;
    if (before && after && after.at - before.at <= BETWEEN_MS) {
        const k = after.at === before.at ? 0 : (at - before.at) / (after.at - before.at);
        return { lat: before.lat + k * (after.lat - before.lat), lng: before.lng + k * (after.lng - before.lng) };
    }
    const near = [before, after].filter(f => f !== null && Math.abs(f.at - at) <= NEAR_MS)[0];
    return near ? { lat: near.lat, lng: near.lng } : null;
}

/**
 * The bus the rider moves with: of the buses `seen`, one with two
 * positions in a row each within BESIDE_METRES of where the rider was then
 * (`trail`, their fixes), it and the rider MOVED_METRES or more apart
 * between them, at MOVING or faster, its heading (where OASA gives one)
 * within HEADING_DEGREES of the way the rider went. Of several, the one
 * nearest them. Its route, its vehicle, and where it was first beside
 * them; null when none is
 * @param {Seen} seen @param {Fix[]} trail
 * @returns {{ route: string, vehicle: string, from: Point } | null}
 */
export function busMovedWith(seen, trail) {
    let found = /** @type {{ route: string, vehicle: string, from: Point, by: number } | null} */ (null);
    for (const { route, vehicle, positions } of seen.values()) {
        for (let i = 1; i < positions.length; i++) {
            const [a, b] = [positions[i - 1], positions[i]];
            const [ra, rb] = [riderAt(trail, a.at), riderAt(trail, b.at)];
            if (!ra || !rb || metres(a, ra) > BESIDE_METRES || metres(b, rb) > BESIDE_METRES) continue;
            const seconds = (b.at - a.at) / 1000;
            const [moved, went] = [metres(a, b), metres(ra, rb)];
            if (moved < MOVED_METRES || went < MOVED_METRES || moved / seconds < MOVING || went / seconds < MOVING) continue;
            if (b.heading !== null && apart(b.heading, bearing(ra, rb)) > HEADING_DEGREES) continue;
            const by = metres(a, ra) + metres(b, rb);
            if (!found || by < found.by) found = { route, vehicle, from: { lat: a.lat, lng: a.lng }, by };
        }
    }
    return found && { route: found.route, vehicle: found.vehicle, from: found.from };
}
