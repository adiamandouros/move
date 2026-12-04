import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserModule, strings } from './support/browser-modules.js';
import { markupProblems, spoken } from './support/markup.js';

// What the bus page draws for a stop in every state, in both languages
// (tools/buses/client/render.js): a stop's row, its next bus or why there's
// none, its minutes badge, and its list of arrivals. Each is also checked
// for accessibility, and for strings shown as their keys.

const stop = { code: '10361', name: { el: 'ΣΥΝΤΑΓΜΑ', en: 'SYNTAGMA' }, lat: 37.97491, lng: 23.73488, meters: 86, lines: ['040', 'Χ95'] };
const arrivals = [
    { line: 'Χ95', to: { el: 'ΣΥΝΤΑΓΜΑ - ΑΕΡΟΔΡΟΜΙΟ', en: 'SYNTAGMA - AIRPORT' }, minutes: 2 },
    { line: '040', to: { el: 'ΠΕΙΡΑΙΑΣ', en: 'PIRAEUS' }, minutes: 7 },
    { line: null, to: null, minutes: 15 },
];
const STATES = {
    'no answer yet': undefined,
    'buses on the way': { arrivals },
    'no buses': { arrivals: [] },
    'unavailable': { arrivals: [], unavailable: true },
    'buses not on their way yet': { arrivals, scheduled: [{ line: 'Χ95', to: { el: 'ΑΕΡΟΔΡΟΜΙΟ', en: 'AIRPORT' }, minutes: 12 }] },
};

for (const lang of ['en', 'el']) {
    const render = await browserModule('tools/buses/client/render.js', lang);
    const keys = Object.keys(strings(lang));
    const check = html => assert.deepEqual(markupProblems(html, { keys }), []);

    for (const [state, result] of Object.entries(STATES)) {
        test(`${lang}: a stop with ${state} is accessible and fully translated`, () => {
            check(render.stopItem(stop, 0));
            check(`<button type="button">${render.nextBus(result)}</button>`);
            check(render.headerBadge(result));
            check(`<ul>${render.arrivalRows(result)}</ul>`);
        });
    }
}

