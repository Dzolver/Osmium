import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Download,
  FolderOpen,
  KeyRound,
  RotateCcw,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import type {
  McpActivityEntry,
  McpApprovalMode,
  McpPermission,
  McpStatus,
} from '../../../shared/mcp';

const PERMISSIONS: Array<{ key: McpPermission; label: string; description: string }> = [
  {
    key: 'read',
    label: 'Read',
    description: 'Search, read notes, links, graph, history, and see what you have open.',
  },
  {
    key: 'write',
    label: 'Write',
    description: 'Create and edit notes, properties, tables, canvases and kanban boards.',
  },
  {
    key: 'destructive',
    label: 'Rename, move & delete',
    description: 'Rename or move files (links are updated) and move files to the trash.',
  },
  {
    key: 'ui',
    label: 'Control the window',
    description: 'Open notes, show the graph, switch view mode, edit your current selection.',
  },
];

const sectionLabel: React.CSSProperties = {
  fontSize: 11.5,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  color: 'var(--text-muted)',
  marginBottom: 10,
};

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="plugin-copy-row">
      <div className="plugin-copy-label">{label}</div>
      <div className="plugin-copy-box">
        <code>{value}</code>
        <button
          className="icon-btn"
          title="Copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              // clipboard unavailable
            }
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </div>
    </div>
  );
}

function timeAgo(at: number): string {
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return new Date(at).toLocaleTimeString();
}

