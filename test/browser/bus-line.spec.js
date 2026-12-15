// A bus line's page (decision 86; tools/buses/client/line.js), design G: a
// stop of the direction shown (the nearest you, or one picked from its list,
// typed or with the keyboard), its next buses, and its buses by the hour on
// the day picked; the other direction, across the street; the line's hours
// and how often its buses leave now; what's found in the page; and coming to
// it from the Buses page. What it says of the line is drawn by the server
// (bus-line-pages.test.js), and its times worked out by line-times.js
// (line-times.test.js). The tests' clock: Wednesday 21 October 2026, 12:00,
// standing at Syntagma (fixtures.js).
import { expect, test } from './fixtures.js';

const search = page => page.getByLabel('Find a stop by name or code, or a line');
const field = page => page.getByRole('combobox', { name: 'Stop' });
const list = page => page.locator('[role="listbox"]:not([hidden])');

test('its stop: the nearest you, its next buses and its buses by the hour; the other way from across the street, kept in the address', async ({ page }) => {
    await page.goto('/buses/040');
    await expect(page.getByRole('heading', { level: 1, name: /040/ })).toBeVisible();
    // Towards Syntagma: the nearest stop a bus can be taken from (Syntagma is
    // where it ends, ZAPPEIO only the night's)
    await expect(field(page)).toHaveValue('MAKRYGIANNH');
    await expect(page.locator('#line-nearest')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#line-stop-status')).toContainText(/Nearest to you.*\d+ m from you/);
    await expect(page.locator('#line-stop-stations').getByRole('link', { name: /Acropolis/ })).toHaveAttribute('href', '/subway/stations/acropolis');
    // No next buses: OASA shows no 040 there (the tests' fake), and the next
    // not on its way yet comes in over an hour (decision 87)
    await expect(page.locator('#line-next')).toBeHidden();
    // Its buses today by the hour: worked out from the ride, noon's hour now
    await expect(page.getByRole('heading', { name: 'Times here' })).toBeVisible();
    await expect(page.locator('#line-tt-about')).toBeVisible();
    await expect(page.locator('.tt-row.tt-now')).toHaveAttribute('data-hour', '12');
    await expect(page.locator('.tt-row.tt-now .tt-now-tag')).toHaveText('Now');
    await expect(page.locator('.tt-next')).toHaveCount(1);
    await expect(page.locator('.tt-next .sr-only')).toHaveText(/^about 12:\d\d, the next$/);
    await expect(page.locator('.tt-row[data-hour="11"] .tt-gone').first()).toBeVisible();
    // The hour now a third of the way down the window: two hours above it
    await expect(page.locator('.tt-row.tt-now')).toBeInViewport();
    expect(await page.locator('#line-tt').evaluate(f => [...f.querySelectorAll('.tt-row')].findIndex(r => r.offsetTop + r.offsetHeight > f.scrollTop + 5))).toBe(
        await page.locator('.tt-row').evaluateAll(rows => rows.findIndex(r => r.classList.contains('tt-now')) - 2));

    // The other way: its first stop, Syntagma, nearest; its buses leaving
    const back = page.getByRole('button', { name: 'To PEIRAIAS', exact: true });
    await expect(page.getByRole('button', { name: 'To SYNTAGMA', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await back.click();
    await expect(page).toHaveURL(/\/buses\/040\?dir=1$/);
    await expect(back).toHaveAttribute('aria-pressed', 'true');
    await expect(back).toBeFocused();
    await expect(field(page)).toHaveValue('SYNTAGMA');
    // OASA's 040 there, live
    await expect(page.locator('#line-next .time-badge').first()).toHaveText(/^\d+'/);
    await expect(page.getByRole('heading', { name: 'Departures' })).toBeVisible();
    await expect(page.locator('#line-tt-about')).toBeHidden();
    await expect(page.locator('.line-facts[data-shows="1"]')).toBeVisible();
    await expect(page.locator('.line-facts[data-shows="0"]')).toBeHidden();
    // Opened again from its address, that way
    await page.reload();
    await expect(page.locator('#line-bar [data-direction="1"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(field(page)).toHaveValue('SYNTAGMA');
});

test('a stop picked from the list: by its name or a station near it, with the keyboard alone; it goes in the address', async ({ page }) => {
    await page.goto('/buses/040');
    await expect(field(page)).toHaveValue('MAKRYGIANNH');
    await field(page).click();
    await expect(field(page)).toHaveAttribute('aria-expanded', 'true');
    // Every stop towards Syntagma, the night route's ZAPPEIO with them, the one picked marked
    await expect(list(page).getByRole('option')).toHaveCount(39);
    await expect(list(page).getByRole('option', { selected: true })).toContainText('MAKRYGIANNH');
    await expect(list(page).getByRole('option', { name: /ZAPPEIO/ })).toContainText('Only 22:00-06:00');
    // A station near it finds it; in Greek letters too
    await page.keyboard.type('falir');
    await expect(list(page).getByRole('option').filter({ visible: true })).toHaveCount(1);
    await expect(list(page).getByRole('option').filter({ visible: true })).toContainText('HSAP N. FALHROY');
    await field(page).fill('Σταθμ');
    await expect(page.locator('#line-stop-status')).toHaveText('No stop with “Σταθμ” to SYNTAGMA.');
    await field(page).fill('φιξ');
    await page.keyboard.press('ArrowDown');
    const fix = list(page).getByRole('option', { name: /SYGGROY-FIX/ });
    await expect(fix).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('ST. SYGGROY-FIX');
    await expect(field(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(list(page)).toHaveCount(0);
    // Picked by hand: Nearest off, the stop in the address
    await expect(page.locator('#line-nearest')).toHaveAttribute('aria-pressed', 'false');
    await expect(page).toHaveURL(/\/buses\/040\?stop=\d+$/);
    await expect(page.locator('#line-stop-stations')).toContainText('Syggrou Fix');
    await page.reload();
    await expect(field(page)).toHaveValue('ST. SYGGROY-FIX');
    await expect(page.locator('#line-nearest')).toHaveAttribute('aria-pressed', 'false');
    // Escape closes the list, the stop's name back; Nearest picks the nearest again
    await field(page).click();
    await page.keyboard.type('zzz');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveValue('ST. SYGGROY-FIX');
    await page.locator('#line-nearest').click();
    await expect(field(page)).toHaveValue('MAKRYGIANNH');
    await expect(page).toHaveURL(/\/buses\/040$/);
});

// Decision 88: a trip from the stop picked, on the Trip page
test('"Trip from here" follows the stop picked and opens the Trip page from it; in Greek, it and the stations near the stop stay Greek', async ({ page }) => {
    await page.goto('/buses/040');
    await expect(field(page)).toHaveValue('MAKRYGIANNH');
    const trip = page.getByRole('link', { name: 'Trip from here' });
    await expect(trip).toHaveAttribute('href', /^\/trip\?from=37\.\d{5},23\.\d{5}&from-name=MAKRYGIANNH$/);
    await field(page).click();
    await page.keyboard.type('φιξ');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveValue('ST. SYGGROY-FIX');
    await expect(trip).toHaveAttribute('href', /&from-name=ST\.%20SYGGROY-FIX$/);
    await trip.click();
    await expect(page).toHaveURL(/\/trip$/);
    await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue('ST. SYGGROY-FIX');
    await expect(page.locator('#trip-locate')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('combobox', { name: 'To' })).toHaveValue('');
    // In Greek, once the page's script has drawn the stop picked
    await page.goto('/el/buses/040');
    await expect(page.getByRole('combobox', { name: 'Στάση' })).toHaveValue('ΜΑΚΡΥΓΙΑΝΝΗ');
    await expect(page.locator('#line-stop-stations').getByRole('link', { name: /Ακρόπολη/ })).toHaveAttribute('href', '/el/subway/stations/acropolis');
    await expect(page.getByRole('link', { name: 'Διαδρομή από εδώ' })).toHaveAttribute('href', /^\/el\/trip\?from=37\.\d{5},23\.\d{5}&from-name=%CE%9C%CE%91%CE%9A%CE%A1%CE%A5%CE%93%CE%99%CE%91%CE%9D%CE%9D%CE%97$/);
});

test('another day: its buses at the stop and the whole line that day; the night route\'s buses marked', async ({ page }) => {
    await page.goto('/buses/040');
    await expect(page.locator('.tt-next')).toHaveCount(1);
    await field(page).click();
    await list(page).getByRole('option', { name: /PEIRAIAS/ }).first().click();
    await expect(field(page)).toHaveValue('PEIRAIAS');
    // Its first stop: buses leaving, the night route's marked and said
    await expect(page.getByRole('heading', { name: 'Departures' })).toBeVisible();
    await expect(page.locator('#line-tt-notes')).toHaveText('* 22:00-06:00, also via ZAPPEIO');
    await expect(page.locator('.tt-row[data-hour="23"] .tt-mark').first()).toHaveText('*');

    const saturday = page.getByRole('button', { name: 'Saturday', exact: true });
    await saturday.click();
    await expect(saturday).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Weekdays, today', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('heading', { name: 'The whole line, Saturdays' })).toBeVisible();
    await expect(page.locator('.line-facts[data-shows="0"] [data-day="1"]')).toBeVisible();
    await expect(page.locator('.line-facts[data-shows="0"] [data-day="0"]')).toBeHidden();
    // Not today: nothing gone, nothing next, no hour now; the same time of day in view
    await expect(page.locator('.tt-gone, .tt-next, .tt-now')).toHaveCount(0);
    await expect(page.locator('.tt-row[data-hour="12"]')).toBeInViewport();
    // Scrolled away, a button brings this time back
    const now = page.getByRole('button', { name: 'This time' });
    await expect(now).toBeHidden();
    await page.locator('#line-tt').evaluate(f => f.scrollTo(0, f.scrollHeight));
    await expect(now).toBeVisible();
    await now.click();
    await expect(page.locator('.tt-row[data-hour="12"]')).toBeInViewport();
    await expect(now).toBeHidden();
});

// Decision 99: a line's own days. The Χ95's Saturday and Sunday have the same
// buses (the browser tests' data): one button, its short names for the eye,
// the days whole for screen readers
test('a line\'s own days: the Χ95\'s Saturday and Sunday one button, heard whole', async ({ page }) => {
    await page.goto('/buses/x95');
    await expect(page.locator('.line-day [aria-hidden="true"]')).toHaveText(['Mon-Fri', 'Sat-Sun']);
    await expect(page.getByRole('button', { name: 'Monday to Friday, today', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const weekend = page.getByRole('button', { name: 'Saturday and Sunday', exact: true });
    await weekend.click();
    await expect(weekend).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'The whole line, Saturday, Sunday and holidays' })).toBeVisible();
    await expect(page.locator('.line-facts[data-shows="0"] [data-day="1"]')).toBeVisible();
});

// Decision 87: with no live bus of the line, "Next here" has its next ones
// not on their way yet by the timetable, as the server sends them: at the
// Χ95's second stop, the 12:03 and 12:15 out of Syntagma
test('"Next here" with no bus of the line live: its next not on their way yet, by the timetable', async ({ page }) => {
    await page.goto('/buses/x95?stop=60589');
    await expect(field(page)).toHaveValue('BYZANTINO MOYSEIO - RHGILLHS');
    const next = page.locator('#line-next .time-badge');
    await expect(next).toHaveText([/^~3'about 3 minutes/, /^~15'about 15 minutes/]);
});

test('its hours today and how often its buses leave now, the part of the day marked', async ({ page }) => {
    await page.goto('/el/buses/040');
    const summary = page.locator('.line-summary:not([hidden])');
    // Noon on a weekday, by the 040's schedule in the tests' data
    await expect(summary).toContainText(/^Όλο το 24ωρο, τώρα κάθε /);
    await expect(summary.locator('.line-now strong [aria-hidden="true"]')).toHaveText(/^\d+(-\d+)?'$/);
    const now = page.locator('.line-facts:not([hidden]) .line-facts-list:not([hidden]) .line-part-now');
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
    await expect(page.getByRole('combobox', { name: 'Στάση' })).toHaveValue('ΜΑΚΡΥΓΙΑΝΝΗ');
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

// Found in page (or by a search result's link to its text): the stops of
// both directions are there, in their closed lists, hidden until found
test('a stop found in the page in the other direction shows that direction, its list open', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'hidden="until-found" is Chromium\'s so far');
    await page.goto('/buses/040');
    await expect(field(page)).toHaveValue('MAKRYGIANNH');
    // DEKAEPTA: only on the way back
    await page.evaluate(() => {
        const found = [...document.querySelectorAll('#line-stops-1 .line-option-name')].find(name => name.textContent.includes('DEKAEPTA'));
        found.closest('[hidden]').dispatchEvent(new Event('beforematch', { bubbles: true }));
    });
    await expect(page.locator('#line-bar [data-direction="1"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/dir=1$/);
    await expect(field(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#line-stops-1')).toBeVisible();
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
