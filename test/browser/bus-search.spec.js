// Buses without the location (tools/buses/client/main.js): finding a stop by
// name or code and a line by its number, a stop's live times, and that
// searching asks nothing of OASA. A line's own page: bus-line.spec.js. Which
// names match is tested in Node (bus-search.test.js), and what a stop or a
// line asks for in bus-timing.test.js and bus-trace.spec.js; here, what a
// person does.
import { watchRequests } from './bus-requests.js';
import { axe, expect, keyboardWalk, onlyOn, test } from './fixtures.js';

const search = page => page.getByLabel('Find a stop by name or code, or a line');
const results = page => page.locator('#search-results');
const stopLinks = page => results(page).locator('a[href*="?stop="]');

test.describe('searching', () => {
    test.beforeEach(onlyOn('phone', 'desktop'));

    test('by Greek or Latin name, with or without accents, or by code: our data only, nothing asked of OASA', async ({ page }) => {
        const { asks } = await watchRequests(page);
        await page.goto('/buses');
        await expect(page.locator('.stop-item').first()).toBeVisible();
        const before = (await asks()).length;
        for (const query of ['Σύνταγμα', 'syntagma', 'SYNTAGMA']) {
            await search(page).fill(query);
            await expect(stopLinks(page).first()).toContainText('SYNTAGMA');
            // Eight stops called SYNTAGMA, each told apart by its code
            await expect(stopLinks(page).filter({ hasText: /^\s*SYNTAGMA\b/ })).toHaveCount(8);
            await expect(stopLinks(page).filter({ hasText: '10341' })).toHaveCount(1);
            // Covering the stops nearby while it's there
            await expect(page.locator('#bus-view')).toBeHidden();
        }
        await search(page).fill('10341');
        await expect(stopLinks(page).first()).toContainText('10341');
        await expect(page.locator('#search-status')).toContainText(/Stops: \d+/);
        // Saying what a tap does
        await expect(results(page).locator('.search-hint')).toHaveText('Tap a stop to see when its next buses come.');
        // Nearest first, with how far: the location is known
        await search(page).fill('syntagma');
        await expect(stopLinks(page).first()).toContainText(/\d+ m/);
        expect((await asks()).length, 'requests to OASA while searching').toBe(before);

        await search(page).fill('');
        await expect(page.locator('#bus-view')).toBeVisible();
        await expect(results(page)).toBeHidden();
    });

    test('a line by its number, typed with Latin letters too', async ({ page }) => {
        await page.goto('/buses');
        await search(page).click();
        await search(page).fill('x95');
        const lines = results(page).locator('a[href^="/buses/"]');
        await expect(lines).toHaveCount(1);
        await expect(lines).toContainText('Χ95');
        await expect(lines).toContainText('SYNTAGMA - AEROL. ATHINON');
        await expect(page.locator('#search-status')).toHaveText(/Lines: 1/);
    });

    // As the live site's nightly check typed, as the page opened (5 December 2026)
    test('a line typed while the stop list loads is found once it\'s in', async ({ page }) => {
        await page.route('**/data/bus-stops.json', async route => {
            await new Promise(resolve => setTimeout(resolve, 500));
            await route.continue();
        });
        await page.goto('/buses');
        await search(page).fill('x95');
        await expect(results(page).locator('a[href="/buses/x95"]')).toContainText('Χ95');
    });

    test('nothing found says so; Enter follows the first result', async ({ page }) => {
        await page.goto('/buses');
        await search(page).fill('zzzz');
        await expect(page.locator('#search-status')).toHaveText('No stop or line matches “zzzz”.');
        await search(page).fill('10341');
        await search(page).press('Enter');
        await expect(page).toHaveURL(/\/buses\?stop=10341$/);
        await expect(page.locator('.stop-item')).toHaveCount(1);
    });

    test('more stops than fit: a button shows the next ones and moves the keyboard to them', async ({ page }) => {
        await page.goto('/buses');
        await search(page).fill('α');
        await expect(stopLinks(page)).toHaveCount(20);
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await expect(stopLinks(page)).toHaveCount(40);
        await expect(stopLinks(page).nth(20)).toBeFocused();
    });
});

