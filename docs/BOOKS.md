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

Chapters are written on pages of the book's paper. When a page is full, the text goes on with a new page below it. The note itself has no breaks in it: the pages are worked out again whenever the text, the paper or the font changes. A paragraph never leaves a single line alone on a page, and a heading stays with the text after it. The number of pages is next to the word count.

You choose the paper in **New book**, or later with the **Page** button above a chapter. A drawing shows it beside A4, to the same scale.

| Paper | Size in mm | |
| --- | --- | --- |
| A6, Pocket, B6 | 105 × 148, 108 × 175, 125 × 176 | Pocket books |
| Digest, A5, Trade, Royal | 140 × 216, 148 × 210, 152 × 229, 156 × 234 | Novels |
| B5, Square | 176 × 250, 210 × 210 | Textbooks, picture books |
| A4, Letter, Legal, A3 | 210 × 297, 216 × 279, 216 × 356, 297 × 420 | Documents, rule books, large format |
| Own size | 60 to 600 each way | |

The **Page** button also sets the text size in points, the line spacing and the side, top and bottom margins in millimetres. All of this belongs to the book. Two more settings count for all books: the zoom of the page (also Ctrl + mouse wheel over it) and whether the lines of the margins are shown. Neither the zoom, the size of the interface nor a narrow window changes what is on a page.

Notes that aren't chapters have no pages and keep their own margins, in Settings, Notes. A chapter of more than 300,000 letters is shown as one long page.

**The book view** (the last button at the top right of a chapter) shows two pages side by side, in the proportions of the paper. Turn them with the arrow keys, Page Up and Page Down, the mouse wheel or the buttons.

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

**Export the book** opens the export window with the chapters in order, the novel look, a title page and the author filled in, on the book's own paper with its margins, text size and line spacing. EPUB files get the cover. See [EXPORT.md](EXPORT.md).

## How a book is saved

A book is a folder in `Books` with a note of the same name:

```markdown
---
tags: [book]
book: true
author: "Mara Quill"
shelf: "Lantern Coast"
goal: 60000
page: "A5; margins 18 16 21; text 10; spacing 1.6"
---
# The Twentieth Lamp

## Chapters

1. [[Books/The Twentieth Lamp/The Quay|The Quay]]
2. [[Books/The Twentieth Lamp/Untitled chapter|Untitled chapter]]
```

`page` is the paper, the top, side and bottom margins in mm, the text size in points and the line spacing. A size of your own looks like `160 x 240 mm`. Without it, a book has A5.

The numbered list is the order of the chapters. Everything is plain Markdown, so a book can be read and changed without Nebulore.
