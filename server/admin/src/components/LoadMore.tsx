export function LoadMore({ show, onClick }: { show: boolean; onClick: () => void }) {
  if (!show) return null;
  return (
    <div className="load-more">
      <button onClick={onClick}>Load more</button>
    </div>
  );
}
