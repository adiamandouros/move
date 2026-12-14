import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { stationNames } from '../server/data/stasy.js';
import { liftChecks } from '../server/diagnostics/stasy-oasa.js';
import { createHealth } from '../server/health.js';
import { createLifts, LIFTS_PAGE, parseLifts } from '../server/info/lifts.js';
import { liftsPage, STASY_LINES } from './fixtures/stasy-lifts.js';
import { browserModule } from './support/browser-modules.js';
import { notices } from './support/markup.js';

const stations = JSON.parse(readFileSync(new URL('../data/curated/stations.json', import.meta.url), 'utf8')).stations;
const names = stationNames(stations);

const OUT = {
    line119: { 'Κεραμεικός': { status: 'Error', lifts: [['Προς Δημοτικό Θέατρο', true], ['Εξωτερικός Τεχνόπολις Γκάζι', false]] } },
    // Omonia is on two lines, a lift out on each
    line118: { 'Ομόνοια': { status: 'Warning', lifts: [['Προς Πειραιά', false]] } },
    line117: { 'Ομόνοια': { status: 'Warning', lifts: [['Προς Ανθούπολη', false], ['Προς Ελληνικό', true]] } },
};

test('every station on STASY\'s lift page is one of ours', () => {
    const { unknown, checked } = parseLifts(liftsPage(), names);
    assert.deepEqual(unknown, []);
    // All but Nerantziotissa and the airport branch, which have no lifts listed
    assert.equal(checked, new Set(Object.values(STASY_LINES).flat()).size - 5);
});

test('the lift page gives the stations with lifts out, by STASY\'s names for them', () => {
    const { stations: out } = parseLifts(liftsPage(OUT), names);
    assert.deepEqual(out, {
        kerameikos: { status: 'closed', out: ['Εξωτερικός Τεχνόπολις Γκάζι'] },
        omonia: { status: 'partial', out: ['Προς Πειραιά', 'Προς Ανθούπολη'] },
    });
});

test('a station on two lines counts its worst status, and no-lift stations are left out', () => {
    const { stations: out } = parseLifts(liftsPage({
        line118: { 'Μοναστηράκι': { status: 'Warning', lifts: [['Προς Κηφισιά', false]] }, 'Νερατζιώτισσα': { status: 'Unknown', lifts: [] } },
        line119: { 'Μοναστηράκι': { status: 'Error', lifts: [['Εξωτερικός', false]] } },
    }), names);
    assert.deepEqual(out, { monastiraki: { status: 'closed', out: ['Προς Κηφισιά', 'Εξωτερικός'] } });
});

test('every station\'s lifts by STASY\'s names, for the station editor: a station on two lines counts each lift once, two lifts with one name twice', () => {
    const { lifts, stations: out } = parseLifts(liftsPage({
        line118: { 'Πειραιάς': { status: 'Warning', lifts: [['Εξωτερικός Ακτή Καλλιμασιώτη ', true], ['Προς Αεροδρόμιο', true], ['Εξωτερικός  Ακτή\tΚαλλιμασιώτη', false], ['', true]] } },
        line119: { 'Πειραιάς': { status: 'Warning', lifts: [['Εξωτερικός Ακτή Καλλιμασιώτη', true], ['Προς Αεροδρόμιο', true], ['Εξωτερικός Ακτή Καλλιμασιώτη', false], ['Προς Δημοτικό Θέατρο', true]] } },
    }), names);
    // Spaces and tabs tidied, the empty name left out
    assert.deepEqual(lifts.piraeus, ['Εξωτερικός Ακτή Καλλιμασιώτη', 'Προς Αεροδρόμιο', 'Εξωτερικός Ακτή Καλλιμασιώτη', 'Προς Δημοτικό Θέατρο']);
    assert.deepEqual(out.piraeus.out, ['Εξωτερικός Ακτή Καλλιμασιώτη']);
    // Every lift of every station, working or not
    assert.deepEqual(lifts.kifisia, ['Προς Α', 'Προς Β']);
    assert.equal(lifts.nerantziotissa, undefined, 'no lifts listed');
});

