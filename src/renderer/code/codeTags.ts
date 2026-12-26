/** Classes for the parts of code. The colors are in styles/code.css, for each kind of theme. */
import { markdownLanguage } from '@codemirror/lang-markdown';
import { languageDataProp } from '@codemirror/language';
import { tagHighlighter, Tag, tags as t } from '@lezer/highlight';

export const codeTags = {
  /** TODO:, BUG: in a comment. */
  codeMark: Tag.define(t.comment),
  /** EditAnywhere in UPROPERTY(EditAnywhere). */
  codeSpecifier: Tag.define(t.attributeName),
};

export const codeHighlighter = tagHighlighter(
  [
    { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier, t.self], class: 'hl-key' },
    { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], class: 'hl-type' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName)), t.function(t.definition(t.propertyName)), t.labelName], class: 'hl-fn' },
    { tag: [t.string, t.special(t.string), t.character, t.regexp, t.attributeValue, t.url, t.special(t.brace)], class: 'hl-str' },
    { tag: t.escape, class: 'hl-esc' },
    { tag: [t.number, t.integer, t.float, t.unit, t.color], class: 'hl-num' },
    { tag: [t.bool, t.null, t.atom, t.constant(t.variableName), t.constant(t.name), t.standard(t.name)], class: 'hl-const' },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], class: 'hl-com' },
    { tag: codeTags.codeMark, class: 'hl-mark' },
    { tag: [t.macroName, t.meta, t.processingInstruction, t.documentMeta], class: 'hl-macro' },
    { tag: [t.attributeName, t.annotation, codeTags.codeSpecifier], class: 'hl-attr' },
    { tag: [t.tagName, t.angleBracket], class: 'hl-tag' },
    { tag: [t.propertyName, t.definition(t.propertyName), t.definition(t.variableName), t.special(t.variableName)], class: 'hl-prop' },
    { tag: [t.operator, t.punctuation, t.separator, t.bracket], class: 'hl-op' },
    { tag: t.inserted, class: 'hl-ins' },
    { tag: t.deleted, class: 'hl-del' },
    { tag: [t.heading, t.strong], class: 'hl-strong' },
    { tag: t.invalid, class: 'hl-bad' },
  ],
  // The note's own Markdown has its own styles.
  { scope: (node) => node.prop(languageDataProp) !== markdownLanguage.data }
);
