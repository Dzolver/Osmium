import React, { useEffect, useRef, useState } from 'react';

type Props = React.HTMLAttributes<HTMLDivElement> & { activeId: string | null };

/** A row of tabs without a scrollbar: the wheel scrolls it, and its edges fade when there is more. */
export const TabBar: React.FC<Props> = ({ activeId, children, ...rest }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState('');

  useEffect(() => {
    const el = ref.current!;
    const measure = () =>
      setEdge(`${el.scrollLeft > 4 ? ' scrolled' : ''}${el.scrollLeft + el.clientWidth < el.scrollWidth - 26 ? ' more' : ''}`);
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || !e.deltaY || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    measure();
    el.addEventListener('scroll', measure);
    el.addEventListener('wheel', wheel, { passive: false });
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    size?.observe(el);
    const tabs = new MutationObserver(measure);
    tabs.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      el.removeEventListener('scroll', measure);
      el.removeEventListener('wheel', wheel);
      size?.disconnect();
      tabs.disconnect();
    };
  }, []);

  useEffect(() => {
    ref.current?.querySelector('.tab-item.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  return (
    <div {...rest} ref={ref} className={`tab-bar${edge}`}>
      {children}
    </div>
  );
};
