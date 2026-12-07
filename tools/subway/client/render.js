import { language, localHref, t } from '/js/core/i18n.js';
import { closableNotice, format, formatDate, formatHtml, heardAfter, html, icon, localName, notice, walkingUrl as walkingTo } from '/js/core/html.js';
import { liftNotice, liftSummary, metroStations, ridePlatforms, stationPlatforms, stepFreeGaps } from '/js/core/lifts.js';
import { linePill, pillList, stationSign } from '/js/core/lines.js';
import { epochAt, minutesBadge, minutesLeft, minutesMark, minutesWords, timeBadge } from '/js/core/times.js';
import { centralPlatformBadge, clockTime, diagramLegend, diagramSymbols, exitDiagram, lineEnd, stationPath, stopNote } from '/js/core/metro.js';
import { legPositions, suburbanId, tripTime } from './network.js';
import { stripParts, wayStrip } from './strip.js';

// What the subway page draws, with html`` (every value escaped)

/**
 * What the page plans on (network.js): the metro, with the tram and the
 * suburban railway when shown, and the notes on the railway's walks
 * @typedef {import('./network.js').Rail & { walkNotes?: Record<string, Record<string, Names>> }} Rail
 */
/** @typedef {import('./network.js').Leg} Leg */
/** @typedef {import('./network.js').Departure} Departure */
/** @typedef {import('./network.js').Route} Route */
/** @typedef {import('./network.js').PlannedRoute} PlannedRoute */
/** @typedef {PlannedRoute['legs'][number]} PlannedLeg a leg with its trains */
/** @typedef {import('./network.js').AthensTime} AthensTime */
/** @typedef {import('./network.js').Names} Names */
/** @typedef {import('/js/core/lifts.js').Lifts} Lifts */
/** @typedef {import('/js/core/html.js').Html} Html */
/** @typedef {{ arrives: number, minutes: number }} TripTime when a trip gets there and how long it takes (tripTime in network.js) */
/**
 * What a leg's times count from: seconds since the midnight its trains count
 * from, and `epoch` the same moment since 1970, for them to count down by
 * themselves (decision 61)
 * @typedef {{ seconds: number, epoch?: number | null }} Now
 */

/** @param {Rail} rail @param {string} id */
const stationName = (rail, id) => localName(rail.stations[id].name, language);

// A station's name, linked to its own page: a metro station's, a tram stop's
// or a suburban station's (stationPath)
/** @param {Rail} rail @param {string} id */
const stationLink = (rail, id) => html`<a href="${localHref(stationPath(rail, id))}">${stationName(rail, id)}</a>`;

// "At Syntagma:", above each leg, with the station linked
/** @param {Rail} rail @param {string} id */
function boardAt(rail, id) {
    const [before, after = ''] = t('subway.board-at').split('{station}');
    return html`${before}${stationLink(rail, id)}${after}`;
}

// Every platform the trips board or get off at: where they start, change
// (after a walk too) or end
/** @param {PlannedRoute[]} plans */
const tripPlatforms = plans => plans.flatMap(r => ridePlatforms(r.legs));
// Their metro stations, for the lifts out of service there, and those with steps only
/** @param {Rail} rail @param {PlannedRoute[]} plans */
const tripStations = (rail, plans) => metroStations(rail, tripPlatforms(plans).map(p => p.station));
/** @param {Rail} rail @param {PlannedRoute[]} plans */
const tripGaps = (rail, plans) => stepFreeGaps(rail, tripPlatforms(plans));

// Google Maps walking directions to a station
/** @param {Rail} rail @param {string} id */
export function walkingUrl(rail, id) {
    const [lat, lng] = rail.stations[id].coords;
    return walkingTo(lat, lng);
}

const HOUR = 3600;

// Where a leg's train goes, as its sign says: where the line ends, or for a
// suburban train where it ends, without the "(suburban)" the station list
// tells it apart by (withSuburban in network.js)
/** @param {Rail} rail @param {Leg} leg */
const towardName = (rail, leg) => rail.lines[leg.line].suburban
    ? localName(rail.lines[leg.line].directions[leg.dir].toward, language)
    : stationName(rail, lineEnd(rail, leg.line, leg.dir));

