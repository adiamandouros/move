# How Wayhop looks

The rules for Wayhop's look, from the
[Wayhop Design Guide](https://claude.ai/artifact/AkCzboJyryavTDHviJ87Sv)
(version 1, agreed 24 October 2026; version 2, the Trip page, agreed 10
November 2026), which has the reasons, the palettes, the contrast numbers
and pictures of each piece. Changing a rule means changing the guide and
this file together. Where a rule can be checked, a test checks it; the
tests are named under each section.

Version 1 is built. Version 2 adds the Trip page and a few rules for every
page, and is built too.

## Principles

- **A line is always its pill.** Wherever Wayhop names a line, it shows the
  line's pill: round, in the line's colour. Buses get neutral
  square-cornered plates. Operators' own text (announcements) stays as
  written.
- **One meaning per colour, one meaning per icon.** If two things look the
  same, they mean the same.
- **The answer is the loudest thing.** Times, lines and where to stand are
  big and strong. Labels, sources and chrome are quiet.
- **Never colour alone.** Every coloured state also has a word, an icon or a
  shape.
- **One set of names, two themes.** Rules use token names, never values.
  Light and dark are two blocks of values.
- **Change what's broken, keep what works.** The bottom bar, the yellow
  menu, the train diagram, the yellow disruption alert and the black maps
  stay.

## Tokens

All in `:root` at the top of `public/css/style.css`; the colours are in the
colour-mode block below them ([ARCHITECTURE.md](ARCHITECTURE.md#views)
has how colours work).

### Text

Roboto everywhere. Six sizes, nothing smaller than 12 px:

| Token | Size | For |
|---|---|---|
| `--wh-fs-xs` | 0.75rem (12) | Captions, stop codes, carriage labels, small capitals |
| `--wh-fs-sm` | 0.875rem (14) | Secondary text, chips, buttons, notices |
| `--wh-fs-md` | 1rem (16) | Body text |
| `--wh-fs-lg` | 1.125rem (18) | Card titles, line headings |
| `--wh-fs-xl` | 1.375rem (22) | Page titles, big bus plates |
| `--wh-fs-2xl` | 1.75rem (28) | The station name on its page |

A page's `<h1>` is xl (Bootstrap's own heading sizes follow the screen's
width, so `style.css` sets it); the station page's name is 2xl.

- Weights: 400 text, 600 labels and emphasis, 700 headings, pills and
  times, 800 only in the wordmark.
- Tabular figures for every time, minute count, distance and stop code.
- Minutes are written `7'` everywhere, sentences included ("Walk ~3'",
  "next in 12'"), never ′ or "min"; screen readers always hear "7 minutes"
  (the mark `aria-hidden`, the words `sr-only`). One helper writes them:
  `minutesMark` in `/js/core/times.js` (`{{minutes 36}}` in views), with
  `~` and "about" for a guess and "16-19'" for a range. Ticket names
  ("90-minute ticket") and the text pages (About, Privacy) keep words.
- Dashes are the plain hyphen, never – or —, which Greek rarely uses:
  spaced between names ("Πειραιάς - Σύνταγμα") and before Wayhop in a
  title ("Σταθμός μετρό Ομόνοια - Wayhop"), unspaced in a range
  ("06:30-21:30", "Δευ-Παρ"), alone for no value.
- Small capitals: one style, xs, weight 700, 0.06em letter spacing, the
  faint colour (`--bs-tertiary-color`). One rule in `style.css` for the
  route heading, the search headings and the Info sub-headings.
- Text pages stay under 70 characters a line.

### Units

- **rem** for type, spacing and the size of anything that holds text:
  inputs, buttons, the navigation, carriages, page widths. Breakpoints in
  **em**. This is what makes Wayhop follow the text size a person has
  chosen.
- **em** inside components that grow with their own text: pill, sign and
  chip padding, icons at 1em.
- **px** only for what must stay thin: 1px edges, the 3px focus ring,
  shadows, the maps' lines and the train diagram's carriage edges. The
  maps' labels are in the drawing's own units, and the shaped end
  carriages keep their own corners.

### Large text

Everything has to work with the text at 200% (WCAG 1.4.4): nothing scrolls
sideways, no text spills out of its box, no word breaks where it would have
fit. What doesn't fit side by side wraps (`flex-wrap`), and a word longer
than its whole box may break (`overflow-wrap: anywhere`). Where wrapping
isn't enough, the part changes shape by its own width, with a container
query measured in `em` (so it follows the text size, not the screen):

- The train diagram: below 17em, the labels under the cars give way to a
  line of words ("Ride in: Near Back").
- A bus stop's row: below 18em, where the next bus goes moves under its
  plate, on as many lines as it needs.
- A step of a way on the Trip page: below 14em, the time or the minutes go
  on a line of their own above what to do, the walking directions still at
  its far right.
- The bottom bar's labels end in "…" when they don't fit (the link's name
  is still the whole word).

### Corners

| Token | Size | For |
|---|---|---|
| `--wh-radius-sm` | 0.375rem (6) | Small things in rows: plates, time chips, arrival badges, station notes, inputs |
| `--wh-radius-lg` | 0.75rem (12) | Containers: cards, notices, Info sections, the map, the suggestion list |
| `--wh-radius-round` | 50rem | Line pills, tags, pill buttons, the toast, round icon buttons |

A box inside a container with a 1px edge uses
`calc(var(--wh-radius-lg) - 1px)`. The train diagram's shaped end carriages
keep their own shapes.

### Space

A 4px grid: `--wh-space-1` (4), `-2` (8), `-3` (12), `-4` (16), `-6` (24),
`-8` (32), `-12` (48). Bootstrap's spacing utilities (`p-2`, `gap-3`…) are
on the same grid and fine to use. The page gutter is 16px on phones, card
padding 16px, gaps between cards 12px. Every card's padding is 16px, the
Subway page's leg cards and the Trip page's too.

### Depth and edges

- Wayhop is flat: edges and surface steps separate things. `--wh-shadow` is
  the one shadow, only for what floats over content: the toast, the
  floating bus buttons, the suggestion list, the map controls. A ring with
  no offset and no blur (`0 0 0 1px …`) is an edge, not a shadow.
- `--wh-control-edge` is the edge of an input or select: 3:1 against the
  page and cards (WCAG 1.4.11).

### Touch and focus

44px minimum for main controls, 24px for anything that can be pressed. The
focus ring (`--focus-ring`) is 3px of the primary blue at 60%.

## Colour

The palettes and every contrast number are in the guide.

- **Yellow** = warnings only (and the brand: logo dot, menu button).
- **Blue** = what can be pressed, and the current page.
- **Green** = how soon a departure is, for buses and trains alike: solid
  when due (≤ 3 min), a tint when close (4–8), neutral later (9+). Every
  time a vehicle comes for you is a badge on it, counted from now, whether
  it's from a timetable or live.
- Last trains: the last is red, the second-last amber, and a line of words
  says so too.
- **The car to ride in** is the station sign's off-white panel, solid, its
  symbol in ink: "stand here", like the sign on the platform, and the
  brightest thing on a dark card. On light it's the other way round, an
  ink car with an off-white symbol. Never yellow or amber, which are
  warnings and the second-last train (decision 75).
- Clock times (tomorrow, station timetables) are neutral chips. A trip's
  own clock times are plain text: when to be at the stop, when you arrive,
  "due at 12:14" in a sentence; so are walks and how long a ride takes.
- **~** marks a guess from a timetable: a bus by OASA's timetable
  (`~12:06`), a walk (`~16'`). Screen readers hear "about" (`aboutTime` and
  `minutesMark` in `/js/core/times.js`): the "~" is the warning, so no
  sentence under the answer repeats it (decision 43). A live time has none:
  a bus on OASA's live times; a suburban train whose lateness is known.
- The maps stay black in both themes. Lines that share track run side by
  side, each in its own colour, and a station on several of them is a white
  bar across them; a line that goes on past a map ends in a fading arrow
  saying where to (the suburban railway's, decision 54). The other
  network's lines on the same track run thin beside a map's own (the
  railway beside M3 to the Airport) instead of a stub at every station.
  Badges at the end of a stub sit side by side across one going up, down or
  at 45°, one above another across one going sideways.

### Light and dark

`<html data-bs-theme>` says which one shows; `style.css` has one block of
colour variables for each, with the same names (a test checks), and the
colours that don't change (lines, signs, maps) in `:root`. Never a colour
value outside those blocks.

- **Auto** (the default) follows the phone, but is light only when the phone
  asks for it; a browser that can't say, or can't store, gets dark.
  **Light** and **Dark** are a person's choice, kept on the device
  (`theme` in localStorage, listed on the privacy page). The choice is in the
  menu on phones and the sidebar on wide screens.
- A script in `<head>` sets the mode before anything is drawn
  (`public/js/core/theme.js`, hashed in the CSP); the bar colour
  (`theme-color`) follows it.
- Light colours are the guide's, darkened where a tint over the grey page
  fell under 4.5:1 (green, red, the menu's gold).
- The logo is drawn in the page (`partials/logo.hbs`), its ring in
  `--wh-brand-dot`: `#ffc107` on dark, `#e89b00` on light.
  The browser-tab icon (`favicon.svg`) does the same by itself when the
  browser asks for light; the app icons, share image and PNG favicons are
  fixed, dark tiles (a home screen can't switch). A station sign's off-white panel gets a grey edge on light.
- Forced colours: pills, signs and maps keep their own colours; the car to
  ride in gets an outline; time badges an edge.

## Lines and stations

- One builder, `/js/core/lines.js`: `linePill(id, name, size)` for metro
  and tram lines, `busPlate(number, size)` for buses; views write
  `{{pill "M3"}}` and `{{plate "X95"}}`. Never a line's name as bare text.
- Three sizes, in em inside: **S** in lists (station suggestions, the
  stations by line, a stop's lines), **M** in sentences, arrival rows and
  tables, **L** in the headers of leg cards, station sections and bus stops.
  The Trip page's step headings, the quicker way's sentence and its other
  ways' lines are M.
- The text in a pill sits dead centre: its box is trimmed to the capitals
  (`text-box`), so the padding is the same above and below the letters, and
  M1's pill makes up for Roboto's off-centre 1
  (`test/browser/pills.spec.js` measures it).
- A station page's line section is headed by the large pill alone, with
  "Line 2" for screen readers.
- A station page's **"Buses here"** (after its changes to other networks):
  the plates of the bus lines that stop within 200 m of it or of one of its
  ways in, in number order, each a link to its line's page; the line's page
  names the station under "Change to" by the same rule (decision 86).
- Bus numbers are neutral plates everywhere, the stop header's too. A plate
  that opens its line has blue text. The plate's grey (`--wh-plate-bg`) is
  its own, a step darker than raised parts (chips, cards' hover): about
  1.3:1 on the page and cards, so it reads as a plate without being loud,
  as it carries no meaning of its own; its number and a link's blue still
  meet 4.5:1 on it (decision 80).
- Several pills in a row have a space between them and a comma for screen
  readers (`pillList`).
- **Station signs** (`stationSign`), like the real ones: an off-white
  panel, the same in both themes, with the line colours on its top and
  bottom edges. Only metro lines are edges. M1 is always on the bottom,
  as the real signs have it (Piraeus, Monastiraki: M3 above, M1 below;
  Omonia, Attiki: M2 above, M1 below); otherwise the lower number on top
  (Syntagma: M2 above, M3 below). They show the direction of travel: the leg card's header
  (`[M1] → [Kifisia]`) and the station page's direction cards, both with
  the large pill; the station page's title, in the large size; and on the
  Trip page, the station a walk goes to for a metro ride (decision 68).
- **Exit signs** (`exitSign`), like the ways out in the stations: the
  station sign with a grey top edge (`--wh-sign-exit`) in place of a line's
  colour, and nothing on its bottom edge. Used on the Trip page's "Way out:".
  Tram, suburban and bus stops have no signs: they stay as words.
- **A direction's sign names where the line ends**, as the real ones do,
  even when the next train turns back sooner: M3 toward the airport is
  "Airport", not "Doukissis / Airport" (`lineEnd` in `/js/core/metro.js`).
  So does "Changing to M3 toward …" and what screen readers hear.
  The suburban railway is the exception: a train names where **it** ends,
  as many end sooner than their line (A1 and A4 at Tavros, A3 at Afidnes or
  Oinoi) and trains are rare, so the one that comes is the one to read
  (decided 8 November 2026, decision 41), named as the train shows it,
  without the "(suburban)" that tells its station apart in the subway
  planner's list.
- In the page's language only, tight, one line where it fits (a name too
  long for the screen at large text wraps). A label, not a link. Change and
  get-off stations stay plain links. The name is centred top to bottom like
  the pills' (side to side it's a word: its letters have their own spaces).

## Icons

Material Symbols Rounded, by meaning: code names what an icon means
(`icon('walk')`, `{{icon "change-trains"}}`), and `MEANINGS` in
`server/pages/icons.js` is the one list of meanings and their pictures.

- **One meaning per icon, one icon per meaning.** Walking directions are
  the walking figure everywhere; changing trains is one figure, not two
  arrows.
- **Outline beside a word. Filled when the icon stands alone as the
  information**: status (all clear, warning, error) and the symbols in the
  train (the way out, a lift). **The current tab is filled**, the others
  outline.
- **A toggle's icon is outline when off, filled when on**: the favourites'
  star, gold when starred, and Nearest and My location, blue when on
  (`aria-pressed` says it to screen readers).
- Each carriage to ride in shows how it leads off the platform, filled: an
  escalator up, stairs, or, while that isn't recorded (`escalators` and
  `stairs` in positions.json, set in the station editor), an up arrow. A
  lift is marked on its own carriage. The walking figure is for walking
  directions only.
- Under every set of train diagrams (trip results, a station's page), a
  legend says in words what they show: open, closable, only the symbols
  that are there (`diagramLegend` in `/js/core/metro.js`).
- Sizes: 1.25em beside words (Material draws inside a margin), centred on
  the capitals; 1.5rem in the navigation (`icon-nav`); 1.75rem on the offline
  page's tiles; 3rem above a page's message (`icon-message`).
- Colour follows the text, except the offline page's tiles and section heads
  (primary), the carriage to ride in, the lift, and status icons.
- A new icon: add its meaning to `MEANINGS`, then `npm run icons` copies its
  SVG into `server/icons/` (the package is a dev dependency; the server
  never installs it).

## Components

### Notice

One boxed message, `notice(tone, icon, content)` in `/js/core/html.js`: an
icon and the text, in a 12px-cornered box with a 1px edge, text at `sm`.
Four tones, each also told by its icon and its words, never by colour
alone. The tone follows what the message means for the answer (decision
43):

| Tone | For | Icon |
|---|---|---|
| `danger` | Something Wayhop uses isn't working, so the answer is missing it: bus or train times that didn't load, the suburban railway left out for the day, live times unavailable (buses or trains); a lift status missing or over 30 minutes old | error |
| `warn` | The answer may be off: an old timetable, no route, paused or stale times, a disruption, a station that can't be reached step-free | warning |
| `info` | How to read the answer: tomorrow's first trains, a long walk, a newer Wayhop waiting, lifts out where the station can still be reached | what it's about: night, walk, bus, step-free |
| `ok` | All clear: no disruption announcements | ok |

An error, a warning and all clear always show their own status icon,
filled, except the step-free notice, which keeps the step-free symbol as a
warning too, so the people who rely on lifts spot it at once (decided 10
November 2026). Margins come from where it's put (`mb-3`), not from the
notice.
Yellow is for warnings only.

A warning that says the same every day, like the metro timetable having
ended, is one closed line (`closableNotice`, closed): what happened, with
the chevron; the rest once it's opened. Opened, it stays open while the page
draws its answer again; the next page starts closed (decision 74). A
warning about today, and every error, stays open, except on Home, where
the disruptions are one closed line (below, decision 81).

Nothing under an answer says where its times come from: the About page
credits every source (decision 43). A message about the answer goes above
it.

### Step-free notice

`liftNotice` in `/js/core/lifts.js`, above an answer that uses stations: the
stations that can't be reached step-free (`warn`) or have lifts out but can
still be reached (`info`), with the step-free symbol in both, closable to
its first line, which names them. On the Subway page, on a station's page,
and on the Trip page, after its messages, for every station the ways shown
board or get off at; to a rider followed along the way, only the stations
of theirs, and another way with a station the notice would name shows the
step-free symbol, as the notice has it, at the right end of its heading:
in `--wh-warn` where a station can't be reached step-free, in the text's
colour where lifts are out but it can, said as the notice's first line
("Step-free access: Syntagma") with the way (`stepFreeMark`, decision 93).
No source line under it. A lift status over 30
minutes old, or none, is an error above it ("Lift status isn't up to date
right now, so some lifts out of service may not be shown"), for an answer
with a metro station, with any outages already known still listed under it
(up to 2 hours old): the error never says outages aren't shown, as some may
be. A notice that only lists platforms with steps ends with
`liftCaution` (decision 18).

### Time badge

One badge for when something leaves, buses and trains alike:
`timeBadge(tier, content)` in `/js/core/times.js`, text at `sm`, weight 700,
tabular figures, 6px corners. Its colour is how soon:

| Tier | When | Look |
|---|---|---|
| `due` | 3 minutes or less | solid green, dark text |
| `close` | 4 to 8 | green tint |
| `later` | 9 or more, and every clock time (tomorrow, the first trains of the morning) | neutral |

For trains, the **last** train is red and the **second to last** amber,
overriding the green. Never colour alone: the badge's text for screen
readers and its `title` say it, and a line of its own under the line and its times says it to the
eyes ("Last train 23:57", with the clock time, so it's clear which badge it
means). The tints are 10% of their colour, which keeps the text on them at
4.5:1 on every surface (`test/accessibility.test.js`).

A late suburban train's badge is when it actually leaves: no timetable
time and no "running late" line (decision 47).

A badge of minutes counts down by itself, every page alike, until a fresh
answer draws it again, and is gone once it would read -1': a timetable's
train as it leaves, OASA's bus a minute after its time (decision 61). It's
drawn with `minutesBadge(…, { at })`, which keeps its time on it for
`countBadges()`. A ride the rider is on, or has done, shows no badges.

### Tag

A short fact about the thing beside it ("Doors open on the left", "Only
available in Greek"): `.tag`, a pill with a 1px control edge, 14px text in
the body colour, an icon in front when it helps. Quiet: a tag never takes
a meaning colour, and it is not pressable (blue is for what you can press).

### List rows

A stop and a search result each end in the same quiet line
(`--wh-divider`), none under the last. The buses inside an opened stop have
none: the space between them groups them.

A bus stop's row is two lines (decision 79). On top, the stop's line: its
name, strong, then how far it is, small, and at its right end the star and
the walking figure, each as tall as the line. Under it the next bus across
the row's whole width: its plate, where it goes (up to two lines before
it's cut short) and its time at the right end, level with the plate. The
whole of both lines, but for the star and the walking figure, is the
button that opens the stop. Its code isn't on the stop's line, where it
was one number too many; screen readers hear it with the name.

Opened, the list of buses takes the next bus's place, drawn the same way:
one row a line and where it goes, its plate as large as the next bus's,
every plate in the stop as wide, so where each bus goes starts at one
edge. The line's next bus is the badge at the right; its next two are
under where it goes, "then in 15', 31'", badges drawn as the words around
them. After OASA's buses, the lines with a bus not on its way yet by the
timetable (decision 87): a quiet line, small and secondary, "Not on their
way yet, by the timetable", then their rows drawn the same way, every time
"~". With no bus from OASA, its words first ("No upcoming arrivals"), then
those. Under the rows, its lines, then "Stop 10361" (the code, as on its
sign), smaller, at the right end of the lines' last line.

### Walking directions

The walking figure, grey, as tall as its row, at the far right: a bus
stop's row on the Buses page, and on the Trip page each walk and each stop
where any of several buses will do. The words beside it ("Walk to Tavros")
are plain text, not a link; screen readers hear "Walking directions to
Tavros".

### Start from here

Nearest on the Subway page and My location on the Trip page are one toggle.
Off: grey, the icon outline. On: blue, the icon filled, following where you are. On by default when the page opens without
a start, from a recent position or a location the browser already allows;
nothing asks for location when the page opens. Typing or picking a start,
swapping, or blocked location turns it off; pressed again, it looks again.
A field it filled, like one holding a station or a place picked, has its
words selected by the tap into it, so typing replaces them; a tap once
it's in the field places the cursor, to edit them.
It's its icon alone, at the right end of From's row (below), with its
name for screen readers and as its tooltip.

### From and To

On the Trip and Subway pages, one block of two rows, From above To
(decision 76): each label small (`--wh-fs-xs`, secondary) over the top of
its field, which reaches up under it, so a tap on the label types there
and the focus ring goes round both; one divider between the rows; the
block's edge `--wh-control-edge`. The swap button sits at the block's
right, between the rows. From's row ends with its icons: on the Subway
page the walk to the boarding station, then Nearest; on the Trip page My
location. A field's status line is inside its row, under the field. Below
20em wide (large text) the row's icons go on a line of their own under
the field.

### Switch

For a setting that stays until it's changed, like showing the tram stops or
the suburban railway's stations, in words on one line, side by side while they
fit: Bootstrap's switch with its label, in `--bs-primary` when on
(Bootstrap's own blue is fixed), and the whole row at least 2.75rem high. What
acts on the page right now stays a button, like Nearest.

### Toast

A short message that goes by itself (4 seconds), a pill above the bottom
bar as wide as its words (one line while they fit), for something that needs no answer: "Ready to use offline", once. It
never covers what's being typed or drawn: it waits until no text field has
the keyboard and the page hasn't changed for 2 seconds, and goes as soon as
the person scrolls or touches the page (`toast` in
`public/js/core/shell.js`).

### Sections

Info's sections (the `section` and `subsection` partials) start closed, and
each one is still found, by people and by search:

- Each has an address: `/info#airport` opens the airport section, at once,
  and scrolls its heading to the top of the screen; a part inside one,
  like `/info#metro`, opens its section too. The address follows a
  section opened by hand, in place (Back leaves the page, not a section),
  and goes back to the section around it when one is closed.
- Closed, the content is still in the page, `hidden="until-found"`: find in
  page, and a search result's link to a piece of its text, open it.
- Each opens with a sentence or two answering its question in the words
  people search with ("To Athens airport from the centre: metro line 3…"),
  then the details.
- Other pages link to a section by its own name ("Closing times", "Getting
  to the airport"), so the link reads as the heading it opens: every metro
  station and tram stop to Closing times, the Airport's two stations to
  Getting to the airport.

### Motion

Only where it shows what changed (decision 82), and never when the phone
asks for less motion (`prefers-reduced-motion: reduce`); nothing loops,
nothing plays on every card, and a browser that can't do it just shows
the change.

- **Moving between pages**: the page cross-fades and the current tab's
  highlight slides to the new one, a quarter of a second; the bottom bar
  and the sidebar stay put (`style.css`; that a page takes part,
  `@view-transition`, is in its `<head>`, so it's there however late
  `style.css` comes). The
  highlight is a layer of its own (the tab's `::before`): it slides alone,
  the icons and labels staying in the bar and turning as it passes, and it
  only moves, never resizes, so a phone plays it smoothly while the new
  page starts (`public/js/core/page-transition.js`, in `<head>`). On a
  phone a tapped tab gets no grey hover box. The station editor has none.
- **Times**: a badge whose minute is counted down rolls the new number up
  (a third of a second), and one turning due grows once; a bus time a
  fresh answer from OASA changed gets one ring in the press colour, on the
  Buses page and Home, the times it didn't change staying still. The
  badge carries how it just changed as a class for one drawing
  (`MOTION` in `/js/core/times.js`); a bus stop's rows are keyed by line
  and where they go, so a change is found. "then in" stays still.
- **Opening lists**: the legend, a closable notice, a route on the Subway
  page and the Trip page's other ways open to their height and close the
  same way, about a quarter of a second (`::details-content`); the stations
  on the way too, only when tapped (`.leg-stations-moving`), so the page
  drawing them again doesn't replay it. Info's sections already slide
  (Bootstrap's collapse).
- **On the Trip page**: another way taken slides up into the way shown in
  full's place, the rest cross-fading (a view transition; a take that
  waits on its check doesn't slide); the switch's "Switching to it in
  N s" has a bar under it in the press colour, as wide as the seconds
  left, sliding from one second to the next and stopping where the
  countdown does (T14); a new answer's strip, on the Trip and Subway
  pages, draws itself left to right once, its parts one after another,
  never on a refresh.

## Home

What's near, now (decision 81). From the top:

- **Wayhop's name**, the logo and the wordmark, on phones only (the sidebar
  has it on wider screens), with **"No disruptions"** at its right: a chip,
  the all-clear icon in the close green, once every source answered.
- **A disruption** is one closed line under it (`closableNotice`, warn):
  the first one's title, cut short with "…" to stay on the line, and "+N
  more" at its end; opened, each of them, then "All announcements" on Info.
- **"Where to?"**: a link drawn as a field, `lg` text in the secondary
  colour, the place icon in the text's, `--wh-control-edge`; it opens the
  Trip page.
- **The starred stations**, chips that wrap: a gold star, the name, at
  least 2.75rem tall; each plans a trip to it (`/trip?to=`).
- **"Near you"**, in small capitals, then two cards. The station's: its
  sign and how far, the walking figure at the right; a row a line and
  direction, its pill (as wide as every other in the card), where it goes,
  and its next two trains as time badges at the right. The stop's: its
  name (a link to it on the Buses page) and how far, the walking figure;
  its buses as an opened stop draws them (List rows), at most four; under
  them "All stops near you" and the stop's code, smaller, at the right.
  Below 18em wide, a train row's times go on the line under it.
- Without a position, a card-like box in their place: why, and "Use my
  location" or "Try again" where it helps.

## A bus line's page

Design G of the line-page canvas (decisions 86 and 99), `/buses/040`. From the top:

- **The breadcrumb**, Buses and the line's plate.
- **The line**: its plate (`l`) and name as the page's `<h1>`
  (`--wh-fs-xl`), the star at the far right, one for each direction (each
  direction is a favourite of its own). Under it **its two directions side
  by side**: "To" small (`--wh-fs-xs`, secondary) over where it goes,
  strong, each a button at least 2.75rem tall, in one box with the control
  edge; the one shown as the theme switch's choice (the press colour, its
  tint and a ring); under each other when they don't fit. A line that goes
  round has "To …" in words. Nothing is pinned.
- **One line of today's hours** (`--wh-fs-sm`, secondary, the times
  strong): "All day" or "05:00-23:30", then ", now every 10-15'" from the
  schedule around now, and "Today is a holiday: Sunday's buses." on one.
- **The stop**, a field as the Trip page's From, alone in its block:
  "Stop" small inside it, the stop's name, Nearest (the icon alone, filled
  while it follows you) at its right. Under the name, inside the block, its
  tags (a pill with the control edge: "Nearest to you", "Only 22:00-06:00")
  and how far it is. Tapped, the field lists **the direction's stops in
  order**, a rail down them as the Trip page's timeline: "~12'" into the
  line at the left (small, secondary), the rail with a dot for each stop
  (a stop only some buses call at a smaller, dashed one; the one picked
  filled in the press colour, its name too), then the name and the stations
  near it as chips. Typing filters it by a stop's name or a station's, in
  Greek or Latin letters; searching, the rail goes. Under the block, the
  stations near the stop as chips, each a link to its page, then "Trip
  from here", its icon and words (`--wh-fs-sm`, strong, in the link
  colour, at least 2.75rem tall), opening the Trip page from the stop
  (decision 88); on a line of its own when they don't fit.
- **"Next here"**, small and secondary, then its next two buses as time
  badges: OASA's live times; with none of the line, those not on their way
  yet by the timetable, "~" (decision 87); nothing when there are none.
- **Its buses by the hour**: "Departures" (`--wh-fs-lg`) where every time
  is a bus leaving, "Times here" where they're worked out, with "Now"
  (another day "This time") at the right once the window is scrolled away.
  The day buttons under it, one for each of the line's own days (the days
  of the week with the same buses), pills at least 2.75rem tall, the one
  picked blue on its tint with a blue edge: "Weekdays", "Saturday",
  "Sunday" for a line with those, "Every day" for one the same all week;
  any other line's all by the days' short names, two or more in a row a
  range, the others with commas ("Mon-Thu", "Sat-Sun", "Mon-Tue, Thu-Fri"),
  heard whole ("Monday to Thursday"). Then the window, about nine rows tall
  in a box with the border colour, a row an hour: the hour strong, its
  minutes after it, "~" before a time worked out, the way's mark after (*,
  †, ‡, small and secondary); today, the buses gone in the secondary
  colour, the next one boxed with the control edge and the hour now on the
  raised surface with "Now" at its right. The hour now (another day, the
  same time) a third of the way down. Under it what the marks say, and when
  the times are worked out, that they are; small and secondary.
- **The whole line, for the day picked**, under a divider: first and last
  bus (or "All day"), the whole ride ("~40-70'"), how often by part of the
  day (a cell each, "from" small over "every" strong, the part now on the
  raised surface and heard as "now", today), and the stations to change to:
  a chip each, the station's line pills and its name, a link to its page.
  Last, where the times come from, small and secondary.

The other direction's stops and facts, the closed list of stops and the
other days' facts are in the page as words, hidden until found (as Info's
sections): found, the page turns to that direction or day, or opens the list.

## The Trip page

The Trip page came a week after version 1; version 2 of the guide has its
rules, with a picture of a way shown in full.

- **No heading on screen**: the form comes first, as on the Subway page;
  "Plan a trip" is the page's title for screen readers and the browser tab.
- **From and To stay on the page**, as the Subway page's fields do: either
  one can be changed at once, and a place picked plans the trip again. How
  exact a place is ("About here, between 41 and 49", "Metro station") is
  said under its field; a station is named in the page's language.
- **The way shown in full** is one card. Its heading is how long the trip
  takes and when you arrive, both in the body colour. Walks and bus rides
  are rows with a 3rem column on the left; metro, tram and suburban rides
  are the Subway page's leg card, inside the trip's card without its box.
  Every other way is one line. Nothing under the answer.
- **The timeline** (decision 78): down the 3rem column, the way's rail,
  drawn as the strip draws it: a walk, a "Way out:" step and a "Same
  platform" step a 3px dotted line, a train's ride a 0.375rem bar in its line's colour, a bus's
  `--bs-secondary-color`. A walk's minutes and a bus's clock time sit on
  it, the card's colour around them. A train's card sits beside the rail,
  with no edge, fill or padding; a station's mark crosses the rail where
  it's boarded, and the way ends at a square, both in the body colour.
  Where any of several buses will do, the rail pauses and their stops keep
  the card's width. The rail of steps done fades with them. At large text
  (the steps under 14em) there's no rail, and a ride's card takes the
  whole width. A picture, hidden from screen readers: the steps say it.
- **The strip** (decision 77): under each way's heading, on the Trip page
  and the Subway page alike, the whole way as one bar the card's width:
  each part as wide as its minutes, in twentieths of the bar, at least
  0.25rem. A ride is a 0.5rem bar in its line's colour (`.strip-m1`, the
  stations' strip's), a bus `--bs-secondary-color`, its plate's neutral; a
  walk is a 3px dotted line, a wait a 3px line in `--wh-control-edge`,
  both secondary. It adds up to the heading's minutes: from when the way
  starts (a wait for the first train included) to the door; a morning's
  first train, and the Subway page's routes, from the walk to it. Another
  way's strip is the small one, 0.375rem and 2px lines. It's a picture,
  hidden from screen readers: the steps say all of it. Forced colours
  keep its colours.
- **Another way**, under "Other ways": its heading, then one line, the walk
  to it, its pills and where it starts. Its heading is its range over the
  half hour until OASA's live times time it (decision 63); then it's its
  minutes and "Arrive about …", as for leaving now, and the line ends with
  its first bus's badge, OASA's, or "· Not on live times yet". The other
  ways come the soonest there first. To a rider followed along the way
  (decision 63) they're the ways on from where they are, the same way:
  from where one leaves the ride they're on, its rides; never the way the
  switch is offering. On a ride, only ways there sooner than staying on,
  and each says where it leaves the ride first, "Off the M3 at Chalandri ·
  Walk ~1' · …", its strip the rest of that ride in the line's colour
  (decision 83). Walking or waiting, one more than 5 minutes after theirs
  is its card all the same, its heading saying how much later after when
  it gets there, "Arrive about 22:17 · 10′ slower", in the secondary colour
  (`trip-later`); more than 60 minutes after, none (decision 95).
- **A way quicker by OASA's live times** (decision 72) takes the first
  card's place before the rider leaves: "Quicker right now, by OASA's live
  times." above it, where "It depends on when you leave." would be, and its
  heading its minutes and "Arrive about …" by those times. The way it
  replaced is among the other ways.
- **The last chance to get there sooner** (decision 96): near the end of
  service, a way that can be caught leaving now, whose trains, trams or
  buses stop before the half hour is out, and that gets there more than 3′
  sooner than the way the half hour stands for, takes the first card's
  place while it can be caught: "Leave by 23:48: the last chance to get
  there this way." above it, where "It depends on when you leave." would
  be. The way it stands for comes next. A minute past that time, it's gone
  and the line with it.
- **A walk**: `~16'` on the left, "Walk to …" with the distance under it,
  walking directions at the far right. A walk to a metro ride's station names
  it as its station sign, "Walk to [Syntagma]" (decision 68). A tram,
  suburban or bus stop, or the destination, stays as words. When the rider
  is followed, a walk behind them drops its distance.
- **A metro station's exits** (decisions 51, 68): a walk into a station
  for a ride from there names no way in, because the street has only the
  station's sign. Its walking directions still lead to the exit Wayhop
  picked. After a metro ride, the exit to leave by is a step of its own,
  "Way out:" and then the exit sign, with nothing on the left, and the walk
  after it starts there. The exit's name is as its sign says it, in the
  page's language or the other one when only one is recorded. A station
  without exits recorded, or an exit without a name, says nothing. An exit
  with no sign is never drawn as one (decision 102): it's words, "Way out:
  no sign, towards Akti Kondyli", its name the street it opens on, then how
  it's left by when it has one way out ("by the stairs", "by the escalator",
  "by the ramp", "no stairs") and "a step or two" where recorded. Before
  "Then any of these buses", each stop can be nearest a different exit, so
  each says its own, "Way out: [exit]" above its row, and its walk is from
  there.
