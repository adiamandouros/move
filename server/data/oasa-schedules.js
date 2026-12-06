import { appendFileSync, mkdirSync, rmSync } from 'fs';
import { join } from 'path';
import { messageOf } from '../errors.js';
import { readJson, writeFileAtomic } from '../files.js';
import { PACE_MS, asker, counting, list, readProgress } from './oasa-network.js';

// OASA's bus schedules, for the line pages (decision 86): each of its line
// codes' day types (a winter weekday, Saturday, Sunday…) and, for each, every
// trip both ways: when it leaves its end and when it's due at the other.
// Fetched by the nightly data build, after the network (oasa-network.js),
// gently (agreed 2026-12-03):
//   - at most once a day (SCHEDULES_MAX_AGE_MS): a build at startup reuses it
//   - one request at a time, a second apart (PACE_MS), with the network's
//     retries (asker); one still failing stops the fetch, and the build keeps
//     the schedules it has
//   - once a day, today's schedule of one line that runs every day
//     (DAILY_LINE), which says which day type OASA runs today: a holiday on
//     Sunday's, say
//   - each line code's day types (1 request) and each day type's schedule
//     (about 3) once a week (SCHEDULE_MAX_AGE_MS): a seventh of the line codes
//     a night, the ones never fetched first, then the oldest copies over a
//     week old; and on a night with any, the list that ties line codes to
//     their master lines (1 request), which the schedule calls need
//   - each line code's schedules are saved as they arrive
//     (rawDir/oasa/schedules-progress.jsonl), so the next try doesn't ask
//     for them again
// It asks directly: the relays don't pass these calls (decision 27). Each
// fetch leaves a short record of how far it got (lastSchedulesFile, shown by
// /admin/diagnostics and counted by /admin/usage).
//
// Kept in rawDir/oasa/schedules.json:
// {
//   fetched: ISO time,
//   today: { date: '2026-12-03', code: '938', day: '54' } | null,   today's day type, by the 040's
//   codes: { '938': { at: ISO time,
//                     days: [{ code: '54', el: 'ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝΗ', en: 'WINTER DAILY' }, …],
//                     trips: { '54': [[[start, end, note?], …] there (route type 1), […] back (2)] } } }
// }
// start and end are minutes after the day's midnight, more than 1440 after
// it: OASA writes them as "1900-01-01 23:40:00" and "1900-01-02 00:25:00".
// note: OASA's own words on a trip, where it has some ("ΤΟ ΔΡΟΜΟΛΟΓΙΟ
// ΕΚΤΕΛΕΙΤΑΙ ΑΠΟ ΣΤΑΣΗ ΠΛΑΤΕΙΑ ΓΚΥΖΗ"), without its leading asterisks.
/**
 * @typedef {{ code: string, el: string, en: string }} DayType
 * @typedef {([number, number] | [number, number, string])[]} Trips [start, end, note?] by start
 * @typedef {{ at: string, days: DayType[], trips: Record<string, [Trips, Trips]> }} CodeSchedules
 * @typedef {{ date: string, code: string, day: string }} Today
 * @typedef {{ fetched: string, today: Today | null, codes: Record<string, CodeSchedules> }} Schedules
 * How far a fetch got, filled in as it goes (lastSchedulesFile)
 * @typedef {{ codes?: import('../../types/data.js').FetchProgress, requests?: number }} Progress
 * @typedef {import('./oasa-network.js').Request} Request
 */

export const SCHEDULES_MAX_AGE_MS = 20 * 3_600_000;
export const SCHEDULE_MAX_AGE_MS = 7 * 86_400_000;
// A seventh of the line codes a night
export const NIGHTS = 7;
// Its schedule today says which day type OASA runs: it runs every day, all night too
export const DAILY_LINE = '040';
// Longer than any ride: a trip due later than this after it leaves is a slip
const MAX_RIDE_MINUTES = 300;

/** @param {string} rawDir */
export const lastSchedulesFile = rawDir => join(rawDir, 'oasa', 'last-schedules.json');

/** @param {number} ms @returns {Promise<void>} */
const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));
/** @param {unknown} value */
const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();

// OASA's note on a trip, without the asterisks it starts with; '' for none
/** @param {unknown} value */
export const noteOf = value => text(value).replace(/^\*+\s*/, '');

