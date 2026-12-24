/**
 * Starting points for new notes (0.14). A template is plain Markdown: the title, a tag so the notes
 * can be found and grouped, and headings with short prompts to write over.
 */
import { setFrontmatter } from './parser/frontmatterEdit';

export type TemplateId = 'blank' | 'profile' | 'design-document' | 'literature-event' | 'coding-specification' | 'light-novel-chapter';

export interface NoteTemplate {
  id: TemplateId;
  name: string;
  description: string;
  /** Goes in `tags:`; none for a blank note. */
  tag: string | null;
  /** Text under the title. */
  body: string;
}

export const NOTE_TEMPLATES: readonly NoteTemplate[] = [
  { id: 'blank', name: 'Blank note', description: 'Just a title.', tag: null, body: '' },
  {
    id: 'profile',
    name: 'Profile',
    description: 'A person or character: looks, personality, history and relationships.',
    tag: 'profile',
    body: `> One sentence that sums them up.

## At a glance

| | |
| --- | --- |
| Full name |  |
| Also known as |  |
| Age |  |
| Occupation |  |
| Home |  |

## Appearance

What people notice first, and what they notice later.

## Personality

- **Strengths:**
- **Flaws:**
- **Habits:**

## Goals and fears

- **Wants:**
- **Needs:**
- **Fears:**

## Background

Where they come from and what shaped them.

## Relationships

- Link a note with [[ and say what they are to each other.

## Notes

`,
  },
  {
    id: 'design-document',
    name: 'Design Document',
    description: 'What to build and why: goals, the design, other options, risks and plan.',
    tag: 'design-document',
    body: `**Status:** Draft
**Owner:**
**Reviewers:**

## Summary

The problem and the proposed answer, in a few sentences.

## Background

What someone new needs to know first.

## Goals

- 

## Not goals

- 

## Design

### Overview

How it works, from the outside in.

### Details

The parts that are hard, new or easy to get wrong.

## Other options

| Option | For | Against |
| --- | --- | --- |
|  |  |  |

## Risks

| Risk | What we do about it |
| --- | --- |
|  |  |

## Plan

- [ ] First step

## Open questions

- [ ] 

`,
  },
  {
    id: 'literature-event',
    name: 'Literature Event',
    description: 'Something that happens in a story: when, where, who, and what it changes.',
    tag: 'literature-event',
    body: `> What happens, in one sentence.

Fill in **Starts** (and **Ends**) in the details above to put this on the timeline.

## Who is there

- Link each person with [[ and say what they do here.

## What leads to it

The causes, and what each side wants.

## What happens

1. 

## What changes

- **Right away:**
- **Later:**

## How it is told

Whose eyes we see it through, and what the reader knows that the characters don't.

## Themes and symbols

- 

## Where it appears

- Chapter or scene:

`,
  },
  {
    id: 'coding-specification',
    name: 'Coding Specification',
    description: 'What code must do: requirements, interface, data, errors and tests.',
    tag: 'coding-specification',
    body: `**Status:** Draft
**Version:** 0.1

## Purpose

What this does and who uses it.

## Scope

- **Included:**
- **Not included:**

## Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| R1 |  | Must |
| R2 |  | Should |

## Interface

\`\`\`ts
// Functions, endpoints or commands, with their types.
\`\`\`

## Data

| Field | Type | Rules |
| --- | --- | --- |
|  |  |  |

## Behaviour

1. 

## Errors and edge cases

| When | Then |
| --- | --- |
|  |  |

## Performance and security

- 

## Tests

- [ ] R1:

## Open questions

- [ ] 

`,
  },
  {
    id: 'light-novel-chapter',
    name: 'Light Novel Chapter',
    description: 'Plan and draft in one note: scenes, the hook, the chapter and its illustrations.',
    tag: 'light-novel-chapter',
    body: `**Volume:**
**Chapter:**
**Point of view:**
**Word goal:** 3000

## Plan

- **Hook:** the first line or image.
- **Goal:** what the lead wants in this chapter.
- **Turn:** what goes wrong or changes.
- **Cliffhanger:** why the reader turns the page.

### Scenes

- [ ] Scene 1: where, who, what changes
- [ ] Scene 2:
- [ ] Scene 3:

### Illustrations

- A moment worth drawing:

---pagebreak---

## Chapter

Start writing here.

* * *

---pagebreak---

## Afterword and notes

- Threads to pick up later:

`,
  },
];

export function findTemplate(id: string): NoteTemplate {
  return NOTE_TEMPLATES.find((t) => t.id === id) ?? NOTE_TEMPLATES[0];
}

/** The text of a new note. */
export function templateContent(id: TemplateId, title: string): string {
  const t = findTemplate(id);
  const text = `# ${title}\n\n${t.body}`;
  return t.tag ? setFrontmatter(text, { tags: [t.tag] }) : text;
}

/** A file name from what was typed, or why it can't be one. */
export function checkNoteTitle(typed: string): { ok: true; title: string } | { ok: false; error: string } {
  const title = typed.trim().replace(/\.md$/i, '').trim() || 'Untitled';
  if (/[\\/:*?"<>|#^[\]\u0000-\u001f]/.test(title)) return { ok: false, error: 'Names can\'t contain \\ / : * ? " < > | # ^ [ ]' };
  if (/^\.|\.$/.test(title)) return { ok: false, error: "Names can't start or end with a dot." };
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(title)) return { ok: false, error: 'Windows keeps that name for itself.' };
  if (title.length > 120) return { ok: false, error: 'That name is too long.' };
  return { ok: true, title };
}
