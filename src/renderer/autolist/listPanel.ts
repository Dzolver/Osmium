/** A list that builds itself, as it stands in a note (0.36). Plain elements, so that the editor, the reading views and columns can all show it. */
import { conditionText, isListInfo, parseList, type ListQuery } from '../../shared/autolist/query';
import { columnName, runList, type ListItem, type ListResult, type Piece } from '../../shared/autolist/run';
import { initials } from '../components/Canvas/people';
import { listEnv } from './listEnv';
import './list.css';

export interface ListPanelOptions {
  /** The lines of the list. */
  text: string;
  notePath: string;
  onOpen: (path: string) => void;
  /** Absent where the note can't be changed. */
  onEdit?: () => void;
}

const svg = (d: string) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PENCIL = svg('<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>');

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
function piece(p: Piece): Node {
  if (!p.note) return document.createTextNode(p.text);
  const a = el('a', 'wikilink', p.text);
  a.dataset.target = p.note;
  a.tabIndex = 0;
  return a;
}
const link = (i: ListItem) => piece({ text: i.title, note: i.path });

function body(q: ListQuery, r: ListResult): Node[] {
  const out: Node[] = [];
  for (const g of r.groups) {
    if (g.name) {
      const h = el('div', 'autolist-group');
      h.append(piece(g.name), el('span', '', String(g.items.length)));
      out.push(h);
    }
    if (q.as === 'table') {
      const wrap = el('div', 'autolist-scroll');
      const table = el('table');
      const head = table.createTHead().insertRow();
      for (const c of ['Name', ...r.columns.map(columnName)]) {
        const th = el('th', '', c);
        th.scope = 'col';
        head.append(th);
      }
      const rows = table.createTBody();
      for (const i of g.items) {
        const tr = rows.insertRow();
        tr.insertCell().append(link(i));
        for (const c of i.cells) {
          const td = tr.insertCell();
          td.append(...c.map(piece));
          if (c.length === 1 && /^-?[\d.,\s]+$/.test(c[0].text)) td.className = 'num';
        }
      }
      wrap.append(table);
      out.push(wrap);
    } else if (q.as === 'cards') {
      const grid = el('div', 'autolist-cards');
      for (const i of g.items) {
        const card = el('div', 'autolist-card');
        const face = el('div', 'autolist-face');
        if (i.picture) {
          const img = el('img');
          img.src = window.osmium.getAssetUrl(i.picture);
          img.alt = '';
          img.loading = 'lazy';
          face.append(img);
        } else face.textContent = initials(i.title);
        const words = el('div');
        words.append(link(i));
        i.cells.forEach((c, n) => {
          if (!c.length) return;
          const line = el('small');
          line.title = columnName(r.columns[n]);
          line.append(...c.map(piece));
          words.append(line);
        });
        card.append(face, words);
        grid.append(card);
      }
      out.push(grid);
    } else if (q.as === 'names') {
      const p = el('p');
      g.items.forEach((i, n) => p.append(...(n ? [document.createTextNode(', ')] : []), link(i)));
      out.push(p);
    } else {
      const list = el(q.as === 'numbered' ? 'ol' : 'ul');
      for (const i of g.items) {
        const li = el('li');
        li.append(link(i));
        const cells = i.cells.filter((c) => c.length);
        if (cells.length) {
          const more = el('span', 'autolist-more');
          cells.forEach((c, n) => more.append(document.createTextNode(n ? ', ' : ' – '), ...c.map(piece)));
          li.append(more);
        }
        list.append(li);
      }
      out.push(list);
    }
  }
  return out;
}

/** What was found last, so that a list is there at once when its note is drawn again. */
const last = new Map<string, ListResult>();
const usesYear = (q: ListQuery) => q.where.some((c) => c.t === 'alive' && !c.when) || q.show.concat(q.group ?? '', q.sort.map((s) => s.key)).some((k) => /^age$/i.test(k.trim()));