test('a station Wayhop doesn\'t know is left out and listed; a page with few stations has changed', () => {
    const lines = { ...STASY_LINES, line120: ['Νέος Σταθμός'] };
    const { stations: out, unknown } = parseLifts(liftsPage({ line120: { 'Νέος Σταθμός': { status: 'Error', lifts: [['Εξωτερικός', false]] } } }, lines), names);
    assert.deepEqual(out, {});
    assert.deepEqual(unknown, ['Νέος Σταθμός']);
    assert.throws(() => parseLifts(liftsPage({}, { line118: STASY_LINES.line118 }), names), /has it changed/);
    assert.throws(() => parseLifts('<html>Maintenance</html>', names), /has it changed/);
});

// A fake web: the lift page (a string, an Error, or a function giving one);
// records each URL fetched
function fakeWeb(page) {
    const calls = [];
    const fetch = async url => {
        calls.push(String(url));
        const body = typeof page === 'function' ? page() : page;
        if (body instanceof Error) throw body;
        return { ok: true, status: 200, text: async () => body };
    };
    return { fetch, calls };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const NOW = Date.parse('2026-10-27T12:00:00Z');
const MIN = 60_000;

test('the lift page is fetched at most every 10 minutes, and only when asked', async () => {
    let t = NOW;
    let page = liftsPage(OUT);
    const web = fakeWeb(() => page);
    const lifts = createLifts({ fetch: web.fetch, now: () => t, log: () => {} });
    assert.equal(web.calls.length, 0, 'nothing until someone asks');

    const first = await lifts.current();
    assert.deepEqual(web.calls, [LIFTS_PAGE]);
    assert.equal(first.fetched, new Date(NOW).toISOString());
    assert.equal(first.age, 0);
    assert.deepEqual(Object.keys(first.stations).sort(), ['kerameikos', 'omonia']);

    t += 9 * MIN;
    assert.equal((await lifts.current()).age, 9 * MIN, 'how old the copy is, so the page needn\'t trust its own clock');
    assert.equal(web.calls.length, 1, 'within 10 minutes: the copy');

    // After 10 minutes: answered from the copy, refreshed behind it
    t += 2 * MIN;
    page = liftsPage();
    assert.deepEqual(Object.keys((await lifts.current()).stations).sort(), ['kerameikos', 'omonia']);
    assert.equal(web.calls.length, 2);
    await settle();
    assert.deepEqual((await lifts.current()).stations, {});
});

test('a copy 20 minutes old is fetched again before it\'s answered, as the page counts one over 30 as none', async () => {
    let t = NOW;
    let page = liftsPage(OUT);
    const web = fakeWeb(() => page);
    const lifts = createLifts({ fetch: web.fetch, now: () => t, log: () => {} });
    await lifts.current();

    // Nobody asked for 25 minutes: the new copy, not the old one
    t += 25 * MIN;
    page = liftsPage();
    const answer = await lifts.current();
    assert.equal(web.calls.length, 2);
    assert.deepEqual(answer.stations, {});
    assert.equal(answer.age, 0);

    // STASY can't be read: the old copy, with its age, and asked no more often
    page = new Error('down');
    t += 25 * MIN;
    assert.equal((await lifts.current()).age, 25 * MIN);
    assert.equal(web.calls.length, 3);
    t += 5 * MIN;
    assert.equal((await lifts.current()).age, 30 * MIN);
    assert.equal(web.calls.length, 3, 'tried 5 minutes ago');
});

test('a failure keeps the copy for 2 hours, then there is none', async () => {
    let t = NOW;
    let page = liftsPage(OUT);
    const web = fakeWeb(() => page);
    const lifts = createLifts({ fetch: web.fetch, now: () => t, log: () => {} });
    await lifts.current();
    page = new Error('down');

    t += 11 * MIN;
    assert.ok((await lifts.current()).stations.kerameikos);
    await settle();
    assert.equal(lifts.status().ok, false);
    assert.match(lifts.status().error, /down/);

    // Retried at most every 10 minutes while it fails
    const calls = web.calls.length;
    t += 5 * MIN;
    await lifts.current();
    assert.equal(web.calls.length, calls);

    t = NOW + 2 * 60 * MIN;
    assert.equal(await lifts.current(), null, 'an outage that old may be fixed');
});

test('a restart starts from the kept copy, without fetching again at once', async () => {
    const cacheFile = join(mkdtempSync(join(tmpdir(), 'lifts-')), 'lifts.json');
    const first = createLifts({ fetch: fakeWeb(liftsPage(OUT)).fetch, now: () => NOW, cacheFile, log: () => {} });
    await first.current();

    const web = fakeWeb(new Error('not now'));
    const again = createLifts({ fetch: web.fetch, now: () => NOW + 5 * MIN, cacheFile, log: () => {} });
    assert.ok((await again.current()).stations.kerameikos);
    assert.equal(web.calls.length, 0);
    assert.equal(again.status().updated, new Date(NOW).toISOString());
});

test('the lifts\' names come from the last copy, however old, and ask for a new one no more than the warnings do', async () => {
    let t = NOW;
    const web = fakeWeb(liftsPage(OUT));
    const lifts = createLifts({ fetch: web.fetch, now: () => t, log: () => {} });
    assert.deepEqual(lifts.liftNames(), {}, 'no copy yet: nothing, without waiting');
    await settle();
    assert.equal(web.calls.length, 1);
    assert.deepEqual(lifts.liftNames().kerameikos, ['Προς Δημοτικό Θέατρο', 'Εξωτερικός Τεχνόπολις Γκάζι']);
    assert.equal(web.calls.length, 1, 'within 10 minutes: the copy');

    // Too old for the warnings, still good for the names; the refresh it
    // starts is the warnings' too
    t += 3 * 60 * MIN;
    web.calls.length = 0;
    assert.ok(lifts.liftNames().kerameikos);
    assert.equal((await lifts.current()).fetched, new Date(t).toISOString());
    assert.equal(web.calls.length, 1, 'one refresh for both');
});

test('refused directly, the lift page comes through the relay', async () => {
    const calls = [];
    const fetch = async url => {
        calls.push(String(url));
        if (String(url) === LIFTS_PAGE) return { ok: false, status: 403 };
        return { ok: true, status: 200, text: async () => liftsPage(OUT) };
    };
    const lifts = createLifts({ fetch, now: () => NOW, relays: [{ name: 'home relay', url: 'https://relay.example/', key: 'k' }], log: () => {} });
    assert.ok((await lifts.current()).stations.kerameikos);
    assert.equal(calls[1], 'https://relay.example/?act=stasyPage&path=elevators');
    assert.equal(lifts.status().route, 'home relay');
});

test('the diagnostics and the health check report the lift page', async () => {
    const ok = liftChecks({ ok: true, route: 'home relay', stations: 59, unknown: [], updated: new Date(NOW).toISOString() }, () => NOW);
    assert.deepEqual(ok.map(c => [c.status, c.detail]), [['ok', '59 stations, through the home relay']]);

    const failing = liftChecks({ ok: false, error: 'direct: HTTP 403', stations: 59, unknown: ['Νέος Σταθμός'], updated: new Date(NOW - 30 * MIN).toISOString() }, () => NOW);
    assert.deepEqual(failing.map(c => c.status), ['warn', 'warn']);
    assert.match(failing[0].detail, /30 min ago/);
    assert.match(failing[0].hint, /home relay/);
    assert.match(failing[1].detail, /"Νέος Σταθμός"/);
    assert.equal(liftChecks({ error: 'x', ok: false, stations: 0, unknown: [], updated: null })[0].status, 'fail');
    assert.equal(liftChecks({ stations: 0, unknown: [], updated: null })[0].status, 'info');

    const health = liftStatus => createHealth({ busStatus: () => ({ routes: [] }), announcementStatus: () => ({}), liftStatus, buildDir: mkdtempSync(join(tmpdir(), 'b-')) }).check();
    assert.equal((await health(() => ({ updated: null }))).lifts.ok, true, 'not asked for yet');
    const down = await health(() => ({ ok: false, updated: null }));
    assert.equal(down.lifts.ok, false);
    assert.ok(down.problems.some(p => /^Lifts:/.test(p)));
});

// ── In the browser (public/js/core/lifts.js) ────────────────────────────────

// /api/lifts's answer: these stations' lifts out, its copy `age` ms old
const answered = (stations, age = 0) => ({ ok: true, body: { fetched: new Date(NOW - age).toISOString(), age, stations } });
const KERAMEIKOS = { kerameikos: { status: 'closed', out: [] } };

// A page's watchLifts() on a fake /api/lifts (answer: answered(), { ok:
// false } for a 503, or an Error offline) and a fake clock; online unless
// the browser says it isn't
async function watching(first, { onLine = true } = {}) {
    const { watchLifts } = await browserModule('public/js/core/lifts.js', 'en');
    const state = { t: NOW, answer: first, asked: [], changes: 0 };
    const fetch = async url => {
        state.asked.push(url);
        if (state.answer instanceof Error) throw state.answer;
        return { ok: state.answer.ok, json: async () => state.answer.body };
    };
    const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { value: { onLine }, configurable: true });
    try {
        state.lifts = watchLifts(() => state.changes++, { fetch, now: () => state.t });
        state.first = state.lifts();
    } finally {
        if (was) Object.defineProperty(globalThis, 'navigator', was);
    }
    return state;
}

