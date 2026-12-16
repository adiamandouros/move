import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { validateCurated } from '../server/data/validate.js';

const load = name => JSON.parse(readFileSync(new URL(`../data/curated/${name}.json`, import.meta.url), 'utf8'));
const real = () => ({ stations: load('stations'), lines: load('lines'), positions: load('positions'), airport: load('airport'), tram: load('tram'), street: load('street'), suburban: load('suburban'), osm: load('osm') });

test('the committed curated files are valid', () => {
    const { errors } = validateCurated(real());
    assert.deepEqual(errors, []);
});

test('catches typical editing mistakes', () => {
    const c = real();
    c.positions.M1.kifisia.faliro = { exit: ['back'], exits: ['middle'], transfers: { 'M1/piraeus': ['back'], 'M4/x': [] } };
    c.stations.stations.kat.gtfs.push('MON1');

    const { errors } = validateCurated(c);
    assert.ok(errors.some(e => e.includes('unknown field "exit"')));
    assert.ok(errors.some(e => e.includes('unknown position "middle"')));
    assert.ok(errors.some(e => e.includes('"M1/piraeus" is on the same line')));
    assert.ok(errors.some(e => e.includes('unknown direction "M4/x"')));
    assert.ok(errors.some(e => e.includes('MON1 is used by both')));
});

test('escalators and stairs are lists of positions', () => {
    const c = real();
    c.positions.M1.kifisia.faliro = { exits: ['center'], escalators: ['center'], stairs: ['top'] };
    const { errors } = validateCurated(c);
    assert.deepEqual(errors, ['positions.json: M1/kifisia/faliro.stairs: unknown position "top" (use back, center-back, center, center-front, front)']);
});

test('a change\'s escalator and stairs: positions among that change\'s own cars', () => {
    const c = real();
    c.positions.M1.kifisia.omonia = {
        exits: ['back'],
        transfers: { 'M2/anthoupoli': ['back', 'center'] },
        transferEscalators: { 'M2/anthoupoli': ['back'] },
        transferStairs: { 'M2/anthoupoli': ['center'] },
    };
    assert.deepEqual(validateCurated(c).errors, []);

    c.positions.M1.kifisia.omonia.transferEscalators = { 'M2/anthoupoli': ['front', 'top'], 'M2/elliniko': ['back'] };
    assert.deepEqual(validateCurated(c).errors, [
        'positions.json: M1/kifisia/omonia.transferEscalators.M2/anthoupoli: unknown position "top" (use back, center-back, center, center-front, front)',
        'positions.json: M1/kifisia/omonia.transferEscalators.M2/anthoupoli: front, top not among the change\'s cars',
        'positions.json: M1/kifisia/omonia.transferEscalators: "M2/elliniko" is not one of its transfers',
    ]);
});

test('elevators: "none", or each with where it is and, once known, its name', () => {
    const c = real();
    c.positions.M1.kifisia.faliro = { exits: ['center'], elevators: [{ at: 'center', name: 'Προς Πειραιά' }, { at: 'front' }] };
    c.positions.M1.kifisia.moschato = { exits: ['back'], elevators: 'none' };
    assert.deepEqual(validateCurated(c).errors, []);

    c.positions.M1.kifisia.faliro = { exits: ['center'], elevators: ['center', { at: 'top', floor: 1 }, { at: 'back', name: ' ' }] };
    c.positions.M1.kifisia.moschato = { exits: ['back'], elevators: 'no' };
    assert.deepEqual(validateCurated(c).errors, [
        'positions.json: M1/kifisia/faliro.elevators[0] must be { "at": position, "name": … }',
        'positions.json: M1/kifisia/faliro.elevators[1]: unknown field "floor"',
        'positions.json: M1/kifisia/faliro.elevators[1].at: unknown position "top" (use back, center-back, center, center-front, front)',
        'positions.json: M1/kifisia/faliro.elevators[2].name must be text',
        'positions.json: M1/kifisia/moschato.elevators must be "none" or a list of elevators',
    ]);
});

