import { existsSync, readFileSync } from 'fs';
import { messageOf } from '../errors.js';
import { writeFileAtomic } from '../files.js';
import { athensDate } from '../../tools/subway/client/network.js';
import { ARRIVALS_TTL_MS, BUSY_TTLS } from './arrivals.js';
import { REQUESTS_PER_SECOND } from './client.js';

// How much Wayhop asks of OASA, and how OASA answers (roadmap item 39):
// counted each minute, added up per day (Athens time) and kept for KEEP_DAYS,
// so the limits of decision 45 can be judged by numbers. Counts only: stop
// codes and route names, nothing about who asked. Nothing here sends a request.
//
// What is counted (the OASA client, the arrivals cache and the bus API report it):
//   requests  per kind (KINDS), one per slot of the request budget
//   routes    per route (direct, the relays): answers, failures, and answer
//             times in ANSWER_MS buckets; minutes it was asked and never answered
//   dropped   requests that didn't fit the budget, per kind; paused: refused
//             while every route rested; limited: visitors over their share (429)
//   answers   stop answers by where they came from (SOURCES)
//   stops     different stops asked for; the most in one minute is the number
//             to hold against STOPS_KEPT_FRESH
//   waits     the longest wait for a slot; minutes waiting over BUSY_WAITS_MS
//   network   the nightly bus-network fetch's requests (it runs in the data
//             build's own process, which counts them in `requestsFile` as
//             it makes them, a fetch stopped part way too)
//   schedules the nightly bus-schedule fetch's, the same way (decision 86)
//   horizon   per line, the most minutes ahead OASA predicted a bus, from
//             fresh answers: how far ahead its predictions reach (for retries
//             and scheduled times, items 37 and 13)
//   plans     the Trip page's searches with live times, the re-plans from
//             where the rider moved to that asked for a stop (`moved`), the
//             stops first asked for the ride the rider is on (`ride`,
//             decision 50), those first asked for another way shown
//             (`other`, decision 62), those asked again as the rider takes
//             another way (`take`, decision 64), and its stop answers by where they came from
//             (also counted in `answers`): its load on OASA per search
//             (decision 45). Days from before decision 39 also have `trips`,
//             the bus trip finder's, no longer shown; from before 45, no
//             `moved`; from before 50, no `ride`; from before 62, no `other`; from
//             before 64, no `take`
//   home      Home's "Near you": its stop answers by where they came from
//   line      a bus line's page: its stop's answers by where they came from (decision 86)
//             (also counted in `answers`; decision 81). Days from before it
//             have none
//   busPositions the Trip page's bus positions (decision 91): each route's
//             answer by where it came from; OASA's requests for them are
//             the kind 'bus-positions'. Days from before it have none
//   passes    buses seen passing a stop (passes.js); the collector's requests
//             are the kind 'collector', and its skipped turns are dropped
//             requests of that kind (decision 26)
// And, beside OASA's, the pages opened (server/pages/index.js), by the
// language the browser asks for and the one served: which languages to add
// next (item 43). A count per language, nothing about who opened them.
//
// The file: { days: { "2026-10-30": summary, … }, today: { date, stops: [codes] } }.
// Today's stop codes are kept so a restart doesn't count a stop twice.

export const KINDS = ['arrivals-new', 'arrivals-refresh', 'route-names', 'route-test', 'collector', 'bus-positions'];
// oasa: a request was made for it; cache: none was needed (cached, or already
// being asked); old: OASA failed and an older answer was served; none: nothing
export const SOURCES = ['oasa', 'cache', 'old', 'none'];
// What's counted apart, by the searches asking: the Trip page's
/** @typedef {'plans'} Search */
/** @type {Search[]} */
export const SEARCHES = ['plans'];
// Answer times are counted under these (ms); the last bucket is anything longer, timeouts too
export const ANSWER_MS = [250, 500, 1000, 2000, 4000, 8000];
// The queue waits after which arrivals stay fresh longer (arrivals.js)
export const BUSY_WAITS_MS = BUSY_TTLS.map(([over]) => over).sort((a, b) => a - b);
// Each watched stop is asked for once per ARRIVALS_TTL_MS: about 60 at 2 requests a second
export const STOPS_KEPT_FRESH = REQUESTS_PER_SECOND * ARRIVALS_TTL_MS / 1000;
export const KEEP_DAYS = 120;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

