# Curated data

These are the hand-maintained files. Everything else is generated from OASA's
open data by `npm run build:data`, which also runs on server start and daily at
04:30 Athens time.

After editing, run `npm test` (checks these files for mistakes) and
`npm run build:data -- --offline --force` (rebuilds with the feeds you already
downloaded). A file with errors fails the build, and the site keeps serving the
previous build.

These files are under CC BY-SA 4.0, not the code's license, apart from
suburban.json's OpenStreetMap coordinates and osm.json, OpenStreetMap's:
see [LICENSE.md](LICENSE.md).

## Editing on the go: /admin/stations

Set `ADMIN_PASSWORD` in `.env` to enable a private, phone-friendly editor for
positions.json and street.json at `/admin/stations` (it's a 404 without the
password). Edits are stored on the server in `data/local/positions.json` and
`data/local/street.json` (not in git) and go live within seconds. They work offline too: saves are queued on the phone and
sent when the connection returns.

To make edits permanent, merge the pull request **Station edits from the
editor** and deploy. A GitHub workflow (`.github/workflows/station-edits.yml`)
opens it each night there are edits the repository doesn't have, keeps it up
to date and closes it once there are none; it needs `STATION_EXPORT_KEY` on the
server and in the repository's secrets, with `STATION_EDITS_TOKEN` (the
workflow says how to make it). By hand: use **Export** in the editor, replace
`data/curated/positions.json` and `street.json` with the downloaded files,
commit and deploy.
Either way, the next build notices the committed file now contains those edits
and drops them from `data/local/`.

## positions.json — where to stand

Ordered by line → direction → station in travel order, one station per line:

```json
"monastiraki": { "exits": ["center-back", "center-front"], "elevators": [{ "at": "center-front", "name": "Προς Γραμμή 1 Πειραιά" }], "transfers": { "M3/dimotiko": ["center-back"] }, "note": "Regular steps - no escalators" }
```

