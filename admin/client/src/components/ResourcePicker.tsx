import { useRef, type ReactNode } from 'react';
import { usePagedResource } from '../hooks/usePagedResource';
import type { PageResult } from '../types';
import { Pagination } from './Pagination';
import { SearchIcon } from './ui';

interface Props<T> {
  load: (options: { query: string; page: number }, signal: AbortSignal) => Promise<PageResult<T>>;
  label: string;
  children: (items: T[]) => ReactNode;
}

export function ResourcePicker<T>({ load, label, children }: Props<T>) {
  const { data, query, setQuery, loading, error, reload, pagination } = usePagedResource({}, load);
  const search = useRef<HTMLInputElement>(null);
  const focusSearch = () => {
    search.current?.focus({ preventScroll: true });
    search.current?.closest('.picker-list')?.scrollTo({ top: 0 });
  };

  return (
    <>
      <label className="search-field picker-search-field">
        <SearchIcon />
        <span className="sr-only">{label}</span>
        <input
          ref={search}
          type="search"
          maxLength={200}
          placeholder={label}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {error ? (
        <div className="picker-status" role="alert">
          {error}
          <button type="button" className="text-button" onClick={reload}>重试</button>
        </div>
      ) : loading ? <p className="picker-status" role="status">正在加载…</p> : children(data?.items ?? [])}
      <Pagination {...pagination} onNavigate={focusSearch} />
    </>
  );
}
