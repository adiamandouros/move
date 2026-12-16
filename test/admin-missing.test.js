import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserModule } from './support/browser-modules.js';

const { missing, missingAtStation, unplaced, unplacedNote } = await browserModule('admin/client/missing.js');

test('the station editor marks what a platform still needs: its exits, its elevators, their names', () => {
    assert.deepEqual(missing({ exits: [] }), ['exits', 'elevators']);
    assert.deepEqual(missing({ exits: ['back'], elevators: [{ at: 'front', name: 'Προς Πειραιά' }] }), []);
    assert.deepEqual(missing({ exits: ['back'], elevators: 'none' }), []);
    assert.deepEqual(missing({ exits: ['back'], elevators: [{ at: 'front', name: 'Προς Πειραιά' }, { at: 'back' }] }), ['elevator names']);
    // As the editor sent them before they had names: nothing pressed, or plain positions
    assert.deepEqual(missing({ exits: ['back'], elevators: [] }), ['elevators']);
    assert.deepEqual(missing({ exits: ['back'], elevators: ['front'] }), ['elevator names']);
});

test('a platform reached by a ramp or on the level isn\'t asked for elevators (a surface station\'s)', () => {
    assert.deepEqual(missing({ exits: ['back'], stepFree: 'ramp' }), []);
    assert.deepEqual(missing({ exits: ['back'], stepFree: 'level' }), []);
    for (const stepFree of ['lift', 'yes', 'no']) assert.deepEqual(missing({ exits: ['back'], stepFree }), ['elevators'], stepFree);
});

test('a station needs its exits on the street, each with its name, place and how it\'s reached, and its elevators there named and placed', () => {
    const exit = { name: { el: 'Βουλή' }, coords: [37.97552, 23.73481], way: ['stairs'] };
    assert.deepEqual(missingAtStation(undefined, [], []), ['street exits']);
    assert.deepEqual(missingAtStation({ exits: [exit] }, [], []), []);
    assert.deepEqual(missingAtStation({ exits: [exit, { name: { en: 'Parliament' }, coords: [37.97, 23.73], way: ['stairs'] }] }, [], []), ['exit details']);
    assert.deepEqual(missingAtStation({ exits: [{ ...exit, way: [] }] }, [], []), ['exit details']);
    assert.deepEqual(missingAtStation({ exits: [exit], lifts: [{ coords: [37.97, 23.73] }, { name: 'Εξωτερικός' }] }, [], []), ['elevator names', 'elevator locations']);
});

test('OpenStreetMap\'s exits not checked on site yet need data; with them, a station isn\'t without exits', () => {
    const offered = [{ ids: ['n1'], coords: [37.97, 23.73] }];
    assert.deepEqual(missingAtStation(undefined, [], [], offered), ['unconfirmed exits']);
    assert.deepEqual(missingAtStation({ exits: [{ name: { el: 'Βουλή' }, coords: [37.97552, 23.73481], way: ['stairs'] }] }, [], [], offered), ['unconfirmed exits']);
});

test('STASY\'s lifts at a station not recorded yet, on a platform or the street; a name it gives two needs two', () => {
    const stasy = ['Εξωτερικός Ακτή Καλλιμασιώτη', 'Προς Αεροδρόμιο', 'Εξωτερικός Ακτή Καλλιμασιώτη', 'Προς Δημοτικό Θέατρο'];
    const platforms = [
        { exits: [], elevators: [{ at: 'front', name: 'Προς Αεροδρόμιο' }] },
        // Left out on purpose ("none"), or from before names
        { exits: [], elevators: 'none' }, { exits: [], elevators: ['center'] },
    ];
    const lifts = [{ name: 'Εξωτερικός Ακτή Καλλιμασιώτη', coords: [37.94, 23.64] }];
    assert.deepEqual(unplaced(stasy, lifts, platforms), ['Εξωτερικός Ακτή Καλλιμασιώτη', 'Προς Δημοτικό Θέατρο']);
    assert.deepEqual(unplaced(stasy, [...lifts, ...lifts], [...platforms, { exits: [], elevators: [{ at: 'back', name: 'Προς Δημοτικό Θέατρο' }] }]), []);
    assert.ok(missingAtStation({ exits: [], lifts }, stasy, platforms).includes('unplaced elevators'));
});

test('the station form names STASY\'s lifts not placed yet, and how many it lists where it gives a name to more than one', () => {
    // Chalandri, 16 Dec: a pair of lifts each side, side by side, from the
    // street to the platform; one of the Vrilissia side's not recorded
    const [athens, vrilissia] = ['Εξωτερικός προς Αθήνα και προς Δημ. Θέατρο', 'Εξωτερικός προς Βριλήσια και προς Αεροδρόμιο'];
    const stasy = [vrilissia, vrilissia, athens, athens];
    const lifts = [{ name: athens, coords: [38.02187, 23.82112] }, { name: vrilissia, coords: [38.02153, 23.82126] }, { name: athens, coords: [38.02196, 23.82101] }];
    const platforms = [{ exits: ['center-back'], elevators: [{ at: 'center-front', name: athens }] }, { exits: ['center'], elevators: [{ at: 'center', name: vrilissia }] }];
    assert.equal(unplacedNote(stasy, lifts, platforms), `STASY's lifts not placed yet: «${vrilissia}» (2 on its list, 1 recorded).`);
    assert.equal(unplacedNote(stasy, [...lifts, { name: vrilissia, coords: [38.02154, 23.82127] }], platforms), '');
    // Names it gives one lift, as they are; none recorded anywhere
    assert.equal(unplacedNote(['Προς Α', 'Προς Β', 'Προς Β'], [], []), 'STASY\'s lifts not placed yet: «Προς Α», «Προς Β» (2 on its list, 0 recorded).');
});
