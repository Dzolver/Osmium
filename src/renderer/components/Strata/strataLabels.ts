/**
 * Strata labels, drawn as DOM text over the canvas:
 * - Note names at the foot of each stack, so the city can be read without hovering. Only buildings
 *   drawn in full get one; focused notes first, then the best linked, then the nearest; labels that
 *   would overlap are dropped, so there are never more than fit.
 * - Era names on their floors, at the city's left edge as seen from the camera.
 * Updated only when a frame is drawn.
 */
import type { StrataEraPlane, StrataModel } from '../../../shared/strata/strataModel';
import type { StrataScene } from './strataScene';

const MAX_LABELS = 140;

/** left, top, right, bottom in px */
type Box = [number, number, number, number];

export interface LabelOptions {
  showNames: boolean;
  /** Name size in px (era labels follow). */
  labelSize: number;
  /** Building indices in focus (hovered/selected and their links), or null. */
  focus: Set<number> | null;
  selected: number | null;
  eras: StrataEraPlane[];
}

export class StrataLabels {
  private names: HTMLSpanElement[] = [];
  private eraNodes: HTMLSpanElement[] = [];
  private nameLayer: HTMLDivElement;
  private eraLayer: HTMLDivElement;

  constructor(host: HTMLElement) {
    this.nameLayer = document.createElement('div');
    this.nameLayer.className = 'strata-name-layer';
    this.eraLayer = document.createElement('div');
    this.eraLayer.className = 'strata-era-layer';
    host.append(this.nameLayer, this.eraLayer);
    for (let i = 0; i < MAX_LABELS; i++) {
      const el = document.createElement('span');
      el.className = 'strata-name';
      el.style.display = 'none';
      this.nameLayer.appendChild(el);
      this.names.push(el);
    }
  }

  private appliedSize = 0;

  update(scene: StrataScene, model: StrataModel, opts: LabelOptions): void {
    if (opts.labelSize !== this.appliedSize) {
      this.appliedSize = opts.labelSize;
      this.nameLayer.style.setProperty('--strata-name-size', `${opts.labelSize}px`);
      this.eraLayer.style.setProperty('--strata-era-size', `${Math.max(11, Math.round(opts.labelSize * 0.95))}px`);
    }
    // Era labels first: note names keep clear of them.
    const reserved = this.updateEras(scene, model, opts.eras);
    this.updateNames(scene, model, opts, reserved);
  }