test('street.json: each station\'s exits and elevators on the street, by name and where they are, either while the other isn\'t known', () => {
    const c = real();
    c.street = {
        syntagma: {
            exits: [
                { name: { el: 'Πλατεία Συντάγματος', en: 'Syntagma Square' }, coords: [37.97552, 23.73481], way: ['stairs', 'escalator-up'] },
                { name: { el: 'Βουλή' } },
                { name: { en: 'Parliament' }, coords: [37.9754, 23.7357] },
            ],
            lifts: [{ name: 'Εξωτερικός Πλατεία Συντάγματος', coords: [37.97548, 23.73502] }, { name: 'Προς Αποβάθρες' }],
        },
    };
    assert.deepEqual(validateCurated(c).errors, []);

    c.street = {
        nowhere: { exits: [] },
        omonia: {
            exits: [{ way: ['stairs'] }, { name: { el: ' ' }, coords: [23.73, 37.97] }, { coords: [37.97, 23.73], way: ['lift'], gate: 3 }],
            lifts: [{}, { name: 'Εξωτερικός', coords: [37.98] }],
            note: 'x',
        },
        monastiraki: { exits: {} },
    };
    assert.deepEqual(validateCurated(c).errors, [
        'street.json: nowhere: unknown station',
        'street.json: omonia: unknown field "note"',
        'street.json: omonia.exits[0] needs its name or where it is',
        'street.json: omonia.exits[1].name must be { "el": …, "en": … }, either one while the other isn\'t known',
        'street.json: omonia.exits[1].coords must be [latitude, longitude] around Athens, like [37.97552, 23.73481]',
        'street.json: omonia.exits[2]: unknown field "gate"',
        'street.json: omonia.exits[2].way must be a list of stairs, escalator-up, escalator-down, ramp, level',
        'street.json: omonia.lifts[0] needs its name or where it is',
        'street.json: omonia.lifts[1].coords must be [latitude, longitude] around Athens, like [37.97552, 23.73481]',
        'street.json: monastiraki.exits must be a list',
    ]);
});

test('street.json: at a station that\'s two buildings, an exit says the lines it serves, of those that call there (decision 73)', () => {
    const c = real();
    c.street = { piraeus: { exits: [{ coords: [37.9478, 23.64253], lines: ['M3'] }, { coords: [37.94803, 23.64239], lines: ['M1', 'M3'] }] } };
    assert.deepEqual(validateCurated(c).errors, []);
    c.street = { piraeus: { exits: [{ coords: [37.9478, 23.64253], lines: ['M2'] }, { coords: [37.94803, 23.64239], lines: [] }, { coords: [37.948, 23.6424], lines: 'M1' }] } };
    assert.deepEqual(validateCurated(c).errors, [0, 1, 2].map(i => `street.json: piraeus.exits[${i}].lines must list lines that call there (M1, M3)`));
});

test('street.json: an exit reached by a ramp or level, one with no sign (its name the street it opens on), one with a step or two at the street (decision 102)', () => {
    const c = real();
    c.street = { piraeus: { exits: [
        { name: { el: 'Ακτή Κονδύλη' }, coords: [37.94803, 23.64239], way: ['level'], signed: false },
        { name: { el: 'Λιμάνι Πειραιά' }, coords: [37.94808, 23.64197], way: ['ramp', 'escalator-up'], fewSteps: true },
    ] } };
    assert.deepEqual(validateCurated(c).errors, []);
    c.street = { piraeus: { exits: [{ coords: [37.94803, 23.64239], signed: true, fewSteps: false }, { coords: [37.94808, 23.64197], way: ['lift'], signed: 'no' }] } };
    assert.deepEqual(validateCurated(c).errors, [
        'street.json: piraeus.exits[0].signed is false for an exit with no sign, and left out for one with a sign',
        'street.json: piraeus.exits[0].fewSteps is true for a step or two at the street, and left out otherwise',
        'street.json: piraeus.exits[1].way must be a list of stairs, escalator-up, escalator-down, ramp, level',
        'street.json: piraeus.exits[1].signed is false for an exit with no sign, and left out for one with a sign',
    ]);
});

