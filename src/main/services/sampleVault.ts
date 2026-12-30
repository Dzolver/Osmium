import fs from 'node:fs/promises';
import path from 'node:path';
import { serializeCanvas } from '../../shared/canvas/canvasDoc';
import { kinEdge, layoutFamily, newPerson } from '../../shared/canvas/family';
import type { CanvasDocument, CanvasEdge, CanvasNode } from '../../shared/types';
import { sampleMaps } from './sampleMaps';

const CREST_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220" width="320" height="220">
  <rect width="320" height="220" rx="12" fill="#1B1E24" stroke="#2E3440" stroke-width="2"/>
  <circle cx="160" cy="96" r="56" fill="none" stroke="#5E9EA0" stroke-width="2" stroke-dasharray="6 4"/>
  <polygon points="160,44 196,112 160,148 124,112" fill="#232730" stroke="#C49A6C" stroke-width="2"/>
  <circle cx="160" cy="96" r="14" fill="#5E9EA0" fill-opacity="0.35" stroke="#C8CDD6" stroke-width="1.5"/>
  <text x="160" y="185" text-anchor="middle" fill="#8B92A0" font-family="Georgia, serif" font-size="14" letter-spacing="2">AETHELGARD ARCHIVE</text>
</svg>
`;

const MAP_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260" width="420" height="260">
  <rect width="420" height="260" rx="10" fill="#181A1F" stroke="#2E3440" stroke-width="2"/>
  <path d="M40 200 Q110 130 185 155 T340 85" fill="none" stroke="#5E9EA0" stroke-width="2.5" stroke-dasharray="5 4"/>
  <path d="M90 60 Q175 110 245 95 T375 180" fill="none" stroke="#6B8CAE" stroke-width="1.8"/>
  <circle cx="105" cy="145" r="7" fill="#7A9E7E"/>
  <text x="118" y="149" fill="#C8CDD6" font-family="sans-serif" font-size="12">Ashen Bastion</text>
  <circle cx="245" cy="110" r="7" fill="#C49A6C"/>
  <text x="258" y="114" fill="#C8CDD6" font-family="sans-serif" font-size="12">Virelia Spire</text>
  <circle cx="325" cy="175" r="6" fill="#967BB6"/>
  <text x="255" y="198" fill="#8B92A0" font-family="sans-serif" font-size="11">Rift of Cinders</text>
  <text x="20" y="28" fill="#8B92A0" font-family="monospace" font-size="11">SECTOR CHART // NORTHERN REACH</text>
</svg>
`;

