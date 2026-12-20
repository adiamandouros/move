import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ANSWER_MS, answerTime, createUsage, KEEP_DAYS, STOPS_KEPT_FRESH } from '../server/oasa/usage.js';
import { usageView } from '../server/admin/usage.js';
import { askedLanguage } from '../server/pages/i18n.js';
import { view } from '../server/pages/templates.js';

// The usage of OASA (server/oasa/usage.js): counted each minute, added up per
// Athens day, kept in a file for KEEP_DAYS

// 23:58 in Athens on 29 Oct 2026 (UTC+2 after the clocks went back on the 25th)
const T0 = Date.parse('2026-10-29T21:58:00Z');
const MIN = 60_000;
const quiet = () => {};

function clock(t = T0) {
    return { now: () => t, advance: ms => { t += ms; } };
}
// The page's view, in English like every admin page
const view_ = data => view('admin/usage.hbs')(data, { lang: 'en', strings: {} });
// A table row's cells by their headings, as the page shows them
const cells = (view, row, ...headings) => headings.map(h => {
    const i = view.askedColumns.indexOf(h);
    assert.ok(i >= 0, `no column "${h}"`);
    return row.cells[i];
});
const tempFile = () => join(mkdtempSync(join(tmpdir(), 'wayhop-usage-')), 'oasa-usage.json');

test('each minute is added to its day: sums, the busiest minute, minutes waiting and dropping', () => {
    const c = clock();
    const usage = createUsage({ now: c.now });
    // A busy minute: 3 requests, one waited 2.5 s for its slot, one refresh dropped
    usage.request('arrivals-new');
    usage.request('arrivals-refresh');
    usage.request('route-names');
    usage.waited(2_500);
    usage.dropped('arrivals-refresh');
    c.advance(MIN);
    // A quiet one: a route test, a 429, every route resting once
    usage.request('route-test');
    usage.limited();
    usage.paused();
    c.advance(MIN);

    const day = usage.days()['2026-10-29'];
    assert.deepEqual(day.requests, { 'arrivals-new': 1, 'arrivals-refresh': 1, 'route-names': 1, 'route-test': 1, collector: 0, 'bus-positions': 0 });
    assert.deepEqual(day.dropped, { 'arrivals-new': 0, 'arrivals-refresh': 1, 'route-names': 0, 'route-test': 0, collector: 0, 'bus-positions': 0 });
    assert.deepEqual([day.limited, day.paused], [1, 1]);
    assert.deepEqual(day.peaks, { requests: 3, stops: 0, waitMs: 2_500 });
    assert.deepEqual(day.busyMinutes, { 2000: 1, 5000: 0 });
    assert.equal(day.dropMinutes, 1);
});

test('each route\'s answers and failures, their times, and the minutes it answered nothing', () => {
    const c = clock();
    const usage = createUsage({ now: c.now });
    usage.call('home relay', true, 120);
    usage.call('home relay', true, 600);
    usage.call('home relay', true, 3_000);
    usage.call('home relay', false, 9_000);
    c.advance(MIN);
    // A minute when it was asked and never answered: down
    usage.call('home relay', false, 3_000);
    usage.call('home relay', false, 3_000);
    c.advance(MIN);
    // A minute when it wasn't asked: not down
    c.advance(MIN);

    const relay = usage.days()['2026-10-29'].routes['home relay'];
    assert.deepEqual([relay.ok, relay.failed, relay.downMinutes], [3, 3, 1]);
    // <250, <500, <1000, <2000, <4000, <8000, longer (a timeout too)
    assert.deepEqual(relay.ms, [1, 0, 1, 0, 3, 0, 1]);
    assert.equal(relay.ms.length, ANSWER_MS.length + 1);
});

test('answer times from the buckets: the limit under which a share of the answers came', () => {
    assert.equal(answerTime([0, 0, 0, 0, 0, 0, 0], 0.5), null);
    assert.equal(answerTime([1, 0, 1, 0, 3, 0, 1], 0.5), 4_000);
    assert.equal(answerTime([8, 1, 1, 0, 0, 0, 0], 0.5), 250);
    assert.equal(answerTime([8, 1, 1, 0, 0, 0, 0], 0.95), 1_000);
    assert.equal(answerTime([0, 0, 0, 0, 0, 0, 2], 0.5), Infinity);
});

