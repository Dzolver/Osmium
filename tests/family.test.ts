import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanCanvasNode, commitCanvas, emptyCanvas, mergeCanvas, parseCanvas, serializeCanvas } from '../src/shared/canvas/canvasDoc';
import {
  addRelative, connectPeople, familyFromNotes, isAncestor, kinLines, kinOf, layoutFamily, namesIn, newPerson, personText, spread, yearsIn, type Relative,
} from '../src/shared/canvas/family';
import { buildTemplate } from '../src/shared/canvas/canvasElements';
import type { CanvasDocument, CanvasNode } from '../src/shared/types';

let count = 0;
const nid = () => `n${++count}`;
const board = (...names: string[]): CanvasDocument => ({ ...emptyCanvas(), nodes: names.map((n, i) => newPerson(n, i * 10, 0, { text: n })) });
const add = (doc: CanvasDocument, of: string, as: Relative, name: string): CanvasDocument => {
  const r = addRelative(doc, of, as, () => (count === -1 ? name : nid()), { text: name });
  if ('error' in r) throw new Error(r.error);
  // Ids as names, to read the tests.
  const swap = (s: string) => (s === r.id ? name : s);
  return { ...r.doc, nodes: r.doc.nodes.map((n) => ({ ...n, id: swap(n.id) })), edges: r.doc.edges.map((e) => ({ ...e, fromNode: swap(e.fromNode), toNode: swap(e.toNode) })) };
};
const at = (d: CanvasDocument, id: string) => d.nodes.find((n) => n.id === id)!;
const mid = (n: CanvasNode) => n.x + n.width / 2;
const overlap = (d: CanvasDocument) => {
  const out: string[] = [];
  d.nodes.forEach((a, i) => d.nodes.slice(i + 1).forEach((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height && out.push(`${a.id}+${b.id}`)));
  return out;
};
const picture = (d: CanvasDocument, file: string) => {
  if (!process.env.FAMILY_PICTURES) return;
  const x = Math.min(...d.nodes.map((n) => n.x)) - 40, y = Math.min(...d.nodes.map((n) => n.y)) - 40;
  const w = Math.max(...d.nodes.map((n) => n.x + n.width)) + 40 - x, h = Math.max(...d.nodes.map((n) => n.y + n.height)) + 40 - y;
  fs.writeFileSync(`${process.env.FAMILY_PICTURES}/${file}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>${kinLines(d).map((l) => `<path d="${l.path}" fill="none" stroke="#555" stroke-width="2.2"/>${l.dot ? `<circle cx="${l.dot.x}" cy="${l.dot.y}" r="5"/>` : ''}`).join('')}${d.nodes.map((n) => `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="10" fill="#eef" stroke="#88a"/><text x="${mid(n)}" y="${n.y + 48}" text-anchor="middle" font-family="sans-serif" font-size="18">${personText(n).name || n.id}</text>`).join('')}</svg>`);
};

describe('people on a moodboard (0.35)', () => {
  it('reads names and years', () => {
    expect(personText(newPerson('a', 0, 0, { text: 'Ada Vance\n1102 – 1160\nQueen' }))).toEqual({ name: 'Ada Vance', about: '1102 – 1160 Queen' });
    expect(yearsIn('1102 – 1160 Queen')).toEqual([1102, 1160]);
    expect(yearsIn('born 1152')).toEqual([1152, Infinity]);
    expect(yearsIn('1152 –')).toEqual([1152, Infinity]);
    expect(yearsIn('† 1190')).toEqual([-Infinity, 1190]);
    expect(yearsIn('Queen')).toBeUndefined();
    expect(namesIn('[[Ada]], [[Notes/Bram|father]]')).toEqual(['Ada', 'Notes/Bram']);
    expect(namesIn(['Ada', '[[Bram#Life]]'])).toEqual(['Ada', 'Bram']);
    expect(namesIn('Ada; Bram')).toEqual(['Ada', 'Bram']);
  });
  it('keeps people in the file, and an older copy of a card keeps them too', () => {
    const d = add(board('Ada'), 'Ada', 'child', 'Cor');
    const back = parseCanvas(serializeCanvas(d))!;
    expect(back.nodes.every((n) => n.person)).toBe(true);
    expect(back.edges.map((e) => e.kin)).toEqual(['child']);
    expect(cleanCanvasNode({ id: 'x', type: 'image', person: true })!.person).toBeUndefined();
    // Joined with changes made elsewhere.
    const base = commitCanvas(emptyCanvas(), back, 1000);
    const mine = commitCanvas(base, add(base, 'Ada', 'partner', 'Bram'), 2000);
    const theirs = commitCanvas(base, add(base, 'Cor', 'child', 'Dov'), 2001);
    expect(mergeCanvas(mine, theirs).nodes.map((n) => n.id).sort()).toEqual(['Ada', 'Bram', 'Cor', 'Dov']);
  });

  it('adds relatives with the relations one expects', () => {
    let d = add(board('Ada'), 'Ada', 'child', 'Cor');
    d = add(d, 'Ada', 'partner', 'Bram');
    expect(kinOf(d).parents.get('Cor')!.sort()).toEqual(['Ada', 'Bram']);
    d = add(d, 'Cor', 'sibling', 'Dov');
    expect(kinOf(d).parents.get('Dov')!.sort()).toEqual(['Ada', 'Bram']);
    d = add(d, 'Ada', 'partner', 'Eli');
    d = add(d, 'Ada', 'child', 'Fay');
    expect(kinOf(d).parents.get('Fay')).toEqual(['Ada']);
    expect(addRelative(d, 'Cor', 'parent', nid)).toHaveProperty('error');
    d = add(d, 'Bram', 'parent', 'Gil');
    d = add(d, 'Bram', 'parent', 'Hel');
    expect(kinOf(d).partners.get('Gil')).toEqual(['Hel']);
    const withMade = addRelative(board('Solo'), 'Solo', 'sibling', nid, { text: 'Sis' });
    expect('doc' in withMade && kinOf(withMade.doc).children.size).toBe(1);
  });
  it('connects people by the side that is dragged, but never in a circle', () => {
    let d = board('Ada', 'Bram', 'Cor');
    const go = (a: string, side: 'left' | 'right' | 'top' | 'bottom', b: string) => {
      const r = connectPeople(d, a, side, b, nid);
      if ('doc' in r) d = r.doc;
      return 'error' in r ? r.error : 'ok';
    };
    expect(go('Ada', 'right', 'Bram')).toBe('ok');
    expect(go('Bram', 'left', 'Ada')).toMatch(/already/);
    expect(go('Cor', 'top', 'Ada')).toBe('ok');
    expect(kinOf(d).parents.get('Cor')!.sort()).toEqual(['Ada', 'Bram']);
    expect(go('Cor', 'bottom', 'Ada')).toMatch(/ancestor/);
    expect(isAncestor(kinOf(d), 'Ada', 'Cor')).toBe(true);
  });

  it('arranges three generations and both sides of a family', () => {
    let d = board('Ada');
    for (const [of, as, name] of [
      ['Ada', 'partner', 'Bram'], ['Ada', 'child', 'Cor'], ['Ada', 'child', 'Dov'], ['Ada', 'child', 'Eve'], ['Dov', 'partner', 'Fay'], ['Fay', 'parent', 'Gil'], ['Fay', 'parent', 'Hel'],
      ['Gil', 'child', 'Ian'], ['Hel', 'parent', 'Jan'], ['Dov', 'child', 'Kit'], ['Dov', 'child', 'Lou'], ['Cor', 'partner', 'Max'], ['Cor', 'child', 'Ned'], ['Eve', 'partner', 'Oda'], ['Eve', 'child', 'Pim'], ['Eve', 'child', 'Quin'],
    ] as const) d = layoutFamily(add(d, of, as, name), of);
    picture(d, 'both');
    expect(overlap(d)).toEqual([]);
    const y = (id: string) => at(d, id).y;
    expect(y('Ada')).toBe(y('Bram'));
    expect(y('Gil')).toBe(y('Ada'));
    expect(y('Jan')).toBeLessThan(y('Gil'));
    expect(y('Dov')).toBe(y('Fay'));
    expect(y('Kit')).toBe(y('Pim'));
    // Next to each other, and parents above the middle of their children.
    expect(Math.abs(mid(at(d, 'Dov')) - mid(at(d, 'Fay')))).toBeLessThan(260);
    expect(Math.abs((mid(at(d, 'Kit')) + mid(at(d, 'Lou'))) / 2 - (mid(at(d, 'Dov')) + mid(at(d, 'Fay'))) / 2)).toBeLessThan(3);
    // Again: nothing moves.
    const again = layoutFamily(d, 'Ada');
    expect(Math.max(...again.nodes.map((n, i) => Math.abs(n.x - d.nodes[i].x)))).toBeLessThan(4);
  });
  it('keeps the order someone gave to brothers and sisters, and where the person is', () => {
    let d = board('Ada');
    for (const n of ['Cor', 'Dov', 'Eve']) d = layoutFamily(add(d, 'Ada', 'child', n), 'Ada');
    const order = () => ['Cor', 'Dov', 'Eve'].sort((a, b) => at(d, a).x - at(d, b).x).join();
    expect(order()).toBe('Cor,Dov,Eve');
    d = { ...d, nodes: d.nodes.map((n) => (n.id === 'Eve' ? { ...n, x: at(d, 'Cor').x - 50 } : n)) };
    const was = at(d, 'Ada');
    d = layoutFamily(d, 'Ada');
    expect(order()).toBe('Eve,Cor,Dov');
    expect([at(d, 'Ada').x, at(d, 'Ada').y]).toEqual([was.x, was.y]);
  });
  it('arranges several partners, cousins who marry, and families of any shape', () => {
    let d = board('King');
    for (const [of, as, name] of [['King', 'partner', 'One'], ['King', 'partner', 'Two'], ['King', 'partner', 'Three'], ['One', 'child', 'A'], ['Two', 'child', 'B'], ['Two', 'child', 'C'], ['Three', 'child', 'D']] as const) d = add(d, of, as, name);
    for (const e of ['One', 'Two', 'Three']) for (const c of kinOf(d).children.get(e)!) d = { ...d, edges: [...d.edges, { ...d.edges.find((x) => x.toNode === c)!, id: nid(), fromNode: 'King' }] };
    d = { ...d, edges: d.edges.filter((e, i) => d.edges.findIndex((x) => x.kin === e.kin && x.fromNode === e.fromNode && x.toNode === e.toNode) === i) };
    d = layoutFamily(d, 'King');
    picture(d, 'king');
    expect(overlap(d)).toEqual([]);

    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
    for (let round = 0; round < 25; round++) {
      let f = board('P0');
      for (let i = 1; i < 12 + round * 3; i++) {
        const of = f.nodes[rnd(f.nodes.length)].id;
        const r = addRelative(f, of, (['parent', 'partner', 'child', 'child', 'sibling'] as const)[rnd(5)], nid);
        if ('doc' in r) f = r.doc;
        if (rnd(9) === 0) {
          const c = connectPeople(f, f.nodes[rnd(f.nodes.length)].id, (['bottom', 'right'] as const)[rnd(2)], f.nodes[rnd(f.nodes.length)].id, nid);
          if ('doc' in c && !c.doc.edges.some((e) => e.fromNode === e.toNode)) f = c.doc;
        }
      }
      f = layoutFamily(f, 'P0');
      if (round % 8 === 1) picture(f, `random${round}`);
      expect(overlap(f), `round ${round}`).toEqual([]);
      const kin = kinOf(f);
      for (const [c, ps] of kin.parents) for (const p of ps) if (!(kin.partners.get(p) ?? []).includes(c)) expect(at(f, p).y, `${p} above ${c}`).toBeLessThan(at(f, c).y);
      for (const l of kinLines(f)) expect(l.path).not.toMatch(/NaN|undefined/);
    }
  });
  it('is quick for a dynasty of a thousand', () => {
    let d = board('P0');
    const row = ['P0'];
    while (d.nodes.length < 1000) {
      const p = row.shift()!;
      for (const as of ['partner', 'child', 'child', 'child'] as const) {
        const r = addRelative(d, p, as, nid);
        if ('doc' in r) (d = r.doc), as === 'child' && row.push(r.id);
      }
    }
    const t = performance.now();
    d = layoutFamily(d, 'P0');
    const took = performance.now() - t;
    kinLines(d);
    const lines = performance.now() - t - took;
    expect(overlap(d)).toEqual([]);
    console.log(`1000 people: ${Math.round(took)} ms, lines ${Math.round(lines)} ms`);
    expect(took).toBeLessThan(3000);
    expect(lines).toBeLessThan(500);
  });
  it('spreads with room between', () => {
    expect(spread([0, 0, 0], [10, 10, 10], 5, [1, 1, 1])).toEqual([-15, 0, 15]);
    expect(spread([0, 100], [10, 10], 5, [1, 1])).toEqual([0, 100]);
  });

  it('draws one line per child, from the middle of a couple', () => {
    let d = add(board('Ada'), 'Ada', 'partner', 'Bram');
    d = layoutFamily(add(add(d, 'Ada', 'child', 'Cor'), 'Ada', 'child', 'Dov'), 'Ada');
    const lines = kinLines(d);
    expect(lines).toHaveLength(3);
    expect(lines.filter((l) => l.edges.length === 2)).toHaveLength(2);
    expect(lines.filter((l) => l.dot)).toHaveLength(1);
    const middle = (mid(at(d, 'Ada')) + mid(at(d, 'Bram'))) / 2;
    for (const l of lines.filter((x) => x.edges.length === 2)) expect(l.points[0].x).toBeCloseTo(middle, 0);
  });

  it('builds a family from the details of notes', () => {
    const note = (title: string, frontmatter: Record<string, unknown> = {}) => ({ path: `People/${title}.md`, title, frontmatter });
    const notes = [
      note('Ada', { partner: '[[Bram]]', constructor: 'x' }), note('Bram'), note('Cor', { Mother: '[[Ada]]', father: '[[People/Bram|Bram]]' }), note('Dov', { siblings: ['[[Cor]]'] }), note('Eve', { parents: ['[[Dov]]', 'Unwritten One'] }), note('Else'),
    ];
    const r = familyFromNotes(emptyCanvas(), 'People/Cor.md', notes, nid);
    if ('error' in r) throw new Error(r.error);
    const name = new Map(r.doc.nodes.map((n) => [n.id, n.file?.slice(7, -3) ?? n.text]));
    const rel = r.doc.edges.map((e) => `${name.get(e.fromNode)} ${e.kin} ${name.get(e.toNode)}`).sort();
    expect(rel).toEqual(['Ada child Cor', 'Ada child Dov', 'Ada partner Bram', 'Bram child Cor', 'Bram child Dov', 'Dov child Eve', 'Unwritten One child Eve']);
    expect(overlap(r.doc)).toEqual([]);
    // A second time adds nothing.
    const again = familyFromNotes(r.doc, 'People/Cor.md', notes, nid);
    expect('doc' in again && [again.doc.nodes.length, again.doc.edges.length]).toEqual([6, 7]);
    expect(familyFromNotes(emptyCanvas(), 'People/Else.md', notes, nid)).toHaveProperty('error');
  });
  it('has a template', () => {
    const t = buildTemplate('family', nid);
    expect(t.nodes.filter((n) => n.person).length).toBeGreaterThan(5);
    picture({ ...t }, 'template');
    expect(overlap(t as CanvasDocument)).toEqual([]);
  });
});
