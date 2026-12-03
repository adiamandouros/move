// The pages: the tools (tools/<id>/) and the list in server/pages/registry.js.
// Only for checking (npm run typecheck) and editor hints.

import type { Names } from './data.js';
import type { Html } from '../public/js/core/html.js';

export type Lang = 'en' | 'el';

/** Strings by language: { en: { key: text }, el: { … } } */
export interface Strings {
    en?: Record<string, string>;
    el?: Record<string, string>;
}

/** Gives the page's string for a key, in its language */
export type StringGetter = (key: string) => string;

/** A tool's data.json: the values its page.hbs gets, typed where the server reads them too */
export interface ToolData {
    /** With "rail" in tool.json: the trains whose times its rows get (server/pages/last-trains.js) */
    lastTrains?: { table: Asked[]; facts: Record<string, Asked> };
    /** The fares its page shows as prices (server/pages/fares.js) */
    fares?: import('../server/pages/fares.js').Fares;
    /** The suburban railway's trains to a station its page names, from trains.json (server/pages/airport-railway.js) */
    airportRailway?: { to: string; from: string[] };
    /** When each section's facts were last checked, by its heading ({{> checked}}, /admin/diagnostics) */
    checked?: Record<string, { date: string }>;
    [key: string]: unknown;
}

type Asked = import('../server/pages/last-trains.js').Asked;

/** A tools/<id>/ folder, as loadTools reads it (see tools/README.md) */
export interface Tool {
    id: string;
    path: string;
    order: number;
    icon: string;
    title: Names;
    shortTitle?: Names;
    description?: Names;
    /** Its title in search results and the browser's tab, if not its title (tool.<id>.page-title) */
    pageTitle?: Names;
    /** Its description in search results, if not its description (tool.<id>.page-description) */
    pageDescription?: Names;
    offline: boolean;
    scripts: string[];
    precache: string[];
    ad?: string;
    /** Drawn from rail.json too: its data.json "lastTrains" rows get their times (server/pages/last-trains.js) */
    rail?: boolean;
    /** Fetches the Trip page's buses.json in the background (/js/core/ready-buses.js) */
    readyBuses?: boolean;
    /** The other tools whose strings its page and scripts use too */
    borrows?: string[];
    /** Full path of page.hbs, its view (server/pages/templates.js) */
    view: string;
    /** strings.json */
    strings: Strings;
    /** data.json: the values its page.hbs gets ({} without one) */
    data: ToolData;
    /** Full path of client/ */
    clientDir: string;
}

/** An entry in sitePages (registry.js) */
export interface Page {
    /** The English address; pages without one (the 404) get it when rendered */
    path?: string;
    /** Strings key of the title */
    title: string;
    /** Strings key of the description in search results */
    description?: string;
    /** The values for {name} placeholders in its title and description */
    values?: (lang: Lang) => Record<string, string>;
    /** false keeps it out of search results and the sitemap */
    index?: boolean;
    /** The HTML inside <main>, from its view; strings: the page's, for {{t}} */
    content: (lang: Lang, strings: Record<string, string>) => string;
    /** Its content without what changes by itself every day (the suburban stations' rows by date), for the sitemap's dates (page-dates.js, decision 85); without it, content */
    steadyContent?: (lang: Lang, strings: Record<string, string>) => string;
    strings?: Strings;
    scripts?: string[];
    /** Its schema.org data, for <head> (seo.js) */
    structuredData?: (lang: Lang, s: StringGetter) => object | null;
    /** The tool whose navigation entry is highlighted */
    active?: string;
    /** Where it has an ad slot (server/ads.js) */
    ad?: string;
    /** Drawn from rail.json, so drawn again when that changes */
    rail?: boolean;
    /** Fetches the Trip page's buses.json in the background (/js/core/ready-buses.js, decision 39) */
    readyBuses?: boolean;
}

/** What render() (server/pages/layout.js) takes */
export interface RenderOptions {
    lang?: Lang;
    path?: string | null;
    index?: boolean;
    title: string;
    description?: string;
    /** The HTML inside <main>: a string, or built with html`` */
    content: string | Html;
    strings?: Strings;
    scripts?: string[];
    /** schema.org data for <head> (seo.js) */
    structuredData?: object | null;
    /** More stylesheets (the admin pages') */
    styles?: string[];
    active?: string | null;
    ad?: string | null;
}