test('the page asks for the lifts at most every 10 minutes, and says nothing until the first answer is in', async () => {
    const page = await watching(answered(KERAMEIKOS));
    assert.equal(page.first, null, 'not known yet');
    await settle();
    assert.deepEqual(page.asked, ['/api/lifts']);
    assert.equal(page.changes, 1, 'drawn again once they came');
    assert.deepEqual(page.lifts(), { stations: KERAMEIKOS, unavailable: false });

    page.t += 9 * MIN;
    page.lifts();
    assert.equal(page.asked.length, 1);
    page.t += 2 * MIN;
    page.answer = answered({});
    page.lifts();
    await settle();
    assert.equal(page.asked.length, 2);
    assert.deepEqual(page.lifts(), { stations: {}, unavailable: false });
});

test('a lift status over 30 minutes old is unavailable, its outages still listed; at 2 hours they go too', async () => {
    // The server's copy is 25 minutes old (STASY can't be read), the
    // phone's clock an hour wrong: it's the server's age that counts
    const page = await watching(answered(KERAMEIKOS, 25 * MIN));
    page.t += 60 * MIN;
    await settle();
    assert.deepEqual(page.lifts(), { stations: KERAMEIKOS, unavailable: false });
    // Offline from then on: the copy ages on the page
    page.answer = new Error('offline');
    page.t += 5 * MIN;
    assert.deepEqual(page.lifts(), { stations: KERAMEIKOS, unavailable: true }, '30 minutes old');
    page.t += 89 * MIN;
    assert.deepEqual(page.lifts(), { stations: KERAMEIKOS, unavailable: true });
    page.t += MIN;
    assert.deepEqual(page.lifts(), { stations: {}, unavailable: true }, 'an outage 2 hours old may be fixed');
});

