import { lastPosition, locationPermission, onLocation, onLocationProblem, showFollowing, startLocation } from '/js/core/location.js';
import { announce, localName, setHtml } from '/js/core/html.js';
import { watchLifts } from '/js/core/lifts.js';
import { legendOpen, liftsOpen, timetableOpen } from '/js/core/metro.js';
import { language, t } from '/js/core/i18n.js';
import { remember } from '/js/core/remember.js';
import { countBadges } from '/js/core/times.js';
import { athensClock, athensNow, closestStation, isTimetableExpired, planTrip, withSuburban, withTram } from './network.js';
import { stationSearch } from './search.js';
import { renderError, renderIntro, renderMessage, renderResult, renderWalkOnly, routeSummary, walkOnly, walkingUrl, watchLegStations } from './render.js';
import { drawStrips } from './strip.js';
import { SUBURBAN_HIDDEN, TRAM_HIDDEN, suburbanHidden, tramHidden } from './tram-switch.js';
import { localStore } from '/js/core/storage.js';

/** @typedef {import('./render.js').Rail} Rail */
/** @typedef {import('./network.js').Trains} Trains */

// Plans again while the page is open, for what the clock changes (the next
// trains, the last one); the chips count down in between, each second
// (decision 61)
const REFRESH_MS = 30_000;
const COUNT_MS = 1_000;

const result = /** @type {HTMLElement} */ (document.getElementById('subway-result'));