const SAMPLE_NOTES: Record<string, string> = {
  '00 - Overview/Aethelgard Index.md': `---
type: overview
region: Northern Reach
status: active
tags:
  - lore/chronicle
  - world/hub
---
# Aethelgard Archive

Welcome to the **Aethelgard Archive**, a local-first world-building vault.

This chronicle tracks the fragile truce following the [[Glass Eclipse]] across the [[Northern Reach]].

## Key Pillars
- **Factions:** [[Iron Lantern Guild]] and the [[Order of Vellum]]
- **Major Figures:** [[Lyra Vance]], [[Archivist Corvus]]
- **Strongholds:** [[Ashen Bastion]], [[Virelia Spire]]
- **Rumored Places:** [[Sunken Citadel]] *(unresolved — click to create!)*

![[Aethelgard-Crest.svg]]

\`\`\`list
title: Who is who
from: #character
group by: faction
show: role, life
as: cards
\`\`\`

> [!note] Explorer Tip
> Open the **Graph View** or **Northern Reach Moodboard** to inspect relationships across characters, locations, and factions.
> Open the map **Aethelgard** and click **Virelia Spire** to travel into the town.
> Press the clock on the map, then play, to watch 1,200 years pass.
`,

  '01 - Characters/Lyra Vance.md': `---
start: 1152
type: character
faction: Iron Lantern Guild
role: Commander
region: Ashen Bastion
status: alive
aliases:
  - Lantern Warden
  - Lady Vance
tags:
  - character
  - world/faction/lantern
---
# Lyra Vance

Former cartographer turned commander of the [[Iron Lantern Guild]] stationed at [[Ashen Bastion]].

## Background
During the [[Glass Eclipse]], Lyra recovered an intact shard of [[Aether Quartz]] from the [[Rift of Cinders]]. She maintains an uneasy correspondence with [[Archivist Corvus]] at [[Virelia Spire]].

## Relationships
- Reports to the council of [[Iron Lantern Guild#Command Structure]]
- Investigates sightings near the [[Sunken Citadel]]

#character/protagonist #lore/eclipse
`,

  '01 - Characters/Archivist Corvus.md': `---
start: 1118
type: character
faction: Order of Vellum
role: Archivist
region: Virelia Spire
status: alive
aliases:
  - Keeper Corvus
tags:
  - character
  - world/faction/vellum
---
# Archivist Corvus

Senior cataloger of forbidden celestial charts inside [[Virelia Spire]].

Corvus suspects the [[Glass Eclipse]] was not a natural alignment, and quietly shares encrypted folios with [[Lyra Vance|Lantern Warden]].

## Obsessions
- Mapping the resonance lines of [[Aether Quartz]]
- Tracing survivors from the [[Sunken Citadel]]

#character/scholar
`,

  '01 - Characters/Bram Oster.md': `---
start: 1129
type: character
faction: Iron Lantern Guild
role: Quartermaster
region: Ashen Bastion
status: alive
tags:
  - character
---
# Bram Oster

Counts every lamp in [[Ashen Bastion]] twice, and the [[Aether Quartz]] in them three times.
`,

  '01 - Characters/Ysolde Marsh.md': `---
start: 1160
type: character
faction: Iron Lantern Guild
role: Pathfinder
region: Northern Reach
status: alive
tags:
  - character
---
# Ysolde Marsh

The only one who has crossed the [[Rift of Cinders]] and come back the same way.
`,

  '01 - Characters/Halden Rusk.md': `---
start: 1098
end: 1161
type: character
faction: Iron Lantern Guild
role: Commander
region: Ashen Bastion
status: dead
tags:
  - character
---
# Halden Rusk

Led the [[Iron Lantern Guild]] before [[Lyra Vance]]. He is buried under the north tower, as he asked.
`,

  '02 - Factions/Iron Lantern Guild.md': `---
start: 655
type: faction
region: Ashen Bastion
status: active
tags:
  - faction
  - world/faction/lantern
---
# Iron Lantern Guild

A chartered expeditionary order guarding the frontier passes of the [[Northern Reach]].

## Command Structure
1. **Warden-Commander:** [[Lyra Vance]]
2. **Quartermaster:** Oversees [[Aether Quartz]] lantern reserves.

## Members
This list builds itself: everyone alive whose details name this guild. Press the clock on a map and choose an earlier year, and it follows.

\`\`\`list
title: Living members
where: member of [[this]]
where: alive
sort: start
show: role, age
as: table
\`\`\`

## Rivalries
Frequently clashes with the [[Order of Vellum]] over excavation rights near the [[Rift of Cinders]].
`,

  '02 - Factions/Order of Vellum.md': `---
start: 420
type: faction
region: Virelia Spire
status: active
tags:
  - faction
  - world/faction/vellum
---
# Order of Vellum

Monastic historians preserving pre-eclipse manuscripts in [[Virelia Spire]]. Led in the field by [[Archivist Corvus]].

They seek to seal [[Aether Quartz]] veins rather than burn them as fuel, putting them at odds with the [[Iron Lantern Guild]].
`,

  '03 - Locations/Northern Reach.md': `---
type: region
status: active
tags:
  - location
  - world/geography
---
# Northern Reach

Cold highland marches stretching between [[Ashen Bastion]] and [[Virelia Spire]], scarred by the [[Rift of Cinders]].

![[Northern-Reach-Chart.svg]]
`,

  '03 - Locations/Ashen Bastion.md': `---
start: 640
type: location
region: Northern Reach
status: fortified
tags:
  - location
  - world/settlement
---
# Ashen Bastion

Basalt fortress anchoring the western ridge of the [[Northern Reach]]. Serves as headquarters for the [[Iron Lantern Guild]] and [[Lyra Vance]].

Notice how Lyra Vance or Order of Vellum might also appear as plain text in field logs—check the **Unlinked Mentions** panel on notes to link them in one click.
`,

  '03 - Locations/Virelia Spire.md': `---
start: 310
type: location
region: Northern Reach
status: active
tags:
  - location
  - world/settlement
---
# Virelia Spire

An obsidian library-tower overlooking the eastern cliffs of the [[Northern Reach]], home to the [[Order of Vellum]] and [[Archivist Corvus]].
`,

  '03 - Locations/Rift of Cinders.md': `---
start: 871
type: location
region: Northern Reach
status: hazardous
tags:
  - location
  - lore/anomaly
---
# Rift of Cinders

A fractured canyon formed during the [[Glass Eclipse]] where raw [[Aether Quartz]] crystals still hum beneath volcanic ash.
`,

  '04 - Lore & Magic/Glass Eclipse.md': `---
start: 871
end: 871
type: event
era: Third Cycle
tags:
  - event
  - lore
  - lore/eclipse
---
# Glass Eclipse

The cataclysmic twilight that shattered the northern observatory and split open the [[Rift of Cinders]].

Both [[Lyra Vance]] and [[Archivist Corvus]] believe the eclipse left echoes inside [[Aether Quartz]] deposits.
`,

  '07 - Eras/First Cycle.md': `---
start: 0
end: 399
tags:
  - era
---
# First Cycle

The first towns light their lamps. [[Virelia Spire]] is raised over the eastern cliffs.
`,

  '07 - Eras/Second Cycle.md': `---
start: 400
end: 799
tags:
  - era
---
# Second Cycle

Three realms share the world. The [[Northern Reach]] fortifies its passes with the [[Ashen Bastion]].
`,

  '07 - Eras/Third Cycle.md': `---
start: 800
end: 1200
tags:
  - era
---
# Third Cycle

The [[Glass Eclipse]] of 871 splits open the [[Rift of Cinders]] and drowns the [[Sunken Citadel]]. The old realms fall apart.
`,

  '04 - Lore & Magic/Aether Quartz.md': `---
type: artifact
tags:
  - lore
  - magic/mineral
---
# Aether Quartz

Translucent slate-blue mineral mined around the [[Rift of Cinders]]. Used by the [[Iron Lantern Guild]] to ward off mist, and studied by the [[Order of Vellum]].
`,

  '04 - Lore & Magic/Field Journal Draft.md': `---
type: note
status: draft
paper: old
quill: letter
tags:
  - lore/fragment
---
# Field Journal Draft

*Written on old paper, with a quill. The feather above a note changes both, for that note alone.*

Unconnected scratchpad note (orphan in the graph until linked!).

Mentions Keeper Corvus and Ashen Bastion in plain prose so you can test **Unlinked Mentions** detection.
`,
};

