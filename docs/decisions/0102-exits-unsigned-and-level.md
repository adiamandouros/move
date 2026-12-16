# 102. The trip page: exits with no sign said in words, and exits reached level or by a ramp

Decided 2026-12-16 · In force

## Situation

Since [51](0051-trip-walks-through-exits.md) a walk into or out of a metro
station goes through its nearest exit that goes the rider's way. Since
[68](0068-trip-exits-and-stations-as-signs.md) the way out is drawn as its
sign, and since [73](0073-trip-stations-of-two-buildings.md) Piraeus is two
buildings, each exit saying the lines it serves. An exit without a name said
nothing.

The station editor recorded how an exit is reached as the stairs, an
escalator up or an escalator down. Nothing else could be ticked. Piraeus's M1
building is at street level. Its two exits have no sign: one toward Odissou
Square, by stairs, right beside the M3's Odissou Square exit, and one level
with the street on Akti Kondyli, the way to the suburban railway. Neither had
a name, so the walk from the M1 to the suburban railway could not be sent
through Akti Kondyli. By the straight line the stairs are about a metre
nearer the trains, so the walk started there. A change from the M1 to the M3
said nothing either.

On 16 December 2026 the editor had 3 exits without a name (Omonia's one and
Piraeus's two). OpenStreetMap ([57](0057-osm-exits-until-field-trips.md))
added 32 more at 18 stations: 32 of the 126 exits the Trip page walks
through.

The rider asked on 6 December for an exit with no sign to be usable and
described all the same, and for a plain entrance or a ramp to be something
the editor can record. They settled the details on 16 December.

## Decision

Everything 73 decided (and through it 68, 57 and 51) stands, and:

- **Two more ways an exit is reached**: `ramp` and `level` (walked straight
  through) in street.json's `way`, "Ramp" and "Level, walked straight
  through" in the editor's "How it's reached". Both work in and out, as the
  stairs do. The nearest exit is still the one walked through: having no
  steps doesn't make an exit preferred until riders can say how much they
  can walk ([51](0051-trip-walks-through-exits.md)).
- **An exit with no sign**: `"signed": false`, ticked in the editor as "No
  sign: the name is the street or square it opens on". Its `name` is that
  street or square.
- **A step or two at the street**: `"fewSteps": true`, ticked in the editor
  under "At the street" as "A step or two (not step-free)". It isn't a way of
  reaching the exit, and it changes no walk. It's kept for step-free walks.
- **An exit with no sign is said in words, never drawn as a sign**: "Way out:
  no sign, towards Akti Kondyli", then how it's left by when it has one way
  out ("by the stairs", "by the escalator", "by the ramp", "no stairs"), then
  "a step or two" where recorded. In Greek: «Έξοδος: χωρίς σήμανση, προς
  Ακτή Κονδύλη, χωρίς σκάλες». An exit with a sign stays its sign (68), with
  nothing about steps. It is said wherever a way out is: after a ride, at a
  change between a station's two buildings, and above each stop of "Then any
  of these buses". An exit with no name still says nothing.
- **A walk in suburban.json can say a list of exits**: `exit` is one Greek
  name or a list of them, and the walk goes through the first that serves
  the ride's line. A name two exits share (one per building) stands for
  both. tram.json keeps one name, as none of its walks needs more.
- **Piraeus**: the M1's exits are Akti Kondyli (level) and Odissou Square (by
  the stairs), both with no sign. Piraeus Port has a step or two at the
  street. The suburban railway's walk says
  `["Ακτή Κονδύλη", "Πλατεία Οδησσού"]`, so from the M1 it leaves by Akti
  Kondyli and from the M3 by Odissou Square.

## What follows

- At Piraeus: the walk from the M1 to the suburban railway starts at Akti
  Kondyli and says "Way out: no sign, towards Akti Kondyli, no stairs". The
  change from the M1 to the M3 now says its way out, "Way out: no sign,
  towards Odissou Square, by the stairs", where 73 said nothing. Elsewhere
  nothing changes until the editor records an exit with no sign.
- The searches, their minutes and the OASA requests stay as they were.
- `rail.json` keeps `way` unless it's the stairs and escalators both ways,
  and carries `signed` and `fewSteps` where they're recorded. `trains.json`'s
  walk can carry a list of names.
- For a moment after a deploy, or on a phone still holding the old page, the
  old code with the new data walks past a level exit (it knows no `level`)
  and draws an exit with no sign as a sign. A new page fixes both.
- OpenStreetMap's 32 exits without a name still say nothing until a field
  trip names them, signed or not.

## Look again when

- Riders can say how much they can walk (51): then `level`, `ramp` and
  `fewSteps` decide which exits a step-free walk may use, and the Odissou
  Square lift becomes the way for the change at Piraeus.
- Riders find "no sign, towards …" unclear, or an exit with no sign named by
  a street they can't see from inside.
- A tram walk needs a different exit per line, as Piraeus's suburban walk
  does.
- As 73 says: another station turns out to be two buildings; the change
  between Piraeus's buildings is timed on the spot. As 57 says: the field
  trips have dealt with every station's exits. As 51 says: field trips time
  the walk from the street to the platforms; walks can be worked out along
  real streets.
