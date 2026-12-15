import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import LinkExt from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import FontFamily from '@tiptap/extension-font-family';
import Image from '@tiptap/extension-image';
import CharacterCount from '@tiptap/extension-character-count';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';

import { api, fileUrl } from '../api.js';
import { useAuth } from '../auth.jsx';
import Icon from '../components/Icon.jsx';
import UserMenu, { useClickOutside } from '../components/UserMenu.jsx';
import { useToast } from '../components/Toast.jsx';
import { StatusBadge } from './Drive.jsx';
import Toolbar from '../editor/Toolbar.jsx';
import CommentThread, { DraftCard } from '../editor/CommentThread.jsx';
import {
  CommentDraft,
  CommentMark,
  addCommentMark,
  anchorsInDoc,
  currentRange,
  getDraftRange,
  reanchor,
  removeCommentMark,
  setDraftRange,
} from '../editor/comments.js';
import { FOLDER_NAME, STATUS, fileKind, formatWhen } from '../utils.js';

const NARROW = 1180; // уже этого — комментарии списком под листом
const POLL_MS = 6000;

export default function DocPage() {
  const { id } = useParams();
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setDoc(null);
    setError('');
    api(`/documents/${id}`)
      .then((d) => setDoc(d.document))
      .catch((e) => setError(e.message));
  }, [id]);

  if (error)
    return (
      <div className="error-screen">
        <Icon name="warning" size={40} />
        <h2>{error}</h2>
        <Link to="/" className="btn btn-glow">
          Вернуться в папку
        </Link>
      </div>
    );
  if (!doc)
    return (
      <div className="splash">
        <span className="logo-mark lg" />
      </div>
    );
  return <Workspace key={doc.id} initial={doc} />;
}

const uid = () =>
  'c' + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 12) : Math.random().toString(36).slice(2, 14));

