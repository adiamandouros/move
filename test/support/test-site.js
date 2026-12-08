// The site the browser tests and the server tests run against: the real app
// (server/app.js) with the data in test/browser/data/, a fake OASA and fake
// announcement and lift sources, so nothing reaches the network.
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { gzipSync } from 'zlib';
import express from 'express';
import { buildIndex } from '../../scripts/places/build.js';
import { createApp } from '../../server/app.js';
import { createScheduled } from '../../server/oasa/scheduled.js';
import { loadCurated } from '../../server/data/index.js';
import { loadConfig } from '../../server/config.js';
import { LIFTS_PAGE } from '../../server/info/lifts.js';
import { countsOf } from '../../server/places/published.js';
import { raw } from '../fixtures/places.js';
import { liftsPage } from '../fixtures/stasy-lifts.js';

export const DATA = fileURLToPath(new URL('../browser/data/', import.meta.url));
// The browsers' clock in the browser tests (fixtures.js), for what the server works out by the time
export const TESTS_NOON = '2026-10-21T12:00:00+03:00';

// The site's settings (server/config.js), whatever .env says: the policy
// enforced, so a page that breaks it fails its browser tests
export const SETTINGS = { CONTACT_EMAIL: 'hello@wayhop.example', CSP_MODE: 'enforce' };

// Google Maps' short links, as its app shares a place (server/places/shared.js):
// each to where Google's redirect leads. The park (test/fixtures/places.js) by
// its name alone, as Google writes a place it knows
export const GOOGLE_SHORT_LINKS = {
    'https://maps.app.goo.gl/park': `https://www.google.com/maps/place/${encodeURIComponent('Άλσος')}/data=!4m2!3m1!1s0x0:0x1!18m1!1e1?utm_source=mstt_1&entry=gps`,
};

// ── A fake OASA ─────────────────────────────────────────────────────────────
// Every stop has three buses, the first 1–19 minutes away depending on its
// code, so some stops are refreshed often and some rarely (see the bus page's
// refresh tiers). The lines are the stop's own, from bus-stops.json.
const { fields, stops } = JSON.parse(readFileSync(join(DATA, 'bus-stops.json'), 'utf8'));
export const linesOf = new Map(stops.map(s => [s[fields.indexOf('code')], s[fields.indexOf('lines')]]));

export function arrivalsAt(code) {
    const first = (Number(code) % 7) * 3 + 1;
    const lines = linesOf.get(code) ?? [];
    return lines.length ? [first, first + 8, first + 17].map((minutes, i) => ({ route: `${code}${i % lines.length}`, minutes })) : [];
}

// OASA's answers named by the test timetable's routes (data/buses.json), so
// the Trip page can tell which buses are its ways' (scenario 'trip-live'):
// each route at a stop has two buses, the first 4 to 16 minutes away
// depending on the stop's code and the route, the next 15 minutes later
const timetable = JSON.parse(readFileSync(join(DATA, 'buses.json'), 'utf8'));
const routesAt = new Map();
for (const { line, code, stops: along } of timetable.routes) {
    for (const [index, i] of along.entries()) {
        const stop = timetable.stops[i][0];
        if (!routesAt.has(stop)) routesAt.set(stop, []);
        routesAt.get(stop).push({ line, route: code, index });
    }
}
const timetableArrivalsAt = code => (routesAt.get(code) ?? []).flatMap(({ line, route }, i) => {
    const first = (Number(code) + i) % 5 * 3 + 4;
    return [first, first + 15].map((minutes, n) => ({ route, line, vehicle: `${route}-${n}`, minutes, to: { el: 'ΣΥΝΤΑΓΜΑ', en: 'SYNTAGMA' } }));
});

