import { appendFileSync, mkdirSync, readFileSync, rmSync } from 'fs';
import { join } from 'path';
import { messageOf } from '../errors.js';
import { readJson, writeFileAtomic } from '../files.js';
import { athensDate } from '../../tools/subway/client/network.js';
import { realSleep, retrying } from './fetching.js';

// Today's bus network from OASA's live API, for bus-stops.json and
// bus-lines.json (build-bus.js). OASA's open-data timetable falls behind
// (diversions, new routes), the live API doesn't. Fetched by the nightly data
// build, gently (approved 2026-10-20):
//   - at most once a day (NETWORK_MAX_AGE_MS): a build at startup reuses it
//   - one request at a time, a second apart (PACE_MS)
//   - every night the lines (1 request) and each line's routes (~470)
//   - a route's stops only when the route is new, or its copy is over a
//     week old; at most a seventh of the routes are refreshed a night, oldest
//     first, so the weekly refresh is spread out
//   - a failed request is tried again up to 3 times, after 10 s, 30 s and
//     60 s (RETRY_WAITS_MS, approved 2026-10-20); one still failing then stops
//     the fetch: the build keeps the last network (and the files built from
//     it) until the next try
//   - each route's stops are saved as they arrive (rawDir/oasa/progress.jsonl),
//     so the next try asks only for the routes still missing
// Every failure is logged with the request it was, so the server's log shows
// where and why a fetch stopped, and each fetch leaves a short record of how
// far it got (rawDir/oasa/last-fetch.json, shown by /admin/diagnostics).
//
// The network, kept in rawDir/oasa/network.json:
// {
//   fetched: ISO time,
//   lines:  [{ code: '938', line: '040', name: { el, en } }, …],
//   routes: { '938': [{ code: '3922', type: '1', name: { el, en } }, …] },
//   stops:  { '3922': { at: ISO time, stops: [{ code, el, en, lat, lng }, …] } }  (in route order)
// }
/**
 * @typedef {import('../../types/data.js').Names} Names
 * @typedef {{ code: string, line: string, name: Names }} NetworkLine
 * @typedef {{ code: string, type: string, name: Names }} NetworkRoute
 * @typedef {{ code: string, el: string, en: string, lat: number, lng: number }} NetworkStop
 * @typedef {{ at: string, stops: NetworkStop[] }} RouteStops a route's stops, and when they were asked for
 * @typedef {{ fetched: string, lines: NetworkLine[], routes: Record<string, NetworkRoute[]>, stops: Record<string, RouteStops> }} Network
 * How far a fetch got, filled in as it goes (lastFetchFile)
 * @typedef {{ lines?: import('../../types/data.js').FetchProgress, stops?: import('../../types/data.js').FetchProgress, requests?: number }} Progress
 * One call to OASA's API (server/oasa/client.js), its answer parsed
 * @typedef {(act: string, p1: import('../oasa/client.js').Params) => Promise<unknown>} Request
 */

export const NETWORK_MAX_AGE_MS = 20 * 3_600_000;
export const ROUTE_STOPS_MAX_AGE_MS = 7 * 86_400_000;
export const PACE_MS = 1000;
export { RETRY_WAITS_MS } from './fetching.js';

// The record of the last fetch, for the diagnostics:
// { at, ok, seconds, error?, lines?: { done, total }, stops?: { done, total } }
// lines: lines whose routes were asked for; stops: routes whose stops were
// (only the ones this fetch needed: new, over a week old, or still missing)
/** @param {string} rawDir */
export const lastFetchFile = rawDir => join(rawDir, 'oasa', 'last-fetch.json');

// Every request the nightly fetches make, per day (Athens time), counted as
// it's made, so /admin/usage (server/oasa/usage.js) counts a fetch stopped
// part way too (until 6 December 2026 it took the day's last record, which a
// stopped fetch never writes): { '2026-12-05': { network: 577, schedules: 238 } },
// the last REQUEST_DAYS days
/** @param {string} rawDir */
export const requestsFile = rawDir => join(rawDir, 'oasa', 'requests.json');
const REQUEST_DAYS = 14;

