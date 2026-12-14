import { closableNotice, format, formatHtml, html, localName, notice, setHtml } from './html.js';
import { language, t } from './i18n.js';
import { lineEnd, liftCaution, liftsOpen } from './metro.js';

// Which metro lifts are out of service, as STASY says (/api/lifts,
// server/info/lifts.js): the warning for the stations of a trip on the subway
// and trip pages and for a station's own page, and the words in the station
// search. Lifts: { stations: { <id>: { status: 'partial' | 'closed', out } },
// unavailable }, with only the stations whose lifts aren't all working.
// unavailable: there's no lift status, or it's over 30 minutes old, so a lift
// out of service may be missing: an error, with the outages already known
// still listed (DESIGN.md, "Step-free notice").

/**
 * A station's lifts not all working, as /api/lifts sends them: some or all
 * out, and STASY's names of those out
 * @typedef {{ status: 'partial' | 'closed', out: string[] }} StationLifts
 * @typedef {{ stations: Record<string, StationLifts>, unavailable: boolean }} Lifts
 * @typedef {import('../../../types/data.js').Rail} Rail
 */

// The server asks STASY at most this often, so asking it more is no fresher
const REFRESH_MS = 10 * 60_000;
// A lift status this old is as good as none
const STALE_MS = 30 * 60_000;
// An outage that long ago may be fixed (the server's limit too)
const MAX_AGE_MS = 2 * 3_600_000;

// → lifts(): the lifts as last fetched, fetching them again when that was
// over 10 minutes ago; null until the first answer is in. `onChange` runs
// once each fetch is done, to draw the page again
/**
 * @param {() => void} onChange @param {{ fetch?: typeof globalThis.fetch, now?: () => number }} [options]
 * @returns {() => Lifts | null}
 */
export function watchLifts(onChange, { fetch = globalThis.fetch, now = Date.now } = {}) {
    // /api/lifts's last answer, { stations, age }, and when the page got it
    /** @type {{ stations: Record<string, StationLifts>, age: number } | null} */
    let copy = null;
    let got = -Infinity;
    let asked = -Infinity;
    let loading = false;
    let answered = false;
    async function load() {
        loading = true;
        asked = now();
        try {
            const res = await fetch('/api/lifts');
            // 503: the server has no copy recent enough
            copy = res.ok ? await res.json() : null;
            got = now();
        } catch {
            // Offline: the last copy, while it's recent enough
        }
        loading = false;
        answered = true;
        onChange();
    }
    return () => {
        // Offline, not asked: asked again once the page is drawn online
        const online = globalThis.navigator?.onLine !== false;
        if (!loading && now() - asked >= REFRESH_MS && online) load();
        if (!answered && online) return null;
        // How old STASY's page was when the server sent it, and since: the
        // phone's own clock only counts the time since, so it needn't be right
        const age = copy ? copy.age + now() - got : Infinity;
        return { stations: copy && age < MAX_AGE_MS ? copy.stations : {}, unavailable: age >= STALE_MS };
    };
}

// STASY's names for the lifts, in Greek whatever the page's language
/** @param {string[]} out */
const liftNames = out => html`${out.map((name, i) => html`${i > 0 && ', '}<span lang="el">«${name}»</span>`)}`;

// The lift status is unavailable for an answer that uses metro stations (`ids`)
/** @param {Lifts | null} lifts @param {string[]} ids */
const unavailable = (lifts, ids) => Boolean(lifts?.unavailable) && ids.length > 0;

// The stations among `ids` (each once, in order) whose lifts aren't all working
/** @param {Lifts | null} lifts @param {string[]} ids */
const affected = (lifts, ids) => [...new Set(ids)].filter(id => lifts?.stations && Object.hasOwn(lifts.stations, id));

// The stations among `ids` whose lifts STASY's page tells: the metro's, not
// the tram's stops or the suburban railway's own stations
/** @param {Rail} rail @param {string[]} ids */
export const metroStations = (rail, ids) => ids.filter(id => Object.hasOwn(rail.stations, id) && !rail.stations[id].tram && !rail.stations[id].suburban);

// Where rides board and get off, [{ line, dir, station }], from each ride's
// { line, dir, from, to }
/** @param {{ line: string, dir: string, from: string, to: string }[]} rides */
export const ridePlatforms = rides => rides.flatMap(ride => [ride.from, ride.to].map(station => ({ line: ride.line, dir: ride.dir, station })));

// Every platform of a station: [{ line, dir, station }], one per direction
// of each of its lines
/** @param {Rail} rail @param {string} id */
export const stationPlatforms = (rail, id) => Object.entries(rail.lines).flatMap(([line, { directions }]) => Object.keys(directions)
    .filter(dir => directions[dir].stops.some(stop => stop.station === id))
    .map(dir => ({ line, dir, station: id })));