// What a summary holds (a day kept from before a count began lacks it: addMinute)
/**
 * @typedef {{ ok: number, failed: number, ms: number[], downMinutes: number }} RouteCounts
 * @typedef {{ searches: number, moved: number, ride: number, other: number, take: number, answers: Record<string, number> }} SearchCounts
 * @typedef {{ asked: number, looks: number, failed: number, bytes: number }} TrainCounts
 * @typedef {{ requests: Record<string, number>, routes: Record<string, RouteCounts>, dropped: Record<string, number>,
 *   paused: number, limited: number, answers: Record<string, number>, stops: number,
 *   peaks: { requests: number, stops: number, waitMs: number }, busyMinutes: Record<string, number>, dropMinutes: number,
 *   network: number | null, schedules?: number | null, horizon: Record<string, number>, plans: SearchCounts, home: { answers: Record<string, number> }, line?: { answers: Record<string, number> },
 *   busPositions?: { answers: Record<string, number> },
 *   pages: { asked: Record<string, number>, served: Record<string, number> }, passes: number, trains: TrainCounts }} Summary
 * @typedef {Summary & { at: number, stopCodes: Set<string> }} Minute one minute's counts, and the stops asked for in it
 */

/** @param {string[]} keys */
const counts = keys => Object.fromEntries(keys.map(k => [k, 0]));
// The suburban railway's live times (server/railway/): visitors' requests, and
// the looks at railway.gov.gr's stream, those that failed and the bytes they took
/** @returns {TrainCounts} */
const emptyTrains = () => ({ asked: 0, looks: 0, failed: 0, bytes: 0 });
/** @returns {RouteCounts} */
const emptyRoute = () => ({ ok: 0, failed: 0, ms: Array(ANSWER_MS.length + 1).fill(0), downMinutes: 0 });

// An empty summary, of a day or of the past hour
/** @returns {Summary} */
const emptySummary = () => ({
    requests: counts(KINDS),
    routes: {},
    dropped: counts(KINDS),
    paused: 0,
    limited: 0,
    answers: counts(SOURCES),
    stops: 0,
    peaks: { requests: 0, stops: 0, waitMs: 0 },
    busyMinutes: Object.fromEntries(BUSY_WAITS_MS.map(ms => [ms, 0])),
    dropMinutes: 0,
    network: null,
    horizon: {},
    .../** @type {Record<Search, SearchCounts>} */ (Object.fromEntries(SEARCHES.map(kind => [kind, { searches: 0, moved: 0, ride: 0, other: 0, take: 0, answers: counts(SOURCES) }]))),
    home: { answers: counts(SOURCES) },
    line: { answers: counts(SOURCES) },
    busPositions: { answers: counts(SOURCES) },
    pages: { asked: {}, served: {} },
    passes: 0,
    trains: emptyTrains(),
});

/** @param {number} at @returns {Minute} */
const newMinute = at => ({ at, ...emptySummary(), stopCodes: new Set() });

