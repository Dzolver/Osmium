<p align="center">
  <a href="https://soulrenderstudios.framer.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/soulrender-logo-light.svg">
      <img src="docs/assets/soulrender-logo-dark.svg" alt="Soul Render Studios" width="260">
    </picture>
  </a>
</p>

<p align="center">
  <img src="build/icon-512.png" alt="" width="104">
</p>

<h1 align="center">Nebulore</h1>

<p align="center">Called Osmium before version 0.38.0.</p>

<p align="center">
  <b>A local-first Markdown knowledge and world-building workspace</b><br>
  Notes, a living relationship graph, maps, moodboard canvases and kanban boards — all stored as plain files in a folder on your own disk.<br>
  Real-time collaboration and a built-in Claude plugin, with no cloud lock-in.
</p>

<p align="center">
  <a href="https://github.com/Dzolver/Osmium/releases/latest"><img src="https://img.shields.io/github/v/release/Dzolver/Osmium?label=download&color=2ea44f" alt="Latest release"></a>
  <a href="https://github.com/Dzolver/Osmium/actions/workflows/ci.yml"><img src="https://github.com/Dzolver/Osmium/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="License: AGPL-3.0"></a>
  <a href="https://www.paypal.com/ncp/payment/6Z4L72MDCME4U"><img src="https://img.shields.io/badge/donate-PayPal-0070ba?logo=paypal&logoColor=white" alt="Donate with PayPal"></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/ncp/payment/6Z4L72MDCME4U"><img src="docs/assets/donate-button.svg" alt="Support Nebulore — donate via PayPal" width="356"></a>
</p>

## Download

