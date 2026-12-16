import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import express from 'express';
import { loadConfig } from '../server/config.js';
import { createPages, renderPages } from '../server/pages/index.js';
import { loadTools } from '../server/pages/registry.js';
import { stringGetter } from '../server/pages/i18n.js';
import {
    firstAndLastByDate, suburbanIndexView, suburbanStationPage, suburbanStationView, tramIndexView, tramStopPage, tramStopView,
} from '../server/pages/network-stations.js';
import { stationView } from '../server/pages/stations.js';
import { STASY_LIFTS_PAGE } from '../public/js/core/metro.js';
import { browserModule, strings } from './support/browser-modules.js';
import { listen } from './support/listen.js';

// The tram's and the suburban railway's station pages (decision 55): one page
// per network, joined by the walks between them, from the browser tests' data
// (the tram in rail.json, the railway's trains of 20–25 Oct in trains.json)

const rail = JSON.parse(readFileSync(new URL('./browser/data/rail.json', import.meta.url), 'utf8'));
const trains = JSON.parse(readFileSync(new URL('./browser/data/trains.json', import.meta.url), 'utf8'));
const TODAY = '2026-10-21'; // a Wednesday
const tools = loadTools();
const s = lang => stringGetter(strings(lang), lang);
const en = s('en');
// What a reader sees of a piece of HTML
const text = html => String(html).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ').trim();
const cards = view => view.lines.flatMap(line => line.directions);

test('first and last trains by date: only trains that go on from the stop, none on a date with no trains', () => {
    // Stops 0 → 1 → 2; one train turns back at 1
    const timetable = {
        profiles: [{ stops: [0, 1, 2], offsets: [0, 120, 300] }, { stops: [0, 1], offsets: [0, 120] }],
        patterns: [[], [[5 * 3600, 0], [22 * 3600, 0], [23 * 3600, 1]], [[6 * 3600, 0]]],
        days: [0, 0, 0, 0, 0, 0, 0],
        dates: { '2026-10-21': 1, '2026-10-22': 2 },
    };
    assert.deepEqual(firstAndLastByDate(timetable, 1, ['2026-10-21', '2026-10-22', '2026-10-23']), [
        { date: '2026-10-21', first: 5 * 3600 + 120, last: 22 * 3600 + 120 },
        { date: '2026-10-22', first: 6 * 3600 + 120, last: 6 * 3600 + 120 },
        { date: '2026-10-23', first: null, last: null },
    ]);
    assert.deepEqual(firstAndLastByDate(timetable, 2, ['2026-10-21']), [{ date: '2026-10-21', first: null, last: null }], 'the last stop: no departures');
});

