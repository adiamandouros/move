import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { buildIndex } from '../scripts/places/build.js';
import { load, search } from '../server/places/search.js';
import { createShared, followShortLink, placeFromWords, placeShared, readMapsAddress, readShare } from '../server/places/shared.js';
import { raw, rail } from './fixtures/places.js';
import { listen } from './support/listen.js';

// A place shared to Wayhop from another app (decision 89): what a share
// says, Google's short link followed, the place found by address search
// when it's sure of it, and the Trip page opened with it. The Trip page's
// side: the hash in trip-link.test.js, the page in test/browser/trip.spec.js;
// Google's real links each night in test/live/.

const db = load(buildIndex(raw, rail, '2026-11-01').index);
const find = q => search(db, q);
const servers = [];
after(() => Promise.all(servers.map(server => server.close())));

// Where Google Maps' short links led on 5 December 2026 (version 26.49 for
// Android), its tracking left out: a place by its name, a station, a pin
// dropped where there was nothing else
const GOOGLE = {
    museum: 'https://www.google.com/maps/place/%CE%9C%CE%BF%CF%85%CF%83%CE%B5%CE%AF%CE%BF+%CE%91%CE%BA%CF%81%CF%8C%CF%80%CE%BF%CE%BB%CE%B7%CF%82,+%CE%94%CE%B9%CE%BF%CE%BD%CF%85%CF%83%CE%AF%CE%BF%CF%85+%CE%91%CF%81%CE%B5%CE%BF%CF%80%CE%B1%CE%B3%CE%AF%CF%84%CE%BF%CF%85+15,+%CE%91%CE%B8%CE%AE%CE%BD%CE%B1+117+42/data=!4m2!3m1!1s0x14a1bd173f46e4e1:0xb00fb46a2c010a3c!18m1!1e1?utm_source=mstt_1&entry=gps',
    station: 'https://www.google.com/maps/place/%CE%A3%CF%8D%CE%BD%CF%84%CE%B1%CE%B3%CE%BC%CE%B1/data=!4m2!3m1!1s0x14a1bd3ef06bb033:0xb5c7c124f470a07c!18m1!1e1?utm_source=mstt_1&entry=gps',
    pin: 'https://www.google.com/maps/place/37.865476,23.902444/data=!4m6!3m5!1s0!7e2!8m2!3d37.8654757!4d23.902443599999998!18m1!1e1?utm_source=mstt_1&entry=gps',
};

test('a Google Maps address: a pin\'s point, else the place\'s words, as Google\'s app shares them', () => {
    assert.deepEqual(readMapsAddress(GOOGLE.museum), { text: 'Μουσείο Ακρόπολης, Διονυσίου Αρεοπαγίτου 15, Αθήνα 117 42' });
    assert.deepEqual(readMapsAddress(GOOGLE.station), { text: 'Σύνταγμα' });
    assert.deepEqual(readMapsAddress(GOOGLE.pin), { lat: 37.8654757, lng: 23.902443599999998, name: '' });
});

test('a Google Maps address as others write it: the pin, not the map\'s middle; a point searched for; a query', () => {
    // Its pin is the place; the @… is where the map was
    assert.deepEqual(readMapsAddress('https://www.google.com/maps/place/Steak+no+Don/@34.59539,133.7567242,17z/data=!4m6!3m5!1s0x3551565394d96b57:0x1c9bdbc5990908bf!8m2!3d34.5945482!4d133.7583428!16s'),
        { lat: 34.5945482, lng: 133.7583428, name: 'Steak no Don' });
    assert.deepEqual(readMapsAddress('https://www.google.com/maps/search/39.920439,+116.331538?entry=tts'), { lat: 39.920439, lng: 116.331538, name: '' });
    assert.deepEqual(readMapsAddress('https://maps.google.com/?q=37.9751,23.7357'), { lat: 37.9751, lng: 23.7357, name: '' });
    assert.deepEqual(readMapsAddress('https://www.google.com/maps/search/?api=1&query=Ermou+10+Athens'), { text: 'Ermou 10 Athens' });
    assert.deepEqual(readMapsAddress('https://www.google.gr/maps/dir/?api=1&destination=37.97,23.73'), { lat: 37.97, lng: 23.73, name: '' });
    // Not Google's, not https, or nothing of a place
    for (const href of ['https://www.openstreetmap.org/?mlat=37.97&mlon=23.73', 'https://google.com.evil.example/maps/place/X', 'http://maps.google.com/?q=37.97,23.73', 'https://www.google.com/maps', 'not an address']) {
        assert.equal(readMapsAddress(href), null, href);
    }
});

