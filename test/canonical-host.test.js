import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'http';
import express from 'express';
import { canonicalHost, noTrailingSlash, RETIRED_WORKER } from '../server/canonical-host.js';
import { listen } from './support/listen.js';

// Other addresses redirect to SITE_URL; installed copies at the old address retire

// The app behind canonicalHost(siteUrl) and noTrailingSlash, as server/app.js
// has them → get(path, host, { method })
async function serve(siteUrl) {
    const app = express();
    app.use(canonicalHost(siteUrl));
    app.use(noTrailingSlash);
    app.use((req, res) => res.send(`page ${req.method} ${req.originalUrl}`));
    const server = await listen(app);
    after(() => server.close());
    return (path, host, options) => get(server.url, path, host, options);
}
// fetch can't set Host, so a plain http request stands in for each address
const get = (base, path, host, { method = 'GET' } = {}) => new Promise((resolve, reject) => {
    request(base + path, { method, headers: { Host: host } }, res => {
        let body = '';
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: { get: name => res.headers[name] }, text: async () => body }));
    }).on('error', reject).end();
});

const site = await serve('https://wayhop.gr');

test('without SITE_URL nothing redirects', async () => {
    const get = await serve('');
    const res = await get('/subway', 'move.sonovabitc.win');
    assert.equal(res.status, 200);
});

test('the old address redirects permanently, keeping the path and query', async () => {
    const res = await site('/el/subway?to=syntagma', 'move.sonovabitc.win');
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('location'), 'https://wayhop.gr/el/subway?to=syntagma');
    assert.equal((await site('/', 'www.wayhop.gr')).headers.get('location'), 'https://wayhop.gr/');
});

test('form posts keep their method', async () => {
    const res = await site('/admin/login', 'move.sonovabitc.win', { method: 'POST' });
    assert.equal(res.status, 308);
});

test('the new address, localhost, /api and /data are served as usual', async () => {
    assert.equal((await site('/subway', 'wayhop.gr')).status, 200);
    assert.equal((await site('/subway', 'localhost')).status, 200);
    assert.equal((await site('/api/arrivals?stops=1', 'move.sonovabitc.win')).status, 200);
    assert.equal((await site('/data/rail.json', 'move.sonovabitc.win')).status, 200);
});

test('the old address gets a service worker that clears its cache and leaves', async () => {
    const res = await site('/sw.js', 'move.sonovabitc.win');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /javascript/);
    assert.equal(await res.text(), RETIRED_WORKER);
    assert.match(RETIRED_WORKER, /caches\.delete[\s\S]*unregister\(\)[\s\S]*navigate/);
    assert.equal(await (await site('/sw.js', 'wayhop.gr')).text(), 'page GET /sw.js');
});

test('a page\'s address with a slash at its end redirects permanently to the one without, keeping the query', async () => {
    for (const [path, to] of [['/subway/', '/subway'], ['/el/', '/el'], ['/subway/stations/syntagma/', '/subway/stations/syntagma'], ['/subway/?to=syntagma', '/subway?to=syntagma'], ['/buses//', '/buses']]) {
        const res = await site(path, 'wayhop.gr');
        assert.equal(res.status, 301, path);
        assert.equal(res.headers.get('location'), to, path);
    }
    assert.equal((await site('/subway/', 'wayhop.gr', { method: 'HEAD' })).status, 301);
});

test('the home page, /api, /data and form posts keep their slash', async () => {
    assert.equal((await site('/', 'wayhop.gr')).status, 200);
    assert.equal((await site('/api/stops/', 'wayhop.gr')).status, 200);
    assert.equal((await site('/data/', 'wayhop.gr')).status, 200);
    assert.equal((await site('/admin/login/', 'wayhop.gr', { method: 'POST' })).status, 200);
});

test('a slash at the end never redirects to another site', async () => {
    for (const path of ['//evil.example/', '///evil.example/', '//evil.example/x/']) {
        const location = (await site(path, 'wayhop.gr')).headers.get('location');
        assert.match(location, /^\/[^/]/, path);
    }
});
