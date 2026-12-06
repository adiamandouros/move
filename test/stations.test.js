import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import express from 'express';
import { loadConfig } from '../server/config.js';
import { createPages } from '../server/pages/index.js';
import { euro } from '../server/pages/fares.js';
import { loadTools } from '../server/pages/registry.js';
import { renderPages } from '../server/pages/index.js';
import { breadcrumb, firstAndLast, indexView, mainDestination, stationPage, stationView } from '../server/pages/stations.js';
import { rail } from './fixtures/rail.js';
import { athensDate } from '../tools/subway/client/network.js';
import { listen } from './support/listen.js';

// The station pages (/subway/stations/<id>), built from rail.json

const tools = loadTools();
const railFile = join(mkdtempSync(join(tmpdir(), 'stations-')), 'rail.json');
writeFileSync(railFile, JSON.stringify(rail));

let server;
let base;
before(async () => {
    const app = express();
    const pages = createPages(tools, { railFile, config: loadConfig({ SITE_URL: 'https://wayhop.example' }) });
    app.use(pages.router);
    app.use(pages.notFound);
    server = await listen(app);
    base = server.url;
});
after(() => server.close());

const get = async path => {
    const res = await fetch(base + path);
    return { status: res.status, html: await res.text() };
};
const main = html => html.match(/<main[^>]*>([\s\S]*)<\/main>/)[1];
// The page's text, as a reader sees it (Handlebars writes ' as &#x27;, html`` as &#39;)
const text = html => main(html).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ');

test('first and last trains are grouped by days that look the same', () => {
    const groups = firstAndLast(rail.lines.L1.directions.east.timetable, 1);
    assert.deepEqual(groups.map(g => g.days), [[1, 2, 3, 4, 5], [6, 0]]);
    // 05:30 + 2 min to reach x; 00:30 the next night + 2 min
    assert.equal(groups[0].first, 5.5 * 3600 + 120);
    assert.equal(groups[0].last, 24.5 * 3600 + 120);
});

test('service that runs into the next day is "all night" on both sides', () => {
    const groups = firstAndLast(rail.lines.L2.directions.east.timetable, 0);
    assert.deepEqual(groups.map(g => [g.days, g.first === null, g.last === null]), [
        [[1, 2, 3, 4, 5], false, false],
        [[6], false, true],
        [[0], true, false],
    ]);
});

test('a break of under an hour before the next day\'s first train is still "all night"', () => {
    // Saturday's night trains end at 05:15 on Sunday, Sunday's service starts at 05:30;
    // other nights end at 00:30
    const timetable = {
        profiles: [{ stops: [0, 1], offsets: [0, 120] }],
        patterns: [[[5.5 * 3600, 0], [24.5 * 3600, 0]], [[5.5 * 3600, 0], [29.25 * 3600, 0]]],
        days: [0, 0, 0, 0, 0, 0, 1],
    };
    assert.deepEqual(firstAndLast(timetable, 0).map(g => [g.days, g.first, g.last]), [
        [[1, 2, 3, 4, 5], 5.5 * 3600, 24.5 * 3600],
        [[6], 5.5 * 3600, null],
        [[0], null, 24.5 * 3600],
    ]);
});

test('the last stop of a direction has no departures', () => {
    assert.deepEqual(firstAndLast(rail.lines.L1.directions.east.timetable, 2), []);
});

