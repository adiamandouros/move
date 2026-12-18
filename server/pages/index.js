import { readFileSync } from 'fs';
import express from 'express';
import { inlineScripts } from '../csp.js';
import { adsTxt } from '../ads.js';
import { sendFresh } from '../http.js';
import { loadConfig } from '../config.js';
import { messageOf } from '../errors.js';
import { format } from '../../public/js/core/html.js';
import { athensDate } from '../../tools/subway/client/network.js';
import { askedLanguage, basePath, langOf, LANGS, localPath, pageStrings, stringGetter } from './i18n.js';
import { cacheControl, staticFiles } from './assets.js';
import { iconSprite } from './icons.js';
import { createRenderer } from './layout.js';
import { loadTools, NOT_FOUND, SERVER_ERROR, sitePages, STATION_PATHS } from './registry.js';
import { OPENED_HEADER, renderServiceWorker } from './service-worker.js';
import { robotsTxt, sitemapXml } from './seo.js';
import { fingerprint, pageDates } from './page-dates.js';
import { railReader } from './rail-file.js';
import { createNetworkStationPages } from './network-stations.js';
import { createStationPages } from './stations.js';
import { createLinePages } from './bus-lines.js';
import { BUS_LINES_PATH } from '../../public/js/core/lines.js';

// Fetches the Trip page's buses.json in the background, on the pages marked readyBuses (decision 39)
const READY_BUSES = '/js/core/ready-buses.js';

// The public pages, and what goes with them: the service worker, robots.txt,
// the sitemap and the tools' browser files. How it fits together:
//   registry.js         the list of pages
//   layout.js           render(): a page in the site's layout or the admin pages'
//   i18n.js             languages, strings and putting a page into its language
//   seo.js              meta tags, structured data, robots.txt, sitemap
//   page-dates.js       when each page last changed, for the sitemap (decision 85)
//   assets.js           stylesheets, scripts and their versions
//   icons.js            the icon sprite
//   service-worker.js   what the service worker caches for offline use
//   stations.js         the metro's station pages, built from rail.json
//   network-stations.js the tram's and the suburban railway's, from rail.json and trains.json
//   bus-lines.js        a page for every bus line, from the bus files (decision 86)

// Every page in sitePages (registry.js), rendered in each language, by path;
// renderPage(page, lang), for pages of the same shape built later (the
// station pages); renderAdmin, for the admin pages, in their layout; notFound(path),
// the 404 page; errorPage(path), the page for when answering failed. config: the settings
// (server/config.js); without them, no public address and no ads.
// rail and trains: rail.json and trains.json as they are now, for the pages
// drawn from them (registry.js, `rail`)
/**
 * @param {import('../../types/pages.js').Tool[]} [tools] @param {import('../../types/config.js').Config} [config]
 * @param {() => import('../../types/data.js').Rail | null} [rail]
 * @param {() => import('../../types/data.js').Trains | null} [trains]
 */