test('suburban.json: a walk to the metro can say a list of exits, the first serving the ride\'s line, each of which street.json should have with a place (decision 102)', () => {
    const c = real();
    c.street = { piraeus: { exits: [{ name: { el: 'Πλατεία Οδησσού' }, coords: [37.9478, 23.64253], lines: ['M3'] }, { name: { el: 'Ακτή Κονδύλη' }, coords: [37.94803, 23.64239], lines: ['M1'] }] } };
    c.suburban.stations.piraeus.walks = [{ metro: 'piraeus', minutes: 4, exit: ['Ακτή Κονδύλη', 'Πλατεία Οδησσού'] }];
    const { errors, warnings } = validateCurated(c);
    assert.deepEqual([errors, warnings.filter(w => w.startsWith('suburban.json'))], [[], []]);
    c.suburban.stations.piraeus.walks = [{ metro: 'piraeus', minutes: 4, exit: ['Ακτή Κονδύλη', 'Λιμάνι'] }];
    assert.deepEqual(validateCurated(c).warnings.filter(w => w.startsWith('suburban.json')), [
        'suburban.json: piraeus\'s walk to piraeus uses the exit "Λιμάνι", which street.json doesn\'t have with a place',
    ]);
    for (const exit of [[], ['Ακτή Κονδύλη', ' '], ['Ακτή Κονδύλη', 3]]) {
        c.suburban.stations.piraeus.walks = [{ metro: 'piraeus', minutes: 4, exit }];
        assert.deepEqual(validateCurated(c).errors.filter(e => e.includes('"exit"')), [
            'suburban.json: piraeus\'s walk to piraeus: "exit" is the Greek name of the metro station\'s exit it uses, as in street.json, or a list of them, the first serving the ride\'s line',
        ], JSON.stringify(exit));
    }
});

test('suburban.json: a walk to the metro says the exit it goes through by its Greek name, which street.json should have with a place', () => {
    const c = real();
    c.street = { piraeus: { exits: [{ name: { el: 'Πλατεία Οδησσού' }, coords: [37.9478, 23.64253] }, { name: { el: 'Λιμάνι Πειραιά' } }] } };
    c.suburban.stations.piraeus.walks = [{ metro: 'piraeus', minutes: 4, exit: 'Πλατεία Οδησσού' }];
    assert.deepEqual(validateCurated(c).warnings.filter(w => w.startsWith('suburban.json')), []);
    c.suburban.stations.piraeus.walks = [{ metro: 'piraeus', minutes: 4, exit: 'Λιμάνι Πειραιά' }];
    assert.deepEqual(validateCurated(c).warnings.filter(w => w.startsWith('suburban.json')), [
        'suburban.json: piraeus\'s walk to piraeus uses the exit "Λιμάνι Πειραιά", which street.json doesn\'t have with a place',
    ]);
    c.suburban.stations.ska.walks = [{ station: 'ska-a3', minutes: 6, exit: 'Γέφυρα' }];
    c.suburban.stations.piraeus.walks = [{ metro: 'piraeus', minutes: 4, exit: ' ' }];
    assert.deepEqual(validateCurated(c).errors.filter(e => e.includes('"exit"')).sort(), [
        'suburban.json: piraeus\'s walk to piraeus: "exit" is the Greek name of the metro station\'s exit it uses, as in street.json, or a list of them, the first serving the ride\'s line',
        'suburban.json: ska\'s walk to ska-a3: "exit" is the Greek name of the metro station\'s exit it uses, as in street.json, or a list of them, the first serving the ride\'s line',
    ]);
});

