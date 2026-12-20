# How Wayhop fits together

A map of the code, for whoever works on it next. The [README](README.md)
covers setting it up and running it, and [docs/decisions/](docs/decisions/README.md)
why it's built this way, one page per decision: the links below that say
"decision 7" and so on.

Wayhop has no build step and no front-end framework
([decision 1](docs/decisions/0001-no-build-step.md)). The server renders
every page's HTML at startup and keeps it in memory (pages drawn from
`rail.json`, the station pages and the Info page's last trains, are drawn
again when it changes; [decision 2](docs/decisions/0002-server-rendered-pages.md));
each page then loads a few plain JavaScript modules for its live parts
(routes, bus arrivals, announcements, the map). It's one process with no
database ([decision 4](docs/decisions/0004-one-process-no-database.md)), on
shared hosting that shapes a few things below
([decision 90](docs/decisions/0090-shared-hosting-awake.md)).

```
browser ─► Express (server/app.js, started by server.js)
            ├─ pages ─────────────── server/pages/   every page, in English and Greek
            ├─ /api/arrivals ─────── server/oasa/    live bus times from OASA
            ├─ /api/bus-positions ── server/oasa/    where the buses of a few routes are, from OASA
            ├─ /api/announcements ── server/info/    OASA's and STASY's announcements, apergia.gr's strikes
            ├─ /api/lifts ────────── server/info/    metro lifts out of service, from STASY
            ├─ /api/trains ───────── server/railway/ how late the suburban trains run, from railway.gov.gr
            ├─ /api/rider-times ──── server/riders/  the times riders measured on the metro and the tram
            ├─ /data/*.json ──────── data/build/     timetables and stops, built by server/data/
            ├─ /admin ────────────── server/admin/   private station editor and diagnostics
            └─ files ─────────────── public/, tools/<id>/client/, /vendor (node_modules)
```

## Settings

[server/config.js](server/config.js) reads every setting from the
environment (`.env`, explained in `.env.example`) once, and checks it.
`loadConfig()` gives a frozen object: the public address, the contact email
and the User-Agent built from it, the admin password, the CSP mode, AdSense
and the relays. A setting that's given but can't be used is left off and
listed in its `problems`. `server.js` loads `.env`, logs the problems and
hands the config to `createApp`; everything else is passed what it needs.
So tests pass their own settings (`loadConfig({ SITE_URL: … })`) instead of
changing `process.env`, and `test/config.test.js` fails if any other server
file reads it. `/admin/diagnostics` lists the problems too.

`server/files.js` has the file helpers the caches and the data build share:
reading a JSON file, and writing a file through a temporary one and a rename.

## Pages

Every page exists twice: in English at its path (`/subway`) and in Greek
under `/el` (`/el/subway`). The server renders each one fully in its
language; the browser never translates anything
([decision 3](docs/decisions/0003-languages.md)).

Where each page comes from. [server/pages/registry.js](server/pages/registry.js)
lists them all and says where the rest are:

| Page | Defined in | Its content |
|---|---|---|
| Home, offline | `registry.js` | `server/views/home.hbs` (its own strings `home.json`, filled in by `/js/core/home.js`), `offline.hbs` |
| Trip, Subway, Buses, Info | `registry.js` (`TOOLS`) | `tools/<id>/page.hbs`, see [tools/README.md](tools/README.md) |
| About, Privacy, Terms of use, Contact | `registry.js` | `server/views/pages/<name>.<lang>.hbs`, one file per language |
| Metro stations, tram stops, suburban railway stations | `server/pages/stations.js` | `server/views/stations/*.hbs`, from `rail.json` and `trains.json` on request; the walks between networks from `station-changes.js`, "Buses here" from `bus-stops.json` (`bus-near.js`) |
| Bus lines (`/buses/040`) | `server/pages/bus-lines.js` | `server/views/buses/line.hbs` (its own strings `bus-lines.json`), from `bus-lines.json`, `bus-stops.json`, `bus-schedules.json`, `rail.json` and `trains.json` on request ([decision 99](docs/decisions/0099-each-bus-line-its-own-days.md), which replaced 86) |
| Not found (404) | `registry.js` (`NOT_FOUND`) | `server/views/notfound.hbs` |
| Error (500) | `registry.js` (`SERVER_ERROR`) | `server/views/error.hbs` |
| Admin | `server/admin/` | `admin/*.hbs`, English only |

### How a page is rendered

All in [server/pages/](server/pages/):

1. `index.js` (`renderPage`) takes each page in the registry, in each
   language, and renders its view (below) with the page's strings. Every
   page has the same shape (listed in `registry.js`), the station pages too
   (`stationPage` in `stations.js`): a title and description by strings
   key, filled with its `values` where they have `{name}`s, its content,
   scripts and structured data. A page's own strings go to the browser
   only when it has scripts of its own. Views are loaded one way,
   `view('server/views/home.hbs')`, by their path from the repository's root.
2. `layout.js` puts the result into `server/views/layout.hbs`: the head
   (search tags from `seo.js`), the navigation, the language link, the
   menu, the page's strings and its scripts. Links to the pages point at
   the page's language (`localiseLinks` in `i18n.js`), and links to
   stylesheets, scripts and icons carry that file's version (`versionOf` in
   `assets.js`, a hash of the file), so a deploy gives new addresses only to
   the files it changed. Node keeps a file for good at its current version
   and checks it every time at any other (`cacheControl`).
   The admin pages have a layout of their own, `admin/layout.hbs`: the same
   head (`server/views/partials/head.hbs`), the page, and no navigation on
   any screen, as they link to each other.
