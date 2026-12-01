import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderPages } from '../server/pages/index.js';
import { loadTools } from '../server/pages/registry.js';

// The Info page's sections as search finds them (SEO · 4): each has an
// address (/info#airport), is in the page's HTML though closed
// (hidden="until-found", so find in page and a search result's text link open
// it), and opens with a line answering its question in the words people
// search with. What a person does with them: test/browser/info.spec.js.

const { pages } = renderPages(loadTools());
const SECTIONS = ['map', 'hours', 'tickets', 'airport', 'night', 'access', 'contacts'];

// Each <section> of the page: its id and the start of its body
/** @param {string} html */
const sections = html => [...html.matchAll(/<section class="accordion-item"(?: id="([^"]+)")?>[^]*?<div class="accordion-collapse collapse" id="sec-([^"]+)"([^>]*)>\s*<div class="accordion-body info-body">\s*([^]*?)<\/section>/g)]
    .map(([, id, panel, attributes, body]) => ({ id, panel, attributes, body }));

for (const path of ['/info', '/el/info']) {
    test(`${path}: every section has its address, starts closed but findable, and opens with a sentence`, () => {
        const found = sections(pages[path]);
        assert.deepEqual(found.map(s => s.panel), ['announcements', ...SECTIONS]);
        // The announcements' list holds that address itself (Home links to /info#announcements)
        assert.equal(found[0].id, undefined);
        assert.match(pages[path], /<div id="announcements">/);
        for (const { id, panel, attributes, body } of found.slice(1)) {
            assert.equal(id, panel, panel);
            assert.equal(attributes, ' hidden="until-found"', panel);
            // The first thing in it: a paragraph of words, a sentence or two long
            const first = body.match(/^<p>([^]*?)<\/p>/)?.[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() ?? '';
            assert.ok(first.length >= 60 && /[.:;·]$/.test(first), `${panel}: "${first}"`);
        }
        // The parts inside Maps: each its own address, findable too
        for (const part of ['metro', 'station-list', 'tram', 'tram-stop-list', 'suburban', 'suburban-station-list']) {
            assert.match(pages[path], new RegExp(`<div id="${part}" class="collapse" hidden="until-found">`), part);
        }
        // Every id on the page once
        const ids = [...pages[path].matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
        assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
    });
}
