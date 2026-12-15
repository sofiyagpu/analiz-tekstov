import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, normLogin, verifyPassword } from './auth.js';

const here = dirname(fileURLToPath(import.meta.url));
// На Railway подключённый Volume сам выставляет RAILWAY_VOLUME_MOUNT_PATH.
export const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || join(here, '..', 'data');
export const UPLOAD_DIR = join(DATA_DIR, 'uploads');
mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(join(DATA_DIR, 'app.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('student', 'teacher')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS documents (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT NOT NULL,
  owner_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL DEFAULT 'doc' CHECK (kind IN ('doc', 'file')),
  content_html  TEXT NOT NULL DEFAULT '',
  file_path     TEXT,
  original_name TEXT,
  mime          TEXT,
  status        TEXT NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft', 'submitted', 'revision', 'accepted')),
  grade         TEXT,
  version       INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS comments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id   INTEGER REFERENCES comments(id) ON DELETE CASCADE,
  anchor_id   TEXT,
  quote       TEXT,
  body        TEXT NOT NULL,
  resolved    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_docs_owner ON documents(owner_id);
CREATE INDEX IF NOT EXISTS idx_comments_doc ON comments(document_id);
`);

// Учитель портала. Пароль — только из переменной окружения (репозиторий публичный).
export const TEACHER_LOGIN = normLogin(process.env.TEACHER_LOGIN || 'Aliya Muslimovna');
const teacherLogin = TEACHER_LOGIN;
const teacherName = process.env.TEACHER_NAME || 'Кабенова Алия Муслимовна';
const teacherPassword = process.env.TEACHER_PASSWORD;
let existing = db.prepare('SELECT * FROM users WHERE username = ?').get(teacherLogin);
if (!existing) {
  // Логин сменили — переименовываем ту же учётную запись, чтобы сохранить её комментарии.
  const prev = db.prepare("SELECT * FROM users WHERE role = 'teacher' AND name = ? ORDER BY id LIMIT 1").get(teacherName);
  if (prev && prev.username !== teacherLogin) {
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(teacherLogin, prev.id);
    existing = { ...prev, username: teacherLogin };
    console.log(`[db] логин учителя изменён: ${prev.username} → ${teacherLogin}`);
  }
}
if (!teacherPassword) {
  if (!existing) console.warn('[db] TEACHER_PASSWORD не задан — учитель не создан');
} else if (!existing) {
  db.prepare("INSERT INTO users (username, name, password_hash, role) VALUES (?, ?, ?, 'teacher')").run(
    teacherLogin,
    teacherName,
    hashPassword(teacherPassword),
  );
  console.log(`[db] создан учитель: ${teacherName} (${teacherLogin})`);
} else if (!verifyPassword(teacherPassword, existing.password_hash) || existing.role !== 'teacher') {
  // Сменили пароль в переменных — обновляем.
  db.prepare("UPDATE users SET password_hash = ?, role = 'teacher', name = ? WHERE id = ?").run(
    hashPassword(teacherPassword),
    teacherName,
    existing.id,
  );
  console.log(`[db] пароль учителя ${teacherLogin} обновлён`);
}
