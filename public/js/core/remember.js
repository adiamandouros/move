import { sessionStore } from './storage.js';

// The tools open where they were left. Each tool's choices are in its address
// (Subway's stations, the bus stop shown, a bus line's page); its last one is
// kept for this tab or app session, and the links to a tool (the navigation
// and the home tiles, a[data-tool]) go back to it. The link to the page you're
// on starts the tool over.

/** @param {string} tool */
const key = tool => `view:${tool}`;

// Keep a tool's choices: what follows the tool's own address, its query
// ('?from=a&to=b') or a page of the tool's with its query ('/040?dir=1', a
// bus line's); none ('' or '?') forgets them
/** @param {string} tool @param {string} rest */
export function remember(tool, rest) {
    const query = rest.replace(/^\?/, '');
    const kept = rest.startsWith('/') ? rest : query && `?${query}`;
    if (kept) sessionStore.set(key(tool), kept);
    else sessionStore.remove(key(tool));
}

// Where a link to a tool goes: the tool as it was left, or as it starts
/** @param {string} tool @param {string} path */
export function rememberedHref(tool, path) {
    return path + (sessionStore.get(key(tool)) ?? '');
}

// Point the links to the tools at what's kept, except the one to this page
// (the tool's own, or the page of it that's kept). Run on load, when the
// browser brings a page back (Back, pageshow), and by a page that keeps
// itself (a bus line's).
export function restoreLinks() {
    /** @type {NodeListOf<HTMLAnchorElement>} */ (document.querySelectorAll('a[data-tool]')).forEach(link => {
        // The tool's own address, as the link had it before it was pointed at
        // what's kept (which can be a page of the tool's: /buses/040)
        const own = link.dataset.toolPath ??= link.pathname;
        const kept = rememberedHref(/** @type {string} picked by that attribute */ (link.dataset.tool), own);
        link.href = own === location.pathname || kept === location.pathname + location.search ? own : kept;
    });
}
