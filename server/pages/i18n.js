import { fareValues } from './fares.js';

// Languages: every page exists in English at its plain path and in Greek
// under /el, and is rendered on the server in its language (browsers get it
// ready to show and never translate anything). Views write their text with
// {{t "key"}} and {{#lang}} (server/pages/templates.js).

/** @type {import('../../types/pages.js').Lang[]} */
export const LANGS = ['en', 'el'];
/** @param {string} path @returns {import('../../types/pages.js').Lang} */
export const langOf = path => /^\/el(\/|$)/.test(path) ? 'el' : 'en';
/** @param {string} lang */
export const otherLang = lang => lang === 'el' ? 'en' : 'el';
/** @param {string} path */
export const basePath = path => path.replace(/^\/el(?=\/|$)/, '') || '/';
/** @param {string} path @param {string} lang */
export const localPath = (path, lang) => lang === 'el' ? (path === '/' ? '/el' : `/el${path}`) : path;

// The language a browser asks for first, from its Accept-Language header:
// "de" from "de-AT,de;q=0.9,en;q=0.8"; "none" when it asks for none (most bots)
/** @param {string | undefined} header */
export function askedLanguage(header) {
    const first = header?.split(',')[0].split(';')[0].trim().split('-')[0].toLowerCase() ?? '';
    return /^[a-z]{2,3}$/.test(first) ? first : 'none';
}

// ── Strings ─────────────────────────────────────────────────────────────────

// The site's strings are one table per language (STRINGS in registry.js).

/**
 * `strings` (in `lang`) with the prices they name ({airportFare}, fares.js
 * fareValues) filled in from the Info page's data.json "fares", so a price
 * said on another page is still typed once
 * @param {Record<string, string>} strings @param {import('./fares.js').Fares} fares @param {string} lang
 * @returns {Record<string, string>}
 */
export function withFares(strings, fares, lang) {
    /** @type {Record<string, string | number>} */
    const values = fareValues(fares, lang);
    /** @param {string} text */
    const fill = text => text.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
    return Object.fromEntries(Object.entries(strings).map(([key, text]) => [key, fill(text)]));
}

// s(key): a string of the page's (strings, in lang); a missing one fails, as {{t}} does in views
/** @param {Record<string, string>} strings @param {string} lang @returns {(key: string) => string} */
export function stringGetter(strings, lang) {
    return key => {
        const text = strings[key];
        if (text === undefined) throw new Error(`There's no string "${key}" (${lang})`);
        return text;
    };
}

// ── Links in the page's language ────────────────────────────────────────────

// Whether a path is one of the pages; "/a/*" in the list stands for every path under /a/
/** @param {string} path @param {string[]} pagePaths */
export const isPage = (path, pagePaths) =>
    pagePaths.some(p => p.endsWith('/*') ? path.startsWith(p.slice(0, -1)) : p === path);

// Links to one of the pages (with any ?query or #hash) point at that page in
// the given language
/** @param {string} href @param {string} lang @param {string[]} pagePaths */
function localHref(href, lang, pagePaths) {
    const [, path, rest] = href.match(/^(\/[^?#]*)(.*)$/) ?? [];
    if (!path || !isPage(basePath(path), pagePaths)) return href;
    return localPath(basePath(path), lang) + rest;
}

// Views link to the English pages (<a href="/subway">); on a Greek page those
// links point at the Greek ones, except links that name their language with
// hreflang, like the language link
/** @param {string} html @param {string} lang @param {string[]} pagePaths */
export function localiseLinks(html, lang, pagePaths) {
    if (lang === 'en') return html;
    return html.replace(/<a\b[^>]*>/g, tag => /\shreflang="/.test(tag) ? tag
        : tag.replace(/(\shref=")(\/[^"]*)"/, (_, open, href) => `${open}${localHref(href, lang, pagePaths)}"`));
}
