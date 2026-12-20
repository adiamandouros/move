# 104. The tools listed in one place, and the site's strings in one table

Decided 2026-12-20 · In force

## Situation

The four tools (Trip, Subway, Buses, Info) were plugins: the server read
every `tools/<id>/` folder at startup, each with a `tool.json` giving its
address, place in the navigation, names in both languages, what it keeps
offline and which other tools' strings it "borrows". A generic step turned
each into a page.

The December 2026 review found that the plugin layer didn't pay for itself:

- There were two ways to declare a page: Home, Offline and the text pages
  were plain entries in `registry.js`, the tools came through `loadTools()`.
  The generic step carried three Info-only special cases, and the field
  `rail` was only ever Info's.
- The boundary leaked: pages looked tools up by hard-coded id (`'info'`,
  `'subway'`, `'buses'`), and the list of tools was passed through nine
  functions only so that station and line pages could fetch other pages'
  strings.
- The eight strings files were already one table: every key starts with
  what it's for (`trip.`, `stations.`, `line.`…), no key is in two files,
  and the tests already merged them into one. Yet five places merged a
  page's own set again, and each page's set was worked out twice per render.

No new tool has been added since the first four, and none is planned.

## Decision

- **The tools are a list in code**, `TOOLS` in
  [registry.js](../../server/pages/registry.js): id, icon, and what differs
  (works offline, the data it keeps, the strings it sends, an ad slot).
  Each still has its folder: `page.hbs`, `strings.json`, `client/`. The
  Info page's `data.json` is read once, as `INFO`. `tool.json` is gone.
- **A tool's names are strings** in its own `strings.json`:
  `tool.<id>.title`, `.short`, `.description`, `.page-title`,
  `.page-description`.
- **The site's strings are one table per language**, `STRINGS`, built once
  at startup from every strings file, with the prices they name filled in
  from Info's fares. Every view gets the whole table.
- **A page names the strings its scripts need by the start of their keys**
  (`send: ['trip', 'subway', 'buses']` for the Trip page, decisions 46 and
  48), beside the shared ones every page sends. That replaces `borrows`.
- **Every strings file has the same keys in English and Greek, and no two
  files share a key** (`test/strings-sent.test.js`). English no longer
  stands in for a missing Greek string, so the test is what keeps Greek
  pages whole.

## What follows

- Adding a tool means a folder and a line in `TOOLS`, not only a folder
  ([tools/README.md](../../tools/README.md)).
- Every page, the service worker's lists, the manifests and the sitemap are
  the same as before, byte for byte. The one change: bus line pages no
  longer send `stations.breadcrumb`, which no script reads.
- A string key in two files would quietly lose one text; the test catches
  it before it ships.

## Look again when

- Tools are added often enough that a line in `TOOLS` is a step people
  miss.
- A page's scripts need strings that don't share a start with any one file.
