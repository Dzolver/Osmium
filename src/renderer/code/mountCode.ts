/** Code blocks of a rendered note: line numbers, colors, the language's name and a copy button. */
import { isUnrealCode, languageOf } from '../../shared/code/languageNames';
import { colorCode, languageLabel, type CodePiece } from './highlight';

const MAX_LINES = 20_000;
const COPY = '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>';
const DONE = '<path d="M20 6 9 17l-5-5"/>';
const svg = (body: string) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export function copyButton(text: () => string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'code-copy';
  b.title = 'Copy code';
  b.setAttribute('aria-label', 'Copy code');
  b.innerHTML = svg(COPY);
  let timer: ReturnType<typeof setTimeout> | undefined;
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    void navigator.clipboard.writeText(text()).then(() => {
      b.innerHTML = svg(DONE);
      b.setAttribute('aria-label', 'Copied');
      clearTimeout(timer);
      timer = setTimeout(() => {
        b.innerHTML = svg(COPY);
        b.setAttribute('aria-label', 'Copy code');
      }, 1500);
    });
  });
  return b;
}

function fill(el: HTMLElement, lines: CodePiece[][]): void {
  const all = document.createDocumentFragment();
  lines.forEach((pieces, i) => {
    const line = document.createElement('span');
    line.className = 'code-line';
    line.dataset.n = String(i + 1);
    // A box of its own, so that tabs are counted from where the code starts.
    const text = document.createElement('span');
    text.className = 'code-text';
    line.append(text);
    for (const p of pieces) {
      if (!p.cls) text.append(p.text);
      else {
        const s = document.createElement('span');
        s.className = p.cls;
        s.textContent = p.text;
        text.append(s);
      }
    }
    if (i < lines.length - 1) line.append('\n');
    all.append(line);
  });
  el.replaceChildren(all);
}

/** Call after the note's HTML is in the page; does nothing to blocks that are done already. */
export function mountCode(root: HTMLElement): void {
  const all = [...root.querySelectorAll<HTMLElement>('pre > code')];
  const unreal = all.some((el) => languageOf(el.parentElement!.dataset.codeInfo ?? '').kind === 'cpp' && isUnrealCode(el.textContent ?? ''));
  all.forEach((el) => {
    const pre = el.parentElement!;
    if (pre.classList.contains('code-block')) return;
    const info = pre.dataset.codeInfo ?? '';
    const code = (el.textContent ?? '').replace(/\n$/, '');
    const plain = code.split('\n');
    pre.classList.add('code-block');
    pre.tabIndex = 0;
    const box = document.createElement('div');
    box.className = 'code-box';
    const head = document.createElement('div');
    head.className = 'code-head';
    head.append(Object.assign(document.createElement('span'), { className: 'code-lang', textContent: languageLabel(info, unreal) }), copyButton(() => code));
    pre.replaceWith(box);
    box.append(head, pre);
    if (plain.length > MAX_LINES) return;
    box.style.setProperty('--digits', String(Math.max(2, String(plain.length).length)));
    const colored = colorCode(code, info);
    if (Array.isArray(colored)) fill(el, colored);
    else {
      fill(el, plain.map((text) => (text ? [{ text, cls: '' }] : [])));
      void colored?.then((lines) => {
        if (lines && el.isConnected) fill(el, lines);
      });
    }
  });
}