3. The HTML is kept in memory and sent as it is. Station pages are
   rendered from `rail.json` (and `trains.json`) when first asked for (by the same
   `renderPage`), and kept until it changes: `stations.js` works out what each one shows as plain data
   (`networkView`, `networkIndexView`, one for all three networks, each
   network a row of its `NETWORKS` table) and its views draw it, each
   network through its own router (`stationRouter`); `bus-lines.js` does
   the same for each bus line (`lineView`), with no index (`/buses` is the Buses
   page), each direction its own drawing (`?dir=1`), and only the 100 opened
   last kept (582 pages of about 45 KB; one takes a few milliseconds to
   draw). A line's page says what its buses do on the one of its own days
   running now (a day's buses run from 04:30 to 04:30; OASA's word for the
   day, or the calendar's, a Greek holiday a Sunday: `/js/core/days.js`); its
   "Change to" are the metro and suburban railway stations within 200 m of
   its stops (of the station or one of its ways in), and by the same rule
   every station page, the tram's stops' too, lists the lines near it,
   "Buses here" (`bus-near.js`), so the station pages are drawn again when
   `bus-stops.json` changes. The Buses page's old
   view of a line, `/buses?line=040`, and a number written another way
   (`/buses/Χ95`) are moved to it for good (301).

### Views

Views are [Handlebars](https://handlebarsjs.com/) templates (`.hbs`),
compiled once by [templates.js](server/pages/templates.js) and only on the
server. HTML is written in two ways only, both escaping what goes in: views,
and ``html`` `` in JavaScript; never in plain strings
([decision 2](docs/decisions/0002-server-rendered-pages.md);
`test/escaping.test.js` checks). `{{value}}` is escaped; `{{{content}}}`, the page inside the
layout, is the one value put in as it is. What goes into `<head>` is data
too: `seo.js` gives the meta tags' values (`partials/meta.hbs` writes them),
and structured data and the import map go in with `{{json}}`. Pieces built with ``html`` `` (a line
badge, the train diagram, a stop's note) go in as `{{value}}`. The metro
pieces both the subway page and the station pages show are built once, in
`metro.js`, so they look the same on both. Eight helpers:

- `{{t "key"}}`: the page's string; `{{t "stations.toward" name=toward}}`
  fills its `{name}` (with a piece built with ``html`` `` as it is, a pill
  say; `formatHtml()` in `/js/core/html.js`). A station's name right after
  a Greek preposition goes in as Greek says it there, "προς Πειραιά", not
  "προς Πειραιάς" (`greek.js`, the same in `format()`).
- `{{#ifLang "en"}}…{{else}}…{{/ifLang}}`: text written in both languages
  (paragraphs with links, lists), the English first.
- `{{icon "geo-alt" "me-1"}}`: an icon from the sprite.
- `{{json value}}`: JSON that's safe inside a `<script>` element.
- `{{formatDate "2026-10-14"}}`: a date as people write it, 14/10/2026.
- `{{pill "M3"}}`, `{{plate "X95"}}`: a line's pill, a bus line's plate
  (`/js/core/lines.js`; a size as a second argument, `"s"` or `"l"`).
- `{{#external href="https://…"}}text{{/external}}`: a link that opens in a
  new tab and tells screen readers so (`class`, `lang`, `id`, `hidden=true`
  as needed). It's `externalLink()` from `/js/core/html.js`, which the
  browser's code uses too; a test keeps every such link written this way.

They're compiled strictly: a value the view names but isn't given, a helper
that doesn't exist or a missing string throws, and every page is rendered
at startup, so a typo fails `npm test` rather than showing on the site.
`test/templates.test.js` checks that every string the views use exists in
both languages and that every `{{#ifLang}}` has its Greek. Partials are in
`server/views/partials/`: a piece of a page as `{{> name}}` (a station's
direction card, `station-direction`), or around what's inside it as
`{{#> section id="map" iconName="map" title="info.map"}}…{{/section}}` (a
section of the info page's accordion). What the browser draws (bus stops and
their arrivals, trip results) isn't Handlebars: those components are
functions built with ``html`` `` in the tool's
`client/`, or in `/js/core/metro.js` when the server draws them too. A tool's
`data.json` gives its `page.hbs` its values. The service
workers aren't HTML: `fill()` puts their version and file lists in.

The other files there: `assets.js` (stylesheets, scripts and their
versions), `icons.js` (the icon sprite, `/icons.svg`), `service-worker.js`
(offline cache), `seo.js` (meta tags, structured data, robots.txt, sitemap).

Icons are Material Symbols Rounded, named by what they mean and served as
one small sprite of only the ones in use: `MEANINGS` in `icons.js` maps each
meaning to its picture, outline or filled (DESIGN.md has the rules), and
the SVGs are copied into `server/icons/` by `npm run icons` from a dev
dependency. `icon(meaning, classes)` from `/js/core/html.js` writes one, on
the server or in the browser, and views write `{{icon "meaning"}}`. The server adds the version to every `/icons.svg` link.

Styles are Bootstrap 5.3 (from `node_modules`, no build step) plus
`public/css/style.css`. The font is Roboto, everywhere: its Latin and Greek
variable files come from `node_modules` too (`FONTS` in `assets.js`, named
again by the `@font-face` rules at the top of `style.css`; a test keeps the
two the same), preloaded by every page and kept by the service worker. Wayhop's colours are Bootstrap's CSS variables, set
once per colour mode at the top of `style.css` (`--wh-` ones for Wayhop's
own components); rules use the variable names, never colour values, and
`test/accessibility.test.js` checks their contrast. Sizes, corners,
space and shadows are tokens too, in rem, with the rules in
[DESIGN.md](DESIGN.md) (`test/design.test.js` checks). Line colours are
classes too (`.line-m1`, for `linePill` in `/js/core/lines.js`), kept the
same as `data/curated/lines.json`'s by that test, so pages have no inline
styles (`csp.test.js` checks). Use Bootstrap's
components (accordion, card, toast, buttons) and utilities, themed through
their `--bs-` variables; `style.css` is for what Bootstrap doesn't have
(the train diagram, the map, arrival badges, the navigation). Bootstrap's
JavaScript is the build without Popper: collapse and toast are all the
pages use.

### Text in two languages

- **Short text**: `{{t "key"}}` in a view, in text or in an attribute
  (`aria-label="{{t "nav.menu"}}"`). Strings live in
  `server/views/strings.json` (shared: navigation, home, menu,
  announcements), `tools/<id>/strings.json` (a tool's, its names among
  them), `server/views/home.json`, `stations.json` (station pages) and
  `bus-lines.json` (bus line pages), each with `en` and `el` and the same
  keys in both. They're one table per language (`STRINGS` in `registry.js`,
  [decision 104](docs/decisions/0104-tools-listed-strings-one-table.md)):
  every key starts with what it's for, and no two files share one. A page
  sends its scripts the strings its `send` names by the start of their keys
  (`send: ['trip', 'subway', 'buses']`), with the shared ones.
- **Prices**: typed once, in the Info page's `data.json` `"fares"`
  (`server/pages/fares.js` formats them for Info). A string elsewhere names
  the airport ticket's as `{airportFare}`, `{airportReturn}` and
  `{airportDays}`, filled in wherever a page's strings are put together
  (`withFares` in `server/pages/i18n.js`), so a station page and the
  browser's copy of the strings have them too.
- **Longer text** (paragraphs with links, lists): written twice, side by
  side, in `{{#ifLang "en"}}…{{else}}…{{/ifLang}}`.
- **Pages of prose** (about, privacy, terms, contact): one file per language.
- **In the browser**: `/js/core/i18n.js` gives `t(key)`, `language` and
  `localHref(path)`. Each page carries only its own language's strings, and
  only those its scripts use: its own, and the shared `shell.`,
  `announcements.`, `location.`, `favourites.` and `lifts.` ones (`BROWSER_SHARED` in `layout.js`;
  `test/strings-sent.test.js` checks every string the browser's code looks up).
- **Switching**: the language link opens the same page in the other
  language and remembers the choice in `localStorage`; a small script in
  `<head>` sends later visits to that language before the page shows.
- `lang="…"` only marks text in a language other than the page's, such as
  Greek announcements on an English page.

## Browser code

- `public/js/core/`: modules any page can import. `shell.js` runs on every
  page (location, language link, service worker). `i18n.js`, `html.js`
  (`html`, `setHtml`, `safeUrl`, `format`, `localName`, `walkingUrl`,
  `icon`, `formatHtml`, `heardAfter`), `greek.js` (names as Greek says
  them after a preposition), `lines.js` (lines' pills and buses' plates,
  and a bus line's address, `linePath`), `days.js` (the kind of day,
  weekday, Saturday or Sunday, with Greece's holidays),
  `metro.js` (what the subway page and the station pages share: train
  diagram, central platform badge, stop notes, times),
  `location.js`, `announcements.js`, `lifts.js` (lifts out of service, for
  the subway and trip pages and the station pages), `ads.js`; Home's
  "Near you" in `home.js`, what it works out in `near.js`
  ([decision 81](docs/decisions/0081-home-is-near-you.md)).
- `tools/<id>/client/`: a tool's own scripts, served at `/tools/<id>/`.
- **Building HTML**: with ``html`…` `` from `/js/core/html.js`, which escapes
  every value put into it (names from OASA, the strings, numbers) except
  pieces built with ``html`` `` themselves. It goes into the page with
  `setHtml(element, view)`, never by setting `innerHTML` to a string; links
  from data go through `safeUrl()`, so only web addresses are linked. The
  station pages are built the same way on the server. `test/escaping.test.js`
  feeds markup into every name and note and checks it comes out as text.
- **Location** (`/js/core/location.js`): only the pages that use it start it
  (Buses, Home's "Near you", Subway's "Nearest" and Trip's "My location", when allowed or
  pressed), so the browser asks once, where it's clear why. Nearest and My
  location are one toggle (`showFollowing`). The last position is kept on the device
  for 10 minutes and shared by the pages
  ([decision 84](docs/decisions/0084-times-measured-by-riders.md), which keeps 19's rules), and nothing waits for it: pages
  show what they can and update as positions come.
- **Kept in the browser** (`/js/core/storage.js`): everything a page keeps
  goes through `localStore` (on the device, `localStorage`) or
  `sessionStore` (this tab, `sessionStorage`). Either can be missing,
  blocked or full: then a read gives null, a write keeps nothing, and the
  page goes on as if nothing had been kept.
- **Coming back to a tool** (`/js/core/remember.js`): the tools open where
  they were left, for this tab or app session (`sessionStorage`). What's kept
  is the tool's address, where its choices already are: Subway's stations
  (not a boarding station that follows the location) and the bus stop
  shown, or a bus line's page with its direction (`/040?dir=1` after
  `/buses`, kept with its path). Only the links marked `data-tool` go back to it: the
  navigation and the home tiles, set by `shell.js` on every page. The link to
  the page you're on starts the tool over, and links that say where they
  go (a station page's "Plan a trip from here", the bus page's way back to
  the stops nearby) work as they always did. The Trip page keeps no
  address, so it keeps its trip itself (`tools/trip/client/kept.js`,
  [decision 58](docs/decisions/0058-trip-ride-kept.md)): each
  end's place as search found it, on the device (`localStorage`) for 3
  hours since it was last changed or followed, so it outlasts Android
  closing the app; My location isn't kept as an end, as the page starts
  from it by itself. A ride followed from My location is kept with it:
  where and for when it was searched, the way's steps and where the rider
  was on them. Opened again, the page searches the same again, so the same
  way comes back, and places the rider where they were on it; nothing is
  planned again from where they are until a fix puts them off it. A link
  that names an end, `/trip?to=<station>` (Home's starred stations,
  [decision 81](docs/decisions/0081-home-is-near-you.md)) or a point with
  its name, `/trip?from=<lat>,<lng>&from-name=<name>` (a bus line page's
  "Trip from here"), sets that end in place of the trip kept, and is taken
  out of the address, so the trip is kept as any other
  ([decision 88](docs/decisions/0088-a-place-in-a-link-to-the-trip-page.md)).
  `/js/core/trip-link.js` makes and reads these links, so every side
  agrees; `tools/trip/client/link.js` turns what one names into a place.
  A place shared from another app comes the same way, after `#` rather
  than `?`, so it reaches no server (`/trip#to=<lat>,<lng>&to-name=…`, or
  `#to-text=…` for words to look for in To's field; see address search below,
  [decision 89](docs/decisions/0089-a-place-shared-from-another-app.md)).
- Scripts import each other by absolute URL (`/js/core/i18n.js`). An import
  map in every page points each of those URLs at its version (`?v=<hash>`;
  [decision 1](docs/decisions/0001-no-build-step.md)).
- Logic without the DOM (route finding in `tools/subway/client/network.js`,
  nearest stops in `tools/buses/client/stops.js`, finding a stop or a line in
  `tools/buses/client/search.js`, which stops the bus page asks for in
  `tools/buses/client/timing.js`, a line's stops, its buses at each and how
  often they leave now in `/js/core/line-times.js` (which the server draws
  the line's page with too), the Trip page's ways in
  `tools/trip/client/plan.js` and `buses.js`, which of its answers
  still count in `tickets.js`: only the newest of each kind of question,
  for the current trip, [decision 65](docs/decisions/0065-one-rule-for-late-answers.md),
  and its trip, search answers, live times and the ride followed in
  `controller.js`, told what happened and answering with what to do)
  is tested in Node. `/js/core/text.js` has
  `normalise()`, how both searches compare what's typed with names.
- Trips are worked out in the browser
  ([decision 5](docs/decisions/0005-trips-in-the-browser.md)), but
  `html.js`, `metro.js` and `network.js` are also used by the server (the
  station pages), so they only import other files by relative path, which
  works in both.
- **The tram in the planner** ([decision 28](docs/decisions/0028-trip-search.md)):
  `rail.stations` and `rail.lines` are the metro alone, and that's what the
  station pages and the checks read. `withTram(rail)` in
  `network.js` joins the tram to them in the same shape, each stop a station
  (marked `tram`, with an id of its own when it has a metro station's), with the
  walks between them in `walks`. The subway page plans on that network, or on
  `rail` while its switch hides the tram (`tram-hidden`, on the device, read
  by `tram-switch.js`); the Trip page follows the same switch.
  `findRoutes` works on either: it looks for the fewest changes a trip takes,
  and lists those routes and the ones with one change more. `planJourney`
  times them and the trip search's quickest way with each number of rides, up
  to 3 changes (`raptor.js`, made once for each day's trains), and keeps the 3
  that arrive first. Beside a tram leg those can have more changes; metro
  trains alone only do if they get there 5 minutes sooner.
- **The suburban railway in the planner** ([decision 47](docs/decisions/0047-trip-suburban-cards.md)):
  `withSuburban(rail, trains, date)` in `network.js` joins `trains.json` to
  either network in the same shape, each station a station (marked
  `suburban`, with an id of its own and "(suburban)" when it has a metro
  station's), a line's trains in a direction for each station they end at
  (each train's stops a profile of its direction's), the walks in `walks`
  and their notes in `walkNotes`, and `oasaTicket: false` on the stations
  OASA's ticket doesn't cover: a ride to or from one says it needs a Hellenic
  Train ticket, or at the Airport (the metro's too) the airport ticket
  (`ticketNote` in `render.js`, the Trip page's rows too). The subway page loads `trains.json` beside
  `rail.json` without waiting for it, and a second switch hides the railway
  (`suburban-hidden`, read by `tram-switch.js`); the Trip page follows it too.
  A field's stations to start from (`startingStations` in `search.js`) stay
  the metro's and the tram's.
  `findRoutes` doesn't change between two suburban trains at one station, as
  their lines share track (the search does); `planJourney` offers the same
  ride on trains ending elsewhere once, and `departures` marks a train the
  last only when none of its line leaves for the same stretch after it.
- **The whole city for the search**, buses too, beside `raptor.js` so the
  browser and the planner lab share them: `city.js` joins the metro, the tram,
  a day of `buses.json` ([decision 30](docs/decisions/0030-bus-timetable.md))
  and a day of the suburban railway's `trains.json` (`trainDay`,
  [decision 47](docs/decisions/0047-trip-suburban-cards.md)) into one network, with walks of up to 10 minutes between stops from the
  straight line (× 1.4, measured against a street router); `ways.js` finds the
  ways a rider could choose from, beyond the search's best with each number
  of rides, and each that ties it with more rides (the search's `ties`, so
  the M2 to the same tram as the T6 alone is found:
  [decision 98](docs/decisions/0098-every-departure-timed.md)); `weights.js` puts them in order by what they cost a rider (agreed
  on 3 November 2026: walking counts 1.5, 3 minutes a change); `answer.js`
  tries every departure of the next half hour, one every 2 minutes, for what
  kind of answer a trip has: one clear way, a decision on the way, or it
  depends. Each way is timed on every departure, by riding its rides again
  (`ride`) where the search left it out, and a decision on the way only
  stays on the first way by the weights
  ([decision 98](docs/decisions/0098-every-departure-timed.md)). The trip page uses them, and offers no way that walks as long as
  walking from the door to the door (`walkMost` there, `doorToDoor` in
  `tools/trip/client/plan.js` for leaving now, `hereWays` while followed);
  the same lines getting to the door in the same minute are one way, the one
  that walks the least (`fold`, and `sameWay` for the metro and the tram:
  [decision 98](docs/decisions/0098-every-departure-timed.md)).

## Offline

`server/views/sw.js` is the service worker; `service-worker.js` fills in its
version and what it caches at install: the home and offline pages, the files
every page needs, and the tools marked `offline` in `TOOLS` (`registry.js`:
Trip, Subway and Info) with their data (`rail.json`, `trains.json`, and
the Trip page's `buses.json`) and the scripts of the tools they use
(`cached`).
The home page and those tools open from the cache at once and update in the
background. Other pages come from the network first, for 3 seconds if there's
a saved copy to fall back on and 8 if there's only the offline page, because
with no signal requests hang instead of failing. A page fetched because it was opened carries a
`Wayhop-Opened` header, so the server counts it and not the copies cached at
install. `/api` and `/admin` are never cached. Scripts asked for without a `?v=` (only a worker's imports are, as the
page's import map doesn't reach a worker) come from the server first, so
they're the same deploy as the page, and like a page fall back on the saved
copy after 3 seconds. Once anything has waited its time for nothing, the
network is taken for gone for 30 seconds (or until an answer comes) and saved
copies are used at once, so a worker's imports, which come one after another,
don't each wait. A service worker from before that
served them from its cache, so the Trip page's searches could be an older
copy that fails: when they fail and a newer version waits, the page says to
close Wayhop everywhere and open it again (`fail` in
`tools/trip/client/main.js`). Each deploy changes
the version, which replaces the whole cache. A new version installs in the
background and waits (no `skipWaiting`, no reload): open pages keep the
version they started with, and it takes over once they're closed
([decision 59](docs/decisions/0059-trip-opens-without-signal.md)).

## Live bus times and the load on OASA

[server/oasa/](server/oasa/) is the only code that talks to OASA's live API:

- `client.js`: at most 2 requests a second, in two lanes: someone's first
  look at a stop goes ahead of refreshes. Routes are tried in order:
  direct, the Cloudflare Worker, the home relay ([proxy/README.md](proxy/README.md);
  [decision 27](docs/decisions/0027-oasa-direct-first.md)). A route that keeps
  failing rests for 10 minutes.
- `scheduled.js`: beside OASA's buses, each answer of `/api/arrivals` has
  the stop's buses not on their way yet by the timetable, for the lines and
  directions OASA shows none for (`scheduled`, worked out from
  `bus-schedules.json` with `/js/core/line-times.js`; [decision 87](docs/decisions/0087-buses-not-yet-on-their-way.md)).
- `arrivals.js`: each stop's arrivals are shared by everyone for 30 s; while
  requests queue for OASA (over 2 s, over 5 s), for 60 s or 90 s, counted
  down and marked stale from a minute old. When OASA can't be reached, the
  last answer is served for up to 5 minutes.
- The bus page ([tools/buses/client/](tools/buses/client/): `main.js`
  picks the view and wires the page up, each view is in `views/`, and what
  they share, the stop list and its polling, is in `page.js`)
  refreshes only the stops on screen, by when their next bus comes: within
  10 minutes every 30 s, 10–20 minutes every 60 s, later or none every 2
  minutes (an opened stop every 30 s), and counts the minutes down in between.
  A stop opened from the search (`?stop=`) asks only for the stops opened,
  every 30 s; searching asks OASA nothing. A line's page (`/buses/040`,
  `line.js`) asks for the one stop picked, as Home asks for its nearest:
  at once, then on the same tiers while it's in sight and was touched in
  the past 10 minutes, `&for=line` ([decision 99](docs/decisions/0099-each-bus-line-its-own-days.md)). These rules are
  `dueStops` in `timing.js`, given what the page shows as data;
  `test/browser/bus-trace.spec.js` writes down every request of a scripted
  visit, second by second, so a change to them shows.
- The Trip page's way shown in full ([tools/trip/client/live.js](tools/trip/client/live.js))
  asks for at most 10 stops: where its rides by bus board, each followed by
  where it gets off (the bus boarded, found there by its vehicle code, is
  when the ride ends: [decision 98](docs/decisions/0098-every-departure-timed.md)),
  then the stops a last bus that can be any of several leaves from. Each is asked again on
  the bus page's tiers, by the first bus the rider can still catch there,
  so a change far down the trip is asked rarely until it nears; nothing
  while out of sight, and it pauses after 10 minutes untouched, as the bus
  page does. With My location, once the rider is 20 m from the start (or
  the fix's accuracy, when that's worse) the way shown in full is theirs and each fix only places them on it
  (`client/follow.js`: the way as steps, where a fix puts the rider, when
  they're off it, standing still; each ride carries its stops' positions,
  `along` and `past` in `buses.js`); the worker times the way from that
  step, the stops passed aren't asked again, the stop they get off is
  asked for their own bus (OASA's vehicle code, `ownBus` in `live.js`), and
  a followed trip pauses for standing still 10 minutes rather than for the
  page untouched. A walk ends only by a fix good to 50 m; a bus, trolley
  or tram ride is boarded once the phone says faster than walking (3 m/s)
  along it, each fix nearer its next stop than the one before, standing
  at a later stop of it is waiting there (the worker times the ride from
  that stop), and off it counts only once the rider has been at one of its
  stops since last moving that fast, or 500 m from all of it
  ([decision 98](docs/decisions/0098-every-departure-timed.md)). When walking
  is quicker, its minutes are worked out from each fix. Underground, a fix rougher than 200 m places nobody yet;
  `/trip?trace` records every fix the page gets, the way followed and where
  each placed the rider, on the phone only, to find out what a rule could
  use (`client/trace.js`, [decision 69](docs/decisions/0069-following-underground-rough-fixes.md)).
  At each stop of a ride, at most once a minute, the worker
  searches ahead from the ride's stops still to come (`searchAhead`); a way
  3 minutes or more sooner, its bus's stop asked for that ride, is switched
  to after a 10-second countdown unless the rider keeps theirs (`switchOf`,
  DESIGN.md T14). Off
  the way, or with no way to follow yet, the trip is planned again from
  where they are, 20 m on (or the fix's accuracy) and at most every 2 minutes
  ([decision 98](docs/decisions/0098-every-departure-timed.md)); its stops
  keep their answers, so only those new to the way are asked at once. Its
  requests carry `&for=plan` (`plan-start` for a search, `plan-moved` for a
  re-plan, `plan-ride` for a stop first asked for the ride they're on).
- As a followed rider boards a bus of the way, the Trip page asks where
  the buses of its lines are ([decision 98](docs/decisions/0098-every-departure-timed.md), which keeps 97's, 96's, 95's, 94's, 93's, 92's and 91's,
  `tools/trip/client/bus-positions.js`): waiting at its stop with one due
  within 2 minutes or the phone faster than walking, or once on it by
  distance; the routes of its lines due soonest there, at most 4, every
  30 s, for 5 minutes at most, each ride once, nothing out of sight. The
  bus whose positions moved with the rider, two in a row within 50 m of
  where they were then, is theirs: their own bus, and on a last bus that
  can be any of several, its line's ride (`boardBus` in `follow.js`). It
  only ever confirms: no bus moving with them changes nothing.
- The Trip page's other ways ([decision 98](docs/decisions/0098-every-departure-timed.md), which keeps 97's, 96's, 95's, 94's, 93's, 92's, 91's and 83's)
  each ask for one stop more, where their first bus is caught, on the same
  tiers, so at most 2 more a trip, and none for a way whose only bus can be
  any of several. Their first requests say `plan-other`. To a followed rider
  they're the ways on from where they are: on a ride, what the search ahead
  finds (`aheadWays`, the switch's the first of them); walking or waiting,
  the ways from there (`hereWays`), at most once a minute; each timed by its
  next bus (`onwardWay`). One more than 5 minutes after theirs says how
  much slower, one over an hour after isn't drawn, and the step-free notice
  is of their way alone, the others marked (`onwardOthers` and
  `stepFreeIcon` in `render.js`, [decision 98](docs/decisions/0098-every-departure-timed.md)). A way taken ([decision 64](docs/decisions/0064-other-ways-can-be-taken.md))
  whose bus OASA had coming has that stop asked again on the tap when its
  answer is 30 s old or more, one request at most, said `plan-take`. One
  quicker by OASA's live times comes first in the half hour's way's place
  before the rider leaves (`leadOf` in `tools/trip/client/rank.js`), asking
  nothing more: the way first asks its stops, the one it replaced its first
  bus's.
- Home's "Near you" ([public/js/core/home.js](public/js/core/home.js),
  [decision 81](docs/decisions/0081-home-is-near-you.md)) asks for one
  stop, the nearest, on the bus page's tiers (`refreshEvery` in
  `timing.js`), only while Home is in sight and touched in the past 10
  minutes, picked again after 40 m; its requests say `&for=home`, its
  answers counted apart (`home` in `usage.js`).
- `limits.js`: each visitor may ask for 30 stops a minute that aren't cached,
  and 8 routes' bus positions.
- `passes.js`: from every fresh answer, the buses that passed a stop (one 3
  minutes away or less, gone from the next answer), a line each in the day's
  file in `data/local/bus-passes/`, for ride times by stretch and hour
  (roadmap Plan 3). `collector.js` asks for one stop every 6 s in the
  weekday rush hours so there are some: 30 stops a week, a new set each
  week (`collector-stops.json`, made by `scripts/collector-stops.js`), last
  in `client.js`'s queue (its 'low' lane) and skipped when anyone waits.
  server.js starts it; the app alone (tests) never collects.
- `index.js`: `/api/arrivals`, for stops in `bus-stops.json` only, and
  `/api/bus-positions`, for routes OASA has named at a stop, kept 25 s for
  everyone (`bus-positions.js`, OASA's `getBusLocation`).
- `usage.js`: counts what is asked of OASA and how it answers, each minute
  and per day, kept for 120 days in `data/local/oasa-usage.json`: requests
  by kind, the cache's share, stops watched at once, waits and drops, each
  route's answer times and failures, and how far ahead OASA predicts each
  line's buses, and the Trip page's searches and their answers, apart. Beside them, the pages opened, by the language the browser
  asks for and the one served (`server/pages/index.js`, for item 43).
  Counts only; `/admin/diagnostics` shows the past hour and today,
  `/admin/usage` a row per day, the newest 10 (`?days=all` for every day
  kept); its first table's columns are a list in `server/admin/usage.js`.

These numbers set our load on OASA, and so do the ones for STASY and the
bus network and schedules below; changes to any of them are agreed first
([decision 98](docs/decisions/0098-every-departure-timed.md), which replaced 97, 96, 95, 94, 93, 92, 91, 83, 72, 63, 62, 60, 53, 50, 45, 38, 34, 26, 21 and 7, [decision 81](docs/decisions/0081-home-is-near-you.md) for Home, and [decision 99](docs/decisions/0099-each-bus-line-its-own-days.md), which replaced 86, for the schedules).

Announcements ([server/info/announcements.js](server/info/announcements.js))
are fetched from OASA's RSS and STASY's news page at most every 15 minutes,
and apergia.gr's strikes at most every 12 hours
([decision 71](docs/decisions/0071-strikes-from-apergia.md)), only when
someone asks, and kept on disk (a restart doesn't ask sooner).

How late the suburban railway's running trains are ([server/railway/](server/railway/),
[decision 47](docs/decisions/0047-trip-suburban-cards.md)) is Wayhop's own
reckoning, as railway.gov.gr fills in a train's delay only once its trip is
over: `stream.js` takes one look at its live stream (the first positions,
then it hangs up, about 250 KB, the trains' history skipped as it comes),
`lateness.js` compares each train's next station from one look to the next
with its timetable on the boards the data build keeps (measured when it
changes, at least so late on the way), and `index.js` serves
`/api/trains`: looks once a minute only while someone has asked in the
past 3 minutes, one look for everyone, a 10-minute rest after 3 failures.
The Trip page's way shown in full asks for it while it has a train
(`tools/trip/client/trains.js`), on the bus page's tiers. `usage.js`
counts the requests and looks beside OASA's; `/api/health` warns while
the looks rest and someone wants them.

Lifts out of service ([server/info/lifts.js](server/info/lifts.js)) come from
STASY's lift page (stasy.gr/elevators) at most every 10 minutes, only when
someone asks, through the relays like its other pages, and are kept on disk; a
copy over 2 hours old isn't served, and one 20 minutes old is fetched again
before it's answered rather than behind it. `/api/lifts` says how old its
copy is (`age`), so a page needn't trust its own clock. The subway and trip
pages warn for the metro stations their trips board or get off at, the
subway page in its station search too, and a station's page for itself
(`public/js/core/lifts.js`); a page counts a lift status over 30 minutes
old, or none, as unavailable, an error above the warning. Stations STASY lists no lifts
for (Nerantziotissa, the airport branch) get no warning. The page names every
lift of every station; the station editor offers those names for each
platform's elevators, from the last copy however old. How each platform is
reached without steps, if at all, is recorded by hand (`stepFree` in
`data/curated/positions.json`, also in the station editor): station pages
say it for each platform, and a platform with steps only gets the same
warning in the subway page and its search.

## Times measured by riders

The metro and the tram have no live times, so riders who say yes measure
them ([decision 84](docs/decisions/0084-times-measured-by-riders.md); for
now phase 1, collecting). On the Trip page, while My location follows a
metro or tram ride, the controller asks the rider once, the first time
(`ask-rider-times`), and with "Yes" feeds each fix, just placed by
`follow.js`, to `tools/trip/client/measure.js`: GPS (30 m or better, with a
speed) says when the train stood at each stop and left it, and when the
rider reached the stop they boarded at; a network fix underground says only
when the train came to a station, from where `follow.js` placed the rider.
Once the ride is over (its last stop, another ride, another way, My
location off) it's one report (`rider-times`): the line, its direction, the
day type and hour, each stretch between two stops it was placed at in a
row, doors to doors, how long it stood at each stop and the wait, each by
GPS or by network fixes. The page out of sight sends what there is so far,
which the next report replaces while the page lives.
`tools/trip/client/send-times.js` has the question, the switch that changes
the answer (and the privacy page's, `/js/core/rider-choice.js`), and keeps
each report on the device (`/js/core/rider-times.js`) until a random moment
up to 15 minutes later, for up to a day without a signal.

`POST /api/rider-times` ([server/riders/](server/riders/)) checks a report
against the metro and the tram as the planner has them (`check.js`: stops
in order on that direction, each stretch from half to three times the
timetable's time, standing under 5 minutes, a wait under 30), adds it to
the week's totals (`totals.js`: counts per 15-second band, by line,
direction, day type, hour and stretch, stop or wait) and forgets it. The
totals are `data/local/rider-times.json`, written at most every 5 minutes,
weeks older than 8 dropped. Each visitor may send 6 reports an hour
(`limits.js` with an hour's span, the address kept for that hour).
`/admin/diagnostics` says how many were counted and refused, and per line
the rides of the past 2 weeks, against phase 3's test.

## Timetables and stops

[server/data/](server/data/) downloads OASA's open data (the metro and tram GTFS,
from the CKAN portal) and builds `data/build/rail.json` (metro lines, stations, timetables
and where to stand). Its timetable is one typical week: for each weekday the
next date in the feed, skipping holidays and days on which a line has far
more trains than usual (two timetables laid over each other), and a train the
feed lists twice is kept once. The dates from yesterday to the feed's end
whose trains differ from their weekday's (a holiday, a new timetable) also
get their own, which the planner uses on that date; the typical week is for
every other date, and for all of them once the feed has expired. The GTFS
isn't trusted as it is ([decision 10](docs/decisions/0010-metro-timetable.md)).
The first and last trains from each stop come from STASY's own timetable
pages instead (`stasy.js`): the pages are fetched at most every 14 days
(directly or through the relays, like STASY's announcements,
`server/stasy.js`), and a copy of their tables is kept in `data/raw/stasy/`;
a line whose pages can't be read keeps the GTFS's times. The timetable's
trains outside STASY's first and last trains are taken off (`trimToHours` in
`build-rail.js`). The airport trains the GTFS misses (the last ones) or ends
early come from STASY's airport timetable, copied by hand from its PDFs into
`data/curated/airport.json` (`addTimetabled`), and once a week the build
checks the PDFs haven't changed (`airport-check.js`: STASY's line 3 page and
the two PDFs, through the relays). Each build also checks the timetable it
made against STASY's tables (`rail-checks.js`): a stop without STASY's first
and last trains is a problem, and fails `/api/health`; first or last trains off STASY's (missing
trains), how often trains run against STASY's frequency tables, the dates
with trains of their own and dates the GTFS lays two timetables over (those
keep the typical week) are notes, on `/admin/diagnostics`. The same feed has
the tram, read in the same passes (`build-rail.js` hands its part on, the
feed's stop times being 62 MB): `build-tram.js` adds its lines, stops and timetables to `rail.json`
(`tram`, the shape of the metro part, on the metro's week and dates) for the
Info page's tram map and the subway planner, with names, changes to the metro
and walks between stops from `data/curated/tram.json`; a problem there is a
warning and leaves the tram out, never the metro. The tram's times are the
feed's, not held to STASY's. The Info page
draws both maps with one drawer (`tools/info/client/map.js`), each from its
own layout (`map-layout.js`, `tram-layout.js`). The buses come from OASA's
live API instead ([decision 9](docs/decisions/0009-bus-network-from-live-api.md)):
`oasa-network.js` fetches today's lines, their routes and each route's stops,
and `build-bus.js` makes `data/build/bus-stops.json` (every stop on a route
today, its names and lines) and `data/build/bus-lines.json` (each line's
stops in order, there and back). `build-rides.js` makes
`data/build/bus-rides.json` from the buses the server saw pass
(`server/oasa/passes.js`, the last 91 days): how long a bus really takes
between two stops of its route, by route, kind of day and hour (rides,
median, slowest tenth), for the planner (roadmap Plan 3); never from a
route's first stop, where a bus is seen arriving rather than leaving. No bus
numbers in it. `bus-timetable.js` makes `data/build/buses.json`, the buses'
timetable for the trip search ([decision 30](docs/decisions/0030-bus-timetable.md)):
OASA's last open-data feed, of August 2026, kept in the repository
(`data/oasa/bus-timetable.json`, converted by `scripts/bus-feed.js`), put on
today's live routes and given the measured ride times where a stretch has
enough. The network is fetched at most once a day,
one request a second through the same routes as the live times (about 600
requests a night: the lines and their routes every night, a route's stops
when it's new or about weekly), and kept in `data/raw/oasa/`. A failed
request is tried again up to 3 times (after 10, 30 and 60 s), and each failure
is logged; each route's stops are saved as they arrive, so a fetch that still
fails is picked up where it stopped by the next build, and meanwhile the last
network is used. After it, `oasa-schedules.js` fetches OASA's bus schedules
for the line pages ([decision 99](docs/decisions/0099-each-bus-line-its-own-days.md)):
each line code's day types and every trip's departure and planned arrival,
a seventh of the 474 line codes a night, so each about weekly (about 270
requests a night, one a second, with the same retries and saving as it goes),
plus today's day type once a day. It asks directly, as the relays don't pass
these calls. `build-schedules.js` makes `data/build/bus-schedules.json` from
them: each line's trips by direction (bus-lines.json's) and the line's own
days (the days of the week with the very same buses together, a day's buses
those of every day type that runs on it by the days its name says,
"ΔΕΥΤΕΡΑ - ΠΕΜΠΤΗ" or "ΟΛΕΣ", added up: the 811's market Wednesday a day of
its own), and the August feed's for a line OASA has none for yet. A
direction's trips include its line's other codes' (short workings), and each
takes one of the direction's ways: a route with its stops and the share of
the ride to each (from the feed's trips on it and the rides measured, so a
time at a stop along the way can be worked out), with OASA's note on the trip
where it has one; a route whose name has hours ("[22:00-06:00]") takes the
trips leaving in them. The suburban railway's timetable comes from railway.gov.gr,
OSE's train site, as there's no open data for it
([decision 47](docs/decisions/0047-trip-suburban-cards.md)): `railway.js`
fetches its schedule boards once an Athens day, yesterday's to 4 days ahead,
10 seconds apart, into `data/raw/railway/`, keeping the boards there are when
it fails; `build-suburban.js` makes `data/build/trains.json` from them and
`data/curated/suburban.json` (the lines A1–A4, which the boards don't name,
and the stations: OSE's ids, the names, OpenStreetMap's places, the walks to
the metro, and which OASA's ticket covers): each held date's trains by their
line and stops, in seconds from that date's midnight in Athens, each trip with
its train's number for how late it runs. Its days move
on every night, so it's a file of its own. The city's search uses its walks
in place of the straight line's.
The build runs when the server
starts and daily at 04:30 Athens time, in a child process at low priority
(`runBuildInChild`), so it doesn't slow the site or add to its memory. It
downloads only what changed, and the site keeps serving the previous build
if a build fails. A file that comes out the same as the one served is left as
it was (`publish`), so its ETag stays and browsers keep their copy; that's
why `rail.json` and the bus files don't say when they were built or fetched
(`meta.json` does). Where to stand on each
train (`positions.json`) and each station's exits and elevators on the street
(`street.json`) are curated by hand in
`data/curated/` ([README](data/curated/README.md)), beside OpenStreetMap's
exits at the stations (`osm.json`, from `scripts/osm-exits.js`, run by hand),
offered where no field trip has dealt with them
([decision 102](docs/decisions/0102-exits-unsigned-and-level.md), which keeps 73, 68 and 57),
and can be edited from a phone at `/admin/stations`, which nothing may block
([decision 16](docs/decisions/0016-station-editor.md)). Each night a GitHub
workflow (`.github/workflows/station-edits.yml`) reads the editor's export
with `STATION_EXPORT_KEY` and keeps one pull request, `station-edits`, with
the edits the repository doesn't have yet; `scripts/station-edits.js` lists
them.

## Address search

The planner's addresses will come from an index of OpenStreetMap's data for
Attica ([decision 22](docs/decisions/0022-address-search.md)). Building it
takes about 550 MB, too much for the host, so it's built each week on GitHub
(`.github/workflows/places-index.yml`): `scripts/places/fetch.js` asks
Overpass, `build.js` makes the index, with Wayhop's stations from the live
site's `rail.json`, and `check.js` decides whether it may go out. A good
index is published on the release `places-index`; a bad week opens an issue
labelled `places` and the last good index stays. A pull request that changes
any of this runs the build without publishing.

`server/places/index.js` downloads the index into `data/cache/` once it's a
week old, and `POST /api/places` answers searches from it with
`server/places/search.js`, pure logic the checks use too. What's typed goes
in the body, so it stays out of the host's logs. The index is loaded for the
first search and dropped for a new one, and `/api/health` warns when it's
over three weeks old.

A place shared to the installed app from another app (Android's share
menu, `share_target` in each language's manifest) is found with the same
index: `server/places/shared.js` takes `POST /trip/shared` (`/el/trip/shared`),
what's shared in the body, and answers with the Trip page and the place
after `#` (`sharedHash` in `/js/core/trip-link.js`). Google Maps shares only a
short link (`maps.app.goo.gl`), so its one redirect is read (one request to
Google, never the page it leads to): a pin's coordinates, or the place's name
and address, which search finds. Only a house number found exactly, or the one
place with that name, is set; other words go in To's field for the rider to
pick from ([decision 89](docs/decisions/0089-a-place-shared-from-another-app.md)).
`test/live/` follows two of Google's links each night, as Google can change
where they lead.

The trip page (`tools/trip/`, [decisions 47](docs/decisions/0047-trip-suburban-cards.md)
and [102](docs/decisions/0102-exits-unsigned-and-level.md)) is what uses it. `client/picker.js` finds places as they're typed,
`client/plan.js` works out the trip in the browser from the Subway's
`network.js`, on the metro and the tram unless the Subway page's switch hides
the tram (`tram-switch.js`). Its walks are the city's (`walkMeters` in
`city.js`, the straight line × 1.4), into and out of a metro station
through its nearest exit that goes the rider's way (`streetEnd`, from the
station editor's `street.json` and OpenStreetMap's `osm.json`, carried in
`rail.json`), and at a station that's two buildings one that serves the
ride's line; a change between its buildings says the exit it leaves by
(`changeExit`). An exit with no sign is said in words (decision 102). It tries the three metro stations nearest each
end and every station or stop within 16 minutes' walk: every trip between the
nearest is planned, and the search (`arrivalsFrom`) picks the 6 quickest of
the rest. `client/buses.js` adds the ways with a bus or a suburban train from the city's search (`city.js`,
`ways.js`), the same ride on different buses as one; all of them go in order
by `weights.js`. Those searches run in a worker (`client/worker.js`, its logic
in `client/searcher.js`, whose `Asked` and `Answered` types are what the page
sends it and gets back, checked on both sides; `?timing` says how long they take on the device),
which loads `buses.json` and `trains.json` and makes the day's city, with that date's trains (without `trains.json`, or a day it lacks, none, and the page says so; while the Subway page's switch hides the railway, it doesn't load it):
it answers each trip for leaving now, then for the next half hour
(`answer.js`, as the page shows it: `halfView`), a departure at a time, and
only the latest trip is answered. Once the half hour comes, it takes the
answer's place (`renderHalf`): the way it stands for with its range, a last
bus that can be any of several as the stops it leaves from, and the others
on a line each; worked out again every 10 minutes. Near the end of service
the last chance to get there sooner comes before the way it stands for,
"Leave by …" above it (`lastChance` in `answer.js`, its lines ridden again
for each later departure with `ride`, [decision 98](docs/decisions/0098-every-departure-timed.md)). The way shown in full,
when it has a bus, is timed again in the worker with OASA's live times
(`liveWay`), for leaving now: a bus OASA has coming that the rider can still
catch, matched by OASA's route, boards then, and the rides after it follow;
a last bus that can be any of several lists its stops by when their first
bus comes. On a decision the way shown is the directions that stay on, and
the quicker way (`quickerWay` in `answer.js`) is offered under them when
OASA has its bus coming in time; taken, it's the way timed instead. Once
the rider is on that first ride and followed, the search ahead offers what's
quicker in its place. The other ways shown are timed the same way
(`otherWay`), asking only for their first bus's stop: each then says its
minutes, when it gets there and OASA's word on that bus, and they're shown
the soonest there first. Each can be taken (decision 64): before the rider leaves,
the half hour's row of that key (`rowKey`, carried as each row's `key`)
is the way shown in full, kept with the trip by `kept.js`; followed on a
ride, a way off it is switched to as the switch's is (the worker finds it
by its key among the ways it last found and sends it back, so the page
keeps it with the ride); walking or waiting, the trip is planned again
from where the rider is with that key picked. A way whose bus OASA had
coming is checked first (`checkStop` and `stillCaught` in `client/live.js`):
its bus gone, it isn't taken and the ways are worked out again.
The trip itself, its ends, its searches and their answers, its half hour,
planning it again from where the rider moved to, its live times (which
stops are due, by `client/live.js`, and what each request says, their
answers, the pause, the trains' lateness, and the worker's timings of the
way shown and the other ways), My location following the ride (each
fix placed on the way by `client/follow.js`, the re-plans, the rider's own
bus, the searches ahead and from where they are, the ride kept), and what
the rider chooses (the decision's quicker way taken or kept, the switch's
countdown, the ways kept over, the way switched to or picked, a tapped
way's check and its wait) is `client/controller.js`'s: `main.js` tells it
what happened (an end picked, the minute gone by, the worker's answer, a
stop's answer, a fix, a tap) with the time, and carries out the jobs it
answers with (search, time, ask OASA for a stop, draw this, say that, move
the keyboard, follow the location, keep the trip, the way picked and the
ride), so it has no page, timers, network, worker, location or storage in
it and is tested in Node, event by event (roadmap Trip · state). Drawing
goes through it too: `main.js` works out the answer for leaving now on the
metro and the tram (`client/plan.js`) and tells it `drawing`; the
controller picks the half hour's ways for the departure shown
(`client/half.js`), decides what's shown of them and answers with a
`render` job, which `main.js` draws. `client/render.js` draws it, each metro, tram or
suburban ride of the way shown in full as the Subway page's own card
(`legCard` in its `render.js`, the ride made into a leg by `client/legs.js`),
and each stop of a last bus that can be any of several as the Buses page's
stop row (`stopRow` in its `render.js`), with those pages' words (its
`send` in `TOOLS`). For the suburban rides'
cards the page loads `trains.json` itself and draws on the network with the
day's trains joined (`withSuburban`, which keeps each train's number), while
it plans on the metro and the tram alone; a late train's badges are when it
actually leaves, once the way is timed with how late the trains run. Until
the file is in, a train's ride is a row. Addresses never go in the page's address; the trip is
kept in the tab for the session (decision 49). So that `buses.json` (about 325 KB over the wire) is usually there
by the time a trip is planned, Home, Subway, Buses and the station pages
fetch it in the background once they've loaded (`readyBuses`,
`/js/core/ready-buses.js`), unless the browser asks to save data; the pages
people only read don't.

## The planner lab

[scripts/planner-lab/](scripts/planner-lab/README.md) is a trial of how version
1 could plan across every mode. Pages and the server don't load it: it's there
so the trial can be repeated, and trips riders know can be tested as it improves
(`test/planner-lab.test.js`). Its search, network, ways, weights and half
hour's answer are the app's, in `tools/subway/client/`.

## Monitoring

`/api/health` (`server/health.js`) says whether the live site works:
- live arrivals have come in recently, or nothing needed them (a quiet
  night, a restart);
- OASA answered and fast enough over the past hour, and the request budget
  held, with room to spare ([decision 98](docs/decisions/0098-every-departure-timed.md)
  stands by 63's numbers, with 50's, 60's, 62's and 91's);
- every announcement source loaded;
- last night's data build worked, and its checks of the metro timetable
  found no problems;
- the metro timetable doesn't end within a week;
- STASY's timetable pages could be read, and its airport timetable hasn't
  changed since `airport.json` (checked weekly);
- the suburban railway has trains for today, and railway.gov.gr's boards
  were fetched on the last try; how late its trains run isn't resting after
  3 failed looks while someone wants it;
- each relay runs the current `RELAY_VERSION`;
- the hosting account is well under its thread limit, and no app has old
  copies still running.

It answers 503 with the problems in plain words, without addresses, keys or
error details. Every 30 minutes, `.github/workflows/health.yml` runs
`scripts/health-check.js` against wayhop.gr. It asks what a visitor would
(the home pages, one stop's arrivals, the announcements), then reads the
health page, and rechecks a problem after 2 minutes. While the site is
unhealthy, an issue labelled `health` stays open; GitHub emails it. A run
fails, and comments on the issue, only when the problems change (the
report's mark: which problems, without their numbers), so a known problem
doesn't send an email every half hour. `/admin/diagnostics` has the details.
An answer that should be JSON and isn't (in December 2026 some of GitHub's
runners got an HTML page with status 200 from every address, requests the
site's access log doesn't have) is reported as what it was: its status,
type, size, server and title. Both this and the station edits workflow keep
it whole with the run, with the runner's address and the address that
answered (`scripts/answers.js`). How the data stands (the build's age
and parts, the timetable's end, STASY's copy, the airport check) is judged
once, in `server/data/status.js`, so the two always agree.

The hosting account may run 100 threads at once, all its apps together
([decision 90](docs/decisions/0090-shared-hosting-awake.md)).
`server/processes.js` reads `/proc` (which starts no process, so it works
even at the limit): LiteSpeed runs each app as `lsnode:<app folder>`, and a
copy 10 minutes older than the newest copy of its app is left over. The
newest copy of Wayhop stops its own every 5 minutes, the deploy stops every
copy from before the restart (`scripts/stop-old-copies.js`), and the health
page and `/admin/diagnostics` (with the pids) report other apps' leftovers.
A data build runs as a process of its own and ends with `process.exit()`.
The guard also stops any build in Wayhop's folder
still running after 25 minutes (builds take 4 to 11), and the health page reports them.
Since LiteSpeed's release of 26 November 2026, its `lsnode.js` stops an app
after 5 minutes with no request, and everything the app started with it;
Wayhop sets that limit to never before it listens (`stayAwake()` in `config.js`,
[decision 90](docs/decisions/0090-shared-hosting-awake.md)), as the
collector, the nightly build and the guard work with no visitors. The
nightly fetches count each request to OASA as they make it
(`data/raw/oasa/requests.json`), for `/admin/usage`.
Each build writes its own log, `data/local/build.log` (`server/data/build-log.js`),
as the host sends its progress lines nowhere: each step as it starts, a line
a minute while it runs and how it ended, each line with the time, the pid
and the build's memory, so a build that hangs shows where. The server notes
one it saw stopped by a signal, and `/admin/diagnostics` shows how the last
one ended, where a running one is, or where one stopped without a word.

Facts written on the pages by hand (the Info page's closing times, prices,
airport and night buses) say when they were last checked: one date per
section, in `tools/info/data.json`, shown on the page with `{{> checked}}`.
`/admin/diagnostics` warns once a section is over 90 days old, and so does
the nightly live check (`test/live/`), which reads the dates on wayhop.gr.

`server/errors.js` is the last stop for a request whose answer failed: the
error is logged, and the visitor gets the error page (JSON from an API)
without its details. Look things up by an address's part with
`Object.hasOwn`, so `constructor` or `__proto__` in an address finds nothing.

`server/security.js` adds the security headers to every response, including
the Content-Security-Policy from `server/csp.js`
([decision 15](docs/decisions/0015-content-security-policy.md)). The policy is built at
startup from the inline scripts the pages really have (four, the same on
every page: the colour mode and moving between pages, which must be there
before the page is first drawn, the language redirect, and the import map),
allowed by hash; so don't add inline scripts or `onclick="…"` attributes:
put code in a file (`csp.test.js` fails otherwise). AdSense's hosts are added only when
`ADSENSE_CLIENT` is set. `CSP_MODE` in `.env` chooses `report-only` (the
default for now: browsers report, nothing is blocked) or
`enforce`; reports go to `/api/csp-report` (`server/csp-reports.js`) and
show on `/admin/diagnostics`. The tests always enforce it.

## Ads and search

`server/ads.js`: Google AdSense, off until its `.env` settings exist; ad
slots come after a page's content, never inside results.
`server/canonical-host.js`: other addresses redirect to `SITE_URL`, and a
page's address with a slash at its end to the one without (`/subway/` →
`/subway`). A page's title in the tab and in search results can differ from
its name in the navigation (`tool.<id>.page-title`, `home.page-title`,
`stations.page-title`), worded the way people search.
The sitemap gives each page the day it last changed (`<lastmod>`, decision
85): `server/pages/page-dates.js` keeps a fingerprint of each page's title,
description and content, and the day it changed, in
`data/local/page-dates.json`. A pass over every page works them out 5
minutes after the server starts, then whenever rail.json, trains.json or the
day changed (looked at every hour), one page at a time so requests are
answered in between; it keeps nothing of the pages it draws.
The layout doesn't count, nor a suburban station's rows by date
(`steadyContent`).

## Checks

`npm run check` runs all four below; GitHub runs them on every pull request
and on `main` (`.github/workflows/checks.yml`), with Node 20 and 22.

- `npm test` runs `test/*.test.js`: building the data, route finding,
  the OASA client and its limits, the relays, announcements, every page as
  the server sends it (`seo.test.js`, `accessibility.test.js`, `design.test.js`,
  `assets.test.js`, `stations.test.js`), the whole server over HTTP
  (`server.test.js`: headers, 404s, caching, the APIs' refusals), and the
  browser code's logic and drawing (loaded by `test/support/browser-modules.js`).
  The tests need no network.
- `npm run test:browser`: the site in real browsers (phone, desktop and
  iPhone), with test data and a fake OASA: every page in both languages
  through axe-core, a keyboard walk and 200% text
  ([decision 103](docs/decisions/0103-accessibility-checked-live-every-night.md)), plus location,
  language, the bus page's requests, the planner at night and offline use.
  See [test/browser/README.md](test/browser/README.md). The app itself is
  `server/app.js`; `server.js` only starts it.
- `npm run lint`: ESLint's recommended checks (`eslint.config.js`).
- `npm run typecheck`: TypeScript checks every file of the app, the scripts
  and the relays against their JSDoc types (`jsconfig.json`). The shapes of
  the data shared by the server and the browser (`rail.json`,
  `bus-stops.json`, `bus-lines.json`, tools, pages) are in `types/`, and what the pages use
  from the browser beyond the DOM (Bootstrap, AdSense) in
  `types/globals.d.ts`. Nothing is compiled, and editors show the types too.
  Where TypeScript can't know which element a query finds, a
  `/** @type {HTMLElement} */ (…)` note says so. It checks with
  all of `strict`: a value that can be null or missing can't be used as
  if it couldn't
  ([decision 66](docs/decisions/0066-strict-null-checks-step-by-step.md)),
  and every value has a type. No setting catches an `any` written into a
  type, so `scripts/written-any.js` does, after TypeScript: a value that
  can be anything is `unknown` and a check
  ([decision 70](docs/decisions/0070-strict-types-step-by-step.md)).

Every night `.github/workflows/nightly.yml` runs `npm run check` on `main`,
and `npm run test:live` (`test/live/`): a few checks against wayhop.gr with
its real data and live bus times, the bus page opened once, and axe-core on
the live pages in both languages, each with its live content
([decision 103](docs/decisions/0103-accessibility-checked-live-every-night.md)).
Either failing opens an issue labelled "nightly".

[test/README.md](test/README.md) maps the whole suite: which kind of test
goes where, what runs on each commit (lint, types, Node tests) and push
(browser tests on one phone, but not the checks of every page) through
`.githooks/`, the coverage floor
(`npm run test:coverage`) and the rule that flaky tests fail.

`node scripts/snapshot.js <folder>` writes every response the server sends
to files; run it before and after a change that shouldn't change any page,
then `diff -r` the two folders.

## Common changes

Every change comes with its tests: new functionality gets new tests,
changed functionality updates the tests that cover it, and a bug fix gets a
test that would have caught it ([CLAUDE.md](CLAUDE.md);
[decision 105](docs/decisions/0105-slow-node-tests-on-pull-requests.md)).

- **A string**: add it to the right strings file in both `en` and `el`, then
  use `{{t "key"}}` in a view or `t()` in a script.
- **A tool**: copy a `tools/<id>/` folder and add it to `TOOLS` in
  `registry.js` ([tools/README.md](tools/README.md)).
- **Another page**: add an entry to `sitePages` in `registry.js`, with a
  view in `server/views/`.
- **The layout**: `server/views/layout.hbs` (the admin pages': `admin/layout.hbs`),
  the head both share in `server/views/partials/head.hbs`, and `server/pages/layout.js`.
- **What works offline**: `offline` and `precache` in `TOOLS` (`registry.js`).
