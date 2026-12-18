// The live site with its real data (npm run test:live, nightly): the pages
// load without errors and pass axe-core with their live content, in both
// languages (decision 103), the planner finds a route in the real timetable, the
// lift status and the announcements come in, the Info page's facts aren't
// too old, the bus page gets live times from OASA and has the lines, and the
// Trip page plans with the buses' times. Only
// what breaks is checked, not what changes: at 3 a.m. there may be no buses,
// but there must be an answer.
import { axe, expect, test } from '../browser/fixtures.js';
import { hashOf, inlineScripts } from '../../server/csp.js';
import { FACTS_MAX_AGE_DAYS } from '../../server/diagnostics/site.js';

// The real time, not the browser tests' fixed one; the location stays Syntagma
test.use({ now: null });

// Each page as it is with its live content, in both languages, checked with
// axe-core (decision 103): Home with its status, a route with a change, Info
// with every section open, and the pages a script doesn't fill. Home asks
// OASA for the stops near you, as it did before this check; the bus page is
// checked in its own test below, so it's opened once. Content that doesn't
// come is another test's failure: the page is checked as it is
const CHECKED = [
    ['/', '#home-status .status-chip, #disruptions details'],
    ['/subway?from=kifisia&to=airport', '.result-card'],
    ['/info', '#sec-announcements li'],
    ['/offline', 'h1'],
    ['/a-page-that-isnt-there', 'h1'],
];
for (const lang of ['en', 'el']) {
    for (const [path, ready] of CHECKED) {
        const url = lang === 'el' ? `/el${path === '/' ? '' : path}` : path;
        test(`${url}: no axe-core violations, with its live content`, async ({ page }) => {
            await page.goto(url);
            await expect(page.locator('html')).toHaveAttribute('lang', lang);
            if (path === '/info') {
                const closed = page.locator('.accordion-button.collapsed');
                for (let n = await closed.count(); n > 0; n--) await closed.first().click();
                await expect(closed).toHaveCount(0);
            }
            await page.locator(ready).first().waitFor({ timeout: 15_000 }).catch(() => {});
            expect(await axe(page)).toEqual([]);
        });
    }
}

test('the planner finds a route in the real timetable', async ({ page }) => {
    await page.goto('/subway?from=syntagma&to=airport');
    await expect(page.locator('.result-card').first()).toBeVisible();
    await page.goto('/subway/stations/syntagma');
    await expect(page.locator('h1')).toContainText('Syntagma');
});

// The tram's card only: the other options can go by metro, with their diagrams
test('the planner finds a tram trip in the real timetable, without a train diagram', async ({ page }) => {
    await page.goto('/subway?from=fix&to=zappeio');
    const tram = page.locator('.result-card').first();
    await expect(tram).toContainText('T6');
    await expect(tram.locator('.train-diagram')).toHaveCount(0);
});

// STASY's lift page is read (server/info/lifts.js): its stations are ours,
// and the page hasn't changed (or /api/lifts would answer 503)
test('the lift status comes in', async ({ page }) => {
    const res = await page.request.get('/api/lifts');
    expect(res.status()).toBe(200);
    const { fetched, stations } = await res.json();
    expect(Date.now() - Date.parse(fetched)).toBeLessThan(2 * 3_600_000);
    for (const [id, { status }] of Object.entries(stations)) expect(['partial', 'closed'], id).toContain(status);
});

test('the announcements come in', async ({ page }) => {
    await page.goto('/info');
    const list = page.locator('#announcements');
    await expect(list).not.toContainText('Loading announcements');
    await expect(list).not.toContainText('Couldn\'t load the announcements');
});

// Closing times, prices and night buses are written by hand: a reminder to
// check them again, as visitors see them (the dates come from tools/info/data.json)
test(`the facts on the Info page were checked in the last ${FACTS_MAX_AGE_DAYS} days`, async ({ page }) => {
    await page.goto('/info');
    const notes = await page.locator('.info-source').allTextContents();
    const dates = notes.flatMap(text => [...text.matchAll(/Checked on (\d\d)\/(\d\d)\/(\d{4})/g)]).map(([, d, m, y]) => `${y}-${m}-${d}`);
    expect(dates.length, 'the "Checked on" notes').toBeGreaterThanOrEqual(4);
    const old = dates.filter(date => (Date.now() - Date.parse(date)) / 86_400_000 > FACTS_MAX_AGE_DAYS);
    expect(old, 'checked too long ago: check them against the linked sources, then update the page and tools/info/data.json').toEqual([]);
});

