// Every page, in both languages, once its scripts have drawn it: in the right
// language, no axe-core violations (WCAG 2.2 AA), and usable with the keyboard
// alone, with only the page scrolling. The pages: site-pages.js.
import { axe, expect, keyboardWalk, onlyOn, test } from './fixtures.js';
import { EVERY_PAGE, READY } from './site-pages.js';

for (const [path, lang, url] of EVERY_PAGE) {
    test(`${url}`, { tag: '@every-page' }, async ({ page }, testInfo) => {
        await page.goto(url);
        if (READY[path]) await expect(page.locator(READY[path]).first()).toBeAttached();
        await expect(page.locator('html')).toHaveAttribute('lang', lang);

        expect(await axe(page), 'axe-core violations').toEqual([]);

        // Only the page scrolls, never the window with the navigation in it
        const window = await page.evaluate(() => ({ scroll: document.documentElement.scrollHeight, height: innerHeight }));
        expect(window.scroll, 'the window scrolls').toBeLessThanOrEqual(window.height);

        // Phones have no keyboard, except that some people use one with them;
        // WebKit only tabs to links when Safari's setting is on, so it's skipped
        // there. The English pages only: the Greek ones have the same controls
        // in the same order, and their longer words are the 200% check's
        if (lang === 'en' && testInfo.project.name !== 'iphone') {
            // (a bus line has three stops per bus stop: the stop, its star, its walking directions)
            const walk = await keyboardWalk(page, { max: 200 });
            expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
        }
    });
}

// The same pages in the light mode: the colours are the whole difference, so
// axe-core is what matters. The phone's layout and the desktop's: the iPhone
// has the phone's, with the same stylesheet
test.describe('in the light mode', { tag: '@every-page' }, () => {
    test.use({ colorScheme: 'light' });
    test.beforeEach(onlyOn('phone', 'desktop'));
    for (const [path, lang, url] of EVERY_PAGE) {
        test(`${url}`, async ({ page }) => {
            await page.goto(url);
            if (READY[path]) await expect(page.locator(READY[path]).first()).toBeAttached();
            await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'light');
            await expect(page.locator('html')).toHaveAttribute('lang', lang);
            expect(await axe(page), 'axe-core violations').toEqual([]);
        });
    }
});

// axe-core can't tell: the star's yellow, which this button wore by mistake
// for two months, reads well enough on the dark page too
test('the not-found page\'s way home is the site\'s blue, in both modes', async ({ page }) => {
    for (const colorScheme of ['dark', 'light']) {
        await page.emulateMedia({ colorScheme });
        await page.goto('/nope');
        const blue = await page.evaluate(() => {
            const probe = document.body.appendChild(document.createElement('i'));
            probe.style.color = 'var(--bs-primary)';
            const color = getComputedStyle(probe).color;
            probe.remove();
            return color;
        });
        const home = page.getByRole('link', { name: 'Go to the home page' });
        await expect(home, colorScheme).toHaveCSS('color', blue);
        await expect(home, colorScheme).toHaveCSS('border-top-color', blue);
    }
});
