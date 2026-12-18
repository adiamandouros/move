# 103. Accessibility is a requirement, and the live site is checked every night

Decided 2026-12-18 · In force

## Situation

[13](0013-accessibility.md) made accessibility a requirement. Its last
bullet put a **Check accessibility** button on `/admin/diagnostics`: it
opened six public pages in each language in a hidden frame and ran axe-core
on each once its live content had come. Nothing reminded anyone to press it,
and no test pressed it.

The December 2026 review found that it had stopped working:

- Since 26 November, Home no longer had what the button waited for, so it
  waited 15 seconds and marked Home incomplete every time.
- The site's Content-Security-Policy allows no frames (`frame-src 'none'`).
  Live, the policy is only reported, so the button ran, and each frame it
  opened was reported as a violation. With the policy enforced, as on the
  test site, the button hangs on its first page.

Meanwhile the browser tests run axe-core on every page, with test data, on
every pull request, and the nightly live run (`test/live/`) already opened
Home on wayhop.gr and ran axe-core on it.

## Decision

- Every page meets WCAG 2.2 level AA: clean under axe-core, usable with the
  keyboard alone and with a screen reader, at 200% text, in light and dark,
  in both languages.
- New pages get the axe-core, keyboard and 200% text checks automatically
  ([test/browser/](../../test/browser/README.md)). Contrast is checked from
  the colour tokens (`test/accessibility.test.js`).
- Meaning is never carried by colour alone, nor by a picture alone: each
  map has a list of its stations beside it.
- A region that refreshes by itself, like a stop's arrivals, isn't a live
  region; what screen readers need to hear is said once, through
  `announce()` in [html.js](../../public/js/core/html.js).
- **The live site is checked with axe-core every night**, in the live run
  ([live.spec.js](../../test/live/live.spec.js)). It checks the pages the
  button checked, in both languages, each once its live content has come:
  - Home with its status;
  - the subway planner with a route that has a change;
  - Info with every section open;
  - the offline page and the not-found page;
  - the bus page with OASA's live times, in the test that already opens it.

  A page whose content doesn't come is checked as it is, and another test
  reports what's missing. A failure opens the "nightly" issue, like any
  other.
- The button goes, along with its section and the route that served
  axe-core to the admin pages. axe-core is a development dependency only.

## What follows

- The nightly asks OASA no more than before: Home is opened twice, as the
  test it replaces did, and the bus page once.
- What the button had and the nightly doesn't: a check right now, on the
  owner's own phone with its own location. `npm run test:live` runs the same
  checks on demand.
- No page uses frames, so the policy keeps `frame-src 'none'` everywhere,
  the admin pages included.

## Look again when

- The WCAG version Wayhop follows changes.
- A page can only be checked with something the nightly doesn't have, such
  as a real phone's location.
