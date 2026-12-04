import { distanceMeters } from '/js/core/geo.js';
import { format, formatHtml, html, setHtml } from '/js/core/html.js';
import { localHref, t } from '/js/core/i18n.js';
import { dayMinutes, everyNow, hourRows, marksOf, timesAt, timetableRows } from '/js/core/line-times.js';
import { linePill, pillList } from '/js/core/lines.js';
import { lastPosition, locationPermission, onLocation, showFollowing, startLocation } from '/js/core/location.js';
import { remember, restoreLinks } from '/js/core/remember.js';
import { selectOnFirstTap } from '/js/core/select-on-tap.js';
import { latinName } from '/js/core/text.js';
import { keyedMinutes, markChanges, minutesBadge, minutesMark, soonTier, timeBadge } from '/js/core/times.js';
import { tripLink } from '/js/core/trip-link.js';
import { athensNow } from '/tools/subway/network.js';
import { formatDistance } from './render.js';
import { countDown, elapsedMinutes, isIdle, refreshEvery } from './timing.js';

// A bus line's page (/buses/040, decision 86; server/pages/bus-lines.js
// draws it, design G): the direction shown, a stop of it, its next buses and
// its buses by the hour on the day picked, and the whole line that day.
//
// The stop: the one nearest you when the location is known (Nearest, on
// until another is picked), else the one in the address (?stop=10341, put
// there when one is picked, replaced so Back leaves the page), else the
// direction's first. Picked from a list of the direction's stops in order
// (the server's, in the page), found by its name or a station near it.
// Picking the other direction keeps you at the stop across the street.
//
// Its next buses: OASA's live times for this line, asked for as Home's
// nearest stop is (decision 81's numbers, agreed for the line page on 3
// December 2026): when picked, then on the Buses page's tiers, only while
// the page is in sight and was touched in the past 10 minutes, &for=line.
// Without a live bus of the line, the timetable's next two (~).
//
// Its timetable: the day picked's buses at the stop (/js/core/line-times.js,
// as the server drew the first stop's), the hour now a third of the way
// down; on today's, the buses gone greyed and the next marked.

const TICK_MS = 1_000;
// Scrolled further than this from the hour now, the timetable offers to go back
const AWAY_PX = 30;
// The next buses shown
const NEXT_SHOWN = 2;
// With the location allowed but no position yet, how long the stop waits
// for it before its live times are asked for: one stop asked, the nearest,
// not the line's first and then the nearest
const POSITION_WAIT_MS = 5_000;

/**
 * A stop as the server gives it: where it is, the ways calling at it, and
 * the stations near it ({ href, name, lines: [[id, its name]] })
 * @typedef {import('/js/core/line-times.js').LineStop & { lat: number, lng: number, stations: { href: string, name: string, lines: [string, string][] }[] }} Stop
 * @typedef {import('/js/core/line-times.js').Direction & { to: { el: string, en: string }, stops: Stop[], words: string[], today: number[] }} Direction
 * @typedef {{ line: string, dir: number, kind: import('/js/core/days.js').DayKind, timed: boolean, directions: Direction[] }} LineData
 */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const data = /** @type {LineData} */ (JSON.parse($('line-data').textContent ?? ''));
const page = /** @type {HTMLElement} */ (document.querySelector('.line-page'));
const input = /** @type {HTMLInputElement} */ ($('line-stop'));
const nearButton = $('line-nearest');
const status = $('line-stop-status');
const next = $('line-next');
// The timetable's parts: a line OASA gives no times for has none
const frame = document.getElementById('line-tt');
const nowButton = document.getElementById('line-times-now');
const all = (/** @type {string} */ selector) => /** @type {HTMLElement[]} */ ([...page.querySelectorAll(selector)]);

const state = {
    dir: data.dir,
    // The day picked: today's kind of day at first
    kind: data.kind,
    // The stop picked, by its place in the direction's stops
    stop: 0,
    // Following the stop nearest you
    near: false,
    coords: /** @type {{ lat: number, lng: number } | null} */ (null),
    // Its live times: the answer, when it came, when last asked for
    result: /** @type {import('./timing.js').StopResult | undefined} */ (undefined),
    fetched: 0,
    asked: 0,
    asking: false,
    lastTouch: Date.now(),
    // Waiting for a first position before asking (POSITION_WAIT_MS)
    waiting: false,
    // The timetable's scroll with the hour now a third of the way down
    home: 0,
};

