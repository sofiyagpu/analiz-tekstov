import { Extension, Mark, mergeAttributes } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/**
 * Пометка «комментарий» — подсветка фрагмента, к которому привязана ветка.
 * Хранится прямо в HTML документа: <span class="comment-mark" data-comment-id="…">.
 * excludes: '' — несколько комментариев могут перекрываться.
 */
export const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false,
  excludes: '',
  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-comment-id'),
        renderHTML: (attrs) => ({ 'data-comment-id': attrs.commentId }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-comment-id]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'comment-mark' }), 0];
  },
});

/** Временная подсветка выделения, пока учитель пишет новый комментарий. */
export const draftKey = new PluginKey('commentDraft');

export const CommentDraft = Extension.create({
  name: 'commentDraft',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: draftKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const meta = tr.getMeta(draftKey);
            if (meta !== undefined) {
              return meta
                ? DecorationSet.create(tr.doc, [Decoration.inline(meta.from, meta.to, { class: 'comment-draft' })])
                : DecorationSet.empty;
            }
            return set.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations: (state) => draftKey.getState(state),
        },
      }),
    ];
  },
});

export function setDraftRange(editor, range) {
  editor.view.dispatch(editor.state.tr.setMeta(draftKey, range));
}

export function getDraftRange(editor) {
  const found = draftKey.getState(editor.state).find();
  return found.length ? { from: found[0].from, to: found[0].to } : null;
}

export function addCommentMark(editor, { from, to }, commentId) {
  const type = editor.schema.marks.comment;
  editor.view.dispatch(
    editor.state.tr.addMark(from, to, type.create({ commentId })).setMeta(draftKey, null).setMeta('commentOp', true),
  );
}

export function removeCommentMark(editor, commentId) {
  const type = editor.schema.marks.comment;
  const tr = editor.state.tr;
  editor.state.doc.descendants((node, pos) => {
    node.marks.forEach((m) => {
      if (m.type === type && m.attrs.commentId === commentId) {
        tr.removeMark(pos, pos + node.nodeSize, m);
      }
    });
  });
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('commentOp', true));
}

/** Ищет текст цитаты в документе (через границы узлов) — для повторной привязки комментария. */
export function findTextRange(doc, text) {
  if (!text) return null;
  let full = '';
  const map = [];
  // Строим текст документа со схлопнутыми пробелами и картой «символ → позиция».
  const push = (ch, pos) => {
    const ws = /\s/.test(ch);
    if (ws && full.endsWith(' ')) return;
    full += ws ? ' ' : ch;
    map.push(pos);
  };
  doc.descendants((node, pos) => {
    if (node.isText) for (let i = 0; i < node.text.length; i++) push(node.text[i], pos + i);
    else if (node.isBlock && full.length) push(' ', -1);
  });
  const needle = text.replace(/\s+/g, ' ').trim();
  const idx = full.indexOf(needle);
  if (idx < 0 || !needle) return null;
  const len = needle.length;
  const from = map[idx];
  const last = map[idx + len - 1];
  if (from < 0 || last < 0 || from === undefined || last === undefined) return null;
  return { from, to: last + 1 };
}

/** Возвращает в текст пометки открытых комментариев, которые потерялись при слиянии версий. */
export function reanchor(editor, comments) {
  const present = anchorsInDoc(editor);
  const type = editor.schema.marks.comment;
  const tr = editor.state.tr;
  for (const c of comments) {
    if (c.parent_id || c.resolved || !c.anchor_id || present.has(c.anchor_id)) continue;
    const r = findTextRange(tr.doc, c.quote);
    if (r) tr.addMark(r.from, r.to, type.create({ commentId: c.anchor_id }));
  }
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('commentOp', true));
  return tr.docChanged;
}

export function anchorsInDoc(editor) {
  const ids = new Set();
  editor?.state.doc.descendants((node) => {
    node.marks.forEach((m) => m.type.name === 'comment' && ids.add(m.attrs.commentId));
  });
  return ids;
}

/** Диапазон выделения — и в режиме правки, и в режиме «только чтение». */
export function currentRange(editor) {
  if (!editor) return null;
  if (editor.isEditable) {
    const { from, to } = editor.state.selection;
    return from < to ? { from, to } : null;
  }
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0);
  if (!editor.view.dom.contains(r.commonAncestorContainer)) return null;
  try {
    const a = editor.view.posAtDOM(r.startContainer, r.startOffset);
    const b = editor.view.posAtDOM(r.endContainer, r.endOffset);
    return a < b ? { from: a, to: b } : null;
  } catch {
    return null;
  }
}
