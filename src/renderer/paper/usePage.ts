import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { activeVision } from '../../shared/colorVision';
import { resolveFont } from '../../shared/fonts';
import { handFont, isDarkPaper, pageColors, paperInfo, type PageLook } from '../../shared/paper';
import { quillLine } from '../../shared/quill';
import { TILE, usePaperTile } from './texture';

/** What the theme decides about paper: E-ink screens keep their plain page, color-blind safe themes their accents. */
function useTheme(): { eink: boolean; vision: ReturnType<typeof activeVision>; text: string } {
  const read = () => `${document.documentElement.dataset.appearance === 'eink'}|${activeVision() ?? ''}|${document.documentElement.style.getPropertyValue('--text-primary').trim() || '#c8cdd6'}`;
  const [key, setKey] = useState(read);
  useEffect(() => {
    const o = new MutationObserver(() => setKey(read()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-appearance', 'data-color-vision', 'style'] });
    setKey(read());
    return () => o.disconnect();
  }, []);
  const [eink, vision, text] = key.split('|');
  return { eink: eink === 'true', vision: (vision || undefined) as ReturnType<typeof activeVision>, text };
}

export interface Page {
  /** The look that is shown; empty on an E-ink page. */
  look: PageLook;
  className: string;
  style: CSSProperties;
  colors: Record<string, string> | null;
  tile: string | null;
}

/** The classes and colors that turn an element into a sheet of paper. */
export function usePage(look: PageLook): Page {
  const { eink, vision, text } = useTheme();
  const { paper, ink, quill } = look;
  const tile = usePaperTile(eink ? undefined : paper);
  const line = quill && !eink ? (paper ? pageColors({ paper, ink })!['--text-primary'] : text) : '';
  return useMemo(() => {
    if (eink || (!paper && !quill)) return { look: {}, className: '', style: {}, colors: null, tile: null };
    const colors = pageColors({ paper, ink }, vision);
    return {
      look: { paper, ink, quill },
      className: `${paper ? ` on-paper ${isDarkPaper(paper) ? 'dark-paper' : 'light-paper'}` : ''}${quill ? ` quilled hand-${quill}` : ''}`,
      style: {
        ...colors,
        ...(paper ? { '--page-tile': tile ? `url("${tile}")` : 'none', '--page-size': `${TILE}px`, '--page-age': paperInfo(paper).age } : {}),
        ...(quill ? { '--hand-font': resolveFont(handFont(quill))!.stack, '--quill-under': strokeImage(420, 2.4, 5, line), '--quill-rule': strokeImage(700, 2, 11, line) } : {}),
      } as CSSProperties,
      colors,
      tile,
    };
  }, [eink, vision, paper, ink, quill, tile, line]);
}

/** A stroke under a heading or across the page, in the color of the ink. */
const strokes = new Map<string, string>();
function strokeImage(length: number, width: number, seed: number, color: string): string {
  const key = `${length}|${color}`;
  const had = strokes.get(key);
  if (had) return had;
  const l = quillLine([[4, 6], [length * 0.3, 5.2], [length * 0.7, 6.6], [length - 4, 5.6]], width, seed, { wobble: 0.7, dry: 0.42 });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${length}" height="12" viewBox="0 0 ${length} 12" preserveAspectRatio="none"><path d="${l.d}" fill="none" stroke="${color}" stroke-width="${l.w}" stroke-linecap="round"/></svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  if (strokes.size > 40) strokes.clear();
  strokes.set(key, url);
  return url;
}