const direction = () => data.directions[state.dir];
const listbox = (dir = state.dir) => $(`line-stops-${dir}`);
const options = (dir = state.dir) => /** @type {HTMLElement[]} */ ([...listbox(dir).querySelectorAll('[role="option"]')]);
const nowMinutes = () => dayMinutes(athensNow().seconds);
const isToday = () => state.kind === data.kind;

// ── The stop ────────────────────────────────────────────────────────────────

// The stop of a direction nearest a place, of those a bus can be taken
// from (all but its last) on its own route: one only some buses call at
// (the night's, a short working's) only when picked
/** @param {Direction} dir @param {{ lat: number, lng: number }} at */
function nearestTo(dir, { lat, lng }) {
    let best = 0, bestMetres = Infinity;
    dir.stops.forEach((stop, k) => {
        if (stop.side || k === dir.stops.length - 1) return;
        const metres = distanceMeters(lat, lng, stop.lat, stop.lng);
        if (metres < bestMetres) [best, bestMetres] = [k, metres];
    });
    return best;
}

// The nearest stop's place in the list, when the location is known
const nearestStop = () => state.coords ? nearestTo(direction(), state.coords) : -1;

/**
 * Pick a stop of the direction shown: its name in the field, what's said of
 * it under the field, the stations near it, its next buses and its
 * timetable. byRider: put in the address, and Nearest off
 * @param {number} k @param {{ byRider?: boolean }} [options]
 */
function pick(k, { byRider = false } = {}) {
    const changed = k !== state.stop;
    state.stop = k;
    if (byRider) setNear(false);
    for (const option of options()) option.setAttribute('aria-selected', String(Number(option.dataset.k) === k));
    input.value = optionName(k);
    drawStatus();
    drawStations();
    if (byRider) address({ stop: direction().stops[k].code });
    if (changed) Object.assign(state, { result: undefined, fetched: 0, asked: 0 });
    drawTimes();
    drawNext();
    ask();
}

/** @param {number} k */
const optionName = k => options()[k]?.querySelector('.line-option-name')?.textContent ?? '';

// Under the field: the stop's tags (nearest you, only some buses) and how far it is
function drawStatus() {
    const k = state.stop;
    const stop = direction().stops[k];
    const only = options()[k]?.querySelector('.line-option-only .line-tag')?.textContent;
    const metres = state.coords && Math.round(distanceMeters(state.coords.lat, state.coords.lng, stop.lat, stop.lng));
    setHtml(status, html`${k === nearestStop() ? html`<span class="line-tag">${t('buses.nearest')}</span>` : ''}${only ? html`<span class="line-tag">${only}</span>` : ''}${metres !== null ? html`<span>${format(t('line.away'), { distance: formatDistance(metres) })}</span>` : ''}`);
    // The nearest marked in the list
    const nearest = nearestStop();
    for (const option of options()) {
        const on = Number(option.dataset.k) === nearest;
        const tag = option.querySelector('.line-option-near');
        if (on && !tag) option.querySelector('.line-option-name')?.insertAdjacentHTML('afterend', String(html`<span class="line-option-near"><span class="sr-only">, </span><span class="line-tag">${t('buses.nearest')}</span></span>`));
        if (!on) tag?.remove();
    }
}

// The stations near the stop, each a link to its page in the page's
// language, and a trip from the stop on the Trip page (decision 88)
function drawStations() {
    const stop = direction().stops[state.stop];
    setHtml($('line-stop-stations'), html`${stop.stations.map(station => html`
            <li><a class="station-chip" href="${localHref(station.href)}">${pillList(station.lines.map(([id, name]) => linePill(id, name, 's')))}<span class="sr-only">, </span>${station.name}</a></li>`)}`);
    $('line-trip')?.setAttribute('href', localHref(tripLink({ from: { lat: stop.lat, lng: stop.lng, name: optionName(state.stop) } })));
}

