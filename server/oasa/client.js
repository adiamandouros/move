import { userAgentFor } from '../config.js';
import { messageOf } from '../errors.js';

// The one place that talks to OASA's telematics API. Everything here exists
// to keep our load on it small and predictable:
//   - at most REQUESTS_PER_SECOND requests, evenly spaced (no bursts)
//   - a request that would have to wait longer than MAX_WAIT_MS is dropped
//   - two lanes: 'high' (someone's first look at a stop) goes ahead of
//     'normal' (refreshes), so newcomers get times quickly at busy times;
//     queueWait() tells the cache how busy it is (arrivals.js); a third,
//     'low' (the collector, collector.js), goes last and is skipped whenever
//     anyone is waiting
//   - after FAILURES_TO_OPEN failures in a row, a route is rested for a while
// Callers fall back to cached data when a request is refused or fails.
//
// Optionally, relays (proxy/) are used when OASA can't be reached directly:
// until November 2026 its live API only accepted Greek IPs, and the server is
// in Germany. Routes are tried in order (direct, then each relay in
// config.relays, server/config.js), and a failed request moves on to the next one.
//
// A route with another route behind it is only used once it's known to work:
// it's tested in the background with one request of our own (at startup, and
// again when a rest ends), and until the test answers, visitors' requests go
// to the routes behind it. So nobody waits on a blocked route (OASA dropped
// connections from abroad without answering, which costs a whole timeout),
// and those routes get FALLBACK_TIMEOUT_MS instead of TIMEOUT_MS. A route
// that fails its test, or FAILURES_TO_OPEN requests in a row, rests for
// FALLBACK_REST_MS: short, so a moment of trouble at OASA doesn't leave the
// routes behind it carrying everything for long (decision 27).
// The last route has nothing behind it: it's always tried, and after
// repeated failures only rests for LAST_REST_MS.
//
// `usage` counts what happens (server/oasa/usage.js): each slot taken, by
// kind; each call over a route, answered or not, and how long it took; the
// wait for a slot; requests dropped or refused while every route rests.

// Imported by scripts/health-check.js, which runs without node_modules: keep
// this file's imports to the app's own dependency-free files (config.test.js)
export const OASA_API = 'https://telematics.oasa.gr/api/';
export const REQUESTS_PER_SECOND = 2;
const MAX_WAIT_MS = 8_000;
const TIMEOUT_MS = 8_000;
// OASA answers in well under a second when it can be reached
const FALLBACK_TIMEOUT_MS = 3_000;
const FAILURES_TO_OPEN = 5;
export const FALLBACK_REST_MS = 10 * 60_000;
const LAST_REST_MS = 60_000;
// A 'low' request is skipped when the queue would make it wait longer: no one
// else is waiting beyond the slot being spaced out
const LOW_MAX_WAIT_MS = 1_000;
// Syntagma, a busy stop: what the background test, the diagnostics and the
// scheduled health check (scripts/health-check.js) ask for
export const TEST_STOP = '10361';

export class OasaUnavailable extends Error {}

/** @typedef {'high' | 'normal' | 'low'} Lane */
/** @typedef {string | Record<string, string>} Params a call's p1, or its parameters by name */
/** @typedef {ReturnType<typeof createOasaClient>} OasaClient */

/** @param {number} ms */
const duration = ms => ms >= 3_600_000 ? `${ms / 3_600_000} h` : ms >= 60_000 ? `${ms / 60_000} min` : `${ms / 1000} s`;

/** @param {number} ms @returns {Promise<void>} */
const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const INTERVAL_MS = 1000 / REQUESTS_PER_SECOND;

// What a relay says went wrong (proxy/worker.js: "Upstream error: …"), for
// the logs and the diagnostics; nothing for a page of HTML or an empty answer
/** @param {Response} res */
async function reason(res) {
    try {
        const said = (await res.text()).replace(/\s+/g, ' ').trim().slice(0, 120);
        return said && !said.startsWith('<') ? `: ${said}` : '';
    } catch {
        return '';
    }
}

// What a request is, for the usage: a stop's route names, a route's bus
// positions (decision 91), or its arrivals (someone's first look, or a refresh)
/** @param {string} act @param {Lane} lane */
const kindOf = (act, lane) => act === 'webRoutesForStop' ? 'route-names' : act === 'getBusLocation' ? 'bus-positions'
    : lane === 'high' ? 'arrivals-new' : lane === 'low' ? 'collector' : 'arrivals-refresh';

// No counting (the default, and scripts that ask OASA for themselves)
/** @type {Pick<import('./usage.js').Usage, 'request' | 'call' | 'waited' | 'dropped' | 'paused'>} */
const NO_USAGE = { request() {}, call() {}, waited() {}, dropped() {}, paused() {} };

