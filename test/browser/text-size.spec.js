// Every page with the text at 200% (WCAG 1.4.4), as for someone who has set a
// bigger default text size in their browser: nothing scrolls sideways and no
// text is cut off. Sizes in rem follow that setting (DESIGN.md), so this is
// what keeps them in rem. Cut off on purpose, with an ellipsis, is allowed.
import { expect, onlyOn, test } from './fixtures.js';
import { EVERY_PAGE, READY } from './site-pages.js';
import { DECISION_TIME, hereToSyntagma, MEGARA, pickBoth, pickDecision, pickPark } from './trip-page.js';

// Without animations: a turning loading icon (a bus stop below the screen
// keeps one until it's scrolled to) sticks out of its line at some angles
// at 200%, though its round drawing never does, so the check would depend on
// the moment it's made
test.use({ reducedMotion: 'reduce' });

// What doesn't fit at 200%: the window or the page scrolling sideways, text
// that spills out of its box (hidden or drawn over its neighbours), and
// words broken in the middle
function problems() {
    const found = [];
    const name = el => el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${el.classList.length ? `.${el.classList[0]}` : ''}`;
    const path = el => [el.parentElement?.closest('[id], [class]'), el].filter(Boolean).map(name).join(' ');
    if (document.documentElement.scrollWidth > innerWidth) found.push('the window scrolls sideways');
    const content = document.getElementById('app-content');
    if (content && content.scrollWidth > content.clientWidth) found.push('the page scrolls sideways');
    // A box with content-visibility: hidden (a closed Info section,
    // hidden="until-found") shows none of its text, so none of it spills
    const shown = el => el.checkVisibility() && getComputedStyle(el).contentVisibility !== 'hidden' && !el.closest('.sr-only, svg');
    // Boxes whose text doesn't fit in them, innermost first, and only the
    // innermost one is named; the page's own scrolling box isn't one
    const spilled = [];
    for (const el of [...document.querySelectorAll('body *')].reverse()) {
        if (!shown(el) || el === content || !el.textContent.trim() || spilled.some(inner => el.contains(inner))) continue;
        const style = getComputedStyle(el);
        if (style.display === 'inline' || /auto|scroll/.test(style.overflowX + style.overflowY)) continue;
        const wide = style.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1;
        const tall = el.scrollHeight > el.clientHeight + 1;
        if (!wide && !tall) continue;
        spilled.push(el);
        found.push(`${path(el)}: text doesn't fit`);
    }
    // Words split over two lines although the unbroken run they're in
    // ("info@wayhop.gr") would have fit on a line of its own
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const lines = (start, end, node) => {
        range.setStart(node, start);
        range.setEnd(node, end);
        const rects = [...range.getClientRects()].filter(r => r.width);
        return { count: new Set(rects.map(r => Math.round(r.top))).size, width: rects.reduce((sum, r) => sum + r.width, 0) };
    };
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.parentElement || !shown(node.parentElement)) continue;
        let box = node.parentElement;
        while (getComputedStyle(box).display === 'inline' && box.parentElement) box = box.parentElement;
        const style = getComputedStyle(box);
        const room = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        for (const run of node.textContent.matchAll(/\S+/g)) {
            const broken = [...run[0].matchAll(/[\p{L}\p{N}]{2,}/gu)]
                .some(word => lines(run.index + word.index, run.index + word.index + word[0].length, node).count > 1);
            if (broken && lines(run.index, run.index + run[0].length, node).width <= room) found.push(`${path(node.parentElement)}: breaks words over two lines`);
        }
    }
    return [...new Set(found)];
}

// The browser's default text size, doubled
const big = page => page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

// (A word wider than its box may break: .long)
test('the 200% check finds text that doesn\'t fit', async ({ page }) => {
    await page.setContent(`<main id="app-content" style="width: 200px; overflow: auto">
        <div class="short" style="height: 10px">Two<br>lines</div>
        <div class="narrow" style="width: 80px; word-break: break-all">Two Kallithea</div>
        <div class="long" style="width: 30px; overflow-wrap: anywhere">Kallithea</div>
        <div class="cut" style="width: 30px; overflow: hidden; white-space: nowrap">Kallithea</div>
        <div class="dots" style="width: 30px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis">Kallithea</div>
        <div style="width: 400px">wide</div>
    </main>`);
    expect(await page.evaluate(problems)).toEqual([
        'the page scrolls sideways',
        '#app-content div.cut: text doesn\'t fit',
        '#app-content div.short: text doesn\'t fit',
        '#app-content div.narrow: breaks words over two lines',
    ]);
});

