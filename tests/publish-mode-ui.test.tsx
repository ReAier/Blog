import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PublishMetrics } from '../admin/client/src/components/PublishMetrics';

describe('publish mode diagnostics', () => {
  it('distinguishes a full-render fallback from a legacy compilation and exposes stage counts', () => {
    const html = renderToStaticMarkup(<PublishMetrics
      report={{ mode: 'render-all', rendered: 10, reused: 0, removed: 2, fallbackReason: 'baseline-output-integrity' }}
      timings={{ render: 1300, total: 1500 }}
    />);
    expect(html).toContain('全量渲染');
    expect(html).toContain('基线文件校验不通过');
    expect(html).toContain('生成 10 · 复用 0 · 移除 2');
    expect(html).toContain('1.50 s');
    expect(renderToStaticMarkup(<PublishMetrics report={{ mode: 'legacy-build' }} />)).toContain('旧流程（会重新编译）');
  });
});