export const McpPluginPanel: React.FC<{ onToast?: (msg: string) => void }> = ({ onToast }) => {
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [activity, setActivity] = useState<McpActivityEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    void window.osmium.mcpGetStatus().then(setStatus);
    void window.osmium.mcpGetActivity().then(setActivity);
    const offS = window.osmium.onMcpStatus(setStatus);
    const offA = window.osmium.onMcpActivity(setActivity);
    return () => {
      offS();
      offA();
    };
  }, []);

  const save = useCallback(async (partial: Parameters<typeof window.osmium.mcpSaveSettings>[0]) => {
    setBusy(true);
    try {
      setStatus(await window.osmium.mcpSaveSettings(partial));
    } finally {
      setBusy(false);
    }
  }, []);

  if (!status) return <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Loading plugins…</div>;
  const { settings } = status;

  const undo = async (entry: McpActivityEntry) => {
    let res = await window.osmium.mcpUndo(entry.id);
    if (!res.ok && /edited since/.test(res.message) && window.confirm(res.message)) {
      res = await window.osmium.mcpUndo(entry.id, true);
    }
    onToast?.(res.message);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="plugin-card">
        <div className="plugin-card-head">
          <div className="plugin-icon">
            <Bot size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>Claude (MCP)</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              Let Claude Desktop or Claude Code read and work in this vault, on this computer only.
            </div>
          </div>
          <label className="plugin-switch" title={settings.enabled ? 'Turn off' : 'Turn on'}>
            <input
              type="checkbox"
              checked={settings.enabled}
              disabled={busy}
              onChange={(e) => void save({ enabled: e.target.checked })}
            />
            <span />
          </label>
        </div>

        <div className="plugin-status-line">
          <span className={`plugin-dot ${status.running ? 'on' : ''}`} />
          {status.running
            ? status.clients.length
              ? `Connected: ${status.clients.map((c) => c.name).join(', ')}`
              : 'Ready, waiting for Claude to connect'
            : settings.enabled
              ? 'Starting…'
              : 'Off'}
          {status.error && <span style={{ color: 'var(--accent-rose)' }}> · {status.error}</span>}
        </div>
      </section>

      <section>
        <div style={sectionLabel}>Connect Claude</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="low-btn"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await window.osmium.mcpInstallClaudeDesktop();
                onToast?.(
                  res.opened
                    ? 'Opening the installer in Claude Desktop. Click Install there.'
                    : 'Claude Desktop isn’t installed or didn’t open the file. The bundle is shown in your file manager.'
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <Download size={14} /> Install in Claude Desktop
          </button>
          <button className="low-btn" onClick={() => void window.osmium.mcpRevealBundle()}>
            <FolderOpen size={14} /> Show bundle file
          </button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8, lineHeight: 1.5 }}>
          Using Claude Code or another MCP client? Turn the plugin on, then run:
        </div>
        {status.clientCommands && settings.enabled && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
            <CopyRow label="Claude Code" value={status.clientCommands.claudeCode} />
            <button className="link-btn" onClick={() => setShowAdvanced((v) => !v)}>
              {showAdvanced ? 'Hide' : 'Show'} other options
            </button>
            {showAdvanced && (
              <>
                <CopyRow label="Claude Code without Node.js installed" value={status.clientCommands.claudeCodeNoNode} />
                <CopyRow label="Other MCP clients (JSON config)" value={status.clientCommands.genericJson} />
              </>
            )}
          </div>
        )}
      </section>

      <section>
        <div style={sectionLabel}>When Claude makes a change</div>
        <div className="plugin-segment">
          {(
            [
              ['review', 'Ask me first', 'See a preview of every change and approve or deny it.'],
              ['auto', 'Apply automatically', 'Changes apply right away. Each one is logged and can be undone.'],
            ] as Array<[McpApprovalMode, string, string]>
          ).map(([mode, label, hint]) => (
            <button
              key={mode}
              className={`plugin-segment-btn ${settings.approvalMode === mode ? 'active' : ''}`}
              onClick={() => void save({ approvalMode: mode })}
            >
              <div style={{ fontWeight: 600, fontSize: 13 }}>{label}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>{hint}</div>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div style={sectionLabel}>What Claude can do</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {PERMISSIONS.map((p) => (
            <label key={p.key} className="plugin-perm">
              <input
                type="checkbox"
                checked={settings.permissions[p.key]}
                onChange={(e) => void save({ permissions: { ...settings.permissions, [p.key]: e.target.checked } })}
              />
              <div>
                <div style={{ fontSize: 13, fontWeight: 500 }}>{p.label}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{p.description}</div>
              </div>
            </label>
          ))}
        </div>
        <div className="plugin-note">
          <ShieldCheck size={14} />
          <span>
            Claude only reaches Osmium through a private connection on this computer. It can’t change
            Osmium’s own settings or the hidden <code>.osmium</code> folder, and edits are saved in each
            note’s history as “Claude (MCP)”.
          </span>
        </div>
      </section>

      <section>
        <div style={{ ...sectionLabel, display: 'flex', justifyContent: 'space-between' }}>
          <span>Recent activity</span>
        </div>
        {activity.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Nothing yet.</div>
        ) : (
          <div className="plugin-activity">
            {activity.slice(0, 40).map((a) => (
              <div key={a.id} className={`plugin-activity-row ${a.status}`}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="plugin-activity-summary" title={a.summary}>
                    {a.summary}
                  </div>
                  <div className="plugin-activity-meta">
                    {a.status === 'applied' ? 'Done' : a.status === 'denied' ? 'Declined' : a.status === 'undone' ? 'Undone' : 'Failed'}
                    {a.error ? ` · ${a.error}` : ''} · {timeAgo(a.at)}
                  </div>
                </div>
                {a.undoable && a.status === 'applied' && (
                  <button className="low-btn" title="Undo this change" onClick={() => void undo(a)}>
                    <Undo2 size={13} /> Undo
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div style={sectionLabel}>Security</div>
        <button
          className="low-btn"
          onClick={async () => {
            if (window.confirm('Disconnect all Claude sessions and issue a new access key? Connected apps will reconnect automatically.')) {
              setStatus(await window.osmium.mcpRotateToken());
              onToast?.('New access key issued. Existing sessions were disconnected.');
            }
          }}
        >
          <KeyRound size={14} /> Reset access key
        </button>
        <button
          className="low-btn"
          style={{ marginLeft: 8 }}
          onClick={() => void save({ permissions: { read: true, write: true, destructive: false, ui: true }, approvalMode: 'review' })}
        >
          <RotateCcw size={14} /> Restore safe defaults
        </button>
      </section>
    </div>
  );
};