// A line like M3 from Dimotiko Theatro: p → q → r, and on to s for some
// trains (s like the airport); STASY's times from p to each of them
function branching() {
    const r = structuredClone(rail);
    for (const [id, en] of [['p', 'Pi'], ['q', 'Qu'], ['r', 'Ro'], ['s', 'Sigma']]) r.stations[id] = { name: { en, el: en }, coords: [38, 23.7], lines: ['L3'] };
    const week = (weekdays, friday, saturday, sunday) => [sunday, weekdays, weekdays, weekdays, weekdays, friday, saturday];
    const H = 3600;
    r.lines.L3 = {
        name: 'L3', color: '#0057b8',
        directions: {
            out: {
                toward: { en: 'Ro / Sigma', el: 'Ro / Sigma' },
                stops: [
                    {
                        station: 'p', exits: [], hours: [
                            // Only as far as q: one later train; to r: most trains; on to s: some
                            { to: 'q', first: Array(7).fill(5.5 * H), last: week(24.5 * H, 25.5 * H, null, 24.5 * H) },
                            { to: 'r', first: week(5.5 * H, 5.5 * H, 5.5 * H, null), last: week(23.95 * H, 25.5 * H, null, 23.95 * H) },
                            { to: 's', first: Array(7).fill(5.5 * H), last: week(22.9 * H, 22.9 * H, 23.5 * H, 23.5 * H) },
                        ],
                    },
                    { station: 'q', exits: [], hours: [{ to: 'r', first: Array(7).fill(5.6 * H), last: Array(7).fill(24.6 * H) }] },
                    { station: 'r', exits: [] }, { station: 's', exits: [] },
                ],
                // Ten trains to r for each one on to s
                timetable: {
                    profiles: [{ stops: [0, 1, 2], offsets: [0, 120, 300] }, { stops: [0, 1, 2, 3], offsets: [0, 120, 300, 900] }],
                    patterns: [[...Array.from({ length: 10 }, (_, i) => [6 * H + i * 600, 0]), [7 * H, 1]]],
                    days: [0, 0, 0, 0, 0, 0, 0],
                },
            },
        },
    };
    return r;
}

test('STASY\'s times: the table for where most trains go, a sentence for each other destination', () => {
    const r = branching();
    const [out] = stationView(r, 'p', 'en', key => key).lines.find(l => l.key === 'l3').directions;
    assert.equal(out.timesToward, 'Ro');
    assert.deepEqual(out.times, [
        { days: 'stations.day.1-stations.day.4', first: '05:30', last: '23:57' },
        { days: 'stations.day.5', first: '05:30', last: '01:30' },
        { days: 'stations.day.6', first: '05:30', last: 'stations.all-night' },
        { days: 'stations.day.0', first: 'stations.all-night', last: '23:57' },
    ]);
    // Nearer: only the last train, later than the table's; further on: first and last, by days when they differ
    const [q, , s] = r.lines.L3.directions.out.stops[0].hours;
    const strings = { 'stations.other-further': 'To {name}: {times}.', 'stations.other-shorter': 'Only as far as {name}: {times}.', 'stations.other-first-last': 'first {first}, last {last}',
        'stations.other-last': 'last {last}', 'stations.other-every-day': '{times}, every day', 'stations.other-days': '{days}: {times}', 'stations.all-night': 'All night',
        ...Object.fromEntries(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => [`stations.day.${i}`, d])) };
    const english = stationView(r, 'p', 'en', key => strings[key] ?? key).lines.find(l => l.key === 'l3').directions[0];
    assert.deepEqual(english.others, [
        'Only as far as Qu: Mon-Thu: last 00:30; Fri: last 01:30; Sat: last All night; Sun: last 00:30.',
        'To Sigma: Mon-Fri: first 05:30, last 22:54; Sat, Sun: first 05:30, last 23:30.',
    ]);
    // The same every day: "every day"; a nearer one never later than the table's: nothing
    q.last = Array(7).fill(23 * 3600);
    s.last = Array(7).fill(22.9 * 3600);
    assert.deepEqual(stationView(r, 'p', 'en', key => strings[key] ?? key).lines.find(l => l.key === 'l3').directions[0].others, ['To Sigma: first 05:30, last 22:54, every day.']);
});

test('the table\'s destination is where most of the stop\'s trains go', () => {
    const r = branching();
    const direction = r.lines.L3.directions.out;
    assert.equal(mainDestination(direction.stops[0].hours, direction, 0).to, 'r');
    // Most trains on to s instead
    direction.timetable.patterns = [[[6 * 3600, 0], [6.5 * 3600, 1], [7 * 3600, 1]]];
    assert.equal(mainDestination(direction.stops[0].hours, direction, 0).to, 's');
});

