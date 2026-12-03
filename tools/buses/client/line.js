import { locationPermission, lastPosition, onLocation, startLocation } from '/js/core/location.js';
import { formatHtml, html, setHtml } from '/js/core/html.js';
import { t } from '/js/core/i18n.js';
import { remember, restoreLinks } from '/js/core/remember.js';
import { minutesMark } from '/js/core/times.js';
import { athensNow } from '/tools/subway/network.js';
import { nearestNote } from './render.js';
import { dayMinutes, everyNow } from './schedule.js';
import { decodeStops } from './stops.js';
import { $, accordion, interact, patchAll, patchDistances, pinBars, poll, renderStops, state, tick, withMeters } from './page.js';

// A bus line's page (/buses/040, decision 86; server/pages/bus-lines.js
// draws it): the direction shown gets its stops live, as the Buses page's
// stops are (page.js: a stop is asked for when it's opened), the stop
// nearest you marked; the summary on top says how often buses leave now,
// and the whole line's part of the day now is marked. The other direction
// is a tap away, its address ?dir=1, replaced so Back leaves the page. Both
// directions' stops and facts are in the page as words, the other's hidden
// until found: found in page, it's shown.

// How often the page checks which stops are due, and counts the minutes down
const TICK_MS = 1_000;

/**
 * What the server gives the page (lineView's `data`): the line, the
 * direction drawn, and each direction's stops as bus-stops.json's rows
 * (`fields` names their columns) and when today's buses leave its end, in
 * minutes after the day's midnight
 * @typedef {{ line: string, dir: number, fields: string[], directions: { stops: import('../../../types/data.js').BusStops['stops'], today: number[] }[] }} LineData
 */
const data = /** @type {LineData} */ (JSON.parse(/** @type {string} */ ($('line-data').textContent)));
const stops = data.directions.map(({ stops: rows }) => decodeStops({ schema: 0, fields: data.fields, stops: rows }));
const page = /** @type {HTMLElement} */ (document.querySelector('.line-page'));
const parts = (/** @type {string} */ selector) => /** @type {NodeListOf<HTMLElement>} */ (page.querySelectorAll(selector));

// The summary's "now every …" and the part of the day now, for the direction shown
function markNow() {
    const now = dayMinutes(athensNow().seconds);
    const { direction } = /** @type {{ direction: number }} */ (state.view);
    const every = everyNow(data.directions[direction].today, now);
    for (const el of parts(`.line-summary[data-shows="${direction}"] .line-now`)) {
        el.hidden = every === null;
        setHtml(el, every === null ? '' : formatHtml(t('line.now-every'), { minutes: html`<strong>${minutesMark(every, t)}</strong>` }));
    }
    for (const part of parts('.line-part')) {
        const on = Number(part.dataset.from) <= now && now < Number(part.dataset.to);
        if (on === part.classList.contains('line-part-now')) continue;
        part.classList.toggle('line-part-now', on);
        part.querySelector('.line-part-said')?.remove();
        if (on) part.insertAdjacentHTML('beforeend', String(html`<span class="sr-only line-part-said">, ${t('line.now')}</span>`));
    }
}

// Show one direction: its star, summary, facts and live stops; the other's
// stops and facts hidden until found (its stops as words, as the live ones show these)
/** @param {number} direction */
function show(direction) {
    state.view = { kind: 'line', line: data.line, direction };
    for (const button of parts('button[data-direction]')) button.setAttribute('aria-pressed', String(Number(button.dataset.direction) === direction));
    for (const el of parts('[data-shows]')) {
        const mine = Number(el.dataset.shows) === direction;
        if (el.matches('.line-stops')) el.setAttribute('hidden', mine ? '' : 'until-found');
        else if (el.matches('.line-facts') && !mine) el.setAttribute('hidden', 'until-found');
        else el.hidden = !mine;
    }
    renderStops(stops[direction].map(withMeters));
    markNearest();
    markNow();
    // Kept for the Buses tab, which then comes back here (remember.js)
    remember('buses', `/${location.pathname.split('/').pop()}${location.search}`);
    restoreLinks();
}

// The other direction, by its button: the address says which (?dir=1),
// replaced, so Back leaves the page
/** @param {number} direction */
function switchTo(direction) {
    const params = new URLSearchParams(location.search);
    if (direction) params.set('dir', String(direction));
    else params.delete('dir');
    const query = params.toString();
    history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}`);
    show(direction);
}

// Mark the stop nearest to you, once the location is known, and scroll to
// it unless a stop has been opened meanwhile
function markNearest() {
    if (!state.coords || !state.stops.length || accordion.querySelector('.stop-nearest')) return;
    const nearest = state.stops.reduce((a, b) => ((b.meters ?? Infinity) < (a.meters ?? Infinity) ? b : a));
    const item = accordion.querySelector(`[data-stop="${nearest.code}"]`);
    if (!item) return;
    item.classList.add('stop-nearest');
    setHtml(/** @type {Element} */ (item.querySelector('.stop-nearest-note')), nearestNote());
    if (accordion.querySelector('.stop-toggle[aria-expanded="true"]')) return;
    scrollToStop(item);
}

// A stop's row in view, and not half under the line's bar
/** @param {Element} item */
function scrollToStop(item) {
    item.scrollIntoView({ block: 'center' });
    const bar = $('line-bar');
    const pinned = bar.getBoundingClientRect().bottom;
    const cut = [...accordion.children].find(row => { const r = row.getBoundingClientRect(); return r.top < pinned && r.bottom > pinned; });
    if (cut && !bar.classList.contains('line-bar-unpinned')) $('app-content').scrollTop -= pinned - cut.getBoundingClientRect().top;
}

// A new position: how far the stops are now, and the nearest marked
/** @param {{ lat: number, lng: number }} position */
function located({ lat, lng }) {
    state.coords = { lat, lng };
    patchDistances();
    markNearest();
}

function start() {
    const last = lastPosition();
    if (last) state.coords = { lat: last.lat, lng: last.lng };
    pinBars();
    show(data.dir);
    // The location only if the browser won't need to ask: the line needs none
    onLocation(located);
    locationPermission().then(permission => { if (permission === 'granted') startLocation(); });
    poll();
    setInterval(tick, TICK_MS);
    // The part of the day moves on while the page is open
    setInterval(markNow, 60_000);

    document.addEventListener('pointerdown', interact, { passive: true });
    document.addEventListener('keydown', interact);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        interact();
        tick();
        markNow();
    });
    // An opened stop is asked for at once if its answer is older than 30 s
    accordion.addEventListener('shown.bs.collapse', () => {
        patchAll();
        poll();
    });
    $('line-bar').addEventListener('click', e => {
        const button = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('button[data-direction]'));
        if (button && button.getAttribute('aria-pressed') !== 'true') switchTo(Number(button.dataset.direction));
    });
    // The other direction found in page: shown as the direction now, once
    // the browser has shown what it found; a stop found, its live row
    document.addEventListener('beforematch', event => {
        const found = /** @type {HTMLElement} */ (event.target).closest?.('[data-shows]');
        if (!(found instanceof HTMLElement)) return;
        const stop = /** @type {HTMLElement} */ (event.target).closest?.('.line-stop')?.querySelector('.line-stop-code')?.textContent;
        setTimeout(() => {
            switchTo(Number(found.dataset.shows));
            const row = stop && accordion.querySelector(`[data-stop="${stop}"]`);
            if (row) scrollToStop(row);
        });
    });
}

start();
