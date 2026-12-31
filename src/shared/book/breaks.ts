/**
 * Where pages end (0.40). Knows nothing about the screen: it gets the rows of the text with their
 * heights and says which of them start a new page, and how far down each has to move. Pure.
 */
export interface Row {
  top: number;
  bottom: number;
}
export interface Piece {
  /** Rows that can go to different pages; a picture has one. */
  rows: Row[];
  /** An empty line. The first one after some text may stand in the lower margin. */
  blank?: boolean;
  /** Stays with what follows. */
  heading?: boolean;
  /** What follows starts a new page. */
  ends?: boolean;
}
export interface PageShape {
  /** From the start of one page to the start of the next. */
  step: number;
  /** Height for text. */
  room: number;
  /** What the first page has less, above the text. */
  head: number;
}
export interface PageBreak {
  piece: number;
  /** The row that starts the page; 0 is the start of the piece. */
  row: number;
  /** How much further down than right after the row before. */
  gap: number;
}

/** Rows are given from the start of the text, as if there were no pages. */
export function breakPages(pieces: readonly Piece[], shape: PageShape): { breaks: PageBreak[]; pages: number } {
  const breaks: PageBreak[] = [];
  let page = 0;
  let shift = 0;
  /** Something stands on this page already. */
  let used = false;
  /** An empty line stands in the lower margin already. */
  let hung = false;
  let force = false;
  /** A heading that is the last thing on this page so far, below something else. */
  let heading: number | null = null;
  // Where pages start and end, on the scale of the rows.
  const start = (p: number) => (p ? p * shape.step - shape.head : 0);
  const end = (p: number) => p * shape.step - shape.head + shape.room;
  const next = (piece: number, row: number) => {
    page++;
    const gap = Math.max(0, start(page) - (pieces[piece].rows[row].top + shift));
    breaks.push({ piece, row, gap });
    shift += gap;
    used = hung = force = false;
    heading = null;
  };
  // Less than a pixel over the edge is still on the page.
  const fits = (r: Row) => r.bottom + shift <= end(page) + 0.75;

  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p.rows.length) continue;
    const last = p.rows.length - 1;
    if (p.blank) {
      if (!fits(p.rows[last])) {
        if (hung) next(i, 0);
        else hung = true;
      }
      continue;
    }
    if (force) next(i, 0);
    let back = false;
    for (let from = 0; from <= last; ) {
      let cut = from;
      while (cut <= last && fits(p.rows[cut])) cut++;
      if (cut > last) break;
      // Never a single row alone at the end of a page or at the start of the next.
      if (cut === last && cut - from >= 3) cut--;
      if (from === 0 && cut === 1 && used) cut = 0;
      if (cut > from) {
        next(i, cut);
        from = cut;
      } else if (used) {
        // A heading goes along to the next page.
        if (from === 0 && heading !== null) {
          const h: number = heading;
          next(h, 0);
          i = h - 1;
          back = true;
          break;
        }
        next(i, from);
      } else {
        // Higher than a page: it runs over the edge, and the rest goes on below it.
        const b = p.rows[from].bottom + shift;
        while (end(page) < b && start(page + 1) < b) page++;
        used = true;
        from++;
      }
    }
    if (back) continue;
    heading = p.heading && used ? i : null;
    used = true;
    hung = false;
    if (p.ends) force = true;
  }
  return { breaks, pages: page + 1 };
}
