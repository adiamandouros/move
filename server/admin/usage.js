import { answerTime, answerTimeText, BUSY_WAITS_MS, KEEP_DAYS, secondsText, STOPS_KEPT_FRESH, total, visitorsDropped } from '../oasa/usage.js';

// How far ahead OASA predicts is shown over this many of the newest days
const HORIZON_DAYS = 7;
// The tables by day show this many of the newest days, unless all are asked for
const SHOWN_DAYS = 10;

// The days of OASA's usage (server/oasa/usage.js) as /admin/usage shows them
// (admin/usage.hbs), newest first: what Wayhop asked for each day, how each
// route to OASA answered (and how much of it was the Trip page's), how far
// ahead OASA predicts, per line, the suburban railway's live times, and the
// pages opened by browser language. The tables by day show the newest
// SHOWN_DAYS of the KEEP_DAYS kept, or all of them with `all`.

/** @typedef {import('../oasa/usage.js').Summary} Day */
/** @param {number} part @param {number} whole */
const share = (part, whole) => whole ? `${Math.round(100 * part / whole)}%` : '–';
// A count a day from before it was counted doesn't have: '–'
/** @param {number | undefined | null} n */
const known = n => n ?? '–';
// Answers by where they came from: asked of OASA, and the share from the cache
/** @param {{ answers: Record<string, number> } | undefined} by */
const asked = by => by ? by.answers.oasa : '–';
/** @param {{ answers: Record<string, number> } | undefined} by */
const cached = by => by ? share(by.answers.cache, total(by.answers)) : '–';

// "What Wayhop asked for": its columns, each a heading and the day's value
/** @type {[string, (d: Day) => string | number][]} */
const ASKED = [
    ['Requests', d => total(d.requests)],
    ['First looks at a stop', d => d.requests['arrivals-new']],
    ['Refreshes', d => d.requests['arrivals-refresh']],
    ['Route names', d => d.requests['route-names']],
    ['Route tests', d => d.requests['route-test']],
    ['Nightly bus network', d => known(d.network)],
    ['Nightly bus schedules', d => known(d.schedules)],
    ['Stop answers from the cache', d => share(d.answers.cache, total(d.answers))],
    ['Different stops', d => d.stops],
    ['Most stops in one minute', d => d.peaks.stops],
    ['Longest wait for a slot', d => secondsText(d.peaks.waitMs)],
    [`Minutes waiting over ${BUSY_WAITS_MS.map(secondsText).join(' / ')}`, d => BUSY_WAITS_MS.map(ms => d.busyMinutes[ms] ?? 0).join(' / ')],
    ['Dropped', d => visitorsDropped(d.dropped) ? `${visitorsDropped(d.dropped)} (in ${d.dropMinutes} min)` : 0],
    ['Refused, every route resting', d => d.paused],
    ['Refused, visitor over their share', d => d.limited],
    ['Trip page searches', d => known(d.plans?.searches)],
    ['Trip page re-plans from where the rider moved', d => known(d.plans?.moved)],
    ['Trip page stops asked for the rider\'s own ride', d => known(d.plans?.ride)],
    ['Trip page stops asked for the other ways', d => known(d.plans?.other)],
    ['Trip page stops checked as another way is taken', d => known(d.plans?.take)],
    ['Trip page stops asked of OASA', d => asked(d.plans)],
    ['Asked of OASA per Trip page search', d => d.plans?.searches ? (d.plans.answers.oasa / d.plans.searches).toFixed(1) : '–'],
    ['Trip page bus positions asked of OASA', d => d.busPositions ? d.requests['bus-positions'] ?? 0 : '–'],
    ['Trip page bus positions from the cache', d => cached(d.busPositions)],
    ['Home stops asked of OASA', d => asked(d.home)],
    ['Home stop answers from the cache', d => cached(d.home)],
    ['Line page stops asked of OASA', d => asked(d.line)],
    ['Line page stop answers from the cache', d => cached(d.line)],
    ['Collector requests', d => known(d.requests.collector)],
    ['Collector turns skipped', d => known(d.dropped.collector)],
    ['Buses seen passing', d => known(d.passes)],
];

/** @param {Record<string, Day>} days @param {{ all?: boolean }} [options] */
export function usageView(days, { all = false } = {}) {
    const kept = Object.keys(days).sort().reverse();
    const dates = all ? kept : kept.slice(0, SHOWN_DAYS);
    const week = kept.slice(0, HORIZON_DAYS);
    const lines = [...new Set(week.flatMap(date => Object.keys(days[date].horizon ?? {})))]
        .sort((a, b) => a.localeCompare(b, 'el', { numeric: true }));
    return {
        keepDays: KEEP_DAYS,
        stopsKeptFresh: STOPS_KEPT_FRESH,
        shownDays: SHOWN_DAYS,
        // How many days are kept, when more than the newest are shown
        moreDays: !all && kept.length > SHOWN_DAYS ? kept.length : 0,
        all: all && kept.length > SHOWN_DAYS,
        askedColumns: ASKED.map(([heading]) => heading),
        asked: dates.map(date => ({ date, cells: ASKED.map(([, value]) => value(days[date])) })),
        answered: dates.flatMap(date => Object.entries(days[date].routes).map(([route, r]) => ({
            date,
            route,
            ok: r.ok,
            failed: r.failed,
            half: answerTimeText(answerTime(r.ms, 0.5)),
            most: answerTimeText(answerTime(r.ms, 0.95)),
            downMinutes: r.downMinutes,
        }))),
        horizonDays: HORIZON_DAYS,
        // Per line: the most minutes ahead in those days, and on the median day
        horizon: lines.map(line => {
            const daily = week.map(date => days[date].horizon?.[line]).filter(n => n !== undefined).sort((a, b) => a - b);
            return { line, most: daily.at(-1), typical: daily[Math.floor((daily.length - 1) / 2)], days: daily.length };
        }),
        // The suburban railway's live times (server/railway/), on the days they were asked for
        trains: dates.filter(date => days[date].trains?.asked || days[date].trains?.looks).map(date => {
            const { asked, looks, failed, bytes } = days[date].trains;
            return { date, asked, looks, failed, mb: (bytes / 1_048_576).toFixed(1) };
        }),
        // (days kept before the pages were counted have none)
        pages: dates.filter(date => days[date].pages).map(date => {
            const { asked, served } = days[date].pages;
            return {
                date,
                opened: total(served),
                en: served.en ?? 0,
                el: served.el ?? 0,
                // Most asked first: "el 120, en 40, de 3, none 12"
                asked: Object.entries(asked).sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).map(([lang, n]) => `${lang} ${n}`).join(', ') || '–',
            };
        }),
    };
}
