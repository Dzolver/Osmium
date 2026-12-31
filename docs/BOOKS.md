# Books

Write a novel in the vault that holds its world. **Books** in the bar on the left opens the bookshelf.

## Start a book

**New book** asks for a title. Author, shelf, goal in words and a cover are optional. The cover can be a picture; without one, Nebulore draws one from the title.

Books with the same **Shelf** stand together, for example the volumes of a series.

## Chapters

Each chapter is a note of its own with the tag `chapter`. Nebulore numbers them. A chapter without a title is shown as "Chapter 4".

| Do this | To get |
| --- | --- |
| Enter | A new paragraph |
| Enter twice | A new scene, shown as `* * *` |
| Enter three times | A new chapter. Text after the cursor moves into it |
| Shift+Enter | A new line in the same paragraph |
| Backspace after a scene break | The break goes away |
| Alt+Up, Alt+Down | The chapter before or after |

Drag chapters in the list to change their order. Right-click one to move it, join it with the one before or move it to the trash. The list also shows the words of each chapter, and of the whole book against its goal.

## The page

Chapters are written on a page with visible edges. Thin lines mark where the margins end. The **Page** button above the chapter sets, for all books:

- text size and line spacing
- the width of the page, and the side, top and bottom margins
- the zoom of the whole page (also Ctrl + mouse wheel over it); line breaks stay the same
- whether the lines of the margins are shown

Notes keep their own margins, in Settings, Notes. The size of the interface doesn't change the page. In a narrow window the side margins shrink first, then the page a little; only after that lines break earlier.

## While you write

- **Only the page** hides everything but the text.
- **Cut out the selected passage** moves it to a note named "Cut passages" in the book's folder, so nothing is lost.
- **Curly quotes and long dashes** turns `"` into “ ” and `--` into — while you type.
- **Details** shows the note's tags, dates and fields.

## Reference

The **Reference** tab on the right shows the note whose name the cursor is on: its text, and the notes it is connected to. It lists every note named in the chapter. Names are found without `[[ ]]`, also by a note's aliases.

The pin keeps one note there while you write on. **Underline names in chapters** can be switched off, and the button at the top right hides the whole panel.

## With others

In a live session several people can write in the same chapter. A chapter that a guest adds waits for the host's approval, like every new note.

## Export

**Export the book** opens the export window with the chapters in order, the novel look, a title page and the author filled in. EPUB files get the cover. See [EXPORT.md](EXPORT.md).

## How a book is saved

A book is a folder in `Books` with a note of the same name:

```markdown
---
tags: [book]
book: true
author: "Mara Quill"
shelf: "Lantern Coast"
goal: 60000
---
# The Twentieth Lamp

## Chapters

1. [[Books/The Twentieth Lamp/The Quay|The Quay]]
2. [[Books/The Twentieth Lamp/Untitled chapter|Untitled chapter]]
```

The numbered list is the order of the chapters. Everything is plain Markdown, so a book can be read and changed without Nebulore.
