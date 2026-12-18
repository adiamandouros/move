import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PAGE_TRANSITION_SCRIPT, PAGE_TRANSITION_STYLE } from '../public/js/core/page-transition.js';
import { inlineScripts } from '../server/csp.js';
import { renderPages } from '../server/pages/index.js';

// Moving between pages (decision 82): the script in <head> the transition
// finds there, however late the page's own scripts come. What a person sees:
// test/browser/motion.spec.js.

// The browser's: an animation's keyframes, read and replaced
class KeyframeEffect {
    /** @param {string} pseudoElement @param {Record<string, unknown>[]} frames */
    constructor(pseudoElement, frames) {
        this.pseudoElement = pseudoElement;
        this.frames = frames;
    }

    getKeyframes() { return this.frames.map(frame => ({ ...frame })); }

    // Copied out of the script's own realm, so they compare as plain objects
    /** @param {Record<string, unknown>[]} frames */
    setKeyframes(frames) { this.frames = Array.from(frames, frame => ({ ...frame })); }
}

// A slide from one tab to the next as Chrome gives it: a move and a resize
const slide = ({ name = 'nav-current', from = [68.656, 62], to = [68.672, 62] } = {}) => new KeyframeEffect(`::view-transition-group(${name})`, [
    { offset: 0, easing: 'ease', composite: 'auto', computedOffset: 0, width: `${from[0]}px`, height: `${from[1]}px`, transform: 'matrix(1, 0, 0, 1, 137, 777)', backdropFilter: 'none' },
    { offset: 1, easing: 'ease', composite: 'replace', computedOffset: 1, width: `${to[0]}px`, height: `${to[1]}px`, transform: 'matrix(1, 0, 0, 1, 206, 777)', backdropFilter: 'none' },
]);

// The script run as a page runs it, then a transition between pages with these animations
async function transition(effects, { type = 'pagereveal', ready = Promise.resolve(), finished = Promise.resolve() } = {}) {
    /** @type {Record<string, (e: object) => void>} */
    const listeners = {};
    vm.runInNewContext(PAGE_TRANSITION_SCRIPT, {
        KeyframeEffect,
        document: { getAnimations: () => effects.map(effect => ({ effect })) },
        addEventListener: (/** @type {string} */ name, /** @type {(e: object) => void} */ listener) => { listeners[name] = listener; },
    });
    listeners[type]({ type, viewTransition: { ready, finished } });
    await new Promise(resolve => setImmediate(resolve));
}

test('the highlight only moves when both ends are the same size, to a pixel', async () => {
    const highlight = slide();
    await transition([highlight]);
    assert.deepEqual(highlight.frames, [
        { offset: 0, easing: 'ease', transform: 'matrix(1, 0, 0, 1, 137, 777)' },
        { offset: 1, easing: 'ease', transform: 'matrix(1, 0, 0, 1, 206, 777)' },
    ]);
});

test('a highlight that changes size keeps its resize, and the rest of the transition is left alone', async () => {
    const effects = [slide({ from: [68, 62], to: [120, 62] }), slide({ from: [200, 62], to: [200, 40] }), slide({ name: 'bottom-nav' }), null];
    const before = effects.map(effect => effect?.getKeyframes());
    await transition(effects);
    assert.deepEqual(effects.map(effect => effect?.getKeyframes()), before);
});

test('a transition cut short by the next page is nothing to report', async () => {
    const unhandled = [];
    const note = (/** @type {unknown} */ reason) => unhandled.push(reason);
    process.on('unhandledRejection', note);
    try {
        for (const type of ['pageswap', 'pagereveal']) {
            await transition([slide()], { type, ready: Promise.reject(new Error('skipped')), finished: Promise.reject(new Error('skipped')) });
        }
        await new Promise(resolve => setImmediate(resolve));
    } finally {
        process.off('unhandledRejection', note);
    }
    assert.deepEqual(unhandled, []);
});

test('every page has the script in <head>', () => {
    for (const [path, html] of Object.entries(renderPages().pages)) {
        assert.ok(inlineScripts(html).includes(PAGE_TRANSITION_SCRIPT), `${path} runs the script`);
        assert.ok(html.indexOf(PAGE_TRANSITION_SCRIPT) < html.indexOf('</head>'), `${path}: in <head>`);
    }
});

// Chrome decides whether the new page takes part as its <body> starts: a
// stylesheet still on its way then counts as none (4 December 2026). What a
// person sees with style.css late: test/browser/motion.spec.js.
const styles = (/** @type {string} */ html) => [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(([, text]) => text);

test('every page takes part in moving between pages in its own <head>, before anything that may come late', () => {
    const { pages, notFound, errorPage } = renderPages();
    for (const [path, html] of Object.entries({ ...pages, '404': notFound('/'), error: errorPage('/el/') })) {
        assert.deepEqual(styles(html), [PAGE_TRANSITION_STYLE], `${path}: its one inline style`);
        assert.ok(html.indexOf(PAGE_TRANSITION_STYLE) < html.indexOf('</head>'), `${path}: in <head>`);
    }
    assert.match(PAGE_TRANSITION_STYLE, /^@media \(prefers-reduced-motion: no-preference\) \{ @view-transition \{ navigation: auto; \} \}$/);
});

// Drawn as soon as it could be, a busy phone's new page had no tab bar yet
// (it comes after the page's content) or no active tab in it: the highlight
// had nowhere to slide to and faded out (one move in five with 14 pages at
// once, 18 December 2026). What a person sees: test/browser/motion.spec.js.
test('every page waits to be drawn until its tab bar, active tab and all, is in', () => {
    const { pages, notFound, errorPage } = renderPages();
    for (const [path, html] of Object.entries({ ...pages, '404': notFound('/'), error: errorPage('/el/') })) {
        const expect = [...html.matchAll(/<link rel="expect" href="#([^"]+)" blocking="render">/g)].map(([, id]) => id);
        assert.equal(expect.length, 1, `${path}: one`);
        assert.ok(html.indexOf('<link rel="expect"') < html.indexOf('</head>'), `${path}: in <head>`);
        const bar = html.indexOf('<nav id="bottom-nav"');
        assert.ok(bar !== -1, `${path} has a tab bar`);
        const barEnds = html.indexOf('</nav>', bar);
        assert.ok(html.indexOf(` id="${expect[0]}"`) > barEnds, `${path}: what it waits for comes after the bar`);
    }
});

test('no stylesheet says whether a page takes part, so none can come too late, and the admin pages take none', () => {
    const sheets = execFileSync('git', ['ls-files', '*.css'], { encoding: 'utf8' }).trim().split('\n');
    assert.ok(sheets.includes('public/css/style.css'));
    for (const sheet of sheets) assert.doesNotMatch(readFileSync(sheet, 'utf8'), /@view-transition\s*\{/, sheet);
    const admin = renderPages().renderAdmin({ title: 'Admin', content: '' });
    assert.doesNotMatch(admin, /@view-transition\s*\{/);
});
