// The Info page's sections by address: /info#airport opens the airport
// section and scrolls to it, /info#metro the metro map inside Maps, and
// /info#announcements the section holding the announcements' list. The
// address follows what's opened by hand (replaced, so Back isn't a step per
// section), and goes back to the section around when one is closed. A closed
// section or part is hidden="until-found" (server/views/partials/section.hbs):
// find in page, and a search result's link to a piece of its text, open it
// (the browser's beforematch) the same way.
//
// Bootstrap opens and closes them by hand (data-bs-toggle), with its slide;
// opened here, they're shown at once, with nothing to wait for.

const accordion = /** @type {HTMLElement} */ (document.querySelector('.info-accordion'));

// The sections and parts a piece of the page is in, outermost first: the
// .collapse panels around it (and the panel of a section it names)
/** @param {Element} el @returns {HTMLElement[]} */
function panelsOf(el) {
    /** @type {HTMLElement[]} */
    const panels = [];
    const own = el.matches('section.accordion-item') ? el.querySelector(':scope > .collapse') : null;
    if (own) panels.push(/** @type {HTMLElement} */ (own));
    for (let panel = el.closest('.collapse'); panel; panel = panel.parentElement?.closest('.collapse') ?? null) {
        if (!panels.includes(/** @type {HTMLElement} */ (panel))) panels.push(/** @type {HTMLElement} */ (panel));
    }
    return panels.reverse();
}

// A panel's button (#toggle-<id>, for #sec-<id> and for a part's #<id>)
/** @param {HTMLElement} panel */
const buttonOf = panel => /** @type {HTMLElement | null} */ (accordion.querySelector(`[data-bs-target="#${CSS.escape(panel.id)}"]`));

// The address a panel goes by: a section's id (sec-airport → airport) or a part's
/** @param {HTMLElement} panel */
const anchorOf = panel => {
    const section = panel.parentElement?.closest('section.accordion-item');
    return section && panel.parentElement === section ? section.id || panel.id.replace(/^sec-/, '') : panel.id;
};

// Shown at once, as Bootstrap leaves an opened one; the maps hear it as Bootstrap's own
/** @param {HTMLElement} panel */
function openNow(panel) {
    if (panel.classList.contains('show')) return false;
    panel.removeAttribute('hidden');
    panel.classList.add('show');
    const button = buttonOf(panel);
    button?.classList.remove('collapsed');
    button?.setAttribute('aria-expanded', 'true');
    return true;
}

// Opened here, not by hand: the address stays as it is
let opening = false;

/** @param {HTMLElement[]} panels */
function openAll(panels) {
    const opened = panels.filter(openNow);
    opening = true;
    try {
        for (const panel of opened) panel.dispatchEvent(new Event('shown.bs.collapse', { bubbles: true }));
    } finally {
        opening = false;
    }
}

// What the address names (#airport), if it's on the page; a malformed one (#%) names nothing
function addressTarget() {
    try {
        const id = decodeURIComponent(location.hash.slice(1));
        return id ? document.getElementById(id) : null;
    } catch {
        return null;
    }
}

// The address's section: opened, and its heading scrolled to the top
function openFromAddress() {
    const target = addressTarget();
    if (!target || !accordion.contains(target)) return;
    openAll(panelsOf(target));
    // A section from its top, a part from its heading, anything else as it is
    const part = /** @type {HTMLElement | null | undefined} */ (target.matches('.collapse') ? buttonOf(target)?.closest('h2, h3, h4, h5, h6') : null);
    keepInView(part ?? target);
}

// Scrolled to the top, and kept there for a few seconds while the page grows
// (a map drawn once rail.json comes, the disruptions above the sections, which
// would push it down where the page can't scroll far) or the browser makes
// its own jump to the address (at load, to a part's content under its
// heading), until the person scrolls, touches or types
const KEEP_MS = 3000;
/** @type {(() => void) | null} */
let stopKeeping = null;
/** @param {HTMLElement} el */
function keepInView(el) {
    stopKeeping?.();
    const scroll = () => el.scrollIntoView({ block: 'start' });
    scroll();
    const grows = new ResizeObserver(scroll);
    grows.observe(/** @type {HTMLElement} */ (accordion.closest('.info-view') ?? accordion));
    const onLoad = () => requestAnimationFrame(scroll);
    addEventListener('load', onLoad, { once: true });
    const stop = () => {
        grows.disconnect();
        removeEventListener('load', onLoad);
        for (const type of PERSON) removeEventListener(type, stop, true);
        clearTimeout(timer);
        stopKeeping = null;
    };
    const timer = setTimeout(stop, KEEP_MS);
    for (const type of PERSON) addEventListener(type, stop, { capture: true, passive: true });
    stopKeeping = stop;
}
const PERSON = ['wheel', 'touchstart', 'keydown', 'pointerdown'];

/** @param {string} anchor */
const setAddress = anchor => history.replaceState(history.state, '', anchor ? `#${anchor}` : location.pathname + location.search);

// Opened or closed by hand (Bootstrap's events)
accordion.addEventListener('show.bs.collapse', event => {
    // Before Bootstrap measures it: hidden, it would measure 0 tall
    /** @type {HTMLElement} */ (event.target).removeAttribute('hidden');
});
accordion.addEventListener('shown.bs.collapse', event => {
    if (!opening) setAddress(anchorOf(/** @type {HTMLElement} */ (event.target)));
});
accordion.addEventListener('hidden.bs.collapse', event => {
    const panel = /** @type {HTMLElement} */ (event.target);
    panel.setAttribute('hidden', 'until-found');
    // The address was in it: back to the open section around it, or none
    const target = addressTarget();
    if (target && panelsOf(target).includes(panel)) {
        const around = panel.parentElement?.closest('.collapse.show');
        setAddress(around ? anchorOf(/** @type {HTMLElement} */ (around)) : '');
    }
});

// Found in page or by a search result's text link: open where it is
document.addEventListener('beforematch', event => {
    openAll(panelsOf(/** @type {Element} */ (event.target)));
});

window.addEventListener('hashchange', openFromAddress);
openFromAddress();