/** The Vances, down to Lyra (0.35). */
function sampleFamily(): CanvasDocument {
  const doc: CanvasDocument = { nodes: [], edges: [] };
  let n = 0;
  const who = (text: string, color?: string, more: Partial<CanvasNode> = {}) => {
    const p = newPerson(`vance${doc.nodes.length}`, doc.nodes.length * 240, 0, { text, ...(color ? { color } : {}), ...more });
    doc.nodes.push(p);
    return p.id;
  };
  const kin = (k: 'partner' | 'child', a: string, b: string, more: Partial<CanvasEdge> = {}) => doc.edges.push({ ...kinEdge(`kin${n++}`, k, a, b), ...more });
  const couple = (a: string, b: string, children: string[], more?: Partial<CanvasEdge>) => {
    kin('partner', a, b, more);
    for (const c of children) kin('child', a, c), kin('child', b, c);
  };
  const [osric, maelin] = [who('Osric Vance\n1041 – 1098', 'amber'), who('Maelin Thorne\n1046 – 1111')];
  const [edda, corin, tamsin] = [who('Edda Vance\n1068 – 1131', 'amber'), who('Corin Vance\n1071 – 1119', 'amber'), who('Tamsin Vance\n1077 – 1140', 'amber')];
  const [ilse, bram] = [who('Ilse of Calford\n1074 – 1138'), who('Bram Hollis\n1070 – 1129')];
  const [seren, aldous, wyn] = [who('Seren Vance\n1099 – 1171', 'amber'), who('Aldous Vance\n1103 –', 'amber'), who('Wyn Hollis\n1101 – 1166')];
  const [dain, mira] = [who('Dain Orrel\n1095 – 1158'), who('Mira Sorn\n1108 – 1190')];
  const [teodor, junia, rook] = [who('Teodor Vance\n1126 – 1185', 'amber'), who('Junia Orrel\n1128 –'), who('Rook\n1131 –')];
  const hale = who('Hale Ashdown\n1130 –');
  const [lyra, nessa] = [who('', 'teal', { type: 'file', file: '01 - Characters/Lyra Vance.md', text: undefined }), who('Nessa Vance\n1156 –', 'teal')];
  couple(osric, maelin, [edda, corin, tamsin]);
  couple(corin, ilse, [seren, aldous]);
  couple(tamsin, bram, [wyn]);
  couple(seren, dain, [junia]);
  couple(aldous, mira, [teodor]);
  kin('child', aldous, rook, { dash: true });
  kin('child', mira, rook, { dash: true });
  couple(teodor, hale, [lyra, nessa], { label: '1150' });
  void edda;
  return layoutFamily(doc, osric);
}

