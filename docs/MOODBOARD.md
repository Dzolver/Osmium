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
| Drop or paste | Notes from the file list, images, text |

Keys: **C** card, **R** step, **D** decision, **E** start or end, **O** ellipse, **S** sticky note, **T** text, **F** frame, **N** note, **M** note map, **I** image.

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

## Note maps

A note map shows the notes linked with the ones you choose. Point at a note to see its links. Click the graph to open it; click the title to select the card.

## Present and export

**Present** steps through the frames from top left to bottom right with the arrow keys; Escape ends it. Without frames it shows the whole board. **Export** saves a PNG of the board or the selection, or a PDF with a page for each frame.

## Working together

In a live session you see where others point and what they selected. Every item carries the time of its last change (`mod`), and deleted items are remembered for a while (`gone`), so boards changed by several people at once are combined item by item. If two people change the same item, the later change wins. The part of the board you are looking at is kept on your computer, not in the file.

## File format

[JSON Canvas](https://jsoncanvas.org) with additions: text items can have a `shape` and a `style`; `type: "map"` with `files` is a note map and `type: "image"` an image; arrows can have `path`, `dash` and `thick`. Fields that Osmium doesn't know are kept. Other apps show the shapes as plain cards.
