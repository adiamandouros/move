import { createHash } from 'crypto';
import { readJson, writeFileAtomic } from '../files.js';

// When each page last changed, for the sitemap's <lastmod> (decision 85):
// the day its title, description or content last changed, as search engines
// read them. Not the layout around it (the navigation, the scripts'
// versions, the ads), which would change every page at once, nor what
// changes by itself every day (a page's steadyContent leaves it out: the
// suburban stations' rows by date). A pass over every page (index.js,
// datePages) keeps nothing but each one's fingerprint and its date, by its
// address in its language (data/local/page-dates.json):
//   { "/el/subway/stations/syntagma": ["Xq3…", "2026-12-01"], … }

// A page's fingerprint, from its title, description and content
/** @param {string[]} parts */
export const fingerprint = parts => createHash('sha256').update(parts.join('\0')).digest('base64url').slice(0, 16);

/** @typedef {Record<string, [string, string]>} Dates address in its language → [fingerprint, Athens' date] */

// The dates after a pass: a page with the same fingerprint keeps its date, a
// changed or new one gets today's, and one that's gone is dropped
/** @param {Dates} previous @param {Record<string, string>} fingerprints address → fingerprint @param {string} today YYYY-MM-DD @returns {Dates} */
export function nextDates(previous, fingerprints, today) {
    return Object.fromEntries(Object.entries(fingerprints).map(([path, print]) => {
        const before = Object.hasOwn(previous, path) ? previous[path] : null;
        return [path, before?.[0] === print ? before : [print, today]];
    }));
}

// The dates, kept in `file` (null: in memory only, as in tests). A missing or
// broken file starts again: the next pass dates every page that day.
/** @param {string | null} file */
export function pageDates(file) {
    let dates = valid(file ? readJson(file) : null);
    return {
        // After a pass; the file is written only when something changed
        /** @param {Record<string, string>} fingerprints @param {string} today */
        update(fingerprints, today) {
            const next = nextDates(dates, fingerprints, today);
            if (JSON.stringify(next) === JSON.stringify(dates)) return;
            dates = next;
            if (file) writeFileAtomic(file, `${JSON.stringify(dates)}\n`);
        },
        // When a page (its address in its language) last changed, if known
        /** @param {string} path @returns {string | undefined} */
        lastmod: path => Object.hasOwn(dates, path) ? dates[path][1] : undefined,
    };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// What's usable of the file: each address with a fingerprint and a date
/** @param {unknown} json @returns {Dates} */
function valid(json) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) return {};
    return Object.fromEntries(Object.entries(json).flatMap(([path, entry]) =>
        Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && typeof entry[1] === 'string' && DATE.test(entry[1])
            ? [[path, /** @type {[string, string]} */ ([entry[0], entry[1]])]] : []));
}
