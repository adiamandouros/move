# 94. The trip page follows the rider onto a tram or a bus only towards its next stop, and off it 500 m from all of it

Decided 2026-12-15 · Replaced by [95](0095-slower-ways-as-cards.md)

## Situation

Following the rider ([93](0093-the-ways-offered.md), which keeps
[92](0092-following-by-speed.md)'s rules), a bus, a trolley or a tram is
boarded once the phone says faster than walking (3 m/s), ahead of the
stop waited at along the ride (nearer one of its later stops, or nearer
the next than the stop is) and within 100 m of it. Off it counts only
once the rider has been within 50 m of one of its stops since last moving
that fast, or after 2 minutes with no fix.

On the road on 14 December 2026, from the Agia Paraskevi tram stop to
Korydallos by the T6, the M2 and the M3, traced (`/trip?trace`):

- The rider opened the page on the T6 toward Syntagma. Planned again at
  23:34:54, the way boarded the T6 the other way, toward Pikrodafni, at
  Megalou Alexandrou, where the rider's tram stood from 23:35:06 to
  23:35:23: waiting there, as built.
- As it left north, a fix 12 m from the stop at 3.8 m/s was nearer the
  stop after it, to the south, than the stop is: ahead of it, so boarded
  on the T6 south at 23:35:26. It was 6 m further from that stop than the
  fix before (276 m, then 282, 288, 295).
- Off it only near its stops: the rider rode north, changed to the M2 at
  Neos Kosmos and to the M3 at Syntagma, never near them, and was held on
  the T6 south for 33 minutes, with no ways on offered (they're searched
  at the ride's stops). An 8-minute gap with no fixes let them go at Agia
  Marina, at 00:08.
- One rider time went with it: a 24-second wait at Megalou Alexandrou for
  the T6 south (one alone never counts,
  [84](0084-times-measured-by-riders.md)).

On the rides of 7 December 2026 ([92](0092-following-by-speed.md)) the
tram strayed at most 330 m from the straight lines between its stops, at
the Syntagma loop, and 89 m anywhere else.

The rider's call of 15 December 2026: off 500 m from all of the ride.

## Decision

Everything [93](0093-the-ways-offered.md) decided stands, and
([follow.js](../../tools/trip/client/follow.js)):

- **Boarded only towards the next stop.** Boarding a bus, a trolley or a
  tram by speed also needs the fix to be nearer the stop after the one
  it's nearest than the fix before it was (`boardsAt`). With no fix
  before, the next one decides. A phone that doesn't say how fast boards
  by distance, as before: nearer a later stop than the one waited at.
- **Off a bus, a trolley or a tram 500 m from all of it.** More than 500 m
  (`FAR_METRES`) from every point of the ride, from where it's boarded to
  where it gets off (the straight lines between its stops), for a minute:
  off the way, wherever the rider is. Nearer than that, off only once at
  one of its stops, as before.

## What follows

- For OASA, nothing more: being off the way plans the trip again, at
  most every 2 minutes, as before.
- On the ride of 14 December replayed
  (`test/fixtures/follow/t6-wrong-way.json`): never boarded on the T6
  south; still waiting, off the way a minute after 100 m from the stop,
  at 23:36:39, and planned again from the tram north. Taken as boarded
  all the same, off at 23:37:54. The rides of 7 December as before: never
  off by the Syntagma loop or at the lights by Amalias.
- Boarding the way's tram or bus can come a second later, when one fix
  wanders back from the next stop.
- A bus diverted more than 500 m from its route for a minute puts the
  rider off the way, and the trip is planned again from the bus.

## Look again when

- A rider on the way's tram or bus is shown waiting for more than a few
  seconds after it leaves.
- Buses on diversions put riders off the way.
- A tram or a bus ride strays more than 500 m from the lines between its
  stops (a long loop).