// As OASA would see buses riding their routes (scenario 'trip-ride'): one
// leaving each route's first stop every 15 minutes, 2 minutes a stop after
// that, each its own vehicle all the way, so a bus boarded is found again
// where the rider gets off (decision 53); those due within the hour
const RIDE_EVERY = 15;
export const RIDE_STOP_MINUTES = 2;
const ridingArrivalsAt = code => (routesAt.get(code) ?? []).flatMap(({ line, route, index }) => {
    const buses = [];
    for (let m = Math.ceil(-RIDE_STOP_MINUTES * index / RIDE_EVERY); RIDE_EVERY * m + RIDE_STOP_MINUTES * index <= 60; m++) {
        buses.push({ route, line, vehicle: `${route}-${m}`, minutes: RIDE_EVERY * m + RIDE_STOP_MINUTES * index, to: { el: 'ΣΥΝΤΑΓΜΑ', en: 'SYNTAGMA' } });
    }
    return buses;
});

export const oasaClient = {
    async request(act, code) {
        // Its codes and minutes as numbers, as OASA sends them
        if (act === 'getStopArrivals') return arrivalsAt(code).map((a, i) => ({ route_code: Number(a.route), veh_code: i, btime2: a.minutes }));
        // No bus positions: a spec that needs them answers /api/bus-positions itself (trip.spec.js)
        if (act === 'getBusLocation') return [];
        if (act === 'webRoutesForStop') {
            return (linesOf.get(code) ?? []).map((line, i) => ({
                RouteCode: `${code}${i}`, LineID: line, RouteDescr: 'ΣΥΝΤΑΓΜΑ - ΚΗΦΙΣΙΑ', RouteDescrEng: 'SYNTAGMA - KIFISIA',
            }));
        }
        throw new Error(`fake OASA: no ${act}`);
    },
    status: () => ({ at: Date.now(), droppedLastHour: 0, queueWaitMs: 0, routes: [{ name: 'direct', resting: false, restUntil: null, lastOk: Date.now() }] }),
    queueWait: () => 0,
};

// ── Fake announcement sources ───────────────────────────────────────────────
const day = n => new Date(Date.now() - n * 86_400_000);
const rss = items => `<?xml version="1.0"?><rss><channel>${items.map(([title, n]) => `<item><title>${title}</title>
    <link>https://www.oasa.gr/news/${n}/</link><pubDate>${day(n).toUTCString()}</pubDate><category>ΑΝΑΚΟΙΝΩΣΕΙΣ</category><category>ANNOUNCEMENTS</category></item>`).join('')}</channel></rss>`;
const SOURCES = {
    'https://www.oasa.gr/feed/': rss([['Αλλαγές στη γραμμή 040', 1], ['Έργα στην οδό Πανεπιστημίου', 3]]),
    'https://www.oasa.gr/en/feed/': rss([['Changes to line 040', 1], ['Works on Panepistimiou street', 3]]),
};
// Lifts out of service (STASY's lift page): Kerameikos can't be reached
// step-free, and one of Omonia's lifts is out
export const LIFTS_OUT = {
    line119: { 'Κεραμεικός': { status: 'Error', lifts: [['Προς Δημοτικό Θέατρο', true], ['Εξωτερικός Τεχνόπολις Γκάζι', false]] } },
    line117: { 'Ομόνοια': { status: 'Warning', lifts: [['Προς Ανθούπολη', false], ['Προς Ελληνικό', true]] } },
};
// apergia.gr's strikes (decision 71): a metro strike from a day on, as the
// server's clock goes (the browser tests fix only the page's)
const apergia = calm => JSON.stringify({ listEvents: calm ? [] : [{
    idSource: 'strike1', title: 'Μετρό (Γραμμές 2,3) Κινούνται έως 18:00', category: 'strikeTransportation', categorySub: 'mmm.metro',
    dateFromMs: Date.now() + 86_400_000, dateToMs: Date.now() + 2 * 86_400_000,
}] });
// STASY's one post is a closure and apergia.gr lists a strike, so the
// disruption banner shows; `calm` makes the post an ordinary one and lists
// no strike. Every lift works, or `lifts` are out
// (liftsPage() in test/fixtures/stasy-lifts.js), or with `lifts: null` the
// lift page doesn't answer.
export const fakeNetwork = ({ calm = false, lifts = {} } = {}) => async url => {
    const href = String(url);
    if (GOOGLE_SHORT_LINKS[href]) return new Response(null, { status: 302, headers: { location: GOOGLE_SHORT_LINKS[href] } });
    let body = SOURCES[href];
    if (href === 'https://api.apergia.gr/api/v1/events/summary') {
        body = apergia(calm);
    } else if (href === LIFTS_PAGE) {
        if (!lifts) throw new Error('fake network: the lift page is down');
        body = liftsPage(lifts);
    } else if (!body && href.startsWith('https://www.stasy.gr/news-')) {
        body = `<meta property="article:published_time" content="${day(2).toISOString()}">`;
    } else if (!body && href.startsWith('https://www.stasy.gr/')) {
        body = `<article id="post-1" class="clearfix">\n<a href="https://www.stasy.gr/news-1/"><h5><span class="light">${calm ? 'Νέα έξοδος στον σταθμό Πανεπιστήμιο' : 'Κλειστός ο σταθμός Πανεπιστήμιο'}</span></h5></a></article>`;
    }
    if (!body) throw new Error(`fake network: nothing at ${href}`);
    return new Response(body, { status: 200 });
};

