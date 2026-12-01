import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { ACCUSATIVE, SAME_AFTER, accusative } from '../public/js/core/greek.js';
import { format, formatHtml, heardAfter, html } from '../public/js/core/html.js';

// Greek names after a preposition (public/js/core/greek.js): "προς Πειραιά",
// never "προς Πειραιάς", wherever a string puts a name after προς, από, ως,
// σε or για

const read = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

// Every Greek name a station, stop or direction has in the curated data
function curatedNames() {
    const names = new Set();
    for (const file of ['stations', 'suburban', 'tram', 'lines']) {
        JSON.stringify(read(`data/curated/${file}.json`), (key, value) => {
            if ((key === 'name' || key === 'toward') && typeof value?.el === 'string') names.add(value.el);
            return value;
        });
    }
    return [...names];
}

test('every station, stop and direction ending in ς is listed: as it changes after a preposition, or as reading the same', () => {
    const names = curatedNames();
    assert.ok(names.includes('Πειραιάς') && names.includes('Άγιος Αντώνιος') && names.length > 100, 'the names are read');
    const listed = new Set([...Object.keys(ACCUSATIVE), ...SAME_AFTER]);
    assert.deepEqual(names.filter(name => /ς$/.test(name) && !listed.has(name)), []);
    // Nothing listed both ways, nor listed for a name no longer in the data
    assert.deepEqual(SAME_AFTER.filter(name => Object.hasOwn(ACCUSATIVE, name)), []);
    assert.deepEqual([...listed].filter(name => !names.includes(name)), []);
});

test('a name as Greek says it after a preposition: a masculine one loses its ς, others stay as they are', () => {
    assert.equal(accusative('Πειραιάς'), 'Πειραιά');
    assert.equal(accusative('Νέος Κόσμος'), 'Νέο Κόσμο');
    assert.equal(accusative('Σταθμός Λαρίσσης'), 'Σταθμό Λαρίσσης');
    for (const same of ['Κηφισιά', 'Δουκίσσης Πλακεντίας', 'Δουκίσσης / Αεροδρόμιο', 'Ακτή Ποσειδώνος', 'Piraeus', '']) {
        assert.equal(accusative(same), same);
    }
    // A note in brackets after the name, and each name of a list
    assert.equal(accusative('Πειραιάς (Προαστιακός)'), 'Πειραιά (Προαστιακός)');
    assert.equal(accusative('Πειραιάς, Κηφισιά, Άγιος Αντώνιος'), 'Πειραιά, Κηφισιά, Άγιο Αντώνιο');
});

test('a name filled in right after a Greek preposition goes in as Greek says it there', () => {
    assert.equal(format('προς {toward}', { toward: 'Πειραιάς' }), 'προς Πειραιά');
    assert.equal(format('Πρώτα και τελευταία δρομολόγια από {name} προς {toward}', { name: 'Πειραιάς', toward: 'Κηφισιά' }),
        'Πρώτα και τελευταία δρομολόγια από Πειραιά προς Κηφισιά');
    for (const [text, said] of [['Προς {x}:', 'Προς Άγιο Αντώνιο:'], ['Μόνο έως {x}', 'Μόνο έως Άγιο Αντώνιο'], ['Περπάτημα ως {x}', 'Περπάτημα ως Άγιο Αντώνιο'],
        ['Σε {x}:', 'Σε Άγιο Αντώνιο:'], ['Οδηγίες πεζή για {x}', 'Οδηγίες πεζή για Άγιο Αντώνιο'], ['μέχρι {x}', 'μέχρι Άγιο Αντώνιο']]) {
        assert.equal(format(text, { x: 'Άγιος Αντώνιος' }), said);
    }
    // Anywhere else, and in English, as it is
    assert.equal(format('{station}: στην αποβάθρα', { station: 'Πειραιάς' }), 'Πειραιάς: στην αποβάθρα');
    assert.equal(format('Ο {x}', { x: 'Πειραιάς' }), 'Ο Πειραιάς');
    assert.equal(format('Πάτησε {x}', { x: 'Πειραιάς' }), 'Πάτησε Πειραιάς'); // a word ending in σε
    assert.equal(format('toward {toward}', { toward: 'Piraeus' }), 'toward Piraeus');
    assert.equal(format('προς {count}', { count: 3 }), 'προς 3');
    assert.equal(format('προς {missing}', {}), 'προς {missing}');
});

test('formatHtml too, with a piece built with html`` left as it is', () => {
    assert.equal(String(formatHtml('{station}: στην αποβάθρα προς {toward} φτάνετε μόνο με σκαλοπάτια.', { station: html`<strong>Πειραιάς</strong>`, toward: 'Πειραιάς' })),
        '<strong>Πειραιάς</strong>: στην αποβάθρα προς Πειραιά φτάνετε μόνο με σκαλοπάτια.');
    assert.equal(String(formatHtml('προς {x}', { x: html`<b>Πειραιάς</b>` })), 'προς <b>Πειραιάς</b>');
});

test('a sign after words only screen readers hear: they hear the name as said after them, the sign hidden from them only where that differs', () => {
    const sign = html`<span class="station-sign">Πειραιάς</span>`;
    assert.equal(String(heardAfter('προς', 'Πειραιάς', sign)),
        '<span class="sr-only">προς Πειραιά</span><span aria-hidden="true"><span class="station-sign">Πειραιάς</span></span>');
    assert.equal(String(heardAfter('προς', 'Κηφισιά', html`<span class="station-sign">Κηφισιά</span>`)),
        '<span class="sr-only">προς </span><span class="station-sign">Κηφισιά</span>');
    assert.equal(String(heardAfter('toward', 'Piraeus', 'Piraeus')), '<span class="sr-only">toward </span>Piraeus');
});
