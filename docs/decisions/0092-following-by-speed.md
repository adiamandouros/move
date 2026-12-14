# 92. The trip page follows the rider by speed, and off a tram or a bus only at a stop

Decided 2026-12-14 · Replaced by [93](0093-the-ways-offered.md)

## Situation

Following the rider ([91](0091-the-bus-the-rider-moves-with.md), and the
distances of [60](0060-trip-follows-within-20-metres.md) it keeps) places
each fix by distance alone: at a stop within 20 m, or the fix's accuracy;
on a ride once nearer one of its later stops than the one waited at; off
the way 100 m from a bus, trolley or tram ride (300 m from a walk or a
train) for a minute. The phone sends a speed with each GPS fix
(`location.js`), and only the asking for bus positions used it.

On the road on 7 December 2026, Korydallos to Viantos by the M3 and the T6
and back, both rides traced (`/trip?trace`):

- Off the M3 at Syntagma, a fix good to 200 m, underground, 100 m from the
  tram stop, ended the walk to it.
- Waiting at Syntagma, the tram left down Filellinon, 330 m off the
  straight line to Zappio: off the way, planned again as if on foot.
- Coming back, the rider stood at Agia Paraskevi, a later stop of the same
  tram than the way's: boarded, so no wait was shown, and the tram's part
  of the way grew 2 minutes every 2 minutes.
- Past Zappio the tram stood 71 s at the lights by Amalias, 453 to 470 m
  from any stop: off the way, planned again from a tram.

Measured on both rides: the tram stood 32 to 41% of the time; moving, it
was faster than 3 m/s (about 11 km/h, [91](0091-the-bus-the-rider-moves-with.md)'s
faster than walking) 85 to 89% of the time, but faster than 25 km/h only
35 to 54%; the rider walked at 1.6 m/s at most. It stood within 33 m of
its stops, and at lights 83 to 454 m from any. Only the Syntagma loop
strays from the straight lines between stops (330 m out by Filellinon,
323 m back by Vas. Olgas and Amalias; elsewhere 89 m at most).

The rider's calls of 10 December 2026: a fix rougher than 50 m never ends
a walk; off a tram, a bus or a trolley only within 50 m of one of its
stops. Agreed on 14 December 2026: boarded once moving faster than
walking; standing at a later stop of the same ride is waiting there, with
that stop's times; and walking's minutes, when walking is quicker, from
each fix.

## Decision

Everything [91](0091-the-bus-the-rider-moves-with.md) decided stands, and
([follow.js](../../tools/trip/client/follow.js)):

- **A walk ends by an exact fix.** At its stop, station, exit or the door
  only by a fix good to 50 m or better (`EXACT_METRES`), or one with no
  accuracy. A rougher fix still places the rider in every other way.
- **Boarded by speed** (a bus, a trolley or a tram): waiting at its stop,
  or on the walk to it close to the ride and nearer it than the walk, once
  the phone says faster than walking (3 m/s), ahead of the stop along the
  ride (nearer one of its later stops, or nearer the next than the stop
  is) and within 100 m of the ride. Off the walk by over 300 m (boarded
  unseen, Road · 7): two fixes in a row off it and the second faster than
  walking, or off it a minute; within 300 m of the ride. A fix whose phone
  doesn't say how fast boards by distance, as before, but never at a stop.
- **Standing at a later stop is waiting there.** A fix good to 50 m, not
  faster than walking, within 20 m (or its accuracy) of another stop of
  the ride but its last, while walking to the ride or waiting for it: the
  rider waits at that stop. Off the way while waiting there is measured
  from the ride between the way's own stop and that one. The worker times
  the ride from that stop (its OASA stop asked, the bus or tram there once
  they are), and the way stays the one followed (`wayBoard`, by which it's
  told apart). Rider times measure the wait at that stop, and the
  stretches after it ([84](0084-times-measured-by-riders.md)).
- **Off a tram, a bus or a trolley only at a stop.** On one of these, off
  the way counts only once the rider has been within 50 m (or the fix's
  accuracy) of one of its stops since a fix last said faster than walking
  (`AT_STOP_METRES`, `atStop` in the state), or after 2 minutes with no
  fix. Ridden past where the ride gets off, off at once, as before. The
  metro and the suburban railway, where the phone says nothing of speed
  underground, stay by distance ([69](0069-following-underground-rough-fixes.md)).
- **Walking's minutes from each fix.** When walking is quicker and My
  location follows the rider, each fix works the walk out again from where
  they are (the straight line × 1.4) and draws it, in sight and not while
  the keyboard is in the answer; no search. The trip is still planned
  again every 2 minutes, 20 m on.

## What follows

- For OASA, nothing more: the walking minutes need no search, and the
  stop asked while waiting at a later stop replaces the way's own.
- On the two rides of 7 December replayed (`test/fixtures/follow/`): the
  walk at Syntagma ends at the tram stop by a fix good to 3 m, the tram is
  boarded as it leaves at 3 m/s and followed down Filellinon; coming back,
  the rider waits at Agia Paraskevi until the tram leaves at 7.7 m/s, and
  is never off the way at the lights by Amalias.
- Boarding comes a few seconds after the vehicle pulls out, where before
  the first fix nearer the next stop did it. Riding a bus that crawls
  below 3 m/s from its stop, the rider shows as waiting a little longer.
- A rider who gets off between stops (doors opened at a light) stays on the
  ride until they've been near a stop; the ride's end, or a re-plan once
  they reach one, puts it right.
- A phone that doesn't send speed is followed as before but for standing
  at a stop, which is waiting there.
- On foot between two stops of the same tram, the rider can be taken as
  waiting at each in turn; off the way only once a minute away from the
  stretch between the way's stop and the one they wait at.

## Look again when

- Riders taken as boarded while running for a bus, or a car or a taxi
  along a bus's road taken for it.
- A tram or a bus that stops within 50 m of a stop but not at it (lights
  just past a stop) and leaves a rider off the way.
- Riders whose phones send no speed, on `/trip?trace`.
- Riders' traces showing a stop's place more than 20 m from where people
  wait, so standing there isn't seen as waiting.
