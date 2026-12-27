import React from 'react';
import type { PublishJob } from '../types';

const labels = {
  'render-all': '全量渲染',
  'render-delta': '增量渲染',
  'legacy-build': '旧流程（会重新编译）',
} as const;
const timingLabels: Record<string, string> = {
  artifact: '系统产物校验', snapshot: '准备快照', validation: '内容校验', build: '生成候选', render: '渲染与组装',
  'route-inventory': '计算输出清单', 'reuse-copy': '复用旧文件', 'system-assets': '复制系统资源', 'page-generation': '生成页面',
  'release-copy': '复制发布内容', 'release-health': '站点健康检查',
  switch: '切换及健康检查', cleanup: '清理', total: '总计',
  'clone-dependencies': '复制依赖', 'legacy-check': '旧流程检查', 'legacy-build': '旧流程构建',
};
const fallbackLabels: Record<string, string> = {
  'baseline-output-integrity': '基线文件校验不通过',
  'incompatible-baseline': '基线与当前系统或渲染环境不兼容',
  'missing-or-invalid-baseline': '找不到可用的发布摘要',
};

export function PublishMetrics({ report, timings }: Pick<PublishJob, 'report' | 'timings'>) {
  if (!report && !Object.keys(timings ?? {}).length) return null;
  return (
    <dl className="publish-metrics">
      {report && <div><dt>运行模式</dt><dd>{labels[report.mode]}</dd></div>}
      {report?.rendered !== undefined && <div><dt>候选内容输出</dt><dd>{`生成 ${report.rendered} · 复用 ${report.reused ?? 0} · 移除 ${report.removed ?? '未统计'}`}</dd></div>}
      {report?.fallbackReason && <div><dt>增量退化原因</dt><dd>{fallbackLabels[report.fallbackReason] ?? report.fallbackReason}</dd></div>}
      {Object.entries(timings ?? {}).map(([stage, duration]) => (
        <div key={stage}>
          <dt>{timingLabels[stage] ?? stage}</dt>
          <dd>{duration >= 1000 ? `${(duration / 1000).toFixed(2)} s` : `${Math.round(duration)} ms`}</dd>
        </div>
      ))}
    </dl>
  );
}