// Add one minute's counts to a summary (its different stops are counted by the caller)
/** @param {Summary} summary @param {Minute} minute */
function addMinute(summary, minute) {
    const requests = Object.values(minute.requests).reduce((a, b) => a + b, 0);
    for (const k of KINDS) {
        // (days kept before the collector have no count of its kind)
        summary.requests[k] = (summary.requests[k] ?? 0) + minute.requests[k];
        summary.dropped[k] = (summary.dropped[k] ?? 0) + minute.dropped[k];
    }
    for (const s of SOURCES) summary.answers[s] += minute.answers[s];
    for (const [name, r] of Object.entries(minute.routes)) {
        const into = summary.routes[name] ??= emptyRoute();
        into.ok += r.ok;
        into.failed += r.failed;
        r.ms.forEach((n, i) => { into.ms[i] += n; });
        if (r.failed && !r.ok) into.downMinutes++;
    }
    summary.paused += minute.paused;
    summary.limited += minute.limited;
    summary.peaks.requests = Math.max(summary.peaks.requests, requests);
    summary.peaks.stops = Math.max(summary.peaks.stops, minute.stopCodes.size);
    summary.peaks.waitMs = Math.max(summary.peaks.waitMs, minute.peaks.waitMs);
    for (const ms of BUSY_WAITS_MS) if (minute.peaks.waitMs > ms) summary.busyMinutes[ms]++;
    if (visitorsDropped(minute.dropped)) summary.dropMinutes++;
    // (days kept before the horizon was counted have none)
    summary.horizon ??= {};
    for (const [line, minutes] of Object.entries(minute.horizon)) summary.horizon[line] = Math.max(summary.horizon[line] ?? 0, minutes);
    // (nor the Trip page's, before it was counted)
    for (const kind of SEARCHES) {
        summary[kind] ??= { searches: 0, moved: 0, ride: 0, other: 0, take: 0, answers: counts(SOURCES) };
        summary[kind].searches += minute[kind].searches;
        // (nor the re-plans, before decision 45)
        summary[kind].moved = (summary[kind].moved ?? 0) + minute[kind].moved;
        // (nor the stops for the rider's own ride, before decision 50)
        summary[kind].ride = (summary[kind].ride ?? 0) + (minute[kind].ride ?? 0);
        // (nor the stops for the other ways, before decision 62)
        summary[kind].other = (summary[kind].other ?? 0) + (minute[kind].other ?? 0);
        // (nor the checks on taking another way, before decision 64)
        summary[kind].take = (summary[kind].take ?? 0) + (minute[kind].take ?? 0);
        for (const s of SOURCES) summary[kind].answers[s] += minute[kind].answers[s];
    }
    // (nor Home's, before decision 81)
    summary.home ??= { answers: counts(SOURCES) };
    for (const s of SOURCES) summary.home.answers[s] += minute.home.answers[s];
    if (minute.line) {
        summary.line ??= { answers: counts(SOURCES) };
        for (const s of SOURCES) summary.line.answers[s] += minute.line.answers[s];
    }
    // (nor the Trip page's bus positions, before decision 91)
    if (minute.busPositions) {
        summary.busPositions ??= { answers: counts(SOURCES) };
        for (const s of SOURCES) summary.busPositions.answers[s] += minute.busPositions.answers[s];
    }
    // (nor the pages, before they were counted)
    summary.pages ??= { asked: {}, served: {} };
    for (const part of /** @type {const} */ (['asked', 'served'])) {
        for (const [lang, n] of Object.entries(minute.pages[part])) summary.pages[part][lang] = (summary.pages[part][lang] ?? 0) + n;
    }
    summary.passes = (summary.passes ?? 0) + minute.passes;
    // (nor the suburban railway's live times)
    summary.trains ??= emptyTrains();
    for (const [k, n] of /** @type {[keyof TrainCounts, number][]} */ (Object.entries(minute.trains))) summary.trains[k] += n;
    return summary;
}

// ── In words, for /admin/diagnostics and /admin/usage ────────────────────────

// All of a summary's counts of one thing (its requests, its answers, a route's answer times…)
/** @param {Record<string, number> | number[]} counts */
export const total = counts => Object.values(counts).reduce((a, b) => a + b, 0);
// Requests dropped that someone was waiting for: the collector's skipped turns aren't
/** @param {Record<string, number>} dropped */
export const visitorsDropped = dropped => total(dropped) - (dropped.collector ?? 0);
/** @param {number} ms */
export const secondsText = ms => `${Math.round(ms / 100) / 10} s`;
// An answer time from answerTime: "under 500 ms", "over 8 s"; null: no answers
/** @param {number | null} ms */
export const answerTimeText = ms => ms === null ? '–'
    : ms === Infinity ? `over ${secondsText(ANSWER_MS[ANSWER_MS.length - 1])}`
        : `under ${ms < 1000 ? `${ms} ms` : secondsText(ms)}`;

