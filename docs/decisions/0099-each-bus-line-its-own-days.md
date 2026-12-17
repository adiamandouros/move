# 99. Bus line pages, timed by OASA's schedules, on each line's own days

Decided 2026-12-15 · In force

## Situation

A bus line's page ([86](0086-bus-line-pages-from-oasa-schedules.md)) shows
its buses on three kinds of day, each a button: weekdays, Saturday and
Sunday. OASA's day types aren't always those. Since #394 a line runs, on a
day, the trips of every day type covering it, added up, and its weekday is
the one whose buses most weekdays share. A weekday with other buses isn't
shown: on the 811's Wednesday, its page shows the other weekdays' buses.

In OASA's schedules of 10 December 2026, the 291 lines' days of the week,
grouped by the buses that run on them (every line code's, added up):

| Days with the same buses | Lines |
|---|---|
| Mon-Fri · Sat · Sun | 248 (on 5 no buses on Sunday, on the 204 none on weekdays) |
| Mon-Fri · Sat and Sun | 25 (18 with no buses at the weekend; the 052, 123, 326, 819, Χ93, Χ96 and Χ97 the same buses both days) |
| Mon-Thu · Fri · Sat · Sun | 5: the 051, 171, 750, 868 and 870 |
| Mon, Tue, Thu, Fri · Wed · Sat · Sun | the 811 |
| Mon · Tue-Fri · Sat · Sun | the 831 |
| Mon-Sat · Sun | 4: the 142, 162 and 604 (no buses on Sunday), the 310 |
| Mon-Fri and Sun · Sat | 2: the 316 and Χ14 |
| Every day | 4: the 024, 400, 865 and Χ95 |
| Mon-Thu and Sun · Fri and Sat | the Χ26 (no buses on Friday and Saturday) |

So 7 lines show the wrong buses on one weekday, mostly a street market's
day: on it the line's own code runs part of the day and a code on the
market's detour the rest. And 18 more show two or three buttons with the
very same buses, 18 others a Saturday and a Sunday both with no buses.

Agreed with the rider on 11 December 2026: each line gets buttons for its
own days, with #394 as the small fix first. On 15 December 2026, the
proposal below: every line's days with the same buses together, not only
the market's weekdays; a day with no buses still a button; two days in a
row a range too ("Sat-Sun").

## Decision

Everything [86](0086-bus-line-pages-from-oasa-schedules.md) decided stands,
the numbers asked of OASA too, but for its kinds of day and, since 16
December 2026, where another line code's route counts:

- **A line's days are its own**: the days of the week with the very same
  buses, in both directions and on every line code, are one day on its
  page, and each is a button, in the order of the week from Monday. A day
  with no buses is one too, and says so, as now.
- **Their names**: a line whose days are weekdays, Saturday and Sunday
  keeps today's "Weekdays · Saturday · Sunday"; one running the same every
  day has "Every day". Any other line's buttons all take the days' short
  names, two or more in a row a range (DESIGN.md's, unspaced), the others
  with commas: "Mon-Thu · Fri · Sat · Sun", "Mon-Tue, Thu-Fri · Wed · Sat ·
  Sun", "Mon-Fri · Sat-Sun". In Greek "Καθημερινές · Σάββατο · Κυριακή",
  "Κάθε μέρα", "Δευ-Πέμ · Παρ · Σάβ · Κυρ", "Δευ-Παρ · Σάβ-Κυρ". Screen
  readers hear the days whole ("Monday to Thursday", "Saturday and
  Sunday"), as they hear minutes, and the whole line's heading says them so
  ("The whole line, Monday to Thursday"), the day with Sunday with "and
  holidays".
- **Today's** is the day with today's day of the week. On a holiday
  (OASA's word, else the calendar, as before), Sunday's.
- **The buses not on their way yet** at a stop
  ([87](0087-buses-not-yet-on-their-way.md)) are today's too: on the 811's
  Wednesday, the Wednesday's.
- **Another line code's route counts however far it runs past the line**
  (corrected in place on 16 December 2026): it goes on the direction it
  shares the most stops with, in order, two at least, even where most of
  its own stops are off the line. 86's "the direction most of its stops are
  on" had been built as at least half of the route's own stops, which left
  out 9 routes that are the line's own buses running on past it: one a day
  each into the centre (the 164 and the 416 to Akadimia, the 728 to Larissis
  station, the 730, the 806 and the 822 to Omonia), to a school (the 727) or
  to Aspropyrgos (the 866, Monday to Saturday), and the 871Τ's loop by
  Elefsina, 3 a weekday and 4 on Saturdays and Sundays. A page says where
  such a way starts and ends, as for a short working, with OASA's note on
  the trip. The 871Τ's loop starts and ends at Piraeus, as the line does, so
  its whole-line facts count it: its Sunday's first bus is the 08:40, and
  its ride 45-105 minutes.

## What follows

- Nothing more is asked of OASA. The build's warning of weekdays not shown
  goes; the day types it can't read or leaves out for a newer one are still
  said.
- `bus-schedules.json` keeps each line's days and their buses (its
  schema 3). After a deploy the server reads the file before it (weekdays,
  Saturday and Sunday) until the night's build makes the new one; one from
  before ways (schema 1, before 3 December 2026) is no longer read.
- A line has one to four buttons on the schedules of 10 December 2026: the
  024, 400, 865 and Χ95 one, "Every day"; the 051, 171, 750, 811, 831, 868
  and 870 four.
- Not every such day is a market's: the 051's Friday has more buses than
  its other weekdays (118 trips against 104), on no detour.
- A line timed by the August feed takes each day of the week as the feed
  has it, grouped the same way (no line is, since 10 December 2026).
- The Trip page is unchanged: its buses are timed by the August feed
  ([30](0030-bus-timetable.md)).

## Look again when

- OASA's summer schedules come: their day types may group the days
  otherwise, and the names should still fit.
- A line gets five buttons or more.
- Riders need to know why a day differs (the market): the detour's route
  name says so, and the page could say it.
- Everything in [86](0086-bus-line-pages-from-oasa-schedules.md)'s "Look
  again when".
