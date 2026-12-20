import { athensNow } from '../../tools/subway/client/network.js';

// Where each bus on a route is, from OASA's getBusLocation, for the Trip
// page to know the bus the rider moves with (decision 91). Shared by every
// rider, as the stops' arrivals are (arrivals.js):
//   - each route is asked for at most once per BUS_POSITIONS_TTL_MS
//   - simultaneous requests for the same route share one upstream call
//   - when OASA can't be reached, the last answer is served, marked stale,
//     for up to STALE_MAX_MS
// Asked as refreshes are, in the client's 'normal' lane (client.js counts
// them as their own kind, 'bus-positions'), and each answer is counted by
// where it came from (`usage.answerFor('busPositions', …)`).
//
// OASA answers, per bus: {"VEH_NO":"32142","CS_DATE":"2026-12-06 13:35:41.000",
// "CS_LAT":"37.993135","CS_LNG":"23.716997","ROUTE_CODE":"1810","VEH_HEADING":145}.
// VEH_NO is the arrivals' veh_code with leading zeros ("07044" there is 7044),
// so it goes on as the arrivals' does; CS_DATE is when the bus was there, on
// Athens's clock.

// A bus sends a new position about every 34 s (measured 7 Dec 2026)
export const BUS_POSITIONS_TTL_MS = 25_000;
// Older than this, a position no longer says where a bus is
const STALE_MAX_MS = 2 * 60_000;

/**
 * A bus on a route as /api/bus-positions sends it: OASA's code for the
 * vehicle (as the arrivals give it), where it was, its heading in degrees
 * (null when OASA gives none) and when it was there (ms since 1970)
 * @typedef {{ vehicle: string, lat: number, lng: number, heading: number | null, at: number }} BusPosition
 * @typedef {{ buses: BusPosition[], updated: number | null, stale: boolean, unavailable?: true }} RouteAnswer
 * @typedef {{ VEH_NO?: string | number, CS_DATE?: string, CS_LAT?: string | number, CS_LNG?: string | number, VEH_HEADING?: string | number | null }} OasaBus
 */

/**
 * OASA's time of a position, "2026-12-07 08:00:21.000" on Athens's clock,
 * as ms since 1970; null when it isn't one. Athens is 2 hours ahead of UTC
 * in winter, 3 in summer: the one that reads back as written
 * @param {unknown} text @returns {number | null}
 */
export function athensWallMs(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(text ?? ''));
    if (!m) return null;
    const [, y, mo, d, h, mi, s] = m.map(Number);
    const asUtc = Date.UTC(y, mo - 1, d, h, mi, s);
    if (Number.isNaN(asUtc)) return null;
    const seconds = h * 3600 + mi * 60 + s;
    for (const hours of [2, 3]) {
        const at = asUtc - hours * 3_600_000;
        const athens = athensNow(new Date(at));
        if (athens.date === String(text).slice(0, 10) && athens.seconds === seconds) return at;
    }
    // An hour skipped as the clocks go forward: read as winter time
    return asUtc - 2 * 3_600_000;
}

// OASA's vehicle code as the arrivals have it: a number, so without leading zeros
/** @param {string | number | undefined} value */
const vehicleCode = value => {
    const text = String(value ?? '').trim();
    return /^\d+$/.test(text) ? String(Number(text)) : text;
};

/**
 * OASA's answer as the buses it gives a usable position for
 * @param {unknown} raw @returns {BusPosition[]}
 */
export function busPositions(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((/** @type {OasaBus} */ bus) => {
        const vehicle = vehicleCode(bus?.VEH_NO);
        const lat = Number(bus?.CS_LAT);
        const lng = Number(bus?.CS_LNG);
        const at = athensWallMs(bus?.CS_DATE);
        const heading = bus?.VEH_HEADING === null || bus?.VEH_HEADING === undefined || bus?.VEH_HEADING === '' ? null : Number(bus.VEH_HEADING);
        if (!vehicle || !Number.isFinite(lat) || !Number.isFinite(lng) || !lat || !lng || at === null) return [];
        return [{ vehicle, lat, lng, heading: heading !== null && Number.isFinite(heading) ? heading : null, at }];
    });
}

/**
 * @param {{ client: Pick<import('./client.js').OasaClient, 'request'>, now?: () => number,
 *   usage?: Pick<import('./usage.js').Usage, 'answerFor'> }} options
 */
export function createBusPositions({ client, now = Date.now, usage = { answerFor() {} } }) {
    /** @type {Map<string, { at: number, buses: BusPosition[] }>} */
    const cache = new Map();
    /** @type {Map<string, Promise<RouteAnswer>>} */
    const inflight = new Map();

    /** @param {string} route @returns {Promise<RouteAnswer>} */
    function routePositions(route) {
        const hit = cache.get(route);
        if (hit && now() - hit.at < BUS_POSITIONS_TTL_MS) {
            usage.answerFor('busPositions', 'cache');
            return Promise.resolve({ buses: hit.buses, updated: hit.at, stale: false });
        }
        // Already being asked for: this answer shares that request
        const asking = inflight.get(route);
        if (asking) {
            usage.answerFor('busPositions', 'cache');
            return asking;
        }
        const pending = (/** @returns {Promise<RouteAnswer>} */ async () => {
            // Kept from when OASA was asked, so a slow reply isn't kept longer
            const asked = now();
            try {
                const buses = busPositions(await client.request('getBusLocation', route));
                cache.set(route, { at: asked, buses });
                usage.answerFor('busPositions', 'oasa');
                return { buses, updated: asked, stale: false };
            } catch {
                if (hit && now() - hit.at < STALE_MAX_MS) {
                    usage.answerFor('busPositions', 'old');
                    return { buses: hit.buses, updated: hit.at, stale: true };
                }
                usage.answerFor('busPositions', 'none');
                return { buses: [], updated: null, stale: false, unavailable: true };
            } finally {
                inflight.delete(route);
            }
        })();
        inflight.set(route, pending);
        return pending;
    }

    // Whether asking for this route now costs no new request to OASA
    /** @param {string} route */
    const isCached = route => inflight.has(route) || now() - (cache.get(route)?.at ?? -Infinity) < BUS_POSITIONS_TTL_MS;

    return { routePositions, isCached };
}
