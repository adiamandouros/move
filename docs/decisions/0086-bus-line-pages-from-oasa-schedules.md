# 86. Bus line pages, timed by OASA's schedules

Decided 2026-12-03 · Replaced by [99](0099-each-bus-line-its-own-days.md)

## Situation

The search audit of 30 November 2026 found no page for any bus line: a
line opened on the Buses page (`/buses?line=040`) names `/buses` as its
page, so a search for "040 δρομολόγια" or "Χ95 ώρες" finds nothing of ours.
People searching a line want its first and last bus, how often it runs,
its stops and its times, and the next bus.

The only bus timetable Wayhop had is OASA's open-data feed of August 2026
([30](0030-bus-timetable.md)). Asked by hand on 3 December 2026 (7
requests), OASA's live service has its current schedules, and the feed
turns out a summer service:

| | OASA, winter | August feed |
|---|---|---|
| 040 on a weekday, each way | 123 and 125 trips | 92 and 96 |
| 550 on a weekday, each way | 102 and 96 trips | 73 and 80 |
| 040 at night | every 30' | about every 40' |

What the live service gives, for each of OASA's line codes:

- its day types (`getScheduleDaysMasterline`): the 040 has a winter
  weekday, Saturday and Sunday;
- each day type's schedule (`getSchedLines`): every trip's departure from
  its end and its planned arrival at the other. Not a time at each stop,
  and not which of the line's routes a trip takes;
- today's schedule (`getDailySchedule`), which says which day type OASA
  runs today.

