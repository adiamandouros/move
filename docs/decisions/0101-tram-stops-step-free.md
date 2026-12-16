# 101. Every tram stop step-free from the street

Decided 2026-12-16 · In force

## Situation

The tram's 60 stops have pages of their own
([55](0055-tram-and-suburban-station-pages.md)). Each direction's card
said "Step-free access: not known yet": nothing was recorded for them, and
a surface stop is never guessed ([13](0013-accessibility.md)).

The rider's account of 6 December 2026: every tram stop is at street
level in an open space, reached as a pavement is, so every one can be
reached in a wheelchair.

Checked against the data on 16 December 2026:

- **OpenStreetMap**: 91 tram platforms in Athens, every one tagged
  `wheelchair=yes`, none "no" or "limited". 58 of the 60 stops have one
  within 150 m; Edem and Marina Alimou have no platform mapped. All 91
  carry the same nine tags (bench, shelter, tactile paving, …), so they
  look tagged in one go rather than checked stop by stop.
- **The rail feed** (the open data's export of 6 October): 14 of the
  tram's 106 platforms marked accessible (`wheelchair_boarding` 1), 12 of
  them on the T7's extension into Piraeus, opened in 2021, and Kalamaki's two; the
  other 92 left blank, which means not known. None is marked not
  accessible.
- Neither says how a platform is reached: on the level or by a short
  slope.

The trip page's and the subway planner's step-free notice names the
stations of a way that can't be reached without steps or have lifts out
of service. It never named a tram stop: nothing was recorded for them,
and STASY's lift status covers only the metro.

[18](0018-information-as-it-is.md) has every page that says a platform
can be reached without steps also say that lifts can stop working, with
a link to STASY's lift page. A tram stop has no lifts.

## Decision

Everything [55](0055-tram-and-suburban-station-pages.md) decided stands,
except what a tram stop's page says about step-free access:

- **Every tram stop is step-free from the street.** `tram.json` says so
  once for the whole network (`stepFree: "yes"`: step-free, how isn't
  recorded); a stop found to be otherwise gets its own `stepFree` there,
  which wins. The build puts it on each stop of each direction in
  `rail.json`'s tram, as the metro's platforms carry theirs.
- **A tram stop's page says it** on each direction's card: "Step-free
  from the street" ("Πρόσβαση από τον δρόμο χωρίς σκαλοπάτια"), in place
  of "not known yet".
- **No lift caution on a tram stop's page.** 18's caution is that lifts
  can stop working; a tram stop has none. Everywhere a lift is the way
  without steps, 18 stands as it is.
- **The Info page's Accessibility says it**: its first sentence is about
  the metro and the tram, and a line of its own says every tram stop is at
  street level, reached without steps, linked to the tram's stops.
- **The trip page and the subway planner show nothing new.** Their
  step-free notice names what can't be reached without steps or has
  lifts out, and a tram stop is neither. A tram stop ever recorded with
  steps only (`stepFree: "no"`) is named there, as a metro platform is.
- The suburban railway's stations stay "not known yet".

## What follows

- The tram's pages say it from the first data build after the deploy;
  until then they read the old `rail.json` and still say "not known yet".
- Step-free trips, once the trip page has them, count every tram stop as
  step-free.
- The claim rests on the rider's account and on OpenStreetMap's tags,
  not on a visit to each stop. A stop closed for works, or a ramp out of
  use, isn't known to Wayhop: the terms of use's advice to check at the
  station covers it.

## Look again when

- A rider or a field trip finds a tram stop that can't be reached without
  steps: that stop gets its own `stepFree` in `tram.json`.
- STASY or OASA publish the tram stops' access, or a new rail feed marks
  one not accessible.
- A new tram line or stop opens.
