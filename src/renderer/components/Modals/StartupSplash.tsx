import React from 'react';
import type { UpdaterStatus } from '../../../shared/types';

interface StartupSplashProps {
  status: UpdaterStatus;
  phaseText: string;
}

export const StartupSplash: React.FC<StartupSplashProps> = ({ status, phaseText }) => {
  return (
    <div
      className="startup-splash"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        background: 'var(--bg-primary)',
        color: 'var(--text-primary)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 20,
      }}
    >
      {/* Black & White Isometric Rubik's Cube Logo for Osmium */}
      <div
        style={{
          animation: 'osmium-cube-float 2.2s ease-in-out infinite',
          filter: 'drop-shadow(0 16px 32px rgba(0, 0, 0, 0.55))',
        }}
      >
        <svg viewBox="0 0 160 160" width="118" height="118" aria-label="Osmium Rubik's Cube Logo">
          <rect
            x="6"
            y="6"
            width="148"
            height="148"
            rx="28"
            fill="#0C0D10"
            stroke="#2B303A"
            strokeWidth="2"
          />
          <g transform="translate(80, 82)">
            {/* Top Face (3x3 black/white tiles) */}
            {[-1, 0, 1].map((i) =>
              [-1, 0, 1].map((j) => {
                const s = 15;
                const x0 = i * s;
                const y0 = j * s;
                const proj = (u: number, v: number) =>
                  `${(u - v) * 0.866},${(u + v) * 0.5 - 39}`;
                const gap = 1.4;
                const pts = [
                  proj(x0 + gap, y0 + gap),
                  proj(x0 + s - gap, y0 + gap),
                  proj(x0 + s - gap, y0 + s - gap),
                  proj(x0 + gap, y0 + s - gap),
                ].join(' ');
                const isWhite = (i + j) % 2 === 0;
                return (
                  <polygon
                    key={`top-${i}-${j}`}
                    points={pts}
                    fill={isWhite ? '#F2F4F7' : '#1E2128'}
                    stroke="#0A0B0E"
                    strokeWidth="1.2"
                  />
                );
              })
            )}

            {/* Left Face (3x3 black/white tiles) */}
            {[-1, 0, 1].map((i) =>
              [0, 1, 2].map((k) => {
                const s = 15;
                const u0 = i * s;
                const z0 = k * s;
                const proj = (u: number, z: number) =>
                  `${(u - 22.5) * 0.866},${(u + 22.5) * 0.5 - 39 + z}`;
                const gap = 1.4;
                const pts = [
                  proj(u0 + gap, z0 + gap),
                  proj(u0 + s - gap, z0 + gap),
                  proj(u0 + s - gap, z0 + s - gap),
                  proj(u0 + gap, z0 + s - gap),
                ].join(' ');
                const isWhite = (i + k) % 2 !== 0;
                return (
                  <polygon
                    key={`left-${i}-${k}`}
                    points={pts}
                    fill={isWhite ? '#D6DAE2' : '#14161B'}
                    stroke="#0A0B0E"
                    strokeWidth="1.2"
                  />
                );
              })
            )}

            {/* Right Face (3x3 black/white tiles) */}
            {[-1, 0, 1].map((j) =>
              [0, 1, 2].map((k) => {
                const s = 15;
                const v0 = j * s;
                const z0 = k * s;
                const proj = (v: number, z: number) =>
                  `${(22.5 - v) * 0.866},${(22.5 + v) * 0.5 - 39 + z}`;
                const gap = 1.4;
                const pts = [
                  proj(v0 + gap, z0 + gap),
                  proj(v0 + s - gap, z0 + gap),
                  proj(v0 + s - gap, z0 + s - gap),
                  proj(v0 + gap, z0 + s - gap),
                ].join(' ');
                const isWhite = (j + k) % 2 === 0;
                return (
                  <polygon
                    key={`right-${j}-${k}`}
                    points={pts}
                    fill={isWhite ? '#AEB5C2' : '#0E1014'}
                    stroke="#0A0B0E"
                    strokeWidth="1.2"
                  />
                );
              })
            )}
          </g>
        </svg>
      </div>

      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            fontSize: 22,
            fontWeight: 600,
            letterSpacing: '0.14em',
            color: 'var(--text-primary)',
          }}
        >
          OSMIUM
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 6 }}>{phaseText}</div>
      </div>

      {/* Indeterminate / Progress Loader Bar */}
      <div
        style={{
          width: 220,
          height: 4,
          borderRadius: 999,
          background: 'var(--bg-surface)',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {status.state === 'downloading' && typeof status.progress === 'number' ? (
          <div
            style={{
              width: `${status.progress}%`,
              height: '100%',
              background: 'var(--text-primary)',
              transition: 'width 150ms ease',
            }}
          />
        ) : (
          <div
            style={{
              width: '42%',
              height: '100%',
              background: 'linear-gradient(90deg, var(--text-muted), var(--text-primary), var(--text-muted))',
              borderRadius: 999,
              animation: 'osmium-pulse-bar 1.25s ease-in-out infinite',
            }}
          />
        )}
      </div>

      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>v{status.currentVersion}</div>
    </div>
  );
};
