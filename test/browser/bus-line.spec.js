// A bus line's page (decision 86; tools/buses/client/line.js): the stops of
// the direction shown, live, the nearest marked; the other direction; the
// line's hours and how often its buses leave now; the other direction found
// in the page; and coming to it from the Buses page. What it says of the
// line is drawn by the server (bus-line-pages.test.js). The tests' clock:
// Wednesday 21 October 2026 (fixtures.js).
import { expect, test } from './fixtures.js';

const search = page => page.getByLabel('Find a stop by name or code, or a line');

test('its stops in order, the nearest marked; the other direction, kept in the address', async ({ page }) => {
    await page.goto('/buses/040');
    await expect(page.getByRole('heading', { level: 1, name: /040/ })).toBeVisible();
    const items = page.locator('.stop-item');
    // OASA's first way, to Syntagma: it ends at 10341, near where the test
    // stands; the stop nearest is marked and on screen
    await expect(items).toHaveCount(38);
    await expect(items.last()).toHaveAttribute('data-stop', '10341');
    const nearest = page.locator('.stop-nearest');
    await expect(nearest).toHaveCount(1);
    await expect(nearest).toContainText('Nearest to you');
    await expect(nearest).toBeInViewport();
    const metres = await items.locator('.stop-distance').evaluateAll(els => els.map(e => parseFloat(e.textContent.replace(/[^\d.]/g, '')) * (/km/.test(e.textContent) ? 1000 : 1)));
    expect(parseFloat((await nearest.locator('.stop-distance').textContent()).replace(/[^\d.]/g, ''))).toBe(Math.min(...metres));
    // The stops as words are there for search engines, not twice on screen
    await expect(page.locator('.line-stops')).toHaveCount(2);
    for (const list of await page.locator('.line-stops').all()) await expect(list).toBeHidden();

    // The other way, named in the page's language
    const back = page.getByRole('button', { name: 'To PEIRAIAS', exact: true });
    await expect(page.getByRole('button', { name: 'To SYNTAGMA', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await back.click();
    await expect(page).toHaveURL(/\/buses\/040\?dir=1$/);
    await expect(back).toHaveAttribute('aria-pressed', 'true');
    await expect(back).toBeFocused();
    await expect(items).toHaveCount(38);
    await expect(items.first()).toHaveAttribute('data-stop', '10341');
    await expect(page.locator('.line-facts[data-shows="1"]')).toBeVisible();
    await expect(page.locator('.line-facts[data-shows="0"]')).toBeHidden();
    // A line's stop opens its times
    await items.first().locator('.stop-toggle').click();
    await expect(items.first().locator('.arrival-row').first()).toBeVisible();
    // Opened again from its address, that way
    await page.reload();
    await expect(page.locator('#line-bar [data-direction="1"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(items.first()).toHaveAttribute('data-stop', '10341');
});

test('its hours today and how often its buses leave now, the part of the day marked', async ({ page }) => {
    await page.goto('/el/buses/040');
    const summary = page.locator('.line-summary:not([hidden])');
    // Noon on a weekday, by the 040's schedule in the tests' data
    await expect(summary).toContainText(/^Όλο το 24ωρο, τώρα κάθε /);
    await expect(summary.locator('.line-now strong [aria-hidden="true"]')).toHaveText(/^\d+(-\d+)?'$/);
    const now = page.locator('.line-facts:not([hidden]) .line-part-now');
    await expect(now).toHaveCount(1);
    await expect(now).toHaveAttribute('data-from', '600');
    await expect(now.locator('.sr-only').last()).toHaveText(', τώρα');
    await expect(page.getByRole('heading', { name: 'Όλη η γραμμή, καθημερινές' })).toBeVisible();
});

test('a line found on the Buses page opens its page; Back comes back to the search', async ({ page }) => {
    await page.goto('/el/buses');
    await page.getByLabel('Βρείτε στάση με όνομα ή κωδικό, ή γραμμή').fill('040');
    await page.locator('#search-results a[href="/el/buses/040"]').click();
    await expect(page).toHaveURL(/\/el\/buses\/040$/);
    await expect(page.locator('.line-heading')).toContainText('ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ');
    // A stop's lines lead to theirs too
    const first = page.locator('.stop-item').first();
    await first.locator('.stop-toggle').click();
    await expect(first.locator('.accordion-collapse')).toHaveClass(/(^| )show( |$)/);
    await expect(first.getByRole('link', { name: '040' })).toHaveAttribute('href', '/el/buses/040');
    await page.goBack();
    await expect(page).toHaveURL(/\/el\/buses$/);
    await expect(page.locator('.line-heading')).toHaveCount(0);
});

test('the Buses page\'s old address of a line opens its page', async ({ page }) => {
    await page.goto('/buses?line=x95&dir=1');
    await expect(page).toHaveURL(/\/buses\/x95\?dir=1$/);
    await expect(page.locator('#line-bar [data-direction="1"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(search(page)).toHaveCount(0);
});

// Found in page (or by a search result's link to its text): the other
// direction's stops are there, hidden until found
test('a stop found in the page in the other direction shows that direction', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'hidden="until-found" is Chromium\'s so far');
    await page.goto('/buses/040');
    await expect(page.locator('.stop-item')).toHaveCount(38);
    // ΔΕΚΑΕΠΤΑ: only on the way back
    await page.evaluate(() => {
        const found = [...document.querySelectorAll('.line-stops[data-shows="1"] .line-stop-name')].find(a => a.textContent.includes('DEKAEPTA'));
        found.parentElement.closest('[hidden]').dispatchEvent(new Event('beforematch', { bubbles: true }));
    });
    await expect(page.locator('#line-bar [data-direction="1"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/dir=1$/);
});

// The same rule the other way (bus-near.js): a station's page lists the lines near it
test('a station\'s "Buses here" opens a line\'s page', async ({ page }) => {
    await page.goto('/el/subway/stations/syntagma');
    const buses = page.locator('.station-buses');
    await expect(page.getByRole('heading', { name: 'Λεωφορεία εδώ' })).toBeVisible();
    await buses.getByRole('link', { name: 'Χ95' }).click();
    await expect(page).toHaveURL(/\/el\/buses\/x95$/);
    await expect(page.locator('.line-heading')).toContainText('Χ95');
});
