import React, { useEffect, useMemo } from 'react';
import { Bot, Check, X } from 'lucide-react';
import { computeLineDiff } from '../../../shared/sync/syncDiff';
import type { McpApprovalDecision, McpApprovalRequest } from '../../../shared/mcp';

interface Props {
  request: McpApprovalRequest;
  queued: number;
  onDecide: (decision: McpApprovalDecision) => void;
}

const PERMISSION_LABEL: Record<string, string> = {
  write: 'Edit',
  destructive: 'Rename / move / delete',
  ui: 'Window control',
  read: 'Read',
};

export const McpApprovalModal: React.FC<Props> = ({ request, queued, onDecide }) => {
  const diff = useMemo(() => {
    if (request.before === undefined || request.after === undefined) return null;
    return computeLineDiff(request.before, request.after);
  }, [request.before, request.after]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDecide({ approved: false });
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onDecide({ approved: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDecide]);

  const isNewFile = request.before === '' && request.after !== undefined;

  return (
    <div className="modal-backdrop mcp-approval-backdrop">
      <div className="modal-card mcp-approval-card" role="dialog" aria-modal="true" aria-label="Claude wants to make a change">
        <div className="mcp-approval-head">
          <div className="plugin-icon">
            <Bot size={16} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14.5, fontWeight: 600 }}>Claude wants to make a change</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>{request.summary}</div>
          </div>
          <span className={`mcp-perm-pill ${request.permission}`}>{PERMISSION_LABEL[request.permission] ?? request.permission}</span>
        </div>

        <div className="mcp-approval-body">
          {request.detail && <pre className="mcp-approval-detail">{request.detail}</pre>}
          {diff && (
            <>
              <div className="mcp-diff-stats">
                {isNewFile ? 'New file' : request.path}
                <span className="add">+{diff.linesAdded}</span>
                <span className="remove">−{diff.linesRemoved}</span>
              </div>
              <div className="mcp-diff">
                {diff.diffLines.slice(0, 1500).map((l, i) => (
                  <div key={i} className={`mcp-diff-line ${l.type}`}>
                    <span className="mcp-diff-gutter">{l.type === 'add' ? '+' : l.type === 'remove' ? '−' : ' '}</span>
                    <span>{l.text || ' '}</span>
                  </div>
                ))}
                {diff.diffLines.length > 1500 && (
                  <div className="mcp-diff-line context">… {diff.diffLines.length - 1500} more lines</div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="mcp-approval-actions">
          <span style={{ fontSize: 12, color: 'var(--text-muted)', marginRight: 'auto' }}>
            {queued > 0 ? `${queued} more waiting` : 'Ctrl+Enter to approve · Esc to deny'}
          </span>
          <button className="low-btn" onClick={() => onDecide({ approved: false })}>
            <X size={14} /> Deny
          </button>
          <button className="low-btn" onClick={() => onDecide({ approved: true, trustSession: true })} title="Approve this and all further changes from this Claude session until Osmium restarts">
            Allow for this session
          </button>
          <button className="low-btn primary" autoFocus onClick={() => onDecide({ approved: true })}>
            <Check size={14} /> Approve
          </button>
        </div>
      </div>
    </div>
  );
};