// What a leg's trains are called, or its trams: in Greek a metro stop is a
// «σταθμός», a tram's a «στάση»
const TRAIN_WORDS = { last: 'subway.last-train', secondLast: 'subway.second-last-train', none: 'subway.no-trains', stop: 'subway.stop-count', stops: 'subway.stops-count', stations: 'subway.leg-stations' };
const TRAM_WORDS = { last: 'subway.last-tram', secondLast: 'subway.second-last-tram', none: 'subway.no-trams', stop: 'subway.tram-stop-count', stops: 'subway.tram-stops-count', stations: 'subway.tram-leg-stations' };
/** @typedef {typeof TRAIN_WORDS} Words */
/** @param {Rail} rail @param {Leg} leg @returns {Words} */
const wordsFor = (rail, leg) => rail.lines[leg.line].tram ? TRAM_WORDS : TRAIN_WORDS;

// Times shown as clock times rather than minutes from now: tomorrow's trains,
// and trains over an hour away (after midnight, the first ones of the morning)
/** @param {Departure[]} departures @param {Now} now @param {boolean} tomorrow */
const asClock = (departures, now, tomorrow) => tomorrow || departures[0].departs - now.seconds > HOUR;

// One train: in how many minutes it leaves, or at what time (clock), marked
// when it's the last or second to last. Its minutes count down by
// themselves to when it leaves, then it's gone (decision 61): nothing once
// it has left
/** @param {Departure} d @param {Now} now @param {boolean} clock @param {Words} [words] */
export function departureChip(d, now, clock, words = TRAIN_WORDS) {
    const note = d.isLast ? t(words.last) : d.isSecondLast ? t(words.secondLast) : '';
    const tier = d.isLast ? 'last' : d.isSecondLast ? 'second-last' : null;
    // "05:32" for both; or "12'" on screen, "12 minutes" for screen readers
    if (clock) return timeBadge(tier ?? 'later', html`${clockTime(d.departs)}<span class="sr-only">${note && ` (${note})`},</span>`, note);
    const minutes = minutesLeft(d.departs, now.seconds, true);
    return minutes !== null && minutesBadge(minutes, t, { then: `${note && ` (${note})`},`, tier, soon: false, title: note, at: epochAt(d.departs, now), exact: true });
}

/** @param {Departure[]} departures @param {Now} now @param {boolean} tomorrow @param {Words} words */
function departureChips(departures, now, tomorrow, words) {
    if (!departures.length) return html`<span class="schedule-label">${t(words.none)}</span>`;
    const clock = asClock(departures, now, tomorrow);
    const chips = departures.map(d => departureChip(d, now, clock, words)).filter(Boolean);
    // Every train shown has left (an answer drawn again as it was, with no
    // signal): no "In:" with nothing after it
    if (!chips.length) return '';
    return html`<span class="schedule-label">${t(clock ? 'subway.schedule-at' : 'subway.schedule-in')}</span><span class="schedule-chips">${chips}</span>`;
}

// The last trains in words, on a line of their own under the line and its
// times: "Last train 23:57". The chips say the same to screen readers, so
// this is for the eyes.
/** @param {Departure[]} departures @param {Words} [words] */
export function lastTrainWords(departures, words = TRAIN_WORDS) {
    const marked = departures.filter(d => d.isLast || d.isSecondLast);
    if (!marked.length) return '';
    return html`<p class="last-trains" aria-hidden="true">${marked.map(d => html`<span class="last-train last-train-${d.isLast ? 'last' : 'second-last'}">${icon('warning')}${t(d.isLast ? words.last : words.secondLast)} ${clockTime(d.departs)}</span>`)}</p>`;
}

// How many stops the train makes until the leg's last: "3 stops"
/** @param {Leg} leg @param {Words} [words] */
export function stopCount(leg, words = TRAIN_WORDS) {
    const count = leg.toIndex - leg.fromIndex;
    return format(t(count === 1 ? words.stop : words.stops), { count });
}

// Names a leg of a route through the 30-second refresh, to keep its
// stations open or closed as the user left them
/** @param {Route} route @param {number} i */
export const legKey = (route, i) => `${routeKey(route)}#${i}`;

