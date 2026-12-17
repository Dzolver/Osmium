export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  text: string;
}

export function computeLineDiff(
  beforeText: string,
  afterText: string
): { linesAdded: number; linesRemoved: number; deltaSummary: string; diffLines: DiffLine[] } {
  const a = beforeText.replace(/\r\n/g, '\n').split('\n');
  const b = afterText.replace(/\r\n/g, '\n').split('\n');

  // Trim common prefix/suffix for fast LCS on large files
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);
  const diffLines: DiffLine[] = [];

  for (let i = Math.max(0, prefix - 2); i < prefix; i++) {
    diffLines.push({ type: 'context', text: a[i] });
  }

  if (midA.length * midB.length <= 250_000) {
    const m = midA.length;
    const n = midB.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        diffLines.push({ type: 'context', text: midA[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        diffLines.push({ type: 'remove', text: midA[i] });
        i++;
      } else {
        diffLines.push({ type: 'add', text: midB[j] });
        j++;
      }
    }
    while (i < m) {
      diffLines.push({ type: 'remove', text: midA[i++] });
    }
    while (j < n) {
      diffLines.push({ type: 'add', text: midB[j++] });
    }
  } else {
    for (const line of midA) diffLines.push({ type: 'remove', text: line });
    for (const line of midB) diffLines.push({ type: 'add', text: line });
  }

  for (let i = a.length - suffix; i < Math.min(a.length, a.length - suffix + 2); i++) {
    diffLines.push({ type: 'context', text: a[i] });
  }

  const linesAdded = diffLines.filter((d) => d.type === 'add').length;
  const linesRemoved = diffLines.filter((d) => d.type === 'remove').length;
  const deltaSummary = `+${linesAdded} / -${linesRemoved} lines`;
  return { linesAdded, linesRemoved, deltaSummary, diffLines };
}
