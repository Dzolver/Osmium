# Claude plugin (MCP)

Nebulore includes a local [Model Context Protocol](https://modelcontextprotocol.io) server so Claude — in **Claude Desktop**, **Claude Code**, or any MCP client — can work directly in the vault you have open.

## Setup

1. In Nebulore open **Settings → Plugins** and switch **Claude (MCP)** on.
2. Connect a client:
   - **Claude Desktop:** click **Install in Claude Desktop**. Nebulore builds a one-click extension (`Nebulore.mcpb`) and opens it; confirm **Install** in Claude Desktop.
   - **Claude Code:** copy the command shown in the panel, e.g.
     `claude mcp add osmium --scope user -- node "~/.osmium/osmium-mcp-shim.js"`
     (no Node.js? use the "without Node.js" variant, which runs the shim with Nebulore's own runtime).
   - **Other clients:** use the JSON snippet under *Show other options*.
3. Ask Claude something like *"Look through my vault and list every faction that has no leader yet."*

If Nebulore isn't running when Claude needs it, the bridge starts it automatically.

## You stay in control

| Setting | What it does |
| --- | --- |
| **Ask me first** (default) | Every change appears in Nebulore as a diff. Approve, deny, or *Allow for this session*. |
| **Apply automatically** | Changes apply immediately; each one is still logged and undoable. |
| **Read** | Search, read notes, links, graph, history, and your current selection. |
| **Write** | Create/edit notes, properties, tables, canvases, kanban boards. |
| **Rename, move & delete** | Off by default. Renames update links; deletes go to the system trash. |
| **Control the window** | Open notes, show the graph, switch view mode, edit your selection. |

Permissions are checked on **every call**, so turning one off takes effect immediately. Every edit is saved in the note's history as **Claude (MCP)** and listed under *Recent activity* with an **Undo** button. **Reset access key** disconnects all sessions.

Claude can never modify the hidden `.osmium/` folder (vault config, ownership, history) or files outside the vault.

## Tools

| Tool | Tier | Purpose |
| --- | --- | --- |
| `osmium_vault_info` | read | Vault overview, counts, top tags, syntax conventions |
| `osmium_list_files` | read | Files/folders, filter by folder or kind |
| `osmium_read_note` | read | Content + frontmatter, tags, headings, outgoing links, backlinks |
| `osmium_search` | read | Full-text search with `tag:` `folder:` `path:` `prop:` filters |
| `osmium_get_graph` | read | Relationship graph (global, local neighbourhood, or filtered) |
| `osmium_unlinked_mentions` | read | Places a note is mentioned without a link |
| `osmium_note_history` | read | Revisions, or the full text of one revision |
| `osmium_get_active_context` | read | Open note, tabs, view mode, selection and cursor |
| `osmium_create_note` | write | New note (folders created as needed), optionally from a note template |
| `osmium_write_note` | write | Replace a note's content |
| `osmium_edit_note` | write | Exact find-and-replace edits (atomic, must be unambiguous) |
| `osmium_insert_text` | write | Insert at start/end, around a heading, end of section, or line |
| `osmium_replace_section` | write | Replace everything under a heading |
| `osmium_set_properties` | write | Set/remove YAML frontmatter properties, also `paper`, `ink`, `quill` and `font` for the look of a note |
| `osmium_format_text` | write | Bold, italic, strikethrough, highlight, code, wikilink, color |
| `osmium_table` | write | Create tables; add/delete/move rows & columns; set cells |
| `osmium_canvas` | write | Read/create/edit moodboards: cards, flowchart shapes, sticky notes, frames, notes, note maps, images and arrows (color, path, dash, labels), text styles, templates, `tidy`, family trees (`family`: people with parents and partners; `familyOf`: from the details of notes), paper, ink and quill (`look`), freehand strokes (`drawings`); many cards of one format from a list (`cardList`), sheets with their cells (`target`); items without x/y get a free spot, `connectFrom` draws the arrow, `inFrame` puts them in a frame |
| `osmium_sheet` | write | Read, create and change spreadsheets (.xlsx, .csv): ranges as values, formulas or text; cells, formulas, formats, merged cells, column widths, new sheets. Formulas are worked out in the window |
| `osmium_map` | write (`list`, `stamps`, `find`, `read`, `route` need read; `picture`, `show` need ui) | List maps, find where a note, place or border is, see a map or a part of it as a picture, measure routes, open a map for the user at a spot, create and change maps (.osmap): a sketch of the land in letters, places, borders and notes with their location tags; raise or sink land, shape heights, paint, add lakes, springs and rivers, build roads, settlements and stamps, scatter and remove stamps, compass and scales, quill lines, set the style, change paper, coast shadow and borders; add land to a border or take it away, set any color, turn its shading off, move its name; dye, turn and mirror stamps, and list all stamps (`stamps`), write texts on the map (font, color, opacity, size, turn, arch), put notes on places, link maps, write the note about a new map; read, show and change a map in one year (`year`), and set from and until which year something is there (`setYears`) |
| `osmium_book` | write (`list` needs read) | List books with their chapters and words, start a book, change its title, author, shelf, goal and page (paper, margins, text size, line spacing), add chapters with text, change their order |
| `osmium_kanban` | write (+ destructive to delete) | Read/create boards; add, rename, color, move and delete columns; add, change, move, archive, restore and delete cards; comments |
| `osmium_create_folder` | write | New folder |
| `osmium_link_mention` | write | Turn an unlinked mention into a `[[link]]` |
| `osmium_restore_revision` | write | Restore a note to an earlier revision |
| `osmium_rename` / `osmium_move` | destructive | Rename/move with link rewriting |
| `osmium_delete` | destructive | Move to system trash |
| `osmium_open` | ui | Open a note, moodboard, map, sheet or board in Nebulore; `beside` opens it in a split view |
| `osmium_open_view` | ui | Open Chronology, Strata, the graph, the Gallery or the start screen |
| `osmium_export` | ui | Open the export window for a note, a folder, chosen notes in order or the whole vault, with format, look, page size, title, author, title page and contents filled in. The window shows a preview of the pages. The user exports and picks where to save; Claude can't write outside the vault |
| `osmium_show_graph` | ui | Show global or local graph, optionally with a filter |
| `osmium_set_view_mode` | ui | Live / source / reading / book |
| `osmium_edit_selection` | ui + write | Replace the user's selection or insert at the cursor (undoable with Ctrl+Z) |
| `osmium_add_image` | write | Add an image to a note from an https URL, a local file or base64 — compressed to WebP, saved in `Attachments/`, shown in the Gallery |
| `osmium_remove_image` | write (+ destructive to delete) | Remove an image from a note, then keep it, move it to another note, or delete it permanently if unused |
| `osmium_gallery` | read / ui | List images and shown maps with the notes that use them; open the Gallery focused on one |
| `osmium_graph_settings` | read / ui | Colour groups, node/label/link look, opacity, physics presets, saved views — applied live |
| `osmium_find_empty_notes` | read | Notes with no text (empty or only a title), with backlink counts, for cleaning up |
| `osmium_appearance` | ui | Flat / Frosted Glass / E-ink, glass colours, E-ink brightness, color theme, logo in color, interface size, default note font, text styles, note margins, page of books |
| `osmium_chronology_summary` | read | Compact timeline overview: calendar, eras, events, metrics, one short line per dated note with filled/hollow era marks |
| `osmium_find_gaps` | read | Notes alive in an era with no milestone there (e.g. crops in the Second Age), grouped and capped |
| `osmium_timeline_query` | read | Timeline query language: `tag:` `era:` `event:` `hollow` `population:>3000` `allied:[[Iron Pact]]` `@ 1300..1400` |
| `osmium_list` | read | Try a list that builds itself, such as every living member of a guild, also in a chosen year. Claude then writes the same lines into a note. See [LISTS.md](LISTS.md) |
| `osmium_setup_timeline` | write | Set the calendar (with a confirm step that lists dates that would no longer fit) and create/update era notes, nested eras included |
| `osmium_add_milestone` | write | Add an `@@ date \| title` milestone in date order, with declared metrics and typed relationships |
| `osmium_set_lifespan` | write | Set a note's `start` / `end` (a date or an era name) |
| `osmium_create_event` | write | Create an event note with start and end |

### Formatting Claude can use

- Image layout: `![[Attachments/map.webp|right 320]]` (also `left`, `center`, `full`, `inline`, a width in px or `%`).
- A font for part of a note: `<span data-font="cinzel">text</span>` (a bundled font id, or an installed font name).
- Lists that build themselves: a code block marked `list`. See [LISTS.md](LISTS.md).
- Milestones: `@@ 1350-03 | The Blight` on its own line, text below it; metrics as `population:: 4000` or `ruler:: [[Queen Asha]]` (only names declared by a note tagged `metric`). See [CHRONOLOGY.md](CHRONOLOGY.md).

## How it works

```
Claude Desktop / Claude Code
        │ stdio (JSON-RPC)
        ▼
osmium-mcp-shim.js  ──reads──▶ ~/.osmium/mcp-endpoint.json (random pipe name + 256-bit token, user-only)
        │ private named pipe (Windows) / Unix socket (0600) — never a TCP port
        ▼
Nebulore main process ─ McpHost (token auth, ≤8 clients)
        ▼
McpRuntime  — permission check → approval (renderer diff dialog) → history + activity log
        ▼
Same sync-aware handlers the UI uses (VaultService, SSS host/client broadcast, link rewriting)
```

- The pipe name is random per launch so another local process can't pre-create ("squat") it.
- The `.mcpb` and shim contain no secrets; the token is read at runtime and can be rotated.
- During an SSS session Claude's edits flow through the same path as yours, so collaborators receive them live.

### Known limitations

- Claude edits saved files. If you are mid-typing in the same note (unsaved changes) when an edit is approved in *automatic* mode, your next autosave can overwrite it — the activity log will still show it and it can be re-applied. *Ask me first* mode avoids this.
- Reading attachments (images, audio) is not exposed yet.