test('a station with STASY\'s times shows its note, and the other destinations under the table, in both languages', () => {
    const { renderPage } = renderPages(tools);
    const english = text(renderPage(stationPage(branching(), 'p', { tools }), 'en'));
    for (const expected of [
        'Mon-Thu 05:30 23:57', 'Sat 05:30 All night', 'Sun All night 23:57',
        'Only as far as Qu: Mon-Thu: last 00:30; Fri: last 01:30; Sat: last All night; Sun: last 00:30.',
        'To Sigma: Mon-Fri: first 05:30, last 22:54; Sat, Sun: first 05:30, last 23:30.',
        'First and last trains from Pi toward Ro',
        'First and last trains from STASY\'s timetable, as of 01/10/2026.',
    ]) assert.ok(english.includes(expected), `"${expected}" in: ${english}`);
    assert.ok(!english.includes('OASA\'s timetable'));
    const greek = text(renderPage(stationPage(branching(), 'p', { tools }), 'el'));
    for (const expected of [
        'Προς Sigma: Δευ-Παρ: πρώτο 05:30, τελευταίο 22:54; Σάβ, Κυρ: πρώτο 05:30, τελευταίο 23:30.',
        'Πρώτα και τελευταία δρομολόγια από το πρόγραμμα της ΣΤΑΣΥ, όπως ήταν στις 01/10/2026.',
    ]) assert.ok(greek.includes(expected), `"${expected}" in: ${greek}`);
});

