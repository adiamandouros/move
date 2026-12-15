// The kinds of day timetables have: a weekday, a Saturday, or a Sunday or a
// Greek public holiday, when buses and trains run as on a Sunday. For the
// browser (riders' times, a bus line's page) and the server (the bus line
// pages) alike, so it imports nothing.

/** @typedef {'weekday' | 'saturday' | 'sunday'} DayKind */

// The days of the week from Monday (0: Sunday): the order a bus line's own
// days are in (bus-schedules.json, decision 99)
export const FROM_MONDAY = [1, 2, 3, 4, 5, 6, 0];

/**
 * The kind of day `date` (Athens, YYYY-MM-DD) is
 * @param {string} date @param {number} weekday 0 = Sunday
 * @returns {DayKind}
 */
export function dayType(date, weekday) {
    if (weekday === 0 || holidays(+date.slice(0, 4)).has(date.slice(5))) return 'sunday';
    return weekday === 6 ? 'saturday' : 'weekday';
}

/**
 * Greece's public holidays in `year`, as MM-DD: the fixed ones, and those
 * that move with Orthodox Easter (Clean Monday, Good Friday, Easter Monday,
 * Whit Monday)
 * @param {number} year @returns {Set<string>}
 */
export function holidays(year) {
    // Orthodox Easter by the Julian calendar (Meeus), 13 days on to the Gregorian (1900–2099)
    const d = (19 * (year % 19) + 15) % 30;
    const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
    const julian = Date.UTC(year, Math.floor((d + e + 114) / 31) - 1, ((d + e + 114) % 31) + 1);
    const easter = julian + 13 * 86_400_000;
    /** @param {number} days */
    const moved = days => new Date(easter + days * 86_400_000).toISOString().slice(5, 10);
    return new Set(['01-01', '01-06', '03-25', '05-01', '08-15', '10-28', '12-25', '12-26', moved(-48), moved(-2), moved(1), moved(50)]);
}
