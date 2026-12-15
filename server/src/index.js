import express from 'express';
import multer from 'multer';
import sanitizeHtml from 'sanitize-html';
import { existsSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, UPLOAD_DIR } from './db.js';
import { hashPassword, newToken, verifyPassword } from './auth.js';
import { docxToHtml } from './docx.js';

const app = express();
app.use(express.json({ limit: '25mb' }));

/* ------------------------------------------------------------------ helpers */

const SANITIZE = {
  allowedTags: [
    'p', 'br', 'h1', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
    'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'a', 'span', 'mark', 'hr', 'img', 'sub', 'sup',
    'table', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    span: ['data-comment-id', 'class', 'style'],
    mark: ['data-color', 'style'],
    p: ['style'], h1: ['style'], h2: ['style'], h3: ['style'], h4: ['style'],
    img: ['src', 'alt'],
    table: ['style'],
    col: ['style', 'span'],
    th: ['colspan', 'rowspan', 'colwidth', 'style'],
    td: ['colspan', 'rowspan', 'colwidth', 'style'],
  },
  allowedStyles: {
    '*': {
      color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
      'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
      'font-family': [/^[\w\s"',-]+$/],
      'text-align': [/^(left|right|center|justify)$/],
      width: [/^\d+(\.\d+)?(px|%)$/],
      'min-width': [/^\d+(\.\d+)?px$/],
    },
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['data', 'http', 'https'] },
};
const clean = (html) => sanitizeHtml(html || '', SANITIZE);

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const publicUser = (u) => u && { id: u.id, username: u.username, name: u.name, role: u.role };

const fail = (res, code, message) => res.status(code).json({ error: message });

function auth(req, res, next) {
  const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || req.query.token;
  if (!token) return fail(res, 401, 'Нужно войти');
  const user = db
    .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
    .get(token);
  if (!user) return fail(res, 401, 'Сессия истекла, войдите снова');
  req.user = user;
  req.token = token;
  next();
}

const isTeacher = (u) => u.role === 'teacher';

const DOC_SELECT = `
  SELECT d.id, d.title, d.owner_id, d.kind, d.original_name, d.mime, d.status, d.grade,
         d.version, d.created_at, d.updated_at,
         u.name AS owner_name, u.role AS owner_role,
         (SELECT COUNT(*) FROM comments c
            WHERE c.document_id = d.id AND c.parent_id IS NULL AND c.resolved = 0) AS open_comments
  FROM documents d JOIN users u ON u.id = d.owner_id`;

function loadDoc(req, res) {
  const doc = db.prepare(`${DOC_SELECT} WHERE d.id = ?`).get(Number(req.params.id));
  if (!doc) return fail(res, 404, 'Документ не найден'), null;
  const u = req.user;
  // Все участники видят все файлы папки; править может только автор.
  doc.can_edit = doc.owner_id === u.id;
  // Отвечать на замечания и отмечать их решёнными — автор работы и учитель.
  doc.can_discuss = doc.can_edit || isTeacher(u);
  doc.can_comment = isTeacher(u);
  doc.can_review = isTeacher(u) && doc.owner_role === 'student';
  return doc;
}

app.get('/api/health', (req, res) => res.json({ ok: true }));

/* --------------------------------------------------------------------- auth */

app.post('/api/auth/register', (req, res) => {
  const { name, username, password } = req.body || {};
  if (!name?.trim() || !username?.trim() || !password) return fail(res, 400, 'Заполните все поля');
  if (!/^[\w.-]{3,32}$/.test(username.trim()))
    return fail(res, 400, 'Логин: 3–32 символа, латиница, цифры, точка, дефис');
  if (password.length < 6) return fail(res, 400, 'Пароль — минимум 6 символов');
  if (
    username.trim().toLowerCase() === (process.env.TEACHER_LOGIN || 'kabenova').toLowerCase() ||
    db.prepare('SELECT 1 FROM users WHERE username = ?').get(username.trim())
  )
    return fail(res, 409, 'Такой логин уже занят');
  const { lastInsertRowid } = db
    .prepare("INSERT INTO users (username, name, password_hash, role) VALUES (?, ?, ?, 'student')")
    .run(username.trim(), name.trim(), hashPassword(password));
  const token = newToken();
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, lastInsertRowid);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(lastInsertRowid);
  res.json({ token, user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get((username || '').trim());
  if (!user || !verifyPassword(password || '', user.password_hash))
    return fail(res, 401, 'Неверный логин или пароль');
  const token = newToken();
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, user.id);
  res.json({ token, user: publicUser(user) });
});

app.get('/api/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

app.post('/api/auth/logout', auth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
  res.json({ ok: true });
});

/* ---------------------------------------------------------------- documents */

app.get('/api/documents', auth, (req, res) => {
  const q = `%${(req.query.q || '').trim()}%`;
  const rows = db
    .prepare(`${DOC_SELECT} WHERE (d.title LIKE ? OR u.name LIKE ?) ORDER BY d.updated_at DESC`)
    .all(q, q);
  res.json({ documents: rows });
});

app.post('/api/documents', auth, (req, res) => {
  const title = (req.body?.title || '').trim() || 'Новый документ';
  const { lastInsertRowid } = db
    .prepare('INSERT INTO documents (title, owner_id, content_html) VALUES (?, ?, ?)')
    .run(title, req.user.id, clean(req.body?.content_html || ''));
  res.json({ id: Number(lastInsertRowid) });
});

const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 20 * 1024 * 1024 },
  defParamCharset: 'utf8',
});

