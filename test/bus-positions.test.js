import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import express from 'express';
import { athensWallMs, BUS_POSITIONS_TTL_MS, busPositions, createBusPositions } from '../server/oasa/bus-positions.js';
import { createOasaClient } from '../server/oasa/client.js';
import { createBusApi } from '../server/oasa/index.js';
import { BUS_ROUTES_PER_MINUTE } from '../server/oasa/limits.js';
import { createUsage } from '../server/oasa/usage.js';
import { listen } from './support/listen.js';

// Where each bus on a route is, for the Trip page to know the bus the rider
// moves with (decision 91, server/oasa/bus-positions.js): asked of OASA's
// getBusLocation, shared by every rider for 25 s, through /api/bus-positions

// OASA's answer for the 057 on 7 Dec 2026 at 08:00 (data/local/bus-locations)
const THE_057 = [
    { VEH_NO: '10128', CS_DATE: '2026-12-07 08:00:21.000', CS_LAT: '37.987021', CS_LNG: '23.720314', ROUTE_CODE: '1810', VEH_HEADING: 137 },
    { VEH_NO: '07044', CS_DATE: '2026-12-07 08:00:09.000', CS_LAT: '37.996524', CS_LNG: '23.715942', ROUTE_CODE: '1810', VEH_HEADING: 346 },
];

test('OASA\'s time of a position is Athens\'s clock: 2 hours ahead of UTC in winter, 3 in summer', () => {
    assert.equal(athensWallMs('2026-12-07 08:00:21.000'), Date.parse('2026-12-07T06:00:21Z'));
    assert.equal(athensWallMs('2026-07-01 08:00:21.000'), Date.parse('2026-07-01T05:00:21Z'));
    // The hour after the clocks go back is read once, as winter time's first
    assert.equal(athensWallMs('2026-10-25 03:30:00.000'), Date.parse('2026-10-25T01:30:00Z'));
    // The hour skipped as they go forward doesn't exist: read as winter time
    assert.equal(athensWallMs('2026-03-29 03:30:00.000'), Date.parse('2026-03-29T01:30:00Z'));
    for (const nonsense of [null, undefined, '', 'yesterday', '2026-12-07']) assert.equal(athensWallMs(nonsense), null);
});

test('each bus as the Trip page takes it: the vehicle code as the arrivals give it, where, its heading, when; a bus with no usable place or time left out', () => {
    assert.deepEqual(busPositions(THE_057), [
        { vehicle: '10128', lat: 37.987021, lng: 23.720314, heading: 137, at: Date.parse('2026-12-07T06:00:21Z') },
        { vehicle: '7044', lat: 37.996524, lng: 23.715942, heading: 346, at: Date.parse('2026-12-07T06:00:09Z') },
    ]);
    const [bus] = THE_057;
    assert.deepEqual(busPositions([{ ...bus, VEH_HEADING: null }]).map(b => b.heading), [null]);
    assert.deepEqual(busPositions([{ ...bus, CS_LAT: '0' }, { ...bus, CS_LNG: 'x' }, { ...bus, CS_DATE: '' }, { ...bus, VEH_NO: '' }, null]), []);
    for (const nothing of [null, 'error', {}]) assert.deepEqual(busPositions(nothing), []);
});

// A fake clock, and a fake OASA client recording what's asked
function setup(answer = () => THE_057) {
    let t = Date.parse('2026-12-07T06:01:00Z');
    const asked = [];
    const usage = createUsage({ now: () => t });
    const client = { request: async (act, route) => { asked.push(`${act}:${route}`); return answer(); } };
    const positions = createBusPositions({ client, now: () => t, usage });
    return { positions, asked, usage, advance: ms => { t += ms; } };
}

test(`a route's positions are kept ${BUS_POSITIONS_TTL_MS / 1000} s for everyone, and simultaneous requests share one; each answer counted by where it came from`, async () => {
    const { positions, asked, usage, advance } = setup();
    assert.equal(positions.isCached('1810'), false);
    const [a, b] = await Promise.all([positions.routePositions('1810'), positions.routePositions('1810')]);
    assert.equal(a, b);
    assert.deepEqual(a.buses.map(bus => bus.vehicle), ['10128', '7044']);
    assert.equal(a.stale, false);
    assert.deepEqual(asked, ['getBusLocation:1810']);
    advance(BUS_POSITIONS_TTL_MS - 1);
    assert.equal(positions.isCached('1810'), true);
    await positions.routePositions('1810');
    assert.equal(asked.length, 1);
    advance(1);
    assert.equal(positions.isCached('1810'), false);
    await positions.routePositions('1810');
    assert.deepEqual(asked, ['getBusLocation:1810', 'getBusLocation:1810']);
    assert.deepEqual(usage.status().hour.busPositions.answers, { oasa: 2, cache: 2, old: 0, none: 0 });
});

test('OASA failing: the last answer for up to 2 minutes, marked old; then none', async () => {
    let up = true;
    const { positions, usage, advance } = setup(() => { if (!up) throw new Error('down'); return THE_057; });
    await positions.routePositions('1810');
    up = false;
    advance(BUS_POSITIONS_TTL_MS);
    const old = await positions.routePositions('1810');
    assert.equal(old.stale, true);
    assert.equal(old.buses.length, 2);
    advance(2 * 60_000);
    assert.deepEqual(await positions.routePositions('1810'), { buses: [], updated: null, stale: false, unavailable: true });
    assert.deepEqual(usage.status().hour.busPositions.answers, { oasa: 1, cache: 0, old: 1, none: 1 });
});

