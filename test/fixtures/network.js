// A fake of OASA's live API, answering the calls the data build makes for the
// bus network (server/data/oasa-network.js), as OASA writes its answers:
//   - the 040 (code 938): `stops` stops there (route 3922), back (3923), and a
//     night variant there (3924, "[22:00-06:00]", fewer stops)
//   - the Α10: its own code (1020: both ways, both "[ΠΡΟΣΩΡΙΝΗ ΛΟΓΩ ΕΡΓΩΝ]")
//     and a short working's (1446: one route)
//   - the 830 (1648): circular, one route, with a stop whose code the live
//     times can't use ("-2"), and no English route name
//   - line 999: no routes today (OASA answers null)
// webGetStops answers in reverse, as only RouteStopOrder says the order.
// And their schedules (server/data/oasa-schedules.js), as OASA writes them:
//   - webGetLinesWithMLInfo: every line code's master line but the 999's
//   - getScheduleDaysMasterline: the 040 a weekday (54), Saturday (59) and
//     Sunday (60), the Α10 a weekday and Sunday, its short working and the
//     830 weekdays, the 999 none (null)
//   - getSchedLines: each round of a bus there and back in both lists, see
//     SCHEDULES below
//   - getDailySchedule: today's, of day type oasa.today(code) ('54' first)
//   oasa.request(act, p1)  → like server/oasa/client.js's request()
//   oasa.calls             → every [act, p1] asked
//   oasa.divert(n): the 040 is diverted, as OASA does it: new routes (6100
//     there, 6101 back) with n stops each, and no night variant
//   oasa.down(true|false), oasa.broken(true|false) (an error message instead of a list)
//   oasa.fail(act, p1, { times, message }): that request fails `times` times
//     (every time by default) with `message`, as the client reports it
export function fakeOasa({ stops = 1000 } = {}) {
    const size = stops;
    let today = '54';
    let isDown = false;
    let isBroken = false;
    const failing = new Map();
    const calls = [];
    const stop = (i, order) => ({
        StopCode: String(10000 + i), StopID: String(10000 + i), StopDescr: `ΣΤΑΣΗ  ${i}`, StopDescrEng: `STOP ${i}`,
        StopLat: (37.9 + i * 1e-4).toFixed(7), StopLng: '23.7000000', RouteStopOrder: String(order),
    });
    const along = codes => codes.map((i, n) => stop(i, n + 1)).reverse();
    const all = () => Array.from({ length: size }, (_, i) => i);
    const route = (RouteCode, LineCode, RouteType, RouteDescr, RouteDescrEng) => ({ RouteCode, LineCode, RouteType, RouteDescr, RouteDescrEng, RouteDistance: '1000' });

    const lines = [
        { LineCode: '938', LineID: '040', LineDescr: 'ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ', LineDescrEng: 'PEIRAIAS - SYNTAGMA' },
        { LineCode: '1020', LineID: 'Α10', LineDescr: 'ΣΤΑΘΜΟΣ ΛΑΡΙΣΗΣ - ΑΧΑΡΝΑΙ', LineDescrEng: 'ST. LARISIS - ACHARNAI' },
        { LineCode: '1446', LineID: 'Α10', LineDescr: 'ΣΤΑΘΜΟΣ ΛΑΡΙΣΗΣ - ΑΧΑΡΝΑΙ (ΑΠΟ ΣΤΑΣΗ ΚΑΡΑΒΟΣ)', LineDescrEng: 'ST. LARISIS - ACHARNAI (FROM KARABOS)' },
        { LineCode: '1648', LineID: '830', LineDescr: 'ΑΓ. ΒΑΡΒΑΡΑ - ΣΤ. ΚΟΡΥΔΑΛΛΟΣ (ΚΥΚΛΙΚΗ)', LineDescrEng: 'AG. VARVARA - ST. KORYDALLOS' },
        { LineCode: '999', LineID: '999', LineDescr: 'ΚΑΜΙΑ ΔΙΑΔΡΟΜΗ', LineDescrEng: 'NO ROUTE' },
    ];
    const routes = {
        938: [
            route('3922', '938', '1', 'ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ', 'PEIRAIAS - SYNTAGMA'),
            route('3923', '938', '2', 'ΣΥΝΤΑΓΜΑ - ΠΕΙΡΑΙΑΣ', 'SYNTAGMA - PEIRAIAS'),
            route('3924', '938', '1', 'ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ [22:00-06:00]', 'PEIRAIAS - SYNTAGMA [22:00-06:00]'),
        ],
        1020: [
            route('6051', '1020', '2', 'ΑΧΑΡΝΑΙ - ΣΤ. ΛΑΡΙΣΗΣ [ΠΡΟΣΩΡΙΝΗ ΛΟΓΩ ΕΡΓΩΝ]', 'ACHARNAI - ST. LARISIS [TEMPORARY DETOUR DUE TO ROADWORKS]'),
            route('6052', '1020', '1', 'ΣΤ. ΛΑΡΙΣΗΣ - ΑΧΑΡΝΑΙ [ΠΡΟΣΩΡΙΝΗ ΛΟΓΩ ΕΡΓΩΝ]', 'ST. LARISIS - ACHARNAI [TEMPORARY DETOUR DUE TO ROADWORKS]'),
        ],
        1446: [route('3690', '1446', '2', 'ΑΧΑΡΝΑΙ - ΣΤ. ΛΑΡΙΣΗΣ [ΑΠΟ ΣΤΑΣΗ ΚΑΡΑΒΟΣ]', 'ACHARNAI - ST. LARISIS [FROM KARABOS STOP]')],
        1648: [route('6038', '1648', '1', 'ΑΓ. ΒΑΡΒΑΡΑ - ΣΤ. ΚΟΡΥΔΑΛΛΟΣ', null)],
        999: null,
    };
    const routeStops = {
        3922: () => along(all()),
        3923: () => along(all().reverse()),
        3924: () => along([0, 2, size - 1]),
        6051: () => along([5, 6, 7]),
        6052: () => along([7, 6, 5]),
        3690: () => along([6, 7, 8]),
        6038: () => [...along([8, 9, 8]), { ...stop(9, 4), StopCode: '-2', StopDescr: 'ΓΡΑΜΜΑΤΙΚΟ' }],
    };

    return {
        calls,
        divert(n) {
            const range = Array.from({ length: n }, (_, i) => i);
            routes[938] = [route('6100', '938', '1', 'ΠΕΙΡΑΙΑΣ - ΣΥΝΤΑΓΜΑ [ΠΡΟΣΩΡΙΝΗ ΛΟΓΩ ΕΡΓΩΝ]', 'PEIRAIAS - SYNTAGMA [TEMPORARY]'), route('6101', '938', '2', 'ΣΥΝΤΑΓΜΑ - ΠΕΙΡΑΙΑΣ [ΠΡΟΣΩΡΙΝΗ ΛΟΓΩ ΕΡΓΩΝ]', 'SYNTAGMA - PEIRAIAS [TEMPORARY]')];
            routeStops[6100] = () => along(range);
            routeStops[6101] = () => along([...range].reverse());
        },
        down: (value = true) => { isDown = value; },
        broken: (value = true) => { isBroken = value; },
        fail: (act, p1, { times = Infinity, message = 'HTTP 502' } = {}) => { failing.set(`${act} ${asked(p1)}`, { times, message }); },
        today: code => { today = code; },
        async request(act, p1) {
            calls.push([act, p1]);
            if (isDown) throw new Error('fake OASA: down');
            const failure = failing.get(`${act} ${asked(p1)}`);
            if (failure?.times > 0) {
                failure.times--;
                throw new Error(failure.message);
            }
            if (isBroken && act === 'webGetStops') return { error: 'Something went wrong' };
            if (act === 'webGetLines') return lines;
            if (act === 'webGetRoutes') return routes[p1] === undefined ? null : routes[p1];
            if (act === 'webGetStops') return routeStops[p1]?.() ?? null;
            if (act === 'webGetLinesWithMLInfo') return MASTERS.map(([line_code, ml_code, line_id]) => ({ ml_code, sdc_code: 54, line_code, line_id, line_descr: '', line_descr_eng: '', mld_master: 1 }));
            if (act === 'getScheduleDaysMasterline') return DAY_TYPES[p1]?.map(code => ({ ...DAYS[code], sdc_code: code, '': '0' })) ?? null;
            if (act === 'getSchedLines') return schedule(p1.p3, p1.p2);
            if (act === 'getDailySchedule') return { go: [{ line_id: '040', sdc_code: today }, { line_id: '040', sdc_code: today }], come: [{ line_id: '040', sdc_code: '54' }] };
            throw new Error(`fake OASA: no ${act}`);
        },
    };
}