// "1900-01-02 00:25:00" → 1465; null for anything else
const TIME = /^1900-01-(0[12]) (\d\d):(\d\d)/;
/** @param {unknown} time @returns {number | null} */
export function minutes(time) {
    const m = TIME.exec(String(time ?? ''));
    return m ? (Number(m[1]) - 1) * 1440 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** @param {unknown} body @param {string} what @returns {Record<string, unknown>[]} */
function rounds(body, what) {
    if (body === null) return [];
    const { go = [], come = [] } = /** @type {{ go?: unknown, come?: unknown }} */ (typeof body === 'object' ? body : {});
    if (typeof body !== 'object' || !Array.isArray(go) || !Array.isArray(come)) throw new Error(`OASA answered ${JSON.stringify(body)?.slice(0, 80)} for ${what}`);
    return [...go, ...come];
}

// One day type's schedule ({ go, come }: lists of a bus's rounds, its trip
// there (sde_…1) and back (sde_…2), each round in both lists) → each way's
// trips once, by when they leave, each with OASA's note where it has one
// (sde_descr…). A half of another line code's is left to that code's own
// schedule. null: none that day.
/** @param {unknown} body @param {string} code @param {string} what @returns {[Trips, Trips]} */
export function tripsOf(body, code, what) {
    const ways = [new Map(), new Map()];
    for (const round of rounds(body, what)) {
        for (const [i, way] of /** @type {const} */ ([[0, 1], [1, 2]])) {
            const line = round[`sde_line${way}`];
            if (line !== null && line !== undefined && String(line) !== code) continue;
            const start = minutes(round[`sde_start${way}`]);
            const end = minutes(round[`sde_end${way}`]);
            if (start === null || end === null || end < start || end - start > MAX_RIDE_MINUTES) continue;
            const key = `${start} ${end}`;
            const note = noteOf(round[`sde_descr${way}`]);
            if (!ways[i].has(key) || (note && ways[i].get(key).length < 3)) ways[i].set(key, note ? [start, end, note] : [start, end]);
        }
    }
    /** @param {Map<string, Trips[number]>} trips @returns {Trips} */
    const sorted = trips => [...trips.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return [sorted(ways[0]), sorted(ways[1])];
}

// A line code's day types; OASA's null: none
/** @param {unknown} body @param {string} what @returns {DayType[]} */
export const dayTypesOf = (body, what) => list(body ?? [], what)
    .map(d => ({ code: text(d.sdc_code), el: text(d.sdc_descr), en: text(d.sdc_descr_eng) }))
    .filter(d => d.code);

// Each line code's master line, which the schedule calls take too
/** @param {unknown} body @returns {Map<string, string>} */
const mastersOf = body => new Map(list(body, 'the master lines')
    .map(l => /** @type {[string, string]} */ ([text(l.line_code), text(l.ml_code)]))
    .filter(([code, master]) => code && master));

// Today's schedule → the day type most of its trips have, or null
/** @param {unknown} body @returns {string | null} */
export function dayOf(body) {
    /** @type {Map<string, number>} */
    const count = new Map();
    for (const round of rounds(body, 'today\'s day type')) {
        const day = text(round.sdc_code);
        if (day) count.set(day, (count.get(day) ?? 0) + 1);
    }
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * The line codes whose schedules are due tonight: the daily line's if never
 * fetched (today's day type needs its day types), then the others never
 * fetched, then those over a week old, oldest first; a seventh of all at most.
 * @param {string[]} codes @param {Record<string, CodeSchedules>} kept @param {string | null} dailyCode @param {number} now
 */
export function dueTonight(codes, kept, dailyCode, now) {
    /** @param {string} code */
    const age = code => now - Date.parse(kept[code].at);
    const missing = codes.filter(code => !kept[code]);
    const old = codes.filter(code => kept[code] && age(code) > SCHEDULE_MAX_AGE_MS).sort((a, b) => age(b) - age(a));
    const first = dailyCode && missing.includes(dailyCode) ? [dailyCode] : [];
    return [...new Set([...first, ...missing, ...old])].slice(0, Math.ceil(codes.length / NIGHTS));
}

/**
 * Fetch tonight's schedules, keeping `previous` ones not due.
 * codes: every line code of today's network; dailyCode: DAILY_LINE's;
 * today: 'YYYY-MM-DD' (Athens). saved(code, entry): called with each line
 * code's schedules as they arrive. progress: filled in as it goes
 * ({ codes: { done, total }, requests }).
 * @param {{ request: Request, codes: string[], dailyCode: string | null, today: string, previous?: Pick<Schedules, 'codes' | 'today'> | null,
 *   now?: () => number, sleep?: (ms: number) => Promise<void>, log?: (message: string) => void,
 *   saved?: (code: string, entry: CodeSchedules) => void, progress?: Progress }} options
 * @returns {Promise<{ schedules: Schedules, requests: number }>}
 */
export async function fetchSchedules({ request, codes, dailyCode, today, previous = null, now = Date.now, sleep = realSleep, log = console.log, saved = () => {}, progress = {} }) {
    const { ask, requests } = asker({ request, sleep, log, progress });
    const kept = previous?.codes ?? {};
    // A second after the network's last request
    await sleep(PACE_MS);

    // Today's day type, once a day
    let todays = previous?.today?.date === today ? previous.today : null;
    if (!todays && dailyCode) {
        const day = await ask('getDailySchedule', { line_code: dailyCode }, 'today\'s day type', dayOf);
        todays = day ? { date: today, code: dailyCode, day } : null;
    }

    const due = dueTonight(codes, kept, dailyCode, now());
    /** @type {Record<string, CodeSchedules>} */
    const schedules = {};
    for (const code of codes) if (kept[code]) schedules[code] = kept[code];
    progress.codes = { done: 0, total: due.length };
    if (due.length) {
        const masters = await ask('webGetLinesWithMLInfo', '', 'the master lines', mastersOf);
        for (const code of due) {
            const master = masters.get(code);
            /** @type {CodeSchedules} */
            const entry = { at: new Date(now()).toISOString(), days: [], trips: {} };
            // One OASA doesn't list with a master line has no schedule to ask for: not again until next week
            if (master) {
                entry.days = await ask('getScheduleDaysMasterline', code, `line code ${code}'s day types`, body => dayTypesOf(body, `line code ${code}'s day types`));
                for (const day of entry.days) {
                    const what = `line code ${code}'s schedule for day type ${day.code}`;
                    entry.trips[day.code] = await ask('getSchedLines', { p1: master, p2: day.code, p3: code }, what, body => tripsOf(body, code, what));
                }
            }
            schedules[code] = entry;
            saved(code, entry);
            progress.codes.done++;
        }
    }
    return { schedules: { fetched: new Date(now()).toISOString(), today: todays, codes: schedules }, requests: requests() };
}

/**
 * The schedules for this build: the kept ones if fetched in the last
 * SCHEDULES_MAX_AGE_MS (or the build is offline, or has no way to ask OASA,
 * or no network to know the line codes from), otherwise tonight's fetched now
 * and kept. A failed fetch falls back on the kept ones, and the line codes it
 * got are used by the next fetch.
 * today: 'YYYY-MM-DD', Athens'.
 * → { schedules (or null: never fetched), error? }
 * @param {{ rawDir: string, network: import('./oasa-network.js').Network | null, today: string, request?: Request | null, offline?: boolean,
 *   now?: () => number, sleep?: (ms: number) => Promise<void>, log?: (message: string) => void }} options
 * @returns {Promise<{ schedules: Schedules | null, error?: string }>}
 */
export async function liveSchedules({ rawDir, network, today, request, offline = false, now = Date.now, sleep = realSleep, log = console.log }) {
    const file = join(rawDir, 'oasa', 'schedules.json');
    const progressFile = join(rawDir, 'oasa', 'schedules-progress.jsonl');
    /** @type {Schedules | null} */
    const previous = readJson(file);
    const fresh = previous && now() - Date.parse(previous.fetched) < SCHEDULES_MAX_AGE_MS;
    if (fresh || offline || !request || !network) return previous ? { schedules: previous } : { schedules: null, error: 'not fetched yet' };
    const started = now();
    // What the last fetch got before it stopped counts as kept, being newer
    /** @type {Record<string, CodeSchedules>} */
    const savedCodes = readProgress(progressFile, entry => Array.isArray(entry.days) && typeof entry.trips === 'object');
    const resumed = Object.keys(savedCodes).length;
    if (resumed) log(`[data] Fetching bus schedules from OASA, with ${resumed} line code(s) saved by the last try`);
    const kept = { today: previous?.today ?? null, codes: { ...previous?.codes, ...savedCodes } };
    mkdirSync(join(rawDir, 'oasa'), { recursive: true });
    /** @type {Progress} */
    const progress = {};
    const seconds = () => Math.round((now() - started) / 1000);
    /** @param {boolean} ok @param {string} [error] */
    const record = (ok, error) => writeFileAtomic(lastSchedulesFile(rawDir), JSON.stringify({ at: new Date(started).toISOString(), ok, seconds: seconds(), ...(error ? { error } : {}), ...progress }));
    try {
        const { schedules, requests } = await fetchSchedules({
            request: counting(request, rawDir, 'schedules', now), previous: kept, now, sleep, log, progress, today,
            codes: network.lines.map(l => l.code),
            dailyCode: network.lines.find(l => l.line === DAILY_LINE)?.code ?? null,
            saved: (code, entry) => appendFileSync(progressFile, `${JSON.stringify({ code, ...entry })}\n`),
        });
        writeFileAtomic(file, JSON.stringify(schedules));
        rmSync(progressFile, { force: true });
        record(true);
        log(`[data] Fetched bus schedules from OASA: ${progress.codes?.total ?? 0} line code(s), ${requests} requests in ${seconds()} s`);
        return { schedules };
    } catch (err) {
        record(false, messageOf(err));
        log(`[data] Couldn't fetch bus schedules from OASA (${messageOf(err)}) after ${seconds()} s; ${progress.codes?.done ?? 0} line code(s) saved for the next try${previous ? ` — using the schedules from ${previous.fetched}` : ''}`);
        return previous ? { schedules: previous } : { schedules: null, error: messageOf(err) };
    }
}
