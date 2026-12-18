import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import express from 'express';
import { loadConfig } from '../server/config.js';
import { localPath } from '../server/pages/i18n.js';
import { createPages, renderPages } from '../server/pages/index.js';
import { loadTools, sitePages } from '../server/pages/registry.js';
import { athensDate } from '../tools/subway/client/network.js';
import { listen } from './support/listen.js';

// What search engines and link previews see: meta tags, the Greek pages under
// /el, robots.txt and the sitemap

const config = loadConfig({ SITE_URL: 'https://move.example/' });
const tools = loadTools();
const { pages, indexed, notFound, renderAdmin } = renderPages(tools, config);

const head = html => html.match(/<head>([\s\S]*?)<\/head>/)[1];
const meta = (html, attr, name) => head(html).match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)">`))?.[1];
const canonical = html => head(html).match(/<link rel="canonical" href="([^"]*)">/)?.[1];

let server;
let base;
before(async () => {
    const app = express();
    const served = createPages(tools, { config });
    app.use(served.router);
    app.use(served.notFound);
    server = await listen(app);
    base = server.url;
});
after(() => server.close());

test('the home page, every tool and the about, privacy, terms and contact pages are indexed', () => {
    assert.deepEqual(indexed, ['/', ...tools.map(t => t.path), '/about', '/privacy', '/terms', '/contact']);
});

