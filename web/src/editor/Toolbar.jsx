import { useCallback, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { useClickOutside } from '../components/UserMenu.jsx';

const FONTS = [
  { label: 'PT Serif', value: '"PT Serif", Georgia, serif' },
  { label: 'PT Sans', value: '"PT Sans", Arial, sans-serif' },
  { label: 'Inter', value: 'Inter, Arial, sans-serif' },
  { label: 'Lora', value: 'Lora, Georgia, serif' },
  { label: 'Roboto Mono', value: '"Roboto Mono", monospace' },
];

const TEXT_COLORS = ['#19191d', '#5d616c', '#c62828', '#d84315', '#b26a00', '#2e7d32', '#0a58cc', '#6a1b9a'];
const HIGHLIGHTS = ['#fff59d', '#ffe0b2', '#c8e6c9', '#bbdefb', '#e1bee7', '#ffcdd2'];

function Btn({ icon, label, active, disabled, onClick, children }) {
  return (
    <button
      type="button"
      className={`tb-btn ${active ? 'active' : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={active || undefined}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon && <Icon name={icon} size={20} />}
      {children}
    </button>
  );
}

function Popover({ trigger, children }) {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(useCallback(() => setOpen(false), []));
  return (
    <span className="tb-pop" ref={ref}>
      {trigger(() => setOpen(!open))}
      {open && <div className="tb-pop-body" onClick={() => setOpen(false)}>{children}</div>}
    </span>
  );
}

function LinkButton({ editor }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const ref = useClickOutside(useCallback(() => setOpen(false), []));
  const apply = (e) => {
    e.preventDefault();
    const chain = editor.chain().focus().extendMarkRange('link');
    if (url.trim()) chain.setLink({ href: /^https?:|^mailto:/.test(url) ? url.trim() : `https://${url.trim()}` }).run();
    else chain.unsetLink().run();
    setOpen(false);
  };
  return (
    <span className="tb-pop" ref={ref}>
      <Btn
        icon="link"
        label="Ссылка (Ctrl+K)"
        active={editor.isActive('link')}
        onClick={() => {
          setUrl(editor.getAttributes('link').href || '');
          setOpen(!open);
        }}
      />
      {open && (
        <form className="tb-pop-body link-form" onSubmit={apply}>
          <input autoFocus placeholder="Вставьте ссылку" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button className="btn btn-glow btn-sm">Применить</button>
        </form>
      )}
    </span>
  );
}

function TableMenu({ editor }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState([0, 0]);
  const ref = useClickOutside(useCallback(() => setOpen(false), []));
  const inTable = editor.isActive('table');
  const run = (fn) => {
    fn(editor.chain().focus()).run();
    setOpen(false);
  };
  const Item = ({ label, cmd, can = true, danger }) => (
    <button
      type="button"
      className={`menu-item ${danger ? 'danger' : ''}`}
      disabled={!can}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => run(cmd)}
    >
      {label}
    </button>
  );
  const can = editor.can();
  return (
    <span className="tb-pop" ref={ref}>
      <Btn icon="table" label="Таблица" active={inTable} onClick={() => setOpen(!open)}>
        <Icon name="dropDown" size={16} />
      </Btn>
      {open && (
        <div className="tb-pop-body table-menu">
          {inTable ? (
            <>
              <Item label="Вставить строку выше" cmd={(c) => c.addRowBefore()} />
              <Item label="Вставить строку ниже" cmd={(c) => c.addRowAfter()} />
              <Item label="Вставить столбец слева" cmd={(c) => c.addColumnBefore()} />
              <Item label="Вставить столбец справа" cmd={(c) => c.addColumnAfter()} />
              <div className="menu-sep" />
              <Item label="Объединить ячейки" cmd={(c) => c.mergeCells()} can={can.mergeCells()} />
              <Item label="Разделить ячейку" cmd={(c) => c.splitCell()} can={can.splitCell()} />
              <Item label="Строка-заголовок вкл/выкл" cmd={(c) => c.toggleHeaderRow()} />
              <div className="menu-sep" />
              <Item label="Удалить строку" cmd={(c) => c.deleteRow()} danger />
              <Item label="Удалить столбец" cmd={(c) => c.deleteColumn()} danger />
              <Item label="Удалить таблицу" cmd={(c) => c.deleteTable()} danger />
            </>
          ) : (
            <>
              <div className="grid-pick" onMouseLeave={() => setHover([0, 0])}>
                {Array.from({ length: 8 * 8 }, (_, i) => {
                  const r = Math.floor(i / 8) + 1;
                  const c = (i % 8) + 1;
                  return (
                    <button
                      type="button"
                      key={i}
                      aria-label={`${c} × ${r}`}
                      className={r <= hover[0] && c <= hover[1] ? 'on' : ''}
                      onMouseEnter={() => setHover([r, c])}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => run((ch) => ch.insertTable({ rows: r, cols: c, withHeaderRow: true }))}
                    />
                  );
                })}
              </div>
              <div className="grid-label">
                {hover[0] ? `${hover[1]} × ${hover[0]} (столбцы × строки)` : 'Выберите размер таблицы'}
              </div>
            </>
          )}
        </div>
      )}
    </span>
  );
}

