import express from 'express';
import { sharedHash } from '../../public/js/core/trip-link.js';
import { LANGS, localPath } from '../pages/i18n.js';
import { messageOf } from '../errors.js';
import { clientKey, createClientLimiter } from '../oasa/limits.js';
import { MAX_QUERY } from './index.js';
import { keyOf } from './search.js';

// A place shared to Wayhop from another app: the installed app is in
// Android's share menu (share_target in the app's manifest), and what's
// shared comes here, in the request's body, so the host's logs never see it
// (decision 89). It's found, and the Trip page opened with it as To, after
// # in its address (/js/core/trip-link.js, sharedHash):
//
//   POST /trip/shared (/el/trip/shared), form fields title, text, url
//     → 303 to /trip#to=37.96852,23.72849&to-name=Μουσείο%20Ακρόπολης
//
// Google Maps shares nothing but a short link (maps.app.goo.gl, December
// 2026), so its one redirect is read here, with one request to Google from
// this server (the page it leads to is never opened): coordinates for a
// dropped pin, else the place's name and address, which address search
// finds. A place is only set when that's sure; otherwise the words go in
// To's field, for the rider to pick from its list. Google can change where
// its links lead without notice: test/live/ follows two each night.

const SHARES_PER_MINUTE = 10;
const FOLLOW_TIMEOUT_MS = 5_000;
// Of what's shared, as much as is read
const SHARE_MAX = 2_000;

/** @typedef {import('../../public/js/core/trip-link.js').Shared} Shared */
/** @typedef {import('../../public/js/core/trip-link.js').SharedPlace} SharedPlace */
/** What a share says: a point, words to look for, or a short link to follow first */
/** @typedef {{ lat: number, lng: number, name: string } | { text: string } | { follow: string }} Said */
/** @typedef {(q: string) => import('./search.js').Answer | null} Find */

// Google Maps' short links, as its app shares them. The address followed is
// made again from the link's code alone
const SHORT_LINK = /\bhttps:\/\/maps\.app\.goo\.gl\/([A-Za-z0-9_-]{4,64})(?![A-Za-z0-9_/-])/;
const GOOGLE_MAPS_HOST = /^(?:www\.|maps\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/;
const NUMBER = '(-?\\d{1,3}(?:\\.\\d+)?)';
// "lat,lng" as Google writes a point in its addresses ("37.97, 23.73", "37.97,+23.73")
const POINT = new RegExp(`^${NUMBER}\\s*,\\s*\\+?${NUMBER}$`);
// Where Google's address puts the place itself (the map's middle, @…, is the view's)
const PIN = /!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/;
// geo:37.97,23.73 or geo:0,0?q=37.97,23.73(Name) or geo:0,0?q=an+address
const GEO = /\bgeo:(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:;[^\s?]*)?(?:\?q=(\S+))?/i;
// Coordinates written out, to at least 4 decimals so a house number and a
// postcode aren't taken for them
const COORDINATES = /(?<![\d.])(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})(?![\d.])/;
const ADDRESS = /\bhttps?:\/\/\S+/g;
// A Greek postcode ("117 42"), which address search would take for a town,
// and the country, which it doesn't know
const POSTCODE = /(?<!\d)\d{3} ?\d{2}(?!\d)/g;
const COUNTRY = /,\s*(?:Ελλάδα|Ελλάς|Greece)\s*$/i;

/** @param {string} lat @param {string} lng @param {string} [name] @returns {Said} */
const point = (lat, lng, name = '') => ({ lat: Number(lat), lng: Number(lng), name });

/** @param {string} text */
const decoded = text => { try { return decodeURIComponent(text.replace(/\+/g, ' ')); } catch { return text; } };

// Words as a place's text, or a point when they are coordinates
/** @param {string} words @param {string} [name] @returns {Said | null} */
function wordsOrPoint(words, name) {
    const text = words.replace(/\s+/g, ' ').trim();
    const at = POINT.exec(text);
    if (at) return point(at[1], at[2], name);
    return text ? { text } : null;
}

/**
 * What a Google Maps address says of the place: its point (the pin's, or
 * coordinates it was searched for) with the name it has, or its words
 * (name, address and town, or the words searched for); null when it isn't
 * one, or says nothing of a place
 * @param {string} href @returns {Said | null}
 */
export function readMapsAddress(href) {
    let url;
    try { url = new URL(href); } catch { return null; }
    if (url.protocol !== 'https:' || !GOOGLE_MAPS_HOST.test(url.hostname)) return null;
    // /maps/place/<words>/…, /maps/search/<words>/…
    const [, words = ''] = /^\/maps\/(?:place|search)\/([^/@]+)/.exec(url.pathname) ?? [];
    const named = wordsOrPoint(decoded(words));
    const pin = PIN.exec(url.pathname);
    if (pin) return point(pin[1], pin[2], named && 'text' in named ? named.text.split(',')[0].trim() : '');
    if (named) return named;
    // ?q=, ?query= (Google's map links), ?destination=, ?daddr= (directions)
    for (const key of ['q', 'query', 'destination', 'daddr', 'll']) {
        const value = url.searchParams.get(key);
        const said = value && wordsOrPoint(value);
        if (said) return said;
    }
    return null;
}

/**
 * What a share says, from Android's title and text (an app's own link is in
 * its text; url is for other systems): a Google short link to follow, a
 * Google Maps address, a geo: link, coordinates, or else its words. Null
 * when it says nothing
 * @param {{ title?: unknown, text?: unknown, url?: unknown }} share @returns {Said | null}
 */