test('a station page shows lines, neighbours, where to ride, connections and times', async () => {
    const { status, html } = await get('/subway/stations/x');
    assert.equal(status, 200);
    assert.match(html, /<title>Cross metro station, Athens - Wayhop<\/title>/);
    assert.match(html, /<meta name="description" content="Cross metro station in Athens \(L1, L2\): which carriage/);
    assert.match(html, /<link rel="canonical" href="https:\/\/wayhop\.example\/subway\/stations\/x">/);
    assert.match(html, /<html lang="en"/);
    assert.match(html, /<a href="\/el\/subway\/stations\/x" hreflang="el"/);
    const t = text(html);
    for (const expected of [
        'L1 → toward Beta', 'Previous stop: Alpha', 'Next stop: Beta',
        'Changing to L2 toward Gamma: ride in the Near Front of the train.',
        'Unreliable data',
        'Mon-Fri 05:32 00:32', 'Sat, Sun 06:02 01:02',
        'L2 → toward Gamma', 'Sat 05:00 All night', 'Sun All night 00:00',
        // L2's times are STASY's, L1's the timetable's
        'First and last trains from STASY\'s timetable, as of 01/10/2026.',
        'From OASA\'s timetable, valid until 31/12/2099. Times are approximate.',
        // Each platform from the street
        'Step-free from the street: by elevator', 'Steps only: no step-free access to this platform', 'Step-free access: not known yet',
    ]) assert.ok(t.includes(expected), `"${expected}" in: ${t}`);
    // The note is the eastbound stop's: not where the westbound trains or L2's arrive
    assert.equal(t.split('Unreliable data').length - 1, 1);
    assert.match(html, /<li class="station-step-free station-step-free-none"><svg class="icon me-1"[^>]*><use href="[^"#]*#step-free"><\/use><\/svg>Steps only/);
    // A platform step-free by elevator: under the sections, that lifts can stop working, and STASY's page
    assert.match(html, /<p class="schedule-disclaimer"><svg[^>]*><use href="[^"#]*#step-free"><\/use><\/svg>Lifts can stop working at any time: see <a href="https:\/\/www\.stasy\.gr\/en\/[^"]+" target="_blank" rel="noopener">STASY&#39;s elevator page<span class="sr-only"> \(opens in a new tab\)<\/span><\/a>\.<\/p>/);
    assert.match(html, /aria-label="Train diagram showing where to stand: Back, Center \(elevator\)"/);
    // Under the sections, what the trains show
    assert.match(html, /<details class="diagram-legend" open>\s*<summary>What the train shows<\/summary>/);
    // No heading per line: each card names its line, as the page's h2s
    assert.doesNotMatch(html, /station-line-title/);
    assert.match(html, /<h2 class="leg-title" id="l1-[^"]+"><span class="line-pill pill-l line-l1">L1<\/span>/);
    assert.doesNotMatch(html, /<h4\b/);
    assert.match(html, /Changing to <span class="line-pill pill-m line-l2">L2<\/span> toward Gamma/);
    assert.match(html, /href="\/subway\/stations\/a">Alpha</);
    assert.match(html, /href="\/subway\?from=x"/);
    assert.match(html, /href="\/subway\?to=x"/);
    assert.match(html, /<a href="https:\/\/www\.google\.com\/maps\/dir\/\?api=1&amp;destination=38,23\.7&amp;travelmode=walking" class="[^"]+" target="_blank" rel="noopener">/);
    // Its star, on the sign's line (placed by its script), hidden until the
    // page's script shows it starred or not
    assert.match(html, /<div class="station-title">\s*<h1 class="station-name">[^]*?<\/h1>\s*<button type="button" class="favourite-btn/);
    assert.match(html, /<button type="button" class="favourite-btn btn btn-sm btn-outline-secondary rounded-pill" data-favourite="station" data-key="x" aria-pressed="false" hidden><svg class="icon me-1"[^>]*><use href="[^"#]*#favourite"><\/use><\/svg><span>Favourite<\/span><\/button>/);
});

test('arriving at a terminus shows the exit; leaving the first stop shows only times', async () => {
    const t = text((await get('/subway/stations/b')).html);
    assert.ok(t.includes('End of the line'));
    assert.ok(t.includes('Doors open on the left'));
    // Alpha starts the eastbound direction and ends the westbound one: one exit, one timetable
    const first = (await get('/subway/stations/a')).html;
    assert.equal(first.split('>Getting off here</h3>').length - 1, 1);
    assert.equal(first.split('>First and last trains</h3>').length - 1, 1);
    // No platform there is step-free, so nothing about lifts; its times are the timetable's, not STASY's
    assert.ok(!text(first).includes('Lifts can stop working'));
    assert.ok(!text(first).includes('STASY\'s timetable'));
});

test('the Greek page is in Greek, with Greek links', async () => {
    const { status, html } = await get('/el/subway/stations/x');
    assert.equal(status, 200);
    assert.match(html, /<title>Σταθμός μετρό Κόμβος - Wayhop<\/title>/);
    assert.match(html, /<html lang="el"/);
    const t = text(html);
    assert.ok(t.includes('L1 → προς Βήτα') && t.includes('Δευ-Παρ') && t.includes('Όλη τη νύχτα'), t);
    assert.ok(t.includes('Πρόσβαση από τον δρόμο χωρίς σκαλοπάτια: με ανελκυστήρα'), t);
    assert.match(html, /href="\/el\/subway\/stations\/a">Άλφα</);
    assert.match(html, /href="\/el\/subway\?from=x"/);
    assert.match(html, /data-favourite="station" data-key="x" aria-pressed="false" hidden>.*<span>Αγαπημένο<\/span><\/button>/);
    assert.match(html, /href="\/el\/subway\/stations"/);
    assert.match(html, /<link rel="alternate" hreflang="el" href="https:\/\/wayhop\.example\/el\/subway\/stations\/x">/);
});

test('structured data describes the station and its breadcrumb', async () => {
    const { html } = await get('/subway/stations/x');
    const data = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
    const [station, crumbs] = data['@graph'];
    assert.equal(station['@type'], 'SubwayStation');
    assert.deepEqual(station.geo, { '@type': 'GeoCoordinates', latitude: 38, longitude: 23.7 });
    assert.deepEqual(crumbs.itemListElement.map(i => i.item), [
        'https://wayhop.example/subway', 'https://wayhop.example/subway/stations', 'https://wayhop.example/subway/stations/x',
    ]);
});

test('the index lists every station by line, marking changes', async () => {
    const { status, html } = await get('/subway/stations');
    assert.equal(status, 200);
    const t = text(html);
    assert.ok(t.includes('Metro stations') && t.includes('Line 1') && t.includes('Line 2'));
    assert.ok(t.includes('Cross · Change to L2'), t);
    assert.equal((html.match(/href="\/subway\/stations\/[a-z]+"/g) ?? []).length, 5);
    // In search results and the tab, worded the way people search; the page keeps its name
    assert.match(html, /<title>Athens metro stations: Lines 1, 2 and 3 - Wayhop<\/title>/);
    assert.match(html, /<h1 class="fw-semibold mb-2">Metro stations<\/h1>/);
});

test('the index names the lines as people do: by colour, and line 1 as Ilektrikos (ISAP)', async () => {
    assert.ok(text((await get('/subway/stations')).html).includes('Line 1 is the green line, also called Elektrikos, Line 2 the red and Line 3 the blue.'));
    const { html } = await get('/el/subway/stations');
    assert.ok(text(html).includes('η Γραμμή 1 είναι η πράσινη, ο Ηλεκτρικός (πρώην ΗΣΑΠ), η Γραμμή 2 η κόκκινη και η Γραμμή 3 η μπλε.'));
    assert.match(html, /<title>Σταθμοί μετρό Αθήνας: Γραμμή 1 \(Ηλεκτρικός\), 2 και 3 - Wayhop<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]*από τον Ηλεκτρικό \(ΗΣΑΠ\) ως τη Γραμμή 3/);
});

test('a line 1 station is named in search results as people search for it: Ilektrikos, ISAP', () => {
    // Cross, as if it were on M1
    const onM1 = { ...rail, lines: { ...rail.lines, M1: rail.lines.L1 }, stations: { ...rail.stations, x: { ...rail.stations.x, lines: ['M1', 'L2'] } } };
    const page = stationPage(onM1, 'x', { tools, origin: 'https://wayhop.example' });
    assert.deepEqual([page.title, page.description], ['stations.station-title-m1', 'stations.description-m1']);
    const { renderPage } = renderPages(tools, loadConfig({ SITE_URL: 'https://wayhop.example' }));
    const el = renderPage(page, 'el');
    assert.match(el, /<title>Σταθμός μετρό Κόμβος \(Ηλεκτρικός\) - Wayhop<\/title>/);
    assert.match(el, /<meta name="description" content="Σταθμός μετρό Κόμβος \(L1, L2\), στον Ηλεκτρικό \(πρώην ΗΣΑΠ\): σε ποιο βαγόνι/);
    assert.match(renderPage(page, 'en'), /<title>Cross metro station, Athens - Wayhop<\/title>/);
    // A station on other lines keeps the plain ones
    assert.match(renderPage(stationPage(rail, 'x', { tools }), 'el'), /<title>Σταθμός μετρό Κόμβος - Wayhop<\/title>/);
});

test('an unknown station is a 404', async () => {
    assert.equal((await get('/subway/stations/nope')).status, 404);
    assert.equal((await get('/el/subway/stations/nope')).status, 404);
});

test('the sitemap lists the station pages in both languages', async () => {
    const xml = (await get('/sitemap.xml')).html;
    for (const path of ['/subway/stations', '/subway/stations/x', '/el/subway/stations/c']) {
        assert.ok(xml.includes(`<loc>https://wayhop.example${path}</loc>`), path);
    }
});

test('the pages follow a rebuilt rail.json without a restart', async () => {
    const renamed = structuredClone(rail);
    renamed.stations.x.name.en = 'Crossing';
    writeFileSync(railFile, JSON.stringify(renamed));
    utimesSync(railFile, new Date(), new Date(Date.now() + 5000));
    assert.match((await get('/subway/stations/x')).html, /<h1[^>]*><span class="station-sign sign-l">Crossing<\/span><\/h1>/);
    writeFileSync(railFile, JSON.stringify(rail));
    utimesSync(railFile, new Date(), new Date(Date.now() + 10_000));
});

test('the subway page links to the station index', async () => {
    assert.match((await get('/subway')).html, /href="\/subway\/stations">All metro stations</);
});

test('a station page is a page like the others: title and description with its values, structured data, strings', () => {
    const page = stationPage(rail, 'x', { tools, origin: 'https://wayhop.example' });
    assert.deepEqual([page.path, page.title, page.description, page.active, page.ad], ['/subway/stations/x', 'stations.station-title', 'stations.description', 'subway', 'station']);
    assert.deepEqual(page.values('el'), { name: 'Κόμβος', lines: 'L1, L2' });
    assert.equal(page.structuredData('en', key => key)['@graph'][0].name, 'Cross');
    // Its strings: its own and the subway page's
    assert.ok(page.strings.en['stations.next'] && page.strings.el['subway.doors-left']);
    const index = stationPage(rail, null, { tools });
    assert.deepEqual([index.path, index.title, index.values], ['/subway/stations', 'stations.page-title', undefined]);
});

test('a string a station page needs but doesn\'t have fails, as in every other view', () => {
    const { renderPage } = renderPages(tools);
    // Without the subway page's strings (its train positions, among others)
    const withoutSubway = tools.map(t => t.id === 'subway' ? { ...t, strings: {} } : t);
    assert.throws(() => renderPage(stationPage(rail, 'x', { tools: withoutSubway }), 'el'), /There's no string "subway\.[\w.-]+" \(el\)/);
});

test('a page\'s own strings go to the browser only when it has scripts of its own', () => {
    const { pages, renderPage } = renderPages(tools);
    const sent = html => JSON.parse(html.match(/<script type="application\/json" id="strings">(.*?)<\/script>/)[1]);
    const station = sent(renderPage(stationPage(rail, 'x', { tools }), 'en'));
    assert.equal(station['stations.next'], undefined);
    assert.equal(station['shell.new-tab'], '(opens in a new tab)');
    assert.equal(sent(pages['/subway'])['subway.doors-left'], tools.find(t => t.id === 'subway').strings.en['subway.doors-left']);
});

test('the breadcrumb: from the subway page to the page itself, in the views and the structured data alike', () => {
    const s = key => ({ 'stations.subway': 'Subway', 'stations.title': 'Metro stations' })[key] ?? key;
    assert.deepEqual(breadcrumb(rail, 'x', 'el', s), [
        { name: 'Subway', path: '/subway' }, { name: 'Metro stations', path: '/subway/stations' }, { name: 'Κόμβος', path: '/subway/stations/x' },
    ]);
    assert.deepEqual(breadcrumb(rail, null, 'en', s).map(c => c.path), ['/subway', '/subway/stations']);
    assert.deepEqual(stationView(rail, 'x', 'en', s).crumbs, breadcrumb(rail, 'x', 'en', s));
    assert.deepEqual(indexView(rail, 'en', s).crumbs, breadcrumb(rail, null, 'en', s));
});

// The sitemap's dates (decision 85): drawn from rail.json, a station's page
// keeps its date until it changes
test('a station page keeps its date in the sitemap until its page changes; a look with nothing changed doesn\'t pass', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'station-dates-'));
    const [file, railCopy] = [join(dir, 'page-dates.json'), join(dir, 'rail.json')];
    // With a tram network, empty: the tram's index is one of the pages
    const withTram = { ...rail, tram: { stations: {}, lines: {} } };
    writeFileSync(railCopy, JSON.stringify(withTram));
    const config = loadConfig({ SITE_URL: 'https://wayhop.example' });
    /** @param {() => Promise<boolean>} [pass] */
    const start = (pass = async () => false) => {
        createPages(tools, { railFile: railCopy, config, pageDatesFile: file, schedule: run => { pass = run; } });
        return () => pass();
    };
    const read = () => JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(await start()(), true);
    assert.equal(read()['/el/subway/stations/x'][1], athensDate());
    // As if dated long ago; after a restart, nothing changed, so every page keeps its date
    const old = Object.fromEntries(Object.entries(read()).map(([path, [print]]) => [path, [print, '2026-01-01']]));
    writeFileSync(file, JSON.stringify(old));
    const pass = start();
    assert.equal(await pass(), true);
    assert.deepEqual(read(), old);
    // Gamma renamed: its page, the index and Cross (its neighbour on L2) change; Alpha and Beta, on L1 only, don't
    writeFileSync(railCopy, JSON.stringify({ ...withTram, stations: { ...rail.stations, c: { ...rail.stations.c, name: { en: 'Gamma Square', el: 'Πλατεία Γάμμα' } } } }));
    utimesSync(railCopy, new Date(), new Date(Date.now() + 5_000));
    assert.equal(await pass(), true);
    const dates = read();
    for (const path of ['/subway/stations/c', '/el/subway/stations/c', '/subway/stations', '/subway/stations/x']) assert.equal(dates[path][1], athensDate(), path);
    for (const path of ['/subway/stations/a', '/el/subway/stations/b', '/about', '/el/trip']) assert.equal(dates[path][1], '2026-01-01', path);
    assert.equal(await pass(), false);
});

test('the pass draws one page at a time, so what else is waiting (visitors\' requests) runs in between', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'station-dates-'));
    const railCopy = join(dir, 'rail.json');
    writeFileSync(railCopy, JSON.stringify({ ...rail, tram: { stations: {}, lines: {} } }));
    /** @type {() => Promise<boolean>} */
    let pass = async () => false;
    createPages(tools, { railFile: railCopy, schedule: run => { pass = run; } });
    // Something else waiting all along, counted each time it gets to run
    let others = 0;
    let passing = true;
    const other = () => { others++; if (passing) setImmediate(other); };
    setImmediate(other);
    const passed = pass();
    // Drawn in one go, the pass would be over before the other ran once
    assert.equal(others, 0);
    assert.equal(await passed, true);
    passing = false;
    // At least every other page of the 30 (the site's 9, the 4 stations and
    // their index, the tram's index, in each language); once a page now
    assert.ok(others >= 15, `ran ${others} times`);
});

