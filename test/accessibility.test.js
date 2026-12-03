import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { BAR_COLOURS } from '../public/js/core/theme.js';
import { loadConfig } from '../server/config.js';
import { renderPages } from '../server/pages/index.js';
import { mergeStrings } from '../server/pages/i18n.js';
import { loadTools, stringTables } from '../server/pages/registry.js';
import { suburbanStationPage, tramStopPage } from '../server/pages/network-stations.js';
import { stationPage } from '../server/pages/stations.js';
import { lineData, linePage } from '../server/pages/bus-lines.js';
import { lineSlug } from '../public/js/core/lines.js';
import { rail } from './fixtures/rail.js';
import { bareLineProblems, dashProblems, formProblems, headingProblems, iconProblems, idProblems, nameProblems, newTabProblems, untranslatedProblems } from './support/markup.js';

// Accessibility checks on every public page as the server sends it (WCAG 2.2
// AA basics), and on the colours in style.css. Content drawn by the pages'
// scripts (announcements, routes, arrivals) is checked in real browsers by
// test/browser/ (axe-core and a keyboard walk on every page).

const { pages, notFound, errorPage, renderPage } = renderPages();
const tools = loadTools();
// The station pages, from a small network (the real rail.json isn't in the repository)
const stationPages = Object.fromEntries(['en', 'el'].flatMap(lang => [null, 'x', 'a', 'b', 'c'].map(id =>
    [`(station ${id ?? 'index'}, ${lang})`, renderPage(stationPage(rail, id, { tools }), lang)])));
// The tram's and the suburban railway's, from the browser tests' data, the
// railway's on a day it has trains and on one with none
const browserData = name => JSON.parse(readFileSync(new URL(`./browser/data/${name}`, import.meta.url), 'utf8'));
const [testRail, testTrains] = [browserData('rail.json'), browserData('trains.json')];
const quietTrains = { ...testTrains, dates: { ...testTrains.dates, '2026-10-22': [] } };
const networkPages = Object.fromEntries(['en', 'el'].flatMap(lang => [
    ...[null, 'syntagma', 'kallithea'].map(id => [`(tram stop ${id ?? 'index'}, ${lang})`, renderPage(tramStopPage(testRail, id, { tools, trains: testTrains, busStops: browserData('bus-stops.json') }), lang)]),
    ...[null, 'piraeus', 'airport'].map(id => [`(suburban station ${id ?? 'index'}, ${lang})`, renderPage(suburbanStationPage(testRail, quietTrains, id, { tools, today: '2026-10-21', busStops: browserData('bus-stops.json') }), lang)]),
    // A metro station with buses near it, from the same data
    [`(station syntagma with buses, ${lang})`, renderPage(stationPage(testRail, 'syntagma', { tools, trains: testTrains, busStops: browserData('bus-stops.json') }), lang)],
]));
// The bus line pages, both directions, from the same data (decision 86)
const buses = lineData(browserData('bus-lines.json'), browserData('bus-stops.json'), browserData('bus-schedules.json'), testRail, testTrains, { kind: 'weekday', holiday: true });
const linePages = Object.fromEntries(['en', 'el'].flatMap(lang => [['040', 0], ['040', 1], ['Χ95', 0]].map(([line, dir]) =>
    [`(bus line ${line}, way ${dir}, ${lang})`, renderPage(linePage(buses, buses.bySlug.get(lineSlug(line)), { tools, dir }), lang)])));
