import { latinName } from '../../public/js/core/text.js';
import { STOP_CODE } from './check-output.js';

// Build bus-stops.json and bus-lines.json from today's network, as OASA's live
// API gives it (oasa-network.js).
//
// bus-stops.json: every stop on a route today, so the browser can find stops
// near you or by name without calling OASA:
// {
//   schema,
//   fields: ['code', 'lat', 'lng', 'el', 'en', 'lines'],
//   stops:  [['10361', 37.97491, 23.73488, 'ΣΥΝΤΑΓΜΑ', 'SYNTAGMA', ['024', '035', …]], …]
// }
// `code` is the stop code the live API uses; `lines` every line whose routes
// call there today (night lines, short workings and diversions included).
// `en` is '' where the browser works it out from the Greek (latinName in
// /js/core/text.js): most of OASA's English names are just that, so only the
// others (about 1 in 20) take room in the file. One OASA has no English for
// is '' too, so it's shown in Latin letters as well.
//
// bus-lines.json: each line's stops in order, one list per direction:
// {
//   schema,
//   lines: [{ line: '040', name: { el, en },
//             directions: [{ to: { el: 'ΣΥΝΤΑΓΜΑ', en: 'SYNTAGMA' }, route: '3923', stops: ['…', …] }, …] }, …]
// }
// `route` is the OASA route the direction's stops are from: live arrivals
// carry it, so a bus's direction can be told. The bus trip finder used it
// (item 13); nothing reads it since that went (decision 39).
// Neither says when the network was fetched (meta.json's fingerprint does):
// a file that's the same as the night before stays as it was, so browsers
// keep their copy (publish in index.js).
//
// A line number can have several line codes (the Α10 and its short working
// "from Karavos"): its own is the one with the most routes (the lowest code
// if tied). Its directions are its routes there (type 1) and back (type 2):
// the plain one of each, not a variant with a note in brackets
// ("[22:00-06:00]") unless there's only that. A circular line has one.

// 3: `en` is '' where it's the Greek in Latin letters
const BUS_SCHEMA = 3;
// 3: each direction's `route`
const BUS_LINES_SCHEMA = 3;

const MIN_STOPS = 1000;

/** @typedef {import('./oasa-network.js').Network} Network */

/** @param {string} a @param {string} b */
const byNumber = (a, b) => a.localeCompare(b, 'el', { numeric: true });
/** @param {number} n */
const round = n => Math.round(n * 1e5) / 1e5;

// A stop's English name where it isn't its Greek one in Latin letters, else ''
/** @param {import('./oasa-network.js').NetworkStop} stop */
const ownEnglish = stop => stop.en && stop.en !== latinName(stop.el) ? stop.en : '';

// A day's network that can't be built from (never fetched): the build keeps the last files
/** @param {Network | null} network @returns {Network} */
function needNetwork(network) {
    if (!network) throw new Error('no bus network from OASA yet');
    return network;
}

/** @param {Network | null} network @returns {{ data: import('../../types/data.js').BusStops, warnings: string[] }} */
export function buildBusStops(network) {
    const { lines, routes, stops: routeStops } = needNetwork(network);
    /** @type {Map<string, string>} */
    const lineOf = new Map(lines.flatMap(l => (routes[l.code] ?? []).map(r => [r.code, l.line])));

    /** @type {Map<string, { stop: import('./oasa-network.js').NetworkStop, lines: Set<string> }>} */
    const stops = new Map();
    /** @type {Set<string>} */
    const badCodes = new Set();
    for (const [route, { stops: list }] of Object.entries(routeStops)) {
        for (const stop of list) {
            // The live times only take numeric codes
            if (!STOP_CODE.test(stop.code)) { badCodes.add(stop.code); continue; }
            let entry = stops.get(stop.code);
            if (!entry) stops.set(stop.code, entry = { stop, lines: new Set() });
            const line = lineOf.get(route);
            if (line !== undefined) entry.lines.add(line);
        }
    }
    /** @type {import('../../types/data.js').BusStops['stops']} */
    const rows = [...stops.values()]
        .filter(({ lines: served }) => served.size)
        .map(({ stop, lines: served }) => /** @type {[string, number, number, string, string, string[]]} */ ([stop.code, round(stop.lat), round(stop.lng), stop.el, ownEnglish(stop), [...served].sort(byNumber)]))
        .sort((a, b) => a[0].localeCompare(b[0]));
    if (rows.length < MIN_STOPS) throw new Error(`OASA's network has only ${rows.length} stops (expected at least ${MIN_STOPS})`);

    const warnings = badCodes.size ? [`${badCodes.size} bus stops have codes the live times can't use and were left out: ${[...badCodes].join(', ')}`] : [];
    return { data: { schema: BUS_SCHEMA, fields: ['code', 'lat', 'lng', 'el', 'en', 'lines'], stops: rows }, warnings };
}

