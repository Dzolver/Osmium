import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { SlidePicture } from '../tour/SlidePicture';
import { releasesToShow } from './releases';

const pictures = import.meta.glob<string>('./shots/*.webp', { eager: true, query: '?url', import: 'default' });
const tour = import.meta.glob<string>('../tour/shots/*.webp', { eager: true, query: '?url', import: 'default' });
/** A picture of its own, or one of the tour's. */
const urlOf = (name: string): string | undefined => pictures[`./shots/${name}.webp`] ?? tour[`../tour/shots/${name}.webp`];

/** What is new after an update (0.34): a slide with a picture for each point. */
export const WhatsNew: React.FC<{ current: string; seen: string | undefined; onClose: () => void }> = ({ current, seen, onClose }) => {
  const slides = useMemo(
    () => releasesToShow(current, seen).flatMap((r) => r.highlights.map((h) => ({ ...h, version: r.version, title: r.title, urls: (h.shots ?? []).map(urlOf).filter((u): u is string => Boolean(u)) }))),
    [current, seen]
  );
  const [i, setI] = useState(0);
  const slide = slides[i];
  const last = i === slides.length - 1;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setI((v) => Math.min(slides.length - 1, v + 1));
      else if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, slides.length]);
  useEffect(() => {
    for (const u of slides[i + 1]?.urls ?? []) new Image().src = u;
  }, [i, slides]);

  return (
    <div className="modal-backdrop tour-backdrop">
      <div className={`tour whatsnew${slide.urls.length ? '' : ' plain'}`} role="dialog" aria-label={`What’s new in Nebulore ${slide.version}`} aria-describedby="whatsnew-text">
        <button className="icon-btn tour-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
          <X size={16} />
        </button>
        {slide.urls.length > 0 && <SlidePicture id={`${slide.version}:${slide.category}`} at={i} shots={slide.urls} alt={`Picture: ${slide.category}`} />}
        <div className="tour-text" key={i} aria-live="polite">
          <div className="tour-step-count">New in {slide.version}</div>
          <h2>{slide.category}</h2>
          <div id="whatsnew-text">
            <p>{slide.description}</p>
          </div>
        </div>
        <div className="tour-nav">
          <div className="tour-dots" role="group" aria-label="Changes">
            {slides.map((s, k) => (
              <button key={k} aria-current={k === i} aria-label={`${k + 1}: ${s.category}`} title={s.category} className={`tour-dot${k === i ? ' active' : ''}`} onClick={() => setI(k)} />
            ))}
          </div>
          <span className="tour-count">{i + 1} of {slides.length}</span>
          {!last && <button className="low-btn tour-skip" onClick={onClose}>Close</button>}
          <button className="low-btn" disabled={i === 0} onClick={() => setI(i - 1)}><ArrowLeft size={14} /> Back</button>
          <button className="low-btn primary" autoFocus onClick={() => (last ? onClose() : setI(i + 1))}>{last ? 'Done' : 'Next'} {!last && <ArrowRight size={14} />}</button>
        </div>
      </div>
    </div>
  );
};
