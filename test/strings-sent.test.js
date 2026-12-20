import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { withFares } from '../server/pages/i18n.js';
import { BROWSER_SHARED } from '../server/pages/layout.js';
import { renderPages } from '../server/pages/index.js';
import { INFO, STRINGS, TOOLS } from '../server/pages/registry.js';

// The site's strings (STRINGS in server/pages/registry.js): one table per
// language, from every strings file. What a page sends its scripts
// (server/pages/layout.js): the strings its `send` names, and the shared ones
// the scripts every page can load use (BROWSER_SHARED), not all the shared
// ones its view used

const ROOT = new URL('..', import.meta.url).pathname;
const { pages } = renderPages();
const sent = html => JSON.parse(html.match(/<script type="application\/json" id="strings">(.*?)<\/script>/s)[1]);
/** @param {string} file */
const read = file => JSON.parse(readFileSync(join(ROOT, file), 'utf8'));

// Every strings file, as written: the site's (server/views/*.json) and each tool's
const STRING_FILES = [
    ...readdirSync(join(ROOT, 'server/views')).filter(f => f.endsWith('.json')).map(f => `server/views/${f}`),
    ...readdirSync(join(ROOT, 'tools'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => `tools/${d.name}/strings.json`),
];

// One table holds them all, so a key in two files would quietly lose one text
test('every strings file is in the one table, and no two have the same key', () => {
    const seen = new Map();
    for (const file of STRING_FILES) {
        for (const [lang, table] of Object.entries(read(file))) {
            for (const key of Object.keys(table)) {
                assert.ok(key in STRINGS[lang], `${file}: ${key} isn't in the table`);
                if (lang === 'en') {
                    assert.equal(seen.get(key), undefined, `${key} is in ${seen.get(key)} and ${file}`);
                    seen.set(key, file);
                }
            }
        }
    }
});

// Every key the browser's code looks up: t('key') and s('key'), and the start
// of one it builds (t(`location.${problem}`))
function keysLookedUp() {
    const dirs = ['public/js/core', ...TOOLS.map(t => `tools/${t.id}/client`)];
    const code = dirs.flatMap(dir => readdirSync(join(ROOT, dir)).filter(f => f.endsWith('.js')).map(f => readFileSync(join(ROOT, dir, f), 'utf8'))).join('\n');
    return [...code.matchAll(/\b[ts]\((?:'([a-z0-9.-]+)'|`([a-z0-9.-]+)\$\{)/g)].map(m => m[1] ?? m[2]);
}

test('every shared string the browser\'s code looks up is one pages send', () => {
    // A page's own: a tool's, Home's, the station and bus line pages' (sent
    // by `send`); the rest, the site's own strings and the tools' names, are shared
    const ownKeys = new Set(STRING_FILES.filter(file => file !== 'server/views/strings.json').flatMap(file => Object.keys(read(file).en)).filter(key => !key.startsWith('tool.')));
    const shared = new Set(Object.keys(STRINGS.en).filter(key => !ownKeys.has(key)));
    // A whole key, or the start of one the code builds ('location.')
    const has = (keys, key) => keys.has(key) || (key.endsWith('.') && [...keys].some(k => k.startsWith(key)));
    const keys = keysLookedUp();
    assert.ok(keys.length > 50, 'found the lookups');
    for (const key of keys) {
        if (has(ownKeys, key)) continue;
        assert.ok(has(shared, key), `${key} isn't a string`);
        assert.match(key, BROWSER_SHARED, `${key} is looked up in the browser but not sent`);
    }
});

test('a page sends its own strings and the shared ones scripts use, in its language', () => {
    const home = sent(pages['/']);
    assert.ok(home['announcements.loading'] && home['shell.offline-ready'] && home['location.denied']);
    // Its view's strings stay in the HTML
    for (const key of ['home.title', 'nav.home', 'menu.about', 'tool.subway.title']) assert.equal(home[key], undefined, key);
    for (const page of Object.values(pages)) {
        for (const key of Object.keys(sent(page))) assert.ok(BROWSER_SHARED.test(key) || !key.match(/^(home|nav|menu|tool|theme|language|install|offline|notfound|error|about|privacy|contact|ads|app)\./), key);
    }
    const buses = sent(pages['/el/buses']);
    assert.ok(Object.keys(buses).some(k => k.startsWith('buses.')), 'the tool\'s own');
    assert.equal(buses['location.try-again'], read('server/views/strings.json').el['location.try-again'], 'in Greek');
});

test('the Trip page sends the Subway page\'s strings too, for its leg cards (decision 46), and the Buses page\'s, for its stop rows (decision 48)', () => {
    for (const lang of ['en', 'el']) {
        const trip = sent(pages[lang === 'en' ? '/trip' : '/el/trip']);
        for (const id of ['subway', 'buses', 'trip']) {
            // As written, with the prices they name filled in (withFares); not the tools' names
            const own = Object.fromEntries(Object.entries(read(`tools/${id}/strings.json`)[lang]).filter(([key]) => !key.startsWith('tool.')));
            for (const [key, text] of Object.entries(withFares(own, INFO.fares, lang))) assert.equal(trip[key], text, key);
        }
    }
    assert.ok(!Object.keys(sent(pages['/buses'])).some(key => key.startsWith('subway.')), 'only where sent');
});

// A page in Greek finds every string it names in Greek: none is left to
// stand in for in English
test('every strings file has the same keys in English and Greek', () => {
    assert.ok(STRING_FILES.length >= 8, STRING_FILES.join());
    for (const file of STRING_FILES) {
        const { en, el, ...other } = JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
        assert.deepEqual(Object.keys(other), [], `${file}: only en and el`);
        assert.deepEqual(Object.keys(el).sort(), Object.keys(en).sort(), file);
        for (const [key, text] of Object.entries(el)) assert.ok(typeof text === 'string' && text.trim(), `${file}: ${key} is empty in Greek`);
    }
});

// JSON keeps the last of two keys that are the same, so a key written twice
// silently loses its first text (a new string named as one already there).
// Counted in the file as written: once parsed, the first is already gone
test('no strings file has a key twice in a language', () => {
    const files = STRING_FILES;
    const twice = files.flatMap(file => {
        const text = readFileSync(join(ROOT, file), 'utf8');
        const languages = Object.keys(JSON.parse(text)).length;
        const counts = new Map();
        for (const [, key] of text.matchAll(/"([^"\\]+)"\s*:\s*"/g)) counts.set(key, (counts.get(key) ?? 0) + 1);
        return [...counts].filter(([, n]) => n > languages).map(([key]) => `${file}: ${key}`);
    });
    assert.deepEqual(twice, []);
});
