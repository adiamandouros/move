# Tools

Each folder here is one page of the app, at `/<id>`, in the navigation.
They're listed, in the navigation's order, in `TOOLS` in
[server/pages/registry.js](../server/pages/registry.js)
([decision 104](../docs/decisions/0104-tools-listed-strings-one-table.md)).
To add a tool, copy an existing folder, edit it, and add a line to `TOOLS`.

```
tools/<id>/
  page.hbs       the page's view, placed inside <main> (a Handlebars template, see ARCHITECTURE.md, "Views")
  strings.json   { "en": { "key": "text" }, "el": { … } }, the same keys in both: use with {{t "key"}} in page.hbs, or t('key') in a script
  data.json      Info only: the facts its page shows, typed by hand (INFO in registry.js)
  client/        browser files, served at /tools/<id>/; main.js is the page's script
```

A tool's `strings.json` starts with its names:

| Key | Meaning |
|---|---|
| `tool.<id>.title` | Its name, in the navigation, on tiles and as the page's heading |
| `tool.<id>.short` | Its name in the mobile nav; the same as the title when that fits |
| `tool.<id>.description` | One line, on tiles |
| `tool.<id>.page-title`, `tool.<id>.page-description` | Its title and description in search results and the browser's tab, worded the way people search (with "Athens", say) |

Its other keys start with its id (`subway.`), as every strings file's keys
start with what they're for: all of them are one table per language, and no
two files may share a key.

| `TOOLS` field | Meaning |
|---|---|
| `id` | Its folder, and its address `/<id>` |
| `icon` | [Bootstrap icon](https://icons.getbootstrap.com/) name, without `bi-`; add it to `ICONS` in `server/pages/icons.js` |
| `offline` | `true` to cache the page and its `client/` files for offline use |
| `cached` | Other tools whose `client/` files it uses, cached with its own, e.g. `['subway', 'buses']` (the Trip page draws their cards and rows) |
| `precache` | Data URLs to cache for offline use, e.g. `['/data/rail.json']` (best-effort: a missing file doesn't break the cache) |
| `send` | The strings its scripts use, by the start of their keys; its own id when left out. The Trip page sends `['trip', 'subway', 'buses']` |
| `readyBuses` | `true` to fetch the Trip page's `/data/buses.json` in the background once the page has loaded (`/js/core/ready-buses.js`), so it's kept by the time someone plans a trip. Left out of pages people only read |
| `ad` | Where it has an ad slot (`server/ads.js`) |

Longer text that doesn't suit single strings (paragraphs with links, lists)
can be written twice in `page.hbs`, as `{{#ifLang "en"}}…{{else}}…{{/ifLang}}`
(English first); the server keeps only the page's language. Every
page is rendered on the server in its language (English, or Greek under `/el`),
so the browser never translates anything.

Shared browser modules live in `public/js/core/` and are imported by absolute
path, e.g. `import { t } from '/js/core/i18n.js'`.