// The test data with one station that can't be drawn (Omonia has no
// coordinates), so its page fails: for the error page
export function brokenData() {
    const dir = mkdtempSync(join(tmpdir(), 'wayhop-broken-'));
    for (const name of ['bus-stops.json', 'buses.json', 'meta.json']) copyFileSync(join(DATA, name), join(dir, name));
    const rail = JSON.parse(readFileSync(join(DATA, 'rail.json'), 'utf8'));
    delete rail.stations.omonia.coords;
    writeFileSync(join(dir, 'rail.json'), JSON.stringify(rail));
    return dir;
}

// The station editor's data: data/curated as committed, but with Omonia's
// M2 platforms' elevators left out, so STASY's names for them are there to
// fill in (admin.spec.js) whatever the editor has saved since, the first
// station it opens on (M1 → Kifisia: Piraeus) with nothing recorded but
// where to stand, whatever the field trips have recorded there since, and
// without OpenStreetMap's exits (a test gives its own); its overlays in a
// folder of its own, never data/local
function editorCurated() {
    const curatedDir = mkdtempSync(join(tmpdir(), 'wayhop-curated-'));
    const overlayDir = mkdtempSync(join(tmpdir(), 'wayhop-overlay-'));
    cpSync(fileURLToPath(new URL('../../data/curated/', import.meta.url)), curatedDir, { recursive: true });
    const positions = JSON.parse(readFileSync(join(curatedDir, 'positions.json'), 'utf8'));
    for (const platforms of Object.values(positions.M2)) delete platforms.omonia.elevators;
    const { exits, transfers } = positions.M1.kifisia.piraeus;
    positions.M1.kifisia.piraeus = { exits, transfers };
    writeFileSync(join(curatedDir, 'positions.json'), JSON.stringify(positions));
    const street = JSON.parse(readFileSync(join(curatedDir, 'street.json'), 'utf8'));
    delete street.piraeus;
    writeFileSync(join(curatedDir, 'street.json'), JSON.stringify(street));
    rmSync(join(curatedDir, 'osm.json'), { force: true });
    return () => loadCurated({ curatedDir, overlayDir, log: () => {} });
}

// A cache folder with the address index of test/fixtures/places.js in it, as
// if it had been downloaded
function withPlaces(dir) {
    const rail = JSON.parse(readFileSync(join(DATA, 'rail.json'), 'utf8'));
    const { index } = buildIndex(raw, rail, '2026-10-18');
    writeFileSync(join(dir, 'places-index.json.gz'), gzipSync(JSON.stringify(index)));
    writeFileSync(join(dir, 'places-index.meta.json'), JSON.stringify({ built: index.built, counts: countsOf(index) }));
    return dir;
}

