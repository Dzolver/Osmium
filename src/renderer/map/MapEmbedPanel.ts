/** A map inside a note (0.31): an element that can be put anywhere, like the panel of a sheet. */
import type { Root } from 'react-dom/client';
import type { SheetPanelOptions } from '../sheet/SheetPanel';

export class MapEmbedPanel {
  readonly el = document.createElement('div');
  private root: Root | null = null;
  private closed = false;

  constructor(private o: SheetPanelOptions) {
    this.el.className = 'map-embed-host';
    // Keys and clicks on the map are not for the note around it.
    for (const type of ['keydown', 'keyup'] as const) this.el.addEventListener(type, (e) => { if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); });
    for (const type of ['keypress', 'mousedown', 'pointerdown', 'dblclick', 'click', 'paste', 'copy', 'cut', 'beforeinput'] as const) this.el.addEventListener(type, (e) => e.stopPropagation());
    // The drawing code is only loaded when a note shows a map.
    void Promise.all([import('react-dom/client'), import('./MapEmbed')]).then(([dom]) => {
      if (this.closed) return;
      this.root = dom.createRoot(this.el);
      void this.draw();
    });
  }
  private async draw(): Promise<void> {
    const { renderMapEmbed } = await import('./MapEmbed');
    if (!this.closed) this.root?.render(renderMapEmbed(this.o));
  }
  update(o: SheetPanelOptions): void {
    this.o = o;
    void this.draw();
  }
  destroy(): void {
    this.closed = true;
    const root = this.root;
    this.root = null;
    // Not while React is drawing something else.
    setTimeout(() => root?.unmount());
  }
}
