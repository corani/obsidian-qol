# obsidian-qol

A single Obsidian plugin combining journal, note, and navigation quality-of-life features.
Configure all of them from one settings pane.

## Features

### Note navigation

`qol-navi` displays the current note's `previous`, `up`, and `next` properties
in a compact navigation bar. Properties accept a single wikilink or a list;
explicit link labels and property order are preserved. Long titles wrap.

````yaml
```qol-navi
related: true
children: true
```
````

Both options default to `false`; an empty block shows just the navigation bar.
`related` adds a collapsed list of related links. `children` adds a collapsed list
of notes whose `up` links directly to the current note, sorted naturally by
filename. Multiple parents are supported; descendants are not included.
Both lists show a count and expand independently, with one link per line.
Empty sections are omitted, and a block with no links or weather renders nothing. Missing
destinations remain clickable. Navigation refreshes when metadata changes.

When a note has a `weather` property, its emoji selects a full-width 8:1 weather
banner above the navigation links. The mapping follows the vault's daily skill.
An empty or unrecognized value shows the neutral banner; an absent property
shows no image. Images are bundled in the plugin stylesheet for offline use.

### Quotes

`qol-quote` renders the first `[!quote]` callout from a note with `type: quote`,
preserving its Markdown and attribution. `filter` is an optional list of tags;
matching any tag qualifies, including descendant tags such as `work/software`
when filtering for `work`. An empty filter includes all eligible quote notes.
`author` optionally filters the author frontmatter by name or quoted wikilink
(case-insensitive, using the linked note name). Author and tag filters both apply.

`count` defaults to 1. Set it to a positive integer for up to that many distinct
quotes, shown as consecutive callouts, or 0 for all matches sorted by vault path.
Each callout header links to its source note.
Long quotes initially show up to five lines. Click the callout background to
expand or collapse it, or focus the callout and press Enter or Space. Links, pin
buttons, and text selection keep their normal behavior. Each quote expands
independently; expansion is temporary and does not change the source note.

Selection uses a stable hash of the containing note filename modulo the number
of matches sorted by vault path. It stays the same across reloads and devices
until the matching set or filename changes. For multiple quotes, selection continues
through the sorted matches from that starting point, wrapping without duplicates.
The top-right pin button saves the
selected note path in `quote`; click again to unpin. A pinned quote overrides
tag and author filters and remains selected when other quotes are added. `quote` also accepts
a manually entered note name, vault path, or quoted wikilink. Missing pinned
notes produce a message rather than silently choosing another quote.
Pinning is available only with `count: 1`; other counts hide the pin button and
ignore any saved `quote` value.

### Maps

`qol-map` blocks and **Maps: Open map** show the current note or all vault locations.
Locations come from coordinate-valued `location` properties, lists of linked places,
and inline `geo:` links. Markers use note stickers and open their notes; overlapping
markers offer a choice. The sidebar follows the active note.

Blocks accept `query` (`"$filename$"`, the default, or `""` for all locations),
`center` (`[latitude, longitude]`), `zoom` (0-19), and `height` (150-1200, default 320).
Carto Voyager is the only tile provider. Select its API key through Obsidian Secrets
in Maps settings; the key is not stored in the plugin settings file.

**Maps: Search places** opens a results list and adjustable map preview. Search runs
only on Search/Enter, using your notes and Nominatim, with caching and serialized
requests. Drag the marker or click the map before setting a note location, creating
a place, inserting a geo link or inline map, or copying coordinates. Inline maps
save the preview center, zoom, and chosen query. The optional location checkbox
replaces the entire existing location; leaving it unchecked preserves metadata.

New places default to `Places` and `templates/Place.md`. The template uses plain
`{{title}}`, `{{aliases}}`, `{{location}}`, `{{date}}`, `{{created}}`, and `{{updated}}`
placeholders. Leave frontmatter placeholders unquoted to preserve typed arrays.
The starter template is in `tests/fixtures/maps/Place.md`. Existing Map View
blocks and templates are not migrated.

### One Line

Renders "One Line" journal entries from previous years (same day), or from the
anchor date's week, month, or year. Place an `oneline` code fence in a review note.

````markdown
```oneline
period:    day          # "day", "week", "month", or "year" (required)
date:      2026-09-22   # YYYY-MM-DD or "today"
title:     On this day  # overrides settings default
section:   One Line     # heading to extract
limit:     5            # day mode only
showtitle: false        # hide title bar for this block
```
````

Month reviews show weekly summaries from the weekly notes' "One Line" sections.
Expand a week to read its daily entries, indented underneath. Year reviews show
monthly summaries, expanding into weeks and then days. Every group starts collapsed;
the summary stays visible. **Expand all** / **Collapse all** controls affect every level.