// And the pages that have ads, with every ad setting on
const adPages = (() => {
    const withAds = renderPages(tools, loadConfig({ ADSENSE_CLIENT: 'ca-pub-1234567890123456', ADSENSE_SLOT_HOME: '1111111111', ADSENSE_SLOT_INFO: '2222222222', ADSENSE_SLOT_STATION: '3333333333' }));
    return {
        '/ (with ads)': withAds.pages['/'], '/el/info (with ads)': withAds.pages['/el/info'],
        '/privacy (with ads)': withAds.pages['/privacy'], '/el/privacy (with ads)': withAds.pages['/el/privacy'],
        '/terms (with ads)': withAds.pages['/terms'], '/el/terms (with ads)': withAds.pages['/el/terms'],
        '(station x, with ads)': withAds.renderPage(stationPage(rail, 'x', { tools }), 'el'),
    };
})();
const all = { ...pages, '(404)': notFound('/nope'), '(404, Greek)': notFound('/el/nope'), '(error)': errorPage('/subway/stations/x'), '(error, Greek)': errorPage('/el/subway/stations/x'), ...stationPages, ...networkPages, ...linePages, ...adPages };

// Every string in each language: the shell's, the station pages', each tool's and the tools' names
const STRINGS = mergeStrings(...stringTables(tools));

const main = html => html.match(/<main[^>]*>([\s\S]*)<\/main>/)[1];