test('osm.json: OpenStreetMap\'s exits by station, each with its doors\' ids and place; street.json says which the field trips dealt with', () => {
    const c = real();
    c.street = { syntagma: { exits: [{ coords: [37.97552, 23.73481] }], osm: ['n1', 'w22'] } };
    c.osm = { fetched: '2026-11-15', exits: { syntagma: [{ ids: ['n1', 'n2'], name: { el: 'Βουλή' }, coords: [37.97552, 23.73481], only: 'out' }] } };
    assert.deepEqual(validateCurated(c).errors, []);

    c.street = { syntagma: { osm: [12] } };
    c.osm = { fetched: 'today', exits: { nowhere: [], syntagma: [{ ids: [], coords: [23.7, 37.9], only: 'up' }] } };
    assert.deepEqual(validateCurated(c).errors, [
        'street.json: syntagma.osm must be a list of OpenStreetMap ids, like "n2484170076"',
        'osm.json: "fetched" must be a date, YYYY-MM-DD',
        'osm.json: nowhere: unknown station',
        'osm.json: syntagma[0].ids must list OpenStreetMap ids, like "n2484170076"',
        'osm.json: syntagma[0].coords must be [latitude, longitude] around Athens',
        'osm.json: syntagma[0].only must be "in" or "out"',
    ]);
});

test('the way to the other side: where to stand, over or under, how it\'s reached, each while the others aren\'t known', () => {
    const c = real();
    c.positions.M1.kifisia.moschato = { exits: ['back'], crossing: { at: ['front'], via: 'bridge', way: ['stairs', 'escalator-up', 'lift', 'ramp'] } };
    c.positions.M1.piraeus.moschato = { exits: ['front'], crossing: { via: 'underpass' } };
    assert.deepEqual(validateCurated(c).errors, []);

    c.positions.M1.kifisia.moschato = { exits: ['back'], crossing: { at: ['top'], via: 'tunnel', way: ['ladder'], side: 'east' } };
    c.positions.M1.piraeus.moschato = { exits: ['front'], crossing: ['front'] };
    assert.deepEqual(validateCurated(c).errors, [
        'positions.json: M1/kifisia/moschato.crossing: unknown field "side"',
        'positions.json: M1/kifisia/moschato.crossing.at: unknown position "top" (use back, center-back, center, center-front, front)',
        'positions.json: M1/kifisia/moschato.crossing.via must be one of bridge, underpass',
        'positions.json: M1/kifisia/moschato.crossing.way must be a list of stairs, escalator-up, escalator-down, lift, ramp',
        'positions.json: M1/piraeus/moschato.crossing must be { "at": [positions], "via": …, "way": […] }',
    ]);
});

test('step-free access is one of its values, or left out (not known yet)', () => {
    const c = real();
    c.positions.M1.kifisia.faliro = { exits: ['center'], stepFree: 'stairs' };
    c.positions.M1.kifisia.moschato = { exits: ['back'], stepFree: 'no' };
    c.positions.M1.kifisia.kallithea = { exits: ['back'] };
    const { errors } = validateCurated(c);
    assert.deepEqual(errors, ['positions.json: M1/kifisia/faliro.stepFree must be one of lift, ramp, level, yes, no']);
});

test('any platform\'s step-free access may be not known yet, however many', () => {
    // Which ones is the station editor's call, never a test's (decision 16)
    const c = real();
    for (const stops of Object.values(c.positions).flatMap(dirs => Object.values(dirs))) {
        for (const p of Object.values(stops)) delete p.stepFree;
    }
    assert.deepEqual(validateCurated(c).errors, []);
});

test('how STASY writes a name: a list of names, each leading to one station', () => {
    const c = real();
    c.stations.stations.omonia.stasy = 'ΟΜΟΝΟΙΑ';
    c.stations.stations.kat.stasy = ['Σύνταγμα'];
    const { errors } = validateCurated(c);
    assert.ok(errors.includes('stations.json: omonia.stasy must be a list of names'), errors.join('\n'));
    assert.ok(errors.includes('stations.json: the name "Σύνταγμα" is used by both kat and syntagma'), errors.join('\n'));
});

