# 11. Real data first; timetable times marked

Decided 2026-10-28 · In force

## Situation

Wayhop started because trip planners that show only the timetable are
wrong in Athens: buses and trolleys rarely keep to it. Until October 2026
the rule was real data only. But a trip with a bus leg later on needs a
time for a bus OASA isn't predicting yet, since it only predicts buses
already on the road.

## Decision

- Live data always comes first.
- Where there is none yet, a timetable time may be shown, always with a
  small warning, and never looking like a live prediction.
- Meanwhile live data is asked for again, until it comes.

## What follows

- OASA's schedules give each trip's departure from the end of a line and its
  planned arrival at the other, not times at each stop
  ([86](0086-bus-line-pages-from-oasa-schedules.md)), so a timetable time at
  a stop along the way is an estimate. It shows as a clock time with "~", and
  the warning is in words, not colour alone ([13](0013-accessibility.md)).
- The line pages read OASA's schedules, once a week a line, at numbers agreed
  first ([86](0086-bus-line-pages-from-oasa-schedules.md)).
- The trip search's bus timetable is the open data's last feed, of August
  2026 ([30](0030-bus-timetable.md)), not OASA's schedules.

## Look again when

- OASA's schedules turn out too far from what really runs to be worth
  showing.
