# 90. Shared hosting, with the app kept awake

Decided 2026-12-06 · In force

## Situation

Wayhop runs on shared cPanel hosting (CloudLinux, LiteSpeed) in Germany,
with Node 20, beside the account's other apps
([12](0012-shared-hosting.md) said how it fits).

LiteSpeed's release of 26 November 2026 changed its `lsnode.js`, which
starts the app: it now stops an app that has had no request for 5 minutes
(`LSAPI_PGRP_MAX_IDLE`, 300 on the host), and every process the app
started with it, and the next visitor starts it again. Until then Wayhop
ran without a break. By 6 December it had stopped Wayhop 782 times
(`stderr.log`), and:

- 12 of the 27 data builds of 100 s or more (25 November to 5 December,
  `data/local/build.log`) were stopped part way, after 5 to 12 minutes, all
  in the bus-network fetch; each next try asked OASA for the lines' routes
  again, roughly 4,000 requests in 11 days that `/admin/usage` didn't show,
  as it counted only each day's last fetch. The 15 that finished took 4 to
  11 minutes.
- The bus-pass collector ([26](0026-bus-pass-collector.md)) asked about
  4,200 times a weekday until 24 November, and 2,200 to 3,300 since
  (53 to 79%): it only runs while the app is up.
- The 04:30 build never ran: it starts at the first visit after the bus
  network is 20 hours old instead.

Agreed with the rider on 6 December 2026, as recommended.

## Decision

Wayhop fits the host:

- **The app stays up with no visitors**, as it did until 26 November: it
  sets `lsnode.js`'s idle limit to never before it listens (`stayAwake()`
  in [config.js](../../server/config.js); `lsnode.js` reads it then,
  and 0 is never). The collector, the nightly build and the process guard
  work with no one on the site. It costs the memory the app holds, about
  170 MB, all day, more while a build runs.
- **Every request of the nightly fetches is counted as it's made**
  (`data/raw/oasa/requests.json`), so `/admin/usage` counts a fetch stopped
  part way too.
- **No top-level `await`** anywhere `server.js` imports: LiteSpeed starts
  the app by `require()`-ing it, and one such `await` took the site down
  on 19 October 2026 (`test/startup.test.js`).
- **Every file's address carries its version** (`?v=`, `assets.js`), since
  LiteSpeed serves `public/` itself and lets browsers keep files for a week.
- **No `npm` in the app's folder**: `node_modules` is a link the host
  manages, so a deploy installs through cPanel's own tool
  ([cpanel-deploy.sh](../../scripts/cpanel-deploy.sh)).
- **The account may run 100 threads**, all its apps together, about 11 per
  Node app; at the limit nothing new starts, not even cPanel's Node.js page.
  Copies of apps left running after a restart filled it twice. The newest
  copy of Wayhop stops its own older copies, a deploy stops the copies from
  before it, and a data build ends with `process.exit()`, since the host
  preloads LiteSpeed's `lsnode.js` into it, which kept builds running for
  hours. One still running after **25 minutes** is stopped, more than twice
  the longest build measured, and by when its lock counts as left behind
  ([processes.js](../../server/processes.js), #138, #146). `/api/health`
  warns from 70 threads.
- **No system cron**: the nightly build is scheduled inside the app.
- **Only a few outgoing ports are open**, which decided the relay's port
  ([proxy/README.md](../../proxy/README.md)).

## What follows

- Some code exists only for the host: the process guard, staying awake,
  the deploy script, and their tests.
- A restart still stops a running build with the app; the next build picks
  up the route stops already saved.
- `/admin/diagnostics` shows since when the running copy has been up: one
  started after the last deploy, with no restart, says the host stops it again.
- Node 22's features wait until the host offers it.

## Look again when

- The account's memory limit is reached with Wayhop's copy idle, or the
  host asks for apps to sleep.
- `lsnode.js` changes how it reads the idle limit, or the copy keeps
  restarting with no deploy.
- One of the account's limits is reached.
- A host with Greek addresses, at a price that makes sense, would also make
  the relays unnecessary ([27](0027-oasa-direct-first.md)).
