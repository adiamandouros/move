# 93. The trip page: the ways offered, and while followed, slower ones closed and the step-free notice the rider's own

Decided 2026-12-14 · Replaced by [94](0094-boarding-towards-the-next-stop.md)

## Situation

The trip page offers the ways a rider could choose from, slower ones
hidden but never dropped for their changes or for looking alike (the
rider's rule of 1 November 2026). For leaving now, the metro and the
tram are planned from the 3 metro stations nearest the start, whatever
their distance, and any station or stop within 16 minutes on foot
([plan.js](../../tools/trip/client/plan.js)), beside the city's search,
whose ways with the same lines arriving together are one, the one with
the least walking (`fold` in [ways.js](../../tools/subway/client/ways.js)).
The metro and tram ways aren't folded so: only those from the same
station on the same lines are one. The city's search keeps one way for
each number of rides at each stop: a way that gets to the door at the
same time as another with fewer rides isn't kept, and one that ties with
another of the same rides is found only once a search leaves out one of
the first's lines and finds nothing as early with fewer rides.

To a rider followed along the way ([92](0092-following-by-speed.md),
which keeps [83](0083-other-ways-on-a-ride-only-sooner.md)'s other
ways), the other ways are on from where they are: on a ride, only those
there sooner than staying on; walking or waiting, the ways from there,
whatever their time. Above the answer, the step-free notice names the
stations of every way shown, the rider's and the others'.

On the road on 7 December 2026, Korydallos to Viantos by the M3 and the
T6 and back, both rides traced and replayed on 8 December:

- Walking was quicker from Neos Kosmos, and the ways under it were the
  same T6 tram, arriving at 22:08, from Agia Fotini (2′ on foot), Aigaiou
  (7′) and Megalou Alexandrou (10′). Two minutes from the door, the ways
  listed walked 8′.
- Waiting for the tram at Syntagma, the M2 and the T6 wasn't offered: it
  tied with the trolley 5 and the T6 on the same tram, and the search kept
  one. (Since #389 both are found there, by another of the search's
  ways; a tie with a way of fewer rides still hides one.)
- Coming back after midnight, walking to the M3, the M1 and the 400,
  arriving at 01:29, was offered beside the M3 at 00:29.
- The step-free notice named the stations of the other ways as well as
  the rider's own.

Measured on 14 December 2026, on 60 random trips within 10 km of
Syntagma at 08:30, 13:00 and 21:00 (the data of 7 December):

- For leaving now, 17 of the 180 ways shown were the same train or tram
  as one above them, from another station with more walking.
- 40 of the 180 walked as long as walking all the way or longer, 38 of
  them under "walking is quicker": metro ways walking 90 to 215′ where
  walking the whole trip took 38′.
- Keeping ties: the next half hour's answer took no longer, within the
  3% two runs of the same code differ by (87 s for the 60 on a laptop,
  either way; on a phone the same share, as the search's 40 tries a
  departure, reached on half the trips, stay the most), the ways found went from
  24 to 30 a trip (the median), and the 3 ways shown changed on 6 of the
  60 trips, the first on 2. The ways no longer found within those 40
  tries all came after the first 3, 109 of the 113 after the 10th.

The rider's calls of 10 December 2026, from the two rides.

## Decision

Everything [92](0092-following-by-speed.md) decided stands, and:

- **The same ride from another stop is one way.** Ways on the same lines
  that get to the door at the same minute are the same train, tram or bus
  caught from different stops: only the one with the least walking is
  shown, for leaving now as in the next half hour and while followed.
- **A way that walks as long as walking all the way isn't shown.** Its
  walks added up (to its first stop, between its rides, from its last),
  as long as the walk from the door to the door or longer, by the same
  estimate (the straight line × 1.4): never offered, for leaving now or
  in the next half hour, nor to a followed rider walking or waiting, from
  where they are. (On a ride, only ways there sooner are offered, as
  before.)
- **A tie is kept.** The search keeps a way that gets to the door at the
  same time as one of fewer rides, and each search that leaves out a
  line offers its way with each number of rides, not only the quickest
  with the fewest: the M2 and the T6 beside the T6 alone and the trolley 5
  with the T6, on the same tram. Still at most 40 searches a departure:
  more ways found can leave out the rarest.
- **Followed, slower ways start closed, and an hour later aren't shown.**
  To a rider followed along the way, another way that gets there more
  than 5 minutes after theirs, both as timed now (the Subway page's
  `SLOWER_MINUTES`), starts closed: one line, "Show way · 9′ slower",
  that opens it, and it stays as the rider left it. More than 60 minutes
  after theirs (60 stays, 61 goes), it isn't shown at all. Not before the
  rider is followed: they can still choose any.
- **Followed, the step-free notice is the rider's way's.** Above the
  answer, the step-free notice names only the stations of the way
  followed. Another way that boards or gets off at a station the notice
  would name shows the step-free symbol at the end of its heading, before
  it's taken: in the warning's colour where a station can't be reached
  step-free, in the text's where lifts are out but it can, said "Step-free
  access: Syntagma" to a screen reader. Taken, the notice is that way's.

## What follows

- For OASA, nothing more: a closed way's first bus is still asked for,
  as its "9′ slower" and its badge once opened need it; a way not shown
  asks nothing.
- Fewer ways for leaving now, most of them under "walking is quicker".
  Where every way walks as long as walking all the way, walking is the
  answer alone.
- A way can open or close as OASA's times move it across the 5 minutes,
  unless the rider opened or closed it.
- Ties kept add ways a rider could take as well as the way found, often
  with a change more and less walking (the Α3 and the M3 beside the M3
  alone); the weights still put them in order.
- Before the rider is followed, the step-free notice still names every
  way's stations.

## Look again when

- Riders miss a slower way they'd have taken while followed (a
  breakdown, a strike), or open the closed ones often.
- A phone takes noticeably longer for the next half hour (`/trip?timing`).
- The ways kept for a tie crowd out others riders want.
- Riders ask why a way they know isn't offered, as it walks as long as
  walking all the way (a hill, a busy road to cross).
