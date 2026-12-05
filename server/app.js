import compression from 'compression';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createAdmin } from './admin/index.js';
import { BUILD_DIR, loadCurated, rebuildSoon } from './data/index.js';
import { runDiagnostics } from './diagnostics/index.js';
import { createBusApi } from './oasa/index.js';
import { createScheduled } from './oasa/scheduled.js';
import { createOasaClient } from './oasa/client.js';
import { createCollector } from './oasa/collector.js';
import { createUsage } from './oasa/usage.js';
import { lastFetchFile } from './data/oasa-network.js';
import { lastSchedulesFile } from './data/oasa-schedules.js';
import { boardsDir } from './data/railway.js';
import { createTrainTimes } from './railway/index.js';
import { VENDOR, staticFiles } from './pages/assets.js';
import { createPages } from './pages/index.js';
import { checkedFacts, loadTools } from './pages/registry.js';
import { canonicalHost, noTrailingSlash } from './canonical-host.js';
import { createAnnouncements } from './info/announcements.js';
import { createLifts } from './info/lifts.js';
import { createHealth } from './health.js';
import { createPlaces } from './places/index.js';
import { createShared } from './places/shared.js';
import { createRiderTimes } from './riders/index.js';
import { createProcessGuard } from './processes.js';
import { securityHeaders } from './security.js';
import { contentSecurityPolicy, cspHeaders, REPORT_PATH } from './csp.js';
import { createCspReports } from './csp-reports.js';
import { loadConfig } from './config.js';
import { errorHandler } from './errors.js';
import { readJson } from './files.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');

// The whole site as an Express app, without starting it: server.js runs it
// for real, and the browser tests (test/browser/) run it with their own data
// and a fake OASA.
//   config:   the settings (server/config.js): the relays, the admin password,
//             the CSP mode, the public address, AdSense
//   buildDir: rail.json, bus-stops.json, bus-lines.json, bus-rides.json, buses.json, bus-schedules.json, trains.json, meta.json (data/build)
//   cacheDir: OASA's routes, the route status, the announcements, the lifts
//             and the address index (data/cache)
//   usageFile: the days of OASA's usage (server/oasa/usage.js), kept for
//             months (data/local); null counts in memory only
//   passesDir: the buses seen passing a stop, a file a day (server/oasa/passes.js,
//             data/local/bus-passes); null keeps none
//   riderTimesFile: the totals of the times riders measured on the metro and
//             the tram (server/riders/, decision 84; data/local); null counts in memory only
//   pageDatesFile: when each page last changed, for the sitemap
//             (server/pages/page-dates.js, decision 85; data/local); null keeps them in memory only
//   fetch:    how OASA, STASY and the relays are reached
//   oasaClient, limiter: stand-ins for OASA and the per-visitor limits (oasa/index.js, places, riders), for tests
//   logError: where failed requests are logged (server/errors.js)
//   processGuard: the hosting account's processes (server/processes.js);
//             server.js starts it
//   curated:  the station data the editor edits, with its overlays
//             (loadCurated in server/data/index.js); tests give their own
//   now:      the clock the pages work out the day by (a bus line's
//             today); tests give the browsers' fixed one
/**
 * @param {{
 *   config?: import('../types/config.js').Config, buildDir?: string, cacheDir?: string, usageFile?: string | null, passesDir?: string | null, riderTimesFile?: string | null, pageDatesFile?: string | null,
 *   fetch?: typeof globalThis.fetch, usage?: ReturnType<typeof createUsage>, oasaClient?: ReturnType<typeof createOasaClient>,
 *   limiter?: { take(key: string, stops: number): number }, logError?: (message: string) => void,
 *   processGuard?: ReturnType<typeof createProcessGuard>, curated?: typeof loadCurated,
 *   scheduled?: ReturnType<typeof createScheduled>, now?: () => Date,
 * }} [options]
 */
