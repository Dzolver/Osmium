/**
 * Strata 3D scene (three.js). Built for very large cities:
 *
 * - Near the camera's focus, segments are real geometry: one instanced prism mesh per shape, an
 *   opaque pass for filled segments and a see-through pass for hollow ones (12 draw calls in all,
 *   whatever the vault size). The near set is whole spatial chunks, nearest first, up to an
 *   instance budget (the Detail setting).
 * - Everything else is a point cloud that fades out with distance. A small chunk mask texture
 *   hides the points of chunks drawn as geometry, so each segment shows exactly once.
 * - The near set is rebuilt only when the focus crosses about half a chunk or the zoom changes a
 *   lot, and frames are drawn on demand (nothing renders while the view is still).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  BUILDING_SIZE,
  SEG_FILLED,
  SEG_STRAGGLER,
  SEGMENT_STRIDE,
  SIZE_GAIN,
  STRATA_HEIGHT,
  STRATA_SHAPES,
  selectNearSegments,
  type StrataBuilding,
  type StrataModel,
  type StrataShape,
} from '../../../shared/strata/strataModel';

export type StrataAppearance = 'flat' | 'glass' | 'eink';

export interface StrataPalette {
  background: string;
  ink: string;
  grid: string;
  accent: string;
}

export interface StrataHit {
  building: StrataBuilding;
  buildingIndex: number;
  y: number;
}

export interface StrataStats {
  instances: number;
  points: number;
  drawCalls: number;
  lastFrameMs: number;
  frames: number;
  lodRebuilds: number;
  lastLodMs: number;
  nearRadius: number;
  /** Duration of the first few frames (shader compile and uploads land here). */
  firstFrames: number[];
}

export const DETAIL_BUDGET = { low: 25_000, medium: 70_000, high: 160_000 } as const;
/** Far points drawn per Detail level (an even sample of the cloud). */
export const DETAIL_POINTS = { low: 300_000, medium: 800_000, high: 1_500_000 } as const;
export type StrataDetail = keyof typeof DETAIL_BUDGET;

// -------------------------------------------------------------------------------------------------
// Geometry: a unit prism per shape (footprint about 1 across, height 0..1)
// -------------------------------------------------------------------------------------------------

function outline(shape: StrataShape): Array<[number, number]> {
  const ring = (n: number, r: number, rot = 0): Array<[number, number]> =>
    Array.from({ length: n }, (_, i) => {
      const a = rot + (i / n) * Math.PI * 2;
      return [Math.cos(a) * r, Math.sin(a) * r];
    });
  switch (shape) {
    case 'rectangle':
      return [
        [0.5, 0.3],
        [-0.5, 0.3],
        [-0.5, -0.3],
        [0.5, -0.3],
      ];
    case 'circle':
      return ring(20, 0.5);
    case 'rhombus':
      return [
        [0.5, 0],
        [0, 0.62],
        [-0.5, 0],
        [0, -0.62],
      ];
    case 'triangle':
      return ring(3, 0.6, Math.PI / 2);
    case 'hexagon':
      return ring(6, 0.55);
    case 'square':
    default:
      return [
        [0.5, 0.5],
        [-0.5, 0.5],
        [-0.5, -0.5],
        [0.5, -0.5],
      ];
  }
}

