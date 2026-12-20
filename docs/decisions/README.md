# Why Wayhop is built the way it is

One page for each decision the rest of Wayhop rests on: the situation it
answered, what was decided, what follows from it, and when to look at it
again. [ARCHITECTURE.md](../../ARCHITECTURE.md) says how the code works;
these pages say why.

A decision that changes gets a new page, and the old one says what replaced
it, so the reasons stay readable. A pull request that changes one of these
decisions, or makes one of the same weight, comes with its page.
`test/decisions.test.js` keeps every page in the same shape and listed here.

| # | Decision | Status |
|---|---|---|
| 1 | [No build step and no front-end framework](0001-no-build-step.md) | In force |
| 2 | [Pages rendered on the server; HTML only through views and `html```](0002-server-rendered-pages.md) | In force |
| 3 | [Every page in each language, rendered on the server](0003-languages.md) | In force |
| 4 | [One process and no database](0004-one-process-no-database.md) | In force |
| 5 | [Metro trips worked out in the browser](0005-trips-in-the-browser.md) | In force |
| 6 | [Offline: what is kept, and updates that never reload a page](0006-offline.md) | Replaced by 24 |
| 7 | [Our load on OASA and STASY: our own numbers, agreed before they change](0007-load-on-oasa.md) | Replaced by 21 |
| 8 | [Reaching OASA and STASY from a server abroad](0008-routes-and-relays.md) | Replaced by 27 |
| 9 | [Bus lines and stops from OASA's live service](0009-bus-network-from-live-api.md) | In force |
| 10 | [The metro timetable: the open data, held to STASY's](0010-metro-timetable.md) | In force |
| 11 | [Real data first; timetable times marked](0011-real-data-first.md) | In force |
| 12 | [Shared hosting, and what it rules out](0012-shared-hosting.md) | Replaced by 90 |
| 13 | [Accessibility is a requirement](0013-accessibility.md) | Replaced by 103 |
| 14 | [Tests with every change, and no flaky tests](0014-tests.md) | Replaced by 20 |
| 15 | [A Content-Security-Policy by hashes](0015-content-security-policy.md) | In force |
| 16 | [The station editor is never blocked](0016-station-editor.md) | In force |
| 17 | [Privacy: kept on the device, nothing about people on the server](0017-privacy.md) | Replaced by 19 |
| 18 | [The information is given as it is, and says so](0018-information-as-it-is.md) | In force |
| 19 | [Privacy: kept on the device; on the server, counts only](0019-privacy-counts-only.md) | Replaced by 84 |
| 20 | [Tests with every change, no flaky tests, and when each kind runs](0020-tests-and-when-they-run.md) | Replaced by 105 |
| 21 | [Our load on OASA and STASY, with the bus trip finder](0021-load-on-oasa-with-trips.md) | Replaced by 26 |
| 22 | [Address search from OpenStreetMap, built on GitHub](0022-address-search.md) | In force |
| 23 | [The trip page: door to door, beside Subway and Buses](0023-trip-page.md) | Replaced by 29 |
| 24 | [Offline, and opening at once with no signal](0024-opening-without-signal.md) | Replaced by 59 |
| 25 | [Trams in the subway planner](0025-trams-in-the-planner.md) | Replaced by 28 |
| 26 | [Our load on OASA and STASY, with the bus-pass collector](0026-bus-pass-collector.md) | Replaced by 34 |
| 27 | [Reaching OASA and STASY: direct first, now that OASA answers from abroad](0027-oasa-direct-first.md) | In force |
| 28 | [Trams in the subway planner, and the trip search behind it](0028-trip-search.md) | In force |
| 29 | [The trip page: door to door by metro and tram, beside Subway and Buses](0029-trip-page-tram.md) | Replaced by 31 |
| 30 | [The buses' timetable: OASA's last feed, on today's routes, with the rides we measure](0030-bus-timetable.md) | In force |
| 31 | [The trip page: by metro, tram and bus, the buses behind a switch for now](0031-trip-page-buses.md) | Replaced by 32 |
| 32 | [The trip page: by metro, tram and bus, searched in the background, the buses behind a switch for now](0032-trip-searches-in-the-background.md) | Replaced by 33 |
| 33 | [The trip page: the next half hour's answer in place of the answer for leaving now, the buses behind a switch for now](0033-trip-half-hour-answer.md) | Replaced by 35 |
| 34 | [Our load on OASA and STASY, with the Trip page's live times](0034-load-on-oasa-with-live-trips.md) | Replaced by 38 |
| 35 | [The trip page: OASA's live times on the way shown in full, the buses behind a switch for now](0035-trip-live-times.md) | Replaced by 36 |
| 36 | [The trip page: the quicker way on a decision, offered from OASA's live times, the buses behind a switch for now](0036-trip-quicker-way.md) | Replaced by 37 |
| 37 | [The trip page: one walking estimate, the straight line × 1.4, the buses behind a switch for now](0037-trip-one-walk.md) | Replaced by 39 |
| 38 | [Our load on OASA and STASY, with buses for everyone on the Trip page](0038-load-on-oasa-buses-for-everyone.md) | Replaced by 45 |
| 39 | [The trip page: buses for everyone, and the bus trip finder gone](0039-trip-buses-for-everyone.md) | Replaced by 46 |
| 40 | [The suburban railway on the trip page, from railway.gov.gr's timetable](0040-suburban-railway-timetable.md) | Replaced by 41 |
| 41 | [The suburban railway on the trip page and in the subway planner, from railway.gov.gr's timetable](0041-suburban-railway.md) | Replaced by 42 |
| 42 | [The suburban railway on the trip page and in the subway planner, from railway.gov.gr's timetable, with how late its trains run](0042-suburban-railway-live-times.md) | Replaced by 44 |
| 43 | [What an answer says around it: messages by what they mean, and nothing under it](0043-messages-and-nothing-under-the-answer.md) | In force |
| 44 | [The suburban railway on the trip page and in the subway planner, from railway.gov.gr's timetable, with how late its trains run, credited on the About page](0044-suburban-railway-credited-on-about.md) | Replaced by 47 |
| 45 | [Our load on OASA and STASY, with My location following on the Trip page](0045-load-on-oasa-my-location-follows.md) | Replaced by 50 |
| 46 | [The trip page: metro and tram rides as the subway planner's cards](0046-trip-rail-rides-as-cards.md) | Replaced by 48 |
| 47 | [The trip page: suburban rides as the subway planner's cards, a late train by when it leaves](0047-trip-suburban-cards.md) | In force |
| 48 | [The trip page: a last bus's stops as the Buses page's stop rows](0048-trip-bus-stops-as-buses-rows.md) | Replaced by 51 |
| 49 | [The trip page: the trip kept for the session, 12 hours at most](0049-trip-kept-for-the-session.md) | Replaced by 52 |
| 50 | [Our load on OASA and STASY, with the Trip page following the rider's ride](0050-trip-follows-the-ride.md) | Replaced by 53 |
| 51 | [The trip page: walks through a metro station's exits](0051-trip-walks-through-exits.md) | Replaced by 57 |
| 52 | [The trip page: the trip kept on the device for 3 hours](0052-trip-kept-on-the-device.md) | Replaced by 58 |
| 53 | [The trip page: a bus ride timed by OASA where it gets off, and its stops on the way](0053-trip-bus-ride-from-oasa.md) | Replaced by 60 |
| 54 | [The Info page: a map of the suburban railway in the city](0054-suburban-railway-map.md) | Replaced by 100 |
| 55 | [Station pages for the tram and the suburban railway: one page per network](0055-tram-and-suburban-station-pages.md) | Replaced by 101 |
| 56 | [The trip page: the last three places picked, kept on the device](0056-trip-recent-places.md) | In force |
| 57 | [The trip page: walks through a metro station's exits, OpenStreetMap's where no field trip has been](0057-osm-exits-until-field-trips.md) | Replaced by 68 |
| 58 | [The trip page: the ride followed kept with the trip](0058-trip-ride-kept.md) | In force |
| 59 | [The trip page opens with no signal, its answer from the saved copy](0059-trip-opens-without-signal.md) | In force |
| 60 | [The trip page follows the rider within 20 metres, or the fix's accuracy, and off the way at 100 by bus](0060-trip-follows-within-20-metres.md) | Replaced by 62 |
| 61 | [Every time counts down by itself, and is gone once past](0061-times-count-down.md) | In force |
| 62 | [The trip page: the other ways timed by OASA, each by its first bus](0062-other-ways-timed-by-oasa.md) | Replaced by 63 |
| 63 | [The trip page: the other ways follow the rider, from where they are](0063-other-ways-follow-the-rider.md) | Replaced by 72 |
| 64 | [The trip page: the other ways can be taken](0064-other-ways-can-be-taken.md) | In force |
| 65 | [One rule for answers that come too late](0065-one-rule-for-late-answers.md) | In force |
| 66 | [Stricter type checks, file by file, the count only going down](0066-strict-null-checks-step-by-step.md) | In force |
| 67 | [The trip page: followed onto whichever of "Any of these buses" is boarded](0067-trip-follows-any-of-these-buses.md) | Replaced by 91 |
| 68 | [The trip page: exits and metro stations as the signs riders follow](0068-trip-exits-and-stations-as-signs.md) | Replaced by 73 |
| 69 | [Following underground: a trace first, then rough fixes on rail, provisionally](0069-following-underground-rough-fixes.md) | In force |
| 70 | [The rest of the strict type check, file by file, written `any` counted](0070-strict-types-step-by-step.md) | In force |
| 71 | [Strikes from apergia.gr, in their words, in the disruption box](0071-strikes-from-apergia.md) | In force |
| 72 | [The trip page: a way quicker by OASA's live times comes first](0072-trip-first-way-by-live-times.md) | Replaced by 83 |
| 73 | [The trip page: a station that's two buildings, its exits by line](0073-trip-stations-of-two-buildings.md) | Replaced by 102 |
| 74 | [A warning that's the same every day is one closed line](0074-a-warning-the-same-every-day-is-one-line.md) | In force |
| 75 | [The car to ride in is the station sign's off-white](0075-the-car-to-ride-in-is-the-sign-off-white.md) | In force |
| 76 | [From and To are one block](0076-from-and-to-are-one-block.md) | In force |
| 77 | [Each way has its strip](0077-each-way-has-its-strip.md) | In force |
| 78 | [The way in full is a timeline](0078-the-way-in-full-is-a-timeline.md) | In force |
| 79 | [A bus stop is a line over its buses](0079-a-bus-stop-is-a-line-over-its-buses.md) | In force |
| 80 | [Bus plates a step darker](0080-bus-plates-a-step-darker.md) | In force |
| 81 | [Home is "Near you"](0081-home-is-near-you.md) | In force |
| 82 | [Motion shows what changed](0082-motion-shows-what-changed.md) | In force |
| 83 | [The trip page: on a ride, the other ways only when sooner, and where they leave it](0083-other-ways-on-a-ride-only-sooner.md) | Replaced by 91 |
| 84 | [Times measured by riders on the metro and the tram, in phases](0084-times-measured-by-riders.md) | In force |
| 85 | [The sitemap says the day each page last changed](0085-the-sitemap-says-when-pages-changed.md) | In force |
| 86 | [Bus line pages, timed by OASA's schedules](0086-bus-line-pages-from-oasa-schedules.md) | Replaced by 99 |
| 87 | [Buses not on their way yet, by the timetable](0087-buses-not-yet-on-their-way.md) | In force |
| 88 | [A place in a link to the Trip page](0088-a-place-in-a-link-to-the-trip-page.md) | In force |
| 89 | [A place shared from another app](0089-a-place-shared-from-another-app.md) | In force |
| 90 | [Shared hosting, with the app kept awake](0090-shared-hosting-awake.md) | In force |
| 91 | [The trip page knows the bus the rider is on, by the bus they move with](0091-the-bus-the-rider-moves-with.md) | Replaced by 92 |
| 92 | [The trip page follows the rider by speed, and off a tram or a bus only at a stop](0092-following-by-speed.md) | Replaced by 93 |
| 93 | [The trip page: the ways offered, and while followed, slower ones closed and the step-free notice the rider's own](0093-the-ways-offered.md) | Replaced by 94 |
| 94 | [The trip page follows the rider onto a tram or a bus only towards its next stop, and off it 500 m from all of it](0094-boarding-towards-the-next-stop.md) | Replaced by 95 |
| 95 | [The trip page: while followed, a slower way shown as its card, saying how much slower](0095-slower-ways-as-cards.md) | Replaced by 96 |
| 96 | [The trip page: near the end of service, the last chance to get there sooner first, "Leave by …"](0096-the-last-chance.md) | Replaced by 97 |
| 97 | [The trip page: a way picked that's gone said only while it matters, and not at all when it's from an earlier visit](0097-a-lost-pick-said-briefly.md) | Replaced by 98 |
| 98 | [The trip page: each way of the half hour timed on every departure, and a decision on the way only when it stays on the first way](0098-every-departure-timed.md) | In force |
| 99 | [Bus line pages, timed by OASA's schedules, on each line's own days](0099-each-bus-line-its-own-days.md) | In force |
| 100 | [The Info page's maps: a station opens its own page](0100-info-maps-open-station-pages.md) | In force |
| 101 | [Every tram stop step-free from the street](0101-tram-stops-step-free.md) | In force |
| 102 | [The trip page: exits with no sign said in words, and exits reached level or by a ramp](0102-exits-unsigned-and-level.md) | In force |
| 103 | [Accessibility is a requirement, and the live site is checked every night](0103-accessibility-checked-live-every-night.md) | In force |
| 104 | [The tools listed in one place, and the site's strings in one table](0104-tools-listed-strings-one-table.md) | In force |
| 105 | [Tests with every change, no flaky tests, and when each kind runs, the slow Node tests left to the pull request](0105-slow-node-tests-on-pull-requests.md) | In force |