const SAMPLE_CANVAS: CanvasDocument = {
  nodes: [
    {
      id: 'node-crest',
      type: 'image',
      x: 40,
      y: 40,
      width: 280,
      height: 210,
      file: 'Assets/Aethelgard-Crest.svg',
      color: 'teal',
    },
    {
      id: 'node-lyra',
      type: 'file',
      x: 380,
      y: 40,
      width: 280,
      height: 170,
      file: '01 - Characters/Lyra Vance.md',
      color: 'teal',
    },
    {
      id: 'node-corvus',
      type: 'file',
      x: 380,
      y: 260,
      width: 280,
      height: 170,
      file: '01 - Characters/Archivist Corvus.md',
      color: 'plum',
    },
    {
      id: 'node-theme',
      type: 'text',
      x: 40,
      y: 290,
      width: 280,
      height: 140,
      color: 'amber',
      text: '## Visual Tone\n- Muted basalt & fog\n- Pale teal lantern glow\n- Aged vellum ink & charcoal',
    },
    {
      id: 'node-map',
      type: 'image',
      x: 720,
      y: 90,
      width: 340,
      height: 230,
      file: 'Assets/Northern-Reach-Chart.svg',
      color: 'blue',
    },
  ],
  edges: [
    {
      id: 'edge-1',
      fromNode: 'node-lyra',
      fromSide: 'bottom',
      toNode: 'node-corvus',
      toSide: 'top',
      fromEnd: 'none',
      toEnd: 'arrow',
      label: 'encrypted letters',
      color: 'teal',
    },
    {
      id: 'edge-2',
      fromNode: 'node-lyra',
      fromSide: 'right',
      toNode: 'node-map',
      toSide: 'left',
      fromEnd: 'none',
      toEnd: 'arrow',
      label: 'patrol route',
      color: 'blue',
    },
  ],
  viewport: { x: 40, y: 40, zoom: 0.9 },
};

export async function createSampleWorldbuildingVault(targetDir: string): Promise<void> {
  await fs.mkdir(targetDir, { recursive: true });
  await fs.mkdir(path.join(targetDir, 'Assets'), { recursive: true });
  await fs.mkdir(path.join(targetDir, '05 - Moodboards'), { recursive: true });

  await fs.writeFile(path.join(targetDir, 'Assets', 'Aethelgard-Crest.svg'), CREST_SVG, 'utf-8');
  await fs.writeFile(
    path.join(targetDir, 'Assets', 'Northern-Reach-Chart.svg'),
    MAP_SVG,
    'utf-8'
  );

  for (const [relPath, content] of Object.entries(SAMPLE_NOTES)) {
    const abs = path.join(targetDir, ...relPath.split('/'));
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, content, 'utf-8');
  }

  const canvasAbs = path.join(
    targetDir,
    '05 - Moodboards',
    'Northern Reach Moodboard.canvas'
  );
  await fs.writeFile(canvasAbs, JSON.stringify(SAMPLE_CANVAS, null, 2), 'utf-8');
  await fs.writeFile(path.join(path.dirname(canvasAbs), 'House Vance.canvas'), serializeCanvas(sampleFamily()), 'utf-8');

  // The world's calendar, so that Chronology opens with its table. An existing vault keeps its own.
  await fs.mkdir(path.join(targetDir, '.osmium'), { recursive: true });
  await fs.writeFile(path.join(targetDir, '.osmium', 'config.json'), JSON.stringify({ chronology: { calendar: { monthsPerYear: 12, daysPerMonth: 30 } } }), { encoding: 'utf-8', flag: 'wx' }).catch(() => undefined);

  await fs.mkdir(path.join(targetDir, '06 - Maps'), { recursive: true });
  for (const [relPath, content] of Object.entries(sampleMaps())) await fs.writeFile(path.join(targetDir, ...relPath.split('/')), content, 'utf-8');
}
