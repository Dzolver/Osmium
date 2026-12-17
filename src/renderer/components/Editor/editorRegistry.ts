/**
 * Tracks live CodeMirror editors so Claude (MCP) can read the user's selection and apply edits
 * through the editor itself — preserving the editor's undo history, live sync and unsaved text.
 */
import type { EditorView } from '@codemirror/view';

const views = new Map<string, EditorView>();
let lastFocused: string | null = null;

export function registerEditorView(notePath: string, view: EditorView): () => void {
  views.set(notePath, view);
  const onFocus = () => {
    lastFocused = notePath;
  };
  view.contentDOM.addEventListener('focus', onFocus);
  if (!lastFocused) lastFocused = notePath;
  return () => {
    view.contentDOM.removeEventListener('focus', onFocus);
    if (views.get(notePath) === view) views.delete(notePath);
    if (lastFocused === notePath) lastFocused = null;
  };
}

/** Prefer the editor for the active tab; fall back to the last focused one. */
export function getEditorView(preferredPath?: string | null): { path: string; view: EditorView } | null {
  if (preferredPath && views.has(preferredPath)) return { path: preferredPath, view: views.get(preferredPath)! };
  if (lastFocused && views.has(lastFocused)) return { path: lastFocused, view: views.get(lastFocused)! };
  return null;
}