export function listPanel(o: ListPanelOptions): { el: HTMLElement; dispose: () => void } {
  const { query, problems } = parseList(o.text);
  const key = `${o.notePath}\n${o.text}`;
  const root = el('section', 'autolist');
  root.dataset.as = query.as;
  root.setAttribute('aria-label', query.title ?? 'List that builds itself');
  let drawn = '';
  const draw = (r: ListResult) => {
    const { year } = listEnv.get();
    const now = JSON.stringify([r, usesYear(query) ? year : null]);
    if (now === drawn) return;
    drawn = now;
    const head = el('header');
    if (query.title) head.append(el('b', '', query.title));
    const cut = r.groups.reduce((n, g) => n + g.items.length, 0);
    const count = el('span', 'autolist-count', query.as === 'count' && !query.title ? '' : query.limit && cut < r.total && !query.group ? `${cut} of ${r.total}` : String(r.total));
    if (query.as !== 'count' || query.title) head.append(count);
    if (year !== null && usesYear(query)) {
      const y = el('span', 'autolist-year', `in ${year}`);
      y.title = 'The year on the time scale. Close the time scale to see the present.';
      head.append(y);
    }
    if (o.onEdit) {
      const b = el('button', 'autolist-edit');
      b.type = 'button';
      b.title = 'Change this list';
      b.setAttribute('aria-label', 'Change this list');
      b.innerHTML = PENCIL;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        o.onEdit!();
      });
      head.append(b);
    }
    const parts: Node[] = [head];
    if (query.as === 'count') {
      if (!query.title) parts.push(el('strong', 'autolist-number', String(r.total)));
    } else if (r.total) parts.push(...body(query, r));
    else parts.push(el('p', 'autolist-none', query.where.length ? `No note fits: ${query.where.map(conditionText).join(query.match === 'any' ? ' or ' : ', ').replace(/\[\[this\]\]/g, 'this note').replace(/\[\[|\]\]/g, '')}.` : 'No note fits.'));
    const wrong = [...problems, ...r.problems];
    if (wrong.length) {
      const box = el('div', 'autolist-problems');
      box.setAttribute('role', 'note');
      for (const p of wrong) box.append(el('p', '', p.line ? `Line ${p.line}: ${p.text}` : p.text));
      parts.push(box);
    }
    root.replaceChildren(...parts);
  };
  const run = () => {
    const r = runList(query, listEnv.get(o.notePath));
    last.delete(key);
    last.set(key, r);
    if (last.size > 80) last.delete(last.keys().next().value!);
    draw(r);
  };

  // Lists far down a long note wait until they come near.
  let near = false;
  let old = true;
  const update = () => {
    old = true;
    if (near && root.isConnected) (old = false), run();
  };
  const seen = new IntersectionObserver((e) => {
    near = e.some((q) => q.isIntersecting);
    if (near && old) update();
  }, { rootMargin: '600px' });
  seen.observe(root);
  const off = listEnv.subscribe(update);
  const known = last.get(key);
  if (known) draw(known);
  else run();

  root.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLElement>('a.wikilink');
    if (!a?.dataset.target) return;
    e.preventDefault();
    e.stopPropagation();
    o.onOpen(a.dataset.target);
  });
  root.addEventListener('keydown', (e) => {
    const a = (e.target as Element).closest<HTMLElement>('a.wikilink');
    if (e.key !== 'Enter' || !a?.dataset.target) return;
    e.preventDefault();
    e.stopPropagation();
    o.onOpen(a.dataset.target);
  });
  return { el: root, dispose: () => { off(); seen.disconnect(); } };
}

/** Lists of a rendered note. Call before mountCode; returns what ends them. */
export function mountLists(root: HTMLElement, notePath: string, onOpen: (path: string) => void): () => void {
  const ends: Array<() => void> = [];
  for (const pre of [...root.querySelectorAll<HTMLElement>('pre[data-code-info]')]) {
    if (!isListInfo(pre.dataset.codeInfo ?? '')) continue;
    const p = listPanel({ text: pre.textContent ?? '', notePath, onOpen });
    pre.replaceWith(p.el);
    ends.push(p.dispose);
  }
  return () => ends.forEach((f) => f());
}