Get the latest version from **[Releases](https://github.com/Dzolver/Osmium/releases/latest)** — each release has a short guide to which file to pick:

| Your computer | Download |
| --- | --- |
| Windows 10 / 11 | `Nebulore-Setup-<version>.exe` |
| Mac with Apple chip (M1, M2…) | `Nebulore-<version>-mac-arm64.dmg` |
| Mac with Intel chip | `Nebulore-<version>-mac-x64.dmg` |
| Ubuntu / Debian | `Nebulore-<version>-linux-amd64.deb` |
| Other Linux | `Nebulore-<version>-linux-x86_64.AppImage` |

Once installed, Nebulore checks GitHub for new versions and updates inside the app (**Settings → Updates**). Every update is verified before it runs.

## What's new in 0.41.0

- **Fixed: black window:** The whole window could turn black when you emptied a card on a moodboard and then switched to another app. An error in one view now stays in that view, and if the window itself stops, it starts again by itself.
- **New: split view:** View up to six tabs at the same time, beside or below each other. Drag a tab to the edge of a view, or right-click it. Ctrl+\ puts the open tab on the right, Ctrl+Shift+\ below. Drag the line between two views to resize them.
- **New: search in sheets:** Press Ctrl+F in a sheet. It searches all sheets of the file and marks what it finds. Enter goes to the next result, Shift+Enter to the previous one.
- **New: cards from a list:** On a moodboard, press L or the list button, and paste a list. Each line becomes a card, all with the same format: that of the selected card, or a shape and color you choose. A card with several lines can be split the same way.
- **New: sheets on a moodboard:** Press H, or drag an .xlsx or .csv file onto the board. Click the card to scroll, search and switch sheets in it. Double-click opens the sheet. Changes to the file show on the board.
- **Changed: empty views close:** In a split view, a view closes when you close its last tab.

![A moodboard, a sheet and a note at the same time](src/renderer/whatsnew/shots/0.41.0-split-3.webp)

Guides: [docs/MOODBOARD.md](docs/MOODBOARD.md#cards-from-a-list), [docs/SHEETS.md](docs/SHEETS.md#search-in-a-sheet), [docs/NOTES.md](docs/NOTES.md#split-view).

## What's new in 0.40.0

- **New: pages go on by themselves:** When a page of a chapter is full, the text continues on a new page below it, while you type. Every page has its margins and a number. The number of pages is next to the word count.
- **New: paper size for each book:** Choose A6, A5, A4, A3, Letter, Trade and others, or type your own width and height. A drawing shows the size next to A4. You find it in New book, and under Page above a chapter.
- **Changed: two-page book view:** The view shows two pages of the book’s real paper size, with the same page breaks as while writing. Turn pages with the arrow keys, the mouse wheel or the buttons.
- **Changed: margins belong to a book:** Margins (in mm), text size (in pt) and line spacing are now set for each book, not for all books together. Books start on A5; margins you set in 0.39 need to be set again. Exports use the book’s own page.
- **New: change a border:** In the Borders tool, hold Alt over a border. Drag with the left button to add land, and with the right button to take it away. Land you add is taken from other borders. Taking away changes only that border.
- **New: more border colors:** There are 18 colors, and a color picker for any other.
- **New: borders without shading:** Turn off “Shade the inside” to show only the line of a border. “Remove the shading from all borders” does it for the whole map.
- **New: move the name of a border:** In the Borders tool, drag the name to another spot inside its border.

![The paper of a book beside A4](src/renderer/whatsnew/shots/0.40.0-paper-1.webp)

Guides: [docs/BOOKS.md](docs/BOOKS.md#the-page), [docs/MAPS.md](docs/MAPS.md#change-a-border).

## What's new in 0.39.0

- **New: a real page for books:** Chapters are written on a page with visible edges, and thin lines show where the margins end. Turn the lines off under “Show the margins”.
- **New: margins and spacing for books:** The new Page button above a chapter sets text size, line spacing, page width and the side, top and bottom margins. They count for all books. Notes keep their own margins.
- **Changed: books keep their size:** Making the interface larger or smaller no longer changes the text, margins or line breaks of a book. In a narrow window the side margins shrink first. Ctrl + mouse wheel over the page zooms the whole page.
- **Changed: borders follow the coast:** Draw roughly around an area, and its border reaches to the coast and runs along it. Turn “Follow the coast” off to keep the line as you drew it. Older borders: press “Fit all borders to the coast”.
- **Changed: borders stop at borders:** A new border ends at the ones that are there and closes small gaps, so neighbors share one line. A border inside a larger one stays inside it. “Stop at other borders” turns this off.
- **Fixed: maps in pictures and exports:** Saved pictures, PDF, Word, EPUB and web page exports now show every stamp at its own size, as when you zoom in, instead of fewer large ones. Saved pictures also have more detail.
- **Changed: no note tags on exported maps:** The paper tags of notes are left out of saved pictures and exported maps. Names of places and borders stay.

## What's new in 0.38.0

- **Changed: Osmium is now Nebulore:** The app has a new name. Vaults, settings, share links, the Claude plugin and updates keep working, and you don’t need to change anything. On a Mac, delete the old Osmium app after installing Nebulore.
- **New: logo and icon:** A book with a star, in black and white. It is in the title bar, in the About menu, on the loading screen and on the app’s icon. For the blue version, turn on “Logo in color” in Settings, under Appearance.
- **Changed: loading screen:** While a vault opens, you see the logo and the name. The city of your vault is still on the start screen.
- **Fixed: right-click on a tab:** On Windows, right-clicking a tab could freeze the whole app. Close, Close other tabs, Close tabs on the left or right, and Close all tabs work again.

## What's new in 0.37.1

- **New: licenses.** About, Licenses lists all the open-source software Nebulore is made of, with its license texts. Type a name to find it. The file THIRD-PARTY-NOTICES.txt is installed next to the app too.
- **Changed: a theme has a new name.** The theme Obsidian Midnight is now called Midnight. If you use it, it stays chosen and looks the same.

## What's new in 0.37.0

- **New: old paper for notes.** Press the feather above a note and choose a paper: old, parchment, linen, laid, kraft, white or dark. Pick one of five inks. Only that note changes. You see it while writing, reading and in the book view.
- **New: write with a quill.** In the same menu, choose Book hand or Letter hand. The text of that note looks written by hand, and its title is underlined with the pen.
- **New: paper and quill for moodboards.** Press Paper at the top of a board. With a quill, outlines and arrows are drawn by hand and cards are written by hand. Pictures and PDFs of the board look the same.
- **New: draw on moodboards.** Press Q, or the feather next to Add, and draw. There are three nibs and seven colors. Click a line to move, resize, color or delete the drawing.
- **Changed: moodboards move faster.** Moving around a moodboard takes much less work, most of all on large boards. The look is the same.
- **New: Claude and paper.** osmium_set_properties can set the paper, ink and quill of a note. osmium_canvas can set them for a board and add drawings.

![A letter on old paper, written with a quill](src/renderer/tour/shots/paper.webp)

Guides: [docs/NOTES.md](docs/NOTES.md#paper-and-quill), [docs/MOODBOARD.md](docs/MOODBOARD.md#paper-and-quill).

## What's new in 0.36.0

- **New: lists that build themselves.** For example “every living member of this guild”. A note joins the list when its details fit, and leaves when they don’t. Press the List button above a note, or Ctrl+P and type “list”.
- **New: lists follow the year.** Choose a year on the time scale of a map, and lists of who is alive show that year. They can also be tables, cards or a number, and they are filled in when you export.
- **New: eight map styles.** Ink and wash, Painted world, Storybook, Dark realm, Arcane, Ancient, Engraving and Atlas. Choose one under Map settings or when you make a map. Only the look changes, and you can always go back.
- **New: 194 more stamps.** Ten free packs: dark lands, high magic, war, steam, modern age, ancient wonders, southern lands, high seas, farms, and signs. Get them under Stamps, Get more stamps.
- **New: change stamps.** Stamps can be dyed in nine colors, turned and mirrored. The new Change button lets you click a stamp on the map to move, resize, color, copy or remove it.
- **New: your own stamps.** Under Stamps, press Add pictures to use your own PNG, WebP or SVG files. They are kept in the folder Stamps of your vault.
- **New: Claude makes lists and styles.** The new tool osmium_list tries out lists. osmium_map can set the style of a map, and dye, turn and mirror stamps.

![A map in the style Painted world, with new stamps](src/renderer/whatsnew/shots/0.36.0-stamps.webp)

Guides: [docs/LISTS.md](docs/LISTS.md), [docs/MAPS.md](docs/MAPS.md#styles).

## What's new in 0.35.0

- **New: family trees.** On a moodboard, press P to add a person. Click the dots around them to add a parent, a partner or a child. The tree arranges itself by generation. The example world has one: House Vance.
- **New: people from your notes.** A person can be a note: the card shows its name, dates and first picture. “Family tree from notes” builds a tree from parents, partner and children in the details of notes.
- **New: who is alive.** On a board with people, the Year button fades everyone who isn’t alive in that year. It is the same year as on maps, in Chronology and in Strata.
- **New: lines between people.** Click a line to dash it, color it or label it. Drag from a dot to someone else to connect them. Drag brothers and sisters into another order, then choose Arrange the family.
- **Changed: newer engine.** Nebulore now runs on Electron 45 instead of 34, with the security updates since then. On a Mac it needs macOS 13 or newer. This update is a full installer.
- **Fixed: Claude and maps.** Some apps could not load Claude’s map tool (osmium_map). It works now. osmium_canvas can also make family trees.

![The family tree of House Vance on a moodboard](src/renderer/tour/shots/family.webp)

Guide: [docs/MOODBOARD.md](docs/MOODBOARD.md#family-trees).

## What's new in 0.34.0

- **New: a time scale on maps.** The clock at the top of a map opens it. Pick a year and change the map: places, roads, borders, stamps, text and land count from that year on. Press Always to change it for all years.
- **New: play the years.** Press play on the time scale to watch the map change. Borders move, names slide and land fades from one year to the next. The arrows jump to the next change.
- **New: from year, until year.** Every place, border, text and note on a map has these two fields. Set them to choose when it appears and when it is gone.
- **New: notes follow their dates.** A note shows on the map only between its start and end. Take a note off its last map in a chosen year and it gets that year as its end. Undo removes it again.
- **New: one year everywhere.** The Year button in Chronology and Strata opens the same time scale. Maps, Chronology and Strata always show the same year. In Strata, right-click a building to show the world in that year.
- **New: two kinds of vault.** New vault now asks: World building or Classic. World building starts with a tour of maps, stamps, the timeline and Strata. Both kinds have every feature. The tour is also in the command palette.
- **New: updates in pictures.** This window now shows each change with a picture. Move with the arrow keys or the dots.
- **Fixed: maps and Strata.** Map drawings no longer stay behind where land was removed. “Show the whole city” in Strata now fits small, tall cities.
- **New: Claude (MCP).** osmium_map can read, show and change a map in a year, and set from which year until which year something is there.

![A map in the year 700, with the time scale](src/renderer/tour/shots/map-time-2.webp)

Guide: [docs/MAPS.md](docs/MAPS.md#maps-over-time). In a shared vault, everyone should update first: Nebulore 0.33 and older drop the years when they save a map.

## What's new in 0.33.1

- **Export preview.** New: see the pages before you save. Go back and forth one page at a time, or type a page number. The preview follows every setting, and one button makes it larger.
- **Fixed: wide tables.** Tables no longer run past the margins. Columns share the width of the page and text wraps inside them; if that is not enough, the text gets smaller.
- **Very wide tables.** New: in PDF and Word, a table too wide for an upright page gets a landscape page, together with its heading. In a web page it can be scrolled sideways.
- **Export speed.** A PDF you have previewed is saved right away. Changing a setting no longer reads all notes again.

Guide: [docs/EXPORT.md](docs/EXPORT.md).

## What's new in 0.33.0

- **Books.** New: a bookshelf for your novels, in the bar on the left. Give a book a cover, a shelf and a goal in words. Each chapter is a note with the tag chapter.
- **Writing.** New in chapters: Enter for a paragraph, twice for a new scene, three times for a new chapter. Chapters are numbered for you. Drag to reorder them, join them, or hide everything but the page.
- **Reference.** New tab on the right: shows the note whose name the cursor is on, and what it is connected to. Works in every note, without typing `[[ ]]`. Hide it with the button at the top right.
- **Text on maps.** New: write on maps with the Text tool. Move, scale, turn and arch the text; choose font, color, outline and opacity. Styles for kingdoms, seas, regions, mountains and landmarks.
- **Export.** New: export a book with its chapters in order. EPUB files now have a cover.
- **Fixed.** Letters typed while a note was being saved could disappear.
- **Tour.** New steps for books and for text on maps.
- **Claude (MCP).** New tool osmium_book: create books, add chapters and change their order. osmium_map can write text on maps.

Guides: [docs/BOOKS.md](docs/BOOKS.md), [text on maps](docs/MAPS.md#text-on-the-map).

## What's new in 0.32.0

- **Export.** New: save notes as PDF, Word, EPUB or a web page. Choose one note, a folder or the whole vault, from the ⋯ menu of a note, a right-click in the file list or the command palette.
- **Looks and pages.** New: three looks: document, novel and manuscript. Choose the page size (A4, Letter, A5, 6 × 9), font and text size, a title page and contents with page numbers. Drag notes into the order you want.
- **What comes along.** Pictures, maps, sheets, tables, code and columns are in the export. Links between exported notes work in it. Tags are left out unless you want them.
- **Dictation: numbers.** New: numbers are written as digits: 2016, 1.5 million, 25%, 5:30, March 3. Counts below ten stay words. English only; switch it off in Settings, under Notes.
- **Dictation: clean text.** New: “uh”, “um”, “oh” and words said twice are left out. English only; switch it off in Settings, under Notes.
- **Dictation: sentences.** Fixed: long speech is no longer cut in the middle of a sentence, a short pause no longer ends one that goes on with “and” or “because”, and spoken questions get a question mark.
- **Claude (MCP).** New tool osmium_export: opens the export window with your notes, format and look filled in. You press Export and choose where to save.

Guide: [docs/EXPORT.md](docs/EXPORT.md).

## What's new in 0.31.0

- **Find on the map.** New: search notes, places and borders in the map and go straight to them, also on other maps. Ctrl+F opens it. A button shows or hides the borders.
- **Compass and scales.** New under Stamps: compass rose, wind rose, north arrow and scales across and down. The kilometres always fit the map.
- **Paper and coast.** New: eight kinds of paper, such as parchment, linen, sea chart and graph paper. Coastline shadow makes the coasts stand out more. Both are under Map settings, at the top right of a map.
- **New map window.** Larger and clearer, with a picture of the map you will get. Try another until you like the land, and set the paper and the width in km before you start.
- **Maps in notes.** New: put `[[World.osmap]]` alone on a line to show the map in the note. Drag, zoom, search and travel in it. The pin sets where it starts.
- **Notes about maps, gallery.** New: every map has its own note for general information. Add maps to the gallery with the Maps button: click a map to read its note, double-click to open it.
- **Tour.** The tour now covers sheets and maps, fills most of the window at any size, and lets you jump to a part. Nebulore opens in a window that fits your screen.
- **Claude (MCP).** osmium_map can now list and find maps, see them as pictures, measure routes, open a place for you, change paper, borders and stamps, and write the note about a new map.

Guide: [docs/MAPS.md](docs/MAPS.md).

## What's new in 0.30.0

- **Maps.** New: draw maps of your world with ink and watercolor on old paper, up to 8K. Choose New map in the file list or the command palette.
- **Land and paint.** New: throw marbles to raise land, or raise and sink it with a brush: smooth, rough, jagged or islands. Paint 15 kinds of land, such as forest, desert, jungle, farmland, swamp and tundra; trees and peaks grow in the paint.
- **Terrain and rivers.** New: shape hills, mountains, plateaus and valleys. Rivers start on high ground and run down to a lake, another river or the sea. Add lakes, swamps and springs. When you change the ground, only the rivers there change.
- **Roads and stamps.** New: click two points and a road finds its way, with distance and days on foot. Draw walls, and place stamps, villages, towns or cities. 43 stamps are built in; 11 more packs are free downloads.
- **Notes and borders.** New: search your notes and put them on the map. Each note gets a location tag, such as location/World/Kingdom/Town. On open land, it takes the name of the border you drew around it. Tags you wrote yourself stay.
- **Maps inside maps.** New: link a map to a place. Click the place to zoom in, and the next map fades in. The names at the top left lead back.
- **Live sessions.** New: several people can draw on one map at the same time and see each other’s pointers. Undo takes back only your own changes.
- **Claude (MCP).** New tool osmium_map: read, create and change maps, with land, terrain, water, places, borders, roads, stamps and notes.

## What's new in 0.21.0

- **Code blocks like in a code editor:** colors and line numbers for C++, Unreal C++, C#, Python, HLSL and more than 100 other languages, in the editor, reading view and book view.
- **Made for Unreal:** `UCLASS`, `UPROPERTY`, their settings and engine types have their own colors, also in single functions. `BUG:` and `TODO:` stand out.
- **Language menu, copy button** and automatic indentation. Guide: [docs/NOTES.md](docs/NOTES.md#code-blocks).

## What's new in 0.20.1

- **Fixed.** The speech to text model Highest accuracy can be downloaded again. Its download was repacked by its makers, and Nebulore refused the new files. The model itself is the same; copies you already have keep working.
- **Speech to text.** The message for a download that has changed now says what to do: check for a Nebulore update, then try again.

## What's new in 0.20.0

- **Sheets in notes.** New: put [[File.xlsx]] alone on a line to show the sheet in the note. Drag to move, point at it to search, click a cell to read it. Works with .xlsx, .xlsm, .csv and .tsv files. The view is kept when you close the note.
- **Default view.** New: the pin on a sheet writes the part you see into the link, such as [[File.xlsx#Sheet1!A1:F20]], so that everyone who opens the note starts there.
- **Sheet editor.** New: open a sheet to edit it, with a formula bar, function suggestions, cell formats, merging, sorting, filters, drop-down lists, conditional formats and several sheets. Create one with New sheet in the file list.
- **Paste cells.** New: paste from Google Sheets or Excel into a note as a sheet (keeps colors, merged cells and formulas), a Markdown table or plain text. You can also drop a sheet file onto a note.
- **Saving sheets.** Changes save on their own, and notes that show the sheet update. The previous version is kept in .osmium/backups. A file changed by another app is not overwritten.
- **Live sessions.** New: one person edits a sheet at a time; the others see who, and follow the changes. People with view access can look but not edit.
- **Claude (MCP).** New tool osmium_sheet: read, create and change sheets with formulas, formats and merged cells.
- **Not included.** Charts, pivot tables, images and comments in a sheet are not shown but stay in the file. Google files (.gsheet) must be downloaded as .xlsx first.

## What's new in 0.19.0

- **Moodboard: adding.** Right-click for a searchable list, hold right-click and press a key, or press the key alone. New: flowchart shapes, sticky notes, text, frames and 5 templates. Click a dot on a card to add the next one, already connected.
- **Moodboard: arrows.** Arrows now use right angles, go around cards and have larger heads. You can color, label, dash, thicken, curve or straighten them. Press Delete to remove one. Arrows on existing boards change too.
- **Moodboard: editing.** New: drag a box to select several items, align, space or tidy them, undo and redo, copy and paste, and set font, size, style and alignment. Dragging empty space now selects; drag with the right button to move the board.
- **Moodboard: notes.** New: note map cards show the notes linked with one or more notes; click the graph to open it. A text card can be turned into a note.
- **Moodboard: sharing.** New: present frames one by one, and save the board as a PNG or PDF. In a live session you see other people's pointers and selections.
- **Fixed.** A board that was open ignored changes made by other people or by Claude, and could overwrite them. Changes are now combined.
- **Update message.** New: a message at the bottom right when an update is available, with Update now and Later. Later hides it for a day.
- **Mac and Claude (MCP).** Mac builds are back for Apple and Intel chips; Mac updates open the download page. Claude's tools now cover the new moodboard, kanban columns and archive, note templates, themes, text styles and opening views.

## What's new in 0.18.0

- **A Lighter Kanban Board.** Columns and cards are redrawn without the boxes and rows of buttons. A card shows its color, summary, linked notes and comments, and lifts when you point at it. Drag one and a gap opens where it will land. Column colors, moving, archiving and deleting are under ••• at the top of each column.
- **Faster to Write.** Add a card, type and press Enter; the field stays for the next one. Cards open with Enter and move with Alt and the arrow keys. In an open card you can now pick another column, and everything about the card sits side by side.
- **Undo on the Board.** Deleting or archiving a card, or a whole column, now offers Undo for a few seconds. It puts back only what was taken away, so other changes made in the meantime stay.
- **A Gallery That Is About the Pictures.** Images fill the page with softer corners and small captions, and the tools fit in one row. Sorting, resizing and scrolling sideways work as before, and you can now open images from the keyboard.
- **A Better View of One Image.** Opening an image shows it on black with a strip of its neighbors, its size, and the note it belongs to beside it. Press I to hide the note and give the picture all the room.

## What's new in 0.17.0

- **Your Vault as a City of Points.** Nebulore opens with your vault drawn as a small city of points that settle into place: a tower for each note, folders together, dated notes at their time. Then it goes straight to your notes, as before. Click the vault's name at the top left for the start screen, with your recently changed notes and other vaults. Pick a note or a tower to open it, or tick "Show this when Nebulore opens" to begin there every time.
- **A Clearer Live Session Window.** The window behind Share live is rebuilt with plain words: start a session, copy an invite link, see who is here, and review changes, each in its own place. Messages and the join window use the same words. How sessions work and how they are protected hasn't changed.
- **Floating Tools in the Graph and Strata.** Tools float over the picture, so there is more room for it. A node lights up softly under the pointer. In Strata, note names keep clear of the era labels and move aside instead of disappearing.
- **Emptier Panes Look Better.** A pane without a tab shows your city too: pick a tower to open its note.
- **Still Quiet.** The points only move while they settle or while you move the pointer, and nothing is drawn after that. They hold still with Interface motion off, in E-ink, and with your system's reduced motion setting.

## What's new in 0.16.0

- **Black, White and Your Notes.** A new look, dark or light: true black or soft grey around the page, solid black or white buttons, and color kept for links and kinds of notes. It replaces the old default theme for anyone using it; the old one is still in Settings as Slate. All other themes, Frosted Glass, E-ink and the color-blind friendly themes keep working and use the new controls.
- **A Toolbar in One Row.** The note toolbar never wraps now. Styles, lists, links, images, milestones and tables are in the row; the rest is under the ••• button, which also takes what no longer fits in a narrow window. A new button links to another note. The note's name is at the bottom left, where you can click it to rename the note.
- **A Shorter Details Form.** The same fields take less than half the height: tags sit beside the heading, and location, group and dates share a line.
- **A Calmer Frame.** The icon bar has only the views, voice notes, the terminal, your profile and settings. Search is at the top and opens the command palette. New notes, folders, canvases and boards are under + above the files, live sessions start with Share live, and everything else is in the command palette (Ctrl+P).
- **See Where a Link Goes.** Rest the pointer on a link to read the start of the note it leads to, in the editor, in reading view and in the links panel. Dots in the file list show each note's color in the graph.
- **Dictation Floats Over the Note.** The recorder is now a small bar at the bottom of the note, with a cloud of points that moves with your voice.
- **Motion You Can Turn Off.** Menus, cards and buttons respond with short, quiet movement. Settings → Interface motion turns it off, and Nebulore follows your system's reduced motion setting. E-ink never moves.

## What's new in 0.15.0

- **New dictation:** a faster and more accurate engine that runs on your computer, with words appearing as you speak. English is built in; Korean, Japanese, Chinese and 25 European languages can be downloaded. Voice notes wait for you to press **Record**.
- **Lists like in a word processor:** Enter continues, Tab nests (1. → a. → i.), and numbers fix themselves.
- **Checkboxes you can click,** made by typing `[]` and a space.
- **Text styles:** font, size, weight and slant for normal text, each heading level, quotes and code.
- **Adjustable margins and line width,** with comfortable defaults. Guide: [docs/NOTES.md](docs/NOTES.md).

### 0.14.0

- **Bigger, resizable interface:** a larger default size, and **Ctrl + scroll** over the interface (or **Ctrl +** / **Ctrl −**) from 80% to 200%.
- **Color-blind friendly themes** in Settings, for red-green and blue-yellow color blindness, in dark and light. They cover the graph, Strata and the terminal too.
- **Terminal beside your notes:** opens as a split on the right; drag its top bar to move it below or to the left.
- **Details form:** fill in a note's tags, location, group, dates and other fields instead of typing them as Markdown. Guide: [docs/NOTES.md](docs/NOTES.md).
- **Note templates:** Profile, Design Document, Literature Event, Coding Specification and Light Novel Chapter (**Ctrl+N**).

### 0.13.2

- **Welcome tour** for first-time users, with screenshots of each step: notes and links, tags, the command palette, setting up a timeline, lifespans, `@@` milestones, gaps, Strata and live sessions. Replay it any time from **About ▸ Take the tour**.
- **Command palette (Ctrl+P, ⌘P on a Mac):** search every command, with its shortcut on the right. The quick switcher stays on **Ctrl+O**.
- **Tag suggestions:** typing `#` lists the tags you already use, most used first, and `#start/` or `#end/` lists your eras. They work in the `tags:` property too.
- **Strata:** controls moved to a side panel like the graph's, and note names are bigger, with a **Name size** setting.
- **Faster saves in very large vaults:** after each edit Nebulore sends only what changed to the window instead of the whole vault (at 100,000 notes, about 2 KB instead of about 180 MB).

### 0.13.1

- **Strata is easier to read:** names on every building, era labels, graph-style fading on hover, wider buildings for busier notes, a multi-era filter, and precise milestone dates (and edits) straight from the city.
- **Clickable `#tags`** list every note that shares them; `#start/1350` and `#end/Second-Age` set a note's lifespan.
- **Tabs:** right-click to close others, left, right or all; drag to reorder.

### 0.13.0

- **Strata, your vault as a city.** In **Chronology**, switch to **Strata**: every dated note is a building where the graph puts it, height is time, eras are floors (filled where something is written, see-through where it's a gap), coloured and shaped by graph group. Search, hover, double-click to open at a milestone, and right-click to add milestones, end dates or new notes. Guide: [docs/STRATA.md](docs/STRATA.md).
- **Built for huge vaults.** Near buildings are drawn in full, far ones become fading point clouds; the city is built in the background and its layout is saved. Tested with 100,000 notes and 1.5 million floors.
- **Sync sessions** show everyone the host's city.
- **Faster big vaults:** quicker opening, paged file list and Chronology list, and a clear notice when there are too many files to watch.

### 0.12.0

- **Chronology.** Give notes a lifespan (`start:` / `end:`) and dated milestones (`@@ 1350-03 | The Blight`), set your world's calendar and (nestable) eras, and see every note against the eras in the **Chronology** view (**Ctrl+Shift+Y**), with gaps highlighted. Milestones show as reorderable cards with a date picker, out-of-order warnings and an **As of** view. Guide: [docs/CHRONOLOGY.md](docs/CHRONOLOGY.md).
- **Metrics & relationships over time.** `population:: 4000` (declared by a note tagged `metric`) and `allied:: [[Iron Pact]]`, with queries like `population:>3000 @ 1300..1400`.
- **Claude builds timelines** with new tools: chronology summary, gap finding, timeline queries, calendar/era setup, milestones, lifespans and events.
- **Safer Sync Sessions.** Approve who joins (with a key fingerprint), edit or view-only access, remove/block, expiring or replaceable invite links, and a new handshake where the invite key never crosses the network. Collaborators need 0.12.0+.

## What's new in 0.11.0

- **Gallery grid.** Images snap together in a tidy grid: drag to reshuffle, drag a corner to resize (the rest reflows), scroll down or sideways. **Ctrl+Shift+G**.
- **Image layouts in notes.** Right-click an image: own line, full width, centred, inline, or left/right with text flowing beside it, plus sizes. New **Image** button in the note toolbar.
- **Fonts for any text.** Select text → right-click → **Font**.
- **Clean up empty notes** from the command palette (Ctrl+P).

### 0.10.0

- **Images in notes.** Paste or drop images into a note; they're compressed automatically (WebP, up to 2560 px) and kept in `Attachments/`. Remove one and Nebulore asks whether to move it to another note or delete it.
- **Gallery.** Every image in the vault as a collage you can rearrange. Click to focus: arrow keys, wheel zoom, magnifier, and the image's note and local graph beside it.
- **Graph controls.** Node shapes and outline style, node/link opacity, labels, curved links, link pulses, glow, hover focus, physics presets, group clustering, pinning/freezing, minimap and saved views.
- **Canvas.** No more stacked cards, drag cards from anywhere, and drag a connector into empty space to create a connected card.
- **E-ink** with one readable font and a dimmable paper (brightness slider).
- **Updates inside Nebulore**, straight from GitHub releases with progress.
- **More Claude tools**: images, Gallery, graph groups/looks/views, appearance, auto-placed canvas cards.

### 0.9.0

- Smoother graph dragging, 22 note fonts, Frosted Glass and E-ink appearances, a built-in terminal and an About menu.

### Since 0.8.0

- **Claude plugin (MCP).** Connect Claude Desktop or Claude Code from **Settings → Plugins**. Claude can search and read your vault, follow links and the graph, create and edit notes, properties, tables, canvases and kanban boards, and open things in the Nebulore window. You choose what it may do, and can preview and approve every change. → [docs/MCP.md](docs/MCP.md)
- **Security hardening.** Sanitised rendering, sandboxed window with a strict content policy, signed updates, and OS-keychain storage for your identity key. → [docs/SECURITY-MODEL.md](docs/SECURITY-MODEL.md)

Full history: [CHANGELOG.md](CHANGELOG.md)

## Features

- **Local-first vaults** — a vault is just a folder. File tree with drag-and-drop, rename with automatic `[[wikilink]]` / canvas / kanban link rewriting, safe trash deletion, live filesystem watching.
- **CodeMirror 6 editor** — Live Preview, Source, Reading and two-page Book modes; tables with drag-to-reorder rows/columns; page breaks (`---pagebreak---`); columns (`:::columns 2`); colored text; Fix Grammar / Summarize context actions.
- **Relationship graph** — fluid force-directed graph with global and local views, hover previews, `folder:` / `path:` / `tag:` / `prop:` filters, colour groups (or colour by folder), node shapes and styles, opacity, curved links, link pulses, physics presets, pinning, minimap and saved views.
- **Books** — a bookshelf, chapters as notes, writing with only the page, and the notes you mention beside it. See [docs/BOOKS.md](docs/BOOKS.md).
- **Export** — a note, a folder or the whole vault as PDF, Word, EPUB or a web page, as a document, a novel or a manuscript, with a preview of the pages. See [docs/EXPORT.md](docs/EXPORT.md).
- **Lists that build themselves** — every living member of a guild, everyone in a town, all children of a queen; as bullets, table or cards. See [docs/LISTS.md](docs/LISTS.md).
- **Maps** (`.osmap`) — draw your world in one of eight styles with 351 stamps or your own, put notes on it, write names on it, get location tags by themselves and travel from a world into its towns. See [docs/MAPS.md](docs/MAPS.md).
- **Sheets** (`.xlsx`, `.csv`) — show a spreadsheet inside a note, search it and edit it with formulas. See [docs/SHEETS.md](docs/SHEETS.md).
- **Moodboard** (`.canvas`) — cards, flowchart shapes, sticky notes, frames, images, notes and note maps, joined by arrows, and freehand drawings. Right-click to add; templates to start from; old paper and hand-drawn lines for each board; present the frames or save a PNG or PDF. See [docs/MOODBOARD.md](docs/MOODBOARD.md).
- **Images & Gallery** — paste, drop or pick images for notes (compressed automatically); lay them out full width, centred, inline or floated with text beside them; browse them all in a snapped, resizable, reorderable grid with a focus view, magnifier and the note beside each image.
- **Typography** — 24 bundled fonts per note, old paper, colored ink and a quill for each note, and any selected text can have its own font.
- **Vault cleanup** — find and trash accidental empty notes.
- **Kanban boards** (`.kanban`) — multiple boards, custom columns, simple/detailed cards, comments, linked notes and an archive.
- **Command palette** (**Ctrl+P**) — every command, searchable, with its shortcut; a welcome tour you can replay from **About**.
- **Chronology** — lifespans, nestable eras, events, dated milestone cards, metrics and relationships over time, gap finding and a timeline query language.
- **Real-time collaboration (SSS)** — host an end-to-end encrypted (AES-256-GCM) Yjs session over LAN/VPN or a Cloudflare tunnel; join approval, view-only access and removal; collaborator file changes held for your approval; selection locking, per-note version history with diff & restore, divergence handling.
- **Offline voice dictation** — powered by [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), runs entirely on your computer. English is built in; more languages can be downloaded. [Credits and licenses](docs/SPEECH-NOTICES.md).
- **Appearance** — Flat, Frosted Glass (configurable gradient, blur and opacity) or E-ink; colour presets plus custom colours; 22 bundled open-source fonts with per-note choice → [docs/FONTS.md](docs/FONTS.md).
- **Built-in terminal** — multiple tabs, opens in the vault folder, follows the theme.
- **Claude plugin** — see above.

## Development

Requires Node.js 22+.

```bash
npm install              # dependencies
npm run dev              # Vite + Electron with hot reload
npm run typecheck        # TypeScript
npm test                 # Vitest (sync protocol, CRDT, indexer, MCP end-to-end, security)
npm start                # production build + launch
npm run secrets:scan     # check the working tree for accidentally committed secrets
```

Packaging: `npm run package:win`, `package:linux`, `package:mac` (each also builds the signed live patch and the Claude Desktop `.mcpb`). Releases are normally produced by CI — see [docs/RELEASING.md](docs/RELEASING.md).

Platform notes: [Windows](docs/SETUP-WINDOWS.md) · [Linux](docs/SETUP-LINUX.md) · [macOS](docs/SETUP-MACOS.md) · [Cross-platform sync](docs/CROSS-PLATFORM-SYNC.md)

### Project layout

```
src/main/            Electron main process (vault, sync, updater, security, MCP)
  mcp/               Claude plugin: tools, policy runtime, local transport, .mcpb builder
src/mcp-shim/        Dependency-free stdio bridge launched by MCP clients
src/renderer/        React UI (editor, graph, canvas, kanban, settings/plugins)
src/shared/          Types and pure logic shared by both sides (parser, indexer, sync protocol)
tests/               Vitest suites
scripts/             Build, live-patch signing, .mcpb and secret-scan scripts
```

## Support Nebulore

Nebulore is free and open source, built and maintained by **[Soul Render Studios](https://soulrenderstudios.framer.ai)**. If it helps your writing or world-building, a donation keeps Nebulore maintained and funds our future projects:

<a href="https://www.paypal.com/ncp/payment/6Z4L72MDCME4U"><img src="docs/assets/donate-button.svg" alt="Support Nebulore — donate via PayPal" width="356"></a>

Other ways to help: ⭐ star the repository, [report bugs](https://github.com/Dzolver/Osmium/issues), or share Nebulore with a fellow world-builder.

## Contributing & security

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

Nebulore is © Soul Render Studios and free software under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)). If you distribute a modified version — or let people use one over a network — you must make your source code available under the same license.

The open-source software Nebulore is made of is listed in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt). How AI was used: [docs/AI-DISCLOSURE.md](docs/AI-DISCLOSURE.md). Terms for contributions: [CONTRIBUTING.md](CONTRIBUTING.md).

---

<p align="center">
  <a href="https://soulrenderstudios.framer.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/soulrender-mark-light.svg">
      <img src="docs/assets/soulrender-mark-dark.svg" alt="Soul Render Studios" width="44">
    </picture>
  </a><br>
  <sub>Made by <a href="https://soulrenderstudios.framer.ai">Soul Render Studios</a></sub>
</p>
