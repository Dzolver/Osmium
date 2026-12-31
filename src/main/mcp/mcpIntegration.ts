/**
 * Wires the Claude (MCP) plugin into the Electron main process: settings persistence, the local
 * transport host, the policy runtime, renderer round-trips (approvals + UI commands), and the
 * IPC surface used by Settings → Plugins.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app, net, shell, type BrowserWindow } from 'electron';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  normalizeMcpSettings,
  type McpActivityEntry,
  type McpApprovalDecision,
  type McpApprovalRequest,
  type McpSettings,
  type McpStatus,
  type McpUiCommand,
  type McpUiRequest,
} from '../../shared/mcp';
import type { SheetFile } from '../../shared/ipc';
import type { AppConfig, GraphSettings, MapIndexEntry } from '../../shared/types';
import { MAX_IMAGE_BYTES, sniffImageType } from '../../shared/images';
import { resolveAppearance } from '../../shared/themes';
import { resolveFont } from '../../shared/fonts';
import { cleanNoteMargins, cleanTextStyles, type TextStyleId } from '../../shared/textStyles';
import { cleanBookPage } from '../../shared/book/page';
import { clampUiScale } from '../../shared/uiScale';
import { getRevisionContent, listNoteRevisions } from '../services/syncHistoryService';
import type { VaultService } from '../services/vaultService';
import { invokeInternal, secureHandle } from '../security';
import { buildMcpb } from './mcpBundle';
import { generateMcpToken, McpHost } from './mcpHost';
import { McpRuntime } from './mcpRuntime';
import { createOsmiumMcpServer, type McpVaultReader } from './mcpTools';

export interface McpIntegrationDeps {
  vaultService: VaultService;
  getWindow: () => BrowserWindow | null;
  readAppConfig: () => Promise<AppConfig>;
  writeAppConfig: (cfg: AppConfig) => Promise<void>;
  /** Sync-aware write attributed to Claude in note history. */
  writeVaultFileAsClaude: (relPath: string, content: string) => Promise<void>;
  appVersion: () => string;
  /** Resize the open window's interface. */
  applyUiScale?: (scale: number) => void;
}

/** A font name/id as stored in settings (catalog id, or a plain system font name). */
function fontSettingValue(v: string): string | undefined {
  const f = resolveFont(v);
  if (!f) return undefined;
  return f.id.startsWith('system:') ? f.family : f.id;
}

const APPROVAL_TIMEOUT_MS = 5 * 60_000;
const UI_TIMEOUT_MS = 15_000;

