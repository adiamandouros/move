# 88. A place in a link to the Trip page

Decided 2026-12-04 · In force

## Situation

The Trip page started with "addresses aren't kept": not in the page's
address, so not in the browser's history, a bookmark or a link
([23](0023-trip-page.md)). It keeps the trip on the device instead
([49](0049-trip-kept-for-the-session.md), [58](0058-trip-ride-kept.md)).
Since [81](0081-home-is-near-you.md), Home's starred stations open it with
`/trip?to=<station>`, taken out of the address once read, but a link could
name nothing else. Everything that hands Wayhop a place (another site, an
app's share menu, a navigation link) ends in "open the Trip page to here",
and a bus line page's "Trip from here" (design G,
[86](0086-bus-line-pages-from-oasa-schedules.md)) needs a bus stop as From.

Agreed with the rider on 4 December 2026, every option as recommended.

## Decision

- **A link may name each end, From and To**: a station by its key, as
  before (`/trip?to=syntagma`), or a point with its name
  (`/trip?from=37.94211,23.64674&from-name=ΠΕΙΡΑΙΑΣ`, `to` and `to-name`
  the same). A point is planned to as a place picked from the list; with no
  name it's called by its coordinates. Typed addresses aren't looked up
  from a link (Links · 2 may need them, when it's known what other apps
  share).
- **In the query (`?`), not the fragment (`#`)**: it's what other sites and
  apps send, and the only form Android's share menu can. So the place
  reaches the server with the page, and the host's web server logs it as it
  logs every page's address. Wayhop's own code records nothing of it, and
  the privacy page says so.
- **Read once, then gone from the address** (`history.replaceState`), as
  station links already were: the trip is then kept as any other, on the
  device, and a reload doesn't set it over what was typed since. Wayhop
  still never writes the rider's own trip into its address.
- **Only in Attica**, the area address search covers, as a box
  (35.8-38.4 N, 22.8-24.2 E): a point outside it, or a station Wayhop
  doesn't know, isn't set, and its field says the link's place can't be
  planned with.
- **A linked From turns My location off**, as a start typed or picked does;
  a link with only To starts from My location, as before.
- **One module makes and reads the links** (`/js/core/trip-link.js`), so
  Home's stars, the line pages' "Trip from here" and the Trip page agree.

## What follows

- A bus line page's "Trip from here", beside the stop's stations, opens
  the Trip page from the stop picked (its place and name), To empty.
- Other sites and apps can link to a trip to anywhere in Attica.
- Sharing a trip from the Trip page (version 1) can write the same link,
  when it's designed; nothing shares one yet.
- Android's share menu (Links · 2) can open the Trip page with a place,
  once it's known what apps share.

## Look again when

- Links · 2 needs typed addresses looked up from a link.
- Sharing a trip is designed: whether it writes these links, and what the
  page says before sharing an address.
- Attica's box lets through too much that isn't Wayhop's (the Peloponnese
  coast, Evia), or Wayhop plans beyond Attica.
