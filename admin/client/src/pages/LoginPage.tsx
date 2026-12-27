import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppearanceControls } from '../components/AppearanceControls';
import { useAuth } from '../context/AuthContext';
import { SITE } from '../../../../src/config';
import { ADMIN_COPY } from '../copy';

const loginCopy = ADMIN_COPY.login;

export function LoginPage() {
  const [key, setKey] = useState('');
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    document.title = `登录 · ${ADMIN_COPY.windowTitle}`;
  }, []);

  const submit = async (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!key.trim() || submitting) return;
    setSubmitting(true);
    setError(undefined);
    try {
      await login({ key: key.trim() });
      setKey('');
      navigate('/', { replace: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '登录失败，请检查后台 Key。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="login-page">
      <header className="auth-utility-bar">
        <a className="auth-site-mark" href={SITE.url}>{loginCopy.wordmark}<span>{loginCopy.separator}</span>{loginCopy.suffix}</a>
        <AppearanceControls />
      </header>
      <section className="login-editorial" data-watermark={loginCopy.watermark} aria-label={`${ADMIN_COPY.brand} 内部工作区`}>
        <div className="login-rule">
          <span>{loginCopy.edition}</span>
          <span>{new Date().toLocaleDateString('zh-CN')}</span>
        </div>
        <div className="login-lead">
          <span className="edition-seal" aria-hidden="true">{loginCopy.seal}</span>
          <p className="eyebrow">{loginCopy.eyebrow}</p>
          <h1>{loginCopy.headline}<span>{loginCopy.accent}</span></h1>
        </div>
      </section>
      <section className="login-panel" aria-label="登录表单">
        <form onSubmit={submit}>
          <div className="form-heading">
            <span className="eyebrow">{loginCopy.formLabel}</span>
            <h2>{loginCopy.formTitle}</h2>
          </div>
          {error && <div className="inline-alert" role="alert">{error}</div>}
          <label className="field">
            <span>后台 Key</span>
            <input
              type="password"
              name="key"
              autoComplete="off"
              placeholder="er-…"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              required
              autoFocus
            />
          </label>
          <button className="primary-button login-submit" type="submit" disabled={submitting || !key.trim()}>
            {submitting ? '正在核验…' : loginCopy.submit}
          </button>
        </form>
      </section>
    </main>
  );
}
