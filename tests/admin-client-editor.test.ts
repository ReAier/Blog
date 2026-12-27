import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createImageMarkdown,
  imageAssetMatchesPath,
  imageThumbnailUrl,
  managedCoverUrl,
} from '../admin/client/src/lib/editor-actions';
import { SITE } from '../src/config';
import { buildInstantPreview } from '../admin/client/src/lib/preview';

const clientRoot = join(process.cwd(), 'admin', 'client', 'src');
const readClient = (path: string) => readFile(join(clientRoot, path), 'utf8');
describe('admin editor insertion helpers', () => {
  it('resolves the chosen cover without a library fetch and keeps its URL local', () => {
    expect(managedCoverUrl('../images/post/file name.webp')).toBe('/media/post/file%20name.webp');
    expect(managedCoverUrl(`${SITE.url}/media/x%20y.webp`)).toBe('/media/x%20y.webp');
    expect(managedCoverUrl('/media/%2e%2e/other')).toBeUndefined();
    expect(managedCoverUrl('/media/test%2Fname.png')).toBeUndefined();
    expect(managedCoverUrl('https://example.org/file.webp')).toBeUndefined();
    expect(managedCoverUrl('https://example.org/media/file.webp', 'https://notes.example.org')).toBeUndefined();
    expect(managedCoverUrl('https://example.org/media/first.webp?x=1#hi', 'https://example.org')).toBe('/media/first.webp');
    expect(managedCoverUrl()).toBeUndefined();
  });

  it('requests versioned thumbnails only for large, supported library images', () => {
    const image = { url: '/api/images/id/content', name: 'a.webp', width: 1600, height: 1200, sha256: '0123456789abcdef' };
    expect(imageThumbnailUrl(image)).toBe('/api/images/id/content?size=thumbnail&v=0123456789ab');
    expect(imageThumbnailUrl({ ...image, name: 'a.svg' })).toBe(image.url);
    expect(imageThumbnailUrl({ ...image, width: 240, height: 320 })).toBe(image.url);
  });

  it('escapes image alt text and emits an optional title', () => {
    expect(createImageMarkdown({
      alt: 'diagram [draft]',
      path: '/images/post/diagram.webp',
      title: 'Architecture "v2"',
    })).toBe('![diagram \\[draft\\]](/images/post/diagram.webp "Architecture \\"v2\\"")');
  });

  it('matches managed image paths across editor and API formats', () => {
    const asset = { markdownPath: '../images/post/cover.webp', relativePath: 'images/post/cover.webp', url: '/api/images/id/content' };
    const publicAsset = { ...asset, publicUrl: 'https://blog.reaier.top/media/post/cover.webp' };
    expect(imageAssetMatchesPath(asset, '../images/post/cover.webp')).toBe(true);
    expect(imageAssetMatchesPath(asset, 'images/post/cover.webp')).toBe(true);
    expect(imageAssetMatchesPath(asset, '/media/post/cover.webp')).toBe(true);
    expect(imageAssetMatchesPath(publicAsset, 'https://blog.reaier.top/media/post/cover.webp')).toBe(true);
    expect(imageAssetMatchesPath(publicAsset, 'https://example.org/media/post/cover.webp')).toBe(false);
  });
});

describe('instant preview sandbox document', () => {
  it('escapes raw HTML while rendering headings, emphasis, code and links', () => {
    const html = buildInstantPreview('# Hello\n\nA **bold** [link](https://example.com).\n\n`code` <script>bad()</script>');

    expect(html).toContain('<h1>Hello</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noreferrer">link</a>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt;');
    expect(html).not.toContain('<script>bad()</script>');
  });
});

