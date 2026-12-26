/**
 * C++ with Unreal Engine: goes by words and what stands next to them instead of a full grammar, so that macros such as
 * UCLASS(), unfinished code and single functions in a note get their colors too.
 */
import { StreamLanguage, type StringStream } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { codeTags } from './codeTags';

const words = (s: string) => new Set(s.split(/\s+/));
const KEYWORDS = words(
  'alignas alignof and and_eq asm auto bitand bitor break case catch class co_await co_return co_yield compl concept const consteval constexpr constinit const_cast continue decltype default delete do dynamic_cast else enum explicit export extern final for friend goto if import inline module mutable namespace new noexcept not not_eq operator or or_eq override private protected public register reinterpret_cast requires restrict return signed sizeof static static_assert static_cast struct switch template this thread_local throw try typedef typeid typename union unsigned using virtual volatile while xor xor_eq'
);
const ATOMS = words('true false nullptr NULL TRUE FALSE INDEX_NONE NAME_None');
const TYPES = words(
  'void bool char char8_t char16_t char32_t wchar_t short int long float double size_t ptrdiff_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t intptr_t uintptr_t ' +
    'int8 int16 int32 int64 uint8 uint16 uint32 uint64 SIZE_T SSIZE_T PTRINT UPTRINT TCHAR ANSICHAR WIDECHAR UTF8CHAR'
);
/** float4, half3x3, int2, vec3, mat4, sampler2D, Texture2D */
const SHADER_TYPE = /^(?:(?:float|half|fixed|double|int|uint|bool|min16float|min16int|min16uint)[1-4](?:x[1-4])?|half|fixed|uint|[iubd]?vec[2-4]|mat[2-4](?:x[2-4])?|[iu]?sampler\w+|Sampler(?:Comparison)?State|(?:RW)?(?:Texture(?:1D|2D|3D|Cube)\w*|(?:Structured|ByteAddress)?Buffer)|MaterialFloat[2-4]?)$/;
const SHADER_KEYWORDS = words('in out inout uniform varying attribute layout location binding cbuffer tbuffer discard precision highp mediump lowp flat smooth nointerpolation groupshared numthreads technique pass var let fn');
const SHADER_VALUE = /^(?:SV_\w+|gl_\w+|(?:TEXCOORD|COLOR|POSITION|NORMAL|TANGENT)\d*)$/;

/** Standard names that are types although they look like variables. */
const STD_TYPES = words('string string_view vector array deque list map set unordered_map unordered_set pair tuple optional variant any span unique_ptr shared_ptr weak_ptr function thread mutex atomic ostream istream');
/** What stands in their brackets are settings: EditAnywhere, Category = "…". */
const SPECIFIED = words('UCLASS USTRUCT UENUM UINTERFACE UPROPERTY UFUNCTION UDELEGATE UPARAM UMETA');
const UNREAL_MACROS = words('TEXT TEXTVIEW LOCTEXT NSLOCTEXT INVTEXT check checkf checkSlow checkNoEntry ensure ensureMsgf ensureAlways ensureAlwaysMsgf verify verifyf unimplemented FORCEINLINE FORCENOINLINE UE_LOG UE_LOGFMT UE_DEPRECATED SLATE_BEGIN_ARGS SLATE_END_ARGS SNew SAssignNew SLATE_ARGUMENT SLATE_EVENT');
/** AActor, UObject, FString, TArray, EKeys, SWidget, IInterface, ABP_Door, FST_Save */
const UNREAL_TYPE = /^[AUFTESI](?=[A-Z])(?=\w*[a-z])\w+$/;
const CONSTANT = /^(?:[A-Z][A-Z0-9]*_[A-Z0-9_]*|[A-Z][A-Z0-9]{2,}|NAME_[A-Z]\w*|k[A-Z]\w*)$/;
const MACRO_CALL = /^(?:DECLARE|DEFINE|IMPLEMENT|GENERATED|BEGIN|END|DEPRECATED|DOREPLIFETIME)_\w+$|^DOREPLIFETIME$/;
const NUMBER = /^(?:0[xX][\da-fA-F']+(?:\.[\da-fA-F']*)?(?:[pP][+-]?\d+)?|0[bB][01']+|(?:\d[\d']*\.?[\d']*|\.\d[\d']*)(?:[eE][+-]?\d+)?)[a-zA-Z_]*/;
const MARK = /^(?:BUG|FIXME|TODO|HACK|XXX|NOTE|WARNING|DEPRECATED)\b:?/;

