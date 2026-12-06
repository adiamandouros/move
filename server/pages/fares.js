// The Info page's ticket and pass prices (tools/info/page.hbs), from the info
// tool's data.json "fares", so each price is typed once: the tables, the text
// and how many trips make a pass pay off all come from there.
//   single, day, fiveDays, tourist   { price, reduced? }   one ticket
//   airport   { price, return, days }                     the airport ticket: one way, return, its days
//   packs     [{ trips, price, reduced }]                  packs of 90-minute tickets
//   passes    [{ days, price, reduced, withAirport }]      the same pass including the airport
// becomes, for the page in `lang`:
//   single, day, fiveDays, tourist   { price: '€1.20', reduced: '€0.50' | '-' }
//   airport   { price: '€9', return: '€16', days: 30 }
//   packs     { price: '€2.30 / €5.70 / €12.00', reduced: '€1.00 / …' }
//   passes    [{ days, price, reduced, trips, reducedTrips }]
//   withAirport  '€45 / €129 / …'
// trips: how many 90-minute tickets (or bank card taps) cost at least as much
// as the pass, at the full and the reduced fare: from there, the pass pays off.
//
// The airport ticket is also said where the Airport is, the station pages
// and the planners' rides to or from it (Airport · ticket): a string names
// its prices as {airportFare}, {airportReturn} and {airportDays}, filled in
// wherever a page's strings are put together (i18n.js pageStrings), so
// they're typed only here too.

/**
 * @typedef {{ price: number, reduced?: number }} Ticket
 * @typedef {{ single: { price: number, reduced: number }, day: Ticket, fiveDays: Ticket, tourist: Ticket,
 *   airport: { price: number, return: number, days: number },
 *   packs: { trips: number, price: number, reduced: number }[],
 *   passes: { days: number, price: number, reduced: number, withAirport: number }[] }} Fares
 */

/**
 * A price as each language writes it: €1.20, €1,20; `cents` false drops ".00"
 * @param {number} amount @param {string} lang
 */
export function euro(amount, lang, cents = true) {
    const text = cents || !Number.isInteger(amount) ? amount.toFixed(2) : String(amount);
    return `€${lang === 'el' ? text.replace('.', ',') : text}`;
}

// The fewest trips at `fare` that cost at least `price` (in cents, so 27 / 1.20 isn't 22.4999…)
/** @param {number} price @param {number} fare */
export function tripsFor(price, fare) {
    return Math.ceil(Math.round(price * 100) / Math.round(fare * 100));
}

/** @param {Fares} fares data.json "fares" @param {string} lang */
export function fares(fares, lang) {
    /** @param {Ticket} ticket */
    const one = ({ price, reduced }) => ({ price: euro(price, lang), reduced: reduced === undefined ? '-' : euro(reduced, lang) });
    /** @template {string} K @param {Record<K, number>[]} items @param {K} key */
    const list = (items, key, cents = true) => items.map(item => euro(item[key], lang, cents)).join(' / ');
    const { single } = fares;
    return {
        single: one(single),
        day: one(fares.day),
        fiveDays: one(fares.fiveDays),
        tourist: one(fares.tourist),
        airport: airportTicket(fares, lang),
        packs: { price: list(fares.packs, 'price'), reduced: list(fares.packs, 'reduced') },
        passes: fares.passes.map(pass => ({
            days: pass.days,
            price: euro(pass.price, lang),
            reduced: euro(pass.reduced, lang),
            trips: tripsFor(pass.price, single.price),
            reducedTrips: tripsFor(pass.reduced, single.reduced),
        })),
        withAirport: list(fares.passes, 'withAirport', false),
    };
}

/** @param {Fares} fares @param {string} lang */
const airportTicket = ({ airport }, lang) => ({ price: euro(airport.price, lang, false), return: euro(airport.return, lang, false), days: airport.days });

/**
 * The prices a string may name, in `lang`: { airportFare: '€9', airportReturn: '€16', airportDays: 30 }
 * @param {Fares} fares @param {string} lang
 */
export function fareValues(fares, lang) {
    const airport = airportTicket(fares, lang);
    return { airportFare: airport.price, airportReturn: airport.return, airportDays: airport.days };
}