| Field | Meaning |
|---|---|
| `exits` | Cars closest to the exit when getting off here. `[]` = no data yet. |
| `elevators` | The platform's elevators, each `{ "at": position, "name": … }`: the car closest to it, and its name as [STASY's lift page](https://www.stasy.gr/elevators/) writes it (the editor offers those; left out until known). `"none"`: the platform has no elevator. Left out: not known yet, which the editor marks ⚠ unless the platform is step-free by ramp or on the level. |
| `escalators` | Cars closest to an escalator up. Optional. With `stairs`, says how the exit is reached: the cars to ride in show an escalator, stairs, or (neither recorded) an up arrow. |
| `stairs` | Cars closest to ordinary stairs. Optional. |
| `centralPlatform` | `true` if the platform is between the tracks (exit on the left). Optional. |
| `stepFree` | How this platform (the one for this direction) is reached from the street without a single step: `"lift"`, `"ramp"`, `"level"`, `"yes"` (step-free, how not recorded) or `"no"`. Left out: not known yet. A surface station needs a ramp or a level path, never a lift. Optional. |
| `transfers` | Cars closest to the way to another line, keyed `"LINE/direction"` (see lines.json). Optional. |
| `transferEscalators` | For a change in `transfers`, which of its cars lead off the platform by an escalator, keyed the same way. Optional. With `transferStairs`, says how the change is reached: the cars to ride in for it show an escalator, stairs, or (neither recorded) the arrow. The platform's own `escalators` and `stairs` are the exit's, never the change's. |
| `transferStairs` | The same, for stairs. Optional. |
| `crossing` | The way to the other side of the tracks, at a station that has one (an M1 surface station's footbridge or underpass): `at`, the cars closest to it; `via`, `"bridge"` or `"underpass"`; `way`, how it's reached from this platform, any of `stairs`, `escalator-up`, `escalator-down`, `lift` and `ramp`. Each may be left out while not known. Optional; not shown on the site yet. |
| `note` | Free text shown under the diagram. Optional. |

Positions, from the back of the train to the front:
`back`, `center-back`, `center`, `center-front`, `front`.

## street.json — a station's exits and elevators on the street

One entry per station (its id as in stations.json), the same whichever line
and direction it's seen from, each exit on a line of its own:

```json
"syntagma": {
  "exits": [
    { "name": { "el": "Πλατεία Συντάγματος", "en": "Syntagma Square" }, "coords": [37.97552, 23.73481], "way": ["stairs", "escalator-up"] }
  ],
  "lifts": [
    { "name": "Εξωτερικός Πλατεία Συντάγματος", "coords": [37.97548, 23.73502] }
  ]
}
```

| Field | Meaning |
|---|---|
| `exits` | Its exits to the street. Each has `name` (as the signs inside write it: `el`, and `en` when they say it in English too) and `coords`, or one of them while the other isn't known yet, and `way`: how it's reached from inside, any of `stairs`, `escalator-up` (toward the street), `escalator-down`, `ramp` and `level` (walked straight through). The Trip page walks to the nearest exit that goes the rider's way: in by the stairs or an escalator down, out by the stairs or an escalator up, either way by a ramp or level (decisions 51, 102); its name is said without the sign's "Exit" or "Έξοδος". An exit with no sign has `"signed": false`, and its `name` is the street or square it opens on: the Trip page says it in words, "Way out: no sign, towards Akti Kondyli, no stairs", never as a sign. `"fewSteps": true`: a step or two at the street, said with an exit with no sign, and kept for step-free walks (decision 102). At a station that's two buildings (Piraeus: the M1's and the M3's), each exit also has `lines`, the lines it serves: a walk goes through an exit of the ride's line, and a change between the buildings leaves by the exit nearest the other building's (decision 73). Left out: every line there. |
| `lifts` | Its elevators that come out on the street. Each has `name` (as [STASY's lift page](https://www.stasy.gr/elevators/) writes it, like the platforms' elevators in positions.json) and `coords`, or one of them while the other isn't known yet. One that goes from a platform straight to the street is in both files under the same name. |
| `osm` | OpenStreetMap's exits at the station (osm.json) a field trip has dealt with, by their ids: each confirmed (then one of `exits`) or found not to be there. Those offered as needing data until then. |

`coords` are `[latitude, longitude]`, to 5 decimals (about 1 m), around Athens
(`ATHENS` in `server/data/validate.js`). The editor takes them from the
phone's location ("Here") or as written, like a map copies them, and says how
far each is from the station. A station without an entry has nothing
recorded yet; the editor marks it, an exit missing its Greek name, its place
or how it's reached, an elevator missing its name or place, STASY's lifts
recorded nowhere at the station yet (the form names them; a name STASY gives
two lifts needs two, as at Chalandri, where each side has a pair from the
street to the platform), and OpenStreetMap's exits not dealt with.

## osm.json — OpenStreetMap's exits at the metro's stations

OpenStreetMap's entrances at each metro station (`railway=subway_entrance`
within 300 m of it), made by `node scripts/osm-exits.js`, which asks Overpass
once and writes this file. Run it by hand now and then, after a data build
(it reads where the stations are from `data/build/rail.json`); the site never
asks Overpass. Under the ODbL ([LICENSE.md](LICENSE.md)).

```json
"syntagma": [
  { "ids": ["n1449578612", "n1449578613"], "name": { "el": "Πλατεία Συντάγματος", "en": "Syntagma Square" }, "coords": [37.97546, 23.73535] },
  { "ids": ["n2484160810"], "name": { "el": "Αμαλίας" }, "coords": [37.97468, 23.73568], "only": "out" }
]
```

Entrances that are elevators, and ones closed to the public, are left out.
A building's doors of the same name side by side (within 30 m of each other)
are one exit, as the editor records them, at their middle, with each door's
id (`n` a node, `w` a way). A name that's only the station's is left out.
`only` is OpenStreetMap's `entrance=exit` (`out`) or `entrance=entrance`
(`in`).

Where a field trip hasn't been, the Trip page walks through them as through
street.json's exits, nothing telling them apart, and the editor offers them as
needing data (decision 57). One isn't offered once street.json stands for
it: one of the station's exits within 30 m of it or of the same name (the
streets it names, however written), or its id in the station's `osm`. What's
recorded always wins; `offeredExits` in `public/js/core/osm-exits.js` is the
one rule for both.

## stations.json — stations and their GTFS platforms

```json
"monastiraki": { "name": { "el": "Μοναστηράκι", "en": "Monastiraki" }, "gtfs": ["MON1", "MON2", "MONA1", "MONA2"] }
```

`gtfs` lists the feed's `stop_code`s for the station's platforms (one per line
and direction, sometimes more). If OASA adds or renames a platform, the build
fails with "Rail stops not mapped to any station" and names the code: add it to
the right station, or to `ignoreGtfs` if it isn't a real station (e.g. the
`CT_PLK` link track at Doukissis Plakentias).

