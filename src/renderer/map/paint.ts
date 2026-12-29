/**
 * Paper, watercolor, coast and waves of a map (0.30). One shader works them out for exactly the
 * pixels on screen, so an 8K map costs no more than a small one.
 */
import type { World } from '../../shared/map/world';
import { paperOf } from './papers';

export interface MapView2D {
  /** Left and top in map pixels, and CSS pixels per map pixel. */
  x: number;
  y: number;
  z: number;
}

const VERT = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

const FRAG = `#version 300 es
precision highp float;
uniform vec3 uView;   // left, top (map px) and scale (device px per map px)
uniform vec2 uRes,uMap;
uniform float uLod,uDpr,uGlow,uEdge,uAge,uCoast;
uniform vec3 uPaper;uniform int uSurface;
uniform sampler2D tLand,tCoast,tA,tB,tNoise,tC,tD,tHigh;
out vec4 o;
vec4 N(vec2 p,float period){return texture(tNoise,p/period);}
vec4 soft(sampler2D t,vec2 uv){           // smooth (bicubic) lookup
  vec2 s=vec2(textureSize(t,0)),x=uv*s-.5,f=fract(x);x-=f;
  vec2 f2=f*f,f3=f2*f,w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f2+3.*f3)/6.,w3=f3/6.,w2=1.-w0-w1-w3;
  vec2 g0=w0+w1,g1=w2+w3,h0=(x-.5+w1/g0)/s,h1=(x+1.5+w3/g1)/s;
  return (texture(t,vec2(h0.x,h0.y))*g0.x+texture(t,vec2(h1.x,h0.y))*g1.x)*g0.y+(texture(t,vec2(h0.x,h1.y))*g0.x+texture(t,vec2(h1.x,h1.y))*g1.x)*g1.y;}
vec3 ink=vec3(.19,.125,.086);
float pig,gran;
vec3 wash(vec3 c,float v,vec3 col,float a,float n){   // uneven body, dark drying edge, grain
  v+=(n-.5)*.22;
  float body=smoothstep(.45,.53,v),rim=smoothstep(.45,.5,v)*(1.-smoothstep(.5,.64,v));
  float d=clamp((body*pig*gran+rim*.42)*a,0.,.95);
  return c*(1.-d*(1.-col));}
// what the sheet is made of: threads, lines, fibers or squares
float surface(vec2 q){
  if(uSurface==1){float n=N(q,512.).g-.5;return .11*(sin(q.x*1.15+n*3.)*.5+sin(q.y*1.15+n*3.)*.5)+.10*(N(q*vec2(.12,1.),256.).g-.5)+.10*(N(q*vec2(1.,.12)+77.,256.).g-.5);}
  if(uSurface==2)return .028*sin(q.y*1.3)-.07*smoothstep(.93,1.,sin(q.x*.052));
  if(uSurface==3)return .26*(N(q*vec2(.16,1.6),512.).g-.5)+.20*(N(q*vec2(1.4,.2)+33.,512.).a-.5);
  return 0.;}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y),p=uView.xy+px/uView.z,uv=p/uMap;
  vec2 e2=min(p,uMap-p);float rag=(N(p,900.*uLod).r-.5)*16.*uLod;float inside=min(e2.x,e2.y)+rag-3.*uLod;
  if(uEdge>.5&&inside*uView.z<-1.){o=vec4(0.);return;}
  float L=log2(uView.z/uDpr),k=floor(L),t=smoothstep(0.,1.,L-k);vec2 g=p*exp2(k);
  vec4 fine=mix(N(g,512.),N(g*2.,512.),t);
  float grain=fine.g,cold=fine.a;
  float b1=N(p,uMap.x*.62).r,b2=N(p+900.,uMap.x*.24).b,b3=N(p,1500.*uLod).b;
  // old paper
  float light=1.+(.15*(b1-.5)+.07*(b2-.5))*uAge+.10*(grain-.5);
  float wear=exp(-max(0.,min(e2.x,e2.y)/uMap.x*28.+3.*(b2-.5)));
  light-=.20*wear*uAge;
  if(uSurface>0&&uSurface<4)light+=mix(surface(g),surface(g*2.),t);
  vec3 c=uPaper*light;c*=1.-vec3(0.,.035,.12)*(clamp(-(b1-.5)*2.4,0.,1.)+.9*wear)*uAge;
  float sp=N(p+300.,uMap.x*.9).a;c*=1.-vec3(.03,.06,.10)*smoothstep(.84,.92,sp)*min(uAge,1.4);
  if(uSurface==4){vec2 s1=uMap.xx/160.,s5=uMap.xx/32.;vec2 a=abs(fract(p/s1-.5)-.5)*s1*uView.z/uDpr,b=abs(fract(p/s5-.5)-.5)*s5*uView.z/uDpr;
    float fineLines=(1.-smoothstep(.3,1.,min(a.x,a.y)))*smoothstep(5.,14.,s1.x*uView.z/uDpr),bold=1.-smoothstep(.5,1.3,min(b.x,b.y));
    c*=1.-(max(fineLines*.42,bold*.5))*(.75+.5*grain)*(1.-vec3(.55,.72,.80));}
  // land or sea
  float hf=(N(p,620.).b-.5)*.075+(N(p,230.).r-.5)*.04;
  float f=soft(tLand,uv).r;f+=hf*smoothstep(.45,.0,abs(f));
  float fw=max(length(vec2(dFdx(f),dFdy(f))),1e-6),fs=f/fw,land=smoothstep(-.7,.7,fs);
  float dist=soft(tCoast,uv).r,ds=max(0.,-dist);
  pig=.62+.62*smoothstep(.25,.75,b3);gran=.84+.62*(cold-.5)+.45*(grain-.5);
  vec3 s=c;
  float shore=exp(-ds/(95.*uLod));
  s*=1.-(shore*.50*gran+.18*smoothstep(.46,.6,b2)*pig)*(1.-vec3(.478,.612,.635));
  // deeper water and a cast shadow along the coast, as strong as someone set it
  if(uCoast>0.){float under=smoothstep(-6.,10.,soft(tCoast,(p-vec2(11.,15.)*uLod)/uMap).r/uLod);
    s*=1.-uCoast*clamp(.62*exp(-ds/(70.*uLod))*(.8+.4*gran*.5)+.42*exp(-ds/(16.*uLod))+.45*under,0.,.93)*(1.-vec3(.23,.31,.36));}
  float w=(N(p,420.*uLod).r-.5)*9.*uLod,line=0.;
  for(int i=0;i<4;i++){float n=float(i),D=(11.+13.*n+2.2*n*n)*uLod;
    float r=abs(ds-D-w*(1.+.3*n))*uView.z/uDpr;
    float dash=smoothstep(.0,.06,N(p+n*170.,330.*uLod).b-.36-.055*n);
    line=max(line,(1.-smoothstep(.2,.95,r))*dash*(.8-.13*n));}
  s=mix(s,ink,line*step(dist,0.)*(.45+.55*cold));
  // the land, coat by coat
  vec2 q=uv+(vec2(N(p,800.*uLod).r,N(p+99.,800.*uLod).b)-.5)*70.*uLod/uMap;
  vec4 A=soft(tA,q),B=soft(tB,q),C=soft(tC,q),D=soft(tD,q);
  float n1=N(p,260.*uLod).r,n2=N(p+400.,260.*uLod).b;
  vec3 l=c*(1.-.22*pig*gran*(1.-vec3(.84,.776,.573)));
  l=wash(l,A.b,vec3(.87,.60,.38),.40*uGlow,n1);
  l=wash(l,A.r,vec3(.643,.675,.455),.31*uGlow,n2);
  l=wash(l,A.g,vec3(.557,.612,.424),.32*uGlow,n1);
  l=wash(l,B.r,vec3(.47,.56,.47),.40*uGlow,n2);
  l=wash(l,B.b,vec3(.70,.55,.385),.38*uGlow,n1);
  l=wash(l,C.a,vec3(.80,.735,.44),.34*uGlow,n2);
  l=wash(l,C.b,vec3(.85,.70,.36),.36*uGlow,n1);
  l=wash(l,C.g,vec3(.34,.48,.29),.44*uGlow,n2);
  l=wash(l,D.g,vec3(.60,.46,.50),.36*uGlow,n1);
  l=wash(l,D.b,vec3(.66,.70,.62),.36*uGlow,n2);
  l=wash(l,D.r,vec3(.36,.335,.325),.52*uGlow,n1);
  l=wash(l,C.r,vec3(.72,.62,.43),.24*uGlow,n2);
  l=wash(l,A.a,vec3(.70,.627,.541),.30*uGlow,n2);
  // dark pools stand between the grass of a swamp
  float sw=smoothstep(.44,.56,B.a+(n1-.5)*.2);l=wash(l,B.a,vec3(.37,.45,.33),.46*uGlow,n1);
  l=mix(l,vec3(.40,.48,.46)*(.9+.2*grain),sw*smoothstep(.56,.62,N(p,150.*uLod).r)*.62*uGlow);
  // height: thin layers of wash one above the other, and shade on the side away from the light
  vec3 up=soft(tHigh,uv).rgb;float hi=up.r+(n1-.5)*.05;
  for(int i=0;i<4;i++){float v=(hi-(.34+.25*float(i)))*7.+.5;float d=clamp((smoothstep(.4,.6,v)*.30*gran+smoothstep(.35,.5,v)*(1.-smoothstep(.5,.75,v))*.34)*.30,0.,.5)*uGlow;l*=1.-d*(1.-vec3(.70,.575,.43));}
  float lit=dot(up.gb,vec2(.66,.75))*.52;lit*=step(.0,dist)*uGlow;
  l*=1.-clamp(-lit,0.,.85)*(.55+.35*cold)*(1.-vec3(.60,.52,.50));l+=(vec3(1.,.97,.88)-l)*clamp(lit,0.,1.)*.30;
  float sn=smoothstep(.44,.56,B.g+(n2-.5)*.2)*uGlow;l=mix(l,vec3(.945,.92,.865)*(.93+.12*grain),sn*.55);
  l=mix(l,l*vec3(.86,.84,.80),exp(-max(dist,0.)/(16.*uLod))*.45*gran);
  if(uCoast>0.)l*=1.-uCoast*.5*exp(-max(dist,0.)/(13.*uLod))*(.7+.5*cold)*(1.-vec3(.52,.42,.34));
  c=mix(s,l,land);
  // the coast, drawn with a drying pen
  float hw=clamp(3.2*uView.z/uDpr*pow(uLod,.7),1.15,5.)*.5*uDpr;
  hw*=.72+.6*N(p,500.*uLod).b;
  hw*=1.+.55*uCoast;
  float pen=1.-smoothstep(hw-.6,hw+.7,abs(fs));
  pen*=smoothstep(.26,.40,fine.a*.55+fine.g*.45+.06+.10*uCoast);
  c=mix(c,ink,pen*.9);
  float al=uEdge>.5?smoothstep(-1.,1.,inside*uView.z):1.;
  o=vec4(clamp(c,0.,1.)*al,al);}`;