for (const [path, html] of Object.entries(all)) {
    test(`${path}: page language, title and one main heading`, () => {
        assert.match(html, /<html lang="(en|el)"/);
        assert.match(html, /<title>[^<]+<\/title>/);
        assert.equal((main(html).match(/<h1\b/g) ?? []).length, 1, 'exactly one <h1> in <main>');
    });

    test(`${path}: headings don't skip levels`, () => {
        assert.deepEqual(headingProblems(main(html)), []);
    });

    test(`${path}: buttons and links have names`, () => {
        assert.deepEqual(nameProblems(html), []);
    });

    test(`${path}: icons are hidden from screen readers, images have alt text`, () => {
        assert.deepEqual(iconProblems(html), []);
    });

    test(`${path}: links that open a new tab say so`, () => {
        assert.deepEqual(newTabProblems(html), []);
    });

    test(`${path}: ids are unique, and the ids that labels and ARIA refer to exist`, () => {
        assert.deepEqual(idProblems(html), []);
    });

    test(`${path}: form fields have labels, and nothing forces its own tab order`, () => {
        assert.deepEqual(formProblems(html), []);
    });

    // DESIGN.md: a line is always its pill
    test(`${path}: every line it names is shown by its pill`, () => {
        assert.deepEqual(bareLineProblems(html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1]), []);
    });

    // DESIGN.md: dashes are the plain hyphen, in the title too
    test(`${path}: no long dash (– or —), only the plain hyphen`, () => {
        assert.deepEqual(dashProblems(html), []);
    });

    // (Every string a view uses exists in both languages: templates.test.js)
    test(`${path}: no string shows as its key, and nothing is left of the templates`, () => {
        assert.deepEqual(untranslatedProblems(main(html), Object.keys(STRINGS.en)), []);
        assert.doesNotMatch(html, /\{\{|\sdata-(lang|i18n)/);
    });
}

// What the pages' scripts draw comes from the strings too
test('no string has a long dash (– or —), in either language', () => {
    for (const lang of ['en', 'el']) {
        assert.deepEqual(Object.entries(STRINGS[lang]).filter(([, text]) => /[–—]/.test(text)), [], lang);
    }
});

// ── Colours ─────────────────────────────────────────────────────────────────

function luminance(hex) {
    const full = hex.length === 4 ? `#${[...hex.slice(1)].map(c => c + c).join('')}` : hex;
    const [r, g, b] = [1, 3, 5].map(i => parseInt(full.slice(i, i + 2), 16) / 255)
        .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

// The colours of each colour mode: Bootstrap's own, then style.css's (which
// sets Bootstrap's variables and adds Wayhop's --wh- ones), as the page gets
// them from <html data-bs-theme>
const MODES = ['dark', 'light'];
const STYLE = readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');
const BOOTSTRAP = readFileSync(new URL('../node_modules/bootstrap/dist/css/bootstrap.css', import.meta.url), 'utf8');
const tokensOf = mode => {
    // The rules for :root and for the mode, in order
    const blocks = css => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(([, selector]) => selector.split(';').pop().split(',').some(sel => sel.trim() === ':root' || sel.trim().replace(/"/g, '') === `[data-bs-theme=${mode}]`))
        .map(m => m[2]);
    const tokens = {};
    for (const block of [...blocks(BOOTSTRAP), ...blocks(STYLE)]) {
        for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) tokens[name] = value.trim();
    }
    return tokens;
};
const TOKENS = Object.fromEntries(MODES.map(mode => [mode, tokensOf(mode)]));
// A colour as #rrggbb: written out, or a var(--name) of one, in a colour mode
function resolve(value, mode) {
    const name = value.match(/^var\((--[\w-]+)\)$/)?.[1];
    const colour = name ? TOKENS[mode][name] : value;
    return /^#[0-9a-f]{3,6}$/i.test(colour ?? '') ? colour.toLowerCase() : null;
}

// The surfaces text sits on: page, map, card and raised elements
const SURFACES = ['--bs-body-bg', '--wh-map-bg', '--bs-tertiary-bg', '--bs-secondary-bg'];

// Text colours that are allowed below 4.5:1 on those surfaces, and why
const EXCEPTIONS = {
    'var(--wh-ink)': 'dark text, only used on the light line colours (checked below)',
    '#fff': 'white text, only used on the metro lines\' colours (checked below) and the due time (checked below)',
    'var(--wh-on-close)': 'the text on the due time\'s solid green (checked below)',
    'var(--wh-on-highlight)': 'the symbol on the car to ride in, only on its solid colour (checked below)',
    'var(--wh-brand-dot)': 'the dot in the wordmark, decoration hidden from screen readers',
    'var(--bs-border-color)': 'the decorative "/" between EN and ΕΛ, hidden from screen readers',
};

const hexOf = (name, mode) => resolve(`var(${name})`, mode);
// The maps are black in both, but only the dark mode's own text colours ever meet them
const surfacesOf = mode => mode === 'dark' ? SURFACES : SURFACES.filter(name => name !== '--wh-map-bg');

for (const mode of MODES) {
    test(`${mode} mode: the colours are all known`, () => {
        for (const name of SURFACES) assert.ok(hexOf(name, mode), `${name} isn't a colour`);
    });

    test(`${mode} mode: every text colour in style.css meets WCAG AA (4.5:1) on every surface`, () => {
        const colours = new Set([...STYLE.matchAll(/(?<![-\w])color:\s*([^;!]+?)\s*(?:!important)?;/gi)].map(m => m[1]));
        colours.delete('inherit');
        colours.delete('transparent');
        colours.delete('CanvasText');
        assert.ok(colours.size >= 10, 'found the text colours');
        for (const colour of colours) {
            if (EXCEPTIONS[colour]) continue;
            const hex = resolve(colour, mode);
            assert.ok(hex, `${colour} isn't a colour or a variable of one`);
            for (const surface of surfacesOf(mode)) {
                const ratio = contrast(hex, hexOf(surface, mode));
                assert.ok(ratio >= 4.5, `${colour} (${hex}) on ${surface} is ${ratio.toFixed(2)}:1`);
            }
        }
    });

    // Decision 80: a bus plate is a step darker than the page and cards, so
    // it reads as a plate (not loud: it carries no meaning of its own), and
    // what's written on it, its number or a link's blue, still meets AA
    test(`${mode} mode: a bus plate stands apart from the page and cards, its number and link readable on it`, () => {
        const plate = hexOf('--wh-plate-bg', mode);
        assert.ok(plate, '--wh-plate-bg is a colour');
        for (const surface of ['--bs-body-bg', '--bs-tertiary-bg']) {
            const ratio = contrast(plate, hexOf(surface, mode));
            assert.ok(ratio >= 1.25 && ratio < 2, `the plate on ${surface} is ${ratio.toFixed(2)}:1`);
        }
        for (const text of ['--bs-body-color', '--bs-link-color']) {
            const ratio = contrast(hexOf(text, mode), plate);
            assert.ok(ratio >= 4.5, `${text} on the plate is ${ratio.toFixed(2)}:1`);
        }
    });

    // Controls sit on the page and on cards, never on raised parts (chips, pills)
    test(`${mode} mode: the edge of a control stands out where controls sit (3:1, WCAG 1.4.11)`, () => {
        const edge = hexOf('--wh-control-edge', mode);
        assert.ok(edge, '--wh-control-edge is a colour');
        for (const surface of ['--bs-body-bg', '--bs-tertiary-bg']) {
            const ratio = contrast(edge, hexOf(surface, mode));
            assert.ok(ratio >= 3, `--wh-control-edge on ${surface} is ${ratio.toFixed(2)}:1`);
        }
    });

    test(`${mode} mode: a station sign's name is readable on its panel`, () => {
        const ratio = contrast(hexOf('--wh-ink', mode), hexOf('--wh-sign', mode));
        assert.ok(ratio >= 4.5, `--wh-ink on --wh-sign is ${ratio.toFixed(2)}:1`);
    });

    test(`${mode} mode: a station sign's panel stands out on the page`, () => {
        // On a dark page by its brightness; on a light one it gets an edge (3:1 of the page is out of reach of an off-white panel)
        const edge = hexOf('--wh-sign-edge', mode);
        if (mode === 'light') {
            assert.ok(edge, 'a light page gives the panel an edge');
            assert.ok(contrast(edge, hexOf('--bs-body-bg', mode)) >= 1.3, 'an edge that can be seen');
            return;
        }
        for (const surface of ['--bs-body-bg', '--bs-tertiary-bg']) {
            const ratio = contrast(hexOf('--wh-sign', mode), hexOf(surface, mode));
            assert.ok(ratio >= 3, `--wh-sign on ${surface} is ${ratio.toFixed(2)}:1`);
        }
    });

    test(`${mode} mode: every line stands out on the maps' background (3:1, as for graphics)`, () => {
        for (const [id, line] of Object.entries(ALL_LINES())) {
            const ratio = contrast(line.color.toLowerCase(), hexOf('--wh-map-bg', mode));
            assert.ok(ratio >= 3, `${id}: ${line.color} on the map is ${ratio.toFixed(2)}:1`);
        }
    });

    test(`${mode} mode: the map's text and links are readable on its background`, () => {
        for (const name of ['--wh-map-text', '--wh-map-link']) {
            const ratio = contrast(hexOf(name, mode), hexOf('--wh-map-bg', mode));
            assert.ok(ratio >= 4.5, `${name} on the map is ${ratio.toFixed(2)}:1`);
        }
    });

    // The time badge's tiers (DESIGN.md): text on its own colour, on every
    // surface it can sit on (a tint is 10% of its colour over the surface)
    test(`${mode} mode: time badges are readable: solid green, tints over the page, cards and raised parts`, () => {
        const rgb = hexColour => [1, 3, 5].map(i => parseInt(hexColour.slice(i, i + 2), 16));
        const tint = (colour, surface) => `#${rgb(colour).map((c, i) => Math.round(c * 0.1 + rgb(surface)[i] * 0.9).toString(16).padStart(2, '0')).join('')}`;
        assert.ok(contrast(hexOf('--wh-on-close', mode), hexOf('--wh-close', mode)) >= 4.5, 'the text on the solid green');
        for (const name of ['--wh-close', '--wh-second-last', '--wh-last']) {
            assert.equal(TOKENS[mode][`${name}-rgb`].replace(/\s/g, ''), rgb(hexOf(name, mode)).join(','), `${name}-rgb is ${name}`);
            for (const surface of SURFACES.filter(s => s !== '--wh-map-bg')) {
                const ratio = contrast(hexOf(name, mode), tint(hexOf(name, mode), hexOf(surface, mode)));
                assert.ok(ratio >= 4.5, `${name} on its tint over ${surface} is ${ratio.toFixed(2)}:1`);
            }
        }
    });

    test(`${mode} mode: the car to ride in and the menu button's icon show on cards`, () => {
        const card = hexOf('--bs-tertiary-bg', mode);
        const car = hexOf('--wh-highlight', mode);
        // Solid, so it stands out from the card and the other cars (graphics 3:1)
        assert.ok(contrast(car, card) >= 3, 'the car on the card');
        assert.ok(contrast(car, hexOf('--bs-secondary-bg', mode)) >= 3, 'the car beside the others');
        assert.ok(contrast(hexOf('--wh-on-highlight', mode), car) >= 3, 'its symbol on the car');
        assert.ok(contrast(hexOf('--bs-primary', mode), car) >= 3, 'a lift on the car');
        // "Near Back" under it, in words
        assert.ok(contrast(car, card) >= 4.5, 'its name under it');
        // Brand yellow carries the menu button's icon (a graphic)
        assert.ok(contrast(hexOf('--wh-brand-yellow', mode), card) >= 3, 'the menu button\'s icon');
    });

    test(`${mode} mode: the bar's colour is the navigation's`, () => {
        const full = hex => hex.length === 4 ? `#${[...hex.slice(1)].map(c => c + c).join('')}` : hex;
        assert.equal(BAR_COLOURS[mode], full(hexOf('--bs-tertiary-bg', mode)));
    });
}

const curatedLines = name => JSON.parse(readFileSync(new URL(`../data/curated/${name}.json`, import.meta.url), 'utf8'));
// Every line: the metro's (lines.json), the tram's (tram.json) and the suburban railway's (suburban.json)
const ALL_LINES = () => ({ ...curatedLines('lines'), ...curatedLines('tram').lines, ...curatedLines('suburban').lines });

// The line colours in style.css (.line-m1 { background-color; color }), by line
const LINE_COLOURS = (() => {
    const ids = new Set(Object.keys(ALL_LINES()).map(id => id.toLowerCase()));
    const rules = {};
    for (const [, selectors, body] of STYLE.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/((?:\s*\.line-[a-z]+\d*\s*,?)+)\{([^}]*)\}/g)) {
        const background = body.match(/background-color:\s*([^;]+);/)?.[1].trim();
        const color = body.match(/(?<![-\w])color:\s*([^;]+);/)?.[1].trim();
        for (const [, id] of selectors.matchAll(/\.line-([a-z]+\d*)/g)) if (ids.has(id)) rules[id] = { background, color };
    }
    return rules;
})();

// The lines' colours are the same in every colour mode (they are the lines' own)
test('every line\'s colour in style.css is its colour in lines.json, tram.json or suburban.json', () => {
    const lines = ALL_LINES();
    for (const [id, line] of Object.entries(lines)) {
        for (const mode of MODES) assert.equal(resolve(LINE_COLOURS[id.toLowerCase()]?.background ?? '', mode), line.color.toLowerCase(), `.line-${id.toLowerCase()} in style.css`);
    }
    assert.ok(lines.T6 && lines.T7, 'and the tram');
});

test('the tram lines\' badges have dark text', () => {
    for (const id of Object.keys(curatedLines('tram').lines)) assert.equal(LINE_COLOURS[id.toLowerCase()].color, 'var(--wh-ink)', `.line-${id.toLowerCase()}`);
});

test('the metro lines\' badges have white text', () => {
    const lines = JSON.parse(readFileSync(new URL('../data/curated/lines.json', import.meta.url), 'utf8'));
    for (const id of Object.keys(lines)) assert.equal(resolve(LINE_COLOURS[id.toLowerCase()].color, 'dark'), '#fff', `.line-${id.toLowerCase()}`);
});

test('line pills are readable on every line colour', () => {
    assert.ok(Object.keys(LINE_COLOURS).length >= 5);
    for (const [id, { background, color }] of Object.entries(LINE_COLOURS)) {
        const text = resolve(color ?? '', 'dark');
        assert.ok(text, `.line-${id} sets its text colour`);
        const ratio = contrast(text, resolve(background, 'dark'));
        assert.ok(ratio >= 4.5, `.line-${id}: ${text} on ${background} is ${ratio.toFixed(2)}:1`);
    }
});