test('before rail.json is there, the pass waits: the station pages would look gone and lose their dates', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'station-dates-'));
    /** @type {() => Promise<boolean>} */
    let pass = async () => true;
    createPages(tools, { railFile: join(dir, 'rail.json'), pageDatesFile: join(dir, 'page-dates.json'), schedule: run => { pass = run; } });
    assert.equal(await pass(), false);
});

test('a page that can\'t be drawn stops the pass and keeps every date: none dropped', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'station-dates-'));
    const [file, railCopy] = [join(dir, 'page-dates.json'), join(dir, 'rail.json')];
    writeFileSync(file, JSON.stringify({ '/subway/stations/x': ['old', '2026-01-01'] }));
    // No tram network: its index can't be drawn
    writeFileSync(railCopy, JSON.stringify(rail));
    /** @type {() => Promise<boolean>} */
    let pass = async () => true;
    const errors = [];
    const log = console.error;
    console.error = message => errors.push(message);
    try {
        createPages(tools, { railFile: railCopy, pageDatesFile: file, schedule: run => { pass = run; } });
        assert.equal(await pass(), false);
    } finally {
        console.error = log;
    }
    assert.match(errors.join('\n'), /\[pages\] Couldn't work out when the pages changed, for the sitemap: /);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { '/subway/stations/x': ['old', '2026-01-01'] });
});