// ── The site, and copies of it where things go wrong ────────────────────────
// site(overrides): the app with this data and these fakes; createApp's
// options override them, and `env` adds settings (e.g. { ADMIN_PASSWORD: 'x' }). Scenarios are each their own copy (with their own
// caches); the browser tests pick one with a "scenario" cookie (fixtures.js:
// test.use({ scenario })), so tests running side by side don't affect each other.
export const site = ({ env = {}, ...overrides } = {}) => createApp({
    config: loadConfig({ ...SETTINGS, ...env }),
    buildDir: DATA,
    cacheDir: withPlaces(mkdtempSync(join(tmpdir(), 'wayhop-browser-'))),
    // Counted in memory: never the real data/local
    usageFile: null,
    passesDir: null,
    riderTimesFile: null,
    pageDatesFile: null,
    fetch: fakeNetwork(),
    oasaClient,
    // Every test comes from 127.0.0.1, so the per-visitor limit would be shared
    limiter: { take: () => 0 },
    // The tests' clock, as the browsers have it: Wednesday 21 October 2026,
    // 12:00 (fixtures.js), for a bus line's today (not the real day: a
    // weekend's failed the line pages' tests) and the buses not on their
    // way yet (decision 87)
    now: () => new Date(TESTS_NOON),
    scheduled: createScheduled({ schedulesFile: join(DATA, 'bus-schedules.json'), linesFile: join(DATA, 'bus-lines.json'), now: () => new Date(TESTS_NOON) }),
    ...overrides,
});
// The site with /api/arrivals answered by `handler` instead
// (and no bus positions, as the site's own route table never sees these routes)
const noBusPositions = (req, res) => res.json({ routes: Object.fromEntries(String(req.query.routes ?? '').split(',').map(route => [route, { buses: [], updated: Date.now(), stale: false }])) });
const withArrivals = handler => express().get('/api/arrivals', handler).get('/api/bus-positions', noBusPositions).use(site());
const QUICKER_STOP = '340016';
// Where the search ahead gets the rider off that T6 for the 218, on it as it
// leaves at 12:15 (T14, decision 50): each of its lines due in 10 minutes and
// 25, in time to be 3' or more sooner than staying on
const AHEAD_STOP = '340104';
const aheadArrivals = code => timetableArrivalsAt(code).map((arrival, i) => ({ ...arrival, minutes: 10 + i % 2 * 15 }));
const codesOf = req => String(req.query.stops ?? '').split(',');
// As timetableArrivalsAt, but each bus 8 minutes later, 12 or more away, so
// the Trip page asks a stop again only each minute or two (live.js); and a
// stop checked as another way is taken (&for=plan-take, decision 64) no
// longer has the 550's first bus: it has gone (scenario 'trip-gone')
const GONE_LINE = '550';
const laterArrivalsAt = (code, take) => timetableArrivalsAt(code)
    .map(arrival => ({ ...arrival, minutes: arrival.minutes + 8 }))
    .filter(arrival => !(take && arrival.line === GONE_LINE && arrival.vehicle.endsWith('-0')));
// As timetableArrivalsAt, but every bus 40 minutes later save the 550's:
// from Μενελάου 45 to Syntagma at noon, the half hour's any bus from near
// the door is far off while the 550 to the M2 comes as usual, so that way
// leads by OASA's live times (scenario 'trip-lead', decision 72)
const LEAD_LINE = '550';
const leadArrivalsAt = code => timetableArrivalsAt(code).map(arrival => arrival.line === LEAD_LINE ? arrival : { ...arrival, minutes: arrival.minutes + 40 });
export const down = async () => { throw new Error('fake OASA: down'); };

export const ADMIN_TEST_PASSWORD = 'test-password';