test('airport.json: STASY\'s airport trains, one time per station, in order, and where they came from', () => {
    const c = real();
    const toAirport = c.airport.lines.M3.doukissis;
    toAirport.sha256 = 'abc';
    toAirport.serves = 'kifisia';
    toAirport.trains[0].times.pop();
    toAirport.trains[1].times[3] = '5:35';
    toAirport.trains[2].times.reverse();
    c.airport.lines.M3.nowhere = { ...toAirport };
    const { errors } = validateCurated(c);
    for (const e of [
        'airport.json: M3/doukissis: "sha256" must be the PDF\'s SHA-256, in hex',
        'airport.json: M3/doukissis: "serves" must be one of its stations',
        'airport.json: M3/doukissis: train 1 (332) needs one time per station',
        'airport.json: M3/doukissis: train 2 (333): times must be HH:MM (after midnight 24:05)',
        'airport.json: M3/doukissis: train 3 (334) goes back in time',
        'airport.json: M3/nowhere: unknown direction',
    ]) assert.ok(errors.includes(e), `${e}\n${errors.join('\n')}`);
});

test('tram.json: lines with a colour and directions, stops with names and their own codes, metro stations that exist', () => {
    const c = real();
    c.tram.lines.T6.color = 'green';
    c.tram.lines.T7.directions.voula.gtfsDirection = '0';
    delete c.tram.stops.edem.name.en;
    c.tram.stops.batis.gtfs.push('SYNPF', 'MON1');
    c.tram.stops.fix.metro = 'fix';
    const { errors } = validateCurated(c);
    assert.deepEqual(errors.sort(), [
        'tram.json: T6 needs a name and a #rrggbb color',
        'tram.json: T7 has two directions with gtfsDirection 0',
        'tram.json: edem needs name.el and name.en',
        'tram.json: fix changes to an unknown metro station "fix"',
        'tram.json: gtfs code MON1 is used by both monastiraki and batis',
        'tram.json: gtfs code SYNPF is used by both batis and syntagma',
    ].sort());
});

test('tram.json: every stop step-free from the street (decision 101); the whole network\'s and a stop\'s own are each one of positions.json\'s values', () => {
    assert.equal(real().tram.stepFree, 'yes');
    const c = real();
    c.tram.stepFree = 'stairs';
    c.tram.stops.edem.stepFree = 'by ramp';
    c.tram.stops.batis.stepFree = 'no';
    assert.deepEqual(validateCurated(c).errors.sort(), [
        'tram.json: edem.stepFree must be one of lift, ramp, level, yes, no',
        'tram.json: stepFree must be one of lift, ramp, level, yes, no',
    ]);
    delete c.tram.stepFree;
    delete c.tram.stops.edem.stepFree;
    assert.deepEqual(validateCurated(c).errors, [], 'or left out: not known yet');
});

test('tram.json: a stop\'s place where the tram stops, where the feed has it wrong, is [latitude, longitude] around Athens; Zappio has one', () => {
    assert.deepEqual(real().tram.stops.zappeio.coords, [37.96934, 23.73636]);
    const c = real();
    c.tram.stops.edem.coords = [23.7, 37.9];
    c.tram.stops.batis.coords = [37.9];
    c.tram.stops.fix.coords = [37.96, 23.72];
    const { errors } = validateCurated(c);
    assert.deepEqual(errors.filter(e => e.includes('.coords')).sort(), [
        'tram.json: batis.coords must be [latitude, longitude] around Athens, like [37.96934, 23.73636]',
        'tram.json: edem.coords must be [latitude, longitude] around Athens, like [37.96934, 23.73636]',
    ]);
});

