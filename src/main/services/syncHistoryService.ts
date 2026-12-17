import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { NoteRevisionDetail, NoteRevisionMeta, UserProfile } from '../../shared/types';
import { computeLineDiff } from '../../shared/sync/syncDiff';

const MAX_REVISIONS_PER_NOTE = 200;

function getNoteHistoryDir(vaultRoot: string, notePath: string): string {
  const key = crypto.createHash('sha256').update(notePath.replace(/\\/g, '/')).digest('hex').slice(0, 24);
  return path.join(vaultRoot, '.osmium', 'history', key);
}

export async function recordNoteRevision(params: {
  vaultRoot: string;
  notePath: string;
  author: Pick<UserProfile, 'id' | 'displayName' | 'avatarColor'>;
  previousContent: string;
  nextContent: string;
  isRestore?: boolean;
}): Promise<NoteRevisionMeta | null> {
  const { vaultRoot, notePath, author, previousContent, nextContent, isRestore } = params;
  if (!isRestore && previousContent === nextContent) {
    return null;
  }

  const histDir = getNoteHistoryDir(vaultRoot, notePath);
  await fs.mkdir(histDir, { recursive: true });

  const { linesAdded, linesRemoved, deltaSummary } = computeLineDiff(previousContent, nextContent);
  const revisionId = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const meta: NoteRevisionMeta = {
    revisionId,
    notePath: notePath.replace(/\\/g, '/'),
    timestamp: Date.now(),
    authorProfileId: author.id,
    authorName: author.displayName,
    authorColor: author.avatarColor,
    deltaSummary: isRestore ? `Restored (${deltaSummary})` : deltaSummary,
    linesAdded,
    linesRemoved,
    charLength: nextContent.length,
    isRestore,
  };

  await fs.writeFile(path.join(histDir, `${revisionId}.txt`), nextContent, 'utf-8');
  await fs.appendFile(path.join(histDir, 'index.jsonl'), `${JSON.stringify(meta)}\n`, 'utf-8');

  // Prune old revisions beyond MAX_REVISIONS_PER_NOTE
  try {
    const existing = await listNoteRevisions(vaultRoot, notePath);
    if (existing.length > MAX_REVISIONS_PER_NOTE) {
      const keep = existing.slice(0, MAX_REVISIONS_PER_NOTE);
      const drop = existing.slice(MAX_REVISIONS_PER_NOTE);
      for (const oldMeta of drop) {
        await fs.rm(path.join(histDir, `${oldMeta.revisionId}.txt`), { force: true }).catch(() => {});
      }
      const chronological = [...keep].reverse();
      await fs.writeFile(
        path.join(histDir, 'index.jsonl'),
        chronological.map((m) => JSON.stringify(m)).join('\n') + '\n',
        'utf-8'
      );
    }
  } catch {
    // Best-effort pruning
  }

  return meta;
}

export async function listNoteRevisions(
  vaultRoot: string,
  notePath: string
): Promise<NoteRevisionMeta[]> {
  const indexFile = path.join(getNoteHistoryDir(vaultRoot, notePath), 'index.jsonl');
  try {
    const raw = await fs.readFile(indexFile, 'utf-8');
    const items: NoteRevisionMeta[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        items.push(JSON.parse(trimmed) as NoteRevisionMeta);
      } catch {
        // Ignore malformed line
      }
    }
    return items.sort((a, b) => b.timestamp - a.timestamp);
  } catch {
    return [];
  }
}

export async function getRevisionContent(
  vaultRoot: string,
  notePath: string,
  revisionId: string
): Promise<string> {
  // Revision ids are generated as `<epoch-ms>-<hex>`; reject anything else so a crafted id
  // (e.g. "../../secret") can't read files outside the note's history folder.
  if (!/^\d{10,16}-[0-9a-f]{4,32}$/.test(revisionId)) {
    throw new Error('Invalid revision id.');
  }
  const revFile = path.join(getNoteHistoryDir(vaultRoot, notePath), `${revisionId}.txt`);
  return fs.readFile(revFile, 'utf-8');
}

export async function getNoteRevisionDetail(
  vaultRoot: string,
  notePath: string,
  revisionId: string,
  compareAgainstContent?: string
): Promise<NoteRevisionDetail> {
  const list = await listNoteRevisions(vaultRoot, notePath);
  const idx = list.findIndex((r) => r.revisionId === revisionId);
  if (idx === -1) {
    throw new Error(`Revision "${revisionId}" not found.`);
  }
  const meta = list[idx];
  const revContent = await getRevisionContent(vaultRoot, notePath, revisionId);
  // Compare against the immediately preceding revision if available, else current note
  let baseContent = '';
  if (idx + 1 < list.length) {
    baseContent = await getRevisionContent(vaultRoot, notePath, list[idx + 1].revisionId).catch(
      () => ''
    );
  } else if (compareAgainstContent !== undefined) {
    baseContent = '';
  }
  const { diffLines } = computeLineDiff(baseContent, revContent);
  return {
    ...meta,
    content: revContent,
    diffLines,
  };
}
