// Cloudflare Worker that relays OASA telematics requests for Wayhop's server.
// The server only uses it when it can't reach OASA directly (e.g. its shared
// hosting IP is blocked). It is deliberately narrow so it can't be used as an
// open proxy: a shared secret is required, and only the API calls the app
// needs, with numeric codes, are passed on: a stop's arrivals and routes for
// the live times, and the lines, a line's routes and a route's stops for the
// nightly data build (webGetLines takes no code).
//
// Request:  GET https://<worker>/?act=getStopArrivals&p1=10361
//           X-Relay-Key: <RELAY_KEY>
// Response: OASA's response body and status, unchanged.
//
// GET /?act=whereami (with the key) reports where the Worker's own outgoing
// requests come from. While OASA's live API only accepted connections from
// Greece (October to November 2026), this had to say loc=GR; the diagnostics
// page shows it.
//
// GET /?act=version (with the key) answers { version: RELAY_VERSION }, so the
// server's health check can tell a relay that runs older code (a relay from
// before versions answers 400).
//
// GET /?act=stasyPage&path=<one path segment> relays a page of www.stasy.gr
// (its news page and its posts, for the announcements): STASY refuses the
// server's data-centre address too. Only single-segment paths on that one
// site are allowed, and only redirects that stay there are followed.
//
// GET /?act=stasyTimetable&line=<1, 2 or 3> relays STASY's timetable page for
// that metro line, in Greek (its first and last trains, for the nightly data
// build). Only those three pages.
//
// GET /?act=stasyFile&path=wp-content/uploads/<YYYY>/<MM>/<name>.pdf relays a
// PDF STASY has uploaded (its airport timetable, which the nightly data build
// checks weekly for changes), as it is. Only PDFs in that one folder.

// Bump with every change a deployed relay needs (proxy/README.md): the
// server's health check reports relays that answer an older version
export const RELAY_VERSION = 7;

const OASA_API = 'https://telematics.oasa.gr/api/';
// Each action the relay passes on, and whether it takes a numeric code (p1)
const ALLOWED_ACTIONS = new Map([
    ['getStopArrivals', true], ['webRoutesForStop', true],
    ['webGetLines', false], ['webGetRoutes', true], ['webGetStops', true],
]);
const STASY = 'https://www.stasy.gr/';
const STASY_ORIGIN = new URL(STASY).origin;
// It redirects a page asked for without its trailing slash
const STASY_REDIRECTS = 5;
// One path segment, as STASY's links have it (percent-encoded Greek allowed)
const STASY_PATH = /^[A-Za-z0-9%_-][A-Za-z0-9%_.-]{0,299}$/;
// STASY's timetable page for metro line N: /δρομολόγια/γραμμή-N/
// A PDF STASY has uploaded: its name as STASY's links have it (percent-encoded
// Greek allowed: the airport PDFs' names are 359 characters), no encoded
// slashes or dots
const STASY_FILE = /^wp-content\/uploads\/\d{4}\/\d{2}\/[A-Za-z0-9%_.-]{1,600}\.pdf$/;
/** @param {string} url */
export const onStasySite = url => new URL(url).origin === STASY_ORIGIN;

// A page or file of www.stasy.gr, its redirects followed only while they stay
// there: STASY's news page decides which posts are fetched, so it mustn't
// lead the server, or a relay on a home network, anywhere else. Throws for
// an address off the site.
/** @param {string} url @param {RequestInit} init @param {typeof fetch} [fetcher] @returns {Promise<Response>} */
export async function fetchStasy(url, init, fetcher = fetch) {
    for (let redirects = 0; ; redirects++) {
        if (!onStasySite(url)) throw new Error(`not on www.stasy.gr: ${url}`);
        const res = await fetcher(url, { ...init, redirect: 'manual' });
        const location = res.status >= 300 && res.status < 400 ? res.headers.get('Location') : null;
        if (!location || redirects === STASY_REDIRECTS) return res;
        await res.body?.cancel();
        url = new URL(location, url).href;
    }
}

/** @param {string | number} line */
export const stasyTimetablePath = line => `%ce%b4%cf%81%ce%bf%ce%bc%ce%bf%ce%bb%cf%8c%ce%b3%ce%b9%ce%b1/%ce%b3%cf%81%ce%b1%ce%bc%ce%bc%ce%ae-${line}/`;
// STASY's news page is large and slow; the server waits longer for it (25 s)
const STASY_TIMEOUT_MS = 20_000;
// Shorter than the server's 8 s timeout, so a failure to reach OASA is
// reported back as a 502 before the server gives up on the relay
const TIMEOUT_MS = 6000;

