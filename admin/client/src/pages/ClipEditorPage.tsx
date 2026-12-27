import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiConflictError } from '../api/client';
import { useConfirmDialog } from '../context/ConfirmDialogContext';
import { BlogDateField } from '../components/BlogDateField';
import { MetadataHeading } from '../components/MetadataHeading';
import { BlogSelect } from '../components/BlogSelect';
import { MarkdownEditor } from '../components/MarkdownEditor';
import { ErrorBlock, LoadingBlock } from '../components/ui';
import { useAutosave } from '../hooks/useAutosave';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import { automaticClipSlug, todayInShanghai } from '../lib/content-defaults';
import { clipLanguageOptions } from '../lib/languages';
import { reconcileSavedDraft } from '../lib/save-reconciliation';
import type { ClipDocument, ClipSaveInput } from '../types';

const emptyClip: ClipSaveInput = {
  slug: '',
  title: '',
  description: '',
  language: 'typescript',
  file: '',
  createdAt: todayInShanghai(),
  code: '',
};

function clipToInput(clip: ClipDocument): ClipSaveInput {
  return {
    slug: clip.slug,
    title: clip.title,
    description: clip.description,
    language: clip.language,
    file: clip.file,
    createdAt: clip.createdAt.slice(0, 10),
    updatedAt: clip.updatedAt?.slice(0, 10),
    code: clip.code,
  };
}


