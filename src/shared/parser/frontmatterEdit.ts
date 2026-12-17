import { stringify as stringifyYaml } from 'yaml';
import { extractFrontmatter } from './markdownParser';

export class FrontmatterError extends Error {}

/** Set and/or remove YAML frontmatter properties, creating the block if needed. */
export function setFrontmatter(
  content: string,
  set: Record<string, unknown>,
  remove: string[] = []
): string {
  const fm = extractFrontmatter(content);
  if (fm.error) throw new FrontmatterError(`The note's existing frontmatter is invalid YAML: ${fm.error}`);
  const next: Record<string, unknown> = { ...fm.frontmatter, ...set };
  for (const k of remove) delete next[k];
  const body = content.slice(fm.bodyStartOffset);
  if (Object.keys(next).length === 0) return body.replace(/^\n/, '');
  const yaml = stringifyYaml(next, { lineWidth: 0 }).trimEnd();
  return `---\n${yaml}\n---\n${fm.bodyStartOffset === 0 && body && !body.startsWith('\n') ? '\n' : ''}${body}`;
}
