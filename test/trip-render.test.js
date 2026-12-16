import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { browserModule, strings } from './support/browser-modules.js';
import { markupProblems, nothingUnder, notices, spoken } from './support/markup.js';
import { buildTrains } from '../server/data/build-suburban.js';
import { suburbanCurated, train } from './fixtures/railway.js';
import { aboutTime, minutesBadge, minutesMark } from '../public/js/core/times.js';
import { exitSign, stationSign } from '../public/js/core/lines.js';
import { piraeusPlanner, withPiraeusExits } from './fixtures/piraeus.js';

// What the trip page draws (tools/trip/client/render.js), in both languages:
// how exact an address is, the trip, and the hard cases. Each is checked for
// accessibility, and for strings shown as their keys.

const rail = JSON.parse(readFileSync(new URL('browser/data/rail.json', import.meta.url), 'utf8'));
const NOW = { weekday: 3, seconds: 10 * 3600, date: '2026-10-21' };
const menelaou = { lat: 37.95463, lng: 23.71049, title: 'Μενελάου 25', exact: 'About here' };
const syntagma = { lat: rail.stations.syntagma.coords[0], lng: rail.stations.syntagma.coords[1], station: 'syntagma', title: 'Σύνταγμα', exact: null };
const street = (kind, more = {}) => ({ type: 'street', name: 'Μενελάου', n: 25, town: 'Καλλιθέας', kind, numbers: 4, ...more });

const { withTram } = await browserModule('tools/subway/client/network.js');
const network = withTram(rail);
const buses = JSON.parse(readFileSync(new URL('browser/data/buses.json', import.meta.url), 'utf8'));
const { busOptions, cityPlanner } = await browserModule('tools/trip/client/buses.js');
const city = cityPlanner(rail, buses, 3);
// Piraeus as two buildings (decision 73)
const twoBuildings = withPiraeusExits(rail);
// The suburban railway that Wednesday (decision 41): from Athens station to the airport every 15 minutes
const { createPlanner, trainDay } = await browserModule('tools/subway/client/city.js');
const trains = buildTrains({ [NOW.date]: { schedules: ['10:05', '10:20', '10:35'].map((at, i) => train(NOW.date, `12${i}`, [['o2', at], ['o3', `${10 + (i ? 1 : 0)}:${['45', '00', '15'][i]}`]])) } }, suburbanCurated()).data;
const withTrains = cityPlanner(rail, buses, 3, trainDay(trains, NOW.date));
const athensStation = { lat: 37.99284, lng: 23.72015, title: 'Αθήνα', exact: null };
const airportStation = { lat: 37.93698, lng: 23.94481, title: 'Αεροδρόμιο', exact: null };
// A bus, then the known walk to a station, with its note, then an A4 train
// to a station outside OASA's ticket: a network of its own, so it's the way
const changing = createPlanner({
    stops: [
        { id: 'bus:1', lat: 37.97, lng: 23.70, name: 'Στάση 1', names: { el: 'Στάση 1', en: '' } },
        { id: 'bus:2', lat: 37.98, lng: 23.70, name: 'Στάση 2', names: { el: 'Στάση 2', en: '' } },
        { id: 'train:athens', lat: 38.00, lng: 23.70, name: 'Αθήνα', names: { el: 'Αθήνα', en: 'Athens' } },
        { id: 'train:megara', lat: 38.05, lng: 23.70, name: 'Μέγαρα', names: { el: 'Μέγαρα', en: 'Megara' }, oasaTicket: false },
    ],
    routes: [
        { line: '040', mode: 'bus', stops: [0, 1], trips: [[36_000, 36_300]], toward: { el: 'Στάση 2', en: '' } },
        { line: 'A4', mode: 'suburban', stops: [2, 3], trips: [[36_900, 38_700]], toward: { el: 'Μέγαρα', en: 'Megara' } },
    ],
    knownWalks: [[1, 2, 240, { el: 'Απέναντι, χωρίς σήμανση', en: 'Across the road, with no signs' }]],
});
// The M3 from Pallini to Koropi, then an A1 from Koropi's suburban station,
// on the same platforms (a known walk of 0, suburban.json): a network of its own
const toAirport = Object.entries(rail.lines.M3.directions).find(([, d]) => d.stops.at(-1).station === 'airport')[0];
const named = (el, en) => ({ name: el, names: { el, en } });
const at = id => ({ lat: rail.stations[id].coords[0], lng: rail.stations[id].coords[1] });
const sharing = createPlanner({
    stops: [
        { id: 'rail:pallini', ...at('pallini'), station: 'pallini', ...named('Παλλήνη', 'Pallini') },
        { id: 'rail:koropi', ...at('koropi'), station: 'koropi', ...named('Κορωπί', 'Koropi') },
        { id: 'train:koropi', lat: 37.91301, lng: 23.89581, ...named('Κορωπί', 'Koropi') },
        { id: 'train:airport', lat: 37.93698, lng: 23.94481, ...named('Αεροδρόμιο', 'Airport'), oasaTicket: false },
    ],
    routes: [
        { line: 'M3', dir: toAirport, mode: 'metro', stops: [0, 1], trips: [[36_000, 36_600]], toward: { el: 'Αεροδρόμιο', en: 'Airport' } },
        // A minute after the metro gets in, and 3 minutes and more after
        { line: 'A1', mode: 'suburban', stops: [2, 3], trips: [[36_660, 37_200], [36_840, 37_380]], toward: { el: 'Αεροδρόμιο', en: 'Airport' } },
    ],
    knownWalks: [[1, 2, 0]],
});
// The suburban railway of the browser tests' week, joined, for the metro's ways (plan.js)
const { planTrip, withSuburban } = await browserModule('tools/subway/client/network.js');
const railway = withSuburban(network, JSON.parse(readFileSync(new URL('browser/data/trains.json', import.meta.url), 'utf8')), NOW.date);
const { latinName: latin } = await browserModule('public/js/core/text.js');
const { format, localName } = await browserModule('public/js/core/html.js');