/** Seamless noise in four sizes, drawn once. */
let made: Uint8Array | null = null;
function noisePixels(n = 512): Uint8Array {
  if (made) return made;
  const out = new Uint8Array(n * n * 4);
  let s = 12345;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296;
  [[64, 4], [3, 2], [48, 4], [12, 3]].forEach(([cell, oct], ch) => {
    const a = new Float32Array(n * n);
    let amp = 1;
    for (let o = 0; o < oct; o++) {
      const m = Math.max(2, Math.round(n / Math.max(1, cell / 2 ** o)));
      const lat = Float32Array.from({ length: m * m }, rnd);
      for (let y = 0; y < n; y++) {
        const v = (y / n) * m;
        const yi = Math.floor(v);
        const fy = v - yi;
        const ty = fy * fy * (3 - 2 * fy);
        const r0 = (yi % m) * m;
        const r1 = ((yi + 1) % m) * m;
        for (let x = 0; x < n; x++) {
          const u = (x / n) * m;
          const xi = Math.floor(u);
          const fx = u - xi;
          const tx = fx * fx * (3 - 2 * fx);
          const x1 = (xi + 1) % m;
          a[y * n + x] += amp * ((lat[r0 + xi] * (1 - tx) + lat[r0 + x1] * tx) * (1 - ty) + (lat[r1 + xi] * (1 - tx) + lat[r1 + x1] * tx) * ty);
        }
      }
      amp *= 0.5;
    }
    let lo = 1e9;
    let hi = -1e9;
    for (const v of a) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    for (let i = 0; i < a.length; i++) out[i * 4 + ch] = ((a[i] - lo) / (hi - lo)) * 255;
  });
  return (made = out);
}

