import '@fontsource/montserrat/latin-300.css';
import './brand.css';
import React, { useId } from 'react';

const OUTLINE = 'M39.2 31.8L138.4 15.7L179.4 143.4L160.8 168.2L61.6 184.3L20.6 56.6Z';
const STAR =
  'M93.2 37.3C105.47 61.17 123.37 73.67 146.9 74.8C126.37 83.07 117.83 99.83 121.3 125.1C109.1 101.23 95.39 90.38 71.79 89.31C92.39 81.04 96.73 62.63 93.2 37.3Z';
const SMALL_OUTLINE = 'M34.3 26.3L141.5 8.9L185.8 146.9L165.7 173.7L58.5 191.1L14.2 53.1Z';
const SMALL_STAR = 'M90.3 25.1Q115 66.2 157.2 71.7Q122.5 89.7 125.3 134.3Q100.7 93.2 58.5 87.7Q93.1 69.7 90.3 25.1Z';

/** The book and star. Below 40 pixels a simpler drawing with a bigger star is used; It is black and white unless Settings say otherwise. */
export const BrandMark: React.FC<{ size: number }> = ({ size }) => {
  const mask = useId();
  const small = size < 40;
  const facet = (d: string, fill: string, w = 1) => <path d={d} fill={fill} stroke={fill} strokeWidth={w} strokeLinejoin="round" />;
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg className="in-colour" viewBox="0 0 200 200">
        {small ? (
          <>
            {facet('M34.3 26.3L78.6 164.3L185.8 146.9L165.7 173.7L58.5 191.1L14.2 53.1Z', '#07143a', 3)}
            <path fill="#fff" d="M80.7 167.7L178.8 151.8L165.9 168.9L67.8 184.9Z" />
            {facet('M34.3 26.3L141.5 8.9L185.8 146.9L78.6 164.3Z', '#1b3f8a', 3)}
            {facet('M34.3 26.3L141.5 8.9L107.4 78.3Z', '#2856ae')}
            {facet('M141.5 8.9L185.8 146.9L107.4 78.3Z', '#3f74d1')}
            {facet('M185.8 146.9L78.6 164.3L107.4 78.3Z', '#122c66')}
            {facet('M34.3 26.3L78.6 164.3L58.5 191.1L14.2 53.1Z', '#0b1c47', 3)}
            <path fill="#fff" d={SMALL_STAR} />
          </>
        ) : (
          <>
            {facet('M39.2 31.8L80.2 159.5L179.4 143.4L160.8 168.2L61.6 184.3L20.6 56.6Z', '#07143a', 1.5)}
            <path fill="#fff" d="M82.1 162.7L172.9 147.9L161 163.8L70.2 178.6Z" />
            {facet('M39.2 31.8L138.4 15.7L179.4 143.4L80.2 159.5Z', '#1b3f8a', 3)}
            {facet('M39.2 31.8L138.4 15.7L106.8 79.9Z', '#2856ae')}
            {facet('M138.4 15.7L179.4 143.4L106.8 79.9Z', '#3f74d1')}
            {facet('M179.4 143.4L80.2 159.5L106.8 79.9Z', '#122c66')}
            {facet('M39.2 31.8L80.2 159.5L61.6 184.3L20.6 56.6Z', '#0b1c47', 1.5)}
            <path fill="#fff" d={STAR} />
          </>
        )}
      </svg>
      <svg className="in-one-colour" viewBox="0 0 200 200">
        <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">
          <rect width="200" height="200" fill="#fff" />
          <g fill="none" stroke="#000">
            {small ? (
              <>
                <path strokeWidth="10" d="M31.2 16.8L78.6 164.3L195.7 145.3" />
                <path strokeWidth="6" d="M34.3 26.3L107.4 78.3L142.5 6.9M78.6 164.3L107.4 78.3L185.8 146.9" />
              </>
            ) : (
              <>
                <path strokeWidth="5" d="M37.4 26.2L80.2 159.5L185.3 142.4M80.2 159.5L58.6 188.3" />
                <path strokeWidth="2.4" d="M82.1 162.7L172.9 147.9L161 163.8L70.2 178.6Z" />
                <path strokeWidth="2.8" d="M39.2 31.8L106.8 79.9L139.2 13.8M80.2 159.5L106.8 79.9L179.4 143.4" />
              </>
            )}
          </g>
          <path fill="#000" d={small ? SMALL_STAR : STAR} />
        </mask>
        <path mask={`url(#${mask})`} fill="currentColor" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" d={small ? SMALL_OUTLINE : OUTLINE} />
      </svg>
    </span>
  );
};

/** The logo with the name beside it (or below it, `stacked`). `size` is the height of the book. */
export const Brand: React.FC<{ size: number; stacked?: boolean; className?: string }> = ({ size, stacked, className = '' }) => (
  <span className={`brand${stacked ? ' stacked' : ''} ${className}`}>
    <BrandMark size={size} />
    <span className="brand-name" aria-label="Nebulore">
      NEBULORE
    </span>
  </span>
);
