import type { ReactNode } from 'react';

/** One number with its label. `tone` colours the number. */
export function Tile({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'ok' | 'bad' | 'warn' }) {
  return (
    <div className="card tile">
      <span className="tile-label">{label}</span>
      <strong className={tone ?? ''}>{value}</strong>
      {hint && <span className="tile-hint">{hint}</span>}
    </div>
  );
}

export const Tiles = ({ children }: { children: ReactNode }) => <div className="tiles">{children}</div>;
