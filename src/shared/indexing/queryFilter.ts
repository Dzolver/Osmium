export interface QueryTarget {
  path?: string;
  title?: string;
  tags: string[];
  frontmatter: Record<string, unknown>;
  content?: string;
}

interface ParsedToken {
  negated: boolean;
  kind: 'path' | 'folder' | 'tag' | 'prop' | 'text';
  key?: string;
  operator?: '=' | '!=' | ':';
  value: string;
}

function tokenizeQuery(raw: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (/\s/.test(ch) && !inQuotes) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

export function parseQuery(rawQuery: string): ParsedToken[] {
  const rawTokens = tokenizeQuery(rawQuery.trim());
  const parsed: ParsedToken[] = [];

  for (const tok of rawTokens) {
    let body = tok;
    let negated = false;
    if (body.startsWith('-') && body.length > 1) {
      negated = true;
      body = body.slice(1);
    }

    const lower = body.toLowerCase();
    if (lower.startsWith('folder:')) {
      parsed.push({
        negated,
        kind: 'folder',
        value: body.slice(7).replace(/^\/+|\/+$/g, '').toLowerCase(),
      });
    } else if (lower.startsWith('path:')) {
      parsed.push({
        negated,
        kind: 'path',
        value: body.slice(5).toLowerCase(),
      });
    } else if (lower.startsWith('tag:')) {
      const val = body.slice(4).replace(/^#/, '').toLowerCase();
      if (val) {
        parsed.push({ negated, kind: 'tag', value: val });
      }
    } else if (lower.startsWith('prop:')) {
      const expr = body.slice(5);
      const neqIdx = expr.indexOf('!=');
      const eqIdx = expr.indexOf('=');
      const colIdx = expr.indexOf(':');
      if (neqIdx !== -1) {
        parsed.push({
          negated,
          kind: 'prop',
          key: expr.slice(0, neqIdx).trim().toLowerCase(),
          operator: '!=',
          value: expr.slice(neqIdx + 2).trim().toLowerCase(),
        });
      } else if (eqIdx !== -1) {
        parsed.push({
          negated,
          kind: 'prop',
          key: expr.slice(0, eqIdx).trim().toLowerCase(),
          operator: '=',
          value: expr.slice(eqIdx + 1).trim().toLowerCase(),
        });
      } else if (colIdx !== -1) {
        parsed.push({
          negated,
          kind: 'prop',
          key: expr.slice(0, colIdx).trim().toLowerCase(),
          operator: ':',
          value: expr.slice(colIdx + 1).trim().toLowerCase(),
        });
      } else {
        parsed.push({
          negated,
          kind: 'prop',
          key: expr.trim().toLowerCase(),
          operator: ':',
          value: '',
        });
      }
    } else if (body.startsWith('[') && body.endsWith(']') && body.includes(':')) {
      const inner = body.slice(1, -1);
      const colIdx = inner.indexOf(':');
      parsed.push({
        negated,
        kind: 'prop',
        key: inner.slice(0, colIdx).trim().toLowerCase(),
        operator: '=',
        value: inner.slice(colIdx + 1).trim().toLowerCase(),
      });
    } else if (body.startsWith('#') && body.length > 1) {
      parsed.push({
        negated,
        kind: 'tag',
        value: body.slice(1).toLowerCase(),
      });
    } else {
      parsed.push({
        negated,
        kind: 'text',
        value: lower,
      });
    }
  }

  return parsed;
}

function matchTag(tags: string[], queryTag: string): boolean {
  return tags.some((t) => {
    const tl = t.toLowerCase();
    return tl === queryTag || tl.startsWith(`${queryTag}/`);
  });
}

function matchProp(
  frontmatter: Record<string, unknown>,
  key: string,
  operator: '=' | '!=' | ':',
  expected: string
): boolean {
  const entries = Object.entries(frontmatter);
  const found = entries.find(([k]) => k.toLowerCase() === key);
  if (!found) {
    return operator === '!=';
  }

  const rawVal = found[1];
  const values: string[] = Array.isArray(rawVal)
    ? rawVal.map((v) => String(v).toLowerCase())
    : rawVal === null || rawVal === undefined
      ? []
      : [String(rawVal).toLowerCase()];

  if (!expected) {
    return operator === '!=' ? values.length === 0 : values.length > 0;
  }

  if (operator === '!=') {
    return !values.some((v) => v === expected);
  }
  if (operator === '=') {
    return values.some((v) => v === expected);
  }
  return values.some((v) => v.includes(expected));
}

export function matchesQuery(target: QueryTarget, rawQuery: string): boolean {
  const tokens = parseQuery(rawQuery);
  if (tokens.length === 0) return true;

  const pathLower = (target.path ?? '').toLowerCase();
  const slashIdx = pathLower.lastIndexOf('/');
  const folderLower = slashIdx === -1 ? '' : pathLower.slice(0, slashIdx);
  const titleLower = (target.title ?? '').toLowerCase();
  const contentLower = (target.content ?? '').toLowerCase();

  for (const token of tokens) {
    let matched = false;
    if (token.kind === 'folder') {
      if (!token.value) {
        matched = folderLower === '';
      } else {
        matched =
          folderLower === token.value ||
          folderLower.startsWith(`${token.value}/`) ||
          folderLower.split('/').some((seg) => seg === token.value || seg.includes(token.value));
      }
    } else if (token.kind === 'path') {
      matched = pathLower.includes(token.value);
    } else if (token.kind === 'tag') {
      matched = matchTag(target.tags, token.value);
    } else if (token.kind === 'prop') {
      matched = matchProp(
        target.frontmatter,
        token.key ?? '',
        token.operator ?? '=',
        token.value
      );
    } else {
      matched =
        titleLower.includes(token.value) ||
        pathLower.includes(token.value) ||
        target.tags.some((t) => t.toLowerCase().includes(token.value)) ||
        contentLower.includes(token.value) ||
        Object.values(target.frontmatter).some((v) =>
          String(v).toLowerCase().includes(token.value)
        );
    }

    if (token.negated ? matched : !matched) {
      return false;
    }
  }

  return true;
}
