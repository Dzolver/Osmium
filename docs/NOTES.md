# Notes: details, writing, dictation and comfort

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

## Reference

The **Reference** tab on the right shows the note whose name the cursor is on, with the notes it is connected to. It works in every note; see [BOOKS.md](BOOKS.md#reference).

## Lists and checkboxes

| Do this | To get |
| --- | --- |
| `1. ` or `- ` at the start of a line | A numbered or bulleted list |
| Enter | The next item. On an empty item: one level out, then out of the list |
| Tab / Shift+Tab | Nest the item (and everything in it) under the one above / move it back |
| Shift+Enter | A new line inside the same item |
| `[] ` | A checkbox. Click it, or press Ctrl+Enter, to check it |
| Backspace at the start of an item | Removes the checkbox, then one level, then the marker |
| Ctrl+Shift+7 / 8 / 9 | Numbered list / bullets / checkboxes for the selected lines |

Nested numbers are shown as 1. → a. → i. In the file they are ordinary Markdown numbers (`1.`, `2.`), so other apps can read them. Nebulore keeps them in order when you add, delete, move or paste items; a list that starts at another number keeps its start.

Lists can also fill themselves in from your notes: see [LISTS.md](LISTS.md).

## Text styles and margins

Chapters of books have a page of their own, see [BOOKS.md](BOOKS.md).

**Settings → Notes** sets, for every note:

- **Space around the text:** left, right, top and bottom, and the longest line. The defaults are 32 px around and lines of up to 700 px, with extra space at the bottom so you can scroll past the end.
- **Text styles:** font, size, weight and slant for normal text, headings 1–6, quotes and code. Pick a bundled font or type the name of one installed on your computer. **Style** in a note's toolbar turns the current line into a heading or back.

A note can still have its own font for normal text (the font's name in its toolbar), and selected words can have their own (right-click). E-ink uses one font for everything.

## Paper and quill

The feather above a note opens its paper, ink and quill. They are only for this note.

- **Paper:** old paper, parchment, linen, laid, kraft, white or dark. *Theme* goes back to the colors of the app.
- **Ink:** black, brown, blue, red or green. On dark paper the inks are light.
- **Quill:** *Book hand* writes in the even letters of a scribe, *Letter hand* in someone's handwriting. The title is underlined with the pen. A font you chose for the note is kept.

The choice shows while writing, in the reading view and in the book view. It is saved in the note's properties and leaves the Details form alone:

```yaml
paper: old
ink: brown
quill: letter
```

`paper` is one of `old`, `parchment`, `linen`, `laid`, `kraft`, `white`, `night`; `ink` one of `black`, `brown`, `blue`, `red`, `green`; `quill` one of `book`, `letter`. Anything else, such as `paper: A4`, is an ordinary detail. Every ink can be read on every paper (tested), and with a color-blind safe theme links and tags use its colors. E-ink keeps its plain page. Exported PDFs, documents and books keep white pages.

## Code blocks

Write three backticks and a language on a line of their own, then the code, then three backticks again. **Code block** in a note's toolbar does it for you, also around selected lines.

~~~markdown
```cpp
UPROPERTY(EditAnywhere, Category = "Light")
float Oil = 12.5f; // TODO: read from the save
```
~~~

- **Language:** names are suggested after the backticks. Click the name on a block to change it. Short forms such as `py`, `cs`, `ts` and `h` work.
- **C++ and Unreal C++:** both are written `cpp`. When a note has Unreal code in it, its C++ blocks are called Unreal C++; `cpp unreal` sets it by hand. Other apps still read this as C++. `usf` and `ush` are HLSL.
- **Line numbers** start at 1 in every block and are never copied. In the editor long lines wrap; in reading and book view you scroll sideways.
- **Typing:** Enter behind the opening line adds the closing backticks. Inside code, Enter keeps the indentation and goes one step in after an opening bracket, Tab adds a step, and a closing brace moves back out.
- **Inside code** nothing is a link, tag, milestone or table.
- **Source mode** shows the file as it is, with colors.
- Blocks of more than 300,000 characters are shown without colors in reading and book view.

Colors follow the theme. Font and size are under **Settings → Notes → Text styles → Code**.

## Dictation

Press **Dictate** (Ctrl+Shift+D), or make a **voice note** and press **Record**. Words appear greyed at the cursor while you speak and become text when you pause. Say "new line" or "new paragraph" to break the text.

**Settings → Notes → Dictation** chooses the speech model:

| Model | Languages | Download |
| --- | --- | --- |
| English | English | Built in |
| Highest accuracy | English and 24 other European languages | 488 MB |
| Korean | Korean | 330 MB |
| Japanese and Chinese | Japanese, Mandarin, Cantonese, some English | 163 MB |

Two switches below the models clean up what you say. They apply to English; other languages are written as the model hears them.

- **Write numbers as digits:** "two thousand and sixteen" → 2016, "nineteen eighty four" → 1984, "three point five million" → 3.5 million, "twenty five percent" → 25%, "at five thirty" → 5:30, "March third" → March 3, "the twenty first king" → the 21st king. Counts below ten stay words ("one man and two women"), except in front of units and after words like chapter or page.
- **Leave out "uh", "um" and repeated words:** also "oh" where it only fills a pause ("Oh no" stays), and words that break off and start again. Words that people do say twice ("very very", "had had") and names stay.

Whole sentences work best: Nebulore writes a sentence once it is complete, so keep speaking through short pauses.

Recognition runs in a separate process on your computer. Audio is never sent anywhere or saved. Models are downloaded only when you ask, from the sherpa-onnx project's GitHub releases, and each file is checked against a SHA-256 hash that ships with Nebulore. They are kept in Nebulore's data folder and can be removed in the same place. Credits and licenses: [SPEECH-NOTICES.md](SPEECH-NOTICES.md).

## Templates

**Ctrl+N**, the New Note buttons and the command palette offer: **Profile**, **Design Document**, **Literature Event**, **Coding Specification** and **Light Novel Chapter**, or a blank note. Each adds one tag (such as `profile`) and a set of headings with prompts to write over. Tick the box at the bottom of the dialog if the New Note buttons should always create a blank note; Ctrl+N still asks.

Templates are defined in `src/shared/noteTemplates.ts`.

## Size

- **Whole interface:** Ctrl + scroll over a sidebar, toolbar or menu, **Ctrl +** / **Ctrl −**, **Ctrl 0** to reset, or **Settings → Interface size**. 80% to 200%; the default is 115%.
- **Note text only:** Ctrl + scroll over the note, **Ctrl Alt +** / **Ctrl Alt −**, or **•••** in the note's toolbar.

## Color-blind friendly themes

**Settings → Color-blind friendly themes.** Red-Green Safe is for protanopia and deuteranopia, Blue-Yellow Safe for tritanopia. Graph groups that use Nebulore's own colors are shown in safe colors while such a theme is on; the saved colors don't change, and colors you picked yourself stay as they are. `tests/colorVision.test.ts` checks that the colors stay apart and that text is readable.

## Terminal

**Ctrl+`** opens it on the right. Drag its top bar (or use its three position buttons) to put it on the right, on the left or below. Drag the divider to resize. The place and size are remembered on this computer.

## Link previews and motion

Rest the pointer on a link to see the start of the note it leads to. **Settings → Interface motion** turns off hover effects, transitions and the moving point cloud in the dictation bar; Nebulore also follows the system's reduced motion setting.

## Start screen

Click the vault's name at the top left, or run **Start screen** from the command palette. Each tower is a note: folders stand together, a dated note rises from its start to its end, and others are taller the longer they are. Up to 160 notes are shown, the best linked first. **Show this when Nebulore opens** begins there instead of in your notes.

To draw the city while the vault is still opening, Nebulore keeps its shape and colors on this computer, without any names, paths or text.

## Split view

View two or more tabs at the same time, of any kind: notes, moodboards, sheets, maps, the graph.

- **Drag a tab** to the left, right, top or bottom edge of a view. In the middle, it moves to that view.
- Right-click a tab and choose **Show on the right** or **Show below**, or right-click a file and choose **Open on the Right**.
- **Ctrl+\** puts the open tab on the right, **Ctrl+Shift+\** below. The button at the end of the tabs does the same.

Up to three views fit beside each other and three below each other, six in all. Drag the line between two views to change their size; a double-click makes them equal. A view closes with its last tab, or with the × at the end of its tabs. The layout is kept when you close Nebulore.
