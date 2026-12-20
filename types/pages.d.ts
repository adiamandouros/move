// The pages: the tools (tools/<id>/) and the list, both in server/pages/registry.js.
// Only for checking (npm run typecheck) and editor hints.

import type { Html } from '../public/js/core/html.js';

export type Lang = 'en' | 'el';

/** Gives the page's string for a key, in its language */
export type StringGetter = (key: string) => string;

/** tools/info/data.json: the facts the Info page's view shows, typed where the server reads them too (INFO in registry.js) */
export interface InfoData {
    /** The trains whose times its rows get (server/pages/last-trains.js) */
    lastTrains: { table: Asked[]; facts: Record<string, Asked> };
    /** The fares its page shows as prices (server/pages/fares.js) */
    fares: import('../server/pages/fares.js').Fares;
    /** The suburban railway's trains to a station its page names, from trains.json (server/pages/airport-railway.js) */
    airportRailway: { to: string; from: string[] };
    /** When each section's facts were last checked, by its heading ({{> checked}}, /admin/diagnostics) */
    checked: Record<string, { date: string }>;
    [key: string]: unknown;
}

type Asked = import('../server/pages/last-trains.js').Asked;

/** A tool: a page in the navigation, tools/<id>/ (TOOLS in registry.js, tools/README.md) */
export interface Tool {
    id: string;
    /** /<id> */
    path: string;
    icon: string;
    /** Kept for offline use (sw.js) */
    offline: boolean;
    /** The other tools whose browser files it uses, cached with its own */
    cached: string[];
    /** Data URLs to cache for offline use */
    precache: string[];
    /** The strings its scripts use, by the start of their keys */
    send: string[];
    ad?: string;
    /** Fetches the Trip page's buses.json in the background (/js/core/ready-buses.js) */
    readyBuses?: boolean;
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
    /** The strings its scripts use, by the start of their keys ('trip' sends trip.*) */
    send?: string[];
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
    /** The strings its scripts use, by the start of their keys */
    send?: string[];
    scripts?: string[];
    /** schema.org data for <head> (seo.js) */
    structuredData?: object | null;
    /** More stylesheets (the admin pages') */
    styles?: string[];
    active?: string | null;
    ad?: string | null;
}