Write a summary under "One Line" in a weekly or monthly note, before or after an
existing `oneline` query. Query blocks are excluded from summaries. A missing or
empty section, or one containing only a query, shows "No summary yet" and still
lets you expand the underlying entries. Existing review notes remain linked even
when they have no summary or children. Missing review notes are represented when
they have child entries; entirely absent branches are omitted. Notes are never
created or rewritten by the block.

Weeks follow Obsidian's current locale. A week spanning two months appears in both, with the same
weekly summary but only that month's daily entries. Entries retain their full
Markdown and source-note links, ordered oldest first. `limit` only applies to day mode.
Configure weekly and monthly source folders in the One Line settings; review
filenames use `YYYY-Www.md` and `YYYY-MM.md` respectively.

The anchor date comes from the block's `date`, then the containing note's `date`
frontmatter, then its filename (`YYYY-MM-DD`, `YYYY-Www`, `YYYY-MM`, or `YYYY`).
Month and year titles show the selected month/year unless overridden by `title`.

### Birthdays

Renders a card block with a table of birthdays from your People notes on daily, weekly,
and monthly notes.

````markdown
```birthdays
period:    day          # "day", "week", or "month" (required)
date:      2026-09-22   # YYYY-MM-DD or "today"
title:     Birthdays    # overrides settings default
living:    true         # show only living people
showtitle: false        # hide title bar for this block
```
````

Person notes must have `type: person` and a `born: YYYY-MM-DD` frontmatter field.
People with a `died` value, including an approximate or unknown death date, are shown
in muted text, including their name links and dates.

### Modified

Renders two collapsed callouts listing notes created or modified within a given period.

````markdown
```modified
period:    day            # "day", "week", or "month" (required)
date:      2026-09-22     # YYYY-MM-DD or "today"
title:     Today's notes  # overrides settings default
limit:     25             # max entries per callout
showtitle: false          # hide title heading for this block
```
````

The reporting period is anchored to the block's `date` override, then the containing
note's `date` frontmatter (its subject date), then its `created` frontmatter, and finally
its daily, weekly, or monthly filename. Dates are compared in local time.

Individual notes use `created` and `updated` frontmatter for their timestamps, falling
back to filesystem creation and modification times respectively. Notes created in the
period appear only in **Created**, not again in **Modified**.

### Goals

Shows interactive tasks from a weekly or monthly note, without embed chrome, headings,
or other section text. Use `weekly` in daily notes and `monthly` in weekly notes:

````markdown
```goals
period: weekly          # "weekly" or "monthly" (required)
date: 2026-10-23        # optional: YYYY-MM-DD or "today"
section: Goals*         # optional: heading prefix, or exact heading without *
```
````

The date defaults to the containing note's `date`, then `created` frontmatter, then
its daily, weekly, or monthly filename. Weekly filenames use the locale week's first day.
Week numbering follows Obsidian's current locale (`gggg-[W]ww`), as do One Line,
Birthdays, and Created/Modified Notes.
Sources are `Journal/Weekly/YYYY-Www.md` or `Journal/Monthly/YYYY-MM.md`; folders and
the default section (`Goals*`) are configurable in **Settings → Quality of Life → Goals**.
The first matching heading is used, including tasks under its subheadings.

Nested tasks, Markdown links, and completed tasks are retained. Completed tasks and
their links/dates are muted; unfinished children remain normally styled.
Checkboxes update the source note, using the installed Tasks plugin's toggle API
for completion dates, status transitions, and recurrence. Without Tasks, checkboxes
use ordinary unchecked/checked toggling without automatic dates. Source changes
refresh displayed goals; concurrent edits are rejected rather than overwriting them.

### Next actions

Lists unchecked tasks from the first matching heading (case-insensitive prefix
match, default **Next Action**), including tasks under subheadings. Notes are
grouped by their first alias, falling back to the filename, and sorted by filename.
Each group links to its source note's configured section. Notes without unchecked
actions display **No next actions defined**.

````markdown
```next-actions
folder: Brain
section: Next Action     # optional; defaults to "Next Action"
filter:
  type: project
  state: in progress
  private: false
```
````

`folder` is required and includes subfolders. The optional `filter` matches arbitrary
frontmatter property names; all keys must match. Values are type-sensitive strings,
booleans, numbers, or arrays. A trailing `*` matches a string prefix. For example:

````markdown
```next-actions
folder: Brain
filter:
  type: goals
  tags:
    - goal/*
```
````

