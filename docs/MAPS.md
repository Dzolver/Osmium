# Maps

Draw the maps of your world in Osmium, put your notes on them, and let the map write the location tags. A map is one file in your vault, ending in `.osmap`.

## Make a map

**+ above the files → New map**, or **New map** in the command palette (Ctrl+P).

| Choice | What it does |
| --- | --- |
| World, Region, Town | Sets the size of roads and drawings, and the width in kilometres (you can change the width later under Roads) |
| 8K, 4K | 7680 × 4320 or 3840 × 2160 pixels. 8K is the largest and has four times the room |
| Open sea, Random land, All land | What is there when you start |

## Tools

The tools are at the bottom; their settings are on the right. The letter is the shortcut.

| Tool | |
| --- | --- |
| **Look** (V) | Drag to move, scroll to zoom. Click a place with a map sign to travel into its map |
| **Marbles** (M) | Hold, drag and let go. Where they stop, land rises, with coasts, rivers, mountains and woods. *Throw again* takes the last throw back |
| **Land** (L) | Raise land out of the sea with a brush, or sink it |
| **Terrain** (T) | Shape the height: hills, mountains, plateau, valley, flatten. A valley that gets deep enough fills with water |
| **Water** (W) | Lakes and swamps with a brush. A spring sends a river downhill from where you click. You can also draw a river by hand, or remove one |
| **Paint** (P) | Meadow, forest, desert, mountains, hills, savanna, farmland, jungle, marsh, swamp, moor, tundra, snow, ash, earth or bare paper. Trees, peaks and dunes grow in the paint |
| **Roads** (R) | Click start and end: Osmium finds a way around mountains and along roads that are there, and says how long it takes on foot. Or draw by hand. Also walls and sea routes |
| **Stamps** (S) | Place one, scatter many, line them up along a road, or put down a whole village, town or city |
| **Quill** (Q) | Draw anything |
| **Borders** (B) | Draw around a kingdom, a province or a forest and name it |
| **Places** (O) | Name a spot, and link another map to it |
| **Notes** (N) | Put notes on the map |

Ctrl+Z and Ctrl+Y undo and redo. `[` and `]` change the brush, `0` shows the whole map, the arrow keys move it, Esc goes back.

Land, Terrain, Water and Paint have four brush shapes: **Smooth**, **Rough**, **Jagged** (deep inlets) and **Islands** (scattered pieces).

## Heights and rivers

- Every spot of land has a height. Steep ground gets shade and short pen strokes; the highest ground gets peaks.
- Rivers start on high ground and only run down: to a lake, another river, the sea or the edge of the map. A lake lets its water out on its lowest side.
- When you change land or terrain, only rivers that run through that part find a new way. All others stay exactly as they are.
- Water that has no way to the sea is a lake.
- A river you draw stays where you drew it.
- **Rivers form by themselves** under Water turns new rivers on and off.

## Notes and locations

Under **Notes**, search your vault (words, `#tag`, `folder:name`), pick a note and click the map. You can also drag a note onto the map, from this list or from the file list. A note has one spot on each map; putting it down again moves it.

The note gets a location tag in its properties, from the outside in:

```
location/Aethelgard/Northern-Reach/Virelia-Spire/Harbor
```

- **On a place:** the name of the place.
- **On open land inside a border:** the name of that border. Borders can lie inside other borders; then all of them are in the tag.
- **Anywhere else:** Osmium asks what the place is called. Leave it open and the note only gets the name of the map.

Searching for `tag:location/Aethelgard/Northern-Reach` finds everything in that kingdom, its towns included.

When you move or rename a place, a border or a map, the tags follow. Osmium only changes tags it set itself: ones you wrote stay, and one you take out of a note doesn't come back until its location changes. If you delete a map file, the tags stay in the notes. Which tags are its own is kept in `.osmium/map-locations.json`.

**Show this note on the map** in the command palette goes the other way.

## Maps inside maps

Under **Places**, pick a place and choose the map behind it, or make a new one. In Look, clicking that place zooms in to the point, fades out and shows the next map. The names at the top left lead back.

## Stamps

The starter set has 43 stamps. Eleven more packs are free downloads under **Stamps → Get more stamps**: mountains and terrain, woods and wildlife, villages and towns, ruins, harbors, desert cities, marble, the frozen north, eastern courts, marshes and beasts. They are kept on your computer, not in the vault.

If a map uses a pack you don't have, similar stamps stand in, shown pale, and Osmium offers the download.

## Save as a picture

The picture button at the top right writes the whole map as a JPEG at full size, with its names.

## Live sessions

Everyone can draw on a map at the same time and sees the others' pointers. If two people change the same thing, the later change wins; for land and paint this goes by squares of 60 cells (480 pixels on an 8K map). Undo takes back only your own changes. Location tags are written by the owner's Osmium. A new map made by a collaborator waits for the owner, like any new file.

## Good to know

- Maps need WebGL 2, which computers of the last ten years have.
- A full 8K world takes about 0.8 MB, plus about 50 bytes for each stamp.
- With Interface motion off, in E-ink or with reduced motion in your system, maps change without zooming and marbles land at once.
- Claude can read and build maps with the `osmium_map` tool. See [MCP.md](MCP.md).
