# 89. A place shared from another app

Decided 2026-12-05 · In force

## Situation

A rider who has found a place in another app, most often Google Maps, has
had to type it into the Trip page again. An installed web app can be in
Android's share menu (a `share_target` in its manifest; iPhones offer this
to no web app), and since [88](0088-a-place-in-a-link-to-the-trip-page.md)
the Trip page can be opened with a place.

What Google Maps really shares was looked at on the rider's phone on 5
December 2026 (Google Maps 26.49 for Android): nothing but a short link,
`https://maps.app.goo.gl/<code>`, for a place, an address, a station and a
dropped pin alike. The link's one redirect leads to a Google Maps address
that holds coordinates only for a dropped pin (and in town a pin always
became the shop or the address under it). For anything else it holds the
place's name and address, such as "Μουσείο Ακρόπολης, Διονυσίου
Αρεοπαγίτου 15, Αθήνα 117 42", or just "Σύνταγμα", and Google's own id
for the place. Wayhop's address search
([22](0022-address-search.md)) finds these exactly once the postcode is
left out, in Greek and in English.

Agreed with the rider on 5 December 2026, every option as recommended.

## Decision

- **Wayhop is in Android's share menu**: each language's manifest has a
  `share_target`, so a place shared opens the Trip page in the app's
  language.
- **Google's short link is followed by Wayhop's server**: one request to
  `maps.app.goo.gl`, rebuilt from the link's code alone, whose redirect is
  read and not followed. Google sees Wayhop's server, not the rider's phone,
  and the page it leads to is never opened. Other shares are read without
  asking anyone: a Google Maps address, a `geo:` link, coordinates, or
  else the words themselves (a contact's address).
- **What's shared stays out of the logs**: it's sent in the request's body
  (`POST /trip/shared`), as typed addresses are, and nothing keeps it. The
  server finds the place and opens the Trip page with it after `#`, which no
  server is sent. A link's place is in the query (88), as other sites and
  apps can only send that; a share is Wayhop's own, so it can do better.
- **The place shared is To**, from My location, as a link with only To.
  The swap button turns it round.
- **Set only when sure**: a house number found exactly (or at the end of a
  range of numbers), named by the place's name before it, or the one place
  of that name (a station is that station, as one picked). Otherwise the
  words go in To's field, looked for as if typed, so its list offers what
  they may mean. A point outside Attica, or a share nothing can be read
  from, says so under To.
- **At most 10 shares a minute from one phone**, as each may ask Google
  once.

## What follows

- Two taps take a place from Google Maps to a trip there.
- Google can change where its short links lead without notice: a nightly
  check (`test/live/`) follows two of them, a station and a museum, and
  fails when they stop leading to their places.
- The privacy page says what a share sends, where it goes and that Google
  is asked.
- Android installs the new manifest by itself, usually within a day of the
  app being opened; until then Wayhop isn't in the share menu.

## Look again when

- Google's short links stop leading to a name, an address or a pin
  (the nightly check fails).
- Riders share from apps whose shares say nothing Wayhop reads.
- A rider needs a shared place as From more often than as To.
- iPhones let web apps into their share menu.