// Where a route goes, from its name ("ΣΥΝΤΑΓΜΑ - ΠΕΙΡΑΙΑΣ [ΠΡΟΣΩΡΙΝΗ ΛΟΓΩ
// ΕΡΓΩΝ]" → "ΠΕΙΡΑΙΑΣ"): its last part, without notes in brackets
/** @param {string} name */
export function towardName(name) {
    return name.replace(/\s*\[[^\]]*\]/g, '').split(' - ').at(-1)?.trim() ?? '';
}

/** @param {import('./oasa-network.js').NetworkRoute} route */
const variant = route => /\[/.test(route.name.el);

/**
 * Each line number with its own code and its directions: the route there
 * (type 1) and back (type 2), as bus-lines.json has them, in number order.
 * The line pages' schedules (build-schedules.js) go by the same.
 * @param {Network} network
 * @returns {{ line: string, own: import('./oasa-network.js').NetworkLine, directions: { type: string, route: import('./oasa-network.js').NetworkRoute }[] }[]}
 */
export function lineDirections({ lines: codes, routes, stops }) {
    // Each line number's own code: the most routes, then the lowest code
    /** @type {Map<string, import('./oasa-network.js').NetworkLine>} */
    const own = new Map();
    for (const l of codes) {
        const best = own.get(l.line);
        /** @param {import('./oasa-network.js').NetworkLine} c */
        const count = c => (routes[c.code] ?? []).length;
        if (!count(l)) continue;
        if (!best || count(l) > count(best) || (count(l) === count(best) && Number(l.code) < Number(best.code))) own.set(l.line, l);
    }
    return [...own].map(([line, l]) => ({
        line, own: l,
        directions: ['1', '2'].flatMap(type => {
            const candidates = routes[l.code].filter(r => r.type === type && (stops[r.code]?.stops ?? []).length >= 2);
            const route = candidates.find(r => !variant(r)) ?? candidates[0];
            return route ? [{ type, route }] : [];
        }),
    })).filter(l => l.directions.length).sort((a, b) => byNumber(a.line, b.line));
}

/** @param {Network | null} network @returns {{ data: import('../../types/data.js').BusLines, warnings: string[] }} */
export function buildBusLines(network) {
    const { stops } = needNetwork(network);
    /** @type {import('../../types/data.js').BusLines['lines']} */
    const lines = lineDirections(/** @type {Network} */ (network)).map(({ line, own: l, directions }) => ({
        line, name: { el: l.name.el, en: l.name.en || l.name.el },
        directions: directions.map(({ route }) => ({
            to: { el: towardName(route.name.el), en: towardName(route.name.en) || towardName(route.name.el) },
            route: route.code,
            stops: stops[route.code].stops.map(s => s.code).filter(code => STOP_CODE.test(code)),
        })),
    }));
    if (!lines.length) throw new Error('OASA\'s network has no lines with stops');

    return { data: { schema: BUS_LINES_SCHEMA, lines }, warnings: [] };
}