// The answer time under which a share p (0–1) of `ms`'s answers came, from its
// buckets: one of ANSWER_MS, Infinity when longer, null when there were none
/** @param {number[]} ms @param {number} p */
export function answerTime(ms, p) {
    const total = ms.reduce((a, b) => a + b, 0);
    if (!total) return null;
    let seen = 0;
    for (const [i, n] of ms.entries()) {
        seen += n;
        if (seen >= p * total) return ANSWER_MS[i] ?? Infinity;
    }
    return Infinity;
}

/** @typedef {ReturnType<typeof createUsage>} Usage */

/**
 * file: where the days are kept (none: in memory only, as in tests);
 * requestsFile: the nightly fetches' requests per day (server/data/oasa-network.js)
 * @param {{ file?: string | null, requestsFile?: string | null, now?: () => number, keepDays?: number, log?: (message: string) => void }} [options]
 */
export function createUsage({ file = null, requestsFile = null, now = Date.now, keepDays = KEEP_DAYS, log = console.warn } = {}) {
    const saved = load(file, log);
    /** @type {Record<string, Summary>} */
    const days = saved.days ?? {};
    let today = athensDate(new Date(now()));
    const dayStops = new Set(saved.today?.date === today ? saved.today.stops : []);
    let minute = newMinute(Math.floor(now() / MINUTE_MS) * MINUTE_MS);
    // The minutes of the past hour, oldest first
    /** @type {Minute[]} */
    let hour = [];

    // Close the current minute once it's over: into its day, and the past hour
    function roll() {
        const start = Math.floor(now() / MINUTE_MS) * MINUTE_MS;
        if (start === minute.at) return;
        const date = athensDate(new Date(minute.at));
        if (date !== today) {
            today = date;
            dayStops.clear();
        }
        for (const code of minute.stopCodes) dayStops.add(code);
        const day = addMinute(days[date] ??= emptySummary(), minute);
        day.stops = dayStops.size;
        hour = [...hour, minute].filter(m => m.at > now() - HOUR_MS);
        minute = newMinute(start);
        // A day that began while nothing happened
        const nowDate = athensDate(new Date(now()));
        if (nowDate !== today) {
            today = nowDate;
            dayStops.clear();
        }
    }
    const current = () => { roll(); return minute; };
    /** @param {string} name */
    const route = name => current().routes[name] ??= emptyRoute();

    // The past hour, this minute included
    function pastHour() {
        roll();
        const summary = [...hour, minute].reduce(addMinute, emptySummary());
        summary.stops = new Set([...hour, minute].flatMap(m => [...m.stopCodes])).size;
        return summary;
    }

    // Today so far, this minute included
    function soFar() {
        roll();
        const summary = addMinute(structuredClone(days[today] ?? emptySummary()), minute);
        summary.stops = new Set([...dayStops, ...minute.stopCodes]).size;
        return summary;
    }

    // Keep the days in `file`: once a minute (server/oasa/index.js), and the
    // nightly fetches' requests under the day each was made
    function save() {
        roll();
        for (const [date, counts] of Object.entries(load(requestsFile, log))) {
            const day = days[date];
            if (!day) continue;
            for (const kind of /** @type {const} */ (['network', 'schedules'])) {
                if (Number.isInteger(counts?.[kind])) day[kind] = counts[kind];
            }
        }
        // Today and the keepDays - 1 before it
        const oldest = athensDate(new Date(now() - (keepDays - 1) * 86_400_000));
        for (const date of Object.keys(days)) if (date < oldest) delete days[date];
        if (!file) return;
        try {
            writeFileAtomic(file, JSON.stringify({ days, today: { date: today, stops: [...dayStops] } }));
        } catch (err) {
            log(`[oasa] Couldn't save the usage: ${messageOf(err)}`);
        }
    }

    return {
        // One slot of the request budget taken, for a request of this kind
        /** @param {string} kind */
        request(kind) { current().requests[kind]++; },
        // One call to OASA over a route, answered (ok) or not, after `ms`
        /** @param {string} name @param {boolean} ok @param {number} ms */
        call(name, ok, ms) {
            const r = route(name);
            if (ok) r.ok++; else r.failed++;
            const bucket = ANSWER_MS.findIndex(limit => ms < limit);
            r.ms[bucket === -1 ? ANSWER_MS.length : bucket]++;
        },
        // How long a request waited for its slot
        /** @param {number} ms */
        waited(ms) { const m = current(); m.peaks.waitMs = Math.max(m.peaks.waitMs, ms); },
        /** @param {string} kind */
        dropped(kind) { current().dropped[kind]++; },
        paused() { current().paused++; },
        limited() { current().limited++; },
        // A stop's answer to a visitor, and where it came from
        /** @param {string} stop @param {string} source */
        answer(stop, source) { const m = current(); m.answers[source]++; m.stopCodes.add(stop); },
        // The Trip page (`kind`, SEARCHES): a new search, a re-plan from where
        // the rider moved to that asked for a stop, a stop first asked for
        // the ride the rider is on, one first asked for another way shown,
        // one asked again as the rider takes another way,
        // and a stop's answer to any (by where it
        // came from)
        /** @param {Search} [kind] */
        tripSearch(kind = 'plans') { current()[kind].searches++; },
        /** @param {Search} [kind] */
        tripMoved(kind = 'plans') { current()[kind].moved++; },
        /** @param {Search} [kind] */
        tripRide(kind = 'plans') { current()[kind].ride++; },
        /** @param {Search} [kind] */
        tripOther(kind = 'plans') { current()[kind].other++; },
        /** @param {Search} [kind] */
        tripTake(kind = 'plans') { current()[kind].take++; },
        /** @param {string} source @param {Search} [kind] */
        tripAnswer(source, kind = 'plans') { current()[kind].answers[source]++; },
        // A stop's answer to Home's "Near you" (decision 81), by where it came from
        /** @param {string} source */
        homeAnswer(source) { current().home.answers[source]++; },
        // A stop's answer to a bus line's page (decision 86), by where it came from
        /** @param {string} source */
        lineAnswer(source) { (current().line ??= { answers: counts(SOURCES) }).answers[source]++; },
        // A route's bus positions for the Trip page (decision 91), by where they came from
        /** @param {string} source */
        busPositions(source) { (current().busPositions ??= { answers: counts(SOURCES) }).answers[source]++; },
        // Buses seen passing a stop (passes.js)
        /** @param {number} n */
        passes(n) { current().passes += n; },
        // The suburban railway's live times (server/railway/): a visitor's
        // request, and a look at railway.gov.gr's stream, answered or not
        trainAsk() { current().trains.asked++; },
        /** @param {boolean} ok @param {number} bytes */
        trainLook(ok, bytes) {
            const { trains } = current();
            trains.looks++;
            if (!ok) trains.failed++;
            trains.bytes += bytes;
        },
        // A bus of this line OASA predicted this many minutes ahead
        /** @param {string} line @param {number} minutes */
        horizon(line, minutes) { const m = current(); m.horizon[line] = Math.max(m.horizon[line] ?? 0, minutes); },
        // A page opened in `served` (en, el) by a browser asking for `asked` (askedLanguage in server/pages/i18n.js)
        /** @param {string} asked @param {string} served */
        page(asked, served) {
            const { pages } = current();
            pages.asked[asked] = (pages.asked[asked] ?? 0) + 1;
            pages.served[served] = (pages.served[served] ?? 0) + 1;
        },
        // → { hour, today } for the status file and the diagnostics
        status: () => ({ hour: pastHour(), today: soFar() }),
        // Every day kept, today so far, for /admin/usage
        days: () => {
            const sofar = soFar();
            return { ...days, [today]: sofar };
        },
        save,
    };
}

/** @param {string | null} file @param {(message: string) => void} log */
function load(file, log) {
    if (!file || !existsSync(file)) return {};
    try {
        return JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
        log(`[oasa] Ignoring an unreadable ${file}: ${messageOf(err)}`);
        return {};
    }
}
