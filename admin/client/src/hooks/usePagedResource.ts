import { useEffect, useState } from 'react';
import type { PageResult } from '../types';
import { useApiResource } from './useApiResource';

interface PageQuery {
  query: string;
  page: number;
}

export function usePagedResource<Filters extends object, Result extends PageResult<unknown>>(
  initialFilters: Filters,
  load: (options: Filters & PageQuery, signal: AbortSignal) => Promise<Result>,
) {
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState({ ...initialFilters, query: '', page: 1 });
  const resource = useApiResource((signal) => load(options, signal), [options]);
  const { data, loading, error } = resource;

  useEffect(() => {
    const search = query.trim();
    if (search === options.query) return;
    const timer = window.setTimeout(() => {
      setOptions((current) => ({ ...current, query: search, page: 1 }));
    }, search ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [query, options.query]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  useEffect(() => {
    // A deletion can remove the last item of the current page.
    if (!loading && !error && data && data.page > pages) {
      setOptions((current) => ({ ...current, page: pages }));
    }
  }, [data, loading, error, pages]);

  const setFilters = (changes: Partial<Filters>) => {
    setOptions((current) => ({ ...current, ...changes, query: query.trim(), page: 1 }));
  };
  const setPage = (page: number) => setOptions((current) => ({ ...current, page }));

  return {
    ...resource,
    query,
    setQuery,
    filters: options,
    setFilters,
    pagination: { page: options.page, pages, total: data?.total ?? 0, loading, setPage },
  };
}
