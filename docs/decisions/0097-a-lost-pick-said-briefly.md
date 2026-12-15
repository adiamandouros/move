# 97. The trip page: a way picked that's gone said only while it matters, and not at all when it's from an earlier visit

Decided 2026-12-15 · Replaced by [98](0098-every-departure-timed.md)

## Situation

A rider can take another way of the half hour; it's then first while the
half hour has it, and kept with the trip on the device for up to 3 hours
([64](0064-other-ways-can-be-taken.md)). When a half hour no longer has
it, a warning above the answer says "The way you picked can't be caught
any more, so the first way is shown again.", said to a screen reader once,
and stays until the trip changes.

On the ride back of 14 December 2026, the rider had set up the trip home
and picked a way earlier that evening. Opening the page on the tram at
23:34, the trip came back with that pick, long gone: the warning showed
from 23:36 until the app was closed and opened again at about 00:06, half
an hour in which it said nothing the rider could use, on the way they
were already on.

The rider's call of 15 December 2026: a pick from an earlier visit that's
gone is forgotten without a word; one that goes on this visit is said, but
not for long.

## Decision

Everything [96](0096-the-last-chance.md) decided stands, and
([controller.js](../../tools/trip/client/controller.js)):

- **A pick from an earlier visit, gone before it's shown, is forgotten
  unsaid.** A way picked kept with the trip that the half hour doesn't
  have when the page would first show it is dropped from the trip kept,
  with no warning and nothing said. Once it has been shown on this visit,
  first, as "The way you picked", it's said when it goes, as one taken on
  this visit is.
- **Said only till the next half hour, and not once the rider has left.**
  The warning shows until the next half hour's answer comes (within 10
  minutes) or the rider has left the start, whichever is first. Gone
  after the rider has left, nothing is said: the way followed is theirs.

## What follows

- For OASA, nothing.
- On the ride of 14 December: no warning on opening the page, as the pick
  was gone; had it been shown first, nothing either, as the rider was
  already on their way.
- A rider who picks a way and waits at the door past it hears once that
  it's gone and sees the warning for up to 10 minutes.

## Look again when

- Riders miss knowing that a way picked on an earlier visit has gone (they
  expected it, and the first card isn't what they remember).