// A request's parameters as fail() takes them: '938', or '107 54 938'
const asked = p1 => typeof p1 === 'string' ? p1 : Object.values(p1).join(' ');

// [line code, master line, number]: the 999 has none
const MASTERS = [[938, 107, '040'], [1020, 5, 'Α10'], [1446, 5, 'Α10'], [1648, 200, '830']];
const DAYS = {
    54: { sdc_descr: 'ΧΕΙΜΕΡΙΝΟ ΚΑΘΗΜΕΡΙΝΗ', sdc_descr_eng: 'WINTER DAILY' },
    59: { sdc_descr: 'ΧΕΙΜΕΡΙΝΟ ΣΑΒΒΑΤΟ', sdc_descr_eng: 'WINTER SATURDAY' },
    60: { sdc_descr: 'ΧΕΙΜΕΡΙΝO ΚΥΡΙΑΚΗ', sdc_descr_eng: 'WINTER SUNDAY' },
};
const DAY_TYPES = { 938: [54, 59, 60], 1020: [54, 60], 1446: [54], 1648: [54] };

// "1900-01-01 05:00:00" from minutes after midnight, "1900-01-02 …" past it
const at = minutes => minutes === null ? null : `1900-01-0${minutes >= 1440 ? 2 : 1} ${String(Math.floor(minutes % 1440 / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
// A bus's round: there at `there` (null: not), back at `back`, each a `ride` long
const round = (code, there, back, ride, line2 = code) => ({
    line_id: '', sde_code: '1', sdc_code: 54, sds_code: 1, sde_aa: 2,
    sde_line1: there === null ? null : Number(code), sde_kp1: 0, sde_start1: at(there), sde_end1: at(there === null ? null : there + ride),
    sde_line2: back === null ? null : Number(line2), sde_kp2: 0, sde_start2: at(back), sde_end2: at(back === null ? null : back + ride),
    sde_sort: 1, line_circle: '0', line_descr: '', line_descr_eng: '',
});
// The trips each day type has (SCHEDULES[code][day]): the 040 on a weekday
// every 30' from 05:00 to 00:30 (past midnight) there, 45' a ride, each bus
// back at once; one bus there only (back as the short working's, 1446), one
// back only; on Saturday every hour, on Sunday none (null). The others a few.
const every = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const SCHEDULES = {
    938: {
        54: () => [...every(300, 1470, 30).map(t => round(938, t, t + 45, 45)), round(938, 290, 335, 45, 1446), round(938, null, 310, 45)],
        59: () => every(300, 1440, 60).map(t => round(938, t, t + 45, 40)),
        60: () => null,
    },
    1020: { 54: () => every(360, 1320, 60).map(t => round(1020, t, t + 50, 50)), 60: () => [round(1020, 600, 650, 50)] },
    1446: { 54: () => [round(1446, null, 420, 30)] },
    1648: { 54: () => every(420, 1200, 120).map(t => round(1648, t, null, 35)) },
};
// Each round in both lists, as OASA's are
function schedule(code, day) {
    const rounds = SCHEDULES[code]?.[day]?.();
    if (rounds === undefined) throw new Error(`fake OASA: no schedule ${code} ${day}`);
    return rounds && { go: rounds, come: rounds.map(r => ({ ...r })) };
}