test('a stop: opened with its live times and its lines, and the way back', async ({ page }) => {
    await page.goto('/buses');
    await search(page).fill('10341');
    await stopLinks(page).first().click();
    await expect(page).toHaveURL(/\/buses\?stop=10341$/);
    const stop = page.locator('[data-stop="10341"]');
    await expect(stop.locator('.stop-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(stop.locator('.stop-toggle')).toBeFocused();
    await expect(stop.locator('.arrival-row').first()).toBeVisible();
    await expect(stop.locator('.stop-label')).toContainText('10341');
    // Its lines lead to their pages
    await expect(stop.getByRole('link', { name: '040' })).toHaveAttribute('href', '/buses/040');

    await page.getByRole('link', { name: 'Stops near you' }).click();
    await expect(page).toHaveURL(/\/buses$/);
    await expect(page.locator('.stop-item').nth(1)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Stops near you' })).toBeVisible();
});

test.describe('no location', () => {
    test.use({ location: { permission: 'prompt', answer: 'never' } });

    test('a stop or a line opens without asking for the location, with no distances', async ({ page }) => {
        // A line: its first stop, not the nearest, Nearest off until pressed
        await page.goto('/buses/x95');
        await expect(page.getByRole('combobox', { name: 'Stop' })).toHaveValue('SYNTAGMA');
        await expect(page.locator('#line-nearest')).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('#line-stop-status')).toBeEmpty();
        await page.goto('/buses?stop=10361');
        await expect(page.locator('.stop-item .arrival-row').first()).toBeVisible();
        expect(await page.evaluate(() => window.__geo), 'asked for the location').toBe(0);
        // The stops nearby still ask first
        await page.getByRole('link', { name: 'Stops near you' }).click();
        await expect(page.getByRole('button', { name: 'Use my location' })).toBeVisible();
    });

    test('searching works without one: by name, without distances', async ({ page }) => {
        await page.goto('/buses');
        await search(page).fill('syntagma');
        await expect(stopLinks(page).first()).toBeVisible();
        await expect(stopLinks(page).first()).not.toContainText(/\d m\b|km/);
    });
});

test('an unknown stop or line says so', async ({ page }) => {
    await page.goto('/buses?stop=99999999');
    await expect(page.locator('#bus-message')).toContainText("There's no stop with code 99999999.");
    await expect(page.getByRole('link', { name: 'Stops near you' })).toBeVisible();
    // A line's page that isn't there (the Buses page's old address moves to it)
    const response = await page.goto('/buses?line=nope');
    expect(response.status()).toBe(404);
    await expect(page).toHaveURL(/\/buses\/nope$/);
});

test('what is typed before the stop list is in is searched once it is', async ({ page }) => {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/data/bus-stops.json', async route => { await held; await route.continue(); });
    await page.goto('/buses');
    await search(page).fill('syntagma');
    release();
    await expect(stopLinks(page).first()).toContainText('SYNTAGMA');
});

test.describe('the lines can\'t be loaded', () => {
    test.use({ allowErrors: [/status of 503/] });

    test('searching still finds stops', async ({ page }) => {
        await page.route('**/data/bus-lines.json', route => route.fulfill({ status: 503, body: '' }));
        await page.goto('/buses');
        await search(page).fill('syntagma');
        await expect(stopLinks(page).first()).toBeVisible();
    });
});

test('with the keyboard alone: search, a result, the stop, and back', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'iphone', 'WebKit only tabs to links with Safari\'s setting on');
    await page.goto('/buses');
    await search(page).focus();
    await page.keyboard.type('10341');
    // The stops load in the background: Tab before they're shown would go past them
    await expect(stopLinks(page).first()).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(stopLinks(page).first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-stop="10341"] .stop-toggle')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('link', { name: 'Stops near you' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/buses$/);
    await expect(page.locator('.stop-item .stop-toggle').first()).toBeFocused();
});

for (const lang of ['en', 'el']) {
    test(`${lang}: search results are accessible and work with the keyboard`, async ({ page }, testInfo) => {
        await page.goto(lang === 'el' ? '/el/buses' : '/buses');
        await page.locator('#bus-search-input').fill('συντ');
        await expect(stopLinks(page).first()).toBeVisible();
        expect(await axe(page), 'axe-core violations').toEqual([]);
        if (testInfo.project.name !== 'iphone') {
            const walk = await keyboardWalk(page);
            expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
        }
    });
}
