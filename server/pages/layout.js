import { html } from '../../public/js/core/html.js';
import { STATION_PAGES } from '../../public/js/core/metro.js';
import { PAGE_TRANSITION_SCRIPT, PAGE_TRANSITION_STYLE } from '../../public/js/core/page-transition.js';
import { FIRST_PAINT_SCRIPT } from '../../public/js/core/theme.js';
import { adUnit } from '../ads.js';
import { FONTS, importMap, versioned } from './assets.js';
import { LANGS, localiseLinks, localPath, otherLang } from './i18n.js';
import { STRINGS, TOOLS } from './registry.js';
import { pageMeta } from './seo.js';
import { view } from './templates.js';

// The layouts around the pages' content: the site's (server/views/layout.hbs:
// the navigation, the language link and the menu) and the admin pages'
// (admin/layout.hbs: no navigation). Both share the head
// (server/views/partials/head.hbs).

// The pages about the site: on phones in the menu, on wider screens near the
// bottom of the sidebar, above the language button
// The pages in the menu: the metro stations (from Home's tiles until
// decision 81), then those about the site
const SITE_PAGES = [{ href: STATION_PAGES.metro, iconName: 'stations', textKey: 'menu.stations' },
    ...[{ name: 'about', iconName: 'info' }, { name: 'privacy', iconName: 'private' }, { name: 'terms', iconName: 'terms' }, { name: 'contact', iconName: 'email' }]
        .map(({ name, iconName }) => ({ href: `/${name}`, iconName, textKey: `menu.${name}` }))];

// A page's title in the browser's tab and in search results: with
// " - Wayhop" after it, unless it already names Wayhop ("About Wayhop: …")
/** @param {string} title */
export const fullTitle = title => /\bWayhop\b/.test(title) ? title : `${title} - Wayhop`;

// Each language's name in its own language, as is usual for language links
const LANGUAGE_NAMES = { en: 'English', el: 'Ελληνικά' };
const LANGUAGE_LABELS = { en: 'EN', el: 'ΕΛ' };

// The shared strings scripts use (public/js/core/: the toast, the
// announcements, the location, the favourites' star, the lifts out of
// service): a page sends the browser these and those its `send` names, not
// all the ones its view used (test/strings-sent.test.js)
export const BROWSER_SHARED = /^(shell|announcements|location|favourites|lifts)\./;

// → render(page): a page as HTML, in the layout and in its language.
// layoutFile: the site's layout, or the admin pages'.
// pagePaths: the pages that exist in both languages, for links in the page's
// language (see localiseLinks in i18n.js). Page fields:
//   lang         'en' or 'el'
//   path         the page's English path, for the link to it in the other
//                language; pages without one (the admin pages) are English only
//   index        false keeps it out of search results; description is for
//                the pages that are in them
//   title        in the page's language, without " - Wayhop" (fullTitle adds it)
//   active       the tool whose navigation entry is highlighted
//   content      the HTML inside <main> (a string, or built with html``)
//   send         the strings its scripts use, by the start of their keys
//   scripts      browser modules to load
//   structuredData  schema.org data for <head> (seo.js), or null
//   styles       more stylesheets (the admin pages')
//   ad           where it has an ad slot (server/ads.js)
/**
 * @param {string[]} pagePaths
 * @param {import('../../types/config.js').Config} config the public address and AdSense
 * @param {string} [layoutFile]
 * @returns {(page: import('../../types/pages.js').RenderOptions) => string}
 */
export function createRenderer(pagePaths, config, layoutFile = 'server/views/layout.hbs') {
    const layout = view(layoutFile);
    const imports = importMap(TOOLS.map(t => t.id));

    return ({ lang = 'en', active = null, title, path = null, index = true, description = '', content: view, send = [], scripts = [], structuredData = null, styles = [], ad = null }) => {
        // Built with html`` (the station pages) or by a view
        const content = String(view);
        const strings = STRINGS[lang];
        const sent = Object.fromEntries(Object.entries(strings).filter(([key]) => BROWSER_SHARED.test(key) || send.includes(key.split('.')[0])));
        const unit = adUnit(config.adsense, ad);
        // /js/core/ads.js loads AdSense for the ad slot, and for the privacy
        // page's ad choices button
        if (unit || content.includes('id="ad-choices"')) scripts = [...scripts, '/js/core/ads.js'];
        const other = path ? otherLang(lang) : null;
        const page = layout({
            lang,
            themeScript: FIRST_PAINT_SCRIPT,
            transitionScript: PAGE_TRANSITION_SCRIPT,
            transitionStyle: PAGE_TRANSITION_STYLE,
            // For icon() in the browser (public/js/core/html.js); built with
            // html``, so Handlebars keeps the = of its ?v= as it is
            icons: html`${versioned('/icons.svg')}`,
            // This page in the other language
            other: other && path && { lang: other, path: localPath(path, other), name: LANGUAGE_NAMES[other] },
            languages: LANGS.map(l => ({ label: LANGUAGE_LABELS[l], active: l === lang })),
            suggestion: other && { text: STRINGS[other]['language.suggest'], close: STRINGS[other]['language.close'] },
            title: fullTitle(title),
            // Both alphabets: English pages have Greek too (the «ΕΛ» language link)
            fonts: Object.values(FONTS),
            // The installed app opens in the language it was installed in
            manifest: localPath('/manifest.webmanifest', lang),
            seo: pageMeta({ path, index, lang, title: fullTitle(title), description, imageAlt: strings['share.image-alt'], origin: config.siteUrl }),
            adsenseClient: config.adsense.client ?? null,
            structuredData,
            styles,
            importMap: imports,
            home: active === 'home',
            // A short name cut to fit the bottom bar ("Πληροφ.") is only seen:
            // the whole title is heard
            tools: TOOLS.map(tool => ({
                id: tool.id, path: tool.path, iconName: tool.icon, active: tool.id === active,
                titleKey: `tool.${tool.id}.title`, shortKey: `tool.${tool.id}.short`, cut: strings[`tool.${tool.id}.short`].endsWith('.'),
            })),
            siteLinks: SITE_PAGES,
            content,
            ad: unit,
            // The strings its scripts use (/js/core/i18n.js)
            strings: sent,
            // (versioned with the other links below)
            scripts,
        }, { lang, strings });
        // Links to stylesheets, scripts and icons, in the layout and the page,
        // at this deploy's version (assets.js); links to the pages in the page's language
        return localiseLinks(page, lang, pagePaths).replace(/(href|src)="(\/[^"]+)"/g, (_, name, url) => `${name}="${versioned(url)}"`);
    };
}
