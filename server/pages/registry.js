import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { STASY_LIFTS_PAGE, STATION_PAGES } from '../../public/js/core/metro.js';
import { loadConfig } from '../config.js';
import { LANGS, stringGetter, withFares } from './i18n.js';
import { airportRailway } from './airport-railway.js';
import { fares } from './fares.js';
import { lastTrains } from './last-trains.js';
import { appData } from './seo.js';
import { view } from './templates.js';

// Every page of the site. Each one is at its path in English and under /el
// in Greek, and is rendered in both languages at startup (index.js), in the
// layout (layout.js). Page fields:
//   path          the English address
//   title         strings key of its title
//   description   strings key of its description in search results
//   values        lang → the values for {name} placeholders in both
//   index         false keeps it out of search results and the sitemap
//   content       (lang, strings) → the HTML inside <main>, from its view;
//                 strings: STRINGS in its language, for {{t}}
//   steadyContent the same without what changes by itself every day, for the
//                 sitemap's dates (page-dates.js; the suburban stations')
//   send          the strings its scripts use, by the start of their keys
//                 ('trip' sends trip.*), beside the shared ones (layout.js)
//   scripts       browser modules to load
//   structuredData  (lang, s) → its schema.org data, for <head> (seo.js)
//   active        the tool whose navigation entry is highlighted
//   ad            where it has an ad slot (server/ads.js)
//   rail          true when it's drawn from rail.json, so it's drawn again
//                 when that changes (index.js)
//   readyBuses    true to fetch the Trip page's buses.json in the background
//                 (/js/core/ready-buses.js, decision 39)
//
// Pages that aren't in this list, of the same shape:
//   - the station pages (STATION_PATHS), built on request from rail.json (stations.js, stationPage)
//   - the 404 page (NOT_FOUND), rendered for the address that wasn't found
//   - the error page (SERVER_ERROR), for an address whose answer failed
//   - the admin pages (server/admin/), private and in English only

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** @param {string} file */
const readJson = file => JSON.parse(readFileSync(join(ROOT, file), 'utf8'));

/** @typedef {import('../../types/pages.js').Page} Page */
/** @typedef {Page & { path: string }} SitePage a page of the list: each has its address */

// ── Tools ───────────────────────────────────────────────────────────────────

// The tools: the pages in the navigation, in its order, each at /<id>. Each
// is a folder tools/<id>/ (see tools/README.md): its view (page.hbs), its
// strings (strings.json, its names among them: tool.<id>.title…) and its
// browser files (client/, served at /tools/<id>/, main.js its script).
//   icon        Bootstrap icon name, without bi- (server/pages/icons.js)
//   offline     kept for offline use (sw.js), with its browser files, those
//               of the tools in `cached` and the data files in `precache`
//               (best-effort: a missing one doesn't break the cache)
//   send        the strings its scripts use, by the start of their keys:
//               its own, and the Trip page the Subway page's for its leg
//               cards (decision 46) and the Buses page's for its stop rows (48)
//   readyBuses  fetches the Trip page's buses.json in the background once
//               loaded (/js/core/ready-buses.js, decision 39); not on pages people only read
//   ad          where it has an ad slot (server/ads.js)
/** @type {import('../../types/pages.js').Tool[]} */
export const TOOLS = [
    { id: 'trip', icon: 'trip', offline: true, cached: ['subway', 'buses'], precache: ['/data/rail.json', '/data/trains.json', '/data/buses.json'], send: ['trip', 'subway', 'buses'] },
    { id: 'subway', icon: 'metro', offline: true, precache: ['/data/rail.json', '/data/trains.json'], readyBuses: true },
    { id: 'buses', icon: 'bus', readyBuses: true },
    { id: 'info', icon: 'info', offline: true, precache: ['/data/rail.json'], ad: 'info' },
].map(tool => ({ path: `/${tool.id}`, offline: false, cached: [], precache: [], send: [tool.id], ...tool }));

// The Info page's facts, typed by hand in tools/info/data.json: its fares
// (fares.js), the last trains its tables ask for (last-trains.js), the
// railway's trains to the airport (airport-railway.js), when each section
// was checked ({{> checked}}) and the rest its view shows
/** @type {import('../../types/pages.js').InfoData} */
export const INFO = readJson('tools/info/data.json');

// ── Strings ─────────────────────────────────────────────────────────────────

// Every string of the site, one table per language: the shell's, Home's, the
// station and bus line pages' (server/views/*.json) and each tool's
// (tools/<id>/strings.json). Each key starts with what it's for (trip.,
// stations.), and no two files have the same one. The prices they name are
// filled in from the Info page's fares (withFares).
const STRING_FILES = [...['strings', 'home', 'stations', 'bus-lines'].map(name => `server/views/${name}.json`), ...TOOLS.map(t => `tools/${t.id}/strings.json`)];
export const STRINGS = /** @type {Record<import('../../types/pages.js').Lang, Record<string, string>>} */ (Object.fromEntries(LANGS.map(lang =>
    [lang, withFares(Object.assign({}, ...STRING_FILES.map(file => readJson(file)[lang])), INFO.fares, lang)])));

// ── Pages ───────────────────────────────────────────────────────────────────

// config: the settings (server/config.js), for the ads and the contact
// address; without them (e.g. to list the paths), none. rail, trains:
// rail.json and trains.json as they are now, for the Info page
/**
 * @param {import('../../types/config.js').Config} [config]
 * @param {() => import('../../types/data.js').Rail | null} [rail]
 * @param {() => import('../../types/data.js').Trains | null} [trains]
 * @returns {SitePage[]}
 */
