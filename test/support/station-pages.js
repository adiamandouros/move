import { loadConfig } from '../../server/config.js';
import { renderPages } from '../../server/pages/index.js';
import { loadTools } from '../../server/pages/registry.js';
import { suburbanStationPage, tramStopPage } from '../../server/pages/network-stations.js';
import { stationPage } from '../../server/pages/stations.js';

// A station page of any network as a reader gets it: drawn in a language,
// then read back by its parts. The tests of what the pages say go through
// here, not through the views behind them, so that how the pages are built
// can change and the tests still say what a reader sees. No id: the
// network's index.

const tools = loadTools();
const { renderPage } = renderPages(tools, loadConfig({}));

/**
 * @typedef {{ rail: any, trains?: any, busStops?: any, today?: string, origin?: string }} StationData
 * @param {'metro' | 'tram' | 'suburban'} network @param {string | null} id @param {StationData} data
 */
export function stationPageOf(network, id, { rail, trains = null, busStops = null, today, origin = '' }) {
    if (network === 'tram') return tramStopPage(rail, id, { tools, origin, trains, busStops });
    if (network === 'suburban') return suburbanStationPage(rail, trains, id, { tools, origin, today, busStops });
    return stationPage(rail, id, { tools, origin, trains, busStops });
}

// What a reader sees of a piece of HTML (Handlebars writes ' as &#x27;, html`` as &#39;)
/** @param {unknown} html */
export const text = html => String(html).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// The page's <main>, drawn
/** @param {'metro' | 'tram' | 'suburban'} network @param {string | null} id @param {'en' | 'el'} lang @param {StationData} data */
export const drawn = (network, id, lang, data) => renderPage(stationPageOf(network, id, data), lang).match(/<main[\s\S]*<\/main>/)?.[0] ?? '';

// Each <li> of the list with this class, as HTML
/** @param {string} html @param {string} name */
const items = (html, name) => [...(html.match(new RegExp(`<ul class="[^"]*\\b${name}\\b[^"]*">([\\s\\S]*?)</ul>`))?.[1] ?? '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(([, li]) => li);

// The changes: each one's text, its symbol and its HTML
/** @param {string} html */
export const changes = html => items(html, 'station-changes').map(li => ({ text: text(li), symbol: /#([\w-]+)"/.exec(li)?.[1], html: li }));

// A card per direction leaving: its heading, the lines under it (stations
// either side, step-free), the times table's rows and what's under the table
/** @param {string} html */
export const directionCards = html => html.split(/<div class="card result-card station-direction"/).slice(1).map(card => ({
    title: text(card.match(/<h2[\s\S]*?<\/h2>/)?.[0]),
    neighbours: items(card, 'station-neighbours').map(text),
    caption: text(card.match(/<caption[^>]*>([\s\S]*?)<\/caption>/)?.[1] ?? ''),
    rows: [...card.matchAll(/<tr><th scope="row">([\s\S]*?)<\/th>([\s\S]*?)<\/tr>/g)].map(([, days, cells]) => [text(days), ...[...cells.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(([, cell]) => text(cell))]),
    others: [...(card.split('</table>')[1] ?? '').matchAll(/<p class="small mt-2 mb-0">([\s\S]*?)<\/p>/g)].map(([, p]) => text(p)),
    html: card,
}));
