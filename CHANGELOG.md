# Changelog

All notable changes to Nebulore (called Osmium before 0.38.0). The in-app "What's New" dialog is generated from `src/shared/changelog.ts`.

## 0.41.0 — Split view, search in sheets and cards from a list (2027-01-01)

- **Fixed: black window:** The whole window could turn black when you emptied a card on a moodboard and then switched to another app. An error in one view now stays in that view, and if the window itself stops, it starts again by itself.
- **New: split view:** View up to six tabs at the same time, beside or below each other. Drag a tab to the edge of a view, or right-click it. Ctrl+\ puts the open tab on the right, Ctrl+Shift+\ below. Drag the line between two views to resize them.
- **New: search in sheets:** Press Ctrl+F in a sheet. It searches all sheets of the file and marks what it finds. Enter goes to the next result, Shift+Enter to the previous one.
- **New: cards from a list:** On a moodboard, press L or the list button, and paste a list. Each line becomes a card, all with the same format: that of the selected card, or a shape and color you choose. A card with several lines can be split the same way.
- **New: sheets on a moodboard:** Press H, or drag an .xlsx or .csv file onto the board. Click the card to scroll, search and switch sheets in it. Double-click opens the sheet. Changes to the file show on the board.
- **Changed: empty views close:** In a split view, a view closes when you close its last tab.

## 0.40.0 — Pages that go on, and borders you can change (2026-12-31)

- **New: pages go on by themselves:** When a page of a chapter is full, the text continues on a new page below it, while you type. Every page has its margins and a number. The number of pages is next to the word count.
- **New: paper size for each book:** Choose A6, A5, A4, A3, Letter, Trade and others, or type your own width and height. A drawing shows the size next to A4. You find it in New book, and under Page above a chapter.
- **Changed: two-page book view:** The view shows two pages of the book’s real paper size, with the same page breaks as while writing. Turn pages with the arrow keys, the mouse wheel or the buttons.
- **Changed: margins belong to a book:** Margins (in mm), text size (in pt) and line spacing are now set for each book, not for all books together. Books start on A5; margins you set in 0.39 need to be set again. Exports use the book’s own page.
- **New: change a border:** In the Borders tool, hold Alt over a border. Drag with the left button to add land, and with the right button to take it away. Land you add is taken from other borders. Taking away changes only that border.
- **New: more border colors:** There are 18 colors, and a color picker for any other.
- **New: borders without shading:** Turn off “Shade the inside” to show only the line of a border. “Remove the shading from all borders” does it for the whole map.
- **New: move the name of a border:** In the Borders tool, drag the name to another spot inside its border.

## 0.39.0 — Pages for books, better borders and map pictures (2026-12-31)

- **New: a real page for books:** Chapters are written on a page with visible edges, and thin lines show where the margins end. Turn the lines off under “Show the margins”.
- **New: margins and spacing for books:** The new Page button above a chapter sets text size, line spacing, page width and the side, top and bottom margins. They count for all books. Notes keep their own margins.
- **Changed: books keep their size:** Making the interface larger or smaller no longer changes the text, margins or line breaks of a book. In a narrow window the side margins shrink first. Ctrl + mouse wheel over the page zooms the whole page.
- **Changed: borders follow the coast:** Draw roughly around an area, and its border reaches to the coast and runs along it. Turn “Follow the coast” off to keep the line as you drew it. Older borders: press “Fit all borders to the coast”.
- **Changed: borders stop at borders:** A new border ends at the ones that are there and closes small gaps, so neighbors share one line. A border inside a larger one stays inside it. “Stop at other borders” turns this off.
- **Fixed: maps in pictures and exports:** Saved pictures, PDF, Word, EPUB and web page exports now show every stamp at its own size, as when you zoom in, instead of fewer large ones. Saved pictures also have more detail.
- **Changed: no note tags on exported maps:** The paper tags of notes are left out of saved pictures and exported maps. Names of places and borders stay.

## 0.38.0 — A new name: Nebulore (2026-12-30)

- **Changed: Osmium is now Nebulore:** The app has a new name. Vaults, settings, share links, the Claude plugin and updates keep working, and you don’t need to change anything. On a Mac, delete the old Osmium app after installing Nebulore.
- **New: logo and icon:** A book with a star, in black and white. It is in the title bar, in the About menu, on the loading screen and on the app’s icon. For the blue version, turn on “Logo in color” in Settings, under Appearance.
- **Changed: loading screen:** While a vault opens, you see the logo and the name. The city of your vault is still on the start screen.
- **Fixed: right-click on a tab:** On Windows, right-clicking a tab could freeze the whole app. Close, Close other tabs, Close tabs on the left or right, and Close all tabs work again.

## 0.37.1 — Licenses, and a new theme name (2026-12-30)

- **New: licenses:** About, Licenses lists all the open-source software Osmium is made of, with its license texts. Type a name to find it. The file THIRD-PARTY-NOTICES.txt is installed next to the app too.
- **Changed: a theme has a new name:** The theme Obsidian Midnight is now called Midnight. If you use it, it stays chosen and looks the same.

## 0.37.0 — Old paper and a quill (2026-12-30)

- **New: old paper for notes:** Press the feather above a note and choose a paper: old, parchment, linen, laid, kraft, white or dark. Pick one of five inks. Only that note changes. You see it while writing, reading and in the book view.
- **New: write with a quill:** In the same menu, choose Book hand or Letter hand. The text of that note looks written by hand, and its title is underlined with the pen.
- **New: paper and quill for moodboards:** Press Paper at the top of a board. With a quill, outlines and arrows are drawn by hand and cards are written by hand. Pictures and PDFs of the board look the same.
- **New: draw on moodboards:** Press Q, or the feather next to Add, and draw. There are three nibs and seven colors. Click a line to move, resize, color or delete the drawing.
- **Changed: moodboards move faster:** Moving around a moodboard takes much less work, most of all on large boards. The look is the same.
- **New: Claude and paper:** osmium_set_properties can set the paper, ink and quill of a note. osmium_canvas can set them for a board and add drawings.

