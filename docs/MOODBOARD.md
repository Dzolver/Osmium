# Moodboard

A moodboard is a `.canvas` file in your vault. Create one with **New moodboard** in the file list or the command palette.

## Add things

| | |
| --- | --- |
| Right-click empty space | Searchable list of elements and templates |
| Hold right-click and press a key | Adds that element at the pointer |
| Press the key alone | The same, for trackpads |
| Double-click empty space | Text |
| Click a dot on a card | The next card in that direction, connected |
| Drag a dot to another card | An arrow |
| Drag a dot to empty space | The list; what you choose is connected |
| Drop or paste | Notes and sheets from the file list, images, text |

Keys: **C** card, **R** step, **D** decision, **E** start or end, **O** ellipse, **S** sticky note, **T** text, **F** frame, **N** note, **P** person, **H** sheet, **M** note map, **I** image, **L** [cards from a list](#cards-from-a-list). **Q** draws with the [quill](#paper-and-quill).

## Cards from a list

Press **L**, or choose the list button next to **Add**, and type or paste a list. Each line becomes a card. Bullets and numbers are left out when every line has one. All cards get the same look and size, with room for the longest line. If a card was selected, they look like it; otherwise choose a shape and a color. They are placed as a grid, a row or a column where nothing else is, and undone in one step. Up to 500 at a time.

A card that has several lines can be split: choose **A card for each line** in its ⋯ menu.

## Move around

Drag with the right or middle mouse button, or hold Space and drag. The mouse wheel zooms; two fingers on a trackpad move the board and pinching zooms. **Ctrl+0** goes back to 100%.

## Select and change

- Drag over empty space to select everything the box touches. Shift adds to the selection.
- **Delete** removes, **Ctrl+D** duplicates, Alt+drag drags a copy, the arrow keys move (Shift: further, Alt: 1 px).
- **Ctrl+Z** / **Ctrl+Shift+Z** undo and redo your own changes; other people's changes stay.
- **Enter** or a double-click writes in a card. Escape finishes.
- Cards snap to the grid and to each other. Hold Ctrl while dragging to place them freely.
- With several cards selected, **Arrange** lines them up, spaces them evenly or tidies them along their arrows.

On a Mac, use ⌘ for Ctrl.

## Paper and quill

*Paper* at the top of a board opens its paper, ink and quill, the same ones as for [notes](NOTES.md#paper-and-quill). They are only for this board, and everyone in a live session sees them. With a quill, outlines and arrows are drawn by hand and cards are written in a book hand or a letter hand. A font you chose for a card is kept. Pictures and PDFs of the board look the same.

Press `Q`, or the feather next to *Add*, to draw. Choose a fine, medium or broad nib and a color; `Esc` stops. Strokes drawn soon after each other become one drawing. Click a line of a drawing to select it: move, resize, color, copy or delete it like a card. Arrows go straight past drawings, and *Tidy* leaves them where they are. Drawing works on any board, also without old paper.

## Family trees

Press **P** (or right-click and choose **Person**), write a name, and on the next line the years, for example `1152 – 1190`. Escape finishes. Or start from the template **Family tree**.

- **Add relatives** with the dots: above a parent, below a child, at the sides a partner. The toolbar has the same, and **Sibling**.
- A new child belongs to both partners. A second parent becomes the partner of the first, and the parent of the brothers and sisters too.
- **Connect two people** who are on the board by dragging from a dot of one to the other.
- **The tree arranges itself** when you add someone: a row for each generation, partners side by side, children below their parents. To change the order of brothers and sisters, drag them, then choose **Arrange the family** under **⋯**. To place people yourself, turn off **Families arrange themselves** there.
- **Lines:** click one to dash it (adoption, a marriage that ended), color it or label it. The line of a child stands for both parents.
- **Pictures:** choose one in the toolbar.

**People and notes.** Under **⋯**, **Choose their note** or **Turn into a note**. The card then shows the name, the dates (`start`, `end`) and the first picture of the note; double-click opens it.

**Family tree from notes** (under Templates) builds a tree from the details of notes. It reads `parents`, `father`, `mother`, `partner`, `spouse`, `husband`, `wife`, `children`, `son`, `daughter`, `siblings`, `brother` and `sister`, with links or names:

```yaml
parents: ["[[Teodor Vance]]", "[[Hale Ashdown]]"]
partner: "[[Rook]]"
```

One side is enough: a child that names its mother appears below her. **Add relatives from their note** adds those who came later. The board never changes your notes.

**Year** at the top opens the time scale: people who aren't alive in that year fade. Maps, Chronology and Strata show the same year.

## Sheets

Press **H** and choose a sheet, or drag an `.xlsx` or `.csv` file from the file list onto the board. Click the card once to select it; then the mouse works inside the sheet: the wheel scrolls, a click selects a cell, **Ctrl+C** copies, **Ctrl+F** searches, and the names below change the sheet. Drag the card by its title. The pin makes what you see the view it starts with, for everyone; otherwise your place in it is kept on your computer. A double-click opens the sheet to edit it. When the file changes, the card shows it. Exports include the cells.

## Note maps

A note map shows the notes linked with the ones you choose. Point at a note to see its links. Click the graph to open it; click the title to select the card.

## Present and export

**Present** steps through the frames from top left to bottom right with the arrow keys; Escape ends it. Without frames it shows the whole board. **Export** saves a PNG of the board or the selection, or a PDF with a page for each frame.

## Working together

In a live session you see where others point and what they selected. Every item carries the time of its last change (`mod`), and deleted items are remembered for a while (`gone`), so boards changed by several people at once are combined item by item. If two people change the same item, the later change wins. The part of the board you are looking at is kept on your computer, not in the file.

## File format

[JSON Canvas](https://jsoncanvas.org) with additions: text items can have a `shape` and a `style`; `type: "map"` with `files` is a note map and `type: "image"` an image; arrows can have `path`, `dash` and `thick`. A person is a text or file item with `person: true` and maybe a `portrait`; the lines of a family are arrows with `kin`: `partner`, or `child` from a parent to a child. Versions before 0.35 show them as cards and arrows and keep these fields. A drawing is a text item with `ink` (the size it was drawn at and its strokes); versions before 0.37 keep it and show an empty card. A sheet is a file item, with the cells it starts with in `target`. The paper, ink and quill of the board are in `look`. Fields that Nebulore doesn't know are kept. Other apps show the shapes as plain cards.
