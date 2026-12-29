# Strata: your vault as a city

Strata is the 3D view of [Chronology](CHRONOLOGY.md). Open **Chronology** (ribbon or **Ctrl+Shift+Y**) and switch from **List** to **Strata**.

- **Every dated note is a building.** It stands where the note graph puts it, so closely linked notes stand close together.
- **Height is time.** The ground is the first year of your first era and the top is the end of the last era. Each era is a floor, as tall as the era is long. Gaps between eras take no room.
- **A building lives as long as its note.** It starts at the note's `start:` (floating, if that's mid-era) and stops at its `end:` with a solid roof. With no `end:` it rises to the top and fades out.
- **Filled or hollow floors.** A floor is filled when the note has a milestone in that era. It's hollow (a see-through outline) when the note existed then but nothing is written: a gap to fill.
- **Colours and shapes come from the graph.** Colours follow your node-graph colour groups. Under **Shapes** in the controls panel, give each group its own building (square, rectangle, circle, rhombus, triangle or hexagon). Other notes are squares.
- **Busier notes are wider**, like bigger nodes in the graph: the more links, the wider the building. **Size by links** sets how much (all the way left: every building the same size).
- **Names** stand at the foot of each building, so you can read the city without hovering. The best-linked and nearest come first; names that would overlap are left out until you move closer. Era names and years run down the left edge of the city. **Name size** (10–24 px, default 13) makes names and era labels bigger or smaller; bigger names leave out more of the crowded ones.

## Moving around

| Do this | To |
|---|---|
| Drag | Orbit |
| Right-drag, or Ctrl-drag | Pan |
| Wheel | Zoom (towards the pointer) |
| **Show the whole city** button | Frame everything |
| **Top-down** button | Look straight down, like the graph |
| Hover a building | See its name, lifespan, the date and era at that height, and the milestone there. Everything except that note and the notes it links with fades back, as in the graph |
| Click | Select it (it and its links stay highlighted) |
| Esc, or click empty ground | Clear the selection |
| Double-click | Open the note at the milestone you pointed at |

### One year

**Year** opens the time scale: a sheet lies across the city at that year, and it moves as you go through time. Right-click a building and choose **Show the world in …** for the year you pointed at. Maps and Chronology show the same year.

### Find

The search box moves the view to what you ask for:

- `Valmora`: the building.
- `Valmora @ 1350` or `Valmora @ Second Age`: the building at that time, with the time band lit across the city.
- `Second Age`: that era's band.
- `The Blight`: that event's band.

Press **Esc** to clear the band.

## Changing notes from the city

Right-click a building for these options:

- **Open note**.
- **Add milestone near …**: opens the milestone dialog with the year you pointed at and the month ready to pick, so you can make the date exact (or change the year). The milestone goes into the note in date order.
- **Edit "…"**: the note's milestones nearest where you pointed. Change the date (down to the day) or the title.
- **Set end…**: gives the note an `end:` date or era.

Right-click the ground and choose **New note here…**. Enter a name, a start, and optionally an end. The new building stands where you clicked.

In a session where you're view-only, these options aren't shown.

## Controls panel

The **controls** button (sliders icon, right of the search box) shows or hides a panel at the side, like the graph's. It remembers whether it was open.

- **Labels:** **Show note names**, and **Name size**.
- **Buildings:** **Size by links**; **Show undated notes** (as low slabs on the ground); **Detail**, how much of the city near the view is drawn as full buildings (**Low** suits older or integrated graphics, **High** a strong graphics card).
- **Eras:** **Floors follow** (which level of nested eras the floors follow and are labelled by); **Show notes alive in**, tick one or more eras to see only the notes alive in them, with the picked eras lit across the city (undated notes are hidden while filtering); **Show gaps up to**, which only shows hollow floors up to the chosen era, so you can work through history in order.
- **Shapes:** a building shape for each graph group. View-only collaborators can't change these.

Strata follows your theme: **Flat**, **Glass**, and **E-ink**, which draws ink outlines on paper.

## Very large vaults

Strata is built for vaults with hundreds of thousands of notes:

- **Near and far.** Buildings near the view are drawn in full. Further away, buildings become **point clouds** that thin out and fade with distance. The handover follows your view as you move, and nothing is drawn twice.
- **Background work.** The city is laid out and built in the background, so the window stays responsive. A progress note shows while that happens.
- **A saved layout.** The layout is saved in `.osmium/strata-layout.json`, separately from your settings. It's only recomputed when notes or links change. When that happens, buildings you know stay where they were: new notes start beside the notes they link to, or on the outskirts if they link to nothing. Notes pinned in the graph stay pinned in the city.

Measured in the app on a 2-core machine with software rendering (a real graphics card only does better):

| Notes × eras | Floors in the city | City appears (first time) | Rebuilt with a saved layout | Orbiting |
|---|---|---|---|---|
| 3,000 × 8 | 13,600 | 1.5 s | under 1 s | smooth |
| 20,000 × 30 | 307,000 | about 6 s | about 1 s | 60 fps |
| 100,000 × 30 | 1,530,000 | about 10 s | about 2 s | 60 fps |

At Medium detail, about 70,000 floors are drawn in full near the view and 800,000 points far away.

If the graphics driver restarts (or the system takes the graphics context away), Strata brings the city back by itself. If it can't, it offers **Reload the city**, which keeps your view.

## Live collaboration (SSS)

In a session, everyone sees the **host's** city:

- The host's layout and building shapes are sent when you join and whenever they change. Large layouts are sent in parts.
- Collaborators never lay out or save their own copy.
- If notes appear that the host's layout doesn't have yet, they're placed for now and take their real place when the host's next layout arrives.
- Collaborators can't change the layout or the shapes. Anything a collaborator sends that looks like a layout is ignored.

Notes and milestones made from the city go through the session like any other edit. New notes wait for the host's approval, as usual.
