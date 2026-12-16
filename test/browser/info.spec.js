// The Info page: its sections (Bootstrap's accordion) with the keyboard, the
// metro, tram and suburban railway maps, and every section open passing axe
// and the keyboard walk.
import { axe, expect, keyboardWalk, onlyOn, openSection, test } from './fixtures.js';

for (const lang of ['', '/el']) {
    test(`${lang || '/'}info sections, maps and station lists`, async ({ page }, { project }) => {
        await page.goto(`${lang}/info`);
        // Every section starts closed, the announcements too
        await expect(page.locator('#toggle-announcements')).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#sec-announcements')).toBeHidden();
        await expect(page.locator('#toggle-map')).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#sec-map')).toBeHidden();

        // Enter opens the maps, then the metro's; Space its station list (a click on the iPhone)
        const press = async (selector, key) => {
            if (project.name === 'iphone') return page.locator(selector).click();
            await page.locator(selector).focus();
            await page.keyboard.press(key);
        };
        await press('#toggle-map', 'Enter');
        await expect(page.locator('#toggle-map')).toHaveAttribute('aria-expanded', 'true');
        // Both maps start closed, with a line between them
        await expect(page.locator('#toggle-metro')).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#toggle-tram')).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('h3:has(#toggle-tram)')).toHaveCSS('border-top-width', '1px');
        await expect(page.locator('h3:has(#toggle-metro)')).toHaveCSS('border-top-width', '0px');
        await press('#toggle-metro', 'Enter');
        await expect(page.locator('#metro-map > .map-svg .map-station').first()).toBeAttached();
        // Stubs to the tram and the suburban railway, each ending in its line's
        // badge; A1 and A2 thin beside M3 to the Airport
        await expect(page.locator('#metro-map .map-stub')).toHaveCount(15);
        await expect(page.locator('#metro-map .map-guest')).toHaveCount(2);
        await expect(page.locator('#metro-map .map-badge.line-t6')).toHaveCount(3);
        await expect(page.locator('#metro-map .map-badge.line-a3')).toHaveCount(1);
        // The zoom buttons hold only their icons
        const button = page.locator('.map-btn').first();
        await expect(button).toHaveText('');
        expect((await button.locator('svg').boundingBox()).width).toBeLessThan(30);

        await press('#toggle-station-list', ' ');
        await expect(page.locator('#toggle-station-list')).toHaveAttribute('aria-expanded', 'true');
        expect(await page.locator('#station-list li').count()).toBeGreaterThan(50);
        await expect(page.locator('#toggle-map')).toHaveAttribute('aria-expanded', 'true');

        // The tram: its own map, with the loop's arrows and the metro's stubs, and its stops
        await press('#toggle-tram', 'Enter');
        const tram = page.locator('#tram-map');
        await expect(tram.locator('.map-station')).toHaveCount(60);
        await expect(tram.locator('.map-arrow')).toHaveCount(14);
        await expect(tram.locator('.map-stub')).toHaveCount(8);
        // Each stub ends in its line's badge (white text on the metro's colours), besides the tram lines' 4
        await expect(tram.locator('.map-badge')).toHaveCount(12);
        await expect(tram.locator('.map-badge.line-m2 text').first()).toHaveCSS('fill', 'rgb(255, 255, 255)');
        // The ends of the lines are bold, like the changes
        await expect(tram.locator('[data-station="asklipieio-voulas"] text')).toHaveCSS('font-weight', '700');
        await expect(tram.locator('[data-station="kolymvitirio"] text')).toHaveCSS('font-weight', '400');
        await expect(tram.locator('.map-svg')).toHaveAttribute('aria-label', lang ? 'Χάρτης τραμ' : 'Tram map');
        await press('#toggle-tram-stop-list', ' ');
        await expect(page.locator('#tram-stop-list h5')).toHaveCount(2);
        // Every stop listed a link to its page (decision 100), but for the loop's other way, said in a sentence
        await expect(page.locator('#tram-stop-list a')).toHaveCount(56);
        await expect(page.locator('#tram-stop-list .station-way')).toContainText(lang ? 'Προς Ακτή Ποσειδώνος' : 'Toward Akti Posidonos');

        // The railway: the city's stations and the Airport, where lines go on, and its stations as links
        await press('#toggle-suburban', 'Enter');
        const suburban = page.locator('#suburban-map');
        await expect(suburban.locator('.map-station')).toHaveCount(25);
        await expect(suburban.locator('.map-beyond-name')).toHaveText(lang ? ['προς Χαλκίδα', 'προς Κιάτο'] : ['to Chalkida', 'to Kiato']);
        await expect(suburban.locator('.map-guest')).toHaveCount(1);
        await expect(suburban.locator('.map-svg')).toHaveAttribute('aria-label', lang ? 'Χάρτης Προαστιακού' : 'Suburban railway map');
        await press('#toggle-suburban-station-list', ' ');
        await expect(page.locator('#suburban-station-list h5')).toHaveCount(4);
        await expect(page.locator('#suburban-station-list a')).toHaveCount(47);

        await page.locator('#toggle-announcements').click();
        await expect(page.locator('#sec-announcements')).toBeVisible();

        // Every section open
        const closed = page.locator('.accordion-button.collapsed');
        for (let n = await closed.count(); n > 0; n--) await closed.first().click();
        await expect(closed).toHaveCount(0);
        expect(await axe(page)).toEqual([]);
        if (project.name !== 'iphone') {
            const walk = await keyboardWalk(page);
            expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
        }
    });
}