- **A change on the same platforms**: where the metro and the suburban
  railway share them (the Airport, Koropi, Paiania-Kantza, Pallini), the
  change between the two is a step of its own between the cards, "Same
  platform", with nothing on the left and no walk. The Subway page says it
  after the change, "Change to [A1] · Same platform"; a station page's
  Changes says it in place of the minutes on foot, with the change symbol
  instead of the walking figure.
- **A bus ride**: on the left, the clock time it leaves, `md`, bold, the
  body colour, with `~` when it's from OASA's timetable. The heading is the
  M plate and "towards …" in words (a bus shows where it goes on its front,
  so no station sign). At the right end of the heading's line, the bus's
  badge and the next one's; none an hour or more away, as the clock time
  says it. Its foot is a metro card's (decision 53): "Exit at" and the stop
  on the left; on the right, the ride's minutes, `~` unless OASA has the
  bus boarded due there, then "N stops", a button that opens the stops on
  the way: the card's list on a grey strip, each stop linked to its Buses
  page, with the metro and tram pills of a station within 150 m. Where
  any of several buses will do, each stop is the Buses page's stop row
  (decision 48), across the step with nothing on the left: the
  walk to it (`~4'`) where the Buses page shows how far, the next bus of the
  rider's lines with where it goes and its badge, the walking figure; no
  star. Opened, the rider's lines they can still catch there, one row a
  line and where it goes, as on the Buses page.
  None on live times: their lines, and "Not on live times yet".