test('a tram stop\'s page: its own sign, the walk to the metro station of the same name, a card per direction leaving, step-free from the street', () => {
    const view = tramStopView(rail, 'syntagma', 'en', en, trains);
    assert.equal(view.plannerId, 'syntagma-tram', 'the planner\'s id, as Syntagma the metro station has its own');
    assert.equal(text(view.here), 'Tram stop on');
    assert.match(String(view.favourite), /data-favourite="station" data-key="syntagma-tram"/);
    assert.equal(view.changes.length, 1);
    assert.match(String(view.changes[0].text), /<a href="\/subway\/stations\/syntagma">Syntagma<\/a>/);
    assert.match(text(view.changes[0].text), /M2 , M3 Syntagma · ~4' about 4 minutes on foot/);
    // Syntagma is T6's end: one direction leaves from here ("toward" for
    // screen readers, before the sign)
    assert.deepEqual(cards(view).map(card => text(card.endSign)), ['toward Pikrodafni']);
    const [card] = cards(view);
    assert.equal(card.previous, null);
    assert.deepEqual(card.next, { href: '/tram/stops/zappeio', name: 'Zappio' });
    assert.deepEqual(card.stepFree, { text: 'Step-free from the street', none: false }, 'every tram stop (decision 101)');
    assert.deepEqual(card.times.map(row => row.days), ['Mon-Thu', 'Fri', 'Sat', 'Sun']);
    assert.equal(card.arriving, null, 'no exits recorded for the tram');
    assert.ok(!view.lifts && !view.liftCaution, 'no lifts: no lift status, no lift caution');
    assert.deepEqual(view.timetable.gtfs, { old: true, date: '31/10/2026' }, 'the metro\'s feed, which ended on 31 Oct');
});

// Decision 101: every tram stop is at street level, reached without steps;
// there are no lifts, so no lift caution. The railway's is not known yet.
test('every tram stop\'s cards say step-free from the street, in both languages; a rail.json from before says not known yet, as the railway\'s', () => {
    const tram = rail.tram;
    for (const id of Object.keys(tram.stations)) {
        const view = tramStopView(rail, id, 'en', en, trains);
        assert.ok(cards(view).length && cards(view).every(card => card.stepFree.text === 'Step-free from the street'), id);
        assert.equal(view.liftCaution, undefined, id);
    }
    assert.deepEqual(cards(tramStopView(rail, 'fix', 'el', s('el'))).map(card => card.stepFree.text), ['Πρόσβαση από τον δρόμο χωρίς σκαλοπάτια', 'Πρόσβαση από τον δρόμο χωρίς σκαλοπάτια']);
    // Deployed before the build that adds it: the old file
    const old = structuredClone(rail);
    for (const line of Object.values(old.tram.lines)) for (const direction of Object.values(line.directions)) for (const stop of direction.stops) delete stop.stepFree;
    assert.ok(cards(tramStopView(old, 'fix', 'en', en)).every(card => card.stepFree.text === 'Step-free access: not known yet'));
    assert.ok(cards(suburbanStationView(rail, trains, 'piraeus', 'en', en, TODAY)).every(card => card.stepFree.text === 'Step-free access: not known yet'));
});

test('a tram stop named as a metro station elsewhere isn\'t joined to it: Kallithea on T7 is not M1\'s Kallithea', () => {
    const view = tramStopView(rail, 'kallithea', 'en', en, trains);
    assert.equal(view.plannerId, 'kallithea-tram');
    assert.deepEqual(view.changes, []);
    assert.equal(cards(view).length, 2, 'both directions of T7 leave from here');
    assert.ok(cards(view).every(card => card.previous && card.next));
});

test('a metro station\'s page lists the walks to the tram and the suburban railway', () => {
    const syntagma = stationView(rail, 'syntagma', 'en', en, trains);
    assert.equal(syntagma.changes.length, 1);
    assert.match(String(syntagma.changes[0].text), /<a href="\/tram\/stops\/syntagma">Syntagma<\/a>/);
    assert.match(String(syntagma.changes[0].text), /line-t6/);
    const piraeus = stationView(rail, 'piraeus', 'el', s('el'), trains);
    const toTrain = piraeus.changes.find(change => String(change.text).includes('/suburban/stations/piraeus'));
    assert.ok(toTrain, 'Piraeus links to the railway\'s Piraeus');
    assert.match(toTrain.note, /Ο σταθμός του Προαστιακού/, 'with the walk\'s note, in Greek');
    assert.deepEqual(stationView(rail, 'kallithea', 'en', en, trains).changes, []);
    assert.deepEqual(stationView(rail, 'syntagma', 'en', en).changes.length, 1, 'without trains.json, the tram\'s walks still');
});

// The rider, 6 December 2026: at the Airport, Koropi, Paiania-Kantza and
// Pallini the metro and the suburban railway share the platforms
test('a station on the same platforms as the other network\'s says so in its changes, with the change\'s symbol, not the walk\'s', () => {
    const koropi = suburbanStationView(rail, trains, 'koropi', 'en', en, TODAY);
    assert.equal(text(koropi.changes[0].text), 'M3 Koropi · Same platform');
    assert.match(String(koropi.changes[0].text), /<a href="\/subway\/stations\/koropi">Koropi<\/a>/);
    assert.equal(koropi.changes[0].symbol, 'change-trains');
    const { renderPage } = renderPages(tools, loadConfig({}));
    const page = renderPage(suburbanStationPage(rail, trains, 'koropi', { tools, today: TODAY }), 'en');
    assert.match(page, /<ul class="list-unstyled station-changes mb-4">\s*<li><svg class="icon me-1" aria-hidden="true"><use href="[^"]*#change-trains"><\/use><\/svg>/);
    const airport = stationView(rail, 'airport', 'el', s('el'), trains);
    assert.deepEqual(airport.changes.map(change => [text(change.text), change.symbol]), [['A1 , A2 Αεροδρόμιο · Ίδια αποβάθρα', 'change-trains']]);
    // Doukissis Plakentias is two stations, a walk apart
    const doukissis = stationView(rail, 'doukissis-plakentias', 'en', en, trains);
    assert.match(text(doukissis.changes[0].text), /· ~4' about 4 minutes on foot$/);
    assert.equal(doukissis.changes[0].symbol, 'walk');
});

test('a suburban station\'s page: by its own id, its trains by date from today, toward where each ends', () => {
    const view = suburbanStationView(rail, trains, 'piraeus', 'en', en, TODAY);
    assert.equal(view.plannerId, 'piraeus-suburban');
    assert.equal(text(view.here), 'Suburban railway station on');
    assert.match(String(view.changes[0].text), /<a href="\/subway\/stations\/piraeus">Piraeus<\/a>/);
    assert.match(view.changes[0].note, /isn’t in the metro’s building/);
    assert.equal(view.ticket, null, 'inside OASA\'s ticket');
    // Piraeus is where A1 and A4 begin
    assert.deepEqual(cards(view).map(card => text(card.lineBadge) + ' ' + text(card.endSign)), ['A1 toward Airport', 'A4 toward Kiato']);
    const [a1] = cards(view);
    assert.deepEqual(a1.times.map(row => row.days), ['Today, Wed 21/10', 'Thu 22/10', 'Fri 23/10', 'Sat 24/10', 'Sun 25/10'], 'yesterday left out');
    assert.ok(a1.times.every(row => /^\d\d:\d\d$/.test(row.first) && /^\d\d:\d\d$/.test(row.last) && row.none === null));
    assert.deepEqual(view.timetable, { suburban: true });
    assert.ok(!view.lifts);
});

test('a suburban station outside OASA\'s ticket says the ticket it needs, the Airport the airport ticket with its prices; a date with no trains says "No trains"', () => {
    const quiet = structuredClone(trains);
    quiet.dates['2026-10-22'] = [];
    const view = suburbanStationView(rail, quiet, 'airport', 'en', en, TODAY);
    assert.equal(view.ticket, en('stations.airport-ticket'));
    assert.match(view.ticket, /^Needs the airport ticket: €\d+, or €\d+ return \(valid \d+ days\), the same on the metro and the suburban railway\. Ordinary tickets and passes don't cover the airport\.$/);
    assert.match(suburbanStationView(rail, trains, 'airport', 'el', s('el'), TODAY).ticket, /^Χρειάζεται το εισιτήριο του αεροδρομίου: €\d+, ή €\d+ μετ' επιστροφής \(ισχύει \d+ ημέρες\)/);
    assert.equal(suburbanStationView(rail, trains, 'megara', 'en', en, TODAY).ticket, 'Needs a Hellenic Train ticket, as OASA\'s ticket doesn\'t cover Megara.');
    assert.equal(view.plannerId, 'airport-suburban');
    const rows = cards(view)[0].times;
    assert.deepEqual(rows[1], { days: 'Thu 22/10', first: '', last: '', none: 'No trains' });
    const greek = suburbanStationView(rail, trains, 'airport', 'el', s('el'), TODAY);
    assert.equal(cards(greek)[0].times[0].days, 'Σήμερα, Τετ 21/10');
});

test('the two stations at SKA link to each other, with the footbridge\'s note', () => {
    const view = suburbanStationView(rail, trains, 'ska-a3', 'en', en, TODAY);
    assert.equal(view.plannerId, 'ska-a3');
    assert.match(String(view.changes[0].text), /<a href="\/suburban\/stations\/ska">/);
    assert.match(view.changes[0].note, /footbridge/);
});

test('the indexes: each line\'s stops in order, the metro to change to, and the other networks\' indexes', () => {
    const tram = tramIndexView(rail, 'en', en);
    assert.deepEqual(tram.lines.map(line => line.key), ['t6', 't7']);
    const syntagma = tram.lines[0].stops[0];
    assert.equal(syntagma.href, '/tram/stops/syntagma');
    assert.match(String(syntagma.changes), /line-m2[^]*line-m3/);
    assert.deepEqual(tram.seeAlso.map(link => link.href), ['/subway/stations', '/suburban/stations']);

    const suburban = suburbanIndexView(rail, trains, 'en', en);
    assert.deepEqual(suburban.lines.map(line => line.key), ['a1', 'a2', 'a3', 'a4']);
    const piraeus = suburban.lines[0].stops.find(stop => stop.href === '/suburban/stations/piraeus');
    assert.match(String(piraeus.changes), /line-m1/);
    assert.doesNotMatch(String(piraeus.changes), /line-a4/, 'lines sharing the track aren\'t a change');
    assert.deepEqual(suburban.seeAlso.map(link => link.href), ['/subway/stations', '/tram/stops']);
});

test('the pages\' titles and structured data: a light rail station and a train station', () => {
    const tram = tramStopPage(rail, 'neo-faliro', { tools, origin: 'https://wayhop.example', trains });
    assert.equal(tram.path, '/tram/stops/neo-faliro');
    assert.deepEqual(tram.values('el'), { name: 'Νέο Φάληρο', lines: 'T7' });
    const data = tram.structuredData('en', en);
    assert.equal(data['@graph'][0]['@type'], 'LightRailStation');
    assert.equal(data['@graph'][0].url, 'https://wayhop.example/tram/stops/neo-faliro');
    assert.deepEqual(data['@graph'][1].itemListElement.map(item => item.item), ['https://wayhop.example/subway', 'https://wayhop.example/tram/stops', 'https://wayhop.example/tram/stops/neo-faliro']);

    const train = suburbanStationPage(rail, trains, 'kifisias', { tools, origin: 'https://wayhop.example' });
    assert.equal(train.structuredData('en', en)['@graph'][0]['@type'], 'TrainStation');
    assert.deepEqual(train.values('en'), { name: 'Kifisias', lines: 'A1, A2' });
});

test('stationPath: a planner station\'s page, a tram stop and a suburban station by their own ids', async () => {
    const { stationPath } = await browserModule('public/js/core/metro.js');
    const { withSuburban, withTram } = await import('../tools/subway/client/network.js');
    const joined = withSuburban(withTram(rail), trains, TODAY);
    assert.equal(stationPath(joined, 'syntagma'), '/subway/stations/syntagma');
    assert.equal(stationPath(joined, 'syntagma-tram'), '/tram/stops/syntagma');
    assert.equal(stationPath(joined, 'zappeio'), '/tram/stops/zappeio');
    assert.equal(stationPath(joined, 'piraeus-suburban'), '/suburban/stations/piraeus');
    assert.equal(stationPath(joined, 'megara'), '/suburban/stations/megara');
});

// ── Over HTTP ──────────────────────────────────────────────────────────────

const dir = mkdtempSync(join(tmpdir(), 'network-stations-'));
const railFile = join(dir, 'rail.json');
const trainsFile = join(dir, 'trains.json');
writeFileSync(railFile, JSON.stringify(rail));

let server;
let get;
before(async () => {
    const app = express();
    const pages = createPages(tools, { railFile, trainsFile, config: loadConfig({ SITE_URL: 'https://wayhop.example' }) });
    app.use(pages.router);
    app.use(pages.notFound);
    app.use((err, _req, res, _next) => res.status(err.status ?? 500).send(''));
    server = await listen(app);
    get = async path => {
        const res = await fetch(server.url + path);
        return { status: res.status, html: await res.text() };
    };
});
after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
});

test('before trains.json is built, the railway\'s pages can\'t be drawn yet (503); the tram\'s can', async () => {
    assert.equal((await get('/suburban/stations/piraeus')).status, 503);
    assert.equal((await get('/tram/stops/syntagma')).status, 200);
});

test('the pages in both languages, a 404 for a stop that isn\'t one, and the sitemap', async () => {
    writeFileSync(trainsFile, JSON.stringify(trains));
    // Titles in search results and the tab: English says "Athens" (people
    // searching in English often mean somewhere else), the indexes their lines
    for (const [path, title] of [
        ['/tram/stops', 'Athens tram stops: Lines 6 and 7'], ['/el/tram/stops', 'Στάσεις τραμ Αθήνας: Γραμμές 6 και 7'],
        ['/tram/stops/syntagma', 'Syntagma tram stop, Athens'], ['/el/tram/stops/syntagma', 'Στάση τραμ Σύνταγμα'],
        ['/suburban/stations', 'Athens suburban railway \\(Proastiakos\\) stations'], ['/el/suburban/stations', 'Σταθμοί Προαστιακού Αθήνας'],
        ['/suburban/stations/piraeus', 'Piraeus suburban railway station, Athens'],
        ['/el/suburban/stations/megara', 'Σταθμός Προαστιακού Μέγαρα'],
    ]) {
        const { status, html } = await get(path);
        assert.equal(status, 200, path);
        assert.match(html, new RegExp(`<title>${title} - Wayhop</title>`), path);
    }
    // The indexes keep their names on the page
    assert.match((await get('/tram/stops')).html, /<h1 class="fw-semibold mb-2">Tram stops<\/h1>/);
    assert.match((await get('/suburban/stations/piraeus')).html, /<meta name="description" content="Piraeus suburban railway \(Proastiakos\) station in Athens/);
    const { html } = await get('/tram/stops/syntagma');
    assert.match(html, /href="\/subway\?from=syntagma-tram"/, 'planned from the planner\'s id');
    assert.ok(!html.includes('id="lift-status"'), 'no lift status: STASY lists the metro\'s lifts');
    assert.match(html, /<li class="station-step-free"><svg class="icon me-1"[^>]*><use href="[^"#]*#step-free"><\/use><\/svg>Step-free from the street<\/li>/, 'step-free (decision 101)');
    // The lift caution links to STASY's lift page, as a metro station's page does
    assert.ok(!html.includes(STASY_LIFTS_PAGE.en), 'no lifts, no lift caution');
    assert.ok((await get('/subway/stations/syntagma')).html.includes(STASY_LIFTS_PAGE.en));
    for (const path of ['/tram/stops/kifisia', '/suburban/stations/syntagma', '/tram/stops/constructor', '/el/suburban/stations/__proto__']) {
        assert.equal((await get(path)).status, 404, path);
    }
    const sitemap = (await get('/sitemap.xml')).html;
    for (const path of ['/tram/stops', '/tram/stops/syntagma', '/el/tram/stops/syntagma', '/suburban/stations', '/suburban/stations/chalkida', '/el/suburban/stations/chalkida']) {
        assert.ok(sitemap.includes(`https://wayhop.example${path}<`), path);
    }
});

// The station pages share one card per direction (station-direction.hbs)
test('a tram stop\'s first and last times say trams, the metro\'s and the railway\'s trains; Greek says «δρομολόγια» for both', async () => {
    const tram = (await get('/tram/stops/syntagma')).html;
    assert.match(tram, />First and last trams<\/h3>/);
    assert.match(tram, /aria-label="First and last trams from Syntagma toward Pikrodafni"/, 'the table, for screen readers');
    assert.match(tram, /<caption class="sr-only">First and last trams from Syntagma toward Pikrodafni<\/caption>/);
    assert.doesNotMatch(tram, /First and last trains/);
    // The railway's rows are by date: drawn on a day of the test data's trains
    const { renderPage } = renderPages(tools, loadConfig({}));
    const suburban = renderPage(suburbanStationPage(rail, trains, 'piraeus', { tools, today: TODAY }), 'en');
    for (const [name, page] of [['metro', (await get('/subway/stations/syntagma')).html], ['suburban', suburban]]) {
        assert.match(page, />First and last trains<\/h3>/, name);
        assert.match(page, /<caption class="sr-only">First and last trains from /, name);
        assert.doesNotMatch(page, /First and last trams/, name);
    }
    const greek = (await get('/el/tram/stops/syntagma')).html;
    assert.match(greek, />Πρώτα και τελευταία δρομολόγια<\/h3>/);
    assert.match(greek, /<caption class="sr-only">Πρώτα και τελευταία δρομολόγια από Σύνταγμα προς /);
});

// Greek puts a name after προς or από in the accusative (public/js/core/greek.js):
// Google and screen readers read "M1 → προς Πειραιάς" on every M1 station page
test('a Greek station page says where its trains go as Greek does: “προς Πειραιά”, “από Πειραιά”, its sign still “Πειραιάς”', async () => {
    const omonia = (await get('/el/subway/stations/omonia')).html;
    assert.match(omonia, /<span class="sr-only">προς Πειραιά<\/span><span aria-hidden="true"><span class="station-sign[^"]*">Πειραιάς<\/span><\/span>/);
    assert.ok(text(omonia).includes('Πρώτα και τελευταία δρομολόγια από Ομόνοια προς Πειραιά'), 'the times table\'s caption');
    const piraeus = text((await get('/el/subway/stations/piraeus')).html);
    assert.ok(piraeus.includes('Πρώτα και τελευταία δρομολόγια από Πειραιά προς'), piraeus);
    const antonios = text((await get('/el/subway/stations/agios-antonios')).html);
    assert.ok(antonios.includes('από Άγιο Αντώνιο προς'), antonios);
    for (const page of [omonia, piraeus, antonios]) assert.doesNotMatch(text(page), /(προς|από) (Πειραιάς|Άγιος Αντώνιος)/);
});

// The sitemap's dates (decision 85)
test('a suburban station\'s rows by date move on every day, and the sitemap\'s dates don\'t count that as a change', () => {
    const { renderPage, fingerprintPage } = renderPages(tools, loadConfig({}));
    const main = html => html.match(/<main[\s\S]*<\/main>/)[0];
    const [today, tomorrow] = ['2026-10-21', '2026-10-22'].map(day => suburbanStationPage(rail, trains, 'kifisias', { tools, today: day }));
    for (const lang of /** @type {const} */ (['en', 'el'])) {
        assert.notEqual(main(renderPage(today, lang)), main(renderPage(tomorrow, lang)));
        assert.equal(fingerprintPage(today, lang), fingerprintPage(tomorrow, lang));
    }
    // What it counts is the page without the rows by date, and the rest as it is
    const steady = main(renderPage({ ...today, content: /** @type {NonNullable<typeof today.steadyContent>} */ (today.steadyContent) }, 'en'));
    assert.match(main(renderPage(today, 'en')), /Today, Wed 21\/10/);
    assert.doesNotMatch(steady, /Wed 21\/10|Thu 22\/10|First and last trains/);
    assert.match(steady, /Kifisias/);
    // its directions and the stations either side
    assert.match(steady, /href="\/suburban\/stations\/[a-z-]+"/);
    // Another station is another fingerprint; a tram stop has no rows by date, so its content is what counts
    assert.notEqual(fingerprintPage(suburbanStationPage(rail, trains, 'piraeus', { tools, today: '2026-10-21' }), 'en'), fingerprintPage(today, 'en'));
    assert.equal(tramStopPage(rail, 'syntagma', { tools, trains }).steadyContent, undefined);
});

test('Info\'s sections by name: the tram\'s closing times on its stops, getting to the airport at the railway\'s Airport only', () => {
    const { renderPage } = renderPages(tools, loadConfig({}));
    const info = tools.find(t => t.id === 'info').strings;
    const tram = renderPage(tramStopPage(rail, 'syntagma', { tools, trains }), 'el');
    assert.ok(tram.includes(`<a href="/el/info#hours">${info.el['info.hours']}</a>`));
    assert.doesNotMatch(tram, /info#airport/);
    // The railway's hours aren't Info's: only the Airport links in, to getting there
    const airport = renderPage(suburbanStationPage(rail, trains, 'airport', { tools, today: TODAY }), 'en');
    assert.ok(airport.includes(`<a href="/info#airport">${info.en['info.airport']}</a>: the metro, the suburban railway and the express buses, with their fares.`));
    assert.doesNotMatch(airport, /info#hours/);
    assert.doesNotMatch(renderPage(suburbanStationPage(rail, trains, 'kifisias', { tools, today: TODAY }), 'en'), /\/info#/);
});
