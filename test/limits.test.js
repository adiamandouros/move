import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import express from 'express';
import { createBusApi } from '../server/oasa/index.js';
import { clientKey, createClientLimiter, NEW_STOPS_PER_MINUTE, overLimit } from '../server/oasa/limits.js';
import { listen } from './support/listen.js';

// Fair use of the request budget to OASA: known stops only, and a per-visitor
// allowance of stops that aren't cached

let t = 1_000_000;
const now = () => t;

test('IPv4 addresses count on their own, IPv6 ones by /64', () => {
    assert.equal(clientKey('203.0.113.7'), '203.0.113.7');
    assert.equal(clientKey('::ffff:203.0.113.7'), '203.0.113.7');
    assert.equal(clientKey('2a02:587:1234:5600:1:2:3:4'), '2a02:587:1234:5600::/64');
    assert.equal(clientKey('2a02:0587:1234:5600::99'), '2a02:587:1234:5600::/64');
    assert.equal(clientKey('2a02:587::1'), '2a02:587:0:0::/64');
    assert.equal(clientKey('::1'), '0:0:0:0::/64');
});

test('each client gets its allowance per minute; free requests always pass', () => {
    const limiter = createClientLimiter({ perMinute: 10, now });
    assert.equal(limiter.take('a', 6), 0);
    assert.equal(limiter.take('a', 4), 0);
    t += 15_000;
    assert.equal(limiter.take('a', 1), 45_000, 'refused until the minute is over');
    assert.equal(limiter.take('a', 0), 0);
    assert.equal(limiter.take('b', 10), 0, 'another client is unaffected');
    t += 45_000;
    assert.equal(limiter.take('a', 10), 0, 'a new minute');
});

test('overLimit: within the share the answer is left alone; over it, a 429 with Retry-After in whole seconds, counted by /64', () => {
    const limiter = createClientLimiter({ perMinute: 2, now, every: () => {} });
    /** @param {string} ip */
    const answer = ip => {
        /** @type {{ status?: number, headers: Record<string, string> }} */
        const sent = { headers: {} };
        const res = {
            /** @param {number} s */ status(s) { sent.status = s; return res; },
            /** @param {string} k @param {string} v */ set(k, v) { sent.headers[k] = v; return res; },
        };
        // @ts-ignore: only what overLimit touches
        return { over: overLimit(limiter, { ip }, res, 1), sent };
    };
    assert.deepEqual(answer('2a02:587:1:2::5'), { over: false, sent: { headers: {} } });
    assert.deepEqual(answer('2a02:587:1:2::6'), { over: false, sent: { headers: {} } });
    t += 500;
    assert.deepEqual(answer('2a02:587:1:2::7'), { over: true, sent: { status: 429, headers: { 'Retry-After': '60' } } }, '59.5 s rounds up');
    assert.equal(answer('203.0.113.7').over, false, 'another client is unaffected');
});

test('an address is forgotten once its minute is over, as the privacy page says, not once there are many', () => {
    /** @type {(() => void)[]} */
    const timers = [];
    const limiter = createClientLimiter({ perMinute: 10, now, every: (fn, ms) => { assert.equal(ms, 6_000, 'looked for every tenth of the span'); timers.push(fn); } });
    limiter.take('203.0.113.7', 1);
    t += 30_000;
    limiter.take('203.0.113.8', 1);
    t += 29_999;
    timers.forEach(fn => fn());
    assert.equal(limiter.clients(), 2, 'both within their minute');
    t += 1;
    timers.forEach(fn => fn());
    assert.equal(limiter.clients(), 1, 'the first gone, its minute over, with no request since');
    t += 30_000;
    assert.equal(limiter.clients(), 0);
});

test('another span than a minute: riders\' times, 6 reports an hour, the address kept for the hour', () => {
    const limiter = createClientLimiter({ perMinute: 6, windowMs: 3_600_000, now, every: () => {} });
    for (let i = 0; i < 6; i++) assert.equal(limiter.take('a', 1), 0);
    t += 60_000;
    assert.equal(limiter.take('a', 1), 3_540_000, 'the 7th waits for the hour to be over');
    assert.equal(limiter.clients(), 1);
    t += 3_540_000;
    assert.equal(limiter.clients(), 0, 'forgotten after the hour');
    assert.equal(limiter.take('a', 1), 0);
});

// ── /api/arrivals ───────────────────────────────────────────────────────────

const KNOWN = Array.from({ length: 40 }, (_, i) => String(10_000 + i));
let server;
let base;
let calls = 0;
let api;
before(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'limits-'));
    const stopsFile = join(dir, 'bus-stops.json');
    writeFileSync(stopsFile, JSON.stringify({ fields: ['code', 'lat', 'lng'], stops: KNOWN.map(c => [c, 37.9, 23.7]) }));
    const client = { request: async () => { calls++; return []; }, status: () => ({ at: now(), routes: [] }) };
    api = createBusApi({ client, stopsFile, now });
    const app = express();
    app.set('trust proxy', true);
    app.use('/api', api);
    server = await listen(app);
    base = server.url;
});
after(() => server.close());

const ask = (stops, ip = '198.51.100.1') => fetch(`${base}/api/arrivals?stops=${stops.join(',')}`, { headers: { 'X-Forwarded-For': ip } });

test('only stops from bus-stops.json are accepted, without asking OASA', async () => {
    const before = calls;
    const res = await ask([KNOWN[0], '99999999']);
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /99999999/);
    assert.equal(calls, before);
});