// The stations a leg goes through, in order, from where it boards to where
// it gets off, each linked to its page, with the other lines at the
// interchanges: under the card, on a strip in the line's colour.
// id: the list's, for its button. open: whether it starts open.
/** @param {Rail} rail @param {Leg} leg @param {string} id @param {boolean} open */
function legStations(rail, leg, id, open) {
    const stops = rail.lines[leg.line].directions[leg.dir].stops.slice(leg.fromIndex, leg.toIndex + 1);
    return html`<ol class="leg-stations strip-${leg.line.toLowerCase()}" id="${id}" aria-label="${t(wordsFor(rail, leg).stations)}"${!open && html` hidden`}>
        ${stops.map(({ station }) => {
            const others = rail.stations[station].lines.filter(line => line !== leg.line && rail.lines[line]);
            return html`<li>${stationLink(rail, station)}${others.length > 0 && html` ${pillList(others.map(line => linePill(line, rail.lines[line].name, 's')))}`}</li>`;
        })}
    </ol>`;
}

/**
 * What a ride says of its ticket, by its two `ends` (`name`, as the page
 * says it; `outside`: OASA's ticket doesn't cover it; `airport`: the
 * Airport, the metro's or the suburban railway's): a Hellenic Train ticket to
 * or from a station outside OASA's (decision 41), else the airport ticket
 * to or from the Airport, whose prices the strings have (Airport · ticket);
 * null within OASA's ticket. The Trip page's ride rows say it too
 * @param {{ name: string, outside: boolean, airport: boolean }[]} ends
 * @returns {string | null}
 */
export function ticketNote(ends) {
    const beyond = ends.find(end => end.outside && !end.airport);
    if (beyond) return format(t('subway.train-ticket'), { station: beyond.name });
    return ends.some(end => end.airport) ? t('subway.airport-ticket') : null;
}

// timed: whether the card says how long its ride is: here only on a route
// with more than one leg (a direct trip's is the total on the route's line),
// on the Trip page always (decision 46). The stops it always says, on the
// right: "12' · 3 stops", a button that opens the stations on the way
// (legStations). key: names the leg among the page's; open: whether its
// stations are open. A tram has no train diagram: its platforms are in the
// street, open along their length, so you get off anywhere; nor has a
// suburban train, whose stations aren't recorded. A ride to or from a
// station OASA's ticket doesn't cover says the ticket it needs (ticketNote).
// The Trip page draws its metro and tram rides with it too
// (decision 46), with no times (`now` null) on a ride the rider is on or has
// done (decision 61).
/**
 * @param {Rail} rail @param {PlannedLeg} leg @param {Leg | null} next @param {Now | null} now
 * @param {number} level @param {boolean} tomorrow @param {boolean} timed @param {string} key @param {boolean} open
 */
