const KEY = 'at_token';

export const getToken = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
export const setToken = (t) => {
  try {
    t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY);
  } catch {
    /* приватный режим — живём без памяти */
  }
};

export class ApiError extends Error {
  constructor(status, data) {
    super(data?.error || 'Ошибка сети');
    this.status = status;
    this.data = data;
  }
}

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`/api${path}`, { method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) window.dispatchEvent(new Event('auth:expired'));
    throw new ApiError(res.status, data);
  }
  return data;
}

/** Ссылка на исходный файл (для iframe / скачивания) — токен в query. */
export const fileUrl = (id, download = false) =>
  `/api/documents/${id}/file?token=${encodeURIComponent(getToken() || '')}${download ? '&download=1' : ''}`;