for (const lang of ['en', 'el']) {
    const r = await browserModule('tools/trip/client/render.js', lang);
    const subway = await browserModule('tools/subway/client/render.js', lang);
    const { doorToDoor } = await browserModule('tools/trip/client/plan.js', lang);
    const { listNote } = await browserModule('tools/trip/client/picker.js', lang);
    const keys = Object.keys(strings(lang));
    const check = view => assert.deepEqual(markupProblems(String(view), { keys }), []);
    const s = strings(lang);
    // The answer as the page draws it at NOW, the buses' minutes counted from then
    const drawTrip = (planned, trip, to, shown = {}) => r.renderTrip(planned, trip, to, { now: NOW.seconds, weekday: NOW.weekday, ...shown });
    // A time that's a guess (/js/core/times.js): "~12:06", "about 12:06" for screen readers
    const about = time => String(aboutTime(time, key => s[key]));
    // When a ride leaves, on the left of its step, strong
    const leaves = time => `<span class="trip-step-when trip-step-leaves">${time}</span>`;
    const clock = seconds => `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}`;
    // A metro or tram ride as the Trip page draws it (decision 46): the
    // Subway page's own card, with its ride's minutes, its badges counted
    // from `now`, its stations closed unless `open`
    const legKey = leg => `${leg.line}/${leg.dir}/${leg.from}/${leg.to}`;
    const subwayCard = (planned, leg, next, now, { morning = false, open = false } = {}) =>
        String(subway.legCard(planned, leg, next, { seconds: now }, 3, morning, true, legKey(leg), open));

    test(`${lang}: an exact number needs no words, the rest say how far to trust them`, () => {
        assert.equal(r.howExact(street('exact')), null);
        assert.equal(r.howExact(street('range')), null);
        assert.equal(r.howExact(street('between', { lo: 23, hi: 27 })).words, s['trip.exact-between'].replace('{lo}', 23).replace('{hi}', 27));
        assert.equal(r.howExact(street('beyond', { near: 45 })).words, s['trip.exact-beyond'].replace('{near}', 45));
        assert.equal(r.howExact(street('nearest', { near: 31 })).words, s['trip.exact-nearest'].replace('{near}', 31));
        assert.deepEqual(r.howExact(street('street')), { words: s['trip.exact-street'], warn: true });
    });

    test(`${lang}: a street without a number is simply that street`, () => {
        assert.equal(r.howExact(street('street', { n: null })), null);
        assert.equal(r.placeTitle(street('street', { n: null })), 'Μενελάου');
        assert.equal(r.placeTitle(street('exact')), 'Μενελάου 25');
    });

    test(`${lang}: places say what they are, when it matters`, () => {
        assert.equal(r.howExact({ type: 'place', placeKind: 'metro' }).words, s['trip.kind-metro']);
        assert.equal(r.howExact({ type: 'place', placeKind: 'tram' }).words, s['trip.kind-tram']);
        assert.equal(r.howExact({ type: 'place', placeKind: 'airport' }).words, s['trip.kind-airport']);
        assert.equal(r.howExact({ type: 'place', placeKind: 'park' }), null);
    });

    test(`${lang}: a row of the list: name, town, how exact, and a station's lines`, () => {
        const row = String(r.placeOption(street('street'), 0, rail, 'list'));
        for (const text of ['Μενελάου 25', 'Καλλιθέας', s['trip.exact-street'].replace(/'/g, '&#39;'), 'trip-exact-warn']) assert.ok(row.includes(text), text);
        const station = { type: 'place', placeKind: 'metro', name: 'Σύνταγμα', town: 'Αθηναίων', n: null, lineNames: ['M2', 'M3'] };
        assert.match(String(r.placeOption(station, 1, rail, 'list')), /line-m2[\s\S]*line-m3/);
        assert.deepEqual(markupProblems(`<ul role="listbox" aria-label="x">${r.placeOption(street('street'), 0, rail, 'list')}</ul>`, { keys }), []);
    });

    test(`${lang}: the note over the list`, () => {
        const one = [{}];
        assert.equal(listNote({ results: [] }), s['trip.nothing-found']);
        assert.equal(listNote({ results: one, noSuchTown: true, notInTown: 'x' }), s['trip.no-such-town']);
        assert.equal(listNote({ results: one, notInTown: 'x' }), s['trip.not-in-town']);
        assert.equal(listNote({ results: one, corrected: true }), s['trip.mended']);
        assert.equal(listNote({ results: one }), '');
        assert.equal(listNote({ results: one, recent: true }), s['trip.recent']);
    });

    test(`${lang}: the trip: the walk, then each train as the Subway page's own card, where to stand on it included`, () => {
        const trip = doorToDoor(rail, menelaou, syntagma, NOW);
        const view = String(drawTrip(rail, trip, syntagma));
        check(view);
        assert.match(view, /trip-total/);
        assert.match(view, /google\.com\/maps\/dir/, 'the walk has walking directions');
        // In the trip's card, each in its ride's place, with nothing on the left:
        // the train the way is timed on first, its ride's minutes said
        const { plan } = trip.options[0];
        const way = view.slice(0, view.indexOf(s['trip.other-ways']));
        plan.legs.forEach((leg, i) => assert.ok(way.includes(`<li class="trip-leg strip-${leg.line.toLowerCase()}">${subwayCard(rail, leg, plan.legs[i + 1] ?? null, NOW.seconds)}</li>`), leg.line));
        assert.ok(!way.includes('trip-step-leaves'), 'no time on the left of a train');
        assert.ok(way.includes('class="train-diagram'), 'where to stand on the train');
        assert.ok(!view.includes('/subway?from='), 'no "Where to stand" button: the card shows it');
        // The other ways' lines medium, as in a sentence
        const others = view.slice(view.indexOf(s['trip.other-ways']));
        assert.ok(others.includes('pill-m') && !others.includes('pill-s') && !others.includes('pill-l'));
        assert.ok(nothingUnder(view), 'nothing under the answer');
    });

    test(`${lang}: a train's badges count from now; the morning's first trains by the clock`, () => {
        const trip = doorToDoor(rail, menelaou, syntagma, NOW);
        const [leg] = trip.options[0].plan.legs;
        const later = NOW.seconds + 60;
        const view = String(drawTrip(rail, trip, syntagma, { now: later }));
        assert.ok(view.includes(subwayCard(rail, leg, trip.options[0].plan.legs[1] ?? null, later)), 'a minute on, a minute less');
        // After the last train, the first ones of the morning
        const night = { weekday: 3, seconds: 2 * 3600, date: NOW.date };
        const morning = doorToDoor(rail, menelaou, syntagma, night);
        const o = morning.options[0];
        assert.ok(o.morning);
        const drawn = String(drawTrip(rail, morning, syntagma, { now: night.seconds }));
        check(drawn);
        assert.ok(drawn.includes(subwayCard(rail, o.plan.legs[0], o.plan.legs[1] ?? null, night.seconds - o.dayStart, { morning: true })));
        assert.ok(drawn.includes(s['subway.schedule-at']), 'at a clock time');
    });

    test(`${lang}: the stations on a train's way stay open as the rider left them, and the legend under the way`, () => {
        const trip = doorToDoor(rail, menelaou, syntagma, NOW);
        const { plan } = trip.options[0];
        const [leg] = plan.legs;
        const open = String(drawTrip(rail, trip, syntagma, { stations: { [legKey(leg)]: true } }));
        assert.ok(open.includes(subwayCard(rail, leg, plan.legs[1] ?? null, NOW.seconds, { open: true })));
        assert.match(open, /aria-expanded="true"/);
        // What the trains show, in words, right under the way's card and
        // before the other ways; closed when the rider closed it
        const view = String(drawTrip(rail, trip, syntagma));
        const legend = view.indexOf('<details class="diagram-legend" open>');
        assert.ok(legend > view.indexOf('trip-leg') && legend < view.indexOf(s['trip.other-ways']), 'under the way, before the others');
        assert.ok(String(drawTrip(rail, trip, syntagma, { legend: false })).includes('<details class="diagram-legend">'));
    });

    test(`${lang}: a walk: its minutes on the left, "Walk to …" with a metro station as its sign (decision 68), the distance under it, walking directions at the far right`, () => {
        const trip = doorToDoor(rail, menelaou, syntagma, NOW);
        const { start } = trip.options[0];
        const view = String(drawTrip(rail, trip, syntagma));
        const step = view.slice(view.indexOf('<li class="trip-step trip-walk">'), view.indexOf('</li>') + 5);
        const place = localName(rail.stations[start.station].name, lang);
        assert.ok(step.includes(`<span class="trip-step-when">${minutesMark(start.walk.minutes, key => s[key], { about: true })}</span>`), 'its minutes, quiet, an estimate');
        assert.ok(step.includes(`<div>${format(s['trip.walk-to'], { place: '' })}${stationSign(place, rail.stations[start.station].lines)}</div>`), 'the station as its sign, not a link');
        const meters = Math.round(start.walk.meters / 50) * 50;
        const distance = meters < 1000 ? format(s['trip.walk-meters'], { meters }) : format(s['trip.walk-km'], { km: (meters / 1000).toFixed(1) });
        assert.ok(step.includes(`<div class="trip-step-note">${distance}</div>`), 'the distance under it');
        // The last thing in the row, as on a bus stop's: the walking figure, named for a screen reader
        const [link] = step.match(/<a [^>]*class="directions-btn [^]*?<\/a><\/li>$/) ?? [];
        assert.ok(link, step);
        const [lat, lng] = rail.stations[start.station].coords;
        assert.ok(link.startsWith(`<a href="https://www.google.com/maps/dir/?api=1&amp;destination=${lat},${lng}&amp;travelmode=walking"`));
        assert.ok(link.includes('<svg'), 'the walking figure');
        assert.equal(spoken(link), `${format(s['trip.walking-directions-to'], { place })} ${s['shell.new-tab']}`);
    });

    test(`${lang}: by tram: the walk from the metro station to the stop is a step, and the tram's card has no train diagram`, () => {
        // Omirou to Kyprou: two minutes to Neos Kosmos, four more to its tram stop, T6
        const omirou = { lat: 37.958, lng: 23.73, title: 'Ομήρου 10', exact: null };
        const kyprou = { lat: 37.9595, lng: 23.7185, title: 'Κύπρου 1', exact: null };
        const trip = doorToDoor(network, omirou, kyprou, NOW);
        assert.deepEqual(trip.options[0].plan.legs.map(leg => leg.line), ['T6']);
        const view = String(drawTrip(network, trip, kyprou));
        check(view);
        const card = view.slice(view.indexOf('trip-card'), view.indexOf(s['trip.other-ways']));
        const stop = format(s['trip.walk-to'], { place: lang === 'el' ? 'Νέος Κόσμος (τραμ)' : 'Neos Kosmos (tram)' });
        assert.ok(card.includes(stop), 'the walk to the tram stop');
        // In Greek, as said after «ως» (greek.js)
        if (lang === 'el') assert.ok(card.includes('Περπάτημα ως Νέο Κόσμο (τραμ)'), card);
        assert.ok(card.indexOf(stop) < card.indexOf('line-t6'), 'before the tram');
        assert.ok(card.includes(`<li class="trip-leg strip-t6">${subwayCard(network, trip.options[0].plan.legs[0], null, NOW.seconds)}</li>`), 'the Subway page\'s card');
        assert.ok(!card.includes('train-diagram'), 'a tram has no front or back');
        assert.ok(!view.includes('diagram-legend'), 'so nothing to explain');
    });

    test(`${lang}: the way in full is a timeline (decision 78): each walk and way out on a dotted rail, each train its card on its line's, a bus on the default`, () => {
        // From near Korydallos to Menelaou: walk, the M3, out by Amalias, walk, the 040, walk
        const korydallos = { lat: 37.9775, lng: 23.6522, title: 'Οδός 1', exact: null };
        const way = busOptions(city, korydallos, menelaou, NOW).find(o => o.rides.map(ride => ride.line).join() === 'M3,040');
        const view = String(drawTrip(network, { options: [way], walk: { minutes: 99, meters: 9_000 }, walkFirst: false, longWalk: false }, menelaou));
        check(view);
        const card = view.slice(view.indexOf('trip-card'), view.indexOf('diagram-legend'));
        assert.ok(card.includes('<ol class="trip-steps trip-timeline">'));
        const rows = [...card.matchAll(/<li class="(trip-step|trip-leg)([^"]*)"/g)].map(m => m[1] + m[2]);
        assert.deepEqual(rows, ['trip-step trip-walk', 'trip-leg strip-m3', 'trip-step trip-walk', 'trip-step trip-walk', 'trip-step', 'trip-step trip-walk']);
    });

    test(`${lang}: a change on foot and a last walk to a stop are steps, each in its place`, () => {
        const named = id => lang === 'el' ? network.stations[id].name.el : network.stations[id].name.en;
        const walkTo = id => format(s['trip.walk-to'], { place: named(id) });
        const station = id => ({ lat: network.stations[id].coords[0], lng: network.stations[id].coords[1], station: id, title: named(id), exact: null });
        // M1 to Faliro, on foot to Gipedo Karaiskaki, T7
        const change = String(drawTrip(network, doorToDoor(network, station('kifisia'), station('evangelistria'), NOW), station('evangelistria')));
        check(change);
        assert.ok(change.indexOf('line-m1') < change.indexOf(walkTo('gipedo-karaiskaki')) && change.indexOf(walkTo('gipedo-karaiskaki')) < change.indexOf('line-t7'), 'between the trains');
        // M1 and M2 to Neos Kosmos, then on foot to its tram stop
        const last = String(drawTrip(network, doorToDoor(network, station('kifisia'), station('neos-kosmos-tram'), NOW), station('neos-kosmos-tram')));
        check(last);
        assert.ok(last.indexOf('line-m2') < last.indexOf(walkTo('neos-kosmos-tram')), 'after the last train');
    });

    test(`${lang}: through a metro station's exits (decisions 51, 68): no way in named, the walk to it led to its exit; the way out as its sign, a step of its own after the card, the walk on from there`, () => {
        // From near Korydallos to Menelaou: in by Eleftherias square, the M3 to Syntagma, out by Amalias, the 040
        const korydallos = { lat: 37.9775, lng: 23.6522, title: 'Οδός 1', exact: null };
        const way = busOptions(city, korydallos, menelaou, NOW).find(o => o.rides.map(ride => ride.line).join() === 'M3,040');
        const view = String(drawTrip(network, { options: [way], walk: { minutes: 99, meters: 9_000 }, walkFirst: false, longWalk: false }, menelaou));
        check(view);
        const exit = (station, i) => rail.stations[station].exits[i];
        const name = (station, i) => exit(station, i).name[lang];
        const [, first, second] = view.split('<li class="trip-step');
        const meters = Math.round(way.firstWalk.meters / 50) * 50;
        assert.ok(first.includes(`<div class="trip-step-note">${format(s['trip.walk-meters'], { meters })}</div>`), 'only the distance under it');
        assert.ok(!first.includes(name('korydallos', way.firstWalk.in)), 'the street has only the station\'s sign: no way in named');
        assert.ok(first.includes(`<div>${format(s['trip.walk-to'], { place: '' })}${stationSign(localName(rail.stations.korydallos.name, lang), ['M3'])}</div>`), 'to the M3, the station as its sign');
        const [lat, lng] = exit('korydallos', way.firstWalk.in).at;
        assert.ok(first.includes(`destination=${lat},${lng}&amp;`), 'the walking directions to the exit');
        const out = `<div>${format(s['trip.way-out'], { exit: '' })}${exitSign(name('syntagma', way.rides[1].walkBefore.out))}</div>`;
        assert.equal(name('syntagma', way.rides[1].walkBefore.out), lang === 'el' ? 'Αμαλίας/Εθνικός Κήπος' : 'Amalias/National Garden');
        assert.ok(second.startsWith(` trip-walk"><span class="trip-step-when"></span><div class="trip-step-what">${out}</div></li>`), 'a step of its own, with nothing on the left');
        const stop = lang === 'el' ? way.rides[1].board.names.el : way.rides[1].board.names.en || latin(way.rides[1].board.names.el);
        const at = text => view.indexOf(text);
        assert.ok(at('line-m3') < at(out) && at(out) < at(s['trip.walk-to'].replace('{place}', stop)), 'after the card, before the walk to the bus');
        assert.equal(view.match(/class="station-sign sign-/g).length, 2, 'a bus stop is no sign: the M3\'s direction and Korydallos\'s, besides the way out');
        // Followed (decision 50): on the walk to the 040, the way out is behind the rider, never the step they're on
        const followed = String(drawTrip(network, { options: [way], walk: { minutes: 99, meters: 9_000 }, walkFirst: false, longWalk: false }, menelaou, { following: { kind: 'walk', ride: 1 } }));
        assert.ok(followed.includes(`<li class="trip-step trip-walk trip-step-done"><span class="trip-step-when"></span><div class="trip-step-what">${out}</div></li>`));
        assert.equal(followed.match(/aria-current="step"/g).length, 1);
        // The walks behind the rider say no distance; the one they're on still does (decision 68)
        const [, firstDone] = followed.split('<li class="trip-step');
        assert.ok(firstDone.startsWith(' trip-walk trip-step-done"') && !firstDone.includes('trip-step-note'), 'the walk to Korydallos, done: no distance');
        const now = followed.slice(followed.indexOf('trip-step-now'));
        assert.ok(now.slice(0, now.indexOf('</li>')).includes(`<div class="trip-step-note">${format(s['trip.walk-meters'], { meters: Math.round(way.rides[1].walkBefore.meters / 50) * 50 })}</div>`), 'the walk to the 040, the rider on it: its distance');
        assert.ok(followed.includes(`<li class="trip-step trip-walk trip-step-now" aria-current="step">`));
        // Not named: an exit with no name says nothing, as a station with none recorded
        const unnamed = { ...way, rides: way.rides.map((ride, i) => i ? ride : { ...ride, alight: { ...ride.alight, exits: ride.alight.exits.map(({ at: where }) => ({ at: where })) } }) };
        assert.ok(!String(drawTrip(network, { options: [unnamed], walk: { minutes: 99, meters: 9_000 }, walkFirst: false, longWalk: false }, menelaou)).includes(s['trip.way-out'].split('{exit}')[0]));
        const plain = String(drawTrip(rail, doorToDoor(rail, menelaou, syntagma, NOW), syntagma));
        assert.ok(!plain.includes(s['trip.way-out'].split('{exit}')[0]) && !plain.includes('exit-sign'), 'from Tavros, Kallithea or Petralona, none recorded');
    });

    test(`${lang}: a change between Piraeus's two buildings: out of the M3 by Odissou Square, a step of its own between the cards; out of the M1 by its stairs toward Odissou Square, which have no sign, in words (decisions 73, 102)`, () => {
        const planned = withTram(twoBuildings);
        const station = id => ({ lat: planned.stations[id].coords[0], lng: planned.stations[id].coords[1], station: id, title: id, exact: null });
        const odissou = lang === 'el' ? 'Πλατεία Οδησσού' : 'Odissou Square';
        const signed = `<div>${format(s['trip.way-out'], { exit: '' })}${exitSign(odissou)}</div>`;
        const between = (view, first, second, out = signed) => view.indexOf(`line-${first}`) < view.indexOf(out) && view.indexOf(out) < view.lastIndexOf(`line-${second}`);
        // By metro alone: Maniatika to Faliro, the M3 then the M1, and back
        const trip = doorToDoor(planned, station('maniatika'), station('faliro'), NOW);
        assert.deepEqual(trip.options[0].plan.legs.map(leg => [leg.line, leg.to]), [['M3', 'piraeus'], ['M1', 'faliro']]);
        const view = String(drawTrip(planned, trip, station('faliro')));
        check(view);
        assert.ok(between(view, 'm3', 'm1'), 'between the M3 and the M1');
        const back = doorToDoor(planned, station('faliro'), station('maniatika'), NOW);
        assert.deepEqual(back.options[0].plan.legs.map(leg => leg.line), ['M1', 'M3']);
        const backView = String(drawTrip(planned, back, station('maniatika')));
        check(backView);
        assert.ok(between(backView, 'm1', 'm3', `<div>${format(s['trip.way-out-unsigned'], { street: odissou })}, ${s['trip.exit-stairs']}</div>`), 'the M1\'s stairs, in words');
        assert.ok(!backView.includes('exit-sign'), 'no sign drawn for an exit with none');
        // The city's search, on a way with a bus: the M3 to Piraeus, the M1 to Faliro, a bus on
        const { planner: small, end } = piraeusPlanner(createPlanner, planned);
        const [way] = busOptions(small, station('maniatika'), end, NOW);
        assert.deepEqual(way.rides.map(ride => ride.line), ['M3', 'M1', '040']);
        const cityView = String(drawTrip(planned, { options: [way], walk: { minutes: 99, meters: 9_000 }, walkFirst: false, longWalk: false }, { ...end, title: 'Τέρμα', exact: null }));
        check(cityView);
        assert.ok(between(cityView, 'm3', 'm1'), 'between the M3 and the M1, by the city\'s search');
        // One building: no step at a change (Syntagma, M2 to M3)
        const plain = String(drawTrip(network, doorToDoor(network, station('maniatika'), station('faliro'), NOW), station('faliro')));
        assert.ok(!plain.includes(s['trip.way-out'].split('{exit}')[0]), 'Piraeus with no exits recorded: nothing');
    });

    test(`${lang}: off the M1 at Piraeus by Akti Kondyli, which has no sign: in words, with how it's left by and a step or two where recorded; a signed exit with steps stays its sign (decision 102)`, () => {
        const planned = withTram(twoBuildings);
        const port = { lat: 37.9490, lng: 23.6415, title: 'Λιμάνι', exact: null };
        const faliro = { lat: planned.stations.faliro.coords[0], lng: planned.stations.faliro.coords[1], station: 'faliro', title: 'faliro', exact: null };
        const kondyli = lang === 'el' ? 'Ακτή Κονδύλη' : 'Akti Kondyli';
        const trip = doorToDoor(planned, faliro, port, NOW);
        const [m1] = trip.options.filter(o => o.end.station === 'piraeus' && o.plan.legs.at(-1).line === 'M1');
        assert.equal(m1?.end.walk.out, 2, 'off the M1 by Akti Kondyli');
        const view = String(drawTrip(planned, { ...trip, options: [m1] }, port));
        check(view);
        const said = format(s['trip.way-out-unsigned'], { street: kondyli });
        assert.ok(view.includes(`<div>${said}, ${s['trip.exit-level']}</div>`), 'no sign, towards it, no stairs');
        assert.ok(!view.includes('exit-sign'));
        assert.ok(view.indexOf('line-m1') < view.indexOf(said) && view.indexOf(said) < view.indexOf(format(s['trip.walk-to'], { place: 'Λιμάνι' })), 'after the ride, before the walk');
        // With a step or two at the street
        const stepped = structuredClone(planned);
        Object.assign(stepped.stations.piraeus.exits[2], { fewSteps: true });
        assert.ok(String(drawTrip(stepped, { ...trip, options: [m1] }, port)).includes(`<div>${said}, ${s['trip.exit-level']}, ${s['trip.exit-few-steps']}</div>`));
        // More than one way out: the street alone
        Object.assign(stepped.stations.piraeus.exits[2], { way: ['level', 'stairs'], fewSteps: undefined });
        assert.ok(String(drawTrip(stepped, { ...trip, options: [m1] }, port)).includes(`<div>${said}</div>`));
        // The M3's Piraeus Port, signed, with a step or two: its sign alone
        const [m3] = doorToDoor(planned, { lat: planned.stations.maniatika.coords[0], lng: planned.stations.maniatika.coords[1], station: 'maniatika', title: 'maniatika', exact: null }, { lat: 37.9483, lng: 23.6410, title: 'Λιμάνι', exact: null }, NOW).options.filter(o => o.end.station === 'piraeus');
        assert.equal(planned.stations.piraeus.exits[m3.end.walk.out].fewSteps, true);
        const m3View = String(drawTrip(planned, { options: [m3], walk: { minutes: 99, meters: 9_000 }, walkFirst: false, longWalk: false }, port));
        assert.ok(m3View.includes(`${exitSign(lang === 'el' ? 'Λιμάνι Πειραιά' : 'Piraeus Port')}</div>`) && !m3View.includes(s['trip.exit-few-steps']));
    });

    test(`${lang}: to the tram at Syntagma, out by the exit tram.json says, and the walk to the tram's stop on from there`, () => {
        const station = id => ({ lat: network.stations[id].coords[0], lng: network.stations[id].coords[1], station: id, title: id, exact: null });
        const trip = doorToDoor(network, station('korydallos'), station('zappeio'), NOW);
        assert.deepEqual(trip.options[0].plan.legs.map(leg => leg.line), ['M3', 'T6']);
        const view = String(drawTrip(network, trip, station('zappeio')));
        check(view);
        const out = `<span class="trip-step-when"></span><div class="trip-step-what"><div>${format(s['trip.way-out'], { exit: '' })}${exitSign(lang === 'el' ? 'Αμαλίας/Εθνικός Κήπος' : 'Amalias/National Garden')}</div></div>`;
        const walk = s['trip.walk-to'].replace('{place}', lang === 'el' ? 'Σύνταγμα (τραμ)' : 'Syntagma (tram)');
        assert.ok(view.indexOf('line-m3') < view.indexOf(out) && view.indexOf(out) < view.indexOf(walk) && view.indexOf(walk) < view.indexOf('line-t6'), 'between the metro and the tram, no minutes of its own');
        assert.ok(!view.slice(view.indexOf(out), view.indexOf(walk) + walk.length + 30).includes('station-sign sign-m'), 'a tram stop is no sign (decision 68)');
    });

    test(`${lang}: a way by bus: the walk to its stop, its plate, its time with "~" ("about" to a screen reader), where it goes, nothing under it`, () => {
        const trip = doorToDoor(network, menelaou, syntagma, NOW, { buses: busOptions(city, menelaou, syntagma, NOW) });
        const view = String(drawTrip(network, trip, syntagma));
        check(view);
        const card = view.slice(view.indexOf('trip-card'), view.indexOf(s['trip.other-ways']));
        const [ride] = trip.options[0].rides;
        const stop = lang === 'el' ? ride.board.names.el : ride.board.names.en || latin(ride.board.names.el);
        assert.ok(card.includes(s['trip.walk-to'].replace('{place}', stop)), 'the walk to its stop, by name');
        assert.match(card, /<span class="bus-plate pill-m">040<\/span>/);
        assert.ok(card.includes(leaves(about(clock(ride.boards)))), 'its time strong, an estimate, said in words too (decision 11)');
        assert.ok(card.includes(s['trip.towards'].split('{end}')[0]), 'where it goes');
        // Its badge, by the timetable, counted from now, and the next one's
        const minutes = [ride.boards, ride.next].filter(at => at !== null).map(at => Math.floor((at - NOW.seconds) / 60)).filter(m => m < 60);
        assert.ok(minutes.length > 0, 'within the hour');
        assert.ok(card.includes(`<span class="trip-step-badges">${minutes.map((m, i) => minutesBadge(m, key => s[key], { said: i ? s['trip.next-in'] : undefined })).join('')}</span>`), 'not marked live');
        assert.ok(nothingUnder(view), 'nothing under the answer');
    });

    test(`${lang}: the same ride on two buses shows both, and doesn't say where one of them goes`, () => {
        const acropolis = { lat: 37.9686, lng: 23.7295, title: 'Ακρόπολη', exact: null };
        const trip = doorToDoor(network, menelaou, acropolis, NOW, { buses: busOptions(city, menelaou, acropolis, NOW) });
        const both = trip.options.find(o => o.city && o.rides.some(ride => ride.lines.length > 1));
        const ride = both.rides.find(one => one.lines.length > 1);
        const view = String(drawTrip(network, { ...trip, options: [both] }, syntagma));
        check(view);
        for (const line of ride.lines) assert.ok(view.includes(`<span class="bus-plate pill-m">${line}</span>`), line);
        // Of the rides drawn as rows (a train is a card, with its sign)
        const heads = view.match(/<div class="trip-step-head"><span>.*?<\/span>/g);
        const towards = s['trip.towards'].split('{end}')[0];
        assert.equal(heads.filter(head => head.includes(towards)).length, both.rides.filter(one => one.lines.length === 1 && !['metro', 'tram'].includes(one.mode)).length);
    });

    // A way's strip as drawn (decision 77): its parts' kinds and the class
    // colouring each ride, waits left out (they depend on the timetable)
    const strips = view => [...String(view).matchAll(/<span class="way-strip( way-strip-small)?" aria-hidden="true">((?:<span class="[^"]+"><\/span>)+)<\/span>/g)]
        .map(([, small, parts]) => ({ small: Boolean(small), parts: [...parts.matchAll(/way-strip-(walk|wait|ride) way-share-\d+(?: ([\w-]+))?/g)].filter(([, kind]) => kind !== 'wait').map(([, kind, colour]) => colour ?? kind) }));

    test(`${lang}: each way has its strip under its heading (decision 77): the walks, each ride in its line's colour, a bus neutral; the other ways' small`, () => {
        // By metro: the walk to the station, then its trains in their colours
        const trip = doorToDoor(rail, menelaou, syntagma, NOW);
        const view = String(drawTrip(rail, trip, syntagma));
        check(view);
        const [best, ...others] = strips(view);
        assert.equal(best.small, false);
        assert.deepEqual(best.parts, ['walk', ...trip.options[0].plan.legs.map(leg => `strip-${leg.line.toLowerCase()}`)]);
        assert.match(view, /<\/div>\s*<span class="way-strip" aria-hidden="true">/, 'right under the heading');
        assert.equal(others.length, trip.options.length - 1);
        assert.ok(others.every(other => other.small), 'the other ways\' strips are the small ones');
        // The morning's first train: from the walk to it, no night's wait drawn
        const night = { weekday: 3, seconds: 2 * 3600, date: NOW.date };
        const morning = String(drawTrip(rail, doorToDoor(rail, menelaou, syntagma, night), syntagma, { now: night.seconds }));
        assert.match(morning, /<span class="way-strip" aria-hidden="true"><span class="way-strip-walk way-share-\d+"><\/span><span class="way-strip-ride /);
        // With a bus: walk, the M3, the walk out to the 040, the bus, the walk to the door
        const korydallos = { lat: 37.9775, lng: 23.6522, title: 'Οδός 1', exact: null };
        const way = busOptions(city, korydallos, menelaou, NOW).find(o => o.rides.map(ride => ride.line).join() === 'M3,040');
        const withBus = String(drawTrip(network, { options: [way], walk: { minutes: 99, meters: 9_000 }, walkFirst: false, longWalk: false }, menelaou));
        assert.deepEqual(strips(withBus)[0].parts, ['walk', 'strip-m3', 'walk', 'way-strip-bus', 'walk']);
        // A suburban train in its line's colour
        const train = busOptions(withTrains, athensStation, airportStation, NOW).find(o => o.rides.some(ride => ride.mode === 'suburban'));
        const byTrain = String(drawTrip(network, { options: [train], walk: { minutes: 99, meters: 9_000 }, walkFirst: false, longWalk: false }, airportStation));
        assert.ok(strips(byTrain)[0].parts.includes('strip-a1'));
    });

    test(`${lang}: a way by suburban railway: its pill, its time from the timetable, where it goes, and nothing under it of where its times are from`, () => {
        const way = busOptions(withTrains, athensStation, airportStation, NOW).find(o => o.rides.some(ride => ride.mode === 'suburban'));
        assert.ok(way, 'the search found the train');
        const trip = doorToDoor(network, athensStation, airportStation, NOW, { buses: [way] });
        const view = String(drawTrip(network, { ...trip, options: [way] }, airportStation));
        check(view);
        const ride = way.rides.find(one => one.mode === 'suburban');
        assert.ok(view.includes('<span class="line-pill pill-m line-a1">A1</span>'));
        // From the timetable, as the metro's: no "~"
        assert.ok(view.includes(leaves(clock(ride.boards))));
        assert.ok(view.includes(s['trip.towards'].replace('{end}', lang === 'el' ? 'Αεροδρόμιο' : 'Airport')));
        assert.equal(view.includes('railway.gov.gr'), false, 'credited on the About page, not under the answer');
        assert.ok(nothingUnder(view), 'nothing under the answer');
        // The Airport is outside OASA's ticket: it needs the airport ticket, with its prices, not Hellenic Train's
        assert.ok(view.includes(s['subway.airport-ticket'].replace(/'/g, '&#39;')));
        assert.match(s['subway.airport-ticket'], /€\d.+€\d/, 'its prices filled in');
        assert.ok(!view.includes(s['subway.train-ticket'].split('{station}')[0].replace(/'/g, '&#39;')));
    });

    test(`${lang}: a change on foot to the suburban railway says what the way needs, and a train only within OASA's ticket says nothing of tickets`, () => {
        const megara = { lat: 38.0501, lng: 23.70, title: 'Μέγαρα', exact: null };
        const [way] = busOptions(changing, { lat: 37.9701, lng: 23.70 }, megara, { weekday: 3, seconds: 35_900 });
        assert.deepEqual(way.rides.map(ride => [ride.line, ride.walkNote]), [['040', null], ['A4', { el: 'Απέναντι, χωρίς σήμανση', en: 'Across the road, with no signs' }]]);
        const view = String(drawTrip(network, { options: [way], walk: { meters: 9000, minutes: 112 }, walkFirst: false, longWalk: false }, megara));
        check(view);
        const walk = view.slice(view.indexOf(s['trip.walk-to'].replace('{place}', lang === 'el' ? 'Αθήνα' : 'Athens')));
        assert.ok(walk.indexOf(lang === 'el' ? 'Απέναντι, χωρίς σήμανση' : 'Across the road, with no signs') < walk.indexOf('line-a4'), 'on the walk, before the train');
        const hellenic = format(s['subway.train-ticket'], { station: lang === 'el' ? 'Μέγαρα' : 'Megara' }).replace(/'/g, '&#39;');
        assert.ok(view.includes(hellenic));
        assert.ok(!view.includes(s['subway.airport-ticket'].replace(/'/g, '&#39;')), 'Megara isn\'t the Airport');
        // Within the ticket, nothing
        const inside = structuredClone(way);
        delete inside.rides[1].alight.oasaTicket;
        assert.equal(String(drawTrip(network, { options: [inside], walk: { meters: 9000, minutes: 112 }, walkFirst: false, longWalk: false }, megara)).includes(s['subway.train-ticket'].split('{station}')[0].replace(/'/g, '&#39;')), false);
    });

    test(`${lang}: a change between stations on the same platforms is a step that says so, on a walk's rail, with no walk, timed as a change at one station`, () => {
        const pallini = { ...at('pallini'), title: 'Παλλήνη', exact: null };
        const [way] = busOptions(sharing, pallini, airportStation, { weekday: 3, seconds: 35_900 });
        // Off the M3 at 10:10: the 10:11 is missed, the 10:14 caught
        assert.deepEqual(way.rides.map(ride => [ride.line, ride.boards, ride.walkBefore]), [['M3', 36_000, null], ['A1', 36_840, null]]);
        const view = String(drawTrip(network, { options: [way], walk: { meters: 9000, minutes: 112 }, walkFirst: false, longWalk: false }, airportStation));
        check(view);
        const same = `<li class="trip-step trip-walk"><span class="trip-step-when"></span><div class="trip-step-what"><div>${s['subway.same-platform']}</div></div></li>`;
        assert.equal(view.split(same).length - 1, 1, 'one step');
        assert.ok(view.indexOf('line-m3') < view.indexOf(same) && view.indexOf(same) < view.indexOf('line-a1'), 'between the rides');
        assert.ok(!view.includes(format(s['trip.walk-to'], { place: lang === 'el' ? 'Κορωπί' : 'Koropi' })), 'no walk');
        // A way of the metro's (plan.js): the M3 to Paiania-Kantza, then the A2 back, as the Subway page's
        const station = id => ({ ...at(id), station: id, title: id, exact: null });
        const kifisias = { lat: 38.03822, lng: 23.80271, station: 'kifisias', title: 'Κηφισίας', exact: null };
        const trip = doorToDoor(railway, station('agia-marina'), kifisias, NOW);
        const plan = planTrip(railway, 'agia-marina', 'kifisias', { ...NOW, seconds: 12 * 3600 }).plans.find(p => p.legs.map(leg => leg.to).join() === 'paiania-kantza,kifisias');
        assert.ok(plan);
        const metro = String(drawTrip(railway, { ...trip, options: [{ ...trip.options[0], plan }] }, kifisias));
        check(metro);
        assert.equal(metro.split(same).length - 1, 1);
        assert.ok(metro.indexOf('line-m3') < metro.indexOf(same) && metro.indexOf(same) < metro.indexOf('line-a2'));
        assert.doesNotMatch(metro, />\s*0\s*</);
    });

    test(`${lang}: when the suburban railway has no times for today, an error above the answer says it's left out`, () => {
        const view = String(drawTrip(network, doorToDoor(network, menelaou, syntagma, NOW), syntagma, { noTrains: true }));
        check(view);
        assert.deepEqual(notices(view), [{ tone: 'danger', icon: 'error', text: s['trip.no-trains-today'] }]);
        assert.ok(view.indexOf('notice-danger') < view.indexOf('trip-card'), 'above the answer');
        assert.ok(nothingUnder(view), 'nothing under the answer');
        assert.deepEqual(notices(drawTrip(network, doorToDoor(network, menelaou, syntagma, NOW), syntagma)), []);
    });

    test(`${lang}: without the buses' times, an error says the trip is by metro and tram`, () => {
        const view = String(drawTrip(network, doorToDoor(network, menelaou, syntagma, NOW), syntagma, { noBuses: true }));
        check(view);
        assert.deepEqual(notices(view), [{ tone: 'danger', icon: 'error', text: s['trip.buses-error'] }]);
    });

    test(`${lang}: without the searches, with a newer Wayhop waiting, it says to close it and open it again, not that the times failed`, () => {
        const view = String(drawTrip(network, doorToDoor(network, menelaou, syntagma, NOW), syntagma, { noBuses: 'updated' }));
        check(view);
        assert.deepEqual(notices(view), [{ tone: 'info', icon: 'bus', text: s['trip.updated'] }], 'how to read it, about the buses');
    });

    test(`${lang}: to an address, the last walk is there too`, () => {
        const trip = doorToDoor(rail, syntagma, menelaou, NOW);
        const view = String(drawTrip(rail, trip, menelaou));
        check(view);
        assert.ok(view.includes('Μενελάου 25'));
    });

    test(`${lang}: close enough to walk`, () => {
        const near = { lat: syntagma.lat + 0.002, lng: syntagma.lng };
        const view = String(drawTrip(rail, doorToDoor(rail, near, syntagma, NOW), syntagma));
        check(view);
        assert.ok(view.indexOf(s['trip.walk-quicker']) < view.indexOf(s['trip.other-ways']) || !view.includes(s['trip.other-ways']));
    });

    test(`${lang}: a long walk says so, and points to the buses nearby`, () => {
        const far = { lat: 37.97805, lng: 23.62674 };
        const view = String(drawTrip(rail, doorToDoor(rail, far, syntagma, NOW), syntagma));
        check(view);
        assert.ok(view.includes(s['trip.look-for-buses']));
    });

    test(`${lang}: after the last train it says so, with the morning's times`, () => {
        const trip = doorToDoor(rail, menelaou, syntagma, { ...NOW, seconds: 2.5 * 3600 });
        const view = String(drawTrip(rail, trip, syntagma));
        check(view);
        assert.ok(view.includes(s['trip.no-trains']));
        assert.equal(view.includes('trip-total'), false, 'no count of minutes until the morning');
    });

    test(`${lang}: a timetable that has ended is said in one closed line, the rest when it's opened`, () => {
        const trip = doorToDoor(rail, menelaou, syntagma, NOW);
        const closed = String(drawTrip(rail, trip, syntagma, { expired: true }));
        check(closed);
        assert.match(closed, /<details class="notice notice-warn closable-notice timetable-notice mb-3">/);
        assert.ok(closed.includes(`<span class="closable-summary">${s['trip.timetable-ended']}</span>`), 'its first line');
        assert.ok(closed.includes(s['trip.timetable-ended-more']), 'the rest, under it');
        // Opened on the page (timetableOpen()): drawn open
        assert.match(String(drawTrip(rail, trip, syntagma, { expired: true, timetableOpen: true })), /<details class="notice notice-warn closable-notice timetable-notice mb-3" open>/);
        assert.doesNotMatch(String(drawTrip(rail, trip, syntagma)), /timetable-notice/);
    });
    // ── The step-free notice (DESIGN.md, the Guide's T12) ──
    const named = id => localName(network.stations[id].name, lang);
    const lifts = (stations, unavailable = false) => ({ stations, unavailable });
    const liftError = { tone: 'danger', icon: 'error', text: s['lifts.unavailable'] };

    test(`${lang}: by metro, the step-free notice above the answer for every station its ways use, after its messages`, () => {
        // Each way: M1 to Monastiraki, then M3 to Syntagma
        const trip = doorToDoor(rail, menelaou, syntagma, NOW);
        assert.ok(trip.options.every(o => o.plan.legs.map(leg => leg.to).join() === 'monastiraki,syntagma'));
        const view = String(drawTrip(rail, trip, syntagma, { expired: true, lifts: lifts({ monastiraki: { status: 'partial', out: ['Προς Πειραιά'] } }) }));
        check(view);
        assert.match(view, /<details class="notice notice-info closable-notice lift-notice mb-3" open>/);
        assert.ok(view.includes(`${format(s['lifts.summary'], { stations: named('monastiraki') })}<`), 'named in its first line');
        assert.ok(view.indexOf(s['trip.timetable-ended']) < view.indexOf('lift-notice') && view.indexOf('lift-notice') < view.indexOf('trip-card'), 'after the messages, above the answer');
        assert.ok(nothingUnder(view), 'nothing under the answer');
        // Closed before (liftsOpen()): drawn closed
        assert.match(String(drawTrip(rail, trip, syntagma, { lifts: lifts({ syntagma: { status: 'closed', out: [] } }), liftsOpen: false })), /<details class="notice notice-warn closable-notice lift-notice mb-3">/);
        // A platform with steps only where the ways board: a warning, and that lifts can stop working
        const steps = structuredClone(rail);
        steps.lines.M3.directions.doukissis.stops.find(stop => stop.station === 'monastiraki').stepFree = 'no';
        const gap = String(drawTrip(steps, doorToDoor(steps, menelaou, syntagma, NOW), syntagma, { lifts: lifts({}) }));
        assert.match(gap, /notice-warn closable-notice lift-notice/);
        assert.ok(spoken(gap).includes(format(s['lifts.no-step-free'], { station: named('monastiraki'), toward: named('airport') })));
        // Their lifts all working: nothing
        assert.doesNotMatch(String(drawTrip(rail, trip, syntagma, { lifts: lifts({ kerameikos: { status: 'closed', out: [] } }) })), /lift-/);
    });

    test(`${lang}: followed, the step-free notice is the way followed's, and each other way it would name is marked at the end of its heading (decision 93)`, () => {
        // Each way: M1 to Monastiraki, then M3 to Syntagma
        const trip = doorToDoor(rail, menelaou, syntagma, NOW);
        assert.ok(trip.options.length > 1);
        const [, ...others] = trip.options;
        const at = (station, status) => lifts({ [station]: { status, out: [] } });
        const followed = String(drawTrip(rail, trip, syntagma, { lifts: at('monastiraki', 'partial'), following: { kind: 'walk', ride: 0 } }));
        check(followed);
        assert.match(followed, /notice-info closable-notice lift-notice/, 'the way followed uses Monastiraki');
        assert.equal(followed.match(/trip-step-free trip-step-free-info/g)?.length, others.length, 'each other way marked');
        assert.ok(spoken(followed).includes(`, ${format(s['lifts.summary'], { stations: named('monastiraki') })}`), 'said with its way');
        assert.equal(String(drawTrip(rail, trip, syntagma, { lifts: at('monastiraki', 'closed'), following: { kind: 'walk', ride: 0 } })).match(/trip-step-free-warn/g)?.length, others.length);
        // Not followed: the notice of every way, none marked
        assert.doesNotMatch(String(drawTrip(rail, trip, syntagma, { lifts: at('monastiraki', 'partial') })), /trip-step-free/);
        // A station on the others only: no notice, only their marks
        const mine = { ...trip, options: [trip.options[0], { ...others[0], plan: { ...others[0].plan, legs: others[0].plan.legs.map(leg => ({ ...leg, to: leg.to === 'monastiraki' ? 'omonia' : leg.to, from: leg.from === 'monastiraki' ? 'omonia' : leg.from })) } }] };
        const only = String(drawTrip(rail, mine, syntagma, { lifts: at('omonia', 'closed'), following: { kind: 'walk', ride: 0 } }));
        assert.doesNotMatch(only, /lift-notice/);
        assert.match(only, /trip-step-free-warn/);
    });

    test(`${lang}: a way with a bus: the stations of its metro ride; by bus alone, nothing, even with no lift status`, () => {
        // By the 040 alone, then two ways by bus and M2 from Syggrou-Fix
        const trip = doorToDoor(network, menelaou, syntagma, NOW, { buses: busOptions(city, menelaou, syntagma, NOW) });
        const [byBus] = trip.options;
        assert.ok(byBus.city && byBus.rides.every(ride => !ride.board.station));
        const withMetro = trip.options.find(o => o.rides?.some(ride => ride.mode === 'metro'));
        assert.equal(withMetro.rides.find(ride => ride.mode === 'metro').dir, 'anthoupoli', 'a metro ride knows its direction');
        const view = String(drawTrip(network, trip, syntagma, { lifts: lifts({ 'syggrou-fix': { status: 'closed', out: ['Εξωτερικός'] } }, true) }));
        check(view);
        assert.deepEqual(notices(view), [liftError]);
        assert.ok(view.includes(`${format(s['lifts.summary'], { stations: named('syggrou-fix') })}<`));
        assert.ok(view.indexOf('lift-error') < view.indexOf('lift-notice'), 'the error first, what\'s known under it');
        // For a screen reader, after the trip's summary
        assert.equal(r.stepFreeSummary(network, trip.options, lifts({ 'syggrou-fix': { status: 'closed', out: [] } }, true)),
            `${s['lifts.unavailable']} ${format(s['lifts.closed'], { station: named('syggrou-fix') })}`);
        const busOnly = { ...trip, options: [byBus] };
        assert.doesNotMatch(String(drawTrip(network, busOnly, syntagma, { lifts: lifts({}, true) })), /lift-/);
        assert.equal(r.stepFreeSummary(network, busOnly.options, lifts({}, true)), '');
        // A suburban train's stations have no lift status
        const byTrain = busOptions(withTrains, athensStation, airportStation, NOW).find(o => o.rides.every(ride => ride.mode === 'suburban'));
        assert.doesNotMatch(String(drawTrip(network, { options: [byTrain], walk: { meters: 9000, minutes: 112 }, walkFirst: false, longWalk: false }, airportStation, { lifts: lifts({}, true) })), /lift-/);
    });
}
