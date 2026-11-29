// Moving between pages (decision 82, the @view-transition in style.css). Run
// in <head> before the page is drawn (layout.hbs), as the colour mode's
// script is (theme.js): the transition starts when the new page is first
// drawn, mostly before the page's own scripts have run.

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
