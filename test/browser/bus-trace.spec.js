// Every request the bus page makes in a scripted visit, second by second:
// what it asks of /api/arrivals, and so of OASA, written down so a change to
// how the page polls (tools/buses/client/) can't change it unnoticed. A change
// that means to (new numbers, agreed first: decision 45) updates these lists.
import { onScreen, watchRequests } from './bus-requests.js';
import { expect, onlyOn, test } from './fixtures.js';

// Which stops are on screen depends on the device's fonts and sizes: one device
test.beforeEach(onlyOn('phone'));
test.use({ viewport: { width: 390, height: 600 } });

// The requests from now on, as [the second they were made in, stop code], in
// order (run() moves the clock on a whole second at a time from now)
async function recorder(page, asks) {
    const from = (await asks()).length;
    const t0 = await page.evaluate(() => Date.now());
    return async () => (await asks()).slice(from)
        .map(a => [Math.floor((a.at - t0) / 1000), a.code])
        .sort(([t1, c1], [t2, c2]) => t1 - t2 || c1.localeCompare(c2));
}

// After a scroll or a tap, the stops it asks for at once: the browser says
// which stops came on screen when it draws, in real time, so the clock waits
// for those first (each asked for at the second the scroll or tap came)
const askedFor = (page, codes) => page.waitForFunction(codes => codes.every(code => window.__asks.some(a => a.code === code)), codes);

test('the stops nearby: more stops, refreshes for 2 minutes, a scroll, a stop opened, empty stops hidden', async ({ page }) => {
    const { asks, run } = await watchRequests(page);
    await page.goto('/buses');
    await expect(page.locator('.stop-item .time-badge').first()).toBeVisible();
    await run(1);
    const trace = await recorder(page, asks);

    await page.locator('#show-more-btn').click();
    await page.locator('#app-content').evaluate(m => m.scrollTo(0, 0));
    await askedFor(page, await onScreen(page));
    await run(125);
    await page.locator('#app-content').evaluate(m => m.scrollTo(0, m.scrollHeight));
    await askedFor(page, await onScreen(page));
    await run(5);
    const [first] = await onScreen(page);
    // Once opened (Bootstrap's opening done), it's asked for if it's due: wait
    // for that before the clock moves on, else the opening ends in real time
    // or on the clock's next second, whichever comes first
    await page.locator(`[data-stop="${first}"] .stop-toggle`).click();
    await expect(page.locator(`[data-stop="${first}"] .accordion-collapse`)).toHaveClass(/\bcollapse show\b/);
    await run(35);
    await page.locator('#toggle-empty-btn').click();
    await run(65);

    expect(await trace()).toEqual(NEARBY);
});

// A line's page (decision 86, agreed 3 December 2026 as Home's numbers): its
// stop when picked, then on the Buses page's tiers by its next bus, each
// said &for=line; another stop picked is asked for at once; nothing once
// the page has gone untouched for 10 minutes
test('a line: its stop at once and on the tiers, another picked at once, nothing after 10 minutes untouched', async ({ page }) => {
    // 140 seconds a second at a time, then 14 minutes: longer than most on a busy machine
    test.slow();
    const { asks, run } = await watchRequests(page);
    await page.goto('/buses/040');
    // The nearest stop picked (its status says so)
    await expect(page.locator('#line-stop-status span').first()).toBeVisible();
    // With the location allowed, the nearest stop alone, not the line's first before it
    await page.waitForFunction(() => window.__asks.length > 0);
    expect((await asks()).map(a => a.code)).toEqual(['60856']);
    await run(1);
    const trace = await recorder(page, asks);

    // (picked once the clock goes a second at a time, so each refresh falls in the same second every run)
    await page.getByRole('combobox', { name: 'Stop' }).click();
    await page.getByRole('option', { name: /PANTEIOS/ }).click();
    await page.waitForFunction(() => window.__asks.some(a => a.code === '60810'));
    await run(70);
    await page.locator('#line-nearest').click();
    await page.waitForFunction(() => window.__asks.filter(a => a.code === '60856').length > 1);
    await run(70);
    expect(await trace()).toEqual(LINE);
    expect(new Set((await asks()).map(a => a.for))).toEqual(new Set(['line']));
    // Untouched for 10 minutes: no more
    const settled = async () => {
        await page.waitForFunction(() => window.__pending === 0);
        return (await asks()).length;
    };
    await page.clock.runFor(10 * 60_000);
    const before = await settled();
    await page.clock.runFor(4 * 60_000);
    expect(await settled()).toBe(before);
});

// Allowed, but no position comes: the line's first stop, once it's waited 5 s for one
test.describe('a line, the location allowed but no position', () => {
    test.use({ location: { permission: 'granted', answer: 'never' } });
    test('its first stop asked for after 5 s, and nothing before', async ({ page }) => {
        const { asks, run } = await watchRequests(page);
        await page.goto('/buses/040');
        await expect(page.locator('#line-next .time-badge').first()).toBeVisible();
        expect(await asks()).toEqual([]);
        await run(6);
        expect((await asks()).map(a => [a.code, a.for])).toEqual([['10183', 'line']]);
    });
});

const NEARBY = [
    [30, '10341'], [30, '10361'], [30, '60718'], [30, '60991'], [30, '60998'],
    [60, '60002'],
    [62, '10341'], [62, '10361'], [62, '60718'], [62, '60991'], [62, '60998'],
    [94, '10341'], [94, '10361'], [94, '60718'], [94, '60991'], [94, '60998'],
    [122, '60002'],
    [125, '10343'], [125, '60015'], [125, '61020'], [125, '61197'], [125, '61335'], [125, '61357'],
    [126, '60998'],
    [130, '10341'],
    [157, '61197'], [157, '61335'], [157, '61357'],
    [158, '60998'],
    [162, '10341'],
    [187, '10343'], [187, '60015'],
    [189, '61197'], [189, '61335'], [189, '61357'],
    [190, '60998'],
    [194, '10341'],
    [221, '61197'], [221, '61335'], [221, '61357'],
    [222, '60998'],
    [226, '10341'],
];
// PANTEIOS picked, asked at once, then every 32 s (its next bus within 10');
// Nearest again at 70 s: MAKRYGIANNH asked at once, then at 62 s (within 20')
const LINE = [[0, '60810'], [32, '60810'], [64, '60810'], [70, '60856'], [132, '60856']];
