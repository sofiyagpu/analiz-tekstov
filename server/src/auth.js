import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/** Логин без лишних пробелов; регистр не важен — колонка username COLLATE NOCASE. */
export const normLogin = (s = '') => String(s).trim().replace(/\s+/g, ' ');

export function newToken() {
  return randomBytes(32).toString('hex');
}
