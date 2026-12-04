// Moving between pages (decision 82). Both in <head> (layout.hbs), there
// before the page is drawn, as the colour mode's script is (theme.js): the
// transition starts when the new page is first drawn, mostly before the
// page's own scripts have run.

// The page takes part: a style in the page itself, not in style.css. Chrome
// decides as the new page's <body> starts, and a stylesheet still on its way
// then counts as none: the cross-fade was lost and Chrome threw "Transition
// was aborted because of invalid state. ViewTransition opt-in disabled",
// where no script can catch it, as the page never gets the transition (about
// one move in eight on wayhop.gr, 4 December 2026). Only when the phone
// hasn't asked for less motion; the rest of it, what moves and how, is in
// style.css, there by the time anything is drawn.
export const PAGE_TRANSITION_STYLE = '@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }';

// The current tab's highlight (.nav-btn.active::before) slides as a move
// alone. The browser's own slide also resizes it, which a phone can't play
// off the page's main thread: while a new page's scripts were starting, the
// highlight stood still and the icons turned without it, then it slid (on
// the rider's phone, 29 November 2026). Both ends are the same size, to a
// pixel, so only the move is kept; one that changes size keeps its resize.
// No comments inside: the script is this function's own text.
/** @param {Pick<Document, 'getAnimations'>} [doc] */
function slideHighlight(doc = document) {
    for (const animation of doc.getAnimations()) {
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect) || effect.pseudoElement !== '::view-transition-group(nav-current)') continue;
        const frames = effect.getKeyframes();
        const sizes = ['width', 'height'].map(side => frames.map(frame => parseFloat(String(frame[side]))));
        if (frames.length > 1 && sizes.every(values => values.every(value => Math.abs(value - values[0]) < 1))) {
            effect.setKeyframes(frames.map(({ offset, easing, transform }) => ({ offset, easing, transform })));
        }
    }
}

// The script: once the transition is ready, the highlight's slide. A
// transition cut short by the next page rejects its promises, which is
// nothing to report.
export const PAGE_TRANSITION_SCRIPT = `(function(slide){function start(e){var t=e.viewTransition;if(t){t.ready.then(function(){slide()}).catch(function(){});t.finished.catch(function(){})}}addEventListener('pageswap',start);addEventListener('pagereveal',start)})(${slideHighlight})`;
