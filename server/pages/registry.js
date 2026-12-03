import { existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { STASY_LIFTS_PAGE, STATION_PAGES } from '../../public/js/core/metro.js';
import { loadConfig } from '../config.js';
import { mergeStrings, SHELL_STRINGS, stringGetter, toolNames } from './i18n.js';
import { airportRailway } from './airport-railway.js';
import { fares } from './fares.js';
import { lastTrains } from './last-trains.js';
import { appData } from './seo.js';
import { STATION_STRINGS } from './stations.js';
import { LINE_STRINGS } from './bus-lines.js';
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
//                 strings: the page's, for {{t}}
//   steadyContent the same without what changes by itself every day, for the
//                 sitemap's dates (page-dates.js; the suburban stations')
//   strings       its own strings ({ en, el }), for its view and its scripts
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

const ROOT      = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOLS_DIR = join(ROOT, 'tools');
// Home's own strings, for its view and its script (public/js/core/home.js)
const HOME_STRINGS = JSON.parse(readFileSync(join(ROOT, 'server', 'views', 'home.json'), 'utf8'));


/** @typedef {import('../../types/pages.js').Page} Page */
/** @typedef {Page & { path: string }} SitePage a page of the list: each has its address */
/** @typedef {import('../../types/pages.js').Tool} Tool */

// config: the settings (server/config.js), for the ads and the contact
// address; without them (e.g. to list the paths), none. rail: rail.json as
// it is now, for the tools that use it (tool.json "rail")
/**
 * @param {Tool[]} tools @param {import('../../types/config.js').Config} [config]
 * @param {() => import('../../types/data.js').Rail | null} [rail]
 * @param {() => import('../../types/data.js').Trains | null} [trains]
 * @returns {SitePage[]}
 */
export function sitePages(tools, config = loadConfig({}), rail = () => null, trains = () => null) {
    const ads = Boolean(config.adsense.client);
    return [
        {
            path: '/',
            title: 'home.page-title',
            description: 'home.description',
            // "Near you" and the starred stations (decision 81), with the
            // Subway and Buses pages' strings, as it draws their trains and buses
            content: (lang, strings) => view('server/views/home.hbs')({}, { lang, strings }),
            structuredData: (lang, s) => appData(s('home.description'), lang, config.siteUrl),
            strings: mergeStrings(...['subway', 'buses'].map(id => tools.find(t => t.id === id)?.strings ?? {}), HOME_STRINGS),
            scripts: ['/js/core/announcements.js', '/js/core/home.js', '/js/core/install.js'],
            readyBuses: true,
            active: 'home',
            ad: 'home',
        },
        {
            path: '/offline',
            title: 'offline.title',
            index: false,
            content: (lang, strings) => view('server/views/offline.hbs')({ tiles: tools.filter(t => t.offline).map(toolTile) }, { lang, strings }),
        },
        // The tools: tools/<id>/ (see tools/README.md)
        ...tools.map(/** @returns {SitePage} */ tool => {
            const page = view(tool.view);
            return {
                path: tool.path,
                // In search results and the tab: tool.json's pageTitle and
                // pageDescription, worded the way people search, if it has them
                title: `tool.${tool.id}.${tool.pageTitle ? 'page-title' : 'title'}`,
                description: `tool.${tool.id}.${tool.pageDescription ? 'page-description' : 'description'}`,
                // Its data.json gives the view its values; with "rail", also its
                // data.json "lastTrains" rows' times, as `metro` (last-trains.js);
                // with "fares", its prices as the page shows them, as `prices` (fares.js);
                // with "rail" and "airportRailway", the suburban railway's trains
                // there from trains.json, as `railway` (airport-railway.js)
                content: (lang, strings) => page({
                    ...tool.data,
                    ...tool.rail && tool.data.lastTrains && { metro: lastTrains(rail(), tool.data.lastTrains, lang, stringGetter(strings, lang)) },
                    ...tool.data.fares && { prices: fares(tool.data.fares, lang) },
                    ...tool.rail && tool.data.airportRailway && { railway: airportRailway(trains(), tool.data.airportRailway) },
                }, { lang, strings }),
                // With the strings of the tools it borrows from (tool.json "borrows")
                strings: tool.borrows ? mergeStrings(...tool.borrows.map(id => /** @type {Tool} */ (tools.find(other => other.id === id)).strings), tool.strings) : tool.strings,
                scripts: tool.scripts.map(s => `/tools/${tool.id}/${s}`),
                active: tool.id,
                ad: tool.ad,
                rail: tool.rail,
                readyBuses: tool.readyBuses,
            };
        }),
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

// Every network's station pages (stations.js, network-stations.js)
export const STATION_PATHS = Object.values(STATION_PAGES).flatMap(base => [base, `${base}/*`]);

// ── Tools ───────────────────────────────────────────────────────────────────

// Read every tools/<id>/ folder. See tools/README.md for the format.
/** @returns {Tool[]} */
export function loadTools(dir = TOOLS_DIR) {
    return readdirSync(dir)
        .filter(id => existsSync(join(dir, id, 'tool.json')))
        .map(id => {
            const toolDir = join(dir, id);
            const config = JSON.parse(readFileSync(join(toolDir, 'tool.json'), 'utf8'));
            for (const field of ['path', 'icon', 'title']) {
                if (!config[field]) throw new Error(`tools/${id}/tool.json is missing "${field}"`);
            }
            /** @type {import('../../types/pages.js').ToolData} */
            const data = existsSync(join(toolDir, 'data.json')) ? JSON.parse(readFileSync(join(toolDir, 'data.json'), 'utf8')) : {};
            // "rail" draws its data.json "lastTrains" rows' times
            if (config.rail && !data.lastTrains) throw new Error(`tools/${id}/tool.json has "rail", so its data.json needs "lastTrains"`);
            return {
                id,
                order: 0,
                offline: false,
                scripts: [],
                precache: [],
                ...config,
                view: join(toolDir, 'page.hbs'),
                strings: existsSync(join(toolDir, 'strings.json')) ? JSON.parse(readFileSync(join(toolDir, 'strings.json'), 'utf8')) : {},
                data,
                clientDir: join(toolDir, 'client'),
            };
        })
        .sort((a, b) => a.order - b.order);
}

// A link to a page as a tile (the home page's shortcuts, the offline page's
// tools that work offline): server/views/partials/tile.hbs
/** @param {Tool} tool */
const toolTile = tool => ({ href: tool.path, tool: tool.id, iconName: tool.icon, titleKey: `tool.${tool.id}.title`, descriptionKey: `tool.${tool.id}.description` });


// ── Pages of text ───────────────────────────────────────────────────────────

// Written once per language: server/views/pages/<name>.<lang>.hbs
const TEXT_PAGES = ['about', 'privacy', 'terms', 'contact'];
// When the privacy and terms pages last changed in substance (shown on them)
/** @type {Partial<Record<string, import('../../types/data.js').Names>>} */
const UPDATED = {
    privacy: { en: '28 November 2026', el: '28 Νοεμβρίου 2026' },
    terms: { en: '29 October 2026', el: '29 Οκτωβρίου 2026' },
};

// ── Strings ─────────────────────────────────────────────────────────────────

// Every table of strings ({ en, el }) as it's written, for checks: the
// shell's, the tools' names, each tool's own, the station pages' and the
// bus line pages'
/** @param {Tool[]} tools */
export const stringTables = tools => [SHELL_STRINGS, toolNames(tools), ...tools.map(t => t.strings), STATION_STRINGS, LINE_STRINGS, HOME_STRINGS];

// ── Facts checked by hand ───────────────────────────────────────────────────

// When the facts written on the pages by hand were last checked: each
// section of a tool's data.json "checked" ({{> checked}} shows it on the
// page), named by its heading, for /admin/diagnostics (factsChecks)
/** @param {Tool[]} tools @returns {{ what: string, date: string }[]} */
export function checkedFacts(tools) {
    return tools.flatMap(tool => Object.entries(tool.data?.checked ?? {}).map(([section, { date }]) => ({
        what: `${tool.title.en}: ${tool.strings.en?.[`${tool.id}.${section}`] ?? section}`,
        date,
    })));
}
