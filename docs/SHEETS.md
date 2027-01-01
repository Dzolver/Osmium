# Sheets

Nebulore opens, shows and edits spreadsheets that are files in your vault: `.xlsx`, `.xlsm`, `.csv` and `.tsv`.

## Show a sheet in a note

Put a link to the file alone on its line:

```
[[Verbs.xlsx]]
[[Verbs.xlsx#Budget]]
[[Verbs.xlsx#Budget!A1:F20]]
```

The first shows the first sheet, the second a sheet by name, the third a range (the panel takes its height). `![[Verbs.xlsx]]` does the same. Inside a sentence the link stays a link.

| In the panel | How |
| --- | --- |
| Move | Drag. Click it once and the mouse wheel moves it too; until then the wheel scrolls the note. Arrow keys, Page Up and Down, Home |
| Zoom | Ctrl (⌘) + mouse wheel |
| Search | Point at the panel and use the bar at the top, or press Ctrl+F. It searches all sheets; Enter and Shift+Enter go through the results |
| Read a cell | Click it: its text or formula is at the bottom. Shift+click for a range, Ctrl+C to copy |
| Height | Drag the bottom edge |
| Edit | Double-click, or press Enter |
| Set as default view | The pin writes what you see now into the link, for everyone who opens the note |
| Go back to the default view | The round arrow |

Where you leave a panel is remembered on this computer. When the file changes, its panels show the change.

## Edit a sheet

Open the file from the file list, a link or a panel. There is a formula bar with suggestions, more than 500 functions with the names Google Sheets and Excel use, cell formats, merged cells, sorting, filters, frozen rows, drop-down lists, checkboxes, conditional formats and several sheets. **New sheet** is in the + menu of the file list and in the command palette.

- Changes are saved as you go. Only what you changed is written; everything else in the file stays as it was, also things Nebulore doesn't show.
- The first time you change a file after starting Nebulore, the version before is kept in `.osmium/backups/sheets` (the last five of each file).
- If the file was changed elsewhere meanwhile, Nebulore doesn't overwrite it: load the new version, or save yours as a copy.
- While Excel has the file open on Windows, it can't be written. Nebulore says so and tries again.
- The link button copies a link to the selected cells for a note.

A `.csv` or `.tsv` file only holds values. For colors, merged cells and formulas Nebulore offers to save it as `.xlsx`.

## Search in a sheet

Press **Ctrl+F** or click **Search** at the top. All sheets of the file are searched, by what the cells show and by their values. The cells found are marked. **Enter** goes to the next one, **Shift+Enter** to the previous one, and **Escape** ends the search.

## On a moodboard

A sheet can also be [a card on a moodboard](MOODBOARD.md#sheets).

## Paste from Google Sheets or Excel

Copy cells and paste them into a note. Choose **Sheet** (a new `.xlsx` file next to the note, with colors, merged cells and formulas that stay inside the copied cells), **Markdown table** or **Plain text**. You can also drop a sheet file onto a note.

A `.gsheet` file is only a link to Google. In Google Sheets choose File > Download > Microsoft Excel (.xlsx) and put that file in the vault.

## Live sessions

One person edits a sheet at a time. The others see who it is, follow the changes as they are saved, and can edit about 15 seconds after the last change. Before a collaborator's first change the Vault Master's version is backed up. New files, and changes to `.xlsm` files, wait for the Vault Master's approval as other files do.

## Limits

- Files up to 60 MB and 2 million cells.
- Charts, pivot tables, images, comments and links in cells aren’t shown. They stay in the file.
- Macros never run, and links to other files are never followed.
- `IMPORTRANGE`, `GOOGLEFINANCE`, `QUERY` and `SPARKLINE` aren't worked out; their last result stays.
- Conditional formats made with a formula, and icon sets, are drawn in the editor but not in the panel.
- `.xls`, `.xlsb`, `.ods` and `.numbers` files have to be saved as `.xlsx` first.

## Credits

The editor is [Univer](https://github.com/dream-num/univer) by DreamNum, Apache License 2.0. Reading and writing files uses [fflate](https://github.com/101arrowz/fflate) and [numfmt](https://github.com/borgar/numfmt), MIT License. License text: https://www.apache.org/licenses/LICENSE-2.0