export function renderPages(tools = loadTools(), config = loadConfig({}), rail = () => null, trains = () => null) {
    const list = sitePages(tools, config, rail, trains);
    const pagePaths = [...list.flatMap(page => page.path ? [page.path] : []), ...STATION_PATHS, `${BUS_LINES_PATH}/*`];
    const render = createRenderer(tools, pagePaths, config);
    const renderAdmin = createRenderer(tools, pagePaths, config, 'admin/layout.hbs');
    const stringsFor = pageStrings(tools);

    // A page's title and description in one language, with its strings:
    // what renderPage draws and fingerprintPage fingerprints
    /** @param {import('../../types/pages.js').Page} page @param {import('../../types/pages.js').Lang} lang */
    const pageText = (page, lang) => {
        const strings = stringsFor(lang, page.strings);
        const s = stringGetter(strings, lang);
        const values = page.values?.(lang) ?? {};
        return { strings, s, title: format(s(page.title), values), description: page.description ? format(s(page.description), values) : '' };
    };

    // A page (registry.js) in one language, at its path or at `path`
    /** @param {import('../../types/pages.js').Page} page @param {import('../../types/pages.js').Lang} lang */
    const renderPage = (page, lang, path = page.path) => {
        const { strings, s, title, description } = pageText(page, lang);
        return render({
            lang,
            path,
            index: page.index ?? true,
            title,
            description,
            content: page.content(lang, strings),
            // Its own strings go to the browser only for its own scripts;
            // ready-buses.js needs none
            strings: page.scripts?.length ? page.strings : undefined,
            scripts: [...page.scripts ?? [], ...page.readyBuses ? [READY_BUSES] : []],
            structuredData: page.structuredData?.(lang, s) ?? null,
            active: page.active,
            ad: page.ad,
        });
    };

    /** @type {Record<string, string>} */
    const pages = {};
    // The pages drawn from rail.json, to draw again when it changes: path → () => HTML
    /** @type {Record<string, () => string>} */
    const railPages = {};
    for (const lang of LANGS) {
        for (const page of list) {
            const path = localPath(page.path, lang);
            pages[path] = renderPage(page, lang);
            if (page.rail) railPages[path] = () => renderPage(page, lang);
        }
    }
    // The 404 page for a path, in its language, with the language link to the
    // same path. Slashes at its start are one: /el//evil.example would
    // otherwise link (and send anyone who chose English) to //evil.example,
    // another site; a browser reads /\evil.example the same
    /** @param {string} path */
    const asked = path => basePath(path).replace(/^[/\\]+/, '/');
    /** @param {string} path */
    const notFound = path => renderPage(NOT_FOUND, langOf(path), asked(path));
    // The same for the error page (server/errors.js)
    /** @param {string} path */
    const errorPage = path => renderPage(SERVER_ERROR, langOf(path), asked(path));
    // The pages search engines should find (English paths), for the sitemap
    const indexed = list.filter(page => page.index !== false).map(page => page.path);
    // A page's fingerprint in one language, for the sitemap's dates
    // (page-dates.js): its title, description and content, without the
    // layout, and without what changes by itself each day (steadyContent)
    /** @param {import('../../types/pages.js').Page} page @param {import('../../types/pages.js').Lang} lang */
    const fingerprintPage = (page, lang) => {
        const { strings, title, description } = pageText(page, lang);
        return fingerprint([title, description, String((page.steadyContent ?? page.content)(lang, strings))]);
    };
    // The indexed pages in the list, in each language, for the sitemap's
    // dates: [address, page, lang]
    const indexedPages = () => list.filter(page => page.index !== false).flatMap(page =>
        LANGS.map(lang => /** @type {[string, import('../../types/pages.js').Page, import('../../types/pages.js').Lang]} */ ([localPath(page.path, lang), page, lang])));
    return { pages, railPages, indexed, notFound, errorPage, renderAdmin, renderPage, fingerprintPage, indexedPages };
}

// The app manifest in one language (public/icon/site.webmanifest is the
// English one): an app installed from a Greek page opens at /el, with its
// description in Greek, and a place shared to it opens the Greek Trip page
// (decision 89). Both have the same id, so it's one app either way.
/** @type {{ icons: object[], share_target: { action: string } }} */
const BASE_MANIFEST = JSON.parse(readFileSync(new URL('../../public/icon/site.webmanifest', import.meta.url), 'utf8'));
/** @param {import('../../types/pages.js').Lang} lang @param {string} description */
function appManifest(lang, description) {
    const icons = BASE_MANIFEST.icons.map(icon => ({ ...icon }));
    const share = BASE_MANIFEST.share_target;
    return { ...BASE_MANIFEST, lang, start_url: localPath('/', lang), description, icons, share_target: { ...share, action: localPath(share.action, lang) } };
}

// Pages, tool client files and the service worker. Everything is rendered once
// at startup; `node --watch` restarts the server when these files change.
// config: the settings (server/config.js); without them, no public address and no ads.
// busFiles: bus-lines.json, bus-stops.json and bus-schedules.json, for the
// bus line pages and the station pages' "Buses here" (none: neither).
// usage: where each page opened is counted, by the language the browser asks
// for and the one served (server/oasa/usage.js). pageDatesFile: when each
// page last changed (page-dates.js; data/local), null in memory only;
// schedule(pass): when the pass that works it out runs (scheduleDating; tests
// give their own)
/**
 * @param {import('../../types/pages.js').Tool[]} [tools]
 * @param {{ railFile?: string, trainsFile?: string, busFiles?: { linesFile: string, stopsFile: string, schedulesFile: string },
 *   config?: import('../../types/config.js').Config, usage?: Pick<import('../oasa/usage.js').Usage, 'page'>,
 *   pageDatesFile?: string | null, schedule?: (pass: () => Promise<boolean>) => void, now?: () => Date }} [options]
 */