test('OASA\'s client counts them as their own kind of request, as refreshes are queued', async () => {
    const usage = createUsage();
    const client = createOasaClient({ fetch: async () => ({ ok: true, text: async () => '[]' }), sleep: async () => {}, usage, log: () => {} });
    await client.request('getBusLocation', '1810');
    assert.equal(usage.status().hour.requests['bus-positions'], 1);
    assert.equal(usage.status().hour.requests['arrivals-refresh'], 0);
});

// ── /api/bus-positions ──────────────────────────────────────────────────────

// The bus API with a fake OASA: stop 10361 has the 057 (route 1810), the
// 12 (5086), the 051 (3967), the Α13 (1873) and the 040 (3922) coming, named
// at the stop, and every route's buses where THE_057 has them
const ROUTES = [['1810', '057'], ['5086', '12'], ['3967', '051'], ['1873', 'Α13'], ['3922', '040']];
async function api(more = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'bus-positions-'));
    const stopsFile = join(dir, 'bus-stops.json');
    writeFileSync(stopsFile, JSON.stringify({ fields: ['code', 'lat', 'lng'], stops: [['10361', 37.98, 23.72]] }));
    const asked = [];
    const client = {
        request: async (act, p1) => {
            asked.push(`${act}:${p1}`);
            if (act === 'getStopArrivals') return ROUTES.map(([route], i) => ({ route_code: Number(route), veh_code: 100 + i, btime2: 2 + i }));
            if (act === 'webRoutesForStop') return ROUTES.map(([RouteCode, LineID]) => ({ RouteCode, LineID }));
            if (act === 'getBusLocation') return THE_057;
            throw new Error(`no ${act}`);
        },
        status: () => ({ at: Date.now(), routes: [] }),
    };
    const busApi = createBusApi({ client, stopsFile, routesFile: join(dir, 'routes.json'), ...more });
    const app = express();
    app.set('trust proxy', true);
    app.use('/api', busApi);
    const server = await listen(app);
    const get = (path, ip = '198.51.100.20') => fetch(`${server.url}${path}`, { headers: { 'X-Forwarded-For': ip } });
    return { get, asked, busApi, close: () => server.close() };
}

test('/api/bus-positions: each route asked for, its buses, kept from the browser\'s cache; only 1–4 numeric routes OASA has named at a stop, without asking OASA', async () => {
    const { get, asked, close } = await api();
    try {
        assert.equal((await get('/api/bus-positions?routes=1810')).status, 400, 'no stop has named it yet');
        assert.deepEqual(asked, []);
        await get('/api/arrivals?stops=10361');
        const res = await get('/api/bus-positions?routes=1810,5086,1810');
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('cache-control'), 'no-store');
        const { routes } = await res.json();
        assert.deepEqual(Object.keys(routes), ['1810', '5086']);
        assert.deepEqual(routes['1810'].buses[1], { vehicle: '7044', lat: 37.996524, lng: 23.715942, heading: 346, at: Date.parse('2026-12-07T06:00:09Z') });
        assert.deepEqual(asked.filter(a => a.startsWith('getBusLocation')), ['getBusLocation:1810', 'getBusLocation:5086']);
        for (const [query, said] of [
            ['', /Pass 1–4 numeric route codes/], ['?routes=', /Pass 1–4 numeric route codes/], ['?routes=abc', /Pass 1–4 numeric route codes/],
            ['?routes=1,2,3,4,5', /Pass 1–4 numeric route codes/], ['?routes=1810,9999', /Unknown route code: 9999/],
        ]) {
            const refused = await get(`/api/bus-positions${query}`);
            assert.equal(refused.status, 400, query);
            assert.match((await refused.json()).error, said);
        }
        assert.equal(asked.filter(a => a.startsWith('getBusLocation')).length, 2, 'nothing more asked of OASA');
    } finally {
        close();
    }
});

test(`/api/bus-positions: a visitor may ask for ${BUS_ROUTES_PER_MINUTE} routes a minute not kept already; those kept cost nothing; counted as refused`, async () => {
    let t = 1_000_000;
    const { get, busApi, close } = await api({ now: () => t });
    try {
        await get('/api/arrivals?stops=10361');
        const ip = '198.51.100.21';
        // 4 routes, and the same 4 once they're no longer kept: 8 in the minute
        assert.equal(BUS_ROUTES_PER_MINUTE, 8);
        assert.equal((await get('/api/bus-positions?routes=1810,5086,3967,1873', ip)).status, 200);
        t += BUS_POSITIONS_TTL_MS;
        assert.equal((await get('/api/bus-positions?routes=1810,5086,3967,1873', ip)).status, 200);
        t += 1_000;
        const over = await get('/api/bus-positions?routes=3922', ip);
        assert.equal(over.status, 429);
        assert.ok(Number(over.headers.get('retry-after')) > 0);
        assert.equal(busApi.status().usage.hour.limited, 1);
        assert.equal((await get('/api/bus-positions?routes=3922', '198.51.100.22')).status, 200, 'other visitors are unaffected');
        assert.equal((await get('/api/bus-positions?routes=1810', ip)).status, 200, 'kept a moment ago: free');
    } finally {
        close();
    }
});