export function legCard(rail, leg, next, now, level, tomorrow, timed, key, open) {
    const line = rail.lines[leg.line];
    const words = wordsFor(rail, leg);
    // Where the line goes, as the station's signs say
    const toward = towardName(rail, leg);
    const where = legPositions(rail, leg, next);
    const { stop } = where;
    const first = leg.departures[0];
    const ride = timed && first && html`${minutesMark(Math.round((first.arrives - first.departs) / 60), t)} · `;
    const action = next
        ? html`${icon('change-trains', 'me-2')}${t('subway.transfer-at')} <strong>${stationLink(rail, leg.to)}</strong>`
        : html`${icon('get-off', 'me-2')}${t('subway.exit-at')} <strong>${stationLink(rail, leg.to)}</strong>`;
    // h2 or h3: a number, never data
    const heading = `h${Number(level)}`;
    const id = `stations-${key.replace(/[^a-z0-9]+/gi, '-')}`;
    const ticket = ticketNote([leg.from, leg.to].map(station => ({
        name: stationName(rail, station), outside: rail.stations[station].oasaTicket === false,
        airport: station === 'airport' || station === suburbanId(rail, 'airport'),
    })));

    // Where to ride first, then where to get off at the bottom, the doors
    // there under it
    return html`
        <div class="card result-card"><div class="card-body">
            <p class="leg-boarding">${boardAt(rail, leg.from)}</p>
            <div class="result-header d-flex align-items-center gap-2 mb-2">
                <${heading} class="leg-title">
                    ${linePill(leg.line, line.name, 'l')}
                    <span class="direction-text"><span aria-hidden="true">→ </span>${heardAfter(t('subway.toward'), toward, stationSign(toward, [leg.line]))}</span>
                </${heading}>
                <div class="schedule-section ms-auto" data-badges>${now && departureChips(leg.departures, now, tomorrow, words)}</div>
            </div>
            ${now && lastTrainWords(leg.departures, words)}
            ${!line.tram && !line.suburban && exitDiagram(rail.positions, where, t)}
            ${stopNote(stop.note)}
            ${ticket && stopNote(ticket)}
            <div class="leg-action mt-3">
                <span>${action}</span><span class="sr-only">, </span>
                <span class="leg-ride">${ride}<button type="button" class="leg-stops-toggle" data-leg="${key}" aria-expanded="${String(open)}" aria-controls="${id}">${stopCount(leg, words)}${icon('more', 'leg-stops-chevron')}</button></span>
            </div>
            ${legStations(rail, leg, id, open)}
            ${stop.centralPlatform && html`<p class="leg-doors text-center mt-2 mb-0">${centralPlatformBadge(t)}</p>`}
        </div></div>`;
}

// A leg card's stops button (legCard), in `box`: it opens or closes the
// stations on the way, and `open()` (key → true/false) keeps them so through
// the page's refreshes. The Subway page's and the Trip page's
/** @param {HTMLElement} box @param {() => Record<string, boolean>} open */
export function watchLegStations(box, open) {
    box.addEventListener('click', e => {
        const toggle = /** @type {Element} */ (e.target).closest?.('.leg-stops-toggle');
        if (!toggle) return;
        const opened = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', String(opened));
        const stations = /** @type {HTMLElement} */ (document.getElementById(toggle.getAttribute('aria-controls') ?? ''));
        // Opened or closed by a tap, it slides (style.css, decision 82); the
        // page's next drawing leaves the class out, so a refresh doesn't
        stations.classList.add('leg-stations-moving');
        stations.hidden = !opened;
        open()[toggle.getAttribute('data-leg') ?? ''] = opened;
    });
}

// A walk at the start or end of a trip, in the place of a connector: "Walk to
// Neo Faliro ~7'", with "about 7 minutes" for screen readers, and under it the
// walk's note, if it has one (the suburban railway's at Piraeus and SKA)
/** @param {Rail} rail @param {string} id @param {number} minutes @param {Names | null} [note] */
function walkTo(rail, id, minutes, note = null) {
    return html`<p class="transfer-connector mb-0">${icon('walk')}<span>${format(t('subway.walk-to'), { station: stationName(rail, id) })} ${minutesMark(minutes, t, { about: true })}${note && html` <span class="walk-note">${localName(note, language)}</span>`}</span></p>`;
}

// The note on the walk between two stations, if it has one (withSuburban in
// network.js); none from `a` null, a trip's start not given (renderResult)
/** @param {Rail} rail @param {string | null} a @param {string} b @returns {Names | null} */
const walkNote = (rail, a, b) => (a === null ? null : rail.walkNotes?.[a]?.[b]) ?? null;

// When the trip gets you there and how long it takes (tripTime in network.js):
// "Arrive ~12:47 · 23'" on screen, "Arrive about 12:47 · 23 minutes" for
// screen readers
/** @param {TripTime | null} time */
function tripTotal(time) {
    return time && html`${t('subway.arrive')} <span aria-hidden="true">~</span><span class="sr-only">${t('subway.about')} </span>${clockTime(time.arrives)} · ${minutesMark(time.minutes, t)}`;
}

// An option arriving more than this many minutes after the first starts
// closed, saying how much slower it is
export const SLOWER_MINUTES = 5;

// Names a route through the 30-second refresh, to keep it open or closed as
// the user left it
/** @param {Route} route */
export const routeKey = route => route.legs.map(leg => `${leg.line}/${leg.dir}/${leg.from}/${leg.to}`).join('+');

