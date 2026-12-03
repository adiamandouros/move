# 87. Buses not on their way yet, by the timetable

Decided 2026-12-03 · In force

## Situation

OASA predicts the buses already running: a bus still waiting at its line's
first stop isn't in its answer. A stop half an hour down a line never sees
the bus leaving the end in five minutes, so the Buses page said "No upcoming
arrivals" for a line that was about to come. Since
[86](0086-bus-line-pages-from-oasa-schedules.md), OASA's current schedules
are in `bus-schedules.json`, with each trip's way and when it leaves its
first stop, so the time it reaches any stop can be worked out (an estimate,
"~", [11](0011-real-data-first.md)).

Agreed with the rider on 3 December 2026, both options as recommended.

## Decision

- **A stop's buses not on their way yet are shown, by the timetable**: for
  each line and direction calling at the stop that OASA shows no bus for,
  its next ones by the timetable that haven't left their way's first stop
  yet, due within 60 minutes, at most two, marked "~". Not one that ends
  at that stop.
- **One that should already be on its way and that OASA doesn't show isn't
  coming**, as on the Trip page ([72](0072-trip-first-way-by-live-times.md),
  [83](0083-other-ways-on-a-ride-only-sooner.md)): it's not shown.
- **Where**: in an opened stop on the Buses page and in Home's nearest
  stop ([81](0081-home-is-near-you.md)), after OASA's buses, under a quiet
  line saying "Not on their way yet, by the timetable", one row a line and
  where it goes as OASA's are ([79](0079-a-bus-stop-is-a-line-over-its-buses.md)).
  A closed stop's row still shows only OASA's next bus. On a line's page,
  "Next here" with no live bus of the line shows the same ones (before
  OASA has answered, or when it can't, the timetable's next two).
- **Worked out by the server** with each stop's answer from
  `/api/arrivals` (`scheduled`, beside OASA's `arrivals`), from
  `bus-schedules.json` and `bus-lines.json`. **Nothing more is asked of
  OASA**, and no file grows for the browser.

## What follows

- With OASA down, a stop shows "Live times are unavailable" and still its
  buses not on their way yet.
- Between 04:00 and 04:30 the next day's first buses aren't offered yet (a
  day's buses run from 04:30, [86](0086-bus-line-pages-from-oasa-schedules.md)).
- A line timed by the August feed (OASA's schedule not fetched yet) offers
  the feed's times, as its page does.
- The Trip page is unchanged: its buses are timed by the August feed
  ([30](0030-bus-timetable.md)).

## Look again when

- The buses seen passing ([26](0026-bus-pass-collector.md)) show the ones
  offered often don't come, or come far from "~".
- OASA starts predicting buses before they leave.