export function createApp({
    config = loadConfig(),
    buildDir = BUILD_DIR,
    cacheDir = path.join(DATA_DIR, 'cache'),
    usageFile = path.join(DATA_DIR, 'local', 'oasa-usage.json'),
    passesDir = path.join(DATA_DIR, 'local', 'bus-passes'),
    riderTimesFile = path.join(DATA_DIR, 'local', 'rider-times.json'),
    pageDatesFile = path.join(DATA_DIR, 'local', 'page-dates.json'),
    fetch = globalThis.fetch,
    // With the nightly bus-network fetch's requests, from its record
    usage = createUsage({ file: usageFile, networkFile: lastFetchFile(path.join(path.dirname(buildDir), 'raw')), schedulesFile: lastSchedulesFile(path.join(path.dirname(buildDir), 'raw')) }),
    oasaClient = createOasaClient({ relays: config.relays, fetch, userAgent: config.userAgent, usage }),
    limiter = undefined,
    logError = console.error,
    processGuard = createProcessGuard(),
    curated = loadCurated,
    // A stop's buses not on their way yet, by the timetable (decision 87)
    scheduled = createScheduled({ schedulesFile: path.join(buildDir, 'bus-schedules.json'), linesFile: path.join(buildDir, 'bus-lines.json') }),
    now = undefined,
} = {}) {
    const { relays, cspMode } = config;
    // Pages first: the Content-Security-Policy is built from their inline scripts
    const pages = createPages(undefined, {
        railFile: path.join(buildDir, 'rail.json'),
        trainsFile: path.join(buildDir, 'trains.json'),
        busFiles: { linesFile: path.join(buildDir, 'bus-lines.json'), stopsFile: path.join(buildDir, 'bus-stops.json'), schedulesFile: path.join(buildDir, 'bus-schedules.json') },
        config, usage, pageDatesFile, ...now && { now },
    });
    const csp = contentSecurityPolicy({ scripts: pages.inlineScripts, ads: Boolean(config.adsense.client) });
    const cspReports = createCspReports();

    const app = express();
    // Behind cPanel's Apache proxy: trust its X-Forwarded-* headers for req.ip and req.secure
    app.set('trust proxy', 'loopback');
    // Other addresses (the old move.sonovabitc.win) redirect to SITE_URL,
    // and a page's address with a slash at its end to the one without
    app.use(canonicalHost(config.siteUrl));
    app.use(noTrailingSlash);
    app.use(securityHeaders({ csp: cspHeaders(csp, cspMode) }));
    app.use(compression());

    // Live bus arrivals from OASA, cached and rate-limited (see oasa/).
    // The relays are fallbacks for when OASA can't be reached directly (proxy/README.md).
    const busApi = createBusApi({
        routesFile: path.join(cacheDir, 'oasa-routes.json'),
        statusFile: path.join(cacheDir, 'oasa-status.json'),
        stopsFile: path.join(buildDir, 'bus-stops.json'),
        passesDir,
        relays,
        scheduled,
        usage,
        client: oasaClient,
        limiter,
    });
    // Service announcements for the info page, from the OASA and STASY websites
    const announcements = createAnnouncements({ cacheFile: path.join(cacheDir, 'announcements.json'), relays, fetch, userAgent: config.userAgent });
    app.use('/api/announcements', announcements);
    // Which metro lifts are out of service, from STASY's website
    const lifts = createLifts({ cacheFile: path.join(cacheDir, 'lifts.json'), relays, fetch, userAgent: config.userAgent });
    app.use('/api/lifts', lifts);
    // How late the suburban railway's running trains are, from railway.gov.gr's
    // live stream, looked at only while someone wants it (server/railway/)
    const trains = createTrainTimes({
        boardsDir: boardsDir(path.join(path.dirname(buildDir), 'raw')),
        corridors: new Set(Object.values(readJson(path.join(DATA_DIR, 'curated', 'suburban.json'))?.lines ?? {}).map(line => line.corridor)),
        fetch,
        userAgent: config.userAgent,
        usage,
    });
    app.use('/api/trains', trains);
    // Address search, from the index built on GitHub each week; server.js keeps it up to date
    const places = createPlaces({ dir: cacheDir, fetch, limiter, log: logError });
    app.locals.places = places;
    app.use('/api/places', places);
    // A place shared from another app, through the installed app in Android's
    // share menu (decision 89): found, then the Trip page opened with it
    app.use(createShared({ fetch, find: places.find, log: logError, ...limiter && { limiter } }));
    // The times riders measured on the metro and the tram, as totals (decision 84)
    const riderTimes = createRiderTimes({ file: riderTimesFile, railFile: path.join(buildDir, 'rail.json'), log: logError, ...limiter && { limiter } });
    app.use('/api/rider-times', riderTimes.router);
    // Whether the live site works, for the scheduled check (.github/workflows/health.yml)
    app.use('/api/health', createHealth({ placesStatus: places.status, trainStatus: trains.status, busStatus: busApi.status, announcementStatus: announcements.status, liftStatus: lifts.status, buildDir, relays, processes: processGuard.status, fetch }));
    // What the Content-Security-Policy blocked, as browsers report it (server/csp-reports.js).
    // Before the bus API, which answers 404 for any other /api address.
    app.use(REPORT_PATH, cspReports.router);
    app.use('/api', busApi);
    // Asks for a few stops in the weekday rush hours, so buses are seen
    // passing them (server/oasa/collector.js); server.js starts it
    app.locals.collector = createCollector({ ask: busApi.collect });

    // Pages, and station pages built from rail.json, so they follow its weekly rebuild
    app.use(pages.router);

    // Private station editor — only exists when ADMIN_PASSWORD is set
    const admin = createAdmin({
        password: config.adminPassword,
        exportKey: config.exportKey,
        loadCurated: curated,
        loadRail: () => readJson(path.join(buildDir, 'rail.json')),
        rebuild: rebuildSoon,
        render: pages.renderAdmin,
        usageDays: usage.days,
        liftNames: lifts.liftNames,
        // Fetches the announcements and the lifts first, so their checks show the current state
        diagnose: async () => {
            await Promise.all([announcements.refreshNow(), lifts.refreshNow()]);
            return runDiagnostics({
                config, dataDir: DATA_DIR, appStatus: busApi.status(), announcements: announcements.status(), lifts: lifts.status(),
                csp: { mode: cspMode, ...cspReports.status() }, facts: checkedFacts(loadTools()), account: processGuard.status(), riderTimes: riderTimes.status(),
            });
        },
    });
    if (admin) app.use('/admin', admin);

    // Generated data (rail.json, bus-stops.json, bus-lines.json, bus-rides.json, buses.json, bus-schedules.json, trains.json, meta.json); revalidated on every request via ETag
    app.use('/data', express.static(buildDir, { maxAge: 0 }));

    for (const [url, dir] of Object.entries(VENDOR)) app.use(url, staticFiles(dir));

    app.use(staticFiles(path.join(ROOT, 'public'), { index: false }));

    app.use(pages.notFound);
    // Anything that failed: logged, and answered without its details
    app.use(errorHandler({ page: pages.errorPage, log: logError }));
    return app;
}
