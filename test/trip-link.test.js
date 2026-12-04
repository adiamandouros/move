import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { browserModule } from './support/browser-modules.js';

// A link to the Trip page that names where to go, where from, or both
// (decision 88): made and read by /js/core/trip-link.js, a station by its key
// (Home's stars, decision 81) or a point with its name (a line page's "Trip
// from here"); tools/trip/client/link.js turns it into a place as address
// search would have found it. The page's side: test/browser/trip.spec.js.

const { AREA, NAME_MAX, linkedEnd, tripLink } = await browserModule('public/js/core/trip-link.js');
const { linkedPlace, withoutLink } = await browserModule('tools/trip/client/link.js');
const rail = JSON.parse(readFileSync(new URL('browser/data/rail.json', import.meta.url), 'utf8'));
const trains = JSON.parse(readFileSync(new URL('browser/data/trains.json', import.meta.url), 'utf8'));

const query = link => link.slice(link.indexOf('?'));

test('a station by its key, as Home\'s stars link', () => {
    assert.equal(tripLink({ to: { key: 'syntagma' } }), '/trip?to=syntagma');
    assert.deepEqual(linkedEnd('?to=syntagma', 'to'), { key: 'syntagma' });
    assert.deepEqual(linkedEnd('?trace&to=kiato', 'to'), { key: 'kiato' });
    assert.equal(linkedEnd('?to=syntagma', 'from'), undefined);
    assert.equal(linkedEnd('', 'to'), undefined);
    assert.equal(linkedEnd('?to=', 'to'), undefined);
});

test('a point with its name, each end its own; read back as it was made', () => {
    const link = tripLink({ from: { lat: 37.942109, lng: 23.646741, name: 'ΠΕΙΡΑΙΑΣ' }, to: { key: 'syntagma' } });
    assert.equal(link, '/trip?from=37.94211,23.64674&from-name=%CE%A0%CE%95%CE%99%CE%A1%CE%91%CE%99%CE%91%CE%A3&to=syntagma');
    assert.deepEqual(linkedEnd(query(link), 'from'), { lat: 37.94211, lng: 23.64674, name: 'ΠΕΙΡΑΙΑΣ' });
    assert.deepEqual(linkedEnd(query(link), 'to'), { key: 'syntagma' });
    // A name with what an address would break on
    const odd = { lat: 37.97, lng: 23.73, name: 'Ερμού 10 & Κορνάρου, #2 = εδώ?' };
    assert.deepEqual(linkedEnd(query(tripLink({ to: odd })), 'to'), odd);
    assert.equal(tripLink({}), '/trip');
});

test('a point as other sites and apps may write it: a space after the comma, more decimals, no name, a long name', () => {
    assert.deepEqual(linkedEnd('?to=37.9755, 23.7348', 'to'), { lat: 37.9755, lng: 23.7348, name: '37.97550, 23.73480' });
    assert.deepEqual(linkedEnd('?to=37.975512345,23.73&to-name=%20%20Ermou%0A10%20', 'to'), { lat: 37.975512345, lng: 23.73, name: 'Ermou 10' });
    assert.equal(linkedEnd(`?to=37.97,23.73&to-name=${'α'.repeat(300)}`, 'to').name.length, NAME_MAX);
    // Another end's name isn't this one's
    assert.equal(linkedEnd('?to=37.97,23.73&from-name=Home', 'to').name, '37.97000, 23.73000');
});

test('a point outside Attica is no place to plan with; anything else not a point is a key', () => {
    // Thessaloniki, Heraklion, the far side of the world
    assert.equal(linkedEnd('?to=40.6401,22.9444', 'to'), null);
    assert.equal(linkedEnd('?from=35.3387,25.1442', 'from'), null);
    assert.equal(linkedEnd('?to=-37.97,23.73', 'to'), null);
    // Attica's own corners: Kythira, Salamina, the airport, Marathon
    for (const [lat, lng] of [[36.15, 22.99], [37.95, 23.48], [37.9364, 23.9445], [38.153, 23.963]]) {
        assert.ok(lat >= AREA.south && lat <= AREA.north && lng >= AREA.west && lng <= AREA.east);
        assert.equal(linkedEnd(`?to=${lat},${lng}`, 'to').lat, lat);
    }
    assert.deepEqual(linkedEnd('?to=37.97', 'to'), { key: '37.97' });
    assert.deepEqual(linkedEnd('?to=Ermou 10', 'to'), { key: 'Ermou 10' });
});

test('the address without the link, the rest kept', () => {
    assert.equal(withoutLink('https://wayhop.gr/el/trip?to=syntagma'), '/el/trip');
    assert.equal(withoutLink('https://wayhop.gr/trip?trace&to=syntagma#x'), '/trip?trace=#x');
    assert.equal(withoutLink(`https://wayhop.gr${tripLink({ from: { lat: 37.9, lng: 23.7, name: 'A' }, to: { lat: 38, lng: 23.8, name: 'B' } })}&timing`), '/trip?timing=');
});

test('a station as search finds a place: by the page\'s language, on its network', () => {
    const [lat, lng] = rail.stations.syntagma.coords;
    assert.deepEqual(linkedPlace(rail, null, { key: 'syntagma' }, 'en'),
        { name: 'Syntagma', town: '', type: 'place', placeKind: 'metro', lineNames: [], n: null, numbers: 0, lat, lng, kind: 'place' });
    assert.equal(linkedPlace(rail, null, { key: 'syntagma' }, 'el').name, 'Σύνταγμα');
    assert.equal(linkedPlace(rail, null, { key: 'syntagma-tram' }, 'en').placeKind, 'tram');
    assert.equal(linkedPlace(rail, trains, { key: 'piraeus-suburban' }, 'en').placeKind, 'suburban');
    // A suburban station needs trains.json; a key nobody knows is nothing
    assert.equal(linkedPlace(rail, null, { key: 'piraeus-suburban' }, 'en'), null);
    assert.equal(linkedPlace(rail, trains, { key: 'nowhere' }, 'en'), null);
});

test('a point as search finds a place with no kind: by the link\'s name, in either language', () => {
    const point = { lat: 37.94211, lng: 23.64674, name: 'ΠΕΙΡΑΙΑΣ' };
    const found = { name: 'ΠΕΙΡΑΙΑΣ', town: '', type: 'place', lineNames: [], n: null, numbers: 0, lat: 37.94211, lng: 23.64674, kind: 'place' };
    assert.deepEqual(linkedPlace(rail, null, point, 'en'), found);
    assert.deepEqual(linkedPlace(rail, null, point, 'el'), found);
});