interface State {
  inside: null | 'line' | 'comment' | 'string' | 'raw';
  /** End of a raw string: )delimiter" */
  rawEnd: string;
  /** Brackets still open in UPROPERTY(…); 0 outside of it. */
  specs: number;
  /** The next word names a type: after class, struct, enum … */
  names: boolean;
  /** After . or -> */
  member: boolean;
  include: boolean;
  shader: boolean;
}

function comment(s: StringStream, block: boolean, st: State): string {
  if (s.match(MARK)) return 'codeMark';
  while (!s.eol()) {
    if (block && s.match('*/')) {
      st.inside = null;
      break;
    }
    // Stop before a mark so that it gets its own color.
    const before = s.pos === 0 ? ' ' : s.string[s.pos - 1];
    if (/\W/.test(before) && s.match(MARK, false) && s.pos > s.start) break;
    s.next();
  }
  return 'comment';
}

function string(s: StringStream, st: State): string {
  if (s.match(/^\\(?:x[\da-fA-F]+|u[\da-fA-F]{4}|U[\da-fA-F]{8}|[0-7]{1,3}|.)/)) return 'escape';
  if (s.match(/^%(?:[-+ #0]*(?:\*|\d+)?(?:\.(?:\*|\d+))?(?:hh|h|ll|l|z|j|t|L)?[diouxXeEfFgGaAcspn]|%)/)) return 'escape';
  if (s.eat('"')) {
    st.inside = null;
    return 'string';
  }
  if (!s.eatWhile(/[^"\\%]/)) s.next();
  // Goes on in the next line only after a backslash.
  if (s.eol()) st.inside = null;
  return 'string';
}

function raw(s: StringStream, st: State): string {
  const end = s.string.indexOf(st.rawEnd, s.pos);
  if (end < 0) s.skipToEnd();
  else {
    s.pos = end + st.rawEnd.length;
    st.inside = null;
  }
  return 'string';
}

function word(s: StringStream, st: State): string | null {
  const w = s.current();
  const member = st.member;
  const names = st.names;
  st.member = false;
  if (!member && KEYWORDS.has(w)) {
    st.names = /^(?:class|struct|enum|union|typename|namespace|concept|new)$/.test(w) || (names && /^(?:class|struct|final|const)$/.test(w));
    if (w === 'this') return 'self';
    return 'keyword';
  }
  if (!member && ATOMS.has(w)) return 'atom';
  if (!member && TYPES.has(w)) return 'standardType';
  if (st.shader && !member) {
    if (SHADER_TYPE.test(w)) return 'standardType';
    if (SHADER_KEYWORDS.has(w)) return 'keyword';
    if (SHADER_VALUE.test(w)) return 'constant';
  }
  const call = Boolean(s.match(/^\s*\(/, false));
  if (!member && SPECIFIED.has(w)) {
    if (call) st.specs = -1;
    return 'macroName';
  }
  // class MYGAME_API AHero : public ACharacter
  if (/^[A-Z][A-Z0-9]*_API$/.test(w)) {
    st.names = names;
    return 'macroName';
  }
  if (!member && (UNREAL_MACROS.has(w) || MACRO_CALL.test(w) || (call && /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/.test(w) && w.length > 2))) return 'macroName';
  if (st.specs > 0) return s.match(/^\s*::/, false) ? 'typeName' : 'codeSpecifier';
  if (names) {
    st.names = false;
    return 'typeName';
  }
  if (!member && s.match(/^\s*::/, false)) return 'typeName';
  if (!member && UNREAL_TYPE.test(w)) return 'typeName';
  if (call || (!member && s.match(/^\s*<[^<>;(){}]*(?:<[^<>;(){}]*>)?[^<>;(){}]*>\s*\(/, false))) return member ? 'methodName' : 'functionName';
  if (member) return 'propertyName';
  if (CONSTANT.test(w)) return 'constant';
  if (STD_TYPES.has(w) && (s.match(/^\s*[<&*]/, false) || /::\s*$/.test(s.string.slice(0, s.start)))) return 'typeName';
  // "Foo Bar", "Foo* Bar", "Foo<…": the first word is a type.
  if (s.match(/^(?:<[^;(){}]*>)?[*&]*\s+(?:const\s+)?[*&]*[A-Za-z_]\w*\s*(?:[;=,){([:]|$)/, false) || (/^[A-Z]/.test(w) && s.match(/^(?:[*&]+[>,)]|<[A-Za-z_])/, false))) return 'typeName';
  return null;
}

function token(s: StringStream, st: State): string | null {
  if (st.inside === 'line' && s.sol()) st.inside = null;
  if (st.inside === 'line') return comment(s, false, st);
  if (st.inside === 'comment') return comment(s, true, st);
  if (st.inside === 'raw') return raw(s, st);
  if (st.inside === 'string') return string(s, st);
  if (s.sol()) st.include = false;
  if (s.eatSpace()) return null;

  if (s.match('//')) {
    st.inside = 'line';
    return comment(s, false, st);
  }
  if (s.match('/*')) {
    st.inside = 'comment';
    return comment(s, true, st);
  }
  // Only spaces before it: a line for the preprocessor.
  if (s.peek() === '#' && !s.string.slice(0, s.pos).trim()) {
    s.match(/^#\s*\w*/);
    st.include = /include|import/.test(s.current());
    return 'processing';
  }
  if (st.include && s.match(/^<[^>]*>/)) return 'string';
  if (s.match(/^(?:u8|[uUL])?R"([^\s()\\]{0,16})\(/, false)) {
    const m = s.match(/^(?:u8|[uUL])?R"([^\s()\\]{0,16})\(/) as RegExpMatchArray;
    st.inside = 'raw';
    st.rawEnd = `)${m[1]}"`;
    return 'string';
  }
  if (s.match(/^(?:u8|[uUL])?"/)) {
    st.member = false;
    st.inside = 'string';
    if (s.eol()) st.inside = null;
    return 'string';
  }
  if (s.match(/^(?:u8|[uUL])?'(?:\\.[^']{0,8}|[^'\\])'/)) return 'character';
  if (/[\d.]/.test(s.peek() ?? '') && s.match(NUMBER)) return 'number';
  if (s.match(/^\[\[[^\]]*\]\]/)) return 'attribute';
  if (s.match(/^[A-Za-z_]\w*/)) return word(s, st);

  if (s.match('->') || (s.peek() === '.' && s.eat('.'))) {
    st.member = true;
    return 'operator';
  }
  if (s.match('::')) return 'operator';
  const c = s.next()!;
  st.names = false;
  if (c === '(') st.specs = st.specs === -1 ? 1 : st.specs > 0 ? st.specs + 1 : 0;
  else if (c === ')' && st.specs > 0) st.specs--;
  if (/[()[\]{};,]/.test(c)) return 'punctuation';
  if (/[-+*/%=<>!&|^~?:]/.test(c)) return 'operator';
  return null;
}

const define = (name: string, shader: boolean) => StreamLanguage.define<State>({
  name,
  startState: () => ({ inside: null, rawEnd: '', specs: 0, names: false, member: false, include: false, shader }),
  copyState: (s) => ({ ...s }),
  token,
  blankLine: () => undefined,
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, closeBrackets: { brackets: ['(', '[', '{', '"'] } },
  tokenTable: {
    ...codeTags,
    standardType: t.standard(t.typeName), functionName: t.function(t.variableName), methodName: t.function(t.propertyName), constant: t.constant(t.variableName),
    processing: t.processingInstruction, attribute: t.annotation, self: t.self,
  },
});

export const cppLanguage = define('cpp', false);
/** HLSL, GLSL and Unreal's .usf and .ush */
export const shaderLanguage = define('shader', true);