test('a station page links to Info\'s closing times by the section\'s name, the Airport to getting to the airport', () => {
    const { renderPage } = renderPages(tools);
    const info = tools.find(t => t.id === 'info').strings;
    const en = renderPage(stationPage(rail, 'x', { tools }), 'en');
    assert.ok(en.includes(`<a href="/info#hours">${info.en['info.hours']}</a> of the metro and the tram, with the exceptions.`));
    assert.doesNotMatch(en, /info#airport/);
    const el = renderPage(stationPage(rail, 'x', { tools }), 'el');
    assert.ok(el.includes(`<a href="/el/info#hours">${info.el['info.hours']}</a> μετρό και τραμ, με τις εξαιρέσεις.`));
    // The Airport (Cross, as if it were the Airport)
    const airport = structuredClone(rail);
    airport.stations.airport = airport.stations.x;
    for (const line of Object.values(airport.lines)) for (const direction of Object.values(line.directions)) {
        direction.stops = direction.stops.map(stop => stop.station === 'x' ? { ...stop, station: 'airport' } : stop);
    }
    assert.ok(renderPage(stationPage(airport, 'airport', { tools }), 'el').includes(`<a href="/el/info#airport">${info.el['info.airport']}</a>: μετρό, Προαστιακός και λεωφορεία express, με τις τιμές.`));
    // Only those two names, of Info's strings
    assert.deepEqual(Object.keys(stationPage(rail, 'x', { tools }).strings.en).filter(key => key.startsWith('info.')), ['info.hours', 'info.airport']);
});

test('the Airport\'s page says it needs the airport ticket, with Info\'s prices; another station says nothing of tickets', () => {
    const { renderPage } = renderPages(tools);
    const { fares } = tools.find(t => t.id === 'info').data;
    const airport = structuredClone(rail);
    airport.stations.airport = airport.stations.x;
    for (const line of Object.values(airport.lines)) for (const direction of Object.values(line.directions)) {
        direction.stops = direction.stops.map(stop => stop.station === 'x' ? { ...stop, station: 'airport' } : stop);
    }
    const en = renderPage(stationPage(airport, 'airport', { tools }), 'en');
    assert.ok(en.includes(`Needs the airport ticket: ${euro(fares.airport.price, 'en', false)}, or ${euro(fares.airport.return, 'en', false)} return (valid ${fares.airport.days} days), the same on the metro and the suburban railway.`));
    const el = renderPage(stationPage(airport, 'airport', { tools }), 'el');
    assert.ok(el.includes(`Χρειάζεται το εισιτήριο του αεροδρομίου: ${euro(fares.airport.price, 'el', false)}, ή ${euro(fares.airport.return, 'el', false)} μετ`));
    assert.ok(el.includes(`(ισχύει ${fares.airport.days} ημέρες), το ίδιο στο μετρό και στον Προαστιακό.`));
    // The page itself, not the strings it sends its scripts
    const content = html => html.slice(0, html.indexOf('id="strings"'));
    assert.match(content(en), /Needs the airport ticket/);
    assert.doesNotMatch(content(renderPage(stationPage(rail, 'x', { tools }), 'en')), /Needs (the airport|a Hellenic Train) ticket/);
});