test('a share: Google\'s short link to follow, by its code alone; a Google Maps address; geo:; coordinates; else its words', () => {
    assert.deepEqual(readShare({ text: 'https://maps.app.goo.gl/7pMaWTDbJujwS3Kk7?g_st=am' }), { follow: 'https://maps.app.goo.gl/7pMaWTDbJujwS3Kk7' });
    assert.deepEqual(readShare({ title: 'Μουσείο Ακρόπολης', text: 'Μουσείο Ακρόπολης\nhttps://maps.app.goo.gl/7pMaWTDbJujwS3Kk7' }), { follow: 'https://maps.app.goo.gl/7pMaWTDbJujwS3Kk7' });
    assert.deepEqual(readShare({ url: 'https://maps.google.com/?q=37.9751,23.7357' }), { lat: 37.9751, lng: 23.7357, name: '' });
    assert.deepEqual(readShare({ text: 'geo:37.9751,23.7357?z=17' }), { lat: 37.9751, lng: 23.7357, name: '' });
    assert.deepEqual(readShare({ text: 'geo:0,0?q=37.9751,23.7357(Syntagma)' }), { lat: 37.9751, lng: 23.7357, name: 'Syntagma' });
    assert.deepEqual(readShare({ text: 'geo:0,0?q=Ermou+10,+Athens' }), { text: 'Ermou 10, Athens' });
    assert.deepEqual(readShare({ text: 'Meet me at 37.97510, 23.73574 at six' }), { lat: 37.9751, lng: 23.73574, name: '' });
    // A house number and a postcode are no coordinates; another site's link isn't the words
    assert.deepEqual(readShare({ text: 'Μενελάου 45, Καλλιθέα 176 76' }), { text: 'Μενελάου 45, Καλλιθέα 176 76' });
    assert.deepEqual(readShare({ title: 'Home', text: 'Μενελάου 45\nhttps://example.com/x' }), { text: 'Μενελάου 45' });
    assert.deepEqual(readShare({ title: 'Μενελάου 45', text: '' }), { text: 'Μενελάου 45' });
    // A link that only looks like Google's isn't followed
    assert.deepEqual(readShare({ text: 'https://maps.app.goo.gl.example/abcd' }), null);
    for (const share of [{}, { text: '   ' }, { text: 'https://example.com/x' }, { text: ['a', 'b'] }]) assert.equal(readShare(share), null);
});

test('Google\'s short link: its redirect read, not followed; nowhere, or Google out of reach, is null, logged without the link', async () => {
    const asked = [];
    const logged = [];
    const google = answer => async (url, options) => {
        asked.push([url, options.redirect]);
        if (answer instanceof Error) throw answer;
        return answer;
    };
    const log = message => logged.push(message);
    const link = 'https://maps.app.goo.gl/7pMaWTDbJujwS3Kk7';
    assert.equal(await followShortLink(link, { fetch: google(new Response(null, { status: 302, headers: { location: GOOGLE.museum } })), log }), GOOGLE.museum);
    assert.deepEqual(asked, [[link, 'manual']]);
    assert.equal(await followShortLink(link, { fetch: google(new Response('Not found', { status: 404 })), log }), null);
    assert.equal(await followShortLink(link, { fetch: google(new Error('timed out')), log }), null);
    assert.deepEqual(logged, ['[shared] A Google Maps short link didn\'t lead anywhere: status 404', '[shared] A Google Maps short link couldn\'t be followed: timed out']);
});

test('a place\'s words: the house number found exactly, by the name before it, or by the address', () => {
    assert.deepEqual(placeFromWords('Καφέ Λίθος, Μενελάου 45, Καλλιθέα 176 76', find), { place: { lat: 37.955, lng: 23.707, name: 'Καφέ Λίθος' } });
    // No postcode, no country in its name
    assert.deepEqual(placeFromWords('Μενελάου 45, Καλλιθέα 176 76, Ελλάδα', find), { place: { lat: 37.955, lng: 23.707, name: 'Μενελάου 45, Καλλιθέα' } });
    // One end of a range of numbers is as good
    assert.deepEqual(placeFromWords('Ομήρου 6, Νέα Σμύρνη', find).place?.name, 'Ομήρου 6, Νέα Σμύρνη');
});

test('a place\'s words: the only place by that name; a station, as one', () => {
    assert.deepEqual(placeFromWords('Άλσος', find), { place: { lat: 37.9545, lng: 23.7305, name: 'Άλσος' } });
    assert.deepEqual(placeFromWords('Συγγρού-Φιξ', find), { place: { lat: 37.9525, lng: 23.735, name: 'Συγγρού-Φιξ', kind: 'metro' } });
    assert.deepEqual(placeFromWords('Κασομούλη', find), { place: { lat: 37.9535, lng: 23.736, name: 'Κασομούλη', kind: 'tram' } });
});

