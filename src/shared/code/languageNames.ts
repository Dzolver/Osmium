/** Which language a code block is in, from what stands behind the ``` marks. Pure. */
export interface CodeLanguageChoice {
  name: string;
  /** Written behind the ``` marks. */
  info: string;
  /** More words that find it in the menu. */
  words?: string;
}

/** Shown first in the menu. The rest comes from the editor's own list. */
export const COMMON_LANGUAGES: readonly CodeLanguageChoice[] = [
  { name: 'C++', info: 'cpp', words: 'c++ cxx hpp' },
  { name: 'Unreal C++', info: 'cpp unreal', words: 'ue ue5 unreal engine uclass blueprint' },
  { name: 'C#', info: 'csharp', words: 'cs c# unity dotnet' },
  { name: 'C', info: 'c' },
  { name: 'Python', info: 'python', words: 'py' },
  { name: 'JavaScript', info: 'js', words: 'javascript node' },
  { name: 'TypeScript', info: 'ts', words: 'typescript' },
  { name: 'JSON', info: 'json', words: 'uproject uplugin' },
  { name: 'HTML', info: 'html' },
  { name: 'CSS', info: 'css' },
  { name: 'HLSL', info: 'hlsl', words: 'shader usf ush unreal' },
  { name: 'GLSL', info: 'glsl', words: 'shader' },
  { name: 'Java', info: 'java' },
  { name: 'Rust', info: 'rust', words: 'rs' },
  { name: 'Go', info: 'go', words: 'golang' },
  { name: 'Lua', info: 'lua' },
  { name: 'Shell', info: 'bash', words: 'sh zsh terminal' },
  { name: 'PowerShell', info: 'powershell', words: 'ps1' },
  { name: 'SQL', info: 'sql' },
  { name: 'YAML', info: 'yaml', words: 'yml' },
  { name: 'XML', info: 'xml' },
  { name: 'INI', info: 'ini', words: 'config properties' },
  { name: 'Diff', info: 'diff', words: 'patch' },
  { name: 'Plain text', info: 'text', words: 'none' },
];

const CPP = new Set(['cpp', 'c++', 'cc', 'cxx', 'hpp', 'hh', 'hxx', 'h++', 'inl', 'h', 'ino', 'arduino']);
const UNREAL = new Set(['unreal', 'unrealcpp', 'unreal-cpp', 'unrealc++', 'ue', 'ue4', 'ue5', 'uecpp', 'ucpp']);
const SHADER: Record<string, string> = { hlsl: 'HLSL', glsl: 'GLSL', usf: 'HLSL', ush: 'HLSL', shader: 'Shader', vert: 'GLSL', frag: 'GLSL', wgsl: 'WGSL', metal: 'Metal', cg: 'Cg' };
const PLAIN = new Set(['text', 'txt', 'plain', 'plaintext', 'none', 'output', 'log']);
/** Names people write that the editor's list doesn't know. */
const ALSO: Record<string, string> = {
  py: 'python', py3: 'python', python3: 'python', rs: 'rust', golang: 'go', kt: 'kotlin', kts: 'kotlin', jsonc: 'json', uproject: 'json', uplugin: 'json', mjs: 'js', cjs: 'js', htm: 'html', svg: 'xml', xaml: 'xml',
  ps1: 'powershell', pwsh: 'powershell', ps: 'powershell', console: 'shell', terminal: 'shell', shellscript: 'shell', fish: 'shell', bat: 'shell', md: 'markdown', docker: 'dockerfile', proto: 'protobuf', patch: 'diff', cfg: 'ini', conf: 'ini',
  gradle: 'groovy', hs: 'haskell', jl: 'julia', pl: 'perl', fs: 'f#', vb: 'vb.net', sv: 'systemverilog', psql: 'postgresql', postgres: 'postgresql', mm: 'objc++', ex: 'ruby', make: 'shell', makefile: 'shell',
};

export type CodeLanguageKind =
  | { kind: 'cpp'; name: string }
  | { kind: 'shader'; name: string }
  | { kind: 'plain'; name: string }
  /** To look up in the editor's list. */
  | { kind: 'other'; key: string };

/** Only used for the name on the block: Unreal's marks are colored in every C++ block. */
const UNREAL_CODE = /\b(?:UCLASS|USTRUCT|UENUM|UINTERFACE|UPROPERTY|UFUNCTION|UE_LOG|GENERATED_(?:U?CLASS_)?BODY|DECLARE_DYNAMIC_\w+)\s*\(|\bU[A-Z]\w*::StaticClass\(\)|#include\s+"(?:CoreMinimal\.h|\w+\.generated\.h)"|\bT(?:Array|Map|Set|SubclassOf|ObjectPtr|WeakObjectPtr|SharedPtr)<|\bTEXT\("|\b(?:UGameplayStatics|UKismet\w+)::|^[ \t]*(?:[\w*&<>:]+[ \t]+)*[AUF][A-Z][a-z]\w*::\w+\(/m;
export const isUnrealCode = (code: string) => UNREAL_CODE.test(code);

/** `unreal`: the C++ of this note is Unreal's. */
export function languageOf(info: string, unreal = false): CodeLanguageKind {
  // "cpp", "cpp unreal", "{.cpp}", "cpp:Player.h", "cpp {1,3}"
  const words = info.toLowerCase().replace(/^\{?\.?/, '').split(/[\s,{}:]+/).filter(Boolean);
  const key = words[0] ?? '';
  if (!key || PLAIN.has(key)) return { kind: 'plain', name: key ? 'Text' : '' };
  if (UNREAL.has(key)) return { kind: 'cpp', name: 'Unreal C++' };
  if (CPP.has(key)) return { kind: 'cpp', name: words.slice(1).some((w) => UNREAL.has(w)) || unreal ? 'Unreal C++' : 'C++' };
  if (key === 'c') return { kind: 'cpp', name: 'C' };
  if (SHADER[key]) return { kind: 'shader', name: SHADER[key] };
  return { kind: 'other', key: ALSO[key] ?? key };
}