describe('admin content editor source contracts', () => {
  it('uses a compact article import button and opens the imported article', async () => {
    const page = await readClient('pages/PostsPage.tsx');

    expect(page).toContain('useNavigate');
    expect(page).toContain('const imported = await api.importPost(file)');
    expect(page).toContain('navigate(`/posts/${encodeURIComponent(imported.slug)}`)');
    expect(page).toContain('>导入</button>');
    expect(page).not.toContain('导入 .md');
  });
  it('uses dialogs to manage post tags and choose an uploaded cover', async () => {
    const page = await readClient('pages/PostEditorPage.tsx');
    const pickers = await readClient('components/PostMetadataPickers.tsx');

    expect(page).toContain('<TagPickerDialog');
    expect(page).toContain('<CoverPickerDialog');
    expect(page).toContain('管理标签');
    expect(page).toContain('选择封面');
    expect(page).not.toContain('使用逗号分隔。');
    expect(page).not.toContain('placeholder="../images/post/cover.webp"');
    expect(page).toContain('image.publicUrl');
    expect(page).toContain('editor?.insertText');
    expect(page).not.toContain('插入正文</button>');
    expect(page).not.toContain('设为封面</button>');
    expect(page).not.toContain('picker-actions');
    expect(page).not.toContain('path: image.markdownPath || image.url');
    expect(page).not.toContain("updateFrontmatter('cover', image.markdownPath || image.url)");
    expect(page).not.toContain('创建后请使用显式迁移');
    expect(page).not.toContain('参与 featured 排序');
    expect(pickers).toContain('<Dialog');
    expect(pickers).toContain('ariaLabelledBy={titleId}');
    expect(pickers).toContain('aria-pressed={selected.includes(tag)}');
    expect(pickers).toContain('<span>搜索标签</span>');
    expect(pickers).toContain("setView('create')");
    expect(pickers).toContain("import { Dialog } from './Dialog'");
    expect(pickers).not.toContain('createPortal');
    expect(page).toContain("import { Dialog } from '../components/Dialog'");
    expect(page).not.toContain('createPortal');
    expect(pickers).not.toContain('<span>新建标签</span>');
    expect(pickers).toContain('image.publicUrl');
    expect(pickers).toContain('cover-picker-clear-card');
    expect(pickers).toContain('清除图片');
    expect(pickers).not.toContain('从图片库已有资源中选择');
    expect(pickers).not.toContain('清除封面');
    expect(pickers).not.toContain('onSelect(image.markdownPath)');
  });
  it('uses a compact clip import button and metadata dialog', async () => {
    const page = await readClient('pages/ClipsPage.tsx');
    const dialog = await readClient('components/ClipImportDialog.tsx');

    expect(page).toContain('>导入</button>');
    expect(page).toContain('<ClipImportDialog');
    expect(page).toContain('resetImport();');
    expect(page).not.toContain('<details className="paper-strip import-panel">');
    expect(page).not.toContain('导入源码文件');
    expect(dialog).toContain('<Dialog');
    expect(dialog).toContain('initialFocusRef={titleInput}');
    expect(dialog).toContain('<BlogSelect');
    expect(dialog).not.toContain('<select');
  });
  it('uses a language select and removes the clip reference notice', async () => {
    const page = await readClient('pages/ClipEditorPage.tsx');

    expect(page).toContain('options={clipLanguageOptions(draft.language)}');
    expect(page).toContain('<BlogSelect');
    expect(page).not.toContain('<select');
    expect(page).not.toContain('引用契约');
    expect(page).not.toContain('文章只通过 Clip slug 引用此资源');
    expect(page).toContain('compact-info-panel');
    expect(page).not.toContain('<span>Slug</span>');
    expect(page).not.toContain('设为今天');
  });
});





describe('streamlined automatic editor metadata', () => {
  it('removes manual article slug and update-date controls', async () => {
    const page = await readClient('pages/PostEditorPage.tsx');

    expect(page).toContain('automaticPostSlug');
    expect(page).toContain('updatedAt: todayInShanghai()');
    expect(page).not.toContain('<span>Slug</span>');
    expect(page).not.toContain('设为今天');
    expect(page).not.toContain('本次发布更新');
    expect(page).not.toContain('迁移 slug');
  });

  it('derives clip slug and update date without exposing controls', async () => {
    const page = await readClient('pages/ClipEditorPage.tsx');

    expect(page).toContain('automaticClipSlug');
    expect(page).toContain('updatedAt: todayInShanghai()');
    expect(page).not.toContain('<span>Slug</span>');
    expect(page).not.toContain('设为今天');
    expect(page).not.toContain('迁移文件名 / slug');
  });
});
