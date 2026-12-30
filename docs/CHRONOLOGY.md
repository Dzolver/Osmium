# Chronology (0.12)

Nebulore can keep time inside your notes: when a subject exists (its lifespan) and what happened to it
when (milestones). Everything is plain Markdown, so it survives export, Git and other editors. The
**Chronology** view (ribbon calendar icon, or Ctrl+Shift+Y) shows every dated note against your eras
and highlights the gaps. Switch it to **Strata** for the same data as a 3D city: see [STRATA.md](STRATA.md).

## 1. Set up the timeline

Open **Chronology** (or **Settings → Chronology**):

1. **Calendar:** months per year and days per month (default 12 × 30). Years start at 0; there are no
   negative years and no BC/AD-style suffixes.
2. **Eras:** each era is a note tagged `era` with a start and end year. Eras at the same level can't
   overlap; an era can sit inside another with `parent:`.

```markdown
---
tags: [era]
start: 1000
end: 1999
---
# Second Age
```

```markdown
---
tags: [era]
start: 1000
end: 1199
parent: Second Age
---
# Dawn
```

Changing the calendar later lists every date that would no longer fit (for example day 30 in a new
28-day month). Nothing is rewritten for you.

## 2. Give notes a lifespan

```markdown
---
start: First Age     # a date (1200, 1200-03, 1200-03-14) or an era name
end: 1402            # leave it out if the subject still exists
location: Ashen Coast
---
```

Or use tags anywhere in the text: `#start/1200`, `#start/1200-03-14`, `#end/Third-Age`. Tags can't hold
spaces, so in an era name a dash or underscore stands for a space (`#end/Third-Age` is the era
**Third Age**); dates keep their dashes. Lifespan tags show as amber chips.

`@@ start 1200` and `@@ end Third Age` lines in the text mean the same too. If more than one form is
present, the property wins, then the `@@` line, then the tag; when the property and the `@@` line
disagree you'll see a warning. Notes with no dates are simply not shown.

`@@` is for milestones and lifespans only; everything else is a `#tag` (groups, places, people…).

## 3. Write milestones

A milestone is a line starting with `@@`, then a date or era, then an optional title. The text below
it, up to the next milestone or heading, belongs to it.

```markdown
@@ 1200 | Founded
Fishers settle the bay. Allied with [[Iron Pact]].
population:: 800
allied:: [[Iron Pact]]

@@ 1350-03 | The Blight
Half the harbour empties.
population:: 4000
```

- Type `@@` at the start of an empty line, or press the flag (**Milestone**) in the note toolbar, to pick a date
  (checked against your calendar) or an era. The toolbar button places the milestone in date order.
- In live view each milestone is a **card** with its date, title and era. Drag the ⋮⋮ handle to
  reorder cards. Dates never change when you reorder: a card that ends up out of date order shows a
  warning with a suggested date, and **Use …** applies it.
- **As of** (calendar icon in the toolbar) folds every milestone after a year, so you can read the note
  as it stood then.
- Links inside a milestone count only for that period (until the next milestone or the note's end).

### Metrics

A metric is declared by a note tagged `metric` (for example `Population.md`, with an optional `unit:`).
Inside a milestone, `population:: 4000` records it at that date. A metric value is a **number or a
link to a note** (`ruler:: [[Queen Asha]]`), never free text, so Nebulore tracks exactly the variables
you declared. Values are never interpolated: at any date you see the latest recorded value.

Other `name:: [[Note]]` lines are typed relationships (`allied:: [[Iron Pact]]`).

### Events

Notes tagged `event` with `start:` and `end:` (they may cross eras). Click an event in the Chronology
view to see every note with something written during it.

## 4. Find gaps

In the Chronology view each era column shows ■ when the note has a milestone in that era, □ when it
existed then but nothing is written (a gap), and blank when it didn't exist. **Gaps only** keeps the
notes with at least one gap. With nested eras, pick the level to compare.

The filter box takes the timeline query language:

| Query | Finds |
| --- | --- |
| `Valmora` | Notes whose name contains the words |
| `tag:settlement hollow era:"Second Age"` | Settlements alive in the Second Age with nothing written there |
| `event:"The Blight"` | Notes alive during the event |
| `population:>3000 @ 1300..1400` | Latest population in that range above 3000 |
| `allied:[[Iron Pact]] @ 1200..1300` | Allied with the Iron Pact during those years |
| `@ Second Age` / `@ 1350` | Anything alive at that time |

### Show one year

**Year** opens the time scale below the table. The column of that era is marked, and notes that don't exist
in that year are dimmed. Maps and Strata show the same year. See [MAPS.md](MAPS.md#maps-over-time).

## 5. With Claude

Claude reads the timeline compactly (`osmium_chronology_summary`), finds gaps (`osmium_find_gaps`),
answers timeline queries, sets up calendars and eras, adds milestones in date order and sets
lifespans. It's asked to bring you short, specific questions about gaps rather than inventing your
world's history, unless you ask it to. Its writes follow your MCP approval setting.

## 6. In a live session (SSS)

Milestones, lifespans and metrics are note text, so they sync live like any typing. Creating, renaming
or deleting era and event notes follows the session rules for files (held for the Vault Master's
approval). The calendar is a vault setting: collaborators receive it when they join, and a
collaborator's calendar change is sent to the Master as a request under **Changes to review**.
