/**
 * The welcome tour (0.13.2): what a first-time user needs to run Osmium, Chronology and Strata.
 * Each step has a real screenshot (tour/shots, made by scripts/tour-shots) and a few short lines.
 * Code-like text in `body` is written between backticks and shown as code.
 */
export type TourAction = 'palette' | 'chronology' | 'strata' | 'graph';

export interface TourStep {
  id: string;
  title: string;
  body: string[];
  shot: string;
  action?: { label: string; run: TourAction };
}

const shot = (name: string) => new URL(`./shots/${name}.webp`, import.meta.url).href;

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to Osmium',
    body: [
      'Your vault is a folder of Markdown notes on your computer. Everything you write stays there, as plain text.',
      'This tour takes about two minutes. You can replay it any time from About ▸ Take the tour.',
    ],
    shot: shot('welcome'),
  },
  {
    id: 'links',
    title: 'Link your notes',
    body: [
      'Type `[[` and pick a note to link it. Every link also shows up as a backlink on the other note.',
      'The graph (`Ctrl+G`) shows how everything connects. Well-linked notes are bigger.',
    ],
    shot: shot('graph'),
    action: { label: 'Open the graph', run: 'graph' },
  },
  {
    id: 'templates',
    title: 'Start from a template',
    body: [
      'Press `Ctrl+N` for a new note. Start blank, or from a Profile, Design Document, Literature Event, Coding Specification or Light Novel Chapter.',
      'A template is only a starting point: change or delete anything in it.',
    ],
    shot: shot('templates'),
  },
  {
    id: 'tags',
    title: 'Fill in tags like a form',
    body: [
      'The Details form at the top of each note holds its tags, location, group and dates. Start typing and pick from what you already use, or press Enter to add something new.',
      'Click a tag to see every note that has it. Typing `#tag` in the text still works too.',
    ],
    shot: shot('tags'),
  },
  {
    id: 'palette',
    title: 'Every command, one shortcut',
    body: [
      'Press `Ctrl+P` (⌘P on a Mac) and type what you want to do. The shortcut for each command is shown on the right, so you learn them as you go.',
    ],
    shot: shot('palette'),
    action: { label: 'Try the command palette', run: 'palette' },
  },
  {
    id: 'writing',
    title: 'Lists, checkboxes and your voice',
    body: [
      'Type `1. ` for a numbered list: Enter continues it and Tab nests an item. Type `[] ` for a checkbox you can click.',
      'Press Dictate to speak instead of typing. It works offline; more languages, fonts for each kind of text and margins are in Settings, under Notes.',
    ],
    shot: shot('writing'),
  },
  {
    id: 'workspace',
    title: 'Make it comfortable',
    body: [
      'Hold `Ctrl` and scroll over a sidebar or toolbar to resize the interface, or press `Ctrl++` and `Ctrl+-`. Over a note, the same scroll changes only the note text.',
      'The terminal (`Ctrl+backtick`) opens beside your notes. Drag its top bar to move it below or to the other side. Color-blind friendly themes are in Settings.',
    ],
    shot: shot('workspace'),
  },
  {
    id: 'timeline',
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
    title: 'Give a note a lifespan',
    body: [
      'Fill in Starts and Ends in the Details form. A date can be a year, `1350-03`, `1350-03-12` or the name of an era.',
      'You can also write them in the text as `#start/1350` and `#end/Second-Age`, with dashes for spaces.',
    ],
    shot: shot('lifespan'),
  },
  {
    id: 'milestones',
    title: 'Add milestones with @@',
    body: [
      'A line that starts with `@@` is a milestone: `@@ 1350-03-12 | The harbor burns`. The text under it belongs to it.',
      'Type `@@` (or use the flag button) to pick the date. Milestones show as cards; drag them to reorder.',
    ],
    shot: shot('milestones'),
  },
  {
    id: 'gaps',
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
    title: 'Shape the city',
    body: [
      'The controls panel on the right sets name size, how much links widen buildings, and which eras to show.',
      'Right-click a building to add or edit a milestone at that height, or the ground to put a new note there.',
    ],
    shot: shot('strata-controls'),
  },
  {
    id: 'sss',
    title: 'Write together, live',
    body: [
      'Press Share live at the top right to start a live session and send the invite link. You approve who joins and choose who can edit.',
      'Edits to notes are live; new files, renames and deletions wait for your approval.',
    ],
    shot: shot('sss'),
  },
  {
    id: 'done',
    title: 'You are all set',
    body: [
      'Press `Ctrl+P` whenever you are looking for something to do.',
      'Click the vault’s name at the top left to see your notes as a city of points, and to switch vaults.',
      'Replay this tour from About ▸ Take the tour, or from the command palette.',
    ],
    shot: shot('welcome'),
  },
];