`stasy` (optional) lists how STASY's timetable pages and its lift page
(stasy.gr/elevators) write the station's name, when that isn't its Greek
name: case, accents, dots and spaces don't matter, nor Latin letters that look
Greek. If a timetable page writes a name the build doesn't know, the line's
first and last trains come from the GTFS and the build warns 'unknown station
"…"'; a name the lift page writes that isn't known is listed on
/admin/diagnostics. Add the name here.

## lines.json — lines and directions

Colours, names and direction names. `gtfsDirection` is the feed's
`direction_id` for that direction.

## tram.json — the tram's lines and stops

The tram (T6, T7) is in the same rail feed as the metro. It's drawn on the
Info page's tram map (`server/data/build-tram.js`, laid out in
`tools/info/client/tram-layout.js`), and the subway planner uses its
timetable. `lines` are as in lines.json (colour:
STASY's tram green, with dark text on badges, see style.css). `stops` are as
in stations.json: each stop's names (English as on STASY's English tram
timetable page) and `gtfs` codes (one per direction, sometimes one for both),
plus `metro`, the metro station it changes to. A stop is where its platforms
are in the feed, on average, unless it has `coords`: where the tram stops,
measured on the spot, for a stop the feed puts in the wrong place (Zappio: the
feed has both its platforms about 150 m east; the tram stops at 37.96934,
23.73636 both ways, by two rides' marks on 7 December 2026, where
OpenStreetMap has its stop too). Both maps draw the change as
short stubs in the other network's colours, each ending in its line's badge
(`STUBS` in `tram-layout.js` and `map-layout.js`). A code the feed's trams use that
isn't here is a warning on `/admin/diagnostics`, and the stop isn't drawn: add
it to its stop, and a new stop to the layout too.

`walks` lists what's a short walk from a stop, for the planner: to change
there, or to walk instead of riding. Each has `metro` (a station in
stations.json) or `stop` (another stop here) and `minutes`, how long it takes
to get from one to the other, platform included. A pair goes on one of its two
stops, and works both ways. A stop with `metro` needs a walk to that station;
a walk needs no `metro`, which is only the map's official change. The minutes
are first guesses until checked on the spot: the straight line × 1.3 at 80 m a
minute, plus 2 to reach the platform. A walk to a metro station can have
`exit`: the Greek name of the station's exit it goes through, as in
street.json, when not every exit leads there (Syntagma's tram is reached only
by Αμαλίας/Εθνικός Κήπος). The Trip page then says to leave by it; without it,
it names none. A name street.json doesn't have with a place is a warning on
`/admin/diagnostics`, and the walk names no exit.

`stepFree` at the top is how every tram stop is reached from the street, with
positions.json's values (`yes`: step-free, how isn't recorded): every stop is
at street level, reached without steps (decision 101). A stop found to be
otherwise gets its own `stepFree`, which wins. The tram's stop pages say it on
each direction's card.

## suburban.json — the suburban railway's lines and stations