app.post('/api/documents/upload', auth, upload.single('file'), async (req, res) => {
  const f = req.file;
  if (!f) return fail(res, 400, 'Файл не получен');
  const ext = extname(f.originalname).toLowerCase();
  const title = f.originalname.slice(0, f.originalname.length - ext.length) || 'Документ';
  const stored = f.path + ext;
  renameSync(f.path, stored);

  let kind = 'doc';
  let html = '';
  try {
    if (ext === '.docx') {
      html = await docxToHtml(stored);
    } else if (['.txt', '.md'].includes(ext)) {
      const text = readFileSync(stored, 'utf8').replace(/\r\n/g, '\n');
      html = text
        .split(/\n{2,}/)
        .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
        .join('');
    } else if (['.html', '.htm'].includes(ext)) {
      html = readFileSync(stored, 'utf8');
    } else {
      kind = 'file'; // PDF, изображения, .doc и пр. — просмотр + комментарии
    }
  } catch (e) {
    console.error('[upload] не удалось преобразовать', e);
    kind = 'file';
  }

  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO documents (title, owner_id, kind, content_html, file_path, original_name, mime)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(title, req.user.id, kind, clean(html), stored, f.originalname, f.mimetype);
  res.json({ id: Number(lastInsertRowid), kind });
});

app.get('/api/documents/:id', auth, (req, res) => {
  const doc = loadDoc(req, res);
  if (!doc) return;
  doc.content_html = db.prepare('SELECT content_html FROM documents WHERE id = ?').get(doc.id).content_html;
  res.json({ document: doc });
});

