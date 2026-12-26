// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { beforeEach, describe, expect, it } from 'vitest';
import { codeFences, fenceAt } from '../src/shared/code/fences';
import { isUnrealCode, languageOf } from '../src/shared/code/languageNames';
import { contrastRatio, EINK_COLORS, THEME_PRESETS } from '../src/shared/themes';
import { closeFenceKey, codeBlocks, codeNewline, codeTab, codeOf, fencesOf, insertCodeBlock, setLanguage } from '../src/renderer/code/editorCode';
import { colorCode, languageChoices, languageLabel, MAX_COLORED, type CodePiece } from '../src/renderer/code/highlight';
import { mountCode } from '../src/renderer/code/mountCode';
import { renderMarkdownToHtml } from '../src/renderer/components/Editor/markdownRender';

(globalThis as any).window.osmium = { getAssetUrl: (p: string) => `osmium-vault://vault/${encodeURIComponent(p)}` };

const UNREAL = `#include "Lantern.generated.h"
UCLASS(Blueprintable, meta = (DisplayName = "Lantern"))
class COAST_API ALantern : public AActor
{
	GENERATED_BODY()
	UPROPERTY(EditAnywhere, Category = "Light") float Oil = 12.5f;
	UPROPERTY() TArray<TObjectPtr<ALantern>> Others; // BUG: never filled
	[[nodiscard]] bool Light(const FName& Harbor);
};
/* two
lines */
void ALantern::Tick(float Delta) { Super::Tick(Delta); UE_LOG(LogTemp, Warning, TEXT("%s"), *GetName()); Others.Empty(); }`;

/** The class of the first piece with this text. */
const cls = (lines: CodePiece[][], text: string) => lines.flat().find((p) => p.text === text)?.cls;
const page = (md: string) => {
  const div = document.createElement('div');
  div.innerHTML = renderMarkdownToHtml(md, [], {});
  document.body.replaceChildren(div);
  mountCode(div);
  return div;
};

describe('finding code blocks', () => {
  it('reads language, code and end, also of a block without an end', () => {
    const text = 'a\n```cpp unreal\nx\n```\nb\n~~~\n```\n~~~\n```py\nlast';
    const f = codeFences(text);
    expect(f.map((x) => x.info)).toEqual(['cpp unreal', '', 'py']);
    expect(f[2].footFrom).toBe(-1);
    expect(fenceAt(f, text.indexOf('x\n'))).toBe(f[0]);
    expect(fenceAt(f, text.indexOf('b\n'))).toBeNull();
    expect(codeFences('```inline``` text')).toEqual([]);
  });
  it('knows the names people write', () => {
    expect(languageOf('C++')).toEqual({ kind: 'cpp', name: 'C++' });
    expect(languageOf('cpp:Player.h', true).kind).toBe('cpp');
    for (const i of ['cpp unreal', 'ue5', 'unreal']) expect(languageLabel(i)).toBe('Unreal C++');
    expect(languageLabel('usf')).toBe('HLSL');
    expect(languageLabel('py')).toBe('Python');
    expect(languageLabel('cs')).toBe('C#');
    expect(languageLabel('klingon x')).toBe('klingon');
    expect(isUnrealCode(UNREAL)).toBe(true);
    expect(isUnrealCode('#include <vector>\nint main() { std::vector<int> v; }')).toBe(false);
  });
});