// The platforms among `platforms` ([{ line, dir, station }]) that can't be
// reached without steps (positions.json's stepFree: 'no'), each once:
// [{ station, toward }], toward: where its trains go, in the page's language
/** @param {Rail} rail @param {{ line: string, dir: string, station: string }[]} platforms */
export function stepFreeGaps(rail, platforms) {
    /** @type {Set<string>} */
    const seen = new Set();
    return platforms.filter(({ line, dir, station }) => {
        const key = `${line}/${dir}/${station}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return rail.lines[line]?.directions[dir]?.stops.find(stop => stop.station === station)?.stepFree === 'no';
    }).map(({ line, dir, station }) => ({ station, toward: localName(rail.stations[lineEnd(rail, line, dir)].name, language) }));
}

// One notice for the platforms with no step-free access (`gaps`, from
// stepFreeGaps) and the stations among `ids` with lifts out: a warning when
// one can't be reached step-free, else for information. Above it, an error
// when the lift status is unavailable. '' when there's nothing to say.
// ids: the metro stations the answer uses (metroStations); nameOf(id): the
// station's name in the page's language. It can be closed to its first
// line, which names the stations ("Step-free access: Kifisia, Aigaleo"), and
// stays closed on every page until opened again (rememberClosed in
// metro.js); open: whether it is (liftsOpen()).
/**
 * @param {Lifts | null} lifts @param {string[]} ids @param {(id: string) => string} nameOf
 * @param {{ station: string, toward: string }[]} [gaps] @param {boolean} [open]
 */
export function liftNotice(lifts, ids, nameOf, gaps = [], open = true) {
    const error = unavailable(lifts, ids) && notice('danger', 'error', t('lifts.unavailable'), 'lift-error mb-3');
    const mark = stepFreeMark(lifts, ids, nameOf, gaps);
    if (!mark) return error || '';
    const stations = affected(lifts, ids);
    // The stations affected are among these
    const known = lifts?.stations ?? {};
    const steps = gaps.map(({ station, toward }) => html`<p>${formatHtml(t('lifts.no-step-free'), { station: html`<strong>${nameOf(station)}</strong>`, toward })}</p>`);
    const lines = stations.map(id => {
        const { status, out } = known[id];
        const what = formatHtml(t(`lifts.${status}`), { station: html`<strong>${nameOf(id)}</strong>` });
        return html`<p>${what}${out.length > 0 && html` ${formatHtml(t('lifts.out'), { lifts: liftNames(out) })}`}</p>`;
    });
    // With only platforms that have steps, that lifts can stop working too,
    // and where to see which have
    const caution = !stations.length && html`<p class="lift-caution">${liftCaution(language, t)}</p>`;
    return html`${error}${closableNotice(mark.tone, 'step-free', mark.summary, html`${steps}${lines}${caution}`, 'lift-notice mb-3', open)}`;
}

// What the step-free notice for these stations would be, in a word: its
// tone, a warning when one can't be reached step-free, else for
// information, and its first line, which names them ("Step-free access:
// Kifisia, Aigaleo"); null when it would say nothing. For a way the rider
// isn't on, which shows it beside its heading (the Trip page, decision 93).
// Arguments as liftNotice's
/**
 * @param {Lifts | null} lifts @param {string[]} ids @param {(id: string) => string} nameOf
 * @param {{ station: string, toward: string }[]} [gaps]
 * @returns {{ tone: 'warn' | 'info', summary: string } | null}
 */
export function stepFreeMark(lifts, ids, nameOf, gaps = []) {
    const stations = affected(lifts, ids);
    if (!stations.length && !gaps.length) return null;
    const known = lifts?.stations ?? {};
    const closed = gaps.length > 0 || stations.some(id => known[id].status === 'closed');
    const names = [...new Set([...gaps.map(g => g.station), ...stations])].map(nameOf).join(', ');
    return { tone: closed ? 'warn' : 'info', summary: format(t('lifts.summary'), { stations: names }) };
}

// The same in a sentence, for screen readers (plain text): '' when there's none
/**
 * @param {Lifts | null} lifts @param {string[]} ids @param {(id: string) => string} nameOf
 * @param {{ station: string, toward: string }[]} [gaps]
 */
export function liftSummary(lifts, ids, nameOf, gaps = []) {
    return [
        ...unavailable(lifts, ids) ? [t('lifts.unavailable')] : [],
        ...gaps.map(({ station, toward }) => format(t('lifts.no-step-free'), { station: nameOf(station), toward })),
        ...affected(lifts, ids).map(id => format(t(`lifts.${lifts?.stations[id].status}`), { station: nameOf(id) })),
    ].join(' ');
}

// A few words for a station in the search suggestions, and whether it can't
// be reached step-free; null when it can, as far as is known. Its lifts out
// of service come first, then its platforms with steps only (`gaps`).
/**
 * @param {Lifts | null} lifts @param {string} id @param {{ station: string, toward: string }[]} [gaps]
 * @returns {{ text: string, closed: boolean } | null}
 */
export function liftWords(lifts, id, gaps = []) {
    const [station] = affected(lifts, [id]);
    if (station && lifts?.stations[station].status === 'closed') return { text: t('lifts.closed-short'), closed: true };
    if (gaps.length) return { text: format(t('lifts.no-step-free-short'), { toward: gaps.map(g => g.toward).join(', ') }), closed: true };
    return station ? { text: t('lifts.partial-short'), closed: false } : null;
}

// A station page's warning (server/views/stations/station.hbs): its
// #lift-status, filled once the lifts are known. Run once per page (shell.js).
export function startStationLifts() {
    const slot = document.getElementById('lift-status');
    if (!slot) return;
    const { station, name } = slot.dataset;
    if (!station) return;
    const lifts = watchLifts(() => setHtml(slot, liftNotice(lifts(), [station], () => name ?? station, [], liftsOpen())));
    lifts();
    // Opened offline: asked once the connection is back
    addEventListener('online', () => lifts());
}