export function readShare({ title, text, url }) {
    const fields = [text, url, title].map(field => typeof field === 'string' ? field.slice(0, SHARE_MAX) : '');
    const all = fields.join('\n');
    const short = SHORT_LINK.exec(all);
    if (short) return { follow: `https://maps.app.goo.gl/${short[1]}` };
    for (const [href] of all.matchAll(ADDRESS)) {
        const said = readMapsAddress(href);
        if (said) return said;
    }
    const geo = GEO.exec(all);
    if (geo) {
        const [, lat, lng, q = ''] = geo;
        const asked = /^(.*?)(?:\((.*)\))?$/.exec(decoded(q)) ?? ['', '', ''];
        if (Number(lat) || Number(lng)) return point(lat, lng, asked[2]?.trim());
        const said = wordsOrPoint(asked[1], asked[2]?.trim());
        if (said) return said;
    }
    const at = COORDINATES.exec(all);
    if (at) return point(at[1], at[2]);
    // The words, without links: the text, or else the title
    const words = [fields[0], fields[2]].map(field => field.replace(ADDRESS, ' ').replace(/\s+/g, ' ').trim()).find(Boolean);
    return words ? { text: words } : null;
}

/**
 * Where a Google short link leads, read from its redirect, which isn't
 * followed further; null when it leads nowhere or Google can't be reached
 * @param {string} link @param {{ fetch: typeof globalThis.fetch, log?: (message: string) => void }} options
 * @returns {Promise<string | null>}
 */
export async function followShortLink(link, { fetch, log = () => {} }) {
    try {
        const response = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(FOLLOW_TIMEOUT_MS) });
        await response.body?.cancel();
        const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
        // The link itself stays out of the log, as the place it leads to
        if (!location) log(`[shared] A Google Maps short link didn't lead anywhere: status ${response.status}`);
        return location;
    } catch (err) {
        log(`[shared] A Google Maps short link couldn't be followed: ${messageOf(err)}`);
        return null;
    }
}

/**
 * A place from its words, as Google Maps writes them ("Μουσείο
 * Ακρόπολης, Διονυσίου Αρεοπαγίτου 15, Αθήνα 117 42", "Σύνταγμα"), when
 * address search is sure of it: the house number found exactly (the name
 * kept), or the only place that has that name. Otherwise the words to look
 * for in To's field: the address, when there's a name before it
 * @param {string} text @param {Find} find @returns {Shared}
 */
export function placeFromWords(text, find) {
    const words = text.replace(POSTCODE, ' ').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim().replace(COUNTRY, '');
    const parts = words.split(',').map(part => part.trim()).filter(Boolean);
    const [first = ''] = parts;
    // A name before the address: the first part, when a later one has the number
    const named = parts.length > 1 && !/\d/.test(first) && parts.slice(1).some(part => /\d/.test(part));
    const address = (named ? parts.slice(1) : parts).join(', ').slice(0, MAX_QUERY);
    /** @param {import('./search.js').Answer | null} answer */
    const sure = answer => answer && !answer.notInTown && !answer.corrected ? answer.results : [];
    if (/\d/.test(address)) {
        const [top] = sure(find(address));
        if (top?.type === 'street' && top.n !== null && (top.kind === 'exact' || top.kind === 'range')) {
            return { place: { lat: top.lat, lng: top.lng, name: named ? first : address } };
        }
    }
    const same = sure(find(parts.join(', ').slice(0, MAX_QUERY))).filter(found => found.type === 'place' && keyOf(found.name) === keyOf(first));
    if (same.length === 1) {
        const [{ lat, lng, placeKind }] = same;
        /** @type {SharedPlace} */
        const place = { lat, lng, name: first };
        if (placeKind === 'metro' || placeKind === 'tram') place.kind = placeKind;
        return { place };
    }
    return address ? { text: address } : { unread: true };
}

/**
 * Where a share takes the Trip page: the place, the words to look for, or
 * that it couldn't be read
 * @param {{ title?: unknown, text?: unknown, url?: unknown }} share
 * @param {{ fetch: typeof globalThis.fetch, find: Find, log?: (message: string) => void }} options
 * @returns {Promise<Shared>}
 */
export async function placeShared(share, { fetch, find, log }) {
    let said = readShare(share);
    if (said && 'follow' in said) {
        const location = await followShortLink(said.follow, { fetch, log });
        said = location ? readMapsAddress(location) : null;
        if (location && !said) log?.('[shared] A Google Maps short link led to an address this doesn\'t read');
    }
    if (!said) return { unread: true };
    if ('text' in said) return placeFromWords(said.text, find);
    if ('follow' in said) return { unread: true };
    return { place: said };
}

/**
 * The route, for each language's app (its manifest's share_target)
 * @param {{ fetch: typeof globalThis.fetch, find: Find, log?: (message: string) => void,
 *   limiter?: { take(key: string, cost: number): number } }} options
 */
export function createShared({ fetch, find, log, limiter = createClientLimiter({ perMinute: SHARES_PER_MINUTE }) }) {
    const router = express.Router();
    for (const lang of LANGS) {
        router.post(localPath('/trip/shared', lang), express.urlencoded({ extended: false, limit: '8kb' }), async (req, res) => {
            const wait = limiter.take(clientKey(req.ip), 1);
            if (wait) return res.status(429).set('Retry-After', String(Math.ceil(wait / 1000))).type('text').send('Too many places shared; try again shortly');
            const shared = await placeShared(req.body ?? {}, { fetch, find, log });
            res.set('Cache-Control', 'no-store').redirect(303, `${localPath('/trip', lang)}${sharedHash(shared)}`);
        });
    }
    return router;
}