/**
 * `request`, each call counted under `kind` in requestsFile
 * @param {Request} request @param {string} rawDir @param {'network' | 'schedules'} kind @param {() => number} now
 * @returns {Request}
 */
export function counting(request, rawDir, kind, now) {
    const file = requestsFile(rawDir);
    return (act, p1) => {
        try {
            /** @type {Record<string, Record<string, number>>} */
            const days = readJson(file) ?? {};
            const day = days[athensDate(new Date(now()))] ??= {};
            day[kind] = (day[kind] ?? 0) + 1;
            const kept = Object.keys(days).sort().slice(-REQUEST_DAYS);
            writeFileAtomic(file, JSON.stringify(Object.fromEntries(kept.map(date => [date, days[date]]))));
        } catch { /* a count that can't be written never stops a fetch */ }
        return request(act, p1);
    };
}

/** @param {unknown} value */
export const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();
/** @param {unknown} body @param {string} what @returns {Record<string, unknown>[]} */
export const list = (body, what) => {
    if (!Array.isArray(body)) throw new Error(`OASA answered ${JSON.stringify(body)?.slice(0, 80)} for ${what}`);
    return body;
};

/**
 * Asking OASA as the nightly fetches do: one request at a time, PACE_MS
 * apart, each tried again after each of RETRY_WAITS_MS, except one we got
 * wrong (HTTP 4xx). `read` turns an answer into what's wanted, or throws,
 * which counts as a failure too. Each request is counted in
 * progress.requests as it goes.
 * @param {{ request: Request, sleep: (ms: number) => Promise<void>, log: (message: string) => void, progress: { requests?: number } }} options
 */
export function asker({ request, sleep, log, progress }) {
    let requests = 0;
    /**
     * @template T
     * @param {string} act @param {import('../oasa/client.js').Params} p1 @param {string} what @param {(body: unknown) => T} read
     * @returns {Promise<T>}
     */
    const ask = (act, p1, what, read) => {
        const asked = typeof p1 === 'string' ? p1 : Object.values(p1).join(' ');
        return retrying(async () => {
            if (requests++) await sleep(PACE_MS);
            progress.requests = requests;
            return read(await request(act, p1));
        }, { what, label: `OASA ${act}${asked ? ` ${asked}` : ''} (${what})`, log, sleep });
    };
    return { ask, requests: () => requests };
}

/**
 * Fetch the network, reusing `previous` route stops that are fresh enough.
 * request(act, p1): one call to OASA's API (server/oasa/client.js) → parsed JSON
 * saved(code, entry): called with each route's stops as they arrive
 * progress: filled in as it goes, so a caller sees how far a failed fetch got:
 * { lines: { done, total }, stops: { done, total }, requests } (requests: for
 * the usage of OASA, server/oasa/usage.js)
 * @param {{ request: Request, previous?: { stops?: Record<string, RouteStops> } | null, now?: () => number, sleep?: (ms: number) => Promise<void>,
 *   log?: (message: string) => void, saved?: (code: string, entry: RouteStops) => void, progress?: Progress }} options
 * @returns {Promise<{ network: Network, requests: number }>}
 */
