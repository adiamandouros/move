/** @typedef {import('../../types/data.js').Rail} Rail */
/** @typedef {import('../../types/data.js').Trains} Trains */
/** @typedef {import('../../types/data.js').BusStops} BusStops */
import { distanceMeters } from '../../public/js/core/geo.js';
import { html } from '../../public/js/core/html.js';
import { busPlate, linePath, pillList } from '../../public/js/core/lines.js';
import { STATION_PAGES } from '../../public/js/core/metro.js';

// Which bus stops are near which stations, one rule both ways (decision 86):
// a bus line's page names the metro and suburban railway stations its stops
// are near ("Change to", bus-lines.js), and a station's page, the tram's
// stops' too, the bus lines that stop near it ("Buses here", stations.js
// and network-stations.js).

// A stop this near a station, or one of its ways in, is near it: about 3'
// on foot
export const NEAR_METRES = 200;

/**
 * A metro or suburban railway station, where a bus stop can be near it:
 * its own place and its ways in
 * @typedef {{ href: string, name: import('../../types/data.js').Names, lines: string[], lineNames: Record<string, string>, points: [number, number][] }} Place
 */

/** @param {Rail | null} rail @param {Trains | null} trains @returns {Place[]} */
export function stationPlaces(rail, trains) {
    /** @type {Place[]} */
    const places = Object.entries(rail?.stations ?? {}).map(([id, station]) => ({
        href: `${STATION_PAGES.metro}/${id}`,
        name: station.name,
        lines: station.lines,
        lineNames: Object.fromEntries(station.lines.map(line => [line, rail?.lines[line]?.name ?? line])),
        points: stationPoints(station),
    }));
    // The railway's lines by station, from its trains (A1-A4)
    /** @type {Record<string, Set<string>>} */
    const linesAt = {};
    for (const day of Object.values(trains?.dates ?? {})) {
        for (const train of day) for (const id of train.stops) (linesAt[id] ??= new Set()).add(train.line);
    }
    for (const [id, [lat, lng, el, en]] of Object.entries(trains?.stations ?? {})) {
        const lines = [...linesAt[id] ?? []].sort();
        places.push({ href: `${STATION_PAGES.suburban}/${id}`, name: { el, en: en || el }, lines, lineNames: Object.fromEntries(lines.map(line => [line, trains?.lines?.[line]?.name ?? line])), points: [[lat, lng]] });
    }
    return places;
}

// A metro station's place and its ways in
/** @param {{ coords: [number, number], exits?: { at: [number, number] }[] }} station @returns {[number, number][]} */
export const stationPoints = station => [station.coords, ...(station.exits ?? []).map(exit => exit.at)];

// How near a stop is to the nearest of a station's points, in metres
/** @param {[number, number][]} points @param {number} lat @param {number} lng */
const metresTo = (points, lat, lng) => Math.min(...points.map(([a, b]) => distanceMeters(lat, lng, a, b)));

// The stations a stop is near, nearest first
/** @param {Place[]} places @param {{ lat: number, lng: number }} stop @returns {Place[]} */
export function nearStop(places, { lat, lng }) {
    return places
        .map(place => ({ place, metres: metresTo(place.points, lat, lng) }))
        .filter(({ metres }) => metres <= NEAR_METRES)
        .sort((a, b) => a.metres - b.metres)
        .map(({ place }) => place);
}

// The bus lines with a stop near a station's points (bus-stops.json's
// lines at each stop), in number order; none without the bus stops
/** @param {[number, number][]} points @param {BusStops | null} stops @returns {string[]} */
export function busesNear(points, stops) {
    if (!stops) return [];
    const at = Object.fromEntries(stops.fields.map((field, i) => [field, i]));
    /** @type {Set<string>} */
    const lines = new Set();
    for (const row of stops.stops) {
        if (metresTo(points, /** @type {number} */ (row[at.lat]), /** @type {number} */ (row[at.lng])) > NEAR_METRES) continue;
        for (const line of /** @type {string[]} */ (row[at.lines])) lines.add(line);
    }
    return [...lines].sort((a, b) => a.localeCompare(b, 'el', { numeric: true }));
}

// A station page's "Buses here": each line's plate, a link to its page; null with none
/** @param {[number, number][]} points @param {BusStops | null} stops */
export function busesHere(points, stops) {
    const lines = busesNear(points, stops);
    return lines.length ? pillList(lines.map(line => html`<a class="plate-link" href="${linePath(line)}">${busPlate(line)}</a>`)) : null;
}
