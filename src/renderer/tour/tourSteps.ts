/**
 * The welcome tour (0.13.2, larger in 0.31): what a first-time user needs to run Nebulore.
 * Each step has a real screenshot (tour/shots, made by scripts/tour-shots) and a few short lines.
 * Code-like text in `body` is written between backticks and shown as code.
 */
export type TourAction = 'palette' | 'chronology' | 'strata' | 'graph' | 'sheet' | 'map' | 'gallery' | 'books';
/** The parts of the tour, which can be opened one by one. */
export const TOUR_PARTS = ['Notes', 'Books', 'Sheets', 'Maps', 'Time', 'Together'] as const;
/** The tour of a new world-building vault (0.34). */
export const WORLD_PARTS = ['Your world', 'Its time'] as const;
export type TourPart = (typeof TOUR_PARTS)[number] | (typeof WORLD_PARTS)[number];

export interface TourStep {
  id: string;
  part: TourPart;
  title: string;
  body: string[];
  shot: string;
  /** More pictures of the same step, which fade into each other. */
  more?: string[];
  action?: { label: string; run: TourAction };
}

const shot = (name: string) => new URL(`./shots/${name}.webp`, import.meta.url).href;

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    part: 'Notes',
    title: 'Welcome to Nebulore',
    body: [
      'Your vault is a folder of Markdown notes on your computer. Everything you write stays there, as plain text.',
      'This tour takes about five minutes. Use the parts below to jump ahead, and replay it any time from About ▸ Take the tour.',
    ],
    shot: shot('welcome'),
  },
  {
    id: 'links',
    part: 'Notes',
    title: 'Link your notes',
    body: [
      'Type `[[` and pick a note to link it. Every link also shows up as a backlink on the other note.',
      'The graph (`Ctrl+G`) shows how everything connects. Well-linked notes are bigger.',
    ],
    shot: shot('graph'),
    action: { label: 'Open the graph', run: 'graph' },
  },
  {
    id: 'split',
    part: 'Notes',
    title: 'See two things at once',
    body: [
      'Drag a tab to the edge of a view to put it beside or below what is there. `Ctrl+\\` does it for the open tab.',
      'It works for everything that has a tab: notes, moodboards, sheets, maps and the graph. Drag the line between two views to change their size.',
    ],
    shot: shot('split'),
  },
  {
    id: 'templates',
    part: 'Notes',
    title: 'Start from a template',
    body: [
      'Press `Ctrl+N` for a new note. Start blank, or from a Profile, Design Document, Literature Event, Coding Specification or Light Novel Chapter.',
      'A template is only a starting point: change or delete anything in it.',
    ],
    shot: shot('templates'),
  },
  {
    id: 'tags',
    part: 'Notes',
    title: 'Fill in tags like a form',
    body: [
      'The Details form at the top of each note holds its tags, location, group and dates. Start typing and pick from what you already use, or press Enter to add something new.',
      'Click a tag to see every note that has it. Typing `#tag` in the text still works too.',
    ],
    shot: shot('tags'),
  },
  {
    id: 'palette',
    part: 'Notes',
    title: 'Every command, one shortcut',
    body: [
      'Press `Ctrl+P` (⌘P on a Mac) and type what you want to do. The shortcut for each command is shown on the right, so you learn them as you go.',
    ],
    shot: shot('palette'),
    action: { label: 'Try the command palette', run: 'palette' },
  },
  {
    id: 'writing',
    part: 'Notes',
    title: 'Lists, checkboxes and your voice',
    body: [
      'Type `1. ` for a numbered list: Enter continues it and Tab nests an item. Type `[] ` for a checkbox you can click.',
      'Press Dictate to speak instead of typing. It works offline; more languages, fonts for each kind of text and margins are in Settings, under Notes.',
    ],
    shot: shot('writing'),
  },
  {
    id: 'export',
    part: 'Notes',
    title: 'Export a note or a whole book',
    body: [
      'Open the ⋯ menu of a note and choose Export, or right-click a folder in the file list. You get a PDF, a Word document, an EPUB or a web page.',
      'Pick a look (document, novel or manuscript), and drag the notes into the order you want. The pages beside the settings show how it will look; type a page number to jump there.',
    ],
    shot: shot('export'),
  },
  {
    id: 'workspace',
    part: 'Notes',
    title: 'Make it comfortable',
    body: [
      'Hold `Ctrl` and scroll over a sidebar or toolbar to resize the interface, or press `Ctrl++` and `Ctrl+-`. Over a note, the same scroll changes only the note text.',
      'The terminal (`Ctrl+backtick`) opens beside your notes. Drag its top bar to move it below or to the other side. Color-blind friendly themes are in Settings.',
    ],
    shot: shot('workspace'),
  },
  {
    id: 'books',
    part: 'Books',
    title: 'Your books on a shelf',
    body: [
      'Press Books on the left and start one. Give it a cover, a shelf and a goal in words; the line below shows how far you are.',
      'A book is a folder of notes, one for each chapter. Export makes a PDF, a Word document or an EPUB of it.',
    ],
    shot: shot('books'),
    action: { label: 'Open the bookshelf', run: 'books' },
  },
  {
    id: 'book-write',
    part: 'Books',
    title: 'Write, with your notes beside you',
    body: [
      'Press `Enter` for a paragraph, twice for a new scene, three times for a new chapter. Chapters are numbered for you.',
      'Write the name of a note, and Reference on the right shows that note and what it is connected to. Hide the panels to see only the page.',
      'A full page goes on with the next one. The Page button sets the paper (A5, A4 or any size), margins, line spacing and text size of the book.',
    ],
    shot: shot('book-write'),
  },
  {
    id: 'sheets',
    part: 'Sheets',
    title: 'Work with spreadsheets',
    body: [
      'Put an `.xlsx` or `.csv` file in your vault and open it, or press + ▸ New sheet. Formulas, colors, filters and several tabs work, and the file stays an ordinary spreadsheet that Excel and Google Sheets can open.',
      'You can also copy cells from Google Sheets or Excel and paste them into a note, as a sheet or as a table.',
    ],
    shot: shot('sheet'),
    action: { label: 'Make a sheet', run: 'sheet' },
  },
  {
    id: 'sheet-note',
    part: 'Sheets',
    title: 'Show a sheet in a note',
    body: [
      'Drag a sheet from the file list into a note, or write `[[Harvest.xlsx]]` on a line of its own.',
      'Drag inside it to move, and point at it to search. The pin makes the part you see the one the note always starts with.',
    ],
    shot: shot('sheet-note'),
  },
  {
    id: 'maps',
    part: 'Maps',
    title: 'Draw your world',
    body: [
      'Press + ▸ New map. Choose a world, a region or a town, what is there at the start and the paper it is drawn on.',
      'The tools are at the bottom. Throw marbles to raise land, or brush it, then paint woods, deserts and snow.',
    ],
    shot: shot('map-new'),
    action: { label: 'Make a map', run: 'map' },
  },
  {
    id: 'map-terrain',
    part: 'Maps',
    title: 'Shape mountains, rivers and towns',
    body: [
      'Terrain raises hills, mountains and plateaus and digs valleys. Rivers find their own way down; Water adds lakes, swamps and springs.',
      'Roads finds a way between two points and tells you how long it takes. Stamps has houses, whole towns, a compass and scales in km.',
    ],
    shot: shot('map-terrain'),
  },
  {
    id: 'map-text',
    part: 'Maps',
    title: 'Write on the map',
    body: [
      'Under Text, click the map and type. Pick a style for kingdoms, seas or landmarks, then change font, color, outline and opacity.',
      'The handles scale the text, turn it and arch it. Hold `Shift` for even steps.',
    ],
    shot: shot('map-text'),
  },
  {
    id: 'map-time',
    part: 'Maps',
    title: 'Let the years pass',
    body: [
      'The clock at the top opens the time scale. Pick a year and change the map: borders, places, roads and land count from that year on.',
      'Press play to watch your world change. With Always, a change counts for all years.',
    ],
    shot: shot('map-time-1'),
    more: [shot('map-time-2'), shot('map-time-3')],
  },
  {
    id: 'map-notes',
    part: 'Maps',
    title: 'Put your notes on the map',
    body: [
      'Under Notes, find a note and click where it belongs. It gets a location tag by itself, such as `location/World/Kingdom/Town`.',
      'Draw roughly around kingdoms and forests: borders follow the coast and stop at their neighbors. Hold Alt over a border to add land (left button) or take it away (right button). Notes on open land inside a border get its name.',
    ],
    shot: shot('map-notes'),
  },
  {
    id: 'map-travel',
    part: 'Maps',
    title: 'Find places and travel',
    body: [
      'The field at the top left finds notes, places and borders on every map and takes you there.',
      'Under Places, link a town map to its place in the world. Click the place to travel into it; the names at the top lead back.',
    ],
    shot: shot('map-travel'),
  },
  {
    id: 'map-note',
    part: 'Maps',
    title: 'Maps in notes and in the gallery',
    body: [
      'Every map has a note that describes it. Write `[[World.osmap]]` on a line of its own to show the map in any note: drag it, zoom in and search it there.',
      'In the gallery, press Maps to add one. Click it to read its note, double-click to open the map.',
    ],
    shot: shot('map-note'),
    action: { label: 'Open the gallery', run: 'gallery' },
  },
  {
    id: 'timeline',
    part: 'Time',
    title: 'Set up your timeline',
    body: [
      'Open Chronology (`Ctrl+Shift+Y`) and press Timeline setup: pick your calendar, then add eras such as First Age and Second Age.',
      'Each era is a note tagged `#era` with a `start:` and an `end:`. Years start at 0.',
    ],
    shot: shot('timeline'),
    action: { label: 'Open Chronology', run: 'chronology' },
  },
  {
    id: 'lifespan',
    part: 'Time',
    title: 'Give a note a lifespan',
    body: [
      'Fill in Starts and Ends in the Details form. A date can be a year, `1350-03`, `1350-03-12` or the name of an era.',
      'You can also write them in the text as `#start/1350` and `#end/Second-Age`, with dashes for spaces.',
    ],
    shot: shot('lifespan'),
  },
  {
    id: 'milestones',
    part: 'Time',
    title: 'Add milestones with @@',
    body: [
      'A line that starts with `@@` is a milestone: `@@ 1350-03-12 | The harbor burns`. The text under it belongs to it.',
      'Type `@@` (or use the flag button) to pick the date. Milestones show as cards; drag them to reorder.',
    ],
    shot: shot('milestones'),
  },
  {
    id: 'gaps',
    part: 'Time',
    title: 'See what is missing',
    body: [
      'The Chronology list shows every note across the eras: filled where you wrote something, hollow where it lives but nothing is written yet.',
      'Filter it, or ask "gaps only" to find what to write next.',
    ],
    shot: shot('chronology'),
    action: { label: 'Open Chronology', run: 'chronology' },
  },
  {
    id: 'strata',
    part: 'Time',
    title: 'Walk through it as a city',
    body: [
      'Switch Chronology to Strata: every dated note is a building where the graph puts it. Height is time and each era is a floor.',
      'Solid floors have milestones, see-through floors are gaps. Hover to see the date and milestone; double-click to open the note there.',
    ],
    shot: shot('strata'),
    action: { label: 'Open Strata', run: 'strata' },
  },
  {
    id: 'strata-controls',
    part: 'Time',
    title: 'Shape the city',
    body: [
      'The controls panel on the right sets name size, how much links widen buildings, and which eras to show.',
      'Right-click a building to add or edit a milestone at that height, or the ground to put a new note there.',
    ],
    shot: shot('strata-controls'),
  },
  {
    id: 'sss',
    part: 'Together',
    title: 'Write together, live',
    body: [
      'Press Share live at the top right to start a live session and send the invite link. You approve who joins and choose who can edit.',
      'Edits to notes are live; new files, renames and deletions wait for your approval.',
    ],
    shot: shot('sss'),
  },
  {
    id: 'done',
    part: 'Together',
    title: 'You are all set',
    body: [
      'Press `Ctrl+P` whenever you are looking for something to do.',
      'Click the vault’s name at the top left to see your notes as a city of points, and to switch vaults.',
      'Replay this tour from About ▸ Take the tour, or from the command palette.',
    ],
    shot: shot('welcome'),
  },
];

