// The bus page's bars (tools/buses/client/main.js, style.css): the buttons
// docked at the bottom of the screen (above the bottom nav on phones) however
// few stops show. What the keyboard moves to stays clear of them.
import { expect, onlyOn, test } from './fixtures.js';

// Where the screen ends for the page: the bottom nav's top on phones, the window's bottom on desktop
const screenEnd = page => page.evaluate(() => {
    const nav = document.getElementById('bottom-nav');
    return nav.getClientRects().length ? nav.getBoundingClientRect().top : innerHeight;
});
const bottomOf = locator => locator.evaluate(e => e.getBoundingClientRect().bottom);

test('the stops nearby: "More" and "Hide empty" sit at the bottom of the screen under a short list too', async ({ page }) => {
    // Tall enough that the first six stops leave room under them
    await page.setViewportSize({ width: page.viewportSize().width, height: 1000 });
    await page.goto('/buses');
    await expect(page.locator('.stop-item').first()).toBeVisible();
    const more = page.getByRole('button', { name: 'More', exact: true });
    const hide = page.locator('#toggle-empty-btn');
    await expect(more).toBeVisible();
    await expect(hide).toHaveText('Hide empty');
    // Six stops don't fill the screen: the buttons are still at its bottom, not under the last stop
    const last = await bottomOf(page.locator('.stop-item').last());
    const end = await screenEnd(page);
    expect(last).toBeLessThan(end - 100);
    expect(Math.abs(await bottomOf(page.locator('#bus-actions')) - end)).toBeLessThanOrEqual(1);

    await hide.click();
    await expect(hide).toHaveText('Show all');
    await expect(hide).toHaveAttribute('aria-pressed', 'true');
    await hide.click();
    await expect(hide).toHaveText('Hide empty');
});

test('in Greek: «Περισσότερες» and «Απόκρυψη άδειων», pressed «Εμφάνιση όλων»', async ({ page }) => {
    await page.goto('/el/buses');
    await expect(page.locator('.stop-item').first()).toBeVisible();
    await expect(page.locator('#show-more-btn')).toHaveText('Περισσότερες');
    const hide = page.locator('#toggle-empty-btn');
    await expect(hide).toHaveText('Απόκρυψη άδειων');
    await hide.click();
    await expect(hide).toHaveText('Εμφάνιση όλων');
});

test('search results: "More" is docked at the bottom of the screen too', async ({ page }) => {
    await page.goto('/buses');
    await page.getByLabel('Find a stop by name or code, or a line').fill('α');
    const more = page.locator('#search-results').getByRole('button', { name: 'More', exact: true });
    await expect(more).toBeVisible();
    const bar = page.locator('#search-results .filter-bar');
    const content = page.locator('#app-content');
    for (const to of [0, 'end']) {
        await content.evaluate((m, y) => m.scrollTo(0, y === 'end' ? m.scrollHeight : y), to);
        expect(Math.abs(await bottomOf(bar) - await screenEnd(page))).toBeLessThanOrEqual(1);
    }
});

// WebKit only Tabs to links with Safari's setting on (README)
test.describe('with the keyboard', () => {
    test.beforeEach(onlyOn('phone', 'desktop'));

    test('the docked buttons take the keyboard without the page jumping', async ({ page }) => {
        await page.goto('/buses');
        await expect(page.locator('.stop-item').first()).toBeVisible();
        const content = page.locator('#app-content');
        await page.locator('#show-more-btn').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.stop-item')).toHaveCount(12);
        expect(await content.evaluate(m => m.scrollTop)).toBe(0);
    });
});
