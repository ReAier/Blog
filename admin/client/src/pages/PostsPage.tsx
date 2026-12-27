import { useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { EmptyBlock, ErrorBlock, LoadingBlock, PageHeader, SearchIcon, formatDate } from '../components/ui';
import { Pagination } from '../components/Pagination';
import { usePagedResource } from '../hooks/usePagedResource';
import { tagFilterPosition as positionFilter } from '../lib/tagFilterPosition';

export function PostsPage() {
  const navigate = useNavigate();
  const [tagQuery, setTagQuery] = useState('');
  const [showTagFilter, setShowTagFilter] = useState(false);
  const [message, setMessage] = useState<string>();
  const importInput = useRef<HTMLInputElement>(null);
  const tagFilterControlRef = useRef<HTMLDivElement>(null);
  const tagFilterPopoverRef = useRef<HTMLDivElement>(null);
  const [tagFilterPosition, setTagFilterPosition] = useState<CSSProperties>();
  const { query, setQuery, filters, setFilters, data, loading, error, reload, pagination } = usePagedResource(
    { status: 'all', selectedTags: [] as string[] },
    ({ status, selectedTags, ...search }, signal) => api.listPosts({
      ...search,
      status: status === 'all' ? undefined : status,
      tags: selectedTags.join(','),
    }, signal),
  );
  const { status, selectedTags } = filters;
  const toggleTag = (tag: string) => {
    setFilters({ selectedTags: selectedTags.includes(tag)
      ? selectedTags.filter((item) => item !== tag)
      : [...selectedTags, tag] });
  };
  const availableTags = useMemo(
    () => [...new Set([...(data?.tags ?? data?.items.flatMap((post) => post.tags) ?? []), ...selectedTags])].sort(),
    [data, selectedTags],
  );
  const filteredTags = useMemo(() => {
    const search = tagQuery.trim().toLocaleLowerCase();
    return search ? availableTags.filter((tag) => tag.toLocaleLowerCase().includes(search)) : availableTags;
  }, [availableTags, tagQuery]);
  const counts = {
    all: data?.counts.all ?? 0,
    visible: data?.counts.published ?? 0,
    drafts: data?.counts.drafts ?? 0,
  };

  const closeTagFilter = () => {
    setShowTagFilter(false);
    tagFilterControlRef.current?.querySelector('button')?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!showTagFilter) {
      setTagFilterPosition(undefined);
      return;
    }

    const viewport = window.visualViewport;
    const header = document.querySelector('.admin-header');
    const updateTagFilterPosition = () => {
      const trigger = tagFilterControlRef.current;
      if (!trigger) return;
      setTagFilterPosition(positionFilter(
        trigger.getBoundingClientRect(),
        viewport ?? { offsetLeft: 0, offsetTop: 0, width: window.innerWidth, height: window.innerHeight },
        header?.getBoundingClientRect().bottom ?? 0,
      ));
    };
    updateTagFilterPosition();
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (tagFilterControlRef.current?.contains(target) || tagFilterPopoverRef.current?.contains(target)) return;
      setShowTagFilter(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeTagFilter();
    };

    document.addEventListener('pointerdown', closeOnOutsidePointer);
    window.addEventListener('keydown', closeOnEscape);
    window.addEventListener('resize', updateTagFilterPosition);
    window.addEventListener('scroll', updateTagFilterPosition);
    viewport?.addEventListener('resize', updateTagFilterPosition);
    viewport?.addEventListener('scroll', updateTagFilterPosition);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      window.removeEventListener('keydown', closeOnEscape);
      window.removeEventListener('resize', updateTagFilterPosition);
      window.removeEventListener('scroll', updateTagFilterPosition);
      viewport?.removeEventListener('resize', updateTagFilterPosition);
      viewport?.removeEventListener('scroll', updateTagFilterPosition);
    };
  }, [showTagFilter]);

  const filterVisible = Boolean(showTagFilter && tagFilterPosition);
  useLayoutEffect(() => {
    if (filterVisible) tagFilterPopoverRef.current?.focus({ preventScroll: true });
  }, [filterVisible]);
  const importPost = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setMessage(undefined);
    try {
      const imported = await api.importPost(file);
      setMessage(`已导入 ${file.name}`);
      navigate(`/posts/${encodeURIComponent(imported.slug)}`);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : '文章导入失败');
    } finally {
      event.target.value = '';
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Story desk"
        title="文章"
        description="维护 frontmatter、正文、预览与每一次修订。"
        actions={(
          <>
            <input ref={importInput} hidden type="file" accept="text/markdown,.md" onChange={importPost} />
            <button className="secondary-button compact-action" type="button" onClick={() => importInput.current?.click()}>导入</button>
            <Link className="primary-button" to="/posts/new">＋ 新建文章</Link>
          </>
        )}
      />
      {message && <div className="inline-notice" role="status">{message}<button type="button" aria-label="关闭提示" onClick={() => setMessage(undefined)}>×</button></div>}
      <section className="toolbar paper-strip" aria-label="文章筛选">
        <form className="search-field post-title-search" role="search" onSubmit={(event) => event.preventDefault()}><SearchIcon /><label className="sr-only" htmlFor="post-search">搜索文章标题</label><input id="post-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索标题" /></form>
        <div className="filter-tabs" role="group" aria-label="状态筛选">
          {([['all', `全部 ${counts.all}`], ['published', `已发布 ${counts.visible}`], ['draft', `草稿 ${counts.drafts}`]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={status === value} className={status === value ? 'is-active' : ''} onClick={() => setFilters({ status: value })}>{label}</button>
          ))}
        </div>
        <div className="tag-filter-control" ref={tagFilterControlRef}>
          <button className="secondary-button compact-action" type="button" aria-expanded={showTagFilter} aria-controls="post-tag-filter" onClick={() => setShowTagFilter((open) => !open)}>筛选标签{selectedTags.length ? ` · ${selectedTags.length}` : ''}</button>
        </div>
      </section>
      {showTagFilter && tagFilterPosition && createPortal(
        <div id="post-tag-filter" className="tag-filter-popover" role="group" aria-label="筛选标签" tabIndex={-1} ref={tagFilterPopoverRef} style={tagFilterPosition}>
          <label className="search-field"><SearchIcon /><span className="sr-only">搜索标签</span><input type="search" placeholder="搜索标签" value={tagQuery} onChange={(event) => setTagQuery(event.target.value)} /></label>
          <div className="tag-option-grid">{filteredTags.length ? filteredTags.map((tag) => <button type="button" className="tag-option" aria-pressed={selectedTags.includes(tag)} key={tag} onClick={() => toggleTag(tag)}>{tag}</button>) : <p className="empty-inline">没有匹配的标签。</p>}</div>
          <div className="dialog-actions"><button className="danger-text" type="button" disabled={!selectedTags.length} onClick={() => setFilters({ selectedTags: [] })}>清除筛选</button><button className="primary-button" type="button" onClick={closeTagFilter}>完成</button></div>
        </div>,
        document.body,
      )}
      {loading ? <LoadingBlock /> : error ? <ErrorBlock message={error} onRetry={reload} /> : !data?.items.length ? <EmptyBlock title="没有找到稿件" detail="调整筛选条件，或者建立一篇新文章。" action={<Link className="primary-button" to="/posts/new">新建文章</Link>} /> : (
        <section className="editorial-resource-list post-resource-list" aria-label="文章列表">
          {data.items.map((post) => (
            <article className="editorial-resource-row post-resource-row" key={post.slug}>
              <Link className="editorial-resource-link" to={`/posts/${encodeURIComponent(post.slug)}`} aria-label={`打开文章 ${post.title}`}>
                <span className="editorial-resource-meta">
                  <span>{formatDate(post.publishedAt)}</span>
                  {post.updatedAt && <small>更新于 {formatDate(post.updatedAt)}</small>}
                </span>
                <span className="editorial-resource-featured">
                  {post.featured && <span className="featured-mark" title="首页精选" aria-label="首页精选">★</span>}
                </span>
                <span className="editorial-resource-main">
                  <strong className="editorial-resource-title">{post.title}</strong>
                  <small className="editorial-resource-detail">{post.description || post.slug}</small>
                </span>
                <span className="editorial-resource-aside">
                  <span className={`status-pill ${post.draft ? 'status-draft' : 'status-live'}`}>{post.draft ? '草稿' : '已发布'}</span>
                  <span className="tag-row">{post.tags.slice(0, 3).map((tag) => <span className="tag" key={tag}>{tag}</span>)}</span>
                </span>
              </Link>
            </article>
          ))}
        </section>
      )}
      <Pagination {...pagination} />
    </div>
  );
}
