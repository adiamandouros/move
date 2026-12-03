import { html } from './html.js';
import { latinName } from './text.js';

// How Wayhop names a line: every time a page names one, it shows its pill or
// plate (DESIGN.md, "Lines and stations"), built here, in the browser and on
// the server alike. Three sizes, each in em so it grows with the text:
//   's'  in lists: station suggestions, the stations by line, a stop's lines
//   'm'  in sentences, arrival rows and tables
//   'l'  in the headers of leg cards, station sections and bus stops
// test/lines.test.js checks no page shows a line's name without them.

/** @typedef {'s' | 'm' | 'l'} PillSize */

// A metro or tram line: a round pill in its colour. id is the line's key in
// rail.json or tram.json ('M1'), name what it says. The colours are classes
// in style.css (.line-m1), so no page needs inline styles;
// test/accessibility.test.js keeps them the same as data/curated/'s, and
// readable.
/** @param {string} id @param {string} name @param {PillSize} [size] */
export function linePill(id, name, size = 'm') {
    return html`<span class="line-pill pill-${size} line-${id.toLowerCase()}">${name}</span>`;
}

// A bus line's number: a neutral plate with square corners, as buses have no
// colours of their own. label: words before the number for screen readers
// only ("Line"), where the number alone wouldn't say what it is.
/** @param {string} number @param {PillSize} [size] @param {string} [label] */
export function busPlate(number, size = 'm', label = '') {
    return html`<span class="bus-plate pill-${size}">${label && html`<span class="sr-only">${label} </span>`}${number}</span>`;
}

// A bus line's page (decision 86): /buses/040, the number in Latin letters
// as stop names are (latinName), so the Χ95's is /buses/x95. lineSlug takes
// a number however it's typed: 'Χ95', 'χ95', 'x95' and 'X 95' are all 'x95'.
export const BUS_LINES_PATH = '/buses';
/** @param {string} line */
export const lineSlug = line => latinName(line.toUpperCase()).toLowerCase().replace(/\s+/g, '');
// dir: the other direction (1), which a starred line keeps; 0 is the page's own
/** @param {string} line @param {number} [dir] */
export const linePath = (line, dir = 0) => `${BUS_LINES_PATH}/${encodeURIComponent(lineSlug(line))}${dir ? `?dir=${dir}` : ''}`;

// Several, with a space between them: "change to [M2] [M3]" (and a comma
// for screen readers, "M2, M3")
/** @param {import('./html.js').Html[]} pills */
export const pillList = pills => html`${pills.map((pill, i) => html`${i ? html`<span class="sr-only">,</span> ` : ''}${pill}`)}`;

// A station's sign, as in the stations: an off-white panel with a line's
// colour on its top edge and, at a station on two lines, the other's on its
// bottom edge. Only metro lines have edges. M1 goes on the bottom, as the
// real signs have it (Piraeus, Omonia, Attiki, Monastiraki: M3 or M2
// above, M1 below); otherwise the lower number on top (Syntagma: M2 above,
// M3 below). name: in the page's language only. A label,
// never a link: 'm' for the direction of travel beside a large pill, 'l' as
// a station page's title.
/** @param {string} name @param {string[]} lines @param {'m' | 'l'} [size] */
export function stationSign(name, lines, size = 'm') {
    const metro = lines.filter(id => /^M\d+$/.test(id)).sort();
    const [top, bottom] = (metro.length > 1 && metro[0] === 'M1' ? [...metro.slice(1), 'M1'] : metro).map(id => id.toLowerCase());
    return html`<span class="station-sign sign-${size}${top ? ` sign-top-${top}` : ''}${bottom ? ` sign-bottom-${bottom}` : ''}">${name}</span>`;
}

// A metro station's way out, as its sign in the station says it: a station
// sign with a grey top edge in place of a line's colour (decision 68).
// name: the exit's, in the page's language only. A label, never a link.
/** @param {string} name @param {'m' | 'l'} [size] */
export const exitSign = (name, size = 'm') => html`<span class="station-sign exit-sign sign-${size}">${name}</span>`;