export async function fetchNetwork({ request, previous = null, now = Date.now, sleep = realSleep, log = console.log, saved = () => {}, progress = {} }) {
    const asking = asker({ request, sleep, log, progress });
    // One request → its list. `none`: OASA's null is an empty list.
    /** @param {string} act @param {string} p1 @param {string} what @param {{ none?: boolean }} [options] */
    const ask = (act, p1, what, { none = false } = {}) => asking.ask(act, p1, what, body => list(none ? body ?? [] : body, what));

    const lines = (await ask('webGetLines', '', 'the lines')).map(l => ({
        code: text(l.LineCode), line: text(l.LineID), name: { el: text(l.LineDescr), en: text(l.LineDescrEng) },
    })).filter(l => l.code && l.line);

    /** @type {Record<string, NetworkRoute[]>} */
    const routes = {};
    progress.lines = { done: 0, total: lines.length };
    for (const l of lines) {
        // null: a line with no routes today
        routes[l.code] = (await ask('webGetRoutes', l.code, `line ${l.line}`, { none: true })).map(r => ({
            code: text(r.RouteCode), type: text(r.RouteType), name: { el: text(r.RouteDescr), en: text(r.RouteDescrEng) },
        })).filter(r => r.code);
        progress.lines.done++;
    }

    // New routes first, then the oldest copies over a week old, a seventh of all routes at most
    const codes = [...new Set(Object.values(routes).flat().map(r => r.code))];
    const kept = previous?.stops ?? {};
    /** @param {string} code */
    const age = code => now() - Date.parse(kept[code].at);
    const missing = codes.filter(code => !kept[code]);
    const old = codes.filter(code => kept[code] && age(code) > ROUTE_STOPS_MAX_AGE_MS).sort((a, b) => age(b) - age(a));
    const refresh = new Set([...missing, ...old.slice(0, Math.max(0, Math.ceil(codes.length / 7) - missing.length))]);

    /** @type {Record<string, RouteStops>} */
    const stops = {};
    progress.stops = { done: 0, total: refresh.size };
    for (const code of codes) {
        if (!refresh.has(code)) {
            stops[code] = kept[code];
            continue;
        }
        stops[code] = {
            at: new Date(now()).toISOString(),
            stops: (await ask('webGetStops', code, `route ${code}`, { none: true }))
                .map(s => ({ order: Number(s.RouteStopOrder), code: text(s.StopCode), el: text(s.StopDescr), en: text(s.StopDescrEng), lat: Number(s.StopLat), lng: Number(s.StopLng) }))
                .sort((a, b) => a.order - b.order)
                .map(({ order, ...stop }) => stop),
        };
        saved(code, stops[code]);
        progress.stops.done++;
    }

    return { network: { fetched: new Date(now()).toISOString(), lines, routes, stops }, requests: asking.requests() };
}

// What a fetch that didn't finish saved as it went, a line each: { code: entry },
// the entries `whole` takes. A line cut short (the process stopped mid-write)
// is skipped.
/**
 * @template T
 * @param {string} file @param {(entry: Record<string, unknown>) => boolean} whole
 * @returns {Record<string, T>}
 */
function readProgress(file, whole) {
    let lines;
    try { lines = readFileSync(file, 'utf8').split('\n'); } catch { return {}; }
    /** @type {Record<string, T>} */
    const saved = {};
    for (const line of lines) {
        try {
            const { code, ...entry } = JSON.parse(line);
            if (code && whole(entry)) saved[code] = /** @type {T} */ (entry);
        } catch { /* empty or cut short */ }
    }
    return saved;
}

/**
 * A copy the nightly build fetches from OASA, kept in rawDir/oasa/<copy>:
 * the kept one if it's from the last maxAgeMs (or the build is offline, or
 * has no way to ask OASA), otherwise fetched now (fetch) and kept. What a
 * fetch saved as it went (rawDir/oasa/<progress>, the entries `whole` takes)
 * is handed to the next (`resumed`), being newer than the kept copy; each
 * fetch leaves its record (last(rawDir)), with how far it got (`progress`,
 * `part` counting the entries saved). A failed fetch falls back on the kept
 * copy.
 * → { copy (or null: never fetched), error? }
 * @template {{ fetched: string }} C the copy
 * @template E an entry saved as it goes
 * @template {string} K
 * @template {{ requests?: number } & Partial<Record<K, import('../../types/data.js').FetchProgress>>} P
 * @param {{ rawDir: string, request?: Request | null, offline?: boolean, now?: () => number, log?: (message: string) => void,
 *   files: { copy: string, progress: string, last: (rawDir: string) => string }, kind: 'network' | 'schedules', part: K,
 *   what: string, called: string, units: string, maxAgeMs: number, whole: (entry: Record<string, unknown>) => boolean,
 *   said: (copy: C, progress: P) => string,
 *   fetch: (options: { request: Request, previous: C | null, resumed: Record<string, E>, progress: P, saved: (code: string, entry: E) => void }) => Promise<{ copy: C, requests: number }> }} options
 * @returns {Promise<{ copy: C | null, error?: string }>}
 */