export const WORLD_STEPS: TourStep[] = [
  {
    id: 'world',
    part: 'Your world',
    title: 'Welcome to your world',
    body: [
      'This short tour shows how to draw maps, get more stamps, and give your world a history.',
      'Every note is a plain text file in the folder you chose. Come back to this tour any time: press `Ctrl+P` and type “tour”.',
    ],
    shot: shot('map-text'),
  },
  {
    id: 'world-map',
    part: 'Your world',
    title: 'Throw marbles, get land',
    body: [
      'Start a map and throw a handful of marbles: where they roll, islands and continents rise, with mountains and rivers.',
      'Then shape it with the tools at the bottom: Land, Terrain, Water, Paint, Roads and Borders.',
    ],
    shot: shot('map-new'),
    more: [shot('map-terrain')],
    action: { label: 'Make a map', run: 'map' },
  },
  {
    id: 'world-packs',
    part: 'Your world',
    title: 'More stamps, for free',
    body: [
      'Pick Stamps under the map, then Get more stamps. Each pack is one small download and works in every vault.',
      'There are castles, ships, ruins, wizards, trains, skyscrapers and more. Your own pictures work too. Village, Town and City put down a whole settlement at once.',
    ],
    shot: shot('map-packs'),
  },
  {
    id: 'world-style',
    part: 'Your world',
    title: 'Give the map a style',
    body: [
      'Map settings, at the top right of a map, has eight styles: from an old brown map to a painted world, a dark realm or glowing lines.',
      'Only the look changes. Try them all, and go back whenever you like.',
    ],
    shot: shot('map-style'),
  },
  {
    id: 'world-lists',
    part: 'Your world',
    title: 'Lists that build themselves',
    body: [
      'Press the List button above a note and say what belongs in it, such as every living member of a guild. New notes join by themselves.',
      'With a year chosen on the map, the list shows who was alive then.',
    ],
    shot: shot('list'),
  },
  {
    id: 'world-notes',
    part: 'Your world',
    title: 'Notes live on the map',
    body: [
      'Drag a note onto the map. It gets its location by itself, down to the kingdom and the town.',
      'A place can lead to another map: from the world into a city, and from there into a tavern.',
    ],
    shot: shot('map-notes'),
    more: [shot('map-travel')],
  },
  {
    id: 'world-family',
    part: 'Your world',
    title: 'Draw the family tree',
    body: [
      'On a moodboard, press `P` for a person. The dots around them add a parent, a partner or a child, and the tree arranges itself.',
      'People can be notes: their name, dates and picture show on the card. Nebulore can also build a tree from `parents` and `partner` in your notes.',
    ],
    shot: shot('family'),
  },
  {
    id: 'world-paper',
    part: 'Your world',
    title: 'Write it on old paper',
    body: [
      'The feather above a note gives that note its own paper, ink and quill: a letter, a treaty, a page from a journal.',
      'Moodboards have the same under Paper. Press `Q` on a board to draw on it by hand.',
    ],
    shot: shot('paper'),
    more: [shot('paper-board')],
  },
  {
    id: 'world-eras',
    part: 'Its time',
    title: 'Give it a history',
    body: [
      'Chronology holds your calendar and your eras. Notes get a start and an end, and milestones such as `@@ 1350 | The Great Fire`.',
      'It shows which eras have stories, and where nothing is written yet.',
    ],
    shot: shot('chronology'),
    action: { label: 'Set up the timeline', run: 'chronology' },
  },
  {
    id: 'world-strata',
    part: 'Its time',
    title: 'See history as a city',
    body: ['Strata turns your notes into buildings. Height is time: the older a note, the deeper its foundation.', 'Point at a building to see what happened there, and add milestones where you click.'],
    shot: shot('strata'),
    action: { label: 'Open Strata', run: 'strata' },
  },
  {
    id: 'world-time',
    part: 'Its time',
    title: 'Let the years pass',
    body: [
      'The clock on a map opens the time scale. Pick a year, and what you change counts from then on. People appear when they are born and leave when they die.',
      'The year is the same on all maps, in Strata and in Chronology.',
    ],
    shot: shot('map-time-1'),
    more: [shot('map-time-2'), shot('map-time-3')],
  },
];