function prismGeometry(shape: StrataShape): THREE.InstancedBufferGeometry {
  const pts = outline(shape);
  const smooth = shape === 'circle';
  const pos: number[] = [];
  const nor: number[] = [];
  const edge: number[] = [];
  const cap: number[] = [];
  const idx: number[] = [];
  let v = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % n];
    const len = Math.hypot(bx - ax, bz - az);
    let nx = bz - az;
    let nz = -(bx - ax);
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    if (nx * (ax + bx) + nz * (az + bz) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    const unit = (x: number, z: number): [number, number] => {
      const l = Math.hypot(x, z) || 1;
      return [x / l, z / l];
    };
    const na: [number, number] = smooth ? unit(ax, az) : [nx, nz];
    const nb: [number, number] = smooth ? unit(bx, bz) : [nx, nz];
    const nm: [number, number] = smooth ? unit(mx, mz) : [nx, nz];
    // aEdge = distance to the nearest corner along the wall (0 at corners), so the shader can draw
    // vertical outline lines. Each wall is split at its middle for that; circles get no lines.
    const corner = smooth ? 1 : 0;
    const middle = smooth ? 1 : len / 2;
    const halves: Array<
      [[number, number], [number, number], number, number, [number, number], [number, number]]
    > = [
      [[ax, az], [mx, mz], corner, middle, na, nm],
      [[mx, mz], [bx, bz], middle, corner, nm, nb],
    ];
    for (const [[px, pz], [qx, qz], ep, eq, np, nq] of halves) {
      pos.push(px, 0, pz, qx, 0, qz, qx, 1, qz, px, 1, pz);
      nor.push(np[0], 0, np[1], nq[0], 0, nq[1], nq[0], 0, nq[1], np[0], 0, np[1]);
      edge.push(ep, eq, eq, ep);
      cap.push(0, 0, 0, 0);
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
      v += 4;
    }
  }
  // Caps (fans): top = 1, bottom = -1.
  for (const [y, c, ny] of [
    [1, 1, 1],
    [0, -1, -1],
  ] as const) {
    const centre = v;
    pos.push(0, y, 0);
    nor.push(0, ny, 0);
    edge.push(1);
    cap.push(c);
    v++;
    for (let i = 0; i < n; i++) {
      pos.push(pts[i][0], y, pts[i][1]);
      nor.push(0, ny, 0);
      edge.push(1);
      cap.push(c);
      v++;
    }
    for (let i = 0; i < n; i++) {
      const a = centre + 1 + i;
      const b = centre + 1 + ((i + 1) % n);
      if (ny > 0) idx.push(centre, b, a);
      else idx.push(centre, a, b);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  g.setAttribute('aCap', new THREE.Float32BufferAttribute(cap, 1));
  g.setIndex(idx);
  return g;
}

// -------------------------------------------------------------------------------------------------
// Shaders
// -------------------------------------------------------------------------------------------------

const BUILDING_VERT = /* glsl */ `
attribute float aEdge;
attribute float aCap;
attribute vec4 iPos;    // x, z, y0, height
attribute vec3 iColor;
attribute float iFlags;
attribute float iLinks;
attribute float iDim;
uniform float uSize;
uniform float uSizeK;
varying float vDim;
varying vec3 vColor;
varying vec3 vNormal;
varying float vEdge;
varying float vCap;
varying float vYLocal;
varying float vH;
varying float vFlags;
varying float vDist;
varying float vHot;
uniform vec2 uHover;
uniform vec2 uSelected;
void main() {
  float size = uSize * (1.0 + uSizeK * ${SIZE_GAIN.toFixed(3)} * iLinks);
  vec3 p = vec3(position.x * size + iPos.x, iPos.z + position.y * iPos.w, position.z * size + iPos.y);
  vDim = iDim;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vColor = iColor;
  vNormal = normal;
  vEdge = aEdge * size;
  vCap = aCap;
  vYLocal = position.y;
  vH = iPos.w;
  vFlags = iFlags;
  vDist = length(mv.xyz);
  float hover = step(length(iPos.xy - uHover), 0.01);
  float sel = step(length(iPos.xy - uSelected), 0.01);
  vHot = max(hover * 0.6, sel);
}
`;

const BUILDING_FRAG = /* glsl */ `
uniform vec3 uBg;
uniform vec3 uInk;
uniform vec3 uAccent;
uniform float uEink;
uniform float uGlass;
uniform float uHollowPass;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vColor;
varying vec3 vNormal;
varying float vEdge;
varying float vCap;
varying float vYLocal;
varying float vH;
varying float vFlags;
varying float vDist;
varying float vHot;
varying float vDim;
// Flags arrive as an interpolated float (52 can come out as 51.9999): round before reading bits.
float bit(float f, float b) { return mod(floor((floor(f + 0.5)) / b), 2.0); }
// Keep every group colour readable against the theme background (muted defaults vanish otherwise).
vec3 liftContrast(vec3 c, vec3 bg) {
  vec3 w = vec3(0.299, 0.587, 0.114);
  float lb = dot(bg, w);
  float lc = dot(c, w);
  float gap = abs(lc - lb);
  if (gap >= 0.38) return c;
  vec3 toward = lb < 0.5 ? vec3(1.0) : vec3(0.0);
  return mix(c, toward, (0.38 - gap) / 0.38 * 0.55);
}
void main() {
  float filled = bit(vFlags, 1.0);
  float openTop = bit(vFlags, 2.0);
  float straggler = bit(vFlags, 4.0);
  // Lids only where a filled run starts or stops (never between stacked floors: no z-fighting).
  if (vCap > 0.5 && bit(vFlags, 16.0) < 0.5) discard;
  if (vCap < -0.5 && bit(vFlags, 32.0) < 0.5) discard;

  // Outline: vertical corner edges and the rims of each segment.
  float yWorld = vYLocal * vH;
  float d = min(vEdge, min(yWorld, vH - yWorld));
  if (vCap != 0.0) d = 1e3;
  float aa = max(fwidth(d), 1e-3) * 1.2;
  float line = 1.0 - smoothstep(0.15, 0.15 + aa, d);
  if (openTop > 0.5 && vCap == 0.0) line *= 1.0 - step(vH - yWorld, 0.3); // no top rim on open tops

  vec3 n = normalize(vNormal);
  float light = 0.55 + 0.45 * max(dot(n, normalize(vec3(0.45, 0.8, 0.35))), 0.0);
  if (vCap > 0.5) light = 1.05;
  vec3 base = liftContrast(vColor, uBg);
  if (straggler > 0.5) base = mix(vColor, vec3(dot(vColor, vec3(0.33))), 0.6);
  vec3 col = base * light;
  if (uGlass > 0.5) col = mix(col, vec3(1.0), pow(1.0 - abs(n.y), 3.0) * 0.25);
  vec3 edgeCol = mix(base * 0.45, uInk, 0.35);
  float alpha = 1.0;

  if (uEink > 0.5) {
    col = mix(uBg, uInk, 0.08 + 0.12 * (1.0 - light));
    edgeCol = uInk;
  }
  if (uHollowPass > 0.5) {
    // Hollow: a faint shell with a clear outline (a gap to fill).
    col = base;
    alpha = mix(0.13, 0.95, line);
    col = mix(col, edgeCol * 1.4 + base * 0.4, line);
    if (uEink > 0.5) { col = uInk; alpha = mix(0.04, 0.9, line); }
  } else {
    col = mix(col, edgeCol, line * 0.85);
  }
  // Open tops fade out toward the top of the timeline.
  if (openTop > 0.5) {
    float f = smoothstep(0.55, 1.0, vYLocal);
    if (uHollowPass > 0.5) alpha *= 1.0 - f * 0.9;
    else col = mix(col, uBg, f * 0.8);
  }
  col = mix(col, uAccent, vHot * 0.45);
  // Focus: everything but the hovered or selected note and its links fades back, as in the graph.
  if (vDim > 0.5) {
    col = mix(col, uBg, 0.8);
    alpha *= uHollowPass > 0.5 ? 0.3 : 1.0;
  }
  float fog = smoothstep(uFogNear, uFogFar, vDist);
  col = mix(col, uBg, fog * 0.7);
  gl_FragColor = vec4(col, alpha);
}
`;

const POINT_VERT = /* glsl */ `
attribute vec3 color;
attribute float aFlags;
uniform sampler2D uMask;
uniform vec2 uMaskOrigin;
uniform vec2 uMaskSize;
uniform float uChunk;
uniform float uPointSize;
uniform float uFadeNear;
uniform float uFadeFar;
uniform float uPointDim;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 cell = floor(position.xz / uChunk) - uMaskOrigin;
  vec2 uv = (cell + 0.5) / uMaskSize;
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0 && texture2D(uMask, uv).r > 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // drawn as geometry: skip
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = length(mv.xyz);
  gl_PointSize = clamp(uPointSize * 420.0 / d, 1.2, 7.0);
  float filled = mod(floor(aFlags + 0.5), 2.0);
  vAlpha = (1.0 - smoothstep(uFadeNear, uFadeFar, d)) * mix(0.35, 0.95, filled) * uPointDim;
  vColor = color;
}
`;

const POINT_FRAG = /* glsl */ `
uniform vec3 uBg;
uniform vec3 uInk;
uniform float uEink;
varying vec3 vColor;
varying float vAlpha;
// Keep every group colour readable against the theme background (muted defaults vanish otherwise).
vec3 liftContrast(vec3 c, vec3 bg) {
  vec3 w = vec3(0.299, 0.587, 0.114);
  float lb = dot(bg, w);
  float lc = dot(c, w);
  float gap = abs(lc - lb);
  if (gap >= 0.38) return c;
  vec3 toward = lb < 0.5 ? vec3(1.0) : vec3(0.0);
  return mix(c, toward, (0.38 - gap) / 0.38 * 0.55);
}
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = dot(c, c);
  if (r > 0.25 || vAlpha < 0.01) discard;
  vec3 col = uEink > 0.5 ? uInk : liftContrast(vColor, uBg);
  gl_FragColor = vec4(col, vAlpha * (1.0 - smoothstep(0.12, 0.25, r)));
}
`;

// -------------------------------------------------------------------------------------------------
// Scene
// -------------------------------------------------------------------------------------------------

interface ShapeMeshes {
  solid: THREE.Mesh;
  hollow: THREE.Mesh;
}

interface InstanceBuffers {
  pos: Float32Array;
  color: Float32Array;
  flags: Float32Array;
  links: Float32Array;
  dim: Float32Array;
  /** Building index per instance (to update dimming without a rebuild). */
  building: Uint32Array;
  cap: number;
}

export class StrataScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private model: StrataModel | null = null;
  private meshes: ShapeMeshes[] = [];
  private buffers = new Map<THREE.Mesh, InstanceBuffers>();
  private points: THREE.Points | null = null;
  private pointMat: THREE.ShaderMaterial;
  private solidMat: THREE.ShaderMaterial;
  private hollowMat: THREE.ShaderMaterial;
  private mask: THREE.DataTexture;
  private maskOrigin = new THREE.Vector2();
  private maskSize = new THREE.Vector2(1, 1);
  private eraGroup = new THREE.Group();
  private bandMeshes: THREE.Mesh[] = [];
  private yearMesh: THREE.Group | null = null;
  private ground: THREE.Mesh;
  private gridLines: THREE.LineSegments | null = null;
  private nearIndices: Uint32Array = new Uint32Array(0);
  private nearCount = 0;
  private lastFocus = new THREE.Vector2(Infinity, Infinity);
  private lastRadius = 0;
  private needsRender = true;
  private needsLod = true;
  private disposed = false;
  private raf = 0;
  private resizeObs: ResizeObserver;
  private detail: StrataDetail = 'medium';
  private pointCount = 0;
  private lodTimer: number | null = null;
  readonly stats: StrataStats = {
    instances: 0,
    points: 0,
    drawCalls: 0,
    lastFrameMs: 0,
    frames: 0,
    lodRebuilds: 0,
    lastLodMs: 0,
    nearRadius: 0,
    firstFrames: [],
  };
  onAfterLod?: () => void;
  /** The graphics context was lost (driver reset, GPU process restart) or came back. */
  onContextChange?: (lost: boolean) => void;
  private contextLost = false;
  private readonly handleLost = (e: Event) => {
    // preventDefault lets the browser restore the context; three.js re-creates its GPU resources.
    e.preventDefault();
    this.contextLost = true;
    this.onContextChange?.(true);
  };
  private readonly handleRestored = () => {
    this.contextLost = false;
    this.lastRadius = 0;
    this.mask.needsUpdate = true;
    this.changed();
    this.onContextChange?.(false);
  };

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.domElement.className = 'strata-canvas';
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 100_000);
    this.camera.position.set(300, 380, 420);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.screenSpacePanning = false;
    this.controls.zoomToCursor = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 8;
    this.controls.target.set(0, STRATA_HEIGHT * 0.3, 0);
    this.controls.addEventListener('change', () => {
      this.needsRender = true;
      this.scheduleLod();
    });

    const common = {
      uSize: { value: BUILDING_SIZE },
      uSizeK: { value: 0.6 },
      uBg: { value: new THREE.Color('#111') },
      uInk: { value: new THREE.Color('#ddd') },
      uAccent: { value: new THREE.Color('#6fd') },
      uEink: { value: 0 },
      uGlass: { value: 0 },
      uFogNear: { value: 2000 },
      uFogFar: { value: 6000 },
      uHover: { value: new THREE.Vector2(1e9, 1e9) },
      uSelected: { value: new THREE.Vector2(1e9, 1e9) },
    };
    this.solidMat = new THREE.ShaderMaterial({
      vertexShader: BUILDING_VERT,
      fragmentShader: BUILDING_FRAG,
      uniforms: { ...common, uHollowPass: { value: 0 } },
    });
    this.hollowMat = new THREE.ShaderMaterial({
      vertexShader: BUILDING_VERT,
      fragmentShader: BUILDING_FRAG,
      uniforms: { ...common, uHollowPass: { value: 1 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mask = new THREE.DataTexture(
      new Uint8Array(4),
      1,
      1,
      THREE.RedFormat,
      THREE.UnsignedByteType
    );
    this.mask.magFilter = THREE.NearestFilter;
    this.mask.minFilter = THREE.NearestFilter;
    this.mask.needsUpdate = true;
    this.pointMat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      uniforms: {
        uMask: { value: this.mask },
        uMaskOrigin: { value: this.maskOrigin },
        uMaskSize: { value: this.maskSize },
        uChunk: { value: 120 },
        uPointSize: { value: 2.2 },
        uFadeNear: { value: 800 },
        uFadeFar: { value: 4000 },
        uPointDim: { value: 1 },
        uBg: common.uBg,
        uInk: common.uInk,
        uEink: common.uEink,
      },
      transparent: true,
      depthWrite: false,
    });

    STRATA_SHAPES.forEach((shape) => {
      const geo = prismGeometry(shape);
      const solidGeo = geo.clone() as THREE.InstancedBufferGeometry;
      const hollowGeo = geo.clone() as THREE.InstancedBufferGeometry;
      geo.dispose();
      const solid = new THREE.Mesh(solidGeo, this.solidMat);
      const hollow = new THREE.Mesh(hollowGeo, this.hollowMat);
      for (const m of [solid, hollow]) {
        m.frustumCulled = false;
        this.ensureCapacity(m, 256);
        (m.geometry as THREE.InstancedBufferGeometry).instanceCount = 0;
        this.scene.add(m);
      }
      hollow.renderOrder = 2;
      this.meshes.push({ solid, hollow });
    });

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.renderOrder = -1;
    this.scene.add(this.ground);
    this.scene.add(this.eraGroup);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleRestored);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();
    const loop = () => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      const moved = this.controls.update();
      if (moved) this.needsRender = true;
      if (this.needsLod) this.updateLod();
      if (this.needsRender) this.render();
    };
    this.raf = requestAnimationFrame(loop);
  }

  // ----- setup -----------------------------------------------------------------------------------

  setPalette(p: StrataPalette, appearance: StrataAppearance): void {
    const bg = new THREE.Color(p.background);
    this.scene.background = bg;
    this.solidMat.uniforms.uBg.value.set(p.background);
    this.solidMat.uniforms.uInk.value.set(p.ink);
    this.solidMat.uniforms.uAccent.value.set(p.accent);
    this.solidMat.uniforms.uEink.value = appearance === 'eink' ? 1 : 0;
    this.solidMat.uniforms.uGlass.value = appearance === 'glass' ? 1 : 0;
    const groundMat = this.ground.material as THREE.MeshBasicMaterial;
    groundMat.color.set(p.grid);
    groundMat.opacity = appearance === 'eink' ? 0.06 : 0.12;
    for (const l of this.eraGroup.children)
      ((l as THREE.LineSegments).material as THREE.LineBasicMaterial).color.set(p.grid);
    if (this.gridLines) (this.gridLines.material as THREE.LineBasicMaterial).color.set(p.grid);
    this.needsRender = true;
  }

  private applyPointRange(): void {
    const n = Math.min(this.pointCount, DETAIL_POINTS[this.detail]);
    this.points?.geometry.setDrawRange(0, n);
    this.stats.points = n;
    this.needsRender = true;
  }

  setDetail(detail: StrataDetail): void {
    this.detail = detail;
    this.applyPointRange();
    this.needsLod = true;
    this.lastRadius = 0;
  }

  /** Load a city. Keeps the camera unless `frame` is set. */
  setModel(
    model: StrataModel,
    points: { positions: Float32Array; colors: Float32Array; flags: Float32Array; count: number },
    frame = false
  ): void {
    this.model = model;
    if (this.points) {
      this.scene.remove(this.points);
      this.points.geometry.dispose();
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(points.positions, 3));
    pg.setAttribute('color', new THREE.BufferAttribute(points.colors, 3));
    pg.setAttribute('aFlags', new THREE.BufferAttribute(points.flags, 1));
    this.pointCount = points.count;
    this.points = new THREE.Points(pg, this.pointMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 1;
    this.scene.add(this.points);
    this.applyPointRange();
    this.pointMat.uniforms.uChunk.value = model.chunkSize;

    // Mask covering every chunk of the city.
    const b = model.bounds;
    const ox = Math.floor(b.minX / model.chunkSize) - 1;
    const oz = Math.floor(b.minZ / model.chunkSize) - 1;
    const w = Math.max(1, Math.floor(b.maxX / model.chunkSize) - ox + 2);
    const h = Math.max(1, Math.floor(b.maxZ / model.chunkSize) - oz + 2);
    this.mask.dispose();
    this.mask = new THREE.DataTexture(
      new Uint8Array(w * h),
      w,
      h,
      THREE.RedFormat,
      THREE.UnsignedByteType
    );
    this.mask.magFilter = THREE.NearestFilter;
    this.mask.minFilter = THREE.NearestFilter;
    this.mask.needsUpdate = true;
    this.pointMat.uniforms.uMask.value = this.mask;
    this.maskOrigin.set(ox, oz);
    this.maskSize.set(w, h);

    // Ground and era levels.
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 60;
    this.ground.position.set(cx, -0.05, cz);
    this.ground.scale.set(span, span, 1);
    this.buildEraLines(model, cx, cz, span);
    this.camera.far = Math.max(5000, span * 8);
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = Math.max(1500, span * 3);
    this.lastRadius = 0;
    this.needsLod = true;
    if (frame) this.frameAll();
    this.needsRender = true;
  }

  private buildEraLines(model: StrataModel, cx: number, cz: number, span: number): void {
    for (const c of this.eraGroup.children) {
      (c as THREE.LineSegments).geometry.dispose();
      ((c as THREE.LineSegments).material as THREE.Material).dispose();
    }
    this.eraGroup.clear();
    const half = span / 2;
    const verts: number[] = [];
    const ys = new Set<number>();
    for (const e of model.eraPlanes)
      if (e.depth === 0 || e.depth === this.eraLevel) {
        ys.add(+e.y0.toFixed(3));
        ys.add(+e.y1.toFixed(3));
      }
    for (const y of ys) {
      const c: Array<[number, number]> = [
        [cx - half, cz - half],
        [cx + half, cz - half],
        [cx + half, cz + half],
        [cx - half, cz + half],
      ];
      for (let i = 0; i < 4; i++)
        verts.push(c[i][0], y, c[i][1], c[(i + 1) % 4][0], y, c[(i + 1) % 4][1]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const lines = new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ color: 0x888888, transparent: true, opacity: 0.22 })
    );
    this.eraGroup.add(lines);
  }

  // ----- camera ----------------------------------------------------------------------------------

  frameAll(): void {
    if (!this.model) return;
    const b = this.model.core;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 120);
    const H = this.model.height;
    // A small city is taller than it is wide: then its middle goes to the middle, and all of its height fits.
    const tall = H > span;
    const y = H * (tall ? 0.48 : 0.35);
    this.controls.target.set(cx, y, cz);
    // Fit the city's diagonal (it's seen at an angle) to the field of view.
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const d = (tall ? Math.hypot(span, span, H) * 0.52 : Math.max(span * 1.3, H * 1.2) * 0.55) / half / Math.min(1, this.camera.aspect);
    this.camera.position.set(cx + d * 0.5, y + d * 0.55, cz + d * 0.7);
    this.controls.update();
    this.changed();
  }

  /** Straight down, like the graph. */
  topDown(): void {
    const t = this.controls.target;
    const d = this.camera.position.distanceTo(t);
    this.camera.position.set(t.x, t.y + d, t.z + 0.01);
    this.controls.update();
    this.changed();
  }

  /** Move the view to a building (at a height), or to a time band across the whole city. */
  focusOn(x: number, z: number, y: number, distance = 160): void {
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.set(x, y, z);
    this.camera.position.copy(this.controls.target).add(dir.multiplyScalar(distance));
    this.controls.update();
    this.changed();
  }

  setSelected(b: StrataBuilding | null): void {
    this.solidMat.uniforms.uSelected.value.set(b ? b.x : 1e9, b ? b.z : 1e9);
    this.needsRender = true;
  }

  setHover(b: StrataBuilding | null): void {
    this.solidMat.uniforms.uHover.value.set(b ? b.x : 1e9, b ? b.z : 1e9);
    this.needsRender = true;
  }

  /** Highlight a time band (an era or event) across the city; null clears it. */
  setBand(band: { y0: number; y1: number; color: string } | null): void {
    this.setBands(band ? [band] : []);
  }

  /** Highlight several time bands at once (e.g. the eras picked in the filter). */
  setBands(bands: Array<{ y0: number; y1: number; color: string }>): void {
    for (const mesh of this.bandMeshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.bandMeshes = [];
    if (this.model) {
      const b = this.model.bounds;
      const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 60;
      for (const band of bands) {
        const h = Math.max(band.y1 - band.y0, 0.6);
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(span, h, span),
          new THREE.MeshBasicMaterial({ color: band.color, transparent: true, opacity: 0.07, depthWrite: false })
        );
        mesh.position.set((b.minX + b.maxX) / 2, band.y0 + h / 2, (b.minZ + b.maxZ) / 2);
        mesh.renderOrder = 3;
        this.bandMeshes.push(mesh);
        this.scene.add(mesh);
      }
    }
    this.needsRender = true;
  }

  /** A sheet through the city at the year of the time scale (0.34); null takes it away. */
  setYear(y: number | null, color: string): void {
    if (y === null || !this.model) {
      if (this.yearMesh) {
        this.scene.remove(this.yearMesh);
        for (const m of this.yearMesh.children as THREE.Mesh[]) (m.geometry.dispose(), (m.material as THREE.Material).dispose());
        this.yearMesh = null;
        this.needsRender = true;
      }
      return;
    }
    const b = this.model.bounds;
    const w = b.maxX - b.minX + 40;
    const d = b.maxZ - b.minZ + 40;
    if (this.yearMesh && (this.yearMesh.userData.w !== w || this.yearMesh.userData.d !== d || this.yearMesh.userData.color !== color)) this.setYear(null, color);
    if (!this.yearMesh) {
      const group = new THREE.Group();
      Object.assign(group.userData, { w, d, color });
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
      sheet.rotation.x = -Math.PI / 2;
      const edge = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector3((x * w) / 2, 0, (z * d) / 2))),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 })
      );
      sheet.renderOrder = edge.renderOrder = 4;
      group.add(sheet, edge);
      group.position.set((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
      this.yearMesh = group;
      this.scene.add(group);
    }
    this.yearMesh.position.y = y;
    this.needsRender = true;
  }

  // ----- focus, size, bands --------------------------------------------------------------------

  private focusMask: Uint8Array | null = null;
  private nearBuildingList = new Uint32Array(0);
  private eraLevel = 0;

  /** Buildings near the view (drawn in full), best linked first, at most 4,000. */
  nearBuildings(): Uint32Array {
    return this.nearBuildingList;
  }

  /** Which nesting level of eras gets floor lines (top-level boundaries always do). */
  setEraLevel(depth: number): void {
    this.eraLevel = depth;
    if (this.model) {
      const b = this.model.bounds;
      const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 60;
      this.buildEraLines(this.model, (b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, span);
    }
    this.needsRender = true;
  }

  /**
   * Keep these buildings (by index) at full strength and fade the rest, as the graph does on
   * hover. null shows everything normally.
   */
  setFocus(buildings: Iterable<number> | null): void {
    const m = this.model;
    if (!m || !buildings) this.focusMask = null;
    else {
      const mask = new Uint8Array(m.buildings.length);
      for (const b of buildings) if (b < mask.length) mask[b] = 1;
      this.focusMask = mask;
    }
    // Faded buildings move to the see-through pass: rebuild the near set (a few ms).
    if (this.model) this.updateLod(true);
    this.pointMat.uniforms.uPointDim.value = this.focusMask ? 0.25 : 1;
    this.needsRender = true;
  }

  /** How much more links widen a building (0 = all the same, 1 = the most). */
  setSizeByLinks(k: number): void {
    this.solidMat.uniforms.uSizeK.value = Math.max(0, Math.min(1, k));
    this.needsRender = true;
  }

  /** Footprint radius of a building at the current size setting. */
  buildingRadius(buildingIndex: number): number {
    const links = this.model?.buildingLinks[buildingIndex] ?? 0;
    return (BUILDING_SIZE / 2) * (1 + this.solidMat.uniforms.uSizeK.value * SIZE_GAIN * links);
  }

  // ----- picking ---------------------------------------------------------------------------------

  private ndc(clientX: number, clientY: number): THREE.Vector2 {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1
    );
  }

  /** The nearest building segment under the pointer (near geometry only). */
  pick(clientX: number, clientY: number): StrataHit | null {
    if (!this.model) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.ndc(clientX, clientY), this.camera);
    const o = ray.ray.origin;
    const d = ray.ray.direction;
    const m = this.model;
    const a = d.x * d.x + d.z * d.z;
    let best = Infinity;
    let hit: StrataHit | null = null;
    for (let k = 0; k < this.nearCount; k++) {
      const i = this.nearIndices[k];
      const off = i * SEGMENT_STRIDE;
      const cx = m.segments[off];
      const cz = m.segments[off + 1];
      const y0 = m.segments[off + 2];
      const y1 = y0 + m.segments[off + 3];
      const R = this.buildingRadius(m.segmentBuilding[i]);
      const fx = o.x - cx;
      const fz = o.z - cz;
      let t = Infinity;
      if (a > 1e-9) {
        const bq = 2 * (fx * d.x + fz * d.z);
        const c = fx * fx + fz * fz - R * R;
        const disc = bq * bq - 4 * a * c;
        if (disc >= 0) {
          const t0 = (-bq - Math.sqrt(disc)) / (2 * a);
          const y = o.y + t0 * d.y;
          if (t0 > 0 && y >= y0 && y <= y1) t = t0;
        }
      }
      if (t === Infinity && Math.abs(d.y) > 1e-9) {
        for (const yy of [y1, y0]) {
          const tc = (yy - o.y) / d.y;
          if (tc <= 0) continue;
          const px = o.x + tc * d.x - cx;
          const pz = o.z + tc * d.z - cz;
          if (px * px + pz * pz <= R * R && tc < t) t = tc;
        }
      }
      if (t < best) {
        best = t;
        const bi = m.segmentBuilding[i];
        hit = { building: m.buildings[bi], buildingIndex: bi, y: o.y + t * d.y };
      }
    }
    return hit;
  }

  /** Where the pointer meets the ground (y = 0). */
  groundPoint(clientX: number, clientY: number): { x: number; z: number } | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.ndc(clientX, clientY), this.camera);
    const p = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)
      ? { x: p.x, z: p.z }
      : null;
  }

  /** Screen position of a world point (for labels). */
  project(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return {
      x: ((v.x + 1) / 2) * r.width,
      y: ((1 - v.y) / 2) * r.height,
      visible: v.z > -1 && v.z < 1,
    };
  }

  // ----- level of detail -------------------------------------------------------------------------

  private scheduleLod(): void {
    if (this.lodTimer !== null) return;
    this.lodTimer = window.setTimeout(() => {
      this.lodTimer = null;
      this.needsLod = true;
    }, 90);
  }

  private ensureCapacity(mesh: THREE.Mesh, n: number): InstanceBuffers {
    let buf = this.buffers.get(mesh);
    if (buf && buf.cap >= n) return buf;
    const cap = Math.max(256, Math.ceil(n * 1.4));
    buf = {
      pos: new Float32Array(cap * 4),
      color: new Float32Array(cap * 3),
      flags: new Float32Array(cap),
      links: new Float32Array(cap),
      dim: new Float32Array(cap),
      building: new Uint32Array(cap),
      cap,
    };
    const g = mesh.geometry as THREE.InstancedBufferGeometry;
    g.setAttribute(
      'iPos',
      new THREE.InstancedBufferAttribute(buf.pos, 4).setUsage(THREE.DynamicDrawUsage)
    );
    g.setAttribute(
      'iColor',
      new THREE.InstancedBufferAttribute(buf.color, 3).setUsage(THREE.DynamicDrawUsage)
    );
    g.setAttribute(
      'iFlags',
      new THREE.InstancedBufferAttribute(buf.flags, 1).setUsage(THREE.DynamicDrawUsage)
    );
    g.setAttribute('iLinks', new THREE.InstancedBufferAttribute(buf.links, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iDim', new THREE.InstancedBufferAttribute(buf.dim, 1).setUsage(THREE.DynamicDrawUsage));
    // three.js remembers the first buffers' size as the most instances it will ever draw; forget it
    // when the buffers grow, or only the first few hundred buildings would show.
    delete (g as THREE.InstancedBufferGeometry & { _maxInstanceCount?: number })._maxInstanceCount;
    this.buffers.set(mesh, buf);
    return buf;
  }

  /** Rebuild the near set if the focus or zoom moved enough. */
  updateLod(force = false): void {
    this.needsLod = false;
    if (this.contextLost) return;
    const m = this.model;
    if (!m) return;
    const t = this.controls.target;
    const camDist = this.camera.position.distanceTo(t);
    const radius = Math.min(6000, Math.max(220, camDist * 1.5));
    const focus = new THREE.Vector2(t.x, t.z);
    if (
      !force &&
      this.lastRadius > 0 &&
      focus.distanceTo(this.lastFocus) < m.chunkSize * 0.5 &&
      Math.abs(radius - this.lastRadius) / this.lastRadius < 0.25
    ) {
      this.updateFade(camDist);
      return;
    }
    const t0 = performance.now();
    this.lastFocus.copy(focus);
    this.lastRadius = radius;
    const sel = selectNearSegments(m, { x: t.x, z: t.z }, radius, DETAIL_BUDGET[this.detail]);
    this.nearIndices = sel.indices;
    this.nearCount = sel.count;
    this.stats.nearRadius = sel.radiusUsed;

    // Count per mesh, then fill.
    const counts = new Uint32Array(STRATA_SHAPES.length * 2);
    const slotOf = (i: number) => {
      const shape = m.buildingShape[m.segmentBuilding[i]] ?? 0;
      const flags = m.segments[i * SEGMENT_STRIDE + 7];
      // Faded (out of focus) buildings go see-through, so the focused ones show through them.
      const faded = this.focusMask !== null && !this.focusMask[m.segmentBuilding[i]];
      const solid = !faded && ((flags & SEG_FILLED) !== 0 || (flags & SEG_STRAGGLER) !== 0);
      return shape * 2 + (solid ? 0 : 1);
    };
    for (let k = 0; k < sel.count; k++) counts[slotOf(sel.indices[k])]++;
    const bufs: InstanceBuffers[] = [];
    const fill = new Uint32Array(counts.length);
    this.meshes.forEach((sm, s) => {
      bufs[s * 2] = this.ensureCapacity(sm.solid, counts[s * 2]);
      bufs[s * 2 + 1] = this.ensureCapacity(sm.hollow, counts[s * 2 + 1]);
    });
    for (let k = 0; k < sel.count; k++) {
      const i = sel.indices[k];
      const slot = slotOf(i);
      const b = bufs[slot];
      const j = fill[slot]++;
      const o = i * SEGMENT_STRIDE;
      b.pos[j * 4] = m.segments[o];
      b.pos[j * 4 + 1] = m.segments[o + 1];
      b.pos[j * 4 + 2] = m.segments[o + 2];
      b.pos[j * 4 + 3] = m.segments[o + 3];
      b.color[j * 3] = m.segments[o + 4];
      b.color[j * 3 + 1] = m.segments[o + 5];
      b.color[j * 3 + 2] = m.segments[o + 6];
      b.flags[j] = m.segments[o + 7];
      const bi = m.segmentBuilding[i];
      b.building[j] = bi;
      b.links[j] = m.buildingLinks[bi] ?? 0;
      b.dim[j] = this.focusMask && !this.focusMask[bi] ? 1 : 0;
    }
    this.meshes.forEach((sm, s) => {
      for (const [mesh, slot] of [
        [sm.solid, s * 2],
        [sm.hollow, s * 2 + 1],
      ] as const) {
        const g = mesh.geometry as THREE.InstancedBufferGeometry;
        g.instanceCount = counts[slot];
        for (const name of ['iPos', 'iColor', 'iFlags', 'iLinks', 'iDim']) {
          const attr = g.getAttribute(name) as THREE.InstancedBufferAttribute;
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, counts[slot] * attr.itemSize);
          attr.needsUpdate = true;
        }
      }
    });

    // Mask: chunks drawn as geometry hide their points.
    const data = this.mask.image.data as Uint8Array;
    data.fill(0);
    const w = this.maskSize.x;
    for (const key of sel.chunkKeys) {
      const [cx, cz] = key.split(',').map(Number);
      const mx = cx - this.maskOrigin.x;
      const mz = cz - this.maskOrigin.y;
      if (mx >= 0 && mz >= 0 && mx < w && mz < this.maskSize.y) data[mz * w + mx] = 255;
    }
    this.mask.needsUpdate = true;
    // Buildings drawn in full (label candidates), best linked first.
    const seenB = new Uint8Array(m.buildings.length);
    const near: number[] = [];
    for (let k = 0; k < sel.count; k++) {
      const bi = m.segmentBuilding[sel.indices[k]];
      if (!seenB[bi]) {
        seenB[bi] = 1;
        near.push(bi);
      }
    }
    near.sort((x, y) => (m.buildingLinks[y] ?? 0) - (m.buildingLinks[x] ?? 0));
    this.nearBuildingList = Uint32Array.from(near.slice(0, 4000));
    this.stats.instances = sel.count;
    this.stats.lodRebuilds++;
    this.stats.lastLodMs = performance.now() - t0;
    this.updateFade(camDist);
    this.needsRender = true;
    this.onAfterLod?.();
  }

  private updateFade(camDist: number): void {
    const b = this.model?.bounds;
    const span = b ? Math.max(b.maxX - b.minX, b.maxZ - b.minZ) : 1000;
    // Far points thin out and vanish; the further you zoom out, the further they reach.
    this.pointMat.uniforms.uFadeNear.value = camDist * 1.4;
    this.pointMat.uniforms.uFadeFar.value =
      camDist * 1.4 + Math.max(600, Math.min(span, camDist * 4));
    this.solidMat.uniforms.uFogNear.value = camDist * 1.2;
    this.solidMat.uniforms.uFogFar.value = camDist * 4 + 400;
    this.needsRender = true;
  }

  // ----- frame -----------------------------------------------------------------------------------

  changed(): void {
    this.needsRender = true;
    this.needsLod = true;
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  }

  render(): void {
    // Our flag can lag the browser by an event; three.js would fail compiling on a lost context.
    if (this.contextLost || this.renderer.getContext().isContextLost()) return;
    const t0 = performance.now();
    this.needsRender = false;
    this.renderer.render(this.scene, this.camera);
    this.stats.lastFrameMs = performance.now() - t0;
    if (this.stats.firstFrames.length < 4)
      this.stats.firstFrames.push(Math.round(this.stats.lastFrameMs));
    this.stats.frames++;
    this.stats.drawCalls = this.renderer.info.render.calls;
  }

  /** The camera, to carry the view over when the scene is rebuilt. */
  getView(): { position: [number, number, number]; target: [number, number, number] } {
    return { position: this.camera.position.toArray() as [number, number, number], target: this.controls.target.toArray() as [number, number, number] };
  }

  setView(v: { position: [number, number, number]; target: [number, number, number] }): void {
    this.camera.position.fromArray(v.position);
    this.controls.target.fromArray(v.target);
    this.controls.update();
    this.changed();
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleRestored);
    cancelAnimationFrame(this.raf);
    if (this.lodTimer !== null) clearTimeout(this.lodTimer);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    this.solidMat.dispose();
    this.hollowMat.dispose();
    this.pointMat.dispose();
    this.mask.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
