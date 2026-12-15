import { useState } from 'react';
import { useAuth } from '../auth.jsx';

export default function Login() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', username: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await (mode === 'login' ? login(form) : register(form));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <header className="auth-header">
        <span className="logo">
          <span className="logo-mark" />
          Анализ текстов
        </span>
      </header>

      <main className="auth-main">
        <div className="pill">
          <span className="pill-tag">Портал</span>
          Работы, правки и замечания — в одном месте
        </div>
        <h1 className="hero-title">Пишите, загружайте и&nbsp;получайте отзывы</h1>
        <p className="hero-sub">
          Ученики создают документы прямо в браузере или загружают готовые файлы. Учитель оставляет
          комментарии на полях — как в Google Docs.
        </p>

        <form className="auth-card" onSubmit={submit}>
          <div className="segmented" role="tablist">
            <button type="button" aria-selected={mode === 'login'} onClick={() => setMode('login')}>
              Вход
            </button>
            <button type="button" aria-selected={mode === 'register'} onClick={() => setMode('register')}>
              Регистрация ученика
            </button>
          </div>

          {mode === 'register' && (
            <label className="field">
              <span>Имя и фамилия</span>
              <input value={form.name} onChange={set('name')} placeholder="Анна Иванова" autoComplete="name" required />
            </label>
          )}
          <label className="field">
            <span>Логин</span>
            <input
              value={form.username}
              onChange={set('username')}
              placeholder="anna.ivanova"
              autoComplete="username"
              autoCapitalize="none"
              required
            />
          </label>
          <label className="field">
            <span>Пароль</span>
            <input
              type="password"
              value={form.password}
              onChange={set('password')}
              placeholder={mode === 'register' ? 'Минимум 6 символов' : '••••••'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
            />
          </label>

          {error && <p className="form-error">{error}</p>}

          <button className="btn btn-glow btn-block btn-lg" disabled={busy}>
            {busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
          </button>
          <p className="auth-note">
            {mode === 'login'
              ? 'Нет аккаунта? Ученики регистрируются сами — вкладка «Регистрация».'
              : 'Аккаунт учителя выдаёт администратор портала.'}
          </p>
        </form>
      </main>
    </div>
  );
}
