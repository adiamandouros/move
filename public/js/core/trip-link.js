// A link to the Trip page that says where to go, where from, or both
// (decision 88): each end a station by its key, as a star has it
// (/trip?to=syntagma), or a point with its name
// (/trip?from=37.94211,23.64674&from-name=ΠΕΙΡΑΙΑΣ). Made and read here, so
// both sides agree: Home's starred stations and a bus line page's "Trip
// from here" make one, and anyone else can; the Trip page reads it and takes
// it out of its address at once (tools/trip/client/link.js). No DOM, so the
// server uses it too.

// Attica, the area address search covers (scripts/places/fetch.js, GR-I:
// its places and streets lie within 35.87-38.34, 22.91-24.10), as a box; a
// point outside it is no place Wayhop plans for
export const AREA = { south: 35.8, north: 38.4, west: 22.8, east: 24.2 };
// Degrees to 5 decimals, about a metre
const DIGITS = 5;
// A name longer than this is cut: it only shows in a field
export const NAME_MAX = 100;
// What a link may say, in the address
export const LINK_PARAMS = ['from', 'from-name', 'to', 'to-name'];

/** @typedef {'from' | 'to'} End */
/**
 * An end as a link says it: a station by its key, or a point and its name
 * @typedef {{ key: string } | { lat: number, lng: number, name: string }} LinkedEnd
 */

// "lat,lng", with a space after the comma or not
const POINT = /^(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)$/;

/** @param {number} lat @param {number} lng */
const pointText = (lat, lng) => `${lat.toFixed(DIGITS)},${lng.toFixed(DIGITS)}`;

/** @param {number} lat @param {number} lng */
const inArea = (lat, lng) => lat >= AREA.south && lat <= AREA.north && lng >= AREA.west && lng <= AREA.east;

/**
 * The link, in English: localHref (in a page) or the server's localiseLinks
 * puts it in the page's language
 * @param {Partial<Record<End, LinkedEnd>>} ends @returns {string}
 */
export function tripLink(ends) {
    /** @type {string[]} */
    const params = [];
    for (const end of /** @type {End[]} */ (['from', 'to'])) {
        const place = ends[end];
        if (!place) continue;
        if ('key' in place) params.push(`${end}=${encodeURIComponent(place.key)}`);
        else params.push(`${end}=${pointText(place.lat, place.lng)}`, `${end}-name=${encodeURIComponent(place.name)}`);
    }
    return params.length ? `/trip?${params.join('&')}` : '/trip';
}

/**
 * What a link says of one end: undefined when it says nothing, null when it
 * names a point outside Attica, else the station's key or the point with
 * its name (its coordinates when it has none)
 * @param {string} search the address's ?… @param {End} end
 * @returns {LinkedEnd | null | undefined}
 */
export function linkedEnd(search, end) {
    const params = new URLSearchParams(search);
    const value = params.get(end)?.trim();
    if (!value) return undefined;
    const point = POINT.exec(value);
    if (!point) return { key: value };
    const [lat, lng] = [Number(point[1]), Number(point[2])];
    if (!inArea(lat, lng)) return null;
    const name = (params.get(`${end}-name`) ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
    return { lat, lng, name: name || pointText(lat, lng).replace(',', ', ') };
}
