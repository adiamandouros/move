// The trip page (tools/trip/): an address typed and picked, the trip, the hard
// cases, and search being down. What's worked out and drawn is tested in Node
// (trip-plan.test.js, trip-render.test.js); here, that the page puts it
// together. The addresses are test/fixtures/places.js.
import { readFileSync } from 'fs';
import { RIDE_STOP_MINUTES } from '../support/test-site.js';
import { watchRequests } from './bus-requests.js';
import { axe, expect, keyboardWalk, onlyOn, test } from './fixtures.js';
import { DECISION_TIME, from, hereToSyntagma, holdAnswers, list, MEGARA, MENELAOU_45, moveTo, OFF_THE_WAY, RIDING, PARK, pickBoth, pickDecision, pickPark, STAVROU_1, to, watchLive, watchOnward, watchPlans } from './trip-page.js';

const RAIL = JSON.parse(readFileSync(new URL('data/rail.json', import.meta.url), 'utf8'));

test.describe('the trip page', () => {
    test.beforeEach(onlyOn('phone'));

    test('from an address to a station: the trip under the fields, which stay as they are', async ({ page }) => {
        await pickBoth(page);
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await expect(page.locator('.trip-total [aria-hidden="true"]').first()).toHaveText(/^~?\d+(-\d+)?'$/);
        await expect(from(page)).toBeVisible();
        await expect(from(page)).toHaveValue('Μενελάου 45');
        await expect(to(page)).toHaveValue('Syggrou Fix');
        // How exact each end is, under its field
        await expect(page.locator('#trip-from-status')).toHaveText('');
        await expect(page.locator('#trip-to-status')).toHaveText('Metro station');
    });

    test('either field changed straight away plans the trip again, with no button to press first', async ({ page }) => {
        await pickBoth(page);
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await to(page).click();
        await page.keyboard.type('Άλσος');
        // What's being typed isn't a choice: the answer gives way until one is picked
        await expect(page.locator('.trip-intro')).toBeVisible();
        await list(page, 'to').first().click();
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await expect(to(page)).toHaveValue(/Άλσος/);
        await expect(page.locator('#trip-to-status')).toHaveText('');
        await from(page).click();
        await page.keyboard.type('Σταύρου 1');
        await list(page, 'from').first().click();
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await expect(from(page)).toHaveValue(/Σταύρου 1/);
    });

    test('the places picked lately are offered in an empty field, and first while one is typed', async ({ page }) => {
        await page.goto('/trip');
        await to(page).click();
        await expect(list(page, 'to')).toHaveCount(0);
        await expect(page.locator('#trip-to-list')).toBeHidden();
        await pickBoth(page);
        await expect(page.locator('.trip-card').first()).toBeVisible();
        // A new page of the trip, from the navigation: the trip starts over, the places stay
        await page.locator('nav:visible a[data-tool="trip"]').click();
        await expect(to(page)).toHaveValue('');
        await to(page).click();
        await expect(list(page, 'to')).toHaveCount(2);
        await expect(list(page, 'to').first()).toContainText(/Συγγρού|Syggrou/);
        await expect(list(page, 'to').nth(1)).toContainText('Μενελάου 45');
        await expect(page.locator('#trip-to-status')).toHaveText('Places you picked lately');
        expect(await axe(page), 'axe-core violations').toEqual([]);
        // Escape closes it, and what was said above it goes with it
        await page.keyboard.press('Escape');
        await expect(page.locator('#trip-to-list')).toBeHidden();
        await expect(page.locator('#trip-to-status')).toHaveText('');
        // ArrowDown opens it too, and the keyboard picks from it
        await page.keyboard.press('ArrowDown');
        await expect(list(page, 'to')).toHaveCount(2);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await expect(to(page)).toHaveValue('Μενελάου 45');
        // Typed in Latin letters, the place picked lately comes first, once
        await from(page).click();
        await page.keyboard.type('menelaou');
        await expect(list(page, 'from').first()).toContainText('Μενελάου 45');
        await expect(list(page, 'from').filter({ hasText: 'Μενελάου 45' })).toHaveCount(1);
    });

    // Road · 18: underground, every train shown counts down and goes; the
    // "In:" goes with them while the answer is held (the keyboard in it, or
    // followed on the way), and isn't drawn alone once it's drawn again
    test('with no signal, a metro card\'s trains all gone: no "In:" left with nothing after it', async ({ page }) => {
        await page.goto('/trip');
        await from(page).fill('Syntagma');
        await list(page, 'from').first().click();
        await to(page).fill('Agios Dimitrios');
        await list(page, 'to').first().click();
        const card = page.locator('.trip-card').first().locator('li.trip-leg', { has: page.locator('.line-pill.line-m2') });
        const schedule = card.locator('.schedule-section');
        await expect(schedule.locator('.schedule-label')).toHaveText('In', { useInnerText: true });
        // The keyboard in the answer, reached by a key: it isn't drawn again,
        // the badges count on. Again until it holds: an answer still coming
        // (the city's search) can draw the card anew under the first try
        await expect(async () => {
            await card.locator('.leg-stops-toggle').focus();
            await page.keyboard.press('Shift+Tab');
            await page.keyboard.press('Tab');
            await expect(card.locator('.leg-stops-toggle')).toBeFocused({ timeout: 1000 });
        }).toPass();
        const last = Math.max(...(await schedule.locator('.time-badge[data-at]').evaluateAll(badges => badges.map(b => Number(b.dataset.at)))));
        await page.route('**/*', () => {});
        await page.clock.runFor(Math.ceil(last - await page.evaluate(() => Date.now() / 1000) + 2) * 1000);
        await expect(schedule.locator('.time-badge')).toHaveCount(0);
        await expect(schedule.locator('.schedule-label')).toHaveCount(0);
        // Out of the answer: drawn again, an "In:" only with the trains the
        // timetable has next
        await from(page).focus();
        await page.clock.runFor(31_000);
        await expect(page.locator('.schedule-section:has(.schedule-label):not(:has(.time-badge))')).toHaveCount(0);
        expect(await axe(page), 'axe-core violations').toEqual([]);
    });

    // Road · 17 (decision 51): after the metro, each stop of "Then any of
    // these buses" says the exit its walk comes out by, its own
    test.describe('from near Korydallos, where the location is', () => {
        test.use({ location: { at: { lat: 37.9775, lng: 23.6522 } } });
        test('after a metro ride, each stop to catch any of the buses at says its own way out', async ({ page }) => {
            await page.goto('/trip');
            await page.getByRole('button', { name: 'My location' }).click();
            // (Not 65: there the M3, the M1 to Tavros and a bus is within a
            // tie of the quickest on every departure, the clear way, decision 98)
            await to(page).fill('Μενελάου 85');
            await list(page, 'to').first().click();
            const card = page.locator('.trip-card').first();
            await expect(card).toBeVisible();
            // The M3 to Syntagma, then three stops, each above its row with the
            // exit nearest it, the walk to it from there
            const stops = card.locator('li.trip-stop');
            await expect(card.getByText('Then any of these buses, whichever comes first:')).toBeVisible();
            await expect(stops.locator('.trip-stop-exit')).toHaveText(['Way out: Amalias/National Garden', 'Way out: Syntagma Square', 'Way out: Amalias/National Garden']);
            await expect(stops.locator('.trip-stop-exit .exit-sign')).toHaveText(['Amalias/National Garden', 'Syntagma Square', 'Amalias/National Garden']);
            await expect(stops.first().locator('.trip-stop-exit + .stop-item')).toHaveCount(1);
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });
    });

    test('axe-core is clean with the list open and with a trip', async ({ page }) => {
        await page.goto('/trip');
        await from(page).fill('Μενελάου');
        await expect(list(page, 'from').first()).toBeVisible();
        expect(await axe(page), 'axe-core violations').toEqual([]);
        await pickBothFrom(page);
        await expect(page.locator('.trip-card').first()).toBeVisible();
        expect(await axe(page), 'axe-core violations').toEqual([]);
    });

    test('a page that reaches the server only by POST, with nothing in the address', async ({ page }) => {
        const asked = [];
        page.on('request', request => { if (request.url().includes('/api/places')) asked.push(request); });
        await page.goto('/trip');
        await from(page).fill('Μενελάου 45');
        await expect(list(page, 'from').first()).toBeVisible();
        expect(asked.length).toBeGreaterThan(0);
        for (const request of asked) {
            expect(request.method()).toBe('POST');
            expect(request.url()).not.toContain('?');
        }
        expect(page.url()).not.toContain('Μενελάου');
    });

    test('the keyboard alone: down to a place, Enter picks it, Escape closes', async ({ page }) => {
        await page.goto('/trip');
        // Reached as the keyboard reaches it, back from My location after it,
        // once that has put itself in From: what's typed takes its place
        await expect(from(page)).toHaveValue('My location');
        await page.getByRole('button', { name: 'My location' }).focus();
        await page.keyboard.press('Shift+Tab');
        await expect(from(page)).toBeFocused();
        await page.keyboard.type('Μενελάου 45');
        await expect(list(page, 'from').first()).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(list(page, 'from').first()).toBeHidden();
        await expect(from(page), 'Escape closes the list, and leaves what\'s typed').toHaveValue('Μενελάου 45');
        await page.keyboard.type(' ');
        await expect(list(page, 'from').first()).toBeVisible();
        await page.keyboard.press('ArrowDown');
        await expect(list(page, 'from').first()).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(from(page)).toHaveValue('Μενελάου 45');
        await expect(from(page)).toBeFocused();
        const walk = await keyboardWalk(page);
        expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
    });

    test('a tap into a field holding a choice selects it, so what\'s typed replaces it; a second tap places the cursor', async ({ page }) => {
        await pickBoth(page);
        const selected = () => to(page).evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd));
        await page.locator('.trip-card').first().tap();
        await to(page).tap();
        expect(await selected()).toBe('Syggrou Fix');
        // Tapped again, the place can be edited (selecting on every tap left Android no way to)
        await to(page).tap({ position: { x: 4, y: 10 } });
        expect(await selected()).toBe('');
        await page.keyboard.type('X');
        await expect(to(page)).toHaveValue('XSyggrou Fix');
    });

    test('a tap on a field holding a choice, My location or a place picked, selects it, so what\'s typed replaces it', async ({ page }) => {
        await page.goto('/trip');
        await expect(from(page)).toHaveValue('My location');
        await from(page).click();
        await page.keyboard.type('Μενελάου 45');
        await expect(from(page)).toHaveValue('Μενελάου 45');
        await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'false');
        await list(page, 'from').first().click();
        await to(page).fill('Συγγρού-Φιξ');
        await list(page, 'to').first().click();
        await to(page).click();
        await page.keyboard.type('Σύνταγμα');
        await expect(to(page)).toHaveValue('Σύνταγμα');
        await expect(list(page, 'to').first()).toBeVisible();
        // What's being typed isn't a choice: a tap in it leaves it to go on
        await to(page).click();
        await page.keyboard.type(' 1');
        await expect(to(page)).toHaveValue('Σύνταγμα 1');
    });

    test('a street that isn\'t in that town says so and lists where it is', async ({ page }) => {
        await page.goto('/trip');
        await from(page).fill('Μενελάου 45, Νέα Σμύρνη');
        await expect(page.locator('#trip-from-status')).toContainText('isn\'t in that town');
        await expect(list(page, 'from').first()).toContainText('Καλλιθέας');
    });

    test('my location is on when the page opens: the trip starts from here', async ({ page }) => {
        await page.goto('/trip');
        await expect(from(page)).toHaveValue('My location');
        await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'true');
        await to(page).fill('Συγγρού-Φιξ');
        await list(page, 'to').first().click();
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await expect(from(page)).toHaveValue('My location');
    });

    test('what is typed before the train times have loaded is kept, and searched', async ({ page }) => {
        let release;
        const held = new Promise(resolve => { release = resolve; });
        await page.route('**/data/rail.json', async route => { await held; await route.continue(); });
        await page.goto('/trip');
        await from(page).fill('Μενελάου 45');
        await to(page).fill('Συγγρού-Φιξ');
        release();
        await expect(from(page)).toHaveValue('Μενελάου 45');
        await expect(list(page, 'from').first()).toContainText('Μενελάου 45');
        await expect(list(page, 'to').first()).toContainText('Συγγρού Φιξ');
        await expect(page.locator('.trip-intro')).toBeVisible();
        expect(await axe(page), 'axe-core violations').toEqual([]);
        // Enter, as a tap on one list closes the other
        await to(page).press('Enter');
        await list(page, 'from').first().click();
        await expect(page.locator('.trip-card').first()).toBeVisible();
    });

    test('swap turns the trip around', async ({ page }) => {
        await page.goto('/trip');
        await from(page).fill('Μενελάου 45');
        await list(page, 'from').first().click();
        await page.locator('#trip-swap').click();
        await expect(to(page)).toHaveValue('Μενελάου 45');
        await expect(from(page)).toHaveValue('');
    });

    test('the tram, unless it\'s hidden on the Subway page: then the metro alone, the trip kept planned again on it', async ({ page }) => {
        // (To the park, Άλσος, every way now walks as long as walking there: decision 93)
        await page.goto('/trip');
        await from(page).fill('Σταύρου 1');
        await list(page, 'from').first().click();
        await to(page).fill('Μενελάου 45');
        await list(page, 'to').first().click();
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await expect(page.locator('#trip-result .line-t6').first()).toBeVisible();
        await page.evaluate(() => localStorage.setItem('tram-hidden', '1'));
        await page.goto('/trip');
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await expect(page.locator('#trip-result .line-m2').first()).toBeVisible();
        await expect(page.locator('#trip-result .line-t6')).toHaveCount(0);
    });

    test('buses for everyone, with no Beta tag: the page asks for their times, and an old /trip?buses link is the same page', async ({ page }) => {
        const asked = [];
        page.on('request', request => { if (request.url().includes('/data/buses.json')) asked.push(request.url()); });
        await pickBoth(page);
        await expect(page.locator('#trip-result .bus-plate').first()).toBeVisible();
        expect(asked.length).toBeGreaterThan(0);
        await expect(page.getByText('Beta')).toHaveCount(0);
        // The trip kept (decision 49), planned again there
        await page.goto('/trip?buses');
        await expect(page.locator('#trip-result .bus-plate').first()).toBeVisible();
    });

    test('the next half hour takes the answer\'s place: its range, the stops and their buses, and nothing under it', async ({ page }) => {
        await pickBoth(page);
        // One clear way at noon: any of the buses from the stops near the door
        const best = page.locator('.trip-card').first();
        // "16–19'" on screen, "16 to 19 minutes" for screen readers
        await expect(best.locator('.trip-total [aria-hidden="true"]')).toHaveText(/^\d+-\d+'$/);
        await expect(best.locator('.trip-total')).toHaveAccessibleName(/^\d+ to \d+ minutes$/);
        await expect(best).toContainText('Best on most departures');
        await expect(best).toContainText('Any of these buses, whichever comes first:');
        await expect(best.locator('.bus-plate').first()).toBeVisible();
        // Each stop says where its buses get off, as a bus ride does
        await expect(best.locator('.trip-stop').first().locator('.trip-stop-off')).toHaveText(/^Exit at \S/);
        await expect(page.locator('#trip-checking')).toHaveCount(0);
        const more = best.locator('.trip-more');
        await expect(more.locator('summary')).toHaveText(/^\d+ more stops$/);
        await expect(more.locator('.trip-stop').first()).toBeHidden();
        await more.locator('summary').click();
        await expect(more.locator('.trip-stop').first()).toBeVisible();
        await expect(page.locator('#trip-result > :last-child'), 'nothing under the answer').toHaveClass(/trip-card/);
        await expect(page.locator('#trip-timing')).toHaveCount(0);
        expect(await axe(page), 'axe-core violations').toEqual([]);
        const walk = await keyboardWalk(page);
        expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
    });

    // DESIGN.md, "The Trip page": the guide's picture of a way
    test('a bus ride: when it leaves, strong, its badge and the next one\'s at the right end of its heading; a walk\'s directions at the far right of its row', async ({ page }) => {
        await pickPark(page);
        const best = page.locator('.trip-card').first();
        const ride = best.locator('li.trip-step', { has: page.locator('.trip-step-badges') });
        await expect(ride).toHaveCount(1);
        // The next half hour's answer in the place of the answer for leaving now
        await expect(page.locator('#trip-checking')).toHaveCount(0);
        // By the timetable until OASA has it: "~12:09", bold
        await expect(ride.locator('.trip-step-when [aria-hidden="true"]')).toHaveText(/^~\d\d:\d\d$/);
        expect(await ride.locator('.trip-step-when').evaluate(el => getComputedStyle(el).fontWeight)).toBe('700');
        await expect(ride.locator('.trip-step-head .bus-plate.pill-m')).toHaveText('040');
        const badges = ride.locator('.trip-step-badges');
        await expect(badges).not.toHaveClass(/trip-live/);
        await expect(badges.locator('.time-badge [aria-hidden="true"]').first()).toHaveText(/^\d+'$/);
        expect(Math.abs(await ride.evaluate(step => step.querySelector('.trip-step-head').getBoundingClientRect().right - step.querySelector('.trip-step-badges').getBoundingClientRect().right))).toBeLessThan(1);
        // The walk to its stop: plain words, and the walking figure as tall as the row, at its far right
        const walk = best.locator('li.trip-step', { hasText: 'Walk to' }).first();
        await expect(walk.getByRole('link')).toHaveCount(1);
        await expect(walk.getByRole('link', { name: /^Walking directions to .+ \(opens in a new tab\)$/ })).toBeVisible();
        const edges = await walk.evaluate(step => {
            const [row, button] = [step, step.querySelector('a')].map(el => el.getBoundingClientRect());
            return { right: row.right - button.right, height: row.height - button.height };
        });
        expect(Math.abs(edges.right)).toBeLessThan(1);
        expect(Math.abs(edges.height)).toBeLessThan(1);
        expect(await axe(page), 'axe-core violations').toEqual([]);
    });

    test('through a metro station\'s exits (decisions 51, 68): the walk to it says no way in, the station as its sign; the way out as its sign, a step of its own after the train', async ({ page }) => {
        await page.goto('/trip');
        await from(page).fill('Ομήρου 10');
        await list(page, 'from').first().click();
        await to(page).fill('Σύνταγμα');
        await list(page, 'to').first().click();
        const card = page.locator('.trip-card').first();
        const walk = card.locator('.trip-step').first();
        await expect(walk.locator('.station-sign')).toHaveText('Neos Kosmos');
        await expect(walk.locator('.trip-step-note')).toHaveText(/^About \d+ m$/);
        await expect(card).not.toContainText('Kassomouli');
        await page.getByRole('button', { name: 'Swap' }).click();
        await expect(card.locator('.trip-step', { hasText: 'Way out: Kassomouli/Ilia Iliou' }).locator('.exit-sign')).toHaveText('Kassomouli/Ilia Iliou');
        await page.goto('/el/trip');
        await expect(page.locator('.trip-card').first().locator('.trip-step', { hasText: 'Έξοδος: Κασομούλη/Ηλία Ηλιού' }).locator('.exit-sign')).toBeVisible();
        expect(await axe(page), 'axe-core violations').toEqual([]);
    });

    test('in Greek too', async ({ page }) => {
        await page.goto('/el/trip');
        await page.getByRole('combobox', { name: 'Από' }).fill('Μενελάου 45');
        await list(page, 'from').first().click();
        await page.getByRole('combobox', { name: 'Προς' }).fill('Συγγρού-Φιξ');
        await list(page, 'to').first().click();
        const best = page.locator('.trip-card').first();
        await expect(best.locator('.trip-total [aria-hidden="true"]')).toHaveText(/^\d+-\d+'$/);
        await expect(best.locator('.trip-total')).toHaveAccessibleName(/^\d+ έως \d+ λεπτά$/);
        await expect(best).toContainText('Ο καλύτερος στις περισσότερες αναχωρήσεις');
        await expect(best.locator('.bus-plate').first()).toBeVisible();
        await expect(page.locator('#trip-result > :last-child'), 'nothing under the answer').toHaveClass(/trip-card/);
    });

    test('?timing: how long the buses took here, then the next half hour, worked out after the answer', async ({ page }) => {
        await pickBoth(page, '/trip?timing');
        const box = page.locator('#trip-timing');
        await expect(box).toContainText(/Buses ready in \d+ ms · This answer in \d+ ms/);
        await expect(box.getByRole('status')).toHaveText(/^The next half hour, a departure every 2'.*: \d+ ms, one clear way$/);
        expect(await axe(page), 'axe-core violations').toEqual([]);
    });

    test('?timing: a trip changed while its half hour is worked out gets its own answer and half hour', async ({ page }) => {
        await pickBoth(page, '/trip?timing');
        await to(page).fill('Άλσος');
        await list(page, 'to').first().click();
        await expect(to(page)).toHaveValue(/Άλσος/);
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await expect(page.locator('#trip-half')).toHaveText(/\d+ ms, (one clear way|a decision on the way|it depends|no way found)$/);
    });

    // DESIGN.md, "The Trip page", and decision 53
    test.describe('with OASA\'s buses riding their routes', () => {
        test.use({ scenario: 'trip-ride' });

        test('a bus ride ends as a metro card: where to get off, OASA\'s minutes to there, and its stops, opened by tap or keyboard, kept open, each to its Buses page', async ({ page }) => {
            await pickPark(page);
            const ride = page.locator('.trip-card').first().locator('li.trip-step', { has: page.locator('.trip-step-badges.trip-live') });
            await expect(ride).toHaveCount(1);
            await expect(ride.locator('.leg-action')).toContainText(/^\s*Exit at \S/);
            const toggle = ride.getByRole('button', { name: /^\d+ stops?$/ });
            const stops = parseInt(await toggle.textContent(), 10);
            // OASA has the bus boarded there 2 minutes a stop later: no "~"
            await expect(ride.locator('.leg-ride > [aria-hidden="true"]').first()).toHaveText(`${stops * RIDE_STOP_MINUTES}'`);
            const list = ride.getByRole('list', { name: 'Stops on the way' });
            await expect(list).toBeHidden();
            await toggle.click();
            await expect(toggle).toHaveAttribute('aria-expanded', 'true');
            await expect(list.getByRole('listitem')).toHaveCount(stops + 1);
            await expect(list.getByRole('link').first()).toHaveAttribute('href', /^\/buses\?stop=\d+$/);
            expect(await axe(page), 'axe-core violations').toEqual([]);
            // Still open after the minute's redraw
            await page.clock.runFor(61_000);
            await expect(list).toBeVisible();
            // And closed again from the keyboard
            await toggle.focus();
            await page.keyboard.press('Enter');
            await expect(list).toBeHidden();
        });
    });

    test.describe('with OASA\'s live times', () => {
        test.use({ scenario: 'trip-live' });

        // The minutes of the first bus at each stop of the way shown with one, in the order shown
        const firstBuses = page => page.locator('.trip-card').first().locator('li.trip-stop').evaluateAll(stops => stops
            .map(stop => stop.querySelector('.header-badge-wrap .time-badge [aria-hidden="true"]')?.textContent)
            .filter(Boolean)
            .map(minutes => parseInt(minutes, 10)));
        // The page out of sight, or back, as when the phone locks or the app is switched
        const timeTravel = (page, hidden) => page.evaluate(hidden => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
            document.dispatchEvent(new Event('visibilitychange'));
        }, hidden);

        test('the way shown has its buses\' minutes, the stops by when their bus comes, asked as the Trip page\'s, each once', async ({ page }) => {
            const { asks } = await watchRequests(page);
            await pickBoth(page);
            const best = page.locator('.trip-card').first();
            await expect(best).toContainText('Any of these buses, whichever comes first:');
            await expect(best.locator('.trip-live .time-badge').first()).toBeVisible();
            await expect.poll(() => firstBuses(page)).not.toEqual([]);
            const minutes = await firstBuses(page);
            expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
            // One request a stop, the first saying it starts a search
            await page.waitForFunction(() => window.__pending === 0);
            const asked = await asks();
            expect(asked[0].for).toBe('plan-start');
            expect(asked.slice(1).map(a => a.for)).toEqual(asked.slice(1).map(() => 'plan'));
            expect(new Set(asked.map(a => a.code)).size).toBe(asked.length);
            // Any of the buses from 7 stops, all asked (10 at most:
            // test/trip-live.test.js), and the first bus's stop of the other
            // way, the 137 then any bus, there as early (a tie kept, decision 93)
            expect(asked.length).toBe(8);
            await expect(page.locator('#trip-live-status')).toBeHidden();
            expect(await axe(page), 'axe-core violations').toEqual([]);
            const walk = await keyboardWalk(page);
            expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
        });

        // An answer about the trip before isn't the new trip's: its way's
        // stops would all be asked at once, the first saying it starts a search
        test('the way shown timed for a trip, answered once another trip is picked, is dropped: none of its stops asked, the new trip\'s first saying it starts a search', async ({ page }) => {
            const { asks } = await watchRequests(page);
            const { hold, held, release } = await holdAnswers(page);
            await page.goto('/trip');
            await hold('live');
            await from(page).fill('Μενελάου 45');
            await list(page, 'from').first().click();
            await to(page).fill('Συγγρού-Φιξ');
            await list(page, 'to').first().click();
            // Its half hour in, the way shown is timed, and the answer waits
            await expect.poll(held).toBeGreaterThan(0);
            // Another trip, its half hour waiting too, so nothing of it is timed yet
            await hold('half');
            await to(page).fill('Σύνταγμα');
            await list(page, 'to').first().click();
            await page.waitForFunction(() => window.__pending === 0);
            const before = (await asks()).length;
            await release('live');
            expect((await asks()).slice(before), 'asked for the trip before').toEqual([]);
            await release('half');
            await expect.poll(async () => (await asks()).length).toBeGreaterThan(before);
            await page.waitForFunction(() => window.__pending === 0);
            const asked = (await asks()).slice(before);
            expect(asked[0].for).toBe('plan-start');
            expect(asked.filter(a => a.for === 'plan-start')).toHaveLength(1);
        });

        // DESIGN.md, "The Trip page", and decision 48
        test('a stop is the Buses page\'s row: its next bus under it, no star; opened from the keyboard, the rider\'s buses there, each with where it goes, still open as the minutes count down', async ({ page }) => {
            const { run } = await watchRequests(page);
            await pickBoth(page);
            const first = page.locator('.trip-card').first().locator('li.trip-stop.trip-live').first();
            await expect(first.locator('.header-badge-wrap .time-badge')).toBeVisible();
            const code = await first.locator('.stop-item').getAttribute('data-stop');
            // Found again by its code after each redraw
            const stop = page.locator(`li.trip-stop:has(.stop-item[data-stop="${code}"])`);
            await expect(stop.locator('.next-bus-line .bus-plate')).toBeVisible();
            await expect(stop.locator('.next-bus-dest')).toHaveText('SYNTAGMA');
            await expect(stop.locator('.stop-favourite')).toHaveCount(0);
            await expect(stop.getByRole('link', { name: /^Walking directions to .+ \(opens in a new tab\)$/ })).toBeVisible();
            const toggle = stop.locator('.stop-toggle');
            await expect(toggle).toHaveAttribute('aria-expanded', 'false');
            await toggle.focus();
            await page.keyboard.press('Enter');
            await expect(toggle).toHaveAttribute('aria-expanded', 'true');
            const buses = stop.locator('.arrival-row');
            await expect(buses.first()).toBeVisible();
            await expect(buses.first()).toContainText('SYNTAGMA');
            await expect(stop.getByRole('list', { name: /^Your buses at / })).toBeVisible();
            expect(await axe(page), 'axe-core violations').toEqual([]);
            // A minute on, the page has drawn the answer again (the row is a new
            // element, as the old one was marked; not while the keyboard is in
            // the answer, so it leaves first): the stop stays open
            await stop.locator('.stop-item').evaluate(row => { row.dataset.drawnBefore = 'yes'; });
            await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
            await run(61);
            await expect(stop.locator('.stop-item[data-drawn-before]')).toHaveCount(0);
            await expect(stop.locator('.stop-toggle')).toHaveAttribute('aria-expanded', 'true');
            await expect(stop.locator('.arrival-row').first()).toBeVisible();
        });

        // Decision 61 (Road · 14, Road · 9)
        test('with no signal, the times count down by themselves, even with the keyboard in the answer; a bus past its minute is gone, not 0\'', async ({ page }) => {
            await watchRequests(page);
            await pickBoth(page);
            await expect(page.locator('.trip-card').first().locator('.trip-live .time-badge').first()).toBeVisible();
            await page.waitForFunction(() => window.__pending === 0);
            // A stop whose first bus is 4 minutes or more away, by its code
            const codes = await page.locator('.trip-card').first().locator('li.trip-stop.trip-live').evaluateAll(stops => stops
                .map(stop => [stop.querySelector('.stop-item').dataset.stop, parseInt(stop.querySelector('.header-badge-wrap .time-badge [aria-hidden="true"]').textContent, 10)]));
            const [code, minutes] = codes.find(([, m]) => m >= 4);
            const stop = page.locator(`li.trip-stop:has(.stop-item[data-stop="${code}"])`);
            const badge = stop.locator('.header-badge-wrap .time-badge [aria-hidden="true"]');
            // No signal: every request hangs, as underground
            await page.route('**/*', () => {});
            // The keyboard in the answer, on the stop's button: the answer isn't drawn again
            await stop.locator('.stop-toggle').focus();
            await page.keyboard.press('Shift+Tab');
            await page.keyboard.press('Tab');
            await expect(stop.locator('.stop-toggle')).toBeFocused();
            await stop.locator('.stop-item').evaluate(row => { row.dataset.drawnBefore = 'yes'; });
            await page.clock.runFor(3 * 60_000);
            await expect(badge).toHaveText(`${minutes - 3}'`);
            await expect(stop.locator('.stop-item[data-drawn-before]')).toHaveCount(1);
            await expect(stop.locator('.stop-toggle')).toBeFocused();
            // A minute after its time (OASA's whole minutes): gone, not 0'
            await page.clock.runFor((minutes - 3) * 60_000);
            await expect(badge).toHaveText('0\'');
            await page.clock.runFor(60_000);
            await expect(stop.locator('.header-badge-wrap .time-badge')).toHaveCount(0);
            await expect(stop.locator('.stop-toggle')).toBeFocused();
        });

        test('asked again as their buses near, nothing while out of sight, paused after 10 minutes untouched until a tap', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            await pickBoth(page);
            await expect(page.locator('.trip-card').first().locator('.trip-live .time-badge').first()).toBeVisible();
            // Any of the buses from 7 stops, and the other way's first bus's
            // (the 137 then any bus, a tie kept, decision 93)
            await expect.poll(async () => (await asks()).length).toBe(8);
            await page.waitForFunction(() => window.__pending === 0);
            // A bus due within 10 minutes: its stop again after 30 s; none later than that
            await run(35);
            const again = (await asks()).length;
            expect(again).toBeGreaterThan(8);
            expect(again).toBeLessThan(16);
            // Out of sight: nothing, however long; back: the stops due, at once.
            // (Minutes at a time from here: a second at a time is for counting requests)
            const skip = async seconds => {
                await page.clock.runFor(seconds * 1000);
                await page.waitForFunction(() => window.__pending === 0);
            };
            await timeTravel(page, true);
            await skip(150);
            expect((await asks()).length).toBe(again);
            await timeTravel(page, false);
            await expect.poll(async () => (await asks()).length).toBeGreaterThan(again);
            // Untouched for 10 minutes: paused, and said
            await skip(610);
            await expect(page.locator('#trip-live-status')).toContainText('Live times paused to save data.');
            const paused = (await asks()).length;
            await skip(150);
            expect((await asks()).length).toBe(paused);
            // The clock runs again, for axe-core's own timers
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
            await page.getByRole('button', { name: 'Tap to refresh' }).click();
            await expect(page.locator('#trip-live-status')).toBeHidden();
            await expect.poll(async () => (await asks()).length).toBeGreaterThan(paused);
        });

        test('in Greek too', async ({ page }) => {
            await page.goto('/el/trip');
            await page.getByRole('combobox', { name: 'Από' }).fill('Μενελάου 45');
            await list(page, 'from').first().click();
            await page.getByRole('combobox', { name: 'Προς' }).fill('Συγγρού-Φιξ');
            await list(page, 'to').first().click();
            await expect(page.locator('.trip-card').first().locator('.trip-live .time-badge').first()).toBeVisible();
        });

        // Decision 62: from Μενελάου 45 to Syntagma at noon, any bus from
        // near the door first, then the 550 and the 040 to the M2
        test('the other ways are timed by OASA: their minutes and when they get there, their first bus\'s badge; its stop asked once, saying so', async ({ page }) => {
            const { asks } = await watchRequests(page);
            await page.goto('/trip');
            await from(page).fill('Μενελάου 45');
            await list(page, 'from').first().click();
            await to(page).fill('Σύνταγμα');
            await list(page, 'to').first().click();
            const others = page.locator('.route-option-label ~ .trip-card');
            await expect(others).toHaveCount(2);
            for (const other of await others.all()) {
                await expect(other.locator('.trip-live .time-badge')).toBeVisible();
                await expect(other.locator('.trip-arrives')).toHaveText(/^Arrive about \d\d:\d\d$/);
            }
            await page.waitForFunction(() => window.__pending === 0);
            const asked = await asks();
            expect(asked.filter(a => a.for === 'plan-start')).toHaveLength(1);
            expect(asked.some(a => a.for === 'plan-other')).toBe(true);
            expect(new Set(asked.map(a => a.code)).size, 'each stop once').toBe(asked.length);
            expect(await axe(page), 'axe-core violations').toEqual([]);
            const walk = await keyboardWalk(page);
            expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
        });

        // Decision 64, T18: from Μενελάου 45 to Syntagma at noon, as above
        test.describe('another way taken, before the rider has left', () => {
            const others = page => page.locator('#trip-result button.trip-take');
            const keys = async page => (await others(page).evaluateAll(buttons => buttons.map(b => b.dataset.way))).sort();
            const first = page => page.locator('.trip-card').first();
            const toSyntagma = async page => {
                await page.goto('/trip');
                await from(page).fill('Μενελάου 45');
                await list(page, 'from').first().click();
                await to(page).fill('Σύνταγμα');
                await list(page, 'to').first().click();
                await expect(others(page)).toHaveCount(2);
            };

            test('a tap makes it the way shown in full, the one it replaced among the other ways; a tap there takes it back; kept when the app opens again', async ({ page }) => {
                await toSyntagma(page);
                await expect(first(page)).not.toContainText('The way you picked');
                const before = await keys(page);
                const [taken] = before;
                await expect(others(page).first()).toHaveAccessibleName(/^Take this way: /);
                await page.locator(`button.trip-take[data-way="${taken}"]`).click();
                await expect(first(page)).toContainText('The way you picked');
                await expect(first(page).locator('.trip-step').first()).toBeVisible();
                await expect(page.locator(`button.trip-take[data-way="${taken}"]`), 'not among the others now').toHaveCount(0);
                const after = await keys(page);
                expect(after).toHaveLength(2);
                const replaced = after.find(key => !before.includes(key));
                expect(replaced, 'the way it replaced, to take back').toBeTruthy();
                expect(await axe(page), 'axe-core violations').toEqual([]);

                // The app closed and opened again: still the way picked
                await page.close();
                page = await page.context().newPage();
                await page.goto('/trip');
                await expect(to(page)).toHaveValue(/Syntagma/);
                await expect(first(page)).toContainText('The way you picked');
                await expect(page.locator(`button.trip-take[data-way="${taken}"]`)).toHaveCount(0);

                // Taken back: the half hour's own first, as it was
                await page.locator(`button.trip-take[data-way="${replaced}"]`).click();
                await expect(first(page)).not.toContainText('The way you picked');
                expect(await keys(page)).toEqual(before);
            });

            test('from the keyboard alone: Enter takes it, and the keyboard goes on to the way shown\'s heading', async ({ page }) => {
                await toSyntagma(page);
                const [taken] = await keys(page);
                const button = page.locator(`button.trip-take[data-way="${taken}"]`);
                await button.focus();
                await page.keyboard.press('Enter');
                await expect(first(page)).toContainText('The way you picked');
                await expect(first(page).locator('h2')).toBeFocused();
                const walk = await keyboardWalk(page);
                expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
            });

            test('in Greek too', async ({ page }) => {
                await page.goto('/el/trip');
                await page.getByRole('combobox', { name: 'Από' }).fill('Μενελάου 45');
                await list(page, 'from').first().click();
                await page.getByRole('combobox', { name: 'Προς' }).fill('Σύνταγμα');
                await list(page, 'to').first().click();
                await expect(others(page)).toHaveCount(2);
                await expect(others(page).first()).toHaveAccessibleName(/^Πάρε αυτόν τον δρόμο: /);
                await others(page).first().click();
                await expect(first(page)).toContainText('Ο δρόμος που διάλεξες');
                expect(await axe(page), 'axe-core violations').toEqual([]);
            });
        });

        test('a bus ride OASA has coming: its time without "~", its badges marked as OASA\'s', async ({ page }) => {
            await pickPark(page);
            const ride = page.locator('.trip-card').first().locator('li.trip-step', { has: page.locator('.trip-step-badges') });
            await expect(ride.locator('.trip-step-badges.trip-live .time-badge').first()).toBeVisible();
            await expect(ride.locator('.trip-step-when')).toHaveText(/^\d\d:\d\d$/);
        });

        test.describe('followed by My location (decision 45)', () => {
            test.use({ location: { at: MENELAOU_45 } });

            // From where the location is, Menelaou 45, to Syggrou-Fix, with
            // its stops asked and the clock stopped: any bus's 7 stops, and
            // the first bus's of the other way, the 137 then any bus, there
            // as early (a tie kept, decision 93)
            const hereToFix = async (page, run, asks) => {
                await page.goto('/trip');
                await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'true');
                await to(page).fill('Συγγρού-Φιξ');
                await list(page, 'to').first().click();
                await expect(page.locator('.trip-card').first().locator('.trip-live .time-badge').first()).toBeVisible();
                await expect.poll(async () => (await asks()).length).toBe(8);
                await run(1);
            };

            // The way: 8 minutes' walk to Kyanous Stavros for any of its
            // buses. OFF_THE_WAY, 500 m south, is over 300 m from that walk
            // and from the buses' roads: off the way (decision 50)
            test('off the way: planned again a minute on, and 2 minutes after the last plan, the answer kept meanwhile, only stops new to its way asked at once', async ({ page }) => {
                const { asks, run } = await watchRequests(page);
                const plans = await watchPlans(page);
                await hereToFix(page, run, asks);
                expect((await plans()).map(({ lat, lng }) => ({ lat, lng }))).toEqual([MENELAOU_45]);
                // The answer is never taken away to be worked out again, nor
                // swapped for the one for leaving now while its half hour is
                await page.evaluate(() => new MutationObserver(() => {
                    window.__blank ||= Boolean(document.querySelector('#trip-result .trip-intro, #trip-checking'));
                }).observe(document.getElementById('trip-result'), { childList: true, subtree: true }));

                // 350 m aside at once: off the way, but not before 2 minutes
                // after the last plan. The clock stops as it's planned again,
                // so its stops are asked while those it kept were asked a moment ago
                await moveTo(page, OFF_THE_WAY);
                await run(100);
                expect(await plans()).toHaveLength(1);
                for (let i = 0; i < 30 && (await plans()).length < 2; i++) await run(1);
                const [first, again] = await plans();
                expect({ lat: again.lat, lng: again.lng }).toEqual(OFF_THE_WAY);
                expect(again.at - first.at).toBeGreaterThanOrEqual(120_000);
                expect(again.at - first.at).toBeLessThan(122_000);
                await expect.poll(async () => (await asks()).some(a => a.for === 'plan-moved')).toBe(true);
                await page.waitForFunction(() => window.__pending === 0);
                await expect(page.locator('.trip-card').first().locator('.trip-live .time-badge').first()).toBeVisible();
                expect(await page.evaluate(() => window.__blank), 'the answer stays').toBe(false);

                // Asked at once: only the stops the first way didn't have, the
                // first saying it was planned again, and no new search
                const all = await asks();
                const before = new Set(all.filter(a => a.at < again.at).map(a => a.code));
                const after = all.filter(a => a.at >= again.at);
                expect(after.length).toBeGreaterThan(0);
                expect(after.filter(a => before.has(a.code)), 'stops kept, asked on their tiers').toEqual([]);
                expect(after.map(a => a.for)).toEqual(['plan-moved', ...after.slice(1).map(() => 'plan')]);
                // Kept: asked again on their tiers from here
                await run(35);
                expect((await asks()).slice(all.length).some(a => before.has(a.code))).toBe(true);
            });

            // The minute's refresh while that search is still out isn't a new
            // trip: the answer would be taken away to be worked out again, and
            // every stop asked again, the first saying a search started
            test('off the way, the minute\'s refresh before the answer planned again comes: the answer kept, not started over', async ({ page }) => {
                const { asks, run } = await watchRequests(page);
                const plans = await watchPlans(page);
                const { hold, release } = await holdAnswers(page);
                await hereToFix(page, run, asks);
                await page.evaluate(() => new MutationObserver(() => {
                    window.__blank ||= Boolean(document.querySelector('#trip-result .trip-intro, #trip-checking'));
                }).observe(document.getElementById('trip-result'), { childList: true, subtree: true }));
                // The searches' answers for leaving now held back from here
                await hold('options');
                await moveTo(page, OFF_THE_WAY);
                for (let i = 0; i < 150 && (await plans()).length < 2; i++) await run(1);
                const [, again] = await plans();
                expect({ lat: again.lat, lng: again.lng }).toEqual(OFF_THE_WAY);
                // A minute on, its answer still out: a refresh has come by
                await run(61);
                await release('options');
                await expect.poll(async () => (await asks()).some(a => a.at >= again.at)).toBe(true);
                await page.waitForFunction(() => window.__pending === 0);
                await expect(page.locator('.trip-card').first().locator('.trip-live .time-badge').first()).toBeVisible();
                expect(await page.evaluate(() => window.__blank), 'the answer stays').toBe(false);
                const after = (await asks()).filter(a => a.at >= again.at);
                expect(after[0].for, 'planned again, not started over').toBe('plan-moved');
                expect(after.filter(a => a.for === 'plan-start')).toEqual([]);
            });

            test('not planned again out of sight, but at once back in sight; still for 10 minutes, paused; moving on resumes, and off the way after that long without a fix plans again at once', async ({ page }) => {
                const { asks, run } = await watchRequests(page);
                const plans = await watchPlans(page);
                await hereToFix(page, run, asks);
                const skip = async seconds => {
                    await page.clock.runFor(seconds * 1000);
                    await page.waitForFunction(() => window.__pending === 0);
                };
                await timeTravel(page, true);
                await moveTo(page, OFF_THE_WAY);
                await skip(150);
                expect(await plans()).toHaveLength(1);
                await timeTravel(page, false);
                await expect.poll(async () => (await plans()).length).toBe(2);
                await expect(page.locator('.trip-card').first().locator('.trip-live .time-badge').first()).toBeVisible();

                // Still and untouched for 10 minutes: paused. Moving on
                // resumes the live times (decision 50); back at Menelaou 45,
                // off the new way after that long without a fix, it's planned
                // again at once
                await skip(610);
                const status = page.locator('#trip-live-status');
                await expect(status).toContainText('Live times paused to save data.');
                const paused = (await asks()).length;
                await moveTo(page, MENELAOU_45);
                await skip(2);
                await expect(status).not.toContainText('paused');
                await expect.poll(async () => (await plans()).length).toBe(3);
                await expect.poll(async () => (await asks()).length).toBeGreaterThan(paused);
                await page.clock.resume();
            });
        });
    });

    // Decision 64: from Μενελάου 45 to Syntagma at noon, any bus from near
    // the door first, then the Α2 and the 040 to the M2, every bus 12
    // minutes or more away, so each stop is asked again only each minute or
    // two; asked as another way is taken, the Α2's first bus has gone
    test.describe('another way taken, checked on the tap', () => {
        test.use({ scenario: 'trip-gone' });
        const others = page => page.locator('#trip-result button.trip-take');
        const way = (page, line) => others(page).filter({ has: page.locator('.bus-plate', { hasText: new RegExp(`^${line}$`) }) });
        const first = page => page.locator('.trip-card').first();
        const takes = async asks => (await asks()).filter(a => a.for === 'plan-take');
        const toSyntagma = async (page, run) => {
            await page.goto('/trip');
            await from(page).fill('Μενελάου 45');
            await list(page, 'from').first().click();
            await to(page).fill('Σύνταγμα');
            await list(page, 'to').first().click();
            await expect(others(page)).toHaveCount(2);
            for (const line of ['Α2', '040']) await expect(way(page, line).locator('.trip-live .time-badge')).toBeVisible();
            await page.waitForFunction(() => window.__pending === 0);
            await run(1);
        };

        test('an answer under 30 s old: taken at once, nothing asked; older, its first bus\'s stop asked once, then taken; its bus gone, not taken, said, and the ways worked out again', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const plans = await watchPlans(page);
            // How many half hours the page asks its searches for
            await page.addInitScript(() => {
                window.__halves = 0;
                const post = Worker.prototype.postMessage;
                Worker.prototype.postMessage = function (data, ...rest) {
                    if (data?.half === true) window.__halves++;
                    return post.call(this, data, ...rest);
                };
            });
            const halves = () => page.evaluate(() => window.__halves);
            await toSyntagma(page, run);
            const own = await others(page).evaluateAll(buttons => buttons.map(b => b.dataset.way));
            // The half hour's own way, taken back: the one key not among the others before
            const back = async () => {
                const now = await others(page).evaluateAll(buttons => buttons.map(b => b.dataset.way));
                const replaced = now.find(key => !own.includes(key));
                await page.locator(`button.trip-take[data-way="${replaced}"]`).click();
                await expect(first(page)).not.toContainText('The way you picked');
                expect((await others(page).evaluateAll(buttons => buttons.map(b => b.dataset.way))).sort()).toEqual([...own].sort());
            };

            // Fresh: at once
            await way(page, '040').click();
            await expect(first(page)).toContainText('The way you picked');
            expect(await takes(asks)).toEqual([]);
            await back();

            // 35 s on (nothing asked again meanwhile): the 040's stop asked once, its bus still coming, taken
            await run(35);
            const before = (await asks()).length;
            await way(page, '040').click();
            await expect(first(page)).toContainText('The way you picked');
            const checked = await takes(asks);
            expect(checked).toHaveLength(1);
            expect((await asks()).slice(before), 'nothing else asked').toEqual(checked);
            await back();

            // The Α2's bus gone by now, from the keyboard: not taken, said
            // above the answer, the keyboard still on it; the ways worked out again
            await way(page, 'Α2').focus();
            await page.keyboard.press('Enter');
            await expect(page.locator('.notice')).toContainText('Its bus has gone, so that way wasn’t taken.');
            await expect(first(page)).not.toContainText('The way you picked');
            await expect(way(page, 'Α2')).toBeFocused();
            expect(await takes(asks)).toHaveLength(2);
            expect(new Set((await takes(asks)).map(a => a.code)).size, 'each its own stop').toBe(2);
            expect(await halves(), 'the half hour worked out again').toBe(2);
            expect(await plans(), 'from the same start').toHaveLength(1);
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });

        test('while its stop is asked, the card says so and does nothing; with no answer in 5 s, taken on the answer there is', async ({ page }) => {
            const { run } = await watchRequests(page);
            await toSyntagma(page, run);
            await run(35);
            let release;
            const held = new Promise(resolve => { release = resolve; });
            await page.route('**/api/arrivals?*for=plan-take*', async route => { await held; await route.continue(); });
            await way(page, 'Α2').click();
            await expect(way(page, 'Α2')).toHaveAttribute('aria-disabled', 'true');
            await expect(way(page, 'Α2')).toContainText('Checking…');
            await expect(way(page, 'Α2').locator('.trip-take-chevron')).toHaveCount(0);
            await expect(way(page, '040')).toHaveAttribute('aria-disabled', 'false');
            // A second tap, on it or another, does nothing meanwhile
            await way(page, '040').click();
            await expect(first(page)).not.toContainText('The way you picked');
            await page.clock.runFor(5000);
            await expect(first(page)).toContainText('The way you picked');
            await expect(first(page).locator('.bus-plate', { hasText: /^Α2$/ }).first()).toBeVisible();
            release();
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });
    });

    // Decision 72: from Μενελάου 65 to Evangelismos at noon, the half hour's
    // any bus from near the door first, then the Α2 and the 040 to the M3 at Syntagma;
    // every bus 40 minutes later but the Α2's, so the Α2 to the M3 leads
    test.describe('another way quicker by OASA\'s live times', () => {
        test.use({ scenario: 'trip-lead' });
        const first = page => page.locator('.trip-card').first();

        for (const [lang, path, fromLabel, toLabel, evangelismos, said] of [
            ['English', '/trip', 'From', 'To', 'Ευαγγελισμός', 'Quicker right now, by OASA\'s live times.'],
            ['Greek', '/el/trip', 'Από', 'Προς', 'Ευαγγελισμός', 'Πιο γρήγορα αυτή τη στιγμή, με τις ώρες του ΟΑΣΑ.'],
        ]) {
            test(`${lang}: it leads, said above it, with its minutes and when it gets there; the half hour's own among the other ways; it stays as the minutes go by`, async ({ page }) => {
                const { run } = await watchRequests(page);
                await page.goto(path);
                await page.getByRole('combobox', { name: fromLabel }).fill('Μενελάου 65');
                await list(page, 'from').first().click();
                await page.getByRole('combobox', { name: toLabel }).fill(evangelismos);
                await list(page, 'to').first().click();
                await expect(page.locator('.trip-intro')).toHaveText(said);
                await expect(first(page).locator('.bus-plate', { hasText: /^Α2$/ }).first()).toBeVisible();
                await expect(first(page).locator('.trip-arrives')).toBeVisible();
                const others = page.locator('#trip-result button.trip-take');
                await expect(others).toHaveCount(2);
                await expect(others.filter({ has: page.locator('.bus-plate', { hasText: /^550$/ }) }), 'any bus from near the door').toHaveCount(1);
                await page.waitForFunction(() => window.__pending === 0);
                // A minute and a half of OASA's answers coming again: still the Α2's
                await run(90);
                await expect(page.locator('.trip-intro')).toHaveText(said);
                await expect(first(page).locator('.bus-plate', { hasText: /^Α2$/ }).first()).toBeVisible();
                await page.clock.resume();
                expect(await axe(page), 'axe-core violations').toEqual([]);
                const walk = await keyboardWalk(page);
                expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
            });
        }
    });

    // The tram ride of 7 Dec 2026: a way found before midnight, ridden
    // after it, was timed against the new day's clock: a 1,428' wait in its
    // strip once on the M3 at 00:13. From Syntagma, where the location is,
    // to Syggrou-Fix at 23:58 on a Wednesday: the M2 at 00:06, there at 00:09
    test.describe('followed past midnight', () => {
        test.use({ now: '2026-10-21T23:58:00+03:00' });

        test('a way found before midnight and ridden after it: timed on its own day\'s clock, there by 00:09, no day-long wait in its strip', async ({ page }) => {
            const { run } = await watchRequests(page);
            await page.goto('/trip');
            await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'true');
            await to(page).fill('Συγγρού-Φιξ');
            await list(page, 'to').first().click();
            const card = page.locator('.trip-card').first();
            await expect(card).toContainText('M2');
            const acropolis = { lat: RAIL.stations.acropolis.coords[0], lng: RAIL.stations.acropolis.coords[1] };
            // Followed from the start, a few metres on
            await run(1);
            await moveTo(page, { lat: RAIL.stations.syntagma.coords[0] + 0.0003, lng: RAIL.stations.syntagma.coords[1] });
            await run(1);
            await expect(page.locator('#trip-from-status')).toHaveText('Following your ride');
            // At 00:06:40, on the M2 a stop on, a position each second: on
            // the ride once off the walk for a minute (boarded unseen)
            await run(8 * 60 + 38);
            await moveTo(page, acropolis);
            for (let i = 0; i < 62; i++) {
                await page.evaluate(() => window.__sendPosition());
                await run(1);
            }
            await expect(card.locator('[aria-current="step"]')).toContainText('M2');
            await expect(card.locator('h2.trip-total')).toContainText(/Arrive about 00:0[89]/);
            // Its strip: the walk done (drawn still), the ride, the walk; no wait
            await expect(card.locator('.way-strip-ride')).toHaveCount(1);
            await expect(card.locator('.way-strip-wait')).toHaveCount(0);
            await page.clock.resume();
        });
    });

    // Decision 96 (the ride of 14 Dec 2026): from near Korydallos to
    // Syggrou-Fix at 23:45 on a Wednesday, the M3 then the M2, there at
    // 00:26, is caught leaving by 23:55, as the M2's last trains go; the M3
    // then the T6, there at 00:39, the way the half hour stands for, comes
    // next. By 23:56 the T6's last trams have gone too
    test.describe('near the end of service', () => {
        test.use({ now: '2026-10-21T23:45:00+03:00' });

        test('the last chance to get there sooner first, "Leave by 23:55" above it; a minute past then, gone, as it depends', async ({ page }) => {
            await page.goto('/trip?from=37.9775,23.6522&from-name=Korydallos&to=syggrou-fix');
            const intro = page.locator('#trip-result .trip-intro');
            const cards = page.locator('#trip-result .trip-card');
            await expect(intro).toHaveText('Leave by 23:55: the last chance to get there this way.');
            await expect(cards.first()).toContainText('toward Elliniko');
            await expect(cards.nth(1)).toContainText('T6');
            expect(await axe(page)).toEqual([]);
            // 23:55:30: still, the departure tried a minute ago counting
            await page.clock.fastForward('10:30');
            await expect(cards.first()).toContainText('toward Elliniko');
            await expect(intro).toHaveText('Leave by 23:55: the last chance to get there this way.');
            // 23:56:30: gone
            await page.clock.fastForward('01:00');
            await expect(intro).toHaveText('It depends on when you leave.');
            await expect(cards.first()).not.toContainText('toward Elliniko');
        });
    });

    test.describe('followed along the way (decision 50)', () => {
        test.use({ location: { at: MENELAOU_45 } });

        // From Menelaou 45, where the location is, to the park at noon: the
        // walk to Pl. Dabaki, the 040 to Syggrou-Fix (no bus on the test
        // data's live times there), the walk to the station, the M2 one stop
        // to Neos Kosmos, the walk to the park; with the 040's stop asked and
        // the clock stopped. Gives where each ride's stops are, and the 040's stop
        const hereToPark = async (page, run, asks, liveWay) => {
            await page.goto('/trip');
            await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'true');
            await to(page).fill('Άλσος');
            await list(page, 'to').first().click();
            await expect(page.locator('.trip-card').first()).toContainText('040');
            await expect.poll(async () => (await asks()).length).toBeGreaterThan(0);
            await page.waitForFunction(() => window.__pending === 0);
            await expect.poll(liveWay).not.toBeNull();
            await run(1);
            const { rides } = await liveWay();
            expect(rides.map(ride => ride.line)).toEqual(['040', 'M2']);
            const [bus, metro] = rides.map(ride => ride.along.map(([lat, lng]) => ({ lat, lng })));
            expect(bus.length).toBeGreaterThan(2);
            return { bus, metro, board: rides[0].board.id.slice('bus:'.length), alight: rides[0].alight.id.slice('bus:'.length) };
        };
        const east = (at, metres) => ({ lat: at.lat, lng: at.lng + metres / (111_195 * Math.cos(at.lat * Math.PI / 180)) });
        const status = page => page.locator('#trip-from-status');
        const card = page => page.locator('.trip-card').first();
        const current = page => card(page).locator('[aria-current="step"]');
        const done = page => card(page).locator('.trip-step-done');

        test('walking is quicker: its minutes from where the rider is with each fix, with no new search (decision 92)', async ({ page }) => {
            const { run } = await watchRequests(page);
            const plans = await watchPlans(page);
            await page.goto('/trip');
            await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'true');
            // Μενελάου 105, 530 m along the street
            await to(page).fill('Μενελάου 105');
            await list(page, 'to').first().click();
            const total = card(page).locator('h2.trip-total');
            await expect(total).toContainText('about 9 minutes on foot');
            await expect(card(page)).toContainText('Walking is quicker for this trip.');
            await page.waitForFunction(() => window.__pending === 0);
            const planned = (await plans()).length;
            await run(1);
            // 300 m on along the street: 4 minutes left, no new search
            await moveTo(page, east(MENELAOU_45, 300));
            await expect(total).toContainText('about 4 minutes on foot');
            await run(1);
            expect(await plans()).toHaveLength(planned);
        });

        test('standing at a later stop of the bus than the way\'s: waiting there, the way timed from that stop and its stop asked; on the bus once it moves on (decision 92)', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const liveWay = await watchLive(page);
            const { bus, board } = await hereToPark(page, run, asks, liveWay);
            await moveTo(page, bus[0]);
            await run(1);
            await moveTo(page, bus[1]);
            await run(1);
            await expect.poll(async () => (await liveWay()).rides[0].wayBoard?.id).toBe(`bus:${board}`);
            const there = (await liveWay()).rides[0].board.id.slice('bus:'.length);
            expect(there).not.toBe(board);
            await expect.poll(async () => (await asks()).some(a => a.code === there)).toBe(true);
            await expect(current(page)).toContainText('040');
            // The bus leaves: on it, timed from where it is, the way's own again
            await moveTo(page, bus[2], RIDING);
            await run(1);
            await expect.poll(async () => (await liveWay()).rides[0].wayBoard).toBeUndefined();
            await expect(current(page)).toContainText('040');
        });

        test('each fix places the rider: the step marked and said, the steps done greyed, the heading when they arrive; nothing planned again, the stop boarded at not asked again', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const plans = await watchPlans(page);
            const liveWay = await watchLive(page);
            const { bus, metro, board, alight } = await hereToPark(page, run, asks, liveWay);
            await expect(current(page)).toHaveCount(0);
            await expect(status(page)).toHaveText('');
            await expect(card(page).locator('h2.trip-total')).not.toContainText('Arrive about');

            // At the stop: left the start, waiting for the 040; the walk done
            await moveTo(page, bus[0]);
            await run(1);
            await expect(status(page)).toHaveText('Following your ride');
            await expect(current(page)).toHaveCount(1);
            await expect(current(page)).toContainText('040');
            await expect(done(page)).toHaveCount(1);
            await expect(done(page)).toContainText('Walk to');
            await expect(card(page).locator('h2.trip-total')).toContainText('Arrive about');
            // Drawn, not only said: the bar in the brand colour down the
            // step's left, its whole height, in the card's padding, clear of
            // the way's rail (decisions 50 and 78)
            await expect(async () => {
                const bar = await current(page).evaluate(step => {
                    const after = getComputedStyle(step, '::after');
                    const brand = document.createElement('span');
                    brand.style.color = 'var(--wh-brand-dot)';
                    step.append(brand);
                    const colour = getComputedStyle(brand).color;
                    brand.remove();
                    return {
                        drawn: after.content !== 'none', colour: after.backgroundColor, brand: colour,
                        width: parseFloat(after.width), height: parseFloat(after.height), tall: step.getBoundingClientRect().height,
                        left: parseFloat(after.left),
                    };
                });
                expect(bar.drawn).toBe(true);
                expect(bar.colour).toBe(bar.brand);
                expect(bar.width).toBeGreaterThan(2);
                expect(Math.abs(bar.height - bar.tall)).toBeLessThan(1);
                expect(bar.left, 'in the card\'s padding').toBeLessThan(0);
            }).toPass({ timeout: 5_000 });

            // On the bus, two stops on: still the 040's step; the stop it
            // boarded at is behind the rider, so no longer asked, and the
            // stop they get off is asked for their own bus (decision 50) on
            // its tiers, as the Trip page's: it was asked from the start,
            // for the bus's time there (decision 53), so it isn't new; no new plan
            const boarded = (await asks()).length;
            expect((await asks()).find(a => a.code === alight)).toMatchObject({ for: 'plan' });
            await moveTo(page, bus[2], RIDING);
            await run(35);
            await expect(current(page)).toContainText('040');
            const since = (await asks()).slice(boarded);
            expect(since.map(a => a.code)).not.toContain(board);
            expect(since.filter(a => a.code === alight).every(a => a.for === 'plan')).toBe(true);
            expect(await plans()).toHaveLength(1);

            // Off at its last stop, 50 m from the station: the walk to it is
            // the step, as 20 m is the nearest a fix counts as there (decision
            // 60); at the station, the M2's card is; at Neos Kosmos, the walk
            // to the park, its way out behind the rider (decision 51); there, arrived
            await moveTo(page, bus.at(-1));
            await run(1);
            await expect(current(page)).toContainText('Walk to');
            await expect(done(page)).toHaveCount(2);
            await moveTo(page, metro[0]);
            await run(1);
            await expect(current(page)).toContainText('M2');
            await expect(done(page)).toHaveCount(3);
            await moveTo(page, metro.at(-1));
            await run(1);
            await expect(current(page)).toContainText('Walk to Άλσος');
            await expect(done(page)).toHaveCount(5);
            await expect(done(page).filter({ hasText: 'Way out: ' })).toHaveCount(1);
            // The walks behind the rider say no distance (decision 68)
            await expect(done(page).filter({ hasText: 'Walk to' }).locator('.trip-step-note')).toHaveCount(0);
            await moveTo(page, PARK);
            await run(1);
            await expect(current(page)).toHaveCount(0);
            await expect(done(page)).toHaveCount(6);
            expect(await plans()).toHaveLength(1);
            await expect(status(page)).toHaveText('Following your ride');
            // axe-core waits for what's animating, which a stopped clock never lets settle
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });

        // Road · 15, decision 67: from Menelaou 45 to Syggrou-Fix, any of the
        // buses from the stops near the door, the way's own the 126 from
        // 340081; the rider walks to another of its stops, 240047, and rides
        // the 910 from there, along another road
        test('on one of "Any of these buses" from another of its stops: followed on it, and the way becomes that bus\'s ride, Exit at where it gets off; nothing planned again', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const plans = await watchPlans(page);
            const liveWay = await watchLive(page);
            await page.goto('/trip');
            await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'true');
            await to(page).fill('Συγγρού-Φιξ');
            await list(page, 'to').first().click();
            await expect(card(page)).toContainText('Any of these buses');
            await expect.poll(async () => (await asks()).length).toBeGreaterThan(0);
            await page.waitForFunction(() => window.__pending === 0);
            await expect.poll(liveWay).not.toBeNull();
            await run(1);
            const own = (await liveWay()).rides.at(-1);
            const ride = own.any.find(r => r.line === '910' && r.board === 'bus:240047');
            expect(ride && own.board.id).not.toBe('bus:240047');
            const stops = ride.along.map(([lat, lng]) => ({ lat, lng }));

            // At its stop, then two stops on the 910
            await moveTo(page, stops[0]);
            await run(1);
            await expect(status(page)).toHaveText('Following your ride');
            await moveTo(page, stops[1]);
            await run(1);
            await moveTo(page, stops[2]);
            await run(35);
            await expect(card(page)).not.toContainText('Any of these buses');
            await expect(current(page)).toContainText('910');
            await expect(current(page).locator('.leg-action')).toContainText('Exit at');
            await expect.poll(async () => (await liveWay()).rides.at(-1)).toMatchObject({ line: '910', boarded: true, board: { id: 'bus:240047' } });
            expect(await plans()).toHaveLength(1);
            await expect(status(page)).toHaveText('Following your ride');
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });

        // Decision 91, as on the road on 4 Dec 2026 (the 057 and the 12 from
        // ΟΜΟΝΟΙΑ): two of "Any of these buses" leave one stop along the same
        // road, so distance takes the rider for the first; the second's bus
        // moved with them, by its positions, which this spec answers itself
        // on the page's clock. With OASA's buses named by the ways' lines,
        // each riding its route ('trip-ride')
        test.describe('the bus moved with (decision 91)', () => {
            test.use({ scenario: 'trip-ride' });

            test('on one of "Any of these buses" sharing the road with another: taken for the other by distance, then on the one whose bus moved with them', async ({ page }) => {
                const { run } = await watchRequests(page);
                const liveWay = await watchLive(page);
                /** @type {{ routes: string[], fulfil: (answer: object) => Promise<void> }[]} */
                const held = [];
                await page.route('**/api/bus-positions?*', route => {
                    held.push({ routes: new URL(route.request().url()).searchParams.get('routes').split(','), fulfil: json => route.fulfill({ json }) });
                });
                await page.goto('/trip');
                await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'true');
                await to(page).fill('Συγγρού-Φιξ');
                await list(page, 'to').first().click();
                await expect(card(page)).toContainText('Any of these buses');
                await page.waitForFunction(() => window.__pending === 0);
                await expect.poll(liveWay).not.toBeNull();
                await run(1);
                // Two of its lines from one stop to the same next one, not one of
                // its stops (where the rider would still be waiting): distance's
                // pick the first of them, as follow.js takes the first as near
                // (from 340082, the 10 and the 106)
                const { any } = (await liveWay()).rides.at(-1);
                const boards = new Set(any.map(r => String(r.along[0])));
                const same = (a, b) => a.board === b.board && a.line !== b.line && String(a.along[1]) === String(b.along[1]) && !boards.has(String(a.along[1]));
                const first = any.find(a => any.some(b => b !== a && same(a, b)));
                expect(first, 'two of its lines sharing the road from a stop, in the test data').toBeDefined();
                const second = any.find(b => b !== first && same(first, b));
                const [stop, next] = first.along.slice(0, 2).map(([lat, lng]) => ({ lat, lng }));
                const routes = (await (await page.request.get(`/api/arrivals?stops=${first.board.slice('bus:'.length)}`)).json()).stops[first.board.slice('bus:'.length)].arrivals;
                const theirs = routes.find(a => a.line === second.line).route;

                // At the stop, then on the road to the next one, 35 s on
                await moveTo(page, stop);
                await run(1);
                const atStop = await page.evaluate(() => Date.now());
                await run(35);
                await moveTo(page, next);
                const atNext = await page.evaluate(() => Date.now());
                await run(1);
                await expect(current(page)).toContainText(first.line);
                // Asked at the stop, as a bus of its lines is due there within
                // 2' (the 106 in 1'), and again on the road 35 s on, every 30 s
                // (decision 91): the latest answer is the one that counts
                await expect.poll(() => held.length).toBe(2);
                for (const asked of held) {
                    expect(asked.routes).toContain(theirs);
                    expect(asked.routes.length).toBeLessThanOrEqual(4);
                }
                const [atTheStop, onTheRoad] = held;
                await atTheStop.fulfil({ routes: Object.fromEntries(atTheStop.routes.map(route => [route, { buses: [], updated: 0, stale: false }])) });
                // The second's bus at the stop with them, then at the next with them
                const heading = Math.atan2((next.lng - stop.lng) * Math.cos(stop.lat * Math.PI / 180), next.lat - stop.lat) * 180 / Math.PI;
                const bus = [[stop, atStop], [next, atNext]].map(([{ lat, lng }, at]) => ({ vehicle: '777', lat, lng, heading: (heading + 360) % 360, at }));
                await onTheRoad.fulfil({ routes: Object.fromEntries(onTheRoad.routes.map(route => [route, { buses: route === theirs ? bus : [], updated: 0, stale: false }])) });
                await run(1);
                await expect(current(page)).toContainText(second.line);
                await expect.poll(async () => (await liveWay()).rides.at(-1)).toMatchObject({ line: second.line, boarded: true, board: { id: second.board } });
                // Known: nothing more asked as the ride goes on
                await run(65);
                expect(held).toHaveLength(2);
            });
        });

        // Road · 10, decision 63
        test('on foot, the other ways are worked out from where the rider is, and timed: those drawn, the soonest there first', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const liveWay = await watchLive(page);
            const onward = await watchOnward(page);
            const { bus } = await hereToPark(page, run, asks, liveWay);
            expect(await onward()).toBeNull();
            const others = page.locator('.route-option-label ~ .trip-card');
            // A third of the way to the 040's stop: left the start, walking
            const walking = { lat: MENELAOU_45.lat + (bus[0].lat - MENELAOU_45.lat) / 3, lng: MENELAOU_45.lng + (bus[0].lng - MENELAOU_45.lng) / 3 };
            await moveTo(page, walking);
            await run(1);
            await expect(status(page)).toHaveText('Following your ride');
            await expect.poll(async () => (await onward())?.length ?? -1).toBeGreaterThan(0);
            const found = await onward();
            await expect(others).toHaveCount(found.length);
            const clock = at => `Arrive about ${String(Math.floor(at / 3600) % 24).padStart(2, '0')}:${String(Math.floor(at / 60) % 60).padStart(2, '0')}`;
            await expect(others.locator('.trip-arrives')).toHaveText(found.map(other => other.option.arrives).sort((a, b) => a - b).map(clock));
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });

        // Decision 64
        test('on foot, another way tapped: planned again from where the rider is, that way first, followed', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const plans = await watchPlans(page);
            const liveWay = await watchLive(page);
            const onward = await watchOnward(page);
            const { bus } = await hereToPark(page, run, asks, liveWay);
            const walking = { lat: MENELAOU_45.lat + (bus[0].lat - MENELAOU_45.lat) / 3, lng: MENELAOU_45.lng + (bus[0].lng - MENELAOU_45.lng) / 3 };
            await moveTo(page, walking);
            await run(1);
            await expect.poll(async () => (await onward())?.length ?? -1).toBeGreaterThan(0);
            const buttons = page.locator('#trip-result button.trip-take');
            await expect(buttons).toHaveCount((await onward()).length);
            // One with a change, which the half hour from there has too (the
            // soonest, the 137 straight there, it doesn't: taken, the half
            // hour's own way would be first, as it's lost, decision 64)
            const tapped = (await onward()).find(way => way.option.rides.length > 1);
            const lines = tapped.option.rides.map(ride => ride.line);
            expect(lines).not.toEqual(['040', 'M2']);
            await page.locator(`button.trip-take[data-way="${tapped.key}"]`).click();
            await expect.poll(plans).toHaveLength(2);
            expect((await plans())[1], 'from where the rider is').toMatchObject(walking);
            await run(1);
            await expect.poll(async () => (await liveWay())?.rides.map(ride => ride.line)).toEqual(lines);
            await expect(page.locator('.notice')).toHaveCount(0);
            await expect(status(page)).toHaveText('Following your ride');
            await expect(current(page)).toHaveCount(1);
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });

        // Decision 95
        test('on foot, another way much slower than the rider\'s is its card all the same, its heading saying how much slower, reached from the keyboard', async ({ page }) => {
            // The soonest way found from where the rider is, made 9′ later than theirs
            await page.addInitScript(() => {
                const listen = Worker.prototype.addEventListener;
                Worker.prototype.addEventListener = function (type, fn, ...rest) {
                    const heard = type !== 'message' ? fn : event => {
                        const live = event.data?.live;
                        if (live?.others?.length && live.way) {
                            const mine = Math.floor(live.way.option.arrives / 60) * 60;
                            live.others[0].option.arrives = mine + 9 * 60;
                        }
                        return fn.call(this, event);
                    };
                    return listen.call(this, type, heard, ...rest);
                };
            });
            const { asks, run } = await watchRequests(page);
            const liveWay = await watchLive(page);
            const onward = await watchOnward(page);
            const { bus } = await hereToPark(page, run, asks, liveWay);
            const walking = { lat: MENELAOU_45.lat + (bus[0].lat - MENELAOU_45.lat) / 3, lng: MENELAOU_45.lng + (bus[0].lng - MENELAOU_45.lng) / 3 };
            await moveTo(page, walking);
            await run(1);
            await expect.poll(async () => (await onward())?.length ?? -1).toBeGreaterThan(0);
            const [soonest] = await onward();
            const card = page.locator(`#trip-result button.trip-take[data-way="${soonest.key}"]`);
            await expect(card).toBeVisible();
            await expect(card.locator('.trip-arrives .trip-later')).toHaveText(/^\s*·\s*9\D.*slower$/);
            await expect(page.locator('#trip-result details.route-details')).toHaveCount(0);
            await card.focus();
            await expect(card).toBeFocused();
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });

        // Road · 3: Android's browser focuses a button that's tapped, and the
        // answer, kept from redrawing under the keyboard, never drew again
        test('a tap in the answer doesn\'t stop it: the step still marked as the rider moves, and the trip planned again off the way drawn', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const plans = await watchPlans(page);
            const liveWay = await watchLive(page);
            const { bus } = await hereToPark(page, run, asks, liveWay);
            const toggle = card(page).locator('.leg-stops-toggle').first();
            await toggle.click();
            await expect(toggle).toHaveAttribute('aria-expanded', 'true');

            await moveTo(page, bus[0]);
            await run(1);
            await expect(current(page)).toContainText('040');
            await moveTo(page, bus[2], RIDING);
            await run(35);
            await expect(current(page)).toContainText('040');

            // Off at its stop (decision 92: off a bus only at one of its
            // stops), then a minute off the way, 500 m south of the bus's
            // road: the new plan drawn (the T6 from there), its first step theirs
            await moveTo(page, bus[2]);
            await run(1);
            const aside = { lat: bus[2].lat - 500 / 111_195, lng: bus[2].lng };
            await moveTo(page, aside);
            await run(30);
            await moveTo(page, aside);
            await run(40);
            await run(60);
            await expect.poll(async () => (await plans()).length).toBe(2);
            await page.waitForFunction(() => window.__pending === 0);
            await expect(current(page)).toHaveCount(1);
            await expect(current(page)).not.toContainText('040');
        });

        test('off the way for a minute: planned again from there, once, 2 minutes after the last plan; typing a start stops following', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const plans = await watchPlans(page);
            const liveWay = await watchLive(page);
            const { bus } = await hereToPark(page, run, asks, liveWay);
            await moveTo(page, bus[0]);
            await run(1);
            await moveTo(page, bus[1], RIDING);
            await run(60);
            await expect(current(page)).toContainText('040');

            // Off at its stop (decision 92: off a bus only at one of its
            // stops), then 500 m off the road, away from where it goes: a
            // wander for under a minute changes nothing
            await moveTo(page, bus[1]);
            await run(1);
            const aside = east(bus[1], -500);
            await moveTo(page, aside);
            await run(30);
            await moveTo(page, aside);
            await run(25);
            expect(await plans()).toHaveLength(1);
            await expect(current(page)).toContainText('040');
            // A minute off it: planned again from there, as a new start, with
            // no fix needed to say so (a phone standing still may send none)
            await run(10);
            await expect.poll(async () => (await plans()).length).toBe(2);
            const [, again] = await plans();
            expect(again.lat).toBeCloseTo(aside.lat, 5);
            expect(again.lng).toBeCloseTo(aside.lng, 5);
            await expect.poll(async () => (await asks()).some(a => a.for === 'plan-moved')).toBe(true);
            await page.waitForFunction(() => window.__pending === 0);
            await expect(card(page)).toBeVisible();
            // The new way is followed from where they are: its first step is theirs at once
            await expect(current(page)).toHaveCount(1);
            await expect(status(page)).toHaveText('Following your ride');

            // A start typed (with the clock going, as the address search waits
            // on it): My location off, nothing followed
            await page.clock.resume();
            await from(page).click();
            await page.keyboard.type('Μενελάου 45');
            await list(page, 'from').first().click();
            await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'false');
            await expect(card(page)).toBeVisible();
            await expect(status(page)).not.toHaveText('Following your ride');
            await moveTo(page, bus[2]);
            await page.clock.runFor(2_000);
            await expect(current(page)).toHaveCount(0);
        });

        // Road · 8: on the tram, Android closed the app; opened again, the
        // trip was planned anew from where the rider was, told to walk to a stop
        test('the app closed on the way and opened again: the ride taken up where it was, from where it was planned, not planned anew (decision 58)', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const plans = await watchPlans(page);
            const liveWay = await watchLive(page);
            const { bus, metro } = await hereToPark(page, run, asks, liveWay);
            await moveTo(page, bus[0]);
            await run(1);
            await moveTo(page, bus[2], RIDING);
            await run(1);
            await expect(current(page)).toContainText('040');
            const [start] = await plans();

            // Opened again a stop on, where the phone now is
            await page.addInitScript(at => window.__setLocation({ at }), bus[3]);
            await page.reload();
            await run(2);
            await expect(from(page)).toHaveValue('My location');
            await expect(current(page)).toContainText('040');
            await expect(done(page)).toHaveCount(1);
            await run(1);
            await expect(status(page)).toHaveText('Following your ride');
            expect(await plans(), 'searched again from where it was planned').toEqual([{ ...start, at: expect.any(Number) }]);
            await moveTo(page, metro[0]);
            await run(1);
            await expect(current(page)).toContainText('M2');
            expect(await plans()).toHaveLength(1);
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });

        // Road · 7: GPS gone before the stop (a station's stairs), the first
        // fix minutes later on the ride took the rider for one off the way
        test('no fix from before the stop until three stops on: on the ride, nothing planned again', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const plans = await watchPlans(page);
            const liveWay = await watchLive(page);
            const { bus } = await hereToPark(page, run, asks, liveWay);
            // A third of the way to the stop, then nothing for 3 minutes
            const short = { lat: MENELAOU_45.lat + (bus[0].lat - MENELAOU_45.lat) * 2 / 3, lng: MENELAOU_45.lng + (bus[0].lng - MENELAOU_45.lng) * 2 / 3 };
            await moveTo(page, short);
            await run(1);
            await expect(status(page)).toHaveText('Following your ride');
            await page.clock.runFor(185_000);
            await page.waitForFunction(() => window.__pending === 0);
            await expect(status(page)).toHaveText('Last position 3 minutes ago');

            // Three stops on, over 400 m from the walk
            await moveTo(page, bus[3], RIDING);
            await run(1);
            await expect(status(page)).toHaveText('Following your ride');
            await expect(current(page)).toContainText('040');
            await expect(done(page)).toHaveCount(1);
            expect(await plans()).toHaveLength(1);
        });

        test('no fix for minutes (underground): nothing assumed, the status says how old the position is, nothing planned again; standing still 10 minutes pauses the live times, moving on resumes them', async ({ page }) => {
            const { asks, run } = await watchRequests(page);
            const plans = await watchPlans(page);
            const liveWay = await watchLive(page);
            const { bus } = await hereToPark(page, run, asks, liveWay);
            await moveTo(page, bus[0]);
            await run(1);
            await expect(current(page)).toContainText('040');
            const skip = async seconds => {
                await page.clock.runFor(seconds * 1000);
                await page.waitForFunction(() => window.__pending === 0);
            };
            await skip(185);
            await expect(status(page)).toHaveText('Last position 3 minutes ago');
            await expect(current(page)).toContainText('040');
            expect(await plans()).toHaveLength(1);

            // Still at the stop, a fix every 5 minutes within 50 m: paused
            // after 10 minutes untouched; 70 m on, the live times come back
            const live = page.locator('#trip-live-status');
            await moveTo(page, east(bus[0], 10));
            await skip(300);
            await expect(live).not.toContainText('paused');
            await moveTo(page, east(bus[0], 20));
            await skip(130);
            await expect(live).toContainText('Live times paused to save data.');
            await moveTo(page, east(bus[0], 70));
            await skip(2);
            await expect(live).not.toContainText('paused');
            await expect(status(page)).toHaveText('Following your ride');
            expect(await plans()).toHaveLength(1);
            await expect(current(page)).toContainText('040');
            await page.clock.resume();
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });
    });

    test.describe('on a decision, with the quicker way\'s bus coming', () => {
        test.use({ scenario: 'trip-quicker', now: DECISION_TIME });

        // From Σταύρου 1 to Kallithea station at 10:00 (pickDecision)
        const offer = page => page.locator('#trip-quicker');

        test('offered under the directions; taken, in their place with the way back; kept, gone for the trip', async ({ page }) => {
            const { asks } = await watchRequests(page);
            await pickDecision(page);
            await expect(offer(page)).toContainText('A quicker way: about');
            await expect(offer(page)).toContainText('Get off the');
            await expect(offer(page).locator('.line-t6')).toBeVisible();
            await expect(offer(page).locator('.bus-plate').first()).toBeVisible();
            // The quicker way's stop first, the trip's first request
            await page.waitForFunction(() => window.__pending === 0);
            expect((await asks())[0]).toMatchObject({ code: '340016', for: 'plan-start' });
            expect(await axe(page), 'axe-core violations').toEqual([]);

            await page.getByRole('button', { name: 'Take the quicker way' }).click();
            const best = page.locator('.trip-card').first();
            await expect(best).toContainText('The quicker way');
            await expect(offer(page)).toHaveCount(0);
            await expect(best.locator('.trip-live .time-badge').first()).toBeVisible();
            expect(await axe(page), 'axe-core violations').toEqual([]);

            await page.getByRole('button', { name: 'Back to my route' }).click();
            await expect(offer(page)).toBeVisible();
            await expect(best).not.toContainText('The quicker way');
            await page.getByRole('button', { name: 'Keep my route' }).click();
            await expect(offer(page)).toHaveCount(0);
            // For the rest of the trip: its live times asked again, and still nothing offered
            const before = (await asks()).length;
            await page.clock.runFor(130_000);
            await expect.poll(async () => (await asks()).length).toBeGreaterThan(before);
            await page.waitForFunction(() => window.__pending === 0);
            await expect(offer(page)).toHaveCount(0);
        });

        test('from the keyboard alone: taking it and going back leave the keyboard on the choice', async ({ page }) => {
            await pickDecision(page);
            const take = page.getByRole('button', { name: 'Take the quicker way' });
            await take.focus();
            await page.keyboard.press('Enter');
            const back = page.getByRole('button', { name: 'Back to my route' });
            await expect(back).toBeFocused();
            await page.keyboard.press('Enter');
            await expect(take).toBeFocused();
            const walk = await keyboardWalk(page);
            expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
        });

        test.describe('followed on the T6, the way off it found ahead (T14, decision 50)', () => {
            test.use({ location: { at: STAVROU_1 } });

            // From Σταύρου 1, where the location is, to Kallithea station; the
            // rider at the T6's stop, then on it a stop on: the search ahead
            // finds the way off it at Agia Foteini, and OASA has its bus coming
            const timer = page => offer(page).locator('[role="timer"]');
            const onTheTram = async (page, run, liveWay) => {
                await page.goto('/trip');
                await expect(page.getByRole('button', { name: 'My location' })).toHaveAttribute('aria-pressed', 'true');
                await to(page).fill('Καλλιθέα');
                await list(page, 'to').first().click();
                await expect(offer(page)).toContainText('A quicker way: about');
                await expect(offer(page).locator('[role="timer"]')).toHaveCount(0);
                await page.waitForFunction(() => window.__pending === 0);
                await run(1);
                const { rides } = await liveWay();
                expect(rides[0].line).toBe('T6');
                const tram = rides[0].along.map(([lat, lng]) => ({ lat, lng }));
                // Seconds from midnight in Athens, as the page counts
                const clock = () => page.evaluate(() => {
                    const [h, m, sec] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
                    return h * 3600 + m * 60 + sec;
                });
                // At the stop, a fix a minute (with none, the page assumes nothing), until `at`
                const waitUntil = async at => {
                    while (await clock() < at) {
                        await moveTo(page, tram[0]);
                        await run(Math.min(60, at - await clock()));
                    }
                };
                // Waiting there till the way's tram comes, the first: off it at Agia Foteini for the 218, sooner
                await waitUntil(rides[0].boards);
                // On it a stop on: searched ahead at once, with the clock stopped, so the countdown is whole
                await moveTo(page, tram[1], RIDING);
                await expect(timer(page)).toBeVisible();
                return tram;
            };
            const current = page => page.locator('.trip-card').first().locator('[aria-current="step"]');

            test('a countdown that a touch or the keyboard holds; at none, switched, still on the tram; back to my route, never offered again', async ({ page }) => {
                const { run } = await watchRequests(page);
                const plans = await watchPlans(page);
                const liveWay = await watchLive(page);
                await onTheTram(page, run, liveWay);
                await expect(timer(page)).toHaveText('Switching to it in 10 s, unless you keep your route.');
                await expect(offer(page)).toContainText('Get off the');
                // Its bar drains with it (decision 82)
                const bar = offer(page).locator('.switch-bar');
                await expect(bar).toHaveAttribute('data-left', '10');
                await run(3);
                await expect(timer(page)).toContainText('in 7 s');
                await expect(bar).toHaveAttribute('data-left', '7');

                // Held down: it waits
                await offer(page).locator('h2').scrollIntoViewIfNeeded();
                const box = await offer(page).locator('h2').boundingBox();
                await page.mouse.move(box.x + 5, box.y + 5);
                await page.mouse.down();
                await run(3);
                await expect(timer(page)).toContainText('in 7 s');
                await expect(bar, 'and its bar').toHaveAttribute('data-left', '7');
                await page.mouse.up();
                // On the keyboard: it waits too. Reached by a key, as only the
                // keyboard's focus holds it (a tapped button is focused too)
                await page.locator('#trip-quicker-take').focus();
                await page.keyboard.press('Tab');
                await expect(page.getByRole('button', { name: 'Keep my route' })).toBeFocused();
                await run(3);
                await expect(timer(page)).toContainText('in 7 s');
                await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
                await page.clock.resume();
                expect(await axe(page), 'axe-core violations').toEqual([]);
                await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500));

                // At none: the way off at Agia Foteini is theirs, still on the T6
                await run(8);
                const best = page.locator('.trip-card').first();
                await expect(best).toContainText('The quicker way');
                await expect(offer(page)).toHaveCount(0);
                await expect(current(page)).toContainText('T6');
                await expect(page.getByRole('button', { name: 'Back to my route' })).toBeVisible();
                expect(await plans()).toHaveLength(1);

                // Back: the directions again, still on the T6, and that way never offered again
                await page.getByRole('button', { name: 'Back to my route' }).click();
                await expect(best).not.toContainText('The quicker way');
                await expect(current(page)).toContainText('T6');
                await run(70);
                await expect(offer(page)).toHaveCount(0);
                expect(await plans()).toHaveLength(1);
            });

            // Road · 10, decisions 63 and 83
            test('the other ways are those on from the tram sooner than staying on, not from the start, nor the 137 that gets there later; kept, the way kept over is one, saying where it leaves the tram, its bus\'s stop asked as the other ways\'', async ({ page }) => {
                const { asks, run } = await watchRequests(page);
                const liveWay = await watchLive(page);
                await onTheTram(page, run, liveWay);
                const others = page.locator('.route-option-label ~ .trip-card');
                // Off the T6 for the 137 gets there later than staying on: a detour, not shown (decision 83)
                await expect(page.locator('.route-option-label')).toHaveCount(0);
                await expect(others).toHaveCount(0);
                await page.getByRole('button', { name: 'Keep my route' }).click();
                await run(35);
                await expect(others).toHaveCount(1);
                await expect(others).not.toContainText('137');
                await expect(others.locator('.trip-other')).toContainText(/^Off the T6 at Agia Fotini · Walk /);
                await expect(others.locator('.trip-other .line-t6')).toHaveCount(1);
                await expect(others.locator('.way-strip-ride').first()).toHaveClass(/strip-t6/);
                await expect(others.locator('.trip-arrives')).toHaveText(/^Arrive about \d\d:\d\d$/);
                await page.waitForFunction(() => window.__pending === 0);
                expect((await asks()).some(a => a.for === 'plan-other')).toBe(true);
                await expect(offer(page)).toHaveCount(0);
                await page.clock.resume();
                expect(await axe(page), 'axe-core violations').toEqual([]);
            });

            // Decision 64. The test data has one way off the tram sooner than
            // staying on, the switch's, so it's taken from the list once kept
            // over; a countdown called off by another way taken is the
            // controller's test (trip-controller.test.js)
            test('another way off the tram, tapped: taken at once, still on the tram, with the way back; kept when the app opens again; back, the directions again, still on the tram', async ({ page }) => {
                const { run } = await watchRequests(page);
                const plans = await watchPlans(page);
                const liveWay = await watchLive(page);
                // How many ways slide up into the way shown in full's place (decision 82)
                await page.addInitScript(() => {
                    const start = document.startViewTransition?.bind(document);
                    if (start) document.startViewTransition = update => start(() => { update(); window.__slid = document.querySelectorAll('.way-taken').length; });
                });
                const tram = await onTheTram(page, run, liveWay);
                await page.getByRole('button', { name: 'Keep my route' }).click();
                await run(35);
                const taken = page.locator('#trip-result button.trip-take');
                await expect(taken).toHaveCount(1);
                await expect(taken).toContainText('Off the T6 at Agia Fotini');
                await expect(taken).toHaveAccessibleName(/^Take this way: /);
                await taken.click();
                const best = page.locator('.trip-card').first();
                await expect(best).toContainText('The way you picked');
                if (test.info().project.name !== 'iphone') expect(await page.evaluate(() => window.__slid), 'the way taken slides up into its place').toBe(1);
                await expect(timer(page)).toHaveCount(0);
                await expect(current(page)).toContainText('T6');
                await expect.poll(async () => (await liveWay()).rides.length).toBe(2);
                expect((await liveWay()).rides[0].line).toBe('T6');
                await expect(page.getByRole('button', { name: 'Back to my route' })).toBeVisible();
                expect(await plans()).toHaveLength(1);
                await run(12);
                await expect(best).toContainText('The way you picked');
                await page.clock.resume();
                expect(await axe(page), 'axe-core violations').toEqual([]);

                // Android closes the app; opened again where the phone is, on the tram: still on that way
                await page.addInitScript(at => window.__setLocation({ at }), tram[1]);
                await page.reload();
                await expect(page.locator('.trip-card').first()).toContainText('The way you picked');
                await expect(current(page)).toContainText('T6');
                await expect.poll(async () => (await liveWay())?.rides.length).toBe(2);
                await expect(page.getByRole('button', { name: 'Back to my route' })).toBeVisible();

                // Back: the directions, still on the tram
                await page.getByRole('button', { name: 'Back to my route' }).click();
                await expect(page.locator('.trip-card').first()).not.toContainText('The way you picked');
                await expect(current(page)).toContainText('T6');
                await expect(page.getByRole('button', { name: 'Back to my route' })).toHaveCount(0);
                expect(await plans(), 'nothing planned anew').toHaveLength(1);
            });

            test('from the keyboard alone: Enter takes it, and the keyboard goes on to the way back', async ({ page }) => {
                const { run } = await watchRequests(page);
                const liveWay = await watchLive(page);
                await onTheTram(page, run, liveWay);
                await page.getByRole('button', { name: 'Keep my route' }).click();
                await run(35);
                await page.locator('#trip-result button.trip-take').focus();
                await page.keyboard.press('Enter');
                await expect(page.locator('.trip-card').first()).toContainText('The way you picked');
                await expect(page.getByRole('button', { name: 'Back to my route' })).toBeFocused();
            });

            test('kept: gone for the trip, as the tram goes on', async ({ page }) => {
                const { run } = await watchRequests(page);
                const liveWay = await watchLive(page);
                const tram = await onTheTram(page, run, liveWay);
                await page.getByRole('button', { name: 'Keep my route' }).click();
                await expect(offer(page)).toHaveCount(0);
                await run(65);
                await moveTo(page, tram[2] ?? tram[1], RIDING);
                await run(5);
                await expect(offer(page)).toHaveCount(0);
                await expect(page.locator('.trip-card').first()).not.toContainText('The quicker way');
            });
        });

        test('in Greek too', async ({ page }) => {
            await pickDecision(page, '/el/trip', ['Από', 'Προς']);
            await expect(offer(page)).toContainText('Γρηγορότερος δρόμος: περίπου');
            await expect(offer(page)).toContainText('στη στάση');
            await page.getByRole('button', { name: 'Πάρε τον γρηγορότερο' }).click();
            await expect(page.locator('.trip-card').first()).toContainText('Ο γρηγορότερος δρόμος');
            await expect(page.getByRole('button', { name: 'Πίσω στη διαδρομή μου' })).toBeVisible();
        });
    });

    test.describe('with OASA down', () => {
        test.use({ scenario: 'oasa-down' });

        test('the timetable\'s times stay, and an error says the live times are unavailable', async ({ page }) => {
            await pickBoth(page);
            await expect(page.locator('#trip-live-status .notice-danger')).toContainText('Live bus times are unavailable right now.');
            await expect(page.locator('.trip-card').first().locator('.bus-plate').first()).toBeVisible();
            await expect(page.locator('#trip-result .time-badge')).toHaveCount(0);
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });
    });

    test.describe('with the buses\' times not loading', () => {
        test.use({ allowErrors: [/status of 503/] });

        test('it says so, and plans by metro and tram', async ({ page }) => {
            await page.route('**/data/buses.json', route => route.fulfill({ status: 503, body: '' }));
            await pickBoth(page);
            await expect(page.locator('.trip-card').first()).toBeVisible();
            await expect(page.getByText('The bus times couldn\'t be loaded, so these ways are by metro and tram only.')).toBeVisible();
            await expect(page.locator('#trip-result .bus-plate')).toHaveCount(0);
        });
    });

    test.describe('the suburban railway (decision 41)', () => {
        // From Athens station, where the location is, to Megara, which only the
        // railway reaches. The address index of the tests has no such place, so
        // the place search's answer is the test's own
        test.use({ location: { at: { lat: 37.9930, lng: 23.7203 } } });
        const megara = { name: 'Μέγαρα', town: 'Μεγαρέων', type: 'place', placeKind: 'town', lineNames: [], n: null, lat: 37.9906, lng: 23.3609 };
        const toMegara = async (page, path, { here, there }) => {
            await page.route('**/api/places', route => route.fulfill({ json: { results: [megara], notInTown: null, noSuchTown: false } }));
            await page.goto(path);
            await page.getByRole('button', { name: here }).click();
            await page.getByRole('combobox', { name: there }).fill('Μέγαρα');
            await list(page, 'to').first().click();
        };

        // A way's train ride: the Subway page's card (decision 47)
        const trainCard = page => page.locator('.trip-card').first().locator('li.trip-leg', { has: page.locator('.line-pill.line-a4') });
        const trainBadge = page => trainCard(page).locator('.schedule-chips .time-badge [aria-hidden="true"]').first();

        test('a way by train: the Subway page\'s card, where its train goes, the ticket it needs, and nothing under it of where its times are from', async ({ page }) => {
            await toMegara(page, '/trip', { here: 'My location', there: 'To' });
            const best = page.locator('.trip-card').first();
            await expect(best.locator('.trip-total [aria-hidden="true"]')).toHaveText(/^\d+-\d+'$/);
            await expect(best.locator('.line-pill.line-a4').first()).toHaveText('A4');
            const card = trainCard(page);
            await expect(card.locator('.leg-boarding')).toHaveText('At Athens:');
            await expect(card.locator('h3.leg-title')).toHaveAccessibleName('A4 toward Kiato');
            // 12:35, from 12:00
            await expect(trainBadge(page)).toHaveText(/^3[45]'$/);
            await expect(card.locator('.train-diagram'), 'no train diagram').toHaveCount(0);
            await expect(card.locator('.trip-step-when'), 'nothing on its left').toHaveCount(0);
            await expect(card.locator('.leg-boarding a'), 'its station\'s page (decision 55)').toHaveAttribute('href', /\/suburban\/stations\/[a-z-]+$/);
            await expect(card).toContainText('Needs a Hellenic Train ticket, as OASA\'s ticket doesn\'t cover Megara.');
            await expect(card.locator('.leg-action')).toContainText('Exit at Megara');
            await expect(page.locator('#trip-result')).not.toContainText('railway.gov.gr');
            await expect(page.locator('#trip-result .notice-danger')).toHaveCount(0);
            await expect(page.locator('#trip-result > :last-child'), 'nothing under the answer').toHaveClass(/trip-card/);
            expect(await axe(page), 'axe-core violations').toEqual([]);
            const walk = await keyboardWalk(page);
            expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
        });

        test('hidden on the Subway page, it\'s left out here too, and not said to be missing', async ({ page }) => {
            await page.addInitScript(() => localStorage.setItem('suburban-hidden', '1'));
            let asked = false;
            page.on('request', request => { asked ||= /\/data\/trains\.json|\/api\/trains/.test(request.url()); });
            await toMegara(page, '/trip', { here: 'My location', there: 'To' });
            await expect(page.locator('.trip-card').first()).toBeVisible();
            await expect(page.locator('#trip-result .line-a4')).toHaveCount(0);
            await expect(page.locator('#trip-result')).not.toContainText('left out');
            expect(asked).toBe(false);
        });

        test('in Greek too', async ({ page }) => {
            await toMegara(page, '/el/trip', { here: 'Η θέση μου', there: 'Προς' });
            const best = page.locator('.trip-card').first();
            await expect(best.locator('.line-pill.line-a4').first()).toHaveText('A4');
            await expect(best).toContainText('Μέγαρα');
            await expect(trainCard(page).locator('.leg-boarding')).toHaveText('Σε Αθήνα:');
            await expect(best).toContainText('δεν καλύπτει τον σταθμό Μέγαρα');
            await expect(page.locator('#trip-result')).not.toContainText('railway.gov.gr');
        });

        // How late the trains run (decision 42), as Wayhop's server answers it;
        // `answer.now` can change. Each request's time is kept
        const lateness = async (page, answer) => {
            const asked = [];
            await page.route('**/api/trains', route => {
                asked.push(Date.now());
                return route.fulfill({ json: answer.now });
            });
            return asked;
        };

        test.describe('from Megara, where the location is, to Syntagma', () => {
            // The A4 at 12:08 (train 1313), Athens at 12:51, the walk to Larissa Station and the M2 at 13:01
            test.use({ location: { at: MEGARA } });
            // The way shown's M2: its card (decision 46), and when its first train leaves,
            // past an hour by the clock
            const metroCard = page => page.locator('.trip-card').first().locator('li.trip-leg', { has: page.locator('.line-pill.line-m2') });
            const metroTime = async page => (await metroCard(page).locator('.schedule-chips .time-badge').first().textContent()).match(/\d\d:\d\d/)[0];
            const minutesOf = hhmm => hhmm.replace('~', '').split(':').reduce((h, m) => h * 60 + Number(m), 0);

            test('its metro ride is the Subway page\'s card: where to board, the line to its sign, the train, where to get off, its stations kept open; the legend under the way', async ({ page }) => {
                await lateness(page, { now: { at: '2026-10-21T09:00:00Z', trains: {} } });
                await hereToSyntagma(page);
                const card = metroCard(page);
                await expect(card).toBeVisible();
                await expect(card.locator('.leg-boarding')).toHaveText('At Larissa Station:');
                await expect(card.locator('h3.leg-title')).toHaveAccessibleName('M2 toward Elliniko');
                await expect(card.locator('.schedule-label')).toHaveText('At', { useInnerText: true });
                expect(await metroTime(page)).toBe('13:01');
                await expect(card.locator('.train-diagram')).toBeVisible();
                await expect(card.locator('.leg-action')).toContainText('Exit at Syntagma');
                await expect(card.locator('.trip-step-when'), 'nothing on its left').toHaveCount(0);
                await expect(page.getByRole('link', { name: 'Where to stand on the train' })).toHaveCount(0);
                // What the train shows, right under the way's card. Found by
                // where it is, so a redraw meanwhile (the trains' lateness
                // coming in) is waited out rather than read half-way
                await expect(page.locator('#trip-result > .trip-card + details.diagram-legend')).toHaveAttribute('open', '');
                // Its stations, opened, stay open when the page is drawn again a minute on
                const toggle = card.locator('.leg-stops-toggle');
                await toggle.click();
                await expect(toggle).toHaveAttribute('aria-expanded', 'true');
                await expect(card.locator('.leg-stations')).toBeVisible();
                await card.evaluate(el => { el.dataset.before = '1'; });
                await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
                await page.clock.runFor(61_000);
                await expect(page.locator('li.trip-leg[data-before]'), 'drawn again').toHaveCount(0);
                await expect(metroCard(page).locator('.leg-stations')).toBeVisible();
                await page.clock.resume();
                expect(await axe(page), 'axe-core violations').toEqual([]);
                const walk = await keyboardWalk(page);
                expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
                // In Greek, with the Subway page's words: the trip kept (decision 49)
                await page.goto('/el/trip');
                await expect(metroCard(page).locator('.leg-boarding')).toHaveText('Σε Σταθμός Λαρίσσης:');
                await expect(metroCard(page).locator('.leg-stops-toggle')).toContainText(/^\d+ σταθμοί/);
            });

            test('how late its train runs: its badge when it actually leaves, the M2 after it later, asked again on the tiers while in sight', async ({ page }) => {
                const answer = { now: { at: '2026-10-21T09:00:00Z', trains: {} } };
                const asked = await lateness(page, answer);
                await hereToSyntagma(page);
                const best = page.locator('.trip-card').first();
                await expect(trainCard(page)).toBeVisible();
                await expect.poll(() => asked.length).toBe(1);
                // 12:08, from 12:00
                await expect(trainBadge(page)).toHaveText(/^[78]'$/);
                const onTime = minutesOf(await metroTime(page));

                // 8 minutes late, as measured: its badge 8 minutes later, and the
                // M2 at 13:01 missed; asked again after 32 seconds, as the train
                // leaves in under 10 minutes
                answer.now = { at: '2026-10-21T09:01:00Z', trains: { 1313: { late: 480, exact: true } } };
                await page.clock.runFor(31_000);
                expect(asked.length).toBe(1);
                await page.clock.runFor(3_000);
                await expect(trainBadge(page)).toHaveText(/^1[56]'$/);
                expect(asked.length).toBe(2);
                await expect(best, 'no line saying how late').not.toContainText('Running about');
                await expect(trainCard(page), 'nor its timetable time').not.toContainText('12:08');
                expect(minutesOf(await metroTime(page))).toBeGreaterThan(onTime);
                await expect(page.locator('#trip-live-status')).toBeHidden();
                // Out of sight: not asked, however long
                await page.evaluate(() => {
                    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
                    document.dispatchEvent(new Event('visibilitychange'));
                });
                await page.clock.runFor(300_000);
                expect(asked.length).toBe(2);
                await page.clock.resume();
                expect(await axe(page), 'axe-core violations').toEqual([]);
                const walk = await keyboardWalk(page);
                expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
            });
        });

        test('with no lateness to be had, an error above the answer says so; the times the timetable\'s', async ({ page }) => {
            await lateness(page, { now: { unavailable: true } });
            await toMegara(page, '/trip', { here: 'My location', there: 'To' });
            await expect(page.locator('#trip-live-status .notice-danger')).toContainText('How late the suburban trains run is unavailable right now, so their times are the timetable\'s.');
            await expect(page.locator('.trip-card').first()).not.toContainText('late');
        });

        test('in Greek, its badge as late as its train runs, at least', async ({ page }) => {
            await lateness(page, { now: { at: '2026-10-21T09:00:00Z', trains: { 1314: { late: 240, exact: false } } } });
            await toMegara(page, '/el/trip', { here: 'Η θέση μου', there: 'Προς' });
            // 12:35 and at least 4 minutes late, from 12:00
            await expect(trainBadge(page)).toHaveText(/^3[89]'$/);
            await expect(page.locator('.trip-card').first()).not.toContainText('Καθυστερεί');
        });
    });

    test.describe('with the suburban railway\'s times not loading', () => {
        test.use({ allowErrors: [/status of 404/] });

        test('it\'s left out, and an error above the answer says so', async ({ page }) => {
            await page.route('**/data/trains.json', route => route.fulfill({ status: 404, body: '' }));
            await pickBoth(page);
            await expect(page.locator('.trip-card').first()).toBeVisible();
            // At the top of the answer, above the ways
            await expect(page.locator('#trip-result > .notice-danger:first-child')).toContainText('The suburban railway is left out: its times for today couldn\'t be loaded.');
            // Its own space under it, as the cards have
            const gap = await page.locator('#trip-result .notice-danger').evaluate(box => box.nextElementSibling.getBoundingClientRect().top - box.getBoundingClientRect().bottom);
            expect(gap).toBeGreaterThanOrEqual(12);
            await expect(page.locator('#trip-result .bus-plate').first()).toBeVisible();
        });
    });

    test.describe('with search down', () => {
        test.use({ allowErrors: [/status of 503/] });

        test('it\'s said, and the page goes on', async ({ page }) => {
            await page.route('**/api/places', route => route.fulfill({ status: 503, json: { error: 'Address search is unavailable' } }));
            await page.goto('/trip');
            await from(page).fill('Μενελάου 45');
            await expect(page.locator('#trip-from-status')).toContainText('isn\'t available');
            await expect(page.locator('.trip-intro')).toBeVisible();
        });
    });

    // Road · 13: with no signal the request hangs rather than fails, and
    // nothing was said for as long as it did
    test('with no signal, the search says it isn\'t available after 10 seconds', async ({ page }) => {
        await page.goto('/trip');
        const asked = new Promise(resolve => page.route('**/api/places', resolve));
        await from(page).fill('Μενελάου 45');
        await asked;
        await page.clock.fastForward(9_000);
        await expect(page.locator('#trip-from-status')).toHaveText('');
        await page.clock.fastForward(1_500);
        await expect(page.locator('#trip-from-status')).toContainText('isn\'t available');
    });

    test('in Greek, with the credit to OpenStreetMap', async ({ page }) => {
        await page.goto('/el/trip');
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Σχεδιασμός διαδρομής');
        await expect(page.getByRole('link', { name: 'OpenStreetMap' })).toBeVisible();
    });

    test('no "Plan a trip" on screen: the form comes first, the title is for screen readers', async ({ page }) => {
        await page.goto('/trip');
        const title = page.getByRole('heading', { level: 1 });
        await expect(title).toHaveText('Plan a trip');
        expect((await title.boundingBox()).width).toBeLessThanOrEqual(1);
        // The same space above the form as on the Subway page
        const top = async () => (await page.locator('main form').boundingBox()).y;
        const trip = await top();
        await page.goto('/subway');
        expect(trip).toBe(await top());
    });

    // Decision 52: what's kept and for how long is tested in Node
    // (trip-kept.test.js); here, that the page shows it again
    test.describe('the trip kept on the device', () => {
        const nav = (page, tool) => page.locator(`nav:visible a[data-tool="${tool}"]`);

        test('after another page the trip is there again, planned, in either language; its fields hold it', async ({ page }) => {
            await pickBoth(page);
            await expect(page.locator('.trip-card').first()).toBeVisible();
            await nav(page, 'buses').click();
            await expect(page).toHaveURL(/\/buses/);
            await nav(page, 'trip').click();
            await expect(page).toHaveURL(/\/trip$/);
            await expect(from(page)).toHaveValue('Μενελάου 45');
            await expect(to(page)).toHaveValue('Syggrou Fix');
            await expect(page.locator('#trip-to-status')).toHaveText('Metro station');
            await expect(page.locator('.trip-card').first()).toBeVisible();
            expect(await axe(page), 'axe-core violations').toEqual([]);

            await page.goto('/el/trip');
            await expect(page.getByRole('combobox', { name: 'Προς' })).toHaveValue('Συγγρού Φιξ');
            await expect(page.locator('.trip-card').first()).toBeVisible();
        });

        // Road · 2: Android closes the installed app
        // while the screen is off, and opened again it's a new session
        test('the app closed and opened again, the trip is there; the trip tab, tapped on the trip page, starts over', async ({ page }) => {
            await pickBoth(page);
            await expect(page.locator('.trip-card').first()).toBeVisible();
            await page.close();
            page = await page.context().newPage();
            await page.goto('/trip');
            await expect(to(page)).toHaveValue('Syggrou Fix');
            await expect(page.locator('.trip-card').first()).toBeVisible();

            await nav(page, 'trip').click();
            await expect(page.locator('.trip-intro')).toBeVisible();
            await expect(to(page)).toHaveValue('');
            await expect(from(page), 'My location starts it, as on a page opened afresh').toHaveValue('My location');
        });

        // Decision 97 (the ride of 14 Dec 2026): a way picked earlier, kept
        // with the trip, gone by the time the page is opened again
        test('opened again with a way picked earlier that\'s gone: the half hour\'s own first, no warning, the pick forgotten', async ({ page }) => {
            await pickBoth(page);
            await expect(page.locator('.trip-card').first()).toBeVisible();
            await page.evaluate(() => {
                const kept = JSON.parse(localStorage.getItem('trip') ?? '{}');
                localStorage.setItem('trip', JSON.stringify({ ...kept, picked: 'a way that has gone' }));
            });
            await page.close();
            page = await page.context().newPage();
            await page.goto('/trip');
            await expect(to(page)).toHaveValue('Syggrou Fix');
            await expect(page.locator('#trip-result .trip-card').first()).toBeVisible();
            await expect.poll(() => page.evaluate(() => 'picked' in JSON.parse(localStorage.getItem('trip') ?? '{}'))).toBe(false);
            await expect(page.locator('#trip-result .notice-warn')).toHaveCount(0);
            await expect(page.locator('#trip-result')).not.toContainText('can’t be caught any more');
        });

        test('forgotten 3 hours after it was set', async ({ page }) => {
            await pickBoth(page);
            await expect(page.locator('.trip-card').first()).toBeVisible();
            await page.goto('/info');
            await page.clock.fastForward(3 * 60 * 60_000);
            await page.goto('/trip');
            await expect(page.locator('.trip-intro')).toBeVisible();
            await expect(to(page)).toHaveValue('');
        });

        test.describe('from My location', () => {
            test.use({ location: { at: MEGARA } });

            test('My location isn\'t kept, and before the rider has left, where it was isn\'t either: the page starts from where the rider is, as it does by itself', async ({ page }) => {
                await hereToSyntagma(page);
                await expect(page.locator('.trip-card').first()).toBeVisible();
                await page.goto('/info');
                const kept = JSON.parse(await page.evaluate(() => localStorage.getItem('trip')));
                expect(kept.from).toBeNull();
                expect(kept.to.placeKind).toBe('metro');
                await page.goto('/trip');
                await expect(from(page)).toHaveValue('My location');
                await expect(to(page)).toHaveValue('Syntagma');
                await expect(page.locator('#trip-locate'), 'following the rider').toHaveAttribute('aria-pressed', 'true');
            });

            // Decision 81: Home's starred stations link to the Trip page with where to go
            test('a link with a station (?to=): To is that station, from My location, in place of the trip kept; the link gone from the address, the trip kept', async ({ page }) => {
                await pickBoth(page);
                await expect(page.locator('.trip-card').first()).toBeVisible();
                await page.goto('/trip?to=syntagma');
                await expect(to(page)).toHaveValue('Syntagma');
                await expect(page.locator('#trip-to-status')).toHaveText('Metro station');
                await expect(from(page)).toHaveValue('My location');
                await expect(page.locator('.trip-card').first()).toBeVisible();
                await expect(page).toHaveURL(/\/trip$/);
                await page.reload();
                await expect(to(page)).toHaveValue('Syntagma');
                await expect(page.locator('.trip-card').first()).toBeVisible();
                // In Greek, by its Greek name
                await page.goto('/el/trip?to=syntagma');
                await expect(page.getByRole('combobox', { name: 'Προς' })).toHaveValue('Σύνταγμα');
            });

            test('a link with a suburban station once its trains are in; one with a station Wayhop doesn\'t know says so under To', async ({ page }) => {
                await page.goto('/trip?to=piraeus-suburban');
                await expect(to(page)).toHaveValue('Piraeus');
                await expect(page.locator('.trip-card').first()).toBeVisible();
                await page.goto('/trip?to=nowhere');
                await expect(page.locator('#trip-to-status')).toHaveText('The link\'s place can\'t be planned with: Wayhop plans trips in Attica');
                await expect(to(page)).toHaveValue('');
                await expect(page.locator('.trip-intro')).toBeVisible();
                await expect(page).toHaveURL(/\/trip$/);
                await page.goto('/el/trip?to=nowhere');
                await expect(page.locator('#trip-to-status')).toHaveText('Το μέρος του συνδέσμου δεν μπορεί να χρησιμοποιηθεί: το Wayhop σχεδιάζει διαδρομές στην Αττική');
            });
        });
    });
});

// Decision 88: a link names a point with its name for either end, as a bus
// line page's "Trip from here" does and other sites and apps may (made and
// read by /js/core/trip-link.js; the formats in trip-link.test.js)
test.describe('a link that names a place', () => {
    test('To a point: planned to by its name, from My location; the link gone from the address, the trip kept', async ({ page }) => {
        await page.goto(`/trip?to=${PARK.lat},${PARK.lng}&to-name=${encodeURIComponent('Άλσος Παπαστράτου')}`);
        await expect(to(page)).toHaveValue('Άλσος Παπαστράτου');
        await expect(page.locator('#trip-to-status')).toHaveText('');
        await expect(from(page)).toHaveValue('My location');
        await expect(page.locator('#trip-locate')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await expect(page).toHaveURL(/\/trip$/);
        await page.reload();
        await expect(to(page)).toHaveValue('Άλσος Παπαστράτου');
        await expect(page.locator('.trip-card').first()).toBeVisible();
    });

    test('From and To both points: From set as if picked, so My location stays off; planned as picking them would', async ({ page }) => {
        await page.goto(`/trip?from=${MENELAOU_45.lat},${MENELAOU_45.lng}&from-name=${encodeURIComponent('Μενελάου 45')}&to=${PARK.lat},${PARK.lng}&to-name=Park`);
        await expect(from(page)).toHaveValue('Μενελάου 45');
        await expect(to(page)).toHaveValue('Park');
        await expect(page.locator('#trip-locate')).toHaveAttribute('aria-pressed', 'false');
        // pickPark's trip: the walk to Pl. Dabaki, then the 040
        await expect(page.locator('.trip-card').first()).toContainText('040');
        await expect(page).toHaveURL(/\/trip$/);
    });

    test('a point outside Attica isn\'t set and says so under its field; My location doesn\'t take a From the link named', async ({ page }) => {
        // From Thessaloniki to Syntagma
        await page.goto('/trip?from=40.6401,22.9444&from-name=Thessaloniki&to=syntagma');
        await expect(to(page)).toHaveValue('Syntagma');
        await expect(page.locator('#trip-from-status')).toHaveText('The link\'s place can\'t be planned with: Wayhop plans trips in Attica');
        await expect(from(page)).toHaveValue('');
        await expect(page.locator('#trip-locate')).toHaveAttribute('aria-pressed', 'false');
        await expect(page).toHaveURL(/\/trip$/);
        // Picked by hand then, as ever
        await page.locator('#trip-locate').click();
        await expect(from(page)).toHaveValue('My location');
        await expect(page.locator('.trip-card').first()).toBeVisible();
    });
});

// Decision 89: a place shared from another app through Android's share
// menu: the server finds it (server/places/shared.js, its cases in
// places-shared.test.js) and opens the page with it after #
test.describe('a place shared from another app', () => {
    // As the installed app's share menu sends it: a form posted to its share address
    const share = (page, fields, path = '/trip/shared') => Promise.all([
        page.waitForURL(/\/trip(#|$)/),
        page.evaluate(([path, fields]) => {
            const form = Object.assign(document.createElement('form'), { method: 'post', action: path });
            for (const [name, value] of Object.entries(fields)) form.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
            document.body.append(form);
            form.submit();
        }, [path, fields]),
    ]);

    test('from Google Maps: To is the place its short link leads to, from My location, in place of the trip kept; the address clean, the trip kept', async ({ page }) => {
        await pickBoth(page);
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await share(page, { title: '', text: 'https://maps.app.goo.gl/park?g_st=am' });
        await expect(to(page)).toHaveValue('Άλσος');
        await expect(from(page)).toHaveValue('My location');
        await expect(page.locator('.trip-card').first()).toBeVisible();
        await expect(page).toHaveURL(/\/trip$/);
        await page.reload();
        await expect(to(page)).toHaveValue('Άλσος');
    });

    test('a station is that station, by the page\'s language; the Greek app\'s share opens the Greek page', async ({ page }) => {
        await page.goto('/');
        await share(page, { text: 'Συγγρού Φιξ' });
        await expect(to(page)).toHaveValue('Syggrou Fix');
        await expect(page.locator('#trip-to-status')).toHaveText('Metro station');
        await share(page, { text: 'Συγγρού Φιξ' }, '/el/trip/shared');
        await expect(page).toHaveURL(/\/el\/trip$/);
        await expect(page.getByRole('combobox', { name: 'Προς' })).toHaveValue('Συγγρού Φιξ');
    });

    test('words search isn\'t sure of: in To\'s field, its list open to pick from', async ({ page }) => {
        await page.goto('/');
        await share(page, { text: 'Μενελάου' });
        await expect(to(page)).toHaveValue('Μενελάου');
        await expect(list(page, 'to').first()).toBeVisible();
        await expect(to(page)).toHaveAttribute('aria-expanded', 'true');
        await expect(page).toHaveURL(/\/trip$/);
        expect(await axe(page)).toEqual([]);
        await list(page, 'to').first().click();
        await expect(page.locator('.trip-card').first()).toBeVisible();
    });

    test('a place outside Attica, or a share nothing can be read from, says so under To', async ({ page }) => {
        await page.goto('/');
        await share(page, { text: 'geo:40.6401,22.9444' });
        await expect(page.locator('#trip-to-status')).toHaveText('The place shared can\'t be planned with: Wayhop plans trips in Attica');
        await expect(to(page)).toHaveValue('');
        await share(page, { text: 'https://example.com/nothing' });
        await expect(page.locator('#trip-to-status')).toHaveText('The place shared couldn\'t be read. Type where you\'re going.');
        await expect(page).toHaveURL(/\/trip$/);
        await expect(from(page)).toHaveValue('My location');
        await share(page, { text: 'https://example.com/nothing' }, '/el/trip/shared');
        await expect(page.locator('#trip-to-status')).toHaveText('Το μέρος που μοιραστήκατε δεν διαβάστηκε. Γράψτε πού πηγαίνετε.');
    });
});

async function pickBothFrom(page) {
    await list(page, 'from').first().click();
    await to(page).fill('Συγγρού-Φιξ');
    await list(page, 'to').first().click();
}

test.describe('"Other ways" under the legend', () => {
    test.beforeEach(onlyOn('phone'));

    test('starts clear of the legend above it', async ({ page }) => {
        // Station to station: metro ways, each with its train
        await page.goto('/trip');
        await from(page).fill('Kifisia');
        await list(page, 'from').first().click();
        await to(page).fill('Syntagma');
        await list(page, 'to').first().click();
        const legend = page.locator('#trip-result details.diagram-legend');
        const heading = page.locator('#trip-result h2.route-option-label');
        await expect(legend).toBeVisible();
        await expect(heading).toBeVisible();
        // Both measured in one go, tried again if the answer was drawn anew
        // between them (one in 20 runs, before)
        await expect(async () => {
            const gap = await page.evaluate(() => {
                const above = document.querySelector('#trip-result details.diagram-legend')?.getBoundingClientRect();
                const below = document.querySelector('#trip-result h2.route-option-label')?.getBoundingClientRect();
                return above && below ? below.top - above.bottom : null;
            });
            expect(gap).toBeGreaterThanOrEqual(23.5);
        }).toPass({ timeout: 5_000 });
    });
});

// Each way's strip under its heading (decision 77): as wide as its card's
// content, its parts filling it between them, each by its minutes
test.describe('the strip under each way', () => {
    test.beforeEach(onlyOn('phone'));

    // Decision 82: a new answer's strip draws itself once, a refresh's doesn't
    test('a new answer\'s strip draws itself left to right, once', async ({ page }) => {
        await pickPark(page);
        const strip = page.locator('.trip-card').first().locator('.way-strip');
        await expect(strip).toHaveClass(/way-strip-draw/);
        expect(await strip.locator('span').first().evaluate(part => getComputedStyle(part).animationName)).toBe('strip-draw');
        // The minute's refresh draws it again, still
        await page.clock.runFor(61_000);
        await expect(page.locator('.trip-card').first().locator('.way-strip')).toBeVisible();
        await expect(page.locator('.way-strip-draw')).toHaveCount(0);
    });

    test('spans its card, its parts filling it, and hides from screen readers', async ({ page }) => {
        await pickPark(page);
        const best = page.locator('.trip-card').first();
        const strip = best.locator('.way-strip');
        await expect(strip).toBeVisible();
        await expect(strip).toHaveAttribute('aria-hidden', 'true');
        // Measured at once, as the answer can be drawn anew
        const fills = el => {
            const card = el.closest('.trip-card');
            const style = getComputedStyle(card);
            // Their laid-out widths, not as drawn: a new answer's strip draws itself (decision 82)
            const parts = [...el.children].map(part => parseFloat(getComputedStyle(part).width));
            const gaps = parseFloat(getComputedStyle(el).columnGap) * (parts.length - 1);
            return {
                width: el.getBoundingClientRect().width,
                content: card.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
                filled: parts.reduce((sum, width) => sum + width, 0) + gaps,
                parts: parts.length,
            };
        };
        const { width, content, filled, parts } = await strip.evaluate(fills);
        expect(parts).toBeGreaterThan(1);
        expect(Math.abs(width - content)).toBeLessThan(1);
        expect(Math.abs(filled - width), 'the parts grow to fill it').toBeLessThan(1);
        // Each other way's, the small one, as wide as its words: both
        // measured in one go, tried again if the answer was drawn anew
        const other = page.locator('.trip-take').first();
        await expect(other.locator('.way-strip-small')).toBeVisible();
        await expect(async () => {
            const apart = await other.evaluate(card => card.querySelector('.way-strip-small').getBoundingClientRect().width - card.querySelector('.trip-other').getBoundingClientRect().width);
            expect(Math.abs(apart)).toBeLessThan(1);
        }).toPass({ timeout: 5_000 });
    });
});

// The way in full as a timeline (decision 78): its rail down the steps'
// left column, the M2's card beside it without its box, the rail the same
// colour as the strip's ride, a walk's dotted
test.describe('the way in full as a timeline', () => {
    test.beforeEach(onlyOn('phone'));

    test('a train\'s card has no box, its rail is its strip\'s colour, a walk\'s is dotted, and at 200% the rail gives way', async ({ page }) => {
        await pickPark(page);
        const best = page.locator('.trip-card').first();
        const train = best.locator('li.trip-leg', { has: page.locator('.line-pill.line-m2') });
        await expect(train).toBeVisible();
        // Measured in one go, tried again if the answer was drawn anew
        const look = () => best.evaluate(card => {
            const leg = card.querySelector('li.trip-leg.strip-m2');
            const box = getComputedStyle(leg.querySelector('.result-card'));
            const walk = getComputedStyle(card.querySelector('.trip-timeline > .trip-walk'), '::before');
            return {
                edge: box.borderTopWidth, fill: box.backgroundColor,
                rail: getComputedStyle(leg, '::before').backgroundColor,
                railShown: getComputedStyle(leg, '::before').display,
                strip: getComputedStyle(card.querySelector('.way-strip-ride.strip-m2')).backgroundColor,
                walk: walk.borderLeftStyle,
                beside: leg.querySelector('.leg-title').getBoundingClientRect().left - card.querySelector('.trip-timeline').getBoundingClientRect().left,
            };
        });
        await expect(async () => {
            const it = await look();
            expect(it.edge).toBe('0px');
            expect(it.fill).toBe('rgba(0, 0, 0, 0)');
            expect(it.rail, 'the rail as its strip').toBe(it.strip);
            expect(it.walk).toBe('dotted');
            expect(it.beside, 'the card beside the rail').toBeGreaterThan(40);
        }).toPass({ timeout: 5_000 });
        // At 200% the steps take the width, one under the other, no rail
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        await expect(async () => {
            const it = await look();
            expect(it.railShown).toBe('none');
            expect(it.beside).toBeLessThan(1);
        }).toPass({ timeout: 5_000 });
    });
});
