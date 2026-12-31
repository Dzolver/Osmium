# Exporting notes

Export makes one file of a note, a folder or the whole vault: a **PDF**, a **Word** document (.docx), an **EPUB** or a **web page** (.html).

## Start an export

- A note: **⋯ → Export…** in its toolbar.
- A note or folder: right-click it in the file list. Right-click the empty space below for the whole vault.
- Command palette (Ctrl+P): **Export this note…** or **Export the whole vault…**.
- A book: **Export the book** while writing, or the export button of the book on the shelf (see [BOOKS.md](BOOKS.md)). Its chapters, title and author are filled in, and an EPUB gets its cover.

**What to export** switches between the note, the folders around it and the whole vault. During a live session only the host can export.

## Preview

The pages stand beside the settings and follow every change. In a narrow window, press **Preview**.

- The arrows go one page back or forth. Or type a page number and press Enter.
- On the keyboard, once the preview is clicked: Left and Right, Page Up and Page Down, Home and End.
- The button at the bottom right makes the preview larger. Esc leads back.

| Format | What the preview shows |
| --- | --- |
| PDF | The file itself, page for page |
| Word | Nearly the same. Word may break lines and pages a little differently |
| EPUB | The pages of a small e-reader. Each reader makes its own, in the size and font chosen there |
| Web page | One screen of a browser for each step |

With more than 150 notes the preview waits until you ask for it.

## Order

Notes are listed as in the file list, so "Chapter 2" comes before "Chapter 10". Untick what you don't want; a folder takes its notes along. Drag a row, or use its arrows, to move it. The order is only for this export; files aren't renamed or moved.

**Folders as parts** gives each folder a page with its name, and its notes the level below it.

A note that begins with a level-1 heading uses that heading as its title. Otherwise its file name is the title.

## Looks

| Look | For |
| --- | --- |
| **Document** | World guides, design documents. Headings on the left, space between paragraphs, links in blue |
| **Novel** | Reading copies. Chapter titles centered and lower on the page, indented and justified paragraphs, `---` as `* * *` |
| **Manuscript** | Agents and publishers. Times New Roman, double spacing, 1-inch margins, `---` as `#` |

Page size (A4, US Letter, A5 or a 6 × 9 inch book), font and text size can be chosen for each. A book has one more: **The book's own**, with the paper, margins, text size and line spacing set in [the book](BOOKS.md#the-page). PDF and web pages contain the fonts they use. Word documents name a font that Word has: Georgia, Calibri or Consolas, whichever is closest. E-readers use the font their reader has chosen.

## What is in the file

- Text with its formatting, lists, checkboxes, tables, quotes, code, columns, page breaks and milestones.
- Pictures from the vault. WebP and SVG pictures become JPEG or PNG, because Word and most e-readers can't show them. Pictures linked from the web are left out.
- Maps, as a picture of the whole map.
- Sheets, as tables: the part the note shows, up to 400 rows and 26 columns.
- Tables, always inside the margins. Text wraps in the columns; if that isn't enough, it gets smaller, down to about 6 points. Tables that are still too wide get a landscape page in PDF and Word, together with their heading, and can be scrolled sideways in a web page.
- Links between exported notes, which lead to the right chapter or heading. Links to notes that aren't in the export become plain text.
- Colors chosen for a dark screen are darkened so they can be read on paper.

Not included: the Details form, sound, and moodboards (a link to one stays as its name). **Leave out #tags** removes tags at the start and end of paragraphs; a tag inside a sentence becomes a word ("sailed to #location/old-harbor" → "sailed to old harbor").

## Word: page numbers in the contents

The contents page has working links right away. To add page numbers in Word, right-click it and choose **Update Field**. In PDFs the numbers are already there.

## Credits

The preview is drawn with [PDF.js](https://mozilla.github.io/pdf.js/) by Mozilla and contributors, Apache License 2.0.

## Size

2,000 notes (2,059 pages) took under 10 seconds as Word or EPUB and about 50 seconds as PDF or preview on a two-core computer. Once previewed, the PDF is saved in about 2 seconds.
