# 96. The trip page: near the end of service, the last chance to get there sooner first, "Leave by …"

Decided 2026-12-15 · Replaced by [97](0097-a-lost-pick-said-briefly.md)

## Situation

The next half hour's answer ([33](0033-trip-half-hour-answer.md), its ways
as [95](0095-slower-ways-as-cards.md) and those before it keep them) puts
its ways in order by the median over its 16 departures of what each costs
by the weights, a departure a way isn't found for costing all there is.
A way found for fewer than half the departures sinks below any found for
more, however much sooner it gets there.

On the ride back of 14 December 2026, at 23:34 from the Agia Paraskevi
tram stop to Korydallos: the first card was the T6 south, the X96 and the
400 night bus, home at 01:30. The T6 to Syntagma and the M3 got home at
00:43, but only leaving by 23:48, when the last M3 from Syntagma (00:23)
could still be caught: found for 8 of the 16 departures, its median was
"not found", and it came after the night bus, found for 13. The rider took
the M2 and the M3 and was home at 00:19.

Measured on 15 December 2026, on 150 random trips within 10 km of
Syntagma (the live data of Monday 14 December), counting the trips with
an answer:

- A way caught leaving now, never found after some departure of the
  half hour, and more than a tie (3′) sooner than the first card: on 26
  to 41% of the answers, by day as by night. By day these are the
  search's gaps (it leaves out a way it finds no better than others), not
  ways that can't be caught.
- The same, but only where the way's own lines can't be ridden for a
  later departure, as they've stopped for the night: on 30 to 40% of the
  answers from 22:30 to 00:30, getting there a median 11½′ to 15′ sooner
  up to 23:30 and 39′ to 45′ sooner after midnight (up to 76′); on 2% at
  13:00, 1% at 18:00 and 13% at 21:00 (bus lines ending). In about 80% of
  the night's, that way wasn't among the 3 shown at all.

The rider's call of 15 December 2026: the rule and its words, "Leave by
23:48: the last chance to get there this way."

## Decision

Everything [95](0095-slower-ways-as-cards.md) decided stands, and:

- **Near the end of service, the last chance to get there sooner comes
  first.** In the next half hour's answer
  ([answer.js](../../tools/subway/client/answer.js), `lastChance`), a way
  that can be caught leaving now (the first departure), whose own lines
  can't be ridden for some departure of the half hour after the last it's
  found for, and that gets there more than a tie (3′) sooner than the way
  the half hour stands for leaving now, or that way can't be caught now:
  shown first while it can be caught, the way the half hour stands for
  next, then one other (3 in all, as before). Of several, the soonest
  there, then the least by the weights.
- **Said above it.** "Leave by 23:48: the last chance to get there this
  way." in place of "It depends on when you leave.", the time the last
  departure that catches it. A minute past that time, as every departure
  of the half hour, it's gone and the line with it; the way the half hour
  stands for is first again, said as before. Not said when another way is
  first (one the rider took, one that leads by OASA's live times).

## What follows

- For OASA, nothing: 3 ways shown, as before.
- The search rides each way's lines again for the departures after its
  last, only for ways sooner than the first card leaving now: 0.01 ms a
  half hour at the median on a laptop, 0.66 ms at most (56 answers at
  23:00 and 13:00), against about a second for the half hour itself.
- On the trip of 14 December at 23:34, replayed: T6 to Syntagma and the
  M3, home 00:43, "Leave by 23:48", first; the night bus next. At 23:37,
  where [94](0094-boarding-towards-the-next-stop.md)'s following would
  have planned again: the same, "Leave by 23:47".
- Up to 10 minutes after its time has passed (the half hour is worked out
  again every 10 minutes), 2 ways are shown, not 3.
- A way whose lines don't stop but that the search finds only early in
  the half hour still sinks, as before (Trips 14 Dec · every departure).

## Look again when

- Riders leave by the time said and miss the way (the walk or a change
  longer than planned).
- A night's last trains move in the timetable, or run late often enough
  to miss the change the way needs.
- Every way of the half hour is timed on every departure (Trips 14 Dec ·
  every departure): the rule may then fold into the order itself.
