# 91. The trip page knows the bus the rider is on, by the bus they move with

Decided 2026-12-07 · Replaced by [92](0092-following-by-speed.md)

## Situation

Following the rider ([83](0083-other-ways-on-a-ride-only-sooner.md))
boards them on a bus by distance alone: a fix nearer a later stop of the
ride than the one they waited at. Their own bus, by which the stop they
get off at is asked, is the bus of the way's lines OASA had due nearest
as they boarded ([53](0053-trip-bus-ride-from-oasa.md)). On a last bus
that can be any of several ([67](0067-trip-follows-any-of-these-buses.md)),
two lines sharing a road from the same stop can't be told apart by
distance until the roads part.

On the road on 4 December 2026, from Korydallos to Θεμισκύρας 1: the M3,
the M1, then any of the 057, 12, 051 and Α13 at Omonoia. The rider got
on the 057 at ΟΜΟΝΟΙΑ; the page took it for the 051, whose road it shares,
showed the step with no stops, then planned again from the moving bus and
boarded the rider on an A15 going the other way. The first cause was
fixed by #373. Distance alone still can't say which of two lines on one
road the rider is on, nor which of two buses of a line.

OASA's `getBusLocation` answers every bus on a route in one request: its
vehicle code (the same as the arrivals' `veh_code`), where it is, its
heading, and when it was there (Athens time). Looked at on 6 December
(the 057, Sunday midday), then measured on Monday 7 December 2026,
08:00–08:10, six routes every 15 s (the 057, 12, 051, Α13, 040 and 550)
and five of their stops' arrivals each minute, 290 requests:

- Every request answered, in 0.3 s at most (24 ms typically), 0.3–1.3 KB
  a route, 2–11 buses on each.
- A bus sends a new position about every 34 s (8 in 10 between 20 and
  43 s; one went quiet for 2½ minutes). When read, a position is
  typically 27 s old, 95% under a minute. OASA's clock agreed with ours.
- Every bus OASA had due at those stops on those routes had a position,
  105 of 106; the one was the quiet bus, a minute from its stop.
- Positions lie on the bus's road (typically 6 to 18 m from the line
  between its stops), and the heading matches the way the bus moved
  (typically 6° off, 95% within 45°).
- In the rush a bus moved about 80 m between positions (230 m for 9 in
  10), standing still one time in five. Two positions in a row 50 m or
  more apart, faster than walking (2 m/s): 56% of pairs; after standing
  still, the first such pair came a median 73 s later, 9 in 10 within
  about 3½ minutes.
- Read every 15 s, the same position came back 54% of the time; read
  every 30 s, a position is typically 34 s old instead of 27.

The numbers below were agreed with the rider on 7 December 2026, and so
was that positions only ever confirm a bus, never undo a boarding.

## Decision

Everything [83](0083-other-ways-on-a-ride-only-sooner.md) and
[67](0067-trip-follows-any-of-these-buses.md) decided stands, and:

- **Asked only around boarding.** On a followed way's bus or trolley
  ride, the page starts asking once the rider is waiting at its stop (any
  of them, for a last bus that can be any of several) and either OASA has
  a bus of its lines due there within 2 minutes, or the phone says it's
  moving faster than walking (3 m/s, about 11 km/h); or once following has
  put them on the ride by distance. It stops once their bus is known, after
  5 minutes, or once they're no longer waiting for or on that ride. Once
  a ride of the way: a way planned again has new rides.
- **At most 4 routes**: OASA's routes of the ride's lines due soonest at
  the stop the rider is at, from that stop's last answer, fixed as the
  asking starts (the bus boarded leaves the stop's answer once it's
  there). No answer naming one: nothing is asked.
- **Every 30 seconds**, one request for those routes
  (`/api/bus-positions?routes=…`), the first at once; nothing while the
  page is out of sight or its live times are paused. So at most 8 a
  minute and 40 a boarding, about 25 usually.
- **On the server, shared**: each route's answer is kept 25 s for
  everyone, simultaneous requests share one, and with OASA failing the
  last answer up to 2 minutes old is sent, marked old. Only routes OASA
  has named at a stop are asked for (the route table of `arrivals.js`);
  each visitor may ask for 8 routes a minute not kept already (429 past
  that). Through the same queue as the stops, as refreshes. Counted on
  `/admin/usage`: OASA's requests of their own kind, and the answers by
  where they came from.
- **The bus you move with.** The rider is on a bus once two of its
  positions in a row were each within 50 m of where the rider was at that
  position's own time (from the phone's fixes around it, none rougher than
  50 m), the bus moved 50 m or more between them, faster than walking
  (2 m/s), the rider moved with it, and its heading was within 45° of the
  way the rider went. Of several, the one nearest them. Compared on the
  phone: the request names only routes.
- **What that settles.** Their own bus is that vehicle, in place of the
  one due nearest as they boarded, so it's the one asked for where they
  get off. On a last bus that can be any of several, the ride is that
  bus's line from the stop nearest where it was first beside them, in
  place of 67's guess by distance, and still waiting by distance, they're
  on it. From then on distance doesn't move them to another of its rides.
  Kept with the ride ([58](0058-trip-ride-kept.md)).
- **Confirm only** (the rider's call): no bus seen moving with them
  changes nothing, and following goes on by distance as before. A bus
  whose transmitter has gone quiet would otherwise take a rider off the
  bus they're on and plan again from a moving bus.

## What follows

- For OASA, a new kind of request, `getBusLocation`. At today's
  traffic, 0 to 8 Trip page searches a day, under 250 a day, against
  about 4,200 a weekday for the collector.
- Usually known about a minute after the bus pulls out; until then, and
  whenever no position decides it, following is by distance and the own
  bus by OASA's arrivals, as before.
- A bus not on the way's lines (another line along the same road) is
  never asked for: the rider is off the way, as before. Planning again
  from a bus the page doesn't know would mean asking about every route
  near them: left out.
- Privacy: the request carries route codes, as the stops' carry stop
  codes; the rider's positions stay on the phone. The per-visitor count
  forgets addresses as the stops' does.

## Look again when

- Riders' rides show their bus known later than about a minute after it
  pulls out, or the wrong bus (two buses of different lines running
  together).
- A bus due within 2 minutes comes so late that the 5 minutes run out
  before it's boarded: start later, or from the fix that boards.
- Stray fixes while waiting, and boarding a ride going the other way (the
  A15 of 4 December): Follow · motion, by speed and direction.
- More riders than today: the 25 s shared, the 8 a minute per visitor.