for (const [path, , url] of EVERY_PAGE) {
    test(`${url} at 200% text`, { tag: '@every-page' }, async ({ page }) => {
        await page.goto(url);
        if (READY[path]) await expect(page.locator(READY[path]).first()).toBeAttached();
        await big(page);
        // Checked again until it holds: a page fits some of itself to the
        // text size on the next frame (a station's title, station-title.js),
        // which a slow machine measures before
        await expect.poll(() => page.evaluate(problems)).toEqual([]);
    });
}

// What changes shape when it doesn't fit (style.css's container queries):
// on a phone's width, where it doesn't
test.describe('at large text', () => {
    test.beforeEach(onlyOn('phone', 'iphone'));

    test('the train diagram says where to ride in words instead of labels', async ({ page }) => {
        await page.goto('/subway?from=kifisia&to=airport');
        const diagram = page.locator('.train-diagram').first();
        await expect(diagram.locator('.position-labels')).toBeVisible();
        await expect(diagram.locator('.position-words')).toBeHidden();
        await big(page);
        await expect(diagram.locator('.position-labels')).toBeHidden();
        await expect(diagram.locator('.position-words')).toBeVisible();
        await expect(diagram.locator('.position-words .highlighted')).toHaveText(/^Ride in: \S/);
    });

    // Decision 79: the stop's line keeps its star and walking directions at
    // its end; the next bus's destination goes under its plate, on as many
    // lines as it needs, and nothing leaves the row
    test('a bus stop\'s row puts where its next bus goes under the plate', async ({ page }) => {
        await page.goto('/buses');
        const header = page.locator('.stop-header').first();
        await expect(header.locator('.time-badge')).toBeVisible();
        const side = async () => {
            const [plate, dest] = await Promise.all(['.next-bus-line', '.next-bus-dest'].map(s => header.locator(s).boundingBox()));
            return dest.x >= plate.x + plate.width - 1 ? 'beside' : dest.y >= plate.y + plate.height - 1 ? 'under' : 'overlapping';
        };
        expect(await side()).toBe('beside');
        await big(page);
        await expect.poll(side).toBe('under');
        const [row, name, dest, time, star, directions] = await Promise.all(['.stop-header', '.stop-name', '.next-bus-dest', '.time-badge', '.stop-favourite', '.directions-btn'].map(s => header.locator(s === '.stop-header' ? ':scope' : s).first().boundingBox()));
        for (const box of [time, star, directions]) expect(box.x + box.width).toBeLessThanOrEqual(row.x + row.width + 1);
        for (const box of [star, directions]) expect(box.y).toBeLessThan(name.y + name.height);
        expect(time.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
        // An opened stop: each line's plate and time on one line, where it goes under them
        await header.locator('.stop-toggle').tap();
        const bus = page.locator('.stop-item').first().locator('.arrival-row').first();
        await expect(bus).toBeVisible();
        const [plate, badge, where] = await Promise.all(['.bus-plate', '.time-badge', '.arrival-dest'].map(s => bus.locator(s).first().boundingBox()));
        expect(Math.abs(badge.y - plate.y)).toBeLessThan(plate.height);
        expect(where.y).toBeGreaterThanOrEqual(plate.y + plate.height - 1);
        await header.locator('.stop-toggle').tap();
        await expect(page.locator('.stop-item').first().locator('.accordion-collapse')).toBeHidden();
        // Not cut short: the whole destination shows
        expect(await header.locator('.next-bus-dest').evaluate(e => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
        expect(dest.y + dest.height).toBeLessThanOrEqual(row.y + row.height + 1);
    });

    test('a step of a trip puts its time or minutes on a line of their own', async ({ page }) => {
        await pickPark(page);
        const steps = page.locator('.trip-card').first().locator('li.trip-step');
        await expect(steps.locator('.trip-step-badges').first()).toBeVisible();
        // The next half hour's answer in the place of the answer for leaving now
        await expect(page.locator('#trip-checking')).toHaveCount(0);
        // Each step's time or minutes, beside what to do or above it; a step
        // with none, as a metro station's way out (decision 51), has nothing to place
        const sides = () => steps.evaluateAll(all => all.filter(step => step.querySelector('.trip-step-when').textContent !== '').map(step => {
            const [when, what] = ['.trip-step-when', '.trip-step-what'].map(s => step.querySelector(s).getBoundingClientRect());
            return what.left >= when.right - 1 ? 'beside' : what.top >= when.bottom - 1 ? 'above' : 'overlapping';
        }));
        expect(new Set(await sides())).toEqual(new Set(['beside']));
        await big(page);
        await expect.poll(async () => [...new Set(await sides())]).toEqual(['above']);
        // what to do takes the row's width, the walking directions still at its far right
        const walk = await steps.filter({ has: page.locator('.directions-btn') }).first().evaluate(step => {
            const [row, what, directions] = [step, step.querySelector('.trip-step-what'), step.querySelector('.directions-btn')].map(el => el.getBoundingClientRect());
            return { what: what.left - row.left, directions: row.right - directions.right };
        });
        expect(Math.abs(walk.what)).toBeLessThan(1);
        expect(Math.abs(walk.directions)).toBeLessThan(1);
    });
});

// The favourites drawn on the bus page aren't on a fresh page: starred first
test('/buses with starred stops and lines, and a starred line\'s header, at 200% text', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('favourites', JSON.stringify({ stop: ['10361', '10341'], line: ['040/1', 'Χ95/0'] })));
    await page.goto('/buses');
    await expect(page.locator('#favourite-lines a')).toHaveCount(2);
    await expect(page.locator('#favourite-stops .time-badge').first()).toBeVisible();
    await big(page);
    expect(await page.evaluate(problems)).toEqual([]);
    await page.goto('/buses/040?dir=1');
    await expect(page.getByRole('button', { name: 'Favourite: Line 040, To PEIRAIAS' })).toHaveAttribute('aria-pressed', 'true');
    await big(page);
    expect(await page.evaluate(problems)).toEqual([]);
});

// From's row at 200% on a phone: its icons (the walk and Nearest) go on a
// line of their own under the field, which keeps the row's whole width
test.describe('the boarding row at 200% text', () => {
    test.beforeEach(onlyOn('phone', 'iphone'));
    test('its icons under the field', async ({ page }) => {
        await page.goto('/subway?from=syntagma&to=airport');
        await expect(page.locator('#walk-btn')).toBeVisible();
        await big(page);
        const [field, row, walk, nearest] = await Promise.all(['#stop-search-from', '.place-row', '#walk-btn', '#locate-btn'].map(s => page.locator(s).first().boundingBox()));
        expect(field.width).toBeCloseTo(row.width, 0);
        for (const icon of [walk, nearest]) expect(icon.y).toBeGreaterThanOrEqual(field.y + field.height - 1);
        expect(await page.evaluate(problems)).toEqual([]);
    });
});

// The Trip page's answers, which its empty page above doesn't have, on a
// phone's width: a long stop or station name breaks rather than push the
// page sideways
test.describe('the Trip page\'s answers at 200% text', () => {
    test.beforeEach(onlyOn('phone', 'iphone'));

    test.describe('by bus, with OASA\'s live times', () => {
        test.use({ scenario: 'trip-live' });

        test('the way shown, its other stops opened', async ({ page }) => {
            await pickBoth(page);
            const best = page.locator('.trip-card').first();
            await expect(best.locator('.trip-live .time-badge').first()).toBeVisible();
            await best.locator('.trip-more summary').click();
            await big(page);
            expect(await page.evaluate(problems)).toEqual([]);
        });
    });

    test('a bus ride by the timetable, its badges at the right of its heading, its stops on the way opened', async ({ page }) => {
        await pickPark(page);
        await expect(page.locator('.trip-card').first().locator('.trip-step-badges .time-badge').first()).toBeVisible();
        await expect(page.locator('#trip-checking')).toHaveCount(0);
        await page.locator('.trip-card').first().locator('.trip-step .leg-stops-toggle').click();
        await big(page);
        // Checked again until it holds: a page fits some of itself to the
        // text size on the next frame (a station's title, station-title.js),
        // which a slow machine measures before
        await expect.poll(() => page.evaluate(problems)).toEqual([]);
    });

    test.describe('on a decision', () => {
        test.use({ scenario: 'trip-quicker', now: DECISION_TIME });

        test('the quicker way offered, then taken', async ({ page }) => {
            await pickDecision(page);
            await expect(page.locator('#trip-quicker')).toContainText('A quicker way: about');
            await big(page);
            expect(await page.evaluate(problems)).toEqual([]);
            await page.getByRole('button', { name: 'Take the quicker way' }).click();
            await expect(page.getByRole('button', { name: 'Back to my route' })).toBeVisible();
            expect(await page.evaluate(problems)).toEqual([]);
        });
    });

    test.describe('by suburban train', () => {
        test.use({ location: { at: MEGARA } });

        test('a train running late, the walk at Larissa Station, the metro', async ({ page }) => {
            await page.route('**/api/trains', route => route.fulfill({ json: { at: '2026-10-21T09:00:00Z', trains: { 1313: { late: 480, exact: true } } } }));
            await hereToSyntagma(page);
            // Its card's badge when it leaves, 8 minutes late (decision 47)
            const train = page.locator('.trip-card').first().locator('li.trip-leg', { has: page.locator('.line-pill.line-a4') });
            await expect(train.locator('.schedule-chips .time-badge [aria-hidden="true"]').first()).toHaveText(/^1[56]'$/);
            await big(page);
            expect(await page.evaluate(problems)).toEqual([]);
        });
    });
});
