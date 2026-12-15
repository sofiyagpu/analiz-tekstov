export const FOLDER_NAME = 'Анализ Текстов';

export const STATUS = {
  draft: { label: 'Черновик', tone: 'grey' },
  submitted: { label: 'На проверке', tone: 'blue' },
  revision: { label: 'На доработку', tone: 'amber' },
  accepted: { label: 'Принято', tone: 'green' },
};

/** SQLite хранит время в UTC без зоны: «2026-12-15 08:00:00». */
export const parseDate = (s) => new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);

export function formatWhen(s) {
  const d = parseDate(s);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'только что';
  if (diff < 3600) return `${Math.floor(diff / 60)} мин. назад`;
  const now = new Date();
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

const AVATAR_COLORS = ['#0a58cc', '#0f9d58', '#c2410c', '#7c3aed', '#be185d', '#0e7490', '#4d7c0f', '#b45309'];
export const avatarColor = (name = '') =>
  AVATAR_COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

export const fileKind = (doc) => {
  if (doc.kind === 'doc') return 'doc';
  const m = doc.mime || '';
  if (m === 'application/pdf') return 'pdf';
  if (m.startsWith('image/')) return 'image';
  return 'file';
};

export const ACCEPT = '.docx,.txt,.md,.html,.htm,.pdf,.png,.jpg,.jpeg,.doc,.odt,.rtf';