test(`a visitor may ask for ${NEW_STOPS_PER_MINUTE} new stops a minute; cached ones are free`, async () => {
    const ip = '198.51.100.2';
    for (let i = 0; i < NEW_STOPS_PER_MINUTE; i += 10) assert.equal((await ask(KNOWN.slice(i, i + 10), ip)).status, 200);
    const over = await ask(KNOWN.slice(NEW_STOPS_PER_MINUTE, NEW_STOPS_PER_MINUTE + 1), ip);
    assert.equal(over.status, 429);
    assert.equal(over.headers.get('retry-after'), '60');
    assert.equal((await ask(KNOWN.slice(0, 6), ip)).status, 200, 'stops cached a moment ago cost nothing');
    assert.equal((await ask(KNOWN.slice(NEW_STOPS_PER_MINUTE, NEW_STOPS_PER_MINUTE + 1), '198.51.100.3')).status, 200, 'other visitors are unaffected');
    // Counted in the usage of OASA, for the diagnostics
    assert.equal(api.status().usage.hour.limited, 1);
});

test('the Trip page\'s live times are counted apart: a search when it starts, a re-plan from where the rider moved to, a stop for the ride the rider is on, one for another way shown, one checked as another way is taken, each stop by where its answer came from', async () => {
    const plans = () => structuredClone(api.status().usage.hour.plans);
    const before = plans();
    const get = (query, ip = '198.51.100.10') => fetch(`${base}/api/arrivals?${query}`, { headers: { 'X-Forwarded-For': ip } });
    assert.equal((await get(`stops=${KNOWN[38]}&for=plan-start`)).status, 200);
    assert.equal((await get(`stops=${KNOWN[39]}&for=plan`)).status, 200);
    assert.equal((await get(`stops=${KNOWN[38]}&for=plan`)).status, 200);
    assert.equal((await get(`stops=${KNOWN[35]}&for=plan-moved`)).status, 200);
    assert.equal((await get(`stops=${KNOWN[34]}&for=plan-ride`)).status, 200);
    assert.equal((await get(`stops=${KNOWN[33]}&for=plan-other`)).status, 200);
    assert.equal((await get(`stops=${KNOWN[32]}&for=plan-take`)).status, 200);
    // The bus page's own requests, and anything else said, aren't the Trip
    // page's: the bus trip finder's too, from a page from before decision 39
    assert.equal((await get(`stops=${KNOWN[36]}`)).status, 200);
    assert.equal((await get(`stops=${KNOWN[37]}&for=trip-start`)).status, 200);
    assert.equal((await get(`stops=${KNOWN[37]}&for=other`)).status, 200);
    // Names every object has, and tags that only start like the Trip page's
    // (review OPS-03): no count, and no key, comes of them
    for (const tag of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'planner', 'plans', 'plan-x']) {
        assert.equal((await get(`stops=${KNOWN[37]}&for=${tag}`)).status, 200, tag);
    }
    const after = plans();
    assert.deepEqual(Object.keys(after), Object.keys(before));
    assert.deepEqual(Object.keys(after.answers), Object.keys(before.answers));
    assert.equal(after.searches - before.searches, 1);
    assert.equal(after.moved - before.moved, 1);
    assert.equal(after.ride - before.ride, 1);
    assert.equal(after.other - before.other, 1);
    assert.equal(after.take - before.take, 1);
    assert.equal(after.answers.oasa - before.answers.oasa, 6);
    assert.equal(after.answers.cache - before.answers.cache, 1);
    assert.equal(api.status().usage.hour.trips, undefined, 'nothing counted for the trip finder');
});


// Beside OASA's buses, a stop's not on their way yet by the timetable
// (decision 87, server/oasa/scheduled.js): asked with OASA's buses there,
// sent only where there are some
test('the answer carries the stop\'s buses not on their way yet, worked out with OASA\'s there', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'scheduled-'));
    const stopsFile = join(dir, 'bus-stops.json');
    writeFileSync(stopsFile, JSON.stringify({ fields: ['code', 'lat', 'lng'], stops: [['10183', 37.9, 23.6], ['10341', 37.97, 23.73]] }));
    const client = {
        request: async (act, stop) => act === 'getStopArrivals' && stop === '10183' ? [{ route_code: 3922, veh_code: 1, btime2: '4' }] : [],
        status: () => ({ at: now(), routes: [] }),
    };
    /** @type {[string, unknown[]][]} */
    const asked = [];
    const scheduled = { at: (code, live) => {
        asked.push([code, live.map(a => a.route)]);
        return code === '10341' ? [{ line: '040', to: { el: 'ΠΕΙΡΑΙΑΣ', en: 'PEIRAIAS' }, route: '3923', minutes: 5 }] : [];
    } };
    const app = express().use('/api', createBusApi({ client, stopsFile, now, scheduled }));
    const local = await listen(app);
    try {
        const { stops } = await (await fetch(`${local.url}/api/arrivals?stops=10183,10341`)).json();
        assert.deepEqual(asked, [['10183', ['3922']], ['10341', []]]);
        assert.equal(stops['10183'].scheduled, undefined, 'none there: not sent');
        assert.equal(stops['10183'].arrivals.length, 1);
        assert.deepEqual(stops['10341'].scheduled, [{ line: '040', to: { el: 'ΠΕΙΡΑΙΑΣ', en: 'PEIRAIAS' }, route: '3923', minutes: 5 }]);
    } finally {
        local.close();
    }
});