test('no lift status at all is unavailable: the server has none (503), or the page opened offline', async () => {
    const refused = await watching({ ok: false });
    await settle();
    assert.deepEqual(refused.lifts(), { stations: {}, unavailable: true });

    const offline = await watching(answered(KERAMEIKOS), { onLine: false });
    assert.deepEqual(offline.first, { stations: {}, unavailable: true });
    assert.deepEqual(offline.asked, [], 'asked once the page is drawn online');
});

test('the step-free notice says the lift status is unavailable, above the outages known; only for an answer with metro stations', async () => {
    const en = await browserModule('public/js/core/lifts.js', 'en');
    const el = await browserModule('public/js/core/lifts.js', 'el');
    const stale = { stations: KERAMEIKOS, unavailable: true };
    const html = String(en.liftNotice(stale, ['kerameikos', 'syntagma'], id => id));
    assert.deepEqual(notices(html), [{ tone: 'danger', icon: 'error', text: 'Lift status isn\'t up to date right now, so some lifts out of service may not be shown.' }]);
    assert.match(html, /^<div class="notice notice-danger lift-error mb-3">[^]*<\/div><details class="notice notice-warn closable-notice lift-notice mb-3" open>[^]*kerameikos<\/strong>: no step-free access right now/);
    // With the outages known listed under it, the error never says they
    // aren't shown (your tram ride of 7 Dec, at 00:18)
    const listed = String(el.liftNotice(stale, ['kerameikos'], id => id));
    assert.match(listed, /lift-notice/);
    assert.doesNotMatch(notices(html)[0].text, /aren't shown/);
    assert.doesNotMatch(notices(listed)[0].text, /δεν φαίνονται όσοι/);
    // Nothing known: the error alone
    assert.deepEqual(notices(en.liftNotice({ stations: {}, unavailable: true }, ['syntagma'], id => id)).map(n => n.tone), ['danger']);
    assert.doesNotMatch(String(en.liftNotice({ stations: {}, unavailable: true }, ['syntagma'], id => id)), /lift-notice/);
    assert.match(String(el.liftNotice({ stations: {}, unavailable: true }, ['syntagma'], id => id)), /Η κατάσταση των ανελκυστήρων δεν είναι ενημερωμένη/);
    // No metro station in the answer, or not known yet: nothing
    assert.equal(en.liftNotice({ stations: {}, unavailable: true }, [], id => id), '');
    assert.equal(en.liftNotice(null, ['syntagma'], id => id), '');
    // Where the outages come from isn't said under them any more (decision 43)
    assert.doesNotMatch(html, /stasy\.gr|STASY/);
    // Screen readers hear it first
    assert.equal(en.liftSummary(stale, ['kerameikos'], id => id), 'Lift status isn\'t up to date right now, so some lifts out of service may not be shown. kerameikos: no step-free access right now.');
    assert.equal(en.liftSummary(stale, [], id => id), '');
});

test('the metro stations among an answer\'s, and where its rides board and get off', async () => {
    const { metroStations, ridePlatforms } = await browserModule('public/js/core/lifts.js', 'en');
    const rail = { stations: { syntagma: {}, 'syntagma-tram': { tram: true }, 'piraeus-suburban': { suburban: true } } };
    assert.deepEqual(metroStations(rail, ['syntagma-tram', 'syntagma', 'piraeus-suburban', 'constructor']), ['syntagma']);
    assert.deepEqual(ridePlatforms([{ line: 'T6', dir: 'a', from: 'x', to: 'y' }, { line: 'M2', dir: 'b', from: 'z', to: 'w' }]), [
        { line: 'T6', dir: 'a', station: 'x' }, { line: 'T6', dir: 'a', station: 'y' },
        { line: 'M2', dir: 'b', station: 'z' }, { line: 'M2', dir: 'b', station: 'w' },
    ]);
});

test('a station\'s words in the search: none when its lifts work', async () => {
    const lifts = { stations: { kerameikos: { status: 'closed', out: [] }, omonia: { status: 'partial', out: ['Προς Ανθούπολη'] } }, unavailable: false };
    const en = await browserModule('public/js/core/lifts.js', 'en');
    const el = await browserModule('public/js/core/lifts.js', 'el');
    assert.deepEqual(en.liftWords(lifts, 'kerameikos'), { text: 'No step-free access right now', closed: true });
    assert.deepEqual(el.liftWords(lifts, 'omonia'), { text: 'Ανελκυστήρας εκτός λειτουργίας', closed: false });
    assert.equal(en.liftWords(lifts, 'syntagma'), null);
    assert.equal(en.liftWords(null, 'kerameikos'), null);
    // ?from=constructor isn't a station with lifts out
    assert.equal(en.liftWords(lifts, 'constructor'), null);
    assert.equal(en.liftNotice(lifts, ['syntagma'], id => id), '');

    // A platform with steps only: after a lift out that leaves none, before one partly out
    const gaps = [{ station: 'omonia', toward: 'Piraeus' }];
    assert.deepEqual(en.liftWords(lifts, 'omonia', gaps), { text: 'Steps only toward Piraeus', closed: true });
    assert.deepEqual(en.liftWords(lifts, 'kerameikos', [{ station: 'kerameikos', toward: 'Airport' }]), { text: 'No step-free access right now', closed: true });
    assert.deepEqual(el.liftWords(null, 'thiseio', [{ station: 'thiseio', toward: 'Πειραιάς' }]), { text: 'Μόνο με σκαλοπάτια προς Πειραιά', closed: true });
});

test('the platforms with steps only, from the data: each once, with where their trains go', async () => {
    const { stationPlatforms, stepFreeGaps } = await browserModule('public/js/core/lifts.js', 'en');
    const rail = JSON.parse(readFileSync(new URL('./browser/data/rail.json', import.meta.url), 'utf8'));
    assert.deepEqual(stationPlatforms(rail, 'syntagma'), [
        { line: 'M2', dir: 'anthoupoli', station: 'syntagma' }, { line: 'M2', dir: 'elliniko', station: 'syntagma' },
        { line: 'M3', dir: 'dimotiko', station: 'syntagma' }, { line: 'M3', dir: 'doukissis', station: 'syntagma' },
    ]);
    assert.deepEqual(stepFreeGaps(rail, stationPlatforms(rail, 'thiseio')), [], 'by elevator and by ramp');
    rail.lines.M1.directions.piraeus.stops.find(s => s.station === 'thiseio').stepFree = 'no';
    const thiseio = { line: 'M1', dir: 'piraeus', station: 'thiseio' };
    assert.deepEqual(stepFreeGaps(rail, [thiseio, ...stationPlatforms(rail, 'thiseio')]), [{ station: 'thiseio', toward: 'Piraeus' }]);
});

test('what the step-free notice would be, in a word, for a way the rider isn\'t on: its tone and its first line, or nothing (decision 93)', async () => {
    const en = await browserModule('public/js/core/lifts.js', 'en');
    const el = await browserModule('public/js/core/lifts.js', 'el');
    const name = id => ({ syntagma: 'Syntagma', omonia: 'Omonia' })[id] ?? id;
    const partial = { stations: { syntagma: { status: 'partial', out: ['A'] } }, unavailable: false };
    assert.deepEqual(en.stepFreeMark(partial, ['syntagma', 'omonia'], name), { tone: 'info', summary: 'Step-free access: Syntagma' });
    const closed = { stations: { syntagma: { status: 'partial', out: [] }, omonia: { status: 'closed', out: [] } }, unavailable: false };
    assert.deepEqual(en.stepFreeMark(closed, ['syntagma', 'omonia'], name), { tone: 'warn', summary: 'Step-free access: Syntagma, Omonia' });
    // A platform with steps only: a warning, though every lift works
    assert.deepEqual(el.stepFreeMark({ stations: {}, unavailable: false }, ['omonia'], name, [{ station: 'omonia', toward: 'Kifisia' }]).tone, 'warn');
    // Nothing to say, or no lift status: nothing
    assert.equal(en.stepFreeMark({ stations: {}, unavailable: true }, ['syntagma'], name), null);
    assert.equal(en.stepFreeMark(null, ['syntagma'], name), null);
    // As the notice's own first line and tone
    const notice = String(en.liftNotice(closed, ['syntagma', 'omonia'], name));
    assert.match(notice, /notice-warn closable-notice lift-notice/);
    assert.ok(notice.includes('Step-free access: Syntagma, Omonia'));
});
