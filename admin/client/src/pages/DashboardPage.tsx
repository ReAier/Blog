import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { SectionCard } from '../components/AppShell';
import { ErrorBlock, LoadingBlock, PageHeader, formatBytes, formatDate } from '../components/ui';
import { ADMIN_COPY } from '../copy';
import { useApiResource } from '../hooks/useApiResource';

const dashboard = ADMIN_COPY.dashboard;

export function DashboardPage() {
  const { data, loading, error, reload } = useApiResource(() => api.dashboard(), []);

  if (loading) return <LoadingBlock label="正在汇总今日编辑进度…" />;
  if (error || !data) return <ErrorBlock message={error || '工作台数据不可用'} onRetry={reload} />;

  const stats = [
    { label: dashboard.stats.posts, value: data.counts.posts, detail: `${data.counts.drafts} 篇草稿`, mark: '文', to: '/posts' },
    { label: dashboard.stats.clips, value: data.counts.clips, detail: formatBytes(data.clipStorageBytes), mark: '</>', to: '/clips' },
    { label: dashboard.stats.images, value: data.counts.images, detail: formatBytes(data.imageStorageBytes), mark: '▧', to: '/images' },
    { label: dashboard.stats.publish, value: data.latestPublish?.status === 'succeeded' ? '正常' : data.latestPublish?.status ?? '暂无', detail: data.latestPublish ? formatDate(data.latestPublish.startedAt) : '尚无记录', mark: '↗', to: '/publish' },
  ];

  return (
    <div className="page-stack dashboard-page">
      <PageHeader
        {...ADMIN_COPY.pages.dashboard}
        actions={<Link className="primary-button" to="/posts/new">{dashboard.newPost}</Link>}
      />
      <section className="stat-grid" aria-label="内容统计">
        {stats.map((stat, index) => (
          <Link className="stat-card" key={stat.to} to={stat.to}>
            <span className="stat-index">0{index + 1}</span>
            <span className="stat-mark" aria-hidden="true">{stat.mark}</span>
            <strong>{stat.value}</strong>
            <h2>{stat.label}</h2>
            <p>{stat.detail}</p>
          </Link>
        ))}
      </section>
      <div className="dashboard-grid">
        <SectionCard title={dashboard.recentTitle} eyebrow={dashboard.recentLabel} className="recent-posts-card" action={<Link className="text-link" to="/posts">{dashboard.allPosts}</Link>}>
          <div className="editorial-resource-list dashboard-story-list">
            {data.recentPosts.length ? data.recentPosts.slice(0, 6).map((post, index) => (
              <article className="editorial-resource-row dashboard-story-row" key={post.slug}>
                <Link className="editorial-resource-link" to={`/posts/${encodeURIComponent(post.slug)}`} aria-label={`打开文章 ${post.title}`}>
                  <span className="editorial-resource-meta">
                    <span className="story-number">{String(index + 1).padStart(2, '0')}</span>
                    <small>{formatDate(post.updatedAt || post.publishedAt)}</small>
                  </span>
                  <span className="editorial-resource-main">
                    <strong className="editorial-resource-title">{post.title}</strong>
                    <small className="editorial-resource-detail">{post.slug}</small>
                  </span>
                  <span className="editorial-resource-aside">
                    <span className={`status-pill ${post.draft ? 'status-draft' : 'status-live'}`}>{post.draft ? '草稿' : '已发布'}</span>
                  </span>
                </Link>
              </article>
            )) : <p className="muted-copy">{dashboard.noPosts}</p>}
          </div>
        </SectionCard>
        <SectionCard title={dashboard.publishTitle} eyebrow={dashboard.publishLabel} className="publish-pulse">
          <div className={`publish-orbit status-${data.latestPublish?.status ?? 'idle'}`} aria-hidden="true"><span /></div>
          <div className="pulse-copy">
            <strong>{data.latestPublish ? ({
              preparing: '正在准备快照', queued: '等待发布', validating: '正在检查', building: '正在构建', switching: '正在切换', succeeded: '线上版本正常', failed: '最近发布失败',
            })[data.latestPublish.status] : '尚未执行发布'}</strong>
            <p>{data.latestPublish?.release ? `当前版本 ${data.latestPublish.release}` : dashboard.noRelease}</p>
            <Link className="secondary-button" to="/publish">{dashboard.openPublish}</Link>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
