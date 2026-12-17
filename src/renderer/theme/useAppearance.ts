import { useEffect, useState } from 'react';
import type { AppearanceStyle } from '../../shared/types';

const read = (): AppearanceStyle => {
  const v = document.documentElement.dataset.appearance;
  return v === 'glass' || v === 'eink' ? v : 'flat';
};

/** The current appearance (flat / glass / eink), updated live when the user switches it. */
export function useAppearance(): AppearanceStyle {
  const [style, setStyle] = useState<AppearanceStyle>(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setStyle(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-appearance'] });
    return () => obs.disconnect();
  }, []);
  return style;
}
