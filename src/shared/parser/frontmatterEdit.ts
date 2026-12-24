import { isCollection, isSeq, parseDocument, Document } from 'yaml';
import { extractFrontmatter } from './markdownParser';

export class FrontmatterError extends Error {}

/**
 * Set and/or remove YAML frontmatter properties, creating the block if needed. Properties that
 * aren't named keep their exact form: order, comments, quoting and list style.
 */
export function setFrontmatter(
  content: string,
  set: Record<string, unknown>,
  remove: string[] = []
): string {
  const fm = extractFrontmatter(content);
  if (fm.error) throw new FrontmatterError(`The note's existing frontmatter is invalid YAML: ${fm.error}`);
  const block = content.slice(0, fm.bodyStartOffset);
  const eol = block.includes('\r\n') ? '\r\n' : '\n';
  const source = block
    .replace(/\r\n/g, '\n')
    .replace(/^---\n/, '')
    .replace(/(^|\n)---[ \t]*\n?$/, '$1');
  let doc: Document = parseDocument(source);
  if (!isCollection(doc.contents)) doc = new Document({});
  for (const [key, value] of Object.entries(set)) {
    if (value === undefined) continue;
    const old = doc.get(key, true);
    const node = doc.createNode(value);
    // Lists keep the style they had; new tag lists are written on one line.
    if (isSeq(node)) node.flow = isSeq(old) ? old.flow : key === 'tags';
    doc.set(key, node);
  }
  for (const key of remove) doc.delete(key);

  const body = content.slice(fm.bodyStartOffset);
  const left = isCollection(doc.contents) ? doc.contents.items.length : 0;
  if (left === 0) return body.replace(/^\r?\n/, '');
  const yaml = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd().replace(/\n/g, eol);
  return `---${eol}${yaml}${eol}---${eol}${fm.bodyStartOffset === 0 && body && !/^\r?\n/.test(body) ? eol : ''}${body}`;
}
