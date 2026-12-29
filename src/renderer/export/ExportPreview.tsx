import React, { Suspense, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide-react';
import { ExportCancelled, type Made } from './makeExport';

// Only loaded when a preview is shown
const load = () => import('./PdfPage');
const PdfPage = React.lazy(load);

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'The export did not work.').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');

/** The pages of what would be exported now, one at a time (0.33.1). */
export const ExportPreview: React.FC<{
  /** Changes with everything that changes the pages. */
  what: string;
  /** A new one starts at page 1 again. */
  scope: string;
  make: (progress: (share: number, text: string) => void, signal: AbortSignal) => Promise<Made>;
  /** So many notes that it is only made when asked for. */
  large: number | null;
  /** While the file itself is being made. */
  paused: boolean;
  hint: string;
  big: boolean;
  onBig: (on: boolean) => void;
}> = ({ what, scope, make, large, paused, hint, big, onBig }) => {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [made, setMade] = useState('');
  const [asked, setAsked] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState<string | null>(null);
  const run = useRef(make);
  run.current = make;

  useEffect(() => void load().catch(() => undefined), []);
  useEffect(() => setPage(1), [scope]);
  const wait = large !== null && asked !== what;
  useEffect(() => {
    if (paused || wait || made === what) return;
    const ctl = new AbortController();
    setError('');
    let told = 0;
    // Not for every letter of the title
    const timer = window.setTimeout(async () => {
      setBusy('Making the preview');
      try {
        const m = await run.current((_share, text) => {
          if (ctl.signal.aborted || performance.now() - told < 150) return;
          told = performance.now();
          setBusy(text);
        }, ctl.signal);
        if (ctl.signal.aborted) return;
        setBytes(m.bytes);
        setMade(what);
        setBusy(null);
      } catch (err) {
        if (ctl.signal.aborted || err instanceof ExportCancelled) return;
        setError(errorText(err));
        setBusy(null);
      }
    }, 450);
    return () => {
      clearTimeout(timer);
      ctl.abort();
      setBusy(null);
    };
  }, [what, wait, paused, made]);

  const go = (n: number) => pages > 0 && setPage(Math.min(pages, Math.max(1, n)));
  const enter = () => {
    if (typed === null) return;
    const n = parseInt(typed, 10);
    if (Number.isFinite(n)) go(n);
    setTyped(null);
  };
  const at = Math.min(page, Math.max(1, pages));
  const stale = bytes !== null && made !== what;
  return (
    <section
      className="export-preview"
      aria-label="Preview"
      tabIndex={-1}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).tagName === 'INPUT') return;
        const to = { ArrowLeft: at - 1, PageUp: at - 1, ArrowRight: at + 1, PageDown: at + 1, Home: 1, End: pages }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        go(to);
      }}
    >
      <div className={`preview-pages${stale ? ' stale' : ''}`}>
        {error ? (
          <p className="nd-error" role="alert">{error}</p>
        ) : wait && !bytes ? (
          <div className="preview-ask">
            <p>{large} notes: the preview can take a minute.</p>
            <button type="button" className="low-btn" onClick={() => setAsked(what)}>Make the preview</button>
          </div>
        ) : bytes ? (
          <Suspense fallback={null}>
            <PdfPage bytes={bytes} page={at} onPages={(n) => { setPages(n); setPage((p) => Math.min(p, n)); }} onError={setError} />
          </Suspense>
        ) : null}
        {busy !== null && <span className="preview-busy" role="status">{busy}…</span>}
        {wait && stale && busy === null && (
          <button type="button" className="low-btn preview-again" onClick={() => setAsked(what)}>Update the preview</button>
        )}
      </div>
      <div className="preview-bar">
        <button type="button" className="icon-btn" title="Page before (←)" aria-label="Page before" disabled={at <= 1} onClick={() => go(at - 1)}><ChevronLeft size={18} /></button>
        <label>
          <span>Page</span>
          <input
            className="low-input"
            inputMode="numeric"
            aria-label="Page number"
            disabled={!pages}
            value={typed ?? (pages ? String(at) : '')}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 5))}
            onBlur={enter}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                // Not the button that exports
                e.preventDefault();
                enter();
                e.currentTarget.select();
              } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                setTyped(null);
                go(at + (e.key === 'ArrowUp' ? -1 : 1));
              }
            }}
          />
          <span>of {pages ? pages.toLocaleString() : '–'}</span>
        </label>
        <button type="button" className="icon-btn" title="Next page (→)" aria-label="Next page" disabled={!pages || at >= pages} onClick={() => go(at + 1)}><ChevronRight size={18} /></button>
        <button type="button" className="icon-btn preview-big" title={big ? 'Back to the settings' : 'Larger preview'} aria-label={big ? 'Back to the settings' : 'Larger preview'} aria-pressed={big} onClick={() => onBig(!big)}>{big ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
      </div>
      {hint && <p className="preview-hint">{hint}</p>}
    </section>
  );
};