test('stops: different ones per day, the most in one minute, each counted once a day', () => {
    const c = clock();
    const usage = createUsage({ now: c.now });
    usage.answer('10361', 'oasa');
    usage.answer('10362', 'oasa');
    usage.answer('10361', 'cache');
    c.advance(MIN);
    usage.answer('10361', 'cache');
    usage.answer('10363', 'old');
    usage.answer('10364', 'none');
    usage.answer('10365', 'cache');

    const { hour, today } = usage.status();
    assert.deepEqual(hour.answers, { oasa: 2, cache: 3, old: 1, none: 1 });
    assert.equal(hour.stops, 5);
    assert.equal(today.stops, 5);
    // The second minute's 4, against the number that can be kept fresh
    assert.equal(today.peaks.stops, 4);
    assert.equal(STOPS_KEPT_FRESH, 60);
});

test('a new day begins at midnight in Athens, with its own stops', () => {
    const c = clock();
    const usage = createUsage({ now: c.now });
    usage.request('arrivals-new');
    usage.answer('10361', 'oasa');
    // 00:00:30 in Athens, the 30th
    c.advance(2 * MIN + 30_000);
    usage.request('arrivals-refresh');
    usage.answer('10361', 'cache');
    c.advance(MIN);

    const days = usage.days();
    assert.deepEqual(Object.keys(days), ['2026-10-29', '2026-10-30']);
    assert.deepEqual([days['2026-10-29'].requests['arrivals-new'], days['2026-10-29'].stops], [1, 1]);
    assert.deepEqual([days['2026-10-30'].requests['arrivals-refresh'], days['2026-10-30'].stops], [1, 1]);
    // Today so far is the new day only
    assert.equal(usage.status().today.requests['arrivals-new'], 0);
});

test('the past hour forgets what is older than an hour', () => {
    const c = clock();
    const usage = createUsage({ now: c.now });
    usage.request('arrivals-new');
    c.advance(30 * MIN);
    usage.request('arrivals-refresh');
    assert.equal(usage.status().hour.requests['arrivals-new'], 1);
    c.advance(31 * MIN);
    assert.deepEqual(usage.status().hour.requests, { 'arrivals-new': 0, 'arrivals-refresh': 1, 'route-names': 0, 'route-test': 0, collector: 0, 'bus-positions': 0 });
});

test('the days are kept in the file: a restart carries on with today, and counts no stop twice', () => {
    const c = clock(Date.parse('2026-10-30T10:00:00Z'));
    const file = tempFile();
    const first = createUsage({ file, now: c.now });
    first.request('arrivals-new');
    first.answer('10361', 'oasa');
    c.advance(MIN);
    first.save();

    // The app restarts
    const second = createUsage({ file, now: c.now });
    second.request('arrivals-new');
    second.answer('10361', 'cache');
    second.answer('10362', 'oasa');
    c.advance(MIN);
    second.save();
    const today = JSON.parse(readFileSync(file, 'utf8')).days['2026-10-30'];
    assert.equal(today.requests['arrivals-new'], 2);
    assert.equal(today.stops, 2);
    assert.deepEqual(second.status().today.answers, { oasa: 2, cache: 1, old: 0, none: 0 });
});

test(`days older than ${KEEP_DAYS} are dropped when the file is saved`, () => {
    const c = clock(Date.parse('2026-10-30T10:00:00Z'));
    const file = tempFile();
    const old = createUsage({ file, now: c.now });
    old.request('arrivals-new');
    c.advance(MIN);
    old.save();
    c.advance(KEEP_DAYS * 86_400_000);
    const later = createUsage({ file, now: c.now });
    later.request('arrivals-new');
    c.advance(MIN);
    assert.ok(later.days()['2026-10-30'], 'kept until saved');
    later.save();
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8')).days), ['2027-02-27']);
});

