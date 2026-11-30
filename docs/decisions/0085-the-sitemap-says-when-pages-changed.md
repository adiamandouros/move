# 85. The sitemap says the day each page last changed

Decided 2026-11-30 · In force

## Situation

Search Console on 30 November 2026: 290 of the sitemap's 368 pages indexed,
but Google reads them again slowly. It had last read the English Syntagma
page on 19 October and the Greek one on 29 October, so its copy was older
than most of the station pages' work and the new titles. It makes about 27
requests a day to wayhop.gr, scripts included.

A sitemap can give each page a `<lastmod>`, the day it last changed. Google
uses it to choose what to read again, but only while the dates prove right:
a date that moves when nothing a reader would notice changed teaches it to
ignore them.

## Decision

Agreed with the rider on 30 November 2026, from a proposal with measured
numbers; every option as recommended.

- **A page changes when its title, description or content does**: what
  search engines read. Not the layout around it (the navigation, the
  scripts' versions, the ads), which would change every page at once.
  Two drawings of all 368 pages from the same data are identical, so
  nothing changes by itself.
- **A suburban station's rows by date don't count.** They move on every
  day ("Today, Mon 30/11"), so all 92 suburban pages would change daily
  and draw Google's few requests away from the metro's pages (85% of the
  impressions, against the railway's 12%). Its page is fingerprinted
  without them (`steadyContent`); the page itself is unchanged.
- **A pass over every page** draws each one's text, keeps a fingerprint of
  it and nothing else, and gives a page whose fingerprint changed that
  day's date (Athens). Measured: 0.5 s for all 368 here, the heap at most
  0.3 MB larger meanwhile, nothing kept. It doesn't use the station pages'
  cache, which with all of them in would hold about 25 MB of heap.
- **One page at a time**, letting visitors' requests be answered between
  pages: the server is never held for more than one page (17 ms at most
  measured). Drawn in one go, the pass held every request for all of it
  (0.7 s here); on GitHub's busy runner the Trip page's address search
  waited past its 10 seconds and gave up, which the browser tests caught.
- **It runs 5 minutes after the server starts** (a deploy can change any
  page; not at the restart's busy moment), **then looks every hour** and
  passes only when rail.json, trains.json or the day changed: about two or
  three times a day, plus one a deploy. Reading the sitemap only reads the
  dates; it never draws a page.
- **The dates are kept in `data/local/page-dates.json`** (about 26 KB),
  written only when one changes. A missing or broken file starts again:
  the next pass dates every page that day.
- **A pass that can't draw a page stops and keeps every date**, saying so
  in the log, rather than dropping the pages it couldn't draw. Before the
  data's first build it waits, for the same reason.

## What follows

- The first pass after this deploy dates every page that day, which is
  near enough: #348 changed every page's title on 30 November.
- A deploy that changes a view or a string a page shows dates that page
  the day it starts; one that changes only scripts or the layout dates none.
- A change in the hour before midnight may be dated the next day.
- Nothing is asked of OASA or anyone else.

## Look again when

- A page gains another part that changes by itself (a date, a count, "now"):
  it needs a `steadyContent` too, or it will be dated every day.
- Google's crawl stats show it reading the suburban pages too seldom for
  their trains, or the dates are ignored (Search Console says so).