test('the tram map zooms with the keyboard and its buttons', async ({ page }) => {
    await page.goto('/info');
    await openSection(page, '#toggle-map');
    await page.locator('#toggle-tram').click();
    const tram = page.locator('#tram-map');
    const svg = tram.locator('.map-svg');
    await expect(tram.locator('.map-station').first()).toBeAttached();
    const whole = await svg.getAttribute('viewBox');
    await svg.focus();
    await page.keyboard.press('+');
    await expect(tram).toHaveClass(/zoomed/);
    const zoomed = await svg.getAttribute('viewBox');
    await page.keyboard.press('ArrowDown');
    await expect(svg).not.toHaveAttribute('viewBox', zoomed);
    await page.keyboard.press('0');
    await expect(svg).toHaveAttribute('viewBox', whole);
    await expect(tram).not.toHaveClass(/zoomed/);
    await tram.locator('[data-zoom="in"]').click();
    await expect(tram).toHaveClass(/zoomed/);
    await tram.locator('[data-zoom="reset"]').click();
    await expect(tram).not.toHaveClass(/zoomed/);
    // The metro map is still closed, and undrawn
    await expect(page.locator('#metro-map .map-svg')).toHaveCount(0);
});

// A station on any of the maps opens its own page (decision 100)
for (const { part, station, path, name } of [
    { part: 'metro', station: '[data-station="dafni"] circle', path: '/subway/stations/dafni', name: 'Dafni' },
    { part: 'tram', station: '[data-station="kolymvitirio"] circle', path: '/tram/stops/kolymvitirio', name: 'Kolymvitirio' },
]) {
    test(`a stop on the ${part} map opens its page`, async ({ page }) => {
        await page.goto('/info');
        await openSection(page, '#toggle-map');
        await page.locator(`#toggle-${part}`).click();
        const stop = page.locator(`#${part}-map ${station}`);
        await expect(stop).toBeAttached();
        await stop.click();
        await expect(page).toHaveURL(url => url.pathname === path);
        await expect(page.locator('h1.station-name')).toContainText(name);
    });
}