- **A metro, tram or suburban ride** is the Subway page's card without its
  box (`legCard`, decisions 46 and 78), beside the rail: where
  to board, the L pill → the direction's sign, the badges, the last-train
  words, the train diagram (metro), notes, where to change or get off, the
  stations on the way. Its badges start at the first train the rider can
  catch, the one the way is timed on: now plus the walk to the platform, or
  after a ride, from when they get there; past an hour, clock times. It
  always says its ride's minutes, as the trip's are door to door; no "Change
  to …" line between two cards, as theirs say it. The suburban railway is
  the same as the metro and the tram (decision 47): a late train's badges
  are when it actually leaves. The legend of what the train shows comes
  under the way; no "Where to stand" button.
- **Above the answer**: notices by their tones, and the step-free notice.
- **My location** works exactly like Nearest, and follows the rider's own
  ride (decision 50). Until the way shown in full can be followed (walking
  is quicker, no answer yet), it re-plans when the rider is 20 m or more
  from where the trip was last planned (or the fix's accuracy, when that's
  worse), at most every 2 minutes.
- **Following your ride**: with My location on, once the rider is 20 m
  from the start (or the fix's accuracy, when that's worse), the way shown in full is theirs. The step they're on has a
  bar in the brand colour down its left (`aria-current="step"` for a screen
  reader); the steps done stay where they are, in the secondary colour, a
  ride's time no longer strong; where a bus can be any of several, only the
  stop the way boards at is marked. The card's heading is when they arrive,
  in place of the range, which was for someone still at the start. From's
  status line says "Following your ride", or "Last position N′ ago" once no
  position has come for 2 minutes (underground): nothing is assumed
  without a fix, and the way stays timed as at the last one. Nothing new
  to press: My location off (the button, typing a start, swapping) stops
  it, and the trip is planned ahead as before. Off the way (for a minute,
  100 m from the stop waited at or a bus or tram's road, 300 m from a walk
  or a train's line), the trip is planned again from where they are.
- **Asking for riders' times** (decision 84): the first time a metro or
  tram ride is followed, a card above the answer asks once, its heading the
  question, a sentence on what's sent, a link to the privacy page, and
  "Yes" (primary) and "No thanks", as the quicker way's buttons. It takes
  no keyboard and is said once. Answered, it goes, the keyboard goes on to
  the switch at the end of the page that says the answer and changes it
  (Switch), and that's said.
- **A quicker way on the way** (T14): with the ride followed, at each stop
  the page looks ahead from the stops still to come. A way 3' or more
  sooner (a bus only when OASA has it coming in time) is the quicker way's
  card under the way, with "Switching to it in N s, unless you keep your
  route." under its words (`role="timer"`, said once when it comes up),
  and is switched to when that reaches none. The countdown waits while the
  card is held down or has the keyboard, and the answer isn't drawn again
  under them meanwhile. A buzz where the phone can (Android); nothing
  outside the page. Switched, the card's heading says "The quicker way",
  the rider stays on the step they're on, and "Back to my route" goes back.
  A way kept over, or gone back from, isn't offered again in the trip.
  Once the rider is on the first ride, this takes the place of the quicker
  way on a decision.
- **Another way taken** (T18, decision 64): each of the other ways is one
  button, the whole card, with a chevron (`more`) at its right: one Tab
  stop each, said "Take this way: …" (its badge in the name, which changes
  once a minute), the card's hover and focus as a home tile's. Taken
  before the rider leaves, it's the way shown in full, "The way you
  picked" at the right of its heading in place of "Best on most
  departures", and the way it replaced is among the other ways, to take
  back the same way; the keyboard goes on to its heading, a tap is said.
  When a new half hour no longer has it, a warning above the answer says
  it can't be caught any more, and the half hour's own is first again; the
  warning goes with the next half hour, or once the rider has left, and a
  way kept from an earlier visit that's gone before it's shown is dropped
  without one (decision 97).
  Followed, the ways on from where the rider is are buttons too: on a ride,
  one is taken as the switch's quicker way is (T14), "The way you picked"
  in place of "The quicker way", with "Back to my route", a countdown
  called off; walking or waiting, the trip is planned again from where
  they are with that way first, as off the way. A way whose bus OASA had
  coming, with that answer 30 s old or more, says "Checking…" in its
  chevron's place while its stop is asked (the button does nothing
  meanwhile, at most 5 s); its bus gone, it isn't taken, a warning above
  the answer says so, the keyboard stays on it, and the ways are worked out
  again.