## 0.36.0 — Lists that build themselves, and map styles (2026-12-30)

- **New: lists that build themselves:** For example “every living member of this guild”. A note joins the list when its details fit, and leaves when they don’t. Press the List button above a note, or Ctrl+P and type “list”.
- **New: lists follow the year:** Choose a year on the time scale of a map, and lists of who is alive show that year. They can also be tables, cards or a number, and they are filled in when you export.
- **New: eight map styles:** Ink and wash, Painted world, Storybook, Dark realm, Arcane, Ancient, Engraving and Atlas. Choose one under Map settings or when you make a map. Only the look changes, and you can always go back.
- **New: 194 more stamps:** Ten free packs: dark lands, high magic, war, steam, modern age, ancient wonders, southern lands, high seas, farms, and signs. Get them under Stamps, Get more stamps.
- **New: change stamps:** Stamps can be dyed in nine colors, turned and mirrored. The new Change button lets you click a stamp on the map to move, resize, color, copy or remove it.
- **New: your own stamps:** Under Stamps, press Add pictures to use your own PNG, WebP or SVG files. They are kept in the folder Stamps of your vault.
- **New: Claude makes lists and styles:** The new tool osmium_list tries out lists. osmium_map can set the style of a map, and dye, turn and mirror stamps.

## 0.35.0 — Family trees (2026-12-30)

- **New: family trees:** On a moodboard, press P to add a person. Click the dots around them to add a parent, a partner or a child. The tree arranges itself by generation. The example world has one: House Vance.
- **New: people from your notes:** A person can be a note: the card shows its name, dates and first picture. “Family tree from notes” builds a tree from parents, partner and children in the details of notes.
- **New: who is alive:** On a board with people, the Year button fades everyone who isn’t alive in that year. It is the same year as on maps, in Chronology and in Strata.
- **New: lines between people:** Click a line to dash it, color it or label it. Drag from a dot to someone else to connect them. Drag brothers and sisters into another order, then choose Arrange the family.
- **Changed: newer engine:** Osmium now runs on Electron 45 instead of 34, with the security updates since then. On a Mac it needs macOS 13 or newer. This update is a full installer.
- **Fixed: Claude and maps:** Some apps could not load Claude’s map tool (osmium_map). It works now. osmium_canvas can also make family trees.

## 0.34.0 — Maps over time (2026-12-30)

- **New: a time scale on maps:** The clock at the top of a map opens it. Pick a year and change the map: places, roads, borders, stamps, text and land count from that year on. Press Always to change it for all years.
- **New: play the years:** Press play on the time scale to watch the map change. Borders move, names slide and land fades from one year to the next. The arrows jump to the next change.
- **New: from year, until year:** Every place, border, text and note on a map has these two fields. Set them to choose when it appears and when it is gone.
- **New: notes follow their dates:** A note shows on the map only between its start and end. Take a note off its last map in a chosen year and it gets that year as its end. Undo removes it again.
- **New: one year everywhere:** The Year button in Chronology and Strata opens the same time scale. Maps, Chronology and Strata always show the same year. In Strata, right-click a building to show the world in that year.
- **New: two kinds of vault:** New vault now asks: World building or Classic. World building starts with a tour of maps, stamps, the timeline and Strata. Both kinds have every feature. The tour is also in the command palette.
- **New: updates in pictures:** This window now shows each change with a picture. Move with the arrow keys or the dots.
- **Fixed: maps and Strata:** Map drawings no longer stay behind where land was removed. “Show the whole city” in Strata now fits small, tall cities.
- **New: Claude (MCP):** osmium_map can read, show and change a map in a year, and set from which year until which year something is there.

## 0.33.1 — Export Preview (2026-12-30)

- **Export preview:** New: see the pages before you save. Go back and forth one page at a time, or type a page number. The preview follows every setting, and one button makes it larger.
- **Fixed: wide tables:** Tables no longer run past the margins. Columns share the width of the page and text wraps inside them; if that is not enough, the text gets smaller.
- **Very wide tables:** New: in PDF and Word, a table too wide for an upright page gets a landscape page, together with its heading. In a web page it can be scrolled sideways.
- **Export speed:** A PDF you have previewed is saved right away. Changing a setting no longer reads all notes again.

## 0.33.0 — Books (2026-12-30)

- **Books:** New: a bookshelf for your novels, in the bar on the left. Give a book a cover, a shelf and a goal in words. Each chapter is a note with the tag chapter.
- **Writing:** New in chapters: Enter for a paragraph, twice for a new scene, three times for a new chapter. Chapters are numbered for you. Drag to reorder them, join them, or hide everything but the page.
- **Reference:** New tab on the right: shows the note whose name the cursor is on, and what it is connected to. Works in every note, without typing `[[ ]]`. Hide it with the button at the top right.
- **Text on maps:** New: write on maps with the Text tool. Move, scale, turn and arch the text; choose font, color, outline and opacity. Styles for kingdoms, seas, regions, mountains and landmarks.
- **Export:** New: export a book with its chapters in order. EPUB files now have a cover.
- **Fixed:** Letters typed while a note was being saved could disappear.
- **Tour:** New steps for books and for text on maps.
- **Claude (MCP):** New tool osmium_book: create books, add chapters and change their order. osmium_map can write text on maps.