Array filters match when any property element matches any listed filter value.
Tags tolerate a leading `#`; quote tags beginning with `#` in YAML.
Missing or empty (`null`) properties default to `false`, `0`, `""`, or `[]`, according
to the filter's datatype. For example, `private: false` includes notes without that
property. Existing values are not coerced between types.

Task text retains Markdown links and nesting. Checking an action updates its source
note through the same Tasks integration as Goals, including completion dates and
recurrence, then removes completed actions from the overview. Source edits and
property/filter membership changes refresh automatically. Dataview is not required.

### Links

Automatically appends a **Links** section to the bottom of every note with collapsed
callouts for backlinks and outlinks. No syntax required. Can be disabled in settings.
In the editor, the section follows the note's text column, including mobile gutters
and padding, and stays aligned when the layout changes.

### Quick Capture

Use **Quality of Life: Quick capture to daily note** to write a draft in a larger
native Obsidian Markdown editor, including `[[` link completion and Live Preview.
Start with `i ` for a note, `t ` for a task, or `1 ` for a One Line entry; the existing
capture prefixes are supported. Choose the destination date, then click **Add** or
press **Ctrl/Cmd+Enter**. Plain Enter inserts a new line or accepts an autocomplete
suggestion. The draft stays in memory until submitted; Cancel does not create or
change a note.

One Line captures also check off an existing unchecked "One Line Journal" task in
the destination note's Todo section (or the configured Todo section). Tags on the
task are preserved. The entry and checkbox are saved together.

### Stickers

Shows a note's `sticker` frontmatter on internal links, beside its inline title, and in
its tab. Editor links and Reading-view links have independent visibility toggles;
title and tab icons can also be switched off. These features are enabled by default.
Wiki links (including aliases, heading/block references, and relative paths) resolve
through Obsidian's metadata cache. Markdown-style internal links are supported too.
Editor decorations skip code, comments, and embeds.
Links in the Properties/frontmatter panel and dynamically rendered blocks (including
birthday results) also show stickers, following the current editor/Reading-view
visibility setting. Editable property text is left untouched.

External links get fixed, non-editable icons: GitHub's icon for `github.com`,
`github.wdf.sap.corp`, and `github.tools.sap`; a play
button for YouTube (`youtube.com`, `youtu.be`, and `youtube-nocookie.com`) and
`video.sap.com`, and a globe
for other web links. Host matching includes subdomains. An envelope is used for
email, a phone for telephone links, and folder/file-type icons for `file://` and network
file links (documents, images, audio, video, archives). Other URL schemes use an
external-link icon. These follow the same editor/Reading-view visibility settings.
Links to images within the vault, such as `[[photo.png]]` or `[Photo](photo.png)`,
also get a fixed image icon without requiring frontmatter.

Click a sticker to change or remove it. To add one, use **Quality of Life: Set/change
note sticker**, the file's context menu, or the add-sticker button beside an undecorated
inline title. The picker searches Lucide icons and the full English Emojibase emoji
catalogue by name and keyword (for example, `scissor`, `book`, or `cutting`). Multiple
search words narrow the results, with name matches ranked ahead of keyword matches.
Emoji, including skin-tone variants and flags, are bundled for offline search;
their appearance depends on your system's emoji font. You can also paste emoji
directly or enter hexadecimal codepoints such as `1f4d6`.

Existing make.md frontmatter is reused without conversion:

```yaml
sticker: 1f4dd              # emoji hex code
# sticker: emoji//1f9e0    # make.md-prefixed emoji
# sticker: lucide//library # Lucide icon
```

### Navigator and folder notes

Folder context menus include New note, New folder, New canvas, New base, and
Search in folder. Files and folders support Make a copy, Rename, and Delete,
alongside plugin-contributed actions and Navigator ordering controls. Creation
and renaming prompt for a name; copies get an unused sibling name. Renaming
updates links through Obsidian, and deletion uses its confirmation and trash
preferences.

A left-sidebar folder and note tree, enabled by default. Open it with the ribbon button
or **Quality of Life: Open Navigator**. Click a folder to open its same-name folder
note (`Brain/Brain.md`); use the chevron to expand/collapse its contents. Folders without
a note expand on click, and their context menu offers **Create folder note**. Folder
notes are hidden from the list of children.

Folder icons come from the folder note's `sticker` field. Click an icon or use the
folder context menu to set/change/remove it; setting an icon creates the folder note
if necessary. Both emoji and Lucide icons are supported.
Default folder and Markdown-note icons also open the sticker picker when no sticker
has been set. Clicking the entry's name still opens it.

Drag files or folders to reorder **siblings**, or use **Move up/down** in the context
menu. A highlighted line shows whether the drop will insert before or after the target.
This never moves files between folders.

