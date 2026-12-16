# 100. The Info page's maps: a station opens its own page

Decided 2026-12-16 · In force

## Situation

The Info page has schematic maps of the metro, the tram and the suburban
railway ([54](0054-suburban-railway-map.md)), each with a list of its
stations by line. A metro or railway station, tapped on a map or picked
from its list, opened the subway planner with that station as the
destination. The tram's stops opened nothing.

Every station has a page of its own, the tram's and the railway's since
[55](0055-tram-and-suburban-station-pages.md): its trains, the walks to
the other networks, and "Plan a trip from here" and "Plan a trip to here".
Info's maps didn't lead to those pages; 55 left that for later.

The rider's call of 6 December 2026, from a look at the station pages: a
station tapped on Info's maps opens its page instead.

## Decision

Everything [54](0054-suburban-railway-map.md) decided stands, except where
a station leads ([map.js](../../tools/info/client/map.js)):

- **A station on any of the three maps opens its own page**, on a tap or a
  click, and the list beside each map links to the same pages: the metro's
  at `/subway/stations/<id>`, the tram's at `/tram/stops/<id>` and the
  railway's at `/suburban/stations/<id>`, each by its own network's id
  (`STATION_PAGES` in `public/js/core/metro.js`), in the page's language.
- **The tram's stops too**: its map and list lead to their pages, as the
  others do.
- The maps' help says to tap a station to open its page, or to pick one
  from the list.

## What follows

- From Info, directions to a station take one more tap: "Plan a trip to
  here" on its page. That button opens the planner as Info's map used to,
  with the railway switched on for a railway station.
- The railway's map draws the stations of every date `trains.json` holds;
  its pages come from the first date with trains. A test keeps every
  station on the map a station with a page.
- The lists are drawn in the browser when a map's part is opened, so
  search engines don't follow these links. The pages reach them through the
  sitemap and the station indexes, as before.

## Look again when

- Riders want directions from the map in one tap: a station on the map
  could then offer both, its page and directions to it.
- The lists of stations are drawn on the server, so search engines see
  their links.
