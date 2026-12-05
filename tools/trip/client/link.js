import { localName } from '/js/core/html.js';
import { LINK_PARAMS, sharedEnd } from '/js/core/trip-link.js';
import { stationByKey } from '/tools/subway/network.js';

// A link to the Trip page that says where to go, where from, or both
// (/js/core/trip-link.js, decision 88): a station by its key, as Home's
// starred stations link (decision 81), or a point with its name, as a bus
// line page's "Trip from here" does. Each end it names is set as if picked
// from the list, My location off when From is; the link is then taken out
// of the address, so the trip is kept as any other (kept.js) and opening
// the page again doesn't set it over what was typed since. A place shared
// from another app comes after # (decision 89), and goes the same way. No
// DOM, so it's tested in Node; main.js follows.

/** @typedef {import('./picker.js').Found} Found */

// The address without the link or the place shared, the rest kept (?trace)
/** @param {string} href @returns {string} */
export function withoutLink(href) {
    const address = new URL(href);
    for (const param of LINK_PARAMS) address.searchParams.delete(param);
    const hash = sharedEnd(address.hash) === undefined ? address.hash : '';
    return `${address.pathname}${address.search}${hash}`;
}

// The place as address search would have found it, so it's chosen, shown
// and kept as one picked from the list: a station by the page's language,
// a point by the link's name (a station's, when a share says it's one, is
// then that station, as one picked). Null for a key rail.json and
// trains.json don't know (trains: null while it isn't in)
/**
 * @param {import('../../../types/data.js').Rail} rail @param {import('../../../types/data.js').Trains | null} trains
 * @param {import('/js/core/trip-link.js').LinkedEnd & { kind?: import('/js/core/trip-link.js').SharedKind }} linked
 * @param {'el' | 'en'} lang @returns {Found | null}
 */
export function linkedPlace(rail, trains, linked, lang) {
    const base = { town: '', type: /** @type {const} */ ('place'), lineNames: [], n: null, numbers: 0, kind: /** @type {const} */ ('place') };
    if (!('key' in linked)) return { name: linked.name, ...base, ...linked.kind && { placeKind: linked.kind }, lat: linked.lat, lng: linked.lng };
    const station = stationByKey(rail, trains, linked.key);
    if (!station) return null;
    const [lat, lng] = station.coords;
    return { name: localName(station.name, lang), ...base, placeKind: station.kind, lat, lng };
}
