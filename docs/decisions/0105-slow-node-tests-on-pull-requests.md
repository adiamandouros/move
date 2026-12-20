# 105. Tests with every change, no flaky tests, and when each kind runs, the slow Node tests left to the pull request

Decided 2026-12-21 · In force

## Situation

[Decision 20](0020-tests-and-when-they-run.md) ran every Node test before
each commit, "in a few seconds". By December the Node tests took about
19 seconds, and 8 of them took about 7 of those: the tram and suburban
planners' tests that plan between every pair of stations, each a few
seconds, setting the run's length as the test files run side by side. They
guard the planner's route counts, which a commit rarely touches (the
December 2026 review, QA-01).

## Decision

- New functionality comes with tests, changed functionality updates them,
  and a bug fix comes with a test that would have caught it, all in the same
  pull request ([CLAUDE.md](../../CLAUDE.md)).
- Test as early as possible: in Node if the code can run there, in a
  browser only for what needs one ([test/README.md](../../test/README.md)).
  A check is made once, where it costs least: a browser test doesn't repeat
  what a Node test checks, and a check whose result doesn't depend on the
  device or the language runs on one of them.
- A test that passes only on its second try fails the run.
- The server code's coverage may not fall below its floor (95% of lines,
  85% of branches, 93% of functions), and the floor is raised as the
  coverage goes up.
- What runs when:
  - before every commit: lint, type checks and the Node tests, in a few
    seconds, but those marked slow (`SLOW`, [test/support/slow.js](../../test/support/slow.js):
    seconds each, such as planning between every pair of stations);
  - before every push: the browser tests on one phone, without the checks
    of every page (`@every-page`: axe-core, the keyboard and 200% text on
    each page);
  - on every pull request: all of it, the slow Node tests included, each device (phone, desktop, iPhone)
    a job of its own, side by side;
  - every night, on `main`: all of it, every browser test twice more, and
    the live site.

## What follows

- A commit's checks take about 12 seconds, not 19.
- A commit that breaks only a slow test is caught on its pull request (or
  by `npm test` or `npm run check` run by hand), not before the commit.
  `npm test` with nothing set runs them all, so does the coverage run.
- A pull request waits for its slowest device, not for all three.
- A page's accessibility problem shows on the pull request rather than
  before the push; nothing reaches `main` without every check.
- The browser tests are still the slow part and where flaky tests come
  from.

## Look again when

- The commit's checks are slow again: mark the next slowest, or make them
  quicker.
- A slow test catches a commit's mistake on a pull request often enough
  that waiting for it before the commit would have been cheaper.
- The slowest device's job, or the flaky tests, cost more than they catch.
- The repository becomes private: three jobs would then cost GitHub
  minutes.
