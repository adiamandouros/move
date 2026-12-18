// What every browser test shares. Import { test, expect } from here, not from
// @playwright/test, and each test gets:
//   - a fixed clock: Wednesday 21 October 2026, 12:00 in Athens, running from
//     there (test.use({ now: '…' }) for another moment, now: null for the real one)
//   - a fake location service (test.use({ location: { … } }), below)
//   - a failure if the page throws or logs an error
// and the helpers axe(page), keyboardWalk(page) and onlyOn(...projects).
import { test as base, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { createRequire } from 'module';

export { expect };

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// WCAG 2.2 A and AA, and axe's best practices
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

export const SYNTAGMA = { lat: 37.9755, lng: 23.7348 };
export const OMONIA = { lat: 37.9842, lng: 23.7281 };

// The location service the pages see, in place of the browser's:
//   permission: what navigator.permissions says: 'granted', 'prompt' or 'denied'
//   answer:     what asking gives: 'position' (at `at`), 'deny' or 'never' (no signal)
//   accuracy:   how exact the phone says each position is, in metres (20 unless set)
//   speed:      how fast it says the phone moves, m/s (none unless set, as a
//               network fix gives; GPS gives one)
// window.__geo counts the calls to it on the current page, so tests can tell
// whether a page asked.
const LOCATION = { permission: 'granted', answer: 'position', at: SYNTAGMA };

function fakeLocation(settings) {
    const geo = { ...settings };
    window.__geo = 0;
    // Tests change it mid-way with page.evaluate(s => window.__setLocation(s), {...})
    window.__setLocation = changes => Object.assign(geo, changes);
    const answer = (ok, fail) => {
        window.__geo++;
        if (geo.answer === 'position') {
            const at = geo.at;
            setTimeout(() => {
                if (geo.permission === 'prompt') geo.permission = 'granted';
                ok({ coords: { latitude: at.lat, longitude: at.lng, accuracy: geo.accuracy ?? 20, speed: geo.speed ?? null }, timestamp: Date.now() });
            }, 50);
        } else if (geo.answer === 'deny') {
            setTimeout(() => { geo.permission = 'denied'; fail?.({ code: 1, message: 'User denied Geolocation' }); }, 50);
        }
        // 'never': no answer at all, like a phone without a signal
    };
    let ids = 0;
    const watching = new Map();
    // A new fix from the phone, at once, to every watch: page.evaluate(() => window.__sendPosition())
    window.__sendPosition = () => {
        for (const ok of watching.values()) ok({ coords: { latitude: geo.at.lat, longitude: geo.at.lng, accuracy: geo.accuracy ?? 20, speed: geo.speed ?? null }, timestamp: Date.now() });
    };
    const location = {
        getCurrentPosition: (ok, fail) => answer(ok, fail),
        watchPosition: (ok, fail) => { watching.set(++ids, ok); answer(ok, fail); return ids; },
        clearWatch: id => watching.delete(id),
    };
    Object.defineProperty(Navigator.prototype, 'geolocation', { get: () => location, configurable: true });
    const query = navigator.permissions?.query.bind(navigator.permissions);
    if (query) {
        navigator.permissions.query = descriptor => descriptor?.name === 'geolocation'
            ? Promise.resolve({ state: geo.permission, onchange: null, addEventListener() {}, removeEventListener() {} })
            : query(descriptor);
    }
}

// WebKit reports a fetch to the site that's cut off by leaving the page (like
// the background /data/buses.json when a test goes to the next page) as
// "Fetch API cannot load http://…/x due to access control checks.", in the
// console or as a page error, and a script it was still loading (the Trip
// page's planner worker's modules) as "Cannot load http://…/x due to access
// control checks.". The page catches it; there's no cross-origin request to
// fail for real.
export function cancelledFetchMessage(text, pageUrl) {
    const url = /^(?:Fetch API cannot load|Cannot load) (\S+) due to access control checks\.$/.exec(text)?.[1];
    return Boolean(url) && URL.canParse(url) && new URL(url).origin === new URL(pageUrl).origin;
}
// As a page error, Playwright hands it on split at its first colon, the
// character after it dropped ("…load http" and "/localhost…")
export const cancelledFetch = (error, pageUrl) => cancelledFetchMessage(`${error.name}:/${error.message}`, pageUrl);

// A module the page was still loading when it was left, WebKit reports as a
// page error with no address: "Importing a module script failed.". It's
// forgiven only when it comes as the page is left: while the main frame is
// asking for another page (until that page takes its place), or when it asks
// in the same moment, as Playwright hands on the two in either order. A module
// that fails on a page a test stays on, or on the next page, is still an error.
export const CUT_OFF_MODULE = 'Importing a module script failed.';
const SAME_MOMENT = 50;
// now(): whether the page is being left; askedAfter(at): whether the next page
// was asked for in the moment after `at`
export function whileLeaving(page, clock = Date.now) {
    let leaving = false;
    const asked = [];
    const mainFrame = frame => frame === page.mainFrame();
    page.on('request', r => {
        if (!r.isNavigationRequest() || !mainFrame(r.frame())) return;
        leaving = true;
        asked.push(clock());
    });
    page.on('requestfailed', r => { if (r.isNavigationRequest() && mainFrame(r.frame())) leaving = false; });
    page.on('framenavigated', frame => { if (mainFrame(frame)) leaving = false; });
    return {
        now: () => leaving,
        askedAfter: at => asked.some(t => t >= at && t - at <= SAME_MOMENT),
    };
}

export const test = base.extend({
    now: ['2026-10-21T12:00:00+03:00', { option: true }],
    location: [LOCATION, { option: true }],
    // The normal site, or one where something goes wrong: test.use({ scenario:
    // 'oasa-down' }) (the list is in server.js); setScenario() switches mid-test
    scenario: ['normal', { option: true }],
    // Console errors a test expects, like a 503 it set up: [/status of 503/]
    allowErrors: [[], { option: true }],

    page: async ({ page, now, location, scenario, allowErrors }, use, testInfo) => {
        await setScenario(page, scenario);
        if (now) await page.clock.install({ time: new Date(now) });
        await page.addInitScript(fakeLocation, { ...LOCATION, ...location });
        const errors = [];
        // A page that answers 404 (the not-found page) is logged as an error;
        // browsers name its address differently, so any 404 document counts
        let notFoundPage = false;
        page.on('response', r => { if (r.status() === 404 && r.request().resourceType() === 'document') notFoundPage = true; });
        const leaving = whileLeaving(page);
        const cutOff = [];
        page.on('pageerror', e => {
            if (cancelledFetch(e, page.url())) return;
            if (e.message === CUT_OFF_MODULE) {
                if (!leaving.now()) cutOff.push({ at: Date.now(), text: `${page.url()}: ${e.message}` });
                return;
            }
            errors.push(`${page.url()}: ${e.message}`);
        });
        page.on('console', m => {
            if (m.type() !== 'error' || (notFoundPage && /^Failed to load resource: .*404/.test(m.text()))) return;
            if (cancelledFetchMessage(m.text(), page.url())) return;
            if (allowErrors.some(pattern => pattern.test(m.text()))) return;
            errors.push(`${page.url()}: console: ${m.text()}`);
        });
        await use(page);
        errors.push(...cutOff.filter(({ at }) => !leaving.askedAfter(at)).map(({ text }) => text));
        if (testInfo.status === testInfo.expectedStatus) expect(errors, 'no script errors').toEqual([]);
    },
});

// For tests that behave the same in every browser (their logic is tested in
// Node too): run them on these projects only. In a describe() or a file:
//   test.beforeEach(onlyOn('phone'));
export const onlyOn = (...projects) => ({}, { project }) =>
    test.skip(!projects.includes(project.name), `the same everywhere: runs on ${projects.join(', ')} only`);

// Open a section of the accordion (or a part inside one) with a tap, and wait
// until it has opened, as a person would before tapping something in it.
// While it slides open it clips what's inside: to show a button there, the
// browser scrolls the clipped box, which unscrolls as the box grows, and the
// tap lands above the button.
export async function openSection(page, toggle) {
    const button = page.locator(toggle);
    await button.click();
    await expect(page.locator(String(await button.getAttribute('data-bs-target')))).toHaveClass(/\bshow\b/);
}

// Open or close a panel the pages remember (rememberClosed in
// /js/core/metro.js) with a tap on its summary, and wait until it's
// remembered. Its open attribute changes at once, but the browser fires
// `toggle`, which keeps it, a task later: a page left before then forgets it
// (Chromium in CI, 7 Nov 2026).
export async function toggleKept(details) {
    await details.evaluate(el => { el.toggled = new Promise(resolve => el.addEventListener('toggle', resolve, { once: true })); });
    await details.locator('summary').click();
    await details.evaluate(el => el.toggled);
}

// axe-core's violations on the page as it is now: ["rule-id (nodes): selector", …]
export async function axe(page) {
    // Through the devtools, not a <script> element, which the Content-Security-Policy blocks
    if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(AXE);
    return page.evaluate(async tags => {
        // Colours halfway through a fade aren't what anyone reads. Told by how
        // they play, not by their `finished`: in Chromium, a fade inside a
        // closed <details> ends but never settles it. A spinner never ends
        // (a stop below the fold waits for a scroll to be asked for): not waited for.
        // Nor one on something not shown (a badge's roll in a closed list,
        // decision 82), which waits there until it's opened.
        const fading = a => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity && a.effect?.target?.checkVisibility() !== false;
        while (document.getAnimations().some(fading)) await new Promise(r => setTimeout(r, 20));
        // A list sliding open or shut (::details-content, decision 82) isn't
        // among the page's animations in Chromium: waited for till every
        // list's height holds, or half-revealed rows would be measured
        const heights = () => [...document.querySelectorAll('details')].map(d => d.getBoundingClientRect().height).join();
        let was = heights();
        for (;;) {
            await new Promise(r => setTimeout(r, 50));
            const now = heights();
            if (now === was) break;
            was = now;
        }
        const { violations } = await window.axe.run(document, { runOnly: tags });
        return violations.map(v => `${v.id} (${v.nodes.length}): ${v.nodes[0].target.join(' ')}`);
    }, AXE_TAGS);
}

// Tab through the page from the top, as someone using a keyboard would.
// → { stops: ['a "Home"', …], problems: [...] }. A problem is a stop that's
// hidden, has no visible focus indicator, or is behind the fixed navigation;
// or focus that never moves or never comes back round (a trap). A ring it
// has without focus too (a chosen button's edge) isn't a focus indicator
export async function keyboardWalk(page, { max = 120 } = {}) {
    await page.evaluate(() => {
        document.activeElement?.blur(); window.scrollTo(0, 0); window.__walk = new WeakMap();
        window.__unfocused = new WeakMap();
        for (const el of document.querySelectorAll('a, button, input, select, textarea, summary, [tabindex]')) window.__unfocused.set(el, getComputedStyle(el).boxShadow);
    });
    const stops = [], problems = [];
    let previous = null;
    for (let i = 0; i < max; i++) {
        await page.keyboard.press('Tab');
        const stop = await page.evaluate(async () => {
            const el = document.activeElement;
            if (!el || el === document.body) return null;
            const seen = window.__walk.has(el);
            if (!seen) window.__walk.set(el, true);
            // Let it finish sliding or fading in (a skip link), as a person
            // would see it; not what isn't shown (a badge's roll in a closed
            // list, decision 82), which waits there until it's opened
            await Promise.all(document.getAnimations().filter(a => a.effect?.target?.checkVisibility() !== false).map(a => a.finished.catch(() => {})));
            const name = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.getAttribute('aria-label') || el.textContent || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 40)}"`;
            const r = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
            const ring = style.boxShadow !== 'none' && style.boxShadow !== window.__unfocused.get(el);
            // Covered by something else (the fixed bottom bar, a header) at its centre
            const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1);
            const top = document.elementFromPoint(x, y);
            return {
                seen,
                same: el === window.__walkLast,
                name,
                visible: r.width > 0 && r.height > 0 && style.visibility !== 'hidden',
                indicator: outline || ring,
                covered: Boolean(top) && top !== el && !el.contains(top) && !top.contains(el),
                _: (window.__walkLast = el, 0),
            };
        }).catch(() => null);
        if (!stop) { if (stops.length) break; continue; }
        if (stop.same) { problems.push(`focus stuck on ${stop.name}`); break; }
        // Back at an element already visited: round the page once
        if (stop.seen) break;
        stops.push(stop.name);
        if (!stop.visible) problems.push(`${stop.name}: focused but not visible`);
        else if (!stop.indicator) problems.push(`${stop.name}: no visible focus indicator`);
        else if (stop.covered) problems.push(`${stop.name}: hidden behind something else`);
        if (i === max - 1) problems.push(`focus never came back round after ${max} Tabs (a trap?)`);
        previous = stop;
    }
    if (!stops.length) problems.push('Tab reaches nothing');
    return { stops, problems, last: previous?.name };
}

// Which copy of the site this page's requests go to (server.js SCENARIOS),
// e.g. setScenario(page, 'normal') when OASA comes back
export async function setScenario(page, scenario) {
    await page.context().addCookies([{ name: 'scenario', value: scenario, url: test.info().project.use.baseURL }]);
}