export default function Toolbar({ editor, mode, canComment, onAddComment }) {
  if (!editor) return <div className="toolbar" />;
  const editable = mode === 'edit';
  const c = () => editor.chain().focus();

  const heading = [1, 2, 3].find((l) => editor.isActive('heading', { level: l }));
  const font = editor.getAttributes('textStyle').fontFamily;
  const fontLabel = FONTS.find((f) => f.value === font)?.label || 'PT Serif';
  const color = editor.getAttributes('textStyle').color || '#19191d';

  return (
    <div className="toolbar" role="toolbar" aria-label="Форматирование">
      {editable && (
        <>
          <Btn icon="undo" label="Отменить (Ctrl+Z)" disabled={!editor.can().undo()} onClick={() => c().undo().run()} />
          <Btn icon="redo" label="Повторить (Ctrl+Y)" disabled={!editor.can().redo()} onClick={() => c().redo().run()} />
          <span className="tb-sep" />
          <select
            className="tb-select"
            title="Стиль абзаца"
            value={heading || 0}
            onChange={(e) => {
              const l = Number(e.target.value);
              l ? c().setHeading({ level: l }).run() : c().setParagraph().run();
            }}
          >
            <option value={0}>Обычный текст</option>
            <option value={1}>Заголовок 1</option>
            <option value={2}>Заголовок 2</option>
            <option value={3}>Заголовок 3</option>
          </select>
          <select
            className="tb-select font"
            title="Шрифт"
            value={fontLabel}
            onChange={(e) => {
              const f = FONTS.find((x) => x.label === e.target.value);
              f.label === 'PT Serif' ? c().unsetFontFamily().run() : c().setFontFamily(f.value).run();
            }}
          >
            {FONTS.map((f) => (
              <option key={f.label} style={{ fontFamily: f.value }}>
                {f.label}
              </option>
            ))}
          </select>
          <span className="tb-sep" />
          <Btn icon="bold" label="Жирный (Ctrl+B)" active={editor.isActive('bold')} onClick={() => c().toggleBold().run()} />
          <Btn icon="italic" label="Курсив (Ctrl+I)" active={editor.isActive('italic')} onClick={() => c().toggleItalic().run()} />
          <Btn
            icon="underline"
            label="Подчёркнутый (Ctrl+U)"
            active={editor.isActive('underline')}
            onClick={() => c().toggleUnderline().run()}
          />
          <Btn icon="strike" label="Зачёркнутый" active={editor.isActive('strike')} onClick={() => c().toggleStrike().run()} />
          <Btn icon="superscript" label="Надстрочный (x²)" active={editor.isActive('superscript')} onClick={() => c().toggleSuperscript().run()} />
          <Btn icon="subscript" label="Подстрочный (H₂O)" active={editor.isActive('subscript')} onClick={() => c().toggleSubscript().run()} />
          <Popover
            trigger={(toggle) => (
              <Btn label="Цвет текста" onClick={toggle}>
                <span className="color-glyph">
                  <Icon name="textColor" size={18} />
                  <i style={{ background: color }} />
                </span>
              </Btn>
            )}
          >
            <div className="swatches">
              {TEXT_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  style={{ background: col }}
                  aria-label={col}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => (col === '#19191d' ? c().unsetColor().run() : c().setColor(col).run())}
                />
              ))}
            </div>
          </Popover>
          <Popover
            trigger={(toggle) => (
              <Btn label="Цвет выделения" active={editor.isActive('highlight')} onClick={toggle}>
                <span className="color-glyph">
                  <Icon name="highlight" size={17} />
                  <i style={{ background: editor.getAttributes('highlight').color || '#fff59d' }} />
                </span>
              </Btn>
            )}
          >
            <div className="swatches">
              {HIGHLIGHTS.map((col) => (
                <button
                  key={col}
                  type="button"
                  style={{ background: col }}
                  aria-label={col}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => c().setHighlight({ color: col }).run()}
                />
              ))}
              <button
                type="button"
                className="swatch-none"
                title="Без выделения"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => c().unsetHighlight().run()}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          </Popover>
          <span className="tb-sep" />
          <LinkButton editor={editor} />
        </>
      )}

      {canComment && (
        <Btn icon="addComment" label="Комментарий (Ctrl+Alt+M)" onClick={onAddComment}>
          {!editable && <span className="tb-text">Добавить комментарий</span>}
        </Btn>
      )}
      {!editable && (
        <span className="tb-mode-note">
          {canComment
            ? 'Выделите фрагмент текста ученика и добавьте замечание — сам текст изменить нельзя.'
            : 'Документ открыт только для чтения.'}
        </span>
      )}

      {editable && (
        <>
          <span className="tb-sep" />
          <Btn icon="alignLeft" label="По левому краю" active={editor.isActive({ textAlign: 'left' })} onClick={() => c().setTextAlign('left').run()} />
          <Btn icon="alignCenter" label="По центру" active={editor.isActive({ textAlign: 'center' })} onClick={() => c().setTextAlign('center').run()} />
          <Btn icon="alignRight" label="По правому краю" active={editor.isActive({ textAlign: 'right' })} onClick={() => c().setTextAlign('right').run()} />
          <Btn icon="alignJustify" label="По ширине" active={editor.isActive({ textAlign: 'justify' })} onClick={() => c().setTextAlign('justify').run()} />
          <span className="tb-sep" />
          <Btn icon="bulletList" label="Маркированный список" active={editor.isActive('bulletList')} onClick={() => c().toggleBulletList().run()} />
          <Btn icon="orderedList" label="Нумерованный список" active={editor.isActive('orderedList')} onClick={() => c().toggleOrderedList().run()} />
          <TableMenu editor={editor} />
          <Btn icon="quote" label="Цитата" active={editor.isActive('blockquote')} onClick={() => c().toggleBlockquote().run()} />
          <span className="tb-sep" />
          <Btn icon="clear" label="Очистить форматирование" onClick={() => {
              // Снимаем всё оформление, но не пометки комментариев учителя.
              const ch = c();
              Object.keys(editor.schema.marks)
                .filter((n) => n !== 'comment')
                .forEach((n) => ch.unsetMark(n));
              ch.clearNodes().run();
            }} />
        </>
      )}
    </div>
  );
}
