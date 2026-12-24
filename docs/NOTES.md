# Notes: details, templates and comfort

## The Details form

Every note has a **Details** form at the top (live preview). It replaces typing tags and dates as Markdown.

| Field | What to enter | How it is saved |
| --- | --- | --- |
| **Tags** | Any words. Enter or a comma adds one. | `tags: [people]` |
| **Location** | A place | `tags: [location/Old-Harbor]` |
| **Group** | A faction, family or team | `tags: [group/Tidewardens]` |
| **Starts**, **Ends** | A year, `1350-03`, `1350-03-12` or the name of an era | `start: 1350`, `end: Second Age` |
| **Add a field** | Anything else | A property with that name |

- Suggestions come from tags the vault already uses. Backspace in an empty box removes the last tag.
- Click a tag to list the notes that have it.
- A dashed tag is written in the note's text as `#tag`. **Move … tags from the text into the form** takes `#tags` that stand on lines of their own out of the text. Tags inside sentences stay, and so does a `#start/…` or `#end/…` that disagrees with the form.
- **Edit as text** opens source mode, where the properties are ordinary YAML at the top of the file. A property with several nested parts can only be edited there. If the YAML has a mistake, it stays visible so you can fix it.
- Ctrl+Z in the note undoes changes made in the form. In a live session, changes in the form reach everyone like any other edit.
- Milestones are still written in the text with `@@` (see [CHRONOLOGY.md](CHRONOLOGY.md)).

## Templates

**Ctrl+N**, the New Note buttons and the command palette offer: **Profile**, **Design Document**, **Literature Event**, **Coding Specification** and **Light Novel Chapter**, or a blank note. Each adds one tag (such as `profile`) and a set of headings with prompts to write over. Tick the box at the bottom of the dialog if the New Note buttons should always create a blank note; Ctrl+N still asks.

Templates are defined in `src/shared/noteTemplates.ts`.

## Size

- **Whole interface:** Ctrl + scroll over a sidebar, toolbar or menu, **Ctrl +** / **Ctrl −**, **Ctrl 0** to reset, or **Settings → Interface size**. 80% to 200%; the default is 115%.
- **Note text only:** Ctrl + scroll over the note, **Ctrl Alt +** / **Ctrl Alt −**, or the buttons in the note's toolbar.

## Color-blind friendly themes

**Settings → Color-blind friendly themes.** Red-Green Safe is for protanopia and deuteranopia, Blue-Yellow Safe for tritanopia. Graph groups that use Osmium's own colors are shown in safe colors while such a theme is on; the saved colors don't change, and colors you picked yourself stay as they are. `tests/colorVision.test.ts` checks that the colors stay apart and that text is readable.

## Terminal

**Ctrl+`** opens it on the right. Drag its top bar (or use its three position buttons) to put it on the right, on the left or below. Drag the divider to resize. The place and size are remembered on this computer.