export function createPages(tools = loadTools(), { railFile, trainsFile, busFiles, config = loadConfig({}), usage = { page() {} }, pageDatesFile = null, schedule = scheduleDating, now } = {}) {
    const rail = railFile ? railReader(railFile) : () => ({ key: null, rail: null });
    /** @type {() => { key: string | null, rail: import('../../types/data.js').Trains | null }} */
    const trains = trainsFile ? railReader(trainsFile) : () => ({ key: null, rail: null });
    const { pages, railPages, indexed, notFound, errorPage, renderAdmin, renderPage, fingerprintPage, indexedPages } = renderPages(tools, config, () => rail().rail, () => trains().rail);
    const serviceWorker = renderServiceWorker(tools, pages);
    const router = express.Router();
    // A page sent because someone opened it: a browser's own request for it
    // (or a bot's, which says nothing of its mode), or the service worker's
    // for an open page, which says so. Not the copies it fetches to cache.
    /** @param {import('express').Request} req @param {import('../../types/pages.js').Lang} lang */
    const opened = (req, lang) => {
        const mode = req.get('Sec-Fetch-Mode');
        if (req.method === 'GET' && (!mode || mode === 'navigate' || req.get(OPENED_HEADER) === '1')) {
            usage.page(askedLanguage(req.get('Accept-Language')), lang);
        }
    };
    // The station pages of each network, built from rail.json and trains.json (when there is one)
    const stations = railFile ? [
        createStationPages({ railFile, trainsFile, busStopsFile: busFiles?.stopsFile, renderPage, tools, origin: config.siteUrl, opened }),
        ...createNetworkStationPages({ railFile, trainsFile, busStopsFile: busFiles?.stopsFile, renderPage, tools, origin: config.siteUrl, opened }),
    ] : [];
    // The bus line pages, from the bus files, and the stations near their stops
    const lines = railFile && busFiles ? createLinePages({ ...busFiles, railFile, trainsFile, renderPage, tools, origin: config.siteUrl, opened, ...now && { now } }) : null;
    // Every page drawn from the data, by network, for the sitemap and its dates
    const fromData = [...stations, ...lines ? [lines] : []];
    // A page drawn from rail.json (and trains.json), drawn again once either
    // changes (the others are drawn once, above)
    const railKey = () => `${rail().key} ${trains().key}`;
    let drawn = /** @type {{ key: string | null, html: Record<string, string> }} */ ({ key: railKey(), html: {} });
    /** @param {string} path */
    const pageAt = path => {
        if (!railPages[path]) return pages[path];
        const key = railKey();
        if (key !== drawn.key) drawn = { key, html: {} };
        return (drawn.html[path] ??= railPages[path]());
    };
    // When each page last changed, for the sitemap (decision 85). A pass draws
    // every indexed page's text, keeps only its fingerprint (not the station
    // pages' cache) and dates the ones that changed. It runs when rail.json,
    // trains.json or the day changed since the last one (their readers' keys
    // say so), or the server has just started, as a deploy may change any page.
    // One page at a time, visitors' requests answered in between: drawn in one
    // go, the 368 pages held every request for the whole pass (0.7 s on a fast
    // machine, long enough on a busy one for the Trip page's address search
    // to give up).
    const dates = pageDates(pageDatesFile);
    let datedFor = /** @type {string | null} */ (null);
    let passing = false;
    // → whether it passed
    const datePages = async () => {
        const key = `${rail().key} ${trains().key}`;
        // Before the data's there (the first build), the station pages would
        // look gone and lose their dates
        if (passing || key === datedFor || (railFile && !rail().rail) || (trainsFile && !trains().rail) || (lines && !lines.paths().length)) return false;
        passing = true;
        try {
            /** @type {Record<string, string>} */
            const prints = {};
            for (const [path, page, lang] of [...indexedPages(), ...fromData.flatMap(network => network.pages())]) {
                prints[path] = fingerprintPage(page, lang);
                await breathe();
            }
            dates.update(prints, athensDate());
            datedFor = key;
            return true;
        } catch (err) {
            console.error(`[pages] Couldn't work out when the pages changed, for the sitemap: ${messageOf(err)}`);
            return false;
        } finally {
            passing = false;
        }
    };
    schedule(datePages);

    // SITE_URL if set, so search engines only ever see the public address
    /** @param {import('express').Request} req */
    const origin = req => config.siteUrl || `${req.protocol}://${req.get('host')}`;

    router.get('/sw.js', (_req, res) => {
        sendFresh(res, 'js', serviceWorker);
    });

    // The icons (icons.js). Pages link it with its version, so that address
    // never changes and is kept for good (cacheControl in assets.js).
    router.get('/icons.svg', (req, res) => {
        res.set('Cache-Control', cacheControl('/icons.svg', typeof req.query.v === 'string' ? req.query.v : undefined)).type('svg').send(iconSprite());
    });

    const stringsFor = pageStrings(tools);
    for (const lang of LANGS) {
        const manifest = JSON.stringify(appManifest(lang, stringsFor(lang)['app.description']), null, 2);
        router.get(localPath('/manifest.webmanifest', lang), (_req, res) => {
            sendFresh(res, 'application/manifest+json', manifest);
        });
    }

    router.get('/robots.txt', (req, res) => {
        sendFresh(res, 'text', robotsTxt(origin(req)));
    });

    // Which ad networks may sell this site's ad space (only once AdSense is set up)
    const ads = adsTxt(config.adsense);
    router.get('/ads.txt', (_req, res, next) => ads ? sendFresh(res, 'text', ads) : next());

    router.get('/sitemap.xml', (req, res) => {
        sendFresh(res, 'xml', sitemapXml(origin(req), [...indexed, ...fromData.flatMap(pages => pages.paths())], dates.lastmod));
    });

    // Before the Buses page: its view of a line (/buses?line=040) moved to the line's page
    if (lines) router.use(lines.router);

    for (const path of Object.keys(pages)) {
        router.get(path, (req, res) => {
            opened(req, langOf(path));
            sendFresh(res, 'html', pageAt(path));
        });
    }

    for (const pages of stations) router.use(pages.router);

    for (const tool of tools) router.use(`/tools/${tool.id}`, staticFiles(tool.clientDir));

    return {
        router,
        // The admin pages, in their layout (admin/layout.hbs)
        renderAdmin,
        // The inline scripts of every page, for the Content-Security-Policy
        // (server/csp.js). Station pages share the layout, and the admin
        // pages its head, so the same scripts; csp.test.js checks every page
        // against the policy.
        inlineScripts: new Set([...Object.values(pages), notFound('/'), notFound('/el/'), errorPage('/'), renderAdmin({ title: 'Admin', content: '' })].flatMap(inlineScripts)),
        /** @param {import('express').Request} req @param {import('express').Response} res */
        notFound: (req, res) => res.status(404).type('html').send(notFound(req.path)),
        // The error page for an address, in its language (server/errors.js)
        errorPage,
        // The pass for the sitemap's dates, run now (tests)
        datePages,
    };
}

// Lets everything waiting run (visitors' requests) before going on
const breathe = () => new Promise(resolve => setImmediate(resolve));

// When the pass for the sitemap's dates runs (decision 85): 5 minutes after
// the server starts, off the restart's busy moment, then a look every hour,
// which passes only when something it's drawn from changed. The timers don't
// keep the process alive.
export const DATE_FIRST_MS = 5 * 60_000;
export const DATE_EVERY_MS = 60 * 60_000;
/** @param {() => unknown} pass */
export function scheduleDating(pass) {
    setTimeout(pass, DATE_FIRST_MS).unref();
    setInterval(pass, DATE_EVERY_MS).unref();
}