test('the stop row: name, code, distance, directions in a new tab, lines', async () => {
    const { stopItem } = await browserModule('tools/buses/client/render.js', 'en');
    const html = String(stopItem({ ...stop, meters: 1530 }, 3));
    assert.match(html, /data-stop="10361"/);
    assert.match(html, /aria-controls="stop-3"/);
    assert.match(html, /aria-expanded="false"/);
    // The code tells same-named stops apart, as on the stop's sign
    assert.match(spoken(html.match(/<button[^]*?<\/button>/)[0]), /^SYNTAGMA\s*, stop code 10361\s*,\s*1\.5 km/);
    // The signpost: named by its hidden text, which says it opens a new tab
    assert.equal(spoken(html.match(/<a [^>]*class="directions-btn[^]*?<\/a>/)[0]), 'Walking directions to SYNTAGMA (opens in a new tab)');
    assert.match(html, /<a href="[^"]+" class="directions-btn [^"]*" target="_blank" rel="noopener">/);
    assert.match(html, /destination=37\.97491,23\.73488&amp;travelmode=walking/);
    // Each line a plate, a link to the line's page (decision 86), in the page's language
    assert.match(html, /Lines: <a class="plate-link" href="\/buses\/040"><span class="bus-plate pill-s">040<\/span><\/a><span class="sr-only">,<\/span> <a class="plate-link" href="\/buses\/x95"><span class="bus-plate pill-s">Χ95<\/span><\/a>/);
    assert.match(String((await browserModule('tools/buses/client/render.js', 'el')).stopItem(stop, 0)), /href="\/el\/buses\/040"/);
    assert.match(String((await browserModule('tools/buses/client/render.js', 'el')).stopItem(stop, 0)), /ΣΥΝΤΑΓΜΑ/);
});

test('the next bus, as a screen reader hears the stop button', async () => {
    const en = await browserModule('tools/buses/client/render.js', 'en');
    const el = await browserModule('tools/buses/client/render.js', 'el');
    assert.equal(spoken(en.nextBus({ arrivals })).replace(/\s+/g, ' '), '. Next bus: line Χ95, SYNTAGMA - AIRPORT, 2 minutes');
    assert.equal(spoken(el.nextBus({ arrivals })).replace(/\s+/g, ' '), '. Επόμενο λεωφορείο: γραμμή Χ95, ΣΥΝΤΑΓΜΑ - ΑΕΡΟΔΡΟΜΙΟ, 2 λεπτά');
    // The line on its large plate
    assert.match(String(en.nextBus({ arrivals })), /<span class="bus-plate pill-l">Χ95<\/span>/);
    assert.equal(spoken(en.nextBus({ arrivals: [] })), '. No arrivals');
    assert.match(spoken(en.nextBus({ arrivals: [], unavailable: true })), /unavailable/i);
    assert.match(String(en.nextBus(undefined)), /class="icon[^"]* spin"/);
    // A line's stop nobody opened isn't asked for: no spinner, but how to get its times
    assert.equal(spoken(en.nextBus(undefined, { waiting: false })), '. Open for live times');
    assert.doesNotMatch(String(en.nextBus(undefined, { waiting: false })), /spin/);
});

test('the minutes badge: colour by how soon, short on screen, in full for screen readers, in the page\'s language', async () => {
    const en = await browserModule('tools/buses/client/render.js', 'en');
    const el = await browserModule('tools/buses/client/render.js', 'el');
    const badge = (r, m) => String(r.headerBadge({ arrivals: [{ line: '1', minutes: m }] }));
    assert.match(badge(en, 3), /time-due/);
    assert.match(badge(en, 4), /time-close/);
    assert.match(badge(en, 8), /time-close/);
    assert.match(badge(en, 9), /time-later/);
    assert.match(badge(en, 9), /<span aria-hidden="true">9'<\/span><span class="sr-only">9 minutes<\/span>/);
    assert.match(badge(el, 9), /<span aria-hidden="true">9'<\/span><span class="sr-only">9 λεπτά<\/span>/);
    assert.match(badge(en, 2), /<span class="sr-only">2 minutes, arriving soon<\/span>/);
    assert.equal(String(en.headerBadge({ arrivals: [] })), '');
});

test('one arrival: line, destination and minutes, as a screen reader hears it', async () => {
    const el = await browserModule('tools/buses/client/render.js', 'el');
    const row = String(el.arrivalRow(arrivals[1]));
    assert.match(row, /^\s*<li class="arrival-row" data-key="040\nΠΕΙΡΑΙΑΣ">/, 'keyed by its line and where it goes, so a changed time is marked (decision 82)');
    assert.match(row, /time-close/);
    assert.equal(spoken(row).replace(/\s+/g, ' ').trim(), 'Γραμμή 040 , ΠΕΙΡΑΙΑΣ, 7 λεπτά');
    // As large as the closed row's next bus (decision 79)
    assert.match(row, /<span class="bus-plate pill-l"><span class="sr-only">Γραμμή <\/span>040<\/span>/);
});

// Decision 79: a line to one place is one row, its next bus at the right and
// the next two "then in" under where it goes; the same line elsewhere, or
// another line there, a row of its own, in the order of their first bus
test('one row a line and where it goes: the next bus, then the next two', async () => {
    const { arrivalRows } = await browserModule('tools/buses/client/render.js', 'en');
    const airport = { el: 'ΑΕΡΟΔΡΟΜΙΟ', en: 'AIRPORT' };
    const html = String(arrivalRows({ arrivals: [
        { line: 'Χ95', to: airport, minutes: 3 },
        { line: '040', to: { en: 'PIRAEUS' }, minutes: 7 },
        { line: 'Χ95', to: airport, minutes: 15 },
        { line: 'Χ95', to: { en: 'SYNTAGMA' }, minutes: 20 },
        { line: 'Χ95', to: airport, minutes: 31 },
        { line: 'Χ95', to: airport, minutes: 41 },
    ] }));
    const rows = html.split(/<li class="arrival-row" data-key="[^"]*">/).slice(1);
    assert.equal(rows.length, 3);
    assert.equal(spoken(rows[0]).replace(/\s+/g, ' ').trim(), 'Line Χ95 , AIRPORT, 3 minutes, arriving soon , then in 15 minutes, 31 minutes');
    assert.ok(!rows[0].includes("41'"), 'two after the first, no more');
    assert.match(rows[1], /PIRAEUS/);
    assert.ok(!rows[1].includes('arrival-then'), 'one bus: nothing after it');
    assert.match(rows[2], /SYNTAGMA/);
    // Home's nearest stop (decision 81): the first rows, each still with its next two
    const first = String(arrivalRows({ arrivals: [
        { line: 'Χ95', to: airport, minutes: 3 }, { line: '040', to: { en: 'PIRAEUS' }, minutes: 7 }, { line: 'Χ95', to: airport, minutes: 15 },
    ] }, 1)).split(/<li class="arrival-row" data-key="[^"]*">/).slice(1);
    assert.equal(first.length, 1);
    assert.match(first[0], /then/);
});

// Decision 87: after OASA's, the lines it shows no bus for that have one not
// on its way yet, by the timetable, under a line saying so, their times "~"
test('a stop\'s buses not on their way yet: after the live ones, said so, their times about', async () => {
    const { arrivalRows } = await browserModule('tools/buses/client/render.js', 'en');
    const airport = { el: 'ΑΕΡΟΔΡΟΜΙΟ', en: 'AIRPORT' };
    const scheduled = [{ line: 'Χ95', to: airport, minutes: 3 }, { line: 'Χ95', to: airport, minutes: 15 }, { line: '040', to: { en: 'PIRAEUS' }, minutes: 20 }];
    const html = String(arrivalRows({ arrivals: [{ line: '3', to: { en: 'NEA FILOTHEI' }, minutes: 4 }], scheduled }));
    const parts = html.split('arrival-later');
    assert.equal(parts.length, 2);
    assert.match(parts[0], /NEA FILOTHEI/, 'the live bus first');
    assert.match(parts[1], /Not on their way yet, by the timetable/);
    const later = parts[1].split(/<li class="arrival-row arrival-timetable" data-key="[^"]*">/).slice(1);
    assert.equal(later.length, 2);
    assert.equal(spoken(later[0]).replace(/\s+/g, ' ').trim(), 'Line Χ95 , AIRPORT, about 3 minutes , then in about 15 minutes');
    assert.match(later[0], /<span aria-hidden="true">~3'<\/span>/);
    // Keyed apart from a live row of the same line, so a bus going from one to the other isn't one changing time
    assert.match(parts[1], /data-key="Χ95\nAIRPORT\n~"/);
    // None live: OASA's word first, then the timetable's
    const none = String(arrivalRows({ arrivals: [], scheduled }));
    assert.ok(none.indexOf('No upcoming arrivals') < none.indexOf('Not on their way yet'));
    // Home's few rows: the live ones first, the timetable's in what's left
    const home = String(arrivalRows({ arrivals: [{ line: '3', to: { en: 'NEA FILOTHEI' }, minutes: 4 }], scheduled }, 2));
    assert.equal((home.match(/class="arrival-row/g) ?? []).length, 2);
    assert.equal(String(arrivalRows({ arrivals: [{ line: '3', to: { en: 'X' }, minutes: 4 }], scheduled }, 1)).includes('arrival-later'), false);
});

test('every line is listed; an unknown line or destination says so', async () => {
    const { arrivalRows } = await browserModule('tools/buses/client/render.js', 'en');
    const html = String(arrivalRows({ arrivals }));
    assert.equal((html.match(/class="arrival-row/g) ?? []).length, 3);
    assert.match(spoken(html), /\?/);
    assert.match(html, /Unknown line|unknown/i);
    assert.match(String(arrivalRows({ arrivals: [], unavailable: true })), /unavailable/i);
    assert.equal(String(arrivalRows(undefined)), '');
});

test('names from OASA and what was typed are escaped', async () => {
    const { arrivalRows, searchResults, searchStatus, stopItem } = await browserModule('tools/buses/client/render.js', 'en');
    const evil = { line: '<b>', name: { el: '<img src=x onerror=alert(1)>', en: '<img src=x onerror=alert(1)>' }, directions: [{ to: { el: '<b>', en: '<b>' }, stops: [] }, { to: { el: '<img src=x>', en: '<img src=x>' }, stops: [] }] };
    const html = String(arrivalRows({ arrivals: [{ line: '<b>', to: { en: '<img src=x onerror=alert(1)>' }, minutes: 1 }] }))
        + String(stopItem({ ...stop, name: { en: 'A & <B>' }, lines: ['<b>'] }, 0))
        + String(searchResults([evil], [{ ...stop, name: { en: 'A & <B>' }, lines: ['<b>'] }], 20));
    assert.doesNotMatch(html, /<img|<b>/);
    assert.match(html, /&lt;img src=x/);
    assert.match(html, /A &amp; &lt;B&gt;/);
    // In an address too
    assert.match(html, /\/buses\/%3Cb%3E"/);
    // The status line is text (textContent), never HTML
    assert.equal(searchStatus('<b>', [], []), 'No stop or line matches “<b>”.');
});

test('a stop row without a location has no distance; opened when asked', async () => {
    const { stopItem } = await browserModule('tools/buses/client/render.js', 'en');
    const somewhere = { ...stop, meters: undefined };
    const plain = String(stopItem(somewhere, 0));
    assert.match(spoken(plain.match(/<button[^]*?<\/button>/)[0]), /^SYNTAGMA\s*, stop code 10361\s*\.?/);
    assert.doesNotMatch(plain, / m<|km/);
    const opened = String(stopItem(somewhere, 0, { open: true }));
    assert.match(opened, /aria-expanded="true"/);
    assert.match(opened, /class="accordion-collapse collapse show"/);
    assert.doesNotMatch(opened, /stop-toggle collapsed/);
});

const line = {
    line: '040', name: { el: 'ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ', en: 'PEIRAIAS - SYNTAGMA' },
    directions: [{ to: { el: 'ΠΕΙΡΑΙΑΣ', en: 'PEIRAIAS' }, stops: ['10341', '1'] }, { to: { el: 'ΣΥΝΤΑΓΜΑ', en: 'SYNTAGMA' }, stops: ['1', '10341'] }],
};
const circular = { line: 'Κ1', name: { el: 'ΚΥΚΛΟΣ', en: 'KYKLOS' }, directions: [{ to: { el: 'ΚΥΚΛΟΣ', en: 'KYKLOS' }, stops: ['5', '6'] }] };

for (const lang of ['en', 'el']) {
    test(`${lang}: search results and the way back are accessible and fully translated`, async () => {
        const render = await browserModule('tools/buses/client/render.js', lang);
        const keys = Object.keys(strings(lang));
        const check = html => assert.deepEqual(markupProblems(String(html), { keys }), []);
        check(render.searchResults([line, circular], [stop, { ...stop, code: '10341', meters: undefined }], 20));
        check(render.searchResults([], [stop, stop, stop], 2));
        check(render.backLink());
        check(`<ul>${render.favouriteLine(line, 1)}${render.favouriteLine(circular, 0)}</ul>`);
    });
}

test('a found stop says its name, code, distance and lines, all in its link', async () => {
    const { stopResult } = await browserModule('tools/buses/client/render.js', 'en');
    const html = String(stopResult(stop));
    assert.match(html, /<a class="[^"]*search-result" href="\/buses\?stop=10361" data-view>/);
    assert.equal(spoken(html).replace(/\s+/g, ' ').trim(), 'SYNTAGMA , stop code 10361 , 86 m , Lines: 040, Χ95');
    const somewhere = { ...stop, meters: undefined };
    assert.equal(spoken(String(stopResult(somewhere))).replace(/\s+/g, ' ').trim(), 'SYNTAGMA , stop code 10361 , Lines: 040, Χ95');
});

test('a found line: its number and its name in the page\'s language', async () => {
    const en = await browserModule('tools/buses/client/render.js', 'en');
    const el = await browserModule('tools/buses/client/render.js', 'el');
    const html = String(en.lineResult(line));
    assert.match(html, /href="\/buses\/040">/);
    assert.match(html, /<span class="bus-plate pill-m">/);
    assert.equal(spoken(html).replace(/\s+/g, ' ').trim(), 'Line 040, PEIRAIAS - SYNTAGMA');
    assert.equal(spoken(String(el.lineResult(line))).replace(/\s+/g, ' ').trim(), 'Γραμμή 040, ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ');
    assert.match(String(el.lineResult(line)), /href="\/el\/buses\/040"/);
});

test('results: lines, then the first stops, and a button for more', async () => {
    const { searchResults } = await browserModule('tools/buses/client/render.js', 'en');
    const html = String(searchResults([line], [stop, stop, stop], 2));
    assert.deepEqual([...html.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map(m => m[1]), ['Lines', 'Stops']);
    assert.equal(html.match(/\?stop=/g).length, 2);
    assert.match(html, /class="[^"]*more-results"[^>]*>More</);
    assert.doesNotMatch(String(searchResults([], [stop], 20)), /Lines<|more-results/);
});

test('what the search found, for the status line', async () => {
    const en = await browserModule('tools/buses/client/render.js', 'en');
    const el = await browserModule('tools/buses/client/render.js', 'el');
    assert.equal(en.searchStatus('040', [line], [stop, stop]), 'Lines: 1 · Stops: 2');
    assert.equal(en.searchStatus('x', [], [stop]), 'Stops: 1');
    assert.equal(en.searchStatus(' zzz ', [], []), 'No stop or line matches “zzz”.');
    assert.equal(el.searchStatus('zzz', [], []), 'Καμία στάση ή γραμμή δεν ταιριάζει με «zzz».');
});

test('results look tappable: an arrow on each, and a hint that says what tapping does', async () => {
    const { searchResults } = await browserModule('tools/buses/client/render.js', 'en');
    const hint = html => html.match(/<p class="search-hint">([^<]+)<\/p>/)?.[1];
    const both = String(searchResults([line], [stop, stop], 20));
    assert.equal(hint(both), 'Tap a stop to see when its next buses come, or a line to see its stops.');
    assert.equal(hint(String(searchResults([], [stop], 20))), 'Tap a stop to see when its next buses come.');
    assert.equal(hint(String(searchResults([line], [], 20))), 'Tap a line to see its stops.');
    assert.equal(String(searchResults([], [], 20)).trim(), '');
    // One arrow inside every link, hidden from screen readers (the hint isn't in a link's name)
    const links = both.match(/<a [^]*?<\/a>/g);
    assert.equal(links.length, 3);
    for (const link of links) assert.match(link, /<svg class="icon search-result-arrow" aria-hidden="true">/);
});

// Decision 79: the code isn't one more number on the stop's line; screen
// readers hear it with the name (five headings called SYNTAGMA), and the
// opened stop shows it, as on its sign
test('a stop\'s code: heard with its name, seen only once it\'s opened', async () => {
    for (const lang of ['en', 'el']) {
        const { stopItem } = await browserModule('tools/buses/client/render.js', lang);
        const html = String(stopItem(stop, 0));
        const button = html.split('</button>')[0];
        const body = html.slice(html.indexOf('accordion-collapse'));
        assert.ok(button.includes(`<span class="sr-only">, ${lang === 'en' ? 'stop code' : 'κωδικός στάσης'} 10361</span>`), button);
        const seen = button.replace(/<span class="sr-only">[^<]*<\/span>/g, '').replace(/<[^>]*>/g, '');
        assert.equal(seen.includes('10361'), false, 'not seen on the stop\'s line');
        // After its lines, which matter more (the page puts it at their right)
        assert.ok(body.includes(`<p class="stop-code mb-0">${lang === 'en' ? 'Stop' : 'Στάση'} 10361</p>`), body);
        assert.ok(body.indexOf('stop-code') > body.indexOf('stop-lines'), 'after the lines');
    }
});

test('a stop\'s star, on its line before its walking directions, says which stop it stars; the favourites\' rows have their own ids', async () => {
    const { stopItem } = await browserModule('tools/buses/client/render.js', 'en');
    const html = String(stopItem(stop, 3));
    assert.match(html, /<button type="button" class="favourite-btn stop-favourite" data-favourite="stop" data-key="10361" aria-pressed="false">/);
    assert.match(html, /<span class="sr-only">Favourite: SYNTAGMA 10361<\/span><\/button>/);
    // On the stop's line, after its button, before the walking directions (so
    // the keyboard reaches them in that order); the next bus's minutes after
    // both, on the next bus's line (decision 79)
    assert.ok(html.indexOf('data-favourite') > html.indexOf('</button>') && html.indexOf('data-favourite') < html.indexOf('directions-btn'), 'after the stop\'s button, before the walking directions');
    assert.ok(html.indexOf('header-badge-wrap') > html.indexOf('directions-btn'), 'the minutes after both');
    const favourite = String(stopItem(stop, 3, { id: 'fav-stop' }));
    assert.match(favourite, /data-bs-target="#fav-stop-3"[^>]*aria-controls="fav-stop-3"/);
    assert.match(favourite, /<div id="fav-stop-3" class="accordion-collapse/);
});

test('a starred line: its plate and where it goes, linking to its page that way', async () => {
    const { favouriteLine } = await browserModule('tools/buses/client/render.js', 'en');
    const html = String(favouriteLine(line, 1));
    assert.match(html, /href="\/buses\/040\?dir=1">/);
    assert.match(spoken(html), /Line 040, To SYNTAGMA/);
    assert.match(String((await browserModule('tools/buses/client/render.js', 'el')).favouriteLine(line, 0)), /href="\/el\/buses\/040">/);
});