export function ClipEditorPage() {
  const confirmAction = useConfirmDialog();
  const { slug = 'new' } = useParams();
  const isNew = slug === 'new';
  const navigate = useNavigate();
  const [draft, setDraft] = useState<ClipSaveInput>(emptyClip);
  const [revision, setRevision] = useState('');
  const [loadBaselineKey, setLoadBaselineKey] = useState(isNew ? 'new' : '');
  const [loaded, setLoaded] = useState(isNew);
  const [loadError, setLoadError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<{ current?: ClipDocument; revision?: string }>();
  const draftRef = useRef(draft);
  const revisionRef = useRef(revision);
  const persistedSlugRef = useRef<string | undefined>(isNew ? undefined : slug);
  const navigationBypassRef = useRef(false);
  draftRef.current = draft;

  const navigateWithoutPrompt = useCallback((to: string, options?: { replace?: boolean }) => {
    navigationBypassRef.current = true;
    navigate(to, options);
    window.setTimeout(() => {
      navigationBypassRef.current = false;
    }, 0);
  }, [navigate]);

  useEffect(() => {
    if (isNew || (revisionRef.current && persistedSlugRef.current === slug)) return;
    const controller = new AbortController();
    setLoaded(false);
    setLoadError(undefined);
    api.getClip(slug, controller.signal).then((clip) => {
      if (controller.signal.aborted) return;
      setDraft(clipToInput(clip));
      revisionRef.current = clip.revision;
      setRevision(clip.revision);
      setLoadBaselineKey(clip.revision);
      persistedSlugRef.current = clip.slug;
      setLoaded(true);
    }).catch((reason) => {
      if (!controller.signal.aborted) setLoadError(reason instanceof Error ? reason.message : 'Clip 加载失败');
    });
    return () => controller.abort();
  }, [isNew, slug]);

  const draftFingerprint = useCallback((value: ClipSaveInput = draftRef.current) => JSON.stringify({
    title: value.title,
    description: value.description,
    language: value.language,
    file: value.file,
    createdAt: value.createdAt,
    code: value.code,
  }), []);

  const save = useCallback(async () => {
    const draftSnapshot = draftRef.current;
    if (!draftSnapshot.file) throw new Error('请填写源文件名');
    const persistedSlug = persistedSlugRef.current;
    const payload: ClipSaveInput = {
      ...draftSnapshot,
      slug: persistedSlug ?? automaticClipSlug(draftSnapshot.file),
      updatedAt: todayInShanghai(),
    };
    try {
      const saved = persistedSlug
        ? await api.saveClip(payload, revisionRef.current)
        : await api.createClip(payload);
      const normalized = clipToInput(saved);
      revisionRef.current = saved.revision;
      persistedSlugRef.current = saved.slug;
      setDraft((current) => reconcileSavedDraft(
        current,
        draftSnapshot,
        normalized,
        (left, right) => JSON.stringify(left) === JSON.stringify(right),
      ));
      setRevision(saved.revision);
      setConflict(undefined);
      if (!persistedSlug) navigateWithoutPrompt(`/clips/${encodeURIComponent(saved.slug)}`, { replace: true });
      return draftFingerprint(normalized);
    } catch (reason) {
      if (reason instanceof ApiConflictError) {
        setConflict({
          current: reason.current as ClipDocument | undefined,
          revision: reason.revision,
        });
      }
      throw reason;
    }
  }, [draftFingerprint, navigateWithoutPrompt]);

  const canSave = loaded && Boolean(
    draft.file
    && draft.title
    && draft.language,
  );
  const autosave = useCallback(async () => save(), [save]);
  const { state, error, saveNow } = useAutosave(autosave, [draft], 800, canSave, () => draftFingerprint(draft), loadBaselineKey);
  const confirmUnsavedNavigation = useCallback(() => confirmAction({
    eyebrow: 'Unsaved changes',
    title: '离开并放弃未保存的修改？',
    message: state === 'error'
      ? '最近一次自动保存失败。离开后，这些修改可能丢失。'
      : '内容仍在等待保存或正在保存。确认要离开当前编辑页吗？',
    confirmLabel: '离开页面',
    tone: 'danger',
  }), [confirmAction, state]);
  useUnsavedChangesGuard(
    state === 'dirty' || state === 'saving' || state === 'error',
    confirmUnsavedNavigation,
    navigationBypassRef,
  );
  const update = <K extends keyof ClipSaveInput>(key: K, value: ClipSaveInput[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };


  const deleteClip = async () => {
    const accepted = await confirmAction({
      eyebrow: 'Delete source',
      title: '将剪切内容移入回收站？',
      message: `“${draft.title || draft.slug}”可从设置里的回收站恢复；错误引用会在发布时报告。`,
      confirmLabel: '移入回收站',
      tone: 'danger',
    });
    if (!accepted) return;
    setBusy(true);
    try {
      await api.deleteClip(draft.slug);
      navigateWithoutPrompt('/clips', { replace: true });
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : '删除 Clip 失败');
    } finally {
      setBusy(false);
    }
  };

  if (!loaded && !loadError) return <LoadingBlock label="正在读取代码剪藏…" />;
  if (loadError) return <ErrorBlock message={loadError} />;

  return (
    <div className="editor-page clip-editor-page">
      <header className="editor-topline">
        <div className="editor-breadcrumb">
          <Link to="/clips">Clips</Link><span>/</span>
          <strong>{isNew ? '新剪藏' : draft.title || draft.slug}</strong>
        </div>
        <div className="save-cluster" aria-live="polite">
          {state !== 'idle' && <span className={`save-state state-${state}`}><i />{{
            dirty: '未保存',
            saving: '正在保存',
            saved: '已保存',
            error: error || '保存失败',
          }[state]}</span>}
          {!isNew && <a className="secondary-button" href={api.clipDownloadUrl(draft.slug)}>下载原文件</a>}
          <button className="primary-button" type="button" onClick={() => void saveNow().catch(() => undefined)} disabled={!canSave || busy}>
            保存
          </button>
        </div>
      </header>

      {message && <div className="inline-notice" role="status">{message}<button type="button" aria-label="关闭提示" onClick={() => setMessage(undefined)}>×</button></div>}

      {conflict && (
        <section className="conflict-banner" role="alert">
          <div><span className="conflict-mark">!</span><strong>内容版本冲突</strong><p>这个 Clip 在其他会话中被修改。</p></div>
          <div>
            <button className="secondary-button" type="button" disabled={!conflict.current || state === 'saving'} onClick={() => {
              if (conflict.current) {
                setDraft(clipToInput(conflict.current));
                revisionRef.current = conflict.revision || conflict.current.revision;
                setRevision(revisionRef.current);
                setLoadBaselineKey(revisionRef.current);
              }
              setConflict(undefined);
            }}>载入服务器版本</button>
            <button className="danger-button" type="button" disabled={!conflict.revision || !canSave || state === 'saving'} onClick={() => {
              if (!conflict.revision) return;
              revisionRef.current = conflict.revision;
              void saveNow().catch(() => undefined);
            }}>以本地版本覆盖</button>
          </div>
        </section>
      )}

      <div className="clip-editor-grid">
        <details className="frontmatter-panel compact-info-panel" open>
          <MetadataHeading title="剪切内容" section="Metadata" />
          <div className="frontmatter-form editor-info-form">
            <label className="field"><span>标题</span><input value={draft.title} onChange={(event) => update('title', event.target.value)} /></label>
            <label className="field field-wide"><span>描述</span><textarea rows={2} value={draft.description} onChange={(event) => update('description', event.target.value)} /></label>
            <div className="field-pair">
              <div className="field"><span>语言</span><BlogSelect ariaLabel="语言" value={draft.language} options={clipLanguageOptions(draft.language)} onChange={(language) => update('language', language)} /></div>
              <div className="field"><span>建立日期</span><BlogDateField ariaLabel="建立日期" value={draft.createdAt} onChange={(value) => update('createdAt', value)} /></div>
            </div>
            <label className="field"><span>源文件名</span><input value={draft.file} disabled={!isNew} onChange={(event) => update('file', event.target.value.replace(/[\\/]/g, ''))} placeholder="example.ts" /></label>

            {!isNew && <div className="editor-actions"><button className="danger-text" type="button" onClick={() => void deleteClip()} disabled={busy}>移入回收站</button></div>}
          </div>
        </details>
        <section className="writing-panel code-writing-panel">
          <header className="writing-toolbar"><div><span>02 · Source</span><h2>源码</h2></div><span className="language-label">{draft.language || 'plain text'}</span></header>
          <MarkdownEditor ariaLabel="Clip 源码编辑器" language={draft.language} value={draft.code} onChange={(code) => update('code', code)} onSave={() => void saveNow().catch(() => undefined)} indentOnTab />
          <footer className="editor-foot"><span>{draft.code.split('\n').length} 行</span><span>{draft.code.length} 字符</span><span>UTF-8</span></footer>
        </section>
      </div>
    </div>
  );
}
