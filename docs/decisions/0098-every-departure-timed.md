# 98. The trip page: each way of the half hour timed on every departure, and a decision on the way only when it stays on the first way

Decided 2026-12-15 · In force

## Situation

The next half hour's answer ([33](0033-trip-half-hour-answer.md)) searches
16 departures, every 2 minutes, and makes a row of each way it finds. The
search leaves a way out for a departure when it finds others no worse, so
most rows have gaps: a row's range came from the departures it was found
for, and a departure it wasn't found for counted as costing all there is,
which sank it in the order.

On the ride of 14 December 2026, at 21:09 from Korydallos to Viantos 16,
the M3, the M2 and the T6 showed "46–56′", from the 8 departures the
search found it for. Timed on all 16, it is 48–72′.

Measured on 15 December 2026, on the 100 random trips within 10 km of
Syntagma of [96](0096-the-last-chance.md), at 08:30, 13:00, 18:00, 21:00
and 23:00, the live data of Monday 14 December, counting the 322 answers:

- 89 to 98% of the answers showed a way found for fewer than the 16
  departures, and the first one was in 55 to 75%. A way's range was 5′ or
  more off its range on every departure in 57 to 88% of the answers (10′
  or more in 38 to 74%).
- Timing each row on the departures it wasn't found for, by riding its own
  lines from then (as what a way costs and the last chance already do),
  takes 3 to 7 ms on a computer, against about 2.3 s for the search.
- Timed so, the decision on the way ([33](0033-trip-half-hour-answer.md),
  the quicker way offered at the door in [36](0036-trip-quicker-way.md))
  pairs ways it didn't before: on the ride of 14 December it put the 550
  from Pinakothiki (56–104′) first. Even before, the decision often put a
  worse way first: in 38 of the 54 decisions, the way staying on, which
  the decision shows first, wasn't the first by the weights, and in 25 of
  them neither of its two ways was.

The rider's calls of 15 December 2026: time every way on every departure;
the first way shown is always the best one. The decision on the way is to
go one day, as the search ahead while followed
([50](0050-trip-follows-the-ride.md)) does its job better, but not now.

## Decision

Everything [97](0097-a-lost-pick-said-briefly.md) decided stands, and
([answer.js](../../tools/subway/client/answer.js)):

- **Each way is timed on every departure.** A row the search didn't find
  for a departure is timed for it by riding, from then, the rides it was
  found as: the soonest there of them, with what it costs by the weights,
  on the route of the trip it catches. It's left out only where those
  rides can't be made then. Its range, the order and the kind of answer
  come from these times.
- **A decision on the way only stays on the first way.** The half hour's
  answer is a decision on the way only when the way that stays on is the
  first by the weights, so a decision never puts a worse way first.
  Otherwise the answer is clear or it depends, as the ways' times make it.

## What follows

- For OASA, nothing: no more asking.
- On the 322 answers measured: 18 decisions, not 54. Leaving the last
  chance aside, the way shown first changes in 90 of them, 78 of those to
  the first by the weights; it is the first by the weights in 300 (266
  before). Of the other 22, 12 are clear answers, whose way is within a
  tie of the quickest on 80% of the departures or more, and in 10 the
  first by the weights is never within a tie of the quickest, so isn't
  shown. "Leave by"
  ([96](0096-the-last-chance.md)) changes in 17 of them: 9 at 21:00, where
  a way was the last chance only because the first way wasn't found for
  leaving now.
- On the ride of 14 December at 21:09, it depends: the M3 and the T6 from
  Syntagma (52–65′) first, then the M3, the M1 and a bus from Kallithea
  (44–68′), then the M3, the M2 and the T6 (48–72′). At 23:34 on the way
  back, the M3 by Syntagma is still the last chance, first.
- The quicker way while the rider is followed
  ([50](0050-trip-follows-the-ride.md)) is as it was: from every stop
  still ahead, by bus or by train.

## Look again when

- The decision on the way goes, as the rider expects it to.
- A way timed on a departure it wasn't found for gets there later than
  riders do: it's timed on its own rides' first trips, where the search
  might have found the same lines sooner some other way.