## Tests

- `test/design.test.js`: the tokens are the scale; sizes, corners, shadows,
  px and breakpoints in `style.css` use them; cards' 16px of padding.
- `test/accessibility.test.js`: in both colour modes, every text colour on every surface, the line
  colours, the control edge; and that no page shows a line's name outside
  its pill (`bareLineProblems` in `test/support/markup.js`, which the
  checks on what the browser draws run too).
- `test/icons.test.js`: every icon the code shows is a meaning, every
  meaning is shown, no picture means two things, status and train symbols
  are filled, `server/icons/` matches the list and the package.
- `test/theme.test.js`, `test/browser/theme.spec.js`: the mode logic, the
  switch, remembering, forced colours; `pages.spec.js` runs axe-core on
  every page in light too.
- `test/times.test.js`: minutes are written one way: no string writes
  ′, "min" or "{minutes} minutes", and no script draws the mark but
  `times.js`.
- `test/browser/text-size.spec.js`: every page at 200% text, as above, the
  Trip page's answers (a way by bus with live times, a bus ride by the
  timetable, the quicker way, a way by suburban train), and the three parts
  that change shape.
- `test/browser/trip.spec.js`: a bus ride's badges at the right end of its
  heading and a walk's directions at the far right of its row, as tall as it;
  a metro ride's card, its stations kept open through a refresh, the legend
  under the way.
- `test/strip.test.js`, `test/browser/trip.spec.js`: the strip's parts and
  shares, a rule for every share and line, and that its parts fill the card's
  width in a real browser.
