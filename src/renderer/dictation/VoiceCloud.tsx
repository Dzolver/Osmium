import React, { useEffect, useRef } from 'react';
import { motionAllowed } from '../theme/motion';

const POINTS = 420;

/** A small cloud of points that swells with the voice while dictating (0.16). */
export const VoiceCloud: React.FC<{ level: number }> = ({ level }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const target = useRef(level);
  target.current = level;

  useEffect(() => {
    const el = ref.current!;
    const c = el.getContext('2d');
    if (!c) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const w = el.clientWidth || 168;
    const h = el.clientHeight || 38;
    el.width = w * scale;
    el.height = h * scale;
    c.scale(scale, scale);
    c.fillStyle = getComputedStyle(el).color;
    let loud = 0;
    let frame = 0;
    const draw = (now: number) => {
      const t = now / 1000;
      loud += (Math.min(1, target.current) - loud) * 0.22;
      c.clearRect(0, 0, w, h);
      for (let i = 0; i < POINTS; i++) {
        const u = (i * 0.61803) % 1;
        const r = ((i * 0.7548) % 1) * 2 - 1;
        const edge = Math.sin(u * Math.PI);
        const wave = 0.35 + 0.65 * Math.abs(Math.sin(u * 9 + t * 3));
        c.globalAlpha = (0.2 + 0.8 * edge) * (1 - Math.abs(r) * 0.55);
        c.fillRect(u * w, h / 2 + r * edge * wave * (2.5 + (h / 2 - 3) * loud), 1.4, 1.4);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={ref} className="dictation-cloud" aria-hidden="true" />;
};

/** The cloud, or a plain level bar where motion is off. */
export const VoiceLevel: React.FC<{ level: number }> = ({ level }) =>
  motionAllowed() ? (
    <VoiceCloud level={level} />
  ) : (
    <span className="dictation-meter" aria-hidden="true">
      <span style={{ transform: `scaleX(${level})` }} />
    </span>
  );