export const scenarios = () => ({
    normal: site(),
    // OASA doesn't answer (and nothing is cached): every stop is unavailable
    'oasa-down': site({ oasaClient: { ...oasaClient, request: down } }),
    // OASA stopped answering a while ago: the last answers, marked stale
    'oasa-stale': withArrivals((req, res) => res.json({ stops: Object.fromEntries(codesOf(req).map(code => [code, {
        arrivals: arrivalsAt(code).map(a => ({ route: a.route, vehicle: '1', minutes: a.minutes, line: linesOf.get(code)?.[0] ?? null, to: { el: 'ΣΥΝΤΑΓΜΑ', en: 'SYNTAGMA' } })),
        updated: Date.now() - 2 * 60_000,
        stale: true,
    }])) })),
    // OASA's answers as the Trip page's ways can match them (timetableArrivalsAt)
    'trip-live': withArrivals((req, res) => res.json({ stops: Object.fromEntries(codesOf(req).map(code => [code, {
        arrivals: timetableArrivalsAt(code).sort((a, b) => a.minutes - b.minutes),
        updated: Date.now(),
        stale: false,
    }])) })),
    // Every bus 12 minutes or more away, the 550's first gone once a stop is
    // checked as another way is taken (laterArrivalsAt)
    'trip-gone': withArrivals((req, res) => res.json({ stops: Object.fromEntries(codesOf(req).map(code => [code, {
        arrivals: laterArrivalsAt(code, req.query.for === 'plan-take').sort((a, b) => a.minutes - b.minutes),
        updated: Date.now(),
        stale: false,
    }])) })),
    // Every bus far off but the 550's (leadArrivalsAt)
    'trip-lead': withArrivals((req, res) => res.json({ stops: Object.fromEntries(codesOf(req).map(code => [code, {
        arrivals: leadArrivalsAt(code).sort((a, b) => a.minutes - b.minutes),
        updated: Date.now(),
        stale: false,
    }])) })),
    // Each bus riding its route, found again stop after stop (ridingArrivalsAt)
    'trip-ride': withArrivals((req, res) => res.json({ stops: Object.fromEntries(codesOf(req).map(code => [code, {
        arrivals: ridingArrivalsAt(code).sort((a, b) => a.minutes - b.minutes),
        updated: Date.now(),
        stale: false,
    }])) })),
    // As 'trip-live', but only the quicker way's stop has buses coming, on
    // the way from Σταύρου 1 to Μενελάου 45 at noon (Agia Foteini, off the
    // T6 sooner): the Trip page offers it (decision 36); and the stop the
    // search ahead finds off the T6, for a rider followed on it (T14)
    'trip-quicker': withArrivals((req, res) => res.json({ stops: Object.fromEntries(codesOf(req).map(code => [code, {
        arrivals: code === QUICKER_STOP ? timetableArrivalsAt(code).sort((a, b) => a.minutes - b.minutes) : code === AHEAD_STOP ? aheadArrivals(code) : [],
        updated: Date.now(),
        stale: false,
    }])) })),
    // Over the per-visitor limit (server/oasa/limits.js)
    'oasa-limited': withArrivals((_req, res) => res.status(429).set('Retry-After', '30').json({ error: 'Too many new stops; try again shortly' })),
    // Neither OASA's nor STASY's website answers, nor apergia.gr
    'announcements-down': site({ fetch: down }),
    // Announcements, but no strike or closure among them
    'no-disruptions': site({ fetch: fakeNetwork({ calm: true }) }),
    // Lifts out of service at Kerameikos (no step-free access) and Omonia (one lift)
    'lifts-out': site({ fetch: fakeNetwork({ lifts: LIFTS_OUT }) }),
    // STASY's lift page doesn't answer: the lift status is unavailable, an
    // error above every answer that uses the metro
    'lifts-down': site({ fetch: fakeNetwork({ lifts: null }) }),
    // Before the first data build: no rail.json or bus-stops.json
    'no-data': site({ buildDir: mkdtempSync(join(tmpdir(), 'wayhop-nodata-')) }),
    // With the admin pages, behind this password (test/browser/admin.spec.js);
    // Omonia's lifts on M2 by STASY's names for them, for the station editor,
    // whose data is its own (editorCurated)
    admin: site({ env: { ADMIN_PASSWORD: ADMIN_TEST_PASSWORD }, fetch: fakeNetwork({ lifts: LIFTS_OUT }), curated: editorCurated() }),
    // Omonia's page can't be drawn: the error page (its failure isn't logged here)
    'broken-data': site({ buildDir: brokenData(), logError: () => {} }),
});
