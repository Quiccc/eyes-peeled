/** A player's uploaded picture, or the first letter of their name like the app shows. */
export function Avatar({ url, name, size = 'sm' }: { url: string | null; name: string | null; size?: 'sm' | 'md' | 'lg' }) {
  return url ? (
    <img className={`avatar ${size}`} src={url} alt="" loading="lazy" />
  ) : (
    <span className={`avatar ${size}`} aria-hidden="true">
      {(name ?? '?').charAt(0).toUpperCase()}
    </span>
  );
}