export function sitePages(config = loadConfig({}), rail = () => null, trains = () => null) {
    const ads = Boolean(config.adsense.client);
    // The Info page's values: its data.json, with its "lastTrains" rows'
    // times as `metro` (last-trains.js), its prices as the page shows them
    // as `prices` (fares.js) and the suburban railway's trains to the
    // airport from trains.json as `railway` (airport-railway.js)
    /** @param {import('../../types/pages.js').Lang} lang @param {Record<string, string>} strings */
    const info = (lang, strings) => ({
        ...INFO,
        metro: lastTrains(rail(), INFO.lastTrains, lang, stringGetter(strings, lang)),
        prices: fares(INFO.fares, lang),
        railway: airportRailway(trains(), INFO.airportRailway),
    });
    return [
        {
            path: '/',
            title: 'home.page-title',
            description: 'home.description',
            // "Near you" and the starred stations (decision 81), with the
            // Subway and Buses pages' strings, as it draws their trains and buses
            content: (lang, strings) => view('server/views/home.hbs')({}, { lang, strings }),
            structuredData: (lang, s) => appData(s('home.description'), lang, config.siteUrl),
            send: ['subway', 'buses', 'near'],
            scripts: ['/js/core/announcements.js', '/js/core/home.js', '/js/core/install.js'],
            readyBuses: true,
            active: 'home',
            ad: 'home',
        },
        {
            path: '/offline',
            title: 'offline.title',
            index: false,
            content: (lang, strings) => view('server/views/offline.hbs')({ tiles: TOOLS.filter(t => t.offline).map(toolTile) }, { lang, strings }),
        },
        // The tools: tools/<id>/ (see tools/README.md)
        ...TOOLS.map(/** @returns {SitePage} */ tool => ({
            path: tool.path,
            // In search results and the tab, worded the way people search
            title: `tool.${tool.id}.page-title`,
            description: `tool.${tool.id}.page-description`,
            content: (lang, strings) => view(`tools/${tool.id}/page.hbs`)(tool.id === 'info' ? info(lang, strings) : {}, { lang, strings }),
            send: tool.send,
            scripts: [`/tools/${tool.id}/main.js`],
            active: tool.id,
            ad: tool.ad,
            rail: tool.id === 'info',
            readyBuses: tool.readyBuses,
        })),
        ...TEXT_PAGES.map(/** @returns {SitePage} */ name => ({
            path: `/${name}`,
            title: `${name}.title`,
            // The privacy page has its own description once it describes ads
            description: `${name}.description${name === 'privacy' && ads ? '-ads' : ''}`,
            // The privacy and terms pages have parts for with and without ads,
            // the contact page shows CONTACT_EMAIL (the address OASA also sees)
            // when it's set, and the terms link to STASY's lift page
            content: (lang, strings) => view(`server/views/pages/${name}.${lang}.hbs`)({
                updated: UPDATED[name]?.[lang], email: config.contactEmail, ads, adClient: config.adsense.client ?? '', stasyLifts: STASY_LIFTS_PAGE[lang],
            }, { lang, strings }),
            // The privacy page's switch for sending metro and tram times (decision 84)
            ...name === 'privacy' && { scripts: ['/js/core/rider-choice.js'] },
        })),
    ];
}

/** @type {Page} */
export const NOT_FOUND = { title: 'notfound.title', index: false, content: (lang, strings) => view('server/views/notfound.hbs')({}, { lang, strings }) };

// When answering failed (server/errors.js)
/** @type {Page} */
export const SERVER_ERROR = { title: 'error.title', index: false, content: (lang, strings) => view('server/views/error.hbs')({}, { lang, strings }) };

// Every network's station pages (stations.js)
export const STATION_PATHS = Object.values(STATION_PAGES).flatMap(base => [base, `${base}/*`]);

// A link to a page as a tile (the home page's shortcuts, the offline page's
// tools that work offline): server/views/partials/tile.hbs
/** @param {import('../../types/pages.js').Tool} tool */
const toolTile = tool => ({ href: tool.path, tool: tool.id, iconName: tool.icon, titleKey: `tool.${tool.id}.title`, descriptionKey: `tool.${tool.id}.description` });


// ── Pages of text ───────────────────────────────────────────────────────────

// Written once per language: server/views/pages/<name>.<lang>.hbs
const TEXT_PAGES = ['about', 'privacy', 'terms', 'contact'];
// When the privacy and terms pages last changed in substance (shown on them)
/** @type {Partial<Record<string, import('../../types/data.js').Names>>} */
const UPDATED = {
    privacy: { en: '7 December 2026', el: '7 Δεκεμβρίου 2026' },
    terms: { en: '29 October 2026', el: '29 Οκτωβρίου 2026' },
};

// ── Facts checked by hand ───────────────────────────────────────────────────

// When the facts written on the Info page by hand were last checked: each
// section of its data.json "checked" ({{> checked}} shows it on the page),
// named by its heading, for /admin/diagnostics (factsChecks)
/** @returns {{ what: string, date: string }[]} */
export const checkedFacts = () => Object.entries(INFO.checked).map(([section, { date }]) => ({
    what: `${STRINGS.en['tool.info.title']}: ${STRINGS.en[`info.${section}`] ?? section}`,
    date,
}));