// The route as one strip under its heading (strip.js, decision 77), from the
// walk to its first train; none for tomorrow's, whose trains aren't on it
/** @param {Rail} rail @param {PlannedRoute} route */
function routeStrip(rail, route) {
    if (route.legs.some(leg => !leg.departures.length)) return '';
    const rides = route.legs.map((leg, i) => {
        const before = route.legs[i - 1];
        return {
            walk: before ? (before.to !== leg.from ? (rail.walks ?? {})[before.to]?.[leg.from] ?? 0 : 0) : route.walkFirst ?? 0,
            departs: leg.departures[0].departs, arrives: leg.departures[0].arrives, line: leg.line,
        };
    });
    return wayStrip(stripParts(rides, route.walkLast ?? 0));
}

// time: tripTime's. closed: why the option starts closed ("9' slower"),
// or '' when it doesn't. open: the options the user opened or closed
// (routeKey). stations: the legs whose stations are open (legKey). from, to:
// where the trip starts and ends, for a walk from the first to the last leg.
/**
 * @param {Rail} rail @param {PlannedRoute} route @param {number} index @param {number} total @param {AthensTime} now @param {boolean} tomorrow
 * @param {{ time: TripTime | null, closed: string | Html, open: Record<string, boolean>, stations: Record<string, boolean>, from: string | null, to: string | null }} options
 */
function routeBlock(rail, route, index, total, now, tomorrow, { time, closed, open, stations, from, to }) {
    // Headings: one per option when there are several, then one per leg.
    // The option's line has to fit a phone in one line in both languages:
    // "Via Monastiraki" (or "No transfers") on the left, "Arrive ~06:14 · 33'"
    // on the right ("Option 1" for screen readers only). With only one route:
    // the same line, but not a heading. What doesn't fit ends in "…" on the
    // left (the card names the station too), never in the arrival.
    const trip = tripTotal(time);
    const changes = route.legs.slice(0, -1).map(leg => stationName(rail, leg.to));
    const via = changes.length ? `${t('subway.via')} ${changes.join(', ')}` : t('subway.no-transfers');
    const line = html`<span class="route-via">${via}</span>${trip && html`<span class="sr-only">, </span><span class="route-total">${trip}</span>`}`;
    const header = total > 1
        ? html`<h2 class="route-option-label"><span class="sr-only">${t('subway.option')} ${index + 1}, </span>${line}</h2>`
        : html`<p class="route-option-label">${line}</p>`;
    const level = total > 1 ? 3 : 2;
    const cards = route.legs.map((leg, i) => {
        const next = route.legs[i + 1] ?? null;
        // A change on foot is a walk to the next leg's stop, then the change;
        // one to a stop on the same platforms (a walk of 0) says so, the
        // card above having said where for screen readers
        const walk = next && next.from !== leg.to ? (rail.walks ?? {})[leg.to][next.from] : null;
        const connector = next && html`
            ${walk ? walkTo(rail, next.from, walk, walkNote(rail, leg.to, next.from)) : null}
            <div class="transfer-connector">
                ${icon('change-trains')}
                <span><span aria-hidden="true">${t('subway.change-to')} ${linePill(next.line, rail.lines[next.line].name)}</span>${walk === 0 && html`<span aria-hidden="true"> · </span>${t('subway.same-platform')}`}</span>
            </div>`;
        const key = legKey(route, i);
        return html`${legCard(rail, leg, next, now, level, tomorrow, route.legs.length > 1, key, Boolean(stations[key]))}${connector}`;
    });
    // Walks at the ends: to where the first leg leaves, and on from where the
    // last gets off to `to` (given whenever a trip ends with a walk)
    const walkFirst = route.walkFirst && walkTo(rail, route.legs[0].from, route.walkFirst, walkNote(rail, from, route.legs[0].from));
    const walkLast = route.walkLast && to !== null && walkTo(rail, to, route.walkLast, walkNote(rail, route.legs[route.legs.length - 1].to, to));
    const strip = routeStrip(rail, route);
    if (!closed) return html`${header}${strip}${walkFirst}${cards}${walkLast}`;
    // A native disclosure: a button for screen readers and the keyboard
    const key = routeKey(route);
    return html`${header}${strip}<details class="route-details" data-route="${key}"${open[key] && html` open`}>
        <summary class="route-slower">${icon('more', 'route-chevron')}<span class="route-show">${t('subway.show-route')}</span><span class="route-hide">${t('subway.hide-route')}</span><span>· ${closed}</span></summary>
        ${walkFirst}${cards}${walkLast}
    </details>`;
}

