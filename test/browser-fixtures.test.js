import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';
import { cancelledFetch, cancelledFetchMessage, whileLeaving } from './browser/fixtures.js';

// What the browser tests' fixtures (test/browser/fixtures.js) don't take for a
// script error. A real browser can't be made to show it on cue: it's a race
// with the next page, seen on CI's iPhone.

const PAGE = 'http://localhost:3457/buses?stop=99999999';
// A page error as Playwright hands on WebKit's message, split at its first colon
const pageError = text => {
    const at = text.indexOf(':');
    return { name: text.slice(0, at), message: text.slice(at + 2) };
};

test('a fetch to the site cut off by leaving the page is WebKit\'s, not the page\'s', () => {
    // As it made "an unknown stop or line says so" flaky
    assert.equal(cancelledFetch(pageError('Fetch API cannot load http://localhost:3457/data/buses.json due to access control checks.'), PAGE), true);
});

test('anything else is still a script error', () => {
    // Another site's: a real cross-origin failure
    assert.equal(cancelledFetch(pageError('Fetch API cannot load https://example.com/data.json due to access control checks.'), PAGE), false);
    assert.equal(cancelledFetch(pageError('TypeError: undefined is not an object'), PAGE), false);
    assert.equal(cancelledFetch(pageError('Fetch API cannot load http://localhost:3457/data/buses.json due to something else.'), PAGE), false);
});

// As it made "Trip from here" fail on CI's iPhone (5 December 2026): the same
// cut-off fetch, in the console
test('in the console too: a fetch to the site cut off by leaving the page is WebKit\'s, nothing else is', () => {
    assert.equal(cancelledFetchMessage('Fetch API cannot load http://localhost:3457/data/trains.json due to access control checks.', PAGE), true);
    assert.equal(cancelledFetchMessage('Fetch API cannot load https://example.com/data.json due to access control checks.', PAGE), false);
    assert.equal(cancelledFetchMessage('Fetch API cannot load http://localhost:3457/data/trains.json due to something else.', PAGE), false);
    assert.equal(cancelledFetchMessage('Failed to load resource: the server responded with a status of 500', PAGE), false);
});

// As it made "Trip from here" fail on CI's iPhone again (16 December 2026, on
// #415): leaving the Trip page cut off its planner worker's modules
test('a script of the site cut off by leaving the page is WebKit\'s too, another site\'s isn\'t', () => {
    const TRIP = 'http://localhost:3457/trip';
    assert.equal(cancelledFetchMessage('Cannot load http://localhost:3457/tools/subway/raptor.js due to access control checks.', TRIP), true);
    assert.equal(cancelledFetch(pageError('Cannot load http://localhost:3457/tools/subway/network.js due to access control checks.'), TRIP), true);
    assert.equal(cancelledFetchMessage('Cannot load https://example.com/x.js due to access control checks.', TRIP), false);
    assert.equal(cancelledFetchMessage('Cannot load http://localhost:3457/tools/subway/raptor.js due to something else.', TRIP), false);
});

// As it made the Trip page's shares and "Trip from here" fail on CI's iPhone
// (17 and 18 December 2026, on main and #420): leaving the Trip page cut off a
// module it was loading, and WebKit said so in the same millisecond as the next
// page was asked for, before or after it
const fakePage = () => {
    const main = {};
    const page = Object.assign(new EventEmitter(), { mainFrame: () => main });
    const request = (frame = main, navigation = true) => ({ frame: () => frame, isNavigationRequest: () => navigation });
    return { page, main, request };
};

test('a module cut off as the page is left is forgiven while the next page is on its way, and not before or after', () => {
    const { page, main, request } = fakePage();
    const leaving = whileLeaving(page);
    assert.equal(leaving.now(), false, 'on the page');
    page.emit('request', request(main, false));
    page.emit('request', request({}));
    assert.equal(leaving.now(), false, 'a script, or a frame inside the page, going somewhere');
    page.emit('request', request());
    assert.equal(leaving.now(), true, 'the next page asked for');
    page.emit('request', request());
    assert.equal(leaving.now(), true, 'and redirected');
    page.emit('framenavigated', {});
    assert.equal(leaving.now(), true);
    page.emit('framenavigated', main);
    assert.equal(leaving.now(), false, 'the next page is in its place: its own modules must load');
    page.emit('request', request());
    page.emit('requestfailed', request());
    assert.equal(leaving.now(), false, 'the next page never came: still on this one');
});

test('a module cut off just before the next page is asked for is forgiven too; one failing long before isn\'t', () => {
    const { page, request } = fakePage();
    let now = 1000;
    const leaving = whileLeaving(page, () => now);
    page.emit('request', request());
    assert.equal(leaving.askedAfter(1000), true, 'the same moment');
    assert.equal(leaving.askedAfter(990), true, 'just before');
    assert.equal(leaving.askedAfter(500), false, 'failed on the page, long before it was left');
    assert.equal(leaving.askedAfter(1001), false, 'after the page was asked for: now() says');
    now = 3000;
    assert.equal(leaving.askedAfter(2990), false, 'nothing asked for after it');
});