function Workspace({ initial }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isFile = initial.kind === 'file';
  const mode = initial.can_edit ? 'edit' : initial.can_comment ? 'comment' : 'view';
  const canComment = initial.can_comment;
  const canDiscuss = initial.can_discuss;

  const [meta, setMeta] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [comments, setComments] = useState([]);
  const [saveState, setSaveState] = useState('saved');
  const [notice, setNotice] = useState('');
  const [activeId, setActiveId] = useState(null); // id корневого комментария или 'draft'
  const [draft, setDraft] = useState(null);
  const [floatTop, setFloatTop] = useState(null);
  const [showResolved, setShowResolved] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [narrow, setNarrow] = useState(window.innerWidth < NARROW);
  const isDocx = !isFile && /\.docx$/i.test(initial.original_name || '');
  const [view, setView] = useState('doc'); // 'doc' — редактор, 'original' — файл Word как есть
  const original = view === 'original';
  const [toast, showToast] = useToast();

  const version = useRef(initial.version);
  const pending = useRef(false);
  const saving = useRef(false);
  const timer = useRef();
  const editorRef = useRef(null);
  const commentsRef = useRef([]);
  const pageRef = useRef(null);
  const layerRef = useRef(null);
  const cardRefs = useRef(new Map());
  const draftRef = useRef(null);
  commentsRef.current = comments;

  /* -------------------------------------------------------------- editor */

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
        Underline,
        TextStyle,
        Color,
        FontFamily,
        Highlight.configure({ multicolor: true }),
        LinkExt.configure({ openOnClick: mode !== 'edit', autolink: true }),
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
        Placeholder.configure({ placeholder: 'Начните печатать или вставьте текст…' }),
        Image.configure({ inline: true, allowBase64: true }),
        CharacterCount,
        Table.configure({ resizable: true, cellMinWidth: 60 }),
        TableRow,
        TableHeader,
        TableCell,
        Subscript,
        Superscript,
        CommentMark,
        CommentDraft,
      ],
      content: initial.content_html,
      editable: mode === 'edit',
      editorProps: { attributes: { spellcheck: 'true', lang: 'ru' } },
      onUpdate: ({ transaction }) => {
        if (mode === 'view') return;
        pending.current = true;
        setSaveState('dirty');
        scheduleSave(transaction.getMeta('commentOp') ? 0 : 800);
      },
      onSelectionUpdate: () => updateFloat(),
    },
    [],
  );
  editorRef.current = editor;

  /* ---------------------------------------------------------------- save */

  const scheduleSave = (delay) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => saveRef.current(), delay);
  };

  const replaceContent = (ed, html) => {
    const { from, to } = ed.state.selection;
    ed.chain().setContent(html, false).setMeta('addToHistory', false).run();
    const max = ed.state.doc.content.size;
    ed.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
  };

  const saveRef = useRef();
  saveRef.current = async () => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed || !pending.current || saving.current) return;
    saving.current = true;
    pending.current = false;
    let failed = false;
    setSaveState('saving');
    try {
      const r = await api(`/documents/${initial.id}`, {
        method: 'PATCH',
        body: { content_html: ed.getHTML(), baseVersion: version.current },
      });
      version.current = r.version;
      setMeta((m) => ({ ...m, updated_at: r.updated_at }));
      setSaveState(pending.current ? 'dirty' : 'saved');
    } catch (e) {
      if (e.status === 409) {
        // Кто-то сохранил документ раньше нас — аккуратно сливаем версии.
        version.current = e.data.version;
        const fresh = await api(`/documents/${initial.id}/comments`).catch(() => null);
        if (fresh) setComments(fresh.comments);
        if (mode === 'comment') replaceContent(ed, e.data.content_html); // текст — ученика
        pending.current = true; // своё содержимое (или пометки) сохраняем поверх новой версии
        reanchor(ed, fresh?.comments || commentsRef.current);
        setNotice(
          mode === 'edit'
            ? 'Пока вы печатали, учитель добавил комментарий — он сохранён, ваш текст тоже.'
            : 'Ученик только что изменил текст — документ обновлён, ваш комментарий сохранён.',
        );
        setSaveState('dirty');
      } else {
        pending.current = true;
        failed = true;
        setSaveState('error');
      }
    } finally {
      saving.current = false;
      if (pending.current) scheduleSave(failed ? 4000 : 300);
    }
  };

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    for (let i = 0; i < 20 && (pending.current || saving.current); i++) {
      await saveRef.current();
      if (saving.current) await new Promise((r) => setTimeout(r, 150));
    }
  }, []);

  useEffect(() => {
    const warn = (e) => {
      if (pending.current || saving.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  /* ------------------------------------------------------- polling/sync */

  const loadComments = useCallback(
    () =>
      api(`/documents/${initial.id}/comments`)
        .then((d) => setComments(d.comments))
        .catch(() => {}),
    [initial.id],
  );

  useEffect(() => {
    loadComments();
    const tick = async () => {
      if (document.hidden) return;
      try {
        const { document: d } = await api(`/documents/${initial.id}`);
        setMeta((m) => ({ ...m, status: d.status, grade: d.grade, updated_at: d.updated_at, title: d.title }));
        const ed = editorRef.current;
        if (!isFile && ed && !ed.isDestroyed && d.version > version.current && !pending.current && !saving.current) {
          version.current = d.version;
          replaceContent(ed, d.content_html);
        }
      } catch {
        /* сеть моргнула — попробуем в следующий раз */
      }
      loadComments();
    };
    const t = setInterval(tick, POLL_MS);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', tick);
    };
  }, [initial.id, isFile, loadComments]);

  useEffect(() => {
    document.title = `${meta.title} — Анализ текстов`;
  }, [meta.title]);

  /* -------------------------------------------------------- comments */

  const updateFloat = () => {
    const ed = editorRef.current;
    if (!canComment || !ed || !pageRef.current) return setFloatTop(null);
    const r = currentRange(ed);
    if (!r) return setFloatTop(null);
    const top = ed.view.coordsAtPos(r.from).top - pageRef.current.getBoundingClientRect().top;
    setFloatTop(top);
  };

  const openDraft = () => {
    const ed = editorRef.current;
    if (!canComment || isFile) return;
    const r = currentRange(ed);
    if (!r) {
      showToast('Сначала выделите фрагмент текста, к которому относится замечание');
      return;
    }
    setDraftRange(ed, r);
    setDraft({ quote: ed.state.doc.textBetween(r.from, r.to, ' '), anchorId: uid() });
    window.getSelection()?.removeAllRanges();
    setFloatTop(null);
    setActiveId('draft');
    setPanelOpen(true);
  };
  const openDraftRef = useRef(openDraft);
  openDraftRef.current = openDraft;

  const cancelDraft = () => {
    const ed = editorRef.current;
    if (ed && !ed.isDestroyed) setDraftRange(ed, null);
    setDraft(null);
    setActiveId(null);
  };

  async function submitDraft(text) {
    const ed = editorRef.current;
    const range = ed && !isFile ? getDraftRange(ed) : null;
    try {
      const { comment } = await api(`/documents/${initial.id}/comments`, {
        method: 'POST',
        body: { body: text, anchor_id: range ? draft.anchorId : null, quote: draft.quote },
      });
      if (range) addCommentMark(ed, range, draft.anchorId);
      setComments((cs) => [...cs, comment]);
      setDraft(null);
      setActiveId(comment.id);
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function addGeneral(text) {
    try {
      const { comment } = await api(`/documents/${initial.id}/comments`, { method: 'POST', body: { body: text } });
      setComments((cs) => [...cs, comment]);
    } catch (e) {
      showToast(e.message, 'error');
      throw e;
    }
  }

  const handlers = {
    onActivate: (root) => {
      setActiveId(root.id);
      if (narrow && root.anchor_id) {
        pageRef.current
          ?.querySelector(`[data-comment-id="${CSS.escape(root.anchor_id)}"]`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    },
    onReply: async (parentId, body) => {
      try {
        await api(`/documents/${initial.id}/comments`, { method: 'POST', body: { body, parent_id: parentId } });
        await loadComments();
      } catch (e) {
        showToast(e.message, 'error');
        throw e;
      }
    },
    onResolve: async (root, resolved) => {
      try {
        await api(`/comments/${root.id}`, { method: 'PATCH', body: { resolved } });
        await loadComments();
        if (resolved) setActiveId(null);
        showToast(resolved ? 'Отмечено как решённое' : 'Комментарий снова открыт');
      } catch (e) {
        showToast(e.message, 'error');
      }
    },
    onEdit: async (c, body) => {
      try {
        await api(`/comments/${c.id}`, { method: 'PATCH', body: { body } });
        await loadComments();
      } catch (e) {
        showToast(e.message, 'error');
        throw e;
      }
    },
    onDelete: async (c) => {
      try {
        await api(`/comments/${c.id}`, { method: 'DELETE' });
        const ed = editorRef.current;
        if (!c.parent_id && c.anchor_id && ed && mode !== 'view') removeCommentMark(ed, c.anchor_id);
        await loadComments();
      } catch (e) {
        showToast(e.message, 'error');
      }
    },
  };

  /* ------------------------------------------------------ status/title */

  async function setStatus(status) {
    try {
      await api(`/documents/${initial.id}/status`, { method: 'PATCH', body: { status } });
      setMeta((m) => ({ ...m, status }));
      const msg = {
        submitted: 'Работа отправлена учителю',
        draft: mode === 'edit' ? 'Работа возвращена в черновики' : 'Статус обновлён',
        revision: 'Работа отправлена на доработку',
        accepted: 'Работа принята',
      };
      showToast(msg[status]);
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function saveTitle() {
    const t = title.trim() || 'Без названия';
    setTitle(t);
    if (t === meta.title) return;
    try {
      await api(`/documents/${initial.id}`, { method: 'PATCH', body: { title: t } });
      setMeta((m) => ({ ...m, title: t }));
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  function exportDoc() {
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${meta.title}</title><style>body{font-family:"PT Serif",Georgia,serif;font-size:12pt;line-height:1.5}</style></head><body>${editor.getHTML()}</body></html>`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿', html], { type: 'application/msword' }));
    a.download = `${meta.title}.doc`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ------------------------------------------------------- keyboard */

  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flush();
      }
      if (mod && e.altKey && (e.key.toLowerCase() === 'm' || e.code === 'KeyM')) {
        e.preventDefault();
        openDraftRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flush]);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < NARROW);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /* ------------------------------------------------------- threads */

  const threads = comments
    .filter((c) => !c.parent_id)
    .map((root) => ({ root, replies: comments.filter((c) => c.parent_id === root.id) }));
  const anchors = isFile ? new Set() : anchorsInDoc(editor);
  const visible = (t) => showResolved || !t.root.resolved;
  const anchored = threads.filter((t) => t.root.anchor_id && anchors.has(t.root.anchor_id) && visible(t));
  const general = threads.filter((t) => !(t.root.anchor_id && anchors.has(t.root.anchor_id)) && visible(t));
  const openCount = threads.filter((t) => !t.root.resolved).length;
  const resolvedCount = threads.length - openCount;

  // Подсветка: открытые комментарии — жёлтым, активный — ярче, решённые — без подсветки.
  const openAnchors = threads.filter((t) => !t.root.resolved && t.root.anchor_id);
  const sel = (a) => `.ProseMirror [data-comment-id="${CSS.escape(a)}"]`;
  const active = threads.find((t) => t.root.id === activeId);
  let markCss = openAnchors.length ? `${openAnchors.map((t) => sel(t.root.anchor_id)).join(',')}{background:var(--mark);border-bottom:2px solid var(--mark-line);cursor:pointer}` : '';
  if (active?.root.anchor_id && !active.root.resolved) markCss += `${sel(active.root.anchor_id)}{background:var(--mark-active)}`;

  /* ------------------------------------------------- margin layout */

  const layout = () => {
    const layer = layerRef.current;
    const page = pageRef.current;
    const ed = editorRef.current;
    if (!layer || !page) return;
    const items = [];
    const base = layer.getBoundingClientRect().top;
    for (const t of anchored) {
      const el = cardRefs.current.get(t.root.id);
      const a = page.querySelector(`[data-comment-id="${CSS.escape(t.root.anchor_id)}"]`);
      if (el && a) items.push({ id: t.root.id, el, want: a.getBoundingClientRect().top - base });
    }
    if (draft && draftRef.current && ed && !ed.isDestroyed) {
      const r = getDraftRange(ed);
      if (r) items.push({ id: 'draft', el: draftRef.current, want: ed.view.coordsAtPos(r.from).top - base });
    }
    if (narrow) {
      items.forEach((i) => (i.el.style.top = ''));
      layer.style.minHeight = '';
      return;
    }
    items.sort((a, b) => a.want - b.want);
    const GAP = 10;
    const h = items.map((i) => i.el.offsetHeight);
    const tops = items.map((i) => i.want);
    const ai = items.findIndex((i) => i.id === activeId);
    if (ai >= 0) {
      for (let i = ai + 1; i < items.length; i++) tops[i] = Math.max(tops[i], tops[i - 1] + h[i - 1] + GAP);
      for (let i = ai - 1; i >= 0; i--) tops[i] = Math.min(tops[i], tops[i + 1] - h[i] - GAP);
    }
    let y = 0;
    for (let i = 0; i < items.length; i++) {
      tops[i] = Math.max(tops[i], y);
      y = tops[i] + h[i] + GAP;
    }
    items.forEach((it, i) => (it.el.style.top = `${tops[i]}px`));
    layer.style.minHeight = `${y}px`;
  };
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useLayoutEffect(() => layoutRef.current());
  useEffect(() => {
    if (!pageRef.current) return;
    const ro = new ResizeObserver(() => layoutRef.current());
    ro.observe(pageRef.current);
    return () => ro.disconnect();
  }, []);

  /* ---------------------------------------------------------- render */

  const kind = fileKind(initial);
  const isStudentWork = meta.owner_role === 'student';
  const wordCount = editor?.storage.characterCount.words() ?? 0;

  const saveLabel = {
    saved: 'Все изменения сохранены',
    dirty: 'Есть несохранённые изменения',
    saving: 'Сохранение…',
    error: 'Нет связи — повторяем попытку',
  }[saveState];

  return (
    <div className="docs">
      <style>{markCss}</style>
      <header className="doc-header">
        <button
          className="doc-home"
          title={`Назад в «${FOLDER_NAME}»`}
          onClick={async () => {
            await flush();
            navigate('/');
          }}
        >
          <Icon name="doc" size={30} />
        </button>
        <div className="doc-titles">
          <input
            className="doc-title"
            value={title}
            readOnly={!initial.can_edit}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            aria-label="Название документа"
            size={Math.max(8, Math.min(title.length + 1, 48))}
          />
          <div className="doc-sub">
            <Link to="/" className="doc-folder">
              <Icon name="folder" size={15} /> {FOLDER_NAME}
            </Link>
            <span className="dot">·</span>
            <span>{meta.owner_id === user.id ? 'Мой документ' : meta.owner_name}</span>
            {mode !== 'view' && !isFile && (
              <>
                <span className="dot">·</span>
                <span className={`save-state ${saveState}`}>
                  <Icon name={saveState === 'saved' ? 'cloudDone' : saveState === 'error' ? 'warning' : 'sync'} size={15} />
                  {saveLabel}
                </span>
              </>
            )}
            {mode === 'view' && (
              <>
                <span className="dot">·</span>
                <span>изменён {formatWhen(meta.updated_at)}</span>
              </>
            )}
          </div>
        </div>

        <div className="doc-actions">
          <span className={`mode-chip mode-${mode}`} title="Ваш режим доступа">
            <Icon name={mode === 'edit' ? 'edit' : mode === 'comment' ? 'addComment' : 'eye'} size={16} />
            {mode === 'edit' ? 'Редактирование' : mode === 'comment' ? 'Комментирование' : 'Просмотр'}
          </span>
          {isStudentWork && <StatusBadge doc={meta} />}
          {mode === 'edit' && isStudentWork && ['draft', 'revision'].includes(meta.status) && (
            <button
              className="btn btn-glow btn-sm"
              onClick={async () => {
                await flush();
                setStatus('submitted');
              }}
            >
              Сдать на проверку
            </button>
          )}
          <button
            className={`icon-btn comments-toggle ${panelOpen ? 'on' : ''}`}
            title="Комментарии"
            onClick={() => setPanelOpen(!panelOpen)}
          >
            <Icon name="comment" />
            {openCount > 0 && <span className="bubble">{openCount}</span>}
          </button>
          <DownloadMenu doc={initial} isFile={isFile} onExport={exportDoc} />
          <UserMenu />
        </div>
      </header>

      {!isFile && <Toolbar editor={editor} mode={mode} canComment={canComment} onAddComment={openDraft} />}

      <div className="canvas">
        {notice && (
          <div className="notice">
            <Icon name="sync" size={18} /> {notice}
            <button className="icon-btn xs" onClick={() => setNotice('')} aria-label="Закрыть">
              <Icon name="close" size={16} />
            </button>
          </div>
        )}

        <div className={`sheet-row ${panelOpen ? 'with-panel' : ''}`}>
          <div className="sheet-col">
            {(isStudentWork || general.length > 0 || canComment) && (
              <ReviewCard
                meta={meta}
                mode={mode}
                user={user}
                isStudentWork={isStudentWork}
                general={general}
                anchorsCount={anchored.length}
                canComment={canComment}
                activeId={activeId}
                handlers={handlers}
                canDiscuss={canDiscuss}
                setStatus={setStatus}
                onAddGeneral={addGeneral}
              />
            )}

            {isDocx && (
              <div className="view-switch">
                <div className="segmented" role="tablist">
                  <button type="button" aria-selected={!original} onClick={() => setView('doc')}>
                    <Icon name="edit" size={16} /> Текст документа
                  </button>
                  <button type="button" aria-selected={original} onClick={() => setView('original')}>
                    <Icon name="eye" size={16} /> Оригинал Word
                  </button>
                </div>
                <span className="view-hint">
                  {original
                    ? 'Так файл выглядит в Word. Править и комментировать — во вкладке «Текст документа».'
                    : 'Цвета и размеры шрифтов из Word видны во вкладке «Оригинал Word».'}
                </span>
              </div>
            )}
            {original && <OriginalDocx doc={initial} />}

            <div
              hidden={original}
              className={`page ${isFile ? 'page-file' : ''}`}
              ref={pageRef}
              onMouseUp={() => mode !== 'edit' && setTimeout(updateFloat, 0)}
              onKeyUp={() => mode !== 'edit' && updateFloat()}
              onClick={(e) => {
                const el = e.target.closest?.('[data-comment-id]');
                if (!el) return;
                const ids = [];
                for (let n = el; n && n !== pageRef.current; n = n.parentElement)
                  if (n.dataset?.commentId) ids.push(n.dataset.commentId);
                const t = threads.find((x) => ids.includes(x.root.anchor_id) && !x.root.resolved);
                if (t) {
                  setActiveId(t.root.id);
                  setPanelOpen(true);
                }
              }}
            >
              {isFile ? (
                <FileView doc={initial} kind={kind} />
              ) : (
                <EditorContent editor={editor} className="editor" />
              )}
              {floatTop !== null && !draft && (
                <button
                  className="float-comment"
                  style={{ top: floatTop - 4 }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={openDraft}
                  title="Добавить комментарий (Ctrl+Alt+M)"
                >
                  <Icon name="addComment" size={20} />
                </button>
              )}
            </div>
            {!isFile && !original && (
              <div className="page-foot">
                Слов: {wordCount.toLocaleString('ru-RU')} · символов:{' '}
                {(editor?.storage.characterCount.characters() ?? 0).toLocaleString('ru-RU')}
              </div>
            )}
          </div>

          {panelOpen && !isFile && !original && (
            <aside className="margin">
              <div className="margin-head">
                <span>
                  Комментарии{openCount ? ` · ${openCount}` : ''}
                </span>
                {resolvedCount > 0 && (
                  <button className="link-btn" onClick={() => setShowResolved(!showResolved)}>
                    {showResolved ? 'Скрыть решённые' : `Решённые (${resolvedCount})`}
                  </button>
                )}
              </div>
              <div className="cards-layer" ref={layerRef}>
                {draft && (
                  <DraftCard ref={draftRef} me={user} quote={draft.quote} onSubmit={submitDraft} onCancel={cancelDraft} />
                )}
                {anchored.map((t) => (
                  <CommentThread
                    key={t.root.id}
                    ref={(el) => (el ? cardRefs.current.set(t.root.id, el) : cardRefs.current.delete(t.root.id))}
                    thread={t}
                    me={user}
                    active={activeId === t.root.id}
                    canDiscuss={canDiscuss}
                    {...handlers}
                  />
                ))}
                {!anchored.length && !draft && (
                  <div className="margin-empty">
                    {canComment ? (
                      <>
                        <Icon name="addComment" size={28} />
                        <p>Выделите фрагмент в тексте и нажмите кнопку комментария справа от него.</p>
                      </>
                    ) : (
                      <>
                        <Icon name="comment" size={28} />
                        <p>Здесь появятся замечания учителя к фрагментам текста.</p>
                      </>
                    )}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
      {toast}
    </div>
  );
}

/* ------------------------------------------------------------------ parts */

function DownloadMenu({ doc, isFile, onExport }) {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(useCallback(() => setOpen(false), []));
  return (
    <div className="dl" ref={ref}>
      <button className="icon-btn" title="Скачать и печать" onClick={() => setOpen(!open)}>
        <Icon name="download" />
      </button>
      {open && (
        <div className="menu menu-right" onClick={() => setOpen(false)}>
          {!isFile && (
            <>
              <button className="menu-item" onClick={onExport}>
                <Icon name="doc" size={18} style={{ color: '#2b7de9' }} /> Скачать как Word (.doc)
              </button>
              <button className="menu-item" onClick={() => window.print()}>
                <Icon name="print" size={18} /> Печать / сохранить в PDF
              </button>
            </>
          )}
          {doc.original_name && (
            <a className="menu-item" href={fileUrl(doc.id, true)}>
              <Icon name="download" size={18} /> Исходный файл: {doc.original_name}
            </a>
          )}
        </div>
      )}
    </div>
  );
}

/** Точное отображение .docx (как в Word) — через docx-preview, грузится по требованию. */
function OriginalDocx({ doc }) {
  const ref = useRef(null);
  const [state, setState] = useState('loading');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [{ renderAsync }, blob] = await Promise.all([
          import('docx-preview'),
          fetch(fileUrl(doc.id)).then((r) => {
            if (!r.ok) throw new Error();
            return r.blob();
          }),
        ]);
        if (cancelled || !ref.current) return;
        await renderAsync(blob, ref.current, undefined, {
          className: 'docx',
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
          experimental: true,
        });
        if (!cancelled) setState('ready');
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc.id]);
  return (
    <div className="original">
      {state === 'loading' && <div className="original-msg">Открываем файл Word…</div>}
      {state === 'error' && (
        <div className="original-msg">
          Не удалось показать оригинал.{' '}
          <a className="link-btn" href={fileUrl(doc.id, true)}>
            Скачать файл
          </a>
        </div>
      )}
      <div ref={ref} className="original-body" />
    </div>
  );
}

function FileView({ doc, kind }) {
  if (kind === 'pdf') return <iframe className="file-frame" src={fileUrl(doc.id)} title={doc.title} />;
  if (kind === 'image') return <img className="file-image" src={fileUrl(doc.id)} alt={doc.title} />;
  return (
    <div className="file-placeholder">
      <Icon name="doc" size={56} />
      <h3>{doc.original_name}</h3>
      <p>Этот формат нельзя открыть в браузере. Скачайте файл, а замечания оставляйте в блоке «Проверка работы».</p>
      <a className="btn btn-glow" href={fileUrl(doc.id, true)}>
        <Icon name="download" size={18} /> Скачать файл
      </a>
    </div>
  );
}

function ReviewCard({
  meta,
  mode,
  user,
  isStudentWork,
  general,
  anchorsCount,
  canComment,
  activeId,
  handlers,
  canDiscuss,
  setStatus,
  onAddGeneral,
}) {
  const [remark, setRemark] = useState('');
  const [busy, setBusy] = useState(false);
  const s = STATUS[meta.status];
  const canReview = canComment && isStudentWork;

  const hint = {
    draft: mode === 'edit' ? 'Работа видна учителю, но ещё не сдана. Когда закончите — нажмите «Сдать на проверку».' : 'Ученик ещё не сдал работу.',
    submitted: mode === 'edit' ? 'Работа у учителя. Пока идёт проверка, вы можете продолжать правки.' : 'Ученик сдал работу — можно проверять.',
    revision: mode === 'edit' ? 'Учитель вернул работу. Исправьте отмеченные места и сдайте снова.' : 'Работа возвращена ученику на доработку.',
    accepted: 'Работа принята.',
  }[meta.status];

  async function sendRemark() {
    if (!remark.trim() || busy) return;
    setBusy(true);
    try {
      await onAddGeneral(remark);
      setRemark('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="review">
      {isStudentWork && (
        <div className="review-top">
          <div>
            <div className="review-label">Проверка работы</div>
            <div className="review-status">
              <span className={`badge badge-${s.tone}`}>{s.label}</span>
              {anchorsCount > 0 && <span className="muted">· замечаний в тексте: {anchorsCount}</span>}
            </div>
            <p className="review-hint">{hint}</p>
          </div>
          {canReview && (
            <div className="review-controls">
              <button className="btn btn-glass btn-sm" onClick={() => setStatus('revision')}>
                На доработку
              </button>
              <button className="btn btn-glow btn-sm" onClick={() => setStatus('accepted')}>
                <Icon name="check" size={18} /> Принять
              </button>
            </div>
          )}
          {mode === 'edit' && meta.status === 'submitted' && (
            <button className="btn btn-glass btn-sm" onClick={() => setStatus('draft')}>
              Отозвать
            </button>
          )}
        </div>
      )}

      {general.length > 0 && (
        <div className="review-threads">
          <div className="review-label">Общие замечания</div>
          {general.map((t) => (
            <CommentThread
              key={t.root.id}
              thread={t}
              me={user}
              orphan={!!t.root.anchor_id}
              active={activeId === t.root.id}
              canDiscuss={canDiscuss}
                    {...handlers}
            />
          ))}
        </div>
      )}

      {canComment && (
        <div className="remark-form">
          <textarea
            className="c-input"
            rows={2}
            value={remark}
            placeholder={isStudentWork ? 'Общее замечание к работе…' : 'Комментарий к материалу…'}
            onChange={(e) => setRemark(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && sendRemark()}
          />
          {remark.trim() && (
            <button className="btn btn-glow btn-sm" onClick={sendRemark} disabled={busy}>
              <Icon name="send" size={16} /> Отправить
            </button>
          )}
        </div>
      )}
    </section>
  );
}
