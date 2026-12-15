import mammoth from 'mammoth';

/**
 * .docx → HTML для редактора. mammoth сам по себе теряет выравнивание, подчёркивание,
 * маркер, пустые строки и стиль «Заголовок» — добавляем их сами:
 *  • выравнивание абзаца кодируем невидимым маркером в начале абзаца и потом
 *    превращаем в style="text-align:…";
 *  • выделение маркером — через синтетический стиль run'а → <mark class="hl-…">.
 */
const MARK = '⁣';
const ALIGN = { center: 'center', right: 'right', both: 'justify', distribute: 'justify' };
const HIGHLIGHT = {
  yellow: '#fff59d', green: '#c8e6c9', cyan: '#b2ebf2', magenta: '#f8bbd0', blue: '#bbdefb',
  red: '#ffcdd2', darkYellow: '#ffe0b2', lightGray: '#eeeeee', darkGray: '#d6d6d6',
  darkBlue: '#c5cae9', darkCyan: '#b2dfdb', darkGreen: '#dcedc8', darkMagenta: '#e1bee7', darkRed: '#ffccbc',
};

const STYLE_MAP = [
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Название'] => h1:fresh",
  "p[style-name='Заголовок'] => h1:fresh",
  "p[style-name='Subtitle'] => h2:fresh",
  "p[style-name='Подзаголовок'] => h2:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Intense Quote'] => blockquote > p:fresh",
  "p[style-name='Цитата'] => blockquote > p:fresh",
  'u => u',
  ...Object.keys(HIGHLIGHT).map((c) => `r[style-name='__hl_${c}'] => mark.hl-${c}`),
];

function transform(element) {
  if (element.children) element.children.forEach(transform);
  if (element.type === 'paragraph' && ALIGN[element.alignment]) {
    element.children.unshift({
      type: 'run',
      children: [{ type: 'text', value: `${MARK}${ALIGN[element.alignment]}${MARK}` }],
    });
  }
  if (element.type === 'run' && element.highlight && HIGHLIGHT[element.highlight]) {
    element.styleName = `__hl_${element.highlight}`;
    element.styleId = null;
  }
  return element;
}

export async function docxToHtml(path) {
  const { value } = await mammoth.convertToHtml(
    { path },
    { styleMap: STYLE_MAP, transformDocument: transform, ignoreEmptyParagraphs: false },
  );
  const markRe = new RegExp(`<(p|h[1-6])>${MARK}(center|right|justify)${MARK}`, 'g');
  return value
    .replace(markRe, '<$1 style="text-align:$2">')
    .replace(new RegExp(`${MARK}\\w+${MARK}`, 'g'), '') // маркеры внутри списков и т. п.
    .replace(/<mark class="hl-(\w+)">/g, (_, c) => `<mark data-color="${HIGHLIGHT[c]}" style="background-color:${HIGHLIGHT[c]}">`);
}