OASA has 474 line codes for our 291 line numbers: a short working ("from
Omonia") or a night service can be a line code of its own, with its own
schedule. A line number's own code is the one bus-lines.json takes
([9](0009-bus-network-from-live-api.md)). And one code can run on several
routes: the 040's night buses towards Syntagma take route 3924, "[22:00-06:00]",
which calls at Zappeio too.

Agreed with the rider on 2 and 3 December 2026: the page, its design
(the line-page canvas's G), and the numbers below.

## Decision

- **A page for each line**, in each language
  ([3](0003-languages.md)): `/buses/040`, `/el/buses/040`. Line numbers in
  Greek letters are written in Latin ones, as stop names are (`latinName`):
  `/buses/x95` for the Χ95, `/buses/a10` for the Α10, each of the 291
  different. The same page is the Buses page's live view of the line, so a
  link to `/buses?line=040` is moved there for good (301). It's drawn on
  the server ([2](0002-server-rendered-pages.md)), in the sitemap, and dated
  as [85](0085-the-sitemap-says-when-pages-changed.md) says.
- **Its times are OASA's schedules**, fetched by the nightly data build and
  kept as `bus-schedules.json`, checked like the other files. Where OASA has
  no schedule for a line, the August feed's are used, and the page says so.
- **A line's times are its codes'**: its own code's, and its other codes'
  (short workings, "ΑΠΟ ΣΤΑΣΗ ΚΑΡΑΒΟΣ"), each on the direction most of its
  stops are on. A short working's trips count at the stops they call at. A
  direction's trips on a second route are matched to it by the hours in the
  route's name ("[22:00-06:00]"), and marked with the stops only they call
  at; where no name has hours, all of them are the main route's, and so are
  those of a route for some days of the week (a market's, "κάθε Πέμπτη
  05:00-17:00"), as the hours alone can't tell its trips. OASA's notes on
  trips ("ΤΟ ΔΡΟΜΟΛΟΓΙΟ ΕΚΤΕΛΕΙΤΑΙ ΑΠΟ ΣΤΑΣΗ …") are kept and shown with
  them. A day runs from 04:30 to 04:30, so the night's buses are the day's
  last.
- **A time at a stop along the way is an estimate**, shown with "~"
  ([11](0011-real-data-first.md)): the trip's departure plus the share of
  OASA's planned ride the timetable ([30](0030-bus-timetable.md)) gives to
  the way there, with the rides we measure where we have them.
- **Today's day type is OASA's**: once a day, today's schedule of one line
  that runs every day (the 040) says whether OASA runs a weekday, Saturday or
  Sunday. Without it, a Greek holiday is a Sunday.

**Our load on OASA**: everything [50](0050-trip-follows-the-ride.md) and the
decisions after it set stays, and:

- **Each line code's day types and schedules are asked for once a week**, a
  seventh of the line codes each night, the oldest copies first: one request
  for its day types and one for each day type's schedule, about 4 a code.
  For the 474 line codes, about 1,900 requests a week, about 270 a night,
  and one a night for the list that ties line codes to OASA's master lines
  (`webGetLinesWithMLInfo`), which the schedule calls need.
- **At one request a second**, after the night's bus network, in the data
  build, with its retries: a failed request is tried again after 10, 30 and
  60 seconds, and one still failing stops the night's fetch. The next night
  picks up where it stopped.
- **One request a day** for today's day type.
- **A line page's stop, as Home's** ([81](0081-home-is-near-you.md), the
  numbers agreed for the line page on 3 December 2026): the page always has
  a stop picked (the nearest, one picked, or the line's first), and its live
  times are asked for when it's picked, then on the Buses page's tiers (32 s
  when its next bus is within 10 minutes, 62 s within 20, 122 s otherwise),
  one stop at a time, only while the page is in sight and was touched in the
  past 10 minutes. At most about two requests a minute for an open page,
  each stop shared with everyone by the server's 30-second cache. Its
  requests say `&for=line`, counted apart on /admin/usage.

So the night's requests go from about 580 (the network, about 10 minutes)
to about 850 (about 15 minutes).

## What follows

- A line page asks for its stop's live times without a tap (above); a
  page opened from a search and left alone asks for one stop, then at most
  every 32 seconds for 10 minutes.
- The schedules are asked for directly. The relays don't pass these calls
  ([27](0027-oasa-direct-first.md)); while direct access fails, the night's
  fetch stops and the kept schedules are used.
- The first week fills the schedules a seventh at a time: until then, a line
  not fetched yet shows the August feed's times, saying so.
- When OASA changes season (summer), a line keeps its old schedule until
  its night comes round, a week at most.
- The trip search still times buses by the August feed
  ([30](0030-bus-timetable.md)), so a "~" time on the Trip page can differ
  from the line page's.
- The sitemap grows by 582 pages, two for each line.
- OASA's day types aren't always a weekday, Saturday and Sunday (seen in the
  first fetch, 3 December 2026): the 051 has Monday to Thursday, Friday,
  Saturday and Sunday, the 142 one for Monday to Saturday, some lines one
  for all days. Each is read by the days its name says. On a day, OASA runs
  every day type that runs on it, added up (its schedule of 10 December
  2026 had the 750's Monday to Thursday and Monday to Friday trips both),
  and of two for the very same days only the newer (the 724's). A street
  market's day is often a day type of its own: the line's own code runs
  part of that day and a code on the market's detour the rest (the 811's
  Wednesday, the 750's Friday). Each kind of day is one day: Saturday,
  Sunday, and the weekday whose buses most weekdays share. A weekday with
  other buses isn't shown: on the 051's Friday, the 811's Wednesday or the
  831's Monday the page has the line's other weekdays' buses (8 lines in
  the fetch of 10 December 2026, each named in the build's warnings).
  Showing them, more kinds of day, would change this decision.

## Look again when

- OASA's schedules turn out far from when buses pass (the bus passes,
  [26](0026-bus-pass-collector.md)).
- The trip search should take OASA's schedules too.
- A season's change shows lines on the wrong schedule for too long.
- OASA publishes limits of its own, or answers the schedule calls slowly.
- /admin/usage shows the line pages' stops asked of OASA growing beyond the
  Buses page's: the tiers or the idle pause may need to be stricter for them.
