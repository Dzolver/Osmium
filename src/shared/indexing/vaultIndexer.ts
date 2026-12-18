import {
  getPosixBasename,
  normalizeVaultPath,
  stripMdExtension,
} from '../constants';
import { maskCodeRegions, parseMarkdownNote } from '../parser/markdownParser';
import type {
  GraphEdge,
  GraphNode,
  GraphSettings,
  ParsedNote,
  ResolvedLink,
  UnlinkedMention,
  VaultEntry,
  VaultSearchHit,
} from '../types';
import { matchesQuery } from './queryFilter';

export function buildSnippetAroundLine(content: string, lineNumber: number): string {
  const lines = content.split(/\r?\n/);
  const idx = Math.max(0, Math.min(lines.length - 1, lineNumber - 1));
  const raw = lines[idx]?.trim() ?? '';
  return raw.length > 160 ? `${raw.slice(0, 157)}...` : raw;
}

export class VaultIndexer {
  private entriesByPath = new Map<string, VaultEntry>();
  private notesByPath = new Map<string, ParsedNote>();
  private rawContentByPath = new Map<string, string>();
  private resolvedLinksBySource = new Map<string, ResolvedLink[]>();
  private backlinksByTarget = new Map<string, ResolvedLink[]>();

  // Fast resolution lookups
  private titleToPaths = new Map<string, string[]>();
  private attachmentNameToPaths = new Map<string, string[]>();
  private aliasToPaths = new Map<string, string[]>();
  /**
   * Lower-cased path -> [first path with that spelling, its position in entriesByPath]. Lets link
   * resolution look paths up instead of scanning every entry per link (quadratic on big vaults).
   * Rebuilt lazily whenever the set of paths changes.
   */
  private lowerPathIndex: Map<string, [string, number]> | null = null;

  private pathsByLower(): Map<string, [string, number]> {
    if (!this.lowerPathIndex) {
      const idx = new Map<string, [string, number]>();
      let order = 0;
      for (const p of this.entriesByPath.keys()) {
        const k = p.toLowerCase();
        if (!idx.has(k)) idx.set(k, [p, order]);
        order++;
      }
      this.lowerPathIndex = idx;
    }
    return this.lowerPathIndex;
  }

  /** The first entry (in insertion order) whose lower-cased path is one of `candidates`. */
  private firstPathMatching(...candidates: string[]): string | null {
    const idx = this.pathsByLower();
    let best: [string, number] | null = null;
    for (const c of candidates) {
      const hit = idx.get(c);
      if (hit && (!best || hit[1] < best[1])) best = hit;
    }
    return best ? best[0] : null;
  }

  clear(): void {
    this.lowerPathIndex = null;
    this.entriesByPath.clear();
    this.notesByPath.clear();
    this.rawContentByPath.clear();
    this.resolvedLinksBySource.clear();
    this.backlinksByTarget.clear();
    this.titleToPaths.clear();
    this.attachmentNameToPaths.clear();
    this.aliasToPaths.clear();
  }

  upsertEntry(entry: VaultEntry, content?: string): void {
    const norm = normalizeVaultPath(entry.path);
    const normalizedEntry: VaultEntry = { ...entry, path: norm };
    if (!this.entriesByPath.has(norm)) this.lowerPathIndex = null;
    this.entriesByPath.set(norm, normalizedEntry);

    if (entry.kind === 'markdown' && content !== undefined) {
      this.rawContentByPath.set(norm, content);
      const parsed = parseMarkdownNote(norm, content, {
        modifiedAt: entry.modifiedAt,
        createdAt: entry.createdAt,
      });
      this.notesByPath.set(norm, parsed);
    }
  }

  removePath(targetPath: string): void {
    const norm = normalizeVaultPath(targetPath);
    if (this.entriesByPath.has(norm)) this.lowerPathIndex = null;
    this.entriesByPath.delete(norm);
    this.notesByPath.delete(norm);
    this.rawContentByPath.delete(norm);
  }

  removePrefix(folderPath: string): void {
    const norm = normalizeVaultPath(folderPath).replace(/\/$/, '');
    const prefix = `${norm}/`;
    for (const p of Array.from(this.entriesByPath.keys())) {
      if (p === norm || p.startsWith(prefix)) {
        this.removePath(p);
      }
    }
  }