Order is a `qol-nav-sort` list in the **parent's folder note**. The top-level list lives
in `Vault.md`. Entries are child names relative to the parent, including file extensions:

```yaml
qol-nav-sort:
  - Journal
  - Tasks.md
  - Brain
```

Inside `Journal/Journal.md`, entries would be names such as `Daily`, `Weekly`, or
`Review.md`, not full vault paths. Files and folders not listed appear alphabetically
below listed entries.

Reordering writes **one parent note**, creating it if necessary and preserving its
sticker, body, other frontmatter, and list entries hidden from Navigator.
Rename, move, and delete operations keep list references consistent; moving an entry
to another folder does not add it to the new parent's list.
Only expanded-state and hidden-path preferences are stored in QOL's plugin settings.
Renaming a folder also renames its same-name folder note using Obsidian's file manager.

Disable make.md to avoid duplicate decorations and navigation UI. Existing note and
folder-note stickers work directly from frontmatter; no import or conversion is needed.
Navigator starts in alphabetical order until you arrange entries or add `qol-nav-sort`.
QOL does not
read, modify, or delete make.md's databases or settings. Spaces, contexts, focuses,
banners, and custom icon sets are not ported.

### Timer

Open **Quality of Life: Open timer** from the command palette or use the timer ribbon
button. It opens as a tab in the right sidebar, alongside panels such as Calendar;
drag the tab to place it above or below another panel. Obsidian remembers its placement.

The ring shows the remaining time. The subtle **5 / 15 / 25** presets load a duration
without starting it. Click the central time to enter minutes (`5`) or minutes and
seconds (`5:00`), then press Enter or click away to apply; Escape cancels an edit.
The time is read-only while running; pause or stop the timer to edit it.
Changing the duration stops the current countdown. Play/pause preserves remaining
time, and Stop resets to the loaded duration. At zero, a quiet chime and an Obsidian
notice announce completion. Press Play to repeat the duration.

The timer continues while its panel is hidden or closed, and catches up after sleep.
Reloading Obsidian or disabling QOL clears the countdown. In **Settings → Quality
of Life → Timer**, configure any number of comma-separated presets (at least one,
each 1–999 minutes), or turn off the completion chime. Preset changes apply immediately
without interrupting a running timer.

## Settings

### Crosspoint Sync

Requires Obsidian 1.11.4 or newer. Configure the server URL, username, and an
Obsidian password secret in **Settings → Quality of Life → Crosspoint Sync**.
Only the secret's reference is saved in plugin settings. **Test connection**
validates the credentials without changing notes.

| Setting | Default |
| --- | --- |
| Sync URL | `https://sync.crosspointreader.com` |
| Books folder | `Books` |
| Book template | `templates/Crosspoint-Book.md` |
| Series template | `templates/Crosspoint-Series.md` |

Reference templates live in `tests/fixtures/crosspoint/`. Copy them into your
vault's `templates/` folder, or select your own templates. Existing templates are never overwritten.
Placeholders in frontmatter must be unquoted: values are JSON-encoded, which is
valid YAML and preserves lists, numbers and strings. Body placeholders render as
plain text. Unknown placeholders stop that book's sync before writing it.

Template values: `date`, `created`, `updated`, `title`, `authors`, `genres`,
`state`, `sticker`, `isbn`, `publishDate` (empty), `cover`, `totalPage`,
`aliases`, `series`, `seriesIndex`, `totalMinutes`, `readDate`,
`personalRating`, `crosspointId`, `crosspointCursor`, `description`,
`authorLinks`, and `seriesLink`. The latter includes the series link, optional
index, and trailing separator, or is empty for books without a series.

- **Crosspoint: Sync library** reads `crosspoint-sync-cursor` from the folder note
  (`Books/Books.md` by default). It refreshes metadata and imports new clippings
  for books returned by the progress feed. Metadata-only and clipping-only changes
  without a progress update are intentionally not discovered.
- **Crosspoint: Sync current book** uses the active book's `crosspoint-sync-id`,
  refreshes metadata, and rescans clippings from zero. It does not change the global
  cursor or add a daily-note summary.

Before the first library sync, add `crosspoint-sync-id` manually to existing book
notes. There is no title/author matching. A book without a matching ID creates a
new note. Notes and series live directly in the configured folder. Duplicate IDs
are errors. New filenames omit subtitles and use only ASCII letters, digits,
spaces, hyphens, parentheses and underscores. If the filename already exists, a
dialog compares the two books' covers, authors and titles. **Merge** links an
existing book note without a Crosspoint ID, refreshes its metadata and imports
clippings from zero while preserving local text and highlights. **Create new**
keeps the existing note and adds an ID suffix to the new filename. Merge is
disabled for notes that already have an ID or are not book notes. Closing the
dialog skips that book, continues with the others and retains the global cursor
so the book is offered again next sync.
The full title and title without subtitle are added to aliases; existing aliases
are preserved. Existing filenames stay unchanged.