test('a station on the suburban railway map opens its page, and from there the subway page with it as the destination, the railway switched on', async ({ page }) => {
    await page.goto('/info');
    await openSection(page, '#toggle-map');
    await page.locator('#toggle-suburban').click();
    const piraeus = page.locator('#suburban-map [data-station="piraeus"] .map-capsule');
    await expect(piraeus).toBeAttached();
    await piraeus.click();
    await expect(page).toHaveURL(url => url.pathname === '/suburban/stations/piraeus');
    await expect(page.locator('h1.station-name')).toContainText('Piraeus');
    await page.getByRole('link', { name: 'Plan a trip to here' }).click();
    // Piraeus is where it goes; From is the nearest station once the location
    // answers (from=syntagma joins the address then, sooner or later than this looks)
    await expect(page).toHaveURL(url => url.pathname === '/subway' && url.searchParams.get('to') === 'piraeus-suburban');
    await expect(page.locator('#stop-search-to')).toHaveValue('Piraeus (suburban)');
    await expect(page.getByRole('switch', { name: 'Suburban railway' })).toBeChecked();
});

test.describe('with a keyboard', () => {
    test.beforeEach(onlyOn('phone', 'desktop'));

    test('the suburban railway\'s list of stations opens the same', async ({ page }) => {
        await page.goto('/info');
        await openSection(page, '#toggle-map');
        await page.locator('#toggle-suburban').click();
        // The railway's part open and its map drawn (the list's links come
        // with it) before its list is opened: on GitHub's desktop run (3 Dec
        // 2026) a click while the part still slid open left the list shut
        await expect(page.locator('#suburban')).toHaveClass(/\bshow\b/);
        await expect(page.locator('#suburban-map .map-svg')).toBeAttached();
        await page.locator('#toggle-suburban-station-list').click();
        const athens = page.locator('#suburban-station-list a', { hasText: /^Athens$/ }).first();
        // The list on screen first: a link still in the closed list takes no
        // focus, and Enter then does nothing (flaky on CI's phone, #269)
        await expect(athens).toBeVisible();
        await athens.focus();
        await expect(athens).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(/\/suburban\/stations\/athens$/);
        await expect(page.locator('h1.station-name')).toContainText('Athens');
    });
});

// ── A section by its address (SEO · 4) ───────────────────────────────────────

// A heading at the top of the screen, or as near as the page scrolls (the
// box that scrolls), once the page has loaded and settled
async function atTop(page, heading) {
    await page.waitForLoadState('load');
    await expect.poll(async () => {
        const top = (await heading.boundingBox()).y;
        if (top < 0) return `above the screen (${top})`;
        if (top < 60) return 'at the top';
        // Every box it's in that scrolls (#app-content, <main> on a phone, the window) at its end
        const end = await heading.evaluate(el => {
            const boxes = [document.scrollingElement];
            for (let box = el.parentElement; box; box = box.parentElement) {
                if (/auto|scroll/.test(getComputedStyle(box).overflowY)) boxes.push(box);
            }
            return boxes.filter(box => box.scrollHeight > box.clientHeight + 1)
                .every(box => Math.ceil(box.scrollTop + box.clientHeight) >= box.scrollHeight - 1);
        });
        return end ? 'at the top' : `${top} px down, the page not scrolled to its end`;
    }).toBe('at the top');
}

for (const lang of ['', '/el']) {
    test(`${lang || '/'}info#airport opens that section at the top of the screen, the others closed`, async ({ page }, { project }) => {
        await page.goto(`${lang}/info#airport`);
        await expect(page.locator('#toggle-airport')).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#toggle-airport')).not.toHaveClass(/collapsed/);
        await expect(page.locator('#sec-airport')).toBeVisible();
        await expect(page.locator('#sec-airport')).not.toHaveAttribute('hidden');
        await expect(page.locator('#sec-airport')).toContainText('X95');
        await expect(page.locator('#sec-hours')).toBeHidden();
        await expect(page.locator('.accordion-button[aria-expanded="true"]')).toHaveCount(1);
        await atTop(page, page.locator('#airport'));
        // The address stays as it came
        await expect(page).toHaveURL(new RegExp(`${lang}/info#airport$`));
        expect(await axe(page)).toEqual([]);
        if (project.name !== 'iphone') {
            const walk = await keyboardWalk(page);
            expect(walk.problems, `keyboard walk: ${walk.stops.join(' → ')}`).toEqual([]);
        }
        // It closes by hand like any other, and the address forgets it
        await page.locator('#toggle-airport').click();
        await expect(page.locator('#sec-airport')).toBeHidden();
        await expect(page.locator('#sec-airport')).toHaveAttribute('hidden', 'until-found');
        await expect(page).toHaveURL(new RegExp(`${lang}/info$`));
    });
}