describe('colors', () => {
  it('C++ and Unreal C++', () => {
    const l = colorCode(UNREAL, 'cpp') as CodePiece[][];
    expect(l.map((x) => x.map((p) => p.text).join('')).join('\n')).toBe(UNREAL);
    const want: Record<string, string> = { UCLASS: 'macro', COAST_API: 'macro', GENERATED_BODY: 'macro', UPROPERTY: 'macro', UE_LOG: 'macro', class: 'key', public: 'key', ALantern: 'type', AActor: 'type', float: 'type', EditAnywhere: 'attr', meta: 'attr', '12.5f': 'num', 'BUG:': 'mark', '[[nodiscard]]': 'attr', Tick: 'fn', Light: 'fn', '"Lantern"': 'str' };
    for (const [text, c] of Object.entries(want)) expect(cls(l, text), text).toContain(`hl-${c}`);
    expect(l[10].every((p) => p.cls === 'hl-com')).toBe(true);
  });
  it('shaders', () => {
    const l = colorCode('float4 Main(in float2 uv : TEXCOORD0) : SV_Target { return Glow.Sample(S, uv) * 2.0; }', 'usf') as CodePiece[][];
    expect([cls(l, 'float4'), cls(l, 'in'), cls(l, 'SV_Target'), cls(l, 'Main'), cls(l, 'return')]).toEqual(['hl-type', 'hl-key', 'hl-const', 'hl-fn', 'hl-key']);
  });
  it.each([
    ['python', 'def light(n):\n    return "x"  # note', 'def'], ['csharp', 'public class Lamp { }', 'class'], ['ts', 'const a: number = 1;', 'const'], ['json', '{"a": true}', 'true'], ['rust', 'fn main() {}', 'fn'],
    ['go', 'func main() {}', 'func'], ['java', 'class A {}', 'class'], ['lua', 'local a = 1', 'local'], ['bash', 'if true; then echo hi; fi', 'if'], ['sql', 'SELECT a FROM b', 'SELECT'], ['yaml', 'a: "b"', '"b"'], ['css', 'a { color: red; }', 'color'], ['html', '<p>a</p>', 'p'], ['powershell', 'function Get-A { }', 'function'], ['kotlin', 'fun main() {}', 'fun'], ['ini', 'a=1', 'a'],
  ])('%s', async (info, code, word) => {
    const l = (await colorCode(code, info))!;
    expect(cls(l, word)).toMatch(/hl-/);
    expect(l.map((x) => x.map((p) => p.text).join('')).join('\n')).toBe(code);
  });
  it('every language in the menu can be found, and very long code stays plain', () => {
    const all = languageChoices();
    expect(new Set(all.map((c) => c.name)).size).toBe(all.length);
    expect(all.length).toBeGreaterThan(100);
    for (const c of all) expect(languageOf(c.info).kind === 'other' ? languageLabel(c.info) : 'x', c.name).toBeTruthy();
    expect(colorCode('x'.repeat(MAX_COLORED + 1), 'cpp')).toBeNull();
  });
});

describe('rendered notes', () => {
  it('numbers the lines and leaves the code as it is', () => {
    const code = 'if (a && b < c) {\n\t[[nodiscard]] int x; // #tag **bold** @@ 12\n\n}';
    const el = page('```cpp\n' + code + '\n```\n\n[[Harbor]] #lore');
    expect(el.querySelector('pre code')!.textContent).toBe(code);
    expect([...el.querySelectorAll<HTMLElement>('.code-line')].map((l) => l.dataset.n)).toEqual(['1', '2', '3', '4']);
    expect(el.querySelector('.code-lang')!.textContent).toBe('C++');
    expect(el.querySelectorAll('pre a, pre strong, pre .tag')).toHaveLength(0);
    expect(el.querySelector('p')!.innerHTML).toMatch(/Harbor/);
    mountCode(el);
    expect(el.querySelectorAll('.code-box')).toHaveLength(1);
  });
  it('names every C++ block of an Unreal note the same', () => {
    const el = page('```cpp\n' + UNREAL + '\n```\n```cpp\nint a;\n```\n```c\nint b;\n```');
    expect([...el.querySelectorAll('.code-lang')].map((x) => x.textContent)).toEqual(['Unreal C++', 'Unreal C++', 'C']);
  });
  it('keeps HTML in code and in the language name as text', () => {
    const el = page('```"><img src=x onerror=alert(1)>\n<script>alert(1)</script><img src=x onerror=alert(1)>\n```');
    expect(el.querySelectorAll('img, script')).toHaveLength(0);
    expect(el.querySelector('code')!.textContent).toContain('<script>alert(1)</script>');
  });
  it('columns, page breaks and tables in code stay code', () => {
    const code = ':::columns 2\n---pagebreak---\n| a |\n| - |\n:::';
    const el = page('```\n' + code + '\n```');
    expect(el.querySelector('code')!.textContent).toBe(code);
    expect(el.querySelector('table')).toBeNull();
  });
});