  getEntry(p: string): VaultEntry | undefined {
    return this.entriesByPath.get(normalizeVaultPath(p));
  }

  getNote(p: string): ParsedNote | undefined {
    return this.notesByPath.get(normalizeVaultPath(p));
  }

  getRawContent(p: string): string | undefined {
    return this.rawContentByPath.get(normalizeVaultPath(p));
  }

  getAllEntries(): VaultEntry[] {
    return Array.from(this.entriesByPath.values());
  }

  getAllNotes(): ParsedNote[] {
    return Array.from(this.notesByPath.values());
  }

  rebuildIndex(): void {
    this.titleToPaths.clear();
    this.attachmentNameToPaths.clear();
    this.aliasToPaths.clear();
    this.resolvedLinksBySource.clear();
    this.backlinksByTarget.clear();

    for (const entry of this.entriesByPath.values()) {
      if (entry.kind === 'markdown') {
        const titleLower = stripMdExtension(entry.name).toLowerCase();
        const existing = this.titleToPaths.get(titleLower) ?? [];
        existing.push(entry.path);
        this.titleToPaths.set(titleLower, existing);
      } else if (
        entry.kind === 'attachment' ||
        entry.kind === 'canvas' ||
        entry.kind === 'kanban'
      ) {
        const nameLower = entry.name.toLowerCase();
        const existing = this.attachmentNameToPaths.get(nameLower) ?? [];
        existing.push(entry.path);
        this.attachmentNameToPaths.set(nameLower, existing);
      }
    }

    for (const note of this.notesByPath.values()) {
      for (const alias of note.aliases) {
        const aliasLower = alias.toLowerCase();
        const existing = this.aliasToPaths.get(aliasLower) ?? [];
        existing.push(note.path);
        this.aliasToPaths.set(aliasLower, existing);
      }
    }

    for (const note of this.notesByPath.values()) {
      const content = this.rawContentByPath.get(note.path) ?? '';
      const resolvedList: ResolvedLink[] = [];

      for (const link of note.links) {
        const resolvedPath = this.resolveLinkTarget(link.target, note.path);
        const isResolved = resolvedPath !== null;
        const targetPath = resolvedPath ?? `unresolved:${link.target.trim()}`;
        const occ: ResolvedLink = {
          sourcePath: note.path,
          targetPath,
          targetName: link.target,
          heading: link.heading,
          alias: link.alias,
          isEmbed: link.isEmbed,
          isResolved,
          line: link.line,
          snippet: buildSnippetAroundLine(content, link.line),
          raw: link.raw,
          startOffset: link.startOffset,
          endOffset: link.endOffset,
        };
        resolvedList.push(occ);

        const backlinks = this.backlinksByTarget.get(targetPath) ?? [];
        backlinks.push(occ);
        this.backlinksByTarget.set(targetPath, backlinks);
      }

      this.resolvedLinksBySource.set(note.path, resolvedList);
    }
  }

  resolveLinkTarget(rawTarget: string, sourceNotePath?: string): string | null {
    const clean = normalizeVaultPath(rawTarget.trim());
    if (!clean) return null;

    const cleanLower = clean.toLowerCase();
    const withMd = cleanLower.endsWith('.md') ? clean : `${clean}.md`;

    // 1. Exact path match
    const exact = this.firstPathMatching(cleanLower, withMd.toLowerCase());
    if (exact) return exact;

    // 2. Relative to source note directory
    if (sourceNotePath) {
      const slash = sourceNotePath.lastIndexOf('/');
      const dir = slash === -1 ? '' : sourceNotePath.slice(0, slash);
      if (dir) {
        const relCandidate = `${dir}/${clean}`.toLowerCase();
        const relMd = `${dir}/${withMd}`.toLowerCase();
        const rel = this.firstPathMatching(relCandidate, relMd);
        if (rel) return rel;
      }
    }

    // 3. Shortest filename match for markdown notes
    const targetTitleLower = stripMdExtension(getPosixBasename(clean)).toLowerCase();
    const noteMatches = this.titleToPaths.get(targetTitleLower);
    if (noteMatches && noteMatches.length > 0) {
      return noteMatches[0];
    }

    // 4. Attachment / canvas match by filename
    const fileNameLower = getPosixBasename(clean).toLowerCase();
    const attachMatches = this.attachmentNameToPaths.get(fileNameLower);
    if (attachMatches && attachMatches.length > 0) {
      return attachMatches[0];
    }

    // 5. Alias match
    const aliasMatches = this.aliasToPaths.get(cleanLower);
    if (aliasMatches && aliasMatches.length > 0) {
      return aliasMatches[0];
    }

    return null;
  }