// tomorrow: the plans are for tomorrow's first trains (planTrip in network.js)
// open: { [routeKey]: true/false }, options the user opened or closed
// stations: { [legKey]: true }, legs whose stations the user opened
// legend: whether the legend is open (legendOpen() in metro.js)
// lifts: the lifts out of service (watchLifts() in /js/core/lifts.js), or null
// liftsOpen: whether their notice is open (liftsOpen() in metro.js)
// timetableOpen: whether the warning that the timetable has ended is open
// (timetableOpen() in metro.js); it's one closed line otherwise
// from, to: where the trip starts and ends, for a walk from the first leg or to the last
/**
 * @param {Rail} rail @param {PlannedRoute[]} plans @param {AthensTime} now
 * @param {{ expired?: boolean, tomorrow?: boolean, open?: Record<string, boolean>, stations?: Record<string, boolean>, legend?: boolean,
 *   lifts?: Lifts | null, liftsOpen?: boolean, timetableOpen?: boolean, from?: string | null, to?: string | null }} options
 */
export function renderResult(rail, plans, now, { expired, tomorrow = false, open = {}, stations = {}, legend = true, lifts = null, liftsOpen = true, timetableOpen = false, from = null, to = null }) {
    if (!plans.length) return renderMessage('subway.no-route');
    const liftsNotice = liftNotice(lifts, tripStations(rail, plans), id => stationName(rail, id), tripGaps(rail, plans), liftsOpen);
    const oldNotice = expired && closableNotice('warn', 'warning', format(t('subway.timetable-old'), { date: formatDate(rail.feed.validTo) }),
        t('subway.timetable-old-more'), 'timetable-notice mb-3', timetableOpen);
    const tomorrowNotice = tomorrow && notice('info', 'night', t('subway.tomorrow'), 'tomorrow-notice mb-3');
    const times = plans.map(r => tripTime(rail, r, now));
    const first = Math.min(...times.map(time => time ? Math.floor(time.arrives / 60) : Infinity));
    // Minutes after the first option, as the clock times shown differ. One
    // that misses its connection tonight (timed on tomorrow's trains) says so.
    /** @param {PlannedRoute} r @param {TripTime | null} time */
    const closed = (r, time) => {
        const slower = time ? Math.floor(time.arrives / 60) - first : 0;
        if (slower <= SLOWER_MINUTES) return '';
        return r.arrives === null && plans[0].arrives !== null ? t('subway.no-connection') : formatHtml(t('subway.slower'), { minutes: minutesMark(slower, t) });
    };
    const routes = plans.map((r, i) => html`${i > 0 && html`<hr class="route-divider">`}${routeBlock(rail, r, i, plans.length, now, tomorrow, { time: times[i], closed: closed(r, times[i]), open, stations, from, to })}`);
    // What the trains above show, in words: every symbol in any of them
    const symbols = [...new Set(plans.flatMap(r => r.legs.map((leg, i) => legPositions(rail, leg, r.legs[i + 1] ?? null)))
        .filter(where => where.exits.length).flatMap(diagramSymbols))];
    return html`${liftsNotice}${oldNotice}${tomorrowNotice}
        <div class="routes-wrap">${routes}</div>
        ${symbols.length > 0 && diagramLegend(symbols, t, legend)}
        <p class="schedule-disclaimer">${icon('info', 'me-1')}${t('subway.schedule-disclaimer')}</p>`;
}

// What the planner shows, as bullets under the intro
const INTRO_POINTS = ['subway.intro-trains', 'subway.intro-arrival', 'subway.intro-carriage', 'subway.intro-changes', 'subway.intro-access'];