test('a part inside a section by its address: /info#metro opens Maps and the metro map, drawn', async ({ page }) => {
    await page.goto('/info#metro');
    await expect(page.locator('#toggle-map')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#toggle-metro')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#metro-map > .map-svg .map-station').first()).toBeAttached();
    await expect(page.locator('#toggle-tram')).toHaveAttribute('aria-expanded', 'false');
    // The tram's map left undrawn, as when opened by hand
    await expect(page.locator('#tram-map .map-svg')).toHaveCount(0);
    await atTop(page, page.locator('h3:has(#toggle-metro)'));
});

test('Home\'s "All announcements" address opens the announcements; a new address on the page opens its section', async ({ page }) => {
    await page.goto('/info#announcements');
    await expect(page.locator('#toggle-announcements')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#announcements li').first()).toBeVisible();
    await page.evaluate(() => { location.hash = 'night'; });
    await expect(page.locator('#toggle-night')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#sec-night')).toBeVisible();
    // An address naming nothing, or malformed, leaves the page as it is
    for (const hash of ['nope', '%']) {
        await page.goto('/about');
        await page.goto(`/info#${hash}`);
        await expect(page.locator('h1')).toBeVisible();
        await expect(page.locator('.accordion-button[aria-expanded="true"]')).toHaveCount(0);
    }
});

test('the address follows a section opened by hand, without a step for Back', async ({ page }) => {
    await page.goto('/about');
    await page.goto('/info');
    await openSection(page, '#toggle-tickets');
    await expect(page).toHaveURL(/\/info#tickets$/);
    await openSection(page, '#toggle-map');
    await expect(page).toHaveURL(/\/info#map$/);
    await openSection(page, '#toggle-tram');
    await expect(page).toHaveURL(/\/info#tram$/);
    // Closing the part: back to its section's address
    await page.locator('#toggle-tram').click();
    await expect(page.locator('#tram')).toHaveAttribute('hidden', 'until-found');
    await expect(page).toHaveURL(/\/info#map$/);
    // Closing another than the address's leaves it
    await page.locator('#toggle-tickets').click();
    await expect(page.locator('#sec-tickets')).toBeHidden();
    await expect(page).toHaveURL(/\/info#map$/);
    // Back: the page before, not a section
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);
    // Reopened from the address it had, with the language it's switched to
    await page.goto('/info#map');
    await expect(page.locator('#toggle-map')).toHaveAttribute('aria-expanded', 'true');
});

test.describe('found in a closed section', () => {
    // hidden="until-found" and links to a piece of text: Chromium's
    test.beforeEach(onlyOn('phone', 'desktop'));

    test('a search result\'s link to a piece of its text opens it', async ({ page }) => {
        await page.goto('/info#:~:text=X96');
        await expect(page.locator('#toggle-airport')).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#sec-airport')).toBeVisible();
        // Inside a part of a section: both open
        await page.goto('/about');
        await page.goto('/info#:~:text=Stations%20by%20line');
        await expect(page.locator('#toggle-map')).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#toggle-metro')).toHaveAttribute('aria-expanded', 'true');
    });

    test('closed, the text is in the page for search, though not shown', async ({ page }) => {
        await page.goto('/info');
        const panel = page.locator('#sec-tickets');
        await expect(panel).toBeHidden();
        await expect(panel).toHaveCSS('content-visibility', 'hidden');
        expect(await panel.evaluate(el => el.textContent.length)).toBeGreaterThan(200);
    });
});