// The address: the direction and the stop picked, replaced, so Back leaves the page
/** @param {{ dir?: number, stop?: string | null }} change */
function address(change) {
    const params = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(change)) {
        if (value === null || value === undefined || value === 0) params.delete(key);
        else params.set(key, String(value));
    }
    const query = params.toString();
    history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}`);
    // Kept for the Buses tab, which then comes back here (remember.js)
    remember('buses', `/${location.pathname.split('/').pop()}${location.search}`);
    restoreLinks();
}

// Nearest on or off: following the stop nearest you, its icon filled
/** @param {boolean} on */
function setNear(on) {
    state.near = on;
    showFollowing(nearButton, on);
}

// ── The list of stops ───────────────────────────────────────────────────────

// Letters as typed or as written: no accents, capitals
/** @param {string} text */
const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const isOpen = () => input.getAttribute('aria-expanded') === 'true';

// The list open, every stop in it, the one picked in view
function open() {
    filter('');
    listbox().removeAttribute('hidden');
    input.setAttribute('aria-expanded', 'true');
    options()[state.stop]?.scrollIntoView({ block: 'nearest' });
}

// Closed (hidden until found, so find in page can open it), the field's words the stop's again
function close() {
    if (!isOpen() && listbox().getAttribute('hidden') === 'until-found') return;
    for (const dir of data.directions.keys()) listbox(dir).setAttribute('hidden', 'until-found');
    input.setAttribute('aria-expanded', 'false');
    input.value = optionName(state.stop);
    filter('');
    drawStatus();
}

// Only the stops whose name, or a station near them, has what's typed, in
// Greek or Latin letters either way; with none, the list closes and says so
/** @param {string} typed */
function filter(typed) {
    const words = [fold(typed), latinName(fold(typed))];
    let shown = 0;
    for (const option of options()) {
        const names = [...option.querySelectorAll('.line-option-name, .line-option-stations')].map(el => el.textContent).join(' ');
        option.dataset.find ??= `${fold(names)} ${latinName(fold(names))}`;
        const on = !words[0] || words.some(w => /** @type {string} */ (option.dataset.find).includes(w));
        option.hidden = !on;
        if (on) shown++;
    }
    listbox().classList.toggle('line-stops-found', Boolean(words[0]));
    const none = Boolean(words[0]) && !shown;
    if (none) listbox().setAttribute('hidden', 'until-found');
    else if (isOpen()) listbox().removeAttribute('hidden');
    if (none) setHtml(status, html`${format(t('line.no-stop-match'), { q: typed.trim(), to: localTo() })}`);
    else if (typed) setHtml(status, '');
}

const localTo = () => document.querySelector(`.line-direction[data-direction="${state.dir}"] .line-direction-to`)?.textContent ?? '';
const visible = () => options().filter(option => !option.hidden);

/** @param {HTMLElement} option */
function choose(option) {
    pick(Number(option.dataset.k), { byRider: true });
    close();
    input.focus();
}

function listen() {
    selectOnFirstTap(input, () => !isOpen());
    input.addEventListener('click', () => { if (!isOpen()) open(); });
    input.addEventListener('input', () => {
        input.setAttribute('aria-expanded', 'true');
        filter(input.value);
    });
    input.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!isOpen()) open();
            (visible()[0])?.focus();
        } else if (e.key === 'Enter' && isOpen()) {
            e.preventDefault();
            const first = visible()[0];
            if (first) choose(first);
        } else if (e.key === 'Escape' && isOpen()) {
            e.preventDefault();
            close();
        }
    });
    for (const dir of data.directions.keys()) {
        listbox(dir).addEventListener('keydown', e => {
            const focused = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[role="option"]'));
            if (!focused) return;
            const shown = visible();
            const at = shown.indexOf(focused);
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                shown[at + 1]?.focus();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                (shown[at - 1] ?? input).focus();
            } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                choose(focused);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                close();
                input.focus();
            } else if (e.key === 'Tab') {
                close();
            }
        });
        listbox(dir).addEventListener('click', e => {
            const option = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[role="option"]'));
            if (option) choose(option);
        });
    }
    document.addEventListener('click', e => {
        const target = /** @type {Node} */ (e.target);
        if (isOpen() && target !== input && !listbox().contains(target)) close();
    });
}

// ── The next buses ──────────────────────────────────────────────────────────

// This line's buses at the stop, this way: its ways' routes, or a route of
// the line OASA hasn't told us of that isn't the other way's. OASA's
// (`arrivals`), or those not on their way yet by the timetable (`scheduled`,
// decision 87), counted down to now
/** @param {'arrivals' | 'scheduled'} which */
function buses(which) {
    const shown = countDown(state.result, elapsedMinutes(state.fetched || undefined, Date.now()));
    const mine = new Set(direction().ways.map(way => way.route));
    const theirs = new Set(data.directions.filter((_, i) => i !== state.dir).flatMap(d => d.ways.map(way => way.route)));
    return (shown?.[which] ?? []).filter(a => mine.has(a.route ?? '') || (a.line === data.line && !theirs.has(a.route ?? '')));
}

// "Next here": the next two live; with none, once OASA has answered, those
// not on their way yet by the timetable (~): one that should be on its way
// and OASA doesn't show isn't coming (decision 87). Before an answer, or
// with none to be had, the timetable's next two (~).
// fresh: drawn for a new answer, its changed times marked so (a ring), else
// counted down (a roll)
function drawNext(fresh = false) {
    const live = buses('arrivals');
    const now = nowMinutes();
    const answered = state.result !== undefined && !state.result.unavailable;
    const later = answered ? buses('scheduled').map(a => a.minutes)
        : timesAt(direction(), data.kind, direction().stops[state.stop]).filter(time => time.at >= now).map(time => time.at - now);
    const badges = live.length
        ? live.slice(0, NEXT_SHOWN).map(a => minutesBadge(a.minutes, t))
        : later.slice(0, NEXT_SHOWN).map(minutes => timeBadge(soonTier(minutes), minutesMark(minutes, t, { about: true })));
    const holder = /** @type {HTMLElement} */ (next.querySelector('.line-next-badges'));
    const before = keyedMinutes(next);
    setHtml(holder, html`${badges.map((badge, i) => html`<span data-key="${i}">${badge}</span>`)}`);
    markChanges(next, before, fresh);
    next.hidden = !badges.length;
}

// Asked when its answer is due (the Buses page's tiers), only while the
// page is in sight and was touched in the past 10 minutes
async function ask() {
    const stop = direction().stops[state.stop];
    const now = Date.now();
    if (state.waiting || state.asking || document.hidden || isIdle(state.lastTouch, now)) return;
    const shown = countDown(state.result, elapsedMinutes(state.fetched || undefined, now));
    if (state.asked && now - state.asked < refreshEvery(shown)) return;
    state.asking = true;
    state.asked = now;
    const asked = stop.code;
    try {
        const response = await fetch(`/api/arrivals?stops=${asked}&for=line`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const { stops } = await response.json();
        if (direction().stops[state.stop].code === asked) Object.assign(state, { result: stops[asked], fetched: Date.now() });
    } catch {
        if (direction().stops[state.stop].code === asked && !state.result) state.result = { unavailable: true };
    } finally {
        state.asking = false;
    }
    if (direction().stops[state.stop].code === asked) drawNext(true);
}

// ── The timetable ───────────────────────────────────────────────────────────

// The day picked's buses at the stop, by the hour, the hour now (on another
// day, the same time) a third of the way down; its marks' words under it;
// "Departures" where every time is a bus leaving, else "Times here"
function drawTimes() {
    if (!frame) return;
    const dir = direction();
    const times = timesAt(dir, state.kind, dir.stops[state.stop]);
    const marks = marksOf(times);
    const said = new Map([...marks.keys()].map(way => [way, dir.words[way]]));
    setHtml(/** @type {HTMLElement} */ (frame.querySelector('.tt-rows')), timetableRows(hourRows(times, marks, isToday() ? nowMinutes() : null), said, t));
    /** @type {HTMLElement} */ (frame.querySelector('.tt-empty')).hidden = times.length > 0;
    setHtml($('line-tt-notes'), html`${[...marks].map(([way, mark]) => html`<li><span aria-hidden="true">${mark} </span>${dir.words[way]}</li>`)}`);
    const worked = times.some(time => time.est);
    $('line-times-heading').textContent = t(worked ? 'line.times-here' : 'line.departures');
    $('line-tt-about').hidden = !worked;
    goHome();
}

// Where the window scrolls to put an hour's row at its top (or the last row)
/** @param {number} hour */
function topOf(hour) {
    if (!frame) return 0;
    const rows = /** @type {HTMLElement[]} */ ([...frame.querySelectorAll('.tt-row')]);
    const row = rows.find(r => Number(r.dataset.hour) >= hour) ?? rows.at(-1);
    return row ? row.offsetTop - /** @type {HTMLElement} */ (frame.querySelector('.tt-rows')).offsetTop : 0;
}

// Where the window has the hour now (on any day, the same time) a third of
// the way down: two rows above it at the top
function homeTop() {
    if (!frame) return 0;
    const rows = /** @type {HTMLElement[]} */ ([...frame.querySelectorAll('.tt-row')]);
    const now = Math.floor(nowMinutes() / 60);
    const at = rows.findIndex(row => Number(row.dataset.hour) >= now);
    return topOf(Number((at < 0 ? rows.at(-1) : rows[Math.max(0, at - 2)])?.dataset.hour ?? 0));
}

function goHome() {
    if (!frame) return;
    frame.scrollTop = state.home = homeTop();
    awayFromHome();
}

// Scrolled away from the hour now: a button to go back to it
function awayFromHome() {
    if (frame && nowButton) nowButton.hidden = Math.abs(frame.scrollTop - state.home) <= AWAY_PX;
}

// Today's buses gone greyed and the next marked, as the minutes pass
function markGone() {
    if (!frame || !isToday() || frame.contains(document.activeElement) && document.activeElement !== frame) return;
    const top = frame.scrollTop;
    drawTimes();
    frame.scrollTop = top;
    awayFromHome();
}

// ── The day and the direction ───────────────────────────────────────────────

// Show the day picked: its button, its timetable and the whole line that day
/** @param {import('/js/core/days.js').DayKind} kind */
function showDay(kind) {
    state.kind = kind;
    for (const button of all('.line-day')) button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
    for (const title of all('.line-whole-heading [data-kind]')) title.hidden = title.dataset.kind !== kind;
    showFacts();
    drawTimes();
    if (nowButton) nowButton.textContent = t(isToday() ? 'line.now-button' : 'line.this-hour');
}

// The whole line for the direction and day shown; the others hidden until found
function showFacts() {
    for (const facts of all('.line-facts')) facts.setAttribute('hidden', Number(facts.dataset.shows) === state.dir ? '' : 'until-found');
    for (const facts of all('.line-facts')) if (Number(facts.dataset.shows) === state.dir) facts.removeAttribute('hidden');
    for (const day of all('.line-facts-list[data-kind]')) {
        if (day.dataset.kind === state.kind) day.removeAttribute('hidden');
        else day.setAttribute('hidden', 'until-found');
    }
    markNow();
}

// Show a direction: its star, summary, stops and facts. The stop: the
// nearest you, or the one across the street from the stop picked
/** @param {number} dir */
function show(dir) {
    const was = direction().stops[state.stop];
    const changed = dir !== state.dir;
    state.dir = dir;
    for (const button of all('button[data-direction]')) button.setAttribute('aria-pressed', String(Number(button.dataset.direction) === dir));
    for (const el of all('.line-star[data-shows], .line-summary[data-shows]')) el.hidden = Number(el.dataset.shows) !== dir;
    close();
    input.setAttribute('aria-controls', `line-stops-${dir}`);
    showFacts();
    if (changed) {
        state.stop = -1;
        pick(state.near && state.coords ? nearestTo(direction(), state.coords) : nearestTo(direction(), was));
    }
}

// The other direction, by its button: the address says which (?dir=1), and
// the stop picked by the rider, across the street
/** @param {number} dir */
function switchTo(dir) {
    show(dir);
    const params = new URLSearchParams(location.search);
    address({ dir, stop: params.has('stop') ? direction().stops[state.stop].code : null });
}

// The summary's "now every …" and the part of the day now, for the direction shown
function markNow() {
    const now = nowMinutes();
    const every = everyNow(direction().today, now);
    for (const el of all(`.line-summary[data-shows="${state.dir}"] .line-now`)) {
        el.hidden = every === null;
        setHtml(el, every === null ? '' : formatHtml(t('line.now-every'), { minutes: html`<strong>${minutesMark(every, t)}</strong>` }));
    }
    for (const part of all('.line-part')) {
        const on = isToday() && Number(part.dataset.from) <= now && now < Number(part.dataset.to);
        if (on === part.classList.contains('line-part-now')) continue;
        part.classList.toggle('line-part-now', on);
        part.querySelector('.line-part-said')?.remove();
        if (on) part.insertAdjacentHTML('beforeend', String(html`<span class="sr-only line-part-said">, ${t('line.now')}</span>`));
    }
}

// ── Where you are ───────────────────────────────────────────────────────────

// A new position: how far the stop is, the nearest marked, and with
// Nearest on, the nearest picked
/** @param {{ lat: number, lng: number }} position */
function located({ lat, lng }) {
    state.coords = { lat, lng };
    const waited = state.waiting;
    state.waiting = false;
    if (state.near) {
        const nearest = nearestStop();
        if (nearest !== state.stop) return pick(nearest);
    }
    drawStatus();
    if (waited) ask();
}

// ── Starting ────────────────────────────────────────────────────────────────

async function start() {
    const last = lastPosition();
    if (last) state.coords = { lat: last.lat, lng: last.lng };
    const asked = new URLSearchParams(location.search).get('stop');
    const inAddress = asked ? direction().stops.findIndex(stop => stop.code === asked) : -1;
    listen();
    show(state.dir);
    // Nearest on with a position known, or once the browser says it may be
    // followed: then the first stop waits for it before it's asked for
    const permission = locationPermission();
    if (inAddress >= 0) pick(inAddress);
    else {
        setNear(state.coords !== null);
        state.waiting = state.coords === null && await Promise.race([permission, new Promise(done => setTimeout(done, 300, null))]) === 'granted';
        pick(state.coords ? nearestStop() : 0);
        if (state.waiting) setTimeout(() => { if (state.waiting) { state.waiting = false; ask(); } }, POSITION_WAIT_MS);
    }
    remember('buses', `/${location.pathname.split('/').pop()}${location.search}`);
    restoreLinks();

    // The location only if the browser won't need to ask (Nearest asks)
    onLocation(located);
    permission.then(permission => {
        if (permission !== 'granted') return;
        if (inAddress < 0) setNear(true);
        startLocation();
    });
    nearButton.addEventListener('click', () => {
        if (state.near) return setNear(false);
        setNear(true);
        address({ stop: null });
        if (state.coords) pick(nearestStop());
        startLocation();
    });

    for (const button of all('.line-day')) button.addEventListener('click', () => showDay(/** @type {import('/js/core/days.js').DayKind} */ (button.dataset.kind)));
    nowButton?.addEventListener('click', goHome);
    frame?.addEventListener('scroll', awayFromHome, { passive: true });
    $('line-bar').addEventListener('click', e => {
        const button = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('button[data-direction]'));
        if (button && button.getAttribute('aria-pressed') !== 'true') switchTo(Number(button.dataset.direction));
    });
    // Found in page: a stop of either direction opens its list there; the
    // other direction's or another day's facts show that direction or day
    document.addEventListener('beforematch', event => {
        const found = /** @type {HTMLElement} */ (event.target);
        const shows = found.closest?.('[data-shows]');
        const kind = found.closest?.('[data-kind]');
        setTimeout(() => {
            if (shows instanceof HTMLElement && Number(shows.dataset.shows) !== state.dir) switchTo(Number(shows.dataset.shows));
            if (found.closest?.('[role="listbox"]')) {
                listbox().removeAttribute('hidden');
                input.setAttribute('aria-expanded', 'true');
            }
            if (kind instanceof HTMLElement && kind.matches('.line-facts-list') && kind.dataset.kind !== state.kind) showDay(/** @type {import('/js/core/days.js').DayKind} */ (kind.dataset.kind));
        });
    });

    const touch = () => {
        const wasIdle = isIdle(state.lastTouch, Date.now());
        state.lastTouch = Date.now();
        if (wasIdle) ask();
    };
    document.addEventListener('pointerdown', touch, { passive: true });
    document.addEventListener('keydown', touch);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        touch();
        drawNext();
        markGone();
        ask();
    });
    // Each second the stop is asked for when due; each minute the next
    // buses count down, and the day's gone buses and the part of the day move on
    let minute = nowMinutes();
    let counted = 0;
    setInterval(() => {
        const elapsed = elapsedMinutes(state.fetched || undefined, Date.now());
        if (nowMinutes() !== minute) {
            minute = nowMinutes();
            markGone();
            markNow();
            drawNext();
        } else if (elapsed !== counted) drawNext();
        counted = elapsed;
        ask();
    }, TICK_MS);
}

start();