test('the bus page gets live times from OASA', async ({ page }) => {
    // Every answer the page gets for its stops
    const answers = [];
    page.on('response', async res => {
        if (!res.url().includes('/api/arrivals?')) return;
        answers.push({ status: res.status(), body: await res.json().catch(() => null) });
    });
    await page.goto('/buses');
    await expect(page.locator('.stop-item').first()).toBeVisible();
    const stops = await page.locator('.stop-item').count();
    // The stops on screen have been asked for (the page asks one request per stop)
    await expect.poll(() => answers.filter(a => a.body).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(Math.min(stops, 3));

    expect(answers.map(a => a.status), 'HTTP statuses').toEqual(answers.map(() => 200));
    const unavailable = answers.flatMap(a => Object.entries(a.body?.stops ?? {}).filter(([, s]) => s.unavailable).map(([code]) => code));
    expect(unavailable, 'stops OASA gave no answer for').toEqual([]);
    await expect(page.locator('#bus-status')).not.toContainText('Live times are unavailable');
    expect(await axe(page)).toEqual([]);
});

// From last night's data build; no stop is opened, so OASA isn't asked. A
// line's page (decision 86), its stops in order and its hours by the schedule
test('a bus line has its page, with its stops in order, and the bus page finds it', async ({ page }) => {
    await page.goto('/buses/040');
    await expect(page.locator('.line-heading')).toContainText('040');
    // Its stops, in the stop field's list (drawn by the server, open or not)
    await expect.poll(() => page.locator('#line-stops-0 [role="option"]').count()).toBeGreaterThan(10);
    await expect(page.locator('.line-summary:not([hidden])')).toContainText(/All day|\d\d:\d\d-\d\d:\d\d|No buses today/);
    await page.goto('/buses');
    await page.getByLabel('Find a stop by name or code, or a line').fill('x95');
    await expect(page.locator('#search-results a[href="/buses/x95"]').first()).toContainText('Χ95');
});

// The Trip page with the buses for everyone (decision 39): last night's
// buses.json loads, and a trip from a station to a public place away from
// the metro gets an answer. At night there may be no bus on it, but there
// must be an answer, by metro, tram, bus or on foot
test('the Trip page plans a trip with the buses\' times', async ({ page }) => {
    const buses = page.waitForResponse(res => res.url().includes('/data/buses.json'));
    await page.goto('/trip');
    expect((await buses).status(), 'buses.json').toBe(200);
    // Typing before the page has loaded its data is lost
    await page.waitForLoadState('networkidle');
    await page.getByRole('combobox', { name: 'From' }).fill('Σύνταγμα');
    await page.locator('#trip-from-list [role="option"]').first().click();
    await page.getByRole('combobox', { name: 'To' }).fill('Ίδρυμα Σταύρος Νιάρχος');
    await page.locator('#trip-to-list [role="option"]').first().click();
    await expect(page.locator('.trip-card').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('combobox', { name: 'To' })).toHaveValue(/Σταύρος Νιάρχος/);
    await expect(page.getByText('The bus times couldn\'t be loaded')).toHaveCount(0);
    await expect(page.getByText('Wayhop has been updated')).toHaveCount(0);
});

// Decision 89: Google Maps shares a place as nothing but a short link, which
// the server follows to the place's name and address; Google can change
// where its links lead without notice. Two public places, as Google Maps for
// Android shared them on 5 December 2026: a station, by its name, and a
// museum, by its name and address (where OpenStreetMap has the number)
test('a place shared from Google Maps is found', async ({ page }) => {
    /** @param {string} link */
    const shared = async link => {
        const res = await page.request.post('/trip/shared', { form: { title: '', text: `${link}?g_st=am` }, maxRedirects: 0 });
        expect(res.status(), link).toBe(303);
        const location = res.headers().location ?? '';
        expect(location, link).toMatch(/^\/trip#to=/);
        return new URLSearchParams(location.slice('/trip#'.length));
    };
    const station = await shared('https://maps.app.goo.gl/VuUxEtbzgpWSqSUs8');
    expect(station.get('to-kind')).toBe('metro');
    expect(station.get('to-name')).toMatch(/^(Σύνταγμα|Syntagma)$/);
    const museum = await shared('https://maps.app.goo.gl/7pMaWTDbJujwS3Kk7');
    expect(museum.get('to-name')).toMatch(/^(Μουσείο Ακρόπολης|Acropolis Museum)$/);
    const [lat, lng] = (museum.get('to') ?? '').split(',').map(Number);
    expect(Math.hypot((lat - 37.96852) * 111_320, (lng - 23.72849) * 87_870), 'metres from the museum').toBeLessThan(150);
});

test('the Content-Security-Policy is sent and allows the page\'s own inline scripts', async ({ page }) => {
    const response = await page.goto('/');
    const headers = response.headers();
    const policy = headers['content-security-policy'] ?? headers['content-security-policy-report-only'];
    expect(policy, 'a policy, enforced or report-only').toBeTruthy();
    for (const script of inlineScripts(await response.text())) expect(policy).toContain(hashOf(script));
});

