interface Props {
  page: number;
  pages: number;
  total: number;
  loading: boolean;
  setPage: (page: number) => void;
  onNavigate?: () => void;
}

export function Pagination({ page, pages, total, loading, setPage, onNavigate }: Props) {
  if (pages <= 1) return null;
  const changePage = (next: number) => {
    setPage(next);
    if (onNavigate) return onNavigate();
    document.getElementById('main-content')?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  return (
    <nav className="pagination" aria-label="列表分页">
      <button type="button" className="secondary-button" disabled={loading || page <= 1} onClick={() => changePage(page - 1)}>
        上一页
      </button>
      <span aria-live="polite">第 {page} / {pages} 页 · 共 {total} 条</span>
      <button type="button" className="secondary-button" disabled={loading || page >= pages} onClick={() => changePage(page + 1)}>
        下一页
      </button>
    </nav>
  );
}
