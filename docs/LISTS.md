# Lists that build themselves

A list like “every living member of this guild” that Nebulore fills in from your notes. New notes join by themselves, and notes that no longer fit leave.

## Make one

Press the **List** button above a note, or **Ctrl+P → Insert a list that builds itself**. The form shows the finished list beside it while you choose. **Start with** has four common ones to begin from.

To change a list, point at it and press the pencil. **Edit as text** shows the lines behind it. **Turn into text** replaces the list with ordinary Markdown, as it is at that moment.

Lists show in Live Preview, the reading views and columns. They are filled in when you [export](EXPORT.md). In other apps you see the lines below as a code block.

## The lines behind it

The form writes these for you. You can also type them:

````markdown
```list
title: Living members
from: #character
where: member of [[Iron Lantern Guild]]
where: alive
sort: start
show: role, age
as: table
```
````

| Line | What it does |
| --- | --- |
| `from:` | `#tag` or `folder Characters`, several with commas: notes in any of them. Without it, all notes |
| `where:` | A condition; one line for each. All have to fit, or any of them with `match: any` |
| `sort:` | `name`, `start`, `end`, `changed`, `created`, `words` or any detail; add `desc` to turn it around |
| `group by:` | Puts notes under headings, for example by `faction` |
| `show:` | What stands beside each name: any detail, `life`, `age`, `start`, `end`, `tags`, `group`, `location`, `folder`, `words`, `links`, `excerpt`, or a metric from [Chronology](CHRONOLOGY.md) |
| `as:` | `list`, `numbered`, `table`, `cards`, `names` or `count` |
| `limit:` | At most this many |
| `title:` | A title above the list |

Lines that start with `//` are comments. A line Nebulore can't read is named under the list, and the rest still works.

### Conditions

| Condition | Fits |
| --- | --- |
| `member of [[Guild]]` | Notes with a detail such as `faction`, `group`, `guild`, `order`, `house` or `crew` that names it, notes with its `#group/…` tag, and notes the guild lists under `members` |
| `alive` | Notes without an end date and without a status such as dead, destroyed or disbanded |
| `alive in 1150`, `alive in Second Age` | Notes that were there in that year or era |
| `in [[Place]]` | Notes with its `#location/…` tag or a detail such as `location`, `home`, `region` or `part of`. A house in a town in the kingdom is in the kingdom |
| `child of [[Person]]` | Also `parent`, `partner`, `sibling`, `descendant` and `ancestor`, from the details family trees use |
| `links to [[Note]]`, `linked from [[Note]]` | Notes that link to it, or that it links to |
| `tag #name`, `name contains word` | |
| `role is Captain, Smith` | A detail with one of these values. Also `is not`, `contains`, `does not contain`, `is set`, `is empty` |
| `rank > 3` | Numbers: `>`, `<`, `>=`, `<=` |
| `start before 1150`, `end after First Age` | Dates |

Put `not` in front to turn a condition around: `not alive`, `not in [[Harbor]]`. `[[this]]` is the note the list stands in, so the same list works in the note of every guild.

## The year

With a year chosen on the [time scale](CHRONOLOGY.md#show-one-year), `alive` and `age` mean that year. The list says which year it shows. Close the time scale to see the present. In an export, lists show the year you are looking at.

Notes without dates count as always there, unless their status says they are gone.

## Good to know

- A note is never in its own list.
- Someone in two groups stands under both when a list is grouped.
- Lists only read. They never change your notes.
- They stay quick: in a vault of 20,000 notes a list takes a fraction of a second, and it is worked out after you stop typing.
- Claude can try lists with `osmium_list` and write them into notes.