## 0.32.0 — Export (2026-12-29)

- **Export:** New: save notes as PDF, Word, EPUB or a web page. Choose one note, a folder or the whole vault, from the ⋯ menu of a note, a right-click in the file list or the command palette.
- **Looks and pages:** New: three looks: document, novel and manuscript. Choose the page size (A4, Letter, A5, 6 × 9), font and text size, a title page and contents with page numbers. Drag notes into the order you want.
- **What comes along:** Pictures, maps, sheets, tables, code and columns are in the export. Links between exported notes work in it. Tags are left out unless you want them.
- **Dictation: numbers:** New: numbers are written as digits: 2016, 1.5 million, 25%, 5:30, March 3. Counts below ten stay words. English only; switch it off in Settings, under Notes.
- **Dictation: clean text:** New: “uh”, “um”, “oh” and words said twice are left out. English only; switch it off in Settings, under Notes.
- **Dictation: sentences:** Fixed: long speech is no longer cut in the middle of a sentence, a short pause no longer ends one that goes on with “and” or “because”, and spoken questions get a question mark.
- **Claude (MCP):** New tool osmium_export: opens the export window with your notes, format and look filled in. You press Export and choose where to save.

## 0.31.0 — Maps in Notes (2026-12-29)

- **Find on the map:** New: search notes, places and borders in the map and go straight to them, also on other maps. Ctrl+F opens it. A button shows or hides the borders.
- **Compass and scales:** New under Stamps: compass rose, wind rose, north arrow and scales across and down. The kilometres always fit the map.
- **Paper and coast:** New: eight kinds of paper, such as parchment, linen, sea chart and graph paper. Coastline shadow makes the coasts stand out more. Both are under Map settings, at the top right of a map.
- **New map window:** Larger and clearer, with a picture of the map you will get. Try another until you like the land, and set the paper and the width in km before you start.
- **Maps in notes:** New: put `[[World.osmap]]` alone on a line to show the map in the note. Drag, zoom, search and travel in it. The pin sets where it starts.
- **Notes about maps, gallery:** New: every map has its own note for general information. Add maps to the gallery with the Maps button: click a map to read its note, double-click to open it.
- **Tour:** The tour now covers sheets and maps, fills most of the window at any size, and lets you jump to a part. Osmium opens in a window that fits your screen.
- **Claude (MCP):** osmium_map can now list and find maps, see them as pictures, measure routes, open a place for you, change paper, borders and stamps, and write the note about a new map.

## 0.30.0 — Maps (2026-12-29)

- **Maps:** New: draw maps of your world with ink and watercolor on old paper, up to 8K. Choose New map in the file list or the command palette.
- **Land and paint:** New: throw marbles to raise land, or raise and sink it with a brush: smooth, rough, jagged or islands. Paint 15 kinds of land, such as forest, desert, jungle, farmland, swamp and tundra; trees and peaks grow in the paint.
- **Terrain and rivers:** New: shape hills, mountains, plateaus and valleys. Rivers start on high ground and run down to a lake, another river or the sea. Add lakes, swamps and springs. When you change the ground, only the rivers there change.
- **Roads and stamps:** New: click two points and a road finds its way, with distance and days on foot. Draw walls, and place stamps, villages, towns or cities. 43 stamps are built in; 11 more packs are free downloads.
- **Notes and borders:** New: search your notes and put them on the map. Each note gets a location tag, such as location/World/Kingdom/Town. On open land, it takes the name of the border you drew around it. Tags you wrote yourself stay.
- **Maps inside maps:** New: link a map to a place. Click the place to zoom in, and the next map fades in. The names at the top left lead back.
- **Live sessions:** New: several people can draw on one map at the same time and see each other’s pointers. Undo takes back only your own changes.
- **Claude (MCP):** New tool osmium_map: read, create and change maps, with land, terrain, water, places, borders, roads, stamps and notes.

## 0.21.0 — Code Blocks (2026-12-26)

- **Code colors:** New: code blocks are colored like in a code editor, for C++, Unreal C++, C#, Python, JavaScript, HLSL and more than 100 other languages. Write the language after the three backticks, such as ` ```cpp `.
- **Unreal C++:** New: macros (UCLASS, UPROPERTY, UE_LOG), their settings (EditAnywhere, meta) and engine types have their own colors. Single functions without their class work too. BUG: and TODO: in comments stand out.
- **Line numbers:** New: every code block has line numbers, in the editor, reading view and book view. They are not copied with the code.
- **Language and copy:** New: click the name on a code block to change its language. The button on the right copies the code.
- **Writing code:** New: Code block in the note toolbar. Languages are suggested after the backticks, Enter adds the closing marks and keeps the indentation, and Tab indents.
- **Themes:** Code colors are readable on every built-in theme. Color-blind themes use their own safe colors; E-ink uses bold and italic instead.
- **Fixed:** `[[ ]]`, `#`, `@@` and tables inside code are no longer treated as links, tags, milestones or tables. This also fixes `#include` and `[[nodiscard]]`.
- **Claude (MCP):** Claude now writes code into notes with its language, so that it is colored.

## 0.20.1 — Speech Model Download Fix (2026-12-26)

- **Fixed:** The speech to text model Highest accuracy can be downloaded again. Its download was repacked by its makers, and Osmium refused the new files. The model itself is the same; copies you already have keep working.
- **Speech to text:** The message for a download that has changed now says what to do: check for an Osmium update, then try again.

## 0.20.0 — Sheets (2026-12-26)