test('tram.json: walks go to stations and stops that exist, in whole minutes, every change to the metro has one, and an exit is a metro station\'s, by name', () => {
    const c = real();
    c.tram.stops.batis.walks = [{ metro: 'nowhere', minutes: 3 }];
    c.tram.stops.edem.walks = [{ stop: 'nowhere', minutes: 3 }, { stop: 'batis', minutes: 2.5 }, { metro: 'faliro', minutes: 0 }];
    c.tram.stops.zefyros.walks = [{ minutes: 3 }];
    c.tram.stops.fix.walks = [];
    c.tram.stops.syntagma.walks = [{ metro: 'syntagma', minutes: 4, exit: '' }];
    c.tram.stops.kasomouli.walks = [{ stop: 'batis', minutes: 4, exit: 'Πλατεία' }];
    const { errors } = validateCurated(c);
    assert.deepEqual(errors.sort(), [
        'tram.json: kasomouli\'s walk to batis: "exit" is the Greek name of the metro station\'s exit it uses, as in street.json',
        'tram.json: syntagma\'s walk to syntagma: "exit" is the Greek name of the metro station\'s exit it uses, as in street.json',
        'tram.json: batis walks to an unknown station or stop "nowhere"',
        'tram.json: edem walks to an unknown station or stop "nowhere"',
        'tram.json: edem\'s walk to batis needs whole minutes',
        'tram.json: edem\'s walk to faliro needs whole minutes',
        'tram.json: fix needs a walk to syggrou-fix, the metro station it changes to',
        'tram.json: zefyros walks to an unknown station or stop "undefined"',
    ].sort());
});

test('tram.json as it stands has a walk for every change to the metro', () => {
    const { tram } = real();
    for (const [id, stop] of Object.entries(tram.stops).filter(([, s]) => s.metro)) {
        assert.ok(stop.walks?.some(walk => walk.metro === stop.metro), id);
    }
});

test('suburban.json: lines with a colour, each corridor with one line for its other trains, stations with names, their own OSE ids, a place and real walks', () => {
    const c = real();
    c.suburban.lines.A1.color = 'yellow';
    c.suburban.lines.A5 = { name: 'A5', color: '#000000', corridor: 'KIATO' };
    c.suburban.lines.A6 = { name: 'A6', color: '#000000', corridor: 'THESLAR', stopsAt: 'nowhere' };
    delete c.suburban.stations.athens.name.en;
    c.suburban.stations.rouf.ose.push(c.suburban.stations.tavros.ose[0]);
    c.suburban.stations.lefka.ose = [];
    // Latitude and longitude swapped
    c.suburban.stations.kiato.coords = [22.73498, 38.01403];
    c.suburban.stations.piraeus.metro = 'pireas';
    c.suburban.stations.pallini.walks = [];
    c.suburban.stations.ska.walks = [{ station: 'nowhere', minutes: 2.5, note: { el: 'Μόνο ελληνικά' } }];
    c.suburban.stations['ska-a3'].lines = ['A2'];
    c.suburban.stations.megara.oasaTicket = true;
    // 0 minutes: only to the metro station it shares, on the same platforms
    c.suburban.stations.nerantziotissa.walks = [{ metro: 'nerantziotissa', minutes: 0 }];
    c.suburban.stations.kifisias.walks = [{ metro: 'kifisia', minutes: 0 }];
    c.suburban.stations.athens.walks.push({ metro: 'omonia', minutes: -1 });
    const { errors } = validateCurated(c);
    assert.deepEqual(errors.sort(), [
        'suburban.json: A1 needs a name and a #rrggbb color',
        'suburban.json: A6 stops at an unknown station "nowhere"',
        'suburban.json: OSE id 6928c3c150ab5bc72b39d077 is used by both ska and ska-a3, with no lines to tell them apart',
        `suburban.json: OSE id ${c.suburban.stations.tavros.ose[0]} is used by both rouf and tavros, with no lines to tell them apart`,
        'suburban.json: athens needs name.el and name.en',
        'suburban.json: athens\'s walk to omonia needs whole minutes',
        'suburban.json: kifisias\'s walk to kifisia can be 0 minutes only to the metro station it shares, on the same platforms',
        'suburban.json: corridor KIATO is taken by both A4 and A5',
        'suburban.json: corridor THESLAR needs a line without stopsAt for its other trains, beside A6',
        'suburban.json: kiato.coords must be [latitude, longitude] between Kiato and Chalkida, like [37.99284, 23.72015]',
        'suburban.json: lefka has no OSE ids',
        'suburban.json: megara.oasaTicket is false outside OASA\'s ticket, and left out inside it',
        'suburban.json: pallini needs a walk to pallini, the metro station it shares',
        'suburban.json: piraeus shares an unknown metro station "pireas"',
        'suburban.json: ska walks to an unknown station "nowhere"',
        'suburban.json: ska\'s walk to nowhere needs its note in both languages',
        'suburban.json: ska\'s walk to nowhere needs whole minutes',
    ].sort());
});