test('the about, privacy, terms and contact pages are written in each language and linked from every page', async () => {
    for (const name of ['about', 'privacy', 'terms', 'contact']) {
        assert.match(pages[`/${name}`], /<html lang="en"/);
        assert.match(pages[`/el/${name}`], /<html lang="el"/);
    }
    assert.match(pages['/privacy'], /<h1>Privacy<\/h1>[\s\S]*Last updated: 7 December 2026/);
    assert.match(pages['/privacy'], /The addresses and places you search for/);
    assert.match(pages['/el/privacy'], /Οι διευθύνσεις και τα μέρη που αναζητάτε/);
    // A place in a link to the Trip page reaches the server with the page (decision 88)
    assert.match(pages['/privacy'], /<strong>A place in a link to the Trip page\.<\/strong>[^<]*so it reaches our server, and the web server's logs, with the page/);
    assert.match(pages['/el/privacy'], /<strong>Ένα μέρος σε σύνδεσμο προς τη σελίδα Σχεδιασμός διαδρομής\.<\/strong>[^<]*φτάνει στον διακομιστή μας, και στα αρχεία καταγραφής, μαζί με τη σελίδα/);
    assert.match(pages['/privacy'], /The last three metro stations you picked/);
    assert.match(pages['/privacy'], /The metro stations, bus stops and bus lines you starred as favourites/);
    assert.match(pages['/privacy'], /nearby stops, and the stops you starred, by their number/);
    assert.match(pages['/el/privacy'], /Οι σταθμοί μετρό, οι στάσεις και οι γραμμές λεωφορείων που σημειώσατε ως αγαπημένα/);
    assert.match(pages['/el/privacy'], /<h1>Απόρρητο<\/h1>[\s\S]*Τελευταία ενημέρωση: 7 Δεκεμβρίου 2026/);
    assert.match(pages['/el/privacy'], /Οι τρεις τελευταίοι σταθμοί μετρό που επιλέξατε/);
    // A closed legend stays closed (/js/core/metro.js)
    assert.match(pages['/privacy'], /Whether you closed the explanation of what the train shows/);
    assert.match(pages['/el/privacy'], /Αν κλείσατε την εξήγηση για το τι δείχνει το τρένο/);
    // Everything else kept on the device: remember.js, the Trip page's kept.js, install.js, location.js
    assert.match(pages['/privacy'], /<strong>Where you left each tool<\/strong> \(the stations or the bus stop you were looking at\), while the tab or app stays open/);
    assert.match(pages['/privacy'], /<strong>The trip you set on the Trip page<\/strong> \(the places you picked for its start and end\), for 3 hours after you last changed it or it last followed your ride, even if the tab or app is closed/);
    assert.match(pages['/privacy'], /it also keeps the lines and stops you're taking, where they were planned from and where you last were on them/);
    assert.match(pages['/el/privacy'], /<strong>Η διαδρομή που ορίσατε στη σελίδα Σχεδιασμός διαδρομής<\/strong>[^<]*για 3 ώρες από την τελευταία φορά που την αλλάξατε ή που ακολούθησε τη διαδρομή σας, ακόμη κι αν κλείσει η καρτέλα ή η εφαρμογή/);
    assert.match(pages['/el/privacy'], /κρατά επίσης τις γραμμές και τις στάσεις που παίρνετε/);
    assert.match(pages['/privacy'], /<strong>Whether you closed the offer to install the app<\/strong> with "Not now"/);
    assert.match(pages['/privacy'], /Wayhop also notes that you allowed it, so the next page doesn't have to ask first\./);
    assert.match(pages['/el/privacy'], /<strong>Πού αφήσατε κάθε εργαλείο<\/strong>/);
    assert.match(pages['/el/privacy'], /<strong>Αν κλείσατε την πρόταση εγκατάστασης της εφαρμογής<\/strong> με «Όχι τώρα»/);
    assert.match(pages['/el/privacy'], /Το Wayhop σημειώνει επίσης ότι το επιτρέψατε/);
    // The pages opened, counted by browser language (server/pages/index.js)
    assert.match(pages['/privacy'], /<strong>The language your browser prefers, as a count\.<\/strong>[^<]*Only the daily totals are kept/);
    assert.match(pages['/el/privacy'], /<strong>Η γλώσσα που προτιμά ο browser σας, ως αριθμός\.<\/strong>[^<]*Κρατιούνται μόνο τα σύνολα ανά ημέρα/);
    assert.match(pages['/el/privacy'], /δεν χρησιμοποιεί cookies και δεν σας παρακολουθεί\. Μετρά μόνο πόσες σελίδες ανοίγουν σε κάθε γλώσσα browser/);
    assert.doesNotMatch(pages['/privacy'].replace(/<script type="application\/json" id="strings">.*?<\/script>/s, ''), /analytics/);
    // Times measured by riders (decision 84): said in both languages, the
    // answer kept on the device with its switch, the IP address kept an hour
    // after sending, and the switch's script
    assert.match(pages['/privacy'], /in each browser language, nothing about who opened them, and, if you say yes, how long metro and tram trains took between stops, with nothing that says whose ride it was\./);
    assert.match(pages['/el/privacy'], /τίποτα για το ποιος τις άνοιξε, και, αν συμφωνήσετε, πόση ώρα έκαναν το μετρό και το τραμ από στάση σε στάση/);
    assert.match(pages['/privacy'], /<li id="rider-times"><strong>How long your metro and tram rides took, only if you said yes\.<\/strong>[^<]*the hour \(no minutes\)[^<]*<p[^>]*>Everything is sent in one go, at a random moment 0 to 15 minutes after the ride ends[^<]*Weeks older than 8 are dropped\./);
    assert.match(pages['/el/privacy'], /<li id="rider-times"><strong>Πόση ώρα κράτησαν οι διαδρομές σας με μετρό και τραμ, μόνο αν το δεχτήκατε\.<\/strong>/);
    assert.match(pages['/privacy'], /<strong>Your answer about sending your metro and tram times,<\/strong>[^<]*You can change it here or on the Trip page\.\s*<div id="rider-times-choice" class="form-check form-switch mode-switch" hidden>[\s\S]*?<label class="form-check-label" for="rider-times-send">Send my metro and tram times<\/label>/);
    assert.match(pages['/el/privacy'], /<label class="form-check-label" for="rider-times-send">Αποστολή των χρόνων μου στο μετρό και στο τραμ<\/label>/);
    assert.match(pages['/privacy'], /<strong>Your IP address, for one minute<\/strong> \(an hour, after sending metro and tram times\)/);
    assert.match(pages['/el/privacy'], /<strong>Η διεύθυνση IP σας, για ένα λεπτό<\/strong> \(μία ώρα, αφού στείλετε χρόνους στο μετρό και στο τραμ\)/);
    assert.match(pages['/privacy'], /src="\/js\/core\/rider-choice\.js\?v=/);
    assert.doesNotMatch(pages['/terms'], /src="\/js\/core\/rider-choice\.js/);
    // The terms: given as it is, with its own date, and the about page links to them
    assert.match(pages['/terms'], /<h1>Terms of use<\/h1>[\s\S]*Last updated: 29 October 2026[\s\S]*<strong>In short:<\/strong> Wayhop is free and given as it is\./);
    assert.match(pages['/el/terms'], /<h1>Όροι χρήσης<\/h1>[\s\S]*Τελευταία ενημέρωση: 29 Οκτωβρίου 2026[\s\S]*παρέχεται ως έχει\./);
    assert.match(pages['/terms'], /<meta name="description" content="Wayhop is free and given as it is:/);
    // STASY's lift page in the page's language, as the lift notices link to it
    assert.match(pages['/terms'], /<a href="https:\/\/www\.stasy\.gr\/en\/[^"]+" target="_blank" rel="noopener">STASY's elevator page</);
    assert.match(pages['/el/terms'], /<a href="https:\/\/www\.stasy\.gr\/elevators\/" target="_blank" rel="noopener">σελίδα ανελκυστήρων της ΣΤΑΣΥ</);
    assert.match(pages['/el/terms'], /<a href="\/el\/about">Σχετικά<\/a>/);
    assert.match(pages['/about'], /The <a href="\/terms">terms of use<\/a> say more\./);
    assert.match(pages['/el/about'], /Περισσότερα στους <a href="\/el\/terms">όρους χρήσης<\/a>\./);
    // No hosting details: who hosts the site and where is nothing a visitor needs
    for (const name of ['about', 'privacy', 'terms', 'contact']) {
        assert.doesNotMatch(pages[`/${name}`] + pages[`/el/${name}`], /Mediahost|cPanel/i);
    }
    // Every page links to them: in the sidebar, and in the menu on phones
    for (const path of ['/', '/el', '/subway', '/el/info', '/about']) {
        const prefix = path.startsWith('/el') ? '/el' : '';
        const side = pages[path].match(/<div class="side-links">[\s\S]*?<\/div>/)[0];
        const menu = pages[path].match(/<nav id="site-menu"[\s\S]*?<\/nav>/)[0];
        for (const name of ['about', 'privacy', 'terms', 'contact']) {
            assert.ok(side.includes(`href="${prefix}/${name}"`), `${path}: sidebar links to ${name}`);
            assert.ok(menu.includes(`href="${prefix}/${name}"`), `${path}: menu links to ${name}`);
        }
    }
    assert.match(pages['/el'], /href="\/el\/privacy" class="site-menu-link"><svg[^>]*>[\s\S]*?<\/svg><span>Απόρρητο</);
    // No footer: the menu replaced it
    assert.doesNotMatch(pages['/'] + pages['/subway'], /<footer/);
    // The about page doesn't repeat them
    assert.doesNotMatch(pages['/about'] + pages['/el/about'], /prose-links/);
});

test('Greek text names a tool\'s page by its title, never its tab\'s short name, so a rename reaches every mention', () => {
    // The rider's call, 6 Dec 2026: «σελίδα Σχεδιασμός διαδρομής», not «σελίδα Διαδρομή»
    const greek = Object.entries(pages).filter(([path]) => path === '/el' || path.startsWith('/el/'));
    assert.ok(greek.length > 0);
    for (const tool of tools.filter(t => t.shortTitle && t.shortTitle.el !== t.title.el)) {
        const byShortName = new RegExp(`σελίδ(α|ας|ες) (\\p{L}+, )*«?${tool.shortTitle.el.replace('.', '\\.')}(?!\\p{L})`, 'u');
        for (const [path, html] of greek) assert.doesNotMatch(html, byShortName, `${path} names the ${tool.id} page «${tool.shortTitle.el}»: use «${tool.title.el}»`);
    }
    assert.match(pages['/el/privacy'], /στη σελίδα Σχεδιασμός διαδρομής/);
});

test('the about pages name every page that works offline: in English as the bottom bar does, in Greek by its title', () => {
    const offline = tools.filter(tool => tool.offline);
    assert.ok(offline.length > 1);
    const sentence = path => pages[path].split('</p>').find(p => /without a connection|χωρίς σύνδεση/.test(p)) ?? '';
    for (const tool of offline) {
        assert.ok(sentence('/about').includes((tool.shortTitle ?? tool.title).en), `/about: ${tool.id}`);
        assert.ok(sentence('/el/about').includes(tool.title.el), `/el/about: ${tool.id}`);
    }
});

test('the about pages credit the author with a link to their GitHub profile', () => {
    const { pages } = renderPages(tools, loadConfig({}));
    assert.match(pages['/about'], /Created by <a [^>]*href="https:\/\/github\.com\/adiamandouros"[^>]*>adiamandouros/);
    assert.match(pages['/el/about'], /Δημιουργός: <a [^>]*href="https:\/\/github\.com\/adiamandouros"[^>]*>adiamandouros/);
});

test('the contact page shows CONTACT_EMAIL, and leaves it out when unset', () => {
    assert.match(renderPages(tools, loadConfig({ CONTACT_EMAIL: 'hello@wayhop.example' })).pages['/contact'], /Email: <a href="mailto:hello@wayhop\.example">hello@wayhop\.example<\/a>/);
    const html = renderPages(tools, loadConfig({})).pages['/el/contact'];
    assert.doesNotMatch(html, /mailto:/);
    assert.match(html, /github\.com\/adiamandouros\/move\/issues/);
});

const alternates = html => Object.fromEntries([...head(html).matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(m => m.slice(1)));

for (const path of indexed.flatMap(p => [p, localPath(p, 'el')])) {
    test(`${path}: has a description, canonical URL and link preview`, () => {
        const html = pages[path];
        assert.ok(meta(html, 'name', 'description')?.length > 20, 'description');
        assert.equal(canonical(html), `https://move.example${path}`);
        assert.equal(meta(html, 'property', 'og:url'), `https://move.example${path}`);
        assert.equal(meta(html, 'property', 'og:title'), html.match(/<title>(.*?)<\/title>/)[1]);
        assert.equal(meta(html, 'property', 'og:image'), 'https://move.example/icon/og-image.png');
        assert.equal(meta(html, 'name', 'twitter:card'), 'summary_large_image');
        assert.equal(meta(html, 'name', 'robots'), undefined);
    });
}

test('pages that aren\'t for search results are noindex', () => {
    for (const html of [pages['/offline'], pages['/el/offline'], notFound('/nope'), notFound('/el/nope'), renderAdmin({ title: 'Admin', content: '' })]) {
        assert.equal(meta(html, 'name', 'robots'), 'noindex');
        assert.equal(canonical(html), undefined);
        assert.equal(meta(html, 'name', 'description'), undefined);
    }
});

for (const path of indexed) {
    test(`${path}: the English and Greek pages point at each other`, () => {
        const expected = { en: `https://move.example${path}`, el: `https://move.example${localPath(path, 'el')}`, 'x-default': `https://move.example${path}` };
        assert.deepEqual(alternates(pages[path]), expected);
        assert.deepEqual(alternates(pages[localPath(path, 'el')]), expected);
    });
}

// <a> tags, without the language links
const pageLinks = html => (html.match(/<a\b[^>]*>/g) ?? []).filter(a => !/\shreflang="/.test(a)).join('\n');

test('Greek pages are in Greek before any script runs', () => {
    const html = pages['/el/subway'];
    assert.match(html, /<html lang="el"/);
    assert.equal(html.match(/<title>(.*?)<\/title>/)[1], 'Μετρό, τραμ και Προαστιακός Αθήνας: διαδρομές - Wayhop');
    assert.equal(meta(html, 'name', 'description'), tools.find(t => t.id === 'subway').pageDescription.el);
    assert.equal(meta(html, 'property', 'og:locale'), 'el_GR');
    assert.match(html, /class="skip-link">Μετάβαση στο περιεχόμενο</);
    assert.match(html, /<nav id="side-nav"[^>]*aria-label="Κύρια πλοήγηση"/);
    // Links to pages stay in Greek; other links don't change
    assert.match(html, /href="\/el"[^>]*>.*?wayhop</);
    assert.match(html, /href="\/el\/buses"/);
    assert.doesNotMatch(pageLinks(html), /href="\/(subway|buses|info)"/);
    assert.match(html, /<link rel="manifest" href="\/el\/manifest\.webmanifest">/);
    assert.match(html, /href="\/icon\/favicon\.svg"/);
    // The strings its scripts use are Greek only
    const strings = JSON.parse(html.match(/<script type="application\/json" id="strings">(.*?)<\/script>/)[1]);
    assert.equal(strings['shell.skip'], 'Μετάβαση στο περιεχόμενο');
    assert.equal(strings['subway.legend'], 'Τι δείχνει το τρένο');
});

test('English pages are in English, with English links', () => {
    assert.match(pages['/subway'], /<html lang="en"/);
    assert.match(pages['/subway'], /class="skip-link">Skip to content</);
    assert.match(pages['/subway'], /<nav id="bottom-nav"[^>]*aria-label="Main navigation"/);
    assert.doesNotMatch(pageLinks(pages['/subway']), /href="\/el/);
});

test('every page links to itself in the other language: sidebar, menu and a suggestion', () => {
    const languageLinks = html => html.match(/<a href="[^"]*" hreflang="[^"]*"[^>]*>[\s\S]*?<\/a>/g) ?? [];
    for (const [path, other, lang, name, suggest] of [
        ['/subway', '/el/subway', 'el', 'Ελληνικά', 'Διαβάστε το Wayhop στα ελληνικά'],
        ['/el/subway', '/subway', 'en', 'English', 'Read Wayhop in English'],
        ['/', '/el', 'el', 'Ελληνικά', 'Διαβάστε το Wayhop στα ελληνικά'],
        ['/el', '/', 'en', 'English', 'Read Wayhop in English'],
    ]) {
        const [side, menu, suggestion] = ['lang-toggle-btn', 'menu-language', 'lang-suggest'].map(cls =>
            pages[path].match(new RegExp(`<(a|div)\\b[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*>[\\s\\S]*?</\\1>`))?.[0]);
        assert.equal(languageLinks(pages[path]).length, 3, `${path}: three language links`);
        for (const link of [side, menu]) assert.ok(link?.startsWith(`<a href="${other}" hreflang="${lang}"`), link);
        // Named in its own language; in the sidebar EN / ΕΛ is for sighted users, in the menu the name shows
        assert.match(side, new RegExp(`<span class="sr-only" lang="${lang}">${name}</span>`));
        assert.match(menu, new RegExp(`lang="${lang}" class="site-menu-link menu-language">.*<span>${name}</span></a>`));
        // The suggestion is hidden until shell.js offers it, in the other language
        assert.match(suggestion, new RegExp(`^<div class="lang-suggest" lang="${lang}" hidden>`));
        assert.ok(suggestion.includes(`hreflang="${lang}">${suggest}</a>`), suggestion);
    }
    // The bottom bar (phones) starts with the home page, highlighted there
    const bottom = html => html.match(/<nav id="bottom-nav"[\s\S]*?<\/nav>/)[0];
    assert.match(bottom(pages['/']), /^<nav[^>]*>\s*<a href="\/" class="nav-btn [^"]*active" aria-current="page"><svg class="logo nav-logo"/);
    assert.match(bottom(pages['/el/subway']), /<a href="\/el" class="nav-btn [^"]*py-2"><svg class="logo nav-logo" width="33" height="24" [^>]*aria-hidden="true"[^>]*>.*?<\/svg><span class="nav-label">Αρχική</s);
    assert.doesNotMatch(bottom(pages['/subway']), /hreflang/);
    // The current tab's icon is filled, the others outline (DESIGN.md)
    assert.match(bottom(pages['/subway']), /aria-current="page"><svg class="icon icon-nav"[^>]*><use href="[^"]*#metro-filled">/);
    assert.match(bottom(pages['/subway']), /data-tool="buses"[^>]*><svg class="icon icon-nav"[^>]*><use href="[^"]*#bus">/);
    // …and ends with the button that opens the menu: only the icon, named for screen readers
    assert.match(bottom(pages['/el/subway']), /<button type="button" class="nav-btn menu-btn [^"]*" popovertarget="site-menu" aria-label="Μενού"><svg class="icon icon-nav"[^>]*><use href="[^"]*#menu"><\/use><\/svg><\/button>\s*<\/nav>/);
    assert.match(pages['/subway'], /<nav id="site-menu" class="site-menu d-md-none" popover aria-label="Menu"/);
    // The 404 links to the same address in the other language; English-only pages have no language link
    assert.match(notFound('/el/nope'), /<a href="\/nope" hreflang="en"/);
    assert.doesNotMatch(renderAdmin({ title: 'Admin', content: '' }), /hreflang=/);
});

test('the admin pages have their own layout: the same head as every page, the page, and no navigation on any screen', () => {
    const admin = renderAdmin({ title: 'Station editor', content: '<p>The editor</p>', styles: ['/admin/assets/admin.css'], scripts: ['/admin/assets/editor.js'] });
    const head = html => html.match(/<head>([\s\S]*)<\/head>/)[1];
    assert.match(admin, /<title>Station editor - Wayhop<\/title>/);
    // The head is the shared one (server/views/partials/head.hbs): the colour mode before anything is drawn, the stylesheets
    assert.ok(head(admin).includes(head(pages['/offline']).match(/<script>try\{var l=[\s\S]*?<\/script>/)[0]));
    assert.match(head(admin), /<link rel="stylesheet" href="\/css\/style\.css[^"]*">[\s\S]*<link rel="stylesheet" href="\/admin\/assets\/admin\.css[^"]*">/);
    assert.match(admin, /<main>\s*<p>The editor<\/p>\s*<\/main>/);
    // The colour mode follows the phone's (admin/client/page.js), then the page's own scripts
    assert.match(admin, /<script type="module" src="\/admin\/assets\/page\.js[^"]*"><\/script>\s*<script type="module" src="\/admin\/assets\/editor\.js[^"]*"><\/script>/);
    // Announcements still reach screen readers (announce() in /js/core/html.js)
    assert.match(admin, /<div id="sr-announcer"/);
    // No sidebar, bottom nav or menu, and none of the site's scripts that go with them
    assert.doesNotMatch(admin, /<nav\b|popover|skip-link|src="[^"]*(shell|bootstrap\.min)\.js/);
});

test('the navigation and Home\'s "Where to?" mark their links to the tools, which go back to where each was left', () => {
    // (public/js/core/remember.js points them at it; other links, like the
    // station pages' "Plan from here", say where they go themselves)
    const toolLinks = html => [...html.matchAll(/<a href="([^"]*)" data-tool="([^"]*)"/g)].map(([, href, tool]) => `${tool} ${href}`);
    const nav = lang => tools.map(tool => `${tool.id} ${localPath(tool.path, lang)}`);
    assert.deepEqual(toolLinks(pages['/el/info']), [...nav('el'), ...nav('el')], 'sidebar and bottom bar');
    assert.deepEqual(toolLinks(pages['/']), [...nav('en'), 'trip /trip', ...nav('en')], 'and Home\'s "Where to?" (decision 81)');
    assert.equal(pages['/'].match(/<a href="[^"]*" data-tool=/g).length, pages['/'].match(/data-tool=/g).length);
    // The metro stations are in the menu, not a tool
    assert.match(pages['/info'], /<a href="\/subway\/stations" class="site-menu-link">/);
});

test('a saved choice of the other language opens the page in it before it shows', () => {
    const redirect = html => html.match(/<head>\s*<meta charset="UTF-8">\s*<meta name="viewport"[^>]*>\s*<script>([\s\S]*?)<\/script>/)?.[1];
    const html = page => page.match(/<html[^>]*>/)[0];
    // The same script everywhere (so the Content-Security-Policy allows it by one hash)…
    assert.match(redirect(pages['/subway']), /localStorage\.getItem\('language'\) === root\.dataset\.otherLang\) location\.replace\(root\.dataset\.otherPath \+ location\.search \+ location\.hash\)/);
    assert.equal(redirect(pages['/el/info']), redirect(pages['/subway']));
    assert.equal(redirect(notFound('/a/b')), redirect(pages['/subway']));
    // …reading which page is the other language's from <html>
    assert.match(html(pages['/subway']), / data-other-lang="el" data-other-path="\/el\/subway"/);
    assert.match(html(pages['/el/info']), / data-other-lang="en" data-other-path="\/info"/);
    assert.match(html(notFound('/a/b')), / data-other-path="\/el\/a\/b"/);
    // Pages without an address of their own (admin) have neither
    assert.equal(redirect(renderAdmin({ title: 'Admin', content: '' })), undefined);
    assert.doesNotMatch(html(renderAdmin({ title: 'Admin', content: '' })), /data-other/);
    // The address can't break out of its attribute
    assert.match(html(notFound('/"><script>x</script>')), /data-other-path="\/el\/&quot;&gt;&lt;script&gt;/);
});

test('text written in both languages keeps only the page\'s language', () => {
    // The tram rows of the closing times
    assert.match(pages['/info'], /<th scope="row">Syntagma<\/th>/);
    assert.match(pages['/el/info'], /<th scope="row">Σύνταγμα<\/th>/);
    assert.doesNotMatch(pages['/info'], /Πειραιάς|data-lang=/);
    assert.doesNotMatch(pages['/el/info'], /Piraeus|data-lang=/);
});

// (Every page is served in both languages, and a missing page under /el gets
// the Greek 404: server.test.js)
test('the Greek pages work offline', async () => {
    const sw = await (await fetch(`${base}/sw.js`)).text();
    for (const path of ['/el', '/el/offline', '/el/subway', '/el/info']) assert.ok(sw.includes(`"${path}"`), `${path} is precached`);
    assert.match(sw, /'\/el\/offline'/);
});

const structuredData = html => JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);

test('the home page names the site Wayhop, for search results, and describes it as a web app', () => {
    for (const path of ['/', '/el']) {
        const [site, app] = structuredData(pages[path])['@graph'];
        assert.deepEqual(site, { '@type': 'WebSite', name: 'Wayhop', alternateName: 'move.example', url: 'https://move.example/' });
        assert.equal(app['@type'], 'WebApplication');
        assert.equal(app.url, `https://move.example${path}`);
        assert.equal(app.offers.price, '0');
    }
    // The site's name needs its address
    const graph = structuredData(renderPages(tools, loadConfig({})).pages['/'])['@graph'];
    assert.deepEqual(graph.map(part => part['@type']), ['WebApplication']);
});

test('a tool\'s title and description in search results are worded the way people search; the page keeps its name', () => {
    const tool = tools.find(t => t.id === 'buses');
    for (const lang of /** @type {const} */ (['en', 'el'])) {
        const html = pages[localPath('/buses', lang)];
        assert.equal(html.match(/<title>(.*?)<\/title>/)[1], `${tool.pageTitle[lang]} - Wayhop`);
        assert.equal(meta(html, 'name', 'description'), tool.pageDescription[lang]);
        assert.match(html, new RegExp(`<h1 class="sr-only">${tool.title[lang]}</h1>`));
        assert.match(html, new RegExp(`aria-current="page">.*?<span>${tool.title[lang]}</span></a>`));
    }
    assert.equal(pages['/buses'].match(/<title>(.*?)<\/title>/)[1], 'Live bus arrivals near you in Athens - Wayhop');
    // The offline page's tiles keep the short description
    assert.ok(pages['/offline'].includes(tools.find(t => t.id === 'info').description.en));
    // Every tool has them, in both languages
    for (const t of tools) assert.ok(t.pageTitle?.en && t.pageTitle.el && t.pageDescription?.en && t.pageDescription.el, t.id);
});

test('a title that names Wayhop already has no " - Wayhop" after it', () => {
    assert.equal(pages['/about'].match(/<title>(.*?)<\/title>/)[1], 'About Wayhop: a free app for Athens public transport');
    assert.equal(pages['/el/about'].match(/<title>(.*?)<\/title>/)[1], 'Σχετικά με το Wayhop, δωρεάν εφαρμογή για την Αθήνα');
    assert.equal(meta(pages['/about'], 'property', 'og:title'), 'About Wayhop: a free app for Athens public transport');
    assert.equal(pages['/'].match(/<title>(.*?)<\/title>/)[1], 'Athens public transport: trips, live buses, metro - Wayhop');
    assert.equal(pages['/el'].match(/<title>(.*?)<\/title>/)[1], 'Συγκοινωνίες Αθήνας: διαδρομές, λεωφορεία, μετρό - Wayhop');
});

test('the share image is described in the page\'s language', () => {
    assert.equal(meta(pages['/'], 'property', 'og:image:alt'), 'Wayhop: live buses and metro in Athens');
    assert.equal(meta(pages['/el/subway'], 'property', 'og:image:alt'), 'Wayhop: λεωφορεία και μετρό της Αθήνας σε πραγματικό χρόνο');
});

test('without SITE_URL the pages leave out absolute URLs', () => {
    const html = renderPages(tools, loadConfig({})).pages['/'];
    assert.equal(canonical(html), undefined);
    assert.equal(meta(html, 'property', 'og:image'), undefined);
    assert.ok(meta(html, 'name', 'description'));
});

test('each language has its own app manifest, so the installed app opens in it', async () => {
    assert.match(pages['/subway'], /<link rel="manifest" href="\/manifest\.webmanifest">/);
    for (const [path, lang, start] of [['/manifest.webmanifest', 'en', '/'], ['/el/manifest.webmanifest', 'el', '/el']]) {
        const res = await fetch(base + path);
        assert.equal(res.status, 200, path);
        assert.match(res.headers.get('content-type'), /^application\/manifest\+json/);
        const manifest = await res.json();
        assert.equal(manifest.lang, lang);
        assert.equal(manifest.start_url, start);
        assert.equal(manifest.id, '/', 'one app in both languages');
        assert.equal(manifest.display, 'standalone');
        assert.ok(manifest.description.length > 20);
        assert.ok(manifest.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'));
        // In Android's share menu: a place shared opens the Trip page in the app's language (decision 89)
        assert.deepEqual(manifest.share_target, {
            action: `${start === '/' ? '' : start}/trip/shared`, method: 'POST', enctype: 'application/x-www-form-urlencoded',
            params: { title: 'title', text: 'text', url: 'url' },
        });
    }
});

test('the share image and every manifest icon exist', () => {
    assert.ok(existsSync('public/icon/og-image.png'));
    const manifest = JSON.parse(readFileSync('public/icon/site.webmanifest', 'utf8'));
    assert.equal(manifest.name, 'Wayhop');
    for (const icon of manifest.icons) assert.ok(existsSync('public' + icon.src), icon.src);
    assert.deepEqual(new Set(manifest.icons.map(i => i.purpose)), new Set(['any', 'maskable']));
});

test('the tab icon turns light, with the light logo ring, when the browser asks for it', () => {
    const svg = readFileSync('public/icon/favicon.svg', 'utf8');
    const light = svg.match(/@media \(prefers-color-scheme: light\)\{([^<]*)\}<\/style>/)?.[1] ?? '';
    assert.match(light, /\.tile\{fill:#fff\}/);
    // The light mode's ring (style.css's second --wh-brand-dot, the one the page's logo takes)
    const lightRing = [...readFileSync('public/css/style.css', 'utf8').matchAll(/--wh-brand-dot: (#[0-9a-f]{6});/g)][1][1];
    assert.equal(lightRing, '#e89b00');
    assert.match(light, new RegExp(`\\.ring\\{stroke:${lightRing}\\}`));
    assert.match(light, new RegExp(`\\.dot\\{fill:${lightRing}\\}`));
    assert.match(svg, /class="ring" stroke="#ffc107"/, 'dark stays the default');
});

test('robots.txt keeps crawlers off the API and points at the sitemap', async () => {
    const res = await fetch(`${base}/robots.txt`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/plain/);
    const text = await res.text();
    assert.match(text, /^Disallow: \/api\/$/m);
    assert.match(text, /^Sitemap: https:\/\/move\.example\/sitemap\.xml$/m);
});

test('the sitemap lists every indexed page at the public address', async () => {
    const res = await fetch(`${base}/sitemap.xml`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /xml/);
    const xml = await res.text();
    const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
    assert.deepEqual(locs, indexed.flatMap(p => [`https://move.example${p}`, `https://move.example${localPath(p, 'el')}`]));
    assert.match(xml, /<xhtml:link rel="alternate" hreflang="el" href="https:\/\/move\.example\/el\/subway"\/>/);
});

// The sitemap's dates (decision 85; page-dates.test.js has how they're kept)

test('once the pass has run, the sitemap says the day each page last changed', async () => {
    /** @type {() => Promise<boolean>} */
    let pass = async () => false;
    const app = express();
    app.use(createPages(tools, { config, schedule: run => { pass = run; } }).router);
    const site = await listen(app);
    try {
        assert.doesNotMatch(await (await fetch(`${site.url}/sitemap.xml`)).text(), /<lastmod>/);
        assert.equal(await pass(), true);
        const xml = await (await fetch(`${site.url}/sitemap.xml`)).text();
        const dated = [...xml.matchAll(/<url>\s*<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>\s*<xhtml:link/g)];
        assert.deepEqual(dated.map(m => m[1]), indexed.flatMap(p => [`https://move.example${p}`, `https://move.example${localPath(p, 'el')}`]));
        assert.ok(dated.every(m => m[2] === athensDate()));
        // Nothing it's drawn from changed: the next look doesn't pass
        assert.equal(await pass(), false);
    } finally {
        site.close();
    }
});

test('a page\'s fingerprint is its title, description and content in its language, not the layout around it', () => {
    const plain = renderPages(tools, config);
    const withAds = renderPages(tools, loadConfig({ SITE_URL: 'https://move.example/', ADSENSE_CLIENT: 'ca-pub-1234567890123456', ADSENSE_SLOT_INFO: '1234567' }));
    const info = /** @type {import('../types/pages.js').Page} */ (sitePages(tools, config).find(page => page.path === '/info'));
    // With ads the Info page has an ad slot and AdSense's tag; its fingerprint is the same
    assert.notEqual(plain.pages['/info'], withAds.pages['/info']);
    assert.equal(withAds.fingerprintPage(info, 'en'), plain.fingerprintPage(info, 'en'));
    assert.notEqual(plain.fingerprintPage(info, 'el'), plain.fingerprintPage(info, 'en'));
    for (const changed of [{ ...info, title: 'tool.subway.title' }, { ...info, description: 'tool.subway.description' }, { ...info, content: () => '<p>Other</p>' }]) {
        assert.notEqual(plain.fingerprintPage(changed, 'en'), plain.fingerprintPage(info, 'en'));
    }
});
