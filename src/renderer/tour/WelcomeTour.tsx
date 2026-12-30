import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { SlidePicture } from './SlidePicture';
import { TOUR_PARTS, TOUR_STEPS, WORLD_PARTS, WORLD_STEPS, type TourAction } from './tourSteps';

interface Props {
  /** The one about Nebulore, or the one for a new world (0.34). */
  tour: 'osmium' | 'world';
  onClose: () => void;
  /** A step's button (opens the feature; the tour closes). */
  onAction: (action: TourAction) => void;
}

/** Text with `code` spans. */
const Rich: React.FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(/(`[^`]+`)/g).map((part, i) =>
      part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : <React.Fragment key={i}>{part}</React.Fragment>
    )}
  </>
);

/** The welcome tour: a screenshot and a few lines per step. Arrow keys move, Esc closes. */
export const WelcomeTour: React.FC<Props> = ({ tour, onClose, onAction }) => {
  const steps = tour === 'world' ? WORLD_STEPS : TOUR_STEPS;
  const parts = tour === 'world' ? WORLD_PARTS : TOUR_PARTS;
  const [i, setI] = useState(0);
  const step = steps[i];
  const last = i === steps.length - 1;
  const inPart = steps.map((s, k) => ({ s, k })).filter((v) => v.s.part === step.part);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setI((v) => Math.min(steps.length - 1, v + 1));
      else if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, steps.length]);

  // Load the next screenshot early so moving on is instant.
  useEffect(() => {
    const next = steps[i + 1];
    if (next) new Image().src = next.shot;
  }, [i, steps]);

  return (
    <div className="modal-backdrop tour-backdrop">
      <div className="tour" role="dialog" aria-label={tour === 'world' ? 'World-building tour' : 'Welcome tour'} aria-describedby="tour-body">
        <button className="icon-btn tour-close" aria-label="Close the tour" title="Close (Esc)" onClick={onClose}>
          <X size={16} />
        </button>
        <SlidePicture id={step.id} at={i} shots={[step.shot, ...(step.more ?? [])]} alt={`Screenshot: ${step.title}`} />
        <div className="tour-text" key={step.id}>
          <div className="tour-step-count">
            {i + 1} of {steps.length}
          </div>
          <h2>{step.title}</h2>
          <div id="tour-body">
            {step.body.map((b, k) => (
              <p key={k}>
                <Rich text={b} />
              </p>
            ))}
          </div>
          {step.action && (
            <button
              className="low-btn tour-action"
              onClick={() => {
                onClose();
                onAction(step.action!.run);
              }}
            >
              {step.action.label}
            </button>
          )}
        </div>
        <div className="tour-nav">
          <div className="tour-parts" role="group" aria-label="Parts of the tour">
            {parts.map((part) => (
              <button key={part} aria-pressed={part === step.part} onClick={() => setI(steps.findIndex((s) => s.part === part))}>
                {part}
              </button>
            ))}
          </div>
          <div className="tour-dots" role="tablist" aria-label="Steps of this part">
            {inPart.map(({ s, k }) => (
              <button
                key={s.id}
                role="tab"
                aria-selected={k === i}
                aria-label={`Step ${k + 1}: ${s.title}`}
                className={`tour-dot${k === i ? ' active' : ''}`}
                onClick={() => setI(k)}
              />
            ))}
          </div>
          {!last && (
            <button className="low-btn tour-skip" onClick={onClose}>
              Skip the tour
            </button>
          )}
          <button className="low-btn" disabled={i === 0} onClick={() => setI(i - 1)}>
            <ArrowLeft size={14} /> Back
          </button>
          <button className="low-btn primary" onClick={() => (last ? onClose() : setI(i + 1))}>
            {last ? (tour === 'world' ? 'Start your world' : 'Start writing') : 'Next'} {!last && <ArrowRight size={14} />}
          </button>
        </div>
      </div>
    </div>
  );
};