app.get('/api/documents/:id/file', auth, (req, res) => {
  const doc = loadDoc(req, res);
  if (!doc) return;
  const row = db.prepare('SELECT file_path FROM documents WHERE id = ?').get(doc.id);
  if (!row.file_path || !existsSync(row.file_path)) return fail(res, 404, 'Исходный файл не найден');
  res.type(doc.mime || 'application/octet-stream');
  const disposition = req.query.download ? 'attachment' : 'inline';
  res.set('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(doc.original_name)}`);
  res.sendFile(row.file_path);
});

app.patch('/api/documents/:id', auth, (req, res) => {
  const doc = loadDoc(req, res);
  if (!doc) return;
  const { title, content_html, baseVersion } = req.body || {};
  // Учитель может сохранять текст ученика только ради пометок-комментариев
  // (клиент блокирует любые другие правки в режиме комментирования).
  if (!doc.can_edit && !doc.can_comment) return fail(res, 403, 'Документ доступен только для чтения');
  if (title !== undefined && !doc.can_edit) return fail(res, 403, 'Переименовать может только автор');

  if (content_html !== undefined) {
    if (baseVersion !== undefined && Number(baseVersion) !== doc.version) {
      const fresh = db.prepare('SELECT content_html, version FROM documents WHERE id = ?').get(doc.id);
      return res.status(409).json({ error: 'Документ изменился', ...fresh });
    }
    db.prepare(
      "UPDATE documents SET content_html = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?",
    ).run(clean(content_html), doc.id);
  }
  if (title !== undefined) {
    db.prepare("UPDATE documents SET title = ?, updated_at = datetime('now') WHERE id = ?").run(
      title.trim() || 'Без названия',
      doc.id,
    );
  }
  const { version, updated_at } = db.prepare('SELECT version, updated_at FROM documents WHERE id = ?').get(doc.id);
  res.json({ ok: true, version, updated_at });
});

// Статус работы: ученик сдаёт на проверку, учитель принимает или возвращает на доработку.
app.patch('/api/documents/:id/status', auth, (req, res) => {
  const doc = loadDoc(req, res);
  if (!doc) return;
  const { status } = req.body || {};
  const allowed = doc.can_review
    ? ['draft', 'submitted', 'revision', 'accepted']
    : doc.can_edit
      ? ['draft', 'submitted']
      : [];
  if (!allowed.includes(status)) return fail(res, 403, 'Нельзя установить такой статус');
  db.prepare('UPDATE documents SET status = ? WHERE id = ?').run(status, doc.id);
  res.json({ ok: true });
});

app.delete('/api/documents/:id', auth, (req, res) => {
  const doc = loadDoc(req, res);
  if (!doc) return;
  if (!doc.can_edit && !isTeacher(req.user)) return fail(res, 403, 'Удалить может только автор');
  const row = db.prepare('SELECT file_path FROM documents WHERE id = ?').get(doc.id);
  db.prepare('DELETE FROM documents WHERE id = ?').run(doc.id);
  if (row.file_path && existsSync(row.file_path)) unlinkSync(row.file_path);
  res.json({ ok: true });
});

/* ----------------------------------------------------------------- comments */

const COMMENT_SELECT = `
  SELECT c.*, u.name AS author_name, u.role AS author_role
  FROM comments c JOIN users u ON u.id = c.author_id`;

app.get('/api/documents/:id/comments', auth, (req, res) => {
  const doc = loadDoc(req, res);
  if (!doc) return;
  const comments = db.prepare(`${COMMENT_SELECT} WHERE c.document_id = ? ORDER BY c.created_at, c.id`).all(doc.id);
  res.json({ comments });
});

app.post('/api/documents/:id/comments', auth, (req, res) => {
  const doc = loadDoc(req, res);
  if (!doc) return;
  const { body, anchor_id, quote, parent_id } = req.body || {};
  if (!body?.trim()) return fail(res, 400, 'Пустой комментарий');
  if (parent_id) {
    if (!doc.can_discuss) return fail(res, 403, 'Отвечать на замечания может автор работы и учитель');
    const parent = db.prepare('SELECT * FROM comments WHERE id = ? AND document_id = ?').get(parent_id, doc.id);
    if (!parent) return fail(res, 404, 'Комментарий не найден');
  } else if (!isTeacher(req.user)) {
    return fail(res, 403, 'Новые замечания оставляет учитель — вы можете ответить на них');
  }
  const { lastInsertRowid } = db
    .prepare('INSERT INTO comments (document_id, author_id, parent_id, anchor_id, quote, body) VALUES (?, ?, ?, ?, ?, ?)')
    .run(doc.id, req.user.id, parent_id || null, parent_id ? null : anchor_id || null, quote || null, body.trim());
  // Ответ в ветке снова открывает её.
  if (parent_id) db.prepare('UPDATE comments SET resolved = 0 WHERE id = ?').run(parent_id);
  res.json({ comment: db.prepare(`${COMMENT_SELECT} WHERE c.id = ?`).get(lastInsertRowid) });
});

function loadComment(req, res) {
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(req.params.id));
  if (!c) return fail(res, 404, 'Комментарий не найден'), null;
  req.params.id = c.document_id;
  const doc = loadDoc(req, res);
  return doc ? { c, doc } : null;
}

app.patch('/api/comments/:id', auth, (req, res) => {
  const found = loadComment(req, res);
  if (!found) return;
  const { c } = found;
  const { body, resolved } = req.body || {};
  if (body !== undefined) {
    if (c.author_id !== req.user.id) return fail(res, 403, 'Редактировать можно только свой комментарий');
    if (!body.trim()) return fail(res, 400, 'Пустой комментарий');
    db.prepare('UPDATE comments SET body = ? WHERE id = ?').run(body.trim(), c.id);
  }
  if (resolved !== undefined && !found.doc.can_discuss)
    return fail(res, 403, 'Отмечать замечания может автор работы и учитель');
  if (resolved !== undefined) db.prepare('UPDATE comments SET resolved = ? WHERE id = ?').run(resolved ? 1 : 0, c.id);
  res.json({ comment: db.prepare(`${COMMENT_SELECT} WHERE c.id = ?`).get(c.id) });
});

app.delete('/api/comments/:id', auth, (req, res) => {
  const found = loadComment(req, res);
  if (!found) return;
  if (found.c.author_id !== req.user.id && !isTeacher(req.user))
    return fail(res, 403, 'Удалить можно только свой комментарий');
  db.prepare('DELETE FROM comments WHERE id = ?').run(found.c.id);
  res.json({ ok: true, anchor_id: found.c.anchor_id });
});

/* ------------------------------------------------------------------- static */

app.use('/api', (req, res) => fail(res, 404, 'Не найдено'));

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(join(dist, 'index.html')));
}

app.use((err, req, res, _next) => {
  console.error(err);
  if (err.code === 'LIMIT_FILE_SIZE') return fail(res, 413, 'Файл больше 20 МБ');
  fail(res, 500, 'Ошибка сервера');
});

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => console.log(`[api] http://localhost:${PORT}`));
