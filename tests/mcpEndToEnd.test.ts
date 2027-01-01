/**
 * End-to-end: real MCP SDK client → built stdio shim (spawned with node) → private pipe/socket
 * with token auth → McpHost → McpRuntime policy → real VaultService on a temp vault.
 */
import { buildSync } from 'esbuild';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpHost, generateMcpToken } from '../src/main/mcp/mcpHost';
import { McpRuntime } from '../src/main/mcp/mcpRuntime';
import { createOsmiumMcpServer, type McpVaultReader } from '../src/main/mcp/mcpTools';
import { buildMcpb, buildMcpbManifest } from '../src/main/mcp/mcpBundle';
import { VaultService } from '../src/main/services/vaultService';
import { DEFAULT_MCP_SETTINGS, type McpApprovalRequest, type McpSettings } from '../src/shared/mcp';
import { sniffImageType } from '../src/shared/images';
import { DEFAULT_GRAPH_SETTINGS } from '../src/shared/constants';

const root = path.resolve(__dirname, '..');
let tmp: string;
let vaultDir: string;
let stateDir: string;
let shimPath: string;
let vault: VaultService;
let host: McpHost;
let runtime: McpRuntime;
let token = generateMcpToken();
let settings: McpSettings = { ...DEFAULT_MCP_SETTINGS, enabled: true, approvalMode: 'auto' };
const approvals: McpApprovalRequest[] = [];
const uiCommands: Array<{ kind: string }> = [];
let approveNext = true;

async function connect(env: Record<string, string> = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [shimPath],
    env: {
      ...(process.env as Record<string, string>),
      OSMIUM_MCP_ENDPOINT: path.join(stateDir, 'mcp-endpoint.json'),
      OSMIUM_MCP_NO_LAUNCH: '1',
      ...env,
    },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'vitest-client', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

function textOf(res: any): string {
  return (res.content as Array<{ text: string }>).map((c) => c.text).join('\n');
}

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'osm-mcp-'));
  vaultDir = path.join(tmp, 'vault');
  stateDir = path.join(tmp, 'state');
  await fs.mkdir(path.join(vaultDir, 'Characters'), { recursive: true });
  await fs.writeFile(
    path.join(vaultDir, 'Characters', 'Aria.md'),
    '---\nrole: captain\n---\n# Aria\n\nAria leads the [[Iron Pact]].\n\n## Allies\n\n- Bren\n\n## Secrets\n\nNone yet.\n'
  );
  await fs.writeFile(path.join(vaultDir, 'Iron Pact.md'), '# Iron Pact\n\nA faction. Aria is its captain.\n');

  shimPath = path.join(tmp, 'osmium-mcp-shim.js');
  // Use esbuild's JS API (its CLI entry is a native binary after a normal `npm ci`).
  buildSync({
    entryPoints: [path.join(root, 'src/mcp-shim/osmium-mcp-shim.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: shimPath,
    logLevel: 'error',
  });

  vault = new VaultService({ enableWatcher: false, trashItem: async (p) => fs.rm(p, { recursive: true, force: true }) });
  await vault.openVault(vaultDir);

  runtime = new McpRuntime({
    getSettings: () => settings,
    hasVault: () => !!vault.getVaultPath(),
    fileExists: (p) => vault.getSnapshot().entries.some((e) => e.path === p),
    readFile: (p) => vault.readFile(p),
    writeFile: async (p, c) => void (await vault.writeFile(p, c)),
    createFile: async (p, c) => {
      if (p.endsWith('.md')) return (await vault.createNote(p, c)).path;
      await vault.writeFile(p, c);
      return p;
    },
    trashFile: async (p) => void (await vault.deleteEntry(p)),
    requestApproval: async (req) => {
      approvals.push(req);
      return { approved: approveNext };
    },
    runUi: async (cmd) => (uiCommands.push(cmd), cmd.kind === 'getActiveContext'
      ? { activePath: 'Characters/Aria.md', viewMode: 'live', openTabs: [], selection: null, cursor: null }
      : { ok: true }),
  });

  const reader: McpVaultReader = {
    snapshot: () => vault.getSnapshot(),
    readFile: (p) => vault.readFile(p),
    search: (q) => vault.searchVault(q),
    unlinkedMentions: (p) => vault.getUnlinkedMentions(p),
    graph: (s, c) => vault.getGraphData({ ...DEFAULT_GRAPH_SETTINGS, ...s }, c),
    history: async () => [],
    revisionContent: async () => '',
    readSheet: async (p) => new Uint8Array(await vault.readBinaryFile(p)),
    ops: {
      editSheet: async (p) => p,
      createFolder: async (p) => void (await vault.createFolder(p)),
      rename: async (a, b, u) => void (await vault.renameEntry(a, b, u)),
      move: async (a, f, u) => void (await vault.moveEntry(a, f, u)),
      trash: async (p) => void (await vault.deleteEntry(p)),
      linkUnlinkedMention: async () => undefined,
      saveGraphSettings: async (g) => {
        await vault.saveVaultConfig({ ...vault.getConfig()!, graph: g });
      },
      loadImage: async (src) => {
        const b = new Uint8Array(Buffer.from(src.base64 ?? '', 'base64'));
        if (!sniffImageType(b)) throw new Error('That is not a supported image.');
        return b;
      },
      saveImage: async (bytes) =>
        (await vault.writeNewBinaryFile(`Attachments/test-${Date.now()}${sniffImageType(bytes)}`, Buffer.from(bytes))).path,
      deleteImage: async (p) => void (await vault.deletePermanently(p)),
      galleryMaps: async () => [{ path: 'Maps/World.osmap', about: 'Maps/World.md' }],
      setAppearance: async (p) => ({ style: p.style ?? 'flat', editorFont: p.editorFont ?? 'inter' }),
      setCalendar: async (calendar) => {
        await vault.saveVaultConfig({ ...vault.getConfig()!, chronology: { calendar } });
        return { status: 'saved' as const, conflicts: 0 };
      },
    },
  };

  host = new McpHost({
    stateDir,
    appVersion: '0.8.0-test',
    getToken: () => token,
    createServer: (c) => createOsmiumMcpServer({ runtime, reader, clientId: () => c.id }, '0.8.0-test', McpServer),
  });
  await host.start();
}, 60_000);