export async function keptFetch({ rawDir, request, offline = false, now = Date.now, log = console.log, files, kind, part, what, called, units, maxAgeMs, whole, said, fetch }) {
    const dir = join(rawDir, 'oasa');
    const file = join(dir, files.copy);
    const progressFile = join(dir, files.progress);
    /** @type {C | null} */
    const previous = readJson(file);
    const fresh = previous && now() - Date.parse(previous.fetched) < maxAgeMs;
    if (fresh || offline || !request) return previous ? { copy: previous } : { copy: null, error: 'not fetched yet' };
    const started = now();
    /** @type {Record<string, E>} */
    const resumed = readProgress(progressFile, whole);
    const count = Object.keys(resumed).length;
    if (count) log(`[data] Fetching ${what} from OASA, with ${count} ${units} saved by the last try`);
    mkdirSync(dir, { recursive: true });
    const progress = /** @type {P} */ ({});
    const seconds = () => Math.round((now() - started) / 1000);
    /** @param {boolean} ok @param {string} [error] */
    const record = (ok, error) => writeFileAtomic(files.last(rawDir), JSON.stringify({ at: new Date(started).toISOString(), ok, seconds: seconds(), ...(error ? { error } : {}), ...progress }));
    try {
        const { copy, requests } = await fetch({
            request: counting(request, rawDir, kind, now), previous, resumed, progress,
            saved: (code, entry) => appendFileSync(progressFile, `${JSON.stringify({ code, ...entry })}\n`),
        });
        writeFileAtomic(file, JSON.stringify(copy));
        rmSync(progressFile, { force: true });
        record(true);
        log(`[data] Fetched ${what} from OASA: ${said(copy, progress)}, ${requests} requests in ${seconds()} s`);
        return { copy };
    } catch (err) {
        record(false, messageOf(err));
        log(`[data] Couldn't fetch ${what} from OASA (${messageOf(err)}) after ${seconds()} s; ${progress[part]?.done ?? 0} ${units} saved for the next try${previous ? ` — using ${called} from ${previous.fetched}` : ''}`);
        return previous ? { copy: previous } : { copy: null, error: messageOf(err) };
    }
}

/**
 * The network for this build (keptFetch): fetched at most every
 * NETWORK_MAX_AGE_MS, the route stops a failed fetch got used by the next.
 * → { network (or null: never fetched), error? }
 * @param {{ rawDir: string, request?: Request | null, offline?: boolean, now?: () => number, sleep?: (ms: number) => Promise<void>,
 *   log?: (message: string) => void }} options
 * @returns {Promise<{ network: Network | null, error?: string }>}
 */
export async function liveNetwork({ sleep = realSleep, log = console.log, now = Date.now, ...options }) {
    const { copy, error } = await keptFetch({
        ...options, now, log, files: { copy: 'network.json', progress: 'progress.jsonl', last: lastFetchFile },
        kind: 'network', part: 'stops', what: 'the bus network', called: 'the network', units: 'route(s)', maxAgeMs: NETWORK_MAX_AGE_MS,
        whole: entry => Array.isArray(entry.stops),
        /** @param {Network} network */
        said: network => `${network.lines.length} lines`,
        /** @param {{ request: Request, previous: Network | null, resumed: Record<string, RouteStops>, progress: Progress, saved: (code: string, entry: RouteStops) => void }} o */
        fetch: async ({ previous, resumed, ...o }) => {
            const { network, requests } = await fetchNetwork({ ...o, previous: { stops: { ...previous?.stops, ...resumed } }, now, sleep, log });
            return { copy: network, requests };
        },
    });
    return { network: copy, ...error && { error } };
}