// jsdom doesn't measure text.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

describe('in the editor', () => {
  let view: EditorView;
  const make = (doc: string, at: number, head = at) => (view = new EditorView({ state: EditorState.create({ doc, selection: { anchor: at, head }, extensions: [codeBlocks] }), parent: document.body }));
  beforeEach(() => document.body.replaceChildren());

  it('Enter closes a new block and is an ordinary Enter elsewhere', () => {
    make('```cpp\nrest?', 6);
    expect(closeFenceKey.run!(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('```cpp\n\n```\nrest?');
    expect(view.state.selection.main.head).toBe(7);
    expect(closeFenceKey.run!(view)).toBe(false);
  });
  it('Enter and Tab keep to the indentation of the code', () => {
    make('```cpp\nif (a) {}\n```', 15);
    codeNewline.run!(view);
    expect(view.state.doc.toString()).toBe('```cpp\nif (a) {\n    \n}\n```');
    expect(view.state.selection.main.head).toBe(20);
    make('```cpp\n{\n\tint a;\n```', 16);
    codeNewline.run!(view);
    codeTab.run!(view);
    expect(view.state.doc.toString()).toBe('```cpp\n{\n\tint a;\n\t\t\n```');
    make('a {', 3);
    expect(codeNewline.run!(view)).toBe(false);
  });
  it('wraps the selection, with longer marks when the code has marks itself', () => {
    make('a\nint x;\nb', 3, 6);
    insertCodeBlock(view, 'cpp');
    expect(view.state.doc.toString()).toBe('a\n\n```cpp\nint x;\n```\n\nb');
    make('```\nx\n```', 0, 9);
    view.dispatch({ selection: { anchor: 0, head: 9 } });
    make('text', 4);
    insertCodeBlock(view, '');
    expect(view.state.doc.toString()).toBe('text\n\n```\n\n```\n');
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(4);
  });
  it('changes the language and copies only the code', () => {
    make('  ```cpp\n  int x;\n  ```', 0);
    setLanguage(view, 0, 'cpp unreal');
    expect(view.state.doc.line(1).text).toBe('  ```cpp unreal');
    expect(codeOf(view.state.doc, fencesOf(view.state)[0])).toBe('  int x;');
  });
});

describe('contrast', () => {
  const css = readFileSync('src/renderer/styles/code.css', 'utf8');
  const vars = (selector: string) => Object.fromEntries([...css.slice(css.indexOf(`${selector} {`)).split('}')[0].matchAll(/--(code-[\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));
  const dark = vars(':root');
  const light = vars("html[data-mode='light']");
  const mix = (a: string, b: string, k: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * k + parseInt(b.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('');
  it.each(THEME_PRESETS.map((p) => [p.id, p] as const))('%s', (_id, p) => {
    const c = p.colors;
    const bg = mix(c.textPrimary, c.bgEditor, 0.04);
    const set = p.colorVision ? [c.accentTeal, c.accentBlue, c.accentAmber, c.accentSage, c.accentRose, c.accentPlum] : Object.values(p.mode === 'light' ? { ...dark, ...light } : dark).filter((v) => v.startsWith('#'));
    const low = [...set, mix(c.textPrimary, c.bgEditor, p.mode === 'light' ? 0.84 : 0.68), mix(c.textPrimary, c.bgEditor, p.mode === 'light' ? 0.9 : 0.78)].filter((v) => contrastRatio(v, bg) < 4.5).map((v) => `${v} ${contrastRatio(v, bg).toFixed(2)}`);
    expect(low).toEqual([]);
  });
  it('E-ink', () => {
    const bg = mix(EINK_COLORS.textPrimary, EINK_COLORS.bgEditor, 0.04);
    for (const v of [EINK_COLORS.textPrimary, EINK_COLORS.textSecondary, mix(EINK_COLORS.textPrimary, EINK_COLORS.bgEditor, 0.84)]) expect(contrastRatio(v, bg)).toBeGreaterThanOrEqual(4.5);
  });
});