afterAll(async () => {
  await host?.stop();
  await vault?.close();
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('Nebulore MCP bridge (end-to-end)', () => {
  it('rejects connections with a wrong token', async () => {
    const ep = JSON.parse(await fs.readFile(path.join(stateDir, 'mcp-endpoint.json'), 'utf-8'));
    const reply = await new Promise<string>((resolve) => {
      const s = net.connect(ep.pipe, () => s.write(`${JSON.stringify({ type: 'osmium-mcp-hello', token: 'nope' })}\n`));
      let buf = '';
      s.on('data', (d) => (buf += d.toString()));
      s.on('close', () => resolve(buf));
    });
    expect(reply).toContain('osmium-mcp-error');
  });

  it('lists tools and reads notes with links/backlinks', async () => {
    const client = await connect();
    const listed = (await client.listTools()).tools;
    // Claude's API refuses a tool whose schema has `items: [..]` (what z.tuple() becomes).
    const tuples: string[] = [];
    const look = (v: unknown, at: string): void => {
      if (!v || typeof v !== 'object') return;
      for (const [k, x] of Object.entries(v)) {
        if (k === 'items' && Array.isArray(x)) tuples.push(at);
        look(x, `${at}/${k}`);
      }
    };
    for (const t of listed) look(t.inputSchema, t.name);
    expect(tuples).toEqual([]);
    const tools = listed.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(['osmium_read_note', 'osmium_edit_note', 'osmium_kanban', 'osmium_delete']));
    const res = await client.callTool({ name: 'osmium_read_note', arguments: { path: 'Aria' } });
    const out = textOf(res);
    expect(out).toContain('"role": "captain"');
    expect(out).toContain('Iron Pact');
    expect(out).toContain('Aria leads the [[Iron Pact]].');
    const info = textOf(await client.callTool({ name: 'osmium_vault_info', arguments: {} }));
    expect(info).toContain('"markdown": 2');
    await client.close();
  }, 30_000);

  it('edits, inserts into sections, sets properties, builds tables — and can undo', async () => {
    const client = await connect();
    let r = await client.callTool({
      name: 'osmium_edit_note',
      arguments: { path: 'Characters/Aria.md', edits: [{ find: 'None yet.', replace: 'She is the lost heir of Valmora.' }] },
    });
    expect(r.isError).toBeFalsy();
    r = await client.callTool({ name: 'osmium_insert_text', arguments: { path: 'Aria', position: 'end_of_section', heading: 'Allies', text: '- Kestrel' } });
    expect(r.isError).toBeFalsy();
    r = await client.callTool({ name: 'osmium_set_properties', arguments: { path: 'Aria', set: { status: 'alive', tags: ['npc'] }, remove: ['role'] } });
    expect(r.isError).toBeFalsy();
    r = await client.callTool({ name: 'osmium_table', arguments: { path: 'Aria', op: 'create', headers: ['Name', 'Rank'], data: [['Bren', 'Mate']], afterHeading: 'Allies' } });
    expect(r.isError).toBeFalsy();
    r = await client.callTool({ name: 'osmium_table', arguments: { path: 'Aria', op: 'set_cell', row: 0, col: 1, value: 'First Mate' } });
    expect(r.isError).toBeFalsy();

    const content = await vault.readFile('Characters/Aria.md');
    expect(content).toContain('She is the lost heir of Valmora.');
    expect(content).toMatch(/- Bren\n- Kestrel/);
    expect(content).toContain('status: alive');
    expect(content).not.toContain('role: captain');
    expect(content).toMatch(/\| Bren\s*\| First Mate\s*\|/);
    expect(content.indexOf('Kestrel')).toBeLessThan(content.indexOf('## Secrets'));

    // Undo the most recent change (table cell) from the activity log
    const latest = runtime.getActivity()[0];
    expect(latest.undoable).toBe(true);
    const undo = await runtime.undoActivity(latest.id);
    expect(undo.ok).toBe(true);
    expect(await vault.readFile('Characters/Aria.md')).toMatch(/\| Bren\s*\| Mate\s*\|/);

    // Ambiguous / missing finds fail loudly instead of guessing
    r = await client.callTool({ name: 'osmium_edit_note', arguments: { path: 'Aria', edits: [{ find: 'does not exist', replace: 'x' }] } });
    expect(r.isError).toBe(true);
    await client.close();
  }, 30_000);

  it('creates notes, canvases and kanban boards', async () => {
    const client = await connect();
    let r = await client.callTool({ name: 'osmium_create_note', arguments: { path: 'Places/Valmora', content: '# Valmora\n\nHome of [[Aria]].\n' } });
    expect(r.isError).toBeFalsy();
    expect(await vault.readFile('Places/Valmora.md')).toContain('[[Aria]]');
    r = await client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/Board', op: 'create', addNodes: [{ id: 'a', type: 'text', x: 0, y: 0, text: 'Aria' }, { id: 'b', type: 'file', x: 300, y: 0, file: 'Iron Pact.md' }], addEdges: [{ fromNode: 'a', toNode: 'b', label: 'leads' }] } });
    expect(r.isError).toBeFalsy();
    const canvas = JSON.parse(await vault.readFile('Maps/Board.canvas'));
    expect(canvas.edges[0].label).toBe('leads');
    r = await client.callTool({ name: 'osmium_kanban', arguments: { path: 'Plot', op: 'create' } });
    expect(r.isError).toBeFalsy();
    const board = JSON.parse(textOf(await client.callTool({ name: 'osmium_kanban', arguments: { path: 'Plot', op: 'read' } })));
    const col = board.columns[0].id;
    r = await client.callTool({ name: 'osmium_kanban', arguments: { path: 'Plot', op: 'add_card', columnId: col, title: 'Reveal the heir', linkedNotes: ['Characters/Aria.md'] } });
    expect(r.isError).toBeFalsy();
    expect(await vault.readFile('Plot.kanban')).toContain('Reveal the heir');
    await client.close();
  }, 30_000);

  it('0.30: creates a map, builds on it and reads it back', async () => {
    const client = await connect();
    const call = async (args: Record<string, unknown>) => client.callTool({ name: 'osmium_map', arguments: args });
    let r = await call({
      path: 'Maps/World', op: 'create', scale: 'region', start: 'land', seed: 4, kmWide: 200,
      land: [{ points: [[3300, 1080]], radius: 500, sink: true }], paint: [{ points: [[900, 900], [1500, 900]], radius: 260, land: 'rock' }],
      addBorders: [{ name: 'Ash Crown', points: [[300, 300], [2200, 300], [2200, 1800], [300, 1800]] }],
      addPlaces: [{ name: 'Oakport', x: 700, y: 1400, size: 'large' }, { name: 'Millbrook', x: 2000, y: 1300 }],
      addSettlements: [{ kind: 'town', at: 'Oakport' }], addRoads: [{ kind: 'road', from: 'Oakport', to: 'Millbrook' }],
      addRivers: [[[1200, 400], [1300, 700], [1250, 1100]]], terrain: [{ kind: 'plateau', height: 0.8, points: [[2600, 500], [2900, 500]], radius: 200 }], addSprings: [[1500, 700]],
      putNotes: [{ note: 'Aria', at: 'Oakport' }, { note: 'Iron Pact', at: [1000, 500] }],
    });
    expect(textOf(r)).toMatch(/road from Oakport to Millbrook: \d+/);
    expect(r.isError).toBeFalsy();
    const map = JSON.parse(textOf(await call({ path: 'World', op: 'read' })));
    expect(map.places.map((p: { name: string }) => p.name)).toEqual(['Oakport', 'Millbrook']);
    expect(map.notes.map((n: { locationTag: string }) => n.locationTag)).toEqual(['location/World/Ash-Crown/Oakport', 'location/World/Ash-Crown']);
    expect(map.land.rows.join('')).toMatch(/~.*|\^/);
    expect(map.rivers.length).toBeGreaterThan(1);
    expect(map.land.rows.some((q: string) => q.includes('~'))).toBe(true);
    expect(map.land.rows.some((q: string) => q.includes('^'))).toBe(true);
    // Borders reach to the coast and end at their neighbors.
    r = await call({ path: 'World', op: 'edit', addBorders: [{ name: 'Mill March', points: [[1900, 400], [2700, 400], [2700, 1700], [1900, 1700]], coast: false }] });
    expect(r.isError).toBeFalsy();
    const borders = JSON.parse(textOf(await call({ path: 'World', op: 'read' }))).borders;
    expect(borders.map((b: { coast?: boolean }) => !!b.coast)).toEqual([true, false]);
    expect(borders[1].middle[0]).toBeGreaterThan(2200);
    r = await call({ path: 'World', op: 'edit', addBorders: [{ name: 'Nothing', points: [[1900, 400], [2700, 400], [2700, 1700], [1900, 1700]], over: true }] });
    expect(r.isError).toBeFalsy();
    // Land moves from one to the other; colors, shading and the place of the name.
    r = await call({ path: 'World', op: 'edit', removeIds: borders.length > 1 ? [JSON.parse(textOf(await call({ path: 'World', op: 'read' }))).borders[2].id] : [] });
    const area = async (name: string) => JSON.parse(textOf(await call({ path: 'World', op: 'read' }))).borders.find((b: { name: string }) => b.name === name);
    const [ash, mill] = [await area('Ash Crown'), await area('Mill March')];
    r = await call({ path: 'World', op: 'edit', updateBorders: [{ border: 'Ash Crown', add: [[[2100, 700], [2500, 700], [2500, 1200], [2100, 1200]]], color: '#12ab9F', shade: false, nameAt: [800, 1000] }] });
    expect(textOf(r)).toContain('Mill March');
    expect((await area('Ash Crown')).km2).toBeGreaterThan(ash.km2);
    expect((await area('Mill March')).km2).toBeLessThan(mill.km2);
    expect(await area('Ash Crown')).toMatchObject({ color: '#12ab9f', shade: false });
    r = await call({ path: 'World', op: 'edit', updateBorders: [{ border: 'Mill March', nameAt: [10, 10] }] });
    expect(r.isError).toBe(true);
    // A town behind a place gets the longer path.
    r = await call({ path: 'Maps/Oakport', op: 'create', scale: 'town', addPlaces: [{ name: 'Harbor', x: 400, y: 400 }], putNotes: [{ note: 'Aria', at: 'Harbor' }] });
    expect(r.isError).toBeFalsy();
    r = await call({ path: 'World', op: 'edit', updatePlaces: [{ place: 'Oakport', map: 'Maps/Oakport.osmap' }], takeOffNotes: ['Aria'] });
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(textOf(await call({ path: 'Oakport', op: 'read' }))).notes[0].locationTag).toBe('location/World/Ash-Crown/Oakport/Harbor');
    // What the user sees when asked is words, not packed data.
    expect(runtime.getActivity()[0].undoable).toBe(true);
    for (const bad of [{ addRoads: [{ kind: 'road', from: 'Nowhere', to: 'Oakport' }] }, { addStamps: [{ stamp: 'Spaceship', x: 1, y: 1 }] }, { putNotes: [{ note: 'Nobody', at: 'Oakport' }] }])
      expect((await call({ path: 'World', op: 'edit', ...bad })).isError).toBe(true);
    expect((await client.callTool({ name: 'osmium_write_note', arguments: { path: 'Maps/World.osmap', content: 'text' } })).isError).toBe(true);
    expect((await client.callTool({ name: 'osmium_read_note', arguments: { path: 'Maps/World.osmap' } })).isError).toBe(true);
    await client.close();
  }, 60_000);

  it('0.36: gives maps a style, dyes stamps, and runs lists that build themselves', async () => {
    const client = await connect();
    const call = async (args: Record<string, unknown>, name = 'osmium_map') => client.callTool({ name, arguments: args });
    let r = await call({
      path: 'Maps/Dark', op: 'create', scale: 'region', start: 'land', seed: 4, style: 'dark',
      addStamps: [{ stamp: 'Black castle', x: 900, y: 900, color: 'purple', mirror: true, turn: 15 }, { stamp: 'Compass rose', x: 300, y: 300, color: 'red' }], scatterStamps: [{ stamp: 'Oak', points: [[2600, 500]], radius: 200, color: 'gold' }],
    });
    expect(r.isError, textOf(r)).toBeFalsy();
    const raw = await vault.readFile('Maps/Dark.osmap');
    expect(raw).toContain('"style":"dark"');
    expect(raw).toMatch(/"Black castle",900,900,[\d.]+,0,0,\d+,null,null,\{"f":1,"c":6,"a":15\}/);
    expect(raw).toMatch(/"Oak".*\{"c":2\}/);
    expect(raw).not.toMatch(/"Compass rose".*\{"c"/);
    expect((await call({ path: 'Maps/Dark', op: 'edit', addStamps: [{ stamp: 'file:Stamps/none.png', x: 1, y: 1 }] })).isError).toBe(true);
    const all = JSON.parse(textOf(await call({ op: 'stamps' })));
    expect(all.packs.find((p: { name: string }) => p.name === 'Modern age').stamps).toContain('Skyscraper');
    r = await call({ path: 'Maps/Dark', op: 'edit', style: 'ink' });
    expect(await vault.readFile('Maps/Dark.osmap')).not.toContain('"style"');

    r = await call({ lines: 'from: folder Maps\nshow: folder\nsort: name' }, 'osmium_list');
    const found = JSON.parse(textOf(r));
    expect(found.count).toBeGreaterThan(0);
    expect(found.groups[0].notes[0]).toMatchObject({ folder: 'Maps' });
    const odd = JSON.parse(textOf(await call({ lines: '```list\nwhere: fnord\n```' }, 'osmium_list')));
    expect(odd.problems[0]).toContain('fnord');
    await client.close();
  }, 60_000);

  it('0.31: finds, measures, shows and decorates maps, and describes them', async () => {
    const client = await connect();
    const call = async (args: Record<string, unknown>) => client.callTool({ name: 'osmium_map', arguments: args });
    const read = async () => JSON.parse(textOf(await call({ path: 'Maps/Isle', op: 'read' })));
    let r = await call({
      path: 'Maps/Isle', op: 'create', scale: 'region', start: 'land', seed: 4, kmWide: 100, paper: 'linen', coastShadow: 40, gallery: true, corners: true, description: 'An island of **salt**.',
      addPlaces: [{ name: 'Saltmere', x: 900, y: 900 }, { name: 'Fen Gate', x: 1700, y: 1000 }], addBorders: [{ name: 'Salt March', points: [[300, 300], [2200, 300], [2200, 1800], [300, 1800]] }], putNotes: [{ note: 'Aria', at: 'Saltmere' }],
      scatterStamps: [{ stamp: 'Oak', points: [[2600, 500], [3000, 900]], radius: 200 }], addLines: [{ points: [[100, 100], [300, 200], [500, 100]] }], addStamps: [{ stamp: 'Scale across', x: 1000, y: 1500, size: 60 }],
    });
    expect(r.isError, textOf(r)).toBeFalsy();
    let m = await read();
    expect(m).toMatchObject({ about: 'Maps/Isle.md', inGallery: true, paper: 'linen', coastShadow: 40 });
    expect(m.compassAndScales).toHaveLength(4);
    expect(m.compassAndScales.find((c: { at: number[] }) => c.at[0] === 1000).shows).toBe('5 km');
    expect(m.lines).toHaveLength(1);
    expect(m.stamps).toBeGreaterThan(12);
    const about = await vault.readFile('Maps/Isle.md');
    expect(about).toContain('[[Maps/Isle.osmap]]');
    expect(about).toContain('An island of **salt**.');
    expect(JSON.parse(textOf(await call({ op: 'list' }))).maps.find((q: { path: string }) => q.path === 'Maps/Isle.osmap')).toMatchObject({ places: 2, borders: ['Salt March'], inGallery: true });
    const found = JSON.parse(textOf(await call({ op: 'find', query: 'salt' }))).found;
    expect(found.map((f: { kind: string; name: string }) => `${f.kind} ${f.name}`)).toEqual(expect.arrayContaining(['place Saltmere', 'border Salt March']));
    expect(found.find((f: { kind: string }) => f.kind === 'place').location).toBe('Isle > Salt March > Saltmere');
    const way = JSON.parse(textOf(await call({ path: 'Isle', op: 'route', from: 'Saltmere', to: 'Fen Gate' })));
    expect(way.km).toBeGreaterThanOrEqual(way.straightKm - 0.2);
    r = await call({ path: 'Isle', op: 'edit', updateBorders: [{ border: 'salt march', name: 'Salt Coast', color: 'Green' }], removeStamps: [{ x: 2800, y: 700, radius: 900, stamp: 'oak' }], paper: 'old', coastShadow: 0, gallery: false, naturalRivers: false, removeIds: [m.lines[0].id, m.compassAndScales[0].id] });
    expect(r.isError, textOf(r)).toBeFalsy();
    m = await read();
    expect(m).toMatchObject({ inGallery: false, paper: 'old', coastShadow: 0, stamps: 3, lines: [], rivers: [] });
    expect(m.borders[0]).toMatchObject({ name: 'Salt Coast', color: 'Green' });
    r = await call({ path: 'Isle', op: 'edit', naturalRivers: true });
    expect((await read()).rivers.length).toBeGreaterThan(1);
    expect((await call({ path: 'Isle', op: 'show', at: 'Nowhere' })).isError).toBe(true);
    expect((await call({ op: 'read' })).isError).toBe(true);
    await client.close();
  }, 60_000);

  it('0.19: moodboards with shapes, frames, note maps, arrows and tidying', async () => {
    const client = await connect();
    const call = (args: Record<string, unknown>) => client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/Flow', ...args } });
    let r = await call({
      op: 'create',
      addNodes: [
        { id: 's', type: 'text', shape: 'pill', text: 'Start', color: 'sage' },
        { id: 'q', type: 'text', shape: 'decision', text: 'Ready?', connectFrom: 's', style: { bold: true, align: 'center' } },
        { id: 'y', type: 'text', shape: 'step', text: 'Go', connectFrom: 'q', edgeLabel: 'Yes' },
        { id: 'n', type: 'text', shape: 'step', text: 'Wait', connectFrom: 'q', edgeLabel: 'No' },
        { id: 'f', type: 'group', label: 'Cast', x: 0, y: 900 },
        { id: 'm', type: 'map', files: ['Iron Pact'], inFrame: 'f' },
        { id: 'big', type: 'text', text: 'x', width: 700, inFrame: 'f' },
      ],
      addEdges: [{ id: 'back', fromNode: 'n', toNode: 'q', path: 'curve', dash: true, color: 'rose' }],
      tidy: { direction: 'right' },
    });
    expect(r.isError, textOf(r)).toBeFalsy();
    const read = async () => JSON.parse(await vault.readFile('Maps/Flow.canvas'));
    let d = await read();
    const at = (id: string) => d.nodes.find((n: { id: string }) => n.id === id);
    expect(at('s').x).toBeLessThan(at('q').x);
    expect(at('q').x).toBeLessThan(at('y').x);
    expect(at('m').files).toEqual(['Iron Pact.md']);
    const f = at('f');
    for (const id of ['m', 'big']) {
      expect(at(id).y).toBeGreaterThan(f.y);
      expect(at(id).x + at(id).width).toBeLessThanOrEqual(f.x + f.width);
      expect(at(id).y + at(id).height).toBeLessThanOrEqual(f.y + f.height);
    }
    expect(d.edges.find((e: { id: string }) => e.id === 'back')).toMatchObject({ path: 'curve', dash: true, color: 'rose' });

    r = await call({ op: 'edit', updateNodes: [{ id: 'q', style: { size: 20 }, color: 'amber' }], updateEdges: [{ id: 'back', path: 'elbow', label: 'again' }], removeIds: ['y'] });
    expect(r.isError, textOf(r)).toBeFalsy();
    d = await read();
    expect(at('q')).toMatchObject({ style: { bold: true, size: 20 }, color: 'amber', text: 'Ready?' });
    expect(d.edges.find((e: { id: string }) => e.id === 'back').path).toBeUndefined();
    expect(d.edges.some((e: { toNode: string }) => e.toNode === 'y')).toBe(false);
    expect(d.gone.y).toBeGreaterThan(0); // an open board removes it too
    const seen = JSON.parse(textOf(await call({ op: 'read' })));
    expect(seen.frames).toEqual([{ id: 'f', label: 'Cast' }]);
    expect(JSON.stringify(seen)).not.toContain('"mod"');

    r = await call({ op: 'edit', addNodes: [{ type: 'map', files: ['No Such Note'] }] });
    expect(r.isError).toBe(true);
    r = await call({ op: 'edit', addNodes: [{ id: 'q', type: 'text' }] });
    expect(r.isError).toBe(true);
    // A damaged board is left alone.
    await vault.writeFile('Maps/Broken.canvas', '{"nodes": [');
    r = await call({ path: 'Maps/Broken', op: 'edit', addNodes: [{ type: 'text', text: 'x' }] });
    expect(r.isError).toBe(true);
    expect(await vault.readFile('Maps/Broken.canvas')).toBe('{"nodes": [');
    // A family tree (0.35): people by name, arranged by generation.
    r = await client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/List', op: 'create', cardList: { lines: ['Lamp', 'Quay', 'Salt'], shape: 'sticky', color: 'teal', arrange: 'column' }, addNodes: [{ type: 'file', file: 'Crew.xlsx', target: 'Crew!A1:B4' }] } });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    const list = JSON.parse(await vault.readFile('Maps/List.canvas')) as { nodes: Array<{ text?: string; shape?: string; color?: string; x: number; target?: string; width: number }> };
    expect(list.nodes.map((n) => n.text)).toEqual(['Lamp', 'Quay', 'Salt', undefined]);
    expect(list.nodes.slice(0, 3).every((n) => n.shape === 'sticky' && n.color === 'teal' && n.x === list.nodes[0].x)).toBe(true);
    expect(list.nodes[3]).toMatchObject({ target: 'Crew!A1:B4', width: 576 });
    r = await client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/Sketch', op: 'create', look: { paper: 'old', quill: 'book' }, drawings: [{ strokes: [[[0, 0], [40, 30]], [[10, 60]]], color: 'rose' }] } });
    expect(r.isError).toBeFalsy();
    r = await client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/Sketch', op: 'edit', look: { paper: 'none', ink: 'blue' } } });
    r = await client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/Sketch', op: 'read' } });
    const sketch = JSON.parse((r.content as Array<{ text: string }>)[0].text);
    expect(sketch.look).toEqual({ ink: 'blue', quill: 'book' });
    expect(sketch.nodes[0].ink).toBe('a drawing of 2 strokes');
    r = await client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/House', op: 'create', family: [
      { name: 'Ada', about: '1102 – 1160', partners: ['Bram'] }, { name: 'Cor', parents: ['Ada', 'Bram'], color: 'teal' }, { name: 'Dov', parents: ['ada', 'Bram'] },
    ] } });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    const house = async () => JSON.parse(await vault.readFile('Maps/House.canvas')) as { nodes: Array<{ id: string; text?: string; y: number; person?: boolean }>; edges: Array<{ kin?: string }> };
    let fam = await house();
    expect(fam.nodes.map((n) => n.text?.split('\n')[0]).sort()).toEqual(['Ada', 'Bram', 'Cor', 'Dov']);
    expect(fam.edges.filter((e) => e.kin === 'child')).toHaveLength(4);
    const yOf = (n: string) => fam.nodes.find((x) => x.text?.startsWith(n))!.y;
    expect([yOf('Ada') === yOf('Bram'), yOf('Cor') === yOf('Dov'), yOf('Cor') > yOf('Ada')]).toEqual([true, true, true]);
    r = await client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/House', op: 'edit', family: [{ name: 'Eli', parents: ['Cor'] }] } });
    fam = await house();
    expect([fam.nodes.length, yOf('Eli') > yOf('Cor')]).toEqual([5, true]);
    r = await client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/House', op: 'edit', family: [{ name: 'Ada', parents: ['Eli'] }] } });
    expect(r.isError).toBe(true);

    r = await client.callTool({ name: 'osmium_canvas', arguments: { path: 'Maps/Mind2', op: 'create', template: 'mindmap' } });
    expect(JSON.parse(await vault.readFile('Maps/Mind2.canvas')).nodes.length).toBe(7);
    await client.close();
  }, 30_000);

  it('0.19: kanban columns and archive, note templates', async () => {
    const client = await connect();
    const k = (args: Record<string, unknown>) => client.callTool({ name: 'osmium_kanban', arguments: { path: 'Tasks', ...args } });
    await k({ op: 'create' });
    const read = async () => JSON.parse(textOf(await k({ op: 'read', archived: true })));
    let b = await read();
    const [first, second] = b.columns.map((c: { id: string }) => c.id);
    await k({ op: 'add_card', columnId: first, title: 'One' });
    await k({ op: 'color_column', columnId: first, color: 'rose' });
    await k({ op: 'move_column', columnId: first, targetIndex: 1 });
    await k({ op: 'archive_column_cards', columnId: first });
    b = await read();
    expect(b.columns[1]).toMatchObject({ id: first, color: 'rose', cards: [] });
    expect(b.archived[0]).toMatchObject({ title: 'One' });
    await k({ op: 'restore_card', cardId: b.archived[0].id, columnId: second });
    b = await read();
    expect(b.columns[0].cards[0].title).toBe('One');
    expect((await k({ op: 'delete_card', cardId: 'nope' })).isError).toBe(true);
    const n = await client.callTool({ name: 'osmium_create_note', arguments: { path: 'People/Bren', template: 'profile' } });
    expect(n.isError).toBeFalsy();
    expect(await vault.readFile('People/Bren.md')).toMatch(/# Bren/);
    expect((await client.callTool({ name: 'osmium_create_note', arguments: { path: 'X', template: 'profile', content: 'y' } })).isError).toBe(true);
    await client.close();
  }, 30_000);

  it('0.10: graph groups & views, images in notes, gallery, canvas auto-placement', async () => {
    const client = await connect();
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(
      expect.arrayContaining(['osmium_graph_settings', 'osmium_appearance', 'osmium_gallery', 'osmium_add_image', 'osmium_remove_image'])
    );

    // Graph: add a group, apply a preset and look changes, save + re-apply a view.
    let r = await client.callTool({
      name: 'osmium_graph_settings',
      arguments: { groups: { add: [{ query: 'folder:Characters', color: '#aa3344' }] }, preset: 'clusters', set: { linkOpacity: 0.3, nodeShape: 'square' }, views: { save: 'Factions' } },
    });
    expect(r.isError).toBeFalsy();
    let g = vault.getConfig()!.graph;
    expect(g.groups.some((x) => x.query === 'folder:Characters' && x.color === '#aa3344')).toBe(true);
    expect(g.linkOpacity).toBe(0.3);
    expect(g.groupClustering).toBeGreaterThan(0);
    expect(g.savedViews?.map((v) => v.name)).toContain('Factions');
    r = await client.callTool({ name: 'osmium_graph_settings', arguments: { set: { linkOpacity: 0.9 } } });
    r = await client.callTool({ name: 'osmium_graph_settings', arguments: { views: { apply: 'Factions' } } });
    g = vault.getConfig()!.graph;
    expect(g.linkOpacity).toBe(0.3);
    r = await client.callTool({ name: 'osmium_graph_settings', arguments: { set: { linkOpacity: 7 } } });
    expect(r.isError).toBe(true); // out of range

    // Images: add to a note, list in the gallery, then remove + delete.
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    ).toString('base64');
    r = await client.callTool({ name: 'osmium_add_image', arguments: { notePath: 'Aria', base64: png, position: 'afterHeading', heading: 'Allies', caption: 'Bren at the docks' } });
    expect(r.isError).toBeFalsy();
    const aria = await vault.readFile('Characters/Aria.md');
    const imgPath = /!\[\[(Attachments\/[^\]]+)\]\]/.exec(aria)?.[1];
    expect(imgPath).toBeTruthy();
    expect(aria.indexOf(`![[${imgPath}]]`)).toBeGreaterThan(aria.indexOf('## Allies'));
    expect(aria).toContain('*Bren at the docks*');
    const gal = JSON.parse(textOf(await client.callTool({ name: 'osmium_gallery', arguments: { op: 'list' } })));
    expect(gal.images.find((i: { path: string }) => i.path === imgPath)?.notes[0].path).toBe('Characters/Aria.md');
    r = await client.callTool({ name: 'osmium_add_image', arguments: { notePath: 'Aria', base64: Buffer.from('not an image').toString('base64') } });
    expect(r.isError).toBe(true);

    // Delete needs the destructive permission.
    settings = { ...settings, permissions: { ...settings.permissions, destructive: true } };
    r = await client.callTool({ name: 'osmium_remove_image', arguments: { notePath: 'Aria', image: imgPath!, then: 'delete' } });
    expect(r.isError).toBeFalsy();
    expect(await vault.readFile('Characters/Aria.md')).not.toContain(imgPath!);
    expect(vault.getSnapshot().entries.some((e) => e.path === imgPath)).toBe(false);
    settings = { ...settings, permissions: { ...settings.permissions, destructive: false } };

    // Canvas: cards without coordinates never overlap; connectFrom draws the connector.
    r = await client.callTool({
      name: 'osmium_canvas',
      arguments: { path: 'Maps/Mind', op: 'create', addNodes: [{ id: 'root', type: 'text', text: 'Aria' }] },
    });
    r = await client.callTool({
      name: 'osmium_canvas',
      arguments: {
        path: 'Maps/Mind',
        op: 'edit',
        addNodes: [
          { id: 'c1', type: 'text', text: 'Bren', connectFrom: 'root', edgeLabel: 'ally' },
          { id: 'c2', type: 'text', text: 'Iron Pact', connectFrom: 'root' },
          { id: 'c3', type: 'text', text: 'Docks' },
        ],
      },
    });
    expect(r.isError).toBeFalsy();
    const mind = JSON.parse(await vault.readFile('Maps/Mind.canvas'));
    const ov = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
      a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
    for (let i = 0; i < mind.nodes.length; i++)
      for (let j = i + 1; j < mind.nodes.length; j++) expect(ov(mind.nodes[i], mind.nodes[j])).toBe(false);
    expect(mind.edges.filter((e: { fromNode: string }) => e.fromNode === 'root')).toHaveLength(2);
    expect(mind.edges.find((e: { toNode: string }) => e.toNode === 'c1').label).toBe('ally');
    await client.close();
  }, 30_000);

  it('0.11: finds empty notes', async () => {
    await vault.writeFile('Scratch.md', '\n\n');
    await vault.writeFile('Untitled.md', '# Untitled\n');
    const client = await connect();
    const res = JSON.parse(textOf(await client.callTool({ name: 'osmium_find_empty_notes', arguments: {} })));
    const byPath = Object.fromEntries(res.notes.map((n: { path: string; kind: string }) => [n.path, n.kind]));
    expect(byPath['Scratch.md']).toBe('empty');
    expect(byPath['Untitled.md']).toBe('title-only');
    expect(byPath['Characters/Aria.md']).toBeUndefined();
    await client.close();
  }, 30_000);

  it('0.12: sets up a timeline, adds milestones in date order, finds gaps and answers queries', async () => {
    const client = await connect();
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      if (r.isError) throw new Error(textOf(r));
      return textOf(r);
    };
    await call('osmium_setup_timeline', {
      calendar: { monthsPerYear: 12, daysPerMonth: 30 },
      eras: [
        { name: 'First Age', start: 0, end: 999 },
        { name: 'Second Age', start: 1000, end: 1999 },
        { name: 'Dawn', start: 1000, end: 1199, parent: 'Second Age' },
      ],
    });
    expect(vault.getConfig()!.chronology!.calendar).toEqual({ monthsPerYear: 12, daysPerMonth: 30 });
    expect(await vault.readFile('Eras/Dawn.md')).toMatch(/tags: \[era\][\s\S]*parent: "Second Age"/);

    await vault.createNote('Metrics/Population.md', '---\ntags: [metric]\n---\n# Population\n');
    await call('osmium_set_lifespan', { path: 'Iron Pact', start: 'First Age' });
    await call('osmium_add_milestone', { path: 'Iron Pact', date: '1500', title: 'Schism', metrics: { population: 900 } });
    await call('osmium_add_milestone', { path: 'Iron Pact', date: '200-03', title: 'Founded', relations: { allied: 'Aria' } });
    const pact = await vault.readFile('Iron Pact.md');
    expect(pact.indexOf('@@ 200-03 | Founded')).toBeLessThan(pact.indexOf('@@ 1500 | Schism'));
    expect(pact).toContain('population:: 900');
    expect(pact).toContain('allied:: [[Aria]]');
    await expect(call('osmium_add_milestone', { path: 'Iron Pact', date: '1200-13' })).rejects.toThrow(/Month 13/);
    await expect(call('osmium_add_milestone', { path: 'Iron Pact', date: '1300', metrics: { mood: 3 } })).rejects.toThrow(/not a declared metric/);

    const summary = await call('osmium_chronology_summary', {});
    expect(summary).toMatch(/Iron Pact 0-… \| 1● 2● \| 2ms/);
    const gaps = JSON.parse(await call('osmium_find_gaps', { era: 'Dawn' }));
    expect(gaps.gaps[0]).toMatchObject({ era: 'Dawn', notes: ['Iron Pact'] });
    const q = JSON.parse(await call('osmium_timeline_query', { query: 'allied:[[Aria]] @ 100..300' }));
    expect(q.results.map((r: { name: string }) => r.name)).toEqual(['Iron Pact']);

    const pending = JSON.parse(await call('osmium_setup_timeline', { calendar: { monthsPerYear: 2, daysPerMonth: 10 } }));
    expect(pending.needsConfirm).toBe(true);
    expect(pending.conflicts.length).toBeGreaterThan(0);
    expect(vault.getConfig()!.chronology!.calendar.monthsPerYear).toBe(12);

    await call('osmium_create_event', { name: 'The Blight', start: '1350', end: 'Second Age' });
    expect(await vault.readFile('Events/The Blight.md')).toContain('tags: [event]');
    await client.close();
  }, 30_000);

  it('enforces review mode, permissions, the enabled switch and protected paths', async () => {
    const client = await connect();
    settings = { ...settings, approvalMode: 'review' };
    approveNext = false;
    let r = await client.callTool({ name: 'osmium_insert_text', arguments: { path: 'Iron Pact', text: 'Denied text' } });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toMatch(/declined/);
    expect(approvals.at(-1)?.after).toContain('Denied text');
    expect(await vault.readFile('Iron Pact.md')).not.toContain('Denied text');

    approveNext = true;
    r = await client.callTool({ name: 'osmium_insert_text', arguments: { path: 'Iron Pact', text: 'Approved text' } });
    expect(r.isError).toBeFalsy();
    expect(await vault.readFile('Iron Pact.md')).toContain('Approved text');

    r = await client.callTool({ name: 'osmium_delete', arguments: { path: 'Iron Pact' } });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toMatch(/destructive/);

    r = await client.callTool({ name: 'osmium_create_note', arguments: { path: '.osmium/config.json', content: '{}' } });
    expect(r.isError).toBe(true);
    r = await client.callTool({ name: 'osmium_create_note', arguments: { path: '../escape.md', content: 'x' } });
    expect(r.isError).toBe(true);

    settings = { ...settings, enabled: false };
    r = await client.callTool({ name: 'osmium_read_note', arguments: { path: 'Aria' } });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toMatch(/turned off/);
    settings = { ...settings, enabled: true, approvalMode: 'auto' };
    await client.close();
  }, 30_000);

  it('0.32: opens the export window for notes, folders and the whole vault', async () => {
    const client = await connect();
    const run = async (args: Record<string, unknown>) => {
      uiCommands.length = 0;
      const r = await client.callTool({ name: 'osmium_export', arguments: args });
      return { r, preset: uiCommands.find((c) => c.kind === 'openExport') as unknown };
    };
    expect((await run({ scope: 'characters', format: 'epub', look: 'novel' })).preset).toEqual({ kind: 'openExport', preset: { scope: 'Characters', format: 'epub', look: 'novel' } });
    expect((await run({ notes: ['Aria'], format: 'pdf' })).preset).toEqual({ kind: 'openExport', preset: { scope: 'Characters/Aria.md', paths: ['Characters/Aria.md'], format: 'pdf' } });
    expect((await run({})).preset).toEqual({ kind: 'openExport', preset: { scope: '' } });
    const missing = await run({ scope: 'No such note' });
    expect(missing.r.isError).toBe(true);
    expect(missing.preset).toBeUndefined();
    await client.close();
  });

  it('0.33: builds a book chapter by chapter, and writes text on maps', async () => {
    const client = await connect();
    const run = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      const t = (r.content as Array<{ text: string }>)[0].text;
      return { error: r.isError === true, t, json: () => JSON.parse(t) };
    };
    const made = await run('osmium_book', { op: 'create', title: 'The Quiet Lamp', shelf: 'Harbor', goal: 50000, page: 'A4; margins 30 25 30; text 12', chapters: [{ title: 'Dusk', text: 'It was late.' }, {}] });
    expect(made.error, made.t).toBe(false);
    const more = await run('osmium_book', { op: 'add_chapters', book: 'the quiet lamp', after: 'Dusk', chapters: [{ title: 'Night' }] });
    expect(more.error, more.t).toBe(false);
    let [book] = (await run('osmium_book', { op: 'list' })).json().books;
    expect(book.page).toBe('A4; margins 30 25 30; text 12; spacing 1.6');
    expect((await run('osmium_book', { op: 'edit', book: 'The Quiet Lamp', page: '160 x 240 mm' })).error).toBe(false);
    expect((await run('osmium_book', { op: 'list' })).json().books[0].page).toMatch(/^160 x 240 mm; margins /);
    expect(book).toMatchObject({ shelf: 'Harbor', goalInWords: 50000, words: 3 });
    expect(book.chapters.map((c: { title: string | null }) => c.title)).toEqual(['Dusk', 'Night', null]);
    expect((await run('osmium_book', { op: 'order', book: 'The Quiet Lamp', order: ['Night', 'Dusk'] })).error).toBe(true);
    expect((await run('osmium_book', { op: 'order', book: 'The Quiet Lamp', order: ['Night', 'Chapter 3', 'Dusk'] })).error).toBe(false);
    [book] = (await run('osmium_book', { op: 'list' })).json().books;
    expect(book.chapters.map((c: { title: string | null }) => c.title)).toEqual(['Night', null, 'Dusk']);
    const map = await run('osmium_map', { op: 'create', path: 'Maps/Named', size: '4k', start: 'land', addTexts: [{ text: 'THE REACH', x: 900, y: 700, height: 200, arch: 60, opacity: 0.6, font: 'cinzel' }] });
    expect(map.error, map.t).toBe(false);
    const edited = await run('osmium_map', { op: 'edit', path: 'Maps/Named', updateTexts: [{ id: 'the reach', turn: 20, outline: '#ffffff' }] });
    expect(edited.json().map.texts).toMatchObject([{ text: 'THE REACH', arch: 60, turn: 20, opacity: 0.6, font: 'cinzel' }]);
    // Years (0.34): what is added in 1200 is not there before, and can be given an end.
    const added = await run('osmium_map', { op: 'edit', path: 'Maps/Named', year: 1200, addPlaces: [{ name: 'Lampwick', x: 1200, y: 900 }] });
    expect(added.error, added.t).toBe(false);
    const there = async (year?: number) => (await run('osmium_map', { op: 'read', path: 'Maps/Named', ...(year === undefined ? {} : { year }) })).json().places.some((p: { name: string }) => p.name === 'Lampwick');
    expect([await there(1100), await there(1200), await there()]).toEqual([false, true, true]);
    const ends = await run('osmium_map', { op: 'edit', path: 'Maps/Named', setYears: [{ id: 'Lampwick', from: 1150, until: 1300 }] });
    expect(ends.error, ends.t).toBe(false);
    expect([await there(1100), await there(1150), await there(1299), await there(1300), await there()]).toEqual([false, true, true, false, false]);
    await client.close();
  });

  it('drops sessions on token rotation and serves an offline status when Nebulore is unreachable', async () => {
    token = generateMcpToken();
    await host.refreshCredentials();
    const ok = await connect();
    expect((await ok.listTools()).tools.length).toBeGreaterThan(10);
    await ok.close();

    const offline = await connect({ OSMIUM_MCP_ENDPOINT: path.join(tmp, 'missing.json') });
    const tools = (await offline.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(['osmium_status']);
    const r = await offline.callTool({ name: 'osmium_status', arguments: {} });
    expect(textOf(r)).toMatch(/not reachable/);
    await offline.close();
  }, 30_000);

  it('builds a valid .mcpb bundle without secrets', async () => {
    const out = path.join(tmp, 'osmium.mcpb');
    await buildMcpb({ shimSourcePath: shimPath, iconPath: path.join(root, 'build/icon.png'), version: '0.8.0', outPath: out });
    const AdmZip = (await import('adm-zip')).default;
    const zip = new AdmZip(out);
    const names = zip.getEntries().map((e) => e.entryName).sort();
    expect(names).toEqual(['icon.png', 'manifest.json', 'server/osmium-mcp-shim.js']);
    const manifest = JSON.parse(zip.readAsText('manifest.json'));
    expect(manifest).toMatchObject(buildMcpbManifest('0.8.0', true));
    expect(zip.readAsText('server/osmium-mcp-shim.js')).not.toContain(token);
  });
});
