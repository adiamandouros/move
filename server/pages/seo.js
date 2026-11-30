import { LANGS, localPath } from './i18n.js';

// What search engines and link previews see: meta tags, structured data,
// robots.txt and the sitemap.

const LOCALES = { en: 'en_US', el: 'el_GR' };

// What search engines and link previews are told about a page, as data for
// the layout's <head> (server/views/partials/meta.hbs). Pages that aren't
// indexed (the 404, /offline, the admin pages) are kept out of search
// results. path is the English one; title is the full one (fullTitle in
// layout.js); imageAlt describes the share image in the page's language;
// origin is the public address (SITE_URL), without which the tags that need
// it are left out.
/**
 * @param {{ path: string | null, index: boolean, lang: import('../../types/pages.js').Lang, title: string,
 *   description: string, imageAlt?: string, origin?: string }} page
 */
export function pageMeta({ path, index, lang, title, description, imageAlt = '', origin = '' }) {
    if (!path || !index) return { index: false };
    const url = origin && origin + localPath(path, lang);
    return {
        index: true,
        title,
        description,
        url,
        // The same page in each language; English is the default for everyone else
        alternates: url ? [
            ...LANGS.map(l => ({ lang: l, href: origin + localPath(path, l) })),
            { lang: 'x-default', href: origin + path },
        ] : [],
        locale: LOCALES[lang],
        otherLocales: LANGS.filter(l => l !== lang).map(l => LOCALES[l]),
        image: origin && `${origin}/icon/og-image.png`,
        imageAlt,
    };
}

// Structured data (schema.org) for the home page, which the layout writes
// into <head>: the site's name, so search results name it Wayhop rather than
// its address (only with the public address, which it needs), and Wayhop as
// a free web app
/** @param {string} description @param {string} lang */
export function appData(description, lang, origin = '') {
    return {
        '@context': 'https://schema.org',
        '@graph': [
            ...(origin ? [{ '@type': 'WebSite', name: 'Wayhop', alternateName: new URL(origin).hostname, url: `${origin}/` }] : []),
            {
                '@type': 'WebApplication',
                name: 'Wayhop',
                description,
                ...(origin && { url: origin + localPath('/', lang) }),
                applicationCategory: 'TravelApplication',
                operatingSystem: 'Any',
                inLanguage: ['en', 'el'],
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
            },
        ],
    };
}

/** @param {string} origin */
export function robotsTxt(origin) {
    return `User-agent: *\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`;
}

// Every indexed page in each language, each listing all its languages, and
// the day it last changed where that's known (lastmod: page-dates.js)
/** @param {string} origin @param {string[]} paths @param {(path: string) => string | undefined} [lastmod] */
export function sitemapXml(origin, paths, lastmod = () => undefined) {
    /** @param {string} path */
    const alternates = path => [...LANGS.map(lang => [lang, localPath(path, lang)]), ['x-default', path]]
        .map(([lang, p]) => `        <xhtml:link rel="alternate" hreflang="${lang}" href="${origin}${p}"/>`).join('\n');
    const urls = paths.flatMap(path => LANGS.map(lang => {
        const local = localPath(path, lang);
        const date = lastmod(local);
        return `    <url>\n        <loc>${origin}${local}</loc>\n${date ? `        <lastmod>${date}</lastmod>\n` : ''}${alternates(path)}\n    </url>`;
    })).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`;
}