// rail.json is precached by the service worker, so this works offline
async function loadRail() {
    try {
        const res = await fetch('/data/rail.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    } catch {
        setHtml(result, renderError('subway.data-error'));
        return null;
    }
}

// trains.json, the suburban railway's timetable (decision 41). The page
// doesn't wait for it, as with no signal a request can hang rather than fail:
// until it comes, or without it, the planner is the metro's and the tram's
async function loadTrains() {
    try {
        const res = await fetch('/data/trains.json');
        return res.ok ? await res.json() : null;
    } catch {
        return null;
    }
}

// `trains`: trains.json on its way (loadTrains)
/** @param {Rail} metro @param {Promise<Trains | null>} trains */
function start(metro, trains) {
    const params = new URLSearchParams(location.search);

    // What the page plans on: the metro, with the tram and the suburban
    // railway unless the person hid them. An address naming a tram stop or a
    // suburban station shows it for this visit, and leaves what's kept as it
    // was. Each network is made once, so its trip search is too (network.js).
    /** @type {Trains | null} */
    let timetable = null;
    const networks = new Map();
    /** @param {boolean} tram @param {boolean} suburban @returns {Rail} */
    const network = (tram, suburban) => {
        const key = `${tram} ${suburban && Boolean(timetable)}`;
        if (!networks.has(key)) {
            const rail = tram ? withTram(metro) : metro;
            networks.set(key, suburban ? withSuburban(rail, timetable, athensNow().date) : rail);
        }
        return networks.get(key);
    };
    /** @param {'tram' | 'suburban'} mode */
    const named = mode => ['from', 'to'].some(key => network(true, true).stations[params.get(key) ?? '']?.[mode]);
    let showTram = !tramHidden() || named('tram');
    let showSuburban = !suburbanHidden();
    let rail = network(showTram, showSuburban);

    // `speak`: also tell screen readers, when the user changed the stations
    // (not on the 30-second refresh)
    // Slower options the user opened or closed themselves (routeKey → open),
    // kept through the refresh, forgotten when the stations change
    /** @type {Record<string, boolean>} */
    let opened = {};
    // Legs whose stations the user opened (legKey → true), the same way
    /** @type {Record<string, boolean>} */
    let stationsOpen = {};
    // Which one had the keyboard focus (an option, a leg's stops, the
    // step-free notice or the legend), to give it back after a refresh
    const focused = () => {
        const toggle = document.activeElement?.closest('#subway-result .leg-stops-toggle');
        if (toggle) return `.leg-stops-toggle[data-leg="${CSS.escape(toggle.getAttribute('data-leg') ?? '')}"]`;
        const details = document.activeElement?.closest('#subway-result details');
        if (!details) return null;
        if (details.hasAttribute('data-route')) return `details[data-route="${CSS.escape(details.getAttribute('data-route') ?? '')}"] > summary`;
        const kept = ['lift-notice', 'timetable-notice', 'diagram-legend'].find(cls => details.classList.contains(cls));
        return kept ? `details.${kept} > summary` : null;
    };
    /** @param {string | null} selector */
    const refocus = selector => { if (selector) /** @type {HTMLElement | null} */ (result.querySelector(selector))?.focus(); };

    const render = ({ speak = false } = {}) => {
        const origin = from.get();
        const destination = to.get();
        const known = lifts();
        // Until there are two stations: what the page does, and what the trains show
        if (!origin || !destination) {
            const focus = focused();
            setHtml(result, renderIntro(rail, legendOpen(), known, [origin, destination].flatMap(id => id ? [id] : []), liftsOpen()));
            refocus(focus);
            return;
        }
        // Two stations on the same platforms (a walk of 0) are one
        const walk = rail.walks?.[origin]?.[destination];
        if (origin === destination || walk === 0) {
            setHtml(result, renderMessage('subway.same-station'));
            if (speak) announce(t('subway.same-station'));
            return;
        }
        if (walk) {
            setHtml(result, renderWalkOnly(walk));
            if (speak) announce(walkOnly(walk));
            return;
        }
        const today = athensClock();
        // After the last train, tomorrow's first ones
        const { plans, now, tomorrow } = planTrip(rail, origin, destination, today);
        const focus = focused();
        setHtml(result, renderResult(rail, plans, now, { expired: isTimetableExpired(rail, today), tomorrow, open: opened, stations: stationsOpen, legend: legendOpen(), lifts: known, liftsOpen: liftsOpen(), timetableOpen: timetableOpen(), from: origin, to: destination }));
        // Its strips draw themselves once, for stations just picked (decision 82)
        if (speak) drawStrips(result);
        refocus(focus);
        if (speak) announce(routeSummary(rail, plans, now, tomorrow, known));
    };
    // Lifts out of service (STASY), drawn again when they come; also in the suggestions
    const lifts = watchLifts(() => render());

    // The selection lives in the URL (?from=syntagma&to=airport) so routes can be bookmarked and shared.
    // It's also kept for coming back to the page, but a boarding station that
    // follows the location isn't: by then it may be another one.
    const syncUrl = () => {
        const query = new URLSearchParams();
        const origin = from.get();
        const destination = to.get();
        if (origin) query.set('from', origin);
        if (destination) query.set('to', destination);
        const search = query.toString();
        history.replaceState(null, '', search ? `${location.pathname}?${search}` : location.pathname);
        if (followLocation) query.delete('from');
        remember('subway', query.toString());
    };

    // The walking figure beside the boarding station: walking directions to it
    const walk = /** @type {HTMLAnchorElement} */ (document.getElementById('walk-btn'));
    const syncWalk = () => {
        const origin = from.get();
        walk.hidden = !origin;
        if (!origin) return;
        walk.href = walkingUrl(rail, origin);
        /** @type {HTMLElement} */ (document.getElementById('walk-station')).textContent = localName(rail.stations[origin].name, language);
    };

    const changed = () => { opened = {}; stationsOpen = {}; syncUrl(); syncWalk(); render({ speak: true }); };

    // A click on a summary (also Enter or Space) comes before the toggle
    result.addEventListener('click', e => {
        const details = /** @type {Element} */ (e.target).closest?.('details[data-route]');
        if (details && /** @type {Element} */ (e.target).closest('summary')) opened[details.getAttribute('data-route') ?? ''] = !details.hasAttribute('open');
    });

    // A leg's stops: open or close its stations
    watchLegStations(result, () => stationsOpen);

    // Without a station in the address, the boarding station follows the
    // user's location until they pick one themselves. The "Nearest" button
    // shows it: pressed (blue, its icon filled) while it does.
    let followLocation = false;
    const locate = /** @type {HTMLElement} */ (document.getElementById('locate-btn'));
    /** @param {boolean} on */
    const follow = on => {
        followLocation = on;
        showFollowing(locate, on);
    };
    follow(!params.has('from'));

    const fromInput = /** @type {HTMLInputElement} */ (document.getElementById('stop-search-from'));
    const toInput = /** @type {HTMLInputElement} */ (document.getElementById('stop-search-to'));
    const from = stationSearch({
        input: fromInput,
        list: /** @type {HTMLElement} */ (document.getElementById('stop-suggestions-from')),
        rail,
        onChange: () => { follow(false); changed(); },
        announce,
        lifts,
    });
    fromInput.addEventListener('input', () => follow(false));
    const to = stationSearch({
        input: toInput,
        list: /** @type {HTMLElement} */ (document.getElementById('stop-suggestions-to')),
        rail,
        onChange: changed,
        announce,
        lifts,
    });

    // What was typed before this script had loaded stays, unless the address
    // names a station: it is replayed as typing, so the suggestions show
    const typed = [fromInput, toInput].map(input => input.value);
    from.set(params.get('from'), { notify: false });
    to.set(params.get('to'), { notify: false });
    [fromInput, toInput].forEach((input, i) => {
        if (!typed[i] || input.value) return;
        input.value = typed[i];
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    changed();

    /** @type {HTMLElement} */ (document.getElementById('subway-form')).addEventListener('submit', e => e.preventDefault());

    // Plan on what's shown now: a station picked that's gone goes with it,
    // and the nearest station is looked for again among those there are
    const replan = () => {
        rail = network(showTram, showSuburban);
        from.setRail(rail);
        to.setRail(rail);
        const last = followLocation && lastPosition();
        if (last) setNearest(last);
    };

    // Show the tram stops or not, and the suburban railway's stations: each
    // switch on when there's something to show (hidden otherwise), and kept
    // on the device. What's picked goes when it's hidden.
    /** @type {{ id: string, key: string, shown: () => boolean, show: (on: boolean) => void }[]} */
    const switches = [
        { id: 'tram', key: TRAM_HIDDEN, shown: () => showTram, show: on => { showTram = on; } },
        { id: 'suburban', key: SUBURBAN_HIDDEN, shown: () => showSuburban, show: on => { showSuburban = on; } },
    ];
    const syncSwitches = () => switches.forEach(({ id, shown }) => {
        /** @type {HTMLElement} */ (document.getElementById(`${id}-switch`)).hidden = id === 'tram' ? network(true, false) === metro : network(false, true) === metro;
        /** @type {HTMLInputElement} */ (document.getElementById(`show-${id}`)).checked = shown();
    });
    syncSwitches();
    for (const { id, key, show } of switches) {
        const input = /** @type {HTMLInputElement} */ (document.getElementById(`show-${id}`));
        input.addEventListener('change', () => {
            // Not kept (storage blocked): shown next time
            if (input.checked) localStore.remove(key);
            else localStore.set(key, '1');
            show(input.checked);
            replan();
            changed();
        });
    }

    // The suburban railway joins when trains.json comes: a station of its in
    // the address is picked then, unless something else was typed or picked
    // since, and shows the railway for this visit
    trains.then(loaded => {
        timetable = loaded;
        if (network(false, true) === metro) return;
        showSuburban ||= named('suburban');
        if (network(showTram, showSuburban) !== rail) replan();
        for (const { key, field, input } of [{ key: 'from', field: from, input: fromInput }, { key: 'to', field: to, input: toInput }]) {
            const id = params.get(key);
            if (!field.get() && !input.value && id && rail.stations[id]) {
                field.set(id, { notify: false });
                if (key === 'from') follow(false);
            }
        }
        syncSwitches();
        syncUrl();
        syncWalk();
        render();
    });

    /** @type {HTMLElement} */ (document.getElementById('swap-stations')).addEventListener('click', () => {
        follow(false);
        const origin = from.get();
        from.set(to.get(), { notify: false });
        to.set(origin, { notify: false });
        changed();
    });

    setInterval(render, REFRESH_MS);
    // A train gone from a card: planned again, so the next one takes its place
    setInterval(() => { if (!document.hidden && countBadges(result, t)) render(); }, COUNT_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

    // ── The nearest station ──
    // Set at once from a recent position (even offline, underground), then
    // from new ones while followLocation lasts. The "Nearest" button turns
    // that back on and asks for it (the browser asks the first time). Pressed
    // again while on, it looks again: picking a station is what turns it off.
    const status = /** @type {HTMLElement} */ (document.getElementById('locate-status'));
    let requested = false;

    /** @param {{ lat: number, lng: number }} position @param {{ always?: boolean }} [options] */
    const setNearest = ({ lat, lng }, { always = false } = {}) => {
        status.textContent = '';
        const id = closestStation(rail, lat, lng);
        if (id !== from.get()) from.set(id);
        else if (!always) return;
        // (from.set counts as choosing it, so it's kept until here)
        follow(true);
        syncUrl();
        announce(`${t('subway.location-prefix')} ${localName(rail.stations[id].name, language)} ${t('subway.location-suffix')}`);
    };

    onLocation(position => {
        if (requested) {
            requested = false;
            setNearest(position, { always: true });
        } else if (followLocation) {
            setNearest(position);
        }
    });

    const deniedText = () => `${t('location.denied')}. ${t('location.denied-hint')}`;

    // Only said when someone pressed the button and is waiting for it.
    // Blocked, the button goes off: it can't follow anything.
    onLocationProblem(problem => {
        if (problem === 'denied') follow(false);
        if (!requested) return;
        if (problem !== 'slow') requested = false;
        status.textContent = problem === 'denied' ? deniedText() : t(`location.${problem}`);
    });

    locate.addEventListener('click', async () => {
        follow(true);
        const last = lastPosition();
        if (last) {
            setNearest(last, { always: true });
        } else if (await locationPermission() === 'denied') {
            // The browser won't ask, and browsers report this differently when asked anyway
            follow(false);
            status.textContent = deniedText();
            return;
        } else {
            requested = true;
            status.textContent = t('subway.locating');
        }
        startLocation();
    });

    if (followLocation) {
        const last = lastPosition();
        if (last) setNearest(last);
        // Only if the browser won't ask: here it asks when the button is pressed
        locationPermission().then(permission => {
            if (permission === 'granted') startLocation();
            else if (permission === 'denied' && !last) follow(false);
        });
    }
}

const trains = loadTrains();
const rail = await loadRail();
if (rail) start(rail, trains);