/**
 * What the relay is given: Cloudflare's request (with where it came in,
 * `cf`) or node.js's, and the secret every request must carry
 * @typedef {Request & { cf?: { colo?: string } }} RelayRequest
 * @typedef {{ RELAY_KEY?: string }} RelayEnv
 */

// What went wrong, for the 502's text: messageOf (server/errors.js) written
// out, as the relay is deployed without the rest of the code
/** @param {unknown} err */
const messageOf = err => err instanceof Error ? err.message : String(err);

export default {
    /** @param {RelayRequest} request @param {RelayEnv} env */
    async fetch(request, env) {
        if (request.method !== 'GET') return text(405, 'Method not allowed');
        if (!env.RELAY_KEY || !(await sameSecret(request.headers.get('X-Relay-Key') ?? '', env.RELAY_KEY))) {
            return text(401, 'Unauthorized');
        }

        const params = new URL(request.url).searchParams;
        const act = params.get('act') ?? '';
        const p1 = params.get('p1') ?? '';
        if (act === 'version') {
            return new Response(JSON.stringify({ version: RELAY_VERSION }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        if (act === 'whereami') return whereAmI(request);
        if (act === 'stasyPage') return stasyPage(request, params.get('path') ?? '');
        if (act === 'stasyTimetable') return stasyTimetable(request, params.get('line') ?? '');
        if (act === 'stasyFile') return stasyFile(request, params.get('path') ?? '');
        if (!ALLOWED_ACTIONS.has(act) || (ALLOWED_ACTIONS.get(act) ? !/^\d{1,8}$/.test(p1) : p1 !== '')) return text(400, 'Bad request');

        try {
            const upstream = await fetch(`${OASA_API}?act=${act}${p1 ? `&p1=${p1}` : ''}`, {
                headers: {
                    'User-Agent': request.headers.get('User-Agent') ?? 'Wayhop relay',
                    Accept: 'application/json',
                },
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });
            return new Response(upstream.body, {
                status: upstream.status,
                headers: { 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json', 'Cache-Control': 'no-store' },
            });
        } catch (err) {
            return text(502, `Upstream error: ${messageOf(err)}`);
        }
    },
};

/** @param {RelayRequest} request @param {string} path */
async function stasyPage(request, path) {
    if (!STASY_PATH.test(path) || path.includes('..')) return text(400, 'Bad request');
    return stasyFetch(request, `${STASY}${path}/`);
}

/** @param {RelayRequest} request @param {string} line */
async function stasyTimetable(request, line) {
    if (!['1', '2', '3'].includes(line)) return text(400, 'Bad request');
    return stasyFetch(request, `${STASY}${stasyTimetablePath(line)}`);
}

/** @param {RelayRequest} request @param {string} path */
async function stasyFile(request, path) {
    if (!STASY_FILE.test(path) || path.includes('..') || /%(2f|5c|2e)/i.test(path)) return text(400, 'Bad request');
    return stasyFetch(request, `${STASY}${path}`, 'application/pdf');
}

/** @param {RelayRequest} request @param {string} url */
async function stasyFetch(request, url, accept = 'text/html') {
    try {
        const upstream = await fetchStasy(url, {
            headers: { 'User-Agent': request.headers.get('User-Agent') ?? 'Wayhop relay', Accept: accept },
            signal: AbortSignal.timeout(STASY_TIMEOUT_MS),
        });
        return new Response(upstream.body, {
            status: upstream.status,
            headers: { 'Content-Type': upstream.headers.get('Content-Type') ?? 'text/html', 'Cache-Control': 'no-store' },
        });
    } catch (err) {
        return text(502, `Upstream error: ${messageOf(err)}`);
    }
}

/** @param {number} status @param {string} body */
function text(status, body) {
    return new Response(body, { status, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
}

// Where requests leave Cloudflare from when this Worker fetches something:
// Cloudflare's trace endpoint reports the data centre (colo) and country (loc)
/** @param {RelayRequest} request */
async function whereAmI(request) {
    /** @type {{ receivedAt: string | null, colo?: string | null, loc?: string | null, ip?: string | null, error?: string }} */
    const out = { receivedAt: request.cf?.colo ?? null };
    try {
        const trace = await (await fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(TIMEOUT_MS) })).text();
        const fields = Object.fromEntries(trace.trim().split('\n').map(l => l.split('=')));
        Object.assign(out, { colo: fields.colo ?? null, loc: fields.loc ?? null, ip: fields.ip ?? null });
    } catch (err) {
        out.error = messageOf(err);
    }
    return new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// Compare secrets without leaking their length or contents through timing
/** @param {string} a @param {string} b */
async function sameSecret(a, b) {
    const enc = new TextEncoder();
    const [ha, hb] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
    const x = new Uint8Array(ha);
    const y = new Uint8Array(hb);
    let diff = 0;
    for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
    return diff === 0;
}