test('an unreadable file is said once and replaced, not fatal', () => {
    const c = clock();
    const file = tempFile();
    writeFileSync(file, '{"days": {');
    const logs = [];
    const usage = createUsage({ file, now: c.now, log: m => logs.push(m) });
    assert.match(logs.join('\n'), /^\[oasa\] Ignoring an unreadable .*oasa-usage\.json/);
    usage.request('route-test');
    c.advance(MIN);
    usage.save();
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).days['2026-10-29'].requests['route-test'], 1);
});

test('the nightly fetches\' requests go under their day, as the data build counted them, the network\'s apart from the schedules\'', () => {
    const c = clock(Date.parse('2026-12-03T10:00:00Z'));
    const requestsFile = tempFile();
    // server/data/oasa-network.js counting(): the 2nd, a fetch stopped part way and its next try
    writeFileSync(requestsFile, JSON.stringify({ '2026-12-02': { network: 570 }, '2026-12-03': { network: 312 + 577, schedules: 271 } }));
    const usage = createUsage({ requestsFile, now: c.now, log: quiet });
    usage.request('arrivals-new');
    c.advance(MIN);
    usage.save();
    assert.equal(usage.days()['2026-12-03'].network, 889);
    assert.equal(usage.days()['2026-12-03'].schedules, 271);
    assert.equal(usage.status().today.network, 889);
    // A day the app counted nothing isn't made up for the build's requests
    assert.equal(usage.days()['2026-12-02'], undefined);
});

// ── /admin/usage ────────────────────────────────────────────────────────────

test('the usage page: a day per row, newest first, and each route\'s answers per day', () => {
    const c = clock(Date.parse('2026-10-30T10:00:00Z'));
    const usage = createUsage({ now: c.now });
    usage.request('arrivals-new');
    usage.call('home relay', true, 300);
    usage.answer('10361', 'oasa');
    usage.answer('10361', 'cache');
    usage.answer('10362', 'cache');
    usage.request('arrivals-refresh');
    usage.waited(2_400);
    usage.dropped('arrivals-refresh');
    c.advance(86_400_000);
    usage.call('home relay', false, 9_000);

    const view = usageView(usage.days());
    assert.deepEqual(view.asked.map(d => d.date), ['2026-10-31', '2026-10-30']);
    assert.equal(view.asked[1].date, '2026-10-30');
    assert.deepEqual(Object.fromEntries(view.askedColumns.map((h, i) => [h, view.asked[1].cells[i]])), {
        'Requests': 2, 'First looks at a stop': 1, 'Refreshes': 1, 'Route names': 0, 'Route tests': 0, 'Nightly bus network': '–', 'Nightly bus schedules': '–',
        'Stop answers from the cache': '67%', 'Different stops': 2, 'Most stops in one minute': 2, 'Longest wait for a slot': '2.4 s', 'Minutes waiting over 2 s / 5 s': '1 / 0',
        'Dropped': '1 (in 1 min)', 'Refused, every route resting': 0, 'Refused, visitor over their share': 0,
        'Trip page searches': 0, 'Trip page re-plans from where the rider moved': 0, 'Trip page stops asked for the rider\'s own ride': 0,
        'Trip page stops asked for the other ways': 0, 'Trip page stops checked as another way is taken': 0, 'Trip page stops asked of OASA': 0,
        'Asked of OASA per Trip page search': '–', 'Trip page bus positions asked of OASA': 0, 'Trip page bus positions from the cache': '–',
        'Home stops asked of OASA': 0, 'Home stop answers from the cache': '–', 'Line page stops asked of OASA': 0, 'Line page stop answers from the cache': '–',
        'Collector requests': 0, 'Collector turns skipped': 0, 'Buses seen passing': 0,
    });
    assert.deepEqual(view.answered, [
        { date: '2026-10-31', route: 'home relay', ok: 0, failed: 1, half: 'over 8 s', most: 'over 8 s', downMinutes: 1 },
        { date: '2026-10-30', route: 'home relay', ok: 1, failed: 0, half: 'under 500 ms', most: 'under 500 ms', downMinutes: 0 },
    ]);

    const html = view_(view);
    assert.match(html, /<table class="table table-sm usage-table">\s*<caption class="sr-only">What Wayhop asked of OASA, per day<\/caption>/);
    assert.match(html, /<th scope="col">Minutes waiting over 2 s \/ 5 s<\/th>/);
    assert.match(html, /<th scope="row">2026-10-30<\/th>\s*<td>2<\/td>\s*<td>1<\/td>/);
    assert.match(html, /<td class="text-start">home relay<\/td>\s*<td>0<\/td>\s*<td>1<\/td>\s*<td>over 8 s<\/td>/);
    assert.match(view_(usageView({})), /<p>Nothing has been counted yet\.<\/p>/);
});