test('suburban.json as it stands: lines A1–A4 on the Athens corridors, SKA as two stations, the 8 the metro shares each beside its metro station with a walk, the ticket\'s zone', () => {
    const { suburban, stations } = real();
    assert.deepEqual(Object.entries(suburban.lines).map(([id, l]) => [id, l.corridor, l.stopsAt ?? null]), [['A1', 'PIRAIR', null], ['A2', 'PIRAIR', 'ano-liosia'], ['A3', 'CHALKIDA', null], ['A4', 'KIATO', null]]);
    assert.equal(Object.keys(suburban.stations).length, 46);
    // One OSE id for SKA's two, told apart by the line (the rider, 8 November 2026)
    assert.deepEqual([suburban.stations.ska.lines, suburban.stations['ska-a3'].lines], [['A2'], ['A3']]);
    assert.deepEqual(suburban.stations.ska.ose, suburban.stations['ska-a3'].ose);
    assert.ok(suburban.stations.ska.walks.some(walk => walk.station === 'ska-a3' && walk.note));
    const shared = Object.entries(suburban.stations).filter(([, s]) => s.metro);
    assert.deepEqual(shared.map(([, s]) => s.metro).sort(), ['airport', 'doukissis-plakentias', 'koropi', 'larissa-station', 'nerantziotissa', 'paiania-kantza', 'pallini', 'piraeus']);
    // OpenStreetMap's places, against the metro's: within 150 m (Piraeus's are 141 m apart), and Piraeus's way not signed
    const rail = JSON.parse(readFileSync(new URL('./browser/data/rail.json', import.meta.url), 'utf8'));
    for (const [id, s] of shared) {
        const metro = rail.stations[s.metro].coords;
        const meters = Math.hypot((s.coords[0] - metro[0]) * 111_320, (s.coords[1] - metro[1]) * 111_320 * Math.cos(38 * Math.PI / 180));
        assert.ok(meters < 150, `${id} is ${Math.round(meters)} m from the metro's ${s.metro}`);
        assert.ok(stations.stations[s.metro], s.metro);
    }
    assert.ok(suburban.stations.piraeus.walks[0].note.en.includes('no signs'));
    // Four share the metro's platforms, a change there 0 minutes (the rider, 6 December 2026)
    const samePlatforms = shared.filter(([, s]) => s.walks.find(walk => walk.metro === s.metro).minutes === 0).map(([id]) => id);
    assert.deepEqual(samePlatforms.sort(), ['airport', 'koropi', 'paiania-kantza', 'pallini']);
    // OASA's ticket: Magoula to Koropi and Piraeus to SKA; the airport, A3 past SKA and A4 past Magoula outside. Pentelis inside (the rider, 8 November)
    const outside = Object.keys(suburban.stations).filter(id => suburban.stations[id].oasaTicket === false);
    assert.equal(outside.length, 22);
    for (const id of ['airport', 'acharnai', 'chalkida', 'nea-peramos', 'kiato']) assert.ok(outside.includes(id), id);
    for (const id of ['magoula', 'koropi', 'ska', 'ska-a3', 'pentelis', 'piraeus']) assert.ok(!outside.includes(id), id);
});