export function setupMcpIntegration(deps: McpIntegrationDeps) {
  let settings: McpSettings = normalizeMcpSettings(undefined);
  let token = '';
  let lastError: string | undefined;
  const pending = new Map<string, { resolve: (v: unknown) => void; timer: NodeJS.Timeout }>();

  const send = (channel: string, payload: unknown) => {
    const w = deps.getWindow();
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
  };

  const askRenderer = <T,>(req: Omit<McpUiRequest, 'id'>, timeoutMs: number, fallback: T): Promise<T> => {
    const w = deps.getWindow();
    if (!w || w.isDestroyed()) return Promise.resolve(fallback);
    const id = crypto.randomUUID();
    return new Promise<T>((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resolve(fallback);
      }, timeoutMs);
      pending.set(id, { resolve: resolve as (v: unknown) => void, timer });
      w.webContents.send('osmium:mcpUiRequest', { ...req, id } satisfies McpUiRequest);
    });
  };

  const appRoot = () => process.env.OSMIUM_APP_ROOT || path.resolve(__dirname, '..');
  const bundledRoot = () => process.env.OSMIUM_BUNDLED_ROOT || appRoot();
  const shimSource = () => path.join(appRoot(), 'dist-electron', 'osmium-mcp-shim.js');

  const runtime = new McpRuntime({
    getSettings: () => settings,
    hasVault: () => !!deps.vaultService.getVaultPath(),
    fileExists: (p) => {
      if (!deps.vaultService.getVaultPath()) return false;
      const lower = p.toLowerCase();
      return deps.vaultService.getSnapshot().entries.some((e) => e.path.toLowerCase() === lower);
    },
    readFile: (p) => deps.vaultService.readFile(p),
    writeFile: async (p, c) => {
      await deps.writeVaultFileAsClaude(p, c);
      deps.vaultService.emitSnapshotRefresh([{ eventType: 'change', path: p, external: false }]);
    },
    createFile: async (p, c) => {
      let finalPath = p;
      if (p.toLowerCase().endsWith('.md')) {
        const res = await invokeInternal<{ path: string }>('osmium:createNote', p, c);
        finalPath = res.path;
      } else {
        await deps.writeVaultFileAsClaude(p, c);
      }
      deps.vaultService.emitSnapshotRefresh([{ eventType: 'add', path: finalPath, external: false }]);
      return finalPath;
    },
    trashFile: async (p) => {
      await invokeInternal('osmium:deleteEntry', p);
      deps.vaultService.emitSnapshotRefresh([{ eventType: 'unlink', path: p, external: false }]);
    },
    requestApproval: async (approval: McpApprovalRequest) => {
      const w = deps.getWindow();
      if (w && !w.isDestroyed()) {
        if (w.isMinimized()) w.restore();
        w.flashFrame(true);
      }
      return askRenderer<McpApprovalDecision>({ type: 'approval', approval }, APPROVAL_TIMEOUT_MS, { approved: false });
    },
    runUi: async (command: McpUiCommand) => {
      const res = await askRenderer<{ ok: boolean; result?: unknown; error?: string } | null>(
        { type: 'command', command },
        UI_TIMEOUT_MS,
        null
      );
      if (!res) throw new Error('The Nebulore window did not respond (is it open?).');
      if (!res.ok) throw new Error(res.error || 'The Nebulore window could not complete that action.');
      return res.result;
    },
    onActivity: (entries: McpActivityEntry[]) => send('osmium:mcpActivity', entries),
  });

  const vaultRoot = () => {
    const root = deps.vaultService.getVaultPath();
    if (!root) throw new Error('No vault is open in Nebulore.');
    return root;
  };

  const reader: McpVaultReader = {
    snapshot: () => (deps.vaultService.getVaultPath() ? deps.vaultService.getSnapshot() : null),
    readFile: (p) => deps.vaultService.readFile(p),
    readSheet: async (p) => (await invokeInternal<SheetFile>('osmium:readSheet', p)).bytes,
    search: (q) => deps.vaultService.searchVault(q),
    unlinkedMentions: (p) => deps.vaultService.getUnlinkedMentions(p),
    graph: (s, c) => deps.vaultService.getGraphData(s, c),
    history: (p) => listNoteRevisions(vaultRoot(), p),
    revisionContent: (p, id) => getRevisionContent(vaultRoot(), p, id),
    ops: {
      editSheet: async (p, edits, create) => {
        const res = await askRenderer<{ ok: boolean; result?: { path: string }; error?: string } | null>({ type: 'command', command: { kind: 'editSheet', path: p, edits, create } }, 40_000, null);
        if (!res) throw new Error('The Nebulore window did not respond (is it open?).');
        if (!res.ok) throw new Error(res.error || 'The sheet could not be changed.');
        return res.result?.path ?? p;
      },
      createFolder: async (p) => void (await invokeInternal('osmium:createFolder', p)),
      setCalendar: async (calendar) => invokeInternal('osmium:setChronologyCalendar', calendar),
      rename: async (a, b, u) => void (await invokeInternal('osmium:renameEntry', a, b, u)),
      move: async (a, f, u) => void (await invokeInternal('osmium:moveEntry', a, f, u)),
      trash: async (p) => void (await invokeInternal('osmium:deleteEntry', p)),
      linkUnlinkedMention: async (s, a, b, t) => void (await invokeInternal('osmium:linkUnlinkedMention', s, a, b, t)),
      loadImage: async (source) => {
        let bytes: Uint8Array;
        if (source.base64) {
          bytes = Buffer.from(source.base64.replace(/^data:[^,]*,/, ''), 'base64');
        } else if (source.url) {
          const u = new URL(source.url);
          if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) image URLs are supported.');
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 20_000);
          try {
            const res = await net.fetch(u.toString(), { signal: controller.signal });
            if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
            const len = Number(res.headers.get('content-length')) || 0;
            if (len > MAX_IMAGE_BYTES) throw new Error('Image is larger than 40 MB.');
            bytes = new Uint8Array(await res.arrayBuffer());
          } finally {
            clearTimeout(timer);
          }
        } else if (source.filePath) {
          if (!path.isAbsolute(source.filePath)) throw new Error('filePath must be an absolute path on this computer.');
          const stat = await fs.stat(source.filePath);
          if (!stat.isFile()) throw new Error('filePath is not a file.');
          if (stat.size > MAX_IMAGE_BYTES) throw new Error('Image is larger than 40 MB.');
          bytes = new Uint8Array(await fs.readFile(source.filePath));
        } else {
          throw new Error('Give an image url, filePath or base64.');
        }
        if (bytes.length > MAX_IMAGE_BYTES) throw new Error('Image is larger than 40 MB.');
        // Only real images get through (never arbitrary files).
        if (!sniffImageType(bytes)) throw new Error('That is not a supported image (PNG, JPEG, GIF, WebP, BMP, SVG or AVIF).');
        return bytes;
      },
      saveImage: async (bytes, notePath) => {
        let data = bytes;
        try {
          // Compress in the window (Chromium WebP encoder). If the window can't, keep the original.
          const res = await askRenderer<{ ok: boolean; result?: { base64: string } } | null>(
            { type: 'command', command: { kind: 'prepareImage', base64: Buffer.from(bytes).toString('base64') } },
            UI_TIMEOUT_MS,
            null
          );
          if (res?.ok && res.result?.base64) {
            const out = new Uint8Array(Buffer.from(res.result.base64, 'base64'));
            if (sniffImageType(out)) data = out;
          }
        } catch {
          /* keep original */
        }
        const saved = await invokeInternal<{ path: string }>('osmium:saveImageAttachment', data, notePath);
        deps.vaultService.emitSnapshotRefresh([{ eventType: 'add', path: saved.path, external: false }]);
        return saved.path;
      },
      deleteImage: async (p) => {
        await invokeInternal('osmium:deleteImagePermanently', p);
        deps.vaultService.emitSnapshotRefresh([{ eventType: 'unlink', path: p, external: false }]);
      },
      galleryMaps: async () => (await invokeInternal<MapIndexEntry[]>('osmium:getMapIndex')).filter((m) => m.gallery).map((m) => ({ path: m.path, about: m.about ?? null })),
      setAppearance: async (patch) => {
        const cfg = await deps.readAppConfig();
        const theme = cfg.theme ?? ({} as NonNullable<AppConfig['theme']>);
        const { editorFont, theme: presetId, uiScale, textStyles, noteMargins, bookPage, ...appearancePatch } = patch;
        const appearance = resolveAppearance({ ...resolveAppearance(theme.appearance), ...appearancePatch });
        const next: AppConfig = {
          ...cfg,
          theme: { ...theme, ...(presetId ? { presetId, customColors: {} } : {}), appearance },
          ...(uiScale !== undefined ? { uiScale: clampUiScale(uiScale) } : {}),
          ...(textStyles
            ? {
                textStyles: cleanTextStyles({
                  ...cfg.textStyles,
                  ...Object.fromEntries(Object.entries(textStyles).map(([k, v]) => [k, { ...cfg.textStyles?.[k as TextStyleId], ...v }])),
                }),
              }
            : {}),
          ...(noteMargins ? { noteMargins: cleanNoteMargins({ ...cleanNoteMargins(cfg.noteMargins), ...noteMargins }) } : {}),
          ...(bookPage ? { bookPage: cleanBookPage({ ...cleanBookPage(cfg.bookPage), ...bookPage }) } : {}),
          ...(editorFont !== undefined ? { editorFont: fontSettingValue(editorFont) ?? cfg.editorFont } : {}),
        };
        await deps.writeAppConfig(next);
        send('osmium:appConfigChanged', next);
        if (uiScale !== undefined) deps.applyUiScale?.(next.uiScale ?? uiScale);
        return { style: appearance.style, editorFont: next.editorFont ?? 'inter', theme: next.theme?.presetId, uiScale: next.uiScale };
      },
      saveGraphSettings: async (graph: GraphSettings) => {
        const cfg = deps.vaultService.getConfig();
        if (!cfg) return;
        await invokeInternal('osmium:saveVaultConfig', { ...cfg, graph });
        // Tell the open window so the graph (colours, groups, look) updates immediately.
        send('osmium:vaultConfigChanged', deps.vaultService.getConfig() ?? { ...cfg, graph });
      },
    },
  };

  const host = new McpHost({
    appVersion: deps.appVersion(),
    exePath: process.execPath,
    // In development Electron needs the app path; packaged builds launch the exe directly.
    exeArgs: app.isPackaged ? [] : [app.getAppPath()],
    getToken: () => token,
    shimSourcePath: shimSource(),
    createServer: (client) =>
      createOsmiumMcpServer({ runtime, reader, clientId: () => client.id }, deps.appVersion(), McpServer),
    onClientsChanged: () => send('osmium:mcpStatus', status()),
  });

  function clientCommands(): McpStatus['clientCommands'] {
    const shim = host.installedShimPath;
    const q = (s: string) => `"${s.replace(/"/g, '\\"')}"`;
    return {
      claudeCode: `claude mcp add osmium --scope user -- node ${q(shim)}`,
      claudeCodeNoNode: `claude mcp add osmium --scope user --env ELECTRON_RUN_AS_NODE=1 -- ${q(process.execPath)} ${q(shim)}`,
      genericJson: JSON.stringify({ mcpServers: { osmium: { command: 'node', args: [shim] } } }, null, 2),
    };
  }

  function status(): McpStatus {
    return {
      settings,
      running: host.isRunning(),
      endpoint: host.getEndpoint(),
      clients: host.getClients(),
      shimPath: host.isRunning() ? host.installedShimPath : null,
      clientCommands: clientCommands(),
      error: lastError,
    };
  }

  async function persist(next: Partial<AppConfig>) {
    const cfg = await deps.readAppConfig();
    await deps.writeAppConfig({ ...cfg, ...next });
  }

  async function applyRunningState() {
    lastError = undefined;
    try {
      if (settings.enabled && !host.isRunning()) await host.start();
      if (!settings.enabled && host.isRunning()) {
        await host.stop();
        runtime.clearSessionTrust();
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    send('osmium:mcpStatus', status());
  }

  async function init() {
    const cfg = await deps.readAppConfig();
    settings = normalizeMcpSettings(cfg.mcp);
    token = cfg.mcpToken || generateMcpToken();
    if (!cfg.mcpToken) await persist({ mcpToken: token });
    await applyRunningState();
  }

  function registerIpc() {
    secureHandle('osmium:mcpGetStatus', () => status());
    secureHandle('osmium:mcpGetActivity', () => runtime.getActivity());
    secureHandle('osmium:mcpSaveSettings', async (_e, partial: Partial<McpSettings>) => {
      settings = normalizeMcpSettings({
        ...settings,
        ...partial,
        permissions: { ...settings.permissions, ...(partial?.permissions ?? {}) },
      });
      await persist({ mcp: settings });
      if (settings.approvalMode === 'review') runtime.clearSessionTrust();
      await applyRunningState();
      return status();
    });
    secureHandle('osmium:mcpRotateToken', async () => {
      token = generateMcpToken();
      await persist({ mcpToken: token });
      runtime.clearSessionTrust();
      await host.refreshCredentials();
      send('osmium:mcpStatus', status());
      return status();
    });
    secureHandle('osmium:mcpInstallClaudeDesktop', async () => {
      if (!settings.enabled) await (async () => {
        settings = { ...settings, enabled: true };
        await persist({ mcp: settings });
        await applyRunningState();
      })();
      const outDir = path.join(app.getPath('userData'), 'mcp');
      await fs.mkdir(outDir, { recursive: true });
      const out = await buildMcpb({
        shimSourcePath: shimSource(),
        iconPath: path.join(bundledRoot(), 'build', 'icon.png'),
        version: deps.appVersion().replace(/[^0-9.]/g, '') || '0.0.0',
        outPath: path.join(outDir, 'Nebulore.mcpb'),
      });
      // Opens with Claude Desktop (registered handler for .mcpb), which shows its install dialog.
      const err = await shell.openPath(out);
      if (err) shell.showItemInFolder(out);
      return { path: out, opened: !err, error: err || undefined };
    });
    secureHandle('osmium:mcpRevealBundle', async () => {
      const out = path.join(app.getPath('userData'), 'mcp', 'Nebulore.mcpb');
      shell.showItemInFolder(out);
    });
    secureHandle('osmium:mcpUndo', (_e, entryId: string, force?: boolean) => runtime.undoActivity(String(entryId), !!force));
    secureHandle('osmium:mcpUiRespond', (_e, id: string, payload: unknown) => {
      const p = pending.get(String(id));
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(String(id));
      p.resolve(payload);
    });
  }

  return {
    init,
    registerIpc,
    stop: () => host.stop(),
    status,
  };
}
