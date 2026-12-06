import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { fareValues } from './fares.js';

// Languages: every page exists in English at its plain path and in Greek
// under /el, and is rendered on the server in its language (browsers get it
// ready to show and never translate anything). Views write their text with
// {{t "key"}} and {{#lang}} (server/pages/templates.js).

const VIEWS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'views');
// server/views/strings.json: the navigation's, the home page's, the menu's…
/** @type {import('../../types/pages.js').Strings} */
export const SHELL_STRINGS = JSON.parse(readFileSync(join(VIEWS_DIR, 'strings.json'), 'utf8'));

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

// → (lang, own) => the strings of a page in one language: the shell's
// (server/views/strings.json), every tool's name (for the navigation) and the
// page's own ({ en: {…}, el: {…} }), with English for any that aren't translated,
// and the prices they name from the Info page's fares filled in (withFares)
/**
 * @param {import('../../types/pages.js').Tool[]} tools
 * @returns {(lang: import('../../types/pages.js').Lang, own?: import('../../types/pages.js').Strings) => Record<string, string>}
 */
export function pageStrings(tools) {
    const names = toolNames(tools);
    /** @param {import('../../types/pages.js').Lang} lang @param {import('../../types/pages.js').Strings} own */
    const table = (lang, own) => ({ ...SHELL_STRINGS[lang], ...own[lang], ...names[lang] });
    return (lang, own = {}) => {
        const translated = Object.entries(table(lang, own)).filter(([, text]) => text !== undefined);
        return withFares({ ...table('en', own), ...Object.fromEntries(translated) }, tools, lang);
    };
}

/**
 * `strings` (in `lang`) with the prices they name ({airportFare}, fares.js
 * fareValues) filled in from the info tool's data.json "fares", so a price
 * said on another page is still typed once
 * @param {Record<string, string>} strings @param {import('../../types/pages.js').Tool[]} tools @param {string} lang
 * @returns {Record<string, string>}
 */
export function withFares(strings, tools, lang) {
    const fares = tools.find(tool => tool.id === 'info')?.data.fares;
    if (!fares) return strings;
    /** @type {Record<string, string | number>} */
    const values = fareValues(fares, lang);
    /** @param {string} text */
    const fill = text => text.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
    return Object.fromEntries(Object.entries(strings).map(([key, text]) => [key, fill(text)]));
}

// Every tool's name, short name and description, as strings ({ en, el }):
// tool.<id>.title, tool.<id>.short, tool.<id>.description; and, for the
// tools that have them, its title and description in search results:
// tool.<id>.page-title, tool.<id>.page-description
/** @param {import('../../types/pages.js').Tool[]} tools @returns {import('../../types/pages.js').Strings} */
export function toolNames(tools) {
    return Object.fromEntries(LANGS.map(lang => [lang, Object.fromEntries(tools.flatMap(tool => [
        [`tool.${tool.id}.title`, tool.title[lang]],
        [`tool.${tool.id}.short`, (tool.shortTitle ?? tool.title)[lang]],
        ...(tool.description ? [[`tool.${tool.id}.description`, tool.description[lang]]] : []),
        ...(tool.pageTitle ? [[`tool.${tool.id}.page-title`, tool.pageTitle[lang]]] : []),
        ...(tool.pageDescription ? [[`tool.${tool.id}.page-description`, tool.pageDescription[lang]]] : []),
    ]))]));
}

// Tables of strings ({ en, el }) as one, the later ones winning
/** @param {...import('../../types/pages.js').Strings} tables @returns {import('../../types/pages.js').Strings} */
export const mergeStrings = (...tables) => Object.fromEntries(LANGS.map(lang => [lang, Object.assign({}, ...tables.map(t => t[lang]))]));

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
