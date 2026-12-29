/**
 * The page each link target stands on, read from a PDF that Chromium printed. The contents page needs
 * the numbers, and CSS can't tell them. Pages count from 1.
 */
export function pdfPlaces(bytes: Uint8Array): Map<string, number> {
  const text = new TextDecoder('latin1').decode(bytes);
  // Streams are packed; what they contain must not look like objects.
  const plain = text.replace(/\bstream\r?\n[\s\S]*?\bendstream\b/g, '');
  const objects = new Map<number, string>();
  for (const m of plain.matchAll(/(?:^|\n)(\d+) 0 obj\s([\s\S]*?)\sendobj/g)) objects.set(Number(m[1]), m[2]);
  const refs = (s: string) => [...s.matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));
  const root = [...objects.values()].find((o) => /\/Type \/Catalog\b/.test(o));
  const pages = new Map<number, number>();
  const seen = new Set<number>();
  const walk = (id: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    const o = objects.get(id) ?? '';
    const children = /\/Kids \[([^\]]*)\]/.exec(o);
    if (children && /\/Type \/Pages\b/.test(o)) refs(children[1]).forEach(walk);
    else if (/\/Type \/Page\b/.test(o)) pages.set(id, pages.size + 1);
  };
  const top = /\/Pages (\d+) 0 R/.exec(root ?? '');
  if (top) walk(Number(top[1]));
  const out = new Map<string, number>();
  for (const o of objects.values())
    for (const m of o.matchAll(/\/(n[\d-]+) \[(\d+) 0 R \/XYZ/g)) {
      const page = pages.get(Number(m[2]));
      if (page) out.set(m[1], page);
    }
  return out;
}