// relays: config.relays; userAgent: config.userAgent (server/config.js)
export function createOasaClient({ fetch = globalThis.fetch, now = Date.now, sleep = realSleep, log = console.warn, relays = /** @type {Pick<import('../../types/config.js').Relay, 'name' | 'url' | 'key'>[]} */ ([]), userAgent = userAgentFor(null), usage = NO_USAGE } = {}) {
    let nextSlot = 0;
    // Requests waiting for a slot, per lane: { go(ok), since }
    /** @typedef {{ go: (ok: boolean) => void, since: number }} Waiting */
    const lanes = { high: /** @type {Waiting[]} */ ([]), normal: /** @type {Waiting[]} */ ([]), low: /** @type {Waiting[]} */ ([]) };
    let pumping = false;
    // When OASA was last needed, whether or not it was asked: a quiet night
    // isn't an outage (server/health.js). Route tests don't count
    let lastAsked = /** @type {number | null} */ (null);

    // Per route: consecutive failures, and while resting, the time it may be
    // tried again. `working`: a route with a fallback has passed its test.
    // `probing`: a test (or, for the last route, the one request after a rest)
    // is under way, so other requests skip the route: one try, not a burst.
    // `next`, `restMs` and `timeoutMs` are set once every route is made.
    /**
     * @typedef {{ name: string, url: string, headers: Record<string, string>, failures: number, restUntil: number,
     *   probing: boolean, working: boolean, lastOk: number | null, lastError: { at: number, message: string } | null,
     *   next: Route | null, restMs: number, timeoutMs: number }} Route
     */
    /** @param {string} name @param {string} url @param {Record<string, string>} [headers] */
    const route = (name, url, headers = {}) => /** @type {Route} */ ({
        name, url, headers, failures: 0, restUntil: 0, probing: false, working: false,
        lastOk: null, lastError: null, // for diagnostics
    });
    const routes = [route('direct', OASA_API), ...relays.map(r => route(r.name, r.url, { 'X-Relay-Key': r.key }))];
    routes.forEach((r, i) => {
        r.next = routes[i + 1] ?? null;
        r.restMs = r.next ? FALLBACK_REST_MS : LAST_REST_MS;
        r.timeoutMs = r.next ? FALLBACK_TIMEOUT_MS : TIMEOUT_MS;
    });
    /** @param {Route} r */
    const usable = r => r.next ? r.working : !r.probing && now() >= r.restUntil;

    // How long a refresh asked for now would wait for its slot
    const queueWait = () => Math.max(0, nextSlot - now()) + (lanes.high.length + lanes.normal.length + lanes.low.length) * INTERVAL_MS;

    // Wait for a slot; resolves true when it's our turn, or false if the queue is too long
    /** @param {Lane} [lane] @returns {Promise<boolean>} */
    function waitForSlot(lane = 'normal') {
        const ahead = lanes.high.length + (lane === 'high' ? 0 : lanes.normal.length) + (lane === 'low' ? lanes.low.length : 0);
        if (Math.max(0, nextSlot - now()) + ahead * INTERVAL_MS > MAX_WAIT_MS) return Promise.resolve(false);
        return new Promise(go => {
            lanes[lane].push({ go, since: now() });
            pump();
        });
    }

    // Hand out the slots, one every INTERVAL_MS, the high lane first. A
    // refresh that newcomers kept pushing back past MAX_WAIT_MS is dropped
    // (without using a slot), as it would have been if it had arrived then.
    async function pump() {
        if (pumping) return;
        pumping = true;
        while (lanes.high.length || lanes.normal.length || lanes.low.length) {
            const wait = nextSlot - now();
            if (wait > 0) await sleep(wait);
            const next = lanes.high.shift() ?? lanes.normal.shift() ?? lanes.low.shift();
            if (!next) break; // can't happen: only the loop takes them out
            if (now() - next.since > MAX_WAIT_MS + INTERVAL_MS) {
                next.go(false);
                continue;
            }
            nextSlot = Math.max(now(), nextSlot) + INTERVAL_MS;
            next.go(true);
        }
        pumping = false;
    }

    /** @param {Route} r @param {string} [reason] */
    function rest(r, reason) {
        r.failures = 0;
        r.working = false;
        r.restUntil = now() + r.restMs;
        if (reason) {
            const fallback = r.next ? ` — using the ${r.next.name} meanwhile` : '';
            log(`[oasa] ${FAILURES_TO_OPEN} ${r.name} failures in a row (last: ${reason}); resting it for ${duration(r.restMs)}${fallback}`);
        }
    }

    // One call over one route → the parsed JSON, or throws
    /** @param {Route} r @param {string} act @param {Params} p1 */
    async function call(r, act, p1) {
        const params = typeof p1 === 'string' ? { p1 } : p1;
        const url = `${r.url}?act=${encodeURIComponent(act)}${Object.entries(params).map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('')}`;
        const started = now();
        try {
            const res = await fetch(url, {
                headers: { 'User-Agent': userAgent, Accept: 'application/json', ...r.headers },
                signal: AbortSignal.timeout(r.timeoutMs),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}${await reason(res)}`);
            const body = JSON.parse(await res.text());
            r.lastOk = now();
            usage.call(r.name, true, now() - started);
            return body;
        } catch (err) {
            r.lastError = { at: now(), message: messageOf(err) };
            usage.call(r.name, false, now() - started);
            throw err;
        }
    }

    // Test a route that has a fallback, in the background. Visitors' requests
    // use the routes behind it meanwhile. The test counts against the rate limit.
    /** @param {Route} r */
    async function test(r) {
        r.probing = true;
        try {
            if (!await waitForSlot()) return; // busy: tried again with a later request
            usage.request('route-test');
            await call(r, 'getStopArrivals', TEST_STOP);
            if (r.restUntil) log(`[oasa] ${r.name} access is working again`);
            r.working = true;
            r.failures = 0;
            r.restUntil = 0;
        } catch (err) {
            // Said once (at startup); later tests fail quietly
            if (!r.restUntil) log(`[oasa] ${r.name} can't reach OASA (${messageOf(err)}); using the ${r.next?.name} — testing it again in ${duration(r.restMs)}`);
            r.restUntil = now() + r.restMs;
        } finally {
            r.probing = false;
        }
    }
    const testDue = () => {
        for (const r of routes) {
            if (r.next && !r.working && !r.probing && now() >= r.restUntil) test(r);
        }
    };

    /** @param {Route} r @param {string} act @param {Params} p1 */
    async function attempt(r, act, p1) {
        // The last route, when its rest is over, gets exactly one probe
        const probe = !r.next && r.restUntil > 0;
        if (probe) r.probing = true;
        try {
            const body = await call(r, act, p1);
            if (r.restUntil) log(`[oasa] ${r.name} access is working again`);
            r.failures = 0;
            r.restUntil = 0;
            return body;
        } catch (err) {
            if (probe) rest(r);  // still failing: rest again, quietly
            // Failures of requests that were already in flight when the route
            // was put to rest don't count (and don't restart the rest)
            else if (usable(r) && ++r.failures >= FAILURES_TO_OPEN) rest(r, messageOf(err));
            throw err;
        } finally {
            if (probe) r.probing = false;
        }
    }

    // Call one API action, e.g. request('getStopArrivals', '10361'), or with
    // parameters of other names, request('getSchedLines', { p1, p2, p3 }).
    // Returns the parsed JSON (OASA answers `null` for "nothing"), or throws OasaUnavailable.
    // lane: 'high' for someone's first look at a stop, 'normal' for refreshes,
    // 'low' for the collector.
    /** @param {string} act @param {Params} p1 @param {{ lane?: Lane }} [options] */
    async function request(act, p1, { lane = 'normal' } = {}) {
        const kind = kindOf(act, lane);
        lastAsked = now();
        testDue();
        if (!routes.some(usable)) {
            // (the collector's own aren't refused visitors)
            if (lane !== 'low') usage.paused();
            throw new OasaUnavailable('OASA is failing — paused');
        }
        if (lane === 'low' && queueWait() > LOW_MAX_WAIT_MS) {
            usage.dropped(kind);
            throw new OasaUnavailable('Others are waiting: the collector skips its turn');
        }
        const asked = now();
        if (!await waitForSlot(lane)) {
            // Too long a queue: people see older arrivals
            usage.dropped(kind);
            throw new OasaUnavailable('Request budget exhausted');
        }
        usage.waited(now() - asked);
        usage.request(kind);

        let lastError = /** @type {unknown} */ (new Error('OASA is failing — paused'));
        // Decided only now, after waiting: a route may have been rested meanwhile
        for (const r of routes) {
            if (!usable(r)) continue;
            try {
                return await attempt(r, act, p1);
            } catch (err) {
                lastError = err;
            }
        }
        throw new OasaUnavailable(messageOf(lastError));
    }

    // What each route is doing right now, for the diagnostics page and `npm run diagnose`
    function status() {
        return {
            at: now(),
            lastAsked,
            queueWaitMs: queueWait(),
            routes: routes.map(r => ({
                name: r.name,
                resting: now() < r.restUntil,
                restUntil: r.restUntil || null,
                // A route with a fallback that hasn't passed its test yet
                testing: Boolean(r.next && !r.working && now() >= r.restUntil),
                failuresInARow: r.failures,
                lastOk: r.lastOk,
                lastError: r.lastError,
            })),
        };
    }

    // Find out at once which routes work, before the first visitor asks
    testDue();

    return { request, status, queueWait };
}