- **Sheets in notes:** New: put [[File.xlsx]] alone on a line to show the sheet in the note. Drag to move, point at it to search, click a cell to read it. Works with .xlsx, .xlsm, .csv and .tsv files. The view is kept when you close the note.
- **Default view:** New: the pin on a sheet writes the part you see into the link, such as [[File.xlsx#Sheet1!A1:F20]], so that everyone who opens the note starts there.
- **Sheet editor:** New: open a sheet to edit it, with a formula bar, function suggestions, cell formats, merging, sorting, filters, drop-down lists, conditional formats and several sheets. Create one with New sheet in the file list.
- **Paste cells:** New: paste from Google Sheets or Excel into a note as a sheet (keeps colors, merged cells and formulas), a Markdown table or plain text. You can also drop a sheet file onto a note.
- **Saving sheets:** Changes save on their own, and notes that show the sheet update. The previous version is kept in .osmium/backups. A file changed by another app is not overwritten.
- **Live sessions:** New: one person edits a sheet at a time; the others see who, and follow the changes. People with view access can look but not edit.
- **Claude (MCP):** New tool osmium_sheet: read, create and change sheets with formulas, formats and merged cells.
- **Not included:** Charts, pivot tables, images and comments in a sheet are not shown but stay in the file. Google files (.gsheet) must be downloaded as .xlsx first.

## 0.19.0 — Moodboard (2026-12-26)

- **Moodboard: adding:** Right-click for a searchable list, hold right-click and press a key, or press the key alone. New: flowchart shapes, sticky notes, text, frames and 5 templates. Click a dot on a card to add the next one, already connected.
- **Moodboard: arrows:** Arrows now use right angles, go around cards and have larger heads. You can color, label, dash, thicken, curve or straighten them. Press Delete to remove one. Arrows on existing boards change too.
- **Moodboard: editing:** New: drag a box to select several items, align, space or tidy them, undo and redo, copy and paste, and set font, size, style and alignment. Dragging empty space now selects; drag with the right button to move the board.
- **Moodboard: notes:** New: note map cards show the notes linked with one or more notes; click the graph to open it. A text card can be turned into a note.
- **Moodboard: sharing:** New: present frames one by one, and save the board as a PNG or PDF. In a live session you see other people's pointers and selections.
- **Fixed:** A board that was open ignored changes made by other people or by Claude, and could overwrite them. Changes are now combined.
- **Update message:** New: a message at the bottom right when an update is available, with Update now and Later. Later hides it for a day.
- **Mac and Claude (MCP):** Mac builds are back for Apple and Intel chips; Mac updates open the download page. Claude's tools now cover the new moodboard, kanban columns and archive, note templates, themes, text styles and opening views.

## 0.18.0 — Board and Gallery (2026-12-26)

- **A Lighter Kanban Board:** Columns and cards are redrawn without the boxes and rows of buttons. A card shows its color, summary, linked notes and comments, and lifts when you point at it. Drag one and a gap opens where it will land. Column colors, moving, archiving and deleting are under ••• at the top of each column.
- **Faster to Write:** Add a card, type and press Enter; the field stays for the next one. Cards open with Enter and move with Alt and the arrow keys. In an open card you can now pick another column, and everything about the card sits side by side.
- **Undo on the Board:** Deleting or archiving a card, or a whole column, now offers Undo for a few seconds. It puts back only what was taken away, so other changes made in the meantime stay.
- **A Gallery That Is About the Pictures:** Images fill the page with softer corners and small captions, and the tools fit in one row. Sorting, resizing and scrolling sideways work as before, and you can now open images from the keyboard.
- **A Better View of One Image:** Opening an image shows it on black with a strip of its neighbors, its size, and the note it belongs to beside it. Press I to hide the note and give the picture all the room.

## 0.17.0 — A City of Points (2026-12-25)

- **Your Vault as a City of Points:** Osmium opens with your vault drawn as a small city of points that settle into place: a tower for each note, folders together, dated notes at their time. Then it goes straight to your notes, as before. Click the vault's name at the top left for the start screen, with your recently changed notes and other vaults. Pick a note or a tower to open it, or tick "Show this when Osmium opens" to begin there every time.
- **A Clearer Live Session Window:** The window behind Share live is rebuilt with plain words: start a session, copy an invite link, see who is here, and review changes, each in its own place. Messages and the join window use the same words. How sessions work and how they are protected hasn't changed.
- **Floating Tools in the Graph and Strata:** Tools float over the picture, so there is more room for it. A node lights up softly under the pointer. In Strata, note names keep clear of the era labels and move aside instead of disappearing.
- **Emptier Panes Look Better:** A pane without a tab shows your city too: pick a tower to open its note.
- **Still Quiet:** The points only move while they settle or while you move the pointer, and nothing is drawn after that. They hold still with Interface motion off, in E-ink, and with your system's reduced motion setting.

## 0.16.0 — A New Look (2026-12-25)

- **Black, White and Your Notes:** A new look, dark or light: true black or soft grey around the page, solid black or white buttons, and color kept for links and kinds of notes. It replaces the old default theme for anyone using it; the old one is still in Settings as Slate. All other themes, Frosted Glass, E-ink and the color-blind friendly themes keep working and use the new controls.
- **A Toolbar in One Row:** The note toolbar never wraps now. Styles, lists, links, images, milestones and tables are in the row; the rest is under the ••• button, which also takes what no longer fits in a narrow window. A new button links to another note. The note's name is at the bottom left, where you can click it to rename the note.
- **A Shorter Details Form:** The same fields take less than half the height: tags sit beside the heading, and location, group and dates share a line.
- **A Calmer Frame:** The icon bar has only the views, voice notes, the terminal, your profile and settings. Search is at the top and opens the command palette. New notes, folders, canvases and boards are under + above the files, live sessions start with Share live, and everything else is in the command palette (Ctrl+P).
- **See Where a Link Goes:** Rest the pointer on a link to read the start of the note it leads to, in the editor, in reading view and in the links panel. Dots in the file list show each note's color in the graph.
- **Dictation Floats Over the Note:** The recorder is now a small bar at the bottom of the note, with a cloud of points that moves with your voice.
- **Motion You Can Turn Off:** Menus, cards and buttons respond with short, quiet movement. Settings → Interface motion turns it off, and Osmium follows your system's reduced motion setting. E-ink never moves.

## 0.15.0 — Better Dictation, Lists and Text Styles (2026-12-25)

- **New Dictation:** Speech to text has a new engine, sherpa-onnx, that runs on your computer. In our test recordings it made about a quarter of the mistakes of the old one on clear speech, and words now appear at the cursor while you speak. English is built in. Settings → Notes offers more to download: Highest accuracy (25 European languages), Korean, and Japanese and Chinese. Your voice never leaves your computer.
- **Record When You Are Ready:** A new voice note opens with a Record button and doesn't record until you press it. A level meter and a clock show that it's listening. Say "new line" or "new paragraph" to break the text.
- **Numbered Lists Like in Word:** Press Enter for the next number and Tab to nest: 1. becomes a. and then i. Shift+Tab moves an item back, and Enter on an empty item leaves the list. Numbers stay right when you add, delete, move or paste items.
- **Checkboxes You Can Click:** Type [] and a space to make a checkbox and click it to check it, or press Ctrl+Enter. Enter adds the next one, and Backspace removes it step by step.
- **A Style for Each Kind of Text:** Settings → Notes sets the font, size, weight and slant of normal text, each heading level, quotes and code separately. The new Style button turns a line into a heading. You can also use fonts installed on your computer.
- **Room Around Your Notes:** Notes have more space around the text and a comfortable line width. Set the left, right, top and bottom space and the line width in Settings → Notes, or use the full width.

## 0.14.0 — A Bigger Interface, a Details Form and Note Templates (2026-12-25)

- **Bigger, Resizable Interface:** Everything is a little larger by default (115% of the old size). Hold Ctrl and scroll over a sidebar, toolbar or menu to resize the whole interface, or press Ctrl++ / Ctrl+- (Ctrl+0 resets), from 80% to 200%. It's also in Settings. Over a note, Ctrl + scroll still changes only the note text; its keys are now Ctrl+Alt++ and Ctrl+Alt+-.
- **Color-Blind Friendly Themes:** Settings has four new themes: Red-Green Safe (for protanopia and deuteranopia) and Blue-Yellow Safe (for tritanopia), each dark and light. Their colors were checked against simulations of each kind of color blindness, and they also apply to the graph, Strata and the terminal. Links are underlined too. A live session's host can't replace your theme while one of these is on.
- **Terminal Beside Your Notes:** The terminal now opens as a split on the right. Drag its top bar to move it below or to the left, or use the buttons on it; running commands keep going. Osmium remembers the place and size.
- **Details Form for Tags:** Each note has a Details form at the top: tags, location, group, start and end, and any other fields. It suggests what you already use and checks dates as you type. The raw properties text is hidden in live preview and still there in source mode. For older notes, one click moves #tags that stand on their own lines into the form.
- **Note Templates:** New notes (Ctrl+N) can start from a template: Profile, Design Document, Literature Event, Coding Specification or Light Novel Chapter. Or start blank, and turn the question off if you never want it.
- **Safer Property Edits:** Changing one property now leaves the comments, order and style of the others as they were, and scrollbars follow light themes.

## 0.13.2 — A Welcome Tour, a Command Palette and Faster Big Vaults (2026-12-20)

- **Welcome Tour:** New to Osmium? A short tour with a screenshot of each step walks through notes and links, tags, the command palette, setting up a timeline, lifespans, @@ milestones, finding gaps, Strata and live sessions. Replay it any time from About ▸ Take the tour.
- **Command Palette:** Press Ctrl+P (⌘P on a Mac) and type what you want to do: every command is there, with its shortcut on the right, and the ones you use most come first. The quick switcher for notes is still on Ctrl+O.
- **Tag Suggestions:** Typing # lists the tags you already use, most used first, and #start/ or #end/ lists your eras (spaces become dashes). Suggestions also work in the tags: property.
- **Strata Controls in a Side Panel:** Strata's settings now sit in a panel at the side, like the graph's: labels, buildings, eras and shapes in one place. Note names are bigger, with a Name size setting from 10 to 24 px.
- **Faster in Very Large Vaults:** After each edit Osmium now sends only what changed to the window instead of the whole vault, and only re-checks the links of the notes you changed. In a 100,000-note vault a save used to move about 180 MB and could freeze the window for 2 seconds; now it moves about 2 KB and the longest pause is about a third of a second.
- **Quick Switcher:** The exact note you type is now listed first, even in very large vaults.

## 0.13.1 — A Readable City, Clickable Tags and Tidier Tabs (2026-12-19)

- **A Readable City:** Strata now names every building at its foot (busiest and nearest first, never overlapping) and labels the eras down the side. Hovering or selecting a note fades everything except that note and its links, as in the graph. Busier notes are wider, with a Size by links setting. The era filter shows only the notes alive in the eras you tick.
- **Precise Milestones from the City:** Adding a milestone from a building starts with the year you pointed at and the month ready to pick, and a building's nearby milestones can now be edited right there, down to the day.
- **Undated Notes Fixed:** Notes without dates in Strata no longer show striped, flickering tops.
- **Clickable Tags:** Every #tag is a chip as you type, in any script, and clicking one lists the notes that share it (nested tags too, so #location shows #location/harbor). Lifespans can be tags: #start/1350 and #end/Second-Age set when a note begins and ends.
- **Tabs:** Right-click a tab to close it, the others, the tabs to its left or right, or all of them. Drag tabs to reorder them, or into another column. Middle-click closes a tab.

## 0.13.0 — Strata: Your Vault as a City (2026-12-19)

- **Strata: Your Vault as a City:** Switch the Chronology view to Strata to see every dated note as a building standing where the graph puts it. Height is time and each era is a floor: filled where the note has a milestone, see-through where nothing is written yet. Buildings start and end with their notes, and open-ended ones fade out at the top. Colours follow your graph groups, and each group can have its own shape. See docs/STRATA.md.
- **Find and Work in the City:** Search for a note, a note @ a date or era, an era or an event, and the view flies there and lights up that time. Hover a building to see the date and milestone at that height, and double-click to open the note right there. Right-click to add a milestone at the height you pointed at, set an end date or open the note, or right-click the ground to add a new note in that spot.
- **Built for Huge Vaults:** Buildings near you are drawn in full and the rest of the city becomes point clouds that fade with distance, so even 100,000 notes stay smooth. The city is built in the background, and its layout is saved and only changes when your notes or links do: buildings you know stay put, and new notes stand next to the notes they link to. A Detail setting suits older or stronger graphics.
- **Strata in Sync Sessions:** Everyone in a session sees the host's city, with the host's layout and shapes. Notes, milestones and end dates added from the city go through the session like any other edit.
- **Faster with Big Vaults:** Large vaults open much faster (a 100,000-note vault went from about 38 to 31 seconds, and linking stays quick at any size). The file list and the Chronology list show big folders a page at a time instead of freezing. When a vault has more files than the system allows Osmium to watch, Osmium tells you instead of failing quietly.

## 0.12.0 — Chronology & Safer Sessions (2026-12-19)

- **Chronology: Time in Your Notes:** Give notes a lifespan with start: and end: (a date like 1350-03 or an era name), and write dated milestones as @@ 1350-03 | The Blight. Set up your world's calendar and eras (eras can nest) in the new Chronology view or Settings → Chronology. See docs/CHRONOLOGY.md.
- **Milestone Cards:** In live view milestones are cards with their date, title and era. Type @@ or press Milestone for a date picker; drag cards to reorder (dates never change; an out-of-order card suggests a date you can apply); As of folds later milestones to read a note as it stood then.
- **Find the Gaps:** The Chronology view shows every dated note against your eras: filled where something is written, hollow where it existed but nothing is written. Filter with tag:, era:, event:, hollow, metrics like population:>3000 and relationships like allied:[[Iron Pact]], with @ 1300..1400 for a time.
- **Metrics and Relationships:** Declare a metric with a note tagged metric, then record it in a milestone as population:: 4000 or ruler:: [[Queen Asha]]. Always the latest recorded value, never interpolated.
- **Claude Builds Your Timeline:** New tools for Claude: a compact chronology summary, gap finding, timeline queries, calendar and era setup (with a confirm step before a calendar change), milestones in date order, lifespans and events.
- **Safer Sessions: You Decide Who Joins:** Ask before someone joins (on by default), with a key fingerprint to check who's asking. Let people in to edit or view only, switch them at any time, remove or block them, and make invite links expire or replace them without disconnecting anyone.
- **Stronger Session Security:** A new handshake: the invite key never crosses the network, both sides prove they hold it, collaborators sign in with their own profile key, every connection has its own key and every message is numbered, so captured traffic can't be reused. Collaborators need Osmium 0.12.0 or newer.

## 0.11.1 — Safer Live Collaboration (SSS) & Changes You Approve (2026-12-18)

- **You Approve What Changes:** Collaborators now work in a shared session copy of your vault. Their typing in notes you already have is saved live, as before, but new notes, images, renames, moves and deletes wait for you under Sync Session → Changes to review. Approve or reject each one (or all at once) during the session or after it, even after a restart. Rejecting a change undoes it for everyone in the session.
- **Security Fixes for Sync Sessions:** Collaborators can only reach the notes and files you share: hidden folders and excluded notes stay private, and joining someone else’s session can only ever write inside the folder you chose. Everyone who hosts or joins sessions should update; collaborators need Osmium 0.11.1 or newer to join.
- **Faster Over the Internet:** Each keystroke now sends only the change instead of the whole note, so large notes stay responsive over a tunnel. Open notes also check every few seconds that nothing was missed.
- **Fix:** A collaborator’s copy of a note they hadn’t opened could end up empty when someone else edited it. It now stays up to date. Claude can change Osmium’s appearance again (that tool was hidden from Claude).

## 0.11.0 — A Tidy Gallery Grid, Image Layouts, Fonts for Any Text & Vault Cleanup (2026-12-18)

- **Gallery Grid:** The Gallery is now a neat grid where images snap together like building blocks. Drag a picture to reshuffle it (as often as you like), drag its corner to make it bigger or smaller and the rest rearrange to fit, and switch between scrolling down or sideways. Ctrl+Shift+G opens it.
- **Image Layouts in Notes:** Right-click an image in a note to place it on its own line, full width, centred, in line with the text, or on the left or right with your text flowing beside it, and pick a size. The new Image button in the note toolbar adds pictures from your computer.
- **Fonts for Any Text:** Select some text, right-click and choose Font to give just that part its own font, without changing the rest of the note.
- **Clean Up Empty Notes:** The new eraser button in the left ribbon finds notes with no text, like accidental “Untitled” notes, and moves the ones you choose to the trash. Notes that other notes link to, or that have properties, are never selected for you.

## 0.10.0 — Gallery, Images in Notes, Graph Controls & In-App Updates (2026-12-18)

- **Images in Notes:** Paste or drop images straight into a note. Osmium shrinks them automatically (a 16 MB photo becomes about 1.4 MB) and keeps them in an Attachments folder. If you remove an image from the last note that uses it, Osmium asks whether to move it to another note or delete it.
- **Gallery:** A new Gallery tab shows every image in your vault as a collage you can rearrange; neighbours drift aside as you drag. Click an image to focus it: browse with the arrow keys, zoom with the wheel or the magnifier (M), and see its note and connected notes beside it. Click it again to open the note.
- **Graph Controls:** A much bigger Graph Controls panel: node shapes, outline or ring style, opacity for nodes and links (great for busy graphs), label size and visibility, curved links, link pulses, glow, hover focus, physics presets, pulling groups together, pinning and freezing nodes, a minimap and saved views. Changes Claude makes to groups now show up instantly.
- **Better Canvas:** New cards appear in a free spot instead of stacking, you can drag a card from anywhere (double-click to edit its text), and dragging a connector into empty space offers to create a connected card, note or image right there.
- **Easier on the Eyes in E-ink:** E-ink now uses one readable font everywhere and a much dimmer paper, with a brightness slider in Settings. The graph draws outlined nodes, and canvas cards are paper with ink text.
- **Updates from GitHub, Inside Osmium:** Check for updates now asks GitHub for the latest release, shows what’s new, and downloads and installs it inside Osmium with a progress bar. Then just restart.
- **More for Claude:** Claude can now add images to notes, browse and show the Gallery, change graph groups, looks and saved views, switch the appearance, and grow canvases without overlapping cards.
- **Fixes:** The About menu is readable in Frosted Glass, and right-click menus in the file explorer work there too.

## 0.9.0 — Smoother Graph, Note Fonts, Frosted Glass & E-ink, Built-in Terminal (2026-12-17)

- **A Graph That Moves With You:** Grabbed nodes now follow your cursor instantly, dragging to the edge of the panel scrolls the view instead of stopping, and the nearest node is picked even in crowded areas. Heavily linked notes spread out instead of clumping, and thin links are easier to see.
- **Fonts for Every Note:** Choose from 22 open-source fonts — serif, sans-serif, monospace, handwriting and display — with the new font button in the note toolbar. Each note remembers its own font (saved as its “font” property), and Settings → General sets the default.
- **Frosted Glass Appearance:** A new look with a softly blurred gradient behind the side panels, while the note editor stays clear. Pick a gradient preset or your own three colours, and adjust blur, opacity and motion in Settings → General → Appearance.
- **E-ink Mode:** A paper-and-ink appearance with a digital segment-display font for the interface and headings and a readable monospace for note text. The graph, the startup screen and the terminal all follow it.
- **Built-in Terminal:** Open a terminal inside Osmium with Ctrl+` or the terminal button in the left ribbon. It always starts in your vault folder, and you can open several tabs.
- **About Menu & Themed Startup:** The window header now has an About menu with your version, What’s New, documentation and support links. The startup screen uses your current theme and appearance from the very first moment.

## 0.8.1 — Soul Render Studios Publisher Details & Smaller Downloads (2026-12-17)

- **Publisher Details:** Osmium now identifies Soul Render Studios as its publisher — in the installer, in Windows “Apps & features”, in the app’s file properties, and in Linux package information.
- **Much Smaller Installers:** Each installer now carries only what its own operating system needs, instead of the offline speech engine for every platform and libraries already built into the app. Downloads and installs are faster and use less disk space.
- **About Osmium:** Settings → General now shows your Osmium version and links to Soul Render Studios and the source code.

## 0.8.0 — Claude Plugin (MCP), Plugins Tab & Security Hardening (2026-12-17)

- **Claude (MCP) Plugin:** Connect Claude Desktop or Claude Code to your vault from Settings → Plugins. Claude can search and read notes, follow links and the graph, create and edit notes, properties, tables, canvases and kanban boards, and open things in the Osmium window — locally, over a private connection.
- **You Stay in Control:** Choose “Ask me first” to preview every change as a diff and approve or deny it, or let changes apply automatically. Grant read, write, rename/delete and window control separately. Every change is saved to note history as “Claude (MCP)” and can be undone from the activity log.
- **Security Hardening:** Notes can no longer run scripts when rendered, the app window is sandboxed with a strict content policy, updates must be signed by the Osmium release key, and your identity key is encrypted with your operating system’s keychain.
- **Now on GitHub:** Osmium is open source under AGPL-3.0 at github.com/Dzolver/Osmium, and updates are delivered from its GitHub Releases.

## 0.3.0 — Scalable Kanban Project Management & GitHub Auto-Updates (Dzolver/Osmium) (2026-12-11)

- **Native Multi-Board Kanban System (.kanban):** Create multiple Kanban boards as local vault files & tabs—featuring customizable/reorderable columns, animated drag-and-drop card moves, Simple/Detailed card modes, color tags, and cross-board links.
- **Inline Card Note Creation, Comments & Archive Tab:** Highlight text in a card’s detailed description to spawn and immediately name a new linked note without leaving the board, discuss tasks in per-card comment threads, and archive completed cards into a fast timestamped table.
- **GitHub-Backed Auto-Updater:** Clients now automatically check https://github.com/Dzolver/Osmium for both GitHub Releases and in-place live-patch updates.

## 0.2.2 — Google-Docs Virtualized Live Sync, Lifecycle Alerts & Session Audit Log (2026-12-01)

- **Live Multi-User Sync & Virtualized MasterDocStore:** Fixed immediate peer disconnect after joining and moved active collaboration onto Master’s virtual in-memory document authority—streaming live edits across open editors, Reading View, Book Mode, and background tabs with zero lost keystrokes.
- **Sync Start, Stop & Drop Notifications:** Added explicit toast alerts, a clickable live status pill in the titlebar, and offline/connecting/error states on the left overlay SSS controls when a Sync Session starts, stops, or drops.
- **Persistent Sync & Edit Audit Log:** Every session now writes detailed connection, sync, lock, and attributed edit logs to .osmium/sync-logs/last-session.log, viewable and copyable directly inside the Sync Session modal.

## 0.2.1 — Cross-Platform Linux/macOS Support, Pure-JS Live Patching & SSS Case-Collision Guard (2026-12-01)

- **Linux & macOS Cross-Platform Packaging:** Added Linux (AppImage, .deb, runnable linux-unpacked bundle) and macOS packaging targets, native Linux window frame handling, ARM64/x64 Cloudflare Quick Tunnel support, and multi-platform setup documentation.
- **Cross-Platform Pure-JS Live Updates:** Replaced platform-specific powershell.exe and unzip CLI calls with built-in AdmZip extraction so in-place live patches apply seamlessly on Linux, macOS, and Windows.
- **Cross-OS SSS Path Safety:** SyncHostService now blocks case-insensitive path collisions between Linux/macOS peers and Windows NTFS vaults during live Sync Sessions (SSS).

## 0.2.0 — Real-Time Master-Hosted Vault Syncing, Selection Locks & Version History (2026-11-30)

- **Master-Hosted Real-Time Collaboration (SSS):** Vault creators can start a live encrypted local sync server with one click on Start Sync Session (SSS) in the left overlay—keeping zero local latency for the Master while broadcasting Yjs CRDT edits, live cursors, and file changes over LAN, VPN, or 1-click Cloudflare Internet links.
- **User Profiles, Edit History & Diff Restore:** Added collaborator profiles (initials, colors, cryptographic identity) plus per-note Version History with author attribution, line diffs, and one-click revision restoration.
- **Right-Click Selection Locking:** Highlight any text in a note and right-click → Lock Selection to prevent other collaborators from editing those words during the session (with dynamic anchor tracking and Master force-unlock).
- **Safe Local Copy Choice & Fine-Grained Controls:** Collaborators reconnecting with local edits can choose to either override their local folder with Master’s synced version or branch into a separate folder copy to keep working independently.

## 0.1.5 — Chronological Node Graph Creation Animation (2026-11-28)

- **Creation-Order Graph Timeline Animation:** When opening or replaying the Node Graph, notes and their connecting links now appear sequentially in chronological order of their creation time, with smooth pop-in halos and growing edges.

## 0.1.4 — Fast Local Neural Dictation (Moonshine AI) & Zero-Reinstall Live Updates (2026-11-28)

- **Fast, High-Accuracy Offline Neural Dictation:** Upgraded from legacy Windows SAPI to a bundled offline Moonshine-tiny ONNX neural speech model with live Voice Activity Detection (VAD), delivering ~400ms latency and high-accuracy punctuation.
- **Zero-Reinstall In-Place Live Updates:** Osmium now supports lightweight live-patch updates (live-patch.json + zip) that update the app in place and restart in ~1 second without running an installer wizard again.

## 0.1.3 — Offline Voice Dictation Fix, Page Breaks & Dual Page Book Mode (2026-11-28)

- **100% Offline Local Voice Dictation:** Replaced the broken web fallback with a compiled local Windows Speech Recognition host so voice dictation runs completely offline with zero network dependency.
- **Page Breaks in Notes:** Insert ---pagebreak--- markers from the editor toolbar or right-click menu, rendered cleanly in Live Preview, Reading View, print exports, and Book Mode.
- **Dual Page Book Reading Mode:** New two-page open-book reading layout with page spreads, spine divider, page numbers, and Previous/Next spread or keyboard arrow navigation.

## 0.1.2 — Voice Dictation, Smart Context Menu, Draggable Tables & Colored Text (2026-11-28)

- **Voice Dictation Mode:** Dictate notes hands-free using the microphone button in the note toolbar (or Ctrl+Shift+D) with real-time insertion directly at your cursor.
- **Smart Selection Context Menu:** Select any text and right-click to Fix Grammar, Summarize, apply Bold / Italic / Underline / Colored Text, toggle lists, wrap into 2–3 vertical columns, or create a [[WikiLink]].
- **Interactive Tables with Drag Operations:** Insert Markdown tables from the toolbar, drag column headers left/right to reorder columns, drag rows up/down to reorder rows, resize columns, and edit cells inline.
- **Colored Text in Notes:** Color selected phrases using curated low-glare swatches or a custom color picker, rendered cleanly in Live Preview and Reading View.
- **Post-Update Release Window:** Automatically presents this What's New summary whenever Osmium launches after an update.

## 0.1.1 — Editor Zoom, Graph Hover Previews & Buoyant Settle (2026-11-28)

- **Physical Editor Zoom:** Ctrl+Scroll, Ctrl+=/Ctrl+-, and header zoom controls now scale text smoothly across Live Preview, Source, and Reading modes.
- **Graph Hover Note Preview & 2s Buoyancy:** Optional floating note preview cards on graph node hover, plus buoyant post-drag node motion that settles cleanly after 2 seconds.
- **Folder Filters & Theme Presets:** Filter and color graph nodes by folder name with live autocomplete recommendations, plus 7 dark/light theme presets and custom color overrides.

