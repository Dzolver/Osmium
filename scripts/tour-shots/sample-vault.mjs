// Writes the small sample world used for the welcome tour's screenshots:
//   node scripts/tour-shots/sample-vault.mjs <dir>
// Everything here is invented for the tour.
import fs from 'node:fs/promises';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: sample-vault.mjs <dir>');

const notes = {
  'Eras/First Age.md': `---\ntags: [era]\nstart: 0\nend: 999\n---\n# First Age\nThe coast before the lanterns.\n`,
  'Eras/Second Age.md': `---\ntags: [era]\nstart: 1000\nend: 1599\n---\n# Second Age\nThe lantern towns rise along the [[Lantern Coast]].\n`,
  'Eras/Third Age.md': `---\ntags: [era]\nstart: 1600\nend: 2100\n---\n# Third Age\nThe guilds and the long peace.\n`,
  'Places/Lantern Coast.md': `# Lantern Coast\n#location #region\n\nA chain of harbours lit every night. Home of [[Saltmere]], [[Brindlehook]] and [[Gullwatch]].\n`,
  'Places/Saltmere.md': `---\nstart: 1020\nlocation: Lantern Coast\n---\n# Saltmere\n#location/harbor #town\n\nThe oldest lantern town, ruled by the [[Tidewardens]].\n\n@@ 1020 | Founded\nFishers settle the bay under [[Maren Vos]].\npopulation:: 800\n\n@@ 1350-03-12 | The harbor burns\nHalf the docks are lost; [[Brindlehook]] takes in the refugees.\npopulation:: 4000\n\n@@ 1720 | The Glass Market opens\nTrade with [[Gullwatch]] doubles.\npopulation:: 9000\n`,
  'Places/Brindlehook.md': `---\nstart: 1180\nlocation: Lantern Coast\n---\n# Brindlehook\n#location/harbor #town\n\nA river port upstream of [[Saltmere]].\n\n@@ 1351 | Refugees arrive\nThe town doubles in a winter.\n`,
  'Places/Gullwatch.md': `---\nstart: 1400\nlocation: Lantern Coast\n---\n# Gullwatch\n#location/fort\n\nA fort on the cliffs, held by the [[Tidewardens]].\n`,
  'Places/The Reach.md': `# The Reach\n#location #region\n#start/First-Age #end/1480\n\nMarshland that the sea took back.\n`,
  'People/Maren Vos.md': `---\nstart: 1002\nend: 1071\n---\n# Maren Vos\n#people #founder\n\nFounder of [[Saltmere]] and first of the [[Tidewardens]].\n\n@@ 1020 | Founds Saltmere\n`,
  'People/Ilse Corran.md': `# Ilse Corran\n#people #tidewarden\n#start/1320 #end/1398\n\nWarden of [[Saltmere]] during the fire. Rebuilt the docks with help from [[Brindlehook]].\n\n@@ 1350-03-12 | Leads the bucket lines\n@@ 1362 | The new docks\n`,
  'People/Tobin Ash.md': `# Tobin Ash\n#people #merchant\n#start/1690 #end/1761\n\nOpened the Glass Market in [[Saltmere]]; traded with [[Gullwatch]].\n`,
  'People/Sela Marr.md': `# Sela Marr\n#people #captain\n#start/1405\n\nFirst captain of [[Gullwatch]].\n`,
  'Groups/Tidewardens.md': `---\nstart: 1015\n---\n# Tidewardens\n#group #order\n\nThe order that keeps the lanterns lit. Founded by [[Maren Vos]]; later led by [[Ilse Corran]].\n\n@@ 1015 | The first oath\n@@ 1600 | The Charter of the Coast\n`,
  'Groups/Glassmakers Guild.md': `# Glassmakers Guild\n#group #guild\n#start/Third-Age\n\nMade the lantern glass. Partners of [[Tobin Ash]].\n`,
  'Events/The Great Fire.md': `# The Great Fire\n#event\n\nThe fire that burned [[Saltmere]] harbour. See [[Ilse Corran]].\n\n@@ 1350-03-12 | The harbor burns\n`,
  'Welcome.md': `# Welcome to the Lantern Coast\n\nA small sample world. Start with [[Lantern Coast]], then open Chronology to see it over time.\n\n#guide\n`,
};

for (const [rel, body] of Object.entries(notes)) {
  const p = path.join(dir, rel);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, body);
}
await fs.mkdir(path.join(dir, '.osmium'), { recursive: true });
await fs.writeFile(
  path.join(dir, '.osmium', 'config.json'),
  JSON.stringify({
    chronology: { calendar: { monthsPerYear: 12, daysPerMonth: 30 } },
    graph: {
      groups: [
        { id: 'places', query: 'tag:#location', color: '#4fb6a8', enabled: true },
        { id: 'people', query: 'tag:#people', color: '#e0a050', enabled: true },
        { id: 'groups', query: 'tag:#group', color: '#8f7ae6', enabled: true },
      ],
    },
  })
);