The suburban railway's timetable comes from railway.gov.gr, OSE's train site,
every night (`server/data/railway.js`, decision 41), and goes to the Trip
page's search and the subway planner as `trains.json`
(`server/data/build-suburban.js`). The site
doesn't name the lines, names each station by an id of its own and in Greek
only, and has no places for them, so they're here.

`lines` has A1 to A4, each with its `name`, `color` (the rider's; dark text
on the pills but A2's, see style.css) and the `corridor` of railway.gov.gr's
boards it takes: A1 and A2 `PIRAIR`, A3 `CHALKIDA`, A4 `KIATO`. A line with
`stopsAt` takes only the corridor's trains that stop there (A2: those at Ano
Liosia), and its corridor's line without it takes the rest.

`stations` has each station by an id of ours, with its names (Greek as OSE
writes it, English from OpenStreetMap, the metro's spelling where they share
a station, or else written in Latin letters), `ose`, every id railway.gov.gr
gives it (some have two), `coords`, where OpenStreetMap has it, and `metro`,
the metro station in stations.json it shares. Two stations with the same OSE
id need `lines`, the lines each is for: SKA is A2's `ska` and A3's `ska-a3`.
`walks` are as tram.json's: to a `metro` station or another `station` here,
in whole `minutes` (0 to the `metro` station it shares where both use the
same platforms: the Airport, Koropi, Paiania-Kantza and Pallini; a change
there is timed as one within a station, 3 minutes, and said as "Same
platform"), with a `note` in both languages where the way needs
saying (Piraeus's isn't signed; SKA's footbridge is easy to miss), and
`exit` as tram.json's, or a list of exit names: the walk goes through the
first that serves the ride's line (decision 102). Piraeus's is
`["Ακτή Κονδύλη", "Πλατεία Οδησσού"]`: the M1 is left by Akti Kondyli, the
M3 by Odissou Square. At a station that's two buildings, a ride on a line
none of them serves leaves by that line's exit nearest the train
(decision 73). A station
with `metro` needs a walk to it. The minutes are first guesses until checked
on the spot: the straight line × 1.3 at 80 m a minute, plus 2 to reach the
platform. `oasaTicket: false` marks a station OASA's ticket doesn't cover
(the airport, A3 past SKA, A4 past Magoula): a ride to or from it says it
needs a Hellenic Train ticket, and one to or from the airport the airport
ticket, with its prices from the Info page's `data.json`.

A train calling at an id that isn't here for its line is left out, with a
warning on `/admin/diagnostics`: add the station, its place from
OpenStreetMap included.

## airport.json — STASY's airport trains

STASY's timetable for the metro's airport trains (line 3, Dimotiko Theatro ↔
Airport), copied from its two PDFs (linked from its
[line 3 page](https://www.stasy.gr/δρομολόγια/γραμμή-3/), "from 24 June 2024").
The GTFS misses some of these trains (the last ones) or ends them early, at
Doukissis Plakentias, so the build adds them (`addTimetabled` in
`server/data/build-rail.js`): a GTFS train within 90 s of one at the airport
is that train and keeps the GTFS's times; the others run with these times,
every day.

Per line and direction (as in lines.json): `pdf` (the PDF's address) and
`sha256` (its fingerprint, `sha256sum file.pdf`), `serves` (the station only
these trains reach), `stations` (in travel order, exactly the line's) and
`trains`, each `{ "train": "332", "times": [...] }` with a time per station,
`HH:MM`, after midnight `24:05`. `checked` is when it was copied, `page` the
page that links the PDFs.

Once a week the nightly build checks that the page still links these PDFs
and that they're unchanged (`server/data/airport-check.js`). If not,
`/api/health` reports it (the health issue emails it) and `/admin/diagnostics`
says what changed; the trains here are still added. To update: download the
new PDFs, copy their times here (`pdftotext -layout file.pdf -` reads them),
set `pdf`, `sha256` and `checked`, and run `npm test`. The check runs again
on the next build.

