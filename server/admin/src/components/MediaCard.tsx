import type { ReactNode } from 'react';

/**
 * A card with a picture on top (a photo or screenshot, opened full size on click). Without one it shows
 * `empty` in its place, or nothing when `empty` is left out.
 */
export function MediaCard({ src, alt, empty, children }: { src: string | null; alt: string; empty?: string; children: ReactNode }) {
  return (
    <article className="card media-card">
      {src ? (
        <a className="media" href={src} target="_blank" rel="noreferrer">
          <img src={src} alt={alt} loading="lazy" />
        </a>
      ) : empty ? (
        <div className="media media-empty">{empty}</div>
      ) : null}
      <div className="media-body">{children}</div>
    </article>
  );
}
