import React, { useEffect, useRef, useState } from 'react';
import { motionAllowed } from '../theme/motion';

const HOLD = 2600;
interface Layer {
  key: string;
  src: string;
  /** 1 and -1: slides in from the right or left. 0: fades in where it is. */
  from: number;
}
/**
 * The picture of a slide (0.34). The next one slides in the way you go; several pictures of one
 * slide fade into each other, over and over. Without motion they just change, and only the first
 * of several is shown.
 */
export const SlidePicture: React.FC<{ id: string; at: number; shots: readonly string[]; alt: string }> = ({ id, at, shots, alt }) => {
  const [layers, setLayers] = useState<Layer[]>([{ key: `${id}:0`, src: shots[0], from: 0 }]);
  const last = useRef({ id, at });
  useEffect(() => {
    let on = true;
    let timer = 0;
    const way = last.current.id === id ? 0 : Math.sign(at - last.current.at) || 1;
    const fresh = last.current.id !== id;
    last.current = { id, at };
    const show = async (n: number, from: number) => {
      const image = new Image();
      image.src = shots[n];
      // Drawn at once when it comes in, not halfway.
      await image.decode().catch(() => undefined);
      if (!on) return;
      setLayers((l) => [...l.slice(-1), { key: `${id}:${n}:${performance.now()}`, src: shots[n], from }]);
      if (shots.length > 1 && motionAllowed()) timer = window.setTimeout(() => void show((n + 1) % shots.length, 0), HOLD);
    };
    if (fresh) void show(0, way);
    else if (shots.length > 1 && motionAllowed()) timer = window.setTimeout(() => void show(1, 0), HOLD);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="tour-shot">
      {layers.map((l, i) => (
        <img key={l.key} src={l.src} alt={i === layers.length - 1 ? alt : ''} aria-hidden={i < layers.length - 1 || undefined} draggable={false} data-way={l.from} className={i < layers.length - 1 ? `left${layers[i + 1].from ? ' gone' : ''}` : 'here'} style={{ '--way': i < layers.length - 1 ? layers[i + 1].from : l.from } as React.CSSProperties} />
      ))}
    </div>
  );
};
