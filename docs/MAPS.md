# Maps

Draw the maps of your world in Nebulore, put your notes on them, and let the map write the location tags. A map is one file in your vault, ending in `.osmap`.

## Make a map

**+ above the files → New map**, or **New map** in the command palette (Ctrl+P).

The window shows the map you will get. **Try another** makes other land with the same choices.

| Choice | What it does |
| --- | --- |
| World, Region, Town | Sets the size of roads and drawings, and a fitting width in kilometres |
| Random land, Open sea, All land | What is there when you start |
| Large, Medium | 7680 × 4320 or 3840 × 2160 pixels. Large has four times the room |
| Width in km | Roads, travel times and scales use it. You can change it later under Map settings |
| Style, Paper | How the map looks, and what it is drawn on. You can change both later. See [Styles](#styles) |
| Compass and scales | Puts them in the corners |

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
| **Roads** (R) | Click start and end: Nebulore finds a way around mountains and along roads that are there, and says how long it takes on foot. Or draw by hand. Also walls and sea routes |
| **Stamps** (S) | Place one, scatter many, line them up along a road, or put down a whole village, town or city. **Compass and scale** has a compass rose, a wind rose, a north arrow and scales across and down; their kilometres always fit the map. **Change** picks up a stamp that is there. See [Stamps](#stamps) |
| **Quill** (Q) | Draw anything |
| **Borders** (B) | Draw around a kingdom, a province or a forest and name it. A rough line is enough: with **Follow the coast** it reaches to the sea and runs along it, and with **Stop at other borders** it ends at its neighbors, so both share one line. A border inside a larger one is a part of it. See [Change a border](#change-a-border) |
| **Places** (O) | Name a spot, and link another map to it |
| **Text** (X) | Write names of seas, lands and landmarks anywhere on the map. See [below](#text-on-the-map) |
| **Notes** (N) | Put notes on the map |

Ctrl+Z and Ctrl+Y undo and redo. `[` and `]` change the brush, `0` shows the whole map, the arrow keys move it, Esc goes back.

The buttons at the top right undo, redo, show or hide the borders, open the note about this map, open **Map settings**, show the whole map and save a picture. The picture shows every stamp at its own size, without the tags of notes; maps in exported documents look the same. Whether borders are shown is your own choice; it isn't saved in the map.

## Change a border

Choose the **Borders** tool and hold Alt while the pointer is over a border. That border is highlighted, and as long as Alt is down, only it is meant:

- **Alt + left mouse button:** draw around land to add it. Borders that had this land before get smaller; a message names them.
- **Alt + right mouse button:** draw around land to take it away. Other borders don't change, also when you draw over them.

On a Mac, Alt is the Option key. You can also click the name of a border and choose **Add land** or **Take away** in the panel. A border can have several pieces, and holes.

In the panel you choose one of 18 colors or any other with the color picker. **Shade the inside** off leaves only the line. **Remove the shading from all borders** does this for every border on the map. Drag the name of a border on the map to move it; it stays inside its border.

## Map settings

- **Style:** see [below](#styles).
- **Paper:** for the styles that are drawn on it: old paper, parchment, white paper, linen, laid paper, kraft, sea chart or graph paper.
- **Coastline shadow:** darkens the water along the coasts and the edge of the land. *Standard* is the look without extra shadow.
- **Width in km**, and whether trees and hills grow in the paint.
- **Show in the gallery**, and the **note about this map**.

## Styles

| Style | Look |
| --- | --- |
| Ink and wash | Watercolor and a drying pen, as maps have always looked in Nebulore |
| Painted world | Lush ground, beaches, deep blue seas, full color |
| Storybook | Bright, flat colors and bold outlines |
| Dark realm | Ash, bone and blood |
| Arcane | Glowing lines and heights on midnight blue |
| Ancient | One brown ink, faded by time |
| Engraving | Black lines and hatching, no color |
| Atlas | Clean, light colors |

Ink and wash, Ancient and Engraving are drawn on the paper you choose; the others have a ground of their own. A style changes the land, water, lines, names, borders and stamps together, but nothing you made. Dark letters turn light on a dark ground. Everyone who opens the map sees the same style.

## Find something

The field at the top left (Ctrl+F) finds notes, places and borders. Pick one, and the map moves there and shows what is at that spot. Results on other maps are listed below; picking one travels to that map.

Land, Terrain, Water and Paint have four brush shapes: **Smooth**, **Rough**, **Jagged** (deep inlets) and **Islands** (scattered pieces).

## Heights and rivers

- Every spot of land has a height. Steep ground gets shade and short pen strokes; the highest ground gets peaks.
- Rivers start on high ground and only run down: to a lake, another river, the sea or the edge of the map. A lake lets its water out on its lowest side.
- When you change land or terrain, only rivers that run through that part find a new way. All others stay exactly as they are.
- Water that has no way to the sea is a lake.
- A river you draw stays where you drew it.
- **Rivers form by themselves** under Water turns new rivers on and off.

## Text on the map

Choose **Text** (X), click the map and type. Click a text to change it, drag it to move it.

- **Styles**: Kingdom, Sea, Region, Mountains and Landmark set everything at once. Change what you like afterwards.
- **Font, bold, italic, color, outline, opacity, size, letter spacing**: any of Nebulore's fonts or one installed on your computer. Others see an installed font only if they have it too.
- **Corners** scale the text, the **round handle** turns it and the **diamond** arches it up or down. Hold Shift for even steps.
- **Copy** makes another one with the same look.

Text grows and shrinks with the map. It is in saved pictures, in the gallery, in maps in notes and in exports. Arabic, Hebrew and other scripts with joined letters can be turned but not arched.

Nebulore 0.32 and older don't know about text: a map saved there loses it.

## Notes and locations

Under **Notes**, search your vault (words, `#tag`, `folder:name`), pick a note and click the map. You can also drag a note onto the map, from this list or from the file list. A note has one spot on each map; putting it down again moves it.

The note gets a location tag in its properties, from the outside in:

```
location/Aethelgard/Northern-Reach/Virelia-Spire/Harbor
```

- **On a place:** the name of the place.
- **On open land inside a border:** the name of that border. Borders can lie inside other borders; then all of them are in the tag.
- **Anywhere else:** Nebulore asks what the place is called. Leave it open and the note only gets the name of the map.

Searching for `tag:location/Aethelgard/Northern-Reach` finds everything in that kingdom, its towns included.

When you move or rename a place, a border or a map, the tags follow. Nebulore only changes tags it set itself: ones you wrote stay, and one you take out of a note doesn't come back until its location changes. If you delete a map file, the tags stay in the notes. Which tags are its own is kept in `.osmium/map-locations.json`.

**Show this note on the map** in the command palette goes the other way.

## Maps over time

The clock at the top right opens the time scale. It shows your eras from [Chronology](CHRONOLOGY.md), with a dot for each year in which the map changes.

- **Pick a year** by dragging, by typing it, or with the arrows to the change before and after.
- **Change the map in that year,** and it counts from then on. Earlier years stay as they were. This goes for places, roads, rivers, borders, stamps, quill lines, text, notes, land and paint.
- **Remove something in a year,** and it is gone from then on.
- **Always** shows the map as it is in the end, without a year. What you change there counts for all years in which that thing was the same.
- **Play** goes through the years. Borders and names move, the rest fades. With Interface motion off, in E-ink or with reduced motion, the years change without it.
- **From year, Until year:** places, borders, texts and notes have these two fields in their panel. Leave them empty for “always” and “open”.
- **Undo** goes back to the year in which the step was made.

Notes also follow their own dates: a note is on the map only between its `start` and `end`. If you take a note off the last map it was on, in a chosen year, it gets `end:` with that year. Nebulore only removes an `end` it wrote itself; dates you wrote stay.

The year is the same on all maps, on maps in notes, in Chronology and in Strata. It isn't saved: Nebulore starts without one, and so do pictures and exports.

Nebulore 0.33 and older don't know about years: a map saved there loses them. In a shared vault, everyone should update first.

## Maps inside maps

Under **Places**, pick a place and choose the map behind it, or make a new one. In Look, clicking that place zooms in to the point, fades out and shows the next map. The names at the top left lead back.

## Maps in notes

Put the link to a map on a line of its own, and the note shows the map:

```
[[Aethelgard.osmap]]
[[Aethelgard.osmap#Virelia Spire]]
```

Dragging a map from the file list into a note does the same. After the `#` you can name a place or border to start at. The pin on the map writes the part you see into the link, so that everyone starts there.

Drag to move and click once to scroll inside the map; until then, scrolling moves the note. Searching, clicking notes and travelling into linked maps work too. Double-click opens the map in its own tab.

## The note about a map, and the gallery

Every new map gets a note with its name for general information, with the map in it. The notebook button opens it; for older maps it makes one. Under **Map settings** you can choose another note.

In the gallery, **Maps** chooses which maps are shown. Click a map to see it with its note beside it, and double-click to open it.

## Stamps

The starter set has 43 stamps. Twenty-one more packs with 308 stamps are free downloads under **Stamps → Get more stamps**: mountains, woods, villages, ruins, harbors, desert cities, marble, the frozen north, eastern courts, marshes, beasts, dark lands, high magic, fortresses and war, steam and industry, the modern age, ancient wonders, southern lands, islands and high seas, farms and travellers, signs and symbols. They are kept on your computer, not in the vault.

**Color, turn and mirror** under the size changes the stamps you place next. Nine colors dye the washes and leave the lines.

**Change** is for stamps that are on the map: click one, then change its size, color or direction, duplicate or remove it. Drag it to move it. Delete removes it too. Trees and hills that grow in the paint can't be picked.

**My stamps → Add pictures** takes your own pictures: PNG, WebP or SVG without a background look best. They go into the folder `Stamps` of the vault, so they travel with it and are there in live sessions. Pictures you put into a folder named `Stamps` yourself show up too. They keep their own colors in every style.

If a map uses a pack you don't have, similar stamps stand in, shown pale, and Nebulore offers the download.

## Save as a picture

The picture button at the top right writes the whole map as a JPEG at full size, with its names.

## Live sessions

Everyone can draw on a map at the same time and sees the others' pointers. If two people change the same thing, the later change wins; for land and paint this goes by squares of 60 cells (480 pixels on an 8K map). Undo takes back only your own changes. Location tags are written by the owner's Nebulore. A new map made by a collaborator waits for the owner, like any new file.

## Good to know

- Maps need WebGL 2, which computers of the last ten years have.
- A full 8K world takes about 0.8 MB, plus about 50 bytes for each stamp.
- With Interface motion off, in E-ink or with reduced motion in your system, maps change without zooming and marbles land at once.
- Paper, coastline shadow and the note about a map came with 0.31. In a live session, everyone should have 0.31 or newer: older versions drop these settings when they save the map.
- Claude can look at, search and build maps with the `osmium_map` tool. See [MCP.md](MCP.md).
