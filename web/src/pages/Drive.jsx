import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import Icon from '../components/Icon.jsx';
import FileIcon from '../components/FileIcon.jsx';
import UserMenu, { useClickOutside } from '../components/UserMenu.jsx';
import { useToast } from '../components/Toast.jsx';
import { ACCEPT, FOLDER_NAME, STATUS, formatWhen } from '../utils.js';

const FILTERS = {
  student: [
    { id: 'all', label: 'Все файлы' },
    { id: 'mine', label: 'Мои работы' },
    { id: 'class', label: 'Работы класса' },
    { id: 'materials', label: 'Материалы учителя' },
  ],
  teacher: [
    { id: 'all', label: 'Все файлы' },
    { id: 'review', label: 'Ждут проверки' },
    { id: 'mine', label: 'Мои материалы' },
  ],
};

export function StatusBadge({ doc }) {
  if (doc.owner_role === 'teacher') return <span className="badge badge-violet">Материал</span>;
  const s = STATUS[doc.status];
  return (
    <span className={`badge badge-${s.tone}`}>
      {s.label}
      {doc.grade ? ` · ${doc.grade}` : ''}
    </span>
  );
}

export default function Drive() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [docs, setDocs] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [toast, showToast] = useToast();
  const fileInput = useRef(null);
  const createRef = useClickOutside(useCallback(() => setCreateOpen(false), []));

  const load = useCallback(() => {
    api(`/documents?q=${encodeURIComponent(q)}`)
      .then((d) => setDocs(d.documents))
      .catch((e) => showToast(e.message, 'error'));
  }, [q, showToast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    document.title = `${FOLDER_NAME} — Анализ текстов`;
  }, []);

  async function createDoc() {
    setCreateOpen(false);
    const { id } = await api('/documents', { method: 'POST', body: { title: 'Новый документ' } });
    navigate(`/d/${id}`);
  }

  async function uploadFiles(files) {
    const list = [...files];
    if (!list.length) return;
    setUploading(list.length);
    let lastId;
    for (const f of list) {
      const form = new FormData();
      form.append('file', f);
      try {
        const r = await api('/documents/upload', { method: 'POST', form });
        lastId = r.id;
      } catch (e) {
        showToast(`${f.name}: ${e.message}`, 'error');
      }
      setUploading((n) => n - 1);
    }
    load();
    if (lastId) {
      if (list.length === 1) navigate(`/d/${lastId}`);
      else showToast(`Загружено файлов: ${list.length}`);
    }
  }

  async function remove(doc) {
    setConfirmDelete(null);
    try {
      await api(`/documents/${doc.id}`, { method: 'DELETE' });
      showToast(`«${doc.title}» удалён`);
      load();
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  const visible = (docs || []).filter((d) => {
    if (filter === 'mine') return d.owner_id === user.id;
    if (filter === 'materials') return d.owner_role === 'teacher';
    if (filter === 'class') return d.owner_role === 'student' && d.owner_id !== user.id;
    if (filter === 'review') return d.status === 'submitted' && d.owner_role === 'student';
    return true;
  });
  const reviewCount = (docs || []).filter((d) => d.status === 'submitted' && d.owner_role === 'student').length;
  const isTeacher = user.role === 'teacher';

  return (
    <div
      className="drive"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        uploadFiles(e.dataTransfer.files);
      }}
    >
      <header className="topbar">
        <Link to="/" className="logo">
          <span className="logo-mark" />
          <span className="logo-text">Анализ текстов</span>
        </Link>
        <label className="search">
          <Icon name="search" />
          <input
            placeholder="Поиск по названию или автору"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button className="icon-btn sm" onClick={() => setQ('')} aria-label="Очистить">
              <Icon name="close" size={18} />
            </button>
          )}
        </label>
        <div className="topbar-right">
          <span className="role-chip">
            <Icon name={isTeacher ? 'school' : 'edit'} size={16} />
            {isTeacher ? 'Учитель' : 'Ученик'}
          </span>
          <UserMenu />
        </div>
      </header>

      <div className="drive-body">
        <aside className="sidebar">
          <div className="create" ref={createRef}>
            <button className="btn btn-glow btn-create" onClick={() => setCreateOpen(!createOpen)}>
              <Icon name="add" size={22} /> Создать
            </button>
            {createOpen && (
              <div className="menu">
                <button className="menu-item" onClick={createDoc}>
                  <Icon name="doc" size={18} style={{ color: '#2b7de9' }} /> Новый документ
                </button>
                <button
                  className="menu-item"
                  onClick={() => {
                    setCreateOpen(false);
                    fileInput.current.click();
                  }}
                >
                  <Icon name="upload" size={18} /> Загрузить файл
                </button>
              </div>
            )}
          </div>

          <nav className="side-nav">
            <div className="side-folder active">
              <Icon name="folder" size={20} />
              {FOLDER_NAME}
            </div>
            {FILTERS[user.role].map((f) => (
              <button
                key={f.id}
                className={`side-filter ${filter === f.id ? 'active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
                {f.id === 'review' && reviewCount > 0 && <span className="count">{reviewCount}</span>}
              </button>
            ))}
          </nav>

          <div className="side-hint">
            <strong>Подсказка</strong>
            Папка общая: все видят файлы друг друга, а править может только автор. Перетащите .docx,
            .txt или .pdf прямо в окно — файл появится в папке.
          </div>
        </aside>

        <main className="drive-main">
          <div className="crumbs">
            <Icon name="folder" size={22} style={{ color: '#6c717e' }} />
            <h1>{FOLDER_NAME}</h1>
          </div>

          <section className="starter">
            <button className="starter-card" onClick={createDoc}>
              <span className="starter-page">
                <Icon name="add" size={44} />
              </span>
              <span>Пустой документ</span>
            </button>
            <button className="starter-card" onClick={() => fileInput.current.click()}>
              <span className="starter-page upload">
                <Icon name="upload" size={40} />
              </span>
              <span>Загрузить готовый</span>
            </button>
            <div className="starter-text">
              <h2 className="section-title">
                {isTeacher ? 'Проверяйте работы и оставляйте замечания' : 'Начните новую работу'}
              </h2>
              <p>
                {isTeacher
                  ? 'Откройте работу ученика, выделите фрагмент и нажмите «Комментарий». Статус и оценку можно поставить в шапке документа.'
                  : 'Пишите прямо здесь или загрузите готовый файл. Когда закончите — нажмите «Сдать на проверку».'}
              </p>
            </div>
          </section>

          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              uploadFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="file-table" role="table">
            <div className="file-row head" role="row">
              <span>Название</span>
              <span className="col-owner">Автор</span>
              <span className="col-status">Статус</span>
              <span className="col-date">Изменён</span>
              <span />
            </div>
            {docs === null && <div className="empty">Загрузка…</div>}
            {docs && !visible.length && (
              <div className="empty">
                <Icon name="folder" size={48} />
                <p>{q ? 'Ничего не найдено' : 'Здесь пока пусто'}</p>
                {!q && <span>Создайте документ или перетащите файл в это окно</span>}
              </div>
            )}
            {visible.map((d) => (
              <div key={d.id} className="file-row" role="row" onClick={() => navigate(`/d/${d.id}`)}>
                <span className="col-name">
                  <FileIcon doc={d} />
                  <span className="name">{d.title}</span>
                  {d.open_comments > 0 && (
                    <span className="comment-count" title="Открытые комментарии">
                      <Icon name="comment" size={14} /> {d.open_comments}
                    </span>
                  )}
                </span>
                <span className="col-owner">{d.owner_id === user.id ? 'я' : d.owner_name}</span>
                <span className="col-status">
                  <StatusBadge doc={d} />
                </span>
                <span className="col-date">{formatWhen(d.updated_at)}</span>
                <span className="col-actions" onClick={(e) => e.stopPropagation()}>
                  {(d.owner_id === user.id || isTeacher) && (
                    <>
                      <button
                        className="icon-btn"
                        aria-label="Действия"
                        onClick={() => setRowMenu(rowMenu === d.id ? null : d.id)}
                      >
                        <Icon name="more" />
                      </button>
                      {rowMenu === d.id && (
                        <RowMenu
                          onClose={() => setRowMenu(null)}
                          onOpen={() => navigate(`/d/${d.id}`)}
                          onDelete={() => {
                            setRowMenu(null);
                            setConfirmDelete(d);
                          }}
                        />
                      )}
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
        </main>
      </div>

      {dragOver && (
        <div className="drop-overlay">
          <div>
            <Icon name="upload" size={48} />
            <strong>Отпустите, чтобы загрузить</strong>
            <span>в папку «{FOLDER_NAME}»</span>
          </div>
        </div>
      )}
      {uploading > 0 && <div className="toast">Загрузка файлов… осталось {uploading}</div>}
      {toast}

      {confirmDelete && (
        <div className="modal-backdrop" onClick={() => setConfirmDelete(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Удалить документ?</h3>
            <p>
              «{confirmDelete.title}» будет удалён вместе со всеми комментариями. Отменить это действие нельзя.
            </p>
            <div className="modal-actions">
              <button className="btn btn-glass" onClick={() => setConfirmDelete(null)}>
                Отмена
              </button>
              <button className="btn btn-danger" onClick={() => remove(confirmDelete)}>
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RowMenu({ onClose, onOpen, onDelete }) {
  const ref = useClickOutside(onClose);
  return (
    <div className="menu menu-right" ref={ref}>
      <button className="menu-item" onClick={onOpen}>
        <Icon name="doc" size={18} /> Открыть
      </button>
      <button className="menu-item danger" onClick={onDelete}>
        <Icon name="delete" size={18} /> Удалить
      </button>
    </div>
  );
}