test('a place\'s words search isn\'t sure of go to To\'s field: the address, without the name before it', () => {
    for (const [words, text] of [
        // Beyond the last number, between two, the street alone, mended, in a town not found
        ['Μενελάου 200, Καλλιθέα', 'Μενελάου 200, Καλλιθέα'],
        ['Θησέως 14, Καλλιθέα', 'Θησέως 14, Καλλιθέα'],
        ['Καφέ Λίθος, Μενελάου', 'Καφέ Λίθος, Μενελάου'],
        ['Καφέ Λίθος, Μενελου 45, Καλλιθέα 176 76', 'Μενελου 45, Καλλιθέα'],
        ['Μενελάου 45, Θεσσαλονίκη 546 24', 'Μενελάου 45, Θεσσαλονίκη'],
        // Not the name of a place, or not only that
        ['Άλσος Παπαστράτου', 'Άλσος Παπαστράτου'],
    ]) assert.deepEqual(placeFromWords(words, find), { text }, words);
    // Cut to what address search takes
    assert.equal(placeFromWords('α'.repeat(300), find).text.length, 120);
    // Without the index, nothing is sure
    assert.deepEqual(placeFromWords('Μενελάου 45, Καλλιθέα', () => null), { text: 'Μενελάου 45, Καλλιθέα' });
    assert.deepEqual(placeFromWords(' , 176 76', find), { unread: true });
});

test('a share, all the way: Google\'s link followed and its place found; a pin as it is; nothing found, unread', async () => {
    const google = location => async () => new Response(null, { status: 302, headers: { location } });
    const share = { text: 'https://maps.app.goo.gl/abcd1234' };
    const kallithea = 'https://www.google.com/maps/place/%CE%9A%CE%B1%CF%86%CE%AD+%CE%9B%CE%AF%CE%B8%CE%BF%CF%82,+%CE%9C%CE%B5%CE%BD%CE%B5%CE%BB%CE%AC%CE%BF%CF%85+45,+%CE%9A%CE%B1%CE%BB%CE%BB%CE%B9%CE%B8%CE%AD%CE%B1+176+76/data=!4m2!3m1!1s0x0:0x1';
    assert.deepEqual(await placeShared(share, { fetch: google(kallithea), find }), { place: { lat: 37.955, lng: 23.707, name: 'Καφέ Λίθος' } });
    assert.deepEqual(await placeShared(share, { fetch: google(GOOGLE.pin), find }), { place: { lat: 37.8654757, lng: 23.902443599999998, name: '' } });
    const logged = [];
    assert.deepEqual(await placeShared(share, { fetch: google('https://www.google.com/sorry/index'), find, log: message => logged.push(message) }), { unread: true });
    assert.deepEqual(logged, ['[shared] A Google Maps short link led to an address this doesn\'t read']);
    assert.deepEqual(await placeShared(share, { fetch: async () => { throw new Error('down'); }, find }), { unread: true });
    assert.deepEqual(await placeShared({ text: 'https://example.com/x' }, { fetch: google(''), find }), { unread: true });
    assert.deepEqual(await placeShared({ text: 'Συγγρού-Φιξ' }, { fetch: google(''), find }), { place: { lat: 37.9525, lng: 23.735, name: 'Συγγρού-Φιξ', kind: 'metro' } });
});

// The route as the installed app's share menu sends to it
async function serve(options = {}) {
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use(createShared({ fetch: async () => { throw new Error('no Google here'); }, find, ...options }));
    const server = await listen(app);
    servers.push(server);
    return (path, body, method = 'POST') => fetch(`${server.url}${path}`, {
        method, redirect: 'manual', ...method === 'POST' && { body: new URLSearchParams(body) },
    });
}

test('the share menu\'s POST: the Trip page in the app\'s language, the place after #, kept by nobody', async () => {
    const send = await serve();
    const res = await send('/trip/shared', { title: '', text: 'Καφέ Λίθος, Μενελάου 45, Καλλιθέα 176 76' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), `/trip#to=37.95500,23.70700&to-name=${encodeURIComponent('Καφέ Λίθος')}`);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const greek = await send('/el/trip/shared', { text: 'Συγγρού-Φιξ' });
    assert.equal(greek.headers.get('location'), `/el/trip#to=37.95250,23.73500&to-name=${encodeURIComponent('Συγγρού-Φιξ')}&to-kind=metro`);
    assert.equal((await send('/trip/shared', { text: 'Μενελάου' })).headers.get('location'), `/trip#to-text=${encodeURIComponent('Μενελάου')}`);
    // Google out of reach
    assert.equal((await send('/trip/shared', { text: 'https://maps.app.goo.gl/abcd1234' })).headers.get('location'), '/trip#shared=unread');
    assert.equal((await send('/trip/shared', {})).headers.get('location'), '/trip#shared=unread');
    // Only posted to
    assert.equal((await send('/trip/shared', null, 'GET')).status, 404);
});

test('at most 10 shares a minute from one phone', async () => {
    const send = await serve();
    for (let i = 0; i < 10; i++) assert.equal((await send('/trip/shared', { text: 'Άλσος' })).status, 303);
    const res = await send('/trip/shared', { text: 'Άλσος' });
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get('retry-after')) > 0);
});
