/** Clicking a #tag anywhere asks the app to list the notes with that tag. */
export const TAG_CLICK_EVENT = 'osmium:tag-click';

export interface TagClickDetail {
  tag: string;
  x: number;
  y: number;
}

export function emitTagClick(tag: string, x: number, y: number): void {
  window.dispatchEvent(new CustomEvent<TagClickDetail>(TAG_CLICK_EVENT, { detail: { tag, x, y } }));
}

/** For click handlers on rendered HTML: true if the click was on a tag chip (and was handled). */
export function handleTagChipClick(e: { target: EventTarget | null; clientX: number; clientY: number; preventDefault(): void }): boolean {
  const el = (e.target as HTMLElement | null)?.closest?.('[data-osmium-tag]');
  const tag = el?.getAttribute('data-osmium-tag');
  if (!tag) return false;
  e.preventDefault();
  emitTagClick(tag, e.clientX, e.clientY);
  return true;
}

/** `#start/1350` and `#end/…` set a note's lifespan; their chips say so. */
export function lifespanTagTitle(tag: string): string | null {
  const m = /^(start|end)\/(.+)$/i.exec(tag);
  if (!m) return null;
  const v = /^\d{1,7}(-\d{1,4}){0,2}$/.test(m[2]) ? m[2] : m[2].replace(/[-_]+/g, ' ');
  return `${m[1].toLowerCase() === 'start' ? 'Starts' : 'Ends'}: ${v}`;
}