Authors must use semicolons between names. Commas, newlines and empty names cause
that book to fail with a corrective notice. Other books still sync, but the global
cursor remains unchanged until all affected books succeed.

Each book stores its own clipping cursor in `crosspoint-sync-cursor`. New clippings
are inserted before `%% highlight_insert_point %%` in nested note/quote callouts,
with their ID in `%% highlight_id: ... %%`. Existing IDs, remote edits and deletion
tombstones are skipped; local annotations are preserved. Cursors are saved with
the book after processing all clipping pages. Retrying a partial sync is safe.

Sync refreshes authors, genres, cover, page count, series/index, state and sticker
when supplied; missing metadata preserves local values. Existing descriptions,
publication dates and note content are retained. `readDate`, `totalMinutes` and
`personalRating` update on first sync of a finished book, a transition back to
finished, or a newly reported finish date. Dates are appended without duplicates.
Later refreshes preserve manual corrections. First sync is identified by a missing
book cursor, so a saved cursor of zero still counts as initialized.

Missing series notes are created from their template. Existing series gain new
authors and corresponding links while retaining their description, state and
other edits. Note creation sets `date`, `created` and `updated`; updates preserve
creation fields and stamp `updated` using the existing timestamp setting.

Progress appears in the desktop status bar, or one updating notice on mobile.
Only one sync runs at a time. A global sync with content changes appends a concise
linked summary to today's daily note in the configured Notes section. Updates use
tab-indented info items under one Crosspoint Sync entry, even for a single book.
Later syncs append items to that day's entry, retaining separate updates for the
same book. Cursor-only changes add no journal entry. Missing daily notes use the
core Daily Notes folder/template.

All features are configured from a single settings pane (Settings → Quality of Life),
with a section per feature.

### One Line

| Setting | Default | Description |
| --- | --- | --- |
| Show title | on | Show the block title bar by default |
| Default title (day) | `On this day` | Title for `period: day` |
| Default title (week) | `This week` | Title for `period: week` |
| Default section | `One Line` | Heading to extract from daily, weekly, and monthly notes |
| Default limit | `5` | Max entries in day mode |
| Daily notes folder | `Journal/Daily` | Folder containing `YYYY-MM-DD.md` notes |
| Weekly notes folder | `Journal/Weekly` | Folder containing `YYYY-Www.md` notes |
| Monthly notes folder | `Journal/Monthly` | Folder containing `YYYY-MM.md` notes |

### Birthdays

| Setting | Default | Description |
| --- | --- | --- |
| Show title | on | Show the block title bar by default |
| Default title | `Birthdays` | Block title |
| Show living only | off | Hide deceased people by default |
| People folder | `People` | Folder to scan for person notes |

### Modified

| Setting | Default | Description |
| --- | --- | --- |
| Show title | on | Show the heading above callouts by default |
| Default title (day) | `Today's notes` | Heading for `period: day` |
| Default title (week) | `This week's notes` | Heading for `period: week` |
| Default title (month) | `This month's notes` | Heading for `period: month` |
| Default limit | *(all)* | Max entries per callout |

### Links

| Setting | Default | Description |
| --- | --- | --- |
| Enable | on | Append links section to every note |
| Section title | `Links` | Heading above the callouts |
| Limit | *(all)* | Max entries per callout |
| Refresh interval | `500` | Debounce delay in ms while editing |

### Stickers

| Setting | Default | Description |
| --- | --- | --- |
| Enable stickers | on | Enable note decorations and file-menu sticker actions |
| Links in the editor | on | Decorate internal links in Live Preview and Source mode |
| Links in Reading view | on | Decorate rendered internal links, including QOL blocks |
| Note titles | on | Clickable sticker/add-sticker button beside the inline title |
| Note tabs | on | Show stickers instead of the default note tab icon |

### Navigator

| Setting | Default | Description |
| --- | --- | --- |
| Enable Navigator | on | Show the folder/note sidebar |
| Hidden paths | `Spaces` | Vault-relative files/folders to hide, one per line |

## Deploy

Node typings track Obsidian's Node 24 runtime. CodeMirror state/view dependencies
are pinned to the Obsidian API package's peer versions and remain external to the bundle.

```sh
ln -s ~/obsidian/.obsidian/plugins/obsidian-qol dist
npm run build
```