test('the Trip page\'s live times: its searches, its re-plans and its stop answers by source, per day; days from before them show none, and the trip finder\'s aren\'t shown', () => {
    const c = clock(Date.parse('2026-11-06T10:00:00Z'));
    const file = tempFile();
    // A day kept before the Trip page's live times, with the bus trip
    // finder's counts, from before decision 39; and one from before the
    // re-plans were counted (decision 45)
    const finder = { searches: 4, answers: { oasa: 9, cache: 1, old: 0, none: 0 } };
    const today = createUsage({ now: c.now }).status().today;
    writeFileSync(file, JSON.stringify({ days: {
        '2026-11-04': { ...today, plans: { searches: 2, answers: { oasa: 8, cache: 0, old: 0, none: 0 } } },
        '2026-11-05': { ...today, plans: undefined, trips: finder },
    } }));
    const usage = createUsage({ file, now: c.now });
    usage.plan('searches');
    for (const source of ['oasa', 'oasa', 'oasa', 'cache', 'old']) usage.answerFor('plans', source);
    // Planned again twice from where the rider moved to, asking for one stop
    usage.plan('moved');
    usage.plan('moved');
    usage.answerFor('plans', 'oasa');
    // A stop first asked for the ride the rider is on (decision 50), and
    // two for other ways shown (decision 62)
    usage.plan('ride');
    usage.plan('other');
    usage.plan('other');
    // And one checked as another way is taken (decision 64)
    usage.plan('take');

    assert.deepEqual(usage.status().hour.plans, { searches: 1, moved: 2, ride: 1, other: 2, take: 1, answers: { oasa: 4, cache: 1, old: 1, none: 0 } });
    assert.equal(usage.status().hour.trips, undefined);
    const view = usageView(usage.days());
    assert.deepEqual(view.asked.map(d => [d.date, ...cells(view, d, 'Trip page searches', 'Trip page re-plans from where the rider moved', 'Trip page stops asked for the rider\'s own ride',
        'Trip page stops asked for the other ways', 'Trip page stops checked as another way is taken', 'Trip page stops asked of OASA', 'Asked of OASA per Trip page search')]), [
        ['2026-11-06', 1, 2, 1, 2, 1, 4, '4.0'],
        ['2026-11-05', '–', '–', '–', '–', '–', '–', '–'],
        ['2026-11-04', 2, '–', '–', '–', '–', 8, '4.0'],
    ]);
    const html = view_(view);
    assert.match(html, /<th scope="col">Trip page re-plans from where the rider moved<\/th>/);
    assert.match(html, /<th scope="col">Trip page stops asked for the rider&#x27;s own ride<\/th>/);
    assert.match(html, /<th scope="col">Trip page stops asked for the other ways<\/th>/);
    assert.match(html, /<th scope="col">Trip page stops checked as another way is taken<\/th>/);
    assert.match(html, /<th scope="col">Asked of OASA per Trip page search<\/th>/);
    assert.match(html, /<td>1<\/td>\s*<td>2<\/td>\s*<td>1<\/td>\s*<td>2<\/td>\s*<td>1<\/td>\s*<td>4<\/td>\s*<td>4\.0<\/td>/, 'the Trip page\'s columns');
    assert.doesNotMatch(html, /trip finder/i);
});

test('how far ahead OASA predicts: per line, the most minutes in the day, across minutes and restarts', () => {
    const c = clock(Date.parse('2026-10-30T10:00:00Z'));
    const file = tempFile();
    // A day kept before the horizon was counted
    writeFileSync(file, JSON.stringify({ days: { '2026-10-30': { ...createUsage({ now: c.now }).status().today, horizon: undefined } } }));
    const usage = createUsage({ file, now: c.now });
    usage.horizon('040', 12);
    usage.horizon('040', 31);
    usage.horizon('Χ95', 44);
    c.advance(MIN);
    usage.horizon('040', 18);
    c.advance(MIN);
    assert.deepEqual(usage.days()['2026-10-30'].horizon, { '040': 31, 'Χ95': 44 });
    assert.deepEqual(usage.status().hour.horizon, { '040': 31, 'Χ95': 44 });
});

test('the usage page: how far ahead OASA predicts each line over the newest 7 days, and on a typical day', () => {
    const day = horizon => ({ ...createUsage().status().today, horizon });
    const days = {
        // Older than the 7 newest: left out
        '2026-10-01': day({ '040': 90, A1: 70 }),
        '2026-10-24': day({ '040': 30 }),
        '2026-10-25': day({ '040': 20, 'Χ95': 50 }),
        '2026-10-26': day({ '040': 25 }),
        '2026-10-27': day({ '040': 40, '2': 15 }),
        '2026-10-28': day({}),
        '2026-10-29': day({ '040': 22 }),
        // Kept before the horizon was counted
        '2026-10-30': { ...day({}), horizon: undefined },
    };
    const view = usageView(days);
    assert.equal(view.horizonDays, 7);
    // In the order of their numbers, then their letters
    assert.deepEqual(view.horizon, [
        { line: '2', most: 15, typical: 15, days: 1 },
        { line: '040', most: 40, typical: 25, days: 5 },
        { line: 'Χ95', most: 50, typical: 50, days: 1 },
    ]);
    const html = view_(view);
    assert.match(html, /<div class="table-responsive usage-table-wrap" tabindex="0" role="region" aria-labelledby="horizon-title">/);
    assert.match(html, /<th scope="row" lang="el">040<\/th>\s*<td>40<\/td>\s*<td>25<\/td>\s*<td>5<\/td>/);
    assert.match(view_(usageView({ '2026-10-30': day({}) })), /No predictions counted yet\./);
});

test('the language a browser asks for first, from its Accept-Language header', () => {
    assert.equal(askedLanguage('de-AT,de;q=0.9,en;q=0.8'), 'de');
    assert.equal(askedLanguage('el'), 'el');
    assert.equal(askedLanguage(' FR-ca ;q=1, en'), 'fr');
    assert.equal(askedLanguage('fil-PH'), 'fil');
    // None given, or none that is a language
    for (const header of [undefined, '', '*', 'en_US', 'x-pig-latin', 'english', '12']) assert.equal(askedLanguage(header), 'none', String(header));
});

test('pages opened: per day, by the language asked for and the one served, across minutes and restarts', () => {
    const c = clock(Date.parse('2026-10-30T10:00:00Z'));
    const file = tempFile();
    // A day kept before the pages were counted
    writeFileSync(file, JSON.stringify({ days: { '2026-10-30': { ...createUsage({ now: c.now }).status().today, pages: undefined } } }));
    const usage = createUsage({ file, now: c.now });
    usage.page('de', 'en');
    usage.page('el', 'el');
    c.advance(MIN);
    usage.page('de', 'en');
    usage.page('none', 'en');
    c.advance(MIN);
    usage.save();
    const again = createUsage({ file, now: c.now });
    again.page('el', 'el');
    assert.deepEqual(again.days()['2026-10-30'].pages, { asked: { de: 2, el: 2, none: 1 }, served: { en: 3, el: 2 } });
    assert.deepEqual(again.status().hour.pages, { asked: { el: 1 }, served: { el: 1 } });
});

test('the usage page: pages opened per day, the browser languages most asked first', () => {
    const day = pages => ({ ...createUsage().status().today, pages });
    const view = usageView({
        // Kept before the pages were counted: no row
        '2026-10-29': { ...day(undefined), pages: undefined },
        '2026-10-30': day({ asked: { none: 4, de: 2, el: 9, fr: 2 }, served: { en: 8, el: 9 } }),
        '2026-10-31': day({ asked: {}, served: {} }),
    });
    assert.deepEqual(view.pages, [
        { date: '2026-10-31', opened: 0, en: 0, el: 0, asked: '–' },
        { date: '2026-10-30', opened: 17, en: 8, el: 9, asked: 'el 9, none 4, de 2, fr 2' },
    ]);
    const html = view_(view);
    assert.match(html, /<div class="table-responsive usage-table-wrap" tabindex="0" role="region" aria-labelledby="pages-title">/);
    assert.match(html, /<th scope="row">2026-10-30<\/th>\s*<td>17<\/td>\s*<td>8<\/td>\s*<td>9<\/td>\s*<td class="text-start">el 9, none 4, de 2, fr 2<\/td>/);
    assert.match(view_(usageView({ '2026-10-29': { ...day(undefined), pages: undefined } })), /No pages counted yet\./);
});

test('the suburban railway\'s live times: visitors\' requests and the looks, failed ones and bytes, per day across restarts', () => {
    const c = clock(Date.parse('2026-11-09T16:00:00Z'));
    const file = tempFile();
    // A day kept before they were counted
    writeFileSync(file, JSON.stringify({ days: { '2026-11-09': { ...createUsage({ now: c.now }).status().today, trains: undefined } } }));
    const usage = createUsage({ file, now: c.now });
    usage.trainAsk();
    usage.trainLook(true, 250_000);
    c.advance(MIN);
    usage.trainAsk();
    usage.trainLook(false, 1_000);
    c.advance(MIN);
    usage.save();
    const again = createUsage({ file, now: c.now });
    again.trainLook(true, 240_000);
    assert.deepEqual(again.days()['2026-11-09'].trains, { asked: 2, looks: 3, failed: 1, bytes: 491_000 });
    assert.deepEqual(again.status().hour.trains, { asked: 0, looks: 1, failed: 0, bytes: 240_000 });
});

test('the usage page: the suburban railway\'s live times on the days they were asked for', () => {
    const day = trains => ({ ...createUsage().status().today, trains });
    const view = usageView({
        '2026-11-08': { ...day(undefined), trains: undefined },
        '2026-11-09': day({ asked: 30, looks: 12, failed: 1, bytes: 3_000_000 }),
        '2026-11-10': day({ asked: 0, looks: 0, failed: 0, bytes: 0 }),
    });
    assert.deepEqual(view.trains, [{ date: '2026-11-09', asked: 30, looks: 12, failed: 1, mb: '2.9' }]);
    const html = view_(view);
    assert.match(html, /aria-labelledby="trains-title"/);
    assert.match(html, /<th scope="row">2026-11-09<\/th>\s*<td>30<\/td>\s*<td>12<\/td>\s*<td>1<\/td>\s*<td>2\.9<\/td>/);
    assert.match(view_(usageView({ '2026-11-08': day(undefined) })), /No live train times asked for yet\./);
});

test('Home\'s "Near you" stop answers are counted apart, by where they came from (decision 81); a day from before has none', () => {
    const c = clock(Date.parse('2026-11-06T10:00:00Z'));
    const file = tempFile();
    const today = createUsage({ now: c.now }).status().today;
    writeFileSync(file, JSON.stringify({ days: { '2026-11-05': { ...today, home: undefined } } }));
    const usage = createUsage({ file, now: c.now });
    for (const source of ['oasa', 'cache', 'cache', 'oasa']) usage.answerFor('home', source);
    assert.deepEqual(usage.status().hour.home, { answers: { oasa: 2, cache: 2, old: 0, none: 0 } });
    const view = usageView(usage.days());
    assert.deepEqual(view.asked.map(d => cells(view, d, 'Home stops asked of OASA', 'Home stop answers from the cache')), [[2, '50%'], ['–', '–']]);
    assert.match(view_(view), /<th scope="col">Home stops asked of OASA<\/th>/);
});

test('a bus line\'s page\'s stop answers are counted apart, by where they came from (decision 86); a day from before has none', () => {
    const c = clock(Date.parse('2026-12-04T10:00:00Z'));
    const file = tempFile();
    const today = createUsage({ now: c.now }).status().today;
    writeFileSync(file, JSON.stringify({ days: { '2026-12-03': { ...today, line: undefined } } }));
    const usage = createUsage({ file, now: c.now });
    for (const source of ['oasa', 'cache', 'cache', 'cache', 'none']) usage.answerFor('line', source);
    assert.deepEqual(usage.status().hour.line, { answers: { oasa: 1, cache: 3, old: 0, none: 1 } });
    const view = usageView(usage.days());
    assert.deepEqual(view.asked.map(d => cells(view, d, 'Line page stops asked of OASA', 'Line page stop answers from the cache')), [[1, '60%'], ['–', '–']]);
    assert.match(view_(view), /<th scope="col">Line page stops asked of OASA<\/th>/);
});

test('the Trip page\'s bus positions (decision 91): OASA\'s requests for them, and their answers kept for everyone, per day; days from before them show none', () => {
    const c = clock(Date.parse('2026-12-07T06:00:00Z'));
    const file = tempFile();
    const today = createUsage({ now: c.now }).status().today;
    writeFileSync(file, JSON.stringify({ days: { '2026-12-06': { ...today, busPositions: undefined } } }));
    const usage = createUsage({ file, now: c.now });
    usage.request('bus-positions');
    usage.answerFor('busPositions', 'oasa');
    for (const source of ['cache', 'cache', 'cache']) usage.answerFor('busPositions', source);
    assert.deepEqual(usage.status().hour.busPositions.answers, { oasa: 1, cache: 3, old: 0, none: 0 });
    const view = usageView(usage.days());
    assert.deepEqual(view.asked.map(d => [d.date, ...cells(view, d, 'Trip page bus positions asked of OASA', 'Trip page bus positions from the cache')]), [['2026-12-07', 1, '75%'], ['2026-12-06', '–', '–']]);
    const html = view_(view);
    assert.match(html, /<th scope="col">Trip page bus positions asked of OASA<\/th>\s*<th scope="col">Trip page bus positions from the cache<\/th>/);
});

test('the usage page shows the newest 10 days in each table by day, or every day kept when asked; how far ahead OASA predicts keeps its 7', () => {
    const day = { ...createUsage().status().today, routes: { direct: { ok: 1, failed: 0, ms: [], downMinutes: 0 } }, trains: { asked: 1, looks: 1, failed: 0, bytes: 0 }, pages: { asked: { el: 1 }, served: { el: 1 } }, horizon: { '040': 20 } };
    const days = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}`, day]));
    const newest = usageView(days);
    const tables = view => [view.asked, view.answered, view.trains, view.pages].map(rows => rows.map(r => r.date));
    const ten = Array.from({ length: 10 }, (_, i) => `2026-11-${String(12 - i).padStart(2, '0')}`);
    assert.deepEqual(tables(newest), [ten, ten, ten, ten]);
    assert.deepEqual([newest.shownDays, newest.moreDays, newest.all], [10, 12, false]);
    assert.deepEqual(newest.horizon, [{ line: '040', most: 20, typical: 20, days: 7 }]);
    assert.match(view_(newest), /<p class="small">The newest 10 days of the 12 kept\. <a href="\/admin\/usage\?days=all">Show all 12 days<\/a><\/p>/);

    const all = usageView(days, { all: true });
    assert.deepEqual(tables(all).map(dates => dates.length), [12, 12, 12, 12]);
    assert.deepEqual([all.moreDays, all.all], [0, true]);
    assert.match(view_(all), /<p class="small">Every day kept\. <a href="\/admin\/usage">Show the newest 10 days<\/a><\/p>/);

    // 10 days or fewer: all of them, and nothing said about it
    const few = Object.fromEntries(Object.entries(days).slice(0, 10));
    for (const view of [usageView(few), usageView(few, { all: true })]) {
        assert.equal(view.asked.length, 10);
        assert.doesNotMatch(view_(view), /newest 10 days|Every day kept/);
    }
});