// Before there are two stations: what the page does, in a sentence, and
// what the trains will show (every symbol any stop has). legend: whether
// it's open (legendOpen() in metro.js). With one station picked
// (`picked`), its lifts out of service (`lifts`) and platforms with steps only, if any,
// their notice open or not (`liftsOpen`).
/** @param {Rail} rail @param {boolean} [legend] @param {Lifts | null} [lifts] @param {string[]} [picked] @param {boolean} [liftsOpen] */
export function renderIntro(rail, legend = true, lifts = null, picked = [], liftsOpen = true) {
    const stops = Object.values(rail.lines).flatMap(line => Object.values(line.directions)).flatMap(direction => direction.stops);
    const symbols = [...new Set(stops.filter(stop => stop.exits.length).flatMap(diagramSymbols))];
    const gaps = stepFreeGaps(rail, picked.flatMap(id => stationPlatforms(rail, id)));
    return html`${liftNotice(lifts, metroStations(rail, picked), id => stationName(rail, id), gaps, liftsOpen)}<div class="subway-intro"><p>${t('subway.intro')}</p>
        <ul>${INTRO_POINTS.map(key => html`<li>${t(key)}</li>`)}</ul></div>
        ${symbols.length > 0 && diagramLegend(symbols, t, legend)}`;
}

// Why there's no trip to show, in the same yellow as the other warnings
/** @param {string} key */
export function renderMessage(key) {
    return notice('warn', 'warning', t(key), 'subway-message mt-3');
}

// What the page needs and couldn't load: an error (decision 43)
/** @param {string} key */
export function renderError(key) {
    return notice('danger', 'error', t(key), 'subway-message mt-3');
}

// Two stops a short walk apart: no ride to show, only the walk
// (walkOnly in words, for a screen reader)
/** @param {number} minutes */
export const walkOnly = minutes => format(t('subway.walk-only'), { minutes: minutesWords(minutes, t, true) });
/** @param {number} minutes */
export const renderWalkOnly = minutes => notice('info', 'walk', formatHtml(t('subway.walk-only'), { minutes: minutesMark(minutes, t, { about: true }) }), 'subway-message mt-3');

// A one-sentence version of the result for screen readers, announced when the
// stations change (the result itself isn't a live region: it refreshes every 30 s).
// Plain text, for textContent. Then the platforms with steps only and the
// lifts out of service on the way, if any.
/** @param {Rail} rail @param {PlannedRoute[]} plans @param {AthensTime} now @param {boolean} [tomorrow] @param {Lifts | null} [lifts] */
export function routeSummary(rail, plans, now, tomorrow = false, lifts = null) {
    if (!plans.length) return t('subway.no-route');
    const leg = plans[0].legs[0];
    const line = rail.lines[leg.line];
    const toward = towardName(rail, leg);
    const first = leg.departures[0];
    const when = !first ? ''
        : asClock(leg.departures, now, tomorrow) ? `, ${t('subway.schedule-at').toLowerCase()} ${clockTime(first.departs)}`
        : `, ${t('subway.schedule-in').toLowerCase()} ${minutesWords(Math.max(0, Math.floor((first.departs - now.seconds) / 60)), t)}`;
    const options = plans.length > 1 ? `${plans.length} ${t('subway.options')}. ${t('subway.option')} 1: ` : '';
    const time = tripTime(rail, plans[0], now);
    const total = time ? ` ${t('subway.arrive')} ${t('subway.about')} ${clockTime(time.arrives)}, ${minutesWords(time.minutes, t)}.` : '';
    const access = liftSummary(lifts, tripStations(rail, plans), id => stationName(rail, id), tripGaps(rail, plans));
    const walk = plans[0].walkFirst ? `${format(t('subway.walk-to'), { station: stationName(rail, leg.from) })}, ${minutesWords(plans[0].walkFirst, t, true)}. ` : '';
    return `${tomorrow ? `${t('subway.tomorrow')} ` : ''}${options}${walk}${line.name} ${format(`${t('subway.toward')} {toward}`, { toward })}${when}.${total}${access ? ` ${access}` : ''}`;
}
