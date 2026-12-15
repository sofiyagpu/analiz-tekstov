import { forwardRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Avatar } from '../components/UserMenu.jsx';
import { formatWhen } from '../utils.js';

const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

function AutoTextarea({ value, onChange, onSubmit, onCancel, placeholder, autoFocus }) {
  return (
    <textarea
      className="c-input"
      rows={1}
      value={value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onChange={(e) => {
        onChange(e.target.value);
        e.target.style.height = 'auto';
        e.target.style.height = `${e.target.scrollHeight}px`;
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onSubmit();
        }
        if (e.key === 'Escape') onCancel?.();
      }}
    />
  );
}

function Message({ c, me, isTeacher, onEdit, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(c.body);
  const mine = c.author_id === me.id;
  return (
    <div className="c-msg">
      <div className="c-head">
        <Avatar name={c.author_name} size={28} />
        <div className="c-who">
          <strong>
            {c.author_name}
            {c.author_role === 'teacher' && <span className="c-role">учитель</span>}
          </strong>
          <span>{formatWhen(c.created_at)}</span>
        </div>
        {(mine || isTeacher) && !editing && (
          <span className="c-tools">
            {mine && (
              <button className="icon-btn xs" title="Изменить" onClick={() => setEditing(true)}>
                <Icon name="edit" size={15} />
              </button>
            )}
            <button className="icon-btn xs" title="Удалить" onClick={onDelete}>
              <Icon name="delete" size={15} />
            </button>
          </span>
        )}
      </div>
      {editing ? (
        <div className="c-edit">
          <AutoTextarea
            value={text}
            onChange={setText}
            autoFocus
            onSubmit={() => onEdit(text).then(() => setEditing(false))}
            onCancel={() => setEditing(false)}
          />
          <div className="c-actions">
            <button className="btn btn-glass btn-xs" onClick={() => setEditing(false)}>
              Отмена
            </button>
            <button className="btn btn-glow btn-xs" onClick={() => onEdit(text).then(() => setEditing(false))}>
              Сохранить
            </button>
          </div>
        </div>
      ) : (
        <p className="c-body">{c.body}</p>
      )}
    </div>
  );
}

/** Ветка: корневой комментарий + ответы + поле ответа. */
const CommentThread = forwardRef(function CommentThread(
  { thread, me, active, orphan, canDiscuss, onActivate, onReply, onResolve, onEdit, onDelete },
  ref,
) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const isTeacher = me.role === 'teacher';
  const root = thread.root;

  async function send() {
    if (!reply.trim() || busy) return;
    setBusy(true);
    try {
      await onReply(root.id, reply);
      setReply('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={ref}
      className={`thread ${active ? 'active' : ''} ${root.resolved ? 'resolved' : ''}`}
      onClick={() => onActivate(root)}
    >
      {root.resolved ? (
        <div className="thread-flag">
          <Icon name="check" size={14} /> Решено
        </div>
      ) : null}
      {root.quote && (
        <blockquote className={`c-quote ${orphan ? 'orphan' : ''}`}>
          {orphan && <em>Фрагмент удалён из текста: </em>}«{root.quote.length > 140 ? `${root.quote.slice(0, 140)}…` : root.quote}»
        </blockquote>
      )}
      {canDiscuss && (
      <button
        className="icon-btn xs resolve-btn"
        title={root.resolved ? 'Открыть снова' : isTeacher ? 'Отметить как решённое' : 'Отметить: исправлено'}
        onClick={(e) => {
          e.stopPropagation();
          onResolve(root, !root.resolved);
        }}
      >
        <Icon name={root.resolved ? 'sync' : 'check'} size={18} />
      </button>
      )}
      {[root, ...thread.replies].map((c) => (
        <Message
          key={c.id}
          c={c}
          me={me}
          isTeacher={isTeacher}
          onEdit={(body) => onEdit(c, body)}
          onDelete={() => onDelete(c)}
        />
      ))}
      {!active && thread.replies.length > 0 && (
        <div className="c-more">
          {thread.replies.length} {plural(thread.replies.length, 'ответ', 'ответа', 'ответов')}
        </div>
      )}
      {canDiscuss && (active || reply) && (
        <div className="c-reply" onClick={(e) => e.stopPropagation()}>
          <AutoTextarea value={reply} onChange={setReply} onSubmit={send} placeholder="Ответить…" />
          {reply.trim() && (
            <div className="c-actions">
              <button className="btn btn-glass btn-xs" onClick={() => setReply('')}>
                Отмена
              </button>
              <button className="btn btn-glow btn-xs" onClick={send} disabled={busy}>
                Ответить
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export default CommentThread;

/** Карточка нового комментария (черновик). */
export const DraftCard = forwardRef(function DraftCard({ me, quote, onSubmit, onCancel, placeholder }, ref) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmit(text);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div ref={ref} className="thread active draft">
      <div className="c-head">
        <Avatar name={me.name} size={28} />
        <div className="c-who">
          <strong>{me.name}</strong>
        </div>
      </div>
      {quote && <blockquote className="c-quote">«{quote.length > 140 ? `${quote.slice(0, 140)}…` : quote}»</blockquote>}
      <AutoTextarea
        value={text}
        onChange={setText}
        onSubmit={submit}
        onCancel={onCancel}
        autoFocus
        placeholder={placeholder || 'Замечание или вопрос…'}
      />
      <div className="c-actions">
        <button className="btn btn-glass btn-xs" onClick={onCancel}>
          Отмена
        </button>
        <button className="btn btn-glow btn-xs" onClick={submit} disabled={!text.trim() || busy}>
          Комментировать
        </button>
      </div>
      <span className="c-hint">Ctrl+Enter — отправить</span>
    </div>
  );
});