  private updateNames(scene: StrataScene, model: StrataModel, opts: LabelOptions, reserved: Box[]): void {
    let used = 0;
    if (opts.showNames) {
      const rect = scene.renderer.domElement.getBoundingClientRect();
      const W = rect.width;
      const H = rect.height;
      const cam = scene.camera.position;
      const t = scene.controls.target;
      const camDist = cam.distanceTo(t);
      const reach = Math.max(260, camDist * 1.6);
      const cands: Array<{ bi: number; x: number; y: number; score: number; dist: number }> = [];
      const consider = (bi: number) => {
        const b = model.buildings[bi];
        if (!b) return;
        const dist = Math.hypot(b.x - cam.x, b.y0 - cam.y, b.z - cam.z);
        const focused = opts.focus?.has(bi) ?? false;
        if (!focused && dist > reach) return;
        if (opts.focus && !focused) return;
        const p = scene.project(b.x, b.y0, b.z);
        if (!p.visible || p.x < -40 || p.y < -20 || p.x > W + 40 || p.y > H + 20) return;
        const score = (bi === opts.selected ? 1000 : focused ? 100 : 0) + (model.buildingLinks[bi] ?? 0) * 2 - dist / reach;
        cands.push({ bi, x: p.x, y: p.y, score, dist });
      };
      if (opts.focus) for (const bi of opts.focus) consider(bi);
      else for (const bi of scene.nearBuildings()) consider(bi);
      cands.sort((a, b) => b.score - a.score);
      // Box size for overlap checks follows the label size.
      const CHAR_W = opts.labelSize * 0.58;
      const LABEL_H = Math.round(opts.labelSize * 1.5);
      // Greedy placement on a coarse grid of taken boxes.
      const taken: Box[] = [];
      const cell = 64;
      const grid = new Map<number, number[]>();
      const keyOf = (cx: number, cy: number) => cx * 4096 + cy;
      const cells = (box: Box, visit: (key: number) => boolean | void): boolean => {
        for (let gx = Math.floor(box[0] / cell); gx <= Math.floor(box[2] / cell); gx++)
          for (let gy = Math.floor(box[1] / cell); gy <= Math.floor(box[3] / cell); gy++) if (visit(keyOf(gx, gy))) return true;
        return false;
      };
      const clashes = (box: Box) =>
        cells(box, (key) =>
          (grid.get(key) ?? []).some((k) => {
            const o = taken[k];
            return box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1];
          })
        );
      const take = (box: Box) => {
        const k = taken.push(box) - 1;
        cells(box, (key) => {
          const list = grid.get(key);
          if (list) list.push(k);
          else grid.set(key, [k]);
        });
      };
      reserved.forEach(take);
      for (const c of cands) {
        if (used >= MAX_LABELS) break;
        const b = model.buildings[c.bi];
        const text = b.name.length > 32 ? `${b.name.slice(0, 31)}…` : b.name;
        const w = text.length * CHAR_W + 12;
        // Under the building's foot; if something is there, a line lower or a little to either side.
        const spot = ([[0, 0], [0, LABEL_H], [w * 0.45, 0], [-w * 0.45, 0]] as const)
          .map(([dx, dy]): Box => [c.x - w / 2 + dx, c.y + 3 + dy, c.x + w / 2 + dx, c.y + 3 + dy + LABEL_H])
          .find((box) => !clashes(box));
        if (!spot) continue;
        take(spot);
        const [x0, y0] = spot;
        const el = this.names[used++];
        if (el.textContent !== text) el.textContent = text;
        el.style.transform = `translate(${Math.round(x0)}px, ${Math.round(y0)}px)`;
        el.style.opacity = String(Math.max(0.35, 1 - (c.dist / reach) * 0.6));
        el.classList.toggle('focus', opts.focus?.has(c.bi) ?? false);
        el.classList.toggle('selected', c.bi === opts.selected);
        el.title = b.name;
        el.style.display = '';
      }
    }
    for (let i = used; i < this.names.length; i++) if (this.names[i].style.display !== 'none') this.names[i].style.display = 'none';
  }

  private updateEras(scene: StrataScene, model: StrataModel, eras: StrataEraPlane[]): Box[] {
    const boxes: Box[] = [];
    while (this.eraNodes.length < eras.length) {
      const el = document.createElement('span');
      el.className = 'strata-era-label';
      this.eraLayer.appendChild(el);
      this.eraNodes.push(el);
    }
    // The corner of the city that is furthest left on screen.
    const c = model.core;
    const pad = 24;
    const corners: Array<[number, number]> = [
      [c.minX - pad, c.minZ - pad],
      [c.maxX + pad, c.minZ - pad],
      [c.minX - pad, c.maxZ + pad],
      [c.maxX + pad, c.maxZ + pad],
    ];
    const midY = model.height / 2;
    let best = corners[0];
    let bestX = Infinity;
    for (const k of corners) {
      const p = scene.project(k[0], midY, k[1]);
      if (p.visible && p.x < bestX) {
        bestX = p.x;
        best = k;
      }
    }
    eras.forEach((e, i) => {
      const el = this.eraNodes[i];
      const text = `${e.name}  ${e.startYear}–${e.endYear}`;
      if (el.textContent !== text) el.textContent = text;
      const p = scene.project(best[0], (e.y0 + e.y1) / 2, best[1]);
      const floorPx = Math.abs(scene.project(best[0], e.y0, best[1]).y - scene.project(best[0], e.y1, best[1]).y);
      const show = p.visible && floorPx > 9;
      el.style.display = show ? '' : 'none';
      if (show) {
        // Left of the city's edge, but never off the canvas.
        const w = el.offsetWidth || text.length * 7;
        const left = Math.max(4, p.x - w - 6);
        el.style.transform = `translate(${Math.round(left)}px, ${Math.round(p.y)}px) translateY(-50%)`;
        const half = (el.offsetHeight || 20) / 2 + 2;
        boxes.push([left - 4, p.y - half, left + w + 4, p.y + half]);
      }
    });
    for (let i = eras.length; i < this.eraNodes.length; i++) this.eraNodes[i].style.display = 'none';
    return boxes;
  }

  dispose(): void {
    this.nameLayer.remove();
    this.eraLayer.remove();
  }
}