const UNIFORMS = ['uView', 'uRes', 'uMap', 'uLod', 'uDpr', 'uGlow', 'uEdge', 'uAge', 'uCoast', 'uPaper', 'uSurface'] as const;

export class Paint {
  private readonly gl: WebGL2RenderingContext;
  private u!: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  private a = new Uint8Array(0);
  private b = new Uint8Array(0);
  private c = new Uint8Array(0);
  private d = new Uint8Array(0);
  private up = new Float32Array(0);
  /** 0 to 1: how much of the color is there (new land fades in). */
  glow = 1;

  /** Throws when this computer can't draw maps. */
  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    this.start();
  }

  /** Also after the graphics card was reset. */
  start(): void {
    const gl = this.gl;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'Shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'Program');
    gl.useProgram(p);
    gl.bindVertexArray(gl.createVertexArray());
    this.u = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(p, n)])) as typeof this.u;
    ['tLand', 'tCoast', 'tA', 'tB', 'tNoise', 'tC', 'tD', 'tHigh'].forEach((n, i) => {
      gl.uniform1i(gl.getUniformLocation(p, n), i);
      const noise = n === 'tNoise';
      const wrap = noise ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, noise ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    });
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.activeTexture(gl.TEXTURE4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 512, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, noisePixels());
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  land(m: World): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, m.gw, m.gh, 0, gl.RED, gl.FLOAT, m.f);
  }
  coast(m: World): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, m.half.w, m.half.h, 0, gl.RED, gl.FLOAT, m.half.d);
  }
  colours(m: World): void {
    const gl = this.gl;
    const n = m.gw * m.gh;
    if (this.a.length !== n * 4) {
      this.a = new Uint8Array(n * 4);
      this.b = new Uint8Array(n * 4);
      this.c = new Uint8Array(n * 4);
      this.d = new Uint8Array(n * 4);
    }
    const { a, b, c, d } = this;
    const p = m.paint;
    for (let i = 0, o = 0, q = 0; i < n; i++, o += 16, q += 4) {
      a[q] = p[o];
      a[q + 1] = p[o + 1];
      a[q + 2] = p[o + 2];
      a[q + 3] = p[o + 3];
      b[q] = p[o + 4];
      b[q + 1] = p[o + 5];
      b[q + 2] = p[o + 6];
      b[q + 3] = p[o + 9];
      c[q] = p[o + 8];
      c[q + 1] = p[o + 10];
      c[q + 2] = p[o + 11];
      c[q + 3] = p[o + 12];
      d[q] = p[o + 13];
      d[q + 1] = p[o + 14];
      d[q + 2] = p[o + 15];
    }
    for (const [unit, data] of [[gl.TEXTURE2, a], [gl.TEXTURE3, b], [gl.TEXTURE5, c], [gl.TEXTURE6, d]] as const) {
      gl.activeTexture(unit);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, m.gw, m.gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
  }
  height(m: World): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE7);
    // Height, and how it falls to the right and downwards (in hundredths per map pixel).
    const { gw, gh, elev } = m;
    const n = gw * gh;
    if (this.up.length !== n * 4) this.up = new Float32Array(n * 4);
    const out = this.up;
    const k = 100 / (4 * m.cell);
    for (let y = 0, i = 0; y < gh; y++) {
      const a = y > 1 ? 2 * gw : 0;
      const b = y < gh - 2 ? 2 * gw : 0;
      for (let x = 0; x < gw; x++, i++) {
        out[i * 4] = elev[i];
        out[i * 4 + 1] = (elev[x < gw - 2 ? i + 2 : i] - elev[x > 1 ? i - 2 : i]) * k;
        out[i * 4 + 2] = (elev[i + b] - elev[i - a]) * k;
      }
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, gw, gh, 0, gl.RGBA, gl.FLOAT, out);
  }
  all(m: World): void {
    this.land(m);
    this.coast(m);
    this.colours(m);
    this.height(m);
  }

  draw(m: World, view: MapView2D, w: number, h: number, dpr: number, lod: number, edge = true): void {
    const { gl, u, canvas: c } = this;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform3f(u.uView, view.x, view.y, view.z * dpr);
    gl.uniform2f(u.uRes, w, h);
    gl.uniform2f(u.uMap, m.w, m.h);
    gl.uniform1f(u.uLod, lod);
    gl.uniform1f(u.uDpr, dpr);
    gl.uniform1f(u.uGlow, this.glow);
    gl.uniform1f(u.uEdge, edge ? 1 : 0);
    const paper = paperOf(m.settings.paper);
    gl.uniform3f(u.uPaper, ...paper.base);
    gl.uniform1f(u.uAge, paper.age);
    gl.uniform1i(u.uSurface, paper.surface);
    gl.uniform1f(u.uCoast, (m.settings.coast ?? 0) / 100);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  get lost(): boolean {
    return this.gl.isContextLost();
  }
  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** What the engine needs to paint with: its own graphics context, or the one all small views share. */
export type Painter = Pick<Paint, 'land' | 'coast' | 'colours' | 'height' | 'all' | 'draw' | 'dispose' | 'start' | 'glow'>;

let common: { paint: Paint; of: World | null } | null = null;
/**
 * Paints into an ordinary canvas (0.31), for maps in notes, the gallery and dialogs. They all use one graphics
 * context, because a window can only have a few.
 */
export class SharedPaint implements Painter {
  glow = 1;
  private stale = true;
  constructor(private readonly canvas: HTMLCanvasElement) {
    common ??= { paint: new Paint(document.createElement('canvas')), of: null };
  }
  start(): void {
    this.stale = true;
  }
  land(): void {
    this.stale = true;
  }
  coast(): void {
    this.stale = true;
  }
  colours(): void {
    this.stale = true;
  }
  height(): void {
    this.stale = true;
  }
  all(): void {
    this.stale = true;
  }
  draw(m: World, view: MapView2D, w: number, h: number, dpr: number, lod: number, edge = true): void {
    const c = common!;
    if (c.paint.lost) {
      c.paint = new Paint(document.createElement('canvas'));
      c.of = null;
    }
    if (this.stale || c.of !== m) c.paint.all(m);
    c.of = m;
    this.stale = false;
    c.paint.glow = this.glow;
    c.paint.draw(m, view, w, h, dpr, lod, edge);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const x = this.canvas.getContext('2d')!;
    x.clearRect(0, 0, w, h);
    x.drawImage(c.paint.canvas, 0, 0);
  }
  dispose(): void {
    if (common) common.of = null;
  }
}
