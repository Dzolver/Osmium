export interface ReleaseNoteEntry {
  version: string;
  title: string;
  date: string;
  highlights: Array<{
    category: string;
    description: string;
    /**
     * Pictures in src/renderer/whatsnew/shots or tour/shots, without `.webp`. Every point has at least one since 0.34;
     * several fade into each other. Made by scripts/tour-shots.
     */
    shots?: string[];
  }>;
}

/**
 * Newest first. Say directly what changed ("New: …", "Fixed: …", what moved where), without a story.
 * At most 8 entries of about 250 characters: the update window shows no more.
 */
export const CHANGELOG_ENTRIES: ReleaseNoteEntry[] = [
  {
    version: '0.41.0',
    date: '2027-01-01',
    title: 'Split view, search in sheets and cards from a list',
    highlights: [
      {
        category: 'Fixed: black window',
        description:
          'The whole window could turn black when you emptied a card on a moodboard and then switched to another app. An error in one view now stays in that view, and if the window itself stops, it starts again by itself.',
        shots: ['0.41.0-board-sheet'],
      },
      {
        category: 'New: split view',
        description:
          'View up to six tabs at the same time, beside or below each other. Drag a tab to the edge of a view, or right-click it. Ctrl+\\ puts the open tab on the right, Ctrl+Shift+\\ below. Drag the line between two views to resize them.',
        shots: ['0.41.0-split-1', '0.41.0-split-2', '0.41.0-split-3'],
      },
      {
        category: 'New: search in sheets',
        description:
          'Press Ctrl+F in a sheet. It searches all sheets of the file and marks what it finds. Enter goes to the next result, Shift+Enter to the previous one.',
        shots: ['0.41.0-search'],
      },
      {
        category: 'New: cards from a list',
        description:
          'On a moodboard, press L or the list button, and paste a list. Each line becomes a card, all with the same format: that of the selected card, or a shape and color you choose. A card with several lines can be split the same way.',
        shots: ['0.41.0-list-1', '0.41.0-list-2'],
      },
      {
        category: 'New: sheets on a moodboard',
        description:
          'Press H, or drag an .xlsx or .csv file onto the board. Click the card to scroll, search and switch sheets in it. Double-click opens the sheet. Changes to the file show on the board.',
        shots: ['0.41.0-board-sheet'],
      },
      {
        category: 'Changed: empty views close',
        description:
          'In a split view, a view closes when you close its last tab.',
        shots: ['0.41.0-split-1'],
      },
    ],
  },
  {
    version: '0.40.0',
    date: '2026-12-31',
    title: 'Pages that go on, and borders you can change',
    highlights: [
      {
        category: 'New: pages go on by themselves',
        description:
          'When a page of a chapter is full, the text continues on a new page below it, while you type. Every page has its margins and a number. The number of pages is next to the word count.',
        shots: ['0.40.0-pages'],
      },
      {
        category: 'New: paper size for each book',
        description:
          'Choose A6, A5, A4, A3, Letter, Trade and others, or type your own width and height. A drawing shows the size next to A4. You find it in New book, and under Page above a chapter.',
        shots: ['0.40.0-paper-1', '0.40.0-paper-2', '0.40.0-paper-new'],
      },
      {
        category: 'Changed: two-page book view',
        description:
          'The view shows two pages of the book’s real paper size, with the same page breaks as while writing. Turn pages with the arrow keys, the mouse wheel or the buttons.',
        shots: ['0.40.0-spread'],
      },
      {
        category: 'Changed: margins belong to a book',
        description:
          'Margins (in mm), text size (in pt) and line spacing are now set for each book, not for all books together. Books start on A5; margins you set in 0.39 need to be set again. Exports use the book’s own page.',
        shots: ['0.40.0-paper-1'],
      },
      {
        category: 'New: change a border',
        description:
          'In the Borders tool, hold Alt over a border. Drag with the left button to add land, and with the right button to take it away. Land you add is taken from other borders. Taking away changes only that border.',
        shots: ['0.40.0-border-add-1', '0.40.0-border-add-2', '0.40.0-border-cut-1', '0.40.0-border-cut-2'],
      },
      {
        category: 'New: more border colors',
        description:
          'There are 18 colors, and a color picker for any other.',
        shots: ['0.40.0-border-color'],
      },
      {
        category: 'New: borders without shading',
        description:
          'Turn off “Shade the inside” to show only the line of a border. “Remove the shading from all borders” does it for the whole map.',
        shots: ['0.40.0-border-plain'],
      },
      {
        category: 'New: move the name of a border',
        description:
          'In the Borders tool, drag the name to another spot inside its border.',
        shots: ['0.40.0-border-cut-2'],
      },
    ],
  },
  {
    version: '0.39.0',
    date: '2026-12-31',
    title: 'Pages for books, better borders and map pictures',
    highlights: [
      {
        category: 'New: a real page for books',
        description:
          'Chapters are written on a page with visible edges, and thin lines show where the margins end. Turn the lines off under “Show the margins”.',
        shots: ['0.39.0-page'],
      },
      {
        category: 'New: margins and spacing for books',
        description:
          'The new Page button above a chapter sets text size, line spacing, page width and the side, top and bottom margins. They count for all books. Notes keep their own margins.',
        shots: ['0.39.0-page-settings'],
      },
      {
        category: 'Changed: books keep their size',
        description:
          'Making the interface larger or smaller no longer changes the text, margins or line breaks of a book. In a narrow window the side margins shrink first. Ctrl + mouse wheel over the page zooms the whole page.',
        shots: ['0.39.0-page-large'],
      },
      {
        category: 'Changed: borders follow the coast',
        description:
          'Draw roughly around an area, and its border reaches to the coast and runs along it. Turn “Follow the coast” off to keep the line as you drew it. Older borders: press “Fit all borders to the coast”.',
        shots: ['0.39.0-border-draw', '0.39.0-borders'],
      },
      {
        category: 'Changed: borders stop at borders',
        description:
          'A new border ends at the ones that are there and closes small gaps, so neighbors share one line. A border inside a larger one stays inside it. “Stop at other borders” turns this off.',
        shots: ['0.39.0-borders-near'],
      },
      {
        category: 'Fixed: maps in pictures and exports',
        description:
          'Saved pictures, PDF, Word, EPUB and web page exports now show every stamp at its own size, as when you zoom in, instead of fewer large ones. Saved pictures also have more detail.',
        shots: ['0.39.0-map-picture'],
      },
      {
        category: 'Changed: no note tags on exported maps',
        description:
          'The paper tags of notes are left out of saved pictures and exported maps. Names of places and borders stay.',
        shots: ['0.39.0-map-whole'],
      },
    ],
  },
  {
    version: '0.38.0',
    date: '2026-12-30',
    title: 'A new name: Nebulore',
    highlights: [
      {
        category: 'Changed: Osmium is now Nebulore',
        description:
          'The app has a new name. Vaults, settings, share links, the Claude plugin and updates keep working, and you don’t need to change anything. On a Mac, delete the old Osmium app after installing Nebulore.',
        shots: ['0.38.0-start'],
      },
      {
        category: 'New: logo and icon',
        description:
          'A book with a star, in black and white. It is in the title bar, in the About menu, on the loading screen and on the app’s icon. For the blue version, turn on “Logo in color” in Settings, under Appearance.',
        shots: ['0.38.0-header', '0.38.0-about', '0.38.0-setting', '0.38.0-color'],
      },
      {
        category: 'Changed: loading screen',
        description:
          'While a vault opens, you see the logo and the name. The city of your vault is still on the start screen.',
        shots: ['0.38.0-loading', '0.38.0-loading-light'],
      },
      {
        category: 'Fixed: right-click on a tab',
        description:
          'On Windows, right-clicking a tab could freeze the whole app. Close, Close other tabs, Close tabs on the left or right, and Close all tabs work again.',
        shots: ['0.38.0-tabs'],
      },
    ],
  },
  {
    version: '0.37.1',
    date: '2026-12-30',
    title: 'Licenses, and a new theme name',
    highlights: [
      {
        category: 'New: licenses',
        description:
          'About, Licenses lists all the open-source software Osmium is made of, with its license texts. Type a name to find it. The file THIRD-PARTY-NOTICES.txt is installed next to the app too.',
        shots: ['0.37.1-licenses'],
      },
      {
        category: 'Changed: a theme has a new name',
        description:
          'The theme Obsidian Midnight is now called Midnight. If you use it, it stays chosen and looks the same.',
        shots: ['0.37.1-theme'],
      },
    ],
  },
  {
    version: '0.37.0',
    date: '2026-12-30',
    title: 'Old paper and a quill',
    highlights: [
      {
        category: 'New: old paper for notes',
        description:
          'Press the feather above a note and choose a paper: old, parchment, linen, laid, kraft, white or dark. Pick one of five inks. Only that note changes. You see it while writing, reading and in the book view.',
        shots: ['0.37.0-paper-1', '0.37.0-paper-2', '0.37.0-paper-3', '0.37.0-paper-4'],
      },
      {
        category: 'New: write with a quill',
        description:
          'In the same menu, choose Book hand or Letter hand. The text of that note looks written by hand, and its title is underlined with the pen.',
        shots: ['0.37.0-quill-1', '0.37.0-quill-2'],
      },
      {
        category: 'New: paper and quill for moodboards',
        description:
          'Press Paper at the top of a board. With a quill, outlines and arrows are drawn by hand and cards are written by hand. Pictures and PDFs of the board look the same.',
        shots: ['0.37.0-board-1', '0.37.0-board-2', '0.37.0-board-3'],
      },
      {
        category: 'New: draw on moodboards',
        description:
          'Press Q, or the feather next to Add, and draw. There are three nibs and seven colors. Click a line to move, resize, color or delete the drawing.',
        shots: ['0.37.0-draw-1', '0.37.0-draw-2'],
      },
      {
        category: 'Changed: moodboards move faster',
        description:
          'Moving around a moodboard takes much less work, most of all on large boards. The look is the same.',
        shots: ['0.37.0-board-3'],
      },
      {
        category: 'New: Claude and paper',
        description:
          'osmium_set_properties can set the paper, ink and quill of a note. osmium_canvas can set them for a board and add drawings.',
        shots: ['0.37.0-draw-2'],
      },
    ],
  },
  {
    version: '0.36.0',
    date: '2026-12-30',
    title: 'Lists that build themselves, and map styles',
    highlights: [
      {
        category: 'New: lists that build themselves',
        description:
          'For example “every living member of this guild”. A note joins the list when its details fit, and leaves when they don’t. Press the List button above a note, or Ctrl+P and type “list”.',
        shots: ['0.36.0-list-1', '0.36.0-list-2', '0.36.0-list-3'],
      },
      {
        category: 'New: lists follow the year',
        description:
          'Choose a year on the time scale of a map, and lists of who is alive show that year. They can also be tables, cards or a number, and they are filled in when you export.',
        shots: ['0.36.0-year-1', '0.36.0-year-2'],
      },
      {
        category: 'New: eight map styles',
        description:
          'Ink and wash, Painted world, Storybook, Dark realm, Arcane, Ancient, Engraving and Atlas. Choose one under Map settings or when you make a map. Only the look changes, and you can always go back.',
        shots: ['0.36.0-painted', '0.36.0-storybook', '0.36.0-dark', '0.36.0-arcane', '0.36.0-engraving', '0.36.0-ancient', '0.36.0-atlas'],
      },
      {
        category: 'New: 194 more stamps',
        description:
          'Ten free packs: dark lands, high magic, war, steam, modern age, ancient wonders, southern lands, high seas, farms, and signs. Get them under Stamps, Get more stamps.',
        shots: ['0.36.0-stamps', 'map-packs'],
      },
      {
        category: 'New: change stamps',
        description:
          'Stamps can be dyed in nine colors, turned and mirrored. The new Change button lets you click a stamp on the map to move, resize, color, copy or remove it.',
        shots: ['0.36.0-change'],
      },
      {
        category: 'New: your own stamps',
        description:
          'Under Stamps, press Add pictures to use your own PNG, WebP or SVG files. They are kept in the folder Stamps of your vault.',
        shots: ['0.36.0-own'],
      },
      {
        category: 'New: Claude makes lists and styles',
        description:
          'The new tool osmium_list tries out lists. osmium_map can set the style of a map, and dye, turn and mirror stamps.',
        shots: ['0.36.0-list-3', '0.36.0-storybook'],
      },
    ],
  },
  {
    version: '0.35.0',
    date: '2026-12-30',
    title: 'Family trees',
    highlights: [
      {
        category: 'New: family trees',
        description:
          'On a moodboard, press P to add a person. Click the dots around them to add a parent, a partner or a child. The tree arranges itself by generation. The example world has one: House Vance.',
        shots: ['0.35.0-tree-1', '0.35.0-tree-2', '0.35.0-tree-3', 'family'],
      },
      {
        category: 'New: people from your notes',
        description:
          'A person can be a note: the card shows its name, dates and first picture. “Family tree from notes” builds a tree from parents, partner and children in the details of notes.',
        shots: ['0.35.0-notes'],
      },
      {
        category: 'New: who is alive',
        description:
          'On a board with people, the Year button fades everyone who isn’t alive in that year. It is the same year as on maps, in Chronology and in Strata.',
        shots: ['0.35.0-year-1', '0.35.0-year-2', '0.35.0-year-3'],
      },
      {
        category: 'New: lines between people',
        description:
          'Click a line to dash it, color it or label it. Drag from a dot to someone else to connect them. Drag brothers and sisters into another order, then choose Arrange the family.',
        shots: ['0.35.0-line'],
      },
      {
        category: 'Changed: newer engine',
        description:
          'Osmium now runs on Electron 45 instead of 34, with the security updates since then. On a Mac it needs macOS 13 or newer. This update is a full installer.',
        shots: ['workspace'],
      },
      {
        category: 'Fixed: Claude and maps',
        description:
          'Some apps could not load Claude’s map tool (osmium_map). It works now. osmium_canvas can also make family trees.',
        shots: ['map-time-2', 'family'],
      },
    ],
  },
  {
    version: '0.34.0',
    date: '2026-12-30',
    title: 'Maps over time',
    highlights: [
      {
        category: 'New: a time scale on maps',
        description:
          'The clock at the top of a map opens it. Pick a year and change the map: places, roads, borders, stamps, text and land count from that year on. Press Always to change it for all years.',
        shots: ['map-time-1', 'map-time-2', 'map-time-3'],
      },
      {
        category: 'New: play the years',
        description:
          'Press play on the time scale to watch the map change. Borders move, names slide and land fades from one year to the next. The arrows jump to the next change.',
        shots: ['0.34.0-play-1', '0.34.0-play-2', '0.34.0-play-3', '0.34.0-play-4'],
      },
      {
        category: 'New: from year, until year',
        description:
          'Every place, border, text and note on a map has these two fields. Set them to choose when it appears and when it is gone.',
        shots: ['0.34.0-years'],
      },
      {
        category: 'New: notes follow their dates',
        description:
          'A note shows on the map only between its start and end. Take a note off its last map in a chosen year and it gets that year as its end. Undo removes it again.',
        shots: ['0.34.0-notes-1', '0.34.0-notes-2'],
      },
      {
        category: 'New: one year everywhere',
        description:
          'The Year button in Chronology and Strata opens the same time scale. Maps, Chronology and Strata always show the same year. In Strata, right-click a building to show the world in that year.',
        shots: ['0.34.0-shared-1', '0.34.0-shared-2'],
      },
      {
        category: 'New: two kinds of vault',
        description:
          'New vault now asks: World building or Classic. World building starts with a tour of maps, stamps, the timeline and Strata. Both kinds have every feature. The tour is also in the command palette.',
        shots: ['0.34.0-vault-1', '0.34.0-vault-2'],
      },
      {
        category: 'New: updates in pictures',
        description:
          'This window now shows each change with a picture. Move with the arrow keys or the dots.',
        shots: ['0.34.0-news'],
      },
      {
        category: 'Fixed: maps and Strata',
        description:
          'Map drawings no longer stay behind where land was removed. “Show the whole city” in Strata now fits small, tall cities.',
        shots: ['0.34.0-play-4', '0.34.0-shared-2'],
      },
    ],
  },
  {
    version: '0.33.1',
    title: 'Export Preview',
    date: '2026-12-30',
    highlights: [
      {
        category: 'Export preview',
        description:
          'New: see the pages before you save. Go back and forth one page at a time, or type a page number. The preview follows every setting, and one button makes it larger.',
      },
      {
        category: 'Fixed: wide tables',
        description:
          'Tables no longer run past the margins. Columns share the width of the page and text wraps inside them; if that is not enough, the text gets smaller.',
      },
      {
        category: 'Very wide tables',
        description:
          'New: in PDF and Word, a table too wide for an upright page gets a landscape page, together with its heading. In a web page it can be scrolled sideways.',
      },
      {
        category: 'Export speed',
        description:
          'A PDF you have previewed is saved right away. Changing a setting no longer reads all notes again.',
      },
    ],
  },
  {
    version: '0.33.0',
    title: 'Books',
    date: '2026-12-30',
    highlights: [
      {
        category: 'Books',
        description:
          'New: a bookshelf for your novels, in the bar on the left. Give a book a cover, a shelf and a goal in words. Each chapter is a note with the tag chapter.',
      },
      {
        category: 'Writing',
        description:
          'New in chapters: Enter for a paragraph, twice for a new scene, three times for a new chapter. Chapters are numbered for you. Drag to reorder them, join them, or hide everything but the page.',
      },
      {
        category: 'Reference',
        description:
          'New tab on the right: shows the note whose name the cursor is on, and what it is connected to. Works in every note, without typing [[ ]]. Hide it with the button at the top right.',
      },
      {
        category: 'Text on maps',
        description:
          'New: write on maps with the Text tool. Move, scale, turn and arch the text; choose font, color, outline and opacity. Styles for kingdoms, seas, regions, mountains and landmarks.',
      },
      {
        category: 'Export',
        description:
          'New: export a book with its chapters in order. EPUB files now have a cover.',
      },
      {
        category: 'Fixed',
        description:
          'Letters typed while a note was being saved could disappear.',
      },
      {
        category: 'Tour',
        description:
          'New steps for books and for text on maps.',
      },
      {
        category: 'Claude (MCP)',
        description:
          'New tool osmium_book: create books, add chapters and change their order. osmium_map can write text on maps.',
      },
    ],
  },
  {
    version: '0.32.0',
    title: 'Export',
    date: '2026-12-29',
    highlights: [
      {
        category: 'Export',
        description:
          'New: save notes as PDF, Word, EPUB or a web page. Choose one note, a folder or the whole vault, from the ⋯ menu of a note, a right-click in the file list or the command palette.',
      },
      {
        category: 'Looks and pages',
        description:
          'New: three looks: document, novel and manuscript. Choose the page size (A4, Letter, A5, 6 × 9), font and text size, a title page and contents with page numbers. Drag notes into the order you want.',
      },
      {
        category: 'What comes along',
        description:
          'Pictures, maps, sheets, tables, code and columns are in the export. Links between exported notes work in it. Tags are left out unless you want them.',
      },
      {
        category: 'Dictation: numbers',
        description:
          'New: numbers are written as digits: 2016, 1.5 million, 25%, 5:30, March 3. Counts below ten stay words. English only; switch it off in Settings, under Notes.',
      },
      {
        category: 'Dictation: clean text',
        description:
          'New: “uh”, “um”, “oh” and words said twice are left out. English only; switch it off in Settings, under Notes.',
      },
      {
        category: 'Dictation: sentences',
        description:
          'Fixed: long speech is no longer cut in the middle of a sentence, a short pause no longer ends one that goes on with “and” or “because”, and spoken questions get a question mark.',
      },
      {
        category: 'Claude (MCP)',
        description:
          'New tool osmium_export: opens the export window with your notes, format and look filled in. You press Export and choose where to save.',
      },
    ],
  },
  {
    version: '0.31.0',
    title: 'Maps in Notes',
    date: '2026-12-29',
    highlights: [
      {
        category: 'Find on the map',
        description:
          'New: search notes, places and borders in the map and go straight to them, also on other maps. Ctrl+F opens it. A button shows or hides the borders.',
      },
      {
        category: 'Compass and scales',
        description:
          'New under Stamps: compass rose, wind rose, north arrow and scales across and down. The kilometres always fit the map.',
      },
      {
        category: 'Paper and coast',
        description:
          'New: eight kinds of paper, such as parchment, linen, sea chart and graph paper. Coastline shadow makes the coasts stand out more. Both are under Map settings, at the top right of a map.',
      },
      {
        category: 'New map window',
        description:
          'Larger and clearer, with a picture of the map you will get. Try another until you like the land, and set the paper and the width in km before you start.',
      },
      {
        category: 'Maps in notes',
        description:
          'New: put [[World.osmap]] alone on a line to show the map in the note. Drag, zoom, search and travel in it. The pin sets where it starts.',
      },
      {
        category: 'Notes about maps, gallery',
        description:
          'New: every map has its own note for general information. Add maps to the gallery with the Maps button: click a map to read its note, double-click to open it.',
      },
      {
        category: 'Tour',
        description:
          'The tour now covers sheets and maps, fills most of the window at any size, and lets you jump to a part. Osmium opens in a window that fits your screen.',
      },
      {
        category: 'Claude (MCP)',
        description:
          'osmium_map can now list and find maps, see them as pictures, measure routes, open a place for you, change paper, borders and stamps, and write the note about a new map.',
      },
    ],
  },
  {
    version: '0.30.0',
    title: 'Maps',
    date: '2026-12-29',
    highlights: [
      {
        category: 'Maps',
        description:
          'New: draw maps of your world with ink and watercolor on old paper, up to 8K. Choose New map in the file list or the command palette.',
      },
      {
        category: 'Land and paint',
        description:
          'New: throw marbles to raise land, or raise and sink it with a brush: smooth, rough, jagged or islands. Paint 15 kinds of land, such as forest, desert, jungle, farmland, swamp and tundra; trees and peaks grow in the paint.',
      },
      {
        category: 'Terrain and rivers',
        description:
          'New: shape hills, mountains, plateaus and valleys. Rivers start on high ground and run down to a lake, another river or the sea. Add lakes, swamps and springs. When you change the ground, only the rivers there change.',
      },
      {
        category: 'Roads and stamps',
        description:
          'New: click two points and a road finds its way, with distance and days on foot. Draw walls, and place stamps, villages, towns or cities. 43 stamps are built in; 11 more packs are free downloads.',
      },
      {
        category: 'Notes and borders',
        description:
          'New: search your notes and put them on the map. Each note gets a location tag, such as location/World/Kingdom/Town. On open land, it takes the name of the border you drew around it. Tags you wrote yourself stay.',
      },
      {
        category: 'Maps inside maps',
        description:
          'New: link a map to a place. Click the place to zoom in, and the next map fades in. The names at the top left lead back.',
      },
      {
        category: 'Live sessions',
        description:
          'New: several people can draw on one map at the same time and see each other’s pointers. Undo takes back only your own changes.',
      },
      {
        category: 'Claude (MCP)',
        description:
          'New tool osmium_map: read, create and change maps, with land, terrain, water, places, borders, roads, stamps and notes.',
      },
    ],
  },
  {
    version: '0.21.0',
    title: 'Code Blocks',
    date: '2026-12-26',
    highlights: [
      {
        category: 'Code colors',
        description:
          'New: code blocks are colored like in a code editor, for C++, Unreal C++, C#, Python, JavaScript, HLSL and more than 100 other languages. Write the language after the three backticks, such as ```cpp.',
      },
      {
        category: 'Unreal C++',
        description:
          'New: macros (UCLASS, UPROPERTY, UE_LOG), their settings (EditAnywhere, meta) and engine types have their own colors. Single functions without their class work too. BUG: and TODO: in comments stand out.',
      },
      {
        category: 'Line numbers',
        description:
          'New: every code block has line numbers, in the editor, reading view and book view. They are not copied with the code.',
      },
      {
        category: 'Language and copy',
        description:
          'New: click the name on a code block to change its language. The button on the right copies the code.',
      },
      {
        category: 'Writing code',
        description:
          'New: Code block in the note toolbar. Languages are suggested after ```, Enter adds the closing marks and keeps the indentation, and Tab indents.',
      },
      {
        category: 'Themes',
        description:
          'Code colors are readable on every built-in theme. Color-blind themes use their own safe colors; E-ink uses bold and italic instead.',
      },
      {
        category: 'Fixed',
        description:
          '[[ ]], #, @@ and tables inside code are no longer treated as links, tags, milestones or tables. This also fixes #include and [[nodiscard]].',
      },
      {
        category: 'Claude (MCP)',
        description:
          'Claude now writes code into notes with its language, so that it is colored.',
      },
    ],
  },
  {
    version: '0.20.1',
    title: 'Speech Model Download Fix',
    date: '2026-12-26',
    highlights: [
      {
        category: 'Fixed',
        description:
          'The speech to text model Highest accuracy can be downloaded again. Its download was repacked by its makers, and Osmium refused the new files. The model itself is the same; copies you already have keep working.',
      },
      {
        category: 'Speech to text',
        description:
          'The message for a download that has changed now says what to do: check for an Osmium update, then try again.',
      },
    ],
  },
  {
    version: '0.20.0',
    title: 'Sheets',
    date: '2026-12-26',
    highlights: [
      {
        category: 'Sheets in notes',
        description:
          'New: put [[File.xlsx]] alone on a line to show the sheet in the note. Drag to move, point at it to search, click a cell to read it. Works with .xlsx, .xlsm, .csv and .tsv files. The view is kept when you close the note.',
      },
      {
        category: 'Default view',
        description:
          'New: the pin on a sheet writes the part you see into the link, such as [[File.xlsx#Sheet1!A1:F20]], so that everyone who opens the note starts there.',
      },
      {
        category: 'Sheet editor',
        description:
          'New: open a sheet to edit it, with a formula bar, function suggestions, cell formats, merging, sorting, filters, drop-down lists, conditional formats and several sheets. Create one with New sheet in the file list.',
      },
      {
        category: 'Paste cells',
        description:
          'New: paste from Google Sheets or Excel into a note as a sheet (keeps colors, merged cells and formulas), a Markdown table or plain text. You can also drop a sheet file onto a note.',
      },
      {
        category: 'Saving sheets',
        description:
          'Changes save on their own, and notes that show the sheet update. The previous version is kept in .osmium/backups. A file changed by another app is not overwritten.',
      },
      {
        category: 'Live sessions',
        description:
          'New: one person edits a sheet at a time; the others see who, and follow the changes. People with view access can look but not edit.',
      },
      {
        category: 'Claude (MCP)',
        description:
          'New tool osmium_sheet: read, create and change sheets with formulas, formats and merged cells.',
      },
      {
        category: 'Not included',
        description:
          'Charts, pivot tables, images and comments in a sheet are not shown but stay in the file. Google files (.gsheet) must be downloaded as .xlsx first.',
      },
    ],
  },
  {
    version: '0.19.0',
    title: 'Moodboard',
    date: '2026-12-26',
    highlights: [
      {
        category: 'Moodboard: adding',
        description:
          'Right-click for a searchable list, hold right-click and press a key, or press the key alone. New: flowchart shapes, sticky notes, text, frames and 5 templates. Click a dot on a card to add the next one, already connected.',
      },
      {
        category: 'Moodboard: arrows',
        description:
          'Arrows now use right angles, go around cards and have larger heads. You can color, label, dash, thicken, curve or straighten them. Press Delete to remove one. Arrows on existing boards change too.',
      },
      {
        category: 'Moodboard: editing',
        description:
          'New: drag a box to select several items, align, space or tidy them, undo and redo, copy and paste, and set font, size, style and alignment. Dragging empty space now selects; drag with the right button to move the board.',
      },
      {
        category: 'Moodboard: notes',
        description:
          'New: note map cards show the notes linked with one or more notes; click the graph to open it. A text card can be turned into a note.',
      },
      {
        category: 'Moodboard: sharing',
        description:
          'New: present frames one by one, and save the board as a PNG or PDF. In a live session you see other people\'s pointers and selections.',
      },
      {
        category: 'Fixed',
        description:
          'A board that was open ignored changes made by other people or by Claude, and could overwrite them. Changes are now combined.',
      },
      {
        category: 'Update message',
        description:
          'New: a message at the bottom right when an update is available, with Update now and Later. Later hides it for a day.',
      },
      {
        category: 'Mac and Claude (MCP)',
        description:
          'Mac builds are back for Apple and Intel chips; Mac updates open the download page. Claude\'s tools now cover the new moodboard, kanban columns and archive, note templates, themes, text styles and opening views.',
      },
    ],
  },
  {
    version: '0.18.0',
    title: 'Board and Gallery',
    date: '2026-12-26',
    highlights: [
      {
        category: 'A Lighter Kanban Board',
        description:
          'Columns and cards are redrawn without the boxes and rows of buttons. A card shows its color, summary, linked notes and comments, and lifts when you point at it. Drag one and a gap opens where it will land. Column colors, moving, archiving and deleting are under ••• at the top of each column.',
      },
      {
        category: 'Faster to Write',
        description:
          'Add a card, type and press Enter; the field stays for the next one. Cards open with Enter and move with Alt and the arrow keys. In an open card you can now pick another column, and everything about the card sits side by side.',
      },
      {
        category: 'Undo on the Board',
        description:
          'Deleting or archiving a card, or a whole column, now offers Undo for a few seconds. It puts back only what was taken away, so other changes made in the meantime stay.',
      },
      {
        category: 'A Gallery That Is About the Pictures',
        description:
          'Images fill the page with softer corners and small captions, and the tools fit in one row. Sorting, resizing and scrolling sideways work as before, and you can now open images from the keyboard.',
      },
      {
        category: 'A Better View of One Image',
        description:
          'Opening an image shows it on black with a strip of its neighbors, its size, and the note it belongs to beside it. Press I to hide the note and give the picture all the room.',
      },
    ],
  },
  {
    version: '0.17.0',
    title: 'A City of Points',
    date: '2026-12-25',
    highlights: [
      {
        category: 'Your Vault as a City of Points',
        description:
          'Osmium opens with your vault drawn as a small city of points that settle into place: a tower for each note, folders together, dated notes at their time. Then it goes straight to your notes, as before. Click the vault\'s name at the top left for the start screen, with your recently changed notes and other vaults. Pick a note or a tower to open it, or tick "Show this when Osmium opens" to begin there every time.',
      },
      {
        category: 'A Clearer Live Session Window',
        description:
          'The window behind Share live is rebuilt with plain words: start a session, copy an invite link, see who is here, and review changes, each in its own place. Messages and the join window use the same words. How sessions work and how they are protected hasn\'t changed.',
      },
      {
        category: 'Floating Tools in the Graph and Strata',
        description:
          'Tools float over the picture, so there is more room for it. A node lights up softly under the pointer. In Strata, note names keep clear of the era labels and move aside instead of disappearing.',
      },
      {
        category: 'Emptier Panes Look Better',
        description:
          'A pane without a tab shows your city too: pick a tower to open its note.',
      },
      {
        category: 'Still Quiet',
        description:
          'The points only move while they settle or while you move the pointer, and nothing is drawn after that. They hold still with Interface motion off, in E-ink, and with your system\'s reduced motion setting.',
      },
    ],
  },
  {
    version: '0.16.0',
    title: 'A New Look',
    date: '2026-12-25',
    highlights: [
      {
        category: 'Black, White and Your Notes',
        description:
          'A new look, dark or light: true black or soft grey around the page, solid black or white buttons, and color kept for links and kinds of notes. It replaces the old default theme for anyone using it; the old one is still in Settings as Slate. All other themes, Frosted Glass, E-ink and the color-blind friendly themes keep working and use the new controls.',
      },
      {
        category: 'A Toolbar in One Row',
        description:
          'The note toolbar never wraps now. Styles, lists, links, images, milestones and tables are in the row; the rest is under the ••• button, which also takes what no longer fits in a narrow window. A new button links to another note. The note\'s name is at the bottom left, where you can click it to rename the note.',
      },
      {
        category: 'A Shorter Details Form',
        description:
          'The same fields take less than half the height: tags sit beside the heading, and location, group and dates share a line.',
      },
      {
        category: 'A Calmer Frame',
        description:
          'The icon bar has only the views, voice notes, the terminal, your profile and settings. Search is at the top and opens the command palette. New notes, folders, canvases and boards are under + above the files, live sessions start with Share live, and everything else is in the command palette (Ctrl+P).',
      },
      {
        category: 'See Where a Link Goes',
        description:
          'Rest the pointer on a link to read the start of the note it leads to, in the editor, in reading view and in the links panel. Dots in the file list show each note\'s color in the graph.',
      },
      {
        category: 'Dictation Floats Over the Note',
        description:
          'The recorder is now a small bar at the bottom of the note, with a cloud of points that moves with your voice.',
      },
      {
        category: 'Motion You Can Turn Off',
        description:
          'Menus, cards and buttons respond with short, quiet movement. Settings → Interface motion turns it off, and Osmium follows your system\'s reduced motion setting. E-ink never moves.',
      },
    ],
  },
  {
    version: '0.15.0',
    title: 'Better Dictation, Lists and Text Styles',
    date: '2026-12-25',
    highlights: [
      {
        category: 'New Dictation',
        description:
          'Speech to text has a new engine, sherpa-onnx, that runs on your computer. In our test recordings it made about a quarter of the mistakes of the old one on clear speech, and words now appear at the cursor while you speak. English is built in. Settings → Notes offers more to download: Highest accuracy (25 European languages), Korean, and Japanese and Chinese. Your voice never leaves your computer.',
      },
      {
        category: 'Record When You Are Ready',
        description:
          'A new voice note opens with a Record button and doesn\'t record until you press it. A level meter and a clock show that it\'s listening. Say "new line" or "new paragraph" to break the text.',
      },
      {
        category: 'Numbered Lists Like in Word',
        description:
          'Press Enter for the next number and Tab to nest: 1. becomes a. and then i. Shift+Tab moves an item back, and Enter on an empty item leaves the list. Numbers stay right when you add, delete, move or paste items.',
      },
      {
        category: 'Checkboxes You Can Click',
        description:
          'Type [] and a space to make a checkbox and click it to check it, or press Ctrl+Enter. Enter adds the next one, and Backspace removes it step by step.',
      },
      {
        category: 'A Style for Each Kind of Text',
        description:
          'Settings → Notes sets the font, size, weight and slant of normal text, each heading level, quotes and code separately. The new Style button turns a line into a heading. You can also use fonts installed on your computer.',
      },
      {
        category: 'Room Around Your Notes',
        description:
          'Notes have more space around the text and a comfortable line width. Set the left, right, top and bottom space and the line width in Settings → Notes, or use the full width.',
      },
    ],
  },
  {
    version: '0.14.0',
    title: 'A Bigger Interface, a Details Form and Note Templates',
    date: '2026-12-25',
    highlights: [
      {
        category: 'Bigger, Resizable Interface',
        description:
          'Everything is a little larger by default (115% of the old size). Hold Ctrl and scroll over a sidebar, toolbar or menu to resize the whole interface, or press Ctrl++ / Ctrl+- (Ctrl+0 resets), from 80% to 200%. It\'s also in Settings. Over a note, Ctrl + scroll still changes only the note text; its keys are now Ctrl+Alt++ and Ctrl+Alt+-.',
      },
      {
        category: 'Color-Blind Friendly Themes',
        description:
          'Settings has four new themes: Red-Green Safe (for protanopia and deuteranopia) and Blue-Yellow Safe (for tritanopia), each dark and light. Their colors were checked against simulations of each kind of color blindness, and they also apply to the graph, Strata and the terminal. Links are underlined too. A live session\'s host can\'t replace your theme while one of these is on.',
      },
      {
        category: 'Terminal Beside Your Notes',
        description:
          'The terminal now opens as a split on the right. Drag its top bar to move it below or to the left, or use the buttons on it; running commands keep going. Osmium remembers the place and size.',
      },
      {
        category: 'Details Form for Tags',
        description:
          'Each note has a Details form at the top: tags, location, group, start and end, and any other fields. It suggests what you already use and checks dates as you type. The raw properties text is hidden in live preview and still there in source mode. For older notes, one click moves #tags that stand on their own lines into the form.',
      },
      {
        category: 'Note Templates',
        description:
          'New notes (Ctrl+N) can start from a template: Profile, Design Document, Literature Event, Coding Specification or Light Novel Chapter. Or start blank, and turn the question off if you never want it.',
      },
      {
        category: 'Safer Property Edits',
        description:
          'Changing one property now leaves the comments, order and style of the others as they were, and scrollbars follow light themes.',
      },
    ],
  },
  {
    version: '0.13.2',
    title: 'A Welcome Tour, a Command Palette and Faster Big Vaults',
    date: '2026-12-20',
    highlights: [
      {
        category: 'Welcome Tour',
        description:
          'New to Osmium? A short tour with a screenshot of each step walks through notes and links, tags, the command palette, setting up a timeline, lifespans, @@ milestones, finding gaps, Strata and live sessions. Replay it any time from About ▸ Take the tour.',
      },
      {
        category: 'Command Palette',
        description:
          'Press Ctrl+P (⌘P on a Mac) and type what you want to do: every command is there, with its shortcut on the right, and the ones you use most come first. The quick switcher for notes is still on Ctrl+O.',
      },
      {
        category: 'Tag Suggestions',
        description:
          'Typing # lists the tags you already use, most used first, and #start/ or #end/ lists your eras (spaces become dashes). Suggestions also work in the tags: property.',
      },
      {
        category: 'Strata Controls in a Side Panel',
        description:
          'Strata\'s settings now sit in a panel at the side, like the graph\'s: labels, buildings, eras and shapes in one place. Note names are bigger, with a Name size setting from 10 to 24 px.',
      },
      {
        category: 'Faster in Very Large Vaults',
        description:
          'After each edit Osmium now sends only what changed to the window instead of the whole vault, and only re-checks the links of the notes you changed. In a 100,000-note vault a save used to move about 180 MB and could freeze the window for 2 seconds; now it moves about 2 KB and the longest pause is about a third of a second.',
      },
      {
        category: 'Quick Switcher',
        description: 'The exact note you type is now listed first, even in very large vaults.',
      },
    ],
  },
  {
    version: '0.13.1',
    title: 'A Readable City, Clickable Tags and Tidier Tabs',
    date: '2026-12-19',
    highlights: [
      {
        category: 'A Readable City',
        description:
          'Strata now names every building at its foot (busiest and nearest first, never overlapping) and labels the eras down the side. Hovering or selecting a note fades everything except that note and its links, as in the graph. Busier notes are wider, with a Size by links setting. The era filter shows only the notes alive in the eras you tick.',
      },
      {
        category: 'Precise Milestones from the City',
        description:
          "Adding a milestone from a building starts with the year you pointed at and the month ready to pick, and a building's nearby milestones can now be edited right there, down to the day.",
      },
      {
        category: 'Undated Notes Fixed',
        description: 'Notes without dates in Strata no longer show striped, flickering tops.',
      },
      {
        category: 'Clickable Tags',
        description:
          'Every #tag is a chip as you type, in any script, and clicking one lists the notes that share it (nested tags too, so #location shows #location/harbor). Lifespans can be tags: #start/1350 and #end/Second-Age set when a note begins and ends.',
      },
      {
        category: 'Tabs',
        description:
          'Right-click a tab to close it, the others, the tabs to its left or right, or all of them. Drag tabs to reorder them, or into another column. Middle-click closes a tab.',
      },
    ],
  },
  {
    version: '0.13.0',
    title: 'Strata: Your Vault as a City',
    date: '2026-12-19',
    highlights: [
      {
        category: 'Strata: Your Vault as a City',
        description:
          "Switch the Chronology view to Strata to see every dated note as a building standing where the graph puts it. Height is time and each era is a floor: filled where the note has a milestone, see-through where nothing is written yet. Buildings start and end with their notes, and open-ended ones fade out at the top. Colours follow your graph groups, and each group can have its own shape. See docs/STRATA.md.",
      },
      {
        category: 'Find and Work in the City',
        description:
          'Search for a note, a note @ a date or era, an era or an event, and the view flies there and lights up that time. Hover a building to see the date and milestone at that height, and double-click to open the note right there. Right-click to add a milestone at the height you pointed at, set an end date or open the note, or right-click the ground to add a new note in that spot.',
      },
      {
        category: 'Built for Huge Vaults',
        description:
          'Buildings near you are drawn in full and the rest of the city becomes point clouds that fade with distance, so even 100,000 notes stay smooth. The city is built in the background, and its layout is saved and only changes when your notes or links do: buildings you know stay put, and new notes stand next to the notes they link to. A Detail setting suits older or stronger graphics.',
      },
      {
        category: 'Strata in Sync Sessions',
        description:
          "Everyone in a session sees the host's city, with the host's layout and shapes. Notes, milestones and end dates added from the city go through the session like any other edit.",
      },
      {
        category: 'Faster with Big Vaults',
        description:
          "Large vaults open much faster (a 100,000-note vault went from about 38 to 31 seconds, and linking stays quick at any size). The file list and the Chronology list show big folders a page at a time instead of freezing. When a vault has more files than the system allows Osmium to watch, Osmium tells you instead of failing quietly.",
      },
    ],
  },
  {
    version: '0.12.0',
    title: 'Chronology & Safer Sessions',
    date: '2026-12-19',
    highlights: [
      {
        category: 'Chronology: Time in Your Notes',
        description:
          "Give notes a lifespan with start: and end: (a date like 1350-03 or an era name), and write dated milestones as @@ 1350-03 | The Blight. Set up your world's calendar and eras (eras can nest) in the new Chronology view or Settings → Chronology. See docs/CHRONOLOGY.md.",
      },
      {
        category: 'Milestone Cards',
        description:
          'In live view milestones are cards with their date, title and era. Type @@ or press Milestone for a date picker; drag cards to reorder (dates never change; an out-of-order card suggests a date you can apply); As of folds later milestones to read a note as it stood then.',
      },
      {
        category: 'Find the Gaps',
        description:
          'The Chronology view shows every dated note against your eras: filled where something is written, hollow where it existed but nothing is written. Filter with tag:, era:, event:, hollow, metrics like population:>3000 and relationships like allied:[[Iron Pact]], with @ 1300..1400 for a time.',
      },
      {
        category: 'Metrics and Relationships',
        description:
          'Declare a metric with a note tagged metric, then record it in a milestone as population:: 4000 or ruler:: [[Queen Asha]]. Always the latest recorded value, never interpolated.',
      },
      {
        category: 'Claude Builds Your Timeline',
        description:
          'New tools for Claude: a compact chronology summary, gap finding, timeline queries, calendar and era setup (with a confirm step before a calendar change), milestones in date order, lifespans and events.',
      },
      {
        category: 'Safer Sessions: You Decide Who Joins',
        description:
          "Ask before someone joins (on by default), with a key fingerprint to check who's asking. Let people in to edit or view only, switch them at any time, remove or block them, and make invite links expire or replace them without disconnecting anyone.",
      },
      {
        category: 'Stronger Session Security',
        description:
          "A new handshake: the invite key never crosses the network, both sides prove they hold it, collaborators sign in with their own profile key, every connection has its own key and every message is numbered, so captured traffic can't be reused. Collaborators need Osmium 0.12.0 or newer.",
      },
    ],
  },
  {
    version: '0.11.1',
    title: 'Safer Live Collaboration (SSS) & Changes You Approve',
    date: '2026-12-18',
    highlights: [
      {
        category: 'You Approve What Changes',
        description:
          'Collaborators now work in a shared session copy of your vault. Their typing in notes you already have is saved live, as before, but new notes, images, renames, moves and deletes wait for you under Sync Session → Changes to review. Approve or reject each one (or all at once) during the session or after it, even after a restart. Rejecting a change undoes it for everyone in the session.',
      },
      {
        category: 'Security Fixes for Sync Sessions',
        description:
          'Collaborators can only reach the notes and files you share: hidden folders and excluded notes stay private, and joining someone else’s session can only ever write inside the folder you chose. Everyone who hosts or joins sessions should update; collaborators need Osmium 0.11.1 or newer to join.',
      },
      {
        category: 'Faster Over the Internet',
        description:
          'Each keystroke now sends only the change instead of the whole note, so large notes stay responsive over a tunnel. Open notes also check every few seconds that nothing was missed.',
      },
      {
        category: 'Fix',
        description:
          'A collaborator’s copy of a note they hadn’t opened could end up empty when someone else edited it. It now stays up to date. Claude can change Osmium’s appearance again (that tool was hidden from Claude).',
      },
    ],
  },
  {
    version: '0.11.0',
    title: 'A Tidy Gallery Grid, Image Layouts, Fonts for Any Text & Vault Cleanup',
    date: '2026-12-18',
    highlights: [
      {
        category: 'Gallery Grid',
        description:
          'The Gallery is now a neat grid where images snap together like building blocks. Drag a picture to reshuffle it (as often as you like), drag its corner to make it bigger or smaller and the rest rearrange to fit, and switch between scrolling down or sideways. Ctrl+Shift+G opens it.',
      },
      {
        category: 'Image Layouts in Notes',
        description:
          'Right-click an image in a note to place it on its own line, full width, centred, in line with the text, or on the left or right with your text flowing beside it, and pick a size. The new Image button in the note toolbar adds pictures from your computer.',
      },
      {
        category: 'Fonts for Any Text',
        description:
          'Select some text, right-click and choose Font to give just that part its own font, without changing the rest of the note.',
      },
      {
        category: 'Clean Up Empty Notes',
        description:
          'The new eraser button in the left ribbon finds notes with no text, like accidental “Untitled” notes, and moves the ones you choose to the trash. Notes that other notes link to, or that have properties, are never selected for you.',
      },
    ],
  },
  {
    version: '0.10.0',
    title: 'Gallery, Images in Notes, Graph Controls & In-App Updates',
    date: '2026-12-18',
    highlights: [
      {
        category: 'Images in Notes',
        description:
          'Paste or drop images straight into a note. Osmium shrinks them automatically (a 16 MB photo becomes about 1.4 MB) and keeps them in an Attachments folder. If you remove an image from the last note that uses it, Osmium asks whether to move it to another note or delete it.',
      },
      {
        category: 'Gallery',
        description:
          'A new Gallery tab shows every image in your vault as a collage you can rearrange; neighbours drift aside as you drag. Click an image to focus it: browse with the arrow keys, zoom with the wheel or the magnifier (M), and see its note and connected notes beside it. Click it again to open the note.',
      },
      {
        category: 'Graph Controls',
        description:
          'A much bigger Graph Controls panel: node shapes, outline or ring style, opacity for nodes and links (great for busy graphs), label size and visibility, curved links, link pulses, glow, hover focus, physics presets, pulling groups together, pinning and freezing nodes, a minimap and saved views. Changes Claude makes to groups now show up instantly.',
      },
      {
        category: 'Better Canvas',
        description:
          'New cards appear in a free spot instead of stacking, you can drag a card from anywhere (double-click to edit its text), and dragging a connector into empty space offers to create a connected card, note or image right there.',
      },
      {
        category: 'Easier on the Eyes in E-ink',
        description:
          'E-ink now uses one readable font everywhere and a much dimmer paper, with a brightness slider in Settings. The graph draws outlined nodes, and canvas cards are paper with ink text.',
      },
      {
        category: 'Updates from GitHub, Inside Osmium',
        description:
          'Check for updates now asks GitHub for the latest release, shows what’s new, and downloads and installs it inside Osmium with a progress bar. Then just restart.',
      },
      {
        category: 'More for Claude',
        description:
          'Claude can now add images to notes, browse and show the Gallery, change graph groups, looks and saved views, switch the appearance, and grow canvases without overlapping cards.',
      },
      {
        category: 'Fixes',
        description:
          'The About menu is readable in Frosted Glass, and right-click menus in the file explorer work there too.',
      },
    ],
  },
  {
    version: '0.9.0',
    title: 'Smoother Graph, Note Fonts, Frosted Glass & E-ink, Built-in Terminal',
    date: '2026-12-17',
    highlights: [
      {
        category: 'A Graph That Moves With You',
        description:
          'Grabbed nodes now follow your cursor instantly, dragging to the edge of the panel scrolls the view instead of stopping, and the nearest node is picked even in crowded areas. Heavily linked notes spread out instead of clumping, and thin links are easier to see.',
      },
      {
        category: 'Fonts for Every Note',
        description:
          'Choose from 22 open-source fonts — serif, sans-serif, monospace, handwriting and display — with the new font button in the note toolbar. Each note remembers its own font (saved as its “font” property), and Settings → General sets the default.',
      },
      {
        category: 'Frosted Glass Appearance',
        description:
          'A new look with a softly blurred gradient behind the side panels, while the note editor stays clear. Pick a gradient preset or your own three colours, and adjust blur, opacity and motion in Settings → General → Appearance.',
      },
      {
        category: 'E-ink Mode',
        description:
          'A paper-and-ink appearance with a digital segment-display font for the interface and headings and a readable monospace for note text. The graph, the startup screen and the terminal all follow it.',
      },
      {
        category: 'Built-in Terminal',
        description:
          'Open a terminal inside Osmium with Ctrl+` or the terminal button in the left ribbon. It always starts in your vault folder, and you can open several tabs.',
      },
      {
        category: 'About Menu & Themed Startup',
        description:
          'The window header now has an About menu with your version, What’s New, documentation and support links. The startup screen uses your current theme and appearance from the very first moment.',
      },
    ],
  },
  {
    version: '0.8.1',
    title: 'Soul Render Studios Publisher Details & Smaller Downloads',
    date: '2026-12-17',
    highlights: [
      {
        category: 'Publisher Details',
        description:
          'Osmium now identifies Soul Render Studios as its publisher — in the installer, in Windows “Apps & features”, in the app’s file properties, and in Linux package information.',
      },
      {
        category: 'Much Smaller Installers',
        description:
          'Each installer now carries only what its own operating system needs, instead of the offline speech engine for every platform and libraries already built into the app. Downloads and installs are faster and use less disk space.',
      },
      {
        category: 'About Osmium',
        description:
          'Settings → General now shows your Osmium version and links to Soul Render Studios and the source code.',
      },
    ],
  },
  {
    version: '0.8.0',
    title: 'Claude Plugin (MCP), Plugins Tab & Security Hardening',
    date: '2026-12-17',
    highlights: [
      {
        category: 'Claude (MCP) Plugin',
        description:
          'Connect Claude Desktop or Claude Code to your vault from Settings → Plugins. Claude can search and read notes, follow links and the graph, create and edit notes, properties, tables, canvases and kanban boards, and open things in the Osmium window — locally, over a private connection.',
      },
      {
        category: 'You Stay in Control',
        description:
          'Choose “Ask me first” to preview every change as a diff and approve or deny it, or let changes apply automatically. Grant read, write, rename/delete and window control separately. Every change is saved to note history as “Claude (MCP)” and can be undone from the activity log.',
      },
      {
        category: 'Security Hardening',
        description:
          'Notes can no longer run scripts when rendered, the app window is sandboxed with a strict content policy, updates must be signed by the Osmium release key, and your identity key is encrypted with your operating system’s keychain.',
      },
      {
        category: 'Now on GitHub',
        description:
          'Osmium is open source under AGPL-3.0 at github.com/Dzolver/Osmium, and updates are delivered from its GitHub Releases.',
      },
    ],
  },
  {
    version: '0.3.0',
    title: 'Scalable Kanban Project Management & GitHub Auto-Updates (Dzolver/Osmium)',
    date: '2026-12-11',
    highlights: [
      {
        category: 'Native Multi-Board Kanban System (.kanban)',
        description:
          'Create multiple Kanban boards as local vault files & tabs—featuring customizable/reorderable columns, animated drag-and-drop card moves, Simple/Detailed card modes, color tags, and cross-board links.',
      },
      {
        category: 'Inline Card Note Creation, Comments & Archive Tab',
        description:
          'Highlight text in a card’s detailed description to spawn and immediately name a new linked note without leaving the board, discuss tasks in per-card comment threads, and archive completed cards into a fast timestamped table.',
      },
      {
        category: 'GitHub-Backed Auto-Updater',
        description:
          'Clients now automatically check https://github.com/Dzolver/Osmium for both GitHub Releases and in-place live-patch updates.',
      },
    ],
  },
  {
    version: '0.2.2',
    title: 'Google-Docs Virtualized Live Sync, Lifecycle Alerts & Session Audit Log',
    date: '2026-12-01',
    highlights: [
      {
        category: 'Live Multi-User Sync & Virtualized MasterDocStore',
        description:
          'Fixed immediate peer disconnect after joining and moved active collaboration onto Master’s virtual in-memory document authority—streaming live edits across open editors, Reading View, Book Mode, and background tabs with zero lost keystrokes.',
      },
      {
        category: 'Sync Start, Stop & Drop Notifications',
        description:
          'Added explicit toast alerts, a clickable live status pill in the titlebar, and offline/connecting/error states on the left overlay SSS controls when a Sync Session starts, stops, or drops.',
      },
      {
        category: 'Persistent Sync & Edit Audit Log',
        description:
          'Every session now writes detailed connection, sync, lock, and attributed edit logs to .osmium/sync-logs/last-session.log, viewable and copyable directly inside the Sync Session modal.',
      },
    ],
  },
  {
    version: '0.2.1',
    title: 'Cross-Platform Linux/macOS Support, Pure-JS Live Patching & SSS Case-Collision Guard',
    date: '2026-12-01',
    highlights: [
      {
        category: 'Linux & macOS Cross-Platform Packaging',
        description:
          'Added Linux (AppImage, .deb, runnable linux-unpacked bundle) and macOS packaging targets, native Linux window frame handling, ARM64/x64 Cloudflare Quick Tunnel support, and multi-platform setup documentation.',
      },
      {
        category: 'Cross-Platform Pure-JS Live Updates',
        description:
          'Replaced platform-specific powershell.exe and unzip CLI calls with built-in AdmZip extraction so in-place live patches apply seamlessly on Linux, macOS, and Windows.',
      },
      {
        category: 'Cross-OS SSS Path Safety',
        description:
          'SyncHostService now blocks case-insensitive path collisions between Linux/macOS peers and Windows NTFS vaults during live Sync Sessions (SSS).',
      },
    ],
  },
  {
    version: '0.2.0',
    title: 'Real-Time Master-Hosted Vault Syncing, Selection Locks & Version History',
    date: '2026-11-30',
    highlights: [
      {
        category: 'Master-Hosted Real-Time Collaboration (SSS)',
        description:
          'Vault creators can start a live encrypted local sync server with one click on Start Sync Session (SSS) in the left overlay—keeping zero local latency for the Master while broadcasting Yjs CRDT edits, live cursors, and file changes over LAN, VPN, or 1-click Cloudflare Internet links.',
      },
      {
        category: 'User Profiles, Edit History & Diff Restore',
        description:
          'Added collaborator profiles (initials, colors, cryptographic identity) plus per-note Version History with author attribution, line diffs, and one-click revision restoration.',
      },
      {
        category: 'Right-Click Selection Locking',
        description:
          'Highlight any text in a note and right-click → Lock Selection to prevent other collaborators from editing those words during the session (with dynamic anchor tracking and Master force-unlock).',
      },
      {
        category: 'Safe Local Copy Choice & Fine-Grained Controls',
        description:
          'Collaborators reconnecting with local edits can choose to either override their local folder with Master’s synced version or branch into a separate folder copy to keep working independently.',
      },
    ],
  },
  {
    version: '0.1.5',
    title: 'Chronological Node Graph Creation Animation',
    date: '2026-11-28',
    highlights: [
      {
        category: 'Creation-Order Graph Timeline Animation',
        description:
          'When opening or replaying the Node Graph, notes and their connecting links now appear sequentially in chronological order of their creation time, with smooth pop-in halos and growing edges.',
      },
    ],
  },
  {
    version: '0.1.4',
    title: 'Fast Local Neural Dictation (Moonshine AI) & Zero-Reinstall Live Updates',
    date: '2026-11-28',
    highlights: [
      {
        category: 'Fast, High-Accuracy Offline Neural Dictation',
        description:
          'Upgraded from legacy Windows SAPI to a bundled offline Moonshine-tiny ONNX neural speech model with live Voice Activity Detection (VAD), delivering ~400ms latency and high-accuracy punctuation.',
      },
      {
        category: 'Zero-Reinstall In-Place Live Updates',
        description:
          'Osmium now supports lightweight live-patch updates (live-patch.json + zip) that update the app in place and restart in ~1 second without running an installer wizard again.',
      },
    ],
  },
  {
    version: '0.1.3',
    title: 'Offline Voice Dictation Fix, Page Breaks & Dual Page Book Mode',
    date: '2026-11-28',
    highlights: [
      {
        category: '100% Offline Local Voice Dictation',
        description:
          'Replaced the broken web fallback with a compiled local Windows Speech Recognition host so voice dictation runs completely offline with zero network dependency.',
      },
      {
        category: 'Page Breaks in Notes',
        description:
          'Insert ---pagebreak--- markers from the editor toolbar or right-click menu, rendered cleanly in Live Preview, Reading View, print exports, and Book Mode.',
      },
      {
        category: 'Dual Page Book Reading Mode',
        description:
          'New two-page open-book reading layout with page spreads, spine divider, page numbers, and Previous/Next spread or keyboard arrow navigation.',
      },
    ],
  },
  {
    version: '0.1.2',
    title: 'Voice Dictation, Smart Context Menu, Draggable Tables & Colored Text',
    date: '2026-11-28',
    highlights: [
      {
        category: 'Voice Dictation Mode',
        description:
          'Dictate notes hands-free using the microphone button in the note toolbar (or Ctrl+Shift+D) with real-time insertion directly at your cursor.',
      },
      {
        category: 'Smart Selection Context Menu',
        description:
          'Select any text and right-click to Fix Grammar, Summarize, apply Bold / Italic / Underline / Colored Text, toggle lists, wrap into 2–3 vertical columns, or create a [[WikiLink]].',
      },
      {
        category: 'Interactive Tables with Drag Operations',
        description:
          'Insert Markdown tables from the toolbar, drag column headers left/right to reorder columns, drag rows up/down to reorder rows, resize columns, and edit cells inline.',
      },
      {
        category: 'Colored Text in Notes',
        description:
          'Color selected phrases using curated low-glare swatches or a custom color picker, rendered cleanly in Live Preview and Reading View.',
      },
      {
        category: 'Post-Update Release Window',
        description:
          "Automatically presents this What's New summary whenever Osmium launches after an update.",
      },
    ],
  },
  {
    version: '0.1.1',
    title: 'Editor Zoom, Graph Hover Previews & Buoyant Settle',
    date: '2026-11-28',
    highlights: [
      {
        category: 'Physical Editor Zoom',
        description:
          'Ctrl+Scroll, Ctrl+=/Ctrl+-, and header zoom controls now scale text smoothly across Live Preview, Source, and Reading modes.',
      },
      {
        category: 'Graph Hover Note Preview & 2s Buoyancy',
        description:
          'Optional floating note preview cards on graph node hover, plus buoyant post-drag node motion that settles cleanly after 2 seconds.',
      },
      {
        category: 'Folder Filters & Theme Presets',
        description:
          'Filter and color graph nodes by folder name with live autocomplete recommendations, plus 7 dark/light theme presets and custom color overrides.',
      },
    ],
  },
];

export function getReleaseNoteForVersion(version: string): ReleaseNoteEntry {
  return CHANGELOG_ENTRIES.find((entry) => entry.version === version) ?? CHANGELOG_ENTRIES[0];
}
