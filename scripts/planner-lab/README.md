# The planner lab

A trial of how version 1's planner could find a trip across every mode, from
any point to any point. It's here so the trial can be repeated and trips can
be tested as the model gets better, before anything is decided. What's been
decided has moved into the app, and the lab uses it from there:

| In `tools/subway/client/` | What it is |
|---|---|
| `raptor.js` | The search (earliest arrivals by number of rides), the Subway planner's since decision 28 |
| `city.js` | The whole city for it: metro and tram from `rail.json`, a day of buses from `buses.json` (decision 30) or from `build-buses.js` below, and walks from the straight line |
| `ways.js` | From what the search finds to the ways a rider could choose from |
| `weights.js` | What a way costs a rider, to put ways in order: a bad day for buses, walking at 1.5, 3 minutes a change |
| `answer.js` | Every departure in the next half hour, one every 2 minutes: one clear way, a decision on the way, or it depends; buses from one change as one row |

| Here | What it is |
|---|---|
| `build-buses.js` | One day of buses, small enough to search: the app's bus timetable (`server/data/bus-timetable.js`, decision 30) on the routes of OASA's live network, with measured ride times (`bus-rides.json`) where there are enough |
| `trip.js` | Tries one trip from the command line |
| `rush-test.js` | One test of OASA's predictions in the rush hour |

## Trying a trip

```
node scripts/planner-lab/build-buses.js data/local/planner-lab/buses.json
node scripts/planner-lab/trip.js "Πατησίων 100" "Σύνταγμα" 08:30
```

With the ride times the site has measured so far (decision 26), where a
stretch has at least 3 rides at that hour of a weekday:

```
curl -o data/local/planner-lab/bus-rides.json https://wayhop.gr/data/bus-rides.json
node scripts/planner-lab/build-buses.js data/local/planner-lab/buses.json --rides data/local/planner-lab/bus-rides.json
node scripts/planner-lab/build-buses.js data/local/planner-lab/buses-bad-day.json --rides data/local/planner-lab/bus-rides.json --bad-day
```

The second is a bad day, each measured stretch's slowest tenth: when it's
there, `trip.js` ranks ways by it (`weights.js`), and shows the usual day's
times.

It prints the ways for that departure, on a Wednesday, and which one is the
fastest over the next 90 minutes of departures. Then the answer for the next half
hour: one clear way, a decision on the way (stay on, and a bus offered if OASA
has it coming in time), or it depends. Addresses stay on your
computer, and shouldn't go in the repository: it's public, so the trips in the
tests go to public stops.

## Trips as tests

`test/planner-lab.test.js` keeps trips riders really make, with what they know
from making them. What the model gets right must stay right. What it doesn't
yet is a `todo` that says what it needs, so it's on record as a target and
doesn't fail the checks. When a change gets one right, take its `todo` off.
Where what's measured and what a rider remembers differ, the test follows the
measurement: the Kallithea trip's "a bus from Syntagma to Syggrou takes 10 to
30 minutes" became the Α2's measured 11.5 to Efesou.

The test data, `test/fixtures/planner-lab/wednesday.json`, is a Wednesday cut
to the area, with the ride times the site had measured (last made on
5 December 2026, from that day's bus-rides.json):

```
node scripts/planner-lab/build-buses.js test/fixtures/planner-lab/wednesday.json --box 37.94,23.63,38.02,23.75 --rides data/local/planner-lab/bus-rides.json
```

## What's a stand-in

- **Bus times.** The open-data feed stopped in August 2026, so its timetable is
  a summer one. It spreads a trip's time evenly along its route (the first half
  of the distance takes 49 to 54% of the time): it gives the A2 9.3 minutes
  from Syntagma to Efesou at 8 in the morning, where 27 rides measured from 23
  to 27 November 2026 took 11.5 (13.5 at the slowest tenth). No general rule
  makes up for that: doubling all buses, or slowing a circle around the centre,
  each gets real trips wrong. It takes real times by stretch of road and hour:
  `build-buses.js --rides` puts in the site's measured ones where there are
  enough (decision 26), and the rest stay the feed's. A measured stretch is
  timed end to end and spread evenly over the stops inside it, so a long one
  (the 12 from Anapafseos to Omonia, 36 minutes) doesn't say where on it the
  time goes.
- **Walks.** The straight line times 1.4, as 200 walks came out at 1.38 against a
  street router. Typical errors are under a minute in the city, but some are
  much longer, and walks don't count stairs, ramps or the way to a platform.
- **Weights.** Agreed on 3 November 2026 (`weights.js`): ways are put in
  order by their arrival on a bad day for buses (the slowest tenth of
  measured rides, the feed's time where none are), a minute on foot counting
  as 1.5, 3 minutes a change, and half the wait for the next departure when a
  change with a walk has under a minute to spare. They only put ways in
  order: real times say what kind of answer it is and what's offered on the
  way, and the times shown are real. With no rides yet, a bad day is the
  feed's.
- **What makes an answer clear, or a decision.** Agreed on 3 November 2026,
  from three trips: a way is clear when it's within 3 minutes of the fastest
  on 80% of the half hour's departures; a decision is two ways on the same
  first ride, train or bus, one getting off for a bus, each beating the other
  by 3 minutes or more on 15%. A train onward is never a decision on the way:
  the timetable has it. A decision's directions stay on and don't mention it;
  the bus is offered, for the rider to take or not, only when OASA has it
  coming in time and it saves 3 minutes or more. When the first ride is a
  bus, how late the rider's own bus is counts too, from OASA's time for it at
  the change. How much later than OASA says a bus comes is the rush-hour
  test's median, from one morning.
- **The ticket and the airport.** Neither is considered: a way can run past 90
  minutes, or use an airport bus, which the ordinary ticket doesn't cover.
- **Routes without times.** `data/raw/oasa/network.json` has all 706 of OASA's
  routes, up to date, and says where buses go; the feed only says when. 558 of
  them get its times, a stop that's moved mended from its neighbours. The other
  148 have none to get, so the search can't use them, and `build-buses.js`
  lists them: 117 variants in brackets (market days, short workings), 26 on
  lines newer than the feed (204, 250, 320…) and 5 plain routes (221, 314, 836,
  868) whose times the feed only has for another route of the line. 5 of the feed's stop lists are of lines gone
  since (122Θ, Χ23). Reading the network asks OASA for nothing: the nightly
  data build keeps it, every route.

## The rush-hour test

`rush-test.js` asks for 12 stops once a minute through the public API and
appends each answer to a file, to compare what OASA predicted with when buses
really passed. Those numbers were agreed for one morning. Another run, or
other numbers, are agreed first (decision 21).