  getOutgoingLinks(notePath: string): ResolvedLink[] {
    return this.resolvedLinksBySource.get(normalizeVaultPath(notePath)) ?? [];
  }

  getBacklinks(notePath: string): ResolvedLink[] {
    return this.backlinksByTarget.get(normalizeVaultPath(notePath)) ?? [];
  }

  getAllTags(): Array<{ tag: string; count: number }> {
    const counts = new Map<string, number>();
    for (const note of this.notesByPath.values()) {
      for (const tag of note.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  getUnlinkedMentions(targetPath: string, limit = 50): UnlinkedMention[] {
    const targetNote = this.notesByPath.get(normalizeVaultPath(targetPath));
    if (!targetNote) return [];

    const terms = [targetNote.title, ...targetNote.aliases].filter((t) => t.trim().length >= 3);
    if (terms.length === 0) return [];

    const escaped = terms
      .sort((a, b) => b.length - a.length)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(?<![\\w/])(${escaped.join('|')})(?![\\w])`, 'gi');

    const results: UnlinkedMention[] = [];

    for (const note of this.notesByPath.values()) {
      if (note.path === targetNote.path) continue;
      const raw = this.rawContentByPath.get(note.path);
      if (!raw) continue;

      const masked = maskCodeRegions(raw);
      // Mask frontmatter & existing wikilinks so we never suggest linking inside [[...]] or YAML
      const chars = masked.split('');
      const fmBodyOffset = raw.length - note.contentWithoutFrontmatter.length;
      for (let i = 0; i < fmBodyOffset; i++) {
        if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
      }
      for (const link of note.links) {
        for (let i = link.startOffset; i < link.endOffset && i < chars.length; i++) {
          if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
        }
      }
      const searchable = chars.join('');

      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(searchable)) !== null) {
        const startOffset = match.index;
        const endOffset = startOffset + match[0].length;
        const line = raw.slice(0, startOffset).split('\n').length;
        results.push({
          sourcePath: note.path,
          sourceTitle: note.title,
          targetPath: targetNote.path,
          matchedText: raw.slice(startOffset, endOffset),
          line,
          snippet: buildSnippetAroundLine(raw, line),
          startOffset,
          endOffset,
        });
        if (results.length >= limit) return results;
      }
    }

    return results;
  }

  searchVault(rawQuery: string, limit = 100): VaultSearchHit[] {
    const trimmed = rawQuery.trim();
    if (!trimmed) return [];

    const hits: VaultSearchHit[] = [];
    const terms = trimmed
      .split(/\s+/)
      .filter((t) => !t.startsWith('path:') && !t.startsWith('tag:') && !t.startsWith('-tag:') && !t.startsWith('prop:'))
      .map((t) => t.replace(/^"|"$/g, '').toLowerCase())
      .filter(Boolean);

    for (const note of this.notesByPath.values()) {
      const raw = this.rawContentByPath.get(note.path) ?? '';
      if (
        !matchesQuery(
          {
            path: note.path,
            title: note.title,
            tags: note.tags,
            frontmatter: note.frontmatter,
            content: raw,
          },
          trimmed
        )
      ) {
        continue;
      }

      const matches: VaultSearchHit['matches'] = [];
      let score = 0;
      const titleLower = note.title.toLowerCase();

      if (terms.length === 0) {
        score = 10;
      } else {
        for (const term of terms) {
          if (titleLower === term) score += 100;
          else if (titleLower.includes(term)) score += 40;
          if (note.tags.some((t) => t.toLowerCase().includes(term))) score += 20;
        }
        const lines = raw.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const lineLower = lines[i].toLowerCase();
          for (const term of terms) {
            const idx = lineLower.indexOf(term);
            if (idx !== -1) {
              score += 5;
              if (matches.length < 4) {
                matches.push({
                  line: i + 1,
                  text: lines[i].trim().slice(0, 180),
                  matchStart: idx,
                  matchEnd: idx + term.length,
                });
              }
              break;
            }
          }
        }
      }

      hits.push({
        path: note.path,
        title: note.title,
        score,
        tags: note.tags,
        frontmatter: note.frontmatter,
        matches,
      });
    }

    return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit);
  }

  buildGraphData(
    settings: GraphSettings,
    options?: { localCenterPath?: string | null }
  ): { nodes: GraphNode[]; edges: GraphEdge[] } {
    const nodeMap = new Map<string, GraphNode>();
    const edges: GraphEdge[] = [];
    const seenEdgeIds = new Set<string>();

    const resolveGroupColor = (note: ParsedNote): string => {
      for (const rule of settings.groups) {
        if (!rule.enabled || !rule.query.trim()) continue;
        if (
          matchesQuery(
            {
              path: note.path,
              title: note.title,
              tags: note.tags,
              frontmatter: note.frontmatter,
              content: this.rawContentByPath.get(note.path),
            },
            rule.query
          )
        ) {
          return rule.color;
        }
      }
      return settings.nodeColor;
    };

    // 1. Add note nodes passing search filter
    for (const note of this.notesByPath.values()) {
      if (
        settings.searchQuery.trim() &&
        !matchesQuery(
          {
            path: note.path,
            title: note.title,
            tags: note.tags,
            frontmatter: note.frontmatter,
            content: this.rawContentByPath.get(note.path),
          },
          settings.searchQuery
        )
      ) {
        continue;
      }

      nodeMap.set(note.path, {
        id: note.path,
        label: note.title,
        kind: 'note',
        path: note.path,
        tags: note.tags,
        frontmatter: note.frontmatter,
        degree: 0,
        inDegree: 0,
        outDegree: 0,
        isOrphan: true,
        createdAt: note.createdAt,
        color: resolveGroupColor(note),
      });
    }

    // 2. Add attachments if enabled
    if (settings.showAttachments) {
      for (const entry of this.entriesByPath.values()) {
        if (entry.kind === 'attachment' || entry.kind === 'canvas' || entry.kind === 'kanban') {
          if (
            settings.searchQuery.trim() &&
            !matchesQuery(
              {
                path: entry.path,
                title: entry.name,
                tags: [],
                frontmatter: {},
              },
              settings.searchQuery
            )
          ) {
            continue;
          }
          nodeMap.set(entry.path, {
            id: entry.path,
            label: entry.name,
            kind: 'attachment',
            path: entry.path,
            tags: [],
            frontmatter: {},
            degree: 0,
            inDegree: 0,
            outDegree: 0,
            isOrphan: true,
            createdAt: entry.createdAt,
            color: settings.attachmentColor,
          });
        }
      }
    }

    // 3. Add link edges (and unresolved nodes if enabled)
    for (const [sourcePath, links] of this.resolvedLinksBySource.entries()) {
      const sourceNode = nodeMap.get(sourcePath);
      if (!sourceNode) continue;

      for (const link of links) {
        if (link.isResolved) {
          if (!nodeMap.has(link.targetPath)) continue;
        } else {
          if (!settings.showUnresolved) continue;
          const existingUnresolved = nodeMap.get(link.targetPath);
          if (!existingUnresolved) {
            nodeMap.set(link.targetPath, {
              id: link.targetPath,
              label: link.targetName,
              kind: 'unresolved',
              tags: [],
              frontmatter: {},
              degree: 0,
              inDegree: 0,
              outDegree: 0,
              isOrphan: false,
              createdAt: sourceNode.createdAt,
              color: settings.unresolvedColor,
            });
          } else {
            existingUnresolved.createdAt = Math.min(
              existingUnresolved.createdAt,
              sourceNode.createdAt
            );
          }
        }

        const edgeId = `${sourcePath}->${link.targetPath}`;
        if (!seenEdgeIds.has(edgeId) && sourcePath !== link.targetPath) {
          seenEdgeIds.add(edgeId);
          edges.push({
            id: edgeId,
            source: sourcePath,
            target: link.targetPath,
            kind: link.isEmbed ? 'embed' : 'link',
            isResolved: link.isResolved,
          });
        }
      }
    }

    // 4. Add tag nodes & edges if enabled
    if (settings.showTags) {
      for (const note of this.notesByPath.values()) {
        if (!nodeMap.has(note.path)) continue;
        for (const tag of note.tags) {
          const tagId = `tag:${tag}`;
          const existingTag = nodeMap.get(tagId);
          if (!existingTag) {
            nodeMap.set(tagId, {
              id: tagId,
              label: `#${tag}`,
              kind: 'tag',
              tags: [tag],
              frontmatter: {},
              degree: 0,
              inDegree: 0,
              outDegree: 0,
              isOrphan: false,
              createdAt: note.createdAt,
              color: settings.tagColor,
            });
          } else {
            existingTag.createdAt = Math.min(existingTag.createdAt, note.createdAt);
          }
          const edgeId = `${note.path}->${tagId}`;
          if (!seenEdgeIds.has(edgeId)) {
            seenEdgeIds.add(edgeId);
            edges.push({
              id: edgeId,
              source: note.path,
              target: tagId,
              kind: 'tag',
              isResolved: true,
            });
          }
        }
      }
    }

    // 5. Compute degrees
    for (const edge of edges) {
      const s = nodeMap.get(edge.source);
      const t = nodeMap.get(edge.target);
      if (s && t) {
        s.outDegree++;
        s.degree++;
        s.isOrphan = false;
        t.inDegree++;
        t.degree++;
        t.isOrphan = false;
      }
    }

    // 6. Local graph BFS filtering if localCenterPath is provided
    if (options?.localCenterPath) {
      const center = normalizeVaultPath(options.localCenterPath);
      if (!nodeMap.has(center)) {
        return { nodes: [], edges: [] };
      }

      const visited = new Set<string>([center]);
      let frontier = new Set<string>([center]);
      const depth = Math.max(1, Math.min(4, settings.localDepth));

      for (let d = 0; d < depth; d++) {
        const next = new Set<string>();
        for (const edge of edges) {
          if (settings.localIncludeOutgoing && frontier.has(edge.source) && !visited.has(edge.target)) {
            visited.add(edge.target);
            next.add(edge.target);
          }
          if (settings.localIncludeIncoming && frontier.has(edge.target) && !visited.has(edge.source)) {
            visited.add(edge.source);
            next.add(edge.source);
          }
        }
        frontier = next;
        if (frontier.size === 0) break;
      }

      const localNodes = Array.from(visited)
        .map((id) => nodeMap.get(id)!)
        .filter(Boolean);
      const localEdges = edges.filter((e) => visited.has(e.source) && visited.has(e.target));
      return { nodes: localNodes, edges: localEdges };
    }

    // 7. Filter orphans on global graph if disabled
    let finalNodes = Array.from(nodeMap.values());
    if (!settings.showOrphans) {
      finalNodes = finalNodes.filter((n) => !n.isOrphan);
    }
    const finalNodeSet = new Set(finalNodes.map((n) => n.id));
    const finalEdges = edges.filter(
      (e) => finalNodeSet.has(e.source) && finalNodeSet.has(e.target)
    );

    return { nodes: finalNodes, edges: finalEdges };
  }

  getSnapshotSummary() {
    const resolvedLinksBySource: Record<string, ResolvedLink[]> = {};
    for (const [k, v] of this.resolvedLinksBySource.entries()) {
      resolvedLinksBySource[k] = v;
    }
    const backlinksByTarget: Record<string, ResolvedLink[]> = {};
    for (const [k, v] of this.backlinksByTarget.entries()) {
      backlinksByTarget[k] = v;
    }
    const notes: Record<string, ParsedNote> = {};
    for (const [k, v] of this.notesByPath.entries()) {
      notes[k] = v;
    }
    return {
      entries: this.getAllEntries(),
      notes,
      resolvedLinksBySource,
      backlinksByTarget,
      allTags: this.getAllTags(),
    };
  }
}
